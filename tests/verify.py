#!/usr/bin/env python3
"""Offline structural checks; not a substitute for Node-RED/hardware testing."""
import csv
import json
import sqlite3
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
for component, schema in [('doctor-dashboard', 'database/schema.sql'), ('raspberry', 'raspberry/schema.sql')]:
    with sqlite3.connect(':memory:') as db:
        db.executescript((root/schema).read_text())
        assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    p = root/component
    package = json.loads((p/'package.json').read_text())
    lock = json.loads((p/'package-lock.json').read_text())
    assert package['dependencies'] == lock['packages']['']['dependencies']
    nodes = json.loads((p/'flows.json').read_text())
    ids = {n['id'] for n in nodes}
    assert len(ids) == len(nodes)
    for n in nodes:
        for wire in n.get('wires', []):
            assert all(target in ids for target in wire), (component,n.get('name'))
        if n['type'] == 'sqlitedb':
            assert n['db'] == '__LORAPULSE_DB_PATH__'
    print(component + ': schema, dependencies, flow wiring OK')
for p in (root/'ecg-simulator/profiles').glob('*.csv'):
    rows = list(csv.reader(p.open()))
    assert len(rows) == 3600 and all(len(r) == 1 and 0 <= int(r[0]) <= 65535 for r in rows), p
    print(p.name + ': 3600 samples OK')
with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp)/'demo.db'
    subprocess.run(['python3',str(root/'database/generate_demo.py'),'--days','1','--output',str(out)],check=True)
    with sqlite3.connect(out) as db:
        assert db.execute('SELECT COUNT(*) FROM patients').fetchone()[0] == 3
        assert db.execute('SELECT COUNT(*) FROM mesures').fetchone()[0] == 867
        assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        assert db.execute('PRAGMA foreign_key_check').fetchall() == []
print('Offline checks OK')
