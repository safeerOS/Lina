/**
 * Casovni izrazi v stavku (sl, en) za ponavljanje.ts: besedilo -> cleni P ponavljanje, U ura, D del dneva, N cas, ki ga urnik ne zmore, b beseda.
 * Tu se samo bere; ali je clen urnik ali vsebina naloge, odloci ponavljanje.ts. Kar ni prepoznano, je N ali neznan P (vprasanje), ne izpust.
 */
import {
  CAS_OKVIR, CAS_OMEJI, CAS_PODATKOV, CAS_ZA_VSAK, dan, DEJANJA, DEL_IZDELKA, DELI, DELI_BESEDILA, DO_KRAJA, DELI_PONAVLJANJA, DOGODKI, DOGODKI_EN, ENOTE, KRATICE_DNI, MASILA, MERE, MESECI, MINUTE_OB_URI, NASTAVITVE, NEDOVRSNI, NEDOVRSNI_OB_URI, NEPREKINJENE_ZVEZE, NEPREKINJENO, oblika, PODREDNI, PREDLOGI, PRIHODNJE,
  PRIDEVNIKI_DNI, PRIDEVNIKI_POROCIL, PRISLOVI, STALNA_LASTNOST, STEVILA, TRAJNO_STANJE, TRENUTKI, UKAZI_EN, UPRAVLJANJE, URE, VALUTE, VPRASALNICE, type Del, type Enota,
} from "./ponavljanje-besede.ts";
import { blizuDneva, casovniPas, drugiDel, poGlagolu, predCasom, slog, vsakaStvar, zatipkaniDnevi, zatipkano } from "./ponavljanje-sled.ts";

export type Kaj = { kaj: "dan" | "delovniki" | "teden" | "neznano" } | { kaj: "vtednu"; dan: number } | { kaj: "del"; del: Del } | { kaj: "interval"; minut: number };
export type ClenP = {
  v: "P"; p: Kaj;
  /** »vsako torkovo jutro« */
  del?: Del;
  /** »od ponedeljka do petka« brez »vsak«: lahko je tudi vsebina (»klici od ponedeljka do petka«) */
  obseg?: boolean;
  /** »vsak teden lani«, »vsak dan v novembru«: opis obdobja, ne narocilo */
  preteklo?: boolean;
  /** »vsak dan v tednu«: vsak dan, v odvisnem stavku pa opis */
  vObdobju?: boolean;
  /** »tedensko kopijo«: steje samo, ce drugega ponavljanja ni */
  obrobno?: boolean;
  /** »dnevno poročilo ob 18h«: steje samo, ce je v povedi ura; sicer se vrnejo besede (izvor) */
  obUri?: boolean;
  izvor?: ReadonlyArray<{ b: string; s: string }>;
  /** »vedno«: steje ob uri, delu dneva ali dogodku (»zvečer vedno ugasni luči«), sicer je navodilo (»vedno preveri seštevek«) */
  obCasu?: boolean;
  /** Beseda ponavljanja s tipkarsko napako (»ob vikenih ne«): steje, ce je ura kjer koli v besedilu, tudi v drugi povedi */
  napaka?: boolean;
  /** Zaprti svet (ponavljanje-sled.ts): ponavljanje brez urnika; ob »jutri« in v odvisnem stavku ni narocilo */
  sled?: boolean;
  /** »želim tedenska poročila«: ponavljanje z naročilom vred, tudi kadar je stavek sicer videti kot pripoved */
  naroceno?: boolean;
  /** Beseda ima tudi drug pomen (»ob zagonu«, »vsako žetev«): v stavku, ki ni niti morebiten ukaz, ne steje */
  leUkaz?: boolean;
  /** »vsakič«, »every time«: stavek za njim pove, kdaj */
  vsakic?: boolean;
};
/** dvoumna: »ob treh« brez dela dneva je lahko 3.00 ali 15.00 (stevilka »ob 3h« je 3.00). */
export type ClenU = { v: "U"; ura: number; minuta: number; jasna: boolean; dvoumna: boolean; del?: Del };
export type Clen =
  /** velika: z veliko zacetnico sredi povedi (ime) */
  | { v: "b"; b: string; s: string; velika?: boolean }
  | { v: "loc"; b: string }
  | ClenP
  | ClenU
  | { v: "D"; del: Del }
  /** moc: 2 vedno vprasanje (»razen«, »do petka«), 1 kadar ure ni (»po kosilu«) ali ob intervalu, 0 samo tik ob ponavljanju (»tri mesece«). */
  | { v: "N"; moc: 0 | 1 | 2; /** »pred sestankom ob 10h«: ura za dogodkom je njegova */ dogodek?: boolean; /** »dva tedna«: na koncu ukaza je omejitev */ trajanje?: boolean; /** »jutri«, »danes« */ enkrat?: boolean; /** »uro prej« */ odmik?: boolean; /** »cel teden«, »med dopustom«: ob uri je ponavljanje tudi brez »vsak« */ trajno?: boolean };

type Zeton = { b: string; s: string; stik: boolean; velika: boolean };
type Ura = { ura: number; minuta: number; jasna: boolean; dvoumna: boolean; trdna: boolean; k: number };
export type Najden = [Clen, number] | null;

export const brezStresic = (s: string): string => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const NASLOVI = /https?:\/\/\S+|\bwww\.\S+|[^\s@]{1,64}@[^\s@]{1,200}|(?<![\p{L}\p{N}])[a-z]:\\\S+|(?<![\p{L}\p{N}/.])(?:~|\.{1,2})?\/[\p{L}\p{N}_.~-][^\s,;»«"]*/giu;
// »vsak dan.ob 7h« (pozabljen presledek) ni datoteka
const DATOTEKE = /(?<![\p{L}\p{N}_.-])(?=[\p{N}_-]*\p{L})[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.(?!(?:ob|in|na|za|do|od|po|naj|pa|ali|vsak|pred|med|potem|nato|mi|me|je|so|se|si|to|on|at|and|the|every|then|if|ko|ce|če)(?!\p{L}))(?:[a-z][a-z0-9]{1,4}|[A-Z][A-Z0-9]{1,4})(?![\p{L}\p{N}])/gu;
const NAVEDKI = /»[^»«]*«|"[^"]*"|“[^”]*”|„[^“”]*[“”]/gu;
const OKRAJSAVE = /(?<!\p{L})(npr|oz|itd|ipd|tj|dr|mag|ga|ul|st|mr|mrs|ms|e\.g|i\.e|etc)\./giu;

/** Naslovi, poti, datoteke in navedki so vsebina: v njih ni urnika (»preberi vsak-dan.txt«). */
function brezVsebine(besedilo: string): string {
  // NFKC in brez nevidnih znakov: »ob ７«, »ob ⑦« in »vsak\u200b dan« se bere tako, kot ga vidi lastnik
  let b = besedilo.slice(0, 4000).normalize("NFKC").replace(/\p{Cf}/gu, "").trim();
  const cel = /^[»"“„]([\s\S]*)[«"”“]$/u.exec(b);
  if (cel && !/[»«"“”„]/u.test(cel[1]!)) b = cel[1]!;
  // »Vsak dan ob 7h: 1. preveri pošto 2. preberi novice«: stevilke korakov niso ure ali datumi
  const koraka = [1, 2].map((n) => new RegExp(`(?<![\\p{L}\\p{N}.,])${n}[.)]\\s+(\\p{L}+)`, "u").exec(b)?.[1] ?? "");
  if (/(?:^|[:\n])\s*1[.)]\s/.test(b) || koraka.every((x) => UKAZI_EN.has(brezStresic(x)) || /[ud]/.test(oblika(brezStresic(x), x.toLowerCase())))) {
    let korak = 1;
    b = b.replace(/(?<![\p{L}\p{N}.,])(\d{1,2})[.)]\s+(?=\p{L})/gu, (m, n: string) => (Number(n) === korak ? (korak++, " ¶ ") : m));
  }
  return b
    .replace(/(?<!\d)24\s?\/\s?7(?!\d)/g, "nonstop")
    .replace(/\beach and every\b/gi, "every")
    .replace(/(?<!\p{L})e-(?=\p{L}{3})/giu, "e") // e-pošta, e-mail
    .replace(OKRAJSAVE, (_m, o: string) => `${o.replace(".", "")} `)
    .replace(NASLOVI, " § ")
    .replace(DATOTEKE, " § ")
    .replace(NAVEDKI, (m, i: number) => (/rutin|routin/i.test(b.slice(0, i)) ? m.slice(1, -1) : " § "))
    .replace(/([\d\s])([ap])\.\s?m\.?(?!\p{L})/giu, "$1$2m")
    .replace(/\r?\n/g, " ¶ ");
}

const zetoni = (b: string, kricanje = !/\p{Ll}/u.test(b)): Zeton[] =>
  [...b.matchAll(/\d+(?:[:.,]\d+)*|[\p{L}§]+(?:['’-]\p{L}+)*|\S/gu)].flatMap((m) => {
    // »wi-fi« je ena beseda, »pon-pet« razpon dni
    const deli = m[0].includes("-") && m[0].length > 1 && m[0].split("-").some((x) => dan(brezStresic(x)) || KRATICE_DNI[brezStresic(x)] !== undefined) ? m[0].split(/(-)/) : [m[0]];
    return deli.map((x, i) => ({ b: brezStresic(x).replace("’", "'"), s: x.toLowerCase(), stik: i > 0 || (m.index > 0 && !/\s/.test(b[m.index - 1]!)), velika: !kricanje && /^\p{Lu}/u.test(x) }));
  });

/** Samo pravi zapis; »usak«, »vsk« in »evry« so vprasanje (zatipkano v ponavljanje-sled.ts). */
const VSAK = /^(?:vsak(?:a|o|e|i|ih|ega|emu|em|im)?|slehern(?:i|a|o|e|ega|emu|em|ih)?|every|each)$/;
const KRAT = /^(?!(?:tak|tok|naen|[kt]oliko|marsikateri|oba|nik\p{L}*|prvi|zadnji|vsako)krat$)(?:\p{L}{2,}krat|once|twice|thrice)$/u;
const DELOVNI = /^(?:delo?a?vnik(?:i|e|ih|a|om)?|workdays?|weekdays?)$/;
const PRIBLIZEK = /^(?:okoli|okrog|cca|around|about)$/;

/** Budilka in opomnik se nastavita NA uro; pri drugih ukazih je »na 9h« ura vsebine. */
const BUDILKA = /^(?:budilk|alarm|opomnik|timer|casovnik|zbudi|reminder|wake)/;
/** Najvec ena napacna, izpuscena, odvecna ali zamenjana crka: »vsal dan«, »vsak dna«. */
function skoraj(a: string, b: string): boolean {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a === b || a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
/** »zjutri«, »zvečir«, »popoudne«, »mornign«: del dneva, ki ga ne znam prebrati, je sled casa in ne izpust (»ob 8 zvečir« ni 8.00). */
const DEL_PODOBEN = /^(?!popoln|dopoln)(?:zvec|ponoc|zjut|zjt|zut|dopo[luv]d|popo[luv]d|opo[luv]d|d[ou]p[ou]?u?dn|p[ou]p[ou]?u?dn|morn|mron|evni|evein|evnen|aftern|aftren|afetrn|nite$|tonite|midnit|nigth|nihgt)/;
const PO_VSAK = ["dan", "teden", "mesec", "uro", "uri", "minut", "ponedeljek", "torek", "sredo", "cetrtek", "petek", "soboto", "nedeljo", "jutro", "vecer", "delovnik", "day", "week", "month", "hour", "morning", "evening", "night", "afternoon", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "delavnik", "delovnik", "weekday"];

/** Ime dejanja (»preverjanje«, »poročilo«, »pregled«), ki se lahko ponavlja. */
const dejanje = (r: Bralnik, k: number): boolean => DEJANJA.has(r.b(k)) || /(?:[aeu]nj[aeu]|itev|itve)$/.test(r.b(k)) || r.je(k, /^(?:briefing|opomnik|budilk|obvestil|porocil|preverb)/);
/** Bralnik zetonov: vsaka metoda dobi mesto in vrne prebrano z naslednjim mestom ali null. */
export class Bralnik {
  readonly z: readonly Zeton[];
  readonly en: boolean;
  readonly iz: Clen[] = [];
  constructor(z: readonly Zeton[], en: boolean) {
    this.z = z;
    this.en = en;
  }
  b(i: number): string {
    return this.z[i]?.b ?? "";
  }
  /** Velelnik na mestu i. */
  ukaz(i: number): boolean {
    return !!this.z[i] && (this.en ? UKAZI_EN.has(this.b(i)) : /^[ud]$/.test(oblika(this.b(i), this.z[i]!.s)));
  }
  je(i: number, re: RegExp): boolean {
    return re.test(this.b(i));
  }
  enota(i: number): Enota | undefined {
    return ENOTE[this.b(i)];
  }
  steva(i: number): boolean {
    return this.je(i, /^\d/);
  }
  /** Stevilo iz stevke ali besede; NaN = necelo (»1,5«). */
  stevilo(i: number): number | null {
    return this.steva(i) ? (this.je(i, /^\d+$/) ? Number(this.b(i)) : NaN) : (STEVILA[this.b(i)] ?? null);
  }
  /** Vrstilna pika (»7. uri«, »8. in 20.«), ne konec povedi. */
  pika(i: number): number {
    const n = this.z[i + 1];
    return this.b(i) === "." && this.z[i]!.stik && n !== undefined && !n.velika && n.b !== "¶" ? i + 1 : i;
  }
  /** Beseda za stevilko, ki jo stevilka steje (»okoli 7 datotek«, »do 15 EUR«). */
  stvar(i: number): boolean {
    const w = this.b(i);
    if (VALUTE.has(w)) return true;
    if (!/^[\p{L}§]/u.test(w) || (this.en ? UKAZI_EN.has(w) : oblika(w, this.z[i]!.s) !== "")) return false;
    return !DELI[w] && !MASILA.has(w) && !PREDLOGI.has(w) && !PODREDNI.has(w) && !VSAK.test(w) && !PRISLOVI[w] && !KRAT.test(w) && !VPRASALNICE.has(w) && !DEJANJA.has(w) && !PRIBLIZEK.test(w) && !/^(?:naj|da|razen|except|or|lahko|bi|naprej|dalje|onwards?|forward|tocno|priblizno|nekje|natanko|okvirno|exactly|approximately)$/.test(w) && !dan(w) && !zatipkano(this, i); // »at ten dialy«
  }
  /** Za »ob N« steje samo mestnik ali rodilnik mnozine (»ob 3 mailih«), znesek in enota; »ob 7 račune preglej« je ura 7. */
  steje(i: number): boolean {
    const w = this.b(i);
    return VALUTE.has(w) || (this.stvar(i) && (this.en ? /[^s']s$/.test(w) && !/^(?:news|as|is|us|this|its|his|was|has|does|plus|minus|perhaps|focus)$/.test(w) : /(?:ih|ah|eh|ov|ev)$/.test(w))) || (!!this.enota(i) && this.enota(i) !== "ura");
  }

  // ---------------------------------------------------------------- ura
  /** Pripona ure: »h«, »ih«, »-ih«, ». uri«, »am«, »o'clock«. */
  pripona(i: number): { k: number; trdna: boolean; pol: string } {
    const ostro = (k: number): number => (this.b(k) === "sharp" ? k + 1 : k);
    /** »4 pm« in »4 o'clock pm« sta 16.00: del dneva velja za vsako pripono. */
    const po = (k: number): { k: number; trdna: boolean; pol: string } => (this.je(ostro(k), /^(?:am|pm)$/) ? { k: ostro(ostro(k) + 1), trdna: true, pol: this.b(ostro(k)) } : { k: ostro(k), trdna: true, pol: "" });
    if (this.je(i, /^(?:am|pm)$/) || (this.en && this.z[i]?.stik && this.je(i, /^[ap]$/))) return { k: ostro(i + 1), trdna: true, pol: `${this.b(i)[0]}m` };
    if (this.b(i) === "o" && this.b(i + 1) === "clock") return po(i + 2);
    if (this.je(i, /^(?:h|ih|uri|uro|ure|o'clock)$/) || (this.z[i]?.stik && this.je(i, /^(?:mih|tih|eh)$/))) return po(i + 1);
    if (this.b(i) === "-" && this.je(i + 1, /^(?:ih|mih|tih|eh)$/)) return { k: i + 2, trdna: true, pol: "" };
    const p = this.pika(i);
    if (p > i && this.je(p, /^(?:uri|uro|ure)$/)) return { k: p + 1, trdna: true, pol: "" };
    return { k: ostro(i), trdna: ostro(i) > i, pol: "" };
  }
  /** Urna beseda ali stevka 0-99; null = ni stevilo ure. */
  urna(i: number): number | null {
    const w = this.b(i);
    if (URE[w] !== undefined) return URE[w]!;
    if (/^\d{1,2}$/.test(w)) return Number(w);
    return (STEVILA[w] ?? 99) <= 23 ? STEVILA[w]! : null;
  }
  /** Ura na mestu i (za predlogom); null = tu ni ure. */
  ura(i: number): Ura | null {
    // z besedo povedana ura 1-5 je brez dela dneva dvoumna (»ob štirih«); stevilka je v 24-urnem zapisu
    const s = (ura: number, minuta: number, k: number, beseda = false): Ura => ({ ura, minuta, jasna: ura <= 23 && minuta <= 59, dvoumna: beseda && ura >= 1 && ura <= 5, trdna: true, k });
    const nejasna = (k: number): Ura => ({ ura: 0, minuta: 0, jasna: false, dvoumna: false, trdna: true, k });
    /** »half past 4 pm«: del dneva iz pripone; »12.30 am« je 0.30. */
    const pol = (u: Ura, p: string): Ura => (!p || !u.jasna ? u : { ...u, ura: (u.ura % 12) + (p === "pm" ? 12 : 0), dvoumna: false });
    if (this.je(i, /^(?:poldne(?:va|vu|vom|m)?|noon|midday)$/)) return s(12, 0, i + 1);
    if (this.je(i, /^(?:polnoc(?:i|jo)?|midnight)$/)) return s(0, 0, i + 1);
    // pol osmih, cetrt na osem, tri cetrt na 8, cetrt cez sedem, half past 7, quarter to 8
    let c = i;
    const tri = this.b(c) === "tri" && this.b(c + 1) === "cetrt";
    if (tri || (this.en && this.je(c, /^an?$/))) c++;
    const cetrt = this.je(c, /^(?:cetrt|quarter)$/) ? (tri ? 3 : 1) : this.b(c) === "tricetrt" ? 3 : 0;
    if (cetrt || this.je(c, /^(?:pol|half)$/)) {
      const zveza = this.b(c + 1);
      const h = c + (cetrt || zveza === "past" ? 2 : 1);
      const n = this.urna(h);
      if (n === null) return null;
      const { k, pol: del } = this.pripona(h + 1);
      if (n < 1 || n > 12) return nejasna(k);
      const prej = n === 1 ? 12 : n - 1;
      const z = !this.steva(h);
      if (!cetrt) return this.b(c) === "half" ? (zveza === "past" ? pol(s(n, 30, k, z), del) : nejasna(k)) : pol(s(prej, 30, k, z), del);
      if (zveza === "na") return pol(s(prej, cetrt * 15, k, z), del);
      if (cetrt === 1 && /^(?:cez|past|after)$/.test(zveza)) return pol(s(n, 15, k, z), del);
      return cetrt === 1 && /^(?:do|to|before)$/.test(zveza) ? pol(s(prej, 45, k, z), del) : nejasna(k);
    }
    // pet do osmih, deset cez sedem, ten past nine
    const min = MINUTE_OB_URI[this.b(i)];
    const m = this.enota(i + 1) === "min" ? i + 2 : i + 1;
    if (min && this.je(m, /^(?:do|cez|past|to)$/)) {
      const n = this.urna(m + 1);
      if (n !== null && n >= 1 && n <= 12) {
        const { k, pol: del } = this.pripona(m + 2);
        return pol(this.je(m, /^(?:cez|past)$/) ? s(n, min, k, !this.steva(m + 1)) : s(n === 1 ? 12 : n - 1, 60 - min, k, !this.steva(m + 1)), del);
      }
    }
    const zapis = /^(\d{1,2})(?:([:.])(\d{2})|,(2[4-9]|[345]\d))$/.exec(this.b(i)); // »7,30«; »7,20« sta lahko dve uri
    const n = zapis ? Number(zapis[1]) : this.urna(i);
    if (n === null) return this.steva(i) ? nejasna(i + 1) : null; // »1700«, »7,20«, »7:30:00«
    const beseda = !this.steva(i);
    const p = this.pripona(i + 1);
    let k = p.k;
    let minuta = zapis ? Number(zapis[3] ?? zapis[4]) : 0;
    let trdna = p.trdna || zapis?.[2] === ":" || (beseda && URE[this.b(i)] !== undefined && !/[aeio]$/.test(this.b(i)));
    if (!zapis) {
      const min2 = this.je(k, /^\d\d$/) && Number(this.b(k)) < 60 ? Number(this.b(k)) : null;
      const min = this.enota(k + 1) === "min" || (this.b(k + 1) === "m" && this.b(i + 1) === "h");
      const odmik = this.je(k + 2, /^(?:pred|prej|pozneje|kasneje|before|earlier|later)$/);
      if (min && !odmik && this.je(k, /^\d$/)) return nejasna(k + 2); // »ob 7h 5 min«: 7.05 ali pet minut
      const datum = MESECI.has(this.b(k + 1)) || (this.b(k + 1) === "." && (MESECI.has(this.b(k + 2)) || this.je(k + 2, /^\d{1,2}$/)));
      if ((this.b(i + 1) === "h" || (min && this.je(i + 1, /^(?:ure?|uro)$/))) && min2 !== null && !datum && !odmik && (this.z[k]!.stik || min || !this.stvar(k + 1))) [minuta, k] = [min2, min ? k + 2 : k + 1]; // 7h30, 7h 30, 7h 30min, 7 ure 30 minut
      else if (this.je(k, /^(?:in|and)$/) && this.je(k + 1, /^(?:cetrt|tricetrt)$/) && !this.je(k + 2, /^(?:na|cez|do)$/)) [minuta, k, trdna] = [this.b(k + 1) === "cetrt" ? 15 : 45, k + 2, true]; // »ob sedmih in četrt«
      else if (this.je(k, /^(?:in|and)$/) && this.b(k + 1) === "pol" && this.urna(k + 2) === null) [minuta, k, trdna] = [30, k + 2, true];
      else if (this.je(k, /^(?:in|and)$/) && this.stevilo(k + 1) !== null && this.enota(k + 2) === "min" && !this.je(k + 3, /^(?:pred|prej|pozneje|kasneje|before|earlier|later)$/)) [minuta, k, trdna] = [this.stevilo(k + 1)!, k + 3, true];
      else if (beseda && this.je(k, /^(?:in|and)$/) && (STEVILA[this.b(k + 1)] ?? 0) > (/ih$/.test(this.b(i)) && !this.stvar(k + 2) ? 9 : 23) && STEVILA[this.b(k + 1)]! < 60 && STEVILA[this.b(k + 1)]! % 5 === 0) [minuta, k, trdna] = [STEVILA[this.b(k + 1)]!, k + 2, true]; // »petnajst in trideset«, »osmih in petnajst«
      else if (beseda && (STEVILA[this.b(k)] ?? 0) >= 10 && STEVILA[this.b(k)]! % 5 === 0) [minuta, k, trdna] = [STEVILA[this.b(k)]!, k + 1, true]; // »sedem trideset«
      else if (!beseda && !p.trdna && min2 !== null && !this.stvar(k + 1)) return nejasna(k + 1); // »ob 7 30«
    }
    if (p.pol) return n < 1 || n > 12 ? nejasna(k) : s(p.pol === "am" ? n % 12 : (n % 12) + 12, minuta, k);
    return { ...s(n, minuta, k, beseda), trdna };
  }
  delNa(i: number): [Del, number] | null {
    const k = this.je(i, /^(?:in|at)$/) ? (this.b(i + 1) === "the" ? i + 2 : i + 1) : i;
    const d = DELI[this.b(k)];
    return d && (k === i || this.en) ? [d, k + 1] : null;
  }
  /** Za uro je se ena ura, obdobje ali casovni pas (»ob 8 in 20«, »ob 8h ali 9h«, »ob 7h naprej«, »ob 7h UTC«). */
  seUra(i: number): boolean {
    let k = this.pika(i);
    if (this.je(k, /^(?:naprej|dalje|onwards?|oziroma|oz|or|manj|minus)$/) || casovniPas(this, k)) return true; // »ob osmih manj pet«
    if (this.b(k) === "ali") return !/^[13d]$/.test(oblika(this.b(k + 1), this.z[k + 1]?.s ?? "")) && !this.je(k + 1, /^(?:se|ga|jo|jih|mi|me|nam|kdo|kaj)$/); // »ob 9h ali je prispel račun« ni druga ura
    if (!this.je(k, /^(?:in|ter|and|then|&|\+|,|pa|nato|potem|plus|\/|-|–|—|till|until|through)$/) && this.b(k) !== (this.en ? "to" : "do")) return false;
    do k++; while (this.je(k, /^(?:se|tudi|nato|potem|spet|znova|pa|in|also|again|then|and|,)$/));
    const predlog = this.je(k, /^(?:ob|at|okoli|okrog)$/);
    if (DELI[this.b(k)]) return true;
    const u = this.ura(predlog ? k + 1 : k);
    return !!u && (predlog || u.trdna || !this.stvar(u.k));
  }
  /** Clen U iz prebrane ure, z delom dneva pred njo ali za njo. */
  enaUra(u: Ura, prej?: Del): [Clen, number] {
    let k = this.pika(u.k);
    if (this.b(k) === "," && DELI[this.b(k + 1)] && !prej && !this.je(k + 2, /^(?:ob|pa|se|spet|znova)$/) && !(this.ukaz(k + 2) && this.z.some((_x, m) => m < u.k && this.ukaz(m)))) k++; // »preveri pošto ob 7h, zvečer pa spet« in »..., zvečer ugasni luč« sta dva casa
    const d = this.delNa(k);
    k = d ? d[1] : k === u.k || this.b(u.k) === "," ? u.k : k; // vrstilna pika (»ob 8. in 20. uri«) ne konca povedi
    if (this.je(k, /^(?:local|my|our)$/) && this.b(k + 1) === "time") k += 2;
    const del = prej ?? d?.[0];
    const smet = this.steva(u.k - 1) && !!this.z[u.k]?.stik && this.je(u.k, /^\p{L}{1,2}$/u); // »ob 1e309«, »ob 7x«
    const jasna = u.jasna && !smet && !this.seUra(k) && !(prej && d && prej !== d[0]);
    return [{ v: "U", ura: u.ura, minuta: u.minuta, jasna, dvoumna: u.dvoumna && !del, ...(del ? { del } : {}) }, k];
  }
  /** »ob 7h«, »točno ob 8«, »okoli pol devetih«, »at noon«; prej = del dneva tik pred uro. */
  urniIzraz(i: number, prej?: Del): Najden {
    const ni: Clen = { v: "U", ura: 0, minuta: 0, jasna: false, dvoumna: false };
    let k = i;
    while (this.je(k, /^(?:tocno|priblizno|nekje|natanko|okvirno|exactly|approximately)$/)) k++;
    if (this.je(k, /^(?:opoldne|opoldan|opolnoci)$/)) return this.enaUra({ ura: this.b(k) === "opolnoci" ? 0 : 12, minuta: 0, jasna: true, dvoumna: false, trdna: true, k: k + 1 }, prej);
    const priblizek = PRIBLIZEK.test(this.b(k));
    const ob = /^(?:ob|at|@)$/.test(this.b(k)) || (!this.en && this.b(k) === "o" && this.iz.at(-1)?.v === "P" && this.urna(k + 1) !== null); // »vsak dan o sedmih«, »every day @ 7«
    if (!priblizek && !ob) {
      if (k !== i) return null;
      const brez = this.b(k) === "o" && this.b(k + 1) === "polnoci" ? k + 1 : (this.en && this.je(k, /^(?:noon|midday|midnight)$/)) || (this.iz.at(-1)?.v === "P" && this.je(k, /^(?:polnoc|poldne)$/)) ? k : -1;
      return brez >= 0 ? this.enaUra(this.ura(brez)!) : null;
    }
    if (priblizek && this.je(k + 1, /^(?:ob|at)$/)) k++;
    const u = this.ura(k + 1);
    if (!u) return null;
    // »okoli 7 datotek« je kolicina; »ob 15.30 EUR« in »ob 3 mailih« nista ura, a tudi ne nic (vprasanje); »ob prvi priložnosti« ni ura
    if (priblizek ? !u.trdna && this.stvar(u.k) : !this.steva(k + 1) && !u.trdna && this.stvar(u.k)) return null;
    if (this.steje(u.k) && (!u.trdna || VALUTE.has(this.b(u.k)))) return this.b(k - 1) === "look" ? null : [ni, u.k + 1];
    if (this.je(u.k, /^(?:ur|urah|hrs?|hours?)$/)) return [ni, u.k + 1];
    return this.enaUra(u, prej);
  }
  /** Ura brez predloga: »vsak dan 7h preveri«, »7:30«; »zadnjih 24h« in »8h spanja« sta trajanje. */
  golaUra(i: number): Najden {
    const beseda = this.iz.at(-1)?.v === "P" && (STEVILA[this.b(i)] ?? 99) <= 23 && !this.stvar(i + 1) && !this.enota(i + 1) && !dan(this.b(i));
    if (beseda) return [{ v: "N", moc: 1 }, i + 1]; // »vsak dan sedem preveri«
    if (!this.steva(i) || VALUTE.has(this.b(i - 1)) || this.je(i - 1, /^(?:v|zadnj\p{L}*|naslednj\p{L}*|vsaj|last|past|nad|pod|kot|najvec|over|under|above|below|than)$/u) || (this.en && this.b(i - 1) === "in")) return null;
    const u = this.ura(i);
    if (u && !u.jasna && u.trdna && this.iz.at(-1)?.v === "P" && this.je(i, /^\d{1,2}$/)) return [{ v: "N", moc: 1 }, u.k]; // »vsak dan 24h«
    if (this.iz.at(-1)?.v === "P" && this.b(i + 1) === "ur") return [{ v: "N", moc: 1 }, i + 2]; // »vsak dan 19 ur«
    if (u?.jasna && this.iz.some((c) => c.v === "U") && this.je(i - 1, /^(?:it|raje|rajsi|bolje|rather|better|actually|mislim|ne|no)$/) && !this.je(u.k, /^[\p{L}\d]/u)) return [{ v: "N", moc: 2 }, u.k]; // popravek ure: »raje 8«, »make it 8«
    if (!u?.jasna || (this.stvar(u.k) && !(u.trdna && (this.enota(u.k) || dan(this.b(u.k)))))) return u && this.iz.at(-1)?.v === "P" && !this.stvar(u.k) ? [{ v: "N", moc: 1 }, u.k] : null; // »vsak dan 1700 preveri«
    // »nastavi budilko na 7h«; sicer je »prestavi sestanek na 9h« ura vsebine
    const nastavi = this.z.slice(0, i).some((x) => BUDILKA.test(x.b));
    if (this.je(i - 1, /^(?:za|na|for)$/) && !(u.trdna && nastavi)) return u.trdna ? [{ v: "N", moc: 1 }, u.k] : null;
    const poP = this.iz.at(-1)?.v === "P";
    if (u.trdna || (poP && (this.je(i, /\./) || this.seUra(u.k) || this.delNa(u.k)))) return this.enaUra(u); // »vsak dan 7.30«, »vsak dan 5 popoldne«, »vsak dan 9-17h« (nejasna)
    return this.je(i, /\./) || (poP && this.je(i, /^\d{1,2}$/)) ? [{ v: "N", moc: 1 }, u.k] : null;
  }

  // ---------------------------------------------------------------- ponavljanje
  P(p: Kaj, k: number, se: Partial<ClenP> = {}): [ClenP, number] {
    return [{ v: "P", p, ...se }, k];
  }
  neznano(k: number): [ClenP, number] {
    return this.P({ kaj: "neznano" }, k);
  }
  /** »vsako uro« = 60, »vsako uro in pol« = 90; necele minute in sekunde so neznane. */
  interval(minut: number, k: number): [ClenP, number] {
    if (this.je(k, /^(?:in|and)$/) && (this.b(k + 1) === "pol" || (this.b(k + 1) === "a" && this.b(k + 2) === "half")) && minut % 60 === 0) return this.interval(minut + 30, k + (this.b(k + 1) === "a" ? 3 : 2));
    if ((this.je(k, /^(?:in|and)$/) && (this.enota(k + 2) === "min" || this.je(k + 1, /^(?:cetrt|tricetrt|quarter)$/))) || !Number.isInteger(minut)) return this.neznano(k);
    if (this.je(k, /^(?:ali|or|do|to|-)$/) && this.stevilo(k + 1) !== null && !this.stvar(k + 2)) return this.neznano(k + 2); // »vsako uro ali dve«
    return this.P({ kaj: "interval", minut }, k);
  }
  poEnoti(e: Enota, n: number, k: number): [ClenP, number] {
    if (e === "min" || e === "ura") return this.interval(n * (e === "ura" ? 60 : 1), k);
    return n === 1 && e !== "dalje" ? this.P({ kaj: e }, k) : this.neznano(k);
  }
  /** Pol ure, cetrt ure, half an hour; »pol leta« je neznano. */
  delEnote(i: number): [ClenP, number] | null {
    const tri = this.b(i) === "tri" && this.b(i + 1) === "cetrt";
    const m = this.je(i, /^(?:pol|half)$/) ? 30 : tri || this.b(i) === "tricetrt" ? 45 : this.je(i, /^(?:cetrt|quarter)$/) ? 15 : 0;
    if (!m) return null;
    let k = tri ? i + 2 : i + 1;
    while (this.je(k, /^(?:an?|of)$/)) k++;
    const e = this.enota(k);
    return !e ? null : e === "ura" ? this.interval(m, k + 1) : this.neznano(k + 1);
  }
  danNa(i: number, kratica: boolean): { dan: number; mnozina: boolean } | null {
    const w = this.b(i);
    return dan(w) ?? (kratica && KRATICE_DNI[w] !== undefined ? { dan: KRATICE_DNI[w]!, mnozina: false } : null);
  }
  /** Dnevi od i: en dan, razpon (ponedeljek-petek = delovniki) ali nastevanje (rutina ga ne zmore). */
  dnevi(i: number, kratica: boolean): [ClenP, number] | null {
    const d = this.danNa(i, kratica);
    if (!d) return null;
    const p = this.b(i + 1) === "." && KRATICE_DNI[this.b(i)] !== undefined ? i + 2 : i + 1;
    if (this.je(p, /^(?:-|–|—|do|to|through|thru|till|until)$/)) {
      const d2 = this.danNa(p + 1, true);
      if (!d2 && blizuDneva(this.b(p + 1))) return this.neznano(p + 2); // »od ponedeljka do pteka«
      if (d2) return this.P({ kaj: d.dan === 1 && d2.dan === 5 ? "delovniki" : "neznano" }, p + 2);
    }
    let k = p;
    let vec = false;
    for (;;) {
      let m = k;
      while (this.je(m, /^(?:,|in|ter|ali|oziroma|pa|and|or|&|\/|\+|se|tudi|ob|on)$/) || VSAK.test(this.b(m))) m++;
      if (m === k || !(this.danNa(m, true) || blizuDneva(this.b(m)))) break; // »v ponedeljek in čertek«
      vec = true;
      k = m + 1;
    }
    // »ob nedeljah in praznikih«
    let m = k;
    while (this.je(m, /^(?:,|in|ter|ali|pa|and|or|&|\/|\+|ob|on)$/)) m++;
    if (m > k && this.je(m, /^(?:praznik|vikend|del[oa]vni|prost|holiday|weekend|weekday)/)) [vec, k] = [true, m + 1];
    const vMesecu = this.je(k, /^(?:v|of|in)$/) && this.je(this.je(k + 1, /^(?:the|each|every|vsakem)$/) ? k + 2 : k + 1, /^(?:mesec|month)/);
    return vec || vMesecu ? this.neznano(k) : this.P({ kaj: "vtednu", dan: d.dan }, k);
  }
  /** »delovnik«, »delovni dan«, »business day«: mesto za izrazom ali null. */
  delovniki(i: number): number | null {
    return DELOVNI.test(this.b(i)) ? i + 1 : this.je(i, /^(?:delovn(?:i|e|ih|em)|working|business|work)$/) && this.enota(i + 1) === "dan" ? i + 2 : null;
  }
  jeVsak(i: number): boolean {
    return VSAK.test(this.b(i));
  }
  /** Izraz tik za »vsak«/»every« (i je prva beseda za njim). */
  poVsak(i0: number): [ClenP, number] | null {
    const i = this.je(i0, /^(?:posamez\p{L}*|bozji|single)$/u) ? i0 + 1 : i0;
    const w = this.b(i);
    const pol = this.delEnote(i);
    if (pol) return pol;
    const del = this.delovniki(i);
    if (del !== null) return this.P({ kaj: "delovniki" }, del);
    const dn = this.dnevi(i, true);
    if (dn && !(STEVILA[w] !== undefined && this.enota(i + 1))) return dn; // »vsakih pet minut« ni petek
    if (DELI_PONAVLJANJA[w]) return this.P({ kaj: "del", del: DELI_PONAVLJANJA[w]! }, i + 1);
    const pd = PRIDEVNIKI_DNI.find(([re]) => re.test(w));
    if (pd && DELI_PONAVLJANJA[this.b(i + 1)]) return this.P({ kaj: "vtednu", dan: pd[1] }, i + 2, { del: DELI_PONAVLJANJA[this.b(i + 1)]! });
    if (this.je(i, /^(?:polnoc|poldne|midnight|noon)$/)) return this.P({ kaj: "dan" }, i); // »vsako polnoč«: ura sledi
    if (MESECI.has(w) && w !== "may") return this.neznano(i + 1); // »vsak marec«, »every March«
    const n = this.stevilo(i);
    if (this.steva(i) && (this.je(i + 1, /^(?:st|nd|rd|th)$/) || this.b(i + 1) === ".")) return this.neznano(i + 2); // »vsakega 1. v mesecu«
    const red = /^(.+)ega$/.exec(w)?.[1];
    if (red && (URE[`${red}i`] !== undefined || /(?:dvajset|trideset)$/.test(red)) && !this.stvar(i + 1)) return this.neznano(i + 1); // »vsakega petega plačaj«, ne »vsakega petega kupca«
    if (n !== null && this.je(i + 1, /^(?:do|ali|to|or|-|–)$/) && this.stevilo(i + 2) !== null && this.enota(i + 3)) return this.neznano(i + 4); // »vsaki dve do tri ure«
    if (n !== null && this.enota(i + 1)) return this.poEnoti(this.enota(i + 1)!, Number.isNaN(n) ? Number(w.replace(",", ".")) : n, i + 2);
    if (w === "dne") return this.P({ kaj: "dan" }, i + 1);
    if (n !== null && this.je(i + 1, /^(?:m|mi|mn|mint|minu\p{L}*|'|s|sek)$/u)) return this.neznano(i + 2); // »vsakih 10 m«, »vsakih 10'«
    if (n !== null && URE[w] === undefined) return null; // »vsakih 5 datotek«
    if (this.enota(i)) return this.poEnoti(this.enota(i)!, 1, i + 1);
    if (/^(?:now|so|once)$/.test(w) && this.en) return this.neznano(this.je(i + 1, /^(?:and|often|in)$/) ? (this.je(i + 2, /^(?:then|again|a)$/) ? (this.b(i + 3) === "while" ? i + 4 : i + 3) : i + 2) : i + 1); // »every now and then«, »every so often«, »every once in a while«
    if (w === "time") return this.P({ kaj: "neznano" }, i + 1, { vsakic: true });
    if (/^(?:toliko$|ponedel|tork|torek|sred[aoe]|cet[er]rt|petk|petek|sobot|nedel)/.test(w) || w === "zadnjega") return this.neznano(i + 1); // »vsak ponedelek«, »vsakega zadnjega«
    // »vsak drugi dan«, »vsako polno uro«, »vsak konec tedna«, »vsakih nekaj ur«, »every last Friday«: med »vsak« in enoto je dolocilo
    for (const k of [i + 1, i + 2]) {
      const vmes = this.b(k - 1);
      if (VSAK.test(vmes) || ((/^[.,;:]$/.test(vmes) || PREDLOGI.has(vmes)) && !(k === i + 2 && vmes === "of"))) break; // »v vsaki sobi vsak dan«: drugi »vsak« je svoj izraz
      if (this.enota(k) || dan(this.b(k)) || DELI_PONAVLJANJA[this.b(k)] || this.delovniki(k) !== null) return this.neznano(k + 1);
    }
    if (/^\p{L}{2,}$/u.test(w) && PO_VSAK.some((x) => skoraj(w, x))) return this.neznano(i + 1); // »vsak dna«
    return this.je(i, /^(?:prvi|zadnji|first|last)$/) && this.je(i + 1, /^(?:v|of)$/) ? this.neznano(i + 1) : null;
  }
  /** Obdobje za ponavljanjem in znesek (»vsako uro 1 EUR« je cena, ne urnik). */
  zObdobjem(r: [ClenP, number] | null): Najden {
    if (!r) return null;
    const [c, k] = r;
    if (this.steva(k) && VALUTE.has(this.b(k + 1))) return null;
    if (this.je(k, /^(?:v|in)$/) && this.je(k + 1, /^(?:tednu|mesecu|letu)$/)) return [{ ...c, vObdobju: true }, k + 2];
    const preteklo = this.je(k, /^(?:lani|letos)$/) || (this.je(k, /^(?:v|in)$/) && (this.je(k + 1, /^\d{4}$/) || MESECI.has(this.b(k + 1)))) || (this.b(k) === "last" && !!this.enota(k + 1));
    return preteklo ? [{ ...c, preteklo }, k] : r;
  }
  ponavljanje(i: number): Najden {
    if (this.vIzrazu(i) || this.posebej(i)) return null;
    const w = this.b(i);
    const prej = this.iz.at(-1);
    if (/^(?:v|on)$/.test(w) && prej?.v === "P" && prej.p.kaj === "teden" && dan(this.b(i + 1))) return this.dnevi(i + 1, false); // »vsak teden v petek«
    if (/^(?:vsakic|vsakokrat|vselej|whenever)$/.test(w) || (w === "vedno" && this.je(i + 1, /^(?:ko|kadar)$/))) return this.P({ kaj: "neznano" }, i + 1, { vsakic: true, ...(slog(this, i).obUri ? { obUri: true, sled: true, izvor: [this.z[i]!] } : {}) }); // »vsakič me vprašaj pred brisanjem«
    if (/^svak(?:i|a|o|e|ih|og)$/.test(w) || (/^vsak\p{L}*-\p{L}+$/u.test(w) && (!i || this.b(i + 1) === "ob"))) return this.neznano(i + 1); // hrvaško, »vsak-dan ob 7h«
    if (/^(?:vedno|zmeraj|always)$/.test(w) && ((this.je(i + 1, /^(?:ob|at)$/) && this.ura(i + 2)) || DELI[this.b(i + 1)] || (this.en && this.je(i + 1, /^(?:in|at)$/) && this.delNa(i + 1)))) return this.neznano(i + 1); // »vedno ob 7h preveri«, »vedno zjutraj«
    if (/^(?:vedno|zmeraj|zmerom|always)$/.test(w)) {
      const skrb = this.z.slice(0, i).some((x, k) => /^(?:skrbi|poskrbi|pazi|glej|zagotovi|ensure|keep)$/.test(x.b) || (x.b === "sure" && this.b(k - 1) === "make")) && !this.z.some((x) => DEL_IZDELKA.test(x.b)); // »skrbi, da je mapa vedno pospravljena«
      return this.P({ kaj: "neznano" }, i + 1, { obrobno: true, sled: true, ...(skrb ? {} : { obCasu: true }), izvor: [this.z[i]!] });
    }
    if (w === "m-f") return this.P({ kaj: "delovniki" }, i + 1);
    if (/^(?:bi|semi|dvo|pol)-?(?:weekly|monthly|daily|annually|tedensko|mesecno|letno|dnevno)$/.test(w)) return this.neznano(i + 1);
    if (this.z[i]!.velika && (!this.en || this.jeVsak(i)) && this.je(i - 1, /^(?:map[aoie]|datotek\p{L}|pesem|pesmi|film|knjig[ao]|album|oddaj[ao]|projekt|dokument|igr[ao]|clanek|roman|skladb[ao]|video|zgodb[ao]|poglavje|epizod[ao]|podkast|naslov|folder|song|file|book|movie|album|article|document|page|chapter|episode|podcast|playlist|poem|story|track|note|titled|called|stolp(?:ec|ca|cu)|razdel(?:ek|ka)|zavih(?:ek|ka)|column|section|tab)$/u)) return null; // »odpri mapo Vsak dan«
    if (this.jeVsak(i)) {
      const pred = this.b(i - 1);
      // »ob vsakem zagonu«, »pred vsako polno uro«, »po vsakem sestanku«, »on every login«: ponavljanje po dogodku
      if (/^(?:ob|pred|po|med|at|before|after|between)$/.test(pred) && DELI_BESEDILA.test(this.b(this.stevilo(i + 1) !== null ? i + 2 : i + 1))) return null; // »pred vsako vrstico dodaj številko«, »po vsakih 100 besedah«
      if (/^(?:ob|pred|po|at|before|after)$/.test(pred) || (/^(?:med|during)$/.test(pred) && this.trenutek(i + 1)) || (pred === "za" && /im$/.test(w)) || (pred === "on" && DOGODKI_EN.test(this.b(i + 1)))) return this.poVsak(i + 1) ? this.neznano(this.poVsak(i + 1)![1]) : this.neznano(i + 2);
      if (/^(?:v|in)$/.test(pred) && this.enota(i + 1)) return this.neznano(i + 2); // »v vsakem tednu«
      if (/^vsakim$/.test(w) && this.je(i - 1, /im$/)) return null; // »koledar z označenim vsakim petkom«
      if (this.en && PRIDEVNIKI_POROCIL.test(this.b(i + 1)) && !DELI_PONAVLJANJA[this.b(i + 1)] && this.stvar(i + 2)) return null; // »rename every weekly report«
      const cas = this.zObdobjem(this.poVsak(i + 1));
      // »check my email every day I work«: omejitev dni; »every day I want you to check ...« je prosnja
      if (this.en && cas && /^(?:i|i'm|we|we're|it|it's|he|she|they|that)$/.test(this.b(cas[1])) && cas[0].v === "P" && cas[0].p.kaj !== "interval" && !this.je(cas[1] + 1, /^(?:want|need|would|wish|expect|like|love|prefer|have|must|should|get|also)$/)) return this.P({ kaj: "neznano" }, cas[1], { vsakic: true });
      // »pregled pošte za vsak dan ob 7h«, »nastavi budilko za vsak dan« je urnik; »tabela za vsak mesec« lastnost; »izpiši opomnike za vsak dan ob 7h« imenuje obstojece
      if (/^(?:za|for)$/.test(pred)) return cas && (this.zaCas(i) ?? (this.zaCas(i) !== null && this.urniIzraz(cas[1]))) ? cas : null;
      if (pred === "of" && cas && (this.je(i - 2, /^(?:end|start|beginning|middle|first|last|st|nd|rd|th)$|day$/) || (this.b(i - 3) === "the" && this.je(i - 4, /^(?:on|at|by)$/)))) return this.neznano(cas[1]); // »at the end of every week«
      // »od vsakega računa« je lastnost, »na vsaki dve uri« in »turn the lights on every day« pa ponavljanje; slovenski »in vsak petek« ni angleški »in every«
      return (this.en ? /^(?:of|per|from|with)$/ : /^(?:pri|v|iz|od|o|s|z|k|med|brez)$/).test(pred) ? null : cas;
    }
    return this.poDnevih(i) ?? this.poKolicini(i) ?? this.poPrislovu(i);
  }
  /** Pred »za«/»for« je nekaj, kar se nastavi na cas (»nastavi budilko za ...«). undefined: ne vem; null: ureja obstojece (»izpiši opomnike za ...«). */
  zaCas(i: number): true | undefined | null {
    const pred = this.z.slice(0, i);
    const budilka = pred.some((x) => BUDILKA.test(x.b));
    if (pred.some((x) => UPRAVLJANJE.has(x.b) && !/^(?:vklopi|enable)$/.test(x.b)) && (budilka || pred.some((x) => /^(?:rutin|routin)/.test(x.b)))) return null;
    return budilka || this.je(i - 2, /^prosi(?:m|l|la)$/) || (pred.some((x) => /^(?:nastavi|razporedi|nacrtuj|schedule|set)$/.test(x.b)) && pred.some((_x, k) => dejanje(this, k))) ? true : undefined;
  }
  /** Ponavljanje iz dni: »ob petkih«, »delovnike«, »med tednom«, »on Mondays«, »od ponedeljka do petka«, »ponedeljek, sreda in petek«. */
  poDnevih(i: number): Najden {
    const w = this.b(i);
    const predlog = /^(?:ob|on|at)$/.test(w) || (w === "po" && this.je(i + 1, /^(?:delovnikih|delavnikih|vikendih|sobotah|nedeljah)$/));
    const k = predlog ? i + 1 : i;
    const d = dan(this.b(k));
    if (/^(?:na|v)$/.test(w) && this.je(i + 1, /^(?:del[oa]vnik(?:e|ih)|delovn(?:e|ih))$/) && this.delovniki(i + 1) !== null && !this.je(i + 2, /^(?:dan|dneva)$/)) return this.P({ kaj: "delovniki" }, this.delovniki(i + 1)!); // »na delavnike«, »na delovne dni«
    // »nastavi budilko za delavnike ob 6.45«; »načrt za delavnike« je lastnost
    if (w === "za" && this.zaCas(i + 1)) {
      const del = this.delovniki(i + 1);
      if (del !== null) return this.je(i + 1, /(?:ke|ne)$/) ? this.P({ kaj: "delovniki" }, del) : this.neznano(del);
      if (this.je(i + 1, /^(?:ponedeljke|torke|srede|cetrtke|petke|sobote|nedelje)$/)) return this.dnevi(i + 1, false);
      if (this.je(i + 1, /^(?:vikend|vikende|praznike|jutra|vecere)$/)) return this.neznano(i + 2);
    }
    if (/^(?:na|ob)$/.test(w) && this.b(i + 1) === "delovni" && this.b(i + 2) === "dan") return this.neznano(i + 3); // »na delovni dan ob 7h«: en ali vsi
    // »ob prostih dneh«, »on rainy days«, »v sodih tednih«
    if (/^(?:ob|v|on|in)$/.test(w)) for (let m = i + 2; m <= i + 3; m++) if (this.je(m, this.en ? /^(?:days|weeks|mornings|evenings|nights|weekends)$/ : /^(?:dneh|dnevih|tednih|vecerih|jutrih)$/)) {
      if (this.stevilo(m - 1) === null && !CAS_PODATKOV.test(this.b(m - 1)) && !this.je(i + 1, /^(?:the|vseh|teh|tistih|nekaj|those|these|recent|past|last|few|zadnjih)$/) && this.delovniki(m - 1) === null) return this.neznano(m + 1);
      break;
    }
    // »petke ob 15h pošlji«, »ponedeljki ob 7h: ...«, »čez vikende«
    if (!predlog && d && /(?:ke|ki|kom|te|de|je)$/.test(w) && this.b(i + 1) === "ob" && !this.je(i - 1, /^(?:do|od|iz|za|pred|po|v|s|z|med|cez|brez|vse|razen)$/)) return this.P({ kaj: "vtednu", dan: d.dan }, i + 1);
    if (/^(?:cez|med|over|during)$/.test(w) && this.je(i + 1, /^(?:vikende|vikendi|praznike|prazniki|weekends|holidays)$/)) return this.neznano(i + 2);
    if (/^(?:vikendi|prazniki|jutra|vecere|veceri)$/.test(w) && this.b(i + 1) === "ob") return this.neznano(i + 1);
    if (w === "med" && this.delovniki(i + 1) !== null) return this.P({ kaj: "delovniki" }, this.delovniki(i + 1)!); // »med delovniki«
    if (/^(?:vsa|vse)$/.test(w) && this.je(i + 1, /^(?:jutra|vecere|noci|popoldneva|dopoldneva)$/)) return this.je(i + 2, /^ob$/) ? this.P({ kaj: "del", del: DELI_PONAVLJANJA[this.b(i + 1)] ?? "zvecer" }, i + 2) : this.neznano(i + 2);
    if (d?.mnozina) return this.zObdobjem(predlog || this.en ? this.dnevi(k, false) : this.neznano(k + 1));
    if (/^(?:vse|vseh|all)$/.test(w)) {
      // »vse petke ob 7h« je urnik; brez ure (»izpiši vse dni«) je lahko predmet, zato vprasanje
      const del = this.delovniki(i + 1);
      const dv = dan(this.b(i + 1));
      const kon = del ?? (dv || this.je(i + 1, /^(?:dni|dneve|dnevi|days|vikende|praznike|vecere|noci|weekends|holidays)$/) ? i + 2 : null);
      if (kon !== null) return !this.je(kon, /^(?:ob|at)$/) ? this.neznano(kon) : del !== null ? this.P({ kaj: "delovniki" }, kon) : dv ? this.P({ kaj: "vtednu", dan: dv.dan }, kon) : this.je(i + 1, /^(?:dn|days)/) ? this.P({ kaj: "dan" }, kon) : this.neznano(kon);
    }
    if (w === "med" && this.b(i + 1) === "tednom") return this.P({ kaj: "delovniki" }, i + 2);
    // tozilnik mnozine brez predloga (»delovnike ob 8h preveri«, »sobote ob 10h«) samo na zacetku ali tik ob casu, sicer je predmet
    const prosto = !this.je(i - 1, /^[\p{L}\d]/u) || (this.iz.at(-1)?.v ?? "loc") !== "b";
    if (predlog || this.en || prosto) {
      const del = this.je(k, /^(?:delovnikih|delavnikih|delovnike|delavnike|weekdays|workdays|delovnih|delovne|working|business)$/) || (this.je(k, /^del[ao]vnik$/) && this.b(k + 1) === "ob") ? this.delovniki(k) : null;
      if (del !== null) return this.P({ kaj: "delovniki" }, del);
      if (this.je(k, /^(?:vikendih|praznikih|vikende|praznike|weekends|holidays)$/)) return this.neznano(k + 1);
      if (!predlog && this.je(k, /^(?:ponedeljke|torke|cetrtke|petke)$/)) return this.dnevi(k, false);
    }
    if (predlog && this.b(k) === "koncih") return this.neznano(k + 2);
    if (this.je(k, /^(?:mornings|afternoons|evenings|nights)$/) || (predlog && this.je(k, /^(?:jutrih|vecerih|popoldnevih|noceh)$/))) return this.P({ kaj: "del", del: DELI_PONAVLJANJA[this.b(k)]! }, k + 1);
    // »v ponedeljek, sredo in petek«: tri dni v tednu je najbrz ponavljanje (vprasanje), dva sta lahko ta teden
    if (/^(?:v|on)$/.test(w) || dan(w)) {
      let n = 0;
      let m = dan(w) ? i : i + 1;
      while (dan(this.b(m))) {
        n++;
        m++;
        while (this.je(m, /^(?:,|in|ter|pa|and|v|on)$/) && n) m++;
      }
      if (n >= 3) return this.neznano(m);
    }
    const od = /^(?:od|med|from|between)$/.test(w) ? i + 1 : i;
    if (this.danNa(od, true) && !this.je(i - 1, /^(?:v|on|za|iz|o|for)$/)) {
      const r = this.dnevi(od, true);
      const kratica = od === i && dan(w) === null && !this.je(i + 1, /^(?:-|–|—|do|to|,|\/|\.)$/) && !(this.je(i + 1, /^(?:in|ter|and|&|through|thru)$/) && this.danNa(i + 2, true)); // »pon in pet«
      if (r && r[0].p.kaj !== "vtednu" && !kratica) return this.P(r[0].p, r[1], this.iz.at(-1)?.v === "P" ? {} : { obseg: true }); // »vsak dan od ponedeljka do petka« je urnik
    }
    return null;
  }
  /** Ponavljanje iz stevila: »na 20 minut«, »dvakrat na dan«, »3 novice na dan«, »prvega v mesecu«. */
  poKolicini(i: number): Najden {
    const w = this.b(i);
    if (w === "a" && this.je(i + 1, /^(?:couple|few|dozen|hundred)$/)) return this.poKolicini(i + 1); // »a couple of times a day«
    const nastavlja = this.z.slice(0, i).some((x) => NASTAVITVE.has(x.b));
    if (w === "na" && !nastavlja) {
      const pol = this.delEnote(i + 1);
      if (pol) return pol;
      const n = this.stevilo(i + 1);
      const e = this.enota(i + 2);
      // »posojilo 10000 na 5 let« je rok; »na 3 mesece pošlji račun« ponavljanje
      const rok = e === "dalje" && this.iz.at(-1)?.v === "b" && !MASILA.has(this.b(i - 1));
      if (n !== null && e && !rok && !DELI[this.b(i + 3)]) return n === 1 && e !== "min" ? this.neznano(i + 3) : this.poEnoti(e, n, i + 3);
      if (this.je(i + 1, /^(?:nekaj|par)$/) && /^(?:min|ura)$/.test(e ?? "")) return this.neznano(i + 3); // »na nekaj ur preveri«
      if (n !== null && this.je(i + 2, /^(?:-|–|do|ali)$/) && this.stevilo(i + 3) !== null && /^(?:min|ura|dan)$/.test(this.enota(i + 4) ?? "")) return this.neznano(i + 5); // »na 30-40 minut preveri«
      // »preveri strežnik na uro«; »cena na uro« je mera
      if (this.je(i + 1, /^(?:uro|urico)$/) && !this.je(i - 1, /^(?:cen|porab|plac|postavk|strosk|zasluz|hitrost|obrat|kos|\d)/) && ![2, 3].some((k) => this.steva(i - k)) && !VALUTE.has(this.b(i - 1)) && !MERE.has(this.b(i - 1)) && !this.z.slice(0, i).some((x) => VPRASALNICE.has(x.b) || /^(?:izracunaj|sestej|primerjaj)$/.test(x.b))) return this.neznano(i + 2);
    }
    // »plačuj 10 EUR na mesec«; »najdi naročnino do 10 EUR na mesec« je cena
    if (/^(?:na|per|a)$/.test(w) && this.je(i + 1, /^(?:teden|mesec|leto|week|month|year)$/) && VALUTE.has(this.b(i - 1)) && this.steva(i - 2) && !this.je(i - 3, /^(?:do|pod|under|below|to|za|for)$/) && this.z.slice(0, i).some((x) => /^(?:placaj|placuj|nakazi|nakazuj|prenesi|varcuj|pay|transfer|donate)$/.test(x.b))) return this.neznano(i + 2);
    // narocena kolicina na obdobje, ne »5 EUR na dan« ali »10 km na dan«
    if (/^(?:na|per|a)$/.test(w) && this.je(i + 1, /^(?:dan|teden|mesec|uro|day|week|month|hour)$/) && this.stevilo(i - 2) !== null && !VALUTE.has(this.b(i - 1)) && !MERE.has(this.b(i - 1)) && !this.je(i - 3, /^(?:najvec|vsaj|najmanj|max|most|least|to|do)$/) && !nastavlja && !this.z.slice(0, i).some((x) => VPRASALNICE.has(x.b))) return this.neznano(i + 2);
    const n = this.stevilo(i);
    const kratnik = KRAT.test(w) ? [/^(?:enkrat|once)$/.test(w) ? 1 : 2, i + 1] : (n !== null || this.je(i, /^(?:several|many|few|multiple|dozen)$/)) && this.je(i + 1, /^(?:x|krat|×|times?)$/) ? [n ?? 2, i + 2] : this.b(i) === "couple" && this.b(i + 1) === "of" && this.b(i + 2) === "times" ? [2, i + 3] : n !== null && this.b(i + 1) === "-" && this.b(i + 2) === "krat" ? [n, i + 3] : null;
    if (kratnik) {
      const k = this.je(kratnik[1]!, /^(?:na|v|a|an|per|each|every)$/) ? kratnik[1]! + 1 : kratnik[1]!;
      const pris = PRISLOVI[this.b(k)];
      const e = k > kratnik[1]! ? this.enota(k) : pris && pris !== "neznano" ? pris : undefined;
      if (pris === "neznano" || (k > kratnik[1]! && !e && (this.je(k, /^(?:dnevu|tednu|mesecu|letu)$/) || CAS_ZA_VSAK.test(this.b(k)) || CAS_OMEJI.test(this.b(k))))) return this.neznano(k + 1); // »dvakrat mesečno vreme«, »enkrat v tednu«, »once a quarter«
      if (e) return kratnik[0] === 1 ? this.zObdobjem(this.poEnoti(e, 1, k + 1)) : this.neznano(k + 1);
      if (/^(?:vec|nekaj|veliko|mnogo|pogosto|nesteto)krat$|^(?:several|many|few|multiple)$/.test(w)) return this.P({ kaj: "neznano" }, kratnik[1]!, { sled: true }); // »večkrat preveri pošto«
      return kratnik[0]! > 1 ? [{ v: "N", moc: 2 }, kratnik[1]!] : null; // »vsak dan dvakrat preveri«
    }
    // »tri dni v tednu«, »5 days a week«; »načrt za tri dni v tednu« je vsebina
    if (n !== null && this.enota(i + 1) === "dan" && this.je(i + 2, /^(?:v|na|a|per|each|every)$/) && this.je(i + 3, /^(?:tednu|teden|mesecu|mesec|letu|leto|week|month|year)$/) && !this.je(i - 1, /^(?:za|for)$/)) return this.neznano(i + 4);
    // »naslednje tri dni ob 7h preveri«, »tri dni zapored«: omejeno ponavljanje; »vreme naslednjih 5 dni« je vsebina
    const vsebina = [i - 1, i - 2].some((k) => PRIHODNJE.test(this.b(k)));
    if (w === "for" && !vsebina && this.je(i + 1, /^(?:the|next)$/) && this.je(i + 2, /^(?:next|coming|following|\d+|two|three|four|five|six|seven|ten)$/)) {
      const m = [i + 2, i + 3, i + 4].find((k) => /^(?:dan|teden|dalje)$/.test(this.enota(k) ?? ""));
      if (m !== undefined && this.je(m, /s$/)) return this.neznano(m + 1); // »for the next 5 days check my email«
    }
    const st = this.je(i, /^(?:naslednj(?:e|ih)|prihodnj(?:e|ih)|next)$/) ? i + 1 : i;
    if ((this.stevilo(st) ?? 0) > 1 && /^(?:dan|teden|dalje)$/.test(this.enota(st + 1) ?? "") && !this.je(i - 1, /^(?:za|iz|o|od|s|z|zadnj\p{L}*|for|of|last|past)$/u)) {
      const zacetek = !this.iz.length || this.iz.at(-1)!.v === "loc" || MASILA.has(this.b(i - 1));
      if (this.je(st + 2, /^(?:zapored|zaporedoma|straight)$/) || (this.b(st + 2) === "in" && this.b(st + 3) === "a") || (st > i && (zacetek || !vsebina || this.b(st + 2) === "ob"))) return this.neznano(st + 2);
    }
    // »prvega v mesecu«, »ob prvem v mesecu«, »v prvem tednu v mesecu«; »račune za prvi teden v mesecu« so vsebina
    const v = /^(?:ob|v|na|on|in|by)$/.test(w) ? (this.b(i + 1) === "the" ? i + 2 : i + 1) : i;
    if (this.je(v, /ega$|^(?:zadnj|prv|drug|tretj|cetrt)(?:i|a|o|e|em|ih)$|^(?:first|last|second|third|fourth)$|^\d{1,2}$/) && !this.je(this.b(i - 1) === "the" ? i - 2 : i - 1, /^(?:za|iz|o|od|s|z|for|about|from)$/)) {
      let k = this.steva(v) && this.je(v + 1, /^(?:\.|st|nd|rd|th)$/) ? v + 2 : v + 1;
      if (/^(?:dan|teden)$/.test(this.enota(k) ?? "") || dan(this.b(k)) || this.je(k, /^(?:dnev|tedn|vikend|weekend)/)) k++;
      const m = this.je(k + 1, /^(?:the|every|each|vsakem)$/) ? k + 2 : k + 1;
      if (this.je(k, /^(?:v|of)$/) && this.je(m, /^(?:mesecu|tednu|letu|month|week|year)$/) && !MESECI.has(this.b(m + 1))) return this.neznano(m + 1);
    }
    return null;
  }
  /** Množina ob naročilu je delo za naprej: »delaj redne kopije«, »želim tedenska poročila«, »I want nightly backups«; »izbriši tedenska poročila« imenuje obstoječa. */
  redna(i: number): boolean {
    const w = this.b(i);
    if (!PRIDEVNIKI_POROCIL.test(w) && !(this.en ? /^(?:regular|periodic|recurring|automatic|automated)$/ : /^(?:redn|obcasn|samodejn|avtomatsk|periodicn)(?:e|a)$/).test(w)) return false;
    const s = [i + 1, i + 2, i + 3].find((k) => this.stvar(k) || dejanje(this, k)) ?? -1;
    const glava = this.en ? /[^s]s$/.test(this.b(s + 1)) && this.stvar(s + 1) ? s + 1 : s : s;
    const mnozina = this.en ? /[^s]s$/.test(this.b(glava)) && this.b(glava) !== "news" : /e$/.test(w) || (/a$/.test(w) && [s, s + 1].some((k) => this.je(k, /(?:cila|vila|stila|nja|tja)$/)));
    const pred = this.z.slice(0, i).map((x) => x.b);
    const nedovrsni = !this.en && pred.some((x) => NEDOVRSNI.has(x) || NEDOVRSNI_OB_URI.has(x)) && (!/o$/.test(w) || this.je(s, /(?:o|je)$/)); // »pripravljaj dnevno poročilo«; »poročaj dnevno o prodaji« je prislov
    const za = (this.en ? /^(?:of|in|from|about|for|with|into|to)$/ : /^(?:o|v|iz|s|z|od|do|pri|na|za|po|med)$/).test(pred.at(-1) ?? "") && !(pred.at(-1) === "za" && /^(?:poskrbi|skrbi)$/.test(pred.at(-2) ?? ""));
    return s >= 0 && (mnozina || nedovrsni) && !za && (nedovrsni || pred.some((x, k) => (this.en ? /^(?:send|give|make|create|write|prepare|generate|do|email|run|start|schedule|provide|deliver|produce|compile|want|need|enable|activate|like|love|receive|get|set)$/.test(x) || (x === "on" && pred[k - 1] === "turn") : /^(?:delaj|naredi|izdeluj|izvajaj|ustvarjaj|ustvari|uvedi|vpelji|vzpostavi|nastavi|razporedi|vklopi|omogoci|aktiviraj|poskrbi|skrbi|zagotovi|pripravljaj|posilja\p{L}*|prejema\p{L}*|dobiva\p{L}*|dobiti|hocem|zelim|rabim|potrebujem|narocam|rada?|ime(?:ti|l|la))$/u.test(x))))
      && !this.je(i - 1, /^(?:the|these|those|all|vse|vsa|te|tiste)$/);
  }
  /** Razvrstitev: »razvrsti račune, vsak mesec posebej«, »put each month in its own folder«. */
  posebej(i: number): boolean {
    const k = this.je(i + 2, /^(?:naj|bo|je|is|should|goes)$/) ? i + 3 : i + 2;
    const m = this.je(k, /^(?:bo|be)$/) ? k + 1 : k;
    const razvrsca = this.z.slice(0, i).some((x) => /^(?:razvrsti|razporedi|razdeli|loci|sestej|prestej|izpisi|zlozi|sort|split|group|sum|count|list)$/.test(x.b));
    return VSAK.test(this.b(i)) && !!this.enota(i + 1) && ((razvrsca && this.je(m, /^(?:posebej|loceno|separately)$/)) || (this.je(m, /^(?:v|in|into|to)$/) && this.je(m + 1, /^(?:svoj\p{L}*|its|separate)$/u)));
  }
  /** Koda ali izraz (»skripta za nočno kopijo«, »cron za vsak dan ob 7h«, »fraza vsake toliko časa«): cas je njegova vsebina. */
  vIzrazu(i: number): boolean {
    const j = this.je(i - 1, /^(?:za|for|an?|the)$/) ? (this.je(i - 2, /^(?:za|for)$/) ? i - 3 : i - 2) : i - 1;
    const za = j < i - 1 && !this.je(i - 1, /^(?:an?|the)$/) || j < i - 2;
    return (za && [j, j - 1].some((k) => this.je(k, /^(?:cron\p{L}*|crontab|skript\p{L}*|script|program|programcek|kod[ao]|code|funkcij[ao]|function|regex|query|poizvedb[ao])$/u) || (this.je(k, /^(?:izraz|expression)$/) && this.je(k - 1, /^cron/))))
      || this.je(i - 1, /^(?:fraz[aeo]|izraz|rek|besedn[ao]|phrase|expression|idiom|saying|words)$/);
  }
  /** Prislov (»dnevno preveri«, »pošlji mesečno«); pridevnik (»dnevno poročilo«) ni ponavljanje, »dnevna kopija« pa je. */
  poPrislovu(i: number): Najden {
    const w = this.b(i);
    if (i && this.z[i]!.velika && this.je(i - 1, /^(?:v|na|kot|to|as|into)$/)) return null; // »preimenuj mapo Vsak dan v Dnevno«
    // »na dnevni bazi«, »on a weekly basis«
    const osnova = w === "na" ? i + 1 : w === "on" && this.b(i + 1) === "a" ? i + 2 : -1;
    if (osnova > 0 && this.je(osnova + 1, /^(?:bazi|osnovi|ravni|basis|schedule|cadence)$/)) return this.poEnoti(this.je(osnova, /^(?:dnevni|daily)$/) ? "dan" : this.je(osnova, /^(?:tedenski|weekly)$/) ? "teden" : "dalje", 1, osnova + 2);
    // »v intervalih po 10 minut«, »v razmaku dveh ur«, »at regular intervals«, »around the clock«, »kar naprej«
    // samo ob casu ali »rednih«: »ime s presledki« in »v intervalu od 1 do 10« sta vsebina
    if ((this.en ? /^(?:in|at)$/ : /^(?:v|na)$/).test(w)) for (let k = i + 1; k <= i + 4 && this.je(k, /^[\p{L}\d-]/u); k++) {
      if (!this.je(k, /^(?:interval|razmak|razmik|presledk|ritm|takt|cikl|cycle)/)) continue;
      if (this.z.slice(i + 1, k + 4).some((x) => ENOTE[x.b] || /^(?:redn|enak|dolocen|dnevn|tedensk|mesecn|regular|equal|fixed|daily|weekly|monthly)|minut|urn(?:ih|em)$/.test(x.b))) return this.neznano(k + 1);
      break;
    }
    const zveza = NEPREKINJENE_ZVEZE.exec(this.z.slice(i, i + 5).map((x) => x.b).join(" "))?.[0];
    const trajno = NEPREKINJENO.has(w) ? 1 : zveza ? zveza.split(" ").length : 0;
    // »avto za ves dan«, »an all day event«, »označi cel dan« in »stalno prebivališče« so lastnost ali predmet
    const lastnost = this.je(i - 1, /^(?:za|v|for|an?|the)$/) || this.je(i + trajno, /^(?:event|meeting|dogod)/) || (w === "cel" && !this.en && oblika(this.b(i - 1), this.z[i - 1]?.s ?? "") !== "") || STALNA_LASTNOST.test(this.b(i + 1)) || (!this.en && this.stvar(i + 1) && this.je(i + 1, /(?:o|nje|tje|sce)$/)) // »stalno besedilo«
      || (zveza === "kar naprej" && (this.z.length === 2 || this.z.some((x) => /^(?:nadaljuj|pisi|delaj|povej|pripoveduj|beri|govori|pojdi)$/.test(x.b)))); // »dobro, kar naprej piši«
    if (trajno) return lastnost || (this.z.some((x, k) => (k < i || k >= i + trajno) && TRAJNO_STANJE.test(x.b)) && !this.z.some((x) => /^(?:oceh|eye)$/.test(x.b))) ? null : this.neznano(i + trajno); // »stop« v »non stop« ni stanje
    if (w === "od" && this.b(i + 1) === "casa") return this.neznano(i + 4);
    if (w === "dan" && ((this.b(i + 1) === "za" && this.b(i + 2) === "dnem") || (this.b(i + 1) === "na" && this.b(i + 2) === "dan"))) return this.neznano(i + 3);
    // »vsakodnevno preverjanje pošte« je ponavljanje; »dnevno poročilo ob 18h«, »a daily weather report at 7« samo ob uri
    const sam = (k: number): boolean => dejanje(this, k);
    // »dnevno poročilo«, »tedensko listo« je pridevnik, »dnevno novice« in »tedensko povzetek« (ne ujema se) prislov
    const samo = !this.en && /o$/.test(w) ? [i + 1, i + 2].find((k) => !(this.stvar(k) && this.je(k, /[ks]o$|no$/) && this.stvar(k + 1))) ?? i + 1 : i + 1;
    const seUjema = this.en || !/o$/.test(w) || this.je(samo, /(?:o|nje|tje|sce|rje|cje|vreme|ime|polje|srce|ost|pot|stvar|vest|ev)$/);
    if (this.redna(i)) return this.P({ kaj: "neznano" }, i + 1, { obrobno: true, sled: true, naroceno: true, izvor: [this.z[i]!] });
    if (PRIDEVNIKI_POROCIL.test(w) && !PRISLOVI[w] && [i + 1, i + 2].some((k) => this.je(k, /^(?:kopij|backup)/))) return this.P({ kaj: "neznano" }, i + 1, { obrobno: true, ...(/a$/.test(w) ? {} : { obUri: true }), izvor: [this.z[i]!] }); // »obnovi nočno varnostno kopijo« steje samo ob uri, »tedenska kopija mape Slike« je narocilo
    const zDejanjem = (sam(i + 1) || ((this.en || !oblika(this.b(i + 1), this.z[i + 1]?.s ?? "")) && sam(i + 2))) && !this.je(i + 1, /^(?:kopij|backup|copy)/) && !this.je(i - 1, /^(?:o|v|iz|za|pri|s|z|od|do|about|of|in)$/);
    const pridevnisko = !this.en || this.je(i - 1, /^(?:an?|the|my|our|your|this|that|all|these|those|last|next|previous|any|old|more|no|every|each)$/) || UKAZI_EN.has(this.b(i - 1)) || UPRAVLJANJE.has(this.b(i - 1)); // »send me daily weather« je prislov
    if (/^(?:vsakodnevn|vsakdanj)[a-z]+$/.test(w) && zDejanjem && !this.urniIzraz(i + 1)) return this.P({ kaj: "neznano" }, i + 1, { obrobno: true });
    const obUri = { obrobno: true, obUri: true, izvor: [this.z[i]!] };
    // »nastavi tedensko preverjanje« ponavljanje naroci, »pripravi tedensko poročilo« pa eno porocilo
    const nastavi = this.z.slice(0, i).some((x) => /^(?:nastavi|razporedi|nacrtuj|uvedi|vzpostavi|schedule|set)$/.test(x.b));
    if (PRIDEVNIKI_POROCIL.test(w) && zDejanjem && seUjema && !this.urniIzraz(i + 1) && (pridevnisko || !PRISLOVI[w])) return this.P({ kaj: "neznano" }, i + 1, nastavi ? { obrobno: true, sled: true } : obUri);
    const sestavljen = /^(?:vsako|pol|eno|dvo|tri|stiri|pet|sest|deset|stirinajst|cetrt|vec|nekaj)-?(?:letno|mesecno|tedensko|dnevno|urno)$/.test(w); // »polletno«, »dvotedensko«; ne »dežurno« in »kulturno«
    const pris = PRISLOVI[w] ?? (sestavljen ? "neznano" : undefined);
    if (!pris) return null;
    let k = i + 1;
    while (this.je(k, /^(?:in|ali|ter|and|or|varnostno|varnostne)$/) || (PRISLOVI[this.b(k)] && k > i + 1)) k++;
    if (this.je(k, /^(?:kopij[oei]|backups?|copy)$/)) return this.P({ kaj: "neznano" }, k, { obrobno: true });
    const n = this.b(i + 1);
    const samostalnik = this.en ? /^\p{L}/u.test(n) && !PREDLOGI.has(n) && !MASILA.has(n) && !PODREDNI.has(n) : this.stvar(i + 1) || DEJANJA.has(n);
    const pridevnik = samostalnik && seUjema && (this.en || sestavljen || PRIDEVNIKI_POROCIL.test(w) || STALNA_LASTNOST.test(this.b(samo)) || STALNA_LASTNOST.test(n)) && !this.urniIzraz(i + 1) && !this.izven(i + 1) && (!this.en || pridevnisko);
    if (pridevnik) return this.P({ kaj: "neznano" }, i + 1, obUri); // »tedensko nakupovalno listo pripravi ob 7h«
    return pris === "neznano" ? this.neznano(i + 1) : this.zObdobjem(this.poEnoti(pris, 1, i + 1));
  }

  // ---------------------------------------------------------------- cas, ki ga urnik ne zmore
  izven(i: number): Najden {
    const N = (moc: 0 | 1 | 2, k: number): [Clen, number] => [{ v: "N", moc }, k];
    const w = this.b(i);
    const prej = this.b(i - 1);
    const vsebinski = /^(?:za|iz|o|s|z|for|of|about)$/;
    if (/^(?:razen|izvzemsi|izjemoma|except|excluding|starting|zacensi)$/.test(w)) return N(2, i + 1);
    // »for the rest of the year«, »za preostanek leta«; »koledar za preostanek tedna« je vsebina
    if (/^(?:rest|remainder|preostan\p{L}*|preostal\p{L}*)$/u.test(w) && ![2, 3].some((k) => PRIHODNJE.test(this.b(i - k)))) {
      const k = [i + 1, i + 2, i + 3].find((x) => /^(?:teden|dalje)$/.test(this.enota(x) ?? "") || CAS_OMEJI.test(this.b(x)) || MESECI.has(this.b(x)));
      if (k !== undefined) return [{ v: "N", moc: 2, trajno: true }, k + 1];
    }
    if (/^(?:samo|le|zgolj|only)$/.test(w) && (this.je(i + 1, /^(?:ob|v|on|at|vikende|delovnike|delavnike|zjutraj|zvecer)$/) || dan(this.b(i + 1)) || VSAK.test(this.b(i + 1)))) return N(2, i + 1);
    if (w === "brez" && this.je(i + 1, /^(?:vikend|nedelj|sobot|praznik)/)) return N(2, i + 2);
    // izjema: »a ne ob dopustu«, »but not on weekends«
    const ne = /^(?:ne|not|never|nikoli)$/;
    if (ne.test(w) && !this.je(i + 1, ne) && this.najdi(this.b(i + 1) === "pa" ? i + 2 : i + 1)) return N(2, i + 1); // najvec en korak naprej (»ne ne ne ...«)
    if (/^(?:poleti|pozimi|spomladi|jeseni)$/.test(w) || (/^(?:lih|sod)(?:i|e|ih)$/.test(w) && this.enota(i + 1))) return N(2, i + 1); // »pozimi«, »lihi teden«
    if (/^(?:podnevi|navsezgodaj|zarana)$/.test(w)) return N(1, i + 1);
    if (DEL_PODOBEN.test(w) && !PRIDEVNIKI_POROCIL.test(w)) return N(2, i + 1);
    if (/^(?:od|from)$/.test(w) && this.je(i + 1, /^(?:zdaj|danes|now|today)$/)) return null; // »računi od danes«
    if (/^\p{No}|^(?!\d)\p{Nd}/u.test(w)) return N(1, i + 1); // stevka druge pisave
    // napacno zapisan predlog: »vsak dan b 7 preveri«, »vsak dan on 7h«
    if (this.iz.at(-1)?.v === "P" && /^\p{L}{1,3}$/u.test(w) && !this.en && !MASILA.has(w) && (w === "on" || !PREDLOGI.has(w)) && !oblika(w, this.z[i]!.s) && this.steva(i + 1) && !this.stvar(i + 2)) return N(1, i + 2);
    const pas = this.iz.some((c) => c.v === "U" || c.v === "P") ? casovniPas(this, i) : 0;
    if (pas > i + 1 || (pas && this.iz.at(-1)!.v !== "b")) return N(2, pas); // »(EST)«, »po newyorškem času«; »pošlji ET« brez ure ni pas
    if (/^(?:med|between)$/.test(w)) {
      const a = this.ura(i + 1);
      const v = a && this.je(this.pika(a.k), /^(?:in|and)$/) ? this.ura(this.pika(a.k) + 1) : null;
      if (a && v && !this.stvar(v.k)) return N(a.trdna || v.trdna ? 2 : 1, v.k);
    }
    // »15 minut pred sestankom«, »uro prej«: odmik; »čez uro ponovno«, »še enkrat«: druga ponovitev
    const en0 = this.stevilo(i) !== null || this.je(i, /^(?:pol|cetrt|half)$/) ? i + 1 : i;
    if (/^(?:min|ura)$/.test(this.enota(en0) ?? "") && this.je(en0 + 1, /^(?:pred|prej|pozneje|kasneje|zatem|potem|nato|before|after|afterwards?|earlier|later|ahead|prior)$/)) return [{ v: "N", moc: 2, odmik: true }, en0 + 2];
    const zeUrnik = this.iz.some((c) => c.v === "P" || c.v === "U");
    if (zeUrnik && w === "cez" && this.je(i + 1, /^(?:uro|pol|nekaj)$/)) return N(2, i + 2);
    if (zeUrnik && ((w === "se" && this.je(i + 1, /^(?:enkrat|dvakrat|trikrat)$/)) || (/^(?:ponovno|znova|again)$/.test(w) && !this.je(i + 1, /^[\p{L}\d]/u)))) return this.iz.at(-1)!.v === "U" ? this.P({ kaj: "neznano" }, i + 2, { sled: true }) : N(2, i + 2); // »ob 7h preveri pošto, ob 9h pa še enkrat«
    const okvir = this.okvir(i, N);
    if (okvir) return okvir;
    if (w === "se" && this.stevilo(i + 1) !== null && /^(?:dan|teden|dalje)$/.test(this.enota(i + 2) ?? "")) return [{ v: "N", moc: 2, trajno: true }, i + 3]; // »še dva tedna«
    if (/^(?:za|for)$/.test(w)) {
      const k = this.b(i + 1) === "the" && this.je(i + 2, /^(?:next|coming|following)$/) ? i + 3 : this.je(i + 1, /^(?:an?|the|naslednj\p{L}*|next|another|se)$/u) ? i + 2 : i + 1;
      const n = this.stevilo(k) !== null ? k + 1 : k;
      if (this.b(n) === "more" || this.je(i + 1, /^(?:another|se)$/)) return this.enota(n) || this.enota(n + 1) ? N(2, n + 2) : null; // »for two more weeks«
      const nacrt = this.iz.at(-1)?.v === "b" && (/^(?:nacrt|jedilnik|meni|plan|urnik|razpored|seznam|koledar|menu|schedule)/.test(prej) || (k > i + 1 && PRIHODNJE.test(prej))); // »načrt za dva tedna« je vsebina
      if (/^(?:dan|teden|dalje)$/.test(this.enota(n) ?? "") && (n > i + 1 || this.enota(n + 1) === "dan")) return [{ v: "N", moc: 0, trajanje: !nacrt && (this.stevilo(k) !== null || this.enota(n + 1) === "dan"), trajno: !nacrt && this.en && (this.stevilo(k) ?? 0) > 1 }, this.enota(n + 1) === "dan" ? n + 2 : n + 1]; // »za mesec dni«, »za dva tedna«
    }
    if (/^(?:od|do|po|pred|from|until|till|after|before|by)$/.test(w)) return this.obdobje(i, N);
    if (PRIBLIZEK.test(w) && this.stevilo(i + 1) !== null && this.je(i + 2, /^(?:ur|urah|hours)$/)) return N(1, i + 3);
    if (/^(?:okoli|okrog|med|during|at|around)$/.test(w) && this.trenutek(i + 1)) return N(1, i + 2);
    if (w === "ob" && /^\p{L}/u.test(this.b(i + 1)) && !VSAK.test(this.b(i + 1))) return N(1, i + 2); // »ob prihodu domov«, »ob koncu dneva«
    if (/^(?:zgodaj|pozno|early|late)$/.test(w) && !DELI[this.b(i + 1)] && !this.je(i + 1, /^(?:in|ob|at)$/)) return N(1, i + 1);
    if (w === "cez" && (this.stevilo(i + 1) !== null || this.je(i + 1, /^(?:dan|noc|vikend|teden|mesec)$/))) return N(2, i + 2);
    // trajanje: »tri mesece zapored«, »5 dni«; samo tik ob ponavljanju (»datoteke, starejše od 30 dni« so vsebina)
    const starost = /^(?:od|do|po|pred|v|na|than|zadnj\p{L}*|prejsnj\p{L}*|last|past|previous|vsaj|nad|over)$/u.test(prej);
    const trajanje = Number.isInteger(this.stevilo(i)) || (this.je(i, /^(?:mesec|teden|leto)$/) && this.b(i + 1) === "dni");
    if (!starost && trajanje && /^(?:dan|teden|dalje)$/.test(this.enota(i + 1) ?? "")) return this.je(i + 2, /^(?:zapored|zaporedoma|skupaj|straight)$/) || (this.b(i + 2) === "in" && this.b(i + 3) === "a") ? N(2, i + 2) : [{ v: "N", moc: 0, trajanje: true }, i + 2];
    if (/^(?:v|dne|in|on)$/.test(w) && MESECI.has(this.b(i + 1))) return N(2, i + 2);
    if (this.steva(i) && this.b(i + 1) === "." && MESECI.has(this.b(i + 2))) return vsebinski.test(prej) || prej === "na" ? [{ v: "b", b: "§", s: "§" }, i + 3] : N(2, i + 3);
    const dm = /^(\d{1,2})\.(\d{1,2})$/.exec(w);
    const [dd, mm, kd] = dm ? [Number(dm[1]), Number(dm[2]), i + 1] : this.je(i, /^\d{1,2}$/) && this.b(i + 1) === "." && this.je(i + 2, /^\d{1,2}$/) ? [Number(w), Number(this.b(i + 2)), i + 3] : [0, 0, 0];
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 && this.b(kd) === "." && this.z[kd]!.stik && (dm ? this.iz.at(-1)?.v !== "b" : !vsebinski.test(prej))) return N(2, kd + 1);
    if ((this.steva(i) && MESECI.has(this.b(i + 1))) || (MESECI.has(w) && w !== "may" && this.steva(i + 1) && this.je(i + 1, /^\d{1,2}$/))) return vsebinski.test(prej) ? null : N(2, i + 2);
    if (/^(?:jutri|tomorrow)$/.test(w) && [prej, this.b(i + 1)].some((x) => /^(?:zacni|zacnes|pricni|start|begin)$/.test(x))) return N(2, i + 1); // »jutri začni in potem vsak dan ob 7h«
    if (/^(?:danes|vceraj|nocoj|pojutrisnjem|jutri|letos|lani|today|yesterday|tomorrow)$/.test(w)) return vsebinski.test(prej) || /^(?:od|from|since)$/.test(prej) ? null : [{ v: "N", moc: 0, enkrat: true }, i + 1];
    if (/^(?:ves|vse|vso|cel[aeio]?|whole|all)$/.test(w) && (MESECI.has(this.b(i + 1)) || this.je(i + 1, /^(?:leto|poletje|zimo|jesen|pomlad|sezono|year|summer|winter|month|week)$/))) return [{ v: "N", moc: 2, trajno: true }, i + 2]; // »ves december«
    if (/^(?:vikend|praznik|weekends?|holidays?)$/.test(w) && this.iz.length && (this.iz.at(-1)!.v !== "b" || MASILA.has(prej))) return N(2, i + 1); // »7h delovnik in 9h vikend«
    if (this.je(i, /^(?:vikend(?:i|e|ov)|praznik(?:i|e|ov)|nedelj|sobot|(?:petk|tork|cetrtk|ponedeljk)ov)$/) && !vsebinski.test(prej)) return N(2, i + 1); // »vikendi so prosti«, »mimo nedelj«
    if (/^(?:ta|tega|tem|naslednj(?:i|ega|em|ih|e)|prihodnj(?:i|ega|em|ih|e)|cel|ves|this|next|whole)$/.test(w)) {
      const k = this.stevilo(i + 1) !== null ? i + 2 : i + 1;
      const lastnost = /ega$/.test(w) && this.iz.at(-1)?.v === "b" && !MASILA.has(prej); // »povzetek tega tedna«
      if (/^(?:dan|teden|dalje)$/.test(this.enota(k) ?? "")) return vsebinski.test(prej) || lastnost ? null : [{ v: "N", moc: 2, trajno: /^(?:cel|ves|whole)$/.test(w) }, k + 1];
    }
    // enkraten dan: »v petek«, »on Friday«; »načrt za ponedeljek« in »sestanek v ponedeljek« sta vsebina
    const s = /^(?:v|on)$/.test(w) ? i + 1 : i;
    const d = dan(this.b(s));
    const ime = !this.en && s === i && this.z[i]!.velika && this.iz.at(-1)?.v === "b" && !MASILA.has(prej); // »pošlji Petku sporočilo«
    if (!d || d.mnozina || ime || vsebinski.test(prej)) return null;
    return DOGODKI.test(prej) ? [{ v: "b", b: "§", s: "§" }, s + 1] : N(2, s + 1);
  }
  /**
   * Predlog in samostalnik casa, vmes najvec dva pridevnika: »v delovnem času«, »med počitnicami«, »do konca decembra«, »during office hours«.
   * »razvrsti po času«, »stroški od marca«, »v mapo Počitnice« in »v zadnjih 24 urah« so vsebina.
   */
  okvir(i: number, N: (moc: 0 | 1 | 2, k: number) => [Clen, number]): Najden {
    const w = this.b(i);
    const zadnji = this.iz.at(-1);
    const obCasu = zadnji ? zadnji.v !== "b" || MASILA.has(zadnji.b) : w !== "za";
    // »..., konec meseca pa pošlji račun«, »decembra vsak dan ...«; »vreme konec tedna« in »računi decembra« sta vsebina
    if (!this.en && obCasu && MESECI.has(w) && /a$/.test(w)) return N(2, i + 1);
    if (!this.en && obCasu && w === "konec" && (CAS_OMEJI.test(this.b(i + 1)) || MESECI.has(this.b(i + 1)))) return N(2, i + 2);
    // slovenski »in« je veznik: »... in ob poldne vreme« je druga ura, ne okvir
    if (!(this.en ? /^(?:in|during|over|through|throughout|within|outside|until|till|from|before|after|towards?|around|at)$/ : /^(?:v|za|med|cez|skozi|preko|tekom|sredi|proti|pod|do|od|po|pred|ob|okoli|okrog|zunaj|izven|znotraj)$/).test(w)) return null;
    const clen = this.je(i + 1, /^(?:the|a|an|our|my)$/) ? i + 2 : i + 1;
    if (/^(?:za|od|from)$/.test(w) && !obCasu && !this.je(clen + 1, /^(?:naprej|dalje|on|onwards?)$/)) return null;
    for (let k = clen; k <= clen + 2; k++) {
      const x = this.b(k);
      const mesec = MESECI.has(x);
      if (mesec || CAS_OMEJI.test(x)) {
        if (w === "po" && /ih$/.test(x) && !/^(?:praznik|vikend|pocitnic)/.test(x)) return null; // »razvrsti po mesecih«
        const meja = /^(?:konc|zacetk|end|beginning)/.test(x);
        const kon = meja ? (this.je(k + 1, /^of$/) ? (this.b(k + 2) === "the" ? k + 3 : k + 2) : k + 1) : k;
        // »ob koncu vsakega tedna«, »ob koncu vsakega sestanka«; »na koncu vsakega odstavka dodaj piko« je mesto
        if (meja && VSAK.test(this.b(kon))) return this.poVsak(kon + 1) ? this.neznano(this.poVsak(kon + 1)![1]) : DOGODKI.test(this.b(kon + 1)) ? this.neznano(kon + 2) : null;
        // »do konca sestanka« ob urniku je meja, za samostalnikom vsebina (»čas do konca sestanka«)
        if (meja && !obCasu && !MESECI.has(this.b(kon)) && !CAS_OMEJI.test(this.b(kon)) && !CAS_OKVIR.test(this.b(kon))) return null;
        return [{ v: "N", moc: 2, trajno: /^(?:med|cez|skozi|preko|tekom|during|over|through|throughout|within|until|till)$/.test(w) || (w === "do" && meja) }, meja ? kon + 1 : k + 1];
      }
      if (CAS_OKVIR.test(x)) {
        if (w === "po" || (w === "za" && x !== "casa") || (/^(?:time|ur)$/.test(x) && k === clen)) return null; // »razvrsti po času«, »in time«
        const zoz = /^cas/.test(x) && k === i + 1; // »v času počitnic«, »v času kosila«
        return N(zoz && CAS_OMEJI.test(this.b(k + 1)) ? 2 : 1, zoz ? k + 2 : k + 1);
      }
      if (!/^\p{L}{2,}$/u.test(x) || CAS_PODATKOV.test(x) || VSAK.test(x) || (this.en ? UKAZI_EN.has(x) : /[ud23]/.test(oblika(x, this.z[k]!.s))) || /^(?:map|datotek|dokument|tabel|koledar|seznam|projekt|imenik|album|zvezek|folder|file|list|calendar|sheet)/.test(x)) return null;
    }
    return null;
  }
  /** »do 17h«, »od 8h do 16h«, »po 17h«, »do petka«, »do 15. decembra«, »od jutri«, »pred spanjem«; »starejše od 30 dni« ni cas. */
  obdobje(i: number, N: (moc: 0 | 1 | 2, k: number) => [Clen, number]): Najden {
    const w = this.b(i);
    if (this.en && /^(?:od|do|po|pred)$/.test(w)) return null; // »do check my email«
    const od = /^(?:od|from)$/.test(w);
    if (this.je(i + 1, /^(?:jutri|tomorrow)$/)) return N(2, i + 2);
    if (this.b(i + 1) === "the" && this.steva(i + 2) && this.je(i + 3, /^(?:st|nd|rd|th)$/)) return N(2, i + 4); // »from the 15th«
    if (od && this.je(i + 1, /^(?:vceraj|yesterday|zadnj|prejsnj|last|the)/)) return null;
    if (dan(this.b(i + 1))) return [{ v: "N", moc: 2, trajno: /^(?:until|till)$/.test(w) }, i + 2];
    if (this.je(i + 1, /^(?:sredine|the)$/) && this.je(i + 2, /^(?:meseca|tedna|leta|dneva|end)/)) return N(2, i + 3);
    const u = this.je(i - 1, /^(?:starejs|mlajs|novejs|vec|manj|daljs|krajs|vecj|manjs|older|newer|more|less|longer)/) ? null : this.ura(i + 1);
    if (u) {
      const datum = this.steva(i + 1) && this.b(u.k) === "." && !u.trdna; // »do 15.«, »do 15. decembra«
      const zaDnem = datum ? u.k + 1 : u.k;
      if (MESECI.has(this.b(zaDnem))) return N(2, zaDnem + 1);
      if (datum && this.je(zaDnem, /^\d{1,2}$/)) return N(2, this.b(zaDnem + 1) === "." ? zaDnem + 2 : zaDnem + 1); // »do 20. 12.«
      if (datum && (!this.z[zaDnem] || !this.stvar(zaDnem))) return N(2, zaDnem);
      if (this.je(u.k, /^(?:ur|urah)$/)) return od ? null : N(1, u.k + 1);
      if (this.je(u.k, /^(?:do|to|till|until|-|–)$/)) {
        const v = this.ura(u.k + 1);
        if (v && !this.stvar(v.k)) return N(u.trdna || v.trdna ? 2 : 1, v.k);
      }
      if (!this.enota(u.k) && (u.trdna || !this.stvar(u.k)) && !VALUTE.has(this.b(u.k))) return N(u.trdna || this.je(i + 1, /[.:]/) ? 2 : 1, u.k);
    }
    // »vsak dan ob 7h do izpita«, »preveri pošto do poroke«; »promet do službe«, »do Ljubljane« in »do preklica« casa ne omejijo
    const zadnja = !this.je(i + 2, /^[\p{L}\d]/u) || ["P", "U", "D", "N"].includes(this.iz.at(-1)?.v ?? "");
    if (/^(?:do|until|till)$/.test(w) && zadnja && this.je(i + 1, /^\p{L}{3,}/u) && !TRENUTKI.test(this.b(i + 1)) && !DO_KRAJA.test(this.b(i + 1)) && !this.z[i + 1]!.velika) return N(2, i + 2);
    const t = this.trenutek(i + 1) ? i + 2 : TRENUTKI.test(this.b(i + 2)) ? i + 3 : 0;
    return t && !(od && !TRENUTKI.test(this.b(t - 1))) ? [{ v: "N", moc: 1, dogodek: DOGODKI.test(this.b(t - 1)) }, t] : null;
  }
  /** »kosilom«, »sestankom«, tik za ponavljanjem pa katera koli beseda (»vsak dan med vožnjo«): trenutek, ki ni ura. */
  trenutek(i: number): boolean {
    const w = this.b(i);
    return TRENUTKI.test(w) || DOGODKI.test(w) || (this.iz.at(-1)?.v === "P" && /^\p{L}{3}/u.test(w) && !VSAK.test(w));
  }

  beri(): Clen[] {
    for (let i = 0; i < this.z.length; ) {
      const c = this.najdi(i);
      if (c) {
        this.iz.push(c[0]);
        i = c[1];
        continue;
      }
      const w = this.b(i);
      this.iz.push(/^[\p{L}\d§]/u.test(w) ? { v: "b", b: w, s: this.z[i]!.s, ...(this.z[i]!.velika && i ? { velika: true } : {}) } : { v: "loc", b: w });
      const ponavlja = poGlagolu(this, i);
      if (ponavlja) this.iz.push(ponavlja);
      i++;
    }
    return this.iz;
  }
  najdi(i: number): Najden {
    if (i >= this.z.length) return null; // »ne« na koncu stavka vpraša za mesto za koncem
    // del dneva pred uro (»zvečer ob 8h«) ali sam (»zvečer«, »in the evening«)
    const pridevnik = this.en && this.je(i, /^(?:morning|afternoon|evening|night)$/) && !["P", "U"].includes(this.iz.at(-1)?.v ?? "");
    const d = pridevnik || this.je(i - 1, /^(?:za|od|do|for)$/) ? undefined : DELI[this.b(i)];
    if (d) return this.dvakrat(i, this.urniIzraz(this.b(i + 1) === "," && this.je(i + 2, /^(?:ob|at)$/) ? i + 2 : i + 1, d) ?? [{ v: "D", del: d }, i + 1]);
    const e = this.en && this.je(i, /^(?:in|at)$/) ? this.delNa(i) : null;
    if (e) return this.dvakrat(i, [{ v: "D", del: e[0] }, e[1]]);
    // »pred vsakim spanjem«: samo ponavljanje sme prebrati »vsak«, tudi zatipkan (»at the end of eevery week«)
    const brezVsak = (n: Najden): Najden => (n && n[0].v !== "P" && this.z.slice(i + 1, n[1]).some((x, m) => VSAK.test(x.b) || !!zatipkano(this, i + 1 + m)) ? null : n);
    return this.ponavljanje(i) ?? zatipkaniDnevi(this, i) ?? predCasom(this, i) ?? this.dvakrat(i, this.urniIzraz(i)) ?? brezVsak(this.izven(i)) ?? this.golaUra(i) ?? vsakaStvar(this, i) ?? zatipkano(this, i);
  }
  /** »zjutraj in zvečer«, »ob 7h zjutraj in ob 7h zvečer«: drugi del je ponavljanje, ki ga en urnik ne zmore. */
  dvakrat(i: number, n: Najden): Najden {
    const c = n?.[0];
    // »ob 7h in 19h preveri«; »vlaki ob 7h in 9h« in »primerjaj temperaturo ob 8h in 14h« sta vsebina
    if (n && c?.v === "U" && !c.jasna && this.je(this.pika(n[1]), /^(?:in|ter|and|,|&|\+)$/) && !this.je(i - 1, /^(?:ne|not)$/) && !this.z.slice(0, i).some((x) => DOGODKI.test(x.b) || /^(?:sestej|prestej|izracunaj|primerjaj|nastej|sum|count|compare|total)$/.test(x.b))) return this.P({ kaj: "neznano" }, n[1], { sled: true });
    return (c?.v === "D" || c?.v === "U") && c.del && drugiDel(this, c.del, n![1]) ? this.P({ kaj: "neznano" }, n![1], { sled: true }) : n;
  }
}

const ZNAKI_EN = new Set("monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays saturdays sundays than morning evening afternoon noon midnight o'clock hours minutes days files delete summarize back create read archive update clean check the my at every each daily weekly hourly monthly check send and for of is are you please with from on if what how tell show i it that this an when day week month weekday weekdays we he she they there was were been has have our their his her people nobody somebody someone i've regularly often always occasionally constantly usually sometimes".split(" "));
const ZNAKI_SL = /^(?:vsak\p{L}*|ob|v|na|je|so|za|ali|pa|naj|mi|se|ne|da|ki|iz|od|po|uro|ure|dan|teden|mesec|dnevno|tedensko|enkrat|prosim)$/u;

/** Vec znacilnih besed; besede obeh slovnic se deloma prekrivajo: »do«, »so«, »in«. */
const angleski = (z: readonly Zeton[]): boolean => {
  const vec = z.filter((x) => ZNAKI_EN.has(x.b)).length - z.filter((x) => ZNAKI_SL.test(x.b)).length;
  return vec > 0 || (vec === 0 && z.some((x) => /^(?:every|each|whenever|daily|weekly|hourly|monthly)$/.test(x.b))); // »remind me every so often to stretch«
};
/** Samo jezik stavka, brez branja urnika (to je pri dolgem besedilu pocasno). */
export const jeAngleski = (besedilo: string): boolean => angleski(zetoni(brezVsebine(besedilo)));
/** Cleni stavka in jezik. */
export function casovniCleni(besedilo: string): { cl: Clen[]; en: boolean } {
  const z = zetoni(brezVsebine(besedilo));
  const en = angleski(z);
  return { cl: new Bralnik(z, en).beri(), en };
}
