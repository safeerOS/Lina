/**
 * Ovira za preizkuse zasebnosti (lastnik 14. 12. 2026, opazanje 0306): ko preizkus zamenja globalThis.fetch, gre skozenj tudi topli
 * bazen (Googlovi gostitelji), sicer stevec »0 zahtevkov v oblak« ne vidi Googla. Brez zunanjega omrezja (127.0.0.1:9).
 */
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { nastaviPovezaveZaPreizkus, nastaviToplePovezave, topliFetch } from "./povezave.server.ts";

const pravi = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = pravi;
  nastaviToplePovezave(false);
  nastaviPovezaveZaPreizkus();
});

it("zamenjan globalThis.fetch vidi tudi klic, ki bi sicer sel v topli bazen", async () => {
  nastaviPovezaveZaPreizkus({ dovoli: () => true });
  nastaviToplePovezave(true);
  const videno: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => { videno.push(String(url)); return new Response("{}"); }) as typeof fetch;
  const r = await topliFetch("https://127.0.0.1:9/v1/x", { signal: AbortSignal.timeout(2000) }).catch((e: unknown) => e);
  assert.deepEqual(videno, ["https://127.0.0.1:9/v1/x"], `odgovor: ${r instanceof Error ? r.message : "ok"}`);
});
