/**
 * Suricode L8 (7. 12. 2026): AES-GCM sprejme samo 16-bajtno oznako (auth tag). Brez authTagLength Node sprejme tudi
 * skrajsano oznako (4-15 bajtov), ki jo je lazje ponarediti. Skozi JAVNI vstop (sifrirajSkrivnost/odsifrirajSkrivnost);
 * oznaka je v zapisu loceno polje, zato jo napadalec z dostopom do datoteke lahko skrajsa.
 */
import assert from "node:assert/strict";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { odsifrirajSkrivnost, sifrirajSkrivnost } from "./keys.server.ts";

test("keys.server: skrajsana oznaka GCM je zavrnjena, polna oznaka se odsifrira", async () => {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "lina-l8-")));
  const sifra = await sifrirajSkrivnost("skrivnost-l8", dir, "namen");
  assert.equal(Buffer.from(sifra.tag, "base64").length, 16);
  assert.equal(await odsifrirajSkrivnost(sifra, dir, "namen"), "skrivnost-l8");
  for (const dolzina of [4, 8, 12, 15]) {
    const okrnjena = { ...sifra, tag: Buffer.from(sifra.tag, "base64").subarray(0, dolzina).toString("base64") };
    assert.equal(await odsifrirajSkrivnost(okrnjena, dir, "namen"), null, `oznaka dolzine ${dolzina} mora biti zavrnjena`);
  }
});
