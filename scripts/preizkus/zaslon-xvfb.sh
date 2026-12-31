#!/bin/bash
# Naloga 68: zivi preizkusi upravljanja zaslona na Xvfb z LASTNIM vodilom seje, AT-SPI, XDG_RUNTIME_DIR in HOME.
# POROCILO-64 (POZOR): dbus-run-session z deljenim /run/user/<uid> je izbrisal vticnik lastnikovega vodila AT-SPI. Zato:
# env -i (enota systemd podeduje DISPLAY=:0 in /run/user/<uid>), lasten XDG_RUNTIME_DIR pod mapo projekta, /usr/bin/dbus-run-session,
# lasten zaslon Xvfb; zavrnitev, ce je XDG_RUNTIME_DIR pod /run/user. Pred tekom in po njem primerjava /run/user/<uid>/at-spi.
# Uporaba: bash scripts/preizkus/zaslon-xvfb.sh <ukaz ...>   (npr. node --experimental-strip-types --test <datoteka>)
# Opcije:
#   LINA_ZASLON_VNC=1        - zazeni x11vnc in noVNC za pregled zaslona v brskalniku (privzeto port 6080).
#                              Vse vezi SAMO na 127.0.0.1 (nikoli 0.0.0.0). Ce orodji nista namesteni, skripta
#                              opozori in tece naprej brez njiju.
#   LINA_ZASLON_VNC_PORT     - port noVNC/websockify (privzeto 6080)
#   LINA_ZASLON_VNC_RFB_PORT - port x11vnc (privzeto 5900)
set -u
KOREN=$(cd "$(dirname "$0")/../.." && pwd)
if [ -z "${LINA_ZASLON_IZOLIRANO:-}" ]; then
  [ $# -ge 1 ] || { echo "uporaba: $0 <ukaz ...>" >&2; exit 2; }
  ZASLON=${LINA_ZASLON_ZASLON:-168}
  case "$ZASLON" in ''|*[!0-9]*) echo "ZAVRNJENO: zaslon mora biti stevilka" >&2; exit 2;; esac
  [ "$ZASLON" -ge 10 ] || { echo "ZAVRNJENO: zaslon :$ZASLON (pod 10 so pravi zasloni seje)" >&2; exit 2; }
  if [ -e "/tmp/.X11-unix/X$ZASLON" ]; then echo "zaslon :$ZASLON je zaseden" >&2; exit 2; fi
  BAZA=${LINA_ZASLON_TMP:-$KOREN/.preizkus-zaslona}
  mkdir -p -m 700 "$BAZA" || exit 2
  ZACASNO=$(mktemp -d "$BAZA/t.XXXXXX") || exit 2
  ZACASNO=$(realpath -e "$ZACASNO") || exit 2
  case "$ZACASNO" in /run/user*|/tmp/.X11-unix*) echo "ZAVRNJENO: zacasna mapa pod /run/user" >&2; exit 3;; esac
  mkdir -m 700 "$ZACASNO/run" "$ZACASNO/dom" "$ZACASNO/tmp" || exit 2
  UID_=$(id -u)
  PRED=$(ls -la "/run/user/$UID_/at-spi" 2>&1)
  NODE=$(command -v node)
  VNC_PORT=${LINA_ZASLON_VNC_PORT:-6080}
  VNC_RFB_PORT=${LINA_ZASLON_VNC_RFB_PORT:-5900}
  if [ "${LINA_ZASLON_VNC:-0}" = "1" ]; then
    echo "VNC/noVNC nacin: port $VNC_PORT (samo 127.0.0.1)"
    echo "Zaslon: http://127.0.0.1:$VNC_PORT/vnc.html"
  fi
  env -i PATH=/usr/bin:/bin HOME="$ZACASNO/dom" XDG_RUNTIME_DIR="$ZACASNO/run" TMPDIR="$ZACASNO/tmp" LANG=C.UTF-8 LC_ALL=C.UTF-8 \
    LINA_ZASLON_IZOLIRANO=1 LINA_ZASLON_ZASLON="$ZASLON" LINA_ZASLON_ZIVO=1 LINA_PODROBNI_POTEK=1 LINA_ZASLON_NODE="$NODE" \
    LINA_ZASLON_VNC="${LINA_ZASLON_VNC:-0}" LINA_ZASLON_VNC_PORT="$VNC_PORT" LINA_ZASLON_VNC_RFB_PORT="$VNC_RFB_PORT" \
    /usr/bin/dbus-run-session -- /bin/bash "$0" "$@"
  IZ=$?
  PO=$(ls -la "/run/user/$UID_/at-spi" 2>&1)
  if [ "$PRED" != "$PO" ]; then echo "OPOZORILO: /run/user/$UID_/at-spi se je spremenil"; echo "pred: $PRED"; echo "po: $PO"; IZ=90; fi
  [ -e "/tmp/.X11-unix/X$ZASLON" ] && { echo "OPOZORILO: vticnik Xvfb :$ZASLON je ostal"; IZ=91; }
  echo "zacasna mapa: $ZACASNO"
  echo "IZHOD $IZ"
  exit $IZ
fi
XR=$(realpath -e "${XDG_RUNTIME_DIR:-/nic}" 2>/dev/null) || { echo "ZAVRNJENO: XDG_RUNTIME_DIR ne obstaja" >&2; exit 3; }
case "$XR" in /run/user*) echo "ZAVRNJENO: XDG_RUNTIME_DIR=$XR" >&2; exit 3;; esac
# vodilo seje mora biti tisto, ki ga je pravkar ustvaril dbus-run-session (unix:path=/tmp/dbus-...)
case "${DBUS_SESSION_BUS_ADDRESS:-}" in unix:path=/tmp/dbus-*) ;; *) echo "ZAVRNJENO: vodilo seje ni zasebno (${DBUS_SESSION_BUS_ADDRESS:-})" >&2; exit 3;; esac
[ -z "${AT_SPI_BUS_ADDRESS:-}" ] || { echo "ZAVRNJENO: AT_SPI_BUS_ADDRESS je nastavljen" >&2; exit 3; }
PIDs=""
zapri() {
  for p in $PIDs; do kill "$p" 2>/dev/null; done
  for p in $PIDs; do wait "$p" 2>/dev/null; done
}
trap zapri EXIT
Xvfb ":$LINA_ZASLON_ZASLON" -screen 0 1920x1080x24 -nolisten tcp >/dev/null 2>&1 &
X=$!
PIDs="$PIDs $X"
for _ in $(seq 50); do xdpyinfo -display ":$LINA_ZASLON_ZASLON" >/dev/null 2>&1 && break; sleep 0.1; done
kill -0 $X 2>/dev/null || { echo "Xvfb se ni zagnal" >&2; exit 4; }
export DISPLAY=":$LINA_ZASLON_ZASLON"

# VNC/noVNC za pregled zaslona (LINA_ZASLON_VNC=1): vezava SAMO na 127.0.0.1, nikoli na 0.0.0.0.
if [ "${LINA_ZASLON_VNC:-0}" = "1" ]; then
  VNC_PORT=${LINA_ZASLON_VNC_PORT:-6080}
  VNC_RFB_PORT=${LINA_ZASLON_VNC_RFB_PORT:-5900}
  if command -v x11vnc >/dev/null 2>&1; then
    x11vnc -display ":$LINA_ZASLON_ZASLON" -nopw -forever -shared -listen 127.0.0.1 -rfbport "$VNC_RFB_PORT" >/dev/null 2>&1 &
    VNC_PID=$!
    PIDs="$PIDs $VNC_PID"
    echo "x11vnc tece na 127.0.0.1:$VNC_RFB_PORT"
  else
    echo "OPOZORILO: x11vnc ni na voljo, VNC ne bo deloval" >&2
  fi
  if command -v websockify >/dev/null 2>&1; then
    NOVNC_DIR=""
    for d in /usr/share/novnc /opt/novnc "$HOME/novnc" /usr/local/share/novnc; do
      [ -d "$d" ] && [ -f "$d/vnc.html" ] && NOVNC_DIR="$d" && break
    done
    if [ -n "$NOVNC_DIR" ]; then
      websockify --web="$NOVNC_DIR" "127.0.0.1:$VNC_PORT" "127.0.0.1:$VNC_RFB_PORT" >/dev/null 2>&1 &
      WS_PID=$!
      PIDs="$PIDs $WS_PID"
      echo "noVNC tece na http://127.0.0.1:$VNC_PORT/vnc.html"
    else
      echo "OPOZORILO: noVNC ni na voljo (novnc/vnc.html), Web VNC ne bo deloval" >&2
    fi
  else
    echo "OPOZORILO: websockify ni na voljo, noVNC ne bo deloval" >&2
  fi
fi

cd "$KOREN" || exit 2
"$@"
