"""NALOGA-114a: vsak paket iz znanja aplikacij (samostojna/src/main/resources/mika/znanje/*.md, vrstica `paketi:`) mora biti
v <queries> manifesta. Brez tega Android 11+ paket skrije, getApplicationInfo vrze izjemo, UpravljanjeAplikacij.sistemska vrne
false in vsak tap v Nastavitvah, Koledarju in Uri vprasa lastnika (svetovalec, 30. 11. 2026)."""
import re
from pathlib import Path

KOREN = Path(__file__).resolve().parents[1]
MANIFEST = KOREN / "app" / "src" / "main" / "AndroidManifest.xml"
ZNANJE = KOREN / "samostojna" / "src" / "main" / "resources" / "mika" / "znanje"


def paketi_znanja():
    out = set()
    for md in sorted(ZNANJE.glob("*.md")):
        glava = md.read_text(encoding="utf-8").split("---")[1]
        vrstica = next(v for v in glava.splitlines() if v.startswith("paketi:"))
        out |= {p.strip() for p in vrstica.split(":", 1)[1].split(",") if p.strip()}
    return out


def test_znanje_obstaja():
    assert len(list(ZNANJE.glob("*.md"))) == 3
    assert "com.android.settings" in paketi_znanja()


def test_paketi_znanja_so_v_queries():
    m = re.sub(r"<!--.*?-->", "", MANIFEST.read_text(encoding="utf-8"), flags=re.S)
    q = re.search(r"<queries>(.*?)</queries>", m, re.S)
    assert q, "manifest nima <queries>"
    vidni = set(re.findall(r'<package\s+android:name="([^"]+)"', q.group(1)))
    manjka = sorted(paketi_znanja() - vidni)
    assert not manjka, f"paketi znanja brez <queries>: {manjka}"
