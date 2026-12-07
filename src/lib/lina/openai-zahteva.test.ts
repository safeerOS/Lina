/**
 * Zahteva OpenAI (api.openai.com): max_completion_tokens namesto opuščenega max_tokens in brez temperature.
 * Novejši modeli OpenAI zavrnejo max_tokens in temperature 0 (besedili napak: naloga-model-samodejno.test.ts).
 * Drugi OpenAI-združljivi ponudniki ostanejo pri max_tokens in temperature. Brez omrežja: samo sestava zahteve.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { providerRequest, providerRequestZOrodji } from "./providers.ts";

const KLJUC = "izmisljen-kljuc";
const telo = (r: { init: RequestInit }) => JSON.parse(String(r.init.body)) as Record<string, unknown>;
const DRUGI = ["grok", "openrouter", "nvidia", "omniroute"] as const;

describe("zahteva OpenAI: max_completion_tokens, brez temperature", () => {
  it("navaden klic", () => {
    const t = telo(providerRequest({ provider: "openai", model: "gpt-6-luna", key: KLJUC, text: "x", maxTokens: 77 }));
    // spodnja meja: max_completion_tokens šteje tudi razmislek, majhna meja da prazen odgovor
    assert.equal(t.max_completion_tokens, 1024);
    assert.equal(telo(providerRequest({ provider: "openai", model: "gpt-6-luna", key: KLJUC, text: "x" })).max_completion_tokens, 1024);
    assert.equal(telo(providerRequest({ provider: "openai", model: "gpt-6-luna", key: KLJUC, text: "x", maxTokens: 3000 })).max_completion_tokens, 3000);
    assert.ok(!Object.hasOwn(t, "max_tokens"));
    assert.ok(!Object.hasOwn(t, "temperature"));
  });

  it("klic z orodji, tudi ko klicatelj poda temperaturo", () => {
    for (const temperatura of [undefined, 0, 0.7]) {
      const t = telo(
        providerRequestZOrodji({ provider: "openai", model: "gpt-6-luna", key: KLJUC }, [{ vloga: "uporabnik", besedilo: "x" }], [], {
          maxTokens: 900,
          ...(temperatura === undefined ? {} : { temperatura }),
        }),
      );
      assert.equal(t.max_completion_tokens, 1024);
      assert.ok(!Object.hasOwn(t, "max_tokens"));
      assert.ok(!Object.hasOwn(t, "temperature"), `temperatura ${temperatura}`);
    }
  });

  it("klic z orodji: meja nad spodnjo ostane, kot jo poda klicatelj", () => {
    const t = telo(providerRequestZOrodji({ provider: "openai", model: "gpt-6-luna", key: KLJUC }, [{ vloga: "uporabnik", besedilo: "x" }], [], { maxTokens: 5000 }));
    assert.equal(t.max_completion_tokens, 5000);
  });

  it("kontrola: drugi OpenAI-združljivi ponudniki ostanejo pri max_tokens in temperature", () => {
    for (const provider of DRUGI) {
      const a = telo(providerRequest({ provider, model: "m", key: KLJUC, text: "x", maxTokens: 77 }));
      assert.equal(a.max_tokens, 77, provider);
      assert.equal(a.temperature, 0, provider);
      assert.ok(!Object.hasOwn(a, "max_completion_tokens"), provider);
      const b = telo(providerRequestZOrodji({ provider, model: "m", key: KLJUC }, [{ vloga: "uporabnik", besedilo: "x" }], [], { maxTokens: 900, temperatura: 0.7 }));
      assert.equal(b.max_tokens, 900, provider);
      assert.equal(b.temperature, 0.7, provider);
      assert.ok(!Object.hasOwn(b, "max_completion_tokens"), provider);
    }
    const c = telo(providerRequestZOrodji({ provider: "custom", model: "m", key: KLJUC, naslov: "https://primer.example/v1" }, [{ vloga: "uporabnik", besedilo: "x" }], [], { maxTokens: 900 }));
    assert.equal(c.max_tokens, 900);
    assert.equal(c.temperature, 0);
  });
});
