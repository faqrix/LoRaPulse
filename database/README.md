# Base serveur SQLite

Le schéma exporté réunit patients, mesures (BPM, code, RSSI, SNR), utilisateurs, affectations et journal de configuration LoRaWAN. `configure=0` désigne un Holter découvert et non finalisé. Les timestamps sont en millisecondes depuis l'époque Unix. Les identifiants de commande radio sont limités à 16 bits ; le prototype refuse leur dépassement.

```bash
python3 database/generate_demo.py --output /tmp/lorapulse-demo.db
```

Crée une base neuve avec les trois profils fictifs, zéro mesure et zéro compte. Refuse d'écraser un fichier existant. L'installateur serveur ajoute ensuite le compte SuperMedecin. Les mesures de simulation sont injectées uniquement pendant le fonctionnement de Node-RED. Les schémas sont prévus pour une **nouvelle** base, pas pour migrer une ancienne installation. Conserver les données existantes hors Git.
