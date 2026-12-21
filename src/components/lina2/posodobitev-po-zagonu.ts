import type { Beseda } from "@/lib/lina/besedila.ts";
import type { RazlogCakanja, StanjePosodobitve } from "@/lib/lina/posodobitev.server.ts";

/** U1: zakaj pripravljena posodobitev caka (Domov in Nastavitve). */
export const BESEDA_CAKANJA: Record<RazlogCakanja, Beseda> = { klic: "posCakaKlic", naloga: "posCakaNaloga", pogovor: "posCakaPogovor", neznano: "posCakaNeznano" };

/**
 * Stanje oblacka po kliku »posodobi« (lastnik 18. 12. 2026: oblacek je ostal pri »zagnana«, ceprav je bila nova Lina ze
 * namescena). namescena = dpkg-query na strezniku vrne ciljno razlicico; napaka = skripta je PO kliku zapisala neuspeh.
 */
export function stanjePoZagonu(s: StanjePosodobitve, cilj: string, zacetekMs: number): "zacela" | "namescena" | "napaka" {
  if (s.naVoljo && s.namescena === cilj) return "namescena";
  const i = s.zadnjiIzid;
  if (i && !i.ok && Date.parse(i.cas) >= zacetekMs) return "napaka";
  return "zacela";
}
