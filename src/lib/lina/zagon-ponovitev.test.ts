/** Pregled racunalnika A4 (9. 12. 2026): zagon z zetonom se ob napaki ponovi, napake se ne pogoltnejo. Komentarji so brez sumnikov. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { poskusiVecKrat } from "./zagon.server.ts";

const brezSpanja = async () => undefined;

describe("zagon: ponovitev ob napaki", () => {
  it("korak, ki dvakrat odpove, uspe ob tretjem poskusu; izpisana je napaka", async () => {
    let klici = 0;
    const izpisi: string[] = [];
    const staro = console.error;
    console.error = (m: string) => { izpisi.push(String(m)); };
    try {
      const ok = await poskusiVecKrat("test", async () => { if (++klici < 3) throw new Error("ni se pripravljen"); }, { spi: brezSpanja });
      assert.deepEqual([ok, klici], [true, 3]);
      assert.equal(izpisi.length, 2);
      assert.match(izpisi[0]!, /ni se pripravljen/);
    } finally { console.error = staro; }
  });

  it("korak, ki vedno odpove, vrne false po vseh poskusih", async () => {
    let klici = 0;
    const staro = console.error;
    console.error = () => undefined;
    try {
      assert.equal(await poskusiVecKrat("test", async () => { klici++; throw new Error("x"); }, { poskusi: 3, spi: brezSpanja }), false);
      assert.equal(klici, 3);
    } finally { console.error = staro; }
  });

  it("vticnik: zahteva se ponovi ob zavrnitvi in 5xx, ob 200 in 403 neha", async () => {
    const { zazeniZPonovitvijo } = await import("../../../server/plugins/lina-zagon.ts");
    const zaporedje = [() => { throw new Error("ni pripravljen"); }, () => new Response("x", { status: 500 }), () => new Response("ok", { status: 200 })];
    let i = 0;
    assert.equal(await zazeniZPonovitvijo(async () => zaporedje[i++]!(), { spi: brezSpanja }), true);
    assert.equal(i, 3);
    let j = 0;
    assert.equal(await zazeniZPonovitvijo(async () => { j++; return new Response("", { status: 403 }); }, { spi: brezSpanja }), true);
    assert.equal(j, 1, "403 = ze zagnano, brez ponavljanja");
    const staro = console.error; console.error = () => undefined;
    try { assert.equal(await zazeniZPonovitvijo(async () => new Response("", { status: 500 }), { poskusi: 2, spi: brezSpanja }), false); } finally { console.error = staro; }
  });
});
