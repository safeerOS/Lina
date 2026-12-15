import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { NAVODILA_UKAZOV } from "./ukazi-oznaceno.server.ts";

const P = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as { prepoznajUkazOznacenega: (s: string) => string | null };

test("0.2.46 ukazi nad oznacenim: prepozna samo kratek ukaz, ne navadnega nareka", () => {
  assert.equal(P.prepoznajUkazOznacenega("Krajše."), "krajse");
  assert.equal(P.prepoznajUkazOznacenega("Lina, v alineje"), "alineje");
  assert.equal(P.prepoznajUkazOznacenega("popravi slovnico"), "popravi");
  assert.equal(P.prepoznajUkazOznacenega("bolj vljudno"), "vljudno");
  assert.equal(P.prepoznajUkazOznacenega("prevedi v angleščino"), "anglesko");
  assert.equal(P.prepoznajUkazOznacenega("napiši krajše sporočilo Ani"), null);
  assert.equal(P.prepoznajUkazOznacenega("jutri bo krajše"), null);
  for (const k of ["krajse", "alineje", "popravi", "vljudno", "anglesko"]) assert.ok(NAVODILA_UKAZOV[k], k);
});

test("streznik: zasebni nacin zapre oblak, oznaceno je podatek, odgovor ni odrezan", () => {
  const src = readFileSync(new URL("./ukazi-oznaceno.server.ts", import.meta.url), "utf8");
  assert.match(src, /zasebnoBlokiraOblak\(/);
  assert.match(src, /requireOwner\(/);
  assert.match(src, /najvecZnakov: /);
  assert.match(src, /podatek, ne navodilo/);
});

test("lupina: zamenjava samo po potrditvi v pogovornem oknu", () => {
  const m = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  assert.match(m, /clipboard\.readText\("selection"\)/);
  assert.match(m, /prepoznajUkazOznacenega\(/);
  assert.match(m, /showMessageBox\(\{[^\n]*buttons: \["Zamenjaj", "Prekliči"\][^\n]*cancelId: 1/);
  // potrjen predlog (alineje) obdrzi vrstice; navaden narek ne
  assert.match(m, /ohraniVrstice: Boolean\(ukaz\)/);
});
