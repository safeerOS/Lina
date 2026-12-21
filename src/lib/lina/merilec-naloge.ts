/**
 * Merilec naloge: ena vrstica, ki jo model vidi po vsakem obratu (korak, velikost konteksta, poraba, čas), da sam
 * odloča, koliko si še lahko privošči. Ideja: microsoft/FreeHand (MIT), prebrano 8. 12. 2026; koda lastna.
 * shortcut: brez cene v denarju (Lina nima cenika po modelih); dodaj, ko bo cenik.
 */
export type StanjeMerilca = { korak: number; znakovKonteksta: number; vhod: number; izhod: number; casMs: number };
export type MejeMerilca = { najvecKorakov: number; najvecZetonov: number; rokMs: number };

const st = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
/** 48100 -> "48,1K", 400000 -> "400K", 100 -> "100" */
const kratko = (n: number) => (n < 1000 ? String(Math.round(n)) : `${(Math.round(n / 100) / 10).toString().replace(".", ",")}K`);
const min = (ms: number) => Math.floor(st(ms) / 60_000);

/** Meja 0 = brez meje: se ne izpise (T-10: model je nalogo brez stropa koncal zaradi izpisane meje, ki ne velja). */
export function vrsticaMerilca(s: StanjeMerilca, meje: MejeMerilca): string {
  const korak = `${Math.floor(st(s.korak))}${meje.najvecKorakov > 0 ? `/${meje.najvecKorakov}` : ""}`;
  // 4 znaki = 1 žeton, kot ocenaZetonov v orkestrator.ts
  const kontekst = kratko(Math.ceil(st(s.znakovKonteksta) / 4));
  const poraba = `${kratko(st(s.vhod) + st(s.izhod))}${meje.najvecZetonov > 0 ? `/${kratko(meje.najvecZetonov)}` : ""}`;
  const cas = `${min(s.casMs)} min${meje.rokMs > 0 ? `/${min(meje.rokMs)} min` : ""}`;
  const brezMeje = meje.najvecZetonov > 0 || meje.rokMs > 0 ? "" : " · brez meje: ne končaj zaradi porabe";
  return `[merilec] korak ${korak} · kontekst ≈${kontekst} žetonov · poraba ${poraba} žetonov · čas ${cas}${brezMeje}`;
}

/** Od tega koraka naprej model ob merilcu znova vidi cilj (ucno gradivo »AI Agents Complete Notes«, prebrano 17. 12. 2026: izgubljen cilj). */
export const KORAK_OPOMNIKA_CILJA = 5;
/** Od dolgega cilja ostaneta zacetek in konec: lastnikov popravek koncane naloge je pripet na konec. */
export function opomnikCilja(korak: number, cilj: string): string {
  if (korak < KORAK_OPOMNIKA_CILJA) return "";
  const c = cilj.replace(/\s+/g, " ").trim();
  return c ? `\n[zacetni cilj naloge; veljajo tudi poznejsi popravki lastnika] ${c.length > 500 ? `${c.slice(0, 250)} … ${c.slice(-250)}` : c}` : "";
}
