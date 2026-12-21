"""Lina 0.2.51 (Skydive 3 in 5): ciste funkcije pomocnika lina-atspi.py - okvir »pokaži« in pregled gesel pred sliko.
Brez AT-SPI, brez GTK in brez zaslona (lazna vozlisca). Zagon: python3 -m unittest -v scripts/test_lina_atspi.py
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

SKRIPTA = Path(__file__).resolve().parent / "lina-atspi.py"
_spec = importlib.util.spec_from_file_location("lina_atspi", SKRIPTA)
la = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(la)
# stari testi uporabljajo izmisljene PID: pravi /proc ne sme odlocati (razred SafeerOs ga preizkusi posebej)
_PRAVI_JE_SAFEER_OS = getattr(la, "je_safeer_os", None)
la.je_safeer_os = lambda pid: False


class _Vloga:
    PASSWORD_TEXT = 1


class _Stanje:
    EDITABLE = "urejljivo"


class _Atspi:
    Role = _Vloga
    StateType = _Stanje


class _Mnozica:
    def __init__(self, s):
        self._s = s

    def contains(self, x):
        return x in self._s


class _Vozl:
    def __init__(self, vloga=0, ime="", atributi=None, stars=None, vnos=False, vloga_ime="label"):
        self._v, self._i, self._a, self._s, self._vnos, self._vi = vloga, ime, atributi or {}, stars, vnos, vloga_ime

    def get_role(self):
        return self._v

    def get_role_name(self):
        return self._vi

    def get_state_set(self):
        return _Mnozica({"urejljivo"} if self._vnos else set())

    def get_attributes(self):
        return self._a

    def get_name(self):
        return self._i

    def get_description(self):
        return ""

    def get_parent(self):
        return self._s


def izhod(fn, *a):
    """JSON, ki ga ukaz pomocnika izpise pred sys.exit."""
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf), contextlib.suppress(SystemExit):
        fn(*a)
    return json.loads(buf.getvalue().strip().splitlines()[-1])


class Okvir(unittest.TestCase):
    def test_trakovi_so_zunaj_kontrolnika_in_ga_ne_prekrijejo(self):
        t = la.trakovi_okvirja({"x": 310, "y": 194, "w": 180, "h": 64}, 7)
        self.assertEqual(len(t), 4)
        for x, y, w, h in t:
            self.assertTrue(x + w <= 310 or x >= 490 or y + h <= 194 or y >= 258, (x, y, w, h))
        self.assertEqual((min(x for x, *_ in t), min(y for _, y, *_ in t)), (303, 187))
        self.assertEqual((max(x + w for x, _, w, _ in t), max(y + h for _, y, _, h in t)), (497, 265))

    def test_trakovi_ob_robu_zaslona_ne_gredo_v_negativno(self):
        for x, y, w, h in la.trakovi_okvirja({"x": 0, "y": 2, "w": 50, "h": 20}, 7):
            self.assertTrue(x >= 0 and y >= 0 and w >= 1 and h >= 1)

    def test_v_okvirju(self):
        o = {"x": 10, "y": 10, "w": 20, "h": 20}
        self.assertTrue(la.v_okvirju(15, 15, o) and la.v_okvirju(10, 29, o))
        self.assertFalse(la.v_okvirju(30, 15, o) or la.v_okvirju(15, 9, o))

    def test_veljaven_okvir(self):
        self.assertTrue(la.veljaven_okvir({"x": 1, "y": 2, "w": 3, "h": 4}))
        for slab in (None, {"x": 1, "y": 2, "w": 0, "h": 4}, {"x": -1, "y": 2, "w": 3, "h": 4}, {"x": 1, "y": 2, "w": 3},
                     {"x": 1.5, "y": 2, "w": 3, "h": 4}, {"x": True, "y": 2, "w": 3, "h": 4}, {"x": 1, "y": 2, "w": 40000, "h": 4}):
            self.assertFalse(la.veljaven_okvir(slab), slab)

    def test_oznake_zavrne_neveljaven_okvir(self):
        arg = {"oznake": [{"x": 1, "y": 1, "besedilo": "a"}], "sekund": 5, "okvir": {"x": 1, "y": 1, "w": 0, "h": 1}}
        r = subprocess.run([sys.executable, "-I", str(SKRIPTA), "oznake", json.dumps(arg)], capture_output=True, text=True,
                           env={"PATH": "/usr/bin"}, timeout=30)
        j = json.loads(r.stdout.strip().splitlines()[-1])
        self.assertEqual((j["ok"], j["koda"]), (False, "argumenti"))


class Geslo(unittest.TestCase):
    def test_vloga_atribut_ali_vnosno_polje_z_imenom(self):
        A = _Atspi()
        self.assertFalse(la.ima_geslo(A, [_Vozl(ime="Shrani"), _Vozl(ime="Ime", vnos=True)]))
        self.assertTrue(la.ima_geslo(A, [_Vozl(ime="Shrani"), _Vozl(vloga=1)]))
        self.assertTrue(la.ima_geslo(A, [_Vozl(atributi={"input-type": "password"})]))
        self.assertTrue(la.ima_geslo(A, [_Vozl(ime="Geslo", vnos=True)]))
        self.assertTrue(la.ima_geslo(A, [_Vozl(ime="PIN", vloga_ime="entry")]))

    def test_napis_meni_ali_zavihek_z_besedo_geslo_ni_polje(self):
        A = _Atspi()
        self.assertFalse(la.ima_geslo(A, [_Vozl(ime="Gesla", vloga_ime="menu item"), _Vozl(ime="tokens.css", vloga_ime="page tab"),
                                          _Vozl(ime="Pozabljeno geslo?", vloga_ime="link")]))

    def test_casovna_meja_je_neznano(self):
        self.assertIsNone(la.ima_geslo(_Atspi(), [_Vozl(ime="a")], rok=0))


class Varnost(unittest.TestCase):
    def test_brez_oken_je_napaka_argumentov(self):
        j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [], "zasebno": "x"})
        self.assertEqual((j["ok"], j["koda"]), (False, "argumenti"))

    def test_okno_brez_drevesa_je_napaka(self):
        with mock.patch.object(la, "najdi_aplikacijo", lambda A, pid, bus=None: []):
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "x"}], "zasebno": "posta"})
        self.assertEqual((j["ok"], j["koda"]), (False, "brez_drevesa"))

    def test_zasebno_okno_scita_in_geslo(self):
        app, okno = _Vozl(ime="safeer-os"), _Vozl(ime="Safeer Ščit")
        gumb, geslo = _Vozl(ime="Prijava"), _Vozl(vloga=1, ime="")
        opis = lambda A, o, g: {"ime": o.get_name(), "vloga": "geslo" if o._v == 1 else "x"}  # noqa: E731
        with mock.patch.object(la, "najdi_aplikacijo", lambda A, pid, bus=None: [app]), \
                mock.patch.object(la, "okna_aplikacije", lambda A, a: [okno]), \
                mock.patch.object(la, "obhod", lambda A, o, rok, n, strogo=False: ([(okno, 0), (gumb, 1), (geslo, 1)], None)), \
                mock.patch.object(la, "opis_vozlisca", opis):
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "Safeer Ščit"}], "zasebno": r"posta|safeer.?[sš][cč]it"})
            self.assertEqual((j["ok"], j["zasebno"], j["vozlisca"]), (True, True, []))
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "Safeer Ščit"}], "zasebno": "posta"})
            self.assertEqual((j["ok"], j["geslo"], j["zasebno"], len(j["vozlisca"])), (True, True, False, 3))
        # brez gesla: drevo se ne opise (Lina poslje sliko, drevesa ne rabi)
        with mock.patch.object(la, "najdi_aplikacijo", lambda A, pid, bus=None: [app]), \
                mock.patch.object(la, "okna_aplikacije", lambda A, a: [okno]), \
                mock.patch.object(la, "obhod", lambda A, o, rok, n, strogo=False: ([(okno, 0), (gumb, 1)], None)):
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "Safeer Ščit"}], "zasebno": "posta"})
        self.assertEqual((j["ok"], j["geslo"], j["prekinjeno"], j["vozlisca"]), (True, False, None, []))



class _Drevo:
    """Vozlisce z otroki na istem vodilu; napaka=True: branje otrok pade."""
    def __init__(self, otroci=(), napaka=False, n=None, vloga_ime="filler"):
        self._o, self._n, self._st = list(otroci), napaka, n
        self._vi = vloga_ime
        self.app = type("A", (), {"bus_name": ":1.5"})()

    def get_child_count(self):
        if self._n:
            raise RuntimeError("dbus")
        return self._st if self._st is not None else len(self._o)

    def get_child_at_index(self, i):
        return self._o[i] if i < len(self._o) else _Drevo()

    def get_role_name(self):
        return self._vi

    def get_role(self):
        return 0

    def get_attributes(self):
        return {}

    def get_name(self):
        return ""

    def get_description(self):
        return ""

    def get_parent(self):
        return None

    def get_state_set(self):
        return _Mnozica(set())


class PregledPopravki(unittest.TestCase):
    def test_A_strog_obhod_napaka_branja_otrok_je_prekinjeno(self):
        koren = _Drevo([_Drevo(napaka=True)])
        _, prek = la.obhod(_Atspi(), koren, 1e18, 100, strogo=True)
        self.assertEqual(prek, "napaka")
        _, prek = la.obhod(_Atspi(), koren, 1e18, 100)
        self.assertIsNone(prek, "obicajni obhod (drevo, najdi) ostane kot doslej")

    def test_A_strog_obhod_odrez_otrok_je_meja(self):
        _, prek = la.obhod(_Atspi(), _Drevo([_Drevo()], n=5000), 1e18, 100000, strogo=True)
        self.assertEqual(prek, "meja")

    def test_B_brskalnik_brez_vsebine_je_neznano(self):
        okvir = _Drevo(vloga_ime="frame")
        app, okno = _Vozl(ime="Firefox"), _Vozl(ime="Prijava")
        with mock.patch.object(la, "najdi_aplikacijo", lambda A, pid, bus=None: [app]), \
                mock.patch.object(la, "okna_aplikacije", lambda A, a: [okno]), \
                mock.patch.object(la, "obhod", lambda A, o, rok, n, strogo=False: ([(okvir, 0)], None)):
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "Prijava"}], "zasebno": "posta"})
            self.assertEqual((j["ok"], j["geslo"], j["prekinjeno"]), (True, False, "brez_vsebine"))
            # razred okna iz X11 (ime aplikacije v AT-SPI je lahko drugacno)
            app._i = "x"
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "Prijava", "razred": "Google-chrome"}], "zasebno": "posta"})
            self.assertEqual(j["prekinjeno"], "brez_vsebine")
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "Prijava", "razred": "Gedit"}], "zasebno": "posta"})
            self.assertIsNone(j["prekinjeno"], "kontrola: urejevalnik brez dokumenta je cist")
        with mock.patch.object(la, "najdi_aplikacijo", lambda A, pid, bus=None: [app]), \
                mock.patch.object(la, "okna_aplikacije", lambda A, a: [okno]), \
                mock.patch.object(la, "obhod", lambda A, o, rok, n, strogo=False: ([(okvir, 0), (_Drevo(vloga_ime="document web"), 1)], None)):
            app._i = "Firefox"
            j = izhod(la.ukaz_varnost, _Atspi(), {"okna": [{"pid": 5, "naslov": "Prijava"}], "zasebno": "posta"})
            self.assertIsNone(j["prekinjeno"], "brskalnik z vsebino strani je cist")

    def test_C_neberljivi_atributi_so_geslo(self):
        class Neberljivo(_Vozl):
            def get_attributes(self):
                raise RuntimeError("dbus")
        self.assertTrue(la.ima_geslo(_Atspi(), [Neberljivo(ime="x")]))

    def test_F_okvir_brez_cairo_je_zavrnjen(self):
        arg = {"oznake": [{"x": 1, "y": 1, "besedilo": "Klikni: x"}], "sekund": 5, "okvir": {"x": 1, "y": 20, "w": 5, "h": 5}}
        with mock.patch.dict(sys.modules, {"cairo": None}):
            j = izhod(la.ukaz_oznake, arg)
        self.assertEqual((j["ok"], j["koda"]), (False, "ni_cairo"))


class _Vodilo:
    """Lazno vodilo dostopnosti: belezi cilj vsakega poslanega sporocila. Aplikacije :1.1 (pid 10), :1.2 (pid 20, cilj) in
    :1.3 (pid 30, Safeer OS z WebKitom, ki se ob klicu sesuje)."""
    KOREN = "/org/a11y/atspi/accessible/root"
    OTROCI = {KOREN: [(":1.2", "/okno")], "/okno": [(":1.2", "/geslo"), (":1.3", "/org/a11y/webkit/accessible/x")]}
    PIDI = {":1.1": 10, ":1.2": 20, ":1.3": 30}

    def __init__(self, register_pade=False):
        self.klici, self.register_pade = [], register_pade

    def __call__(self, cilj, pot, vmesnik, metoda, podpis, arg):
        self.klici.append((cilj, metoda))
        if cilj == "org.a11y.atspi.Registry" and metoda == "GetChildren":
            return ([(b, self.KOREN) for b in self.PIDI],)
        if cilj == "org.freedesktop.DBus":
            if self.register_pade and arg[0] == ":1.3":
                raise RuntimeError("NameHasNoOwner")
            return (self.PIDI[arg[0]],)
        assert cilj == ":1.2", f"klic tuji aplikaciji {cilj}"
        if metoda == "GetChildren":
            return (self.OTROCI.get(pot, []),)
        if metoda == "Get":
            return ({"Name": "Okno", "Description": "", "Parent": (":1.3", self.KOREN)}[arg[1]],)
        if metoda == "GetRole":
            return (40 if pot == "/geslo" else 39,)
        if metoda == "GetState":
            return ([0, 0],)
        if metoda == "GetAttributes":
            return ({},)
        raise RuntimeError(metoda)

    def cilji(self):
        return {c for c, _ in self.klici}


class SurovoVodilo(unittest.TestCase):
    """Sesutje Safeer OS 19. in 20. 12. 2026: libatspi je ob get_desktop poklical vse aplikacije (Cache.GetItems)."""

    def setUp(self):
        la.DOVOLJENA.clear()

    def test_a_odkrivanje_ne_poklice_nobene_aplikacije(self):
        v = _Vodilo()
        with mock.patch.object(la, "poslji", v):
            apps = la.najdi_aplikacijo(la.Dbus, 20)
        self.assertEqual([(a.app.bus_name, a.path) for a in apps], [(":1.2", _Vodilo.KOREN)])
        self.assertEqual(v.cilji(), {"org.a11y.atspi.Registry", "org.freedesktop.DBus"})
        self.assertNotIn("GetItems", {m for _, m in v.klici})

    def test_a_pregled_okna_klice_samo_ciljno_aplikacijo(self):
        v = _Vodilo()
        with mock.patch.object(la, "poslji", v):
            j = izhod(la.ukaz_varnost, la.Dbus, {"okna": [{"pid": 20, "naslov": "Okno"}], "zasebno": "posta"})
        self.assertEqual((j["ok"], j["geslo"]), (True, True))
        self.assertEqual(v.cilji(), {"org.a11y.atspi.Registry", "org.freedesktop.DBus", ":1.2"})
        self.assertNotIn("GetItems", {m for _, m in v.klici})

    def test_a_klic_tuji_aplikaciji_je_zavrnjen_pred_posiljanjem(self):
        v = _Vodilo()
        with mock.patch.object(la, "poslji", v):
            la.DOVOLJENA.add(":1.2")
            with self.assertRaises(PermissionError):
                la.Vozl(":1.3", "/org/a11y/webkit/accessible/x").get_name()
            self.assertIsNone(la.Vozl(":1.2", "/okno").get_parent(), "stars v drugi aplikaciji se ne vrne")
        self.assertEqual(v.cilji(), {":1.2"})

    def test_register_mora_biti_prebran_v_celoti(self):
        with mock.patch.object(la, "poslji", _Vodilo(register_pade=True)):
            j = izhod(la.najdi_aplikacijo, la.Dbus, 20)
        self.assertEqual((j["ok"], j["koda"]), (False, "napaka"))

    def test_stanja_in_imena_vlog(self):
        self.assertEqual((la.VLOGE[40], la.VLOGE[23], la.VLOGE[95], la.VLOGE[79], len(la.VLOGE)),
                         ("password text", "frame", "document web", "entry", 130))
        s = la.Stanja([1 << 7 | 1 << 12, 0])
        self.assertTrue(s.contains(la.Dbus.StateType.EDITABLE) and s.contains(la.Dbus.StateType.FOCUSED))
        self.assertFalse(s.contains(la.Dbus.StateType.ENABLED) or s.contains(40) or s.contains(99))


class SafeerOs(unittest.TestCase):
    def proc(self, ukaz, exe="/usr/bin/python3.12"):
        return mock.patch("builtins.open", mock.mock_open(read_data=ukaz)), mock.patch.object(la.os, "readlink", lambda p: exe)

    def test_prepozna_procese_safeer_os_in_ne_drugih(self):
        for ukaz, exe, pricakovano in (
                (b"/usr/bin/python3\0-s\0/usr/lib/safeer-os/safeer_os.py\0--delovna\0", "/usr/bin/python3.12", True),
                (b"/usr/bin/python3\0-s\0/usr/lib/safeer-os/core/lupina_proces.py\0", "/usr/bin/python3.12", True),
                (b"/home/x/delo/safeer_os.py\0", "/usr/bin/python3.12", True),
                (b"WebKitWebProcess\0004\000109\0", "/usr/lib/safeer-webkit/libexec/webkitgtk-6.0/WebKitWebProcess", True),
                (b"xed\0/tmp/a.txt\0", "/usr/bin/xed", False),
                # Safeer Browser je isti sklad GTK4 + WebKitGTK 6.0: do popravka GTK/WebKit ga Lina prav tako ne odpira
                (b"/usr/bin/safeer\0", "/opt/safeer-browser/safeer", True),
                (b"/usr/bin/python3\0-s\0/usr/lib/safeer-browser/safeer_brskalnik.py\0", "/usr/bin/python3.12", True),
                (b"firefox\0", "/usr/lib/firefox/firefox", False)):
            a, b = self.proc(ukaz, exe)
            with a, b:
                self.assertIs(_PRAVI_JE_SAFEER_OS(7), pricakovano, ukaz)

    def test_neberljiv_proces_je_zavrnjen(self):
        with mock.patch("builtins.open", side_effect=PermissionError()):
            self.assertTrue(_PRAVI_JE_SAFEER_OS(7))

    def test_b_okno_safeer_os_brez_enega_samega_klica(self):
        """Tudi ce je okno Safeer OS zadnje na seznamu: nobeno sporocilo ne gre na vodilo, izid ni »slika sme naprej«."""
        la.DOVOLJENA.clear()
        v = _Vodilo()
        okna = {"okna": [{"pid": 20, "naslov": "Okno"}, {"pid": 30, "naslov": "Safeer OS namizje"}], "zasebno": "posta"}
        with mock.patch.object(la, "poslji", v), mock.patch.object(la, "je_safeer_os", lambda pid: pid == 30):
            j = izhod(la.ukaz_varnost, la.Dbus, okna)
            self.assertEqual((j["ok"], j["koda"]), (False, "nedostopno_varno"))
            for ukaz, arg in ((la.ukaz_okno, {"pid": 30, "naslov": "Safeer Player", "obseg": [0, 0, 9, 9]}),
                              (la.ukaz_drevo, {"pid": 30, "bus": ":1.3", "okno": "x", "zasebno": "posta"})):
                j = izhod(ukaz, la.Dbus, arg)
                self.assertEqual((j["ok"], j["koda"]), (False, "nedostopno_varno"), ukaz.__name__)
        self.assertEqual(v.klici, [])

    def test_skripta_ne_uporablja_libatspi(self):
        koda = SKRIPTA.read_text(encoding="utf-8")
        for prepovedano in ('require_version("Atspi"', "get_desktop(", '"GetItems"'):
            self.assertNotIn(prepovedano, koda)


class _Element:
    """Element dovoljenega okna z dejanji; `obDejanju` se poklice namesto prave aplikacije."""
    path = "/org/a11y/atspi/accessible/7"

    def __init__(self, dejanja=(), stanja=(8,), polje=False):
        self.app = type("A", (), {"bus_name": ":1.2"})()
        self.dejanja, self.stanja, self.polje, self.sprozeno = dejanja, set(stanja) | ({7} if polje else set()), polje, []

    def get_role(self):
        return 43

    def get_role_name(self):
        return "push button"

    def get_name(self):
        return "V redu"

    def get_description(self):
        return ""

    def get_parent(self):
        return None

    def get_attributes(self):
        return {}

    def get_state_set(self):
        return _Mnozica(self.stanja)

    def get_extents(self, _):
        raise RuntimeError("ni")

    def get_action_iface(self):
        return self if self.dejanja else None

    def get_editable_text_iface(self):
        return self if self.polje else None

    def get_text_iface(self):
        return self if self.polje else None


class Dejanje(unittest.TestCase):
    """Ukaz »dejanje« na laznem elementu; pravo vodilo je zaprto."""

    def sprozi(self, e, ob=lambda e, x: True, **arg):
        A = la.Dbus
        lazni = type("Atspi", (), {"Role": A.Role, "StateType": A.StateType, "CoordType": A.CoordType,
            "Action": type("D", (), {"get_n_actions": staticmethod(lambda o: len(o.dejanja)), "get_action_name": staticmethod(lambda o, i: o.dejanja[i]),
                                      "do_action": staticmethod(lambda o, i: (o.sprozeno.append(i), ob(o, i))[1])}),
            "Text": type("T", (), {"get_character_count": staticmethod(lambda o: 0), "get_text": staticmethod(lambda o, a, b: "")}),
            "EditableText": type("U", (), {"set_text_contents": staticmethod(lambda o, b: (o.sprozeno.append(b), ob(o, b))[1])})})
        with mock.patch.object(la, "poslji", side_effect=AssertionError("pravo vodilo")), \
                mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, None)), mock.patch.object(la, "najdi_po_id", lambda *a: e):
            return izhod(la.ukaz_dejanje, lazni, {"id": "7", "vloga": "push button", "ime": "V redu", "vrsta": "klik", **arg})

    def test_1_napaka_po_oddanem_dejanju_je_negotova(self):
        def pade(*_):
            raise RuntimeError("Timeout was reached")
        for arg, e in (({}, _Element(["press"])), ({"vrsta": "vnesi", "besedilo": "a"}, _Element(polje=True))):
            j = self.sprozi(e, pade, **arg)
            self.assertEqual((j["ok"], j["koda"], len(e.sprozeno)), (False, "negotov", 1), arg)

    def test_1_zavrnitev_pred_dejanjem_ni_negotova(self):
        e = _Element(["delete"])
        self.assertEqual((self.sprozi(e)["koda"], e.sprozeno), ("brez_dejanja", []))

    def test_8_onemogocen_element_se_ne_sprozi_en_sam_znak_omogocenosti_zadosca(self):
        for polje, arg in ((False, {}), (True, {"vrsta": "vnesi", "besedilo": "a"})):
            e = _Element(["press"], stanja=(), polje=polje)
            self.assertEqual((self.sprozi(e, **arg)["koda"], e.sprozeno), ("onemogocen", []), arg)
            for s in (8, 24):  # ENABLED ali SENSITIVE
                e = _Element(["press"], stanja=(s,), polje=polje)
                self.assertTrue(self.sprozi(e, **arg)["ok"], (s, arg))
                self.assertEqual(len(e.sprozeno), 1)

    def test_4_velike_crke_in_prednost_dejanj(self):
        for dejanja, idx in ((["SetFocus", "Press"], 1), (["ShowMenu", "Jump", "Click"], 2), (["press"], 0)):
            e = _Element(dejanja)
            self.assertTrue(self.sprozi(e)["ok"], dejanja)
            self.assertEqual(e.sprozeno, [idx], dejanja)
        for dejanja in (["Delete"], ["Open", "ShowMenu"], ["Close"]):
            e = _Element(dejanja)
            self.assertEqual((self.sprozi(e)["koda"], e.sprozeno), ("brez_dejanja", []), dejanja)

    def test_4_drevo_pokaze_ime_dejanja_z_malimi_crkami(self):
        A = type("A", (la.Dbus,), {"Action": type("D", (), {"get_n_actions": staticmethod(lambda o: len(o.dejanja)), "get_action_name": staticmethod(lambda o, i: o.dejanja[i])})})
        self.assertEqual(la.opis_vozlisca(A, _Element(["SetFocus", "Press"]), 0)["dejanja"], ["setfocus", "press"])

    def test_8_opis_vozlisca(self):
        opis = lambda *s: "onemogoceno" in la.opis_vozlisca(la.Dbus, _Element(stanja=s), 0)["stanje"]  # noqa: E731
        self.assertEqual((opis(), opis(8), opis(24), opis(8, 24)), (True, False, False, False))


if __name__ == "__main__":
    unittest.main()
