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
