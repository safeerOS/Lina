import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { odpriVZedu } from "./zed.server.ts";
import { drugaMapaZImenom, odprtaVZedu, pogovorVBaziZeda, pripraviZaupanjeZed, stanjeZaupanja, type OdvZaupanja, type StanjeZaupanja } from "./zed-zaupanje.server.ts";

const MAPA = "/ni/Lina-naloge/stevec-1";
type Okno = { id: string; razred: string; naslov: string; skrito?: boolean; pid?: number };
/** Skrbnik bere vse, Windows pravic nima: nedostopne mape tam ni mogoce pripraviti. */
const brezPravic = { skip: process.platform === "win32" || process.getuid?.() === 0 };
/** Lazen zaslon: okno se pojavi po odpiranju; Enter v pravo okno mapo zaupa. */
function zaslon(o: { zapriPotem?: boolean;  prej?: Okno[]; potem?: Okno[]; stanje?: StanjeZaupanja; poEnter?: StanjeZaupanja; zaprto?: "stikalo" | "suho" | "zaklep" | "ustavljeno" | "okolje"; aktivno?: string; medtem?: (k: number) => StanjeZaupanja | undefined; medCakanjem?: Partial<Okno> } = {}) {
  const nase: Okno = { id: "7", razred: "dev.zed.Zed", naslov: "stevec-1" };
  const z = { odprto: false, okna: o.prej ?? [], enter: [] as string[], stanje: (o.stanje === undefined ? "neznana" : o.stanje) as StanjeZaupanja, vprasanj: 0 };
  const zaprto = () => (o.zapriPotem && !z.odprto ? undefined : o.zaprto);
  const k = {
    okoljeRazlog: () => (zaprto() === "okolje" ? "wayland" : null),
    program: (ime: string) => `/usr/bin/${ime}`,
    stikali: async () => (zaprto() === "stikalo" ? { napaka: "x" } : null),
    suhoZagon: async () => (zaprto() === "suho" ? { napaka: "x" } : null),
    zaklep: async () => (zaprto() === "zaklep" ? "zaklenjen" : null),
    podatkiOkna: async (id: string) => ({ pid: 70, ...(z.okna.find((x) => x.id === id) ?? { razred: "", naslov: "", pid: 0 }) }),
    xdotool: async (a: string[]) => {
      // xdotool 3.20160805 --class primerja samo razred (izmerjeno 26. 12. 2026); tu vrne vsa okna, zato mora razred preveriti Lina
      if (a[0] === "search") return z.okna.filter((x) => !(a.includes("--onlyvisible") && x.skrito)).map((x) => x.id).join("\n");
      if (a[0] === "getactivewindow") return o.aktivno ?? "7";
      if (a[0] === "key") (z.enter.push(a.at(-1)!), (z.stanje = o.poEnter ?? "zaupana"));
      return "";
    },
  } as unknown as OdvZaupanja["k"];
  // dve sekundi pred tipko: okno se zapre in njegov xid dobi drugo
  const cakaj = async (ms: number) => void (ms === 2000 && o.medCakanjem && (z.okna = z.okna.map((x) => ({ ...x, ...o.medCakanjem }))));
  const odv: OdvZaupanja = { k, cakaj, ustavljeno: async () => zaprto() === "ustavljeno", stanje: async () => o.medtem?.(++z.vprasanj) ?? z.stanje };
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
  // okno brez znanega procesa; isti xid ima tik pred tipko drug program, drug naslov ali drug proces
  assert.deepEqual((await tek({ potem: [{ id: "7", razred: "dev.zed.Zed", naslov: "stevec-1", pid: 0 }] })).enter, []);
  for (const medCakanjem of [{ razred: "gedit" }, { naslov: "drugo" }, { pid: 71 }]) assert.deepEqual(await tek({ medCakanjem }), { pripravljena: true, izid: false, enter: [] }, JSON.stringify(medCakanjem));
  // uporabnik se je odlocil med cakanjem (tik pred tipko)
  assert.deepEqual((await tek({ medtem: (n) => (n > 1 ? "omejena" : undefined) })).enter, []);
});

test("ime mape z locilom naslova: okno drugega projekta z istim imenom ustavi potrditev", async () => {
  for (const ime of ["klient - spletna", "Projekt — nov", "a, b"]) for (const naslov of [ime, `${ime} — main.py`, `drugo, ${ime}`]) {
    const { odv } = zaslon({ prej: [{ id: "3", razred: "dev.zed.Zed", naslov }] });
    assert.equal(await pripraviZaupanjeZed("/ni", `/ni/x/${ime}`, odv), null, naslov);
  }
});

test("kratko ime v imenu tuje datoteke potrditve ne ustavi; okno od prej, ki med cakanjem dobi isto ime, tipke ne dobi", async () => {
  const prej = (naslov: string) => ({ id: "3", razred: "dev.zed.Zed", naslov });
  for (const naslov of ["drugo — stevec-1.py", "moj-stevec-1", "stevec-12 — a.py"]) assert.deepEqual(await tek({ prej: [prej(naslov)] }), { pripravljena: true, izid: true, enter: ["Return"] }, naslov);
  for (const naslov of ["drugo, stevec-1", "stevec-1, drugo — a.py"]) assert.equal((await tek({ prej: [prej(naslov)] })).pripravljena, false, naslov);
  assert.deepEqual(await tek({ prej: [prej("drugo")], potem: [prej("stevec-1")], aktivno: "3" }), { pripravljena: true, izid: false, enter: [] });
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

test("nedostopno ni »ni«: baza, mapa .zed in nastavitve brez pravic pomenijo, da Lina ne ve", brezPravic, async () => {
  const dom = await realpath(await mkdtemp(path.join(tmpdir(), "lina-zaupanje-prav-")));
  const mapaBaze = path.join(dom, ".local/share/zed/db/0-stable");
  const nastavitve = path.join(dom, ".config/zed");
  const mapa = path.join(dom, "projekt");
  try {
    for (const m of [mapaBaze, nastavitve, path.join(mapa, ".zed")]) await mkdir(m, { recursive: true });
    const db = new DatabaseSync(path.join(mapaBaze, "db.sqlite"));
    db.exec("CREATE TABLE trusted_worktrees(absolute_path TEXT, host TEXT); CREATE TABLE restricted_worktrees(absolute_path TEXT, host TEXT)");
    db.close();
    assert.equal(await stanjeZaupanja(mapa, dom), "neznana");
    await writeFile(path.join(nastavitve, "settings.json"), '{ "session": { "trust_all_worktrees": true } }');
    await chmod(nastavitve, 0o000);
    assert.equal(await stanjeZaupanja(mapa, dom), null, "nastavitev ni mogoce prebrati");
    await chmod(mapaBaze, 0o000);
    assert.equal(await odprtaVZedu(mapa, dom), null);
    await assert.rejects(drugaMapaZImenom(mapa, dom), { code: "EACCES" });
    await assert.rejects(pogovorVBaziZeda(mapa, 0, dom), { code: "EACCES" });
    // .zed obstaja, a mapa ne pusti pogledati vanjo
    await chmod(mapa, 0o600);
    assert.equal(await pripraviZaupanjeZed("/ni", mapa, zaslon().odv), null);
    // prave poti mape ni mogoce ugotoviti (morda je povezava), baza pa je berljiva
    await chmod(mapaBaze, 0o700);
    const db2 = new DatabaseSync(path.join(mapaBaze, "db.sqlite"));
    db2.exec("CREATE TABLE kv_store(key TEXT, value TEXT); CREATE TABLE workspaces(paths TEXT, session_id TEXT)");
    db2.close();
    assert.equal(await odprtaVZedu(path.join(mapa, "pod"), dom), null);
    assert.equal(await pripraviZaupanjeZed("/ni", path.join(mapa, "pod"), zaslon().odv), null);
    await chmod(mapa, 0o700);
    assert.equal(await odprtaVZedu(path.join(mapa, "pod"), dom), false, "mape ni, vprasanje pa ima odgovor");
  } finally {
    for (const m of [mapaBaze, nastavitve, mapa]) await chmod(m, 0o700).catch(() => undefined);
    await rm(dom, { recursive: true, force: true });
  }
});

test("dom: zaupanje se bere iz podane domace mape; XDG_DATA_HOME velja samo za pravo", { skip: process.platform !== "linux" }, async () => {
  const dom = await realpath(await mkdtemp(path.join(tmpdir(), "lina-zaupanje-xdg-")));
  const imena = ["HOME", "XDG_DATA_HOME", "XDG_CONFIG_HOME"] as const;
  const prej = imena.map((i) => process.env[i]);
  try {
    const baza = async (podatki: string, zaupana: string) => {
      const m = path.join(podatki, "zed/db/0-stable");
      await mkdir(m, { recursive: true });
      const db = new DatabaseSync(path.join(m, "db.sqlite"));
      db.exec("CREATE TABLE trusted_worktrees(absolute_path TEXT, host TEXT); CREATE TABLE restricted_worktrees(absolute_path TEXT, host TEXT)");
      db.prepare("INSERT INTO trusted_worktrees VALUES (?, NULL)").run(zaupana);
      db.close();
    };
    await baza(path.join(dom, "a/.local/share"), MAPA);
    await baza(path.join(dom, "b/.local/share"), "/ni/drugo");
    const { odv } = zaslon();
    assert.equal(await pripraviZaupanjeZed("/ni", MAPA, { ...odv, stanje: undefined, dom: path.join(dom, "a") }), null);
    assert.ok(await pripraviZaupanjeZed("/ni", MAPA, { ...odv, stanje: undefined, dom: path.join(dom, "b") }));
    await baza(path.join(dom, "xdg"), "/ni/xdg");
    delete process.env.XDG_CONFIG_HOME;
    [process.env.HOME, process.env.XDG_DATA_HOME] = [path.join(dom, "b"), path.join(dom, "xdg")];
    assert.equal(await stanjeZaupanja("/ni/xdg"), "zaupana");
    assert.equal(await stanjeZaupanja(MAPA, path.join(dom, "a")), "zaupana");
  } finally {
    for (const [i, ime] of imena.entries()) if (prej[i] === undefined) delete process.env[ime];
      else process.env[ime] = prej[i];
    await rm(dom, { recursive: true, force: true });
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
