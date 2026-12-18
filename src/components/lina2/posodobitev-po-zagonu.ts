import type { StanjePosodobitve } from "@/lib/lina/posodobitev.server.ts";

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
