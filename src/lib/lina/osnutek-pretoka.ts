/**
 * F2 pretakanje: varen OSNUTEK odgovora med klicem modela. Osnutek ni izid; po koncu ga vedno zamenja koncna, polno filtrirana
 * razlicica (opombe, preverbe, odstranjene oznake). Zato je najpomembnejse, da v osnutek NIKOLI ne pride skrivnost ali oznaka z ucinkom.
 *  1. Filter tece na ZBRANEM besedilu (skrivnost, razdeljena cez delca, se ujame); prikaze se filtrirana celota.
 *  2. Rep (zadnjih >= 80 znakov ali nedokoncana vrstica, vsaj najdaljsa skrivnost in zadnji niz brez presledka) se zadrzi: filter vidi
 *     dovolj konteksta, preden besedilo pride na zaslon.
 *  3. Oznake [[ime:...]] se odstranijo; nezakljucena oznaka skrije vse od »[[« naprej, dokler se ne zakljuci.
 */
import { filtrirajIzhod } from "./izhodni-filter.ts";

const NAJMANJ_REPA = 80;
const NAJVEC_REPA = 160;
const ZAKLJUCENA_OZNAKA = /\[\[[\s\S]*?\]\]/g;

export function varenOsnutek(zbrano: string, skrivnosti: readonly string[] = []): string {
  let t = zbrano.replace(ZAKLJUCENA_OZNAKA, "");
  const odprta = t.indexOf("[[");
  if (odprta >= 0) t = t.slice(0, odprta);
  for (const s of skrivnosti) if (s) t = t.split(s).join("••••");
  try {
    t = filtrirajIzhod(t, { vsebinaKlica: false }).besedilo;
  } catch {
    return ""; // filter ni uspel: nic se ne pokaze (fail-closed)
  }
  const zadnjaVrstica = t.length - (t.lastIndexOf("\n") + 1);
  // rep pokrije tudi najdaljso znano skrivnost in zadnji nedokoncan niz brez presledka (kljuc, ki se se pretaka)
  const najdaljsa = skrivnosti.reduce((m, s) => Math.max(m, s.length), 0);
  const rep = Math.max(Math.min(NAJVEC_REPA, Math.max(NAJMANJ_REPA, zadnjaVrstica)), najdaljsa,
    t.length - 1 - Math.max(t.lastIndexOf(" "), t.lastIndexOf("\n"), t.lastIndexOf("\t")));
  return t.length > rep ? t.slice(0, t.length - rep) : "";
}

export class OsnutekPretoka {
  private zbrano = "";
  private readonly skrivnosti: readonly string[];
  constructor(skrivnosti: readonly string[] = []) {
    this.skrivnosti = skrivnosti;
  }
  dodaj(delec: string): string {
    this.zbrano += delec;
    return this.vidno();
  }
  vidno(): string {
    return varenOsnutek(this.zbrano, this.skrivnosti);
  }
}
