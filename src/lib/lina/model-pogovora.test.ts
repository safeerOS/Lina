/**
 * Pregled celote 5/1: zasebno pravilo (S7) brez lokalnega modela NE sme pasti v oblak.
 * Na nepopravljeni kodi pade (pokliče svetovalca/oblakni možgan). Ključi so izmišljeni. Brez omrežja (fetch je lažni).
 */
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { nastaviBrezplacneModele, shraniKljucAsistentke } from "./keys.server.ts";
import { modelPogovora } from "./model-pogovora.server.ts";

const KLJUC = "sk-or-v1-izmisljen-kljuc-51test";
const PLACLJIV = "anthropic/claude-sonnet-4.5";
const OKOLJE = ["OPENROUTER_API_KEY", "XAI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "LINA_DATA"];
const shranjeno: Record<string, string | undefined> = {};
const praviFetch = globalThis.fetch;

function pocistiOkolje(): void {
  for (const ime of OKOLJE) {
    shranjeno[ime] = process.env[ime];
    delete process.env[ime];
  }
}
function vrniOkolje(): void {
  globalThis.fetch = praviFetch;
  for (const ime of OKOLJE) {
    if (shranjeno[ime] === undefined) delete process.env[ime];
    else process.env[ime] = shranjeno[ime];
  }
}
afterEach(() => {
  vrniOkolje();
});

/** Lažni fetch šteje zahtevke (kot pregled-0410) — če kaj gre v oblak, je vidno. */
function lazneZahteve(): { vidno: string[]; fetch: typeof globalThis.fetch } {
  const vidno: string[] = [];
  const lazni = (async (_url: string | URL | Request, init?: RequestInit) => {
    vidno.push(String(init?.body ?? ""));
    return new Response(JSON.stringify({ choices: [{ message: { content: "da" } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof globalThis.fetch;
  return { vidno, fetch: lazni };
}

describe("5/1: zasebno pravilo brez lokalnega modela ne pade v oblak", () => {
  it("zasebnoLokalno + oblakni možgan, brez lokalnega => brezOmrezja in NIC v oblak", async () => {
    pocistiOkolje();
    const dir = await mkdtemp(path.join(tmpdir(), "lina-model-pogovora-51-"));
    process.env.LINA_DATA = dir;
    const token = await setupOwner("geslo-test-1234", dir);
    // Oblakni (plačljivi) možgan za pogovor — če bi prišlo do podvojenega pada, bi klical ta.
    await shraniKljucAsistentke({ key: KLJUC, model: PLACLJIV }, token, dir);
    await nastaviBrezplacneModele(false, token, dir);
    // Zasebno pravilo VKLOPLJENO (zasebnoLokalno), lokalnega modela ni.
    await writeFile(path.join(dir, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));

    const { vidno, fetch } = lazneZahteve();
    globalThis.fetch = fetch;
    const signal = new AbortController().signal;
    const klicModela = modelPogovora(dir, "Odkjej geslo za banko", signal)();
    const res = await klicModela([{ vloga: "uporabnik", besedilo: "Kaj je v sporočilu?" }], [], { signal });

    assert.equal(vidno.length, 0, `zasebna vsebina NE sme v oblak, št. zahtevk: ${vidno.length}`);
    assert.equal((res as { brezOmrezja?: boolean }).brezOmrezja, true, `pričakovan brezOmrezja, dobil: ${JSON.stringify(res)}`);
  });
});