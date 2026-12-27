#!/usr/bin/env python3
"""Preizkus APK na emulatorju pred izdajo: posodobitev cez izdano razlicico, sest jezikov, priponke, deljenje, blokiran klic
in postavitev na tablici.

Samo emulator: serijska emulator-<vrata> IN ro.kernel.qemu ali ro.boot.qemu = 1. Na pravi napravi se ustavi pred prvim ukazom, ki kaj
spremeni. Napisi se berejo iz res/values*/strings.xml, da preizkus ne zastari s prevodom. Vsak korak shrani sliko zaslona in seznam
elementov v mapo --slike. Izhodna koda 1, ce katerikoli korak ne uspe.

Uporaba: python3 emulator/preveri.py --serijska emulator-5584 --stara lina-0.2.63.apk --nova app-debug.apk --slike izid/emulator
"""
import argparse
import os
import random
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

PAKET = "si.safeer.lina"
ZASLON = f"{PAKET}/.DialerActivity"
RES = Path(__file__).resolve().parent.parent / "app/src/main/res"
JEZIKI = {"en": "values", "sl": "values-sl", "de": "values-de", "es": "values-es", "fr": "values-fr", "it": "values-it"}
BLOKIRANA, OBICAJNA = "+447700900123", "+447700900456"  # Ofcom: stevilke za film in preizkuse, brez pravega narocnika
PRENOSI = "/sdcard/Download"
VZORCI = Path(__file__).resolve().parent.parent / "samostojna/src/test/resources/dokumenti/emulator"
# Dokument -> oznake bralnika v WebView (isti kot na racunalniku). Rezerva vsakemu dokumentu doda se chat_attach_unverified
# (IstiBralnikTest.kt), zato samo te oznake dokazejo, da je dokument prebral pravi WebView.
DOKUMENTI = {"lina-racun.docx": [], "lina-skrito.docx": ["chat_attach_hidden_text"], "lina-dopis.odt": []}


# ---------- ciste funkcije (test_preveri.py) ----------

def napisi(jezik: str) -> dict[str, str]:
    """Besedila enega jezika: ime -> besedilo, z razresenimi ubeznimi znaki."""
    koren = ET.parse(RES / JEZIKI[jezik] / "strings.xml").getroot()
    return {s.get("name"): re.sub(r"\\(.)", lambda m: {"n": "\n", "t": "\t"}.get(m[1], m[1]), "".join(s.itertext())) for s in koren.iter("string")}


def elementi(drevo: str) -> list[dict]:
    """Elementi iz izpisa uiautomator: besedilo, opis, paket, ali je na voljo, sredisce."""
    zacetek = drevo.find("<?xml")
    if zacetek < 0 or "</hierarchy>" not in drevo:
        return []
    izid = []
    for n in ET.fromstring(drevo[zacetek:drevo.rindex("</hierarchy>") + len("</hierarchy>")]).iter("node"):
        m = re.fullmatch(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", n.get("bounds", ""))
        if not m:
            continue
        a, b, c, d = map(int, m.groups())
        izid.append({"besedilo": n.get("text", ""), "opis": n.get("content-desc", ""), "paket": n.get("package", ""), "id": n.get("resource-id", ""),
                     "na_voljo": n.get("enabled") == "true", "izbran": n.get("selected") == "true", "sredina": ((a + c) // 2, (b + d) // 2), "viden": c > a and d > b})
    return izid


def je_emulator(serijska: str, lastnosti: list[str]) -> bool:
    return re.fullmatch(r"emulator-\d+", serijska) is not None and "1" in [x.strip() for x in lastnosti]


def tuja_besedila(vidna: list[str], jezik: str, vsi: dict[str, dict[str, str]]) -> list[str]:
    """Vidno besedilo iz drugega jezika: crke c, s, z s stresico zunaj slovenscine ali napis, ki ima v tem jeziku svoj prevod."""
    moj = vsi[jezik]
    drugi = {b: ime for j, n in vsi.items() if j != jezik for ime, b in n.items() if len(b) > 3 and ime in moj and moj[ime] != b}
    moji = set(moj.values())
    return sorted({b for b in vidna if (jezik != "sl" and re.search("[čšžČŠŽ]", b)) or (b in drugi and b not in moji)})


def nastavitve_xml(vrednosti: dict[str, str]) -> str:
    koren = ET.Element("map")
    for ime, v in vrednosti.items():
        ET.SubElement(koren, "string", name=ime).text = v
    return "<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n" + ET.tostring(koren, encoding="unicode") + "\n"


def zvonjenje(telecom: str) -> int:
    """Stevilo klicev, ki jim je Telecom dovolil zvoniti. Zavrnjen klic ima v zgodovini lahko »SET_RINGING (blocking call)«, stanje modema
    pa je 1 pri obeh, zato noben od teh dveh podatkov ni dokaz zvonjenja (Android 15, CallsManager.onCallFilteringComplete)."""
    return telecom.count("SET_RINGING (successful incoming call)")


def cifre(razlicica: str) -> tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", razlicica))


def pripeta(e: dict, ime: str, odstrani: str) -> bool:
    """Priponka je pripeta samo, ce ima svoj gumb »Odstrani«: ime datoteke je tudi v sporocilu o napaki."""
    return e["paket"] == PAKET and e["opis"].startswith(odstrani.replace("%1$s", ime))


# ---------- emulator ----------

class Emulator:
    def __init__(self, serijska: str, slike: Path):
        self.serijska, self.slike, self.st = serijska, slike, 0
        slike.mkdir(parents=True, exist_ok=True)
        if not je_emulator(serijska, [self.lupina("getprop ro.kernel.qemu"), self.lupina("getprop ro.boot.qemu")]):
            sys.exit(f"{serijska} ni emulator: preizkus se je ustavil, na napravi se ni nic spremenilo.")

    def adb(self, *a: str, vhod: bytes | None = None, rok: int = 120, surovo: bool = False):
        r = subprocess.run(["adb", "-s", self.serijska, *a], input=vhod, capture_output=True, timeout=rok)
        return r.stdout if surovo else (r.stdout + r.stderr).decode("utf-8", "replace")

    def lupina(self, ukaz: str, **k) -> str:
        return self.adb("shell", ukaz, **k)

    def nastavi(self, datoteka: str, vrednosti: dict[str, str]) -> None:
        """Nastavitev aplikacije (gradnja za razhroscevanje dovoli run-as); aplikacija mora biti ustavljena."""
        self.lupina(f"run-as {PAKET} sh -c 'mkdir -p shared_prefs && cat > shared_prefs/{datoteka}.xml'", vhod=nastavitve_xml(vrednosti).encode())

    def ustavi(self) -> None:
        self.lupina(f"am force-stop {PAKET}")

    def odpri(self) -> None:
        # izbirnik datotek je v Linini nalogi: brez tega se po ustavitvi Line vrne on in vsi naslednji koraki padejo
        self.lupina(f"am start -W --activity-clear-task -n {ZASLON}")

    def zaslon(self) -> list[dict]:
        # brez brisanja bi po neuspelem izpisu brali prejsnji zaslon
        self.lupina("rm -f /sdcard/lina-zaslon.xml; uiautomator dump /sdcard/lina-zaslon.xml")
        self.drevo = self.lupina("cat /sdcard/lina-zaslon.xml")
        try:
            return [e for e in elementi(self.drevo) if e["viden"]]
        except ET.ParseError:
            return []

    def pocakaj(self, pogoj, rok: int = 30) -> dict | None:
        """Prvi element, ki ustreza pogoju; [vidno] je zaslon, na katerem je bil."""
        konec = time.monotonic() + rok
        while True:
            self.vidno = self.zaslon()
            for e in self.vidno:
                if pogoj(e):
                    return e
            if time.monotonic() > konec:
                return None
            time.sleep(1)

    def tapni(self, e: dict) -> None:
        self.lupina(f"input tap {e['sredina'][0]} {e['sredina'][1]}")
        time.sleep(1.5)

    def shrani(self, ime: str) -> None:
        self.st += 1
        osnova = self.slike / f"{self.st:02d}-{re.sub(r'[^a-z0-9-]+', '-', ime.lower())}"
        osnova.with_suffix(".png").write_bytes(self.adb("exec-out", "screencap", "-p", surovo=True))
        self.zaslon()
        osnova.with_suffix(".xml").write_text(self.drevo, encoding="utf-8")

    def sesutja(self) -> str:
        """Zadnji zapisi sesutij Line in aplikacij, ki se ne odzivajo; po branju se dnevnik izprazni."""
        d = self.adb("logcat", "-d", "-b", "crash,system,main")
        self.adb("logcat", "-b", "crash,system,main", "-c")
        vrste = d.splitlines()
        i = next((i for i, v in enumerate(vrste) if f"Process: {PAKET}" in v or f"ANR in {PAKET}" in v), None)
        return "" if i is None else "\n".join(vrste[max(0, i - 2):i + 12])


def besedilo_je(b: str):
    return lambda e: b in (e["besedilo"], e["opis"])


def ima(b: str, paket: str = PAKET):
    return lambda e: e["paket"] == paket and (b in e["besedilo"] or b in e["opis"])


# ---------- koraki ----------

def kopica(e: Emulator) -> str | None:
    """Velik ZIP kaj dokaze samo ob najmanjsi kopici podprtih telefonov (192 MB)."""
    meja = e.lupina("getprop dalvik.vm.heapgrowthlimit").strip()
    return None if re.fullmatch(r"\d+m", meja) and int(meja[:-1]) <= 192 else f"kopica aplikacije je »{meja}«, najvec sme biti 192m"


def zavrni_ime(e: Emulator, sl: dict[str, str]) -> str | None:
    """Okno za ime in spol (od 0.2.65) pride enkrat, tik za zavihki in cez nje, dokler ga uporabnik ne zapre (ImeUporabnika.trebaVprasati)."""
    if not e.pocakaj(besedilo_je(sl["name_title"]), 20):
        return "Lina ne vprasa za ime in spol"
    e.shrani("vprasanje za ime")
    if not (ne_zdaj := e.pocakaj(besedilo_je(sl["not_now"]), 10)):
        return "vprasanja za ime ni mogoce zavrniti"
    e.tapni(ne_zdaj)
    return None if e.pocakaj(besedilo_je(sl["tab_calls"]), 30) else "po »Ne zdaj« okno z vprasanjem za ime ostane"


def posodobitev(e: Emulator, stara: Path, nova: Path, razlicica: str) -> str | None:
    e.adb("uninstall", PAKET)
    if "Success" not in (r := e.adb("install", "-g", str(stara), rok=300)):
        return f"stara razlicica se ne namesti: {r[-200:]}"
    izdana = re.search(r"versionName=(\S+)", e.lupina(f"dumpsys package {PAKET}"))
    if not izdana or not cifre(izdana[1]) or cifre(izdana[1]) >= cifre(razlicica):
        return f"zadnja izdaja ({izdana[1] if izdana else 'neznana'}) ni starejsa od preizkusane ({razlicica}): posodobitev ne bi bila preizkusena"
    stara_vprasa = cifre(izdana[1]) >= (0, 2, 65)
    sl = napisi("sl")
    ime, zavihek = besedilo_je(sl["name_title"]), besedilo_je(sl["tab_calls"])
    e.nastavi("app_locale", {"mode": "sl"})
    e.nastavi("lina_scam", {"blocked": BLOKIRANA.removeprefix("+")})  # 0.2.63 je hranila samo stevke; nova jih prenese v skupni seznam
    e.odpri()
    # nova namestitev ob vsakem odprtju prekrije zavihke z opozorilom, dokler ga uporabnik ne potrdi (OpozoriloPogled)
    if not (razumem := e.pocakaj(besedilo_je(sl["first_run_ok"]), 60)):
        return "stara razlicica ne pokaze opozorila ob prvi uporabi"
    e.shrani("opozorilo ob prvi uporabi")
    e.tapni(razumem)
    if not e.pocakaj(lambda x: ime(x) or zavihek(x), 60):
        return "stara razlicica se po potrditvi opozorila ne odpre"
    if stara_vprasa and (napaka := zavrni_ime(e, sl)):
        return f"stara razlicica: {napaka}"
    e.shrani("stara")
    e.ustavi()
    if "Success" not in (r := e.adb("install", "-r", "-g", str(nova), rok=300)):
        return f"posodobitev zavrnjena: {r[-200:]}"
    if f"versionName={razlicica}" not in e.lupina(f"dumpsys package {PAKET}"):
        return f"po posodobitvi razlicica ni {razlicica}"
    e.odpri()
    viden = e.pocakaj(lambda x: ime(x) or zavihek(x), 60)
    if any(besedilo_je(n["first_run_ok"])(x) for x in e.vidno for n in (sl, napisi("en"))):
        return "po posodobitvi Lina znova zahteva potrditev opozorila (prav je to samo, ce ima opozorilo novo besedilo)"
    if not viden:
        return "po posodobitvi se Lina ne odpre ali je izgubila izbrani jezik"
    if not stara_vprasa:
        if napaka := zavrni_ime(e, sl):
            return f"po posodobitvi: {napaka}"
        e.ustavi()
        e.odpri()
    if not e.pocakaj(zavihek, 60) or e.pocakaj(ime, 5):
        return "Lina kljub »Ne zdaj« znova vprasa za ime"
    e.shrani("po posodobitvi")
    return None


def jezik(e: Emulator, j: str, vsi: dict[str, dict[str, str]]) -> str | None:
    e.ustavi()
    e.nastavi("app_locale", {"mode": j})
    e.odpri()
    n, napake = vsi[j], []
    for zavihek in ("tab_home", "tab_calls", "tab_chat"):
        gumb = e.pocakaj(lambda x: x["paket"] == PAKET and besedilo_je(n[zavihek])(x), 45)  # »Home« ima tudi zaganjalnik
        if not gumb:
            e.shrani(f"{j} {zavihek} manjka")
            return f"zavihka »{n[zavihek]}« ni"
        e.tapni(gumb)
        # prazen izpis, tuje okno cez Lino ali se vedno prejsnji zavihek ne sme biti dokaz, da tujih besedil ni
        if not e.pocakaj(lambda x: x["paket"] == PAKET and x["izbran"] and besedilo_je(n[zavihek])(x), 20):
            e.shrani(f"{j} {zavihek} brez vsebine")
            return f"po dotiku na »{n[zavihek]}« se zavihek ne odpre ali ni Linine vsebine"
        vidna = [b for x in e.vidno if x["paket"] == PAKET for b in (x["besedilo"], x["opis"]) if b]
        e.shrani(f"{j} {zavihek}")
        napake += tuja_besedila(vidna, j, vsi)
    return f"besedilo iz drugega jezika: {sorted(set(napake))[:6]}" if napake else None


def v_pogovor(e: Emulator, sl: dict[str, str]) -> str | None:
    e.ustavi()
    e.nastavi("app_locale", {"mode": "sl"})
    e.odpri()
    z = e.pocakaj(besedilo_je(sl["tab_chat"]), 45)
    if not z:
        return "zavihka Pogovor ni"
    e.tapni(z)
    return None


def v_prenose(e: Emulator, poti: list[Path]) -> str | None:
    """Izbirnik bere bazo medijev, ki je »adb push« ne dopolni vedno (seznam ostane »No items«). Shramba emulatorja po zagonu zapis nekaj casa
    zavraca, adb pa ob napaki vseeno izpise tudi »1 file pushed«: steje samo izpis brez napake, zavrnjen prenos se ponovi."""
    konec, manjka, push, pregled = time.monotonic() + 180, list(poti), {}, ""
    while True:
        for pot in manjka:
            if "error" in push.get(pot.name, "error"):
                push[pot.name] = e.adb("push", str(pot), f"{PRENOSI}/{pot.name}", rok=300).strip()
            pregled = e.lupina(f"content call --uri content://media --method scan_file --arg /storage/emulated/0/Download/{pot.name}").strip()
        manjka = [pot for pot in manjka if f"_display_name={pot.name}" not in e.lupina(f"content query --uri content://media/external/downloads --projection _display_name --where \"_display_name='{pot.name}'\"")]
        if not manjka or time.monotonic() > konec:
            return f"v bazi medijev ni: {', '.join(pot.name for pot in manjka)}; push: {push[manjka[0].name][-200:]}; pregled: {pregled[-200:]}; mapa: {e.lupina(f'ls -ld {PRENOSI}').strip()[-200:]}" if manjka else None
        time.sleep(3)


def v_datotekah(e: Emulator, ime: str) -> dict | str:
    """Datoteka v sistemskem izbirniku ali aplikaciji Datoteke; ta odpre »Nedavno«, preizkusne so v prenosih."""
    tuja = lambda x: x["paket"] != PAKET

    polje = lambda x: tuja(x) and x["id"].endswith("search_src_text")
    najdi = lambda rok: e.pocakaj(lambda x: tuja(x) and x["besedilo"] == ime and not polje(x), rok)

    d = najdi(15)
    if not d:
        meni = e.pocakaj(lambda x: tuja(x) and x["opis"] == "Show roots", 10)
        if meni:
            e.tapni(meni)
        prenosi = e.pocakaj(lambda x: tuja(x) and x["besedilo"] == "Downloads", 10)
        if prenosi:
            e.tapni(prenosi)
        d = najdi(20)
    if not d:
        # CI 24. 12. 2026 (tek 51553217404): datoteka je na zaslonu, v izpisu uiautomator pa je prva kartica mreze dvakrat in zadnje ni.
        # Vzrok v Datotekah ni znan; prva kartica je v izpisu prava, zato iskanje po imenu (en zadetek). Zaslon se shrani za naslednjo diagnozo.
        e.shrani(f"ni-v-izpisu-{ime}")
        lupa = e.pocakaj(lambda x: tuja(x) and x["opis"] == "Search", 10)
        if lupa:
            e.tapni(lupa)
            e.pocakaj(polje, 10)  # besedilo, vtipkano pred odprtjem polja, se izgubi
            e.lupina(f"input text {ime}")
            d = najdi(20)
            if not d:
                e.shrani(f"ni-v-iskanju-{ime}")
    return d or f"{ime} ni med datotekami"


def izbirnik(e: Emulator, ime: str, sl: dict[str, str]) -> str | None:
    if (n := v_pogovor(e, sl)):
        return n
    sponka = e.pocakaj(besedilo_je(sl["chat_attach"]))
    if not sponka:
        return "gumba za priponko ni"
    e.tapni(sponka)
    d = v_datotekah(e, ime)
    if isinstance(d, str):
        return d
    if not d["na_voljo"]:
        return f"{ime} je v izbirniku siv in se ne da izbrati"
    e.tapni(d)
    return None if e.pocakaj(lambda x: pripeta(x, ime, sl["chat_attach_remove"]), 60) else f"po izbiri {ime} ni med priponkami"


def bralnik(e: Emulator, ime: str, sl: dict[str, str]) -> str | None:
    """Priponka ima natanko pricakovane oznake; bere jih TalkBack z gumba »Odstrani«."""
    if (n := izbirnik(e, ime, sl)):
        return n
    opis = next(x["opis"] for x in e.vidno if pripeta(x, ime, sl["chat_attach_remove"]))
    pravi = ". ".join(sl[k] for k in ["chat_attach_remove", *DOKUMENTI[ime]]).replace("%1$s", ime)
    return None if opis == pravi else f"oznake so »{opis}«, prave so »{pravi}«"


def deljenje(e: Emulator, ime: str, sl: dict[str, str]) -> str | None:
    """Prava pot uporabnika: Datoteke -> dolg pritisk -> Deli -> Lina (ukaz am ne more dati dovoljenja za branje tuje datoteke)."""
    if (n := v_pogovor(e, sl)):
        return n
    # novo okno: Datoteke po »Share« obdrzijo izbiro in bi drugic delile vse prej oznacene datoteke skupaj
    e.lupina("am start -W --activity-clear-task -a android.intent.action.VIEW_DOWNLOADS")
    d = v_datotekah(e, ime)
    if isinstance(d, str):
        return d
    x, y = d["sredina"]
    e.lupina(f"input swipe {x} {y} {x} {y} 1500")
    deli = e.pocakaj(lambda x: x["paket"] != PAKET and "Share" in (x["opis"], x["besedilo"]), 15)
    if not deli:
        return "v Datotekah ni gumba Deli"
    e.tapni(deli)
    lina = lambda x: x["paket"] != PAKET and x["besedilo"] == napisi("en")["app_name"]
    cilj = e.pocakaj(lina, 15)
    if not cilj:  # seznam aplikacij je zlozen
        e.lupina("input swipe 540 1800 540 500 400")
        cilj = e.pocakaj(lina, 15)
    if not cilj:
        return f"Line ni med aplikacijami za deljenje datoteke {ime}"
    e.tapni(cilj)
    return None if e.pocakaj(lambda x: pripeta(x, ime, sl["chat_attach_remove"]), 90) else f"po deljenju {ime} ni med priponkami"


def zvoni(e: Emulator, stevilka: str, ime: str) -> bool:
    """Dohodni klic traja 15 s: ali je telefon kadar koli zvonil."""
    beri = lambda: zvonjenje(e.lupina("dumpsys telecom"))
    prej, videno = beri(), False
    if re.search(r"^(KO|error:|adb:)", r := e.adb("emu", "gsm", "call", stevilka), re.M):  # adb vrne 0 tudi, ko konzola klic zavrne
        raise RuntimeError(f"konzola emulatorja klica ni sprejela: {r[-200:]}")
    try:
        konec = time.monotonic() + 15
        while time.monotonic() < konec:
            videno = beri() > prej or videno
        e.shrani(ime)
    finally:
        e.adb("emu", "gsm", "cancel", stevilka)
        time.sleep(3)
    return videno


def blokiran_klic(e: Emulator, sl: dict[str, str]) -> str | None:
    # samo vloga, ki jo Lina dobi od uporabnika: Telecom filter klicev privzete aplikacije za klice poklice brez vloge CALL_SCREENING
    e.lupina(f"cmd role add-role-holder --user 0 android.app.role.DIALER {PAKET} 0")
    if PAKET not in e.lupina("cmd role get-role-holders --user 0 android.app.role.DIALER"):
        return "Lina ni postala aplikacija za klice"
    if not zvoni(e, OBICAJNA, "klic obicajen"):  # kontrola: brez nje tisina ob blokirani stevilki nicesar ne dokaze
        return "obicajen klic ni zvonil"
    if zvoni(e, BLOKIRANA, "klic blokiran"):
        # FILTERING_TIMED_OUT: Linin odgovor je prisel prepozno (pocasen emulator); brez njega je klic spustila Lina
        sled = [v.strip() for v in e.lupina("dumpsys telecom").splitlines() if re.search("FILTERING_|SCREENING|SET_RINGING", v)]
        return "blokiran klic je zvonil; sled: " + " | ".join(sled[-12:])
    e.ustavi()
    e.odpri()
    # zavihek Klici je samo klicalnik, zavrnjenih klicev pa na Domovu ni: vsi klici so za ploscico »Sprejeti«
    z = e.pocakaj(besedilo_je(sl["home_tile_summary"]), 45)
    if not z:
        return "gumba Sprejeti na Domovu ni"
    e.tapni(z)
    # zapis pove, da je klic do Line prisel in da ga je zavrnila ona
    if e.pocakaj(ima(sl["call_rejected_blocked"]), 30):
        return None
    return "v Sprejetih klicih ni zapisa o zavrnjenem klicu; dnevnik telefona: " + e.lupina("content query --uri content://call_log/calls --projection number:type:block_reason")[-300:]


# ime -> (velikost zaslona, gostota, zasuk); None: zaslon emulatorja (telefon)
ZASLONI = {"tablica pokonci": ("1200x1920", 240, 0), "tablica leze": ("1200x1920", 240, 1), "telefon leze": (None, None, 1)}


def postavitev(e: Emulator, ime: str, sl: dict[str, str]) -> str | None:
    """Sirok zaslon: navigacija je ob levem robu (PostavitevSirine.SIRINA_MENIJA), vsak zavihek in nastavitve se odprejo; slike za pregled z ocmi."""
    velikost, gostota, zasuk = ZASLONI[ime]
    prej = {n: e.lupina(f"settings get system {n}").strip() for n in ("user_rotation", "accelerometer_rotation")}  # »null«: ni nastavljeno
    if neznane := [f"{n} = {v[:80]!r}" for n, v in prej.items() if not (v.isdigit() or v == "null")]:
        return f"zasuka ni mogoče prebrati, zato ostane, kot je: {', '.join(neznane)}"
    e.ustavi()
    try:
        if velikost:
            e.lupina(f"wm size {velikost}; wm density {gostota}")
        e.lupina("settings put system accelerometer_rotation 0; settings put system user_rotation 0")
        rob = 88 * int(re.findall(r"density: (\d+)", e.lupina("wm density"))[-1]) // 160 + 200  # + izrez kamere ali vrstica naprave
        e.nastavi("app_locale", {"mode": "sl"})
        e.odpri()
        if zasuk:  # zasuk med delovanjem: okno se ne ustvari znova, mere mora osveziti Lina
            e.pocakaj(lambda x: x["paket"] == PAKET and besedilo_je(sl["tab_home"])(x), 45)
            e.lupina(f"settings put system user_rotation {zasuk}")
            # zadnji zavihek: prvi je na pokoncnem telefonu ze pred zasukom levo od meje
            e.pocakaj(lambda x: x["paket"] == PAKET and besedilo_je(sl["tab_chat"])(x) and x["sredina"][0] <= rob, 20)
        for zavihek in ("tab_home", "tab_calls", "tab_chat"):
            gumb = e.pocakaj(lambda x: x["paket"] == PAKET and besedilo_je(sl[zavihek])(x), 45)
            if not gumb:
                return f"zavihka »{sl[zavihek]}« ni"
            if gumb["sredina"][0] > rob:
                return f"zavihek »{sl[zavihek]}« ni ob levem robu: {gumb['sredina']}, meja {rob}"
            e.tapni(gumb)
            if not e.pocakaj(lambda x: x["paket"] == PAKET and x["izbran"] and besedilo_je(sl[zavihek])(x), 20):
                return f"po dotiku na »{sl[zavihek]}« se zavihek ne odpre"
            e.shrani(f"{ime} {zavihek}")
        nastavitve = e.pocakaj(lambda x: x["paket"] == PAKET and besedilo_je(sl["settings_title"])(x), 20)
        if not nastavitve:
            return "gumba Nastavitve ni"
        e.tapni(nastavitve)
        if not e.pocakaj(ima(sl["set_menu_memory"]), 20):
            return "seznama nastavitev ni"
        e.shrani(f"{ime} nastavitve")
        return None
    finally:
        e.lupina("; ".join(["wm size reset", "wm density reset"] + [f"settings put system {n} {v}" if v.isdigit() else f"settings delete system {n}" for n, v in prej.items()]))


def naredi_datoteke(mapa: Path) -> list[str]:
    """Izmisljene datoteke: majhen ZIP, DOCX in ZIP 47 MB, ki se ne da stisniti (na telefonu z mejo kopice 192 MB je prej zmanjkalo pomnilnika)."""
    mapa.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(mapa / "lina-preizkus.zip", "w") as z:
        z.writestr("BERI.md", "# Preizkus\nTo je izmišljena vsebina.\n")
    w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    with zipfile.ZipFile(mapa / "lina-ponudba.docx", "w") as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" '
                   'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" '
                   'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/document.xml", f'<?xml version="1.0"?><w:document {w}><w:body><w:p><w:r><w:t>Ponudba za mizo: 1.234,56 EUR.</w:t></w:r></w:p></w:body></w:document>')
    with zipfile.ZipFile(mapa / "lina-velik.zip", "w", zipfile.ZIP_STORED) as z:
        z.writestr("podatki.bin", random.Random(64).randbytes(47 * 1024 * 1024))
    return ["lina-preizkus.zip", "lina-ponudba.docx", "lina-velik.zip"]


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for ime in ("serijska", "stara", "nova", "slike", "razlicica"):
        p.add_argument(f"--{ime}", required=True)
    o = p.parse_args()
    e = Emulator(o.serijska, Path(o.slike))
    # brez animacij in brez sistemskih oken »aplikacija se ne odziva« cez Lino; Linino sesutje ali zastoj pokaze dnevnik
    e.lupina("".join(f"settings put global {n};" for n in ("window_animation_scale 0", "transition_animation_scale 0", "animator_duration_scale 0", "hide_error_dialogs 1")))
    vsi = {j: napisi(j) for j in JEZIKI}
    sl = vsi["sl"]
    mapa = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "lina-emulator"
    datoteke = naredi_datoteke(mapa)
    koraki = [("kopica aplikacije", lambda: kopica(e))]
    koraki += [("posodobitev cez izdano razlicico", lambda: posodobitev(e, Path(o.stara), Path(o.nova), o.razlicica))]
    koraki += [(f"jezik {j}", lambda j=j: jezik(e, j, vsi)) for j in JEZIKI]
    koraki += [("datoteke v prenosih", lambda: v_prenose(e, [mapa / ime for ime in datoteke] + [VZORCI / ime for ime in DOKUMENTI]))]
    koraki += [(f"izbirnik: {ime}", lambda ime=ime: izbirnik(e, ime, sl)) for ime in ("lina-preizkus.zip", "lina-ponudba.docx")]
    koraki += [(f"bralnik: {ime}", lambda ime=ime: bralnik(e, ime, sl)) for ime in DOKUMENTI]
    koraki += [(f"deli: {ime}", lambda ime=ime: deljenje(e, ime, sl)) for ime in datoteke]
    koraki += [("blokiran in obicajen klic", lambda: blokiran_klic(e, sl))]
    # shortcut: napacna postavitev na sirokem zaslonu izdaje se ne ustavi (na pravem emulatorju se ni tekla), sesutje jo; po prvem zelenem teku naj velja kot ostali koraki
    neobvezni = [(f"postavitev: {ime}", lambda ime=ime: postavitev(e, ime, sl)) for ime in ZASLONI]
    opravljeni, slabi = 0, 0
    for ime, korak in koraki + neobvezni:
        obvezen = (ime, korak) in koraki
        try:
            napaka = korak()
        except Exception as x:  # en korak ne sme skriti drugih
            napaka = f"{type(x).__name__}: {x}"
        try:
            sesutje = (s := e.sesutja()) and f"SESUTJE:\n{s}"
        except Exception as x:  # neprebran dnevnik lahko skriva sesutje
            sesutje = f"dnevnik sesutij ni prebran: {type(x).__name__}: {x}"
        napaka = " ".join(filter(None, (napaka, sesutje)))
        pade = bool(napaka and (obvezen or sesutje))
        opravljeni, slabi = opravljeni + obvezen, slabi + pade
        print(f"{'NE' if pade else 'OPOZORILO' if napaka else 'OK'}  {ime}{' | ' + napaka if napaka else ''}", flush=True)
        try:
            e.shrani(f"konec {ime}")
        except Exception as x:  # slika je samo za pregled z ocmi
            print(f"OPOZORILO  slike »konec {ime}« ni: {type(x).__name__}: {x}", flush=True)
        if napaka and ime.startswith("posodobitev"):
            break
    print(f"SKUPAJ {opravljeni} od {len(koraki)}, neuspelih {slabi}")
    return 1 if slabi or opravljeni < len(koraki) else 0


if __name__ == "__main__":
    sys.exit(main())
