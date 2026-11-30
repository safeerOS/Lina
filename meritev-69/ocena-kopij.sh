#!/usr/bin/env bash
# NALOGA-54 (popravek slepega pregleda): skriti preizkus c01 na kodi v Lininih DELOVNIH kopijah (orkestrator-tek.mts ga je pognal na izvirniku).
# Vsaka kopija v novo zacasno mapo (nic ne prepise in ne brise). Izpis: celica, kopija, pass/fail.
set -u
KOREN="${N54_KOREN:-/media/$(id -un)/PRENOS/safeer-delo}"
SKRITI="$(dirname "$0")/naloge/c01-sl.json"
for C in s1-izbira-sl-4 c01-sl-sibek c01-en-sibek c01-en-mocan; do
  for K in "$KOREN/n54-repo/$C"/projekt-delo-*; do
    [ -e "$K/src/leto.js" ] || { echo "$C $(basename "$K") ni-src-leto.js"; continue; }
    O=$(mktemp -d /tmp/n54-ocena-XXXX); mkdir -p "$O/test"; cp -r "$K/src" "$K/package.json" "$O/"
    python3 -c "import json,sys;print(list(json.load(open(sys.argv[1]))['skriti'].values())[0])" "$SKRITI" > "$O/test/skriti.test.js"
    R=$(cd "$O" && node --test test/skriti.test.js 2>&1 | grep -E "^# (pass|fail)" | tr '\n' ' ')
    echo "$C $(basename "$K") $R"
  done
done
