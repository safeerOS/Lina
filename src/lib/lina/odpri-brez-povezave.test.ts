/**
 * NALOGA-97: odpriBrezPovezave brez O_NOFOLLOW (kot na Windows) ne sledi simbolni povezavi; z O_NOFOLLOW (Linux) enako kot prej.
 * Pot brez O_NOFOLLOW je vbrizgana (imaNofollow=false), zato tece tudi na Linuxu; na pravem Windows je to privzeta pot.
 */
import assert from "node:assert/strict";
import { constants, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n97-povezave-"));
const R = constants.O_RDONLY;

describe("NALOGA-97: odpiranje brez sledenja povezavi", () => {
  // na pravem Windows O_NOFOLLOW ne obstaja: tam tece samo pot brez njega (privzeta), vsiljen »true« pa mora delovati enako varno
  for (const imaNofollow of [false, true]) {
    const ime = imaNofollow ? (constants.O_NOFOLLOW === undefined ? "vsiljen O_NOFOLLOW, ki ga ni (Windows): enako varno" : "z O_NOFOLLOW (Linux)") : "brez O_NOFOLLOW (kot Windows)";
    it(`${ime}: navadna datoteka se odpre, simbolna povezava na skrivnost NE (ELOOP)`, async () => {
      const m = mkdtempSync(path.join(KOREN, "a-"));
      const skrivnost = path.join(m, "skrivnost.txt");
      writeFileSync(skrivnost, "ZASEBNI-KLJUC");
      const navadna = path.join(m, "porocilo.md");
      writeFileSync(navadna, "porocilo");
      const h = await odpriBrezPovezave(navadna, R, undefined, imaNofollow);
      try { assert.equal((await h.readFile()).toString(), "porocilo"); } finally { await h.close(); }
      const povezava = path.join(m, "povezava.md");
      symlinkSync(skrivnost, povezava);
      await assert.rejects(odpriBrezPovezave(povezava, R, undefined, imaNofollow), (e: NodeJS.ErrnoException) => e.code === "ELOOP");
    });

    it(`${ime}: nova datoteka z O_CREAT|O_EXCL se ustvari; obstojeca povezava pri O_CREAT ne ustvari tarce`, async () => {
      const m = mkdtempSync(path.join(KOREN, "b-"));
      const nova = path.join(m, "nova.txt");
      const h = await odpriBrezPovezave(nova, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600, imaNofollow);
      await h.writeFile("x");
      await h.close();
      assert.equal(await readFile(nova, "utf8"), "x");
      const tarca = path.join(m, "tarca.txt");
      const povezava = path.join(m, "povezava.txt");
      symlinkSync(tarca, povezava);
      await assert.rejects(odpriBrezPovezave(povezava, constants.O_WRONLY | constants.O_CREAT, 0o600, imaNofollow));
      await assert.rejects(readFile(tarca), "tarca povezave ni nastala");
    });
  }

  it("manjkajoca datoteka brez O_CREAT: ENOENT (kot open)", async () => {
    await assert.rejects(odpriBrezPovezave(path.join(KOREN, "ni.txt"), R, undefined, false), (e: NodeJS.ErrnoException) => e.code === "ENOENT");
  });
});
