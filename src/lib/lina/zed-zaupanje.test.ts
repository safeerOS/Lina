import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { odpriVZedu } from "./zed.server.ts";
import { drugaMapaZImenom, odprtaVZedu, pogovorVBaziZeda, pripraviZaupanjeZed, stanjeZaupanja, type OdvZaupanja, type StanjeZaupanja } from "./zed-zaupanje.server.ts";

const MAPA = "/ni/Lina-naloge/stevec-1";
type Okno = { id: string; razred: string; naslov: string; skrito?: boolean };
/** Lazen zaslon: okno se pojavi po odpiranju; Enter v pravo okno mapo zaupa. */
function zaslon(o: { zapriPotem?: boolean;  prej?: Okno[]; potem?: Okno[]; stanje?: StanjeZaupanja; poEnter?: StanjeZaupanja; zaprto?: "stikalo" | "suho" | "zaklep" | "ustavljeno" | "okolje"; aktivno?: string; medtem?: (k: number) => StanjeZaupanja | undefined } = {}) {
  const nase: Okno = { id: "7", razred: "dev.zed.Zed", naslov: "stevec-1" };
  const z = { odprto: false, okna: o.prej ?? [], enter: [] as string[], stanje: (o.stanje === undefined ? "neznana" : o.stanje) as StanjeZaupanja, vprasanj: 0 };
  const zaprto = () => (o.zapriPotem && !z.odprto ? undefined : o.zaprto);
  const k = {
    okoljeRazlog: () => (zaprto() === "okolje" ? "wayland" : null),
    program: (ime: string) => `/usr/bin/${ime}`,
    stikali: async () => (zaprto() === "stikalo" ? { napaka: "x" } : null),
    suhoZagon: async () => (zaprto() === "suho" ? { napaka: "x" } : null),
    zaklep: async () => (zaprto() === "zaklep" ? "zaklenjen" : null),
    podatkiOkna: async (id: string) => z.okna.find((x) => x.id === id) ?? { razred: "", naslov: "" },
    xdotool: async (a: string[]) => {
      if (a[0] === "search") return z.okna.filter((x) => !(a.includes("--onlyvisible") && x.skrito)).filter((x) => !a.includes("--class") || x.razred === "dev.zed.Zed").map((x) => x.id).join("\n");
      if (a[0] === "getactivewindow") return o.aktivno ?? "7";
      if (a[0] === "key") (z.enter.push(a.at(-1)!), (z.stanje = o.poEnter ?? "zaupana"));
      return "";
    },
  } as unknown as OdvZaupanja["k"];
  const odv: OdvZaupanja = { k, cakaj: async () => undefined, ustavljeno: async () => zaprto() === "ustavljeno", stanje: async () => o.medtem?.(++z.vprasanj) ?? z.stanje };
  return { z, odv, odpri: () => void ((z.odprto = true), (z.okna = o.potem ?? [...z.okna, nase])) };
}
async function tek(o: Parameters<typeof zaslon>[0] = {}) {
  const s = zaslon(o);
  const potrdi = await pripraviZaupanjeZed("/ni", MAPA, s.odv);
  s.odpri();
  return { pripravljena: potrdi !== null, izid: potrdi ? await potrdi() : null, enter: s.z.enter };
}

test("sveza mapa: Lina enkrat pritisne Enter in potrdi sele, ko je mapa med zaupanimi", async () => {
  assert.deepEqual(await tek(), { pripravljena: true, izid: true, enter: ["Return"] });
  // Zed zaupanja ni zapisal: brez ponavljanja in brez trditve o uspehu
  assert.deepEqual(await tek({ poEnter: "neznana" }), { pripravljena: true, izid: false, enter: ["Return"] });
});

test("brez gotovosti ali ob zaprtih vratih Lina ne pritisne nicesar", async () => {
  const tuje = { id: "3", razred: "dev.zed.Zed", naslov: "stevec-1" };
  for (const stanje of ["zaupana", "omejena", null] as const) assert.deepEqual((await tek({ medtem: () => stanje ?? undefined, stanje })).enter, [], String(stanje));
  for (const zaprto of ["stikalo", "suho", "zaklep", "ustavljeno", "okolje"] as const) {
    assert.deepEqual(await tek({ zaprto }), { pripravljena: false, izid: null, enter: [] }, zaprto);
    // lastnik zapre vrata med odpiranjem Zeda
    assert.deepEqual(await tek({ zaprto, zapriPotem: true }), { pripravljena: true, izid: false, enter: [] }, `${zaprto} potem`);
  }
  // okno z istim imenom ze pred odpiranjem: morda drug projekt
  for (const okno of [tuje, { ...tuje, skrito: true }, { ...tuje, naslov: "stevec-1 — main.py" }]) assert.deepEqual(await tek({ prej: [okno] }), { pripravljena: false, izid: null, enter: [] });
  // dve okni, drug program z istim naslovom, drug naslov, drugo okno v ospredju
  for (const aktivno of ["3", "7"]) assert.deepEqual((await tek({ aktivno, potem: [tuje, { ...tuje, id: "7" }] })).enter, []);
  assert.deepEqual((await tek({ potem: [{ id: "7", razred: "gedit", naslov: "stevec-1" }] })).enter, []);
  assert.deepEqual((await tek({ potem: [{ id: "7", razred: "dev.zed.Zed", naslov: "drugo" }] })).enter, []);
  assert.deepEqual((await tek({ aktivno: "99" })).enter, []);
  // uporabnik se je odlocil med cakanjem (tik pred tipko)
  assert.deepEqual((await tek({ medtem: (n) => (n > 1 ? "omejena" : undefined) })).enter, []);
});

test("ime mape z locilom naslova: okno drugega projekta z istim imenom ustavi potrditev", async () => {
  for (const ime of ["klient - spletna", "Projekt — nov", "a, b"]) for (const naslov of [ime, `${ime} — main.py`, `drugo, ${ime}`]) {
    const { odv } = zaslon({ prej: [{ id: "3", razred: "dev.zed.Zed", naslov }] });
    assert.equal(await pripraviZaupanjeZed("/ni", `/ni/x/${ime}`, odv), null, naslov);
  }
});

test("pot prek simbolne povezave: stanje se bere za pravo mapo", async () => {
  const dom = await realpath(await mkdtemp(path.join(tmpdir(), "lina-zaupanje-pov-")));
  try {
    await mkdir(path.join(dom, "prava"));
    await symlink(path.join(dom, "prava"), path.join(dom, "povezava"));
    const vprasane: string[] = [];
    const { odv } = zaslon();
    await pripraviZaupanjeZed("/ni", path.join(dom, "povezava"), { ...odv, stanje: async (m) => (vprasane.push(m), "zaupana") });
    assert.deepEqual(vprasane, [path.join(dom, "prava")]);
  } finally {
    await rm(dom, { recursive: true, force: true });
  }
});

test("mapa z Zedovimi nastavitvami ni zaupanja vredna", async () => {
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-zaupanje-"));
  try {
    assert.ok(await pripraviZaupanjeZed("/ni", mapa, zaslon().odv));
    await mkdir(path.join(mapa, ".zed"));
    assert.equal(await pripraviZaupanjeZed("/ni", mapa, zaslon().odv), null);
  } finally {
    await rm(mapa, { recursive: true, force: true });
  }
});

test("mapa, odprta v Zedu: samo natanko ta mapa in trenutna seja, tudi prek povezave; brez baze ne, neberljiva baza ni znano", async () => {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-seja-dom-"));
  try {
    assert.equal(await odprtaVZedu("/p/a", dom), false);
    assert.equal(await drugaMapaZImenom("/p/a", dom), false);
    const mapaBaze = path.join(dom, ".local/share/zed/db/0-stable");
    await mkdir(mapaBaze, { recursive: true });
    const db = new DatabaseSync(path.join(mapaBaze, "db.sqlite"));
    db.exec("CREATE TABLE kv_store(key TEXT, value TEXT); INSERT INTO kv_store VALUES ('session_id', 's2'); CREATE TABLE workspaces(paths TEXT, session_id TEXT)");
    db.exec("INSERT INTO workspaces VALUES ('/p/a', 's2'), ('/p/zaprta', NULL), ('/p/stara', 's1'), ('/p/x\n/p/y', 's2')");
    for (const [m, izid] of [["/p/a", true], ["/p/zaprta", false], ["/p/stara", false], ["/p/x", false], ["/p", false]] as const) assert.equal(await odprtaVZedu(m, dom), izid, m);
    // isto ime druge mape v tej seji; svoja mapa, zaprta ali podobno ime ne stejejo
    for (const [m, izid] of [["/p/a", false], ["/q/a", true], ["/q/x", true], ["/q/y", true], ["/q/zaprta", false], ["/q/stara", false], ["/q/aa", false], ["/q/p", false]] as const) assert.equal(await drugaMapaZImenom(m, dom), izid, m);
    // Zed zapise pravo pot
    await symlink(dom, path.join(dom, "povezava"));
    db.prepare("INSERT INTO workspaces VALUES (?, 's2')").run(await realpath(dom));
    assert.equal(await odprtaVZedu(path.join(dom, "povezava"), dom), true);
    db.exec("ALTER TABLE workspaces RENAME TO drugace");
    db.close();
    assert.equal(await odprtaVZedu("/p/a", dom), null);
    await assert.rejects(drugaMapaZImenom("/p/a", dom));
  } finally {
    await rm(dom, { recursive: true, force: true });
  }
});

test("pogovor v Zedovi bazi: samo ta mapa in uporabnikovo sporocilo po odprtju; samodejno nalozen star pogovor ne steje", async () => {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-zaupanje-dom-"));
  try {
    const od = Date.parse("2026-12-26T05:00:00.500Z");
    assert.equal(await pogovorVBaziZeda("/p/a", od, dom), false);
    const mapaBaze = path.join(dom, ".local/share/zed/db/0-stable");
    await mkdir(mapaBaze, { recursive: true });
    const db = new DatabaseSync(path.join(mapaBaze, "db.sqlite"));
    db.exec("CREATE TABLE sidebar_threads(folder_paths TEXT, updated_at TEXT, created_at TEXT, interacted_at TEXT)");
    const vnesi = db.prepare("INSERT INTO sidebar_threads VALUES (?, '2026-12-26T06:00:00.000000000+00:00', ?, ?)");
    const [prej, potem] = ["2026-12-26T05:00:00.400000000+00:00", "2026-12-26T05:00:00.500000001+00:00"];
    for (const [mapa, nastal, pisal] of [["/p/star", prej, prej], ["/p/a", prej, potem], ["/p/nov", potem, null], ["/p/x\n/p/y", prej, potem], [null, potem, potem]]) vnesi.run(mapa!, nastal!, pisal!);
    for (const [m, izid] of [["/p/star", false], ["/p/a", true], ["/p/nov", true], ["/p/y", true], ["/p", false], ["/p/nova", false]] as const) assert.equal(await pogovorVBaziZeda(m, od, dom), izid, m);
    db.exec("ALTER TABLE sidebar_threads RENAME TO drugace");
    db.close();
    await assert.rejects(pogovorVBaziZeda("/p/a", od, dom));
  } finally {
    await rm(dom, { recursive: true, force: true });
  }
});

test("stanje iz Zedove baze: zaupana (tudi nadrejena), omejena, neznana; brez baze ali ob zaupanju vsem ni znano", async () => {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-zaupanje-dom-"));
  try {
    assert.equal(await stanjeZaupanja("/p/a", dom), null);
    const mapaBaze = path.join(dom, ".local/share/zed/db/0-stable");
    await mkdir(mapaBaze, { recursive: true });
    const db = new DatabaseSync(path.join(mapaBaze, "db.sqlite"));
    db.exec("CREATE TABLE trusted_worktrees(absolute_path TEXT, host TEXT); CREATE TABLE restricted_worktrees(absolute_path BLOB, host TEXT)");
    db.prepare("INSERT INTO trusted_worktrees VALUES (?, NULL), (?, 'streznik')").run("/p/a", "/p/oddaljena");
    db.prepare("INSERT INTO restricted_worktrees VALUES (?, NULL)").run(Buffer.from("/p/o"));
    db.close();
    const pricakovano: Array<[string, StanjeZaupanja]> = [["/p/a", "zaupana"], ["/p/a/pod", "zaupana"], ["/p/ab", "neznana"], ["/p/o", "omejena"], ["/p/oddaljena", "neznana"]];
    for (const [m, s] of pricakovano) assert.equal(await stanjeZaupanja(m, dom), s, m);
    await mkdir(path.join(dom, ".config/zed"), { recursive: true });
    await writeFile(path.join(dom, ".config/zed/settings.json"), '{ "session": { "trust_all_worktrees": true } }');
    assert.equal(await stanjeZaupanja("/p/x", dom), null);
  } finally {
    await rm(dom, { recursive: true, force: true });
  }
});

test("odpriVZedu: potrditev samo za svezo mapo in samo, ce se je Zed zagnal; pripravi se pred zagonom", async () => {
  const red: string[] = [];
  const o = (zagnan: boolean) => ({ najdi: () => "/usr/bin/zeditor", zazeni: async () => (red.push("zagon"), zagnan), okolje: { DISPLAY: ":0" }, platforma: "linux" as const, root: "/ni", pripraviZaupanje: async () => (red.push("priprava"), async () => (red.push("potrditev"), true)) });
  await odpriVZedu(MAPA, { ...o(true), svezaMapa: true });
  assert.deepEqual(red.splice(0), ["priprava", "zagon", "potrditev"]);
  await odpriVZedu(MAPA, { ...o(false), svezaMapa: true });
  assert.deepEqual(red.splice(0), ["priprava", "zagon"]);
  await odpriVZedu(MAPA, o(true));
  assert.deepEqual(red.splice(0), ["zagon"]);
});
