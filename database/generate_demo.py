#!/usr/bin/env python3

import argparse
import random
import sqlite3
import time
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent

parser = argparse.ArgumentParser(
    description="Generate LoRaPulse demonstration data"
)

parser.add_argument(
    "--days",
    type=int,
    default=365
)

parser.add_argument(
    "--output",
    type=Path,
    default=BASE_DIR / "holter.db"
)

args = parser.parse_args()

if args.days < 1:
    parser.error("--days must be positive")

if args.output.exists():
    answer = input(
        f"{args.output} already exists. Replace? [y/N] "
    )

    if answer.lower() not in ("y", "yes", "o", "oui"):
        raise SystemExit("Cancelled.")

    args.output.unlink()

random.seed(42)

patients = [
    ("holter-demo-01", "Patient Démo 1", 68),
    ("holter-demo-02", "Patient Démo 2", 73),
    ("holter-demo-03", "Patient Démo 3", 64),
]

conn = sqlite3.connect(args.output)

conn.executescript(
    (BASE_DIR / "schema.sql").read_text()
)

now = int(time.time() * 1000)
interval = 5 * 60 * 1000
start = now - args.days * 24 * 60 * 60 * 1000

for patient_id, name, average in patients:

    conn.execute(
        """
        INSERT INTO patients
        (patient_id, nom, device_id, actif)
        VALUES (?, ?, ?, 1)
        """,
        (patient_id, name, patient_id)
    )

    rows = []

    for timestamp in range(start, now + 1, interval):

        bpm = random.gauss(average, 5)
        probability = random.random()

        if probability < 0.003:
            bpm = random.uniform(130, 170)

        elif probability < 0.008:
            bpm = random.uniform(35, 50)

        bpm = round(bpm, 1)

        if bpm >= 130:
            alert = 1

        elif bpm <= 50:
            alert = 2

        else:
            alert = 0

        rows.append(
            (patient_id, timestamp, bpm, alert)
        )

    conn.executemany(
        """
        INSERT INTO mesures
        (patient_id, timestamp, bpm, alerte)
        VALUES (?, ?, ?, ?)
        """,
        rows
    )

    print(f"{name}: {len(rows)} measurements")

conn.commit()
conn.close()

print(f"Database created: {args.output}")
