/**
 * Lina 0.2.45: najdbe neodvisnega pregleda ECC izdane 0.2.44 (ECC-PREGLED-LINA-0244.md), strezniski del.
 * Vsak preizkus pade brez popravka (razen R4, ki dokazuje, da najdba ne drzi).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";
import { kljucEnojneOrce } from "./orca-orodje.ts";
import { MAPA_PREJETIH_DATOTEK, NAJVEC_PREJETIH_DATOTEK, shraniPrejetoDatoteko } from "./prejete-datoteke.server.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };
const izvedeno: string[] = [];
const model = (klici: Array<[string, string]>) => {
  let i = 0;
  return async () => (i < klici.length
    ? { ok: true as const, besedilo: "", klici: [{ id: `k${i}`, ime: klici[i]![0], argumenti: { q: klici[i++]![1] } }], usage: raba, razlogKonca: "orodje" as const }
    : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
};
const zMapo = async (fn: (root: string) => Promise<void>) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-ecc0245-"));
  izvedeno.length = 0;
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
};
const cakajNa = async (pogoj: () => boolean) => { for (let i = 0; i < 200 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 25)); };
const vir = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("ECC 0.2.45 strežnik", () => {
  it("R8: potrjeno kratko besedilo Orce (»y«) ob ponovitvi vpraša znova (terminal morda kaže drugo vprašanje)", async () => {
    const orca: OrodjeOrkestratorja = {
      razred: "pisanje", enojnaPoDa: true, kljucEnojne: (a) => kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: a.q }), potrditevZa: async () => true,
      definicija: { ime: "orca_x", opis: "orca_x", parametri: { type: "object", properties: { q: { type: "string" } } } },
      izvedi: async (a) => { izvedeno.push(`orca:${String(a.q)}`); return { ok: true, rezultat: "izpis" }; },
    };
    const beri: OrodjeOrkestratorja = {
      razred: "branje",
      definicija: { ime: "beri_splet_x", opis: "beri_splet_x", parametri: { type: "object", properties: { q: { type: "string" } } } },
      izvedi: async () => { izvedeno.push("beri"); return { ok: true, rezultat: "nezaupana vsebina" }; },
    };
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: [orca, beri], klicModela: model([["orca_x", "y"], ["beri_splet_x", "a"], ["orca_x", "y"]]) });
      const n = await o.nova({ cilj: "Potrdi namestitev.", tip: "programiranje", enojnaPotrditev: true });
      await o.odobriNalogo(n.id);
      assert.equal((await o.teci(n.id)).faza, "caka-potrditev");
      const v1 = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === n.id && x.stanje === "caka")!;
      await odgovoriNaVprasanje(root, v1.id, "dovoli", v1.zgostitev, "lastnik");
      await cakajNa(() => stanjeVprasanjZaRoot(root).vprasanja.some((x) => x.naloga === n.id && x.stanje === "caka" && x.id !== v1.id) || izvedeno.length >= 3);
      assert.deepEqual(izvedeno, ["orca:y", "beri"], `ponovljen »y« je stekel brez vprasanja: ${izvedeno.join(",")}`);
    });
    assert.equal(kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: "npm run test:unit -- --ci" }), kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: "npm run test:unit -- --ci" }));
  });

  it("R6: Ustavi med predogledom (adb visi) konca hitro, vprasanje se ne zastavi", async () => {
    const tap: OrodjeOrkestratorja = {
      razred: "pisanje", potrditev: true,
      definicija: { ime: "tap_x", opis: "tap_x", parametri: { type: "object", properties: { q: { type: "string" } } } },
      predogledZa: () => new Promise((r) => { setTimeout(() => r("pozen predogled"), 5000); }),
      izvedi: async () => { izvedeno.push("tap"); return { ok: true, rezultat: "ok" }; },
    };
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: [tap], klicModela: model([["tap_x", "1"]]) });
      const n = await o.nova({ cilj: "Tapni.", tip: "programiranje" });
      const tek = o.teci(n.id).catch(() => null);
      await new Promise((r) => setTimeout(r, 300));
      const t = performance.now();
      const s = await o.ustavi(n.id);
      assert.ok(performance.now() - t < 1500, `Ustavi je cakal ${Math.round(performance.now() - t)} ms`);
      assert.equal(s.faza, "ustavljeno");
      await tek;
      assert.ok(!stanjeVprasanjZaRoot(root).vprasanja.some((x) => x.naloga === n.id && x.stanje === "caka"), "po Ustavi je ostalo odprto vprasanje");
      // Grok (stanje po Ustavi): po prekinitvi predogleda se odlozeno vprasanje sploh ne zastavi in ne zapise
      assert.ok(!stanjeVprasanjZaRoot(root).vprasanja.some((x) => x.naloga === n.id), "po Ustavi je bilo zastavljeno vprasanje brez predogleda");
      assert.ok(!(await o.preberi(n.id))!.dogodki.some((d) => /Odlozeno do potrditve/.test(d.besedilo)), "dogodek odloga po Ustavi");
    });
  });

  it("R6: predogled, ki vrze napako, da v vprasanje izrecno opozorilo", async () => {
    const tap: OrodjeOrkestratorja = {
      razred: "pisanje", potrditev: true,
      definicija: { ime: "tap_x", opis: "tap_x", parametri: { type: "object", properties: { q: { type: "string" } } } },
      predogledZa: async () => { throw new Error("adb"); },
      izvedi: async () => ({ ok: true, rezultat: "ok" }),
    };
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: [tap], klicModela: model([["tap_x", "1"]]) });
      const n = await o.nova({ cilj: "Tapni.", tip: "programiranje" });
      await o.teci(n.id);
      const v = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === n.id && x.stanje === "caka");
      assert.ok(v && /Predogleda zaslona ni bilo mogo[cč]e pripraviti/.test(JSON.stringify(v)), JSON.stringify(v));
    });
  });

  it("R5: preizkus, prekinjen po roku, se ne zapise kot neuspeh (izid ni znan)", () => {
    const k = vir("./orkestrator-orodja.server.ts");
    const blok = k.slice(k.indexOf("if (iz.prekinjeno) {"), k.indexOf("const koda = iz.koda;"));
    assert.ok(blok.length > 0);
    assert.doesNotMatch(blok, /zapisiIzid/, "rok se zapise kot koda 1 (lazen »rdec« preizkus za najprej-preizkus)");
  });

  it("R10: ob koncu teka naloge se pocisti tudi njen zapis spanja (brez laznega »spal« ob nadaljevanju)", () => {
    const k = vir("./orkestrator.server.ts");
    assert.match(k, /\.finally\(\(\) => \{ tecejo\.delete\(id\); spanjeNaloge\.delete\(id\); sprostiSpanje\(\); \}\)/);
  });

  it("R4 (lazna najdba): dve socasni datoteki v polni mapi - ostane natanko meja, obe novi sta shranjeni", async () => {
    await zMapo(async (root) => {
      const mapa = path.join(root, MAPA_PREJETIH_DATOTEK);
      await mkdir(mapa, { recursive: true });
      for (let i = 0; i < NAJVEC_PREJETIH_DATOTEK; i++) await writeFile(path.join(mapa, `${(1000 + i).toString(36).padStart(6, "0")}-abcdef-f${i}.txt`), "x");
      const [a, b] = await Promise.all([shraniPrejetoDatoteko(root, "a.txt", Buffer.from("a")), shraniPrejetoDatoteko(root, "b.txt", Buffer.from("b"))]);
      assert.ok(a.ok && b.ok);
      const vse = await readdir(mapa);
      assert.equal(vse.length, NAJVEC_PREJETIH_DATOTEK);
      assert.ok(vse.some((i) => i.endsWith("-a.txt")) && vse.some((i) => i.endsWith("-b.txt")));
    });
  });
});

describe("ECC 0.2.45 R13", () => {
  it("podpis elementa za dotik vsebuje meje: enak gumb na drugem mestu ni ista potrditev", async () => {
    const { elementNaTocki } = await import("./zaslon-naprave.server.ts");
    const xml = (b: string) => `<hierarchy><node package="p.x" class="android.widget.Button" resource-id="p.x:id/ok" text="OK" content-desc="" clickable="true" bounds="${b}" /></hierarchy>`;
    const a = elementNaTocki(xml("[0,0][200,100]"), "p.x", 50, 50)!;
    const b = elementNaTocki(xml("[0,0][300,100]"), "p.x", 50, 50)!;
    assert.notEqual(a.podpis, b.podpis);
  });
});

describe("Grok 0.2.45 #3", () => {
  it("kratki pritrdilni odgovori v vec jezikih (ja, oui, si, sure, y) dobijo enkraten kljuc", () => {
    for (const b of ["ja", "Ja", "oui", "si", "sì", "nein", "sure", "yep", "okay", "all", "always", "q", "y", "", "1", "tak", "ano", "sim", "да", "はい", "yes!", "y.", "yes please", "1000", "jawohl", "y/n", "continue", "proceed", "accept", "allow", "ls", "npm test"]) {
      assert.notEqual(kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: b }), kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: b }), b);
    }
  });
});

describe("Pregled delte b9acd1d3", () => {
  it("nevidni in krmilni znaki ne podaljsajo kratkega odgovora (ZWSP, vec vrstic y)", () => {
    for (const b of ["y" + "​".repeat(15), "y\ny\ny\ny\ny\ny\ny\ny\ny", "y" + "\u0007".repeat(20)]) {
      assert.notEqual(kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: b }), kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: b }), JSON.stringify(b));
    }
    assert.equal(kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: "npm run build:all -- --ci" }), kljucEnojneOrce({ dejanje: "poslji", terminal: "T", besedilo: "npm run build:all -- --ci" }));
  });
  it("enkratni kljuci kratkih odgovorov se ne shranijo v potrjeniKljuci (ne izrinejo pravih)", () => {
    assert.match(vir("./orkestrator.server.ts"), /if \(kljucKlica && !kljucKlica\.startsWith\('\["poslji-kratko"'\)\) s\.potrjeniKljuci/);
  });
});
