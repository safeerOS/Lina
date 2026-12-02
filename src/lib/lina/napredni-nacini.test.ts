import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  jeGlobokoRaziskovanje,
  jeN8nAvtomatizacijaZahteva,
  jeUiVizualizacija,
  odsekNaprednihNacinov,
  validirajN8nTok,
  zgradiVecstopenjskiN8nTok,
} from "./napredni-nacini.ts";

describe("napredni načini 0.2.22: n8n več-stopenjski, Deep Research, UI mikro-interakcije", () => {
  it("zgradi in validira več-stopenjski n8n tok v enem koraku (vedno active: false)", () => {
    const tok = zgradiVecstopenjskiN8nTok("Obvestilo o računu", [
      { id: "n1", ime: "Webhook", vrsta: "sprozilec", tipVozlisca: "n8n-nodes-base.webhook", parametri: { path: "racuni" } },
      { id: "n2", ime: "Preveri znesek", vrsta: "pogoj", tipVozlisca: "n8n-nodes-base.if" },
      { id: "n3", ime: "Pošlji povzetek", vrsta: "akcija", tipVozlisca: "n8n-nodes-base.httpRequest" },
      { id: "n4", ime: "Zapiši napako", vrsta: "napaka", tipVozlisca: "n8n-nodes-base.set" },
    ]);
    assert.equal(tok.active, false);
    assert.equal(tok.nodes.length, 4);
    assert.equal(tok.connections["Preveri znesek"]?.main.length, 2);
    const val = validirajN8nTok(tok);
    assert.equal(val.veljaven, true);
    assert.deepEqual(val.napake, []);

    const pokvarjen = { ...tok, connections: { Neobstojec: { main: [[{ node: "Webhook", type: "main" as const, index: 0 }]] } } };
    const valPok = validirajN8nTok(pokvarjen);
    assert.equal(valPok.veljaven, false);
    assert.ok(valPok.napake.length >= 1);
  });

  it("prepozna Deep Research, n8n in UI mikro-interakcije ter sestavi namenska navodila", () => {
    assert.equal(jeN8nAvtomatizacijaZahteva("Pripravi n8n avtomatizacijo za račune"), true);
    assert.equal(jeGlobokoRaziskovanje("Globoko razišči primarne vire za WebAuthn"), true);
    assert.equal(jeUiVizualizacija("Načrtuj mikro-interakcije za gumb pošiljanja"), true);
    assert.equal(odsekNaprednihNacinov("Koliko je ura?"), "");

    const odsek = odsekNaprednihNacinov("Globoko razišči n8n workflow in pripravi mikro-interakcije", "sl");
    assert.match(odsek, /več-stopenjske n8n avtomatizacije/);
    assert.match(odsek, /Preverjena dejstva/);
    assert.match(odsek, /150–250 ms/);
  });

  it("tajnica (klici) nikoli ne uvaža naprednih načinov asistentke", () => {
    const mapa = path.resolve(import.meta.dirname ?? "src/lib/lina");
    const datotekeKlica = readdirSync(mapa).filter((f) => /klic|tajnic/i.test(f) && f.endsWith(".ts") && !f.endsWith(".test.ts"));
    for (const f of datotekeKlica) {
      const vsebina = readFileSync(path.join(mapa, f), "utf8");
      assert.doesNotMatch(vsebina, /napredni-nacini/, `Datoteka klica/tajnice ${f} ne sme uvažati napredni-nacini`);
    }
  });
});
