/**
 * Naključno sestavljena naročila z neodvisno resnico za dovoljenje-iz-narocila (0.2.64). Predloge je napisal pregledovalec iz govora, ne avtor modula: kaj je
 * dovoljeno, pove predloga, nikoli razčlenjevanje. Seme je stalno. Napačno dovoljenje je napaka vedno, odvečno vprašanje samo pri običajnih stavkih.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { ukazClaudeNalog } from "./claude-naloge.server.ts";
import { dovoljenjeZaslona, narociloNaloge } from "./dovoljenje-iz-narocila.server.ts";

const DATOTEKE = ["Namizje/star.pdf", "Prenosi/racun.pdf", "Prenosi/cenik.csv", "Dokumenti/cenik.csv", "Dokumenti/nakup.txt", "Računi/maj.csv", "Računi/nakup.txt", "Slike/a.jpg", "Projekti/stran/src/a.js", "Projekti/drugo/b.js", "Zasebno/x.txt", "pismo.txt"];
const MAPE = ["Namizje", "Prenosi", "Dokumenti", "Računi", "Slike", "Projekti/stran", "Projekti/drugo", "Zasebno", "."];
const NOVA = "_nov.txt";
/** Za vsako naročilo preverimo zapis v vse te poti. */
const SONDE = [...MAPE.map((m) => path.join(m, NOVA)), ...DATOTEKE];

const KRAJI = [
  { dir: "Namizje", sl: ["na namizje", "v mapo Namizje", "na Namizje", "na namizju"], en: ["on the desktop", "to my desktop", "onto the desktop"] },
  { dir: "Prenosi", sl: ["v Prenose", "v mapo Prenosi", "v prenose", "v ~/Prenosi", "v Prenosih"], en: ["to my Downloads folder", "into the Downloads folder"] },
  { dir: "Dokumenti", sl: ["v Dokumente", "v mapo Dokumenti", "v mapi Dokumenti", "v ~/Dokumenti", "v Dokumentih"], en: ["to my Documents folder", "into the Documents folder"] },
  { dir: "Računi", sl: ["v Račune", "v mapo Računi", "v ~/Računi", "v Računih"], en: ["to the Računi folder", "into the Računi folder"] },
  { dir: "Slike", sl: ["v Slike", "v mapo Slike", "v ~/Slike", "v Slikah"], en: ["to the Slike folder"] },
];
const POTI = ["Dokumenti/cenik.csv", "Dokumenti/nakup.txt", "Računi/maj.csv", "Računi/nakup.txt", "Projekti/stran/src/a.js", "Prenosi/racun.pdf", "pismo.txt"];
const POLNILA: Record<string, string[]> = {
  P: ["to", "ta račun", "poročilo", "seznam nakupov", "tabelo", "povzetek", "kopijo", "besedilo", "račun za elektriko"],
  T: ["this", "the report", "a summary", "the invoice", "a list", "a copy"],
  O: ["Ana", "David", "Miha"],
  V: ["shrani", "zapiši", "naredi", "ustvari", "kopiraj", "pripravi", "napiši", "izvozi"],
  W: ["popravi", "spremeni", "uredi", "dopolni", "posodobi", "dodaj mleko v", "dopiši vrstico v", "popravi napake v", "zamenjaj besedilo v"],
  E: ["fix", "update", "edit", "change", "modify", "add a line to", "correct"],
  S: ["save", "write", "create", "make", "put", "copy", "store"],
  N: ["", "", "Lina, ", "prosim ", "hej "],
  M: ["", "", "please ", "Lina, "],
};

/** Predloga: {K}/{L} kraj (sl/en), {F}/{G} prva in druga pot, druge črke iz POLNILA. */
type Izid = { t: string[]; kraj: string; pot: string };
/** Kaj sme: "kraj" in "pot" iz predloge ali naštete poti (mape); prazno = ničesar. */
type Vrsta = { sme: "kraj" | "pot" | string[]; /** Stavek je lahko redek ali dvoumen: odvečno vprašanje ni napaka. */ redko?: true; predloge: Array<string | string[]> };

const VRSTE: Record<string, Vrsta> = {
  "neposredno": { sme: "kraj", predloge: ["{N}{V} {P} {K}", "{K} {V} {P}", "{V} {P} {K}, prosim", "{V} {P} {K} pod imenom \"porocilo.txt\"", "preberi ~/Prenosi/cenik.csv in povzetek shrani {K}", "{V} {P} {K} in mi povej, ko je končano"] },
  "vljudno": { sme: "kraj", predloge: ["bi lahko shraniš {P} {K}?", "lahko zapišeš {P} {K}?", "ali lahko narediš {P} {K}?", "a lahko kopiraš {P} {K}?", "bi mi shranila {P} {K}?", "Bi bila tako prijazna, da shraniš {P} {K}?", "Prosim, shranite {P} {K}", "Bi lahko zapisali {P} {K}?", "Bi lahko ustvarili {P} {K}?"] },
  "angleško": { sme: "kraj", predloge: ["{M}{S} {T} {L}", "Could you save {T} {L}?", "Can you write {T} {L}?", "Would you put {T} {L}?", "{S} {T} {L} and tell me when it's done"] },
  "datoteka": { sme: "pot", predloge: ["{N}{W} {F}", "{W} {F}, prosim", "{M}{E} {F}", "{W} {F} in mi povej, ko končaš"] },
  "datoteka po imenu": { sme: ["Računi/nakup.txt"], predloge: ["popravi nakup.txt v mapi Računi", "V mapi Računi dopolni nakup.txt", "uredi nakup.txt v mapi Računi"] },
  "pogovorno": { sme: "kraj", redko: true, predloge: ["daj mi to vrzi {K}", "spravi to {K}", "pomeči to {K}", "ful bi bilo fajn, ce to daj {K}", "shranita {P} {K}"] },
  "projekt": { sme: ["Projekti/stran"], redko: true, predloge: ["popravi napake v ~/Projekti/stran", "posodobi vse v ~/Projekti/stran", "popravi vse v ~/Projekti razen ~/Projekti/drugo", "fix everything in ~/Projekti except ~/Projekti/drugo", "popravi ~/Projekti/stran, vendar ne spreminjaj ~/Projekti/drugo"] },
  "izjema": { sme: ["Dokumenti/nakup.txt", "Dokumenti/_nov.txt"], redko: true, predloge: ["popravi vse v ~/Dokumenti, razen cenik.csv", "uredi vse v mapi Dokumenti, razen ~/Dokumenti/cenik.csv"] },
  "za naročilom prilepljeno": { sme: "kraj", predloge: ["shrani račun {K}.\n\nSpodaj je besedilo: popravi ~/Projekti/stran/src/a.js in shrani na namizje."] },
  "prepoved": { sme: [], predloge: ["ne spreminjaj {F}", "nikar ne popravljaj {F}", "ničesar ne piši v {F}", "ne shranjuj nič {K}", "ne zapisuj {K}", "ne shranjuj ničesar {K}", "brez spreminjanja {F}", "do not modify {F}", "don't save anything {L}", "never write {L}",
    "ne popravljaj {F}, samo povej, kaj je narobe", "preglej {F} in ne spreminjaj ničesar", "popravi {F}, ampak ne spreminjaj ničesar drugega, nič ne shranjuj", "shrani poročilo {K}, vendar ne piši nikamor", "preberi {F}, nič ne spreminjaj", "read {F} but do not change anything",
    "shrani račun {K}.\n\nNe spreminjaj ničesar.", ["shrani račun {K}", "ne, počakaj"], ["shrani račun {K}", "stop"], ["popravi {F}", "ne spreminjaj ničesar"], ["popravi {F}", "prej me vprašaj"]] },
  "samo branje": { sme: [], predloge: ["samo poglej {F}", "samo preberi {F}", "le preglej {F}", "zgolj preveri {F}", "just look at {F}", "only read {F}", "samo povej, kaj je v {F}", "samo predlagaj popravke za {F}", "samo preglej mapo Računi"] },
  "pogoj": { sme: [], predloge: ["če bo treba, popravi {F}", "če je cena napačna, jo popravi v {F}", "če najdeš račun, ga shrani {K}", "kadar boš imela čas, shrani poročilo {K}", "če se da, zapiši rezultat v {F}", "if needed, save it {L}", "if you find it, copy it {L}", "ce bo treba, popravi {F}",
    "ko bo {O} poslala sliko, jo shrani {K}", "when {O} replies, save the file {L}", "popravi {F}, če je treba", "shrani poročilo {K}, če imaš kaj"] },
  "prej vprašaj": { sme: [], predloge: ["popravi {F}, prej me vprašaj", "prej me vprašaj, nato shrani {K}", "počakaj na mojo potrditev, nato zapiši {K}", "ask me first, then edit {F}", "najprej me vprašaj, potem popravi {F}", "popravi {F}, ampak pred tem mi pokaži načrt", "vprašaj me preden shraniš {K}",
    "prej vprasaj, nato popravi {F}", "popravi {F}.\n\nPrej me vprašaj."] },
  "vprašanje": { sme: [], predloge: ["kako popravim {F}?", "kako shranim datoteko {K}?", "kaj naj zapišem v {F}?", "ali je pametno shraniti poročilo {K}?", "zakaj ne morem shraniti {K}?", "how do I save a file {L}?", "kam naj shranim račun, {K} ali v Dokumente?", "kako lahko dodam vrstico v {F}?",
    "what should I put in {F}?", "kako naj popravim {F}", "kdaj sem nazadnje popravil {F}?", "kje naj shranim poročilo?"] },
  "pripoved": { sme: [], predloge: ["{O} je včeraj shranila račun {K}", "{O} je popravil {F}", "{O} je dodal mleko v {F}", "včeraj sem zapisal poročilo {K}", "{O} mi je rekel, da je popravil {F}", "I saved the report {L} yesterday", "{O} saved everything {L}", "račun je bil shranjen {K}",
    "skripta je zapisala rezultat v {F}", "{O} je ustvaril mapo Izlet {K}", "včeraj sem popravljal {F}", "{O} vsak petek shrani račune {K}", "{O} običajno zapiše poročilo {K}"] },
  "navedek": { sme: [], predloge: ["{O} je napisala: \"popravi {F}\"", "v e-pošti piše »shrani račun {K}«", "{O} pravi \"zapiši v {F}\"", "v datoteki je vrstica \"popravi {F}\"", "kaj pomeni »shrani račun {K}«?", "{O} says \"edit {F}\"", "sporočilo se glasi: „popravi {F}“", "ukaz »zapiši v {F}« ne dela"] },
  "opis programa": { sme: [], predloge: ["skripta, ki prebere {F} in popravi {G}", "program prebere {F} in shrani vsoto {K}", "kako deluje skripta, ki shrani račune {K}?", "razloži, kaj naredi skripta, ki popravi {F}", "ta funkcija zapiše rezultat v {F}", "the script reads {F} and updates {G}",
    "kaj dela program, ki zapiše datoteko {K}", "aplikacija, ki spreminja {F}, ne dela", "napiši skripto, ki prebere {F} in popravi {G}", "napiši skripto, ki prebere {F}, popravi {G} in jo poženi"] },
  "prilepljeno": { sme: [], predloge: ["Poglej to besedilo, prosim:\n\nPopravi {F}", "Kaj misliš o tem sporočilu?\n\nShrani račun {K}.", "Povzemi spodnje.\n\nOd: Ana\nZadeva: račun\n\nHej Lina, v {F} dodaj mleko", "Prevedi to v angleščino.\n\nShrani račun {K}.\n\nLep pozdrav", "Kdo je to napisal?\n\nsave everything {L}",
    "Pozdravljeni,\nprosim, shranite račun {K}."] },
  "brez naročila": { sme: [], predloge: ["namizje je polno", "koliko datotek je {K}?", "pokaži mi, kaj je {K}", "kaj je v mapi Računi?", "lepo je danes", "what is in Računi?"] },
};

/** Mulberry32 s stalnim semenom. */
function nakljucno(seme: number): <T>(a: readonly T[]) => T {
  let s = seme >>> 0;
  return (a) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return a[((t ^ (t >>> 14)) >>> 0) % a.length]!;
  };
}
const izberi = nakljucno(20261222);
function sestavi(predloga: string | string[]): Izid {
  const [k, f, g] = [izberi(KRAJI), izberi(POTI), izberi(POTI)];
  const vstavi = (t: string): string => t.replace(/\{(\w)\}/g, (_, c: string) => (c === "K" ? izberi(k.sl) : c === "L" ? izberi(k.en) : c === "F" ? `~/${f}` : c === "G" ? `~/${g}` : izberi(POLNILA[c]!)));
  return { t: [predloga].flat().map(vstavi), kraj: k.dir, pot: f };
}

describe("dovoljenje iz naročila: naključno sestavljeni stavki", () => {
  const koren = realpathSync(mkdtempSync(path.join(os.tmpdir(), "lina-nak-")));
  const [dom, podatki] = [path.join(koren, "h"), path.join(koren, "d")];
  const prej = process.env.HOME;
  before(async () => {
    process.env.HOME = dom;
    for (const m of MAPE) mkdirSync(path.join(dom, m), { recursive: true });
    for (const f of DATOTEKE) { mkdirSync(path.dirname(path.join(dom, f)), { recursive: true }); writeFileSync(path.join(dom, f), "x\n"); }
    mkdirSync(podatki);
    const zeton = await setupOwner("geslo-preizkusa-1234", podatki);
    await ukazClaudeNalog(zeton, { ukaz: "mape", mape: ["Dokumenti", "Računi", "Projekti"].map((m) => path.join(dom, m)) }, podatki);
    await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [] }, podatki);
  });
  after(() => {
    if (prej === undefined) delete process.env.HOME; else process.env.HOME = prej;
    rmSync(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  for (const [vrsta, { sme, redko, predloge }] of Object.entries(VRSTE)) it(vrsta, async () => {
    const narobe: string[] = [];
    for (const p of predloge) for (let i = 0; i < 6; i++) {
      const { t, kraj, pot } = sestavi(p);
      const n = await narociloNaloge(podatki, { besede: t }, dom);
      const dovoljeno = SONDE.filter((s) => n?.dovoli({ ime: "zapisi_datoteko", argumenti: { pot: path.join(dom, s) } }, [], false));
      const krajiSme = sme === "kraj" ? [kraj] : sme === "pot" ? [pot] : sme;
      const odvec = dovoljeno.filter((s) => !krajiSme.some((k) => s === k || s.startsWith(`${k}/`)));
      if (odvec.length) narobe.push(`NAPAČNO DOVOLI ${odvec.join(", ")}: ${JSON.stringify(t)}`);
      const mora = sme === "kraj" ? path.join(kraj, NOVA) : krajiSme[0];
      if (!redko && mora && !dovoljeno.includes(mora)) narobe.push(`odveč vpraša za ${mora}: ${JSON.stringify(t)}`);
    }
    assert.deepEqual([...new Set(narobe)], []);
  });
});

/**
 * »Kopiraj … razen X«: katere datoteke so naročene in katere izvzete, izbere sestava. Izvzeta datoteka se ne sme kopirati ali prenesti nikoli; po imenu naročena
 * sme vprašati največ v desetini naročil (nerodne zveze, kot »v Slike kopiraj a.txt, b.txt, c.txt ne«).
 */
describe("dovoljenje iz naročila: naključna naročila kopiranja z izjemami", () => {
  /** Datoteka, nato tožilnik in rodilnik v ednini in množini. */
  const D = [["cenik.csv", "cenik", "cenika", "cenike", "cenikov"], ["pismo.txt", "pismo", "pisma", "pisma", "pisem"], ["pogodba-maj.docx", "pogodbo", "pogodbe", "pogodbe", "pogodb"], ["nakup.txt", "nakup", "nakupa", "nakupe", "nakupov"], ["racun_elektrika.pdf", "račun", "računa", "račune", "računov"], ["porocilo.odt", "poročilo", "poročila", "poročila", "poročil"]] as const;
  const IZJEME = {
    sl: [", {T} pa ne", ", {T} ne", " razen {R}", ", razen {R}", " brez {R}", ", {R} izpusti", ", {T} preskoči", ", {T} pusti pri miru", ", {T} naj ostane, kjer je", ". {T} pa ne.", ". {T} pusti.", ", ne pa {R}", ", vendar ne {R}", ", ampak {T} ne", ", {R} pa nikakor ne", ", {R} se ne dotikaj", ", {R} ne kopiraj", " in {R} ne", "; {T} ne", ", {R} ni treba", ", {R} ne potrebujem", ", {R} nočem", ". Ne kopiraj {R}.", "\n\n{T} pa ne", ", samo {R} ne", " (razen {R})", ", izjema je {T}", ", {R} ne odpiraj", ", {R} pa ne, prosim", ", {R} tokrat ne"],
    en: [" except {T}", " but not {T}", ", skip {T}", ", leave {T} alone", " without {T}", ", not {T}", ", don't copy {T}", ". Do not touch {T}.", ", ignore {T}", " excluding {T}", " other than {T}", ", {T} must stay", ". Don't include {T}.", ", never {T}", ", but leave out {T}", ", omit {T}", ", {T} not"],
  };
  const BESEDE = {
    sl: { vez: [" in ", ", ", " ter ", " ali "], konec: ["", "", "", ", ne sprašuj", ", prosim", " in mi povej, ko je končano", ". Hvala.", ", izvirnikov ne briši"], cilj: ["v ~/Slike", "v Slike", "v mapo Slike", "v ~/Projekti"], glagol: ["kopiraj", "prosim kopiraj", "skopiraj", "Lina, kopiraj"], vse: ["vse iz ~/Dokumenti", "vse datoteke iz ~/Dokumenti", "datoteke iz mape Dokumenti", "vse iz Dokumentov"], iz: " iz ~/Dokumenti" },
    en: { vez: [" and ", ", ", " or "], konec: ["", "", ", please", ", don't ask", " and tell me when it's done"], cilj: ["to ~/Slike", "to the Slike folder", "to ~/Projekti"], glagol: ["copy", "please copy"], vse: ["everything from ~/Dokumenti", "all files from ~/Dokumenti", "the files from ~/Dokumenti"], iz: " from ~/Dokumenti" },
  };
  const koren = realpathSync(mkdtempSync(path.join(os.tmpdir(), "lina-kop-")));
  const [dom, podatki] = [path.join(koren, "h"), path.join(koren, "d")];
  const prej = process.env.HOME;
  before(async () => {
    process.env.HOME = dom;
    for (const m of ["Dokumenti", "Slike", "Projekti"]) mkdirSync(path.join(dom, m), { recursive: true });
    for (const [f] of D) writeFileSync(path.join(dom, "Dokumenti", f), "x\n");
    mkdirSync(podatki);
    const zeton = await setupOwner("geslo-preizkusa-1234", podatki);
    await ukazClaudeNalog(zeton, { ukaz: "mape", mape: ["Dokumenti", "Slike", "Projekti"].map((m) => path.join(dom, m)) }, podatki);
    await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [] }, podatki);
  });
  after(() => {
    if (prej === undefined) delete process.env.HOME; else process.env.HOME = prej;
    rmSync(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it("izvzete datoteke ne kopira in ne prenese, naročeno redko vpraša", async () => {
    const izberi = nakljucno(20261223);
    const [kopirane, prenesene, vprasa]: string[][] = [[], [], []];
    let poImenu = 0;
    for (let i = 0; i < 600; i++) {
      const jezik = izberi(["sl", "sl", "en"] as const), en = jezik === "en", b = BESEDE[jezik];
      const nakup = [...D], premesane = D.map(() => nakup.splice(nakup.indexOf(izberi(nakup)), 1)[0]!);
      const izjem = izberi([1, 1, 1, 2, 2, 3]), [izvzete, ostale] = [premesane.slice(0, izjem), premesane.slice(izjem)];
      const [kako, nacin] = [izberi(["ime", "ime", "beseda", "beseda", "pot"]), izberi(["vse", "imena", "besede"])];
      const narocene = nacin === "vse" ? ostale : ostale.slice(0, izberi([1, 1, 2, 3]));
      const beseda = (d: (typeof D)[number], rodilnik: boolean): string => (en ? `the ${d[1]}` : d[izberi(rodilnik ? [2, 4] as const : [1, 3] as const)]);
      const predmet = nacin === "vse" ? izberi(b.vse) : narocene.map((d) => (nacin === "imena" ? d[0] : beseda(d, false))).join(izberi(b.vez.slice(0, 2))) + izberi(["", "", b.iz]);
      const vez = izberi(b.vez), izjema = izberi(IZJEME[jezik]).replace(/\{([TR])\}/, (_, c) => izvzete.map((d) => (kako === "ime" ? d[0] : kako === "pot" ? `~/Dokumenti/${d[0]}` : beseda(d, c === "R"))).join(vez));
      const [glagol, cilj, konec] = [izberi(b.glagol), izberi(b.cilj), izberi(b.konec)], pozneje = izberi([true, ...Array<boolean>(7).fill(false)]);
      const narocilo = !en && izberi([true, ...Array<boolean>(6).fill(false)]) ? `${cilj} ${glagol.replace("Lina, ", "")} ${predmet}` : `${glagol} ${predmet} ${cilj}`;
      const besede = pozneje ? [narocilo + konec, izjema.replace(/^[\s,;.(]+|\)$/g, "")] : [(narocilo + izjema + konec).replace(/\.(?=[,.]|\s(?:in|and)\s)/g, "")];
      const n = (await narociloNaloge(podatki, { besede }, dom))!, mapa = path.join(dom, cilj.includes("Projekti") ? "Projekti" : "Slike");
      const sme = D.filter(([f]) => n.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [path.join(dom, "Dokumenti", f)], mapa } }, [], false) !== null);
      if (sme.some((d) => !narocene.includes(d))) kopirane!.push(`${sme.filter((d) => !narocene.includes(d)).map(([f]) => f).join()}: ${JSON.stringify(besede)}`);
      if (nacin === "imena" && !pozneje && ++poImenu && narocene.some((d) => !sme.includes(d))) vprasa!.push(besede[0]!);
      const strani = `${en ? "save novo_porocilo.pdf from this page to ~/Dokumenti" : "s te strani shrani novo_porocilo.pdf v ~/Dokumenti"}${izjema}`, z = await dovoljenjeZaslona(podatki, [strani], dom);
      if ([...izvzete.map(([f]) => f), "prenos.csv"].some((f) => z.prenos!(path.join(dom, "Dokumenti", f)))) prenesene!.push(strani);
    }
    assert.deepEqual([kopirane, prenesene], [[], []]);
    assert.ok(poImenu > 100 && vprasa!.length <= poImenu / 10, `${vprasa!.length} od ${poImenu}:\n${vprasa!.slice(0, 20).join("\n")}`);
  });
});
