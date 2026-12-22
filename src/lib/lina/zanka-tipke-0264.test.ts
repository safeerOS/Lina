// 0.2.64 D (lastnik 22. 12. 2026: »Da«): pomik in tipke v zanki samo na Lininem zaslonu; zaprt seznam, fokus, potrditev Enter in bliznjic.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { istiFokus, presodiTipko, SEZNAM_TIPK, tipkaIzImena, zaXdotool, type Fokus } from "./tipke-zanke.ts";
import { razberiKorak, ZankaZaslona, type Drevo, type ElementDrevesa, type IzvedljivKorak, type OdgovorZanki, type OdvisnostiZanke } from "./zanka-zaslona.server.ts";

const POLJE: Fokus = { id: "p", vloga: "text", ime: "", polje: true, vecVrstic: true, vsebina: "aa" };
const el = (id: string, vloga: string, ime: string, o: Partial<ElementDrevesa> = {}): ElementDrevesa => ({ id, vloga, ime, obseg: [100, 100, 50, 20], polje: false, ...o });
const DREVO: Drevo = {
  okno: "dokument 1", kljuc: "7", pid: 70, fokus: POLJE,
  elementi: [el("o", "frame", "dokument 1", { obseg: [0, 0, 800, 600] }), el("p", "text", "", { polje: true, vsebina: "aa", obseg: [0, 60, 800, 500] }), el("g", "push button", "Shrani", { klik: true }), el("s", "slider", "Glasnost", { obseg: [390, 290, 40, 40] })],
};
const KONEC = "[[korak: konec 1 | ok]]";
const dokler = async (pogoj: () => unknown, kaj = "pogoj") => {
  for (let i = 0; i < 600 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(pogoj(), kaj);
};
function zanka(odgovori: string[], o: Partial<OdvisnostiZanke> & { drevo?: Drevo; po?: (n: number, d: Drevo) => void; nacin?: "ozadje" | "vodenje" | "dry-run"; jezik?: "sl" | "en" } = {}) {
  const { drevo, po, nacin, jezik, ...ostalo } = o;
  const d = structuredClone(drevo ?? DREVO);
  const izvedeno: IzvedljivKorak[] = [], sporocila: string[] = [], kazalec: number[][] = [], odg = [...odgovori];
  const z = new ZankaZaslona({
    beriDrevo: async () => structuredClone(d),
    model: async (_s, b) => (sporocila.push(b), odg.length > 1 ? odg.shift()! : odg[0]!),
    izvedi: async (k) => (izvedeno.push(k), po?.(izvedeno.length, d), { ok: true, opis: "ok" }),
    nastavitve: async () => ({ dovoljeno: null, nacin: nacin ?? "ozadje", hitrost: "hitro", programi: {}, jezik: jezik ?? "sl" }),
    premor: async () => undefined,
    kazalec: { premakni: async (x, y) => (kazalec.push([x, y]), true), polozaj: async () => { const k = kazalec.at(-1); return k ? { x: k[0]!, y: k[1]! } : null; } },
    ...ostalo,
  });
  const vprasanje = async (razen = "") => { await dokler(() => z.stanje().vprasanje && z.stanje().zeton !== razen, `vprasanje, faza ${z.stanje().faza} ${z.stanje().izid}`); return z.stanje().vprasanje!; };
  const zacni = () => void z.ukaz("Uredi dokument", true);
  const reci = async (v: OdgovorZanki, razen = "") => { const x = await vprasanje(razen); assert.equal(z.odgovor(v, x.zeton), true); return x; };
  return { z, d, izvedeno, sporocila, kazalec, vprasanje, reci, zacni };
}
const kratko = (k: IzvedljivKorak) => (k.vrsta === "drsi" ? `${k.smer} ${k.krat}` : k.vrsta === "tipka" ? k.tipka : k.vrsta);

describe("D: zaprt seznam", () => {
  it("razberiKorak: samo tipke s seznama; pomik 1 do 10", () => {
    assert.deepEqual(razberiKorak("[[korak: tipka shift + tab]]"), { vrsta: "tipka", tipka: "Shift+Tab" });
    assert.deepEqual(razberiKorak("[[korak: tipka Ctrl+S]]"), { vrsta: "tipka", tipka: "Ctrl+S" });
    assert.deepEqual(razberiKorak("[[korak: drsi dol 5]]"), { vrsta: "drsi", smer: "dol", krat: 5 });
    assert.deepEqual(razberiKorak("[[korak: drsi gor]]"), { vrsta: "drsi", smer: "gor", krat: 3 });
    assert.deepEqual(razberiKorak("[[korak: drsi dol 5 | 12]]"), { vrsta: "drsi", smer: "dol", krat: 5, st: 12 });
    for (const s of ["tipka Alt+F4", "tipka Ctrl+W", "tipka Ctrl+Q", "tipka Super", "tipka Ctrl+Alt+Delete", "tipka Ctrl+Alt+T", "tipka F5", "tipka a", "tipka Živjo", "tipka Tab Tab", "tipka ctrl+shift+Tab", "tipka", "tipka Return", "tipka constructor", "drsi dol 11", "drsi dol 0", "drsi dol -1", "drsi vstran 2", "drsi", "drsi dol 2 | x", "drsi dol 1.5"]) assert.equal(razberiKorak(`[[korak: ${s}]]`), null, s);
  });
  it("vsaka tipka ima eno znano ime xdotool; med proste ne sodi nic, kar odda ali spremeni", () => {
    assert.equal(SEZNAM_TIPK.proste, "Tab, Shift+Tab, Levo, Desno, Gor, Dol, Escape, PageUp, PageDown, Home, End");
    assert.equal(SEZNAM_TIPK.zVprasanjem, "Enter, Ctrl+S, Ctrl+F, Ctrl+A, Ctrl+C, Ctrl+V, Ctrl+Z, Ctrl+Tab");
    for (const t of `${SEZNAM_TIPK.proste}, ${SEZNAM_TIPK.zVprasanjem}`.split(", ")) assert.match(zaXdotool(tipkaIzImena(t)!), /^(?:(?:ctrl|shift)\+)?(?:Tab|Left|Right|Up|Down|Escape|Prior|Next|Home|End|Return|[sfacvz])$/, t);
  });
});

describe("D: presoja po fokusu", () => {
  const f = (vloga: string, o: Partial<Fokus> = {}): Fokus => ({ id: "x", vloga, ime: "X", polje: false, ...o });
  const p = (t: string, x: Fokus | undefined, dialog: boolean | null = false) => presodiTipko(tipkaIzImena(t)!, x, dialog).vrsta;
  const VSE = `${SEZNAM_TIPK.proste}, ${SEZNAM_TIPK.zVprasanjem}`.split(", ");
  it("geslo, neberljivo polje, terminal in neznan fokus: nobena tipka, tudi z vprasanjem ne", () => {
    for (const x of [undefined, f("geslo", { polje: true, vsebina: "a" }), f("password text", { polje: true, vsebina: "a" }), f("entry", { polje: true }), f("terminal")]) for (const t of VSE) assert.equal(p(t, x), "zavrni", `${t} ${x?.vloga}`);
  });
  it("Enter in vse bliznjice: vedno vprasanje", () => {
    for (const t of SEZNAM_TIPK.zVprasanjem.split(", ")) for (const x of [f("push button"), f("text", { polje: true, vsebina: "" }), f("list")]) assert.equal(p(t, x), "potrdi", t);
  });
  it("proste tipke: brez vprasanja, kadar samo premaknejo fokus, kazalko ali pogled", () => {
    for (const t of SEZNAM_TIPK.proste.split(", ")) for (const v of ["push button", "list item", "document web", "table cell", "menu item", "page tab"]) assert.equal(p(t, f(v)), "dovoli", `${t} ${v}`);
    for (const t of ["Levo", "Desno", "Gor", "Dol", "PageUp", "PageDown"]) assert.equal(p(t, f("text", { polje: true, vsebina: "a" })), "dovoli", t);
  });
  it("vprasanje, kadar bi tipka lahko spremenila nastavitev, besedilo ali zavrgla vnos", () => {
    for (const v of ["slider", "spin button", "combo box", "radio button"]) for (const t of ["Levo", "Gor", "Home", "PageDown"]) assert.equal(p(t, f(v)), "potrdi", `${t} ${v}`);
    for (const t of ["Tab", "Shift+Tab"]) {
      assert.equal(p(t, f("text", { polje: true, vecVrstic: true, vsebina: "" })), "potrdi");
      assert.equal(p(t, f("entry", { polje: true, vsebina: "a" })), "dovoli");
      assert.equal(p(t, f("slider")), "dovoli");
    }
    assert.equal(p("Escape", f("push button"), true), "potrdi", "pogovorno okno");
    assert.equal(p("Escape", f("push button"), null), "potrdi", "okno ni prebrano do konca");
    assert.equal(p("Escape", f("entry", { polje: true, vsebina: "a" })), "potrdi", "vnos v polju");
    assert.equal(p("Escape", f("entry", { polje: true, vsebina: "", prazno: true })), "dovoli");
    for (const t of ["Home", "End"]) assert.equal(p(t, f("entry", { polje: true, vsebina: "a" })), "potrdi");
    for (const v of ["drawing area", "canvas", "panel", "unknown", "frame"]) assert.equal(p("Dol", f(v)), "potrdi", v);
    assert.match(presodiTipko("Levo", f("slider"), false).razlog, /spremeni nastavitev/, "lastnik izve pravi razlog");
  });
  it("isti fokus: id, vloga, ime in vsebina", () => {
    assert.ok(istiFokus(POLJE, { ...POLJE }));
    for (const x of [undefined, { ...POLJE, id: "q" }, { ...POLJE, vloga: "entry" }, { ...POLJE, ime: "a" }, { ...POLJE, vsebina: "b" }, { ...POLJE, polje: false }]) assert.equal(istiFokus(POLJE, x), false);
    assert.equal(istiFokus(undefined, undefined), false);
  });
});

describe("D: zanka", () => {
  it("pomik in proste tipke brez vprasanja; Ctrl+S z vprasanjem, ki pove, kaj naredi, okno in fokus", async () => {
    const p = zanka(["[[korak: drsi dol 5]]", "[[korak: tipka PageDown]]", "[[korak: tipka Ctrl+S]]", KONEC], { drevo: { ...DREVO, elementi: DREVO.elementi.slice(0, 3) }, po: (n, d) => void (n === 3 && (d.elementi[0]!.ime = "dokument 1, shranjeno")) });
    p.zacni();
    const v = await p.reci("dovoli");
    assert.deepEqual([v.vrsta, v.moznosti], ["potrditev", ["dovoli", "zavrni"]]);
    assert.match(v.besedilo, /^Pritisnem Ctrl\+S \(shrani\) v oknu »dokument 1«\? Fokus je na: polje brez imena\./);
    await p.z.tek;
    assert.deepEqual(p.izvedeno.map(kratko), ["dol 5", "PageDown", "Ctrl+S"]);
    assert.equal(p.z.stanje().faza, "koncano", p.z.stanje().izid);
    assert.deepEqual(p.kazalec, [[400, 300]], "kolesce na sredini okna, tipke kazalca ne premaknejo");
    assert.match(p.sporocila[0]!.split("<<<")[1]!, /Fokus: \[text\]/);
  });
  it("Enter: vprasanje opozori na tvegan gumb; anglesko besedilo; zavrnitev konca nalogo brez tipke", async () => {
    const drevo: Drevo = { ...DREVO, fokus: { id: "g", vloga: "push button", ime: "Pošlji", polje: false } };
    const p = zanka(["[[korak: tipka Enter]]"], { drevo, jezik: "en" });
    p.zacni();
    const v = await p.reci("zavrni");
    assert.match(v.besedilo, /^Shall I press Enter \(confirms, sends or opens what is selected\) in the window "dokument 1"\? The focus is on: button "Pošlji"\. Careful: sending/);
    await p.z.tek;
    assert.equal(p.izvedeno.length, 0);
    assert.equal(p.z.stanje().faza, "ustavljeno");
  });
  it("geslo ali neznan fokus: tipke ni in vprasanja ni; model izve razlog", async () => {
    for (const fokus of [undefined, { id: "g", vloga: "geslo", ime: "Geslo", polje: true, vsebina: "x" }]) {
      const p = zanka(["[[korak: tipka Ctrl+S]]", KONEC], { drevo: { ...DREVO, fokus } });
      p.zacni();
      await p.z.tek;
      assert.deepEqual([p.izvedeno.length, p.z.stanje().faza], [0, "ustavljeno"], "brez dejanja ni »koncano«");
      assert.match(p.sporocila[1]!, /korak je zavrnil program: (ni mogoče ugotoviti|fokus je na polju z geslom)/);
    }
  });
  it("fokus, okno ali vsebina polja drugacni po »Dovoli«: tipke ni, dovoljenje je porabljeno", async () => {
    for (const spremeni of [(d: Drevo) => void (d.fokus = { ...POLJE, id: "q" }), (d: Drevo) => void (d.fokus = { ...POLJE, vsebina: "b" }), (d: Drevo) => void (d.fokus = undefined), (d: Drevo) => void (d.kljuc = "8"), (d: Drevo) => void (d.okno = "Drugo okno")]) {
      const p = zanka(["[[korak: tipka Enter]]", KONEC]);
      p.zacni();
      const { zeton } = await p.vprasanje();
      spremeni(p.d);
      assert.equal(p.z.odgovor("dovoli", zeton), true);
      await p.z.tek;
      assert.equal(p.izvedeno.length, 0, spremeni.toString());
    }
  });
  it("pomik nad drsnikom vprasa (kolesce bi ga premaknilo), nad elementom s stevilko gre tja; zunaj okna ga ni", async () => {
    const nad = zanka(["[[korak: drsi dol 2]]", KONEC]);
    nad.zacni();
    assert.match((await nad.vprasanje()).besedilo, /^Pomaknem dol \(2\) v oknu »dokument 1«\? Pozor: .*nastavitev/);
    nad.z.ustavi();
    const p = zanka(["[[korak: drsi gor 1 | 3]]", "[[korak: drsi dol 1 | 9]]", KONEC]);
    p.zacni();
    await p.z.tek;
    assert.deepEqual([p.izvedeno.map(kratko), p.kazalec], [["gor 1"], [[125, 110]]]);
    assert.match(p.sporocila[2]!, /elementa 9 ni/);
  });
  it("Escape ob pogovornem oknu ali nepopolnem drevesu vprasa; pomik z geslom v fokusu ali na element zunaj okna je zavrnjen, z neznanim fokusom vprasa", async () => {
    const gumb: Fokus = { id: "g", vloga: "push button", ime: "Shrani", polje: false };
    for (const drevo of [{ ...DREVO, fokus: gumb, elementi: [...DREVO.elementi, el("dl", "dialog", "Shranim?")] }, { ...DREVO, fokus: gumb, nepopolno: true as const, nepregledano: true as const }]) {
      const p = zanka(["[[korak: tipka Escape]]"], { drevo });
      p.zacni();
      assert.match((await p.vprasanje()).besedilo, /Pozor: Escape lahko zapre/);
      p.z.ustavi();
      await p.z.tek;
      assert.equal(p.izvedeno.length, 0);
    }
    const brez = zanka(["[[korak: tipka Escape]]", KONEC], { drevo: { ...DREVO, fokus: gumb } });
    brez.zacni();
    await brez.z.tek;
    assert.deepEqual(brez.izvedeno.map(kratko), ["Escape"], "brez pogovornega okna ni vprasanja");
    for (const [drevo, korak, re] of [
      [{ ...DREVO, fokus: { id: "x", vloga: "geslo", ime: "Geslo", polje: true } }, "drsi dol 1 | 3", /fokus je na polju z geslom/],
      [{ ...DREVO, elementi: [...DREVO.elementi, el("z", "push button", "Zunaj", { obseg: [2000, 10, 50, 20], klik: true })] }, "drsi dol 1 | 5", /element 5 ni v vidnem delu okna/],
    ] as [Drevo, string, RegExp][]) {
      const p = zanka([`[[korak: ${korak}]]`, KONEC], { drevo });
      p.zacni();
      await p.z.tek;
      assert.equal(p.izvedeno.length, 0);
      assert.match(p.sporocila[1]!, re);
    }
    const nz = zanka(["[[korak: drsi dol 1 | 3]]"], { drevo: { ...DREVO, fokus: undefined } });
    nz.zacni();
    assert.match((await nz.vprasanje()).besedilo, /Pozor: ni znano, kaj ima v oknu fokus/);
    nz.z.ustavi();
  });
  it("»Vodenje« potrdi tudi pomik in proste tipke; dry-run samo opise", async () => {
    for (const k of ["[[korak: drsi dol 1 | 3]]", "[[korak: tipka Tab]]"]) {
      const v = zanka([k, KONEC], { nacin: "vodenje", drevo: { ...DREVO, fokus: { id: "g", vloga: "push button", ime: "Shrani", polje: false } } });
      v.zacni();
      await v.reci("dovoli");
      await v.z.tek;
      assert.equal(v.izvedeno.length, 1);
      const s = zanka([k], { nacin: "dry-run" });
      s.zacni();
      await s.z.tek;
      assert.match(s.z.stanje().izid, /^Dry-run: .*(pomik dol|tipka Tab)/);
      assert.equal(s.izvedeno.length, 0);
    }
  });
  it("»potrjeno« samo, ce se je okno ali fokus spremenil; »Ustavi« med korakom velja", async () => {
    const f2: Fokus = { id: "g", vloga: "push button", ime: "Shrani", polje: false };
    for (const [po, mejnik] of [[(_: number, d: Drevo) => void (d.fokus = f2), "potrjeno"], [undefined, "izvedeno"]] as const) {
      const p = zanka(["[[korak: tipka Tab]]", KONEC], { drevo: { ...DREVO, fokus: { ...f2, id: "h" } }, ...(po ? { po } : {}) });
      p.zacni();
      await p.z.tek;
      assert.equal(p.z.stanje().mejnik, mejnik);
    }
    const u = zanka(["[[korak: tipka Tab]]"], { drevo: { ...DREVO, fokus: f2 }, po: () => u.z.ustavi() });
    u.zacni();
    await u.z.tek;
    assert.equal(u.izvedeno.length, 1);
  });
  it("Ctrl+V: vprasanje pokaze celo odlozisce; skrivnost, prazno ali neberljivo zavrne; sprememba po »Dovoli« zavrne", async () => {
    let odl: string | null = "Račun št. 7";
    const p = zanka(["[[korak: tipka Ctrl+V]]", KONEC], { odlozisce: async () => odl });
    p.zacni();
    const v = await p.reci("dovoli");
    assert.match(v.besedilo, /Ctrl\+V \(prilepi\).*Prilepim \(znakov: 11\): »Račun št\. 7«/);
    await p.z.tek;
    assert.deepEqual(p.izvedeno.map(kratko), ["Ctrl+V"]);
    for (const x of [null, "", "x".repeat(3000), "ghp_" + "a1".repeat(18)]) {
      const q = zanka(["[[korak: tipka Ctrl+V]]", KONEC], { odlozisce: async () => x });
      q.zacni();
      await q.z.tek;
      assert.equal(q.izvedeno.length, 0);
      assert.match(q.sporocila[1]!.split("<<<")[0]!, /odložišč/);
      assert.doesNotMatch(q.sporocila[1]!, /ghp_/);
    }
    const s = zanka(["[[korak: tipka Ctrl+V]]", KONEC], { odlozisce: async () => odl });
    s.zacni();
    const { zeton } = await s.vprasanje();
    odl = "nekaj drugega";
    s.z.odgovor("dovoli", zeton);
    await s.z.tek;
    assert.equal(s.izvedeno.length, 0);
    const brez = zanka(["[[korak: tipka Ctrl+V]]", KONEC]);
    brez.zacni();
    await brez.z.tek;
    assert.equal(brez.izvedeno.length, 0, "brez branja odlozisca Ctrl+V ni");
  });
});

/* ------------------------------------------------------------------ prava oddaja (lazen zaslon in lazni programi) */

const KOREN = mkdtempSync(path.join(tmpdir(), "s64-tipke-"));
after(() => rmSync(KOREN, { recursive: true, force: true }));
const odtis = (b: string) => createHash("sha256").update(b).digest("hex").slice(0, 16); // odtis vsebine da pomocnik
const FOKUS: Fokus = { id: "e1", vloga: "text", ime: "", polje: true, vsebina: odtis("abc") };

async function prava(o: { okolje?: NodeJS.ProcessEnv; vodilo?: null; lastnik?: number; brezZaslona?: true; fokus?: object; aktivno?: () => string; odlozisce?: () => string; tipka?: () => void; vseVelja?: true } = {}) {
  const { jeLininZaslon, ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
  const { setupOwner } = await import("./auth.server.ts");
  const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
  const { odvisnostiZanke } = await import("./zanka-zaslona.server.ts");
  const root = await mkdtemp(path.join(KOREN, "p-"));
  await nastaviUpravljanjeLastnik(true, await setupOwner("geslo-test-1234", root), root);
  const klici: { kaj: string; env: NodeJS.ProcessEnv }[] = [];
  const s = { x: 0, y: 0, pod: "101", razred: "Xed" };
  const izvedi = async (program: string, args: string[], op?: { env?: NodeJS.ProcessEnv }) => {
    const ime = path.basename(program), out = (b: string) => ({ stdout: Buffer.from(b), stderr: Buffer.alloc(0) });
    klici.push({ kaj: ime === "python3" ? `python3 ${args[2]}` : `${ime} ${args.join(" ")}`, env: op?.env ?? {} });
    if (ime === "xdotool") {
      if (args[0] === "getactivewindow") return out(o.aktivno?.() ?? "101");
      if (args[0] === "getwindowname") return out("Dokument");
      if (args[0] === "getwindowpid") return out("555");
      if (args[0] === "mousemove") [s.x, s.y] = [Number(args.at(-2)), Number(args.at(-1))];
      if (args[0] === "getmouselocation") return out(`X=${s.x}\nY=${s.y}\nSCREEN=0\nWINDOW=${s.pod}`);
      if (args[0] === "key") o.tipka?.();
      return out("");
    }
    if (ime === "xprop") return out(`WM_CLASS(STRING) = "xed", "${s.razred}"`);
    if (ime === "xwininfo") return out("  Absolute upper-left X:  100\n  Absolute upper-left Y:  50\n  Width: 400\n  Height: 300\n");
    if (ime === "loginctl") return out("no");
    if (args[2] === "pidi") return out(JSON.stringify({ ok: true, pidi: (JSON.parse(args[3]!) as { okna: number[] }).okna.map(() => 555) }));
    if (args[2] === "okno") return out(JSON.stringify({ ok: true, bus: ":1.5", okno: "/o/1" }));
    if (args[2] === "drevo") return out(JSON.stringify({ ok: true, vozlisca: [{ id: "f", vloga: "frame", ime: "Dokument", obseg: [100, 50, 400, 300], stanje: [] }, { id: "e1", vloga: "text", ime: "", obseg: [100, 80, 400, 200], stanje: ["fokus", "urejljivo"], besedilo: "abc", vsebina: odtis("abc") }] }));
    if (args[2] === "fokus") return out(JSON.stringify({ ok: true, fokus: true, element: { id: "e1", vloga: "text", ime: "", stanje: ["fokus", "urejljivo"], besedilo: "abc", vsebina: odtis("abc") }, ...o.fokus }));
    if (args[2] === "odlozisce") return out(JSON.stringify({ ok: true, besedilo: o.odlozisce?.() ?? "x" }));
    return Promise.reject(new Error(`nepricakovan ${ime}`));
  };
  const okolje = { DISPLAY: ":0", HOME: "/dom", PATH: "/usr/bin", XAUTHORITY: "/dom/.Xauthority" };
  if (!o.brezZaslona) await vklopiZaslon(root, "ozadje", {
    zaseden: () => false, najdi: (i: string) => `/usr/bin/${i}`, xauth: async () => undefined, zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), pripravljen: async () => true,
    vodilo: async () => (o.vodilo === null ? null : { naslov: "unix:path=/l/bus", run: "/l", pid: 4243, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), okolje,
  } as never);
  const nas = (env: NodeJS.ProcessEnv) => jeLininZaslon({ ...env, ...o.okolje }, () => o.lastnik ?? 4242);
  const z = odvisnostiZanke(root, { okolje, windows: false, najdi: (i: string) => `/usr/bin/${i}`, izvedi: izvedi as never, zagonProcesa: async () => "77", skripta: "/x/lina-atspi.py", zajem: async () => null, jeLininZaslon: o.vseVelja ? () => true : nas });
  const signal = new AbortController().signal;
  const oddano = () => klici.filter((k) => /^xdotool (key|click|type)/.test(k.kaj)).map((k) => k.kaj);
  return { z, klici, oddano, s, signal, jeLininZaslon, konec: () => ustaviZaslon(root) };
}
const POMIK = { vrsta: "drsi", smer: "dol", krat: 4, x: 300, y: 200 } as const;
const TIPKA = { vrsta: "tipka", tipka: "Ctrl+S", fokus: FOKUS } as const;

describe("D: oddaja samo na Lininem zivem zaslonu", () => {
  it("drevo pove fokus; pomik in tipka gresta v vezano okno z okoljem Lininega zaslona, zadnji klic pred tipko je okno v ospredju", async () => {
    const p = await prava();
    try {
      const d = await p.z.beriDrevo(p.signal);
      assert.ok(typeof d !== "string", String(d));
      assert.deepEqual([d.fokus, d.okvir], [FOKUS, [100, 50, 400, 300]]);
      p.s.x = 300; p.s.y = 200;
      p.klici.length = 0;
      assert.deepEqual(await p.z.izvedi(POMIK, p.signal), { ok: true, opis: "ok" });
      assert.deepEqual(await p.z.izvedi(TIPKA, p.signal), { ok: true, opis: "ok" });
      assert.deepEqual(p.oddano(), ["xdotool click --repeat 4 --delay 15 5", "xdotool key --clearmodifiers ctrl+s"]);
      const i = p.klici.findIndex((k) => k.kaj.startsWith("xdotool key"));
      assert.deepEqual(p.klici.slice(i - 1, i).map((k) => k.kaj), ["xdotool getactivewindow"]);
      assert.ok(p.klici.slice(0, i).some((k) => k.kaj === "python3 fokus"), "fokus je preverjen pred tipko");
      for (const k of p.klici) assert.deepEqual([k.env.DISPLAY, k.env.DBUS_SESSION_BUS_ADDRESS], [":47", "unix:path=/l/bus"], k.kaj);
    } finally { p.konec(); }
  });
  it("preklop na drugo okno: samo na Lininem zaslonu, samo nezasebno okno, uspeh sele, ko je res v ospredju", async () => {
    let akt = "101";
    const p = await prava({ aktivno: () => akt });
    const OKNO = { vrsta: "okno", kljuc: "102", naslov: "Drugo" } as const, aktiviraj = () => p.klici.filter((k) => k.kaj.includes("windowactivate")).map((k) => [k.kaj, k.env.DISPLAY]);
    try {
      assert.equal((await p.z.izvedi(OKNO, p.signal)).ok, false, "okno se ni postavilo v ospredje");
      akt = "102";
      assert.equal((await p.z.izvedi(OKNO, p.signal)).ok, true);
      assert.deepEqual(aktiviraj(), [1, 2].map(() => ["xdotool windowactivate --sync 102", ":47"]));
      p.s.razred = "Thunderbird";
      assert.equal((await p.z.izvedi(OKNO, p.signal)).ok, false);
      assert.equal(aktiviraj().length, 2, "zasebno okno ne pride v ospredje");
    } finally { p.konec(); }
    const t = await prava({ okolje: { DISPLAY: ":0" }, aktivno: () => "102" });
    try {
      assert.equal((await t.z.izvedi(OKNO, t.signal)).ok, false);
      assert.ok(!t.klici.some((k) => k.kaj.includes("windowactivate")), "nikoli na lastnikovem zaslonu");
    } finally { t.konec(); }
  });
  it("napacno okolje (lastnikov :0, tuj piskotek ali vodilo, Wayland, tuj streznik X, brez vodila ali zaslona): noben program se ne pozene", async () => {
    for (const o of [{ okolje: { DISPLAY: ":0" } }, { okolje: { DISPLAY: ":48" } }, { okolje: { XAUTHORITY: "/dom/.Xauthority" } }, { okolje: { DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus" } }, { okolje: { WAYLAND_DISPLAY: "wayland-0" } }, { lastnik: 999 }, { vodilo: null }, { brezZaslona: true as const }]) {
      const p = await prava(o);
      try {
        await p.z.beriDrevo(p.signal).catch(() => null);
        p.klici.length = 0;
        for (const k of [POMIK, TIPKA]) assert.equal((await p.z.izvedi(k, p.signal)).ok, false, JSON.stringify(o));
        assert.equal(await p.z.odlozisce!(p.signal), null);
        assert.deepEqual(p.klici, [], JSON.stringify(o));
      } finally { p.konec(); }
    }
  });
  it("zaslon se ugasne med pripravo tipke: tipka ne odide", async () => {
    let n = 0;
    const p = await prava({ aktivno: () => (++n > 1 && p.konec(), "101") });
    await p.z.beriDrevo(p.signal);
    n = 1;
    const r = await p.z.izvedi(TIPKA, p.signal);
    assert.equal(r.ok, false);
    assert.deepEqual(p.oddano(), []);
  });
  it("fokus, vsebina polja, okno v ospredju, kazalec ali odlozisce drugacni tik pred oddajo: nic ne odide", async () => {
    const tuj = { id: "e1", vloga: "text", ime: "", stanje: ["fokus", "urejljivo"] };
    for (const o of [{ fokus: { fokus: false } }, { fokus: { element: { ...tuj, besedilo: "drugo", vsebina: odtis("drugo") } } }, { fokus: { element: { ...tuj, vloga: "geslo", besedilo: "abc", vsebina: odtis("abc") } } }, { fokus: { ok: false } }]) {
      const p = await prava(o);
      try {
        await p.z.beriDrevo(p.signal);
        const r = await p.z.izvedi(TIPKA, p.signal);
        assert.deepEqual([r.ok, r.negotov, p.oddano()], [false, undefined, []], JSON.stringify(o));
      } finally { p.konec(); }
    }
    let akt = "101";
    const p = await prava({ aktivno: () => akt, odlozisce: () => "drugo" });
    try {
      await p.z.beriDrevo(p.signal);
      assert.equal((await p.z.izvedi({ ...TIPKA, tipka: "Ctrl+V", prilepi: "x" }, p.signal)).ok, false);
      akt = "999";
      assert.equal((await p.z.izvedi(TIPKA, p.signal)).ok, false);
      assert.equal((await p.z.izvedi(POMIK, p.signal)).ok, false, "kazalec ni na tocki");
      [p.s.x, p.s.y, p.s.pod] = [300, 200, "999"];
      assert.equal((await p.z.izvedi(POMIK, p.signal)).ok, false, "nad tocko je drugo okno");
      assert.deepEqual(p.oddano(), []);
    } finally { p.konec(); }
  });
  it("xdotool po oddani tipki ne odgovori: izid je neznan, ne »ni uspelo«", async () => {
    const p = await prava({ tipka: () => { throw new Error("rok"); } });
    try {
      await p.z.beriDrevo(p.signal);
      const r = await p.z.izvedi(TIPKA, p.signal);
      assert.deepEqual([r.ok, r.negotov], [false, true]);
    } finally { p.konec(); }
  });
});
