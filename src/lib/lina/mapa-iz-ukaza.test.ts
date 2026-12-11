import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { mapaIzUkaza } from "./mapa-iz-ukaza.server.ts";
import { orkestrator } from "./orkestrator.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";

test("mapa iz ukaza: imenovana se kopira v Linino mapo, izvirnik ostane; neimenovana, skrita in brez odobritve ne", async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-ukaz-")));
  const dom = path.join(koren, "h");
  const dir = path.join(koren, "d");
  const prej = process.env.HOME;
  process.env.HOME = dom;
  t.after(async () => {
    process.env.HOME = prej;
    await rm(koren, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const m of [dir, path.join(dom, "lina"), path.join(dom, "drugo"), path.join(dom, ".ssh")]) await mkdir(m, { recursive: true });
  await writeFile(path.join(dom, "lina", "a.txt"), "izvirnik");
  const ork = orkestrator(dir);
  const n = await ork.nova({ cilj: "Iz mape lina naredi delovno kopijo, ker dodaš popravke. Mapa .ssh.", tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
  const brez = await ork.nova({ cilj: "Iz mape lina naredi delovno kopijo", tip: "programiranje", enojnaPotrditev: true });
  assert.equal(await mapaIzUkaza(dir, brez.id, "lina"), null);
  assert.equal(await mapaIzUkaza(dir, n.id, "drugo"), null);
  assert.equal(await mapaIzUkaza(dir, n.id, ".ssh"), null);
  assert.equal(await mapaIzUkaza(dir, n.id, dom), null);
  const orodje = orodjaLine(dir).find((o) => o.definicija.ime === "ustvari_delovno_kopijo")!;
  const izid = (await orodje.izvedi({ izvornaPot: "lina" }, { nalogaId: n.id } as never)) as { ok: boolean; delovnaPot?: string };
  assert.ok(izid.ok, JSON.stringify(izid));
  assert.ok(izid.delovnaPot!.startsWith(path.join(dom, "Lina-naloge") + path.sep), izid.delovnaPot);
  await writeFile(path.join(izid.delovnaPot!, "a.txt"), "popravek");
  assert.equal(await readFile(path.join(dom, "lina", "a.txt"), "utf8"), "izvirnik");
});
