/**
 * Zahteva OpenAI (api.openai.com): max_completion_tokens namesto opuščenega max_tokens in brez temperature.
 * Novejši modeli OpenAI zavrnejo max_tokens in temperature 0 (besedili napak: naloga-model-samodejno.test.ts).
 * Drugi OpenAI-združljivi ponudniki ostanejo pri max_tokens in temperature. Brez omrežja: samo sestava zahteve.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { lastniOdgovor } from "./lastni-streznik.ts";
import { resolveDataDir } from "./store.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { callProvider, callProviderZOrodji, providerRequest, providerRequestZOrodji } from "./providers.ts";

nastaviToplePovezave(false);
nastaviOgrevanjeZaPreizkus(async () => {});
// N6: callProvider bere nastavitve prehoda iz podatkovne mape; brez tega bi bral lastnikovo pravo mapo
const KOREN = mkdtempSync(path.join(tmpdir(), "lina-openai-"));
process.env.LINA_DATA = KOREN;
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = praviFetch;
});
const ORODJE = [{ ime: "beri", opis: "Prebere datoteko.", parametri: { type: "object" as const, properties: {} } }];
const UPORABNIK = [{ vloga: "uporabnik" as const, besedilo: "x" }];
/** Lažni fetch: samo api.openai.com, vse drugo vrže napako; šteje klice in hrani telesa. */
function lazni(odgovor: unknown): Array<Record<string, unknown>> {
  const telesa: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (new URL(String(url)).hostname !== "api.openai.com") throw new Error(`neznan gostitelj: ${String(url)}`);
    telesa.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return Response.json(odgovor);
  }) as typeof fetch;
  return telesa;
}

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

// Dokumentacija OpenAI (7. 12. 2026): gpt-6-luna podpira klice orodij v Chat Completions samo z reasoning_effort "none";
// gpt-6.1-terra, gpt-6.2-sol in gpt-6.2-astra za orodja zahtevajo Responses API, ki ga Lina nima.
describe("OpenAI z orodji: gpt-6-luna z reasoning_effort none, terra/sol/astra zavrnjeni pred omrežjem", () => {
  it("gpt-6-luna z orodji dobi reasoning_effort none; brez orodij in pri drugih modelih polja ni", () => {
    const zOrodji = telo(providerRequestZOrodji({ provider: "openai", model: "gpt-6-luna", key: KLJUC }, UPORABNIK, ORODJE));
    assert.equal(zOrodji.reasoning_effort, "none");
    for (const [provider, model, orodja] of [["openai", "gpt-6-luna", []], ["openai", "gpt-4o", ORODJE], ["grok", "gpt-6-luna", ORODJE], ["openrouter", "openai/gpt-6-luna", ORODJE]] as const) {
      const t = telo(providerRequestZOrodji({ provider, model, key: KLJUC }, UPORABNIK, orodja));
      assert.ok(!Object.hasOwn(t, "reasoning_effort"), `${provider} ${model}`);
    }
  });

  it("terra, sol in astra z orodji: jasna napaka z imenom gpt-6-luna, v omrežje ne gre nič", async () => {
    for (const model of ["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"]) {
      const telesa = lazni({ choices: [{ message: { content: "Ok." }, finish_reason: "stop" }] });
      const r = await callProviderZOrodji({ provider: "openai", model, key: KLJUC }, UPORABNIK, ORODJE);
      assert.equal(r.ok, false, model);
      assert.match(r.ok ? "" : r.sporocilo, /gpt-6-luna/, model);
      assert.equal(telesa.length, 0, model);
    }
  });

  it("zapisi imen: velike črke in pripona datuma so zajeti, podobna imena (solar, lunar) ne", () => {
    const sestavi = (model: string) => providerRequestZOrodji({ provider: "openai", model, key: KLJUC }, UPORABNIK, ORODJE);
    for (const model of ["GPT-6.2-Sol", "gpt-6.2-sol-2026-11-20", " gpt-6.1-terra "]) assert.throws(() => sestavi(model), /gpt-6-luna/, model);
    for (const model of ["gpt-6.2-solar", "gpt-6.2-astral"]) assert.doesNotThrow(() => sestavi(model), model);
    for (const model of ["Gpt-6-Luna", "gpt-6-luna-2026-11-20"]) assert.equal(telo(sestavi(model)).reasoning_effort, "none", model);
    assert.ok(!Object.hasOwn(telo(sestavi("gpt-6-lunar")), "reasoning_effort"));
  });

  it("kontrola: isti modeli brez orodij in drugi ponudniki z istim imenom modela niso zavrnjeni", () => {
    assert.doesNotThrow(() => providerRequestZOrodji({ provider: "openai", model: "gpt-6.2-sol", key: KLJUC }, UPORABNIK, []));
    assert.doesNotThrow(() => providerRequestZOrodji({ provider: "openrouter", model: "openai/gpt-6.2-sol", key: KLJUC }, UPORABNIK, ORODJE));
    assert.doesNotThrow(() => providerRequestZOrodji({ provider: "openai", model: "gpt-6-luna", key: KLJUC }, UPORABNIK, ORODJE));
  });
});

describe("OpenAI od zahteve do odgovora (lažni fetch)", () => {
  it("N6: podatkovna mapa preizkusa je začasna, ne lastnikova (callProvider iz nje bere nastavitve prehoda)", () => {
    assert.ok(resolveDataDir().startsWith(tmpdir() + path.sep), resolveDataDir());
  });

  it("S4/N3: nedokončan odgovor z besedilom (length, content_filter) nosi oznako odrezano na vseh treh poteh", async () => {
    const klic = { provider: "openai" as const, model: "gpt-6-luna", key: KLJUC, text: "x", vsebinaKlica: false };
    const brez = { vklop: false, naslov: "", klici: false, kljuc: "" };
    const prek = { vklop: true, naslov: "https://api.openai.com/v1", klici: false, kljuc: "k-prehoda" };
    for (const konec of ["length", "content_filter"]) {
      const odgovor = { choices: [{ message: { content: "Odpiralni čas je od osmih do šestna" }, finish_reason: konec }] };
      lazni(odgovor);
      const neposredno = await callProvider({ ...klic, prehod: brez });
      assert.equal(neposredno.ok && neposredno.odrezano, true, `neposredno ${konec}`);
      const prehod = await callProvider({ ...klic, prehod: prek });
      assert.equal(prehod.ok && prehod.opozorilo, undefined, `klic je šel prek prehoda ${konec}`);
      assert.equal(prehod.ok && prehod.odrezano, true, `prehod ${konec}`);
      const lasten = lastniOdgovor(JSON.stringify(odgovor));
      assert.equal(lasten.ok && lasten.odrezano, true, `lasten strežnik ${konec}`);
    }
    // kontrola: dokončan odgovor oznake nima
    const cel = { choices: [{ message: { content: "Ok." }, finish_reason: "stop" }] };
    lazni(cel);
    for (const prehod of [brez, prek]) assert.ok(!Object.hasOwn(await callProvider({ ...klic, prehod }), "odrezano"));
    assert.ok(!Object.hasOwn(lastniOdgovor(JSON.stringify(cel)), "odrezano"));
  });

  it("N4: prehod in lasten strežnik z naslovom api.openai.com pošljeta max_completion_tokens, ne max_tokens in temperature", async () => {
    const telesa = lazni({ choices: [{ message: { content: "Ok." }, finish_reason: "stop" }] });
    const prek = { vklop: true, naslov: "https://api.openai.com/v1", klici: false, kljuc: "k-prehoda" };
    const a = await callProvider({ provider: "openai", model: "gpt-6-luna", key: KLJUC, text: "x", vsebinaKlica: false, maxTokens: 60, prehod: prek });
    const b = await callProvider({ provider: "custom", model: "gpt-6-luna", key: KLJUC, naslov: "https://api.openai.com/v1", text: "x", vsebinaKlica: false, maxTokens: 60 });
    assert.deepEqual([a.ok, b.ok, telesa.length], [true, true, 2], JSON.stringify([a, b]));
    for (const t of telesa) {
      assert.ok(!Object.hasOwn(t, "max_tokens") && !Object.hasOwn(t, "temperature"), JSON.stringify(Object.keys(t)));
      assert.ok(Number(t.max_completion_tokens) >= 1024, JSON.stringify(t));
    }
  });

  it("navaden klic z majhno mejo pošlje spodnjo mejo; prazen odgovor z length je napaka, ne prazen uspeh", async () => {
    const telesa = lazni({ choices: [{ message: { content: "" }, finish_reason: "length" }], usage: { prompt_tokens: 5, completion_tokens: 1024 } });
    const r = await callProvider({ provider: "openai", model: "gpt-6-luna", key: KLJUC, text: "x", maxTokens: 60 });
    assert.equal(telesa.length, 1);
    assert.equal(telesa[0]!.max_completion_tokens, 1024);
    assert.equal(r.ok, false);
  });
});
