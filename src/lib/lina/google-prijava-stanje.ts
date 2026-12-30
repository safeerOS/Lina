/**
 * Naloga 71 (lastnik 29. 11. 2026: »to mora uporabnik resiti brez terminala«): ali prijava v Google (Vertex, ADC) deluje.
 * Loceno od adc.server.ts, ker ga stiri preizkusi zamenjajo z modulom s tocno stirimi izvozi (nov izvoz bi tam padel ob povezavi).
 * Besedila so slovenska kot ostala besedila streznika; nikoli ne vsebujejo ukaza za terminal.
 */
export const ADC_MANJKA = "Na tem računalniku ni prijave v Google. V Nastavitvah → Možgani kliknite »Prijava z Google«.";
export const PRIJAVA_POTEKLA =
  "Prijava v Google je potekla. V Nastavitvah → Možgani kliknite »Prijava z Google«; Lina odpre Googlovo prijavo v brskalniku.";
/** Lastnik 27. 12. 2026: racunalnik brez lastne prijave dela s prijavo, prejeto s telefona; ko jo Google zavrne, se obnovi na telefonu. */
export const PRIJAVA_TELEFONA_POTEKLA =
  "Prijava v Google, prejeta s telefona, je potekla. Na telefonu se v Lini pri možganih Google Cloud znova prijavite v Google; ali v Nastavitvah → Možgani na tem računalniku kliknite »Prijava z Google«.";

/** Napaka prijave Google (manjka ali potekla): klicatelj jo pokaze uporabniku in mozgani poskusijo drug kljuc. */
export function jeNapakaPrijave(sporocilo: string): boolean {
  return sporocilo === ADC_MANJKA || sporocilo === PRIJAVA_POTEKLA || sporocilo === PRIJAVA_TELEFONA_POTEKLA;
}

/**
 * Ali Domov pokaze napako prijave (kartica in obvestilo, en pogoj za oba). Z odlocitvijo »Googla ne uporabljam« (lastnik 14. 12. 2026)
 * potekla ali manjkajoca prijava ni napaka; do 27. 12. 2026 je to uposteval samo seznam povezav, kartica pa ne.
 */
export function googleTezava(s: { preverba: string; zdravje: ZdravjePrijave; neUporabljam?: boolean }): boolean {
  return !s.neUporabljam && s.preverba !== "deluje" && (s.zdravje === "potekla" || s.zdravje === "manjka");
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
 * Trajna prijava (lastnik 26. 12. 2026): zadnji zetoni racuna storitve, samo v pomnilniku. Racun ima le vlogo Vertex AI User, ta pa nima
 * pravice serviceusage.services.use: z glavo x-goog-user-project bi Google klic zavrnil. Vezano na zeton in ne na skupno stanje, da
 * klic, ki je zeton dobil tik pred preklopom prijave, dobi svojo glavo.
 */
let zetoniStoritve: string[] = [];
/** Po vrsti klica: zeton storitve, ki ga je Google zavrnil, in uporabnikov, ki je namesto njega uspel. */
export type VrstaKlica = "govor" | "slika" | "video";
let namesto: Partial<Record<VrstaKlica, { storitev: string; uporabnik: string }>> = {};
/**
 * Zakaj trajna prijava ni v rabi in Lina dela z obicajno: zavrnjen = Google kljuca ne sprejme (preklican, izbrisan); dostop = zeton izda,
 * klica Vertex pa ne dovoli vec (odvzeta vloga, izklopljen vmesnik, placevanje).
 */
let zavrnjena: "zavrnjen" | "dostop" | null = null;
let zavrnjenaOd = 0;
/** Vloga se lahko vrne (skrbnik, placevanje): Lina ob odvzetem dostopu trajno prijavo spet poskusi najvec enkrat v tem casu. */
const ODMOR_PONOVNEGA_POSKUSA_MS = 30 * 60_000;

export function zabeleziZetonStoritve(zeton: string): void {
  // preverba dobi isti zeton veckrat: ponovitev ne sme izriniti zetona, ki je v rabi
  zetoniStoritve = [zeton, ...zetoniStoritve.filter((z) => z !== zeton)].slice(0, 4);
}
export function zabeleziTrajnoZavrnjeno(z: typeof zavrnjena): void {
  zavrnjena = z;
  zavrnjenaOd = Date.now();
}
/** Dostop je odvzet in ponoven poskus se ni na vrsti: klici gredo z obicajno prijavo. */
export const brezDostopa = (): boolean => zavrnjena === "dostop" && Date.now() - zavrnjenaOd < ODMOR_PONOVNEGA_POSKUSA_MS;
export function trajnaZavrnjena(): typeof zavrnjena {
  return zavrnjena;
}
export const jeZetonStoritve = (zeton: string): boolean => zetoniStoritve.includes(zeton);
/** Odgovor Vertex na klic s tem zetonom; true = trajni prijavi je dostop pravkar odvzet, zeton je treba pozabiti. */
export function zabeleziOdgovorVertexa(zeton: string, status: number): boolean {
  if (!jeZetonStoritve(zeton)) return false;
  if (status === 403) zabeleziTrajnoZavrnjeno("dostop");
  else if (status === 200 && zavrnjena === "dostop") zavrnjena = null;
  return status === 403;
}
export function zetonNamesto(vrsta: VrstaKlica, zeton: string): string | null {
  const par = namesto[vrsta];
  return par?.storitev === zeton ? par.uporabnik : null;
}
export function zabeleziNamesto(vrsta: VrstaKlica, storitev: string, uporabnik: string): void {
  namesto[vrsta] = { storitev, uporabnik };
}
export function pozabiNamesto(): void {
  namesto = {};
}
export function pozabiTrajnoStanje(): void {
  zetoniStoritve = [];
  pozabiNamesto();
  zavrnjena = null;
}

/** Glava projekta za kvoto in obracun: samo pri uporabnikovi prijavi; racun storitve ima kvoto ze v svojem projektu. */
export function glavaProjekta(projekt: string, zeton: string): Record<string, string> {
  return jeZetonStoritve(zeton) ? {} : { "x-goog-user-project": projekt };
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
  if (sporocilo === PRIJAVA_POTEKLA || sporocilo === PRIJAVA_TELEFONA_POTEKLA || /invalid_grant|^Invalid JSON key file/i.test(sporocilo)) return "potekla";
  if (!sporocilo || sporocilo === ADC_MANJKA || /could not load the default credentials|application_default_credentials|enoent|no_adc/i.test(sporocilo)) {
    return "manjka";
  }
  return null;
}
