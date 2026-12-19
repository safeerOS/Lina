import { test } from "node:test";
import assert from "node:assert/strict";
import { menijStrani, skupineMenija } from "../../components/lina2/okvir-meni.ts";

// Lastnik 19. 12. 2026 (»Da« na posvet Grok in agy): prva raven pet strani v tem vrstnem redu, Nastavitve na dnu, ostalo pod »Več«.
test("skupineMenija: na prvi ravni Domov, Pogovor, Klici, Koledar, Imenik; Nastavitve na dnu, ostalo pod Več", () => {
  const s = skupineMenija(menijStrani("podjetje", "sl"), "domov");
  assert.deepEqual(s.glavno.map((v) => v.id), ["domov", "pogovor", "klic", "koledar", "imenik"]);
  assert.deepEqual(s.dno.map((v) => v.id), ["nastavitve"]);
  assert.deepEqual(s.vec.map((v) => v.id), ["novice", "mediji", "narocila", "znanje", "dnevnik", "zapiski", "zvezki", "grafi", "telefon", "linija", "poraba"]);
  assert.equal(s.vecOdprt, false);
  assert.ok(s.glavno.length + s.dno.length <= 7);
});

test("skupineMenija: Več je odprt, ko je aktivna stran v njem; osebni nacin brez Znanja in Narocil", () => {
  assert.equal(skupineMenija(menijStrani("podjetje", "sl"), "linija").vecOdprt, true);
  const o = skupineMenija(menijStrani("osebna", "sl"), "domov");
  assert.deepEqual(o.glavno.map((v) => v.id), ["domov", "pogovor", "klic", "koledar", "imenik"]);
  const vse = [...o.glavno, ...o.vec, ...o.dno].map((v) => v.id).sort();
  assert.deepEqual(vse, menijStrani("osebna", "sl").map((v) => v.id).sort());
});
