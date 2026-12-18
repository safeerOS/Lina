/** Pregled 0.2.37 #7: stetje porabe ne sme izpustiti zetonov razmisleka (Gemini) in predpomnilnika (Claude). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pocistiPorabo, posnetekPorabe, razberiPorabo, zabeleziPorabo } from "./poraba-modelov.ts";

test("Gemini: zetoni razmisleka so del izhoda", () => {
  assert.deepEqual(razberiPorabo({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 500 } }), { vhod: 100, izhod: 520, predpomnjeni: 0 });
});

test("Claude: prebrani in zapisani predpomnilnik sta del vhoda", () => {
  const r = razberiPorabo({ usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300 } });
  assert.equal(r?.vhod, 9310);
  assert.equal(r?.predpomnjeni, 9000);
});

test("OpenAI: cached_tokens so ze v prompt_tokens, vhod ostane enak", () => {
  assert.equal(razberiPorabo({ usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 800 } } })?.vhod, 1000);
});

test("Pregled 0250 E4: izrinjena vrstica (nad 200 modelov) ostane v skupni porabi", () => {
  pocistiPorabo();
  for (let i = 0; i < 205; i++) zabeleziPorabo("gemini", `model-${i}`, { vhod: 10, izhod: 1, predpomnjeni: 0 });
  const p = posnetekPorabe();
  assert.equal(p.poModelu.length, 200);
  assert.deepEqual([p.skupaj.klici, p.skupaj.vhod, p.skupaj.izhod], [205, 2050, 205]);
  pocistiPorabo();
  assert.deepEqual(posnetekPorabe().skupaj, { klici: 0, vhod: 0, izhod: 0, predpomnjeni: 0, zapisPredpomnilnika: 0 });
});
