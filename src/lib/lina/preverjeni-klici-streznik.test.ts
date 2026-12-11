import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { preverjeniKlici } from "./preverjeni-klici.server.ts";

test("pregledani klici ostanejo na strežniku; brez lastnika nič", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-klici-"));
  try {
    const zeton = await setupOwner("geslo-klici-12345", dir);
    assert.equal(await preverjeniKlici(zeton, undefined, dir), null);
    await preverjeniKlici(zeton, { sidi: ["CA1", 5, "x".repeat(200)], ogled: "2026-12-11T06:00:00.000Z" }, dir);
    assert.deepEqual(await preverjeniKlici(zeton, undefined, dir), { sidi: ["CA1"], ogled: "2026-12-11T06:00:00.000Z" });
    await assert.rejects(preverjeniKlici(null, undefined, dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
