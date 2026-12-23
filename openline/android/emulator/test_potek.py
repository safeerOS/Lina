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

    def __init__(self, okvara: str = ""):
        self.okvara, self.ura = okvara, 0.0
        self.jezik, self.razlicica, self.stari_seznam, self.blokirane, self.vloga = "en", "", "", "", False
        self.izpis = ""  # datoteka zadnjega uspelega »uiautomator dump«
        self.zaslon, self.zavihek, self.namen, self.mapa, self.pripeto = "dom", "tab_home", "", "Recent", []
        self.klici, self.zavrnjen, self.datoteke, self.dnevnik = "", False, [], ""
        self.nizje = False  # seznam datotek je premaknjen na konec

    def elementi(self) -> list[tuple]:
        """(besedilo, opis, paket, na_voljo, kaj naredi tap)"""
        n = VSI[self.jezik]
        if self.zaslon == "lina":
            z = [(n[k], "", p.PAKET, True, ("zavihek", k)) for k in ("tab_home", "tab_calls", "tab_chat")]
            if self.okvara == "okno cez Lino" and self.jezik == "de" and self.zavihek == "tab_chat":
                return [("System UI isn't responding", "", "android", True, None)]
            if (self.okvara == "tuj napis" and self.jezik == "de") or (self.okvara == "izpis pade" and self.jezik == "de" and self.zavihek == "tab_chat"):
                z.append((VSI["en"]["chat_attach"], "", p.PAKET, True, None))
            if self.zavihek == "tab_calls" and self.zavrnjen:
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
            z = [(i, "", DATOTEKE, not (self.okvara == "docx siv" and self.namen == "izberi" and i.endswith(".docx")), ("datoteka", i)) for i in (self.datoteke[4:] if self.nizje else self.datoteke[:4])]
            return z + ([("", "Share", DATOTEKE, True, ("deli", ""))] if self.mapa == "izbrano" else [])
        if self.zaslon == "deli" and self.okvara != "ni med cilji":
            return [(VSI["en"]["app_name"], "", "com.android.intentresolver", True, ("v lino", ""))]
        return []

    def oznake(self, ime: str, n: dict[str, str]) -> list[str]:
        """Kaj Lina pove o dokumentu; »rezerva«: WebView ne dela, bere Kotlinov bralnik."""
        skrito = [n["chat_attach_hidden_text"]] if "skrito" in ime and self.okvara != "skrito zamolcano" else []
        return [" ".join(skrito + [n["chat_attach_unverified"]])] if ime.endswith((".docx", ".odt")) and self.okvara == "rezerva" else skrito

    def tap(self, x: int, y: int, dolg: bool) -> None:
        _, _, _, na_voljo, dejanje = self.elementi()[y // 100]
        if not dejanje or not na_voljo:
            return
        kaj, ime = dejanje
        if kaj == "zavihek":
            self.zavihek = ime
        elif kaj == "izbirnik":
            self.zaslon, self.mapa, self.namen = "datoteke", "Recent", "izberi"
        elif kaj in ("koreni", "prenosi"):
            self.mapa, self.nizje = kaj, False
        elif kaj == "datoteka":
            self.izbrana = ime
            if dolg:
                self.mapa = "izbrano"
            elif self.namen == "izberi":
                self.v_lino()
        elif kaj == "deli":
            self.zaslon = "deli"
        elif kaj == "v lino":
            self.v_lino()

    def v_lino(self) -> None:
        self.zaslon, self.zavihek = "lina", "tab_chat"
        self.pripeto.append(self.izbrana)
        if self.okvara == "sesutje" and "velik" in self.izbrana:
            self.dnevnik = f"FATAL EXCEPTION: main\nProcess: {p.PAKET}, PID: 7\njava.lang.OutOfMemoryError"

    def adb(self, a: list[str], vhod: bytes | None) -> str:
        if a[0] == "install":
            nova = "-r" in a
            stara = self.okvara.removeprefix("izdana ") if self.okvara.startswith("izdana ") else "0.2.63"
            self.razlicica = "0.2.64" if nova and self.okvara != "stara razlicica" else stara
            if nova and self.okvara != "seznam ni prenesen":  # NezeleniTelefon.prenesiStare: samo stevke, kot jih je hranila 0.2.63
                self.blokirane = self.stari_seznam
            if nova and self.okvara == "izgubljen jezik":
                self.jezik = "en"
            return "Success"
        if a[0] == "push" and p.Path(a[1]).is_file():
            self.datoteke.append(a[2].rsplit("/", 1)[1])
        if a[0] == "logcat" and "-c" in a:
            self.dnevnik = ""
        if a[0] == "logcat" and "-d" in a:
            return self.dnevnik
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
            self.zaslon, self.pripeto = "dom", []
        if u.startswith("input swipe 540 1700 "):
            self.nizje = self.zaslon == "datoteke" and self.mapa == "prenosi" and self.okvara != "ni pomika"
        if u.startswith("am start"):
            nova = "VIEW_DOWNLOADS" in u
            self.zaslon, self.mapa, self.namen = ("datoteke", "Recent", "") if nova else ("lina", self.mapa, "")
            self.zavihek = self.zavihek if nova else "tab_home"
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
            for i, (b, o, paket, da, _) in enumerate(self.elementi()):
                ET.SubElement(h, "node", {"text": b, "content-desc": o, "package": paket, "enabled": str(da).lower(), "resource-id": "", "bounds": f"[0,{i * 100}][1000,{i * 100 + 90}]"})
            self.izpis = "<?xml version='1.0' ?>" + ET.tostring(h, encoding="unicode")
        if u.startswith("cat /sdcard/lina-zaslon.xml"):
            return self.izpis or "cat: /sdcard/lina-zaslon.xml: No such file or directory"
        return ""

    def run(self, ukaz, input=None, **_):
        return subprocess.CompletedProcess(ukaz, 0, self.adb(ukaz[3:], input).encode(), b"")

    def spi(self, s: float) -> None:
        self.ura += s


def pozeni(okvara: str = "") -> tuple[int, str]:
    t, izpis = LazniTelefon(okvara), io.StringIO()
    with tempfile.TemporaryDirectory() as mapa:
        argi = ["preveri.py", "--serijska", "emulator-5584", "--stara", "stara.apk", "--nova", "nova.apk", "--slike", mapa, "--razlicica", "0.2.64"]
        # 47 MB datoteka za potek ni pomembna; ura tece s spanjem in z vsakim pogledom nanjo
        with mock.patch.object(p.subprocess, "run", t.run), mock.patch.object(p.time, "sleep", t.spi), \
                mock.patch.object(p.time, "monotonic", lambda: t.spi(0.2) or t.ura), mock.patch.object(sys, "argv", argi), \
                mock.patch.dict(p.os.environ, {"RUNNER_TEMP": mapa}), mock.patch.object(p.random.Random, "randbytes", lambda *_: b"x"), contextlib.redirect_stdout(izpis):
            return p.main(), izpis.getvalue()


class Potek(unittest.TestCase):
    def test_vse_v_redu(self):
        koda, izpis = pozeni()
        self.assertEqual(koda, 0, izpis)
        self.assertRegex(izpis, r"SKUPAJ 17 od 17, neuspelih 0")

    def test_starejsa_izdaja_po_stevilih(self):
        self.assertEqual(pozeni("izdana 0.2.9")[0], 0)

    def test_vsaka_okvara_ustavi_izdajo(self):
        deli, izbirnik = [f"deli: lina-{i}" for i in ("preizkus.zip", "ponudba.docx", "velik.zip")], [f"izbirnik: lina-{i}" for i in ("preizkus.zip", "ponudba.docx")]
        bralnik = [f"bralnik: lina-{i}" for i in ("racun.docx", "skrito.docx", "dopis.odt")]
        for okvara, (koraki, razlog) in {
            "velika kopica": (["kopica aplikacije"], "najvec sme biti 192m"), "neznana kopica": (["kopica aplikacije"], "najvec sme biti 192m"), "stara razlicica": (["posodobitev cez izdano razlicico"], "po posodobitvi razlicica ni 0.2.64"),
            "izgubljen jezik": (["posodobitev cez izdano razlicico"], "izgubila izbrani jezik"),
            "izdana 0.2.64": (["posodobitev cez izdano razlicico"], "ni starejsa od preizkusane"), "izdana 0.10.1": (["posodobitev cez izdano razlicico"], "ni starejsa od preizkusane"),
            "tuj napis": (["jezik de"], "besedilo iz drugega jezika"), "izpis pade": (["jezik de"], "ni Linine vsebine"), "okno cez Lino": (["jezik de"], "ni Linine vsebine"),
            "seznam ni prenesen": (["blokiran in obicajen klic"], "blokiran klic je zvonil"), "ni za klice": (["blokiran in obicajen klic"], "ni postala aplikacija za klice"), "docx siv": (izbirnik[1:] + bralnik[:2], "siv in se ne da izbrati"),
            "rezerva": (bralnik, "ni mogla preveriti"), "skrito zamolcano": (bralnik[1:2], "izpustila skrito besedilo"),
            "ni pomika": (bralnik[1:], "ni med datotekami"), "ni med cilji": (deli, "ni med aplikacijami za deljenje"), "sesutje": (deli[2:], "OutOfMemoryError"),
            "priponka zavrnjena": (izbirnik + bralnik + deli, "ni med priponkami"), "blokiran zvoni": (["blokiran in obicajen klic"], "blokiran klic je zvonil"),
            "brez zapisa": (["blokiran in obicajen klic"], "ni zapisa o zavrnjenem klicu"), "klica ni": (["blokiran in obicajen klic"], "obicajen klic ni zvonil"),
        }.items():
            with self.subTest(okvara):
                koda, izpis = pozeni(okvara)
                self.assertEqual((koda, re.findall(r"^NE  (.*?) \|", izpis, re.M)), (1, koraki), izpis)
                self.assertIn(razlog, izpis)


if __name__ == "__main__":
    unittest.main()
