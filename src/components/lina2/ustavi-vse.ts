/**
 * L2a: ustavitev iz lupine (bliznjica, pladenj). »Ustavi vse« ustavi samostojna opravila in agente, tek klica modela v zanki pa prekine
 * samo ukaz zanki; zato oba, hkrati in vsak s svojim izidom (napaka enega ne prepreci drugega).
 */
export async function ustaviOboje(zanka: () => Promise<unknown>, vse: () => Promise<{ ustavljeno: boolean }>): Promise<{ zanka: boolean; vse: boolean }> {
  const [z, v] = await Promise.allSettled([(async () => zanka())(), (async () => vse())()]);
  return { zanka: z.status === "fulfilled", vse: v.status === "fulfilled" && v.value?.ustavljeno === true };
}
