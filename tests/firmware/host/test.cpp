#include "Arduino.h"
#include "EEPROM.h"
#include <cassert>
#include <iostream>
#include <sstream>
uint8_t TCCR1A,TCCR1B,TIMSK1;
uint16_t TCNT1,OCR1A,adc;
uint32_t virtualMs;
FakeSerial Serial,Serial1;
FakeEEPROM EEPROM;
#include "../../../arduino/LoRaPulse/LoRaPulse.ino"
void sample(uint16_t x) {
 adc=x; TIMER1_COMPA_vect(); virtualMs=uint64_t(tick)*1000/FS;
 for(int k=0;k<8;k++)loop();
}
int main(int argc,char** argv){
 assert(argc==2);setup();
 int bpm=atoi(argv[1]);
 if(bpm) {
   int rr=21600/bpm;
   for(int i=0;i<FS*40;i++)sample(i%rr<8?420:330);
   assert(abs(int(bpm10)-bpm*10)<=5);
   assert(alertCode()==(bpm>=130?1:bpm<=50?2:0));
 } else {
   for(int i=0;i<FS*20;i++)sample(330);
   assert(alertCode()==5);
 }
 assert(lostBlocks==0 && lostBeats==0);
 std::istringstream lines(Serial.output);std::string line;
 unsigned long previous=0;unsigned ecg=0;
 while(getline(lines,line)){
   if(line.compare(0,2,"E,")==0){
     unsigned long first=strtoul(line.c_str()+2,nullptr,10);
     assert(!previous || first==previous+36); previous=first;
     unsigned commas=0;for(char c:line)commas+=c==',';assert(commas==37);ecg++;
   }
 }
 assert(ecg>=199);
 Serial.feed("SET,1,55,140,5,300,3\n");
 for(int k=0;k<100;k++)loop();
 assert(cfg.low==55 && cfg.high==140 && cfg.confirm==5);
 assert(Serial.output.find("A,1,0\n")!=std::string::npos);
 Serial.feed("SET,2,150,100,5,300,3\n");
 for(int k=0;k<100;k++)loop();
 assert(cfg.low==55 && Serial.output.find("A,2,1\n")!=std::string::npos);
 char dl[]="mac_rx 10 02002A003C00960008012C03";
 downlink(dl);assert(cfg.low==60 && cfg.high==150 && cfg.confirm==8 && radioAckId==42 && radioAckResult==0);
 for(int i=0;i<=37;i++){initStep=i;assert(prepareInit());assert(strlen(cmdBuf)<64);}
 // Modem simule : une attente de reponse radio ne suspend pas l'acquisition.
 radioEnabled=true;phase=READY;radioAckPending=false;urgent=true;attemptedRadio=false;
 loop();assert(phase==WAIT_TX_OK);
 Serial1.feed("ok\r\n");loop();assert(phase==WAIT_TX_END);
 uint32_t before=tick;unsigned long lost=lostBlocks;
 for(int i=0;i<FS*3;i++)sample(i%300<8?420:330);
 assert(tick==before+FS*3 && lostBlocks==lost && phase==WAIT_TX_END);
 Serial1.feed("mac_rx 10 02002B003C00960008012C03\r\n");loop();
 assert(radioAckId==43 && radioAckResult==0 && cfg.low==60 && cfg.high==150);
 loop();assert(phase==WAIT_RSSI);Serial1.feed("-92\r\n");loop();
 loop();assert(phase==WAIT_SNR);Serial1.feed("6\r\n");loop();
 assert(phase==READY && radioRSSI==-92 && radioSNR==6);
 // Saturation USB simulee : le compteur signale les blocs perdus.
 Serial.room=0;before=tick;lost=lostBlocks;
 for(int i=0;i<FS;i++)sample(i%300<8?420:330);
 assert(tick==before+FS && lostBlocks>lost);
 Serial.room=64;
 std::cout<<bpm<<" BPM: "<<ecg<<" ECG batches; alert, config, protocol OK\n";
}
