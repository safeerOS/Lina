import assert from "node:assert/strict";
import { test } from "node:test";
import { razdeliZaTelefon, skrajsajZaTelefon } from "./asistent-streznik.server.ts";

test("dolg odgovor je za telefon skrajšan pod mejo razčlenjevalnika, kratek ostane", () => {
  const d = { vrsta: "izid" as const, st: 1, ok: true, besedilo: "a".repeat(7899) + "😀".repeat(1000) };
  const s = skrajsajZaTelefon(d);
  assert.ok(s.besedilo.length <= 8000);
  assert.ok(s.besedilo.endsWith("(Odgovor je za telefon skrajšan.)"));
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(s.besedilo), false);
  assert.equal(skrajsajZaTelefon({ besedilo: "kratko" }).besedilo, "kratko");
});

test("dolg odgovor pride telefonu v celoti, v delih pod mejo; konec naloge je zadnji del", () => {
  const celo = `${"beseda ".repeat(2000)}\n\n${"a".repeat(9000)}${"😀".repeat(5000)}`;
  const deli = razdeliZaTelefon({ vrsta: "izid", ok: true, besedilo: celo }) as Array<{ vrsta: string; besedilo: string; ok?: boolean }>;
  assert.equal(deli.map((d) => d.besedilo).join(""), celo);
  for (const d of deli) {
    assert.ok(d.besedilo.length > 0 && d.besedilo.length <= 8000);
    assert.equal(/[\uD800-\uDBFF]$/.test(d.besedilo), false);
  }
  assert.deepEqual(deli.map((d) => d.vrsta), [...deli.slice(1).map(() => "stanje"), "izid"]);
  assert.equal(deli.at(-1)!.ok, true);
  assert.equal(razdeliZaTelefon({ vrsta: "stanje", besedilo: "kratko" }).length, 1);
});

test("noben del ne preseže meje, tudi ko je odstavek natanko na meji", () => {
  for (const mesto of [7897, 7898, 7899, 7900, 7998, 7999, 8000]) {
    const celo = `${"a".repeat(mesto)}\n\n${"b".repeat(9000)}`;
    const deli = razdeliZaTelefon({ vrsta: "izid", ok: true, besedilo: celo }) as Array<{ besedilo: string }>;
    assert.equal(deli.map((d) => d.besedilo).join(""), celo);
    for (const d of deli) assert.ok(d.besedilo.length <= 7900, `${mesto}: ${d.besedilo.length}`);
  }
});
