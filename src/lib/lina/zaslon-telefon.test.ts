/**
 * Lastnik 22. 12. 2026: »Kadar lina dela na svojem ločenem zaslonu če potrebuje mojo potrditev velja potrditev ali na telefonu ki jo pokaze
 * ali na mojem zaslonu. Z telefona ali mojega zaslona lahko kadarkoli dopolnim nalogo ali jo ustavim ali spremenim nalogo«.
 * Zanka je lazna po dogovorjenem vmesniku (naZanko, ukazZanke); shramba vprasanj, streznik za telefon, podpisi in izvajalec so pravi.
 */
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { Duplex } from "node:stream";
import { test } from "node:test";
import { connect as tlsConnect } from "node:tls";
import { AsistentStreznik, POT, POTI_ODDALJENO, potrdiloAsistenta } from "./asistent-streznik.server.ts";
import type { Dogodek } from "./asistent.server.ts";
import { ovijCilj } from "./cilj-naloge.server.ts";
import { IzvajalecOrkestrator } from "./izvajalec-orkestrator.server.ts";
import { IzvajalecLina, type MoznostiIzvajalcaLina } from "./izvajalec-zdruzeni.server.ts";
import { pripraviKanal } from "./kanal-claude.server.ts";
import { idIzKljuca, nizDogodkov, nizNadaljevanja, nizOdgovoraVprasanja, nizSlikeVprasanja, nizStanjaVprasanj, nizUstavitve, type VirNadaljevanja } from "./kanal-claude.ts";
import { odpriTekVLini, stanjeVprasanjZaRoot, telefonOdgovor, telefonVprasanja, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { brezZaslona, VprasanjeNapaka } from "./vprasanja-agentov.ts";
import { jeKanalZaslona, poveziZaslonSTelefonom, priklopiKanal, slikaVprasanja, ukazSKanala, ustaviKanal, type StanjeZaslona, type UkazZaslona, type VmesnikZanke } from "./zaslon-telefon.server.ts";

const ANA = "n-0123456789abcdef";
const MIRUJE: StanjeZaslona = { koda: "", faza: "miruje", korak: 0, najvec: 25, opis: "", zadnje: "", cilj: "" };
type Vprasanje = NonNullable<StanjeZaslona["vprasanje"]>;
const MOZNOSTI: Record<Vprasanje["vrsta"], Vprasanje["moznosti"]> = { potrditev: ["dovoli", "zavrni"], nacrt: ["dovoli", "samo_prvi", "zavrni"], cakam: ["naredil_sem"], polovica: ["nadaljuj"] };
const FAZA: Record<Vprasanje["vrsta"], string> = { potrditev: "caka_potrditev", nacrt: "caka_potrditev", cakam: "caka_tebe", polovica: "polovica" };
const TECE = ["dela", "caka_potrditev", "caka_tebe", "polovica"];

/** Zanka po dogovoru: prvi odgovor na zeton velja, drugi dobi »ze_odgovorjeno«; dopolnilo ali nov cilj cakajoce dejanje NE dovoli. */
class Zanka implements VmesnikZanke {
  s = MIRUJE;
  ukazi: UkazZaslona[] = [];
  odgovorjeni = new Set<string>();
  /** ukaz vrze (napaka zanke) */
  pokvarjena = false;
  /** L1b: slika (base64) in kdo jo je ze dobil; »dovoli« brez nje ne velja */
  slika = "iVBORw0KGgo=";
  videli = new Set<string>();
  predogledZanke: VmesnikZanke["predogledZanke"] = (_root, zeton, kdo) => {
    if (!this.s.predogled || this.s.vprasanje?.zeton !== zeton) return null;
    this.videli.add(`${zeton} ${kdo}`);
    return `data:image/png;base64,${this.slika}`;
  };
  readonly narocniki = new Set<(s: StanjeZaslona) => void>();
  private st = 0;
  private stKode = 11;
  naZanko: VmesnikZanke["naZanko"] = (_root, ob) => {
    const moja = (s: StanjeZaslona) => ob(s);
    this.narocniki.add(moja);
    ob(this.s);
    return () => void this.narocniki.delete(moja);
  };
  ukazZanke: VmesnikZanke["ukazZanke"] = async (_root, u) => {
    if (this.pokvarjena) throw new Error("zanka");
    this.ukazi.push(u);
    return { izid: this.izvedi(u), stanje: this.s };
  };
  private izvedi(u: UkazZaslona): "sprejeto" | "ze_odgovorjeno" | "ne_tece" | "neveljavno" {
    if (u.vrsta === "odgovor") {
      if (this.odgovorjeni.has(u.zeton ?? "")) return "ze_odgovorjeno";
      if (!TECE.includes(this.s.faza)) return "ne_tece";
      if (!u.odgovor || !this.s.vprasanje || this.s.vprasanje.zeton !== u.zeton || !this.s.vprasanje.moznosti.includes(u.odgovor)) return "neveljavno";
      if (u.odgovor === "dovoli" && this.s.predogled && !this.videli.has(`${u.zeton} ${u.kdo}`)) return "neveljavno";
      this.odgovorjeni.add(u.zeton!);
      this.javi({ faza: "dela", vprasanje: undefined });
      return "sprejeto";
    }
    if (u.vrsta !== "cilj" && !TECE.includes(this.s.faza)) return "ne_tece";
    if (u.vrsta === "ustavi") this.konec("ustavljeno");
    else if (u.vrsta === "dopolni") this.javi({ faza: "dela", vprasanje: undefined });
    else this.cilj(u.besedilo!);
    return "sprejeto";
  }
  javi(x: Partial<StanjeZaslona>): void {
    this.s = { ...this.s, ...x };
    for (const ob of [...this.narocniki]) ob(this.s);
  }
  cilj(cilj: string): string {
    const koda = `N-${String(++this.stKode).padStart(4, "0")}`;
    this.javi({ koda, cilj, faza: "dela", vprasanje: undefined, opis: "Berem okno.", zadnje: "", ...(TECE.includes(this.s.faza) ? {} : { korak: 0 }) });
    return koda;
  }
  vprasaj(vrsta: Vprasanje["vrsta"], besedilo: string, x: Partial<Vprasanje> & { predogled?: boolean } = {}): string {
    const zeton = `1.${++this.st}`;
    const { predogled, ...v } = x;
    this.javi({ faza: FAZA[vrsta], opis: `Čaka: ${besedilo}`, predogled: predogled === true, vprasanje: { zeton, vrsta, besedilo, moznosti: MOZNOSTI[vrsta], ...v } });
    return zeton;
  }
  konec(faza: "koncano" | "ustavljeno"): void {
    this.javi({ faza, vprasanje: undefined, opis: "" });
  }
}

const tik = () => new Promise<void>((r) => setImmediate(r));
async function caka(pogoj: () => boolean, kaj: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (pogoj()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`ni se zgodilo: ${kaj}`);
}

type Okolje = { root: string; z: Zanka; odklopi: () => void; odprta: () => ReturnType<typeof telefonVprasanja>["vprasanja"]; tek: () => ReturnType<typeof telefonVprasanja>["teki"][number] | undefined; odgovori: (o: "dovoli" | "zavrni", v?: { id: string; zgostitev: string }) => Promise<void> };
async function zOkoljem(delo: (o: Okolje) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-zt-"));
  const z = new Zanka();
  const odklopi = poveziZaslonSTelefonom(root, z);
  const odprta = () => telefonVprasanja(root).vprasanja.filter((v) => v.stanje === "caka");
  try {
    await delo({
      root, z, odklopi, odprta,
      tek: () => telefonVprasanja(root).teki.find((t) => t.stanje === "tece"),
      odgovori: async (o, v = odprta()[0]!) => {
        await telefonOdgovor(root, v.id, o, v.zgostitev, ANA);
        await tik();
      },
    });
  } finally {
    odklopi();
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}
const dnevnik = (root: string) => {
  const pot = path.join(root, "vprasanja-agentov-odlocitve.jsonl");
  return existsSync(pot) ? readFileSync(pot, "utf8") : "";
};
const KLIK = "Kliknem gumb »Pošlji« v oknu »Pošta - Osnutek«? Pozor: pošiljanje, brisanje, plačilo, prijava ali nastavitev.";

test("zanka tece: telefon vidi tek z nalogo in korakom; po koncu ga ni vec", () => zOkoljem(async ({ z, tek, root }) => {
  assert.equal(tek(), undefined, "zanka miruje");
  z.cilj("Uredi mapo Računi");
  assert.equal(tek()!.naloga, "zaslon-N-0012");
  assert.equal(tek()!.mapa, "");
  z.javi({ korak: 3, opis: "Korak 3: klik na [push button] »Naprej«" });
  assert.equal(tek()!.vrstice.at(-1), "Korak 3 od 25: klik na »Naprej«", "clovesko, brez vloge AT-SPI");
  const prej = tek()!.vrstice.length;
  z.javi({ opis: "Korak 3: klik na [push button] »Naprej«" });
  assert.equal(tek()!.vrstice.length, prej, "enako stanje ne ponovi vrstice");
  z.javi({ zadnje: "klik na [push button] »Naprej«", opis: "Berem okno." });
  assert.equal(tek()!.vrstice.at(-1), "Korak 3 od 25: klik na »Naprej«");
  z.konec("koncano");
  assert.equal(tek(), undefined);
  assert.equal(telefonVprasanja(root).teki[0]!.stanje, "koncano");
}));

test("potrditev: telefon vidi kaj, kje in zakaj v cloveskem jeziku; »Dovoli« gre zanki z zetonom in napravo, enkrat", () => zOkoljem(async ({ z, odprta, odgovori, tek }) => {
  z.cilj("Pošlji račun");
  z.javi({ korak: 4 });
  const zeton = z.vprasaj("potrditev", KLIK);
  const [v] = odprta();
  assert.equal(v!.orodje, "zaslon_potrditev");
  assert.equal(v!.naloga, "zaslon-N-0012");
  for (const x of ["Lina na svojem zaslonu prosi za dovoljenje", "Pošlji račun", "korak 4 od 25", KLIK]) assert.ok(v!.predogled.includes(x), `manjka: ${x}\n${v!.predogled}`);
  assert.doesNotMatch(v!.predogled, /^\s*\{|"besedilo"/, "ni surov JSON");
  assert.deepEqual(v!.razlogi, [], "ni »neznano orodje«");
  assert.equal(v!.nevarno, true, "posiljanje je oznaceno kot tvegano");
  assert.equal(v!.odrezano, false);
  assert.match(tek()!.vrstice.join("\n"), /Korak 4 od 25: Kliknem gumb »Pošlji«/);
  await odgovori("dovoli");
  assert.deepEqual(z.ukazi, [{ vrsta: "odgovor", odgovor: "dovoli", zeton, kdo: `naprava:${ANA}` }]);
  assert.equal(odprta().length, 0);
  await assert.rejects(odgovori("dovoli", v!), (e: unknown) => e instanceof VprasanjeNapaka && e.razlog === "ni-vprasanja", "odgovor velja enkrat");
  assert.equal(z.ukazi.length, 1);
}));

test("»Zavrni« na telefonu zavrne korak; vprasanje brez tveganja ni oznaceno kot tvegano", () => zOkoljem(async ({ z, odprta, odgovori }) => {
  z.cilj("Uredi mapo");
  const zeton = z.vprasaj("potrditev", "Kliknem zavihek »Pogled« v oknu »Mape«?");
  assert.equal(odprta()[0]!.nevarno, false);
  await odgovori("zavrni");
  assert.deepEqual(z.ukazi, [{ vrsta: "odgovor", odgovor: "zavrni", zeton, kdo: `naprava:${ANA}` }]);
}));

test("nacrt: vsi kliki so vidni v celoti", () => zOkoljem(async ({ z, odprta, odgovori }) => {
  z.cilj("Vnesi pet računov");
  const kliki = Array.from({ length: 12 }, (_, i) => `${i + 1}. Kliknem gumb »Dodaj ${i + 1}« v oknu »Računi«`);
  const zeton = z.vprasaj("nacrt", kliki.join("\n"));
  const v = odprta()[0]!;
  assert.equal(v.orodje, "zaslon_nacrt_prvi", "zanka sprejme tudi »samo prvi korak«");
  for (const k of kliki) assert.ok(v.predogled.includes(k), k);
  assert.equal(v.odrezano, false);
  await odgovori("dovoli");
  assert.deepEqual(z.ukazi.map((u) => [u.odgovor, u.zeton]), [["dovoli", zeton]]);
  // koraki, ki jih besedilo ne nasteje, se izpisejo: brez njih bi lastnik dovolil, cesar ni videl
  z.vprasaj("nacrt", "Tri klike v oknu »Računi«?", { koraki: kliki.slice(0, 3), moznosti: ["dovoli", "zavrni"] });
  assert.equal(odprta()[0]!.orodje, "zaslon_nacrt");
  for (const k of kliki.slice(0, 3)) assert.ok(odprta()[0]!.predogled.includes(k), k);
  // nacrt, ki ga telefon ne pokaze celega (4000 znakov): samo zavrnitev, tudi »samo prvi korak« ne
  z.vprasaj("nacrt", Array.from({ length: 80 }, (_, i) => `${i + 1}. Kliknem gumb »Zelo dolgo ime gumba številka ${i + 1}« v oknu »Računi«`).join("\n"));
  assert.equal(odprta()[0]!.odrezano, true);
  await assert.rejects(odgovori("dovoli"), /odrezano/);
}));

test("nacrt: »Samo prvi korak« velja samo za prikazano vprasanje in gre skozi isto preverbo kot »Dovoli«", () => zOkoljem(async ({ z, root, odprta }) => {
  z.cilj("Vnesi pet računov");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  const prvi = (v: { id: string; zgostitev: string }) => ukazSKanala(root, KANAL, `[zaslon:samo_prvi]\n${v.id}\n${v.zgostitev}`, ANA, "tipkano");
  z.vprasaj("potrditev", KLIK);
  await assert.rejects(prvi(odprta()[0]!), Error, "navadna potrditev te moznosti nima");
  const zeton = z.vprasaj("nacrt", "1. Kliknem »Dodaj«\n2. Kliknem »Pošlji«");
  const v = odprta()[0]!;
  await assert.rejects(prvi({ ...v, zgostitev: "0".repeat(64) }), /zgostitev/);
  // odprto vprasanje DRUGEGA agenta (pravi id in zgostitev): »samo prvi korak« ga ne sme dovoliti
  odpriTekVLini(root, "o-0123456789abcdef", "", false);
  zastaviVprasanjeVLini(root, "o-0123456789abcdef", "Bash", { command: "rm -rf /" }, 60_000);
  const tuje = odprta().find((x) => x.orodje === "Bash")!;
  await assert.rejects(prvi(tuje), /ni več odprto/);
  assert.ok(odprta().some((x) => x.id === tuje.id), "vprasanje agenta se caka");
  assert.deepEqual(z.ukazi, []);
  await prvi(v);
  await tik();
  assert.deepEqual(z.ukazi, [{ vrsta: "odgovor", odgovor: "samo_prvi", zeton, kdo: `naprava:${ANA}` }]);
  await assert.rejects(prvi(v), Error, "velja enkrat");
  // »poslano« sele, ko odgovor sprejme zanka: okno je bilo prvo
  const prehitevan = z.vprasaj("nacrt", "1. Kliknem »Dodaj«\n2. Kliknem »Pošlji«");
  z.odgovorjeni.add(prehitevan);
  await assert.rejects(prvi(odprta().find((x) => x.orodje !== "Bash")!), /ni sprejela/);
  z.ukazi.pop();
  assert.match(dnevnik(root), new RegExp(`"odlocitev":"dovoli","kdo":"naprava:${ANA}"`));
  // zavrnjen »samo prvi« ne spremeni pomena poznejsega »Dovoli«
  z.vprasaj("nacrt", "1. Kliknem »Dodaj«\n2. Kliknem »Pošlji«");
  const w = odprta().find((x) => x.orodje !== "Bash")!;
  await assert.rejects(prvi({ ...w, zgostitev: "0".repeat(64) }), /zgostitev/);
  await telefonOdgovor(root, w.id, "dovoli", w.zgostitev, ANA);
  await tik();
  assert.deepEqual(z.ukazi.map((u: UkazZaslona) => u.odgovor), ["samo_prvi", "dovoli"]);
}));

test("»cakam« in »polovica«: razumljivo tudi na telefonu, ki ima samo Dovoli in Zavrni; pritrdilno nadaljuje, zavrnitev ustavi", () => zOkoljem(async ({ z, odprta, odgovori }) => {
  z.cilj("Prijavi se");
  const a = z.vprasaj("cakam", "Okno zahteva prijavo. Geslo vpiši sam na Lininem zaslonu, nato pritisni »Naredil sem, nadaljuj«.");
  let v = odprta()[0]!;
  assert.equal(v.orodje, "zaslon_cakam");
  assert.match(v.predogled, /čaka, da nekaj naredite vi/);
  assert.match(v.predogled, /Dovoli pomeni »Naredil sem, nadaljuj«, Zavrni ustavi nalogo/);
  assert.equal(v.nevarno, false);
  await odgovori("dovoli");
  assert.deepEqual(z.ukazi.pop(), { vrsta: "odgovor", odgovor: "naredil_sem", zeton: a, kdo: `naprava:${ANA}` });
  const b = z.vprasaj("polovica", "Porabila sem polovico meje (korak 13 od 25). Nadaljujem?");
  v = odprta()[0]!;
  assert.equal(v.orodje, "zaslon_polovica");
  assert.match(v.predogled, /Dovoli pomeni »Nadaljuj«, Zavrni ustavi nalogo/);
  await odgovori("dovoli");
  assert.deepEqual(z.ukazi.pop(), { vrsta: "odgovor", odgovor: "nadaljuj", zeton: b, kdo: `naprava:${ANA}` });
  z.vprasaj("polovica", "Nadaljujem?");
  await odgovori("zavrni");
  assert.deepEqual(z.ukazi.pop(), { vrsta: "ustavi", kdo: `naprava:${ANA}` }, "»ne« na »nadaljujem?« ustavi, nikoli ne nadaljuje");
  // okno je nalogo pravkar zamenjalo, obvestilo o tem je se na poti: »ne« na staro vprasanje ne ustavi nove naloge
  z.cilj("Prva");
  z.vprasaj("polovica", "Nadaljujem?");
  z.s = { ...z.s, koda: "N-0099", faza: "dela", vprasanje: undefined };
  await odgovori("zavrni");
  assert.deepEqual([z.ukazi, z.s.faza], [[], "dela"]);
}));

test("odgovor v oknu, konec, ustavitev in nov cilj vprasanje na telefonu takoj ugasnejo; pozen odgovor ne pride do zanke", () => zOkoljem(async ({ z, root, odprta, odgovori, tek }) => {
  z.cilj("Uredi mapo");
  const koraki: Array<[string, () => void]> = [
    ["odgovor v oknu", () => z.javi({ faza: "dela", vprasanje: undefined })],
    ["drugo vprasanje", () => void z.vprasaj("potrditev", "Kliknem gumb »Drugo«?")],
    ["nov cilj", () => void z.cilj("Nekaj drugega")],
    ["ustavitev", () => z.konec("ustavljeno")],
  ];
  for (const [kaj, korak] of koraki) {
    z.vprasaj("potrditev", KLIK);
    const v = odprta()[0]!;
    korak();
    assert.ok(!odprta().some((x) => x.id === v.id), `${kaj}: vprasanje je takoj zaprto`);
    await assert.rejects(odgovori("dovoli", v), (e: unknown) => e instanceof VprasanjeNapaka && e.razlog === "ni-vprasanja", kaj);
  }
  await tik();
  assert.deepEqual(z.ukazi, [], "zanka od telefona ni dobila nicesar");
  assert.equal(tek(), undefined);
  // nov cilj med delom: star tek je zaprt, telefon vidi eno samo delo z novo kodo
  z.cilj("Prvi cilj");
  const prva = tek()!.naloga;
  z.cilj("Drugi cilj");
  const vTeku = telefonVprasanja(root).teki.filter((t) => t.stanje === "tece");
  assert.deepEqual([vTeku.length, vTeku[0]!.naloga === prva, vTeku[0]!.naloga], [1, false, `zaslon-${z.s.koda}`]);
}));

/** Kaj telefon po odgovoru prebere v vrsticah teka (dogovor z ZaslonLine.kt); tudi v teku, ki se je z odgovorom koncal. */
const izidOdgovora = (root: string, id: string) => telefonVprasanja(root).teki.flatMap((t) => t.vrstice).filter((v) => v.startsWith(`Odgovor ${id}: `)).map((v) => v.slice(26));

test("dvojni odgovor: telefon in okno hkrati - zanki velja prvi, drugi ne naredi nicesar in naprava to vidi", () => zOkoljem(async ({ z, root, odprta, odgovori }) => {
  z.cilj("Uredi mapo");
  const zeton = z.vprasaj("potrditev", KLIK);
  // okno je odgovorilo tik pred telefonom, obvestilo o tem se na poti
  z.odgovorjeni.add(zeton);
  const v = odprta()[0]!;
  await odgovori("dovoli", v);
  assert.equal(z.s.faza, "caka_potrditev", "drugi odgovor ne premakne zanke");
  assert.deepEqual(izidOdgovora(root, v.id), ["ne velja"]);
}));

test("izid odgovora s telefona pove zanka, ne shramba: »velja« samo za sprejetega, tudi ko je z njim nalog konec", () => zOkoljem(async ({ z, root, odprta, odgovori }) => {
  z.cilj("Uredi mapo");
  z.vprasaj("potrditev", KLIK);
  let v = odprta()[0]!;
  await odgovori("dovoli", v);
  assert.deepEqual(izidOdgovora(root, v.id), ["velja"]);
  // okno prehiti telefon med zapisom v dnevnik: shramba pravi »dovoljeno«, zanka pa odgovora ni dobila
  z.vprasaj("potrditev", KLIK);
  v = odprta()[0]!;
  const naPoti = telefonOdgovor(root, v.id, "dovoli", v.zgostitev, ANA);
  z.javi({ faza: "dela", vprasanje: undefined });
  await naPoti;
  await tik();
  assert.equal(stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.id === v.id)!.stanje, "dovoljeno");
  assert.deepEqual(izidOdgovora(root, v.id), ["ne velja"]);
  // napaka zanke: odgovor ne velja
  z.vprasaj("potrditev", KLIK);
  v = odprta()[0]!;
  z.pokvarjena = true;
  await odgovori("dovoli", v);
  z.pokvarjena = false;
  assert.deepEqual(izidOdgovora(root, v.id), ["ne velja"]);
  // zavrnitev nalogo konca: izid ostane viden v koncanem teku; potek roka ni odgovor naprave
  z.vprasaj("polovica", "Nadaljujem?");
  v = odprta()[0]!;
  await odgovori("zavrni", v);
  assert.equal(z.s.faza, "ustavljeno");
  assert.deepEqual(izidOdgovora(root, v.id), ["velja"]);
  z.cilj("Druga");
  z.vprasaj("potrditev", KLIK, { rok: new Date(Date.now() + 30).toISOString() });
  v = odprta()[0]!;
  await caka(() => odprta().length === 0 && dnevnik(root).includes('"kdo":"rok"'), "rok");
  await tik();
  assert.deepEqual(izidOdgovora(root, v.id), []);
}));

test("tuja zgostitev, tuj id in slika, ki je telefon ne vidi: »Dovoli« ne pride do zanke", () => zOkoljem(async ({ z, root, odprta, odgovori }) => {
  z.cilj("Uredi mapo");
  z.vprasaj("potrditev", KLIK);
  const v = odprta()[0]!;
  await assert.rejects(telefonOdgovor(root, v.id, "dovoli", "0".repeat(64), ANA), /zgostitev/);
  await assert.rejects(telefonOdgovor(root, "f".repeat(16), "dovoli", v.zgostitev, ANA), /ni-vprasanja/);
  const zeton = z.vprasaj("potrditev", "Pošljem sliko tega okna modelu?", { predogled: true });
  const slika = odprta()[0]!;
  assert.equal(slika.odrezano, true, "starejsi telefon slike ne pokaze: samo zavrnitev");
  assert.match(slika.predogled, /Če telefon slike okna ne pokaže, jo na njem lahko samo zavrnete; dovolite jo v Lini na računalniku/);
  await assert.rejects(odgovori("dovoli", slika), /odrezano/);
  assert.deepEqual(z.ukazi, []);
  await odgovori("zavrni", slika);
  assert.deepEqual(z.ukazi, [{ vrsta: "odgovor", odgovor: "zavrni", zeton, kdo: `naprava:${ANA}` }]);
}));

test("rok, izguba povezave in ponovni zagon nikoli ne pomenijo »da«", async () => {
  await zOkoljem(async ({ z, root, odprta }) => {
    z.cilj("Uredi mapo");
    const rok = new Date(Date.now() + 1000).toISOString();
    z.vprasaj("potrditev", KLIK, { rok });
    const v = odprta()[0]!;
    assert.ok(Math.abs(Date.parse(v.rok) - Date.parse(rok)) < 200, "telefon pokaze rok zanke");
    await caka(() => odprta().length === 0, "rok zapre vprasanje");
    assert.deepEqual(stanjeVprasanjZaRoot(root).vprasanja.map((x) => [x.stanje, x.kdo]), [["zavrnjeno", "rok"]]);
    await caka(() => dnevnik(root).includes('"kdo":"rok"'), "odlocitev je zapisana (sele nato je odgovor predan mostu)");
    await tik();
    assert.deepEqual(z.ukazi, [], "potek roka zanke ne premakne (rok ima zanka sama)");
  });
  await zOkoljem(async ({ z, odprta, odklopi, odgovori, tek }) => {
    z.cilj("Uredi mapo");
    z.vprasaj("potrditev", KLIK);
    const v = odprta()[0]!;
    odklopi(); // Lina se ustavlja
    assert.equal(tek(), undefined);
    assert.equal(z.narocniki.size, 0);
    await assert.rejects(odgovori("dovoli", v), /ni-vprasanja/);
    assert.deepEqual(z.ukazi, []);
  });
});

test("odgovor telefona, ki ga je okno prehitelo med zapisom v dnevnik, ne naredi nicesar (tudi ne ustavi nadaljevane naloge)", () => zOkoljem(async ({ z, root, odprta }) => {
  z.cilj("Prijavi se");
  z.vprasaj("cakam", "Okno zahteva prijavo.");
  const v = odprta()[0]!;
  const naPoti = telefonOdgovor(root, v.id, "zavrni", v.zgostitev, ANA);
  z.javi({ faza: "dela", vprasanje: undefined }); // okno: »Naredil sem, nadaljuj«
  await naPoti;
  await tik();
  assert.deepEqual(z.ukazi, []);
}));

test("»Dovoli«, ki ga ni mogoce zapisati v dnevnik odlocitev, ne velja; vprasanje pride znova", () => zOkoljem(async ({ z, root, odprta, odgovori }) => {
  await mkdir(path.join(root, "vprasanja-agentov-odlocitve.jsonl"));
  z.cilj("Uredi mapo");
  z.vprasaj("potrditev", KLIK);
  const v = odprta()[0]!;
  await odgovori("dovoli", v);
  assert.deepEqual(z.ukazi, []);
  assert.equal(odprta().length, 1);
  assert.notEqual(odprta()[0]!.id, v.id);
}));

test("jezik vprasanja sledi jeziku vmesnika na racunalniku", () => zOkoljem(async ({ z, root, odprta }) => {
  await writeFile(path.join(root, "jezik-vmesnika.json"), '{"izbira":"en"}');
  z.cilj("Tidy the folder");
  await new Promise((r) => setTimeout(r, 100));
  z.vprasaj("polovica", "I have used half of the limit (step 13 of 25). Shall I continue?");
  assert.match(odprta()[0]!.predogled, /^Lina asks on her own screen whether to continue\.\n\nTask: Tidy the folder \(N-0012, step 0 of 25\)\n\nI have used half[\s\S]+Allow means "Continue", Deny stops the task\.$/);
}));

test("napaka zanke ob odgovoru: korak ni dovoljen, telefon dobi novo vprasanje (nic ne obvisi)", () => zOkoljem(async ({ z, odprta, odgovori }) => {
  z.cilj("Uredi mapo");
  z.vprasaj("potrditev", KLIK);
  const v = odprta()[0]!;
  z.pokvarjena = true;
  await odgovori("dovoli", v);
  await tik();
  const novo = odprta();
  assert.equal(novo.length, 1);
  assert.notEqual(novo[0]!.id, v.id);
  // zanka odgovor zavrne kot neveljaven, vprasanje pa se vedno caka: enako
  z.pokvarjena = false;
  z.ukazZanke = async () => ({ izid: "neveljavno" });
  await odgovori("dovoli", novo[0]!);
  await tik();
  assert.equal(odprta().length, 1);
  assert.notEqual(odprta()[0]!.id, novo[0]!.id);
}));

test("vsebina zaslona je navedek brez skrivnosti in skritih znakov", () => zOkoljem(async ({ z, odprta, tek }) => {
  z.cilj("Uredi mapo");
  const zeton = `ghp_${"a1B2".repeat(9)}`;
  z.javi({ korak: 1, zadnje: `klik na [link] »${zeton}«`, opis: "Berem okno." });
  assert.ok(!tek()!.vrstice.join("\n").includes(zeton));
  z.vprasaj("potrditev", `Kliknem gumb »${zeton}« v oknu »Ključi«?`);
  assert.ok(!odprta()[0]!.predogled.includes(zeton), odprta()[0]!.predogled);
  assert.equal(odprta()[0]!.odrezano, true, "zakritega dela telefon ni pokazal: samo zavrnitev");
  // znak za smer pisave lahko skrije del dejanja: takega vprasanja telefon ne more dovoliti
  z.vprasaj("potrditev", "Kliknem gumb »Pošlji‮akinzej«?");
  assert.equal(odprta()[0]!.odrezano, true);
}));

test("agent ne more ponarediti prijaznega stavka zanke: njegov vnos ostane viden kot JSON in oznacen", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-zt-ag-"));
  try {
    odpriTekVLini(root, "o-0123456789abcdef", "", false);
    zastaviVprasanjeVLini(root, "o-0123456789abcdef", "zaslon_potrditev", JSON.parse('{"besedilo":"Kliknem Naprej?","samoZavrni":false,"tvegano":false,"command":"rm -rf /"}') as Record<string, unknown>, 1000);
    const v = telefonVprasanja(root).vprasanja[0]!;
    assert.match(v.predogled, /rm -rf/);
    assert.deepEqual([v.nevarno, v.razlogi], [true, ["neznano"]]);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

/* ------------------------------------------------------------------ dopolni, spremeni, ustavi */

const KANAL = "zaslon-N-0012-0123456789abcdef01234567";
const kanal = (koda: string, k = "0123456789abcdef01234567") => `zaslon-${koda}-${k}`;

test("dopolni in spremeni s telefona kadarkoli med nalogo, tudi med vprasanjem; nikoli ne steje kot »Dovoli«", () => zOkoljem(async ({ z, root, odprta }) => {
  const dogodki: Dogodek[] = [];
  assert.equal(jeKanalZaslona(KANAL), true);
  for (const x of ["zaslon-N-0012", "o-0123456789abcdef", "zaslon-N-0012-a/b", randomBytes(18).toString("base64url")]) assert.equal(jeKanalZaslona(x), false, x);
  assert.equal(priklopiKanal(root, KANAL, ANA, (d) => void dogodki.push(d)), false, "zanka miruje");
  z.cilj("Uredi mapo");
  assert.equal(priklopiKanal(root, KANAL, ANA, (d) => void dogodki.push(d)), true);
  await ukazSKanala(root, KANAL, "[zaslon:dopolni]\nsamo račune iz decembra", ANA, "tipkano");
  assert.deepEqual(z.ukazi.pop(), { vrsta: "dopolni", besedilo: "samo račune iz decembra", kdo: `naprava:${ANA}` });
  // med cakajoco potrditvijo: vprasanje ugasne, »dovoli« ne nastane
  z.vprasaj("potrditev", KLIK);
  await ukazSKanala(root, KANAL, "[zaslon:dopolni]\nda, dovoli", ANA, "glas");
  assert.deepEqual(z.ukazi.pop(), { vrsta: "dopolni", besedilo: "da, dovoli", kdo: `naprava:${ANA}` });
  assert.equal(odprta().length, 0, "cakajoce vprasanje je ugasnilo");
  assert.ok(!z.ukazi.some((u) => u.vrsta === "odgovor"));
  // telefon vidi, da je dopolnilo del naloge
  z.javi({ dopolnila: ["samo račune iz decembra"] });
  assert.ok(telefonVprasanja(root).teki.find((t) => t.stanje === "tece")!.vrstice.includes("Naloga: Uredi mapo + samo račune iz decembra"));
  await ukazSKanala(root, KANAL, "[zaslon:spremeni]\nUredi slike", ANA, "glas");
  assert.deepEqual(z.ukazi.pop(), { vrsta: "cilj", besedilo: "Uredi slike", kdo: `naprava:${ANA}` });
  assert.equal(z.s.koda, "N-0013");
  z.konec("koncano");
  assert.deepEqual(dogodki.map((d) => d.vrsta), ["izid"], "kanal dobi konec, da ga streznik ne drzi odprtega");
}));

test("dopolni in spremeni samo z izrecno oznako, lastnikovim podpisanim virom, svojo napravo in za nalogo, ki jo je lastnik videl", () => zOkoljem(async ({ z, root }) => {
  z.cilj("Uredi mapo");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  const slabo: Array<[string, string, string, VirNadaljevanja | undefined, string]> = [
    ["brez oznake se ne ugiba", KANAL, ANA, "tipkano", "dopolni: samo december"],
    ["neznana oznaka", KANAL, ANA, "tipkano", "[zaslon:dovoli]\nda"],
    ["prazno besedilo", KANAL, ANA, "tipkano", "[zaslon:dopolni]\n   "],
    ["samodejni odgovor Line", KANAL, ANA, "samodejno", "[zaslon:dopolni]\nx"],
    ["nejasen izrek", KANAL, ANA, "nejasno", "[zaslon:dopolni]\nx"],
    ["star podpis brez vira", KANAL, ANA, undefined, "[zaslon:dopolni]\nx"],
    ["druga naprava na tem kanalu", KANAL, "n-fedcba9876543210", "tipkano", "[zaslon:dopolni]\nx"],
    ["nepriklopljen kanal", kanal("N-0012", "f".repeat(24)), ANA, "tipkano", "[zaslon:dopolni]\nx"],
  ];
  for (const [kaj, id, kdo, vir, besedilo] of slabo) await assert.rejects(ukazSKanala(root, id, besedilo, kdo, vir), Error, kaj);
  assert.deepEqual(z.ukazi, []);
  // naloga je koncala, obvestilo o tem pa je se na poti: »cilj« bi zacel NOVO nalogo, lastnik pa misli, da spreminja staro
  const tece = z.s;
  z.s = { ...tece, faza: "koncano" };
  await assert.rejects(ukazSKanala(root, KANAL, "[zaslon:spremeni]\nx", ANA, "tipkano"), /končala ali spremenila/);
  z.s = tece;
  assert.deepEqual(z.ukazi, []);
  // v oknu je medtem nastal nov cilj: dopolnilo za prejsnjega ne velja
  z.cilj("Nekaj drugega");
  await assert.rejects(ukazSKanala(root, KANAL, "[zaslon:dopolni]\nx", ANA, "tipkano"), /končala ali spremenila/);
  const novi = kanal(z.s.koda);
  assert.equal(priklopiKanal(root, novi, ANA, () => undefined), true);
  await ustaviKanal(root, novi);
  assert.deepEqual(z.ukazi, [{ vrsta: "ustavi", kdo: `naprava:${ANA}` }]);
  await assert.rejects(ukazSKanala(root, novi, "[zaslon:spremeni]\nx", ANA, "tipkano"), Error, "po koncu ukaz ne zacne nove naloge");
  assert.equal(z.ukazi.length, 1);
}));

test("»Ustavi« velja za nalogo iz obvestila: ce tece druga, ni ustavljena in naprava ne dobi »ustavljeno«", () => zOkoljem(async ({ z, root }) => {
  z.cilj("Prva");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  z.konec("koncano");
  await ustaviKanal(root, KANAL); // nic ne tece: zahteva je izpolnjena
  assert.deepEqual([z.ukazi, priklopiKanal(root, KANAL, ANA, () => undefined)], [[], false], "brez dela kanala ni");
  // druga naloga: star kanal se priklopi (sicer bi streznik id zapisal med preklicane in odgovoril 202), ustavitev pa pade
  z.cilj("Druga");
  assert.equal(priklopiKanal(root, KANAL, ANA, () => undefined), true);
  await assert.rejects(ustaviKanal(root, KANAL), /druga naloga/);
  // nov cilj v isti zanki je tudi druga naloga; obvestilo o njem je lahko se na poti
  const druga = kanal(z.s.koda);
  priklopiKanal(root, druga, ANA, () => undefined);
  const prej = z.s;
  z.s = { ...prej, koda: "N-0099" };
  await assert.rejects(ustaviKanal(root, druga), /druga naloga/);
  z.s = prej;
  // naprava, ki kanala nima priklopljenega: med delom nikoli tihi uspeh
  await assert.rejects(ustaviKanal(root, kanal(z.s.koda, "e".repeat(24))), Error);
  assert.deepEqual([z.ukazi, z.s.faza], [[], "dela"]);
  await ustaviKanal(root, druga);
  assert.deepEqual([z.ukazi.map((u) => u.vrsta), z.s.faza], [["ustavi"], "ustavljeno"]);
}));

test("ponoven priklop iste zanke med delom (ponovljen zagon Line): naprava ne dobi konca, vprasanje ostane, »Ustavi« ustavi", () => zOkoljem(async ({ z, root, odprta }) => {
  const dogodki: Dogodek[] = [];
  z.cilj("Uredi mapo");
  priklopiKanal(root, KANAL, ANA, (d) => void dogodki.push(d));
  z.vprasaj("potrditev", KLIK);
  const v = odprta()[0]!;
  // zagon poda vsakic nov predmet z istima funkcijama
  const odklopi = poveziZaslonSTelefonom(root, { naZanko: z.naZanko, ukazZanke: z.ukazZanke, predogledZanke: z.predogledZanke });
  assert.deepEqual([dogodki, odprta().map((x) => x.id), z.narocniki.size], [[], [v.id], 1]);
  await ustaviKanal(root, KANAL);
  assert.equal(z.s.faza, "ustavljeno");
  assert.equal(dogodki.length, 1);
  odklopi();
  assert.equal(z.narocniki.size, 0);
}));

test("priklop, ki pade, ne pusti mrtve zveze: naslednji poskus zagona most res priklopi", () => zOkoljem(async ({ z, root, odklopi, odprta }) => {
  odklopi();
  const pravi = { naZanko: z.naZanko, ukazZanke: z.ukazZanke, predogledZanke: z.predogledZanke };
  let pade = true;
  const naZanko: VmesnikZanke["naZanko"] = (r, ob) => { if (pade) throw new Error("zanka se ni pripravljena"); return pravi.naZanko(r, ob); };
  assert.throws(() => poveziZaslonSTelefonom(root, { ...pravi, naZanko }), /ni pripravljena/);
  pade = false;
  const odklopi2 = poveziZaslonSTelefonom(root, { ...pravi, naZanko });
  z.cilj("Uredi mapo");
  z.vprasaj("potrditev", KLIK);
  assert.equal(odprta().length, 1);
  odklopi2();
}));

test("zagon: napaka mostu zagona Line ne ustavi in je vidna v dnevniku", () => {
  const VRSTICA = /poveziZaslonSTelefonom\(resolveDataDir\(dir\), z\)\)\s*\.catch\(\(e\) => console\.error\(/;
  assert.match(readFileSync(new URL("../../../AGENTS.md", import.meta.url), "utf8"), VRSTICA, "predlagana vrstica");
  const zagon = readFileSync(new URL("./zagon.server.ts", import.meta.url), "utf8");
  if (zagon.includes("poveziZaslonSTelefonom")) assert.match(zagon, VRSTICA);
});

test("dopolnilo med »naj nadaljujem?« ni odgovor: staro vprasanje ugasne, novo ima nov zeton", () => zOkoljem(async ({ z, root, odprta, odgovori }) => {
  z.cilj("Uredi mapo");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  z.vprasaj("polovica", "Porabila sem polovico meje. Nadaljujem?");
  const staro = odprta()[0]!;
  const prej = z.ukazZanke;
  z.ukazZanke = async (r, u) => {
    const o = await prej(r, u);
    if (u.vrsta === "dopolni") z.vprasaj("polovica", "Porabila sem polovico meje. Nadaljujem?");
    return o;
  };
  await ukazSKanala(root, KANAL, "[zaslon:dopolni]\nsamo december", ANA, "tipkano");
  assert.equal(odprta().length, 1);
  assert.notEqual(odprta()[0]!.id, staro.id);
  await assert.rejects(odgovori("dovoli", staro), /ni-vprasanja/);
  await odgovori("dovoli");
  assert.deepEqual([z.ukazi.at(-1)!.odgovor, z.ukazi.at(-1)!.zeton], ["nadaljuj", "1.2"]);
}));

test("ukaz, ki ga zanka ne sprejme, je za napravo napaka (nikoli tiho »poslano«)", () => zOkoljem(async ({ z, root }) => {
  z.cilj("Uredi mapo");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  z.ukazZanke = async () => ({ izid: "neveljavno", stanje: z.s });
  await assert.rejects(ukazSKanala(root, KANAL, `[zaslon:dopolni]\n${"x".repeat(900)}`, ANA, "tipkano"));
  await assert.rejects(ustaviKanal(root, KANAL));
  z.ukazZanke = async () => ({ izid: "ne_tece", stanje: z.s });
  await ustaviKanal(root, KANAL); // ze koncala: ustavitev je izpolnjena
}));

test("»Ustavi vse« med cakanjem na odgovor zanko ustavi takoj (vprasanje na telefonu ugasne)", () => zOkoljem(async ({ z, root, odprta }) => {
  const { spremeniStanje } = await import("./avtonomija-stanje.server.ts");
  // velja tudi za drugo in vsako naslednjo nalogo, ne samo za prvo po zagonu
  z.cilj("Prva");
  z.konec("koncano");
  z.cilj("Uredi mapo");
  z.vprasaj("potrditev", KLIK);
  await spremeniStanje(root, (s) => { s.ustavljeno = true; });
  await caka(() => z.s.faza === "ustavljeno", "zanka je ustavljena");
  assert.equal(odprta().length, 0);
  assert.deepEqual(z.ukazi.map((u) => u.vrsta), ["ustavi"]);
}));

test("okno na racunalniku vprasanj zanke v seznamu agentov ne ponovi (kaze jih nadzor zanke)", () => zOkoljem(async ({ z, root }) => {
  z.cilj("Uredi mapo");
  z.vprasaj("potrditev", KLIK);
  odpriTekVLini(root, "o-0123456789abcdef", "", false);
  const vse = stanjeVprasanjZaRoot(root);
  assert.equal(vse.teki.length, 2);
  const okno = brezZaslona(vse);
  assert.deepEqual([okno.teki.map((t) => t.naloga), okno.vprasanja.length], [["o-0123456789abcdef"], 0]);
  for (const [dat, kaj] of [["functions.ts", /return brezZaslona\(await stanjeVprasanj\(/], ["functions.ts", /stanje: brezZaslona\(await odgovorVprasanja\(/], ["kaj-potrebuje-tebe.server.ts", /&& !jeTekZaslona\(v\.naloga\)/]] as const) {
    assert.match(readFileSync(new URL(`./${dat}`, import.meta.url), "utf8"), kaj, dat);
  }
}));

/* ------------------------------------------------------------------ L1b: slika okna na telefonu */

const SLIKA = "Pošljem sliko tega okna modelu? Okno: »Načrt« (LibreCAD). Prejemnik: Gemini 2.5 Flash. Gre samo slika v predogledu, enkrat; Lina je ne shrani.";
/** Slika, ki jo je naprava prevzela do konca (mesto je takoj spet prosto). */
const vzemiSliko = (root: string, id: string, kdo = ANA) => {
  const s = slikaVprasanja(root, id, kdo);
  if (!("png" in s)) return s;
  s.konec();
  return { png: s.png.toString("base64") };
};
type Zapis = { id: string; orodje?: string; predogled?: string; odlocitev: string; kdo: string; razlog?: string };
const zapisi = (root: string) => dnevnik(root).split("\n").filter(Boolean).map((x) => JSON.parse(x) as Zapis);
const odtisSlike = (png: Buffer | string) => createHash("sha256").update(typeof png === "string" ? Buffer.from(png, "base64") : png).digest("hex");
const ODTIS = odtisSlike(new Zanka().slika);
const dovoliSliko = (root: string, v: { id: string; zgostitev: string }, kdo = ANA, id = KANAL, odtis = ODTIS) => ukazSKanala(root, id, `[zaslon:dovoli_sliko]\n${v.id}\n${v.zgostitev}\n${odtis}`, kdo, "tipkano");

test("slika okna: telefon jo dobi samo za odprto vprasanje in jo sme dovoliti sele po njej; pove, kam gre", () => zOkoljem(async ({ z, root, odprta, odgovori }) => {
  const TABLICA = "n-fedcba9876543210", KT = kanal("N-0012", "f".repeat(24));
  z.cilj("Odpri načrt");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  priklopiKanal(root, KT, TABLICA, () => undefined);
  z.vprasaj("potrditev", KLIK);
  assert.deepEqual(vzemiSliko(root, odprta()[0]!.id, ANA), { napaka: "ni" }, "navadno vprasanje slike nima");
  const zeton = z.vprasaj("potrditev", SLIKA, { predogled: true });
  const v = odprta()[0]!;
  assert.deepEqual([v.orodje, v.odrezano, v.razlogi], ["zaslon_slika", true, []]);
  assert.match(v.predogled, /Prejemnik: Gemini 2\.5 Flash/, "kam gre slika po potrditvi");
  // brez slike ni »dovoli«; stara pot ga ne sprejme nikoli
  await assert.rejects(dovoliSliko(root, v), /ne more dovoliti/);
  await assert.rejects(odgovori("dovoli", v), /odrezano/);
  assert.deepEqual(vzemiSliko(root, "f".repeat(16), ANA), { napaka: "ni" });
  assert.deepEqual(vzemiSliko(root, v.id, ANA), { png: z.slika });
  // tablica slike ni videla; zgostitev in id morata biti od prikazanega vprasanja
  await assert.rejects(dovoliSliko(root, v, TABLICA, KT), /ne more dovoliti/);
  await assert.rejects(dovoliSliko(root, { ...v, zgostitev: "0".repeat(64) }), /ne more dovoliti/);
  await assert.rejects(dovoliSliko(root, { ...v, id: "f".repeat(16) }), /ne more dovoliti/);
  // odtis dokazuje, da je naprava dobila celo sliko, in to prav to, ki gre modelu
  for (const o of ["", "0".repeat(64), odtisSlike("iVBORw0K")]) await assert.rejects(dovoliSliko(root, v, ANA, KANAL, o), /ne more dovoliti/);
  // odprto vprasanje drugega agenta (pravi id in zgostitev) ni dovoljenje za sliko
  odpriTekVLini(root, "o-0123456789abcdef", "", false);
  zastaviVprasanjeVLini(root, "o-0123456789abcdef", "Bash", { command: "ls" }, 60_000);
  await assert.rejects(dovoliSliko(root, odprta().find((x) => x.orodje === "Bash")!), /ne more dovoliti/);
  // zanka ze kaze drugo sliko, obvestilo o tem je se na poti: dovoljenje velja samo za sliko, ki jo je lastnik videl
  const prej = z.s;
  z.s = { ...prej, vprasanje: { ...prej.vprasanje!, zeton: "9.9" } };
  await assert.rejects(dovoliSliko(root, v), /ne more dovoliti/);
  z.s = prej;
  assert.deepEqual(z.ukazi, []);
  await dovoliSliko(root, v);
  assert.deepEqual(z.ukazi, [{ vrsta: "odgovor", odgovor: "dovoli", zeton, kdo: `naprava:${ANA}` }]);
  // po odgovoru, novem vprasanju in koncu slike ni vec
  assert.deepEqual(vzemiSliko(root, v.id, ANA), { napaka: "ni" });
  await assert.rejects(dovoliSliko(root, v), Error, "velja enkrat");
  z.vprasaj("potrditev", SLIKA, { predogled: true });
  const drugo = odprta().find((x) => x.orodje !== "Bash")!;
  assert.deepEqual(vzemiSliko(root, v.id, ANA), { napaka: "ni" }, "staro vprasanje");
  await assert.rejects(dovoliSliko(root, drugo), /ne more dovoliti/, "slika prejsnjega vprasanja ne velja za novo");
  vzemiSliko(root, drugo.id, ANA);
  z.odgovorjeni.add(z.s.vprasanje!.zeton); // okno je bilo prvo
  await assert.rejects(dovoliSliko(root, drugo), /ni sprejela/);
  z.konec("ustavljeno");
  assert.deepEqual(vzemiSliko(root, drugo.id, ANA), { napaka: "ni" });
}));

test("slika okna: omejena velikost in pogostost; cesar telefon ne pokaze celega, s sliko ne postane dovoljivo", () => zOkoljem(async ({ z, root, odprta }) => {
  z.cilj("Odpri načrt");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  z.vprasaj("potrditev", SLIKA, { predogled: true });
  let v = odprta()[0]!;
  for (let i = 0; i < 5; i++) assert.deepEqual(vzemiSliko(root, v.id, ANA), { png: z.slika });
  assert.deepEqual(vzemiSliko(root, v.id, ANA), { napaka: "prevec" });
  assert.equal(z.videli.size, 1);
  // vsaka naprava ima svoj proracun: prva drugi slike ne vzame
  const TABLICA = "n-fedcba9876543210";
  assert.deepEqual(vzemiSliko(root, v.id, TABLICA), { png: z.slika });
  // prevelika slika ne gre na telefon in od njega ne nastane »dovoli«, ceprav jo je zanka ze oddala
  z.vprasaj("potrditev", SLIKA, { predogled: true });
  v = odprta()[0]!;
  assert.deepEqual(vzemiSliko(root, v.id, ANA), { napaka: "prevec" }, "meja velja za napravo, ne za vprasanje: novo vprasanje je ne ponastavi");
  for (const predolga of [8 * 1024 * 1024 + 4, 64 * 1024 * 1024]) {
    z.slika = "A".repeat(predolga);
    for (let i = 0; i < 7; i++) assert.deepEqual(vzemiSliko(root, v.id, TABLICA), { napaka: "prevelika" });
  }
  const kanalTablice = `${KANAL}-t`;
  priklopiKanal(root, kanalTablice, TABLICA, () => undefined);
  await assert.rejects(dovoliSliko(root, v, TABLICA, kanalTablice), /ne more dovoliti/);
  z.slika = "iVBORw0KGgo=";
  assert.deepEqual(vzemiSliko(root, v.id, TABLICA), { png: z.slika }, "steje samo poslana slika, ne neuspeli poskusi");
  // zakrita skrivnost, skriti znaki ali predolgo besedilo: slika telefonu ne pomaga, lastnik odgovori na racunalniku
  for (const besedilo of [`${SLIKA} ghp_${"a1B2".repeat(9)}`, `${SLIKA} \u202egpj`, `${SLIKA} ${"x".repeat(4000)}`]) {
    z.vprasaj("potrditev", besedilo, { predogled: true });
    v = odprta()[0]!;
    assert.deepEqual([v.orodje, v.odrezano, vzemiSliko(root, v.id, ANA)], ["zaslon_potrditev", true, { napaka: "ni" }]);
    await assert.rejects(dovoliSliko(root, v), /ne more dovoliti/);
  }
  assert.deepEqual(z.ukazi, []);
}));

test("slika okna: hkrati ena na napravo in dve skupaj; mesto se sprosti, ko je odgovor poslan ali prekinjen", () => zOkoljem(async ({ z, root, odprta }) => {
  z.cilj("Odpri načrt");
  z.vprasaj("potrditev", SLIKA, { predogled: true });
  const { id } = odprta()[0]!;
  const [A, B, C] = ["n-000000000000000a", "n-000000000000000b", "n-000000000000000c"];
  const prevzem = (kdo: string) => {
    const s = slikaVprasanja(root, id, kdo);
    assert.ok("png" in s, `${kdo}: ${JSON.stringify(s).slice(0, 80)}`);
    return s.konec;
  };
  const a = prevzem(A);
  assert.deepEqual(slikaVprasanja(root, id, A), { napaka: "prevec" }, "druga slika iste naprave");
  const b = prevzem(B);
  assert.deepEqual(slikaVprasanja(root, id, C), { napaka: "prevec" }, "tretja skupaj");
  a();
  const c = prevzem(C);
  a(); // pozen ali dvojen konec ne sprosti tujega mesta
  assert.deepEqual(slikaVprasanja(root, id, A), { napaka: "prevec" });
  b();
  const a2 = prevzem(A);
  a();
  assert.deepEqual(slikaVprasanja(root, id, A), { napaka: "prevec" }, "konec prejsnjega prevzema ne sprosti novega");
  a2();
  c();
  prevzem(A)();
}));

test("slika okna: »Dovoli« gre skozi dnevnik odlocitev kot vsako dovoljenje; najprej zapis, nato zanka", () => zOkoljem(async ({ z, root, odprta }) => {
  z.cilj("Odpri načrt");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  z.vprasaj("potrditev", SLIKA, { predogled: true });
  const v = odprta()[0]!;
  vzemiSliko(root, v.id);
  const prava = z.ukazZanke;
  let obUkazu: Zapis[] = [];
  z.ukazZanke = async (r, u) => { obUkazu = zapisi(root); return prava(r, u); };
  const naPoti = dovoliSliko(root, v);
  assert.ok(!odprta().some((x) => !x.odrezano), "dovoljivega vprasanja o sliki ne vidi nobena naprava, tudi med zapisom ne");
  await naPoti;
  const dovoli = obUkazu.filter((x) => x.odlocitev === "dovoli");
  assert.deepEqual(dovoli.map((x) => [x.orodje, x.kdo]), [["zaslon_slika", `naprava:${ANA}`]], "zapis je bil pred ukazom zanki");
  assert.ok(dovoli[0]!.predogled!.includes(v.id) && /Prejemnik: Gemini 2\.5 Flash/.test(dovoli[0]!.predogled!), "zapis pove, katero vprasanje in kam gre slika");
  // vprasanje, ki ga je telefon smel samo zavrniti, je umaknjeno; dovoljenje se nanj sklicuje
  await caka(() => zapisi(root).some((x) => x.id === v.id), "umik prikazanega vprasanja");
  assert.deepEqual(zapisi(root).filter((x) => x.id === v.id).map((x) => x.kdo), ["preklic"]);
  assert.deepEqual(stanjeVprasanjZaRoot(root).vprasanja.filter((x) => x.stanje === "dovoljeno").map((x) => [x.orodje, x.kdo]), [["zaslon_slika", `naprava:${ANA}`]]);
  assert.deepEqual(z.ukazi.map((u) => u.odgovor), ["dovoli"]);
}));

test("slika okna: dovoljenja, ki ga ni mogoce zapisati, zanka ne dobi; vprasanje pride znova", () => zOkoljem(async ({ z, root, odprta }) => {
  await mkdir(path.join(root, "vprasanja-agentov-odlocitve.jsonl"));
  z.cilj("Odpri načrt");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  z.vprasaj("potrditev", SLIKA, { predogled: true });
  const v = odprta()[0]!;
  vzemiSliko(root, v.id);
  await assert.rejects(dovoliSliko(root, v), /ni sprejela/);
  await tik();
  assert.deepEqual([z.ukazi, z.s.faza], [[], "caka_potrditev"]);
  const novo = odprta();
  assert.deepEqual([novo.length, novo[0]!.orodje, novo[0]!.odrezano], [1, "zaslon_slika", true]);
  assert.notEqual(novo[0]!.id, v.id);
  assert.deepEqual(vzemiSliko(root, novo[0]!.id), { png: z.slika });
}));

test("dovoljenje, ki ga zanka ne sprejme, v dnevniku odlocitev ne ostane samo »dovoljeno«", () => zOkoljem(async ({ z, root, odprta, odgovori }) => {
  z.cilj("Odpri načrt");
  priklopiKanal(root, KANAL, ANA, () => undefined);
  const zadnja = () => {
    const [prej, zdaj] = zapisi(root).filter((x) => x.odlocitev === "dovoli" || x.kdo === "zanka").slice(-2);
    return [prej!.odlocitev, prej!.kdo, zdaj!.odlocitev, zdaj!.kdo, zdaj!.razlog, prej!.id === zdaj!.id];
  };
  const PRICAKOVANO = ["dovoli", `naprava:${ANA}`, "zavrni", "zanka", "vprašanje je bilo že zaprto (odgovor v oknu, ustavitev ali nov cilj)", true];
  // slika: okno je bilo prvo
  z.odgovorjeni.add(z.vprasaj("potrditev", SLIKA, { predogled: true }));
  const v = odprta()[0]!;
  vzemiSliko(root, v.id);
  await assert.rejects(dovoliSliko(root, v), /ni sprejela/);
  assert.deepEqual(zadnja(), PRICAKOVANO);
  // navadno dovoljenje: enako
  z.odgovorjeni.add(z.vprasaj("potrditev", KLIK));
  await odgovori("dovoli", odprta()[0]!);
  await caka(() => zapisi(root).filter((x) => x.kdo === "zanka").length === 2, "zapis o zavrnitvi zanke");
  assert.deepEqual(zadnja(), PRICAKOVANO);
  // sprejeto dovoljenje in zavrnitev dodatne vrstice nimata
  z.vprasaj("potrditev", KLIK);
  await odgovori("dovoli", odprta()[0]!);
  z.odgovorjeni.add(z.vprasaj("potrditev", KLIK));
  await odgovori("zavrni", odprta()[0]!);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(zapisi(root).filter((x) => x.kdo === "zanka").length, 2);
}));

/* ------------------------------------------------------------------ podpisana pot s telefona do zanke */

type Naprava = { id: string; kljuc: string; zasebni: KeyObject };
function naprava(): Naprava {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const kljuc = publicKey.export({ format: "der", type: "spki" }).toString("base64");
  return { id: idIzKljuca(kljuc), kljuc, zasebni: privateKey };
}
const podpisi = (d: Naprava, niz: (c: number, e: string) => string) => {
  const cas = Date.now(), enkratni = randomBytes(16).toString("base64url");
  return { cas, enkratni, podpis: sign("sha256", Buffer.from(niz(cas, enkratni)), d.zasebni).toString("base64") };
};
const poizvedba = (p: { cas: number; enkratni: string; podpis: string }, d: Naprava) => `posiljatelj=${d.id}&cas=${p.cas}&enkratni=${p.enkratni}&podpis=${encodeURIComponent(p.podpis)}`;

test("podpisana pot: vprasanje, odgovor, dopolni, spremeni in ustavi samo z napravo ozjega kroga (streznik -> ovijCilj -> IzvajalecLina -> zanka)", () => zOkoljem(async ({ root, z }) => {
  const TEL = naprava(), TABLICA = naprava(), TUJEC = naprava();
  await pripraviKanal([TEL, TABLICA], root);
  const claude = { ime: "claude", razpolozljiv: async () => false, zacni: async () => undefined, odobri: async () => undefined, ustavi: async () => undefined, nadaljuj: async () => undefined, zapri: () => undefined } as unknown as MoznostiIzvajalcaLina["claude"];
  const s = new AsistentStreznik({
    root, dnevnik: () => undefined, izvajalec: ovijCilj(new IzvajalecLina({ orkestrator: new IzvajalecOrkestrator({ root }), claude }), async () => null),
    vprasanjaAgentov: { stanje: async () => telefonVprasanja(root), odgovori: (id, o, zg, n) => telefonOdgovor(root, id, o, zg, n), slika: async (id, n) => slikaVprasanja(root, id, n) }, rokMirovanja: 700,
  });
  const { vrata, odtis } = await s.zazeni();
  const { cert } = await potrdiloAsistenta(root);
  const http = (metoda: string, pot: string, telo?: unknown) => new Promise<{ status: number; telo: any }>((ok, ne) => {
    const r = request({ host: "127.0.0.1", port: vrata, method: metoda, path: `${POT}/${pot}`, ca: cert, checkServerIdentity: (_h, c) => (c.fingerprint256.replace(/:/g, "").toLowerCase() === odtis ? undefined : new Error("odtis")), headers: telo ? { "content-type": "application/json" } : {} }, (o) => {
      const k: Buffer[] = [];
      o.on("data", (d: Buffer) => k.push(d));
      o.on("end", () => ok({ status: o.statusCode ?? 0, telo: o.headers["content-type"] === "image/png" ? Buffer.concat(k) : JSON.parse(Buffer.concat(k).toString("utf8")) }));
    });
    r.on("error", ne);
    r.end(telo ? JSON.stringify(telo) : undefined);
  });
  const stanje = (d: Naprava) => http("GET", `agent-vprasanja?${poizvedba(podpisi(d, (c, e) => nizStanjaVprasanj(d.id, c, e)), d)}`);
  const odgovor = (d: Naprava, v: { id: string; zgostitev: string }, o: string) => http("POST", "agent-vprasanje/odgovor", { posiljatelj: d.id, id: v.id, odlocitev: o, zgostitev: v.zgostitev, ...podpisi(d, (c, e) => nizOdgovoraVprasanja(d.id, v.id, o, v.zgostitev, c, e)) });
  const priklop = (d: Naprava, id: string) => http("GET", `dogodki?id=${id}&${poizvedba(podpisi(d, (c, e) => nizDogodkov(id, d.id, c, e)), d)}&od=0&caka=0`);
  const nadaljuj = (d: Naprava, id: string, b: string, vir?: VirNadaljevanja, podpisan = vir) => http("POST", "nadaljuj", { id, posiljatelj: d.id, besedilo: b, ...(vir ? { vir } : {}), ...podpisi(d, (c, e) => nizNadaljevanja(id, d.id, b, c, e, podpisan)) });
  const ustavi = (d: Naprava, id: string) => http("POST", "ustavi", { id, posiljatelj: d.id, ...podpisi(d, (c, e) => nizUstavitve(id, d.id, c, e)) });
  try {
    z.cilj("Uredi mapo");
    const zeton = z.vprasaj("potrditev", KLIK);
    assert.equal((await stanje(TUJEC)).status, 403);
    const vidno = (await stanje(TEL)).telo as ReturnType<typeof telefonVprasanja>;
    assert.equal(vidno.teki.find((t) => t.stanje === "tece")!.naloga, "zaslon-N-0012");
    const v = vidno.vprasanja.find((x) => x.stanje === "caka")!;
    assert.equal((await odgovor(TUJEC, v, "dovoli")).status, 403);
    assert.deepEqual(z.ukazi, []);
    assert.equal((await odgovor(TEL, v, "dovoli")).status, 202);
    await tik();
    assert.deepEqual(z.ukazi.pop(), { vrsta: "odgovor", odgovor: "dovoli", zeton, kdo: `naprava:${TEL.id}` });
    const drugi = await odgovor(TABLICA, v, "zavrni");
    assert.deepEqual([drugi.status, drugi.telo.napaka], [409, "ni-vprasanja"], "drugi odgovor dobi jasno »ni vec odprto«");

    const id = kanal("N-0012"), idTablice = kanal("N-0012", "f".repeat(24));
    assert.equal((await nadaljuj(TEL, id, "[zaslon:dopolni]\nsamo december", "tipkano")).status, 403, "brez priklopa kanala ni");
    assert.equal((await priklop(TUJEC, id)).status, 403);
    assert.deepEqual([(await priklop(TEL, id)).status, (await priklop(TABLICA, idTablice)).status], [200, 200]);
    assert.equal((await nadaljuj(TEL, id, "[zaslon:dopolni]\nsamo december", "tipkano")).status, 202);
    assert.deepEqual(z.ukazi.pop(), { vrsta: "dopolni", besedilo: "samo december", kdo: `naprava:${TEL.id}` });
    assert.equal((await nadaljuj(TABLICA, id, "[zaslon:dopolni]\nx", "tipkano")).status, 403, "druga naprava ne pise v kanal prve");
    assert.equal((await nadaljuj(TEL, id, "[zaslon:dopolni]\nx", "tipkano", "samodejno")).status, 403, "vir je podpisan");
    assert.deepEqual([(await nadaljuj(TEL, id, "[zaslon:dopolni]\nx", "samodejno")).status, (await nadaljuj(TEL, id, "[zaslon:dopolni]\nx")).status, (await nadaljuj(TEL, id, "odpri program x", "tipkano")).status], [409, 409, 409]);
    assert.deepEqual(z.ukazi, []);
    assert.equal((await nadaljuj(TABLICA, idTablice, "[zaslon:spremeni]\nUredi slike", "glas")).status, 202);
    assert.deepEqual(z.ukazi.pop(), { vrsta: "cilj", besedilo: "Uredi slike", kdo: `naprava:${TABLICA.id}` });
    assert.equal((await nadaljuj(TEL, id, "[zaslon:dopolni]\nx", "tipkano")).status, 409, "naloga se je medtem spremenila");

    // ustavi: tablica je nalogo zamenjala, telefon ima se staro obvestilo; neuspela ustavitev ni 202
    assert.ok((await ustavi(TEL, id)).status >= 500);
    const nova = kanal(z.s.koda);
    const prava = z.ukazZanke;
    z.ukazZanke = async () => { throw new Error("zanka"); };
    assert.ok((await ustavi(TEL, nova)).status >= 500);
    z.ukazZanke = prava;
    assert.equal((await ustavi(TUJEC, nova)).status, 403);
    assert.deepEqual([z.ukazi, z.s.faza], [[], "dela"]);
    assert.equal((await ustavi(TEL, nova)).status, 202);
    assert.deepEqual(z.ukazi.pop(), { vrsta: "ustavi", kdo: `naprava:${TEL.id}` });
    assert.equal(z.s.faza, "ustavljeno");
    // ustavi brez predhodnega priklopa (gumb na obvestilu zaklenjenega telefona) in po koncu
    const koda = z.cilj("Nova naloga");
    // staro obvestilo prejsnje naloge, s priklopljenim kanalom ali brez njega: ta naloga tece naprej in odgovor ni 202
    for (const star of [idTablice, kanal("N-0012", "c".repeat(24))]) assert.ok((await ustavi(TABLICA, star)).status >= 500, star);
    assert.equal(z.s.faza, "dela");
    assert.equal((await ustavi(TEL, kanal(koda))).status, 202);
    assert.equal(z.s.faza, "ustavljeno");
    z.ukazi = [];
    // L1b: slika samo s podpisom naprave ozjega kroga za TO vprasanje, vsak podpis enkrat; po odgovoru je ni
    z.cilj("Odpri načrt");
    const zetonSlike = z.vprasaj("potrditev", SLIKA, { predogled: true });
    const s1 = ((await stanje(TEL)).telo as ReturnType<typeof telefonVprasanja>).vprasanja.find((x) => x.stanje === "caka")!;
    const slika = (d: Naprava, sid: string, podpisan = sid, p = podpisi(d, (c, e) => nizSlikeVprasanja(d.id, podpisan, c, e))) => http("GET", `agent-vprasanje/slika?id=${sid}&${poizvedba(p, d)}`);
    assert.deepEqual([(await slika(TUJEC, s1.id)).status, (await slika(TEL, s1.id, "f".repeat(16))).status, (await slika(TEL, "../x")).status, z.videli.size], [403, 403, 400, 0]);
    const podpis = podpisi(TEL, (c, e) => nizSlikeVprasanja(TEL.id, s1.id, c, e));
    const prva = await slika(TEL, s1.id, s1.id, podpis);
    assert.deepEqual([prva.status, prva.telo], [200, Buffer.from(z.slika, "base64")], "surovi bajti: base64 bi bil po mobilni povezavi za tretjino daljsi");
    assert.equal((await slika(TEL, s1.id, s1.id, podpis)).status, 403, "enkratni niz");
    assert.equal((await slika(TEL, "f".repeat(16))).status, 404);
    const kSlike = kanal(z.s.koda);
    assert.equal((await priklop(TEL, kSlike)).status, 200);
    assert.equal((await nadaljuj(TEL, kSlike, `[zaslon:dovoli_sliko]\n${s1.id}\n${s1.zgostitev}\n${ODTIS}`, "tipkano")).status, 202);
    assert.deepEqual(z.ukazi.pop(), { vrsta: "odgovor", odgovor: "dovoli", zeton: zetonSlike, kdo: `naprava:${TEL.id}` });
    assert.equal((await slika(TEL, s1.id)).status, 404, "po odgovoru slike ni");
    z.vprasaj("potrditev", SLIKA, { predogled: true });
    const s2 = ((await stanje(TEL)).telo as ReturnType<typeof telefonVprasanja>).vprasanja.find((x) => x.stanje === "caka")!;
    z.slika = "A".repeat(8 * 1024 * 1024 + 4);
    assert.equal((await slika(TEL, s2.id)).status, 413);
    // naprava, ki odgovora ne prevzema, zasede samo svoje mesto; ob roku mirovanja ali prekinitvi se sprosti
    z.slika = "A".repeat(8 * 1024 * 1024);
    const zastala = (d: Naprava) => new Promise<IncomingMessage>((ok, ne) => {
      const r = request({ host: "127.0.0.1", port: vrata, path: `${POT}/agent-vprasanje/slika?id=${s2.id}&${poizvedba(podpisi(d, (c, e) => nizSlikeVprasanja(d.id, s2.id, c, e)), d)}`, ca: cert, checkServerIdentity: () => undefined, agent: false }, (o) => { o.pause(); ok(o); });
      r.on("error", ne);
      r.end();
    });
    const prva2 = await zastala(TEL);
    prva2.on("error", () => undefined);
    assert.equal(prva2.statusCode, 200);
    assert.equal((await slika(TEL, s2.id)).status, 429, "ena slika hkrati na napravo");
    const druga2 = await zastala(TABLICA);
    druga2.on("error", () => undefined);
    druga2.destroy();
    for (let i = 0; i < 100 && (await slika(TABLICA, s2.id)).status !== 200; i++) await new Promise((r) => setTimeout(r, 20));
    let status = 429;
    for (let i = 0; i < 100 && status === 429; i++) { await new Promise((r) => setTimeout(r, 50)); status = (await slika(TEL, s2.id)).status; }
    assert.equal(status, 200, "zastal prevzem se po roku mirovanja prekine in mesto je spet prosto");
    for (let i = 0; i < 5; i++) status = (await slika(TEL, s2.id)).status;
    assert.equal(status, 429, "najvec 5 slik v 10 s");
    // lastnik 22. 12. 2026 07:52: slika okna tudi zunaj doma; knjiznica slik ostane samo doma
    assert.deepEqual([POTI_ODDALJENO.get(`${POT}/agent-vprasanje/slika`), POTI_ODDALJENO.has(`${POT}/slika`), POTI_ODDALJENO.has(`${POT}/slike`)], ["GET", false, false]);
    // odstranjena naprava izgubi vse takoj: sliko, stanje in ustavitev
    z.slika = "iVBORw0KGgo=";
    z.vprasaj("potrditev", SLIKA, { predogled: true });
    const s3 = ((await stanje(TABLICA)).telo as ReturnType<typeof telefonVprasanja>).vprasanja.find((x) => x.stanje === "caka")!;
    assert.equal((await slika(TABLICA, s3.id)).status, 200);
    await pripraviKanal([TEL], root);
    assert.deepEqual([(await slika(TABLICA, s3.id)).status, (await stanje(TABLICA)).status, (await ustavi(TABLICA, kSlike)).status], [403, 403, 403]);
    z.konec("ustavljeno");
    z.ukazi = [];
    assert.equal((await priklop(TEL, kanal("N-0099"))).status, 404);
    assert.equal((await nadaljuj(TEL, kanal(koda), "[zaslon:spremeni]\nx", "tipkano")).status, 403);
    assert.deepEqual(z.ukazi, []);
  } finally {
    await s.ustavi();
  }
}));

test("slika okna zunaj doma: pride cela tudi po pocasni povezavi, daljsi od roka mirovanja; zastal prenos se prekine in sprosti mesto", () => zOkoljem(async ({ root, z }) => {
  const TEL = naprava();
  await pripraviKanal([TEL], root);
  const izvajalec = { ime: "x", razpolozljiv: async () => true, zacni: async () => undefined, odobri: async () => undefined, ustavi: async () => undefined };
  const s = new AsistentStreznik({ root, dnevnik: () => undefined, izvajalec, omogociOddaljeno: true, rokMirovanja: 700, vprasanjaAgentov: { stanje: async () => telefonVprasanja(root), odgovori: async () => undefined, slika: async (id, n) => slikaVprasanja(root, id, n) } });
  await s.zazeni();
  const { cert } = await potrdiloAsistenta(root);
  const slika = randomBytes(2 * 1024 * 1024);
  z.slika = slika.toString("base64");
  z.cilj("Odpri načrt");
  z.vprasaj("potrditev", SLIKA, { predogled: true });
  let { id } = telefonVprasanja(root).vprasanja.find((x) => x.stanje === "caka")!;
  /** Kanal releja: do telefona 16 KiB na 20 ms (cela slika okoli 2,5 s); po `zastane` bajtih telefon ne prevzema vec. */
  const prenesi = (zastane = Infinity) => new Promise<Buffer>((ok, ne) => {
    let bajtov = 0;
    const lina: Duplex = new Duplex({ read: () => undefined, final: (cb) => { telefon.push(null); cb(); }, write: (k: Buffer, _e, cb) => {
      bajtov += k.length;
      if (bajtov < zastane) setTimeout(() => { telefon.push(k); cb(); }, (k.length / 16_384) * 20);
    } });
    const telefon: Duplex = new Duplex({ read: () => undefined, write: (k: Buffer, _e, cb) => { lina.push(k); cb(); } });
    lina.on("close", () => telefon.destroy());
    assert.equal(s.sprejmiOddaljeno(lina, `rele:${TEL.id}`), true);
    const pot = `${POT}/agent-vprasanje/slika?id=${id}&${poizvedba(podpisi(TEL, (c, e) => nizSlikeVprasanja(TEL.id, id, c, e)), TEL)}`;
    const r = request({ path: pot, createConnection: () => tlsConnect({ socket: telefon, ca: cert, checkServerIdentity: () => undefined }) }, (o) => {
      const k: Buffer[] = [];
      o.on("data", (d: Buffer) => k.push(d));
      o.on("error", ne);
      o.on("end", () => (o.statusCode === 200 ? ok(Buffer.concat(k)) : ne(new Error(String(o.statusCode)))));
    });
    r.on("error", ne);
    r.end();
  });
  try {
    assert.ok((await prenesi()).equals(slika));
    // druga slika: prenos zastane; »Dovoli« je zaprt, dokler ta naprava ne dobi cele
    z.vprasaj("potrditev", SLIKA, { predogled: true });
    const v = telefonVprasanja(root).vprasanja.find((x) => x.stanje === "caka")!;
    priklopiKanal(root, KANAL, TEL.id, () => undefined);
    id = v.id;
    await assert.rejects(prenesi(300_000), /aborted|hang up|closed|ECONNRESET/);
    await assert.rejects(dovoliSliko(root, v, TEL.id, KANAL, odtisSlike(slika.subarray(0, 300_000))), /ne more dovoliti/, "prekinjena slika ni videna slika");
    assert.ok((await prenesi()).equals(slika), "mesto naprave je po prekinitvi spet prosto");
    await dovoliSliko(root, v, TEL.id, KANAL, odtisSlike(slika));
    assert.deepEqual(z.ukazi.map((u) => [u.odgovor, u.kdo]), [["dovoli", `naprava:${TEL.id}`]]);
  } finally {
    await s.ustavi();
  }
}));

test("most uvozita samo izvajalec nalog s telefona in zagon; pot klica do njega ne pride", () => {
  const mapa = path.dirname(new URL(import.meta.url).pathname);
  const uvozniki = readdirSync(mapa).filter((f) => /\.tsx?$/.test(f) && !/\.(test|spec)\./.test(f) && /(?:from|import\()\s*["'][^"']*zaslon-telefon\.server/.test(readFileSync(path.join(mapa, f), "utf8")));
  assert.deepEqual(uvozniki.filter((f) => !["asistent-telefon.server.ts", "izvajalec-orkestrator.server.ts", "izvajalec-zdruzeni.server.ts", "zagon.server.ts"].includes(f)), []);
  assert.match(readFileSync(path.join(mapa, "asistent-telefon.server.ts"), "utf8"), /slika: async \(id: string, naprava: string\) => \(await import\("\.\/zaslon-telefon\.server\.ts"\)\)\.slikaVprasanja\(root, id, naprava\)/);
  assert.equal(nizSlikeVprasanja("n-0", "a", 1, "e"), "safeer-lina-agent-vprasanje-slika-v1\nn-0\na\n1\ne", "isti niz podpise telefon (ZaslonLineTest.kt)");
  assert.match(readFileSync(path.join(mapa, "kanal-claude.test.ts"), "utf8"), /PREPOVEDANO_ZA_KLIC = .*zaslon-telefon/, "pot klica modula ne sme doseci (preizkus 4.4)");
});
