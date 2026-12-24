/**
 * Vrsta enega cakajocega sporocila (pregled 20. 12. 2026): sporocilo iz ukazne vrstice ali prepisa govora, poslano med Lininim
 * odgovorom, ne izgine, ampak pocaka; novo zamenja prejsnje. Cista logika (vrsta-sporocila.test.ts); stanje drzi pogovor.tsx.
 */
import { jeUkazUstavi } from "./ukaz-ustavi.ts";

/** zadrzano = ne poslje se vec samo (samo z gumbom »Poslji zdaj«): potrditev caka, prejsnje ni uspelo, je vrsto prevzela druga plosca ali na sporocilo samo ni bilo odgovora (napaka) */
export type RazlogZadrzanja = "potrditev" | "neuspelo" | "prenos" | "napaka";
export type VVrsti = { besedilo: string; glasovno: boolean; zadrzano?: RazlogZadrzanja };

/** nic = prazno, ni prevzeto; poslji = takoj (tudi »ustavi« med odgovorom); vrsta = pocaka na konec odgovora. */
export function kamSSporocilom(besedilo: string, zasedeno: boolean): "nic" | "poslji" | "vrsta" {
  const b = besedilo.trim();
  if (!b) return "nic";
  return zasedeno && !jeUkazUstavi(b) ? "vrsta" : "poslji";
}

/**
 * Kaj z vrsto zdaj (pregled delte 20. 12. 2026). Poslje se SAMO po uspesnem odgovoru, ki se ne konca z vprasanjem za potrditev:
 * cakajoci »da« bi sicer potrdil vprasanje, ki ga lastnik se ni videl, po neuspehu pa bi posiljanje pobrisalo napako in ponudbe.
 * cakaj = odgovor (ali prekinjen klic) se tece, ali je sporocilo ze zadrzano.
 */
export function korakVrste(
  vrsta: VVrsti | null,
  s: { caka: boolean; vOzadju: boolean; tujeDelo: boolean; cakaNate: boolean; neuspelo: boolean },
): { kaj: "cakaj" } | { kaj: "poslji"; sporocilo: VVrsti } | { kaj: "zadrzi"; razlog: RazlogZadrzanja } {
  if (!vrsta || vrsta.zadrzano || s.caka || s.vOzadju) return { kaj: "cakaj" };
  // odgovor prejsnje plosce se tece: ko konca, zgodovina (in z njo »caka potrditev«) te plosce se ni sveza
  if (s.tujeDelo) return { kaj: "zadrzi", razlog: "prenos" };
  if (s.neuspelo) return { kaj: "zadrzi", razlog: "neuspelo" };
  if (s.cakaNate) return { kaj: "zadrzi", razlog: "potrditev" };
  return { kaj: "poslji", sporocilo: vrsta };
}

// Vrsta zivi zunaj plosce: Domov in Pogovor sta locena primerka AsistentPanel, »Odpri pogovor« med odgovorom je vrsto prej tiho izgubil.
// Pise se samo v brskalniku (ucinki in kliki), zato streznik vedno vidi null.
let shranjena: VVrsti | null = null;
export function shraniVrsto(v: VVrsti | null): void {
  shranjena = v;
}
/** Nova plosca dobi vrsto ZADRZANO: ne ve, ali klic prejsnje plosce se tece, in njena zgodovina se ni sveza. */
export function obnoviVrsto(): VVrsti | null {
  return shranjena ? { ...shranjena, zadrzano: shranjena.zadrzano ?? "prenos" } : null;
}

/** Nova plosca ob odprtju isce osnutek odgovora prejsnje plosce; dokler Lina ni izpisala znaka, ga ni. Ponavljaj z mejo (~10 s). */
export const NAJVEC_POSKUSOV_OSNUTKA = 33;
export function ponoviIskanjeOsnutka(s: { poskusov: number; zgodovinaNalozena: boolean; zadnjaVloga: string | undefined }): boolean {
  if (s.poskusov >= NAJVEC_POSKUSOV_OSNUTKA) return false;
  return !s.zgodovinaNalozena || s.zadnjaVloga === "lastnik";
}
