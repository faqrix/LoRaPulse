PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS mesures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    bpm REAL NOT NULL,
    alerte INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS patients (
    patient_id TEXT PRIMARY KEY,
    nom TEXT NOT NULL,
    device_id TEXT UNIQUE NOT NULL,
    actif INTEGER NOT NULL DEFAULT 1,
    configure INTEGER NOT NULL DEFAULT 1 CHECK (configure IN (0,1)));
CREATE INDEX IF NOT EXISTS idx_mesures_patient_timestamp
ON mesures(patient_id, timestamp);
CREATE TABLE IF NOT EXISTS utilisateurs (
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
CREATE TABLE IF NOT EXISTS affectations (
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
CREATE INDEX IF NOT EXISTS idx_affectations_patient
ON affectations(patient_id);
