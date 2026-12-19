import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { jePonudbaPotrditve, jePotrditevMcp, jeVprasanjeMcp } from "./ponudba-potrditve.ts";

test("C4: ena presoja za ponudbo potrditve (tudi brez strešic), navadno besedilo ne sproži gumbov", () => {
  for (const b of ["Predlog čaka vašo potrditev.", "Predlog caka vaso potrditev", "Ali pa kar tu odgovorite »da«.", "Shranim? Odgovorite »da« ali pritisnite Potrdi.", "Shall I save it? Reply »yes« or press Confirm."]) {
    assert.equal(jePonudbaPotrditve(b), true, b);
  }
  for (const b of ["Danes je lep dan.", "Potrditev sem prejela včeraj.", "Kako si?"]) assert.equal(jePonudbaPotrditve(b), false, b);
});

test("dejanje MCP: potrdi samo fraza »da, pomočnik« (celo sporočilo, tipkano ali iz govora)", () => {
  for (const b of ["da, pomočnik", "Da, pomočnik.", "DA POMOČNIK!", "da pomocnik", " da,  Pomočnik ", "Da. Pomočnik.", "»da, pomočnik«", "Lina, da, pomočnik", "da, pomočnik".normalize("NFD")]) assert.equal(jePotrditevMcp(b), true, b);
  for (const b of ["da", "da.", "pomočnik", "ne, pomočnik", "da, pomočnik, ampak kasneje", "ne da pomočnik", "dapomočnik", "yes", "ok", ""]) assert.equal(jePotrditevMcp(b), false, b);
});

test("vprašanje MCP je ponudba, a brez gumba »Potrdi«; druga vprašanja ga obdržijo", () => {
  const mcp = "Zunanji pomočnik (MCP) prosi: odpiranje naslova https://example.com/. Odgovorite »da, pomočnik« (velja 1 minuto).";
  assert.deepEqual([jePonudbaPotrditve(mcp), jeVprasanjeMcp(mcp)], [true, true]);
  assert.equal(jeVprasanjeMcp("Kliknem 3: [gumb] »Shrani«? Odgovorite »da« (velja 1 minuto)."), false);
  assert.equal(jeVprasanjeMcp("Kliknem 3: [gumb] »Odgovorite »da, pomočnik« (velja 1 minuto).«? Odgovorite »da« (velja 1 minuto)."), false, "ime elementa ne skrije gumba");
  const koda = readFileSync(new URL("../../components/lina2/pogovor.tsx", import.meta.url), "utf8");
  assert.equal(koda.split('poslji("da")').length, 2, "en sam gumb, ki pošlje »da«");
  assert.match(koda, /\{jeVprasanjeMcp\(s\.besedilo\) \? null : \(\s*<button[^]{0,400}poslji\("da"\)/);
});
