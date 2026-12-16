#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/arduino/LoRaPulse" "$TMP/tests/firmware"
cp -r "$ROOT/tests/firmware/host" "$TMP/tests/firmware/"
cp "$ROOT/arduino/LoRaPulse/LoRaPulse.ino" "$TMP/arduino/LoRaPulse/"
cp "$ROOT/arduino/LoRaPulse/secrets.example.h" "$TMP/arduino/LoRaPulse/secrets.h"
g++ -std=c++11 -Wall -Wextra -I "$TMP/tests/firmware/host" "$TMP/tests/firmware/host/test.cpp" -o "$TMP/test"
for bpm in 0 18 36 72 150; do "$TMP/test" "$bpm"; done
