/**
 * T2/T3 (0.2.64): crna lista in »zavrni klice iz tujine«. Cista pravila brez diska: klic se zavrne PRED sprejemom (brez modela in stroska).
 * Polja so v pravila.json (blokirane, zavrniTujino, tujinaIzjeme), da jih lahko prebere tudi telefon. Stevilke v sili niso nikoli zavrnjene;
 * skrita ali nejasna stevilka ni tujina (locena zadeva). Klicatelj lahko stevilko ponaredi: to ni dokaz, kdo klice.
 */
import { enakaStevilka, vE164 } from "./plast.ts";
import type { Pravila } from "./types.ts";

export type RazlogZavrnitve = "blokirana" | "tujina";
export const NAJVEC_BLOKIRANIH = 500;

/** Isti nabor kot EMERGENCY v TakeoverPolicy.kt (telefon). */
const V_SILI = new Set(["112", "911", "999", "000", "110", "113", "114", "118", "119", "100", "101", "102", "103", "108", "122", "133", "144", "155"]);

/** Skrita stevilka pri Twiliu: beseda na tipkovnici (ANONYMOUS, RESTRICTED, BLOCKED, UNKNOWN, UNAVAILABLE). Ni tujina in ni ena oseba. */
const SKRITE_TWILIO = new Set(["+266696687", "+7378742833", "+2562533", "+8566696", "+86282452253"]);

/** Cela, vidna stevilka, ki ni v sili. */
export function jeBlokirljiva(stevilka: string): boolean {
  const cela = vE164(stevilka);
  return cela !== null && !jeKlicVSili(stevilka) && !SKRITE_TWILIO.has(cela);
}

export function jeKlicVSili(stevilka: string): boolean {
  const s = stevilka.replace(/\D/g, "");
  const brez = s.replace(/^0+/, "");
  return V_SILI.has(s) || V_SILI.has(brez) || (brez.startsWith("386") && V_SILI.has(brez.slice(3)));
}

/** Seznam iz datoteke (nezaupan): samo cele stevilke E.164, brez podvojenih in brez stevilk v sili. */
export function ocistiBlokirane(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const vse = v.flatMap((x) => (typeof x === "string" && jeBlokirljiva(x) ? (vE164(x) ?? []) : []));
  return [...new Set(vse)].slice(-NAJVEC_BLOKIRANIH);
}

/** Klicna koda -> drzave (ISO 3166) za izbiro po imenu; drugo kodo uporabnik se vedno vpise. +1 in +7 si deli vec drzav (+1 tudi Karibi), zato napis konca »…«. */
export const KLICNE_KODE: Readonly<Record<string, readonly string[]>> = {
  "+1": ["US", "CA"], "+7": ["RU", "KZ"], "+20": ["EG"], "+27": ["ZA"], "+30": ["GR"], "+31": ["NL"], "+32": ["BE"], "+33": ["FR"], "+34": ["ES"],
  "+36": ["HU"], "+39": ["IT"], "+40": ["RO"], "+41": ["CH"], "+43": ["AT"], "+44": ["GB"], "+45": ["DK"], "+46": ["SE"], "+47": ["NO"], "+48": ["PL"],
  "+49": ["DE"], "+52": ["MX"], "+54": ["AR"], "+55": ["BR"], "+61": ["AU"], "+64": ["NZ"], "+81": ["JP"], "+82": ["KR"], "+86": ["CN"], "+90": ["TR"],
  "+91": ["IN"], "+351": ["PT"], "+352": ["LU"], "+353": ["IE"], "+354": ["IS"], "+355": ["AL"], "+356": ["MT"], "+357": ["CY"], "+358": ["FI"],
  "+359": ["BG"], "+370": ["LT"], "+371": ["LV"], "+372": ["EE"], "+373": ["MD"], "+376": ["AD"], "+377": ["MC"], "+378": ["SM"], "+380": ["UA"],
  "+381": ["RS"], "+382": ["ME"], "+383": ["XK"], "+385": ["HR"], "+387": ["BA"], "+389": ["MK"], "+420": ["CZ"], "+421": ["SK"], "+423": ["LI"],
  "+971": ["AE"], "+972": ["IL"],
};

/** Izbira drzave: »Avstrija (+43)«, urejeno po imenu v jeziku vmesnika. */
export function drzaveZaIzbiro(jezik: string): Array<{ koda: string; ime: string }> {
  const imena = new Intl.DisplayNames([jezik], { type: "region" });
  return Object.entries(KLICNE_KODE).map(([koda, d]) => ({ koda, ime: `${d.map((x) => imena.of(x) ?? x).join(", ")}${d.length > 1 ? ", …" : ""} (${koda})` })).sort((a, b) => a.ime.localeCompare(b.ime, jezik));
}

/** Doda drzavo med izjeme; vpisano besedilo ostane, ze dodana se ne podvoji. */
export function dodajIzjemo(izjeme: string, koda: string): string {
  const s = izjeme.trim().replace(/[,;]\s*$/, "");
  return razberiIzjemeTujine(s).izjeme.includes(koda) ? s : s ? `${s}, ${koda}` : koda;
}

/** »+385, +43, +39 ...«: klicne kode drzav ali posamezne stevilke; ujemanje po zacetku stevilke. */
export function razberiIzjemeTujine(v: unknown): { izjeme: string[]; napacne: string[] } {
  const izjeme: string[] = [];
  const napacne: string[] = [];
  for (const del of typeof v === "string" ? v.split(/[,;\n]/) : []) {
    const s = del.trim();
    if (!s) continue;
    const n = s.replace(/[\s()./-]/g, "").replace(/^00/, "+");
    if (/^\+[1-9]\d{0,14}$/.test(n)) izjeme.push(n);
    else napacne.push(s);
  }
  return { izjeme: [...new Set(izjeme)], napacne };
}

/** znane: stevilke iz imenika in seznama VIP (iz tujine smejo klicati). Rocna blokada velja tudi zanje. */
export function odlocitevFiltra(od: string, p: Pick<Pravila, "blokirane" | "zavrniTujino" | "tujinaIzjeme">, znane: readonly string[]): RazlogZavrnitve | null {
  if (!od || jeKlicVSili(od)) return null;
  if (p.blokirane?.some((b) => enakaStevilka(b, od))) return "blokirana";
  // brez + ali 00 drzava ni znana (SIP poslje tudi »41...«): ne ugibamo
  if (p.zavrniTujino !== true || !/^\s*(\+|00)/.test(od)) return null;
  const cela = vE164(od);
  if (!cela || cela.startsWith("+386") || SKRITE_TWILIO.has(cela)) return null;
  if (razberiIzjemeTujine(p.tujinaIzjeme).izjeme.some((i) => cela.startsWith(i))) return null;
  return znane.some((z) => enakaStevilka(z, cela)) ? null : "tujina";
}
