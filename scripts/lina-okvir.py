#!/usr/bin/env python3
"""
Okvir okoli cilja na Lininem zaslonu tik pred klikom (posvet ChatGPT, Grok in agy 19. 12. 2026; ideja Skydive: pokaze, kam bo kliknila).
Argumenti: x y sirina visina ms [napis]. Napis (0.2.64): kratek opis koraka nad okvirjem, ob vrhu zaslona pod njim, nikoli cez cilj. Stiri tanka okna brez okvirja (POPUP, brez fokusa), deluje tudi brez kompozitorja; po ms se zapre samo.
Barva = --color-signal svetle teme iz src/styles.css (#c4272f): Linin zaslon je vedno svetel, temne teme ni.
Okna ne vzamejo fokusa (focus-on-map), so nad drugimi in prepustna za klik (prazen input shape, kot okno() v lina-atspi.py). Teci samo z DISPLAY Lininega zaslona (zanka-zaslona.server.ts), nikoli na lastnikovem.
Koda 2 = napacni argumenti, 3 = ni Gtk ali zaslona (okvir je neobvezen, zanka dela naprej).
"""
import sys
import unicodedata

DEBELINA = 3
BARVA = b"window { background-color: #c4272f; } label { color: #ffffff; font-size: 14px; padding: 2px 8px; }"
NAJVEC_NAPISA = 60
NAJVEC_MS = 5000  # zanka poda zakasnitev + 400 ms
NAJMANJ_XY, NAJVEC_XY = -10000, 100000  # drevo je nezaupano: ogromen int ne sme v GTK


def ocisti(napis: str) -> str:
    """Brez krmilnih in nevidnih znakov, presledki skupaj, najvec NAJVEC_NAPISA (ime elementa napise program: nezaupano)."""
    return " ".join("".join(z for z in napis if z.isspace() or not unicodedata.category(z).startswith("C")).split())[:NAJVEC_NAPISA]


def lega_napisa(cilj, velikost, zaslon):
    """Levi zgornji kot napisa: nad ciljem, sicer pod njim, v zaslonu; None = ni prostora, ne da bi prekril cilj."""
    x, y, _w, h = cilj
    sirina, visina = velikost
    odmik = DEBELINA + 2
    nx = max(0, min(x, zaslon[0] - sirina))
    for ny in (y - odmik - visina, y + h + odmik):
        if 0 <= ny <= zaslon[1] - visina:
            return nx, ny
    return None


def main(argv: list[str]) -> int:
    try:
        x, y, w, h, ms = (int(a) for a in argv[1:6])
    except (ValueError, TypeError):
        return 2
    if len(argv) not in (6, 7) or not 0 < w <= 10000 or not 0 < h <= 10000 or not 0 < ms <= NAJVEC_MS or not (NAJMANJ_XY <= x <= NAJVEC_XY and NAJMANJ_XY <= y <= NAJVEC_XY):  # X11 BadAlloc nad 32767
        return 2
    try:
        import gi

        gi.require_version("Gtk", "3.0")
        from gi.repository import GLib, Gtk
        import cairo

        if not Gtk.init_check(None)[0]:
            return 3
    except Exception:
        return 3
    css = Gtk.CssProvider()
    css.load_from_data(BARVA)
    d = DEBELINA
    robovi = ((x - d, y - d, w + 2 * d, d), (x - d, y + h, w + 2 * d, d), (x - d, y, d, h), (x + w, y, d, h))
    napis = ocisti(argv[6]) if len(argv) == 7 else ""
    okna = []  # GTK drzi okna sam; seznam pa izrecno (pregled Grok 19. 12.)
    for ox, oy, ow, oh in (*robovi, *([(0, 0, 1, 1)] if napis else [])):
        o = Gtk.Window(type=Gtk.WindowType.POPUP)
        if len(okna) == len(robovi):  # peto okno je napis
            oznaka = Gtk.Label()
            oznaka.set_text(napis)  # samo besedilo, nikoli oznake
            oznaka.get_style_context().add_provider(css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
            oznaka.show()
            o.add(oznaka)
            velikost = o.get_preferred_size()[1]
            z = o.get_screen()
            lega = lega_napisa((x, y, w, h), (velikost.width, velikost.height), (z.get_width(), z.get_height()))
            if lega is None:
                continue
            ox, oy, ow, oh = *lega, velikost.width, velikost.height
        okna.append(o)
        o.get_style_context().add_provider(css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        o.set_accept_focus(False)
        o.set_focus_on_map(False)
        o.set_keep_above(True)
        o.set_default_size(ow, oh)
        o.move(ox, oy)
        o.show_all()
        try:
            o.get_window().input_shape_combine_region(cairo.Region(), 0, 0)
        except Exception:  # noqa: BLE001 - brez python3-gi-cairo okno ne bi bilo prepustno za klik: raje brez okvirja
            return 3
    while Gtk.events_pending():
        Gtk.main_iteration()
    print("ok", flush=True)  # zanka zacne zakasnitev pred klikom sele zdaj
    GLib.timeout_add(ms, Gtk.main_quit)
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
