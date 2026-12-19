// S7: oznaka »lokalno/svetovalec« in delez lokalnih odgovorov (cilj lastnika: 90 % nalog brez oblaka). Lokalni = ponudnik custom (lasten streznik, Basalt).
export type VrstaMozganov = "lokalno" | "svetovalec";

export const vrstaMozganov = (ponudnik: unknown): VrstaMozganov => (ponudnik === "custom" ? "lokalno" : "svetovalec");

/** Delez odgovorov Line z znanimi mozgani, ki jih je dal lokalni model; sporocila brez oznake (ni nacrta) se ne stejejo. */
export function delezLokalnih(sporocila: ReadonlyArray<{ vloga?: unknown; mozgani?: unknown }>): { lokalno: number; skupaj: number; delez: number | null } {
  let lokalno = 0;
  let skupaj = 0;
  for (const s of sporocila) {
    if (s.vloga !== "lina" || !s.mozgani || typeof s.mozgani !== "object") continue;
    skupaj += 1;
    if (vrstaMozganov((s.mozgani as { ponudnik?: unknown }).ponudnik) === "lokalno") lokalno += 1;
  }
  return { lokalno, skupaj, delez: skupaj ? lokalno / skupaj : null };
}
