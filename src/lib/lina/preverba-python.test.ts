import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { preveriPython, zapisanaKoda } from "./preverba-python.server.ts";

const mapa = mkdtempSync(path.join(tmpdir(), "lina-py-"));
after(() => rmSync(mapa, { recursive: true, force: true }));
const preveri = (koda: string) => {
  const pot = path.join(mapa, "a b.py");
  writeFileSync(pot, koda);
  return preveriPython(pot);
};

describe("preverba zapisanega Pythona", () => {
  it("najde pogoste napake z vrstico", async () => {
    assert.match(await preveri("def f(x, v=[]):\n    return v\n"), /vrstica 1: privzeta vrednost/);
    assert.match(await preveri("def f(*, v=dict()):\n    return v\n"), /privzeta vrednost/);
    assert.match(await preveri("def f():\n    return 1\n    x = 2\n"), /vrstica 3: koda za return/);
    assert.match(await preveri("def vsota(a):\n    print(a)\nr = vsota(1)\n"), /vrstica 3: funkcija vsota rezultat samo izpise/);
    assert.match(await preveri("def pozdrav():\n    print(1)\npozdrav\n"), /vrstica 3: funkcija pozdrav ni poklicana/);
    assert.match(await preveri('def r(i):\n    return eval(i, {"__builtins__": {}})\n'), /vrstica 2: eval izvede poljubno kodo/);
    assert.match(await preveri("x = 1\n".repeat(200_000)), /prevelika/);
    assert.match(await preveri("def f(:\n"), /vrstica 1: Python \d+\.\d+ javi napacno skladnjo/);
  });

  it("pravilna koda nima opomb", async () => {
    for (const k of [
      "def f(v=None, t=(), n=0):\n    if v is None:\n        v = []\n    return v\n",
      "def f():\n    print(1)\nf()\n",
      "def g():\n    print(1)\n    yield 1\nx = g()\n",
      "def prazen():\n    return\n    yield\n",
      "from m import ovoj\n@ovoj\ndef f():\n    print(1)\nx = f()\n",
      "def f():\n    print(1)\ndef f():\n    return 2\nx = f()\n",
      "def zunanja():\n    def notranja():\n        return 1\n    return notranja\nx = zunanja()\n",
      "def f():\n    print(1)\ndef h(f):\n    x = f()\n    return x\n",
      "import ast\nx = ast.literal_eval('1')\ny = eval('1+1')\n",
      "def f(x, _cache={}):\n    return _cache.get(x)\n",
      "def f():\n    print(1)\ntry:\n    pass\nexcept Exception as f:\n    f\n",
      "",
    ]) assert.equal(await preveri(k), "", k);
  });

  it("PyTorch: tihe napake ucenja, pravilna zanka je brez opomb", async () => {
    const u = "import torch\nfrom torch import nn\n";
    assert.match(await preveri(`${u}def uci(m, o, d):\n    for x in d:\n        m(x).sum().backward()\n        o.step()\n`), /vrstica 5: gradienti se sestevajo/);
    assert.match(await preveri(`${u}m = nn.Sequential(nn.Dropout(0.5))\nm(1).backward()\nwith torch.no_grad():\n    m(1)\n`), /vrstica 3: Dropout se pri ocenjevanju/);
    assert.match(await preveri(`${u}i = nn.CrossEntropyLoss()\nm = nn.Sequential(nn.Linear(2, 2), nn.Softmax(dim=1))\n`), /vrstica 4: CrossEntropyLoss pricakuje surove/);
    assert.match(await preveri(`${u}w = torch.load("a.pt", weights_only=False)\n`), /vrstica 3: torch\.load/);
    for (const k of [
      `${u}def uci(m, o, d):\n    m.train()\n    for x in d:\n        o.zero_grad()\n        m(x).sum().backward()\n        o.step()\n    m.eval()\n    with torch.no_grad():\n        m(1)\nm = nn.Sequential(nn.Dropout(0.5), nn.Linear(2, 2))\ni = nn.CrossEntropyLoss()\n`,
      `${u}x = torch.tensor(3.0, requires_grad=True)\n(x * x).backward()\nw = torch.load("a.pt")\n`,
      "def uci(m, o, d):\n    for x in d:\n        m(x).backward()\n        o.step()\n",
    ]) assert.equal(await preveri(k), "", k);
  });

  it("pandas: tihe napake pri pogojih in zapisu, pravilna koda je brez opomb", async () => {
    const u = "import pandas as pd\ndf = pd.read_csv('a.csv')\n";
    assert.match(await preveri(`${u}x = df[(df["a"] > 1) and (df["b"] == 2)]\n`), /vrstica 3: pri pogojih pandas uporabi &/);
    assert.match(await preveri(`${u}x = df[df["a"] > 1 & df["b"] == 2]\n`), /vrstica 3: manjkajo oklepaji/);
    assert.match(await preveri(`${u}df[df["a"] > 1]["b"] = 0\n`), /vrstica 3: vrednost se zapise v kopijo/);
    assert.match(await preveri(`${u}df["a"].fillna(0, inplace=True)\n`), /vrstica 3: inplace/);
    const prav = 'x = df[(df["a"] > 1) & (df["b"] == 2)]\ndf.loc[df["a"] > 1, "b"] = 0\ndf["a"] = df["a"].fillna(0)\ndf.fillna(0, inplace=True)\nm = {}\nm["a"]["b"] = 1\n';
    assert.equal(await preveri(u + prav), "");
    assert.equal(await preveri('df[(df["a"] > 1) and (df["b"] == 2)]\n'), "", "brez pandas");
  });

  it("SQL iz nizov: opozori na vbrizg, parametrov ne", async () => {
    for (const k of ['c.execute(f"SELECT * FROM t WHERE a = {x}")\n', 'c.execute("DELETE FROM t WHERE a = " + x)\n', 'c.execute("SELECT %s" % x)\n', 'c.execute("SELECT * FROM {}".format(x))\n', 'c.execute(text(f"UPDATE t SET a = {x}"))\n', 'c.execute("SELECT a FROM t WHERE b = " + x + " LIMIT 5")\n', "c.execute(f\"SELECT a FROM {x} WHERE b IN ({','.join('?' * n)})\", v)\n", 'c.execute("SELECT a\\nFROM t WHERE b = " + x)\n', 'c.execute(f"SELECT a FROM t WHERE b = {x * 2}")\n'])
      assert.match(await preveri(k), /vrstica 1: SQL je sestavljen/, k);
    for (const k of ['c.execute("SELECT * FROM t WHERE a = ?", (x,))\n', "c.execute(f\"SELECT * FROM t WHERE a IN ({','.join('?' * n)})\", v)\n", 'c.execute("SELECT a " + "FROM t")\n', 'ukaz.execute(f"poženi {x}")\n', 'ukaz.execute("Update " + x)\n', 'c.execute(f"SELECT * FROM {TABELA} LIMIT {int(n)}")\n']) assert.equal(await preveri(k), "", k);
  });

  it("SQL iz nizov: spremenljivka velja za varno samo, ce je povsod prirejena iz stalnic", async () => {
    const ph = 'ph = ",".join("?" * n)\nc.execute(f"SELECT * FROM t WHERE a IN ({ph})", v)\n';
    assert.equal(await preveri(ph), "");
    assert.equal(await preveri('ph = ", ".join(["%s"] * len(v))\nst = ["a", "b"]\nc.execute(f"INSERT INTO t ({\', \'.join(st)}) VALUES ({ph})", v)\n'), "");
    assert.equal(await preveri('ph = ",".join("?" for _ in v)\nc.execute("SELECT * FROM t WHERE a IN (" + ph + ")", v)\n'), "");
    assert.equal(await preveri('red = "a DESC" if x else "a"\nc.execute("SELECT a FROM t ORDER BY " + red)\n'), "");
    for (const k of [`${ph}ph = input()\n`, `${ph}def f(ph):\n    ${ph.split("\n")[1]}\n`, `${ph}for ph in v:\n    ${ph.split("\n")[1]}\n`, `ph = "?"\nph, b = input(), 1\n${ph.split("\n")[1]}\n`, 'ph = ",".join(v)\nc.execute(f"SELECT * FROM t WHERE a IN ({ph})")\n'])
      assert.match(await preveri(k), /SQL je sestavljen/, k);
  });

  it("pandas in PyTorch: pregled je nasel lazne opombe, ki jih ni vec", async () => {
    assert.equal(await preveri('import pandas as pd\nx = df[df["zast"] & 4 > 0]\n'), "", "bitna maska");
    const u = "import torch\nfrom torch import nn\nm = nn.Sequential(nn.Linear(2, 2), nn.Dropout(0.5))\nfor x, y in d:\n    o.zero_grad()\n    i(m(x), y).backward()\n    o.step()\n";
    assert.equal(await preveri(u), "", "samo ucenje, brez ocene");
    assert.match(await preveri(`${u}with torch.no_grad():\n    m(z)\n`), /Dropout/);
  });

  it("tihe napake vsakdanje kode: pogoltnjena izjema, is z vrednostjo, sprememba med zanko", async () => {
    assert.match(await preveri("try:\n    f()\nexcept:\n    pass\n"), /vrstica 3: napaka se tiho pogoltne/);
    assert.match(await preveri("try:\n    f()\nexcept Exception as e:\n    ...\n"), /vrstica 3: napaka se tiho/);
    assert.match(await preveri('if a is "x":\n    f()\n'), /vrstica 1: is primerja istost/);
    assert.match(await preveri("if a is not 5:\n    f()\n"), /is primerja istost/);
    assert.match(await preveri("for x in s:\n    if x:\n        s.remove(x)\n"), /vrstica 3: s se med zanko spreminja/);
    assert.match(await preveri("for k in d:\n    del d[k]\n"), /vrstica 2: d se med zanko/);
    for (const k of [
      "try:\n    f()\nexcept FileNotFoundError:\n    pass\n",
      "try:\n    f()\nexcept Exception as e:\n    print(e)\n    pass\n",
      "if a is None or a is True or a is not b:\n    f()\n",
      "for x in list(s):\n    s.remove(x)\n",
      "for x in s:\n    if x:\n        s.remove(x)\n        break\n",
      "for x in s:\n    drug.remove(x)\n    s.count(x)\n",
      "for x in vrsta:\n    vrsta.append(x + 1)\n",
    ]) assert.equal(await preveri(k), "", k);
  });

  it("zapis v datoteko, ki se ne zapre", async () => {
    for (const k of ['open(p, "w").write(t)\n', 'open(p, mode="a", encoding="utf-8").writelines(t)\n', 'json.dump(d, open(p, "w"))\n']) assert.match(await preveri(k), /vrstica 1: datoteka se ne zapre/, k);
    for (const k of ['with open(p, "w") as f:\n    f.write(t)\n    json.dump(d, f)\n', "b = open(p).read()\n", 'b = open(p, "rb").read()\n', 'p.open("w").close()\n', 'open(p, "w").close()\n', 'print("w", open(p))\n', 'odprte.append(open(p, "w"))\n']) assert.equal(await preveri(k), "", k);
  });

  it("datoteke ne izvede; brez Pythona to pove", async () => {
    const sled = path.join(mapa, "izvedeno");
    assert.equal(await preveri(`with open(${JSON.stringify(sled)}, "w") as f: f.write("x")\n`), "");
    assert.equal(existsSync(sled), false);
    assert.match(await preveriPython(path.join(mapa, "a b.py"), "/ni/pythona"), /ni bila izvedena/);
  });

  it("pot samo iz izida orodij za zapis", () => {
    assert.equal(zapisanaKoda("zapisi_datoteko", "Zapisano: /a b/c.py (3 znakov, nova datoteka)."), "/a b/c.py");
    assert.equal(zapisanaKoda("uredi_kodo", "Koda uspesno posodobljena: /a/c.py (zapisano, 3 znakov, 1 vrstic)."), "/a/c.py");
    assert.equal(zapisanaKoda("zapisi_datoteko", "Zapisano: /a/c.pyc (3 znakov, nova datoteka)."), null);
    assert.equal(zapisanaKoda("preberi_datoteko", "Zapisano: /a/c.py (3 znakov)."), null);
    // oblika izida v (zascitenih) orodjih se ujema
    const orodja = readFileSync(new URL("./orkestrator-orodja.server.ts", import.meta.url), "utf8");
    for (const o of ["`Zapisano: ${p.pot} (", "`Prepisano: ${p.pot} (", "`Koda uspesno posodobljena: ${p.pot} ("]) assert.ok(orodja.includes(o), o);
  });
});
