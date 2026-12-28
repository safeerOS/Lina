import { pozabiSpominVmesnikaFn, preberiSpominVmesnikaFn, shraniSpominVmesnikaFn } from "@/lib/lina/functions.ts";
import { ustvariOdjemalecSpomina } from "@/lib/lina/spomin-odjemalec.ts";
import { verigaPredlogov } from "./predlogi-odjemalec.ts";
import { DOGODEK_POZABI, pocistiLokalnoShrambo, pocistiPodokna, type PopravekSpomina, type SpominVmesnika } from "@/lib/lina/spomin-vmesnika.ts";

/**
 * Navadna zahteva propade s stranjo, keepalive jo prezivi (izmerjeno: 0 in 20 od 20). Brskalnik jih ima hkrati na poti za najvec 64 KiB in
 * vecjo zavrne: osnutku ob zaprtju zato ostane prostor ob polozaju, ki je se na poti, daljsi (sel je na pot ze z zamikom) pa poskusi navadno.
 */
const obstojna: typeof fetch = (naslov, m) => fetch(naslov, { ...m, keepalive: new Blob([String(m?.body)]).size < 56_000 });

/**
 * NALOGA-58: odjemalec spomina vmesnika v brskalniku (logika in preizkus: src/lib/lina/spomin-odjemalec.ts). Napaka (odjava,
 * brez streznika) nikoli ne zrusi vmesnika.
 */
const odjemalec = ustvariOdjemalecSpomina({
  preberi: () => preberiSpominVmesnikaFn(),
  shrani: (p, prezivi) => shraniSpominVmesnikaFn({ data: p, ...(prezivi ? { fetch: obstojna } : {}) }),
  pozabi: (klik) => pozabiSpominVmesnikaFn({ data: klik, fetch: obstojna }),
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
  window.addEventListener("pagehide", () => izprazniSpomin(true));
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
  // NALOGA-67: streznik izbrise tudi profil predlogov; obiski na poti morajo pristati pred tem (ista veriga). Odjemalec ve za klik takoj,
  // zato starega osnutka med cakanjem ne dobi nihce.
  let s: SpominVmesnika;
  try {
    s = await odjemalec.pozabiVse(verigaPredlogov.vVerigi);
  } finally {
    // tudi ce del na strezniku ne uspe: lokalno se pocisti vseeno (vec izbrisanega je varno), napaka gre naprej uporabniku
    try {
      pocistiLokalnoShrambo(window.localStorage);
    } catch {
      /* brez shrambe ni cesa pocistiti */
    }
  }
  // stanje vmesnika (drsniki) se ponastavi samo, ce je streznik res pozabil
  window.dispatchEvent(new Event(DOGODEK_POZABI));
  return s;
}
