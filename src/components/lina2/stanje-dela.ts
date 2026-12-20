/**
 * EN sistem stanj za Domov (lastnik 20. 12. 2026): kartica pogovora, trak »Lina dela« (nadzor-zanke.tsx) in plosca »Potrebuje tvojo
 * pozornost« kazejo isto stanje z ENO barvo (obstojece spremenljivke), ENO ikono (IKONE v domov.tsx) in ENO besedo (besedila.ts).
 * Prej: »Pripravljena« kot pika in hkrati rdece »Ustavljeno«. Zdaj je vidno vedno natanko eno stanje. Cista logika (stanje-dela.test.ts).
 */
import type { Beseda2 } from "./besedila.ts";
import type { StanjeLine } from "./stanje-line.ts";

export type StanjeDela = "pripravljena" | "razmislja" | "izvaja" | "caka" | "koncano" | "napaka" | "ustavljeno";

export const OPIS_STANJA: Record<StanjeDela, { barva: string; ikona: string; beseda: Beseda2 }> = {
  pripravljena: { barva: "var(--color-moss)", ikona: "pogovor", beseda: "sdPripravljena" },
  razmislja: { barva: "var(--color-brass)", ikona: "vec", beseda: "sdRazmislja" },
  izvaja: { barva: "var(--color-brass)", ikona: "linija", beseda: "sdIzvaja" },
  caka: { barva: "var(--color-ink)", ikona: "zvonec", beseda: "sdCaka" },
  koncano: { barva: "var(--color-moss)", ikona: "opravilo", beseda: "sdKoncano" },
  // shortcut: ikone za napako v Lini ni (novih ikon brez lastnikovega »da« ne dodajamo); do takrat znak vklopa v barvi signala
  napaka: { barva: "var(--color-signal)", ikona: "odjava", beseda: "sdNapaka" },
  ustavljeno: { barva: "var(--color-ink)", ikona: "ustavi", beseda: "sdUstavljeno" },
};

/** Stanje kartice pogovora. Zivo dejanje (odgovor, mikrofon) ima prednost; »ustavljeno« nikoli ob »pripravljena«. */
export function stanjeDela(s: { line: StanjeLine; ustavljeno: boolean; napaka: boolean; cakaNate: boolean; imaOdgovor: boolean }): StanjeDela {
  if (s.line === "nedosegljiva") return "napaka";
  if (s.line === "razmisljam") return "razmislja";
  if (s.line === "poslusam" || s.line === "prepisujem" || s.line === "govorim") return "izvaja";
  if (s.ustavljeno) return "ustavljeno";
  if (s.napaka) return "napaka";
  if (s.line === "izvajam") return "izvaja";
  if (s.cakaNate) return "caka";
  return s.imaOdgovor ? "koncano" : "pripravljena";
}

/** Faza zanke korakov na Lininem zaslonu (zankaZaslonaStanjeFn). */
export function stanjeZanke(faza: string): StanjeDela {
  if (faza === "dela") return "izvaja";
  if (faza === "caka_potrditev" || faza === "caka_tebe" || faza === "polovica") return "caka";
  if (faza === "koncano") return "koncano";
  if (faza === "ustavljeno") return "ustavljeno";
  if (faza === "napaka") return "napaka";
  return "pripravljena";
}

/** Vrstica napredka nalog (ponudba-naloge.ts vrsticeNapredka); neznana vrstica = null. */
export function stanjeVrstice(vrstica: string): StanjeDela | null {
  if (/^(delam|preverjam|working|checking):/.test(vrstica)) return "izvaja";
  if (/^(narejeno|done):/.test(vrstica)) return "koncano";
  if (/^(ni narejeno|not done):/.test(vrstica)) return "napaka";
  return null;
}
