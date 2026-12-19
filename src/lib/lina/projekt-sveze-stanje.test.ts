/** D2 (ostanek): popravki projekta temeljijo na SVEZEM stanju; sporocilo lastnika, ki pride med dolgim delom, se ne izgubi. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { odgovorVProjekt, odpriProjekt, pripniNalogo, preberiProjekt, spremeniProjekt } from "./projekt.server.ts";

const zMapo = async (fn: (dir: string) => Promise<void>) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-sveze-"));
  try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
};

describe("D2: zapisi na svezem stanju", () => {
  it("sporocilo lastnika med ustvarjanjem naloge (pripniNalogo) ostane v projektu", async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir, potrdiTakoj: true });
      await pripniNalogo(dir, p.id, async (_cilj, projektId) => {
        // lastnik pise, medtem ko se naloga se ustvarja (pocasen klic)
        await odgovorVProjekt(dir, projektId, "dodatno sporocilo med ustvarjanjem");
        return { id: "o-0123456789abcdef", projekt: projektId } as never;
      });
      const po = await preberiProjekt(dir, p.id);
      assert.deepEqual(po!.sporocilaLastnika, ["dodatno sporocilo med ustvarjanjem"]);
      assert.equal(po!.nalogaOrkestratorja, "o-0123456789abcdef");
      assert.equal(po!.faza, "izvajam");
    });
  });

  it("spremeniProjekt: vzporedni popravki si ne povozijo polj; neobstojec projekt vrne null", async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir, potrdiTakoj: true });
      await Promise.all([
        spremeniProjekt(dir, p.id, (sv) => ({ ...sv, samodejno: (sv.samodejno ?? 0) + 1 })),
        spremeniProjekt(dir, p.id, (sv) => ({ ...sv, sporocilaLastnika: [...sv.sporocilaLastnika, "a"] })),
        spremeniProjekt(dir, p.id, (sv) => ({ ...sv, samodejno: (sv.samodejno ?? 0) + 1 })),
      ]);
      const po = await preberiProjekt(dir, p.id);
      assert.equal(po!.samodejno, 2);
      assert.deepEqual(po!.sporocilaLastnika, ["a"]);
      assert.equal(await spremeniProjekt(dir, "p-0123456789abcdef", (sv) => sv), null);
    });
  });
});
