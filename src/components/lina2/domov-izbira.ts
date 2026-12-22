/**
 * Izbira oken na Domovu (lastnik 21. 11. 2026: »uporabnik sam izbira, katera okna bo imel, nacelo priljubljene moznosti«).
 * Cista logika brez Reacta (preizkus: domov-izbira.test.ts), enaka na Linuxu in Windows; shranjuje jo domov.tsx v lokalno shrambo.
 *
 * - Ploscice (hitra dejanja): uporabnik izbere do NAJVEC_PLOSCIC med vsemi razdelki; vrstni red = vrstni red izbire.
 *   Z1 (posvet zasnove 19. 12. 2026): najvec 3, privzeto nobene (levi meni je edina navigacija), urejanje v Nastavitvah.
 * - Okna (kartice desno): Danes, Majhni koraki; vsako se sme skriti (Hitre informacije so z Domova odstranjene, stanje linije je v glavi).
 * Poškodovana ali tuja shramba nikoli ne podre Domova: neznani id-ji se zavržejo, brez ploščic velja privzeta izbira.
 */

import type { CallSession } from "../../lib/lina/types.ts";

export type IdPloscice =
  | "vprasanje" | "koledar" | "opravilo" | "sporocila" | "klici" | "nastavitve"
  | "imenik" | "zapiski" | "dnevnik" | "telefon" | "linija" | "znanje";
export type IdOkna = "danes" | "majhni";

export const NAJVEC_PLOSCIC = 3;
export const KLJUC_IZBIRE = "lina2-domov-izbira-v1";

export const VSE_PLOSCICE: readonly IdPloscice[] = [
  "vprasanje", "koledar", "opravilo", "sporocila", "klici", "nastavitve",
  "imenik", "zapiski", "dnevnik", "telefon", "linija", "znanje",
];
export const VSA_OKNA: readonly IdOkna[] = ["danes", "majhni"];
/** Z1: privzeto brez ploscic; prejsnjih sest je podvajalo levi meni. */
export const PRIVZETE_PLOSCICE: readonly IdPloscice[] = [];

/** Stran levega menija, ki jo ploščica odpre. */
export const STRAN_PLOSCICE: Readonly<Record<IdPloscice, string>> = {
  vprasanje: "pogovor",
  koledar: "koledar",
  opravilo: "koledar",
  sporocila: "narocila",
  klici: "klic",
  nastavitve: "nastavitve",
  imenik: "imenik",
  zapiski: "zapiski",
  dnevnik: "dnevnik",
  telefon: "telefon",
  linija: "linija",
  znanje: "znanje",
};

/** UI-1: en Domov, dve razporeditvi istih delov. `undefined` = se ni izbrano (stara shranjena izbira ali prva uporaba). */
export type PogledDomov = "tajnica" | "asistentka";
export type IzbiraDomov = { ploscice: IdPloscice[]; okna: IdOkna[]; pogled?: PogledDomov };

export function privzetaIzbira(): IzbiraDomov {
  return { ploscice: [...PRIVZETE_PLOSCICE], okna: [...VSA_OKNA] };
}

const jePloscica = (v: unknown): v is IdPloscice => typeof v === "string" && (VSE_PLOSCICE as readonly string[]).includes(v);
const jeOkno = (v: unknown): v is IdOkna => typeof v === "string" && (VSA_OKNA as readonly string[]).includes(v);
const brezDvojnikov = <T,>(a: T[]): T[] => a.filter((x, i) => a.indexOf(x) === i);

/** Prebere shranjeno izbiro (JSON niz ali null); vse nepravilno se popravi, ne vrže. */
export function razberiIzbiro(surovo: string | null | undefined): IzbiraDomov {
  const izid = privzetaIzbira();
  if (typeof surovo !== "string" || !surovo) return izid;
  let v: unknown;
  try {
    v = JSON.parse(surovo);
  } catch {
    return izid;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return izid;
  const o = v as Record<string, unknown>;
  if (Array.isArray(o.ploscice)) {
    // prazen seznam je veljavna izbira (clovek je odstranil vse); stara shranjena izbira s 6 ploscicami obdrzi prve 3
    izid.ploscice = brezDvojnikov(o.ploscice.filter(jePloscica)).slice(0, NAJVEC_PLOSCIC);
  }
  // Prazen seznam oken je veljavna izbira (uporabnik je skril vse); manjkajoc ali nepravilen = privzeto (vsa).
  if (Array.isArray(o.okna)) izid.okna = brezDvojnikov(o.okna.filter(jeOkno));
  if (o.pogled === "tajnica" || o.pogled === "asistentka") izid.pogled = o.pogled;
  return izid;
}

/**
 * Razpored, dokler ga clovek ne izbere: »Tajnica« samo v dokazano novi namestitvi. Obstojeca (shranjena izbira, klici, mozgani ali ze
 * zapomnjena stran) ohrani sedanji Domov; spomina, ki je izklopljen ali neprebran, ne razlagamo kot novega.
 */
export function pogledPrveUporabe(v: { shranjeno: string | null; klicev: number; mozgani: boolean; spomin: { zapomni: boolean; stran: string | null } }): PogledDomov {
  return v.shranjeno === null && v.klicev === 0 && !v.mozgani && v.spomin.zapomni && v.spomin.stran === null ? "tajnica" : "asistentka";
}

/** Vklopi ali izklopi ploščico: najvec NAJVEC_PLOSCIC; Z1: tudi zadnjo je mogoce odstraniti (Domov brez ploscic je privzet). */
export function preklopiPloscico(i: IzbiraDomov, id: IdPloscice): IzbiraDomov {
  if (!jePloscica(id)) return i;
  if (i.ploscice.includes(id)) return { ...i, ploscice: i.ploscice.filter((x) => x !== id) };
  if (i.ploscice.length >= NAJVEC_PLOSCIC) return i;
  return { ...i, ploscice: [...i.ploscice, id] };
}

export function preklopiOkno(i: IzbiraDomov, id: IdOkna): IzbiraDomov {
  if (!jeOkno(id)) return i;
  return { ...i, okna: i.okna.includes(id) ? i.okna.filter((x) => x !== id) : [...i.okna, id] };
}

export function jeOknoVidno(i: IzbiraDomov, id: IdOkna): boolean {
  return i.okna.includes(id);
}

/** Ploščica je na voljo, če njena stran obstaja v meniju tega načina (npr. Znanje je v osebnem načinu skrito). */
export function ploscicaNaVoljo(id: IdPloscice, strani: readonly string[] | undefined): boolean {
  return strani === undefined || strani.includes(STRAN_PLOSCICE[id]);
}

/** Vse ploščice, ki jih uporabnik sme izbrati (po vrstnem redu seznama). */
export function izbirnePloscice(strani: readonly string[] | undefined): IdPloscice[] {
  return VSE_PLOSCICE.filter((id) => ploscicaNaVoljo(id, strani));
}

/** Ploščice, ki se res prikažejo: izbrane in na voljo, v vrstnem redu izbire (lahko nobena). */
export function vidnePloscice(i: IzbiraDomov, strani: readonly string[] | undefined): IdPloscice[] {
  return i.ploscice.filter((id) => ploscicaNaVoljo(id, strani)).slice(0, NAJVEC_PLOSCIC);
}

export function serializirajIzbiro(i: IzbiraDomov): string {
  return JSON.stringify({ v: 1, ploscice: i.ploscice, okna: i.okna, pogled: i.pogled });
}

/**
 * Kartica »Zadnji klici« na Domovu (lastnik 23. 11. 2026: klici, ki jih je prevzela Lina, vidni BREZ drsenja). Vrstice so ze
 * urejene od najnovejse (kliciZaPrikaz); kartica pokaze najvec NAJVEC_ZADNJIH_KLICEV, povzetek v eni kratki vrstici.
 */
export const NAJVEC_ZADNJIH_KLICEV = 3;
export const NAJVEC_ZNAKOV_POVZETKA = 70;

export type VrsticaKlica = { sid: string; kdaj: string; ime: string; telefon: string; kaj: string; zakljucen: boolean };

/** UI-4: v razporedu Tajnica je prostora za vec klicev. */
export const NAJVEC_KLICEV_TAJNICE = 5;
/**
 * Kaj zapisati ob prvi uporabi (null = nic). Shramba se prebere SELE po odgovoru streznika: lastnik je med cakanjem morda ze izbral sam.
 */
export async function prvaIzbira(beri: () => string | null, spomin: Promise<{ zapomni: boolean; stran: string | null }>, v: { klicev: number; mozgani: boolean }): Promise<IzbiraDomov | null> {
  const s = await spomin;
  try {
    return pogledPrveUporabe({ ...v, shranjeno: beri(), spomin: s }) === "tajnica" ? { ...privzetaIzbira(), pogled: "tajnica" } : null;
  } catch {
    return null; // shramba ni na voljo
  }
}

/** Klic, ki se ni bil osvezen toliko casa, ne tece vec (Lina se je med klicem ustavila in zapisa ni zakljucila). */
const KLIC_ZASTAL_MS = 60 * 60_000;

/** UI-3: klic, ki tece zdaj. */
export function aktivenKlic(k: Pick<VrsticaKlica, "kdaj" | "zakljucen">, zdaj: Date | null): boolean {
  return !k.zakljucen && zdaj !== null && zdaj.getTime() - Date.parse(k.kdaj) < KLIC_ZASTAL_MS;
}

/** Osvezitev klicev je prinesla isto: seznam ostane isti objekt, strani se ne izrisejo znova. */
export function istiKlici(a: readonly CallSession[], b: readonly CallSession[]): boolean {
  return a.length === b.length && a.every((x, i) => {
    const y = b[i]!;
    return x.callSid === y.callSid && x.updatedAt === y.updatedAt && x.status === y.status && JSON.stringify(x.povzetek) === JSON.stringify(y.povzetek);
  });
}

/**
 * Koliko vrstic gre CELIH v vidno visino kartice (`dna`: spodnji robovi vrstic od vrha seznama); vsaj ena. Pol vrstice ob robu je videti
 * kot napaka, ostali klici so za »+ Več«.
 */
export function celihVrstic(dna: readonly number[], visina: number): number {
  return Math.min(dna.length, Math.max(1, dna.filter((d) => d <= visina + 0.5).length));
}

export function zadnjiKliciDomov<T extends VrsticaKlica>(klici: readonly T[], najvec = NAJVEC_ZADNJIH_KLICEV, zdaj: Date | null = null): VrsticaKlica[] {
  const red = [...klici.filter((k) => aktivenKlic(k, zdaj)), ...klici.filter((k) => !aktivenKlic(k, zdaj))];
  return red.slice(0, Math.max(0, najvec)).map((k) => {
    const kaj = (k.kaj ?? "").replace(/\s+/g, " ").trim();
    return {
      sid: k.sid,
      kdaj: k.kdaj,
      ime: k.ime,
      telefon: k.telefon,
      kaj: kaj.length > NAJVEC_ZNAKOV_POVZETKA ? `${kaj.slice(0, NAJVEC_ZNAKOV_POVZETKA - 1).trimEnd()}…` : kaj,
      zakljucen: k.zakljucen,
    };
  });
}
