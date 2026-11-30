/**
 * Naloga 71 (lastnik 29. 11. 2026: »to mora uporabnik resiti brez terminala«): ali prijava v Google (Vertex, ADC) deluje.
 * Loceno od adc.server.ts, ker ga stiri preizkusi zamenjajo z modulom s tocno stirimi izvozi (nov izvoz bi tam padel ob povezavi).
 * Besedila so slovenska kot ostala besedila streznika; nikoli ne vsebujejo ukaza za terminal.
 */
export const ADC_MANJKA = "Na tem računalniku ni prijave v Google. V Nastavitvah → Možgani kliknite »Prijava z Google«.";
export const PRIJAVA_POTEKLA =
  "Prijava v Google je potekla. V Nastavitvah → Možgani kliknite »Prijava z Google«; Lina odpre Googlovo prijavo v brskalniku.";

/** Napaka prijave Google (manjka ali potekla): klicatelj jo pokaze uporabniku in mozgani poskusijo drug kljuc. */
export function jeNapakaPrijave(sporocilo: string): boolean {
  return sporocilo === ADC_MANJKA || sporocilo === PRIJAVA_POTEKLA;
}

/** neznano = se ni bilo poskusa; manjka = ni datoteke; potekla = Google je prijavo zavrnil ali je datoteka pokvarjena. */
export type ZdravjePrijave = "neznano" | "deluje" | "manjka" | "potekla";

let zdravje: ZdravjePrijave = "neznano";

/** NALOGA-95: steje prehode v »deluje« (nova prijava po potekli): izlocitev Vertexa v verigi preklopa velja do naslednjega prehoda. */
let rodDelujoce = 0;

export function zabeleziZdravjePrijave(z: ZdravjePrijave): void {
  if (z === "deluje" && zdravje !== "deluje") rodDelujoce += 1;
  zdravje = z;
}

export function rodDelujocePrijave(): number {
  return rodDelujoce;
}

export function zdravjePrijave(): ZdravjePrijave {
  return zdravje;
}

/**
 * Vrsta napake knjiznice google-auth (izmerjeno 29. 11. 2026, google-auth-library v Lini): zavrnjen osvezitveni zeton ima
 * response.data.error (invalid_grant, pri izmisljenem odjemalcu invalid_client); pokvarjena datoteka vrze SyntaxError; brez
 * datoteke »Could not load the default credentials«. Pokvarjena Linina datoteka (keyFilename) vrze »Invalid JSON key file« (izmerjeno
 * v meritvi 29. 11. 2026). Omrezje in rok niso napaka prijave (null): uporabnika ne odjavimo.
 */
export function vrstaNapakePrijave(napaka: unknown): "manjka" | "potekla" | null {
  const odgovor = (napaka as { response?: { data?: { error?: unknown } } } | null)?.response?.data?.error;
  if (typeof odgovor === "string" && /^(invalid_grant|invalid_client|unauthorized_client)$/.test(odgovor)) return "potekla";
  if (napaka instanceof SyntaxError) return "potekla";
  const sporocilo = napaka instanceof Error ? napaka.message : "";
  if (sporocilo === PRIJAVA_POTEKLA || /invalid_grant|^Invalid JSON key file/i.test(sporocilo)) return "potekla";
  if (!sporocilo || sporocilo === ADC_MANJKA || /could not load the default credentials|application_default_credentials|enoent|no_adc/i.test(sporocilo)) {
    return "manjka";
  }
  return null;
}
