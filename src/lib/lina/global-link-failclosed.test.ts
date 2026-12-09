/** Pregled Global Link V2 (lastnik 9. 12. 2026: fail-closed): ob pokvarjeni, neberljivi ali dvomljivi nastavitvi ostane Global Link IZKLOPLJEN. Komentarji so brez sumnikov. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { NASTAVITVE_ASISTENTA, globalLinkVklopljen } from "./asistent-telefon.server.ts";

const zMapo = async (vsebina: string | null, fn: (dir: string) => Promise<void>) => {
  const dir = mkdtempSync(path.join(tmpdir(), "lina-gl-"));
  try {
    if (vsebina !== null) writeFileSync(path.join(dir, NASTAVITVE_ASISTENTA), vsebina);
    await fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

describe("Global Link: fail-closed", () => {
  it("brez datoteke (nova namestitev) je vklopljen kot doslej; izrecni false ga izklopi", async () => {
    await zMapo(null, async (d) => assert.equal(await globalLinkVklopljen(d), true));
    await zMapo('{"vklop":true,"globalLink":false}', async (d) => assert.equal(await globalLinkVklopljen(d), false));
    await zMapo('{"vklop":true,"globalLink":true}', async (d) => assert.equal(await globalLinkVklopljen(d), true));
  });

  it("pokvarjena datoteka brez dobre kopije: izklopljen", async () => {
    await zMapo('{"vklop":true,"globalLink": tru', async (d) => assert.equal(await globalLinkVklopljen(d), false));
    await zMapo("[]", async (d) => assert.equal(await globalLinkVklopljen(d), false));
  });

  it("dvomljiva vrednost (niz »false«, 0, null) ne vklopi", async () => {
    for (const v of ['"false"', "0", "null", '"ne"']) await zMapo(`{"vklop":true,"globalLink":${v}}`, async (d) => assert.equal(await globalLinkVklopljen(d), false, v));
  });
});
