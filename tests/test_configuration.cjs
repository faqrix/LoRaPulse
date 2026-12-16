// Test autonome : Node.js >=24, SQLite dans un fichier temporaire.
// Simule le module sqlite3 asynchrone utilisé en production et utilise le véritable SQL.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),Module=require("node:module"),assert=require("node:assert/strict");
const {DatabaseSync}=require("node:sqlite");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"lp-config-test-"));
const dbpath=path.join(tmp,"holter.db");
const seed=new DatabaseSync(dbpath);
seed.exec(fs.readFileSync(path.join(__dirname,"../database/schema.sql"),"utf8"));
seed.exec(`
INSERT INTO patients(patient_id,nom,device_id,actif,configure) VALUES ('sim','Sim','holter-test-demo-001',1,1),('real','Real','holter-real-example',1,1),('other','Other','holter-test-001',1,1);
INSERT INTO utilisateurs(id,username,password_hash,role,actif,session_version) VALUES (1,'test-one','fixture','doctor',1,1),(2,'test-two','fixture','doctor',1,1),(3,'test-admin','fixture','admin',1,1);
INSERT INTO affectations VALUES (1,'sim'),(1,'real'),(2,'other');
`);
seed.close();
fs.copyFileSync(path.join(__dirname,"../doctor-dashboard/lorapulse/holter-config.js"),path.join(tmp,"holter-config.js"));
fs.writeFileSync(path.join(tmp,"holter-config-options.json"),JSON.stringify({topicPrefix:"v3/example-application@ttn",realDevices:["holter-real-example"]}));
fs.writeFileSync(path.join(tmp,"auth.js"),"exports.getSessionUser=async s=>s;");
process.env.LORAPULSE_DB_PATH=dbpath;
const oldLoad=Module._load;
Module._load=function(request,parent,isMain){
 if(request==="sqlite3"){
  return {OPEN_READWRITE:2,Database:class {
     constructor(p){this.db=new DatabaseSync(p)}
     configure(){}
     get(sql,args,cb){try{cb(null,this.db.prepare(sql).get(...args))}catch(e){if(e.message.includes("UNIQUE constraint"))e.code="SQLITE_CONSTRAINT";cb(e)}}
     all(sql,args,cb){try{cb(null,this.db.prepare(sql).all(...args))}catch(e){cb(e)}}
     run(sql,args,cb){try{let r=this.db.prepare(sql).run(...args);cb.call({lastID:Number(r.lastInsertRowid),changes:Number(r.changes)},null)}catch(e){if(e.message.includes("UNIQUE constraint"))e.code="SQLITE_CONSTRAINT";cb(e)}}
  }};
 }
 return oldLoad.apply(this,arguments);
};
const c=require(path.join(tmp,"holter-config.js"));
const doctor={id:1,role:"doctor",session_version:1,patients:["sim","real"]},other={id:2,role:"doctor",session_version:1,patients:["other"]};
const admin={id:3,role:"admin",session_version:1,patients:["sim","real","other"]};
async function call(actor,patient,body=null,suffix="",headers={}) {
 let result,status=200;
 const req={method:body===null?"GET":"POST",path:"/api/patient/config"+suffix,query:{patient},body,
    headers:{"x-lorapulse-request":"config-v2","content-type":"application/json",host:"localhost:1880",...headers},protocol:"http"};
 const res={status(n){status=n;return this},json(x){result=x;return this}};
 await c.handle(req,res,actor);
 return {status,result};
}
(async()=>{
  let defaultConfig={low:50,high:130,confirmation:10,period:300,options:3};
  let x=await call(doctor,"sim");assert.equal(x.status,200);assert.equal(x.result.lastConfirmed,null);
  assert.equal((await call(other,"sim")).status,404);
  assert.equal((await call(other,"sim",defaultConfig)).status,404);
  assert.equal((await call(doctor,"sim",{...defaultConfig,low:130})).status,400);
  assert.equal((await call(doctor,"sim",defaultConfig,"",{"origin":"https://evil.example"})).status,403);
  assert.equal((await call(admin,"other",defaultConfig)).status,409);
  x=await call(doctor,"sim",defaultConfig);assert.equal(x.status,200);assert.equal(x.result.active.status,"sim_wait");let sim=x.result.active.id;
  assert.equal(await c.poll(),null);
  assert.equal((await call(doctor,"sim",defaultConfig)).status,409);
  assert.equal((await call(other,"sim",{request_id:sim,result:0},"/simulate")).status,404);
  x=await call(doctor,"sim",{request_id:sim,result:0},"/simulate");assert.equal(x.status,200);assert.equal(x.result.lastConfirmed.status,"applied");assert.equal(x.result.busy,false);
  x=await call(doctor,"sim",defaultConfig);sim=x.result.active.id;
  x=await call(doctor,"sim",{request_id:sim,result:1},"/simulate");assert.equal(x.result.history[0].status,"rejected");assert.equal(x.result.lastConfirmed.id,sim-1);
  // Real-device publication: only an actual matching ACK changes confirmed state.
  x=await call(doctor,"real",defaultConfig);assert.equal(x.result.active.status,"local");let id=x.result.active.id;
  let p=await c.poll();assert.equal(p.topic,"v3/example-application@ttn/devices/holter-real-example/down/push");
  let d=JSON.parse(p.payload).downlinks[0];assert.equal(d.f_port,10);
  let b=Buffer.from(d.frm_payload,"base64");assert.equal(b.toString("hex"),"02"+id.toString(16).padStart(4,"0")+"00320082000a012c03");
  assert.equal(await c.poll(),null);
  let topic="v3/example-application@ttn/devices/holter-real-example";
  await c.event({topic:topic+"/down/queued",payload:{end_device_ids:{device_id:"holter-real-example"},correlation_ids:d.correlation_ids}});
  assert.equal((await call(doctor,"real")).result.active.status,"queued_ttn");
  await c.event({topic:topic+"/down/sent",payload:{end_device_ids:{device_id:"holter-real-example"},correlation_ids:d.correlation_ids}});
  x=await call(doctor,"real");assert.equal(x.result.active.status,"sent_ttn");assert.equal(x.result.lastConfirmed,null);
  const ack=(n)=>({topic:topic+"/up",payload:{end_device_ids:{device_id:"holter-real-example"},uplink_message:{f_port:11,frm_payload:Buffer.from([2,n>>8,n&255,0]).toString("base64")}}});
  assert.equal(await c.uplink(ack(id+1)),false);
  assert.equal(await c.uplink(ack(id)),true);
  assert.equal(await c.uplink(ack(id)),false);
  x=await call(doctor,"real");assert.equal(x.result.lastConfirmed.id,id);assert.equal(x.result.busy,false);
  x=await call(doctor,"real",defaultConfig);id=x.result.active.id;
  x=await call(doctor,"real",{request_id:id},"/cancel");assert.equal(x.result.history[0].status,"cancelled");assert.equal(await c.poll(),null);
  // Revocation before dispatch.
  x=await call(doctor,"real",defaultConfig);
  const db=new DatabaseSync(dbpath);db.exec("DELETE FROM affectations WHERE utilisateur_id=1 AND patient_id='real'");db.close();
  assert.equal(await c.poll(),null);
  assert.equal((await call(doctor,"real")).status,404);
  assert.equal((await call(admin,"real")).result.history[0].status,"cancelled");
  // Socket binding, expiry and rejection of spoofed socketId.
  let onDisconnect,mw;let sock={id:"socket-A",connected:true,on(_,cb){onDisconnect=cb},use(cb){mw=cb}};
  const session={...doctor,exp:Date.now()+10000};c.bindSocket(sock,session);
  assert.equal((await c.socketUser("socket-A")).id,1);assert.equal(await c.socketUser("socket-B"),null);
  let denied=null;mw(["event",{_client:{socketId:"socket-B"}}],e=>denied=e);assert.ok(denied);
  let data={_client:{socketId:"socket-A"}};mw(["event",data],e=>assert.equal(e,undefined));assert.ok(!("_client" in data));
  onDisconnect();assert.equal(await c.socketUser("socket-A"),null);
  console.log("OK : validation, droits, simulation, concurrence, downlink/ACK, corrélation, révocation, socket.");
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
