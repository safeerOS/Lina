#!/usr/bin/env python3
"""
Okvir okoli cilja na Lininem zaslonu tik pred klikom (posvet ChatGPT, Grok in agy 19. 12. 2026; ideja Skydive: pokaze, kam bo kliknila).
Argumenti: x y sirina visina ms. Stiri tanka okna brez okvirja (POPUP, brez fokusa), deluje tudi brez kompozitorja; po ms se zapre samo.
Barva = --color-signal iz src/styles.css. Teci samo z DISPLAY Lininega zaslona (zanka-zaslona.server.ts), nikoli na lastnikovem.
Koda 2 = napacni argumenti, 3 = ni Gtk ali zaslona (okvir je neobvezen, zanka dela naprej).
"""
import sys

DEBELINA = 3
BARVA = b"window { background-color: #c4272f; }"
NAJVEC_MS = 5000  # zanka poda zakasnitev + 400 ms


def main(argv: list[str]) -> int:
    try:
        x, y, w, h, ms = (int(a) for a in argv[1:6])
    except (ValueError, TypeError):
        return 2
    if len(argv) != 6 or not 0 < w <= 10000 or not 0 < h <= 10000 or not 0 < ms <= NAJVEC_MS:  # X11 BadAlloc nad 32767
        return 2
    try:
        import gi

        gi.require_version("Gtk", "3.0")
        from gi.repository import GLib, Gtk

        if not Gtk.init_check(None)[0]:
            return 3
    except Exception:
        return 3
    css = Gtk.CssProvider()
    css.load_from_data(BARVA)
    d = DEBELINA
    robovi = ((x - d, y - d, w + 2 * d, d), (x - d, y + h, w + 2 * d, d), (x - d, y, d, h), (x + w, y, d, h))
    okna = []  # GTK drzi okna sam; seznam pa izrecno (pregled Grok 19. 12.)
    for ox, oy, ow, oh in robovi:
        o = Gtk.Window(type=Gtk.WindowType.POPUP)
        okna.append(o)
        o.get_style_context().add_provider(css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        o.set_accept_focus(False)
        o.set_default_size(ow, oh)
        o.move(ox, oy)
        o.show_all()
    while Gtk.events_pending():
        Gtk.main_iteration()
    print("ok", flush=True)  # zanka zacne zakasnitev pred klikom sele zdaj
    GLib.timeout_add(ms, Gtk.main_quit)
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
