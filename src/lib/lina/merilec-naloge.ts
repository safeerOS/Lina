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

export function vrsticaMerilca(s: StanjeMerilca, meje: MejeMerilca): string {
  const korak = `${Math.floor(st(s.korak))}${meje.najvecKorakov > 0 ? `/${meje.najvecKorakov}` : ""}`;
  // 4 znaki = 1 žeton, kot ocenaZetonov v orkestrator.ts
  const kontekst = kratko(Math.ceil(st(s.znakovKonteksta) / 4));
  return `[merilec] korak ${korak} · kontekst ≈${kontekst} žetonov · poraba ${kratko(st(s.vhod) + st(s.izhod))}/${kratko(st(meje.najvecZetonov))} žetonov · čas ${min(s.casMs)} min/${min(meje.rokMs)} min`;
}
