/**
 * Zanka prostorocnega poslusanja v pogovoru (pregled delte 20. 12. 2026): odlocitve, ki so bile prej raztresene po zaprtjih v
 * pogovor.tsx. Cista logika (zanka-poslusanja.test.ts); krogZanke in smePoslusatiNaprej ostaneta v lib/lina/zvok-mikrofon.ts.
 */
export type NacinPlosce = "pogovor" | "naloge";
export type StanjeMikrofona = "mirno" | "poslusam" | "prepisujem";

/** V nacinu Naloge je stolpec pogovora skrit: mikrofon se ne odpre (govor bi sel v pogovor, ki ga lastnik ne vidi). */
export function smeSnemati(nacin: NacinPlosce): boolean {
  return nacin !== "naloge";
}

/**
 * Prepis, ki se vrne, ko je pogovor ze skrit, se ne poslje: pocaka v vnosnem polju. Varnost (pregled delte 2, 20. 12. 2026): posnetek,
 * ki se je zacel BREZ KLIKA lastnika (zanka »Poslusaj neprekinjeno« ali prekinitev Lininega govora z glasom), se med cakajocim
 * potrditvenim vprasanjem prav tako ne poslje (»ja« druge osebe ali televizije bi potrdil dejanje): prepis gre v polje z obvestilom,
 * lastnik ga poslje sam ali uporabi gumba. Posnetek po kliku lastnika se poslje kot doslej.
 */
export function kamSPrepisom(nacin: NacinPlosce, posnetek?: { brezKlika: boolean; cakaPotrditev: boolean }): "poslji" | "polje" | "polje_potrditev" {
  if (!smeSnemati(nacin)) return "polje";
  return posnetek?.brezKlika && posnetek.cakaPotrditev ? "polje_potrditev" : "poslji";
}

/** Obvestilo ob prepisu: cakajoca potrditev, sicer zakaj je namesto oblaka prepisal racunalnik (napake ponudnika lastnik drugje ne bi videl). */
export function obvestiloPrepisa(kam: ReturnType<typeof kamSPrepisom>, oblak?: string): "mikZankaCakaPotrditev" | "mikPrepisRacunalnik" | null {
  return kam === "polje_potrditev" ? "mikZankaCakaPotrditev" : oblak ? "mikPrepisRacunalnik" : null;
}

/** Prepis v vnosno polje: osnutek, ki ga lastnik ze pise, ostane in prepis se doda za njim (nic se ne izgubi). */
export function dodajVPolje(prej: string, prepis: string): string {
  return prej.trim() ? `${prej.trimEnd()} ${prepis}` : prepis;
}

/** Klik mikrofona v doku: preklaplja; med prepisovanjem prejsnjega posnetka ne zacne novega. */
export function klikMikrofonaDoka(s: { snema: boolean; stanje: StanjeMikrofona }): "ustavi" | "zacni" | "nic" {
  if (s.snema) return "ustavi";
  return s.stanje === "mirno" ? "zacni" : "nic";
}

/** Samodejni posnetek brez govora: rocna ustavitev KONCA zanko; sicer velja krogZanke (izid podan). `napovej` = povej, da ne poslusa vec. */
export function poPraznemKrogu(rocno: boolean, krog: { naprej: boolean; prazniZapored: number }): { naprej: boolean; prazniZapored: number; napovej: boolean } {
  if (rocno) return { naprej: false, prazniZapored: 0, napovej: true };
  return { naprej: krog.naprej, prazniZapored: krog.prazniZapored, napovej: !krog.naprej };
}

/** Stari rec.onstop po await ne sme postaviti »mirno«, ce ze tece nov posnetek (snemanje.current !== null). */
export function smeNaMirno(tecePosnetek: boolean): boolean {
  return !tecePosnetek;
}

/** Zanka vedno z zaznavo govora: s stalnim pragom je govor vsak zvok nad njim in glasba zanke nikoli ne konca. */
export function zZaznavoGovora(zmanjsanjeHrupa: boolean, vZanki: boolean): boolean {
  return zmanjsanjeHrupa || vZanki;
}

/**
 * Takojsnji ukaz brez ostanka v posnetku (pregled delte 2, 20. 12. 2026): zanka poslusa naprej (prej je tiho ugasnila). Konca jo rocna
 * ustavitev ali neuspel ukaz (nov posnetek bi izbrisal njegovo napako), vedno z obvestilom. Takojsnji ukazi so samo ukazi zaslona
 * (lokalni-ukazi.ts); ukaza »nehaj poslusati« med njimi ni, odjemalec pa vrste ukaza ne izve (IzidUkaza).
 */
export function poTakojsnjemUkazu(s: { vZanki: boolean; rocno: boolean; uspeh: boolean }): "naprej" | "napovej" | "nic" {
  if (!s.vZanki) return "nic";
  return s.rocno || !s.uspeh ? "napovej" : "naprej";
}

/** Odgovor na glasovno sporocilo: ob skritem pogovoru (Naloge) se ne prebere na glas in ne odpre mikrofona (odgovor je prisel po preklopu). */
export function poGlasovnemOdgovoru(s: { glasovno: boolean; glasOn: boolean; nacin: NacinPlosce; odLine: boolean }): "izgovori" | "naprej" | "nic" {
  if (!s.glasovno || !smeSnemati(s.nacin)) return "nic";
  return s.glasOn && s.odLine ? "izgovori" : "naprej";
}

/**
 * Esc v plosci pogovora (pregled delte 3, 20. 12. 2026; vrstni red med deli strani: esc-ustavi.ts). En Esc naredi VSE nasteto: zavrze
 * posnetek brez klika lastnika ali cakajoci prepis takega posnetka (ne poslje ju), zavrze sporocilo v vrsti in ustavi odgovor (ta utisa
 * tudi govor) ali samo govor. Rocno narekovanje (klik lastnika) ostane. Krog 5: `brezKlika` je zanka IN prekinitev Lininega govora z
 * glasom, `mikrofon` je zaklep mikrofona (od odpiranja do konca posnetka), zato Esc ujame tudi posnetek, ki se sele odpira.
 */
export type KorakEsc = "posnetek" | "prepis" | "vrsta" | "odgovor" | "govor";
export function korakiEsc(s: { brezKlika: boolean; mikrofon: boolean; prepisujeBrezKlika: boolean; caka: boolean; vVrsti: boolean }): KorakEsc[] {
  const koraki: KorakEsc[] = [];
  if (s.brezKlika && s.mikrofon) koraki.push("posnetek");
  else if (s.prepisujeBrezKlika) koraki.push("prepis");
  if (s.vVrsti) koraki.push("vrsta");
  koraki.push(s.caka ? "odgovor" : "govor");
  return koraki;
}

export type DejanjaEsc = { koncajZanko: () => void; zavrziPosnetek: () => void; zavrziPrepis: () => void; zavrziVrsto: () => void; ustaviOdgovor: () => void; utisaj: () => void };
/** Esc v plosci pogovora: zanka poslusanja se VEDNO konca (tudi ko odgovor se pride), nato koraki iz korakiEsc. Dejanja poda pogovor.tsx. */
export function izvediEsc(s: Parameters<typeof korakiEsc>[0], d: DejanjaEsc): void {
  d.koncajZanko();
  const dejanje = { posnetek: d.zavrziPosnetek, prepis: d.zavrziPrepis, vrsta: d.zavrziVrsto, odgovor: d.ustaviOdgovor, govor: d.utisaj };
  for (const korak of korakiEsc(s)) dejanje[korak]();
}
