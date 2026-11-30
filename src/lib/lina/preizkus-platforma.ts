// Naloga 88: viden preskok preizkusa funkcije, ki je produkcija na Windows NE ponudi (zapora je v kodi, ne v preizkusu). Vrne razlog
// (node:test ga izpise kot »# SKIP <razlog>«) samo na Windows; na Linuxu false - preizkus tece nespremenjen.
import { jeWindows } from "./platforma.server.ts";

export function samoLinux(razlog: string): string | false {
  return jeWindows() ? `samo Linux (na Windows ni na voljo): ${razlog}` : false;
}

// Naloga 97: preizkusi varoval »sistemska mapa je zavrnjena«. Na Linuxu ostane dobesedno /etc (pricakovanja nespremenjena); na Windows je
// »/etc« navadna mapa C:\etc (ni sistemska), zato je enakovredna preverba mapa sistema (%SystemRoot%), ki jo jeSistemskaMapa zavrne.
export function sistemskaMapa(): string {
  return jeWindows() ? (process.env.SystemRoot ?? "C:\\Windows") : "/etc";
}

/**
 * Windows: OBSTOJECE sistemske mape za zanke preizkusov (namesto /, /etc, /usr ...); na Linuxu se ne uporablja. Samo obstojece: neobstojeca
 * da drug razlog (mapa-ni), preizkus z ustvari:true pa ne sme nikoli ustvariti mape zunaj peskovnika (kot je »/etc« ustvaril C:\\etc).
 */
export function sistemskeMapeWindows(): string[] {
  const sis = process.env.SystemRoot ?? "C:\\Windows";
  const disk = sis.slice(0, 3);
  return [sis, `${sis}\\System32`, `${disk}Program Files`, process.env.ProgramData ?? `${disk}ProgramData`, disk, `${disk}Users`];
}
