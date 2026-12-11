import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isci, zapisiObrat, zapriSpominBazo } from "./spomin-baza.server.ts";

test("iskanje po spominu: novejsi popravek ne izpade za starejsim z malo boljsim ujemanjem", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-novost-"));
  const m = { dir, vklopljen: true };
  try {
    for (const [i, besedilo] of ["zabava gostje 20", "zabava gostje 25 ljudi pride", "zabava gostje: popravek, zdaj nas bo vseh skupaj 32"].entries()) {
      assert.equal((await zapisiObrat({ seja: "s", vloga: "user", besedilo, cas: 1_700_000_000_000 + i * 60_000 }, m)).zapisano, true);
    }
    const r = await isci("zabava gostje", 2, m);
    assert.equal(r.length, 2);
    assert.ok(r.some((z) => z.besedilo.includes("32")), r.map((z) => z.besedilo).join(" | "));
  } finally {
    zapriSpominBazo(dir);
    await rm(dir, { recursive: true, force: true });
  }
});
