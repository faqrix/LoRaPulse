const sqlite3 = require("sqlite3");
const bcrypt = require("bcryptjs");
const os = require("os");
const path = require("path");

// =====================================================
// CONFIGURATION
// =====================================================

const DB_PATH = process.env.LORAPULSE_DB_PATH ||
    path.join(
        os.homedir(),
        "unbutus/M2/AMS_IOT/database/holter.db"
    );

const db = new sqlite3.Database(
    DB_PATH,
    sqlite3.OPEN_READWRITE
);

db.configure("busyTimeout", 5000);
db.run("PRAGMA foreign_keys = ON");

// =====================================================
// OUTILS SQLITE
// =====================================================

function get(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => {
            if (err) return reject(err);
            resolve(row);
        });
    });
}

function all(sql, params = []) {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
            if (err) return reject(err);
            resolve(rows);
        });
    });
}

function run(sql, params = [], connection = db) {
    return new Promise((resolve, reject) => {
        connection.run(sql, params, function(err) {
            if (err) return reject(err);

            resolve({
                id: this.lastID,
                changes: this.changes
            });
        });
    });
}

// =====================================================
// VALIDATION
// =====================================================

function erreur(message, status = 400) {
    const err = new Error(message);
    err.status = status;
    throw err;
}

function validerIdentifiant(value) {
    const id = String(value || "").trim();

    if (!/^[a-zA-Z0-9._:-]{1,100}$/.test(id)) {
        erreur("Identifiant invalide");
    }

    return id;
}

function validerMotDePasse(value) {
    const password = String(value || "");

    if (
        password.length < 12 ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        erreur(
            "Le mot de passe doit contenir au moins 12 caractères et 72 octets maximum"
        );
    }

    return password;
}

function validerId(value) {
    const id = Number(value);

    if (!Number.isSafeInteger(id) || id <= 0) {
        erreur("Identifiant numérique invalide");
    }

    return id;
}

function validerActif(value) {
    if (![0, 1, true, false].includes(value)) {
        erreur("État invalide");
    }

    return Number(value);
}

function validerNom(value) {
    const nom = String(value || "").trim();

    if (!nom || nom.length > 150) {
        erreur("Nom invalide");
    }

    return nom;
}

// =====================================================
// LISTE DES MEDECINS
// =====================================================

async function listeMedecins() {

    const doctors = await all(`
        SELECT
            id,
            username,
            actif,
            created_at
        FROM utilisateurs
        WHERE role = 'doctor'
        ORDER BY username
    `);

    const affectations = await all(`
        SELECT utilisateur_id, patient_id
        FROM affectations
    `);

    return doctors.map(doctor => ({
        ...doctor,

        patients: affectations
            .filter(a => a.utilisateur_id === doctor.id)
            .map(a => a.patient_id)
    }));
}

// =====================================================
// CREATION MEDECIN
// =====================================================

async function creerMedecin(data) {

    const username = validerIdentifiant(data.username);
    const password = validerMotDePasse(data.password);

    const existing = await get(`
        SELECT id
        FROM utilisateurs
        WHERE username = ?
    `, [username]);

    if (existing) {
        erreur("Cet identifiant existe déjà", 409);
    }

    const hash = await bcrypt.hash(password, 12);

    const result = await run(`
        INSERT INTO utilisateurs (
            username,
            password_hash,
            role
        )
        VALUES (?, ?, 'doctor')
    `, [username, hash]);

    return {
        success: true,
        id: result.id
    };
}

// =====================================================
// MODIFICATION MEDECIN
// =====================================================

async function modifierMedecin(data) {

    const id = validerId(data.id);
    const username = validerIdentifiant(data.username);
    const actif = validerActif(data.actif);

    const result = await run(`
        UPDATE utilisateurs
        SET username = ?,
            actif = ?,
            session_version = session_version + 1
        WHERE id = ?
        AND role = 'doctor'
    `, [username, actif, id]);

    if (!result.changes) {
        erreur("Médecin introuvable", 404);
    }

    return { success: true };
}

// =====================================================
// REINITIALISATION MOT DE PASSE
// =====================================================

async function modifierMotDePasse(data) {

    const id = validerId(data.id);
    const password = validerMotDePasse(data.password);

    const hash = await bcrypt.hash(password, 12);

    const result = await run(`
        UPDATE utilisateurs
        SET password_hash = ?,
            session_version = session_version + 1
        WHERE id = ?
        AND role = 'doctor'
    `, [hash, id]);

    if (!result.changes) {
        erreur("Médecin introuvable", 404);
    }

    return { success: true };
}

// =====================================================
// MODIFICATION DES AFFECTATIONS
// =====================================================

async function modifierAffectations(data) {

    const id = validerId(data.id);

    if (!Array.isArray(data.patients)) {
        erreur("Liste des patients invalide");
    }

    const patients = [
        ...new Set(
            data.patients.map(validerIdentifiant)
        )
    ];

    const doctor = await get(`
        SELECT id
        FROM utilisateurs
        WHERE id = ?
        AND role = 'doctor'
    `, [id]);

    if (!doctor) {
        erreur("Médecin introuvable", 404);
    }

    // Connexion dédiée à cette transaction
    const tx = new sqlite3.Database(
        DB_PATH,
        sqlite3.OPEN_READWRITE
    );

    tx.configure("busyTimeout", 5000);

    try {

        await run("PRAGMA foreign_keys = ON", [], tx);
        await run("BEGIN IMMEDIATE", [], tx);

        await run(`
            DELETE FROM affectations
            WHERE utilisateur_id = ?
        `, [id], tx);

        for (const patientId of patients) {

            await run(`
                INSERT INTO affectations (
                    utilisateur_id,
                    patient_id
                )
                VALUES (?, ?)
            `, [id, patientId], tx);
        }

        await run(`
            UPDATE utilisateurs
            SET session_version = session_version + 1
            WHERE id = ?
        `, [id], tx);

        await run("COMMIT", [], tx);

    } catch (err) {

        try {
            await run("ROLLBACK", [], tx);
        } catch (_) {}

        throw err;

    } finally {

        tx.close();
    }

    return { success: true };
}

// =====================================================
// LISTE DES PATIENTS
// =====================================================

async function listePatients() {

    return all(`
        SELECT
            patient_id,
            nom,
            device_id,
            actif,
            configure
        FROM patients
        ORDER BY configure ASC, nom ASC
    `);
}

// =====================================================
// CREATION PATIENT
// =====================================================

async function creerPatient(data) {

    const patientId = validerIdentifiant(data.patient_id);
    const deviceId = validerIdentifiant(data.device_id);
    const nom = validerNom(data.nom);

    await run(`
        INSERT INTO patients (
            patient_id,
            nom,
            device_id,
            actif
        )
        VALUES (?, ?, ?, 1)
    `, [patientId, nom, deviceId]);

    return { success: true };
}

// =====================================================
// MODIFICATION PATIENT
// =====================================================

async function modifierPatient(data) {

    const patientId = validerIdentifiant(data.patient_id);
    const deviceId = validerIdentifiant(data.device_id);
    const nom = validerNom(data.nom);
    const actif = validerActif(data.actif);

    const result = await run(`
        UPDATE patients
        SET nom = ?,
            device_id = ?,
            actif = ?,
            configure = 1
        WHERE patient_id = ?
    `, [nom, deviceId, actif, patientId]);

    if (!result.changes) {
        erreur("Patient introuvable", 404);
    }

    return { success: true };
}

// =====================================================
// API HTTP
// =====================================================

async function handle(req, res, user) {

    // Vérification supplémentaire des droits
    if (!user || user.role !== "admin") {
        return res.status(404).json({
            error: "Ressource introuvable"
        });
    }

    try {

        const route = req.path;
        const method = req.method;
        const data = req.body || {};

        // Protection minimale CSRF pour les mutations
        if (
            method === "POST" &&
            req.headers["x-lorapulse-request"] !== "admin"
        ) {
            return res.status(403).json({
                error: "Requête non autorisée"
            });
        }

        let result;

        if (
            route === "/api/admin/doctors" &&
            method === "GET"
        ) {
            result = await listeMedecins();

        } else if (
            route === "/api/admin/doctors" &&
            method === "POST"
        ) {
            result = await creerMedecin(data);

        } else if (
            route === "/api/admin/doctors/update" &&
            method === "POST"
        ) {
            result = await modifierMedecin(data);

        } else if (
            route === "/api/admin/doctors/password" &&
            method === "POST"
        ) {
            result = await modifierMotDePasse(data);

        } else if (
            route === "/api/admin/doctors/assignments" &&
            method === "POST"
        ) {
            result = await modifierAffectations(data);

        } else if (
            route === "/api/admin/patients" &&
            method === "GET"
        ) {
            result = await listePatients();

        } else if (
            route === "/api/admin/patients" &&
            method === "POST"
        ) {
            result = await creerPatient(data);

        } else if (
            route === "/api/admin/patients/update" &&
            method === "POST"
        ) {
            result = await modifierPatient(data);

        } else {

            return res.status(404).json({
                error: "Ressource introuvable"
            });
        }

        return res.json(result);

    } catch (err) {

        if (
            String(err.code || "")
                .startsWith("SQLITE_CONSTRAINT")
        ) {
            return res.status(409).json({
                error: "Données incompatibles ou identifiant déjà utilisé"
            });
        }

        if (err.status) {
            return res.status(err.status).json({
                error: err.message
            });
        }

        console.error("[LoRaPulse Admin]", err);

        return res.status(500).json({
            error: "Erreur interne du serveur"
        });
    }
}

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
    handle,
    listeMedecins,
    listePatients
};
