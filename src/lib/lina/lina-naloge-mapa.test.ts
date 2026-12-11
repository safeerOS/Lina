import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { mejeOrodijOrkestratorja } from "./claude-naloge.server.ts";
import { pripraviHitriZagon } from "./hiter-zagon-orkestratorja.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";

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

test("orodja: brez seznama pišejo in berejo samo v ~/Lina-naloge; nepodpisan in prepovedan seznam ostaneta zaprta", async (t) => {
  const dom = await realpath(await mkdtemp(path.join(tmpdir(), "lina-dom-")));
  const dir = await mkdtemp(path.join(tmpdir(), "lina-podatki-"));
  const prej = process.env.HOME;
  process.env.HOME = dom;
  t.after(async () => {
    process.env.HOME = prej;
    await rm(dom, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  });
  await mkdir(path.join(dom, "Lina-naloge"));
  const orodje = (ime: string) => orodjaLine(dir).find((o) => o.definicija.ime === ime)!;
  const k = { nalogaId: "o-0000000000000000" } as never;
  const pot = path.join(dom, "Lina-naloge", "preizkus.txt");
  const zapis = await orodje("zapisi_datoteko").izvedi({ pot, vsebina: "a\nb\nc\n" }, k);
  assert.ok(!("napaka" in zapis) || !zapis.napaka, JSON.stringify(zapis));
  assert.match(JSON.stringify(await orodje("preberi_datoteko").izvedi({ pot }, k)), /a\\nb/);
  await writeFile(path.join(dom, "zunaj.txt"), "skrito");
  assert.match(JSON.stringify(await orodje("preberi_datoteko").izvedi({ pot: path.join(dom, "zunaj.txt") }, k)), /ni v dovoljeni mapi/);
  await writeFile(path.join(dir, "claude-naloge.json"), JSON.stringify({ naloge: [], mape: [dom] }));
  assert.deepEqual((await mejeOrodijOrkestratorja(dir, { dom })).dovoljene, []);
  await writeFile(path.join(dir, "claude-naloge.json"), JSON.stringify({ naloge: [], mape: [], prepovedane: [path.join(dom, "Lina-naloge")] }));
  assert.deepEqual((await mejeOrodijOrkestratorja(dir, { dom })).dovoljene, []);
});
