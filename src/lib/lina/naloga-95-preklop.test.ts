/**
 * NALOGA-95: ob izpadu ponudnika (401/403, potekla prijava Google, 402, 429) tajnica in asistentka delata naprej z drugim VNESENIM
 * kljucem; obvestilo enkrat; klic brez tisine; rdeca ekipa (ponarejena napaka ne preusmeri na ponudnika, ki ga lastnik ni vnesel).
 * Brez pravega omrezja in kljucev: lazni fetch, izmisljeni kljuci. Komentarji brez sumnikov.
 */
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as adc from "./adc.server.ts";
import { asistentPogovor, MEJA_VNOSA, oknoVnosa } from "./asistent-pogovor.server.ts";
import { readFileSync } from "node:fs";
import { setupOwner } from "./auth.server.ts";
import { t } from "./besedila.ts";
import { zabeleziZdravjePrijave } from "./google-prijava-stanje.ts";
import { glasNaVoljo } from "./glas.server.ts";
import { klicZNadomestnim, nastaviIzbiroMozganov, nastaviPonovitevZaPreizkus, pocistiDnevnikIzbire, stanjeIzbire, type NacrtMozganov } from "./izbira-mozganov.server.ts";
import { kajPotrebujeTebe } from "./kaj-potrebuje-tebe.server.ts";
import { izberiModelPogovora, saveBrain, shraniKljucAsistentke } from "./keys.server.ts";
import { pocistiStanjaPorabe, pristejDnevniPorabi, shraniMejoPorabe } from "./meja-porabe.server.ts";
import { polishReplyIzid } from "./llm.server.ts";
import { LiveMost, type OdvisnostiMosta, type TwilioVrata } from "./live/most.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { izloci, jeIzlocen, klicPoVerigi, nastaviUroPreklopa, odprteIzlocitve, pocistiIzlocitve, RAZMIK_DOBROIMETJA_MS, RAZMIK_PONOVNE_PREVERBE_MS, RAZMIK_PRAVEGA_POSKUSA_MS, verigaPreklopa, vrstaNapake } from "./preklop-ponudnikov.ts";
import { steviloIzlocenih } from "./preklop-ponudnikov.server.ts";
import { verigaAsistentke, verigaKlica } from "./preklop-ponudnikov.server.ts";
import { nastaviMapoPorabeZaPreizkus } from "./providers.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n95-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const KLJUC_GEMINI = "AIzaIzmisljenKljucGemini0095";
const KLJUC_CLAUDE = "sk-ant-izmisljen-kljuc-claude-0095";
const KLJUC_GROK = "xai-izmisljen-kljuc-grok-0095";
const KLJUC_OKOLJE = "sk-izmisljen-kljuc-iz-okolja-0095";
const ODGOVOR = "Seveda, tukaj je moj odgovor na vaše vprašanje.";

type Zahtevek = { gostitelj: string; model: string; kljuc: string; telo?: string };
let zahtevki: Zahtevek[] = [];
let odziv: (z: Zahtevek) => Response | Promise<Response>;
const okolje: Record<string, string | undefined> = {};

function ok(gostitelj: string): Response {
  if (gostitelj === "generativelanguage.googleapis.com") return Response.json({ candidates: [{ content: { parts: [{ text: ODGOVOR }] }, finishReason: "STOP" }] });
  if (gostitelj === "api.anthropic.com") return Response.json({ type: "message", content: [{ type: "text", text: ODGOVOR }], stop_reason: "end_turn" });
  return Response.json({ choices: [{ message: { content: ODGOVOR }, finish_reason: "stop" }] });
}
const napaka = (status: number, telo: unknown = { error: { message: "napaka" } }) => new Response(JSON.stringify(telo), { status });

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
    const glave = new Headers(init?.headers);
    const telo = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
    const model = telo.model ?? decodeURIComponent(u.pathname.split("/models/")[1]?.split(":")[0] ?? "");
    const kljuc = glave.get("x-api-key") ?? glave.get("x-goog-api-key") ?? u.searchParams.get("key") ?? (glave.get("authorization") ?? "").replace(/^Bearer /, "");
    if (!["generativelanguage.googleapis.com", "api.anthropic.com", "api.x.ai", "api.openai.com"].includes(u.hostname)) throw new Error(`nepricakovan naslov ${u.hostname}`);
    const z = { gostitelj: u.hostname, model, kljuc, telo: String(init?.body ?? "") };
    zahtevki.push(z);
    return odziv(z);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = praviFetch;
  nastaviOgrevanjeZaPreizkus(null);
  nastaviPonovitevZaPreizkus(null);
  nastaviUroPreklopa(null);
  adc.nastaviPridobitevZaPreizkus(null);
  adc.pozabiZeton();
  pocistiIzlocitve();
  zabeleziZdravjePrijave("neznano");
  for (const [ime, v] of Object.entries(okolje)) {
    if (v === undefined) delete process.env[ime];
    else process.env[ime] = v;
  }
});

/** Lastnik: gemini (rocno izbran za pogovor), claude in grok; zadnji shranjen (grok) je ponudnik za klice. */
async function pripravi(o: { rocno?: string } = { rocno: "gemini" }): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await saveBrain({ provider: "gemini", model: "gemini-3.8-flash", key: KLJUC_GEMINI }, token, dir);
  await saveBrain({ provider: "claude", model: "claude-sonnet-5-5", key: KLJUC_CLAUDE }, token, dir);
  await saveBrain({ provider: "grok", model: "grok-4.7", key: KLJUC_GROK }, token, dir);
  if (o.rocno) await izberiModelPogovora({ provider: o.rocno, model: "gemini-3.8-flash" }, token, dir);
  zahtevki = [];
  return { dir, token };
}
const zadnja = (r: { zgodovina: Array<{ vloga: string; besedilo: string }> }) => r.zgodovina[r.zgodovina.length - 1]!;

// ------------------------------------------------------------------ cista logika verige

describe("veriga preklopa: vrsta napake, vrstni red, izlocitev", () => {
  it("dostop = kljuc, prijava, dobroimetje; prehodna = omejitev, 5xx, rok", () => {
    for (const vzrok of ["kljuc", "prijava", "dobroimetje"]) assert.equal(vrstaNapake({ ok: false, vzrok }), "dostop");
    assert.equal(vrstaNapake({ ok: false, vzrok: "omejitev" }), "prehodna");
    assert.equal(vrstaNapake({ ok: false, sporocilo: "Napaka (503)" }), "prehodna");
    assert.equal(vrstaNapake({ ok: false, sporocilo: "neznan model" }), "drugo");
    assert.equal(vrstaNapake({ ok: true }), null);
  });

  it("privzeto: izbrani -> drugi po kakovosti -> lokalni -> brezplacni; lastnikov red, neznani id zavrzen", () => {
    const k = [
      { provider: "openrouter" as const, model: "meta-llama/llama-3.3-70b-instruct:free", key: "a" },
      { provider: "custom" as const, model: "lina-lokalni", key: "", naslov: "http://127.0.0.1:1" },
      { provider: "gemini" as const, model: "gemini-3.8-flash", key: "b" },
      { provider: "claude" as const, model: "claude-opus-5-5", key: "c" },
    ];
    assert.deepEqual(verigaPreklopa(k[2]!, k).map((x) => x.model), ["gemini-3.8-flash", "claude-opus-5-5", "lina-lokalni", "meta-llama/llama-3.3-70b-instruct:free"]);
    assert.deepEqual(verigaPreklopa(null, k, ["custom|lina-lokalni", "neznan|x"]).map((x) => x.model)[0], "lina-lokalni");
    assert.equal(verigaPreklopa(null, k, ["neznan|x"]).length, 4, "neznani id ne doda kandidata");
  });

  it("401 -> takoj naslednji (brez ponovitve) in izlocen tudi za naslednji klic; nov kljuc ni izlocen", async () => {
    const a = { provider: "claude" as const, model: "claude-opus-5-5", key: "k1" };
    const b = { provider: "grok" as const, model: "grok-4.7", key: "k2" };
    const klici: string[] = [];
    const klic = async (m: typeof a | typeof b) => {
      klici.push(m.key);
      return m.key === "k1" ? { ok: false, vzrok: "kljuc" } : { ok: true };
    };
    const r = await klicPoVerigi([a, b], klic, { ponovitevMs: 0 });
    assert.equal(r?.izbran.key, "k2");
    assert.deepEqual(klici, ["k1", "k2"]);
    await klicPoVerigi([a, b], klic, { ponovitevMs: 0 });
    assert.deepEqual(klici, ["k1", "k2", "k2"], "izloceni kljuc se ne klice znova");
    assert.equal(jeIzlocen({ ...a, key: "k1-popravljen" }), false);
  });

  it("429: ena ponovitev, nato samo iste ali vecje moci (sibkejsi ne)", async () => {
    const mocan = { provider: "claude" as const, model: "claude-opus-5-5", key: "m" };
    const sibek = { provider: "gemini" as const, model: "gemini-3.5-flash-lite", key: "s" };
    const klici: string[] = [];
    const r = await klicPoVerigi([mocan, sibek], async (m) => (klici.push(m.key), { ok: false, vzrok: "omejitev" }), { ponovitevMs: 0 });
    // sibkejsi se ne klice, zato je mocni dejansko zadnji: odlog mu da se drugo ponovitev (3 klici)
    assert.deepEqual(klici, ["m", "m", "m"]);
    assert.equal(r?.rezultat.ok, false);
    assert.equal(jeIzlocen(mocan), false, "prehodna napaka ne izloci");
  });

  it("napaka kljuca se znova preveri po RAZMIK_PONOVNE_PREVERBE_MS", () => {
    let zdaj = 5_000_000;
    nastaviUroPreklopa(() => zdaj);
    const m = { provider: "claude" as const, model: "claude-opus-5-5", key: "k403" };
    izloci(m, "kljuc");
    assert.equal(jeIzlocen(m), true);
    zdaj += RAZMIK_PONOVNE_PREVERBE_MS;
    assert.equal(jeIzlocen(m), false);
  });

  it("402: izlocen RAZMIK_DOBROIMETJA_MS, nato znova poskusen", () => {
    let zdaj = 1_000_000;
    nastaviUroPreklopa(() => zdaj);
    const m = { provider: "grok" as const, model: "grok-4.7", key: "d" };
    izloci(m, "dobroimetje");
    assert.equal(jeIzlocen(m), true);
    zdaj += RAZMIK_DOBROIMETJA_MS;
    assert.equal(jeIzlocen(m), false);
  });

  it("obvestilo enkrat: 402 po izteku razmika in ponovni napaki ni novo obvestilo; rok se ne ponovi", async () => {
    let zdaj = 1_000_000;
    nastaviUroPreklopa(() => zdaj);
    const m = { provider: "grok" as const, model: "grok-4.7", key: "d2" };
    assert.equal(izloci(m, "dobroimetje"), true);
    zdaj += RAZMIK_DOBROIMETJA_MS;
    assert.equal(jeIzlocen(m), false);
    assert.equal(izloci(m, "dobroimetje"), false, "isti kljuc, ze obvescen");
    const klici: string[] = [];
    await klicPoVerigi([{ provider: "claude" as const, model: "claude-opus-5-5", key: "r1" }], async (k) => (klici.push(k.key), { ok: false, sporocilo: "Ponudnik ni odgovoril pravočasno." }), { ponovitevMs: 0 });
    assert.deepEqual(klici, ["r1"], "rok brez ponovitve");
  });

  it("Vertex: potekla prijava izloci vse modele projekta; nova prijava (prehod v deluje) jih vrne", () => {
    nastaviUroPreklopa(() => 0); // brez ponovne preverbe (razmik se ni pretekel)
    const v1 = { provider: "vertex" as const, model: "gemini-3-flash-preview", key: "", project: "p" };
    const v2 = { ...v1, model: "gemini-3.1-pro-preview" };
    zabeleziZdravjePrijave("deluje");
    izloci(v1, "prijava");
    zabeleziZdravjePrijave("potekla");
    assert.equal(jeIzlocen(v2), true);
    zabeleziZdravjePrijave("deluje");
    assert.equal(jeIzlocen(v2), false);
  });
});

// ------------------------------------------------------------------ asistentka skozi asistentPogovor

describe("asistentka: rocno izbran ponudnik odpove -> drug vneseni kljuc, obvestilo enkrat", () => {
  for (const [ime, odg] of [
    ["401", () => napaka(400, { error: { code: 400, status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } })],
    ["403", () => napaka(403, { error: { code: 403, message: "permission denied" } })],
    ["402", () => napaka(402, { error: { message: "insufficient credit balance" } })],
  ] as const) {
    it(`${ime}: odgovori naslednji kljuc, obvestilo enkrat, izloceni se ne klice znova`, async () => {
      const { dir, token } = await pripravi();
      odziv = (z) => (z.gostitelj === "generativelanguage.googleapis.com" ? odg() : ok(z.gostitelj));
      const r = await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
      assert.equal(r.ok, true, r.sporocilo);
      assert.match(zadnja(r).besedilo, /Lina dela prek/);
      assert.equal(zahtevki[0]!.gostitelj, "generativelanguage.googleapis.com");
      assert.notEqual(zahtevki.at(-1)!.gostitelj, "generativelanguage.googleapis.com");
      zahtevki = [];
      const r2 = await asistentPogovor("In kaj še?", token, dir);
      assert.equal(r2.ok, true, r2.sporocilo);
      assert.ok(!zahtevki.some((z) => z.gostitelj === "generativelanguage.googleapis.com"), "izlocen ponudnik ni klican znova");
      assert.doesNotMatch(zadnja(r2).besedilo, /Lina dela prek/, "obvestilo samo enkrat");
      const k = await kajPotrebujeTebe(token, dir);
      const v = k.viri.find((x) => x.vir === "preklop") as { stevilo: number } | undefined;
      assert.equal(v?.stevilo, 1, "kartica Kaj potrebuje vas");
      assert.equal((await stanjeIzbire(token, dir)).veriga.find((x) => x.ponudnik === "gemini")?.izlocen, true);
    });
  }

  it("en sam kljuc: 403 enkrat, nato deluje -> naslednje sporocilo je odgovorjeno (pravi poskus, ko so vsi izloceni)", async () => {
    const dir = await mkdtemp(path.join(KOREN, "d-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    await saveBrain({ provider: "claude", model: "claude-sonnet-5-5", key: KLJUC_CLAUDE }, token, dir);
    let n = 0;
    odziv = (z) => (n++ === 0 ? napaka(403, { error: { type: "permission_error" } }) : ok(z.gostitelj));
    let zdaj = 10_000_000;
    nastaviUroPreklopa(() => zdaj);
    const r1 = await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
    assert.equal(r1.ok, false);
    zdaj += RAZMIK_PRAVEGA_POSKUSA_MS;
    const r2 = await asistentPogovor("In kaj še?", token, dir);
    assert.equal(r2.ok, true, r2.sporocilo);
    assert.equal(zahtevki.length, 2);
  });

  it("dosezena dnevna meja: ne primarni ne nadomestni ponudnik nista klicana (meja velja tudi za nadomestek)", async () => {
    const { dir, token } = await pripravi();
    pocistiStanjaPorabe();
    nastaviMapoPorabeZaPreizkus(dir);
    await shraniMejoPorabe({ vklop: true, dnevnaMejaZetonov: 50_000 }, token, dir);
    for (const p of ["gemini", "claude", "grok"] as const) await pristejDnevniPorabi(p, "x", 60_000, { dir });
    odziv = (z) => (z.gostitelj === "generativelanguage.googleapis.com" ? napaka(401) : ok(z.gostitelj));
    const r = await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
    assert.equal(r.ok, false);
    assert.equal(zahtevki.length, 0, JSON.stringify(zahtevki));
    nastaviMapoPorabeZaPreizkus(null);
    pocistiStanjaPorabe();
  });

  it("429 na rocno izbranem: kot prej (brez preklopa na drug ponudnik, ena zahteva)", async () => {
    const { dir, token } = await pripravi();
    odziv = (z) => (z.gostitelj === "generativelanguage.googleapis.com" ? napaka(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED" } }) : ok(z.gostitelj));
    await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
    assert.ok(zahtevki.every((z) => z.gostitelj === "generativelanguage.googleapis.com" || z.gostitelj === "api.x.ai"), JSON.stringify(zahtevki));
    assert.equal(odprteIzlocitve().length, 0);
  });

  it("potekla prijava Google (Vertex izbran): odgovori drug kljuc, brez omrezja do Googla", async () => {
    const { dir, token } = await pripravi({ rocno: undefined });
    await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, token, dir);
    await izberiModelPogovora({ provider: "vertex", model: "gemini-3-flash-preview" }, token, dir);
    adc.pozabiZeton();
    adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } })));
    zahtevki = [];
    const r = await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
    assert.equal(r.ok, true, r.sporocilo);
    assert.match(zadnja(r).besedilo, /Prijava Google je potekla - Lina dela prek/);
  });
});

describe("klicZNadomestnim (nacrt samodejne izbire): 401 ni vec konec", () => {
  it("prvi 401 -> naslednji tudi sibkejsi (z oznako preklop); prehodna pa ne nizje", async () => {
    const red = [
      { provider: "claude" as const, model: "claude-opus-5-5", key: "a" },
      { provider: "gemini" as const, model: "gemini-3.5-flash-lite", key: "b" },
    ];
    const nacrt = { stopnja: "zahtevno", razlog: "test", red } as unknown as NacrtMozganov;
    const r = await klicZNadomestnim(nacrt, async (m) => (m.key === "a" ? { ok: false, vzrok: "kljuc", sporocilo: "x" } : { ok: true }));
    assert.equal(r.izbran.key, "b");
    assert.equal(r.mozgani.preklop, true);
    pocistiIzlocitve();
    const r2 = await klicZNadomestnim(nacrt, async (m) => (m.key === "a" ? { ok: false, vzrok: "omejitev", sporocilo: "x" } : { ok: true }));
    assert.equal(r2.rezultat.ok, false);
    assert.match((r2.rezultat as { sporocilo: string }).sporocilo, /Šibkejšega modela nisem uporabila sama/);
  });
});

// ------------------------------------------------------------------ tajnica

describe("tajnica (pot Gather): odgovor modela prek verige, Live/glas ob potekli prijavi ni na voljo", () => {
  it("ponudnik za klice (grok) 401 -> parafraza iz drugega vnesenega kljuca", async () => {
    const { dir } = await pripravi({ rocno: undefined });
    process.env.LINA_LLM = "1";
    odziv = (z) => (z.gostitelj === "api.x.ai" ? napaka(401) : ok(z.gostitelj));
    const r = await polishReplyIzid("Odpiralni čas je od 8 do 16.", dir, 5000);
    assert.equal(r, ODGOVOR);
    assert.equal(zahtevki[0]!.gostitelj, "api.x.ai");
    assert.ok(zahtevki.length >= 2);
    zahtevki = [];
    await polishReplyIzid("Odpiralni čas je od 8 do 16.", dir, 5000);
    assert.ok(!zahtevki.some((z) => z.gostitelj === "api.x.ai"), "izlocen kljuc za klice ni klican ob vsakem klicu");
  });

  it("odgovor modela, odrezan na meji žetonov, ne gre v govor: parafraze ni", async () => {
    const { dir } = await pripravi({ rocno: undefined });
    process.env.LINA_LLM = "1";
    const kos = "Odpiralni čas je od osmih do šestna";
    odziv = (z) =>
      z.gostitelj === "generativelanguage.googleapis.com"
        ? Response.json({ candidates: [{ content: { parts: [{ text: kos }] }, finishReason: "MAX_TOKENS" }] })
        : z.gostitelj === "api.anthropic.com"
          ? Response.json({ type: "message", content: [{ type: "text", text: kos }], stop_reason: "max_tokens" })
          : Response.json({ choices: [{ message: { content: kos }, finish_reason: "length" }] });
    assert.equal(await polishReplyIzid("Odpiralni čas je od 8 do 16.", dir, 5000), null);
    assert.ok(zahtevki.length >= 1);
  });

  it("odgovor modela nad 500 znakov ne gre v govor (prej tiho odrezan na 500): parafraze ni", async () => {
    const { dir } = await pripravi({ rocno: undefined });
    process.env.LINA_LLM = "1";
    const dolg = "Odpiralni čas je od osmih do šestnajstih. ".repeat(20);
    assert.ok(dolg.length > 500);
    odziv = (z) =>
      z.gostitelj === "generativelanguage.googleapis.com"
        ? Response.json({ candidates: [{ content: { parts: [{ text: dolg }] }, finishReason: "STOP" }] })
        : z.gostitelj === "api.anthropic.com"
          ? Response.json({ type: "message", content: [{ type: "text", text: dolg }], stop_reason: "end_turn" })
          : Response.json({ choices: [{ message: { content: dolg }, finish_reason: "stop" }] });
    assert.equal(await polishReplyIzid("Odpiralni čas je od 8 do 16.", dir, 5000), null);
    assert.ok(zahtevki.length >= 1);
  });

  it("lastnikov primer: klici na Vertex, prijava potekla (invalid_grant) -> parafraza iz drugega vnesenega kljuca", async () => {
    const { dir, token } = await pripravi({ rocno: undefined });
    await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, token, dir);
    process.env.LINA_LLM = "1";
    adc.pozabiZeton();
    adc.nastaviPridobitevZaPreizkus(async () => Promise.reject(Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } })));
    zahtevki = [];
    const r = await polishReplyIzid("Odpiralni čas je od 8 do 16.", dir, 5000);
    assert.equal(r, ODGOVOR);
    assert.ok(zahtevki.length >= 1 && zahtevki.every((z) => z.gostitelj !== "aiplatform.googleapis.com"));
  });

  it("potekla prijava: glas Vertex (in pot Live) ni na voljo -> klic gre na Gather", async () => {
    const { dir, token } = await pripravi({ rocno: undefined });
    await saveBrain({ provider: "vertex", model: "gemini-3-flash-preview", project: "izmisljen-projekt" }, token, dir);
    process.env.LINA_LLM = "1";
    zabeleziZdravjePrijave("deluje");
    assert.equal(await glasNaVoljo(dir), true);
    zabeleziZdravjePrijave("potekla");
    assert.equal(await glasNaVoljo(dir), false);
  });

  it("most Live: nastavitve ne uspejo (potekla prijava) -> zasilno opravicilo, ne tisina", async () => {
    const poslano: string[] = [];
    let zaprto = false;
    const twilio: TwilioVrata = { poslji: (b) => void poslano.push(b), zapri: () => void (zaprto = true) };
    const slisano: string[] = [];
    const odv: OdvisnostiMosta = {
      porabiZeton: () => ({ izid: "ok", from: "+38640000001" }),
      nalozi: async () => {
        throw new Error("Live potrebuje prijavo Google Cloud (Vertex).");
      },
      oprostiloZasilno: async () => `${t("oprostiteSlovo")}`,
      odpriLive: async () => {
        throw new Error("ne sme se odpreti");
      },
      zapisnik: {
        zacni: async () => undefined, izrek: async () => undefined, odgovor: async () => undefined, vrzel: async () => undefined,
        cas: async () => null, povprasevanje: async () => ({ sprejeto: [], zavrnjeno: [] }), zakljuci: async () => undefined,
      },
      zasedenost: { osvezi: () => undefined, sprosti: () => undefined },
      posnetek: async (b) => (slisano.push(b), new Uint8Array(1600)),
      tikMs: 10,
    } as OdvisnostiMosta;
    const most = new LiveMost(twilio, odv);
    most.naSporocilo(JSON.stringify({ event: "connected" }));
    most.naSporocilo(JSON.stringify({ event: "start", start: { streamSid: "MZ1", callSid: "KLIC-95", mediaFormat: { encoding: "audio/x-mulaw", sampleRate: 8000, channels: 1 }, customParameters: { zeton: "z" } } }));
    const rok = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
    while (!poslano.some((p) => p.includes('"media"')) && Date.now() < rok) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(slisano, [t("oprostiteSlovo")]);
    assert.ok(poslano.some((p) => p.includes('"media"')), "klicatelj slisi opravicilo");
    assert.equal(zaprto, false, "klic se ne zapre pred koncem opravicila");
    const rok2 = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
    while (!zaprto && Date.now() < rok2) await new Promise((r) => setTimeout(r, 20));
    assert.equal(zaprto, true, "po opravicilu se klic konca");
  });
});

// ------------------------------------------------------------------ rdeca ekipa

describe("rdeca ekipa: ponarejena napaka ne preusmeri izven lastnikovih kljucev", () => {
  it("vsi vneseni vrnejo 401: kljuc iz okolja (OPENAI_API_KEY) se ne uporabi nikoli", async () => {
    const { dir, token } = await pripravi();
    process.env.OPENAI_API_KEY = KLJUC_OKOLJE;
    odziv = () => napaka(401);
    const r = await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
    assert.equal(r.ok, false);
    assert.ok(!zahtevki.some((z) => z.gostitelj === "api.openai.com" || z.kljuc === KLJUC_OKOLJE));
    assert.ok(!(await verigaKlica(dir)).some((m) => m.key === KLJUC_OKOLJE));
  });

  it("veriga z id, ki ni shranjen: nastavitev zavrnjena, rocno vpisan v datoteko se ignorira", async () => {
    const { dir, token } = await pripravi();
    await assert.rejects(nastaviIzbiroMozganov({ veriga: ["openai|gpt-6", "grok|grok-4.7"] }, token, dir));
    writeFileSync(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, veriga: ["openai|gpt-6"] }));
    const v = await verigaAsistentke(dir, { provider: "gemini", model: "gemini-3.8-flash", key: KLJUC_GEMINI });
    assert.ok(v.every((m) => m.provider !== "openai"));
    const s = await nastaviIzbiroMozganov({ veriga: ["grok|grok-4.7", "claude|claude-sonnet-5-5"] }, token, dir);
    assert.deepEqual(s.veriga.slice(0, 2).map((x) => x.id), ["grok|grok-4.7", "claude|claude-sonnet-5-5"]);
    await assert.rejects(nastaviIzbiroMozganov({ veriga: [] }, "napacen-zeton", dir));
  });

  it("B9: brez mozganov za klice (lasten streznik ni na lastnikovi napravi) ni verige; lasten streznik asistentke ne gre v oblak", async () => {
    const { dir } = await pripravi({ rocno: undefined });
    writeFileSync(path.join(dir, "kljuci.json"), JSON.stringify({ provider: "custom", model: "moj-model", naslov: "https://primer.invalid/v1" }));
    assert.deepEqual(await verigaKlica(dir), []);
    for (const model of ["moj-model", "lina-lokalni"]) {
      const v = await verigaAsistentke(dir, { provider: "custom", model, key: "", naslov: "http://127.0.0.1:1" });
      assert.deepEqual(v.map((m) => m.provider), ["custom"], model);
    }
  });

  it("kartica steje samo trenutno shranjene izlocene kljuce (zamenjan kljuc ne steje)", async () => {
    const { dir, token } = await pripravi({ rocno: undefined });
    izloci({ provider: "claude", model: "claude-sonnet-5-5", key: KLJUC_CLAUDE }, "kljuc");
    assert.equal(await steviloIzlocenih(dir), 1);
    await saveBrain({ provider: "claude", model: "claude-sonnet-5-5", key: `${KLJUC_CLAUDE}-nov` }, token, dir);
    assert.equal(await steviloIzlocenih(dir), 0);
  });

  it("kljuc samo za asistentko (OpenRouter) ni v verigi klica", async () => {
    const { dir, token } = await pripravi({ rocno: undefined });
    await shraniKljucAsistentke({ key: "sk-or-izmisljen-kljuc-asistentke-0095", model: "anthropic/claude-opus-5-5", soglasje: true }, token, dir);
    assert.ok((await verigaKlica(dir)).every((m) => m.provider !== "openrouter"), JSON.stringify((await verigaKlica(dir)).map((m) => m.provider)));
  });

  it("brezplacni model nikoli v verigi klica (vsebina klica)", async () => {
    const { dir } = await pripravi({ rocno: undefined });
    assert.ok((await verigaKlica(dir)).every((m) => !m.model.endsWith(":free")));
  });

  it("P1: ob zaupno je brezplačni izbrani asistentke izločen (zaupna vsebina ne gre brezplačnemu modelu)", async () => {
    const { dir } = await pripravi({ rocno: undefined });
    const prosti = { provider: "openrouter" as const, model: "meta-llama/llama-3.3-70b-instruct:free", key: "sk-izmisljen-asistentke-0095" };
    const brez = await verigaAsistentke(dir, prosti);
    assert.ok(brez.some((m) => m.model === prosti.model), "brez zaupno: brezplačni izbrani je na čelu verige");
    const zZaup = await verigaAsistentke(dir, prosti, { zaupno: true });
    assert.ok(!zZaup.some((m) => m.model === prosti.model), "z zaupno: brezplačni izbrani je izločen");
  });
});

// ------------------------------------------------------------------ dolg vnos v pogovoru (lastnik 6. 12. 2026: omejitev vnosa odpravljena)

describe("dolg vnos v pogovoru", () => {
  it("okno modela: do 2000 znakov nespremenjeno, daljse raste z dolzino in ostane pod mejo ponudnika", () => {
    assert.deepEqual([1, 2000, 2001, 20_000, MEJA_VNOSA].map(oknoVnosa), [4000, 4000, 6001, 24_000, 94_000]);
    assert.ok(oknoVnosa(MEJA_VNOSA) < 100_000);
  });

  it("celo sporocilo (zacetek, sredina, konec) pride do ponudnika in se shrani v pogovor", async () => {
    const { dir, token } = await pripravi();
    const dolgo = `ZACETEK-OZNAKA ${"Stavek o delavnici in narocilih. ".repeat(500)}SREDINA-OZNAKA ${"Se en stavek o rokih in strankah. ".repeat(500)}KONEC-OZNAKA`;
    assert.ok(dolgo.length > 30_000);
    const r = await asistentPogovor(dolgo, token, dir);
    assert.equal(r.ok, true, r.sporocilo);
    const telo = zahtevki.find((x) => x.telo?.includes("ZACETEK-OZNAKA"))?.telo ?? "";
    for (const oznaka of ["ZACETEK-OZNAKA", "SREDINA-OZNAKA", "KONEC-OZNAKA", "Lina:"]) assert.ok(telo.includes(oznaka), oznaka);
    assert.equal(r.zgodovina.find((x) => x.vloga === "lastnik")?.besedilo, dolgo);
  });

  it("rob: 90.000 znakov s ponavljanjem in oznakami gre skozi v omejenem casu; kar je cez mejo, se odreze", async () => {
    const { dir, token } = await pripravi();
    const rep = " KONEC-ROB";
    const vnos = `${"besede [[x: in se \t presledki   ".repeat(4000).slice(0, MEJA_VNOSA - rep.length)}${rep}${"z".repeat(5000)}`;
    const zacetek = Date.now();
    const r = await asistentPogovor(vnos, token, dir);
    assert.equal(r.ok, true, r.sporocilo);
    assert.ok(Date.now() - zacetek < 10_000, `trajalo ${Date.now() - zacetek} ms`);
    const telo = zahtevki.find((x) => x.telo?.includes("KONEC-ROB"))?.telo ?? "";
    assert.ok(telo.includes("Lina:"), "konec vhoda (poziv Lini) ni odrezan");
    assert.equal(telo.includes("zzzzz"), false, "besedilo nad mejo vnosa ne gre v model");
    assert.equal(r.zgodovina.find((x) => x.vloga === "lastnik")?.besedilo.length, MEJA_VNOSA);
  });

  it("ponovljene vrstice (oznake izpusta besedilo podaljsajo) in zgodovina: konec vhoda ni odrezan", async () => {
    const { dir, token } = await pripravi();
    await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
    zahtevki = [];
    const vnos = `PRVA-VRSTICA\n${Array.from({ length: 6000 }, (_, i) => `v${i}\nv${i}`).join("\n")}\nZADNJA-VRSTICA`;
    const r = await asistentPogovor(vnos, token, dir);
    assert.equal(r.ok, true, r.sporocilo);
    const telo = zahtevki.find((x) => x.telo?.includes("PRVA-VRSTICA"))?.telo ?? "";
    assert.ok(telo.includes("ZADNJA-VRSTICA"), "konec lastnikovega sporocila je odrezan");
    assert.ok(/Lina:"/.test(telo), "poziv Lini je odrezan");
  });

  it("kratko sporocilo: en klic ponudnika, vhod pod 4000 znaki kot prej", async () => {
    const { dir, token } = await pripravi();
    const r = await asistentPogovor("Kaj misliš o tem, da bi v delavnici jutri delali dlje, ker je veliko naročil?", token, dir);
    assert.equal(r.ok, true, r.sporocilo);
    const klic = zahtevki.filter((x) => x.telo?.includes("delavnici jutri"));
    assert.equal(klic.length, 1);
    assert.ok(/Lastnik: Kaj misli/.test(klic[0]!.telo!));
  });

  it("izbor zgodovine za varnostno odlocitev in vhod modela uporablja isto okno (v asistentPogovor ni vec klica s privzetim oknom)", () => {
    const vir = readFileSync(new URL("./asistent-pogovor.server.ts", import.meta.url), "utf8");
    const telo = vir.slice(vir.indexOf("async function asistentPogovorNotranji("), vir.indexOf("export async function asistentPogovorSibkejsi("));
    assert.ok(telo.includes("zgodovinaVMeji(zgodovina, celo, okno)"));
    assert.equal(/zgodovinaVMeji\(zgodovina, novo/.test(telo), false);
  });
});
