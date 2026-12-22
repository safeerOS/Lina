/**
 * T5 in T6 (0.2.64): kaj je treba narediti po prevzetem klicu in osnutek za asistentko. Cista logika nad zapisom klica: brez modela in
 * brez novega polja, zato velja tudi za stare klice in klice s telefona. Komentarji brez sumnikov.
 */
import { fold } from "./guards.ts";
import { imaPodatek, imaPovprasevanje } from "./povzetek.ts";
import type { CallSession } from "./types.ts";

export type VrstaAkcije = "narocilo" | "povprasevanje" | "povratni-klic" | "sporocilo";

const NAJVEC_OSNUTKA = 1000;
// samo izrecna prosnja; zanikana (»povratni klic ni potreben«, »ne klicite me«, »no need to call me back«) ni prosnja
const PROSNJA = /\bpovratn\w* klic|\bpoklic(?:e|ite|i|ejo) (?:me|mi|nazaj)\b|\bme (?:naj )?(?:prosim )?poklic(?:e|ite|i|ejo)\b|\bcall (?:me )?back\b|\bcall me\b/;
const ZANIKANO = /\bni (?:potrebe|potreben|treba|nujno)|\bne (?:klic|poklic|potrebuj)|\bbrez povratn|\bno need|\bdo(?:n't| not) (?:need|call)|\bnot necessary/;

/** Sporocilo klicatelja, kot ga kaze kartica klica. */
export function sporociloKlica(call: CallSession): string {
  return call.povzetek?.sporocilo || call.povzetek?.zelel || call.order?.tajnica?.sporocilo || call.dobesedno || "";
}

/** null = klic brez vsebine, zavrnjen ali se tece (takrat se ne ve, kaj bo treba narediti). `povratni`: klicatelj caka klic nazaj. */
export function akcijaKlica(call: CallSession): { vrsta: VrstaAkcije; povratni: boolean } | null {
  if (call.zavrnjen || call.status === "v-teku") return null;
  const o = call.order;
  const sporocilo = sporociloKlica(call);
  const s = fold(sporocilo);
  const povratni = (imaPodatek(o?.dosegljiv) && o.dosegljiv !== "ni-nujno") || (PROSNJA.test(s) && !ZANIKANO.test(s));
  if (o?.confirmed && o.productName) return { vrsta: "narocilo", povratni };
  if (o && imaPovprasevanje(call)) return { vrsta: "povprasevanje", povratni };
  if (povratni) return { vrsta: "povratni-klic", povratni };
  return sporocilo.trim() ? { vrsta: "sporocilo", povratni } : null;
}

/**
 * OSNUTEK za ukazno polje: lastnik ga uredi in poslje sam (nikoli samodejno). Besede klicatelja so nezaupan podatek, zato so ena vrstica
 * v navedku, ki ga ne morejo zakljuciti (» in « se zamenjata).
 */
export function osnutekKlica(v: { kdo: string; cas: string; sporocilo: string }, predloga: string): string {
  const cist = (b: string) => b.replace(/[»«]/g, '"').replace(/\s+/g, " ").trim();
  const glava = [cist(v.kdo).slice(0, 80), cist(v.cas).slice(0, 60)].filter(Boolean).join(", ").replace(/\.$/, "");
  const okvir = predloga.replace("{glava}", () => glava);
  const prostor = NAJVEC_OSNUTKA - okvir.length;
  const s = cist(v.sporocilo);
  return okvir.replace("{sporocilo}", () => (s.length > prostor ? `${s.slice(0, prostor - 1).trimEnd()}…` : s));
}
