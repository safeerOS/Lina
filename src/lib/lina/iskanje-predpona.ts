/**
 * Krajsanje besede poizvedbe za FTS5 (NALOGA-48). FTS5 isce po predponi ("beseda"*), zato daljsa oblika v vprasanju
 * (»zobozdravniku«) ne najde krajse v zapisu (»zobozdravnik«). Skrajsana predpona ujame sklone in izpeljanke.
 * Vir: Ram in sod. 2023 (In-Context RALM, arXiv 2302.00083, razd. 5): leksikalno iskanje (BM25) je dober osnovni priklic za
 * vstavljanje v vhod modela; izboljsamo poizvedbo, ne modela. Meritev: sklop-0213/POROCILO-48.md razdelek 4 (40 slovenskih
 * poizvedb, zadetek med prvimi 3: 28/40 -> 34/40; dolzine 4/6/7 dajo 33/34/33).
 * shortcut: groba predpona namesto slovenskega krnilnika; na velikem spominu lahko doda lazne zadetke - ponovna meritev pri >300 zapisih.
 */
export const DOLZINA_PREDPONE = 5;

export function predponaIskanja(beseda: string): string {
  if (/\p{N}/u.test(beseda)) return beseda; // stevilke (telefon, znesek, ID) ostanejo cele (slepi pregled N48)
  const znaki = Array.from(beseda);
  return znaki.length > DOLZINA_PREDPONE ? znaki.slice(0, DOLZINA_PREDPONE).join("") : beseda;
}
