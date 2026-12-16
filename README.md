# LoRaPulse V2

Prototype universitaire de Holter ECG connecté — Master SYRIUS, Avignon Université, UE IoT.

> Prototype pédagogique à utiliser exclusivement avec un simulateur de signal. Non validé cliniquement ; aucune décision médicale, aucun raccordement à une personne, aucune donnée de santé réelle.

## Architecture

```mermaid
flowchart LR
    PC[PicoECG-Sim] -->|USB| P[Pico + DAC]
    P -->|Signal analogique| A[The Things Uno / ATmega32U4]
    A -->|USB CDC : ECG, BPM, états| R[Raspberry Pi / Node-RED]
    R --> E[(ECG binaire, 7 jours)]
    R --> L[(SQLite local)]
    R --> H[Surveillance et historique]
    A <-->|LoRaWAN classe A| G[Passerelle EU868]
    G <-->|TTN| T[The Things Network]
    T <-->|MQTT TLS| N[Node-RED médecin]
    N --> D[(SQLite)]
    N --> M[Patients, historique, configuration]
    N --> S[Administration]
```

- Firmware V2 : acquisition à 360 Hz, BPM et RR, cinq catégories de signalement, modem RN2483 piloté par machine à états ; blocs ECG de 36 échantillons par USB.
- Raspberry Pi : ECG en direct (10 s), historique détaillé (10 à 120 s par consultation), stockage binaire par heure, rétention de sept jours, compte administrateur pour l'éditeur ; dashboard local en lecture seule.
- Médecin : découverte automatique des Holters, affectations, historique BPM et signalements, qualité radio, envoi de paramètres à distance et journal des acquittements.
- Démonstration : trois Holters **simulés** distincts, alimentés automatiquement par des Inject à partir du démarrage. Aucun historique artificiel préchargé.
- Sécurité : sessions signées, bcrypt, autorisations HTTP et WebSocket côté serveur, limitation des connexions, identifiants MQTT chiffrés par Node-RED et TLS. Voir les [limites](docs/limitations.md).

## Arborescence

| Dossier | Contenu |
|---|---|
| `arduino/` | Sketch du Holter et modèle des secrets |
| `raspberry/` | Dashboard local complet, schéma, rétention |
| `doctor-dashboard/` | Flows médecin, authentification, administration et configuration LoRaWAN |
| `database/` | Schéma serveur et initialisation sans mesures |
| `lorawan/` | Format des trames et décodeur TTN |
| `ecg-simulator/` | Profils ECG synthétiques et instructions |
| `scripts/` | Installation isolée et configuration TTN |
| `tests/` | Vérifications hors ligne |
| `docs/` | Architecture, démonstration et limites |

## Installation depuis un clone

Prérequis Linux / WSL / Raspberry Pi OS : Node.js >= 22, npm, Node-RED installé, Python 3 ; accès aux dépôts npm pour les dépendances. Les exports proviennent de Node-RED 5.0.7 côté médecin et Dashboard 2.0 1.31.0. Les versions des dépendances sont verrouillées par les fichiers package-lock.

Sur la machine médecin :

```bash
bash doctor-dashboard/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/doctor-dashboard" --settings "$HOME/.local/share/lorapulse/doctor-dashboard/settings.js"
```

Sur la Raspberry Pi :

```bash
bash raspberry/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/raspberry" --settings "$HOME/.local/share/lorapulse/raspberry/settings.js"
```

Les installateurs créent un runtime **neuf** hors du dépôt, ne modifient pas une installation Node-RED existante et refusent d'écraser un runtime existant. Ne pas lancer deux instances sur le même port ou le même Arduino. Arrêter l'instance de test avec Ctrl+C dans son terminal. Le port est configurable dans son fichier `.env`. Les deux machines peuvent employer le port 1880 chacune.

Suivre ensuite les guides [Arduino](arduino/README.md), [Raspberry](raspberry/README.md), [Médecin](doctor-dashboard/README.md) et [TTN](lorawan/README.md).

## Tests

```bash
python3 tests/verify.py
node tests/test_configuration.cjs     # Node.js >= 24
node tests/test_login_guard.cjs
bash tests/firmware/run.sh            # g++
```

Les tests hors ligne ne remplacent pas un déploiement Node-RED complet ni un essai du matériel avec passerelle.

## Publication

Aucune base de données, clé TTN, mot de passe réel, fichier de credentials, ni historique réel n'est fourni. Les fichiers d'exemple ne contiennent que des valeurs fictives. Ne jamais commiter les fichiers ignorés (notamment `secrets.h`, `.env`, `settings.js`, `flows_cred.json`, `*.db`, `*.lpe`). Le radio est désactivé par défaut dans le firmware du dépôt et MQTT est désactivé dans les flows exportés : l'activation réelle requiert une configuration privée.
