/**
 * Lastnik 9. 12. 2026: »lastnik enkrat potrdi načrt (listino), potem Lina dela sama; potrditev po korakih ostane samo za nevarna
 * dejanja: brisanje, push, namestitev, omrežje«. Potrjena listina = odobrena naloga za varne korake; zavora ostane.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };
const izvedeno: string[] = [];
const orodje = (ime: string, razred: OrodjeOrkestratorja["razred"]): OrodjeOrkestratorja => ({
  potrditev: true, // kot prava orodja za pisanje in potisk
  razred,
  definicija: { ime, opis: ime, parametri: { type: "object", properties: { q: { type: "string" } } } },
  izvedi: async () => { izvedeno.push(ime); return { ok: true, rezultat: "ok" }; },
});
const ORODJA = [orodje("uredi_x", "pisanje"), orodje("splet_x", "zunanje"), orodje("potisni_vejo", "pisanje")];
/** model zaporedoma pokliče podana orodja in nato konča */
const model = (imena: string[]) => {
  let i = 0;
  return async () => (i < imena.length
    ? { ok: true as const, besedilo: "", klici: [{ id: `k${i}`, ime: imena[i++]!, argumenti: { q: `a${i}` } }], usage: raba, razlogKonca: "orodje" as const }
    : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
};
const zMapo = async (fn: (root: string) => Promise<void>) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-nacrt-"));
  izvedeno.length = 0;
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
};
const cakaNa = (s: { cakanje: { klicId: string } | null; odprti: Array<{ id: string; ime: string }> }) => s.odprti.find((k) => k.id === s.cakanje?.klicId)?.ime;

describe("potrjen načrt je ena potrditev za varne korake", () => {
  it("z odobrenim načrtom varen korak teče brez vprašanja, omrežje vpraša", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: ORODJA, klicModela: model(["uredi_x", "splet_x"]) });
      const n = await o.nova({ cilj: "Popravi projekt.", tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
      const s = await o.teci(n.id);
      assert.deepEqual(izvedeno, ["uredi_x"], "urejanje teče brez vprašanja");
      assert.equal(s.faza, "caka-potrditev", "omrežje vpraša");
      assert.equal(cakaNa(s), "splet_x");
    });
  });

  it("z odobrenim načrtom potisk vpraša", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: ORODJA, klicModela: model(["potisni_vejo"]) });
      const n = await o.nova({ cilj: "Popravi projekt.", tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
      const s = await o.teci(n.id);
      assert.deepEqual(izvedeno, []);
      assert.equal(s.faza, "caka-potrditev");
      assert.equal(cakaNa(s), "potisni_vejo");
    });
  });

  it("z odobrenim načrtom tvegan ukaz po argumentih (npr. rm v lupini) vpraša, varen ukaz iste lupine ne", async () => {
    await zMapo(async (root) => {
      const lupina: OrodjeOrkestratorja = { ...orodje("lupina_x", "pisanje"), potrditevZa: async (a) => String(a.q).startsWith("rm") };
      let i = 0;
      const ukazi = ["ls", "rm -rf src"];
      const klicModela = async () => (i < ukazi.length
        ? { ok: true as const, besedilo: "", klici: [{ id: `k${i}`, ime: "lupina_x", argumenti: { q: ukazi[i++]! } }], usage: raba, razlogKonca: "orodje" as const }
        : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
      const o = ustvariOrkestrator(root, { ...brez, orodja: [lupina], klicModela });
      const n = await o.nova({ cilj: "Popravi projekt.", tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
      const s = await o.teci(n.id);
      assert.deepEqual(izvedeno, ["lupina_x"], "ls teče");
      assert.equal(s.faza, "caka-potrditev", "rm vpraša");
    });
  });

  it("po ponovnem zagonu ostane odobren načrt z zavoro (zapis prebere polje)", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: ORODJA, klicModela: model([]) });
      const n = await o.nova({ cilj: "Popravi projekt.", tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
      const drugi = ustvariOrkestrator(root, { ...brez, orodja: ORODJA, klicModela: model(["splet_x"]) });
      const p = await drugi.preberi(n.id);
      assert.deepEqual([p?.odobrenNacrt, p?.odobrenaNaloga, p?.nepreverjeno], [true, true, undefined]);
      const s = await drugi.teci(n.id);
      assert.deepEqual(izvedeno, []);
      assert.equal(s.faza, "caka-potrditev");
    });
  });

  it("brez potrjenega načrta (sveža mapa, telefon) prvi tvegan korak vpraša kot prej", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: ORODJA, klicModela: model(["uredi_x"]) });
      const n = await o.nova({ cilj: "Popravi projekt.", tip: "programiranje", enojnaPotrditev: true });
      const s = await o.teci(n.id);
      assert.deepEqual(izvedeno, []);
      assert.equal(s.faza, "caka-potrditev");
    });
  });
});
