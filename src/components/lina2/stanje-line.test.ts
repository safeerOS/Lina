import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stanjeLine, PrekinitevGovora, jeDelo } from "./stanje-line.ts";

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

test("pogovor.tsx: vidna oznaka stanja, nedosegljiva ob omrezni napaki, prekinjanje samo med glasovnim odgovorom", () => {
  const src = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.equal((src.match(/<ZnakStanja /g) ?? []).length, 2, "oznaka v kompaktnem in polnem pogledu");
  assert.match(src, /setNedosegljiva\(e instanceof TypeError\)/, "nedosegljiva samo ob omrezni napaki, ne ob zavrnitvi");
  assert.match(src, /if \(!govori\) return;[\s\S]{0,400}omejitveMikrofona\(\)/, "mikrofon za prekinjanje samo, ko Lina govori");
  assert.match(src, /prekinitev\.okvir\([\s\S]{0,200}utisaj\(\);[\s\S]{0,80}zacniSnemanje\(\)/);
  assert.match(src, /getTracks\(\)\.forEach\(\(s\) => s\.stop\(\)\)[\s\S]{0,40}cancelAnimationFrame/, "poslusanje za prekinitev se ob koncu govora zapre");
});

test("besedila stanja v vseh jezikih datoteke", () => {
  const b = readFileSync(new URL("../../lib/lina/besedila.ts", import.meta.url), "utf8");
  for (const k of ["stanjePripravljena", "stanjePoslusam", "stanjePrepisujem", "stanjeGovorim", "stanjeRazmisljam", "stanjeIzvajam", "stanjeNedosegljiva"]) {
    assert.equal((b.match(new RegExp(`\\b${k}:`, "g")) ?? []).length, 2, k);
  }
});
