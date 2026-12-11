import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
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

test("mapa iz ukaza: nadmape, globlje istoimenske, navedek in simbolna Lina-naloge ne dobijo dovoljenja", async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-ukaz2-")));
  const dom = path.join(koren, "h");
  const dir = path.join(koren, "d");
  const prej = process.env.HOME;
  process.env.HOME = dom;
  t.after(async () => {
    process.env.HOME = prej;
    await rm(koren, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const m of [dir, path.join(dom, "Documents/delo/app"), path.join(dom, "Doc"), path.join(dom, "navedena")]) await mkdir(m, { recursive: true });
  const ork = orkestrator(dir);
  const nova = (cilj: string) => ork.nova({ cilj, tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
  const n = await nova("Kopiraj mapo ~/Documents/delo/app in preberi sporočilo »mapa navedena«.");
  for (const z of ["Documents", "Documents/delo", "Doc", "navedena"]) assert.equal(await mapaIzUkaza(dir, n.id, z), null, z);
  assert.ok(await mapaIzUkaza(dir, n.id, "Documents/delo/app"));
  assert.equal(await mapaIzUkaza(dir, (await nova("Iz mape app naredi kopijo")).id, "Documents/delo/app"), null);
  await rm(path.join(dom, "Lina-naloge"), { recursive: true, force: true });
  await symlink(path.join(dom, "Doc"), path.join(dom, "Lina-naloge"));
  assert.equal(await mapaIzUkaza(dir, n.id, "Documents/delo/app"), null);
});

test("mapa iz ukaza: nepotrjen seznam map zapre tudi imenovano mapo", async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-ukaz3-")));
  const dom = path.join(koren, "h");
  const dir = path.join(koren, "d");
  const prej = process.env.HOME;
  process.env.HOME = dom;
  t.after(async () => {
    process.env.HOME = prej;
    await rm(koren, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const m of [dir, path.join(dom, "lina")]) await mkdir(m, { recursive: true });
  await writeFile(path.join(dir, "claude-naloge.json"), JSON.stringify({ naloge: [], mape: [dom], prepovedane: [path.join(dom, "lina")] }));
  const n = await orkestrator(dir).nova({ cilj: "Iz mape lina naredi delovno kopijo", tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
  const orodje = orodjaLine(dir).find((o) => o.definicija.ime === "ustvari_delovno_kopijo")!;
  const izid = (await orodje.izvedi({ izvornaPot: "lina" }, { nalogaId: n.id } as never)) as { ok: boolean };
  assert.equal(izid.ok, false, JSON.stringify(izid));
});

test("mapa iz ukaza: prepovedana podmapa zapre nadmapo; podmapa repozitorija ostane navadna kopija", async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-ukaz4-")));
  const dom = path.join(koren, "h");
  const dir = path.join(koren, "d");
  const prej = process.env.HOME;
  process.env.HOME = dom;
  t.after(async () => {
    process.env.HOME = prej;
    await rm(koren, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const m of [dir, path.join(dom, "skrivna/noter"), path.join(dom, "repo/sub")]) await mkdir(m, { recursive: true });
  const orodje = orodjaLine(dir).find((o) => o.definicija.ime === "ustvari_delovno_kopijo")!;
  const kopiraj = async (izvornaPot: string, cilj: string) => {
    const n = await orkestrator(dir).nova({ cilj, tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
    return (await orodje.izvedi({ izvornaPot }, { nalogaId: n.id } as never)) as { ok: boolean; delovnaPot?: string };
  };
  const g = (...a: string[]) => execFileSync("git", ["-C", path.join(dom, "repo"), "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });
  await writeFile(path.join(dom, "repo/zunaj.txt"), "z");
  await writeFile(path.join(dom, "repo/sub/a.txt"), "a");
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "x");
  const veje = g("branch", "--list");
  const pod = await kopiraj("repo/sub", "Naredi kopijo ~/repo/sub");
  assert.ok(pod.ok, JSON.stringify(pod));
  assert.equal(g("branch", "--list"), veje);
  await assert.rejects(readFile(path.join(pod.delovnaPot!, "zunaj.txt")));
  // prazen seznam map, prepovedana podmapa
  await writeFile(path.join(dir, "claude-naloge.json"), JSON.stringify({ naloge: [], mape: [], prepovedane: [path.join(dom, "skrivna/noter")] }));
  assert.equal((await kopiraj("skrivna", "Iz mape skrivna naredi kopijo")).ok, false);
});

test("mapa iz ukaza: podobno ime in zanikan ukaz ne dobita dovoljenja", async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-ukaz5-")));
  const dom = path.join(koren, "h");
  const dir = path.join(koren, "d");
  const prej = process.env.HOME;
  process.env.HOME = dom;
  t.after(async () => {
    process.env.HOME = prej;
    await rm(koren, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const m of [dir, path.join(dom, "Delo"), path.join(dom, "Dokumenti")]) await mkdir(m, { recursive: true });
  const nova = (cilj: string) => orkestrator(dir).nova({ cilj, tip: "programiranje", enojnaPotrditev: true, odobrenNacrt: true });
  const n = await nova("Kopiraj ~/Delo+arhiv in mapo Dokumenti.stari");
  assert.equal(await mapaIzUkaza(dir, n.id, "Delo"), null);
  assert.equal(await mapaIzUkaza(dir, n.id, "Dokumenti"), null);
  assert.equal(await mapaIzUkaza(dir, (await nova("Ne kopiraj mape Dokumenti")).id, "Dokumenti"), null);
});
