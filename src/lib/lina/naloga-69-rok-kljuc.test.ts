/**
 * Naloga 69: (N54-4) mocan model v pogovoru dobi daljsi rok kot 25 s (meritev 54: pro odrezan pri 25,0 s); (kljuc) blokiran ali
 * neveljaven kljuc in potekla prijava Google povejo, KATERI kljuc ne deluje in en korak - brez kljuca in besedila ponudnika.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { callProvider } from "./providers.ts";
import { rokPogovora } from "./izbira-mozganov.ts";
import { nastaviToplePovezave } from "./povezave.server.ts";
import { nastaviOgrevanjeZaPreizkus } from "./ogrevanje-klica.server.ts";

const KLJUC = "AIzaSyN69preizkusniKljuc000000000000";
const izvirni = globalThis.fetch;
let klicev = 0;

beforeEach(() => {
  nastaviToplePovezave(false);
  nastaviOgrevanjeZaPreizkus(async () => {});
  klicev = 0;
});
afterEach(() => {
  globalThis.fetch = izvirni;
});

/** Lazni fetch: odgovori po zamiku, upostevajoc prekinitev (rok). */
function zamik(ms: number, status = 200, telo: unknown = { candidates: [{ content: { parts: [{ text: "Odgovor." }] } }] }): typeof fetch {
  return (async (_u: unknown, init?: RequestInit) => {
    klicev++;
    await new Promise<void>((res, rej) => {
      const t = setTimeout(res, ms);
      init?.signal?.addEventListener("abort", () => (clearTimeout(t), rej(init.signal!.reason)), { once: true });
    });
    return new Response(JSON.stringify(telo), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

test("rok pogovora po moci: pro 60 s, lite privzeto", () => {
  assert.equal(rokPogovora("gemini", "gemini-3.1-pro-preview"), 60_000);
  assert.equal(rokPogovora("gemini", "gemini-3.5-flash-lite"), undefined);
  assert.equal(rokPogovora("gemini", "gemini-3-flash-preview"), undefined);
});

test("N54-4: odgovor po 26 s uspe z daljsim rokom, brez njega je odrezan pri 25 s", { timeout: 60_000 }, async () => {
  globalThis.fetch = zamik(26_000);
  const osnova = { provider: "gemini" as const, model: "gemini-3.1-pro-preview", key: KLJUC, text: "Pozdrav", vsebinaKlica: false };
  const rok = rokPogovora(osnova.provider, osnova.model);
  const [dolg, kratek] = await Promise.all([
    callProvider({ ...osnova, timeoutMs: rok, zgornjiRokMs: rok }),
    callProvider({ ...osnova }),
  ]);
  assert.equal(klicev, 2);
  assert.equal(dolg.ok, true, JSON.stringify(dolg));
  assert.equal(kratek.ok, false);
});

test("kljuc blokiran za Gemini API: ime ponudnika, oznaka in en korak, brez kljuca", async () => {
  globalThis.fetch = zamik(0, 403, { error: { code: 403, message: `Requests to this API are blocked. key=${KLJUC}`, status: "PERMISSION_DENIED", details: [{ reason: "API_KEY_SERVICE_BLOCKED" }] } });
  const r = await callProvider({ provider: "gemini", model: "gemini-3.5-flash-lite", key: KLJUC, text: "Pozdrav", vsebinaKlica: false });
  assert.equal(r.ok, false);
  const s = (r as { sporocilo: string }).sporocilo;
  assert.match(s, /Ključ Gemini je blokiran za ta API \(403, API_KEY_SERVICE_BLOCKED\)\. En korak: /);
  assert.equal(s.includes(KLJUC), false);
  assert.equal(s.includes("Requests to this API"), false);
});

test("neveljaven kljuc (401): kateri kljuc in en korak", async () => {
  globalThis.fetch = zamik(0, 401, { error: { message: "bad key" } });
  const r = await callProvider({ provider: "anthropic", model: "claude-sonnet-5-5", key: KLJUC, text: "Pozdrav", vsebinaKlica: false });
  assert.equal(r.ok, false);
  assert.match((r as { sporocilo: string }).sporocilo, /^Ključ .+ ni veljaven ali nima dovoljenja \(401\)\. En korak: v Nastavitve → Računalnik in ključi vnesite nov ključ /);
});

test("potekla prijava Google (ADC): en korak v Lini", async () => {
  const { ADC_MANJKA } = await import("./adc.server.ts");
  assert.match(ADC_MANJKA, /je ni ali je potekla\)\. En korak: v Nastavitve → Računalnik in ključi kliknite »Prijava z Google«/);
});
