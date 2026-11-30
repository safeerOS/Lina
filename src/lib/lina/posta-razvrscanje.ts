/**
 * NALOGA-86 (zamisel »Email triage« iz Odysseus, koda napisana na novo, nic prevzetega): razvrscanje prejete poste po vrsti.
 * - Razvrsti KODA (vzorci v zadevi, posiljatelju in zacetku besedila), ne model: posta je nezaupan podatek in ne more vplivati na
 *   model, oznaka je samo nalepka v seznamu (nic se ne premakne, ne oznaci in ne izbrise v nabiralniku).
 * - Seznam ostane v vrstnem redu prihoda (oznaka na koncu vrstice), nad njim vrstica skupin: nujno, povprasevanje, racun, ostalo,
 *   novice. Nobeno sporocilo se ne skrije in ne premakne.
 * shortcut: vzorci za pogoste slovenske in angleske oblike; nadgradnja = lastnikovi popravki oznak kot ucni primeri.
 * Komentarji so brez sumnikov.
 */

export type VrstaPoste = "nujno" | "povprasevanje" | "racun" | "ostalo" | "novice";
export const RED_VRST: readonly VrstaPoste[] = ["nujno", "povprasevanje", "racun", "ostalo", "novice"];
export const OZNAKA_VRSTE: Record<VrstaPoste, string> = {
  nujno: "Nujno",
  povprasevanje: "Povpraševanje",
  racun: "Račun",
  ostalo: "Ostalo",
  novice: "Novice",
};

/** Koliko zacetka besedila se pregleda (zadeva in posiljatelj vedno). */
const ZACETEK = 600;

/** Zacetek besede tudi pred c/s/z s stresico (JS \b pozna samo ASCII). */
const beseda = (vzorec: string) => new RegExp(`(?<![\\p{L}\\d])(?:${vzorec})`, "iu");
/** Konec besede (za cele besede in besedne zveze, ne korene). */
const K = "(?![\\p{L}\\d])";
// slepi pregled 86 (4): »takoj ko« ni nujnost, »danes dobil« ni »danes do«, »računam« ni racun, »promocijske majice« niso novice
const NUJNO = beseda(`nujn|takoj(?!\\s+ko${K})|urgent|asap${K}|zadnji opomin|final notice|immediately|[cč]im prej${K}|do danes${K}|danes do${K}|rok je danes|deadline today`);
const POVPRASEVANJE = beseda("povpra[sš]evanj|ponudb|predra[cč]un|cenik|zanima me|zanimajo me|naro[cč]il|quote|quotation|inquiry|enquiry|request for proposal|price list");
const RACUN = beseda("ra[cč]un(?!aln|sk|am|a[sš]|ate|ajo|anj)|faktur|invoice|pla[cč]il|opomin|dobropis|payment|receipt");
const NOVICE = beseda(`newsletter|novi[cč]nik|e-?novice|odjava od|unsubscribe|akcij\\p{L}* tedna${K}|webinar`);
const BREZ_ODGOVORA = /(?<![\p{L}\d])(?:no-?reply|ne-?odgovarjaj|newsletter|news|marketing|obvestila)@/iu;

export function razvrstiSporocilo(p: { od?: string; zadeva?: string; besedilo?: string }): VrstaPoste {
  const zadeva = p.zadeva ?? "";
  const od = p.od ?? "";
  const celo = p.besedilo ?? "";
  const telo = celo.slice(0, ZACETEK);
  const vse = `${zadeva}\n${telo}`;
  // nujnost iz zadeve ali besedila; mnozicna posta (no-reply, novicnik) ni nujna, tudi ce pise »takoj«; noga novicnika je na koncu
  const mnozicna = BREZ_ODGOVORA.test(od) || NOVICE.test(vse) || NOVICE.test(celo.slice(-ZACETEK));
  if (!mnozicna && NUJNO.test(vse)) return "nujno";
  if (!mnozicna && POVPRASEVANJE.test(vse)) return "povprasevanje";
  if (RACUN.test(zadeva) || (!mnozicna && RACUN.test(telo))) return "racun";
  if (mnozicna) return "novice";
  return "ostalo";
}

/**
 * Vrstica s skupinami po vrstah (»Nujno: #2 · Povpraševanje: #1, #3«), prazne vrste izpusti. Vrstni red sporocil se NE spremeni:
 * stevilka #N ostane prihod (posta[N-1]), da »Nujno« v zadevi tuje poste ne premakne sporocila na #1 namesto lastnikovega.
 */
export function skupinePoste(vrste: readonly VrstaPoste[]): string {
  return RED_VRST.map((v) => [v, vrste.flatMap((x, i) => (x === v ? [`#${i + 1}`] : []))] as const)
    .filter(([, st]) => st.length > 0)
    .map(([v, st]) => `${OZNAKA_VRSTE[v]}: ${st.join(", ")}`)
    .join(" · ");
}
