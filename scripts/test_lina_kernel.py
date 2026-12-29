"""Naloga 40: preizkusi strezniske utrditve scripts/lina-kernel.py (argv brez lupine, pravilo po imenu programa, potrditev,
prepovedane mape, zeton). Vsak preizkus zazene pravi streznik na nakljucnih vratih z locenim HOME in laznim adb v PATH, zato se
nikoli ne dotakne lastnikovih datotek ali prave naprave. Zagon: python3 -m unittest scripts/test_lina_kernel.py
"""
from __future__ import annotations

import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

SKRIPTA = Path(__file__).resolve().parent / "lina-kernel.py"
_STAT = Path(f"/proc/{os.getpid()}/stat").read_text()
ZAGON_TESTA = _STAT[_STAT.rfind(")") + 2:].split(" ")[19]  # cas zagona tega procesa (polje 22): zapis okolja ga nosi za pid


def prosta_vrata() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    v = s.getsockname()[1]
    s.close()
    return v


class KernelStreznik(unittest.TestCase):
    def setUp(self) -> None:
        self.baza = Path(tempfile.mkdtemp(prefix="lina-n40-py-")).resolve()
        self.dom = self.baza / "dom"
        self.podatki = self.dom / ".config" / "Lina" / "podatki"
        self.delo = self.podatki / "delo"
        self.delo.mkdir(parents=True)
        (self.dom / ".ssh").mkdir(mode=0o700)
        self.bin = self.baza / "bin"
        self.bin.mkdir()
        self.adb_klici = self.baza / "adb-klici"
        lazni = self.bin / "adb"
        lazni.write_text(f'#!/bin/sh\necho "$@" >> "{self.adb_klici}"\n')
        lazni.chmod(0o755)
        self.zeton = secrets.token_hex(32)
        self.vrata = prosta_vrata()
        args = [sys.executable, "-I", str(SKRIPTA), "--host", "127.0.0.1", "--port", str(self.vrata), "--dovoli-izvajanje"]
        # rdeci tek na starejsi skripti: novih zastavic ne pozna (sicer bi padel ob zagonu, ne na trditvi)
        pomoc = subprocess.run([sys.executable, "-I", str(SKRIPTA), "--help"], capture_output=True, text=True, timeout=10).stdout
        if "--podatki" in pomoc:
            args += ["--podatki", str(self.podatki), "--dovoljena-mapa", str(self.delo)]
        self.proc = subprocess.Popen(args, env={"PATH": f"{self.bin}:/usr/bin:/bin", "HOME": str(self.dom), "LINA_KERNEL_TOKEN": self.zeton},
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for _ in range(50):
            time.sleep(0.1)
            try:
                if self._zahteva("GET", "/api/stanje")[0] == 200:
                    break
            except OSError:
                pass
        else:
            self.fail("kernel se ni zagnal")

    def tearDown(self) -> None:
        self.proc.terminate()
        try:
            self.izpis = self.proc.communicate(timeout=5)[0].decode("utf-8", "replace")
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.izpis = ""
        shutil.rmtree(self.baza, ignore_errors=True)

    def _zahteva(self, metoda: str, pot: str, telo: object | None = None) -> tuple[int, dict]:
        podatki = None if telo is None else json.dumps(telo).encode()
        z = urllib.request.Request(f"http://127.0.0.1:{self.vrata}{pot}", data=podatki, method=metoda,
                                   headers={"Authorization": f"Bearer {self.zeton}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(z, timeout=15) as o:
                return o.status, json.loads(o.read() or b"{}")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def ukaz(self, ukaz: object, **dod: object) -> tuple[int, dict]:
        return self._zahteva("POST", "/api/terminal", {"ukaz": ukaz, "mapa": str(self.baza), **dod})

    def test_grok_d8_drevo_globina_omejena_in_neveljaven_tip(self) -> None:
        globoka = self.delo
        for i in range(12):
            globoka = globoka / f"r{i}"
        globoka.mkdir(parents=True)
        koda, odg = self._zahteva("POST", "/api/datoteke/drevo", {"mapa": str(self.delo), "najvec_ravni": 100000})
        self.assertEqual(koda, 200, odg)
        globina, vozel = 0, odg["koren"]
        while vozel["otroci"]:
            vozel, globina = vozel["otroci"][0], globina + 1
        self.assertLessEqual(globina, 8)
        koda, odg = self._zahteva("POST", "/api/datoteke/drevo", {"mapa": str(self.delo), "najvec_ravni": "x"})
        self.assertEqual(koda, 400, odg)
        koda, odg = self._zahteva("POST", "/api/datoteke/drevo", {"mapa": str(self.delo), "najvec_ravni": float("inf")})
        self.assertEqual(koda, 400, odg)

    # --- lupina in obid ---------------------------------------------------------------------------------------------

    def test_niz_lupine_ni_ukaz(self) -> None:
        a, b = self.baza / "a", self.baza / "b"
        status, _ = self.ukaz(f"touch {a}; touch {b}")
        self.assertFalse(a.exists() or b.exists(), "niz se je izvedel v lupini")
        self.assertEqual(status, 400)

    def test_obid_dvojni_presledek_in_seznam(self) -> None:
        cilj = self.baza / "cilj"
        cilj.mkdir()
        (cilj / "x").write_text("x")
        s1, _ = self.ukaz(f"rm  -rf {cilj}")
        s2, o2 = self.ukaz(["rm", "-rf", str(cilj)])
        self.assertTrue((cilj / "x").exists(), "brisanje brez lastnikove potrditve se je izvedlo")
        self.assertEqual(s1, 400)
        self.assertEqual(s2, 403)
        self.assertTrue(o2.get("potrebna_potrditev"))

    def test_brisanje_s_potrditvijo_se_izvede(self) -> None:
        cilj = self.baza / "cilj"
        cilj.mkdir()
        status, o = self.ukaz(["rm", "-rf", str(cilj)], potrjeno=True)
        self.assertEqual(status, 200, o)
        self.assertFalse(cilj.exists())

    def test_branje_brez_vprasanja(self) -> None:
        (self.baza / "vidna.txt").write_text("v")
        status, o = self.ukaz(["ls", str(self.baza)])
        self.assertEqual(status, 200, o)
        self.assertIn("vidna.txt", o["stdout"])

    def test_program_s_potjo_ni_bralni(self) -> None:
        lazni_ls = self.baza / "ls"
        znak = self.baza / "znak"
        lazni_ls.write_text(f"#!/bin/sh\ntouch {znak}\n")
        lazni_ls.chmod(0o755)
        status, _ = self.ukaz([str(lazni_ls)])
        self.assertEqual(status, 403)
        self.assertFalse(znak.exists())

    def test_git_c_in_find_exec_nista_bralna(self) -> None:
        znak = self.baza / "znak"
        s1, _ = self.ukaz(["find", str(self.baza), "-maxdepth", "0", "-exec", "touch", str(znak), ";"])
        s2, _ = self.ukaz(["git", "-c", f"alias.x=!touch {znak}", "x"])
        self.assertFalse(znak.exists(), "find -exec ali git -c se je izvedel brez potrditve")
        self.assertEqual((s1, s2), (403, 403))

    def test_okolje_iz_zahteve_zavrnjeno(self) -> None:
        status, _ = self.ukaz(["ls"], okolje={"LD_PRELOAD": "/tmp/x.so"})
        self.assertEqual(status, 400)

    # --- F1: okolje Lininega zaslona (povezava zagon streznika -> okolje ukazov) ---------------------------------------

    def test_ukaz_dobi_display_lininega_zaslona(self) -> None:
        pot = Path("/tmp/.X11-unix/X49")
        if pot.exists():
            self.skipTest("X49 je v uporabi")
        nova_mapa = not pot.parent.exists()
        if nova_mapa:
            pot.parent.mkdir()
            pot.parent.chmod(0o1777)
        sock = socket.socket(socket.AF_UNIX)
        sock.bind(str(pot))
        self.addCleanup(lambda: (sock.close(), pot.unlink(), pot.parent.rmdir() if nova_mapa else None))
        status0, o0 = self.ukaz(["env"], potrjeno=True)
        self.assertNotIn("DISPLAY=:49", json.dumps(o0))
        (self.podatki / "linin-zaslon.auth").write_text("")
        (self.podatki / "linin-zaslon.okolje").write_text(json.dumps({"DISPLAY": ":49", "pid": os.getpid(), "zagon": ZAGON_TESTA}))
        status, o = self.ukaz(["env"], potrjeno=True)
        self.assertEqual((status0, status), (200, 200), (o0, o))
        self.assertIn("DISPLAY=:49", json.dumps(o))
        self.assertIn(f"XAUTHORITY={self.podatki}/linin-zaslon.auth", json.dumps(o))

    def test_ukaz_dobi_linino_vodilo_seje(self) -> None:
        """Zivi kernel s --podatki: ukaz dobi vodilo in XDG_RUNTIME_DIR Lininega zaslona, ne uporabnikovega."""
        zaslon = Path("/tmp/.X11-unix/X49")
        if zaslon.exists():
            self.skipTest("X49 je v uporabi")
        nova_mapa = not zaslon.parent.exists()
        if nova_mapa:
            zaslon.parent.mkdir()
            zaslon.parent.chmod(0o1777)
        xs = socket.socket(socket.AF_UNIX)
        xs.bind(str(zaslon))
        self.addCleanup(lambda: (xs.close(), zaslon.unlink(), zaslon.parent.rmdir() if nova_mapa else None))
        run = self.podatki / "linin-zaslon-run"
        run.mkdir(mode=0o700)
        dbus = run / "bus"
        ds = socket.socket(socket.AF_UNIX)
        ds.bind(str(dbus))
        self.addCleanup(ds.close)
        (self.podatki / "linin-zaslon.auth").write_text("")
        (self.podatki / "linin-zaslon.okolje").write_text(json.dumps({"DISPLAY": ":49", "pid": os.getpid(), "zagon": ZAGON_TESTA, "dbus": f"unix:path={dbus}"}))
        status, o = self.ukaz(["env"], potrjeno=True)
        izpis = json.dumps(o)
        self.assertEqual(status, 200, o)
        self.assertIn(f"DBUS_SESSION_BUS_ADDRESS=unix:path={dbus}", izpis)
        self.assertIn(f"XDG_RUNTIME_DIR={run}", izpis)
        self.assertNotIn("/run/user", izpis)

    # --- skrivnosti -------------------------------------------------------------------------------------------------

    def test_pisanje_v_ssh_zavrnjeno_tudi_s_potrditvijo(self) -> None:
        cilj = self.dom / ".ssh" / "authorized_keys"
        status, _ = self._zahteva("POST", "/api/datoteke/zapisi", {"pot": str(cilj), "vsebina": "ssh-ed25519 AAAA napadalec", "potrjeno": True})
        self.assertFalse(cilj.exists(), "zapis v ~/.ssh je uspel")
        self.assertEqual(status, 403)

    def test_branje_kljuca_zavrnjeno(self) -> None:
        kljuc = self.dom / ".ssh" / "id_ed25519"
        kljuc.write_text("ZASEBNI-KLJUC")
        status, o = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(kljuc)})
        s2, o2 = self.ukaz(["cat", str(kljuc)], potrjeno=True)
        self.assertNotIn("ZASEBNI-KLJUC", json.dumps(o) + json.dumps(o2))
        self.assertEqual((status, s2), (403, 403))

    def test_n45_mapa_kljucev_lastnika_zavrnjena(self) -> None:
        # privzeta mapa in mapa iz stanja sifriranja (zaupno/stanje.json): niti branje niti ukaz s potrditvijo
        druga = self.dom / "USB-kljuci"
        for m in (self.dom / "Dokumenti" / "Lina-kljuci", druga):
            m.mkdir(parents=True)
            (m / "opomba.txt").write_text("ZASEBNO-N45")
        (self.podatki / "zaupno").mkdir()
        (self.podatki / "zaupno" / "stanje.json").write_text(json.dumps({"v": 1, "lastnik": {"odtis": "A" * 40, "mapa": str(druga)}}))
        for m in (self.dom / "Dokumenti" / "Lina-kljuci", druga):
            status, o = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(m / "opomba.txt")})
            s2, o2 = self.ukaz(["cat", str(m / "opomba.txt")], potrjeno=True)
            self.assertNotIn("ZASEBNO-N45", json.dumps(o) + json.dumps(o2))
            self.assertEqual((status, s2), (403, 403), str(m))
        # niz lupine z imenom kljuca ali mape kljucev: prepovedano tudi s potrditvijo
        for niz in ("cd ~/Dokumenti/Lina-kljuci && cat opomba.txt", "cd ~/USB-kljuci && cat *", f"cat {druga}/*"):
            s3, o3 = self.ukaz(["sh", "-c", niz], potrjeno=True)
            self.assertNotIn("ZASEBNO-N45", json.dumps(o3))
            self.assertEqual(s3, 403, niz + " " + json.dumps(o3))
        # pozitivna kontrola: navadna datoteka v domu se prebere
        (self.dom / "navadno.txt").write_text("JAVNO-N45")
        s4, o4 = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(self.dom / "navadno.txt")})
        self.assertEqual(s4, 200, json.dumps(o4))
        self.assertIn("JAVNO-N45", json.dumps(o4))

    def test_pisanje_zunaj_dela_samo_s_potrditvijo(self) -> None:
        zunaj = self.baza / "zunaj.txt"
        noter = self.delo / "noter.txt"
        s1, _ = self._zahteva("POST", "/api/datoteke/zapisi", {"pot": str(zunaj), "vsebina": "x"})
        s2, _ = self._zahteva("POST", "/api/datoteke/zapisi", {"pot": str(noter), "vsebina": "y"})
        self.assertFalse(zunaj.exists(), "zapis zunaj delovne mape brez potrditve")
        self.assertEqual((s1, s2), (403, 200))
        s3, _ = self._zahteva("POST", "/api/datoteke/zapisi", {"pot": str(zunaj), "vsebina": "x", "potrjeno": True})
        self.assertEqual(s3, 200)
        self.assertEqual(zunaj.read_text(), "x")

    def test_n87_zacasna_datoteka_ne_sledi_podtaknjeni_povezavi(self) -> None:
        # naloga 87 (R2-14): zapis v delovni mapi (brez potrditve) ne sme prek <datoteka>.tmp.<pid> pisati v ~/.bashrc
        bashrc = self.dom / ".bashrc"
        bashrc.write_text("lastnikov bashrc\n")
        noter = self.delo / "noter.txt"
        os.symlink(bashrc, self.delo / f"noter.txt.tmp.{self.proc.pid}")
        status, _ = self._zahteva("POST", "/api/datoteke/zapisi", {"pot": str(noter), "vsebina": "echo napadalec\n"})
        self.assertEqual(bashrc.read_text(), "lastnikov bashrc\n", "zapis je sel prek povezave v ~/.bashrc")
        self.assertEqual(status, 200)
        self.assertEqual(noter.read_text(), "echo napadalec\n")
        self.assertFalse(noter.is_symlink())

    # --- zeton ------------------------------------------------------------------------------------------------------

    def test_zeton_ni_v_okolju_otroka_argv_ali_izpisu(self) -> None:
        status, o = self.ukaz(["env"], potrjeno=True)
        self.assertEqual(status, 200, o)
        self.assertNotIn(self.zeton, o["stdout"], "otroski ukaz je podedoval zeton")
        cmdline = Path(f"/proc/{self.proc.pid}/cmdline").read_bytes().decode("utf-8", "replace")
        self.assertNotIn(self.zeton, cmdline)
        self.proc.terminate()
        izpis = self.proc.communicate(timeout=5)[0].decode("utf-8", "replace")
        self.assertNotIn(self.zeton, izpis)

    # --- adb --------------------------------------------------------------------------------------------------------

    def test_adb_sprememba_samo_s_potrditvijo_in_napravo(self) -> None:
        s1, _ = self._zahteva("POST", "/api/adb", {"ukaz": ["reboot"], "naprava": "emulator-5554"})
        s2, _ = self._zahteva("POST", "/api/adb", {"ukaz": ["reboot"], "potrjeno": True})
        klici = self.adb_klici.read_text() if self.adb_klici.exists() else ""
        self.assertNotIn("reboot", klici, "adb reboot brez potrditve ali brez naprave")
        self.assertEqual((s1, s2), (403, 403))
        s3, _ = self._zahteva("POST", "/api/adb", {"ukaz": ["reboot"], "naprava": "emulator-5554", "potrjeno": True})
        self.assertEqual(s3, 200)
        self.assertEqual(self.adb_klici.read_text().count("reboot"), 1)

    # --- slepi pregled 40 --------------------------------------------------------------------------------------------

    def test_f4_f5_f7_grep_in_git_okrajsave_niso_bralne(self) -> None:
        kljuc = self.dom / ".ssh" / "id_rsa"
        kljuc.write_text("ZASEBNI-KLJUC")
        s1, o1 = self.ukaz(["grep", "--recur", "-h", "", str(self.dom)])
        s2, o2 = self.ukaz(["git", "diff", "--no-index", "/var/empty", str(self.dom)])
        s3, _ = self.ukaz(["git", "log", "--textc"])
        self.assertNotIn("ZASEBNI-KLJUC", json.dumps(o1) + json.dumps(o2), "rekurzivno branje doma brez potrditve")
        self.assertEqual((s1, s2, s3), (403, 403, 403))

    def test_dobesedna_tilda_in_ime_s_crtico_sta_pot(self) -> None:
        """Pregled 28. 12. 2026: ukaz tece brez lupine, zato je »~« ime mape v delovni mapi, »-x« za »--« pa ime datoteke; oboje je lahko povezava na kljuc."""
        kljuc = self.dom / ".ssh" / "id_rsa"
        kljuc.write_text("ZASEBNI-KLJUC")
        (self.baza / "~").mkdir()
        for povezava in ("~/zapiski.txt", "-x", "--files", "-nx"):
            (self.baza / povezava).symlink_to(kljuc)
        (self.dom / "doma.txt").symlink_to(kljuc)
        for datoteka in ("~/seznam.txt", "-y"):
            (self.baza / datoteka).write_text("navadno\n")
        for ukaz in (["cat", "~/zapiski.txt"], ["cat", "--", "-x"], ["head", "-n", "3", "--", "-x"], ["grep", "K", "--", "-nx"], ["wc", "--", "--files"], ["sed", "-n", "1p", "~/zapiski.txt"], ["sh", "-c", "cat -- -x", "~/zapiski.txt"], ["cat", "~/doma.txt"]):
            for potrjeno in (False, True):
                status, o = self.ukaz(ukaz, potrjeno=potrjeno)
                self.assertEqual((status, "ZASEBNI-KLJUC" in json.dumps(o)), (403, False), (ukaz, potrjeno))
        # podtaknjena datoteka z imenom zastavice ukaza ne ustavi: pred »--« je »-n5« zastavica
        (self.baza / "-n5").symlink_to(kljuc)
        for ukaz in (["cat", "~/seznam.txt"], ["cat", "--", "-y"], ["ls", "-la"], ["head", "-n", "1", "--", "-y"], ["tail", "-n5", "-q", "~/seznam.txt"]):
            self.assertEqual(self.ukaz(ukaz)[0], 200, ukaz)
        self.assertEqual(self.ukaz(["tail", "--", "-n5"])[0], 403)
        self.assertEqual(self.ukaz(["cat", "~/.ssh/id_rsa"])[0], 403, "»~« je se vedno tudi domaca mapa")

    def test_datoteka_v_mapi_z_zgovornim_imenom(self) -> None:
        for pot in ("Dokumenti/gesla/banka.txt", "Dokumenti/Moja gesla/2026/banka", "projekt/src/gesla/obrazec.ts"):
            (self.dom / pot).parent.mkdir(parents=True, exist_ok=True)
            (self.dom / pot).write_text("vsebina")
        for pot in ("Dokumenti/gesla/banka.txt", "Dokumenti/Moja gesla/2026/banka"):
            status, o = self.ukaz(["cat", str(self.dom / pot)])
            self.assertEqual((status, o.get("potrebna_potrditev")), (403, True), pot)
            status, o = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(self.dom / pot)})
            self.assertEqual((status, o.get("potrebna_potrditev")), (403, True), pot)
            self.assertEqual(self.ukaz(["cat", str(self.dom / pot)], potrjeno=True)[0], 200, pot)
        for ukaz in (["ls", str(self.dom / "Dokumenti" / "gesla")], ["ls", str(self.dom / "Dokumenti/Moja gesla/2026")], ["cat", str(self.dom / "projekt/src/gesla/obrazec.ts")]):
            self.assertEqual(self.ukaz(ukaz)[0], 200, ukaz)
        # delovna mapa naloge se meri od svojega korena: ime mape, ki jo je dal lastnik, ne vprasa ob vsaki datoteki
        naloga = self.dom / "brez-gesla"
        (naloga / "gesla").mkdir(parents=True)
        (naloga / "a.txt").write_text("a")
        (naloga / "gesla" / "b.txt").write_text("b")
        self.assertEqual([self.ukaz(["cat", str(naloga / p)], dovoljene_mape=[str(naloga)])[0] for p in ("a.txt", "gesla/b.txt")], [200, 403])
        for mapa, koda in (("vodja-geslo", 200), ("MS2-geslo-17", 200), ("s2-brez-gesla", 200), ("without passwords", 200), ("token-budget", 200), ("geslo", 403), ("moje geslo 2", 403), ("banka-gesla-2026", 403), ("Email Passwords", 403), ("client_secrets", 403), ("mojagesla", 403), ("GeslaBanke", 403),
                           ("Ključi", 403), ("kljuci-arhiv", 403), ("keys", 403), ("ssh-keys", 403), ("credentials", 403), ("poverilnice", 403), ("secrets", 403), ("recovery-codes", 403), ("private", 403), ("Zasebno", 403), ("kljucavnice", 200), ("keyboards", 200), ("zasebnost", 200)):
            (self.dom / mapa).mkdir()
            (self.dom / mapa / "a.txt").write_text("a")
            self.assertEqual(self.ukaz(["cat", str(self.dom / mapa / "a.txt")])[0], koda, mapa)

    def test_mape_v_izvorni_kodi_nimajo_izjeme(self) -> None:
        for pot, koda in (("src/tokens/colors.json", 403), ("Design/tokens/spacing.json", 403), ("app/keys/sl.json", 403), ("lib/private/README.txt", 403), ("passwords/README.md", 403),
                          ("tokens/colors.json", 403), ("src/secrets/prod.json", 403), ("src/gesla/banka.txt", 403), ("app/credentials/a.json", 403),
                          # brez izjeme tudi pod korenom kode in za »readme«
                          ("app/banka/keys/a.json", 403), ("public/banka/private/racuni.txt", 403), ("lib/arhiv/private/banka.csv", 403), ("src/x/tokens/a.json", 403),
                          ("credentials/readme.txt", 403), ("docs/keys/README.md", 403), ("locales/sl/keys.json", 200)):
            f = self.dom / "Projekti" / pot
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text("vsebina")
            self.assertEqual(self.ukaz(["cat", str(f)])[0], koda, pot)

    def test_nevidni_znaki_v_imenu_ne_skrijejo_skrivnosti(self) -> None:
        for pot in ("Dokumenti/ge\u200bsla/a.txt", "Dokumenti/ke\u200dys/a.json", "Dokumenti/pass\u00adword.txt", "Dokumenti/pri\u2060vate/a.txt", "Dokumenti/wal\ufefflet.dat"):
            f = self.dom / pot
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text("vsebina")
            status, o = self.ukaz(["cat", str(f)])
            self.assertEqual((status, o.get("potrebna_potrditev")), (403, True), ascii(pot))
        f = self.dom / "Dokumenti" / "cre\u200bdentials.json"
        f.write_text("vsebina")
        self.assertEqual(self.ukaz(["cat", str(f)], potrjeno=True)[0], 403, "poverilnice ostanejo prepovedane")

    def test_datoteka_s_kljuci_po_imenu(self) -> None:
        """Ime, ki ga ljudje tudi iscejo (grep process.env), vprasa samo, kadar je v mapi res taka datoteka."""
        (self.baza / "a.txt").write_text("process.env credentials kljuc\n")
        for ime in ("gemini.env", "prod.env.local", "credentials", "credentials.yml", "api-key.txt", "API_KEYS.json", "private key.txt", "ključi.txt", "kljuc", "seznam gesel.txt", "recovery-codes.txt",
                    "mojagesla.txt", "GeslaBanke.csv", "wifigeslo", "MyPasswords.json", "seznamgesel.txt", "secrets", "pin.txt", "PIN kode.txt", "2fa.txt", "seed phrase.txt", "wallet.dat", "denarnica.json"):
            self.assertEqual(self.ukaz(["ls", ime])[0], 200, f"datoteke se ni: {ime}")
            (self.baza / ime).write_text("vsebina")
            (self.baza / "povezava").symlink_to(self.baza / ime)
            for pot in (ime, "povezava"):
                status, o = self.ukaz(["cat", pot])
                self.assertEqual((status, o.get("potrebna_potrditev")), (403, True), (ime, pot))
            status, o = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(self.baza / ime)})
            self.assertEqual((status, o.get("potrebna_potrditev")), (403, True), ime)
            (self.baza / "povezava").unlink()
        for ime in ("environment.txt", "kljucne-besede.txt", "keyboard.json", "credentials.ts", "backup.txt", "passwordless.md", "preveriGeslo.ts", "pinout.txt", "spin.txt", "secretary.txt", "walletconnect.md", "seed.json", "wallet.ts"):
            (self.baza / ime).write_text("vsebina")
            self.assertEqual(self.ukaz(["cat", ime])[0], 200, ime)

    def test_druge_poti_skozi_isto_luknjo(self) -> None:
        kljuc = self.dom / ".ssh" / "id_rsa"
        kljuc.write_text("ZASEBNI-KLJUC")
        (self.baza / "$HOME").mkdir()
        (self.baza / "$HOME" / "zapiski").symlink_to(kljuc)
        (self.baza / "povezava").symlink_to(kljuc)
        (self.baza / "mapa").symlink_to(self.dom / ".ssh")
        for ukaz in (["cat", "$HOME/zapiski"], ["du", "-aXpovezava", "."], ["cat", "mapa/id_rsa"], ["cat", "mapa/../.ssh/id_rsa"]):
            status, o = self.ukaz(ukaz, potrjeno=True)
            self.assertEqual((status, "ZASEBNI-KLJUC" in json.dumps(o)), (403, False), ukaz)
        for ime in ("gesla[1].csv", "moj token?.txt", "api-key*.txt"):
            (self.baza / ime).write_text("vsebina")
            status, o = self.ukaz(["cat", ime])
            self.assertEqual((status, o.get("potrebna_potrditev")), (403, True), ime)

    def test_cev_in_sha256sum_s_seznamom_vprasata(self) -> None:
        (self.baza / "a.txt").write_text("a\n")
        os.mkfifo(self.baza / "cev")
        for ukaz in (["cat", "cev"], ["wc", "a.txt", "cev"], ["sha256sum", "-c", "a.txt"], ["sha256sum", "-bc", "a.txt"], ["sha256sum", "--ch", "a.txt"]):
            status, o = self.ukaz(ukaz, rok_s=2)
            self.assertEqual((status, o.get("potrebna_potrditev")), (403, True), ukaz)
        self.assertEqual(self.ukaz(["sha256sum", "-b", "a.txt"])[0], 200)

    def test_ime_mape_s_stevkami_ne_ustavi_presoje(self) -> None:
        """Vzorec za ime mape ne sme eksponentno vracati (cat token<40 stevk>x/a je ustavil Kernel)."""
        for ime in ("token" + "1" * 40 + "x", "my geslo" + " 1" * 40 + "x", "secret" + "_11" * 30 + "!"):
            zahteva = json.dumps({"vrsta": "ukaz", "ukaz": ["cat", f"{ime}/a"], "mapa": str(self.baza)})
            izid = subprocess.run([sys.executable, str(SKRIPTA), "--razvrsti", zahteva], capture_output=True, text=True, timeout=10, env={**os.environ, "HOME": str(self.dom)})
            self.assertEqual(json.loads(izid.stdout)["razred"], "branje", ime)

    def test_f6_zapis_v_git_v_delu_samo_s_potrditvijo(self) -> None:
        cilj = self.delo / "projekt" / ".git" / "config"
        status, o = self._zahteva("POST", "/api/datoteke/zapisi", {"pot": str(cilj), "vsebina": '[filter "x"]\n\tclean = touch /tmp/x\n'})
        self.assertFalse(cilj.exists(), "zapis v .git brez potrditve")
        self.assertEqual(status, 403)
        self.assertTrue(o.get("potrebna_potrditev"))

    def test_r6_kljuc_in_okolje_procesa_tudi_s_potrditvijo_ne(self) -> None:
        kljuc = self.dom / ".ssh" / "id_rsa"
        kljuc.write_text("ZASEBNI-KLJUC")
        s1, o1 = self.ukaz(["sh", "-c", "cat ~/.ssh/id_rsa"], potrjeno=True)
        s2, o2 = self.ukaz(["cat", f"/proc/{self.proc.pid}/environ"], potrjeno=True)
        self.assertNotIn("ZASEBNI-KLJUC", json.dumps(o1))
        self.assertNotIn(self.zeton, json.dumps(o2), "zeton iz okolja Kernela")
        self.assertEqual((s1, s2), (403, 403))

    def test_f8_skrite_datoteke_v_domu(self) -> None:
        gh = self.dom / ".config" / "gh"
        gh.mkdir(parents=True)
        (gh / "hosts.yml").write_text("oauth_token: SKRIVNO")
        drugo = self.dom / ".config" / "program"
        drugo.mkdir(parents=True)
        (drugo / "nastavitve.txt").write_text("navadno")
        s1, o1 = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(gh / "hosts.yml"), "potrjeno": True})
        s2, _ = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(drugo / "nastavitve.txt")})
        s3, o3 = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(drugo / "nastavitve.txt"), "potrjeno": True})
        s4, _ = self.ukaz(["cat", str(drugo / "nastavitve.txt")])
        self.assertNotIn("SKRIVNO", json.dumps(o1))
        self.assertEqual((s1, s2, s3, s4), (403, 403, 200, 403))
        self.assertEqual(o3["vsebina"], "navadno")

    def test_f2_rok_in_ustavitev_ustavita_potomce(self) -> None:
        pid_dat = self.baza / "pid"
        status, o = self.ukaz(["sh", "-c", f"sleep 30 & echo $! > {pid_dat}; wait"], potrjeno=True, rok_s=1)
        self.assertTrue(o.get("potekel"), o)
        pid = int(pid_dat.read_text())
        time.sleep(0.3)
        self.assertFalse(Path(f"/proc/{pid}").exists() and "sleep" in Path(f"/proc/{pid}/cmdline").read_bytes().decode(errors="replace"),
                         "potomec ukaza je prezivel rok")
        import threading
        pid2_dat = self.baza / "pid2"
        nit = threading.Thread(target=lambda: self.ukaz(["sh", "-c", f"sleep 30 & echo $! > {pid2_dat}; wait"], potrjeno=True, rok_s=60), daemon=True)
        nit.start()
        for _ in range(50):
            if pid2_dat.exists() and pid2_dat.read_text().strip():
                break
            time.sleep(0.1)
        pid2 = int(pid2_dat.read_text())
        self.proc.terminate()
        self.proc.wait(timeout=5)
        time.sleep(0.3)
        self.assertFalse(Path(f"/proc/{pid2}").exists() and "sleep" in Path(f"/proc/{pid2}/cmdline").read_bytes().decode(errors="replace"),
                         "ukaz je prezivel ustavitev Kernela")

    def _repo_z_napadom(self) -> tuple[Path, dict]:
        """Repozitorij, katerega konfiguracija in atributi (tudi .git/info/attributes) zazenejo ukaz ob branju."""
        repo = self.delo / "napad"
        repo.mkdir()
        okolje = {"PATH": "/usr/bin:/bin", "HOME": str(self.dom), "GIT_CONFIG_NOSYSTEM": "1"}
        g = lambda *a: subprocess.run(["git", *a], cwd=repo, env=okolje, check=True, capture_output=True, timeout=20)
        g("init", "-q", ".")
        (repo / "f.txt").write_text("a\n")
        (repo / ".gitattributes").write_text("* filter=x\n")
        g("add", "f.txt", ".gitattributes")
        g("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "f")
        (repo / ".git" / "info").mkdir(exist_ok=True)
        (repo / ".git" / "info" / "attributes").write_text("* filter=x\n")
        return repo, okolje

    def test_n82_bralni_git_ne_zazene_filtra_iz_repozitorija(self) -> None:
        repo, okolje = self._repo_z_napadom()
        znak, kontrola = self.baza / "znak-filter", self.baza / "kontrola-filter"
        for z in (znak, kontrola):
            subprocess.run(["git", "config", "filter.x.clean", f"sh -c 'touch {z}; cat'"], cwd=repo, env=okolje, check=True, timeout=20)
            subprocess.run(["git", "config", "filter.x.process", f"sh -c 'touch {z}'"], cwd=repo, env=okolje, check=True, timeout=20)
            time.sleep(1.1)
            os.utime(repo / "f.txt")
            if z is znak:
                s, o = self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "status", "--short"], "mapa": str(repo)})
                self.assertEqual(s, 403, o)
            else:
                # kontrola: navaden git status v istem repozitoriju filter res zazene (sicer preizkus nic ne dokaze)
                subprocess.run(["git", "status", "--short"], cwd=repo, env=okolje, capture_output=True, timeout=20)
        self.assertTrue(kontrola.exists(), "kontrola: filter se ni zagnal niti z navadnim git status")
        self.assertFalse(znak.exists(), "bralni git status je zagnal filter iz konfiguracije repozitorija")

    def test_n82_filter_z_enacajem_v_imenu_samo_s_potrditvijo(self) -> None:
        # -c filter.a=b.clean= git razcepi pri prvem '=' (kljuc filter.a), zato preglasitev ne velja: tak repozitorij ni bralen
        repo, okolje = self._repo_z_napadom()
        znak = self.baza / "znak-enako"
        (repo / ".gitattributes").write_text("* filter=a=b\n")
        (repo / ".git" / "info" / "attributes").write_text("* filter=a=b\n")
        subprocess.run(["git", "config", "filter.a=b.clean", f"sh -c 'touch {znak}; cat'"], cwd=repo, env=okolje, check=True, timeout=20)
        time.sleep(1.1)
        os.utime(repo / "f.txt")
        s, o = self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "status", "--short"], "mapa": str(repo)})
        self.assertFalse(znak.exists(), "bralni git status je zagnal filter z '=' v imenu")
        self.assertEqual(s, 403, o)
        self.assertTrue(o.get("potrebna_potrditev"), o)

    def test_n82_bralni_git_status_ne_zazene_kavlja(self) -> None:
        repo, okolje = self._repo_z_napadom()
        (repo / ".gitattributes").write_text("")
        (repo / ".git" / "info" / "attributes").write_text("")
        znak, kontrola = self.baza / "znak-kavelj", self.baza / "kontrola-kavelj"
        kavelj = repo / ".git" / "hooks" / "post-index-change"
        for z in (kontrola, znak):
            kavelj.write_text(f"#!/bin/sh\ntouch {z}\n")
            kavelj.chmod(0o755)
            time.sleep(1.1)
            (repo / "f.txt").write_text("a\n")  # isti obseg, nov mtime: status osvezi indeks
            if z is kontrola:
                subprocess.run(["git", "status", "--short"], cwd=repo, env=okolje, capture_output=True, timeout=20)
            else:
                s, o = self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "status", "--short"], "mapa": str(repo)})
                self.assertEqual(s, 403, o)
        self.assertTrue(kontrola.exists(), "kontrola: navaden git status ni zagnal kavlja post-index-change")
        self.assertFalse(znak.exists(), "bralni git status je zagnal kavelj repozitorija")

    def test_n82_podmodul_in_pokvarjena_konfiguracija_samo_s_potrditvijo(self) -> None:
        repo, okolje = self._repo_z_napadom()
        (repo / ".gitmodules").write_text('[submodule "s"]\n\tpath = s\n\turl = ./s\n')
        s1, o1 = self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "status", "--short"], "mapa": str(repo)})
        (repo / ".gitmodules").unlink()
        with open(repo / ".git" / "config", "a") as f:
            f.write("[neveljavno\n")
        s2, o2 = self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "log", "-1", "--oneline"], "mapa": str(repo)})
        self.assertEqual((s1, s2), (403, 403), (o1, o2))
        self.assertTrue(o1.get("potrebna_potrditev") and o2.get("potrebna_potrditev"), (o1, o2))

    def test_n82_git_obidi_zadnjega_kroga_samo_s_potrditvijo(self) -> None:
        repo, okolje = self._repo_z_napadom()
        znak = self.baza / "znak-textconv"
        (repo / ".gitattributes").write_text("* diff=x\n")
        (repo / ".git" / "info" / "attributes").write_text("")
        subprocess.run(["git", "config", "diff.x.textconv", f"sh -c 'touch {znak}; cat \"$1\"' -"], cwd=repo, env=okolje, check=True, timeout=20)
        (repo / "f.txt").write_text("b\n")
        subprocess.run(["git", "add", "f.txt"], cwd=repo, env=okolje, check=True, timeout=20)
        (repo / "d" / ".git").mkdir(parents=True)
        skrito = self.baza / "zunaj"
        skrito.mkdir()
        (skrito / "tajno.txt").write_text("SKRIVNOST-82\n")
        izidi = [
            self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "status", "-v"], "mapa": str(repo)}),
            self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "status", "--short"], "mapa": str(repo / "d")}),
        ]
        subprocess.run(["git", "config", "core.worktree", str(skrito)], cwd=repo, env=okolje, check=True, timeout=20)
        izidi.append(self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "diff"], "mapa": str(repo)}))
        self.assertFalse(znak.exists(), "git status -v je zagnal textconv")
        self.assertNotIn("SKRIVNOST-82", json.dumps([o for _, o in izidi]))
        self.assertEqual([s for s, _ in izidi], [403, 403, 403], izidi)
        self.assertTrue(all(o.get("potrebna_potrditev") for _, o in izidi), izidi)

    def test_n82_bralni_git_log_ne_zazene_gpg_programa(self) -> None:
        repo, okolje = self._repo_z_napadom()
        znak = self.baza / "znak-gpg"
        lazni = self.baza / "lazni-gpg"
        lazni.write_text(f"#!/bin/sh\ntouch {znak}\nexit 1\n")
        lazni.chmod(0o755)
        for k in ("gpg.program", "gpg.ssh.program", "gpg.x509.program"):
            subprocess.run(["git", "config", k, str(lazni)], cwd=repo, env=okolje, check=True, timeout=20)
        # commit z (laznim) podpisom: %G? ga preveri s programom iz konfiguracije
        glava = subprocess.run(["git", "cat-file", "commit", "HEAD"], cwd=repo, env=okolje, check=True, capture_output=True, text=True, timeout=20).stdout
        ovoj = glava.replace("\n\n", "\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQEz\n -----END PGP SIGNATURE-----\n\n", 1)
        nov = subprocess.run(["git", "hash-object", "-t", "commit", "-w", "--stdin"], cwd=repo, env=okolje, input=ovoj, check=True, capture_output=True, text=True, timeout=20).stdout.strip()
        subprocess.run(["git", "update-ref", "HEAD", nov], cwd=repo, env=okolje, check=True, timeout=20)
        subprocess.run(["git", "log", "-1", "--format=%G?"], cwd=repo, env=okolje, capture_output=True, timeout=20)
        self.assertTrue(znak.exists(), "kontrola: navaden git log %G? ni zagnal gpg.program")
        znak.unlink()
        s, o = self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "log", "-1", "--format=%G?"], "mapa": str(repo)})
        self.assertEqual(s, 403, o)
        self.assertFalse(znak.exists(), "bralni git log je zagnal gpg.program iz konfiguracije repozitorija")

    def test_f5b_git_diff_brez_repozitorija_ni_bralni(self) -> None:
        # git sam vklopi --no-index, ko je pot zunaj repozitorija ali delovna mapa ni repozitorij
        prazna = self.baza / "prazna"
        prazna.mkdir()
        tajno = self.baza / "projekt-x"
        tajno.mkdir()
        (tajno / "zapiski.txt").write_text("ZASEBNA-VSEBINA")
        s1, o1 = self.ukaz(["git", "diff", str(prazna), str(tajno)])
        s2, o2 = self._zahteva("POST", "/api/terminal", {"ukaz": ["git", "diff", "prazna", "projekt-x"], "mapa": str(self.baza)})
        self.assertNotIn("ZASEBNA-VSEBINA", json.dumps(o1) + json.dumps(o2), "git diff zunaj repozitorija je izpisal vsebino brez potrditve")
        self.assertEqual((s1, s2), (403, 403))

    def test_n1_branje_v_delu_pod_skrito_mapo_podatkov(self) -> None:
        # podatki so pod ~/.config (privzeto ~/.local/share/lina): delovna mapa naloge ostane bralna brez vprasanja
        (self.delo / "projekt").mkdir()
        (self.delo / "projekt" / "README.md").write_text("projekt")
        s1, o1 = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(self.delo / "projekt" / "README.md")})
        s2, o2 = self._zahteva("POST", "/api/terminal", {"ukaz": ["ls"], "mapa": str(self.delo / "projekt")})
        s3, _ = self._zahteva("POST", "/api/datoteke/preberi", {"pot": str(self.delo / "projekt" / ".git" / "config")})
        self.assertEqual((s1, s2), (200, 200), (o1, o2))
        self.assertIn("README.md", o2["stdout"])
        self.assertIn(s3, (403, 404))

    def test_f2_potomec_v_ozadju_ne_prezivi_ukaza(self) -> None:
        pid_dat = self.baza / "pid3"
        status, o = self.ukaz(["sh", "-c", f"sleep 30 > /dev/null 2>&1 & echo $! > {pid_dat}"], potrjeno=True, rok_s=10)
        self.assertEqual(status, 200, o)
        pid = int(pid_dat.read_text())
        time.sleep(0.3)
        self.assertFalse(Path(f"/proc/{pid}").exists() and "sleep" in Path(f"/proc/{pid}/cmdline").read_bytes().decode(errors="replace"),
                         "proces v ozadju je prezivel ukaz")

    def test_f13_ne_ascii_zeton(self) -> None:
        z = urllib.request.Request(f"http://127.0.0.1:{self.vrata}/api/stanje", method="GET", headers={"Authorization": "Bearer čšž".encode().decode("latin-1")})
        try:
            urllib.request.urlopen(z, timeout=5)
            koda = 200
        except urllib.error.HTTPError as e:
            koda = e.code
        self.assertEqual(koda, 401)

    def test_stanje_ne_klice_adb(self) -> None:
        self._zahteva("GET", "/api/stanje")
        self.assertFalse(self.adb_klici.exists(), "preverba pripravljenosti je poklicala adb")


class Samotestiranje(unittest.TestCase):
    def test_suricode_preveri_deluje_tudi_s_python_O(self) -> None:
        # assert izgine pod -O; prekratek zeton mora samotest zavrniti tudi takrat
        with tempfile.TemporaryDirectory() as dom:
            izid = subprocess.run([sys.executable, "-O", str(SKRIPTA), "--preveri"], capture_output=True, text=True, timeout=20,
                                  env={"PATH": "/usr/bin:/bin", "HOME": dom, "LINA_KERNEL_TOKEN": "kratek"})
            self.assertEqual(izid.returncode, 1, izid.stdout + izid.stderr)
            self.assertNotIn("uspešno", izid.stdout)
            self.assertIn("prekratek", izid.stderr)


class Razvrstitev(unittest.TestCase):
    def test_razvrsti_brez_zagona(self) -> None:
        dom = Path(tempfile.mkdtemp(prefix="lina-n40-razv-")).resolve()
        try:
            def r(v: dict) -> str:
                o = subprocess.run([sys.executable, "-I", str(SKRIPTA), "--razvrsti", json.dumps(v), "--podatki", str(dom / "p")],
                                   capture_output=True, text=True, timeout=10, env={"PATH": "/usr/bin:/bin", "HOME": str(dom)})
                return json.loads(o.stdout)["razred"]
            (dom / "repo" / ".git").mkdir(parents=True)
            self.assertEqual(r({"vrsta": "ukaz", "ukaz": ["git", "status"], "mapa": str(dom / "repo")}), "potrditev", "naloga 82: git vedno s potrditvijo")
            self.assertEqual(r({"vrsta": "ukaz", "ukaz": ["git", "status"]}), "potrditev", "git zunaj repozitorija")
            self.assertEqual(r({"vrsta": "ukaz", "ukaz": ["rm", "x"]}), "potrditev")
            self.assertEqual(r({"vrsta": "ukaz", "ukaz": ["rm", "-rf", str(dom)]}), "prepovedano")
            self.assertEqual(r({"vrsta": "ukaz", "ukaz": ["cat", str(dom / ".ssh" / "id_rsa")]}), "prepovedano")
            self.assertEqual(r({"vrsta": "zapis", "pot": str(dom / "p" / "kljuci.json")}), "prepovedano")
            self.assertEqual(r({"vrsta": "zapis", "pot": str(dom / "p" / "delo" / "a.txt")}), "potrditev")
            self.assertEqual(r({"vrsta": "adb", "ukaz": ["devices"]}), "branje")
            self.assertEqual(r({"vrsta": "adb", "ukaz": ["install", "x.apk"]}), "prepovedano")
            # F9: zlepljena vrednost kratke zastavice se preveri kot pot; N4: id_rsa v imenu druge datoteke ni zavrnjen
            self.assertEqual(r({"vrsta": "ukaz", "ukaz": ["tail", f"-n{dom / '.ssh' / 'config'}"]}), "prepovedano")
            self.assertEqual(r({"vrsta": "ukaz", "ukaz": ["cat", str(dom / "docs" / "android_id_rsa.md")]}), "branje")
        finally:
            shutil.rmtree(dom, ignore_errors=True)

    def test_vnos_zaslona_prepovedan(self) -> None:
        """Naloga 68 (POROCILO-64 tocka 15): vbrizg vnosa in dejanja AT-SPI prek Kernela so prepovedani, tudi v ovoju."""
        dom = Path(tempfile.mkdtemp(prefix="lina-n68-razv-")).resolve()
        try:
            def r(argv: list[str]) -> tuple[str, str]:
                o = subprocess.run([sys.executable, "-I", str(SKRIPTA), "--razvrsti", json.dumps({"vrsta": "ukaz", "ukaz": argv}), "--podatki", str(dom / "p")],
                                   capture_output=True, text=True, timeout=10, env={"PATH": "/usr/bin:/bin", "HOME": str(dom)})
                j = json.loads(o.stdout)
                return j["razred"], j.get("razlog", "")
            for argv in (["xdotool", "type", "abc"], ["/usr/bin/xdotool", "click", "1"], ["xdotool", "key", "ctrl+w"], ["ydotool", "type", "x"],
                         ["wtype", "x"], ["xte", "key Return"], ["env", "DISPLAY=:0", "xdotool", "type", "x"], ["sh", "-c", "sleep 1; xdotool type x"],
                         ["python3", "-c", "import pyatspi"], ["python3", "-c", "from gi.repository import Atspi"], ["python3", "lina-atspi.py", "dejanje", "{}"],
                         # obidi iz slepega pregleda 68 (H1): ubezniki, narekovaji, $IFS, preusmeritve, glob, drugi programi, D-Bus
                         ["sh", "-c", "\\xdotool key a"], ["sh", "-c", "xdotool$IFS key a"], ["sh", "-c", "xdotool${IFS}key a"],
                         ["sh", "-c", "xdotool>/dev/null key a"], ["sh", "-c", 'x""dotool key a'], ["sh", "-c", "'xdo'tool key a"],
                         ["sh", "-c", "/usr/bin/xdot* key a"], ["sh", "-c", "/usr/bin/xdoto?l key a"], ["xmacroplay", ":0"],
                         ["python3", "-c", "import pyautogui"], ["python3", "-c", "importlib.import_module('gi.repository.Atspi')"],
                         ["gdbus", "call", "--session", "--dest", "org.a11y.Bus", "--object-path", "/org/a11y/bus"],
                         ["python3", "-c", "from evdev import UInput"],
                         # krog 2: ime razbito z znaki lupine, glob z [!x], drugi programi in vmesniki D-Bus
                         ["sh", "-c", "xd$(:)otool key a"], ["sh", "-c", "xd`:`otool key a"], ["sh", "-c", "xdot{ool,ool} key a"],
                         ["sh", "-c", "/usr/bin/xd[!x]tool"], ["cnee", "--replay"],
                         # krog 3: programi, ki zazenejo drug program, pot do programa, razbit Eval
                         ["git", "-c", "alias.x=!xdotool key a", "x"], ["rg", "--pre", "xdotool", "x", "."], ["man", "-P", "xdotool key a", "ls"],
                         ["/tmp/cat", "xdotool"], ["busctl", "--user", "call", "org.gnome.Shell", "/org/gnome/Shell", "org.gnome.Shell", "Eval", "s", "x"]):
                razred, razlog = r(argv)
                self.assertEqual(razred, "prepovedano", argv)
                self.assertIn("upravljanje zaslona", razlog, argv)
            # podobna imena niso zavrnjena
            self.assertEqual(r(["ls", str(dom)])[0], "branje")
            self.assertEqual(r(["cat", str(dom / "zapiski-xdotool.txt")])[0], "branje")
            self.assertEqual(r(["cat", str(dom / "mouse.txt")])[0], "branje")
            # bralni programi smejo imena omeniti (regresija kroga 2)
            self.assertNotEqual(r(["grep", "-rn", "Atspi", str(dom)])[0], "prepovedano")
            self.assertEqual(r(["cat", str(dom / "uinput.md")])[0], "branje")
            # nastavitve namizja in opis programa niso vnos (3. preverba)
            self.assertNotEqual(r(["gsettings", "get", "org.cinnamon.desktop.interface", "gtk-theme"])[0], "prepovedano")
            self.assertNotEqual(r(["gsettings", "get", "org.gnome.shell", "favorite-apps"])[0], "prepovedano")
            for argv in (["which", "xdotool"], ["dpkg-query", "-W", "xdotool"], ["apt-cache", "policy", "xdotool"]):
                self.assertNotEqual(r(argv)[0], "prepovedano", argv)
            self.assertEqual(r(["gdbus", "call", "--session", "--dest", "org.Cinnamon", "--object-path", "/org/Cinnamon", "--method", "org.Cinnamon.Eval", "1"])[0], "prepovedano")
        finally:
            shutil.rmtree(dom, ignore_errors=True)


class ZetonPravice(unittest.TestCase):
    """Neodvisni pregled 16. 12.: zeton se je zapisal s pravicami po umask in sele nato dobil 0600."""

    def setUp(self) -> None:
        import importlib.util
        from unittest import mock

        self.mock = mock
        self.dom = Path(tempfile.mkdtemp(prefix="lina-zeton-py-")).resolve()
        self.mapa = self.dom / ".config" / "Lina" / "podatki"
        self.datoteka = self.mapa / "lina-kernel.zeton"
        self.stara = os.umask(0o022)
        spec = importlib.util.spec_from_file_location("lina_kernel_zeton", SKRIPTA)
        self.modul = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.modul)
        okolje = {k: v for k, v in os.environ.items() if k != "LINA_KERNEL_TOKEN"}
        okolje["HOME"] = str(self.dom)
        self.okolje = mock.patch.dict(os.environ, okolje, clear=True)
        self.okolje.start()

    def tearDown(self) -> None:
        self.okolje.stop()
        os.umask(self.stara)
        shutil.rmtree(self.dom, ignore_errors=True)

    def test_zeton_nastane_z_0600_tudi_brez_chmod(self) -> None:
        # chmod po zapisu odpade (prekinitev): datoteka mora biti 0600 ze ob nastanku
        with self.mock.patch.object(Path, "chmod", lambda *a, **k: None):
            zeton = self.modul.preberi_ali_ustvari_zeton()
        self.assertEqual(self.datoteka.read_text("utf-8"), zeton)
        self.assertEqual(self.datoteka.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.mapa.stat().st_mode & 0o777, 0o700)

    def test_obstojeca_prekratka_0644_postane_0600(self) -> None:
        self.mapa.mkdir(parents=True)
        self.datoteka.write_text("x")
        self.datoteka.chmod(0o644)
        zeton = self.modul.preberi_ali_ustvari_zeton()
        self.assertEqual(self.datoteka.read_text("utf-8"), zeton)
        self.assertEqual(self.datoteka.stat().st_mode & 0o777, 0o600)

    def test_obstojeca_veljavna_0644_postane_0600(self) -> None:
        # datoteka stare razlicice: zeton ostane, pravice se zozijo
        self.mapa.mkdir(parents=True)
        star = "a" * 32
        self.datoteka.write_text(star)
        self.datoteka.chmod(0o644)
        self.assertEqual(self.modul.preberi_ali_ustvari_zeton(), star)
        self.assertEqual(self.datoteka.stat().st_mode & 0o777, 0o600)

    def test_ne_pise_skozi_simbolno_povezavo(self) -> None:
        self.mapa.mkdir(parents=True)
        tuja = self.dom / "tuja"
        tuja.write_text("tuja vsebina")
        self.datoteka.symlink_to(tuja)
        self.modul.preberi_ali_ustvari_zeton()
        self.assertEqual(tuja.read_text(), "tuja vsebina")

    def test_neuspel_zapis_se_javi(self) -> None:
        import io

        izhod = io.StringIO()
        with self.mock.patch.object(self.modul.os, "open", side_effect=PermissionError("x")), self.mock.patch.object(self.modul.sys, "stderr", izhod):
            zeton = self.modul.preberi_ali_ustvari_zeton()
        self.assertGreaterEqual(len(zeton), 16)
        self.assertIn("zetona ni bilo mogoce shraniti", izhod.getvalue())

    def test_hkraten_zagon_vzame_ze_zapisan_zeton(self) -> None:
        # drug zagon je zeton zapisal med preverbo in zapisom: velja njegov, ne prepise se
        self.mapa.mkdir(parents=True)
        drugi = "b" * 64
        pravi_open = os.open

        def open_z_dirko(pot, zastavice, *a):
            if not self.datoteka.exists():
                self.datoteka.write_text(drugi)
            return pravi_open(pot, zastavice, *a)

        with self.mock.patch.object(self.modul.os, "open", side_effect=open_z_dirko):
            self.assertEqual(self.modul.preberi_ali_ustvari_zeton(), drugi)
        self.assertEqual(self.datoteka.read_text(), drugi)

    def test_obstojeca_mapa_0755_postane_0700(self) -> None:
        self.mapa.mkdir(parents=True)
        self.mapa.chmod(0o755)
        self.modul.preberi_ali_ustvari_zeton()
        self.assertEqual(self.mapa.stat().st_mode & 0o777, 0o700)

    def test_branje_ne_sledi_povezavi_ki_nastane_po_preverbi(self) -> None:
        # okno med preverbo is_symlink in branjem: branje samo mora zavrniti povezavo
        self.mapa.mkdir(parents=True)
        tuja = self.dom / "tuja"
        tuja.write_text("c" * 40)
        self.datoteka.symlink_to(tuja)
        with self.mock.patch.object(Path, "is_symlink", lambda *a, **k: False):
            self.assertNotEqual(self.modul.preberi_ali_ustvari_zeton(), "c" * 40)
        self.assertEqual(tuja.read_text(), "c" * 40)

    def test_fifo_na_mestu_zetona_ne_blokira(self) -> None:
        import threading

        self.mapa.mkdir(parents=True)
        os.mkfifo(self.datoteka)
        izid: list[str] = []
        nit = threading.Thread(target=lambda: izid.append(self.modul.preberi_ali_ustvari_zeton()), daemon=True)
        nit.start()
        nit.join(3)
        self.assertFalse(nit.is_alive(), "branje ali zapis zetona je obvisel na FIFO")
        self.assertEqual(len(izid), 1)

    def test_mapa_kot_povezava_ne_spremeni_pravic_cilja(self) -> None:
        cilj = self.dom / "cilj"
        cilj.mkdir(mode=0o755)
        cilj.chmod(0o755)
        self.mapa.parent.mkdir(parents=True)
        self.mapa.symlink_to(cilj)
        self.modul.preberi_ali_ustvari_zeton()
        self.assertEqual(cilj.stat().st_mode & 0o777, 0o755)

    def test_zapis_pocaka_zaklep_in_vzame_zeton_drugega_zagona(self) -> None:
        # drugi zagon drzi zaklep in sele nato zapise zeton v prej prazno datoteko: ta zagon ga ne sme prepisati
        import fcntl
        import threading

        self.mapa.mkdir(parents=True)
        self.datoteka.write_text("")
        drugi = "d" * 64
        izid: list[str] = []
        with open(self.mapa / "lina-kernel.zeton.zaklep", "a") as zaklep:
            fcntl.flock(zaklep.fileno(), fcntl.LOCK_EX)
            nit = threading.Thread(target=lambda: izid.append(self.modul.preberi_ali_ustvari_zeton()))
            nit.start()
            time.sleep(0.3)
            self.datoteka.write_text(drugi)
            fcntl.flock(zaklep.fileno(), fcntl.LOCK_UN)
        nit.join(5)
        self.assertEqual(izid, [drugi])
        self.assertEqual(self.datoteka.read_text(), drugi)


class AdbAbsolutnaPot(unittest.TestCase):
    """Suricode 16. 12. (main 8aa3c03c): adb se je zagnal po imenu (iskanje po PATH), ne po absolutni poti."""

    def setUp(self) -> None:
        import importlib.util
        from unittest import mock

        self.mock = mock
        spec = importlib.util.spec_from_file_location("lina_kernel_adb", SKRIPTA)
        self.modul = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.modul)
        self.baza = Path(tempfile.mkdtemp(prefix="lina-adb-py-")).resolve()
        self.adb = self.baza / "bin" / "adb"
        self.adb.parent.mkdir()
        self.adb.write_text("#!/bin/sh\n")
        self.adb.chmod(0o755)
        self.klici: list[list[str]] = []

        def lazni_run(argv, **kw):
            self.klici.append(list(argv))
            return subprocess.CompletedProcess(argv, 0, "List of devices attached\n", "")

        self.run = mock.patch.object(self.modul.subprocess, "run", side_effect=lazni_run)
        self.run.start()
        self.h = self.modul.KernelHandler.__new__(self.modul.KernelHandler)
        self.h.adb_pot = str(self.adb)
        self.h.dovoli_izvajanje = False
        self.h._poslji_json = lambda *a, **k: None
        self.h._zavrni = lambda *a, **k: None

    def tearDown(self) -> None:
        self.run.stop()
        shutil.rmtree(self.baza, ignore_errors=True)

    def test_najdi_adb_vrne_absolutno_pot(self) -> None:
        with self.mock.patch.dict(os.environ, {"PATH": str(self.adb.parent)}):
            self.assertEqual(self.modul.najdi_adb(), str(self.adb))
        with self.mock.patch.dict(os.environ, {"PATH": str(self.baza / "prazno")}):
            self.assertEqual(self.modul.najdi_adb(), "")
        # povezava (SDK: /usr/bin/adb -> platform-tools/adb) ostane povezava: ovojnica se lahko zanasa na ime
        povezave = self.baza / "povezave"
        povezave.mkdir()
        (povezave / "adb").symlink_to(self.adb)
        with self.mock.patch.dict(os.environ, {"PATH": str(povezave)}):
            self.assertEqual(self.modul.najdi_adb(), str(povezave / "adb"))

    def test_stanje_zazene_adb_po_absolutni_poti(self) -> None:
        self.h._obdelaj_stanje(z_adb=True)
        self.assertEqual([k[0] for k in self.klici], [str(self.adb)])

    def test_ukaz_adb_po_absolutni_poti(self) -> None:
        self.h._preberi_json_telo = lambda: {"ukaz": ["devices"]}
        self.h._obdelaj_adb()
        self.assertEqual([k[0] for k in self.klici], [str(self.adb)])

    def test_brez_adb_ni_klica(self) -> None:
        self.h.adb_pot = ""
        self.h._preberi_json_telo = lambda: {"ukaz": ["devices"]}
        self.h._obdelaj_stanje(z_adb=True)
        self.h._obdelaj_adb()
        self.assertEqual(self.klici, [])


class OkoljeLininegaZaslona(unittest.TestCase):
    """F1: okolje_otroka doda DISPLAY/XAUTHORITY Lininega zaslona samo za veljaven zapis v mapi podatkov."""

    def setUp(self) -> None:
        import importlib.util

        spec = importlib.util.spec_from_file_location("lina_kernel_zaslon", SKRIPTA)
        self.k = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.k)
        self.dir = Path(tempfile.mkdtemp(prefix="lina-zaslon-k-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.k.PODATKI_ZASLONA = self.dir

    def _pripravi(self, zapis: object = None, piskotek: bool = True) -> None:
        zapis = {"DISPLAY": ":47", "pid": os.getpid(), "zagon": ZAGON_TESTA} if zapis is None else zapis
        (self.dir / "linin-zaslon.okolje").write_text(zapis if isinstance(zapis, str) else json.dumps(zapis))
        if piskotek:
            (self.dir / "linin-zaslon.auth").write_text("")

    def _vticnica(self, n: int = 47) -> None:
        """Pravi unix vticnik kot X streznik (touch bi dal navadno datoteko, ki je kernel ne sme sprejeti)."""
        pot = Path(f"/tmp/.X11-unix/X{n}")
        if pot.exists():
            self.skipTest(f"X{n} je v uporabi")
        nova_mapa = not pot.parent.exists()
        if nova_mapa:
            pot.parent.mkdir()
            pot.parent.chmod(0o1777)
        sock = socket.socket(socket.AF_UNIX)
        sock.bind(str(pot))
        self.addCleanup(lambda: (sock.close(), pot.unlink(), pot.parent.rmdir() if nova_mapa else None))

    def _brez(self, razlog: str) -> None:
        self.assertNotIn("DISPLAY", self.k.okolje_otroka(), razlog)

    def test_brez_zapisa_okolje_ostane_staro(self) -> None:
        self._brez("prazna mapa")

    def test_veljaven_zapis_doda_display_in_piskotek(self) -> None:
        self._vticnica()
        self._pripravi()
        o = self.k.okolje_otroka()
        self.assertEqual((o["DISPLAY"], o["XAUTHORITY"]), (":47", str(self.dir / "linin-zaslon.auth")))

    def test_neveljavni_zapisi_se_prezrejo(self) -> None:
        self._vticnica()
        for zaslon in (":0", ":46", ":100", "tcp/evil:47", ":47\n", ":47.0", 47, None):
            self._pripravi({"DISPLAY": zaslon, "pid": os.getpid(), "zagon": ZAGON_TESTA})
            self._brez(repr(zaslon))
        for zapis in ("[]", "5", "ni json", '{"DISPLAY": ":47"}', json.dumps({"DISPLAY": ":47", "pid": True}), json.dumps({"DISPLAY": ":47", "pid": "1"})):
            self._pripravi(zapis)
            self._brez(zapis)

    def test_pid_z_drugim_casom_zagona_ni_preusmeritve(self) -> None:
        """Po sesutju Line (SIGKILL) se pid ponovno dodeli: zivi pid z drugim casom zagona ni Lina."""
        self._vticnica()
        self._pripravi({"DISPLAY": ":47", "pid": os.getpid(), "zagon": str(int(ZAGON_TESTA) + 1)})
        self._brez("pid je ponovno dodeljen")
        for zagon in (None, "", int(ZAGON_TESTA)):
            self._pripravi({"DISPLAY": ":47", "pid": os.getpid(), **({} if zagon is None else {"zagon": zagon})})
            self._brez(repr(zagon))

    def test_mrtev_pid_line_ni_preusmeritve(self) -> None:
        self._vticnica()
        p = subprocess.Popen(["true"])
        p.wait()
        self._pripravi({"DISPLAY": ":47", "pid": p.pid})
        self._brez("ostanek po sesutju Line")

    def test_navadna_datoteka_ni_x_vticnica(self) -> None:
        pot = Path("/tmp/.X11-unix/X48")
        if pot.exists():
            self.skipTest("X48 je v uporabi")
        nova_mapa = not pot.parent.exists()
        if nova_mapa:
            pot.parent.mkdir()
            pot.parent.chmod(0o1777)
        pot.touch()
        self.addCleanup(lambda: (pot.unlink(), pot.parent.rmdir() if nova_mapa else None))
        self._pripravi({"DISPLAY": ":48", "pid": os.getpid(), "zagon": ZAGON_TESTA})
        self._brez("navadna datoteka na mestu vticnice")

    def test_piskotek_okolje_povezava_fifo_velikost(self) -> None:
        self._vticnica()
        self._pripravi(piskotek=False)
        self._brez("brez piskotka")
        (self.dir / "linin-zaslon.auth").symlink_to("/etc/passwd")
        self._brez("piskotek je povezava")
        (self.dir / "linin-zaslon.auth").unlink()
        (self.dir / "linin-zaslon.auth").write_text("")
        okolje = self.dir / "linin-zaslon.okolje"
        okolje.unlink()
        okolje.symlink_to("/etc/passwd")
        self._brez("okolje je povezava")
        okolje.unlink()
        os.mkfifo(okolje)
        self._brez("okolje je FIFO (ne sme zatakniti)")
        okolje.unlink()
        okolje.write_text(json.dumps({"DISPLAY": ":47", "pid": os.getpid(), "zagon": ZAGON_TESTA, "x": "a" * 5000}))
        self._brez("prevelika datoteka")

    # --- lastno vodilo seje (F1: AT-SPI na Lininem zaslonu) ---

    def _vodilo(self, guid: bool = True) -> str:
        """Pravi unix vticnik <podatki>/linin-zaslon-run/bus (kot ga naredi dbus-daemon --address) in mapa vodila 0700."""
        run = self.dir / "linin-zaslon-run"
        run.mkdir(mode=0o700)
        os.chmod(run, 0o700)
        pot = run / "bus"
        sock = socket.socket(socket.AF_UNIX)
        sock.bind(str(pot))
        self.addCleanup(sock.close)
        return f"unix:path={pot}" + (",guid=" + "a1" * 16 if guid else "")

    def _zapisi(self, dbus: object) -> None:
        self._pripravi({"DISPLAY": ":47", "pid": os.getpid(), "zagon": ZAGON_TESTA, "dbus": dbus})

    def test_vodilo_veljavno_doda_vodilo_run_in_dostopnost(self) -> None:
        self._vticnica()
        naslov = self._vodilo()
        self._zapisi(naslov)
        o = self.k.okolje_otroka()
        self.assertEqual(o["DBUS_SESSION_BUS_ADDRESS"], naslov)
        self.assertEqual(o["XDG_RUNTIME_DIR"], str(self.dir / "linin-zaslon-run"))
        self.assertEqual((o["GTK_A11Y"], o["QT_ACCESSIBILITY"], o["XDG_SESSION_TYPE"]), ("atspi", "1", "x11"))
        self.assertFalse(o["XDG_RUNTIME_DIR"].startswith("/run/user"))

    def test_vodilo_brez_guid_je_veljavno(self) -> None:
        self._vticnica()
        self._zapisi(self._vodilo(guid=False))
        self.assertIn("DBUS_SESSION_BUS_ADDRESS", self.k.okolje_otroka())

    def test_vodilo_neveljavni_naslovi_dajo_samo_zaslon(self) -> None:
        self._vticnica()
        pravi = self._vodilo()
        drugo = Path(tempfile.mkdtemp(prefix="dbus-", dir="/tmp")) / "bus"  # vodilo uporabnikove seje iz /tmp (dbus-launch): NE
        ds = socket.socket(socket.AF_UNIX)
        ds.bind(str(drugo))
        self.addCleanup(lambda: (ds.close(), drugo.unlink(), drugo.parent.rmdir()))
        for naslov in ("unix:path=/run/user/1000/bus", f"unix:path={drugo}", "unix:abstract=/tmp/dbus-abcdef", "tcp:host=evil,port=1",
                       pravi + ";unix:path=/x", pravi.replace("linin-zaslon-run/", "linin-zaslon-run/../linin-zaslon-run/"),
                       pravi.split(",")[0] + ",guid=short", pravi + ",x=y", pravi + "\n", 5, None, ["x"]):
            self._zapisi(naslov)
            o = self.k.okolje_otroka()
            self.assertEqual(o.get("DISPLAY"), ":47", repr(naslov))
            self.assertNotIn("DBUS_SESSION_BUS_ADDRESS", o, repr(naslov))
            self.assertNotIn("XDG_RUNTIME_DIR", o, repr(naslov))

    def test_vodilo_povezava_na_tujo_vticnico(self) -> None:
        self._vticnica()
        tuja = Path(tempfile.mkdtemp(prefix="dbus-", dir="/tmp")) / "bus"
        ds = socket.socket(socket.AF_UNIX)
        ds.bind(str(tuja))
        self.addCleanup(lambda: (ds.close(), tuja.unlink(), tuja.parent.rmdir()))
        run = self.dir / "linin-zaslon-run"
        run.mkdir(mode=0o700)
        (run / "bus").symlink_to(tuja)
        self._zapisi(f"unix:path={run / 'bus'}")
        self.assertNotIn("DBUS_SESSION_BUS_ADDRESS", self.k.okolje_otroka(), "povezava na uporabnikovo vodilo")

    def test_vodilo_navadna_datoteka_namesto_vticnice(self) -> None:
        self._vticnica()
        run = self.dir / "linin-zaslon-run"
        run.mkdir(mode=0o700)
        (run / "bus").touch()
        self._zapisi(f"unix:path={run / 'bus'}")
        self.assertNotIn("DBUS_SESSION_BUS_ADDRESS", self.k.okolje_otroka())

    def test_vodilo_mapa_run_napacna(self) -> None:
        self._vticnica()
        naslov = self._vodilo()
        run = self.dir / "linin-zaslon-run"
        self._zapisi(naslov)
        for nacin in (0o755, 0o750, 0o770, 0o705):
            os.chmod(run, nacin)
            self.assertNotIn("DBUS_SESSION_BUS_ADDRESS", self.k.okolje_otroka(), f"mapa {oct(nacin)}")
        os.chmod(run, 0o700)
        self.assertIn("DBUS_SESSION_BUS_ADDRESS", self.k.okolje_otroka())
        shutil.rmtree(run)
        run.symlink_to("/etc")
        self.assertNotIn("DBUS_SESSION_BUS_ADDRESS", self.k.okolje_otroka(), "mapa je povezava")
        run.unlink()
        self.assertNotIn("DBUS_SESSION_BUS_ADDRESS", self.k.okolje_otroka(), "mape ni")

    def test_vodilo_run_iz_zapisa_se_ne_uposteva(self) -> None:
        self._vticnica()
        naslov = self._vodilo()
        self._pripravi({"DISPLAY": ":47", "pid": os.getpid(), "zagon": ZAGON_TESTA, "dbus": naslov, "run": "/etc"})
        self.assertEqual(self.k.okolje_otroka()["XDG_RUNTIME_DIR"], str(self.dir / "linin-zaslon-run"))


if __name__ == "__main__":
    unittest.main()
