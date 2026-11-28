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
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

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


# Prepovedani destruktivni vzorci
PREPOVEDANI_UKAZI = [
    "rm -rf /",
    "rm -rf /*",
    "mkfs",
    "dd if=",
    ":(){ :|:& };:",
    "> /dev/sda",
    "> /dev/nvme",
]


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

    if zeton_datoteka.exists():
        try:
            vsebina = zeton_datoteka.read_text("utf-8").strip()
            if len(vsebina) >= 16:
                return vsebina
        except Exception:
            pass

    nov_zeton = secrets.token_hex(32)
    try:
        privzeta_mapa.mkdir(parents=True, exist_ok=True)
        zeton_datoteka.write_text(nov_zeton, encoding="utf-8")
        zeton_datoteka.chmod(0o600)
    except Exception:
        pass
    return nov_zeton


class KernelHandler(BaseHTTPRequestHandler):
    strežnik_žeton: str = ""
    dovoli_izvajanje: bool = False
    adb_pot: str = "/usr/bin/adb"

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
        return hmac.compare_digest(prejet_zeton, self.strežnik_žeton)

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

        if self.path in ("/api/stanje", "/api/status", "/"):
            self._obdelaj_stanje()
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

    def _obdelaj_stanje(self) -> None:
        """Vrne stanje strežnika, sistemske podatke in povezane ADB naprave."""
        adb_obstaja = shutil.which("adb") is not None
        naprave: list[dict[str, str]] = []
        if adb_obstaja:
            try:
                res = subprocess.run(["adb", "devices", "-l"], capture_output=True, text=True, timeout=3)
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
        if not ukaz or not isinstance(ukaz, (str, list)):
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": "Manjka parameter 'ukaz'"})
            return

        if isinstance(ukaz, str):
            for prepovedan in PREPOVEDANI_UKAZI:
                if prepovedan in ukaz:
                    self._poslji_json(HTTPStatus.FORBIDDEN, {"uspeh": False, "napaka": f"Ukaz vsebuje prepovedan vzorec: {prepovedan}"})
                    return

        mapa = telo.get("mapa")
        delovni_imenik = Path(mapa).expanduser().resolve() if mapa else Path.cwd()
        if not delovni_imenik.exists():
            self._poslji_json(HTTPStatus.BAD_REQUEST, {"uspeh": False, "napaka": f"Delovni imenik ne obstaja: {delovni_imenik}"})
            return

        rok_s = min(int(telo.get("rok_s", ROK_UKAZA_S)), 600)
        dodatno_okolje = telo.get("okolje", {})
        okolje = os.environ.copy()
        if isinstance(dodatno_okolje, dict):
            for k, v in dodatno_okolje.items():
                okolje[str(k)] = str(v)

        zacetek = time.time()
        try:
            postopek = subprocess.run(
                ukaz if isinstance(ukaz, list) else ukaz,
                shell=isinstance(ukaz, str),
                cwd=str(delovni_imenik),
                capture_output=True,
                text=True,
                timeout=rok_s,
                env=okolje,
            )
            trajanje_ms = int((time.time() - zacetek) * 1000)
            self._poslji_json(
                HTTPStatus.OK,
                {
                    "uspeh": postopek.returncode == 0,
                    "koda": postopek.returncode,
                    "stdout": postopek.stdout,
                    "stderr": postopek.stderr,
                    "trajanje_ms": trajanje_ms,
                    "potekel": False,
                },
            )
        except subprocess.TimeoutExpired as e:
            trajanje_ms = int((time.time() - zacetek) * 1000)
            self._poslji_json(
                HTTPStatus.OK,
                {
                    "uspeh": False,
                    "koda": -1,
                    "stdout": e.stdout or "",
                    "stderr": f"Ukaz je presegel časovno mejo {rok_s} s.",
                    "trajanje_ms": trajanje_ms,
                    "potekel": True,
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

        najvec_ravni = int(telo.get("najvec_ravni", 3))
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

        datoteka = Path(pot_str).expanduser().resolve()
        if not datoteka.exists() or not datoteka.is_file():
            self._poslji_json(HTTPStatus.NOT_FOUND, {"uspeh": False, "napaka": f"Datoteka ne obstaja: {datoteka}"})
            return

        najvec_bajtov = int(telo.get("najvec_bajtov", 1_000_000))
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

        datoteka = Path(pot_str).expanduser().resolve()
        ustvari_mape = bool(telo.get("ustvari_mape", True))
        try:
            if ustvari_mape:
                datoteka.parent.mkdir(parents=True, exist_ok=True)

            zacasna = datoteka.with_suffix(f"{datoteka.suffix}.tmp.{os.getpid()}")
            zacasna.write_text(vsebina, encoding="utf-8")
            zacasna.replace(datoteka)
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
        adb_cmd = ["adb"]
        if naprava:
            adb_cmd.extend(["-s", str(naprava)])

        argumenti = [str(x) for x in ukaz] if isinstance(ukaz, list) else ukaz.split()
        if not adb_dovoljen(argumenti):
            self._poslji_json(HTTPStatus.FORBIDDEN, {"uspeh": False, "napaka": "Dovoljeni so samo bralni ADB ukazi (devices, getprop, dumpsys, pm list)."})
            return
        adb_cmd.extend(argumenti)

        zacetek = time.time()
        try:
            postopek = subprocess.run(adb_cmd, capture_output=True, text=True, timeout=60)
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


def zazeni_streznik(gostitelj: str = PRIVZETI_HOST, vrata: int = PRIVZETA_VRATA, zeton: str | None = None, dovoli_izvajanje: bool = False) -> None:
    if gostitelj not in ("127.0.0.1", "localhost"):
        raise SystemExit("Lina-Kernel posluša samo na 127.0.0.1.")
    veljaven_zeton = zeton or preberi_ali_ustvari_zeton()
    if len(veljaven_zeton) < 16:
        raise SystemExit("Žeton je prekratek (najmanj 16 znakov).")
    KernelHandler.strežnik_žeton = veljaven_zeton
    KernelHandler.dovoli_izvajanje = dovoli_izvajanje

    stars = os.getppid()
    _ob_smrti_starsa(stars)

    streznik = ThreadingHTTPServer((gostitelj, vrata), KernelHandler)
    sys.stdout.write(f"Lina-Kernel v{RAZLICICA} posluša na http://{gostitelj}:{vrata}\n")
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
    assert len(zeton) >= 16, "Žeton je prekratek"
    assert hmac.compare_digest(zeton, zeton), "HMAC primerjava mora uspeti"
    assert not hmac.compare_digest(zeton, "napacen"), "HMAC primerjava mora zavrniti napačnega"
    print(f"Lina-Kernel v{RAZLICICA}: samotestiranje uspešno.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Lina-Kernel varni lokalni API strežnik")
    parser.add_argument("--gostitelj", "--host", default=PRIVZETI_HOST, help=f"IP vmesnik (privzeto {PRIVZETI_HOST})")
    parser.add_argument("--vrata", "--port", type=int, default=PRIVZETA_VRATA, help=f"Vrata (privzeto {PRIVZETA_VRATA})")
    parser.add_argument("--zeton", "--token", default=None, help="Avtentikacijski žeton (če ni podan, se prebere ali ustvari)")
    parser.add_argument("--preveri", action="store_true", help="Izvedi hitro samotestiranje in končaj")
    parser.add_argument("--dovoli-izvajanje", action="store_true", help="Vklopi ukaze lupine in pisanje datotek (privzeto izklopljeno)")
    args = parser.parse_args()

    if args.preveri:
        return samotestiranje()

    zazeni_streznik(gostitelj=args.gostitelj, vrata=args.vrata, zeton=args.zeton or os.environ.get("LINA_KERNEL_TOKEN"), dovoli_izvajanje=args.dovoli_izvajanje)
    return 0


if __name__ == "__main__":
    sys.exit(main())
