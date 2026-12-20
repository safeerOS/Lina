/** Lastnik 20. 12. 2026: en sistem stanj (ena barva, ena ikona, ena beseda), dolocen enkrat; po »Ustavi« nikoli dve stanji hkrati. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { en2, sl2 } from "./besedila.ts";
import { OPIS_STANJA, stanjeDela, stanjeVrstice, stanjeZanke, type StanjeDela } from "./stanje-dela.ts";

const beri = (pot: string) => readFileSync(new URL(pot, import.meta.url), "utf8");
const mirno = { line: "pripravljena" as const, ustavljeno: false, napaka: false, cakaNate: false, imaOdgovor: false };

test("vsako stanje: barva iz obstojecih spremenljivk, obstojeca ikona, ena beseda v sl in en", () => {
  const domov = beri("./domov.tsx");
  const besede = new Set<string>();
  const ikone = new Set<string>();
  for (const [ime, o] of Object.entries(OPIS_STANJA)) {
    assert.match(o.barva, /^var\(--color-(ink|moss|brass|signal)\)$/, ime);
    assert.match(domov, new RegExp(`\\n  ${o.ikona}: <`), `ikona ${o.ikona} je v IKONE`);
    assert.ok(sl2[o.beseda].split(" ").length <= 2 && sl2[o.beseda].length <= 12, `kratko ime stanja: ${sl2[o.beseda]}`);
    assert.ok(en2[o.beseda]);
    besede.add(sl2[o.beseda]);
    ikone.add(o.ikona);
  }
  assert.equal(besede.size, 7);
  assert.equal(ikone.size, 7);
  assert.equal(sl2[OPIS_STANJA.caka.beseda], "Čaka nate");
});

test("po Ustavi je stanje »ustavljeno«, nikoli »pripravljena«; novo posiljanje ga zamenja", () => {
  assert.equal(stanjeDela({ ...mirno, ustavljeno: true }), "ustavljeno");
  assert.equal(stanjeDela({ ...mirno, ustavljeno: true, imaOdgovor: true, napaka: true }), "ustavljeno");
  assert.equal(stanjeDela({ ...mirno, ustavljeno: true, line: "razmisljam" }), "razmislja");
  assert.equal(stanjeDela({ ...mirno, ustavljeno: true, line: "izvajam" }), "ustavljeno", "naloga v ozadju ne skrije ustavitve");
});

test("ostala stanja kartice", () => {
  assert.equal(stanjeDela(mirno), "pripravljena");
  assert.equal(stanjeDela({ ...mirno, imaOdgovor: true }), "koncano");
  assert.equal(stanjeDela({ ...mirno, imaOdgovor: true, cakaNate: true }), "caka");
  assert.equal(stanjeDela({ ...mirno, napaka: true, cakaNate: true }), "napaka");
  assert.equal(stanjeDela({ ...mirno, line: "nedosegljiva" }), "napaka");
  assert.equal(stanjeDela({ ...mirno, line: "izvajam" }), "izvaja");
  assert.equal(stanjeDela({ ...mirno, line: "poslusam" }), "izvaja");
});

test("zanka in vrstice napredka uporabljajo ista stanja", () => {
  const z: Record<string, StanjeDela> = { dela: "izvaja", caka_potrditev: "caka", caka_tebe: "caka", polovica: "caka", koncano: "koncano", ustavljeno: "ustavljeno", mirno: "pripravljena" };
  for (const [f, s] of Object.entries(z)) assert.equal(stanjeZanke(f), s, f);
  assert.equal(stanjeVrstice("delam: uredi mapo · merila 1/3"), "izvaja");
  assert.equal(stanjeVrstice("narejeno: uredi mapo"), "koncano");
  assert.equal(stanjeVrstice("ni narejeno: uredi mapo"), "napaka");
  assert.equal(stanjeVrstice("nekaj drugega"), null);
});

test("stanje se izrise samo z ZnackaStanja (kartica, trak zanke, plosca pozornosti)", () => {
  for (const d of ["./pogovor.tsx", "./nadzor-zanke.tsx", "./pozornost.tsx"]) assert.match(beri(d), /<ZnackaStanja /, d);
  const pogovor = beri("./pogovor.tsx");
  assert.doesNotMatch(pogovor, /setNapaka\(t\("pogovorUstavljeno"\)\)/, "Ustavljeno ni vec rdeca napaka ob piki »Pripravljena«");
  assert.match(pogovor, /t2\("sdUstavljenoVrstica"\)/);
});
