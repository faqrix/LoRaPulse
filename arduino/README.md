# Arduino — LoRaPulse V2

## Installation

1. Sauvegarder le sketch V1 dans son dossier d'origine. Ne pas modifier/supprimer la bibliothèque TheThingsNetwork 2.7.2.
2. Ouvrir `arduino/LoRaPulse/LoRaPulse.ino` dans Arduino IDE.
3. Sélectionner **Arduino Leonardo**, puis le port COM de la Things Uno.
4. Cliquer sur Vérifier, vérifier la mémoire Flash et la SRAM, puis téléverser si la compilation réussit.
5. Copier `secrets.example.h` en `secrets.h` dans le même dossier. Pour rejoindre TTN, renseigner localement AppEUI et AppKey (ne jamais publier ce fichier).
6. Radio désactivée au démarrage (mode laboratoire sans passerelle). Pour la démonstration avec les clés correctes, passer `RADIO_AU_DEMARRAGE` à 1 et téléverser ; ne pas oublier le mode 0 pour les essais hors réseau. Ne pas changer le câblage existant: simulateur seul sur A0 et GND. Ne pas brancher le montage sur une personne.

## Test sur PC avant de toucher à Node-RED

Ouvrir le moniteur série à 115200, terminaison Nouvelle ligne (LF). Le port natif USB CDC du Leonardo n'est pas limité par un UART physique configuré à 115200. Ne pas ouvrir le port simultanément depuis une autre application.

Envoyer `GET`. Résultat attendu: `C,2,50,130,10,300,3,0,1` (sauf configuration déjà enregistrée).
Les lignes E contiennent 36 échantillons ADC. Pour lisibilité, envoyer `ECG,1,0` pour masquer temporairement ces lignes. Réactiver avec `ECG,2,1`.

Tester les CSV du simulateur (30 à 45 secondes chacun), relever les lignes B et S:
- 72 BPM : proche de 72, code 0.
- 150 BPM : proche de 150, code 1 après confirmation.
- 36 BPM : proche de 36, code 2 après confirmation.
- 18 BPM : proche de 18, code 2 après confirmation.
- Signal plat : code 5 après fenêtre de qualité; BPM non disponible (0 encodé).
- Absence de pic avec signal encore variable : code 4 si option activée, après 8 s.
Les valeurs réelles dépendent du simulateur, de l'amplitude et de la détection. Au démarrage, attendre deux pics pour un RR exploitable. Les seuils 370 / 350 ADC sont ceux déjà utilisés en V1.

## Commandes USB

Terminer chaque commande par LF et attendre l'acquittement A avant la prochaine.

| Commande | Fonction |
|---|---|
| GET | relire la configuration |
| SET,3,50,130,10,300,3 | id, seuil bas, haut, durée confirmation (s), période LoRa (s), options |
| DEFAULT,4 | valeurs par défaut |
| RADIO,5,1 | activer LoRa (seulement avec clés valides et passerelle) |
| RADIO,6,0 | désactiver LoRa |
| ECG,7,0 | désactiver la sortie des blocs ECG (acquisition continue) |
| ECG,8,1 | réactiver les blocs |

A,id,0 = commande appliquée; A,id,1 = paramètres refusés. C = configuration effective. Les seuils, durée, période et options sont enregistrés en EEPROM. RADIO et ECG sont temporaires; redémarrage = radio désactivée, ECG activé. Les seuils sont inclusifs (<= bas, >= haut). Options bit 0 = irrégularité; bit 1 = absence de pic. La qualité insuffisante reste toujours signalée.

## Protocole USB V2

- E,premier,adc1,...,adc36 : 360 Hz, blocs de 100 ms, ADC brut 0–1023. Le compteur commence à 1 et repart après redémarrage.
- B,compteur,bpm_x10,RR_échantillons,alerte,flags : par battement exploitable; RR en ms = RR_échantillons × 1000 / 360.
- S,compteur,bpm_x10,alerte,flags,blocs_perdus,battements_perdus,battements_USB_écrasés,radio,tx_ok,erreurs_radio,RSSI_RX,SNR_RX,compteur_RX : toutes les secondes. BPM 0 veut dire non disponible, pas un état normal.
- C,2,seuil_bas,seuil_haut,confirmation,période,options,radio_actif,ECG_actif.
- A,id,résultat.

Flags : 1 = fréquence haute, 2 = basse, 4 = RR irrégulier, 8 = absence de pic, 16 = qualité insuffisante / RR indisponible. Codes transmis : 0 normal (si mesure valable), 1 haute, 2 basse, 3 irrégularité, 4 absence de pic, 5 signal/mesure non exploitable. Priorité : 5,4,1,2,3,0. L'irrégularité est une heuristique sur cinq écarts RR successifs (au moins trois variations >25 %), pas une identification d'arythmie. Les seuils sont expérimentaux, uniquement pour la démonstration.

Radio: 0 arrêt, 1 initialisation, 2 join, 3 prêt, 4 transmission/lecture, 5 attente retry / clés invalides. RSSI/SNR = tentative de mesure du paquet RX après downlink; 32767 = indisponible. Ces commandes et leur signification doivent être validées sur le modem réel; ne pas confondre avec les mesures d'uplink TTN.

## Raspberry Pi

Le dashboard V2 livré dans [raspberry/](../raspberry/README.md) utilise ce protocole et enregistre le signal par blocs. Les commandes USB restent réservées à la maintenance physique : l'interface patient ne propose aucun changement de seuil.

## LoRaWAN

Le modem RN2483 est piloté directement sur Serial1 à 57600, conformément aux commandes utilisées par la bibliothèque fournie. L'acquisition via Timer1 continue pendant les attentes de réponse du modem, sans boucle d'attente volontaire. Les transmissions de télémétrie utilisent toujours FPort 1 et 3 octets : BPM×10 uint16 big endian, code alerte uint8, avec extension des codes 3 à 5. BPM 0 = non disponible. La moyenne périodique est calculée sur la fenêtre écoulée; si plusieurs fenêtres passent sans réseau, seule la dernière est conservée. Les changements d'état demandent un uplink supplémentaire, limité à un essai par 30 s; les contraintes radio peuvent retarder ou empêcher l'envoi. mac_tx_ok ne prouve pas une réception TTN.

Downlink FPort 10 (12 octets, big endian): version 02, id uint16, bas uint16, haut uint16, durée uint16, période uint16, options uint8. Exemple bas 50 haut 130 durée 10 période 300 options 3 id 42: `02002A00320082000A012C03`. En classe A, le downlink ne peut être reçu qu'après un uplink. ACK applicatif FPort 11: version 02, id uint16, résultat uint8 (0 OK, 1 invalide).

Utiliser le [décodeur TTN V2](../lorawan/payload-decoder.js) et le dashboard médecin de ce dépôt. Le flux complet réel reste à vérifier avec la passerelle.

## Tests et limites

Les tests C++ sur ordinateur simulent les périphériques Arduino, un signal ADC par impulsions et les réponses modem. Ils testent les BPM, les codes, les blocs, la perte USB, les commandes, le décodage downlink et une attente radio simulée. Lancer sous Linux: `bash tests/firmware/run.sh`. Ils ne constituent ni une compilation AVR, ni un essai réel du RN2483, ni une validation médicale. Avec 360 échantillons/s, les délais critiques, le débit réel, l'occupation SRAM et les pertes sont à mesurer sur le matériel. L'USB peut bloquer par intermittence selon l'implémentation du cœur Arduino; les compteurs rendent les pertes détectables. Aucun diagnostic clinique, aucun dispositif validé pour des patients.
