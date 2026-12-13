import assert from "node:assert/strict";
import { test } from "node:test";
import { jePonudbaPotrditve } from "./ponudba-potrditve.ts";

test("C4: ena presoja za ponudbo potrditve (tudi brez strešic), navadno besedilo ne sproži gumbov", () => {
  for (const b of ["Predlog čaka vašo potrditev.", "Predlog caka vaso potrditev", "Ali pa kar tu odgovorite »da«.", "Shranim? Odgovorite »da« ali pritisnite Potrdi.", "Shall I save it? Reply »yes« or press Confirm."]) {
    assert.equal(jePonudbaPotrditve(b), true, b);
  }
  for (const b of ["Danes je lep dan.", "Potrditev sem prejela včeraj.", "Kako si?"]) assert.equal(jePonudbaPotrditve(b), false, b);
});
