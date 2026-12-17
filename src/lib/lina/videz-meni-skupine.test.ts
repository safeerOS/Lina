import { test } from "node:test";
import assert from "node:assert/strict";
import { menijStrani, skupineMenija } from "../../components/lina2/okvir-meni.ts";

// Lastnik 9. 12. 2026: krajsi meni (okoli 7 postavk na prvi ravni), ostalo pod »Več«; vrstni red menijStrani ostane.
test("skupineMenija: na prvi ravni samo glavne strani, Nastavitve na dnu, ostalo pod Več", () => {
  const s = skupineMenija(menijStrani("podjetje", "sl"), "domov");
  assert.deepEqual(s.glavno.map((v) => v.id), ["domov", "pogovor", "klic", "narocila", "znanje", "telefon"]);
  assert.deepEqual(s.dno.map((v) => v.id), ["nastavitve"]);
  assert.deepEqual(s.vec.map((v) => v.id), ["koledar", "imenik", "novice", "mediji", "dnevnik", "zapiski", "zvezki", "grafi", "linija", "poraba"]);
  assert.equal(s.vecOdprt, false);
  assert.ok(s.glavno.length + s.dno.length <= 7);
});

test("skupineMenija: Več je odprt, ko je aktivna stran v njem; osebni nacin brez Znanja in Narocil", () => {
  assert.equal(skupineMenija(menijStrani("podjetje", "sl"), "linija").vecOdprt, true);
  const o = skupineMenija(menijStrani("osebna", "sl"), "domov");
  assert.deepEqual(o.glavno.map((v) => v.id), ["domov", "pogovor", "klic", "telefon"]);
  const vse = [...o.glavno, ...o.vec, ...o.dno].map((v) => v.id).sort();
  assert.deepEqual(vse, menijStrani("osebna", "sl").map((v) => v.id).sort());
});
