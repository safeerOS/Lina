import assert from "node:assert/strict";
import { test } from "node:test";
import { tonFaze } from "./faza-znacka.ts";

test("C5: faze naloge imajo razlicne tone", () => {
  assert.deepEqual(["tece", "caka-potrditev", "caka-lastnika", "napaka", "koncano", "ustavljeno"].map(tonFaze), ["dela", "caka", "caka", "napaka", "koncano", "mirno"]);
});
