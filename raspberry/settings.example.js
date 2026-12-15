const fs = require('fs');
const path = require('path');
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const hash = process.env.NODE_RED_ADMIN_PASSWORD_HASH;
const secret = process.env.NODE_RED_CREDENTIAL_SECRET;
if (!hash || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash) || !secret || secret.length < 32) {
    throw new Error('LoRaPulse: missing or invalid runtime credentials');
}
module.exports = {
    flowFile: 'flows.json',
    flowFilePretty: true,
    uiPort: Number(process.env.PORT || 1880),
    uiHost: process.env.LORAPULSE_UI_HOST || '127.0.0.1',
    credentialSecret: secret,
    adminAuth: {
        type: 'credentials',
        users: [{ username: 'admin', password: hash, permissions: '*' }]
    },
    telemetry: { enabled: false }
};
