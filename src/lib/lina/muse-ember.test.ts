/**
 * Muse Ember (Meta) v Lini (lastnik 9. 12. 2026: »po vzoru Muse Ember 1.1 izboljsaj«): brezplacni Ember 1.1 je na izbiro za
 * asistentko (samo asistentka, brez zbiranja podatkov ni izjeme), placljivi meta/muse-ember je kandidat samodejne izbire OpenRouter.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { kandidati } from "./samodejni-model.server.ts";
import { jeBrezplacenModel, jeTocnoBrezplacen, PREDLOGI_BREZPLACNIH, PRIPOROCENI_MODELI, PRIVZETI_BREZPLACNI } from "./types.ts";

it("brezplacni Muse Ember 1.1 je na izbiro za asistentko, privzeti (in rezerva) ostane stabilen model", () => {
  const ember = "meta/muse-ember-1.1:free";
  assert.ok(PREDLOGI_BREZPLACNIH.includes(ember));
  assert.notEqual(PRIVZETI_BREZPLACNI, ember, "casovno omejen brezplacni model ni rezerva");
  assert.equal(jeBrezplacenModel(ember), true, "velja za brezplacnega: samo asistentka, nikoli klici");
  assert.equal(jeTocnoBrezplacen(ember), true, "brez zbiranja podatkov ni izjeme");
});

it("placljivi meta/muse-ember je kandidat samodejne izbire OpenRouter, a ne pred privzetim", () => {
  assert.deepEqual(PRIPOROCENI_MODELI.openrouter.slice(0, 2), ["openai/gpt-4o", "meta/muse-ember"]);
  const izbor = kandidati("openrouter", ["meta/muse-ember", "meta/muse-ember-1.1:free", "x-ai/grok-4"]);
  assert.equal(izbor[0], "meta/muse-ember", "s seznama ponudnika");
  assert.equal(izbor.includes("meta/muse-ember-1.1:free"), false, "brezplacni nikoli v samodejni izbiri");
});
