/** Pregled racunalnika (odprto: pravila.json karantena, 9. 12. 2026): pokvarjena pravila ne podrejo Line in se ne prepisejo. Komentarji so brez sumnikov. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { loadPravila } from "./pravila.server.ts";

it("pokvarjen pravila.json: privzeta pravila, datoteka ostane kot pravila.json.pokvarjen", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lina-pravila-"));
  try {
    writeFileSync(path.join(dir, "pravila.json"), '{"navodila": "pol zapisa');
    const p = await loadPravila(dir);
    assert.equal(typeof p, "object");
    assert.equal(readFileSync(path.join(dir, "pravila.json.pokvarjen"), "utf8"), '{"navodila": "pol zapisa');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("pokvarjen pravila.json: snemanje po karanteni ostane izklopljeno, tudi ob naslednjem branju", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lina-pravila-"));
  try {
    writeFileSync(path.join(dir, "pravila.json"), '{"snemanjeVklop": false, "navo');
    assert.equal((await loadPravila(dir)).snemanjeVklop, false);
    assert.equal((await loadPravila(dir)).snemanjeVklop, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
