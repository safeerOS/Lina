/**
 * Vrstice dela Line v Zedu imajo v zapisu vedno slovenske predpone (dogovor s telefonom, ZedLine.kt); okno Line jih pokaze v jeziku
 * vmesnika. Korak in naloga za predpono ostaneta, kot sta zapisana.
 */
import type { Beseda } from "./besedila.ts";

const PREDPONE = { Projekt: "vaZedProjekt", Naloga: "vaZedNaloga", Dela: "vaZedDela", Čaka: "vaZedCaka" } as const satisfies Record<string, Beseda>;

export function vrsticaTekaZeda(tek: string, vrstica: string, t: (k: (typeof PREDPONE)[keyof typeof PREDPONE]) => string): string {
  if (!tek.startsWith("zed-lina-")) return vrstica;
  return vrstica.replace(/^(Projekt|Naloga|Dela|Čaka)(?=:)/, (p) => t(PREDPONE[p as keyof typeof PREDPONE]));
}
