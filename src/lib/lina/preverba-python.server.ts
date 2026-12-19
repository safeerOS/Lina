/**
 * Preverba datoteke .py, ki jo je Lina pravkar zapisala: pogoste napake pri funkcijah (zamisel: ucno gradivo »Functions in Python
 * Explained«, brez navedene licence, prebrano 17. 12. 2026; koda je nasa). Datoteka se samo razcleni (ast), NIKOLI ne izvede.
 * Najdba ni napaka orodja: zapis je uspel, opomba gre modelu, da jo popravi.
 */
import { execFile } from "node:child_process";
import { jeWindows } from "./platforma.server.ts";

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
for x in ast.walk(drevo):
    if isinstance(x, ast.ExceptHandler) and (x.type is None or (isinstance(x.type, ast.Name) and x.type.id in ("Exception", "BaseException"))) and all(isinstance(b, ast.Pass) or (isinstance(b, ast.Expr) and isinstance(b.value, ast.Constant) and b.value.value is ...) for b in x.body):
        dodaj(x, "napaka se tiho pogoltne; ujemi samo pricakovano vrsto ali napako vsaj zapisi")
    if isinstance(x, ast.Compare) and any(isinstance(o, (ast.Is, ast.IsNot)) and isinstance(d, ast.Constant) and isinstance(d.value, (str, bytes, int, float)) and not isinstance(d.value, bool) for o, d in zip(x.ops, x.comparators)):
        dodaj(x, "is primerja istost predmeta, ne vrednosti; za nize in stevila uporabi == ali !=")
    if isinstance(x, (ast.For, ast.AsyncFor)) and isinstance(x.iter, ast.Name):
        v = list(lastna(x.body))
        # break ali return takoj po spremembi je pravilna oblika
        if not any(isinstance(y, (ast.Break, ast.Return)) for y in v):
            for y in v:
                klic = isinstance(y, ast.Call) and isinstance(y.func, ast.Attribute) and isinstance(y.func.value, ast.Name) and y.func.value.id == x.iter.id and y.func.attr in ("remove", "pop", "insert", "popitem", "discard")
                brise = isinstance(y, ast.Delete) and any(isinstance(c, ast.Subscript) and isinstance(c.value, ast.Name) and c.value.id == x.iter.id for c in y.targets)
                if klic or brise:
                    dodaj(y, f"{x.iter.id} se med zanko spreminja, elementi se preskocijo ali zanka pade; pojdi cez kopijo ali ustvari nov seznam")
def odprta_za_pisanje(v):
    if not (isinstance(v, ast.Call) and isinstance(v.func, ast.Name) and v.func.id == "open"):
        return False
    nacin = v.args[1:2] + [k.value for k in v.keywords if k.arg == "mode"]
    return any(isinstance(n, ast.Constant) and isinstance(n.value, str) and set(n.value) & set("wax+") for n in nacin)
for x in ast.walk(drevo):
    if isinstance(x, ast.Call) and isinstance(x.func, ast.Attribute) and ((x.func.attr != "close" and odprta_za_pisanje(x.func.value)) or (x.func.attr == "dump" and any(odprta_za_pisanje(a) for a in x.args))):
        dodaj(x, "datoteka se ne zapre, vsebina se lahko ne zapise do konca; uporabi with open(...) as f")
# SQL, sestavljen iz nizov: vbrizg. Varno: stalnice, VELIKA imena, stevila, znaki ? ali %s in spremenljivke, ki so povsod prirejene iz tega
prireditve = {}
for x in ast.walk(drevo):
    if isinstance(x, (ast.Assign, ast.AnnAssign, ast.AugAssign)) and x.value is not None:
        for c in x.targets if isinstance(x, ast.Assign) else [x.target]:
            for y in ast.walk(c):
                if isinstance(y, ast.Name):
                    prireditve.setdefault(y.id, []).append(x.value)
    elif isinstance(x, ast.arg):
        prireditve.setdefault(x.arg, []).append(None)
    elif isinstance(x, (ast.For, ast.AsyncFor, ast.comprehension)):
        for y in ast.walk(x.target):
            if isinstance(y, ast.Name):
                prireditve.setdefault(y.id, []).append(None)
def varen(v, globina=0):
    if v is None or globina > 5:
        return False
    if isinstance(v, ast.Constant) or (isinstance(v, ast.Name) and v.id.isupper()) or (isinstance(v, ast.Attribute) and v.attr.isupper()):
        return True
    if isinstance(v, ast.Name):
        return v.id in prireditve and all(varen(p, globina + 1) for p in prireditve[v.id])
    if isinstance(v, (ast.List, ast.Tuple)):
        return all(varen(e, globina + 1) for e in v.elts)
    if isinstance(v, (ast.GeneratorExp, ast.ListComp)):
        return varen(v.elt, globina + 1)
    if isinstance(v, ast.JoinedStr):
        return all(varen(d.value if isinstance(d, ast.FormattedValue) else d, globina + 1) for d in v.values)
    if isinstance(v, ast.BinOp):
        # "?" * n ponovi samo stalnico
        besedilo = [e for e in (v.left, v.right) if isinstance(e, ast.List) or (isinstance(e, ast.Constant) and isinstance(e.value, str))]
        return (isinstance(v.op, ast.Mult) and any(varen(e, globina + 1) for e in besedilo)) or (varen(v.left, globina + 1) and varen(v.right, globina + 1))
    if isinstance(v, ast.IfExp):
        return varen(v.body, globina + 1) and varen(v.orelse, globina + 1)
    if isinstance(v, ast.Call):
        if isinstance(v.func, ast.Name) and v.func.id in ("int", "float", "len"):
            return True
        return isinstance(v.func, ast.Attribute) and v.func.attr == "join" and isinstance(v.func.value, ast.Constant) and all(varen(a, globina + 1) for a in v.args)
    return False
def sestavljen(v):
    if isinstance(v, ast.JoinedStr):
        deli = [d.value for d in v.values if isinstance(d, ast.FormattedValue)]
    elif isinstance(v, ast.BinOp) and isinstance(v.op, ast.Add):
        deli = [v.left, v.right]
    elif isinstance(v, ast.BinOp) and isinstance(v.op, ast.Mod):
        deli = [v.right]
    elif isinstance(v, ast.Call) and isinstance(v.func, ast.Attribute) and v.func.attr == "format":
        deli = v.args + [k.value for k in v.keywords]
    else:
        return False
    besede = [y.value.upper().split() for y in ast.walk(v) if isinstance(y, ast.Constant) and isinstance(y.value, str)]
    vse = {b for n in besede for b in n}
    je_sql = any(n[:1] == ["SELECT"] or (n[:1] and n[0] in ("INSERT", "UPDATE", "DELETE") and vse & {"INTO", "SET", "FROM"}) for n in besede)
    return je_sql and not all(varen(d) for d in deli)
for x in ast.walk(drevo):
    if isinstance(x, ast.Call) and isinstance(x.func, ast.Attribute) and x.func.attr in ("execute", "executemany", "executescript", "read_sql", "read_sql_query"):
        if any(sestavljen(a.args[0] if isinstance(a, ast.Call) and a.args and not isinstance(a.func, ast.Attribute) else a) for a in x.args[:1]):
            dodaj(x, "SQL je sestavljen iz spremenljivk, mozen vbrizg; vrednosti podaj kot parametre (? ali %s), imena tabel preveri s seznamom dovoljenih")
# knjiznice: tihe napake (samo, ce datoteka knjiznico uvozi)
uvozi = [a.name for x in ast.walk(drevo) if isinstance(x, ast.Import) for a in x.names] + [x.module or "" for x in ast.walk(drevo) if isinstance(x, ast.ImportFrom)]
if any(u.split(".")[0] == "pandas" for u in uvozi):
    # maska: pogoj, ki primerja stolpec, npr. df["a"] > 1
    def maska(v):
        return isinstance(v, (ast.Compare, ast.BoolOp, ast.BinOp, ast.UnaryOp)) and any(isinstance(y, ast.Compare) and any(isinstance(q, ast.Subscript) for q in ast.walk(y)) for y in ast.walk(v))
    for x in ast.walk(drevo):
        if isinstance(x, ast.Subscript) and maska(x.slice):
            if isinstance(x.slice, ast.BoolOp):
                dodaj(x, "pri pogojih pandas uporabi & in | namesto and in or, vsak pogoj v oklepaju")
            elif isinstance(x.slice, ast.Compare) and any(isinstance(v, ast.BinOp) and isinstance(v.op, (ast.BitAnd, ast.BitOr)) and not isinstance(v.right, ast.Constant) for v in [x.slice.left] + x.slice.comparators):
                dodaj(x, "manjkajo oklepaji okoli pogojev: & in | vezeta mocneje kot primerjava")
        if isinstance(x, (ast.Assign, ast.AugAssign)):
            for cilj in x.targets if isinstance(x, ast.Assign) else [x.target]:
                if isinstance(cilj, ast.Subscript) and isinstance(cilj.value, ast.Subscript) and maska(cilj.value.slice):
                    dodaj(x, "vrednost se zapise v kopijo, izvorna tabela ostane enaka; uporabi df.loc[pogoj, stolpec] = vrednost")
        if isinstance(x, ast.Expr) and isinstance(x.value, ast.Call) and isinstance(x.value.func, ast.Attribute) and isinstance(x.value.func.value, ast.Subscript):
            if x.value.func.attr in ("fillna", "replace", "clip", "ffill", "bfill") and any(k.arg == "inplace" and isinstance(k.value, ast.Constant) and k.value.value is True for k in x.value.keywords):
                dodaj(x, "inplace na izbranem stolpcu v pandas 3 ne spremeni tabele; rezultat priredi: df[stolpec] = df[stolpec]." + x.value.func.attr + "(...)")
if any(u.split(".")[0] == "torch" for u in uvozi):
    klici = [x for x in ast.walk(drevo) if isinstance(x, ast.Call)]
    def ime_klica(c):
        return c.func.attr if isinstance(c.func, ast.Attribute) else c.func.id if isinstance(c.func, ast.Name) else ""
    po_imenu = {}
    for c in klici:
        po_imenu.setdefault(ime_klica(c), []).append(c)
    # backward in step v zanki: pri enem samem koraku se gradienti se ne sestevajo
    v_zanki = {ime_klica(c) for z in ast.walk(drevo) if isinstance(z, (ast.For, ast.While)) for c in ast.walk(z) if isinstance(c, ast.Call)}
    if {"backward", "step"} <= v_zanki and not {"zero_grad", "zero_"} & set(po_imenu):
        dodaj(po_imenu["backward"][0], "gradienti se sestevajo, manjka optimizer.zero_grad() pred backward()")
    plasti = [n for n in po_imenu if n.startswith(("Dropout", "BatchNorm"))]
    if plasti and "backward" in po_imenu and {"no_grad", "inference_mode"} & set(po_imenu) and "eval" not in po_imenu:
        dodaj(po_imenu[plasti[0]][0], f"{plasti[0]} se pri ocenjevanju vede drugace; pred oceno klici model.eval() in pred ucenjem model.train()")
    for izguba, zadnja in (("CrossEntropyLoss", ("Softmax",)), ("BCEWithLogitsLoss", ("Sigmoid",))):
        for c in po_imenu.get("Sequential", []) if izguba in po_imenu else []:
            if c.args and isinstance(c.args[-1], ast.Call) and ime_klica(c.args[-1]) in zadnja:
                dodaj(c.args[-1], f"{izguba} pricakuje surove vrednosti (logite); odstrani {ime_klica(c.args[-1])} na koncu mreze")
    for c in po_imenu.get("load", []):
        if any(k.arg == "weights_only" and isinstance(k.value, ast.Constant) and k.value.value is False for k in c.keywords):
            dodaj(c, "torch.load z weights_only=False lahko izvede kodo iz datoteke; samo za lastne, zaupne datoteke")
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
export function preveriPython(pot: string, program = jeWindows() ? "python" : "python3"): Promise<string> {
  return new Promise((r) => {
    execFile(program, ["-I", "-c", SKRIPTA, pot], { env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}) }, timeout: ROK_MS, maxBuffer: 64 * 1024, windowsHide: true }, (napaka, izpis) => {
      if (napaka) return r(" Python preverba ni bila izvedena.");
      const najdbe = izpis.trim();
      r(najdbe ? `\nPREVERBA PYTHON (popravi resnicne napake, namerno kodo pusti):\n${najdbe}` : "");
    });
  });
}

/** Pot iz izida orodij uredi_kodo in zapisi_datoteko (razresena, dejansko zapisana). */
export const zapisanaKoda = (orodje: string, rezultat: string): string | null =>
  orodje === "uredi_kodo" || orodje === "zapisi_datoteko" ? (/^(?:Zapisano|Prepisano|Koda uspesno posodobljena): (.+\.(?:py|sql)) \(/.exec(rezultat)?.[1] ?? null) : null;
