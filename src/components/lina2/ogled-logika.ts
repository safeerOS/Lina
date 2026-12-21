/** Ogled Lininega zaslona: cista logika takta (L4) in izbire tocke (L1). Komentarji brez sumnikov. */
const HITRO_MS = 500;
const POCASI_MS = 1500;
/** Po toliko zaporednih enakih slikah ogled upocasni. */
const MIRNIH = 3;
/** Cas do naslednjega posnetka; vsaj 2x trajanje prejsnjega, da pocasen zajem racunalnika ne zasede. */
export const zamikOgleda = (enakih: number, trajanjeMs: number): number => Math.max(enakih >= MIRNIH ? POCASI_MS : HITRO_MS, 2 * trajanjeMs);

export type Tocka = { x: number; y: number };
type Velikost = { w: number; h: number };
const omeji = (v: number, n: number) => Math.min(Math.max(v, 0), n - 1);

/** Klik (koordinate okna brskalnika) na sliki v tocko na Lininem zaslonu; slika je zajem celega zaslona 1:1. Zunaj slike = null. */
export function naTocko(klik: Tocka, slika: { left: number; top: number; width: number; height: number }, zaslon: Velikost): Tocka | null {
  const fx = (klik.x - slika.left) / slika.width;
  const fy = (klik.y - slika.top) / slika.height;
  if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return null;
  return { x: omeji(Math.floor(fx * zaslon.w), zaslon.w), y: omeji(Math.floor(fy * zaslon.h), zaslon.h) };
}

/** Puscice premaknejo tocko za 20 px, s Shift za 1 px; druge tipke = null. */
export function premakniTocko(tipka: string, natancno: boolean, t: Tocka, zaslon: Velikost): Tocka | null {
  const k = natancno ? 1 : 20;
  const d = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] }[tipka];
  return d ? { x: omeji(t.x + d[0]!, zaslon.w), y: omeji(t.y + d[1]!, zaslon.h) } : null;
}
