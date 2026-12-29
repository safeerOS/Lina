/**
 * Cilj naloge agenta (23. 11. 2026; zamisel iz DeerFlow »Session Goals«, MIT - koda ni prevzeta). Po vsakem obratu agenta model
 * oceni izid proti cilju in vrne tipizirano oviro z dokazom; to pravilo odloci, ali Lina nadaljuje sama ali se ustavi in pove zakaj.
 * Samo cisto pravilo: vezave na izvajalca ni (caka odlocitev lastnika o vodenju agentov, nacrt_nadgradnje_lina.md tocka 1).
 * Nadaljevanje nikoli ne razsiri obsega: velja ista podpisana naloga, potrditve na telefonu ostanejo.
 */
import { DODATNI_KLJUCI, JWT, repZa } from "./izhodni-filter.ts";

export const OVIRE = ["dosezeno", "cilj-se-ni-dosezen", "manjka-dokaz", "potrebuje-lastnika", "zunanje-cakanje", "napaka-izvedbe"] as const;
export type Ovira = (typeof OVIRE)[number];
export type Ocena = { ovira: Ovira; dokaz: string };

/** Strop samodejnih nadaljevanj na nalogo in zaporednih enakih izidov (DeerFlow privzeto 8 in 2). */
export const NAJVEC_NADALJEVANJ = 8;
export const NAJVEC_BREZ_NAPREDKA = 2;

export type StanjeCilja = { nadaljevanj: number; brezNapredka: number; zadnjiIzid: string };
export type Odlocitev =
  | { vrsta: "nadaljuj" }
  | { vrsta: "koncano" }
  | { vrsta: "ustavi"; razlog: Exclude<Ovira, "dosezeno" | "cilj-se-ni-dosezen"> | "strop" | "brez-napredka" };

export const zacetnoStanje = (): StanjeCilja => ({ nadaljevanj: 0, brezNapredka: 0, zadnjiIzid: "" });

/** Ocena modela je nezaupan JSON: brez znane ovire ali brez dokaza je neveljavna (null), kar nikoli ne pomeni nadaljevanja. */
export function razberiOceno(besedilo: string): Ocena | null {
  try {
    const o = JSON.parse(besedilo) as { ovira?: unknown; dokaz?: unknown };
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    if (!(OVIRE as readonly unknown[]).includes(o.ovira)) return null;
    if (typeof o.dokaz !== "string" || !o.dokaz.trim()) return null;
    return { ovira: o.ovira as Ovira, dokaz: o.dokaz.trim().slice(0, 500) };
  } catch {
    return null;
  }
}

/** Koliko izida vidi model ocene; daljsi izid ni v celoti ocenjen, zato najvec »manjka-dokaz« (A8). */
export const NAJVEC_ZNAKOV_IZIDA = 3000;

/** Izid v pozivu ocene je med <<< in >>>: izid sam teh oznak ne sme vsebovati (sicer bi ponaredil konec podatka, A8). */
export function ubeziIzid(izid: string): string {
  return izid.replace(/<<</g, "‹‹‹").replace(/>>>/g, "›››");
}

/**
 * »dosezeno« velja samo, ce je dokaz dobesedno v izidu (surovem ali v obliki, ki jo je videl model: zakrite poti, ubezne oznake) in je bil
 * izid ocenjen v celoti; sicer »manjka-dokaz« (A8: model ocene lahko dokaz izmisli ali ga izid podtakne).
 */
function dokazVIzidu(dokaz: string, izid: string): boolean {
  // trivialen dokaz (en znak, kratka beseda) je v skoraj vsakem izidu, zato ni dokaz
  if (dokaz.trim().length < 8 || izid.length > NAJVEC_ZNAKOV_IZIDA) return false;
  return izid.includes(dokaz) || ubeziIzid(zakrijSkrivnosti(izid)).includes(dokaz);
}

export function odlociNadaljevanje(stanje: StanjeCilja, ocena: Ocena, izid: string): { stanje: StanjeCilja; odlocitev: Odlocitev } {
  if (ocena.ovira === "dosezeno") {
    return { stanje, odlocitev: dokazVIzidu(ocena.dokaz, izid) ? { vrsta: "koncano" } : { vrsta: "ustavi", razlog: "manjka-dokaz" } };
  }
  if (ocena.ovira !== "cilj-se-ni-dosezen") return { stanje, odlocitev: { vrsta: "ustavi", razlog: ocena.ovira } };
  const istiIzid = izid.trim() === stanje.zadnjiIzid;
  const novo: StanjeCilja = { nadaljevanj: stanje.nadaljevanj, brezNapredka: istiIzid ? stanje.brezNapredka + 1 : 0, zadnjiIzid: izid.trim() };
  if (novo.brezNapredka >= NAJVEC_BREZ_NAPREDKA) return { stanje: novo, odlocitev: { vrsta: "ustavi", razlog: "brez-napredka" } };
  if (stanje.nadaljevanj >= NAJVEC_NADALJEVANJ) return { stanje: novo, odlocitev: { vrsta: "ustavi", razlog: "strop" } };
  return { stanje: { ...novo, nadaljevanj: stanje.nadaljevanj + 1 }, odlocitev: { vrsta: "nadaljuj" } };
}

/**
 * N4 (0.2.64): »dosezeno« pri nalogi, ki je nekaj IZVEDLA, potrebuje opazovanje iz tega teka, ne le modelove trditve: dokaz ocene je v
 * uspesnem izidu orodja ali pa porocilo dobesedno navaja del takega izida (vrstica ali pot, stevilka, oznaka z vsaj 8 znaki).
 */
export function dokazIzOrodij(dokaz: string, porocilo: string, izidi: readonly string[]): boolean {
  return izidi.some((i) => {
    if (dokaz.trim().length >= 8 && (i.includes(dokaz) || zakrijSkrivnosti(i).includes(dokaz))) return true;
    const deli = i.split("\n").map((v) => v.trim()).concat(i.match(/[^\s"'»«,;()]{8,}/g)?.map((x) => x.replace(/[.:]+$/, "")).filter((x) => x.length >= 8 && /[\d/]/.test(x)) ?? []);
    return deli.some((v) => v.length >= 8 && porocilo.includes(v));
  });
}

const REP = repZa("\\[zakrito\\]");
/** Novo pravilo tece za vsemi starimi, da jim ne vzame besede (prim. DODATNI_KLJUCI). */
const zakrijDodatne = (besedilo: string): string => besedilo.replace(DODATNI_KLJUCI, "[zakrito]").replace(REP, "$1");

/**
 * Zakrije skrivnosti in domaco pot v besedilu, preden gre k ponudniku modela (drugi pregled 0.2.10, S1). Splosni vzorci: zasebni kljuci PEM,
 * zetoni znanih ponudnikov (sk-, ghp_/github_pat_, AKIA, xox?-, JWT), poverilnice za shemo Bearer/Basic/Token, vrednosti za imeni kot
 * password/token/secret/api_key (tudi v JSON z narekovaji in ubeznimi narekovaji); pri vsaki ABSOLUTNI poti (/..., file://..., ~/...,
 * C:\..., C:\\... v JSON) se mape zakrijejo, ime datoteke ostane kot dokaz (»…/a.ts«). Spletni naslovi niso poti in ostanejo.
 * shortcut: seznam vzorcev ni popoln (lasten format zetona ostane viden); ce lastnik zeli vec, naj izklopi oceno izida.
 */
export function zakrijSkrivnosti(besedilo: string): string {
  return zakrijDodatne(zakrijStare(besedilo)
    // 0.2.64: podpis v povezavi (Azure sig, S3, Google Cloud) da dostop vsakomur, ki ima povezavo; gostitelj in pot ostaneta kot dokaz
    .replace(/((?:[?&;]|\\u0026)(?:sig|signature|x-(?:amz|goog)-(?:signature|credential))=)[^&\s"'<>#;]{16,}/gi, "$1[zakrito]")
    .replace(/\b((?:Account|SharedAccess)Key\s*=\s*)[A-Za-z0-9+/=]{16,}/gi, "$1[zakrito]")
    // shema://uporabnik:geslo@gostitelj (geslo sme vsebovati @); meja dolzine sheme drzi cas linearen
    .replace(/(\b[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/?#"'<>]*:)[^\s/"'<>]+(?=@)/gi, "$1[zakrito]")
    // Pred pravilom ime=vrednost: sicer bi se pri »Authorization: Bearer x« zakrila samo beseda sheme (B2).
    .replace(/\b(Bearer|Basic|Token)(\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1$2[zakrito]")
    .replace(/\b([A-Za-z0-9_]*(?:pass(?:word)?|passwd|geslo|token|zeton|secret|skrivnost|api[_-]?key|kljuc|auth)[A-Za-z0-9_]*)(\\?["']?\s*[:=]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi, "$1$2[zakrito]")
    // »geslo je X« / »password is X«: samo vrednost, ki je videti kot geslo (stevka ali znak, ki ni crka), sicer bi se zakrilo »geslo je napacno«
    .replace(/\b(geslo|password|passwd)(\s+(?:je|is)\s+)([^\s,;]+?)([.)}\]"']*)(?=[\s,;]|$)/gi, (m, ime: string, vmes: string, v: string, konec: string) =>
      ((j) => j.length >= 4 && (/\d/.test(j) || /[^\p{L}\p{N}_.-]/u.test(j)))(v.replace(/[!?:]+$/, "")) ? `${ime}${vmes}[zakrito]${konec}` : m)
    .replace(/(^|[\s(\[{=:,;"'`<])(?:file:\/\/)?(?:[A-Za-z]:[\\/]+|\/|~[\\/])(?:[^\s\\/"'`<>|]+[\\/]+)+/g, "$1…/"));
}

/**
 * Naloga 19b N11 (slepi pregled #3): samo vzorci, ki so skoraj gotovo skrivnost (PEM, zetoni ponudnikov, JWT, glava Authorization z
 * vrednostjo) - za izid orodij orkestratorja (datoteke, strani), kjer pravilo ime=vrednost kvari kodo (const passed = true) in poti
 * model potrebuje za naslednji klic.
 */
export function zakrijZnaneSkrivnosti(besedilo: string): string {
  return zakrijDodatne(zakrijStare(besedilo));
}

function zakrijStare(besedilo: string): string {
  return besedilo
    // naloga 45: tudi OpenPGP (»PRIVATE KEY BLOCK«), sicer bi zasebni kljuc gpg sel v izid nezakrit
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, "[zakrit zasebni kljuc]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{4,}|AIza[0-9A-Za-z_-]{20,})/g, "[zakrito]")
    .replace(/https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/g, "[zakrito]")
    .replace(JWT, "$1[zakrito]")
    .replace(/\b(Authorization\s*[:=]\s*["']?(?:Bearer|Basic|Token)\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[zakrito]");
}
