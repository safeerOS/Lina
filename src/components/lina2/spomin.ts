import { pozabiSpominVmesnikaFn, preberiSpominVmesnikaFn, shraniSpominVmesnikaFn } from "@/lib/lina/functions.ts";
import { ustvariOdjemalecSpomina } from "@/lib/lina/spomin-odjemalec.ts";
import { verigaPredlogov } from "./predlogi-odjemalec.ts";
import { DOGODEK_POZABI, pocistiLokalnoShrambo, pocistiPodokna, type PopravekSpomina, type SpominVmesnika } from "@/lib/lina/spomin-vmesnika.ts";

/**
 * NALOGA-58: odjemalec spomina vmesnika v brskalniku (logika in preizkus: src/lib/lina/spomin-odjemalec.ts). Napaka (odjava,
 * brez streznika) nikoli ne zrusi vmesnika.
 */
const odjemalec = ustvariOdjemalecSpomina({
  preberi: () => preberiSpominVmesnikaFn(),
  shrani: (p) => shraniSpominVmesnikaFn({ data: p }),
  pozabi: () => pozabiSpominVmesnikaFn(),
});

export const naloziSpomin = odjemalec.nalozi;
export const izprazniSpomin = odjemalec.izprazni;
export const zapomniVklopljen = odjemalec.zapomniVklopljen;
/** Rod ob nastanku zapisa (npr. ob zacetku zamika drsnika); zapis, ki je nastal pred »Pozabi« ali izklopom, se zavrze. */
export const rodSpomina = odjemalec.rodZdaj;

/** Zapomni si (z zamikom). Ce je stikalo izklopljeno, se nic ne poslje (in streznik bi zavrgel). */
export function zapomniSi(popravek: PopravekSpomina, odRodu?: number): void {
  odjemalec.zapomni(popravek, odRodu);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) izprazniSpomin();
  });
  window.addEventListener("pagehide", izprazniSpomin);
}

export async function nastaviZapomni(vklop: boolean): Promise<SpominVmesnika> {
  const s = await odjemalec.nastaviZapomni(vklop);
  if (!s.zapomni) {
    // Izklop: tudi zapomnjena podokna v brskalniku (tema, meni, ploscice so izrecne nastavitve in ostanejo).
    try {
      pocistiPodokna(window.localStorage);
    } catch {
      /* brez shrambe ni cesa pocistiti */
    }
    window.dispatchEvent(new Event(DOGODEK_POZABI));
  }
  return s;
}

/** »Pozabi«: streznik (zaslon, osnutek, drsniki, filtri, okno) in lokalni zapisi vmesnika v brskalniku. */
export async function pozabiVse(): Promise<SpominVmesnika> {
  // NALOGA-67: streznik izbrise tudi profil predlogov; obiski na poti morajo pristati pred tem (ista veriga)
  let s: SpominVmesnika;
  try {
    s = await verigaPredlogov.vVerigi(() => odjemalec.pozabiVse());
  } finally {
    // tudi ce del na strezniku ne uspe: lokalno se pocisti vseeno (vec izbrisanega je varno), napaka gre naprej uporabniku
    try {
      pocistiLokalnoShrambo(window.localStorage);
    } catch {
      /* brez shrambe ni cesa pocistiti */
    }
  }
  // stanje vmesnika (drsniki, osnutek) se ponastavi samo, ce je streznik res pozabil
  window.dispatchEvent(new Event(DOGODEK_POZABI));
  return s;
}
