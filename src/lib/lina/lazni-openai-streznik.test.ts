/** Razdelek M: lazni OpenAI streznik je deterministicen, posluša samo 127.0.0.1 in vrne klice orodij po OpenAI shemi. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
// @ts-expect-error skripta je .mjs brez tipov
import { zazeniLazniStreznik } from "../../../scripts/lazni-openai-streznik.mjs";

const post = (vrata: number, telo: unknown) => fetch(`http://127.0.0.1:${vrata}/v1/chat/completions`, { method: "POST", body: JSON.stringify(telo) }).then((r) => r.json() as Promise<any>);

describe("lazni OpenAI streznik", () => {
  it("skriptirani odgovori po vrsti: klic orodja, nato besedilo; dnevnik zahtev; /v1/models; 404", async () => {
    const s = await zazeniLazniStreznik({ scenarij: [{ klici: [{ ime: "beri_datoteko", argumenti: { pot: "a.txt" } }] }, { besedilo: "Koncano." }] });
    try {
      const a = await post(s.vrata, { model: "x", messages: [{ role: "user", content: "daj" }] });
      assert.equal(a.choices[0].finish_reason, "tool_calls");
      assert.equal(a.choices[0].message.tool_calls[0].function.name, "beri_datoteko");
      assert.deepEqual(JSON.parse(a.choices[0].message.tool_calls[0].function.arguments), { pot: "a.txt" });
      const b = await post(s.vrata, { model: "x", messages: [] });
      assert.equal(b.choices[0].message.content, "Koncano.");
      const c = await post(s.vrata, { model: "x", messages: [] });
      assert.equal(c.choices[0].message.content, "Koncano.", "po porabi ostane zadnji odgovor");
      assert.equal(s.zahtevki.length, 3);
      assert.equal(((await (await fetch(`http://127.0.0.1:${s.vrata}/v1/models`)).json()) as any).data[0].id, "lazni-model");
      assert.equal((await fetch(`http://127.0.0.1:${s.vrata}/nic`)).status, 404);
      const slab = await fetch(`http://127.0.0.1:${s.vrata}/v1/chat/completions`, { method: "POST", body: "{ni json" });
      assert.equal(slab.status, 400);
    } finally { await s.ustavi(); }
  });

  it("M3: Linin klic modela z orodji (callProviderZOrodji, ponudnik custom) pravilno izvede klic orodja proti laznemu strezniku", async () => {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const { setupOwner } = await import("./auth.server.ts");
    const { shraniLastniStreznik } = await import("./keys.server.ts");
    const { potrdiMojoNapravo } = await import("./moje-naprave.server.ts");
    const { callProviderZOrodji } = await import("./providers.ts");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-lazni-"));
    const staro = process.env.LINA_DATA;
    process.env.LINA_DATA = dir;
    const s = await zazeniLazniStreznik({ scenarij: [{ klici: [{ ime: "beri_datoteko", argumenti: { pot: "a.txt" } }] }, { besedilo: "Narejeno." }] });
    try {
      const token = await setupOwner("geslo-test-1234", dir);
      const naslov = `http://127.0.0.1:${s.vrata}/v1`;
      await shraniLastniStreznik({ naslov, model: "lazni-model" }, token, dir);
      await potrdiMojoNapravo(naslov, token, dir);
      const orodja = [{ ime: "beri_datoteko", opis: "Prebere datoteko", parametri: { type: "object", properties: { pot: { type: "string" } }, required: ["pot"] } }];
      const r1 = await callProviderZOrodji({ provider: "custom", model: "lazni-model", key: "", naslov } as never, [{ vloga: "uporabnik", besedilo: "Preberi a.txt" }], orodja as never);
      assert.equal(r1.ok, true, JSON.stringify(r1));
      assert.equal(r1.ok && r1.klici[0]?.ime, "beri_datoteko");
      assert.deepEqual(r1.ok && r1.klici[0]?.argumenti, { pot: "a.txt" });
      assert.ok(Array.isArray(s.zahtevki[0].tools) && s.zahtevki[0].tools[0].function.name === "beri_datoteko", "orodja so poslana po OpenAI shemi");
    } finally {
      await s.ustavi();
      if (staro === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = staro;
    }
  });
});
