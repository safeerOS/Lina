import assert from "node:assert/strict";
import { test } from "node:test";
import { skrajsajZaTelefon } from "./asistent-streznik.server.ts";

test("dolg odgovor je za telefon skrajšan pod mejo razčlenjevalnika, kratek ostane", () => {
  const d = { vrsta: "izid" as const, st: 1, ok: true, besedilo: "a".repeat(7899) + "😀".repeat(1000) };
  const s = skrajsajZaTelefon(d);
  assert.ok(s.besedilo.length <= 8000);
  assert.ok(s.besedilo.endsWith("(Odgovor je za telefon skrajšan.)"));
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(s.besedilo), false);
  assert.equal(skrajsajZaTelefon({ besedilo: "kratko" }).besedilo, "kratko");
});
