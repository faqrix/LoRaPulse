# Protocole LoRaWAN

Configurer le formatter JavaScript d'uplink TTN avec `payload-decoder.js`.

| Octet | Contenu |
|---|---|
| 0 | BPM × 10, poids fort |
| 1 | BPM × 10, poids faible |
| 2 | Alerte : 0 normal, 1 haute, 2 basse |

Exemple : `02 D4 00` → 72,4 BPM sans alerte. Le formatter refuse les trames de longueur différente et les états > 2. Le flow serveur vérifie les BPM acceptés avant insertion, crée les Holters inconnus et retrouve le patient par `device_id`. Il n'enregistre pas de mesure pour un patient désactivé.

L'envoi périodique est prévu toutes les cinq minutes ; un envoi anticipé est tenté après confirmation d'une alerte. Une transmission LoRaWAN n'est pas garantie : couverture, disponibilité de la passerelle, duty cycle, éventuelles contraintes du réseau et erreurs d'envoi doivent être pris en compte.
