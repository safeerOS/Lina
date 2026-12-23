/** D2 (ostanek): popravki projekta temeljijo na SVEZEM stanju; sporocilo lastnika, ki pride med dolgim delom, se ne izgubi. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { odgovorVProjekt, odpriProjekt, pripniNalogo, preberiProjekt, spremeniProjekt, zapisiProjekt } from "./projekt.server.ts";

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

  it("branje med zapisi nikoli ne pove, da projekta ni; starejsa kopija na disku ostane zavrnjena", async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir, potrdiTakoj: true });
      const pot = path.join(dir, "projekti", `${p.id}.json`), stara = path.join(dir, "stara.json");
      await copyFile(pot, stara);
      let konec = false, branj = 0, praznih = 0;
      const beri = async () => { while (!konec) { branj++; if (!(await preberiProjekt(dir, p.id))) praznih++; } };
      const bralci = Promise.all([beri(), beri(), beri(), beri()]);
      for (let i = 0; i < 60; i++) await spremeniProjekt(dir, p.id, (sv) => ({ ...sv, sporocilaLastnika: [`krog ${i}`] }));
      konec = true;
      await bralci;
      assert.ok(branj > 60, `branj: ${branj}`);
      assert.equal(praznih, 0, `praznih ${praznih} od ${branj}`);
      await copyFile(stara, pot);
      assert.equal(await preberiProjekt(dir, p.id), null);
    });
  });

  it("bralec, ki je prebral starejšo različico, znane ne zniža", { skip: process.platform === "win32" }, async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir, potrdiTakoj: true });
      const pot = path.join(dir, "projekti", `${p.id}.json`), staro = await readFile(pot, "utf8"), { verzija } = JSON.parse(staro) as { verzija: number };
      // cev na mestu datoteke zadrzi branje, dokler ni zapisana novejsa razlicica
      await rm(pot);
      execFileSync("mkfifo", [pot]);
      const branje = preberiProjekt(dir, p.id);
      const cev = await open(pot, "w");
      assert.ok((await zapisiProjekt(dir, p)).verzija > verzija);
      await cev.writeFile(staro);
      await cev.close();
      assert.equal((await branje)?.verzija, verzija);
      await writeFile(pot, staro);
      assert.equal(await preberiProjekt(dir, p.id), null);
    });
  });
});
