# LoRaPulse

Prototype universitaire d'un Holter ECG connecté, réalisé en Master SYRIUS à Avignon Université (UE IoT). Il mesure la fréquence cardiaque à partir d'un signal ECG simulé, affiche les mesures localement et transmet des données synthétiques à un serveur de suivi via LoRaWAN.

> **Prototype pédagogique uniquement.** Non validé cliniquement. Ne pas utiliser pour surveiller des personnes ou prendre des décisions médicales. Ne pas exposer le serveur à Internet ni importer de données de santé réelles.

## Architecture

```mermaid
flowchart LR
    PC[PC : PicoECG-Sim] -->|USB| P[Pico + DAC]
    P -->|ECG analogique| A[The Things Uno]
    A -->|USB série| R[Raspberry Pi 2]
    R --> L[(SQLite local)]
    R --> H[Interface Holter]
    A -->|LoRaWAN EU868| G[Passerelle]
    G --> T[The Things Network]
    T -->|MQTT| N[Node-RED serveur]
    N --> D[(SQLite serveur)]
    N --> M[Espace médecin]
    N --> S[Administration]
```

## Fonctionnalités

- Acquisition à environ 360 Hz via Timer1 sur ATmega32U4, détection des pics R par seuil et hystérésis, calcul des intervalles RR et file circulaire d'événements.
- Transmission série compacte à chaque battement détecté ; interface locale animée avec signal perdu après 5 secondes sans mesure.
- Historique local SQLite : moyenne par minute, consultation des dernières 24 heures et nettoyage horaire.
- LoRaWAN : moyenne sur 5 minutes et tentative d'envoi d'une alerte confirmée après 10 secondes ; payload de 3 octets.
- Serveur Node-RED : découverte des Holters, historique jour/semaine/mois/année, comptes médecins et super-médecin, gestion des patients et des affectations.
- Authentification par bcrypt, cookies de session signés et autorisations HTTP. Les protections WebSocket restent à compléter (voir [limitations](docs/limitations.md)).

## Contenu

| Dossier | Rôle |
|---|---|
| [arduino](arduino/) | Firmware du Holter et modèle des secrets TTN |
| [raspberry](raspberry/) | Interface locale, flows et base SQLite |
| [doctor-dashboard](doctor-dashboard/) | Interface médecin et administration, API et authentification |
| [database](database/) | Schéma serveur et générateur de mesures fictives |
| [lorawan](lorawan/) | Décodeur TTN et description du protocole |
| [ecg-simulator](ecg-simulator/) | Profils synthétiques et guide PicoECG-Sim |
| [docs](docs/) | Architecture, scénario de démonstration et limites |
| [scripts](scripts/) | Installation isolée et génération des secrets |

## Démarrage rapide

Prérequis Linux/WSL ou Raspberry Pi OS : Node.js >= 22, npm, Node-RED installé (`node-red` accessible), Python 3 et CLI SQLite. La version utilisée pour développer les flows était Node-RED 5.0.7 avec Dashboard 2. Les installations de dépendances natives peuvent nécessiter les outils de compilation de la distribution.

Depuis la racine du dépôt, sur le serveur médecin :

```bash
bash doctor-dashboard/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/doctor-dashboard" --settings "$HOME/.local/share/lorapulse/doctor-dashboard/settings.js"
```

Puis ouvrir `http://127.0.0.1:1880/dashboard/login` et se connecter avec `SuperMedecin` et le mot de passe choisi pendant l'installation. Le compte technique de l'éditeur est `admin` (mot de passe distinct).

Sur la Raspberry :

```bash
bash raspberry/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/raspberry" --settings "$HOME/.local/share/lorapulse/raspberry/settings.js"
```

Ouvrir `http://127.0.0.1:1880/dashboard/page1` depuis la Raspberry. Voir les README de chaque composant pour le matériel, MQTT et l'accès depuis un autre ordinateur.

Les installateurs créent des répertoires d'exécution séparés et refusent d'écraser une installation existante. Ils n'installent pas Node-RED lui-même et ne modifient pas `~/.node-red`. Un port distinct est nécessaire si une autre instance tourne déjà. Les flows du dépôt sont des modèles ; les chemins SQLite sont renseignés par l'installateur. MQTT est désactivé initialement pour permettre une démonstration hors ligne.

## Démonstration

Voir [le scénario de démonstration](docs/demonstration.md). Les profils normaux, hauts et bas sont fournis, ainsi qu'un profil hors plage pour illustrer une limite. Le serveur contient par défaut trois patients fictifs avec un an d'historique généré.

## Auteurs et sources

Projet LoRaPulse — équipe étudiante du Master SYRIUS. Le simulateur **PicoECG-Sim** est un projet tiers utilisé comme équipement de test ; son code et ses données sources ne sont pas redistribués ici. Les profils ECG de ce dépôt sont synthétiques. Les dépendances et projets tiers conservent leurs licences respectives. Aucune licence générale de redistribution de LoRaPulse n'a été choisie à ce stade.

## Vérification hors ligne

```bash
python3 tests/verify.py
```

Vérifie les schémas SQLite, le générateur de données, la cohérence des fichiers de dépendances, le câblage JSON des flows et le format des profils ECG. Ne remplace pas un essai d'installation ni les tests d'intégration et de sécurité.
