// NALOGA-85 (slepi pregled #1): ustavitev zaradi dnevne meje porabe ni krivda vescine - ne sme znizati ocene skila.
import assert from "node:assert/strict";
import { test } from "node:test";
import { NI_KRIVDA_VESCINE } from "./kalibracija-skilov.ts";

test("naloga 85: dnevna meja porabe ni krivda vescine (kalibracija je ne steje)", () => {
  assert.ok(NI_KRIVDA_VESCINE.has("dnevna-meja"));
});
