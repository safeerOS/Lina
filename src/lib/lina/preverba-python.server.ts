/**
 * Preverba datoteke .py, ki jo je Lina pravkar zapisala: pogoste napake pri funkcijah (zamisel: ucno gradivo »Functions in Python
 * Explained«, brez navedene licence, prebrano 17. 12. 2026; koda je nasa). Datoteka se samo razcleni (ast), NIKOLI ne izvede.
 * Najdba ni napaka orodja: zapis je uspel, opomba gre modelu, da jo popravi.
 */
import { execFile } from "node:child_process";

const ROK_MS = 5_000;

const SKRIPTA = String.raw`
import ast, sys
with open(sys.argv[1], "rb") as f:
    vir = f.read(1_000_001)
if len(vir) > 1_000_000:
    print("preskoceno, datoteka je prevelika")
    sys.exit(0)
try:
    drevo = ast.parse(vir)
except SyntaxError as e:
    print(f"vrstica {e.lineno or 1}: Python {sys.version_info[0]}.{sys.version_info[1]} javi napacno skladnjo ({e.msg}); prezri samo, ce je datoteka predloga ali za drugo razlicico Pythona")
    sys.exit(0)
except (ValueError, RecursionError, MemoryError):
    print("preskoceno, datoteke ni mogoce razcleniti")
    sys.exit(0)
FUNKCIJA = (ast.FunctionDef, ast.AsyncFunctionDef)
najdbe = []
def dodaj(v, b):
    najdbe.append((v.lineno, b))
def lastna(telo):
    # vozlisca funkcije brez vgnezdenih funkcij, lambd in razredov
    sklad = list(telo)
    while sklad:
        x = sklad.pop()
        yield x
        if not isinstance(x, FUNKCIJA + (ast.Lambda, ast.ClassDef)):
            sklad.extend(ast.iter_child_nodes(x))
def spremenljiva(d):
    return isinstance(d, (ast.List, ast.Dict, ast.Set, ast.ListComp, ast.DictComp, ast.SetComp)) or (
        isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id in ("list", "dict", "set"))
for x in ast.walk(drevo):
    if isinstance(x, FUNKCIJA + (ast.Lambda,)):
        a = x.args
        polozajni = a.posonlyargs + a.args
        pari = list(zip(polozajni[len(polozajni) - len(a.defaults):], a.defaults)) + list(zip(a.kwonlyargs, a.kw_defaults))
        for arg, d in pari:
            # _ime={} je ustaljen namerni predpomnilnik
            if d is not None and not arg.arg.startswith("_") and spremenljiva(d):
                dodaj(d, "privzeta vrednost je skupna vsem klicem; uporabi None in jo ustvari v funkciji")
    for polje in ("body", "orelse", "finalbody"):
        blok = getattr(x, polje, None)
        if isinstance(blok, list):
            for a, b in zip(blok, blok[1:]):
                if isinstance(a, (ast.Return, ast.Raise, ast.Break, ast.Continue)):
                    # prazen yield za return je namerna oblika praznega generatorja
                    if not (isinstance(b, ast.Expr) and isinstance(b.value, (ast.Yield, ast.YieldFrom))):
                        dodaj(b, "koda za return, raise, break ali continue se nikoli ne izvede")
for x in ast.walk(drevo):
    if isinstance(x, ast.Call) and isinstance(x.func, ast.Name) and x.func.id in ("eval", "exec") and x.args and not isinstance(x.args[0], ast.Constant):
        dodaj(x, f"{x.func.id} izvede poljubno kodo, tudi s praznimi __builtins__; preveri, da vnos ni nezaupen (za podatke ast.literal_eval)")
# imena, ki so v celi datoteki dolocena natanko enkrat, in to kot navadna funkcija na vrhu
dolocena = {}
for x in ast.walk(drevo):
    if isinstance(x, FUNKCIJA + (ast.ClassDef,)):
        ime = [x.name]
    elif isinstance(x, ast.Name) and not isinstance(x.ctx, ast.Load):
        ime = [x.id]
    elif isinstance(x, ast.arg):
        ime = [x.arg]
    elif isinstance(x, ast.alias):
        ime = [x.asname or x.name.split(".")[0]]
    elif type(x).__name__ in ("ExceptHandler", "MatchAs", "MatchStar"):
        ime = [x.name]
    elif type(x).__name__ == "MatchMapping":
        ime = [x.rest]
    else:
        ime = []
    for i in ime:
        dolocena[i] = dolocena.get(i, 0) + 1
funkcije = {f.name: f for f in drevo.body if isinstance(f, ast.FunctionDef) and not f.decorator_list and dolocena[f.name] == 1}
def samo_izpise(f):
    v = list(lastna(f.body))
    vraca = any((isinstance(x, ast.Return) and x.value is not None) or isinstance(x, (ast.Yield, ast.YieldFrom)) for x in v)
    izpis = any(isinstance(x, ast.Call) and isinstance(x.func, ast.Name) and x.func.id == "print" for x in v)
    return izpis and not vraca
for x in ast.walk(drevo):
    if isinstance(x, ast.Expr) and isinstance(x.value, ast.Name) and x.value.id in funkcije:
        dodaj(x, f"funkcija {x.value.id} ni poklicana, manjkajo oklepaji")
    if isinstance(x, (ast.Assign, ast.AnnAssign)) and isinstance(x.value, ast.Call) and isinstance(x.value.func, ast.Name):
        f = funkcije.get(x.value.func.id)
        if f is not None and samo_izpise(f):
            dodaj(x, f"funkcija {f.name} rezultat samo izpise, shranjena vrednost je None; uporabi return")
for v, b in sorted(set(najdbe))[:10]:
    print(f"vrstica {v}: {b}")
`;

/** Opomba k izidu zapisa; prazno, ce ni najdb. Brez Pythona to pove, ker »brez opombe« ne sme pomeniti »preverjeno«. */
export function preveriPython(pot: string, program = process.platform === "win32" ? "python" : "python3"): Promise<string> {
  return new Promise((r) => {
    execFile(program, ["-I", "-c", SKRIPTA, pot], { env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}) }, timeout: ROK_MS, maxBuffer: 64 * 1024, windowsHide: true }, (napaka, izpis) => {
      if (napaka) return r(" Python preverba ni bila izvedena.");
      const najdbe = izpis.trim();
      r(najdbe ? `\nPREVERBA PYTHON (popravi resnicne napake, namerno kodo pusti):\n${najdbe}` : "");
    });
  });
}

/** Pot iz izida orodij uredi_kodo in zapisi_datoteko (razresena, dejansko zapisana). */
export const zapisanPython = (orodje: string, rezultat: string): string | null =>
  orodje === "uredi_kodo" || orodje === "zapisi_datoteko" ? (/^(?:Zapisano|Prepisano|Koda uspesno posodobljena): (.+\.py) \(/.exec(rezultat)?.[1] ?? null) : null;
