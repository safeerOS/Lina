/**
 * Lov 24. 12. 2026, podrocje datoteke: »Ustvari delovno kopijo programa trgovina«. Lina projekta po imenu ne najde (z nobeno mapo primerja cel
 * stavek) in vprasa po imenu, ki ga je lastnik ze povedal, ali pa skopira svoj program in pove, da je kopija ustvarjena. V kopiji iz gita ni
 * lastnikovih neshranjenih sprememb, tega pa ne pove. Prava pot pogovora, pravi git, zacasna domaca mapa.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { MAPA_KOPIJ_LINE, ustvariDelovnoKopijo } from "./delovna-kopija.server.ts";

const LININA = ["lina-racunalnik-0214", "lina-android-0214"];

/** Lastnik z dovoljeno mapo ~/projekti; vsak projekt je git repozitorij z enim commitom. */
async function pripravi(projekti: string[]) {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lov-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  const mapa = path.join(dom, "projekti");
  for (const m of [dir, mapa]) await mkdir(m, { recursive: true });
  process.env.HOME = dom;
  process.env.LINA_DATA = dir;
  const zeton = await setupOwner("geslo-preizkusa-1234", dir);
  await ukazClaudeNalog(zeton, { ukaz: "mape", mape: [mapa] }, dir);
  await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [] }, dir);
  for (const p of projekti) {
    const cwd = path.join(mapa, p);
    await mkdir(cwd);
    await writeFile(path.join(cwd, "cenik.js"), `export const cena = 10; // ${p}\n`);
    for (const a of [["init", "-q"], ["add", "."], ["commit", "-qm", "prvi"]]) execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
  }
  const kopije = path.join(mapa, MAPA_KOPIJ_LINE);
  return {
    dom, mapa,
    reci: async (v: string) => (await asistentPogovor(v, zeton, dir)).zgodovina.at(-1)!.besedilo.replaceAll(dom, "~"),
    /** Prva vrstica datoteke v edini nastali kopiji: pove, kateri projekt je bil kopiran. */
    kopirano: async () => (existsSync(kopije) ? await Promise.all((await readdir(kopije)).map((k) => readFile(path.join(kopije, k, "cenik.js"), "utf8"))) : []),
  };
}

for (const [projekt, ukaz] of [
  ["trgovina", "Ustvari delovno kopijo programa trgovina"],
  ["trgovina", "Naredi si delovno kopijo projekta »trgovina«."],
  ["trgovina", "Ustvari delovno kopijo ~/projekti/trgovina"],
  ["trgovina-android", "Pripravi delovno kopijo aplikacije trgovina-android"],
  ["trgovina-streznik", "Ustvari delovno kopijo programa trgovina-streznik in v njej popravi cenik"],
  ["spletna-trgovina", "Ustvari delovno kopijo aplikacije Spletna trgovina za telefon"],
] as const) {
  test(`»${ukaz}«: kopija je od tega projekta`, async () => {
    const p = await pripravi([projekt, ...LININA]);
    const o = await p.reci(ukaz);
    assert.match(o, new RegExp(`Ustvarila sem samostojno delovno kopijo[^]*Izvor:\\*\\* \`~/projekti/${projekt}\``));
    assert.deepEqual(await p.kopirano(), [`export const cena = 10; // ${projekt}\n`]);
  });
}

test("projekta, ki ga ni med znanimi, ne nadomesti Linin program", async () => {
  const p = await pripravi(LININA);
  for (const ime of ["skladisce", "skladisce-android", "Skladisce telefon"]) {
    assert.match(await p.reci(`Ustvari delovno kopijo programa ${ime}`), new RegExp(`»${ime}« v običajnih mapah ne najdem`));
    const r = await ustvariDelovnoKopijo({ izvornaPot: ime, dom: p.dom, meje: { dovoljene: [p.mapa], prepovedane: [] } }); // enako orodje v nalogi
    assert.match(r.ok ? `kopija mape ${r.izvornaPot.replace(p.dom, "~")}` : r.napaka, /ni bila najdena/);
  }
  assert.deepEqual(await p.kopirano(), []);
});

test("neshranjene spremembe izvora: odgovor pove, da jih v kopiji ni; brez njih opozorila ni", async () => {
  const p = await pripravi([LININA[0]!]);
  const UKAZ = "Ustvari delovno kopijo programa za računalnik";
  assert.doesNotMatch(await p.reci(UKAZ), /Pozor/);
  await writeFile(path.join(p.mapa, LININA[0]!, "cenik.js"), "export const cena = 12;\n");
  await writeFile(path.join(p.mapa, LININA[0]!, "popust.js"), "export const popust = 5;\n");
  await new Promise((r) => setTimeout(r, 1100)); // ime kopije ima cas na sekundo
  assert.match(await p.reci(UKAZ), /v kopiji ni sprememb, ki v izvirniku še niso shranjene v git \(datotek: 2\)/);
});

test("»Povej mi pot do programa trgovina.« s piko na koncu najde projekt", async () => {
  const p = await pripravi(["trgovina"]);
  assert.match(await p.reci("Povej mi pot do programa trgovina."), /~\/projekti\/trgovina\b/);
});

test("Linin program po kljucni besedi ostane", async () => {
  const p = await pripravi(["trgovina", ...LININA]);
  assert.match(await p.reci("Naredi delovno kopijo svojega programa za računalnik."), /~\/projekti\/lina-racunalnik-0214`/);
  assert.match(await p.reci("Lina, ustvari delovno kopijo aplikacije za telefon in v njej popravi gumb"), /~\/projekti\/lina-android-0214`/);
  assert.match(await (await pripravi(["trgovina"])).reci("Ustvari delovno kopijo"), /Za kateri program ali aplikacijo/);
});
