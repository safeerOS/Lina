/** Logika platna ob Pogovoru (brez Reacta, da jo preizkus nalozi neposredno). */
export const KLJUC_PLATNA = "lina2-platno";
/** Sirina, od katere je platno privzeto odprto in ob pogovoru (CSS: pod to sirino je pod pogovorom). */
export const SIRINA_PLATNA = 1100;

/** Zacetno stanje: shranjena izbira, sicer odprto na sirokem zaslonu; shramba lahko vrze (zasebni nacin). */
export function zacetnoPlatno(shramba: Pick<Storage, "getItem"> | null, sirina: number): boolean {
  let v: string | null = null;
  try {
    v = shramba?.getItem(KLJUC_PLATNA) ?? null;
  } catch {
    v = null;
  }
  return v === null ? sirina >= SIRINA_PLATNA : v === "1";
}

export function shraniPlatno(shramba: Pick<Storage, "setItem"> | null, odprto: boolean): void {
  try {
    shramba?.setItem(KLJUC_PLATNA, odprto ? "1" : "0");
  } catch {
    // zasebni nacin ali polna kvota: izbira velja samo do zaprtja
  }
}

/** Odprto pogovorno okno: bliznjica platna takrat ne deluje (fokus in Esc pripadata oknu). */
export const odprtoPogovornoOkno = (d: Pick<Document, "querySelector">): boolean => !!d.querySelector('[role="dialog"], dialog[open]');

/** Bliznjica platna: Cmd+D na Macu (Ctrl+D tam brise znak), drugje Ctrl+D; brez ponavljanja in med sestavljanjem znakov. */
export function jeBliznjicaPlatna(e: Pick<globalThis.KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "repeat" | "isComposing">, mac: boolean): boolean {
  if (e.repeat || e.isComposing || e.shiftKey || e.altKey || e.key.toLowerCase() !== "d") return false;
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}
