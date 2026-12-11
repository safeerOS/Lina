import assert from "node:assert/strict";
import { test } from "node:test";
import { prikljucekLokalni } from "./telefon-lokalni.ts";

const spi = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function klic(trajanjeObrata: number) {
  const povedano: string[] = [];
  const p = prikljucekLokalni({
    prepisi: async () => "kdaj ste odprti",
    govori: async (b) => { povedano.push(b); return Buffer.alloc(320); },
    pozdrav: async () => "Pozdravljeni, tu digitalna pomočnica z umetno inteligenco.",
    zacetek: async () => undefined,
    obrat: async () => { await spi(trajanjeObrata); return { odgovor: "Od osmih.", koncano: false }; },
    konec: async () => undefined,
    sprejem: async () => null,
    sprosti: () => undefined,
  });
  p.zacni({ remoteNumber: "+38640111222" } as never, { posljiZvok: () => undefined, zapri: () => undefined } as never);
  await spi(100);
  const glas = Buffer.alloc(32_000);
  for (let i = 0; i < glas.length; i += 2) glas.writeInt16LE(i % 4 ? 8000 : -8000, i);
  p.zvok(glas);
  p.zvok(Buffer.alloc(32_000));
  await spi(trajanjeObrata + 300);
  p.ustavi("konec" as never);
  return povedano.slice(1);
}

test("ob dolgem razmišljanju klicatelj sliši vmesni stavek, ob hitrem ne", async () => {
  assert.deepEqual(await klic(3_200), ["Trenutek, prosim.", "Od osmih."]);
  assert.deepEqual(await klic(50), ["Od osmih."]);
});
