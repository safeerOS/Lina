/**
 * Meja trajnih pravil iz popravkov lastnika (Harness², google-research/harness2 Apache-2.0, tree.py always_on_max; samo zamisel,
 * koda ni prevzeta): potrjena pravila gredo v VSAKO sporocilo asistentke, zato skupaj najvec NAJVEC_ZNAKOV_TRAJNIH_PRAVIL znakov
 * (prej do 50 x 300 = 15 000). Nad mejo gredo najnovejsa; izpadla so nasteta in jih lastnik vidi na kartici (nobeno ne izpade tiho).
 * Uporablja jo ucenje-popravkov.ts (oblikujTrajnaPravila, pravilaZunajNavodila).
 */
export const NAJVEC_ZNAKOV_TRAJNIH_PRAVIL = 4000;

/** Pravila v vrstnem redu shranjevanja (najnovejse zadnje). Vrne pravila za navodilo (izvirni vrstni red) in id izpadlih. */
export function izberiTrajnaPravila<P extends { id: string; besedilo: string }>(pravila: readonly P[]): { vNavodilu: P[]; izpadla: string[] } {
  let ostane = NAJVEC_ZNAKOV_TRAJNIH_PRAVIL;
  const vzeta = new Set<P>();
  for (let i = pravila.length - 1; i >= 0; i--) {
    const p = pravila[i]!;
    if (p.besedilo.length <= ostane) {
      vzeta.add(p);
      ostane -= p.besedilo.length;
    }
  }
  return { vNavodilu: pravila.filter((p) => vzeta.has(p)), izpadla: pravila.filter((p) => !vzeta.has(p)).map((p) => p.id) };
}
