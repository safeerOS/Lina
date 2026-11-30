"""NALOGA-98c: vrstica stanja na prvem zaslonu se osvezuje vsakih 1,5 s, a shrambe in sistem bere izven glavne niti."""
import pathlib
import re

KOT = pathlib.Path(__file__).resolve().parents[1] / "app/src/main/kotlin/si/safeer/lina"


def _telo(s: str, zacetek: str) -> str:
    """Telo bloka od `zacetek` do ustrezne zaklepaje."""
    i = s.index(zacetek)
    j = s.index("{", i)
    globina = 0
    for k in range(j, len(s)):
        globina += {"{": 1, "}": -1}.get(s[k], 0)
        if globina == 0:
            return s[j:k + 1]
    raise AssertionError(zacetek)


def test_ticker_ne_bere_shramb_na_glavni_niti():
    s = (KOT / "DialerActivity.kt").read_text(encoding="utf-8")
    ticker = _telo(s, "private val ticker = object : Runnable")
    # Branje (Keystore prek jePripravljena, RoleManager) gre na bralnik; na glavni niti samo izris prebranega stanja.
    assert "bralnikStanja.execute" in ticker
    assert re.search(r"preberiStanjeVrstice\(\)", ticker.split("bralnikStanja.execute", 1)[1])
    assert "renderConnection()" not in ticker
    assert "renderConnection(stanje)" in ticker.split("runOnUiThread", 1)[1]


def test_star_izid_ne_tece_po_pavzi_in_ne_prepise_svezjega():
    s = (KOT / "DialerActivity.kt").read_text(encoding="utf-8")
    ticker = _telo(s, "private val ticker = object : Runnable")
    na_glavni = _telo(ticker, "runOnUiThread")
    # Naslednji krog se nacrtuje samo na glavni niti in sele po preverbi roda in zivosti Activity (sicer dve zanki po pavzi).
    preverba = na_glavni.index("if (rod != tikRod || isFinishing || isDestroyed) return@runOnUiThread")
    assert preverba < na_glavni.index("handler.postDelayed(this, 1_500)")
    assert ticker.count("handler.postDelayed") == 1
    assert "izris == izrisRod" in na_glavni
    assert "tikRod++" in _telo(s, "override fun onPause()")
    assert "tikRod++" in _telo(s, "override fun onResume()")
    assert "bralnikStanja.shutdown()" in _telo(s, "override fun onDestroy()")
    assert "izrisRod++" in _telo(s, "private fun renderConnection()")


def test_bralnik_ne_pise_nastavitev():
    """GatewayConfigStore.load() ob praznem deviceId pise; zato ostane na glavni niti (slepi pregled 98c)."""
    s = (KOT / "DialerActivity.kt").read_text(encoding="utf-8")
    branje = s[s.index("private fun preberiStanjeVrstice()"):s.index("private fun renderConnection(")]
    assert "TajnicaZdravje.skupno(this)" in branje and "configStore.load()" not in branje
    assert "@Volatile var prehod" in (KOT / "telecom/LokalniPrehodUpravljalnik.kt").read_text(encoding="utf-8")


def test_izris_zapise_samo_spremembe():
    s = (KOT / "DialerActivity.kt").read_text(encoding="utf-8")
    izris = _telo(s, "private fun renderConnection(s: StanjeVrstice)")
    # Naloga113bZdravjeTest bere PRVO »private fun renderConnection(« in v njej isce vse veje Vrstica: funkcija z vejami mora biti prva.
    assert s.index("private fun renderConnection(s: StanjeVrstice)") == s.index("private fun renderConnection(")
    assert "if (connectionText.text.toString() != text) connectionText.text = text" in izris
    assert "defaultColor != barva.defaultColor" in izris
    # V izrisu ni vec branja shramb ali sistema.
    for klic in ("jePripravljena(", "isRoleHeld(", "TajnicaZdravje."):
        assert klic not in izris, klic
