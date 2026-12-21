/**
 * NALOGA-58 (lastnik 29. 11. 2026: »Lina lahko uporabi tudi piškotke za izboljšanje uporabniške izkušnje«): Lina si zapomni,
 * kje je uporabnik ostal (zaslon, podokno, osnutek, drsnik, filter). Zapis je na strezniku v mapi podatkov (spomin-vmesnika.json,
 * 0600), ker namizna lupina ob vsakem zagonu dobi nova vrata in localStorage (lociran po izvoru) bi se izgubil (kot jezik, N3).
 * Nic ne gre tretjim, nic v oblak. Ta modul je cist (odjemalec in streznik): branje s privzetimi vrednostmi in bel seznam polj.
 */

export const RAZLICICA_SPOMINA = 1;
export const DATOTEKA_SPOMINA = "spomin-vmesnika.json";
/** Velikost in polozaj okna pise lupina sama (lupina/pomocniki.js); streznik ga ob »Pozabi« in izklopu samo odstrani. */
export const DATOTEKA_OKNA = "okno-lupine.json";
export const NAJDALJSI_OSNUTEK = 4000;
const NAJVEC_VNOSOV = 24;
// Prvi znak crka: stevilski kljuci bi v JS objektu spremenili vrstni red (zdruzi odstrani najstarejse).
const IME = /^[a-z][a-z0-9._-]{0,47}$/;

export type SpominVmesnika = {
  v: typeof RAZLICICA_SPOMINA;
  /** Stikalo »Zapomni si moje nastavitve vmesnika«; privzeto vklopljeno (lastnik). */
  zapomni: boolean;
  stran: string | null;
  osnutek: string;
  /** Izbrano podokno po predponi definicije (podokna-definicije.ts). */
  podokna: Record<string, string>;
  /** Navpicni polozaj drsnika po zaslonu (px). */
  drsniki: Record<string, number>;
  /** Zadnji filter ali iskanje po kljucu (npr. »klici.filter«). */
  filtri: Record<string, string>;
  /** U1: samo v prvem branju po posodobitvi Line (nikoli na disku): odpri pogovor, ki ga je posodobitev zaprla. */
  poPosodobitvi?: true;
};

export function prazenSpomin(zapomni = true): SpominVmesnika {
  return { v: RAZLICICA_SPOMINA, zapomni, stran: null, osnutek: "", podokna: {}, drsniki: {}, filtri: {} };
}

function niz(v: unknown, meja: number): string | null {
  return typeof v === "string" && v.length <= meja ? v : null;
}

function slovar<T>(v: unknown, vrednost: (x: unknown) => T | null): Record<string, T> {
  const izid: Record<string, T> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return izid;
  let n = 0;
  let pregledanih = 0;
  for (const [k, x] of Object.entries(v)) {
    // Meja pregleda tudi za neveljavne kljuce (velik popravek iz odjemalca, pregled N6).
    if (n >= NAJVEC_VNOSOV || ++pregledanih > 200) break;
    const ok = IME.test(k) ? vrednost(x) : null;
    if (ok === null) continue;
    izid[k] = ok;
    n++;
  }
  return izid;
}

/** Novi vnosi na konec; ob preseganju meje odpadejo najstarejsi. */
function zdruzi<T>(star: Record<string, T>, nov: Record<string, T>): Record<string, T> {
  const z: Record<string, T> = { ...star };
  for (const [k, x] of Object.entries(nov)) {
    delete z[k];
    z[k] = x;
  }
  const kljuci = Object.keys(z);
  for (const k of kljuci.slice(0, Math.max(0, kljuci.length - NAJVEC_VNOSOV))) delete z[k];
  return z;
}

const ime = (x: unknown) => (typeof x === "string" && IME.test(x) ? x : null);
const filter = (x: unknown) => niz(x, 200);
const drsnik = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 10_000_000 ? Math.round(x) : null);

/**
 * Zapis z diska ali iz omrezja -> veljaven spomin. Pokvarjen, star (druga razlicica) ali tuj zapis da privzete vrednosti;
 * pri neznani razlicici ostane samo stikalo (izklop uporabnika se ne sme izgubiti); vrednost, ki ni objekt, izklopi.
 */
export function razberiSpomin(zapis: unknown): SpominVmesnika {
  // Ni zapisa = privzeto vklopljeno (lastnik); pokvarjen zapis = izklopljeno, da se izklop uporabnika ne vklopi tiho (pregled N3).
  if (zapis === null || zapis === undefined) return prazenSpomin();
  if (typeof zapis !== "object" || Array.isArray(zapis)) return prazenSpomin(false);
  const z = zapis as Record<string, unknown>;
  // Vklopljeno samo, ce polja ni ali je true; vsaka druga vrednost (»false«, 0, null) je izklop (pregled 2, N5).
  const zapomni = z.zapomni === undefined || z.zapomni === true;
  const po = z.poPosodobitvi === true ? ({ poPosodobitvi: true } as const) : {};
  if (z.v !== RAZLICICA_SPOMINA || !zapomni) return { ...prazenSpomin(zapomni), ...(z.poPosodobitvi === true ? { stran: ime(z.stran), ...po } : {}) };
  return {
    ...po,
    v: RAZLICICA_SPOMINA,
    zapomni,
    stran: ime(z.stran),
    osnutek: niz(z.osnutek, NAJDALJSI_OSNUTEK) ?? "",
    podokna: slovar(z.podokna, ime),
    drsniki: slovar(z.drsniki, drsnik),
    filtri: slovar(z.filtri, filter),
  };
}

export type PopravekSpomina = {
  zapomni?: boolean;
  stran?: string | null;
  osnutek?: string;
  podokna?: Record<string, string>;
  drsniki?: Record<string, number>;
  filtri?: Record<string, string>;
};

/** Popravek iz odjemalca (nezaupanja vreden) na trenutni spomin. Izklop stikala izbrise vse; ob izklopu se nic ne zapise. */
export function uporabiPopravek(trenutni: SpominVmesnika, popravek: unknown): SpominVmesnika {
  if (!popravek || typeof popravek !== "object" || Array.isArray(popravek)) return trenutni;
  const p = popravek as Record<string, unknown>;
  if (p.zapomni === false) return prazenSpomin(false);
  if (p.zapomni !== true && !trenutni.zapomni) return trenutni;
  const n = { ...trenutni, zapomni: true };
  if (p.stran === null) n.stran = null;
  else if (ime(p.stran)) n.stran = p.stran as string;
  if (typeof p.osnutek === "string") n.osnutek = p.osnutek.slice(0, NAJDALJSI_OSNUTEK);
  if (p.podokna !== undefined) n.podokna = zdruzi(n.podokna, slovar(p.podokna, ime));
  if (p.drsniki !== undefined) n.drsniki = zdruzi(n.drsniki, slovar(p.drsniki, drsnik));
  if (p.filtri !== undefined) n.filtri = zdruzi(n.filtri, slovar(p.filtri, filter));
  return razberiSpomin(n);
}

/**
 * Vsi lokalni zapisi vmesnika Line v brskalniku imajo predpono »lina« (lina-, lina2-, lina.); preizkus
 * naloga-58-spomin.test.ts zaklene, da nov kljuc localStorage ne uide »Pozabi«.
 */
export const PREDPONA_LOKALNIH = "lina";
/**
 * Ni nastavitev vmesnika, »Pozabi« jih ne izbrise: kateri klici so preverjeni (preverjeni-klici.ts, delovni podatek, pregled N1) in
 * katera posodobitev je ze bila javljena (okvir.tsx; sicer bi se obvestilo ponovilo, pregled 2 N6).
 */
export const OHRANI_OB_POZABI: ReadonlySet<string> = new Set(["lina-klici-preverjeni", "lina-klici-ogled", "lina-obvestilo-posodobitve"]);
/** Dogodek na window po »Pozabi«: komponente pozabijo tudi stanje v pomnilniku (drsniki, osnutek v polju). */
export const DOGODEK_POZABI = "lina-pozabi";

/** Predpona zapomnjenih podoken v localStorage (podokna-definicije.ts KLJUC_PREDPONA; zaklene preizkus). */
export const PREDPONA_PODOKEN = "lina.podokno.";

/** Izklop stikala: odstrani zapomnjena podokna v brskalniku (izrecne nastavitve - tema, meni, ploscice - ostanejo). */
export function pocistiPodokna(shramba: Pick<Storage, "length" | "key" | "removeItem">): number {
  const kljuci: string[] = [];
  for (let i = 0; i < shramba.length; i++) {
    const k = shramba.key(i);
    if (k !== null && k.startsWith(PREDPONA_PODOKEN)) kljuci.push(k);
  }
  for (const k of kljuci) shramba.removeItem(k);
  return kljuci.length;
}

/** »Pozabi«: odstrani vse lokalne zapise vmesnika (seja je piskotek HttpOnly, ostane). Vrne stevilo odstranjenih. */
export function pocistiLokalnoShrambo(shramba: Pick<Storage, "length" | "key" | "removeItem">): number {
  const kljuci: string[] = [];
  for (let i = 0; i < shramba.length; i++) {
    const k = shramba.key(i);
    if (k !== null && k.startsWith(PREDPONA_LOKALNIH) && !OHRANI_OB_POZABI.has(k)) kljuci.push(k);
  }
  for (const k of kljuci) shramba.removeItem(k);
  return kljuci.length;
}
