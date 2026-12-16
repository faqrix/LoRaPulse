const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const querystring = require("querystring");
const bcrypt = require("bcryptjs");
// Node.js 22+ : load local configuration before opening SQLite.
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
    process.loadEnvFile(envFile);
}

function requiredEnv(name) {
    const value = process.env[name];
    if (!value) throw new Error("LoRaPulse: missing " + name);
    return value;
}

process.env.LORAPULSE_DB_PATH = path.resolve(
    __dirname,
    process.env.LORAPULSE_DB_PATH || "./database/holter.db"
);

const SESSION_SECRET = requiredEnv("LORAPULSE_SESSION_SECRET");
const ADMIN_PASSWORD_HASH = requiredEnv("NODE_RED_ADMIN_PASSWORD_HASH");
const CREDENTIAL_SECRET = requiredEnv("NODE_RED_CREDENTIAL_SECRET");

if (SESSION_SECRET.length < 32 || CREDENTIAL_SECRET.length < 32) {
    throw new Error("LoRaPulse: secrets must be at least 32 characters");
}
if (!/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(ADMIN_PASSWORD_HASH)) {
    throw new Error("LoRaPulse: invalid Node-RED bcrypt hash");
}


const auth = require("./lorapulse/auth");
const admin = require("./lorapulse/admin");
const lpConfig = require("./lorapulse/holter-config");
const loginGuard = require("./lorapulse/login-guard");

const SESSION_DURATION =
    8 * 60 * 60 * 1000;

// =====================================================
// COOKIES
// =====================================================

function getCookies(req) {

    const cookies = {};

    const raw = req.headers.cookie;

    if (!raw) {
        return cookies;
    }

    raw.split(";").forEach(cookie => {

        const index = cookie.indexOf("=");

        if (index === -1) {
            return;
        }

        const key =
            cookie.substring(0, index).trim();

        const value =
            cookie.substring(index + 1).trim();

        cookies[key] = decodeURIComponent(value);

    });

    return cookies;
}


// =====================================================
// CREATION SESSION
// =====================================================

function createSession(user) {

    const payload = {
        id: user.id,
        username: user.username,
        role: user.role,
        session_version: user.session_version,
        exp: Date.now() + SESSION_DURATION
    };

    const encoded = Buffer
        .from(JSON.stringify(payload))
        .toString("base64url");

    const signature = crypto
        .createHmac("sha256", SESSION_SECRET)
        .update(encoded)
        .digest("base64url");

    return encoded + "." + signature;
}


// =====================================================
// VERIFICATION SESSION
// =====================================================

function verifySession(token) {

    try {

        if (!token) {
            return null;
        }


        const parts = token.split(".");

        if (parts.length !== 2) {
            return null;
        }


        const encoded = parts[0];
        const signature = parts[1];


        const expected = crypto
            .createHmac(
                "sha256",
                SESSION_SECRET
            )
            .update(encoded)
            .digest("base64url");


        const sigBuffer =
            Buffer.from(signature);

        const expectedBuffer =
            Buffer.from(expected);


        if (
            sigBuffer.length !==
            expectedBuffer.length
        ) {
            return null;
        }


        if (
            !crypto.timingSafeEqual(
                sigBuffer,
                expectedBuffer
            )
        ) {
            return null;
        }


        const payload = JSON.parse(

            Buffer
                .from(encoded, "base64url")
                .toString("utf8")

        );


        if (
            !payload.exp ||
            Date.now() > payload.exp
        ) {
            return null;
        }


        return payload;

    } catch (err) {

        return null;
    }
}


// =====================================================
// PAGE LOGIN
// =====================================================

function loginPage(errorMessage = "") {

    const error = errorMessage
        ? `
            <div class="error">
                ${errorMessage}
            </div>
        `
        : "";


    return `
<!DOCTYPE html>

<html lang="fr">

<head>

<meta charset="UTF-8">

<meta
    name="viewport"
    content="width=device-width, initial-scale=1"
>

<title>LoRaPulse - Connexion</title>


<style>

* {
    box-sizing: border-box;
}


body {

    margin: 0;

    min-height: 100vh;

    display: flex;

    align-items: center;

    justify-content: center;

    font-family:
        Arial,
        Helvetica,
        sans-serif;

    background:
        radial-gradient(
            circle at top,
            #101b15 0%,
            #070b09 45%,
            #030504 100%
        );

    color: #e8fff1;
}


/* =====================================================
   CARTE
   ===================================================== */

.login-card {

    width: 430px;

    max-width: 92%;

    padding: 42px;

    background:
        linear-gradient(
            145deg,
            #0d1411,
            #080c0a
        );

    border:
        1px solid
        rgba(
            25,
            195,
            125,
            0.25
        );

    border-radius: 20px;

    box-shadow:
        0 25px 70px
        rgba(
            0,
            0,
            0,
            0.55
        );
}


/* =====================================================
   LOGO / TITRE
   ===================================================== */

.logo {

    text-align: center;

    font-size: 34px;

    font-weight: 900;

    letter-spacing: 1.2px;

    color: #19c37d;

    margin-bottom: 8px;
}


.subtitle {

    text-align: center;

    color: #8aa395;

    font-size: 15px;

    margin-bottom: 34px;
}


/* =====================================================
   FORMULAIRE
   ===================================================== */

label {

    display: block;

    margin-top: 18px;

    margin-bottom: 7px;

    color: #d8eee1;

    font-weight: 700;

    font-size: 14px;
}


input {

    width: 100%;

    padding: 13px 14px;

    background: #0a0f0c;

    color: #e8fff1;

    border:
        1px solid
        #26372e;

    border-radius: 9px;

    font-size: 16px;

    outline: none;

    transition:
        border-color 0.2s ease,
        box-shadow 0.2s ease;
}


input:focus {

    border-color: #19c37d;

    box-shadow:
        0 0 0 3px
        rgba(
            25,
            195,
            125,
            0.12
        );
}


/* =====================================================
   BOUTON
   ===================================================== */

button {

    width: 100%;

    margin-top: 28px;

    padding: 14px;

    border: none;

    border-radius: 9px;

    background: #19c37d;

    color: #041009;

    font-size: 16px;

    font-weight: 800;

    cursor: pointer;

    transition:
        transform 0.15s ease,
        background 0.2s ease,
        box-shadow 0.2s ease;
}


button:hover {

    background: #22d98b;

    transform:
        translateY(-1px);

    box-shadow:
        0 10px 25px
        rgba(
            25,
            195,
            125,
            0.20
        );
}


/* =====================================================
   ERREUR LOGIN
   ===================================================== */

.error {

    background:
        rgba(
            255,
            82,
            82,
            0.10
        );

    color: #ff7474;

    border:
        1px solid
        rgba(
            255,
            82,
            82,
            0.35
        );

    padding: 11px 12px;

    border-radius: 8px;

    margin-bottom: 18px;

    text-align: center;

    font-size: 14px;
}


/* =====================================================
   FOOTER
   ===================================================== */

.footer {

    text-align: center;

    margin-top: 26px;

    padding-top: 20px;

    border-top:
        1px solid
        rgba(
            255,
            255,
            255,
            0.06
        );

    color: #667c70;

    font-size: 12px;
}


/* =====================================================
   PETIT COEUR
   ===================================================== */

.heart {

    color: #19c37d;

    font-size: 24px;

    margin-bottom: 8px;

    text-align: center;

    filter:
        drop-shadow(
            0 0 8px
            rgba(
                25,
                195,
                125,
                0.25
            )
        );
}

</style>

</head>


<body>

<div class="login-card">

    <div class="heart">
        ♥
    </div>

    <div class="logo">
        LoRaPulse
    </div>

    <div class="subtitle">
        Accès professionnel de santé
    </div>


    ${error}


    <form
        method="POST"
        action="/dashboard/login"
    >

        <label>
            Identifiant
        </label>

        <input
            type="text"
            name="username"
            autocomplete="username"
            autofocus
            required
        >


        <label>
            Mot de passe
        </label>

        <input
            type="password"
            name="password"
            autocomplete="current-password"
            required
        >


        <button type="submit">
            Se connecter
        </button>

    </form>


    <div class="footer">
        Accès réservé aux utilisateurs autorisés
    </div>

</div>

</body>

</html>
`;

}


// =====================================================
// SETTINGS NODE-RED
// =====================================================

module.exports = {


    uiHost: "127.0.0.1",
    flowFile: "flows.json",


    credentialSecret: CREDENTIAL_SECRET,


    flowFilePretty: true,


    uiPort:
        process.env.PORT || 1880,


    // =================================================
    // ADMINISTRATION NODE-RED
    // =================================================

    adminAuth: {

        type: "credentials",

        users: [

            {

                username: "admin",

                password: ADMIN_PASSWORD_HASH,

                permissions: "*"

            }

        ]

    },


    // =================================================
    // DASHBOARD MEDECINS
    // =================================================

    dashboard: {

        // =================================================
        // MIDDLEWARE HTTP
        // =================================================

        middleware: async function (req, res, next) {

            try {

                const route = req.path;
                const method = req.method;

                // =========================================
                // PAGE DE CONNEXION
                // =========================================

                if (route === "/login" && method === "GET") {

                    return res
                        .status(200)
                        .type("html")
                        .send(loginPage());
                }


                // =========================================
                // AUTHENTIFICATION
                // =========================================

                if (route === "/login" && method === "POST") {

                    let form = req.body || {};

                    if (typeof form === "string") {
                        form = querystring.parse(form);
                    }

                    const username =
                        String(form.username || "").trim();

                    const password =
                        String(form.password || "");

                    res.setHeader("Cache-Control", "no-store");
                    const attempt = loginGuard.reserve(req.socket?.remoteAddress, username);
                    if (!attempt.allowed) {
                        res.setHeader("Retry-After", String(attempt.retryAfter));
                        return res.status(429).type("html").send(
                            loginPage("Trop de tentatives de connexion. Réessayez dans " +
                                attempt.retryAfter + " seconde(s).")
                        );
                    }
                    const user = await auth.authenticate(username, password);
                    if (user) loginGuard.success(attempt);

                    if (!user) {

                        return res
                            .status(401)
                            .type("html")
                            .send(
                                loginPage(
                                    "Identifiant ou mot de passe incorrect"
                                )
                            );
                    }

                    const token = createSession(user);

                    res.setHeader(
                        "Set-Cookie",
                        "holter_session=" +
                        encodeURIComponent(token) +
                        "; Path=/dashboard" +
                        "; HttpOnly" +
                        "; SameSite=Strict" +
                        "; Max-Age=28800"
                    );

                    if (user.role === "admin") {
                        return res.redirect("/dashboard/admin");
                    }

                    return res.redirect("/dashboard/patients");
                }


                // =========================================
                // DECONNEXION
                // =========================================

                if (route === "/logout") {

                    res.setHeader(
                        "Set-Cookie",
                        "holter_session=;" +
                        " Path=/dashboard;" +
                        " HttpOnly;" +
                        " SameSite=Strict;" +
                        " Max-Age=0"
                    );

                    return res.redirect("/dashboard/login");
                }


                // =========================================
                // VERIFICATION DE SESSION
                // =========================================

                const cookies = getCookies(req);

                const session = verifySession(
                    cookies.holter_session
                );

                const user = await auth.getSessionUser(
                    session
                );

                if (!user) {

                    if (route.startsWith("/api/")) {

                        return res.status(401).json({
                            error: "Non authentifie"
                        });
                    }

                    return res.redirect("/dashboard/login");
                }


                // =========================================
                // UTILISATEUR CONNECTE
                // =========================================

                req.holterUser = user;

                // Route configuration : authentification et contrôle patient côté serveur.
                if (route === "/api/patient/config" || route.startsWith("/api/patient/config/")) {
                    res.setHeader("Cache-Control", "no-store");
                    return await lpConfig.handle(req, res, user);
                }

                res.setHeader(
                    "Cache-Control",
                    "no-store"
                );

                // =========================================
                // API INFORMATIONS RADIO PATIENT
                // =========================================

                if (route === "/api/patient/radio" && method === "GET") {

                    const patientId = String(req.query?.patient || "");

                    if (
                        !patientId ||
                        !user.patients.includes(patientId)
                    ) {
                        return res.status(404).json({
                            error: "Patient introuvable"
                        });
                    }

                    const mesure = await auth.get(`
        SELECT
            m.rssi,
            m.snr,
            m.timestamp
        FROM mesures m
        JOIN patients p
            ON p.patient_id = m.patient_id
        WHERE m.patient_id = ?
            AND p.actif = 1
        ORDER BY m.timestamp DESC, m.id DESC
        LIMIT 1
    `, [patientId]);

                    return res.json({
                        rssi: mesure?.rssi ?? null,
                        snr: mesure?.snr ?? null,
                        timestamp: mesure?.timestamp ?? null
                    });
                }

                // =========================================
                // API /ME
                // =========================================

                if (route === "/api/me" && method === "GET") {

                    return res.json({
                        id: user.id,
                        username: user.username,
                        role: user.role,
                        patients: user.patients
                    });
                }


                // =========================================
                // PROTECTION ADMINISTRATION
                // =========================================

                const adminRoute =
                    route === "/admin" ||
                    route.startsWith("/admin/") ||
                    route.startsWith("/admin-") ||
                    route === "/api/admin" ||
                    route.startsWith("/api/admin/");

                if (adminRoute && user.role !== "admin") {

                    return res
                        .status(404)
                        .send("Page introuvable");
                }
                // API d'administration LoRaPulse

                if (route.startsWith("/api/admin/")) {
                    return await admin.handle(req, res, user);
                }


                // =========================================
                // PROTECTION PAGE PATIENT
                // =========================================

                if (route === "/patient" && method === "GET") {

                    const patientId =
                        String(req.query?.patient || "");

                    if (
                        !patientId ||
                        !user.patients.includes(patientId)
                    ) {

                        return res
                            .status(404)
                            .send("Page introuvable");
                    }
                }


                // =========================================
                // PAGE D'ACCUEIL
                // =========================================

                if (route === "/" || route === "") {

                    return res.redirect(
                        user.role === "admin"
                            ? "/dashboard/admin"
                            : "/dashboard/patients"
                    );
                }


                next();

            } catch (error) {

                console.error(
                    "[LoRaPulse] Erreur HTTP :",
                    error
                );

                return res
                    .status(500)
                    .send("Erreur interne du serveur");
            }
        },


        // =================================================
        // MIDDLEWARE WEBSOCKET
        // =================================================

        ioMiddleware: async function (socket, next) {

            try {

                const cookies = getCookies(
                    socket.request
                );

                const session = verifySession(
                    cookies.holter_session
                );

                const user = await auth.getSessionUser(
                    session
                );

                if (!user) {

                    return next(
                        new Error("Authentification requise")
                    );
                }

                socket.holterUser = user;
                lpConfig.bindSocket(socket, session);

                next();

            } catch (error) {

                console.error(
                    "[LoRaPulse] Erreur WebSocket :",
                    error
                );

                next(
                    new Error("Authentification impossible")
                );
            }
        }
    },

    diagnostics: {

        enabled: true,

        ui: true

    },


    runtimeState: {

        enabled: false,

        ui: false

    },


    telemetry: {

        enabled: false

    },


    logging: {

        console: {

            level: "info",

            metrics: false,

            audit: false

        }

    },


    exportGlobalContextKeys: false,


    externalModules: {

    },


    editorTheme: {


        palette: {

        },


        projects: {

            enabled: false,

            workflow: {

                mode: "manual"

            }

        },


        codeEditor: {

            lib: "monaco",

            options: {

            }

        },


        markdownEditor: {

            mermaid: {

                enabled: true

            }

        },


        multiplayer: {

            enabled: false

        }

    },


    functionExternalModules: true,


    functionTimeout: 0,


    functionGlobalContext: {
        lorapulseConfig: lpConfig
    },


    debugMaxLength: 1000,


    mqttReconnectTime: 15000,


    serialReconnectTime: 15000

};
