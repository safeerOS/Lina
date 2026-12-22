import type { Oznaka, Xml } from "./dokument-xml.ts";

/**
 * Zaprti svet vrednosti (skupna pravila vidnosti, tocka 17): dokument-dovoljeno.json pove, kateri element, atribut in obseg vrednosti je
 * dokazano neskodljiv za vidnost. Vse drugo je neznano: besedilo se prebere in dobi oznako NEPREVERJENO. Isto tabelo bere telefon, zato
 * izjeme sodijo vanjo, ne v kodo bralnikov.
 */
type Obseg = string | null | { [kljuc: string]: Obseg };
type Elementi = { [imena: string]: Obseg };
type Polja = { [vrsta: string]: string };
type Enkrat = { vsebniki: string; kljuci: { [imena: string]: string } };
export type Dovoljeno = { docx: Elementi; odt: Elementi; polja: { docx: Polja; odt: Polja; stalno: string; besedeDatuma: string; besedeStrani: string; besedeSmeri: string }; enkrat: { docx: Enkrat; odt: Enkrat }; oblike: { docx: string; odt: string; votle: string } };
/**
 * Izid polja, ki ga program izracuna sam. drugje: besedilo mora stati tudi drugje v dokumentu; datum: samodejni datum (danasnji, ne shranjeni);
 * dvom: prebere se in oznaci; skrito: shranjenega besedila ne pokaze noben program.
 */
export type IzidPolja = "vidno" | "skrito" | "dvom" | "drugje" | "datum";
/** Izid sklica: besedilo mora stati tudi drugje, z znanim ciljem (zaznamkom) pa mora biti enako njegovemu besedilu. */
export type Sklic = { besedilo: string; cilj?: string };
/**
 * Kar je o poljih znano sele na koncu dokumenta (skupno vsem delom): sklici, besedilo zaznamkov (null = ni znano), najvecja prikazana stevilka
 * strani in prelomi strani, slike in odseki, ki stevilo strani povecajo mimo besedila.
 */
export type SledPolj = { sklici: Sklic[]; cilji: Map<string, string | null>; stran: number; prelomov: number };
/**
 * Kar presoja polja potrebuje od bralnika: lastnost dokumenta po imenu, ime datoteke, zapisan datum polja, stevec (ali je stevilka naslednja
 * po vrsti; mozne vrednosti istega zapisa) in sled polj.
 */
export type PodatkiPolja = { lastnost?: (ime: string) => string | undefined; datoteka?: string; datum?: string; stevec?: (n: readonly number[]) => boolean; polja?: SledPolj };

/** SAMOSTOJNA funkcija kot jedroXml; tabelo dobi kot podatek. */
export function jedroSveta(x: Xml, tabela: Dovoljeno) {
  const { atribut, atributi, odkodirajXml } = x;
  /** V tockah; dolzina brez enote je dovoljena samo kot 0. */
  const ENOTE = new Map([["pt", 1], ["cm", 28.3465], ["mm", 2.83465], ["in", 72], ["pc", 12], ["pi", 12], ["px", 0.75]]);
  /** Dolzina z enoto v tockah; brez enote ali neveljavna = undefined. */
  function dolzina(v: string | undefined): number | undefined {
    const m = /^\s*([-+]?\d*\.?\d+)(pt|cm|mm|in|pc|pi|px)?\s*$/.exec(v ?? "");
    return m && (m[2] || Number(m[1]) === 0) ? Number(m[1]) * (ENOTE.get(m[2] ?? "") ?? 0) : undefined;
  }
  function vObsegu(obseg: string, v: string): boolean {
    return obseg.split("|").some((z) => {
      if (z === "*" || z === "razresi" || z === v) return true;
      // »0.5pt solid #000000«, »0.1cm 0.1cm 0.1cm«: vsaka dolzina najvec toliko, imena in barve so neskodljiva
      const rob = /^rob\.\.([\d.]+)pt$/.exec(z);
      if (rob) return v.trim().split(/\s+/).every((d) => !/^[-+.\d]/.test(d) || Math.abs(dolzina(d) ?? Infinity) <= Number(rob[1]));
      const o = /^(-?[\d.]*)\.\.(-?[\d.]*)(pt|%)?$/.exec(z);
      if (!o) return false;
      const m = /^\s*([-+]?\d*\.?\d+)(%?)\s*$/.exec(v);
      const n = o[3] === "pt" ? dolzina(v) : m && (m[2] === "%") === (o[3] === "%") ? Number(m[1]) : undefined;
      return n !== undefined && (!o[1] || n >= Number(o[1])) && (!o[2] || n <= Number(o[2]));
    });
  }
  /** »a b c«: v -> a: v, b: v, c: v. */
  const poImenih = <T>(m: { [imena: string]: T }) => new Map(Object.entries(m).flatMap(([imena, v]) => imena.split(" ").map((ime): [string, T] => [ime, v])));

  function svet(vrsta: "docx" | "odt") {
    const elementi = poImenih(tabela[vrsta]);
    /** imena, ki imajo pod dolocenim starsem svoja pravila */
    const vKontekstu = new Set([...elementi.keys()].filter((k) => k.includes("/")).map((k) => k.slice(k.indexOf("/") + 1)));
    type Pravila = Map<string, Obseg> | "*" | null;
    const prevedi = (p: Obseg | undefined): Pravila => (p === undefined || p === null ? null : typeof p === "string" ? "*" : poImenih(p));
    const splosna = prevedi(elementi.get("*")) as Map<string, Obseg>;
    const pravila = new Map<string, Pravila>();
    const najdi = (ime: string, stars: string): Pravila => {
      const k = vKontekstu.has(ime) && elementi.has(`${stars}/${ime}`) ? `${stars}/${ime}` : ime;
      let p = pravila.get(k);
      if (p === undefined) pravila.set(k, (p = prevedi(elementi.get(k))));
      return p;
    };
    /** Slog VML: »margin-left:-9000pt;width:10pt«. */
    const seznam = (v: string, p: Map<string, Obseg>) =>
      v.split(";").every((del) => {
        const i = del.indexOf(":");
        if (i < 0) return !del.trim();
        const o = p.get(del.slice(0, i).trim().toLowerCase());
        return typeof o === "string" && vObsegu(o, del.slice(i + 1).trim());
      });
    const preveri = (o: Oznaka, stars: string): boolean => {
      const p = najdi(o.ime, stars);
      if (p === null) return true;
      return p !== "*" && atributi(o.notr).some(([ime, v]) => {
        if (ime === "xmlns" || ime.startsWith("xmlns:")) return false;
        const obseg = p.get(ime) ?? splosna.get(ime);
        return !(typeof obseg === "string" ? vObsegu(obseg, odkodirajXml(v)) : obseg && seznam(odkodirajXml(v), poImenih(obseg)));
      });
    };
    // oznake se ponavljajo (ista oblika v tisoc odstavkih): izid se hrani po celi oznaki
    const kes = new Map<string, boolean>();
    /** Element, njegov atribut ali vrednost, ki je v tabeli ni. */
    const neznan = (o: Oznaka, stars: string): boolean => {
      const k = vKontekstu.has(o.ime) ? `${stars}/${o.notr}` : o.notr;
      let v = kes.get(k);
      if (v === undefined) {
        v = preveri(o, stars);
        if (kes.size < 4000) kes.set(k, v);
      }
      return v;
    };
    /** Besedilo elementa, ki nosi vrednost (wp14:pctWidth): zunaj obsega. */
    const neznanoBesedilo = (s: string, ime: string): boolean => {
      const p = najdi(ime, "");
      const obseg = p && p !== "*" ? p.get("#") : undefined;
      return typeof obseg === "string" && !vObsegu(obseg, s.trim());
    };
    const vsebniki = new Set(tabela.enkrat[vrsta].vsebniki.split(" "));
    const kljuci = poImenih(tabela.enkrat[vrsta].kljuci);
    /**
     * Presoja enega prehoda cez del: neznan element (glej neznan) ali ponovitev v vsebniku lastnosti: ista lastnost z drugo vrednostjo, drug
     * vsebnik iste vrste ali drug element z istim kljucem.
     */
    const presojevalec = () => {
      const otroci: Array<Map<string, string> | undefined> = []; // ze videni otroci odprtih elementov po globini
      return (o: Oznaka, sklad: readonly string[]): boolean => {
        const n = sklad.length;
        const stars = n ? sklad[n - 1]! : "";
        if (!o.prazna) otroci[n + 1] = undefined;
        const k = o.ime === "style:style" ? "*" : kljuci.get(o.ime); // ponovljen slog primerja po vsebini slogOdt
        let ponovljen = false;
        const vsebnik = vsebniki.has(o.ime);
        if (k !== "*" && (k !== undefined || vsebnik || vsebniki.has(stars))) {
          const kljuc = k ? [o.ime, ...k.split(" ").map((ime) => atribut(o.notr, ime))].join("|") : o.ime;
          const [videni, vrednost] = [(otroci[n] ??= new Map()), o.prazna ? o.notr.slice(0, -1).trimEnd() : o.notr];
          const prej = videni.get(kljuc);
          if (prej === undefined) videni.set(kljuc, vrednost);
          else ponovljen = vsebnik || k !== undefined || prej !== vrednost;
        }
        return neznan(o, stars) || ponovljen;
      };
    };
    return { presojevalec, neznanoBesedilo };
  }

  const polja = { docx: poImenih(Object.fromEntries(Object.entries(tabela.polja.docx).map(([v, imena]) => [imena, v]))), odt: poImenih(Object.fromEntries(Object.entries(tabela.polja.odt).map(([v, imena]) => [imena, v]))) };
  /** Vrsta polja po kodi (DOCX: prva beseda, »=« je racun) ali imenu elementa (ODT); neznano polje = »neznano«. */
  const vrstaPolja = (vrsta: "docx" | "odt", koda: string): string => {
    const ime = vrsta === "odt" ? koda : (/^\s*(=|[^\s"\\]+)/.exec(koda)?.[1] ?? "").toUpperCase();
    return polja[vrsta].get(ime) ?? "neznano";
  };
  /** Stevke, locila in samo besede s tega seznama. */
  const izBesed = (seznam: string) => {
    const besede = new Set(seznam.split(" "));
    return (s: string) => s.length <= 60 && /\d/.test(s) && !/[^\p{L}\d\s.,:;/()'\u2019\u2013-]/u.test(s) && (s.toLowerCase().normalize("NFC").match(/\p{L}+/gu) ?? []).every((b) => besede.has(b));
  };
  const jeDatum = izBesed(tabela.polja.besedeDatuma);
  /** »Stran 1 od 2«, »Page 0/1«, »- 3 -« */
  const jeStran = izBesed(tabela.polja.besedeStrani);
  const smeri = new Set(tabela.polja.besedeSmeri.split(" "));
  const strni = (s: string) => s.replace(/\s+/g, " ").trim();
  const RIMSKE = new Map([["i", 1], ["v", 5], ["x", 10], ["l", 50], ["c", 100], ["d", 500], ["m", 1000]]);
  /** Mozne vrednosti stevilke strani ali stevca (»12«, »- 3 -«, »iv«, »b«); prazno = ni stevilka. */
  function vrednostiStevilke(s: string): number[] {
    const t = s.toLowerCase().replace(/^[\s([\-\u2013]+|[\s)\]\-\u2013.]+$/g, "");
    if (/^\d{1,6}$/.test(t)) return [Number(t)];
    const izid: number[] = [];
    if (/^(?=.)m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(t)) izid.push([...t].reduce((n, z, i) => n + ((RIMSKE.get(t[i + 1] ?? "") ?? 0) > RIMSKE.get(z)! ? -1 : 1) * RIMSKE.get(z)!, 0));
    if (/^([a-z])\1{0,3}$/.test(t)) izid.push(t.charCodeAt(0) - 96 + 26 * (t.length - 1));
    return izid;
  }
  /**
   * Datum v besedilu je isti kot zapisani (ISO) ali sosednji dan (casovni pas), ura iste minute (tudi 12-urna), ce je zapisana ura brez datuma.
   */
  function enakDatum(s: string, iso: string): boolean {
    const [dan, cas] = [/^(\d{4})-(\d\d)-(\d\d)/.exec(iso), /^(?:PT)?(\d\d)[:H](\d\d)/.exec(iso)];
    const ure = [...s.matchAll(/(\d{1,2})[:.](\d\d)(?:[:.]\d\d)?/g)];
    if (cas) return ure.length === 1 && Number(ure[0]![1]) % 12 === Number(cas[1]) % 12 && ure[0]![2] === cas[2];
    const stevila = (s.replace(/\d{1,2}:\d\d(?::\d\d)?/g, " ").match(/\d+/g) ?? []).map(Number);
    return dan !== null && [-1, 0, 1].some((d) => {
      const t = new Date(Date.UTC(Number(dan[1]), Number(dan[2]) - 1, Number(dan[3]) + d));
      return stevila.every((n) => [t.getUTCFullYear(), t.getUTCFullYear() % 100, t.getUTCMonth() + 1, t.getUTCDate()].includes(n));
    });
  }
  /** Ime datoteke brez poti, koncnice in zaporedne stevilke kopije (»Pogodba (2).docx«). */
  const golo = (s: string) => s.replace(/^.*[\\/]/, "").replace(/\.\w{2,5}$/, "").replace(/\s*\(\d+\)$/, "").toLowerCase().normalize("NFC");
  /** Izid polja vrste v s shranjenim besedilom s. Prazen izid nicesar ne skriva. */
  function presodiPolje(v: string, s: string, p: PodatkiPolja): IzidPolja {
    const cisto = strni(s);
    if (v === "*" || !cisto) return "vidno";
    if (v === "brez") return "skrito";
    if (v === "stran" || v === "stevec") {
      const n = vrednostiStevilke(cisto);
      if (!n.length) return "skrito";
      if (v === "stevec") return p.stevec?.(n) ? "vidno" : "dvom";
      if (p.polja) p.polja.stran = Math.max(p.polja.stran, Math.min(...n));
      return "vidno";
    }
    if (v === "samodejni datum") return !jeDatum(cisto) ? (p.datum === undefined ? "skrito" : "dvom") : p.datum === undefined ? "datum" : enakDatum(cisto, p.datum) ? "vidno" : "dvom";
    if (v === "datum") return jeDatum(cisto) ? "vidno" : "dvom";
    if (v.startsWith("datum ")) return jeDatum(cisto) && enakDatum(cisto, p.lastnost?.(v.slice(6)) ?? "") ? "vidno" : "dvom";
    if (v === "ime datoteke") return p.datoteka !== undefined && golo(cisto) === golo(p.datoteka) ? "vidno" : "dvom";
    if (v === "drugje") return "drugje";
    if (v === "smer") return smeri.has(cisto.toLowerCase().normalize("NFC")) ? "vidno" : "dvom";
    if (v.startsWith("lastnost ")) return strni(p.lastnost?.(v.slice(9)) ?? "") === cisto ? "vidno" : "dvom";
    return "dvom";
  }
  /** Ali prikazano stevilo (»1.234,50 EUR«, »12 %«, »(100)« = -100) ustreza zapisani vrednosti, zaokrozeni na prikazana mesta. */
  function enakoStevilo(s: string, vrednost: number): boolean {
    const m = /([-\u2212(])?[^-\u2212(\d]*(\d[\d.,\s'\u2019]*)/.exec(s);
    if (!m) return false;
    const t = (m[1] ? "-" : "") + m[2]!.replace(/[\s'\u2019]/g, "").replace(/[.,]+$/, "");
    const v = s.includes("%") ? vrednost * 100 : vrednost;
    return [[/\./g, ","], [/,/g, "."]].some(([tisocice, vejica]) => {
      const u = t.replace(tisocice as RegExp, "").replace(vejica as string, ".");
      return /^-?\d*(?:\.\d+)?$/.test(u) && Math.abs(Number(u) - v) <= 0.5 * 10 ** -(u.split(".")[1]?.length ?? 0) + 1e-9 * Math.abs(v);
    });
  }

  const novaSledPolj = (): SledPolj => ({ sklici: [], cilji: new Map(), stran: 0, prelomov: 0 });
  /** Zaporedne stevilke polj po imenu stevca: obseg pove, kaj je mogoce za prejsnjo. Zapomni si prikazano, da izpust ne oznaci vseh naslednjih. */
  function stevciPolj() {
    const zadnji = new Map<string, number>();
    return (ime: string, obseg: (prej: number) => readonly [number, number]) => (n: readonly number[]): boolean => {
      const [od, doKod] = obseg(zadnji.get(ime) ?? 0);
      const v = n.find((k) => k >= od && k <= doKod);
      zadnji.set(ime, v ?? n[0]!);
      return v !== undefined;
    };
  }
  /**
   * Besedilo zaznamkov (ciljev sklicev): odprt zaznamek zbira izpis svoje ravni (raven = stevilo polj, katerih izid se ravno zbira) do
   * svojega konca. null = ni znano (prevec odprtih, predolgo, dvakrat isto ime).
   */
  function zbirnikZaznamkov(cilji: Map<string, string | null>) {
    let odprti: Array<{ id: string; ime: string; deli: string[]; znakov: number; raven: number }> = [];
    return {
      zacni(id: string, ime: string, raven = 0) {
        if (cilji.has(ime) || odprti.length >= 40 || cilji.size > 20000) return void cilji.set(ime, null);
        cilji.set(ime, null);
        odprti.push({ id, ime, deli: [], znakov: 0, raven });
      },
      dodaj(s: string, raven = 0) {
        for (const z of odprti) if (z.raven === raven && (z.znakov += s.length) <= 2000) z.deli.push(s);
      },
      koncaj(id: string) {
        const z = odprti.find((y) => y.id === id);
        if (!z) return;
        odprti = odprti.filter((y) => y !== z);
        // opomba in oznaka samodejnega datuma sta dodatek bralnika
        if (z.znakov <= 2000) cilji.set(z.ime, strni(z.deli.join("").replace(/ \[(?:opomba: [^\]]*|samodejni datum)\]/g, "")));
      },
    };
  }
  /** Presoja polj na koncu dokumenta (celo besedilo): true = sklic ni enak cilju ali pa stevilka strani presega mozno dolzino dokumenta. */
  function neujemanje(besedilo: string, p: SledPolj): boolean {
    if (p.stran > 3 + besedilo.length / 300 + p.prelomov) return true;
    const cisto = (s: string) => ` ${s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
    const poCilju = (d: Sklic) => (d.cilj === undefined ? null : (p.cilji.get(d.cilj) ?? null));
    if (p.sklici.some((d) => poCilju(d) !== null && poCilju(d)!.toLowerCase() !== strni(d.besedilo).toLowerCase())) return true;
    const steti = new Map<string, number>();
    for (const d of p.sklici) if (poCilju(d) === null) steti.set(cisto(d.besedilo), (steti.get(cisto(d.besedilo)) ?? 0) + 1);
    if (!steti.size) return false;
    const vse = cisto(besedilo);
    return [...steti].some(([s, n]) => {
      for (let i = vse.indexOf(s); i >= 0 && n >= 0; i = vse.indexOf(s, i + s.length - 1)) n--;
      return n >= 0;
    });
  }

  /**
   * Ali glava, ki je morda ni na nobeni strani, pove kaj novega: del (vrstica, celica, del ob vejici) ni stevilka strani ali datum in ga ni v
   * besedilu, ki je vidno drugje.
   */
  function povejNovo(glava: string, vidno: string): boolean {
    const cisto = (s: string) => ` ${s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
    const drugje = cisto(vidno);
    return glava.split(/[\n\t|;,\u2022\u00b7]| [\u2013-] /).some((s) => /[\p{L}\p{N}]/u.test(s) && !jeDatum(s) && !jeStran(s) && !drugje.includes(cisto(s)));
  }

  const stalna = new Set(tabela.polja.stalno.split(" "));
  const [polne, votle] = [new Set(`${tabela.oblike.docx} ${tabela.oblike.odt}`.split(" ")), new Set(tabela.oblike.votle.split(" "))];
  /** Oblika lika (ime DrawingML ali ODF): polna = polnilo zanesljivo pokrije obmocje besedila; neznane LibreOffice ne narise ali jo narise po svoje. */
  const oblika = (ime: string): "polna" | "votla" | "neznana" => {
    const k = ime.replace(/^ooxml-/, "");
    return polne.has(k) ? "polna" : votle.has(k) || /^mso-spt\d+$/.test(k) ? "votla" : "neznana";
  };
  return { svet, oblika, strni, jePolje: (ime: string) => polja.odt.has(ime), vrstaPolja, presodiPolje, jeDatum, enakDatum, enakoStevilo, povejNovo, novaSledPolj, stevciPolj, zbirnikZaznamkov, neujemanje, stalno: (ime: string) => stalna.has(ime), dolzina };
}
export type JedroSveta = ReturnType<typeof jedroSveta>;
