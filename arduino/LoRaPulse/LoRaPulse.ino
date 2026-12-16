// LoRaPulse V2 - prototype de laboratoire, simulateur ECG uniquement.
// Carte : Arduino Leonardo / The Things Uno (ATmega32U4, RN2483 EU868).
#include <Arduino.h>
#include <avr/interrupt.h>
#include <avr/pgmspace.h>
#include <ctype.h>
#include <stdio.h>
#include <string.h>
#include <util/atomic.h>
#include <EEPROM.h>
#include "secrets.h"

#define RADIO_AU_DEMARRAGE 0
#define ECG_AU_DEMARRAGE 1
constexpr uint16_t FS=360;
constexpr uint8_t N=36, NB=4, NR=16;
constexpr uint16_t REFRACT=72, RRMIN=86, RRMAX=2160;
constexpr uint32_t PAUSE=8UL*FS;

struct Beat; // prototypes Arduino IDE
struct Config {
  uint16_t low, high, confirm, period;
  uint8_t options;  // 1=irregularite, 2=absence de pic
};
Config cfg={50,130,10,300,3};
struct Saved { uint16_t magic; Config c; uint16_t crc; };
uint16_t checksum(const Config &c) {
  return uint16_t(0xB731 ^ c.low ^ (c.high*3U) ^ (c.confirm*7U) ^
                  (c.period*11U) ^ (c.options*29U));
}
bool valid(Config c) {
  return c.low>=10 && c.high<=250 && c.low<c.high &&
         c.confirm>=1 && c.confirm<=120 && c.period>=60 &&
         c.period<=3600 && c.options<=3;
}
void loadConfig() {
  Saved s; EEPROM.get(0,s);
  if(s.magic==0x4C32 && valid(s.c) && s.crc==checksum(s.c)) cfg=s.c;
}
void saveConfig() {
  Saved s={0x4C32,cfg,checksum(cfg)}; EEPROM.put(0,s);
}

struct Block { uint32_t first; uint16_t samples[N]; };
volatile Block blocks[NB];
volatile uint8_t bw=0,br=0,bpos=0;
volatile uint32_t tick=0, lostBlocks=0, lostBeats=0, lastPeak=0;
volatile bool streamECG=ECG_AU_DEMARRAGE;
volatile bool above=false, peakSeen=false;
struct Beat { uint32_t at; uint16_t rr; };
volatile Beat beats[NR];
volatile uint8_t rw=0,rrd=0;
volatile uint16_t qmin=1023,qmax=0, lastSpan=0;
volatile uint16_t qcount=0;
volatile bool qualityReady=false;

// Alterne 694 et 695 cycles timer (16 MHz / 64) pour une moyenne de 360 Hz.
uint16_t timerFraction=0;
ISR(TIMER1_COMPA_vect) {
  timerFraction += (F_CPU/64UL)%FS;
  OCR1A=F_CPU/64UL/FS-1;
  if(timerFraction>=FS) {timerFraction-=FS;OCR1A++;}
  uint16_t x=analogRead(A0);
  uint32_t t=++tick;
  if(streamECG) {
    if(!bpos) blocks[bw].first=t;
    blocks[bw].samples[bpos++]=x;
    if(bpos==N) {
      bpos=0;
      uint8_t next=(bw+1)%NB;
      if(next!=br) bw=next;
      else lostBlocks++;
    }
  }
  if(x<qmin) qmin=x;
  if(x>qmax) qmax=x;
  if(++qcount>=8*FS) {
    lastSpan=qmax-qmin; qualityReady=true;
    qcount=0; qmin=1023; qmax=0;
  }
  if(x>=370 && !above) {
    above=true;
    uint32_t d=t-lastPeak;
    if(!peakSeen || d>=REFRACT) {
      if(peakSeen && d>=RRMIN && d<=RRMAX) {
        uint8_t next=(rw+1)%NR;
        if(next!=rrd) {
          beats[rw].at=t; beats[rw].rr=(uint16_t)d; rw=next;
        } else lostBeats++;
      }
      lastPeak=t; peakSeen=true;
    }
  }
  if(x<=350) above=false;
}
void startTimer() {
  ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
    TCCR1A=0; TCCR1B=0; TCNT1=0;
    OCR1A=(F_CPU/64UL/FS)-1;
    TCCR1B=_BV(WGM12)|_BV(CS11)|_BV(CS10);
    TIMSK1|=_BV(OCIE1A);
  }
}
uint32_t clockSample() {
  uint32_t t; ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { t=tick; } return t;
}
bool popBeat(Beat &b) {
  bool found=false;
  ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
    if(rrd!=rw) {
      b.at=beats[rrd].at; b.rr=beats[rrd].rr;
      rrd=(rrd+1)%NR; found=true;
    }
  }
  return found;
}

// Sortie texte fragmentee, jamais de print flottant ni d'attente volontaire.
char out[224], input[80];
uint16_t outLen=0,outPos=0;
uint8_t inLen=0;
bool inOverflow=false;
bool configReport=true, ackPending=false;
uint16_t ackId=0; uint8_t ackResult=0;
bool beatPending=false; uint32_t beatAt=0;
uint16_t bpm10=0, lastRR=0;
uint32_t lastValid=0;
bool validBeat=false;
uint8_t flags=0, lastFlags=0;
uint8_t candidate=0, stable=0;
uint32_t candidateAt=0;
uint16_t rrPrev=0;
uint8_t irregBits=0, irregCount=0;
uint32_t sumBpm=0,countBpm=0, periodStart=0, windowEpoch=0;
uint16_t windowAvg=0; bool windowReady=false;
bool urgent=false, radioAckPending=false;
uint16_t radioAckId=0;
uint8_t radioAckResult=0;
bool radioEnabled=RADIO_AU_DEMARRAGE;
uint32_t droppedOutputBeats=0;
uint16_t radioSent=0, radioErrors=0;
int16_t radioRSSI=32767, radioSNR=32767; // indisponible si le modem ne repond pas
uint32_t radioRxAt=0;
uint8_t radioState=0;  // 0 off, 1 init, 2 attente join, 3 connecte, 4 tx, 5 retry
uint8_t alertCode() {
  if(flags&16) return 5;
  if(flags&8) return 4;
  if(flags&1) return 1;
  if(flags&2) return 2;
  if(flags&4) return 3;
  return 0;
}
void analyse(Beat b) {
  bpm10=(uint16_t)((600UL*FS+b.rr/2)/b.rr);
  lastRR=b.rr; lastValid=b.at; validBeat=true;
  if(beatPending) droppedOutputBeats++;
  beatAt=b.at; beatPending=true;
  sumBpm+=bpm10; countBpm++;
  uint8_t k=bpm10>=cfg.high*10U?1:bpm10<=cfg.low*10U?2:0;
  if(k!=candidate) {candidate=k;candidateAt=b.at;stable=0;}
  if(k && b.at-candidateAt>=uint32_t(cfg.confirm)*FS) stable=k;
  if(!k) stable=0;
  if(rrPrev) {
    uint16_t diff=b.rr>rrPrev?b.rr-rrPrev:rrPrev-b.rr;
    irregBits=((irregBits<<1)|(uint32_t(diff)*4>rrPrev))&31;
    if(irregCount<5) irregCount++;
  }
  rrPrev=b.rr;
}
void updateFlags(uint32_t t) {
  uint32_t p; uint16_t span; bool ready, seen;
  ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {
    p=lastPeak; span=lastSpan; ready=qualityReady; seen=peakSeen;
  }
  uint8_t f=0;
  bool bad=ready && span<12; // indicateur technique a valider avec simulateur
  bool absent=t-(seen?p:0)>=PAUSE;
  bool stale=!validBeat || t-lastValid>PAUSE;
  if(bad || (stale && !absent && t>=PAUSE)) f|=16;
  if(absent && (cfg.options&2) && !bad) f|=8;
  if(stale || absent || bad) {
    stable=0; candidate=0; candidateAt=t; rrPrev=0;
    irregBits=0; irregCount=0;
  } else {
    f|=stable;
    if((cfg.options&1) && irregCount>=5 && __builtin_popcount(irregBits)>=3) f|=4;
  }
  flags=f;
  if(flags!=lastFlags) { urgent=true; lastFlags=flags; }
}
void resetAnalysis() {
  stable=0; candidate=0; candidateAt=clockSample();
  rrPrev=0; irregBits=0; irregCount=0;
}
bool queueText(const char *s) {
  if(outLen) return false;
  size_t n=strlen(s); if(n>=sizeof(out)) return false;
  memcpy(out,s,n+1); outLen=n; outPos=0; return true;
}
void finishText(int n) {
  if(n>0 && n<(int)sizeof(out)) {outLen=n;outPos=0;}
}
void drainUSB() {
  if(!outLen || !Serial) return;
  int room=Serial.availableForWrite();
  if(room<=0) return;
  uint16_t n=outLen-outPos;
  if(n>32) n=32;
  if(n>(uint16_t)room) n=room;
  outPos+=Serial.write((uint8_t*)out+outPos,n);
  if(outPos==outLen) outLen=outPos=0;
}
uint32_t lastStatus=0;
void produceUSB(uint32_t t) {
  if(outLen || !Serial) return;
  if(ackPending) {
    finishText(snprintf_P(out,sizeof(out),PSTR("A,%u,%u\n"),ackId,ackResult));
    ackPending=false; return;
  }
  if(configReport) {
    finishText(snprintf_P(out,sizeof(out),PSTR("C,2,%u,%u,%u,%u,%u,%u,%u\n"),
      cfg.low,cfg.high,cfg.confirm,cfg.period,cfg.options,(unsigned)radioEnabled,(unsigned)streamECG));
    configReport=false; return;
  }
  if(beatPending) {
    finishText(snprintf_P(out,sizeof(out),PSTR("B,%lu,%u,%u,%u,%u\n"),
      (unsigned long)beatAt,bpm10,lastRR,alertCode(),flags));
    beatPending=false; return;
  }
  if(t-lastStatus>=FS) {
    lastStatus=t; uint32_t lb,lr;
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) {lb=lostBlocks;lr=lostBeats;}
    uint16_t shown=(!validBeat || t-lastValid>PAUSE || (flags&24))?0:bpm10;
    finishText(snprintf_P(out,sizeof(out),PSTR("S,%lu,%u,%u,%u,%lu,%lu,%lu,%u,%u,%u,%d,%d,%lu\n"),
      (unsigned long)t,shown,alertCode(),flags,(unsigned long)lb,(unsigned long)lr,
      (unsigned long)droppedOutputBeats,radioState,radioSent,radioErrors,radioRSSI,radioSNR,(unsigned long)radioRxAt));
    return;
  }
  if(br!=bw) {
    // Le producteur ISR ne modifie pas un bloc publie avant liberation.
    uint8_t i=br;
    int pos=snprintf_P(out,sizeof(out),PSTR("E,%lu"),(unsigned long)blocks[i].first);
    for(uint8_t j=0;j<N && pos>0 && pos<(int)sizeof(out);j++) {
      pos+=snprintf_P(out+pos,sizeof(out)-pos,PSTR(",%u"),blocks[i].samples[j]);
    }
    br=(br+1)%NB;
    if(pos>0 && pos<(int)sizeof(out)-1) {
      out[pos++]='\n';out[pos]=0;finishText(pos);
    }
  }
}
bool number(const char *s,uint16_t &v) {
  if(!s || !*s) return false;
  uint32_t x=0;
  while(*s) {if(*s<'0'||*s>'9') return false;x=x*10+(*s++-'0');if(x>65535)return false;}
  v=x;return true;
}
uint8_t applyConfig(uint16_t low,uint16_t high,uint16_t conf,uint16_t period,uint16_t opts) {
  if(opts>3) return 1;
  Config c={low,high,conf,period,(uint8_t)opts};
  if(!valid(c)) return 1;
  cfg=c; saveConfig(); resetAnalysis();
  periodStart=clockSample();sumBpm=countBpm=0;windowReady=false;
  configReport=true; return 0;
}
void handleUSB(char *s) {
  char *save=nullptr,*cmd=strtok_r(s,",",&save);
  if(!cmd) return;
  if(!strcmp_P(cmd,PSTR("GET"))) {configReport=true;return;}
  if(ackPending) return; // attendre A avant une autre commande
  uint16_t v[6]={0}; uint8_t n=0; char *p;
  while((p=strtok_r(nullptr,",",&save))) {
    if(n>=6 || !number(p,v[n])) {return;}n++;
  }
  if(!n) return;
  ackId=v[0]; ackResult=1;
  if(!strcmp_P(cmd,PSTR("SET")) && n==6) ackResult=applyConfig(v[1],v[2],v[3],v[4],v[5]);
  else if(!strcmp_P(cmd,PSTR("DEFAULT")) && n==1) ackResult=applyConfig(50,130,10,300,3);
  else if(!strcmp_P(cmd,PSTR("RADIO")) && n==2 && v[1]<=1) {
    radioEnabled=v[1];configReport=true;ackResult=0;
  } else if(!strcmp_P(cmd,PSTR("ECG")) && n==2 && v[1]<=1) {
    ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { streamECG=v[1]; bpos=0;br=bw; }
    configReport=true;ackResult=0;
  }
  ackPending=true;
}
void readUSB() {
  for(uint8_t i=0;i<32 && Serial.available();i++) {
    int c=Serial.read();
    if(c=='\r') continue;
    if(c=='\n') {
      if(!inOverflow) {input[inLen]=0;handleUSB(input);}
      inLen=0;inOverflow=false;
    } else if(inLen<sizeof(input)-1) input[inLen++]=c;
    else inOverflow=true;
  }
}

// RN2483 : aucune attente readLine(), delay() ou ttn.sendBytes().
// Reprise des reglages EU868 de la bibliotheque 2.7.2 fournie.
enum Phase:uint8_t {OFF, WARM, SEND_INIT, WAIT_INIT, WAIT_JOIN_OK,
 WAIT_JOIN_END, READY, WAIT_TX_OK, WAIT_TX_END, SEND_RSSI, WAIT_RSSI, SEND_SNR, WAIT_SNR, BACKOFF};
Phase phase=OFF;
uint8_t initStep=0;
uint32_t deadline=0, lastRadioAttempt=0;
bool attemptedRadio=false, txAck=false;
uint8_t radioPos=0; bool radioOverflow=false;
char radioLine[80], cmdBuf[64], devEui[17];
uint32_t txWindowEpoch=0;
bool retryJoinOnly=false;
bool txPeriodic=false,txUrgent=false;
bool credentialsValid() {
  if(strlen(appEui)!=16 || strlen(appKey)!=32) return false;
  for(uint8_t i=0;i<16;i++) if(!isxdigit(appEui[i])) return false;
  for(uint8_t i=0;i<32;i++) if(!isxdigit(appKey[i])) return false;
  return true;
}
bool elapsed(uint32_t now,uint32_t target) {return (int32_t)(now-target)>=0;}
bool sendCommand(const char *s) {
  size_t n=strlen(s); if(n+2>(size_t)Serial1.availableForWrite()) return false;
  Serial1.write((const uint8_t*)s,n);Serial1.write('\r');Serial1.write('\n');return true;
}
void failRadio(uint32_t now) {
  radioErrors++;radioState=5;phase=BACKOFF;deadline=now+60000;retryJoinOnly=false;
  if(txUrgent) urgent=true;
  txUrgent=txPeriodic=txAck=false;
}
bool prepareInit() {
  switch(initStep) {
    case 0:strcpy_P(cmdBuf,PSTR("sys get ver"));break;
    case 1:strcpy_P(cmdBuf,PSTR("sys reset"));break;
    case 2:strcpy_P(cmdBuf,PSTR("sys get ver"));break;
    case 3:strcpy_P(cmdBuf,PSTR("sys get hweui"));break;
    case 4:snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set deveui %s"),devEui);break;
    case 5:snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set appeui %s"),appEui);break;
    case 6:snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set appkey %s"),appKey);break;
    case 7:strcpy_P(cmdBuf,PSTR("mac set adr off"));break;
    case 8:strcpy_P(cmdBuf,PSTR("mac set rx2 3 869525000"));break;
    case 9:strcpy_P(cmdBuf,PSTR("mac set ch drrange 1 0 6"));break;
    case 10:case 11:case 12:
      snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set ch dcycle %u 299"),initStep-10);break;
    case 33:strcpy_P(cmdBuf,PSTR("mac set pwridx 1"));break;
    case 34:strcpy_P(cmdBuf,PSTR("mac set retx 7"));break;
    case 35:strcpy_P(cmdBuf,PSTR("mac set dr 5"));break;
    case 36:strcpy_P(cmdBuf,PSTR("mac set class a"));break;
    case 37:strcpy_P(cmdBuf,PSTR("mac join otaa"));break;
    default: {
      if(initStep<13 || initStep>32) return false;
      uint8_t k=initStep-13,ch=3+k/4;
      switch(k%4) {
        case 0:snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set ch freq %u %lu"),ch,867100000UL+(ch-3)*200000UL);break;
        case 1:snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set ch drrange %u 0 5"),ch);break;
        case 2:snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set ch dcycle %u 499"),ch);break;
        case 3:snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac set ch status %u on"),ch);break;
      }
    }
  }return true;
}
int hexNibble(char c) {
  if(c>='0'&&c<='9')return c-'0';
  if(c>='a'&&c<='f')return c-'a'+10;
  if(c>='A'&&c<='F')return c-'A'+10;
  return -1;
}
void downlink(char *s) {
  // mac_rx 10 HEX : version, id16, low16, high16, confirm16, period16, options8.
  char *p=strchr(s,' ');if(!p)return;
  p++;char *end=strchr(p,' ');if(!end)return;*end=0;
  if(strcmp_P(p,PSTR("10")) || strlen(end+1)!=24) return;
  uint8_t b[12];
  for(uint8_t i=0;i<12;i++) {
    int a=hexNibble(end[1+2*i]),z=hexNibble(end[2+2*i]);if(a<0||z<0)return;
    b[i]=(a<<4)|z;
  }
  if(b[0]!=2)return;
  radioAckId=(uint16_t(b[1])<<8)|b[2];
  radioAckResult=applyConfig((uint16_t(b[3])<<8)|b[4],(uint16_t(b[5])<<8)|b[6],
                         (uint16_t(b[7])<<8)|b[8],(uint16_t(b[9])<<8)|b[10],b[11]);
  radioAckPending=true;
}
void txSuccess() {
  radioSent++; if(txPeriodic && txWindowEpoch==windowEpoch)windowReady=false;
  if(txAck) radioAckPending=false;
  txAck=txPeriodic=txUrgent=false;
}
void handleRadioLine(uint32_t now) {
  if(!radioLine[0])return;
  bool ok=!strcmp_P(radioLine,PSTR("ok"));
  switch(phase) {
    case WAIT_INIT:
      if(initStep==0 || initStep==1 || initStep==2) {
        if(strncmp_P(radioLine,PSTR("RN2483"),6)) {failRadio(now);return;}
      } else if(initStep==3) {
        if(strlen(radioLine)!=16) {failRadio(now);return;}
        for(uint8_t i=0;i<16;i++)if(hexNibble(radioLine[i])<0){failRadio(now);return;}
        strcpy(devEui,radioLine);
      } else if(!ok) {
        // class A est deja le mode par defaut sur les anciens firmwares.
        if(initStep!=36) {failRadio(now);return;}
      }
      initStep++;
      if(initStep==2) {phase=WARM;deadline=now+250;}
      else phase=SEND_INIT;
      return;
    case WAIT_JOIN_OK:
      if(ok){phase=WAIT_JOIN_END;deadline=now+15000;}
      else {failRadio(now);retryJoinOnly=true;}
      return;
    case WAIT_JOIN_END:
      if(!strcmp_P(radioLine,PSTR("accepted"))) {phase=READY;radioState=3;}
      else {failRadio(now);retryJoinOnly=true;}
      return;
    case WAIT_TX_OK:
      if(ok){phase=WAIT_TX_END;deadline=now+15000;}
      else if(!strcmp_P(radioLine,PSTR("no_free_ch")) || !strcmp_P(radioLine,PSTR("busy"))) {
        radioErrors++;if(txUrgent)urgent=true;txUrgent=txPeriodic=txAck=false;phase=READY;radioState=3;
      } else failRadio(now);
      return;
    case WAIT_TX_END:
      if(!strcmp_P(radioLine,PSTR("mac_tx_ok"))) {
        txSuccess();phase=READY;radioState=3;
      } else if(!strncmp_P(radioLine,PSTR("mac_rx "),7)) {
        txSuccess(); downlink(radioLine);
        radioRSSI=radioSNR=32767;radioRxAt=clockSample();
        phase=SEND_RSSI;deadline=now+2000;
      } else failRadio(now);
      return;
    case WAIT_RSSI: case WAIT_SNR: {
      char *e; long v=strtol(radioLine,&e,10);
      bool numeric=e!=radioLine && *e==0;
      if(phase==WAIT_RSSI) {
        if(numeric && v>=-254 && v<0)radioRSSI=v;
        phase=SEND_SNR;deadline=now+2000;
      } else {
        if(numeric && v>=-127 && v<=127)radioSNR=v;
        phase=READY;radioState=3;
      }
      return;
    }
    default:return;
  }
}
void pollRadio(uint32_t now) {
  for(uint8_t i=0;i<64 && Serial1.available();i++) {
    int c=Serial1.read();if(c=='\r')continue;
    if(c=='\n') {
      if(!radioOverflow){radioLine[radioPos]=0;handleRadioLine(now);}
      radioPos=0;radioOverflow=false;
    } else if(radioPos<sizeof(radioLine)-1)radioLine[radioPos++]=c;
    else radioOverflow=true;
  }
}
void manageRadio(uint32_t t) {
  uint32_t now=millis();
  pollRadio(now);
  if(!radioEnabled) {
    if(txUrgent)urgent=true;
    phase=OFF;radioState=0;txUrgent=txPeriodic=txAck=false;return;
  }
  if(phase==OFF) {
    if(!credentialsValid()){radioState=5;return;}
    radioState=1;initStep=0;phase=WARM;deadline=now+250;return;
  }
  if(phase==WARM && elapsed(now,deadline)) {
    if(Serial1.availableForWrite()<4)return;
    Serial1.write((uint8_t)0);Serial1.write((uint8_t)0x55);Serial1.write('\r');Serial1.write('\n');
    phase=SEND_INIT;return;
  }
  if(phase==SEND_INIT) {
    if(!prepareInit()) {failRadio(now);return;}
    if(!sendCommand(cmdBuf))return;
    deadline=now+3000;
    if(initStep==37){phase=WAIT_JOIN_OK;radioState=2;}else phase=WAIT_INIT;
    return;
  }
  if(phase==BACKOFF) {
    if(elapsed(now,deadline)) {
      if(retryJoinOnly){initStep=37;phase=SEND_INIT;}
      else phase=OFF;
    }
    return;
  }
  if(phase==SEND_RSSI || phase==SEND_SNR) {
    bool rssi=phase==SEND_RSSI;
    if(rssi)strcpy_P(cmdBuf,PSTR("radio get rssi"));
    else strcpy_P(cmdBuf,PSTR("radio get snr"));
    if(sendCommand(cmdBuf)){phase=rssi?WAIT_RSSI:WAIT_SNR;deadline=now+2000;}
    else if(elapsed(now,deadline)){phase=READY;radioState=3;}
    return;
  }
  if((phase==WAIT_RSSI || phase==WAIT_SNR) && elapsed(now,deadline)) {
    phase=READY;radioState=3;return;
  }
  if(phase!=READY) {
    if(phase!=WARM && elapsed(now,deadline)) failRadio(now);
    return;
  }
  // Limitation de debit, y compris les alertes et confirmations.
  // Le modem reste responsable des contraintes de temps d'antenne EU868.
  if(attemptedRadio && now-lastRadioAttempt<30000) return;
  bool due=windowReady;
  if(!radioAckPending && !urgent && !due)return;
  txAck=radioAckPending;
  txUrgent=!txAck && urgent;
  txPeriodic=!txAck && !txUrgent && due;
  if(txAck) snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac tx uncnf 11 02%04X%02X"),radioAckId,radioAckResult);
  else {
    uint16_t value=(!validBeat || t-lastValid>PAUSE || (flags&24))?0:bpm10;
    if(txPeriodic && value!=0)value=windowAvg;
    snprintf_P(cmdBuf,sizeof(cmdBuf),PSTR("mac tx uncnf 1 %04X%02X"),value,alertCode());
  }
  if(!sendCommand(cmdBuf)){txAck=txUrgent=txPeriodic=false; return;}
  attemptedRadio=true;lastRadioAttempt=now;
  if(txUrgent)urgent=false;
  if(txPeriodic)txWindowEpoch=windowEpoch;
  phase=WAIT_TX_OK;radioState=4;deadline=now+3000;
}

void setup() {
  loadConfig();Serial.begin(115200);Serial1.begin(57600);
  pinMode(A0,INPUT);startTimer();
}
void loop() {
  Beat b; for(uint8_t i=0;i<NR && popBeat(b);i++) analyse(b);
  uint32_t t=clockSample();updateFlags(t);
  // Fenetres de taille fixe meme sans reseau : garde uniquement la derniere.
  if(t-periodStart>=uint32_t(cfg.period)*FS) {
    windowAvg=countBpm?sumBpm/countBpm:0;windowReady=true;windowEpoch=t;
    sumBpm=countBpm=0;periodStart=t;
  }
  readUSB();drainUSB();produceUSB(t);drainUSB();
  manageRadio(t);
}
