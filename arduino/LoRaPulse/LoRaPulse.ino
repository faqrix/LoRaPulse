#include "secrets.h"
#include <TheThingsNetwork.h>
#include <avr/interrupt.h>

// =====================================================
// LORAPULSE - HOLTER ECG
// Arduino Leonardo / The Things Uno
//
// ECG : 360 Hz
// Serial local compact : BPMx10,ALERTE
//
// Exemples :
// 724,0  -> 72.4 BPM / normal
// 1312,1 -> 131.2 BPM / alerte haute
// 487,2  -> 48.7 BPM / alerte basse
// =====================================================


// =====================================================
// MODES D'UTILISATION
// =====================================================

// 1 = actif
// 0 = désactivé

#define ACTIVER_LORA          1
#define ACTIVER_SERIAL_LOCAL  1
#define ACTIVER_DEBUG         0


// =====================================================
// DEBITS SERIAL
// =====================================================

#define BAUD_USB   115200
#define BAUD_LORA   57600


// =====================================================
// CONFIGURATION TTN
// =====================================================

#define loraSerial Serial1
#define usbSerial  Serial

#define freqPlan TTN_FP_EU868





// =====================================================
// FLUX SILENCIEUX POUR TTN
// =====================================================
//
// Lorsque le debug est désactivé, on évite que la
// bibliothèque TTN écrive des informations sur le même
// port USB que les données ECG destinées à la Raspberry.
// =====================================================

class NullStream : public Stream
{
  public:

    int available()
    {
      return 0;
    }

    int read()
    {
      return -1;
    }

    int peek()
    {
      return -1;
    }

    void flush()
    {
    }

    size_t write(uint8_t)
    {
      return 1;
    }
};

NullStream nullStream;


#if ACTIVER_DEBUG

TheThingsNetwork ttn(
  loraSerial,
  usbSerial,
  freqPlan
);

#else

TheThingsNetwork ttn(
  loraSerial,
  nullStream,
  freqPlan
);

#endif


// =====================================================
// MACROS DEBUG
// =====================================================

#if ACTIVER_DEBUG

  #define DEBUG_PRINT(x)    usbSerial.print(x)
  #define DEBUG_PRINTLN(x)  usbSerial.println(x)

#else

  #define DEBUG_PRINT(x)
  #define DEBUG_PRINTLN(x)

#endif


// =====================================================
// CONFIGURATION ECG
// =====================================================

const uint8_t ecgPin = A0;


// -----------------------------------------------------
// FREQUENCE ECG
// -----------------------------------------------------
//
// Profil simulateur :
// 3600 points / 10 secondes
//
// => 360 Hz
//
// Période théorique :
// 1 / 360 = 2.777... ms
// -----------------------------------------------------

#define FREQUENCE_ECG 360UL


// =====================================================
// SEUIL ECG
// =====================================================

// Franchissement montant pour détecter un complexe R
const int seuilECG = 370;

// Petit hystérésis pour éviter :
//
// 369 -> 371 -> 369 -> 371
//
// d'être interprété comme plusieurs pics.
//
// À ajuster si nécessaire selon vos profils ECG.
//
const int seuilRetourECG = 350;


// =====================================================
// PERIODE REFRACTAIRE
// =====================================================
//
// 300 ms
//
// à 360 Hz :
//
// 360 × 0.300 = 108 échantillons
//
// Aucun nouveau pic R ne peut être accepté avant cela.
// =====================================================

const uint16_t echantillonsRefractaires =
  (FREQUENCE_ECG * 300UL) / 1000UL;


// =====================================================
// LIMITES BPM
// =====================================================

const uint16_t bpmMinimum = 20;
const uint16_t bpmMaximum = 250;


// Intervalle RR maximum correspondant à 20 BPM
//
// 60 / 20 = 3 secondes
//
// 3 × 360 = 1080 échantillons
//
const uint16_t rrMaximum =
  (60UL * FREQUENCE_ECG) / bpmMinimum;


// Intervalle RR minimum correspondant à 250 BPM
//
// 60 / 250 = 0.24 seconde
//
// 0.24 × 360 ≈ 86 échantillons
//
const uint16_t rrMinimum =
  (60UL * FREQUENCE_ECG) / bpmMaximum;


// =====================================================
// COMPTEUR ECG
// =====================================================
//
// Incrémenté exactement une fois par acquisition.
//
// Il permet de mesurer le RR sans dépendre de millis().
// =====================================================

volatile uint32_t compteurEchantillons = 0;

volatile uint32_t dernierPicEchantillon = 0;

volatile bool auDessusDuSeuil = false;


// =====================================================
// EVENEMENTS DE BATTEMENTS
// =====================================================
//
// L'interruption ne calcule PAS le BPM.
//
// Elle enregistre uniquement :
//
// - intervalle RR
// - position temporelle du battement
//
// Cela permet à loop() de faire tranquillement :
//
// - calcul BPM
// - Serial
// - alertes
// - LoRa
//
// sans perturber l'acquisition ECG.
// =====================================================

struct EvenementBattement
{
  uint16_t rr;
  uint32_t echantillon;
};


#define TAILLE_FILE_RR 32

volatile EvenementBattement fileRR[TAILLE_FILE_RR];

volatile uint8_t indexEcritureRR = 0;
volatile uint8_t indexLectureRR  = 0;

volatile uint16_t battementsPerdus = 0;


// =====================================================
// BPM
// =====================================================

float bpmInstantane = 0.0;


// =====================================================
// MOYENNE BPM LORA
// =====================================================

float sommeBpm = 0.0;

uint32_t nombreBpm = 0;


// 5 minutes en nombre d'échantillons ECG
//
// 5 × 60 × 360
// = 108 000 échantillons
//
const uint32_t periodeLoRaEchantillons =
  5UL * 60UL * FREQUENCE_ECG;

uint32_t dernierEnvoiLoRaEchantillon = 0;


// =====================================================
// ALERTES
// =====================================================

const uint16_t seuilHaut = 130;
const uint16_t seuilBas  = 50;


// 10 secondes de confirmation
//
// 10 × 360 = 3600 échantillons
//
const uint32_t dureeConfirmationAlerteEchantillons =
  10UL * FREQUENCE_ECG;


uint32_t debutAlerteHauteEchantillon = 0;
uint32_t debutAlerteBasseEchantillon = 0;


// 0 = normal
// 1 = BPM trop élevé
// 2 = BPM trop bas

byte alerte = 0;


// Empêche plusieurs transmissions urgentes
// pour une même période d'alerte.

bool alerteUrgenteEnvoyee = false;


// =====================================================
// PROTOTYPES
// =====================================================

void configurerTimerECG();

bool recupererBattement(
  EvenementBattement &evenement
);

void traiterBattement(
  const EvenementBattement &evenement
);

void mettreAJourAlerte(
  float bpm,
  uint32_t echantillon
);

void verifierEnvoiLoRaPeriodique();

void envoyerSerialLocal(
  float bpm,
  byte etatAlerte
);

void envoyerLoRa(
  float bpm,
  byte etatAlerte
);

uint32_t lireCompteurEchantillons();


// =====================================================
// SETUP
// =====================================================

void setup()
{
  // ---------------------------------------------------
  // SERIAL USB
  // ---------------------------------------------------

  if (
    ACTIVER_SERIAL_LOCAL ||
    ACTIVER_DEBUG
  )
  {
    usbSerial.begin(BAUD_USB);

    unsigned long t0 = millis();

    while (
      !usbSerial &&
      millis() - t0 < 3000
    )
    {
      ;
    }
  }


  DEBUG_PRINTLN("");
  DEBUG_PRINTLN("=== LoRaPulse ===");
  DEBUG_PRINTLN("Initialisation...");


  // ---------------------------------------------------
  // LORA / TTN
  // ---------------------------------------------------

  if (ACTIVER_LORA)
  {
    loraSerial.begin(BAUD_LORA);

    DEBUG_PRINTLN(
      "Connexion TTN..."
    );

    ttn.join(
      appEui,
      appKey
    );

    DEBUG_PRINTLN(
      "Connexion TTN terminee"
    );
  }


  // ---------------------------------------------------
  // DEMARRAGE ACQUISITION ECG
  // ---------------------------------------------------
  //
  // On démarre le timer APRÈS l'initialisation TTN.
  //
  // Une fois lancé, le timer prend la priorité sur
  // le reste de l'application.
  // ---------------------------------------------------

  configurerTimerECG();


  dernierEnvoiLoRaEchantillon =
    lireCompteurEchantillons();


  DEBUG_PRINTLN(
    "Acquisition ECG 360 Hz active"
  );
}


// =====================================================
// LOOP PRINCIPALE
// =====================================================

void loop()
{
  EvenementBattement evenement;


  // ===================================================
  // 1. TRAITER TOUS LES BATTEMENTS EN ATTENTE
  // ===================================================

  while (
    recupererBattement(evenement)
  )
  {
    traiterBattement(evenement);
  }


  // ===================================================
  // 2. ENVOI LORA PERIODIQUE
  // ===================================================

  verifierEnvoiLoRaPeriodique();


  // ===================================================
  // 3. DEBUG EVENTUEL
  // ===================================================

#if ACTIVER_DEBUG

  static uint16_t anciensBattementsPerdus = 0;

  uint16_t pertes;

  noInterrupts();

  pertes = battementsPerdus;

  interrupts();


  if (
    pertes != anciensBattementsPerdus
  )
  {
    DEBUG_PRINT(
      "Attention : battements perdus dans la file : "
    );

    DEBUG_PRINTLN(
      pertes
    );

    anciensBattementsPerdus = pertes;
  }

#endif
}


// =====================================================
// TIMER 1 - ACQUISITION 360 Hz
// =====================================================
//
// Leonardo / ATmega32U4 : 16 MHz
//
// Timer1 CTC
// Prescaler = 64
//
// 16 000 000 / 64 = 250 000 Hz
//
// 250 000 / 360 ≈ 694.44
//
// OCR1A = 693
//
// fréquence réelle ≈ 360.23 Hz
//
// L'écart avec 360 Hz est négligeable pour notre
// application ECG.
// =====================================================

void configurerTimerECG()
{
  noInterrupts();


  // Reset Timer1

  TCCR1A = 0;
  TCCR1B = 0;

  TCNT1 = 0;


  // Valeur pour environ 360 Hz

  OCR1A =
    (F_CPU / 64UL / FREQUENCE_ECG) - 1;


  // Mode CTC :
  // compteur remis à zéro sur OCR1A

  TCCR1B |= (1 << WGM12);


  // Prescaler /64

  TCCR1B |=
    (1 << CS11) |
    (1 << CS10);


  // Active l'interruption Compare A

  TIMSK1 |=
    (1 << OCIE1A);


  interrupts();
}


// =====================================================
// INTERRUPTION ECG
// =====================================================
//
// IMPORTANT :
//
// Cette fonction doit rester TRÈS courte.
//
// INTERDIT ici :
//
// Serial.print()
// LoRa
// delay()
// millis()
// calcul flottant
//
// Elle fait uniquement :
//
// 1. analogRead
// 2. détection du front montant
// 3. mesure RR
// 4. mise en file
// =====================================================

ISR(TIMER1_COMPA_vect)
{
  // ---------------------------------------------------
  // ACQUISITION ECG
  // ---------------------------------------------------

  int ecg = analogRead(ecgPin);


  compteurEchantillons++;


  uint32_t maintenant =
    compteurEchantillons;


  // ---------------------------------------------------
  // DETECTION FRONT MONTANT
  // ---------------------------------------------------

  if (
    ecg >= seuilECG &&
    !auDessusDuSeuil
  )
  {
    auDessusDuSeuil = true;


    // -----------------------------------------------
    // PREMIER PIC
    // -----------------------------------------------

    if (
      dernierPicEchantillon == 0
    )
    {
      dernierPicEchantillon =
        maintenant;
    }

    else
    {
      uint32_t delta =
        maintenant -
        dernierPicEchantillon;


      // ---------------------------------------------
      // PERIODE REFRACTAIRE
      // ---------------------------------------------

      if (
        delta >
        echantillonsRefractaires
      )
      {
        dernierPicEchantillon =
          maintenant;


        // -------------------------------------------
        // RR PHYSIOLOGIQUEMENT ACCEPTABLE
        // -------------------------------------------

        if (
          delta >= rrMinimum &&
          delta <= rrMaximum
        )
        {
          uint8_t prochainIndex =
            indexEcritureRR + 1;


          if (
            prochainIndex >=
            TAILLE_FILE_RR
          )
          {
            prochainIndex = 0;
          }


          // -----------------------------------------
          // FILE NON PLEINE
          // -----------------------------------------

          if (
            prochainIndex !=
            indexLectureRR
          )
          {
            fileRR[indexEcritureRR].rr =
              (uint16_t)delta;

            fileRR[indexEcritureRR].echantillon =
              maintenant;


            indexEcritureRR =
              prochainIndex;
          }

          else
          {
            // File pleine :
            // on ne bloque jamais l'ECG.

            battementsPerdus++;
          }
        }
      }
    }
  }


  // ---------------------------------------------------
  // HYSTERESIS
  // ---------------------------------------------------
  //
  // On n'autorise un nouveau front montant qu'une fois
  // que l'ECG est clairement redescendu.
  // ---------------------------------------------------

  if (
    ecg <= seuilRetourECG
  )
  {
    auDessusDuSeuil = false;
  }
}


// =====================================================
// RECUPERER UN BATTEMENT DE LA FILE
// =====================================================

bool recupererBattement(
  EvenementBattement &evenement
)
{
  bool disponible = false;


  noInterrupts();


  if (
    indexLectureRR !=
    indexEcritureRR
  )
  {
    evenement.rr =
      fileRR[indexLectureRR].rr;

    evenement.echantillon =
      fileRR[indexLectureRR].echantillon;


    indexLectureRR++;


    if (
      indexLectureRR >=
      TAILLE_FILE_RR
    )
    {
      indexLectureRR = 0;
    }


    disponible = true;
  }


  interrupts();


  return disponible;
}


// =====================================================
// TRAITEMENT D'UN BATTEMENT
// =====================================================

void traiterBattement(
  const EvenementBattement &evenement
)
{
  // ---------------------------------------------------
  // CALCUL BPM
  // ---------------------------------------------------
  //
  // BPM =
  //
  // 60 × fréquence échantillonnage
  // --------------------------------
  // nombre échantillons entre deux R
  //
  // à 360 Hz :
  //
  // BPM = 21600 / RR
  // ---------------------------------------------------

  float bpm =
    (60.0 * FREQUENCE_ECG) /
    evenement.rr;


  // Protection supplémentaire

  if (
    bpm < bpmMinimum ||
    bpm > bpmMaximum
  )
  {
    return;
  }


  bpmInstantane = bpm;


  // ---------------------------------------------------
  // MOYENNE POUR LORA
  // ---------------------------------------------------

  sommeBpm += bpm;
  nombreBpm++;


  // ---------------------------------------------------
  // ALERTES
  // ---------------------------------------------------

  mettreAJourAlerte(
    bpm,
    evenement.echantillon
  );


  // ---------------------------------------------------
  // AFFICHAGE LOCAL RASPBERRY
  // ---------------------------------------------------

  envoyerSerialLocal(
    bpm,
    alerte
  );


#if ACTIVER_DEBUG

  DEBUG_PRINT("RR=");
  DEBUG_PRINT(evenement.rr);

  DEBUG_PRINT(" BPM=");
  DEBUG_PRINT(bpm);

  DEBUG_PRINT(" alerte=");
  DEBUG_PRINTLN(alerte);

#endif
}


// =====================================================
// GESTION DES ALERTES
// =====================================================
//
// Contrairement à l'ancien code, les 10 secondes ne
// sont pas mesurées avec millis().
//
// Elles sont mesurées directement dans la chronologie
// ECG.
//
// Donc même si LoRa bloque momentanément loop(),
// la durée ECG reste correcte.
// =====================================================

void mettreAJourAlerte(
  float bpm,
  uint32_t echantillon
)
{
  // ===================================================
  // BPM HAUT
  // ===================================================

  if (
    bpm >= seuilHaut
  )
  {
    debutAlerteBasseEchantillon = 0;


    if (
      debutAlerteHauteEchantillon == 0
    )
    {
      debutAlerteHauteEchantillon =
        echantillon;
    }


    if (
      echantillon -
      debutAlerteHauteEchantillon >=
      dureeConfirmationAlerteEchantillons
    )
    {
      alerte = 1;


      if (
        ACTIVER_LORA &&
        !alerteUrgenteEnvoyee
      )
      {
        envoyerLoRa(
          bpm,
          alerte
        );


        alerteUrgenteEnvoyee = true;


        DEBUG_PRINTLN(
          "ALERTE LORA HAUTE"
        );
      }
    }
  }


  // ===================================================
  // BPM BAS
  // ===================================================

  else if (
    bpm <= seuilBas
  )
  {
    debutAlerteHauteEchantillon = 0;


    if (
      debutAlerteBasseEchantillon == 0
    )
    {
      debutAlerteBasseEchantillon =
        echantillon;
    }


    if (
      echantillon -
      debutAlerteBasseEchantillon >=
      dureeConfirmationAlerteEchantillons
    )
    {
      alerte = 2;


      if (
        ACTIVER_LORA &&
        !alerteUrgenteEnvoyee
      )
      {
        envoyerLoRa(
          bpm,
          alerte
        );


        alerteUrgenteEnvoyee = true;


        DEBUG_PRINTLN(
          "ALERTE LORA BASSE"
        );
      }
    }
  }


  // ===================================================
  // RETOUR NORMAL
  // ===================================================

  else
  {
    alerte = 0;


    debutAlerteHauteEchantillon = 0;
    debutAlerteBasseEchantillon = 0;


    alerteUrgenteEnvoyee = false;
  }
}


// =====================================================
// SERIAL LOCAL COMPACT
// =====================================================
//
// Format :
//
// BPMx10,ALERTE
//
// Exemple :
//
// 724,0
//
// = 72.4 BPM
// = aucune alerte
//
// Le BPM est converti en entier pour éviter l'envoi
// d'un float sous forme texte.
// =====================================================

void envoyerSerialLocal(
  float bpm,
  byte etatAlerte
)
{
  if (
    !ACTIVER_SERIAL_LOCAL
  )
  {
    return;
  }


  // ---------------------------------------------------
  // SI LE BUFFER USB EST OCCUPE :
  //
  // on préfère abandonner CET affichage plutôt que
  // bloquer le traitement principal.
  //
  // L'acquisition ECG continue de toute façon dans
  // l'interruption Timer1.
  // ---------------------------------------------------

  if (
    usbSerial.availableForWrite() < 8
  )
  {
    return;
  }


  uint16_t bpmInt =
    (uint16_t)(
      bpm * 10.0 + 0.5
    );


  usbSerial.print(
    bpmInt
  );

  usbSerial.write(',');

  usbSerial.println(
    etatAlerte
  );
}


// =====================================================
// ENVOI LORA PERIODIQUE
// =====================================================

void verifierEnvoiLoRaPeriodique()
{
  if (
    !ACTIVER_LORA
  )
  {
    return;
  }


  uint32_t maintenant =
    lireCompteurEchantillons();


  if (
    maintenant -
    dernierEnvoiLoRaEchantillon <
    periodeLoRaEchantillons
  )
  {
    return;
  }


  // On conserve une période stable.

  dernierEnvoiLoRaEchantillon +=
    periodeLoRaEchantillons;


  float bpmMoyen = 0.0;


  if (
    nombreBpm > 0
  )
  {
    bpmMoyen =
      sommeBpm /
      nombreBpm;
  }


  envoyerLoRa(
    bpmMoyen,
    alerte
  );


  sommeBpm = 0.0;
  nombreBpm = 0;
}


// =====================================================
// ENVOI LORA
// =====================================================
//
// Payload 3 octets :
//
// [0] BPM high byte
// [1] BPM low byte
// [2] alerte
//
// BPM envoyé ×10.
//
// Exemple :
//
// 72.4 BPM
//
// 724 = 0x02D4
//
// Payload :
//
// 02 D4 00
// =====================================================

void envoyerLoRa(
  float bpm,
  byte etatAlerte
)
{
  if (
    !ACTIVER_LORA
  )
  {
    return;
  }


  uint16_t bpmInt =
    (uint16_t)(
      bpm * 10.0 + 0.5
    );


  byte payload[3];


  payload[0] =
    highByte(bpmInt);

  payload[1] =
    lowByte(bpmInt);

  payload[2] =
    etatAlerte;


#if ACTIVER_DEBUG

  DEBUG_PRINT(
    "LoRa : "
  );


  for (
    uint8_t i = 0;
    i < sizeof(payload);
    i++
  )
  {
    if (
      payload[i] < 16
    )
    {
      usbSerial.print("0");
    }


    usbSerial.print(
      payload[i],
      HEX
    );


    usbSerial.print(" ");
  }


  usbSerial.println();

#endif


  // ---------------------------------------------------
  // CET APPEL PEUT ETRE BLOQUANT.
  //
  // Mais Timer1 continue normalement à déclencher les
  // acquisitions ECG et à stocker les battements dans
  // la file RR.
  // ---------------------------------------------------

  ttn.sendBytes(
    payload,
    sizeof(payload)
  );
}


// =====================================================
// LECTURE ATOMIQUE COMPTEUR 32 BITS
// =====================================================
//
// Sur AVR 8 bits, une variable uint32_t ne peut pas
// être lue atomiquement.
//
// On bloque donc les interruptions quelques cycles.
// =====================================================

uint32_t lireCompteurEchantillons()
{
  uint32_t valeur;


  noInterrupts();

  valeur =
    compteurEchantillons;

  interrupts();


  return valeur;
}