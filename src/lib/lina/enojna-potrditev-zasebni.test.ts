/**
 * Zunanji pregled 12. 12. 2026 (najdba B1/D1): enojna potrditev naloge ne sme obiti varovala »potrditev po zasebnih podatkih«
 * (orkestrator.server.ts, samodejna odobritev). Lastnik 12. 12. 2026: »poslji mi zip mapo ki jo poslejm svetovalcu da pregleda kodo
 * line in predlaga izboljsave« - pregled je vrnil to najdbo kot prvo.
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
const orodje = (ime: string, razred: OrodjeOrkestratorja["razred"], potrditev: boolean, zasebniIzid = false): OrodjeOrkestratorja => ({
  potrditev,
  razred,
  ...(zasebniIzid ? { zasebniIzid: true } : {}),
  definicija: { ime, opis: ime, parametri: { type: "object", properties: { q: { type: "string" } } } },
  izvedi: async () => { izvedeno.push(ime); return { ok: true, rezultat: "vsebina" }; },
});
const ORODJA = [orodje("beri_zasebno", "branje", false, true), orodje("splet_x", "zunanje", true), orodje("uredi_x", "pisanje", true)];
const model = (imena: string[]) => {
  let i = 0;
  return async () => (i < imena.length
    ? { ok: true as const, besedilo: "", klici: [{ id: `k${i}`, ime: imena[i++]!, argumenti: { q: `a${i}` } }], usage: raba, razlogKonca: "orodje" as const }
    : { ok: true as const, besedilo: "Končano.", klici: [], usage: raba, razlogKonca: "konec" as const });
};
const zMapo = async (fn: (root: string) => Promise<void>) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-enojna-"));
  izvedeno.length = 0;
  try { await fn(root); } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
};

describe("enojna potrditev in zasebni podatki", () => {
  it("po branju zasebnega izida zunanje orodje vpraša, čeprav je naloga že potrjena", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: ORODJA, klicModela: model(["beri_zasebno", "splet_x"]) });
      const n = await o.nova({ cilj: "Preberi in poišči.", tip: "programiranje", enojnaPotrditev: true });
      await o.odobriNalogo(n.id);
      const s = await o.teci(n.id);
      assert.ok(!izvedeno.includes("splet_x"), `zunanje orodje je steklo po zasebnem izidu: ${izvedeno.join(",")}`);
      assert.equal(s.faza, "caka-potrditev");
    });
  });

  it("brez zasebnih podatkov enojna potrditev še vedno spusti korak (vedenje 0.2.26 ostane)", async () => {
    await zMapo(async (root) => {
      const o = ustvariOrkestrator(root, { ...brez, orodja: ORODJA, klicModela: model(["uredi_x"]) });
      const n = await o.nova({ cilj: "Popravi.", tip: "programiranje", enojnaPotrditev: true });
      await o.odobriNalogo(n.id);
      await o.teci(n.id);
      assert.deepEqual(izvedeno, ["uredi_x"]);
    });
  });
});
