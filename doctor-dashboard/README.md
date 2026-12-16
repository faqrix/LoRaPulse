# Médecin et administration

Quatre onglets Node-RED : Accès Médecin, Acquisition LoRaWAN, Administration, Configuration LoRaWAN V2. Une seule base SQLite partagée par les flows et les modules d'authentification/configuration.

## Installation isolée

```bash
bash doctor-dashboard/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/doctor-dashboard" --settings "$HOME/.local/share/lorapulse/doctor-dashboard/settings.js"
```

L'installateur crée le compte applicatif **SuperMedecin** et l'éditeur **admin**, avec deux mots de passe choisis à l'installation, ainsi que des secrets aléatoires. Il crée trois patients de simulation, sans mesures. Les Inject génèrent des mesures lorsque Node-RED fonctionne. Ne pas confondre les comptes Node-RED et les comptes applicatifs.

- Éditeur : `http://127.0.0.1:1880/`
- Login : `http://127.0.0.1:1880/dashboard/login`
- Administration : `/dashboard/admin`
- Patients : `/dashboard/patients`
- Fiche : `/dashboard/patient?patient=<patient_id>`

Depuis l'administration, créer les comptes `DrSilanus` et `Fabrice` avec des mots de passe individuels (au moins 12 caractères), attribuer les trois simulations à DrSilanus et laisser Fabrice sans patient. Le SuperMedecin voit tous les patients actifs. Le dépôt ne contient pas les comptes de l'installation existante et ne préconfigure pas le vrai Holter.

## Simulation

Un scénario par appareil, avec rythme stable, fréquence élevée, fréquence basse puis RR irréguliers/absence de pic/signal inexploitable. Les trois Inject sont déclenchés automatiquement et toutes les 5 s ; le temps interne des scénarios est accéléré x20. Les timestamps archivés sont les instants réels de réception. Les changements de paramètres simulés alimentent les prochaines émissions après acquittement simulé. Aucun MQTT sortant pour ces appareils.

## MQTT réel (facultatif)

1. Dans TTN, affecter le [décodeur V2](../lorawan/payload-decoder.js) aux uplinks. Préparer l'identifiant d'application et la clé API MQTT disposant des droits nécessaires aux uplinks et aux downlinks.
2. Arrêter **le runtime de test** puis adapter ses topics et sa liste d'appareils autorisés à recevoir une configuration (remplacer les exemples) :

```bash
python3 scripts/configure-ttn.py --application exemple-application --device exemple-holter
```

3. Relancer le runtime. Dans l'éditeur Node-RED, ouvrir le broker TTN, renseigner serveur du cluster (EU1 dans ce projet), port TLS 8883, identifiant MQTT `<application-id>@ttn` et la clé API comme mot de passe. Conserver la validation du certificat. Déployer pour enregistrer les credentials chiffrés. Arrêter de nouveau le runtime.
4. Relancer la commande précédente avec `--enable`, recommencer avec chaque `--device` souhaité et le même identifiant d'application, puis redémarrer. Les abonnements aux uplinks et événements downlink ainsi que la publication sont maintenant actifs.
5. Le vrai Holter doit émettre un premier uplink valide : il est découvert avec `configure=0`. L'administrateur lui donne un nom, finalise sa fiche et l'affecte au médecin. La liste des appareils autorisés au downlink peut être adaptée par le script (Node-RED arrêté).

Le dossier `lorapulse/holter-config-options.json` du runtime configure les appareils réels : ceux qui ne sont pas dans la liste sont volontairement non configurables. Ne jamais publier les identifiants privés ni les credentials. Les downlinks sont validés seulement au retour de l'ACK applicatif correspondant ; les événements TTN queued/sent ne prouvent pas l'application sur le Holter.

## API

Routes relatives à `/dashboard` :

| Route | Méthode | Fonction |
|---|---|---|
| /api/me | GET | Utilisateur authentifié |
| /api/patient/radio | GET | RSSI/SNR du patient autorisé |
| /api/patient/config | GET/POST | Configuration et journal |
| /api/patient/config/simulate | POST | ACK simulé uniquement |
| /api/patient/config/cancel | POST | Annulation selon état |
| /api/admin/doctors | GET/POST | Liste et création des médecins |
| /api/admin/doctors/update | POST | Compte |
| /api/admin/doctors/password | POST | Mot de passe |
| /api/admin/doctors/assignments | POST | Affectations |
| /api/admin/patients | GET/POST | Liste et création de patients |
| /api/admin/patients/update | POST | Modification/finalisation |

Les opérations d'écriture utilisent les en-têtes attendus par les modules serveur (admin ou config-v2). Les sessions sont revérifiées notamment sur la configuration et les requêtes des widgets. Voir les limites de sécurité dans [docs/limitations.md](../docs/limitations.md).
