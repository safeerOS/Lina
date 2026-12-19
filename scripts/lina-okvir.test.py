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
