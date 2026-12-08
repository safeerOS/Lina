/**
 * Popravki pred izdajo 0.2.37 (izbira ponudnika za programiranje, veriga ob napaki 400, stetje klicev, naslov OpenAI).
 * Lazni fetch pozna samo nastete gostitelje; za vsakega drugega vrze napako. Brez omrezja, brez pravih kljucev.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { nacrtMozganov, nastaviIzbiroMozganov, nastaviPonovitevZaPreizkus } from "./izbira-mozganov.server.ts";
import { izberiModelPogovora, saveBrain } from "./keys.server.ts";
import { jeNaslovOpenAI } from "./lastni-streznik.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { DOVOLJENI_MOZGANI_PROGRAMIRANJA, klicModelaProgramiranja, nastaviMozganeProgramiranja, ustvariOrkestrator } from "./orkestrator.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { callProvider, callProviderZOrodji } from "./providers.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-ponudniki-0237-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const OKOLJE = ["OPENROUTER_API_KEY", "XAI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "NVIDIA_API_KEY", "LINA_DATA"];
const shranjeno: Record<string, string | undefined> = {};
const ORODJA = [{ ime: "beri", opis: "Prebere datoteko.", parametri: { type: "object" as const, properties: {} } }];
const NALOGA = [{ vloga: "uporabnik" as const, besedilo: "Preveri a.ts" }];
const USPEH = { choices: [{ message: { content: "Pregledano." }, finish_reason: "stop" }] };

type Odgovor = { status: number; telo: unknown };
let zahteve: Array<{ gostitelj: string; telo: Record<string, unknown> }> = [];
/** odgovori po gostitelju; neznan gostitelj vrze napako (nic ne gre v omrezje). */
let poGostitelju: Record<string, () => Odgovor> = {};

beforeEach(() => {
  zahteve = [];
  poGostitelju = {};
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  nastaviPonovitevZaPreizkus(0);
  pocistiIzlocitve();
  for (const ime of OKOLJE) {
    shranjeno[ime] = process.env[ime];
    if (ime !== "LINA_DATA") delete process.env[ime];
  }
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const gostitelj = new URL(String(url)).hostname;
    const odgovor = poGostitelju[gostitelj];
    if (!odgovor) throw new Error(`neznan gostitelj: ${gostitelj}`);
    zahteve.push({ gostitelj, telo: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
    const o = odgovor();
    return new Response(JSON.stringify(o.telo), { status: o.status });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  nastaviPonovitevZaPreizkus(null);
  pocistiIzlocitve();
  for (const ime of OKOLJE) {
    if (shranjeno[ime] === undefined) delete process.env[ime];
    else process.env[ime] = shranjeno[ime];
  }
});

async function nova(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  return { dir, token: await setupOwner("geslo-test-1234", dir) };
}
const uspeh = (): Odgovor => ({ status: 200, telo: USPEH });
const gostitelji = () => zahteve.map((z) => z.gostitelj);

describe("izbira ponudnika za programiranje", () => {
  it("S6 (b): izrecna izbira OpenAI preskoči shranjen model brez orodij in vzame gpt-6-luna", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0021" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6-luna", key: "sk-izmisljen-test-kljuc-0021" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0021" }, token, dir);
    await izberiModelPogovora({ provider: "gemini", model: "gemini-3-pro" }, token, dir);
    await nastaviMozganeProgramiranja("openai", dir);
    poGostitelju = { "api.openai.com": uspeh };
    const r = await (await klicModelaProgramiranja(dir))(NALOGA, ORODJA, {});
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.deepEqual(gostitelji(), ["api.openai.com"]);
    assert.equal(zahteve[0]!.telo.model, "gpt-6-luna");
  });

  it("točka 9: izrecna izbira OpenAI samo z modelom brez orodij: sporočilo pove, kaj lastnik res lahko naredi, nič v omrežje", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0022" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0022" }, token, dir);
    await izberiModelPogovora({ provider: "gemini", model: "gemini-3-pro" }, token, dir);
    await nastaviMozganeProgramiranja("openai", dir);
    const r = await (await klicModelaProgramiranja(dir))(NALOGA, ORODJA, {});
    assert.equal(r.ok, false);
    const s = r.ok ? "" : r.sporocilo;
    assert.match(s, /ne podpira orodij/);
    // izbira za programiranje izbere ponudnika; model OpenAI lastnik doda med shranjene (Nastavitve → Možgani)
    assert.match(s, /Nastavitve → Možgani/);
    assert.doesNotMatch(s, /Za programiranje izberite gpt-6-luna/);
    assert.deepEqual(zahteve, []);
  });

  it("S6 brez filtra moči: ročni pogovor na modelu brez orodij ne preide tiho na šibkejši model", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0023" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0023" }, token, dir);
    await izberiModelPogovora({ provider: "openai", model: "gpt-6.2-sol" }, token, dir);
    poGostitelju = { "generativelanguage.googleapis.com": () => ({ status: 200, telo: { candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] } }) };
    const r = await (await klicModelaProgramiranja(dir))(NALOGA, ORODJA, {});
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.sporocilo, /ne podpira orodij/);
    assert.deepEqual(gostitelji(), []);
  });

  it("točka 10 (CodeRabbit): lastnikova izbira sol je izločena, močnejši vrne 503: pokliče se Grok z močjo sola, ne vprašanje", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0024" }, token, dir);
    await saveBrain({ provider: "grok", key: "xai-izmisljen-test-kljuc-0024" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0024" }, token, dir);
    await izberiModelPogovora({}, token, dir);
    const n0 = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true });
    assert.ok(n0);
    await nastaviIzbiroMozganov({ stopnja: n0.stopnja, prvi: "openai|gpt-6.2-sol" }, token, dir);
    const n = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true });
    assert.deepEqual(n?.red.map((m) => m.model), ["gpt-6.2-sol", "gemini-3-pro", "grok-4.5"], "predpogoj: sol, močnejši, Grok z močjo sola");
    poGostitelju = {
      "generativelanguage.googleapis.com": () => ({ status: 503, telo: { error: { code: 503, message: "preobremenjeno", status: "UNAVAILABLE" } } }),
      "api.x.ai": uspeh,
    };
    const r = await (await klicModelaProgramiranja(dir))(NALOGA, ORODJA, {});
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.equal(gostitelji().at(-1), "api.x.ai");
    assert.ok(!gostitelji().includes("api.openai.com"));
  });
});

describe("S2: napaka 400 prvega v načrtu", () => {
  async function pripravi(): Promise<string> {
    const { dir, token } = await nova();
    await saveBrain({ provider: "grok", key: "xai-izmisljen-test-kljuc-0025" }, token, dir);
    // ime, ki uide vzorcu modelov brez orodij: gre k OpenAI in dobi 400
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol:latest", key: "sk-izmisljen-test-kljuc-0025" }, token, dir);
    await izberiModelPogovora({}, token, dir);
    const n0 = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true });
    await nastaviIzbiroMozganov({ stopnja: n0!.stopnja, prvi: "openai|gpt-6.2-sol:latest" }, token, dir);
    return dir;
  }

  it("400 zaradi modela (nepodprt parameter ali orodja) preskoči na naslednjega kandidata", async () => {
    const dir = await pripravi();
    poGostitelju = {
      "api.openai.com": () => ({ status: 400, telo: { error: { message: "Function tools are only supported in v1/responses for this model.", type: "invalid_request_error", param: "tools", code: "unsupported_parameter" } } }),
      "api.x.ai": uspeh,
    };
    const r = await (await klicModelaProgramiranja(dir))(NALOGA, ORODJA, {});
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.deepEqual(gostitelji(), ["api.openai.com", "api.x.ai"]);
  });

  it("400 zaradi neznanega modela preskoči na naslednjega kandidata", async () => {
    const dir = await pripravi();
    poGostitelju = {
      "api.openai.com": () => ({ status: 400, telo: { error: { message: "The model `gpt-6.2-sol:latest` does not exist or you do not have access to it.", type: "invalid_request_error", code: "model_not_found" } } }),
      "api.x.ai": uspeh,
    };
    const r = await (await klicModelaProgramiranja(dir))(NALOGA, ORODJA, {});
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.deepEqual(gostitelji(), ["api.openai.com", "api.x.ai"]);
  });

  it("kontrola: 400 zaradi vsebine zahteve (prevelik vnos) konča verigo, drugi ponudnik ni klican", async () => {
    const dir = await pripravi();
    poGostitelju = {
      "api.openai.com": () => ({ status: 400, telo: { error: { message: "This model's maximum context length is 128000 tokens.", type: "invalid_request_error", param: "messages", code: "context_length_exceeded" } } }),
      "api.x.ai": uspeh,
    };
    const r = await (await klicModelaProgramiranja(dir))(NALOGA, ORODJA, {});
    assert.equal(r.ok, false);
    assert.deepEqual(gostitelji(), ["api.openai.com"]);
  });

  it("neposredni klic (pogovor brez orodij): 400 zaradi modela ima vzrok »nepodprto«, 400 zaradi vsebine ne", async () => {
    const nepodprt = { error: { message: "Unsupported value: 'temperature' does not support 0.7 with this model. Only the default (1) value is supported.", type: "invalid_request_error", param: "temperature", code: "unsupported_value" } };
    const vsebina = { error: { message: "This model's maximum context length is 128000 tokens.", type: "invalid_request_error", param: "messages", code: "context_length_exceeded" } };
    for (const [telo, vzrok] of [[nepodprt, "nepodprto"], [vsebina, undefined]] as const) {
      poGostitelju = { "api.openai.com": () => ({ status: 400, telo }) };
      const r = await callProvider({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0027", text: "Pozdrav", vsebinaKlica: false });
      assert.equal(r.ok, false);
      assert.equal(!r.ok ? r.vzrok : null, vzrok, JSON.stringify(telo));
    }
  });
});

describe("N8: zavrnjen klic pred omrežjem ni klic modela", () => {
  it("callProviderZOrodji: zavrnitev brez omrežja nosi oznako, napaka strežnika ne", async () => {
    const brez = await callProviderZOrodji({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0026" }, NALOGA, ORODJA, { vsebinaKlica: false });
    assert.equal(brez.ok, false);
    assert.equal(!brez.ok && brez.brezOmrezja, true);
    assert.deepEqual(zahteve, []);
    poGostitelju = { "api.x.ai": () => ({ status: 503, telo: { error: { message: "preobremenjeno" } } }) };
    const strežnik = await callProviderZOrodji({ provider: "grok", model: "grok-4.5", key: "xai-izmisljen-test-kljuc-0026" }, NALOGA, ORODJA, { vsebinaKlica: false });
    assert.equal(strežnik.ok, false);
    assert.equal(!strežnik.ok && strežnik.brezOmrezja, undefined);
  });

  it("orkestrator: korak, ki ni dosegel ponudnika, se ne šteje v poraba.klici", async () => {
    const root = await mkdtemp(path.join(KOREN, "ork-"));
    for (const [brezOmrezja, klicev] of [[true, 0], [false, 1]] as const) {
      const o = ustvariOrkestrator(root, {
        oceni: null,
        ucenje: null,
        imaGeslo: async () => true,
        klicModela: async () => ({ ok: false, sporocilo: "Model ne podpira orodij.", ...(brezOmrezja ? { brezOmrezja: true as const } : {}) }),
      });
      const s = await o.teci((await o.nova({ cilj: "Preberi a.ts." })).id);
      assert.equal(s.faza, "napaka");
      assert.equal(s.poraba.klici, klicev, `brezOmrezja ${brezOmrezja}`);
    }
  });
});

describe("naslov OpenAI z zaključno piko", () => {
  it("api.openai.com. je OpenAI: lasten strežnik pošlje max_completion_tokens", async () => {
    assert.equal(jeNaslovOpenAI("https://api.openai.com./v1"), true);
    assert.equal(jeNaslovOpenAI("https://api.openai.com.evil.example/v1"), false);
    await nova();
    poGostitelju = { "api.openai.com.": uspeh };
    const r = await callProvider({ provider: "custom", model: "gpt-6-luna", key: "izmisljen", naslov: "https://api.openai.com./v1", text: "x", vsebinaKlica: false, maxTokens: 60 });
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.equal(zahteve.length, 1);
    assert.ok(!Object.hasOwn(zahteve[0]!.telo, "max_tokens"), JSON.stringify(zahteve[0]!.telo));
    assert.ok(Number(zahteve[0]!.telo.max_completion_tokens) >= 1024);
  });
});
