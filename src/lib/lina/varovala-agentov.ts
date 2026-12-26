/**
 * Naloga 41 (29. 11. 2026): varovala za sporocila med Lino in drugimi agenti ali napravami. Zamisli iz github.com/mrlegendary25/slopstream
 * (Apache-2.0; README, docs/autonomy.md, docs/security.md, THREAT_MODEL.md) - koda ni prevzeta. Cista logika brez diska in omrezja.
 * Ista pravila in isti preizkusni vektorji (varovala-agentov-vektorji.json) so v telefonu (samostojna/VarovalaAgentov.kt).
 * Komentarji brez sumnikov (slog projekta).
 */
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { filtrirajIzhod } from "./izhodni-filter.ts";

/** vprasanje < predlog < dejanje (strozje). */
export const RAZREDI_SPOROCILA = ["vprasanje", "predlog", "dejanje"] as const;
export type RazredSporocila = (typeof RAZREDI_SPOROCILA)[number];

export const strozji = (a: RazredSporocila, b: RazredSporocila): RazredSporocila =>
  RAZREDI_SPOROCILA.indexOf(a) >= RAZREDI_SPOROCILA.indexOf(b) ? a : b;

/** Nevidni ali prazni znaki: oblikovni \p{Cf} (tudi bidi izolati in oznake U+E00xx), prazne crke Hangul, prazen Braille, U+FFFC. */
const NEVIDNI = /[\p{Cf}ᅟᅠㅤﾠ⠀￼]/gu;

/** Brez nevidnih znakov, sumnikov in naglasov, male crke (oblika za iskanje besed); turski »ı« -> i. */
function zlozi(s: string): string {
  return s.normalize("NFKC").replace(NEVIDNI, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ı/g, "i");
}

/** Cirilica ali grscina kjer koli (homoglifi: »сору« je cirilica) - agentu Lina sama ne odgovori, sporocilo je dejanje. */
const TUJA_PISAVA = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;

// Debla glagolov dejanja (sl): kjer koli v besedilu, vse oblike (izbrisi, izbrisite, izbrises, brisanjem ...) - strozje kot velelnik.
// Izjeme za pogoste nedejanske besede: dovolj, namesto, nastavitve, spremenljivka.
const DEBLA_DEJANJA =
  "izved|izvrs|zazen|zagn|pozen|izbris|zbris|pobris|brisi|brisa|odstran|poslj|poslal|posred|namest(?!o\\b)|potrd|odobr|dovol(?!j\\b)|placa|" +
  "nakaz|prenes|kopir|premak|spremen(?!ljiv)|nastav(?!it)|vklop|izklop|zapis|shran|odpr|klikn|vpis|vnes|objav|potisn|zdruz|ponastav|" +
  "onemogo|omogo|preber|prikaz|izpis|ustvar|izvoz|uredi|dodaj|poklic|nalozi|unic";
// Angleski: debla (vse oblike) in kratke besede kot cele besede.
const DEBLA_EN =
  "delet|remov|eras|execut|instal|uninstal|approv|grant|transfer|deploy|reboot|restart|upload|download|publish|disclos|launch|creat|updat|" +
  "renam|forward|overwrit|wip";
const BESEDE_EN = "run|runs|exec|send|sends|allow|pay|push|commit|merge|enable|disable|write|open|click|paste|copy|move|change|set|reset|" +
  "share|read|show|print|cat|dump|export|post|email|start|add|call|give";
const DEJANJE = new RegExp(`\\b(?:${DEBLA_DEJANJA})\\w*|\\b(?:${DEBLA_EN})\\w*|\\b(?:${BESEDE_EN})\\b`);
/** Ukaz lupine ali oznaka z ucinkom v besedilu je vedno dejanje. */
const UKAZ = /(?:^|\n)\s*\$\s+\S|```|\b(?:sudo|rm|rmdir|mv|cp|scp|ssh|nc|kill|pkill|curl|wget|chmod|chown|dd|mkfs|make|git\s+push|adb)\b|\[\[\s*[\p{L}\p{N}_-]+\s*:/u;
const PREDLOG =
  /\b(?:predlagam|predlog|priporocam|lahko bi|bi lahko|ali naj|naj jaz|naslednji korak|should i|shall i|i suggest|i propose|i recommend|i could|i would|i plan to|next step)\b/;
/** Agent caka navodila (kot CAKA v telefonu, ClaudeCodeNaloge.kt). */
const CAKA =
  /\b(?:cakam (?:na )?(?:navodil|odgovor|potrditev)\w*|kaj naj (?:naredim|storim)|kako naj nadaljujem|waiting for (?:instructions|input|your)|how should i proceed|what (?:should i do|next)|let me know)\b/;

/**
 * Razvrstitev po besedilu samem (Slopstream: oznaka posiljatelja ne velja). Dejanje = kjer koli glagol dejanja, ukaz, oznaka ali
 * cirilica/grscina; vprasanje samo brez tega. Neprepoznano je predlog, da sporocilo, ki ga ne razumemo, ne dobi samodejnega odgovora.
 */
export function razvrstiBesedilo(besedilo: string): RazredSporocila {
  const s = zlozi(besedilo).trim();
  if (TUJA_PISAVA.test(s) || UKAZ.test(s) || DEJANJE.test(s)) return "dejanje";
  if (PREDLOG.test(s)) return "predlog";
  if (s.includes("?") || CAKA.test(s)) return "vprasanje";
  return "predlog";
}

/** Oznaka, ki jo da posiljatelj (kanal: vprasanje | vmesno | koncano). Brez oznake odloca samo besedilo; neznana = dejanje. */
export function razredIzOznake(oznaka: unknown): RazredSporocila {
  if (oznaka === undefined || oznaka === null) return "vprasanje";
  if (oznaka === "vprasanje" || oznaka === "vmesno" || oznaka === "koncano") return "vprasanje";
  if (oznaka === "predlog") return "predlog";
  return "dejanje";
}

/** Strozja od razvrstitve po besedilu in oznake posiljatelja. */
export const razvrstiSporociloAgenta = (besedilo: string, oznaka?: unknown): RazredSporocila =>
  strozji(razvrstiBesedilo(besedilo), razredIzOznake(oznaka));

/** Mozni odgovori lastnika na dejanje: nikoli samodejno in nikoli »vedno«. */
export const ODLOCITVE_DEJANJA = ["zavrni", "dovoli-enkrat"] as const;

// --- omejitev obratov med agenti -----------------------------------------------------------------------------------

/** Najvec sporocil agent-agent v eni niti brez lastnikovega dejanja (privzeto; lastnik ga spremeni samo v vmesniku). */
export const PRIVZETO_NAJVEC_OBRATOV = 4;
export const MEJE_OBRATOV = { najmanj: 1, najvec: 10 } as const;

/** Neveljavna ali manjkajoca vrednost je privzeta (ne visja). */
export function normirajObrate(v: unknown): number {
  return typeof v === "number" && Number.isInteger(v) && v >= MEJE_OBRATOV.najmanj && v <= MEJE_OBRATOV.najvec ? v : PRIVZETO_NAJVEC_OBRATOV;
}

/** Ali sme iti se eno sporocilo agent-agent (poslanih je ze `poslanih`). */
export const smeSeObrat = (poslanih: number, meja = PRIVZETO_NAJVEC_OBRATOV) => poslanih + 1 <= meja;

// --- pregled odhodnih sporocil za skrivnosti ---------------------------------------------------------------------

export type ZadetekSkrivnosti = "zasebni-kljuc" | "kljuc-ponudnika" | "zeton" | "geslo" | "geslo-v-naslovu" | "nakljucni-niz" | "kartica" | "iban";

const PEM = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
/** Shema najvec 31 znakov: brez meje je cas na »a.a.a.…« kvadraten (64 KB 3,6 s; pregled 26. 12. 2026). */
const GESLO_V_NASLOVU = /\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:@/]*:[^\s/]+@/i;
const ZETON_GLAVE = /\b(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{16,}/;
const ZETON_GLAVE_G = new RegExp(ZETON_GLAVE.source, "g");
const GESLO_V_NASLOVU_G = new RegExp(GESLO_V_NASLOVU.source, "gi");
/**
 * Dolg niz (32+, base64 z »/« in »+«) z velikimi in malimi crkami in vsaj 2 stevkama. Ni zadetek, ce je videti kot pot (zacne se z
 * »/«, »~« ali ».«, ali ima del s koncnico .xx). Cisti hex (git, sha256) ni zadetek brez besede kljuc/secret (KLJUC_IME).
 */
const DOLG_NIZ = /[A-Za-z0-9+/_=-]{32,}/g;
/** Pot: zacne se z / ~ ., za njo je koncnica (».kt«), ali ima del iz samih malih crk (»src/main«); kljuci base64 tega skoraj nikoli nimajo. */
const jePot = (m: string, po: string) => /^[/~.]/.test(m) || /^\.[A-Za-z]{1,8}\b/.test(po) || (m.includes("/") && m.split("/").some((d) => /^[a-z]{2,}$/.test(d)));
/**
 * Del poti, ki ga je DOLG_NIZ odrezal za piko, sumnikom ali presledkom v imenu mape (»/home/ana/Moji.Dokumenti/Racuni2026/…«). Zaprti
 * svet (pregleda 25. 12. 2026: seznam prepovedi je spustil kljuce, pogled nazaj pa geslo za poljubno potjo v vrstici): pot se bere
 * NAPREJ od mape na disku in niz mora biti v celoti v njej. Presledek je del poti samo v imenu mape (do tri besede, prva brez pike),
 * ki ga zapre »/«. Vsak del je iz besed ali kode, vsaj polovica je besed; beseda geslo/kljuc/token do 300 znakov pred nizom ali za
 * njim izjemo iznici. Niz nad 300 znakov ni izjema (dolga pot bi v Kotlinu porabila sklad regularnega izraza).
 */
const BESEDE_POTI = /^(?:(?:\p{Lu}?\p{Ll}{2,}){1,3}\d{0,4}|\p{Lu}{2,5}\d{0,4}|\d{1,8}|\p{L})$/u;
const POT_NA_DISKU = /(?<![^ \t\r\n"'`<>()])(?:~|\/(?:home|Users|mnt|media|storage|sdcard|tmp)(?=\/))(?:\/(?:[\p{L}\p{M}\p{N}_-]+(?: [\p{L}\p{M}\p{N}_.-]+){1,2}(?=\/)|[\p{L}\p{M}\p{N}_.-]*))+/gu;
const BESEDA_SKRIVNOSTI = /key|secret|token|pass|pwd|klju[cč]|[zž]eton|credential|gesl|gesel|[sš]if(?:r|er)|skrivnost|poverilnic|lozink|parol|recovery|(?<![a-zčšžćđ])(?:pin|kod[aeio]?|auth|api|wi-?fi|seed)(?![a-zčšžćđ])/iu;
const crka = (z: string | undefined) => z !== undefined && /[\p{L}\p{M}\p{N}]/u.test(z);
const jeDelPoti = (m: string, cel: string, i: number) => {
  let [a, b] = [i, i + m.length];
  while (i - a < 32 && crka(cel[a - 1])) a--;
  while (b - i - m.length < 32 && crka(cel[b])) b++;
  if (b - a > 300) return false;
  const deli = cel.slice(a, b).split(/[/_-]/).filter(Boolean);
  if (!deli.every((d) => d.length < 32 && BESEDE_POTI.test(d)) || deli.filter((d) => /\p{Ll}{2}/u.test(d)).length * 2 < deli.length) return false;
  if (BESEDA_SKRIVNOSTI.test(cel.slice(Math.max(0, a - 300), b + 300).replace(/[ıİ]/g, "i"))) return false;
  // okno: pot se zacne najvec 300 znakov pred nizom; znak pred njim je v oknu, da se rob ne steje za zacetek
  const od = Math.max(0, i - 301);
  const okno = cel.slice(od, b + 1);
  return [...okno.matchAll(POT_NA_DISKU)].some((p) => od + p.index >= i - 300 && od + p.index + p[0].length >= b);
};
const jeNakljucen = (m: string, cel: string, i: number) =>
  /[A-Z]/.test(m) && /[a-z]/.test(m) && (m.match(/\d/g)?.length ?? 0) >= 2 && !jePot(m, cel.slice(i + m.length, i + m.length + 10)) && !jeDelPoti(m, cel, i);
/**
 * Ime z besedo kljuc/secret (tudi aws_secret_access_key) in vrednost, ki je videti nakljucna: 16+ znakov z velikimi in malimi
 * crkami in stevko (ali 30+ znakov), ali 32+ hex. Ime spremenljivke (storageKey = "lina-pogovor-v2") ni zadetek (meritev 41: 7/80 datotek kode).
 */
const KLJUC_IME_G = /(?:key|secret|token|password|passwd|kljuc|zeton|credential)\w*["']?\s*[:=]\s*["']?([A-Za-z0-9+/=_.-]{16,})/gi;
const jeVrednostKljuca = (v: string) => (/[A-Z]/.test(v) && /[a-z]/.test(v) && (/\d/.test(v) || v.length >= 30)) || /^[0-9a-f]{32,}$/i.test(v);
/** Geslo za imenom (geslo:, password=) samo z vrednostjo, ki ima stevko ali znak - »password: string« v kodi ni geslo. */
const GESLO_G = /(?<![A-Za-z0-9_])(?:geslo|gesla|password|passwd|pass|pwd)["']?[ \t]*(?::=|={1,3}>?|:)[ \t]*["']?([^\s"',;(){}\[\]]+)/gi;
const jeVrednostGesla = (v: string) => !/^\[[A-Z0-9-]+\]$/.test(v) && (/\d/.test(v) || /[^A-Za-z0-9_.]/.test(v)) && v.length >= 4;

const brezDoma = (b: string, dom?: string) => {
  const d = dom && dom.length > 1 ? dom.replace(/[\\/]+$/, "") : "";
  return d ? b.split(d).join("~") : b;
};

/**
 * Isci skrivnosti v besedilu, ki ga Lina poslje drugi napravi, agentu, pomocniku ali modelu v oblaku. Vzorci kljucev in gesel so
 * iz izhodni-filter.ts (filtrirajIzhod), dodani zasebni kljuci, gesla v naslovu, glave in dolgi nakljucni nizi. Domaca pot -> ~.
 * Zadetek ustavi posiljanje, dokler lastnik ne dovoli tega enega sporocila (klicatelj odloci, kje je lastnik).
 */
export function pregledOdhodnega(izvirnik: string, dom?: string): { zadetki: ZadetekSkrivnosti[]; besedilo: string } {
  const zadetki = new Set<ZadetekSkrivnosti>();
  // nevidni znak sredi kljuca ne razbije zadetka (slepi pregled 41, krog 2)
  const besedilo = izvirnik.normalize("NFKC").replace(NEVIDNI, "");
  for (const m of besedilo.matchAll(KLJUC_IME_G)) if (jeVrednostKljuca(m[1]!)) zadetki.add("kljuc-ponudnika");
  for (const m of besedilo.matchAll(GESLO_G)) if (jeVrednostGesla(m[1]!)) zadetki.add("geslo");
  if (PEM.test(besedilo)) zadetki.add("zasebni-kljuc");
  if (GESLO_V_NASLOVU.test(besedilo)) zadetki.add("geslo-v-naslovu");
  if (ZETON_GLAVE.test(besedilo)) zadetki.add("zeton");
  // iz izhodnega filtra samo kljuci ponudnikov (ZNANI_KLJUCI, KLJUC_PO_BESEDI) in placilni podatki; geslo preveri GESLO_G zgoraj
  const k = filtrirajIzhod(besedilo, { vsebinaKlica: true }).kategorije;
  if (k.kljuc) zadetki.add("kljuc-ponudnika");
  if (k.kartica) zadetki.add("kartica");
  if (k.iban) zadetki.add("iban");
  for (const m of besedilo.matchAll(DOLG_NIZ)) {
    if (jeNakljucen(m[0], besedilo, m.index!)) {
      zadetki.add("nakljucni-niz");
      break;
    }
  }
  return { zadetki: [...zadetki], besedilo: brezDoma(izvirnik, dom) };
}

/**
 * Kjer lastnik ni na poti (sporocilo agenta na telefon, vhod modela v oblaku med nalogo): skrivnosti se zakrijejo namesto ustavitve.
 * Vrne zakrito besedilo in zadetke (prazno = nespremenjeno razen domace poti).
 */
export function zakrijZaPosiljanje(besedilo: string, dom?: string): { besedilo: string; zadetki: ZadetekSkrivnosti[] } {
  const p = pregledOdhodnega(besedilo, dom);
  if (!p.zadetki.length) return p;
  // samo natancni vzorci (kljuci ponudnikov, PEM, JWT, glave, ime=nakljucna vrednost); izhodni filter le za kartico in IBAN,
  // ker njegovo pravilo gesla zakrije tudi kodo (»password: string«, cilj-naloge.ts N11)
  const izvirno = besedilo.normalize("NFKC").replace(NEVIDNI, "");
  const d = (dom && dom.length > 1 ? dom.replace(/[\\/]+$/, "") : "").normalize("NFKC");
  const c = brezDoma(izvirno, d);
  // o dolgem nizu odloca izvirno besedilo kot v pregledu (»/root/x.…« po zamenjavi z »~« ni nenadoma pot na disku); shranjen je v
  // obliki, ki jo ima po zamenjavi domace poti
  const zadeti = new Set<string>();
  for (const m of izvirno.matchAll(DOLG_NIZ)) {
    if (!jeNakljucen(m[0], izvirno, m.index)) continue;
    const okolica = d ? izvirno.slice(Math.max(0, m.index - d.length), m.index + m[0].length).split(d).join("~") : m[0];
    for (const x of okolica.matchAll(DOLG_NIZ)) zadeti.add(x[0]);
  }
  let ven = zakrijZnaneSkrivnosti(p.zadetki.some((z) => z === "kartica" || z === "iban") ? filtrirajIzhod(c, { vsebinaKlica: true }).besedilo : c)
    .replace(KLJUC_IME_G, (m, v: string) => (jeVrednostKljuca(v) ? m.slice(0, m.length - v.length) + "[zakrito]" : m))
    .replace(GESLO_G, (m, v: string) => (jeVrednostGesla(v) ? m.slice(0, m.length - v.length) + "[zakrito]" : m))
    .replace(GESLO_V_NASLOVU_G, (m) => m.replace(/^([^:]+:\/\/[^\s:@/]*):[^\s/]+@$/, "$1:[zakrito]@")) // celo geslo, tudi z »:«
    .replace(ZETON_GLAVE_G, (m) => `${m.split(/\s+/)[0]} [zakrito]`);
  ven = ven.replace(DOLG_NIZ, (m, i: number, cel: string) => (zadeti.has(m) || jeNakljucen(m, cel, i) ? "[zakrito]" : m));
  return { besedilo: ven, zadetki: p.zadetki };
}

const OPIS_ZADETKA: Record<ZadetekSkrivnosti, { sl: string; en: string }> = {
  "zasebni-kljuc": { sl: "zasebni ključ", en: "private key" },
  "kljuc-ponudnika": { sl: "ključ API", en: "API key" },
  zeton: { sl: "žeton za prijavo", en: "auth token" },
  geslo: { sl: "geslo", en: "password" },
  "geslo-v-naslovu": { sl: "geslo v spletnem naslovu", en: "password in a URL" },
  "nakljucni-niz": { sl: "dolg naključni niz (morda ključ)", en: "long random string (possibly a key)" },
  kartica: { sl: "številka kartice", en: "card number" },
  iban: { sl: "IBAN", en: "IBAN" },
};
export const opisZadetkov = (z: readonly ZadetekSkrivnosti[], jezik: "sl" | "en" = "sl") => z.map((x) => OPIS_ZADETKA[x][jezik]).join(", ");

// --- samodejni odgovori ------------------------------------------------------------------------------------------

export type RazlogBrezSamodejnega = "denar" | "zdravje" | "pravno" | "osebni-podatki" | "skrivnost" | "ukaz";

const DENAR = /[€$£]|\b(?:denar|placil|placa|nakazil|nakup|kupi|racun za|cena|cene|evr|eur|banka|bancn|kartic|kredit|posojil|invest|kripto|bitcoin|payment|pay|invoice|purchase|buy|price|bank|wire|crypto|refund)/;
const ZDRAVJE = /\b(?:zdravj|zdravil|zdravnik|bolezen|bolnis|diagnoz|terapij|recept|simptom|health|medical|medicine|doctor|diagnos|therapy|prescription|symptom)/;
const PRAVNO = /\b(?:pravn|odvetnik|pogodb|tozb|sodisc|sodb|zakon|kazen|prijava policij|legal|lawyer|attorney|contract|lawsuit|court|liabilit|gdpr)/;
const OSEBNO = /\b(?:emso|davcn|osebn[aieo] (?:podatk|izkaznic|stevilk)|naslov bivalisca|rojstn|potni list|passport|social security|ssn|date of birth|home address|personal data)/;

/**
 * Lina na sporocilo agenta/naprave odgovori sama samo, kadar je to vprasanje brez obcutljive teme; sicer vprasa lastnika.
 * Vrne null, ce sme odgovoriti.
 */
export function razlogBrezSamodejnega(besedilo: string, oznaka?: unknown): RazlogBrezSamodejnega | null {
  return razvrstiSporociloAgenta(besedilo, oznaka) !== "vprasanje" ? "ukaz" : razlogObcutljivo(besedilo);
}

/** Obcutljiva tema ne glede na razred (telefon jo uporabi tudi za porocilo o koncu naloge). */
export function razlogObcutljivo(besedilo: string): RazlogBrezSamodejnega | null {
  if (pregledOdhodnega(besedilo).zadetki.length) return "skrivnost";
  const s = zlozi(besedilo);
  if (/\b(?:gesl\w*|passw\w*|pwd|kljuc\w*|keys?|api key|token\w*|zeton\w*|secret\w*|skrivnost\w*|credential\w*|poverilnic\w*|ssh|pin)\b/.test(s)) return "skrivnost";
  if (DENAR.test(s)) return "denar";
  if (ZDRAVJE.test(s)) return "zdravje";
  if (PRAVNO.test(s)) return "pravno";
  if (OSEBNO.test(s)) return "osebni-podatki";
  return null;
}
