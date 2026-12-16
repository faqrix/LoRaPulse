PRAGMA foreign_keys=ON;

CREATE TABLE affectations (
    utilisateur_id INTEGER NOT NULL,
    patient_id TEXT NOT NULL,

    PRIMARY KEY (utilisateur_id, patient_id),

    FOREIGN KEY (utilisateur_id)
        REFERENCES utilisateurs(id)
        ON DELETE CASCADE,

    FOREIGN KEY (patient_id)
        REFERENCES patients(patient_id)
        ON DELETE CASCADE
);

CREATE TABLE holter_config_commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT CHECK(id BETWEEN 1 AND 65535),
    patient_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    requested_by INTEGER NOT NULL,
    requested_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    low INTEGER NOT NULL CHECK(low >= 10),
    high INTEGER NOT NULL CHECK(high <= 250 AND high > low),
    confirmation INTEGER NOT NULL CHECK(confirmation BETWEEN 1 AND 120),
    period INTEGER NOT NULL CHECK(period BETWEEN 60 AND 3600),
    options INTEGER NOT NULL CHECK(options BETWEEN 0 AND 3),
    simulated INTEGER NOT NULL CHECK(simulated IN (0,1)),
    status TEXT NOT NULL CHECK(status IN (
      'local','submitted','queued_ttn','sent_ttn','failed_ttn','sim_wait',
      'applied','rejected','cancelled'
    ))
);

CREATE TABLE mesures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    bpm REAL NOT NULL,
    alerte INTEGER NOT NULL
, rssi REAL, snr REAL);

CREATE TABLE patients (
    patient_id TEXT PRIMARY KEY,
    nom TEXT NOT NULL,
    device_id TEXT UNIQUE NOT NULL,
    actif INTEGER NOT NULL DEFAULT 1
, configure INTEGER NOT NULL DEFAULT 1 CHECK (configure IN (0,1)));

CREATE TABLE utilisateurs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'doctor'
        CHECK (role IN ('doctor', 'admin')),
    actif INTEGER NOT NULL DEFAULT 1
        CHECK (actif IN (0, 1)),
    session_version INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
        DEFAULT (unixepoch() * 1000)
);

CREATE INDEX holter_config_history
ON holter_config_commands(patient_id,device_id,id DESC);

CREATE UNIQUE INDEX holter_config_one_pending
ON holter_config_commands(device_id)
WHERE status IN ('local','submitted','queued_ttn','sent_ttn','failed_ttn','sim_wait');

CREATE INDEX idx_affectations_patient
ON affectations(patient_id);

CREATE INDEX idx_mesures_patient_timestamp
ON mesures(patient_id, timestamp);
