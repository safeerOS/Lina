/**
 * Naloga 69 (N54-1, N54-2): prava pot brez nadomestka izvajalca - ustvari_delovno_kopijo -> uredi_kodo -> zazeni_preizkuse (pravi bwrap)
 * -> vrata »narejeno« (razlogProtiKoncu). Pred popravkom je zazeni_preizkuse v vsaki Linini kopiji vrnil »Peskovnik (bwrap) za to mapo
 * ni na voljo«, ker je ovojPreizkusa sprejel samo <podatki>/delo. Kopija nastane v Linini mapi ob izvoru, nikoli v ~/.gemini/antigravity/scratch.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, writeFile } from "node:fs/promises";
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
});

test("N54-1: mapa, ki ni Linina kopija, se v peskovniku ne zazene (fail-closed ostane)", { skip: !imaBwrap && "bwrap ni na voljo" }, async () => {
  const e = await okolje();
  const x = await e.orodja.get("zazeni_preizkuse")!.izvedi({ mapa: e.proj }, e.ctx);
  assert.ok("ok" in x && !x.ok);
  assert.match((x as { napaka: string }).napaka, /Peskovnik/);
});

test("N54-2: kopija brez gita v Linini mapi je na seznamu kopij in jo Lina sme odstraniti; tuja mapa ob njej ne", async () => {
  const { ustvariDelovnoKopijo, seznamDelovnihKopij, odstraniDelovnoKopijo } = await import("./delovna-kopija.server.ts");
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n69n-")));
  const dovoljena = path.join(baza, "delo");
  const proj = path.join(dovoljena, "zapiski");
  await mkdir(proj, { recursive: true });
  await writeFile(path.join(proj, "a.txt"), "a\n");
  const r = await ustvariDelovnoKopijo({ izvornaPot: proj, imeKopije: "zapiski-delo-1", nacin: "kopija", dom: path.join(baza, "dom"), meje: { dovoljene: [dovoljena], prepovedane: [] } });
  assert.ok(r.ok, JSON.stringify(r));
  const kopija = path.join(dovoljena, "lina-delovne-kopije", "zapiski-delo-1");
  assert.deepEqual(await seznamDelovnihKopij(path.join(baza, "dom"), undefined, [dovoljena]), [kopija]);
  const tuja = path.join(dovoljena, "lina-delovne-kopije", "lastnikova");
  await mkdir(tuja);
  assert.equal((await odstraniDelovnoKopijo(tuja, { dom: path.join(baza, "dom") })).ok, false);
  assert.ok(existsSync(tuja));
  assert.equal((await odstraniDelovnoKopijo(kopija, { dom: path.join(baza, "dom") })).ok, true);
  assert.equal(existsSync(kopija), false);
});
