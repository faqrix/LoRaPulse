# Architecture V2

## Acquisition

Le simulateur génère un signal analogique sur A0 avec masse commune. L'ATmega32U4 échantillonne à 360 Hz via Timer1, regroupe les valeurs ADC par blocs de 36 et détecte les pics par seuil/hystérésis. L'intervalle RR est calculé en échantillons. Les interruptions et buffers découplent l'acquisition des traitements dans la boucle principale. Le modem RN2483 est piloté par états plutôt que par une attente bloquante volontaire ; la mémoire et le débit restent limitants.

## Local

Le port USB CDC transporte le signal complet, pas 360 messages Node-RED individuels par seconde. Le parser répartit blocs, battements et états entre le dashboard et l'archivage. L'interface affiche les 10 dernières secondes et consulte des fenêtres historiques de 10 à 120 s. Les ECG sont stockés en flux LPE2 par heure, le BPM et les alertes dans SQLite, avec nettoyage horaire des données V2 de plus de sept jours.

## Distant

L'Arduino envoie un résumé périodique compact sur FPort 1, plus les changements de signalement quand le réseau le permet. TTN décode les trames et transmet les métadonnées radio au serveur MQTT TLS. Le flow d'acquisition valide le format, crée le Holter inconnu et archive les mesures. Les trois Inject de démonstration utilisent cette même chaîne, sans passer via TTN.

Le serveur médecin authentifie les comptes, filtre les patients autorisés et calcule les graphiques par période. La configuration se fait par API authentifiée, commande suivie dans SQLite, downlink FPort 10 et ACK applicatif FPort 11. Les paramètres sont enregistrés en EEPROM sur la carte. La page locale ne donne pas accès à la configuration.

Voir les [protocoles radio](../lorawan/README.md) et [USB](../arduino/README.md).
