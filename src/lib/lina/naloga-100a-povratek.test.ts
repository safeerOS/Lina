/**
 * NALOGA-100a DOPOLNILO 2 in 3 (lastnik 30. 11. 2026): napis ob povratku poimenuje dejanski model in dejanski razlog, brez trditve o
 * jeziku (Gemini ni slovenski model); nedelujocega glavnega modela Lina ne klice ob vsakem sporocilu.
 * Brez pravega omrezja in kljucev: lazni fetch, izmisljeni kljuci. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { asistentPogovor, napisPovratka, razlogNapakeModela } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";
import { nastaviPonovitevZaPreizkus, pocistiDnevnikIzbire } from "./izbira-mozganov.server.ts";
import { izberiModelPogovora, saveBrain } from "./keys.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { nastaviUroPreklopa, pocistiIzlocitve } from "./preklop-ponudnikov.ts";
import { vzrokNapake } from "./providers.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n100a-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const KLJUC_GEMINI = "AIzaIzmisljenKljucGemini100a";
const KLJUC_CLAUDE = "sk-ant-izmisljen-kljuc-claude-100a";
const ODGOVOR = "Seveda, tukaj je moj odgovor na vaše vprašanje.";
const VPRASANJE = "Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?";

type Zahtevek = { gostitelj: string; model: string };
let zahtevki: Zahtevek[] = [];
let odziv: (z: Zahtevek) => Response | Promise<Response>;
const okolje: Record<string, string | undefined> = {};

function ok(gostitelj: string): Response {
  if (gostitelj === "generativelanguage.googleapis.com") return Response.json({ candidates: [{ content: { parts: [{ text: ODGOVOR }] }, finishReason: "STOP" }] });
  if (gostitelj === "api.anthropic.com") return Response.json({ type: "message", content: [{ type: "text", text: ODGOVOR }], stop_reason: "end_turn" });
  return Response.json({ choices: [{ message: { content: ODGOVOR }, finish_reason: "stop" }] });
}
const napaka = (status: number, sporocilo = "napaka") => new Response(JSON.stringify({ error: { message: sporocilo } }), { status });

beforeEach(() => {
  for (const ime of ["LINA_DATA", "LINA_LLM", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) okolje[ime] = process.env[ime];
  for (const ime of ["OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) delete process.env[ime];
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  nastaviPonovitevZaPreizkus(0);
  pocistiDnevnikIzbire();
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
  zahtevki = [];
  odziv = (z) => ok(z.gostitelj);
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    const telo = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
    const model = telo.model ?? decodeURIComponent(u.pathname.split("/models/")[1]?.split(":")[0] ?? "");
    if (!["generativelanguage.googleapis.com", "api.anthropic.com"].includes(u.hostname)) throw new Error(`nepricakovan naslov ${u.hostname}`);
    const z = { gostitelj: u.hostname, model };
    zahtevki.push(z);
    return odziv(z);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  nastaviPonovitevZaPreizkus(null);
  nastaviUroPreklopa(null);
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
  for (const [ime, v] of Object.entries(okolje)) {
    if (v === undefined) delete process.env[ime];
    else process.env[ime] = v;
  }
});

/** Pogovor: Claude (rocno izbran); klici: Gemini (zadnji shranjen = activeBrain, prej imenovan »slovenski model«). */
async function pripravi(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "claude", model: "claude-sonnet-5-5", key: KLJUC_CLAUDE }, token, dir);
  await saveBrain({ provider: "gemini", model: "gemini-3.8-flash", key: KLJUC_GEMINI }, token, dir);
  await izberiModelPogovora({ provider: "claude", model: "claude-sonnet-5-5" }, token, dir);
  zahtevki = [];
  return { dir, token };
}
const zadnja = (r: { zgodovina: Array<{ vloga: string; besedilo: string }> }) => r.zgodovina[r.zgodovina.length - 1]!.besedilo;

describe("DOPOLNILO 2: napis ob povratku brez trditve o jeziku", () => {
  it("glavni model 503 -> odgovori model za klice; napis poimenuje oba modela in razlog, ne vsebuje »slovensk«", async () => {
    const { dir, token } = await pripravi();
    odziv = (z) => (z.gostitelj === "api.anthropic.com" ? napaka(503, "overloaded") : ok(z.gostitelj));
    const r = await asistentPogovor(VPRASANJE, token, dir);
    assert.equal(r.ok, true, r.sporocilo);
    const b = zadnja(r);
    assert.match(b, /claude-sonnet-5-5/);
    assert.match(b, /gemini-3\.8-flash/);
    assert.match(b, /503/, "napis mora povedati dejanski razlog (status ponudnika)");
    assert.doesNotMatch(b, /slovensk/i, b);
  });

  it("razlog iz izida ponudnika: ERR_INPUT_LIMIT (izpit 30. 11.), rok, status; nikoli »zacasno nedosegljiv«", () => {
    assert.equal(razlogNapakeModela({ sporocilo: "OmniRoute (429): DuckDuckGo AI Chat error: ERR_INPUT_LIMIT" }), "vhod je prevelik za ta model");
    assert.equal(razlogNapakeModela({ sporocilo: "The operation was aborted due to timeout" }), "ni odgovoril pravočasno");
    assert.equal(razlogNapakeModela({ sporocilo: "Claude (502): bad gateway" }), "napaka 502");
    assert.equal(napisPovratka("a", "b", "napaka 502"), "Glavni model (a) ni odgovoril (napaka 502), zato je odgovoril nadomestni model (b).");
    assert.doesNotMatch(napisPovratka("a", "b", "x", true), /Slovenian/i);
  });

  it("429 ERR_INPUT_LIMIT ni omejitev hitrosti (brez ponovitve), druga 429 ostane omejitev", () => {
    assert.equal(vzrokNapake(429, JSON.stringify({ error: { message: "DuckDuckGo AI Chat error: ERR_INPUT_LIMIT" } })), null);
    assert.equal(vzrokNapake(429, JSON.stringify({ error: { message: "rate limit" } })), "omejitev");
  });
});
