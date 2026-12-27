/**
 * »Razveljavi zadnje« po pregledu 0.2.64 (22. 12. 2026): ukaz in orodje brez kopije, teki rutin, naloga, ki se tece, ponudba starejsega zapisa z
 * »da«, ter gumb po vrnjenem premiku in razveljavljenem zapisu. Ukazi so lazna orodja (nic se ne izvede); zapisi, premiki, orkestrator in
 * razveljavitev so pravi, samo v zacasnih mapah. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { zadnjiZapis, dejanjaNaloge, izberiRazveljavitev } from "./dnevnik-dejanj.ts";
import { ovijNavodiloRutine } from "./openbot/routine-planner.ts";
import type { IzidOrodja, OrodjeOrkestratorja, RazredTveganja } from "./orkestrator.ts";
import { povrniKopijo, seznamKopij } from "./kopije-prepisov.server.ts";
import { shraniIzbiroJezika } from "./jezik.server.ts";
import { imenovanaVrsta } from "./lokalni-ukazi.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { jeZankaNalogeVTeku, stanjeOrkestratorja, ustvariOrkestrator, type KlicModela, type Orkestrator } from "./orkestrator.server.ts";
import { pripraviPonovitev } from "./pogovor-ponovi.server.ts";
import { nadaljujArhiviranPogovor, novPogovor } from "./pogovori-arhiv.server.ts";
import { DATOTEKA_PREMIKOV, premakni } from "./premiki.server.ts";
import { samoLinux } from "./preizkus-platforma.ts";
import type { KlicOrodja, RezultatOrodij } from "./providers.ts";
import * as R from "./razveljavi-zapis.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

const STARO = `dva\n${Array.from({ length: 30 }, (_, i) => `vrstica ${i}`).join("\n")}\n`;
const NOVO = STARO.replace("dva", "DVA");
type Klic = [ime: string, argumenti: Record<string, unknown>];
let baza = "", root = "", proj = "", token = "", stevec = 0;

beforeEach(async () => {
  baza = await realpath(await mkdtemp(path.join(tmpdir(), "lina-razv-zadnje-")));
  [root, proj] = [path.join(baza, "podatki"), path.join(baza, "projekt")];
  for (const m of [root, proj, path.join(baza, "smeti")]) await mkdir(m, { recursive: true });
  const podpisi = { podpisMap: await podpisSeznama(root, "mape", [proj]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) };
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [proj], naloge: [], prepovedane: [], ...podpisi }));
  token = await setupOwner("geslo-razveljavi-1234", root);
});
afterEach(async () => {
  await rm(baza, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const p = (ime: string) => path.join(proj, ime);
const beri = (f: string) => readFile(f, "utf8");
/** Obstojeca datoteka, ki jo Lina prepise (razveljavitev vrne STARO, brez smetnjaka). */
async function prepis(ime: string): Promise<Klic> {
  await writeFile(p(ime), STARO);
  return ["zapisi_datoteko", { pot: p(ime), vsebina: NOVO, prepisi: true }];
}
const premik = async (iz: string, v: string): Promise<Klic> => {
  await writeFile(p(iz), iz);
  return ["premakni_datoteke", { premiki: [{ iz: p(iz), v: p(v) }] }];
};
const ukaz = (...argumenti: string[]): Klic => ["kernel_ukaz", { ukaz: argumenti }];
const USPEH: IzidOrodja = { ok: true, rezultat: "Izhodna koda: 0\nstdout:\n\nstderr:\n" };
const nizi = { type: "array", items: { type: "string" } } as const;
const properties = { ukaz: nizi, premiki: { type: "array", items: { type: "object", properties: { iz: { type: "string" }, v: { type: "string" } } } }, ...Object.fromEntries(["mapa", "naprava", "opis", "izhodnaMapa", "dejanje", "pot", "vsebina"].map((x) => [x, { type: "string" }])) };
const orodje = (ime: string, razred: RazredTveganja, izvedi: OrodjeOrkestratorja["izvedi"] = async () => USPEH) =>
  ({ razred, potrditev: false, definicija: { ime, opis: ime, parametri: { type: "object", properties } }, izvedi }) as OrodjeOrkestratorja;

/** Prava naloga do konca; ukazi in druga orodja brez kopije so lazna, premik je pravi (premiki.server.ts). */
async function naloga(klici: Klic[], o: { cilj?: string; izidUkaza?: IzidOrodja; lazna?: Array<[string, RazredTveganja]>; samoUstvari?: boolean } = {}): Promise<{ o: Orkestrator; id: string }> {
  const lazna = [
    orodje("kernel_ukaz", "pisanje", async () => o.izidUkaza ?? USPEH),
    orodje("premakni_datoteke", "pisanje", (a, k) => premakni(root, a.premiki, { nalogaId: k.nalogaId, klicId: k.klicId ?? "", ustvariMape: true }, { dovoli: async (pot) => ({ pot }) })),
    ...(o.lazna ?? []).map(([ime, razred]) => orodje(ime, razred)),
  ];
  const imena = new Set(lazna.map((x) => x.definicija.ime));
  const odgovori: RezultatOrodij[] = [...klici.map(([ime, argumenti]) => [{ id: "x", ime, argumenti }] as KlicOrodja[]), []].map((k) => ({ ok: true, besedilo: k.length ? "" : "Konec.", klici: k, usage: { vhod: 1, izhod: 1, predpomnjeni: 0 }, razlogKonca: k.length ? "orodje" : "konec" }));
  let i = 0;
  const klicModela: KlicModela = async () => odgovori[Math.min(i++, odgovori.length - 1)]!;
  const ork = ustvariOrkestrator(root, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela, orodja: [...orodjaLine(root).filter((x) => !imena.has(x.definicija.ime)).map((x) => ({ ...x, potrditev: false, potrditevZa: undefined })), ...lazna] });
  const { id } = await ork.nova({ cilj: o.cilj ?? `Uredi datoteke ${++stevec}.` });
  if (o.samoUstvari) return { o: ork, id };
  let s = await ork.teci(id);
  for (let n = 0; n < 1500 && (s.faza !== "koncano" || jeZankaNalogeVTeku(id)); n++) {
    for (const v of stanjeVprasanjZaRoot(root).vprasanja) if (v.naloga === id && v.stanje === "caka") await odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik");
    await new Promise((r) => setTimeout(r, 10));
    s = (await ork.preberi(id))!;
  }
  assert.equal(s.faza, "koncano", JSON.stringify(s.dogodki.map((d) => d.besedilo)));
  return { o: ork, id };
}
const vSmetnjak = (pot: string) => rename(pot, path.join(baza, "smeti", path.basename(pot)));
/** Stavek »razveljavi zadnje« brez pogovora (potrjena = Linino vprasanje, na katero lastnik odgovori »da«). */
const stavek = (o: Orkestrator, potrjena?: string) => R.razveljaviZadnjiZapis(root, undefined, { naloge: o, vSmetnjak }, undefined, potrjena);
const pogovor = async (b: string) => (await asistentPogovor(b, token, root)).zgodovina.at(-1)!;
/** Dejanje, ki ga kaze gumb na kartici (ista funkcija in isti podatki kot stanjeOrkestratorja); brez nove kode pade trditev, ne uvoz. */
const gumb = async (o: Orkestrator, id: string) => {
  const s = (await o.preberi(id))!;
  const vrnitve = await (R as { vrnitveNalog?: typeof R.vrnitveNalog }).vrnitveNalog?.(root, [s]);
  return dejanjaNaloge(s, (ime) => o.razredOrodja(ime), (x) => x, vrnitve?.get(id)).find((d) => d.razveljavljivo) ?? null;
};
const VPRASANJE = /Ali naj to razveljavim\? Odgovorite »da«\.$/;

describe("zadnje dejanje je ukaz ali orodje brez kopije", () => {
  it("zapis, nato rm: Lina pove, da ukaza ne zna razveljaviti, ponudi zapis s potjo in ga razveljavi sele po »da«", async () => {
    await naloga([await prepis("porocilo.txt"), ukaz("rm", "-rf", p("slike"))], { cilj: "Naredi porocilo in izbrisi slike." });
    const r = await pogovor("Razveljavi zadnjo spremembo.");
    assert.equal(await beri(p("porocilo.txt")), NOVO, "zapis se brez potrditve ne razveljavi namesto ukaza");
    assert.match(r.besedilo, /ukaz, ki ga ne znam razveljaviti/);
    for (const x of ["rm -rf …/slike", p("porocilo.txt"), "»Naredi porocilo in izbrisi slike.«"]) assert.ok(r.besedilo.includes(x), r.besedilo);
    assert.match(r.besedilo, VPRASANJE);
    assert.equal(r.cakaPotrditev, true, "odjemalec ve, da Lina caka na »da«");
    assert.match((await pogovor("Da.")).besedilo, /^Razveljavljeno\./);
    assert.equal(await beri(p("porocilo.txt")), STARO);
    // ukaz ostane zadnje dejanje, zapisa za ponudbo ni vec
    const se = await pogovor("razveljavi zadnje");
    assert.match(se.besedilo, /ne znam razveljaviti/);
    assert.doesNotMatch(se.besedilo, /Odgovorite/);
  });

  it("»ne« ne spremeni nicesar; sporocilo z vticnice OS in tuje vprasanje ne razveljavita", async () => {
    const { o } = await naloga([await prepis("a.txt"), ukaz("mv", "x", "y")]);
    assert.match((await pogovor("razveljavi zadnje")).besedilo, VPRASANJE);
    const os = await asistentPogovor("da", token, root, undefined, undefined, undefined, undefined, true);
    assert.match(os.zgodovina.at(-1)!.besedilo, /samo v pogovoru v oknu Line/);
    assert.equal(await beri(p("a.txt")), NOVO);
    assert.match((await pogovor("razveljavi zadnje")).besedilo, VPRASANJE);
    assert.match((await pogovor("ne")).besedilo, /ničesar nisem spremenila/);
    const r = await stavek(o, "Model pravi nekaj podobnega. Ali naj to razveljavim? Odgovorite »da«.");
    assert.deepEqual([r.ok, await beri(p("a.txt"))], [false, NOVO], r.sporocilo);
  });

  for (const [ime, razred, argumenti, kaze] of [
    ["shrani_commit", "pisanje", { mapa: "/x/kopija" }, "/kopija"], ["ustvari_opomnik", "pisanje", { opis: "Zobozdravnik" }, "Zobozdravnik"], ["poslji_slack", "zunanje", {}, ""],
    ["dodeli_pomocniku_nov", "zunanje", {}, ""], ["kernel_adb", "pisanje", { ukaz: ["install", "a.apk"], naprava: "SERIJSKA" }, "adb install a.apk"], ["shrani_nov_zip", "pisanje", { izhodnaMapa: "/x/zip" }, "/zip"],
    ["orca", "pisanje", { dejanje: "poslji" }, ""],
  ] as Array<[string, RazredTveganja, Record<string, unknown>, string]>) {
    it(`${ime} po zapisu: starejsi zapis se samo ponudi`, async () => {
      const { o, id } = await naloga([await prepis("a.txt"), [ime, argumenti]], { lazna: [[ime, razred]] });
      const r = await stavek(o);
      assert.equal(r.ok, false);
      assert.equal(await beri(p("a.txt")), NOVO);
      for (const x of [kaze, ime === "kernel_adb" ? "" : ime, p("a.txt")]) assert.ok(r.sporocilo.includes(x), r.sporocilo);
      assert.match(r.sporocilo, VPRASANJE);
      assert.equal(await gumb(o, id), null, "gumb ne ponuja starejsega zapisa namesto zadnjega dejanja");
      const g = await R.razveljaviZadnjiZapis(root, id, { naloge: o });
      assert.deepEqual([g.ok, await beri(p("a.txt"))], [false, NOVO]);
      assert.doesNotMatch(g.sporocilo, /Odgovorite/, "gumb ne sprasuje, ker nanj v pogovoru ni odgovora");
      assert.equal((await stavek(o, r.sporocilo)).ok, true);
      assert.equal(await beri(p("a.txt")), STARO);
    });
  }

  it("branje, preizkus in zavrnjen ukaz niso dejanje; ukaz, ki je tekel z napako ali bil prekinjen, je", async () => {
    const lazna: Array<[string, RazredTveganja, string?]> = [["preberi_stran", "zunanje"], ["zazeni_preizkuse", "pisanje"], ["kernel_preberi", "pisanje"], ["preglej_kodo", "zunanje"],
      ["orca", "pisanje", "seznam"], ["n8n", "pisanje", "seznam"], ["nalozbe", "zunanje", "analiza"], ["osebne_finance", "pisanje", "proracun"], ["kernel_adb", "pisanje"]];
    const { o, id } = await naloga([await prepis("a.txt"), ["kernel_adb", { ukaz: ["shell", "getprop", "ro.product.model"], naprava: "SERIJSKA" }], ukaz("ls", "-la", proj), ukaz("git", "status", "--short"), ukaz("grep", "-rn", "dva", proj),
      ...lazna.slice(0, -1).map(([ime, , dejanje]): Klic => [ime, dejanje ? { dejanje } : {}]), ["seznam_mape", { pot: proj }]], { lazna: lazna.map(([ime, razred]) => [ime, razred]) });
    assert.equal((await gumb(o, id))?.cilj, p("a.txt"));
    assert.equal((await stavek(o)).ok, true);
    for (const [i, [napaka, steje, argumenti]] of ([["Lastnik je zavrnil dejanje.", false, "rm -rf slike"], ["Lina-Kernel tega ne izvede: brisanje cele mape.", false, "rm -rf slike"],
      ["Izhodna koda: 1\nstdout:\n\nstderr:\nrm: x", true, "git commit -m x"], ["Orodje ni koncalo v roku.", true, "git diff --output=x"]] as const).entries()) {
      const n = await naloga([await prepis(`b${i}.txt`), ukaz(...argumenti.split(" "))], { izidUkaza: { ok: false, napaka } });
      const r = await stavek(n.o);
      assert.deepEqual([r.ok, await beri(p(`b${i}.txt`)), r.sporocilo.includes(`ne znam razveljaviti, zato nisem spremenila ničesar: ${argumenti}`)], steje ? [false, NOVO, true] : [true, STARO, false], `${napaka}: ${r.sporocilo}`);
    }
  });

  it("samo ukaz, ali starejsi zapis, ki ga ni mogoce vrniti: brez ponudbe, ki ne bi delovala", async () => {
    const samo = await naloga([ukaz("rm", "x")]);
    assert.doesNotMatch((await stavek(samo.o)).sporocilo, /Odgovorite|zapisala:/);
    const n = await naloga([await prepis("a.txt"), ukaz("rm", "x")]);
    await writeFile(p("a.txt"), "lastnikovo\n");
    const r = await stavek(n.o);
    assert.match(r.sporocilo, /ne znam razveljaviti/);
    assert.doesNotMatch(r.sporocilo, /Odgovorite/);
    assert.equal(await beri(p("a.txt")), "lastnikovo\n");
  });

  it("zadnjega zapisa ni mogoce vrniti (lastnik ga je spremenil): pove razlog in ponudi zapis pred njim; cela dolga pot", async () => {
    const dolgo = `${"dolgo-ime-".repeat(20)}.txt`;
    const { o } = await naloga([await prepis(dolgo), await prepis("b.txt")]);
    await writeFile(p("b.txt"), "lastnikovo\n");
    const r = await stavek(o);
    assert.match(r.sporocilo, /po mojem zapisu spremenila/);
    assert.ok(r.sporocilo.includes(p(dolgo)), "pot ni skrajsana");
    assert.match(r.sporocilo, VPRASANJE);
    assert.equal((await stavek(o, r.sporocilo)).ok, true);
    assert.deepEqual([await beri(p(dolgo)), await beri(p("b.txt"))], [STARO, "lastnikovo\n"]);
  });

  it("»da« ne velja vec, ko se stanje med vprasanjem in odgovorom spremeni", async () => {
    const { o } = await naloga([await prepis("a.txt"), ukaz("rm", "x")]);
    const r = await stavek(o);
    await naloga([await prepis("c.txt")]);
    const da = await stavek(o, r.sporocilo);
    assert.equal(da.ok, false);
    assert.match(da.sporocilo, /Stanje se je medtem spremenilo/);
    assert.deepEqual([await beri(p("a.txt")), await beri(p("c.txt"))], [NOVO, NOVO]);
  });
});

describe("katera naloga je zadnja", () => {
  for (const jezik of ["sl", "en"] as const) for (const zapise of [false, true]) {
    it(`tek rutine (${jezik}, ${zapise ? "z zapisom" : "brez zapisa"}) ni lastnikovo zadnje dejanje`, async () => {
      await naloga([await prepis("pogodba.txt")], { cilj: "Popravi pogodbo." });
      await naloga(zapise ? [await prepis("dnevno-porocilo.txt")] : [], { cilj: ovijNavodiloRutine("Pripravi dnevno porocilo.", jezik) });
      const r = await pogovor("razveljavi zadnje");
      assert.match(r.besedilo, /^Razveljavljeno\./);
      assert.equal(await beri(p("pogodba.txt")), STARO);
      if (zapise) assert.equal(await beri(p("dnevno-porocilo.txt")), NOVO, "datoteka rutine ostane");
    });
  }

  it("lastnikov popravek teka rutine je lastnikova naloga", async () => {
    await naloga([await prepis("a.txt")]);
    await naloga([await prepis("b.txt")], { cilj: `${ovijNavodiloRutine("Porocilo.", "sl")}\n\nPopravek lastnika po koncu naloge:\nDodaj datum.` });
    assert.match((await pogovor("razveljavi zadnje")).besedilo, /^Razveljavljeno\./);
    assert.deepEqual([await beri(p("a.txt")), await beri(p("b.txt"))], [NOVO, STARO]);
  });

  it("naloga, ki se tece: Lina pove njen cilj in ponudi zadnjo koncano", async () => {
    await naloga([await prepis("a.txt")], { cilj: "Popravi pogodbo za Novaka." });
    const { o, id } = await naloga([], { cilj: "Preglej vse racune za leto 2026.", samoUstvari: true });
    const r = await pogovor("razveljavi zadnje");
    assert.match(r.besedilo, /»Preglej vse racune za leto 2026\.« še ni končana/);
    assert.ok(r.besedilo.includes("»Popravi pogodbo za Novaka.«") && r.besedilo.includes(p("a.txt")), r.besedilo);
    assert.match(r.besedilo, VPRASANJE);
    assert.equal(await beri(p("a.txt")), NOVO);
    // gumb na tekoci nalogi ne ponuja druge naloge
    const g = await R.razveljaviZadnjiZapis(root, id, { naloge: o });
    assert.deepEqual([g.ok, g.sporocilo.includes(p("a.txt"))], [false, false]);
    assert.match(g.sporocilo, /»Preglej vse racune za leto 2026\.« še ni končana/);
    assert.match((await pogovor("da")).besedilo, /^Razveljavljeno\./);
    assert.equal(await beri(p("a.txt")), STARO);
  });

  it("naloga, ki se tece, zadnja koncana pa se je koncala z ukazom: Lina pove oboje in ponudi zapis pred ukazom", async () => {
    await naloga([await prepis("a.txt"), ukaz("rm", "-rf", p("slike"))]);
    const { o } = await naloga([], { cilj: "Dolga naloga.", samoUstvari: true });
    const r = await stavek(o);
    for (const x of ["»Dolga naloga.« še ni končana", "ukaz, ki ga ne znam razveljaviti", p("a.txt")]) assert.ok(r.sporocilo.includes(x), r.sporocilo);
    assert.match(r.sporocilo, VPRASANJE);
    assert.equal((await stavek(o, r.sporocilo)).ok, true);
    assert.equal(await beri(p("a.txt")), STARO);
  });

  it("»nadaljuj«, »ok«, »v redu« in »lahko« so namenjeni tekoci nalogi: datoteke druge naloge ne razveljavijo, samo »da«", async () => {
    await naloga([await prepis("a.txt")], { cilj: "Popravi pogodbo." });
    await naloga([], { cilj: "Dolga naloga.", samoUstvari: true });
    for (const b of ["nadaljuj", "ok", "v redu", "lahko", "kar daj", "izvedi"]) {
      assert.match((await pogovor("razveljavi zadnje")).besedilo, VPRASANJE);
      const o = await pogovor(b);
      assert.doesNotMatch(o.besedilo, /^Razveljavljeno\./, b);
      assert.equal(await beri(p("a.txt")), NOVO, b);
    }
    // »da«, ki ni takoj za vprasanjem (vmes je Lina odgovorila nekaj drugega), ne velja
    await pogovor("dodaj AAPL 10 v moje naložbe");
    await pogovor("da");
    assert.equal(await beri(p("a.txt")), NOVO);
    assert.match((await pogovor("razveljavi zadnje")).besedilo, VPRASANJE);
    assert.match((await pogovor("Da.")).besedilo, /^Razveljavljeno\./);
    assert.equal(await beri(p("a.txt")), STARO);
  });

  it("lastnik je po nalogi v pogovoru storil se nekaj (zapis nalozb): Lina zapis datoteke samo ponudi s potjo; nalozba ostane", async () => {
    const { o } = await naloga([await prepis("a.txt"), await prepis("b.txt")], { cilj: "Popravi pogodbo." });
    assert.match((await pogovor("dodaj AAPL 10 v moje naložbe")).besedilo, /AAPL/);
    const r = await pogovor("razveljavi zadnje");
    for (const x of ["Razveljavim lahko samo datoteke", "»Popravi pogodbo.«", p("b.txt")]) assert.ok(r.besedilo.includes(x), r.besedilo);
    assert.match(r.besedilo, VPRASANJE);
    assert.equal(await beri(p("b.txt")), NOVO);
    assert.match((await pogovor("da")).besedilo, /^Razveljavljeno\./);
    assert.deepEqual([await beri(p("b.txt")), await beri(p("a.txt"))], [STARO, NOVO]);
    // brez drugega sporocila po dejanju ni dvoma
    await naloga([await prepis("c.txt")]);
    assert.match((await pogovor("razveljavi zadnje")).besedilo, /^Razveljavljeno\./);
    assert.equal(await beri(p("c.txt")), STARO);
    // tudi ponovljen stavek ni »drugo sporocilo«: gre po vrsti nazaj brez vprasanja
    await naloga([await prepis("d.txt"), await prepis("e.txt")]);
    for (const f of ["e.txt", "d.txt"]) {
      assert.match((await pogovor("razveljavi zadnje")).besedilo, /^Razveljavljeno\./, f);
      assert.equal(await beri(p(f)), STARO);
    }
    // star dogodek brez casa: vedno vprasa
    assert.match((await R.razveljaviZadnjiZapis(root, undefined, { naloge: o, vSmetnjak }, undefined, undefined, new Date().toISOString())).sporocilo, /Odgovorite|že v stanju/);
  });

  it("sporocilo takoj za ponudbo, ki ni odgovor nanjo, je drugo dejanje: Lina naslednjic vprasa; »da« na ponudbo ni drugo dejanje", async () => {
    await naloga([await prepis("a.txt"), ukaz("rm", "x")]);
    assert.match((await pogovor("razveljavi zadnje")).besedilo, VPRASANJE);
    await naloga([await prepis("c.txt")]);
    assert.match((await pogovor("dodaj AAPL 10 v moje naložbe")).besedilo, /AAPL/);
    const r = await pogovor("razveljavi zadnje");
    assert.ok(VPRASANJE.test(r.besedilo) && r.besedilo.includes(p("c.txt")), r.besedilo);
    assert.equal(await beri(p("c.txt")), NOVO);
    // nove datoteke ni vec: Lina ponudi zapis pred njo, po »da« gre naslednji stavek brez vprasanja naprej
    await naloga([await prepis("d.txt"), await prepis("e.txt"), ["zapisi_datoteko", { pot: p("nova.txt"), vsebina: NOVO }]]);
    await rm(p("nova.txt"));
    assert.match((await pogovor("razveljavi zadnje")).besedilo, VPRASANJE);
    for (const [b, f] of [["da", "e.txt"], ["razveljavi zadnje", "d.txt"]] as const) {
      assert.match((await pogovor(b)).besedilo, /^Razveljavljeno\./, b);
      assert.equal(await beri(p(f)), STARO);
    }
  });

  it("»Nov pogovor« ali odprt star pogovor med dejanjem in stavkom: Lina zapis samo ponudi; zapis po »Nov pogovor« razveljavi takoj", async () => {
    const naredi = async () => assert.match((await pogovor("dodaj AAPL 10 v moje naložbe")).besedilo, /AAPL/);
    await naredi();
    const { id: star } = await novPogovor(token, root);
    for (const [ime, odide] of [["a.txt", () => novPogovor(token, root)], ["b.txt", () => nadaljujArhiviranPogovor(token, star, root)]] as const) {
      await naloga([await prepis(ime)]);
      await naredi();
      await odide();
      const r = await pogovor("razveljavi zadnje");
      assert.ok(VPRASANJE.test(r.besedilo) && r.besedilo.includes(p(ime)), r.besedilo);
      assert.equal(await beri(p(ime)), NOVO);
    }
    await novPogovor(token, root);
    await naloga([await prepis("c.txt")]);
    assert.match((await pogovor("razveljavi zadnje")).besedilo, /^Razveljavljeno\./);
    assert.equal(await beri(p("c.txt")), STARO);
  });

  it("»Ponovno generiraj« pod razveljavitvijo (stavek in »da«) je zavrnjeno: starejsi zapis ostane", async () => {
    await naloga([await prepis("a.txt"), await prepis("b.txt"), await prepis("c.txt")]);
    await new Promise((r) => setTimeout(r, 1100)); // sicer ponovitev zavrne ze »naloga-nastala« (naloga se je zacela tik pred stavkom)
    for (const [vprasa, f, starejsa] of [[false, "c.txt", "b.txt"], [true, "b.txt", "a.txt"]] as const) {
      if (vprasa) await pogovor("dodaj AAPL 10 v moje naložbe");
      const r = await pogovor("razveljavi zadnje");
      if (vprasa) assert.match(r.besedilo, VPRASANJE);
      const izid = vprasa ? await pogovor("da") : r;
      assert.match(izid.besedilo, /^Razveljavljeno\./);
      const ponovitev = await pripraviPonovitev(token, root);
      if (ponovitev.ok) await pogovor(ponovitev.besedilo); // tako naredi odjemalec (pogovor.tsx, ponovi)
      assert.deepEqual([await beri(p(f)), await beri(p(starejsa))], [STARO, NOVO]);
      assert.deepEqual([!ponovitev.ok && ponovitev.razlog, ponovitev.zgodovina.at(-1)!.besedilo], ["razveljavitev", izid.besedilo]);
    }
  });

  it("stavek imenuje premik ali zapis: dejanja druge vrste Lina ne razveljavi brez vprasanja; ponudi zadnje imenovane vrste, ce je kaksno", async () => {
    const { o } = await naloga([await premik("b.txt", "c.txt"), await prepis("a.txt")]);
    const reci = async (b: string, potrjena?: string) => (await R.razveljaviZadnjiZapis(root, undefined, { naloge: o, vSmetnjak }, undefined, potrjena, undefined, imenovanaVrsta(b))).sporocilo;
    const r = await reci("Razveljavi zadnji premik datotek.");
    assert.match(r, VPRASANJE);
    assert.ok(r.includes(`nazadnje premaknila: ${p("b.txt")} → ${p("c.txt")}`), r);
    assert.deepEqual([await beri(p("a.txt")), existsSync(p("c.txt"))], [NOVO, true]);
    assert.match(await reci("da", r), /^Razveljavljeno\. Datoteke so spet na prejšnjih mestih/);
    assert.equal(await beri(p("a.txt")), NOVO);
    assert.match(await reci("razveljavi zadnji zapis"), /^Razveljavljeno\./, "ista vrsta: brez vprasanja");
    assert.equal(await beri(p("a.txt")), STARO);
    // zapisa ni: Lina ponudi premik, ne razveljavi ga
    await naloga([await premik("d.txt", "e.txt")]);
    const z = await reci("undo last file write");
    assert.ok(VPRASANJE.test(z) && z.includes("nazadnje premaknila"), z);
    assert.equal(existsSync(p("e.txt")), true);
    assert.match(await reci("undo the last move"), /^Razveljavljeno\./);
    assert.equal(existsSync(p("e.txt")), false);
    // zadnji je ukaz: ponudba je imenovane vrste
    await naloga([await premik("f.txt", "g.txt"), await prepis("h.txt"), ukaz("rm", "x")]);
    assert.match(await reci("razveljavi zadnji premik"), /ne znam razveljaviti[\s\S]*Pred tem sem premaknila: [^\n]*g\.txt/);
    // pogovor imenovano vrsto res poda (premakni_datoteke v registru te veje se ni, zato samo z zapisom)
    await naloga([await prepis("i.txt")]);
    assert.match((await pogovor("razveljavi zadnji premik")).besedilo, VPRASANJE);
    assert.equal(await beri(p("i.txt")), NOVO);
    assert.match((await pogovor("razveljavi zadnji zapis")).besedilo, /^Razveljavljeno\./);
    assert.equal(await beri(p("i.txt")), STARO);
  });

  it("naloga brez zapisa: sporocilo pove, za katero nalogo gre", async () => {
    const { o } = await naloga([], { cilj: "Povej mi vreme." });
    const r = await stavek(o);
    assert.match(r.sporocilo, /nisem zapisala nobene datoteke/);
    assert.ok(r.sporocilo.includes("»Povej mi vreme.«"), r.sporocilo);
  });
});

describe("zaporedna klika: gumb kaze dejanje, ki je res na vrsti", () => {
  it("zapis + premik: prvi klik vrne premik, drugi zapis; napis, cilj in datoteke po vsakem", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await premik("b.txt", "c.txt")]);
    const g1 = (await gumb(o, id))!;
    assert.deepEqual([g1.orodje, g1.cilj], ["premakni_datoteke", `${p("b.txt")} → ${p("c.txt")}`]);
    const klik = (klic?: string) => R.razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak }, klic);
    const r1 = await klik(g1.klic);
    assert.equal(r1.ok, true, r1.sporocilo);
    assert.deepEqual([existsSync(p("b.txt")), existsSync(p("c.txt")), await beri(p("a.txt"))], [true, false, NOVO]);
    // premik je v celoti vrnjen: gumb kaze zapis, ne vec premika
    const g2 = (await gumb(o, id))!;
    assert.deepEqual([g2?.orodje, g2?.cilj], ["zapisi_datoteko", p("a.txt")]);
    assert.notEqual(g2.klic, g1.klic);
    // stari gumb (odprta kartica) ne razveljavi zapisa, ki ga ne kaze
    const star = await klik(g1.klic);
    assert.deepEqual([star.ok, await beri(p("a.txt"))], [false, NOVO]);
    assert.match(star.sporocilo, /že vrnjen/);
    const r2 = await klik(g2.klic);
    assert.equal(r2.ok, true, r2.sporocilo);
    assert.deepEqual([await beri(p("a.txt")), existsSync(p("b.txt")), existsSync(p("c.txt"))], [STARO, true, false]);
    assert.equal(await gumb(o, id), null, "vse je vrnjeno, gumba ni");
  });

  it("premik + zapis: razveljavljen zapis ne zapre premika pred njim (gumb in stavek)", async () => {
    const { o, id } = await naloga([await premik("b.txt", "c.txt"), ["zapisi_datoteko", { pot: p("nova.txt"), vsebina: NOVO }]]);
    const g1 = (await gumb(o, id))!;
    assert.equal(g1.cilj, p("nova.txt"));
    assert.equal((await R.razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak }, g1.klic)).ok, true);
    assert.equal(existsSync(p("nova.txt")), false);
    const g2 = (await gumb(o, id))!;
    assert.equal(g2?.orodje, "premakni_datoteke");
    const star = await R.razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak }, g1.klic);
    assert.deepEqual([star.ok, existsSync(p("c.txt"))], [false, true]);
    assert.match(star.sporocilo, /že razveljavljen/);
    const r = await stavek(o);
    assert.equal(r.ok, true, r.sporocilo);
    assert.deepEqual([existsSync(p("b.txt")), existsSync(p("c.txt"))], [true, false]);
    assert.equal(await gumb(o, id), null);
    // spomin razveljavljenih je zaseben in brez vsebine
    const pot = path.join(root, "razveljavljeno.json");
    assert.equal(statSync(pot).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await beri(pot)), { v: 1, zapisi: [{ naloga: id, klic: g1.klic, pot: p("nova.txt") }] });
  });

  it("dva klika brez osvezitve kartice: drugi poslje isti id klica in ne razveljavi zapisa, ki ga ne kaze; kartica in functions.ts ga res posljeta", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await prepis("b.txt")]);
    const { klic } = (await gumb(o, id))!;
    const klik = () => R.razveljaviKotLastnik(token, true, id, root, { naloge: o }, klic);
    assert.equal((await klik()).ok, true);
    const drugi = await klik();
    assert.deepEqual([drugi.ok, await beri(p("b.txt")), await beri(p("a.txt"))], [false, STARO, NOVO]);
    assert.match(drugi.sporocilo, /že razveljavljen/);
    const src = path.join(import.meta.dirname, "../..");
    const kartica = await beri(path.join(src, "components/lina2/orkestrator-kartica.tsx"));
    assert.match(kartica, /<RazveljaviZapis id=\{n\.id\} klic=\{n\.dejanja\.find\(\(d\) => d\.razveljavljivo\)\?\.klic\}/);
    assert.match(kartica, /razveljaviZapisFn\(\{ data: \{ id, klic \} \}\)/);
    assert.match(await beri(path.join(src, "lib/lina/functions.ts")), /razveljaviKotLastnik\(await sessionToken\(\), await zahtevaIzLupine\(\), data\.id, undefined, undefined, data\.klic\)/);
  });

  it("premik, ki ga ni mogoce vrniti, se po razlagi preskoci: stavek ponudi zapis pred njim, gumb ga pokaze", async () => {
    // zadnja dva: iste velikosti, zato to ve sele prava povrnitev, ne ocena
    const primeri = { spremenjena: "lastnik je spremenil vsebino", izbrisana: null, zasedeno: "lastnikova nova datoteka", enakoVelika: "xxxxxx", zamenjana: "yyyyyy" };
    for (const [i, [kaj, vsebina]] of Object.entries(primeri).entries()) for (const nacin of ["stavek", "gumb"]) {
      const ime = (x: string) => `${x}${i}${nacin[0]}.txt`;
      const [a, b, c] = [p(ime("a")), p(ime("b")), p(ime("c"))];
      const { o, id } = await naloga([await prepis(ime("a")), await premik(ime("b"), ime("c"))]);
      await rm(kaj === "zasedeno" || kaj === "enakoVelika" ? b : c, { force: true });
      if (vsebina) await writeFile(kaj === "zasedeno" || kaj === "enakoVelika" ? b : c, vsebina.padEnd(kaj === "enakoVelika" || kaj === "zamenjana" ? ime("b").length : 0, "z"));
      const g = (await gumb(o, id))!;
      assert.equal(g.orodje, "premakni_datoteke");
      if (nacin === "stavek") {
        const r = await stavek(o);
        assert.deepEqual([r.ok, r.sporocilo.includes("0 od 1"), r.sporocilo.includes(a)], [false, true, true], `${kaj}: ${r.sporocilo}`);
        assert.match(r.sporocilo, VPRASANJE);
        assert.deepEqual([await beri(a), (await gumb(o, id))?.cilj], [NOVO, a]);
        assert.equal((await stavek(o, r.sporocilo)).ok, true, kaj);
      } else {
        const klik = (klic: string) => R.razveljaviZadnjiZapis(root, id, { naloge: o }, klic);
        assert.match((await klik(g.klic!)).sporocilo, /0 od 1[\s\S]*\nGumb na nalogi odslej kaže dejanje pred tem\.$/, kaj);
        // zastarela kartica: preskocen premik ni »ze razveljavljen« in zapisa pred njim ne razveljavi
        assert.match((await klik(g.klic!)).sporocilo, /ni več zadnje vrnljivo dejanje/);
        const g2 = (await gumb(o, id))!;
        assert.deepEqual([g2.cilj, await beri(a)], [a, NOVO]);
        assert.equal((await klik(g2.klic!)).ok, true);
      }
      assert.equal(await beri(a), STARO);
      assert.equal(existsSync(c), kaj !== "izbrisana", "lastnikova datoteka ostane");
      assert.equal(await gumb(o, id), null, "nevrnljiv premik ne pride znova na vrsto");
    }
  });

  it("preskocen premik je spet na vrsti, ko je spet vrnljiv: sproscena pot in druga naloga, ki datoteko vrne", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await premik("b.txt", "c.txt")]);
    const klik = async (n = id) => R.razveljaviZadnjiZapis(root, n, { naloge: o, vSmetnjak }, (await gumb(o, n))!.klic);
    await writeFile(p("b.txt"), "lastnikova");
    assert.match((await klik()).sporocilo, /druga datoteka/);
    assert.equal((await gumb(o, id))?.cilj, p("a.txt"));
    await writeFile(p("b.txt"), "lastnikova, urejena"); // ovira ostaja, zato premik ostane preskocen
    assert.equal((await gumb(o, id))?.cilj, p("a.txt"));
    await rm(p("b.txt"));
    assert.equal((await gumb(o, id))?.orodje, "premakni_datoteke");
    assert.equal((await klik()).ok, true);
    assert.equal(await beri(p("b.txt")), "b.txt");
    // druga naloga: c -> d; prva svojega premika b -> c ne more vrniti, dokler druga svojega ne vrne
    await premik("e.txt", "x");
    const prva = await naloga([["premakni_datoteke", { premiki: [{ iz: p("e.txt"), v: p("f.txt") }] }], ["zapisi_datoteko", { pot: p("nova.txt"), vsebina: NOVO }]]);
    const druga = await naloga([["premakni_datoteke", { premiki: [{ iz: p("f.txt"), v: p("g.txt") }, { iz: p("nova.txt"), v: p("h.txt") }] }]]);
    assert.match((await klik(prva.id)).sporocilo, /ni več na disku[\s\S]*odslej kaže/);
    assert.match((await klik(prva.id)).sporocilo, /ni več tam/);
    assert.equal(await gumb(o, prva.id), null);
    assert.equal((await klik(druga.id)).ok, true);
    assert.equal((await gumb(o, prva.id))?.cilj, p("nova.txt"));
    assert.equal((await klik(prva.id)).ok, true);
    assert.equal((await klik(prva.id)).ok, true);
    assert.deepEqual([await beri(p("e.txt")), ...["f.txt", "g.txt", "nova.txt", "h.txt"].map((x) => existsSync(p(x)))], ["e.txt", false, false, false, false]);
  });

  it("datoteko zadnjega premika vzame razveljavitev druge naloge: starejsi premik iste naloge ostane dosegljiv", async () => {
    for (const x of ["x.txt", "y.txt"]) await writeFile(p(x), x);
    const seli = (...pari: string[]): Klic => ["premakni_datoteke", { premiki: pari.map((q) => ({ iz: p(q.split(">")[0]!), v: p(q.split(">")[1]!) })) }];
    const prva = await naloga([seli("x.txt>m.txt")]);
    const druga = await naloga([seli("m.txt>n.txt", "y.txt>z.txt"), seli("n.txt>m.txt")]);
    const klik = async (n: string) => R.razveljaviZadnjiZapis(root, n, { naloge: druga.o }, (await gumb(druga.o, n))!.klic);
    assert.equal((await klik(prva.id)).ok, true); // m.txt je spet x.txt, zadnji premik druge naloge nima vec cesa vrniti
    assert.match((await klik(druga.id)).sporocilo, /0 od 1[\s\S]*ni več tam[\s\S]*odslej kaže/);
    assert.match((await klik(druga.id)).sporocilo, /^Vrnila sem 1 od 2 datotek/);
    assert.deepEqual(["x.txt", "y.txt", "m.txt", "n.txt", "z.txt"].map((x) => existsSync(p(x))), [true, true, false, false, false]);
    assert.match((await klik(druga.id)).sporocilo, /0 od 1/);
    assert.equal(await gumb(druga.o, druga.id), null);
  });

  it("ocena ne zavrne premika, ki ga povrnitev zna vrniti: lastnikova kopija na prejsnjem mestu, sesutje sredi premika", async () => {
    const { o, id } = await naloga([await premik("b.txt", "c.txt"), await premik("d.txt", "e.txt")]);
    const klik = async () => R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic);
    const { sklopi } = JSON.parse(await beri(path.join(root, DATOTEKA_PREMIKOV))) as { sklopi: Array<{ pari: Array<{ umik: string }> }> };
    await rename(p("e.txt"), p(sklopi.at(-1)!.pari[0]!.umik));
    assert.equal((await klik()).ok, true);
    await writeFile(p("b.txt"), "b.txt");
    assert.equal((await klik()).ok, true);
    assert.deepEqual([await beri(p("b.txt")), await beri(p("d.txt")), existsSync(p("c.txt")), existsSync(p("e.txt"))], ["b.txt", "d.txt", false, false]);
  });

  it("premik, ki ga je druga naloga ze obrnila, ne zapre poti; ko se njen premik vrne, je spet na vrsti", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await premik("b.txt", "c.txt")]);
    const druga = await naloga([["premakni_datoteke", { premiki: [{ iz: p("c.txt"), v: p("b.txt") }] }]]);
    const klik = async (n: string) => R.razveljaviZadnjiZapis(root, n, { naloge: o }, (await gumb(o, n))!.klic);
    assert.match((await klik(id)).sporocilo, /^Ta premik je že vrnjen[\s\S]*odslej kaže/);
    assert.equal((await gumb(o, id))?.cilj, p("a.txt"));
    assert.equal((await klik(druga.id)).ok, true);
    assert.equal((await klik(id)).ok, true);
    assert.deepEqual([await beri(p("b.txt")), existsSync(p("c.txt")), await beri(p("a.txt"))], ["b.txt", false, NOVO]);
  });

  it("stevilo v sporocilu steje samo datoteke, ki jih je bilo se treba vrniti", async () => {
    for (const x of ["b.txt", "d.txt"]) await writeFile(p(x), x);
    const { o, id } = await naloga([["premakni_datoteke", { premiki: [{ iz: p("b.txt"), v: p("c.txt") }, { iz: p("d.txt"), v: p("e.txt") }] }]]);
    await naloga([["premakni_datoteke", { premiki: [{ iz: p("c.txt"), v: p("b.txt") }] }]]);
    const r = await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic);
    assert.match(r.sporocilo, /^Razveljavljeno\. Datoteke so spet na prejšnjih mestih \(1 od 1\)\./);
    assert.deepEqual([await beri(p("b.txt")), await beri(p("d.txt"))], ["b.txt", "d.txt"]);
  });

  it("zacasna ovira, ki je ocena ne vidi (pravice mape): stavek ponudi zapis pred premikom, premik ostane na vrsti", { skip: process.getuid?.() === 0 || process.platform === "win32" }, async () => {
    for (const pravice of [0o500, 0o000]) {
      const m = `m${pravice}`;
      await mkdir(p(m));
      const { o, id } = await naloga([await prepis(`a${pravice}.txt`), await premik(`b${pravice}.txt`, `${m}/c.txt`)]);
      await chmod(p(m), pravice);
      const r = await stavek(o);
      await chmod(p(m), 0o700);
      assert.match(r.sporocilo, /(?:sistem premika ni dovolil|mapa ni več dosegljiva)[\s\S]*Pred tem sem zapisala/);
      assert.doesNotMatch(r.sporocilo, /ni več tam/, "cesar Lina ne vidi, ne trdi");
      assert.equal((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic)).ok, true);
      assert.equal(await beri(p(`b${pravice}.txt`)), `b${pravice}.txt`);
    }
  });

  it("zacasna ovira (mapa ni dosegljiva): stavek ponudi zapis pred premikom, premik pa ostane na vrsti in se pozneje vrne", async () => {
    await mkdir(p("disk"));
    const { o, id } = await naloga([await prepis("a.txt"), await premik("b.txt", "disk/c.txt")]);
    await rename(p("disk"), p("odklopljen"));
    const r = await stavek(o);
    assert.ok(r.sporocilo.includes("mapa ni več dosegljiva") && r.sporocilo.includes(p("a.txt")), r.sporocilo);
    const { klic, orodje: ime } = (await gumb(o, id))!;
    assert.equal(ime, "premakni_datoteke");
    assert.doesNotMatch((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, klic)).sporocilo, /odslej kaže/);
    await rename(p("odklopljen"), p("disk"));
    assert.equal((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, klic)).ok, true);
    assert.equal(await beri(p("b.txt")), "b.txt");
  });

  /** Klik na gumb za zadnje dejanje naloge v obeh jezikih (sl, en). */
  const vObehJezikih = async ({ o, id }: { o: Orkestrator; id: string }) => {
    const klic = (await o.preberi(id))!.sporocila.flatMap((x) => (x.vloga === "asistent" ? x.klici ?? [] : [])).at(-1)!.id;
    const ven: string[] = [];
    for (const jezik of ["en", "sl"]) {
      await shraniIzbiroJezika(jezik, token, root);
      ven.unshift((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, klic)).sporocilo);
    }
    return ven as [string, string];
  };

  it("sklop, ki je izpadel iz dnevnika, ima svoj razlog; neberljiv dnevnik ostane drug razlog", async () => {
    const n = await naloga([await prepis("a.txt"), await premik("b.txt", "c.txt")]);
    await writeFile(path.join(root, DATOTEKA_PREMIKOV), JSON.stringify({ v: 1, sklopi: [] }));
    assert.deepEqual(await vObehJezikih(n), [
      "Tega premika ni več v dnevniku premikov (dnevnik hrani največ 1000 parov in starejše premike sproti zavrže), zato ga ne morem vrniti. Ničesar nisem spremenila.",
      "This move is no longer in the move log (the log keeps at most 1000 pairs and drops older moves as it goes), so I cannot undo it. I did not change anything.",
    ]);
    await writeFile(path.join(root, DATOTEKA_PREMIKOV), "{");
    assert.match((await vObehJezikih(n))[0], /^Dnevnika premikov ne morem zanesljivo prebrati/);
    assert.deepEqual([await beri(p("a.txt")), existsSync(p("c.txt"))], [NOVO, true]);
  });

  it("izvirnik je ze na prejsnjem mestu: Lina ne trdi, da je na cilju njegova kopija", async () => {
    const n = await naloga([await premik("b.txt", "c.txt")]);
    await rename(p("c.txt"), p("b.txt"));
    await writeFile(p("c.txt"), "nekaj drugega");
    const [sl, en] = await vObehJezikih(n);
    assert.ok(sl.includes(`- ${p("c.txt")}: izvirnik je že na prejšnjem mestu, tu je morda ostala še kopija (${p("b.txt")})`), sl);
    assert.ok(en.includes(`- ${p("c.txt")}: the original is already in its previous place; a copy may still be here (${p("b.txt")})`), en);
  });

  it("mapa na prejsnjem mestu ni »druga datoteka«: v oceni pred vrnitvijo in v delni vrnitvi", async () => {
    for (const x of ["b.txt", "d.txt"]) await writeFile(p(x), x);
    const n = await naloga([["premakni_datoteke", { premiki: [{ iz: p("b.txt"), v: p("c.txt") }, { iz: p("d.txt"), v: p("e.txt") }] }]]);
    await mkdir(p("b.txt"));
    const [sl, en] = await vObehJezikih(n); // najprej en: d.txt se vrne; nato sl: ostane samo se ovira
    assert.match(en, /1 of 2[\s\S]*c\.txt: a folder is now in the previous place \(.*b\.txt\)$/);
    assert.match(sl, /0 od 1[\s\S]*c\.txt: na prejšnjem mestu je zdaj mapa$/);
  });

  it("izvirnik pod skritim imenom: Lina ga vrne na prejšnje mesto in lastnikove datoteke pod novim imenom ne prepiše", async () => {
    const n = await naloga([await premik("b.txt", "c.txt")]);
    const { sklopi } = JSON.parse(await beri(path.join(root, DATOTEKA_PREMIKOV))) as { sklopi: Array<{ pari: Array<{ umik: string }> }> };
    const skrito = p(sklopi.at(-1)!.pari[0]!.umik);
    await rename(p("c.txt"), skrito);
    await writeFile(p("c.txt"), "lastnikova");
    const [sl, en] = await vObehJezikih(n);
    assert.ok(sl.includes(`- ${p("c.txt")}: izvirnik je že na prejšnjem mestu`) && sl.includes(p("b.txt")), sl);
    assert.ok(en.includes(`- ${p("c.txt")}: the original is already in its previous place`) && en.includes(p("b.txt")), en);
    assert.deepEqual([existsSync(skrito), await beri(p("b.txt")), await beri(p("c.txt"))], [false, "b.txt", "lastnikova"]);
    // datoteka, ki jo je lastnik po premiku res spremenil, ostane »spremenjena«
    await writeFile(p("d.txt"), "d.txt");
    const druga = await naloga([await premik("d.txt", "e.txt")]);
    await writeFile(p("e.txt"), "lastnik je spremenil");
    assert.match((await vObehJezikih(druga))[0], /e\.txt: datoteka se je po premiku spremenila/);
  });

  it("po »da« se izkaze, da premika ni mogoce vrniti: Lina ponudi zapis pred njim, istega premika pa ne ponudi vec", async () => {
    // ovira, ki jo vidi ze ocena: premika sploh ne ponudi
    const vidna = await naloga([await prepis("v.txt"), await premik("w.txt", "y.txt"), ukaz("rm", "x")]);
    await writeFile(p("y.txt"), "lastnik je spremenil");
    assert.match((await stavek(vidna.o)).sporocilo, /ne znam razveljaviti[^\n]*\nPred tem sem zapisala: [^\n]*v\.txt/);
    const { o, id } = await naloga([await prepis("a.txt"), await premik("b.txt", "c.txt"), ukaz("rm", "x")]);
    await writeFile(p("b.txt"), "zzzzz"); // enako velika: ocena ovire ne vidi
    const r1 = await stavek(o);
    assert.match(r1.sporocilo, /ne znam razveljaviti[\s\S]*Pred tem sem premaknila/);
    const r2 = await stavek(o, r1.sporocilo);
    assert.match(r2.sporocilo, /0 od 1[\s\S]*druga datoteka[\s\S]*Pred tem sem zapisala/);
    assert.equal(await beri(p("a.txt")), NOVO);
    const r3 = await stavek(o);
    assert.match(r3.sporocilo, /ne znam razveljaviti[\s\S]*Pred tem sem zapisala/);
    assert.doesNotMatch(r3.sporocilo, /premaknila/);
    assert.equal((await stavek(o, r2.sporocilo)).ok, true, "velja tudi vprasanje iz prejsnjega odgovora");
    assert.equal(await beri(p("a.txt")), STARO);
    assert.equal(await gumb(o, id), null);
  });

  it("gumb ne obljubi dejanja, ki ga ne kaze: pred nevrnljivim premikom je ukaz", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), ukaz("rm", "x"), await premik("b.txt", "c.txt")]);
    await rm(p("c.txt"));
    const r = await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic);
    assert.match(r.sporocilo, /ni več tam$/);
    assert.equal(await gumb(o, id), null);
    assert.equal(await beri(p("a.txt")), NOVO);
  });

  it("nova datoteka, ki jo je lastnik izbrisal, ne zapre poti do starejsega zapisa (stavek in gumb)", async () => {
    for (const nacin of ["stavek", "gumb"]) {
      const { o, id } = await naloga([await prepis(`${nacin}-a.txt`), ["zapisi_datoteko", { pot: p(`${nacin}-nova.txt`), vsebina: NOVO }]]);
      await rm(p(`${nacin}-nova.txt`));
      if (nacin === "stavek") {
        const r = await stavek(o);
        assert.ok(r.sporocilo.includes("ni več na disku") && r.sporocilo.includes(p("stavek-a.txt")), r.sporocilo);
        assert.equal((await stavek(o, r.sporocilo)).ok, true);
      } else {
        assert.match((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic)).sporocilo, /ni več na disku[\s\S]*odslej kaže/);
        assert.equal((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic)).ok, true);
      }
      assert.equal(await beri(p(`${nacin}-a.txt`)), STARO);
      // lastnik pozneje ustvari svojo datoteko z istim imenom: to ni nas zapis
      await writeFile(p(`${nacin}-nova.txt`), "lastnikova");
      assert.equal(await gumb(o, id), null);
    }
  });

  it("izbrisana datoteka po prepisu, uredi_kodo (tudi zamenjan del) in kernel_zapisi: gumb gre na starejsi zapis, vrnjena je spet na vrsti", async () => {
    const primeri: Array<[ime: string, argumenti: Record<string, unknown>, prej: string | null]> = [
      ["zapisi_datoteko", { vsebina: NOVO, prepisi: true }, STARO], ["uredi_kodo", { vrsta: "zapisi", novaVsebina: NOVO }, null], ["uredi_kodo", { vrsta: "zapisi", novaVsebina: NOVO }, STARO],
      ["kernel_zapisi", { vsebina: NOVO }, null], ["uredi_kodo", { vrsta: "zamenjaj", staraVsebina: "dva", novaVsebina: "DVA, in še ena beseda" }, STARO],
    ];
    for (const [i, [ime, argumenti, prej]] of primeri.entries()) {
      const [a, b] = [`a${i}.txt`, `b${i}.txt`];
      if (prej !== null) await writeFile(p(b), prej);
      const { o, id } = await naloga([await prepis(a), [ime, { pot: p(b), ...argumenti }]], { lazna: [["kernel_zapisi", "pisanje"]] });
      const linina = existsSync(p(b)) ? await beri(p(b)) : NOVO; // kernel_zapisi je tu lazno orodje
      await rm(p(b), { force: true });
      const klik = async () => R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic);
      assert.match((await klik()).sporocilo, /ni več na disku[\s\S]*odslej kaže/, `${ime} ${i}`);
      assert.equal((await gumb(o, id))?.cilj, p(a), `${ime} ${i}`);
      await writeFile(p(b), "lastnikova nova datoteka z istim imenom");
      assert.equal((await gumb(o, id))?.cilj, p(a), `${ime} ${i}: ni nas zapis`);
      await writeFile(p(b), linina); // lastnik jo vzame iz smetnjaka
      assert.equal((await gumb(o, id))?.cilj, p(b), `${ime} ${i}: spet na disku`);
      if (prej === null) continue;
      assert.equal((await klik()).ok, true, `${ime} ${i}`);
      assert.equal(await beri(p(b)), prej, `${ime} ${i}`);
    }
  });

  it("razveljavitve ni mogoce zapomniti (razveljavljeno.json ni zapisljiv): gumb kaze isto dejanje in Lina ne trdi drugega", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await prepis("b.txt")]);
    await mkdir(path.join(root, "razveljavljeno.json"));
    const klik = async () => R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic);
    assert.equal((await klik()).ok, true);
    const r = await klik();
    assert.match(r.sporocilo, /že v stanju pred/);
    assert.deepEqual([(await gumb(o, id))?.cilj, /odslej kaže/.test(r.sporocilo)], [p("b.txt"), false]);
  });

  it("razveljavitev, ki jo je prekinilo sesutje (datoteka je pod umaknjenim imenom): Lina pove, kje je, in starejsi zapis ostane dosegljiv", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), ["zapisi_datoteko", { pot: p("nova.txt"), vsebina: NOVO }]]);
    let umik = "";
    // sesutje: smetnjak nikoli ne odgovori
    void R.razveljaviZadnjiZapis(root, id, { naloge: o, vSmetnjak: (x) => ((umik = x), new Promise<void>(() => undefined)) }, (await gumb(o, id))!.klic);
    for (let n = 0; n < 500 && !umik; n++) await new Promise((r) => setTimeout(r, 10));
    const r = await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic);
    assert.ok(r.sporocilo.includes(umik) && /odslej kaže/.test(r.sporocilo), r.sporocilo);
    assert.equal((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic)).ok, true);
    assert.deepEqual([await beri(p("a.txt")), await beri(umik)], [STARO, NOVO]);
  });

  it("razveljavljen zapis, ki ga lastnik v Nastavitvah spet vrne, je znova na vrsti", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await prepis("b.txt")]);
    const { klic } = (await gumb(o, id))!;
    assert.equal((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, klic)).ok, true);
    assert.equal((await gumb(o, id))?.cilj, p("a.txt"));
    // Nastavitve -> Prejsnje razlicice: Linina vsebina gre nazaj na disk (isti koraki kot povrniKopijoPrepisaFn)
    const linina = (await seznamKopij(root)).find((x) => x.pot === p("b.txt") && createHash("sha256").update(NOVO).digest("hex").startsWith(x.odtis))!;
    const izid = await povrniKopijo(root, linina.id);
    assert.ok(izid.ok);
    assert.equal(await beri(p("b.txt")), NOVO);
    await R.pozabiRazveljavljeno(root, izid.pot);
    assert.equal((await gumb(o, id))?.klic, klic);
    assert.equal((await stavek(o)).ok, true);
    assert.deepEqual([await beri(p("b.txt")), await beri(p("a.txt"))], [STARO, NOVO]);
    assert.match(await beri(path.join(import.meta.dirname, "functions.ts")), /const izid = await povrniKopijo\(root, data\?\.id\);\s+if \(izid\.ok\) await [^\n]+pozabiRazveljavljeno\(root, izid\.pot\);/);
  });

  it("kartica (stanjeOrkestratorja): po vsaki razveljavitvi kaze naslednji zapis, na koncu gumba ni", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await prepis("b.txt")]);
    const kartica = async () => (await stanjeOrkestratorja(token, root)).naloge.find((n) => n.id === id)!.dejanja!.filter((d) => d.razveljavljivo).map((d) => path.basename(d.cilj!));
    for (const f of [p("b.txt"), p("a.txt")]) {
      assert.deepEqual(await kartica(), [path.basename(f)]);
      assert.equal((await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic)).ok, true);
      assert.equal(await beri(f), STARO);
    }
    assert.deepEqual(await kartica(), []);
    assert.match((await stavek(o)).sporocilo, /že v stanju pred/);
    const sUkazom = await naloga([await prepis("c.txt"), ukaz("rm", "x")]);
    assert.equal((await stanjeOrkestratorja(token, root)).naloge.find((n) => n.id === sUkazom.id)!.dejanja!.some((d) => d.razveljavljivo), false);
  });

  it("zapis, ki ga je lastnik ze vrnil sam: klik to pove, naslednji kaze zapis pred njim", async () => {
    const { o, id } = await naloga([await prepis("a.txt"), await prepis("b.txt")]);
    await writeFile(p("b.txt"), STARO);
    const r = await R.razveljaviZadnjiZapis(root, id, { naloge: o }, (await gumb(o, id))!.klic);
    assert.match(r.sporocilo, /že v stanju pred/);
    assert.equal((await gumb(o, id))?.cilj, p("a.txt"));
  });

  it("premik brez zapisa v dnevniku zapre vse pred njim; premik brez izida (sesutje) dobi mesto po casu", () => {
    const klic = (id: string, ime: string) => ({ vloga: "asistent" as const, besedilo: "", klici: [{ id, ime, argumenti: ime === "kernel_ukaz" ? { ukaz: ["rm", "x"] } : {} }] });
    const izid = (id: string, ime: string) => ({ vloga: "orodje" as const, id, ime, rezultat: "Izhodna koda: 0" });
    const cas = (n: number) => new Date(Date.UTC(2026, 11, 22, 1, n)).toISOString();
    const dogodki = (id: string, n: number) => [{ st: n, cas: cas(n), vrsta: "korak-zacet", klicId: id }, { st: n + 1, cas: cas(n + 1), vrsta: "izid-orodja", klicId: id }];
    const sklop = (klic: string, n: number) => ({ v: 1 as const, id: `n_${klic}`, naloga: "n", klic, cas: cas(n), mape: [], pari: [{ iz: "/a", v: "/b", stanje: "zacet" as const, umik: ".lina-premik-0-0", velikost: "1", mtimeNs: "1" }] });
    const izberi = (sporocila: Parameters<typeof izberiRazveljavitev>[0]["sporocila"], d: ReturnType<typeof dogodki>, sklopi: ReturnType<typeof sklop>[] | null) => {
      const i = izberiRazveljavitev({ sporocila, dogodki: d }, () => "pisanje", { sklopi, razveljavljeni: new Set() });
      return i.nejasno ? "nejasno" : [i.zadnje?.id, ...i.vrnljiva.map((k) => k.id)];
    };
    const zapisInPremik = [klic("z", "zapisi_datoteko"), izid("z", "zapisi_datoteko"), klic("p", "premakni_datoteke"), izid("p", "premakni_datoteke")];
    assert.equal(izberi(zapisInPremik, [], []), "nejasno");
    assert.equal(izberi([...zapisInPremik.slice(0, 3), { ...izid("p", "premakni_datoteke"), napaka: true }], [], null), "nejasno", "neberljiv dnevnik: padel premik je lahko kaj premaknil");
    assert.deepEqual(izberi([...zapisInPremik, klic("u", "kernel_ukaz"), izid("u", "kernel_ukaz")], [], []), ["u"], "zapisa pred neznanim premikom ne ponudi");
    assert.deepEqual(izberi(zapisInPremik, [], [sklop("p", 5)]), ["p", "p", "z"]);
    // p nima izida (Lina se je sesula sredi premika): pred zapisom z, ce je starejsi, sicer za njim; brez casa zapisa se ne ve
    const brezIzida = [klic("p", "premakni_datoteke"), klic("z", "zapisi_datoteko"), izid("z", "zapisi_datoteko")];
    assert.deepEqual(izberi(brezIzida, dogodki("z", 10), [sklop("p", 5)]), ["z", "z", "p"]);
    assert.deepEqual(izberi(brezIzida, dogodki("z", 10), [sklop("p", 20)]), ["p", "p", "z"]);
    assert.equal(izberi(brezIzida, [], [sklop("p", 5)]), "nejasno");
    // ponovni zagon Line sredi dejanja: »ni znano« ni »brez ucinka« (besedilo iz orkestrator.server.ts)
    const neznano = "Lina se je ponovno zagnala med izvajanjem; ali se je dejanje izvedlo, ni znano. Preveri, preden ponovis.";
    const zapisa = [klic("z", "zapisi_datoteko"), izid("z", "zapisi_datoteko"), klic("d", "zapisi_datoteko"), { ...izid("d", "zapisi_datoteko"), napaka: true, rezultat: neznano }];
    assert.deepEqual(izberi(zapisa, [], []), ["d", "d", "z"]);
    assert.deepEqual(izberi([...zapisa.slice(0, 2), klic("u", "kernel_ukaz"), { ...izid("u", "kernel_ukaz"), napaka: true, rezultat: neznano }], [], []), ["u", "z"]);
    // klic, ki dokazano ni bil poslan (poslan-klic.ts), ni dejanje: zapis pred njim ostane vrnljiv
    for (const [besedilo, zadnje] of [["Orodje je bilo prekinjeno. Klic ni bil poslan.", ["z", "z"]], ["Orodje ni koncalo v roku. Klic ni bil poslan.", ["z", "z"]], ["Orodje je bilo prekinjeno (izid neznan). Ali se je dejanje izvedlo, NI ZNANO", ["m", "z"]]] as const) {
      assert.deepEqual(izberi([...zapisa.slice(0, 2), klic("m", "mcp_poklici"), { ...izid("m", "mcp_poklici"), napaka: true, rezultat: besedilo }], [], []), zadnje, besedilo);
    }
    // enako za premik brez podatkov dnevnika premikov
    for (const [besedilo, id] of [["Orodje je bilo prekinjeno. Klic ni bil poslan.", "z"], ["Orodje je bilo prekinjeno (izid neznan).", "m"]] as const) {
      assert.equal(zadnjiZapis({ sporocila: [...zapisa.slice(0, 2), klic("m", "premakni_datoteke"), { ...izid("m", "premakni_datoteke"), napaka: true, rezultat: besedilo }] as never })?.id, id, besedilo);
    }
    assert.ok(readFileSync(path.join(import.meta.dirname, "orkestrator.server.ts"), "utf8").includes(neznano), "besedilo izida se je spremenilo");
  });

  const jeDejanje = (ime: string, argumenti: Record<string, unknown>) => {
    const i = izberiRazveljavitev({ sporocila: [{ vloga: "asistent", besedilo: "", klici: [{ id: "u", ime, argumenti }] }, { vloga: "orodje", id: "u", ime, rezultat: "Izhodna koda: 0" }], dogodki: [] }, () => "pisanje", { sklopi: [], razveljavljeni: new Set() });
    return !i.nejasno && !!i.zadnje;
  };

  it("bralni ukaz s moznostjo, ki zazene drug program ali pise, je dejanje", () => {
    const steje = (u: string) => jeDejanje("kernel_ukaz", { ukaz: u.split(" ") });
    for (const u of ["rg --pre ./x.sh a", "rg --pre=./x.sh a", "rg --hostname-bin ./x.sh a", "git diff --ext-diff", "git log -p --ext-diff", "git show --textconv", "git diff --output=x", "file -C -m magic", "git commit -m x"]) assert.equal(steje(u), true, u);
    for (const u of ["rg -n a src", "rg --pretty a", "grep -C 3 a b.txt", "git diff --stat", "git log -p", "file a.png", "ls -la"]) assert.equal(steje(u), false, u);
  });

  it("bralni adb ni dejanje: isto pravilo kot adb_dovoljen v Kernelu", { skip: samoLinux("Lina-Kernel (python3)") }, () => {
    const ukazi = [
      ...["", "devices", "devices -l", "devices -l x", "get-state", "get-serialno", "version", "version x y", "install a.apk", "reboot", "shell", "shell ls", "shell getprop", "shell getprop ro.x", "shell getprop ro.x y", "shell setprop a b",
        "shell pm", "shell pm list", "shell pm list packages -3", "shell pm path a.b", "shell pm clear a.b", "shell pm disable-user a.b", "shell pidof", "shell pidof a.b", "shell dumpsys", "shell dumpsys battery", "shell dumpsys battery set level 5",
        "shell dumpsys package", "shell dumpsys package com.a_1.b", "shell dumpsys package com", "shell dumpsys package 1a.b", "shell dumpsys package com.a --write", "shell dumpsys deviceidle force-idle", "SHELL getprop", "shell getprop a.b.c -x"].map((x) => x.split(" ").filter(Boolean)),
      ...[..."ab;|&`$<>\n\r\t'\"(){}*\\"].flatMap((z) => [["shell", "getprop", `ro.x${z}`], ["shell", "pidof", "a", z], ["shell", "pm", "list", `p${z}x`], ["shell", "dumpsys", "package", `com.a${z}`]]),
    ];
    const kernel = path.join(import.meta.dirname, "../../../scripts/lina-kernel.py");
    const py = "import importlib.util, json, sys\ns = importlib.util.spec_from_file_location('k', sys.argv[1]); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)\nprint(json.dumps([m.adb_dovoljen(u) for u in json.loads(sys.argv[2])]))";
    const dovoljeni = JSON.parse(execFileSync("python3", ["-I", "-B", "-c", py, kernel, JSON.stringify(ukazi)], { encoding: "utf8" })) as boolean[];
    assert.ok(dovoljeni.filter(Boolean).length > 15 && dovoljeni.filter((x) => !x).length > 30);
    for (const [i, u] of ukazi.entries()) assert.equal(jeDejanje("kernel_adb", { ukaz: u, naprava: "SERIJSKA" }), !dovoljeni[i], JSON.stringify(u));
    for (const u of [undefined, "devices", ["devices", 5]]) assert.equal(jeDejanje("kernel_adb", { ukaz: u }), true);
  });

  it("neberljiv dnevnik premikov: gumba ni in nic se ne razveljavi; pokvarjen spomin razveljavljenih ne ustavi razveljavitve", async () => {
    const s = await naloga([await prepis("a.txt"), await premik("b.txt", "c.txt")]);
    const dnevnik = await beri(path.join(root, DATOTEKA_PREMIKOV));
    await writeFile(path.join(root, DATOTEKA_PREMIKOV), "{");
    assert.equal(await gumb(s.o, s.id), null);
    assert.equal((await stavek(s.o)).ok, false);
    assert.deepEqual([await beri(p("a.txt")), existsSync(p("c.txt"))], [NOVO, true]);
    await writeFile(path.join(root, DATOTEKA_PREMIKOV), dnevnik);
    await writeFile(path.join(root, "razveljavljeno.json"), "{ pokvarjeno");
    assert.equal((await stavek(s.o)).ok, true);
    assert.equal(existsSync(p("b.txt")), true);
    // pokvarjena shramba se ne prepise tiho: prvi zapis jo umakne ob stran
    assert.equal((await stavek(s.o)).ok, true);
    assert.equal(await beri(path.join(root, "razveljavljeno.json.pokvarjen")), "{ pokvarjeno");
    assert.equal(JSON.parse(await beri(path.join(root, "razveljavljeno.json"))).zapisi.length, 1);
    assert.equal(await gumb(s.o, s.id), null);
  });
});
