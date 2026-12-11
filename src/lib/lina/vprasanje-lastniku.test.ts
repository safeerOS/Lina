// Vprasanje Line lastniku je besedilo, ne nevarno dejanje z vhodom JSON (11. 12. 2026).
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { koncajTekVLini, odpriTekVLini, stanjeVprasanjZaRoot, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";

it("vprasaj_lastnika: predogled je vprasanje, brez oznake nevarno", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-vl-"));
  try {
    odpriTekVLini(dir, "o-1", dir, false);
    zastaviVprasanjeVLini(dir, "o-1", "vprasaj_lastnika", { vprasanje: "Kateri datum naj uporabim?" });
    const [v] = stanjeVprasanjZaRoot(dir).vprasanja;
    assert.equal(v!.predogled, "Kateri datum naj uporabim?");
    assert.equal(v!.nevarno, false);
    assert.deepEqual(v!.razlogi, []);
    koncajTekVLini(dir, "o-1", false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
