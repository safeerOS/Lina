/** Naloga 78: vrstni red stopenj opazovanja racunalnika (isti kot STOPNJE_OPAZOVANJA v zaslon-naprave.server.ts). Cist modul za odjemalca. */
const RED = ["nikoli", "naloga", "obcasno", "sproti"] as const;

/**
 * Ali gre izbira na streznik brez zamika 700 ms: vsaka, ki ni visja od stopnje, potrjene s streznika (umik ali brez spremembe),
 * ter vedno »nikoli« in »naloga«. Zamik (in zavrzenje ob odhodu z zaslona) velja samo za dvig opazovanja.
 */
export function brezZamika(nov: string, potrjena: string): boolean {
  return nov === "nikoli" || nov === "naloga" || RED.indexOf(nov as (typeof RED)[number]) <= RED.indexOf(potrjena as (typeof RED)[number]);
}
