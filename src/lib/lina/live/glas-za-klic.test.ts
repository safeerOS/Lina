// 16. 12. 2026: glas za klic s telefona (Lina -> OpenLine stdin). Samo glas: zaprta linija in opozorilo nista »brez glasu«.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { nastaviSintezoZaPreizkus } from "../glas.server.ts";
import { loadLine } from "../service.server.ts";
import { glasZaKlicTelefona } from "./telefon-zagon.server.ts";

test("glasZaKlicTelefona: stikalo izklopljeno = brez glasu; z glasom tudi ob zaprti liniji in nepotrjenem opozorilu", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-glas-klic-"));
  try {
    nastaviSintezoZaPreizkus(async () => Buffer.alloc(0));
    assert.equal(await glasZaKlicTelefona(root, () => false), false);
    assert.equal((await loadLine(root)).open, false, "preizkus predpostavlja zaprto linijo");
    assert.equal(await glasZaKlicTelefona(root, () => true), true);
    nastaviSintezoZaPreizkus(null);
    assert.equal(await glasZaKlicTelefona(root, () => true), false, "brez Vertexa ni glasu");
  } finally {
    nastaviSintezoZaPreizkus(null);
    await rm(root, { recursive: true, force: true });
  }
});
