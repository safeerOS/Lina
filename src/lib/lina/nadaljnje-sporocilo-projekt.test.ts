// A7: med tekom projekta gre nadaljnje delovno sporočilo v tekoči projekt (ne v drugo nalogo); »nova naloga:« je izrecen izhod.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("A7: popravek med tekom se pripne tekocemu projektu, nova naloga ne nastane; »nova naloga:« jo izrecno ustvari", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lina-a7-"));
  const praviFetch = globalThis.fetch;
  const staroOkolje = process.env.LINA_DATA;
  const staroDom = process.env.HOME;
  process.env.HOME = dir;
  try {
    const { setupOwner } = await import("./auth.server.ts");
    const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
    const { orkestrator } = await import("./orkestrator.server.ts");
    const pr = await import("./projekt.server.ts");
    const token = await setupOwner("geslo-a7-12345678", dir);
    process.env.LINA_DATA = dir;
    const { saveBrain } = await import("./keys.server.ts");
    await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0007" }, token, dir);
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = new URL(String(url instanceof Request ? url.url : url));
      if (u.hostname !== "generativelanguage.googleapis.com") throw new Error(`nepricakovan naslov ${u.hostname}`);
      return Response.json({ candidates: [{ content: { parts: [{ text: "V redu." }] }, finishReason: "STOP" }] });
    }) as typeof fetch;
    const p = await pr.odpriProjekt(dir, "Popravi napako v skripti ~/projekti/orodje/zazeni.py", { delovnaMapa: dir, potrdiTakoj: true });
    await pr.zapisiProjekt(dir, { ...(await pr.preberiProjekt(dir, p.id))!, faza: "izvajam", nalogaOrkestratorja: "o-0123456789abcdef" });
    const odg = await asistentPogovor("Popravi se napako v skripti ~/projekti/orodje/zazeni.py: dodaj izpis", token, dir);
    assert.match(odg.zgodovina.at(-1)?.besedilo ?? "", /že teče|nova naloga/);
    assert.equal((await orkestrator(dir).seznam()).length, 0, "nobena nova naloga");
    const po = (await pr.preberiProjekt(dir, p.id))!;
    assert.equal(po.sporocilaLastnika.length, 1);
    assert.match(po.sporocilaLastnika[0]!, /dodaj izpis/);
  } finally {
    globalThis.fetch = praviFetch;
    process.env.HOME = staroDom;
    if (staroOkolje === undefined) delete process.env.LINA_DATA;
    else process.env.LINA_DATA = staroOkolje;
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
