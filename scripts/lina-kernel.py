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
import functools
import glob
import itertools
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
import unicodedata
from collections.abc import Callable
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
                        "blkdiscard", "dcfldd", "dc3dd", "ddrescue", "nwipe", "scrub", "sg_format", "lvremove", "lvreduce", "lvresize", "vgremove", "pvremove", "pvcreate"}
# programi, ki disk unicijo samo z dolocenim podukazom ali zastavico (predpona)
UNICENJE_S_PODUKAZOM = {"nvme": ("format", "sanitize", "write-zeroes", "dsm"), "cryptsetup": ("luksFormat", "erase", "luksErase", "luksKillSlot"),
                        "hdparm": ("--security-erase", "--trim-sector", "--write-sector"), "lvm": ("lvremove", "lvreduce", "lvresize", "vgremove", "pvremove", "pvcreate"),
                        "mdadm": ("--zero-superblock", "--create", "-C"), "zpool": ("destroy", "create", "labelclear"), "zfs": ("destroy",)}
NAPRAVA_DISK = re.compile(r"/dev/(?:sd|hd|vd|xvd|nvme|mmcblk|(?:md|loop|sg)[\d*?\[]|dm-|mapper/|disk/|block/|mtd|nbd|zd|root\b|bcache|pmem|d?rbd|ublkb)|/org/freedesktop/UDisks2/(?:block_devices|drives|mdraid)/")
OVOJI = {"sudo", "doas", "pkexec", "env", "nohup", "time", "exec", "command", "builtin", "nice", "ionice", "chrt", "taskset", "setsid", "timeout", "stdbuf", "busybox",
         "toybox", "xargs", "watch", "systemd-run", "systemd-inhibit", "unshare", "dbus-run-session", "xvfb-run", "coproc", "chroot", "flock", "nsenter", "parallel",
         "runuser", "setpriv", "fakeroot", "strace", "ltrace", "unbuffer", "eatmydata", "firejail"}
OVOJI_S_CILJEM = {"chroot", "flock", "ssh"}  # prvi argument ni program (mapa, zaklep, racunalnik)
LUPINE = {"sh", "bash", "dash", "zsh", "ksh", "ash", "fish", "rbash", "csh", "tcsh"}
UKAZ_LUPINE = re.compile(r"-[A-Za-z]*c|--command")
BESEDE_LUPINE = {"{", "}", "!", "if", "then", "elif", "else", "while", "until", "do", "done", "fi"}
OPOMBA = re.compile(r"""\$?'(?:(?<=\$')(?:\\.|[^'\\])*|[^']*)'|"(?:\\.|[^"\\])*"|\\.|(?:^|(?<=[\s;|&()]))\#[^\n]*""", re.S)  # narekovaji in ubezni znaki imajo prednost
NIZI_LUPINE = re.compile(r"""\\.|\$?'(?:(?<=\$')(?:\\.|[^'\\])*|[^']*)'|"(?:\\.|[^"\\])*\"""", re.S)
DODELITEV = re.compile(r"([A-Za-z_]\w*)(?:\[[^\]=]*\])?(\+?)=")  # tudi A[0]=x in D+=x
IZBIRA = re.compile(r"(case)\s+\S+\s+in\s|esac\b")
ODPIRA, ZAPIRA = {"for", "while", "until", "select", "if", "case", "{"}, {"done", "}", "fi", "esac"}
IMENUJEJO = {"for", "select", "case", "export", "local", "declare", "readonly", "typeset"}  # samo poimenujejo vrednost, ki jo uporabi drug ukaz
TOLMACI = re.compile(r"(?:python|perl|ruby|node|php|lua|tclsh|expect)[\d.]*$")
NIZ_V_KODI = re.compile(r"""(['"`])((?:\\.|(?!\1).)*)\1""", re.S)
_ZAVITI = r"\{((?:[^{}]|\{[^{}]*\})*)\}"
NIZ_V_OKLEPAJIH = re.compile(rf"(?:(?<![\w$@&])q[qxw]?\s*|%[qQxwW]?)(?:{_ZAVITI}|\(((?:[^()]|\([^()]*\))*)\)|\[([^\[\]]*)\]|<([^<>]*)>|([!|/#~,])(.*?)\5)"
                             rf"|\b(?:spawn|exec|system|eval)\b[^{{}}\n;]{{0,80}}?{_ZAVITI}", re.S)  # perl q{} qx(), ruby %x{} %w[], tcl exec sh -c {}
POT_V_BESEDI = re.compile(r"""(?:\$\{[^}]*\}|[^\s'"(),;|&<>])+""")  # vsaka pot v besedi posebej: w /dev/$D
# Dockerfile v vlozenem besedilu: (prva vrstica, narekovaj, konec, telo); nobeno navodilo v njem se ne izvede tu
DOCKERFILE = re.compile(r"""(?ms)^([^\n]*<<-?[ \t]*(['"]?)(\w+)\2[^\n]*\n)((?:[ \t]*(?:#[^\n]*|ARG[^\n]*)?\n)*[ \t]*FROM .*?)(?=^[ \t]*\3$)""")
NAVODILO = re.compile(r"(?m)^[ \t]*[A-Z]+\b(?:[^\\\n]|\\[\s\S])*$")
URNIK = re.compile(r"(?m)^[ \t]*(?:(?:[\d*/,-]+[ \t]+){5}|@(?:reboot|hourly|daily|midnight|weekly|monthly|yearly|annually)[ \t]+)+")  # crontab: ukaz je za njim
NEZNANA_NAPRAVA = re.compile(r"/dev/(?:\$\{?\w+\}?(?![\w/])|\$\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|`[^`]*`)+")  # /dev/$D, /dev/$(basename ...)
OKOLJE_V_KODI = re.compile(r"(?:\b(?:os\.)?(?:environ(?:\.get)?|getenv)|\$?\bENV)\s*[\[({]\s*['\"]?(\w+)['\"]?\s*[\])}]|\bprocess\.env\.(\w+)")
DODELITEV_V_KODI = re.compile(r"(?:^|[;\n{(]|^-\w+\s|\b(?:const|let|var|my|if|while)\s)\s*[$@]?(\w+)\s*=(?!=)([^;\n]*)|\bfor\s+(\w+)\s+in\s+([^:\n]*)")
_IZRAZ = r"((?:[^,()]|\((?:[^()]|\([^()]*\))*\))*)"
PISE_V_KODI = re.compile(rf"\bopen\(\s*{_IZRAZ},\s*(?:mode\s*=\s*)?['\"][rbt]*[wax+]|\bPath\({_IZRAZ}\)\.(?:write|open)|\b(?:File\.(?:bin)?write|writeFile\w*|createWriteStream|truncate\w*)\(\s*{_IZRAZ}|\bcopy\w*\({_IZRAZ},\s*{_IZRAZ}")
MAPA_DEV_V_KODI = re.compile(r"/dev/?(?:['\"`{%$#\s;&|)]|$)")
GOLA_POT_V_KODI = re.compile(r"(?:[<({\[]\s*|\bdelete\s+(?:-\w+\s+)*)([~/][\w~][^\s<>()\[\]{},;'\"]*|~)")  # perl <~/*>, qw(/usr), tcl file delete /usr
UBEZNI_ZNAK = re.compile(r"\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([0-7]{1,3})|(.))", re.S)
DOM_V_KODI = re.compile(r"(?:Path\.home\(\)|(?:environ(?:\.get)?|getenv)[\[(]['\"]HOME['\"][\])]|process\.env\.HOME|\bhomedir\b|\$?ENV[\[{]['\"]?HOME['\"]?[\]}]|Dir\.home)(?!\)*\s*(?:[/+]|\.joinpath))")
SPOJENA_POT = re.compile(r"\b(?:join|resolve|joinpath|Path)\((?:[^()]|\([^()]*\))*,(?:[^()]|\([^()]*\))*\)")  # os.path.join(Path.home(), 'x')
SESTAVLJENA_KODA = re.compile(r"(?<![\w.])(?:exec|eval)\s*\((?!\s*(?:['\"]|open\())|getattr\s*\([^)]*['\"]\s*\+|\b(?:system|popen|run|call|exec\w*|spawn\w*)\s*\(.*(?:b64decode|unhexlify|fromhex|\batob\b)")  # kode, ki nastane sele med izvajanjem, ni mogoce presoditi
BRISANJE_V_KODI = re.compile(r"rmtree|rm_rf|rm_r\b|remove_tree|rmSync|rmdirSync|fs\.rm\b|\brm\s+-\w*[rR]|[\"']rm[\"']\s*,\s*[\"']-\w*[rR]")
# isto dejanje pod drugim imenom: zavrnjeno skupaj z nizom, ki imenuje celo varovano mapo
PREMIK_V_KODI = re.compile(BRISANJE_V_KODI.pattern + r"|\bunlink|\brmdir|\bremove\w*\s*\(|\brm\s*\(|File\.delete|\bdelete-|\bdelete\s*\(|\bfile\s+delete|FileUtils|(?:\bos|Path\([^()]*\))\.replace\b|\brename|\bmove(?:Sync)?\s*\(|trash|truncate|\bchmod|\bchown")
UNICENJE_V_KODI = re.compile(r"\b(?:mkfs|wipefs|blkdiscard|sgdisk|shred)\b|\bdd\s+\S*(?:if|of)=")
SISTEMSKE_NADMAPE = {Path("/"), Path("/usr"), Path("/var"), Path("/home")}
# cela drevesa, ki jih upravlja sistem (razen /usr/local)
SISTEMSKA_DREVESA = tuple(f"{p}/" for p in ("/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/boot", "/proc", "/sys", "/dev", "/etc", "/snap", "/var/lib/dpkg", "/var/lib/apt"))
# vlozeno besedilo (heredoc) je podatek samo v teh oblikah vrstice (cat, tee, sporocilo git commit in gh); vse drugo se presodi kot ukaz
# preprosto besedilo ukaza: vsak narekovaj in zamenjava ($x, $(ukaz), `ukaz`) se zapreta v isti vrstici
_ZAMENJAVA = r"""(?:\$(?:\w+|[?@*#$!-]|\{[^{}'"`$\\\n]*\}|\((?:[^'"`#$;&()<\\{}\n]|'[^'\n]*')*\)|\(\([^()'"`$\\\n]*\)\))|`[^'"`#$;&()<\\{}\n]*`)"""
_NIZ = rf"""\\[^\n]|{_ZAMENJAVA}|"(?:[^"`$\\\n]|\\[^\n]|{_ZAMENJAVA})*"|'[^'\n]*'"""
_PREPROSTO = rf"""(?:[^'"`#$;|&()<\\{{}}\n]|{_NIZ})*"""
_STAVKI = rf"(?:{_PREPROSTO}(?:&&|\|\||;))*"
_GIT_GH = r"(?:git(?: -C [\w./-]+)? commit|gh (?:pr|issue|release))"
_KONEC = r"""<<(?P<crta>-?)[ \t]*(?P<nav>['"]?)(?P<ime>[A-Za-z_]\w*)(?P=nav)"""
PREPROSTA_VRSTICA = re.compile(rf"""(?:[^'"`#$<\\\n]|<(?!<)|<<<|{_NIZ})*(?:(?<!\S)#.*)?""")
HEREDOC_VRSTICA = re.compile(rf"(?P<prej>{_STAVKI}[ \t]*(?:(?:do|then|else|sudo)[ \t]+)*(?:cat|tee|{_GIT_GH})(?![\w./-]){_PREPROSTO}){_KONEC}"
                             rf"(?P<potem>(?:[ \t]{_PREPROSTO}(?:\|[ \t]*(?:sudo[ \t]+)?tee(?![\w./-]){_PREPROSTO})?)?)")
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
VSAKDANJA_IMENA = ("event", "input", "type", "tool", "dev", "play", "record", "auto", "gui", "tail", "dotfiles", "robots", "account", "access", "key", "send", "macro",
                   "x11-utils", "vnc", "ctl", "put", "evening", "xterm", "wlroots", "dogs", "uint")
RAZLOG_VNOSA = "vnos v okna gre samo prek orodij za upravljanje zaslona (dovoljeno okno, Dovoli enkrat)"
# Pregled 0.2.64 (22. 12. 2026): privzeto je obrnjeno. Disk in vsako datoteko varovane mape dobi samo program, ki svojih argumentov ne more ne
# spremeniti ne zagnati; cesar tu ni, je zavrnjeno. Nov pisec (formatiranje pod drugim imenom, skripta, navidezni racunalnik) zato ne potrebuje nicesar.
BRALCI = OMENJANJE_DOVOLJENO | {"echo", "printf", "test", "[", "[[", "file", "cmp", "diff", "od", "hexdump", "strings", "basename", "dirname", "pv", "lsblk", "blkid", "findmnt", "mountpoint",
                                "mount", "umount", "udisksctl", "udevadm", "losetup", "eject", "lsof", "fuser", "smartctl", "dumpe2fs", "xfs_info", "iostat", "notify-send", "jq", "rg", "man", "logger"}
# program, ki disk bere samo v tej obliki (ves ukaz); izpis razdelkov (-l) velja tudi za programe, ki so sicer prepovedani
BRALNO_NAD_DISKOM = re.compile(r"(?:s?fdisk|gdisk|parted) (?:-l|--list)(?: /dev/\S+)?|(?:fsck(?:\.\w+)?|e2fsck|xfs_repair|ntfsfix)(?: \S+)*? -\w*[nN](?: \S+)*|hdparm(?: -[iItTgCH]+)+ [^-]\S*|tune2fs -l \S+|badblocks(?: -[sv]+)* [^-]\S*"
                               r"|blockdev(?: --(?:get\w+|report))+ \S+|nvme (?:list|[\w-]+-log|id-\w+|get-[\w-]+) .*|btrfs (?:filesystem|fi|device|dev) (?:show|usage|stats) .*"
                               r"|cryptsetup (?:status|isLuks|luksUUID|luksDump|open|luksOpen) .*|parted DISK print|sgdisk -p DISK|sfdisk -d DISK|wipefs DISK"
                               r"|lvresize(?: -r| --resizefs| (?:-[lL]|--size|--extents)[ =]?\+\S+| [^-\s]\S*)+".replace("DISK", r"/dev/[\w/.:-]+"))  # lvresize samo povecanje
BRISE_UPORABNIKA = {"userdel", "deluser", "homectl"}
KOPIRNI = {"cp", "install", "rsync", "scp", "qemu-img"}  # zadnji parameter je cilj, drugi so samo vir
# kratke moznosti, za katerimi je vrednost (cp x /dev/sda -S .bak); za dolgo moznostjo brez »=« je lahko vedno, razen za BREZ_VREDNOSTI
Z_VREDNOSTJO = {"cp": "St", "mv": "St", "install": "gmoSt", "rsync": "efBTM", "scp": "cDFiJloPSX", "qemu-img": "fFoOlSTtbBdmrs"}
BREZ_VREDNOSTI = re.compile(r"--(?:verbose|progress|archive|recursive|force|update|partial|inplace|copy-devices|write-devices|devices|human-readable|dry-run|checksum|compress|stats"
                            r"|no-clobber|backup|preserve|sparse|reflink|del(?:ete\S*)?)")
IZLOCI = re.compile(r"--(?:exclude|include)(?:-from)?(?:=.*)?", re.S)  # vzorec imen, ki jih ukaz izpusti: rsync / /mnt/usb --exclude /dev
GIT_Z_VREDNOSTJO = {"-c", "-C", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env", "--super-prefix"}
ARHIVARJI = {"tar", "zip", "7z", "ln", "mkdir", "touch"}  # gola beseda je tu ime datoteke, ne ukaz
ZABOJNIKI = {"docker", "podman", "kubectl", "lxc"}  # ukaz tece na drugem datotecnem sistemu
SAMO_OMENI = BRALCI | {"gh", "sed"}  # besedilo v argumentu je podatek, ne ukaz
# moznost, ki svojo vrednost zazene (dolga sme biti pri man skrajsana); rg -P in -H je le vzorec
ZAZENE_PROGRAM = {"man": re.compile(r"(?:^|\s)-(?:\w*[PH]|-[ph])"), "rg": re.compile(r"(?:^|\s)--(?:pre|hostname-bin)\b"), "sed": re.compile(r"(?:^|[\s;{}\d$/,])e\s")}
NASTEVALCI = {"find", "ls", "fd", "fdfind", "tree", "du", "grep", "egrep", "fgrep", "rg", "echo", "printf"}  # izpisejo imena datotek za xargs ali zanko
IZBIRNIKI = {"grep", "egrep", "fgrep", "rg", "head", "tail", "awk", "fzf"}
# beseda ali zastavica, ki pove, da ukaz svoj cilj izbrise ali odseli, ne glede na to, kateri program jo dobi (docker --rm ni med njimi)
BRISE = re.compile(r"(?:\S*/s?bin/)?(?:(?:gvfs-)?rm|rmdir|unlink|shred|srm|wipe|rimraf|truncate|tee|sponge|(?:gvfs-|rm)?trash(?:-put|-cli)?|del(?:-cli)?|delete|remove|destroy|purge|erase|clean|move|(?:\w+-|p)?rename|mmv)"
                   r"|--?(?:delete|remove|purge|erase|wipe|shred|unlink|recursive-unlink|move|write|fix|in-place)(?:[-=]\S*)?|--del|-sdel")
SPOROCILO = re.compile(r"-\w*m|--(?:message|body|title|subject|grep|author|trailer)")  # vrednost te moznosti je besedilo (git commit -m)
# program -> moznosti, katerih vrednost je besedilo, iskalni vzorec ali poslani podatek. Moznost, ki v svojo vrednost pise (curl -o, git --output), sem ne sodi.
BESEDILO_V = {"curl": re.compile(r"-\w*[dHA]|--(?:data(?:-\w+)?|json|header|user-agent|form-string)"), "git": re.compile(r"-[SG]"), "journalctl": re.compile(r"-\w*g|--grep"),
              "gh": re.compile(r"-[mbtnfFqS]|--(?:notes|field|raw-field|jq|search)")}
# SQL, ki ostane v svoji bazi: brez ukazov s piko in brez funkcij, ki pisejo ali odprejo drugo datoteko (sqlite3)
SQL_V_BAZI = re.compile(r"(?is)\s*(?:select|insert|update|delete|replace|with|create)\b(?!.*(?:\b(?:writefile|readfile|edit|load_extension)\s*\(|\b(?:attach|vacuum)\b|[\n;]\s*\.))")
BRISE_PONOR = re.compile(r"--del(?:ete)?(?:[-=]\S*)?")  # usklajevanje (rsync, aws, rclone): brise v zadnji poti, vira ne
STAVEK = re.compile(r"[A-ZČŠŽ][a-zčšž]+[:,]?")  # prva beseda povedi, ne ime programa
V_LUPINI = "$(ls"  # vrednost, ki jo lupina vstavi iz seznama datotek ($(find ...), read, mapfile)
IZ_SEZNAMA = re.compile(r"(?:\$\(|`)[^)`]*\b(?:" + "|".join(sorted(NASTEVALCI)) + r")\b")
# Ime diska pride tudi iz izpisa ukaza: cat x > $(findmnt -no SOURCE /). Izpis ukaza ali cevi opisejo stolpci, v katerih je pot diska (»1«, »NF« zadnji,
# »*« kateri koli), in podatek, ali je pot ves izpis. Cesar filter za programom, ki diske nasteva, ne odstrani, ostane disk.
DISK_IZ_UKAZA = "/dev/sdX"
Stolpci = tuple[frozenset[str], bool]
BREZ_DISKA: Stolpci = (frozenset(), False)
SAM_DISK: Stolpci = (frozenset("1"), True)
S_STOLPCI = {"lsblk": "", "findmnt": "2", "df": "1", "swapon": "1", "losetup": "1", "pvs": "1", "lvs": "", "vgs": ""}  # stolpce izbere -o; tu je privzeti
POT_V_STOLPCU = re.compile(r"path|sources?|pv_name|lv_path|lv_dm_path|devices")
IZPIS_DISKOV = [(re.compile(r), frozenset(s.split()), sam, re.compile(filter_, re.I)) for r, s, sam, filter_ in (
    (r"findfs .*|grub-probe .*(?:device|disk).*|bootctl .*(?:-R+\b|--print-root-device).*|losetup .*(?:(?<=\s)-\w*f|--find).*|blkid .*(?:-\w*[LU]\b|--label|--uuid|(?:-\w*o ?|--output[ =])device).*"
     r"|udevadm info .*(?:(?:-\w*q ?|--query[ =])(?:name|symlink)|--property[ =]DEV(?:NAME|LINKS)).*", "1 2", True, ""),
    (r"udevadm info.*|blkid .*(?:-\w*o ?|--output[ =])(?:export|udev).*", "2", False, "DEVNAME|DEVLINKS"),
    (r"blkid .*(?:-\w*o ?|--output[ =])value.*", "", False, ""),
    (r"[pl]vdisplay .*(?:-\w*c\b|--colon).*", "1", False, ""),
    (r"blkid.*|mount(?: -[lv]| -t \S+)*|lvmdiskscan.*|smartctl .*--scan.*|nvme list.*", "1", False, ""),
    (r"(?:[cs]?f|sg|g)disk .*(?:-\w*[ldp]\b|--list|--dump).*|parted .*(?:-\w*l\b|--list|print).*|mdadm .*--scan.*", "1 2", False, ""),
    (r"systemctl show .*\bWhat\b.*", "1 2", True, ""),
    (r"lsscsi.*", "NF", False, ""),
    (r"btrfs (?:filesystem|fi) show.*|zpool .*-\w*[PL].*|multipath.*|hwinfo.*|lshw.*|inxi.*|pvscan.*|[pl]vdisplay.*|lvscan.*|udisksctl .*|cryptsetup status.*|blockdev --report.*|sg_map.*|kpartx .*",
     "*", False, r"dev|path|name|\bsd|nvme|NF|dis[ck]"),
)]
DATOTEKE_DISKOV = re.compile(r"/proc/(?:\S+/)?(?:mounts|mountinfo|swaps|cmdline)\b|/etc/(?:mtab|fstab)\b")
OBDELA_IZPIS = {*S_STOLPCI, *("findfs grub-probe bootctl blkid udevadm lvmdiskscan mount smartctl fdisk sfdisk cfdisk gdisk sgdisk parted nvme mdadm lsscsi btrfs zpool multipath hwinfo lshw inxi"
                              " pvscan pvdisplay lvdisplay lvscan systemctl udisksctl cryptsetup blockdev sg_map kpartx file hdparm ls find fd fdfind echo printf readlink realpath stat cat head tail sort tac uniq xargs"
                              " awk gawk mawk nawk sed grep egrep fgrep rg cut wc basename cksum md5sum sha1sum sha256sum jq").split()}
NI_POT_JSON = {"size", "mountpoint", "mountpoints", "label", "uuid", "fstype", "model", "serial", "type", "target", "avail", "used", "vendor", "tran", "rota", "ro", "rm", "length"}
SED_ZAMENJAVA = re.compile(r"(?<![A-Za-z])s([^\w\s\\])((?:\\.|(?!\1)[^\\])*)\1((?:\\.|(?!\1)[^\\])*)\1(\w*)", re.S)
_SED_NASLOV = r"(?:[\d$]+|/(?:\\.|[^/\\])*/)"
SED_IZVEDE = re.compile(rf"(?:^|[;{{}}\n])\s*(?:{_SED_NASLOV}(?:,{_SED_NASLOV})?\s*!?\s*)?e(?:\s+([^\n]*)|(?=$|[;}}\n]))")
# Android, zaprti svet: pod temi koreni je izbris mogoc samo znotraj skupnega pomnilnika, kartice in /data/local/tmp; vse drugo je naprava sama
KORENI_NAPRAVE = re.compile(r"/(?:(?:acct|apex|bin|bugreports|cache|config|cust|d|data|data_mirror|debug_ramdisk|dev|efs|etc|linkerconfig|metadata|mnt|odm|oem|persist|postinstall|proc|product"
                            r"|sbin|sdcard\d*|storage|sys|system|system_ext|vendor)(?:/.*)?)?")
IZBRISLJIVO_NA_NAPRAVI = re.compile(r"/(?:sdcard\d*|mnt/sdcard|storage/(?:emulated/\w+|self/primary|sdcard\d+|[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}))/.+|/data/local/tmp(?:/.*)?")
BRISANJE_NAPRAVE = re.compile(r"(?i)\bcontent\s+delete\b(?!.*--where)|\bwipe|[-_]wipe|master_clear|factory[-_ ]?reset|\btestharness\s+enable|\bsm\s+(?:partition|format)\b|\bvdc\s+(?:volume\s+(?:format|partition)|cryptfs)\b")
# fastboot izvede verigo ukazov, zato mora biti bralna cela (ali ponovni zagon); vse, cesar ta slovnica ne pozna, je zavrnjeno
FASTBOOT_BERE = re.compile(r"(?:(?:-s ?\S+|-[hlv]+|--(?:version|help|verbose)|devices|continue|help|getvar [^-\s]\S*|oem device-info|flashing get_unlock_ability"
                           r"|reboot-bootloader|reboot(?: (?:bootloader|recovery|fastboot|sideload))?) )*")
VIDEN_IZVOR = {"", "echo", "printf", "cat", "curl", "wget"}  # pred cevjo v lupino: besedilo, ki ga presodimo, ali cela datoteka (kot sh datoteka)
DEKODIRANJE = re.compile(r"(?:^|[\s;|&(`])(?:base(?:64|32)\s(?:.*\s)?(?:-\w*[dD]\b|--decode)|xxd\s(?:.*\s)?-\w*r|openssl\s.*\s-d\b|rev(?:$|[\s|)]))")
PODATEK_V_CEVI = BRALCI | SAMO_OMENI | {"read", "mapfile", "readarray", "tee", "sort", "uniq", "tr", "cut", "awk", "xargs", "jq"}  # besedila s standardnega vhoda ne zazene
LOCILA_V_KODI = {"split", "rsplit", "replace", "strip", "lstrip", "rstrip", "startswith", "endswith", "partition", "rpartition", "index", "find", "rfind", "count", "includes", "indexOf", "lastIndexOf"}
NE_POZENE = KOPIRNI | ARHIVARJI | {"apt", "apt-get", "aptitude", "dpkg", "snap", "dnf", "pacman", "brew", "pip", "npm", "pnpm", "yarn", "cargo", "systemctl", "pkill", "killall", "btrfs"} | set(UNICENJE_S_PODUKAZOM)  # argumenti so imena in podukazi
PODATKOVNI = PODATEK_V_CEVI | NE_POZENE | {"", "git", "cd", "tail", "true", "export", "set"}  # argumentov in vhoda ne zazenejo
PREZAPLETENO = "ukaz je prezapleten za presojo; razdeli ga na vec ukazov"
NAJVEC_PORABE = 20_000  # presojenih argumentov in besedil; najdaljsa skripta v rabi (6400 znakov) jih potrebuje pol manj
S_SPOROCILOM = re.compile(r"\b(?:git|gh|glab|hg|svn|npm|docker|podman) (?:\S+ )*?(?:commit|tag|stash|merge|notes|create|edit|comment|version|log)\b")  # samo tu je vrednost SPOROCILO res besedilo
# za programom, ki ga ne poznamo (bwrap, tmux, prlimit, distrobox), se ukaz s svojim pravilom presodi enako kot brez ovoja
S_SVOJIM_PRAVILOM = LUPINE | OVOJI - {"exec", "command", "builtin", "coproc", "time"} | PREPOVEDANI_PROGRAMI | set(UNICENJE_S_PODUKAZOM) | ZABOJNIKI | {
    "find", "mv", "zip", "git", "adb", "fastboot", "rm", "rmdir", "chmod", "chown", "chgrp", "trash", "trash-put", "gio", "mknod", "su", "sg", "ssh", "script", "rclone"} | BRISE_UPORABNIKA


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
        if any(vzorec_vnosa(b) for b in re.split(r"[^A-Za-z0-9_.*?\[\]!^:-]+", n)):
            return True
    return False


def vzorec_vnosa(b: str) -> bool:
    """Vzorec pove, da gre za orodje za vnos, sele z vsaj tremi crkami ali stevkami in ce ne zajame tudi vsakdanjega imena: ls *, SELECT * FROM x, ls *event*."""
    v = b.lower().replace("[^", "[!").removeprefix("lina-")
    return (any(c in v for c in "*?[") and len(re.sub(r"[\W_]", "", v)) > 2 and any(fnmatch.fnmatch(p, v) for p in PROGRAMI_VNOSA - {"lina-atspi"})
            and not any(fnmatch.fnmatch(p, v) for p in VSAKDANJA_IMENA))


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
# samo s potrditvijo: vsak skrit del poti tudi zunaj doma (kopija doma na drugem disku) razen obicajnih datotek projekta, podatki programa v snapu
# in ime, ki pove, da je v datoteki skrivnost
NAVADNO_SKRITO = re.compile(r"\.(?:git(?:hub|ignore|attributes|modules|lab-ci\.yml)|vscode|editorconfig|(?:eslint|prettier|stylelint)\S*|nvmrc|(?:docker|npm)ignore|husky|well-known|venv)")
PODATKI_SNAPA = re.compile(r"(?<=[^/])/snap/[^/]+/(?:common|current|x?\d+)(?:/|$)")
ZGOVORNO_IME = re.compile(r"(?i)(?=.*(?<![a-z])(?:tokens?|gesl[oa]|passwords?|client[-_]?secrets?|service[-_]?accounts?)(?![a-z]))(?:\.?[^.*?\[]+|[^*?\[]+\.(?:txt|csv|tsv|json|ya?ml|ini|conf|cfg"
                          r"|toml|xml|xlsx?|od[st]|docx?|pdf|md|rtf|log|bak|old|dat|db|zip|7z))|[^*?\[]*\.ovpn|wg[\w-]*\.conf")
_PODATKI = (r"(?:\.?[^.*?\[]+|[^*?\[]+\.(?:txt|csv|tsv|json|ya?ml|ini|conf|cfg"
            r"|toml|xml|xlsx?|od[st]|docx?|pdf|md|rtf|log|bak|old|dat|db|zip|7z))")
# ta imena so tudi pogosti iskani nizi (grep process.env): stejejo samo, kadar je datoteka res tam
ZGOVORNA_DATOTEKA = re.compile(r"(?i)[^*?\[]+\.env(?:\.[\w-]+)?|(?=.*(?:ges(?:l[oa]|el)|passwords?(?!less)|(?<![a-z])(?:credentials?|poverilnice|(?:api|private|access)[-_ ]?keys?"
                               r"|klju(?:č|c\u030c?)[ie]?|(?:recovery|backup)[-_ ]?codes?|secrets?|skrivnosti|pin(?:[-_ ]?kod[ae]|[-_ ]?codes?)?|2fa|otp|totp|(?:seed|recovery)[-_ ]?phrases?|mnemonics?|wallet|denarnica)(?![a-z])))" + _PODATKI)
# mapa »gesla«, »mojagesla«, »banka-gesla-2026«, »ssh-keys« ali samo »geslo«; »brez-gesla« in »vodja-geslo« gesla le omenjata
_GESLA = (r"(?:gesla|passwords|(?<![a-z])(?:tokens|keys|klju(?:č|c\u030c?)[ie]|credentials|poverilnice|(?:client[-_ ]?)?secrets|skrivnosti|service[-_ ]?accounts"
          r"|(?:recovery|backup)[-_ ]?codes)(?![a-z]))")
ZGOVORNA_MAPA = re.compile(r"(?i)(?!.*(?<![a-z])(?:brez|without|no|ne)[ _.-]+" + _GESLA + r")[^*?\[]*" + _GESLA + r"[^*?\[]*"
                           r"|\.?(?:(?:moj[ea]?|my)[ _.-]+)?(?:token|geslo|password|(?:client[-_ ]?)?secret|service[-_ ]?account|private|zasebn[aeio])(?:[ _.-]*\d)*")
PODATKOVNO_IME = re.compile(r"(?i)" + _PODATKI)
# sistemske psevdo-mape: okolje drugih procesov (/proc/<pid>/environ), naprave - nikoli kot branje brez vprasanja
SISTEMSKE_PREDPONE = ("/proc", "/sys", "/dev")


def _znotraj(koren: Path, pot: Path) -> bool:
    return pot.is_absolute() == koren.is_absolute() and pot.parts[: len(koren.parts)] == koren.parts  # relative_to je pri zelo dolgi poti kvadraten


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


def brez_nevidnih(ime: str) -> str:
    """Ime brez nevidnih oblikovnih znakov (kategorija Cf): »ge<ZWSP>sla« je za lastnika »gesla«."""
    return "".join(z for z in ime if unicodedata.category(z) != "Cf")


def skrita_v_domu(pot: Path, dom: Path, izjeme: list[Path] | None = None) -> bool:
    """Pot v domaci mapi s skritim delom (.config, .local ...): tam so poverilnice programov - branje samo s potrditvijo (F8). Enako skrit del poti
    drugje (kopija doma) in datoteka z zgovornim imenom ali podatkovna datoteka v mapi z njim (~/Dokumenti/gesla/banka.txt; src/gesla/obrazec.ts ni).
    Delovne mape naloge (izjeme, npr. ~/.local/share/lina/delo) se merijo od svojega korena (drugi krog slepega pregleda N1)."""
    imena = {pot.name, brez_nevidnih(pot.name)}
    if os.path.isfile(pot):
        imena.add(re.sub(r"[*?\[]", "_", brez_nevidnih(pot.name)))  # »gesla[1].csv« je tu ime datoteke, ne vzorec
    if any(ZGOVORNO_IME.fullmatch(i) for i in imena) and not os.path.isdir(pot):
        return True
    if any(ZGOVORNA_DATOTEKA.fullmatch(i) for i in imena) and os.path.isfile(pot):
        return True

    def v_zgovorni_mapi(deli: tuple[str, ...]) -> bool:
        return (any(ZGOVORNA_MAPA.fullmatch(x) for d in deli[:-1] for x in (d, brez_nevidnih(d)))
                and any(PODATKOVNO_IME.fullmatch(i) for i in imena) and not os.path.isdir(pot))

    for iz in izjeme or []:
        iz = iz.resolve()
        if _znotraj(iz, pot):
            deli = pot.relative_to(iz).parts
            return any(d.startswith(".") for d in deli) or v_zgovorni_mapi(deli)
    deli = [d for d in (pot.relative_to(dom).parts if _znotraj(dom, pot) else [d for d in pot.parts if not NAVADNO_SKRITO.fullmatch(d)]) if d.startswith(".")]
    return bool(deli or PODATKI_SNAPA.search(str(pot))) or v_zgovorni_mapi(pot.relative_to(dom).parts if _znotraj(dom, pot) else pot.parts)


def izjeme_branja(podatki: Path | None, dovoljene: list[Path]) -> list[Path]:
    return ([podatki / "delo"] if podatki is not None else []) + list(dovoljene)


def razlog_prepovedane_poti(pot: Path, dom: Path, podatki: Path | None, mape: list[Path] | None = None) -> str | None:
    """Pot (ze razresena) je prepovedana: mapa s skrivnostmi, mapa podatkov Line (razen delo/), datoteka s skrivnostjo."""
    if SKRIVNOSTNO_IME.match(pot.name) or SKRIVNOSTNO_IME.match(brez_nevidnih(pot.name)):
        return "datoteka s skrivnostmi (kljuc, poverilnice, okolje)"
    for m in mape or prepovedane_mape(dom, podatki):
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


def _brez_vlozenega_besedila(besedilo: str, tela: list[str] | None = None) -> str:
    """Izpusti telo heredoca, ki je zanesljivo samo podatek (sporocilo commita, vsebina datoteke). Ob vsakem dvomu ostane vse. tela: izpuscena telesa."""
    if "<<" not in besedilo:
        return besedilo
    vrstice, ven, i = besedilo.split("\n"), [], 0
    tela = [] if tela is None else tela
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
        telo = "\n".join(vrstice[i + 1: k])
        _, izvedeno, nezaprta = ("", [], False) if m["nav"] else _zamenjave(telo, lambda *_: "")  # <<E: $(ukaz) v telesu se izvede
        if not konec or (sporocilo and not zapre) or nezaprta or (not m["nav"] and re.search(r"\\$", telo, re.M)):
            ven += vrstice[i:]
            break
        tela.append(telo)
        ven += [m["prej"] + (zapre["potem"] if zapre else m["potem"]), *izvedeno]
        i = k + (2 if sporocilo else 1)
    zunaj = "\n".join(ven)
    izvede = LUPINE | {"ssh", "su", "eval", "source", ".", "alias", "xargs", "chmod"}
    return besedilo if any(os.path.basename(x) in izvede or x.startswith("./") or TOLMACI.match(os.path.basename(x)) for x in re.findall(r"[\w./-]+", zunaj)) else zunaj


def _brez_navodil(m: re.Match[str]) -> str:
    """Zadetek DOCKERFILE brez navodil (FROM, RUN ...); $(...) v <<E brez narekovajev se izvede ze tu, zato tako navodilo ostane."""
    if not re.search(r"\b(?:Docker|Container)file\b|\bbuild\b.* - *<<", m[1]):
        return m[0]
    return m[1] + NAVODILO.sub(lambda r: r[0] if not m[2] and re.search(r"`|\$\(", r[0]) else "", m[4])


def _brez_heredoca(b: str, tela: list[str] | None = None, vhod: bool = False) -> str:
    """Samo ukazi zunaj heredocov: opuscaj v vlozenem besedilu (it's) zmede narekovaje in skrije ukaze za njim. tela: vlozena besedila. vhod: vlozeno
    besedilo ostane kot vhod ukaza (<<< z oznako \\0=, ki je v ukazu ne more biti)."""
    vrstice, ven, i = b.split("\n"), [], 0
    zadnja = {x.strip("\t"): k for k, x in enumerate(vrstice)} if "<<" in b else {}
    while i < len(vrstice):
        m = re.search(r"(?<!<)" + _KONEC, vrstice[i]) if zadnja else None
        if m and zadnja.get(m["ime"], 0) > i:
            konec = next(k for k in range(i + 1, len(vrstice)) if vrstice[k].strip("\t") == m["ime"])
            telo = "\n".join(x.lstrip("\t") if m["crta"] else x for x in vrstice[i + 1: konec]).replace("'", "") if vhod else ""
            ven.append(vrstice[i][: m.start()] + (f" <<< '\0={telo}' " if vhod else "") + vrstice[i][m.end():])
            if tela is not None:
                tela.append("\n".join(vrstice[i + 1: konec]))
            i = konec
        else:
            ven.append(vrstice[i])
        i += 1
    return "\n".join(ven)


def _zamenjave(b: str, zamenjaj: Callable[[str, str], str] | None = None) -> tuple[str, list[str], bool]:
    """rsync --delete $(mktemp -d)/ ~: zamenjava ukaza je del besede, ne konec ukaza. Vrne besedilo s takimi besedami (ali s tem, kar za notranji ukaz
    in celo zamenjavo vrne zamenjaj), notranje ukaze posebej in ali je katera zamenjava nezaprta."""
    ven, notranji, i, nav, nezaprta = [], [], 0, "", False
    while i < len(b):
        konec, zacetek = 0, i + 1
        if b[i] == "\\" and nav != "'":
            ven.append(b[i: i + 2])
            i += 2
            continue
        if nav != "'" and b[i] == "`":
            konec = max(0, b.find("`", zacetek))
            nezaprta = nezaprta or not konec
        elif nav != "'" and not nezaprta and b.startswith("$(", i):
            globina, v_nizu, nezaprta, zacetek, izbire = 0, "", True, i + 2, 0  # $((1 + 2)) se zacne z oklepajem
            for j in range(i + 1, len(b)):
                if b[j] in "'\"" and (b[j - 1] != "\\" or v_nizu == "'") and v_nizu in ("", b[j]):
                    v_nizu = "" if v_nizu else b[j]
                elif not v_nizu and b[j] in "ce" and not b[j - 1].isalnum() and (m := IZBIRA.match(b, j)):
                    izbire += 1 if m[1] else -1
                elif not v_nizu and b[j] == ")" and globina == 1 and izbire > 0:  # case x in vzorec) ... esac
                    continue
                elif not v_nizu and b[j] in "()":
                    globina += 1 if b[j] == "(" else -1
                    if not globina:
                        konec, nezaprta = j, False
                        break
        elif not zamenjaj and b[i] in "'\"" and nav in ("", b[i]):  # v besedi (zamenjaj) narekovajev ni vec
            nav = "" if nav else b[i]
        if konec:
            notri = b[zacetek:konec]
            notranji += _zamenjave(notri)[1] if notri[:1] == "(" and notri[-1:] == ")" else [notri]
            cela = b[i: konec + 1]
            ven.append(zamenjaj(notri, cela) if zamenjaj else re.sub(r'(["\\])', r"\\\1", cela) if nav else shlex.quote(cela))
            i = konec
        else:
            ven.append(b[i])
        i += 1
    return "".join(ven), notranji, nezaprta


def _ansi(b: str) -> str:
    """rm $'\\x2drf' ~: niz $'...' z ubeznimi znaki kot navaden niz."""
    return re.sub(r"(?<!\\)((?:\\\\)*)\$'((?:\\.|[^'\\])*)'", lambda m: m[1] + shlex.quote(re.sub(r"\\x([0-9a-fA-F]{1,2})|\\([0-7]{1,3})", lambda n: chr(int(n[1], 16) if n[1] else int(n[2], 8) & 255), m[2])), b)


def _ukazi_lupine(besedilo: str, globina: int = 0) -> list[tuple[list[str], list[str], list[str], bool]]:
    """Besedilo za lupino kot ukazi: (argumenti, cilji preusmeritve >, vhodi, izpis v cev). Vhod je besedilo za <<<; z \\0 se zacne vir, ki ni besedilo:
    \\0pot (< pot), \\0(ukaz (< <(ukaz); isti ukaz tudi sledi), \\0<KONEC (<<KONEC) in \\0=telo heredoca. globina -1: samo vrhnji ukazi, $(...) ostane v besedi. Ni popoln
    razclenjevalnik; cesar ne razbere, presoja zavrne."""
    besedilo = re.sub(r"(?<!\\)((?:\\\\)*)\\\n", r"\1", _brez_vlozenega_besedila(besedilo))  # vrstica se nadaljuje; za »\\\\« se konca
    besedilo = re.sub(r"\$\{[^{}]*\}", lambda m: m[0].replace("'", "") if '"' in m[0] and "$(" not in m[0] else m[0], besedilo)  # "${x:-"it's"}": opuscaj ni narekovaj
    osnove = [OPOMBA.sub(lambda m: "" if m[0][0] == "#" else m[0], x) for x in dict.fromkeys([besedilo, _brez_heredoca(besedilo, vhod=True)] if globina >= 0 else [besedilo])]
    osnove = [re.sub(r"\$\{IFS\}|\$IFS\b", " ", x.replace("\n", " ; ")) for x in [*osnove, *([besedilo] if "<<" in besedilo and globina >= 0 else [])]]
    dvomljivo = globina >= 0 and ("<<" in besedilo or re.search(r'"[^"]*(?:\$\(|`)', besedilo))  # pri gnezdenih narekovajih ni gotovo, kje se niz zacne
    osnove = [NIZI_LUPINE.sub(lambda m: _ansi(m[0]) if m[0][0] in '$"' else m[0], x) for x in osnove] + [_ansi(x) for x in osnove if dvomljivo]
    razlicice, ven = [], []
    for b in dict.fromkeys(osnove):
        b = re.sub(r"(?<!\S)\$(?=\")", "", b)  # $"prevedeno besedilo"
        razlicice.append(b)
        if "$(" in b or "`" in b:  # zamenjava ukaza se izvede tudi v dvojnih narekovajih
            razlicice[-1], notranji, nezaprta = _zamenjave(b)
            if nezaprta and globina >= 0 or globina > 3:
                razlicice.append(b.replace("$(", " ; ").replace("`", " ; ").replace('"', ""))
            ven += [u for x in notranji for u in _ukazi_lupine(x, globina + 1)] if 0 <= globina < 4 else []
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
                    naslednja = "".join(w[i + 1: i + 2])
                    if t == "<" and naslednja.startswith("<("):
                        odprti, telo = 0, []
                        for x in w[i + 1: i + 400]:
                            locilo = not x.strip(";&|()<>")
                            odprti += x.count("(") - x.count(")") if locilo else 0
                            if odprti < 1:
                                break
                            telo.append(x if locilo else shlex.quote(x))
                        ven.append((kos, cilji, [*vhodi, "\0(" + " ".join(telo)[2:]], False))
                        kos, cilji, vhodi = [], [], []
                    elif naslednja:
                        (cilji if ">" in t else vhodi).append(naslednja if ">" in t or t == "<<<" else "\0" + "<" * t.startswith("<<") + naslednja)
                    i += 2
                    continue
                if t == "(" and kos and (m := re.fullmatch(r"(\w+)\+?=", kos[-1])):  # seznam: a=(/pot1 [b]=/pot2)
                    konec = next((j for j in range(i + 1, len(w)) if w[j].startswith(")")), len(w))
                    kos[-1:] = [re.sub(r"^(?:\[[^\]]*\]=)?", f"{m[1]}=", x) for x in w[i + 1: konec]]
                    w[konec: konec + 1] = [x for x in ["".join(w[konec: konec + 1])[1:]] if x]
                    i = konec
                    continue
                if len(kos) == 1 and re.search(r"[*?\[]", kos[0]) and "case" in w[:i]:  # case x in *.txt|*.md) ...: vzorec ni ukaz
                    vzorec = next((j for j in range(i, i + 200, 2) if w[j: j + 1] != ["|"]), i)
                    kos = [] if "".join(w[vzorec: vzorec + 1]).startswith(")") else kos
                if kos or cilji or vhodi:
                    ven.append((kos, cilji, vhodi, "|" in (t + "".join(w[i + 1: i + 2]) if t.startswith(")") else t).replace("||", "")))
                kos, cilji, vhodi = [], [], []
            else:
                kos.append(t)
            i += 1
    return ven


DELOVNA_MAPA = re.compile(r"(?:-[CDw]|--(?:[\w-]*-)?(?:directory|chdir|cwd|workdir))(?:=|(?=[/~$])|$)(.*)", re.S)
NEZNANA_MAPA = Path("/\0neznana")  # cd "$(...)": vsebina te mape se ne brise, ker lastnik ne vidi, katera je


class NeznanaPot(ValueError):
    """Pot, za katero pred izvedbo ni mogoce vedeti, kaj zadene."""


@functools.lru_cache(maxsize=4096)  # isti argument se presodi veckrat; razvrsti_ukaz ga pred vsako presojo izprazni
def _razresi(pot: str | Path, mapa: Path | None, povezave: bool = True) -> Path:
    """Kot Path.resolve(), le da je /proc/self/cwd mapa UKAZA: izid ne sme biti odvisen od mape, v kateri tece Kernel ali Lina (pregled 22. 12. 2026).
    Mapa, koren ali odprta datoteka drugega procesa ne pove, kaj ukaz zadene. povezave=False: pot na napravi, kjer krajevne povezave ne veljajo."""
    deli, kje, povezav = os.path.join(mapa or "/", pot).split("/")[::-1], "/", 0
    while deli:
        d = deli.pop()
        nova = os.path.normpath(os.path.join(kje, d))
        if d in ("", ".", ".."):
            kje = nova
            continue
        m = re.fullmatch(r"/proc/([^/]+)(?:/task/[^/]+)?/(cwd|root|exe|fd/[^/]+|map_files/[^/]+)", nova)
        if m:
            if m[1] == "self" and m[2] == "cwd" and mapa:
                kje = str(mapa)
            elif m[1] == "self" and m[2] == "root":
                kje = "/"
            elif m[1] == "self" and m[2].startswith("fd/") and not any(x not in ("", ".") for x in deli):
                return Path(nova)  # /dev/stdin, /dev/fd/3: odprta datoteka tega ukaza
            else:
                raise NeznanaPot("pot prek /proc/<proces> ne pove, kaj ukaz zadene; napisi pravo pot")
            continue
        try:
            cilj = os.readlink(nova) if povezave and nova != "/proc/self" else ""
        except (OSError, ValueError):  # ni povezava ali ne obstaja
            cilj = ""
        if not cilj:
            kje = nova
            continue
        povezav += 1
        if povezav > 40:
            raise NeznanaPot("zanka simbolnih povezav")
        if cilj.startswith("/"):
            kje = "/"
        deli += cilj.split("/")[::-1]
    return Path(kje)


@functools.lru_cache(maxsize=4096)
def _je_disk(pot: str, mapa: Path) -> bool:
    cela = re.sub(r"^/+(dev/+dev|[^/]*[*?\[][^/]*)(?=/)", lambda m: "/dev" if m[1].startswith("dev/") or fnmatch.fnmatch("dev", m[1]) else m[0],
                  os.path.normpath(os.path.join(mapa, pot)))  # /de?/sda
    if re.match(r"/dev/[$`{%]", cela) or NAPRAVA_DISK.match(cela) and not re.search(r"\s", cela):  # »/dev/sda; ls« je besedilo za lupino, ki ga presodi besedilo()
        return True
    try:
        p = str(_razresi(pot, mapa))
        if p != cela and re.match(NAPRAVA_DISK.pattern + r"|/dev/[$`{%]", p) or not p.startswith("/proc/") and stat.S_ISBLK(os.stat(p).st_mode):
            return True
    except NeznanaPot:
        return True  # lahko je tudi disk: dobi jo samo bralec
    except (OSError, ValueError):
        pass
    return cela.startswith("/dev/") and cela.count("/") < 7 and any(c in cela for c in "*?[") and any(_je_disk(x, mapa) for x in glob.glob(cela))


def _poti_v(a: str, za_dvopicjem: bool = False) -> list[str]:
    """Argument in pot v njem: --moznost=/pot, -o/pot, if=/pot,format=raw, /pot:/v/zabojniku, file:///pot. Za dvopicjem je pot drugje (zabojnik,
    drug racunalnik), zato steje samo za disk (OPEN:/dev/sda)."""
    a = re.sub(r"^(?:[\w.-]+@)?(?:localhost|127(?:\.\d+){3}|\[?::1\]?):(?=[/~])", "", a)
    kosi = re.split(r"[=,]", re.sub(r"^-\w+(?=[/~$])", "", a).replace("file://", "")) if len(a) <= 4096 else []
    return [a, *(k for x in kosi for k in (x.split(":") if za_dvopicjem else x.split(":", 1)[:1]) if k != a and k[:1] in tuple("/~$."))]


def ukaz_xargs(a: list[str]) -> tuple[str, list[str]]:
    """Znak, ki ga xargs ali parallel zamenja z najdenim imenom, in ukaz, ki ga zazene."""
    znak = "{}"
    while a and a[0].startswith("-"):
        if m := re.fullmatch(r"-I(.*)|--replace=(.*)", a[0]):
            znak = m[1] or m[2] or "".join(a[1:2]) or znak
        a = a[2 if re.fullmatch(r"-[aEILdnPsj]|--(?:arg-file|delimiter|max-\w+|jobs)", a[0]) else 1:]
    return znak, a


def _nasteje_diske(s: str, potem: str) -> Stolpci | None:
    """Kje je pot diska v izpisu programa, ki diske nasteva (ukaz s, potem filtri za njim); None = jih ne nasteva."""
    p = s.split(" ", 1)[0]
    if p in S_STOLPCI and not re.match(r"losetup .*(?:(?<=\s)-\w*f|--find)", s):
        ime_je_pot = p in ("swapon", "losetup") or p == "lsblk" and bool(re.search(r"\s(?:-\w*p|--paths)", s))
        m = re.search(rf"\s(?:-\w*{'[oO]' if p == 'losetup' else 'o'} ?|--(?:output|options)[ =]|--show=)(\+?)([A-Za-z_][\w%,:]*)", s)
        if not m:
            vsi = p == "lsblk" and re.search(r"\s(?:-\w*O|--output-all)", s)
            return frozenset("*" if vsi else "1" if ime_je_pot or p == "findmnt" and re.search(r"\s(?:-\w*D|--df)", s) else S_STOLPCI[p]), False
        imena = m[2].lower().split(",")
        poti = [i for i, x in enumerate(imena, 1) if POT_V_STOLPCU.fullmatch(x) or ime_je_pot and x in ("name", "kname", "pkname")]
        if re.search(r"\s(?:-\w*P|--pairs)", s):  # PATH="/dev/sda"
            return frozenset("*" * bool(poti)), False
        return frozenset([*(str(i) for i in poti if not m[1]), *["NF"][: len(imena) in poti]]), len(imena) == 1 and not m[1]
    return next(((st, sam) if filter_.search(potem) else BREZ_DISKA for vzorec, st, sam, filter_ in IZPIS_DISKOV if vzorec.fullmatch(s)), None)


def _filter_diskov(p: str, a: list[str], st: frozenset[str], sam: bool) -> Stolpci:
    """Kaj od poti diska ostane za filtrom p z argumenti a."""
    s, prvi, zadnji = " ".join(["", *a]), bool(st & {"1", "*"}), bool(st & {"NF", "*"})
    if re.fullmatch(r"wc|basename|cksum|\w+sum", p):
        return BREZ_DISKA
    if p.endswith("grep") or p == "rg":
        vzorec = next((x for x in a if not x.startswith("-")), "")
        if any(re.match(r"-\w*o|--only", x) for x in a):  # izpise samo najdeno
            if st and re.match(r"[\w^]+=", vzorec):  # root=/dev/sda1
                return frozenset("2"), False
            return SAM_DISK if "dev" in vzorec or st and "%" not in vzorec and re.search(r"^\^|/[\[\\.]|\\S|\[\^[ :]", vzorec) or zadnji and vzorec.endswith("$") else BREZ_DISKA
        return BREZ_DISKA if any(re.match(r"-\w*[cq]|--(?:count|quiet)", x) for x in a) else (st, sam)
    if p in ("cut", "head") and re.search(r"\s-\w*c", s):
        return SAM_DISK if prvi else BREZ_DISKA
    if p == "cut" and (m := re.search(r"\s(?:-\w*f ?|--fields[ =])(\d+)(\S*)", s)):
        return (frozenset("1"), not m[2] or "-d=" in s and m[2] == "-") if st & {m[1], "*"} and not re.search(r"\s-\w*d ?/", s) else BREZ_DISKA
    if p.endswith("awk"):
        koda = " ".join(x or y for x, y in re.findall(r"print\w*\s*\(?([^;{}]*)|(?<![=!<>])=(?!=)([^;{}]*)", re.sub(r"\s-v ?\S+", "", s)))  # kaj izpise ali shrani
        polja = [x.lstrip("(") for x in re.findall(r"\$(\d+|\(?NF)", koda) if x != "0"]
        if re.search(r'"\\?/dev', koda):
            return SAM_DISK
        if re.search(r"\s-F ?/", s):  # samo ime, brez /dev/
            return BREZ_DISKA
        return (frozenset(str(j) for j, x in enumerate(polja, 1) if {x, "*"} & st or x == "NF" and sam), len(polja) == 1) if polja else (st, sam)
    if p == "sed":
        zamenjave = [(m[2], m[3]) for m in SED_ZAMENJAVA.finditer(s)]
        if re.search(r"\(\\?/dev", s) or any(re.match(r"\\?/dev\b", v) for _, v in zamenjave):
            return SAM_DISK
        for iz, v in zamenjave:
            if v in ("", r"\1"):
                if re.match(r"\^?(?:\.[*+]|\\?/dev)", iz):  # brise zacetek: ostane zadnji stolpec ali ime brez /dev/
                    st, sam = SAM_DISK if zadnji and "/" not in iz else BREZ_DISKA
                elif re.search(r"\.\*\$?$", iz):  # brise konec: ostane prvi stolpec
                    st, sam = SAM_DISK if prvi else BREZ_DISKA
                elif iz.endswith("=") and "2" in st:  # DEVNAME=
                    st, sam = SAM_DISK
    if p == "jq":
        return SAM_DISK if "/dev" in s or st and not NI_POT_JSON & set(re.findall(r"\.(\w+)", s)[-1:]) else BREZ_DISKA
    return st, sam


def stolpci_diska(veriga: list[list[str]], stanje: Callable[[str], Stolpci], zapisano: dict[str, Stolpci]) -> Stolpci:
    """Kje je v izpisu cevi ukazov pot diska. stanje: isto za vrednost ene besede; zapisano: za datoteke, ki jih je napisalo isto besedilo.
    Neznan filter nicesar ne spremeni."""
    st, sam = BREZ_DISKA
    for n, k in enumerate(veriga):
        i = next((i for i, x in enumerate(k) if os.path.basename(x) in OBDELA_IZPIS), None)
        if next((x for x in k if x not in BESEDE_LUPINE and not DODELITEV.match(x)), "") in ("read", "mapfile", "readarray", "[", "[[", "test"):  # nicesar ne izpise
            st, sam = BREZ_DISKA
            continue
        if i is None:
            koda = next((x for x in k if re.search(r"\s", x)), "")
            if any(os.path.basename(x) in LUPINE for x in k) and koda:  # sh -c 'findmnt -no SOURCE /'
                st, sam = stanje("\0" + koda)
            elif any(TOLMACI.match(os.path.basename(x)) for x in k) and (re.search(r"/dev|\b(?:lsblk|findmnt|blkid|df)\b", koda) or DATOTEKE_DISKOV.search(" ".join(k))
                                                                         or st and re.search(r"\^\(|\[0\]", koda)):
                st, sam = SAM_DISK
            continue
        p, a, znak = os.path.basename(k[i]), k[i + 1:], None
        if p == "xargs":
            znak, a = ukaz_xargs(a)
            p, a = (os.path.basename(a[0]), a[1:]) if a else ("cat", [])
        if (v := _nasteje_diske(" ".join([p, *a]), " ".join(x for u in veriga[n + 1:] for x in u))) is not None:
            st, sam = v
        elif p in ("file", "hdparm"):
            st, sam = frozenset("1" * any(stanje(x)[0] for x in a)), False
        elif p in ("echo", "printf"):
            if p == "printf" and re.search(r"%s.*%s", "".join(a[:1])):
                vrednosti = iter(a[1:])
                a = [re.sub(r"%s", lambda _: next(vrednosti, ""), a[0])]
            besede = [y for x in a if not re.fullmatch(r"-[neE]+", x) for y in ([x] if re.search(r"[`(]", x) else x.split())]
            stanja = [(st, sam) if x == znak else SAM_DISK if x == "/dev/" else stanje(x) for x in besede]
            if len(besede) == 1 or besede and p == "printf":
                st, sam = next((v for v in stanja if v[1]), next((v for v in stanja if v[0]), BREZ_DISKA))
            elif besede:
                st, sam = frozenset(x for j, v in enumerate(stanja, 1) if v[0] for x in (str(j), *["NF"][: j == len(stanja)])), False
        elif p in ("ls", "find", "fd", "fdfind", "readlink", "realpath") or p == "stat" and re.search(r"%[nN]", " ".join(a)):
            imena = [y for x, y in zip(a, a[1:]) if x in ("-name", "-iname", "-path")]
            if any(stanje(x)[0] for x in a if x[:1] != "-") or p != "ls" and {"/dev", "/dev/"} & set(a) and (not imena or any(stanje(f"/dev/{x}")[0] for x in imena)):
                st, sam = (frozenset({"NF"}), False) if p == "ls" and any(re.match(r"-\w*l", x) for x in a) else (frozenset("*"), False) if p == "stat" and "%N" in " ".join(a) else SAM_DISK
        else:
            if v := next((zapisano[x] for x in a if x in zapisano), None):
                st, sam = v
            elif m := DATOTEKE_DISKOV.search(" ".join(a)):
                st, sam = frozenset("*" if re.search("mountinfo|cmdline", m[0]) else "1"), False
            st, sam = _filter_diskov(p, a, st, sam)
        sam = sam and bool(st)
    return st, sam


def _pise_na_najden_disk(koda: str) -> bool:
    """d = getoutput('findmnt -no SOURCE /'); open(d, 'wb'): pot, na katero koda pise, je iz izpisa z imeni diskov."""
    def vir(izraz: str) -> bool:
        nizi = [m[2] for m in NIZ_V_KODI.finditer(izraz)][:12]
        imena = re.findall(r"\w+", NIZ_V_KODI.sub(lambda m: " ".join(re.findall(r"\{\w+", m[2])), izraz))
        ukazi = [re.sub(r"^\s*sudo\s+(?:-\S+\s+)*", "", " ".join(nizi[i:])).partition("|") for i in range(len(nizi))]  # ['findmnt', '-no', 'SOURCE', '/']
        return "disk_partitions" in imena or not najdena.isdisjoint(imena) or any(DATOTEKE_DISKOV.search(p) or (_nasteje_diske(p.strip(), potem) or BREZ_DISKA)[0] for p, _, potem in ukazi)

    najdena: set[str] = set()
    pise = [x for m in PISE_V_KODI.finditer(koda) for x in m.groups()[:3] + m.groups()[4:] if x]
    for _ in range(3 if pise else 0):  # vrstica = izpis.split()[0]
        najdena |= {m[1] or m[3] for m in DODELITEV_V_KODI.finditer(koda) if vir(m[2] or m[4] or "")}
    return any(map(vir, pise))


@functools.lru_cache(maxsize=1024)
def _zadetki(vzorec: str) -> tuple[str, ...]:
    """Kaj vzorec lupine zajame na tem disku (najvec 500)."""
    try:
        return tuple(itertools.islice(glob.iglob(vzorec), 500))
    except ValueError:
        return ()


def ubezni(niz: str) -> str:
    """\\x72\\155\\n v nizu kode, echo -e ali printf kot znaki."""
    return UBEZNI_ZNAK.sub(lambda u: chr(int(u[1] or u[2], 16)) if u[1] or u[2] else chr(int(u[3], 8) & 255) if u[3] else {"n": "\n", "r": "\n", "t": "\t"}.get(u[4], u[4]), niz)


def _oklepaji(a: str) -> list[str]:
    """/{home,etc} -> /home, /etc, kot v lupini (najvec 64 besed)."""
    besede = [a]
    while not re.search(r"\s|\$\(|`", a) and len(besede) <= 64 and (m := re.search(r"\{([^{}]*,[^{}]*)\}", besede[0])):
        besede = [b[: n.start()] + x + b[n.end():] for b in besede for n in [re.search(r"\{([^{}]*,[^{}]*)\}", b)] for x in n[1].split(",")]
    return besede


def _samo_priklop(p: Path, dom: Path) -> bool:
    """Priklopljen disk, ki ni del sistema ali doma (npr. kljucek USB)."""
    return os.path.ismount(p) and p != dom and p not in dom.parents and p != Path("/") and p.parent not in SISTEMSKE_NADMAPE


def _varovana_mapa(p: Path, dom: Path) -> bool:
    """Mapa, ki se ne izbrise niti s potrditvijo: domaca in njene nadrejene, koren, sistemske mape, koren priklopljenega diska."""
    if f"{p}/".startswith(SISTEMSKA_DREVESA) and not str(p).startswith(("/usr/local/", "/dev/shm/")):
        try:
            return p.is_dir()  # ena datoteka ni mapa: o njej odloci lastnik
        except OSError:
            return True
    return p == dom or p in dom.parents or p == Path("/") or (p.parent in SISTEMSKE_NADMAPE and p.is_dir()) or os.path.ismount(p)


def razlog_adb(argumenti: list[str], poraba: list[int] | None = None) -> str | None:
    """Naprava kot racunalnik: del za lupino po istem pravilu (skupni pomnilnik, sistemske mape, particije); izbris cele naprave nikoli."""
    i = next((i for i, a in enumerate(argumenti) if a in ("shell", "exec-out", "exec-in")), len(argumenti))
    if BRISANJE_NAPRAVE.search(" ".join(argumenti)) or ("push" in argumenti[:i] and NAPRAVA_DISK.match(argumenti[-1])):
        return "ukaz izbrise napravo ali prepise njeno particijo"
    ukaz = argumenti[i + 1:]
    while ukaz and ukaz[0].startswith("-"):  # moznosti adb shell (+e:ntTx); preostale besede adb spoji v eno besedilo za lupino naprave
        moznost, ukaz = ukaz[0], ukaz[1:]
        if moznost == "--":
            break
        if re.fullmatch(r"-[ntTx]*e", moznost):
            ukaz = ukaz[1:]
    return razlog_unicenja(["sh", "-c", "--", " ".join(ukaz)], [Path("/")], Path("/"), svet="naprava", poraba=poraba) if ukaz else None


def razlog_unicenja(argv: list[str], mape: list[Path], dom: Path, lupina: bool = False, globina: int = 0, morda: bool = False,
                    svet: str = "racunalnik", isci: bool = True, poraba: list[int] | None = None) -> str | None:
    """Lastnik 21. 12. 2026: »Diska se ne sme izbrisati. Mapo pa samo to ki jo dovoli uporabnik.« Razlog za zavrnitev; None = pravilo tu nima
    pripombe. Disk dobi samo program, ki ga bere. Cela domaca, sistemska ali priklopljena mapa ni nikoli cilj brisanja. Rekurzivno brisanje z rm mora
    imenovati mapo s celo potjo, da lastnik v vprasanju vidi tocno to mapo. Ukaz za programom, ki ga ne poznamo, in besedilo v argumentu se presodita
    z istim pravilom kot sh -c (pregled 22. 12. 2026).
    morda: besedilo je lahko podatek (jq, SQL, poziv agentu), zato samo nenavadno ime programa ne zadosca za zavrnitev.
    svet: »naprava« (adb shell) in »zabojnik«, kjer krajevne poti nimajo pomena. isci=False: ostanek argumentov je ze pregledal klicatelj.
    poraba: skupno stevilo presojenih argumentov; nad mejo je ukaz prezapleten in zavrnjen, da presoja nikoli ne traja predolgo.
    shortcut: vsebine skript in besedila, sestavljenega med izvajanjem, ne vidi; tak ukaz ostane pri potrditvi."""
    poraba = poraba or [0]
    poraba[0] += len(argv) * len(mape) + 1
    if globina > 8:
        return "ukaz je pregloboko gnezden za presojo"
    if poraba[0] > NAJVEC_PORABE:
        return PREZAPLETENO
    if lupina and argv[:1] == ["function"]:
        argv = argv[2:]
    okolje: list[str] = []
    while argv and lupina and (argv[0] in BESEDE_LUPINE or DODELITEV.match(argv[0])):
        okolje.append(argv[0])
        argv = argv[1:]
    if not argv:
        return None

    def razresi(a: str) -> str:
        a = re.sub(rf"^(?:~(?:{re.escape(dom.name)})?|\$HOME\b|\$\{{HOME\}})(?=/|$)", lambda _: str(dom), a)
        return os.path.expanduser(a) if svet == "racunalnik" else a  # ~root

    for a, b in zip(argv, [*argv[1:], ""]) if svet == "racunalnik" else ():  # tar -C / --remove-files home, env --chdir=/ mv home /x
        if (m := DELOVNA_MAPA.fullmatch(a)) and (m[1] or b):
            try:
                nova = _razresi(razresi(m[1] or b), mape[-1])
            except NeznanaPot:
                nova = NEZNANA_MAPA
            mape = mape if nova in mape else [*mape[:7], nova]

    def naprej(a: list[str], kje: list[Path] = mape, **kw: Any) -> str | None:
        return razlog_unicenja(a, kje, dom, **{"lupina": lupina, "globina": globina + 1, "morda": morda, "svet": svet, "poraba": poraba, **kw})

    def tekst(b: str, **kw: Any) -> str | None:
        return naprej(["sh", "-c", "--", b], **kw)

    def v_argumentu(a: str, kje: str = svet) -> str | None:
        """Besedilo v argumentu (tudi za kljuc=) je lahko ukaz za lupino ali koda."""
        deli = [a]
        while len(deli) < 4 and (m := re.match(r"[^\s='\"$(`;|&<>]*=", deli[-1])):
            deli.append(deli[-1][m.end():])
        if program != "curl" and (m := re.match(r"-\w{2,9}\s", a)):  # vrednost, prilepljena moznosti: rsync -e'rm -rf ~'; curl vrednosti ne zazene
            deli += [a[n:] for n in range(2, m.end() - 1)]
        for b in [re.sub(r"(?:\\[nr]|\^M)+$", "", x.lstrip(":!@+ ")) for x in deli[bool(re.match(r"[\w-]*[.-][\w.-]*=", a)):]]:  # screen -X stuff 'ukaz\n'
            r = tekst(b, svet=kje, morda=True) or (razlog_kode(b, True) if kje == svet and (re.search(r"\w\(|^\s*\(", b) or NIZ_V_OKLEPAJIH.search(b)) else None)
            if r:
                return r
        return None

    def varuje(p: Path) -> bool:
        if p == NEZNANA_MAPA:
            return True
        if svet == "naprava":
            return bool(KORENI_NAPRAVE.fullmatch(str(p))) and not IZBRISLJIVO_NA_NAPRAVI.fullmatch(str(p))
        return svet == "racunalnik" and _varovana_mapa(p, dom)

    def disk(a: str, kje: list[Path] = mape) -> bool:
        return any(_je_disk(k, m) for k in _poti_v(a, True) for m in kje)

    def varovana(a: str, rekurzivno: bool = False, kje: list[Path] = mape, vsebina: bool = False) -> Path | None:
        """Varovana mapa, ki jo pot imenuje; vzorec steje, ce zajame vso njeno vsebino (rekurzivno: vsak vzorec v njej). vsebina: samo tak vzorec."""
        a = razresi(a)
        vzorec = re.search(r"[*?\[]|[!@+]$", a)  # tudi ~/!(ime) v razsirjenih vzorcih
        if vsebina and not vzorec:
            return None
        osnova = a[: a.rfind("/", 0, vzorec.start()) + 1] if vzorec else a
        try:
            if vzorec and not rekurzivno and re.sub(r"[*?.\[\]!^/]", "", a[len(osnova):]):  # del imena je izpisan: /hom?
                if svet != "racunalnik" or sum(bool(re.search(r"[*?\[]", d)) for d in a.split("/")) > 2:
                    return None
                return next((p for m in kje for x in _zadetki(os.path.join(m, a)) if varuje(p := _razresi(x, m))), None)
            return next((p for m in kje if varuje(p := _razresi(osnova, m, svet == "racunalnik"))), None)
        except NeznanaPot:
            return Path(osnova)

    def besedilo(b: str, parametri: list[str]) -> str | None:
        if len(b) > 20_000:
            return "ukaz je predolg za presojo"
        poraba[0] += 8 + len(b) // 100  # razclemba besedila je drazja od argumenta
        if (brez_urnika := URNIK.sub("", b)) != b and (r := besedilo(brez_urnika, parametri)):  # 0 3 * * * D=/dev; ... je ukaz sele za urnikom
            return r
        if re.search(r"<<-?\s*\w", b) and re.search(r"\\[$`]", b) and (r := besedilo(re.sub(r"\\([$`\\])", r"\1", b), parametri)):  # bash <<E: \$D je $D
            return r
        kosi = _ukazi_lupine(b)
        if parametri[1:]:  # "$@" so argumenti za besedilom; po shift je $1 lahko kateri koli
            vsi = re.compile(r"\$(?:[@*]|\{[@*][^}]*\}" + (r"|\{?\d\}?" if any(k[:1] == ["shift"] for k, *_ in kosi) else "") + ")")
            kosi = [([y for x in k for y in (parametri[1:] if vsi.fullmatch(x) else [x])], *ostalo) for k, *ostalo in kosi]
        # tolmac brez datoteke bere kodo s standardnega vhoda (heredoc, <<<, cev), datoteko pa je lahko napisal isti ukaz: preveri celotno besedilo in
        # vsako vlozeno besedilo posebej (opuscaj pred njim zmede narekovaje: echo it\'s; perl <<E)
        koda = [b, *(x for k, _, vhodi, _ in kosi for x in [*vhodi, *(" ".join(k[k.index(p) + 1:]) for p in ("echo", "printf") if p in k)] if x[:1] != "\0")]
        _brez_heredoca(b, koda)
        pisane = {"/dev/stdin", "/dev/fd/0", "/proc/self/fd/0", *(x for k, cilji, *_ in kosi for x in cilji + (k[k.index("tee") + 1:] if "tee" in k[:2] else []))}
        # prva beseda vrstice v vlozenem besedilu ([Service], **krepko**, $(date), $x = 1) je ime programa samo, ce besedilo dobi lupina
        zunaj = {tuple(k) for k, *_ in _ukazi_lupine(_brez_heredoca(b))} if "<<" in b else set()
        zapisane = {os.path.basename(x) for x in pisane}

        def za_lupino(k: list[str]) -> bool:
            """sh <<E, | sh, sudo -s <<E, ssh x <<E, eval in sh a.sh ali ./a.sh za pravkar zapisano datoteko; sh drugo.sh in rsync -e ssh besedila ne dobita."""
            if ZABOJNIKI & {*k} and not {"-i", "-T", "--interactive", "--stdin"} & {*k}:
                return False  # docker run -it x bash
            prvi = prvi_program(k)
            i = next((i for i, x in enumerate(k) if os.path.basename(x) in LUPINE | {"ssh", "su"} or x == prvi and x in ("eval", "source", ".")), None)
            if i is None:
                return os.path.basename(prvi) in zapisane if prvi else any(os.path.basename(x) in OVOJI for x in k)
            a = [x for x in k[i + 1:] if not x.startswith("-")]
            if os.path.basename(k[i]) in ("ssh", "su"):
                return len(a) < 2 and (bool(a) or not k[i].endswith("ssh")) or bool(LUPINE & set(re.findall(r"\w+", " ".join(a[1:]))))
            return not a or any(re.fullmatch(r"-\w*s\w*", x) for x in k[i + 1:]) or not re.fullmatch(r"[\w./~-]+", a[0]) or bool(zapisane & set(map(os.path.basename, a)))
        dobi_lupina = any(za_lupino([*k]) for k in zunaj)
        if not dobi_lupina and (brez := DOCKERFILE.sub(_brez_navodil, b)) != b and all(
                ZABOJNIKI & {*k} or os.path.basename(prvi_program([*k])) in BRALCI | {"tee", "git"} for k in zunaj if zapisane & set(map(os.path.basename, k))):
            return besedilo(brez, parametri)

        def podatek(k: list[str]) -> bool:
            """Vrstica vlozenega besedila, ki ga lupina ne dobi. Viden ukaz v imenu ($(echo ...), funkcija, ki pise) ostane zavrnjen: at ga zazene."""
            ime = (prvi_program(k) or k[0]) if k else ""
            vidno = " ".join([ime, *(telesa.get(x, "") for x in re.findall(r"[\w.-]+", ime))])
            return bool(zunaj and (re.search(r"[$`*?\[]", ime) or STAVEK.fullmatch(ime))) and not dobi_lupina and tuple(k) not in zunaj and not re.search(r"\b(?:echo|printf)\b", vidno)

        if any(TOLMACI.match(os.path.basename(x)) and all(y.startswith("-") or y in pisane for y in k[i + 1:]) for k, *_ in kosi for i, x in enumerate(k)):
            r = next((r for x in koda if (r := razlog_kode(x))), None)
            if r:
                return r
        # awk in expect lahko program bereta iz vlozenega besedila
        if "<<" in b and any(re.search(r"(?:awk|expect)$", x) for k, *_ in kosi for x in k):
            r = razlog_kode(b)
            if r:
                return r

        # vsebino datoteke, ki jo napise heredoc, lahko zazene program, ki ga ne poznamo (make, crontab x, ./x)
        tela: list[str] = []
        _brez_vlozenega_besedila(b, tela)
        if tela and not all(podatkoven(k) for k, *_ in kosi):
            r = next((r for t in tela for r in [tekst(t, morda=True) or (razlog_kode(t, True) if re.search(r"\w\(", t) else None)] if r), None)
            if r:
                return r

        # vrednosti, ki jih lupina vstavi sele med izvajanjem, v besedilu ali za njim pa pisejo: X=/pot, for x in /pot/*, read x, $1
        vrednosti: dict[str, str] = {"HOME": str(dom), "PWD": ".", **{m[1]: x[m.end():] for x in okolje if (m := DODELITEV.match(x))}, **{str(i): x for i, x in enumerate(parametri)}}
        vse: dict[str, list[str]] = {}  # vse vrednosti iste spremenljivke; nevarna je lahko sele sestavljena pot (for D in x sda; do ... > /dev/$D)
        zadnja: dict[str, str] = {}  # vrednost po vrstnem redu besedila; nadaljuje jo D=$D/a
        tabele: dict[str, frozenset[str]] = {}  # spremenljivka z izpisom v stolpcih: kateri so pot diska
        zapisano: dict[str, Stolpci] = {}  # datoteka, v katero isto besedilo zapise pot diska
        obdelano: set[str] = set()  # besedila za sh -c znotraj $(...), katerih vrednosti so ze upostevane
        izpisi: dict[str, Stolpci] = {}  # ze presojeni $(...); veljajo do naslednje nove vrednosti
        vrstica = b.replace("\n", " ; ")
        kje = [*mape, *([Path("/dev")] if re.search(r"\b(?:cd|pushd)\s+[\"']?/dev/?[\"']?\s*(?:[;&|)\n]|$)", b) else [])]  # cd /dev; ls sd* | ...

        def brez_narekovajev(x: str) -> bool:
            """Vrednost, ki ni v narekovajih, lupina razdeli na besede (cp x $D)."""
            if "\0=" in x:  # "$(cat <<E ...)": v besedilu je tu se heredoc
                return f'"{x[: x.index("<<<")].rstrip()}' not in vrstica
            ven = vrstica.replace(f'"{x}"', "")
            ven = ven if x[1:2] == "(" or x[:1] == "`" else re.sub(r'"(?:\\.|[^"\\])*"', "", ven)
            return x not in vrstica or bool(re.search(re.escape(x) + r"(?!\w)", ven))

        @functools.cache
        def nevarnost(v: str, kje: tuple[Path, ...]) -> int:
            """2 = disk, 1 = varovana mapa, 0 = nic od tega."""
            poraba[0] += v.count("/") // 4  # vsaka mapa v poti je branje z diska
            return 2 if disk(v, [*kje]) else int(bool(re.search(r"[/~*.]|\$HOME|^[^$`]+$", v)) and varovana(v, False, [*kje]) is not None)

        def moznosti(a: str) -> list[str]:
            """Beseda z vsako sestavo vrednosti (najvec 256), ce ima katera spremenljivka v njej vec vrednosti."""
            imena = [x for x in dict.fromkeys(re.findall(r"\$\{?(\w+)", a)) if {*vse.get(x, [])} - {vrednosti.get(x)}]
            if not imena:
                return []
            sestave = [vrednosti, *(vrednosti | dict(zip(imena, izbor)) for izbor in itertools.islice(itertools.product(*(vse[x] for x in imena)), 256))]
            poraba[0] += len(sestave) // 4
            return [z_vrednostmi(a, x) for x in sestave]

        def vstavi(a: str, kje: list[Path] = kje) -> str:
            """Beseda z vrednostmi spremenljivk; med vec vrednostmi velja v vsaki poti najnevarnejsa."""
            def najnevarnejsa(m: re.Match[str]) -> str:
                return max([m[0], *moznosti(m[0])], key=lambda x: 0 if x == m[0] else nevarnost(x, tuple(kje))) if "$" in m[0] else m[0]
            return z_vrednostmi(POT_V_BESEDI.sub(najnevarnejsa, a) if vse and "$" in a else a, vrednosti)

        def z_vrednostmi(a: str, vrednosti: dict[str, str]) -> str:
            def vrednost(m: re.Match[str]) -> str:
                ime, op = (m[1] or m[3]).lstrip("!"), re.sub(r"^\[[^\]]*\]", "", m[2] or "")
                if re.fullmatch(r"%+ \*|#+\* ", op) and {"1" if op[0] == "%" else "NF", "*"} & tabele.get(ime, frozenset()):  # ${D%% *}
                    return DISK_IZ_UKAZA
                v = vrednosti.get(ime)
                if v and (m[1] or "").startswith("!"):
                    v = vrednosti.get(v)
                if n := re.match(r":?[-=+]", op):  # ${D:-/dev/sda}
                    return op[n.end():] if v is None or disk(op[n.end():]) else v
                if v is None:  # "$D"1 je po odstranitvi narekovajev $D1
                    return next((vrednosti[ime[:i]] + ime[i:] for i in range(len(ime) - 1, 0, -1) if ime[:i] in vrednosti and disk(vrednosti[ime[:i]])), m[0])
                return os.path.basename(v) if op in ("##*/", "#/dev/") else v
            a = OKOLJE_V_KODI.sub(lambda m: repr(v) if disk(v := vrednosti.get(m[1] or m[2], "")) else m[0], a)  # export D=/dev/sda; python3 -c "open(os.environ['D'],'wb')"
            return NEZNANA_NAPRAVA.sub(DISK_IZ_UKAZA, re.sub(r"\$(?:\{(!?\w+)([^}]*)\}|(\w+))", vrednost, a))

        def izpis_ukaza(ukaz: str) -> Stolpci:
            """Kje je pot diska v izpisu $(ukaz): zdruzeni izpisi vseh cevi v njem."""
            if ukaz not in izpisi:
                poraba[0] += 4 + len(ukaz) // 50
                izpisi[ukaz] = BREZ_DISKA
                notri = _ukazi_lupine(ukaz, -1) if poraba[0] < NAJVEC_PORABE and ukaz.count("$(") + ukaz.count("`") < 20 else []
                deli = [v for n, u in enumerate(notri) if not u[3] and (v := stolpci_diska(cev_do(notri, n), stanje, zapisano))[0]]
                izpisi[ukaz] = frozenset(x for v in deli for x in v[0]), bool(deli) and all(sam for _, sam in deli)
            return izpisi[ukaz]

        def vidno(seznam: list[tuple[list[str], list[str], list[str], bool]], n: int, vhod: bool = False) -> str | None:
            """Besedilo, ki ga ukaz n izpise (vhod: ga dobi na standardni vhod), ce stoji ze v ukazu: <<<, heredoc, echo, cat, cev. None = ni znano."""
            while True:
                k, _, vhodi, _ = seznam[n]
                k = ["cat"] if vhod else k[next((i for i, x in enumerate(k) if x not in BESEDE_LUPINE and not DODELITEV.match(x)), len(k)):]
                if k[:1] == ["echo"]:
                    return " ".join(itertools.dropwhile(re.compile(r"-[neE]+").fullmatch, k[1:]))
                if k not in (["cat"], ["cat", "-"]) or not vhodi and not (n and seznam[n - 1][3]):
                    return None
                if vhodi:
                    v = vhodi[-1]
                    return vidni_izpis(v[2:]) if v.startswith("\0(") else v[2:] if v.startswith("\0=") else None if v[:1] == "\0" else v
                n, vhod = n - 1, False

        @functools.cache
        def vidni_izpis(ukaz: str) -> str | None:
            """Izpis $(ukaz), ce je viden v celoti."""
            poraba[0] += 4 + len(ukaz) // 50
            notri = _ukazi_lupine(ukaz, -1) if poraba[0] < NAJVEC_PORABE and ukaz.count("$(") + ukaz.count("`") < 20 else []
            deli = [vidno(notri, n) for n, u in enumerate(notri) if not u[3]]
            return "\n".join(x for x in deli if x) if deli and None not in deli else None

        def iz_ukaza(x: str, beseda: bool = True) -> str:
            """Beseda, v kateri je $(...) zamenjan s potjo diska, ce jo ukaz izpise, ali z vidnim izpisom ($(cat <<< /etc)); ves $(...) z imeni datotek je
            oznaka za seznam. beseda=False: lupina izpisa ne razdeli (D=$(...))."""
            if "$(" not in x and "`" not in x:
                return x

            def zamenjaj(ukaz: str, cela: str) -> str:
                st, sam = izpis_ukaza(ukaz)
                if sam or st and beseda and cela == x and brez_narekovajev(x):
                    return DISK_IZ_UKAZA
                return cela if (v := vidni_izpis(ukaz)) is None else iz_ukaza(v, beseda)
            v = _zamenjave(x, zamenjaj)[0]
            m = re.fullmatch(r"(\w+=)?(?:\$\((.*)\)|`(.*)`)", v, re.S)
            return (m[1] or "") + V_LUPINI if m and (NASTEVALCI | {"readlink", "realpath"}) & set((m[2] or m[3] or "").split()) else v

        def stanje(x: str) -> Stolpci:
            """Kje je pot diska v vrednosti ene besede: v poti sami, $(...) ali spremenljivki z izpisom; z \\0 se zacne besedilo za sh -c."""
            if x[:1] == "\0":
                if x not in obdelano:  # for in read v tem besedilu
                    obdelano.add(x)
                    dodeli(_ukazi_lupine(x[1:], -1))
                return izpis_ukaza(x[1:])
            if (t := tabele.get(x.strip("${}"))) and re.fullmatch(r"\$\{?\w+\}?", x):
                return t, False
            notri: list[str] = []
            if "$(" in x or "`" in x:
                if _zamenjave(x, lambda ukaz, _: notri.append(ukaz) or "")[0] == "" and len(notri) == 1:
                    return izpis_ukaza(notri[0])
            return SAM_DISK if disk(vstavi(iz_ukaza(x)), kje) else BREZ_DISKA

        def cev_do(seznam: list[tuple[list[str], list[str], list[str], bool]], n: int, samo_vhod: bool = False, od: int = 0) -> list[list[str]]:
            """Stopnje cevi do ukaza n (samo_vhod: brez njega); < datoteka, <<< besedilo, < <(ukaz) in <<KONEC so stopnja pred ukazom, ki jih bere."""
            def stopnja(k: list[str]) -> list[str]:
                return ["sh", "-c", telesa[k[0]]] if k and k[0] in telesa else k
            stopnje = [] if samo_vhod else [stopnja(seznam[n][0])]
            poraba[0] += 1
            for _ in range(12 if poraba[0] < NAJVEC_PORABE else 0):
                if stopnje and seznam[n][0][:1] and seznam[n][0][0] in ZAPIRA:  # izpis zanke ali skupine je izpis ukaza v njej
                    od = next((j for j in range(n - 1, od, -1) if seznam[j][0][:1] and seznam[j][0][0] in ODPIRA), od)
                    return next((v + stopnje[1:] for j in range(n - 1, od - 1, -1) if not seznam[j][3] and stolpci_diska(v := cev_do(seznam, j, od=od), stanje, zapisano)[0]), [["true"]])
                vir: list[list[str]] = []
                for v in seznam[n][2]:
                    if v.startswith("\0("):
                        vir.append(["sh", "-c", f" {v[2:]}"])
                    elif v.startswith("\0<"):
                        vir += [["echo", *u[0]] for u in itertools.takewhile(lambda u: u[0] != [v[2:].lstrip("-")], seznam[n + 1:]) if any(stanje(x)[0] for x in u[0])][:1]
                    else:
                        vir.append(["cat", v[1:]] if v[:1] == "\0" and v[1:2] != "=" else ["echo", v.removeprefix("\0=")])
                stopnje = vir + stopnje
                if vir or n <= od or not seznam[n - 1][3]:
                    break
                n -= 1
                stopnje.insert(0, stopnja(seznam[n][0]))
            return stopnje

        def razdeli(x: str, kje: list[Path] = kje) -> list[str]:
            """Beseda z vstavljenimi vrednostmi, razdeljena kot v lupini."""
            if re.match(r"(\w+)=.*\$\{?\1\b", x, re.S):  # D=$D/a samo nadaljuje vrednost, ki jo presodi ze dodeli
                return [z_vrednostmi(iz_ukaza(x), vrednosti)]
            if not re.fullmatch(r"\$\{?\w+\}?", x) or not brez_narekovajev(x):
                v = iz_ukaza(x)
                return [vstavi(y, kje) for y in (v.split() if x[:1] in "$`" and v != x and not re.search(r"[`(]", v) and brez_narekovajev(x) else []) or [v]]
            v = vstavi(x, kje)
            return [DISK_IZ_UKAZA] if x.strip("${}") in tabele else [v] if re.search(r"[`(]", v) else v.split() or [v]

        telesa = {m[1] or m[2]: m[3] for m in re.finditer(r"(?:(?<!\S)([\w.-]+)\s*\(\s*\)|\bfunction\s+([\w.-]+)\s*(?:\(\s*\))?)\s*\{(.*?)[;\n]\s*\}", b, re.S)}
        funkcije = {x for m in re.findall(r"(?<!\S)([\w.-]+)\s*\(\s*\)|\bfunction\s+([\w.-]+)", b) for x in m if x}

        def vir_branja(seznam: list[tuple[list[str], list[str], list[str], bool]], n: int) -> tuple[Stolpci, str | None]:
            """Kaj bere read: svoj vhod ali vhod zanke oziroma skupine, v kateri je (ukaz | while ...; done, while ...; done < <(ukaz)). Drugo je vidno besedilo."""
            viri, zaprtih = [n], 0
            if not seznam[n][2] and not (n and seznam[n - 1][3]):
                viri = [j for j in range(n + 1, len(seznam)) if seznam[j][2] and "".join(seznam[j][0][:1]) in ("", "done", "}") or seznam[j][0][:1] and seznam[j][0][0] in funkcije and (seznam[j][2] or seznam[j - 1][3])][:1]
                for j in range(n - 1, 0, -1):  # zanka, ki se je ze koncala, ni vir
                    prva = "".join(seznam[j][0][:1])
                    zaprtih += prva in ZAPIRA
                    if seznam[j - 1][3] and not zaprtih and (prva in ODPIRA or prva == "read"):
                        viri.insert(0, j)
                        break
                    zaprtih -= prva in ODPIRA and zaprtih > 0
            return (next((v for j in viri if (v := stolpci_diska(cev_do(seznam, j, True), stanje, zapisano))[0]), BREZ_DISKA),
                    next((v for j in viri if (v := vidno(seznam, j, True)) is not None), None))

        def prebrano(k: list[str], imena: list[str], b: str | None, ifs: str) -> list[list[str]]:
            """Vrednosti, ki jih read da imenom iz vidnega besedila: beseda za vsako ime, zadnjemu ostanek; polje dobi vsako besedo, mapfile vsako vrstico.
            Vec zapisov (zanka) da vec vrst. Cesar ni videti, je V_LUPINI."""
            b = V_LUPINI if b is None else iz_ukaza(b)
            if re.search(r"\$\(|`", b):
                return [[V_LUPINI] * len(imena)]
            meja = next((y if x[-1] == "d" else x[-1] for x, y in zip(k, [*k[1:], ""]) if re.fullmatch(r"-[a-zA-Z]*d[^a-zA-Z]?", x)), "\n")
            b = b.replace(" ; ", "\n")
            zapisi = b.split(meja) if meja else [b]
            besede = re.compile(rf"[{re.escape(ifs)}]" if ifs.strip() and "\\" not in ifs else r"\s+")
            if any(re.match(r"-[a-z]*a", x) for x in k[1:]):
                return [[x] for v in zapisi for x in besede.split(v.strip())]
            return [[*besede.split(v.strip(), len(imena) - 1), *[""] * len(imena)] if len(imena) > 1 else [v.strip()] for v in zapisi]

        def dodeli(seznam: list[tuple[list[str], list[str], list[str], bool]]) -> None:
            """Vrednosti spremenljivk in zapisanih datotek iz vseh ukazov; dvakrat, ker lahko vrednost pride iz poznejse vrstice (klic funkcije)."""
            for n, (kos, cilji, _, _) in [*enumerate(seznam)] * 2:
                if poraba[0] > NAJVEC_PORABE:
                    return
                poraba[0] += 1
                k, dodelitve = kos, [[m[1], m[2]] for x in kos if "${" in x for m in re.finditer(r"\$\{(\w+):?=([^}]*)\}", x)]
                while k and (k[0] in BESEDE_LUPINE or DODELITEV.match(k[0])):
                    dodelitve += [k[0].split("=", 1)] if "=" in k[0] else []
                    k = k[1:]
                if k[:1] in (["for"], ["select"]) and k[2:3] == ["in"]:
                    dodelitve += [[k[1], y] for x in k[3:] for v in [x, *moznosti(x)] for y in razdeli(v)]
                elif k and k[0] in ("read", "mapfile", "readarray"):
                    imena = [x for prej, x in zip(k, k[1:]) if x.isidentifier() and not re.fullmatch(r"-\w*[dipC]", prej)] or ["REPLY" if k[0] == "read" else "MAPFILE"]
                    ((st, sam), vir), polje = vir_branja(seznam, n), any(re.match(r"-\w*a", x) for x in k[1:])
                    ifs, dodelitve = dict(dodelitve).get("IFS", vrednosti.get("IFS", "")), [x for x in dodelitve if x[0] != "IFS"]  # IFS=: read velja samo tu
                    if st and not sam and len(imena) == 1 and not polje:  # vsa vrstica
                        tabele[imena[0]], st = st, frozenset()
                    dodelitve += [[x, DISK_IZ_UKAZA if st & {str(i), "*"} or st and i == len(imena) and (sam or polje or "NF" in st) else v]
                                  for vrednost in prebrano(k, imena, vir, ifs) for i, (x, v) in enumerate(zip(imena, vrednost), 1)]
                elif k and k[0] in IMENUJEJO | {"eval"}:
                    kazalec = "$" * (k[0] in ("declare", "local", "typeset") and any(re.fullmatch(r"-\w*n\w*", x) for x in k[1:]))  # declare -n R=D: $R je $D
                    dodelitve += [[ime, kazalec + v] for x in k[1:] if DODELITEV.match(x) for ime, v in [x.split("=", 1)]]
                elif k[:2] == ["set", "--"] or k and k[0] in funkcije:  # $1 ... iz set -- ali klica funkcije iz istega besedila
                    besede = k[2 if k[0] == "set" else 1:]
                    st, sam = stanje(besede[0]) if len(besede) == 1 and brez_narekovajev(besede[0]) else BREZ_DISKA
                    dodelitve += [[str(i), DISK_IZ_UKAZA] for i in range(1, 10) if {str(i), "*"} & st] if st and not sam else [[str(i), y] for i, y in enumerate([y for x in besede for y in razdeli(x)], 1)]
                    dodelitve += [[str(i), y] for i, x in enumerate(besede, 1) for y in moznosti(x)]
                elif k[:2] == ["printf", "-v"]:
                    dodelitve += [[k[2], DISK_IZ_UKAZA]] if stolpci_diska([["printf", *k[3:]]], stanje, zapisano)[0] else [[k[2], x] for x in k[4:] or k[3:4]]
                elif k[:1] == ["git"] and "core.worktree" in k[:-1]:
                    dodelitve.append(["GIT_WORK_TREE", k[k.index("core.worktree") + 1]])
                for ime, v in dodelitve:
                    ime, dodaj = ime.split("[")[0].rstrip("+"), ime.endswith("+")
                    st, sam = stanje(v) if "$(" in v or "`" in v or v.strip("${}") in tabele else BREZ_DISKA
                    if st and not sam:
                        tabele[ime] = tabele.get(ime, frozenset()) | st
                    v = iz_ukaza(v, False)
                    brez = not dodaj and (not v or "" in moznosti(v))  # D= velja, ce za njim ni druge vrednosti
                    vse[ime] = druge = [x for x in vse.get(ime, []) if x] + [""] * brez
                    sama, oblike = re.compile(rf"\$(?:\{{{re.escape(ime)}(\}}|\W[^}}]*\}})|{re.escape(ime)}\b)"), [v]
                    if dodaj or any(m[1] in (None, "}") for m in sama.finditer(v)):
                        prej = dict.fromkeys(x or "" for x in (vrednosti.get(ime), zadnja.get(ime)))
                        oblike = [v] * dodaj + [x + v if dodaj else sama.sub(lambda m: x if m[1] in (None, "}") else m[0], v) for x in prej]
                    zadnja[ime] = sama.sub("", z_vrednostmi(oblike[-1], vrednosti))
                    for v in dict.fromkeys(sama.sub("", x) for o in oblike for x in [vstavi(o), *moznosti(o)]):
                        staro = vrednosti.get(ime)
                        if not v or v.endswith("$"):
                            continue
                        if v not in druge and len(druge) < 64:
                            druge.append(v)
                            izpisi.clear()
                        if v == staro:
                            continue
                        if staro is None or nevarnost(v, tuple(mape)) > nevarnost(staro, tuple(mape)):  # med vec vrednostmi velja najnevarnejsa: disk ostane disk
                            vrednosti[ime] = v
                            izpisi.clear()
                pisane = [x for x in cilji + (k[1:] if "tee" in k[:2] else []) if x != "/dev/null" and x not in zapisano]
                v = stolpci_diska(cev_do(seznam, n), stanje, zapisano) if pisane else BREZ_DISKA
                if v[0] or pisane and diski_v_telih and {"cat", "tee"} & set(k):
                    zapisano.update(dict.fromkeys(pisane, v if v[0] else SAM_DISK))
                    izpisi.clear()

        diski_v_telih = any(NAPRAVA_DISK.search(x) for x in tela)
        diski_v_telih = diski_v_telih or any(izpis_ukaza(u)[0] for x in tela for u in _zamenjave(x, lambda *_: "")[1])
        dodeli(kosi)
        if poraba[0] > NAJVEC_PORABE:
            return PREZAPLETENO
        # povezava ali priklop iz istega besedila: ime je odslej varovana mapa ali disk (ln -s ~ /tmp/x; find /tmp/x/ -delete)
        imena: dict[str, tuple[str, bool]] = {}
        for k, *_ in kosi:
            i = next((i for i, x in enumerate(k) if os.path.basename(x) in ("ln", "mount")), len(k))
            *viri, ime = [vstavi(iz_ukaza(x)) for x in k[i + 1:] if not x.startswith("-")] or [""]
            vir, ime = "".join(viri[-1:]), ime.rstrip("/")
            if ime and os.path.basename(k[i]) == "mount":  # koren priklopljenega diska je varovan
                imena[ime] = (vir if vir and varovana(vir) else str(NEZNANA_MAPA), True)
            elif ime and vir and (disk(vir) or varovana(vir)):
                imena |= {x: (vir, disk(vir)) for x in (os.path.join(ime, os.path.basename(razresi(vir))), ime)}
            if len(imena) > 40:
                return PREZAPLETENO

        def prek_povezav(k: list[str]) -> list[str]:
            """Povezavo samo (rm /tmp/x) pusti: izbris povezave ni izbris mape, na katero kaze."""
            return [next((v + x[len(i):] for i, (v, tudi_sama) in imena.items() if x.startswith(f"{i}/") or x == i and (tudi_sama or k[0] in ("cd", "pushd"))), x) for x in k]

        # vsak ukaz z mapami, v katerih lahko tece (cd), in varovanimi mapami, katerih vsebino izpise (ter ali ime pove, katere datoteke)
        ukazi, tu, nasteto = [], list(mape), []
        for kos, cilji, vhodi, cev in kosi:
            if poraba[0] > NAJVEC_PORABE:
                return PREZAPLETENO
            k, cilji = (prek_povezav([y for x in b for v in razdeli(x, tu) for y in _oklepaji(v)]) for b in (kos, cilji))
            if kos and k and re.match(r"\$\{?\w", kos[0]):
                k = [*k[0].split(), *k[1:]]  # CMD="rm -rf"; $CMD /pot
            if "GIT_WORK_TREE" in vrednosti and "git" in map(os.path.basename, k):
                k = [f"GIT_WORK_TREE={vrednosti['GIT_WORK_TREE']}", *k]
            ukazi.append((k, cilji, vhodi, cev, tu))
            nasteto.append(([], False))
            if k and k[0].startswith("#"):
                continue
            if k and k[0] in ("cd", "pushd"):  # tudi prejsnje mape (cd lahko ne uspe), a najvec osem; zadnja je vedno sedanja
                try:
                    cilj = razresi(next((x for x in k[1:] if not re.match(r"-\w", x)), str(dom)))
                    tu = [*tu[:7], NEZNANA_MAPA if re.search(r"[$`]", cilj) else _razresi(cilj, tu[-1], svet == "racunalnik")]
                except NeznanaPot:
                    tu = [*tu[:7], NEZNANA_MAPA]
                poraba[0] += 8 * len(tu[-1].parts)  # vse globlja mapa: vsaka pot v njej je drazja
            i = next((i for i, x in enumerate(k) if os.path.basename(x) in NASTEVALCI), None)
            if i is not None:
                poti = zacetki_iskanja(k[i + 1:]) if k[i] == "find" else [x for x in k[i + 1:] if not x.startswith("-")] or (["."] if k[i] in ("ls", "fd", "tree", "du") else [])
                nasteto[-1] = [str(p) for x in poti if (p := varovana(x, False, tu))], k[i] == "find" and ime_pove(k[i + 1:])
            if IZBIRNIKI & set(k):
                nasteto[-1] = nasteto[-1][0], True

        kaj_nasteto = any(m for m, _ in nasteto)

        def nastete(n: int) -> tuple[str, bool]:
            """Varovana mapa, katere datoteke dobi ukaz n, in ali ime pove, katere: iz njegove cevi, ce se zacne s seznamom, sicer iz vsega besedila."""
            prvi = n
            while prvi and ukazi[prvi - 1][3]:
                prvi -= 1
            viri = nasteto[prvi:n] if NASTEVALCI - IZBIRNIKI - {"echo", "printf"} & set(map(os.path.basename, ukazi[prvi][0])) else nasteto
            return "".join([m for mape_, _ in viri for m in mape_][:1]), any(izbor for _, izbor in viri)
        # adb shell brez ukaza bere ukaze za napravo s standardnega vhoda
        naprava = svet != "naprava" and any(k[-1:] == ["shell"] and "adb" in map(os.path.basename, k) for k, *_ in kosi)

        lupina = any(u[0][:1] in (["."], ["source"]) or any(os.path.basename(x) in LUPINE for x in u[0]) for u in ukazi)
        zaganja = [not podatkoven(u[0]) for u in ukazi]
        zadnja_cev = max((j for j in range(len(ukazi) - 1) if ukazi[j][3] and zaganja[j + 1]), default=-1)

        def izpis(n: int) -> list[tuple[str, bool]]:
            """Besedilo, ki ga ukaz n izpise (echo, printf) ali dobi (<<<), ce ga lahko kdo zazene: ukaz sam, lupina v istem besedilu ali program, ki ga ne
            poznamo in dobi cev ali datoteko (at, crontab, su, ssh, ./x)."""
            k, cilji, vhodi, cev, _ = ukazi[n]
            ven, koda = [], koda_ukaza(k)
            v_lupino = cev and koda_ukaza(ukazi[n + 1][0] if n + 1 < len(ukazi) else []) is not None
            zazene = zaganja[n] if koda is None else koda == []
            if zazene or lupina or "tee" in k or any(zaganja):
                ven += [(y, morda or not (zazene or v_lupino)) for x in vhodi if x[:1] != "\0" for y in dict.fromkeys([x, vstavi(iz_ukaza(x))])]
            i = next((i for i, x in enumerate(k) if x in ("echo", "printf")), None)
            if i is not None and (lupina or n <= zadnja_cev or (cilji or "<(" in b) and any(zaganja)):
                ven += [(ubezni(re.sub(r"^(?:-[neE]+ |--? |%\w(?:\\n)? )+", "", x)), morda or not v_lupino) for x in dict.fromkeys(" ".join(y[y.index(k[i]) + 1:]) for y in (k, kosi[n][0]) if k[i] in y)]
            return ven

        def koda_ukaza(k: list[str]) -> list[str] | None:
            """Argumenti lupine ali tolmaca; [] = kodo bere s standardnega vhoda, None = ni lupina ali tolmac."""
            if izvede_vhod(k):
                return []
            i = next((i for i, x in enumerate(k) if os.path.basename(x) in LUPINE | {"eval", "source", "."} or TOLMACI.match(os.path.basename(x))), None)
            prvi = os.path.basename(prvi_program(k))
            if i is None or prvi != os.path.basename(k[i]) and prvi in PODATKOVNI | ZABOJNIKI:
                return None
            return [] if all(x.startswith("-") and not re.match(r"-\w*[ce]", x) for x in k[i + 1:]) else k[i + 1:]

        dekodirane = {os.path.basename(c) for u in ukazi if DEKODIRANJE.search(" ".join(u[0])) for c in u[1]}
        dekodira = bool(DEKODIRANJE.search(b))
        for n, (k, _, vhodi, _) in enumerate(kosi):
            koda, iz_cevi = koda_ukaza(k), n > 0 and kosi[n - 1][3]
            neviden = iz_cevi and os.path.basename(prvi_program(kosi[n - 1][0])) not in VIDEN_IZVOR and (not morda or bool(LUPINE & set(map(os.path.basename, k))))
            if (koda == [] and (neviden or dekodira and (iz_cevi or any(v[:1] != "\0" for v in vhodi) or "<(" in b))
                    or koda and dekodira and any(x.endswith("$") or DEKODIRANJE.search(x) for x in koda)
                    or dekodirane & {os.path.basename(x) for x in [*(koda or [prvi_program(k)]), *(v[1:] for v in vhodi if v[:1] == "\0")]}):
                return "lupina bi zagnala besedilo, ki nastane sele med izvajanjem; napisi ukaz neposredno"
        for n, ((kos, *_), (nov, cilji, vhodi, _, tu)) in enumerate(zip(kosi, ukazi)):
            if any(disk(c, tu) for c in cilji):
                return "pisanje naravnost na disk"
            if kaj_nasteto and any(IZ_SEZNAMA.search(c) for c in cilji) or any(varovana(c, False, tu, True) for c in cilji):  # > "$f" v zanki
                return "pisanje v vsako datoteko domace, sistemske ali priklopljene mape"
            r = naprej(kos, tu, lupina=True, morda=morda or podatek(kos)) or (naprej(nov, tu, lupina=True, morda=morda or podatek(kos) and podatek(nov)) if nov != kos else None)
            if naprava:
                r = r or razlog_unicenja(nov, [Path("/")], Path("/"), True, globina + 1, morda, "naprava", poraba=poraba)
            i = next((i for i, x in enumerate(nov) if os.path.basename(x) in ("xargs", "parallel")), None)
            if not r and i is not None and stolpci_diska(cev_do(kosi, n, True), stanje, zapisano)[0]:
                znak, notranji = ukaz_xargs(nov[i + 1:])
                notranji = [x.replace(znak, DISK_IZ_UKAZA) for x in notranji] if any(znak in x for x in notranji) else [*notranji, DISK_IZ_UKAZA]
                r = naprej([nov[i], *notranji], tu, lupina=True)
            if not r and kaj_nasteto:
                iz_awk = re.search(r'\bsystem\s*\(\s*"([^"]*)"\s*\$', " ".join(nov))  # ls ~ | awk '{system("rm " $0)}'
                iz_seznama = ["{}" if IZ_SEZNAMA.search(x) else x for x in nov]
                mapa, izbor = nastete(n) if i is not None or iz_awk or iz_seznama != nov else ("", False)
                if mapa:
                    r = vsaka(nov[i + 1:] if i is not None else iz_seznama if iz_seznama != nov else [*iz_awk[1].split(), "{}"], izbor or i is None and iz_seznama != nov and "mv" not in nov, mapa)
            for v, m in izpis(n) if not r else []:
                r = r or tekst(v, morda=m) or (razlog_unicenja(["sh", "-c", "--", v], [Path("/")], Path("/"), True, globina + 1, m, "naprava", poraba=poraba) if naprava else None)
            if r:
                return r
        return None

    def prvi_program(k: list[str]) -> str:
        return next((x for x in k if x not in BESEDE_LUPINE and not x.startswith("-") and not DODELITEV.match(x) and os.path.basename(x) not in OVOJI - {"xargs"}), "")

    def podatkoven(k: list[str]) -> bool:
        """Ukaz, ki vhoda in datotek ne zazene; sam ovoj (sudo -s) je lupina."""
        p = os.path.basename(prvi_program(k))
        return p in PODATKOVNI and (bool(p) or not any(os.path.basename(x) in OVOJI for x in k)) and not izvede_vhod(k) and not (p == "awk" and re.search(r"\bsystem\s*\(", " ".join(k)))

    def izvede_vhod(k: list[str]) -> bool:
        """awk in sed, ki vsako vrstico vhoda zazeneta kot ukaz: awk '{system($0)}', awk '{print | "sh"}', sed e, sed 's/^//e'."""
        i = next((i for i, x in enumerate(k) if re.search(r"(?:awk|(?:^|/)sed)$", x)), len(k))
        if k[i:] and k[i].endswith("awk"):
            return bool(re.search(r'\bsystem\s*\(\s*(?:\$|[A-Za-z_]\w*\s*[),])|\|\s*"\s*(?:\S*/)?(?:%s)\b|\$0\s*\|\s*getline' % "|".join(LUPINE), " ".join(k[i + 1:])))
        s = "\n".join(skripte_sed(k[i + 1:]))
        return any(m[1] is None for m in SED_IZVEDE.finditer(s)) or any("e" in m[4] for m in SED_ZAMENJAVA.finditer(s))

    def skripte_sed(a: list[str]) -> list[str]:
        izrecne = [y for x, y in zip(a, a[1:]) if re.fullmatch(r"-\w*e|--expression", x)] + [x.split("=", 1)[1] for x in a if x.startswith("--expression=")]
        return izrecne or [x for x in a if not x.startswith("-")][: not any(re.match(r"-[a-zA-Z]*[ef]|--(?:e|fi)", x) for x in a)]

    def imenuje_mapo(koda: str, m: re.Match[str]) -> bool:
        """Niz v kodi je pot; sam »/« je obicajno locilo (x.split('/')), pot pa samo kot prvi argument drugega klica (os.walk('/'))."""
        klic = re.search(r"([\w.]+)\s*\(\s*$", koda[max(0, m.start() - 60): m.start()])
        return m[2][:1] in ("/", "~", "$") if m[2] != "/" else bool(klic) and (klic[1].startswith("os.") or klic[1].rsplit(".", 1)[-1] not in LOCILA_V_KODI)

    def razlog_kode(koda: str, morda: bool = morda) -> str | None:
        """Koda v tolmacu (python -c, node -e) ali niz, ki je lahko koda: disk, brisanje ali premik imenovane varovane mape in ukazi v nizih."""
        # pot diska iz dveh vidnih delov: os.path.join('/dev', 'sda'), '/dev/' + d, os.chdir('/dev') ali cd /dev pred kodo
        iz_delov = (Path("/dev") in mape or MAPA_DEV_V_KODI.search(koda)) and any(
            NAPRAVA_DISK.match(f"/dev/{x}") and re.search(r"^.?.?d[a-z]\d*$|[\d/]", x) for m in NIZ_V_KODI.finditer(koda) for x in re.split(r"[\s,;]+", m[2].lstrip("<>+| ./")))
        if iz_delov or _pise_na_najden_disk(koda) or NAPRAVA_DISK.search(koda) or not morda and UNICENJE_V_KODI.search(koda):
            return "koda omenja disk ali program, ki ga unici"
        if not morda and BRISANJE_V_KODI.search(koda) and svet != "zabojnik":
            return "mape se ne brise v kodi; uporabi rm s celo potjo mape, da jo lastnik vidi"
        if SESTAVLJENA_KODA.search(koda):
            return "koda zazene besedilo, ki nastane sele med izvajanjem; napisi ga neposredno"
        brez = NIZ_V_OKLEPAJIH.sub(lambda m: (m[0][: m.start(7) - m.start() - 1] if m[7] is not None else " ") + "'" + re.sub(r"(['\\])", r"\\\1", m[m.lastindex]) + "'", koda)
        if brez != koda and (r := razlog_kode(brez, morda)):
            return r
        nizi = list(NIZ_V_KODI.finditer(koda))
        p = None
        if PREMIK_V_KODI.search(koda):
            ravna = SPOJENA_POT.sub(lambda m: repr(os.path.join("", *["~"][: bool(DOM_V_KODI.search(m[0]))], *(x[2] for x in NIZ_V_KODI.finditer(m[0])))), koda)
            poti = [m[2] for m in NIZ_V_KODI.finditer(ravna) if imenuje_mapo(ravna, m)] + GOLA_POT_V_KODI.findall(ravna)
            p = dom if DOM_V_KODI.search(ravna) else next((p for a in poti if (p := varovana(a, True))), None)
        if p:
            return f"koda bi izbrisala ali premaknila mapo {p} (disk, domaca ali sistemska mapa)"
        # os.system('...'), ['rm', '-rf', x], `...`: niz s presledkom je lahko ukaz za lupino, zaporedje nizov pa ukaz z argumenti
        skupine: list[list[str]] = []
        for prej, m in zip([None, *nizi], nizi[:60]):
            niz = ubezni(m[2])
            if prej and re.fullmatch(r"\s*,\s*[\[(]?\s*", koda[prej.end():m.start()]):
                skupine[-1].append(niz)
            else:
                skupine.append([niz])
        return next((r for g in skupine for r in [naprej(g, lupina=False, morda=True) if len(g) > 1 else None, *(tekst(x, morda=True) or (razlog_kode(x, True) if re.search(r"[({]", x) and len(x) < len(koda) else None) for x in g if re.search(r"\s", x))] if r), None)

    def zacetki_iskanja(a: list[str]) -> list[str]:
        konec = next((j for j, x in enumerate(a) if x.startswith("-") and x not in ("-H", "-L", "-P") or x in ("(", "!")), len(a))
        return [x for x in a[:konec] if x not in ("-H", "-L", "-P")] or ["."]

    def ime_pove(a: list[str]) -> bool:
        """find build -name '*.o' -delete: ime pove, kaj se brise; varovane mape ostanejo prepovedane."""
        imena = [y for x, y in zip(a, a[1:]) if x in ("-name", "-iname", "-path") and re.search(r"\w", y)]
        return bool(imena) and not {"!", "-not", "-o", "-or", ","} & set(a) and not any(varovana(os.path.join(m, y)) for m in zacetki_iskanja(a) for y in imena)

    def vsaka(notranji: list[str], izbor: bool, cela: str) -> str | None:
        """Program, ki dobi vsako datoteko varovane mape ali disk (find -exec, xargs, zanka po seznamu). Bralec sme; drug program samo, ce ime pove,
        katere datoteke dobi; brisanje in prepis nikoli."""
        besede = [w for x in notranji for w in re.findall(r"[\w./-]+|>", re.sub(r"\d*>+\s*(?:/dev/null|&\d)", "", x))]
        program = next((os.path.basename(x) for x in notranji if re.fullmatch(r"[./]?[\w./+-]*[A-Za-z][\w./+-]*", x) and x[0] != "-" and os.path.basename(x) not in OVOJI | BESEDE_LUPINE), "")
        if program in BRALCI or program.endswith("sum"):
            return None
        znak = next((x[2:] or y for x, y in zip(notranji, notranji[1:] + [""]) if x.startswith("-I")), "{}")
        v_datoteko = notranji[-1:] == [znak] or not (znak in notranji or any(re.match(r"-t|--target", x) for x in notranji))
        if any(BRISE.fullmatch(w) or w == ">" for w in besede) or program in KOPIRNI and v_datoteko or program == "mv" and (v_datoteko or "/dev/null" in notranji):
            return f"ukaz bi izbrisal ali prepisal vsako datoteko mape {cela}"
        if program in KOPIRNI | {"tar", "zip"} or izbor or program == "mv" and _samo_priklop(Path(cela), dom):
            return None
        return f"program {program} bi dobil vsako datoteko mape {cela} in jo lahko spremenil"

    def ima_vrednost(moznost: str) -> bool:
        """Naslednja beseda je lahko vrednost te moznosti (cp x /dev/sda -S .bak)."""
        return moznost.startswith("-") and "=" not in moznost and not BREZ_VREDNOSTI.fullmatch(moznost) and (moznost.startswith("--") or moznost[-1] in Z_VREDNOSTJO.get(program, moznost))

    def zadnje_poti() -> list[str]:
        """Zadnja pot; za moznostjo je lahko njena vrednost, zato tudi pot pred njo."""
        ven: list[str] = []
        for a, prej in zip(ostalo[::-1], [*ostalo[-2::-1], ""]):
            if not a.startswith("-") and not IZLOCI.fullmatch(prej):
                ven.append(a)
                if not ima_vrednost(prej):
                    break
        return ven

    def v_dev(a: str) -> bool:
        """Kopiranje v mapo /dev pise v datoteko z imenom vira: cp sda /dev/, cd /dev && cp ~/sda ."""
        try:
            return any(p == Path("/dev") or Path("/dev") in p.parents and p.is_dir() and not str(p).startswith("/dev/shm") for m in mape for p in [_razresi(razresi(a), m, svet == "racunalnik")])
        except (NeznanaPot, OSError):
            return False

    def bere_disk() -> bool:
        if program == "qemu-img" and ostalo[0] not in ("convert", "dd"):
            return ostalo[0] in ("info", "check", "compare", "map", "measure") and "-r" not in ostalo
        if program in KOPIRNI:
            return not any(disk(a) for a in zadnje_poti()) and not any(disk(a) for prej, a in zip(["", *ostalo], ostalo) if a.startswith(("-", "of=")) or ima_vrednost(prej) and not IZLOCI.fullmatch(prej))
        if program == "find":
            return not set(FIND_NEBRALNE) & set(ostalo)
        if re.fullmatch(r"pv|ntfsclone|partclone\.\S+", program):  # disk je tu lahko tudi izhod
            return not any(disk(a) and (re.fullmatch(r"-[oO]|--out\w*|--overwrite", prej) or re.match(r"-[oO]|--(?:out\w*|overwrite)=", a)) for prej, a in zip([""] + ostalo, ostalo))
        return (program in BRALCI and not (program == "udisksctl" and "format" in ostalo)) or program.endswith("sum") or bra_disk

    def je_besedilo(i: int) -> bool:
        """Argument i je sporocilo, iskalni vzorec ali poslani podatek (git commit -m, curl -d, sed s///): omemba diska ali ukaza v njem ni pot in ni ukaz."""
        a = argv[i]
        moznost = a.split("=", 1)[0] if a.startswith("--") else (re.match(r"-\w*m|-\w?", a) or [argv[i - 1]])[0]  # --grep=x, -m"x", -m x
        if program in BESEDILO_V and BESEDILO_V[program].fullmatch(moznost) or SPOROCILO.fullmatch(moznost) and S_SPOROCILOM.search(" ".join(argv[:i])):
            return True
        if program == "git":
            return ostalo[podukaz: podukaz + 1] == ["grep"] and i > podukaz + 1 and not re.match(r"-O|--open", a)
        if program == "sqlite3":
            return bool(SQL_V_BAZI.match(re.sub(r"'(?:[^']|\'\')*'", "''", a)))
        if program.endswith("awk"):
            return not any(re.match(r"-[a-zA-Z]*[fE]|--(?:f|ex)", x) for x in ostalo) and a == next((x for prej, x in zip(argv, ostalo) if not x.startswith("-") and not re.fullmatch(r"-\w*[Fvfil]", prej)), "")
        return program == "sed" and a.removeprefix("--expression=") in skripte_sed(ostalo)  # w in e v njej presodi pravilo za sed

    ime = argv[0]
    program = os.path.basename(ime)
    ostalo = argv[1:]
    podukaz = 0
    while program == "git" and "".join(ostalo[podukaz: podukaz + 1]).startswith("-"):
        podukaz += 1 + (ostalo[podukaz] in GIT_Z_VREDNOSTJO)
    bra_disk = bool(BRALNO_NAD_DISKOM.fullmatch(" ".join([program, *ostalo])))
    if lupina:
        if ime.startswith("#"):
            return None  # opomba v skripti ni ukaz
        if program in IMENUJEJO:
            return None  # vrednosti spremenljivk presodi besedilo() pri ukazu, ki jih uporabi
        vzorec = ime not in ("[", "[[") and re.search(r"[*?\[]", ime)
        sestavljeno = re.search(r"[$`]", razresi(ime))
        cilj = (sestavljeno or not morda or "/" in ime) and any(disk(a) or varovana(a, True) for a in ostalo)  # morda: **Krepko** v besedilu, ki omenja /etc
        if (not morda and (sestavljeno or vzorec and len(ime) > 2)
                or (sestavljeno or vzorec) and (cilj or any(re.fullmatch(r"-\w{0,3}[rR]\w{0,3}|--r\w*", a) for a in ostalo))
                or vzorec and ostalo and re.search(r"\w", ime) and any(fnmatch.fnmatch(p, program) for p in S_SVOJIM_PRAVILOM)):  # /sbin/wipef? -a $X
            return "ime programa je sestavljeno sele med izvajanjem; napisi ga neposredno"
    ovoj = program in OVOJI or program == "ssh"
    if svet != "zabojnik":
        if (program in PREPOVEDANI_PROGRAMI or program.startswith("mkfs.")) and not bra_disk:
            return f"program {program} je prepovedan (unici disk)"
        if program == "mknod" and "b" in ostalo:
            return "mknod naredi nov dostop do diska"
        if any(a.startswith(p) for p in UNICENJE_S_PODUKAZOM.get(program, ()) for a in ostalo) or (program == "badblocks" and any(re.match(r"-[a-z]*w", a) for a in ostalo)):
            return f"{program} s tem ukazom unici disk"
    if program in BRISE_UPORABNIKA and any(re.match(r"-\w*r|--remove|remove$", a) for a in ostalo):
        return "izbris uporabnika bi izbrisal tudi njegovo domaco mapo"
    lupini = program in LUPINE or program in ("su", "sg", "script", "runuser")
    z_diskom = [a for i, a in enumerate(argv) if not IZLOCI.fullmatch(a) and not (i and je_besedilo(i))]
    if ovoj:  # ukaz za ovojem se presodi spodaj; ovoj sam ima lahko disk v moznosti (strace -o) ali okolju
        z_diskom = [a for a in ostalo if a.startswith("-") and not IZLOCI.fullmatch(a) or DODELITEV.match(a)]
    elif lupini and any(UKAZ_LUPINE.match(a) for a in ostalo) or not ostalo and re.fullmatch(r"/dev/\S+", ime):  # besedilo presodi besedilo(); gola pot ni ukaz
        z_diskom = [a for prej, a in zip(["", *ostalo], ostalo) if not UKAZ_LUPINE.match(prej) and not UKAZ_LUPINE.match(a)] if program == "script" else []  # script -c ls DISK
    stavek = morda and (STAVEK.fullmatch(ime) or re.fullmatch(r"\w+:", ime))  # echo "Sistem je na $D" > porocilo.txt; make
    if not stavek and any(disk(a) for a in z_diskom) and (ovoj or not bere_disk()) or program not in BRALCI and not ovoj and z_diskom and any(disk(a) for a in okolje):
        return f"disk sme dobiti samo program, ki ga bere; {program} ga lahko prepise"
    if program in KOPIRNI | {"mv"} and svet != "zabojnik":
        v_mapo = [m[1] or b for a, b in zip(ostalo, [*ostalo[1:], ""]) if (m := re.fullmatch(r"(?:-[a-zA-Z]*t|--target-directory=?)(.*)", a))] if program in ("cp", "install", "mv") else []
        if any(disk(a) for a in v_mapo) or any(v_dev(a) for a in zadnje_poti()[: 0 if v_mapo else None] + v_mapo):
            return f"{program} v mapo /dev lahko prepise disk"
    for a in okolje + (ostalo if program == "env" else []):  # PAGER='rm -rf ~' man ls
        if DODELITEV.match(a) and re.search(r"=.*\s", a, re.S) and (r := tekst(a.split("=", 1)[1].lstrip("|"), morda=True)):
            return r
    if lupini:
        for i, a in enumerate(ostalo):
            if UKAZ_LUPINE.match(a):
                j = next((j for j in range(i + 1, len(ostalo)) if not ostalo[j].startswith("-") or ostalo[j] == "--"), len(ostalo))
                koda = [a.split("=", 1)[1]] if a.startswith("--") and "=" in a else ostalo[j + (ostalo[j: j + 1] == ["--"]):]
                # besede za besedilom so njegovi parametri ($1, "$@"), pri su -c in adb shell pa del istega ukaza
                r = (besedilo(koda[0], koda[1:]) or (besedilo(" ".join(koda), koda[1:]) if len(koda) > 1 and program in LUPINE | {"su"} and not re.search(r"\$\{?[\d@*]", koda[0]) else None)) if koda else None
                if r or program not in OVOJI:
                    return r
        if program in ("su", "sg"):  # su <kdo> <ukaz ...> (Android), sg <skupina> <ukaz>
            i = next((i for i, a in enumerate(ostalo) if not a.startswith("-")), len(ostalo))
            return tekst(" ".join(ostalo[i + 1:])) if ostalo[i + 1:] else None
        if program not in OVOJI:
            return None
    if program == "command" and ostalo[:1] in (["-v"], ["-V"]):
        return None
    if program.endswith("awk"):
        koda = " ".join(ostalo)
        return razlog_kode(koda) if re.search(r"system|getline|[>|]\s*\"", koda) or NAPRAVA_DISK.search(koda) and re.search(r"\bprintf?\b[^;}\n]*[>|]", koda) else None
    if ovoj:
        # po moznosti je naslednja beseda lahko njena vrednost ali ze program: presodi se oboje
        if len(argv) > 200:
            return "ukaz je predolg za presojo"
        po_moznosti, cilj = False, program in OVOJI_S_CILJEM
        for i, a in enumerate(ostalo):
            za_ukaz = [*okolje, *(x for x in ostalo[:i] if DODELITEV.match(x))]  # env GIT_WORK_TREE=~ git clean, D=/dev/sda sudo -E sh -c 'cat x > $D'
            if a.startswith("-"):
                for v in (a[2:], ostalo[i + 1] if i + 1 < len(ostalo) else "", a.split("=", 1)[-1]) if program == "env" and re.match(r"-S|--split", a) else ():
                    r = tekst(v)
                    if r:
                        return r
                if re.search(r"\s", a) and (r := v_argumentu(a)):  # ssh -oProxyCommand='...'
                    return r
                po_moznosti = a != "--" and "=" not in a
                continue
            besedilni = program in ("ssh", "watch", "flock", "parallel")  # preostanek zdruzi v besedilo za lupino
            if DODELITEV.match(a) and not besedilni:
                continue
            if program in ("timeout", "taskset", "chrt") and re.fullmatch(r"[\da-fx.,-]+[smhd]?", a):  # cas ali maska; »dd«, »adb« in »fd« sta tudi program
                r = None if re.search(r"\d", a) else naprej(za_ukaz + ostalo[i:], lupina=lupina or bool(za_ukaz))
                if r:
                    return r
                continue
            if cilj and not po_moznosti:
                cilj = False
                continue
            vrednost = po_moznosti and re.search(r"\s", a)  # ssh -o ProxyCommand='...'
            r = (v_argumentu(a) if vrednost else None) or (tekst(" ".join([*map(shlex.quote, za_ukaz if program != "ssh" else []), *ostalo[i:]])) if besedilni
                                                           else None if vrednost else naprej(za_ukaz + ostalo[i:], lupina=lupina or bool(za_ukaz)))
            if r:
                return r
            if not po_moznosti:
                break
            po_moznosti = False
        return None
    if program in ("eval", "trap"):
        return besedilo(" ".join(ostalo if program == "eval" else ostalo[:1]), [])
    if program in ("sed", "perl", "ruby") and any(re.match(r"-\w*i|--in-place", a) for a in ostalo) or program in KOPIRNI:
        p = next((p for a in (ostalo[-1:] if program in KOPIRNI else ostalo) if (p := varovana(a, vsebina=True))), None)
        if p:
            return f"{program} bi prepisal vse datoteke mape {p}"
    if TOLMACI.match(program) and any(re.match(r"-\w*[ceErp]|--eval|--print", a) for a in ostalo):
        return razlog_kode(" ".join(ostalo), False)  # tu je koda gotovo koda, tudi za neznanim ovojem
    if program == "adb":
        return razlog_adb(ostalo, poraba)
    if program == "fastboot":
        return None if FASTBOOT_BERE.fullmatch("".join(f"{a} " for a in ostalo)) else "fastboot s tem ukazom izbrise ali prepise napravo"
    if program == "file" and ostalo[:1] == ["delete"]:  # tcl
        return razlog_kode(" ".join(argv))
    if program == "sed":
        s = "\n".join(skripte_sed(ostalo))
        if any(disk(m[1]) for m in re.finditer(r"[wW]\s*([\w./*?\[\]-]+(?:(?<=/dev/)\$)?)", s)):
            return "sed z ukazom w bi prepisal disk"
        r = next((r for x in [m[1] for m in SED_IZVEDE.finditer(s)] + [m[3] for m in SED_ZAMENJAVA.finditer(s) if "e" in m[4]] if x and (r := tekst(x))), None)
        if r:
            return r
    if program in SAMO_OMENI and not (program in ZAZENE_PROGRAM and ZAZENE_PROGRAM[program].search(" ".join(ostalo))):
        return None

    def razlog_mape(a: str, rekurzivno: bool, imenovano: bool = False) -> str | None:
        if "://" in a and not a.startswith("file:"):
            return None  # mapa v oblaku (aws s3 rm s3://...)
        if rekurzivno and svet != "zabojnik" and re.search(r"[${`]|^/(?:proc|dev/fd)/", razresi(a)):
            return "mapa za brisanje ni imenovana; napisi njeno celo pot"
        p = varovana(a, rekurzivno)
        if p:
            return f"brisanje cele mape {p} ni dovoljeno (disk, domaca ali sistemska mapa)"
        if rekurzivno and svet != "zabojnik" and not imenovano and not razresi(a).startswith("/"):
            return "za brisanje mape napisi njeno celo pot, da lastnik vidi, katero dovoli"
        return None

    if program == "find":
        zacetki, imenovano = zacetki_iskanja(ostalo), ime_pove(ostalo)
        cela = next((p for a in zacetki if (p := varovana(a, True))), None)
        brise = "-delete" in ostalo
        for j, a in enumerate(ostalo):
            if a in ("-exec", "-execdir", "-ok", "-okdir"):
                notranji = ostalo[j + 1:]
                notranji = notranji[: next((n for n, x in enumerate(notranji) if x in (";", "+")), len(notranji))]
                brise = brise or any(os.path.basename(x) in ("rm", "rmdir", "unlink") for x in notranji)
                r = naprej([x.replace("{}", "/x/najdeno") for x in notranji]) or (vsaka(notranji, imenovano, str(cela)) if cela else None)
                if r:
                    return r
        return next((r for a in zacetki if brise and (r := razlog_mape(a, True, imenovano))), None)
    if program == "gio" and ostalo[:1] in (["trash"], ["remove"]) or program in ("trash", "trash-put", "rm", "rmdir"):
        zast = [a for a in (ostalo[: ostalo.index("--")] if "--" in ostalo else ostalo) if a.startswith("-")]
        if "--no-preserve-root" in zast:
            return "rm --no-preserve-root ni dovoljen"
        rek = program == "rm" and any(re.match(r"-[A-Za-z]*[rR]|--r", a) for a in zast)
        cilji_b = [a for a in ostalo if a not in zast and a != "--"][1 if program == "gio" else 0:]
        if rek and not cilji_b and svet != "zabojnik":
            return "mapa za brisanje ni imenovana; napisi njeno celo pot"
        for a in cilji_b:
            r = razlog_mape(a, rek)
            if r:
                return r
    poti = [a for a in ostalo if not a.startswith("-")]
    if program in ("chmod", "chown", "chgrp") and any((p := varovana(a)) and (p == dom or p in dom.parents or svet == "naprava") for a in poti):
        return f"{program} nad korenom diska ali domaco mapo"
    if program == "mv":  # izpraznitev diska na drugo mesto ni izbris; domaca in sistemska mapa ostaneta
        izvori = [a for s, prej, a in zip(["", "", *ostalo], ["", *ostalo], ostalo) if a in poti and (re.match(r"-[a-zA-Z]*S$|--s", s) or not re.fullmatch(r"-[a-zA-Z]*t|--target-directory", prej))]
        p = next((p for a in izvori[: None if any(re.match(r"-[a-zA-Z]*t|--target", x) for x in ostalo) else -1] if (p := varovana(a)) and not _samo_priklop(p, dom)), None)
        return f"premik cele mape {p} ni dovoljen" if p else None
    if program == "git" and ostalo[podukaz: podukaz + 1] == ["clean"]:
        kje = [b for a, b in zip(ostalo[:podukaz], ostalo[1:]) if a in ("-C", "--work-tree")] + [a.split("=", 1)[1] for a in okolje if a.startswith("GIT_WORK_TREE=")] or ["."]
        kje += [a for a in ostalo[podukaz + 1:] if not a.startswith("-")]
        p = next((p for a in kje + ostalo for k in _poti_v(a) if (a in kje or a.startswith("--")) and (p := varovana(k))), None)
        if p:
            return f"git clean bi izbrisal datoteke mape {p}"

    # beseda ali zastavica, ki brise, in varovana mapa v istem ukazu; git ima svoje pravilo zgoraj
    v_zabojniku = program in ZABOJNIKI
    brise = [program] if BRISE.fullmatch(program) else [] if program == "git" and "worktree" not in ostalo else [w for a in ostalo for w in (re.findall(r"[\w./-]+", a) if v_zabojniku else [a]) if BRISE.fullmatch(w)]
    if program == "zip" and any(re.fullmatch(r"-[A-Za-z]*m[A-Za-z]*", a) for a in ostalo) or v_zabojniku and any(PREMIK_V_KODI.search(a) or re.search(r"\bmv\b", a) for a in ostalo):
        brise = ["--move"]
    elif program == "rclone" and "sync" in ostalo:
        brise = ["--delete"]
    elif program in KOPIRNI | ARHIVARJI:
        brise = [b for b in brise if b.startswith("-")]
    cilji: list[str] = []
    if v_zabojniku and brise:  # mapa racunalnika je samo pripeta mapa, v katero zabojnik lahko pise
        cilji = [a for a in ostalo if re.search(r":/|(?:source|src)=", a) and not re.search(r":ro\b|readonly", a)]
    elif any(not BRISE_PONOR.fullmatch(b) for b in brise):
        # cilj je vsak argument za besedo, ki brise; pred njo samo pot pri programu, ki datoteke nasteje in ukaz zazene (fd . ~ -x rm)
        prva = ostalo.index(brise[0]) if brise[0] in ostalo and not brise[0].startswith("-") else -1
        cilji = poti[:-1] if program in KOPIRNI else [a for i, a in enumerate(ostalo) if i > prva or program in NASTEVALCI and re.search(r"[/~.*$]", a)]
    elif brise:
        cilji = zadnje_poti()
    rek = any(os.path.basename(b) == "rm" and any(re.match(r"-[A-Za-z]*[rR]|--r", a) for a in ostalo) or b == "rimraf" for b in brise)
    if rek and svet != "zabojnik" and any(re.search(r"[$`]", razresi(a)) for a in cilji):
        return "mapa za brisanje ni imenovana; napisi njeno celo pot"
    p = next((p for a in cilji for k in _poti_v(a) if (p := varovana(k, rek))), None)
    if p:
        return f"{program} s to zastavico ali ukazom bi izpraznil mapo {p} (disk, domaca ali sistemska mapa)"
    # zabojnik brez dostopa do naprav ima svoj datotecni sistem; kar pride v pripeto mapo, je presojeno zgoraj
    notri = "zabojnik" if v_zabojniku and not any(a.startswith(("--privileged", "--device", "--pid=host")) or a == "unshare" for a in ostalo) else svet
    if isci and (program not in NE_POZENE or {"exec", "x", "dlx"} & set(ostalo)):  # npm exec -- ukaz
        zacetek = next((i for i, a in enumerate(ostalo) if a in ("foreach", "run")), len(ostalo)) if program == "git" else -1  # git rm, git mv
        for i, a in enumerate(argv[:-1], -1):
            w = re.sub(r"^\S*/s?bin/", "", re.split(r"[:!@+]", a)[-1])  # tudi :!rm (vim), EXEC:rm (socat)
            if i >= zacetek and w != program and (w in S_SVOJIM_PRAVILOM or w.startswith("mkfs.") or TOLMACI.match(w)):
                r = naprej([w, *argv[i + 2:]], svet=notri, isci=False)
                if r:
                    return r
    # besedilo v argumentu je lahko ukaz za lupino ali koda (tmux, npx -c, git alias, make, bun -e), razen ce je sporocilo
    for i, a in enumerate(argv[1:], 1):
        if not re.search(r"[\s;|&<>`($]|^\{", a) or je_besedilo(i):
            continue
        r = v_argumentu(a, notri)
        if r:
            return r
    return None


def razvrsti_ukaz(argv: list[str], mapa: Path, dom: Path, podatki: Path | None, dovoljene: list[Path] | None = None) -> tuple[str, str]:
    """('branje'|'potrditev'|'prepovedano', razlog) za ukaz kot seznam argumentov."""
    if not argv or not all(isinstance(a, str) for a in argv) or any("\x00" in a for a in argv):
        return "prepovedano", "ukaz mora biti neprazen seznam nizov"
    for predpomnjena in (_razresi, _je_disk, _zadetki):
        predpomnjena.cache_clear()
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
    izjeme, prepovedane = izjeme_branja(podatki, dovoljene or []), prepovedane_mape(dom, podatki)
    sistemska = skrita_v_domu(mapa, dom, izjeme)
    obstojece: list[Path] = []
    for i, a in enumerate(argv[1:]):
        # ukaz tece brez lupine: »~« je lahko ime mape v delovni mapi in »-x« za »--« ime datoteke, oboje povezava na kljuc - zato tudi dobesedno
        dodatni = [a] if "--" in argv[1:i + 1] else []
        if program == "du":  # -aX<datoteka>: vrednost v sklopu zastavic
            dodatni += re.findall(r"^-[^-X]*X(.+)", a)
        for k in dict.fromkeys(oblika for d in (*_kandidati_poti(a), *dodatni) for oblika in (os.path.expanduser(d), d)):
            try:
                p = _razresi(k, mapa)
            except NeznanaPot as e:
                return "prepovedano", str(e)
            try:
                if p.exists():
                    obstojece.append(p)
                    sistemska = sistemska or not (p.is_file() or p.is_dir())  # cev, vticnica ali naprava: branje lahko caka v nedogled
            except OSError:  # predolgo ime ni pot
                pass
            r = razlog_prepovedane_poti(p, dom, podatki, prepovedane)
            if r:
                return "prepovedano", f"argument je {r}"
            # brisanje ali spreminjanje lastnistva celega diska ali domace mape tudi s potrditvijo ne
            if program in ("rm", "rmdir", "chmod", "chown", "chgrp") and p in (Path("/"), dom):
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
    if program == "sha256sum" and any(re.match(r"-[^-]*c|--c", a) for a in argv[1:]):
        return "potrditev", "sha256sum s seznamom poti iz datoteke"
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
        return "potrditev", "datoteka z nastavitvami ali poverilnicami (skrita mapa ali zgovorno ime)"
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
    unicenje = razlog_adb(argumenti)
    if unicenje:
        return "prepovedano", unicenje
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
            razred, razlog = razvrsti_ukaz(z.get("ukaz") if isinstance(z.get("ukaz"), list) else [], _razresi(mapa, None) if mapa else dom, dom, pod,
                                           [Path(m) for m in dovoljene if os.path.isabs(m)])
        elif vrsta in ("zapis", "preberi"):
            p = z.get("pot")
            if not isinstance(p, str) or not os.path.isabs(p):
                return {"razred": "prepovedano", "razlog": "pot mora biti absolutna"}
            pot = _razresi(p, None)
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
    except NeznanaPot as e:
        return {"razred": "prepovedano", "razlog": str(e)}
    except Exception as e:  # pokvarjen vhod = prepovedano (fail-closed)
        return {"razred": "prepovedano", "razlog": f"neveljaven vhod: {type(e).__name__}"}


if __name__ == "__main__":
    sys.exit(main())
