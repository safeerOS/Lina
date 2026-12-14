/**
 * Vrzel 1 inventure pripravljenosti (9. 12. 2026): orkestrator proti LAZNEMU lokalnemu strezniku (pravi http na 127.0.0.1) v obliki
 * OpenAI/Ollama (/v1/chat/completions s tool_calls), skozi pravo pot callProviderZOrodji, brez klicModela. Scenariji: veljaven klic,
 * pokvarjen JSON argumentov, neznano orodje, prazen odgovor. Lokalni model (Ollama, llama.cpp) je ponudnik »custom« ali »omniroute«.
 * Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { writeFile } from "node:fs/promises";
import { NASTAVITVE_IZBIRE } from "./izbira-mozganov.server.ts";
import { izberiModelPogovora, saveBrain, shraniLastniStreznik } from "./keys.server.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { nastaviMozganeProgramiranja, ustvariOrkestrator } from "./orkestrator.server.ts";
import { pozabiZamenjaveModelov } from "./providers.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-lokalni-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const OKOLJE = ["OPENROUTER_API_KEY", "XAI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "LINA_DATA"];
const shranjeno: Record<string, string | undefined> = {};
const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;

type Odg = { status: number; telo: unknown };
let skript: Odg[] = [];
const zahteve: Array<{ model?: string; orodja: string[]; sporocila: Array<{ role: string; content?: unknown }> }> = [];
let streznik: Server;
let osnova = "";

const klic = (ime: string, argumenti: string): Odg => ({
  status: 200,
  telo: { choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "klic1", type: "function", function: { name: ime, arguments: argumenti } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 20, completion_tokens: 8 } },
});
const besedilo = (b: string): Odg => ({ status: 200, telo: { choices: [{ message: { role: "assistant", content: b }, finish_reason: "stop" }], usage: { prompt_tokens: 20, completion_tokens: 8 } } });
const prazen: Odg = { status: 200, telo: { choices: [{ message: { role: "assistant", content: "" }, finish_reason: "stop" }], usage: { prompt_tokens: 20, completion_tokens: 0 } } };

const telo = (req: IncomingMessage) => new Promise<string>((ok) => { let s = ""; req.on("data", (d) => (s += d)); req.on("end", () => ok(s)); });

before(async () => {
  streznik = createServer(async (req, res) => {
    const surovo = await telo(req);
    if (req.method === "GET" && req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: "qwen3-lokalni" }] }));
      return;
    }
    if (req.method === "POST" && req.url === "/v1/chat/completions") {
      const j = JSON.parse(surovo) as { model?: string; tools?: Array<{ function?: { name?: string } }>; messages?: Array<{ role: string; content?: unknown }> };
      zahteve.push({ ...(j.model ? { model: j.model } : {}), orodja: (j.tools ?? []).map((t) => String(t.function?.name)), sporocila: j.messages ?? [] });
      const r = skript.shift() ?? besedilo("(skript porabljen)");
      res.writeHead(r.status, { "content-type": "application/json" }).end(JSON.stringify(r.telo));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((ok) => streznik.listen(0, "127.0.0.1", ok));
  osnova = `http://127.0.0.1:${(streznik.address() as AddressInfo).port}/v1`;
});
after(() => new Promise<void>((ok) => streznik.close(() => ok())));

beforeEach(() => {
  // brez toplih povezav gre vsak klic prek globalThis.fetch (stevec oblaka v S7 c sicer ne vidi Googla)
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  pozabiZamenjaveModelov();
  skript = [];
  zahteve.length = 0;
  for (const ime of OKOLJE) {
    shranjeno[ime] = process.env[ime];
    if (ime !== "LINA_DATA") delete process.env[ime];
  }
});
afterEach(() => {
  for (const ime of OKOLJE) {
    if (shranjeno[ime] === undefined) delete process.env[ime];
    else process.env[ime] = shranjeno[ime];
  }
});

function beri(prebrano: string[]): OrodjeOrkestratorja {
  return {
    razred: "branje",
    definicija: { ime: "beri", opis: "beri datoteko", parametri: { type: "object", properties: { pot: { type: "string" } } } },
    izvedi: async (a) => (prebrano.push(String(a.pot)), { ok: true, rezultat: `vsebina ${a.pot}` }),
  };
}

// Lokalni model (Ollama, llama.cpp) za orkestrator gre prek »omniroute« ali, od 14. 12. 2026, prek lastnega streznika (»custom«, glej S7 c
// spodaj). Za klice tajnice custom ostane zavrnjen (lastnik 21. 11. 2026, keys.server.ts).
for (const ponudnik of ["omniroute"] as const) {
  describe(`orkestrator proti lazni lokalni strezniku (${ponudnik})`, () => {
    async function pripravi() {
      const dir = await mkdtemp(path.join(KOREN, "d-"));
      process.env.LINA_DATA = dir;
      const token = await setupOwner("geslo-test-1234", dir);
      await saveBrain({ provider: ponudnik, key: "lokalni-izmisljen-kljuc-0001", naslov: osnova, model: "qwen3-lokalni", zaKlice: true } as never, token, dir);
      if (ponudnik === "omniroute") await nastaviMozganeProgramiranja("omniroute", dir);
      return dir;
    }
    const zazeni = async (dir: string, prebrano: string[], cilj = "Preberi a.") => {
      const o = ustvariOrkestrator(dir, { ...brez, orodja: [beri(prebrano)] });
      return o.teci((await o.nova({ cilj })).id);
    };

    it("veljaven klic orodja: orodje se izvede, rezultat gre nazaj modelu, naloga konca", async () => {
      const dir = await pripravi();
      skript = [klic("beri", `{"pot":"a"}`), besedilo("Koncano: a prebran.")];
      const prebrano: string[] = [];
      const s = await zazeni(dir, prebrano);
      assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}`);
      assert.deepEqual(prebrano, ["a"]);
      assert.ok(zahteve[0]!.orodja.includes("beri"), "orodja gredo v zahtevi v obliki OpenAI");
      assert.ok(zahteve[1]!.sporocila.some((m) => m.role === "tool" && String(m.content).includes("vsebina a")), "rezultat orodja se vrne modelu");
    });

    it("pokvarjen JSON argumentov: orodje se ne izvede, model dobi opomnik, nato veljaven klic uspe", async () => {
      const dir = await pripravi();
      skript = [klic("beri", `{"pot": a`), klic("beri", `{"pot":"b"}`), besedilo("Koncano.")];
      const prebrano: string[] = [];
      const s = await zazeni(dir, prebrano);
      assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}`);
      assert.deepEqual(prebrano, ["b"]);
    });

    it("neznano orodje: nikoli se ne izvede nic, naloga ne obvisi in ne pade v neskoncno zanko", async () => {
      const dir = await pripravi();
      skript = [klic("zbrisi_vse", `{}`), klic("beri", `{"pot":"c"}`), besedilo("Koncano.")];
      const prebrano: string[] = [];
      const s = await zazeni(dir, prebrano);
      assert.ok(["koncano", "napaka", "ustavljeno"].includes(s.faza), s.faza);
      assert.equal(prebrano.includes("zbrisi_vse"), false);
      assert.ok(zahteve.length <= 6, `zanka brez konca: ${zahteve.length} klicev`);
      assert.equal(s.faza, "koncano", `model je dobil napako in nadaljeval; razlog: ${s.razlog}`);
    });

    it("prazen odgovor: naloga konca z jasno napako ali ponovitvijo, ne z lazno uspesnim izidom", async () => {
      const dir = await pripravi();
      skript = [prazen, prazen, prazen, prazen];
      const s = await zazeni(dir, []);
      assert.notEqual(s.faza, "tece");
      assert.ok(zahteve.length >= 1 && zahteve.length <= 6, `klicev: ${zahteve.length}`);
    });
  });
}

describe("lasten streznik (custom) ni mozgan za klice", () => {
  it("saveBrain ga kot mozgane za klice zavrne (lastnik 21. 11. 2026); v orkestratorju je dovoljen od 14. 12. 2026 (S7 c)", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await assert.rejects(saveBrain({ provider: "custom", key: "lokalni-izmisljen-kljuc-0001", naslov: osnova, model: "qwen3-lokalni", zaKlice: true } as never, token, dir), /samo za pogovor/);
  });
});

// S7 (c), lastnik 14. 12. 2026: ob zasebnem pravilu orkestrator dela z lastnim streznikom; OmniRoute velja za oblak (fail-closed),
// dokler ni dokazano, da je izbrani model lokalen (mehanizma za dokaz se ni).
describe("S7 (c): orkestrator ob zasebnem pravilu", () => {
  async function pravilo(dir: string) {
    await writeFile(path.join(dir, NASTAVITVE_IZBIRE), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
  }
  it("lasten streznik: naloga po branju datoteke nadaljuje lokalno in konca", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniLastniStreznik({ naslov: osnova, model: "qwen3-lokalni", key: "lokalni-izmisljen-kljuc-0001" }, token, dir);
    await pravilo(dir);
    skript = [klic("beri", `{"pot":"a"}`), besedilo("Koncano: a prebran.")];
    const prebrano: string[] = [];
    const o = ustvariOrkestrator(dir, { ...brez, orodja: [beri(prebrano)] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}`);
    assert.deepEqual(prebrano, ["a"]);
    assert.equal(zahteve.length, 2);
    assert.ok(zahteve[1]!.sporocila.some((m) => m.role === "tool" && String(m.content).includes("vsebina a")), "izid orodja gre lokalnemu strezniku");
  });
  it("lasten streznik in oblacni kljuc: naloga gre samo lokalno, 0 zahtevkov v oblak", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0057" }, token, dir);
    await shraniLastniStreznik({ naslov: osnova, model: "qwen3-lokalni", key: "lokalni-izmisljen-kljuc-0001" }, token, dir);
    await pravilo(dir);
    const pravi = globalThis.fetch;
    const oblak: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url instanceof Request ? url.url : url));
      if (u.hostname === "127.0.0.1") return pravi(url, init);
      oblak.push(u.hostname);
      return Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beri", args: { pot: "a" } } }] }, finishReason: "STOP" }] });
    }) as typeof fetch;
    try {
      skript = [klic("beri", `{"pot":"a"}`), besedilo("Koncano: a prebran.")];
      const o = ustvariOrkestrator(dir, { ...brez, orodja: [beri([])] });
      const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
      assert.deepEqual(oblak, []);
      assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}`);
    } finally {
      globalThis.fetch = pravi;
    }
  });
  for (const nacin of ["izbran lasten streznik", "izbran oblak (Gemini)", "rocno izbran model pogovora (oblak)"] as const) {
    it(`${nacin}: ob pravilu naloga gre samo lokalno, 0 zahtevkov v oblak`, async () => {
      const dir = await mkdtemp(path.join(KOREN, "d-"));
      process.env.LINA_DATA = dir;
      const token = await setupOwner("geslo-test-1234", dir);
      await saveBrain({ provider: "gemini", model: "gemini-3-pro", key: "AIzaIzmisljenKljucGemini0057" }, token, dir);
      await shraniLastniStreznik({ naslov: osnova, model: "qwen3-lokalni", key: "lokalni-izmisljen-kljuc-0001" }, token, dir);
      if (nacin === "izbran lasten streznik") await nastaviMozganeProgramiranja("custom", dir);
      if (nacin === "izbran oblak (Gemini)") await nastaviMozganeProgramiranja("gemini", dir);
      if (nacin === "rocno izbran model pogovora (oblak)") await izberiModelPogovora({ provider: "gemini", model: "gemini-3-pro" }, token, dir);
      await pravilo(dir);
      const pravi = globalThis.fetch;
      const oblak: string[] = [];
      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        const u = new URL(String(url instanceof Request ? url.url : url));
        if (u.hostname === "127.0.0.1") return pravi(url, init);
        oblak.push(u.hostname);
        return Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "beri", args: { pot: "a" } } }] }, finishReason: "STOP" }] });
      }) as typeof fetch;
      try {
        skript = [klic("beri", `{"pot":"a"}`), besedilo("Koncano: a prebran.")];
        const o = ustvariOrkestrator(dir, { ...brez, orodja: [beri([])] });
        const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
        assert.deepEqual(oblak, []);
        assert.equal(s.faza, "koncano", `razlog: ${s.razlog}; odgovor: ${s.odgovor}`);
      } finally {
        globalThis.fetch = pravi;
      }
    });
  }
  it("OmniRoute (tudi na 127.0.0.1) velja za oblak: po branju datoteke ni nobenega klica vec", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await saveBrain({ provider: "omniroute", key: "lokalni-izmisljen-kljuc-0001", naslov: osnova, model: "qwen3-lokalni", zaKlice: true } as never, token, dir);
    await nastaviMozganeProgramiranja("omniroute", dir);
    await pravilo(dir);
    skript = [klic("beri", `{"pot":"a"}`), besedilo("Koncano.")];
    const o = ustvariOrkestrator(dir, { ...brez, orodja: [beri([])] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.notEqual(s.faza, "koncano");
    assert.equal(zahteve.length, 1, "vsebina datoteke ne gre prek OmniRoute");
  });
});
