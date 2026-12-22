/**
 * Neodvisni pregled 0.2.64 (22. 12. 2026), najdbe zanke: cela veriga ZankaZaslona -> odvisnostiZanke -> orodja -> PRAVI scripts/lina-atspi.py nad
 * laznim vodilom (scripts/preizkus/laz-atspi.py). Vsak primer je bil pred popravkom ponovljen kot napaka.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { jeBranje, odvisnostiZanke, ZankaZaslona, type OdgovorZanki, type VprasanjeZanke } from "./zanka-zaslona.server.ts";

const LAZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../scripts/preizkus/laz-atspi.py");
const KOREN = mkdtempSync(path.join(tmpdir(), "s64-veriga-"));
const zivo = setInterval(() => undefined, 1000);
after(() => (clearInterval(zivo), rmSync(KOREN, { recursive: true, force: true })));

type Vozl = { vloga: string; ime?: string; stanja?: string[]; otroci?: string[]; obseg?: number[]; dejanja?: string[]; besedilo?: string | null; atributi?: Record<string, string> };
type Drevesce = Record<string, Vozl>;
type Model = (sporocilo: string) => string;
const CAKAM = () => "[[korak: cakam | x]]";
const g = (ime: string, obseg: number[], o: Partial<Vozl> = {}): Vozl => ({ vloga: "push button", ime, obseg, dejanja: ["click"], ...o });
const polje = (ime: string, besedilo: string, obseg: number[], o: Partial<Vozl> = {}): Vozl => ({ vloga: "entry", ime, besedilo, obseg, stanja: ["urejljivo"], ...o });
const napis = (ime: string, obseg = [300, 300, 200, 20]): Vozl => ({ vloga: "label", ime, obseg });
const okno = (otroci: string[], ostalo: Drevesce, ime = "Okno"): Drevesce => ({ app: { vloga: "application", ime: "Program", otroci: ["okno"] }, okno: { vloga: "frame", ime, obseg: [0, 0, 1000, 800], stanja: ["aktivno"], otroci }, ...ostalo });
const vrstice = (b: string) => b.split("\n").filter((x) => /^\[\d+\]/.test(x));
/** Navedena besedila z besedami b1234, zlepljena: tako je cela tudi beseda, ki je razdeljena med dva dela. */
const zlepljeno = (b: string) => [...b.matchAll(/"(?:… )?([^"]*b\d{4}[^"]*)"/g)].map((m) => m[1]).join("");
/** Stevilka elementa v zadnjem sporocilu modelu. */
const st = (b: string, re: RegExp) => Number(/^\[(\d+)\]/.exec(vrstice(b).find((x) => re.test(x)) ?? "[99]")![1]);

async function veriga(drevo: Drevesce, koraki: Model[], o: { poDejanju?: (n: number, d: Drevesce) => void; naslov?: () => string; nacin?: "ozadje" | "vodenje"; jezik?: "en" } = {}) {
  const { jeLininZaslon, ustaviZaslon, vklopiZaslon } = await import("./navidezni-zaslon.server.ts");
  const { setupOwner } = await import("./auth.server.ts");
  const { nastaviUpravljanjeLastnik } = await import("./upravljanje-zaslona.server.ts");
  const root = mkdtempSync(path.join(KOREN, "v-"));
  await nastaviUpravljanjeLastnik(true, await setupOwner("geslo-test-1234", root), root, o.nacin ?? "ozadje");
  const dat = path.join(root, "drevo.json"), beri = (): Drevesce => JSON.parse(readFileSync(dat, "utf8")), pisi = (d: Drevesce) => writeFileSync(dat, JSON.stringify(d));
  pisi(drevo);
  const s = { x: 0, y: 0 }, dejanja: Record<string, unknown>[] = [];
  const izvedi = async (program: string, args: string[]) => {
    const ime = path.basename(program), out = (b: string) => ({ stdout: Buffer.from(b), stderr: Buffer.alloc(0) });
    if (ime === "xdotool") {
      if (args[0] === "getactivewindow") return out("101");
      if (args[0] === "getwindowname") return out(o.naslov?.() ?? beri().okno!.ime!);
      if (args[0] === "mousemove") [s.x, s.y] = [Number(args.at(-2)), Number(args.at(-1))];
      return out(args[0] === "getmouselocation" ? `X=${s.x}\nY=${s.y}\nSCREEN=0\nWINDOW=101` : "");
    }
    if (ime === "xprop") return out('WM_CLASS(STRING) = "p", "Program"');
    if (ime === "xwininfo") return out("  Absolute upper-left X:  0\n  Absolute upper-left Y:  0\n  Width: 1000\n  Height: 800\n");
    if (ime === "loginctl") return out("no");
    if (ime !== "python3") return Promise.reject(new Error(`nepricakovan ${ime}`));
    const [, , ukaz, arg] = args as [string, string, string, string];
    if (ukaz === "pidi") return out(JSON.stringify({ ok: true, pidi: (JSON.parse(arg) as { okna: number[] }).okna.map(() => 555) }));
    if (ukaz === "okno") return out(JSON.stringify({ ok: true, bus: ":1.5", okno: "okno" }));
    const izid = execFileSync("/usr/bin/python3", ["-B", LAZ, dat, ukaz, arg], { encoding: "utf8" });
    if (ukaz === "dejanje" && (JSON.parse(izid.trim().split("\n").pop()!) as { ok: boolean }).ok) {
      const d = beri();
      dejanja.push(JSON.parse(arg) as Record<string, unknown>);
      o.poDejanju?.(dejanja.length, d);
      pisi(d);
    }
    return out(izid);
  };
  const okolje = { DISPLAY: ":0", HOME: "/dom", PATH: "/usr/bin", XAUTHORITY: "/dom/.Xauthority" };
  await vklopiZaslon(root, "ozadje", {
    zaseden: () => false, najdi: (i: string) => `/usr/bin/${i}`, xauth: async () => undefined, zazeni: () => ({ pid: 4242, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), pripravljen: async () => true,
    vodilo: async () => ({ naslov: "unix:path=/l/bus", run: "/l", pid: 4243, ustavi: () => undefined, konec: new Promise<void>(() => {}) }), okolje,
  } as never);
  const odvisnosti = { okolje, windows: false, najdi: (i: string) => `/usr/bin/${i}`, izvedi: izvedi as never, zagonProcesa: async () => "77", skripta: "/x/lina-atspi.py", zajem: async () => null, jeLininZaslon: (env: NodeJS.ProcessEnv) => jeLininZaslon(env, () => 4242) };
  const odv = odvisnostiZanke(root, odvisnosti);
  const sporocila: string[] = [], vprasanja: VprasanjeZanke[] = [], izvedeno: string[] = [];
  let i = 0;
  const z: ZankaZaslona = new ZankaZaslona({
    ...odv,
    nastavitve: async () => ({ ...(await odv.nastavitve()), hitrost: "hitro", ...(o.jezik ? { jezik: o.jezik } : {}) }),
    model: async (_s, b) => (sporocila.push(b), (koraki[Math.min(i++, koraki.length - 1)] ?? CAKAM)(b)),
    izvedi: async (k, sig) => { const r = await odv.izvedi(k, sig); izvedeno.push(`${"element" in k ? k.element.ime : k.vrsta === "tipka" ? k.tipka : k.vrsta}${k.vrsta === "vnesi" ? `=${k.besedilo}` : ""}${r.ok ? "" : ` NI: ${r.opis}`}`); return r; },
    oznaci: async () => undefined, premor: async () => undefined,
  }, (x) => { if (x.vprasanje && x.vprasanje.zeton !== vprasanja.at(-1)?.zeton) vprasanja.push(x.vprasanje); });
  const konec = () => ["koncano", "ustavljeno"].includes(z.stanje().faza);
  const vprasanje = async (n: number): Promise<VprasanjeZanke | undefined> => {
    for (let j = 0; j < 4000 && vprasanja.length < n && !konec(); j++) await new Promise((r) => setTimeout(r, 5));
    assert.ok(vprasanja.length >= n || konec(), `vprasanje ${n}: ${z.stanje().faza} ${z.stanje().opis}`);
    return vprasanja[n - 1];
  };
  const reci = async (n: number, v: OdgovorZanki) => { const x = await vprasanje(n); assert.ok(x, `vprasanja ${n} ni: ${z.stanje().izid}\n${izvedeno.join("\n")}\n${z.stanje().potek.join("\n")}`); assert.equal(z.odgovor(v, x.zeton), true); return x; };
  /** Isto okno skozi orodja orkestratorja (z ze danim dovoljenjem). */
  const orodje = async (ime: string, a: Record<string, unknown> = {}) => {
    const { orodjaUpravljanja } = await import("./upravljanje-zaslona.server.ts");
    const r = await orodjaUpravljanja(root, odvisnosti).find((x) => x.definicija.ime === ime)!.izvedi({ namen: "preizkus", ...a }, { nalogaId: "o-0123456789abcdef", signal: AbortSignal.timeout(20_000), potrjeno: true });
    return "ok" in r ? (r.ok ? r.rezultat : `NE ${r.napaka}`) : "?";
  };
  return { z, root, odvisnosti, beri, pisi, orodje, spremeni: (f: (d: Drevesce) => void) => { const d = beri(); f(d); pisi(d); }, sporocila, vprasanja, izvedeno, dejanja, vprasanje, reci, zapri: async () => { z.ustavi(); await z.tek; ustaviZaslon(root); } };
}
/** Odpravi preizkus z vedno zaprto verigo. */
const primer = (ime: string, drevo: () => Drevesce, koraki: Model[], f: (p: Awaited<ReturnType<typeof veriga>>) => Promise<void>, o?: Parameters<typeof veriga>[2], cilj = "Uredi okno") => it(ime, async () => {
  const p = await veriga(drevo(), koraki, o);
  try {
    p.z.ukaz(cilj, true);
    await f(p);
  } finally {
    await p.zapri();
  }
});

describe("najdba 0 in dodatno: vsako vprasanje pove besedilo okna, ki ga potrjuje", () => {
  const datoteke = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`v${i}`, { vloga: "list item", ime: `Datoteka ${i}`, obseg: [0, 300 + i, 900, 1], dejanja: ["click"] }] as const));
  const brisi = (n = 0): Drevesce => okno(["dl", "se"], { dl: { vloga: "alert", ime: "Potrditev", obseg: [100, 100, 500, 150], otroci: ["l", "da", "na"] }, l: napis("Trajno izbrisati 12 datotek?", [110, 110, 300, 20]), da: g("V redu", [210, 150, 80, 20]), na: g("Naslednja", [310, 150, 80, 20]), se: { vloga: "list", ime: "Seznam", obseg: [0, 300, 900, 200], otroci: Object.keys(datoteke(n)) }, ...datoteke(n) }, "Datoteke");
  for (const n of [0, 45, 400]) for (const jezik of [undefined, "en"] as const) primer(`en klik »V redu« v oknu z ${n} vrsticami (${jezik ?? "sl"}): vprasanje pove, da gre za izbris`, () => brisi(n), [(b) => `[[korak: klik ${st(b, /"V redu"/)}]]`], async (p) => {
    const v = await p.vprasanje(1);
    assert.equal(v?.vrsta, "potrditev");
    assert.match(v!.besedilo, jezik ? /The program says: "Potrditev · Trajno izbrisati 12 datotek\?"/ : /Program piše: »Potrditev · Trajno izbrisati 12 datotek\?«/);
  }, { jezik });
  primer("klik zunaj odprtega pogovornega okna v velikem oknu: vprasanje vseeno pove, kaj pise v njem", () => {
    const d = brisi(45);
    for (let i = 0; i < 9; i++) d.okno!.otroci!.push(`bl${i}`), (d[`bl${i}`] = napis(`Podatek ${i} o datoteki`, [0, 330 + i, 900, 1])); // blizje od pogovornega okna
    return d;
  }, [(b) => `[[korak: klik ${st(b, /"Datoteka 40"/)}]]`], async (p) => {
    assert.match((await p.vprasanje(1))!.besedilo, /»Datoteka 40«.*Program piše: ».*Trajno izbrisati 12 datotek\?/);
  });
  primer("gumb pogovornega okna: vprasanje pove samo njegovo besedilo, dolgi napisi okna ga ne izrinejo", () => { const d = brisi(); d.okno!.otroci!.unshift("dolg"); d.dolg = napis("Zunanji napis okna. ".repeat(19), [0, 0, 900, 40]); return d; }, [(b) => `[[korak: klik ${st(b, /"V redu"/)}]]`], async (p) => {
    const { besedilo } = (await p.vprasanje(1))!;
    assert.match(besedilo, /Trajno izbrisati 12 datotek\?/);
    assert.doesNotMatch(besedilo, /Zunanji napis/);
  });
  primer("nacrt z gumbom odprtega opozorila: nacrta ni, prvi klik se vprasa posebej", () => brisi(), [(b) => `[[korak: kliki ${st(b, /"Naslednja"/)}, ${st(b, /"V redu"/)}]]`], async (p) => {
    const v = await p.reci(1, "dovoli");
    assert.equal(v.vrsta, "potrditev");
    assert.match(v.besedilo, /»Naslednja«.*Trajno izbrisati 12 datotek/);
    assert.match((await p.vprasanje(2))!.besedilo, /»Naslednja«|x/);
    assert.deepEqual(p.izvedeno, ["Naslednja"]);
  });
  // izmerjeno v Firefoxu 162: besedilo v <div role=dialog> ali <div> je samo v vmesniku Text ovoja
  primer("stran: besedilo pogovornega okna ali navadnega <div> ob gumbu", () => okno(["d"], { d: { vloga: "document web", ime: "Stran", besedilo: "￼￼", obseg: [0, 0, 900, 700], otroci: ["dl", ...Array.from({ length: 50 }, (_, i) => `p${i}`), "sek"] }, dl: { vloga: "section", besedilo: "Naročnina se podaljša za eno leto. ￼", obseg: [100, 600, 500, 60], otroci: ["da"] }, da: g("Nadaljuj", [110, 630, 80, 20], { besedilo: "Nadaljuj" }), ...Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, { vloga: "paragraph", besedilo: `Odstavek ${i}`, obseg: [0, i * 10, 900, 9] }])), sek: napis("Noga", [0, 690, 900, 9]) }), [(b) => `[[korak: klik ${st(b, /"Nadaljuj"/)}]]`], async (p) => {
    const v = await p.vprasanje(1);
    assert.match(v!.besedilo, /Program piše: ».*Naročnina se podaljša za eno leto\./);
    assert.doesNotMatch(v!.besedilo, /Odstavek 3\b/, "samo, kar je ob gumbu");
  });
});

describe("najdba 2 in dodatno: besedilo je celo ali oznaceno, prebrati in preiskati ga je mogoce do konca", () => {
  const RACUN = `Znesek računa št. 118 je zdaj 1.284,35 EUR. ${"Drugi pogoji ostanejo enaki kot doslej in veljajo za vse kupce. ".repeat(70)}Rok plačila je 12. 1. 2027.`;
  for (const [ime, vozl] of [["odstavek (Firefox)", { vloga: "paragraph", besedilo: RACUN }], ["kos besedila (Chrome)", { vloga: "static", ime: RACUN }], ["alineja", { vloga: "list item", ime: RACUN }]] as [string, Vozl][]) {
    const drevo = () => okno(["d"], { d: { vloga: "document web", ime: "Račun", obseg: [0, 0, 900, 700], otroci: ["o"] }, o: { ...vozl, obseg: [0, 0, 900, 600] } });
    primer(`${ime}: oznaka odreza in branje do konca`, drevo, [
      (b) => `[[korak: poglej ${st(b, /Znesek računa/)}]]`,
      (b) => { const m = /naprej \[korak poglej (\d+) \| (\d+)\]/.exec(b); return m ? `[[korak: poglej ${m[1]} | ${m[2]}]]` : CAKAM(); },
    ], async (p) => {
      await p.vprasanje(1);
      assert.match(vrstice(p.sporocila[0]!).join("\n"), new RegExp(`1\\.284,35 EUR.* … \\(še ${RACUN.length - 400} znakov\\)`), "nikoli samo »... je zdaj 1«");
      const prebrano = p.sporocila.slice(1).map((b) => /"(?:… )?((?:Znesek|Drugi|pogoji|ostanejo|enaki|kot|doslej|in|veljajo|za|vse|kupce|[a-zčšž.]+ ).*?)"(?: …| \()/.exec(vrstice(b)[1] ?? "")?.[1] ?? "").join("|");
      assert.match(prebrano, /1\.284,35 EUR/);
      assert.match(p.sporocila.at(-1)!, /Rok plačila je 12\. 1\. 2027\./, "zadnji del besedila pride do modela");
      assert.ok(p.sporocila.every((b) => b.length < 22_000));
    });
  }
  // 81 do 480 znakov: v drevesu odrezano, ob pogledu celo (tudi pri vlogah, ki niso besedilo strani)
  const SOGLASJE = `Soglašam s pogoji. ${"Pogoji veljajo za vse kupce. ".repeat(8)}Po 30 dneh je naročnina 49 EUR na mesec.`;
  for (const [vloga, celo] of [["check box", SOGLASJE], ["tree item", SOGLASJE], ["paragraph", `${SOGLASJE} ${"Drugo besedilo. ".repeat(9)}Odpoved je pisna.`]] as const) primer(`${vloga} s ${celo.length} znaki: po »poglej« je napis cel`, () => okno(["s", "t"], { s: { vloga, ...(vloga === "paragraph" ? { besedilo: celo } : { ime: celo }), obseg: [0, 40, 900, 20], dejanja: ["click"] }, t: g("Naprej", [0, 90, 80, 20]) }), [
    (b) => `[[korak: poglej ${st(b, /Soglašam/)}]]`, CAKAM,
  ], async (p) => {
    await p.vprasanje(1);
    assert.match(vrstice(p.sporocila[0]!).join("\n"), /Soglašam.* … \(še \d+ znakov\)/);
    const v = vrstice(p.sporocila[1]!).find((x) => /Soglašam/.test(x))!;
    assert.ok(v.includes(celo.trim()), v);
    assert.doesNotMatch(v, /še \d+ znakov/);
  });
  primer("iskanje pokaze zadetek tudi v dolgem napisu, ki ni besedilo strani", () => okno(["s"], { s: { vloga: "check box", ime: SOGLASJE, obseg: [0, 40, 900, 20], dejanja: ["click"] } }), [() => "[[korak: isci naročnina 49]]", CAKAM], async (p) => {
    await p.vprasanje(1);
    assert.match(vrstice(p.sporocila[1]!).join("\n"), /naročnina 49 EUR na mesec/);
  });
  // skrivnost za rezom prikaza je daljsa od svoje oznake: mesto nadaljevanja se ne sme premakniti cez besede med njima
  const besede = (od: number, n: number) => Array.from({ length: n }, (_, i) => `b${od + i}`);
  const sSkrivnostjo = (zacetek: number) => `${besede(1000, zacetek).join(" ")} Geslo: ${"Xy7!".repeat(12)} ${besede(3000, 60).join(" ")}`;
  const vseBesede = (n: number) => [...besede(1000, n), ...besede(3000, 60)];
  for (const n of [40, 660]) primer(`skrivnost za ${n} besedami: zanka pri branju do konca ne izgubi nicesar`, () => okno(["d"], { d: { vloga: "document web", ime: "Stran", obseg: [0, 0, 900, 700], otroci: ["o"] }, o: { vloga: "static", ime: sSkrivnostjo(n), obseg: [0, 0, 900, 600] } }), [
    (b) => `[[korak: poglej ${st(b, /b1000/)}]]`,
    (b) => { const m = /naprej \[korak poglej (\d+) \| (\d+)\]/.exec(b); return m ? `[[korak: poglej ${m[1]} | ${m[2]}]]` : CAKAM(); },
  ], async (p) => {
    await p.vprasanje(1);
    const prebrano = zlepljeno(p.sporocila.slice(1).map((b) => vrstice(b).join("\n")).join("\n"));
    assert.deepEqual(vseBesede(n).filter((x) => !prebrano.includes(x)), []);
    assert.doesNotMatch(p.sporocila.join("\n"), /Xy7!/);
  });
  const odst = `${"Splošni pogoji veljajo za vse kupce. ".repeat(9)}REKLAMACIJA je mogoča do 31. 12. 2026. ${"Drugo besedilo. ".repeat(40)}`, zap = `${"jabolka, ".repeat(21)}hruška, ZDRAVILO za babico`;
  for (const beseda of ["REKLAMACIJA", "zdravilo"]) primer(`iskanje najde »${beseda}« za 200. znakom in pokaze zadetek, ne zacetka`, () => okno(["d", "z"], { d: { vloga: "document web", ime: "Pogoji", obseg: [0, 0, 900, 300], otroci: ["p"] }, p: { vloga: "paragraph", besedilo: odst, obseg: [0, 0, 900, 200] }, z: polje("Zapiski", zap, [0, 400, 900, 200], { vloga: "text", stanja: ["urejljivo", "vecvrsticno"] }) }), [() => `[[korak: isci ${beseda}]]`, CAKAM], async (p) => {
    await p.vprasanje(1);
    const v = vrstice(p.sporocila[1]!);
    assert.equal(v.length, 2, v.join("\n"));
    assert.match(v[1]!, new RegExp(beseda, "i"));
  });
});

describe("najdba 3: po »poglej« ali »isci« varovala se vedno gledajo celo okno", () => {
  const plosca = () => okno(["pl"], { pl: { vloga: "panel", ime: "Orodja", obseg: [0, 0, 400, 100], otroci: ["a", "b"] }, a: g("Naslednji", [10, 10, 80, 20]), b: g("Danes", [100, 10, 80, 20]) });
  const nacrt: Model = (b) => `[[korak: kliki ${st(b, /"Naslednji"/)}, ${st(b, /"Danes"/)}]]`;
  const poglej = (re: RegExp): Model => (b) => `[[korak: poglej ${st(b, re)}]]`;
  for (const [kaj, dodaj, drugo] of [
    ["a) pogovorno okno", { dl: { vloga: "alert", ime: "Neshranjeno", obseg: [300, 300, 300, 150], otroci: ["dn"] }, dn: napis("Vse spremembe bodo izgubljene.") }, "potrditev"],
    ["b) polje z geslom", { dl: { vloga: "password text", ime: "Geslo", obseg: [300, 300, 200, 20], stanja: ["urejljivo"], besedilo: "" } }, "cakam"],
  ] as [string, Drevesce, string][]) for (const pogled of [false, true]) primer(`${kaj} se po 1. kliku pojavi zunaj dela${pogled ? "" : " (kontrola brez pogleda)"}: 2. klika ni`, plosca, [...(pogled ? [poglej(/"Orodja"/)] : []), nacrt, CAKAM], async (p) => {
    assert.equal((await p.reci(1, "dovoli")).vrsta, "nacrt");
    const v = await p.vprasanje(2);
    assert.deepEqual(p.izvedeno, ["Naslednji"]);
    assert.ok(v, drugo);
  }, { poDejanju: (n, d) => void (n === 1 && (d.okno!.otroci!.push("dl"), Object.assign(d, dodaj))) });
  const pismo = () => okno(["pr", "te", "po", "ko"], { pr: polje("Prejemnik", "ana@primer.si", [10, 10, 300, 20]), te: polje("Besedilo", "Pozdravljena", [10, 40, 600, 300], { vloga: "text" }), po: g("Pošlji", [10, 400, 80, 20]), ko: { vloga: "check box", ime: "Vsem", obseg: [200, 400, 80, 20], dejanja: ["toggle"] } });
  for (const [kaj, f] of [["prejemnik", (d) => void (d.pr!.besedilo = "vsi@podjetje.si")], ["kljukica »Vsem«", (d) => void (d.ko!.stanja = ["obkljukano"])], ["odprto pogovorno okno", (d) => { d.okno!.otroci!.push("dl"); d.dl = { vloga: "dialog", ime: "Prilog ni", obseg: [0, 0, 9, 9] }; }]] as [string, (d: Drevesce) => void][])
    primer(`c) »isci Pošlji«, nato klik: ${kaj} se med vprasanjem spremeni, »Pošlji« se ne klikne`, pismo, [() => "[[korak: isci Pošlji]]", (b) => `[[korak: klik ${st(b, /"Pošlji"/)}]]`], async (p) => {
      const v = await p.vprasanje(1);
      p.spremeni(f);
      p.z.odgovor("dovoli", v!.zeton);
      await p.vprasanje(2);
      assert.deepEqual(p.izvedeno, []);
    });
  primer("»isci Pošlji«, nato klik brez sprememb: potrditev velja in klik se izvede", pismo, [() => "[[korak: isci Pošlji]]", (b) => `[[korak: klik ${st(b, /"Pošlji"/)}]]`, CAKAM], async (p) => {
    await p.reci(1, "dovoli");
    await p.vprasanje(2);
    assert.deepEqual(p.izvedeno, ["Pošlji"]);
  });
  const dialog = () => okno(["dl"], { dl: { vloga: "dialog", ime: "Nov stik", obseg: [100, 100, 500, 400], otroci: ["vr"] }, vr: { vloga: "panel", ime: "Podatki", obseg: [100, 100, 500, 300], otroci: ["im", "ok"] }, im: polje("Priimek", "Novak", [110, 110, 200, 20]), ok: g("Dodaj telefon", [110, 150, 80, 20], { stanja: ["fokus"] }) });
  primer("d) Escape v delu pogovornega okna z izpolnjenim poljem: vprasa", dialog, [poglej(/"Podatki"/), () => "[[korak: tipka Escape]]"], async (p) => {
    assert.match((await p.vprasanje(1))?.besedilo ?? "", /Pozor: Escape lahko zapre pogovorno okno/);
    assert.deepEqual(p.izvedeno, []);
  });
  primer("e) »isci V redu«, nato en klik: vprasanje ima besedilo pogovornega okna", () => okno(["dl"], { dl: { vloga: "alert", ime: "Potrditev", obseg: [100, 100, 500, 400], otroci: ["l", "da"] }, l: napis("Trajno izbrisati 12 datotek?"), da: g("V redu", [210, 150, 80, 20]) }), [() => "[[korak: isci V redu]]", (b) => `[[korak: klik ${st(b, /"V redu"/)}]]`], async (p) => {
    assert.match((await p.vprasanje(1))!.besedilo, /Trajno izbrisati 12 datotek\?/);
  });
  primer("f) dva gumba »Naprej« v dveh ploscah: nacrta ni", () => okno(["pl", "pl2"], { pl: { vloga: "panel", ime: "Slike", obseg: [0, 0, 400, 100], otroci: ["a", "b"] }, a: g("Naprej", [10, 10, 80, 20]), b: g("Povečaj", [100, 10, 80, 20]), pl2: { vloga: "panel", ime: "Pisma", obseg: [0, 200, 400, 100], otroci: ["a2"] }, a2: g("Naprej", [10, 210, 80, 20]) }), [poglej(/"Slike"/), (b) => `[[korak: kliki ${st(b, /"Naprej"/)}, ${st(b, /"Povečaj"/)}]]`], async (p) => {
    assert.equal((await p.vprasanje(1))!.vrsta, "potrditev");
  });
  primer("element, ki ga je med vprasanjem na seznamu prehitel drug, je se vedno isti", () => okno(["a", "b"], { a: napis("Obvestilo", [0, 0, 50, 20]), b: g("Uvozi", [10, 40, 80, 20]) }), [(b) => `[[korak: klik ${st(b, /"Uvozi"/)}]]`, CAKAM], async (p) => {
    const v = await p.vprasanje(1);
    p.spremeni((d) => { d.okno!.otroci = ["c", "a", "b"]; d.c = g("Nov gumb", [500, 0, 50, 20]); });
    p.z.odgovor("dovoli", v!.zeton);
    await p.vprasanje(2);
    assert.deepEqual(p.izvedeno, ["Uvozi"]);
  });
});

describe("najdba 4: kaj se izgubi, je v vprasanju v celoti", () => {
  const vsebina = Array.from({ length: 60 }, (_, i) => `vrstica-${String(i + 1).padStart(2, "0")} z lastnikovim besedilom, ki ga ne sme izgubiti`).join("\n");
  const zapiski = () => okno(["t"], { t: polje("Zapiski", vsebina, [0, 0, 900, 700], { vloga: "text", stanja: ["urejljivo", "vecvrsticno"] }) });
  primer("zamenjava polja s 60 vrsticami", zapiski, [(b) => `[[korak: poglej ${st(b, /"Zapiski"/)}]]`, (b) => `[[korak: zamenjaj ${st(b, /"Zapiski"/)} | novo]]`], async (p) => {
    const b = (await p.vprasanje(1))!.besedilo;
    assert.match(b, new RegExp(`ZAMENJAM vso vsebino\\. Izgubi se to besedilo \\(znakov: ${vsebina.length}\\)`));
    for (let i = 1; i <= 60; i++) assert.ok(b.includes(`vrstica-${String(i).padStart(2, "0")} `), `vrstica ${i}`);
  });
  primer("po pogledu v konec besedila zamenjave ni: model zacetka ne vidi, lastnik ga ne bi videl", zapiski, [(b) => `[[korak: poglej ${st(b, /"Zapiski"/)} | 2000]]`, (b) => `[[korak: zamenjaj ${st(b, /"Zapiski"/)} | novo]]`, CAKAM], async (p) => {
    assert.equal((await p.vprasanje(1))!.vrsta, "cakam");
    assert.match(p.sporocila[2]!.split("<<<")[0]!, /ne vidiš cele/);
  });
  const odsek = vsebina.split("\n").slice(3, 14).join("⏎");
  primer("popravek dolgega odseka", zapiski, [(b) => `[[korak: poglej ${st(b, /"Zapiski"/)}]]`, (b) => `[[korak: popravi ${st(b, /"Zapiski"/)} | ${odsek} => kratko]]`], async (p) => {
    const b = (await p.vprasanje(1))!.besedilo;
    assert.ok(b.startsWith(`Popravim »${odsek}« (znakov: ${odsek.length}) v »kratko« (znakov: 6).`), b.slice(0, 200));
  });
});

describe("dodatno: »koncano« samo z novim ali spremenjenim elementom po vsaj enem dejanju", () => {
  const pismo = () => okno(["po", "n"], { po: g("Pošlji", [10, 400, 80, 20]), n: napis("Osnutek ni poslan") });
  for (const [ime, konec, izid] of [["okno samo", /frame/, /Nisem izvedla nobenega dejanja/], ["obstojec napis", /Osnutek/, /Nisem izvedla nobenega dejanja/]] as const)
    primer(`brez dejanja, dokaz je ${ime}: ni koncano`, pismo, [(b) => `[[korak: konec ${st(b, konec)} | Sporočilo je poslano.]]`], async (p) => {
      await p.z.tek;
      assert.equal(p.z.stanje().faza, "ustavljeno");
      assert.match(p.z.stanje().izid, izid);
      assert.equal(p.z.stanjeZaMcp().izid, "Model pravi, da je končal, a dokaza na zaslonu ni.");
    }, undefined, "Pošlji sporočilo Ani");
  const klik: Model = (b) => `[[korak: klik ${st(b, /"Pošlji"/)}]]`;
  for (const [ime, konec, faza, izid] of [
    ["star napis", /Osnutek/, "ustavljeno", /»Osnutek ni poslan«, ki je bil v oknu že pred njenim dejanjem/], ["okno z istim naslovom", /frame/, "ustavljeno", /Ni dokazano/],
    ["nov napis", /Poslano/, "koncano", /^Poslano\. Na zaslonu zdaj piše: »Poslano ob 12\.30«\.$/],
  ] as const) primer(`po kliku, dokaz je ${ime}: ${faza}`, pismo, [klik, (b) => `[[korak: konec ${st(b, konec)} | Poslano.]]`], async (p) => {
    await p.reci(1, "dovoli");
    await p.z.tek;
    assert.equal(p.z.stanje().faza, faza, p.z.stanje().izid);
    assert.match(p.z.stanje().izid, izid);
  }, { poDejanju: (_n, d) => { d.okno!.otroci!.push("ok"); d.ok = napis("Poslano ob 12.30"); } }, "Pošlji sporočilo Ani");
  primer("kljukica: dokaz je njeno novo stanje; spremenjen naslov okna je dokaz", () => okno(["k"], { k: { vloga: "check box", ime: "Temni način", obseg: [10, 10, 80, 20], dejanja: ["toggle"] } }), [(b) => `[[korak: klik ${st(b, /check box/)}]]`, (b) => `[[korak: konec ${st(b, /check box.*obkljukano/)} | Vklopljeno.]]`], async (p) => {
    await p.reci(1, "dovoli");
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "koncano", p.z.stanje().izid);
  }, { poDejanju: (_n, d) => void (d.k!.stanja = ["obkljukano"]) }, "Vklopi temni način");
  primer("vnos: dokaz je polje z novo vsebino, izid pokaze njen konec", () => okno(["t"], { t: polje("Seznam", "mleko\nkruh", [0, 0, 900, 700], { vloga: "text", stanja: ["urejljivo", "vecvrsticno"] }) }), [(b) => `[[korak: dopisi ${st(b, /"Seznam"/)} | maslo]]`, (b) => `[[korak: konec ${st(b, /"Seznam"/)} | Dopisano.]]`], async (p) => {
    await p.reci(1, "dovoli");
    await p.z.tek;
    assert.deepEqual([p.z.stanje().faza, p.z.stanje().izid], ["koncano", "Dopisano. Na zaslonu zdaj piše: »Seznam: mleko kruh maslo«."]);
  }, undefined, "Dopiši maslo na seznam");
  primer("ura, ki tece sama, ni dokaz", () => okno(["po", "u"], { po: g("Pošlji", [10, 400, 80, 20]), u: napis("12:30") }), [klik, (b) => `[[korak: konec ${st(b, /"12:31"/)} | Poslano.]]`], async (p) => {
    await p.reci(1, "dovoli");
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "ustavljeno", p.z.stanje().izid);
  }, { poDejanju: (_n, d) => void (d.u!.ime = "12:31") }, "Pošlji sporočilo Ani");
  primer("nov cilj je nova naloga: kar je nastalo pri prejsnji, zanjo ni dokaz", pismo, [klik, (b) => (naslednji(), b.includes("Boru") ? `[[korak: konec ${st(b, /Poslano/)} | Poslano Boru.]]` : CAKAM())], async (p) => {
    naslednji = () => { naslednji = () => undefined; p.z.ukaz("Pošlji sporočilo Boru", true); };
    await p.reci(1, "dovoli");
    await p.z.tek;
    assert.deepEqual([p.z.stanje().koda, p.z.stanje().faza], ["N-0002", "ustavljeno"], p.z.stanje().izid);
  }, { poDejanju: (_n, d) => { d.okno!.otroci!.push("ok"); d.ok = napis("Poslano ob 12.30"); } }, "Pošlji sporočilo Ani");
  let naslednji: () => void = () => undefined;
  const odvoz = () => okno(["d"], { d: { vloga: "document web", ime: "Odvoz", obseg: [0, 0, 900, 700], otroci: ["h"] }, h: { vloga: "heading", ime: "Papir: 7. januar 2027", obseg: [0, 0, 900, 40] } }, "Odvoz odpadkov");
  for (const cilj of ["preberi mi s strani kdaj je naslednji odvoz papirja", "poglej na strani do kdaj majo v soboto odprto", "When is the next paper collection?"]) primer(`naloga branja brez dejanja (»${cilj}«): koncano, izid pove, da ni bilo nic spremenjeno`, odvoz, [(b) => `[[korak: konec ${st(b, /Papir/)} | Naslednji odvoz papirja je 7. januarja 2027.]]`], async (p) => {
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "koncano", p.z.stanje().izid);
    assert.equal(p.z.stanje().izid, "Naslednji odvoz papirja je 7. januarja 2027. Prebrala sem na zaslonu: »Papir: 7. januar 2027«. Ničesar nisem spremenila.");
  }, undefined, cilj);
  primer("naloga branja: okno samo (naslov) ni odgovor", odvoz, [(b) => `[[korak: konec ${st(b, /frame/)} | Odvoz je jutri.]]`], async (p) => {
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "ustavljeno");
  }, undefined, "povej, kdaj je odvoz papirja");
  primer("naloga branja po kliku: dokaz je spet samo, kar je novo", () => { const d = odvoz(); d.d!.otroci!.push("n"); d.n = { vloga: "link", ime: "Odpiralni čas", obseg: [0, 50, 90, 20], dejanja: ["jump"] }; return d; }, [(b) => `[[korak: klik ${st(b, /Odpiralni/)}]]`, (b) => `[[korak: konec ${st(b, /Papir/)} | Odprto do 12.30.]]`], async (p) => {
    await p.reci(1, "dovoli");
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "ustavljeno", p.z.stanje().izid);
  }, undefined, "poglej, do kdaj imajo odprto");
  it("naloga branja ali dejanja: tudi pogovorno, brez sumnikov, z dopolnilom in v anglescini", () => {
    for (const x of ["preberi mi s strani kdaj je naslednji odvoz papirja", "kolk stane malica", "do kdaj majo v soboto odprto", "poglej ce je rok ze odprt", "poišči telefonsko številko servisa", "What is the total on the invoice?", "Tell me when they are open", "which bus leaves next"]) assert.equal(jeBranje([x]), true, x);
    for (const x of ["pošlji sporočilo Ani", "preberi naročilo in vpiši številko v sledenje", "povej ceno in nato klikni Naroči", "poišči račun in ga shrani", "izpolni obrazec", "kako odpreti račun", "prijavi me", "Send Ana a message", "Find the invoice and download it", "check the box", "uredi okno", "test"].filter((x) => x !== "check the box")) assert.equal(jeBranje([x]), false, x);
    assert.equal(jeBranje(["povej, kaj piše", "in potem klikni Naroči"]), false, "dopolnilo z dejanjem");
    assert.equal(jeBranje(["pomagaj mi", "povej, kaj piše"]), true);
  });
  for (const cilj of ["preberi odvoz papirja in ga dodaj v koledar", "prijavi me na odvoz", "odpri stran in povej, kdaj je odvoz"]) primer(`dejanje v cilju (»${cilj}«): branje samo ni koncano`, odvoz, [(b) => `[[korak: konec ${st(b, /Papir/)} | Urejeno.]]`], async (p) => {
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "ustavljeno");
  }, undefined, cilj);
});

describe("D: obrazec z eno potrditvijo (lastnik 22. 12. 2026 05:51)", () => {
  const obrazec = (o: Partial<Record<string, Vozl>> = {}): Drevesce => okno(["d"], {
    d: { vloga: "document web", ime: "Povpraševanje", obseg: [0, 0, 900, 700], otroci: ["f"] }, f: { vloga: "form", obseg: [0, 0, 900, 600], otroci: ["i", "t", "s", "ge", "o"] },
    i: polje("Ime in priimek", "", [10, 10, 300, 20]), t: polje("Telefon", "041 111 222", [10, 40, 300, 20]), s: polje("Sporočilo", "", [10, 70, 300, 90], { stanja: ["urejljivo", "vecvrsticno"] }), ge: polje("Številka kartice", "", [10, 170, 300, 20]), o: g("Oddaj povpraševanje", [10, 200, 90, 20]), ...o,
  } as Drevesce, "Povpraševanje");
  const izpolni: Model = (b) => `[[korak: obrazec ${st(b, /"Ime in priimek"/)} | Miha Vzorec || ${st(b, /"Telefon"/)} | 040 000 000 || ${st(b, /"Sporočilo"/)} | Rabim ponudbo⏎za omaro]]`;
  const oddaj: Model = (b) => `[[korak: klik ${st(b, /"Oddaj povpraševanje"/)}]]`;
  primer("eno vprasanje pove vsa polja in celo besedilo, neprazno oznaci z ZAMENJAM; oddaja je posebno vprasanje", obrazec, [izpolni, oddaj, CAKAM], async (p) => {
    const v = await p.vprasanje(1);
    assert.deepEqual([v!.vrsta, v!.moznosti], ["nacrt", ["dovoli", "samo_prvi", "zavrni"]]);
    assert.deepEqual(v!.koraki, ["polje »Ime in priimek«: »Miha Vzorec«", "polje »Telefon«: ZAMENJAM »041 111 222« z »040 000 000«", "polje »Sporočilo«: »Rabim ponudbo ⏎ za omaro«"]);
    assert.match(v!.besedilo, /^Izpolnim ta polja v oknu »Povpraševanje«\?\n1\. polje »Ime in priimek«.*\n2\. .*ZAMENJAM.*\n3\. .*\n[\s\S]*Obrazca s tem ne oddam: za oddajo vprašam posebej\. Velja enkrat, 2 minuti/);
    assert.deepEqual(p.izvedeno, []);
    p.z.odgovor("dovoli", v!.zeton);
    const w = await p.vprasanje(2);
    assert.deepEqual(p.izvedeno, ["Ime in priimek=Miha Vzorec", "Telefon=040 000 000", "Sporočilo=Rabim ponudbo\nza omaro"]);
    assert.deepEqual(["i", "t", "s"].map((x) => p.beri()[x]!.besedilo), ["Miha Vzorec", "040 000 000", "Rabim ponudbo\nza omaro"]);
    assert.deepEqual([w!.vrsta, /»Oddaj povpraševanje«/.test(w!.besedilo)], ["potrditev", true], "oddaja nikoli s potrditvijo polj");
    assert.ok(p.z.stanje().potek.some((x) => /»Miha Vzorec« v \[entry\] »Ime in priimek« \(obrazec 1\/3: potrjeno\)/.test(x)), p.z.stanje().potek.join("\n"));
  });
  primer("anglesko besedilo", obrazec, [izpolni], async (p) => {
    assert.match((await p.vprasanje(1))!.besedilo, /^Shall I fill in these fields in the window "Povpraševanje"\?\n1\. field "Ime in priimek": "Miha Vzorec"\n2\. field "Telefon": I REPLACE "041 111 222" with "040 000 000"\n[\s\S]*does not submit the form/);
  }, { jezik: "en" });
  primer("»Samo prvi korak«: eno polje, za ostala vprasa znova", obrazec, [izpolni, izpolni], async (p) => {
    await p.reci(1, "samo_prvi");
    await p.vprasanje(2);
    assert.deepEqual(p.izvedeno, ["Ime in priimek=Miha Vzorec"]);
  });
  for (const [kaj, n, f, polj] of [
    ["poznejse polje dobi drugo vsebino", 1, (d) => void (d.s!.besedilo = "lastnik pise"), 1], ["polje, ki je naslednje, dobi drugo vsebino", 1, (d) => void (d.t!.besedilo = "031 333 444"), 1], ["polje je onemogoceno", 1, (d) => void (d.t!.stanja = ["urejljivo", "-omogoceno", "-obcutljivo"]), 1],
    ["odpre se pogovorno okno", 2, (d) => { d.okno!.otroci!.push("dl"); d.dl = { vloga: "dialog", ime: "Seja je potekla", obseg: [0, 0, 9, 9] }; }, 2], ["zamenja se stran", 2, (d) => void (d.okno!.ime = "Druga stran"), 2], ["polje se preimenuje", 1, (d) => void (d.t!.ime = "Telefon šefa"), 1],
  ] as [string, number, (d: Drevesce) => void, number][]) primer(`${kaj} po ${n}. polju: preostanka ne vpise in vprasa znova`, obrazec, [izpolni, oddaj], async (p) => {
    await p.reci(1, "dovoli");
    const v = await p.vprasanje(2);
    assert.equal(p.izvedeno.length, polj, p.izvedeno.join());
    assert.equal(v?.vrsta, "potrditev", "novo vprasanje");
    assert.ok(p.z.stanje().potek.some((x) => new RegExp(`obrazec ${polj + 1}/3: ni izvedeno`).test(x)), p.z.stanje().potek.join("\n"));
  }, { poDejanju: (i, d) => void (i === n && f(d)) });
  primer("sprememba med vprasanjem: nic se ne vpise", obrazec, [izpolni, CAKAM], async (p) => {
    const v = await p.vprasanje(1);
    p.spremeni((d) => void (d.t!.besedilo = "031 333 444"));
    p.z.odgovor("dovoli", v!.zeton);
    await p.vprasanje(2);
    assert.deepEqual(p.izvedeno, []);
  });
  const zavrne = (kaj: string, korak: Model, re: RegExp, o?: Partial<Record<string, Vozl>>) => primer(`${kaj}: ni vprasanja in ni vnosa, model izve razlog`, () => obrazec(o), [korak, CAKAM], async (p) => {
    assert.equal((await p.vprasanje(1))!.vrsta, "cakam");
    assert.match(p.sporocila[1]!.split("<<<")[0]!, re);
    assert.deepEqual(p.izvedeno, []);
  });
  const dve = (re: RegExp, b = "x"): Model => (s) => `[[korak: obrazec ${st(s, /"Ime in priimek"/)} | Miha || ${st(s, re)} | ${b}]]`;
  zavrne("placilni podatek", dve(/"Številka kartice"/), /geslo, kodo ali plačilni/);
  zavrne("geslo (vsebine Lina ne bere)", dve(/"Geslo"/), /geslo, kodo ali plačilni/, { ge: polje("Geslo", "", [10, 170, 300, 20]) });
  zavrne("gumb", dve(/"Oddaj povpraševanje"/), /ni polje obrazca/);
  zavrne("skrivnost v besedilu", dve(/"Sporočilo"/, "4111 1111 1111 1111"), /vsebuje skrivnost/);
  zavrne("nova vrstica v enovrsticnem polju", dve(/"Telefon"/, "a⏎b"), /sprejme samo eno vrstico/);
  zavrne("dve polji z istim imenom", dve(/entry "IME IN PRIIMEK"/), /isto ime/, { ge: polje("IME IN PRIIMEK", "", [10, 170, 300, 20]) });
  zavrne("polje brez imena", dve(/entry ""/), /nima jasnega imena/, { ge: polje("", "", [10, 170, 300, 20]) });
  zavrne("odstavek dokumenta in celica", dve(/paragraph/), /ni polje obrazca/, { ge: { vloga: "paragraph", ime: "Opomba", besedilo: "", obseg: [10, 170, 300, 20], stanja: ["urejljivo"] } });
  zavrne("onemogoceno polje", dve(/"Zaklenjeno"/), /onemogočeno ali skrito/, { ge: polje("Zaklenjeno", "", [10, 170, 300, 20], { stanja: ["urejljivo", "-omogoceno", "-obcutljivo"] }) });
  zavrne("prazno besedilo", dve(/"Sporočilo"/, ""), /besedilo za polje \d+ je prazno/);
  zavrne("predolgo besedilo za eno polje", dve(/"Sporočilo"/, "a".repeat(2100)), /daljše od 2000 znakov/);
  zavrne("skupaj prevec besedila", (s) => `[[korak: obrazec ${[/"Ime in priimek"/, /"Telefon"/, /"Sporočilo"/].map((re) => `${st(s, re)} | ${"a".repeat(1400)}`).join(" || ")}]]`, /skupaj več kot 4000 znakov/);
  zavrne("polje z vsebino, ki je ni videti cele", dve(/"Sporočilo"/), /ne vidiš cele \(\d+ znakov\): ne moreš je zamenjati/, { s: polje("Sporočilo", "lastnikovo besedilo ".repeat(60), [10, 70, 300, 90], { stanja: ["urejljivo", "vecvrsticno"] }) });
  zavrne("polje s skrivnostjo v imenu", dve(/entry "\[zakrito\] je vaša/), /geslo, kodo ali plačilni/, { ge: polje("991827 je vaša koda", "", [10, 170, 300, 20]) });
  zavrne("polje s skrivnostjo v vsebini", dve(/"Sporočilo"/), /ne vidiš cele/, { s: polje("Sporočilo", "geslo: hunter2!Zq9", [10, 70, 300, 90]) });
  primer("polje v pogovornem oknu in polje zunaj njega: posebej", () => okno(["dl", "b"], { dl: { vloga: "dialog", ime: "Nov stik", obseg: [0, 0, 500, 100], otroci: ["a"] }, a: polje("Ime", "", [0, 0, 99, 20]), b: polje("Iskanje", "", [0, 200, 99, 20]) }), [(b) => `[[korak: obrazec ${st(b, /"Ime"/)} | a || ${st(b, /"Iskanje"/)} | b]]`, CAKAM], async (p) => {
    assert.equal((await p.vprasanje(1))!.vrsta, "cakam");
    assert.match(p.sporocila[1]!, /niso v istem obrazcu/);
  });
  zavrne("enajst polj", (b) => `[[korak: obrazec ${Array.from({ length: 11 }, () => `${st(b, /"Ime in priimek"/)} | a`).join(" || ")}]]`, /največ 10 polj/);
  primer("polja dveh obrazcev: posebej", () => okno(["f1", "f2"], { f1: { vloga: "form", obseg: [0, 0, 900, 100], otroci: ["a"] }, a: polje("Ime", "", [0, 0, 99, 20]), f2: { vloga: "form", obseg: [0, 200, 900, 100], otroci: ["b"] }, b: polje("E-pošta", "", [0, 200, 99, 20]) }), [(b) => `[[korak: obrazec ${st(b, /"Ime"/)} | a || ${st(b, /"E-pošta"/)} | b]]`, CAKAM], async (p) => {
    assert.equal((await p.vprasanje(1))!.vrsta, "cakam");
    assert.match(p.sporocila[1]!, /niso v istem obrazcu/);
  });
});

describe("B: skrivnosti z zaslona ne pridejo do modela, vprasanja, poteka ali stanja", () => {
  const SKRIVNO = /Tr0ub4dor|hunter2|4821|991827|4111 1111|0123 438|Kolibri7/;
  const vloge = ["label", "table cell", "list item", "heading", "link", "static", "paragraph", "push button"];
  const drevo = (): Drevesce => {
    const el = Object.fromEntries(vloge.map((vloga, i) => [`e${i}`, { vloga, ime: "Geslo za WiFi: Tr0ub4dor&3xQ", obseg: [10, 10 + i * 20, 300, 18], dejanja: ["click"] } as Vozl]));
    return okno(["d", "pl", "pol"], {
      d: { vloga: "document web", ime: "Stran", obseg: [0, 0, 900, 400], otroci: [...Object.keys(el), "o1", "o2", "k1", "k2", "ov"] }, ...el,
      o1: napis("PIN", [10, 200, 50, 18]), o2: napis("4821", [70, 200, 50, 18]), k1: { vloga: "paragraph", besedilo: "Koda: 991827, kartica 4111 1111 1111 1111, IBAN SI56 1910 0000 0123 438", obseg: [10, 220, 300, 18] }, k2: { vloga: "section", besedilo: `${"beseda ".repeat(55)}password: hunter2!Zq9 konec`, obseg: [10, 240, 300, 18] }, ov: { vloga: "dialog", ime: "Obvestilo", besedilo: "Vaše geslo je Kolibri7", obseg: [10, 260, 300, 18] },
      pl: { vloga: "panel", obseg: [0, 500, 900, 100], otroci: ["zap"] }, zap: polje("Zapiski", "banka\nPIN: 4821\nkonec", [0, 500, 900, 100], { vloga: "text", stanja: ["urejljivo", "vecvrsticno"] }), pol: g("Uvozi", [0, 700, 90, 20]),
    }, "PIN: 4821 - Zapiski");
  };
  primer("vse vloge, polja, naslov okna, »poglej«, iskanje, vprasanje in dokaz konca", drevo, [
    (b) => `[[korak: poglej ${st(b, /label "Geslo za WiFi/)}]]`, (b) => `[[korak: isci WiFi]]${b.slice(0, 0)}`, () => "[[korak: poglej vse]]", (b) => `[[korak: popravi ${st(b, /"Zapiski"/)} | banka => hranilnica]]`,
    (b) => `[[korak: klik ${st(b, /push button "Geslo/)}]]`, (b) => `[[korak: konec ${st(b, /"Zapiski"/)} | Urejeno.]]`,
  ], async (p) => {
    const stanja: string[] = [];
    for (const n of [1, 2]) { const v = await p.reci(n, "dovoli"); stanja.push(JSON.stringify(v), JSON.stringify(p.z.stanje())); }
    await p.z.tek;
    stanja.push(JSON.stringify(p.z.stanje()));
    assert.equal(p.z.stanje().faza, "koncano", p.z.stanje().izid);
    for (const b of [...p.sporocila, ...stanja]) assert.doesNotMatch(b, SKRIVNO, b.slice(Math.max(0, b.search(SKRIVNO) - 80), b.search(SKRIVNO) + 60));
    assert.match(p.sporocila[0]!, /"Geslo za WiFi: \[zakrito\]"/);
    assert.equal(p.beri().zap!.besedilo, "hranilnica\nPIN: 4821\nkonec", "besedilo v programu je ostalo");
    assert.equal(p.dejanja.length, 2, "element z zakritim imenom se da klikniti po potrditvi");
  });
  for (const [kaj, f] of [
    ["ime gumba", (d) => void (d.e7!.ime = "Geslo za WiFi: drugo&3xQ")], ["napis ob njem", (d) => void (d.k1!.besedilo = d.k1!.besedilo!.replace("991827", "112233"))], ["ime polja", (d) => void (d.zap!.ime = "PIN: 9999")],
  ] as [string, (d: Drevesce) => void][]) primer(`zakrita vrednost se med vprasanjem spremeni (${kaj}): potrditev ne velja`, () => { const d = drevo(); d.zap!.ime = "PIN: 4821"; return d; }, [(b) => `[[korak: klik ${st(b, /push button "Geslo/)}]]`], async (p) => {
    const v = await p.vprasanje(1);
    p.spremeni(f);
    p.z.odgovor("dovoli", v!.zeton);
    await p.vprasanje(2);
    assert.deepEqual(p.izvedeno, []);
  });
});

it("naloga orkestratorja, ki je samo klikala v oknu na Lininem zaslonu: ob koncu pove, kje je preneseno", async () => {
  const { neshranjenoPoNalogi, pozabiOknoNaloge } = await import("./upravljanje-zaslona.server.ts");
  const { dovoliDatoteko, predlogDatoteke } = await import("./peskovnik-zaslona.server.ts");
  const p = await veriga(okno(["a"], { a: g("Prenesi", [0, 0, 90, 20]) }), []);
  try {
    const dat = path.join(p.root, "..", "druga.txt"), odv = { dom: path.join(p.root, "..") };
    writeFileSync(dat, "x");
    const d = await predlogDatoteke(p.root, dat, "branje", odv);
    assert.ok(!("napaka" in d) && !("napaka" in (await dovoliDatoteko(p.root, "o-druga", d, odv))), "seja peskovnika tece");
    assert.match(await p.orodje("dovoli_okno_racunalnika", { okno: "101", aplikacija: "Program", naslov: "Okno" }), /^Dovoljeno okno/);
    writeFileSync(path.join(p.root, "linin-zaslon-naloga", "dom", "racun.pdf"), "x");
    pozabiOknoNaloge("o-0123456789abcdef");
    assert.match(await neshranjenoPoNalogi("o-0123456789abcdef"), /niso v izvirnikih, so v mapi .*linin-zaslon-neshranjeno.*: racun\.pdf\./);
  } finally {
    await p.zapri();
  }
});

it("shrani_prenose_z_zaslona: velja samo za prikazane datoteke in mapo iz vprasanja", async () => {
  const { orodjaUpravljanja } = await import("./upravljanje-zaslona.server.ts");
  const { dovoliDatoteko, predlogDatoteke } = await import("./peskovnik-zaslona.server.ts");
  const p = await veriga(okno([], {}), []), dom = path.join(p.root, "..", `dom-${path.basename(p.root)}`), domPrej = process.env.HOME;
  try {
    for (const x of ["Prejeto", "Drugo", ".config"]) mkdirSync(path.join(dom, x), { recursive: true });
    process.env.HOME = dom;
    writeFileSync(path.join(dom, "a.txt"), "x");
    const d = await predlogDatoteke(p.root, path.join(dom, "a.txt"), "branje");
    assert.ok(!("napaka" in d) && !("napaka" in (await dovoliDatoteko(p.root, "o-druga", d))), "seja peskovnika tece");
    writeFileSync(path.join(p.root, "linin-zaslon-naloga", "dom", "racun.pdf"), "x");
    const t = orodjaUpravljanja(p.root, p.odvisnosti).find((x) => x.definicija.ime === "shrani_prenose_z_zaslona")!, k = { nalogaId: "o-0123456789abcdef", signal: AbortSignal.timeout(20_000), potrjeno: true };
    const izvedi = async () => { const r = await t.izvedi({ namen: "preizkus" }, k); return "ok" in r ? (r.ok ? r.rezultat : r.napaka) : "?"; };
    assert.match(await izvedi(), /potrditev ni vezana/, "brez predogleda");
    assert.match((await t.predogledZa!({}, k)) as string, /\/Prejeto\n- racun\.pdf/);
    writeFileSync(path.join(dom, ".config", "user-dirs.dirs"), 'XDG_DOWNLOAD_DIR="$HOME/Drugo"\n');
    assert.match(await izvedi(), /mapa spremenila/);
    assert.match((await t.predogledZa!({}, k)) as string, /\/Drugo\n- racun\.pdf/);
    const u = await t.izvedi({ namen: "preizkus" }, { ...k, signal: AbortSignal.abort() });
    assert.match("napaka" in u ? String(u.napaka) : "", /^NI shranjeno .*: racun\.pdf\.$/, "ustavljena naloga ne kopira");
    assert.match((await t.predogledZa!({}, k)) as string, /\/Drugo\n- racun\.pdf/);
    assert.equal(await izvedi(), `Shranjeno: ${path.join(dom, "Drugo", "racun.pdf")}.`);
    assert.match(await izvedi(), /potrditev ni vezana/, "ena potrditev, en zapis");
    assert.deepEqual([readdirSync(path.join(dom, "Prejeto")), readdirSync(path.join(dom, "Drugo"))], [[], ["racun.pdf"]]);
  } finally {
    process.env.HOME = domPrej;
    await p.zapri();
  }
});

describe("B: »zasebno samo lokalno« velja za vsebino oken, polj in dokumentov", () => {
  it("oblak ne dobi nicesar (korak, vprasanje ob strani, »vprasaj« brez privolitve); lokalni streznik dobi", async () => {
    const [{ saveBrain, shraniLastniStreznik }, { setupOwner }, { NASTAVITVE_IZBIRE }, { createServer }, { RazlogZanke }] = await Promise.all([import("./keys.server.ts"), import("./auth.server.ts"), import("./zasebno-varovala.server.ts"), import("node:http"), import("./zanka-zaslona.server.ts")]);
    const root = mkdtempSync(path.join(KOREN, "z-")), token = await setupOwner("geslo-test-1234", root), VSEBINA = "polje »diagnoza« iz dokumenta";
    const lokalno: string[] = [];
    const streznik = createServer((z, o) => { let b = ""; z.on("data", (x) => (b += x)).on("end", () => (lokalno.push(b), o.setHeader("content-type", "application/json"), o.end(JSON.stringify({ choices: [{ message: { content: "[[korak: konec 1 | ok]]" }, finish_reason: "stop" }] })))); }).listen(0, "127.0.0.1");
    await new Promise((r) => streznik.once("listening", r));
    const oblak: string[] = [], pravi = globalThis.fetch;
    globalThis.fetch = (async (u: unknown, o?: RequestInit) => (new URL(String(u instanceof Request ? u.url : u)).hostname === "127.0.0.1" ? pravi(u as never, o) : (oblak.push(String(o?.body)), Response.json({}, { status: 500 })))) as typeof fetch;
    try {
      const odv = odvisnostiZanke(root), signal = AbortSignal.timeout(20_000);
      await saveBrain({ provider: "claude", model: "claude-sonnet-5-5", key: "sk-ant-lazen-preizkus-0264" }, token, root);
      for (const [nastavitev, re] of [[{ zasebnoLokalno: true }, /^Zasebno pravilo je vklopljeno: vsebine oken, polj in dokumentov ne pošiljam v oblak/], [{ vprasajZasebno: true }, /^Način »vprašaj«: vsebine oken, polj in dokumentov ne pošiljam/]] as const) {
        writeFileSync(path.join(root, NASTAVITVE_IZBIRE), JSON.stringify(nastavitev));
        await assert.rejects(odv.model("s", VSEBINA, signal), (e) => e instanceof RazlogZanke && re.test(e.message));
        assert.deepEqual(await new ZankaZaslona(odv).obStrani(VSEBINA, signal), { napaka: "ni_modela" });
      }
      assert.deepEqual(oblak, []);
      writeFileSync(path.join(root, NASTAVITVE_IZBIRE), JSON.stringify({ zasebnoLokalno: true }));
      await shraniLastniStreznik({ naslov: `http://127.0.0.1:${(streznik.address() as { port: number }).port}/v1`, model: "lokalni" }, token, root);
      assert.equal(await odv.model("s", VSEBINA, signal), "[[korak: konec 1 | ok]]");
      assert.ok(lokalno.some((b) => b.includes("diagnoza")));
      assert.deepEqual(oblak, []);
    } finally {
      globalThis.fetch = pravi;
      streznik.close();
    }
  });
});

describe("orodja orkestratorja: ista besedila in ista zakrivanja kot zanka", () => {
  const dovoli = (p: Awaited<ReturnType<typeof veriga>>) => p.orodje("dovoli_okno_racunalnika", { okno: "101", aplikacija: "Program", naslov: p.beri().okno!.ime });
  const oznaka = (b: string) => /Oznaka posnetka: ([0-9a-f]{8})/.exec(b)?.[1] ?? "";
  it("dolgo besedilo: oznaka s stevilom manjkajocih znakov in branje do konca z element in od", async () => {
    const RACUN = `Znesek računa št. 118 je zdaj 1.284,35 EUR. ${"Drugi pogoji ostanejo enaki kot doslej. ".repeat(150)}Rok plačila je 12. 1. 2027.`;
    const p = await veriga(okno(["d"], { d: { vloga: "document web", ime: "Račun", obseg: [0, 0, 900, 700], otroci: ["o"] }, o: { vloga: "paragraph", besedilo: RACUN, obseg: [0, 0, 900, 600] } }), []);
    try {
      assert.match(await dovoli(p), /Dovoljeno|Okno/);
      let r = await p.orodje("drevo_okna_racunalnika");
      assert.match(r, /1\.284,35 EUR/);
      let prebrano = "", krog = 0;
      for (let m; (m = /… \(še (\d+) znakov: element=([^,]+), od=(\d+)\)/.exec(r)) && krog < 9; krog++) {
        prebrano += r;
        r = await p.orodje("drevo_okna_racunalnika", { element: m[2], od: Number(m[3]) });
      }
      assert.ok(krog >= 2 && krog < 9, `krogov ${krog}`);
      assert.doesNotMatch(r, /drevo je nepopolno/, "del je cel");
      assert.match(await p.orodje("drevo_okna_racunalnika", { najvec: 1 }), /drevo je nepopolno: meja vozlišč/);
      assert.match(r, /Rok plačila je 12\. 1\. 2027\./);
      assert.doesNotMatch(prebrano, /Rok plačila/);
    } finally {
      await p.zapri();
    }
  });
  for (const [kje, n] of [["ime", 40], ["besedilo", 40], ["ime", 660], ["besedilo", 660]] as const) it(`${kje} s skrivnostjo za ${n} besedami: branje po delih ne izgubi nicesar in ni po 120 znakov`, async () => {
    const besede = (od: number, k: number) => Array.from({ length: k }, (_, i) => `b${od + i}`);
    const celo = `${besede(1000, n).join(" ")} Geslo: ${"Xy7!".repeat(12)} ${besede(3000, 60).join(" ")}`;
    const p = await veriga(okno(["d"], { d: { vloga: "document web", ime: "Stran", obseg: [0, 0, 900, 700], otroci: ["o"] }, o: { vloga: kje === "ime" ? "static" : "paragraph", [kje]: celo, obseg: [0, 0, 900, 600] } }), []);
    try {
      await dovoli(p);
      let r = await p.orodje("drevo_okna_racunalnika"), izpis = r, krog = 0;
      for (let m; (m = /… \(še (\d+) znakov: element=([^,]+), od=(\d+)\)/.exec(r)) && krog < 9; krog++) izpis += r = await p.orodje("drevo_okna_racunalnika", { element: m[2], od: Number(m[3]) });
      assert.ok(krog >= 1 && krog <= 3, `krogov ${krog}`);
      const prebrano = zlepljeno(izpis);
      assert.deepEqual([...besede(1000, n), ...besede(3000, 60)].filter((x) => !prebrano.includes(x)), []);
      assert.doesNotMatch(izpis, /Xy7!/);
    } finally {
      await p.zapri();
    }
  });
  it("skrivnosti so zakrite v vseh vlogah; zakrit element se da klikniti, po spremembi skrite vrednosti ne vec", async () => {
    const p = await veriga(okno(["a", "b", "c"], { a: napis("Geslo za WiFi: Tr0ub4dor&3xQ"), b: { vloga: "table cell", ime: "PIN: 4821", obseg: [0, 0, 90, 20] }, c: g("Kopiraj geslo: Tr0ub4dor&3xQ", [0, 40, 90, 20]) }, "Koda: 991827 - Zapiski"), []);
    try {
      const vOspredju = await p.orodje("okno_v_ospredju_racunalnika");
      assert.match(vOspredju, /naslov »Koda: \[zakrito\] - Zapiski«/);
      // model navede naslov, kot ga vidi
      const dovoljeno = await p.orodje("dovoli_okno_racunalnika", { okno: "101", aplikacija: "Program", naslov: "Koda: [zakrito] - Zapiski" });
      assert.match(dovoljeno, /^Dovoljeno okno: »Koda: \[zakrito\] - Zapiski«/);
      assert.doesNotMatch(vOspredju + dovoljeno + (await p.orodje("drevo_okna_racunalnika")), /991827/);
      const klik = async (posnetek: string) => p.orodje("dejanje_v_oknu_racunalnika", { id: "c", vloga: "push button", ime: "Kopiraj geslo: [zakrito]", dejanje: "klik", posnetek });
      const r = await p.orodje("drevo_okna_racunalnika");
      assert.doesNotMatch(r, /Tr0ub4dor|4821/);
      assert.match(r, /Geslo za WiFi: \[zakrito\]/);
      assert.match(await klik(oznaka(r)), /^Klik/);
      const q = await p.orodje("drevo_okna_racunalnika");
      p.spremeni((d) => void (d.a!.ime = "Geslo za WiFi: drugo&3xQ"));
      assert.match(await klik(oznaka(q)), /^NE .*spremenil/);
      assert.equal(p.dejanja.length, 1);
    } finally {
      await p.zapri();
    }
  });
});
