import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { dostaviZakljuceneIzide, zabeleziCakajoci } from "./izidi-cakajoci.server.ts";

test("A8: izid zakljucene naloge se dostavi enkrat, tudi po ponovnem zagonu; tekoca ostane", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-a8-"));
  try {
    await zabeleziCakajoci(root, "o-0000000000000001", false);
    await zabeleziCakajoci(root, "o-0000000000000002", true);
    const sporocila: string[] = [];
    const stanja: Record<string, { faza: string; dogodki: [] }> = {
      "o-0000000000000001": { faza: "koncano", dogodki: [] },
      "o-0000000000000002": { faza: "caka-potrditev", dogodki: [] },
    };
    const f = () => dostaviZakljuceneIzide(root, async (id) => stanja[id] ?? null, async (b) => void sporocila.push(b), (st) => `izid ${st.faza}`);
    assert.equal(await f(), 1);
    assert.deepEqual(sporocila, ["izid koncano"]);
    assert.equal(await f(), 0, "druga dostava ne podvoji");
    stanja["o-0000000000000002"]!.faza = "ustavljeno";
    assert.equal(await f(), 1);
    assert.deepEqual(sporocila, ["izid koncano", "izid ustavljeno"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
