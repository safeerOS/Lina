#!/usr/bin/env python3
"""Lina-Kernel: Varen lokalni API strežnik za orkestrator Lino.

Omogoča varno izvajanje terminalskih ukazov, dostop do datotečnega sistema
ter neposredno Safeer ADB povezavo na mobilne naprave s preverjanjem žetona (token).
Posluša izključno na lokalnem vmesniku (127.0.0.1) in uporablja standardno knjižnico Python.
"""

from __future__ import annotations

import argparse
import ctypes
import hmac
import fnmatch
import json
import os
import re
import secrets
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

try:
    import fcntl  # zaklep zapisa zetona (Kernel tece na Linuxu; drugje brez zaklepa)
except ImportError:  # pragma: no cover
    fcntl = None  # type: ignore[assignment]

RAZLICICA = "0.1.0"
PRIVZETI_HOST = "127.0.0.1"
PRIVZETA_VRATA = 7447
NAJVEC_VELIKOST_TELESA = 10 * 1024 * 1024  # 10 MB
ROK_UKAZA_S = 120  # Privzeti rok za terminalske ukaze

# Naloga 38: ukazi lupine, pisanje datotek in ADB, ki spremeni napravo, so PRIVZETO IZKLOPLJENI (ni produkcijskega klicatelja,
# nepovratna dejanja zahtevajo lastnikov »da«, ki ga ta streznik ne vidi). Vklop samo z izrecnim --dovoli-izvajanje.
# ADB tudi z vklopom samo bralni podukazi (pravilo lastnika: naprave samo bralno, reboot/install/uninstall le z »da«).
ADB_BRALNI = {"devices", "get-state", "get-serialno", "version"}
ADB_SHELL_BRALNI = {"getprop", "dumpsys", "pidof", "pm"}
# dumpsys samo za branje paketa (dumpsys battery set / deviceidle force-idle spremenita napravo)
ADB_DUMPSYS_BRALNI = {"package"}
ADB_PM_BRALNI = {"list", "path"}


def adb_dovoljen(argumenti: list[str]) -> bool:
    """Samo bralni ADB: devices/get-state, shell getprop/dumpsys/pidof, shell pm list|path."""
    if not argumenti:
        return False
    if argumenti[0] in ADB_BRALNI:
        return len(argumenti) <= 2
    if argumenti[0] == "shell" and len(argumenti) >= 2 and argumenti[1] in ADB_SHELL_BRALNI:
        if any(any(z in a for z in ";|&`$<>\n") for a in argumenti[1:]):
            return False
        if argumenti[1] == "pm":
            return len(argumenti) >= 3 and argumenti[2] in ADB_PM_BRALNI
        if argumenti[1] == "dumpsys":
            # samo »dumpsys package <ime.paketa>« (ne »write« ali zastavice)
            return len(argumenti) == 4 and argumenti[2] in ADB_DUMPSYS_BRALNI and bool(re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+", argumenti[3]))
        if argumenti[1] == "getprop":
            return len(argumenti) <= 3
        return True
    return False


# Naloga 40: pravila po IMENU PROGRAMA (argv[0]), ne po podnizu (prej obid s seznamom ali dvojnim presledkom). Ukaz je vedno seznam
# argumentov (brez lupine). Razred: »branje« = brez vprasanja, »potrditev« = samo z lastnikovim »da« (zahteva nosi potrjeno: true),
# »prepovedano« = nikoli. Isto pravilo uporabi Lina pred zagonom (--razvrsti), zato vprasanje lastnika ne potrebuje zagnanega Kernela.
# slepi pregled 40 F4: grep ni bralni (GNU sprejme okrajsave --recur, --directories=recurse -> rekurzivni izpis doma)
BRALNI_PROGRAMI = {"ls", "cat", "head", "tail", "wc", "stat", "pwd", "whoami", "id", "uname", "df", "du", "find", "git",
                   "realpath", "readlink", "sha256sum", "lsblk", "findmnt"}
# lsblk in findmnt: samo nastete zastavice (kratke, kratke z vrednostjo, dolge tocno po imenu - brez okrajsav). Izpuscene berejo druge
# datoteke ali imenski prostor (--sysroot, -F, -s, -N, --verify) ali cakajo v nedogled (--poll).
ZASTAVICE_DISKOV = {
    "lsblk": ("AabDdfiJlMmNnOPprSstvz", "eEIoTwx",
              {"--noempty", "--all", "--bytes", "--discard", "--nodeps", "--fs", "--ascii", "--json", "--list", "--merge", "--perms", "--nvme",
               "--noheadings", "--output-all", "--pairs", "--paths", "--raw", "--scsi", "--inverse", "--topology", "--virtio", "--zoned",
               "--exclude", "--dedup", "--include", "--output", "--tree", "--width", "--sort", "--help", "--version"}),
    "findmnt": ("AabCcDefiJklmnPRrUuv", "dOoSTMt",
                {"--all", "--ascii", "--bytes", "--nocanonicalize", "--canonicalize", "--df", "--evaluate", "--first-only", "--invert", "--json",
                 "--kernel", "--list", "--mtab", "--noheadings", "--output-all", "--pairs", "--pseudo", "--shadowed", "--submounts", "--raw",
                 "--real", "--tree", "--uniq", "--notruncate", "--nofsroot", "--vfs-all", "--direction", "--options", "--output", "--source",
                 "--target", "--mountpoint", "--types", "--help", "--version"}),
}
# koda 1 ali 2 z izpisom: del map ni bil dostopen, preostalo je uporabno (samo ti programi; sha256sum -c s kodo 1 je res neuspeh)
DELEN_USPEH = {"du", "find", "ls", "df", "stat"}
# find: zastavice, ki izvedejo ukaz, brisejo ali pisejo
FIND_NEBRALNE = {"-exec", "-execdir", "-ok", "-okdir", "-delete", "-fprint", "-fprint0", "-fprintf", "-fls"}
GIT_BRALNI = {"status", "log", "diff", "show", "ls-files", "rev-parse"}
# slepi pregled 40 F5/F7: git sprejme okrajsave dolgih zastavic (--textc, --ext-d) in --no-index (diff cele mape zunaj repozitorija),
# zato bralni git dovoli samo dolge zastavice s tega seznama (kratke so bralne)
GIT_DOLGE_BRALNE = {"--oneline", "--stat", "--shortstat", "--numstat", "--name-only", "--name-status", "--short", "--porcelain", "--cached",
                    "--staged", "--graph", "--decorate", "--all", "--branch", "--abbrev-commit", "--no-color", "--show-toplevel",
                    "--abbrev-ref", "--is-inside-work-tree", "--reverse", "--merges", "--no-merges", "--first-parent", "--patch", "--"}
GIT_DOLGE_BRALNE_PREDPONE = ("--max-count=", "--format=", "--pretty=", "--since=", "--until=", "--author=", "--grep=", "--date=", "--untracked-files=",
                             "--short=", "--porcelain=", "--unified=", "--diff-filter=", "--abbrev=")
# nikoli, tudi s potrditvijo (unicenje diska)
PREPOVEDANI_PROGRAMI = {"mkfs", "shred", "wipefs", "dd", "fdisk", "sfdisk", "parted", "mke2fs", "mkswap", "mkdosfs", "mkntfs", "cfdisk", "gdisk", "sgdisk", "cgdisk",
                        "blkdiscard", "dcfldd", "dc3dd", "ddrescue", "nwipe", "scrub", "sg_format", "lvremove", "lvreduce", "vgremove", "pvremove", "pvcreate"}
# programi, ki disk unicijo samo z dolocenim podukazom ali zastavico (predpona)
UNICENJE_S_PODUKAZOM = {"nvme": ("format", "sanitize", "write-zeroes", "dsm"), "cryptsetup": ("luksFormat", "erase", "luksErase", "luksKillSlot"),
                        "hdparm": ("--security-erase", "--trim-sector", "--write-sector"), "lvm": ("lvremove", "lvreduce", "vgremove", "pvremove", "pvcreate"),
                        "mdadm": ("--zero-superblock", "--create", "-C"), "zpool": ("destroy", "create", "labelclear"), "zfs": ("destroy",)}
NAPRAVA_DISK = re.compile(r"/dev/(?:sd|hd|vd|xvd|nvme|mmcblk|md\d|dm-|mapper/|disk/|mtd|nbd|zd)")
OVOJI = {"sudo", "doas", "pkexec", "env", "nohup", "time", "exec", "command", "builtin", "nice", "ionice", "chrt", "taskset", "setsid", "timeout", "stdbuf", "busybox",
         "toybox", "xargs", "watch", "systemd-run", "systemd-inhibit", "unshare", "dbus-run-session", "xvfb-run", "coproc", "chroot", "flock", "nsenter", "parallel",
         "runuser", "setpriv", "fakeroot", "strace", "ltrace", "unbuffer", "eatmydata", "firejail"}
OVOJI_S_CILJEM = {"chroot", "flock", "ssh"}  # prvi argument ni program (mapa, zaklep, racunalnik)
LUPINE = {"sh", "bash", "dash", "zsh", "ksh", "ash", "fish", "rbash", "csh", "tcsh"}
BESEDE_LUPINE = {"{", "}", "!", "if", "then", "elif", "else", "while", "until", "do", "done", "fi"}
TOLMACI = re.compile(r"(?:python|perl|ruby|node|php|lua)[\d.]*$")
BRISANJE_V_KODI = re.compile(r"rmtree|rm_rf|rm_r\b|remove_tree|rmSync|rmdirSync|fs\.rm\b|\brm\s+-\w*[rR]|[\"']rm[\"']\s*,\s*[\"']-\w*[rR]")
UNICENJE_V_KODI = re.compile(r"\b(?:mkfs|wipefs|blkdiscard|sgdisk|shred)\b|\bdd\s+\S*(?:if|of)=")
SISTEMSKE_NADMAPE = {Path("/"), Path("/usr"), Path("/var")}
# cela drevesa, ki jih upravlja sistem (razen /usr/local)
SISTEMSKA_DREVESA = tuple(Path(p) for p in ("/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/boot", "/proc", "/sys", "/dev", "/etc", "/snap", "/var/lib/dpkg", "/var/lib/apt"))
# vlozeno besedilo (heredoc) je podatek samo v teh oblikah vrstice (cat, tee, sporocilo git commit in gh); vse drugo se presodi kot ukaz
_PREPROSTO = r"""(?:[^'"`#$;|&()<\\{}\n]|"[^"`$\\\n]*"|'[^'\n]*')*"""
_STAVKI = rf"(?:{_PREPROSTO}(?:&&|;))*"
_GIT_GH = r"(?:git(?: -C [\w./-]+)? commit|gh (?:pr|issue|release))"
_KONEC = r"""<<(?P<crta>-?)[ \t]*(?P<nav>['"]?)(?P<ime>[A-Za-z_]\w*)(?P=nav)"""
PREPROSTA_VRSTICA = re.compile(_STAVKI + _PREPROSTO)
HEREDOC_VRSTICA = re.compile(rf"(?P<prej>{_STAVKI}[ \t]*(?:cat|tee|{_GIT_GH})(?![\w./-]){_PREPROSTO}){_KONEC}(?P<potem>(?:[ \t]{_PREPROSTO})?)")
HEREDOC_SPOROCILO = re.compile(rf"""(?P<prej>{_STAVKI}[ \t]*{_GIT_GH}[ \t]{_PREPROSTO}(?:-m|-b|-n|--message|--body|--notes|--title)[ =])"\$\([ \t]*cat[ \t]*{_KONEC}[ \t]*""")
KONEC_SPOROCILA = re.compile(rf"""[ \t]*\)"(?P<potem>{_STAVKI}{_PREPROSTO})""")
# naloga 68 (POROCILO-64, tocka 5): vbrizg vnosa in dejanja dostopnosti samo prek orodij za upravljanje zaslona (dovoljeno okno,
# »Dovoli enkrat«), nikoli prek Kernela - tudi kot argument ovoja (env, sh -c, python3 -c). Hevristika po besedilu argumentov:
# vsak argument se normalizira (brez \, narekovajev in $IFS) in razreze na besede; ime, sestavljeno sele med izvajanjem
# (spremenljivka, $(...)), skripta, ki program poklice sama, ali lastna koda z XTEST tega ne ujame (zato so taki ukazi se vedno
# »potrditev«, nikoli »branje«).
PROGRAMI_VNOSA = {"xdotool", "ydotool", "ydotoold", "wtype", "xte", "dotool", "dotoolc", "xdo", "xvkbd", "xsendkey", "xmacroplay",
                  "xmacrorec2", "kdotool", "wlrctl", "evemu-play", "evemu-event", "pyautogui", "pynput", "dogtail", "cnee", "xnee", "gdotool",
                  "robotjs", "x11vnc",
                  "uinput", "evdev", "atspi", "pyatspi", "lina-atspi", "accerciser"}
VNOS_ZASLONA = re.compile(r"org\.a11y|/dev/uinput|xtest\.fake_input|fake_input|XTestFake|portal\.RemoteDesktop|org\.Cinnamon\.Eval|org\.gnome\.Shell\.Eval",
                          re.IGNORECASE)
# ime, razbito z znaki lupine (xd$(:)otool, x\<nl>dotool): po odstranitvi vsega razen crk in stevk
STISNJENA_IMENA = ("xdotool", "ydotool", "pyatspi", "pyautogui", "xmacroplay", "kdotool", "gdotool")
# programi, ki ime orodja za vnos smejo omeniti kot podatek (grep Atspi, which xdotool, cat zapiski.txt)
OMENJANJE_DOVOLJENO = {"ls", "cat", "head", "tail", "wc", "stat", "pwd", "whoami", "id", "uname", "df", "du", "realpath", "readlink",
                       "sha256sum", "grep", "egrep", "fgrep", "which", "whereis", "whatis", "apt-cache", "dpkg-query"}
RAZLOG_VNOSA = "vnos v okna gre samo prek orodij za upravljanje zaslona (dovoljeno okno, Dovoli enkrat)"


def je_vnos_zaslona(argv: list[str]) -> bool:
    """Slepi pregled 68 (krog 2): bralni programi (cat, grep, git log ...) smejo imena le omeniti (grep Atspi src); zanje se
    preverijo samo vzorci D-Bus in uinput. Vsi drugi programi (lupina, tolmac, find -exec ...) se preverijo v celoti."""
    program = os.path.basename(argv[0]) if argv else ""
    # grep in rg nista »branje« (rekurzivni izpis doma, slepi pregled 40 F4), vnosa pa ne moreta izvesti
    # samo programi, ki ne morejo zagnati drugega programa (brez find, git, man, rg: -exec, alias, -P, --pre), in samo po imenu (ne /tmp/cat)
    bralni = bool(argv) and "/" not in argv[0] and program in OMENJANJE_DOVOLJENO
    # D-Bus Eval lupine, razbit na argumente (busctl ... org.gnome.Shell ... Eval)
    if any(re.search(r"org\.(?:Cinnamon|gnome\.Shell)", a, re.IGNORECASE) for a in argv) and any(re.fullmatch(r"(?i)eval", a) for a in argv):
        return True
    for a in argv:
        n = re.sub(r"\$\{?IFS\}?", " ", a).replace("\\", "").replace("'", "").replace('"', "")
        if VNOS_ZASLONA.search(n):
            return True
        if bralni:
            continue
        stisnjeno = re.sub(r"[^a-z0-9]", "", n.lower())
        if any(i in stisnjeno for i in STISNJENA_IMENA):
            return True
        # pika loci besede (gi.repository.Atspi, lina-atspi.py), vezaj ne (zapiski-xdotool.txt ostane eno ime)
        besede = {b.lower() for b in re.split(r"[^A-Za-z0-9_-]+", n) if b}
        if besede & PROGRAMI_VNOSA:
            return True
        # glob v imenu programa (/usr/bin/xdot*, xd[!x]tool): beseda z * ? [ se primerja kot vzorec
        for b in re.split(r"[^A-Za-z0-9_.*?\[\]!^:-]+", n):
            if b and any(c in b for c in "*?[") and any(fnmatch.fnmatch(p, b.lower().replace("[^", "[!")) for p in PROGRAMI_VNOSA):
                return True
    return False
# mape in datoteke s skrivnostmi: nikoli branje, pisanje ali argument ukaza (tudi s potrditvijo)
SKRITE_PREPOVEDANE = [".ssh", ".gnupg", ".password-store", ".local/share/keyrings", ".pki", ".aws", ".kube", ".docker", ".mozilla",
                      ".config/google-chrome", ".config/chromium", ".config/BraveSoftware", ".gemini/oauth_creds.json",
                      ".config/gh", ".npmrc", ".pypirc", ".git-credentials", ".config/git/credentials", ".thunderbird", ".claude",
                      ".config/rclone", ".bash_history", ".zsh_history", ".python_history", ".var/app"]
# slepi pregled 40 R6: tudi v nizu argumenta (sh -c "cat ~/.ssh/id_rsa", okolje procesa z zetonom) nikoli, tudi s potrditvijo
# hevristika (ni zagotovilo: pot, sestavljena med izvajanjem, je ne ujame; tak ukaz je vedno »potrditev«)
NIZI_PREPOVEDANI = re.compile(r"(?:^|[/~\s'\"=])\.(?:ssh|gnupg|password-store)(?:/|$|[\s'\"])|(?:^|[/~\s'\"=])id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?(?:$|[\s'\"])|/proc/[^\s]*environ|lina-kernel\.zeton|Lina-kljuci|lina-izhodi-zasebni|lina-ci-kljuc-A")
SKRIVNOSTNO_IME = re.compile(
    r"^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:\..+)?|.+\.(?:pem|key|p12|pfx|jks|keystore|gpg|asc|kdbx|tfvars|tfstate(?:\.backup)?|zeton|kljuc)"
    r"|credentials.*\.json|secrets?\..+|\.env.*|\.netrc|\.pgpass|\.kljuc|\.git-credentials|lina-kernel\.zeton)$",
    re.IGNORECASE,
)
# sistemske psevdo-mape: okolje drugih procesov (/proc/<pid>/environ), naprave - nikoli kot branje brez vprasanja
SISTEMSKE_PREDPONE = ("/proc", "/sys", "/dev")


def _znotraj(koren: Path, pot: Path) -> bool:
    try:
        pot.relative_to(koren)
        return True
    except ValueError:
        return False


def mape_kljucev_lastnika(dom: Path, podatki: Path | None) -> list[Path]:
    """Naloga 45: mapa kljucev, ki jih je Lina predala lastniku (privzeta in iz zaupno/stanje.json); poskodovano stanje = cel dom."""
    mape = [dom / "Dokumenti" / "Lina-kljuci"]
    stanje = podatki / "zaupno" / "stanje.json" if podatki is not None else None
    if stanje is not None and stanje.exists():
        try:
            mapa = json.loads(stanje.read_text(encoding="utf-8")).get("lastnik", {}).get("mapa")
            if isinstance(mapa, str) and os.path.isabs(mapa):
                mape.append(Path(mapa))
        except (OSError, ValueError, AttributeError):
            mape.append(dom)
    return [m.resolve() for m in mape]


def nizi_mape_kljucev(dom: Path, podatki: Path | None) -> list[str]:
    nizi: set[str] = set()
    for m in mape_kljucev_lastnika(dom, podatki):
        if m == dom.resolve():
            continue  # poskodovano stanje: dom je ze prepovedan kot mapa, niz bi zaprl vse ukaze
        nizi.update({str(m), m.name})
        if _znotraj(dom.resolve(), m):
            nizi.add("~/" + str(m.relative_to(dom.resolve())))
    return sorted(n for n in nizi if len(n) >= 4)


def prepovedane_mape(dom: Path, podatki: Path | None) -> list[Path]:
    mape = [(dom / p).resolve() for p in SKRITE_PREPOVEDANE] + mape_kljucev_lastnika(dom, podatki)
    if podatki is not None:
        mape.append(podatki.resolve())
    return mape


def skrita_v_domu(pot: Path, dom: Path, izjeme: list[Path] | None = None) -> bool:
    """Pot v domaci mapi s skritim delom (.config, .local ...): tam so poverilnice programov - branje samo s potrditvijo (F8).
    Delovne mape naloge (izjeme, npr. ~/.local/share/lina/delo) se merijo od svojega korena (drugi krog slepega pregleda N1)."""
    for iz in izjeme or []:
        iz = iz.resolve()
        if _znotraj(iz, pot):
            return any(d.startswith(".") for d in pot.relative_to(iz).parts)
    if not _znotraj(dom, pot):
        return False
    return any(d.startswith(".") for d in pot.relative_to(dom).parts)


def izjeme_branja(podatki: Path | None, dovoljene: list[Path]) -> list[Path]:
    return ([podatki / "delo"] if podatki is not None else []) + list(dovoljene)


def razlog_prepovedane_poti(pot: Path, dom: Path, podatki: Path | None) -> str | None:
    """Pot (ze razresena) je prepovedana: mapa s skrivnostmi, mapa podatkov Line (razen delo/), datoteka s skrivnostjo."""
    if SKRIVNOSTNO_IME.match(pot.name):
        return "datoteka s skrivnostmi (kljuc, poverilnice, okolje)"
    for m in prepovedane_mape(dom, podatki):
        if _znotraj(m, pot):
            if podatki is not None and m == podatki.resolve() and _znotraj(podatki.resolve() / "delo", pot):
                continue
            return "mapa s skrivnostmi ali podatki Line"
    return None


def _kandidati_poti(argument: str) -> list[str]:
    """Argument, ki je morda pot: vsak argument, ki ni zastavica, vrednost za '=' (--file=/x) in zlepljena vrednost kratke zastavice
    (-f/x, F9); relativni glede na delovno mapo."""
    kand = [] if argument.startswith("-") else [argument]
    if "=" in argument:
        kand.append(argument.split("=", 1)[1])
    if argument.startswith("-") and not argument.startswith("--") and len(argument) > 2:
        kand.append(argument[2:])
    return [k for k in kand if k]


def varne_zastavice_diskov(program: str, argumenti: list[str]) -> bool:
    kratke, z_vrednostjo, dolge = ZASTAVICE_DISKOV[program]
    for a in argumenti:
        if not a.startswith("-"):
            continue
        if a.startswith("--"):
            if a.split("=", 1)[0] not in dolge:
                return False
            continue
        for znak in a[1:]:
            if znak in z_vrednostjo:
                break  # preostanek je vrednost
            if znak not in kratke:
                return False
        if a == "-":
            return False
    return True


def _brez_vlozenega_besedila(besedilo: str) -> str:
    """Izpusti telo heredoca, ki je zanesljivo samo podatek (sporocilo commita, vsebina datoteke). Ob vsakem dvomu ostane vse."""
    if "<<" not in besedilo:
        return besedilo
    vrstice, ven, i = besedilo.split("\n"), [], 0
    while i < len(vrstice):
        v = vrstice[i]
        sporocilo = HEREDOC_SPOROCILO.fullmatch(v)
        m = sporocilo or HEREDOC_VRSTICA.fullmatch(v)
        if not m:
            if not PREPROSTA_VRSTICA.fullmatch(v):  # narekovaj ali opomba lahko sega v naslednje vrstice
                ven += vrstice[i:]
                break
            ven.append(v)
            i += 1
            continue
        k = i + 1
        while k < len(vrstice) and not (vrstice[k].lstrip("\t") if m["crta"] else vrstice[k]).startswith(m["ime"]):
            k += 1
        konec = k < len(vrstice) and (vrstice[k].lstrip("\t") if m["crta"] else vrstice[k]) == m["ime"]
        zapre = KONEC_SPOROCILA.fullmatch(vrstice[k + 1]) if sporocilo and konec and k + 1 < len(vrstice) else None
        if not konec or (sporocilo and not zapre) or (not m["nav"] and re.search(r"[$`\\]", "".join(vrstice[i + 1:k]))):
            ven += vrstice[i:]
            break
        ven.append(m["prej"] + (zapre["potem"] if zapre else m["potem"]))
        i = k + (2 if sporocilo else 1)
    zunaj = "\n".join(ven)
    izvede = LUPINE | {"ssh", "su", "eval", "source", ".", "alias", "xargs"}
    return besedilo if any(os.path.basename(x) in izvede for x in re.findall(r"[\w./-]+", zunaj)) else zunaj


def _ukazi_lupine(besedilo: str) -> list[tuple[list[str], list[str], list[str]]]:
    """Besedilo za lupino kot ukazi: (argumenti, cilji preusmeritve >, vhodi <<<). Ni popoln razclenjevalnik; cesar ne razbere, presoja zavrne."""
    besedilo = _brez_vlozenega_besedila(besedilo)
    b = besedilo.replace("\\\n", "").replace("\n", " ; ")
    b = re.sub(r"\$'((?:\\.|[^'\\])*)'", lambda m: shlex.quote(re.sub(r"\\x([0-9a-fA-F]{1,2})|\\([0-7]{1,3})", lambda n: chr(int(n[1], 16) if n[1] else int(n[2], 8) & 255), m[1])), b)
    b = re.sub(r"\$\{IFS\}|\$IFS\b", " ", b)
    razlicice = [b]
    if "$(" in b or "`" in b:  # zamenjava ukaza se izvede tudi v dvojnih narekovajih
        razlicice.append(b.replace("$(", " ; ").replace("`", " ; ").replace('"', ""))
    ven = []
    for r in razlicice:
        def besede(t: str) -> list[str]:
            lx = shlex.shlex(t, posix=True, punctuation_chars=";&|()<>")
            lx.commenters, lx.whitespace_split = "", True
            return list(lx)
        try:
            w = besede(r)
        except ValueError:  # nezaprt narekovaj (npr. v opombi): brez pomena narekovajev
            w = besede(re.sub(r"['\"\\]", "", r))
        kos: list[str] = []
        cilji: list[str] = []
        vhodi: list[str] = []
        i = 0
        while i <= len(w):
            t = w[i] if i < len(w) else ";"
            if t and not t.strip(";&|()<>"):
                if set(t) & set("<>") and (t.endswith(">|") or not set(t) & set(";|()")):
                    if kos and kos[-1].isdigit():
                        kos.pop()  # 2>/dev/null
                    if i + 1 < len(w):
                        (vhodi if t == "<<<" else cilji if ">" in t else []).append(w[i + 1])
                    i += 2
                    continue
                if kos or cilji or vhodi:
                    ven.append((kos, cilji, vhodi))
                kos, cilji, vhodi = [], [], []
            else:
                kos.append(t)
            i += 1
    return ven


def _je_disk(pot: str) -> bool:
    try:
        return bool(NAPRAVA_DISK.match(os.path.normpath(pot)) or NAPRAVA_DISK.match(os.path.realpath(pot)) or stat.S_ISBLK(os.stat(pot).st_mode))
    except (OSError, ValueError):
        return False


def _varovana_mapa(p: Path, dom: Path) -> bool:
    """Mapa, ki se ne izbrise niti s potrditvijo: domaca in njene nadrejene, koren, sistemske mape, koren priklopljenega diska."""
    if any(_znotraj(d, p) for d in SISTEMSKA_DREVESA) and not any(_znotraj(d, p) and p != d for d in (Path("/usr/local"), Path("/dev/shm"))):
        try:
            return p.is_dir()  # ena datoteka ni mapa: o njej odloci lastnik
        except OSError:
            return True
    return p == dom or p in dom.parents or p == Path("/") or (p.parent in SISTEMSKE_NADMAPE and p.is_dir()) or os.path.ismount(p)


def razlog_unicenja(argv: list[str], mape: list[Path], dom: Path, lupina: bool = False, globina: int = 0) -> str | None:
    """Lastnik 21. 12. 2026: »Diska se ne sme izbrisati. Mapo pa samo to ki jo dovoli uporabnik.« Razlog za zavrnitev tudi za ovojem
    (sudo, env), v sh -c, find -exec in xargs; None = pravilo tu nima pripombe. Rekurzivno brisanje mora imenovati mapo s celo potjo, da lastnik
    v vprasanju vidi tocno to mapo. shortcut: vsebine skript in kode, sestavljene med izvajanjem, ne vidi; tak ukaz ostane pri potrditvi."""
    if globina > 8:
        return "ukaz je pregloboko gnezden za presojo"
    if lupina and argv[:1] == ["function"]:
        argv = argv[2:]
    while argv and lupina and (argv[0] in BESEDE_LUPINE or re.match(r"[A-Za-z_]\w*=", argv[0])):
        argv = argv[1:]
    if not argv:
        return None

    def naprej(a: list[str], l: bool = lupina) -> str | None:
        return razlog_unicenja(a, mape, dom, l, globina + 1)

    def besedilo(b: str) -> str | None:
        if len(b) > 20_000:
            return "ukaz je predolg za presojo"
        kosi = _ukazi_lupine(b)
        tu = list(mape)
        # tolmac brez datoteke bere kodo s standardnega vhoda (heredoc, <<<, cev): preveri celotno besedilo
        if any(TOLMACI.match(os.path.basename(x)) and all(y.startswith("-") or y in ("/dev/stdin", "/dev/fd/0", "/proc/self/fd/0") for y in k[i + 1:]) for k, _, _ in kosi for i, x in enumerate(k)):
            r = razlog_kode(b)
            if r:
                return r
        # awk in expect lahko program bereta iz vlozenega besedila
        if "<<" in b and any(re.search(r"(?:awk|expect)$", x) for k, _, _ in kosi for x in k):
            r = razlog_kode(b)
            if r:
                return r
        for kos, cilji, vhodi in kosi:
            if any(_je_disk(os.path.join(m, c)) for c in cilji for m in tu):
                return "pisanje naravnost na disk"
            r = razlog_unicenja(kos, tu, dom, True, globina + 1)
            for v in vhodi if not r else []:
                r = r or naprej(["sh", "-c", v])
            # echo '...' | sh
            if not r and kos and kos[0] in ("echo", "printf") and any(os.path.basename(x) in LUPINE for k, _, _ in kosi if k is not kos for x in k):
                r = naprej(["sh", "-c", " ".join(kos[1:])])
            if r:
                return r
            if kos and kos[0] in ("cd", "pushd") and len(tu) < 8:
                cilj = razresi(kos[1]) if len(kos) > 1 else dom
                tu += [(m / cilj).resolve() for m in tu[-1:]]
        return None

    def razlog_kode(koda: str) -> str | None:
        if NAPRAVA_DISK.search(koda) or UNICENJE_V_KODI.search(koda):
            return "koda omenja disk ali program, ki ga unici"
        if BRISANJE_V_KODI.search(koda):
            return "mape se ne brise v kodi; uporabi rm s celo potjo mape, da jo lastnik vidi"
        return None

    def razresi(a: str) -> str:
        return re.sub(r"^(?:~|\$HOME\b|\$\{HOME\})(?=/|$)", lambda _: str(dom), a)

    ime = argv[0]
    if lupina and (re.search(r"[$`]", razresi(ime)) or (len(ime) > 2 and re.search(r"[*?\[]", ime))):
        return "ime programa je sestavljeno sele med izvajanjem; napisi ga neposredno"
    program = os.path.basename(ime)
    ostalo = argv[1:]
    if program in PREPOVEDANI_PROGRAMI or program.startswith("mkfs."):
        return f"program {program} je prepovedan (unici disk)"
    if any(a.startswith(p) for p in UNICENJE_S_PODUKAZOM.get(program, ()) for a in ostalo) or (program == "badblocks" and any(re.match(r"-[a-z]*w", a) for a in ostalo)):
        return f"{program} s tem ukazom unici disk"
    poti = [a for a in ostalo if not a.startswith("-")]
    na_disk = [any(_je_disk(os.path.join(m, a)) for m in mape) for a in poti]
    if (program == "ntfsclone" or program.startswith("partclone.")) and any(_je_disk(b.split("=", 1)[-1]) for a, b in zip([""] + ostalo, ostalo) if re.match(r"-[oO]$|--overwrite|--output", a) or "=" in b):
        return "pisanje naravnost na disk"
    if program == "rsync" and any(a.startswith("--del") for a in ostalo) and poti and any(_varovana_mapa((m / razresi(poti[-1])).resolve(), dom) for m in mape):
        return "rsync --delete bi izpraznil disk, domaco ali sistemsko mapo"
    if program in ("cp", "mv", "install", "rsync", "qemu-img", "bmaptool") and na_disk and na_disk[-1] or program in ("tee", "truncate", "sponge", "rm") and any(na_disk):
        return "pisanje naravnost na disk"
    if program in LUPINE or program in ("su", "sg", "script", "runuser"):
        for i, a in enumerate(ostalo):
            if re.match(r"-[A-Za-z]*c|--command", a):
                koda = [a.split("=", 1)[1]] if a.startswith("--") and "=" in a else [x for x in ostalo[i + 1:] if not x.startswith("-")][:1]
                r = besedilo(koda[0]) if koda else None
                if r or program not in OVOJI:
                    return r
        if program not in OVOJI:
            return None
    if program == "command" and ostalo[:1] in (["-v"], ["-V"]):
        return None
    if program.endswith("awk") and "system" in " ".join(ostalo):
        return razlog_kode(" ".join(ostalo))
    if program in OVOJI or program == "ssh":
        # po moznosti je naslednja beseda lahko njena vrednost ali ze program: presodi se oboje
        if len(argv) > 200:
            return "ukaz je predolg za presojo"
        po_moznosti, cilj = False, program in OVOJI_S_CILJEM
        for i, a in enumerate(ostalo):
            if a.startswith("-"):
                for v in (a[2:], ostalo[i + 1] if i + 1 < len(ostalo) else "", a.split("=", 1)[-1]) if program == "env" and re.match(r"-S|--split", a) else ():
                    r = naprej(["sh", "-c", v])
                    if r:
                        return r
                po_moznosti = a != "--" and "=" not in a
                continue
            if re.match(r"[A-Za-z_]\w*=", a) or (program in ("timeout", "taskset", "chrt") and re.fullmatch(r"[\da-fx.,-]+[smhd]?", a)):
                continue
            if cilj and not po_moznosti:
                cilj = False
                continue
            r = naprej(["sh", "-c", " ".join(ostalo[i:])]) if program in ("ssh", "watch", "flock", "parallel") else naprej(ostalo[i:])
            if r:
                return r
            if not po_moznosti:
                break
            po_moznosti = False
        return None
    if program in ("eval", "trap"):
        return besedilo(" ".join(ostalo if program == "eval" else ostalo[:1]))
    if TOLMACI.match(program) and any(re.match(r"-\w*[ceErp]|--eval|--print", a) for a in ostalo):
        return razlog_kode(" ".join(ostalo))

    def razlog_mape(a: str, rekurzivno: bool, imenovano: bool = False) -> str | None:
        a = razresi(a)
        if rekurzivno and re.search(r"[${`]", a):
            return "mapa za brisanje ni imenovana; napisi njeno celo pot"
        glob = re.search(r"[*?\[]", a)
        osnova = a[: a.rfind("/", 0, glob.start()) + 1] if glob else a
        vse = bool(glob) and not re.sub(r"[*?.\[\]!^/]", "", a[len(osnova):])
        for m in mape:
            p = (m / osnova).resolve()
            if _varovana_mapa(p, dom) and (not glob or rekurzivno or vse):
                return f"brisanje cele mape {p} ni dovoljeno (disk, domaca ali sistemska mapa)"
        if rekurzivno and not imenovano and not a.startswith("/"):
            return "za brisanje mape napisi njeno celo pot, da lastnik vidi, katero dovoli"
        return None

    if program == "find":
        i = next((j for j, a in enumerate(ostalo) if a.startswith("-") and a not in ("-H", "-L", "-P") or a in ("(", "!")), len(ostalo))
        zacetki = [a for a in ostalo[:i] if a not in ("-H", "-L", "-P")] or ["."]
        brise = "-delete" in ostalo
        for j, a in enumerate(ostalo):
            if a in ("-exec", "-execdir", "-ok", "-okdir"):
                notranji = ostalo[j + 1:]
                notranji = notranji[: next((n for n, x in enumerate(notranji) if x in (";", "+")), len(notranji))]
                brise = brise or any(os.path.basename(x) in ("rm", "rmdir", "unlink") for x in notranji)
                r = naprej([x.replace("{}", "/x/najdeno") for x in notranji])
                if r:
                    return r
        # find build -name '*.o' -delete: ime pove, kaj se brise; varovane mape ostanejo prepovedane
        ime_pove = any(x in ("-name", "-iname", "-path") and re.search(r"\w", y) for x, y in zip(ostalo, ostalo[1:])) and not {"!", "-not", "-o", "-or", ","} & set(ostalo)
        for a in zacetki if brise else []:
            r = razlog_mape(a, True, ime_pove)
            if r:
                return r
        return None
    if program == "gio" and ostalo[:1] in (["trash"], ["remove"]) or program in ("trash", "trash-put", "rm", "rmdir"):
        zast = [a for a in (ostalo[: ostalo.index("--")] if "--" in ostalo else ostalo) if a.startswith("-")]
        if "--no-preserve-root" in zast:
            return "rm --no-preserve-root ni dovoljen"
        rek = program == "rm" and any(re.match(r"-[A-Za-z]*[rR]|--r", a) for a in zast)
        cilji_b = [a for a in ostalo if a not in zast and a != "--"][1 if program == "gio" else 0:]
        if rek and not cilji_b:
            return "mapa za brisanje ni imenovana; napisi njeno celo pot"
        for a in cilji_b:
            r = razlog_mape(a, rek)
            if r:
                return r
    if program in ("chmod", "chown", "chgrp", "mv") and any((m / razresi(a)).resolve() in (Path("/"), dom) for a in poti for m in mape):
        return f"{program} nad korenom diska ali domaco mapo"
    return None


def razvrsti_ukaz(argv: list[str], mapa: Path, dom: Path, podatki: Path | None, dovoljene: list[Path] | None = None) -> tuple[str, str]:
    """('branje'|'potrditev'|'prepovedano', razlog) za ukaz kot seznam argumentov."""
    if not argv or not all(isinstance(a, str) for a in argv) or any("\x00" in a for a in argv):
        return "prepovedano", "ukaz mora biti neprazen seznam nizov"
    program = os.path.basename(argv[0])
    if je_vnos_zaslona(argv):
        return "prepovedano", RAZLOG_VNOSA
    unicenje = razlog_unicenja(argv, [mapa.resolve()], dom)
    if unicenje:
        return "prepovedano", unicenje
    if razlog_prepovedane_poti(mapa, dom, podatki):
        return "prepovedano", "delovna mapa je prepovedana"
    if any(NIZI_PREPOVEDANI.search(a) for a in argv):
        return "prepovedano", "argument omenja kljuce ali okolje procesa"
    # naloga 45: niz z lastnikovo mapo kljucev (absolutno, ~/ ali ime mape), tudi ce ni privzeta
    nizi_kljucev = nizi_mape_kljucev(dom, podatki)
    if any(n in a for a in argv for n in nizi_kljucev):
        return "prepovedano", "argument omenja mapo lastnikovih kljucev"
    izjeme = izjeme_branja(podatki, dovoljene or [])
    sistemska = skrita_v_domu(mapa, dom, izjeme)
    obstojece: list[Path] = []
    for a in argv[1:]:
        for k in _kandidati_poti(a):
            p = Path(k).expanduser()
            p = (p if p.is_absolute() else mapa / p).resolve()
            try:
                if p.exists():
                    obstojece.append(p)
            except OSError:  # predolgo ime ni pot
                pass
            r = razlog_prepovedane_poti(p, dom, podatki)
            if r:
                return "prepovedano", f"argument je {r}"
            # brisanje ali spreminjanje lastnistva celega diska ali domace mape tudi s potrditvijo ne
            if program in ("rm", "rmdir", "chmod", "chown", "chgrp", "mv") and p in (Path("/"), dom):
                return "prepovedano", f"{program} nad korenom diska ali domaco mapo"
            if str(p).startswith(SISTEMSKE_PREDPONE) or skrita_v_domu(p, dom, izjeme):
                sistemska = True
    # bralni samo program brez poti (/tmp/x/ls ni ls), brez sistemskih poti
    if "/" in argv[0] or program not in BRALNI_PROGRAMI or sistemska:
        return "potrditev", "ukaz lahko spremeni racunalnik"
    if program == "find" and any(a in FIND_NEBRALNE for a in argv[1:]):
        return "potrditev", "find z izvedbo ali brisanjem"
    # seznam poti iz datoteke obide preverjanje poti zgoraj; vsebino datoteke poleg tega izpise v napakah (tudi okrajsano --f)
    if (program in ("du", "wc") and any(a.startswith("--f") for a in argv[1:])) or (program == "find" and any(a.startswith("-files0") for a in argv[1:])):
        return "potrditev", f"{program} s seznamom poti iz datoteke"
    if program in ZASTAVICE_DISKOV and not varne_zastavice_diskov(program, argv[1:]):
        return "potrditev", f"{program} z zastavico, ki ni na seznamu bralnih"
    if program == "git":
        if len(argv) < 2 or argv[1] not in GIT_BRALNI:
            return "potrditev", "git ukaz, ki ni samo branje"
        if any(a.startswith("--") and a not in GIT_DOLGE_BRALNE and not a.startswith(GIT_DOLGE_BRALNE_PREDPONE) for a in argv[2:]):
            return "potrditev", "git zastavica, ki ni na seznamu bralnih"
        # svetovalec: git sam vklopi --no-index (rekurzivni izpis vsebine), ko delovna mapa ni repozitorij ali je pot zunaj njega
        koren = koren_repozitorija(mapa)
        if koren is None or any(not _znotraj(koren, p) for p in obstojece):
            return "potrditev", "git zunaj repozitorija (diff map bi izpisal vsebino)"
        # naloga 82: tudi »bralni« git zazene programe iz konfiguracije repozitorija (filtri, textconv, kavlji, podmoduli,
        # core.worktree zunaj repozitorija) - sedem obidov seznama preglasitev v treh krogih slepega pregleda, zato vedno potrditev
        return "potrditev", "git lahko zazene programe iz konfiguracije repozitorija"
    return "branje", "ukaz samo bere"


def razvrsti_branje(pot: Path, dom: Path, podatki: Path | None, dovoljene: list[Path] | None = None) -> tuple[str, str]:
    r = razlog_prepovedane_poti(pot, dom, podatki) or ("sistemska psevdo-datoteka" if str(pot).startswith(SISTEMSKE_PREDPONE) else None)
    if r:
        return "prepovedano", r
    if skrita_v_domu(pot, dom, izjeme_branja(podatki, dovoljene or [])):
        return "potrditev", "skrita datoteka v domaci mapi (nastavitve in poverilnice programov)"
    return "branje", "branje datoteke"


def koren_repozitorija(mapa: Path) -> Path | None:
    for d in [mapa, *mapa.parents]:
        if (d / ".git").exists():
            return d
    return None


def razvrsti_zapis(pot: Path, dom: Path, podatki: Path | None, dovoljene: list[Path]) -> tuple[str, str]:
    r = razlog_prepovedane_poti(pot, dom, podatki)
    if r:
        return "prepovedano", r
    for d in dovoljene:
        d = d.resolve()
        if _znotraj(d, pot):
            # slepi pregled 40 F6: .git/config, .gitattributes, hooki, .vscode ... izvedejo kodo ob kasnejsem bralnem ukazu
            if any(x.startswith(".") for x in pot.relative_to(d).parts):
                return "potrditev", "zapis v skrito datoteko ali mapo (.git, .gitattributes ...)"
            return "branje", "zapis v delovni mapi naloge"
    return "potrditev", "zapis zunaj delovne mape naloge"


def razvrsti_adb(argumenti: list[str], naprava: str | None) -> tuple[str, str]:
    if not argumenti or not all(isinstance(a, str) for a in argumenti):
        return "prepovedano", "ukaz mora biti neprazen seznam nizov"
    if adb_dovoljen(argumenti):
        return "branje", "bralni adb"
    if not naprava:
        return "prepovedano", "adb, ki spremeni napravo, samo z izrecno serijsko stevilko naprave"
    return "potrditev", "adb spremeni napravo"


def _ob_smrti_starsa(stars_pid: int) -> None:
    """Linux zaščita: ko starševski proces Line umre, jedro pošlje SIGTERM."""
    if sys.platform.startswith("linux"):
        try:
            libc = ctypes.CDLL("libc.so.6", use_errno=True)
            libc.prctl(1, signal.SIGTERM)  # PR_SET_PDEATHSIG
        except Exception:
            pass
        if os.getppid() != stars_pid:
            sys.exit(0)


def preberi_ali_ustvari_zeton(podana_pot: str | None = None) -> str:
    """Prebere žeton iz okolja, datoteke ali ustvari novega varnega 32-bajtnega."""
    if os.environ.get("LINA_KERNEL_TOKEN"):
        return os.environ["LINA_KERNEL_TOKEN"].strip()

    if podana_pot:
        pot = Path(podana_pot).expanduser().resolve()
        if pot.exists():
            return pot.read_text("utf-8").strip()

    privzeta_mapa = Path.home() / ".config" / "Lina" / "podatki"
    zeton_datoteka = privzeta_mapa / "lina-kernel.zeton"

    # neodvisni pregled 16. 12.: zeton se bere in pise brez sledenja simbolni povezavi (O_NOFOLLOW na samem odprtju, brez
    # okna med preverbo in branjem), datoteka je 0600 ze ob nastanku, zapis je pod zaklepom (hkraten zagon ne prepise
    # ze zapisanega), mapa podatkov je 0700
    obstojeci = _beri_zeton_brez_povezave(zeton_datoteka)
    if obstojeci:
        return obstojeci

    nov_zeton = secrets.token_hex(32)
    try:
        privzeta_mapa.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not os.path.islink(privzeta_mapa):  # chmod bi sledil povezavi na tujo mapo
            try:
                os.chmod(privzeta_mapa, 0o700)  # obstojeca mapa ima lahko sirse pravice
            except OSError:
                pass
        zaklep_fd = os.open(privzeta_mapa / "lina-kernel.zeton.zaklep", os.O_RDWR | os.O_CREAT | _BREZ_POVEZAVE, 0o600)
        with os.fdopen(zaklep_fd, "r+b") as zaklep:
            if fcntl is not None:
                fcntl.flock(zaklep.fileno(), fcntl.LOCK_EX)
            obstojeci = _beri_zeton_brez_povezave(zeton_datoteka)  # drug zagon ga je morda zapisal, medtem ko smo cakali
            if obstojeci:
                return obstojeci
            fd = os.open(zeton_datoteka, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | _BREZ_POVEZAVE, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                os.fchmod(f.fileno(), 0o600)  # tudi obstojeca prekratka datoteka s sirsimi pravicami
                f.write(nov_zeton)
    except Exception as e:
        sys.stderr.write(f"Lina-Kernel: zetona ni bilo mogoce shraniti ({type(e).__name__}); velja samo za ta zagon\n")
    return nov_zeton


# brez sledenja povezavi; O_NONBLOCK: podtaknjen FIFO na mestu zetona ne obesi odprtja (za navadno datoteko brez ucinka)
_BREZ_POVEZAVE = getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)


def _beri_zeton_brez_povezave(pot: Path) -> str | None:
    """Zeton iz navadne datoteke (povezava, mapa ali prekratka vsebina = None); pravice zozi na 0600 (stara razlicica: 0644)."""
    try:
        fd = os.open(pot, os.O_RDONLY | _BREZ_POVEZAVE)
    except OSError:
        return None
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return None
        vsebina = os.read(fd, 4096).decode("utf-8", "replace").strip()
        if len(vsebina) < 16:
            return None
        try:
            os.fchmod(fd, 0o600)
        except OSError:
            pass
        return vsebina
    finally:
        os.close(fd)


PODATKI_ZASLONA: Path | None = None  # mapa podatkov Line (--podatki): tam Lina zapise okolje svojega zaslona (F1)


def _beri_mojo_datoteko(pot: Path) -> str | None:
    """Navadna datoteka last uporabnika, odprta brez sledenja povezavam (FIFO ne zatakne: O_NONBLOCK); max 4 KB."""
    try:
        fd = os.open(pot, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid != os.getuid() or st.st_size >= 4096:
            return None
        return os.read(fd, 4096).decode("utf-8", "replace")
    except OSError:
        return None
    finally:
        os.close(fd)


def _moja_vticnica(pot: str) -> bool:
    try:
        st = os.lstat(pot)  # lstat: povezava na tujo vticnico ni vticnica
    except OSError:
        return False
    return stat.S_ISSOCK(st.st_mode) and st.st_uid == os.getuid()


VODILO_GUID = r"(,guid=[0-9a-f]{32})?"  # Linino vodilo: vticnica <podatki>/linin-zaslon-run/bus (dbus-daemon --address), ne /tmp
A11Y_OKOLJE = {"GTK_A11Y": "atspi", "QT_ACCESSIBILITY": "1", "QT_LINUX_ACCESSIBILITY_ALWAYS_ON": "1", "GNOME_ACCESSIBILITY": "1", "NO_AT_BRIDGE": "0"}


def _moja_mapa(pot: Path) -> bool:
    try:
        st = pot.lstat()
    except OSError:
        return False
    return stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and (st.st_mode & 0o077) == 0


def _zagon_procesa(pid: int) -> str | None:
    """Cas zagona procesa (polje 22 v /proc/<pid>/stat; ime v oklepajih ima lahko presledke)."""
    try:
        stat_vrstica = Path(f"/proc/{pid}/stat").read_text()
    except OSError:
        return None
    polja = stat_vrstica[stat_vrstica.rfind(")") + 2:].split(" ")
    return polja[19] if len(polja) > 19 else None


def okolje_zaslona(podatki: Path | None = None) -> dict[str, str]:
    """F1 (16. 12. 2026): ce Lina vodi svoj zaslon (linin-zaslon.okolje), otroski ukazi dobijo njegov DISPLAY in piskotek, ob
    veljavnem lastnem vodilu seje se doda se vodilo (DBUS_SESSION_BUS_ADDRESS) in lasten XDG_RUNTIME_DIR (nikoli uporabnikov
    /run/user) z omogoceno dostopnostjo. Zaupa se samo datotekam v mapi podatkov (navadne, last uporabnika, brez povezav);
    stevilka mora biti v obmocju Line (:47-:99), X vticnica uporabnikova, pid Line v zapisu mora zivet z istim casom zagona
    (po sesutju Line se pid lahko ponovno dodeli drugemu procesu). Mapa vodila ni iz zapisa:
    je vedno <podatki>/linin-zaslon-run; naslov vodila mora biti natanko unix:path=<mapa vodila>/bus z uporabnikovo vticnico (lstat).
    Ni veljavnega zapisa = uporabnikovo okolje kot prej."""
    podatki = podatki or PODATKI_ZASLONA
    if podatki is None:
        return {}
    piskotek = podatki / "linin-zaslon.auth"
    vsebina = _beri_mojo_datoteko(podatki / "linin-zaslon.okolje")
    if vsebina is None or _beri_mojo_datoteko(piskotek) is None:
        return {}
    try:
        zapis = json.loads(vsebina)
        zaslon, pid, vodilo, zagon = zapis.get("DISPLAY"), zapis.get("pid"), zapis.get("dbus"), zapis.get("zagon")
    except (ValueError, AttributeError):
        return {}
    m = re.fullmatch(r":(4[7-9]|[5-9][0-9])", zaslon) if isinstance(zaslon, str) else None
    if not m or not _moja_vticnica(f"/tmp/.X11-unix/X{m.group(1)}"):
        return {}
    if not isinstance(pid, int) or isinstance(pid, bool) or pid < 2 or not isinstance(zagon, str) or not zagon or _zagon_procesa(pid) != zagon:
        return {}
    okolje = {"DISPLAY": zaslon, "XAUTHORITY": str(piskotek)}
    run = podatki / "linin-zaslon-run"
    vticnica = str(run / "bus")
    v = re.fullmatch("unix:path=" + re.escape(vticnica) + VODILO_GUID, vodilo) if isinstance(vodilo, str) else None
    if v and _moja_mapa(run) and _moja_vticnica(vticnica):
        okolje.update(DBUS_SESSION_BUS_ADDRESS=vodilo, XDG_RUNTIME_DIR=str(run), XDG_SESSION_TYPE="x11", **A11Y_OKOLJE)
    return okolje


def okolje_otroka() -> dict[str, str]:
    """Naloga 40: otroski ukazi dobijo samo PATH, HOME in jezik (ne zetona, ne okolja iz zahteve: LD_PRELOAD, PATH, GIT_*).
    F1: ce Lina vodi svoj zaslon, se doda se njegov DISPLAY in XAUTHORITY (okolje_zaslona)."""
    return {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": os.environ.get("HOME", ""), "LANG": "C.UTF-8", **okolje_zaslona()}


NAJVEC_IZHODA = 1_000_000  # bajtov stdout/stderr, ki jih streznik vrne (slepi pregled 40 F15)
_tekoci: dict[int, Any] = {}  # tekoci ukazi po pid skupine (ustavitev Kernela jih ustavi, F2)


def _beri_omejeno(f: Any) -> str:
    f.seek(0)
    return f.read(NAJVEC_IZHODA).decode("utf-8", "replace")


def izvedi_v_skupini(argv: list[str], cwd: str, rok_s: int) -> tuple[int, str, str, bool]:
    """Ukaz v lastni skupini procesov (rok in ustavitev Kernela ustavita tudi potomce); izhod v zacasno datoteko z mejo."""
    import tempfile

    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        p = subprocess.Popen(argv, cwd=cwd, stdout=out, stderr=err, stdin=subprocess.DEVNULL, env=okolje_otroka(), start_new_session=True)
        _tekoci[p.pid] = p
        potekel = False
        try:
            p.wait(timeout=rok_s)
        except subprocess.TimeoutExpired:
            potekel = True
            _ustavi_skupino(p.pid)
            p.wait()
        finally:
            _tekoci.pop(p.pid, None)
            # potomci, ki jih je ukaz pustil v ozadju (sh -c 'x &'), ne prezivijo ukaza (brez osirotelih procesov)
            _ustavi_skupino(p.pid)
        return p.returncode, _beri_omejeno(out), _beri_omejeno(err), potekel


def _ustavi_skupino(pid: int) -> None:
    try:
        if hasattr(os, "killpg"):
            os.killpg(pid, signal.SIGKILL)
        else:  # Windows (drugi krog N2): brez skupin procesov, ustavi vsaj ukaz
            p = _tekoci.get(pid)
            if p is not None:
                p.kill()
    except (ProcessLookupError, PermissionError, OSError):
        pass


def _ob_ustavitvi(*_: Any) -> None:
    """SIGTERM (Lina ustavi Kernel ali PR_SET_PDEATHSIG): najprej tekoci ukazi s potomci, nato konec."""
    for pid in list(_tekoci.keys()):
        _ustavi_skupino(pid)
    raise SystemExit(0)


class KernelHandler(BaseHTTPRequestHandler):
    strežnik_žeton: str = ""
    dovoli_izvajanje: bool = False
    adb_pot: str = ""  # absolutna pot, najdena enkrat ob zagonu (najdi_adb); prazno = adb ni namescen
    podatki: Path | None = None
    dovoljene_mape: list[Path] = []

    def _dom(self) -> Path:
        return Path(os.environ.get("HOME") or str(Path.home())).resolve()

    def _dovoljene(self, telo: dict[str, Any]) -> list[Path]:
        z = telo.get("dovoljene_mape")
        return list(self.dovoljene_mape) + [Path(m) for m in (z if isinstance(z, list) else []) if isinstance(m, str) and os.path.isabs(m)]

    def _zavrni(self, razlog: str, potrebna_potrditev: bool = False) -> None:
        self._poslji_json(HTTPStatus.FORBIDDEN, {"uspeh": False, "napaka": razlog, "potrebna_potrditev": potrebna_potrditev})

    def log_message(self, format: str, *args: Any) -> None:
        """Tihi način za standardne zahteve, napake izpiše na stderr."""
        if len(args) > 1 and str(args[1]) in ("401", "403", "500"):
            sys.stderr.write(f"[lina-kernel] {self.address_string()} - {format % args}\n")

    def _preveri_zeton(self) -> bool:
        """Preveri avtentikacijski žeton s časovno odporno primerjavo."""
        avtorizacija = self.headers.get("Authorization", "")
        if avtorizacija.startswith("Bearer "):
            prejet_zeton = avtorizacija[7:].strip()
        else:
            prejet_zeton = self.headers.get("X-Lina-Kernel-Token", "").strip()

        if not prejet_zeton:
            return False
        # slepi pregled 40 F13: bajti (ne-ASCII glava sicer vrze TypeError -> 500)
        return hmac.compare_digest(prejet_zeton.encode("utf-8", "replace"), self.strežnik_žeton.encode("utf-8"))

    def _poslji_json(self, status: int, podatek: dict[str, Any]) -> None:
        telo = json.dumps(podatek, ensure_ascii=False, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(telo)))
        self.end_headers()
        self.wfile.write(telo)

    def _preberi_json_telo(self) -> dict[str, Any] | None:
        try:
            dolzina_str = self.headers.get("Content-Length", "0")
            dolzina = int(dolzina_str)
            if dolzina <= 0 or dolzina > NAJVEC_VELIKOST_TELESA:
                self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Neveljavna velikost telesa"})
                return None
            surovo = self.rfile.read(dolzina)
            return json.loads(surovo.decode("utf-8"))
        except Exception as e:
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": f"Neveljaven JSON: {e}"})
            return None

    def do_GET(self) -> None:
        if not self._preveri_zeton():
            self._poslji_json(HTTPStatus.UNAUTHORIZED, {"uspeh": False, "napaka": "Neveljaven ali manjkajoč žeton"})
            return

        pot, _, poizvedba = self.path.partition("?")
        if pot in ("/api/stanje", "/api/status", "/"):
            # naloga 40: preverba pripravljenosti ne klice adb; seznam naprav samo na izrecno ?adb=1
            self._obdelaj_stanje(poizvedba == "adb=1")
        else:
            self._poslji_json(HTTPStatus.NOT_FOUND, {"uspeh": False, "napaka": "Neznana pot"})

    def do_POST(self) -> None:
        if not self._preveri_zeton():
            self._poslji_json(HTTPStatus.UNAUTHORIZED, {"uspeh": False, "napaka": "Neveljaven ali manjkajoč žeton"})
            return

        poti = {
            "/api/terminal": self._obdelaj_terminal,
            "/api/izvedi": self._obdelaj_terminal,
            "/api/datoteke/drevo": self._obdelaj_drevo,
            "/api/datoteke/preberi": self._obdelaj_preberi,
            "/api/datoteke/zapisi": self._obdelaj_zapisi,
            "/api/adb": self._obdelaj_adb,
        }

        obdelovalec = poti.get(self.path)
        # naloga 38: brez vklopa samo /api/stanje (GET) in bralni adb; tudi branje datotek ni omejeno na dovoljene mape, zato za vklopom
        if obdelovalec and not self.dovoli_izvajanje and self.path != "/api/adb":
            self._poslji_json(HTTPStatus.FORBIDDEN, {"uspeh": False, "napaka": "Izvajanje ukazov in pisanje je izklopljeno (zagon brez --dovoli-izvajanje)."})
            return
        if obdelovalec:
            obdelovalec()
        else:
            self._poslji_json(HTTPStatus.NOT_FOUND, {"uspeh": False, "napaka": f"Neznana pot: {self.path}"})

    def _obdelaj_stanje(self, z_adb: bool = False) -> None:
        """Vrne stanje strežnika, sistemske podatke in povezane ADB naprave."""
        adb_obstaja = bool(self.adb_pot)
        naprave: list[dict[str, str]] = []
        if adb_obstaja and z_adb:
            try:
                res = subprocess.run([self.adb_pot, "devices", "-l"], capture_output=True, text=True, timeout=3,
                                     env=okolje_otroka(), stdin=subprocess.DEVNULL)
                if res.returncode == 0:
                    for vrstica in res.stdout.strip().splitlines()[1:]:
                        if vrstica.strip() and not vrstica.startswith("*"):
                            deli = vrstica.split()
                            naprave.append({"serijska": deli[0], "stanje": deli[1] if len(deli) > 1 else "neznano"})
            except Exception:
                pass

        self._poslji_json(
            HTTPStatus.OK,
            {
                "uspeh": True,
                "modul": "lina-kernel",
                "razlicica": RAZLICICA,
                "pid": os.getpid(),
                "ppid": os.getppid(),
                "cas": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "adb": {"namescen": adb_obstaja, "naprave": naprave},
            },
        )

    def _obdelaj_terminal(self) -> None:
        """Izvede ukaz v terminalu z zajemom stdout, stderr in izhodne kode."""
        telo = self._preberi_json_telo()
        if telo is None:
            return

        ukaz = telo.get("ukaz")
        # naloga 40: samo seznam argumentov (brez lupine: niz »rm  -rf /« ali »a; b« ni vec ukaz)
        if not isinstance(ukaz, list) or not ukaz or len(ukaz) > 256 or not all(isinstance(a, str) and len(a) <= 8000 for a in ukaz):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Ukaz mora biti seznam argumentov (argv), ne niz lupine."})
            return
        if telo.get("okolje"):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Okolje ukaza ni nastavljivo."})
            return

        mapa = telo.get("mapa")
        if mapa is not None and (not isinstance(mapa, str) or not os.path.isabs(mapa)):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Delovna mapa mora biti absolutna pot."})
            return
        delovni_imenik = Path(mapa).resolve() if mapa else self._dom()
        if not delovni_imenik.is_dir():
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": f"Delovni imenik ne obstaja: {delovni_imenik}"})
            return

        razred, razlog = razvrsti_ukaz(ukaz, delovni_imenik, self._dom(), self.podatki, self._dovoljene(telo))
        if razred == "prepovedano":
            self._zavrni(f"Ukaz je prepovedan: {razlog}.")
            return
        if razred == "potrditev" and telo.get("potrjeno") is not True:
            self._zavrni(f"Ukaz potrebuje lastnikovo potrditev: {razlog}.", True)
            return
        argv = ukaz

        try:
            rok_s = max(1, min(int(telo.get("rok_s", ROK_UKAZA_S)), 600))
        except (TypeError, ValueError):
            rok_s = ROK_UKAZA_S

        zacetek = time.time()
        try:
            koda, stdout, stderr, potekel = izvedi_v_skupini(argv, str(delovni_imenik), rok_s)
            delno = razred == "branje" and argv[0] in DELEN_USPEH and koda in (1, 2) and not potekel and stdout.strip() != ""
            if delno:
                stdout = f"Delen uspeh (koda {koda}): izpis je uporaben, nekaj ni bilo dostopno; to navedi.\n{stdout}"
            self._poslji_json(
                HTTPStatus.OK,
                {
                    "uspeh": (koda == 0 or delno) and not potekel,
                    "koda": -1 if potekel else koda,
                    "stdout": stdout,
                    "stderr": f"Ukaz je presegel časovno mejo {rok_s} s." if potekel else stderr,
                    "trajanje_ms": int((time.time() - zacetek) * 1000),
                    "potekel": potekel,
                },
            )
        except Exception as e:
            self._poslji_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"uspeh": False, "napaka": f"Napaka pri izvedbi: {e}"})

    def _obdelaj_drevo(self) -> None:
        """Vrne drevesno strukturo projektne mape v formatu JSON."""
        telo = self._preberi_json_telo()
        if telo is None:
            return

        mapa_str = telo.get("mapa")
        if not mapa_str:
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Manjka parameter 'mapa'"})
            return

        koren = Path(mapa_str).expanduser().resolve()
        if not koren.exists() or not koren.is_dir():
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": f"Mapa ne obstaja: {koren}"})
            return
        dom = self._dom()
        if razlog_prepovedane_poti(koren, dom, self.podatki):
            self._zavrni("Mapa je prepovedana.")
            return

        # Grok D #8: neveljaven tip ni sled izjeme, globina je omejena (1-8), da drevo ne preisce celega diska
        try:
            najvec_ravni = min(max(int(telo.get("najvec_ravni", 3)), 1), 8)
        except (TypeError, ValueError, OverflowError):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Neveljaven parameter 'najvec_ravni'"})
            return
        skrij_git = bool(telo.get("skrij_git", True))

        def _zgradi_drevo(trenutna: Path, nivo: int) -> dict[str, Any]:
            rezultat: dict[str, Any] = {
                "ime": trenutna.name,
                "pot": str(trenutna),
                "vrsta": "mapa",
                "otroci": [],
            }
            if nivo >= najvec_ravni:
                return rezultat

            try:
                vnosi = sorted(trenutna.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
                for vnos in vnosi:
                    if skrij_git and vnos.name in (".git", "node_modules", ".gradle"):
                        continue
                    if razlog_prepovedane_poti(vnos.resolve(), dom, self.podatki):
                        continue
                    if vnos.is_dir():
                        rezultat["otroci"].append(_zgradi_drevo(vnos, nivo + 1))
                    else:
                        rezultat["otroci"].append({
                            "ime": vnos.name,
                            "pot": str(vnos),
                            "vrsta": "datoteka",
                            "velikost": vnos.stat().st_size if vnos.exists() else 0,
                        })
            except Exception:
                pass
            return rezultat

        drevo = _zgradi_drevo(koren, 0)
        self._poslji_json(HTTPStatus.OK, {"uspeh": True, "koren": drevo})

    def _obdelaj_preberi(self) -> None:
        """Prebere vsebino datoteke."""
        telo = self._preberi_json_telo()
        if telo is None:
            return

        pot_str = telo.get("pot")
        if not pot_str:
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Manjka parameter 'pot'"})
            return

        if not isinstance(pot_str, str) or not os.path.isabs(pot_str):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Pot mora biti absolutna."})
            return
        datoteka = Path(pot_str).resolve()
        # naloga 40: preverba pred obstojem (odgovor ne izda, ali datoteka s kljucem obstaja)
        razred, razlog = razvrsti_branje(datoteka, self._dom(), self.podatki, self._dovoljene(telo))
        if razred == "prepovedano":
            self._zavrni(f"Branje ni dovoljeno: {razlog}.")
            return
        if razred == "potrditev" and telo.get("potrjeno") is not True:
            self._zavrni(f"Branje potrebuje lastnikovo potrditev: {razlog}.", True)
            return
        if not datoteka.exists() or not datoteka.is_file():
            self._poslji_json(HTTPStatus.NOT_FOUND, {"uspeh": False, "napaka": f"Datoteka ne obstaja: {datoteka}"})
            return

        try:
            najvec_bajtov = max(1, min(int(telo.get("najvec_bajtov", 1_000_000)), NAJVEC_VELIKOST_TELESA))
        except (TypeError, ValueError):
            najvec_bajtov = 1_000_000
        try:
            velikost = datoteka.stat().st_size
            if velikost > najvec_bajtov:
                self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": f"Datoteka presega mejo {najvec_bajtov} bajtov"})
                return

            vsebina = datoteka.read_text(encoding="utf-8", errors="replace")
            self._poslji_json(HTTPStatus.OK, {"uspeh": True, "pot": str(datoteka), "velikost": velikost, "vsebina": vsebina})
        except Exception as e:
            self._poslji_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"uspeh": False, "napaka": f"Napaka pri branju: {e}"})

    def _obdelaj_zapisi(self) -> None:
        """Atomarno zapiše vsebino v datoteko."""
        telo = self._preberi_json_telo()
        if telo is None:
            return

        pot_str = telo.get("pot")
        vsebina = telo.get("vsebina")
        if not pot_str or vsebina is None or not isinstance(vsebina, str):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Manjka parameter 'pot' ali 'vsebina'"})
            return

        if not isinstance(pot_str, str) or not os.path.isabs(pot_str):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Pot mora biti absolutna."})
            return
        datoteka = Path(pot_str).resolve()
        razred, razlog = razvrsti_zapis(datoteka, self._dom(), self.podatki, self._dovoljene(telo))
        if razred == "prepovedano":
            self._zavrni(f"Pisanje ni dovoljeno: {razlog}.")
            return
        if razred == "potrditev" and telo.get("potrjeno") is not True:
            self._zavrni(f"Pisanje potrebuje lastnikovo potrditev: {razlog}.", True)
            return
        ustvari_mape = bool(telo.get("ustvari_mape", True))
        try:
            if ustvari_mape:
                datoteka.parent.mkdir(parents=True, exist_ok=True)

            # naloga 87 (R2-14): nakljucno ime + O_CREAT|O_EXCL|O_NOFOLLOW - podtaknjena povezava <datoteka>.tmp.<pid> ne preusmeri zapisa
            zacasna = datoteka.with_name(f".lina-{secrets.token_hex(8)}.tmp")  # kratko ime: dolgo ime cilja ne preseze meje (ENAMETOOLONG)
            fd = os.open(zacasna, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o666)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    f.write(vsebina)
                os.replace(zacasna, datoteka)
            except BaseException:
                try:
                    os.unlink(zacasna)
                except OSError:
                    pass
                raise
            self._poslji_json(HTTPStatus.OK, {"uspeh": True, "pot": str(datoteka), "velikost": len(vsebina.encode("utf-8"))})
        except Exception as e:
            self._poslji_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"uspeh": False, "napaka": f"Napaka pri zapisu: {e}"})

    def _obdelaj_adb(self) -> None:
        """Izvede ukaz preko ADB na ciljni mobilni napravi."""
        telo = self._preberi_json_telo()
        if telo is None:
            return

        ukaz = telo.get("ukaz")
        if not ukaz or not isinstance(ukaz, (str, list)):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Manjka parameter 'ukaz'"})
            return

        naprava = telo.get("naprava")
        if naprava is not None and (not isinstance(naprava, str) or not re.fullmatch(r"[A-Za-z0-9._:-]{1,100}", naprava)):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Neveljavna serijska stevilka naprave."})
            return
        if not self.adb_pot:
            self._poslji_json(HTTPStatus.SERVICE_UNAVAILABLE, {"uspeh": False, "napaka": "ADB ni namescen."})
            return
        adb_cmd = [self.adb_pot]
        if naprava:
            adb_cmd.extend(["-s", naprava])

        argumenti = [str(x) for x in ukaz] if isinstance(ukaz, list) else ukaz.split()
        razred, razlog = razvrsti_adb(argumenti, naprava)
        # naloga 38: brez --dovoli-izvajanje samo bralni adb; naloga 40: z vklopom tudi ostalo, a samo z lastnikovim »da« in imenovano napravo
        if razred == "potrditev" and not self.dovoli_izvajanje:
            razred, razlog = "prepovedano", "Dovoljeni so samo bralni ADB ukazi (devices, getprop, dumpsys, pm list)"
        if razred == "prepovedano":
            self._zavrni(f"ADB ukaz zavrnjen: {razlog}.")
            return
        if razred == "potrditev" and telo.get("potrjeno") is not True:
            self._zavrni(f"ADB ukaz potrebuje lastnikovo potrditev: {razlog}.", True)
            return
        adb_cmd.extend(argumenti)

        zacetek = time.time()
        try:
            postopek = subprocess.run(adb_cmd, capture_output=True, text=True, timeout=60, env=okolje_otroka(), stdin=subprocess.DEVNULL)
            trajanje_ms = int((time.time() - zacetek) * 1000)
            self._poslji_json(
                HTTPStatus.OK,
                {
                    "uspeh": postopek.returncode == 0,
                    "koda": postopek.returncode,
                    "stdout": postopek.stdout,
                    "stderr": postopek.stderr,
                    "trajanje_ms": trajanje_ms,
                },
            )
        except Exception as e:
            self._poslji_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"uspeh": False, "napaka": f"Napaka pri ADB: {e}"})


def najdi_adb() -> str:
    """Suricode 16. 12.: adb se zazene po absolutni poti, najdeni enkrat ob zagonu (ne po imenu ob vsakem klicu)."""
    pot = shutil.which("adb")
    # abspath, ne realpath: povezava ostane (ovojnica SDK se lahko zanasa na ime ali mapo argv[0])
    return os.path.abspath(pot) if pot and os.path.isabs(pot) else ""


def zazeni_streznik(gostitelj: str = PRIVZETI_HOST, vrata: int = PRIVZETA_VRATA, zeton: str | None = None, dovoli_izvajanje: bool = False,
                    podatki: str | None = None, dovoljene_mape: list[str] | None = None) -> None:
    # naloga 40: samo 127.0.0.1 (»localhost« lahko razresi tudi drugam)
    if gostitelj != "127.0.0.1":
        raise SystemExit("Lina-Kernel posluša samo na 127.0.0.1.")
    veljaven_zeton = zeton or preberi_ali_ustvari_zeton()
    if len(veljaven_zeton) < 16:
        raise SystemExit("Žeton je prekratek (najmanj 16 znakov).")
    # naloga 40: zeton ostane samo v tem procesu; otroski ukazi ga ne podedujejo
    os.environ.pop("LINA_KERNEL_TOKEN", None)
    KernelHandler.strežnik_žeton = veljaven_zeton
    KernelHandler.dovoli_izvajanje = dovoli_izvajanje
    KernelHandler.podatki = Path(podatki).resolve() if podatki else None
    global PODATKI_ZASLONA
    PODATKI_ZASLONA = KernelHandler.podatki
    KernelHandler.dovoljene_mape = [Path(m).resolve() for m in (dovoljene_mape or []) if os.path.isabs(m)]
    KernelHandler.adb_pot = najdi_adb()

    stars = os.getppid()
    signal.signal(signal.SIGTERM, _ob_ustavitvi)
    _ob_smrti_starsa(stars)

    streznik = ThreadingHTTPServer((gostitelj, vrata), KernelHandler)
    sys.stdout.write(f"Lina-Kernel v{RAZLICICA} posluša na http://{gostitelj}:{vrata}\n")
    # ASCII oznaka za Lino (drugi krog N6: neodvisna od kodiranja stdout); sele po njej Lina poslje zeton
    sys.stdout.write(f"LINA-KERNEL-PRIPRAVLJEN {vrata}\n")
    # naloga 38: zeton se ne izpise (stdout gre v dnevnik systemd)
    sys.stdout.flush()

    try:
        streznik.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        streznik.server_close()


def samotestiranje() -> int:
    """Preveri osnovno delovanje funkcij modula lina-kernel."""
    zeton = preberi_ali_ustvari_zeton()
    # brez assert: python -O bi preverbe izpustil (Suricode)
    for ok, sporocilo in ((len(zeton) >= 16, "Žeton je prekratek"),
                          (hmac.compare_digest(zeton, zeton), "HMAC primerjava mora uspeti"),
                          (not hmac.compare_digest(zeton, "napacen"), "HMAC primerjava mora zavrniti napačnega")):
        if not ok:
            print(f"Lina-Kernel v{RAZLICICA}: samotestiranje ni uspelo: {sporocilo}", file=sys.stderr)
            return 1
    print(f"Lina-Kernel v{RAZLICICA}: samotestiranje uspešno.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Lina-Kernel varni lokalni API strežnik")
    parser.add_argument("--gostitelj", "--host", default=PRIVZETI_HOST, help=f"IP vmesnik (privzeto {PRIVZETI_HOST})")
    parser.add_argument("--vrata", "--port", type=int, default=PRIVZETA_VRATA, help=f"Vrata (privzeto {PRIVZETA_VRATA})")
    parser.add_argument("--zeton", "--token", default=None, help="Avtentikacijski žeton (če ni podan, se prebere ali ustvari)")
    parser.add_argument("--preveri", action="store_true", help="Izvedi hitro samotestiranje in končaj")
    parser.add_argument("--dovoli-izvajanje", action="store_true", help="Vklopi ukaze lupine in pisanje datotek (privzeto izklopljeno)")
    parser.add_argument("--podatki", default=None, help="Mapa podatkov Line (prepovedana, razen podmape delo/)")
    parser.add_argument("--dovoljena-mapa", action="append", default=[], help="Mapa, kjer je pisanje brez potrditve (lahko vec)")
    parser.add_argument("--razvrsti", default=None, help="JSON {vrsta: ukaz|zapis|adb|preberi, ...}: izpise razred in koncaj")
    args = parser.parse_args()

    if args.preveri:
        return samotestiranje()

    if args.razvrsti is not None:
        print(json.dumps(razvrsti_cli(args.razvrsti, args.podatki, args.dovoljena_mapa), ensure_ascii=False))
        return 0

    zazeni_streznik(gostitelj=args.gostitelj, vrata=args.vrata, zeton=args.zeton or os.environ.get("LINA_KERNEL_TOKEN"), dovoli_izvajanje=args.dovoli_izvajanje,
                    podatki=args.podatki, dovoljene_mape=args.dovoljena_mapa)
    return 0


def razvrsti_cli(vhod: str, podatki: str | None, dovoljene: list[str]) -> dict[str, str]:
    """Isto pravilo kot streznik, brez zagona (Lina vprasa lastnika, preden Kernel sploh tece)."""
    try:
        z = json.loads(vhod)
        dom = Path(os.environ.get("HOME") or str(Path.home())).resolve()
        pod = Path(podatki).resolve() if podatki else None
        vrsta = z.get("vrsta")
        if vrsta == "ukaz":
            mapa = z.get("mapa")
            if mapa is not None and (not isinstance(mapa, str) or not os.path.isabs(mapa)):
                return {"razred": "prepovedano", "razlog": "delovna mapa mora biti absolutna pot"}
            razred, razlog = razvrsti_ukaz(z.get("ukaz") if isinstance(z.get("ukaz"), list) else [], Path(mapa).resolve() if mapa else dom, dom, pod,
                                           [Path(m) for m in dovoljene if os.path.isabs(m)])
        elif vrsta in ("zapis", "preberi"):
            p = z.get("pot")
            if not isinstance(p, str) or not os.path.isabs(p):
                return {"razred": "prepovedano", "razlog": "pot mora biti absolutna"}
            pot = Path(p).resolve()
            if vrsta == "zapis":
                razred, razlog = razvrsti_zapis(pot, dom, pod, [Path(m) for m in dovoljene if os.path.isabs(m)])
            else:
                razred, razlog = razvrsti_branje(pot, dom, pod, [Path(m) for m in dovoljene if os.path.isabs(m)])
        elif vrsta == "adb":
            u = z.get("ukaz")
            razred, razlog = razvrsti_adb([str(x) for x in u] if isinstance(u, list) else [], z.get("naprava") if isinstance(z.get("naprava"), str) else None)
        else:
            return {"razred": "prepovedano", "razlog": "neznana vrsta"}
        return {"razred": razred, "razlog": razlog}
    except Exception as e:  # pokvarjen vhod = prepovedano (fail-closed)
        return {"razred": "prepovedano", "razlog": f"neveljaven vhod: {type(e).__name__}"}


if __name__ == "__main__":
    sys.exit(main())
