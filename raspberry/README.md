# Raspberry Pi — surveillance locale

Surveillance et historique ECG, sans commande de configuration dans l'interface patient. Le câble USB transmet les blocs ADC, les événements RR/BPM et l'état du Holter.

## Installation isolée

```bash
ls -l /dev/serial/by-id/
bash raspberry/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/raspberry" --settings "$HOME/.local/share/lorapulse/raspberry/settings.js"
```

Si le port diffère :

```bash
LORAPULSE_SERIAL_PORT=/dev/ttyACM0 bash raspberry/install.sh
```

Par défaut : `/dev/serial/by-id/usb-Arduino_LLC_Arduino_Leonardo-if00`. Vérifier les droits du compte Linux sur le périphérique (groupe dialout), puis rouvrir sa session si nécessaire.

Le dashboard est lié à localhost par défaut. Sur un LAN de démonstration isolé seulement, modifier `LORAPULSE_UI_HOST=0.0.0.0` dans le `.env` du runtime et redémarrer. Cela expose aussi le port Node-RED ; l'éditeur est authentifié mais le dashboard de lecture n'a pas d'authentification.

- Éditeur : `http://IP_RASPBERRY:1880/` (admin)
- Direct : `http://IP_RASPBERRY:1880/dashboard/surveillance`
- Historique : `http://IP_RASPBERRY:1880/dashboard/historique-v2`

Le programme utilise une base vide `database/holter.db` et crée les fichiers d'enregistrement dans `ecg/`. Les fichiers LPE2 sont des blocs de 88 octets (36 valeurs ADC 16 bits et en-tête). À 10 blocs/s, environ 76 Mo/jour, soit 532 Mo/semaine hors SQLite. Rétention horaire : suppression des fichiers entièrement hors de la fenêtre de sept jours et des mesures V2 anciennes. Le script ne supprime pas la table V1. Pour tester la rétention sans supprimer de données :

```bash
python3 "$HOME/.local/share/lorapulse/raspberry/retention_v2.py" --dry-run
```

Les compteurs de pertes sont cumulatifs depuis le dernier redémarrage Arduino. Vérifier leur évolution, pas uniquement leur valeur absolue. Un ECG affiché ne garantit pas la capture sans pertes.
