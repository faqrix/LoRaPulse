#!/usr/bin/env python3
"""Vérifications hors ligne des exports, installations neuves et format des données."""
import csv
import json
import sqlite3
import subprocess
import tempfile
import re
import importlib.util
from datetime import datetime, timezone, timedelta
from pathlib import Path

root = Path(__file__).resolve().parents[1]
def js(code):
    subprocess.run(["node","-e",code],check=True)
for component, schema in [('doctor-dashboard', 'database/schema.sql'), ('raspberry', 'raspberry/schema.sql')]:
    with sqlite3.connect(':memory:') as db:
        db.executescript((root/schema).read_text())
        assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    p = root/component
    package = json.loads((p/'package.json').read_text())
    lock = json.loads((p/'package-lock.json').read_text())
    assert package['dependencies'] == lock['packages']['']['dependencies']
    assert all('node_modules/'+dep in lock['packages'] for dep in package['dependencies'])
    assert 'node_modules/bcryptjs' in lock['packages']
    nodes = json.loads((p/'flows.json').read_text())
    ids = {n['id'] for n in nodes}
    assert len(ids) == len(nodes)
    for n in nodes:
        for wire in n.get('wires', []):
            assert all(target in ids for target in wire), (component,n.get('name'))
        if n['type'] == 'sqlitedb':
            assert n['db'] == '__LORAPULSE_DB_PATH__'
        if n['type'] in ('mqtt in','mqtt out'):
            assert n['d'] is True
        if n['type']=='mqtt-broker':
            assert n['autoConnect'] is False and n['usetls'] is True and n['port']=='8883'
        assert 'credentials' not in n
        if n['type']=='function':
            # Les Function nodes sont compilées dans des fonctions async par Node-RED.
            for field in ('func','initialize','finalize'):
                if n.get(field):
                    js("new (Object.getPrototypeOf(async function(){}).constructor)('msg','node','context','flow','global','env',"+json.dumps(n[field])+");")
    subprocess.run(['node','--check',str(p/'settings.example.js')],check=True)
    for f in (p/'lorapulse').glob('*.js'):
        subprocess.run(['node','--check',str(f)],check=True)
    print(component + ': schéma, dépendances, câblage, syntaxe JS OK',flush=True)
for p in (root/'ecg-simulator/profiles').glob('*.csv'):
    rows = list(csv.reader(p.open()))
    assert len(rows) == 3600 and all(len(r) == 1 and 0 <= int(r[0]) <= 65535 for r in rows), p
    print(p.name + ': 3600 échantillons OK')
with tempfile.TemporaryDirectory() as tmp:
    for component in ['doctor-dashboard','raspberry']:
        runtime=Path(tmp)/component
        cmd=['python3',str(root/'scripts/prepare-runtime.py'),component,str(runtime)]
        subprocess.run(cmd,check=True)
        assert subprocess.run(cmd,capture_output=True).returncode != 0
        assert '__LORAPULSE_' not in (runtime/'flows.json').read_text()
        with sqlite3.connect(runtime/'database/holter.db') as db:
            assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
            assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
            assert db.execute('SELECT COUNT(*) FROM mesures').fetchone()[0]==0
            if component=='doctor-dashboard':
                assert db.execute('SELECT COUNT(*) FROM patients').fetchone()[0]==3
                assert db.execute('SELECT COUNT(*) FROM utilisateurs').fetchone()[0]==0
                assert db.execute('SELECT COUNT(*) FROM holter_config_commands').fetchone()[0]==0
            else:
                assert db.execute('SELECT COUNT(*) FROM mesures_v2').fetchone()[0]==0
        if component=='doctor-dashboard':
            ttn=['python3',str(root/'scripts/configure-ttn.py'),'--runtime',str(runtime),'--application','example-application','--device','example-holter']
            subprocess.run(ttn,input='y\n',text=True,check=True)
            opts=json.loads((runtime/'lorapulse/holter-config-options.json').read_text())
            assert opts=={'topicPrefix':'v3/example-application@ttn','realDevices':['example-holter']}
            assert 'v3/your-application-id@ttn' not in (runtime/'flows.json').read_text()
            subprocess.run(ttn+['--enable'],input='y\n',text=True,check=True)
            nodes=json.loads((runtime/'flows.json').read_text())
            assert all(not n['d'] for n in nodes if n['type'] in ('mqtt in','mqtt out'))
        else:
            spec=importlib.util.spec_from_file_location('retention',runtime/'retention_v2.py')
            retention=importlib.util.module_from_spec(spec);spec.loader.exec_module(retention)
            now=datetime(2026,1,10,12,tzinfo=timezone.utc)
            old=now-timedelta(days=8);new=now-timedelta(days=1)
            for x in (old,new):(runtime/'ecg'/x.strftime('%Y-%m-%d-%H.lpe')).touch()
            with sqlite3.connect(runtime/'database/holter.db') as db:
                db.executemany('INSERT INTO mesures_v2 VALUES (?,72,0,0)',[(int(x.timestamp()*1000),) for x in (old,new)])
            assert retention.prune(runtime,now,True)==(1,1)
            assert len(list((runtime/'ecg').iterdir()))==2
            assert retention.prune(runtime,now)==(1,1)
            assert len(list((runtime/'ecg').iterdir()))==1
    print('Runtimes neufs, refus écrasement, TTN, rétention 7 jours : OK')
# Le formatteur TTN doit accepter les mesures V2 et les ACK, et rejeter les trames incorrectes.
js('''
const fs=require("fs"),vm=require("vm"),assert=require("assert/strict");
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync('''+json.dumps(str(root/'lorawan/payload-decoder.js'))+''',"utf8"),ctx);
const d=(fPort,bytes)=>JSON.parse(JSON.stringify(ctx.decodeUplink({fPort,bytes})));
assert.equal(d(1,[2,212,0]).data.bpm,72.4);
assert.equal(d(1,[0,0,4]).data.bpm_valid,false);
assert.equal(d(11,[2,0,42,0]).data.request_id,42);
assert.ok(d(1,[2,212,6]).errors);
assert.ok(d(10,[0]).errors);
console.log("Décodeur TTN : OK");
''')
# Secrets typiques ; les exemples de valeurs fictives sont permis.
patterns=[r'NNSXS\.[A-Z0-9.]+',r'\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}',r'-----BEGIN [A-Z ]*PRIVATE KEY-----',r'\bghp_[A-Za-z0-9]{20,}',r'https?://[^\s/@:"]+:[^\s/@"]+@']
for file in root.rglob('*'):
    if not file.is_file() or file.suffix in ('.csv','.pyc'):continue
    assert file.name not in ('secrets.h','.env','settings.js','flows_cred.json')
    assert file.suffix not in ('.db','.lpe','.sqlite','.sqlite3')
    if file.name=='verify.py':continue
    txt=file.read_text()
    assert not any(re.search(pat,txt) for pat in patterns), f'Secret potentiel : {file.relative_to(root)}'
print('Contrôles structurels et scan de secrets : OK')
