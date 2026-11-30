/**
 * Naloga 68: zivi preizkusi upravljanja zaslona na pravem oknu GTK3 (scripts/preizkus/okno-atspi.py) prek pravega pomocnika
 * lina-atspi.py in xdotool. Tecejo SAMO prek scripts/preizkus/zaslon-xvfb.sh (lasten Xvfb, lastno vodilo seje in AT-SPI, lasten
 * XDG_RUNTIME_DIR in HOME); brez LINA_ZASLON_ZIVO=1 ali na lastnikovem zaslonu/vodilu se preskocijo. Tocke iz POROCILA-64, razdelek 6.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";
import type { IzidOrodja, OrodjeOrkestratorja } from "./orkestrator.ts";
import { orodjaUpravljanja, pozabiOknoNaloge } from "./upravljanje-zaslona.server.ts";

const okolje = process.env;
const ZIVO =
  okolje.LINA_ZASLON_ZIVO === "1" &&
  !!okolje.DISPLAY &&
  okolje.DISPLAY !== ":0" &&
  !!okolje.XDG_RUNTIME_DIR &&
  !okolje.XDG_RUNTIME_DIR.startsWith("/run/user") &&
  !(okolje.DBUS_SESSION_BUS_ADDRESS ?? "").includes("/run/user/");

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const OKNO_PY = path.join(KOREN, "scripts", "preizkus", "okno-atspi.py");
const otroci: ChildProcess[] = [];
let mapa = "";
let root = "";

const xd = (...a: string[]) => spawnSync("xdotool", a, { encoding: "utf8", timeout: 10_000 }).stdout.trim();
const pocakaj = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Izhodisce vsebine okna (xwininfo, kot orodje). */
const izhodisce = (id: string) => {
  const i = spawnSync("xwininfo", ["-id", id], { encoding: "utf8", timeout: 10_000 }).stdout;
  return { X: Number(/Absolute upper-left X:\s*(-?\d+)/.exec(i)![1]), Y: Number(/Absolute upper-left Y:\s*(-?\d+)/.exec(i)![1]) };
};

async function odpri(naslov: string, o: { vozlisc?: number; polozaj?: string; brezDostopnosti?: boolean; drugoOkno?: boolean; pin?: boolean } = {}) {
  const dnevnik = path.join(mapa, `${naslov}.jsonl`);
  const env = { ...process.env, ...(o.brezDostopnosti ? { NO_AT_BRIDGE: "1", GTK_A11Y: "none" } : {}) };
  const p = spawn("/usr/bin/python3", [OKNO_PY, "--dnevnik", dnevnik, "--trajanje", "240", "--naslov", naslov, "--polozaj", o.polozaj ?? "100,100", ...(o.vozlisc ? ["--vozlisc", String(o.vozlisc)] : []), ...(o.drugoOkno ? ["--drugo-okno"] : []), ...(o.pin ? ["--pin"] : [])], { env, stdio: "ignore" });
  otroci.push(p);
  const id = spawnSync("xdotool", ["search", "--sync", "--name", `^${naslov}$`], { encoding: "utf8", timeout: 30_000 }).stdout.trim().split("\n")[0]!;
  assert.match(id, /^\d+$/, `okno ${naslov} se ni odprlo`);
  await pocakaj(o.vozlisc ? 2500 : 800);
  return { p, id, dnevnik };
}

async function v_ospredje(id: string) {
  xd("windowactivate", "--sync", id);
  await pocakaj(400);
}

async function dogodki(dnevnik: string): Promise<Array<Record<string, unknown>>> {
  return (await readFile(dnevnik, "utf8")).split("\n").filter(Boolean).map((v) => JSON.parse(v) as Record<string, unknown>);
}

const tekst = (r: IzidOrodja) => ("ok" in r && r.ok ? r.rezultat : "napaka" in r ? r.napaka : JSON.stringify(r));
const k = (nalogaId: string, potrjeno = false) => ({ nalogaId, signal: AbortSignal.timeout(30_000), potrjeno });
const orodje = (t: OrodjeOrkestratorja[], ime: string) => t.find((x) => x.definicija.ime === ime)!;

/** okno_v_ospredju -> dovoli_okno (potrjeno) za nalogo. */
async function dovoli(t: OrodjeOrkestratorja[], nalogaId: string): Promise<string> {
  pozabiOknoNaloge(nalogaId);
  const o = tekst(await orodje(t, "okno_v_ospredju_racunalnika").izvedi({ namen: "katero okno" }, k(nalogaId)));
  const m = /id (\d+), aplikacija »(.*)«, naslov »(.*)«\./.exec(o);
  assert.ok(m, o);
  return tekst(await orodje(t, "dovoli_okno_racunalnika").izvedi({ okno: m[1], aplikacija: m[2], naslov: m[3], namen: "preizkus" }, k(nalogaId, true)));
}

async function najdi(t: OrodjeOrkestratorja[], nalogaId: string, ime: string, vloga?: string) {
  const r = tekst(await orodje(t, "najdi_v_oknu_racunalnika").izvedi({ ime, ...(vloga ? { vloga } : {}) }, k(nalogaId)));
  const m = /\[(.+?)\] "(.*?)" id=(\d+) \((-?\d+),(-?\d+),(\d+),(\d+)\)/.exec(r);
  assert.ok(m, r);
  return { vloga: m[1]!, ime: m[2]!, id: m[3]!, obseg: [Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7])] };
}

describe("naloga 68: zivo na Xvfb (izolirano vodilo)", { skip: ZIVO ? false : "samo prek scripts/preizkus/zaslon-xvfb.sh" }, () => {
  let t: OrodjeOrkestratorja[];
  before(async () => {
    mapa = await mkdtemp(path.join(okolje.HOME!, "n68-"));
    root = path.join(mapa, ".local", "share", "lina");
    await mkdir(root, { recursive: true });
    const wm = spawn("metacity", ["--replace"], { stdio: "ignore" });
    otroci.push(wm);
    await pocakaj(1500);
    t = orodjaUpravljanja(root);
  });
  after(async () => {
    for (const p of otroci.reverse()) if (p.exitCode === null && p.signalCode === null) p.kill("SIGTERM");
    await pocakaj(1500);
    // tocka 16: po teku ne ostane noben proces (okna, upravljalnik oken)
    for (const p of otroci) {
      if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL");
    }
    await pocakaj(300);
    assert.deepEqual(otroci.filter((p) => p.exitCode === null && p.signalCode === null).map((p) => p.pid), []);
  });

  it("tocka 1: gumb po imenu, vlogi in PID; dejanje zadene pravi gumb 9/9, brez miske", async () => {
    const a = await odpri("OKNO-ZIVO-A");
    await v_ospredje(a.id);
    assert.match(await dovoli(t, "o-000000000000a001"), /Dovoljeno okno: »OKNO-ZIVO-A«/);
    for (let i = 1; i <= 9; i++) {
      const g = await najdi(t, "o-000000000000a001", `Gumb ${i}`, "push button");
      const r = await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: g.id, vloga: g.vloga, ime: g.ime, dejanje: "klik", namen: "preizkus" }, k("o-000000000000a001", true));
      assert.match(tekst(r), /Klik na/, tekst(r));
    }
    await pocakaj(300);
    const d = await dogodki(a.dnevnik);
    assert.deepEqual(d.filter((x) => x.dogodek === "klik").map((x) => x.gumb), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(d.filter((x) => x.dogodek === "pritisk").length, 0, "nobenega pritiska miske");
  });

  it("tocka 2: klik na tocko sredisca gumba gre prek get_accessible_at_point (isti gumb, brez kazalca), z upravljalnikom oken", async () => {
    const n = "o-000000000000a001";
    const g = await najdi(t, n, "Gumb 5", "push button");
    const geo = izhodisce(xd("getactivewindow"));
    const x = g.obseg[0]! + Math.floor(g.obseg[2]! / 2) - Number(geo.X);
    const y = g.obseg[1]! + Math.floor(g.obseg[3]! / 2) - Number(geo.Y);
    const kaz = xd("getmouselocation");
    // neodvisna preverba lokacije: get_accessible_at_point na sredini obsega vrne isti gumb (brez kazalca)
    const e = tekst(await orodje(t, "element_na_tocki_okna").izvedi({ x, y }, k(n)));
    const m = /\[(.+?)\] "(.*?)" id=(\d+)/.exec(e);
    assert.ok(m && m[2] === "Gumb 5" && m[3] === g.id, e);
    const r = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: m[3], vloga: m[1], ime: m[2], dejanje: "klik", namen: "preizkus" }, k(n, true)));
    assert.match(r, /Klik na \[push button\] »Gumb 5«/, r);
    // v oknu z drevesom klik z misko na tocko ni dovoljen (lastnik bi potrdil samo tocko)
    assert.match(tekst(await orodje(t, "klik_v_oknu_racunalnika").izvedi({ x, y, namen: "preizkus" }, k(n, true))), /element_na_tocki_okna/);
    assert.equal(xd("getmouselocation"), kaz, "kazalec se ni premaknil");
    const d = await dogodki(path.join(mapa, "OKNO-ZIVO-A.jsonl"));
    assert.equal(d.filter((x) => x.dogodek === "klik").pop()?.gumb, 5);
    assert.equal(d.filter((x) => x.dogodek === "pritisk").length, 0);
  });

  it("tocka 3 in 4: vnos s sumniki natanko; geslo se ne vrne in vanj se ne pise", async () => {
    const n = "o-000000000000a001";
    const p = await najdi(t, n, "Polje");
    const besedilo = "Lina test čšž ČŠŽ 123 !?";
    const r = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: p.id, vloga: p.vloga, ime: p.ime, dejanje: "vnesi", besedilo, namen: "preizkus" }, k(n, true)));
    assert.match(r, /Vnos v/);
    assert.doesNotMatch(r, /razlikuje/);
    const d = await dogodki(path.join(mapa, "OKNO-ZIVO-A.jsonl"));
    assert.equal(d.filter((x) => x.dogodek === "besedilo").pop()?.besedilo, besedilo);
    const drevo = tekst(await orodje(t, "drevo_okna_racunalnika").izvedi({ namen: "preizkus", najvec: 300 }, k(n)));
    assert.doesNotMatch(drevo, /izmisljeno-geslo-68/);
    assert.match(drevo, /\[geslo\] "Geslo" id=\d+ .*\(vsebina skrita\)/);
    const id = /\[geslo\] "Geslo" id=(\d+)/.exec(drevo)![1]!;
    for (const vloga of ["geslo", "password text", "text"]) {
      const z = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id, vloga, ime: "Geslo", dejanje: "vnesi", besedilo: "x", namen: "preizkus" }, k(n, true)));
      assert.match(z, /Zavrnjeno|gesl/, `${vloga}: ${z}`);
    }
    assert.equal((await dogodki(path.join(mapa, "OKNO-ZIVO-A.jsonl"))).filter((x) => x.dogodek === "geslo-spremenjeno").length, 0);
    // polje ni vec prazno: brez zamenjaj zavrnjeno, z zamenjaj (lastnik vidi v potrditvi) zamenjano
    const z1 = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: p.id, vloga: p.vloga, ime: p.ime, dejanje: "vnesi", besedilo: "drugo", namen: "preizkus" }, k(n, true)));
    assert.match(z1, /polje ni prazno \(\d+ znakov\)/, z1);
    assert.match(tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: p.id, vloga: p.vloga, ime: p.ime, dejanje: "vnesi", besedilo: "drugo", zamenjaj: true, namen: "preizkus" }, k(n, true))), /Vnos v/);
    assert.equal((await dogodki(path.join(mapa, "OKNO-ZIVO-A.jsonl"))).filter((x) => x.dogodek === "besedilo").pop()?.besedilo, "drugo");
  });

  it("M5: polje z imenom »PIN koda« (vloga text) - vnos zavrnjen", async () => {
    const h = await odpri("OKNO-ZIVO-H", { pin: true, polozaj: "500,120" });
    await v_ospredje(h.id);
    const n = "o-000000000000a081";
    assert.match(await dovoli(t, n), /OKNO-ZIVO-H/);
    const pin = await najdi(t, n, "PIN koda");
    assert.equal(pin.vloga, "text");
    const z = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: pin.id, vloga: pin.vloga, ime: pin.ime, dejanje: "vnesi", besedilo: "1234", namen: "preizkus" }, k(n, true)));
    assert.match(z, /geslo ali koda/, z);
    assert.equal((await dogodki(h.dnevnik)).filter((x) => x.dogodek === "pin-spremenjeno").length, 0);
  });

  it("tocka 5: enak gumb v aplikaciji z drugim PID ni dosegljiv; zastarela referenca po ponovnem odprtju je zavrnjena", async () => {
    const b = await odpri("OKNO-ZIVO-B", { polozaj: "800,100" });
    await v_ospredje(b.id);
    assert.match(await dovoli(t, "o-000000000000b002"), /OKNO-ZIVO-B/);
    const gb = await najdi(t, "o-000000000000b002", "Gumb 1", "push button");
    // naloga A ostane vezana na A: element B (tudi z istim imenom) se v A ne najde ali zadene A, nikoli B
    const na = "o-000000000000a001";
    await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: gb.id, vloga: gb.vloga, ime: gb.ime, dejanje: "klik", namen: "preizkus" }, k(na, true));
    await pocakaj(300);
    assert.equal((await dogodki(b.dnevnik)).filter((x) => x.dogodek === "klik").length, 0, "v oknu B ni klika");
    // zastarelo: A zapre in odpre okno (isti PID in naslov, nov objekt)
    const ga = await najdi(t, na, "Gumb 2", "push button");
    const a = otroci.find((p) => p.spawnargs.includes("OKNO-ZIVO-A"))!;
    a.kill("SIGUSR1");
    await pocakaj(1500);
    const z = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: ga.id, vloga: ga.vloga, ime: ga.ime, dejanje: "klik", namen: "preizkus" }, k(na, true)));
    assert.match(z, /Zavrnjeno: .*(ne obstaja|zaprto)/, z);
    const d = await dogodki(path.join(mapa, "OKNO-ZIVO-A.jsonl"));
    assert.equal(d.filter((x) => x.dogodek === "klik" && x.rod === 2).length, 0, "novo okno ni dobilo klika");
  });

  it("tocka 3 in 11: okno z 2000 vozlisci - vnos s sumniki natanko; iskanje s kratko mejo vrne jasno napako", async () => {
    const c = await odpri("OKNO-ZIVO-C", { vozlisc: 2000, polozaj: "200,200" });
    await v_ospredje(c.id);
    const n = "o-000000000000c003";
    assert.match(await dovoli(t, n), /OKNO-ZIVO-C/);
    const p = await najdi(t, n, "Polje");
    const besedilo = "Lina test čšž ČŠŽ 123 !?";
    assert.match(tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: p.id, vloga: p.vloga, ime: p.ime, dejanje: "vnesi", besedilo, namen: "preizkus" }, k(n, true))), /Vnos v/);
    assert.equal((await dogodki(c.dnevnik)).filter((x) => x.dogodek === "besedilo").pop()?.besedilo, besedilo);
    const kratko = orodjaUpravljanja(root, { rokIskanjaMs: 20 });
    // vezava je skupna modulu (ista naloga): kratka meja velja samo za ta primerek orodij
    const r = tekst(await orodje(kratko, "najdi_v_oknu_racunalnika").izvedi({ ime: "Element 1999" }, k(n)));
    assert.match(r, /Elementa »Element 1999« ni v dovoljenem oknu \(časovna meja iskanja\)/, r);
  });

  it("tocka 5: drugo okno iste aplikacije ni dovoljeno; id drugega elementa z imenom, ki ga lastnik ni potrdil, je zavrnjen", async () => {
    const g = await odpri("OKNO-ZIVO-G", { drugoOkno: true, polozaj: "150,150" });
    await pocakaj(800);
    const id2 = spawnSync("xdotool", ["search", "--sync", "--name", "^OKNO-ZIVO-G-2$"], { encoding: "utf8", timeout: 30_000 }).stdout.trim().split("\n")[0]!;
    // naloga 1 = prvo okno, naloga 2 = drugo okno istega procesa
    await v_ospredje(g.id);
    assert.match(await dovoli(t, "o-000000000000a071"), /OKNO-ZIVO-G«/);
    const g1 = await najdi(t, "o-000000000000a071", "Gumb 1", "push button");
    const g2 = await najdi(t, "o-000000000000a071", "Gumb 2", "push button");
    await v_ospredje(id2);
    assert.match(await dovoli(t, "o-000000000000a072"), /OKNO-ZIVO-G-2«/);
    // element prvega okna v nalogi drugega okna: zavrnjen (isti proces, drugo okno)
    const z = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: g1.id, vloga: g1.vloga, ime: g1.ime, dejanje: "klik", namen: "preizkus" }, k("o-000000000000a072", true)));
    assert.match(z, /Zavrnjeno/, z);
    // lastnik je potrdil »Gumb 1«, model poslal id gumba 2: zavrnjeno
    const z2 = tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: g2.id, vloga: g2.vloga, ime: "Gumb 1", dejanje: "klik", namen: "preizkus" }, k("o-000000000000a071", true)));
    assert.match(z2, /ni vec tisti, ki ga je lastnik potrdil/, z2);
    await pocakaj(300);
    const d = await dogodki(g.dnevnik);
    assert.equal(d.filter((x) => x.dogodek === "klik" || x.dogodek === "klik-okno-2").length, 0, JSON.stringify(d));
  });

  it("tocka 4: pomocnik sam zavrne vnos v polje z geslom (tudi mimo preverbe v Lini)", async () => {
    const n = "o-000000000000a071";
    const drevo = tekst(await orodje(t, "drevo_okna_racunalnika").izvedi({ namen: "preizkus", najvec: 300 }, k(n)));
    const id = /\[geslo\] "Geslo" id=(\d+)/.exec(drevo)![1]!;
    const { vezavaNaloge } = await import("./upravljanje-zaslona.server.ts");
    const v = vezavaNaloge(n)!;
    const r = spawnSync("/usr/bin/python3", ["-I", path.join(KOREN, "scripts", "lina-atspi.py"), "dejanje", JSON.stringify({ pid: v.pid, bus: v.bus, okno: v.okno, id, vloga: "geslo", ime: "Geslo", vrsta: "vnesi", besedilo: "x", zasebno: "posta" })], { encoding: "utf8", timeout: 20_000 });
    assert.equal(JSON.parse(r.stdout.trim()).koda, "geslo", r.stdout);
    const g = otroci.find((p) => p.spawnargs.includes("OKNO-ZIVO-G"))!;
    assert.ok(g);
    assert.equal((await dogodki(path.join(mapa, "OKNO-ZIVO-G.jsonl"))).filter((x) => x.dogodek === "geslo-spremenjeno").length, 0);
  });

  it("tocka 6: dovoljeno okno, ki med nalogo postane zasebno (naslov »Pošta«), je zavrnjeno sproti", async () => {
    const f = await odpri("OKNO-ZIVO-F", { polozaj: "400,150" });
    await v_ospredje(f.id);
    const n = "o-000000000000f006";
    assert.match(await dovoli(t, n), /OKNO-ZIVO-F/);
    const g = await najdi(t, n, "Gumb 3", "push button");
    f.p.kill("SIGUSR2");
    await pocakaj(800);
    assert.match(tekst(await orodje(t, "drevo_okna_racunalnika").izvedi({ namen: "preizkus" }, k(n))), /zasebno/);
    assert.match(tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: g.id, vloga: g.vloga, ime: g.ime, dejanje: "klik", namen: "preizkus" }, k(n, true))), /zasebno/);
    assert.equal((await dogodki(f.dnevnik)).filter((x) => x.dogodek === "klik").length, 0);
  });

  it("okno Line v ospredju: ponudi se okno pod njim, vezava in dejanje delujeta brez ospredja; premaknjen obseg = ni okna", async () => {
    const i = await odpri("OKNO-ZIVO-I", { polozaj: "120,420" });
    await v_ospredje(i.id);
    const l = await odpri("Lina - Naloge", { polozaj: "700,300" });
    await v_ospredje(l.id);
    const n = "o-000000000000a091";
    pozabiOknoNaloge(n);
    const o = tekst(await orodje(t, "okno_v_ospredju_racunalnika").izvedi({ namen: "katero okno" }, k(n)));
    assert.match(o, /^Okno pod oknom Line: id \d+, aplikacija ».*«, naslov »OKNO-ZIVO-I«\.$/, o);
    assert.match(await dovoli(t, n), /Dovoljeno okno: »OKNO-ZIVO-I«/);
    assert.equal(xd("getactivewindow"), l.id, "okno Line ostane v ospredju");
    const g = await najdi(t, n, "Gumb 1", "push button");
    assert.match(tekst(await orodje(t, "dejanje_v_oknu_racunalnika").izvedi({ id: g.id, vloga: g.vloga, ime: g.ime, dejanje: "klik", namen: "preizkus" }, k(n, true))), /Klik na/);
    await pocakaj(300);
    assert.equal((await dogodki(i.dnevnik)).filter((x) => x.dogodek === "klik").pop()?.gumb, 1);
    // okno Line samo: zavrnjeno tudi z neposrednim id
    const razred = /"([^"]*)"\s*$/.exec(spawnSync("xprop", ["-id", l.id, "WM_CLASS"], { encoding: "utf8", timeout: 10_000 }).stdout.trim())![1]!;
    const z = tekst(await orodje(t, "dovoli_okno_racunalnika").izvedi({ okno: l.id, aplikacija: razred, naslov: "Lina - Naloge", namen: "preizkus" }, k(n, true)));
    assert.match(z, /oken Line/, z);
    // pomocnik: obseg, ki ni na mestu okna (podtaknjen PID in naslov drugje), = ni okna
    const pid = otroci.find((p) => p.spawnargs.includes("OKNO-ZIVO-I"))!.pid!;
    const izh = izhodisce(i.id);
    const r = spawnSync("/usr/bin/python3", ["-I", path.join(KOREN, "scripts", "lina-atspi.py"), "okno", JSON.stringify({ pid, naslov: "OKNO-ZIVO-I", obseg: [izh.X + 300, izh.Y, 600, 400], zasebno: "posta" })], { encoding: "utf8", timeout: 20_000 });
    assert.equal(JSON.parse(r.stdout.trim()).koda, "ni_okna", r.stdout);
    const r2 = spawnSync("/usr/bin/python3", ["-I", path.join(KOREN, "scripts", "lina-atspi.py"), "okno", JSON.stringify({ pid, naslov: "OKNO-ZIVO-I", obseg: [izh.X, izh.Y, 600, 400], zasebno: "posta" })], { encoding: "utf8", timeout: 20_000 });
    assert.equal(JSON.parse(r2.stdout.trim()).ok, true, r2.stdout);
  });

  it("tocka 12 in 8: okno brez drevesa - pot B, klik z misko zadene gumb, kazalec nazaj (+-0)", async () => {
    const e = await odpri("OKNO-ZIVO-E", { brezDostopnosti: true, polozaj: "300,300" });
    await v_ospredje(e.id);
    const n = "o-000000000000e005";
    assert.match(await dovoli(t, n), /nima drevesa dostopnosti\. Pot B/);
    // sredisce gumba 5 v oknu (postavitev kot v oknu A: obseg A minus izhodisce A)
    const geo = izhodisce(e.id);
    xd("mousemove", "5", "5");
    const kaz = xd("getmouselocation", "--shell").split("\n").slice(0, 2).join(",");
    const r = tekst(await orodje(t, "klik_v_oknu_racunalnika").izvedi({ x: 300, y: 125, namen: "preizkus" }, k(n, true)));
    assert.match(r, /Klik z miško .*lahko ob preklopu okna zadene drugo okno/, `${r} ${JSON.stringify(geo)}`);
    assert.equal(xd("getmouselocation", "--shell").split("\n").slice(0, 2).join(","), kaz, "kazalec nazaj na prvotni polozaj");
    await pocakaj(300);
    const d = await dogodki(e.dnevnik);
    assert.equal(d.filter((x) => x.dogodek === "pritisk").length, 1, JSON.stringify(d));
    assert.equal(d.filter((x) => x.dogodek === "klik").pop()?.gumb, 5);
  });
});
