/**
 * Lina 0.2.44 Z2: med tekoco nalogo racunalnik ne zaspi (zapora spanja prek lupine); ob zbujenju iz spanja naloga dobi dogodek
 * »racunalnik je spal«, da telefon vidi, zakaj je naloga zamrznila.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { javiSpanje, ustvariZaporoSpanja } from "./zapora-spanja.server.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";

describe("zapora spanja", () => {
  it("prva zapora vklopi, zadnja sprostitev izklopi; vmes ne ponavlja", () => {
    const poslano: boolean[] = [];
    const z = ustvariZaporoSpanja({ posljiLupini: (v) => { poslano.push(v); return true; }, nadzor: false });
    const a = z.zapri();
    const b = z.zapri();
    assert.deepEqual(poslano, [true]);
    a();
    a(); // dvojna sprostitev ne sme zmanjsati stevca dvakrat
    assert.deepEqual(poslano, [true]);
    b();
    assert.deepEqual(poslano, [true, false]);
  });

  it("zbujenje: vrzel med utripi nad pragom javi, kolikokrat in koliko minut je trajalo spanje", () => {
    let cas = 1_000_000;
    let tik: () => void = () => undefined;
    const javljeno: number[] = [];
    const z = ustvariZaporoSpanja({
      posljiLupini: () => true,
      zdaj: () => cas,
      casovnik: { nastavi: (f) => { tik = f; return 1; }, pocisti: () => undefined },
      obSpanju: (min) => javljeno.push(min),
    });
    const sprosti = z.zapri();
    cas += 5_000; tik();
    assert.deepEqual(javljeno, []);
    cas += 10 * 60_000; tik();
    assert.equal(javljeno.length, 1);
    assert.ok(javljeno[0]! >= 9);
    sprosti();
  });

  it("brez kanala lupine zapora ne pade (vrne false, naloga tece naprej)", () => {
    const z = ustvariZaporoSpanja({ posljiLupini: () => false, nadzor: false });
    assert.doesNotThrow(() => z.zapri()());
  });
});

describe("orkestrator drzi zaporo spanja med nalogo", () => {
  it("zapora je vklopljena, dokler naloga tece, in sproscena po koncu", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-spanje-"));
    try {
      const stanje: boolean[] = [];
      let steje = 0;
      const z = ustvariZaporoSpanja({ posljiLupini: (v) => { stanje.push(v); return true; }, nadzor: false });
      const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
      const o = ustvariOrkestrator(root, {
        ...brez, zaporaSpanja: z, orodja: [],
        klicModela: async () => { steje++; assert.deepEqual(stanje, [true], "zapora ni vklopljena med korakom"); return { ok: true as const, besedilo: "Koncano.", klici: [], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" as const }; },
      });
      const n = await o.nova({ cilj: "Reci kratko.", tip: "programiranje" });
      await o.odobriNalogo(n.id);
      await o.teci(n.id);
      assert.equal(steje > 0, true);
      assert.deepEqual(stanje, [true, false]);
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});

describe("zbujenje javi nalogi", () => {
  it("tekoca naloga dobi dogodek »Racunalnik je spal«", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "lina-spanje2-"));
    try {
      const brez = { oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000 } as const;
      let sprosti: () => void = () => undefined;
      const caka = new Promise<void>((r) => { sprosti = r; });
      const o = ustvariOrkestrator(root, {
        ...brez, orodja: [],
        klicModela: async () => { await caka; return { ok: true as const, besedilo: "Koncano.", klici: [], usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: "konec" as const }; },
      });
      const n = await o.nova({ cilj: "Pocakaj.", tip: "programiranje" });
      await o.odobriNalogo(n.id);
      const tek = o.teci(n.id);
      await new Promise((r) => setTimeout(r, 100));
      javiSpanje(12);
      await new Promise((r) => setTimeout(r, 200));
      sprosti();
      const s = await tek;
      assert.ok(s.dogodki.some((d: { besedilo: string }) => /Računalnik je spal/.test(d.besedilo)), JSON.stringify(s.dogodki.map((d: { besedilo: string }) => d.besedilo)));
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});
