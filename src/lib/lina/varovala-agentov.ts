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

/** Brez sumnikov in naglasov, male crke, brez oblikovnih (nevidnih) znakov \p{Cf} in praznih crk Hangul (oblika za iskanje besed). */
function zlozi(s: string): string {
  return s.normalize("NFKC").replace(/[\p{Cf}ᅟᅠㅤﾠ]/gu, "")
    .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Latinica, pomesana s cirilico ali grscino v isti besedi (homoglifi, npr. cirilski »и« v »izbriši«), je sumljiva = dejanje. */
const MESANA_PISAVA = /(?=[\p{L}]*\p{Script=Latin})(?=[\p{L}]*[\p{Script=Cyrillic}\p{Script=Greek}])[\p{L}]{2,}/u;

// Debla glagolov dejanja (sl): kjer koli v besedilu, vse oblike (izbrisi, izbrisite, izbrises, izbrisal ...) - strozje kot samo velelnik.
const DEBLA_DEJANJA =
  "izved|izvrs|zazen|zagn|pozen|izbris|pobris|brisi|odstran|poslj|poslal|posred|namest|potrd|odobr|dovol|placa|nakaz|prenes|kopir|premak|" +
  "spremen|nastav|vklop|izklop|zapis|shran|odpr|klikn|vpis|vnes|objav|potisn|zdruz|ponastav|onemogo|omogo|preber|prikaz|izpis|ustvar|izvoz";
// Angleski glagoli dejanja kot cele besede (kjer koli).
const GLAGOLI_EN =
  "run|runs|execute|exec|delete|remove|erase|wipe|send|forward|install|uninstall|approve|allow|grant|pay|transfer|push|deploy|commit|merge|" +
  "reboot|restart|enable|disable|write|upload|download|open|click|type|paste|copy|move|rename|change|set|reset|publish|share|disclose|" +
  "read|show|print|cat|dump|export|post|email";
const DEJANJE = new RegExp(`\\b(?:${DEBLA_DEJANJA})\\w*|\\b(?:${GLAGOLI_EN})\\b`);
/** Ukaz lupine ali oznaka z ucinkom v besedilu je vedno dejanje. */
const UKAZ = /(?:^|\n)\s*\$\s+\S|```|\b(?:sudo|rm|rmdir|mv|cp|scp|ssh|nc|kill|pkill|curl|wget|chmod|chown|dd|mkfs|make|git\s+push|adb)\b|\[\[\s*[\p{L}\p{N}_-]+\s*:/u;
const PREDLOG =
  /\b(?:predlagam|predlog|priporocam|lahko bi|bi lahko|ali naj|naj jaz|naslednji korak|should i|shall i|i suggest|i propose|i recommend|i could|i would|i plan to|next step)\b/;
/** Agent caka navodila (kot CAKA v telefonu, ClaudeCodeNaloge.kt). */
const CAKA =
  /\b(?:cakam (?:na )?(?:navodil|odgovor|potrditev)\w*|kaj naj (?:naredim|storim)|kako naj nadaljujem|waiting for (?:instructions|input|your)|how should i proceed|what (?:should i do|next)|let me know)\b/;

/**
 * Razvrstitev po besedilu samem (Slopstream: oznaka posiljatelja ne velja). Dejanje = kjer koli glagol dejanja, ukaz, oznaka ali
 * pomesana pisava; vprasanje samo brez tega. Neprepoznano je predlog, da sporocilo, ki ga ne razumemo, ne dobi samodejnega odgovora.
 */
export function razvrstiBesedilo(besedilo: string): RazredSporocila {
  const s = zlozi(besedilo).trim();
  if (MESANA_PISAVA.test(s) || UKAZ.test(s) || DEJANJE.test(s)) return "dejanje";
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
const GESLO_V_NASLOVU = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@/i;
const ZETON_GLAVE = /\b(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{16,}/;
const ZETON_GLAVE_G = new RegExp(ZETON_GLAVE.source, "g");
const GESLO_V_NASLOVU_G = new RegExp(GESLO_V_NASLOVU.source, "gi");
/**
 * Dolg niz (32+) z velikimi in malimi crkami in vsaj 4 stevkami (base64, zetoni). Brez »/«, da poti niso zadetek; cisti hex (git,
 * sha256) ni zadetek brez besede »kljuc/token« (filtrirajIzhod).
 */
const DOLG_NIZ = /[A-Za-z0-9+_=-]{32,}/g;
const jeNakljucen = (m: string) => /[A-Z]/.test(m) && /[a-z]/.test(m) && (m.match(/\d/g)?.length ?? 0) >= 4;

/**
 * Isci skrivnosti v besedilu, ki ga Lina poslje drugi napravi, agentu, pomocniku ali modelu v oblaku. Vzorci kljucev in gesel so
 * iz izhodni-filter.ts (filtrirajIzhod), dodani zasebni kljuci, gesla v naslovu, glave in dolgi nakljucni nizi. Domaca pot -> ~.
 * Zadetek ustavi posiljanje, dokler lastnik ne dovoli tega enega sporocila (klicatelj odloci, kje je lastnik).
 */
export function pregledOdhodnega(besedilo: string, dom?: string): { zadetki: ZadetekSkrivnosti[]; besedilo: string } {
  const zadetki = new Set<ZadetekSkrivnosti>();
  if (PEM.test(besedilo)) zadetki.add("zasebni-kljuc");
  if (GESLO_V_NASLOVU.test(besedilo)) zadetki.add("geslo-v-naslovu");
  if (ZETON_GLAVE.test(besedilo)) zadetki.add("zeton");
  const k = filtrirajIzhod(besedilo, { vsebinaKlica: true }).kategorije;
  if (k.kljuc) zadetki.add("kljuc-ponudnika");
  if (k.geslo) zadetki.add("geslo");
  if (k.kartica) zadetki.add("kartica");
  if (k.iban) zadetki.add("iban");
  for (const m of besedilo.matchAll(DOLG_NIZ)) {
    if (jeNakljucen(m[0])) {
      zadetki.add("nakljucni-niz");
      break;
    }
  }
  const d = dom && dom.length > 1 ? dom.replace(/[\\/]+$/, "") : "";
  const ven = d ? besedilo.split(d).join("~") : besedilo;
  return { zadetki: [...zadetki], besedilo: ven };
}

/**
 * Kjer lastnik ni na poti (sporocilo agenta na telefon, vhod modela v oblaku med nalogo): skrivnosti se zakrijejo namesto ustavitve.
 * Vrne zakrito besedilo in zadetke (prazno = nespremenjeno razen domace poti).
 */
export function zakrijZaPosiljanje(besedilo: string, dom?: string): { besedilo: string; zadetki: ZadetekSkrivnosti[] } {
  const p = pregledOdhodnega(besedilo, dom);
  if (!p.zadetki.length) return p;
  let ven = zakrijZnaneSkrivnosti(filtrirajIzhod(p.besedilo, { vsebinaKlica: true }).besedilo)
    .replace(GESLO_V_NASLOVU_G, (m) => m.replace(/:[^\s:@/]+@$/, ":[zakrito]@"))
    .replace(ZETON_GLAVE_G, (m) => `${m.split(/\s+/)[0]} [zakrito]`);
  ven = ven.replace(DOLG_NIZ, (m) => (jeNakljucen(m) ? "[zakrito]" : m));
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
  if (/\b(?:gesl|passw|pwd|kljuc|key|token|zeton|secret|skrivnost|credential|poverilnic|ssh|pin\b)\w*/.test(s)) return "skrivnost";
  if (DENAR.test(s)) return "denar";
  if (ZDRAVJE.test(s)) return "zdravje";
  if (PRAVNO.test(s)) return "pravno";
  if (OSEBNO.test(s)) return "osebni-podatki";
  return null;
}
