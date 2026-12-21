#!/usr/bin/env python3
"""Naloga 68: upravljanje oken racunalnika prek dostopnosti AT-SPI (POROCILO-64, priporocilo C).

Klice ga samo Lina (src/lib/lina/upravljanje-zaslona.server.ts): en ukaz, en JSON argument, en JSON odgovor na stdout.
Ukazi: okno (vezava okna v ospredju na AT-SPI), drevo, najdi, na_tocki, dejanje (klik ali vnos besedila), varnost (polje gesla
ali zasebno okno pred sliko za model), oznake (stevilke, oznaka, okvir »pokaži«).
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
import json
import os
import re
import sys
import time
import types
import warnings

warnings.filterwarnings("ignore", category=DeprecationWarning)

NAJVEC_VOZLISC = 5000
NAJVEC_BESEDILA = 2000
POT_PREDPONA = "/org/a11y/atspi/accessible/"
# odmik okna AT-SPI od okna X11 (okvir upravljalnika oken, sence)
TOLERANCA_OBSEGA = 48
KLIK_DEJANJA = ("click", "press", "activate", "toggle", "jump")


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
ROK_KLICA_MS = 1000
# Safeer OS po ukazni vrstici ali programu: /usr/lib/safeer-os/..., safeer_os.py, /usr/lib/safeer-webkit/...; tudi Safeer Browser (isti GTK4 + WebKitGTK)
# shortcut: vzorec gleda celo ukazno vrstico, zato zavrne tudi tujo aplikacijo z »safeer-os« v argumentu (npr. pot datoteke);
# to je zaprta stran (slike ni). Ko GTK/WebKit dobi popravek, odstrani zaporo v celoti.
SAFEER_OS = re.compile(r"safeer[-_]?(os|browser|brskalnik)|safeer-webkit", re.IGNORECASE)
SAFEER_OS_NAPAKA = "Oken Safeer OS Lina začasno ne bere (napaka v GTK/WebKit bi ob branju sesula Safeer OS)"
# imena na vodilu, ki jih sme pomocnik klicati (aplikacije s ciljnim PID); polni jo samo najdi_aplikacijo
DOVOLJENA = set()
_POVEZAVA = None


def je_safeer_os(pid):
    """Proces Safeer OS (lupina, Player, njihov WebKit)? Odloci /proc PRED vsakim klicem AT-SPI; neberljiv proces = da (ne odpiramo)."""
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            ukaz = f.read().replace(b"\0", b" ").decode("utf-8", "replace")
        return bool(SAFEER_OS.search(ukaz + " " + os.readlink(f"/proc/{pid}/exe")))
    except OSError:
        return True


def poslji(cilj, pot, vmesnik, metoda, podpis, arg):
    """Edino mesto, ki res poslje sporocilo na vodilo dostopnosti (Gio, brez libatspi)."""
    global _POVEZAVA
    import gi
    gi.require_version("Gio", "2.0")
    from gi.repository import Gio, GLib
    if _POVEZAVA is None:
        _POVEZAVA = Gio.DBusConnection.new_for_address_sync(
            naslov_vodila(), Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
    return _POVEZAVA.call_sync(cilj, pot, vmesnik, metoda, GLib.Variant(podpis, arg) if podpis else None, None,
                               Gio.DBusCallFlags.NO_AUTO_START, ROK_KLICA_MS, None).unpack()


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
        # shortcut: GetChildren prebere vse otroke v enem sporocilu (tudi nad NAJVEC_OTROK); ob tezavah s seznami z vec 10000
        # vrsticami preidi na ChildCount + GetChildAtIndex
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

    def get_process_id(self):
        return klic(V_DBUS, "/org/freedesktop/DBus", V_DBUS, "GetConnectionUnixProcessID", "(s)", self.app.bus_name)[0]

    def get_extents(self, koordinate):
        x, y, w, h = self._k("GetExtents", "(u)", koordinate, vmesnik=V_SESTAVINA)[0]
        return types.SimpleNamespace(x=x, y=y, width=w, height=h)

    def get_accessible_at_point(self, x, y, koordinate):
        return self._ref(self._k("GetAccessibleAtPoint", "(iiu)", x, y, koordinate, vmesnik=V_SESTAVINA)[0])

    def _vmesnik(self, ime):
        return self if ime in self._k("GetInterfaces")[0] else None

    def get_action_iface(self):
        return self._vmesnik(V_DEJANJE)

    def get_text_iface(self):
        return self._vmesnik(V_BESEDILO)

    def get_editable_text_iface(self):
        return self._vmesnik(V_UREJANJE)


class Dbus:
    """Oblika modula Atspi (samo to, kar ukazi rabijo) nad surovim D-Bus; stevilke iz atspi-constants.h (libatspi 2.52)."""
    Role = types.SimpleNamespace(PASSWORD_TEXT=40)
    StateType = types.SimpleNamespace(ACTIVE=1, EDITABLE=7, ENABLED=8, FOCUSED=12, SENSITIVE=24)
    CoordType = types.SimpleNamespace(SCREEN=0)
    Action = types.SimpleNamespace(
        get_n_actions=lambda o: o._lastnost("NActions", V_DEJANJE),
        get_action_name=lambda o, i: o._k("GetName", "(i)", i, vmesnik=V_DEJANJE)[0],
        do_action=lambda o, i: o._k("DoAction", "(i)", i, vmesnik=V_DEJANJE)[0])
    Text = types.SimpleNamespace(
        get_character_count=lambda o: o._lastnost("CharacterCount", V_BESEDILO),
        get_text=lambda o, od, do: o._k("GetText", "(ii)", od, do, vmesnik=V_BESEDILO)[0])
    EditableText = types.SimpleNamespace(
        set_text_contents=lambda o, besedilo: o._k("SetTextContents", "(s)", besedilo, vmesnik=V_UREJANJE)[0])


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


IME_GESLA = re.compile(r"gesl|password|passwort|passwd|\bpwd\b|passphrase|mot de passe|contrase|\bpin\b|lozink|kod[ae]? za|security code|"
                       r"cvv|cvc|secret|skrivn|token|zeton|žeton|\botp\b|[sš]ifr|api[ _-]?key|kljuc api|ključ api", re.IGNORECASE)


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
    p = getattr(o, "path", "") or ""
    return p[len(POT_PREDPONA):] if p.startswith(POT_PREDPONA) else p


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
    okna = []
    try:
        n = min(a.get_child_count(), 200)
    except Exception:  # noqa: BLE001
        napaka("napaka", "oken aplikacije ni mogoce prebrati")
    for i in range(n):
        try:
            c = a.get_child_at_index(i)
        except Exception:  # noqa: BLE001
            napaka("napaka", "oken aplikacije ni mogoce prebrati")
        if c is not None:
            okna.append(c)
    return okna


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
    """(aplikacija, okno) za vezavo iz argumentov ali napaka (zastarelo, tuje, zasebno)."""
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


def opis_vozlisca(Atspi, o, g):
    v = {"id": vid(o), "vloga": ime_vloge(Atspi, o), "globina": g}
    try:
        v["ime"] = (o.get_name() or "")[:200]
    except Exception:  # noqa: BLE001
        v["ime"] = ""
    try:
        st = o.get_state_set()
        v["stanje"] = [ime for ime, s in (("fokus", Atspi.StateType.FOCUSED), ("urejljivo", Atspi.StateType.EDITABLE)) if st.contains(s)]
        if not omogocen(Atspi, st):
            v["stanje"].append("onemogoceno")
    except Exception:  # noqa: BLE001
        v["stanje"] = []
    with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
        e = o.get_extents(Atspi.CoordType.SCREEN)
        v["obseg"] = [e.x, e.y, e.width, e.height]
    with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
        if o.get_action_iface() is not None:
            v["dejanja"] = [ime_dejanja(Atspi.Action.get_action_name(o, i)) for i in range(min(Atspi.Action.get_n_actions(o), 8))]
    # besedilo polj samo, ce ni geslo (vloga, atribut, ime polja) - pri geslu se get_text nikoli ne poklice
    if not je_geslo(Atspi, o, strogo=True) and not ime_gesla(o):
        with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
            if o.get_text_iface() is not None and v["vloga"] in ("text", "entry", "terminal", "paragraph", "editbar", "combo box", "spin button"):
                v["besedilo"] = Atspi.Text.get_text(o, 0, min(Atspi.Text.get_character_count(o), 200))
    return v


def najdi_po_id(Atspi, okno, eid, rok):
    vozl, prek = obhod(Atspi, okno, rok, NAJVEC_VOZLISC)
    for o, _ in vozl:
        if vid(o) == eid and ime_vodila(o) == ime_vodila(okno):
            return o
    if prek == "rok":
        napaka("rok", "elementa ni (casovna meja iskanja)")
    napaka("zastarelo", "element ne obstaja vec v dovoljenem oknu")


def ukaz_okno(Atspi, arg):
    """Okno v ospredju (pid in naslov iz X11) v AT-SPI: natanko eno okno aplikacije s tem imenom."""
    pid, naslov, obseg = arg.get("pid"), arg.get("naslov"), arg.get("obseg")
    if not isinstance(pid, int) or not isinstance(naslov, str):
        napaka("argumenti", "manjka pid ali naslov")
    if not (isinstance(obseg, list) and len(obseg) == 4 and all(isinstance(v, int) for v in obseg)):
        napaka("argumenti", "manjka obseg okna X11")
    apps = najdi_aplikacijo(Atspi, pid)
    if not apps:
        napaka("brez_drevesa", "aplikacija ni v drevesu dostopnosti")
    kand = []
    for a in apps:
        okna = okna_aplikacije(Atspi, a)
        for o in okna:
            try:
                if o.get_name() == naslov:
                    kand.append((a, o))
            except Exception:  # noqa: BLE001
                continue
    if not kand:
        if all(not okna_aplikacije(Atspi, a) for a in apps):
            napaka("brez_drevesa", "aplikacija nima drevesa dostopnosti")
        napaka("ni_okna", "okna s tem naslovom ni v drevesu dostopnosti")
    # _NET_WM_PID in naslov nastavi aplikacija sama: okno X11 in okno AT-SPI morata lezati na istem mestu z isto velikostjo
    # (lastnik okno potrdi, ko je v ospredju lahko okno Line, zato ospredje ni pogoj)
    def ujema(o):
        try:
            e = o.get_extents(Atspi.CoordType.SCREEN)
        except Exception:  # noqa: BLE001
            return False
        return all(abs(a - b) <= TOLERANCA_OBSEGA for a, b in zip((e.x, e.y, e.width, e.height), obseg))
    na_mestu = [(a, o) for a, o in kand if ujema(o)]
    if not na_mestu:
        napaka("ni_okna", "okno s tem naslovom ni na mestu potrjenega okna")
    # dve okni z istim naslovom na skoraj istem mestu: ne ugibaj (ospredje bi izbralo okno, ki ga lastnik ni potrdil)
    if len(na_mestu) > 1:
        napaka("dvoumno", "vec oken z enakim naslovom na istem mestu")
    a, o = na_mestu[0]
    # je okno X11 v ospredju, mora biti tudi okno AT-SPI aktivno (_NET_WM_PID in naslov lahko podtakne druga aplikacija)
    try:
        aktivno = o.get_state_set().contains(Atspi.StateType.ACTIVE)
    except Exception:  # noqa: BLE001
        aktivno = False
    if arg.get("aktivno") is True and not aktivno:
        napaka("ni_okna", "okno v ospredju ni aktivno okno te aplikacije v drevesu dostopnosti")
    if ime_vodila(a) is None or not vid(o):
        napaka("napaka", "okno nima imena na vodilu dostopnosti")
    preveri_zasebno(arg, a, o)
    izhod({"ok": True, "bus": ime_vodila(a), "okno": vid(o), "pid": a.get_process_id(), "vloga": ime_vloge(Atspi, o)})


def ukaz_drevo(Atspi, arg):
    _, okno = dovoljeno_okno(Atspi, arg)
    rok = time.monotonic() + min(max(int(arg.get("rokMs", 2000)), 1), 10000) / 1000
    najvec = min(max(int(arg.get("najvec", 300)), 1), NAJVEC_VOZLISC)
    vozl, prek = obhod(Atspi, okno, rok, najvec)
    izhod({"ok": True, "vozlisca": [opis_vozlisca(Atspi, o, g) for o, g in vozl], "prekinjeno": prek})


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
            if (ime is None or o.get_name() == ime) and (vloga is None or ime_vloge(Atspi, o) == vloga) and o is not okno:
                izhod({"ok": True, "element": opis_vozlisca(Atspi, o, g), "pregledano": pregledano})
        except Exception:  # noqa: BLE001
            continue
        if pregledano > NAJVEC_VOZLISC:
            break
        vrsta.extend((c, g + 1) for c in otroci(o, bus))
    napaka("ni_elementa", "elementa ni v dovoljenem oknu")


def je_potomec(okno, o):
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
            c = o.get_accessible_at_point(x, y, Atspi.CoordType.SCREEN)
        except Exception:  # noqa: BLE001
            c = None
        if c is None or vid(c) == vid(o) or ime_vodila(c) != ime_vodila(okno):
            break
        o = c
    if o is okno or not je_potomec(okno, o):
        napaka("ni_elementa", "na tocki ni elementa dovoljenega okna")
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
    # lastnik je potrdil vlogo in ime: drug element pod istim id (ali preimenovan) se ne sprozi
    # ime, kot ga vidi model in lastnik (Lina ga skrajsa na 120 znakov in strne presledke), ali natancno ime
    pravo = o.get_name() or ""
    if ime_vloge(Atspi, o) != vloga or (pravo != ime and " ".join(pravo.split())[:120] != ime):
        napaka("drug_element", "element ni vec tisti, ki ga je lastnik potrdil (vloga ali ime se razlikuje)")
    if je_geslo(Atspi, o, strogo=(vrsta == "vnesi")):
        napaka("geslo", "polje z geslom: Lina gesel ne vnasa in ne bere")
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
        ok = oddaj(lambda: Atspi.Action.do_action(o, idx))
        izhod({"ok": bool(ok), "dejanje": imena[idx], "element": opis_vozlisca(Atspi, o, -1)})
    if vrsta == "vnesi":
        besedilo = arg.get("besedilo")
        if not isinstance(besedilo, str) or len(besedilo) > NAJVEC_BESEDILA:
            napaka("argumenti", "besedilo do 2000 znakov")
        if o.get_editable_text_iface() is None or not o.get_state_set().contains(Atspi.StateType.EDITABLE):
            napaka("ni_polja", "element ni urejljivo polje")
        if ime_gesla(o):
            napaka("geslo", "polje je oznaceno kot geslo ali koda: Lina gesel ne vnasa")
        # set_text_contents zamenja celo vsebino: neprazno polje samo z izrecnim zamenjaj (lastnik ga vidi v potrditvi)
        try:
            prej = Atspi.Text.get_character_count(o) if o.get_text_iface() is not None else 0
        except Exception:  # noqa: BLE001
            prej = 1
        if prej > 0 and arg.get("zamenjaj") is not True:
            napaka("ni_prazno", f"polje ni prazno ({prej} znakov); zamenjava vsebine potrebuje zamenjaj: true")
        ok = oddaj(lambda: Atspi.EditableText.set_text_contents(o, besedilo))
        zdaj = oddaj(lambda: Atspi.Text.get_text(o, 0, Atspi.Text.get_character_count(o)) if o.get_text_iface() is not None else None)
        izhod({"ok": bool(ok), "enako": zdaj == besedilo, "element": {"id": vid(o), "vloga": ime_vloge(Atspi, o), "ime": pravo}})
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


VNOSNE_VLOGE = ("text", "entry", "password text", "spin button", "editbar", "combo box", "terminal")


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


UKAZI = {"okno": ukaz_okno, "drevo": ukaz_drevo, "najdi": ukaz_najdi, "na_tocki": ukaz_na_tocki, "dejanje": ukaz_dejanje, "varnost": ukaz_varnost}


def main():
    if len(sys.argv) != 3 or (sys.argv[1] not in UKAZI and sys.argv[1] != "oznake"):
        napaka("argumenti", "uporaba: lina-atspi.py <okno|drevo|najdi|na_tocki|dejanje|varnost|oznake> <json>")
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
