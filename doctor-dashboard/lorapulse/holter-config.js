"use strict";
// Contrôle et suivi côté serveur du prototype LoRaPulse, jamais dans le navigateur.
const sqlite3 = require("sqlite3");
const path = require("path");
const os = require("os");
const auth = require("./auth");
const settings = require("./holter-config-options.json");
const PREFIX = settings.topicPrefix;
const SIM_DEVICES = new Set(["holter-test-demo-001", "holter-test-demo-002", "holter-test-demo-003"]);
const realDevices = new Set(settings.realDevices || []);
const dbPath = process.env.LORAPULSE_DB_PATH || path.join(__dirname, "../database/holter.db");
const db = new sqlite3.Database(dbPath, sqlite3.OPEN_READWRITE);
db.configure("busyTimeout", 5000);
const pending = "'local','submitted','queued_ttn','sent_ttn','failed_ttn','sim_wait'";
const readCols = "id,device_id,requested_at,updated_at,low,high,confirmation,period,options,simulated,status";
const get = (sql, params = []) => new Promise((ok, no) => db.get(sql,params,(err,row)=>err?no(err):ok(row)));
const all = (sql, params = []) => new Promise((ok, no) => db.all(sql,params,(err,rows)=>err?no(err):ok(rows)));
const run = (sql, params = []) => new Promise((ok,no)=>db.run(sql,params,function(err){err?no(err):ok({id:this.lastID,changes:this.changes})}));
const defaults = Object.freeze({low:50,high:130,confirmation:10,period:300,options:3});
function error(status, text) { const e = new Error(text); e.status = status; throw e; }
function validId(s) { return typeof s === "string" && /^[a-zA-Z0-9._:-]{1,100}$/.test(s); }
function validDevice(s) { return typeof s === "string" && /^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/.test(s); }
function validConfig(c) {
    return c && ["low","high","confirmation","period","options"].every(k=>Number.isInteger(c[k]))
        && c.low>=10 && c.high<=250 && c.low<c.high
        && c.confirmation>=1 && c.confirmation<=120
        && c.period>=60 && c.period<=3600 && c.options>=0 && c.options<=3;
}
function encode(c) {
    if (!validConfig(c) || !Number.isInteger(c.id) || c.id<1 || c.id>65535) throw new Error("Configuration invalide");
    const b = Buffer.alloc(12);
    b[0]=2; b.writeUInt16BE(c.id,1); b.writeUInt16BE(c.low,3); b.writeUInt16BE(c.high,5);
    b.writeUInt16BE(c.confirmation,7); b.writeUInt16BE(c.period,9); b[11]=c.options;
    return b;
}
function decodeAck(b) {
    if (!Buffer.isBuffer(b) || b.length!==4 || b[0]!==2 || b[3]>1 || b.readUInt16BE(1)===0) return null;
    return {id:b.readUInt16BE(1),result:b[3]};
}
function mode(device) {
    return SIM_DEVICES.has(device) ? "simulation" : (validDevice(device) && realDevices.has(device) ? "radio" : "disabled");
}
// Session vérifiée par settings.js ; on revérifie les affectations à chaque opération.
async function patient(user,id) {
    if (!validId(id) || !user || !["admin","doctor"].includes(user.role)) error(404,"Patient introuvable");
    const row = await get(`
      SELECT p.patient_id,p.device_id,p.configure
      FROM patients p JOIN utilisateurs u ON u.id=?
      WHERE p.patient_id=? AND p.actif=1
      AND u.actif=1 AND u.role=? AND u.session_version=?
      AND (u.role='admin' OR EXISTS (
        SELECT 1 FROM affectations a WHERE a.utilisateur_id=u.id AND a.patient_id=p.patient_id
      ))`,[user.id,id,user.role,user.session_version]);
    if (!row) error(404,"Patient introuvable");
    return row;
}
async function state(user,id) {
    const p = await patient(user,id);
    const history=await all(`SELECT ${readCols} FROM holter_config_commands
          WHERE patient_id=? AND device_id=? ORDER BY id DESC LIMIT 10`,[id,p.device_id]);
    const current=await get(`SELECT ${readCols} FROM holter_config_commands
          WHERE patient_id=? AND device_id=? AND status='applied' ORDER BY id DESC LIMIT 1`,[id,p.device_id]);
    // Un appareil réassocié conserve ses commandes en attente ; ne pas en permettre une seconde.
    const active=await get(`SELECT ${readCols} FROM holter_config_commands
          WHERE device_id=? AND status IN (${pending}) AND patient_id=? LIMIT 1`,[p.device_id,id]);
    const busy=await get(`SELECT 1 AS yes FROM holter_config_commands WHERE device_id=? AND status IN (${pending})`,[p.device_id]);
    return {device:p.device_id,mode:mode(p.device_id),canConfigure:p.configure===1 && mode(p.device_id)!=="disabled",
        defaults,lastConfirmed:current||null,active:active||null,busy:!!busy,history};
}
async function enqueue(user,id,c) {
    const p=await patient(user,id);
    if (p.configure!==1) error(409,"Finaliser le patient dans Administration");
    const m=mode(p.device_id);
    if (m==="disabled") error(409,"Configuration radio non activée pour ce Holter");
    if (!validConfig(c)) error(400,"Paramètres hors limites du firmware");
    const now=Date.now();
    // L'INSERT vérifie à nouveau les droits et l'association au moment de l'écriture.
    try {
        const r=await run(`INSERT INTO holter_config_commands
          (patient_id,device_id,requested_by,requested_at,updated_at,low,high,confirmation,period,options,simulated,status)
          SELECT p.patient_id,p.device_id,u.id,?,?,?,?,?,?,?,?,?
          FROM patients p JOIN utilisateurs u ON u.id=?
          WHERE p.patient_id=? AND p.device_id=? AND p.actif=1 AND p.configure=1
          AND u.actif=1 AND u.role=? AND u.session_version=?
          AND (u.role='admin' OR EXISTS (SELECT 1 FROM affectations a
             WHERE a.utilisateur_id=u.id AND a.patient_id=p.patient_id))`,
          [now,now,c.low,c.high,c.confirmation,c.period,c.options,m==="simulation"?1:0,
           m==="simulation"?"sim_wait":"local",user.id,id,p.device_id,user.role,user.session_version]);
        if(r.changes!==1) error(404,"Patient introuvable");
    } catch(e) {
        if(e.code==="SQLITE_CONSTRAINT" && /UNIQUE/.test(e.message)) error(409,"Une commande est déjà en attente");
        if(e.code==="SQLITE_CONSTRAINT" && /CHECK/.test(e.message)) error(409,"Limite du journal atteinte");
        throw e;
    }
}
// ACK applicatif : un identifiant + le bon device + le mode doivent correspondre.
async function applyAck(device,b,simulated,patientId=null,user=null) {
    const a=decodeAck(b);
    if (!a) return false;
    const allowed=simulated?"'sim_wait'":"'submitted','queued_ttn','sent_ttn','failed_ttn'";
    let sql=`UPDATE holter_config_commands SET status=?,updated_at=?
        WHERE id=? AND device_id=? AND simulated=? AND status IN (${allowed})`;
    const params=[a.result===0?"applied":"rejected",Date.now(),a.id,device,simulated?1:0];
    if(simulated) {
        if(!user || !validId(patientId)) return false;
        sql+=` AND patient_id=? AND EXISTS (SELECT 1 FROM patients p JOIN utilisateurs u ON u.id=?
            WHERE p.patient_id=? AND p.device_id=? AND p.actif=1 AND u.actif=1
            AND u.role=? AND u.session_version=? AND (u.role='admin' OR EXISTS (
              SELECT 1 FROM affectations a WHERE a.utilisateur_id=u.id AND a.patient_id=p.patient_id)))`;
        params.push(patientId,user.id,patientId,device,user.role,user.session_version);
    }
    return (await run(sql,params)).changes===1;
}
async function simulate(user,id,result,requestId) {
    const p=await patient(user,id);
    if(!SIM_DEVICES.has(p.device_id) || ![0,1].includes(result) || !Number.isInteger(requestId) ||
       requestId<1 || requestId>65535) error(400,"Simulation interdite");
    const b=Buffer.from([2,requestId>>8,requestId&255,result]);
    if(!await applyAck(p.device_id,b,true,id,user)) error(409,"Aucune commande de simulation correspondante");
}
async function cancel(user,id,requestId) {
    const p=await patient(user,id);
    if(!Number.isInteger(requestId)) error(400,"Identifiant invalide");
    const r=await run(`UPDATE holter_config_commands SET status='cancelled',updated_at=?
       WHERE id=? AND patient_id=? AND device_id=? AND status='local'
       AND EXISTS (SELECT 1 FROM patients p JOIN utilisateurs u ON u.id=?
          WHERE p.patient_id=? AND p.device_id=? AND p.actif=1 AND u.actif=1 AND u.role=? AND u.session_version=?
          AND (u.role='admin' OR EXISTS (SELECT 1 FROM affectations a WHERE a.utilisateur_id=u.id AND a.patient_id=p.patient_id)))`,
       [Date.now(),requestId,id,p.device_id,user.id,id,p.device_id,user.role,user.session_version]);
    if(r.changes!==1) error(409,"La commande ne peut plus être annulée localement");
}
function checkPost(req) {
    if(req.headers["x-lorapulse-request"]!=="config-v2" ||
       !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"]||"")) error(415,"Requête JSON attendue");
    if(req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"]!=="same-origin")
        error(403,"Origine non autorisée");
    if(req.headers.origin) {
        const origin=new URL(req.headers.origin);
        if(origin.host!==req.headers.host || origin.protocol!==req.protocol+":") error(403,"Origine non autorisée");
    }
}
async function handle(req,res,user) {
    try {
        const id=req.query?.patient;
        if(req.method==="GET" && req.path==="/api/patient/config") return res.json(await state(user,id));
        if(req.method!=="POST") error(405,"Méthode interdite");
        checkPost(req);
        if(!req.body || typeof req.body!=="object" || Array.isArray(req.body)) error(400,"Données JSON attendues");
        if(req.path==="/api/patient/config") await enqueue(user,id,req.body);
        else if(req.path==="/api/patient/config/simulate") await simulate(user,id,req.body.result,req.body.request_id);
        else if(req.path==="/api/patient/config/cancel") await cancel(user,id,req.body.request_id);
        else error(404,"Route inconnue");
        return res.json(await state(user,id));
    } catch(e) {
        if(!e.status) console.error("[LoRaPulse config]",e.message);
        return res.status(e.status||500).json({error:e.status?e.message:"Erreur interne"});
    }
}
// Polling du flow acquisition. Prélever exactement une commande à la fois, sans réessai automatique.
// Une perte entre le commit et MQTT reste non confirmée (et non annoncée comme envoyée).
async function poll() {
    const list=[...realDevices].filter(x=>validDevice(x) && !SIM_DEVICES.has(x));
    if(!list.length) return null;
    const qs=list.map(()=>"?").join(",");
    // Annuler seulement ce qui n'a jamais été remis à MQTT et dont les droits ont été retirés.
    await run(`UPDATE holter_config_commands AS c SET status='cancelled', updated_at=?
      WHERE status='local' AND NOT EXISTS (
         SELECT 1 FROM patients p JOIN utilisateurs u ON u.id=c.requested_by
         WHERE p.patient_id=c.patient_id AND p.device_id=c.device_id AND p.actif=1 AND p.configure=1
         AND u.actif=1 AND (u.role='admin' OR (u.role='doctor' AND EXISTS (
           SELECT 1 FROM affectations a WHERE a.utilisateur_id=u.id AND a.patient_id=p.patient_id))))`,[Date.now()]);
    const row=await get(`UPDATE holter_config_commands SET status='submitted',updated_at=?
       WHERE id=(SELECT c.id FROM holter_config_commands c WHERE c.status='local' AND c.simulated=0
        AND c.device_id IN (${qs}) AND EXISTS (
         SELECT 1 FROM patients p JOIN utilisateurs u ON u.id=c.requested_by WHERE p.patient_id=c.patient_id
          AND p.device_id=c.device_id AND p.actif=1 AND p.configure=1 AND u.actif=1
          AND (u.role='admin' OR (u.role='doctor' AND EXISTS (
           SELECT 1 FROM affectations a WHERE a.utilisateur_id=u.id AND a.patient_id=p.patient_id))))
         ORDER BY c.id LIMIT 1)
       AND status='local' RETURNING *`,[Date.now(),...list]);
    if(!row) return null;
    return {topic:PREFIX+"/devices/"+row.device_id+"/down/push",qos:0,retain:false,payload:JSON.stringify({downlinks:[{
        f_port:10,frm_payload:encode(row).toString("base64"),priority:"NORMAL",confirmed:false,
        correlation_ids:["lorapulse:config:"+row.id]}]})};
}
function parseTopic(msg,suffix) {
    if(typeof msg.topic!=="string" || !msg.topic.startsWith(PREFIX+"/devices/") || !msg.topic.endsWith(suffix)) return null;
    const device=msg.topic.slice((PREFIX+"/devices/").length,-suffix.length);
    if(!validDevice(device) || SIM_DEVICES.has(device)) return null;
    let data=msg.payload;
    if(Buffer.isBuffer(data)) data=data.toString("utf8");
    if(typeof data==="string") {try{data=JSON.parse(data)}catch{return null}}
    if(data?.end_device_ids?.device_id!==device) return null;
    return {device,data};
}
async function uplink(msg) {
    const p=parseTopic(msg,"/up");
    if(!p) return false;
    const u=p.data.uplink_message;
    if(u?.f_port!==11 || typeof u.frm_payload!=="string" || !/^[A-Za-z0-9+/]{6}==$/.test(u.frm_payload)) return false;
    return applyAck(p.device,Buffer.from(u.frm_payload,"base64"),false);
}
async function event(msg) {
    const types={queued:"queued_ttn",sent:"sent_ttn",failed:"failed_ttn"};
    const key=Object.keys(types).find(k=>msg.topic?.endsWith("/down/"+k));
    if(!key) return;
    const p=parseTopic(msg,"/down/"+key);
    if(!p) return;
    const ids=[...(Array.isArray(p.data.correlation_ids)?p.data.correlation_ids:[]),
        ...(Array.isArray(p.data["downlink_"+key]?.correlation_ids)?p.data["downlink_"+key].correlation_ids:[]),
        ...(Array.isArray(p.data.downlink_failed?.downlink?.correlation_ids)?p.data.downlink_failed.downlink.correlation_ids:[])];
    const matched=[...new Set(ids.filter(id=>typeof id==="string" && /^lorapulse:config:[1-9][0-9]{0,4}$/.test(id)))];
    if(matched.length!==1) return;
    const id=Number(matched[0].split(":").pop());
    const from=key==="queued"?"'submitted'":key==="sent"?"'submitted','queued_ttn'":"'submitted','queued_ttn','sent_ttn'";
    await run(`UPDATE holter_config_commands SET status=?,updated_at=? WHERE id=? AND device_id=? AND simulated=0 AND status IN (${from})`,
      [types[key],Date.now(),id,p.device]);
}
// Liaison entre l'identité authentifiée et le socket réel, indépendante du contenu de msg.payload.
const sockets=new Map();
function bindSocket(socket,session) {
    sockets.set(socket.id,{socket,session});
    socket.on("disconnect",()=>sockets.delete(socket.id));
    socket.use((packet,next)=>{
        let count=0;
        function safe(v,depth) {
            if(v===null || typeof v!=="object" || Buffer.isBuffer(v)) return true;
            if(depth>32 || ++count>10000) return false;
            if(Object.hasOwn(v,"_client")) {
                const c=v._client;
                if(c!=null && (typeof c!=="object" || (c.socketId!=null && c.socketId!==socket.id))) return false;
                // Le fournisseur Dashboard reconstruit les données client côté serveur.
                delete v._client;
            }
            return Object.values(v).every(x=>safe(x,depth+1));
        }
        try {if(!safe(packet,0)) return next(new Error("Données client interdites")); return next();}
        catch {return next(new Error("Données client invalides"));}
    });
}
async function socketUser(id) {
    if(typeof id!=="string") return null;
    const s=sockets.get(id);
    if(!s || !s.socket.connected || !Number.isFinite(s.session.exp) || Date.now()>s.session.exp) return null;
    try{return await auth.getSessionUser(s.session)}catch{return null}
}
// Appelé uniquement par le flow local de démonstration.
async function simulationConfig(device) {
    if (!SIM_DEVICES.has(device)) return null;
    const p = await get("SELECT patient_id FROM patients WHERE device_id=? AND actif=1",[device]);
    if (!p) return null;
    const config = await get(`SELECT id,low,high,confirmation,period,options
        FROM holter_config_commands WHERE patient_id=? AND device_id=? AND simulated=1
        AND status='applied' ORDER BY id DESC LIMIT 1`,[p.patient_id,device]);
    return config || {id:0,...defaults};
}
module.exports={handle,poll,uplink,event,bindSocket,socketUser,encode,decodeAck,validConfig,simulationConfig};
