import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { closeSync, constants, openSync } from "node:fs";
import { chmod, lutimes, mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after, beforeEach } from "node:test";
import { kontekstUpravljanja, zaporednoMiska } from "./upravljanje-zaslona.server.ts";
import { odpriVZedu } from "./zed.server.ts";
import { cakajKonecNaloge, pripraviOkno, terminalVMapi, zapriKoKoncano, zapriVZedu, type OdvOkna } from "./zed-okno.server.ts";
import type { IzvajalecZaslona } from "./zaslon-naprave.server.ts";

const MAPA = "/ni/Lina-naloge/stevec-1";
const ZED = "dev.zed.Zed";
type Okno = { razred: string; naslov: string; pid: number };
const LASTNIKOVO: Okno = { razred: ZED, naslov: "safeer", pid: 70 };
const NASE: Okno = { razred: ZED, naslov: "stevec-1", pid: 70 };
const DRUGO: Okno = { razred: "firefox", naslov: "stevec-1", pid: 9 };

const korenine: string[] = [];
const vsiKlici: string[][] = [];
let root = "";
beforeEach(async () => void korenine.push((root = await realpath(await mkdtemp(path.join(tmpdir(), "lina-okno-"))))));
after(async () => {
  for (const m of korenine) await rm(m, { recursive: true, force: true });
  // xdotool 3.20160805: windowclose in windowkill okno unicita (Zed ne shrani); Lina ga sme zapreti samo prek wmctrl -ic
  assert.ok(vsiKlici.some((k) => k[0] === "wmctrl"));
  for (const k of vsiKlici) {
    assert.doesNotMatch(k.join(" "), /windowclose|windowkill|windowquit|windowunmap|\bkill\b|pkill|xkill/);
    if (k[0] === "wmctrl") assert.deepEqual([k.length, k[1]], [3, "-ic"]);
  }
});

/** Lazno namizje pod pravim kontekstom upravljanja: vrata berejo nastavitve iz zacasne mape, programi so lazni. */
function namizje() {
  const n = {
    okna: new Map<string, Okno>([["1", DRUGO], ["3", LASTNIKOVO]]),
    aktivno: "1" as string | null,
    /** odgovor busctl; null = vodila ali metode ni */
    miruje: null as string | null,
    brez: [] as string[],
    iskanjeDela: true,
    wmctrl: (id: string) => void n.okna.delete(id),
    klici: [] as string[][],
    cakanj: [] as number[],
    poCakanju: (_n: number) => undefined as void,
  };
  const izvedi: IzvajalecZaslona = async (program, args) => {
    const ime = path.basename(program);
    n.klici.push([ime, ...args]);
    vsiKlici.push([ime, ...args]);
    const out = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    const ni = () => Promise.reject(new Error("izhod 1"));
    if (ime === "xdotool" && args[0] === "search") {
      if (!n.iskanjeDela) return ni();
      // xdotool 3.20160805 --class primerja samo razred (izmerjeno); preizkus vrne vec, ker mora razred preveriti Lina. Brez zadetka je napaka
      const id = [...n.okna].filter(([, o]) => args[1] !== "--class" || o.razred === ZED || o.razred === "drug-razred").map(([x]) => x);
      return id.length ? out(id.join("\n")) : ni();
    }
    if (ime === "xdotool" && args[0] === "getactivewindow") return n.aktivno === null ? ni() : out(`${n.aktivno}\n`);
    const o = n.okna.get(ime === "xprop" ? args[1]! : args.at(-1)!);
    if (ime === "xdotool" && args[0] === "getwindowpid") return o ? out(`${o.pid}\n`) : ni();
    if (ime === "xdotool" && args[0] === "getwindowname") return o ? out(`${o.naslov}\n`) : ni();
    if (ime === "xprop") return o ? out(`WM_CLASS(STRING) = "${ZED}", "${o.razred}"\n`) : ni();
    if (ime === "busctl") return n.miruje === null ? ni() : out(`${n.miruje}\n`);
    if (ime === "wmctrl") return n.wmctrl(args[1]!), out("");
    return ni();
  };
  const k = (okolje: NodeJS.ProcessEnv = { DISPLAY: ":99", HOME: "/ni" }) => kontekstUpravljanja(root, { izvedi, okolje, windows: false, najdi: (ime) => (n.brez.includes(ime) ? null : `/lazno/${ime}`) });
  const odv: OdvOkna = { k: k(), agentDela: async () => false, terminal: async () => false, drugaMapa: async () => false, cakaj: async (ms) => { n.poCakanju(n.cakanj.push(ms)); } };
  const zaprta = () => n.klici.filter((c) => c[0] === "wmctrl").map((c) => c[2]);
  return { n, k, odv, zaprta };
}
type Namizje = ReturnType<typeof namizje>;
/** Kot odpriVZedu: posnetek, zagon (okno 7 se pojavi), iskanje. Vrne, ali si je Lina okno zapomnila. */
async function odpri(s: Namizje, nova: Array<[string, Okno]> = [["7", NASE]], mapa = MAPA): Promise<boolean> {
  const zapomni = await pripraviOkno(root, mapa, s.odv);
  for (const [id, o] of nova) s.n.okna.set(id, o);
  const izid = zapomni ? await zapomni() : false;
  s.n.cakanj.length = 0;
  return izid;
}

test("Lina zapre okno, ki ga je odprla, vljudno in samo enkrat; lastnikovih oken se ne dotakne", async () => {
  const s = namizje();
  assert.equal(await zapriVZedu(MAPA, s.odv), "ni"); // nicesar ni odprla
  assert.equal(await odpri(s), true);
  assert.equal(await zapriVZedu(MAPA, s.odv), "zaprto");
  assert.deepEqual(s.zaprta(), ["7"]);
  assert.deepEqual([...s.n.okna.keys()], ["1", "3"]);
  // zapis je porabljen: isti xid, ki ga pozneje dobi drugo okno, ni vec njen
  s.n.okna.set("7", NASE);
  assert.equal(await zapriVZedu(MAPA, s.odv), "ni");
  assert.deepEqual(s.zaprta(), ["7"]);
});

test("ime mape, ki spominja na zasebno ali Linino okno, zapiranja ne ustavi", async () => {
  for (const ime of ["lina-0265", "safeer-browser", "mail-streznik"]) {
    const s = namizje();
    assert.equal(await odpri(s, [["7", { ...NASE, naslov: ime }]], `/ni/${ime}`), true, ime);
    assert.equal(await zapriVZedu(`/ni/${ime}`, s.odv), "zaprto", ime);
  }
});

test("okno v zapisu: samo novo, z natancnim naslovom, razredom in procesom; dve mozni okni = nobeno", async () => {
  const primeri: Array<[string, Array<[string, Okno]>, boolean]> = [
    ["novo okno ob pomoznem", [["8", { ...NASE, naslov: "Zed" }], ["7", NASE]], true],
    ["naslov z datoteko", [["7", { ...NASE, naslov: "stevec-1 — main.py" }]], false],
    ["podobno ime", [["7", { ...NASE, naslov: "stevec-10" }]], false],
    ["razred samo podoben", [["7", { ...NASE, razred: "drug-razred" }]], false],
    ["brez procesa", [["7", { ...NASE, pid: 0 }]], false],
    ["dve novi", [["7", NASE], ["8", NASE]], false],
    ["okna ni", [], false],
  ];
  for (const [ime, nova, izid] of primeri) {
    const s = namizje();
    assert.equal(await odpri(s, nova), izid, ime);
    assert.equal(await zapriVZedu(MAPA, s.odv), izid ? "zaprto" : "ni", ime);
    assert.deepEqual(s.zaprta(), izid ? ["7"] : [], ime);
  }
  // lastnikovo okno iste mape je bilo odprto ze prej: ostane, zapre se samo novo
  const s = namizje();
  s.n.okna.set("5", NASE);
  assert.equal(await odpri(s), true);
  assert.equal(await zapriVZedu(MAPA, s.odv), "zaprto");
  assert.deepEqual(s.zaprta(), ["7"]);
});

test("drugo enako okno pride pol sekunde za prvim: Lina si ne zapomni nobenega", async () => {
  const s = namizje();
  s.n.poCakanju = (n) => void (n === 2 && s.n.okna.set("8", NASE));
  assert.equal(await odpri(s), false);
  assert.equal(await zapriVZedu(MAPA, s.odv), "ni");
});

test("druga odprta mapa z istim imenom: naslov oken ne loci, zato si Lina okna ne zapomni", async () => {
  for (const drugaMapa of [async () => true, async () => { throw new Error("baza"); }]) {
    const s = namizje();
    const vprasane: string[] = [];
    s.odv.drugaMapa = async (m) => (vprasane.push(m), drugaMapa());
    assert.equal(await odpri(s), false);
    assert.deepEqual(vprasane, [MAPA]);
    assert.equal(await zapriVZedu(MAPA, s.odv), "ni");
    assert.deepEqual(s.zaprta(), []);
  }
});

test("nova naloga se prijavi, medtem ko drugo zapiranje se caka na lastnika: okno ostane do njenega konca", async () => {
  const s = namizje();
  await odpri(s);
  s.n.aktivno = "7";
  // brez ure: b caka na vratih, dokler se a ne konca in se c ne prijavi
  let odpriVrata = () => {};
  const vrata = new Promise<void>((r) => void (odpriVrata = r));
  let b!: Promise<string>;
  await new Promise<void>((caka) => void (b = zapriKoKoncano(MAPA, Promise.resolve(), { ...s.odv, cakaj: () => (caka(), vrata) })));
  assert.equal(await zapriKoKoncano(MAPA, Promise.resolve(), { ...s.odv, cakaj: async () => {} }), "pusceno");
  let koncaj = () => {};
  let c!: Promise<string>;
  // konec naloge c se zacne cakati sele, ko je naloga ze prijavljena
  await new Promise<void>((prijavljena) => void (c = zapriKoKoncano(MAPA, { catch: () => ({ then: (r: () => void) => ((koncaj = r), prijavljena()) }) } as unknown as Promise<void>, s.odv)));
  s.n.aktivno = "1";
  odpriVrata();
  assert.equal(await b, "pusceno");
  assert.deepEqual(s.zaprta(), []);
  koncaj();
  assert.equal(await c, "zaprto");
});

test("iskanje okna traja najvec 20 s po pol sekunde", async () => {
  const s = namizje();
  let cakanj: number[] = [];
  s.n.poCakanju = () => void (cakanj = [...s.n.cakanj]);
  await odpri(s, []);
  assert.deepEqual([cakanj.length, new Set(cakanj)], [40, new Set([500])]);
});

test("brez zanesljivega posnetka pred zagonom, brez zaslona X11 ali brez dovoljenja za opazovanje si Lina okna ne zapomni", async () => {
  const s = namizje();
  s.n.iskanjeDela = false;
  assert.equal(await pripraviOkno(root, MAPA, s.odv), null);
  s.n.iskanjeDela = true;
  assert.ok(await pripraviOkno(root, MAPA, s.odv));
  assert.equal(await pripraviOkno(root, MAPA, { ...s.odv, k: s.k({ DISPLAY: ":99", WAYLAND_DISPLAY: "wayland-0" }) }), null);
  await writeFile(path.join(root, "zaslon-nastavitve.json"), '{"stopnja":"nikoli"}');
  s.n.klici.length = 0;
  assert.equal(await pripraviOkno(root, MAPA, s.odv), null);
  assert.deepEqual(s.n.klici, []); // naslovov oken sploh ne bere
});

test("naloga se konca, preden je okno najdeno: Lina pocaka na iskanje in okno zapre", async () => {
  const s = namizje();
  const zapomni = (await pripraviOkno(root, MAPA, s.odv))!;
  s.n.okna.set("7", NASE);
  void zapomni();
  assert.equal(await zapriVZedu(MAPA, s.odv), "zaprto");
});

test("napaka pri iskanju ni neobravnavana zavrnitev in ne pusti zapisa", async () => {
  const s = namizje();
  const zapomni = (await pripraviOkno(root, MAPA, { ...s.odv, cakaj: async () => { throw new Error("x"); } }))!;
  assert.equal(await zapomni(), false);
  assert.equal(await zapriVZedu(MAPA, s.odv), "ni");
});

test("okno, ki ga lastnik uporablja ali ni vec isto, ostane", async () => {
  const primeri: Array<[string, (s: Namizje) => void]> = [
    ["odprta datoteka", (s) => s.n.okna.set("7", { ...NASE, naslov: "stevec-1 — main.py" })],
    ["drug proces", (s) => s.n.okna.set("7", { ...NASE, pid: 71 })],
    ["drug razred", (s) => s.n.okna.set("7", { ...NASE, razred: "firefox" })],
    ["tece agent", (s) => void (s.odv.agentDela = async () => true)],
    ["odprt terminal", (s) => void (s.odv.terminal = async (pid, m) => pid === 70 && m === MAPA)],
    ["procesov ni mogoce prebrati", (s) => void (s.odv.terminal = async () => { throw new Error("x"); })],
    ["stanja agenta ni mogoce prebrati", (s) => void (s.odv.agentDela = async () => { throw new Error("x"); })],
    ["ni wmctrl", (s) => void s.n.brez.push("wmctrl")],
    ["xdotool ne odgovori", (s) => void (s.n.iskanjeDela = false)],
  ];
  for (const [ime, spremeni] of primeri) {
    const s = namizje();
    assert.equal(await odpri(s), true, ime);
    spremeni(s);
    assert.equal(await zapriVZedu(MAPA, s.odv), "pusceno", ime);
    assert.deepEqual([s.zaprta(), s.n.cakanj], [[], []], ime);
    // odtlej je okno lastnikovo: tudi ko je spet videti neuporabljeno, ga poznejsi klic ne zapre
    s.n.okna.set("7", NASE);
    s.n.brez.length = 0;
    s.n.iskanjeDela = true;
    assert.equal(await zapriVZedu(MAPA, { ...s.odv, agentDela: async () => false, terminal: async () => false }), "ni", ime);
  }
  // lastnik ga je zaprl sam
  const s = namizje();
  await odpri(s);
  s.n.okna.delete("7");
  assert.equal(await zapriVZedu(MAPA, s.odv), "ni");
  assert.deepEqual(s.zaprta(), []);
});

test("zaprta vrata: stikali, nacin dry-run in ozadje, »Ustavi vse«, Wayland; zaklenjen zaslon lastnega okna ne zadrzi", async () => {
  const vrata: Array<[string, string, string]> = [
    ["upravljanje izklopljeno", "upravljanje-zaslona.json", '{"vklopljen":false}'],
    ["dry-run", "upravljanje-zaslona.json", '{"vklopljen":true,"nacin":"dry-run"}'],
    ["ozadje", "upravljanje-zaslona.json", '{"vklopljen":true,"nacin":"ozadje"}'],
    ["opazovanje nikoli", "zaslon-nastavitve.json", '{"stopnja":"nikoli"}'],
    ["ustavi vse", "avtonomija.json", "pokvarjeno"],
  ];
  for (const [ime, datoteka, vsebina] of vrata) {
    const s = namizje();
    await odpri(s);
    await writeFile(path.join(root, datoteka), vsebina);
    assert.equal(await zapriVZedu(MAPA, s.odv), "pusceno", ime);
    assert.deepEqual(s.zaprta(), [], ime);
    await rm(path.join(root, datoteka));
  }
  const s = namizje();
  await odpri(s);
  assert.equal(await zapriVZedu(MAPA, { ...s.odv, k: s.k({ DISPLAY: ":99", XDG_SESSION_TYPE: "wayland" }) }), "pusceno");
  s.n.okna.delete("7");
  await odpri(s);
  // narocilo s telefona: racunalnik je zaklenjen, okno se vseeno zapre
  assert.equal(await zapriVZedu(MAPA, { ...s.odv, k: { ...s.k(), zaklep: async () => "zaklenjen" } }), "zaprto");
});

test("aktivno okno pocaka: znova vsakih 30 s, zapre se, ko lastnik preklopi drugam", async () => {
  const s = namizje();
  await odpri(s);
  s.n.aktivno = "7";
  s.n.poCakanju = (n) => void (n === 3 && (s.n.aktivno = "1"));
  assert.equal(await zapriVZedu(MAPA, s.odv), "zaprto");
  assert.deepEqual(s.n.cakanj, [30_000, 30_000, 30_000, 500]);
});

test("med cakanjem na aktivno okno Lina isto mapo odpre znova: zapre staro, zapis novega ostane", async () => {
  const s = namizje();
  await odpri(s);
  s.n.aktivno = "7";
  let znova: Promise<boolean> | null = null;
  s.n.poCakanju = () => {
    s.n.poCakanju = () => undefined;
    znova = odpri(s, [["8", NASE]]).then((najdeno) => ((s.n.aktivno = "1"), najdeno));
  };
  assert.equal(await zapriVZedu(MAPA, s.odv), "zaprto");
  assert.equal(await znova, true);
  assert.equal(await zapriVZedu(MAPA, s.odv), "zaprto");
  assert.deepEqual(s.zaprta(), ["7", "8"]);
});

test("zapiranje pocaka, da Lina konca drugo dejanje na zaslonu", async () => {
  const s = namizje();
  await odpri(s);
  let koncaj = () => undefined as void;
  void zaporednoMiska(() => new Promise<void>((r) => void (koncaj = r)));
  const izid = zapriVZedu(MAPA, s.odv);
  assert.equal(await Promise.race([izid, new Promise((r) => setTimeout(r, 100, "caka"))]), "caka");
  assert.deepEqual(s.zaprta(), []);
  koncaj();
  assert.equal(await izid, "zaprto");
});

test("med cakanjem se vse preveri znova: odprta datoteka okno obdrzi", async () => {
  const s = namizje();
  await odpri(s);
  s.n.aktivno = "7";
  s.n.poCakanju = () => void ((s.n.aktivno = "1"), s.n.okna.set("7", { ...NASE, naslov: "stevec-1 — main.py" }));
  assert.equal(await zapriVZedu(MAPA, s.odv), "pusceno");
  assert.deepEqual(s.zaprta(), []);
});

test("aktivno okno ostane po 30 min; zapre se samo ob izmerjenih vsaj 2 min brez miske in tipkovnice", async () => {
  // null in neveljaven odgovor: mirovanja ni mogoce izmeriti
  for (const miruje of [null, "t 119999", "s \"300000\"", "t"]) for (const aktivno of ["7", null, "napaka"]) {
    const s = namizje();
    await odpri(s);
    Object.assign(s.n, { aktivno, miruje });
    assert.equal(await zapriVZedu(MAPA, s.odv), "pusceno", `${miruje} ${aktivno}`);
    assert.deepEqual([s.zaprta(), s.n.cakanj.length, new Set(s.n.cakanj)], [[], 60, new Set([30_000])]);
  }
  const s = namizje();
  await odpri(s);
  Object.assign(s.n, { aktivno: "7", miruje: "t 120000" });
  assert.equal(await zapriVZedu(MAPA, s.odv), "zaprto");
  assert.deepEqual(s.n.klici.find((c) => c[0] === "busctl")?.slice(-4), ["org.cinnamon.Muffin.IdleMonitor", "/org/cinnamon/Muffin/IdleMonitor/Core", "org.cinnamon.Muffin.IdleMonitor", "GetIdletime"]);
  assert.ok(s.n.klici.find((c) => c[0] === "busctl")?.includes("--auto-start=no"));
});

test("okno se na zahtevo ne zapre: Lina ne stopnjuje in ne trdi, da je zaprto", async () => {
  for (const wmctrl of [() => undefined, () => { throw new Error("izhod 1"); }]) {
    const s = namizje();
    await odpri(s);
    s.n.wmctrl = wmctrl;
    assert.equal(await zapriVZedu(MAPA, s.odv), "pusceno");
    assert.deepEqual([s.zaprta(), s.n.cakanj.length], [["7"], 10]);
  }
  // po zahtevi xdotool ne odgovori: izida ne poznamo
  const s = namizje();
  await odpri(s);
  s.n.wmctrl = () => void (s.n.iskanjeDela = false);
  assert.equal(await zapriVZedu(MAPA, s.odv), "pusceno");
  // okno se zapira pocasi
  const p = namizje();
  await odpri(p);
  p.n.wmctrl = () => undefined;
  p.n.poCakanju = (n) => void (n === 4 && p.n.okna.delete("7"));
  assert.equal(await zapriVZedu(MAPA, p.odv), "zaprto");
});

test("pogovor z drugim agentom v Zedovi bazi okno obdrzi; vprasa za to mapo in cas odprtja, neberljiva baza velja za pogovor", async () => {
  const prej = Date.now();
  for (const [vBazi, izid] of [[async () => true, "pusceno"], [async () => { throw new Error("x"); }, "pusceno"], [async () => false, "zaprto"]] as const) {
    const s = namizje();
    await odpri(s);
    const vprasano: Array<[string, number]> = [];
    assert.equal(await zapriVZedu(MAPA, { ...s.odv, agentDela: undefined, pogovorVBazi: async (m, od) => (vprasano.push([m, od]), vBazi()) }), izid);
    assert.equal(vprasano[0]![0], MAPA);
    // dve sekundi zadrzka: ura datotek zaostaja za Date.now()
    assert.ok(vprasano[0]![1] >= prej - 2_001 && vprasano[0]![1] <= Date.now() - 2_000);
  }
});

test("pogovor z agentom Lina v tej mapi po odprtju okna: okno ostane; stari in tuji pogovori ne motijo", async () => {
  const delo = path.join(root, "zed-delo");
  const tek = async (datoteke: Record<string, { vsebina: string; zamik: number }>) => {
    const s = namizje();
    await odpri(s);
    await rm(delo, { recursive: true, force: true });
    await mkdir(delo);
    for (const [ime, d] of Object.entries(datoteke)) {
      await writeFile(path.join(delo, ime), d.vsebina);
      const cas = new Date(Date.now() + d.zamik);
      await utimes(path.join(delo, ime), cas, cas);
    }
    return zapriVZedu(MAPA, { ...s.odv, agentDela: undefined, pogovorVBazi: async () => false });
  };
  const seja = (cwd: string, stanje = "dela", id = "lina-a") => JSON.stringify({ v: 1, id, cwd, naloga: "n", korak: "k", stanje, zacetek: 1, utrip: 1, pid: 1 });
  assert.equal(await tek({}), "zaprto");
  assert.equal(await tek({ "lina-a.json": { vsebina: seja(MAPA), zamik: 5_000 } }), "pusceno");
  assert.equal(await tek({ "lina-a.json": { vsebina: seja(MAPA, "konec"), zamik: 5_000 } }), "pusceno");
  assert.equal(await tek({ "lina-a.json": { vsebina: seja(MAPA), zamik: -60_000 } }), "zaprto");
  // tik po odprtju; ura datotek je malo za uro procesa
  assert.equal(await tek({ "lina-a.json": { vsebina: seja(MAPA), zamik: -1_000 } }), "pusceno");
  assert.equal(await tek({ "lina-a.json": { vsebina: seja("/ni/drugo"), zamik: 5_000 } }), "zaprto");
  assert.equal(await tek({ "lina-a.json": { vsebina: seja("/ni/drugo"), zamik: 5_000 }, "lina-b.json": { vsebina: seja(MAPA, "dela", "lina-b"), zamik: 5_000 } }), "pusceno");
  // neberljiv svez zapis: lahko je lastnikov pogovor
  for (const vsebina of ["null", "{", seja("/ni/drugo", "dela", "lina-tuj")]) assert.equal(await tek({ "lina-a.json": { vsebina, zamik: 5_000 } }), "pusceno", vsebina);
  assert.equal(await tek({ "a.tmp": { vsebina: "{", zamik: 5_000 } }), "zaprto");
  // mape ni = pogovora se ni bilo; mape ni mogoce prebrati = ne vemo
  const s = namizje();
  await odpri(s);
  await rm(delo, { recursive: true });
  await writeFile(delo, "ni mapa");
  assert.equal(await zapriVZedu(MAPA, { ...s.odv, agentDela: undefined, pogovorVBazi: async () => false }), "pusceno");
  await rm(delo);
  s.n.okna.delete("7");
  await odpri(s);
  assert.equal(await zapriVZedu(MAPA, { ...s.odv, agentDela: undefined, pogovorVBazi: async () => false }), "zaprto");
});

test("povezava na cev ali tujo datoteko v zed-delo: branje ne obstane in povezavi ne sledi, okno ostane", { skip: process.platform === "win32" }, async (t) => {
  const delo = path.join(root, "zed-delo");
  const cev = path.join(root, "cev");
  const tuja = path.join(root, "tuja.json");
  await mkdir(delo);
  execFileSync("mkfifo", [cev]);
  // ce bi branje na cevi obstalo, ga pisec sprosti, sicer se proces preizkusa ne bi koncal
  t.after(() => closeSync(openSync(cev, constants.O_RDWR | constants.O_NONBLOCK)));
  await writeFile(tuja, JSON.stringify({ v: 1, id: "lina-a", cwd: "/ni/drugo", naloga: "n", korak: "k", stanje: "dela", zacetek: 1, utrip: 1, pid: 1 }));
  // sveza je povezava, ne njen cilj
  await utimes(tuja, 1, 1);
  for (const cilj of [cev, tuja]) {
    const s = namizje();
    await odpri(s);
    const pot = path.join(delo, "lina-a.json");
    await symlink(cilj, pot);
    const cas = new Date(Date.now() + 5_000);
    await lutimes(pot, cas, cas);
    const izid = zapriVZedu(MAPA, { ...s.odv, agentDela: undefined, pogovorVBazi: async () => false });
    assert.equal(await Promise.race([izid, new Promise((r) => void setTimeout(r, 5_000, "obstalo").unref())]), "pusceno", cilj);
    await rm(pot);
  }
});

test("nedostopna mapa: Lina okna ne isce in ne zapre, ker ne ve, za katero mapo gre", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async (t) => {
  const zaprta = path.join(root, "zaprta");
  await mkdir(zaprta);
  await chmod(zaprta, 0o000);
  t.after(() => chmod(zaprta, 0o700));
  const s = namizje();
  assert.equal(await pripraviOkno(root, path.join(zaprta, "stevec-1"), s.odv), null);
  assert.equal(await zapriVZedu(path.join(zaprta, "stevec-1"), s.odv), "pusceno");
  // svez pogovor v mapi, ki je ni mogoce razresiti: lahko je povezava na to mapo
  await odpri(s);
  await mkdir(path.join(root, "zed-delo"));
  await writeFile(path.join(root, "zed-delo", "lina-a.json"), JSON.stringify({ v: 1, id: "lina-a", cwd: path.join(zaprta, "x"), naloga: "n", korak: "k", stanje: "dela", zacetek: 1, utrip: 1, pid: 1 }));
  assert.equal(await zapriVZedu(MAPA, { ...s.odv, agentDela: undefined, pogovorVBazi: async () => false }), "pusceno");
});

test("Zedova baza se bere iz domace mape, s katero je bil Zed odprt, tudi ob zapiranju", async () => {
  const mapaBaze = path.join(root, "dom/.local/share/zed/db/0-stable");
  await mkdir(mapaBaze, { recursive: true });
  const db = new DatabaseSync(path.join(mapaBaze, "db.sqlite"));
  db.exec("CREATE TABLE kv_store(key TEXT, value TEXT); INSERT INTO kv_store VALUES ('session_id', 's'); CREATE TABLE workspaces(paths TEXT, session_id TEXT); INSERT INTO workspaces VALUES ('/ni/druga/stevec-1', 's')");
  db.exec("CREATE TABLE sidebar_threads(folder_paths TEXT, created_at TEXT, interacted_at TEXT)");
  const dom = path.join(root, "dom");
  const s = namizje();
  Object.assign(s.odv, { dom, drugaMapa: undefined });
  assert.equal(await odpri(s), false, "druga mapa z istim imenom je odprta");
  db.exec("DELETE FROM workspaces");
  for (const [mapa, izid] of [["/ni/drugo", "zaprto"], [MAPA, "pusceno"]] as const) {
    s.n.okna.delete("7");
    assert.equal(await odpri(s), true);
    db.prepare("INSERT INTO sidebar_threads VALUES (?, '2999-01-01', '2999-01-01')").run(mapa);
    // klicatelj ob zapiranju doma ne pozna vec
    assert.equal(await zapriVZedu(MAPA, { ...s.odv, dom: undefined, agentDela: undefined }), izid, mapa);
  }
  db.close();
});

test("mapa prek simbolne povezave: naslov in pogovor sta po pravi poti", async () => {
  const prava = path.join(root, "prava");
  const povezava = path.join(root, "povezava");
  await mkdir(prava);
  await symlink(prava, povezava);
  const s = namizje();
  assert.equal(await odpri(s, [["7", { ...NASE, naslov: "prava" }]], povezava), true);
  await mkdir(path.join(root, "zed-delo"));
  const seja = path.join(root, "zed-delo", "lina-a.json");
  await writeFile(seja, JSON.stringify({ v: 1, id: "lina-a", cwd: povezava, naloga: "n", korak: "k", stanje: "dela", zacetek: 1, utrip: 1, pid: 1 }));
  await utimes(seja, new Date(Date.now() + 5_000), new Date(Date.now() + 5_000));
  assert.equal(await zapriVZedu(povezava, { ...s.odv, agentDela: undefined, pogovorVBazi: async () => false }), "pusceno");
  await rm(seja);
  s.n.okna.delete("7");
  await odpri(s, [["7", { ...NASE, naslov: "prava" }]], povezava);
  assert.equal(await zapriVZedu(prava, { ...s.odv, agentDela: undefined, pogovorVBazi: async () => false }), "zaprto");
});

test("zapriKoKoncano: po uspehu in po napaki, prej ne; nikoli ne vrze", async () => {
  for (const konec of ["uspeh", "napaka"]) {
    const s = namizje();
    await odpri(s);
    let koncaj = () => undefined as void;
    const naloga = new Promise<void>((da, ne) => void (koncaj = () => (konec === "uspeh" ? da() : ne(new Error("x")))));
    const izid = zapriKoKoncano(MAPA, naloga, s.odv);
    assert.equal(await Promise.race([izid, new Promise((r) => setTimeout(r, 100, "caka"))]), "caka", konec);
    koncaj();
    assert.equal(await izid, "zaprto", konec);
  }
});

test("dve nalogi v isti mapi: vsaka zapre samo okno, ki ga je odprla sama", async () => {
  const s = namizje();
  let koncajPrvo = () => {};
  let koncajDrugo = () => {};
  const konecPrve = new Promise<void>((r) => (koncajPrvo = r));
  const konecDruge = new Promise<void>((r) => (koncajDrugo = r));
  await odpri(s);
  const prva = zapriKoKoncano(MAPA, konecPrve, s.odv);
  await odpri(s, [["8", NASE]]);
  const druga = zapriKoKoncano(MAPA, konecDruge, s.odv);
  koncajPrvo();
  assert.equal(await prva, "zaprto");
  assert.deepEqual(s.zaprta(), ["7"]);
  koncajDrugo();
  assert.equal(await druga, "zaprto");
  assert.deepEqual(s.zaprta(), ["7", "8"]);
});

test("dve nalogi si delita okno: zapre ga zadnja, tudi ce prva ze caka na lastnika", async () => {
  for (const aktivno of ["1", "7"]) {
    const s = namizje();
    await odpri(s);
    s.n.aktivno = aktivno;
    let koncajDrugo = () => {};
    const konecDruge = new Promise<void>((r) => (koncajDrugo = r));
    let druga: Promise<string> | null = null;
    const zacni = () => void (druga ??= zapriKoKoncano(MAPA, konecDruge, s.odv));
    if (aktivno === "1") zacni();
    s.odv.cakaj = async () => {
      zacni();
      await new Promise((r) => setTimeout(r, 20));
      s.n.aktivno = "1";
    };
    assert.equal(await zapriKoKoncano(MAPA, new Promise((r) => setTimeout(r, 5)), s.odv), "pusceno", aktivno);
    assert.deepEqual(s.zaprta(), [], aktivno);
    // tretja se pridruzi, ko je prva ze koncana
    let koncajTretjo = () => {};
    const tretja = zapriKoKoncano(MAPA, new Promise<void>((r) => (koncajTretjo = r)), s.odv);
    await new Promise((r) => setTimeout(r, 20));
    koncajDrugo();
    assert.equal(await druga, "pusceno", aktivno);
    koncajTretjo();
    assert.equal(await tretja, "zaprto", aktivno);
    assert.deepEqual(s.zaprta(), ["7"], aktivno);
    assert.equal(await zapriVZedu(MAPA, s.odv), "ni", aktivno);
  }
});

test("terminal v mapi: samo otrok Zeda s tty in delovno mapo v mapi; neberljiva mapa procesa velja za odprto", async () => {
  const proc = path.join(root, "proc");
  const tek = async (procesi: Record<string, { stat: string; cwd?: string }>) => {
    await rm(proc, { recursive: true, force: true });
    await mkdir(path.join(proc, "sys"), { recursive: true });
    for (const [pid, p] of Object.entries(procesi)) {
      await mkdir(path.join(proc, pid));
      await writeFile(path.join(proc, pid, "stat"), p.stat);
      if (p.cwd) await symlink(p.cwd, path.join(proc, pid, "cwd"));
    }
    return terminalVMapi(70, MAPA, proc);
  };
  const lupina = "9 (moj (ba) sh) S 70 9 9 34817 9 0";
  assert.equal(await tek({ 9: { stat: lupina, cwd: MAPA } }), true);
  assert.equal(await tek({ 9: { stat: lupina, cwd: `${MAPA}/src` } }), true);
  assert.equal(await tek({ 9: { stat: lupina } }), true);
  assert.equal(await tek({ 9: { stat: lupina, cwd: `${MAPA}0` } }), false);
  assert.equal(await tek({ 9: { stat: lupina.replace("70", "71"), cwd: MAPA } }), false);
  assert.equal(await tek({ 9: { stat: lupina.replace("34817", "0"), cwd: MAPA } }), false, "streznik jezika nima terminala");
  await assert.rejects(terminalVMapi(70, MAPA, path.join(root, "ni")));
});

test("cakajKonecNaloge: vsakih 15 s do koncne faze ali izbrisa, najvec 24 h; napaka branja ni konec", async () => {
  const tek = async (faze: Array<string | null | Error>) => {
    const cakanj: number[] = [];
    await cakajKonecNaloge(async () => {
      const f = faze[Math.min(cakanj.length, faze.length - 1)]!;
      if (f instanceof Error) throw f;
      return f;
    }, { cakaj: async (ms) => void cakanj.push(ms) });
    return cakanj;
  };
  for (const konec of ["koncano", "ustavljeno", "napaka", "narejeno", "ni-narejeno"]) assert.deepEqual(await tek(["tece", "caka-lastnika", new Error("branje"), konec]), [15_000, 15_000, 15_000], String(konec));
  // null je lahko tudi trenutna napaka branja: konec je sele dvakrat zapored
  assert.equal((await tek(["tece", null, "tece", null, null])).length, 4);
  // po 24 h se neha sprasevati, konca pa ni: okno nedokoncane naloge ostane
  let branj = 0;
  const brezKonca = cakajKonecNaloge(async () => (branj++, "tece"), { cakaj: async () => undefined }).then(() => "konec");
  assert.equal(await Promise.race([brezKonca, new Promise((r) => setTimeout(r, 500, "caka"))]), "caka");
  assert.equal(branj, (24 * 60 * 60) / 15);
});

test("cakanje v ozadju Line ne drzi pri zivljenju", async () => {
  const drzi = () => process.getActiveResourcesInfo().filter((x) => x === "Timeout").length;
  const prej = drzi();
  let branj = 0;
  void cakajKonecNaloge(async () => (branj++ ? "koncano" : "tece"));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([branj, drzi()], [1, prej]);
});

test("odpriVZedu: posnetek oken tik pred zagonom, iskanje samo po uspelem zagonu, samo na Linuxu z X11 in z mapo podatkov", async () => {
  const red: string[] = [];
  const o = { najdi: () => "/usr/bin/zeditor", zazeni: async () => (red.push("zagon"), true), okolje: { DISPLAY: ":0" } as NodeJS.ProcessEnv, platforma: "linux" as NodeJS.Platform, root, svezaMapa: true, pripraviZaupanje: async () => (red.push("zaupanje"), null), pripraviOkno: async (r: string, m: string) => (red.push(`posnetek ${r === root} ${m}`), async () => (red.push("iskanje"), true)) };
  const tek = async (sprememba: object, izid: boolean | null = true) => (assert.equal(await odpriVZedu(MAPA, { ...o, ...sprememba }), izid), red.splice(0));
  assert.deepEqual(await tek({}), ["zaupanje", `posnetek true ${MAPA}`, "zagon", "iskanje"]);
  assert.deepEqual(await tek({ zazeni: async () => false }, false), ["zaupanje", `posnetek true ${MAPA}`]);
  assert.deepEqual(await tek({ platforma: "darwin" }), ["zaupanje", "zagon"]);
  assert.deepEqual(await tek({ okolje: { WAYLAND_DISPLAY: "wayland-0" } }), ["zaupanje", "zagon"]);
  assert.deepEqual(await tek({ root: undefined }), ["zagon"]);
  // mapa, ki je ze odprta, ni v novem Lininem oknu; ce ni znano, se Zed ne odpre
  assert.deepEqual(await tek({ zeOdprta: async () => true }), ["zaupanje", "zagon"]);
  assert.deepEqual(await tek({ zeOdprta: async () => null }, null), ["zaupanje"]);
  // napaka posnetka odpiranja ne ustavi
  assert.deepEqual(await tek({ pripraviOkno: async () => { throw new Error("x"); } }), ["zaupanje", "zagon"]);
});
