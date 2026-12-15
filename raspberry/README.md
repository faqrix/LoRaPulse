# Raspberry Pi — interface locale

Matériel testé dans le projet : Raspberry Pi 2 Model B, Arduino/The Things Uno relié par USB. SQLite stocke une moyenne par minute ; le graphique lit les dernières 24 heures et un nettoyage est déclenché toutes les heures.

## Installation

```bash
bash raspberry/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/raspberry" --settings "$HOME/.local/share/lorapulse/raspberry/settings.js"
```

Le script installe les modules Dashboard, Serial, SQLite et bcryptjs (ce dernier sert à créer le hash du mot de passe de l'éditeur). Si la compilation native échoue sur ARM, vérifier la compatibilité des versions Node.js/OS et les outils de compilation disponibles ; ne pas relancer indéfiniment sur une carte SD présentant des erreurs d'E/S.

Dans l'éditeur Node-RED, vérifier le node Serial `ttyACM0`, port `/dev/ttyACM0` (ou adapter), 115200, séparateur LF, chaîne texte. Vérifier les permissions série (groupe dialout sur les distributions concernées). Le parser reçoit par exemple `724,0`.

Interface : `http://127.0.0.1:1880/dashboard/page1`. Si l'écran est sur un autre ordinateur, sur un LAN de démonstration isolé seulement, modifier `LORAPULSE_UI_HOST=0.0.0.0` dans le `.env` du runtime puis redémarrer. L'éditeur est protégé par le compte `admin`, mais l'interface locale ne requiert pas d'authentification ; ne pas y utiliser de données réelles. Changer les mots de passe système par défaut.

## Vérification de la persistance

```bash
sqlite3 -header -column "$HOME/.local/share/lorapulse/raspberry/database/holter.db" \
 'SELECT datetime(timestamp/1000,"unixepoch","localtime") AS date,bpm,alerte FROM mesures ORDER BY timestamp DESC LIMIT 10;'
```

Après arrêt et redémarrage de Node-RED, l'inject initial recharge les mesures enregistrées. Les moyennes incomplètes, encore en RAM, ne survivent pas au redémarrage.
