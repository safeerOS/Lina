/**
 * Naloga 81: drobne odprte tocke vmesnika (projekt nima jsdom: komponente se preverijo z branjem izvorne kode, cista logika vedenjsko).
 * - POROCILO-63 §3a: na Racunalniku dve kartici z istim naslovom »Naloge za Claude Code« (obrazec in seznam).
 * - POROCILO-63 §5: opozorilo React o hidraciji, ker skripta teme pred hidracijo spremeni data-theme na <html>.
 * - POROCILO-50: kartica potrditve orkestratorja prikaze surovo ime orodja (naprava_poslji_datoteko); oznake niso bile v besedilih.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { en, sl } from "./besedila.ts";
import { oznakaOrodja } from "../../components/lina2/oznake-orodij.ts";

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const beri = (p: string) => readFileSync(path.join(KOREN, p), "utf8");

describe("naloga 81: vmesnik", () => {
  it("Racunalnik: vsak naslov kartice (h3) ima svoj kljuc besedila, sl in en razlicna od drugih", () => {
    const vir = beri("components/lina2/racunalnik.tsx");
    const kljuci = [...vir.matchAll(/<h3>[^\n]*?\{t\("([A-Za-z0-9]+)"\)\}/g)].map((m) => m[1]!);
    assert.ok(kljuci.length >= 2, JSON.stringify(kljuci));
    assert.equal(new Set(kljuci).size, kljuci.length, `podvojen naslov: ${JSON.stringify(kljuci)}`);
    for (const jezik of [sl, en] as Record<string, string>[]) {
      const besedila = kljuci.map((k) => jezik[k]);
      assert.ok(besedila.every((b) => typeof b === "string" && b.length > 0), JSON.stringify(besedila));
      assert.equal(new Set(besedila).size, besedila.length, `isto besedilo: ${JSON.stringify(besedila)}`);
    }
  });

  it("korenski <html> nosi suppressHydrationWarning (skripta teme spremeni data-theme pred hidracijo)", () => {
    const vir = beri("routes/__root.tsx");
    const html = /<html\b[^>]*>/.exec(vir)?.[0] ?? "";
    assert.match(html, /data-theme=/);
    assert.match(html, /\bsuppressHydrationWarning\b/);
  });

  it("oznaka orodja: orodja naprav imajo besedilo v sl in en, neznano orodje ostane po imenu", () => {
    for (const ime of ["naprava_zazeni_aplikacijo", "naprava_poslji_besedilo", "naprava_poslji_datoteko"]) {
      const s = oznakaOrodja(ime, "sl");
      const e = oznakaOrodja(ime, "en");
      assert.notEqual(s, ime);
      assert.notEqual(e, ime);
      assert.notEqual(s, e);
      assert.doesNotMatch(s, /_/);
    }
    assert.equal(oznakaOrodja("neznano_orodje", "sl"), "neznano_orodje");
    assert.equal(oznakaOrodja("toString", "sl"), "toString");
  });

  it("kartica orkestratorja prikaze oznako (ne surovega imena) pri cakanju in odlozenem dejanju", () => {
    const vir = beri("components/lina2/orkestrator-kartica.tsx");
    assert.doesNotMatch(vir, /: \{n\.cakanje\?\.orodje\}/);
    assert.doesNotMatch(vir, /\{t\("orkOdlozeno"\)\}: \{d\.orodje\}/);
    assert.match(vir, /oznakaOrodja\(n\.cakanje/);
    assert.match(vir, /oznakaOrodja\(d\.orodje/);
    // slepi pregled 81 #12: surovo ime ostane vidno kot besedilo (ne samo title, ki ga tipkovnica in dotik ne pokazeta)
    assert.match(vir, /<ImeOrodja ime=\{n\.cakanje\.orodje\} \/>/);
    assert.match(vir, /<ImeOrodja ime=\{d\.orodje\} \/>/);
    assert.doesNotMatch(vir, /title=\{(n\.cakanje\?|d)\.orodje\}/);
  });
});
