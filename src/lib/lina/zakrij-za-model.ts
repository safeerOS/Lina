/**
 * Dve pomozni vrednosti, ki ju rabita orkestrator in svetovalec-vodja. V svoji datoteki sta zato, da svetovalec (dosegljiv s poti
 * klica tajnice prek zapiskov) ne uvaza orkestratorja: preizkus »4.4 pot tajnice« v kanal-claude.test.ts to prepoveduje.
 * Prestavljeno iz orkestrator.ts brez spremembe vedenja (20. 12. 2026); orkestrator.ts ju izvaza naprej.
 */
import type { SporociloOrodja } from "./providers.ts";
import { zakrijZaPosiljanje } from "./varovala-agentov.ts";

/** Orodje, s katerim model poisce in nalozi definicije orodij zunaj jedra (vitki nacin). */
export const IME_ISKANJA_ORODIJ = "poisci_orodja";

/**
 * Naloga 41: vhod modela v oblaku med nalogo (lastnika ni na poti) - skrivnosti v besedilih in izidih se zakrijejo (ne ustavijo).
 * Poti ostanejo (model jih potrebuje za naslednji klic); argumenti klicev so modelov lasten izhod.
 */
export function zakrijZaModel(sporocila: ReadonlyArray<SporociloOrodja>): SporociloOrodja[] {
  const z = (b: string) => zakrijZaPosiljanje(b).besedilo;
  return sporocila.map((x) =>
    x.vloga === "uporabnik" ? { ...x, besedilo: z(x.besedilo) }
      : x.vloga === "asistent" ? (x.besedilo === undefined ? x : { ...x, besedilo: z(x.besedilo) })
        : typeof x.rezultat === "string" ? { ...x, rezultat: z(x.rezultat) } : x);
}
