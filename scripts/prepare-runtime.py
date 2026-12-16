#!/usr/bin/env python3
"""Matérialise les chemins du flow uniquement dans un répertoire neuf."""
import argparse
import json
import re
import shutil
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def prepare(component, runtime, serial):
    runtime = runtime.resolve()
    # Chemins utilisés dans les fonctions JS et une commande shell.
    if not re.fullmatch(r"/[A-Za-z0-9._/-]+", str(runtime)):
        raise ValueError("Choisir un chemin Linux simple, sans espace ni guillemet.")
    if component == "raspberry" and not re.fullmatch(r"/dev/[A-Za-z0-9._:/-]+", serial):
        raise ValueError("Port série invalide : utiliser /dev/ttyACM0 ou /dev/serial/by-id/...")
    runtime.mkdir(parents=True, exist_ok=False, mode=0o700)
    (runtime/"database").mkdir(mode=0o700)
    source = ROOT/component
    for name in ("package.json", "package-lock.json"):
        shutil.copyfile(source/name, runtime/name)
    shutil.copyfile(source/"settings.example.js",runtime/"settings.js")
    if component == "doctor-dashboard":
        shutil.copytree(source/"lorapulse",runtime/"lorapulse")
        import sys
        sys.path.insert(0,str(ROOT/"database"))
        from generate_demo import prepare as seed
        seed(runtime/"database/holter.db")
    else:
        (runtime/"ecg").mkdir(mode=0o700)
        shutil.copyfile(source/"retention_v2.py",runtime/"retention_v2.py")
        with sqlite3.connect(runtime/"database/holter.db") as db:
            db.executescript((source/"schema.sql").read_text())
    values = {
        "__LORAPULSE_DB_PATH__": str(runtime/"database/holter.db"),
        "__LORAPULSE_ECG_DIR__": str(runtime/"ecg"),
        "__LORAPULSE_RETENTION_SCRIPT__": str(runtime/"retention_v2.py"),
        "__LORAPULSE_SERIAL_PORT__": serial,
    }
    def substitute(v):
        if isinstance(v,str):
            for old,new in values.items(): v=v.replace(old,new)
            if "__LORAPULSE_" in v: raise ValueError("Placeholder non traité")
            return v
        if isinstance(v,list): return [substitute(x) for x in v]
        if isinstance(v,dict): return {k:substitute(x) for k,x in v.items()}
        return v
    nodes=substitute(json.loads((source/"flows.json").read_text()))
    (runtime/"flows.json").write_text(json.dumps(nodes,ensure_ascii=False,indent=2)+"\n")
    for f in [runtime/"settings.js",runtime/"database/holter.db",runtime/"flows.json"]:
        f.chmod(0o600)

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("component",choices=["doctor-dashboard","raspberry"])
    ap.add_argument("runtime",type=Path)
    ap.add_argument("--serial",default="/dev/serial/by-id/usb-Arduino_LLC_Arduino_Leonardo-if00")
    a=ap.parse_args()
    prepare(a.component,a.runtime,a.serial)
