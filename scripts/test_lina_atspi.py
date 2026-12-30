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
import time
import types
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
    EDITABLE, FOCUSED, MULTI_LINE = "urejljivo", "fokus", "vecvrsticno"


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


def odtis(b):
    """Odtis vsebine, kot ga da pomocnik."""
    return la.odtis(len(b), lambda x, y: b[x:y])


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

    def test_ime_gesla_v_drugih_jezikih(self):
        for ime in ("Parola", "Kennwort", "Пароль", "Mot de passe", "Contraseña"):
            self.assertTrue(la.ima_geslo(_Atspi(), [_Vozl(ime=ime, vnos=True)]), ime)
        for ime in ("Ključne besede", "Passenger name", "Parolar leta", "Улица", "Opis"):
            self.assertFalse(la.ima_geslo(_Atspi(), [_Vozl(ime=ime, vnos=True)]), ime)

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
            return ({"Name": "Okno", "Description": "", "Parent": (":1.3", self.KOREN), "ChildCount": len(self.OTROCI.get(pot, []))}[arg[1]],)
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
        for dejanja, idx in ((["SetFocus", "Press"], 1), (["ShowMenu", "Jump", "Click"], 2), (["press"], 0), (["check"], 0), (["ShowMenu", "uncheck"], 1)):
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


class _Ime(_Drevo):
    """Vozlisce z imenom, vlogo in dejanji (ukaz »stej«)."""
    def __init__(self, ime, vloga_ime="push button", dejanja=(), otroci=(), pot="1", **x):
        super().__init__(otroci, vloga_ime=vloga_ime, **x)
        self.ime, self.dejanja, self.path = ime, dejanja, la.POT_PREDPONA + pot

    def get_name(self):
        if self.ime is None:
            raise RuntimeError("dbus")
        return self.ime

    def get_action_iface(self):
        return self if self.dejanja else None


class Stej(unittest.TestCase):
    """0.2.64 A: enolicnost imen v CELEM oknu, tudi zunaj prebranega dela drevesa (nacrt klikov z eno potrditvijo)."""

    def stej(self, *otroci, elementi=({"ime": "Teden", "vloga": "push button"},), **arg):
        A = type("A", (la.Dbus,), {"Action": type("D", (), {"get_n_actions": staticmethod(lambda o: len(o.dejanja)), "get_action_name": staticmethod(lambda o, i: o.dejanja[i])})})
        okno = _Ime("Koledar", "frame", otroci=otroci)
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, okno)):
            return izhod(la.ukaz_stej, A, {"elementi": list(elementi), "rokMs": 5000, **arg})

    def test_steje_isto_ime_z_isto_vlogo_ali_klikom_tudi_globoko(self):
        j = self.stej(_Ime("Teden"), _Ime("Vec", "panel", otroci=[_Ime("TEDÉN\u200b", "link", ["Jump"]), _Ime("Teden", "label"), _Ime("Teden 2")]))
        self.assertEqual((j["ok"], j["stevilo"], j["dialogi"], j["prekinjeno"]), (True, [2], [], None), "napis brez dejanja ni dvojnik")
        self.assertEqual(self.stej(_Ime("Dan"))["stevilo"], [0])

    def test_vec_elementov_in_odprta_pogovorna_okna(self):
        j = self.stej(_Ime("Teden"), _Ime("Dan"), _Ime("Res?", "dialog", pot="9"), _Ime("", "alert", pot="10"), elementi=({"ime": "Dan", "vloga": "push button"}, {"ime": "Teden", "vloga": "push button"}))
        self.assertEqual((j["stevilo"], j["dialogi"]), ([1, 1], ["9", "10"]))

    def test_nepopolno_branje_je_povedano(self):
        self.assertEqual(self.stej(_Ime("Teden"), _Ime("x", napaka=True))["prekinjeno"], "napaka", "otrok ni mogoce prebrati")
        self.assertEqual(self.stej(_Ime("Teden"), _Ime(None))["prekinjeno"], "napaka", "imena ni mogoce prebrati")
        with mock.patch.object(la, "NAJVEC_VOZLISC", 2):
            self.assertEqual(self.stej(_Ime("a"), _Ime("Teden"), _Ime("Teden"))["prekinjeno"], "meja")

    def test_gtk4_ovoji_in_napisi_brez_odvecnih_klicev(self):
        napis, ovoj = _Ime("Teden", "label"), _Ime("Teden", "panel", otroci=[_Ime("Teden")])
        napis.get_child_count = napis.get_name = ovoj.get_name = mock.Mock(side_effect=AssertionError("odvecen klic"))
        self.addCleanup(setattr, la, "IZHODISCE", None)
        la.IZHODISCE = [0, 0]
        self.assertEqual([self.stej(napis, ovoj)[k] for k in ("stevilo", "prekinjeno")], [[1], None])

    def test_neveljavni_elementi(self):
        for el in ([], ["Teden"], [{"ime": "x"}], [{"ime": "x", "vloga": "y"}] * 11):
            self.assertEqual(self.stej(elementi=el)["koda"], "argumenti", el)


class _G(_Drevo):
    """Vozlisce, kot ga da GTK 4.14: zaslonska lega je vedno (0, 0), v oknu pa zacetek VSEBINE elementa z njegovo zunanjo velikostjo."""
    def __init__(self, vloga, ime="", okno=(0, 0, 10, 10), dejanja=(), otroci=(), opis="", stanja=(8,), pot="1", zaslonsko=False):
        super().__init__(otroci, vloga_ime=vloga)
        self.ime, self.okno, self.dejanja, self.opis, self.stanja, self.zaslonsko = ime, okno, dejanja, opis, set(stanja), zaslonsko
        self.path, self.stars, self.sprozeno = la.POT_PREDPONA + pot, None, []
        for o in otroci:
            o.stars = self

    def get_name(self):
        return self.ime

    def get_description(self):
        return self.opis

    def get_parent(self):
        return self.stars

    def get_state_set(self):
        return _Mnozica(self.stanja)

    def get_action_iface(self):
        return self if self.dejanja else None

    def get_extents(self, k):
        x, y, w, h = self.okno
        return types.SimpleNamespace(x=x if k or self.zaslonsko else 0, y=y if k or self.zaslonsko else 0, width=w, height=h)

    def get_accessible_at_point(self, x, y, k):
        if not k:
            return None  # GTK 4: zaslonskih tock ne pozna
        return next((o for o in self._o if o.okno[0] <= x < o.okno[0] + o.okno[2] and o.okno[1] <= y < o.okno[1] + o.okno[3]), None)

    def get_process_id(self):
        return 5

    def _lastnost(self, ime, _=None):
        return {"ToolkitName": "GTK", "Version": "4.14.5"}[ime]


_AKCIJE = type("D", (), {"get_n_actions": staticmethod(lambda o: len(o.dejanja)), "get_action_name": staticmethod(lambda o, i: o.dejanja[i]),
                         "do_action": staticmethod(lambda o, i: (o.sprozeno.append(i), True)[1])})
_A4 = type("A4", (la.Dbus,), {"Action": _AKCIJE})


class Gtk4(unittest.TestCase):
    """0.2.64 C2: okna GTK 4 (izmerjeno na Lininem zaslonu, GTK 4.14.5)."""

    def setUp(self):
        self.addCleanup(setattr, la, "IZHODISCE", None)

    def vezi(self, app, okna, **arg):
        with mock.patch.object(la, "najdi_aplikacijo", lambda A, pid, bus=None: [app]), mock.patch.object(la, "okna_aplikacije", lambda A, a: okna):
            return izhod(la.ukaz_okno, la.Dbus, {"pid": 5, "naslov": "Koledar", "obseg": [400, 300, 528, 329], "rob": [14, 14, 12, 17], "aktivno": True, "zasebno": "posta", **arg})

    def test_vezava_po_velikosti_vsebine_samo_v_ospredju(self):
        app, okno = _G("application", "k"), _G("frame", "Koledar", (0, 0, 500, 300), stanja=(1, 8))
        j = self.vezi(app, [okno])
        self.assertEqual((j["ok"], j["brezLege"]), (True, True))
        self.assertEqual(self.vezi(app, [okno], aktivno=False)["koda"], "ni_okna", "brez ospredja lege ni mogoce potrditi")
        self.assertIn("v ospredju", self.vezi(app, [okno], aktivno=False)["napaka"])
        self.assertEqual(self.vezi(app, [okno], rob=[0, 0, 0, 0])["koda"], "ni_okna", "druga velikost")
        self.assertEqual(self.vezi(app, [okno], obseg=[400, 300, 560, 329])["koda"], "ni_okna")
        self.assertEqual(self.vezi(app, [_G("frame", "Koledar", (0, 0, 500, 300))])["koda"], "ni_okna", "v AT-SPI ni aktivno")
        self.assertEqual(self.vezi(app, [okno, _G("frame", "Koledar", (0, 0, 500, 300), stanja=(1,), pot="2")])["koda"], "dvoumno")
        self.assertEqual(self.vezi(app, [okno], rob=[1, 2])["koda"], "argumenti")

    def test_vezava_drugih_orodij_ostane_po_legi(self):
        app = _G("application", "k")
        app._lastnost = lambda ime, _=None: {"ToolkitName": "gtk", "Version": "3.24.41"}[ime]
        j = self.vezi(app, [_G("frame", "Koledar", (410, 310, 510, 310), stanja=(1,), zaslonsko=True)])
        self.assertEqual((j["ok"], "brezLege" in j), (True, False))
        self.assertEqual(self.vezi(app, [_G("frame", "Koledar", (0, 0, 500, 300), stanja=(1,), zaslonsko=True)])["koda"], "ni_okna", "na drugem mestu ni to okno")
        app._lastnost = mock.Mock(side_effect=RuntimeError("dbus"))
        self.assertEqual(self.vezi(app, [_G("frame", "Koledar", (0, 0, 500, 300), stanja=(1,))])["koda"], "ni_okna", "neznano orodje = strozja primerjava")

    def test_okno_sporocila_ima_ime_vrste_ne_naslova(self):
        # GTK 3 oknu sporocila (vloga alert) da ime »Question«/»Vprasanje«; X11 pozna njegov naslov (LibreOffice: »Confirm File Format«)
        app = _G("application", "k")
        app._lastnost = lambda ime, _=None: {"ToolkitName": "gtk", "Version": "3.24.41"}[ime]
        def okno(vloga="alert", ime="Question", lega=(400, 300, 528, 329), pot="2"):
            return _G(vloga, ime, lega, stanja=(1,), zaslonsko=True, pot=pot)
        glavno = okno("frame", "cenik.xlsx", (0, 0, 1920, 1080), "1")
        for naslov in ("Koledar", ""):
            self.assertEqual(self.vezi(app, [glavno, okno()], naslov=naslov).get("okno"), "2", naslov)
        # kontrola: druga vloga, drugo mesto, dve sporocili na istem mestu; okno s pravim naslovom ima prednost
        self.assertEqual(self.vezi(app, [glavno, okno("dialog")])["koda"], "ni_okna")
        self.assertEqual(self.vezi(app, [glavno, okno(lega=(0, 0, 528, 329))])["koda"], "ni_okna")
        self.assertEqual(self.vezi(app, [okno(), okno(pot="3")])["koda"], "dvoumno")
        self.assertEqual(self.vezi(app, [okno(), okno("frame", "Koledar", pot="3")]).get("okno"), "3")
        self.assertEqual(self.vezi(app, [okno(ime="posta")])["koda"], "zasebno")

    def test_neaktivno_okno_samo_z_dokazanim_lastnikom(self):
        # Chromium stanja »aktivno« ne javi: velja PID odjemalca, kot ga pozna streznik X, ne _NET_WM_PID
        app = _G("application", "k")
        app._lastnost = lambda ime, _=None: {"ToolkitName": "Chromium", "Version": "1.0"}[ime]
        okno = _G("frame", "Koledar", (400, 300, 528, 329), zaslonsko=True)
        for pravi, xid, koda in ((5, 77, None), (6, 77, "ni_okna"), (None, 77, "ni_okna"), (5, None, "ni_okna"), (5, "77", "ni_okna")):
            with mock.patch.object(la, "pid_odjemalca", lambda x: pravi):
                j = self.vezi(app, [okno], **({} if xid is None else {"xid": xid}))
            self.assertEqual(j.get("koda"), koda, (pravi, xid))
        # GTK 4 lege ne pove, zato aktivno stanje ostane obvezno
        with mock.patch.object(la, "pid_odjemalca", lambda x: 5):
            self.assertEqual(self.vezi(_G("application", "k"), [_G("frame", "Koledar", (0, 0, 500, 300))], xid=77)["koda"], "ni_okna")

    def test_vnos_v_programu_brez_vmesnika(self):
        e = _G("entry", "Ime", stanja=(7, 8))
        e.get_editable_text_iface = lambda: None
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, None)), mock.patch.object(la, "najdi_po_id", lambda *a: e), mock.patch.object(la, "je_geslo", lambda *a, **k: False):
            j = izhod(la.ukaz_dejanje, _A4, {"id": "1", "vloga": "entry", "ime": "Ime", "vrsta": "vnesi", "besedilo": "a"})
        self.assertEqual(j["koda"], "ni_vnosa")
        self.assertIn("Firefox", j["napaka"])

    def test_lega_gumba_iz_izhodisca_in_napisa(self):
        # izmerjeno: gumb »Cilj« je na zaslonu [444, 425, 152, 48], GTK 4 pove v oknu (46, 117) z odmikom sloga 16 x 4
        gumb = _G("push button", "Cilj", (46, 117, 152, 48), ["click"], [_G("label", "Cilj", (46, 117, 120, 40))])
        la.IZHODISCE = [414, 312]
        self.assertEqual(la.obseg_elementa(_A4, gumb), [444, 425, 152, 48])
        self.assertEqual(la.obseg_elementa(_A4, _G("push button", "", (389, 15, 30, 30), ["click"])), [803, 327, 30, 30], "brez otroka: kot pove program")
        self.assertEqual(la.obseg_elementa(_A4, _G("panel", "", (30, 67, 440, 233), otroci=[_G("label", "x", (30, 67, 10, 10))])), [444, 379, 440, 233], "ovoj se po otroku ne premika")
        la.IZHODISCE = None
        self.assertEqual(la.obseg_elementa(_A4, gumb), [0, 0, 152, 48])

    def test_izhodisce_iz_argumentov_ali_zavrnitev(self):
        for i, koda in (([1, 2], "zastarelo"), (None, "zastarelo"), ([1], "zastarelo"), ("1,2", "zastarelo")):
            with mock.patch.object(la, "najdi_aplikacijo", lambda A, pid, bus=None: []):
                la.IZHODISCE = None
                j = izhod(la.dovoljeno_okno, la.Dbus, {"pid": 5, "bus": ":1.5", "okno": "1", "izhodisce": i})
                self.assertEqual((j["koda"], la.IZHODISCE), (koda, i if i == [1, 2] else None), i)

    def test_tocka_najde_gumb_in_ne_napisa(self):
        gumb = _G("push button", "Cilj", (46, 117, 152, 48), ["click"], [_G("label", "Cilj", (46, 117, 120, 40), ["clipboard.copy"], pot="3")], pot="2")
        okno = _G("frame", "Koledar", (0, 0, 500, 300), otroci=[gumb, _G("label", "Napis", (300, 10, 50, 20), pot="4")])
        la.IZHODISCE = [414, 312]
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, okno)):
            najdi = lambda x, y: izhod(la.ukaz_na_tocki, _A4, {"x": x, "y": y})  # noqa: E731
            self.assertEqual([najdi(414 + 60, 312 + 130)["element"][k] for k in ("id", "vloga")], ["2", "push button"])
            self.assertEqual(najdi(414 + 310, 312 + 15)["element"]["id"], "4", "napis brez gumba ostane napis")
            self.assertEqual(najdi(414 + 5, 312 + 5)["koda"], "ni_elementa")

    def test_kratek_id_iz_uuid(self):
        o = _G("push button")
        o.path = "/org/gtk/application/unknown/a11y/83ae2627_ba79_40f1_ba80_ebe636742220"
        self.assertEqual(la.vid(o), "83ae2627ba79")
        o.path = "/org/neznano/7"
        self.assertEqual(la.vid(o), "/org/neznano/7")


class BranjeOkna(unittest.TestCase):
    """0.2.64 merilo: dokument najprej, skrito nikoli, meniji zadnji; iskanje po napisu in pogled v del okna."""

    def drevo(self, okno, **k):
        v, prek = la.vidno_drevo(k.pop("A", _A4), okno, 1e18, k.pop("najvec", 300), **k)
        return [x["id"] for x in v], prek

    @staticmethod
    def el(vloga, ime="", pot="", otroci=(), stanja=(8, 25), okno=(5, 5, 20, 10), **x):
        return _G(vloga, ime, okno, otroci=otroci, stanja=stanja, pot=pot or ime, zaslonsko=True, **x)

    def urejevalnik(self):
        """Kot xed: vrstica menijev z zaprtim menijem, orodna vrstica, skrita vrstica za iskanje in besedilo globoko v oknu."""
        el, skrito = self.el, (8,)
        besedilo = el("text", "", "besedilo", stanja=(7, 8, 12, 17, 25))
        for i in range(5):
            besedilo = el("panel", "", f"ovoj{i}", [besedilo])
        return el("frame", "seznam.txt", "okno", okno=(0, 0, 400, 300), otroci=[
            el("menu bar", "", "vrstica", [el("menu", "Datoteka", "", [el("menu item", "Shrani", "shrani-meni", stanja=skrito, dejanja=["click"])], dejanja=["click"])]),
            el("tool bar", "", "orodja", [el("push button", f"gumb{i}", dejanja=["click"]) for i in range(30)]),
            el("panel", "", "iskanje", [el("text", "Poišči", stanja=(7, 8), dejanja=["activate"])], stanja=skrito), besedilo, el("label", "Vrstica 1", "napis")])

    def test_dokument_pred_orodji_meniji_zadnji_skritega_ni(self):
        izid, prek = self.drevo(self.urejevalnik())
        self.assertEqual((izid[:3], izid[-1], prek), (["okno", "napis", "besedilo"], "Datoteka", None))
        self.assertEqual([x for x in izid if x in ("Poišči", "shrani-meni", "vrstica", "orodja", "iskanje")], [], "skrito polje, zaprt meni in prazni ovoji")
        locilo = self.el("separator", "", "locilo", stanja=(8, 25), dejanja=["click"])
        self.assertEqual(self.drevo(self.el("frame", "a", "okno", [locilo], okno=(0, 0, 90, 90)))[0], ["okno"], "LibreOffice locilom orodne vrstice pripise dejanje")
        self.assertEqual(self.drevo(self.urejevalnik(), najvec=5)[0][:3], ["okno", "napis", "besedilo"], "besedilo je na seznamu tudi ob majhni meji")

    def test_dokument_po_bralnem_vrstnem_redu_nato_kar_je_pomaknjeno(self):
        el = self.el
        vrstica = lambda n: el("table row", "", f"v{n}", [el("table cell", f"dan{n}"), el("table cell", f"ura{n}")])  # noqa: E731
        stran = el("document web", "Stran", "", [el("heading", "Naslov"), el("table", "", "t", [vrstica(1), vrstica(2)]), el("paragraph", "", "globoko", [el("link", "Povezava", dejanja=["jump"])]), el("link", "Pod robom", "pod", stanja=(8,))])
        okno = el("frame", "Brskalnik", "okno", okno=(0, 0, 400, 300), otroci=[el("panel", "", "p", [stran]), el("push button", "Nazaj", dejanja=["press"])])
        self.assertEqual(self.drevo(okno)[0], ["okno", "Nazaj", "Stran", "Naslov", "dan1", "ura1", "dan2", "ura2", "Povezava", "pod"])
        v, _ = la.vidno_drevo(_A4, okno, 1e18, 300)
        self.assertEqual([x["id"] for x in v if x.get("dok")], ["Naslov", "dan1", "ura1", "dan2", "ura2", "Povezava", "pod"])

    def test_okno_ki_stanja_ne_javlja_se_bere_celo(self):
        okno = self.el("frame", "a", "okno", okno=(0, 0, 90, 90), stanja=(8,), otroci=[self.el("push button", "b", stanja=(8,), dejanja=["press"])])
        self.assertEqual(self.drevo(okno)[0], ["okno", "b"])

    def test_iskanje_najde_tudi_v_zaprtem_meniju_skritega_polja_pa_ne(self):
        okno = self.urejevalnik()
        self.assertEqual(self.drevo(okno, isci="shráni")[0], ["okno", "shrani-meni"])
        v, _ = la.vidno_drevo(_A4, okno, 1e18, 300, isci="Shrani")
        self.assertTrue(v[1]["skrito"])
        self.assertEqual(self.drevo(okno, isci="Poišči")[0], ["okno"])
        self.assertEqual(self.drevo(okno, isci="vrstica 1")[0], ["okno", "napis"])
        self.assertEqual(self.drevo(okno, isci="gumb", najvec=4), (["okno", "gumb0", "gumb1", "gumb2"], "meja"))

    def test_del_okna(self):
        okno = self.urejevalnik()
        orodja = okno.get_child_at_index(1)
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, okno)), mock.patch.object(la, "najdi_po_id", lambda A, w, i, r: orodja if i == "orodja" else self.fail(i)):
            j = izhod(la.ukaz_drevo, _A4, {"del": "orodja", "rokMs": 5000})
        self.assertEqual([x["id"] for x in j["seznam"]][:4], ["okno", "orodja", "gumb0", "gumb1"])
        self.assertEqual((len(j["seznam"]), j["seznamPrekinjen"]), (32, None))
        self.assertEqual([x["id"] for x in j["vozlisca"]][:3], ["okno", "napis", "besedilo"], "varovala dobijo celo okno")


class _Polje(_G):
    """Urejljivo besedilo, kot ga hrani program."""
    def __init__(self, besedilo, vloga="text", ime="Zapiski", **x):
        super().__init__(vloga, ime, stanja=(7, 8, 17, 25), pot="p", **x)
        self.b = besedilo

    def get_text_iface(self):
        return self

    get_editable_text_iface = get_text_iface

    def get_attributes(self):
        return {}


def _nastavi(ime):
    def f(o, *a):
        o.sprozeno.append((ime, *a))
        if ime == "nastavi":
            o.b = a[0]
        elif ime == "vstavi":
            o.b = o.b[:a[0]] + a[1] + o.b[a[0]:]
        else:
            o.b = o.b[:a[0]] + o.b[a[1]:]
        return True
    return staticmethod(f)


_AP = type("AP", (_A4,), {"Text": type("T", (), {"get_character_count": staticmethod(lambda o: len(o.b)), "get_text": staticmethod(lambda o, a, b: o.b[a:b])}),
                          "EditableText": type("U", (), {"set_text_contents": _nastavi("nastavi"), "insert_text": _nastavi("vstavi"), "delete_text": _nastavi("brisi")})})


class Vnos(unittest.TestCase):
    """0.2.64 merilo: vnos nikoli tiho ne prepise lastnikovega besedila."""

    def vnesi(self, polje, **arg):
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, None)), mock.patch.object(la, "najdi_po_id", lambda *a: polje):
            return izhod(la.ukaz_dejanje, _AP, {"id": "p", "vloga": "text", "ime": "Zapiski", "vrsta": "vnesi", "besedilo": "maslo\n", **arg})

    def test_neprazno_polje_samo_z_izrecnim_nacinom(self):
        for arg in ({}, {"nacin": "prazno"}):
            p = _Polje("mleko\n")
            self.assertEqual((self.vnesi(p, **arg)["koda"], p.b, p.sprozeno), ("ni_prazno", "mleko\n", []), arg)
        p = _Polje("")
        self.assertEqual((self.vnesi(p, nacin="prazno")["enako"], p.b), (True, "maslo\n"))
        p = _Polje("staro")
        self.assertEqual((self.vnesi(p, nacin="zamenjaj", znakov=5)["enako"], p.b), (True, "maslo\n"))
        self.assertEqual(self.vnesi(_Polje("staro"), zamenjaj=True)["enako"], True, "orodje orkestratorja kot doslej")
        self.assertEqual(self.vnesi(_Polje("a"), nacin="kar koli")["koda"], "argumenti")

    def test_dopisi_doda_na_konec_in_nicesar_ne_zamenja(self):
        p = _Polje("mleko\nkruh\n")
        j = self.vnesi(p, nacin="dopisi", znakov=11)
        self.assertEqual((j["enako"], p.b, p.sprozeno), (True, "mleko\nkruh\nmaslo\n", [("vstavi", 11, "maslo\n")]))

    def test_popravi_zamenja_samo_edini_zadetek(self):
        p = _Polje("Spoštovani gospod Novak,", "paragraph")
        j = self.vnesi(p, vloga="paragraph", nacin="popravi", staro="Novak", besedilo="Kovač", znakov=24)
        self.assertEqual((j["enako"], p.b), (True, "Spoštovani gospod Kovač,"))
        self.assertEqual([x[0] for x in p.sprozeno], ["vstavi", "brisi"], "ob prekinitvi vmes staro besedilo ostane")
        p = _Polje("a Novak b")
        self.assertEqual((self.vnesi(p, nacin="popravi", staro="Novak ", besedilo="", znakov=9)["enako"], p.b), (True, "a b"))
        for b, st in (("Novak in Novak", "Novak"), ("nic", "Novak"), ("abc", "")):
            p = _Polje(b)
            self.assertEqual((self.vnesi(p, nacin="popravi", staro=st, besedilo="x", znakov=len(b))["ok"], p.b, p.sprozeno), (False, b, []), (b, st))

    def test_popravi_v_programu_ki_mesta_steje_v_utf16(self):
        # Firefox in LibreOffice: znak zunaj BMP sta dve mesti, zato je odsek za njim drugje, kot ga najde Python
        p = _Polje("\U0001f600 Novak")
        utf = lambda o, a, b: o.b.encode("utf-16-le")[2 * a:2 * b].decode("utf-16-le", "replace")  # noqa: E731
        with mock.patch.object(_AP.Text, "get_text", staticmethod(utf)), mock.patch.object(_AP.Text, "get_character_count", staticmethod(lambda o: len(o.b.encode("utf-16-le")) // 2)):
            j = self.vnesi(p, nacin="popravi", staro="Novak", besedilo="Kovač", znakov=8)
        self.assertEqual((j["ok"], p.b, p.sprozeno), (False, "\U0001f600 Novak", []), "raje nic kot popravek na napacnem mestu")

    def test_vsebina_se_je_od_potrditve_spremenila(self):
        for nacin in ("dopisi", "zamenjaj", "popravi", "prazno"):
            p = _Polje("mleko in kruh")
            self.assertEqual((self.vnesi(p, nacin=nacin, staro="mleko", znakov=5)["koda"], p.sprozeno), ("drug_element", []), nacin)

    def test_neprazno_polje_doloca_vsebina_prazno_pa_lega(self):
        # LibreOffice vse lege enkrat popravi za visino menija: polje z vsebino, ki jo je lastnik videl, je se vedno isto
        for b, viden, ok in (("Dragi Novak", "Dragi Novak", True), ("Dragi Kovac", "Dragi Novak", False), ("a" * 150 + "x" + "a" * 149, "a" * 300, False), ("a" * 300, "a" * 300, True)):
            p = _Polje(b, okno=(5, 32, 20, 10))
            j = self.vnesi(p, nacin="dopisi", znakov=len(b), vsebina=odtis(viden), obseg=[5, 5, 20, 10])
            self.assertEqual((j["ok"], bool(p.sprozeno)), (ok, ok), viden[:20])
        p = _Polje("", okno=(5, 32, 20, 10))
        for viden in ({}, {"vsebina": odtis("")}):
            self.assertEqual((self.vnesi(p, nacin="prazno", znakov=0, obseg=[5, 5, 20, 10], **viden)["koda"], p.sprozeno), ("drug_element", []), "prazno polje loci samo lega")
        p = _Polje("Dragi Novak", okno=(5, 32, 20, 10))
        self.assertEqual(self.vnesi(p, nacin="dopisi", znakov=11, obseg=[5, 5, 20, 10])["koda"], "drug_element", "brez vsebine velja lega")

    def test_opis_pove_dolzino_in_konec_dolgega_besedila(self):
        b = "a" * 690 + "b" * 30
        v = la.opis_vozlisca(_AP, _Polje(b), 0)
        self.assertEqual((v["znakov"], v["besedilo"], v["besediloIzrez"], v["konec"], v["vsebina"]), (720, b[:400], [0, 200, 0, 720], b[-260:], odtis(b)))
        v = la.opis_vozlisca(_AP, _Polje("kratko"), 0)
        self.assertEqual((v["znakov"], v["besedilo"], "konec" in v, "besediloIzrez" in v), (6, "kratko", False, False))
        v = la.opis_vozlisca(_AP, _Polje("skrivno", ime="Geslo"), 0)
        self.assertEqual([k for k in ("znakov", "besedilo", "konec", "vsebina") if k in v], [], "pri geslu nic")


class _Celica(_Polje):
    """Celica LibreOffice Calc 24.2: urejljiva, brez EditableText; stevilo sprejme vmesnik Value."""
    def __init__(self, ime, besedilo, fokus=False):
        super().__init__(besedilo, "table cell", ime)
        self.stanja.add(17)
        self.path = la.POT_PREDPONA + ime
        if fokus:
            self.stanja.add(12)
        self.okno = (30, 180, 80, 17)

    get_editable_text_iface = staticmethod(lambda: None)

    def _vmesnik(self, ime):
        return self if ime == la.V_VREDNOST else None

    def nastavi_vrednost(self, x):
        self.sprozeno.append(x)
        self.b = f"{x:g}".replace(".", ",")


class _Preglednica(_G):
    def __init__(self, polne, fokus="A1", vrstic=1048576, prva="A1"):
        super().__init__("table", "stroski", (0, 0, 400, 300), stanja=(7, 8, 12, 25, 31), pot="list", zaslonsko=True)
        self.polne, self.f, self.vrstic, self.prva, self.klicev = polne, fokus, vrstic, prva, 0

    def get_child_count(self):
        raise AssertionError("otrok preglednice se ne steje")

    def _lastnost(self, ime, _=None):
        return {"NRows": self.vrstic, "NColumns": 16384}[ime]

    def celica(self, ime):
        self.klicev += 1
        c = _Celica(ime, self.polne.get(ime, ""), ime == self.f)
        c.stars, c.path = self, la.POT_PREDPONA + str(1000 + self.klicev)  # Calc: vsako branje da celici nov predmet
        return c

    def _k(self, metoda, podpis, r, c, vmesnik):
        assert (metoda, vmesnik) == ("GetAccessibleAt", la.V_TABELA)
        return (la.ime_celice(r, c),)

    def _ref(self, ime):
        return self.celica(ime)

    def get_accessible_at_point(self, x, y, k):
        return self.celica(self.prva)


class Preglednica(unittest.TestCase):
    """0.2.64 merilo: Calc - celice okoli podatkov in kazalca, nikoli vseh 17 milijard."""
    POLNE = {"A1": "Izdelek", "B1": "Znesek", "A2": "Les", "B2": "120,5", "A3": "Vijaki", "B3": "18,2", "A4": "Lak", "B4": "33,3", "A5": "Skupaj"}

    def beri(self, t, **k):
        dok = _G("document spreadsheet", "Preglednice", (0, 0, 400, 300), otroci=[t], stanja=(8, 25), pot="dok", zaslonsko=True)
        okno = _G("frame", "stroski.ods", (0, 0, 400, 300), otroci=[dok], stanja=(8, 25), pot="okno", zaslonsko=True)
        with mock.patch.object(la, "je_geslo", lambda *a, **k: False):
            return la.vidno_drevo(_AP, okno, time.monotonic() + 5, 300, **k)[0]

    def test_celice_s_podatki_rob_in_kazalec(self):
        t = _Preglednica(self.POLNE)
        v = self.beri(t)
        c = {x["ime"]: x for x in v if x["vloga"] == "table cell"}
        self.assertEqual([x for x in c], [f"{s}{r}" for r in range(1, 7) for s in "ABC"], "podatki in po ena prazna vrstica in stolpec")
        self.assertEqual((c["B2"]["besedilo"], c["B5"]["znakov"], "samo-stevilo" in c["B5"]["stanje"], c["B5"]["dok"]), ("120,5", 0, True, True))
        self.assertLess(t.klicev, 700)
        self.assertNotIn("vecvrsticno", c["B2"]["stanje"], "Tab v celici ne spremeni besedila")
        self.assertIn("H9", [x["ime"] for x in self.beri(_Preglednica(self.POLNE, fokus="H9"))], "celica s kazalcem je vedno na seznamu")
        self.assertIn("AB120", [x["ime"] for x in self.beri(_Preglednica({"AB120": "x"}, prva="AA100", fokus="AA100"))], "vidni del, ne zacetek lista")

    def test_id_celice_ostane_isti_tudi_z_novim_predmetom(self):
        # izmerjeno: Calc predmet celice po nekaj sekundah zavrze; brez tega bi vsako lastnikovo »Dovoli« po premisleku pomenilo drugo okno
        t = _Preglednica(self.POLNE)
        a, b = ([x["id"] for x in self.beri(t) if x["vloga"] == "table cell"] for _ in range(2))
        self.assertEqual((a, a[4]), (b, "list!B2"))
        self.assertEqual(self.beri(t, isci="vijaki")[1]["id"], "list!A3")

    def test_iskanje_po_naslovu_ali_vsebini(self):
        self.assertEqual([x["ime"] for x in self.beri(_Preglednica(self.POLNE), isci="z999")][1:], ["Z999"])
        self.assertEqual([x["ime"] for x in self.beri(_Preglednica(self.POLNE), isci="vijaki")][1:], ["A3"])
        self.assertEqual(self.beri(_Preglednica(self.POLNE), isci="XFE1")[1:], [], "stolpca XFE na listu ni")
        self.assertEqual(self.beri(_Preglednica(self.POLNE), isci="A1048577")[1:], [])

    def test_navadna_tabela_se_bere_po_otrocih(self):
        t = _G("table", "Jeziki", (0, 0, 90, 90), otroci=[_G("table cell", "ABNF", (1, 1, 9, 9), stanja=(8, 25), zaslonsko=True, pot="c")], stanja=(8, 25, 31), pot="t", zaslonsko=True)
        t._lastnost = lambda ime, _=None: {"NRows": 155, "NColumns": 1}[ime]
        self.assertEqual([x["ime"] for x in self.beri(t)][-1], "ABNF")

    def test_vnos_stevila_v_celico_besedila_ne(self):
        A = type("A", (_AP,), {"Value": type("V", (), {"set_current_value": staticmethod(lambda o, x: o.nastavi_vrednost(x))})})
        def vnesi(c, b, **arg):
            with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, None)), mock.patch.object(la, "najdi_po_id", lambda *a: c):
                return izhod(la.ukaz_dejanje, A, {"id": c.ime, "vloga": "table cell", "ime": c.ime, "vrsta": "vnesi", "besedilo": b, **arg})
        for b, x in (("172", 172.0), ("1.684,35", 1684.35), ("-3,5", -3.5), ("12.5", 12.5), ("1 200", 1200.0)):
            c = _Celica("B5", "")
            j = vnesi(c, b, nacin="prazno", znakov=0)
            self.assertEqual((j["ok"], c.sprozeno), (True, [x]), b)
        for b in ("=SUM(B2:B4)", "Skupaj", "12. 3. 2026", "", "1e5", "nan"):
            c = _Celica("B5", "")
            self.assertEqual((vnesi(c, b, nacin="prazno")["koda"], c.sprozeno), ("ni_vnosa", []), b)
        c = _Celica("B5", "")
        self.assertEqual((vnesi(c, "7", nacin="prazno", obseg=[30, 153, 80, 17])["ok"], c.sprozeno), (True, [7.0]), "celico doloca naslov, ne lega")
        self.assertEqual((vnesi(_Celica("Vsota", ""), "7", nacin="prazno", obseg=[30, 153, 80, 17])["koda"]), "drug_element", "brez naslova celice velja lega")
        c = _Celica("B2", "120,5")
        self.assertEqual((vnesi(c, "7", nacin="prazno")["koda"], c.sprozeno), ("ni_prazno", []))
        self.assertEqual((vnesi(c, "7", nacin="dopisi", znakov=5)["ok"], c.sprozeno), (False, []))
        self.assertEqual((vnesi(c, "7", nacin="zamenjaj", znakov=5)["ok"], c.sprozeno), (True, [7.0]))

    def test_imena_celic(self):
        self.assertEqual([la.ime_celice(r, c) for r, c in ((0, 0), (4, 1), (99, 25), (0, 26), (0, 701), (0, 702))], ["A1", "B5", "Z100", "AA1", "ZZ1", "AAA1"])
        self.assertEqual([la.mesto_celice(x) for x in ("A1", "b5", "$AA$1", "AAA1", "B0", "XFD1048576", "Shrani", "A1:B2")], [(0, 0), (4, 1), (0, 26), (0, 702), None, (1048575, 16383), None, None])


class ZasedenProgram(unittest.TestCase):
    """LibreOffice ob velikem delu za hip ne odgovori (meja klica 1 s): branje oken se ponovi, odpove sele po treh poskusih."""

    def test_okna_se_preberejo_ob_ponovnem_poskusu(self):
        for napak, uspe in ((0, True), (2, True), (3, False)):
            odgovori = iter([RuntimeError("Timeout was reached")] * napak + [1] * 5)

            def stevilo():
                x = next(odgovori)
                if isinstance(x, Exception):
                    raise x
                return x
            a = _G("application", "k", otroci=[_G("frame", "a")])
            a.get_child_count = stevilo
            with mock.patch.object(la.time, "sleep", lambda s: None):
                if uspe:
                    self.assertEqual([o.get_name() for o in la.okna_aplikacije(_A4, a)], ["a"], napak)
                else:
                    self.assertEqual(izhod(la.okna_aplikacije, _A4, a)["koda"], "napaka")


class NajdiPoId(unittest.TestCase):
    """Element po id: naravnost do predmeta, a samo v dovoljenem oknu; GTK 4 (skrajsan id) z obhodom do zadetka."""

    def setUp(self):
        self.addCleanup(setattr, la, "IZHODISCE", None)

    def test_naravnost_samo_ce_je_v_dovoljenem_oknu(self):
        okno, klici = la.Vozl(":1.5", la.POT_PREDPONA + "1"), []

        def poslji(cilj, pot, vmesnik, metoda, podpis, arg):
            klici.append((pot.rsplit("/", 1)[-1], metoda))
            if metoda == "Get" and arg[1] == "Parent":
                return ((":1.5", la.POT_PREDPONA + {"7": "3", "3": "1", "8": "9", "9": "root"}.get(pot.rsplit("/", 1)[-1], "root")),)
            if metoda == "GetChildren":
                return ([],)
            raise AssertionError(metoda)
        with mock.patch.object(la, "poslji", poslji), mock.patch.object(la, "DOVOLJENA", {":1.5"}):
            self.assertEqual(la.najdi_po_id(la.Dbus, okno, "7", 1e18).path, la.POT_PREDPONA + "7")
            self.assertNotIn("GetChildren", [m for _, m in klici], "brez obhoda okna")
            for tuj in ("8", "../7", "", "7 "):
                self.assertEqual(izhod(la.najdi_po_id, la.Dbus, okno, tuj, 1e18)["koda"], "zastarelo", tuj)

    def libre_office(self, otroci_tabele=False):
        """Kot LibreOffice Calc: starsi celice se koncajo pri notranjem oknu (100), ki ga otroci okna 1 ne poznajo; tabela 5 ima 2^31-1 otrok."""
        starsi, deca = {"60": "5", "5": "4", "4": "3", "3": "100", "100": "root", "77": "100"}, {"1": ["2", "3"], "3": ["4"], "4": ["5"]}
        klici = []

        def poslji(cilj, pot, vmesnik, metoda, podpis, arg):
            ime = pot.rsplit("/", 1)[-1]
            klici.append((ime, metoda if metoda != "Get" else arg[1]))
            if metoda == "Get":
                return (2**31 - 1 if ime == "5" else len(deca.get(ime, [])),) if arg[1] == "ChildCount" else ((":1.5", la.POT_PREDPONA + starsi.get(ime, "root")),)
            assert metoda == "GetChildren", metoda
            assert ime != "5", "otrok preglednice se nikoli ne nasteva: LibreOffice bi obstal"
            return ([(":1.5", la.POT_PREDPONA + d) for d in deca.get(ime, [])],)
        return poslji, klici

    def test_celica_preglednice_cez_starsa_v_oknu_brez_nastevanja_celic(self):
        poslji, klici = self.libre_office()
        okno = la.Vozl(":1.5", la.POT_PREDPONA + "1")
        with mock.patch.object(la, "poslji", poslji), mock.patch.object(la, "DOVOLJENA", {":1.5"}):
            self.assertEqual(la.najdi_po_id(la.Dbus, okno, "60", 1e18).path, la.POT_PREDPONA + "60")
            self.assertEqual(izhod(la.najdi_po_id, la.Dbus, okno, "77", 1e18)["koda"], "zastarelo", "element drugega okna istega programa")
            self.assertEqual(izhod(la.najdi_po_id, la.Dbus, okno, "999", 1e18)["koda"], "zastarelo", "elementa ni vec")
            self.assertEqual(la.otroci_s_stanjem(la.Vozl(":1.5", la.POT_PREDPONA + "5"), ":1.5"), ([], "meja"), "nepopolno, ne prazno")

    def test_celica_po_tabeli_in_naslovu(self):
        poslji, _ = self.libre_office()
        mesta = []

        def s_celicami(cilj, pot, vmesnik, metoda, podpis, arg):
            if metoda != "GetAccessibleAt":
                return poslji(cilj, pot, vmesnik, metoda, podpis, arg)
            mesta.append((pot.rsplit("/", 1)[-1], *arg))
            return ((":1.5", la.POT_PREDPONA + "81" if arg[0] < 9 else "/org/a11y/atspi/null"),)
        okno = la.Vozl(":1.5", la.POT_PREDPONA + "1")
        with mock.patch.object(la, "poslji", s_celicami), mock.patch.object(la, "DOVOLJENA", {":1.5"}):
            c = la.najdi_po_id(la.Dbus, okno, "5!B5", 1e18)
            self.assertEqual((la.vid(c), c.path, mesta), ("5!B5", la.POT_PREDPONA + "81", [("5", 4, 1)]))
            for tuj in ("77!B5", "5!B10", "5!", "5!Shrani", "!B5"):
                self.assertEqual(izhod(la.najdi_po_id, la.Dbus, okno, tuj, 1e18)["koda"], "zastarelo", tuj)
        self.assertEqual([m[0] for m in mesta], ["5", "5"], "tabela drugega okna ni vprasana")

    def test_gtk4_obhod_do_zadetka_in_casovna_meja(self):
        zadnji = _G("push button", "b", pot="b")
        zadnji.get_child_count = mock.Mock(side_effect=AssertionError("po zadetku se ne isce naprej"))
        okno = _G("frame", "a", otroci=[_G("panel", "", pot="p"), zadnji], pot="a")
        la.IZHODISCE = [0, 0]
        self.assertIs(la.najdi_po_id(la.Dbus, okno, "b", 1e18), zadnji)
        self.assertEqual(izhod(la.najdi_po_id, la.Dbus, okno, "b", 0)["koda"], "rok")


class VidnoDrevo(unittest.TestCase):
    """0.2.64 C2: v drevo za model gre najprej, kar je v oknu vidno; prazni ovoji in ponovljeni napisi ne."""

    def drevo(self, okno, najvec=300, rok=1e18, izhodisce=(0, 0)):
        la.IZHODISCE = izhodisce
        self.addCleanup(setattr, la, "IZHODISCE", None)
        v, prek = la.vidno_drevo(_A4, okno, rok, najvec)
        return [(x["id"], x["globina"]) for x in v], prek

    def test_vidni_gumb_pred_vsebino_zunaj_okna_in_brez_ovojev(self):
        zunaj = [_G("panel", "", (0, -500 - i, 100, 20), otroci=[_G("push button", f"skrit {i}", (0, -500 - i, 100, 20), ["click"], pot=f"z{i}")]) for i in range(50)]
        globoko = _G("push button", "Vidni", (10, 10, 30, 30), ["click"], [_G("label", "Vidni", (10, 10, 30, 30), pot="napis"), _G("image", "", (10, 10, 5, 5), pot="ikona")], pot="gumb")
        for _ in range(6):
            globoko = _G("panel", "", (0, 0, 200, 200), otroci=[globoko])
        okno = _G("frame", "Koledar", (0, 0, 400, 300), otroci=[*zunaj, globoko, _G("label", "Napis", (50, 50, 60, 20), pot="n")], pot="okno")
        izid, prek = self.drevo(okno, najvec=4)
        self.assertEqual((izid, prek), ([("okno", 0), ("n", 1), ("gumb", 1), ("z0", 1)], "meja"))
        izid, prek = self.drevo(okno)
        self.assertEqual((len(izid), prek), (53, None), "nic ni izgubljeno: kar je zunaj okna, pride pozneje")
        self.assertNotIn("napis", [i for i, _ in izid], "napis z imenom svojega gumba")

    def test_brez_imena_ostane_samo_kar_je_mogoce_uporabiti(self):
        okno = _G("frame", "", (0, 0, 400, 300), pot="okno", otroci=[
            _G("panel", "", pot="ovoj"), _G("section", "", stanja=(7, 8), pot="vnos"), _G("panel", "", stanja=(8, 12), pot="fokus"), _G("image", "", dejanja=["click"], pot="klik"),
            _G("slider", "", pot="drsnik"), _G("panel", "Ime", pot="ime"), _G("push button", "", dejanja=["click"], opis="Poišči", pot="ikona")])
        self.assertEqual([i for i, _ in self.drevo(okno, izhodisce=None)[0]], ["okno", "vnos", "fokus", "klik", "drsnik", "ime", "ikona"], "splet: tudi odstavek je lahko polje ali gumb")
        self.assertEqual(la.vidno_drevo(_A4, okno, 1e18, 300)[0][-1]["ime"], "Poišči", "gumb z ikono ima ime iz namiga")

    def test_odstavek_strani_z_besedilom_ostane(self):
        # Firefox: odstavek nima imena, besedilo je v vmesniku Text
        odst, prazen = _G("paragraph", "", pot="o"), _G("paragraph", "", pot="p")
        odst.get_text_iface, odst.get_attributes = lambda: odst, dict
        prazen.get_text_iface = lambda: prazen
        A = type("A", (_A4,), {"Text": type("T", (), {"get_character_count": staticmethod(lambda o: 9 if o is odst else 0), "get_text": staticmethod(lambda o, a, b: "Cena: 5 €"[a:b])})})
        v, _ = la.vidno_drevo(A, _G("document web", "Stran", (0, 0, 99, 99), otroci=[odst, prazen], pot="d"), 1e18, 300)
        self.assertEqual([(x["id"], x.get("besedilo")) for x in v], [("d", None), ("o", "Cena: 5 €")])

    def test_gtk4_ovoj_in_napis_brez_odvecnih_klicev(self):
        ovoj, napis = _G("panel", "", dejanja=["click"], pot="ovoj"), _G("label", "Napis", dejanja=["clipboard.copy"] * 8, pot="n")
        for o in (ovoj, napis):
            o.get_state_set = o.get_action_iface = mock.Mock(side_effect=AssertionError("odvecen klic"))
        napis.get_child_count = mock.Mock(side_effect=AssertionError("napis nima otrok"))
        self.assertEqual([i for i, _ in self.drevo(_G("frame", "a", (0, 0, 99, 99), otroci=[ovoj, napis], pot="okno"))[0]], ["okno", "n"])

    def test_casovna_meja_in_neberljiva_lega(self):
        self.assertEqual(self.drevo(_G("frame", "a", otroci=[_G("push button", "b", dejanja=["click"])]), rok=0), ([("1", 0)], "rok"), "okno samo je vedno na seznamu")
        slab = _G("push button", "b", dejanja=["click"], pot="b")
        slab.get_extents = mock.Mock(side_effect=RuntimeError("ni"))
        self.assertEqual(self.drevo(_G("frame", "a", (0, 0, 10, 10), otroci=[slab], pot="a"))[0], [("a", 0), ("b", 1)])

    def test_zaprt_meni_gtk3_nima_lege(self):
        o = _G("menu item", "Nov", (-2**31, -2**31, 1, 1), ["click"], zaslonsko=True)
        la.IZHODISCE = None
        self.assertNotIn("obseg", la.opis_vozlisca(_A4, o, 0))

    def test_dejanje_na_gumbu_z_imenom_iz_namiga(self):
        e = _G("push button", "", (5, 5, 10, 10), ["click"], opis="Poišči")
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, None)), mock.patch.object(la, "najdi_po_id", lambda *a: e):
            arg = {"id": "1", "vloga": "push button", "vrsta": "klik"}
            self.assertEqual(izhod(la.ukaz_dejanje, _A4, {**arg, "ime": ""})["koda"], "drug_element")
            self.assertEqual(e.sprozeno, [])
            self.assertTrue(izhod(la.ukaz_dejanje, _A4, {**arg, "ime": "Poišči"})["ok"])


class _S(_G):
    """Vozlisce strani: besedilo z U+FFFC na mestih otrok (Firefox ima tam vse otroke, Chrome samo tiste, ki niso kosi besedila)."""
    def __init__(self, vloga, ime="", b=None, otroci=(), dejanja=(), stanja=(8, 25), pot="", atributi=None):
        super().__init__(vloga, ime, (5, 5, 20, 10), dejanja, otroci, stanja=stanja, pot=pot or ime or vloga, zaslonsko=True)
        self.b, self.at, self.brano = b, atributi or {}, 0

    def get_text_iface(self):
        return self if self.b is not None else None

    def get_editable_text_iface(self):
        return self if 7 in self.stanja else None

    def get_attributes(self):
        return self.at


def _strani(o, a, b):
    o.brano += 1
    return o.b[a:b]


_AS = type("AS", (_A4,), {"Text": type("T", (), {"get_character_count": staticmethod(lambda o: len(o.b)), "get_text": staticmethod(_strani)})})
O = "\ufffc"


def _brskalnik(*vsebina, b=""):
    return _G("frame", "Brskalnik", (0, 0, 400, 300), stanja=(8, 25), pot="okno", zaslonsko=True, otroci=[_S("document web", "Stran", b or O * len(vsebina), vsebina, pot="dok")])


class BesediloStrani(unittest.TestCase):
    """0.2.64, pregled 22. 12. 2026: vse besedilo okna je mogoce prebrati in preiskati; odrezano je oznaceno, varovala poznajo celo okno."""

    def beri(self, okno, najvec=300, **k):
        v, prek = la.vidno_drevo(_AS, okno, 1e18, najvec, **k)
        return v, prek

    def vrstice(self, okno, **k):
        return [(x["vloga"], x["ime"], x.get("besedilo")) for x in self.beri(okno, **k)[0] if x.get("dok")]

    def test_besedilo_v_ovojih_in_pogovornem_oknu_firefox(self):
        # izmerjeno (Firefox 162): <div>, navedek in pogovorno okno imajo besedilo samo v vmesniku Text
        okno = _brskalnik(
            _S("section", "", "GOLI DIV"), _S("section", "", O, [_S("section", "", f"Rok je {O}, hvala", [_S("link", "12. 1. 2027", "12. 1. 2027", dejanja=["jump"])])]),
            _S("list", "", O, [_S("list item", "• DRUGA", f"• {O}", [_S("paragraph", "", "DRUGA")])]), _S("block quote", "", "NAVEDEK"), _S("panel", "", O * 2, [_S("push button", "Vec", "Vec", dejanja=["press"]), _S("section", "", " ")]),
            _S("dialog", "Potrditev", f"Trajno izbrisati 12 datotek? {O}", [_S("push button", "V redu", "V redu", dejanja=["press"])]))
        self.assertEqual(self.vrstice(okno), [
            ("section", "", "GOLI DIV"), ("section", "", "Rok je 12. 1. 2027, hvala"), ("link", "12. 1. 2027", None), ("list item", "• DRUGA", None), ("block quote", "", "NAVEDEK"), ("push button", "Vec", None),
            ("dialog", "Potrditev", "Trajno izbrisati 12 datotek?  "), ("push button", "V redu", None)])

    def test_kosi_besedila_chrome_se_ne_ponovijo(self):
        # izmerjeno (Chrome 159): ob besedilu odstavka so otroci tudi njegovi kosi »static«
        p = _S("paragraph", "", f"ODSTAVEK z {O} in naprej", [_S("static", "ODSTAVEK z ", "ODSTAVEK z "), _S("link", "povezavo", "povezavo", [_S("static", "povezavo", "povezavo", pot="k")], ["jump"]), _S("static", " in naprej", " in naprej")])
        okno = _brskalnik(p, _S("heading", "Naslov", "Naslov", [_S("static", "Naslov", "Naslov", pot="n")]), _S("static", "GOLI SPAN", "GOLI SPAN"))
        kos = p.get_child_at_index(0)
        kos.get_state_set = kos.get_extents = kos.get_text_iface = odvecni = mock.Mock(side_effect=RuntimeError)
        self.assertEqual(self.vrstice(okno), [("paragraph", "", "ODSTAVEK z povezavo in naprej"), ("link", "povezavo", None), ("heading", "Naslov", None), ("static", "GOLI SPAN", None)])
        odvecni.assert_not_called()  # velika stran ima tisoce takih kosov

    def test_oznaka_ovoja_ne_skrije_besedila_v_njem(self):
        okno = _brskalnik(_S("landmark", "Narocilo 12", O, [_S("paragraph", "", "12")]), _S("list item", "12 kosov", "12 kosov", [_S("paragraph", "", "12", pot="b")]))
        self.assertEqual(self.vrstice(okno), [("landmark", "Narocilo 12", None), ("paragraph", "", "12"), ("list item", "12 kosov", None)])

    def test_vsebina_gesla_se_na_strani_ne_bere(self):
        polja = [_S("entry", "Geslo", "Tr0ub4dor", stanja=(8, 25), pot="a"), _S("entry", "Ime", "hunter2", stanja=(8, 25), atributi={"text-input-type": "password"}, pot="b"), _S("password text", "x", "hunter2", pot="c")]
        polja[2].get_role = lambda: 40
        v, _ = self.beri(_brskalnik(*polja))
        self.assertEqual([(x["id"], x.get("besedilo")) for x in v if x["id"] in "abc"], [("a", None), ("b", None), ("c", None)])
        self.assertEqual([p.brano for p in polja], [0, 0, 0], "niti pri polju samo za branje")

    def test_dolgo_besedilo_je_oznaceno_in_ga_je_mogoce_prebrati_do_konca(self):
        dolg = " ".join(f"beseda{i}" for i in range(1200))
        for o in (_S("paragraph", "", dolg, pot="p"), _S("static", dolg, None, pot="p")):
            kljuc = "besedilo" if o.b else "ime"
            v = la.opis_vozlisca(_AS, o, 1, dok=True)
            self.assertEqual((v[kljuc], v[kljuc + "Izrez"]), (dolg[:600], [0, 400, 0, len(dolg)]), "z okolico za zakrivanje")
            prebrano, od = "", 0
            while od < len(dolg):
                v = la.opis_vozlisca(_AS, o, 1, dok=True, najvec=la.NAJVEC_POGLEDA, od=od)
                a, b, kje, n = v[kljuc + "Izrez"]
                self.assertEqual((kje, n, v[kljuc][:a]), (od, len(dolg), dolg[max(0, od - 200):od]))
                prebrano += v[kljuc][a:b]
                od += b - a
            self.assertEqual(prebrano, dolg)

    def test_pogled_v_element_od_znaka(self):
        dolg = "a" * 5000 + " KONEC"
        okno = _brskalnik(_S("paragraph", "", dolg, pot="p"))
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, okno)), mock.patch.object(la, "najdi_po_id", lambda A, w, i, r: okno.get_child_at_index(0).get_child_at_index(0)):
            j = izhod(la.ukaz_drevo, _AS, {"del": "p", "od": 4000, "rokMs": 5000})
            self.assertEqual(izhod(la.ukaz_drevo, _AS, {"del": "p", "od": "4000"})["koda"], "argumenti")
        self.assertEqual((j["seznam"][1]["id"], j["seznam"][1]["besediloIzrez"], j["seznam"][1]["dok"]), ("p", [200, 1206, 4000, 5006], True))
        self.assertTrue(j["seznam"][1]["besedilo"].endswith("KONEC"))

    def test_iskanje_po_celem_besedilu_pokaze_zadetek(self):
        # n8-dodatno: beseda na mestu 330 odstavka in cez 200. znak polja
        odst = "x " * 165 + "REKLAMÁCIJA številka 7" + " y" * 400
        polje = "z " * 97 + "ZDRAVILO"
        okno = _brskalnik(_S("paragraph", "", odst, pot="p"), _S("entry", "Opombe", polje, stanja=(7, 8, 25), pot="e"), _S("static", "a" * 390 + " žeton", None, pot="s"))
        for iskano, kje, mesto in (("reklamacija   stevilka", "p", 330), ("zdravilo", "e", 194), ("ŽETON", "s", 391)):
            v, prek = self.beri(okno, isci=iskano)
            self.assertEqual(([x["id"] for x in v], prek), (["okno", kje], None), iskano)
            t, iz = v[1].get("besedilo", v[1]["ime"]), v[1].get("besediloIzrez", v[1].get("imeIzrez", [0]))
            self.assertIn(la.norm_ime(iskano), la.norm_ime(t[iz[0]:iz[1]] if len(iz) > 1 else t), "zadetek je v prikazanem delu")
        self.assertEqual(self.beri(okno, isci="ni tega")[0][1:], [])
        self.assertEqual([la.mesto(x, y) for x, y in (("Vsota: 12", "vsota"), ("a" * 9000 + " Čas", "cas"), ("a", "b"), ("ab  c", "b c"))], [0, 9001, None, 1])

    def test_pogovorno_okno_in_polja_so_znana_tudi_v_velikem_oknu(self):
        odst = [_S("paragraph", "", f"odstavek {i}", pot=f"o{i}") for i in range(60)]
        okno = _brskalnik(*odst, _S("form", "", O * 2, [_S("entry", "Prejemnik", "ana@", stanja=(7, 8, 25)), _S("push button", "Poslji", "Poslji", dejanja=["press"])], pot="f"),
                          _S("dialog", "Potrditev", f"Trajno izbrisati? {O}", [_S("push button", "V redu", "V redu", dejanja=["press"])], pot="d"))
        v, prek = self.beri(okno, 20)
        self.assertEqual(([x["id"] for x in v[20:]], prek), (["Prejemnik", "d", "V redu"], "meja"))
        self.assertEqual([(x["id"], x.get("dialog"), x.get("obrazec")) for x in v[20:]], [("Prejemnik", None, "f"), ("d", None, None), ("V redu", "d", None)])
        v, prek = self.beri(okno)
        self.assertEqual(([x["id"] for x in v if x["id"] in ("Prejemnik", "Poslji", "V redu")], prek), (["Prejemnik", "Poslji", "V redu"], None))
        # okno, ki je samo pogovorno, in napis v njem
        d = _G("dialog", "Brisanje", (0, 0, 400, 300), stanja=(8, 25), pot="okno", zaslonsko=True, otroci=[_G("label", "Izbrisati?", (5, 5, 20, 10), stanja=(8, 25), pot="n", zaslonsko=True)])
        self.assertEqual([(x["id"], x.get("dialog")) for x in self.beri(d)[0]], [("okno", None), ("n", "okno")])

    def test_skrito_obvestilo_ni_odprto_pogovorno_okno_in_okrasje_strani(self):
        # izmerjeno: Firefox ima v vmesniku obvestilo z lego (-1, -1, -1, -1); Chrome piko alineje kot svoj kos, izbirni seznam pa ima samo U+FFFC
        skrito = _S("notification", "", pot="obv", otroci=[_S("label", "Staro obvestilo", pot="st")])
        skrito.okno = (-1, -1, -1, -1)
        alineja = _S("list item", "", otroci=[_S("static", "• ", "• ", pot="pika"), _S("paragraph", "", "DRUGA", pot="odst")])
        okno = _brskalnik(alineja, _S("combo box", "Izbor", O), _S("table cell", "✓", "✓"), b=f"{O} GOLI SPAN {O}{O}")
        okno._o.insert(0, skrito)
        v, _ = self.beri(okno)
        self.assertEqual([(x["vloga"], x["ime"], x.get("besedilo")) for x in v], [("frame", "Brskalnik", None), ("document web", "Stran", "  GOLI SPAN   "), ("list item", "", None), ("paragraph", "", "DRUGA"), ("combo box", "Izbor", None), ("table cell", "✓", None)])
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, okno)):
            self.assertEqual(izhod(la.ukaz_stej, _AS, {"elementi": [{"ime": "x", "vloga": "y"}]})["dialogi"], [])

    def test_nepregledano_okno_se_loci_od_polnega_seznama(self):
        vrstice = [_S("label", f"Vrstica {i}", pot=f"v{i}") for i in range(30)]
        okno = _S("frame", "Okno", otroci=[*vrstice, _S("dialog", "Potrditev", pot="dl", otroci=[_S("label", "Izbrisati?", pot="n")])], pot="okno")
        v, prek = la.vidno_drevo(_AS, okno, time.monotonic() + 5, 10)
        self.assertEqual((prek, [x["ime"] for x in v if x["id"] in ("dl", "n")]), ("meja", ["Potrditev", "Izbrisati?"]), "poln seznam: pogovorno okno je vseeno prebrano")
        with mock.patch.object(la, "NAJVEC_VOZLISC", 20):
            self.assertEqual(la.vidno_drevo(_AS, okno, time.monotonic() + 5, 10)[1], "vozlisca", "do konca ni pregledano: varovala tega ne smejo steti za celo okno")

    def test_stanja_kljukice_in_izbire(self):
        for stanje, ime in ((4, "obkljukano"), (20, "pritisnjeno"), (23, "izbrano"), (10, "razprto")):
            self.assertEqual(la.opis_vozlisca(_AS, _S("check box", "K", stanja=(8, stanje)), 0)["stanje"], [ime])

    def test_dejanje_na_elementu_z_zakritim_dolgim_ali_nicnim_imenom(self):
        dolgo = "Ponudba " + "b" * 500
        for pravo, b, ime, ok in (("PIN: 4821", None, "PIN: [zakrito]", True), ("PUK: 4821", None, "PIN: [zakrito]", False),
                                  (dolgo, None, dolgo[:400], True), (dolgo, None, dolgo[60:460], True), (dolgo, None, "Ponudba", False), ("Izbrisi vse", None, "Izbrisi", False), ("", "Izbrisi 12 datotek", "Izbrisi 12 datotek", True), ("", "Izbrisi 12 datotek", "Izbrisi", False)):
            e = _S("section", pravo, b, dejanja=["click"], pot="1")
            with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, None)), mock.patch.object(la, "najdi_po_id", lambda *a: e):
                j = izhod(la.ukaz_dejanje, _AS, {"id": "1", "vloga": "section", "ime": ime, "vrsta": "klik"})
            self.assertEqual((j["ok"], len(e.sprozeno)), (ok, int(ok)), (pravo[:20], ime[:20]))


class IzvorStrani(unittest.TestCase):
    """0.2.65, dve potrditvi: izvor strani in oznaka iskalnega polja; samo lazno drevo, brez pravih oken."""

    el = staticmethod(BranjeOkna.el)

    def dok(self, url, otroci, pot="d", vloga="document web"):
        d = self.el(vloga, "Stran", pot, otroci, okno=(0, 0, 99, 99))
        d.get_document_attributes = lambda: {"DocURL": url} if url is not None else {}
        return d

    def polje(self, pot="p", **atributi):
        e = self.el("entry", "Ime", pot, stanja=(7, 8, 25))
        e.get_attributes = lambda: atributi
        return e

    def drevo(self, *otroci):
        okno = self.el("frame", "Brskalnik", "okno", list(otroci), okno=(0, 0, 400, 300))
        return {x["id"]: x for x in la.vidno_drevo(_A4, okno, 1e18, 300)[0]}, okno

    def test_h1_izvor_samo_https_gostitelj_in_vrata(self):
        for u, p in (("https://Posta.Example.si/pot?x=1#y", "https://posta.example.si"), ("https://a.si:8443/x", "https://a.si:8443"), ("https://a.si:443/", "https://a.si"),
                     ("http://a.si/", ""), ("file:///dom/x.html", ""), ("about:blank", ""), ("data:text/html,x", ""), ("https://u:p@a.si/", ""), ("https://pošta.si/", ""),
                     ("https://xn--pota-2va.si/", ""), ("https://a.si\n.zlo.example/", ""), ("https://a.si:x/", ""), ("https:///pot", ""), ("", ""), (None, ""), (7, "")):
            self.assertEqual(la.izvor_strani(u), p, u)

    def test_h2_elementi_strani_in_okno_dobijo_izvor(self):
        v, _ = self.drevo(self.dok("https://obrazci.example.si/prijava?korak=2", [self.polje()]), self.el("push button", "Nazaj", "g", dejanja=["click"]))
        self.assertEqual((v["p"].get("izvor"), v["p"].get("splet"), v["okno"].get("izvor")), ("https://obrazci.example.si", True, "https://obrazci.example.si"))
        self.assertEqual((v["g"].get("izvor"), v["g"].get("splet")), (None, None), "gumb programa ni del strani")

    def test_h2_stran_brez_preverljivega_izvora_je_splet_brez_izvora(self):
        for url in ("http://a.si/", "file:///dom/x.html", "about:blank", None):
            v, _ = self.drevo(self.dok(url, [self.polje()]))
            self.assertEqual((v["p"].get("izvor"), v["p"].get("splet"), v["okno"].get("izvor")), (None, True, ""), url)
        # dokument programa (pisalnik) brez naslova ni splet
        v, _ = self.drevo(self.dok(None, [self.polje()], vloga="document text"))
        self.assertEqual((v["p"].get("splet"), "izvor" in v["okno"]), (None, False))
        # pisalnik z dokumentom z diska: naslov file: pomeni, da izvora ni, in okno ni Linin dokument za tiho pisanje
        v, _ = self.drevo(self.dok("file:///dom/zapisnik.odt", [self.polje()], vloga="document text"))
        self.assertEqual((v["p"].get("splet"), v["okno"].get("izvor")), (True, ""))

    def test_h3_okvir_v_strani_nima_izvora_okno_obdrzi_zunanjega(self):
        okvir = self.el("internal frame", "", "okvir", [self.dok("https://oglasi.example.com/x", [self.polje("notri")], pot="d2")])
        v, _ = self.drevo(self.dok("https://obrazci.example.si/", [self.polje(), okvir]))
        self.assertEqual((v["notri"].get("izvor"), v["notri"].get("splet"), v["p"].get("izvor"), v["okno"].get("izvor")), (None, True, "https://obrazci.example.si", "https://obrazci.example.si"))
        # vgnezden dokument brez okvirja: drug izvor ali brez naslova = brez izvora, isti izvor ostane
        v, _ = self.drevo(self.dok("https://obrazci.example.si/", [self.dok("https://drugje.example.com/", [self.polje("a")], pot="d2"), self.dok("https://obrazci.example.si/del", [self.polje("b")], pot="d3")]))
        self.assertEqual((v["a"].get("izvor"), v["b"].get("izvor")), (None, "https://obrazci.example.si"))

    def test_h4_dve_zunanji_strani_razlicnih_izvorov_okno_nima_izvora(self):
        v, _ = self.drevo(self.dok("https://a.example.si/", [self.polje("a")]), self.dok("https://b.example.si/", [self.polje("b")], pot="d2"))
        self.assertEqual((v["okno"].get("izvor"), v["a"].get("izvor")), ("", "https://a.example.si"))

    def test_p2_pot_okna_in_placeholder_polja(self):
        v, _ = self.drevo(self.dok("https://obrazci.example.si/prijava?x=1", [self.polje()]))
        self.assertEqual(v["okno"].get("pot"), "/prijava")
        p = self.polje()
        p.get_description = lambda: "CSC"
        v, _ = self.drevo(self.dok("https://obrazci.example.si/", [p]))
        self.assertEqual(v["p"].get("opis"), "CSC")
        q = self.polje(**{"placeholder-text": "TAN"})
        v, _ = self.drevo(self.dok("https://obrazci.example.si/", [q]))
        self.assertEqual(v["p"].get("opis"), "TAN")
        self.assertEqual(la.pot_strani("https://a.si/x/y"), "/x/y")
        self.assertEqual(la.pot_strani("http://a.si/x"), "")

    def test_h5_iskalno_polje_in_samodokoncanje(self):
        for atributi, je in (({"text-input-type": "search"}, True), ({"xml-roles": "searchbox"}, True), ({"xml-roles": "combobox"}, True), ({"autocomplete": "list"}, True), ({"haspopup": "listbox"}, True),
                             ({"text-input-type": "text"}, False), ({"autocomplete": "none"}, False), ({"haspopup": "false"}, False), ({}, False)):
            v, _ = self.drevo(self.dok("https://a.example.si/", [self.polje(**atributi)]))
            self.assertEqual("iskanje" in v["p"]["stanje"], je, atributi)

    def test_dejanje_zavrne_element_z_drugim_izvorom(self):
        p = self.polje()
        _, okno = self.drevo(self.dok("https://drugje.example.com/", [p]))
        arg = {"id": "p", "vloga": "entry", "ime": "Ime", "vrsta": "vnesi", "besedilo": "a"}
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, okno)), mock.patch.object(la, "najdi_po_id", lambda *a: p):
            j = izhod(la.ukaz_dejanje, _A4, {**arg, "izvor": "https://obrazci.example.si"})
            self.assertEqual(j["koda"], "drug_element")
            self.assertIn("stran", j["napaka"])
            p.get_editable_text_iface = lambda: None
            self.assertEqual(izhod(la.ukaz_dejanje, _A4, {**arg, "izvor": "https://drugje.example.com"})["koda"], "ni_vnosa", "isti izvor gre naprej do vnosa")
            self.assertEqual(izhod(la.ukaz_dejanje, _A4, {**arg, "izvor": 7})["koda"], "argumenti")

    def test_h_razmik_izvor_po_dejanju_ni_uspeh(self):
        """Napad 8: med potrjenim izvorom in dejanjem se stran zamenja; dejanje se ne steje za uspeh."""
        g = self.el("push button", "Plačaj", "g", dejanja=["click"])
        dok = self.dok("https://obrazci.example.si/", [g])
        _, okno = self.drevo(dok)
        arg = {"id": "g", "vloga": "push button", "ime": "Plačaj", "vrsta": "klik", "izvor": "https://obrazci.example.si"}
        with mock.patch.object(la, "dovoljeno_okno", lambda A, a: (None, okno)), mock.patch.object(la, "najdi_po_id", lambda *a: g):
            j = izhod(la.ukaz_dejanje, _A4, arg)
            self.assertEqual((j.get("ok"), g.sprozeno), (True, [0]), "isti izvor ostane uspeh")
            g.sprozeno.clear()
            staro = _A4.Action.do_action
            def zamenjaj(o, i):
                dok.get_document_attributes = lambda: {"DocURL": "https://drugje.example.com/"}
                return staro(o, i)
            with mock.patch.object(_A4.Action, "do_action", staticmethod(zamenjaj)):
                j = izhod(la.ukaz_dejanje, _A4, arg)
            self.assertEqual((j.get("ok"), j.get("koda"), g.sprozeno), (False, "negotov", [0]))
            self.assertIn("drug naslov", j.get("napaka", ""))


if __name__ == "__main__":
    unittest.main()
