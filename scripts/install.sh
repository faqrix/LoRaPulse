#!/usr/bin/env bash
set -euo pipefail
umask 077
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
COMPONENT="${1:-}"
case "$COMPONENT" in doctor-dashboard|raspberry) ;; *) echo 'Usage: install.sh doctor-dashboard|raspberry [runtime-directory]' >&2; exit 2;; esac
RUNTIME="${2:-$HOME/.local/share/lorapulse/$COMPONENT}"
for cmd in node npm node-red python3 sqlite3; do command -v "$cmd" >/dev/null || { echo "Missing: $cmd" >&2; exit 1; }; done
node -e 'if (+process.versions.node.split(".")[0] < 22) process.exit(1)' || { echo 'Node.js >= 22 required'; exit 1; }
if [ -e "$RUNTIME" ]; then echo "Directory already exists; choose a fresh directory: $RUNTIME" >&2; exit 1; fi
mkdir -p "$RUNTIME/database"
RUNTIME="$(cd "$RUNTIME" && pwd)"
cp "$ROOT/$COMPONENT/"{package.json,package-lock.json,flows.json} "$RUNTIME/"
cp "$ROOT/$COMPONENT/settings.example.js" "$RUNTIME/settings.js"
if [ "$COMPONENT" = doctor-dashboard ]; then
    cp -r "$ROOT/$COMPONENT/lorapulse" "$RUNTIME/"
    python3 "$ROOT/database/generate_demo.py" --days 365 --output "$RUNTIME/database/holter.db"
else
    sqlite3 "$RUNTIME/database/holter.db" < "$ROOT/raspberry/schema.sql"
fi
python3 - "$RUNTIME" <<'PY'
import json,sys
from pathlib import Path
p=Path(sys.argv[1]); f=p/'flows.json'; nodes=json.loads(f.read_text())
for n in nodes:
    if n['type']=='sqlitedb': n['db']=str(p/'database/holter.db')
f.write_text(json.dumps(nodes,ensure_ascii=False,indent=2)+'\n')
PY
cd "$RUNTIME"
npm ci
# Read passwords from the terminal without putting them in shell history or argv.
read -r -s -p 'Mot de passe éditeur Node-RED (12 caractères minimum) : ' EDITOR_PASSWORD; echo
read -r -s -p 'Confirmer : ' CONFIRM; echo
if [[ "$EDITOR_PASSWORD" != "$CONFIRM" ]]; then echo 'Passwords differ' >&2; exit 1; fi
if [ "$COMPONENT" = doctor-dashboard ]; then
    read -r -s -p 'Mot de passe SuperMedecin (12 caractères minimum) : ' SUPER_PASSWORD; echo
    read -r -s -p 'Confirmer : ' CONFIRM; echo
    if [[ "$SUPER_PASSWORD" != "$CONFIRM" ]]; then echo 'Passwords differ' >&2; exit 1; fi
else SUPER_PASSWORD=''; fi
# Use stdin, separated by NUL, to avoid command-line disclosure.
printf '%s\0%s\0' "$EDITOR_PASSWORD" "$SUPER_PASSWORD" | node "$ROOT/scripts/setup-secrets.cjs" "$RUNTIME" "$COMPONENT"
unset EDITOR_PASSWORD SUPER_PASSWORD CONFIRM
printf '\nInstallation prepared. Start: node-red --userDir %q --settings %q\n' "$RUNTIME" "$RUNTIME/settings.js"
