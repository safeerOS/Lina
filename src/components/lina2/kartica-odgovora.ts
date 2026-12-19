/**
 * Kompaktna kartica odgovora na Domovu (pogovor.tsx). Lastnik 19. 12. 2026: ob napaki (mikrofon, potekla prijava) je kartica pokazala
 * prejsnjo izmenjavo, kot da je odgovor na novo vprasanje; ob napaki brez novega sporocila zato pokaze samo napako. Cista logika (kartica-odgovora.test.ts).
 */
export function vsebinaKartice(sporocila: ReadonlyArray<{ vloga: string; besedilo: string; cas?: string }>, napaka: string, odCasa = ""): { vprasanje: string | null; odgovor: string | null } {
  // napaka brez sporocila od zacetka dejanja (prepis ni uspel, odgovor ni prisel); po »Ustavi« pozni odgovor ostane viden
  if (napaka && !sporocila.some((s) => odCasa && (s.cas ?? "") >= odCasa)) return { vprasanje: null, odgovor: null };
  const zadnje = sporocila[sporocila.length - 1];
  const vprasanje = [...sporocila].reverse().find((s) => s.vloga === "lastnik");
  return { vprasanje: vprasanje?.besedilo ?? null, odgovor: zadnje?.vloga === "lina" ? zadnje.besedilo : null };
}
