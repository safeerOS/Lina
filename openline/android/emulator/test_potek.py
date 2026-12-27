"""Celoten potek preizkusa na laznem telefonu: vse v redu = 0, vsaka posamezna okvara = 1 in ime pravega koraka."""
import contextlib
import io
import re
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from unittest import mock

import preveri as p

VSI = {j: p.napisi(j) for j in p.JEZIKI}
DATOTEKE = "com.google.android.documentsui"


class LazniTelefon:
    """Emulator z Lino v spominu; [okvara] pove, kaj na njem ne dela."""

    izdana = "0.2.63"

    def __init__(self, okvara: str = "", nova: str = "0.2.64"):
        self.nova = nova
        self.okvara, self.ura = okvara, 0.0
        self.jezik, self.razlicica, self.stari_seznam, self.blokirane, self.vloga = "en", "", "", "", False
        self.izpis = ""  # datoteka zadnjega uspelega »uiautomator dump«
        self.zaslon, self.zavihek, self.namen, self.mapa, self.pripeto = "dom", "tab_home", "", "Recent", []
        self.klici, self.zavrnjen, self.datoteke, self.dnevnik = "", False, [], ""
        self.oznacene = []  # izbira v aplikaciji Datoteke; »Share« je ne pocisti, odprto okno jo ohrani (DirectoryFragment, documentLaunchMode)
        self.iskano = None  # besedilo v iskalnem polju Datotek; None: iskanje ni odprto
        self.poslane, self.pregledane = [], []  # »adb push« takoj po zagonu emulatorja: datoteka je na disku, izbirnik jo pokaze sele po pregledu medijev (CI 24. 12. 2026: »No items«)
        self.poskusi = {}  # takoj po zagonu shramba zapis zavrne, adb pa vseeno izpise tudi »1 file pushed« (CI 24. 12. 2026, tek 51546391588)
        self.izbirnik_ostal = False  # izbirnik je v Linini nalogi: po ustavitvi Line ga navaden »am start« spet pokaze namesto Line (CI 24. 12. 2026)
        self.zaganjalnik = False  # prvi izpis po odprtju je lahko se domaci zaslon telefona; njegov »Home« je sredi zaslona
        self.velikost, self.gostota, self.velikosti = "1080x2400", 420, set()  # Pixel 6: 411 dp; sirok zaslon je tablica ali lezec telefon
        # zasuk se na zaslonu pozna sele cez nekaj sekund; samodejni zasuk je lahko izklopljen ali (null) ni nastavljen
        self.zasuk, self.prejsnji_zasuk, self.zasukan_ob, self.samodejno = 0, 0, 0.0, "null" if okvara == "samodejni zasuk ni nastavljen" else "0"
        self.odpovedi = {"dnevnik se ne odzove": "logcat", "slike ni": "exec-out"}.get(okvara)  # enkrat, nato spet dela
        self.ime_vprasano, self.ime_okno, self.ime_zamik = True, False, 0  # okno z imenom in spolom ima sele nova razlicica, pokaze pa se tik za zavihki (CI 27. 12. 2026, tek 52059013354)
        self.ime_zavrnjeno = False
        self.potrjeno = False  # opozorilo ob prvi uporabi je ob vsakem odprtju cez zavihke, dokler ga uporabnik ne potrdi

    def elementi(self) -> list[tuple]:
        """(besedilo, opis, paket, na_voljo, kaj naredi tap)"""
        n = VSI[self.jezik]
        if self.zaslon == "lina" and not self.potrjeno:
            zadaj = [(n[k], "", p.PAKET, True, None) for k in ("tab_home", "tab_calls", "tab_chat")] if self.okvara == "izgubljena potrditev, zavihki vidni" else []
            return zadaj + [(n["first_run_title"], "", p.PAKET, True, None), (n["first_run_later"], "", p.PAKET, True, None), (n["first_run_ok"], "", p.PAKET, True, ("razumem", ""))]
        if self.zaslon == "lina" and self.ime_okno and not self.ime_zamik:
            return [(n["name_title"], "", p.PAKET, True, None)] + ([] if self.okvara == "imena ni mogoce zavrniti" else [(n["not_now"], "", p.PAKET, True, ("ne zdaj", ""))])
        if self.zaslon == "lina":
            z = [(n[k], "", p.PAKET, True, ("zavihek", k)) for k in ("tab_home", "tab_calls", "tab_chat")]
            z += [("", n["settings_title"], p.PAKET, True, ("zavihek", "nastavitve"))]
            if self.zavihek == "nastavitve" and self.okvara != "nastavitve prazne":
                z.append((n["set_menu_memory"], "", p.PAKET, True, None))
            if self.okvara == "okno cez Lino" and self.jezik == "de" and self.zavihek == "tab_chat":
                return [("System UI isn't responding", "", "android", True, None)]
            if (self.okvara == "tuj napis" and self.jezik == "de") or (self.okvara == "izpis pade" and self.jezik == "de" and self.zavihek == "tab_chat"):
                z.append((VSI["en"]["chat_attach"], "", p.PAKET, True, None))
            if self.zavihek == "tab_home":  # klici so na zaslonu za ploscico »Sprejeti«; zavihek Klici je samo klicalnik (DomovPogled, DialerActivity)
                z += [(n["home_tile_calls"], "", p.PAKET, True, ("zavihek", "tab_calls")), (n["home_tile_summary"], "", p.PAKET, True, ("zavihek", "povzetek"))]
            if self.zavihek == "povzetek" and self.zavrnjen:
                z.append((f"{p.BLOKIRANA} · {n['call_rejected_blocked']}", "", p.PAKET, True, None))
            if self.zavihek == "tab_chat":
                z.append(("", n["chat_attach"], p.PAKET, True, ("izbirnik", "")))
                z += [("", ". ".join([n["chat_attach_remove"], *self.oznake(i, n)]).replace("%1$s", i), p.PAKET, True, None) if self.okvara != "priponka zavrnjena" else (n["chat_attach_too_big"].replace("%1$s", i), "", p.PAKET, True, None) for i in self.pripeto]
            return z
        if self.zaslon == "datoteke":
            if self.mapa == "Recent":
                return [("Recent", "", DATOTEKE, True, None), ("", "Show roots", DATOTEKE, True, ("koreni", ""))]
            if self.mapa == "koreni":
                return [("Downloads", "", DATOTEKE, True, ("prenosi", ""))]
            # CI 24. 12. 2026 (tek 51553217404): vse datoteke so na zaslonu, v izpisu pa je prva kartica dvakrat in zadnje ni; zadetek iskanja je prva kartica
            najdene = [i for i in self.datoteke if self.iskano in i and self.okvara != "iskanje ne najde"] if self.iskano is not None else self.datoteke
            z = [(i, "", DATOTEKE, not (self.okvara == "docx siv" and self.namen == "izberi" and i.endswith(".docx")), ("datoteka", i)) for i in najdene[:1] + najdene[:-1]]
            z += [(self.iskano, "", DATOTEKE, True, ("polje", ""))] if self.iskano is not None else [("", "Search", DATOTEKE, True, ("isci", ""))]
            return z + ([("", "Share", DATOTEKE, True, ("deli", ""))] if self.oznacene and self.namen != "izberi" else [])
        if self.zaslon == "deli" and self.okvara != "ni med cilji" and not (self.okvara == "docx ni v filtru" and len(self.oznacene) == 1 and self.oznacene[0].endswith(".docx")):
            return [(VSI["en"]["app_name"], "", "com.android.intentresolver", True, ("v lino", ""))]
        return []

    def sirok(self) -> bool:
        """PostavitevSirine: navigacija je ob levem robu od 600 dp."""
        sirina, visina = map(int, self.velikost.split("x"))
        return (visina if (self.zasuk if self.ura >= self.zasukan_ob else self.prejsnji_zasuk) else sirina) * 160 // self.gostota >= 600

    def oznake(self, ime: str, n: dict[str, str]) -> list[str]:
        """Kaj Lina pove o dokumentu; »rezerva«: WebView ne dela, bere Kotlinov bralnik."""
        skrito = [n["chat_attach_hidden_text"]] if "skrito" in ime and self.okvara != "skrito zamolcano" else []
        return [" ".join(skrito + [n["chat_attach_unverified"]])] if ime.endswith((".docx", ".odt")) and self.okvara == "rezerva" else skrito

    def tap(self, x: int, y: int, dolg: bool) -> None:
        _, _, _, na_voljo, dejanje = self.elementi()[y // 100]
        if not dejanje or not na_voljo:
            return
        kaj, ime = dejanje
        if kaj == "zavihek" and not (self.okvara == "zavihek se ne odpre" and self.jezik == "de" and ime == "tab_calls"):
            self.zavihek = ime
        elif kaj == "razumem":
            self.potrjeno = self.okvara != "potrditev ne prime"
            self.ime_okno, self.ime_zamik = not self.ime_vprasano, 1
        elif kaj == "ne zdaj":
            self.ime_okno, self.ime_vprasano, self.ime_zavrnjeno = self.okvara == "ime ostane odprto", self.okvara != "ime vprasa znova", True
        elif kaj == "izbirnik":
            self.zaslon, self.mapa, self.namen, self.iskano = "datoteke", "Recent", "izberi", None
        elif kaj in ("koreni", "prenosi"):
            self.mapa = kaj
        elif kaj == "isci":
            self.iskano = ""
        elif kaj == "datoteka":
            self.izbrana = ime
            if dolg:
                self.oznacene.append(ime)
            elif self.namen == "izberi":
                self.v_lino()
        elif kaj == "deli":
            self.zaslon = "deli"
        elif kaj == "v lino":
            self.v_lino()

    def v_lino(self) -> None:
        self.zaslon, self.zavihek = "lina", "tab_chat"
        self.pripeto += [self.izbrana] if self.namen == "izberi" else self.oznacene
        if self.okvara == "sesutje" and "velik" in self.izbrana:
            self.dnevnik = f"FATAL EXCEPTION: main\nProcess: {p.PAKET}, PID: 7\njava.lang.OutOfMemoryError"

    def adb(self, a: list[str], vhod: bytes | None) -> str:
        if a[0] == "install":
            nova = "-r" in a
            stara = self.okvara.removeprefix("izdana ") if self.okvara.startswith("izdana ") else self.izdana
            self.razlicica = self.nova if nova and self.okvara != "stara razlicica" else stara
            if nova and self.okvara != "seznam ni prenesen":  # NezeleniTelefon.prenesiStare: samo stevke, kot jih je hranila 0.2.63
                self.blokirane = self.stari_seznam
            if nova and self.okvara.startswith("izgubljena potrditev"):
                self.potrjeno = False
            if (nova or p.cifre(self.razlicica) >= (0, 2, 65)) and (not self.ime_zavrnjeno or self.okvara == "odgovor izgubljen"):
                self.ime_vprasano = self.okvara == "imena ne vprasa"
            if nova and self.okvara == "izgubljen jezik":
                self.jezik = "en"
            return "Success"
        if a[0] == "push" and p.Path(a[1]).is_file():
            ime = a[2].rsplit("/", 1)[1]
            self.poskusi[ime] = self.poskusi.get(ime, 0) + 1
            if self.okvara == "shramba zavraca" or (self.okvara == "shramba po zagonu se ni pripravljena" and self.poskusi[ime] < 3):
                return f"{a[1]}: 1 file pushed, 0 skipped. (150 bytes in 0.000s)\nadb: error: failed to copy '{a[1]}' to '{a[2]}': remote couldn't create file: Operation not permitted\n"
            self.poslane.append(ime)
            return "1 file pushed\n"
        if a[0] == "logcat" and "-c" in a:
            self.dnevnik = ""
        if a[0] == "logcat" and "-d" in a:
            return self.dnevnik
        if a[:2] == ["emu", "gsm"] and self.okvara in ("KO: unknown command", "error: device offline", "adb: device 'emulator-5584' not found"):
            return self.okvara
        if a[:2] == ["emu", "gsm"]:
            if a[2] == "call":
                blokiran = a[3].removeprefix("+") in self.blokirane.split("\n") and self.vloga
                self.zavrnjen = self.zavrnjen or (blokiran and self.okvara != "brez zapisa")
                zvoni = (not blokiran or self.okvara == "blokiran zvoni") and self.okvara != "klica ni"
                # Telecom stanje RINGING zapise tudi zavrnjenemu klicu, z razlogom »blocking call«
                self.klici += "12:00:00.000 - SET_RINGING (successful incoming call):CCFC@1\n12:00:00.100 - START_RINGER:CCFC@1\n" if zvoni else "" if self.okvara == "klica ni" else "12:00:00.000 - SET_RINGING (blocking call):CCFC@1\n"
        return self.lupina(a[1], vhod) if a[0] == "shell" else ""

    def lupina(self, u: str, vhod: bytes | None) -> str:
        if u.startswith("getprop"):
            return {"velika kopica": "256m\n", "neznana kopica": "\n"}.get(self.okvara, "192m\n") if "heapgrowthlimit" in u else "1\n"
        if m := re.search(r"shared_prefs/(\w+)\.xml", u):
            v = {s.get("name"): s.text for s in ET.fromstring(vhod.decode()).iter("string")}
            self.jezik, self.stari_seznam = v.get("mode", self.jezik), v.get("blocked", self.stari_seznam) if m[1] == "lina_scam" else self.stari_seznam
        if u.startswith("am force-stop"):
            self.izbirnik_ostal = self.zaslon == "datoteke" and self.namen == "izberi"
            self.zaslon, self.pripeto = "dom", []
        if (m := re.fullmatch(r"content call --uri content://media --method scan_file --arg /storage/emulated/0/Download/(\S+)", u)) and m[1] in self.poslane:
            if self.okvara == "pregled medijev ne dela":
                return "java.lang.SecurityException\n"
            self.pregledane.append(m[1])
            if m[1] not in self.datoteke and self.pregledane.count(m[1]) >= (3 if self.okvara == "pregled medijev prime sele tretjic" else 1):
                self.datoteke.append(m[1])
        if m := re.fullmatch(r"content query --uri content://media/external/downloads --projection _display_name --where \"_display_name='(\S+)'\"", u):
            return f"Row: 0 _display_name={m[1]}" if m[1] in self.datoteke else f"java.lang.IllegalArgumentException: Invalid token {m[1]}" if self.okvara == "pregled medijev ne dela" else "No result found."
        if u.startswith("input text ") and self.zaslon == "datoteke" and self.iskano is not None:
            self.iskano = u.removeprefix("input text ")
        if u.startswith("am start") and self.izbirnik_ostal and "--activity-clear-task" not in u:
            self.zaslon, self.mapa, self.namen = "datoteke", "prenosi", "izberi"
        elif u.startswith("am start"):
            nova = "VIEW_DOWNLOADS" in u
            if nova:
                self.iskano = None
                self.oznacene = [] if "--activity-clear-task" in u else self.oznacene
            self.zaslon, self.mapa, self.namen = ("datoteke", "prenosi", "") if nova else ("lina", self.mapa, "")
            self.zavihek = self.zavihek if nova else "tab_home"
            self.zaganjalnik = not nova
            self.ime_okno, self.ime_zamik = not nova and self.potrjeno and not self.ime_vprasano, 1
        if m := re.search(r"wm size (\d+x\d+|reset)", u):
            self.velikost = "1080x2400" if m[1] == "reset" else m[1]
            self.velikosti.add(self.velikost)
        if m := re.search(r"wm density (\d+|reset)", u):
            self.gostota = 420 if m[1] == "reset" else int(m[1])
            if self.okvara == "sesutje na tablici" and self.gostota == 240:
                self.dnevnik = f"FATAL EXCEPTION: main\nProcess: {p.PAKET}, PID: 7\njava.lang.IllegalStateException"
        if u == "wm density":
            return "Physical density: 420\n" + (f"Override density: {self.gostota}\n" if self.gostota != 420 else "")
        if u == "settings get system user_rotation":
            return f"{self.zasuk}\n"
        if u == "settings get system accelerometer_rotation":
            return {"zasuk ni prebran": "", "zasuk ni dovoljen": "java.lang.SecurityException: get\n"}.get(self.okvara, f"{self.samodejno}\n")
        if (m := re.search(r"user_rotation (\d)", u)) and int(m[1]) != self.zasuk:
            self.prejsnji_zasuk, self.zasuk, self.zasukan_ob = self.zasuk, int(m[1]), self.ura + 6
        if m := re.search(r"put system accelerometer_rotation (\d)|(delete) system accelerometer_rotation", u):
            self.samodejno = m[1] or "null"
        if u.startswith("cmd role add"):
            self.vloga = self.vloga or ("role.DIALER" in u and self.okvara != "ni za klice")
        if u.startswith("cmd role get"):
            return p.PAKET if self.vloga else "com.google.android.dialer"
        if u.startswith("dumpsys package"):
            return f"versionName={self.razlicica}"
        if u == "dumpsys telecom":
            return self.klici
        if m := re.match(r"input tap (\d+) (\d+)", u):
            self.tap(int(m[1]), int(m[2]), False)
        if m := re.match(r"input swipe (\d+) (\d+) \1 \2 ", u):
            self.tap(int(m[1]), int(m[2]), True)
        if u.startswith("rm -f /sdcard/lina-zaslon.xml"):
            self.izpis = ""
        if "uiautomator dump" in u and not (self.okvara == "izpis pade" and self.zaslon == "lina" and self.jezik == "de" and self.zavihek == "tab_chat"):
            h = ET.Element("hierarchy")
            tuje, self.zaganjalnik = [("", ime, "com.google.android.apps.nexuslauncher", True, None) for ime in ("", "", "", "", "Home")] if self.zaganjalnik else [], False
            stranski, zavihki = self.sirok() and self.okvara != "meni spodaj", ("tab_home", "tab_calls", "tab_chat")
            for i, (b, o, paket, da, dejanje) in enumerate(tuje or self.elementi()):
                k = zavihki.index(dejanje[1]) if dejanje and dejanje[0] == "zavihek" and dejanje[1] in zavihki else None
                levo, desno = (0, 1000) if k is None else (0, 130) if stranski else (k * 333, k * 333 + 333)  # spodaj so zavihki drug ob drugem
                ET.SubElement(h, "node", {"text": b, "content-desc": o, "package": paket, "enabled": str(da).lower(), "selected": str(dejanje == ("zavihek", self.zavihek)).lower(), "resource-id": f"{DATOTEKE}:id/search_src_text" if dejanje == ("polje", "") else "", "bounds": f"[{levo},{i * 100}][{desno},{i * 100 + 90}]"})
            self.ime_zamik = 0 if not tuje else self.ime_zamik
            self.izpis = "<?xml version='1.0' ?>" + ET.tostring(h, encoding="unicode")
        if u.startswith("cat /sdcard/lina-zaslon.xml"):
            return self.izpis or "cat: /sdcard/lina-zaslon.xml: No such file or directory"
        return ""

    def run(self, ukaz, input=None, **_):
        if self.odpovedi and ukaz[3] == self.odpovedi:
            self.odpovedi = None
            raise subprocess.TimeoutExpired(ukaz, 120)
        return subprocess.CompletedProcess(ukaz, 0, self.adb(ukaz[3:], input).encode(), b"")

    def spi(self, s: float) -> None:
        self.ura += s


def pozeni(okvara: str = "", nova: str = "0.2.64") -> tuple[int, str]:
    t, izpis = LazniTelefon(okvara, nova), io.StringIO()
    pozeni.telefon = t
    with tempfile.TemporaryDirectory() as mapa:
        argi = ["preveri.py", "--serijska", "emulator-5584", "--stara", "stara.apk", "--nova", "nova.apk", "--slike", mapa, "--razlicica", nova]
        # 47 MB datoteka za potek ni pomembna; ura tece s spanjem in z vsakim pogledom nanjo
        with mock.patch.object(p.subprocess, "run", t.run), mock.patch.object(p.time, "sleep", t.spi), \
                mock.patch.object(p.time, "monotonic", lambda: t.spi(0.2) or t.ura), mock.patch.object(sys, "argv", argi), \
                mock.patch.dict(p.os.environ, {"RUNNER_TEMP": mapa}), mock.patch.object(p.random.Random, "randbytes", lambda *_: b"x"), contextlib.redirect_stdout(izpis):
            return p.main(), izpis.getvalue()


class Potek(unittest.TestCase):
    def test_vse_v_redu(self):
        koda, izpis = pozeni()
        self.assertEqual(koda, 0, izpis)
        self.assertRegex(izpis, r"SKUPAJ 18 od 18, neuspelih 0")

    def test_postavitev_na_sirokem_zaslonu(self):
        """Opozorilo izdaje ne ustavi, je pa v izpisu; zaslon se po koraku vedno vrne."""
        vsi = [f"postavitev: {i}" for i in p.ZASLONI]
        self.assertEqual(re.findall(r"^OK  (postavitev: .*)$", pozeni()[1], re.M), vsi)
        for okvara, razlog in {"meni spodaj": "ni ob levem robu", "nastavitve prazne": "seznama nastavitev ni"}.items():
            with self.subTest(okvara):
                koda, izpis = pozeni(okvara)
                self.assertEqual((koda, re.findall(r"^OPOZORILO  (.*?) \|", izpis, re.M)), (0, vsi), izpis)
                self.assertIn(razlog, izpis)
                t = pozeni.telefon
                self.assertEqual((t.velikost, t.gostota, t.zasuk, t.samodejno, t.velikosti), ("1080x2400", 420, 0, "0", {"1200x1920", "1080x2400"}))

    def test_sesutje_v_neobveznem_koraku_ustavi_izdajo(self):
        koda, izpis = pozeni("sesutje na tablici")
        self.assertEqual((koda, re.findall(r"^NE  (.*?) \|", izpis, re.M)), (1, ["postavitev: tablica pokonci", "postavitev: tablica leze"]), izpis)
        self.assertEqual(izpis.count("SESUTJE:"), 2)
        self.assertRegex(izpis, r"SKUPAJ 18 od 18, neuspelih 2")

    def test_samodejni_zasuk_ostane_kot_je_bil(self):
        pozeni("samodejni zasuk ni nastavljen")
        self.assertEqual(pozeni.telefon.samodejno, "null")

    def test_neprebran_zasuk_ostane_kot_je_bil(self):
        """Prazen ali neveljaven odgovor ni »ni nastavljeno«: nastavitve ni dovoljeno ne spremeniti ne izbrisati."""
        for okvara, videno in {"zasuk ni prebran": "''", "zasuk ni dovoljen": "'java.lang.SecurityException: get'"}.items():
            with self.subTest(okvara):
                koda, izpis = pozeni(okvara)
                t = pozeni.telefon
                self.assertEqual((t.samodejno, t.zasuk, t.velikosti), ("0", 0, set()), izpis)
                self.assertEqual((koda, izpis.count(f"zasuka ni mogoče prebrati, zato ostane, kot je: accelerometer_rotation = {videno}")), (0, len(p.ZASLONI)), izpis)

    def test_odpoved_po_koraku_ne_skrije_drugih(self):
        """Neprebran dnevnik lahko skriva sesutje, zato korak pade; brez slike se izdaja ne ustavi."""
        for okvara, (koda, neuspeli, vrstica) in {"dnevnik se ne odzove": (1, 1, "NE  kopica aplikacije | dnevnik sesutij ni prebran: TimeoutExpired"), "slike ni": (0, 0, "OPOZORILO  slike »konec kopica aplikacije« ni: TimeoutExpired")}.items():
            with self.subTest(okvara):
                k, izpis = pozeni(okvara)
                self.assertEqual(k, koda, izpis)
                self.assertIn(vrstica, izpis)
                self.assertRegex(izpis, rf"SKUPAJ 18 od 18, neuspelih {neuspeli}\n")

    def test_posodobitev_z_razlicice_ki_za_ime_ze_vprasa(self):
        """Po izdaji 0.2.65 za ime vprasa ze stara razlicica; »Ne zdaj« mora posodobitev preziveti."""
        koda, izpis = pozeni("izdana 0.2.65", "0.2.66")
        self.assertEqual(koda, 0, izpis)
        with mock.patch.object(LazniTelefon, "izdana", "0.2.65"):
            for okvara, razlog in {"odgovor izgubljen": "kljub »Ne zdaj« znova vprasa", "imena ne vprasa": "stara razlicica: Lina ne vprasa"}.items():
                with self.subTest(okvara):
                    koda, izpis = pozeni(okvara, "0.2.66")
                    self.assertEqual(koda, 1, izpis)
                    self.assertIn(razlog, izpis)

    def test_starejsa_izdaja_po_stevilih(self):
        self.assertEqual(pozeni("izdana 0.2.9")[0], 0)

    def test_pregled_medijev_se_ponovi(self):
        self.assertEqual(pozeni("pregled medijev prime sele tretjic")[0], 0)

    def test_zavrnjen_prenos_se_ponovi(self):
        koda, izpis = pozeni("shramba po zagonu se ni pripravljena")
        self.assertEqual(koda, 0, izpis)

    def test_vsaka_okvara_ustavi_izdajo(self):
        deli, izbirnik = [f"deli: lina-{i}" for i in ("preizkus.zip", "ponudba.docx", "velik.zip")], [f"izbirnik: lina-{i}" for i in ("preizkus.zip", "ponudba.docx")]
        bralnik = [f"bralnik: lina-{i}" for i in ("racun.docx", "skrito.docx", "dopis.odt")]
        for okvara, (koraki, razlog) in {
            "velika kopica": (["kopica aplikacije"], "najvec sme biti 192m"), "neznana kopica": (["kopica aplikacije"], "najvec sme biti 192m"), "stara razlicica": (["posodobitev cez izdano razlicico"], "po posodobitvi razlicica ni 0.2.64"),
            "izgubljen jezik": (["posodobitev cez izdano razlicico"], "izgubila izbrani jezik"),
            "imena ne vprasa": (["posodobitev cez izdano razlicico"], "ne vprasa za ime"), "imena ni mogoce zavrniti": (["posodobitev cez izdano razlicico"], "ni mogoce zavrniti"),
            "ime ostane odprto": (["posodobitev cez izdano razlicico"], "ime ostane"), "ime vprasa znova": (["posodobitev cez izdano razlicico"], "znova vprasa za ime"),
            "potrditev ne prime": (["posodobitev cez izdano razlicico"], "po potrditvi opozorila"), **{o: (["posodobitev cez izdano razlicico"], "znova zahteva potrditev opozorila") for o in ("izgubljena potrditev", "izgubljena potrditev, zavihki vidni")},
            "izdana 0.2.64": (["posodobitev cez izdano razlicico"], "ni starejsa od preizkusane"), "izdana 0.10.1": (["posodobitev cez izdano razlicico"], "ni starejsa od preizkusane"),
            "zavihek se ne odpre": (["jezik de"], "se zavihek ne odpre"), **{o: (["blokiran in obicajen klic"], "konzola emulatorja") for o in ("KO: unknown command", "error: device offline", "adb: device 'emulator-5584' not found")},
            "tuj napis": (["jezik de"], "besedilo iz drugega jezika"), "izpis pade": (["jezik de"], "ni Linine vsebine"), "okno cez Lino": (["jezik de"], "ni Linine vsebine"),
            "seznam ni prenesen": (["blokiran in obicajen klic"], "blokiran klic je zvonil"), "ni za klice": (["blokiran in obicajen klic"], "ni postala aplikacija za klice"), "docx siv": (izbirnik[1:] + bralnik[:2], "siv in se ne da izbrati"),
            "rezerva": (bralnik, "ni mogla preveriti"), "skrito zamolcano": (bralnik[1:2], "izpustila skrito besedilo"),
            "pregled medijev ne dela": (["datoteke v prenosih"] + izbirnik + bralnik + deli, "lina-dopis.odt; push: 1 file pushed; pregled: java.lang.SecurityException"),
            "shramba zavraca": (["datoteke v prenosih"] + izbirnik + bralnik + deli, "Operation not permitted"),
            "iskanje ne najde": (bralnik[2:], "ni med datotekami"), "ni med cilji": (deli, "ni med aplikacijami za deljenje"), "docx ni v filtru": (deli[1:2], "ni med aplikacijami za deljenje"), "sesutje": (deli[2:], "OutOfMemoryError"),
            "priponka zavrnjena": (izbirnik + bralnik + deli, "ni med priponkami"), "blokiran zvoni": (["blokiran in obicajen klic"], "blokiran klic je zvonil; sled: 12:00:00.000 - SET_RINGING"),
            "brez zapisa": (["blokiran in obicajen klic"], "ni zapisa o zavrnjenem klicu"), "klica ni": (["blokiran in obicajen klic"], "obicajen klic ni zvonil"),
        }.items():
            with self.subTest(okvara):
                koda, izpis = pozeni(okvara)
                self.assertEqual((koda, re.findall(r"^NE  (.*?) \|", izpis, re.M)), (1, koraki), izpis)
                self.assertIn(razlog, izpis)


if __name__ == "__main__":
    unittest.main()
