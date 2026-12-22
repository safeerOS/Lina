"""PRAVI scripts/lina-atspi.py nad laznim vodilom D-Bus (drevo iz datoteke JSON): brez zivega vodila, zaslona in GTK.
Raba (samo preizkusi, zanka-veriga-0264.test.ts): laz-atspi.py <drevo.json> <ukaz> <argument JSON>
Drevo: {"<pot>": {"vloga", "ime", "opis", "stanja": [...], "otroci": [...], "obseg": [x, y, w, h], "dejanja": [...], "besedilo": str|null}}; koren programa »app«.
Zasnova: neodvisni pregled 22. 12. 2026. Komentarji brez sumnikov.
"""
import importlib.util
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("lina_atspi", Path(__file__).resolve().parent.parent / "lina-atspi.py")
la = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(la)
la.je_safeer_os = lambda pid: False

DAT = sys.argv[1]
D = json.loads(Path(DAT).read_text(encoding="utf8"))
P, BUS, PID = la.POT_PREDPONA, ":1.5", 555
STAN = {"aktivno": 1, "obkljukano": 4, "urejljivo": 7, "omogoceno": 8, "fokus": 12, "vecvrsticno": 17, "obcutljivo": 24, "kaze": 25}
for ime, v in list(D.items()):
    for o in v.get("otroci", []):
        D[o].setdefault("stars", ime)


def shrani():
    Path(DAT).write_text(json.dumps(D, ensure_ascii=False), encoding="utf8")
    return (True,)


def poslji(cilj, pot, vmesnik, metoda, podpis, arg):
    if cilj == la.V_REGISTER:
        return ([(BUS, P + "app")],)
    if cilj == la.V_DBUS:
        return (PID,)
    v = D[pot[len(P):]]
    b = v.get("besedilo")
    if metoda == "GetChildren":
        return ([(BUS, P + o) for o in v.get("otroci", [])],)
    if metoda == "Get":
        return ({"ChildCount": len(v.get("otroci", [])), "Name": v.get("ime", ""), "Description": v.get("opis", ""),
                 "Parent": (BUS, P + v["stars"]) if v.get("stars") else ("", "/org/a11y/atspi/null"), "NActions": len(v.get("dejanja", [])),
                 "CharacterCount": len(b or "")}[arg[1]],)
    if metoda == "GetRole":
        return (la.VLOGE.index(v["vloga"]),)
    if metoda == "GetState":
        biti = [0, 0]
        st = set(v.get("stanja", []))  # »-stanje« = privzetega stanja ni
        for s in ({"omogoceno", "obcutljivo", "kaze"} - {x[1:] for x in st if x[0] == "-"}) | {x for x in st if x[0] != "-"}:
            biti[STAN[s] // 32] |= 1 << (STAN[s] % 32)
        return (biti,)
    if metoda == "GetAttributes":
        return (v.get("atributi", {}),)
    if metoda == "GetExtents":
        return (tuple(v.get("obseg", [0, 0, 0, 0])),)
    if metoda == "GetInterfaces":
        return ([la.V_OBJEKT, la.V_SESTAVINA, *([la.V_DEJANJE] if v.get("dejanja") else []), *([la.V_BESEDILO] if b is not None else []),
                 *([la.V_UREJANJE] if b is not None and "urejljivo" in v.get("stanja", []) else [])],)
    if metoda == "GetName":
        return (v["dejanja"][arg[0]],)
    if metoda == "GetText":
        return ((b or "")[arg[0]:arg[1]],)
    if metoda == "SetTextContents":
        v["besedilo"] = arg[0]
        return shrani()
    if metoda == "InsertText":
        v["besedilo"] = b[:arg[0]] + arg[1] + b[arg[0]:]
        return shrani()
    if metoda == "DeleteText":
        v["besedilo"] = b[:arg[0]] + b[arg[1]:]
        return shrani()
    if metoda == "DoAction":
        return (True,)
    raise RuntimeError(f"{vmesnik}.{metoda}")


la.poslji = poslji
la.UKAZI[sys.argv[2]](la.Dbus, json.loads(sys.argv[3]))
