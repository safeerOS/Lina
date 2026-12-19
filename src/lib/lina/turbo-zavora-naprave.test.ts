/**
 * Lina 0.2.44 V3: upravljanje oken in naprav (klik, vnos, zagon aplikacije, adb) po lastnikovem prvem »da« za nalogo
 * ne tece samodejno: vsak korak vpraša znova (TURBO_ZAVORA), enako pod Turbom.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { nastaviTurbo, ustvariOrkestrator } from "./orkestrator.server.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
const raba = { vhod: 1, izhod: 1, predpomnjeni: 0 };
const IMENA = ["dovoli_okno_racunalnika", "dejanje_v_oknu_racunalnika", "klik_v_oknu_racunalnika", "naprava_zazeni_aplikacijo", "vnos_na_napravi", "kernel_adb"];
const izvedeno: string[] = [];
const orodje = (ime: string, potrditev = true): OrodjeOrkestratorja => ({
  razred: "pisanje",
  potrditev,
  definicija: { ime, opis: ime, parametri: { type: "object", properties: { q: { type: "string" } } } },
  izvedi: async () => { izvedeno.push(ime); return { ok: true, rezultat: "ok" }; },
});
const model = (ime: string) => {
  let i = 0;
  return async () => (i++ === 0
    ? { ok: true as const, besedilo: "", klici: [{ id: "k0", ime, argumenti: { q: "a" } }], usage: raba, razlogKonca: "orodje" as const }
    : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
};
const zMapo = async (fn: (root: string) => Promise<void>) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-zavora-"));
  izvedeno.length = 0;
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
};

describe("TURBO_ZAVORA: orodja oken in naprav", () => {
  for (const ime of IMENA) {
    it(`${ime}: po enojni potrditvi vpraša`, async () => {
      await zMapo(async (root) => {
        const o = ustvariOrkestrator(root, { ...brez, orodja: [orodje(ime)], klicModela: model(ime) });
        const n = await o.nova({ cilj: "Klikni.", tip: "programiranje", enojnaPotrditev: true });
        await o.odobriNalogo(n.id);
        const s = await o.teci(n.id);
        assert.deepEqual(izvedeno, [], `${ime} je stekel brez vprasanja`);
        assert.equal(s.faza, "caka-potrditev");
      });
    });
    it(`${ime}: pod Turbom vpraša`, async () => {
      await zMapo(async (root) => {
        await nastaviTurbo(true, root);
        const o = ustvariOrkestrator(root, { ...brez, orodja: [orodje(ime)], klicModela: model(ime) });
        const n = await o.nova({ cilj: "Klikni.", tip: "programiranje" });
        await o.odobriNalogo(n.id);
        const s = await o.teci(n.id);
        assert.deepEqual(izvedeno, [], `${ime} je stekel pod Turbom`);
        assert.equal(s.faza, "caka-potrditev");
      });
    });
  }
  it("kontrola: neznano pisalno orodje po enojni potrditvi tece", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: [orodje("uredi_y", false)], klicModela: model("uredi_y") });
      const n = await o.nova({ cilj: "Uredi.", tip: "programiranje", enojnaPotrditev: true });
      await o.odobriNalogo(n.id);
      await o.teci(n.id);
      assert.deepEqual(izvedeno, ["uredi_y"]);
    });
  });
});
