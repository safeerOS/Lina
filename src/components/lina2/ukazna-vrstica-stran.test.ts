/**
 * Pregled 20. 12. 2026 (1): ukazna vrstica je ob vsakem delu oznake odprla stran (»k« in »a« Koledar, »po« Pogovor), zato sporocilo
 * Lini ni prislo do nje. Stran odpre samo CELA oznaka (sl ali en, brez stresic) ali izrecni »odpri / pojdi na / open / go to <stran>«.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { najdiStran } from "./okvir-meni.ts";

test("del oznake ni ime strani: gre Lini kot sporocilo", () => {
  for (const q of ["k", "a", "po", "pokliči", "pokliči Petra", "odpri okno", "odpri k", "kol", "open", "odpri"]) {
    assert.equal(najdiStran(q, "podjetje", "sl"), undefined, q);
    assert.equal(najdiStran(q, "osebna", "en"), undefined, q);
  }
});

test("cela oznaka (sl ali en, brez stresic in velikih crk) odpre stran", () => {
  assert.equal(najdiStran("koledar", "podjetje", "sl"), "koledar");
  assert.equal(najdiStran("  Koledar ", "podjetje", "sl"), "koledar");
  assert.equal(najdiStran("calendar", "podjetje", "sl"), "koledar");
  assert.equal(najdiStran("Naročila", "podjetje", "sl"), "narocila");
  assert.equal(najdiStran("racunalnik", "osebna", "sl"), "racunalnik");
});

test("izrecni ukaz odpre stran; skrita stran nacina ostane skrita", () => {
  assert.equal(najdiStran("odpri koledar", "podjetje", "sl"), "koledar");
  assert.equal(najdiStran("Pojdi na  nastavitve", "podjetje", "sl"), "nastavitve");
  assert.equal(najdiStran("open settings", "podjetje", "en"), "nastavitve");
  assert.equal(najdiStran("go to calendar", "podjetje", "en"), "koledar");
  assert.equal(najdiStran("odpri računalnik", "podjetje", "sl"), "racunalnik");
  assert.equal(najdiStran("odpri znanje", "osebna", "sl"), undefined);
});
