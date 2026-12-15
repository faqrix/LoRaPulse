# Démonstration proposée

1. Mettre le firmware en mode local, démarrer PicoECG-Sim et choisir le profil à 72 BPM. Montrer le cœur vert et l'actualisation des mesures.
2. Passer au profil 150 BPM pendant au moins une minute : vérifier la confirmation d'alerte haute après environ 10 secondes, puis le point moyen dans l'historique.
3. Revenir au profil normal, puis passer à 36 BPM et observer l'alerte basse. Revenir à la normale.
4. Arrêter le simulateur : l'interface locale doit signaler l'absence de mesure. Redémarrer Node-RED et vérifier que l'historique SQLite reste disponible.
5. Sur le serveur, se connecter comme SuperMedecin, injecter le message fictif de découverte Holter ou utiliser un vrai uplink si TTN est opérationnel. Vérifier le badge « À configurer », nommer le nouveau patient, créer un médecin et lui affecter le patient.
6. Se connecter avec le médecin et vérifier sa liste, sa fiche et la navigation temporelle. Contrôler que la route d'administration directe est refusée.
7. Montrer les graphiques et la séparation des trois flux Node-RED. Expliquer les limitations, notamment la sécurité WebSocket non finalisée.

Ce scénario est une procédure de test, pas une preuve que chaque étape a été validée sur toute nouvelle installation.
