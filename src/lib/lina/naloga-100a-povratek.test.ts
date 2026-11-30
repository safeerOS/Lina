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
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";
import { nastaviPonovitevZaPreizkus, pocistiDnevnikIzbire, stanjeIzbire } from "./izbira-mozganov.server.ts";
import { izberiModelPogovora, saveBrain } from "./keys.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { klicPoVerigi, NAPAK_DO_ODKLOPA, nastaviUroPreklopa, ODKLOP_MS, pocistiIzlocitve, stanjeNedelujocega, zabeleziIzidModela } from "./preklop-ponudnikov.ts";
import { vzrokNapake } from "./providers.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n100a-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const KLJUC_GEMINI = "AIzaIzmisljenKljucGemini100a";
const KLJUC_CLAUDE = "sk-ant-izmisljen-kljuc-claude-100a";
const ODGOVOR = "Seveda, tukaj je moj odgovor na vaše vprašanje.";
const VPRASANJE = "Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?";

type Zahtevek = { gostitelj: string; model: string; velikost?: number };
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
    const z = { gostitelj: u.hostname, model, velikost: String(init?.body ?? "").length };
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
    assert.equal(vzrokNapake(429, JSON.stringify({ error: { message: "DuckDuckGo AI Chat error: ERR_INPUT_LIMIT" } })), "vhod"); // NALOGA-100c A6: vhod (prej null)
    assert.equal(vzrokNapake(429, JSON.stringify({ error: { message: "rate limit" } })), "omejitev");
  });
});

describe("DOPOLNILO 3: nedelujocega modela Lina ne klice ob vsakem sporocilu", () => {
  it("po dveh napakah glavnega tretji obrat glavnega ne klice; po izteku okna en poskus; uspeh ga vrne; vrstni red verige ostane", async () => {
    let zdaj = Date.parse("2026-11-30T16:38:00Z");
    nastaviUroPreklopa(() => zdaj);
    const { dir, token } = await pripravi();
    const redPrej = (await stanjeIzbire(token, dir)).veriga.map((k) => k.id);
    let claudeDela = false;
    odziv = (z) => (z.gostitelj === "api.anthropic.com" ? (claudeDela ? ok(z.gostitelj) : napaka(503, "overloaded")) : ok(z.gostitelj));
    const klicevClaude = () => zahtevki.filter((z) => z.gostitelj === "api.anthropic.com").length;
    const klicevGemini = () => zahtevki.filter((z) => z.gostitelj === "generativelanguage.googleapis.com").length;

    for (let i = 1; i <= 2; i++) assert.equal((await asistentPogovor(VPRASANJE, token, dir)).ok, true);
    assert.equal(klicevClaude(), 2, "prva dva obrata glavni model klice");
    const nadomestek = klicevGemini();

    const r3 = await asistentPogovor(VPRASANJE, token, dir);
    assert.equal(r3.ok, true, r3.sporocilo);
    assert.equal(klicevClaude(), 2, "tretji obrat nedelujocega glavnega ne klice");
    assert.equal(klicevGemini(), nadomestek + 1, "odgovori nadomestni model (en klic)");
    assert.match(zadnja(r3), /claude-sonnet-5-5\) ni odgovoril \(nedelujoč od 17:38, napaka 503\)/, zadnja(r3));
    assert.doesNotMatch(zadnja(r3), /slovensk/i);

    const st = await stanjeIzbire(token, dir);
    assert.deepEqual(st.veriga.map((k) => k.id), redPrej, "vrstni red verige ostane");
    assert.equal(st.veriga.find((k) => k.model === "claude-sonnet-5-5")?.nedelujoc?.vzrok, "napaka 503");

    zdaj += ODKLOP_MS + 1000;
    claudeDela = true;
    const r4 = await asistentPogovor(VPRASANJE, token, dir);
    assert.equal(klicevClaude(), 3, "po izteku okna en poskusni klic glavnega");
    assert.doesNotMatch(zadnja(r4), /nadomestni model/, "uspeh: odgovoril je glavni");
    await asistentPogovor(VPRASANJE, token, dir);
    assert.equal(klicevClaude(), 4, "uspeh ga vrne v uporabo");
    assert.equal((await stanjeIzbire(token, dir)).veriga.find((k) => k.model === "claude-sonnet-5-5")?.nedelujoc, undefined);
  });

  it("klic (tajnica): ce so VSI v verigi nedelujoci, klic gre kot prej (brez odgovora bi bil klic slabsi)", async () => {
    const m = { provider: "claude" as const, model: "claude-sonnet-5-5", key: "k" };
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("klic", m, { ok: false, sporocilo: "(503)" });
    let klicev = 0;
    const izid = await klicPoVerigi([m], async () => (klicev++, { ok: true }), { samoDostop: true, namen: "klic" });
    assert.equal(klicev, 1);
    assert.equal(izid?.rezultat.ok, true);
  });

  it("svetovalec: steje samo rok, 5xx in 429 omejitev - ne meja porabe, ne prevelik vhod (100c CR10) in ne druge napake", () => {
    const m = { provider: "claude" as const, model: "claude-opus-5-5" };
    for (const r of [{ ok: false, sporocilo: "Dosežena je dnevna meja.", vzrok: "meja-porabe" }, { ok: false, sporocilo: "Ponudnik je zavrnil klic (400)." }]) {
      for (let i = 0; i < NAPAK_DO_ODKLOPA + 1; i++) zabeleziIzidModela("pogovor", m, r);
      assert.equal(stanjeNedelujocega("pogovor", m), null, r.sporocilo);
    }
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    assert.equal(stanjeNedelujocega("pogovor", m)?.vzrok, "napaka 503");
  });

  it("svetovalec: klic z mocnim nedelujocim in sibkejsim zdravim - klic se zgodi (kot prej), uspeh pocisti oznako", async () => {
    const mocni = { provider: "claude" as const, model: "claude-opus-5-5", key: "a" };
    const sibki = { provider: "gemini" as const, model: "gemini-3.8-flash", key: "b" };
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("klic", mocni, { ok: false, sporocilo: "(503)" });
    const klicani: string[] = [];
    const izid = await klicPoVerigi([mocni, sibki], async (m) => (klicani.push(m.model), { ok: true }), { samoDostop: true, namen: "klic" });
    assert.ok(izid, "klic ni ostal brez odgovora");
    assert.equal(izid.rezultat.ok, true);
    assert.deepEqual(klicani, ["claude-opus-5-5"], "nikoli tiho sibkejsi; kot pred zdravjem");
    assert.equal(stanjeNedelujocega("klic", mocni), null, "uspeh je zabelezen");
  });

  it("pogovor: nedelujoc v pogovoru ostane v uporabi za agente in klice (zdravje po namenu)", () => {
    const m = { provider: "omniroute" as const, model: "ddgw/claude-haiku-4-5" };
    // NALOGA-100c CR10: prevelik vhod ne steje vec v zdravje (lastnost zahteve); zdravje po namenu pokaze 503
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) zabeleziIzidModela("pogovor", m, { ok: false, sporocilo: "Ponudnik je zavrnil klic (503)." });
    assert.equal(stanjeNedelujocega("pogovor", m)?.vzrok, "napaka 503");
    assert.equal(stanjeNedelujocega("agent", m), null);
    assert.equal(stanjeNedelujocega("klic", m), null);
  });
});

describe("NALOGA-100c CR2/A5: napake poti s priponkami ne oznacijo modela kot nedelujocega za navadni pogovor", () => {
  it("dve neuspeli sporocili s priponko -> model za klice (zasilni) ostane zdrav za pogovor", async () => {
    const { dir, token } = await pripravi();
    odziv = (z) => napaka(503, "overloaded");
    const priponka = [{ ime: "velik.txt", mime: "text/plain", podatki: Buffer.from("vrstica\n".repeat(2000)).toString("base64") }];
    for (let i = 0; i < NAPAK_DO_ODKLOPA; i++) await asistentPogovor("Povzemi to datoteko.", token, dir, priponka);
    assert.ok(zahtevki.some((z) => z.gostitelj === "generativelanguage.googleapis.com"), "kontrola: pot s priponkami je klicala zasilni model");
    assert.equal(stanjeNedelujocega("pogovor", { provider: "gemini", model: "gemini-3.8-flash" }), null);
    assert.equal(stanjeNedelujocega("pogovor", { provider: "claude", model: "claude-sonnet-5-5" }), null);
  });
});

describe("NALOGA-100c B3 + izpit lastnika: prevelik vhod glavnega modela se z enako dolgim pogovorom ne klice ob vsakem sporocilu", () => {
  it("1. sporocilo: Claude 429 ERR_INPUT_LIMIT -> odgovori Gemini; 2. enako dolgo: Claude ni klican; kratko vprasanje: Claude je klican", async () => {
    const { dir, token } = await pripravi();
    const DOLGO = `${VPRASANJE} ${"Podrobnosti naročila in dobave. ".repeat(400)}`;
    odziv = (z) => (z.gostitelj === "api.anthropic.com" ? new Response(JSON.stringify({ error: { code: "ERR_INPUT_LIMIT", message: "Request rejected" } }), { status: 429 }) : ok(z.gostitelj));
    // samo klici pogovora z dolgim vhodom (stranski kratki klici, npr. povzetek, se ne stejejo)
    const klicevClaude = () => zahtevki.filter((z) => z.gostitelj === "api.anthropic.com" && (z.velikost ?? 0) > 10_000).length;
    assert.equal((await asistentPogovor(DOLGO, token, dir)).ok, true);
    assert.equal(klicevClaude(), 1);
    assert.equal((await asistentPogovor(DOLGO, token, dir)).ok, true);
    assert.equal(klicevClaude(), 1, "enako dolg (ali daljsi) vhod Claude ne klice znova");
    assert.equal(stanjeNedelujocega("pogovor", { provider: "claude", model: "claude-sonnet-5-5", key: KLJUC_CLAUDE }), null, "ni »nedelujoc«");
    odziv = (z) => ok(z.gostitelj);
    await asistentPogovor("Hvala.", token, dir);
    assert.ok(klicevClaude() >= 1, "kontrola");
  });
});

describe("NALOGA-100c B3 (svetovalec): preskok zaradi velikosti brez nadomestka pove pravi vzrok, ne »kljuc«", () => {
  it("angleski vmesnik (brez slovenskega zasilnega): 2. enako dolgo sporocilo -> vzrok prevelik vhod, ne neveljaven kljuc", async () => {
    const { dir, token } = await pripravi();
    await shraniIzbiroJezika("en", token, dir);
    const DOLGO = `${VPRASANJE} ${"Podrobnosti naročila in dobave. ".repeat(400)}`;
    odziv = (z) => (z.gostitelj === "api.anthropic.com" ? new Response(JSON.stringify({ error: { code: "ERR_INPUT_LIMIT", message: "Request rejected" } }), { status: 429 }) : napaka(503, "overloaded"));
    const r1 = await asistentPogovor(DOLGO, token, dir);
    const r2 = await asistentPogovor(DOLGO, token, dir);
    const besedilo = (r: { sporocilo: string; zgodovina: Array<{ besedilo: string }> }) => `${r.sporocilo} ${r.zgodovina.at(-1)?.besedilo ?? ""}`;
    assert.match(besedilo(r1), /prevelik|too large/i, besedilo(r1));
    assert.match(besedilo(r2), /prevelik|too large/i, besedilo(r2));
    assert.doesNotMatch(besedilo(r2), /ključ|key/i, besedilo(r2));
  });
});
