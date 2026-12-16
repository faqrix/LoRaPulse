#!/usr/bin/env python3
"""Crée une base neuve : trois Holters fictifs, aucune mesure ni compte."""
import argparse
import sqlite3
from pathlib import Path

PROFILES = (
    ("holter-test-demo-001", "Simulation 01 - Rythme stable"),
    ("holter-test-demo-002", "Simulation 02 - Fréquence élevée"),
    ("holter-test-demo-003", "Simulation 03 - Fréquence basse / RR"),
)

def prepare(output: Path):
    # Refus atomique d'écraser une base existante.
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("xb"):
        pass
    output.chmod(0o600)
    with sqlite3.connect(output) as db:
        db.executescript(Path(__file__).with_name("schema.sql").read_text())
        db.executemany("INSERT INTO patients(patient_id,nom,device_id,actif,configure) VALUES(?,?,?,1,1)",
                       [(device, name, device) for device, name in PROFILES])
    print("Base neuve : 3 patients de simulation, 0 mesure, 0 compte.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    prepare(args.output)
