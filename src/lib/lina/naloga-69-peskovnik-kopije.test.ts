/**
 * Naloga 69 (N54-1, N54-2): prava pot brez nadomestka izvajalca - ustvari_delovno_kopijo -> uredi_kodo -> zazeni_preizkuse (pravi bwrap)
 * -> vrata »narejeno« (razlogProtiKoncu). Pred popravkom je zazeni_preizkuse v vsaki Linini kopiji vrnil »Peskovnik (bwrap) za to mapo
 * ni na voljo«, ker je ovojPreizkusa sprejel samo <podatki>/delo. Kopija nastane v Linini mapi ob izvoru, nikoli v ~/.gemini/antigravity/scratch.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import type { KontekstOrodja } from "./orkestrator.ts";

const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: { ...process.env, ...AVTOR }, encoding: "utf8" }).trim();
const imaBwrap = (() => {
  try {
    execFileSync("bwrap", ["--ro-bind", "/", "/", "--unshare-net", "--", "/bin/true"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

async function okolje() {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n69k-")));
  const root = path.join(baza, "podatki");
  const delo = path.join(baza, "delo");
  const proj = path.join(delo, "projekt");
  await mkdir(proj, { recursive: true });
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
  g(proj, "init", "-q", "-b", "main");
  await writeFile(path.join(proj, "package.json"), JSON.stringify({ name: "p", version: "1.0.0", scripts: { test: "node --test" } }));
  await writeFile(path.join(proj, "a.mjs"), "export const a = () => 1;\n");
  await writeFile(path.join(proj, "a.test.mjs"), 'import { test } from "node:test"; import assert from "node:assert"; import { a } from "./a.mjs"; test("a", () => assert.equal(a(), 2));\n');
  g(proj, "add", "-A");
  g(proj, "commit", "-q", "-m", "zacetek");
  const orodja = new Map(orodjaLine(root).map((o) => [o.definicija.ime, o]));
  const ctx: KontekstOrodja = { nalogaId: "o-00000000000000ab", signal: new AbortController().signal, potrjeno: true };
  return { baza, root, delo, proj, orodja, ctx };
}

test("N54-2: kopija nastane v Linini mapi ob izvoru, ne v scratch", async () => {
  const e = await okolje();
  const r = await e.orodja.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: e.proj, imeKopije: "projekt-delo-1" }, e.ctx);
  assert.ok("ok" in r && r.ok, JSON.stringify(r));
  const pricakovana = path.join(e.delo, "lina-delovne-kopije", "projekt-delo-1");
  assert.equal((r as { delovnaPot?: string }).delovnaPot, pricakovana);
  assert.ok(existsSync(path.join(pricakovana, "a.mjs")));
  // izvorova nadmapa nima nove mape ob projektu (vse Linino je v eni mapi)
  assert.deepEqual((await readdir(e.delo)).sort(), ["lina-delovne-kopije", "projekt"]);
});

test("N54-2: scratch v domu (ce obstaja in je dovoljen) ni vec mesto kopije", async () => {
  const { ustvariDelovnoKopijo } = await import("./delovna-kopija.server.ts");
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n69s-")));
  const dom = path.join(baza, "dom");
  const scratch = path.join(dom, ".gemini", "antigravity", "scratch");
  const proj = path.join(baza, "delo", "projekt");
  await mkdir(scratch, { recursive: true });
  await mkdir(proj, { recursive: true });
  g(proj, "init", "-q", "-b", "main");
  await writeFile(path.join(proj, "a.txt"), "a\n");
  g(proj, "add", "-A");
  g(proj, "commit", "-q", "-m", "z");
  const r = await ustvariDelovnoKopijo({ izvornaPot: proj, imeKopije: "projekt-delo-2", dom, meje: { dovoljene: [path.join(baza, "delo"), scratch], prepovedane: [] } });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.ok && r.delovnaPot, path.join(baza, "delo", "lina-delovne-kopije", "projekt-delo-2"));
  assert.deepEqual(await readdir(scratch), []);
});

test("N54-2: povezava namesto Linine mape kopij je zavrnjena", async () => {
  const { ustvariDelovnoKopijo } = await import("./delovna-kopija.server.ts");
  const { symlink } = await import("node:fs/promises");
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n69p-")));
  const proj = path.join(baza, "delo", "projekt");
  const drugam = path.join(baza, "drugam");
  await mkdir(proj, { recursive: true });
  await mkdir(drugam, { recursive: true });
  await symlink(drugam, path.join(baza, "delo", "lina-delovne-kopije"));
  await writeFile(path.join(proj, "a.txt"), "a\n");
  const r = await ustvariDelovnoKopijo({ izvornaPot: proj, imeKopije: "projekt-delo-3", nacin: "kopija", meje: { dovoljene: [path.join(baza, "delo")], prepovedane: [] } });
  assert.equal(r.ok, false);
  assert.deepEqual(await readdir(drugam), []);
});

test("N54-1: zazeni_preizkuse v Linini kopiji tece v pravem peskovniku, vrata »narejeno« se odprejo", { skip: !imaBwrap && "bwrap ni na voljo" }, async () => {
  // naloga 79: brez odvisnosti od npm racunalnika (testni PC ga nima) - nadomestni npm na KONCU PATH; ce je pravi npm v sistemski
  // mapi, ga najdiNaPoti najde prej. Nadomestek pozene node --test z absolutno potjo, ker mapa node v peskovniku ni nujno na PATH.
  assert.ok(!process.execPath.includes("'"), process.execPath);
  // ne pod os.tmpdir(): peskovnik ima --tmpfs /tmp
  const bin = await mkdtemp(path.join(os.homedir(), "lina-n79-npm-"));
  const PATH = process.env.PATH;
  try {
    await writeFile(path.join(bin, "npm"), `#!/bin/sh\n[ "$1" = test ] || exit 2\nexec '${process.execPath}' --test\n`, { mode: 0o755 });
    process.env.PATH = `${PATH}${path.delimiter}${bin}`;
    const e = await okolje();
    const r = await e.orodja.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: e.proj, imeKopije: "projekt-delo-1" }, e.ctx);
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    const kopija = (r as unknown as { delovnaPot: string }).delovnaPot;
    const zazeni = () => e.orodja.get("zazeni_preizkuse")!.izvedi({ mapa: kopija }, e.ctx);
    const rdece = await zazeni();
    assert.ok("ok" in rdece && rdece.ok, JSON.stringify(rdece));
    assert.match((rdece as { rezultat: string }).rezultat, /niso uspeli/);
    const u = await e.orodja.get("uredi_kodo")!.izvedi({ pot: path.join(kopija, "a.mjs"), vrsta: "zapisi", novaVsebina: "export const a = () => 2;\n" }, e.ctx);
    assert.ok("ok" in u && u.ok, JSON.stringify(u));
    const zeleno = await zazeni();
    assert.ok("ok" in zeleno && zeleno.ok, JSON.stringify(zeleno));
    assert.match((zeleno as { rezultat: string }).rezultat, /uspesno opravljeni \(koda 0/);
    const { razlogProtiKoncu } = await import("./razvojni-tok.server.ts");
    assert.equal(await razlogProtiKoncu(e.root, e.ctx.nalogaId!), null);
  } finally {
    process.env.PATH = PATH;
    await rm(bin, { recursive: true, force: true });
  }
});

test("naloga 75: program preizkusov izven sistemske poti (nvm, ~/.local, testni PC) se v peskovniku najde z mapo na PATH", { skip: !imaBwrap && "bwrap ni na voljo" }, async (t) => {
  const { najdiNaPoti } = await import("./claude-naloge.server.ts");
  if (najdiNaPoti("yarn")) return t.skip("yarn je na sistemski poti: nadomestek ne bi bil izven nje");
  // ne pod os.tmpdir(): peskovnik ima --tmpfs /tmp (kot node-bin testnega PC v domu)
  const bin = await mkdtemp(path.join(os.homedir(), "lina-n75-pot-"));
  const PATH = process.env.PATH;
  try {
    // yarn potrebuje drug program iz ISTE mape prek PATH (kot npm -> #!/usr/bin/env node): sama polna pot ne zadosca
    await writeFile(path.join(bin, "yarn"), '#!/bin/sh\nexec lina-n75-pomocnik "$@"\n', { mode: 0o755 });
    await writeFile(path.join(bin, "lina-n75-pomocnik"), '#!/bin/sh\necho "N75-POT-OK $*"\n', { mode: 0o755 });
    process.env.PATH = `${PATH}${path.delimiter}${bin}`;
    const e = await okolje();
    const r = await e.orodja.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: e.proj, imeKopije: "projekt-delo-1" }, e.ctx);
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    const x = await e.orodja.get("zazeni_preizkuse")!.izvedi({ mapa: (r as unknown as { delovnaPot: string }).delovnaPot, ukaz: "yarn test" }, e.ctx);
    assert.ok("ok" in x && x.ok, JSON.stringify(x));
    assert.match((x as { rezultat: string }).rezultat, /uspesno opravljeni \(koda 0, ukaz: yarn test\):\s*N75-POT-OK test/);
  } finally {
    process.env.PATH = PATH;
    await rm(bin, { recursive: true, force: true });
  }
});

test("naloga 75: programa preizkusov ni nikjer - jasna napaka, brez zagona", { skip: !imaBwrap && "bwrap ni na voljo" }, async (t) => {
  const { najdiNaPoti } = await import("./claude-naloge.server.ts");
  if (najdiNaPoti("pnpm")) return t.skip("pnpm je namescen");
  const e = await okolje();
  const r = await e.orodja.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: e.proj, imeKopije: "projekt-delo-1" }, e.ctx);
  assert.ok("ok" in r && r.ok, JSON.stringify(r));
  const x = await e.orodja.get("zazeni_preizkuse")!.izvedi({ mapa: (r as unknown as { delovnaPot: string }).delovnaPot, ukaz: "pnpm test" }, e.ctx);
  assert.ok("ok" in x && !x.ok, JSON.stringify(x));
  assert.match((x as { napaka: string }).napaka, /pnpm/);
});

test("N54-1: mapa, ki ni Linina kopija, se v peskovniku ne zazene (fail-closed ostane)", { skip: !imaBwrap && "bwrap ni na voljo" }, async () => {
  const e = await okolje();
  const x = await e.orodja.get("zazeni_preizkuse")!.izvedi({ mapa: e.proj }, e.ctx);
  assert.ok("ok" in x && !x.ok);
  assert.match((x as { napaka: string }).napaka, /Peskovnik/);
});

test("N54-2 (slepi pregled #1): mapa lina-delovne-kopije/*-delo-* brez zapisa v stanju se z orodjem ne brise (ime ni dokaz)", async () => {
  const { ustvariDelovnoKopijo, odstraniDelovnoKopijo } = await import("./delovna-kopija.server.ts");
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n69n-")));
  const dovoljena = path.join(baza, "delo");
  const proj = path.join(dovoljena, "zapiski");
  await mkdir(proj, { recursive: true });
  await writeFile(path.join(proj, "a.txt"), "a\n");
  const r = await ustvariDelovnoKopijo({ izvornaPot: proj, imeKopije: "zapiski-delo-1", nacin: "kopija", dom: path.join(baza, "dom"), meje: { dovoljene: [dovoljena], prepovedane: [] } });
  assert.ok(r.ok, JSON.stringify(r));
  // tuj repozitorij z mapo, ki se imenuje kot Linina kopija
  const tuja = path.join(baza, "tuj-repo", "lina-delovne-kopije", "x-delo-y");
  await mkdir(tuja, { recursive: true });
  await writeFile(path.join(tuja, "pomembno.txt"), "x\n");
  for (const p of [tuja, path.join(dovoljena, "lina-delovne-kopije", "zapiski-delo-1")]) {
    assert.equal((await odstraniDelovnoKopijo(p, { dom: path.join(baza, "dom") })).ok, false, p);
    assert.ok(existsSync(p), p);
  }
});

test("merilo preizkus v delovni kopiji vidi odvisnosti izvirnega projekta (povezan node_modules pod domom)", { skip: !imaBwrap && "bwrap ni na voljo" }, async () => {
  const { odpriProjekt, preveriMerilo } = await import("./projekt.server.ts");
  const dom = await mkdtemp(path.join(os.homedir(), "lina-n69-izvor-"));
  const TMPDIR = process.env.TMPDIR;
  process.env.TMPDIR = dom;
  try {
    const e = await okolje();
    await mkdir(path.join(e.proj, "node_modules", "dep"), { recursive: true });
    await writeFile(path.join(e.proj, "node_modules", "dep", "index.js"), "module.exports = 7;\n");
    const r = await e.orodja.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: e.proj, imeKopije: "projekt-delo-1" }, e.ctx);
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    const kopija = (r as unknown as { delovnaPot: string }).delovnaPot;
    await writeFile(path.join(kopija, "d.test.js"), `require("node:test").test("dep", () => require("node:assert").equal(require("dep"), 7));\n`);
    const root = path.join(path.dirname(path.dirname(e.proj)), "podatki");
    const p = await odpriProjekt(root, "Popravi napako", { delovnaMapa: kopija, potrdiTakoj: true });
    const d = await preveriMerilo(p, { id: "m1", besedilo: "t", vrsta: "preizkus", preverjanje: { vrsta: "preizkus", ukaz: ["node", "--test", "d.test.js"], parser: "tap" }, stanje: "odprto", dokazId: null, zadnjiPoskus: null }, "k1", root);
    assert.equal(d.uspeh, true, d.izpis.slice(0, 600));
  } finally {
    if (TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = TMPDIR;
    await rm(dom, { recursive: true, force: true });
  }
});

test("zazeni_preizkuse: v mapi ~/Lina-naloge preizkusi tečejo v peskovniku brez lastnikovega doma; drugod ne", { skip: !imaBwrap && "bwrap ni na voljo" }, async () => {
  const e = await okolje();
  const HOME = process.env.HOME;
  process.env.HOME = e.delo;
  try {
    await writeFile(path.join(e.delo, "tajno.txt"), "LASTNIKOVA-SKRIVNOST\n");
    const zazeni = async (mapa: string) => {
      await mkdir(mapa, { recursive: true });
      await writeFile(path.join(mapa, "package.json"), JSON.stringify({ scripts: { test: `cat ${path.join(e.delo, "tajno.txt")} || echo SKRITO` } }));
      return JSON.stringify(await e.orodja.get("zazeni_preizkuse")!.izvedi({ mapa, ukaz: "npm test" }, e.ctx));
    };
    const x = await zazeni(path.join(e.delo, "Lina-naloge", "n1"));
    assert.match(x, /SKRITO/);
    assert.doesNotMatch(x, /\\nLASTNIKOVA-SKRIVNOST/);
    assert.match(await zazeni(path.join(e.delo, "drugje")), /"ok":false/);
  } finally {
    process.env.HOME = HOME;
  }
});

test("peskovnik: mapa programa pod ~/.local/share ne odpre celega ~/.local/share", { skip: !imaBwrap && "bwrap ni na voljo" }, async () => {
  const { ovojPeskovnikaZaMapo } = await import("./claude-naloge.server.ts");
  const e = await okolje();
  const dom = path.join(e.baza, "dom");
  const prog = path.join(dom, ".local", "share", "pnpm");
  await mkdir(prog, { recursive: true });
  const ukaz = (await ovojPeskovnikaZaMapo(e.root, {}, e.proj, { skrijDom: dom, beri: [prog, path.dirname(prog)] }))!;
  const vezane = ukaz.filter((_, i) => ukaz[i - 2] === "--ro-bind");
  assert.ok(vezane.includes(prog));
  assert.ok(!vezane.includes(path.dirname(prog)), vezane.join(" "));
});
