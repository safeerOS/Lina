import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { optimizirajVnos } from "./optimizacija-vnosa.ts";

describe("optimizacija vnesenih podatkov uporabnika (desktop)", () => {
  it("odstrani nevidne znake in stisne podvojene vrstice ter ohrani bloke kode", () => {
    const surovo = "Pozdrav\u200B\r\n\r\n\r\nNapaka 502\nNapaka 502\nNapaka 502\n```ts\nconst x = 1;\nconst x = 1;\n```";
    const r = optimizirajVnos(surovo);
    assert.equal(r.besedilo.includes("\u200B"), false);
    assert.equal(r.besedilo.includes("\n\n\n"), false);
    assert.match(r.besedilo, /ponovljena vrstica/);
    assert.equal((r.besedilo.match(/const x = 1;/g) ?? []).length, 2);
  });

  it("pri predolgem vnosu ohrani začetek in konec", () => {
    const dolg = `ZACETEK_KLJUCNO ${"a".repeat(5000)} KONEC_NAPAKA_404`;
    const r = optimizirajVnos(dolg, 1000);
    assert.equal(r.skrajsano, true);
    assert.equal(r.besedilo.startsWith("ZACETEK_KLJUCNO"), true);
    assert.equal(r.besedilo.endsWith("KONEC_NAPAKA_404"), true);
  });
});
