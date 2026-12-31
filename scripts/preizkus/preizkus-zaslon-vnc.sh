#!/bin/bash
# Preizkus LINA_ZASLON_VNC=1 v scripts/preizkus/zaslon-xvfb.sh:
#  1) z x11vnc/websockify (ali laznima stipoma, ker orodji na prenosniku nista namesteni) porta poslusata SAMO na 127.0.0.1,
#     nikoli na 0.0.0.0;
#  2) brez x11vnc/websockify skripta opozori in tece naprej (izhod 0).
# Tece notranjo (izolirano) vejo skripte naravnost: env -i zunanje veje bi zbrisalo PATH s stipi.
set -u
KOREN=$(cd "$(dirname "$0")/../.." && pwd)
SKRIPTE="$KOREN/scripts/preizkus/zaslon-xvfb.sh"
[ -f "$SKRIPTE" ] || { echo "NI DATOTEKE: $SKRIPTE"; exit 2; }
command -v dbus-run-session >/dev/null 2>&1 || { echo "PREIZKUS PRESKOCEN: dbus-run-session ni na voljo"; exit 0; }
ZACASNO=$(mktemp -d "${TMPDIR:-/tmp}/lina-vnc-preizkus.XXXXXX") || exit 2
echo "zacasna mapa: $ZACASNO"
STUB="$ZACASNO/stub"
mkdir -p "$STUB" "$ZACASNO/run" "$ZACASNO/dom/novnc"
chmod 700 "$ZACASNO" "$ZACASNO/run"
touch "$ZACASNO/dom/novnc/vnc.html"

# Lazna x11vnc: prebere -listen/-rfbport in se ze na zahtevanem naslovu (ce skripta poda 0.0.0.0, test pade).
cat > "$STUB/x11vnc" <<'STUB'
#!/bin/bash
addr="0.0.0.0"; port=5900
while [ $# -gt 0 ]; do
  case "$1" in
    -listen) addr=$2; shift 2;;
    -rfbport) port=$2; shift 2;;
    *) shift;;
  esac
done
echo "x11vnc $addr $port" >> "$LINA_VNC_TEST_LOG"
exec python3 -c '
import socket, sys, time
addr, port = sys.argv[1], int(sys.argv[2])
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind((addr, port)); s.listen(1)
time.sleep(300)
' "$addr" "$port"
STUB

# Lazni websockify: prvi argsionalni argument je naslov za poslusanje (oblika address:port), drugi tarca.
cat > "$STUB/websockify" <<'STUB'
#!/bin/bash
listen=""
for a in "$@"; do
  case "$a" in
    --web=*) ;;
    *) [ -n "$listen" ] || listen=$a;;
  esac
done
addr=${listen%:*}; port=${listen##*:}
echo "websockify $addr $port" >> "$LINA_VNC_TEST_LOG"
exec python3 -c '
import socket, sys, time
addr, port = sys.argv[1], int(sys.argv[2])
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind((addr, port)); s.listen(1)
time.sleep(300)
' "$addr" "$port"
STUB
chmod +x "$STUB/x11vnc" "$STUB/websockify"

ZASLON=177
while [ -e "/tmp/.X11-unix/X$ZASLON" ]; do ZASLON=$((ZASLON + 1)); done
VNC_PORT=16080
RFB_PORT=15900
LOG="$ZACASNO/vnc.log"
: > "$LOG"
export LINA_VNC_TEST_LOG="$LOG"
export XDG_RUNTIME_DIR="$ZACASNO/run"
export HOME="$ZACASNO/dom"
unset AT_SPI_BUS_ADDRESS

echo "1) s stipi: oba porta morata poslusati samo na 127.0.0.1"
PATH="$STUB:$PATH" LINA_ZASLON_IZOLIRANO=1 LINA_ZASLON_ZASLON="$ZASLON" \
  LINA_ZASLON_VNC=1 LINA_ZASLON_VNC_PORT="$VNC_PORT" LINA_ZASLON_VNC_RFB_PORT="$RFB_PORT" \
  dbus-run-session -- bash "$SKRIPTE" sleep 6 &
TEK=$!
for _ in $(seq 100); do
  /usr/bin/grep -q "^x11vnc " "$LOG" 2>/dev/null && /usr/bin/grep -q "^websockify " "$LOG" 2>/dev/null && break
  kill -0 "$TEK" 2>/dev/null || break
  sleep 0.2
done
sleep 1
SPANJE=$(/usr/bin/ss -H -ltn "( sport = :$VNC_PORT or sport = :$RFB_PORT )" 2>/dev/null)
echo "$SPANJE"
LOKAL=$(printf '%s\n' "$SPANJE" | awk 'NF {print $(NF-1)}' | sort)
IZ=0
/usr/bin/grep -q "^x11vnc 127.0.0.1 $RFB_PORT$" "$LOG" || { echo "PADLO: x11vnc ni dobe 127.0.0.1:$RFB_PORT (log: $LOG)"; IZ=1; }
/usr/bin/grep -q "^websockify 127.0.0.1 $VNC_PORT$" "$LOG" || { echo "PADLO: websockify ni dobil 127.0.0.1:$VNC_PORT"; IZ=1; }
printf '%s\n' "$LOKAL" | /usr/bin/grep -qx "127.0.0.1:$VNC_PORT" || { echo "PADLO: $VNC_PORT ne posluza na 127.0.0.1"; IZ=1; }
printf '%s\n' "$LOKAL" | /usr/bin/grep -qx "127.0.0.1:$RFB_PORT" || { echo "PADLO: $RFB_PORT ne posluza na 127.0.0.1"; IZ=1; }
[ "$(printf '%s\n' "$LOKAL" | /usr/bin/grep -c .)" = "2" ] || { echo "PADLO: porta nista vezana samo na 127.0.0.1:"; printf '%s\n' "$LOKAL"; IZ=1; }
wait "$TEK" 2>/dev/null
ODPRTE=$(/usr/bin/ss -H -ltn "( sport = :$VNC_PORT or sport = :$RFB_PORT )" 2>/dev/null | /usr/bin/grep -c .)
[ "$ODPRTE" = "0" ] || { echo "PADLO: porta po koncu skripte ostajata odprti"; IZ=1; }

echo "2) brez x11vnc/websockify: opozorilo in tek naprej"
ZASLON2=$((ZASLON + 1))
while [ -e "/tmp/.X11-unix/X$ZASLON2" ]; do ZASLON2=$((ZASLON2 + 1)); done
OPOMKI=$(PATH=/usr/bin:/bin XDG_RUNTIME_DIR="$ZACASNO/run" LINA_ZASLON_IZOLIRANO=1 LINA_ZASLON_ZASLON="$ZASLON2" \
  LINA_ZASLON_VNC=1 LINA_ZASLON_VNC_PORT="$((VNC_PORT + 1))" LINA_ZASLON_VNC_RFB_PORT="$((RFB_PORT + 1))" \
  dbus-run-session -- bash "$SKRIPTE" true 2>&1)
IZ2=$?
echo "$OPOMKI" | /usr/bin/grep -q "OPOZORILO: x11vnc ni na voljo" || { echo "PADLO: ni opozorila za x11vnc"; IZ=1; }
echo "$OPOMKI" | /usr/bin/grep -q "OPOZORILO: websockify ni na voljo" || { echo "PADLO: ni opozorila za websockify"; IZ=1; }
[ "$IZ2" = "0" ] || { echo "PADLO: brez orodij izhod $IZ2, ocakovan 0"; IZ=1; }

if [ "$IZ" = "0" ]; then echo "PREIZKUS VNC: POTRJENO"; else echo "PREIZKUS VNC: NI POTRJENO"; fi
exit "$IZ"
