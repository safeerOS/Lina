/**
 * Razumevanje rutin (0.2.64): rocno zapisani stavki (rutina-stavki-0264.json, izidi zapisani pred kodo) in nakljucni sestavljalec
 * dan x ura x zapis x vsebina x vrstni red z neodvisno resnico: izid pove sestava stavka, besede in tabele so tu napisane posebej.
 * Merilo: 0 tihih napak (napacen ali izmisljen urnik), 0 spregledanih prosenj za ponavljanje (te bi stekle enkrat), odvecna vprasanja <= 2 %.
 * Vecji tek: LINA_STAVKOV=200000 LINA_SEME=7 node --test src/lib/lina/rutina-stavki-0264.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { razberiUrnikIzOpisa } from "./n8n.ts";
import { urnikRutine } from "./openbot/routine-planner.ts";
import { omenjaPonavljanje } from "./ponavljanje.ts";

/** »7:00«, »del 7:00« (delovniki), »d1 7:00« (dan v tednu, 0 = nedelja), »int30«, »?« vprasanje, »?0« vprasanje, KAJ naj se ponavlja, »-« ni rutina. */
const izid = (stavek: string): string => {
  const u = urnikRutine(stavek);
  if (u === null) return "-";
  if (typeof u === "string") return u === "nejasno" ? "?" : "?0";
  if (u.vrsta === "interval") return `int${u.minut}`;
  return `${u.samoDelovniki ? "del " : u.danVTednu === undefined ? "" : `d${u.danVTednu} `}${u.ura}:${String(u.minuta).padStart(2, "0")}`;
};
type Napake = { tiho: string[]; enkrat: string[]; odvec: string[]; jasnih: number };
function primerjaj(pari: Iterable<readonly [string, string, ...unknown[]]>): Napake {
  const n: Napake = { tiho: [], enkrat: [], odvec: [], jasnih: 0 };
  for (const [stavek, prav] of pari) {
    if (!prav.startsWith("?")) n.jasnih++;
    const dobil = izid(stavek);
    if (dobil === prav) continue; // »?0« namesto »?« je napaka: drug pregled je tu nasel skrito izvedbo brez vprasanja
    (dobil === "-" ? n.enkrat : dobil.startsWith("?") ? n.odvec : n.tiho).push(`${stavek} | prav ${prav}, dobil ${dobil}`);
  }
  return n;
}
const preveri = (n: Napake, najvecOdvec: number): void => {
  const prevec = n.odvec.length > n.jasnih * najvecOdvec;
  if (!n.tiho.length && !n.enkrat.length && !prevec) return;
  const izpis = (ime: string, v: string[]): string => `${ime}: ${v.length}\n${v.slice(0, 25).map((x) => `  ${x}`).join("\n")}`;
  assert.fail([izpis("tiho napacen urnik", n.tiho), izpis("neprepoznana prosnja za ponavljanje", n.enkrat), izpis(`odvecna vprasanja (jasnih ${n.jasnih})`, n.odvec)].join("\n"));
};

describe("rocno zapisani stavki", () => {
  const nabor = JSON.parse(readFileSync(new URL("./rutina-stavki-0264.json", import.meta.url), "utf8")) as Record<string, [string, string, string?][]>;
  const skupine = Object.entries(nabor).filter(([k]) => k !== "opis");
  it("nabor je dovolj velik in brez podvojenih stavkov", () => {
    const st = (jezik: string) => skupine.filter(([k]) => k.endsWith(jezik)).flatMap(([, v]) => v.map((x) => x[0]));
    assert.ok(st("sl").length >= 300 && st("en").length >= 80);
    const vsi = [...st("sl"), ...st("en")];
    assert.equal(new Set(vsi).size, vsi.length);
  });
  for (const [ime, stavki] of skupine) it(`${ime}: ${stavki.length} stavkov`, () => preveri(primerjaj(stavki), ime.startsWith("neodvisni") ? 0.03 : 0));
  it("mreza pod razclenjevalnikom: ponavljanje je omenjeno v vsaj 99 % prosenj, v navadnih nalogah ne", () => {
    const prosnje = skupine.flatMap(([, v]) => v).filter(([, prav]) => prav !== "-").map(([s]) => s);
    const brez = prosnje.filter((s) => !omenjaPonavljanje(s));
    assert.ok(brez.length <= prosnje.length * 0.01, brez.join("\n"));
    assert.deepEqual(["keep my Downloads folder clean", "alert me when the price of gas drops", "javi mi, ko pade cena bencina", "vsako plačo odloži 10 %", "every audit place an order"].filter((s) => !omenjaPonavljanje(s)), []);
    const navadne = ["preveri pošto", "naredi kopijo in mi povej, ko bo končana", "run the tests and tell me when they are done", "naredi mapo za vsak račun", "preimenuj vsako datoteko v ~/Slike", "opomni me jutri ob 9h", "napiši skripto za varnostno kopijo", "odpri dnevnik napak", "rename each file in the folder", "check every invoice", "clean up my desktop"];
    assert.deepEqual(navadne.filter(omenjaPonavljanje), []);
  });
});

// ------------------------------------------------------------------ zgradba x ponavljanje
describe("zaprti svet: vsaka zgradba stavka z vsakim izrazom ponavljanja", () => {
  const z = JSON.parse(readFileSync(new URL("./rutina-zgradbe-0264.json", import.meta.url), "utf8")) as Record<string, string[]>;
  const JEZIKA = {
    sl: { cas: ["vsak dan ob 7h", "vsak večer", "vsak petek", "redno"], ukazi: ["X preveri pošto", "preveri pošto X", "Lina, X mi pošlji vreme", "želim, da X preveriš pošto", "lahko X preveriš pošto?"],
      prvi: ["vsak dan ob 7h preveri pošto", "preveri pošto vsak dan ob 7h", "vsake pol ure preveri strežnik"], vezniki: [" in ", ", ", " ter ", ", nato ", ", potem pa ", ". "], drugi: "ugasni luč",
      urniki: { "vsak dan ob 7h": "7:00", "ob petkih ob 15h": "d5 15:00", "vsako uro": "int60", "vsak ponedeljek": "d1 9:00", "vsak večer": "?", "vsak mesec": "?", "redno": "?" } },
    en: { cas: ["every day at 7", "every night", "every Friday", "regularly"], ukazi: ["X check my email", "check my email X", "Lina, X send me the weather", "I want you to check my email X", "can you check my email X?"],
      prvi: ["every day at 7 check my mail", "check my mail every day at 7", "every half hour check the server"], vezniki: [" and ", ", ", " and then ", ", then ", ". "], drugi: "turn off the light",
      urniki: { "every day at 7": "7:00", "on Fridays at 3 pm": "d5 15:00", "every hour": "int60", "every Monday": "d1 9:00", "every night": "?", "every month": "?", "regularly": "?" } },
  };
  const vstavi = (okvir: string, x: string): string => okvir.replace("X", okvir.endsWith("X") ? x.replace(/,$/, "") : x);
  for (const [j, { cas, ukazi, prvi, vezniki, drugi, urniki }] of Object.entries(JEZIKA)) {
    it(`${j}: predmet z »vsak« (»naredi kopijo vsake mape vsak večer«) urnika ne skrije in ne spremeni`, () => {
      const vsi = z[`vsak_predmet_${j}`]!.flatMap((x) => Object.entries(urniki).flatMap(([c, prav]) => [`${x} ${c}`, `${c} ${x}`].map((s) => [s, izid(s), prav] as const)));
      assert.ok(vsi.length >= 280);
      assert.deepEqual(vsi.filter(([, dobil, prav]) => dobil !== prav && dobil !== "?"), []);
      assert.ok(vsi.filter(([, dobil, prav]) => dobil !== prav).length <= vsi.length * 0.06); // »vsak nov mail« je vprasanje tudi ob jasnem urniku
    });
    it(`${j}: drugi ukaz s svojim casom je vprasanje, ne urnik prvega za oba`, () => {
      const vsi = prvi.flatMap((u) => vezniki.flatMap((v) => z[`drugi_cas_${j}`]!.map((c) => `${u}${v}${v === ". " ? c[0]!.toUpperCase() + c.slice(1) : c} ${drugi}`)));
      assert.ok(vsi.length > 380);
      assert.deepEqual(vsi.filter((s) => !izid(s).startsWith("?")), []);
    });
    const stavki = (okviri: readonly string[], izrazi: readonly string[]): string[] => okviri.flatMap((o) => izrazi.map((x) => vstavi(o, x)));
    it(`${j}: prosnja v kateri koli zgradbi ni nikoli enkratna izvedba`, () => {
      const vsi = stavki(z[`prosnje_${j}`]!, cas);
      assert.ok(vsi.length > 600);
      assert.deepEqual(vsi.filter((s) => izid(s) === "-"), []);
    });
    it(`${j}: vsak izraz ponavljanja v petih zgradbah ukaza je urnik ali vprasanje`, () => {
      const vsi = stavki(ukazi, z[`ponavljanja_${j}`]!);
      assert.ok(vsi.length > 1300);
      assert.deepEqual(vsi.filter((s) => izid(s) === "-"), []);
    });
    it(`${j}: pripoved ne postane urnik, vprasanj najvec 8 %`, () => {
      const vsi = stavki(z[`pripovedi_${j}`]!, cas);
      assert.deepEqual(vsi.filter((s) => !/^[-?]/.test(izid(s))), []);
      const vprasanja = vsi.filter((s) => izid(s) !== "-");
      assert.ok(vprasanja.length <= vsi.length * 0.08, vprasanja.join("\n"));
    });
  }
});

// ------------------------------------------------------------------ nakljucni sestavljalec
/** Mulberry32: stalno seme, isti stavki v vsakem teku. */
function nakljucje(seme: number): () => number {
  let a = seme >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Del = [besedilo: string, izid: string];
const DNI_SL: Del[] = [
  ["vsak dan", ""], ["vsak dan", ""], ["vsak dan", ""], ["vsakodnevno", ""], ["enkrat na dan", ""], ["vsak delovnik", "del "], ["vsak delovni dan", "del "], ["ob delavnikih", "del "], ["od ponedeljka do petka", "del "],
  ["vsak dan od ponedeljka do petka", "del "], ["vsak ponedeljek", "d1 "], ["vsak torek", "d2 "], ["vsako sredo", "d3 "], ["vsak četrtek", "d4 "], ["vsak petek", "d5 "], ["vsako soboto", "d6 "], ["vsako nedeljo", "d0 "],
  ["ob ponedeljkih", "d1 "], ["ob petkih", "d5 "], ["ob nedeljah", "d0 "], ["vsak teden v sredo", "d3 "], ["enkrat na teden v soboto", "d6 "], ["vsakega četrtka", "d4 "],
];
const DNI_NEJASNI_SL = ["vsak teden", "vsak mesec", "vsak drugi dan", "vsak torek in petek", "ob ponedeljkih in sredah", "vsak vikend", "ob vikendih", "vsak dan razen nedelje", "vsak dan razen ob praznikih", "dvakrat na dan", "trikrat na teden", "vsaka dva tedna",
  "vsak prvi ponedeljek v mesecu", "vsakega 15. v mesecu", "od torka do petka", "vsako soboto in nedeljo", "vsak dan do konca meseca", "vsak dan do petka", "od jutri naprej vsak dan", "ta teden vsak dan",
  "vsak dan med počitnicami", "poleti vsak dan", "vsak dan v decembru", "vsak dan do konca leta", "vsak dan do 15. januarja", "vsako soboto in praznik", "ob nedeljah in praznikih", "vsak dan prihodnji teden", "od marca naprej vsak dan", "vsak dan v zimskem času do pomladi"];
const MESTNIK = ["", "enih", "dveh", "treh", "štirih", "petih", "šestih", "sedmih", "osmih", "devetih", "desetih", "enajstih", "dvanajstih", "trinajstih", "štirinajstih", "petnajstih", "šestnajstih", "sedemnajstih", "osemnajstih", "devetnajstih", "dvajsetih", "enaindvajsetih", "dvaindvajsetih", "triindvajsetih"];
const VRSTILNI = ["", "prvi", "drugi", "tretji", "četrti", "peti", "šesti", "sedmi", "osmi", "deveti", "deseti", "enajsti", "dvanajsti"];
const TOZILNIK = ["", "ena", "dve", "tri", "štiri", "pet", "šest", "sedem", "osem", "devet", "deset", "enajst", "dvanajst"];
const dve = (n: number): string => String(n).padStart(2, "0");
const vDelu = (h: number): string => (h < 4 ? "ponoči" : h < 11 ? "zjutraj" : h < 12 ? "dopoldne" : h < 18 ? "popoldne" : "zvečer");
/** Zapisi ure h:m; beseda pomeni, da je ura 1-5 brez dela dneva dvoumna (vprasanje). */
function zapisiUreSl(h: number, m: number): { t: string; beseda?: boolean }[] {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const del = vDelu(h);
  const z: { t: string; beseda?: boolean }[] = [{ t: `ob ${h}.${dve(m)}` }, { t: `ob ${h}:${dve(m)}` }, { t: `ob ${dve(h)}:${dve(m)}` }, { t: `ob ${h}.${dve(m)} uri` }, { t: `ob ${h}h${dve(m)}` }, { t: `točno ob ${h}:${dve(m)}` }];
  if (h !== 0 && h !== 12) z.push({ t: `ob ${h12}.${dve(m)} ${del}` }, { t: `${del} ob ${h12}.${dve(m)}` });
  if (m === 0) {
    z.push({ t: `ob ${h}h` }, { t: `ob ${h}h` }, { t: `ob ${h} h` }, { t: `ob ${h}. uri` }, { t: `ob ${h}ih` }, { t: `okoli ${h}h` });
    if (h > 0) z.push({ t: `ob ${h}` }, { t: `ob ${MESTNIK[h]}`, beseda: true });
    if (h !== 0 && h !== 12) z.push({ t: `ob ${MESTNIK[h12]} ${del}` }, { t: `${del} ob ${h12}h` }, { t: `ob ${VRSTILNI[h12]} uri ${del}` });
    if (h === 12) z.push({ t: "opoldne" });
    if (h === 0) z.push({ t: "opolnoči" }, { t: "ob polnoči" }, { t: "ob 12h ponoči" });
  }
  const nasl = h12 === 12 ? 1 : h12 + 1;
  // »pol osmih« = 7.30; brez dela dneva samo dopoldanska polovica (ob 19.30 bi bilo »pol osmih zvečer«)
  const brez = h >= 1 && h <= 12;
  if (m === 30) {
    if (brez) z.push({ t: `ob pol ${MESTNIK[nasl]}`, beseda: true }, { t: `ob ${MESTNIK[h12]} in pol`, beseda: true });
    if (h !== 0 && h !== 12) z.push({ t: `ob pol ${MESTNIK[nasl]} ${del}` });
  }
  if (m === 15 && brez) z.push({ t: `ob četrt na ${TOZILNIK[nasl]}`, beseda: true }, { t: `ob ${MESTNIK[h12]} in petnajst minut`, beseda: true });
  if (m === 45 && brez) z.push({ t: `ob tričetrt na ${TOZILNIK[nasl]}`, beseda: true });
  return z;
}
const URE_NEJASNE_SL = ["ob 7h in ob 19h", "ob 8 in 20", "ob 8h ali 9h", "med 7h in 9h", "od 8h do 16h", "zjutraj", "zvečer", "po kosilu", "pred spanjem", "do 17h", "po 18h", "ob 25h", "zjutraj in zvečer", "ob 7h, 12h in 17h", "ob 7h zjutraj in ob 7h zvečer", "ob 19 zjutraj", "v delovnem času", "v jutranjih urah", "v poznih večernih urah", "proti večeru", "podnevi", "med odmorom", "v času kosila", "sredi dneva", "ob istem času", "izven uradnih ur"];
/** Omejitev za popolnim urnikom: urnik je ne zmore, zato vprasanje. */
const OMEJITVE_SL = [", a ne ob praznikih", " do konca leta", ", razen ob nedeljah", " še dva tedna", " do petka", ", dokler se ne vrnem", " med počitnicami", ", ampak samo pozimi", " do 1. marca", ", ne pa med vikendom", ", začenši z jutrišnjim dnem", " naslednjih 10 dni", ", če ni praznik",
  ". Ob vikendih ne", ". Ob 8h pa preberi novice", ". Samo do petka", ". Vsak petek ob 9.07", "\nrazen ob nedeljah", ", vikendi so prosti", ", mimo nedelj", " dva tedna", " mesec dni", " do izpita", ", pol ure prej", " in čez uro ponovno", " in še enkrat", " 2-krat", " ves december", " v zimskem času", ". V petek grem na dopust"];
/** Vsebina za popolnim urnikom: izida ne spremeni. */
const DODATKI_SL = [" za prejšnji teden", " iz zadnjih 24 ur", " od včeraj", " na največ 5 straneh", " za Ano", " v mapi Prejeto", " na strežniku", " v zadnjem času", " po datumu", " v angleščini", " v enem odstavku", " iz prejšnjega meseca", ", če je kaj novega", ", ki so prišli čez noč", " in mi pošlji povzetek", " (glej mapo Računi)", " za račun 12,50 EUR",
  ". Hvala", ". Poročilo naj bo kratko", ". Račune shrani v mapo Računi", "\nnajprej novejše", ", hvala", ". To je zame pomembno", ". Včeraj tega nisi naredila", " po 3 dneh", ". Če česa ne najdeš, povej"];
/** Narocila; pod: v odvisnem stavku je ura, ki ob manjkajoci uri urnika pomeni vprasanje. */
const NAROCILA_SL: { t: string; pod?: boolean }[] = [
  ...["preveri pošto", "preglej mapo Prejeto", "pošlji ekipi povzetek", "zbriši začasne datoteke", "arhiviraj račune", "sinhroniziraj mapo Slike", "mi povej vreme", "mi preberi novice", "ustvari kopijo mape Dokumenti", "posodobi programe", "naredi varnostno kopijo", "zaženi teste",
    "preveri, ali stran deluje", "povej, koliko je novih naročil", "preštej nove račune", "javi, če je kaj narobe", "ugasni luči", "vklopi ogrevanje", "zalij rože", "odgovori na nova sporočila", "preveri račun za 9.50 EUR", "preveri 3 mape in 2 datoteki", "zbriši datoteke, starejše od 30 dni",
    "povzemi pošto zadnjih 24 ur", "pripravi poročilo za prejšnji teden", "pripravi seznam opravil za jutri", "preveri različico 0.2.64", "preberi datoteko vsak-dan.txt", "preglej ~/Dokumenti/2026/porocilo.md", "pošlji Ani sporočilo »dobro jutro«", "naj Lina preveri strežnik",
    "preveri pošto in koledar", "preveri pošto, koledar in vreme", "preglej mapo, kjer so računi", "preveri ceno goriva in jo zapiši v tabelo", "pripravi tedensko poročilo", "preimenuj nove slike", "preveri, kdo je pisal", "naloži nove posnetke na strežnik", "preveri, če je na disku dovolj prostora"].map((t) => ({ t })),
  { t: "preveri, ali je sestanek ob 10h", pod: true }, { t: "poglej, kaj imam v koledarju ob 14.30", pod: true }, { t: "povej, kateri vlak pelje ob 6:45", pod: true },
];
const INTERVALI_SL: Del[] = [["vsakih 5 minut", "int5"], ["vsakih 15 minut", "int15"], ["vsakih 30 min", "int30"], ["vsake pol ure", "int30"], ["vsako uro", "int60"], ["vsaki dve uri", "int120"], ["vsake 3 ure", "int180"], ["vsakih šest ur", "int360"], ["vsakih 12 ur", "int720"], ["na vsakih 20 minut", "int20"],
  ["enkrat na uro", "int60"], ["vsako minuto", "?"], ["vsaki 2 minuti", "?"], ["vsakih 48 ur", "?"], ["vsako uro med 8h in 16h", "?"], ["vsakih 30 minut od 8h do 18h", "?"], ["vsako uro v delovnem času", "?"], ["vsakih 10 minut podnevi", "?"], ["v intervalih po 10 minut", "?"], ["v razmaku dveh ur", "?"]];
/** Povedi, v katerih je isti cas del pripovedi, vprasanja ali vsebine. »%« je cas. */
const NI_SL = ["zakaj % pade internet?", "naredi skripto, ki % pošlje mail", "napiši program, ki % preveri disk", "povej mi, kdo me % kliče", "% imam sestanek", "% grem na trening", "% sem v službi", "preglej mapo, kjer % pristanejo računi", "moja žena % igra tenis", "kdo % odpira trgovino?", "napiši Ani, da % pijem kavo",
  "koliko klicev dobim %?", "strežnik se % sam zažene", "prevedi v angleščino: % preveri pošto", "ali % dežuje?", "poišči datoteke, ki se % spremenijo", "sporoči Marku, naj % pokliče stranko", "nehaj % pošiljati poročila", "izbriši rutino % preveri pošto"];
/** Isto dejanje v velelniku, 2. in 3. osebi: vljudne prosnje in deljeni zapisi (»§« je cas, »¤« cas z veliko zacetnico). */
const GLAGOLI_SL = [["preveri", "preveriš", "preveri"], ["pošlji", "pošlješ", "pošlje"], ["preglej", "pregledaš", "pregleda"], ["pripravi", "pripraviš", "pripravi"], ["povzemi", "povzameš", "povzame"], ["zaženi", "zaženeš", "zažene"], ["arhiviraj", "arhiviraš", "arhivira"], ["posodobi", "posodobiš", "posodobi"]] as const;
const PREDMETI_SL = ["pošto", "nove račune", "seznam opravil", "mapo Prejeto", "povzetek novic", "varnostno kopijo"];
const OKVIRI_SL = ["želim, da § {2} {p}", "rad bi, da § {2} {p}", "ali mi lahko § {2} {p}?", "lahko § {2} {p}?", "a mi § {2} {p}, prosim?", "poskrbi, da se § {3} {p}", "{V} {p}. ¤.", "¤: {1} {p}", "¤ - {1} {p}", "ustvari rutino: § {1} {p}", "dodaj rutino, ki § {3} {p}",
  "nastavi rutino, da § {2} {p}", "{1} {p} (§)", "{1} {p}, in sicer §", "{1} {p} - §", "zanima me, če mi lahko § {2} {p}", "{1} mi {p} §", "potrebujem, da § {2} {p}", "naj Lina § {3} {p}", "§ mi {1} {p}, hvala", "živjo, § {1} {p} in mi javi", "ko utegneš, si zapomni: § {1} {p}"];
const UVOD_SL = ["", "", "", "Lina, ", "prosim ", "Lina prosim ", "hej Lina, ", "nova naloga: "];
/** Zaprti svet: ponavljanje brez berljivega urnika je vedno vprasanje, nikoli enkratna izvedba. */
const PONAVLJANJA_SL = ["zjutraj in zvečer", "dopoldne in popoldne", "ob prijavi", "ob zagonu računalnika", "ob vklopu računalnika", "ob izklopu računalnika", "odslej", "od zdaj naprej", "od danes naprej", "od jutri dalje", "vsako izmeno", "vsak šiht", "vsako sezono", "vsako trimesečje", "vsak odmor", "vsako polno luno",
  "vsako pomlad", "vsako dekado", "vsak semester", "vsako žetev", "po vsakem sestanku", "ob vsaki spremembi", "vsakih nekaj ur", "vsakič po kosilu", "sedemkrat na dan", "nekajkrat na teden", "desetkrat dnevno", "večkrat na uro", "iz dneva v dan", "teden za tednom", "vsake toliko časa", "od časa do časa", "redno", "občasno",
  "vsako drugo uro", "sleherni teden", "vsakokrat po malici", "enkrat na mesec", "ob polni uri", "vsako uro ali dve", "na vsake kvatre",
  "znova in znova", "ciklično", "v rednih razmikih", "ob koncu vsakega tedna", "na začetku vsakega meseca", "pred vsakim spanjem", "med vsakim sestankom", "poslej", "dvotedensko", "vsakoletno", "od ponedeljka naprej", "od marca dalje", "tri dni v tednu", "vsakega petega v mesecu", "ob isti uri", "nekajkrat na dan",
  "vsaki dve do tri ure", "večer za večerom", "kar se da pogosto", "v tedenskem ritmu", "na nekaj ur", "vedno zjutraj", "začenši z jutrišnjim dnem", "ob prihodu domov vedno", "zvečer vedno"];
/** Trajna raba (»ves dan preveri«) je ponavljanje, razen ob glagolu stanja (»ves dan vklopi ogrevanje«). */
const TRAJNO_SL = ["ves dan", "noč in dan", "podnevi in ponoči", "24 ur na dan", "neprekinjeno", "stalno", "do nadaljnjega", "do preklica"];
const TRAJNO_EN = ["all day long", "day and night", "around the clock", "24 hours a day", "until further notice", "nonstop"];
const PONAVLJANJA_EN = ["in the morning and in the evening", "on login", "at startup", "on every login", "from now on", "from today on", "going forward", "every shift", "every season", "every sunrise", "every so often", "now and then", "every now and then", "from time to time", "once in a while", "several times a day", "ten times a week", "day after day",
  "after every meeting", "every few hours", "regularly", "occasionally", "every quarter", "every fortnight", "over and over", "on the hour", "half-hourly", "often", "as often as possible", "starting tomorrow", "from Monday on", "at the end of every week", "at the start of each month", "mornings and evenings", "every hour or two",
  "three days a week", "on the 1st of every month", "biweekly", "anytime I log in", "always in the evening"];
/** Nedolzne rabe istih besed: »vsak« ob stvari, pridevnik ob porocilu, napaka ob zagonu, navodilo za slog. »#« je stvar, »@« stvar zenskega spola. */
const STVARI_M = ["račun", "dokument", "posnetek", "odstavek", "zvezek", "izdelek", "prispevek", "podpis", "članek", "recept", "odgovor", "zavihek", "modul", "list", "načrt", "popravek", "kazalnik", "stik", "predlog", "zapis"];
const STVARI_Z = ["datoteko", "sliko", "vrstico", "stran", "napako", "povezavo", "ploščo", "tabelo", "funkcijo", "besedo", "pesem", "skladbo", "aplikacijo", "knjigo", "številko", "celico", "karto", "črko", "fakturo", "beležko"];
const NEDOLZNO_SL = ["preveri vsak #", "odpri vsako @", "natisni vsak # v mapi Prejeto", "prevedi vsako @ v angleščino", "za vsak # naredi svojo mapo", "za vsako @ napiši povzetek", "vsako @ shrani posebej", "vsak # preglej in mi povej, kaj manjka", "vsako @ preimenuj", "pripravi tabelo za vsak #", "naredi pregled stroškov za vsak mesec", "preberi tedensko poročilo", "pošlji Ani mesečno poročilo",
  "popravi napako ob zagonu", "dodaj obvestilo ob prijavi", "povej, kakšno bo vreme zjutraj in zvečer", "odslej odgovarjaj krajše", "od zdaj naprej mi piši v angleščini", "vsakemu kupcu pošlji #", "naredi kopijo vsake mape", "ob zagonu se pokaže napaka", "primerjaj vse cene in vsako @ označi", "za vsak slučaj shrani #", "preveri # in vsako @ v njem"];

const DNI_EN: Del[] = [["every day", ""], ["every day", ""], ["daily", ""], ["once a day", ""], ["every weekday", "del "], ["on weekdays", "del "], ["Monday to Friday", "del "], ["every Monday", "d1 "], ["every Friday", "d5 "], ["on Sundays", "d0 "], ["every Wednesday", "d3 "], ["once a week on Tuesday", "d2 "]];
const DNI_NEJASNI_EN = ["every week", "every month", "every other day", "every Monday and Thursday", "twice a day", "on weekends", "every day except Sundays", "every 2 weeks", "every day until Friday"];
const STEVILA_EN = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
function zapisiUreEn(h: number, m: number): { t: string; beseda?: boolean }[] {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const pol = h < 12 ? "am" : "pm";
  const z: { t: string; beseda?: boolean }[] = [{ t: `at ${h12}:${dve(m)} ${pol}` }, { t: `at ${h12}:${dve(m)}${pol}` }, { t: `at ${h}:${dve(m)}` }];
  if (m === 0) z.push({ t: `at ${h12} ${pol}` }, { t: `at ${h12}${pol}` }, ...(h >= 1 && h <= 11 ? [{ t: `at ${h12} in the morning` }] : []), ...(h >= 1 && h <= 12 ? [{ t: `at ${STEVILA_EN[h]}`, beseda: true }, { t: `at ${h12} o'clock` }] : []), ...(h === 12 ? [{ t: "at noon" }] : []), ...(h === 0 ? [{ t: "at midnight" }] : []));
  if (m === 30 && h >= 1 && h <= 12) z.push({ t: `at half past ${STEVILA_EN[h]}`, beseda: true }, { t: `at half past ${h}` });
  return z;
}
const URE_NEJASNE_EN = ["at 7 and 19", "at 8 am and 8 pm", "between 8 and 16", "in the morning", "after lunch", "until 5 pm", "at 25", "at 7 or 8", "during business hours", "in the early morning hours", "at the same time"];
const OMEJITVE_EN = [", but not on holidays", " until the end of the year", " except on Sundays", " for two more weeks", " until Friday", " during the summer", " from March on", " for the next 10 days", " unless it is a holiday"];
const DODATKI_EN = [" from last week", " for Ana", " in the Downloads folder", " on the server", " by date", " in one paragraph", " if there is anything new", " and send me a summary"];
const NAROCILA_EN = ["check my inbox", "send me the news", "back up my documents", "read me the headlines", "delete files older than 30 days", "summarize the mail from the last 24 hours", "archive the invoices", "check if the site is up", "tell me the weather", "update the report", "clean the downloads folder", "check the invoice for $9.50"].map((t) => ({ t }));
const INTERVALI_EN: Del[] = [["every 15 minutes", "int15"], ["every 30 mins", "int30"], ["every hour", "int60"], ["hourly", "int60"], ["every two hours", "int120"], ["every half hour", "int30"], ["every minute", "?"], ["every 48 hours", "?"], ["every hour between 8 and 16", "?"], ["every hour during office hours", "?"], ["at regular intervals", "?"]];
const NI_EN = ["why does the server crash %?", "write a script that sends an email %", "tell me who calls me %", "% I have a meeting", "my wife plays tennis %", "check the folder where invoices arrive %", "write to Ana that I drink coffee %", "stop sending me reports %"];
const UVOD_EN = ["", "", "please ", "Lina, "];
const STVARI_EN = ["invoice", "file", "photo", "paragraph", "tab", "column", "recipe", "chapter", "ticket", "branch", "bug", "slide", "contact", "draft", "link", "row", "receipt", "playlist"];
const NEDOLZNO_EN = ["check every #", "open each # in the folder", "for every # write a summary", "rename each #", "translate every # into German", "send every customer the #", "read the weekly report", "fix the crash on startup", "from now on answer in Slovenian", "make a cost table for every month", "tell me what the weather is in the morning and in the evening", "summarize each # separately"];

function* sestavi(n: number, seme: number): Generator<[string, string]> {
  const r = nakljucje(seme);
  const iz = <T>(v: readonly T[]): T => v[Math.floor(r() * v.length)]!;
  for (let i = 0; i < n; i++) {
    const en = r() < 0.2;
    const x = r();
    const uvod = iz(en ? UVOD_EN : UVOD_SL);
    const h = Math.floor(r() * 24);
    const m = iz([0, 0, 0, 30, 30, 15, 45, 5]);
    const zapis = iz(en ? zapisiUreEn(h, m) : zapisiUreSl(h, m));
    const cas = (d: Del): Del => [`${d[0]} ${zapis.t}`, zapis.beseda && h >= 1 && h <= 5 ? "?" : `${d[1]}${h}:${dve(m)}`];
    const dan = iz(en ? DNI_EN : DNI_SL);
    const nar = iz<{ t: string; pod?: boolean }>(en ? NAROCILA_EN : NAROCILA_SL);
    let s: string;
    let prav: string;
    const y = r();
    if (y < 0.1) {
      // zaprti svet: beseda ponavljanja brez urnika (vprasanje) ali njena nedolzna raba (nic)
      const trajno = r() < 0.12;
      const t = iz(trajno ? (en ? TRAJNO_EN : TRAJNO_SL) : en ? PONAVLJANJA_EN : PONAVLJANJA_SL);
      if (trajno && /ugasni|vklopi/.test(nar.t)) continue;
      if (/^od (?:ponedeljka|marca)/.test(t) && /preštej/.test(nar.t)) continue; // »preštej račune od ponedeljka naprej«: lahko obdobje podatkov
      const kdaj = r() < 0.3 ? ` ${zapis.t}` : "";
      const [glava, rep] = r() < 0.6 || /,/.test(nar.t) ? [`${t}${kdaj} `, ""] : ["", ` ${t}${kdaj}`];
      s = y < 0.06 ? `${uvod}${glava}${nar.t}${rep}` : `${uvod}${iz(en ? NEDOLZNO_EN : NEDOLZNO_SL).replace("#", iz(en ? STVARI_EN : STVARI_M)).replace("@", iz(STVARI_Z))}`;
      yield [r() < 0.15 ? s.normalize("NFD").replace(/\p{M}/gu, "") : s, y < 0.06 ? "?" : "-"];
      continue;
    }
    if (x < 0.12) {
      // pripoved, vprasanje, vsebina, preklic
      s = iz(en ? NI_EN : NI_SL).replace("%", r() < 0.5 ? cas(dan)[0] : dan[0]);
      yield [s, "-"];
      continue;
    }
    if (x < 0.22) {
      const [t, p] = iz(en ? INTERVALI_EN : INTERVALI_SL);
      s = r() < 0.5 ? `${t} ${nar.t}` : `${nar.t}${/,/.test(nar.t) ? "," : ""} ${t}`;
      prav = p;
    } else if (x < 0.32) {
      const t = iz(en ? DNI_NEJASNI_EN : DNI_NEJASNI_SL);
      s = `${t} ${r() < 0.5 ? `${zapis.t} ` : ""}${nar.t}`;
      prav = "?";
    } else if (x < 0.42) {
      const t = iz(en ? URE_NEJASNE_EN : URE_NEJASNE_SL);
      s = r() < 0.6 ? `${dan[0]} ${t} ${nar.t}` : `${nar.t}${/,/.test(nar.t) ? "," : ""} ${dan[0]} ${t}`;
      prav = "?";
    } else if (x < 0.5) {
      const spredaj = r() < 0.6;
      s = spredaj ? `${dan[0]} ${nar.t}` : `${nar.t}${/,/.test(nar.t) ? "," : ""} ${dan[0]}`;
      // »arhiviraj račune od ponedeljka do petka«: urnik ali obdobje računov
      const dvoumno = !spredaj && !/,/.test(nar.t) && /^(?:od ponedeljka|Monday to)/.test(dan[0]);
      if (dvoumno && /pošt|račun|poročil|naročil|opravil|sporočil|mail|inbox|news|invoice|headlines|check if/.test(nar.t)) continue; // »klici od ponedeljka do petka«, »is open Monday to Friday«: lahko obdobje podatkov
      prav = nar.pod || dvoumno ? "?" : `${dan[1]}9:00`;
    } else if (x < 0.58) {
      // popoln urnik in ukaz, zadaj omejitev (vprasanje) ali vsebina (nic)
      const [t, p] = cas(dan);
      const omejitev = r() < 0.5;
      const [v] = iz(GLAGOLI_SL);
      const rep = iz(omejitev ? (en ? OMEJITVE_EN : OMEJITVE_SL) : en ? DODATKI_EN : DODATKI_SL);
      s = `${t} ${en ? iz(["check my inbox", "back up my documents", "archive the invoices", "tell me the news"]) : `${v} ${iz(PREDMETI_SL)}`}${rep}`;
      prav = omejitev ? "?" : p;
    } else if (x < 0.7 && !en) {
      const [t, p] = cas(dan);
      const [v, ti, on] = iz(GLAGOLI_SL);
      const velika = (b: string): string => b.charAt(0).toUpperCase() + b.slice(1);
      s = iz(OKVIRI_SL).replace("{V}", velika(v)).replace("{1}", v).replace("{2}", ti).replace("{3}", on).replace("{p}", iz(PREDMETI_SL)).replace("§", t).replace("¤", velika(t));
      yield [r() < 0.5 ? velika(s) : s, p];
      continue;
    } else {
      const [t, p] = cas(dan);
      const vejica = /,/.test(nar.t) ? "," : "";
      const red = r();
      // ura na koncu (»vsak dan preveri pošto ob 7h«) samo, kadar je v narocilu ni in ni vejic
      if (red < 0.45) s = `${t} ${nar.t}`;
      else if (red < 0.75) s = `${nar.t}${vejica} ${t}`;
      else if (red < 0.85 && !zapis.t.startsWith("okoli")) s = `${zapis.t} ${dan[0]} ${nar.t}`;
      else if (red < 0.93 && !vejica) s = `${dan[0]} ${nar.t} ${zapis.t}`;
      else s = `${dan[0]}, ${zapis.t}, ${nar.t}`;
      prav = p;
    }
    s = `${uvod}${s}${iz(["", "", ".", "!"])}`;
    const slog = r();
    if (slog < 0.12) s = s.normalize("NFD").replace(/\p{M}/gu, ""); // brez sumnikov
    else if (slog < 0.18) s = s.toUpperCase();
    else if (slog < 0.4) s = s.charAt(0).toUpperCase() + s.slice(1);
    yield [s, prav];
  }
}

/** Beseda ponavljanja v sestavljenem stavku in ura ali »N minut« zraven: samo tam pravilo o tipkarski napaki velja. */
const PONAVLJANJE = /(?<!\p{L})(?:vsak(?:o|e|ih|em|ega|ič)?|slehern\p{L}+|(?:vsako)?dnevno|tedensko|mesečno|redno|vedno|stalno|zmeraj|odslej|del[ao]vnikih|(?<=ob )(?:ponedeljkih|torkih|sredah|četrtkih|petkih|sobotah|nedeljah|vikendih)|every|each|daily|weekly|monthly|hourly|weekdays|(?:mon|tues|wednes|thurs|fri|satur|sun)days|always|regularly|repeatedly|constantly)(?!\p{L})/giu;
const IMA_URO = /(?<!\p{L})(?:ob|at)\s+(?:točno\s+)?(?:(?:pol|half past|(?:tri )?četrt (?:na|čez)|quarter (?:past|to))\s+)?(?:\d{1,2}(?![\d%])|(?:en|dv|tr|štir|pet|šest|sedm|osm|devet|deset|enajst|dvanajst|\p{L}+najst)(?:i|eh|ih)(?!\p{L})|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight)(?!\p{L}))|(?<![\p{L}\d])\d+\s?(?:min|ur(?!\p{L})|hours?(?!\p{L}))/iu;
/** Prave besede (slovar), ki jih napaka lahko zadene: »dnevna«, »svak«, »weakly«. Takih stavkov ne merim. */
const PRAVA = /^(?:v?s?v?l?ak(?:a|e|i|o|ih|u)?|svak\p{L}*|vlak\p{L}*|sak\p{L}*|vašk\p{L}*|vsa[jd]?|vsadki?h?|slehern\p{L}*|(?:vsako)?dnevn[aei]|tedensk[aei]|(?:ter|tem|tez|red|jes|jem)ensko|mesečn[aei]|redn[aei]|redko|(?:b|m|l|gr|kr|p|j)edno|re[svčp]no|r[ou]dno|ved[orn]\p{L}*|ve[rčzjs]no|v[io]dno|talno|stal[aeo]|stal[nv][aeio]|s[kp]alno|zmer(?:ja|jaj|no)|zmešaj|do?slej|odtlej|odšlej|odsle|odste[jl]?|pet(?:ih|nih|ka|ki)|tork|sred[aioe]\p{L}?|srečah|[gk]redah|vikend\p{L}*|nedelj\p{L}{0,2}|sobota?m?|četrti?h|(?:v?very|ever|even)|(?:t|r|b|p|l)each|etch|dai?ry|dally|(?:w|m)eakly|meekly|[ds]ourly|weekday|(?:mon|tues|wednes|thurs|fri|satur|sun)day|sundaes|allays|irregularly|repeated|instantly|delavni\p{L}?h?|del[ao]vni[chkm]?|delavnicah)$/iu;
const TIPKE: Readonly<Record<string, string>> = { a: "sq", b: "vn", c: "xv", d: "sf", e: "wr", f: "dg", g: "fh", h: "gj", i: "uo", j: "hk", k: "jl", l: "k", m: "n", n: "bm", o: "ip", p: "o", r: "et", s: "ad", t: "rz", u: "zi", v: "cb", w: "qe", y: "x", z: "tu", č: "š", š: "p" };
/** Ista prosnja z eno napako (pri dolgi besedi tudi dvema) v besedi ponavljanja; izid sme biti isti urnik ali vprasanje. */
function* zatipkaj(n: number, seme: number): Generator<[string, string, string]> {
  const r = nakljucje(seme);
  const napaka = (w: string): string => {
    const i = Math.floor(r() * w.length);
    const x = r();
    if (x < 0.4) return i + 1 < w.length ? w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2) : w; // zamenjani sosednji crki
    if (x < 0.65) return w.slice(0, i) + w.slice(i + 1);
    const mala = w[i] !== w[i]!.toUpperCase();
    const sosednja = ((t: string): string => (mala ? t : t.toUpperCase()))(TIPKE[w[i]!.toLowerCase()] ?? "x");
    return w.slice(0, i) + (x < 0.8 ? w[i]! + w[i]! : sosednja[Math.floor(r() * sosednja.length)]!) + w.slice(i + 1);
  };
  for (const [s, prav] of sestavi(n, seme)) {
    if (prav === "-" || !IMA_URO.test(s)) continue;
    const besede = [...s.matchAll(PONAVLJANJE)];
    if (!besede.length) continue;
    const m = besede[Math.floor(r() * besede.length)]!;
    // dve napaki sta vsaksebi, da je razdalja res dve
    const [d, sredina] = [m[0], Math.floor(m[0].length / 2)];
    const w = d.length >= 8 && r() < 0.3 ? napaka(d.slice(0, sredina - 1)) + d.slice(sredina - 1, sredina + 1) + napaka(d.slice(sredina + 1)) : napaka(d);
    if (w.length < 3 || w.toLowerCase() === m[0].toLowerCase() || PRAVA.test(w)) continue;
    yield [s.slice(0, m.index) + w + s.slice(m.index + m[0].length), prav, `${m[0]} -> ${w}`];
  }
}

describe("nakljucni sestavljalec stavkov", () => {
  const n = Number(process.env.LINA_STAVKOV) || 6000;
  const seme = Number(process.env.LINA_SEME) || 20261222;
  it(`${n} stavkov, seme ${seme}: brez tihih napak in spregledanih prosenj, odvecnih vprasanj najvec 2 %`, () => {
    const zacetek = process.cpuUsage();
    const izid = primerjaj(sestavi(n, seme));
    const { user, system } = process.cpuUsage(zacetek); // cas procesorja: obremenjen racunalnik preizkusa ne podre
    console.log(`stavkov ${n}, jasnih ${izid.jasnih}, tiho ${izid.tiho.length}, enkrat ${izid.enkrat.length}, odvecnih vprasanj ${izid.odvec.length} (${((100 * izid.odvec.length) / izid.jasnih).toFixed(2)} %), ${((user + system) / 1e6).toFixed(1)} s`);
    preveri(izid, 0.02);
    assert.ok((user + system) / n < 2500, "povprecno najvec 2,5 ms na stavek (prazen racunalnik okoli 1 ms)");
  });
  it("tipkarska napaka v besedi ponavljanja: isti urnik ali vprasanje, nikoli enkratna naloga ali drug urnik", () => {
    const slabo: string[] = [];
    let [vseh, vprasanj] = [0, 0];
    for (const [s, prav, kaj] of zatipkaj(n, seme + 7)) {
      vseh++;
      const dobil = izid(s);
      if (dobil.startsWith("?")) vprasanj++;
      else if (dobil !== prav) slabo.push(`${s} | ${kaj} | prav ${prav} ali ?, dobil ${dobil}`);
    }
    console.log(`s tipkarsko napako ${vseh}, tiho ${slabo.length}, vprasanj ${vprasanj}`);
    assert.ok(vseh > n / 4, `premalo stavkov: ${vseh}`);
    assert.equal(slabo.length, 0, slabo.slice(0, 40).join("\n"));
  });
  it("nakljucna zaporedja besed in odrezani stavki: nikoli izjema, vedno eden od izidov", () => {
    const r = nakljucje(seme + 2);
    const besede = [...new Set([...sestavi(1500, seme + 3)].flatMap(([s]) => s.split(/\s+/)))].concat(["ne", ",", ".", ":", "?", "\n", "", "-", "h", "7", "24.12.", "»", "«", "(", "pol", "od", "do", "»vsak", "🙂"]);
    for (let i = 0; i < n / 3; i++) {
      const s = Array.from({ length: 1 + Math.floor(r() * 9) }, () => besede[Math.floor(r() * besede.length)]!).join(r() < 0.9 ? " " : "");
      assert.match(izid(s), /^(?:-|\?0?|int\d+|(?:del |d[0-6] )?\d{1,2}:\d{2})$/, s);
    }
  });
  it("tok n8n bere isti urnik: jasen kot rutina, nejasen ali brez ponavljanja nikoli izmisljen", () => {
    const slabi: string[] = [];
    let vprasanj = 0;
    for (const [stavek, prav] of sestavi(1500, seme + 1)) {
      if (prav === "-" || /nova naloga:/i.test(stavek)) continue;
      const u = razberiUrnikIzOpisa(stavek);
      const dobil = !u ? "?" : u.vrsta === "minutno" ? `int${u.interval}` : u.vrsta === "urno" ? `int${u.interval * 60}` : `${u.dnevi ? "del " : u.vrsta === "tedensko" ? `d${u.dan} ` : ""}${u.ura}:${dve(u.minuta!)}`;
      // n8n zmore tudi intervale pod 5 minut, ki jih rutina zavrne
      if (/^int[1-4]$/.test(dobil) && prav === "?") continue;
      if (dobil === "?") vprasanj += Number(prav !== "?");
      else if (dobil !== prav) slabi.push(`${stavek} | prav ${prav}, dobil ${dobil}`);
    }
    assert.deepEqual(slabi, []);
    assert.ok(vprasanj <= 1500 * 0.03, `odvecnih rocnih zagonov: ${vprasanj}`);
  });
});
