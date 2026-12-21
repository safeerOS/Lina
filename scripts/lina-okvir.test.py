"""Preizkus scripts/lina-okvir.py: napacni argumenti se zavrnejo brez okna (koda 2); okvir ne traja vec kot 5 s."""
import subprocess, sys, pathlib
P = pathlib.Path(__file__).with_name("lina-okvir.py")
assert P.is_file(), "manjka lina-okvir.py"
S = str(P)
for args in ([], ["1", "2", "3"], ["a", "1", "1", "1", "100"], ["1", "1", "0", "5", "100"], ["1", "1", "5", "5", "60000"], ["0", "0", "40000", "5", "100"]):
    r = subprocess.run([sys.executable, "-I", S, *args], capture_output=True, timeout=10, env={})
    assert r.returncode == 2, (args, r.returncode)
print("ok")

# 19. 12. 2026: paket deb gradi electron-builder po lupina/package.json; brez vnosa bi okvir v nameščeni Lini tiho izostal
import json
PKG = json.loads(P.parent.parent.joinpath("lupina", "package.json").read_text())
assert {"from": "../scripts/lina-okvir.py", "to": "lina/lina-okvir.py"} in PKG["build"]["extraResources"], "lina-okvir.py ni v paketu deb"
print("ok paket")

# pregled lastnikovega pregledovalca 19. 12. (0.2.54, najdba 1): x in y omejena, okno ne vzame fokusa in ne ujame klika
for args in (["-20000", "1", "5", "5", "100"], ["1", "200000", "5", "5", "100"]):
    r = subprocess.run([sys.executable, "-I", S, *args], capture_output=True, timeout=10, env={})
    assert r.returncode == 2, (args, r.returncode)
V = P.read_text()
for nujno in ("o.set_focus_on_map(False)", "o.set_keep_above(True)", "input_shape_combine_region(cairo.Region(), 0, 0)"):
    assert nujno in V, nujno
print("ok fokus")

# celoten pregled 0.2.55, najdba 1: brez python3-gi-cairo prepustnost ne sme pasti z izpisom napake (koda 3, zanka dela naprej)
assert "try:\n            o.get_window().input_shape_combine_region" in V, "input_shape ni v try"
print("ok cairo")

# L5 (0.2.64): neobvezen napis - ociscen, omejen; lega nad okvirjem, ob vrhu pod njim, nikoli cez cilj
import importlib.util
spec = importlib.util.spec_from_file_location("okvir", S)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
assert m.ocisti("Kliknem\n\x1b[31m  Shrani\u202e") == "Kliknem [31m Shrani", repr(m.ocisti("Kliknem\n\x1b[31m  Shrani\u202e"))
assert len(m.ocisti("a" * 500)) == 60
zaslon = (1920, 1080)
def prekriva(l, c): return l[0] < c[0] + c[2] and c[0] < l[0] + l[2] and l[1] < c[1] + c[3] and c[1] < l[1] + l[3]
for cilj in ((500, 500, 80, 30), (0, 0, 80, 30), (1900, 1050, 20, 30), (10, 5, 1900, 1000), (0, 2, 1920, 900)):
    lega = m.lega_napisa(cilj, (200, 24), zaslon)
    assert lega, cilj
    x, y = lega
    assert 0 <= x <= 1920 - 200 and 0 <= y <= 1080 - 24, (cilj, lega)
    assert not prekriva((x, y, 200, 24), cilj), (cilj, lega)
assert m.lega_napisa((0, 0, 1920, 1080), (200, 24), zaslon) is None, "ni prostora = brez napisa"
assert m.lega_napisa((500, 500, 80, 30), (200, 24), zaslon)[1] < 500, "privzeto nad ciljem"
assert "set_text(napis)" in V and "set_markup" not in V, "ime elementa je nezaupano: brez oznak"
r = subprocess.run([sys.executable, "-I", S, "1", "1", "5", "5", "100", "napis", "odvec"], capture_output=True, timeout=10, env={})
assert r.returncode == 2, r.returncode
print("ok napis")
