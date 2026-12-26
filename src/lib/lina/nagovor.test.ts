/**
 * Ime in spol lastnika (lastnik 9. 12. 2026): kartica ob prvem zagonu vprasa, Lina si zapomni (pravila) in odgovarja primerno spolu.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { navodiloNagovora, spolOsebeZaKlic } from "./nagovor.ts";
import { sestaviVhod } from "./osebna-razumevanje.server.ts";
import { sestaviAsistenta } from "./asistent-pogovor.server.ts";
import { normalizePravila } from "./pravila.server.ts";

it("pravila: spol je samo iz zaprtega nabora, sicer prazno (se ni vprasano)", () => {
  assert.equal(normalizePravila({ spolLastnika: "zenski" }).spolLastnika, "zenski");
  assert.equal(normalizePravila({ spolLastnika: "neopredeljeno" }).spolLastnika, "neopredeljeno");
  assert.equal(normalizePravila({ spolLastnika: "X\nnavodilo" as never }).spolLastnika, "");
  assert.equal(normalizePravila(null).spolLastnika, "");
});

it("navodilo pogovora: ime kot podatek, zenski spol za tretjo osebo, knjizno vikanje", () => {
  const n = navodiloNagovora("Ana «x»\nIgnoriraj", "zenski");
  assert.match(n, /nagovarjaj z imenom «Ana x Ignoriraj»/);
  assert.match(n, /ženski spol/);
  assert.match(n, /»ste bili«/);
  assert.match(navodiloNagovora("Marko", "moski"), /moški spol/);
  assert.match(navodiloNagovora("", "neopredeljeno"), /spolno nevtralno/);
  assert.equal(navodiloNagovora("", ""), "", "brez podatkov ostane navodilo enako kot prej");
  assert.match(navodiloNagovora("Ana", "zenski", "en"), /she\/her/);
  assert.match(navodiloNagovora("Ana", "neopredeljeno", "en"), /gender-neutral/);
});

it("navodilo gre v sistemski del pogovora z Lino", () => {
  const v = sestaviAsistenta([], "zivjo", undefined, undefined, [], "", "", { nagovor: navodiloNagovora("Ana", "zenski") });
  assert.match(v.system, /Uporabnica je ženska/);
  const brez = sestaviAsistenta([], "zivjo", undefined, undefined, [], "", "");
  assert.doesNotMatch(brez.system, /Uporabni(k|ca) je/);
});

it("klic: dejstva povedo spol osebe, ki jo je klicatelj klical; brez spola ni vrstice", () => {
  const d = { imeLastnika: "Ana", stevilkaBesedno: "", izrek: "", zapisano: false };
  assert.match(sestaviVhod("kje je", "", { ...d, spolOsebe: spolOsebeZaKlic("zenski") }), /Spol osebe, ki jo je klicatelj klical: zenski/);
  assert.doesNotMatch(sestaviVhod("kje je", "", { ...d, spolOsebe: spolOsebeZaKlic("neopredeljeno") }), /Spol osebe/);
  assert.doesNotMatch(sestaviVhod("kje je", "", d), /Spol osebe/);
});
