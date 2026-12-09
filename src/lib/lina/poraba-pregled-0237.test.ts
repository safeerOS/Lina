/** Pregled 0.2.37 #7: stetje porabe ne sme izpustiti zetonov razmisleka (Gemini) in predpomnilnika (Claude). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { razberiPorabo } from "./poraba-modelov.ts";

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
