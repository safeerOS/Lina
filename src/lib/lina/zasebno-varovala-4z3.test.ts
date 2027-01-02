/**
 * 4/Z3: varovalo zasebnosti ne sme več slepo izvzeti vsakega »custom« (lasten strežnik) — oddaljen (tuj https) custom
 * se obravnava kot oblak in pod zasebnim pravilom BLOKIRA. Izvzet je samo custom z res lokalnim naslovom (ponudniki.json).
 * Ključi/naslovi so izmišljeni. Brez omrežja.
 */
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { zasebnoBlokiraKlic, zasebnoBlokiraOblak } from "./zasebno-varovala.server.ts";

const ODDALJEN = "https://tuji-streznik.example.com/v1";
const LOKALNI = "http://127.0.0.1:3001/v1";

async function mapa(customNaslov?: string, zasebnoLokalno = true): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-zasebno-4z3-"));
  await writeFile(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, ...(zasebnoLokalno ? { zasebnoLokalno: true } : {}), prvi: {} }));
  if (customNaslov !== undefined) {
    await writeFile(path.join(dir, "ponudniki.json"), JSON.stringify({ ponudniki: { custom: { model: "auto", naslov: customNaslov } } }));
  }
  return dir;
}

describe("4/Z3: custom (lasten strežnik) je izvzet SAMO če je res lokalen", () => {
  it("oddaljen custom (tuj https) pod zasebnim pravilom => BLOKIRA (ni več slepe izvzetve)", async () => {
    const dir = await mapa(ODDALJEN);
    assert.equal(await zasebnoBlokiraOblak(dir, "custom", "pogovor"), true, "oddaljen custom ne sme do zasebne vsebine");
  });

  it("lokalni custom (127.0.0.1) pod zasebnim pravilom => IZVZET", async () => {
    const dir = await mapa(LOKALNI);
    assert.equal(await zasebnoBlokiraOblak(dir, "custom", "pogovor"), false, "lokalen lasten strežnik je dovoljen (to je smisel »samo lokalno«)");
  });

  it("custom brez naslova (ponudniki.json manjka) => BLOKIRA (fail-safe)", async () => {
    const dir = await mapa(undefined);
    assert.equal(await zasebnoBlokiraOblak(dir, "custom", "pogovor"), true, "brez dokazane lokalnosti => kot oblak");
  });

  it("oddaljen custom, ko lastnik DOVOLJUJE oblak (brez zasebnega pravila) => IZVZET", async () => {
    const dir = await mapa(ODDALJEN, false);
    assert.equal(await zasebnoBlokiraOblak(dir, "custom", "pogovor"), false, "brez zasebnega pravila oddaljen custom (kot oblak) ni blokiran");
  });

  it("klic: oddaljen custom pod pravilom => BLOKIRA; lokalni => IZVZET", async () => {
    assert.equal(await zasebnoBlokiraKlic(await mapa(ODDALJEN), "custom"), true);
    assert.equal(await zasebnoBlokiraKlic(await mapa(LOKALNI), "custom"), false);
  });

  it("nedotaknjeno: gemini (oblak) pod zasebnim pravilom => BLOKIRA", async () => {
    const dir = await mapa(LOKALNI);
    assert.equal(await zasebnoBlokiraOblak(dir, "gemini", "pogovor"), true);
  });
});