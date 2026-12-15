const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {createRequire} = require('node:module');
const [runtime, component] = process.argv.slice(2);
const localRequire = createRequire(path.join(runtime, 'package.json'));
const [editor, superPassword] = fs.readFileSync(0, 'utf8').split('\0');
function validate(p) {
    if (p.length < 12 || Buffer.byteLength(p, 'utf8') > 72) throw new Error('Password must be 12 characters minimum and 72 bytes maximum');
}
validate(editor);
if (component === 'doctor-dashboard') validate(superPassword);
(async () => {
    let hash;
    if (component === 'doctor-dashboard') {
        const bcrypt = localRequire('bcryptjs');
        hash = await bcrypt.hash(editor, 12);
        const sqlite3 = localRequire('sqlite3');
        const db = new sqlite3.Database(path.join(runtime, 'database/holter.db'));
        const superHash = await bcrypt.hash(superPassword, 12);
        try {
            await new Promise((resolve,reject) => db.run("INSERT INTO utilisateurs(username,password_hash,role) VALUES(?,?,'admin')", ['SuperMedecin',superHash], e => e ? reject(e) : resolve()));
        } finally { await new Promise((resolve,reject) => db.close(e => e ? reject(e) : resolve())); }
    } else {
        hash = await localRequire('bcryptjs').hash(editor,12);
    }
    const env = [
        'PORT=1880',
        'NODE_RED_ADMIN_PASSWORD_HASH=' + hash,
        'NODE_RED_CREDENTIAL_SECRET=' + crypto.randomBytes(32).toString('hex'),
        ...(component === 'doctor-dashboard' ? [
            'LORAPULSE_DB_PATH=./database/holter.db',
            'LORAPULSE_SESSION_SECRET=' + crypto.randomBytes(32).toString('hex')
        ] : ['LORAPULSE_UI_HOST=127.0.0.1'])
    ];
    fs.writeFileSync(path.join(runtime,'.env'),env.join('\n')+'\n',{mode:0o600,flag:'wx'});
})().catch(e=>{console.error(e.message);process.exitCode=1;});
