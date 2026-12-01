import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { izvediSodelovanjeModelov, jeZahtevaZaSodelovanje } from "./sodelovanje-modelov.ts";

describe("sodelovanje več API in lokalnih modelov (Orca vzorec, desktop)", () => {
  it("prepozna zahteve za sodelovanje modelov v slovenščini in angleščini", () => {
    assert.equal(jeZahtevaZaSodelovanje("Preveri z drugim modelom ta načrt migracije"), true);
    assert.equal(jeZahtevaZaSodelovanje("Uporabi sodelovanje modelov za to arhitekturo"), true);
    assert.equal(jeZahtevaZaSodelovanje("Give me a second opinion on this design"), true);
    assert.equal(jeZahtevaZaSodelovanje("Koliko je ura?"), false);
  });

  it("združi osnutek prvega in pregled drugega modela ter varno pade nazaj ob napaki drugega", async () => {
    const uspeh = await izvediSodelovanjeModelov(
      "Primerjaj SQLite in Postgres",
      "SQLite je lokalna baza.",
      "claude",
      "lokalni-ollama",
      async (p) => {
        assert.match(p.text, /SQLite je lokalna baza/);
        return { ok: true, text: "SQLite je odličen za lokalno rabo, Postgres pa za več sočasnih uporabnikov." };
      },
      "sl",
    );
    assert.equal(uspeh.ok, true);
    assert.deepEqual(uspeh.sodelujoci, ["claude", "lokalni-ollama"]);
    assert.match(uspeh.opomba, /claude.*lokalni-ollama/);
    assert.match(uspeh.besedilo, /Postgres/);

    const padec = await izvediSodelovanjeModelov(
      "Primerjaj SQLite in Postgres",
      "SQLite je lokalna baza.",
      "claude",
      "lokalni-ollama",
      async () => ({ ok: false, text: "" }),
      "sl",
    );
    assert.equal(padec.ok, true);
    assert.equal(padec.besedilo, "SQLite je lokalna baza.");
    assert.deepEqual(padec.sodelujoci, ["claude"]);
    assert.match(padec.opomba, /ni dosegljiv/);
  });
});
