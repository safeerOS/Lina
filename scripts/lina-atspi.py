#!/usr/bin/env python3
"""Naloga 68: upravljanje oken racunalnika prek dostopnosti AT-SPI (POROCILO-64, priporocilo C).

Klice ga samo Lina (src/lib/lina/upravljanje-zaslona.server.ts): en ukaz, en JSON argument, en JSON odgovor na stdout.
Ukazi: okno (vezava okna v ospredju na AT-SPI), drevo, najdi, na_tocki, dejanje (klik ali vnos besedila), varnost (polje gesla
ali zasebno okno pred sliko za model), stej (enolicnost imen v celem oknu za nacrt klikov), fokus (pred tipko), odlozisce (pred Ctrl+V), oznake (stevilke, oznaka, okvir »pokaži«).
Pravila:
- vsak ukaz razen »okno« dela samo v oknu, ki ga je lastnik dovolil: ime vodila aplikacije + PID z vodila + pot objekta okna;
  zastarela ali tuja referenca je zavrnjena (element mora biti potomec dovoljenega okna);
- polja z geslom (vloga PASSWORD_TEXT) se nikoli ne berejo in vanje se nikoli ne pise; poslusalcev dogodkov ni;
- brez libatspi: Atspi.get_desktop poklice VSE aplikacije na vodilu (GetApplicationBusAddress, Cache.GetItems) in GTK 4.14 z
  WebKitom se ob GetItems sesuje (GtkAtSpiSocket brez starsa -> SIGSEGV, Safeer OS 19. in 20. 12. 2026). Zato surovi D-Bus:
  register in vodilo povesta PID aplikacij, klici gredo samo ciljni aplikaciji (klic() zavrne vsako drugo ime), Cache se ne klice;
- oken Safeer OS (lupina, Player, njihov WebKit) pomocnik ne odpira (koda nedostopno_varno), dokler GTK/WebKit ni popravljen;
- iskanje ima casovno mejo (rokMs) in mejo vozlisc; ob preseganju jasna napaka.
Besedilo iz drevesa je nezaupan podatek (ovije ga orkestrator). Komentarji brez sumnikov.
"""
import contextlib
import functools
import hashlib
import json
import os
import re
import sys
import time
import types
import unicodedata
import warnings
from collections import deque, namedtuple

warnings.filterwarnings("ignore", category=DeprecationWarning)

NAJVEC_VOZLISC = 5000
NASTEVNIH = 50_000
NAJVEC_BESEDILA = 2000
# znakov na seznamu: ime ali napis, vsebina polja; ob pogledu v en element pa toliko naenkrat (naprej od zahtevanega znaka)
NAJVEC_IMENA, NAJVEC_POLJA, NAJVEC_POGLEDA = 400, 200, 4000
# okolica odrezanega besedila: Lina po njej zakrije geslo, ki bi mu rob odrezal oznako (»geslo:«) ali polovico
ROB = 200
# vsebina polja, ki se prebere v enem klicu in primerja cela; pri daljsi stejeta dolzina in oba konca
CELO = 20_000
# najdaljse besedilo strani ali polja, ki se preisce in prebere po delih
NAJVEC_ISKANJA = 200_000
POT_PREDPONA = "/org/a11y/atspi/accessible/"
# odmik okna AT-SPI od okna X11 (okvir upravljalnika oken, sence)
TOLERANCA_OBSEGA = 48
# check in uncheck: potrditveno polje spletne strani (Firefox, Chrome); »open« ne, ker lahko odpre datoteko
KLIK_DEJANJA = ("click", "press", "activate", "toggle", "jump", "check", "uncheck")
# GTK 4 poimenuje predmete z uuid (.../a11y/<uuid>): prvih 12 znakov loci elemente enega programa in je dovolj kratkih za orodja
POT_GTK4 = re.compile(r"/a11y/([0-9a-f]{8})_([0-9a-f]{4})_[0-9a-f_]+$")
# vloge, ki brez imena, vnosa in klika modelu ne povejo nicesar (ovoji, okrasje); njihovi otroci v drevo gredo
OKRASJE = frozenset(("panel", "filler", "viewport", "scroll pane", "split pane", "layered pane", "glass pane", "root pane", "unknown", "section",
                     "grouping", "menu bar", "tool bar", "status bar", "page tab list", "table", "table row", "separator", "image", "icon", "label", "static", "paragraph", "redundant object", "landmark", "article"))
# v dokumentu tudi te (v programu imajo lahko fokus)
OKRASJE_STRANI = OKRASJE | {"list", "description list", "block quote", "form", "caption"}
# ovoji strani: njihovo ime je oznaka (aria-label), ne besedilo, ki je v njih
VSEBNIKI = frozenset(("section", "landmark", "article", "panel", "grouping", "form", "list", "description list", "list box", "table", "table row", "tree", "alert", "dialog", "notification", "log"))
# (x, y) vsebine okna na zaslonu za program, ki svojega mesta na zaslonu ne pozna (GTK 4: zaslonska lega vsakega elementa je 0, 0); sicer None
IZHODISCE = None


def izhod(o):
    sys.stdout.write(json.dumps(o, ensure_ascii=False) + "\n")
    sys.stdout.flush()
    sys.exit(0)


def napaka(koda, sporocilo):
    izhod({"ok": False, "koda": koda, "napaka": sporocilo})


def naslov_vodila():
    """Naslov vodila dostopnosti (preverjen), sicer napaka - pred uvozom Atspi."""
    naslov = os.environ.get("AT_SPI_BUS_ADDRESS", "")
    if not naslov:
        if not os.environ.get("DBUS_SESSION_BUS_ADDRESS") and not os.environ.get("XDG_RUNTIME_DIR"):
            napaka("ni_vodila", "ni vodila seje D-Bus")
        try:
            import gi
            gi.require_version("Gio", "2.0")
            from gi.repository import Gio, GLib
            bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
            r = bus.call_sync("org.a11y.Bus", "/org/a11y/bus", "org.a11y.Bus", "GetAddress", None,
                              GLib.VariantType.new("(s)"), Gio.DBusCallFlags.NO_AUTO_START, 3000, None)
            naslov = r.unpack()[0]
        except Exception:  # noqa: BLE001 - vsak neuspeh = vodila ni
            # vticnik <XDG_RUNTIME_DIR>/at-spi/bus_<zaslon> sme imeti najvec 107 bajtov (sun_path): v globoki mapi podatkov vodilo Lininega zaslona ne nastane
            if len(os.fsencode(os.path.join(os.environ.get("XDG_RUNTIME_DIR", ""), "at-spi", "bus_99"))) > 107:
                napaka("pot_predolga", "pot do vticnika vodila dostopnosti je predolga")
            napaka("ni_vodila", "vodilo dostopnosti (org.a11y.Bus) ni na voljo")
    # unix:path=... mora obstajati (izbrisan vticnik = dbind abort); abstraktni naslovi se ne preverjajo
    for del_ in naslov.split(";")[0].split(","):
        if del_.startswith("unix:path="):
            if not os.path.exists(del_[len("unix:path="):]):
                napaka("ni_vodila", "vticnik vodila dostopnosti manjka (odjava in ponovna prijava ga obnovi)")
    return naslov


# imena vlog kot libatspi 2.52 (atspi_role_get_name): indeks = stevilka vloge iz GetRole
VLOGE = ("invalid|accelerator label|alert|animation|arrow|calendar|canvas|check box|check menu item|color chooser|column header|"
         "combo box|date editor|desktop icon|desktop frame|dial|dialog|directory pane|drawing area|file chooser|filler|"
         "focus traversable|font chooser|frame|glass pane|html container|icon|image|internal frame|label|layered pane|list|list item|"
         "menu|menu bar|menu item|option pane|page tab|page tab list|panel|password text|popup menu|progress bar|push button|"
         "radio button|radio menu item|root pane|row header|scroll bar|scroll pane|separator|slider|spin button|split pane|status bar|"
         "table|table cell|table column header|table row header|tearoff menu item|terminal|text|toggle button|tool bar|tool tip|tree|"
         "tree table|unknown|viewport|window|extended|header|footer|paragraph|ruler|application|autocomplete|editbar|embedded|entry|"
         "chart|caption|document frame|heading|page|section|redundant object|form|link|input method window|table row|tree item|"
         "document spreadsheet|document presentation|document text|document web|document email|comment|list box|grouping|image map|"
         "notification|info bar|level bar|title bar|block quote|audio|video|definition|article|landmark|log|marquee|math|rating|timer|"
         "static|math fraction|math root|subscript|superscript|description list|description term|description value|footnote|"
         "content deletion|content insertion|mark|suggestion|push button menu").split("|")
VLOGA_RAZSIRJENA = 70
V_DBUS, V_REGISTER = "org.freedesktop.DBus", "org.a11y.atspi.Registry"
V_OBJEKT, V_LASTNOSTI = "org.a11y.atspi.Accessible", "org.freedesktop.DBus.Properties"
V_SESTAVINA, V_DEJANJE, V_BESEDILO, V_UREJANJE = (
    "org.a11y.atspi.Component", "org.a11y.atspi.Action", "org.a11y.atspi.Text", "org.a11y.atspi.EditableText")
V_TABELA, V_VREDNOST, V_DOKUMENT = "org.a11y.atspi.Table", "org.a11y.atspi.Value", "org.a11y.atspi.Document"
ROK_KLICA_MS = 1000
# Safeer OS po ukazni vrstici ali programu: /usr/lib/safeer-os/..., safeer_os.py, /usr/lib/safeer-webkit/...; tudi Safeer Browser (isti GTK4 + WebKitGTK)
# shortcut: vzorec gleda celo ukazno vrstico, zato zavrne tudi tujo aplikacijo z »safeer-os« v argumentu (npr. pot datoteke);
# to je zaprta stran (slike ni). Ko GTK/WebKit dobi popravek, odstrani zaporo v celoti.
SAFEER_OS = re.compile(r"safeer[-_]?(os|browser|brskalnik)|safeer-webkit", re.IGNORECASE)
SAFEER_OS_NAPAKA = "Oken Safeer OS Lina začasno ne bere (napaka v GTK/WebKit bi ob branju sesula Safeer OS)"
# imena na vodilu, ki jih sme pomocnik klicati (aplikacije s ciljnim PID); polni jo samo najdi_aplikacijo
DOVOLJENA = set()
_POVEZAVA = None
_GIO = None


def je_safeer_os(pid):
    """Proces Safeer OS (lupina, Player, njihov WebKit)? Odloci /proc PRED vsakim klicem AT-SPI; neberljiv proces = da (ne odpiramo)."""
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            ukaz = f.read().replace(b"\0", b" ").decode("utf-8", "replace")
        return bool(SAFEER_OS.search(ukaz + " " + os.readlink(f"/proc/{pid}/exe")))
    except OSError:
        return True


@functools.lru_cache(maxsize=256)
def _argumenti(podpis, arg):
    """Sestava GLib.Variant je v Pythonu najdrazji del klica, argumenti branja drevesa pa so vedno isti."""
    from gi.repository import GLib
    return GLib.Variant(podpis, arg)


def poslji(cilj, pot, vmesnik, metoda, podpis, arg):
    """Edino mesto, ki res poslje sporocilo na vodilo dostopnosti (Gio, brez libatspi)."""
    global _POVEZAVA, _GIO
    if _POVEZAVA is None:
        import gi
        gi.require_version("Gio", "2.0")
        from gi.repository import Gio
        _GIO = Gio
        _POVEZAVA = Gio.DBusConnection.new_for_address_sync(
            naslov_vodila(), Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
    return _POVEZAVA.call_sync(cilj, pot, vmesnik, metoda, _argumenti(podpis, arg) if podpis else None, None,
                               _GIO.DBusCallFlags.NO_AUTO_START, ROK_KLICA_MS, None).unpack()


def klic(cilj, pot, vmesnik, metoda, podpis=None, *arg):
    """Klic na vodilu dostopnosti: samo vodilu samemu, registru ali aplikaciji s ciljnim PID; vsako drugo ime je zavrnjeno."""
    if cilj not in (V_DBUS, V_REGISTER) and cilj not in DOVOLJENA:
        raise PermissionError(f"klic tuji aplikaciji {cilj} ni dovoljen")
    return poslji(cilj, pot, vmesnik, metoda, podpis, arg)


class Stanja:
    def __init__(self, biti):
        self._b = biti

    def contains(self, s):
        return bool(s // 32 < len(self._b) and self._b[s // 32] >> (s % 32) & 1)


class Vozl:
    """Dostopni objekt (ime vodila, pot) z metodami, ki jih je skripta prej klicala na Atspi.Accessible. Brez predpomnilnika
    (Cache.GetItems se nikoli ne klice); ustvariti vozlisce ne poslje nicesar, vsak klic gre samo aplikaciji vozlisca."""

    def __init__(self, bus, pot):
        self.app = types.SimpleNamespace(bus_name=bus)
        self.path = pot
        self._ot = None
        self._vloga = None
        self._vmesniki = None

    def _k(self, metoda, podpis=None, *arg, vmesnik=V_OBJEKT):
        return klic(self.app.bus_name, self.path, vmesnik, metoda, podpis, *arg)

    def _lastnost(self, ime, vmesnik=V_OBJEKT):
        return self._k("Get", "(ss)", vmesnik, ime, vmesnik=V_LASTNOSTI)[0]

    def _ref(self, r, tuje=True):
        bus, pot = r
        if not bus or pot == "/org/a11y/atspi/null" or (not tuje and bus != self.app.bus_name):
            return None
        return Vozl(bus, pot)

    def get_child_count(self):
        # GetChildren prebere vse otroke v enem sporocilu (tudi nad NAJVEC_OTROK). Preglednica LibreOffice jih ima 2^31-1 in program bi ob
        # klicu obstal (izmerjeno): nad NASTEVNIH se otroci ne nastevajo, branje je oznaceno kot odrezano. GTK 4 takih seznamov nima, druge vloge
        # tudi ne (en klic manj na vozlisce).
        if IZHODISCE is None and re.search("table|tree|list|sheet|neznano", ime_vloge(Dbus, self)):
            n = self._lastnost("ChildCount")
            if isinstance(n, int) and not 0 <= n <= NASTEVNIH:
                self._ot = []
                return NASTEVNIH + 1
        self._ot = self._k("GetChildren")[0]
        return len(self._ot)

    def get_child_at_index(self, i):
        if self._ot is None:
            self.get_child_count()
        return self._ref(self._ot[i]) if i < len(self._ot) else None

    def get_parent(self):
        # stars v drugi aplikaciji (register, vticnica) se ne vrne: nanj ne sme iti noben klic
        return self._ref(self._lastnost("Parent"), tuje=False)

    def get_name(self):
        return self._lastnost("Name")

    def get_description(self):
        return self._lastnost("Description")

    def get_role(self):
        # vloga se v enem zagonu pomocnika prebere enkrat na vozlisce (je_geslo, je_vnosno in opis jo vprasajo veckrat)
        if self._vloga is None:
            self._vloga = self._k("GetRole")[0]
        return self._vloga

    def get_role_name(self):
        r = self.get_role()
        return VLOGE[r] if r < len(VLOGE) and r != VLOGA_RAZSIRJENA else self._k("GetRoleName")[0]

    def get_state_set(self):
        return Stanja(self._k("GetState")[0])

    def get_attributes(self):
        return self._k("GetAttributes")[0]

    def get_document_attributes(self):
        return self._k("GetAttributes", vmesnik=V_DOKUMENT)[0] if self._vmesnik(V_DOKUMENT) is not None else {}

    def get_process_id(self):
        return klic(V_DBUS, "/org/freedesktop/DBus", V_DBUS, "GetConnectionUnixProcessID", "(s)", self.app.bus_name)[0]

    def get_extents(self, koordinate):
        x, y, w, h = self._k("GetExtents", "(u)", koordinate, vmesnik=V_SESTAVINA)[0]
        return types.SimpleNamespace(x=x, y=y, width=w, height=h)

    def get_accessible_at_point(self, x, y, koordinate):
        return self._ref(self._k("GetAccessibleAtPoint", "(iiu)", x, y, koordinate, vmesnik=V_SESTAVINA)[0])

    def _vmesnik(self, ime):
        if self._vmesniki is None:
            self._vmesniki = self._k("GetInterfaces")[0]
        return self if ime in self._vmesniki else None

    def get_action_iface(self):
        return self._vmesnik(V_DEJANJE)

    def get_text_iface(self):
        return self._vmesnik(V_BESEDILO)

    def get_editable_text_iface(self):
        return self._vmesnik(V_UREJANJE)


class Dbus:
    """Oblika modula Atspi (samo to, kar ukazi rabijo) nad surovim D-Bus; stevilke iz atspi-constants.h (libatspi 2.52)."""
    Role = types.SimpleNamespace(PASSWORD_TEXT=40)
    StateType = types.SimpleNamespace(ACTIVE=1, CHECKED=4, EDITABLE=7, ENABLED=8, EXPANDED=10, FOCUSED=12, MULTI_LINE=17, PRESSED=20, SELECTED=23, SENSITIVE=24, SHOWING=25, MANAGES_DESCENDANTS=31)
    CoordType = types.SimpleNamespace(SCREEN=0, WINDOW=1)
    Action = types.SimpleNamespace(
        get_n_actions=lambda o: o._lastnost("NActions", V_DEJANJE),
        get_action_name=lambda o, i: o._k("GetName", "(i)", i, vmesnik=V_DEJANJE)[0],
        do_action=lambda o, i: o._k("DoAction", "(i)", i, vmesnik=V_DEJANJE)[0])
    Text = types.SimpleNamespace(
        get_character_count=lambda o: o._lastnost("CharacterCount", V_BESEDILO),
        get_text=lambda o, od, do: o._k("GetText", "(ii)", od, do, vmesnik=V_BESEDILO)[0])
    # InsertText: dolzina v bajtih (libatspi 2.52)
    EditableText = types.SimpleNamespace(
        set_text_contents=lambda o, besedilo: o._k("SetTextContents", "(s)", besedilo, vmesnik=V_UREJANJE)[0],
        insert_text=lambda o, kje, besedilo: o._k("InsertText", "(isi)", kje, besedilo, len(besedilo.encode()), vmesnik=V_UREJANJE)[0],
        delete_text=lambda o, od, do: o._k("DeleteText", "(ii)", od, do, vmesnik=V_UREJANJE)[0])


def nastavi_vrednost(o, x):
    """Lastnost CurrentValue vmesnika Value (celica preglednice v LibreOffice)."""
    from gi.repository import GLib
    klic(o.app.bus_name, o.path, V_LASTNOSTI, "Set", "(ssv)", V_VREDNOST, "CurrentValue", GLib.Variant("d", x))


Dbus.Value = types.SimpleNamespace(set_current_value=nastavi_vrednost)


def nalozi_atspi():
    """Preveri vodilo dostopnosti in vrne vmesnik nad surovim D-Bus (libatspi se ne nalozi vec)."""
    os.environ["AT_SPI_BUS_ADDRESS"] = naslov_vodila()
    try:
        import gi
        gi.require_version("Gio", "2.0")
        from gi.repository import Gio, GLib  # noqa: F401
    except Exception:  # noqa: BLE001
        napaka("ni_knjiznice", "knjiznica python3-gi (Gio) ni namescena")
    return Dbus


def ime_vloge(Atspi, o):
    try:
        r = o.get_role()
    except Exception:  # noqa: BLE001
        return "neznano"
    if r == Atspi.Role.PASSWORD_TEXT:
        return "geslo"
    try:
        return o.get_role_name() or "neznano"
    except Exception:  # noqa: BLE001
        return "neznano"


IME_GESLA = re.compile(r"gesl|password|passwort|passwd|\bpwd\b|passphrase|mot de passe|contrase|kennwort|\bparol[aeiou]?\b|парол|\bpin\b|lozink|kod[ae]? za|security code|"
                       r"cvv|cvc|\bcsc\b|\btan\b|\bpan\b|imetnik|cardholder|znesek|\bamount\b|secret|skrivn|token|zeton|žeton|\botp\b|[sš]ifr|api[ _-]?key|kljuc api|ključ api", re.IGNORECASE)


def je_geslo(Atspi, o, strogo=False):
    """Polje z geslom: vloga PASSWORD_TEXT ali atribut (spletna polja: input-type, text-input-type) z »password«.
    strogo (vnos, branje besedila): neberljivi atributi = geslo."""
    try:
        if o.get_role() == Atspi.Role.PASSWORD_TEXT:
            return True
    except Exception:  # noqa: BLE001
        return True  # neznano = ne beri in ne pisi
    try:
        at = o.get_attributes() or {}
        return any("password" in str(k).lower() or "password" in str(v).lower() for k, v in dict(at).items())
    except Exception:  # noqa: BLE001
        return strogo


def ime_gesla(o):
    """Ime polja (ali starsa, npr. napis) kaze na geslo ali kodo: vnos zavrnjen tudi, ce vloga ni PASSWORD_TEXT."""
    p = o
    for _ in range(2):
        try:
            if p is None:
                return False
            if IME_GESLA.search(p.get_name() or "") or IME_GESLA.search(p.get_description() or ""):
                return True
            p = p.get_parent()
        except Exception:  # noqa: BLE001
            return True
    return False


def ime_vodila(o):
    """Ime povezave aplikacije na vodilu (Atspi.Application.bus_name), ne ime, ki ga nastavi aplikacija."""
    return getattr(getattr(o, "app", None), "bus_name", None)


NAJVEC_OTROK = 2000


def otroci_s_stanjem(o, bus):
    """(otroci, prekinjeno): kot otroci(), poleg tega pove, ali branje ni bilo popolno (»napaka«) ali je odrezano (»meja«)."""
    try:
        vseh = o.get_child_count()
    except Exception:  # noqa: BLE001
        return [], "napaka"
    izid, prek = [], "meja" if vseh > NAJVEC_OTROK else None
    for i in range(min(vseh, NAJVEC_OTROK)):
        try:
            c = o.get_child_at_index(i)
        except Exception:  # noqa: BLE001
            c = None
        if c is None:
            prek = prek or "napaka"
        elif ime_vodila(c) == bus:
            izid.append(c)
    return izid, prek


def otroci(o, bus):
    """Otroci vozlisca, ki pripadajo dovoljeni aplikaciji (isto ime na vodilu); otrok, ki kaze v drugo aplikacijo, se izpusti."""
    return otroci_s_stanjem(o, bus)[0]


def vid(o):
    if getattr(o, "naslov_celice", None):
        return o.naslov_celice
    p = getattr(o, "path", "") or ""
    if p.startswith(POT_PREDPONA):
        return p[len(POT_PREDPONA):]
    m = POT_GTK4.search(p)
    return m[1] + m[2] if m else p


def je_gtk4(a):
    """GTK 4 ali novejsi (ToolkitName, Version); neberljivo = ne (velja navadna, strozja primerjava lege)."""
    try:
        ime, razlicica = (a._lastnost(x, "org.a11y.atspi.Application") for x in ("ToolkitName", "Version"))
        return str(ime).lower() == "gtk" and int(str(razlicica).split(".")[0]) >= 4
    except Exception:  # noqa: BLE001
        return False


def obseg_elementa(Atspi, o):
    """[x, y, sirina, visina] na zaslonu. Vrze, ce element lege nima."""
    if IZHODISCE is None:
        e = o.get_extents(Atspi.CoordType.SCREEN)
        return [e.x, e.y, e.width, e.height]
    e = o.get_extents(Atspi.CoordType.WINDOW)
    x, y = e.x, e.y
    # GTK 4 pove, kje je VSEBINA elementa (za odmikom sloga), in njegovo zunanjo velikost. Edini otrok gumba (napis, ikona) je na sredi:
    # po njem je znano pravo mesto, sicer bi bil okvir, ki ga vidi lastnik, zamaknjen za odmik (izmerjeno 17 px)
    with contextlib.suppress(Exception):
        if ime_vloge(Atspi, o) not in OKRASJE and o.get_child_count() == 1:
            c = o.get_child_at_index(0).get_extents(Atspi.CoordType.WINDOW)
            if 0 < c.width <= e.width and 0 < c.height <= e.height:
                x, y = c.x + (c.width - e.width) // 2, c.y + (c.height - e.height) // 2
    return [IZHODISCE[0] + x, IZHODISCE[1] + y, e.width, e.height]


def ime_elementa(o):
    """Ime elementa; gumb, ki ima samo ikono, dobi opis (namig programa), da lastnik in model vesta, kaj je."""
    ime = o.get_name() or ""
    return ime if ime.strip() else (o.get_description() or "")


def najdi_aplikacijo(Atspi, pid, bus=None):
    """Aplikacija po PID z vodila (GetConnectionUnixProcessID), ne po imenu, ki ga nastavi aplikacija.
    Register mora biti prebran v celoti: napaka pri kateri koli aplikaciji je napaka, ne »aplikacije ni« (sicer bi zasedena
    aplikacija z drevesom postala okno brez drevesa in klik z misko).
    Odkrivanje ne poklice nobene aplikacije: seznam da register, PID da vodilo. Safeer OS je zavrnjen pred vsakim klicem."""
    if je_safeer_os(pid):
        napaka("nedostopno_varno", SAFEER_OS_NAPAKA)
    try:
        prijavljene = klic(V_REGISTER, POT_PREDPONA + "root", V_OBJEKT, "GetChildren")[0][:500]
        pidi = [(b, pot, klic(V_DBUS, "/org/freedesktop/DBus", V_DBUS, "GetConnectionUnixProcessID", "(s)", b)[0])
                for b, pot in prijavljene]
    except Exception:  # noqa: BLE001
        napaka("napaka", "registra dostopnosti ni mogoce prebrati v celoti")
    zadetki = []
    for b, pot, p in pidi:
        if p == pid and (bus is None or b == bus):
            DOVOLJENA.add(b)
            zadetki.append(Vozl(b, pot))
    return zadetki


def okna_aplikacije(Atspi, a):
    """Okna aplikacije. Zaseden program (LibreOffice) za hip ne odgovori: branje se ponovi, sicer bi en neodgovor koncal nalogo."""
    for poskus in range(3):
        try:
            return [c for i in range(min(a.get_child_count(), 200)) if (c := a.get_child_at_index(i)) is not None]
        except Exception:  # noqa: BLE001
            if poskus < 2:
                time.sleep(0.7)
    napaka("napaka", "oken aplikacije ni mogoce prebrati")


def preveri_zasebno(arg, a, o):
    """Zasebno okno (posta, klepet, gesla) po vzorcu Line (ZASEBNO_OKNO_RACUNALNIKA): ime aplikacije in okna, sproti."""
    vzorec = arg.get("zasebno")
    if not isinstance(vzorec, str) or not vzorec:
        napaka("argumenti", "manjka vzorec zasebnih oken")
    try:
        besedilo = f"{a.get_name() or ''}\t{o.get_name() or ''}"
    except Exception:  # noqa: BLE001
        napaka("zastarelo", "okna ni mogoce prebrati")
    if re.search(vzorec, besedilo, re.IGNORECASE):
        napaka("zasebno", "okno je zasebno")


def dovoljeno_okno(Atspi, arg):
    """(aplikacija, okno) za vezavo iz argumentov ali napaka (zastarelo, tuje, zasebno). Nastavi IZHODISCE (GTK 4)."""
    global IZHODISCE
    if "izhodisce" in arg:
        i = arg["izhodisce"]
        if not (isinstance(i, list) and len(i) == 2 and all(isinstance(v, int) for v in i)):
            napaka("zastarelo", "lege okna ni mogoce prebrati")
        IZHODISCE = i
    pid, bus, okno = arg.get("pid"), arg.get("bus"), arg.get("okno")
    if not isinstance(pid, int) or not isinstance(bus, str) or not isinstance(okno, str):
        napaka("argumenti", "manjka vezava okna")
    apps = najdi_aplikacijo(Atspi, pid, bus)
    if len(apps) != 1:
        napaka("zastarelo", "dovoljena aplikacija ne tece vec (okno je bilo zaprto)")
    for o in okna_aplikacije(Atspi, apps[0]):
        if vid(o) == okno and ime_vodila(o) == bus:
            preveri_zasebno(arg, apps[0], o)
            return apps[0], o
    napaka("zastarelo", "dovoljeno okno ne obstaja vec (zaprto ali ponovno odprto)")


def obhod(Atspi, koren, rok, najvec, strogo=False):
    """Obhod v sirino z mejo casa in vozlisc, samo vozlisca aplikacije okna; vrne (vozlisca, prekinjeno).
    strogo (varnost pred sliko): neuspelo branje otrok ali odrez otrok = prekinjeno (neznano, slike ni)."""
    bus = ime_vodila(koren)
    vrsta = [(koren, 0)]
    izid = []
    prek = None
    while vrsta:
        if time.monotonic() > rok:
            return izid, "rok"
        if len(izid) >= najvec:
            return izid, "meja"
        o, g = vrsta.pop(0)
        izid.append((o, g))
        oo, p = otroci_s_stanjem(o, bus)
        prek = prek or (p if strogo else None)
        vrsta.extend((c, g + 1) for c in oo)
    return izid, prek


def ime_dejanja(ime):
    """Programi isto dejanje imenujejo razlicno (Qt »Press«, GTK »click«): primerjamo male crke."""
    return str(ime or "").strip().lower()


def omogocen(Atspi, st):
    """Omogocen = ENABLED ali SENSITIVE (nekateri programi javijo samo eno od obeh stanj)."""
    return st.contains(Atspi.StateType.ENABLED) or st.contains(Atspi.StateType.SENSITIVE)


def bralec(Atspi, o):
    """(dolzina, beri(od, do)) vsebine; do CELO znakov z enim samim klicem."""
    n = Atspi.Text.get_character_count(o)
    if n > CELO:
        return n, lambda a, b: Atspi.Text.get_text(o, a, b)
    celo = Atspi.Text.get_text(o, 0, n) if n > 0 else ""
    return n, lambda a, b: celo[a:b]


def odtis(n, beri):
    """Odtis vsebine polja: ob dejanju pove, ali je taka, kot jo je videl lastnik, ne da bi surovo besedilo potovalo v Lino in nazaj."""
    t = beri(0, n) if n <= CELO else beri(0, CELO // 2) + beri(n - CELO // 2, n)
    return hashlib.sha256(f"{n}\0{t}".encode("utf-8", "surrogatepass")).hexdigest()[:16]


def daj_del(v, kljuc, n, beri, od, najvec):
    """v[kljuc] = celo besedilo ali njegov del z okolico; takrat v[kljuc + "Izrez"] = [zacetek in konec dela v njem, mesto dela v celoti, dolzina celote]."""
    od = min(max(od, 0), n)
    if od == 0 and n <= najvec:
        v[kljuc] = beri(0, n)
        return
    a, b = max(0, od - ROB), min(n, od + najvec + ROB)
    v[kljuc] = beri(a, b)
    v[kljuc + "Izrez"] = [od - a, min(n, od + najvec) - a, od, n]


def mesto(t, iskano):
    """Kje se v besedilu zacne zadetek (primerjava kot norm_ime: brez naglasov, velikosti crk in odvecnih presledkov); None = ni ga."""
    if iskano not in norm_ime(t):
        return None

    def prvi(n, je):  # najmanjsi p v 0..n, za katerega velja je(p); od njega naprej velja vedno
        a, b = 0, n
        while a < b:
            s = (a + b) // 2
            a, b = (a, s) if je(s) else (s + 1, b)
        return a
    for kje in range(0, len(t), 4000):
        d = t[kje:kje + 4100 + 4 * len(iskano)]
        if iskano in norm_ime(d):
            konec = prvi(len(d), lambda p: iskano in norm_ime(d[:p]))
            return kje + konec - prvi(konec, lambda p: iskano in norm_ime(d[konec - p:konec]))
    return 0


VMESNO = "\ufffc"  # mesto povezave, gumba ali drugega predmeta v besedilu strani


def lastno_besedilo(Atspi, o, ime):
    """Besedilo, ki ga vozlisce strani kaze samo, z imeni povezav na njihovih mestih; "" = nicesar, cesar ne bi povedalo ze ime. Firefox besedilo
    v <div>, navedku ali pogovornem oknu (»Trajno izbrisati 12 datotek?«) pove samo tu."""
    if o.get_text_iface() is None:
        return ""
    b = Atspi.Text.get_text(o, 0, min(Atspi.Text.get_character_count(o), NAJVEC_ISKANJA))
    svoje = " ".join(b.replace(VMESNO, " ").split())
    if not any(c.isalnum() for c in svoje) or svoje in " ".join(ime.split()):
        return ""
    deli = b.split(VMESNO)
    if len(deli) == 1:
        return b
    vmes = []
    with contextlib.suppress(Exception):  # noqa: BLE001 - brez imen ostane besedilo s presledki
        # Firefox: vsak otrok je na svojem mestu; Chrome ima med otroki tudi kose besedila samega
        otr = [o.get_child_at_index(i) for i in range(o.get_child_count())] if len(deli) <= 21 else []
        otr = otr if len(otr) == len(deli) - 1 else [c for c in otr if c is not None and ime_vloge(Atspi, c) != "static"]
        if len(otr) == len(deli) - 1:
            for c in otr:
                vl = "" if c is None else ime_vloge(Atspi, c)
                x = c.get_name() if vl in ("link", "static", "label") else ""
                vmes.append(x or (Atspi.Text.get_text(c, 0, 200) if vl == "static" and c.get_text_iface() is not None else " "))
    return deli[0] + "".join((vmes[i] if i < len(vmes) else " ") + d for i, d in enumerate(deli[1:]))


def url_dokumenta(o):
    """Naslov dokumenta iz vmesnika Document (DocURL: Firefox, Chromium, WebKitGTK; URI: nekateri programi); neberljivo ali brez = ""."""
    try:
        at = dict(o.get_document_attributes() or {})
    except Exception:  # noqa: BLE001
        return ""
    return str(at.get("DocURL") or at.get("URI") or "")


IZVOR = re.compile(r"https://([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?(?:[/?#][^\s\\]*)?")


def izvor_strani(url):
    """https://gostitelj[:vrata] ali "": samo https, gostitelj v ASCII brez punycode (lastnik ga mora znati primerjati), brez uporabnika in gesla."""
    m = IZVOR.fullmatch(url.strip().lower()) if isinstance(url, str) else None
    if not m or "xn--" in m[1] or ".." in m[1] or len(m[1]) > 253:
        return ""
    return f"https://{m[1]}" + (f":{int(m[2])}" if m[2] and int(m[2]) != 443 else "")


def pot_strani(url):
    """Pot dokumenta za vezavo prve potrditve; brez poizvedbe in drobca. Prazno = poti ni."""
    if not isinstance(url, str) or not izvor_strani(url):
        return ""
    m = re.match(r"https://[^/?#]+(/[^?#]*)?", url.strip(), re.I)
    p = (m.group(1) if m and m.group(1) else "/")[:200]
    return p


def izvor_pod(izvor, vloga, o):
    """Izvor strani za potomce elementa `o`. None = ni v spletnem dokumentu; "" = splet brez preverljivega izvora (http, file, about, vgnezden
    okvir, vgnezden dokument z drugim izvorom); niz = vsi dokumenti nad elementom imajo ta izvor."""
    if vloga == "internal frame":
        return izvor if izvor is None else ""  # vsebina okvirja je druga stran: lastnik potrdi samo zunanjo
    if not vloga.startswith("document"):
        return izvor
    u = url_dokumenta(o)
    if not u and vloga != "document web":
        return izvor
    iz = izvor_strani(u)
    return iz if izvor is None else izvor if iz and iz == izvor else ""


def izvor_elementa(Atspi, okno, o):
    """Izvor strani, v kateri je element (po njegovih starsih, isto pravilo kot pri branju drevesa); "" = ni stran ali izvora ni."""
    pot, p = [], o
    for _ in range(200):
        try:
            p = p.get_parent()
        except Exception:  # noqa: BLE001
            return ""
        if p is None:
            break
        pot.append(p)
        if vid(p) == vid(okno):
            break
    izvor = None
    for p in reversed(pot):
        izvor = izvor_pod(izvor, ime_vloge(Atspi, p), p)
    return izvor or ""


def izvor_okna_zdaj(Atspi, okno):
    """Izvor zunanjega dokumenta okna zdaj; "" = okna ni mogoce prebrati ali izvora ni. Po dejanju element lahko izgine, okno ostane."""
    try:
        d, _ = vidno_drevo(Atspi, okno, time.monotonic() + 2, 300)
    except Exception:  # noqa: BLE001
        return ""
    return (d[0].get("izvor") or "") if d else ""


def izvor_po_dejanju(Atspi, okno, o, potrjen):
    """Po oddanem dejanju: True, ce je stran se tista, ki jo je lastnik potrdil. Element, ki je izginil, ni sprememba, ce okno drzi isti izvor."""
    po = izvor_elementa(Atspi, okno, o)
    if po == potrjen:
        return True
    return po == "" and izvor_okna_zdaj(Atspi, okno) == potrjen


# polje, ki odda ali isce ze med tipkanjem: vrsta vnosa, vloga ARIA, samodokoncanje, pojavni seznam
def je_iskanje(o):
    try:
        at = {str(k).lower(): str(v).lower() for k, v in dict(o.get_attributes() or {}).items()}
    except Exception:  # noqa: BLE001
        return True  # neberljivo: raje vprasanje kot tihi vnos
    return (at.get("text-input-type") == "search" or bool({"searchbox", "combobox", "search"} & set(at.get("xml-roles", "").split()))
            or at.get("autocomplete", "none") not in ("none", "off", "") or at.get("haspopup", "false") not in ("false", ""))


STANJA = (("fokus", "FOCUSED"), ("urejljivo", "EDITABLE"), ("vecvrsticno", "MULTI_LINE"), ("obkljukano", "CHECKED"), ("pritisnjeno", "PRESSED"), ("izbrano", "SELECTED"), ("razprto", "EXPANDED"))
# vloge, pri katerih je besedilo vsebina (polje) ali napis brez imena (odstavek)
VLOGE_BESEDILA = ("text", "entry", "terminal", "paragraph", "editbar", "combo box", "spin button")


def opis_vozlisca(Atspi, o, g, obseg=None, stanja=None, dok=False, najvec=None, od=0, isci=None):
    """dok: vozlisce strani (bere se tudi njegovo lastno besedilo); najvec in od: pogled v en element (vec besedila, od tega znaka naprej);
    isci (norm_ime): preisce se vse besedilo, prikaz se zacne malo pred zadetkom, "zadetek" pove, ali ga je kaj."""
    v = {"id": vid(o), "vloga": ime_vloge(Atspi, o), "globina": g}
    zadetek = []

    def daj(kljuc, n, beri, meja):
        kje = mesto(beri(0, min(n, NAJVEC_ISKANJA)), isci) if isci else None
        zadetek.append(kje is not None)
        daj_del(v, kljuc, n, beri, max(0, kje - 60) if kje is not None and n > meja else od if od < n else 0, najvec or meja)

    def koncaj():
        if isci:
            v["zadetek"] = any(zadetek)
        return v
    try:
        ime = o.get_name() or ""
        ime = ime if ime.strip() or v["vloga"] in OKRASJE else ime_elementa(o)
    except Exception:  # noqa: BLE001
        ime = ""
    daj("ime", len(ime), lambda a, b: ime[a:b], NAJVEC_IMENA)
    if IZHODISCE is not None and v["vloga"] in OKRASJE:
        # GTK 4: ovoji in napisi nimajo ne vnosa ne klika, imajo pa vsi vmesnik dejanj (napis osem: kopiraj, izbrisi ...): pet klicev manj na vozlisce
        with contextlib.suppress(Exception):  # noqa: BLE001
            v["obseg"] = obseg or obseg_elementa(Atspi, o)
        v["stanje"] = []
        return koncaj()
    try:
        st = stanja or o.get_state_set()
        v["stanje"] = [ime_st for ime_st, s in STANJA if st.contains(getattr(Atspi.StateType, s, -1))]
        if v["vloga"] == "table cell" and "urejljivo" in v["stanje"]:
            v["stanje"] = [x for x in v["stanje"] if x != "vecvrsticno"]
            if o.get_editable_text_iface() is None:
                v["stanje"].append("samo-stevilo" if o._vmesnik(V_VREDNOST) is not None else "brez-vnosa")
        if not omogocen(Atspi, st):
            v["stanje"].append("onemogoceno")
    except Exception:  # noqa: BLE001
        v["stanje"] = []
    with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
        ob = obseg or obseg_elementa(Atspi, o)
        if ob[0] > -2**31:  # GTK 3 da elementu zaprtega menija najmanjse celo stevilo: lege nima
            v["obseg"] = ob
    with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
        if o.get_action_iface() is not None:
            v["dejanja"] = [ime_dejanja(Atspi.Action.get_action_name(o, i)) for i in range(min(Atspi.Action.get_n_actions(o), 8))]
    # besedilo polj samo, ce ni geslo (vloga, atribut, ime polja) - pri geslu se get_text nikoli ne poklice
    # vloga je prva: pri gumbih in ovojih se drugih pet klicev ne naredi (branje drevesa)
    polje = "urejljivo" in v["stanje"]
    if polje and je_iskanje(o):
        v["stanje"].append("iskanje")
    if polje:
        opis = ""
        with contextlib.suppress(Exception):  # noqa: BLE001
            opis = (o.get_description() or "").strip()
        with contextlib.suppress(Exception):  # noqa: BLE001
            at = {str(k).lower(): str(v) for k, v in dict(o.get_attributes() or {}).items()}
            opis = opis or (at.get("placeholder") or at.get("placeholder-text") or "").strip()
        if opis and opis != ime:
            v["opis"] = opis[:200]
    stran = dok and not polje and (v["vloga"] == "paragraph" or v["vloga"] not in VLOGE_BESEDILA) and v["vloga"] != "geslo"
    if not stran and (v["vloga"] in VLOGE_BESEDILA or v["vloga"] == "table cell" and polje) and not je_geslo(Atspi, o, strogo=True) and not ime_gesla(o):
        with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
            n, beri = bralec(Atspi, o) if o.get_text_iface() is not None else (0, None)
            if beri is not None and (polje or any(c.isalnum() for c in beri(0, min(n, CELO)))):  # izbirni seznam v Chromu: samo U+FFFC
                daj("besedilo", n, beri, NAJVEC_POLJA if polje else NAJVEC_IMENA)
                v["znakov"] = n
                v["vsebina"] = odtis(n, beri)
                if "besediloIzrez" in v:
                    v["konec"] = beri(max(0, n - 60 - ROB), n)  # Lina pokaze zadnjih 60 znakov
    elif stran:
        with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
            t = lastno_besedilo(Atspi, o, ime)
            if t:
                daj("besedilo", len(t), lambda a, b: t[a:b], NAJVEC_IMENA)
    return koncaj()


def najdi_po_id(Atspi, okno, eid, rok):
    bus = ime_vodila(okno)
    tabela, _, naslov = eid.rpartition("!")
    if tabela:
        with contextlib.suppress(Exception):  # noqa: BLE001 - naslova ali celice na listu ni
            o = celica_tabele(najdi_po_id(Atspi, okno, tabela, rok), *mesto_celice(naslov))
            if o is not None:
                return o
        napaka("zastarelo", "celice ni vec v dovoljenem oknu")
    # id je pot predmeta (vsi razen GTK 4): naravnost do njega, a samo, ce ga starsi pripeljejo do dovoljenega okna; sicer obhod okna
    ciljni, starsi = None, set()
    if IZHODISCE is None and re.fullmatch(r"[A-Za-z0-9_]+(/[A-Za-z0-9_]+)*", eid):
        ciljni = Vozl(bus, POT_PREDPONA + eid)
        if je_potomec(okno, ciljni, starsi):
            return ciljni
    vrsta, pregledano = deque([okno]), 0
    while vrsta and pregledano < NAJVEC_VOZLISC:
        if time.monotonic() > rok:
            napaka("rok", "elementa ni (casovna meja iskanja)")
        o = vrsta.popleft()
        pregledano += 1
        if vid(o) == eid:
            return o
        # LibreOffice: starsi elementa se koncajo pri notranjem oknu programa; element je v oknu, ce je v njem kateri od njegovih starsev
        if getattr(o, "path", None) in starsi:
            return ciljni
        vrsta.extend(otroci(o, bus))
    napaka("zastarelo", "element ne obstaja vec v dovoljenem oknu")


def pid_odjemalca(xid):
    """PID programa, ki je okno X11 res odprl, kot ga pozna streznik X (razsiritev XRes); _NET_WM_PID si program nastavi sam. None = neznano."""
    import ctypes as c

    class Dolocilo(c.Structure):
        _fields_ = [("odjemalec", c.c_ulong), ("maska", c.c_uint)]

    class Vrednost(c.Structure):
        _fields_ = [("dolocilo", Dolocilo), ("dolzina", c.c_long), ("vrednost", c.c_void_p)]
    try:
        x, r = c.CDLL("libX11.so.6"), c.CDLL("libXRes.so.1")
        obravnava = c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_void_p)
        tiho = obravnava(lambda *_: 0)  # okno je lahko medtem zaprto: privzeta obravnava napake bi koncala proces
        x.XSetErrorHandler.argtypes = [obravnava]
        x.XSetErrorHandler(tiho)
        x.XOpenDisplay.restype, x.XOpenDisplay.argtypes, x.XCloseDisplay.argtypes = c.c_void_p, [c.c_char_p], [c.c_void_p]
        r.XResQueryClientIds.argtypes = [c.c_void_p, c.c_long, c.POINTER(Dolocilo), c.POINTER(c.c_long), c.POINTER(c.POINTER(Vrednost))]
        r.XResGetClientPid.argtypes = [c.POINTER(Vrednost)]
        zaslon = x.XOpenDisplay(None)
        if not zaslon:
            return None
        n, v = c.c_long(0), c.POINTER(Vrednost)()
        ni = r.XResQueryClientIds(zaslon, 1, c.byref(Dolocilo(xid, 2)), c.byref(n), c.byref(v))  # 2 = XRES_CLIENT_ID_PID_MASK
        pid = r.XResGetClientPid(v) if ni == 0 and n.value == 1 else -1
        x.XCloseDisplay(zaslon)
        return pid if pid > 0 else None
    except (OSError, AttributeError):
        return None


def ukaz_pidi(arg):
    """PID programa, ki je odprl vsako od oken X11 (0 = neznano). Program v peskovniku ima svoj prostor PID, zato _NET_WM_PID, ki si ga zapise sam,
    tu ne pomeni nicesar; streznik X in vodilo dostopnosti ga poznata po Lininem. Brez AT-SPI."""
    okna = arg.get("okna")
    if not (isinstance(okna, list) and len(okna) <= 64 and all(isinstance(x, int) and 0 < x < 2**32 for x in okna)):
        napaka("argumenti", "okna: do 64 celih stevil")
    izhod({"ok": True, "pidi": [pid_odjemalca(x) or 0 for x in okna]})


def ukaz_okno(Atspi, arg):
    """Okno v ospredju (pid in naslov iz X11) v AT-SPI: natanko eno okno aplikacije s tem imenom."""
    pid, naslov, obseg, rob = arg.get("pid"), arg.get("naslov"), arg.get("obseg"), arg.get("rob") or [0, 0, 0, 0]
    if not isinstance(pid, int) or not isinstance(naslov, str):
        napaka("argumenti", "manjka pid ali naslov")
    if not (isinstance(obseg, list) and len(obseg) == 4 and all(isinstance(v, int) for v in obseg)):
        napaka("argumenti", "manjka obseg okna X11")
    if not (isinstance(rob, list) and len(rob) == 4 and all(isinstance(v, int) for v in rob)):
        napaka("argumenti", "neveljaven rob okna X11")
    apps = najdi_aplikacijo(Atspi, pid)
    if not apps:
        napaka("brez_drevesa", "aplikacija ni v drevesu dostopnosti")
    kand, sporocila = [], []
    for a in apps:
        okna = okna_aplikacije(Atspi, a)
        for o in okna:
            try:
                if o.get_name() == naslov:
                    kand.append((a, o))
                elif ime_vloge(Atspi, o) == "alert":
                    sporocila.append((a, o))
            except Exception:  # noqa: BLE001
                continue
    # GTK 3 oknu sporocila da ime po vrsti (»Question«), ne po naslovu: isti program in isto mesto zadoscata
    kand = kand or sporocila
    if not kand:
        if all(not okna_aplikacije(Atspi, a) for a in apps):
            napaka("brez_drevesa", "aplikacija nima drevesa dostopnosti")
        napaka("ni_okna", "okna s tem naslovom ni v drevesu dostopnosti")
    # _NET_WM_PID in naslov nastavi aplikacija sama: okno X11 in okno AT-SPI morata lezati na istem mestu z isto velikostjo
    # (lastnik okno potrdi, ko je v ospredju lahko okno Line, zato ospredje ni pogoj)
    # GTK 4 mesta na zaslonu ne pove: namesto njega velja natancna velikost vsebine (okno X11 brez roba s senco), okno pa mora biti v
    # ospredju v X11 IN aktivno v AT-SPI (spodaj), sicer bi okno druge aplikacije z istim naslovom in velikostjo lahko podtaknilo vezavo
    brez_lege = {ime_vodila(a) for a in apps if je_gtk4(a)}

    def ujema(a, o):
        try:
            e = o.get_extents(Atspi.CoordType.SCREEN)
        except Exception:  # noqa: BLE001
            return False
        if ime_vodila(a) in brez_lege:
            return arg.get("aktivno") is True and abs(e.width - obseg[2] + rob[0] + rob[1]) <= 2 and abs(e.height - obseg[3] + rob[2] + rob[3]) <= 2
        return all(abs(a - b) <= TOLERANCA_OBSEGA for a, b in zip((e.x, e.y, e.width, e.height), obseg))
    na_mestu = [(a, o) for a, o in kand if ujema(a, o)]
    if not na_mestu and brez_lege and arg.get("aktivno") is not True:
        napaka("ni_okna", "okno tega programa (GTK 4) je mogoce prepoznati samo, ko je v ospredju")
    if not na_mestu:
        napaka("ni_okna", "okno s tem naslovom ni na mestu potrjenega okna")
    # dve okni z istim naslovom na skoraj istem mestu: ne ugibaj (ospredje bi izbralo okno, ki ga lastnik ni potrdil)
    if len(na_mestu) > 1:
        napaka("dvoumno", "vec oken z enakim naslovom na istem mestu")
    a, o = na_mestu[0]
    # je okno X11 v ospredju, mora biti tudi okno AT-SPI aktivno (_NET_WM_PID in naslov lahko podtakne druga aplikacija). Chromium stanja
    # »aktivno« nikoli ne javi (izmerjeno): zadosca tudi, da je okno res odprl ta proces
    try:
        aktivno = o.get_state_set().contains(Atspi.StateType.ACTIVE)
    except Exception:  # noqa: BLE001
        aktivno = False
    if arg.get("aktivno") is True and not aktivno and not (ime_vodila(a) not in brez_lege and isinstance(arg.get("xid"), int) and pid_odjemalca(arg["xid"]) == pid):
        napaka("ni_okna", "okno v ospredju ni aktivno okno te aplikacije v drevesu dostopnosti")
    if ime_vodila(a) is None or not vid(o):
        napaka("napaka", "okno nima imena na vodilu dostopnosti")
    preveri_zasebno(arg, a, o)
    izhod({"ok": True, "bus": ime_vodila(a), "okno": vid(o), "pid": a.get_process_id(), "vloga": ime_vloge(Atspi, o),
           **({"brezLege": True} if ime_vodila(a) in brez_lege else {})})


# vec celic = preglednica: LibreOffice javi 17 milijard otrok, zato se nikoli ne stejejo
NAJVEC_CELIC_TABELE = 5000
BLOK_VRSTIC, BLOK_STOLPCEV, NAJVEC_CELIC = 40, 12, 150


def ime_celice(vrstica, stolpec):
    s, n = "", stolpec + 1
    while n:
        n, d = divmod(n - 1, 26)
        s = chr(65 + d) + s
    return f"{s}{vrstica + 1}"


def mesto_celice(ime):
    """»B5« -> (4, 1); kar ni naslov celice, je None."""
    m = re.fullmatch(r"\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})", ime.strip())
    if not m:
        return None
    st = 0
    for z in m[1].upper():
        st = st * 26 + ord(z) - 64
    return int(m[2]) - 1, st - 1


def celica_tabele(t, r, c):
    """Celica preglednice z id po tabeli in naslovu (»12!B5«): Calc njen predmet po nekaj sekundah zavrze in naslednjic naredi novega z drugo potjo."""
    o = t._ref(t._k("GetAccessibleAt", "(ii)", r, c, vmesnik=V_TABELA)[0])
    if o is not None:
        o.naslov_celice = f"{vid(t)}!{ime_celice(r, c)}"
    return o


def celice_preglednice(Atspi, o, rok, isci=None):
    """Celice, ki jih model potrebuje: podatki v vidnem delu lista z eno prazno vrstico in stolpcem ob njih in celica s kazalcem; pri iskanju
    celica s tem naslovom ali vsebino. None = navadna tabela (bere se po otrocih)."""
    try:
        vrstic, stolpcev = (o._lastnost(x, V_TABELA) for x in ("NRows", "NColumns"))
    except Exception:  # noqa: BLE001
        return None
    if vrstic * stolpcev <= NAJVEC_CELIC_TABELE:
        return None

    if isci and mesto_celice(isci):
        r, c = mesto_celice(isci)
        return [celica_tabele(o, r, c)] if r < vrstic and c < stolpcev else []
    r0 = c0 = 0
    with contextlib.suppress(Exception):  # noqa: BLE001 - prva vidna celica; ce je ni, zacetek lista
        e = o.get_extents(Atspi.CoordType.SCREEN)
        r0, c0 = mesto_celice(o.get_accessible_at_point(e.x + 3, e.y + 3, Atspi.CoordType.SCREEN).get_name())
    blok, polne, kazalec = {}, [], None
    for r in range(r0, min(r0 + BLOK_VRSTIC, vrstic)):
        for c in range(c0, min(c0 + BLOK_STOLPCEV, stolpcev)):
            if time.monotonic() > rok:
                break
            with contextlib.suppress(Exception):  # noqa: BLE001 - neberljiva celica se izpusti
                x = blok[r, c] = celica_tabele(o, r, c)
                if Atspi.Text.get_character_count(x):
                    polne.append((r, c))
                if x.get_state_set().contains(Atspi.StateType.FOCUSED):
                    kazalec = (r, c)
    if isci:
        return [blok[m] for m in polne if norm_ime(isci) in norm_ime(Atspi.Text.get_text(blok[m], 0, 200))]
    r1, c1 = max((r for r, _ in polne), default=r0) + 1, max((c for _, c in polne), default=c0) + 1
    izid = [m for m in blok if r1 >= m[0] >= min((r for r, _ in polne), default=r0) and c1 >= m[1] >= min((c for _, c in polne), default=c0)][:NAJVEC_CELIC]
    return [blok[m] for m in ([kazalec] if kazalec and kazalec not in izid else []) + izid]


def stevilo(besedilo):
    """»1.684,35«, »-3,5«, »12.5«, »1 200« -> stevilo; kar ni golo stevilo (formula, datum, besedilo), je None."""
    b = besedilo.strip().replace("\u00a0", " ")
    if re.fullmatch(r"-?\d{1,3}([. ]\d{3})+(,\d+)?", b):
        return float(re.sub(r"[. ]", "", b).replace(",", "."))
    return float(b.replace(",", ".")) if re.fullmatch(r"-?\d+([.,]\d+)?", b) else None


VNOSNE_VLOGE = ("text", "entry", "password text", "spin button", "editbar", "combo box", "terminal")


# vrstni red branja okna: odprto pogovorno okno, vsebina dokumenta, drugo vidno, orodne vrstice, meniji, kar je zunaj vidnega dela
DIALOG, DOKUMENT, VIDNO, ORODJA, MENIJI, ZUNAJ = range(6)
RAZRED_OTROK = {"tool bar": ORODJA, "status bar": ORODJA, "menu bar": MENIJI, "menu": MENIJI, "popup menu": MENIJI}
MENIJSKE = frozenset(("menu", "menu item", "check menu item", "radio menu item", "popup menu"))
VLOGE_DIALOGA = ("alert", "dialog", "file chooser", "color chooser", "font chooser", "option pane", "notification", "info bar")
# kos strani samo iz teh znakov (pika alineje) je okrasje
LOCILA = "•◦▪‣·|–—-:;,.() "
# mesto vozlisca: globina, besedilo prikazanega vozlisca nad njim, v dokumentu, v zaprtem meniju, id pogovornega okna in obrazca nad njim
# izvor: glej izvor_pod (pogled v del okna ga ne doloca: None)
Mesto = namedtuple("Mesto", "g nad dok zaprt dialog obrazec izvor", defaults=(None,))


def nad_elementom(Atspi, okno, o):
    """Mesto elementa v oknu po njegovih starsih (pogled v del okna)."""
    dok, dialog, obrazec, p = False, None, None, o
    for _ in range(200):
        if p is None or vid(p) == vid(okno):
            break
        vl = ime_vloge(Atspi, p)
        dok = dok or vl.startswith("document")
        dialog = dialog or (vid(p) if vl in VLOGE_DIALOGA else None)
        obrazec = obrazec or (vid(p) if vl == "form" else None)
        try:
            p = p.get_parent()
        except Exception:  # noqa: BLE001
            break
    return Mesto(1, "", dok, False, dialog, obrazec)


def je_dialog(vloga, e):
    """Odprto pogovorno okno: Firefox ima v vmesniku tudi skrita obvestila z lego (-1, -1, -1, -1)."""
    return vloga in VLOGE_DIALOGA and (e is None or e[2] > 0 and e[3] > 0)


def vidno_drevo(Atspi, okno, rok, najvec, isci=None, koren=None):
    """(opisi, prekinjeno) za model in varovala. Skritega (zaprt meni, skrita vrstica, neaktiven zavihek) ni: lastnik ga ne vidi. Vrstni red: odprto
    pogovorno okno, besedilo in vsebina dokumenta v bralnem vrstnem redu, drugo vidno, orodne vrstice, meniji, na koncu pomaknjena vsebina
    dokumenta - dokument je sicer v xed sele 426., v Writerju 1186. vozlisce. Brez praznih ovojev in besedil, ki ponovijo, kar je ze povedal
    element nad njimi. Ko je seznam poln (»meja«), pridejo nanj samo se pogovorna okna z vsebino in polja, da varovala poznajo celo okno.
    isci: samo zadetki po napisu (tudi v zaprtih menijih, oznaceni »skrito«); koren: samo ta del okna."""
    bus = ime_vodila(okno)
    kaze = lambda st: st is not None and st.contains(Atspi.StateType.SHOWING)  # noqa: E731

    def poskusi(f, *a):
        try:
            return f(*a)
        except Exception:  # noqa: BLE001 - neberljivo: kot vidno in brez lege
            return None
    w = poskusi(obseg_elementa, Atspi, okno)
    # GTK 4 stanje SHOWING da tudi vsebini zunaj pogleda, kaksen program pa ga ne javi niti za okno: tam odloca samo lega
    po_stanju = IZHODISCE is None and kaze(poskusi(okno.get_state_set))
    iskano = norm_ime(isci) if isci else None
    vrste = [deque() for _ in range(6)]
    izid, pregledano, poln = [opis_vozlisca(Atspi, okno, 0, w)], 0, False
    okno_dialog = vid(okno) if izid[0]["vloga"] in VLOGE_DIALOGA else None  # okno samo je pogovorno: vse v njem je njegovo besedilo
    zacetek = Mesto(1, "", False, False, okno_dialog, None) if koren is None else nad_elementom(Atspi, okno, koren)
    zunanji = set()  # izvori zunanjih spletnih dokumentov okna: natanko eden neprazen = izvor okna
    vrste[DOKUMENT if zacetek.dok else VIDNO].extend((o, zacetek) for o in otroci(koren or okno, bus))
    while any(vrste):
        if time.monotonic() > rok:
            return izid, "rok"
        if pregledano >= NAJVEC_VOZLISC or len(izid) >= najvec + 200:
            return izid, "vozlisca"  # do konca ni pregledano: tudi za pogovorna okna in polja se ne ve
        if len(izid) >= najvec:
            if iskano or koren is not None:
                return izid, "meja"
            poln = True
        r = next(i for i, q in enumerate(vrste) if q)
        o, m = vrste[r].popleft()
        pregledano += 1
        vloga = ime_vloge(Atspi, o)
        # Chrome besedilo odstavka pove se enkrat po kosih: kos brez drugih klicev odpade, ce je v besedilu elementa nad njim
        if vloga == "static" and m.dok and " ".join((poskusi(o.get_name) or "\0").split()) in m.nad:
            continue
        v, klik, besedilo = None, False, ""
        if not poln or m.dialog != okno_dialog or vloga in VLOGE_DIALOGA or vloga in VNOSNE_VLOGE or vloga == "geslo":
            st = poskusi(o.get_state_set) if po_stanju else None
            if po_stanju and not kaze(st) and not m.zaprt and r != ZUNAJ:
                if m.dok:
                    vrste[ZUNAJ].append((o, m))
                    continue
                if not (iskano and vloga in MENIJSKE):
                    continue
                m = m._replace(zaprt=True)
            e = None if m.zaprt else poskusi(obseg_elementa, Atspi, o)
            if r != ZUNAJ and w and e and (e[0] + e[2] <= w[0] or e[1] + e[3] <= w[1] or e[0] >= w[0] + w[2] or e[1] >= w[1] + w[3]):
                vrste[ZUNAJ].append((o, m))
                continue
            if vloga in VLOGE_DIALOGA and not je_dialog(vloga, e):
                continue
            v = opis_vozlisca(Atspi, o, m.g, e, st, dok=m.dok or vloga.startswith("document"), isci=iskano)
            zadetek = v.pop("zadetek", False)
            klik = any(d in KLIK_DEJANJA for d in v.get("dejanja", []))
            besedilo = " ".join((v["ime"] if v["ime"].strip() else v.get("besedilo", "")).split())
            brez = vloga in (OKRASJE_STRANI if m.dok else OKRASJE) and not klik and "urejljivo" not in v["stanje"] and "fokus" not in v["stanje"]
            ponovljeno = brez and besedilo in m.nad and not (v["ime"].strip() and v.get("besedilo", "").strip())
            for kljuc, x in (("dok", m.dok), ("skrito", m.zaprt), ("dialog", m.dialog), ("obrazec", m.obrazec), ("izvor", m.izvor), ("splet", m.izvor is not None)):
                if x:
                    v[kljuc] = x
            if vloga != "separator" and not ponovljeno and not (brez and m.dok and not besedilo.strip(LOCILA)) and (zadetek if iskano else besedilo or not brez):
                izid.append(v)
                m = m._replace(g=m.g + 1)
        elif vloga in MENIJSKE:
            continue
        if vloga in ("label", "image", "icon") and IZHODISCE is not None:
            continue  # GTK 4: napis in ikona nimata otrok
        if vloga == "table" and v is not None and po_stanju and st is not None and st.contains(Atspi.StateType.MANAGES_DESCENDANTS):
            celice = celice_preglednice(Atspi, o, rok, isci)
            if celice is not None:
                izid.extend({**opis_vozlisca(Atspi, c, m.g), "dok": True} for c in celice[:max(0, najvec - len(izid))])
                continue
        if v is not None:
            # besedilo, ki ga ima ta element ze v svojem: napis gumba, kosi odstavka (Chrome), odstavek v alineji
            v_imenu = klik or m.dok and vloga not in VSEBNIKI and not vloga.startswith("document")
            svoje = " ".join(((v["ime"] if v_imenu else "") + " " + v.get("besedilo", "")).split())
            m = m._replace(nad=svoje or m.nad)
        izvor = izvor_pod(m.izvor, vloga, o) if koren is None and (vloga.startswith("document") or vloga == "internal frame") else m.izvor
        if m.izvor is None and izvor is not None:
            zunanji.add(izvor)
            izid[0]["izvor"] = izvor if len(zunanji) == 1 else ""
            izid[0]["pot"] = pot_strani(url_dokumenta(o)) if len(zunanji) == 1 and izvor else ""
        m = m._replace(dok=m.dok or vloga.startswith("document"), dialog=vid(o) if vloga in VLOGE_DIALOGA else m.dialog, obrazec=vid(o) if vloga == "form" else m.obrazec, izvor=izvor)
        otr = [(c, m) for c in otroci(o, bus)]
        if r != ZUNAJ and (m.dok or m.dialog != okno_dialog):
            vrste[DIALOG if m.dialog != okno_dialog else DOKUMENT].extendleft(reversed(otr))  # bralni vrstni red: vrstica tabele ostane skupaj
        else:
            vrste[ZUNAJ if r == ZUNAJ else max(r, RAZRED_OTROK.get(vloga, VIDNO))].extend(otr)
    return izid, "meja" if poln else None


def ukaz_drevo(Atspi, arg):
    """vozlisca: celo okno (na njem racunajo Linina varovala); z isci ali del se seznam: zadetki ali del okna, ki ga zeli videti model."""
    _, okno = dovoljeno_okno(Atspi, arg)
    meja = min(max(int(arg.get("rokMs", 2000)), 1), 10000) / 1000
    najvec = min(max(int(arg.get("najvec", 300)), 1), NAJVEC_VOZLISC)
    isci, del_, od = arg.get("isci"), arg.get("del"), arg.get("od", 0)
    if not all(x is None or isinstance(x, str) and 0 < len(x) <= 200 for x in (isci, del_)) or not isinstance(od, int):
        napaka("argumenti", "isci in del: besedilo do 200 znakov; od: celo stevilo")
    vozl, prek = vidno_drevo(Atspi, okno, time.monotonic() + meja, najvec)
    izid = {"ok": True, "vozlisca": vozl, "prekinjeno": prek}
    if isci or del_:
        rok = time.monotonic() + meja
        koren = najdi_po_id(Atspi, okno, del_, rok) if del_ else None
        seznam, izid["seznamPrekinjen"] = vidno_drevo(Atspi, okno, rok, najvec, isci, koren)
        if koren is not None:
            # element, v katerega model pogleda, je na seznamu prvi za oknom, s toliko besedila, kot ga gre naenkrat
            m = nad_elementom(Atspi, okno, koren)
            v = opis_vozlisca(Atspi, koren, 1, dok=m.dok, najvec=NAJVEC_POGLEDA, od=od)
            seznam.insert(1, {**v, **{k: x for k, x in (("dok", m.dok), ("dialog", m.dialog), ("obrazec", m.obrazec)) if x}})
        izid["seznam"] = seznam
    izhod(izid)


# oznake, s katerimi Lina zamenja skrivnosti v imenih in besedilih (src/lib/lina/zakrivanje-zaslona.server.ts)
ZAKRITO = re.compile(r"\[(?:zakrito|zakrit zasebni kljuc|KLJUC|GESLO|KARTICA|IBAN)\]")


def isto_ime(pravo, ime):
    """Je `ime` ime tega elementa, kot ga vidita model in lastnik: strnjeni presledki, dolgo samo deloma, namesto skrivnosti oznaka?"""
    if pravo == ime:
        return True
    a, b = (" ".join("".join(c for c in unicodedata.normalize("NFKC", x) if unicodedata.category(c) != "Cf").split()) for x in (pravo, ime))
    vzorec = ".+?".join(re.escape(x) for x in ZAKRITO.split(b))
    return re.fullmatch(vzorec, a, re.DOTALL) is not None or len(b) >= 80 and re.search(vzorec, a, re.DOTALL) is not None


def ukaz_najdi(Atspi, arg):
    _, okno = dovoljeno_okno(Atspi, arg)
    ime, vloga = arg.get("ime"), arg.get("vloga")
    if ime is None and vloga is None:
        napaka("argumenti", "manjka ime ali vloga")
    rok = time.monotonic() + min(max(int(arg.get("rokMs", 2000)), 1), 10000) / 1000
    bus = ime_vodila(okno)
    vrsta = [(okno, 0)]
    pregledano = 0
    while vrsta:
        if time.monotonic() > rok:
            napaka("rok", "elementa ni (casovna meja iskanja)")
        o, g = vrsta.pop(0)
        pregledano += 1
        try:
            if (ime is None or isto_ime(o.get_name() or "", ime) or isto_ime(ime_elementa(o), ime)) and (vloga is None or ime_vloge(Atspi, o) == vloga) and o is not okno:
                izhod({"ok": True, "element": opis_vozlisca(Atspi, o, g), "pregledano": pregledano})
        except Exception:  # noqa: BLE001
            continue
        if pregledano > NAJVEC_VOZLISC:
            break
        vrsta.extend((c, g + 1) for c in otroci(o, bus))
    napaka("ni_elementa", "elementa ni v dovoljenem oknu")


def norm_ime(s):
    """Ime za primerjavo (kot normiraj v zanka-zaslona.server.ts): brez naglasov, nevidnih znakov in velikosti crk."""
    r = unicodedata.normalize("NFD", unicodedata.normalize("NFKC", s or ""))
    return " ".join("".join(c for c in r if unicodedata.category(c) not in ("Mn", "Mc", "Me", "Cf", "Cc")).lower().split())


def ukaz_stej(Atspi, arg):
    """Celo okno (brez meje prikaza): kolikokrat je v njem vsak element (isto ime in ista vloga ali klik) in odprta pogovorna okna.
    prekinjeno (rok, meja, neberljivo vozlisce) = stevilo ni zanesljivo."""
    _, okno = dovoljeno_okno(Atspi, arg)
    el = arg.get("elementi")
    if not isinstance(el, list) or not 1 <= len(el) <= 10 or not all(isinstance(e, dict) and isinstance(e.get("ime"), str) and isinstance(e.get("vloga"), str) for e in el):
        napaka("argumenti", "elementi: 1-10 z ime in vloga")
    rok = time.monotonic() + min(max(int(arg.get("rokMs", 2000)), 1), 10000) / 1000
    iskana = [norm_ime(e["ime"]) for e in el]
    stevilo, dialogi, vrsta, pregledano, prek = [0] * len(el), [], deque([okno]), 0, None
    while vrsta:
        if time.monotonic() > rok or pregledano >= NAJVEC_VOZLISC:
            prek = "rok" if pregledano < NAJVEC_VOZLISC else "meja"
            break
        o = vrsta.popleft()
        pregledano += 1
        # GTK 4: ovoj in napis nista klikljiva, napis in ikona nimata otrok (okno ima lahko tisoce takih vozlisc)
        okras = ime_vloge(Atspi, o) if IZHODISCE is not None else ""
        if okras not in ("label", "image", "icon"):
            otr, p = otroci_s_stanjem(o, ime_vodila(okno))
            prek = prek or p
            vrsta.extend(otr)
        if okras in OKRASJE:
            continue
        try:
            ime, vloga = norm_ime(ime_elementa(o)), ime_vloge(Atspi, o)
        except Exception:  # noqa: BLE001
            prek = prek or "napaka"
            continue
        if vloga in VLOGE_DIALOGA:
            lega = None
            with contextlib.suppress(Exception):  # noqa: BLE001 - brez lege velja za odprto
                lega = obseg_elementa(Atspi, o)
            if je_dialog(vloga, lega):
                dialogi.append(vid(o))
        for i, e in enumerate(el):
            if ime == iskana[i] and (vloga == e["vloga"] or ima_klik(Atspi, o)):
                stevilo[i] += 1
    izhod({"ok": True, "stevilo": stevilo, "dialogi": dialogi, "prekinjeno": prek})


def ima_klik(Atspi, o, neznano=True):
    """Ima element dejanje klika? Privzeto velja neberljiv za klikljivega (raje dvoumno kot spregledano)."""
    try:
        return o.get_action_iface() is not None and any(
            ime_dejanja(Atspi.Action.get_action_name(o, i)) in KLIK_DEJANJA for i in range(min(Atspi.Action.get_n_actions(o), 8)))
    except Exception:  # noqa: BLE001
        return neznano


def ukaz_fokus(Atspi, arg):
    """Element `id` dovoljenega okna z zdajsnjim stanjem; fokus = ali ima fokus (zadnja preverba pred tipko)."""
    _, okno = dovoljeno_okno(Atspi, arg)
    if not isinstance(arg.get("id"), str):
        napaka("argumenti", "manjka id elementa")
    v = opis_vozlisca(Atspi, najdi_po_id(Atspi, okno, arg["id"], time.monotonic() + min(max(int(arg.get("rokMs", 2000)), 1), 10000) / 1000), -1)
    izhod({"ok": True, "element": v, "fokus": "fokus" in v["stanje"]})


def ukaz_odlozisce():
    """Besedilo odlozisca zaslona iz okolja; Lina ga klice samo za svoj zaslon, da lastnik pred Ctrl+V vidi, kaj bo prilepljeno. Brez AT-SPI."""
    try:
        import gi
        gi.require_version("Gtk", "3.0")
        gi.require_version("Gdk", "3.0")
        from gi.repository import Gdk, Gtk
    except (ImportError, ValueError):
        napaka("ni_gtk", "Manjka GTK za Python. Namestite ga sami: sudo apt install gir1.2-gtk-3.0 python3-gi (Lina ne namešča paketov).")
    if not Gtk.init_check(None)[0]:
        napaka("napaka", "zaslona ni mogoce odpreti")
    izhod({"ok": True, "besedilo": (Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text() or "")[:NAJVEC_BESEDILA + 1]})


def je_potomec(okno, o, starsi=None):
    """Ali starsi elementa pripeljejo do okna; starsi (mnozica) dobi njihove poti."""
    p = o
    for _ in range(200):
        if p is None:
            return False
        if getattr(p, "path", None) == getattr(okno, "path", None) and ime_vodila(p) == ime_vodila(okno):
            return True
        try:
            p = p.get_parent()
        except Exception:  # noqa: BLE001
            return False
        if starsi is not None and p is not None:
            starsi.add(p.path)
    return False


def ukaz_na_tocki(Atspi, arg):
    """Element na zaslonski tocki (brez kazalca): najgloblji potomec dovoljenega okna."""
    _, okno = dovoljeno_okno(Atspi, arg)
    x, y = arg.get("x"), arg.get("y")
    if not isinstance(x, int) or not isinstance(y, int):
        napaka("argumenti", "x in y morata biti celi stevili")
    o = okno
    for _ in range(100):
        try:
            c = o.get_accessible_at_point(x, y, Atspi.CoordType.SCREEN) if IZHODISCE is None else o.get_accessible_at_point(x - IZHODISCE[0], y - IZHODISCE[1], Atspi.CoordType.WINDOW)
        except Exception:  # noqa: BLE001
            c = None
        if c is None or vid(c) == vid(o) or ime_vodila(c) != ime_vodila(okno):
            break
        o = c
    if o is okno or not je_potomec(okno, o):
        napaka("ni_elementa", "na tocki ni elementa dovoljenega okna")
    # GTK 4: napis in ikona gumba sta svoja elementa brez klika; na tocki je gumb
    stars = o.get_parent() if ime_vloge(Atspi, o) in OKRASJE and not ima_klik(Atspi, o) else None
    if stars is not None and ima_klik(Atspi, stars, neznano=False):
        o = stars
    izhod({"ok": True, "element": opis_vozlisca(Atspi, o, -1)})


def oddaj(klic_programu):
    """Klic, ki v programu nekaj spremeni: ko je oddan, napaka ali rok ne pomeni, da se dejanje ni zgodilo (koda negotov)."""
    try:
        return klic_programu()
    except Exception as e:  # noqa: BLE001
        napaka("negotov", f"program po oddanem dejanju ni odgovoril ({type(e).__name__})")


def ukaz_dejanje(Atspi, arg):
    _, okno = dovoljeno_okno(Atspi, arg)
    eid, vloga, ime, vrsta = arg.get("id"), arg.get("vloga"), arg.get("ime"), arg.get("vrsta")
    if not isinstance(eid, str) or not isinstance(vloga, str) or not isinstance(ime, str):
        napaka("argumenti", "manjka id, vloga ali ime elementa")
    rok = time.monotonic() + min(max(int(arg.get("rokMs", 2000)), 1), 10000) / 1000
    o = najdi_po_id(Atspi, okno, eid, rok)
    # lastnik je potrdil vlogo in ime (predmet strani brez imena: njegovo besedilo): drug element pod istim id (ali preimenovan) se ne sprozi
    pravo = ime_elementa(o)
    if not pravo.strip() and ime.strip():
        with contextlib.suppress(Exception):  # noqa: BLE001 - brez besedila ime ne ustreza
            pravo = lastno_besedilo(Atspi, o, "")
    if ime_vloge(Atspi, o) != vloga or not isto_ime(pravo, ime):
        napaka("drug_element", "element ni vec tisti, ki ga je lastnik potrdil (vloga ali ime se razlikuje)")
    # N1: element je tam, kjer ga je lastnik videl na posnetku okna (brez obsega v argumentih se ne primerja). Vnos v neprazno polje: namesto lege
    # odloca vsebina, ki jo je lastnik prebral v vprasanju, pri celici preglednice pa njen naslov (LibreOffice lege vsega okna popravi za visino
    # menija sele ob prvem premiku kazalca nad oknom)
    vsebina = arg.get("vsebina") if vrsta == "vnesi" else None
    # dve potrditvi: lastnik je potrdil stran (izvor); element mora biti se vedno na njej
    if arg.get("izvor") is not None:
        if not isinstance(arg["izvor"], str):
            napaka("argumenti", "izvor strani ni niz")
        if izvor_elementa(Atspi, okno, o) != arg["izvor"]:
            napaka("drug_element", "stran ni vec tista, ki jo je lastnik potrdil (izvor se razlikuje)")
    if je_geslo(Atspi, o, strogo=(vrsta == "vnesi")):
        napaka("geslo", "polje z geslom: Lina gesel ne vnasa in ne bere")
    celica = vrsta == "vnesi" and vloga == "table cell" and o.get_editable_text_iface() is None and o._vmesnik(V_VREDNOST) is not None
    if isinstance(vsebina, str):
        try:
            ista = odtis(*bralec(Atspi, o)) == vsebina
        except Exception:  # noqa: BLE001
            ista = False
        if not ista:
            napaka("drug_element", "vsebina polja se je od potrditve spremenila, vnosa ni bilo")
    if not (isinstance(vsebina, str) and arg.get("znakov")) and arg.get("obseg") is not None and not (celica and mesto_celice(pravo)):
        try:
            kje = obseg_elementa(Atspi, o)
        except Exception:  # noqa: BLE001
            kje = None
        if kje != arg["obseg"]:
            napaka("drug_element", "element ni vec na mestu, ki ga je lastnik potrdil")
    try:
        siv = not omogocen(Atspi, o.get_state_set())
    except Exception:  # noqa: BLE001
        siv = False  # neberljivo stanje ni onemogocen element (enako kot v opis_vozlisca)
    if siv:
        napaka("onemogocen", "element je onemogocen (siv), dejanja ni bilo")
    if vrsta == "klik":
        if o.get_action_iface() is None or Atspi.Action.get_n_actions(o) < 1:
            napaka("brez_dejanja", "element nima dejanja (klik)")
        imena = [Atspi.Action.get_action_name(o, i) for i in range(Atspi.Action.get_n_actions(o))]
        # po prednosti KLIK_DEJANJA, ne po vrstnem redu programa
        mala = [ime_dejanja(n) for n in imena]
        idx = next((mala.index(d) for d in KLIK_DEJANJA if d in mala), None)
        # brez znanega dejanja klika se ne izvede dejanje 0 (lahko je »delete« ali »close«)
        if idx is None:
            napaka("brez_dejanja", "element nima dejanja klika (ima: " + ", ".join(imena[:5])[:120] + ")")
        # tik pred dejanjem znova: med prvim branjem izvora in klikom se stran lahko zamenja
        if arg.get("izvor") is not None and izvor_elementa(Atspi, okno, o) != arg["izvor"]:
            napaka("drug_element", "stran ni vec tista, ki jo je lastnik potrdil (izvor se razlikuje)")
        ok = oddaj(lambda: Atspi.Action.do_action(o, idx))
        if arg.get("izvor") is not None and not oddaj(lambda: izvor_po_dejanju(Atspi, okno, o, arg["izvor"])):
            napaka("negotov", "klik je morda zadel drug naslov: izvor strani se je po dejanju spremenil")
        izhod({"ok": bool(ok), "dejanje": imena[idx], "element": opis_vozlisca(Atspi, o, -1)})
    if vrsta == "vnesi":
        besedilo = arg.get("besedilo")
        if not isinstance(besedilo, str) or len(besedilo) > NAJVEC_BESEDILA:
            napaka("argumenti", "besedilo do 2000 znakov")
        if not o.get_state_set().contains(Atspi.StateType.EDITABLE):
            napaka("ni_polja", "element ni urejljivo polje")
        if celica and stevilo(besedilo) is None:
            napaka("ni_vnosa", "v celico preglednice gre prek dostopnosti samo stevilo; besedilo ali formulo vpise lastnik")
        if o.get_editable_text_iface() is None and not celica:
            napaka("ni_vnosa", "program (npr. Chrome) vnosa besedila prek dostopnosti ne podpira; polje izpolni lastnik ali pa stran odpri v Firefoxu")
        if ime_gesla(o):
            napaka("geslo", "polje je oznaceno kot geslo ali koda: Lina gesel ne vnasa")
        # neprazno polje se nikoli ne prepise tiho: lastnik v potrditvi vidi, ali se besedilo dopise, popravi ali zamenja (nacin)
        nacin = arg.get("nacin") or ("zamenjaj" if arg.get("zamenjaj") is True else "prazno")
        if nacin not in ("prazno", "dopisi", "popravi", "zamenjaj"):
            napaka("argumenti", "nacin: prazno, dopisi, popravi ali zamenjaj")
        try:
            prej = Atspi.Text.get_character_count(o) if o.get_text_iface() is not None else 0
            staro = Atspi.Text.get_text(o, 0, prej) if nacin in ("dopisi", "popravi") else ""
        except Exception:  # noqa: BLE001
            napaka("drug_element", "vsebine polja ni mogoce prebrati, zato vnosa ni bilo")
        if isinstance(arg.get("znakov"), int) and arg["znakov"] != prej:
            napaka("drug_element", f"vsebina polja se je od potrditve spremenila ({arg['znakov']} -> {prej} znakov), vnosa ni bilo")
        if prej > 0 and nacin == "prazno":
            napaka("ni_prazno", f"polje ni prazno ({prej} znakov); zamenjava vsebine potrebuje zamenjaj: true")
        if celica:
            if nacin not in ("prazno", "zamenjaj"):
                napaka("ni_vnosa", "celico preglednice je mogoce samo izpolniti ali zamenjati")
            x = stevilo(besedilo)
            if arg.get("izvor") is not None and izvor_elementa(Atspi, okno, o) != arg["izvor"]:
                napaka("drug_element", "stran ni vec tista, ki jo je lastnik potrdil (izvor se razlikuje)")
            oddaj(lambda: Atspi.Value.set_current_value(o, x))
            po = oddaj(lambda: Atspi.Text.get_text(o, 0, Atspi.Text.get_character_count(o)))
            if arg.get("izvor") is not None and not oddaj(lambda: izvor_po_dejanju(Atspi, okno, o, arg["izvor"])):
                napaka("negotov", "vnos je morda zadel drug naslov: izvor strani se je po dejanju spremenil")
            izhod({"ok": True, "enako": stevilo(po) == x, "element": {"id": vid(o), "vloga": vloga, "ime": pravo}})
        if nacin == "popravi":
            iskano = arg.get("staro")
            if not isinstance(iskano, str) or not iskano or staro.count(iskano) != 1:
                napaka("ni_enolicno", "besedila za popravek v polju ni ali se ponovi; navedi daljsi odsek")
            i = staro.index(iskano)
            pricakovano = staro[:i] + besedilo + staro[i + len(iskano):]
            # najprej novo, nato brisanje starega: prekinitev vmes lastnikovega besedila ne izgubi, novo pa prevzame obliko starega
            j = i + len(iskano)
            if Atspi.Text.get_text(o, i, j) != iskano:
                napaka("ni_enolicno", "program mesta v besedilu steje drugace (posebni znaki); popravka ni bilo")
            if arg.get("izvor") is not None and izvor_elementa(Atspi, okno, o) != arg["izvor"]:
                napaka("drug_element", "stran ni vec tista, ki jo je lastnik potrdil (izvor se razlikuje)")
            ok = oddaj(lambda: (not besedilo or Atspi.EditableText.insert_text(o, j, besedilo)) and Atspi.EditableText.delete_text(o, i, j))
        elif nacin == "dopisi":
            pricakovano = staro + besedilo
            if arg.get("izvor") is not None and izvor_elementa(Atspi, okno, o) != arg["izvor"]:
                napaka("drug_element", "stran ni vec tista, ki jo je lastnik potrdil (izvor se razlikuje)")
            ok = oddaj(lambda: Atspi.EditableText.insert_text(o, prej, besedilo))
        else:
            pricakovano = besedilo
            if arg.get("izvor") is not None and izvor_elementa(Atspi, okno, o) != arg["izvor"]:
                napaka("drug_element", "stran ni vec tista, ki jo je lastnik potrdil (izvor se razlikuje)")
            ok = oddaj(lambda: Atspi.EditableText.set_text_contents(o, besedilo))
        zdaj = oddaj(lambda: Atspi.Text.get_text(o, 0, Atspi.Text.get_character_count(o)) if o.get_text_iface() is not None else None)
        if arg.get("izvor") is not None and not oddaj(lambda: izvor_po_dejanju(Atspi, okno, o, arg["izvor"])):
            napaka("negotov", "vnos je morda zadel drug naslov: izvor strani se je po dejanju spremenil")
        izhod({"ok": bool(ok), "enako": zdaj == pricakovano, "element": {"id": vid(o), "vloga": ime_vloge(Atspi, o), "ime": pravo}})
    napaka("argumenti", "vrsta mora biti klik ali vnesi")


# shortcut: seznam znanih brskalnikov in Electron aplikacij; nova taka aplikacija brez vozlisca vsebine uide - dodaj jo sem
BRSKALNIK = re.compile(r"firefox|librewolf|waterfox|chrom|brave|vivaldi|opera|edge|epiphany|midori|falkon|qutebrowser|safeer.?browser|"
                       r"electron|(?<![a-z])code(?![a-z])|vscodium|cursor|discord|slack|signal|obsidian|teams", re.IGNORECASE)
VLOGE_VSEBINE = ("document web", "document frame", "document", "html container")


def vloga_imena(o):
    try:
        return o.get_role_name() or ""
    except Exception:  # noqa: BLE001
        return ""


def je_vnosno(Atspi, o):
    """Polje za vnos (urejljivo ali vloga vnosa); napis, meni ali zavihek z besedo »geslo« ni polje."""
    try:
        if o.get_state_set().contains(Atspi.StateType.EDITABLE):
            return True
    except Exception:  # noqa: BLE001
        pass
    try:
        return (o.get_role_name() or "") in VNOSNE_VLOGE
    except Exception:  # noqa: BLE001
        return False


def ima_geslo(Atspi, vozlisca, rok=None):
    """True = polje gesla (vloga, atribut) ali vnosno polje, ki ga ime oznacuje kot geslo/kodo; None = casovna meja (neznano)."""
    for o in vozlisca:
        if rok is not None and time.monotonic() > rok:
            return None
        # strogo: neberljivi atributi = geslo (slike ni)
        if je_geslo(Atspi, o, strogo=True) or (je_vnosno(Atspi, o) and ime_gesla(o)):
            return True
    return False


def ukaz_varnost(Atspi, arg):
    """Pred sliko za model: okna (pid, naslov) - zasebno ime ali polje gesla kjerkoli v drevesu. Ne bere besedila gesel.

    Okno, ki ga ni v drevesu, je napaka (Lina takrat slike ne poslje). Ob geslu vrne vozlisca (brez besedila gesel) za opis brez slike.
    """
    okna, vzorec = arg.get("okna"), arg.get("zasebno")
    if not isinstance(okna, list) or not 1 <= len(okna) <= 50 or not isinstance(vzorec, str) or not vzorec:
        napaka("argumenti", "okna: 1-50, zasebno: vzorec")
    rok = time.monotonic() + min(max(int(arg.get("rokMs", 3000)), 1), 10000) / 1000
    najvec = min(max(int(arg.get("najvec", NAJVEC_VOZLISC)), 1), NAJVEC_VOZLISC)
    izid = {"ok": True, "geslo": False, "zasebno": False, "prekinjeno": None, "vozlisca": []}
    for w in okna:
        if not isinstance(w, dict) or not isinstance(w.get("pid"), int) or not isinstance(w.get("naslov"), str) \
                or not isinstance(w.get("razred", ""), str):
            napaka("argumenti", "okno: pid, naslov in razred (niz)")
    # okno Safeer OS kjerkoli na seznamu: slike ni in nobena aplikacija se ne odpre (odlociSliko: ok ni true = neznano)
    if any(je_safeer_os(w["pid"]) for w in okna):
        napaka("nedostopno_varno", SAFEER_OS_NAPAKA)
    for w in okna:
        apps = najdi_aplikacijo(Atspi, w["pid"])
        # okno z istim naslovom; ce ga ni (naslov X11 in AT-SPI se razlikujeta), vsa okna aplikacije (vec pregleda, ne manj)
        vsa = [(a, o) for a in apps for o in okna_aplikacije(Atspi, a)]
        kand = [(a, o) for a, o in vsa if (o.get_name() or "") == w["naslov"]] or vsa
        if not kand:
            napaka("brez_drevesa", "okno ni v drevesu dostopnosti")
        for a, o in kand:
            if re.search(vzorec, f"{a.get_name() or ''}\t{o.get_name() or ''}", re.IGNORECASE):
                izid.update(zasebno=True, vozlisca=[])
                izhod(izid)
            vozl, prek = obhod(Atspi, o, rok, najvec, strogo=True)
            g = ima_geslo(Atspi, [v for v, _ in vozl], rok)
            # brskalnik ali Electron brez vozlisca vsebine strani: drevo spletne vsebine ni dosegljivo (polja gesla ne vidimo)
            brskalnik = BRSKALNIK.search(f"{a.get_name() or ''}\t{w.get('razred') or ''}")
            brez_vsebine = brskalnik and not any(vloga_imena(v) in VLOGE_VSEBINE for v, _ in vozl)
            izid["prekinjeno"] = izid["prekinjeno"] or prek or ("rok" if g is None else None) or ("brez_vsebine" if brez_vsebine else None)
            if g:
                izid["geslo"] = True
                # opis samo ob geslu (Lina ga poslje namesto slike); najvec 120 vozlisc
                izid["vozlisca"].extend(opis_vozlisca(Atspi, v, gl) for v, gl in vozl[:max(0, 120 - len(izid["vozlisca"]))])
    izhod(izid)


def veljaven_okvir(o):
    """Okvir kontrolnika (zaslonske tocke): cela stevila, sirina in visina vsaj 1, vse do 30000."""
    return isinstance(o, dict) and set(o) == {"x", "y", "w", "h"} and all(
        type(o[k]) is int and 0 <= o[k] <= 30000 for k in o) and o["w"] >= 1 and o["h"] >= 1


def trakovi_okvirja(o, d):
    """Stirje trakovi debeline d TIK ZUNAJ kontrolnika (x, y, w, h): kontrolnik ostane nepokrit, ob robu zaslona brez negativnih tock."""
    x0, y0 = max(o["x"] - d, 0), max(o["y"] - d, 0)
    x1, y1 = o["x"] + o["w"] + d, o["y"] + o["h"] + d
    trakovi = [
        (x0, y0, x1 - x0, o["y"] - y0),            # zgoraj
        (x0, o["y"] + o["h"], x1 - x0, d),         # spodaj
        (x0, o["y"], o["x"] - x0, o["h"]),         # levo
        (o["x"] + o["w"], o["y"], d, o["h"]),      # desno
    ]
    return [t for t in trakovi if t[2] >= 1 and t[3] >= 1]


def v_okvirju(x, y, o):
    return o["x"] <= x < o["x"] + o["w"] and o["y"] <= y < o["y"] + o["h"]


def tipka_esc_pritisnjena():
    """Branje stanja tipkovnice (XQueryKeymap) brez zajema tipkovnice in brez poslusalcev; None = ni mogoce (oznaka izgine po casu)."""
    try:
        import ctypes
        x = ctypes.CDLL("libX11.so.6")
        x.XOpenDisplay.restype = ctypes.c_void_p
        x.XOpenDisplay.argtypes = [ctypes.c_char_p]
        x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
        x.XQueryKeymap.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        d = x.XOpenDisplay(None)
        if not d:
            return None
        koda = x.XKeysymToKeycode(d, 0xFF1B)
        buf = ctypes.create_string_buffer(32)

        def pritisnjena():
            x.XQueryKeymap(d, buf)
            return bool(buf.raw[koda // 8] & (1 << (koda % 8)))
        return pritisnjena if koda else None
    except Exception:  # noqa: BLE001 - brez libX11 velja samo cas
        return None


def ukaz_oznake(arg):
    """Oznake na zaslonu (OpenSky »show numbers«, »label«): majhna okna override-redirect za `sekund` s.

    Razred okna »Lina« (prepovedanoOkno: klik ali drsenje nad oznako Lina zavrne), brez fokusa, vhod gre skozi (prazna oblika vhoda).
    Proces se odcepi: Lina dobi PID takoj in ga lahko ustavi (»skrij številke«). Brez AT-SPI.
    """
    oznake, sekund = arg.get("oznake"), arg.get("sekund")
    if not isinstance(oznake, list) or not 1 <= len(oznake) <= 200 or not isinstance(sekund, int) or not 1 <= sekund <= 60:
        napaka("argumenti", "oznake: 1-200, sekund: 1-60")
    for o in oznake:
        if not isinstance(o, dict) or not all(isinstance(o.get(k), int) and 0 <= o[k] <= 30000 for k in ("x", "y")) \
                or not isinstance(o.get("besedilo"), str) or not 1 <= len(o["besedilo"]) <= 120:
            napaka("argumenti", "oznaka: x, y in besedilo do 120 znakov")
    okvir = arg.get("okvir")
    if okvir is not None and not veljaven_okvir(okvir):
        napaka("argumenti", "okvir: x, y, w, h (cela stevila, w in h vsaj 1)")
    if okvir is not None:
        # brez cairo okna ni mogoce narediti prepustnih za klike: oznaka ob kontrolniku bi prestregla lastnikov klik
        try:
            import cairo  # noqa: F401
        except ImportError:
            napaka("ni_cairo", "Manjka cairo za Python (okvir bi prestregel klike). Namestite ga sami: sudo apt install python3-gi-cairo (Lina ne namešča paketov).")
    try:
        import gi
        gi.require_version("Gtk", "3.0")
        gi.require_version("Gdk", "3.0")
    except (ImportError, ValueError):
        napaka("ni_gtk", "Manjka GTK za Python. Namestite ga sami: sudo apt install gir1.2-gtk-3.0 python3-gi (Lina ne namešča paketov).")
    beri, pisi = os.pipe()
    pid = os.fork()
    if pid:
        # ok sele, ko otrok javi, da so oznake na zaslonu (sicer bi napaka GTK ostala skrita)
        os.close(pisi)
        import select
        prikazano = select.select([beri], [], [], 10)[0] and os.read(beri, 1) == b"1"
        if not prikazano:
            # otrok, ki se ni javil pravocasno, ne sme ostati kot sirota (oznake bi se pokazale pozneje brez PID pri Lini)
            import signal
            with contextlib.suppress(OSError):
                os.kill(pid, signal.SIGKILL)
                os.waitpid(pid, 0)
            napaka("ni_prikaza", "oznak ni bilo mogoce prikazati (GTK ali zaslon)")
        izhod({"ok": True, "pid": pid})
    # otrok: brez cevi starsa (Lina ne caka nanj), lastna seja
    os.close(beri)
    os.setsid()
    nic = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(nic, fd)
    try:
        from gi.repository import Gdk, GLib, Gtk
        if not Gtk.init_check()[0]:
            os._exit(0)
        css = Gtk.CssProvider()
        css.load_from_data(b"window{background:#ffd400;border:1px solid #000;} label{color:#000;font:bold 14px sans-serif;padding:0 4px;}")
        Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        try:
            import cairo
        except ImportError:
            cairo = None
        # okvir »pokaži«: barve iz src/styles.css (--color-signal #c4272f, --color-sheet #fffaf3, --color-ink #1c1612);
        # 3 px signal z 2 px kontrastnim robom, brez polnila kontrolnika, brez animacije (zmanjsano gibanje velja vedno)
        css.load_from_data(b"window{background:#ffd400;border:1px solid #000;} label{color:#000;font:bold 14px sans-serif;padding:0 4px;}"
                           b"window.okvir{background:#c4272f;border:2px solid #fffaf3;}"
                           b"window.klikni{background:#1c1612;border:2px solid #c4272f;} window.klikni label{color:#fffaf3;}")

        def okno(x, y, razred, besedilo=None, w=None, h=None):
            o = Gtk.Window(type=Gtk.WindowType.POPUP)
            o.set_wmclass("lina-oznake", "Lina")
            o.set_title("Lina oznake")
            o.set_accept_focus(False)
            if razred:
                o.get_style_context().add_class(razred)
            if besedilo is not None:
                o.add(Gtk.Label(label=besedilo))
            if w is not None:
                o.set_default_size(w, h)
                o.set_size_request(w, h)
            o.move(x, y)
            o.show_all()
            # prepustno za klike in brez fokusa: vhod gre skozi v okno pod oznako
            if cairo is not None:
                o.get_window().input_shape_combine_region(cairo.Region(), 0, 0)

        if okvir is not None:
            for x, y, w, h in trakovi_okvirja(okvir, 7):
                okno(x, y, "okvir", w=w, h=h)
        for o in oznake:
            okno(o["x"], o["y"], "klikni" if okvir is not None else None, o["besedilo"])
        os.write(pisi, b"1")
        os.close(pisi)
        GLib.timeout_add(sekund * 1000, Gtk.main_quit)
        # Esc (kjerkoli) ali klik v kontrolnik skrije oznake: samo branje stanja na 50 ms, brez zajema in brez poslusalcev
        esc = tipka_esc_pritisnjena()
        kazalec = Gdk.Display.get_default().get_default_seat().get_pointer()

        def preveri():
            if esc is not None and esc():
                Gtk.main_quit()
                return False
            if okvir is not None:
                _, x, y, maska = Gdk.get_default_root_window().get_device_position(kazalec)
                if maska & Gdk.ModifierType.BUTTON1_MASK and v_okvirju(x, y, okvir):
                    Gtk.main_quit()
                    return False
            return True
        GLib.timeout_add(50, preveri)
        Gtk.main()
    finally:
        os._exit(0)


UKAZI = {"okno": ukaz_okno, "drevo": ukaz_drevo, "najdi": ukaz_najdi, "na_tocki": ukaz_na_tocki, "dejanje": ukaz_dejanje, "varnost": ukaz_varnost,
         "stej": ukaz_stej, "fokus": ukaz_fokus}


def main():
    if len(sys.argv) != 3 or (sys.argv[1] not in UKAZI and sys.argv[1] not in ("oznake", "odlozisce", "pidi")):
        napaka("argumenti", "uporaba: lina-atspi.py <okno|drevo|najdi|na_tocki|dejanje|varnost|stej|fokus|odlozisce|pidi|oznake> <json>")
    try:
        arg = json.loads(sys.argv[2])
    except ValueError:
        napaka("argumenti", "neveljaven JSON")
    if not isinstance(arg, dict):
        napaka("argumenti", "argument mora biti objekt")
    if os.environ.get("WAYLAND_DISPLAY") or os.environ.get("XDG_SESSION_TYPE") == "wayland":
        napaka("wayland", "na Waylandu upravljanje oken ni preizkuseno")
    if sys.argv[1] == "oznake":
        ukaz_oznake(arg)
    if sys.argv[1] == "odlozisce":
        ukaz_odlozisce()
    if sys.argv[1] == "pidi":
        ukaz_pidi(arg)
    Atspi = nalozi_atspi()
    try:
        UKAZI[sys.argv[1]](Atspi, arg)
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001
        if os.environ.get("LINA_ATSPI_SLED") == "1":
            import traceback
            traceback.print_exc()
        napaka("napaka", f"AT-SPI: {type(e).__name__}")


if __name__ == "__main__":
    main()
