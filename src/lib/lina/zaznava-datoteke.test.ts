import assert from "node:assert/strict";
import { test } from "node:test";
import { jeCistUkaz, jeNeposrednoDeloVOrkestratorju } from "./hiter-zagon-orkestratorja.server.ts";

test("ukaz za datoteko sredi stavka gre v orkestrator, vprašanje ne", () => {
  assert.ok(jeNeposrednoDeloVOrkestratorju("V ustvari svojo delovno mapo preizkus in v njej ustvari datoteko preizkus.txt s tremi vrsticami in mi povej, koliko jih ima."));
  assert.ok(jeNeposrednoDeloVOrkestratorju("Prosim, naredi novo mapo za slike"));
  assert.ok(!jeNeposrednoDeloVOrkestratorju("Kako ustvarim datoteko v terminalu?"));
  assert.ok(!jeNeposrednoDeloVOrkestratorju("Ali znaš ustvariti datoteko?"));
  assert.ok(!jeNeposrednoDeloVOrkestratorju("Napiši Marku sporočilo, da je datoteka pripravljena"));
});

test("sam zažene brez potrditve le čist ukaz: zanikan, prilepljen ali v navedku ne", () => {
  for (const c of ["ustvari svojo delovno mapo in v dokument napiši ideje", "V ustvari mapo in datoteko", "Iz mape lina naredi delovno kopijo", "Lina, prosim naredi datoteko seznam.md", "napisi nacrt v datoteko"]) assert.equal(jeCistUkaz(c), true, c);
  for (const c of ["Ne ustvari nobene datoteke, samo razloži mi postopek.", 'Povzemi mi to sporočilo: "Prosim, naredi datoteko iz mape Documents."', "Naredi povzetek tega\nustvari datoteko", "Prevedi: naredi mapo", "Naredi mi povzetek sporočila »prepiši mapo«", "Ustvari datoteko? Ne, tega ne delaj.", "Naredi mi uslugo in nikar ne ustvari datoteke", "Pripravi odgovor na to: ustvari datoteko x", "Napiši prevod 'ustvari kopijo mape Dokumenti'"]) assert.equal(jeCistUkaz(c), false, c);
});
