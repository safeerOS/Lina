#!/usr/bin/env python3
"""Naloga 68: upravljanje oken racunalnika prek dostopnosti AT-SPI (POROCILO-64, priporocilo C).

Klice ga samo Lina (src/lib/lina/upravljanje-zaslona.server.ts): en ukaz, en JSON argument, en JSON odgovor na stdout.
Ukazi: okno (vezava okna v ospredju na AT-SPI), drevo, najdi, na_tocki, dejanje (klik ali vnos besedila).
Pravila:
- vsak ukaz razen »okno« dela samo v oknu, ki ga je lastnik dovolil: ime vodila aplikacije + PID z vodila + pot objekta okna;
  zastarela ali tuja referenca je zavrnjena (element mora biti potomec dovoljenega okna);
- polja z geslom (vloga PASSWORD_TEXT) se nikoli ne berejo in vanje se nikoli ne pise; poslusalcev dogodkov ni;
- brez vodila dostopnosti se Atspi ne nalozi (dbind bi proces ustavil s SIGTRAP): najprej preverba vodila, nato AT_SPI_BUS_ADDRESS;
- iskanje ima casovno mejo (rokMs) in mejo vozlisc; ob preseganju jasna napaka.
Besedilo iz drevesa je nezaupan podatek (ovije ga orkestrator). Komentarji brez sumnikov.
"""
import contextlib
import json
import os
import re
import sys
import time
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
            napaka("ni_vodila", "vodilo dostopnosti (org.a11y.Bus) ni na voljo")
    # unix:path=... mora obstajati (izbrisan vticnik = dbind abort); abstraktni naslovi se ne preverjajo
    for del_ in naslov.split(";")[0].split(","):
        if del_.startswith("unix:path="):
            if not os.path.exists(del_[len("unix:path="):]):
                napaka("ni_vodila", "vticnik vodila dostopnosti manjka (odjava in ponovna prijava ga obnovi)")
    return naslov


def nalozi_atspi():
    os.environ["AT_SPI_BUS_ADDRESS"] = naslov_vodila()
    try:
        import gi
        gi.require_version("Atspi", "2.0")
        from gi.repository import Atspi
    except Exception:  # noqa: BLE001
        napaka("ni_knjiznice", "knjiznica AT-SPI (gir1.2-atspi-2.0) ni namescena")
    return Atspi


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


def otroci(o, bus):
    """Otroci vozlisca, ki pripadajo dovoljeni aplikaciji (isto ime na vodilu); otrok, ki kaze v drugo aplikacijo, se izpusti."""
    try:
        n = min(o.get_child_count(), 2000)
    except Exception:  # noqa: BLE001
        return []
    izid = []
    for i in range(n):
        try:
            c = o.get_child_at_index(i)
        except Exception:  # noqa: BLE001
            c = None
        if c is not None and ime_vodila(c) == bus:
            izid.append(c)
    return izid


def vid(o):
    p = getattr(o, "path", "") or ""
    return p[len(POT_PREDPONA):] if p.startswith(POT_PREDPONA) else p


def najdi_aplikacijo(Atspi, pid, bus=None):
    """Aplikacija po PID z vodila (get_process_id = GetConnectionUnixProcessID), ne po imenu, ki ga nastavi aplikacija.
    Register mora biti prebran v celoti: napaka pri kateri koli aplikaciji je napaka, ne »aplikacije ni« (sicer bi zasedena
    aplikacija z drevesom postala okno brez drevesa in klik z misko)."""
    d = Atspi.get_desktop(0)
    zadetki = []
    for i in range(min(d.get_child_count(), 500)):
        try:
            a = d.get_child_at_index(i)
            if a is None:
                continue
            p = a.get_process_id()
        except Exception:  # noqa: BLE001
            napaka("napaka", "registra dostopnosti ni mogoce prebrati v celoti")
        if p != pid:
            continue
        if bus is not None and ime_vodila(a) != bus:
            continue
        zadetki.append(a)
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


def obhod(Atspi, koren, rok, najvec):
    """Obhod v sirino z mejo casa in vozlisc, samo vozlisca aplikacije okna; vrne (vozlisca, prekinjeno)."""
    bus = ime_vodila(koren)
    vrsta = [(koren, 0)]
    izid = []
    while vrsta:
        if time.monotonic() > rok:
            return izid, "rok"
        if len(izid) >= najvec:
            return izid, "meja"
        o, g = vrsta.pop(0)
        izid.append((o, g))
        vrsta.extend((c, g + 1) for c in otroci(o, bus))
    return izid, None


def opis_vozlisca(Atspi, o, g):
    v = {"id": vid(o), "vloga": ime_vloge(Atspi, o), "globina": g}
    try:
        v["ime"] = (o.get_name() or "")[:200]
    except Exception:  # noqa: BLE001
        v["ime"] = ""
    try:
        st = o.get_state_set()
        v["stanje"] = [ime for ime, s in (("fokus", Atspi.StateType.FOCUSED), ("urejljivo", Atspi.StateType.EDITABLE)) if st.contains(s)]
        if not st.contains(Atspi.StateType.ENABLED):
            v["stanje"].append("onemogoceno")
    except Exception:  # noqa: BLE001
        v["stanje"] = []
    with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
        e = o.get_extents(Atspi.CoordType.SCREEN)
        v["obseg"] = [e.x, e.y, e.width, e.height]
    with contextlib.suppress(Exception):  # noqa: BLE001 - element lahko medtem izgine; polje je neobvezno
        if o.get_action_iface() is not None:
            v["dejanja"] = [Atspi.Action.get_action_name(o, i) for i in range(min(Atspi.Action.get_n_actions(o), 8))]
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
    if vrsta == "klik":
        if o.get_action_iface() is None or Atspi.Action.get_n_actions(o) < 1:
            napaka("brez_dejanja", "element nima dejanja (klik)")
        imena = [Atspi.Action.get_action_name(o, i) for i in range(Atspi.Action.get_n_actions(o))]
        idx = next((i for i, n in enumerate(imena) if n in KLIK_DEJANJA), None)
        # brez znanega dejanja klika se ne izvede dejanje 0 (lahko je »delete« ali »close«)
        if idx is None:
            napaka("brez_dejanja", "element nima dejanja klika (ima: " + ", ".join(imena[:5])[:120] + ")")
        ok = Atspi.Action.do_action(o, idx)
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
        ok = Atspi.EditableText.set_text_contents(o, besedilo)
        zdaj = Atspi.Text.get_text(o, 0, Atspi.Text.get_character_count(o)) if o.get_text_iface() is not None else None
        izhod({"ok": bool(ok), "enako": zdaj == besedilo, "element": {"id": vid(o), "vloga": ime_vloge(Atspi, o), "ime": o.get_name() or ""}})
    napaka("argumenti", "vrsta mora biti klik ali vnesi")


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
        for o in oznake:
            w = Gtk.Window(type=Gtk.WindowType.POPUP)
            w.set_wmclass("lina-oznake", "Lina")
            w.set_title("Lina oznake")
            w.set_accept_focus(False)
            w.add(Gtk.Label(label=o["besedilo"]))
            w.move(o["x"], o["y"])
            w.show_all()
            if cairo is not None:
                w.get_window().input_shape_combine_region(cairo.Region(), 0, 0)
        os.write(pisi, b"1")
        os.close(pisi)
        GLib.timeout_add(sekund * 1000, Gtk.main_quit)
        Gtk.main()
    finally:
        os._exit(0)


UKAZI = {"okno": ukaz_okno, "drevo": ukaz_drevo, "najdi": ukaz_najdi, "na_tocki": ukaz_na_tocki, "dejanje": ukaz_dejanje}


def main():
    if len(sys.argv) != 3 or (sys.argv[1] not in UKAZI and sys.argv[1] != "oznake"):
        napaka("argumenti", "uporaba: lina-atspi.py <okno|drevo|najdi|na_tocki|dejanje|oznake> <json>")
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
