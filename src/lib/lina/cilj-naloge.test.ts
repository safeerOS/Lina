/**
 * Cilj naloge agenta (zamisel iz DeerFlow »Session Goals«, MIT; koda ni prevzeta): po vsakem obratu ocena cilja odloci, ali
 * Lina nalogo nadaljuje sama, ali se ustavi in zakaj. Cisto pravilo, brez izvajalca.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NAJVEC_NADALJEVANJ, NAJVEC_BREZ_NAPREDKA, odlociNadaljevanje, razberiOceno, zacetnoStanje, zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { filtrirajIzhod } from "./izhodni-filter.ts";

test("nadaljuje samo ob 'cilj-se-ni-dosezen' z dokazom", () => {
  const s = zacetnoStanje();
  const o = razberiOceno('{"ovira":"cilj-se-ni-dosezen","dokaz":"test pade v vrstici 3"}')!;
  assert.deepEqual(odlociNadaljevanje(s, o, "izid A").odlocitev, { vrsta: "nadaljuj" });
});

test("potrebuje lastnika, zunanje cakanje, padec: nikoli samodejno naprej", () => {
  for (const ovira of ["potrebuje-lastnika", "zunanje-cakanje", "napaka-izvedbe", "manjka-dokaz"] as const) {
    const d = odlociNadaljevanje(zacetnoStanje(), { ovira, dokaz: "x" }, "izid").odlocitev;
    assert.deepEqual(d, { vrsta: "ustavi", razlog: ovira });
  }
});

test("dosezeno brez dokaza ni dosezeno", () => {
  assert.equal(razberiOceno('{"ovira":"dosezeno","dokaz":""}'), null);
  assert.deepEqual(odlociNadaljevanje(zacetnoStanje(), { ovira: "dosezeno", dokaz: "184 datotek, 0 padlih" }, "izid: 184 datotek, 0 padlih").odlocitev, { vrsta: "koncano" });
  // A8 (pregled RAC-A): dokaz, ki ga v izidu ni, ni dokaz
  assert.deepEqual(odlociNadaljevanje(zacetnoStanje(), { ovira: "dosezeno", dokaz: "184 datotek, 0 padlih" }, "izid").odlocitev, { vrsta: "ustavi", razlog: "manjka-dokaz" });
});

test("strop nadaljevanj in zavora brez napredka", () => {
  let s = zacetnoStanje();
  const o = { ovira: "cilj-se-ni-dosezen" as const, dokaz: "x" };
  for (let i = 0; i < NAJVEC_NADALJEVANJ; i++) s = odlociNadaljevanje(s, o, `izid ${i}`).stanje;
  assert.deepEqual(odlociNadaljevanje(s, o, "nov").odlocitev, { vrsta: "ustavi", razlog: "strop" });
  let t = zacetnoStanje();
  let d;
  for (let i = 0; i <= NAJVEC_BREZ_NAPREDKA; i++) ({ stanje: t, odlocitev: d } = odlociNadaljevanje(t, o, "isti izid"));
  assert.deepEqual(d, { vrsta: "ustavi", razlog: "brez-napredka" });
});

test("neveljavna ocena modela je null (nikoli nadaljevanje)", () => {
  for (const v of ["", "nadaljuj", '{"ovira":"nadaljuj","dokaz":"x"}', '{"ovira":"cilj-se-ni-dosezen"}', "[1]"]) assert.equal(razberiOceno(v), null);
});

test("znane skrivnosti: cas raste linearno, tuja vsebina ne ustavi zakrivanja (pregled 26. 12. 2026)", () => {
  const G = "-----BEGIN PRIVATE KEY-----";
  for (const [zacetek, m] of [["", "eyJ-"], ["", "-eyJaaaaa"], ["", "eyJaaaaa."], ["", "a."], [G, "MIIE\n"], [G, "-----END "], ["-----BEGIN ", "PRIVATE KEY"], ["Authorization:", " "], ["Authorization: Bearer", " "], ["", "sk-"], ["", "https://hooks.slack.com/services/"]] as const) {
    const b = `${zacetek}${m.repeat(100_000 / m.length)}`;
    let cas = Infinity;
    // najboljsi od treh: drugo delo na racunalniku ni lastnost izraza
    for (let i = 0; i < 3 && cas > 300; i++) {
      const t = performance.now();
      zakrijZnaneSkrivnosti(b);
      cas = Math.min(cas, performance.now() - t);
    }
    assert.ok(cas < 300, `${JSON.stringify(zacetek + m)}: ${Math.round(cas)} ms`);
  }
});

test("JWT: skupni hitri izraz zakrije natanko to, kar najpreprostejsi; tudi sifriran zeton in predpono, ki je sama zacetek zetona", () => {
  const preprost = (b: string) => b.replace(/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}(?:\.[\w-]{5,})*/g, "[zakrito]");
  const kosi = ["eyJ", "eyJbcdef", "eyJbcdef.", "-eyJ", "-", ".", ".bcdef", ".Zq7mT", ".bcdef.", "_", "a", "bcdef", "x-", "\u010d", " ", "\n", "/", "="];
  let x = 11;
  const izb = () => kosi[(x = (x * 48271) % 2147483647) % kosi.length]!;
  let zakritih = 0;
  for (let i = 0; i < 40_000; i++) {
    const b = Array.from({ length: 4 + (i % 22) }, izb).join("");
    const p = preprost(b);
    if (p !== b) zakritih++;
    assert.equal(zakrijZnaneSkrivnosti(b), p, JSON.stringify(b));
  }
  assert.ok(zakritih > 2000, String(zakritih));
  // JWE: drugi del je sifriran kljuc, ne »eyJ«; veriga: za deli, ki so videti kot zeton, je se pravi JWT (telo in podpis ne smeta ostati)
  const jwe = ["eyJhbGciOiJkaXIi", "Zq7mTv9xKp", "sD8fGh3jW1", "aB3dEfGh1j", "kL5mNoPq2r"].join(".");
  const jwt = ["eyJhbGciOiJIUzI1", "eyJzdWIiOiIxMjM0", "Rt5yUi8oPl2k"].join(".");
  for (const b of [jwe, "eyJhbGciOiJI-eyJzdWIiOiIx.eyJzdWIiOiIx.Zq7mTv9xKp", `eyJhbGciOiJk.Zq7mTv9xKp.${jwt}`, `${jwe}.${jwt}`]) {
    assert.equal(filtrirajIzhod(b, { vsebinaKlica: true }).besedilo, "[KLJUC]", b);
    assert.equal(zakrijZnaneSkrivnosti(b), "[zakrito]", b);
  }
});
