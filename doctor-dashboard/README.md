# Serveur médecin et administration

Les trois onglets Node-RED sont `Accès Médecin`, `Acquisition LoRaWAN` et `Administration`. Les deux modules `lorapulse/auth.js` et `lorapulse/admin.js` utilisent la même base que les flows.

## Installation isolée

```bash
bash doctor-dashboard/install.sh
node-red --userDir "$HOME/.local/share/lorapulse/doctor-dashboard" --settings "$HOME/.local/share/lorapulse/doctor-dashboard/settings.js"
```

L'installateur charge trois patients de démonstration, crée `SuperMedecin`, génère deux secrets aléatoires et enregistre uniquement des hashes bcrypt. Le fichier `.env` est privé et ne doit pas être publié. Le modèle `settings.example.js` refuse de démarrer sans secrets. Il contient le formulaire de connexion et les middlewares HTTP/WebSocket. Le compte `admin` de l'éditeur est distinct du super-médecin.

- Éditeur : `http://127.0.0.1:1880/`
- Connexion : `http://127.0.0.1:1880/dashboard/login`
- Administration : `/dashboard/admin`
- Liste médicale : `/dashboard/patients`
- Fiche : `/dashboard/patient?patient=<patient_id>`

Créer un médecin depuis l'administration, lui attribuer un mot de passe d'au moins 12 caractères, puis sélectionner les patients affectés. Se reconnecter avec ce compte pour tester son accès.

## MQTT réel (facultatif)

Le dépôt désactive le node MQTT et configure son port à 8883, mais ne contient aucun identifiant TTN. Pour activer la réception sur une installation de test :

1. Dans la console TTN, définir le décodeur uplink fourni dans `lorawan/` et générer une clé API MQTT avec les droits nécessaires à la lecture des uplinks de l'application.
2. Dans l'éditeur Node-RED, onglet Acquisition LoRaWAN, ouvrir le broker et renseigner le serveur de votre cluster, port 8883, identifiant MQTT de l'application et clé API. Activer TLS avec validation du certificat serveur (ne pas désactiver la vérification). Activer la connexion automatique.
3. Configurer le topic `v3/<application-id>@ttn/devices/+/up` ; adapter le suffixe tenant si nécessaire. Activer le node MQTT, déployer et vérifier la réception.
4. Ne jamais copier `flows_cred.json` dans Git.

Cette configuration TLS doit être validée sur le matériel et le réseau utilisés. Hors ligne, le node Inject `Test découverte Holter (simulation)` permet de tester l'enregistrement automatique d'un dispositif fictif sans TTN.

## API

Toutes les routes sont sous `/dashboard`. Les opérations d'administration sont réservées au rôle admin par middleware serveur. Les POST JSON d'administration requièrent l'en-tête `X-LoRaPulse-Request: admin`.

| Route | Méthode | Fonction |
|---|---|---|
| `/api/me` | GET | Utilisateur connecté et patients autorisés |
| `/api/admin/doctors` | GET / POST | Liste / création médecins |
| `/api/admin/doctors/update` | POST | Identifiant et état du compte |
| `/api/admin/doctors/password` | POST | Nouveau mot de passe |
| `/api/admin/doctors/assignments` | POST | Affectations |
| `/api/admin/patients` | GET / POST | Liste / création patients |
| `/api/admin/patients/update` | POST | Modification et configuration |

Le prototype est lié à localhost par défaut. Ne pas exposer l'application à Internet : les droits HTTP ne suffisent pas à sécuriser les événements et les données de widgets Dashboard 2. Voir [limitations](../docs/limitations.md).
