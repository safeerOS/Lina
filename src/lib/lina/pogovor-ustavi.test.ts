/** F2: »Ustavi« prekine klic modela na strezniku (signal), brez nadomestnih klicev; v pogovoru ostane obvestilo. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

process.env.LINA_LLM = process.env.LINA_LLM ?? "1";

describe("F2: strezniska prekinitev klica modela", () => {
  it("ustaviPogovor prekine tekoci klic, ne klice drugih modelov in zapise obvestilo", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lina-ustavi-"));
    const praviFetch = globalThis.fetch;
    const staroDom = process.env.HOME;
    const staroOkolje = process.env.LINA_DATA;
    process.env.HOME = dir;
    try {
      const { setupOwner } = await import("./auth.server.ts");
      const { asistentPogovor, ustaviPogovor, BESEDILO_USTAVLJENO } = await import("./asistent-pogovor.server.ts");
      const { saveBrain } = await import("./keys.server.ts");
      const token = await setupOwner("geslo-ustavi-1234", dir);
      process.env.LINA_DATA = dir;
      await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0001" }, token, dir);
      let klicov = 0;
      let prekinjen = false;
      let zacel: () => void = () => undefined;
      const zacetek = new Promise<void>((r) => { zacel = r; });
      globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
        klicov++;
        zacel();
        return new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => { prekinjen = true; rej(new DOMException("aborted", "AbortError")); });
        });
      }) as typeof fetch;
      const delo = asistentPogovor("Kaj je glavno mesto Slovenije?", token, dir);
      await zacetek;
      const t0 = Date.now();
      assert.equal(await ustaviPogovor(token, dir), true, "tekoci klic obstaja");
      const izid = await delo;
      assert.ok(Date.now() - t0 < 3000, "klic je prekinjen takoj, ne ob izteku roka");
      assert.equal(prekinjen, true, "signal je prekinil klic ponudniku");
      assert.equal(klicov, 1, "nobenega nadomestnega klica");
      assert.equal(izid.sporocilo, BESEDILO_USTAVLJENO.sl);
      assert.equal(izid.zgodovina.at(-1)?.besedilo, BESEDILO_USTAVLJENO.sl);
      assert.equal(await ustaviPogovor(token, dir), false, "ni vec nicesar za ustaviti");
    } finally {
      globalThis.fetch = praviFetch;
      process.env.HOME = staroDom;
      if (staroOkolje === undefined) delete process.env.LINA_DATA;
      else process.env.LINA_DATA = staroOkolje;
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});
