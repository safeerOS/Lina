/**
 * Tocen izracun iz tabele CSV ali XLSX: racuna ta koda (cela stevila BigInt z merilom), ne model. Uvaza ga samo lastnikovo orodje
 * izracunaj_tabelo (orkestrator-orodja.server.ts); znanje za klice ostane brez cen (AGENTS.md).
 * Pravila: dvoumen zapis (1.234) se ne ugiba tiho, razlicne valute, odstotki in ure (7:30) se ne sestejejo skupaj, vsaka izpuscena vrstica ali
 * celica je presteta, delno prebrana tabela da samo DELNI izid. Vrstice so zaprt svet (razvrsti): podatek, vsota, glava, prazna ali nejasna; dokler je katera
 * nejasna, ni izracuna, ampak eno vprasanje lastniku z vsemi. Cist modul. Komentarji brez sumnikov.
 */
export const RACUNI = ["sestej", "prestej", "povprecje", "najmanj", "najvec", "filtriraj"] as const;
export const POGOJI = ["enako", "vsebuje", "vecje", "manjse", "vsaj", "najvec"] as const;
export type Zapis = "sl" | "en";
export type FilterRacuna = { stolpec: string; pogoj: (typeof POGOJI)[number]; vrednost: string };
export type ZahtevaRacuna = {
  racun: (typeof RACUNI)[number];
  stolpec?: string;
  skupina?: string;
  filter?: FilterRacuna[];
  zapis?: Zapis;
  /** Zaporedna stevilka lista XLSX (od 1). */
  list?: number;
  /** true: vrstice z oznako vsote (»Skupaj«) stejejo kot podatki (izid to pove); sicer jih izpusti ali vprasa. */
  zVsotami?: boolean;
  /** Odgovor lastnika: vrstice, ki NISO podatki (vsota, davek, glava, naslov), in vrstice, ki SO podatki. Prazen seznam ni odgovor. */
  vsoteVrstice?: number[];
  podatkiVrstice?: number[];
};
export type TabelaRacuna = {
  vrstice: string[][];
  skrajsano: boolean;
  /** XLSX: zacetna vrstica vsakega lista. */
  zacetkiListov?: number[];
  /** XLSX: ime in skritost listov po vrstnem redu zavihkov (workbook.xml), vzporedno z zacetkiListov. */
  listi?: Array<{ ime: string; skrit: boolean }>;
  /** XLSX: vrstice, ki so v Excelu skrite (indeksi v vrstice); v izracunu so (kot v Excelovi vsoti), izid to pove. */
  skriteVrstice?: number[];
  /** XLSX: stevilke vrstic v Excelu (row r), vzporedno z vrstice: bralnik prazne vrstice izpusti, lastnik pa jih steje. */
  stevilkeVrstic?: number[];
  /** XLSX: celice, zdruzene cez vec vrstic: [prva, zadnja vrstica (indeksa v vrstice), prvi stolpec od 0]; vrednost je samo v prvi vrstici. */
  zdruzene?: Array<[number, number, number]>;
  /** XLSX: »vrstica:stolpec« celic, kjer je stevilka vpisana kot BESEDILO; druge so vrednosti iz datoteke, kot jih kaze Excel (15 mest; celo stevilo brez eksponenta natancno). */
  besedilneStevilke?: string[];
};
export type IzidRacuna = { ok: true; rezultat: string } | { ok: false; napaka: string };

/** Vrednost = n / 10^m. */
type Stevilo = { n: bigint; m: number };
type Celica =
  | { vrsta: "stevilo"; v: Stevilo; valuta: string | null; dokaz: Zapis | null }
  | { vrsta: "dvoumno"; sl: Stevilo; en: Stevilo; valuta: string | null }
  | { vrsta: "prazno" }
  | { vrsta: "nerazumljeno" };

const NAJVEC_IZPISA = 5500;
/** Izid brez opombe o nenastetih oznakah (250) in naslova z imenom datoteke (268): skupaj je pod mejo ovojnice (8000, orkestrator.ts), ki konec odreze. */
const NAJVEC_IZIDA = 7100;
const VRSTIC_ZA_GLAVO = 20;
/** Toliko vrstic gre v odgovor (vsoteVrstice, shema orodja); vec jih vprasanje strne po vrstah. */
const NAJVEC_VPRASANIH = 200;
/** Do toliko stetih vrstic izid nasteje oznake vseh: neznana oznaka (»Tecaj | 1,08«) je tako vedno vidna. */
const NAJVEC_OZNAK = 15;
const VALUTE_PREJ = "EUR|USD|GBP|CHF|HRK|RSD|BAM|MKD|PLN|CZK|HUF|RON|BGN|SEK|NOK|DKK|TRY|JPY|CNY|CAD|AUD|SIT|€|£|\\$|evrov|evra|evri|evro";
/** Kratke oznake veljajo samo za stevilom: DIN 912 je standard. */
const VALUTE = `${VALUTE_PREJ}|kn|K[cč]|z[lł]|Ft|lei|din`;
const VALUTA_PREJ = new RegExp(`^(${VALUTE_PREJ})\\s*(?=[-+(\\d])`, "i");
const VALUTA_POTEM = new RegExp(`(?<=[\\d)-])\\s*(${VALUTE}|%)$`, "i");
const VALUTA_GLAVE = new RegExp(`(?:^|[\\s([])(${VALUTE})[)\\]]?$`, "i");
const VALUTA_SAMA = new RegExp(`^(?:${VALUTE})$`, "i");
/** Enota trajanja (7:30), vrednost je v sekundah; kot valuta se ne sesteje z drugimi zneski. */
const URE = "h:mm";
const STOLPEC_VALUTE = /^(?:valuta|currency|denarna enota)$/i;
/** Koda valute v stolpcu »Valuta«: znana oznaka ali tri crke; drugo ni valuta (in ena celica ne ustvari tisoc »valut«). */
const VALUTA_CELICE = new RegExp(`^(?:${VALUTE}|[A-Za-z]{3})$`, "i");
const NAJVEC_VALUT = 30;
/** Stevilo z vec mesti ali decimalkami ni zapis zneska (in bi ena celica zavrla izracun cele tabele). */
const NAJVEC_MEST = 60;
const NAJVEC_DECIMALK = 40;
/** Vsaj dve locili (1.234,56 ali 1.234.567): zapis je dokazan. */
const TISOCICE = [
  ["sl", /^(\d{1,3}(?:\.\d{3})+),(\d+)$/, /^(\d{1,3}(?:\.\d{3}){2,})$/],
  ["en", /^(\d{1,3}(?:,\d{3})+)\.(\d+)$/, /^(\d{1,3}(?:,\d{3}){2,})$/],
] as const;

// hitra pot: brez presledkov in znakov zunaj ASCII ni kaj urejati (170.000 vrstic)
const uredi = (s: string) => (/[^!-~]/.test(s) ? s.normalize("NFC").replace(/\s+/g, " ").trim() : s);
const kljuc = (s: string) => uredi(s).toLowerCase();
const ISTE_VALUTE: Record<string, string> = { "€": "EUR", EVRO: "EUR", EVRA: "EUR", EVRI: "EUR", EVROV: "EUR", "£": "GBP", KN: "HRK", KC: "CZK", "KČ": "CZK", ZL: "PLN", "ZŁ": "PLN" };
const enoValuta = (s: string) => ISTE_VALUTE[s.toUpperCase()] ?? s.toUpperCase();
const stevilo = (cel: string, dec: string, minus: boolean): Stevilo => ({ n: BigInt(cel + dec) * (minus ? -1n : 1n), m: dec.length });

const GOLO_STEVILO = /^\d[\d.,]*$/;
/** Ena celica. dvoumno = eno samo locilo in za njim natanko tri stevke (1.234 je lahko 1234 ali 1,234). */
function razcleni(surova: string): Celica {
  // vsi pomisljaji (Word, PDF) so minus; sam pomisljaj je prazna celica
  let s = GOLO_STEVILO.test(surova) ? surova : uredi(surova).replace(/[\p{Pd}−]/gu, "-");
  if (!s || /^-+$/.test(s)) return { vrsta: "prazno" };
  if (s.length > NAJVEC_MEST && s.replace(/\D/g, "").length > NAJVEC_MEST) return { vrsta: "nerazumljeno" };
  let minus = false;
  let predznak = false;
  let valuta: string | null = null;
  // predznak (-5, 20-, (50,00)) in valuta ali odstotek, vsak najvec enkrat, v poljubnem vrstnem redu: EUR (29), (29) EUR, € -5; odstotek
  // je svoja enota (ne sesteje se z zneski)
  while (!GOLO_STEVILO.test(s)) {
    const v = valuta ? null : (VALUTA_PREJ.exec(s) ?? VALUTA_POTEM.exec(s));
    if (v) {
      valuta = enoValuta(v[1]!);
      s = (v.index === 0 ? s.slice(v[0].length) : s.slice(0, v.index)).trim();
      continue;
    }
    const p = predznak ? null : (/^()\((.+)\)$/.exec(s) ?? /^()(.*\d)\s*-$/.exec(s) ?? /^([-+])\s*(.+)$/.exec(s));
    if (!p) break;
    predznak = true;
    minus = p[1] !== "+";
    s = p[2]!.trim();
  }
  const da = (cel: string, dec: string, dokaz: Zapis | null): Celica =>
    dec.length > NAJVEC_DECIMALK ? { vrsta: "nerazumljeno" } : { vrsta: "stevilo", v: stevilo(cel, dec, minus), valuta, dokaz };
  // racunovodska oblika Excela kaze nic kot »-   €«
  if (s === "-" && valuta && !predznak) return da("0", "", null);
  const ura = valuta ? null : /^(\d{1,5}):([0-5]\d)(?::([0-5]\d))?(?: ?h)?$/i.exec(s);
  if (ura) return { vrsta: "stevilo", v: stevilo(String(Number(ura[1]) * 3600 + Number(ura[2]) * 60 + Number(ura[3] ?? 0)), "", minus), valuta: URE, dokaz: null };
  // vodilna nicla: telefonska stevilka, sifra ali ID (031 234 567, 0012), ne znesek
  if (/^0\d/.test(s)) return { vrsta: "nerazumljeno" };
  if (/^\d+$/.test(s)) return da(s, "", null);
  const eno = /^(\d+)([.,])(\d+)$/.exec(s);
  if (eno) {
    const [, a, locilo, b] = eno as unknown as [string, string, string, string];
    // mesec.leto (12.2024) ni stevilo
    if (b.length === 4 && Number(a) >= 1 && Number(a) <= 12 && Number(b) >= 1900 && Number(b) <= 2100) return { vrsta: "nerazumljeno" };
    if (b.length !== 3 || a.length > 3 || a.startsWith("0")) return da(a, b, locilo === "," ? "sl" : "en");
    const tisoc = stevilo(a + b, "", minus);
    const decimalno = stevilo(a, b, minus);
    return { vrsta: "dvoumno", sl: locilo === "." ? tisoc : decimalno, en: locilo === "," ? tisoc : decimalno, valuta };
  }
  for (const [zapis, zDecimalkami, cela] of TISOCICE) {
    const m = zDecimalkami.exec(s) ?? cela.exec(s);
    if (m) return da(m[1]!.replace(/[.,]/g, ""), m[2] ?? "", zapis);
  }
  // presledek ali opuscaj loci samo tisocice; locilo za njima je zato decimalno
  const razmik = /^(\d{1,3}(?:([ '])\d{3})(?:\2\d{3})*)(?:([.,])(\d+))?$/.exec(s);
  if (razmik) return da(razmik[1]!.replace(/[ ']/g, ""), razmik[4] ?? "", razmik[3] === "," ? "sl" : razmik[3] ? "en" : null);
  // znanstveni zapis 1,5E3 ali 1.5e3: locilo pred E je vedno decimalno
  const znan = /^(\d+)(?:[.,](\d+))?[eE]([+-]?\d{1,3})$/.exec(s);
  const x = znan && poEksponentu(stevilo(znan[1]!, znan[2] ?? "", minus), Number(znan[3]));
  return x ? { vrsta: "stevilo", v: x, valuta, dokaz: null } : { vrsta: "nerazumljeno" };
}

/** Premakne decimalno vejico za eksponent; null, ce bi izid presegel meje mest ali decimalk (pred potenciranjem: 1E999999999 ne zavre). */
function poEksponentu(v: Stevilo, e: number): Stevilo | null {
  const mesto = v.m - e;
  const mest = (v.n < 0n ? -v.n : v.n).toString().length;
  if (mesto > NAJVEC_DECIMALK || mest - mesto > NAJVEC_MEST) return null;
  return mesto >= 0 ? { n: v.n, m: mesto } : { n: v.n * 10n ** BigInt(-mesto), m: 0 };
}
/** Stevilka iz XLSX (String(Number)): pika je vedno decimalna. */
function izExcela(s: string): Stevilo | null {
  const m = /^(-?)(\d{1,60})(?:\.(\d{1,60}))?(?:e([+-]?\d{1,4}))?$/.exec(s);
  return m ? poEksponentu(stevilo(m[2]!, m[3] ?? "", m[1] === "-"), Number(m[4] ?? 0)) : null;
}

const naMerilo = (x: Stevilo, m: number) => (m === x.m ? x.n : x.n * 10n ** BigInt(m - x.m));
/** Enako do relativne napake 1e-12 (Excel hrani 15 mest: 3 x 0,333333333333333 je vsota 1). */
function blizu(a: Stevilo, b: Stevilo): boolean {
  const m = Math.max(a.m, b.m);
  const r = naMerilo(a, m) - naMerilo(b, m);
  const v = naMerilo(b, m);
  return (r < 0n ? -r : r) * 10n ** 12n <= (v < 0n ? -v : v);
}
function primerjaj(a: Stevilo, b: Stevilo): number {
  const m = Math.max(a.m, b.m);
  const r = naMerilo(a, m) - naMerilo(b, m);
  return r < 0n ? -1 : r > 0n ? 1 : 0;
}
const vsota = (x: Stevilo[]): Stevilo => {
  const m = x.reduce((v, y) => Math.max(v, y.m), 0);
  return { n: x.reduce((v, y) => v + naMerilo(y, m), 0n), m };
};
/** Deljenje, zaokrozeno na m decimalk, polovica navzgor po absolutni vrednosti. */
function deli(a: Stevilo, k: number, m: number): { v: Stevilo; tocno: boolean } {
  const d = BigInt(k) * 10n ** BigInt(a.m);
  const s = (a.n < 0n ? -a.n : a.n) * 10n ** BigInt(m);
  const q = (2n * s + d) / (2n * d);
  return { v: { n: a.n < 0n ? -q : q, m }, tocno: s % d === 0n };
}
/** Slovenski zapis: 1.334,46; decimalke celega izida (najmanj dve, ce niso same cele vrednosti). */
function izpisi(x: Stevilo, decimalk: number): string {
  let { n, m } = x;
  for (; m > decimalk && n % 10n === 0n; m--) n /= 10n;
  if (m < decimalk) (n = naMerilo({ n, m }, decimalk)), (m = decimalk);
  const s = (n < 0n ? -n : n).toString().padStart(m + 1, "0");
  const cel = s.slice(0, s.length - m).replace(/\B(?=(\d{3})+$)/g, ".");
  return `${n < 0n ? "-" : ""}${cel}${m ? `,${s.slice(-m)}` : ""}`;
}
/** Trajanje v sekundah kot h:mm (s sekundami samo, ko niso 0). */
function izpisiUre(n: bigint): string {
  const a = n < 0n ? -n : n;
  const dve = (x: bigint) => String(x).padStart(2, "0");
  return `${n < 0n ? "-" : ""}${a / 3600n}:${dve((a / 60n) % 60n)}${a % 60n ? `:${dve(a % 60n)}` : ""}`;
}
const decimalke = (x: Stevilo[]) => {
  const m = x.reduce((v, y) => Math.max(v, y.m), 0);
  return m ? Math.max(2, m) : 0;
};

/** Datum ISO ali d. m. llll, z uro vedno do sekunde (LLLL-MM-DD HH:MM:SS), kot primerljiv niz; neobstojec datum ali ura = null. */
function datum(s: string): string | null {
  const t = uredi(s);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  const m = iso ?? /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})(?:\s(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (!m) return null;
  const [l, mes, d] = iso ? [m[1]!, m[2]!, m[3]!] : [m[3]!, m[2]!, m[1]!];
  const dan = `${l}-${mes.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const cas = new Date(`${dan}T00:00:00Z`);
  if (Number.isNaN(cas.getTime()) || cas.toISOString().slice(0, 10) !== dan) return null;
  if (m[4] === undefined) return dan;
  const [h, min, sek] = [m[4], m[5]!, m[6] ?? "00"];
  return Number(h) < 24 && Number(min) < 60 && Number(sek) < 60 ? `${dan} ${h.padStart(2, "0")}:${min}:${sek}` : null;
}

const kratko = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);
const pokazi = (v: string[], n = 200) => kratko(v.map((c) => kratko(uredi(c), 60)).join(" | ").replace(/(?: \| )+$/, ""), n);
const primeri = (x: string[]) => (x.length ? ` (${[...new Set(x.map((c) => `»${kratko(uredi(c)) || "prazno"}«`))].slice(0, 5).join(", ")})` : "");
/** Najvecja dolzina v ovojnici orodja (ovijPodatek): nevidni znak postane <U+200B>, [[ in <<< dobita presledke. Brez uvoza vidniZnaki: claude-naloge.ts je zaprt (claude-naloge.test.ts). */
const dolzina = (s: string) => s.replace(/[^\P{C}\n]|[\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, "<U+10FFFF>").replace(/\[\[|<<<|>>>/g, "< < <").length;
/** Najdaljse vrstice (nastevanja) skrajsa toliko, da gre vse pod mejo; kratke (vsote, opozorila) ostanejo cele. */
function podMejo(x: string[], najvec: number): string[] {
  let y = x;
  for (let n = najvec; n && dolzina(y.join("\n")) > najvec; n = Math.floor(n * 0.9)) y = x.map((v) => kratko(v, n));
  return y;
}
const NAZIV_ZAPISA = { sl: "slovensko (pika tisocice, vejica decimalke)", en: "anglesko (vejica tisocice, pika decimalke)" } as const;

class Zavrnitev extends Error {}
const zavrni = (s: string): never => {
  throw new Zavrnitev(s);
};

// --- razvrstitev vrstic (zaprt svet) ---------------------------------------------------------------------------------

/**
 * Besede vrstice, ki ni postavka: sestevek in (BESEDE_DRUGE) davek, neto in bruto, stanje, povprecje, prenos (sl, en, hr, de, it in nekaj
 * drugih). Veljajo KJER KOLI v oznaki in ne glede na znesek: lazen zadetek (»Total Energy d.o.o.«) stane eno vprasanje, zgresen napacen znesek.
 */
const BESEDE_SESTEVKA = [
  "skupaj|skupn(?:o|a|i|e|ega|ih|im|em|imi)|vsot[aeio]?|se[sš]tev(?:ek|ka|ki|kov)|za pla[cč](?:ilo|ati)|(?:znesek|vrednost) ra[cč]una|kon[cč]n[ia] (?:znesek|vrednost)|[Σ∑]",
  "(?:sub)?totals?|sums?|(?:amount|balance) (?:due|payable)|to pay|invoice (?:amount|value)",
  "(?:sve)?ukup(?:no|an|na|ni|ne)|zbroj|me(?:đ|d|dj)uzbroj|za (?:platiti|uplatu|pla[cć]anje|naplatu)|iznos ra[cč]una",
  "\\p{L}*summen?|(?:ins)?gesamt\\p{L}*|(?:rechnungs|end|zahl|netto|brutto)betrag|zu (?:be)?zahlen",
  "(?:sub)?total[ei]|somma|importo dovuto|da pagare|complessiv[oa]",
  // tako vmesne vsote oznacita vrtilna tabela LibreOffice (Result, Rezultat) in nemski Excel (Ergebnis)
  "rezultat|results?|\\p{L}*ergebnis|risultato",
  "razem|suma|og[oó][lł]em|celkem|celkom|összesen|somme|totaal|укупно|вкупно|итого|всего|общо",
].join("|");
const BESEDE_DRUGE = [
  "ddv|dav(?:ek|ka|ku|kom|ki|kov)|osnova|neto|bruto|sald[oa]|stanj[ea]|povpre[cč](?:je|na|no|en)|(?:konec|zaklju[cč]ek) (?:meseca|leta|obdobja)",
  // »Prenos v april« in »Preneseno iz lani«; »Prenos na Majo« in »Prenos na varcevalni racun« sta postavki
  "pren[eo]s\\p{L}* (?:iz|s|z|v|na) (?:(?:prej[sš]n|nasledn|lan|pretek|stran|leta|meseca|20\\d\\d)\\p{L}*|(?:nov|star)\\p{L}* (?:let|mesec|obdobj)\\p{L}*|(?:januar|februar)(?:ja|ju)?|mar(?:ec|ca|cu)|(?:april|maj|junij|julij|avgust)[au]?|(?:septemb|oktob|novemb|decemb)(?:er|ra|ru))",
  "vat|tax(?:es)?|average|(?<!new )balance|(?:brought|carried) (?:forward|over)|pdv|porez[ai]?|prosjek|prosje[cč]n[aoi]",
  "netto|brutto|mwst|\\p{L}*steuer|durchschnitt|imponibile",
].join("|");
const samostojno = (besede: string) => new RegExp(`(?<![\\p{L}\\d])(?:${besede})(?![\\p{L}\\d])`, "iu");
const BESEDA_VSOTE = samostojno(`${BESEDE_SESTEVKA}|${BESEDE_DRUGE}`);
const BESEDA_SESTEVKA = samostojno(BESEDE_SESTEVKA);
/**
 * Ime izracuna na zacetku EDINE oznake (»Max«, »Število postavk«, »Ostanek proračuna«) ali cela oznaka (»Prenos«); »Pro Max«, »30 min« in
 * »Prenos sredstev« niso znak. Druga plast: kar ima drugacno obliko kot postavke, najde razvrsti brez besed.
 */
const IME_IZRACUNA = new RegExp(
  "^(?:(?:ma(?:x|ks)(?:imum)?|min(?:imum)?|naj(?:ve[cč]|manj|vi[sš]j|ni[zž]j)\\p{L}*|median\\p{L}*|srednja vrednost|[sš]tevilo|[sš]t\\.(?! ?\\d)|povpr?\\.|avg|count|number of|razlika|difference|odstopanje|(?:pre)?ostan(?:ek|e)|remaining|prora[cč]un|budget|bud[zž]et|na[cč]rt|plan|cilj|predpla[cč]ilo|akontacija|avans|deposit|[zž]e pla[cč]ano|popust|rabat|discount|zaokro[zž]\\p{L}*|rounding|dele[zž])(?![\\p{L}\\d])|(?:prenos|preneseno|promet|dolg|pla[cč]ano|paid|limit|target)[\\s.:]*$)",
  "iu",
);
/** Ob drugi oznaki so te besede in vrednosti teh stolpcev lastnost postavke (Status »plan«, Nacin placila »prenos«), ne ime izracuna. */
const LASTNOST = /^(?:[zž]e )?(?:pla[cč]ano|paid|prora[cč]un|budget|bud[zž]et|na[cč]rt|plan|cilj|predpla[cč]ilo|akontacija|avans|deposit|popust|rabat|discount|limit|target)(?![\p{L}\d])/iu;
const STOLPEC_LASTNOSTI = /^\s*(?:status|opomb|na[cč]in|vrsta|tip|pla[cč]il|note|remark|comment|type|method)/iu;
/** Ime izracuna z najvec dvema besedama za njim (»Število transakcij marec«). */
const kratkoIme = (s: string) => {
  const ime = IME_IZRACUNA.exec(s)?.[0];
  return ime !== undefined && s.slice(ime.length).split(" ").filter(Boolean).length < 3;
};
/** Datum brez leta ali s kratkim letom (31.3., 31.3.26, 31/3/2026): za filter ni dovolj, za obliko vrstice je. */
const KRATEK_DATUM = /^\d{1,2}\. ?\d{1,2}\.(?: ?\d{2})?$|^\d{1,2}[/-]\d{1,2}[/-](?:\d{2}|\d{4})$/;
/** Cela oznaka so same besede vsote (»Skupaj za placilo (EUR):«); »Skupaj z DDV« in »Skupaj januar« nista: tam ujemanje zneska ni dokaz. */
const SAMO_VSOTA = new RegExp(
  `^(?:(?:skupaj|skupn[oai]|vsota|vmesn[ai]|se[sš]tevek|za pla[cč]ilo|znesek|vrednost|kon[cč]n[ai]|ra[cč]una|sub|subtotal|totals?|sum|grand|amount|balance|due|invoice|(?:sve)?ukupno|ukupan|ukupni|iznos|zbroj|summe|zwischensumme|endsumme|gesamt|gesamtsumme|gesamtbetrag|rechnungsbetrag|betrag|totale|subtotale|somma|importo|razem|suma|og[oó][lł]em|[Σ∑]|${VALUTE})(?:[\\s:.,()-]+|$))+$`,
  "iu",
);

/** Edina oznaka je ime obdobja (»Januar«, »Q1 2024«, »Leto«): med drugimi oznakami je to skoraj vedno vmesna vsota. */
const OBDOBJE = new RegExp(
  `^(?:januar|februar|marec|april|maj|junij|julij|avgust|september|oktober|november|december|january|february|march|may|june|july|august|october|märz|mai|juni|juli|dezember|sije[cč]anj|velja[cč]a|o[zž]ujak|travanj|svibanj|lipanj|srpanj|kolovoz|rujan|listopad|studeni|prosinac|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|dicembre|q[1-4]|[1-4]\\. (?:kvartal|quartal|[cč]etrtletje|tromjese[cč]je|trimestre)|leto|year|jahr|godina|anno)[\\s./-]*(?:20\\d{2})?$`,
  "iu",
);

/** Cela celica je obicajno ime stolpca, ki ne more biti ime postavke (»Telefon« ali »Naslov« bi lahko bila): taka vrstica je glava. */
const IME_STOLPCA =
  /^(?:ime(?: in priimek)?|priimek|naziv|izdelek|artikel|datum|opis|stranka|kupec|dobavitelj|kategorija|koli[cč]ina|znesek|cena|valuta|opomba|[sš]ifra|zap\. ?[sš]t\.?|name|date|description|product|item|customer|supplier|category|quantity|qty|amount|price|currency|notes?|kupac|cijena|iznos|bezeichnung|menge|preis|betrag|kunde|nome|descrizione|quantit[aà]|prezzo|importo|cliente)$/iu;

/** Znak, da vrstica morda ni podatek; ista crka je v vprasanju in v odgovoru za celo vrsto. */
const ZNAKI = {
  A: "beseda vsote, davka, izracuna, stanja ali obdobja (total, tax, statistic, balance or period)",
  B: "samo znesek, manj podatkov kot druge vrstice ali pod vsoto (amount only, fewer cells or below the total)",
  C: "znesek je vsota drugih vrstic ali vrstica stoji nad svojimi postavkami (sum of other rows, or heads its own items)",
  D: "lahko glava ali naslov (possible header or title)",
  E: "vec tabel v istem listu, stevilka pomeni celo tabelo (several tables on one sheet, the number means the whole table)",
} as const;
type Znak = keyof typeof ZNAKI;
/** st = mesto v datoteki; c in d = razclenjene celice in datumi (vsaka celica se razcleni enkrat). */
type Vrstica = { celice: string[]; st: number; c: Celica[]; d: Array<string | null> };
type Oznaka = { s: string; j: number; datum: boolean };
/**
 * Vrstica za razvrstitev: t = besedilnih celic (d = od tega datumov), p = polnih brez zneska in valute, n = polnih brez valute; beseda = 2 cela
 * oznaka je beseda vsote, 1 je nekje v vrstici; oznake = besedila; polni = stolpci iz p; sestevek = beseda sestevka ali vrstica brez oznake
 * (z njo se primerja izid); obdobje = edina oznaka (ob datumu) je ime obdobja; edina = edino besedilo, ki ni datum; izracun = to je ime
 * izracuna (»rob«: ob datumu ali drugi oznaki, velja samo na robu dela tabele); tuja = besedilo stoji v stolpcu datumov, obdobij ali stevilk;
 * vrzel = nad vrstico je prazna vrstica; z = zneski po stolpcih.
 */
type Opis = {
  v: Vrstica; t: number; d: number; p: number; n: number; oznake: Oznaka[]; polni: number[]; beseda: 0 | 1 | 2; sestevek: boolean; obdobje: boolean; edina?: Oznaka; izracun: "da" | "rob" | null; tuja: boolean; vrzel: boolean;
  glava: "da" | "morda" | null; z: Array<{ x: bigint; valuta: string } | null>;
};
type Razvrstitev = {
  podatki: Opis[];
  /** Izpuscene same: cela oznaka je beseda vsote in znesek se ujema. */
  vsote: Opis[];
  glave: Opis[];
  /** Po odgovoru lastnika: niso podatki; so podatki, ceprav imajo znak. */
  niso: Opis[];
  so: Opis[];
  nejasne: Array<{ o: Opis; znak: Znak }>;
  /** Vrstice z znakom, za katere je odgovor ze dan (je = podatek). */
  odgovorjene: Array<{ o: Opis; znak: Znak; je: boolean }>;
  /** Vrstice vsot, katerih znesek je enak vsoti na kateri koli ravni. */
  ujema: Set<Opis>;
  /** Koliko vrstic brez besede vsote je vsota svojih postavk (razdelitev cele tabele). */
  skupin: number;
};

/**
 * Tekoca vsota po valutah z mejami (zacetek in vsaka vrstica, ki je ali je lahko vsota). zadnjih = koliko zadnjih vrstic da znesek x, stetih
 * od katere koli meje; -1 = nobena. e = dovoljena razlika v zadnjem mestu, q = koliko zadnjih mest dolgih stevil iz Excela ne steje.
 */
function sled(q: bigint) {
  type Tek = { p: bigint; n: number; meje: Map<bigint, number> };
  const po = new Map<string, Tek>();
  const spremenjene = new Set<Tek>();
  return {
    dodaj(valuta: string, x: bigint) {
      let s = po.get(valuta);
      if (!s) po.set(valuta, (s = { p: 0n, n: 0, meje: new Map([[0n, 0]]) }));
      s.p += x;
      s.n++;
      spremenjene.add(s);
    },
    meja() {
      for (const s of spremenjene) if (!s.meje.has(s.p / q)) s.meje.set(s.p / q, s.n);
      spremenjene.clear();
    },
    /** Znesek brez valute se primerja z vsako; vsota v valuti, ki je podatki nimajo, tudi (»Skupaj 30 EUR« pod 10 in 20). */
    zadnjih(valuta: string, x: bigint, e: bigint, jeVsota: boolean): number {
      const svoja = po.get(valuta);
      let najvec = -1;
      for (const s of !valuta || (jeVsota && !svoja) ? po.values() : svoja ? [svoja] : []) {
        for (let d = -e; d <= e; d++) {
          const od = s.meje.get((s.p - x) / q + d);
          if (od !== undefined && s.n - od > najvec) najvec = s.n - od;
        }
      }
      return najvec;
    },
  };
}

/**
 * Vrstice, ki so vsote postavk nad sabo, kadar se tako razdeli CELO zaporedje (tudi v vec ravneh: mesec, cetrtletje, leto); sicer nobena. V
 * obrnjenem zaporedju je vsota NAD postavkami, kot jo izvozi vrtilna tabela. Majhna stevila se tako razdelijo tudi po nakljucju (1, 1, 2, 2),
 * zato steje samo razdelitev, ki je po nakljucju redkejsa od 1 : 100.000 (razpon zneskov proti stevilu moznih vsot) ali jo potrdi
 * vrstica z besedo vsote (njen znesek je vsota samih postavk).
 */
function vsoteSkupin(x: bigint[], q: bigint, e: bigint, vsote: Set<bigint>): number[] {
  const abs = (v: bigint) => (v < 0n ? -v : v);
  const meje = new Set([0n]);
  const ven: number[] = [];
  const moznih: number[] = [];
  let t = 0n; // vsota postavk
  x.forEach((v, k) => {
    let je = false;
    const cilj = (t - v) / q;
    if (abs(v) >= (e + 1n) * q) for (let d = -e; d <= e && !je; d++) je = meje.has(cilj + d);
    if (!je) return void (t += v);
    ven.push(k);
    moznih.push(meje.size * Number(2n * e + 1n));
    meje.add(t / q);
  });
  if (!ven.length || ven.at(-1) !== x.length - 1) return [];
  let delitelj = 0n;
  for (let v of x.map(abs)) while (v) [delitelj, v] = [v, delitelj % v];
  const razpon = Number(x.reduce((a, v) => (abs(v) > a ? abs(v) : a), 0n) / (delitelj * q || 1n));
  return vsote.has(t) || moznih.reduce((a, m) => a + Math.max(0, Math.log10(razpon / m)), 0) >= 5 ? ven : [];
}

/**
 * Kot vsoteSkupin (obrnjeno: vsota NAD postavkami), a brez pohlepnosti: enaki zadnji postavki (530, 530) nista vsota in postavka. Samo ena raven;
 * mozna[k] = konec skupine, ki se zacne z vsoto k, ce se tudi vse za njo razdeli v skupine. Krajsa tabela nasteje vse oznake; v daljsi z istim
 * predznakom razdelitev na vsaj 2,5 vrstice na skupino ni nakljucje (izmerjeno pod 0,1 % cistih seznamov; enaki zneski dajo same pare).
 */
function skupineNadPostavkami(x: bigint[], vsote: Set<bigint>): number[] {
  const abs = (v: bigint) => (v < 0n ? -v : v);
  const konec = new Map<bigint, number>(); // vsota vrstic od konca do meje -> meja
  const mozna: number[] = [];
  let zaNjo = 0n;
  for (let k = x.length - 1; k >= 0; k--) {
    if (k + 1 === x.length || mozna[k + 1] !== undefined) konec.set(zaNjo, k + 1);
    const m = konec.get(zaNjo - x[k]!);
    if (m !== undefined && x[k]) mozna[k] = m;
    zaNjo += x[k]!;
  }
  if (mozna[0] === undefined) return [];
  const ven: number[] = [];
  for (let k = 0; k < x.length; k = mozna[k]!) ven.push(k);
  const postavk = x.reduce((a, v) => a + v, 0n) - ven.reduce((a, k) => a + x[k]!, 0n);
  let delitelj = 0n;
  for (let v of x.map(abs)) while (v) [delitelj, v] = [v, delitelj % v];
  const razpon = Number(x.reduce((a, v) => (abs(v) > a ? abs(v) : a), 0n) / (delitelj || 1n));
  const dolga = x.length > NAJVEC_OZNAK && 2 * x.length >= 5 * ven.length && (x.every((v) => v > 0n) || x.every((v) => v < 0n));
  return dolga || vsote.has(postavk) || ven.reduce((a, k) => a + Math.max(0, Math.log10(razpon / (x.length - k))), 0) >= 5 ? ven : [];
}

/**
 * Vrstice nad svojimi postavkami po ZGRADBI tabele: oznake naslednje vrstice so desno od njenih (»Stanovanje;;600« nad »;Najem;500«) ali globlje
 * zamaknjene. Taka mora biti vsaka vrstica najvisje ravni, sicer je prazna celica obicajna. Zneski ne odlocajo: vsota ima lahko tudi davek.
 */
function nadPostavkami(ravni: Array<[number, number]>): number[] {
  const je = (k: number) => k + 1 < ravni.length && ravni[k]![1] < ravni[k + 1]![0];
  const vrh = ravni[0]?.[0] ?? 0;
  return ravni.every(([od], k) => od > vrh || (od === vrh && je(k))) ? ravni.flatMap((_, k) => (je(k) ? [k] : [])) : [];
}
/** Raven vrstice po zamiku ali alineji edine oznake; null, ce je oznak vec. */
const zamik = (o: Opis): number | null => (o.oznake.length === 1 ? /^\s*(?:[-–•*·]\s*)?/.exec(o.v.celice[o.oznake[0]!.j]!)![0].length : null);
/** Raven po ostevilcenju (»1.« nad »1.1«); null, ce katera vrstica stevilke nima ali podrejena ni del nadrejene. */
const ostevilcenje = (x: Opis[]): Array<number | null> => {
  const st = x.map((o) => /^\d{1,3}(?:\.\d{1,3})*(?=\.?$)/.exec((o.v.celice[o.polni[0] ?? -1] ?? "").trim())?.[0].split(".") ?? null);
  return st.map((a, k) => (a && (!k || !st[k - 1] || a.length <= st[k - 1]!.length || a.join(".").startsWith(`${st[k - 1]!.join(".")}.`)) ? a.length : null));
};

/**
 * Vsaka vrstica dobi natanko en razred. Sama se izpusti samo vsota s celo oznako IN ujemajocim zneskom; vsak drug znak je nejasen, dokler
 * lastnik ne odgovori. odgovor: true = podatek, false = ni podatek, null = ni odgovora. merila[j]: q in e stolpca j (glej sled); imaSirse =
 * podatki so tudi v vrsticah, ki so izpuscene, ker imajo vec polji kot glava.
 */
function razvrsti(opisi: Opis[], merila: Array<{ q: bigint; e: bigint }>, denar: boolean, zVsotami: boolean, imaSirse: boolean, odgovor: (v: Vrstica, znak: Znak | null) => boolean | null): Razvrstitev {
  const r: Razvrstitev = { podatki: [], vsote: [], glave: [], niso: [], so: [], nejasne: [], odgovorjene: [], ujema: new Set(), skupin: 0 };
  // s cim se vrstica primerja: vrstice, ki niso cela oznaka vsote; edina oznaka z besedo vsote (»Total Energy«) steje, ce je takih vecina ali
  // je vrstica potrjena
  const postavke = opisi.filter((o) => !o.glava && o.beseda < 2 && odgovor(o.v, null) !== false);
  const druge = postavke.filter((o) => !denar || o.z[0]);
  const delezOd = (x: Opis[], je: (o: Opis) => boolean) => (x.length ? x.filter(je).length / x.length : 0);
  const jePostavka = (o: Opis) => !o.beseda || o.t > 1 || odgovor(o.v, null) === true;
  const delez = (je: (o: Opis) => boolean) => Math.max(delezOd(druge, je), delezOd(druge.filter(jePostavka), je));
  // tabela po mesecih ima sama obdobja: ime obdobja je znak samo med drugimi oznakami
  const mesanaObdobja = delezOd(druge.filter((o) => o.izracun !== "da"), (o) => o.obdobje) < 3 / 4;
  const mesaniIzracuni = delezOd(druge, (o) => o.izracun === "da") < 9 / 10;
  const poOznaki = (o: Opis) => o.beseda > 0 || (o.obdobje && mesanaObdobja) || (o.izracun === "da" && mesaniIzracuni);
  const imaDruge = imaSirse || postavke.some((o) => o.p && jePostavka(o)) || delez((o) => o.p > 0) >= 1 / 2;
  const [imaBesedilo, imaDvoje, imaZnesek] = [delez((o) => o.t > 0) >= 1 / 2, delez((o) => o.n > 1) >= 1 / 2, delez((o) => o.z.some(Boolean)) >= 1 / 2];
  const polnejsih = new Map<number, number>();
  /**
   * Samo znesek; brez vsakega besedila; ali ena sama oznaka, ko ima velika vecina vrstic vsaj dva podatka vec (ena manjkajoca celica ni znak; ob
   * samem datumu brez oznake zadosca polovica). Pri stetju tudi ena sama celica (naslov, opomba pod tabelo).
   */
  const pomanjkljiva = (o: Opis): boolean => {
    if (!polnejsih.has(o.p)) polnejsih.set(o.p, delez((x) => x.p > o.p + 1));
    return (!o.p && imaDruge) || (!o.t && imaBesedilo) || (o.t < 2 && polnejsih.get(o.p)! >= (o.t > o.d ? 2 / 3 : 1 / 2)) || (!denar && o.n < 2 && (imaDvoje || (imaZnesek && !o.z.some(Boolean))));
  };
  /**
   * Brez besed: vrstica samo z oznako in zneskom na zacetku ali koncu dela tabele (do vsote, glave ali prazne vrstice), ko imajo VSE druge vsaj
   * en podatek vec (davek, stevilo vnosov, povzetek po kategorijah). Ce je taka tudi vrstica med drugimi, je prazna celica v tabeli obicajna.
   */
  const robne = new Set<Opis>();
  const skrajne = new Set<Opis>();
  const gola = (o: Opis) => !!o.edina && o.t < 2 && o.p < 2;
  let polnih = 0;
  let golihVmes = 0;
  const koncajDel = (x: Opis[]) => {
    for (const od of [x, [...x].reverse()]) for (const o of od) {
      if (o.izracun !== "rob") break;
      skrajne.add(o);
    }
    const prva = x.findIndex((o) => !gola(o));
    let zadnja = x.length - 1;
    while (zadnja >= 0 && gola(x[zadnja]!)) zadnja--;
    x.forEach((o, k) => {
      if (!gola(o)) polnih += o.p > 1 ? 1 : 0;
      else if (prva < 0 || k < prva || k > zadnja) robne.add(o);
      else golihVmes++;
    });
  };
  let del: Opis[] = [];
  for (const o of opisi) {
    const meja = !!o.glava || poOznaki(o);
    if (meja || o.vrzel) koncajDel(del), (del = []);
    if (!meja && (!denar || o.z[0])) del.push(o);
  }
  koncajDel(del);
  if (golihVmes || polnih < 2) robne.clear();
  // nejasna vrstica je lahko vsota ali podatek: »strogo« je ne pristeje, »verjetno« pristeje tiste, ki so prej podatek (enaka vsota brez drugega
  // znaka, »Total Energy« brez ujemanja). Vsota pod njimi je dokazana pri eni od obeh; po odgovoru sta enaki. »vsote« je vsota vmesnih vsot
  const sledi = merila.map(({ q }) => ({ strogo: sled(q), verjetno: sled(q), vsote: sled(q) }));
  const niz: Array<{ o: Opis; prosta: boolean; znak: Znak | null }> = [];
  let prejsnji: Opis | null = null;
  let prejVsota = false;
  let vsoteBrezOznake = false;
  for (const o of opisi) {
    const polni = o.z.flatMap((c, j) => (c ? [j] : []));
    const oznacena = o.beseda > 0;
    /**
     * Znesek je enak vsoti vsaj toliko vrstic nad njim (od zacetka ali od katere koli vsote) ali vsaj dveh vsot; vsoti tik nad njim samo pri celi
     * oznaki (najmanj 0) ali v vrstici brez besedila (enaka najemnina vsak mesec ni ponovljena vsota). ohlapno = sme biti zaokrozen.
     */
    const enaka = (j: number, najmanj: number, ohlapno: boolean) => {
      const [{ x, valuta }, s, { q, e }] = [o.z[j]!, sledi[j]!, merila[j]!];
      const natanko = q > 1n ? 1n : 0n;
      return [s.strogo, s.verjetno].some((d) => d.zadnjih(valuta, x, ohlapno ? e : natanko, oznacena) >= najmanj) || s.vsote.zadnjih(valuta, x, natanko, oznacena) > (prejVsota && (najmanj < 1 || !o.t) ? 0 : 1);
    };
    let ujemanje: boolean | undefined;
    const ujema = () => (ujemanje ??= polni.some((j) => enaka(j, 0, false)));
    let razred: "podatek" | "vsota" | "glava" = "podatek";
    let znak: Znak | null = null;
    if (o.glava === "da") razred = "glava";
    else if (o.glava === "morda") znak = "D";
    else if (denar && !polni.length) razred = o.beseda === 2 ? "vsota" : "podatek"; // brez zneska: na izid ne vpliva
    else if (oznacena && zVsotami) razred = "podatek";
    else if (o.beseda === 2 && ujema()) razred = "vsota";
    else if (poOznaki(o) || (o.izracun === "rob" && skrajne.has(o))) znak = "A";
    else if (pomanjkljiva(o) || robne.has(o) || o.tuja) znak = "B";
    else {
      // ena sama vrstica z enakim ali zaokrozen znesek sta znak samo, ce je ta vrstica bolj prazna od prejsnje ali ima tabela potrjene vsote
      // brez besede vsote; sicer bi vprasanje sprozila ze enaka soseda
      const zneski = polni.filter((j) => o.z[j]!.x);
      const sumljiva = vsoteBrezOznake || (!!prejsnji && (o.t < prejsnji.t || o.p < prejsnji.p));
      if (zneski.length && zneski.every((j) => enaka(j, sumljiva ? 1 : 2, sumljiva || merila[j]!.q > 1n))) znak = "C";
    }
    const je = odgovor(o.v, znak);
    const nejasen = je === null ? znak : null;
    if (je === true) {
      if (znak || razred !== "podatek") r.so.push(o);
      razred = "podatek";
    } else if (je === false) {
      if ((!znak || znak === "C") && ujema()) vsoteBrezOznake = true;
      razred = znak === "D" ? "glava" : "vsota";
    }
    if (znak && je !== null) r.odgovorjene.push({ o, znak, je });
    if (nejasen) r.nejasne.push({ o, znak: nejasen });
    else (je === false ? r.niso : razred === "glava" ? r.glave : razred === "vsota" ? r.vsote : r.podatki).push(o);
    if (razred === "glava" || nejasen === "D") continue;
    const podatek = razred === "podatek" && !nejasen;
    const verjetno = podatek || nejasen === "C" || (!!nejasen && !ujema());
    if (podatek) prejsnji = o;
    else if (ujema()) r.ujema.add(o);
    if (verjetno) niz.push({ o, prosta: podatek && je === null, znak: nejasen });
    prejVsota = !podatek;
    sledi.forEach((s, j) => {
      const c = o.z[j];
      if (!podatek) s.strogo.meja();
      else if (c) s.strogo.dodaj(c.valuta, c.x);
      if (!verjetno) s.verjetno.meja();
      else if (c) s.verjetno.dodaj(c.valuta, c.x);
      if (podatek) return;
      if (c) s.vsote.dodaj(c.valuta, c.x);
      s.vsote.meja();
    });
  }
  /** Vsote po zgradbi, nad postavkami ali pod njimi: po stolpcih oznak (polni v vseh vrsticah ne povedo nicesar), zamiku in ostevilcenju. */
  const poRavneh = (x: Opis[], obrni: (k: number[]) => number[]): number[] => {
    // vsota je prva ali zadnja vrstica in se od sosede razlikuje
    const znacilnost = (o: Opis | undefined) => o && `${o.oznake.map(({ j }) => j).join()} ${zamik(o)} ${ostevilcenje([o])[0]}`;
    if (znacilnost(x[0]) === znacilnost(x[1]) && znacilnost(x.at(-1)) === znacilnost(x.at(-2))) return [];
    const vrstic = new Map<number, number>();
    for (const o of x) for (const { j } of o.oznake) vrstic.set(j, (vrstic.get(j) ?? 0) + 1);
    const stolpci = x.map((o): [number, number] | null => {
      const y = o.oznake.filter(({ j }) => vrstic.get(j)! < x.length);
      return y.length ? [y[0]!.j, y.at(-1)!.j] : null;
    });
    const globina = (y: Array<number | null>) => y.map((n): [number, number] | null => (n === null ? null : [n, n]));
    return [stolpci, globina(x.map(zamik)), globina(ostevilcenje(x))].flatMap((y) => {
      const ravni = y.filter((r) => r !== null);
      return ravni.length < x.length ? [] : [...nadPostavkami(ravni), ...obrni(nadPostavkami([...ravni].reverse()))];
    });
  };
  /**
   * Vsote nad postavkami po zneskih, ko zgradba sama ni dokaz: vsaka vrstica z obliko prve je vsota vrstic do naslednje take in ima podatek manj od
   * njih (»Ana;;16« nad »Ana;1.3.;8«; ce manjka samo stevilka, mora imeti katera skupina vsaj dve postavki, sicer so to enaki zneski); ali pa je
   * prva vrstica vsota vseh drugih in vsaj tisockratnik njihove najvecje skupne enote.
   */
  const poVrhu = (x: Opis[], zneski: bigint[]): number[] => {
    if (x.length < 2) return [];
    const sestej = (y: bigint[]) => y.reduce((a, v) => a + v, 0n);
    const prva = x[0]!;
    const jeVrh = (o: Opis) => o.polni.join() === prva.polni.join();
    if (x[1]!.p > prva.p && x.every((o) => jeVrh(o) || (o.p > prva.p && prva.polni.every((j) => o.polni.includes(j))))) {
      const vrh = x.flatMap((o, k) => (jeVrh(o) ? [k] : []));
      const samoStevilke = x[1]!.oznake.length === prva.oznake.length;
      if ((!samoStevilke || x.length > 2 * vrh.length) && vrh.every((k, n) => { const y = zneski.slice(k + 1, vrh[n + 1] ?? x.length); return y.length > 0 && sestej(y) === zneski[k]; })) return vrh;
    }
    if (x.length < 3 || sestej(zneski.slice(1)) !== zneski[0]) return [];
    let enota = 0n;
    for (let v of zneski) while (v) [enota, v] = [v, enota % v];
    return enota && zneski[0]! / enota >= 1000n ? [0] : [];
  };
  // cela tabela (v vsaki valuti posebej, z nejasnimi A in B ali brez njih) so skupine z vsoto pod postavkami ali nad njimi, brez besede vsote
  const nove = new Map<Opis, Znak>();
  merila.forEach(({ q, e }, j) => {
    // vrstica z besedo vsote, ki se s sestevkom vseh ne ujema, se pa z vsoto samih postavk, potrdi razdelitev
    const vsote = new Set([...r.niso, ...r.nejasne.map((y) => y.o)].flatMap((o) => (o.beseda && o.z[j] && !r.ujema.has(o) ? [o.z[j]!.x] : [])));
    const x = niz.filter((y) => y.o.z[j]).map(({ o, prosta, znak }) => ({ o, prosta, znak, x: o.z[j]!.x, valuta: o.z[j]!.valuta }));
    const valute = [...new Set(x.map((y) => y.valuta))].filter(Boolean);
    for (const valuta of valute.length > 1 ? valute : [""]) {
      for (const vsi of x.some((y) => y.znak && y.znak !== "C") ? [true, false] : [true]) {
        const moje = x.filter((y) => (!valuta || y.valuta === valuta) && (vsi || !y.znak || y.znak === "C"));
        const zneski = moje.map((y) => y.x);
        const nazaj = [...zneski].reverse();
        const obrni = (x: number[]) => x.map((k) => moje.length - 1 - k);
        const poZneskih = [...vsoteSkupin(zneski, q, e, vsote), ...obrni(vsoteSkupin(nazaj, q, e, vsote)), ...skupineNadPostavkami(zneski, vsote), ...obrni(skupineNadPostavkami(nazaj, vsote)), ...poVrhu(moje.map((y) => y.o), zneski)];
        r.skupin = Math.max(r.skupin, poZneskih.length);
        for (const k of [...poZneskih, ...poRavneh(moje.map((y) => y.o), obrni)]) if (moje[k]!.prosta) nove.set(moje[k]!.o, "C");
      }
    }
  });
  /**
   * Vrstice samo z oznako pod zadnjo od danih (do naslednje glave) so lahko povzetek (»Fond ur«) ali nova skupina: nejasne so skupaj z njo. Ce jih je
   * vec kot najvec ali so ravno njene postavke, je dana vrstica nad podatki (zacetno stanje, vrtilna tabela).
   */
  const zeZneskom = (o: Opis) => o.z.some(Boolean);
  const dokazana = (o: Opis) => r.vsote.includes(o) || (o.beseda === 2 && r.ujema.has(o));
  const podZadnjo = (vrste: Opis[], najvec: (zadnja: Opis, nad: number) => number) => {
    const zadnja = vrste.filter(zeZneskom).reduce<Opis | null>((a, o) => (a && a.v.st > o.v.st ? a : o), null);
    if (!zadnja) return;
    const naslednjaGlava = r.glave.find((o) => o.v.st > zadnja.v.st)?.v.st ?? Infinity;
    const pod = r.podatki.filter((o) => o.v.st > zadnja.v.st && o.v.st < naslednjaGlava && zeZneskom(o) && o.p < 2);
    const nad = opisi.filter((o) => o.v.st < zadnja.v.st && !o.glava && zeZneskom(o)).length;
    const nadPostavkami = !dokazana(zadnja) && zadnja.z.every((c, j) => !c || pod.reduce((a, o) => a + (o.z[j]?.x ?? 0n), 0n) === c.x);
    if (!pod.length || pod.length > najvec(zadnja, nad) || nadPostavkami) return;
    for (const o of pod) if (odgovor(o.v, null) === null && !nove.has(o)) nove.set(o, "B");
    if (r.vsote.includes(zadnja) && odgovor(zadnja.v, "A") === null) nove.set(zadnja, "A");
  };
  const oznacene = [...r.vsote, ...r.niso, ...r.nejasne.map((x) => x.o)].filter(poOznaki);
  podZadnjo(oznacene.filter((o) => dokazana(o) || (o.sestevek && (o.beseda === 2 || r.niso.includes(o)))), (o, nad) => (dokazana(o) ? Infinity : nad));
  podZadnjo(oznacene, (_, nad) => Math.min(3, nad));
  if (nove.size) {
    // stevilke vrstic so ze upostevane; tu odloci le se odgovor za celo vrsto
    const je = new Map([...nove].map(([o, znak]) => [o, odgovor(o.v, znak)]));
    r.podatki = r.podatki.filter((o) => !nove.has(o) || je.get(o));
    r.vsote = r.vsote.filter((o) => !nove.has(o));
    for (const [o, znak] of nove) {
      if (je.get(o) === null) r.nejasne.push({ o, znak });
      else if (je.get(o)) r.so.push(o);
      else r.niso.push(o);
    }
    r.nejasne.sort((a, b) => a.o.v.st - b.o.v.st);
  }
  return r;
}

/** Vrstice z izidom, brez opozoril in opomb. */
const samoIzid = (r: string[]) => r.filter((v) => /^(?:(?:Del\p{L}+ )?(?:vsota|stevilo vrstic|povprecje|najmanj|najvec)[: ]|- |Ni izpisanih: )/iu.test(v));
const vrednosti = (r: string[]) => samoIzid(r).join("\n").replace(/^Del\p{L}+ /gmu, "").toLowerCase();
/** Vrstice izida in seznam oznak stetih vrstic, ki gre na konec in dobi preostali prostor. */
type Izpis = { vrstice: string[]; oznake: (prostora: number) => string[] };

export function izracunajTabelo(t: TabelaRacuna, z: ZahtevaRacuna): IzidRacuna {
  const nedokazano: string[] = [];
  const poskusi = (vrednostNad: boolean): Izpis & { ok: boolean } => {
    try {
      return { ok: true, ...izracunaj(t, z, vrednostNad, nedokazano) };
    } catch (e) {
      if (e instanceof Zavrnitev) return { ok: false, vrstice: e.message.split("\n"), oznake: () => [] };
      throw e;
    }
  };
  const a = poskusi(false);
  let { ok, vrstice, oznake } = a;
  if (nedokazano.length) {
    const vrstic = nedokazano.join("; ");
    const b = poskusi(true);
    if (b.ok && !(ok && vrednosti(vrstice) === vrednosti(b.vrstice))) {
      vrstice = [`DELNI IZID: ${vrstic}; ni znano, ali zanje velja vrednost nad njimi. Spodaj sta oba izida: vprasaj lastnika, kateri velja.`, ...vrstice, "Izid, ce za prazne celice velja vrednost nad njimi:", ...b.vrstice.filter((v) => samoIzid([v]).length || !a.vrstice.includes(v))];
      ok = true;
      oznake = b.oznake; // drugi izid steje vse vrstice prvega in se druge
    }
  }
  vrstice = podMejo(vrstice, NAJVEC_IZIDA);
  const besedilo = [...vrstice, ...oznake(NAJVEC_IZIDA - dolzina(vrstice.join("\n")))].join("\n");
  return ok ? { ok, rezultat: besedilo } : { ok, napaka: besedilo };
}

/** vrednostNad: prazne celice skupine ali filtra prevzamejo vrednost nad sabo tudi brez dokaza; nedokazano: stolpci, kjer je to samo mogoce. */
function izracunaj(t: TabelaRacuna, z: ZahtevaRacuna, vrednostNad: boolean, nedokazano: string[]): Izpis {
  const besedilne = t.besedilneStevilke && new Set(t.besedilneStevilke);
  // vrstica prereza je lahko prepolovljena (1.234,56 -> 1.2): ne steje
  let vse: Vrstica[] = t.vrstice.map((celice, st) => ({ celice, st, c: [], d: [] }));
  if (t.skrajsano) vse = vse.slice(0, -1);
  let imeLista = "";
  /** Stevilka vrstice, kot jo vidi lastnik (v listu od 1, z glavo). */
  let odmik = 0;
  if (t.zacetkiListov) {
    // ime in skritost iz workbook.xml: lastnik list prepozna po imenu zavihka
    const opis = (i: number) => {
      const l = t.listi?.[i];
      return l ? `»${kratko(uredi(l.ime), 60)}«${l.skrit ? " (skrit list)" : ""}` : "";
    };
    const meje = t.zacetkiListov.map((od, i) => ({ list: i + 1, opis: opis(i), od, do: t.zacetkiListov![i + 1] ?? t.vrstice.length })).filter((x) => vse.slice(x.od, x.do).some((v) => v.celice.some((c) => c.trim())));
    if (z.list === undefined && meje.length > 1) {
      zavrni(`Datoteka ima ${meje.length} liste s podatki, ki jih ne sestejem skupaj. Izberi list: ${meje.map((x) => `${x.list}${x.opis ? ` ${x.opis}` : ""} (${pokazi(t.vrstice[x.od]!, 80)})`).join("; ")}.`);
    }
    const izbran = z.list === undefined ? meje[0] : meje.find((x) => x.list === z.list);
    if (!izbran) zavrni(z.list === undefined ? "Tabela je prazna." : `Lista ${z.list} ni ali je prazen${t.skrajsano ? " (tabela je prebrana samo do prereza)" : ""}.`);
    vse = vse.slice(izbran!.od, izbran!.do);
    odmik = izbran!.od;
    imeLista = `List: ${izbran!.list} ${izbran!.opis}`.trim();
  } else if (z.list !== undefined && z.list !== 1) zavrni("Ta datoteka nima listov.");
  vse = vse.filter((v) => v.celice.some((c) => c.trim()));
  if (!vse.length) zavrni("Tabela je prazna.");

  // odgovor lastnika: stevilke vrstic; crka vrste (ZNAKI) se doda sama, ko je vrstic prevec za nastevanje (spodaj)
  const niso = new Set<number | Znak>(z.vsoteVrstice);
  const so = new Set<number | Znak>(z.podatkiVrstice);
  const odgovorjeno = niso.size + so.size > 0;
  const filter = z.filter ?? [];
  const st = (v: Vrstica) => t.stevilkeVrstic?.[v.st] ?? v.st - odmik + 1;
  if (odgovorjeno) {
    const obstaja = new Set<number | Znak>(vse.map(st));
    const tuje = [...niso, ...so].filter((x) => !obstaja.has(x));
    if (tuje.length) zavrni(`Vrstice ${tuje.join(", ")} v tabeli ni ali je prazna. Nic ni izracunano.`);
  }
  const odgovor = (v: Vrstica, znak: Znak | null): boolean | null =>
    niso.has(st(v)) ? false : so.has(st(v)) ? true : !znak ? null : niso.has(znak) ? false : so.has(znak) ? true : null;

  const denar = z.racun !== "prestej" && z.racun !== "filtriraj";
  if (denar && !z.stolpec) zavrni("Povej stolpec, po katerem racunam.");
  if (z.racun === "filtriraj" && !filter.length) zavrni("Filtriranje potrebuje vsaj en filter.");
  if (z.racun === "filtriraj" && z.skupina) zavrni("Filtriranje izpise vrstice; za skupine uporabi sestej ali prestej.");

  const sirina = vse.reduce((m, v) => Math.max(m, v.celice.length), 0);
  const stolpcev = Array.from({ length: sirina }, (_, j) => j);
  const preberi = (v: Vrstica, j: number): Celica => {
    const ze = v.c[j];
    if (ze) return ze;
    const s = v.celice[j] ?? "";
    const x = besedilne && !besedilne.has(`${v.st}:${j}`) ? izExcela(s.trim()) : null;
    return (v.c[j] = x ? { vrsta: "stevilo", v: x, valuta: null, dokaz: null } : razcleni(s));
  };
  const datumCelice = (v: Vrstica, j: number) => (v.d[j] === undefined ? (v.d[j] = datum(v.celice[j] ?? "")) : v.d[j]!);
  const polna = (v: Vrstica, j: number) => !!v.celice[j]?.trim();
  const polnihCelic = (v: Vrstica) => v.celice.filter((c) => c.trim()).length;
  const jeStevilka = (v: Vrstica, j: number) => /\d/.test(v.celice[j] ?? "") && /^(?:stevilo|dvoumno)$/.test(preberi(v, j).vrsta);
  /** Golo celo stevilo (1, 2024) ali ura (8:00) je lahko tudi ime stolpca; znesek z decimalkami, predznakom ali valuto ni. */
  const golo = (v: Vrstica, j: number) => /^(?:\d{1,9}|\d{1,2}:\d\d)$/.test((v.celice[j] ?? "").trim());
  const enaki = (a: string[], b: string[]) => {
    for (let j = 0; j < Math.max(a.length, b.length); j++) if (a[j] !== b[j] && kljuc(a[j] ?? "") !== kljuc(b[j] ?? "")) return false;
    return true;
  };

  // --- glava: prva od prvih vrstic, ki ima vsa zahtevana imena; brez imen jo je treba dokazati
  const zahtevani = [z.stolpec, z.skupina, ...filter.map((f) => f.stolpec)].filter((x): x is string => !!x);
  const mesto = (s: string) => (/^#\d{1,4}$/.test(s) ? Number(s.slice(1)) - 1 : null);
  const imena = zahtevani.filter((s) => mesto(s) === null);
  const naZacetku = vse.slice(0, VRSTIC_ZA_GLAVO);
  /** Stolpci, kjer je stevilk vsaj toliko kot besedil (zaporedne stevilke 1, 2, 3 niso zneski): v njih se vidi glava, pri prestej in filtriraj tudi vsote. */
  const stevilski = stolpcev.slice(0, 100).filter((j) => {
    const c = vse.slice(0, 200).filter((v) => polna(v, j));
    const s = c.filter((v) => jeStevilka(v, j)).map((v) => v.celice[j]!.trim());
    return s.length > 0 && s.length * 2 >= c.length && !(s.length > 2 && s.every((x, k) => !k || Number(x) === Number(s[k - 1]) + 1));
  });
  let g = -1;
  /** Vrstice, ki so lahko glava ali naslov (leto, zaporedna stevilka), a tega iz tabele ni mogoce dokazati. */
  const morda = new Set<Vrstica>();
  /** Znesek, ki ni golo celo stevilo, ali datum v stolpcu datumov dokaze, da vrstica ni glava. */
  const jePodatek = (k: number) => vse[k]!.celice.some((c, j) => (jeStevilka(vse[k]!, j) && !golo(vse[k]!, j) && !c.includes("%")) || (!!datum(c) && !!datum(vse[k + 1]?.celice[j] ?? "")));
  const jeLeto = (v: Vrstica, j: number) => /^(?:19|20)\d{2}$/.test((v.celice[j] ?? "").trim());
  if (imena.length) {
    // povzetek nad tabelo (»Znesek;158,60«) ima lahko isto ime: glava je vrstica z najvec imeni; enako mocni razlicni vrstici loci samo lastnik
    const imenVrstice = (v: Vrstica) => v.celice.filter((c, j) => c.trim() && !jeStevilka(v, j) && !datumCelice(v, j)).length;
    const mozne = naZacetku.filter((v) => imena.every((i) => v.celice.some((c) => kljuc(c) === kljuc(i))));
    const najvec = Math.max(...mozne.map(imenVrstice));
    // stevilka (»2024«) je lahko tudi vrednost v podatkih: velja prva vrstica
    const najboljse = imena.some((i) => /^\s*\d+\s*$/.test(i)) ? mozne.slice(0, 1) : mozne.filter((v) => imenVrstice(v) === najvec);
    g = vse.indexOf(najboljse[0]!);
    if (g < 0) {
      const ni = imena.filter((i) => !naZacetku.some((v) => v.celice.some((c) => kljuc(c) === kljuc(i))));
      zavrni(`${ni.length ? `Stolpca ${ni.map((i) => `»${kratko(i)}«`).join(", ")} ni` : "Zahtevani stolpci niso v isti vrstici glave"}. Prva vrstica: ${pokazi(vse[0]!.celice, 400)}. Uporabi natancno ime ali mesto #1, #2 ...`);
    }
    const opisVrstice = (v: Vrstica) => `${st(v)} »${pokazi(v.celice, 100)}«`;
    const druga = najboljse.find((v) => !enaki(v.celice, vse[g]!.celice));
    if (druga) zavrni(`Imena stolpcev so v vrsticah ${opisVrstice(vse[g]!)} in ${opisVrstice(druga)}: ni znano, katera je glava. Izberi stolpce z mestom (#1, #2 ...).`);
    if (jePodatek(g) && polnihCelic(vse[g]!) < Math.max(...naZacetku.map(polnihCelic))) zavrni(`Stolpca ni: vrstica ${opisVrstice(vse[g]!)} ni glava, ker ima vpisan znesek. Izberi stolpec z mestom (#1, #2 ...).`);
  } else {
    const kje = denar ? [mesto(z.stolpec!)!] : stevilski;
    const imaStevilko = (v: Vrstica) => [...kje, ...stevilski].some((j) => jeStevilka(v, j));
    // ena sama polna celica v siroki tabeli je naslov nad glavo
    const enaCelica = (v: Vrstica) => polnihCelic(v) < 2;
    const siroka = vse.slice(0, 200).filter(enaCelica).length * 2 < Math.min(200, vse.length);
    const prva = naZacetku.findIndex((v) => !(siroka && enaCelica(v)) && (!kje.length || kje.some((j) => polna(v, j))));
    const poImenu = naZacetku.findIndex((v, k) => v.celice.some((c) => IME_STOLPCA.test(uredi(c))) && !jePodatek(k));
    const v = vse[prva];
    if (poImenu >= 0 && !vse.slice(0, poImenu).some(imaStevilko)) g = poImenu;
    else if (v && !jePodatek(prva)) {
      const besedilo = (j: number) => polna(v, j) && !jeStevilka(v, j);
      // besedilo v stolpcu stevilk je glava, ce v takih stolpcih ni nobene stevilke; brez stevilskih stolpcev in pri golih stevilkah dokaza ni
      if (kje.some(besedilo) && !imaStevilko(v)) g = prva;
      // nad glavo ni zneskov (leto je lahko naslov)
      else if (odgovor(v, null) || vse.slice(0, prva).some((x) => imaStevilko(x) && !kje.some((j) => jeLeto(x, j)))) g = -1;
      else if (kje.some(besedilo) || !kje.length || v.celice.some((_, j) => besedilo(j)) || kje.some((j) => jeLeto(v, j)) || zaporedna(v.celice)) {
        if (odgovor(v, "D") === false) g = prva;
        else morda.add(v);
      }
    }
    // naslov nad podatki brez glave: pri zneskih je prazna celica, pri stetju pa vrstica prevec
    if (!denar && g < 0 && siroka) for (const x of vse.slice(0, Math.max(0, prva))) if (enaCelica(x)) morda.add(x);
  }
  // druga vrstica glave: 1 | 2 | 3 v obrazcu, isto stevilcno ime stolpca (Leto;2024 nad Izdelek;2024) ali leto pod besedilom pri izbiri #n
  const nad = Math.max(g, ...[...morda].map((v) => vse.indexOf(v)));
  const pod = vse[nad + 1];
  if (nad >= 0 && pod && (zaporedna(pod.celice) || (imena.length ? pod.celice.some((c, j) => golo(pod, j) && c.trim() === (vse[g]!.celice[j] ?? "").trim() && imena.some((i) => kljuc(i) === kljuc(c))) : denar && jeLeto(pod, mesto(z.stolpec!)!) && !jePodatek(nad + 1)))) morda.add(pod);
  let glava = g < 0 ? null : vse[g]!.celice;
  const stolpec = (s: string): number => {
    const n = mesto(s);
    if (n !== null) return n >= 0 && n < sirina ? n : zavrni(`Mesta ${s} v tabeli ni (stolpcev: ${sirina}).`);
    const kje = glava!.flatMap((c, i) => (kljuc(c) === kljuc(s) ? [i] : []));
    return kje.length === 1 ? kje[0]! : zavrni(`Stolpec »${kratko(s)}« je v glavi veckrat: ${kje.map((i) => `#${i + 1}`).join(", ")}. Izberi mesto.`);
  };
  const i = denar ? stolpec(z.stolpec!) : -1;
  const stolpci = denar ? [i] : stevilski.slice(0, 8);

  const opombe: string[] = [];
  /** Prve vrstice izida pred vsem drugim (neujemanje z vrstico vsote v tabeli). */
  const vrh: string[] = [];
  /** Prve tri z vsebino, druge s stevilko: vsaka izpuscena vrstica je nasteta (do 200). */
  const nastej = (x: Vrstica[]) =>
    `${x.length} (${x.slice(0, 3).map((v) => `vrstica ${st(v)} »${pokazi(v.celice, 100)}«`).join(", ")}${x.length > 3 ? `; vrstice ${x.slice(3, NAJVEC_VPRASANIH).map(st).join(", ")}` : ""}${x.length > NAJVEC_VPRASANIH ? ` in se ${x.length - NAJVEC_VPRASANIH}` : ""})`;
  /** Druga vrstica glave (»;neto;bruto«, »;(v EUR)«): brez stevk, besedilo nad stevilkami, drugod prazno ali ime stolpca. »Miza;po dogovoru« ni. */
  const drugaVrsticaGlave = (k: number): Vrstica[] => {
    const [v, pod] = [vse[k + 1], vse[k + 2]];
    if (!v || !pod || sirina < 2 || !stolpci.some((j) => polna(v, j) && jeStevilka(pod, j))) return [];
    return v.celice.every((c, j) => !/\d/.test(c) && (!c.trim() || jeStevilka(pod, j) || IME_STOLPCA.test(uredi(c)))) ? [v] : [];
  };
  // --- vec tabel v istem listu: glava pod drugim naslovom, drugacna glava v stolpcu zneska ali vsota v vsaki tabeli. Ista glava na vsaki strani
  // je ista tabela. Stevilka prve vrstice (naslov ali glava) v odgovoru pomeni celo tabelo
  type Tabela = { od: number; glava: number; do: number; naslov: string };
  const tabele: Tabela[] = [];
  /** Vse glave in naslovi tabel. */
  const naslovi = new Set<Vrstica>();
  /** Edino besedilo vrstice (naslov nad glavo). */
  const napis = (v: Vrstica | undefined) => {
    const c = v?.celice.filter((x) => x.trim()) ?? [];
    return c.length === 1 && /\p{L}/u.test(c[0]!) && razcleni(c[0]!).vrsta === "nerazumljeno" ? uredi(c[0]!) : "";
  };
  const drugaGlava = (v: Vrstica, k: number) =>
    !v.celice.some((c) => /\d/.test(c)) && stolpci.some((j) => polna(v, j) && vse[k + 1] && jeStevilka(vse[k + 1]!, j)) &&
    v.celice.some((c, j) => c.trim() && (IME_STOLPCA.test(uredi(c)) || kljuc(c) === kljuc(glava![j] ?? ""))) && polnihCelic(v) > 1;
  const imenaGlave = glava;
  if (imenaGlave) {
    vse.forEach((v, k) => {
      if (k < g) return;
      const kopija = enaki(v.celice, imenaGlave);
      if (kopija) naslovi.add(v);
      else if (!drugaGlava(v, k)) return;
      const zadnja = tabele.at(-1);
      // vrstica imen tik pod glavo je dvojna glava, ne nova tabela
      if (zadnja && !vse.slice(zadnja.glava + 1, k).some((x) => stolpci.some((j) => jeStevilka(x, j)))) return;
      const naslov = napis(vse[k - 1]);
      const od = naslov ? k - 1 : k;
      if (zadnja) zadnja.do = od;
      tabele.push({ od, glava: k, do: vse.length, naslov });
    });
  }
  const imaVsoto = (x: Tabela) => vse.slice(x.glava + 1, x.do).some((v) => v.celice.some((c) => SAMO_VSOTA.test(uredi(c)) && BESEDA_SESTEVKA.test(c)));
  const stran = /^(?:stran|str\.|page|seite|list)(?!\p{L})|(?<!\d)\d{1,3} ?(?:\/|od|of|von) ?\d{1,3}\)?$/iu;
  const drugNaslov = (x: Tabela) => !!x.naslov && !stran.test(x.naslov) && kljuc(x.naslov) !== kljuc(tabele[0]!.naslov);
  const vecTabel = tabele.length > 1 && (tabele.some((x) => drugNaslov(x) || !enaki(vse[x.glava]!.celice, glava!)) || tabele.every(imaVsoto));
  const prvaVrstica = (x: Tabela) => st(vse[x.od]!);
  const opisTabele = (x: Tabela) => `vrstice ${prvaVrstica(x)}-${st(vse[x.do - 1]!)}`;
  // glava in naslov nista podatek, zato vsoteVrstice pomeni »brez te tabele« sele, ko je v podatkiVrstice katera druga
  const izbrane = vecTabel ? tabele.filter((x) => so.has(prvaVrstica(x))) : tabele;
  const izpusceneTabele = izbrane.length ? tabele.filter((x) => !izbrane.includes(x) && niso.has(prvaVrstica(x))) : [];
  const nejasneTabele = tabele.filter((x) => !izbrane.includes(x) && !izpusceneTabele.includes(x));
  for (const x of tabele) for (const v of [vse[x.od]!, vse[x.glava]!, ...drugaVrsticaGlave(x.glava)]) naslovi.add(v);
  if (vecTabel) for (const x of tabele) so.delete(prvaVrstica(x)), niso.delete(prvaVrstica(x));
  else if (g >= 0 && odgovor(vse[g]!, null)) {
    if (imena.length) zavrni(`Vrstica ${st(vse[g]!)} je glava, ker ima zahtevano ime stolpca. Ce je podatek, izberi stolpec z mestom (#1, #2 ...).`);
    g = -1;
    glava = null;
    naslovi.clear();
  }
  const obe = [...so].filter((x) => niso.has(x));
  if (obe.length) zavrni(`Vrstica ${obe.join(", ")} je v odgovoru hkrati podatek in vsota. Nic ni izracunano.`);
  const nastejTabele = (x: Tabela[]) => x.map((y) => `»${pokazi(vse[y.od]!.celice, 60)}« (${opisTabele(y)})`).join(", ");
  if (vecTabel) opombe.push(`Po odgovoru vstete tabele: ${nastejTabele(izbrane)}${izpusceneTabele.length ? `; izpuscene: ${nastejTabele(izpusceneTabele)}` : ""}.`);

  // vrstica s prevec polji (decimalna vejica kot locilo v CSV) je izpuscen podatek: izid je DELNI
  const telo: Vrstica[] = [];
  const sirse: Vrstica[] = [];
  vse.forEach((v, k) => {
    if (k !== g && !izpusceneTabele.some((x) => k >= x.od && k < x.do)) (glava && k > g && v.celice.slice(glava.length).some((c) => c.trim()) ? sirse : telo).push(v);
  });
  if (sirse.length) opombe.push(`Izpuscene vrstice, ki imajo vec polji kot glava: ${nastej(sirse)}.`);

  // --- znesek in valuta vrstice: isti pomocnik za razvrstitev in za koncni izracun
  /** Stolpec valute po imenu ali po vsebini (brez glave, »Val.«): sicer bi se EUR in USD tiho sestela. */
  let stValute = glava ? glava.findIndex((c, j) => j !== i && STOLPEC_VALUTE.test(uredi(c))) : -1;
  if (stValute < 0) {
    let najvec = 0;
    for (const j of stolpcev) {
      let razlika = 0;
      if (j !== i) for (const v of telo) if (polna(v, j) && (!morda.has(v) || odgovor(v, "D")) && (razlika += VALUTA_SAMA.test(v.celice[j]!.trim()) ? 1 : -1) < -200) break;
      if (razlika > najvec) [najvec, stValute] = [razlika, j];
    }
  }
  const valutaGlave = new Map(stolpci.map((j) => [j, VALUTA_GLAVE.exec(uredi(glava?.[j] ?? ""))?.[1]]));
  const zapisi = new Map<number, Zapis | null>();
  /** Zapis dvoumnih celic stolpca: izrecna izbira ali enoten dokaz v istem stolpcu. */
  const zapisStolpca = (j: number): Zapis | null => {
    if (!zapisi.has(j)) {
      const dokazi = new Set(telo.flatMap((v) => { const c = preberi(v, j); return c.vrsta === "stevilo" && c.dokaz ? [c.dokaz] : []; }));
      zapisi.set(j, z.zapis ?? (dokazi.size === 1 ? [...dokazi][0]! : null));
    }
    return zapisi.get(j)!;
  };
  /** »$« pomeni edino dolarsko valuto tabele (USD, CAD, AUD); brez nje ali pri dveh ostane »$«. */
  let dolar = "";
  let dolarji: string[] = [];
  const enota = (x: string) => {
    if (x !== "$") return x;
    if (!dolar) {
      const kode = new Set(telo.flatMap((v) => [...stolpci.map((j) => { const c = preberi(v, j); return "valuta" in c ? c.valuta : null; }), uredi(v.celice[stValute] ?? "").toUpperCase()]));
      for (const x of valutaGlave.values()) kode.add(x?.toUpperCase() ?? null);
      dolarji = ["AUD", "CAD", "USD"].filter((k) => kode.has(k));
      dolar = dolarji.length === 1 ? dolarji[0]! : "$";
    }
    return dolar;
  };
  const vrednost = (c: Celica, zapis: Zapis | null): Stevilo | null => (c.vrsta === "stevilo" ? c.v : c.vrsta === "dvoumno" && zapis ? c[zapis] : null);
  /** null = prazna celica, niz = nerazumljena (za izpis). */
  const znesek = (v: Vrstica, j: number, zapis: Zapis | null): { v: Stevilo; valuta: string } | string | null => {
    const c = preberi(v, j);
    if (c.vrsta === "prazno") return null;
    const x = vrednost(c, zapis);
    const svoja = "valuta" in c && c.valuta ? enota(c.valuta) : null;
    const vrstica = stValute >= 0 ? uredi(v.celice[stValute] ?? "") : "";
    const iz = vrstica && VALUTA_CELICE.test(vrstica) ? enota(enoValuta(vrstica)) : null;
    // celica pravi €, stolpec valute USD: ne vemo, kaj drzi; »valuta«, ki ni koda, ni valuta
    if (!x || (svoja && iz && svoja !== iz) || (vrstica && !iz)) return `${v.celice[j]}${x ? ` / ${vrstica}` : ""}`;
    const izGlave = valutaGlave.get(j);
    return { v: x, valuta: svoja ?? iz ?? (izGlave ? enota(enoValuta(izGlave)) : "") };
  };

  // --- razvrstitev
  /** Oznaka je lahko razdeljena na vec celic (»Za« | »placilo«). */
  const cela = (x: Oznaka[]) => (x.length === 1 ? x[0]!.s : x.map((y) => y.s).join(" "));
  /** Vrste vrednosti po stolpcih: datumi in obdobja, stevilke, besedila (brez vrstic z besedo vsote). */
  const [datumov, stevilk, besedilnih] = [stolpcev.map(() => 0), stolpcev.map(() => 0), stolpcev.map(() => 0)];
  const osnove = telo.map((v) => {
    let [t, d, n] = [0, 0, 0];
    const oznake: Oznaka[] = [];
    const polni: number[] = [];
    v.celice.forEach((c, j) => {
      const s = c.trim();
      // valuta, stevilka in sam pomisljaj niso oznaka
      if (!s || /^[\p{Pd}−]+$/u.test(s) || VALUTA_SAMA.test(s) || (j === stValute && VALUTA_CELICE.test(s))) return;
      n++;
      const stevilka = jeStevilka(v, j);
      // neberljiv znesek ali valuta ni podatek o vrstici, beseda vsote v taki celici pa velja
      const drugo = j !== i && j !== stValute;
      if (drugo && !(stevilka && stolpci.includes(j))) polni.push(j);
      if (stevilka) return void (drugo && stevilk[j]!++);
      if (drugo) t++;
      const jeDatum = /\d/.test(c) && (!!datumCelice(v, j) || KRATEK_DATUM.test(uredi(c)));
      if (jeDatum) d++;
      // S K U P A J je ena beseda
      oznake.push({ s: /^(?:\p{L} ){3,}\p{L}\P{L}*$/u.test(uredi(c)) ? uredi(c).replace(/(?<=\p{L}) (?=\p{L})/gu, "") : uredi(c), j, datum: jeDatum });
    });
    return { v, t, d, p: polni.length, n, oznake, polni, beseda: BESEDA_VSOTE.test(cela(oznake)) };
  });
  // beseda, ki jo ima v istem stolpcu velika vecina vrstic z nekaj ponavljajocimi vrednostmi (Stopnja »DDV 22 %«), ni znak vrstice, ki ima se
  // drugo oznako; pri skupinah z eno vrstico je vsot do dve tretjini
  const prvaBeseda = (s: string) => BESEDA_VSOTE.exec(s)?.[0].toLowerCase();
  const obicajna = new Map<number, string>();
  if (osnove.filter((o) => o.beseda && o.oznake.length - o.d > 1).length >= Math.max(3, osnove.length * 0.7)) {
    const po = new Map<number, { n: number; razlicne: Set<string>; besede: Map<string, number> }>();
    for (const x of osnove.flatMap((o) => o.oznake)) {
      if (x.datum) continue;
      const y = po.get(x.j) ?? { n: 0, razlicne: new Set(), besede: new Map() };
      const w = prvaBeseda(x.s);
      y.n++;
      y.razlicne.add(x.s.replace(/[\d.,]+/g, "#"));
      if (w) y.besede.set(w, (y.besede.get(w) ?? 0) + 1);
      po.set(x.j, y);
    }
    for (const [j, y] of po) for (const [w, n] of y.besede) if (n * 4 >= osnove.length * 3 && y.razlicne.size * 2 <= y.n) obicajna.set(j, w);
  }
  /** Kratka imena izracunov ob drugih oznakah, po stolpcih: vrednost, ki se ponovi (Status »plan«), je lastnost vrstice. */
  const imenaIzracunov = new Map<string, number>();
  const kljucImena = (x: Oznaka) => `${x.j} ${x.s.toLowerCase()}`;
  const opisi = osnove.map(({ v, t, d, p, n, oznake: vseOznake, polni, beseda: kjerkoli }, k) => {
    const brez = obicajna.size && kjerkoli ? vseOznake.filter((x) => !obicajna.has(x.j) || obicajna.get(x.j) !== prvaBeseda(x.s)) : vseOznake;
    const oznake = brez.some((x) => !x.datum) ? brez : vseOznake;
    const beseda = oznake === vseOznake ? kjerkoli : BESEDA_VSOTE.test(cela(oznake));
    const samoVsota = oznake.length === 1 && SAMO_VSOTA.test(oznake[0]!.s);
    const obdobje = vseOznake.length - d === 1 && OBDOBJE.test(vseOznake.find((x) => !x.datum)!.s);
    const edina = t - d === 1 ? vseOznake.find((x) => !x.datum && x.j !== i && x.j !== stValute) : undefined;
    for (const x of vseOznake) if (x !== edina && !x.datum && kratkoIme(x.s) && !LASTNOST.test(x.s) && !STOLPEC_LASTNOSTI.test(glava?.[x.j] ?? "")) imenaIzracunov.set(kljucImena(x), (imenaIzracunov.get(kljucImena(x)) ?? 0) + 1);
    for (const x of vseOznake) if (x.datum || obdobje) datumov[x.j]!++;
      else if (!beseda) besedilnih[x.j]!++;
    // ponovljena glava; delno enaka je sumljiva samo, ce je ime stolpca stevilka (sicer celica ni znesek)
    const delnoGlava = glava && denar && polna(v, i) && /^\d+$/.test((glava[i] ?? "").trim()) && kljuc(v.celice[i]!) === kljuc(glava[i]!) && v.celice.some((c, j) => j !== i && c.trim() && kljuc(c) === kljuc(glava[j] ?? ""));
    return {
      v, t, d, p, n, oznake: vseOznake, polni, obdobje, edina, tuja: false,
      // edina oznaka »Znesek« ni beseda vsote, a tudi ne ime postavke
      beseda: (beseda && samoVsota ? 2 : beseda || samoVsota ? 1 : 0) as 0 | 1 | 2,
      sestevek: !vseOznake.length || (beseda && BESEDA_SESTEVKA.test(cela(oznake))),
      izracun: !edina ? null : !d && IME_IZRACUNA.test(edina.s) ? ("da" as const) : kratkoIme(edina.s) ? ("rob" as const) : (null as "da" | "rob" | null),
      vrzel: k > 0 && st(v) - st(telo[k - 1]!) > 1,
      glava: glava && (v.st < vse[g]!.st || naslovi.has(v)) ? ("da" as const) : delnoGlava || (morda.size && [...morda].some((m) => v === m || enaki(v.celice, m.celice))) ? ("morda" as const) : null,
    };
  });
  // ime izracuna ob drugi oznaki (»torek | Prenos«) v stolpcu, ki ga imajo skoraj vse vrstice
  for (const o of imenaIzracunov.size ? opisi : []) if (o.oznake.some((x) => imenaIzracunov.get(kljucImena(x)) === 1 && besedilnih[x.j]! * 4 >= opisi.length * 3)) o.izracun ??= "rob";
  // besedilo v stolpcu datumov ali obdobij; v stolpcu stevilk samo, ko je to edina oznaka (»po dogovoru« ob imenu postavke je podatek)
  for (const o of opisi) o.tuja = !o.obdobje && o.oznake.some((x) => !x.datum && !/\d/.test(x.s) && Math.max(datumov[x.j]!, o.edina === x ? stevilk[x.j]! : 0) > Math.max(1, besedilnih[x.j]!));
  const razvrstiZa = (branje: Zapis | null): Razvrstitev & { merilo: number } => {
    const merila: Array<{ q: bigint; e: bigint; m: number }> = [];
    const zneski = stolpci.map((j) => {
      const x = telo.map((v) => { const c = znesek(v, j, zapisStolpca(j) ?? branje); return c && typeof c !== "string" ? c : null; });
      const m = x.reduce((a, c) => Math.max(a, c?.v.m ?? 0), 0);
      const valut = new Set(x.flatMap((c) => (c ? [c.valuta] : []))).size;
      if (denar && valut > NAJVEC_VALUT) zavrni(`V tabeli je ${valut} razlicnih valut (najvec ${NAJVEC_VALUT}); preveri stolpec valute.`);
      const celi = x.map((c) => c && { x: naMerilo(c.v, m), valuta: valut > NAJVEC_VALUT ? "" : c.valuta });
      // Excel hrani 15 mest: pri dolgih decimalkah zadnja mesta ne stejejo; sicer je razlika do 2 v zadnjem mestu lahko zaokrozitev
      const q = 10n ** BigInt(Math.max(0, celi.reduce((a, c) => a + (!c ? 0n : c.x < 0n ? -c.x : c.x), 0n).toString().length - 13));
      merila.push({ q, e: q > 1n ? 1n : m > 1 ? 2n : 0n, m });
      return celi;
    });
    return { ...razvrsti(opisi.map((o, k): Opis => Object.assign(nedolocen ? { ...o } : o, { z: zneski.map((x) => x[k]!) })), merila, denar, !!z.zVsotami, sirse.length > 0, odgovor), merilo: merila[0]?.m ?? 0 };
  };
  const nedolocen = stolpci.some((j) => !zapisStolpca(j) && telo.some((v) => preberi(v, j).vrsta === "dvoumno"));
  const dvoumne = (v: Vrstica[], j: number) => v.filter((v) => preberi(v, j).vrsta === "dvoumno").map((v) => v.celice[j]!);
  const vprasajZapis = (x: string[], j: number) =>
    `V stolpcu #${j + 1} je ${x.length} dvoumnih stevil${primeri(x)}: pika ali vejica je lahko locilo tisocic ali decimalk, stolpec tega ne pove enotno. Vprasaj lastnika in ponovi z zapis: "sl" (1.234 = tisoc dvesto) ali "en" (1.234 = ena cela).`;
  // zapisa ni mogoce dokazati: velja branje, pri katerem se ujema vec vsot. Dvoumne so lahko samo vsote in takrat zapisa ni treba vprasati;
  // stetje zapisa ne sprasuje, zato ob enakem ujemanju velja strozje branje
  const najboljsaRazvrstitev = () => (nedolocen ? (["sl", "en"] as const) : [null]).map(razvrstiZa).sort((a, b) => b.ujema.size + b.skupin - a.ujema.size - a.skupin || (denar ? 1 : -1) * (a.nejasne.length - b.nejasne.length))[0]!;
  const brezZapisa = (x: Razvrstitev) => (denar && nedolocen ? dvoumne(x.podatki.map((o) => o.v), i) : []);
  let r = najboljsaRazvrstitev();
  if (r.nejasne.length > NAJVEC_VPRASANIH && odgovorjeno) {
    // prevec vrstic za nastevanje: odgovor za prvo vrstico vrste velja za vso vrsto, izjeme so navedene s stevilkami
    for (const znak of Object.keys(ZNAKI) as Znak[]) {
      const prva = r.nejasne.find((x) => x.znak === znak)?.o.v.st ?? -1;
      const vzorec = r.odgovorjene.find((x) => x.znak === znak && x.o.v.st < prva);
      if (vzorec) (vzorec.je ? so : niso).add(znak);
    }
    r = najboljsaRazvrstitev();
  }
  const nejasne = [...nejasneTabele.map((x) => ({ celice: [pokazi(vse[x.od]!.celice, 60), opisTabele(x)], znak: "E" as Znak, st: prvaVrstica(x) })), ...r.nejasne.map((x) => ({ celice: x.o.v.celice, znak: x.znak, st: st(x.o.v) }))];
  if (nejasne.length || brezZapisa(r).length) {
    zavrni([brezZapisa(r).length ? vprasajZapis(brezZapisa(r), i) : "", nejasne.length ? vprasajVrstice(nejasne, i, odgovorjeno, !!t.zacetkiListov && !t.stevilkeVrstic) : ""].filter(Boolean).join("\n"));
  }
  let vrstice = r.podatki.map((o) => o.v);
  const prviPodatek = (r.podatki.find((o) => o.z.some(Boolean)) ?? r.podatki[0])?.v ?? vse[0]!;
  if (r.vsote.length) opombe.push(`Izpuscene vrstice z oznako vsote: ${nastej(r.vsote.map((o) => o.v))}.`);
  if (r.glave.length) opombe.push(`Izpuscene glave in naslovi: ${nastej(r.glave.map((o) => o.v))}.`);
  if (r.niso.length) opombe.push(`Po odgovoru izpuscene vrstice, ki niso podatki: ${nastej(r.niso.map((o) => o.v))}.`);
  if (r.so.length) opombe.push(`Po odgovoru so podatki: ${nastej(r.so.map((o) => o.v))}. Ce tega ni potrdil lastnik, ga vprasaj.`);
  const vstete = z.zVsotami ? r.podatki.filter((o) => o.beseda).map((o) => o.v) : [];
  if (vstete.length) opombe.push(`Po izbiri so vstete tudi vrstice z oznako vsote: ${nastej(vstete)}.`);
  const povejIzbiro = (j: number) => {
    const x = dvoumne(vrstice, j);
    const zapis = zapisStolpca(j);
    if (!x.length) return zapis;
    if (!zapis) zavrni(vprasajZapis(x, j));
    const izbira = `${x.length} dvoumnih stevil${primeri(x)} prebranih ${NAZIV_ZAPISA[zapis!]}, ${z.zapis ? "ker je tako izbrano" : "ker tako kazejo druge celice stolpca"}.`;
    if (!opombe.includes(izbira)) opombe.push(izbira);
    return zapis;
  };

  /**
   * Vrstica, iz katere velja vrednost stolpca skupine ali filtra. Prazna celica prevzame vrednost nad sabo pri zdruzenih celicah (XLSX) in ko je
   * prazno pod prvo vrednostjo v VSEH skupinah (vsaj dveh, vsaka enkrat); ce je to samo mogoce, izracunajTabelo pokaze oba izida. Ponavljanje iste
   * vrednosti v zaporednih vrsticah pomeni, da je prazno res prazno. Zneski se ne podedujejo.
   */
  const izvori = new Map<number, Map<Vrstica, Vrstica>>();
  const vsiPodatki = vrstice;
  const izvor = (j: number, ime: string) => {
    const ze = izvori.get(j);
    if (ze) return (v: Vrstica) => ze.get(v) ?? v;
    const m = new Map<Vrstica, Vrstica>();
    izvori.set(j, m);
    const prazne = vsiPodatki.filter((v) => !polna(v, j)).length;
    if (prazne && j !== i && !vsiPodatki.some((v) => jeStevilka(v, j) && !golo(v, j))) {
      const zdruzene = new Map((t.zdruzene ?? []).flatMap(([od, do_, s]) => (s === j ? Array.from({ length: do_ - od }, (_, k) => [od + 1 + k, od] as const) : [])));
      const zakaj = zdruzene.size ? "zdruzene celice" : "prazno pod prvo vrednostjo vsake skupine";
      if (zdruzene.size) {
        // v stolpcu z zdruzenimi celicami je druga prazna celica res prazna
        const poMestu = new Map(vse.map((v) => [v.st, v]));
        for (const v of vsiPodatki) {
          const x = polna(v, j) ? undefined : poMestu.get(zdruzene.get(v.st) ?? -1);
          if (x) m.set(v, x);
        }
      } else {
        // oznaka potrjene vsote nad postavkami (»Stanovanje;;600«) velja zanje
        const vsote = prazne < vsiPodatki.length ? [] : r.niso.map((o) => o.v).filter((v) => polna(v, j) && v.st < vsiPodatki.at(-1)!.st);
        const vrstice = vsote[0] && vsote[0].st < vsiPodatki[0]!.st ? [...vsote, ...vsiPodatki].sort((a, b) => a.st - b.st) : vsiPodatki;
        const nad: Array<[Vrstica, Vrstica]> = [];
        const vrednostiSkupin = new Set<string>();
        let [dokazano, mogoce] = [true, true];
        let [prva, prejsnja]: Array<Vrstica | null> = [null, null];
        for (const v of vrstice) {
          if (polna(v, j)) {
            if (prejsnja && polna(prejsnja, j)) {
              dokazano = false;
              mogoce &&= kljuc(prejsnja.celice[j]!) !== kljuc(v.celice[j]!);
            }
            dokazano &&= !vrednostiSkupin.has(kljuc(v.celice[j]!));
            vrednostiSkupin.add(kljuc(v.celice[j]!));
            prva = v;
          } else if (prva) {
            nad.push([v, prva]);
            dokazano &&= st(v) - st(prejsnja!) === 1;
          } else mogoce = dokazano = false;
          prejsnja = v;
        }
        dokazano &&= vrednostiSkupin.size > 1 && !polna(prejsnja!, j);
        if (dokazano || (mogoce && vrednostNad)) for (const [v, x] of nad) m.set(v, x);
        else if (mogoce && nad.length) nedokazano.push(`${nad.length} vrstic ima prazen stolpec »${kratko(ime)}«`);
      }
      if (m.size) opombe.push(`V stolpcu »${kratko(ime)}« za ${m.size} praznih celic velja vrednost nad njimi (${zakaj}).`);
    }
    if (prazne > m.size) opombe.push(`V stolpcu »${kratko(ime)}« ${prazne - m.size} vrstic ima prazno celico.`);
    return (v: Vrstica) => m.get(v) ?? v;
  };

  const brezSumnikov = (s: string) => kljuc(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
  /** Filter po besedilu; brez zadetka pove vrednosti, ki se od iskane razlikujejo samo po sumnikih. */
  const poBesedilu = (f: FilterRacuna, vrednostV: (v: Vrstica) => string) => {
    const ustreza = (a: string, b: string) => (f.pogoj === "vsebuje" ? a.includes(b) : a === b);
    const zadetki = vrstice.filter((v) => ustreza(kljuc(vrednostV(v)), kljuc(f.vrednost)));
    const podobne = new Map<string, number>();
    for (const v of zadetki.length ? [] : vrstice) if (ustreza(brezSumnikov(vrednostV(v)), brezSumnikov(f.vrednost))) podobne.set(uredi(vrednostV(v)), (podobne.get(uredi(vrednostV(v))) ?? 0) + 1);
    if (podobne.size) opombe.push(`Vrednosti »${kratko(f.vrednost)}« v stolpcu »${kratko(f.stolpec)}« ni; je pa ${[...podobne].slice(0, 5).map(([s, n]) => `»${kratko(s)}« (${n} vrstic)`).join(", ")}. Ponovi filter s tem zapisom.`);
    return zadetki;
  };

  const pred = vrstice.length;
  const izpusceneFiltra: string[] = [];
  for (const f of filter) {
    const i = stolpec(f.stolpec);
    const iskano = kljuc(f.vrednost);
    if (!iskano) zavrni("Vrednost filtra je prazna.");
    const poVelikosti = f.pogoj !== "enako" && f.pogoj !== "vsebuje" && !datum(f.vrednost);
    const vir = poVelikosti ? (v: Vrstica) => v : izvor(i, f.stolpec);
    if (f.pogoj === "vsebuje") {
      vrstice = poBesedilu(f, (v) => vir(v).celice[i] ?? "");
      continue;
    }
    const cilj = razcleni(f.vrednost);
    // od 00:00:00 ali do 23:59:59 pomeni cel dan in velja tudi za celice brez ure
    const meja = datum(f.vrednost);
    const rob = f.pogoj === "vsaj" || f.pogoj === "manjse" ? " 00:00:00" : " 23:59:59";
    const dan = f.pogoj !== "enako" && meja?.endsWith(rob) ? meja.slice(0, 10) : meja;
    // enako z besedilom (ime, sifra): samo enak niz; s stevilom ali datumom: enako kot drugi pogoji (vrednost, dan, valuta, nejasne celice)
    if (f.pogoj === "enako" && !dan && cilj.vrsta !== "stevilo" && cilj.vrsta !== "dvoumno") {
      vrstice = poBesedilu(f, (v) => vir(v).celice[i] ?? "");
      continue;
    }
    const zapis = dan ? null : povejIzbiro(i);
    const n = vrednost(cilj, zapis);
    if (!dan && !n) zavrni(cilj.vrsta === "dvoumno" ? `Vrednost filtra »${kratko(f.vrednost)}« je dvoumna: dodaj zapis "sl" ali "en".` : `Vrednost filtra »${kratko(f.vrednost)}« ni stevilo ali datum.`);
    if (!dan && cilj.vrsta === "dvoumno") opombe.push(`Dvoumna vrednost filtra »${kratko(f.vrednost)}« je prebrana ${NAZIV_ZAPISA[zapis!]}.`);
    const nejasne: string[] = [];
    const ciljValuta = "valuta" in cilj && cilj.valuta ? enota(cilj.valuta) : null;
    let praznih = 0;
    const valute = new Set<string>(ciljValuta ? [ciljValuta] : []);
    const velja = (r: number) => (f.pogoj === "enako" ? r === 0 : f.pogoj === "vecje" ? r > 0 : f.pogoj === "manjse" ? r < 0 : f.pogoj === "vsaj" ? r >= 0 : r <= 0);
    vrstice = vrstice.filter((vrstica) => {
      const v = vir(vrstica);
      const surova = v.celice[i] ?? "";
      if (f.pogoj === "enako" && surova && kljuc(surova) === iskano) return true;
      // prazna celica (Breme in Dobro v svojih stolpcih) ne ustreza nobenemu pogoju o znesku in ni nejasna; brez datuma ne vemo, kam vrstica sodi
      if ((f.pogoj === "enako" || !dan) && (!surova.trim() || preberi(v, i).vrsta === "prazno")) return praznih++, false;
      if (dan) {
        const d = datumCelice(v, i);
        // datum brez ure proti meji z uro istega dne: ne vemo, ali je pred njo ali za njo
        if (!d || (d.length < dan.length && dan.startsWith(d))) return nejasne.push(surova), false;
        // meja brez ure velja za cel dan
        const a = dan.length === 10 ? d.slice(0, 10) : d;
        return velja(a < dan ? -1 : a > dan ? 1 : 0);
      }
      const c = preberi(v, i);
      const x = vrednost(c, zapis);
      if (!x) return nejasne.push(surova), false;
      const valuta = "valuta" in c && c.valuta ? enota(c.valuta) : "";
      if (valuta === URE && ciljValuta !== URE) zavrni(`Stolpec »${kratko(f.stolpec)}« ima ure (${uredi(surova)}): vrednost filtra napisi enako, npr. ${/^\d+$/.test(iskano) ? iskano : 8}:00.`);
      if (valuta !== URE && ciljValuta === URE) return nejasne.push(surova), false;
      // 50 EUR ni 50 USD; brez oznake na eni strani se primerja stevilka (opomba spodaj)
      if (ciljValuta && valuta && valuta !== ciljValuta) return false;
      valute.add(valuta);
      return velja(primerjaj(x, n!));
    });
    if (nejasne.length) opombe.push(`Pri filtru stolpca #${i + 1} ${nejasne.length} vrstic ni upostevanih, ker celica ni ${dan ? `datum${dan.length > 10 ? " z uro" : ""}` : "stevilo"}${primeri(nejasne)}.`);
    if (praznih && poVelikosti) opombe.push(`V stolpcu »${kratko(f.stolpec)}« ${praznih} vrstic ima prazno celico.`);
    // zanka, ne push(...x): 200.000 argumentov preseze sklad
    for (const x of nejasne) izpusceneFiltra.push(x);
    if (valute.size > 1) opombe.push("Filter primerja stevilko ne glede na valuto.");
  }

  if (z.skupina) izvor(stolpec(z.skupina), z.skupina);

  const izpis: string[] = [];
  if (imeLista) izpis.push(imeLista);
  izpis.push(glava ? `Glava: ${pokazi(glava, 300)} (vrstica ${st(vse[g]!)} ni podatek)` : `Tabela je brez glave: vrstica ${st(prviPodatek)} »${pokazi(prviPodatek.celice, 100)}« je ze podatek.`);
  /** Izid ni izid celega stolpca: prebran samo zacetek ali celice, ki jih ni bilo mogoce prebrati. Prva vrstica izida, ime izida »Delna ...«. */
  let delno = t.skrajsano;
  delno ||= sirse.length > 0;
  const koncaj = (nerazumljene: string[]) => {
    const razlogi = [
      ...(t.skrajsano ? ["tabela je prevelika, prebran je samo njen zacetek"] : []),
      ...(nerazumljene.length ? [`${nerazumljene.length} celic ni upostevanih${primeri(nerazumljene)}`] : []),
      ...(sirse.length ? [`${sirse.length} vrstic ima vec polji kot glava in ni upostevanih`] : []),
    ];
    izpis.unshift(...vrh);
    if (razlogi.length) izpis.unshift(`DELNI IZID: ${razlogi.join("; ")} - to ni ${z.racun === "sestej" ? "vsota" : "izid"} celega stolpca. Povej lastniku.`);
    return { vrstice: izpis, oznake };
  };
  // skrite vrstice Excela so v izracunu (kot v Excelovi SUM); lastnik mora vedeti, ker jih v Excelu ne vidi
  const skrite = t.skriteVrstice ? new Set(t.skriteVrstice) : null;
  const skritih = skrite ? vrstice.filter((v) => skrite.has(v.st)).length : 0;
  if (skritih) opombe.push(`V izracunu je ${skritih} vrstic, ki so v Excelu skrite (ali filtrirane) - Excel jih ne kaze, v vsoti pa so.`);
  const naziv = (s: string) => (delno ? `Delna ${s.toLowerCase()}`.replace("Delna povprecje", "Delno povprecje").replace("Delna stevilo", "Delno stevilo").replace(/^Delna naj/, "Delni naj") : s);
  const obseg = () => (t.skrajsano ? "Obseg: samo prebrani zacetek tabele." : delno ? "Obseg: tabela, a ne vse celice ali vrstice (glej DELNI IZID)." : "Obseg: celotna tabela.");
  /** Vrstice do meje izpisa (dolge opombe jo zmanjsajo, a ne pod 2000; dva izida jih imata po 2000, z vec kot 9 valutami nic); ostanek je prestet. */
  const doMeje = (x: string[], kaj: string) => {
    let prostora = nedokazano.length ? (samoIzid(izpis).length > 9 ? 0 : 2000) : Math.max(2000, NAJVEC_IZPISA - Math.max(0, dolzina([...vrh, ...izpis].join("\n")) - 1000));
    const gre = x.findIndex((v) => (prostora -= dolzina(v) + 1) < 0);
    izpis.push(...(gre < 0 ? x : x.slice(0, gre)));
    if (gre >= 0) izpis.push(`Ni izpisanih: ${x.length - gre} ${kaj}.`);
  };
  const skupine = <T,>(x: T[], vrstica: (v: T) => Vrstica) => {
    const i = z.skupina ? stolpec(z.skupina) : -1;
    const vir = izvor(i, z.skupina ?? "");
    const ven = new Map<string, { ime: string; v: T[] }>();
    for (const v of x) {
      const ime = uredi(vir(vrstica(v)).celice[i] ?? "");
      const s = ven.get(kljuc(ime)) ?? { ime: ime || "(prazno)", v: [] };
      s.v.push(v);
      ven.set(kljuc(ime), s);
    }
    return [...ven.values()];
  };

  const opisVrstice = new Map(r.podatki.map((o) => [o.v, o]));
  let oznake: Izpis["oznake"] = () => [];
  /** Kaj je steto: v kratki tabeli oznake vseh vrstic, v dolgi robovi, najvecji zneski, vrstice drugacne oblike (redkejse prej) in na koncu izida oznake. */
  const povejStete = (x: Vrstica[], najvecje: Vrstica[]): string[] => {
    if (!x.length) return [];
    const besedila = (v: Vrstica) => opisVrstice.get(v)!.oznake.filter((y) => !y.datum).map((y) => y.s);
    /** Vsak stolpec dobi svoj delez, da je vidna tudi zadnja oznaka vrstice. */
    const oznaka = (v: Vrstica) => {
      const b = besedila(v);
      const deli = b.length ? b : opisVrstice.get(v)!.oznake.map((y) => y.s);
      return kratko(deli.map((d) => kratko(d, Math.max(10, Math.floor(40 / deli.length)))).join(" ") || pokazi(v.celice), 60);
    };
    const prvih = (y: Vrstica[], opis: (v: Vrstica) => string) => `${y.slice(0, NAJVEC_OZNAK).map(opis).join(", ")}${y.length > NAJVEC_OZNAK ? ` in se ${y.length - NAJVEC_OZNAK}` : ""}`;
    // »Prenos« ob datumu je obicajno postavka, »Število postavk« ni: izid ne sprasuje, a taksno vrstico vedno pove, dokler je lastnik ne potrdi
    const potrjene = new Set(r.so);
    const povzetki = x.filter((v) => {
      const o = opisVrstice.get(v)!;
      return (o.izracun || (o.edina && IME_IZRACUNA.test(o.edina.s))) && !odgovor(v, null) && !potrjene.has(o);
    });
    const povejPovzetke = povzetki.length
      ? [`Stete kot postavke, a po imenu so lahko povzetek: ${prvih(povzetki, (v) => `${st(v)} »${oznaka(v)}«${denar ? ` ${kratko(uredi(v.celice[i]!), 20)}` : ""}`)}. Povej jih lastniku; ce katera ni postavka, ponovi z vsoteVrstice: [${povzetki.slice(0, NAJVEC_OZNAK).map(st).join(", ")}].`]
      : [];
    if (x.length <= NAJVEC_OZNAK) {
      const obmocja: Array<[number, number]> = [];
      for (const n of x.map(st)) if (obmocja.at(-1)?.[1] === n - 1) obmocja.at(-1)![1] = n;
        else obmocja.push([n, n]);
      return [`Upostevane: ${x.map(oznaka).join(", ")} (vrstice ${obmocja.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(", ")}). Povej jih lastniku.`, ...povejPovzetke];
    }
    const cela = (v: Vrstica) => `${st(v)} »${pokazi(v.celice, 60)}«`;
    const oblika = (v: Vrstica) => opisVrstice.get(v)!.polni.join();
    const oblike = new Map<string, number>();
    for (const v of x) oblike.set(oblika(v), (oblike.get(oblika(v)) ?? 0) + 1);
    const vecina = [...oblike].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const drugacne = oblike.size > 1 ? x.filter((v) => oblika(v) !== vecina).sort((a, b) => oblike.get(oblika(a))! - oblike.get(oblika(b))!) : [];
    // najprej oznake, ki so jim druge najmanj podobne (skupna beseda, enaka oblika vrstice), nato redke: »Tecaj« med artikli
    oznake = (prostora) => {
      const razlicne = new Map<string, { k: string; n: number; podobnih: number }>();
      for (const v of x) {
        const brez = opisVrstice.get(v)!.oznake.length ? "(samo datum)" : "(brez oznake)";
        const s = besedila(v).join(" ") || brez;
        let y = razlicne.get(s);
        if (!y) razlicne.set(s, (y = { k: s === brez ? s : oznaka(v), n: 0, podobnih: Infinity }));
        y.n++;
        y.podobnih = Math.min(y.podobnih, oblike.get(oblika(v))!);
      }
      const besede = (s: string) => s.toLowerCase().match(/\p{L}{3,}/gu) ?? [""];
      const oznakZBesedo = new Map<string, number>();
      for (const { k } of razlicne.values()) for (const b of besede(k)) oznakZBesedo.set(b, (oznakZBesedo.get(b) ?? 0) + 1);
      for (const y of razlicne.values()) y.podobnih = Math.min(y.podobnih, besede(y.k).reduce((a, b) => Math.max(a, oznakZBesedo.get(b)!), 0));
      const nastete = new Map<string, string>();
      for (const { k, n } of [...razlicne.values()].sort((a, b) => a.podobnih - b.podobnih || a.n - b.n)) {
        if (nastete.has(k)) continue; // razlika je sele za rezom: steje med nenastete
        const zapis = n > 1 ? `${k} (${n}x)` : k;
        if ((prostora -= dolzina(zapis) + 2) < 0) break;
        nastete.set(k, zapis);
      }
      const ni = razlicne.size - nastete.size;
      return [
        ...(ni ? [`Ni nastetih: ${ni} oznak (nastete so tiste, ki so drugim najmanj podobne). Med njimi je lahko vrstica, ki ni postavka (tecaj, stevilo, faktor): poisci jo z racun "filtriraj" in pogojem "vsebuje" ali povej lastniku, da niso pregledane.`] : []),
        ...(nastete.size ? [`Oznake: ${[...nastete.values()].join(", ")}.`] : []),
      ];
    };
    return [
      `Prva in zadnje tri upostevane vrstice: ${[x[0]!, ...x.slice(-3)].map(cela).join(", ")}${najvecje.length ? `; najvecji zneski: ${najvecje.map(cela).join(", ")}` : ""}. Povej jih lastniku.`,
      ...povejPovzetke,
      ...(drugacne.length ? [`Po obliki drugacne od vecine: ${prvih(drugacne, (v) => `${st(v)} ${oznaka(v)}`)}.`] : []),
    ];
  };

  if (!denar) {
    delno ||= izpusceneFiltra.length > 0;
    izpis.push(`${naziv("Stevilo vrstic")}: ${vrstice.length}`, ...(filter.length ? [`Pregledanih vrstic: ${pred}.`] : []), ...(z.racun === "prestej" ? povejStete(vrstice, []) : []), ...opombe, obseg());
    if (z.racun === "filtriraj") doMeje(vrstice.map((v) => `- ${pokazi(v.celice, 400)}`), "vrstic");
    else if (z.skupina) doMeje(skupine(vrstice, (v) => v).sort((a, b) => b.v.length - a.v.length).map((s) => `- ${kratko(s.ime, 80)}: ${s.v.length}`), "skupin");
    return koncaj(izpusceneFiltra);
  }

  const zapis = povejIzbiro(i);
  const nerazumljene: string[] = [];
  let praznih = 0;
  const razdelki: Vrstica[] = [];
  const podatki: Array<{ v: Stevilo; valuta: string; vrstica: Vrstica }> = [];
  for (const v of vrstice) {
    const x = znesek(v, i, zapis);
    if (x === null) {
      praznih++;
      if (napis(v)) razdelki.push(v);
    } else if (typeof x === "string") nerazumljene.push(x);
    else podatki.push({ ...x, vrstica: v });
  }
  // naslov razdelka (»Odhodki«) lahko pomeni, da izid zdruzuje razlicne stvari
  if (razdelki.length) opombe.push(`Vrstice samo z besedilom, brez zneska: ${nastej(razdelki)}.`);
  if (dolarji.length) opombe.push(dolarji.length === 1 ? `Znak $ je stet kot ${dolar} (edina dolarska valuta v tabeli).` : `Znak $ je lahko ${dolarji.join(" ali ")}, zato je sestet posebej.`);
  if (!podatki.length) zavrni(`V stolpcu ni nobenega stevila za izracun (vrstic ${vrstice.length}, praznih celic ${praznih}, nerazumljenih ${nerazumljene.length}${primeri(nerazumljene)}). ${opombe.join(" ")}`.trim());

  const vseNerazumljene = [...izpusceneFiltra, ...nerazumljene];
  delno ||= vseNerazumljene.length > 0;
  const abs = (v: Stevilo): Stevilo => (v.n < 0n ? { n: -v.n, m: v.m } : v);
  const najvecje: typeof podatki = [];
  for (const p of podatki) if (najvecje.length < 3 || primerjaj(abs(p.v), abs(najvecje.at(-1)!.v)) > 0) najvecje.push(p), najvecje.sort((a, b) => primerjaj(abs(b.v), abs(a.v))), najvecje.splice(3);
  const valute = [...new Set(podatki.map((p) => p.valuta))].sort((a, b) => (a && b ? a.localeCompare(b) : a ? -1 : 1));
  const oznaka = (v: string) => (v ? ` ${v}` : valute.length > 1 ? ` brez oznake${valute.includes(URE) ? "" : " valute"}` : "");
  const pisi = (v: Stevilo, valuta: string, d = dec) => (valuta === URE ? izpisiUre(v.n) : izpisi(v, d));
  const dec = decimalke(podatki.map((p) => p.v));
  const izid = (x: typeof podatki): { v: Stevilo; besedilo: string } => {
    const enotaIzida = x[0]!.valuta;
    if (z.racun === "sestej") {
      const v = vsota(x.map((p) => p.v));
      return { v, besedilo: pisi(v, enotaIzida) };
    }
    if (z.racun === "povprecje") {
      const mest = enotaIzida === URE ? 0 : Math.max(2, dec);
      const { v, tocno } = deli(vsota(x.map((p) => p.v)), x.length, mest);
      return { v, besedilo: pisi(v, enotaIzida, mest) + (tocno ? "" : ` (zaokrozeno na ${mest ? `${mest} decimalk` : "sekundo"})`) };
    }
    const p = x.reduce((a, b) => (primerjaj(b.v, a.v) * (z.racun === "najvec" ? 1 : -1) > 0 ? b : a));
    return { v: p.v, besedilo: `${pisi(p.v, enotaIzida)} (vrstica: ${pokazi(p.vrstica.celice)})` };
  };
  const ime = naziv({ sestej: "Vsota", povprecje: "Povprecje", najmanj: "Najmanj", najvec: "Najvec" }[z.racun as "sestej"]);
  for (const v of valute) izpis.push(`${ime}${oznaka(v)}: ${izid(podatki.filter((p) => p.valuta === v)).besedilo}`);
  // vrstica sestevka pod vsemi podatki je preverba izida; neujemanje samo, kadar ni enaka ne celoti ne kateri koli delni vsoti in je ne
  // razlozijo izpuscene vrstice nad njo (300 + DDV 66 = 366)
  if (!filter.length && !z.skupina) {
    const dno = podatki.at(-1)!.vrstica.st;
    const pod = [...r.vsote, ...r.niso].filter((o) => o.v.st > dno && o.z[0]).sort((a, b) => a.v.st - b.v.st);
    for (const val of valute) {
      const moje = pod.filter((o) => o.z[0]!.valuta === val || (valute.length === 1 && !valute.includes(o.z[0]!.valuta)));
      const sestevki = moje.filter((o) => o.sestevek);
      const zadnja = sestevki.at(-1);
      if (!zadnja) continue;
      const v = vsota(podatki.filter((p) => p.valuta === val).map((p) => p.v));
      const x = (o: Opis): Stevilo => ({ n: o.z[0]!.x, m: r.merilo });
      const cela = sestevki.find((o) => blizu(v, x(o)));
      const razlozena = blizu(vsota([v, ...moje.filter((o) => !o.sestevek && o.v.st < zadnja.v.st).map(x)]), x(zadnja));
      const izracunana = `${z.racun === "sestej" ? "Izid" : "Vsota upostevanih vrstic"}${oznaka(val)}`;
      if (cela) opombe.push(`${izracunana} se ujema z vrstico vsote v tabeli (vrstica ${st(cela.v)}: ${pisi(x(cela), val)}).`);
      else if (razlozena) opombe.push(`${izracunana} in izpuscene vrstice pod podatki dajo vrstico ${st(zadnja.v)} (${pisi(x(zadnja), val)}).`);
      else if (!r.ujema.has(zadnja)) vrh.unshift(`NEUJEMANJE: vsota upostevanih vrstic ${pisi(v, val)}${oznaka(val)} ni enaka vrstici vsote v tabeli (vrstica ${st(zadnja.v)} »${pokazi(zadnja.v.celice, 100)}«). Preveri izpuscene in dvojno stete vrstice in povej lastniku.`);
      else opombe.push(`Vrstica ${st(zadnja.v)} »${pokazi(zadnja.v.celice, 100)}« ni enaka ${z.racun === "sestej" ? "izidu" : "vsoti upostevanih vrstic"} ${pisi(v, val)}${oznaka(val)}: je vsota samo dela vrstic.`);
    }
  }
  if (valute.length > 1) izpis.push(valute.includes("%") ? "Odstotki (%) in razlicne valute niso sesteti skupaj; vsota odstotkov ni delez celote." : valute.includes(URE) ? "Ure (h:mm) in stevila niso sesteta skupaj." : "Razlicne valute niso sestete skupaj.");
  izpis.push(
    `Upostevanih vrstic: ${podatki.length} od ${vrstice.length}${filter.length ? ` po filtru (vseh ${pred})` : ""}. Nerazumljenih celic: ${nerazumljene.length}${primeri(nerazumljene)}. Praznih celic: ${praznih}.`,
    ...povejStete(podatki.map((p) => p.vrstica), najvecje.map((p) => p.vrstica)),
    ...opombe,
    ...(t.besedilneStevilke && valute.includes("") ? ["Valute, ki je v Excelu nastavljena samo kot oblika celice, ne vidim."] : []),
    obseg(),
    "Zapis izida: pika loci tisocice, vejica decimalke.",
  );
  if (z.skupina) {
    const vrste = skupine(podatki, (p) => p.vrstica).flatMap((s) => valute.flatMap((v) => {
      const x = s.v.filter((p) => p.valuta === v);
      return x.length ? [{ v, x: izid(x), vrstica: "", n: x.length, ime: s.ime }] : [];
    }));
    vrste.sort((a, b) => valute.indexOf(a.v) - valute.indexOf(b.v) || primerjaj(b.x.v, a.x.v));
    izpis.push(`Po stolpcu »${kratko(z.skupina)}«:`);
    doMeje(vrste.map((s) => `- ${kratko(s.ime, 80)}${s.v || valute.length > 1 ? ` [${s.v || "brez oznake valute"}]` : ""}: ${s.x.besedilo} (${s.n} vrstic)`), "skupin");
  }
  return koncaj(vseNerazumljene);
}

/** 1 | 2 | 3: oznake stolpcev v drugi vrstici obrazca ali dnevi v mesecu. */
function zaporedna(celice: string[]): boolean {
  const c = celice.map((x) => x.trim()).filter(Boolean);
  return c.length > 1 && c.every((x, k) => /^\d{1,4}$/.test(x) && (!k || Number(x) === Number(c[k - 1]) + 1));
}

/** Eno vprasanje za vse nejasne vrstice; navodilo je na zacetku, ker se dolg izid orodja odreze na koncu. */
function vprasajVrstice(x: Array<{ celice: string[]; znak: Znak; st: number }>, i: number, dopolni: boolean, brezExcelovih: boolean): string {
  const strnjeno = x.length > NAJVEC_VPRASANIH;
  const n = strnjeno ? 60 : Math.min(100, Math.floor(5500 / x.length) - 10);
  /** Cela vrstica, ce gre; sicer oznaka in znesek, da je znesek vedno viden. */
  const opis = (celice: string[]) => {
    const cela = pokazi(celice, 1000);
    if (cela.length <= n) return cela;
    const znesek = kratko(uredi(celice[i] ?? ""), 20);
    const oznake = celice.filter((c, j) => j !== i && /\p{L}/u.test(c)).map(uredi);
    return [kratko(oznake.find((c) => BESEDA_VSOTE.test(c)) ?? oznake[0] ?? "", Math.max(8, n - znesek.length - 4)), znesek].filter(Boolean).join(" | ");
  };
  const vrste = (Object.keys(ZNAKI) as Znak[]).flatMap((k) => {
    const moje = x.filter((y) => y.znak === k);
    return moje.length ? [{ k, moje }] : [];
  });
  const zadnja = x.at(-1)!.st;
  return [
    `Nejasnih vrstic: ${x.length} - nic ni izracunano. Vprasaj lastnika, katere so podatki in katere ne (vsota, davek, glava, naslov), nato ponovi isti klic z odgovorom za vsako${dopolni ? " (prejsnji odgovor obdrzi in ga dopolni)" : ""}:`,
    "- niso podatki: vsoteVrstice: [stevilke]",
    "- so podatki: podatkiVrstice: [stevilke]",
    ...(x.length > 1 ? [`- primer, ce so podatki vse razen vrstice ${zadnja}: vsoteVrstice: [${zadnja}], podatkiVrstice: [${strnjeno ? "prva vrstica vsake vrste" : "vse druge stevilke"}]`] : []),
    ...(brezExcelovih ? ["Stevilke ne stejejo praznih vrstic Excela: lastniku povej vsebino vrstice."] : []),
    `Prazen seznam ni odgovor.${strnjeno ? ` Vrstic je prevec za nastevanje (najvec ${NAJVEC_VPRASANIH}): odgovor za prvo navedeno vrstico vrste velja za vse take vrstice, izjeme navedi posebej.` : ""}`,
    "Ask the owner which rows are data (podatkiVrstice) and which are not: total, tax, header, title (vsoteVrstice); repeat the same call with every row number. An empty list is not an answer.",
    ...(x.length > 10 ? [`Lastnika vprasaj po vrstah A-E z nekaj primeri in po izjemah (vprasanje najvec 500 znakov)${strnjeno ? "." : `; vse stevilke: ${vrste.map(({ k, moje }) => `${k} [${moje.map((y) => y.st).join(", ")}]`).join(", ")}.`}`] : []),
    ...vrste.map(({ k, moje }) => `${k} ${ZNAKI[k]}${strnjeno ? `, ${moje.length} vrstic, npr.` : ":"} vrstica ${(strnjeno ? moje.slice(0, 5) : moje).map((y) => `${y.st} »${opis(y.celice)}«`).join(", ")}`),
  ].join("\n");
}
