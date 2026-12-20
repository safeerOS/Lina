import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stanjeLine, PrekinitevGovora, StevecNedosegljivosti, jeDelo } from "./stanje-line.ts";

const nic = { nedosegljiva: false, poslusam: false, prepisujem: false, govori: false, caka: false, izvaja: false };

test("vidno stanje Line: eno stanje, prednost ima tisto, kar uporabnik najbolj potrebuje vedeti", () => {
  assert.equal(stanjeLine(nic), "pripravljena");
  assert.equal(stanjeLine({ ...nic, izvaja: true }), "izvajam");
  assert.equal(stanjeLine({ ...nic, izvaja: true, caka: true }), "razmisljam");
  assert.equal(stanjeLine({ ...nic, caka: true, govori: true }), "govorim");
  assert.equal(stanjeLine({ ...nic, govori: true, prepisujem: true }), "prepisujem");
  assert.equal(stanjeLine({ ...nic, prepisujem: true, poslusam: true }), "poslusam");
  assert.equal(stanjeLine({ ...nic, poslusam: true, nedosegljiva: true }), "nedosegljiva");
});

test("jeDelo: samo tekoce delo (delam/preverjam), ne koncano", () => {
  assert.equal(jeDelo(["delam: x · merila 1/2"]), true);
  assert.equal(jeDelo(["checking: x"]), true);
  assert.equal(jeDelo(["narejeno: x · dokaz: merila 1/1 (a)"]), false);
  assert.equal(jeDelo([]), false);
});

test("prekinjanje z govorom: Lina utihne sele po neprekinjenem govoru uporabnika (odmev in klik ne prekineta)", () => {
  const p = new PrekinitevGovora(300);
  assert.equal(p.okvir(true, 0), false);
  assert.equal(p.okvir(true, 150), false);
  assert.equal(p.okvir(false, 200), false); // kratek sunek (odmev, klik) se ponastavi
  assert.equal(p.okvir(true, 400), false);
  assert.equal(p.okvir(true, 650), false);
  assert.equal(p.okvir(true, 720), true, "300 ms neprekinjenega govora prekine Lino");
  assert.equal(p.okvir(true, 800), false, "prekine samo enkrat");
});

test("Grok 15. 12.: vrzel med okvirji (zavihek v ozadju) ponastavi stetje - en okvir po premoru ne prekine", () => {
  const p = new PrekinitevGovora(300);
  assert.equal(p.okvir(true, 0), false);
  assert.equal(p.okvir(true, 2000), false, "okvir po 2 s premora ni 2 s govora");
  assert.equal(p.okvir(true, 2100), false);
  assert.equal(p.okvir(true, 2320), true);
});

test("Grok 15. 12.: nedosegljiva sele po dveh zaporednih omreznih padcih", () => {
  const s = new StevecNedosegljivosti();
  assert.equal(s.padec(true), false);
  assert.equal(s.padec(true), true);
  assert.equal(s.uspeh(), false);
  assert.equal(s.padec(false), false, "zavrnitev zahteve ni nedosegljivost");
  assert.equal(s.padec(true), false);
});

test("pogovor.tsx: vidna oznaka stanja, nedosegljiva ob omrezni napaki, prekinjanje samo med glasovnim odgovorom", () => {
  const src = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  // lastnik 20. 12. 2026: kompaktni pogled (Domov) ima stanje v glavi okna; oba pogleda rise ista ZnackaStanja (stanje-dela.ts)
  assert.equal((src.match(/<ZnakStanja /g) ?? []).length, 1, "vrstica stanja v polnem pogledu");
  assert.equal((src.match(/<ZnackaStanja /g) ?? []).length, 2, "enotna znacka v kompaktnem in polnem pogledu");
  assert.match(src, /setNedosegljiva\(nedosegljivost\.padec\(e instanceof TypeError\)\)/, "nedosegljiva samo ob omreznih napakah, ne ob zavrnitvi");
  assert.match(src, /Array\.isArray\(o\?\.vrstice\)/, "neveljaven odgovor ne podre izrisa");
  const uts = src.slice(src.indexOf("function utisaj"), src.indexOf("async function izgovori"));
  assert.match(uts, /zapriPrekinjanje\.current\?\.\(\)/, "utisaj sinhrono zapre mikrofon za prekinjanje (pred novim snemanjem)");
  assert.match(src, /\} catch \{\s*zapri\(\);/, "napaka po getUserMedia zapre tok");
  assert.match(src, /if \(!aktivno\) utisaj\(\)/, "zaprto okno utisa Lino in zapre mikrofon");
  assert.doesNotMatch(src, /<ul data-napredek-nalog="true" aria-live/, "eno vljudno obmocje, ne podvojeno");
  assert.match(src, /if \(!govori\) return;[\s\S]{0,700}omejitveMikrofona\(\)/, "mikrofon za prekinjanje samo, ko Lina govori");
  assert.match(src, /prekinitev\.okvir\([\s\S]{0,200}utisaj\(\);[\s\S]{0,80}zacniSnemanje\("prekinitev"\)/);
  assert.match(src, /getTracks\(\)\.forEach\(\(s\) => s\.stop\(\)\)[\s\S]{0,40}cancelAnimationFrame/, "poslusanje za prekinitev se ob koncu govora zapre");
});

test("besedila stanja v vseh jezikih datoteke", () => {
  const b = readFileSync(new URL("../../lib/lina/besedila.ts", import.meta.url), "utf8");
  for (const k of ["stanjePripravljena", "stanjePoslusam", "stanjePrepisujem", "stanjeGovorim", "stanjeRazmisljam", "stanjeIzvajam", "stanjeNedosegljiva"]) {
    assert.equal((b.match(new RegExp(`\\b${k}:`, "g")) ?? []).length, 2, k);
  }
});
