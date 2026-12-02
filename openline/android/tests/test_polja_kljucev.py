"""Vnosna polja za kljuce, ustvarjena v kodi, morajo biti fokusabilna z dotikom (lastnik 18. 11. 2026: kljucev ni mogel vpisati)."""
import pathlib
import re

POGLED = pathlib.Path(__file__).resolve().parents[1] / "app/src/main/kotlin/si/safeer/lina/asistent/NastavitveKljuciPogled.kt"


def test_polja_za_kljuce_so_fokusabilna_z_dotikom():
    s = POGLED.read_text(encoding="utf-8")
    bloki = re.findall(r"EditText\(a, null, 0, [^)]*\)\.apply \{(.*?)\n            \}", s, re.S)
    assert bloki, "polje EditText ni najdeno"
    for b in bloki:
        assert "isFocusableInTouchMode = true" in b, "EditText z defStyleAttr 0 mora izrecno nastaviti isFocusableInTouchMode"


RES = pathlib.Path(__file__).resolve().parents[1] / "app/src/main/res"
KOT = pathlib.Path(__file__).resolve().parents[1] / "app/src/main/kotlin/si/safeer/lina"


def test_pot_nazaj_na_asistenta_po_vnosu_kljucev():
    """Lastnik 19. 11. 2026: po vnosu kljucev Brave/TinyFish ni bilo enostavne poti nazaj na Asistenta (tipkovnica zakrije navigacijo)."""
    # besedilo gumba v vseh jezikih, ki jih aplikacija ima
    for mapa in ("values", "values-sl", "values-de", "values-es", "values-fr", "values-it"):
        assert 'name="assistant_back"' in (RES / mapa / "strings.xml").read_text(encoding="utf-8"), mapa
    # gumb na koncu nastavitev
    assert "@+id/assistantBackToAssistant" in (RES / "layout/activity_dialer.xml").read_text(encoding="utf-8")
    # samo en gumb (spodaj; lastnik 19. 11. 2026), ne pod vsakim kljucem; tipkovnica se po uspesnem shranjevanju zapre
    op = POGLED.read_text(encoding="utf-8")
    assert "assistant_back" not in op, "gumb Nazaj je samo en, na koncu nastavitev"
    assert "hideSoftInputFromWindow" in op, "tipkovnica se mora po uspesnem shranjevanju zapreti"
    # gumb vodi nazaj na zavihek, iz katerega so bile odprte Nastavitve
    # naloga 36: od 8b4cf78 (22. 11.) je za lambdo vejica (drugi argument), vedenje je isto
    assert re.search(r"nazaj = \{ showTab\(zavihekPred\) \}", (KOT / "DialerActivity.kt").read_text(encoding="utf-8"))
    sp = (KOT / "asistent/LinaPogovorPogled.kt").read_text(encoding="utf-8")
    assert "assistantBackToAssistant" in sp and "nazaj()" in sp


def test_pozabi_racunalnik_ne_zbrise_kljucev():
    """Lastnik 19. 11. 2026: kljuci Brave/TinyFish so izginili. AsistentShramba hrani seznanitev v isti datoteki kot tajnopise kljucev."""
    sh = (KOT / "asistent/AsistentShramba.kt").read_text(encoding="utf-8")
    # naloga 34 (slepi pregled): prej je regex iskal samo »Boolean =«, telo je blok »{« - preizkus ni nasel nicesar in ni varoval
    telo = re.search(r"fun pozabi\(context: Context\): Boolean [={](.*?)\n\n|fun pozabi\(context: Context\): Boolean [={](.*)$", sh, re.S)
    assert telo, "funkcija pozabi ni najdena"
    koda = telo.group(0)
    # clear() sme samo na loceni datoteki CAKAJOCA (shranjena naloga), nikoli na lina_asistent
    assert all("CAKAJOCA" in v for v in koda.splitlines() if ".clear()" in v), "clear() bi zbrisal tudi tajnopise kljucev v isti datoteki"
    for k in ("naslov", "vrata", "odtis"):
        assert f'.remove("{k}")' in koda, k
    # datoteka nastavitev je ista kot pri kljucih: razlog za prepoved clear()
    assert 'PREFS = "lina_asistent"' in sh
    assert 'SHRAMBA = "lina_asistent"' in (KOT / "asistent/SamostojniAndroid.kt").read_text(encoding="utf-8")


def _potomci_z_id(id_):
    """Ids vseh pogledov znotraj elementa z danim id v postavitvi (lastnik 19. 11. 2026)."""
    import xml.etree.ElementTree as ET
    ns = "{http://schemas.android.com/apk/res/android}id"
    koren = ET.parse(RES / "layout/activity_dialer.xml").getroot()
    for e in koren.iter():
        if e.get(ns) == "@+id/" + id_:
            return {x.get(ns, "").replace("@+id/", "") for x in e.iter()}
    raise AssertionError("ni elementa " + id_)


def test_zavihek_lina_je_pogovor_kljuci_so_v_nastavitvah():
    """Lastnik 19. 11. 2026: v zavihku Lina mora biti pogovor z Lino, vnos kljucev pa v Nastavitvah (ne pod Lino)."""
    lina = _potomci_z_id("tabLina")
    assert "assistantChatBlock" in lina, "pogovor je v zavihku Lina"
    # naloga 36: od prenove 22. 11. (e2b9d7d, pripeto polje kot v klepetu) sta vnos in gumb v assistantComposer zunaj zavihka,
    # viden samo v zavihku Lina
    assert {"assistantChatInput", "assistantChatSend"} <= _potomci_z_id("assistantComposer")
    assert "val viden = zavihekZdaj == Zavihek.LINA" in (KOT / "DialerActivity.kt").read_text(encoding="utf-8")
    assert not ({"assistantKeyInput", "assistantToolsList", "assistantSetupPanel"} & lina), "kljuci niso pod Lino"
    nast = _potomci_z_id("tabSettings")
    assert {"assistantSetupPanel", "assistantKeyInput", "assistantToolsList", "saveLinaButton", "assistantBackToAssistant"} <= nast
    assert "assistantChatBlock" not in nast
    assert "assistantProviderRow" in nast, "izbira ponudnika je del Nastavitev > Kljuci (lastnik 19. 11. 2026)"
    # Nastavitve so v spodnji navigaciji namesto zavihka Asistent (lastnik 19. 11. 2026)
    lay = (RES / "layout/activity_dialer.xml").read_text(encoding="utf-8")
    assert "@+id/navSettings" in lay and "navAssistant" not in lay
    dej = (KOT / "DialerActivity.kt").read_text(encoding="utf-8")
    assert "Zavihek.NASTAVITVE to findViewById<Button>(R.id.navSettings)" in dej
    assert "for ((z, b) in navButtons) b.setOnClickListener { showTab(z) }" in dej, "vsak gumb navigacije odpre svoj zavihek"
    assert "showTab(Zavihek.NASTAVITVE)" in dej.split("private fun odpriNastavitveKljucev()")[1].split("}")[0]


def test_nova_besedila_v_vseh_jezikih():
    for mapa in ("values", "values-sl", "values-de", "values-es", "values-fr", "values-it"):
        x = (RES / mapa / "strings.xml").read_text(encoding="utf-8")
        for k in ("settings_title", "lina_chat_title", "assistant_providers_note", "assistant_provider_ready_fmt",
                  "assistant_provider_missing_fmt", "assistant_key_provider_fmt"):
            assert f'name="{k}"' in x, (mapa, k)
        assert "(zavihek Lina)" not in x and "(Lina tab)" not in x, mapa


def test_vsa_polja_z_defstyleattr_0_v_app_so_fokusabilna():
    """Naloga 36: isto pravilo kot zgoraj za VSA polja v app (nov zaslon kljucev na napravah ga je zgresil, ker je preizkus bral eno datoteko)."""
    manjka = []
    for p in sorted(KOT.rglob("*.kt")):
        s = p.read_text(encoding="utf-8")
        for m in re.finditer(r"EditText\([^,()]+, null, 0[,)][^{\n]*\{", s):
            d, j = 1, m.end()
            while d and j < len(s):
                d += {"{": 1, "}": -1}.get(s[j], 0)
                j += 1
            if "isFocusableInTouchMode = true" not in s[m.end():j]:
                manjka.append(f"{p.relative_to(KOT)}:{s.count(chr(10), 0, m.start()) + 1}")
    assert not manjka, "EditText brez isFocusableInTouchMode: " + ", ".join(manjka)
