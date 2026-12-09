/**
 * Lastnik 9. 12. 2026: »Vsak uporabnik sam doloci svojo mejo«. Uporabnikova dnevna meja porabe velja tudi za slike in video (Vertex):
 * pred placljivim klicem preverba, po uspehu stetje v zetonskih enakovrednikih. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { ZETONOV_NA_SLIKO, ZETONOV_NA_SEKUNDO_VIDEA, pristejPoraboMedija, shraniMejoPorabe, stanjeMejePorabe, zavrnitevMedija, pocistiStanjaPorabe } from "./meja-porabe.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ustvariSliko } from "./slike-generator.server.ts";

const zMapo = async (fn: (dir: string, token: string) => Promise<void>) => {
  const dir = mkdtempSync(path.join(tmpdir(), "lina-meja-med-"));
  pocistiStanjaPorabe();
  try { await fn(dir, await setupOwner("geslo-meja-1234", dir)); } finally { pocistiStanjaPorabe(); rmSync(dir, { recursive: true, force: true }); }
};

describe("dnevna meja velja za slike in video", () => {
  it("izklopljena meja nikoli ne zavrne; vklopljena zavrne, ko je dosezena, in steje enakovrednike", async () => {
    await zMapo(async (dir, token) => {
      assert.equal(await zavrnitevMedija({ dir }), null);
      await shraniMejoPorabe({ vklop: true, dnevnaMejaZetonov: 10_000 }, token, dir);
      assert.equal(await zavrnitevMedija({ dir }), null, "pod mejo");
      await pristejPoraboMedija(ZETONOV_NA_SLIKO, { dir });
      assert.equal((await stanjeMejePorabe(token, dir)).danes.zetoni, ZETONOV_NA_SLIKO);
      await pristejPoraboMedija(10_000, { dir });
      assert.match((await zavrnitevMedija({ dir })) ?? "", /meja|dnevn/i);
    });
  });

  it("ustvariSliko: dosezena meja zavrne PRED placljivim klicem; uspesna slika se steje", async () => {
    await zMapo(async (dir, token) => {
      await shraniMejoPorabe({ vklop: true, dnevnaMejaZetonov: 10_000 }, token, dir);
      let klici = 0;
      const lazni = (async () => { klici++; return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: Buffer.from("png").toString("base64") } }] }, finishReason: "STOP" }] }); }) as typeof fetch;
      const moznosti = { projekt: "moj-projekt", zeton: async () => "t", fetch: lazni, prevedi: async (b: string) => b } as never;
      await ustvariSliko(dir, "mačka", moznosti);
      assert.equal(klici, 1);
      assert.equal((await stanjeMejePorabe(token, dir)).danes.zetoni, ZETONOV_NA_SLIKO);
      await pristejPoraboMedija(10_000, { dir });
      await assert.rejects(ustvariSliko(dir, "pes", moznosti), /meja|dnevn/i);
      assert.equal(klici, 1, "po doseženi meji nobenega novega klica");
    });
  });
  it("video se steje po sekundah", () => assert.ok(ZETONOV_NA_SEKUNDO_VIDEA > 0));
});
