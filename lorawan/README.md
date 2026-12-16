# LoRaWAN V2 — protocole

EU868, OTAA, modem RN2483 sur Serial1 à 57600. L'ECG brut reste sur USB. Installer `payload-decoder.js` comme formatteur JavaScript d'uplink TTN.

## Uplink FPort 1 (3 octets)

| Champ | Taille |
|---|---:|
| BPM × 10 (uint16 big endian) | 2 octets |
| Code de signalement | 1 octet |

0 = normal si mesure valide ; 1 = haute ; 2 = basse ; 3 = RR irréguliers ; 4 = absence de pic ; 5 = signal/mesure inexploitable. BPM encodé 0 signifie indisponible. Exemple 72,4 BPM normal : `02D400`.

L'intervalle de télémétrie par défaut est 300 s. Les changements d'état demandent une émission supplémentaire, sous réserve de disponibilité du réseau et des limites radio. Les délais réels ne sont pas garantis.

## Downlink FPort 10 (12 octets)

| Champ | Taille |
|---|---:|
| Version (02) | 1 |
| ID requête | 2 |
| Seuil bas | 2 |
| Seuil haut | 2 |
| Confirmation en secondes | 2 |
| Intervalle LoRaWAN en secondes | 2 |
| Options (bit0 RR/bit1 absence) | 1 |

Champs multioctets big endian. Exemple ID42, 50/130 BPM, 10 s, 300 s, options 3 : `02002A00320082000A012C03`. Valeurs uniquement pour simulation.

## ACK applicatif FPort 11 (4 octets)

Version 02, ID requête uint16, résultat (0 appliqué, 1 refusé). Exemple succès ID42 : `02002A00`. Le serveur distingue la mise en file, l'émission TTN et la confirmation applicative. En classe A le Holter reçoit le downlink en fenêtre de réception après un uplink ; l'ACK utilise un uplink ultérieur.

TTN doit rester configuré localement (clés OTAA et API jamais dans Git). Guide de mise en service : [doctor-dashboard](../doctor-dashboard/README.md).
