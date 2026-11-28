import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  odpriGithubRepozitorij,
  odpriZipDatoteko,
  preglejRazlike,
  shraniNovZip,
} from "./zunanja-koda.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

describe("zunanja-koda.server: streznik in potek", () => {
  it("odpriZipDatoteko -> preglejRazlike -> shraniNovZip z nespremenjenim izvirnikom", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lina-zk-test-"));
    try {
      // 1. Pripravimo izvirni zip
      const izvDatoteke = [
        { pot: "src/main.ts", vsebina: "const x = 1;\n" },
        { pot: "config.json", vsebina: "{\"debug\": false}\n" },
      ];
      const zipBuf = ustvariZip(izvDatoteke);
      const zipPot = path.join(tmpDir, "projekt.zip");
      await writeFile(zipPot, zipBuf);
      const shaIzvirnikaPrej = createHash("sha256").update(await readFile(zipPot)).digest("hex");

      // 2. Odpremo zip
      const info = await odpriZipDatoteko(zipPot, tmpDir);
      assert.equal(info.vir, "zip");
      assert.equal(info.steviloDatotek, 2);

      // 3. Pred spremembo ni razlik
      const razlike0 = await preglejRazlike(info.id, tmpDir);
      assert.equal(razlike0.spremenjene.length, 0);

      // 4. V delo/ spremenimo src/main.ts in dodamo test.ts
      await writeFile(path.join(info.delovnaMapa, "src/main.ts"), "const x = 2;\n// popravek\n");
      await writeFile(path.join(info.delovnaMapa, "src/test.ts"), "console.log(\"test\");\n");

      // 5. Pregledamo razlike
      const razlike1 = await preglejRazlike(info.id, tmpDir);
      assert.equal(razlike1.spremenjene.length, 1);
      assert.equal(razlike1.spremenjene[0], "src/main.ts");
      assert.equal(razlike1.dodane.length, 1);
      assert.equal(razlike1.dodane[0], "src/test.ts");
      assert.ok(razlike1.diffBesedilo.includes("+// popravek"));

      // 6. Napačna zgoščenka razlik -> zavrnitev
      await assert.rejects(
        () => shraniNovZip(info.id, "napacnazgoscenka123456789012345678901234567890123456789012345678901234", { dir: tmpDir }),
        /Zgostitev razlik se ne ujema/,
      );

      // 7. Pravilna potrjena zgoščenka -> uspeh
      const shranjeno = await shraniNovZip(info.id, razlike1.sha256, { dir: tmpDir });
      assert.ok(shranjeno.ciljnaPot.endsWith(".zip"));
      assert.notEqual(path.resolve(shranjeno.ciljnaPot), path.resolve(zipPot));

      // 8. Preverimo, da je izvirni zip POPOLNOMA NESPREMENJEN
      const shaIzvirnikaPotem = createHash("sha256").update(await readFile(zipPot)).digest("hex");
      assert.equal(shaIzvirnikaPrej, shaIzvirnikaPotem);

      // 9. Zastavica wx prepreči prepis obstoječe datoteke
      await assert.rejects(
        () => shraniNovZip(info.id, razlike1.sha256, { ciljnaPot: shranjeno.ciljnaPot, dir: tmpDir }),
      );
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it("odpriGithubRepozitorij: prenos, odstranitev vrhnje predpone in zavrnitev tuje preusmeritve", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lina-gh-test-"));
    try {
      // Pripravimo lažni GitHub zipball (GitHub zapakira z vrhnjo mapo npr. lina-test-abc1234/)
      const ghDatoteke = [
        { pot: "lina-test-abc1234/package.json", vsebina: "{\"name\": \"gh-projekt\"}\n" },
        { pot: "lina-test-abc1234/src/app.ts", vsebina: "export const app = 1;\n" },
      ];
      const zipBuf = ustvariZip(ghDatoteke);

      const lazniFetch = async () => {
        return {
          ok: true,
          status: 200,
          statusText: "OK",
          url: "https://codeload.github.com/safeer-si/lina-test/legacy.zip/main",
          arrayBuffer: async () => zipBuf.buffer.slice(zipBuf.byteOffset, zipBuf.byteOffset + zipBuf.byteLength),
        } as unknown as Response;
      };

      const info = await odpriGithubRepozitorij("https://github.com/safeer-si/lina-test", {
        dir: tmpDir,
        fetchOdv: lazniFetch as unknown as typeof fetch,
      });

      assert.equal(info.vir, "github");
      assert.equal(info.repozitorij, "safeer-si/lina-test");
      assert.equal(info.steviloDatotek, 2);

      // Preverimo, da je bila vrhnja mapa olupljena (package.json je neposredno v delo/)
      const pkg = await readFile(path.join(info.delovnaMapa, "package.json"), "utf8");
      assert.ok(pkg.includes("gh-projekt"));

      // Preizkus zavrnitve nevarne preusmeritve na tuj gostitelj
      const zlonamerniFetch = async () => {
        return {
          ok: true,
          status: 200,
          url: "https://zlonamerna-stran.com/tuj.zip",
          arrayBuffer: async () => zipBuf.buffer,
        } as unknown as Response;
      };

      await assert.rejects(
        () => odpriGithubRepozitorij("https://github.com/safeer-si/lina-test", {
          dir: tmpDir,
          fetchOdv: zlonamerniFetch as unknown as typeof fetch,
        }),
        /Nedovoljena preusmeritev na tuj gostitelj/,
      );
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
