import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const { stalnaVrata } = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as { stalnaVrata: (mapa: string) => Promise<number> };

test("lupina: vrata ostanejo ista med zagoni; zasedena zamenja in si zapomni nova", async () => {
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-vrata-"));
  try {
    const prva = await stalnaVrata(mapa);
    assert.equal(await stalnaVrata(mapa), prva);
    const zaseda = net.createServer();
    await new Promise<void>((r) => zaseda.listen(prva, "127.0.0.1", () => r()));
    const druga = await stalnaVrata(mapa);
    await new Promise((r) => zaseda.close(r));
    assert.notEqual(druga, prva);
    assert.equal(await stalnaVrata(mapa), druga);
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
});
