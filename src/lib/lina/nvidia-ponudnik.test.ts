/**
 * Ponudnik NVIDIA (build.nvidia.com). Lastnik 1. 1. 2027: polnovreden ponudnik možganov tudi za tajnico (častna odgovornost,
 * privzeti Qwen4); glas (TTS, Kore) je neodvisen od izbranega LLM-ponudnika. Lazni ponudnik, brez omrezja.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { nacrtMozganov } from "./izbira-mozganov.server.ts";
import { activeBrain, checkBrain, izberiModelPogovora, kljucLastnika, odstraniKljucAsistentke, preveriAsistentko, projektZaGlas, readBrain, saveBrain, shraniKljucAsistentke } from "./keys.server.ts";
import { glasNaVoljo } from "./glas.server.ts";
import { DOVOLJENI_MOZGANI_PROGRAMIRANJA, klicModelaProgramiranja, nastaviMozganeProgramiranja } from "./orkestrator.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { shraniOmniroute } from "./omniroute.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { verigaKlica } from "./preklop-ponudnikov.server.ts";
import { callProvider, callProviderZOrodji, preizkusiModel, providerRequest, providerRequestZOrodji } from "./providers.ts";
import { zahtevaSeznama } from "./samodejni-model.server.ts";
import { DEFAULT_BRAIN_MODELS, IME_PONUDNIKA, type BrainProvider } from "./types.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-nvidia-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
// privzeti ADC (gcloud razvijalca) je vir zetona za glas: preizkus ga ne sme brati
process.env.GOOGLE_APPLICATION_CREDENTIALS = path.join(KOREN, "ni-privzetega-adc.json");
const praviFetch = globalThis.fetch;
const KLJUC = "nvapi-izmisljen-test-kljuc-0001";
const OKOLJE = ["OPENROUTER_API_KEY", "XAI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "NVIDIA_API_KEY", "LINA_DATA"];
const shranjeno: Record<string, string | undefined> = {};

async function nova(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  return { dir, token: await setupOwner("geslo-test-1234", dir) };
}

let zahteve: Array<{ url: string; glave: Headers; telo: string }> = [];
let odgovor: unknown = null;
beforeEach(() => {
  zahteve = [];
  odgovor = null;
  // saveBrain po 1 s sproži ogrevanje, tople povezave pa obidejo lažni fetch (slepi pregled orkestratorja)
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  for (const ime of OKOLJE) {
    shranjeno[ime] = process.env[ime];
    if (ime !== "LINA_DATA") delete process.env[ime];
  }
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    zahteve.push({ url: String(url), glave: new Headers(init?.headers), telo: String(init?.body ?? "") });
    return new Response(JSON.stringify(odgovor ?? { choices: [{ message: { content: "da" }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  for (const ime of OKOLJE) {
    if (shranjeno[ime] === undefined) delete process.env[ime];
    else process.env[ime] = shranjeno[ime];
  }
});

const GOSTITELJ: Record<Exclude<BrainProvider, "custom">, string> = {
  gemini: "generativelanguage.googleapis.com",
  vertex: "aiplatform.googleapis.com",
  openai: "api.openai.com",
  claude: "api.anthropic.com",
  grok: "api.x.ai",
  openrouter: "openrouter.ai",
  omniroute: "127.0.0.1",
  nvidia: "integrate.api.nvidia.com",
};

describe("NVIDIA: ključ gre samo na integrate.api.nvidia.com", () => {
  it("vsak ponudnik kliče svojega gostitelja (navaden klic in klic z orodji)", () => {
    for (const [p, gostitelj] of Object.entries(GOSTITELJ) as Array<[Exclude<BrainProvider, "custom">, string]>) {
      const skupno = { provider: p, model: "", key: KLJUC, project: "moj-projekt-1" };
      assert.equal(new URL(providerRequest({ ...skupno, text: "zdravo", vsebinaKlica: false }).url).hostname, gostitelj, p);
      assert.equal(new URL(providerRequestZOrodji(skupno, [{ vloga: "uporabnik", besedilo: "zdravo" }], []).url).hostname, gostitelj, `${p} z orodji`);
    }
  });

  it("zahteva NVIDIA: oblika OpenAI, glava Bearer, privzeti model iz lastnikovega primera", () => {
    assert.equal(DEFAULT_BRAIN_MODELS.nvidia, "qwen/qwen4-35b-a3b");
    assert.equal(IME_PONUDNIKA.nvidia, "NVIDIA");
    for (const z of [
      providerRequest({ provider: "nvidia", model: "", key: KLJUC, text: "zdravo", vsebinaKlica: false }),
      providerRequestZOrodji({ provider: "nvidia", model: "", key: KLJUC }, [{ vloga: "uporabnik", besedilo: "zdravo" }], []),
    ]) {
      assert.equal(z.url, "https://integrate.api.nvidia.com/v1/chat/completions");
      const glave = new Headers(z.init.headers);
      assert.equal(glave.get("authorization"), `Bearer ${KLJUC}`);
      assert.equal(glave.get("x-api-key"), null);
      const telo = JSON.parse(String(z.init.body)) as { model: string; provider?: unknown };
      assert.equal(telo.model, "qwen/qwen4-35b-a3b");
      assert.equal(telo.provider, undefined);
      // lastnikov primer izrecno nastavi stream; Lina bere en odgovor JSON
      assert.equal((telo as { stream?: unknown }).stream, false);
    }
  });

  it("seznam modelov NVIDIA je javen: ključa ne pošljemo", () => {
    assert.deepEqual(zahtevaSeznama("nvidia", KLJUC), { url: "https://integrate.api.nvidia.com/v1/models", headers: {} });
  });
});

describe("NVIDIA: na častno odgovornost tudi za tajnico", () => {
  it("klic in preizkus delujeta (lastnik 1. 1. 2027: častna odgovornost)", async () => {
    await nova();
    const osnova = { provider: "nvidia" as const, model: "", key: KLJUC, text: "zdravo" };
    for (const r of [
      await callProvider(osnova),
      await callProvider({ ...osnova, vsebinaKlica: true }),
      await preizkusiModel(osnova),
    ]) {
      assert.equal(r.ok, true);
    }
    assert.equal(zahteve.length, 3);
    for (const z of zahteve) assert.equal(new URL(z.url).hostname, "integrate.api.nvidia.com");
  });

  it("NVIDIA ne sprejema zvoka: jasna zavrnitev pred omrežjem (CodeRabbit 1. krog; zvok prepisujejo Gemini/Vertex/OpenAI)", async () => {
    await nova();
    zahteve = [];
    const zvok = { mime: "audio/wav", data: "AAAA" };
    for (const r of [
      await callProvider({ provider: "nvidia", model: "", key: KLJUC, text: "zdravo", vsebinaKlica: true, audio: zvok }),
      await callProvider({ provider: "nvidia", model: "", key: KLJUC, text: "zdravo", audio: zvok }),
      await preizkusiModel({ provider: "nvidia", model: "", key: KLJUC, text: "zdravo", audio: zvok }),
    ]) {
      assert.equal(r.ok, false);
      assert.match(r.ok ? "" : r.sporocilo, /zvoka/);
    }
    assert.equal(zahteve.length, 0);
  });

  it("pogovor z asistentko gre na NVIDIA", async () => {
    await nova();
    const r = await callProvider({ provider: "nvidia", model: "", key: KLJUC, text: "zdravo", vsebinaKlica: false });
    assert.equal(r.ok, true);
    assert.equal(zahteve.length, 1);
    assert.equal(new URL(zahteve[0].url).hostname, "integrate.api.nvidia.com");
  });

  it("saveBrain (možgani za klice) NVIDIA dovoli: NVIDIA postane možgani za klice (lastnik 1. 1. 2027: častna odgovornost)", async () => {
    const { dir, token } = await nova();
    const b = await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.equal(b.provider, "nvidia");
    assert.equal(b.model, "qwen/qwen4-35b-a3b");
    assert.equal((await activeBrain(dir))?.provider, "nvidia");
    assert.equal(zahteve.length, 0);
  });

  it("slepi pregled: ključ NVIDIA iz okolja se ne uporabi; checkBrain brez shranjenega ključa NVIDIA pove, da manjka", async () => {
    const { dir, token } = await nova();
    process.env.NVIDIA_API_KEY = KLJUC;
    assert.equal(await activeBrain(dir), null);
    assert.equal(await kljucLastnika(dir), null);
    // kljuc drugega ponudnika iz okolja ne sme k NVIDIA (veriga envKey se konca z xAI)
    process.env.XAI_API_KEY = "xai-izmisljen-test-kljuc-0003";
    assert.deepEqual(await checkBrain({ provider: "nvidia" }, token, dir), { ok: false, sporocilo: "Ključ ni nastavljen." });
    assert.equal(zahteve.length, 0);
  });

  it("ključ asistentke: zapis samoAsistentka v ponudniki.json, kljuci.json in veriga klica brez NVIDIA", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    const kliciPrej = await readFile(path.join(dir, "kljuci.json"), "utf8");
    const b = await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.deepEqual(b.pogovor, { provider: "nvidia", model: "qwen/qwen4-35b-a3b" });
    assert.equal(b.provider, "openai");
    assert.equal(b.shranjeni?.find((p) => p.provider === "nvidia")?.samoAsistentka, true);
    assert.equal(await readFile(path.join(dir, "kljuci.json"), "utf8"), kliciPrej);
    assert.ok(!(await readFile(path.join(dir, "ponudniki.json"), "utf8")).includes(KLJUC));
    assert.deepEqual((await verigaKlica(dir)).map((m) => m.provider), ["openai"]);
    assert.equal((await activeBrain(dir))?.provider, "openai");
    // odstranitev vrne asistentko na privzeto, OpenRouterjevega zapisa se ne dotakne
    const po = await odstraniKljucAsistentke(token, dir, "nvidia");
    assert.equal(po.pogovor, null);
    assert.equal(po.shranjeni?.some((p) => p.provider === "nvidia"), false);
  });

  it("slepi pregled: soglasje za brezplačne modele OpenRouter se s ključem NVIDIA ne vklopi", async () => {
    const { dir, token } = await nova();
    const b = await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC, soglasje: true }, token, dir);
    assert.notEqual(b.brezplacniModeli, true);
    // model :free pri NVIDIA ne more delovati (stikalo velja samo za OpenRouter): zavrnjen tudi z vklopljenim stikalom
    await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0005", soglasje: true }, token, dir);
    await assert.rejects(shraniKljucAsistentke({ provider: "nvidia", key: KLJUC, model: "google/gemma-4-31b-it:free" }, token, dir), /NVIDIA/);
    // lasten strežnik ali OmniRoute z naslovom NVIDIA ostane lastnikova izbira (pripetje velja za vgrajene ponudnike)
    assert.equal(new URL(providerRequestZOrodji({ provider: "custom", model: "m", key: "", naslov: "https://integrate.api.nvidia.com/v1" }, [{ vloga: "uporabnik", besedilo: "zdravo" }], []).url).hostname, "integrate.api.nvidia.com");
  });

  it("NVIDIA, shranjen prek saveBrain, je polnovreden ponudnik za klice: možgani in v verigi klica (lastnik 1. 1. 2027)", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.equal((await activeBrain(dir))?.provider, "nvidia");
    assert.ok((await verigaKlica(dir)).some((m) => m.provider === "nvidia"), "NVIDIA mora biti v verigi klica");
  });

  it("slepi pregled: preverba ključa NVIDIA gre naravnost k NVIDIA, ne prek prehoda", async () => {
    const { dir, token } = await nova();
    await shraniOmniroute(token, { vklop: true, naslov: "http://127.0.0.1:20128/v1", klici: false, kljuc: "om-izmisljen-test-kljuc-0004" }, dir);
    zahteve = [];
    const r = await checkBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.equal(r.ok, true);
    assert.deepEqual(zahteve.map((z) => new URL(z.url).hostname), ["integrate.api.nvidia.com"]);
  });

  it("svetovalec: gumb »Preveri« (preveriAsistentko) ob prehodu preveri ključ pri NVIDIA; ključ samo za asistentko ne v verigo klica", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    await shraniOmniroute(token, { vklop: true, naslov: "http://127.0.0.1:20128/v1", klici: false, kljuc: "om-izmisljen-test-kljuc-0004" }, dir);
    zahteve = [];
    assert.equal((await preveriAsistentko(token, dir)).ok, true);
    assert.deepEqual(zahteve.map((z) => new URL(z.url).hostname), ["integrate.api.nvidia.com"]);
    // ključ NVIDIA, shranjen SAMO za asistentko (samoAsistentka), ne v verigo klica
    assert.deepEqual((await verigaKlica(dir)).map((m) => m.provider), ["openai"]);
  });

  it("brez ključa NVIDIA shranjevanje pove, kaj manjka", async () => {
    const { dir, token } = await nova();
    await assert.rejects(shraniKljucAsistentke({ provider: "nvidia" }, token, dir), /Vpišite ključ NVIDIA/);
  });
});

// Lastnik 7. 12. 2026: »zelim da orkestrator NVIDIA dovoli«. Skozi pravi privzeti klic modela orkestratorja, lazni fetch.
describe("NVIDIA v orkestratorju (programiranje)", () => {
  const SPOROCILA = [{ vloga: "uporabnik" as const, besedilo: "Popravi funkcijo." }];
  const gostitelji = () => zahteve.map((z) => new URL(z.url).hostname);

  it("izrecna izbira NVIDIA za programiranje velja tudi, ko je pogovor pri drugem ponudniku", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0005" }, token, dir);
    await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    await izberiModelPogovora({ provider: "gemini", model: "gemini-3-pro" }, token, dir);
    await nastaviMozganeProgramiranja("nvidia", dir);
    zahteve = [];
    const r = await (await klicModelaProgramiranja(dir))(SPOROCILA, [], {});
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.deepEqual(gostitelji(), ["integrate.api.nvidia.com"]);
    assert.equal(zahteve[0].glave.get("authorization"), `Bearer ${KLJUC}`);
  });

  it("brez izrecne izbire: pogovor pri NVIDIA pomeni programiranje pri NVIDIA, tudi ob vklopljenem prehodu (ključ ne gre na prehod)", async () => {
    const { dir, token } = await nova();
    await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    await shraniOmniroute(token, { vklop: true, naslov: "http://127.0.0.1:20128/v1", klici: false, kljuc: "om-izmisljen-test-kljuc-0004" }, dir);
    zahteve = [];
    const r = await (await klicModelaProgramiranja(dir))(SPOROCILA, [], {});
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.deepEqual(gostitelji(), ["integrate.api.nvidia.com"]);
  });

  it("samodejni načrt za programiranje vsebuje NVIDIA, brezplačnih in nedovoljenih ponudnikov ne", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0005" }, token, dir);
    await saveBrain({ provider: "claude", key: "sk-ant-izmisljen-test-kljuc-0007" }, token, dir);
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    await saveBrain({ provider: "grok", key: "xai-izmisljen-test-kljuc-0008" }, token, dir);
    await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    // ročna izbira pogovora izklopi samodejni načrt; brez nje (privzeto) NVIDIA tekmuje z ostalimi
    assert.equal(await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true }), null);
    await izberiModelPogovora({}, token, dir);
    const n = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true });
    assert.ok(n);
    assert.deepEqual(n.red.map((k) => k.provider).sort(), ["gemini", "grok", "nvidia", "openai"]);
    assert.ok(n.red.every((k) => !k.model.endsWith(":free")));
  });

  it("izrecna izbira, pogovor drugje: med shranjenimi modeli izbranega ponudnika se brezplačen ne vzame", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0005" }, token, dir);
    await shraniKljucAsistentke({ provider: "openrouter", key: "sk-or-v1-izmisljen-test-kljuc-0006", model: "nvidia/nemotron-3-ultra-550b-a55b:free", soglasje: true }, token, dir);
    await izberiModelPogovora({ provider: "gemini", model: "gemini-3-pro" }, token, dir);
    await nastaviMozganeProgramiranja("openrouter", dir);
    zahteve = [];
    const r = await (await klicModelaProgramiranja(dir))(SPOROCILA, [], {});
    assert.equal(r.ok, false);
    assert.deepEqual(zahteve, []);
  });

  it("slepi pregled: samodejni načrt pošlje ponudniku zakrite skrivnosti (kot izrecna izbira)", async () => {
    const { dir, token } = await nova();
    // gemini-3.5-flash-lite (moc 1) je šibkejši od privzetega NVIDIA Qwen4 (moc 2), zato samodejni načrt izbere NVIDIA
    await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0005" }, token, dir);
    await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    await izberiModelPogovora({}, token, dir);
    const skrivnost = [{ vloga: "uporabnik" as const, besedilo: "V .env je TOKEN=ghp_ABCDEFGHIJKLMNOPQRSTuvwx0123, popravi prijavo." }];
    const km = await klicModelaProgramiranja(dir);
    zahteve = [];
    const prvi = await km(skrivnost, [], {});
    assert.equal(prvi.ok, true, prvi.ok ? "" : prvi.sporocilo);
    // drugi obrat iste naloge gre pripetemu modelu - tudi ta zakrit
    const drugi = await km([...skrivnost, { vloga: "asistent", besedilo: "Berem." }, ...skrivnost], [], {});
    assert.equal(drugi.ok, true, drugi.ok ? "" : drugi.sporocilo);
    assert.deepEqual(gostitelji(), ["integrate.api.nvidia.com", "integrate.api.nvidia.com"]);
    for (const z of zahteve) assert.equal(z.telo.includes("ghp_ABCD"), false);
  });

  it("slepi pregled: samodejni načrt preskoči model OpenAI, ki orodij ne podpira, in pokliče naslednjega ponudnika", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "grok", key: "xai-izmisljen-test-kljuc-0011" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0011" }, token, dir);
    const nacrt = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true });
    assert.equal(nacrt?.red[0]?.model, "gpt-6.2-sol", "predpogoj: model brez orodij je prvi v načrtu");
    await izberiModelPogovora({}, token, dir);
    const orodja = [{ ime: "beri", opis: "Prebere datoteko.", parametri: { type: "object" as const, properties: {} } }];
    const km = await klicModelaProgramiranja(dir);
    zahteve = [];
    const r = await km([{ vloga: "uporabnik", besedilo: "Preveri a.ts" }], orodja, {});
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.deepEqual(gostitelji(), ["api.x.ai"]);
  });

  it("zadnji pregled: model OpenAI brez orodij je prvi, ostane samo šibkejši: jasna napaka, nikoli tiho šibkejši; brez orodij ga pokliče", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0012" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0012" }, token, dir);
    const nacrt = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true });
    assert.deepEqual(nacrt?.red.map((m) => m.model), ["gpt-6.2-sol", "gemini-3.5-flash-lite"], "predpogoj: za modelom brez orodij je samo šibkejši");
    await izberiModelPogovora({}, token, dir);
    const orodja = [{ ime: "beri", opis: "Prebere datoteko.", parametri: { type: "object" as const, properties: {} } }];
    zahteve = [];
    const r = await (await klicModelaProgramiranja(dir))([{ vloga: "uporabnik", besedilo: "Preveri a.ts" }], orodja, {});
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.sporocilo, /ne podpira orodij/);
    assert.deepEqual(gostitelji(), []);
    // kontrola: klic brez orodij modela ne izloči
    assert.equal((await (await klicModelaProgramiranja(dir))([{ vloga: "uporabnik", besedilo: "Povzemi." }], [], {})).ok, true);
    assert.deepEqual(gostitelji(), ["api.openai.com"]);
  });

  it("S6: ročno izbran pogovor na modelu OpenAI brez orodij: nadaljevanje po ponovnem zagonu ne obtiči na njem", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "grok", key: "xai-izmisljen-test-kljuc-0013" }, token, dir);
    await saveBrain({ provider: "openai", model: "gpt-6.2-sol", key: "sk-izmisljen-test-kljuc-0013" }, token, dir);
    await izberiModelPogovora({ provider: "openai", model: "gpt-6.2-sol" }, token, dir);
    const orodja = [{ ime: "beri", opis: "Prebere datoteko.", parametri: { type: "object" as const, properties: {} } }];
    const u = [{ vloga: "uporabnik" as const, besedilo: "Popravi a.ts" }];
    // nov klicatelj modela (kot po ponovnem zagonu) dobi zgodovino z odgovorom asistenta: pripetega modela ni
    const km = await klicModelaProgramiranja(dir);
    zahteve = [];
    for (let obrat = 0; obrat < 2; obrat++) {
      const r = await km([...u, { vloga: "asistent", besedilo: "Berem." }, ...u], orodja, {});
      assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    }
    assert.deepEqual(gostitelji(), ["api.x.ai", "api.x.ai"]);
  });

  it("CodeRabbit: cel krog klica orodja pri NVIDIA, OpenAI in Grok (definicija, izid prejšnjega klica, nov klic)", async () => {
    await nova();
    odgovor = { choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_n1", type: "function", function: { name: "beri", arguments: '{"pot":"src/a.ts"}' } }] }, finish_reason: "tool_calls" }] };
    const orodja = [{ ime: "beri", opis: "Prebere datoteko.", parametri: { type: "object" as const, properties: { pot: { type: "string" } }, required: ["pot"] } }];
    for (const p of ["nvidia", "openai", "grok"] as const) {
      zahteve = [];
      const r = await callProviderZOrodji(
        { provider: p, model: "", key: KLJUC },
        [
          { vloga: "uporabnik", besedilo: "Preveri a.ts" },
          { vloga: "asistent", klici: [{ id: "call_0", ime: "beri", argumenti: { pot: "src/b.ts" } }] },
          { vloga: "orodje", id: "call_0", ime: "beri", rezultat: "vsebina b" },
        ],
        orodja,
        { vsebinaKlica: false },
      );
      assert.equal(r.ok, true, r.ok ? p : r.sporocilo);
      assert.deepEqual(r.ok ? r.klici : null, [{ id: "call_n1", ime: "beri", argumenti: { pot: "src/a.ts" } }], p);
      assert.deepEqual(gostitelji(), [GOSTITELJ[p]], p);
      const telo = JSON.parse(zahteve[0].telo) as { tools: Array<{ function: { name: string } }>; messages: Array<Record<string, unknown>>; stream?: boolean };
      assert.equal(telo.tools[0].function.name, "beri", p);
      if (p === "nvidia") assert.equal(telo.stream, false);
      // OpenAI dobi max_completion_tokens, drugi max_tokens (openai-zahteva.test.ts)
      assert.equal(Object.hasOwn(telo, "max_completion_tokens"), p === "openai", p);
      assert.equal(Object.hasOwn(telo, "max_tokens"), p !== "openai", p);
      assert.equal(telo.messages.find((m) => m.role === "tool")?.tool_call_id, "call_0", p);
      assert.equal((telo.messages.find((m) => m.role === "assistant")?.tool_calls as Array<{ id: string }>)[0].id, "call_0", p);
    }
  });

  it("OpenAI in Grok za programiranje: izrecna izbira gre na svojega gostitelja s svojim ključem", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "grok", key: "xai-izmisljen-test-kljuc-0008" }, token, dir);
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    for (const [p, gostitelj, kljuc] of [["openai", "api.openai.com", "sk-izmisljen-test-kljuc-0002"], ["grok", "api.x.ai", "xai-izmisljen-test-kljuc-0008"]] as const) {
      await nastaviMozganeProgramiranja(p, dir);
      zahteve = [];
      const r = await (await klicModelaProgramiranja(dir))(SPOROCILA, [], {});
      assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
      assert.deepEqual(gostitelji(), [gostitelj], p);
      assert.equal(zahteve[0].glave.get("authorization"), `Bearer ${kljuc}`, p);
    }
  });

  it("izbira NVIDIA brez shranjenega ključa NVIDIA: jasno sporočilo, nič v omrežje", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0005" }, token, dir);
    await nastaviMozganeProgramiranja("nvidia", dir);
    zahteve = [];
    const r = await (await klicModelaProgramiranja(dir))(SPOROCILA, [], {});
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.sporocilo, /NVIDIA/);
    assert.deepEqual(zahteve, []);
  });
});

describe("Glas (TTS) je neodvisen od možganov (lastnik 1. 1. 2027)", () => {
  it("projekt za glas iz Google konfiguracije, ne iz activeBrain: NVIDIA možgani ne onemogočijo glasu in preživi menjavo", async () => {
    const { dir, token } = await nova();
    process.env.LINA_LLM = "1";
    // Vir žetona za glas: lastna ADC prijava te naprave (datoteka; glasNaVoljo preveri samo vir žetona, ne pridobi ga).
    await mkdir(path.join(dir, "google-prijava"), { recursive: true });
    await writeFile(path.join(dir, "google-prijava", "application_default_credentials.json"), "{}");
    await saveBrain({ provider: "vertex", model: "gemini-3-flash", project: "moj-glas-projekt" }, token, dir);
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    // možgani za klice so NVIDIA, a projekt za glas in glas sta na voljo (iz Google konfiguracije, ne iz activeBrain)
    assert.equal(await projektZaGlas(dir), "moj-glas-projekt");
    assert.equal(await glasNaVoljo(dir), true, "glas mora biti na voljo z NVIDIA možgani");
    // preklapljanje možganov med Vertex in NVIDIA ne onemogoči glasu
    await saveBrain({ provider: "vertex", model: "gemini-3-flash", project: "moj-glas-projekt" }, token, dir);
    assert.equal(await glasNaVoljo(dir), true);
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.equal(await glasNaVoljo(dir), true);
  });

  it("brez Google projekta projekt za glas je prazen: glas ni na voljo (klic gre na <Say> rezervo, nikoli tiho)", async () => {
    const { dir, token } = await nova();
    process.env.LINA_LLM = "1";
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.equal(await projektZaGlas(dir), "");
    assert.equal(await glasNaVoljo(dir), false);
  });

  it("V2: Google projekt brez prijave ne dovoljuje glasu — lažne razpoložljivosti ni (sinteza bi sicer padla z glasNiPrijave)", async () => {
    const { dir, token } = await nova();
    process.env.LINA_LLM = "1";
    await saveBrain({ provider: "vertex", model: "gemini-3-flash", project: "moj-glas-projekt" }, token, dir);
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    assert.equal(await projektZaGlas(dir), "moj-glas-projekt", "projekt je shranjen (neodvisno od možganov)");
    assert.equal(await glasNaVoljo(dir), false, "brez vira žetona (ADC/sinhron) glas ni na voljo");
  });

  it("V2: privzeti ADC (GOOGLE_APPLICATION_CREDENTIALS) je vir žetona tudi za preverbo glasu, kot v izAdc", async () => {
    const { dir, token } = await nova();
    process.env.LINA_LLM = "1";
    const pot = path.join(dir, "privzeti-adc.json");
    writeFileSync(pot, JSON.stringify({ type: "authorized_user", client_id: "x", client_secret: "s", refresh_token: "1//izmisljen" }));
    const prej = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    process.env.GOOGLE_APPLICATION_CREDENTIALS = pot;
    try {
      await saveBrain({ provider: "vertex", model: "gemini-3-flash", project: "moj-glas-projekt" }, token, dir);
      assert.equal(await glasNaVoljo(dir), true);
    } finally {
      if (prej === undefined) delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
      else process.env.GOOGLE_APPLICATION_CREDENTIALS = prej;
    }
  });

  it("S2: brez vpisanega ključa, a s ključem v okolju, shranjevanje za klice uspe", async () => {
    const { dir, token } = await nova();
    process.env.OPENAI_API_KEY = "sk-izmisljen-okolje-0001";
    await saveBrain({ provider: "openai" }, token, dir);
    assert.equal((await activeBrain(dir))?.provider, "openai");
  });

  it("nastavitve klicev ponudijo NVIDIA (lina-desk.tsx)", () => {
    assert.match(readFileSync(new URL("../../components/lina-desk.tsx", import.meta.url), "utf8"), /<option value="nvidia">/);
  });
});

describe("Neodvisni pregled 1. krog: vrata in ključi (V1, N1, S1, S2, S8)", () => {
  it("V1: readBrain pokaže NVIDIA kot možgane za klice (četrta vrata odpravljena)", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    const b = await readBrain(token, dir);
    assert.equal(b.provider, "nvidia");
    assert.equal(b.nastavljen, true);
    assert.ok(b.namig, "namig (zadnji 4 znaki ključa) mora biti viden");
  });

  it("N1: kljucLastnika vrne ključ NVIDIA, ko je NVIDIA možgan za klice (peta vrata odpravljena)", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    const k = await kljucLastnika(dir);
    assert.equal(k?.provider, "nvidia");
    assert.equal(k?.key, KLJUC);
  });

  it("S1: checkBrain preverja ključ klicev (ne ključa asistentke), ko je NVIDIA možgan za klice", async () => {
    const { dir, token } = await nova();
    await shraniKljucAsistentke({ provider: "nvidia", key: "nvapi-asistentka-razlicen-kljuc" }, token, dir);
    await saveBrain({ provider: "nvidia", key: "nvapi-klici-glavni-kljuc" }, token, dir);
    zahteve = [];
    const r = await checkBrain({ provider: "nvidia" }, token, dir);
    assert.equal(r.ok, true, r.ok ? "" : r.sporocilo);
    assert.equal(zahteve[0].glave.get("authorization"), "Bearer nvapi-klici-glavni-kljuc", "mora preveriti ključ klicev, ne asistentke");
  });

  it("S2: saveBrain za NVIDIA brez ključa jasno zavrne in ne prepiše delujočih možganov", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    await shraniKljucAsistentke({ provider: "nvidia", key: KLJUC }, token, dir);
    const pot = path.join(dir, "kljuci.json");
    const prej = await readFile(pot, "utf8");
    await assert.rejects(saveBrain({ provider: "nvidia" }, token, dir), /Vpišite ključ za NVIDIA/);
    assert.equal(await readFile(pot, "utf8"), prej, "kljuci.json nespremenjen");
    assert.equal((await activeBrain(dir))?.provider, "openai", "delujoči možgani (openai) ostanejo");
  });

  it("S8: NVIDIA je kandidat v verigi klica, ko glavni ni NVIDIA", async () => {
    const { dir, token } = await nova();
    await saveBrain({ provider: "nvidia", key: KLJUC }, token, dir);
    await saveBrain({ provider: "openai", key: "sk-izmisljen-test-kljuc-0002" }, token, dir);
    const veriga = (await verigaKlica(dir)).map((m) => m.provider);
    assert.equal(veriga[0], "openai", "glavni je openai (zadnji saveBrain)");
    assert.ok(veriga.includes("nvidia"), "NVIDIA mora biti med kandidati, tudi ko glavni ni NVIDIA");
  });
});
