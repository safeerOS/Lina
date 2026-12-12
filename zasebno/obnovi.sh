#!/usr/bin/env bash
# Obnovi zasebno kodo Line iz sifriranega diffa. Uporaba: obnovi.sh <datoteka-z-geslom> <ciljna-mapa>
set -euo pipefail
[ $# -eq 2 ] || { echo "uporaba: $0 <datoteka-z-geslom> <ciljna-mapa>" >&2; exit 2; }
GESLO=$1; CILJ=$2
KOREN=$(git rev-parse --show-toplevel)
[ ! -e "$CILJ" ] || { echo "ciljna mapa ze obstaja: $CILJ" >&2; exit 2; }
git -C "$KOREN" worktree add --detach "$CILJ" 9ed08429
gpg --batch --pinentry-mode loopback --passphrase-file "$GESLO" -d "$KOREN/zasebno/zasebna-veja-9ed08429-5e3dae8f.diff.gpg" | git -C "$CILJ" apply --index
echo "obnovljeno v $CILJ (drevo: $(git -C "$CILJ" write-tree))"
