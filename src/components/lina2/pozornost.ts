/**
 * Plosca »Potrebuje tvojo pozornost« na Domovu (lastnik 20. 12. 2026): stiri skupine iz OBSTOJECIH virov (kajPotrebujeTebeFn,
 * napredekNalogFn, stanje zanke, zadnje Linino sporocilo, stanje prijave Google); nobenega novega stanja na strezniku.
 * Ena vrstica na postavko, podrobnosti sele ob razsiritvi; odprta je prva neprazna skupina, ostale so stevci. Kartica »Čaka tebe«
 * se pomika v sebi, zato Domov ostane v enem zaslonu brez pomika strani. Cista logika (pozornost.test.ts).
 */
import { STRAN_VIRA, jeNapakaVira, vrsticePotreb, zKlici, type IzidVira, type KajPotrebujeTebe, type VirPotrebe } from "../../lib/lina/kaj-potrebuje-tebe.ts";
import { stanjeVrstice, stanjeZanke, type StanjeDela } from "./stanje-dela.ts";

export type Skupina = "vnos" | "tece" | "koncano" | "neuspesno";
export const RED_SKUPIN: readonly Skupina[] = ["vnos", "tece", "koncano", "neuspesno"];

export type ZankaPozornosti = { faza: string; cilj?: string; opis?: string; izid?: string };
export type Postavka = { id: string; skupina: Skupina; stanje: StanjeDela } & (
  | { vrsta: "potrditev" }
  | { vrsta: "vir"; vir: IzidVira }
  | { vrsta: "naloga"; vrstica: string }
  | { vrsta: "zanka"; zanka: ZankaPozornosti }
  | { vrsta: "google" }
);

const SKUPINA_STANJA: Partial<Record<StanjeDela, Skupina>> = { caka: "vnos", izvaja: "tece", koncano: "koncano", ustavljeno: "koncano", napaka: "neuspesno" };
/** Viri, ki pomenijo »nekaj ne dela« (ne »caka odlocitev«). */
const VIRI_NAPAK = new Set(["tajnica", "preklop", "povezave"]);

export function postavkePozornosti(v: {
  viri: readonly IzidVira[];
  vrstice: readonly string[];
  zanka: ZankaPozornosti | null;
  cakaPotrditev: boolean;
  googlePotekla: boolean;
}): Postavka[] {
  const p: Postavka[] = [];
  if (v.cakaPotrditev) p.push({ id: "potrditev", skupina: "vnos", stanje: "caka", vrsta: "potrditev" });
  if (v.zanka) {
    const stanje = stanjeZanke(v.zanka.faza);
    const skupina = SKUPINA_STANJA[stanje];
    if (skupina) p.push({ id: "zanka", skupina, stanje, vrsta: "zanka", zanka: v.zanka });
  }
  v.vrstice.forEach((vrstica, i) => {
    const stanje = stanjeVrstice(vrstica);
    if (stanje) p.push({ id: `naloga-${i}`, skupina: SKUPINA_STANJA[stanje]!, stanje, vrsta: "naloga", vrstica });
  });
  for (const vir of vrsticePotreb(v.viri)) {
    const slabo = jeNapakaVira(vir) || VIRI_NAPAK.has(vir.vir);
    p.push({ id: `vir-${vir.vir}`, skupina: slabo ? "neuspesno" : "vnos", stanje: slabo ? "napaka" : "caka", vrsta: "vir", vir });
  }
  if (v.googlePotekla) p.push({ id: "google", skupina: "neuspesno", stanje: "napaka", vrsta: "google" });
  return p;
}

/**
 * Zanka za plosco: koncano ali ustavljeno delo, ki ga je lastnik skril (»Skrij«) ali ga v tem oknu ni videl, se ne steje vec. Kartica
 * »Lina dela« takrat kaze mirovanje; faza na strezniku se po koncu ne vrne v »miruje«, zato je brez tega ostalo »Končano 1«.
 */
export function zankaZaPlosco(z: ZankaPozornosti | null, koncanViden: boolean): ZankaPozornosti | null {
  return z && (z.faza === "koncano" || z.faza === "ustavljeno") && !koncanViden ? null : z;
}

export function poSkupinah(p: readonly Postavka[]): Record<Skupina, Postavka[]> {
  return { vnos: p.filter((x) => x.skupina === "vnos"), tece: p.filter((x) => x.skupina === "tece"), koncano: p.filter((x) => x.skupina === "koncano"), neuspesno: p.filter((x) => x.skupina === "neuspesno") };
}

/**
 * Privzeto je odprta natanko ENA skupina: prva neprazna (vnos pred ostalimi), tudi ko je dolga. Kartica »Čaka tebe« se pomika v sebi
 * (skica lastnika 20. 12. 2026), zato kar caka lastnika ni vec skrito za stevcem. Druge skupine so stevci, ki jih odpre clovek.
 */
export function privzetoOdprta(stevila: Record<Skupina, number>): Skupina | null {
  return RED_SKUPIN.find((s) => stevila[s] > 0) ?? null;
}

/** Odgovor kajPotrebujeTebeFn: null = se ni odgovora ali je potrebna prijava. */
export type ViriPlosce = KajPotrebujeTebe | "napaka" | null;

export function viriZaPlosco(viri: ViriPlosce, nepregledaniKlici: number): IzidVira[] {
  return viri && viri !== "napaka" && viri.vklop ? zKlici(viri.viri, nepregledaniKlici) : [];
}

/** »Nic ne caka na vas« sele po uspesnem branju: med nalaganjem in ob zahtevani prijavi plosca tega ne ve (pregled delte 20. 12. 2026). */
export function sporociloPlosce(viri: ViriPlosce, skupaj: number): "napaka" | "prazno" | null {
  if (viri === "napaka") return "napaka";
  return viri !== null && skupaj === 0 ? "prazno" : null;
}

/**
 * Stevili za vrstico povzetka na Domovu. »Caka nate« je znano sele po uspesnem branju virov ali ko ze kaj caka (potrditev, zanka);
 * med nalaganjem, ob napaki branja in ob zahtevani prijavi je null (izris »…«), nikoli 0.
 */
export function stevilaPlosce(viri: ViriPlosce, skupine: Record<Skupina, readonly unknown[]>): { vnos: number | null; tece: number } {
  const n = skupine.vnos.length;
  return { vnos: n > 0 || (viri !== null && viri !== "napaka") ? n : null, tece: skupine.tece.length };
}

/** »Odpri« samo za stran, ki obstaja; »racunalnik« (pogled Naloge) nima vnosa v meniju, a je vedno veljavna stran (okvir-meni.ts SKRITE). */
export function imaStranVira(vir: VirPotrebe, strani: readonly string[] | undefined): boolean {
  return !strani || STRAN_VIRA[vir] === "racunalnik" || strani.includes(STRAN_VIRA[vir]);
}

/**
 * »Potrdi« v plosci poslje »da« samo, ko je namera izrisana (nikoli slepo), ni samo fraza MCP in je zadnje Linino sporocilo SE VEDNO
 * prikazano vprasanje (osvezitev zgodovine na 4 s ga lahko zamenja med branjem in klikom).
 */
export function smePotrditi(s: { prikazano: string; nameraVidna: boolean; samoFraza: boolean; zadnje: string | undefined; cakaNate: boolean }): boolean {
  return s.nameraVidna && !s.samoFraza && s.cakaNate && s.prikazano.trim() !== "" && s.prikazano === s.zadnje;
}

/**
 * Odprta razsiritev vrstice (»Preglej«, »Podrobnosti«) je vezana na id IN besedilo, ki je bilo izrisano ob kliku. Pri potrditvi je to
 * besedilo namere: ko osvezitev zgodovine vprasanje zamenja, se razsiritev zapre in »Potrdi« izgine, dokler lastnik novega ne pregleda.
 */
export type OdprtaPodrobnost = { id: string; besedilo: string } | null;
export function jeOdprta(odprta: OdprtaPodrobnost, id: string, besedilo: string): boolean {
  return odprta !== null && odprta.id === id && odprta.besedilo === besedilo;
}

/**
 * Potrditve ni vec (lastnik je potrdil ali zavrnil, ali je vprasanje izginilo): odprt pregled potrditve se pozabi. Sicer bi NASLEDNJE,
 * nepovezano vprasanje (ista postavka, drugo besedilo) veljalo za »zamenjano« in kartica bi trdila, da ni potrdila ze potrjenega.
 * Pregled drugih postavk (besedilo je prazno) ostane.
 */
export function poIzginuliPotrditvi(odprta: OdprtaPodrobnost): OdprtaPodrobnost {
  return odprta !== null && odprta.besedilo !== "" ? null : odprta;
}

/** Pregled je bil odprt za DRUGO besedilo iste postavke (vprasanje se je zamenjalo): razsiritev je zaprta, kartica pove, zakaj. */
export function jeZamenjana(odprta: OdprtaPodrobnost, id: string, besedilo: string): boolean {
  return odprta !== null && odprta.id === id && odprta.besedilo !== besedilo;
}

/** Stevec doka zunaj Domova: viri in zanka. Potrditve iz pogovora tu ni (pozna jo samo plosca pogovora na Domovu). */
export function vnosovZunajDomova(viri: readonly IzidVira[], zanka: ZankaPozornosti | null): number {
  return poSkupinah(postavkePozornosti({ viri, vrstice: [], zanka, cakaPotrditev: false, googlePotekla: false })).vnos.length;
}
