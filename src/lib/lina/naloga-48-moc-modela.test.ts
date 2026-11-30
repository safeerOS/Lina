/**
 * NALOGA-48 (znanje iz clankov): moc modela iz imena (sklop-0213/POROCILO-48.md, razdelek 3c). Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { oceniModel } from "./izbira-mozganov.ts";

describe("naloga 48: moc modela iz stevila parametrov v imenu (Hoffmann in sod. 2022, Chinchilla)", () => {
  it("velik odprt model (70b, 235b) ni »najsibkejsi«; majhen (8b) ostane sibek", () => {
    assert.deepEqual(oceniModel("openrouter", "meta-llama/llama-3.3-70b-instruct"), { moc: 2, cena: 2 });
    assert.deepEqual(oceniModel("openrouter", "qwen/qwen3-235b-a22b"), { moc: 2, cena: 2 });
    assert.deepEqual(oceniModel("openrouter", "meta-llama/llama-3.1-8b-instruct"), { moc: 1, cena: 1 });
    assert.deepEqual(oceniModel("openrouter", "google/gemma-3-12b-it"), { moc: 1, cena: 1 });
    // brezplacni ostane najcenejsi ne glede na velikost
    assert.deepEqual(oceniModel("openrouter", "meta-llama/llama-3.3-70b-instruct:free"), { moc: 1, cena: 0 });
  });
});
