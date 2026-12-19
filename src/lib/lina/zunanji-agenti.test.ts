import { test } from "node:test";
import assert from "node:assert/strict";
import { lastnikZahtevaZunanjegaAgenta as z } from "./zunanji-agenti.ts";

test("Lina dela sama, razen ce lastnik izrecno omeni agenta", () => {
  assert.equal(z("Popravi napako v app.ts"), false);
  assert.equal(z(""), false);
  assert.equal(z(undefined), false);
  assert.equal(z("Naj Claude Code popravi napako"), true);
  assert.equal(z("uporabi codex"), true);
  assert.equal(z("dodeli nalogo zunanjemu agentu"), true);
});

test("A3: omemba agenta ni naročilo za predajo; izrecna predaja je", () => {
  assert.equal(z("Popravi napako v agentu za klice in zaženi teste"), false);
  assert.equal(z("Preberi kodo pomočnika za Slack in jo razloži"), false);
  assert.equal(z("Kaj je Claude Code?"), false);
  assert.equal(z("Daj to nalogo Claudu"), true);
  assert.equal(z("Pošlji to pomočniku"), true);
  assert.equal(z("Naredi to s Claude Codom"), true);
  assert.equal(z("hand it off to codex"), true);
});
