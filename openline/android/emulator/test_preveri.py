"""Ciste funkcije preizkusa na emulatorju (brez naprave): python3 -m unittest discover -s emulator"""
import subprocess
import unittest
from pathlib import Path
from unittest import mock

import preveri as p

DREVO = """UI hierchary dumped to: /dev/tty
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node text="Klici" content-desc="" package="si.safeer.lina" enabled="true" resource-id="" bounds="[0,10][100,50]"><node text="skrit" content-desc="" package="si.safeer.lina" enabled="false" resource-id="" bounds="[5,5][5,5]" /></node></hierarchy>"""


class CisteFunkcije(unittest.TestCase):
    def test_elementi(self):
        e = p.elementi(DREVO)
        self.assertEqual([(x["besedilo"], x["sredina"], x["na_voljo"], x["viden"]) for x in e], [("Klici", (50, 30), True, True), ("skrit", (5, 5), False, False)])
        self.assertEqual(p.elementi("ERROR: could not get idle state."), [])

    def test_samo_emulator(self):
        self.assertTrue(p.je_emulator("emulator-5584", ["1\n", ""]))
        self.assertTrue(p.je_emulator("emulator-5584", ["", "1\r\n"]))
        for s, l in (("192.0.2.7:5555", ["1", "1"]), ("R5CX1234567", ["1"]), ("emulator-5584", ["", ""]), ("emulator-5584 x", ["1"])):
            self.assertFalse(p.je_emulator(s, l), s)

    def test_prava_naprava_se_ustavi_pred_vsako_spremembo(self):
        ukazi = []
        def adb(ukaz, **_):
            ukazi.append(ukaz)
            return subprocess.CompletedProcess(ukaz, 0, b"\n", b"")
        with mock.patch.object(p.subprocess, "run", adb), self.assertRaises(SystemExit):
            p.Emulator("192.0.2.7:5555", Path("/tmp"))
        self.assertEqual([u[3:] for u in ukazi], [["shell", "getprop ro.kernel.qemu"], ["shell", "getprop ro.boot.qemu"]])

    def test_napisi_vseh_jezikov(self):
        vsi = {j: p.napisi(j) for j in p.JEZIKI}
        for ime in ("tab_home", "tab_calls", "tab_chat", "chat_attach", "chat_attach_remove", "call_rejected_blocked", "app_name"):
            for j, n in vsi.items():
                self.assertTrue(n.get(ime), f"{j} {ime}")
        self.assertEqual(vsi["sl"]["tab_calls"], "Klici")

    def test_tuja_besedila(self):
        vsi = {"sl": {"a": "Klici", "b": "Lina"}, "de": {"a": "Anrufe", "b": "Lina"}, "en": {"a": "Calls", "b": "Lina"}}
        self.assertEqual(p.tuja_besedila(["Anrufe", "Lina", "Ana"], "de", vsi), [])
        self.assertEqual(p.tuja_besedila(["Calls", "Računi", "Lina"], "de", vsi), ["Calls", "Računi"])
        self.assertEqual(p.tuja_besedila(["Računi", "Klici"], "sl", vsi), [])

    def test_nastavitve_in_klic(self):
        self.assertIn('<string name="mode">sl</string>', p.nastavitve_xml({"mode": "sl"}))
        self.assertIn("a &amp; &lt;b&gt;", p.nastavitve_xml({"x": "a & <b>"}))
        # zapisa iz Androida 15: zavrnjen klic dobi stanje RINGING z drugim razlogom
        zapis = "12:00:00.000 - SET_RINGING (%s):CCFC@1\n"
        self.assertEqual(p.zvonjenje(zapis % "blocking call"), 0)
        self.assertEqual(p.zvonjenje(zapis % "successful incoming call" + zapis % "blocking call" + zapis % "successful incoming call"), 2)
        self.assertLess(p.cifre("0.2.9"), p.cifre("0.2.64"))
        self.assertLess(p.cifre("0.2.64"), p.cifre("0.10.1"))

    def test_priponka_ni_sporocilo_o_napaki(self):
        o = p.napisi("sl")["chat_attach_remove"]
        e = lambda opis, besedilo="", paket=p.PAKET: {"paket": paket, "opis": opis, "besedilo": besedilo}
        self.assertTrue(p.pripeta(e(o.replace("%1$s", "a.zip") + ". Lina ni prebrala slik."), "a.zip", o))
        self.assertFalse(p.pripeta(e("", "Datoteka a.zip je prevelika"), "a.zip", o))
        self.assertFalse(p.pripeta(e(o.replace("%1$s", "a.zip"), paket="com.android.documentsui"), "a.zip", o))


if __name__ == "__main__":
    unittest.main()
