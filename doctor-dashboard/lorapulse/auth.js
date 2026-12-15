const sqlite3 = require("sqlite3");
const bcrypt = require("bcryptjs");
const path = require("path");
const os = require("os");


// =====================================================
// CONFIGURATION SQLITE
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
// REQUETES SQLITE ASYNCHRONES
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


// =====================================================
// PATIENTS AUTORISES
// =====================================================

async function getPatients(user) {

    let rows;

    // Super-médecin : tous les patients actifs

    if (user.role === "admin") {

        rows = await all(`
            SELECT patient_id
            FROM patients
            WHERE actif = 1
        `);

    } else {

        // Médecin : patients affectés uniquement

        rows = await all(`
            SELECT p.patient_id
            FROM affectations a

            JOIN patients p
                ON p.patient_id = a.patient_id

            WHERE a.utilisateur_id = ?
            AND p.actif = 1
            AND p.configure = 1
        `, [user.id]);

    }

    return rows.map(row => row.patient_id);
}


// =====================================================
// UTILISATEUR COMPLET
// =====================================================

async function getUser(username) {

    const user = await get(`
        SELECT
            id,
            username,
            role,
            actif,
            session_version

        FROM utilisateurs

        WHERE username = ?
        AND actif = 1
    `, [username]);

    if (!user) {
        return null;
    }

    user.patients = await getPatients(user);

    return user;
}


// =====================================================
// AUTHENTIFICATION
// =====================================================

async function authenticate(username, password) {

    const user = await get(`
        SELECT
            id,
            username,
            password_hash,
            role,
            actif,
            session_version

        FROM utilisateurs

        WHERE username = ?
        AND actif = 1
    `, [username]);

    if (!user) {
        return null;
    }

    const valid = await bcrypt.compare(
        password,
        user.password_hash
    );

    if (!valid) {
        return null;
    }

    delete user.password_hash;

    user.patients = await getPatients(user);

    return user;
}


// =====================================================
// VERIFICATION SESSION
// =====================================================

async function getSessionUser(session) {

    if (!session) {
        return null;
    }

    const user = await getUser(session.username);

    if (!user) {
        return null;
    }

    if (
        user.id !== session.id ||
        user.role !== session.role ||
        user.session_version !== session.session_version
    ) {
        return null;
    }

    return user;
}


// =====================================================
// EXPORTS
// =====================================================

module.exports = {
    get,
    all,
    getUser,
    getPatients,
    authenticate,
    getSessionUser
};
