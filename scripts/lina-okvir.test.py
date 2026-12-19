"""Preizkus scripts/lina-okvir.py: napacni argumenti se zavrnejo brez okna (koda 2); okvir ne traja vec kot 5 s."""
import subprocess, sys, pathlib
P = pathlib.Path(__file__).with_name("lina-okvir.py")
assert P.is_file(), "manjka lina-okvir.py"
S = str(P)
for args in ([], ["1", "2", "3"], ["a", "1", "1", "1", "100"], ["1", "1", "0", "5", "100"], ["1", "1", "5", "5", "60000"], ["0", "0", "40000", "5", "100"]):
    r = subprocess.run([sys.executable, "-I", S, *args], capture_output=True, timeout=10, env={})
    assert r.returncode == 2, (args, r.returncode)
print("ok")
