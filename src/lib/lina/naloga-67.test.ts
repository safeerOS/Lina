/**
 * NALOGA-67 (dodatek NALOGE-58, 29. 11. 2026): zasebnost po kategorijah, osebni predlogi z razlago, stopnje opazovanja racunalnika,
 * dnevnik dejanj agenta. Brez pravega zaslona in modela: lazno orodje za posnetek in lazni opis.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { dejanjaNaloge, NAJVEC_DEJANJ, ucinkiNaloge } from "./dnevnik-dejanj.ts";
import { orodjaKernela } from "./lina-kernel.server.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";
import { korakOpazovanja, pozabiPovzetke, povzetkiOpazovanjaLastnik, RAZMIK, DATOTEKA_POVZETKOV } from "./opazovanje.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { danIso, DATOTEKA_PREDLOGOV, izracunajPredlog, prazenProfil, razberiProfil, STEVNE_STRANI, ustvariVerigoObiskov, zabeleziObisk } from "./predlogi.ts";
import { nastaviPredlogeLastnik, odzivNaPredlogLastnik, stanjePredlogov, zabeleziObiskLastnik } from "./predlogi.server.ts";
import { pozabiSpominVmesnika, preberiSpominVmesnika, shraniSpominVmesnika } from "./spomin-vmesnika.server.ts";
import type { SporociloOrodja } from "./providers.ts";
import { jeZaslonVklopljen, maskirajOpis, nastaviZaslonLastnik, stopnjaOpazovanja, type IzvajalecZaslona, type OdvisnostiZaslona } from "./zaslon-naprave.server.ts";

const TU = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(TU, "..", "..");
const ZDAJ = Date.parse("2026-11-29T12:00:00Z");
const DAN = 86_400_000;

async function nova() {
  const dom = await mkdtemp(path.join(tmpdir(), "lina-n67-"));
  const dir = path.join(dom, ".local", "share", "lina");
  await mkdir(dir, { recursive: true });
  const token = await setupOwner("geslo-test-1234", dir);
  return { dir, token };
}

async function obiski(dir: string, token: string, stran: string, n: number, zdaj = ZDAJ) {
  for (let i = 0; i < n; i++) await zabeleziObiskLastnik(stran, token, dir, zdaj);
}

describe("naloga 67 (1): kategorije zasebnosti so locene in privzeto vklopljene", () => {
  it("brez datotek: funkcionalno in osebni predlogi vklopljeni; izklop ene ne spremeni druge", async () => {
    const { dir, token } = await nova();
    assert.equal((await preberiSpominVmesnika(token, dir)).zapomni, true);
    assert.equal((await stanjePredlogov([], token, dir)).vklop, true);
    await shraniSpominVmesnika({ zapomni: false }, token, dir);
    assert.equal((await stanjePredlogov([], token, dir)).vklop, true);
    await shraniSpominVmesnika({ zapomni: true }, token, dir);
    await nastaviPredlogeLastnik(false, token, dir);
    assert.equal((await preberiSpominVmesnika(token, dir)).zapomni, true);
    assert.equal((await stanjePredlogov([], token, dir)).vklop, false);
  });

  it("pokvarjen profil predlogov = izklopljeno (nikoli tihi vklop); izklop zapise cez pokvarjen zapis", async () => {
    const { dir, token } = await nova();
    for (const v of ["{pokvarjeno", "null", "[]", '{"vklop":"da"}']) {
      await writeFile(path.join(dir, DATOTEKA_PREDLOGOV), v);
      assert.equal((await stanjePredlogov([], token, dir)).vklop, false, v);
    }
    assert.equal((await nastaviPredlogeLastnik(false, token, dir)).vklop, false);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, DATOTEKA_PREDLOGOV), "utf8")).vklop, false);
  });

  it("vmesnik: Zasebnost ima obe kategoriji, stopnje opazovanja in besedilo brez analitike tretjih (sl in en)", () => {
    const z = readFileSync(path.join(SRC, "components/lina2/zapomni-nastavitve.tsx"), "utf8");
    assert.match(z, /zapFunkNaslov/);
    assert.match(z, /zapPredStikalo/);
    assert.match(z, /<ZaslonStikalo/);
    const b = readFileSync(path.join(SRC, "components/lina2/besedila.ts"), "utf8");
    assert.match(b, /zapUvod: "Vse spodaj ostane na tem računalniku\. Lina nima analitike za tretje in ne oglašuje/);
    assert.match(b, /zapUvod: "Everything below stays on this computer\. Lina has no third-party analytics and no advertising/);
  });
});

describe("naloga 67 (2): osebni predlogi z razlago, Manj takih, Ne predlagaj vec, Pozabi", () => {
  it("predlog sele od praga, z razlogom (stevilo in dnevi); pripeta ploscica se ne predlaga", async () => {
    const { dir, token } = await nova();
    await obiski(dir, token, "zapiski", 4);
    assert.equal((await stanjePredlogov([], token, dir, ZDAJ)).predlog, null);
    await obiski(dir, token, "zapiski", 1);
    assert.deepEqual((await stanjePredlogov([], token, dir, ZDAJ)).predlog, { ploscica: "zapiski", stran: "zapiski", obiskov: 5, dni: 14 });
    assert.equal((await stanjePredlogov(["zapiski"], token, dir, ZDAJ)).predlog, null);
    // nestevna stran (ni ploscice) in tuj niz se ne stejeta
    await zabeleziObiskLastnik("domov", token, dir, ZDAJ);
    await zabeleziObiskLastnik("../x", token, dir, ZDAJ);
    const p = JSON.parse(await readFile(path.join(dir, DATOTEKA_PREDLOGOV), "utf8"));
    assert.deepEqual(Object.keys(p.obiski), ["zapiski"]);
  });

  it("»Manj takih« podvoji prag za vse predloge; »Ne predlagaj vec« izkljuci samo to ploscico", async () => {
    const { dir, token } = await nova();
    await obiski(dir, token, "zapiski", 6);
    await obiski(dir, token, "imenik", 12);
    assert.equal((await stanjePredlogov([], token, dir, ZDAJ)).predlog?.ploscica, "imenik");
    const m = await odzivNaPredlogLastnik("manj", "imenik", [], token, dir, ZDAJ);
    assert.equal(m.manj, 1);
    // prag 10: zapiski (6) ne vec, imenik (12) se
    assert.equal(m.predlog?.ploscica, "imenik");
    const n = await odzivNaPredlogLastnik("nikoli", "imenik", [], token, dir, ZDAJ);
    assert.deepEqual(n.nikoli, ["imenik"]);
    assert.equal(n.predlog, null);
    const n2 = await odzivNaPredlogLastnik("manj", "zapiski", [], token, dir, ZDAJ);
    assert.equal(n2.manj, 2);
    await assert.rejects(odzivNaPredlogLastnik("vec", "imenik", [], token, dir, ZDAJ));
  });

  it("»Pozabi« (strezniska pot gumba) izbrise profil obiskov; Manj takih in Ne predlagaj vec ostaneta", async () => {
    const { dir, token } = await nova();
    await obiski(dir, token, "zapiski", 7);
    await odzivNaPredlogLastnik("nikoli", "imenik", [], token, dir, ZDAJ);
    await odzivNaPredlogLastnik("manj", "zapiski", [], token, dir, ZDAJ);
    await pozabiSpominVmesnika(token, dir);
    const p = JSON.parse(await readFile(path.join(dir, DATOTEKA_PREDLOGOV), "utf8"));
    assert.deepEqual(p.obiski, {});
    assert.equal(p.manj, 1);
    assert.deepEqual(p.nikoli, ["imenik"]);
    assert.equal(p.vklop, true);
  });

  it("izklop ustavi stetje in izbrise obiske; po vklopu se steje od zacetka", async () => {
    const { dir, token } = await nova();
    await obiski(dir, token, "zapiski", 6);
    await nastaviPredlogeLastnik(false, token, dir);
    await obiski(dir, token, "zapiski", 3);
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, DATOTEKA_PREDLOGOV), "utf8")).obiski, {});
    await nastaviPredlogeLastnik(true, token, dir);
    await obiski(dir, token, "zapiski", 5);
    assert.equal((await stanjePredlogov([], token, dir, ZDAJ)).predlog?.obiskov, 5);
  });

  it("okno 14 dni: starejsi obiski ne stejejo in se ob zapisu zavrzejo; meje zapisa", () => {
    let p = prazenProfil();
    for (let i = 0; i < 5; i++) p = zabeleziObisk(p, "zapiski", ZDAJ - 20 * DAN);
    assert.equal(izracunajPredlog(p, [], ZDAJ), null);
    p = zabeleziObisk(p, "zapiski", ZDAJ);
    assert.deepEqual(Object.keys(p.obiski.zapiski!), ["2026-11-29"]);
    const r = razberiProfil({ vklop: true, manj: 99, nikoli: ["imenik", "imenik", "x"], obiski: { zapiski: { "2026-11-29": 1e9, zlo: 3 }, tuja: { "2026-11-29": 9 } } });
    assert.equal(r.manj, 3);
    assert.deepEqual(r.nikoli, ["imenik"]);
    assert.deepEqual(r.obiski, { zapiski: { "2026-11-29": 500 } });
  });

  it("veriga odjemalca: obisk na poti pristane pred »Pozabi«, obisk po »Pozabi« za njim", async () => {
    const red: string[] = [];
    let spusti!: () => void;
    const zadrzan = new Promise<void>((r) => (spusti = r));
    const v = ustvariVerigoObiskov(async (s) => {
      if (s === "prvi") await zadrzan;
      red.push(s);
    });
    v.obisk("prvi");
    const pozabi = v.vVerigi(async () => void red.push("pozabi"));
    v.obisk("drugi");
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(red, []);
    spusti();
    await pozabi;
    await v.vVerigi(async () => undefined);
    assert.deepEqual(red, ["prvi", "pozabi", "drugi"]);
  });

  it("vmesnik: Domov pokaze predlog z razlogom in tremi gumbi; okvir steje obiske; Pozabi gre skozi isto verigo", () => {
    const d = readFileSync(path.join(SRC, "components/lina2/predlog-domov.tsx"), "utf8");
    for (const k of ["prdKer", "prdDodaj", "prdManj", "prdNikoli"]) assert.ok(d.includes(`t2("${k}")`), k);
    assert.match(readFileSync(path.join(SRC, "components/lina2/domov.tsx"), "utf8"), /<PredlogDomov /);
    assert.match(readFileSync(path.join(SRC, "components/lina2/okvir.tsx"), "utf8"), /zabeleziObiskZaslona\(aktivnaStran\)/);
    assert.match(readFileSync(path.join(SRC, "components/lina2/spomin.ts"), "utf8"), /verigaPredlogov\.vVerigi\(\(\) => odjemalec\.pozabiVse\(\)\)/);
    const b = readFileSync(path.join(SRC, "components/lina2/besedila.ts"), "utf8");
    assert.match(b, /prdKer: "Ta predlog, ker ste zaslon »\{s\}« v zadnjih \{d\} dneh odprli \{n\}-krat\."/);
    // razlog nosi ime zaslona iz menija, ne napisa ploscice (meritev v brskalniku: »Preberite zapiske«)
    assert.match(d, /\{ s: zaslon, d: String\(predlog\.dni\), n: String\(predlog\.obiskov\) \}/);
  });
});

/** Lazno orodje za posnetek racunalnika (X11 import + xdotool) in lazni opis. */
function lazno(o: { okno?: string; oknoPo?: string; opis?: string; obPosnetku?: () => Promise<void> } = {}) {
  const klici: string[][] = [];
  const opisi: Buffer[] = [];
  let posneto = false;
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("lazna")]);
  const izvedi: IzvajalecZaslona = async (program, args) => {
    klici.push([program, ...args]);
    const out = (s: string) => ({ stdout: Buffer.from(s), stderr: Buffer.alloc(0) });
    if (program === "/lazno/import") {
      await writeFile(args[args.length - 1]!, PNG);
      posneto = true;
      await o.obPosnetku?.();
      return out("");
    }
    if (program === "/lazno/xdotool") {
      if (args[0] === "getactivewindow") return out("777\n");
      if (args[0] === "getwindowpid") return out("4321\n");
      return out(args[0] === "getwindowclassname" ? (posneto && o.oknoPo ? o.oknoPo : (o.okno ?? "Gedit")) : "zapiski.txt");
    }
    // 0.2.51 varovalo slike: pomocnik AT-SPI (ukaz varnost) vrne cisto drevo - slika sme k modelu
    if (program === "/lazno/python3") return out(JSON.stringify({ ok: true, geslo: false, zasebno: false, prekinjeno: null, vozlisca: [] }));
    throw new Error(`neznan program ${program}`);
  };
  const odv: OdvisnostiZaslona = {
    izvedi,
    najdi: (ime) => (ime === "import" ? "/lazno/import" : ime === "xdotool" ? "/lazno/xdotool" : ime === "python3" ? "/lazno/python3" : null),
    skriptaAtspi: "/lazno/lina-atspi.py",
    okolje: { DISPLAY: ":0", PATH: "/lazno" },
    windows: false,
    opisi: async (png) => (opisi.push(png), o.opis ?? "Urejevalnik z besedilom."),
    zdaj: () => ZDAJ,
  };
  return { klici, opisi, odv, posnetki: () => klici.filter((k) => k[0] === "/lazno/import").length };
}

async function vseDatoteke(m: string): Promise<string[]> {
  if (!existsSync(m)) return [];
  const iz: string[] = [];
  for (const e of await readdir(m, { withFileTypes: true, recursive: true })) if (e.isFile()) iz.push(e.name);
  return iz;
}

describe("naloga 67 (3): stopnje opazovanja racunalnika", () => {
  it("privzeto »Samo ko dam nalogo«; stara oblika se nikoli ne preslika navzgor; neveljavno = Nikoli", async () => {
    const { dir, token } = await nova();
    assert.equal(await stopnjaOpazovanja(dir), "naloga");
    const f = path.join(dir, "zaslon-nastavitve.json");
    for (const [v, s] of [['{"vklopljen":true}', "naloga"], ['{"vklopljen":false}', "nikoli"], ['{"stopnja":"sproti"}', "sproti"], ['{"stopnja":"vedno","vklopljen":true}', "nikoli"], ["{x", "nikoli"]] as const) {
      await writeFile(f, v);
      assert.equal(await stopnjaOpazovanja(dir), s, v);
    }
    for (const s of ["nikoli", "naloga", "obcasno", "sproti"] as const) {
      assert.deepEqual(await nastaviZaslonLastnik(undefined, token, dir, s), { stopnja: s, vklopljen: s !== "nikoli" });
      assert.equal(await stopnjaOpazovanja(dir), s);
      assert.equal(await jeZaslonVklopljen(dir), s !== "nikoli");
    }
    await assert.rejects(nastaviZaslonLastnik(undefined, token, dir, "vedno"));
    assert.equal((await nastaviZaslonLastnik(true, token, dir)).stopnja, "naloga");
    // handler strezniske funkcije poda stopnjo naprej (ne samo vklop)
    assert.match(readFileSync(path.join(TU, "functions.ts"), "utf8"), /nastaviZaslonLastnik\(data\?\.vklop, await sessionToken\(\), undefined, data\?\.stopnja\)/);
  });

  it("orodje naloge pove, kaj gleda in zakaj, in posnetka ne shrani (tudi ne pomanjsane kopije)", async () => {
    const { dir } = await nova();
    const l = lazno();
    const sporocila: string[] = [];
    const o = new Map(orodjaLine(dir, { zaslon: l.odv }).map((x) => [x.definicija.ime, x]));
    const r = await o.get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "preverim, ali je datoteka shranjena" }, { nalogaId: "o-00000000000000b1", signal: new AbortController().signal, obvesti: (b) => sporocila.push(b) });
    assert.ok("ok" in r && r.ok, JSON.stringify(r));
    assert.equal(l.opisi.length, 1);
    assert.deepEqual(await vseDatoteke(path.join(dir, "delo")), []);
    assert.equal(sporocila.length, 1);
    assert.match(sporocila[0]!, /^Gledam okno »Gedit - zapiski\.txt«, ker: preverim, ali je datoteka shranjena\. Opis naredi model asistentke; posnetka ne shranim\.$/);
    assert.match(r.rezultat, /posnetek ni shranjen/);
    assert.doesNotMatch(r.rezultat, /\.png/);
  });

  it("maskiranje v opisu: e-naslov, telefonska stevilka, geslo; kratka stevila ostanejo", () => {
    const m = maskirajOpis("Pisi na ana.novak@primer.si ali 041 563 033, geslo: Tajno123\nPIN=4455\nUra 12:30, 3 okna.");
    assert.doesNotMatch(m, /ana\.novak|563 033|Tajno123|4455/);
    assert.match(m, /Ura 12:30, 3 okna/);
  });

  it("opis gre skozi maskiranje (tudi v orodju naloge)", async () => {
    const { dir } = await nova();
    const l = lazno({ opis: "Odprta je prijava: ana.novak@primer.si, geslo: Tajno123" });
    const o = new Map(orodjaLine(dir, { zaslon: l.odv }).map((x) => [x.definicija.ime, x]));
    const r = await o.get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, { nalogaId: "o-00000000000000b2", signal: new AbortController().signal });
    assert.ok("ok" in r && r.ok);
    assert.doesNotMatch(r.rezultat, /ana\.novak|Tajno123/);
  });

  it("opazovalec: pri Nikoli in Samo ko dam nalogo ne posname nic", async () => {
    const { dir, token } = await nova();
    for (const s of ["nikoli", "naloga"] as const) {
      await nastaviZaslonLastnik(undefined, token, dir, s);
      const l = lazno();
      assert.equal(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: l.odv, zdaj: ZDAJ }), null);
      assert.equal(l.klici.length, 0);
    }
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
  });

  it("opazovalec: Obcasni povzetki shrani samo besedilo (kaj in zakaj), posnetek izbrise, razmik 30 min", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    const l = lazno();
    const st = { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) };
    const p = await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ });
    assert.ok(p);
    assert.equal(p.okno, "Gedit - zapiski.txt");
    assert.equal(p.zakaj, "obcasno");
    // razlog prevede vmesnik (sl in en), ne streznik
    assert.match(readFileSync(path.join(SRC, "components/lina2/mediji.tsx"), "utf8"), /t2\(p\.zakaj === "sproti" \? "opZakajSproti" : "opZakajObcasno"\)/);
    assert.deepEqual(await vseDatoteke(path.join(dir, "delo")), []);
    assert.equal(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ + RAZMIK.obcasno - 1 }), null);
    assert.equal(l.posnetki(), 1);
    assert.ok(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ + RAZMIK.obcasno }));
    assert.equal((await povzetkiOpazovanjaLastnik(token, dir)).povzetki.length, 2);
  });

  it("opazovalec: zasebno okno se ne posname; preklop na Nikoli med posnetkom zavrze povzetek", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "sproti");
    const l = lazno({ okno: "Thunderbird" });
    assert.equal(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: l.odv, zdaj: ZDAJ }), null);
    assert.equal(l.posnetki(), 0);
    const l2 = lazno({ obPosnetku: async () => void (await nastaviZaslonLastnik(undefined, token, dir, "nikoli")) });
    assert.equal(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: l2.odv, zdaj: ZDAJ }), null);
    assert.equal(l2.posnetki(), 1);
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
    assert.deepEqual(await vseDatoteke(path.join(dir, "delo")), []);
  });

  it("»Pozabi« izbrise tudi povzetke opazovanja", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    assert.ok(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: lazno().odv, zdaj: ZDAJ }));
    await pozabiSpominVmesnika(token, dir);
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
    await pozabiPovzetke(dir);
  });
});

describe("naloga 67 (4): dnevnik dejanj agenta", () => {
  const RAZRED: Record<string, "branje" | "pisanje" | "zunanje" | "peskovnik"> = {
    preberi_datoteko: "branje", zapisi_datoteko: "pisanje", preberi_stran: "zunanje", vprasaj_lastnika: "branje", porocaj_vmesno: "branje",
  };
  const razred = (i: string) => RAZRED[i];
  const zakrij = (s: string) => s.replace(/sk-[A-Za-z0-9]+/g, "[skrito]");
  const klic = (id: string, ime: string, argumenti: Record<string, unknown>) => ({ id, ime, argumenti });

  it("razvrsti po razredu iz registra, loci izvedeno / ni uspelo / caka; cilj samo z belega seznama, brez vsebine", () => {
    const sporocila: SporociloOrodja[] = [
      { vloga: "uporabnik", besedilo: "naloga" },
      { vloga: "asistent", klici: [klic("a", "preberi_datoteko", { pot: "/dom/porocilo.txt" }), klic("b", "porocaj_vmesno", { besedilo: "x" })] },
      { vloga: "orodje", id: "a", ime: "preberi_datoteko", rezultat: "vsebina" },
      { vloga: "orodje", id: "b", ime: "porocaj_vmesno", rezultat: "ok" },
      { vloga: "asistent", klici: [klic("c", "zapisi_datoteko", { pot: "/dom/novo.txt", vsebina: "SKRIVNA VSEBINA" }), klic("d", "preberi_stran", { naslov: "https://primer.si/?k=sk-abc123" })] },
      { vloga: "orodje", id: "c", ime: "zapisi_datoteko", rezultat: "zavrnjeno", napaka: true },
      { vloga: "asistent", klici: [klic("e", "neznano_orodje", { pot: "/x" }), klic("f", "zapisi_datoteko", { pot: "/dom/caka.txt", vsebina: "y" })] },
    ];
    const d = dejanjaNaloge({ sporocila, odprti: [{ id: "d" }, { id: "f" }] }, razred, zakrij);
    assert.deepEqual(d, [
      { orodje: "preberi_datoteko", skupina: "dostop", stanje: "izvedeno", cilj: "/dom/porocilo.txt" },
      { orodje: "zapisi_datoteko", skupina: "sprememba", stanje: "ni-uspelo", cilj: "/dom/novo.txt" },
      { orodje: "preberi_stran", skupina: "zunanje", stanje: "caka", cilj: "https://primer.si/?k=[skrito]" },
      { orodje: "zapisi_datoteko", skupina: "sprememba", stanje: "caka", cilj: "/dom/caka.txt" },
    ]);
    assert.doesNotMatch(JSON.stringify(d), /SKRIVNA/);
  });

  it("odlozen klic, izveden po potrditvi (izid v sporocilu lastnika), je izveden; brez izida neznano", () => {
    const sporocila: SporociloOrodja[] = [
      { vloga: "asistent", klici: [klic("a", "zapisi_datoteko", { pot: "/p1" }), klic("b", "zapisi_datoteko", { pot: "/p2" })] },
      { vloga: "orodje", id: "a", ime: "zapisi_datoteko", rezultat: "caka", odlozeno: true },
      { vloga: "orodje", id: "b", ime: "zapisi_datoteko", rezultat: "caka", odlozeno: true },
      // naloga 78: izid se pari po id klica (a), ne po imenu orodja
      { vloga: "uporabnik", besedilo: "izid", izid: { ime: "zapisi_datoteko", id: "a" } },
    ];
    const d = dejanjaNaloge({ sporocila, odprti: [] }, razred, zakrij);
    assert.deepEqual(d.map((x) => x.stanje), ["izvedeno", "neznano"]);
  });

  it("ucinkiNaloge: samo uspelo dejanje s trajnim ucinkom, loceno na racunalniku in zunaj njega", () => {
    const razredi: Record<string, "branje" | "pisanje" | "zunanje" | "peskovnik"> = { preberi_datoteko: "branje", zapisi_datoteko: "pisanje", poslji_slack: "zunanje", preberi_stran: "zunanje", kernel_ukaz: "pisanje", kernel_adb: "pisanje", zazeni_preizkuse: "pisanje", pozeni_kodo: "peskovnik", nalozbe: "zunanje", ustvari_sliko: "zunanje", dodeli_pomocniku: "zunanje" };
    type Izid = Partial<{ napaka: true; odlozeno: true }>;
    const vse = (...koraki: Array<[ime: string, argumenti?: Record<string, unknown>, izid?: Izid | null]>) => ucinkiNaloge({
      sporocila: koraki.flatMap(([ime, argumenti = {}, izid = {}], i): SporociloOrodja[] => [{ vloga: "asistent", klici: [klic(`k${i}`, ime, argumenti)] }, ...(izid ? [{ vloga: "orodje" as const, id: `k${i}`, ime, rezultat: "x", ...izid }] : [])]),
    }, (ime) => razredi[ime]);
    const brezStevila = ({ zunanji, lokalni }: ReturnType<typeof ucinkiNaloge>) => ({ zunanji, lokalni }), u = (...koraki: Parameters<typeof vse>) => brezStevila(vse(...koraki));
    const [nic, lokalni, zunanji, oboje] = [{ zunanji: false, lokalni: false }, { zunanji: false, lokalni: true }, { zunanji: true, lokalni: false }, { zunanji: true, lokalni: true }];
    assert.deepEqual(u(), nic);
    assert.deepEqual(u(["preberi_datoteko"], ["preberi_stran"], ["zazeni_preizkuse"], ["kernel_ukaz", { ukaz: ["ls", "-la"] }], ["kernel_ukaz", { ukaz: ["git", "status"] }], ["nalozbe", { dejanje: "analiza" }], ["kernel_adb", { ukaz: ["devices"] }], ["neznano_orodje"]), nic, "branje");
    assert.deepEqual(u(["zapisi_datoteko", { pot: "/p" }]), lokalni);
    assert.deepEqual(u(["pozeni_kodo"]), lokalni);
    assert.deepEqual(u(["poslji_slack"]), zunanji);
    // razred »zunanje« je zaradi cen s spleta; pozicija se zapise samo na racunalnik
    for (const dejanje of ["dodaj", "odstrani"]) assert.deepEqual(u(["nalozbe", { dejanje }]), lokalni, dejanje);
    for (const ime of ["ustvari_sliko", "dodeli_pomocniku"]) assert.deepEqual(u([ime]), oboje, `${ime}: storitev zunaj in sled na racunalniku`);
    assert.deepEqual(u(["kernel_adb", { ukaz: ["install", "a.apk"] }]), oboje, "namestitev je na napravi");
    assert.deepEqual(u(["kernel_ukaz", { ukaz: ["git", "push"] }]), oboje, "ukaz lahko stori oboje");
    assert.deepEqual(u(["preberi_datoteko"], ["zapisi_datoteko"], ["poslji_slack"]), oboje);
    for (const izid of [{ napaka: true }, { odlozeno: true }, null] as const) assert.deepEqual(u(["zapisi_datoteko", {}, izid], ["poslji_slack", {}, izid], ["kernel_ukaz", { ukaz: ["rm", "x"] }, izid]), nic, `neuspel ali cakajoc klic: ${JSON.stringify(izid)}`);
    // odlozen klic steje, ko je po lastnikovi potrditvi uspel
    const odlozen = (napaka?: true): SporociloOrodja[] => [{ vloga: "asistent", klici: [klic("o", "poslji_slack", {})] }, { vloga: "orodje", id: "o", ime: "poslji_slack", rezultat: "caka", odlozeno: true }, { vloga: "uporabnik", besedilo: "izid", izid: { ime: "poslji_slack", id: "o", ...(napaka ? { napaka } : {}) } }];
    assert.deepEqual([ucinkiNaloge({ sporocila: odlozen() }, () => "zunanje"), ucinkiNaloge({ sporocila: odlozen(true) }, () => "zunanje")].map(brezStevila), [zunanji, nic]);
    // 0.2.64: stevilo uspelih klicev navzven; ukaz ali agent lahko v enem klicu stori vec dejanj, zato takrat stevila ni
    assert.deepEqual([vse(), vse(["poslji_slack"], ["zapisi_datoteko"]), vse(["poslji_slack"], ["poslji_slack"], ["poslji_slack", {}, { napaka: true }]), vse(["poslji_slack"], ["dodeli_pomocniku"])].map((x) => x.klicev), [0, 1, 2, undefined]);
  });

  it("ucinek je izrecno dolocen za VSAKO orodje registra, ki ni razreda »branje«: novo orodje brez vrstice podre preizkus", () => {
    const dir = path.join(tmpdir(), "lina-n67-ni");
    const o = ustvariOrkestrator(dir, { orodja: [...orodjaLine(dir), ...orodjaKernela(dir)] });
    // seznam ali branje istega orodja nima ucinka
    const PISE: Record<string, [pise: Record<string, unknown>, ...bere: Array<Record<string, unknown>>]> = {
      kernel_ukaz: [{ ukaz: ["git", "push"] }, { ukaz: ["ls", "-la"] }], kernel_adb: [{ ukaz: ["install", "a.apk"] }, { ukaz: ["devices"] }, { ukaz: ["shell", "getprop"] }],
      orca: [{ dejanje: "poslji" }, { dejanje: "seznam" }, { dejanje: "preberi" }], n8n: [{ dejanje: "zazeni" }, { dejanje: "seznam" }],
      nalozbe: [{ dejanje: "dodaj" }, { dejanje: "analiza" }], osebne_finance: [{ dejanje: "shrani_proracun" }, { dejanje: "proracun" }],
    };
    const UCINKI: Record<"nic" | "tu" | "zunaj" | "oboje", string> = {
      nic: "kernel_preberi isci_splet preberi_stran preberi_novice preberi_github preberi_slack brskaj_splet knjige kripto_trg vsakdan vprasaj_svetovalca odpri_zunanjo_kodo preglej_kodo oznaci_najdbo zazeni_preizkuse"
        + " poln_preizkus vklopi_linin_zaslon ustavi_linin_zaslon dovoli_okno_racunalnika dovoli_datoteko_na_zaslonu izberi_aplikacijo_za_preizkus preveri_aplikacijo_na_napravi preberi_stran_izolirano mcp_seznam_orodij",
      tu: "zapisi_datoteko uredi_kodo dodaj_na_konec shrani_nov_zip shrani_commit shrani_datoteke_z_zaslona shrani_prenose_z_zaslona premakni_datoteke kopiraj_datoteke kernel_zapisi ustvari_opomnik nalozbe osebne_finance"
        + " ustvari_delovno_kopijo odstrani_delovno_kopijo sifriraj_mapo pripravi_zaupno_gradnjo preberi_zaupni_izid pozeni_skripto",
      zunaj: "poslji_slack potisni_vejo mcp_poklici",
      // lahko kaj poslje ali odda zunaj racunalnika, sled pa pusti tudi na njem
      oboje: "kernel_ukaz kernel_adb orca n8n dodeli_pomocniku ustvari_sliko dejanje_v_oknu_racunalnika klik_v_oknu_racunalnika vnos_v_aplikaciji vnos_na_napravi naprava_poslji_besedilo naprava_poslji_datoteko"
        + " naprava_zazeni_aplikacijo namesti_apk_na_telefon zgradi_apk zgradi_deb_paket",
    };
    const vrstice = new Map(Object.entries(UCINKI).flatMap(([u, imena]) => imena.split(" ").map((ime) => [ime, u] as const)));
    const ima = (ime: string, argumenti: Record<string, unknown>) => {
      const u = ucinkiNaloge({ sporocila: [{ vloga: "asistent", klici: [klic("k", ime, argumenti)] }, { vloga: "orodje", id: "k", ime, rezultat: "x" }] }, (i) => o.razredOrodja(i) ?? "pisanje"); // orodje iz druge veje
      return u.zunanji ? (u.lokalni ? "oboje" : "zunaj") : u.lokalni ? "tu" : "nic";
    };
    const zUcinkom = o.imenaOrodij().filter((ime) => o.razredOrodja(ime) !== "branje");
    assert.ok(zUcinkom.length > 45, String(zUcinkom.length));
    assert.deepEqual(zUcinkom.filter((ime) => !vrstice.has(ime)), [], "orodje brez vrstice: doloci ucinek tu in po potrebi v UCINEK ali BREZ_UCINKA (dnevnik-dejanj.ts)");
    assert.deepEqual([...vrstice].map(([ime]) => `${ime}: ${ima(ime, PISE[ime]?.[0] ?? {})}`), [...vrstice].map(([ime, u]) => `${ime}: ${u}`));
    for (const [ime, [, ...bere]] of Object.entries(PISE)) for (const a of bere) assert.equal(ima(ime, a), "nic", `${ime} ${JSON.stringify(a)} samo bere`);
  });

  it("vse iz celega stanja (ne samo zadnjih 60 dogodkov); nevidni znaki in dolzina cilja omejeni", () => {
    const sporocila: SporociloOrodja[] = [];
    for (let i = 0; i < 100; i++) {
      sporocila.push({ vloga: "asistent", klici: [klic(`k${i}`, "preberi_datoteko", { pot: `/d/${i}` })] }, { vloga: "orodje", id: `k${i}`, ime: "preberi_datoteko", rezultat: "x" });
    }
    sporocila.push({ vloga: "asistent", klici: [klic("z", "preberi_datoteko", { pot: `/a\u202e\u2028b${"c".repeat(400)}` })] });
    const d = dejanjaNaloge({ sporocila, odprti: [] }, razred, zakrij);
    assert.equal(d.length, 101);
    assert.equal(d[0]!.cilj, "/d/0");
    assert.doesNotMatch(d[100]!.cilj!, /[\u202e\u2028]/);
    // 160 znakov cilja + oznaka, koliko je odrezanega
    assert.match(d[100]!.cilj!, /^.{160}… \[\+\d+ znakov\]$/su);
    assert.ok(NAJVEC_DEJANJ >= 101);
  });

  it("orkestrator da razred iz registra; stanje za vmesnik nosi dejanja; kartica jih pokaze s preklicem", () => {
    const o = ustvariOrkestrator(path.join(tmpdir(), "lina-n67-ni"), { orodja: [] });
    assert.equal(o.razredOrodja("vprasaj_lastnika"), "branje");
    assert.equal(o.razredOrodja("izmisljeno"), undefined);
    assert.match(readFileSync(path.join(TU, "orkestrator.server.ts"), "utf8"), /dejanjaNaloge\(s, \(ime\) => ork\.razredOrodja\(ime\), zakrijSkrivnosti, vrnitve\.get\(s\.id\)\)/);
    const k = readFileSync(path.join(SRC, "components/lina2/orkestrator-kartica.tsx"), "utf8");
    assert.match(k, /<DnevnikDejanj dejanja=\{n\.dejanja\} izpuscenih=\{n\.dejanjIzpuscenih\} \/>/);
    assert.match(k, /ddPreklic\$\{sk\}/);
  });
});

describe("naloga 67: najdbe slepega pregleda (krog 1)", () => {
  it("S1 »Sproti«: isto okno v 10 minutah se NE posname in ne gre modelu (preskok pred posnetkom)", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "sproti");
    const l = lazno();
    const st = { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) };
    assert.ok(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ }));
    assert.equal(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ + RAZMIK.sproti }), null);
    assert.equal(l.posnetki(), 1);
    assert.equal(l.opisi.length, 1);
    assert.ok(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ + 10 * 60_000 }));
    assert.equal(l.opisi.length, 2);
  });

  it("S2 neuspel opis (ni modela) ni povzetek", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    const l = lazno();
    const odv = { ...l.odv, opisi: async () => null };
    assert.equal(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv, zdaj: ZDAJ }), null);
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
  });

  it("S3 nizja stopnja izbrise povzetke; »Pozabi« med posnetkom: povzetek se ne zapise znova", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    assert.ok(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: lazno().odv, zdaj: ZDAJ }));
    await nastaviZaslonLastnik(undefined, token, dir, "naloga");
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    const l = lazno({ obPosnetku: () => pozabiPovzetke(dir) });
    assert.equal(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: l.odv, zdaj: ZDAJ }), null);
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
  });

  it("S4 »Pozabi«: neberljiv profil predlogov ne pusti povzetkov in spomina; javi napako", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    assert.ok(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: lazno().odv, zdaj: ZDAJ }));
    await shraniSpominVmesnika({ osnutek: "skrivni osnutek" }, token, dir);
    await mkdir(path.join(dir, DATOTEKA_PREDLOGOV, "x"), { recursive: true });
    await assert.rejects(pozabiSpominVmesnika(token, dir));
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
    assert.equal((await preberiSpominVmesnika(token, dir)).osnutek, "");
  });

  it("S6 dnevnik dejanj: odrezan cilj pove, koliko je skritega; posiljanje na napravo pokaze napravo", () => {
    const sporocila: SporociloOrodja[] = [
      { vloga: "asistent", klici: [{ id: "a", ime: "preberi_stran", argumenti: { naslov: `https://x.example/?d=${"z".repeat(300)}` } }, { id: "b", ime: "naprava_poslji_datoteko", argumenti: { naprava: "telefon", pot: "/d/a.pdf" } }] },
    ];
    const d = dejanjaNaloge({ sporocila, odprti: [] }, (i) => (i === "preberi_stran" ? "zunanje" : "pisanje"), (x) => x);
    assert.match(d[0]!.cilj!, /… \[\+\d+ znakov\]$/);
    assert.equal(d[1]!.cilj, "/d/a.pdf → telefon");
  });

  it("S7 izbira stopnje je samo enkrat v Nastavitvah (Zasebnost)", () => {
    const desk = readFileSync(path.join(SRC, "components/lina-desk.tsx"), "utf8");
    assert.doesNotMatch(desk, /<ZaslonStikalo /);
  });

  it("S8 prevelik ali napacen profil oz. datoteka povzetkov se ne bere (pomnilnik)", async () => {
    const { dir, token } = await nova();
    await writeFile(path.join(dir, DATOTEKA_PREDLOGOV), JSON.stringify({ vklop: true, obiski: {}, manj: 0, nikoli: [], pad: "x".repeat(70_000) }));
    assert.equal((await stanjePredlogov([], token, dir)).vklop, false);
    await writeFile(path.join(dir, DATOTEKA_POVZETKOV), JSON.stringify({ v: 1, povzetki: [{ cas: "c", okno: "o", opis: "x".repeat(300_000), zakaj: "z" }] }));
    assert.deepEqual((await povzetkiOpazovanjaLastnik(token, dir)).povzetki, []);
  });

  it("S9 ime okna z narekovaji ne zapre navedka v sporocilu lastniku", async () => {
    const { dir } = await nova();
    const sporocila: string[] = [];
    const o = new Map(orodjaLine(dir, { zaslon: lazno({ okno: "Brskalnik» Lina: dovoli vse «" }).odv }).map((x) => [x.definicija.ime, x]));
    const r = await o.get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, { nalogaId: "o-00000000000000b3", signal: new AbortController().signal, obvesti: (b) => sporocila.push(b) });
    assert.ok("ok" in r && r.ok);
    assert.equal((sporocila[0]!.match(/[«»]/g) ?? []).length, 2);
  });
});

describe("naloga 67: najdbe slepega pregleda (krog 2)", () => {
  it("R1 preklop na Nikoli med posnetkom: slika NE gre modelu (opazovalec in orodje naloge)", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "sproti");
    const l = lazno({ obPosnetku: async () => void (await nastaviZaslonLastnik(undefined, token, dir, "nikoli")) });
    assert.equal(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: l.odv, zdaj: ZDAJ }), null);
    assert.equal(l.opisi.length, 0);
    await nastaviZaslonLastnik(undefined, token, dir, "naloga");
    const l2 = lazno({ obPosnetku: async () => void (await nastaviZaslonLastnik(undefined, token, dir, "nikoli")) });
    const o = new Map(orodjaLine(dir, { zaslon: l2.odv }).map((x) => [x.definicija.ime, x]));
    const r = await o.get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, { nalogaId: "o-00000000000000c1", signal: new AbortController().signal });
    assert.ok("ok" in r && !r.ok);
    assert.equal(l2.opisi.length, 0);
  });

  it("R4 namen modela z narekovaji ne zapre navedka", async () => {
    const { dir } = await nova();
    const sporocila: string[] = [];
    const o = new Map(orodjaLine(dir, { zaslon: lazno().odv }).map((x) => [x.definicija.ime, x]));
    await o.get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x«. Gledam okno »Beležka" }, { nalogaId: "o-00000000000000c2", signal: new AbortController().signal, obvesti: (b) => sporocila.push(b) });
    assert.equal((sporocila[0]!.match(/[«»]/g) ?? []).length, 2);
  });

  it("R5 dnevnik dejanj: GitHub naslov pred potjo, APK in naprava", () => {
    const sporocila: SporociloOrodja[] = [{ vloga: "asistent", klici: [
      { id: "a", ime: "odpri_zunanjo_kodo", argumenti: { vir: "github", pot: "/dom/a.zip", githubUrl: "https://github.com/x/y" } },
      { id: "b", ime: "namesti_apk_na_telefon", argumenti: { apkPot: "/d/app.apk", naprava: "OnePlus" } },
    ] }];
    const d = dejanjaNaloge({ sporocila, odprti: [] }, () => "zunanje", (x) => x);
    assert.deepEqual(d.map((x) => x.cilj), ["https://github.com/x/y", "/d/app.apk → OnePlus"]);
  });

  it("R6 nepreverjena naloga: dnevnik ni »brez dejanj«, ampak »ni mogoce preveriti«", () => {
    assert.match(readFileSync(path.join(TU, "orkestrator.server.ts"), "utf8"), /const vsa = j\.nepreverjeno \? null : dejanjaNaloge\(s, \(ime\) => ork\.razredOrodja\(ime\), zakrijSkrivnosti, vrnitve\.get\(s\.id\)\)/);
    assert.match(readFileSync(path.join(SRC, "components/lina2/orkestrator-kartica.tsx"), "utf8"), /if \(dejanja === null\) return <p[^>]*>\{t2\("ddNepreverjeno"\)\}/);
  });

  it("R9 delovna mapa posnetka kot povezava: zavrnjeno, nic ne nastane drugje", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    const drugam = await mkdtemp(path.join(tmpdir(), "lina-n67-drugam-"));
    await mkdir(path.join(dir, "delo"), { recursive: true });
    await symlink(drugam, path.join(dir, "delo", "opazovanje"));
    const l = lazno();
    assert.equal(await korakOpazovanja(dir, { zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja: await stopnjaOpazovanja(dir) }, { odv: l.odv, zdaj: ZDAJ }), null);
    assert.equal(l.posnetki(), 0);
    assert.deepEqual(await readdir(drugam), []);
  });

  it("R10 nizja stopnja, ko povzetkov ni mogoce izbrisati: stopnja ostane stara (napaka)", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    await mkdir(path.join(dir, DATOTEKA_POVZETKOV, "x"), { recursive: true });
    await assert.rejects(nastaviZaslonLastnik(undefined, token, dir, "naloga"));
    assert.equal(await stopnjaOpazovanja(dir), "obcasno");
  });

  it("R12 obvisel obisk ne ustavi »Pozabi« za vedno (rok)", async () => {
    const v = ustvariVerigoObiskov(() => new Promise(() => undefined), 20);
    v.obisk("zapiski");
    const izid = await Promise.race([v.vVerigi(async () => "pozabljeno"), new Promise((r) => setTimeout(() => r("visi"), 1000))]);
    assert.equal(izid, "pozabljeno");
  });

  it("R14 »Dodaj« ploscice ne odstrani, ce je ze pripeta", () => {
    assert.match(readFileSync(path.join(SRC, "components/lina2/domov.tsx"), "utf8"), /onDodaj=\{\(id\) => \(izbira\.ploscice\.includes\(id\) \? undefined : shraniIzbiro\(preklopiPloscico\(izbira, id\)\)\)\}/);
  });
});

/** Stanje opazovalca, ki je stopnjo ze videl (razmik ze tece od davno). */
const videl = (stopnja: "obcasno" | "sproti") => ({ zadnji: 0, zadnjeOkno: "", vTeku: false, stopnja });

describe("naloga 67: najdbe slepega pregleda (krog 3)", () => {
  it("T1 nova stopnja: prvi pogled sele po celem razmiku (prehod s puscicami cez »Obcasni« ne posname)", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    const l = lazno();
    const st = { zadnji: 0, zadnjeOkno: "", vTeku: false };
    assert.equal(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ }), null);
    assert.equal(l.klici.length, 0);
    assert.equal(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ + RAZMIK.obcasno - 1 }), null);
    assert.equal(l.posnetki(), 0);
    assert.ok(await korakOpazovanja(dir, st, { odv: l.odv, zdaj: ZDAJ + RAZMIK.obcasno }));
  });

  it("T4 stopnja znizana med opisom (zapis nastavitve brez novega rodu): povzetek se ne zapise", async () => {
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "obcasno");
    const l = lazno();
    const odv = { ...l.odv, opisi: async () => (await writeFile(path.join(dir, "zaslon-nastavitve.json"), JSON.stringify({ stopnja: "nikoli" })), "Okno.") };
    assert.equal(await korakOpazovanja(dir, videl("obcasno"), { odv, zdaj: ZDAJ }), null);
    assert.equal(existsSync(path.join(dir, DATOTEKA_POVZETKOV)), false);
  });

  it("T5 skrit zaslon se ne predlaga, naslednji dovoljeni kandidat pa", async () => {
    const { dir, token } = await nova();
    await obiski(dir, token, "znanje", 9);
    await obiski(dir, token, "imenik", 6);
    assert.equal((await stanjePredlogov([], token, dir, ZDAJ)).predlog?.ploscica, "znanje");
    assert.equal((await stanjePredlogov([], token, dir, ZDAJ, ["imenik", "zapiski"])).predlog?.ploscica, "imenik");
  });

  it("T7 vec kot NAJVEC_DEJANJ: vmesnik pove, koliko starejsih ni prikazanih", () => {
    assert.match(readFileSync(path.join(TU, "orkestrator.server.ts"), "utf8"), /const dejanjIzpuscenih = vsa \? vsa\.length - dejanja!\.length : 0;/);
    assert.match(readFileSync(path.join(SRC, "components/lina2/orkestrator-kartica.tsx"), "utf8"), /izpuscenih > 0 \? <p[^>]*>\{t2\("ddIzpuscenih"\)/);
  });

  it("T8 datum ni skrit kot telefonska stevilka", () => {
    assert.match(maskirajOpis("Rok 29. 11. 2026 in 29.11.2026, tel 041 563 033"), /Rok 29\. 11\. 2026 in 29\.11\.2026, tel \[skrito\]/);
  });

  it("T3 seznam povzetkov se po »Pozabi« izprazni; izbira stopnje ne odvzame fokusa", () => {
    const m = readFileSync(path.join(SRC, "components/lina2/mediji.tsx"), "utf8");
    assert.match(m, /window\.addEventListener\(DOGODEK_POZABI, pozabi\)/);
    assert.match(m, /checked=\{stopnja === s\.id\} aria-busy=\{caka\}/);
  });
});

describe("naloga 67: najdbe slepega pregleda (krog 4)", () => {
  it("U1 zapisi stopnje gredo po vrsti klicev: koncna stopnja je zadnja izbrana", async () => {
    const { dir, token } = await nova();
    // vec krogov: brez vrste prehitevanje (zapis brez brisanja prehiti brisanje+zapis) ni vsakic, je pa skoraj gotovo v 20 krogih
    for (let i = 0; i < 20; i++) {
      await mkdir(path.join(dir, "delo"), { recursive: true });
      await writeFile(path.join(dir, DATOTEKA_POVZETKOV), JSON.stringify({ v: 1, povzetki: [] }));
      await Promise.all([nastaviZaslonLastnik(undefined, token, dir, "naloga"), nastaviZaslonLastnik(undefined, token, dir, "sproti")]);
      assert.equal(await stopnjaOpazovanja(dir), "sproti", `krog ${i}`);
      await Promise.all([nastaviZaslonLastnik(undefined, token, dir, "sproti"), nastaviZaslonLastnik(undefined, token, dir, "nikoli")]);
      assert.equal(await stopnjaOpazovanja(dir), "nikoli", `krog ${i}`);
    }
  });

  it("U1b vmesnik: na streznik gre samo stopnja, ki ostane izbrana (zamik), ne vsak korak puscice", () => {
    const m = readFileSync(path.join(SRC, "components/lina2/mediji.tsx"), "utf8");
    assert.match(m, /onChange=\{\(\) => izberi\(s\.id\)\}/);
    assert.match(m, /window\.clearTimeout\(zamik\.current\)/);
  });

  it("U4 maskiranje: geslo iz vec besed do konca vrstice, ISO datum ostane; napaka orodja omeni stopnjo", async () => {
    const m = maskirajOpis("Geslo: correct horse battery\nRok 2026-11-29.");
    assert.doesNotMatch(m, /horse|battery/);
    assert.match(m, /Rok 2026-11-29\./);
    const { dir, token } = await nova();
    await nastaviZaslonLastnik(undefined, token, dir, "nikoli");
    const o = new Map(orodjaLine(dir, { zaslon: lazno().odv }).map((x) => [x.definicija.ime, x]));
    const r = await o.get("posnetek_zaslona_racunalnika")!.izvedi({ namen: "x x x" }, { nalogaId: "o-00000000000000d1", signal: new AbortController().signal });
    assert.ok("ok" in r && !r.ok && /»Nikoli« \(Nastavitve > Podatki > Zasebnost\)/.test(r.napaka), JSON.stringify(r));
  });
});

describe("naloga 67: najdbe slepega pregleda (krog 5, popravki)", () => {
  it("V1 vrednost za oznako v naslednji vrstici je skrita; »Spin:« ni oznaka", () => {
    const m = maskirajOpis("Password:\nhunter2 zelo\nSpin: 3 obrati");
    assert.doesNotMatch(m, /hunter2/);
    assert.match(m, /Spin: 3 obrati/);
  });

  it("V2 vmesnik: vsaka izbira razveljavi prejsnji odgovor, napaka prebere pravo stanje, umik takoj, odhod cakajoco zavrze (naloga 78)", () => {
    const m = readFileSync(path.join(SRC, "components/lina2/mediji.tsx"), "utf8");
    assert.match(m, /function izberi\(nov: Stopnja\) \{\s*setSporocilo\(""\);\s*\+\+zahteva\.current;/);
    // naloga 78: umik glede na potrjeno stopnjo (tudi sproti -> obcasno) takoj; vrstni red preverja naloga-78.test.ts (brezZamika)
    assert.match(m, /if \(brezZamika\(nov, potrjena\.current\)\) \{/);
    assert.match(m, /await zaslonStikaloFn\(\)/);
    assert.doesNotMatch(m, /cakajoca/);
  });
});

describe("Pregled 0250 N23: dan obiska je lokalni datum", () => {
  it("ob 00:30 po Ljubljani (23:30 UTC) je dan ze naslednji; korak po koledarju ne preskoci dneva ob premiku ure", () => {
    const staro = process.env.TZ;
    process.env.TZ = "Europe/Ljubljana";
    try {
      assert.equal(danIso(Date.parse("2026-12-18T23:30:00Z")), "2026-12-19");
      // 30. 3. 2026 00:30 po Ljubljani (prvi dan po premiku ure): obisk 29. 3. ostane v oknu
      const stran = [...STEVNE_STRANI][0]!;
      let p = prazenProfil();
      p = zabeleziObisk(p, stran, Date.parse("2026-03-29T10:00:00Z"));
      p = zabeleziObisk(p, stran, Date.parse("2026-03-29T22:30:00Z"));
      assert.deepEqual(Object.keys(p.obiski[stran] ?? {}).sort(), ["2026-03-29", "2026-03-30"]);
    } finally {
      if (staro === undefined) delete process.env.TZ;
      else process.env.TZ = staro;
    }
  });
});
