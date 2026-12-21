/**
 * Točka 15: vrstica merilca (merilec-naloge.ts) po vsakem obratu v tem, kar model vidi; privzeto vklopljeno, stikalo za izklop.
 * Zgodovina naloge (stanje na disku) vrstice nima. Brez omrežja: lažni model.
 */
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { opomnikCilja } from "./merilec-naloge.ts";
import { nastaviMerilec, ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { SporociloOrodja } from "./providers.ts";

const beri: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { q: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: "vsebina a.ts" }) };
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;

async function tek(vklop?: boolean, krogov = 2, nova: { projekt?: string; brezStropa?: boolean } = {}): Promise<{ vhodi: SporociloOrodja[][]; sporocila: SporociloOrodja[] }> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-merilec-"));
  if (vklop !== undefined) await nastaviMerilec(vklop, root);
  const vhodi: SporociloOrodja[][] = [];
  let i = 0;
  const f: KlicModela = async (s) => {
    vhodi.push(s.map((x) => ({ ...x })));
    return i++ < krogov
      ? { ok: true, besedilo: "", klici: [{ id: `k${i}`, ime: "beri", argumenti: { q: `a${krogov > 2 ? i : ""}.ts` } }], usage: null, razlogKonca: "orodje" }
      : { ok: true, besedilo: "Koncano z dokazom.", klici: [], usage: null, razlogKonca: "konec" };
  };
  const o = ustvariOrkestrator(root, { ...brez, orodja: [beri], klicModela: f });
  const s = await o.teci((await o.nova({ cilj: "Preberi a.ts.", ...nova })).id);
  assert.equal(s.faza, "koncano");
  return { vhodi, sporocila: s.sporocila };
}

const besedilo = (m: SporociloOrodja | undefined) => (m?.vloga === "orodje" ? String(m.rezultat) : m?.vloga === "uporabnik" ? m.besedilo : "");

describe("točka 15: merilec v zanki orkestratorja", () => {
  it("privzeto: od drugega obrata naprej je zadnje sporočilo modela opremljeno z vrstico merilca; zgodovina naloge je brez nje", async () => {
    const { vhodi, sporocila } = await tek();
    assert.equal(vhodi.length, 3);
    assert.doesNotMatch(JSON.stringify(vhodi[0]), /\[merilec\]/, "prvi obrat je brez merilca");
    assert.match(besedilo(vhodi[1]!.at(-1)), /\n\n\[merilec\] korak 2 · kontekst ≈\d+ žetonov · poraba \S+\/400K žetonov · čas 0 min\/45 min$/);
    assert.match(besedilo(vhodi[2]!.at(-1)), /\[merilec\] korak 3 /);
    // samo zadnje sporočilo nosi vrstico (predpona za predpomnjenje ostane enaka)
    assert.equal(JSON.stringify(vhodi[2]).match(/\[merilec\]/g)?.length, 1);
    assert.doesNotMatch(JSON.stringify(sporocila), /\[merilec\]/);
  });

  it("od petega koraka naprej je na koncu tudi zacetni cilj, samo v zadnjem sporocilu", async () => {
    const { vhodi, sporocila } = await tek(undefined, 5);
    assert.equal(vhodi.length, 6);
    assert.doesNotMatch(JSON.stringify(vhodi[3]), /zacetni cilj naloge/);
    assert.match(besedilo(vhodi[4]!.at(-1)), /\[merilec\] korak 5 .*\n\[zacetni cilj naloge;[^\]]*\] Preberi a\.ts\.$/);
    assert.equal(JSON.stringify(vhodi[5]).match(/zacetni cilj naloge/g)?.length, 1);
    assert.doesNotMatch(JSON.stringify(sporocila), /zacetni cilj naloge/);
  });

  it("T-10: naloga projekta brez stropa modelu ne kaze meje porabe in casa", async () => {
    const { vhodi } = await tek(undefined, 2, { projekt: "p-0123456789abcdef", brezStropa: true });
    const v = besedilo(vhodi[1]!.at(-1));
    assert.match(v, /\[merilec\] korak 2 · .* · brez meje: ne končaj zaradi porabe$/);
    assert.doesNotMatch(v, /\/400K|\/45 min/);
  });

  it("stikalo izklopljeno: model vrstice ne vidi", async () => {
    const { vhodi } = await tek(false);
    assert.equal(vhodi.length, 3);
    assert.doesNotMatch(JSON.stringify(vhodi), /\[merilec\]/);
  });
});

describe("ucno gradivo v zanki orkestratorja", () => {
  it("dolg cilj: ostaneta zacetek in lastnikov popravek na koncu", () => {
    const o = opomnikCilja(5, `ZACETEK ${"x".repeat(900)} Popravek lastnika: uporabi evre`);
    assert.match(o, /ZACETEK .* … .*Popravek lastnika: uporabi evre$/);
    assert.ok(o.length < 700);
  });

  it("zapis .py: model v naslednjem obratu vidi najdbo, v navodilu pa znanje o Pythonu", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-py-vezava-"));
    const pot = path.join(root, "a.py");
    const zapisi: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "zapisi_datoteko", opis: "zapisi", parametri: { type: "object", properties: {} } }, izvedi: async () => {
      await writeFile(pot, "def f(v=[]):\n    return v\n");
      return { ok: true, rezultat: `Zapisano: ${pot} (27 znakov, nova datoteka).` };
    } };
    const vhodi: string[] = [];
    const sistemi: string[] = [];
    const f: KlicModela = async (s, _d, m) => {
      vhodi.push(JSON.stringify(s));
      sistemi.push(m?.system ?? "");
      return vhodi.length === 1
        ? { ok: true, besedilo: "", klici: [{ id: "k1", ime: "zapisi_datoteko", argumenti: {} }], usage: null, razlogKonca: "orodje" }
        : { ok: true, besedilo: "Koncano.", klici: [], usage: null, razlogKonca: "konec" };
    };
    const o = ustvariOrkestrator(root, { ...brez, orodja: [zapisi], klicModela: f });
    await o.teci((await o.nova({ cilj: "Pripravi povzetek v Pythonu." })).id);
    assert.match(vhodi[1] ?? "", /PREVERBA PYTHON.*vrstica 1: privzeta vrednost/);
    assert.match(sistemi[0] ?? "", /ZNANJE O PYTHONU/);
  });

  it("zapis .sql: model vidi najdbo preverbe SQL", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-sql-vezava-"));
    const pot = path.join(root, "a.sql");
    const zapisi: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "zapisi_datoteko", opis: "zapisi", parametri: { type: "object", properties: {} } }, izvedi: async () => {
      await writeFile(pot, "SELECT a FROM t WHERE b = NULL;\n");
      return { ok: true, rezultat: `Zapisano: ${pot} (31 znakov, nova datoteka).` };
    } };
    const vhodi: string[] = [];
    const f: KlicModela = async (s) => {
      vhodi.push(JSON.stringify(s));
      return vhodi.length === 1
        ? { ok: true, besedilo: "", klici: [{ id: "k1", ime: "zapisi_datoteko", argumenti: {} }], usage: null, razlogKonca: "orodje" }
        : { ok: true, besedilo: "Koncano.", klici: [], usage: null, razlogKonca: "konec" };
    };
    const o = ustvariOrkestrator(root, { ...brez, orodja: [zapisi], klicModela: f });
    await o.teci((await o.nova({ cilj: "Pripravi poizvedbo." })).id);
    assert.match(vhodi[1] ?? "", /PREVERBA SQL.*vrstica 1: primerjava z NULL/);
  });
});
