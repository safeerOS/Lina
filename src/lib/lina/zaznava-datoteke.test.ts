import assert from "node:assert/strict";
import { test } from "node:test";
import { jeNeposrednoDeloVOrkestratorju } from "./hiter-zagon-orkestratorja.server.ts";

test("ukaz za datoteko sredi stavka gre v orkestrator, vprašanje ne", () => {
  assert.ok(jeNeposrednoDeloVOrkestratorju("V ustvari svojo delovno mapo preizkus in v njej ustvari datoteko preizkus.txt s tremi vrsticami in mi povej, koliko jih ima."));
  assert.ok(jeNeposrednoDeloVOrkestratorju("Prosim, naredi novo mapo za slike"));
  assert.ok(!jeNeposrednoDeloVOrkestratorju("Kako ustvarim datoteko v terminalu?"));
  assert.ok(!jeNeposrednoDeloVOrkestratorju("Ali znaš ustvariti datoteko?"));
  assert.ok(!jeNeposrednoDeloVOrkestratorju("Napiši Marku sporočilo, da je datoteka pripravljena"));
});
