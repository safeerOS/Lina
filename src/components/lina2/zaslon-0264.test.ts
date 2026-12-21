/** 0.2.64, sklop zaslon: ustavitev iz lupine (L2a), takt in tocka v ogledu (L4, L1), faze koraka (H3), napis okvirja (L5), Wayland. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { NAVODILA } from "../../lib/lina/upravljanje-zaslona.server.ts";
import { en2, sl2 } from "./besedila.ts";
import { trajanjeBesedilo, trajanjeKoraka } from "./dok-stanje.ts";
import { naTocko, premakniTocko, zamikOgleda } from "./ogled-logika.ts";
import { jeEscUstavi } from "./esc-ustavi.ts";
import { ustaviOboje } from "./ustavi-vse.ts";

const { sporociloUstavitve } = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as { sporociloUstavitve: (i: unknown) => string };
const vir = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

test("L4: takt ogleda 500 ms, po treh enakih slikah 1500, ob spremembi spet 500; pocasen zajem razredci", () => {
  assert.equal(zamikOgleda(0, 100), 500);
  assert.equal(zamikOgleda(2, 100), 500);
  assert.equal(zamikOgleda(3, 100), 1500);
  assert.equal(zamikOgleda(0, 900), 1800, "najmanj 2x trajanje zajema");
  assert.equal(zamikOgleda(9, 5000), 10_000);
});

test("L1: klik na sliko -> tocka zaslona; puscice premaknejo tocko in ostanejo na zaslonu", () => {
  const okvir = { left: 100, top: 50, width: 960, height: 540 };
  const zaslon = { w: 1920, h: 1080 };
  assert.deepEqual(naTocko({ x: 100, y: 50 }, okvir, zaslon), { x: 0, y: 0 });
  assert.deepEqual(naTocko({ x: 580, y: 320 }, okvir, zaslon), { x: 960, y: 540 });
  assert.deepEqual(naTocko({ x: 1060, y: 590 }, okvir, zaslon), { x: 1919, y: 1079 }, "rob ostane na zaslonu");
  assert.equal(naTocko({ x: 99, y: 60 }, okvir, zaslon), null);
  assert.equal(naTocko({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }, zaslon), null);
  assert.deepEqual(premakniTocko("ArrowRight", false, { x: 10, y: 10 }, zaslon), { x: 30, y: 10 });
  assert.deepEqual(premakniTocko("ArrowUp", true, { x: 10, y: 10 }, zaslon), { x: 10, y: 9 });
  assert.deepEqual(premakniTocko("ArrowLeft", false, { x: 10, y: 10 }, zaslon), { x: 0, y: 10 });
  assert.deepEqual(premakniTocko("ArrowDown", false, { x: 10, y: 1079 }, zaslon), { x: 10, y: 1079 });
  assert.equal(premakniTocko("Enter", false, { x: 10, y: 10 }, zaslon), null);
});

test("H3: branje in priprava sta v vrstici trajanja; starejsi streznik brez njiju = 0", () => {
  const t = trajanjeKoraka({ korak: 3, branje: 800, model: 4200, lastnik: 0, priprava: 100, izvedba: 900 });
  assert.deepEqual(t, { korak: 3, branje: 800, model: 4200, priprava: 100, izvedba: 900 });
  assert.equal(trajanjeBesedilo(sl2.zankaTrajanje, t!), "korak 3 · branje 0.8 s · model 4.2 s · priprava 0.1 s · dejanje 0.9 s");
  assert.equal(trajanjeBesedilo(en2.zankaTrajanje, t!), "step 3 · reading 0.8 s · model 4.2 s · preparation 0.1 s · action 0.9 s");
  assert.deepEqual(trajanjeKoraka({ korak: 1, model: 1, izvedba: 1 }), { korak: 1, branje: 0, model: 1, priprava: 0, izvedba: 1 });
});

test("L2a: zanka in »Ustavi vse« se klicata neodvisno; izid pove, kaj se je res ustavilo", async () => {
  const klici: string[] = [];
  assert.deepEqual(await ustaviOboje(async () => void klici.push("zanka"), async () => (klici.push("vse"), { ustavljeno: true })), { zanka: true, vse: true });
  assert.deepEqual(klici, ["zanka", "vse"]);
  assert.deepEqual(await ustaviOboje(async () => Promise.reject(new Error("x")), async () => ({ ustavljeno: true })), { zanka: false, vse: true });
  assert.deepEqual(await ustaviOboje(() => { throw new Error("x"); }, async () => ({ ustavljeno: true })), { zanka: false, vse: true });
  assert.deepEqual(await ustaviOboje(async () => 1, async () => ({ ustavljeno: false })), { zanka: true, vse: false }, "odgovor brez ustavitve ni uspeh");
});

test("L2a: obvestilo ne trdi ustavitve brez potrditve in pove, kje se nadaljuje", () => {
  assert.match(sporociloUstavitve({ zanka: true, vse: true }), /Vse je ustavljeno.*Nadaljuj/);
  for (const i of [null, undefined, {}, { zanka: true, vse: false }, { zanka: false, vse: true }]) assert.doesNotMatch(sporociloUstavitve(i), /Vse je ustavljeno/, JSON.stringify(i));
  assert.match(sporociloUstavitve(null), /ni potrjena/);
  assert.match(sporociloUstavitve({ zanka: true, vse: false }), /zaslon.*ustavljen.*ni potrjena/i);
});

test("L2a: lupina - svoj akord (ne narekov), brez LINA_NAREK, postavka v pladnju, neuspela registracija se pove", () => {
  const main = vir("../../../lupina/main.js");
  const akordi = [...main.matchAll(/globalShortcut\.register\("([^"]+)"/g)].map((m) => m[1]);
  assert.ok(akordi.includes("Control+Alt+S"));
  assert.equal(new Set(akordi).size, akordi.length, "noben akord ni registriran dvakrat");
  assert.match(main, /\n  if \(!globalShortcut\.register\("Control\+Alt\+S", [^\n]+\) \{?[^\n]*dnevnikNapak/, "neodvisno od NAREK, neuspeh v dnevnik");
  assert.match(main, /zRokom\(okno\.webContents\.executeJavaScript\("window\.__linaUstaviVse/);
  const most = vir("./narek-most.ts");
  assert.match(most, /w\.__linaUstaviVse = \(\) => ustaviOboje\(\(\) => zankaZaslonaUkazFn\(\{ data: \{ ukaz: "ustavi" \} \}\), \(\) => ukazAvtonomijeFn\(\{ data: \{ ukaz: \{ ukaz: "ustavi" \} \} \}\)\)/);
  assert.match(most, /delete w\.__linaUstaviVse;/);
});

test("L2a: zasedena bliznjica - lastnik dobi obvestilo z razlogom in potjo, pladenj akorda ne obljublja; ustavitev iz pladnja ostane", () => {
  const main = vir("../../../lupina/main.js");
  const vrstica = /\n  (if \(!globalShortcut\.register\("Control\+Alt\+S"[^\n]+)/.exec(main)![1]!;
  const zazeni = (uspe: boolean) => {
    const obvestila: string[] = [];
    const naVoljo = new Function("globalShortcut", "dnevnikNapak", "obvesti", "ustaviVseIzLupine", `let bliznjicaUstavi = true; ${vrstica}\nreturn bliznjicaUstavi;`)(
      { register: () => uspe }, null, (_n: string, b: string) => obvestila.push(b), () => undefined) as boolean;
    return { naVoljo, obvestila };
  };
  assert.deepEqual(zazeni(true), { naVoljo: true, obvestila: [] });
  const z = zazeni(false);
  assert.equal(z.naVoljo, false);
  assert.equal(z.obvestila.length, 1);
  assert.match(z.obvestila[0]!, /Ctrl\+Alt\+S ni na voljo.*drug program.*pladnju.*Nastavitve > Avtonomija/);
  assert.match(main, /label: bliznjicaUstavi \? "Ustavi vse \(Ctrl\+Alt\+S\)" : "Ustavi vse", click: \(\) => \{ void ustaviVseIzLupine\(\); \}/);
});

test("Wayland: navodilo ponudi Linin zaslon v ozadju, ne posilja v sejo X11", () => {
  assert.match(NAVODILA.wayland, /vklopi_linin_zaslon/);
  assert.match(NAVODILA.wayland, /v ozadju/);
  assert.doesNotMatch(NAVODILA.wayland, /Uporabite sejo X11/);
});

test("L5: lina-okvir.py - napis je neobvezen, omejen in ocisten; lega nikoli ne prekrije cilja", { skip: process.platform === "win32" }, () => {
  const r = spawnSync("python3", ["-I", fileURLToPath(new URL("../../../scripts/lina-okvir.test.py", import.meta.url))], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ok napis/);
});

test("besedila tocke v sl in en", () => {
  for (const k of ["ogledTockaOpis", "ogledTockaAria", "ogledTockaKje"] as const) assert.ok(sl2[k] && en2[k] && sl2[k] !== en2[k], k);
});

test("L2b: Esc zapre ogled in ne ustavi dela, tudi ko je fokus na body (gumb Dovoli ali Ustavi je po kliku izginil)", () => {
  const g = globalThis as { document?: unknown };
  const prej = g.document;
  const e = { key: "Escape", defaultPrevented: false, target: { closest: () => null } };
  try {
    g.document = { querySelector: (i: string) => (i === "dialog:modal" ? {} : null) };
    assert.equal(jeEscUstavi(e), false);
    g.document = { querySelector: () => null };
    assert.equal(jeEscUstavi(e), true);
  } finally {
    g.document = prej;
  }
});
