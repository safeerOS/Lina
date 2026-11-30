"""NALOGA-114b: najdbe CodeRabbit na 114a v kodi app/ (ta se lokalno ne prevaja; preverba izvorne kode).

Zagon: python3 -m pytest -q -p no:cacheprovider openline/android/tests/test_upravljanje_114b.py
"""
import re
from pathlib import Path

A = Path(__file__).resolve().parent.parent / "app" / "src" / "main" / "kotlin" / "si" / "safeer" / "lina" / "asistent"
UPR = (A / "UpravljanjeAplikacijAndroid.kt").read_text(encoding="utf-8")
POG = (A / "LinaPogovorPogled.kt").read_text(encoding="utf-8")


def telo(src, glava):
    """Telo funkcije od glave do prve vrstice z enakim zamikom in }."""
    i = src.index(glava)
    zamik = src[src.rindex("\n", 0, i) + 1:i]
    j = src.index("\n" + zamik + "}", i)
    return src[i:j]


def test_1_ustavi_se_preveri_po_povezavi_in_pred_ukazom():
    t = telo(UPR, "private fun ukaz(")
    p, u, o = t.index("povezava()"), t.find("if (ustavljeno()) return null"), t.index("openStream(")
    assert p < u < o, "Ustavi mora biti preverjen po (ponovni) povezavi in pred openStream"


def test_2_nalagalno_sporocilo_po_identiteti():
    t = telo(POG, "private fun posljiBesedilo(")
    assert "odstraniZadnjo()" not in t, "odstraniZadnjo lahko izbrise porocilo upravljanja namesto nalagalnega sporocila"
    assert "odstrani(nalaganje)" in t
    assert "it === sporocilo" in telo(POG, "private fun odstrani(sporocilo")


def test_3_blokiran_kanal_ustavi_zagon():
    assert "IMPORTANCE_NONE" in telo(UPR, "fun obvestilaDovoljena(c: Context)")
    assert "obvestilaDovoljena(k)" in telo(UPR, "fun zacni()")
    assert "ObvestiloUpravljanja.obvestilaDovoljena(a)" in POG
    assert "areNotificationsEnabled() != true) return nezacet" not in POG


def test_5_opis_dejanja_iz_virov():
    t = telo(UPR, "private fun opisDejanja(")
    assert not re.search(r'"(tap|vnos|odpri|drsi) ', t), "slovenski literal v potrditvi"
    assert "name.lowercase()" not in t, "ime enuma smeri ni prevod"
    for k in ("app_ctrl_act_tap", "app_ctrl_act_input", "app_ctrl_act_open", "app_ctrl_act_scroll", "app_ctrl_dir_up"):
        assert "R.string." + k in t
