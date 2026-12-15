# Base serveur SQLite

`schema.sql` crée les tables `patients`, `mesures`, `utilisateurs`, `affectations` et les index. Les timestamps sont exprimés en millisecondes depuis l'époque Unix. `configure=0` désigne un Holter découvert automatiquement. Le schéma est réexécutable pour une base déjà conforme, mais ne migre pas une ancienne structure sans cette colonne.

```bash
python3 database/generate_demo.py --days 365 --output /tmp/lorapulse-demo.db
```

Génère trois patients fictifs avec une mesure toutes les cinq minutes (315 363 lignes sur 365 jours, bornes incluses). Les valeurs sont synthétiques, pas des données cliniques. Le générateur ne crée pas de comptes ; l'installation serveur crée le super-médecin. Attention : le générateur propose de remplacer une base existante. Ne jamais l'exécuter sur une base de production.

La base locale Raspberry dispose d'un schéma indépendant. Aucun fichier de base réelle n'est inclus dans Git.
