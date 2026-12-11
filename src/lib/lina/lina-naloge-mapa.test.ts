import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { mejeOrodijOrkestratorja } from "./claude-naloge.server.ts";
import { pripraviHitriZagon } from "./hiter-zagon-orkestratorja.server.ts";

test("brez dovoljenih map Lina dela sama v sveži mapi pod ~/Lina-naloge; povezava ne velja", async () => {
  const dom = await realpath(await mkdtemp(path.join(tmpdir(), "lina-dom-")));
  const dir = await mkdtemp(path.join(tmpdir(), "lina-podatki-"));
  try {
    assert.deepEqual((await mejeOrodijOrkestratorja(dir, { dom })).dovoljene, []);
    const z = await pripraviHitriZagon(dir, "V mapi Lina-naloge ustvari datoteko preizkus.txt", dom);
    assert.ok(z.samodejnoUstvarjena && z.delovnaMapa!.startsWith(path.join(dom, "Lina-naloge") + path.sep));
    assert.ok((await stat(z.delovnaMapa!)).isDirectory());
    assert.deepEqual((await mejeOrodijOrkestratorja(dir, { dom })).dovoljene, [path.join(dom, "Lina-naloge")]);
    await rm(path.join(dom, "Lina-naloge"), { recursive: true });
    await mkdir(path.join(dom, "drugam"));
    await symlink(path.join(dom, "drugam"), path.join(dom, "Lina-naloge"));
    assert.deepEqual((await mejeOrodijOrkestratorja(dir, { dom })).dovoljene, []);
  } finally {
    await rm(dom, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});
