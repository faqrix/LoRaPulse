# Organisation logicielle

```mermaid
flowchart TD
  A[Acquisition ECG Timer1] --> B[File RR]
  B --> C[Calcul BPM et alertes]
  C --> D[Serial USB]
  C --> E[LoRaWAN]
  D --> F[Parser local]
  F --> G[Affichage Holter]
  F --> H[Moyenne minute]
  H --> I[(SQLite local)]
  I --> J[Historique 24 h]
  E --> K[TTN MQTT]
  K --> L[Validation uplink]
  L --> M[Découverte dispositif]
  M --> N[(SQLite serveur)]
  N --> O[Dashboard médecin]
  N --> P[API admin]
  P --> Q[Interface SuperMedecin]
```

## Modèle de données serveur

```mermaid
erDiagram
    UTILISATEURS ||--o{ AFFECTATIONS : possede
    PATIENTS ||--o{ AFFECTATIONS : concerne
    PATIENTS ||--o{ MESURES : historique
    UTILISATEURS {
        integer id PK
        string username UK
        string password_hash
        string role
        integer actif
        integer session_version
    }
    PATIENTS {
        string patient_id PK
        string nom
        string device_id UK
        integer actif
        integer configure
    }
    AFFECTATIONS {
        integer utilisateur_id FK
        string patient_id FK
    }
    MESURES {
        integer id PK
        string patient_id
        integer timestamp
        real bpm
        integer alerte
    }
```

La relation `patients` → `mesures` est logique dans le schéma historique : elle n'est pas imposée par une clé étrangère SQLite. Les affectations possèdent en revanche des clés étrangères déclarées.
