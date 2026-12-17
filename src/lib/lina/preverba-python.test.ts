import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { preveriPython, zapisanPython } from "./preverba-python.server.ts";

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

  it("datoteke ne izvede; brez Pythona to pove", async () => {
    const sled = path.join(mapa, "izvedeno");
    assert.equal(await preveri(`open(${JSON.stringify(sled)}, "w").write("x")\n`), "");
    assert.equal(existsSync(sled), false);
    assert.match(await preveriPython(path.join(mapa, "a b.py"), "/ni/pythona"), /ni bila izvedena/);
  });

  it("pot samo iz izida orodij za zapis", () => {
    assert.equal(zapisanPython("zapisi_datoteko", "Zapisano: /a b/c.py (3 znakov, nova datoteka)."), "/a b/c.py");
    assert.equal(zapisanPython("uredi_kodo", "Koda uspesno posodobljena: /a/c.py (zapisano, 3 znakov, 1 vrstic)."), "/a/c.py");
    assert.equal(zapisanPython("zapisi_datoteko", "Zapisano: /a/c.pyc (3 znakov, nova datoteka)."), null);
    assert.equal(zapisanPython("preberi_datoteko", "Zapisano: /a/c.py (3 znakov)."), null);
    // oblika izida v (zascitenih) orodjih se ujema
    const orodja = readFileSync(new URL("./orkestrator-orodja.server.ts", import.meta.url), "utf8");
    for (const o of ["`Zapisano: ${p.pot} (", "`Prepisano: ${p.pot} (", "`Koda uspesno posodobljena: ${p.pot} ("]) assert.ok(orodja.includes(o), o);
  });
});
