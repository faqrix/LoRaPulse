#!/usr/bin/env python3
"""Retention des fichiers ECG V2 et de mesures_v2; jamais la table V1."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re, sqlite3, sys

def prune(root, now, dry=False):
    cutoff=now-timedelta(days=7)
    removed=0
    ecg=root/'ecg'
    if not ecg.is_dir() or ecg.is_symlink():
        raise RuntimeError("Dossier ECG absent ou lien symbolique")
    for p in ecg.iterdir():
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}-\d{2}\.lpe',p.name) or p.is_symlink() or not p.is_file():
            continue
        try:
            hour=datetime.strptime(p.stem,'%Y-%m-%d-%H').replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        # Supprime uniquement une heure entierement hors de la fenetre.
        if hour+timedelta(hours=1)<=cutoff:
            if not dry:p.unlink(missing_ok=True)
            removed+=1
    db=root/'database/holter.db'
    with sqlite3.connect(str(db),timeout=10) as con:
        con.execute('PRAGMA busy_timeout=10000')
        params=(int(cutoff.timestamp()*1000),)
        if dry: rows=con.execute('SELECT COUNT(*) FROM mesures_v2 WHERE timestamp < ?',params).fetchone()[0]
        else: rows=con.execute('DELETE FROM mesures_v2 WHERE timestamp < ?',params).rowcount
    return removed,rows

if __name__=='__main__':
    dry='--dry-run' in sys.argv
    files,rows=prune(Path(__file__).resolve().parent,datetime.now(timezone.utc),dry)
    print(f"Retention 7 jours {'(simulation)' if dry else ''}: {files} fichiers ECG, {rows} mesures V2 {'a supprimer' if dry else 'supprimes'}.")
