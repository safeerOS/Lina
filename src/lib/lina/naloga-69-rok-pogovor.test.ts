/**
 * Naloga 69 (N54-4): rok glavnega klica POGOVORA (ne samo callProvider) po moci modela - mocan model, ki odgovori po 26 s, dobi odgovor;
 * sibek model po 26 s dobi jasno sporocilo z rokom (ne surovega »aborted due to timeout«). Lasten streznik, lazni fetch z zamikom.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { savePravila } from "./pravila.server.ts";
import { sporociloKljuca } from "./providers.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n69r-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const praviFetch = globalThis.fetch;
const staroOkolje = process.env.LINA_DATA;
afterEach(() => {
  globalThis.fetch = praviFetch;
  if (staroOkolje === undefined) delete process.env.LINA_DATA;
  else process.env.LINA_DATA = staroOkolje;
});

async function pogovor(model: string) {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  const token = await setupOwner("geslo-test-1234", dir);
  await savePravila({ nacinKlica: "osebna" }, token, dir);
  await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-preizkusa-1234", model, uporabiZaPogovor: true }, token, dir);
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    await new Promise<void>((res, rej) => {
      const t = setTimeout(res, 26_000);
      init?.signal?.addEventListener("abort", () => (clearTimeout(t), rej(init.signal!.reason)), { once: true });
    });
    return new Response(JSON.stringify({ choices: [{ message: { content: "Dober dan, kako vam lahko pomagam?" }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
  return asistentPogovor("Pozdravljena, kaj je novega?", token, dir);
}

test("mocan model v pogovoru odgovori po 26 s, sibek dobi jasno sporocilo o roku", { timeout: 90_000 }, async () => {
  const mocan = await pogovor("gemini-3.1-pro");
  assert.equal(mocan.ok, true, mocan.sporocilo);
  const sibek = await pogovor("gemini-3.5-flash-lite");
  assert.equal(sibek.ok, false);
  assert.match(sibek.sporocilo, /^Model gemini-3\.5-flash-lite ni odgovoril v 25 s\./);
});

test("Vertex: 401/403 ni »vnesite nov kljuc«, ampak prijava Google", () => {
  const s = sporociloKljuca("vertex", 403, "{}");
  assert.match(s, /Prijava Google Cloud \(Vertex AI\).*En korak: .*»Prijava z Google«/);
  assert.doesNotMatch(s, /nov ključ/);
});
