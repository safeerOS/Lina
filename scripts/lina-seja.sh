#!/bin/bash
# Pomocnik seje Line (19. 12. 2026): zazene se ob prijavi (~/.config/autostart/lina-seja.desktop), zato tece v namizni seji.
# Lina, zagnana zunaj nje (ssh, gio launch), ga prek cevi prosi za ponovni zagon; zagnana Lina je v tej seji in pkexec najde
# okno za geslo. Iz cevi se ne izvede nic: priznani sta samo besedi »zazeni« in »ozadje«, program je vedno lupina iz $1.
set -u
LUPINA="${1:-/opt/Lina/lina-lupina}"
# Pomocnik ima smisel samo v lokalni namizni seji (session-<id>.scope, x11/wayland): sicer bi Lino zagnal prav tako zunaj nje.
# Nekatera namizja zagon ob prijavi postavijo v app-*.scope: tam pomocnik konca, Lina pa tece kot prej.
SEJA=$(sed -n 's#.*/session-\([A-Za-z0-9]*\)\.scope$#\1#p' "${LINA_SEJA_CGROUP:-/proc/$$/cgroup}")  # LINA_SEJA_CGROUP: samo preizkus
[ -n "$SEJA" ] || exit 0
OPIS=$(loginctl show-session "$SEJA" -p Type -p Remote 2>/dev/null)
case "$OPIS" in *Remote=no*) ;; *) exit 0 ;; esac
case "$OPIS" in *Type=x11*|*Type=wayland*) ;; *) exit 0 ;; esac
MAPA="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/lina"
mkdir -p -m 700 "$MAPA" || exit 1
exec 9>"$MAPA/seja.lock"
flock -n 9 || exit 0 # en pomocnik na uporabnika
CEV="$MAPA/seja"
rm -f "$CEV"
mkfifo -m 600 "$CEV" || exit 1
exec 3<>"$CEV" # bralec in pisec: read ne dobi EOF, ko se pisec zapre
while read -r ukaz <&3; do
  [ -x "$LUPINA" ] || continue
  case "$ukaz" in
    zazeni) LINA_IZ_SEJE=1 setsid "$LUPINA" >/dev/null 2>&1 </dev/null 3>&- 9>&- & ;;
    ozadje) LINA_IZ_SEJE=1 setsid "$LUPINA" --ozadje >/dev/null 2>&1 </dev/null 3>&- 9>&- & ;;
  esac
done
