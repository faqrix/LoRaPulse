const assert = require("node:assert/strict");
const {createLimiter}=require("../doctor-dashboard/lorapulse/login-guard.js");
let time=0;
const clock=()=>time;
let g=createLimiter({now:clock});
for(let i=0;i<5;i++) assert.equal(g.reserve("127.0.0.1","Test").allowed,true);
assert.deepEqual(g.reserve("127.0.0.1","TEST"),{allowed:false,retryAfter:300});
assert.equal(g.reserve("192.0.2.1","test").allowed,false);
assert.equal(g.reserve("127.0.0.1","autre").allowed,true);
time=299999;
assert.equal(g.reserve("127.0.0.1","test").retryAfter,1);
time=300000;
assert.equal(g.reserve("127.0.0.1","test").allowed,true);
// Succès : ne libère que son propre ticket, conserve les échecs.
g=createLimiter({now:clock});
for(let i=0;i<4;i++) g.reserve("127.0.0.1","test");
const good=g.reserve("127.0.0.1","test");
assert.equal(good.allowed,true);
assert.equal(g.reserve("127.0.0.1","test").allowed,false);
g.success(good);
assert.equal(g.reserve("127.0.0.1","test").allowed,true);
assert.equal(g.reserve("127.0.0.1","test").allowed,false);
// Plusieurs identifiants, même IP ; les alias IPv4 mappés sont agrégés.
g=createLimiter({now:clock});
for(let i=0;i<30;i++) {
 const ticket=g.reserve("::ffff:127.0.0.1","u"+i);
 assert.equal(ticket.allowed,true);
 g.success(ticket);
}
assert.equal(g.reserve("127.0.0.1","new").allowed,false);
assert.equal(g.reserve("192.0.2.1","new").allowed,true);
// Limite mémoire : aucun contournement par éviction.
g=createLimiter({now:clock,maxEntries:2});
assert.equal(g.reserve("a","u1").allowed,true);
assert.equal(g.reserve("b","u2").allowed,true);
assert.equal(g.reserve("c","u3").allowed,false);
time+=300000;
assert.equal(g.reserve("c","u3").allowed,true);
console.log("Tests OK : compte, IP, expiration, réussite, concurrence, capacité.");
