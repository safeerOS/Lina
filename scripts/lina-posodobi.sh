#!/bin/bash
# Posodobitev Line iz programa (lastnik 23. 11. 2026: »Ne prenosnika to more biti del programa«). V paketu je kot
# /opt/Lina/resources/lina/posodobi.sh; zazene jo streznik Line (posodobitev.server.ts) kot LOCEN proces (setsid),
# ker zapre Lino in s tem tudi streznik.
# Raba: posodobi.sh [--preveri] <pot do .deb> <podatkovna mapa Line> <sha256 preverjene datoteke> [<paket>]
# <paket> (25. 11. 2026): s seznama dovoljenih (lina-lupina, safeer-os); brez njega lina-lupina. Za safeer-os Lina ostane odprta
# in Safeer OS ne dobi nobenega signala: novo razlicico zazene sam (nova_razlicica, koda 75).
# --preveri: samo izpise na stdout, kaj bi naredil (brez obvestila, dnevnika, zapiranja Line in pkexec).
# Nikoli ne namesti starejse ali enake razlicice (23. 11. 2026 je bil pomotoma namescen 0.2.5 cez 0.2.8).
set -u
PATH=/usr/bin:/bin
# Streznik Line tece v nacinu Node; podedovano bi lina-lupina zagnalo Node namesto programa.
unset ELECTRON_RUN_AS_NODE LINA_LUPINA_ZETON
PREVERI=0
if [ "${1:-}" = "--preveri" ]; then PREVERI=1; shift; fi
[ $# -eq 3 ] || [ $# -eq 4 ] || { echo "raba: $0 [--preveri] <deb> <mapa> <sha256> [<paket>]" >&2; exit 2; }
DEB=$1; MAPA=$2; SHA=$3; PRICAKOVAN=${4:-lina-lupina}
case "$PRICAKOVAN" in
  lina-lupina) PROGRAM=Lina; IZID=posodobitev-izid.json ;;
  safeer-os) PROGRAM="Safeer OS"; IZID=posodobitev-izid-safeer-os.json ;;
  *) echo "paket ni na seznamu dovoljenih" >&2; exit 2 ;;
esac

for a in "$DEB" "$MAPA"; do
  case "$a" in /*) ;; *) echo "pot ni absolutna" >&2; exit 2 ;; esac
  case "$a" in *[[:cntrl:]]*) echo "pot ima nadzorne znake" >&2; exit 2 ;; esac
done
[[ "$SHA" =~ ^[0-9a-f]{64}$ ]] || { echo "neveljavna vsota" >&2; exit 2; }
[ -d "$MAPA" ] || { echo "podatkovne mape ni" >&2; exit 2; }

DNEVNIK="$MAPA/posodobitev.log"
NOVA=""
sporoci() {
  [ $PREVERI = 1 ] && { echo "$1"; return; }
  notify-send -a Lina "Posodobitev: $PROGRAM" "$1" 2>/dev/null
  echo "$(date '+%F %T') $1" >> "$DNEVNIK"
}
# Izid s fiksnimi polji (razlicica je samo stevke in pike, koda je s seznama), atomarno prek zacasne datoteke.
izid() {
  [ $PREVERI = 1 ] && return
  local r=$NOVA
  [[ "$r" =~ ^[0-9]+(\.[0-9]+)*$ ]] || r=0
  printf '{"cas":"%s","razlicica":"%s","ok":%s,"koda":"%s"}\n' "$(date -u +%FT%TZ)" "$r" "$1" "$2" > "$MAPA/.posodobitev-izid.tmp" \
    && mv -f "$MAPA/.posodobitev-izid.tmp" "$MAPA/$IZID"
}
# pkexec 126/127. Brez okna za geslo (Lina ni v namizni seji, npr. zagnana prek ssh; testni PC 19. 12. 2026) pkexec
# javi »Error creating textual authentication agent«: to ni preklic, lastnik mora vedeti, kaj narediti.
sporoci_preklic() {
  # samo vrstice tega poskusa (ZAC pred pkexec): stara vrstica prejsnjega poskusa ne sme pravega preklica spremeniti v napako
  if tail -n +$((${ZAC:-0} + 1)) "$DNEVNIK" 2>/dev/null | grep -q "authentication agent"; then
    sporoci "Okno za geslo se ni odprlo, ker Lina ni odprta z namizja (na primer zagnana na daljavo). Zapri Lino, jo odpri iz menija in posodobi znova."; izid false napaka
  else
    sporoci "Posodobitev je preklicana (geslo ni bilo vpisano)."; izid false preklicano
  fi
}

if [ $PREVERI = 0 ]; then
  # Ena posodobitev naenkrat tudi med procesi (streznik ima svoj zaklep, ta velja, ce bi skripto zagnal se kdo).
  exec 9>"$MAPA/posodobitev.lock" || exit 1
  flock -n 9 || { sporoci "Posodobitev ze tece."; exit 1; }
fi

[ -f "$DEB" ] || { sporoci "Paketa ni: $DEB"; izid false napaka; exit 1; }
PAKET=$(/usr/bin/dpkg-deb -f "$DEB" Package 2>/dev/null)
NOVA=$(/usr/bin/dpkg-deb -f "$DEB" Version 2>/dev/null)
[ "$PAKET" = "$PRICAKOVAN" ] || { sporoci "Datoteka ni paket $PRICAKOVAN."; NOVA=""; izid false napacen_paket; exit 1; }
[[ "$NOVA" =~ ^[0-9]+(\.[0-9]+)*$ ]] || { sporoci "Razlicica paketa ni veljavna."; NOVA=""; izid false napacen_paket; exit 1; }
VSOTA=$(sha256sum "$DEB" | cut -d' ' -f1)
[ "$VSOTA" = "$SHA" ] || { sporoci "Vsota paketa se ne ujema s preverjeno; nic ne namescam."; izid false vsota; exit 1; }
# Tudi po vsakem cakanju (ure, dnevi): lastnik je lahko vmes sam namestil novejso.
samo_novejsa() {
  ZDAJ=$(/usr/bin/dpkg-query -W -f='${Version}' "$PAKET" 2>/dev/null) || ZDAJ=ni
  [ -n "$ZDAJ" ] || ZDAJ=ni
  if [ "$ZDAJ" = "ni" ] || ! /usr/bin/dpkg --compare-versions "$NOVA" gt "$ZDAJ"; then
    sporoci "Paket $NOVA ni novejsi od namescene $ZDAJ; nic ne namescam."; izid false ni_novejsa; exit 1
  fi
}
samo_novejsa
if [ $PREVERI = 1 ]; then echo "paket: $PAKET | namesceno: $ZDAJ | nova: $NOVA | $DEB | ukaz: /usr/bin/pkexec /bin/bash (preverjena kopija)"; exit 0; fi

# Del, ki tece kot root: besedilo je v tej skripti (last roota) in gre kot argument, zato ga med cakanjem ni mogoce zamenjati. Paket se
# najprej prepise v mapo, ki je dostopna samo rootu, in preveri TAM; namesti se ta kopija. Konec vhoda ali rok = nic se ne namesti.
NAMESTI='set -u; PATH=/usr/sbin:/usr/bin:/sbin:/bin; export PATH; umask 077
m=$(mktemp -d /var/tmp/lina-posodobitev.XXXXXXXXXX) || exit 1
trap "rm -rf -- \"$m\"" EXIT
[ -f "$1" ] && timeout 120 cp -- "$1" "$m/paket.deb" || exit 5
echo "$2  $m/paket.deb" | sha256sum -c --status || exit 3
echo overjeno
read -r -t 3600 o && [ "$o" = namesti ] || exit 4
/usr/bin/dpkg --refuse-downgrade -i "$m/paket.deb" </dev/null >&2'

if [ "$PAKET" = "safeer-os" ]; then
  exec </dev/null >/dev/null
  sporoci "Namescam $PROGRAM $NOVA (zdaj $ZDAJ). Vpisite geslo v oknu; kot program bo navedlo /bin/bash."
  # Brez zapiranja Line in brez signalov Safeer OS (skil safeer-os-ponovni-zagon-link).
  ZAC=$(wc -l < "$DNEVNIK" 2>/dev/null)
  /usr/bin/pkexec /bin/bash -c "$NAMESTI" lina-posodobitev "$DEB" "$SHA" <<< namesti 2>> "$DNEVNIK" 9>&-
  KODA=$?
  ZDAJ2=$(/usr/bin/dpkg-query -W -f='${Version}' safeer-os 2>/dev/null)
  if [ $KODA = 0 ] && [ "$ZDAJ2" = "$NOVA" ]; then
    sporoci "Safeer OS $NOVA je namescen. Nova razlicica se zazene sama."; izid true namesceno; exit 0
  elif [ $KODA = 126 ] || [ $KODA = 127 ]; then
    sporoci_preklic; exit 1
  elif [ $KODA = 3 ]; then
    sporoci "Vsota paketa se ne ujema s preverjeno; nic ne namescam."; izid false vsota; exit 1
  else
    # dpkg --refuse-downgrade starejsi paket preskoci in vrne 0: to ni uspeh in ni napaka
    [ $KODA = 0 ] && samo_novejsa
    sporoci "Namestitev ni uspela (ostaja $ZDAJ2). Podrobnosti: $DNEVNIK"; izid false napaka; exit 1
  fi
fi
ukaz_procesa() { tr '\0' ' ' < "/proc/$1/cmdline" 2>/dev/null; }
# Lina brez --koncaj (starejsa ali odprta med namestitvijo): SIGTERM samo glavnemu procesu (brez --type in brez streznika).
zapri_zagnane() {
  local p a i
  for p in $(pgrep -u "$(id -u)" -x lina-lupina); do
    a=$(ukaz_procesa "$p")
    case "$a" in *--type=*|*index.mjs*) ;; *) kill -TERM "$p" 2>/dev/null ;; esac
  done
  for i in $(seq 1 10); do pgrep -u "$(id -u)" -x lina-lupina >/dev/null || return 0; sleep 1; done
  ! pgrep -u "$(id -u)" -x lina-lupina >/dev/null
}
# U1 (lastnik 21. 12. 2026): posodobitev ne prekine naloge ali klica in Lina nikoli ne caka zaprta na geslo.
#   1. »pripravljen«: streznik odgovori »da« v varnem trenutku (druge vrstice so razlog cakanja za obvestilo);
#   2. geslo se vpise, DOKLER LINA SE TECE; preklic, potek roka ali napacno geslo Line sploh ne zapre;
#   3. »overjeno«: streznik znova preveri, da nic ne tece, in sele z drugim »da« se Lina zapre in paket namesti.
# Konec vhoda brez »da« (Lina se je zaprla, stanja ni) = odlozeno.
# Posodobitev zazene skripto ZE NAMESCENE razlicice, zato to velja sele od naslednje posodobitve po namestitvi te razlicice.
ROK_GESLA=600     # s; tudi brez roka bi Lina delala naprej, okno pa ne sme viseti v nedogled
ROK_PO_GESLU=3000 # s; krajsi od roka korenskega dela spodaj, da »da« nikoli ne zapre Line brez namestitve
pocakaj_da() {
  local konec=$((SECONDS + $1)) o=""
  while read -r -t $((konec > SECONDS ? konec - SECONDS : 1)) o && [ "$o" != da ]; do sporoci "$o"; done
  [ "$o" = da ]
}
odlozi() { sporoci "$1"; izid false odlozeno; exit 1; }

echo pripravljen
pocakaj_da 2592000 || odlozi "Posodobitev je odlozena: ni bilo mogoce potrditi, da nobena naloga ali klic ne tece. Odpri Lino in posodobi znova."
samo_novejsa
# pkexec besedila okna ne sprejme (samo iz datoteke dejanj polkit), zato Lina prej pove, kaj bo okno pokazalo
sporoci "Odprlo se bo okno za geslo; kot program bo navedlo /bin/bash. Z geslom potrdis samo namestitev Lina $NOVA (zdaj $ZDAJ). Lina do takrat dela naprej."
ZAC=$(wc -l < "$DNEVNIK" 2>/dev/null)
# read pred exec: opisnika se shranita, preden bi se koncani proces ze pospravil
coproc KORENSKI { read -r _; exec /usr/bin/pkexec /bin/bash -c "$NAMESTI" lina-posodobitev "$DEB" "$SHA" 2>> "$DNEVNIK" 9>&-; }
PID_ROOT=$KORENSKI_PID
exec 7<&"${KORENSKI[0]}" 8>&"${KORENSKI[1]}"
eval "exec ${KORENSKI[0]}<&- ${KORENSKI[1]}>&-" # samo stevilki; oblika exec {POLJE[i]} v bash 5.1 ne deluje
trap '' PIPE # konec streznika ali korenskega dela skripte ne sme ubiti (Lina bi ostala zaprta)
echo >&8
ODG=""
read -r -t "$ROK_GESLA" ODG <&7
KODA=$?
if [ "$ODG" != overjeno ]; then
  exec 8>&-
  if [ $KODA -gt 128 ]; then
    kill "$PID_ROOT" 2>/dev/null
    odlozi "Posodobitev je odlozena: gesla ni bilo v desetih minutah. Lina dela naprej; posodobi, ko bos ob racunalniku."
  fi
  wait "$PID_ROOT"
  KODA=$?
  # pkexec: 126 = uporabnik je zavrnil ali zaprl okno za geslo (ali okna ni bilo, glej sporoci_preklic), 127 = ni pooblastila.
  if [ $KODA = 126 ] || [ $KODA = 127 ]; then
    sporoci_preklic; exit 1
  fi
  if [ $KODA = 3 ]; then sporoci "Vsota paketa se ne ujema s preverjeno; nic ne namescam."; izid false vsota; exit 1; fi
  sporoci "Namestitev ni uspela (ostaja $ZDAJ). Podrobnosti: $DNEVNIK"; izid false napaka; exit 1
fi
echo overjeno 2>/dev/null
# Razlicico tik pred »da« preveri streznik (po »da« se ze zapira); ce ni vec novejsa, zapre vhod in razlog pove samo_novejsa.
pocakaj_da "$ROK_PO_GESLU" || { samo_novejsa; false; } || odlozi "Posodobitev je odlozena: naloga ali klic se tece. Lina dela naprej; posodobi znova pozneje."
# streznik se ugasa: njegovi cevi ne smeta ostati vhod in izhod namestitve
exec </dev/null >/dev/null
sporoci "Namescam $PROGRAM $NOVA (zdaj $ZDAJ)."
# Cisto zaprtje (od 0.2.7). Ne pkill: ubil bi tudi procese Chromiuma in Lina bi se sesula.
/opt/Lina/lina-lupina --koncaj >/dev/null 2>&1 < /dev/null 9>&-
# Zeton za --koncaj velja samo za to Lino; nova (setsid spodaj) ga ne sme podedovati.
unset LINA_KONCAJ_ZETON
for i in $(seq 1 15); do pgrep -u "$(id -u)" -x lina-lupina >/dev/null || break; sleep 1; done
zapri_zagnane
echo namesti 2>/dev/null >&8
exec 8>&-
wait "$PID_ROOT"
KODA=$?
exec 7<&-
trap - PIPE
# Lina, odprta MED namestitvijo (z namizja; 18. 12. 2026), tece iz izbrisane stare datoteke in bi ostala namesto nove.
# Ce se po TERM ne zapre, to zapisemo in povemo, da se ne ponovi tiho (seja Line, 18. 12. 2026).
ZAPRTA=1
zapri_zagnane || { ZAPRTA=0; sporoci "Stara Lina se ni zaprla. Zapri Lino in jo odpri znova."; }
# Lina se odpre znova vedno, tudi ce namestitev ni uspela.
# 9>&-: nova Lina ne sme podedovati zaklepa, sicer bi naslednja posodobitev dobila »ze tece«.
setsid /opt/Lina/lina-lupina >/dev/null 2>&1 < /dev/null 9>&- &
ZDAJ2=$(/usr/bin/dpkg-query -W -f='${Version}' lina-lupina 2>/dev/null)
if [ $KODA = 0 ] && [ "$ZDAJ2" = "$NOVA" ]; then
  # Stara Lina, ki se ni zaprla, drzi zaklep enega primerka: nova se ni zagnala, zato ne recemo »zagnana«.
  if [ $ZAPRTA = 1 ]; then sporoci "Lina $NOVA je namescena in zagnana."; else sporoci "Lina $NOVA je namescena. Staro Lino zapri in jo odpri znova."; fi
  izid true namesceno
else
  # dpkg --refuse-downgrade starejsi paket preskoci in vrne 0: to ni uspeh in ni napaka
  [ $KODA = 0 ] && samo_novejsa
  sporoci "Namestitev ni uspela (ostaja $ZDAJ2). Podrobnosti: $DNEVNIK"; izid false napaka; exit 1
fi
