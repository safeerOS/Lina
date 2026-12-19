/**
 * Usmerjevalnik modelov (spec »Hybrid AI«, razdelek 6; lastnik 19. 12. 2026 »Vse uporabi«): dopolnilo k izbiri po zahtevnosti
 * (izbira-mozganov.ts) in pravilu »zasebno -> lokalno« (zasebno-varovala.server.ts). Samo premesa vrstni red, nikoli ne doda kandidata.
 */
import { networkInterfaces } from "node:os";

type Vmesniki = ReturnType<typeof networkInterfaces>;

/**
 * Racunalnik nima nobenega usmerljivega naslova (samo zanka ali link-local fe80/169.254): oblak zagotovo ni dosegljiv.
 * shortcut: LAN brez interneta steje kot omrezje (oblak se takrat izloci po napaki v verigi preklopa); pravi preizkus bi bil klic ven.
 */
export function jeBrezOmrezja(vmesniki: Vmesniki = networkInterfaces()): boolean {
  return !Object.values(vmesniki).some((naslovi) =>
    (naslovi ?? []).some((n) => !n.internal && !/^fe80:/i.test(n.address) && !n.address.startsWith("169.254.")),
  );
}

/** Brez omrezja gredo lokalni kandidati prvi (stabilno, vrstni red znotraj skupin ostane); z omrezjem nespremenjeno. */
export function usmeri<T>(red: readonly T[], brezOmrezja: boolean, jeLokalni: (k: T) => boolean): T[] {
  return brezOmrezja ? [...red.filter(jeLokalni), ...red.filter((k) => !jeLokalni(k))] : [...red];
}
