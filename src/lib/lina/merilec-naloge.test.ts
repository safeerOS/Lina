/** Merilec naloge: ena vrstica za model po vsakem obratu (korak, kontekst, poraba, čas). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vrsticaMerilca } from "./merilec-naloge.ts";

const P = { najvecKorakov: 40, najvecZetonov: 400_000, rokMs: 45 * 60_000 };

describe("merilec naloge", () => {
  it("ena vrstica s korakom, kontekstom, porabo in časom glede na meje", () => {
    const v = vrsticaMerilca({ korak: 7, znakovKonteksta: 49_200, vhod: 40_000, izhod: 8_100, casMs: 3 * 60_000 + 20_000 }, P);
    assert.equal(v, "[merilec] korak 7/40 · kontekst ≈12,3K žetonov · poraba 48,1K/400K žetonov · čas 3 min/45 min");
    assert.equal(v.includes("\n"), false);
  });

  it("neomejeni koraki (0) in majhne vrednosti: brez meje korakov, brez K pod tisoč", () => {
    assert.equal(
      vrsticaMerilca({ korak: 1, znakovKonteksta: 400, vhod: 90, izhod: 10, casMs: 20_000 }, { ...P, najvecKorakov: 0 }),
      "[merilec] korak 1 · kontekst ≈100 žetonov · poraba 100/400K žetonov · čas 0 min/45 min",
    );
  });

  it("neveljavne vrednosti (NaN, negativno, neskončno) dajo 0, ne pokvarjene vrstice", () => {
    const v = vrsticaMerilca({ korak: Number.NaN, znakovKonteksta: -5, vhod: Number.POSITIVE_INFINITY, izhod: Number.NaN, casMs: -1 }, P);
    assert.equal(v, "[merilec] korak 0/40 · kontekst ≈0 žetonov · poraba 0/400K žetonov · čas 0 min/45 min");
  });

  it("T-10: naloga brez meje (0) ne pokaze stropa zetonov in casa, model ne konca zaradi porabe", () => {
    assert.equal(
      vrsticaMerilca({ korak: 7, znakovKonteksta: 400, vhod: 373_000, izhod: 500, casMs: 180_000 }, { najvecKorakov: 0, najvecZetonov: 0, rokMs: 0 }),
      "[merilec] korak 7 · kontekst ≈100 žetonov · poraba 373,5K žetonov · čas 3 min · brez meje: ne končaj zaradi porabe",
    );
  });
});
