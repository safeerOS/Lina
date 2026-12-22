#!/usr/bin/env python3
"""Testno okno GTK3 za zive preizkuse upravljanja zaslona (naloga 68, po meritev-64/testno_okno.py). Samo za preizkuse na Xvfb.
9 gumbov, polje, skrito polje z izmisljenim geslom, po zelji veliko drevo (--vozlisc). Vsak klik in vnos zapise v dnevnik (JSON vrstice).
SIGUSR1: okno se zapre in odpre znova z istim naslovom (zastarela referenca); SIGUSR2: naslov postane zaseben (posta). Samo se zapre po --trajanje sekundah.
"""
import argparse
import json
import os
import signal
import sys
import time

# samo v izolaciji zaslon-xvfb.sh (lasten Xvfb in vodilo), nikoli na zaslonu seje; pred uvozom Gtk (ta se ob uvozu poveze na zaslon)
if os.environ.get("LINA_ZASLON_IZOLIRANO") != "1" or os.environ.get("DISPLAY", ":0").split(".")[0] in (":0", ":1", ""):
    sys.exit("okno-atspi.py tece samo prek scripts/preizkus/zaslon-xvfb.sh")

import gi  # noqa: E402

gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk  # noqa: E402

p = argparse.ArgumentParser()
p.add_argument("--dnevnik", required=True)
p.add_argument("--trajanje", type=int, default=120)
p.add_argument("--naslov", default="TEST-68")
p.add_argument("--polozaj", default="100,100")
p.add_argument("--vozlisc", type=int, default=0)
p.add_argument("--drugo-okno", action="store_true", help="isti proces odpre se okno <naslov>-2 z enakimi gumbi")
p.add_argument("--stevec", action="store_true", help="napis »Klikov: n«, ki se po vsakem kliku spremeni (dokaz konca zanke)")
p.add_argument("--pin", action="store_true", help="dodatno vidno polje z imenom »PIN koda« (vloga text, ne geslo)")
a = p.parse_args()
izhod = open(a.dnevnik, "a", buffering=1)


def zapisi(**k):
    k["t"] = time.time()
    k["okno"] = a.naslov
    izhod.write(json.dumps(k, ensure_ascii=False) + "\n")


stanje = {"okno": None, "rod": 0}


def ustvari():
    stanje["rod"] += 1
    rod = stanje["rod"]
    w = Gtk.Window(title=a.naslov)
    w.set_default_size(600, 400)
    w.move(*map(int, a.polozaj.split(",")))
    glavni = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL)
    g = Gtk.Grid(row_spacing=10, column_spacing=10, margin=20)
    g.set_row_homogeneous(True)
    g.set_column_homogeneous(True)
    stevec, klikov = Gtk.Label(label="Klikov: 0"), []
    for i in range(9):
        b = Gtk.Button(label=f"Gumb {i + 1}")
        b.connect("clicked", lambda _b, i=i: (klikov.append(i), stevec.set_text(f"Klikov: {len(klikov)}"), zapisi(dogodek="klik", gumb=i + 1, rod=rod)))
        b.connect("button-press-event", lambda _b, e, i=i: (zapisi(dogodek="pritisk", gumb=i + 1, rod=rod), False)[1])
        g.attach(b, i % 3, i // 3, 1, 1)
    polje = Gtk.Entry()
    polje.get_accessible().set_name("Polje")
    polje.connect("changed", lambda e: zapisi(dogodek="besedilo", besedilo=e.get_text(), rod=rod))
    g.attach(polje, 0, 3, 3, 1)
    geslo = Gtk.Entry(visibility=False)
    geslo.get_accessible().set_name("Geslo")
    geslo.set_text("izmisljeno-geslo-68")
    geslo.connect("changed", lambda e: zapisi(dogodek="geslo-spremenjeno", rod=rod))
    g.attach(geslo, 0, 4, 3, 1)
    if a.stevec:
        g.attach(stevec, 0, 6, 3, 1)
    if a.pin:
        pin = Gtk.Entry()
        pin.get_accessible().set_name("PIN koda")
        pin.connect("changed", lambda e: zapisi(dogodek="pin-spremenjeno", rod=rod))
        g.attach(pin, 0, 5, 3, 1)
    glavni.pack_start(g, True, True, 0)
    if a.vozlisc:
        sw = Gtk.ScrolledWindow()
        sw.set_size_request(150, -1)
        bx = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        for i in range(a.vozlisc):
            bx.add(Gtk.Label(label=f"Element {i}"))
        sw.add(bx)
        glavni.pack_start(sw, False, False, 0)
    w.add(glavni)
    w.show_all()
    stanje["okno"] = w
    zapisi(dogodek="odprto", rod=rod)


def znova(*_):
    stanje["okno"].destroy()
    ustvari()
    return True


def zasebno(*_):
    stanje["okno"].set_title("Prejeto - Pošta")
    return True


def konec(*_):
    Gtk.main_quit()
    return False


# GLib (ne signal.signal): obdelovalec Pythona v zanki GTK ne bi tekel
GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR1, znova)
GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGUSR2, zasebno)
GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, signal.SIGTERM, konec)
ustvari()
if a.drugo_okno:
    w2 = Gtk.Window(title=a.naslov + "-2")
    w2.set_default_size(300, 200)
    w2.move(900, 500)
    bx2 = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    for i in range(3):
        b2 = Gtk.Button(label=f"Gumb {i + 1}")
        b2.connect("clicked", lambda _b, i=i: zapisi(dogodek="klik-okno-2", gumb=i + 1))
        bx2.add(b2)
    w2.add(bx2)
    w2.show_all()
GLib.timeout_add_seconds(a.trajanje, Gtk.main_quit)
Gtk.main()
zapisi(dogodek="konec")
