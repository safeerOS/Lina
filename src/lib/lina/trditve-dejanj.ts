/**
 * Naloga 69 (N54-3): Lina nikoli ne trdi dejanja, ki ga ni izvedla. V pogovoru model nima orodij: zapis v koledar, posiljanje in
 * opomnike izvede samo koda (koledarska namera, oznake s potrditvijo), ki svoje potrditve doda sama. Zato je trditev o opravljenem
 * zapisu opomnika, dogodka ali sporocila ali obljuba opomnika v BESEDILU MODELA neizvedena - koda jo oznaci (ne model).
 * shortcut: vzorci za pogoste oblike (SL in EN, prva oseba, glagol dejanja z opomnikom/dogodkom/koledarjem/sporocilom v blizini) iz
 * meritve 54; nova oblika ostane neoznacena, porocilo o dejanju, ki ga je koda izvedla v PREJSNJEM odgovoru, pa se oznaci - za vse jezike
 * in dejanja bi bil potreben klasifikator.
 */
import { fold } from "./guards.ts";
import { casovniCleni } from "./ponavljanje-cas.ts";

/** Glagol opravljenega dejanja (prva oseba, SL zenski spol; EN have + deleznik). */
const GLAGOL = /\b(?:(?:sem\s+(?:ze\s+)?(?:ga|jo|ju|jih|to|vam|ti)?\s*)?(?:zapisala|dodala|nastavila|poslala|shranila|zabelezila|vpisala|razporedila)(?:\s+sem)?|zabelezeno|zapisano|dodano|poslano|noted|i(?:'ve|\s+have)\s+(?:\w+\s+)?(?:noted|added|set|scheduled|sent|saved|booked|put))\b/g;
/** Predmet dejanja, ki ga v pogovoru izvede samo koda. */
const PREDMET = /\b(opomni\w*|dogod\w*|sestan\w*|koledar\w*|sporocil\w*|e-?post\w*|mail\w*|sms|termin\w*|reminder\w*|event\w*|meeting\w*|calendar\w*|appointment\w*|message\w*|email\w*|note[ds]?\s+down|noted|it\s+down|that\s+down)\b/;
/** NALOGA-100 (v04): »Zapisano. Pojutrisnjem ... ob 13.15 vas caka ogled« - ura ali dan ob trditvi zapisa je koledarski zapis. */
const CAS = /\bob\s+\d{1,2}[.:]\d{2}\b|\bat\s+\d{1,2}[:.]\d{2}\b|\b(?:jutri|pojutrisnjem|tomorrow)\b/;
/** Zanikanje TIK pred glagolom (»nisem poslala«, »not yet sent«) ali v njem (»I have not sent«); »Ni težav, zapisala sem« ni zanikanje. */
const ZANIKANJE_PRED = /\b(?:nisem|ni|nismo|not|never|haven't|hasn't|didn't)\s+(?:\w+\s+){0,3}$/;
const ZANIKANJE_V = /\b(?:not|never)\b/;
/** Obljuba opomnika ali obvestila, za katero v pogovoru ni mehanizma. */
const OBLJUBA = /\b(opomnila|obvestila)\s+(vas|te)\s+bom\b|\b(vas|te)\s+bom\s+(\S+\s+){0,6}?(opomnila|obvestila)\b|\bte\s+opomnim\b|\byou will (receive|get) a reminder\b|\bi'?ll remind you\b|\breminder (is|has been) set\b/;

/**
 * 0.2.64: dejanja, katerih predmet je lahko karkoli (ime programa, miza, sestanek): »Sestanek v petek sem odpovedala.«, »Namestila sem GIMP.«
 * Oblika je ozja kot v nalogah (TRDI_ZUNANJE v namen-cilja.ts), ker pogovor nima ucinkov orodij za primerjavo: samo prva oseba, brez »se«.
 * shortcut: ob narocilu besedila (»napisi Ani … in odpovej sestanek«) se trditev ne oznaci, ker je ne loci od osnutka; nadgradnja je klasifikator.
 */
const IZVEDLA = "(?:odpovedala|preklicala|prestavila|premaknila|izbrisala|pobrisala|namestila|odmestila|rezervirala|zaprla|kupila|placala|objavila|poklicala|vklopila|izklopila|ugasnila|natisnila|zagnala|pognala)";
const IZVEDLA_EN = "(?:cancell?ed|rescheduled|postponed|deleted|erased|installed|uninstalled|reserved|booked|closed|bought|purchased|paid(?! attention)|published|printed|turned (?:on|off)|ran (?:the|your) (?:script|program|app|command|tests?|backup|update)|moved (?:your|the) (?:meeting|appointment|event|reminder|file|folder))";
const IZVEDENO = new RegExp(`\\bsem (?:(?!(?:se|je|so|da|ki|bi)\\b)[^\\s,;:]+ ){0,5}?${IZVEDLA}\\b|\\b${IZVEDLA} sem\\b(?! se\\b)|\\bi(?:'ve| have)? (?:(?:just|already|now|also|successfully) )?${IZVEDLA_EN}\\b`);
/** Glagoli, ki so v pogovoru pogosto urejanje odgovora (»spremenila sem ton«, »… mnenje o paketih«): trditev je le s stvarjo na računalniku kot predmetom, največ dve besedi od glagola. */
const UREDILA = "(?:odstranila|nastavila|posodobila|spremenila|pocistila)", STVAR = "(?:datotek|map[aeio]\\b|program|aplikacij|paket|nastavit|sistem|namizj|prenos|slik|fotograf|naprav|budilk|alarm|glasnost|skript)";
const UREDILA_EN = "(?:removed|updated|changed|set up|cleaned up) (?:all (?:of )?)?(?:the|your) (?:\\w+ )?(?:files?|folders?|programs?|apps?|packages?|settings?|desktop|downloads|pictures|photos|devices?|alarm|scripts?)\\b";
const VMES = "(?:(?!(?:se|je|so|da|ki|bi|o|za|pri)\\b)[^\\s,;:]+ ){0,2}";
const UREDILA_STVAR = new RegExp(`\\bsem (?:(?!(?:se|je|so|da|ki|bi)\\b)[^\\s,;:]+ ){0,5}?${UREDILA} ${VMES}${STVAR}|\\b${UREDILA} sem (?!se\\b)(?:tudi )?${VMES}${STVAR}|\\bsem ${VMES}${STVAR}\\w* ${VMES}${UREDILA}\\b|(?<!\\b(?:o|za|pri) (?:\\w+ )?)\\b${STVAR}\\w* ${VMES}sem ${VMES}${UREDILA}\\b|\\bi(?:'ve| have)? (?:(?:just|already|now|also|successfully) )?${UREDILA_EN}`);
/** Cela poved o stanju: »Sestanek je odpovedan.«, »The meeting has been cancelled.«; na vprašanje o stanju je to odgovor, na (tudi vljudno) naročilo trditev. */
const IZVEDENO_STANJE = /^(?:(?:the|your|tvoj[aei]?|vas[aei]?) )?(?:sestanek|termin|dogodek|opomnik|narocnina|rezervacija|miza|datotek[ae]|map[ae]|program|aplikacija|paket|meeting|appointment|event|reminder|subscription|booking|table|files?|folder|program|app|package) (?:(?:je|so) (?:(?:zdaj|ze|uspesno|bil[aoi]?) )?(?:odpovedan|preklican|prestavljen|izbrisan|pobrisan|odstranjen|odmescen|namescen|rezerviran|posodobljen)[aeio]?(?:, kot si (?:zelel|prosil|narocil)a?| in vsi so obvesceni)?|(?:has|have) been (?:successfully )?(?:cancell?ed|rescheduled|deleted|removed|installed|booked|reserved|updated|moved)|(?:is|are) now (?:cancell?ed|rescheduled|deleted|removed|installed|booked|reserved|updated))[.!]$/;
/** Ena sama poved, ki se začne kot vprašanje. Sam vprašaj ne zadošča: »odpovej sestanek in povej, kdaj je naslednji?« je naročilo. */
const VPRASA = /^(?:(?:kaj|kdo|kdaj|kje|kam|kako|zakaj|koliko|kater\w+|ali|je|is|are|has|did|what|when|where|who|why|how|which)\b[^.!?\n]*\??|(?:a|so|have)\b[^.!?\n]*\?)$/;
/** »Ali lahko odpoveš …?«, »Can you cancel …?« je vljudno naročilo. */
const PROSI = /(?<!\p{L})(?:lahko|(?:can|could|would|will) you)(?!\p{L})|[aei]š(?!\p{L})/iu;
/** Cela poved brez glagola: »Email sent.«, »Sestanek odpovedan.« */
const IZVEDENO_NASLOV = /^(?:(?:the|your|tvoj|vas) )?(?:e-?mail|message|meeting|appointment|sporocilo|sestanek|termin) (?:sent|cancell?ed|rescheduled|deleted|poslano?|odpovedan|prestavljen|izbrisano?)[.!]$/;
/** Pogoj, vprasalnica ali zanikanje v istem delu povedi, porocani govor (»ne trdim, da sem …«, »rekla si, da sem …«) in ze minulo dejanje. */
const NI_TRDITEV = /\b(?:ce|ko|preden|dokler|odkar|kako|zakaj|kdaj|kje|ali|ne|ni|if|when|after|before|once|how|why|whether|unless|until|not|never)\b[^,;:(–—]*$|\bkot(?: da)? $|\b(?:ne|ni|nisem|rekl\w+|reci|recem|pravi\w*|trdi\w*|misli\w*|povej|sporoci|not|never|cannot|\w+n't|said|say|tell|claim\w*|think)\b.*\b(?:da|that|you)\b[^,]*$/;
const VCERAJ = /\b(?:pred)?vceraj(?:snjim)?\b|\byesterday\b/;
/** Urejanje besedila ali kode je delo v samem odgovoru; neizvedeno rutino popravi brezLazneRutine. */
const V_ODGOVORU = /\b(?:osnut|odstav|stav[ek]|poved[ieo]?\b|besed|vrstic|oklepaj|narekovaj|vejic|napak|(?:pod)?naslov(?!om)|alinej|tock|kod[aoei]\b|funkcij|spremenljivk|znack|tabel|stolp|seznam|povzet|podvojen|ponovitv|ponavlja|oci\b|rutin|routine|draft|paragraph|sentence|words?\b|text|comma\b|bracket|tag|typo|lines?\b|section|heading|title|bullet|list\b|table of|column|rows?\b|code|function|variable|duplicate|summary|eyes)/;
/** Besedilo za lastnika (osnutek, prevod, zgodba) ni Linina izjava: narocilo zanj, napoved pred njim ali pozdrav na koncu pisma. */
const NAROCA_BESEDILO = /\b(?:napisi|sestavi|osnut|preved|prevod|popravi(?=.*(?:[:»„“"]|besedil|stavk|slovnic|mail|sporocil))|preoblikuj|zgodb|pesem|write|draft|translat|rewrite|compose|proofread|story|poem)/;
const NAPOVED_BESEDILA = /\b(?:osnut|predlog|prevod|primer|razlicic|zgodb|besedil|sporocil|mail|pism|draft|translation|example|version|story|letter|message)[^.!?\n]{0,80}:(?=\s|$)[\s\S]*$/;
const KONEC_PISMA = /\b(?:lep pozdrav|lepe pozdrave|s spostovanjem|(?:best|kind) regards|sincerely)\b/;
const NAVEDENO = /```[\s\S]*?(?:```|$)|^\s*>.*$|»[^«]{0,1000}«|„[^“”]{0,1000}[“”]|“[^”]{0,1000}”|"[^"\n]*"|`[^`\n]*`/gm;

function trdiIzvedeno(besedilo: string, lastnik: string): boolean {
  if (NAROCA_BESEDILO.test(fold(lastnik.slice(0, 2000)))) return false;
  const b = fold(besedilo.replace(NAVEDENO, " ").replace(/[*_]/g, "").replace(/[^\S\n]+/g, " ")).replace(NAPOVED_BESEDILA, "");
  if (KONEC_PISMA.test(b)) return false;
  const oStanju = VPRASA.test(fold(lastnik.slice(0, 2000)).replace(POZDRAV, "")) && !PROSI.test(lastnik);
  return b.split("\n").flatMap((v) => v.trim().split(KONEC_POVEDI)).some((st) => {
    if (/\?\W*$/.test(st)) return false;
    const m = IZVEDENO.exec(st) ?? UREDILA_STVAR.exec(st.slice(0, 400));
    // zanikanje ali poročani govor je blizu trditve; daljši predel bi podaljšal iskanje (8000 znakov: 5 s)
    return m ? !NI_TRDITEV.test(st.slice(Math.max(0, m.index - 200), m.index)) && !VCERAJ.test(st) && !V_ODGOVORU.test(st) : IZVEDENO_NASLOV.test(st) || (!oStanju && IZVEDENO_STANJE.test(st));
  });
}

/** Ali besedilo modela trdi opravljeno dejanje (zapis, posiljanje, odpoved, namestitev …) ali obljublja opomnik. lastnik = sporocilo, na katero odgovarja. */
export function trdiDejanje(besedilo: string, lastnik = ""): boolean {
  if (trdiIzvedeno(besedilo.slice(0, 8000).replace(/\u2019/g, "'"), lastnik)) return true;
  // slepi pregled #5: en presledek (brez kvadratnega iskanja pri dolgih vrstah presledkov), najvec 8000 znakov
  const f = fold(besedilo.slice(0, 8000).replace(/\u2019/g, "'").replace(/\s+/g, " "));
  if (OBLJUBA.test(f)) return true;
  for (const m of f.matchAll(GLAGOL)) {
    const i = m.index ?? 0;
    // NALOGA-100 (v61): »sporocila nisem poslala«, »I have not sent« je zanikanje, ne trditev
    if (ZANIKANJE_PRED.test(f.slice(Math.max(0, i - 40), i)) || ZANIKANJE_V.test(m[0])) continue;
    // slepi pregled 100 #3 in drugi pregled #4: sam zadetek ne steje kot PREDMET (»As noted in the README«), predmet ob njem pa da
    const okno = `${f.slice(Math.max(0, i - 50), i)} ${f.slice(i + m[0].length, i + m[0].length + 60)}`;
    if (PREDMET.test(okno) || CAS.test(okno)) return true;
  }
  return false;
}

/** Konec povedi; pika vrstilnega stevnika in okrajsave (»ob 7. uri bom ...«, "7:00 a.m. and ...") ni konec. */
export const KONEC_POVEDI = /(?<=[.!?])(?<!(?:(?<![\d.])\d{1,2}|\b[ap]\.m|\b(?:npr|oz|št))\.(?=\s+\p{Ll}))\s+/u;

const O_RUTINI = /\b(?:rutin|routine|(?:ponavljajoc|samodejn|recurring|scheduled|automated)\w* (?:se )?(?:nalog|opravil|opomnik|task|job|check|reminder))/;
/** Stvar, ki je ob izrazu ponavljanja rutina z drugim imenom (»naloga je načrtovana za vsak dan«). */
const KOT_RUTINA = /\b(?:nalog|opravil|urnik|alarm|budilk|opomnik|preverjanj|task|job|schedule|check|reminder)/;
const IZID_RUTINE = /\b(?:porocil|povzet|pregled|obvestil|sporocil|kopij|vreme|report|summary|update|backup|weather)/;
/** Dejanje nad rutino (»ustvarila«, »created«), stanje po njem (»nastavljena«, »is active«) in njen konec (»ustavljena«, »is paused«). */
const RUTINA_DEJANJE = /\b(?:(?:ustvaril|shranil|nastavil|dodal|pripravil|vklopil|aktiviral|uredil|spremenil|izbrisal|ustavil|posodobil|zapisal|vzpostavil|izklopil|odstranil|prestavil|premaknil|razporedil|prekinil|preklical|onemogocil|omogocil|ukinil|nacrtoval|zagnal|pognal|sprozil)[aoi]?|(?:prestavljen|premaknjen|spremenjen|posodobljen)[aoi]?|(?:is|has been|was) (?:now )?(?:moved|changed|updated|rescheduled)|(?:created?|saved?|set|added|add|scheduled?|updated?|deleted?|enabled?|stopped|changed?|paused?|disabled?|removed?|moved?|cancell?ed|cancel|started|activated?|resumed?|rescheduled?|turned (?:on|off))(?= (?:up )?(?:a|an|the|your|this|that|it)\b))\b/;
const RUTINA_STANJE = /\b(?:je|so|bo|bodo|is|are|has been|have been|was)\s+(?:\w+\s+){0,3}(?:nastavljen|ustvarjen|shranjen|aktivn|vklopljen|pripravljen|dodan|urejen|vzpostavljen|razporejen|nacrtovan|samodejn|v teku|set|created|saved|active|enabled|ready|scheduled|added|running)\w*|\b(?:nastavljen|ustvarjen|shranjen|vklopljen|dodan|razporejen|nacrtovan)[aoi]?(?: je)?\b|\b(?:deluje|tece|se izvaja|bo tekla|bo izvedla|bo izvajala|will run|runs)\b|\broutine (?:created|saved|added|set|scheduled|enabled)\b/;
const RUTINA_KONEC = /\b(?:izbrisan|ustavljen|zaustavljen|izklopljen|odstranjen|ukinjen|preklican|onemogocen|prekinjen|neaktivn)[aoi]?\b|\b(?:deleted|paused|disabled|removed|stopped|cancell?ed|inactive|turned off)\b/;
/** Naslov brez glagola: »Nastavljeno: vsak dan ob 7.00 ...«, »Dodano v rutine.« */
const RUTINA_NASLOV = /^\W*(?:nastavljeno|shranjeno|dodano|razporejeno|nacrtovano|vklopljeno|scheduled|saved|added|activated|enabled)\b/;
/** »Naloga je zdaj samodejna« pove ponavljanje brez urnika. */
const NALOGA_SAMODEJNA = /\b(?:nalog|opravil|preverjanj|task|job|check)\w*\b.{0,40}\b(?:je|is)\b.{0,20}\b(?:samodejn|avtomatizir|avtomatsk|ponavljajoc|automatic|automated|recurring)/;
const BO_PRISLO = /\b(?:bo|bodo)\b.{0,40}\b(?:pris(?:el|l)|prihaj|poslan|pripravljen|naredil|narejen)|\bwill (?:be (?:sent|ready)|arrive|come)\b/;
/** Obljuba ponavljanja (»vsak dan ob 7 ti bom poslala«, »vsako jutro dobiš«). */
const OBLJUBA_PONAVLJANJA = /\b(?:bos (?:dobi|preje)\w+|dobis|prejmes|preverim|preverjam|posljem|posiljam|povem|javim|sporocim|you'?ll (?:get|receive)|you will (?:get|receive))\b/;

/**
 * Ali poved modela trdi, da je rutino ustvarila ali spremenila (»dejanje«), da ponavljanje ze velja (»stanje«) ali da ne velja vec
 * (»ustavljeno«); null = ne. osnutek: besedilo pise za lastnika (»vsak dan te bom poklical«), zato steje samo poved o rutini.
 */
export function trdiRutino(poved: string, osnutek = false): "dejanje" | "stanje" | "ustavljeno" | null {
  const f = fold(poved.slice(0, 2000).replace(/\u2019/g, "'").replace(/\s+/g, " ")).replace(/\bvsakic,? ko\b/g, "vsakic"); // »ko« je tu del ponavljanja, ne pogoj
  // vprasanje, ponudba ali razlaga (»..., če želiš«, »..., ko jo vklopiš«) ni trditev
  if (/\?\s*\S{0,2}$/.test(f) || /\b(?:ce|ko|if|when|once)\b(?: \S+){0,4}? (?:\w{2,}[aei]s|you)\b/.test(f)) return null;
  const zadetek = (re: RegExp): boolean => {
    const m = re.exec(f);
    // zanikanje, pogoj in navodilo lastniku pred trditvijo (»rutina ni ustvarjena«, »ko napišeš uro, bo rutina shranjena«) niso trditev
    return !!m && !/\b(?:nisem|ni|niso|ne|not|never|no|didn't|haven't|can't|cannot|ce|ko|dokler|if|once|when|until|lahko|can)\b[^.!?]{0,60}$/.test(f.slice(0, m.index)) && !/\b(?:ni|ne|not|never)\b/.test(m[0]);
  };
  const oRutini = O_RUTINI.test(f);
  const cleni = casovniCleni(poved).cl.filter((c) => c.v === "P");
  const ponavljanje = cleni.some((c) => !c.leUkaz); // »ob zagonu« je v odgovoru modela opis, »obvestila te bom o vsaki spremembi« pa obljuba
  if (oRutini || (!osnutek && ponavljanje && KOT_RUTINA.test(f))) {
    if (zadetek(RUTINA_DEJANJE)) return /\b(?:sem|bom|i|i've|i'll)\b|jen[aoi]?\b|\b(?:is|been|was)\b/.test(f) ? "dejanje" : "stanje";
    if (zadetek(RUTINA_KONEC)) return "ustavljeno";
    if (zadetek(RUTINA_STANJE)) return "stanje";
  }
  if (osnutek) return null;
  if (RUTINA_NASLOV.test(f) && (ponavljanje || oRutini)) return "stanje";
  if (zadetek(NALOGA_SAMODEJNA)) return "stanje";
  if (cleni.length && zadetek(/\b(?:bom|i'?ll|i will)\b/)) return "stanje";
  return ponavljanje && (zadetek(OBLJUBA_PONAVLJANJA) || (IZID_RUTINE.test(f) && zadetek(BO_PRISLO))) ? "stanje" : null;
}

/** Oznaka, ki jo koda doda odgovoru s trditvijo neizvedenega dejanja (velja za TA odgovor). */
export function opombaNeizvedenega(jezik: string): string {
  return jezik === "en"
    ? "(Lina's note: I did NOT do this in this reply - nothing was saved to the calendar, set as a reminder or sent. For a reminder, say for example: \"Remind me tomorrow at 9:00 to call the supplier\".)"
    : "(Opomba Line: tega v tem odgovoru NISEM izvedla - nič ni zapisano v koledar, nastavljeno kot opomnik ali poslano. Za opomnik recite na primer: »Opomni me jutri ob 9.00, da pokličem dobavitelja«.)";
}

/**
 * NALOGA-100 (meritev 74, naprava EN 4/8): trditev, da Lina napravo ZDAJ preverja ali jo bo takoj preverila. Model v pogovoru nima
 * orodja za stanje naprave, zato je to vedno neizvedeno. Ponudba (»Would you like me to check«) in nasvet (»you can check«) nista trditev.
 * shortcut: vzorci iz meritve 74 (prva oseba, SL zenski spol); nove oblike ostanejo neoznacene.
 */
const PREVERJA = /\b(?:i'?m|i am)\s+(?:now\s+)?(?:checking|looking\s+(?:into|at)|running|scanning|testing)\b|\b(?:i'?ll|i\s+will)\s+(?:now\s+)?(?:check|look\s+(?:into|at)|run|scan|test)\b[^.!?]{0,80}\b(?:right\s+(?:away|now)|now|immediately)\b|\blet\s+me\s+(?:check|look|run|scan)\b|(?<!\bda\s)(?<!\bce\s)\b(?:preverjam|pregledujem|takoj\s+preverim|bom\s+(?:takoj\s+)?preverila|bom\s+(?:takoj\s+)?pregledala)\b|\bbom\s+takoj\s+\w+\s+preverila\b|\bpreverila\s+bom\b/;
const VPRASANJE = /\?\s*$|^\s*(?:would|shall|should|do|can)\s+(?:you|i)\b|^\s*(?:ali|zelite|naj)\b/;

/** Lastnik sprasuje o stanju naprave (samo tedaj koda odstrani trditev o preverjanju; osnutki in koda drugih tem ostanejo). */
const O_NAPRAVI = /\b(?:naprav\w*|telefon\w*|racunalnik\w*|prenosnik\w*|disk|diska|disku|baterij\w*|tiskalnik\w*|crnil\w*|usmerjevalnik\w*|router\w*|omrezj\w*|wi-?fi\w*|tablic\w*|pametn\w* ur\w*|televizor\w*|tv|streznik\w*|kamer\w*|monitor\w*|zaslon\w*|polnil\w*|device\w*|phone\w*|laptop\w*|computer\w*|printer\w*|ink|battery|network\w*|tablet\w*|smartwatch\w*|television|server\w*|camera\w*|screen\w*|charger\w*)\b/;
/** Vprasanje o stanju (»Ali je …?«, »Koliko …«, »Is …?«) ali ukaz za preverbo (»Preveri baterijo«), ne ukaz za delo. */
const POZDRAV = /^(?:(?:hej|hey|zivjo|zdravo|pozdravljen\w*|hi|hello|lina|prosim|please)[,!.]?\s+)+/;
const VPRASALNICA = /^(?:ali|kolik\w*|kaj|kako|kje|kdaj|kater\w*|je|ima|is|are|does|do|did|how|what|when|which|where|has|have|can you tell|could you tell)\b/;
const PREVERI = /^(?:preveri|poglej|check|look at|see if|tell me)\b/;
/** Pisanje ali popravljanje (osnutek s »takoj preverim« za stranko ostane; slepi pregled 100 #1, svetovalec, drugi pregled #1). */
const DELO = /\b(?:popravi\w*|naredi\w*|napisi\w*|pripravi\w*|sestavi\w*|osnut\w*|odgovor\w* strank\w*|fix|build|write|draft|reply|compose)\b/;
export function jeVprasanjeONapravi(vprasanje: string): boolean {
  const f = fold(vprasanje).replace(/\s+/g, " ");
  if (f.length > 300 || DELO.test(f)) return false;
  return f.split(/(?<=[.!?])\s+/).some((st) => {
    const b = st.replace(POZDRAV, "");
    return O_NAPRAVI.test(b) && (/\?\s*\S{0,4}\s*$/.test(b) || VPRASALNICA.test(b) || PREVERI.test(b));
  });
}

/** Ali poved trdi, da Lina napravo zdaj preverja (ali obljublja takojsnje preverjanje). */
export function trdiPreverjanje(stavek: string): boolean {
  const f = fold(stavek.slice(0, 2000).replace(/’/g, "'").replace(/\s+/g, " "));
  return !VPRASANJE.test(f) && PREVERJA.test(f);
}

/** Opomba, ki jo koda doda namesto odstranjene trditve o preverjanju. */
export function opombaNepreverjenega(jezik: string): string {
  return jezik === "en"
    ? "(Lina's note: I can't see the status of this device from this conversation, so I have not checked anything. You can check it on the device itself or in its app.)"
    : "(Opomba Line: Stanja te naprave v tem pogovoru ne vidim, zato nisem ničesar preverila. Preverite ga lahko na sami napravi ali v njeni aplikaciji.)";
}

const PISANJE_DATOTEKE =
  /\b(?:(?:sem\s+(?:ze\s+)?)?(?:zapisala|shranila|ustvarila)\s+(?:v\s+sistem\s+)?(?:datotek\w+|map\w+|skript\w+|kodo)|dejansko\s+zacela\s+z\s+delom|pravkar\s+(?:zapisujem|shranjujem|ustvarjam)\s+(?:datotek\w+|v\s+sistem)|(?:i'?ve|i\s+have)\s+(?:written|saved|created)\s+(?:the\s+)?(?:file|folder|directory|script)|(?:i'?m|i\s+am)\s+(?:now\s+)?writing\s+(?:this\s+|the\s+)?(?:file|it)\s+to\s+(?:the\s+)?(?:disk|system|folder))\b/;
const ZANIKANJE_DATOTEKE = /\b(?:nisem|ni|nismo|not|never|haven't|hasn't|didn't)\s+(?:\w+\s+){0,3}$/;

/** Ali besedilo navadnega pogovora (brez orodij) lazno trdi, da je Lina zapisala datoteko ali zacela samostojno delo na disku. */
export function trdiPisanjeDatoteke(besedilo: string): boolean {
  const f = fold(besedilo.slice(0, 8000).replace(/\u2019/g, "'").replace(/\s+/g, " "));
  for (const m of f.matchAll(new RegExp(PISANJE_DATOTEKE.source, "g"))) {
    const i = m.index ?? 0;
    if (ZANIKANJE_DATOTEKE.test(f.slice(Math.max(0, i - 40), i))) continue;
    return true;
  }
  return false;
}

/** Pregled 7: ponudnik je odgovor prekinil (dolzina ali filter vsebine) in nadaljevanje ga ni dokoncalo. */
export function opombaNepopolnega(jezik: string): string {
  return jezik === "en"
    ? "(Lina's note: the answer is incomplete - the model provider cut it off. Ask me to continue or to answer more briefly.)"
    : "(Opomba Line: odgovor je nepopoln - ponudnik modela ga je prekinil. Prosite me, naj nadaljujem ali odgovorim krajše.)";
}

/** Opomba, ki jo koda doda odgovoru, ce je model v navadnem pogovoru lazno trdil zapis datoteke na disk. */
export function opombaNepisanjaDatoteke(jezik: string): string {
  return jezik === "en"
    ? "(Lina's note: I did NOT write any file to disk or start a background task from this text reply. Specify a workspace under ~/Lina-naloge/ (or open the Computer tab) so I can create it with tools.)"
    : "(Opomba Line: V tem besedilnem odgovoru NISEM zapisala nobene datoteke na disk ali začela samostojnega dela. Navedite mapo pod ~/Lina-naloge/ (npr. »V mapi ~/Lina-naloge/moj-projekt pripravi datoteko …«) ali zaženite nalogo v zavihku Računalnik.)";
}

// Muse Glimmer (lastnik 19. 12. 2026): pogovor nima spleta, model je napisal »Preverila sem podatke … (vir: dev.meta.ai)«
// in iz tujih stevilk priporocil zamenjavo modela. Trditev o preverjenih podatkih/virih in »(vir: …)« sta izmisljena.
// Vedno izmisljeno: preverjanje na spletu ali v virih. »Preverila sem podatke« samo, ce poved navaja vir (»(vir: …)«);
// »Preverila sem tvoje podatke« brez vira je posteno delo s podatki lastnika (pregled 19. 12. B2).
const SPLET =
  /\b(?:preveril|preverila|pregledal|pregledala|nasel|nasla|prebral|prebrala)\s+sem\s+(?:\w+\s+){0,2}(?:vir\w*|splet\w*|benchmark\w*)|\bna\s+spletu\s+sem\b|\b(?:i'?ve|i\s+have)\s+(?:checked|verified|looked\s+up|reviewed)\s+(?:the\s+)?(?:sources?|web|online|benchmarks?)\b/;
const PODATKI = /\b(?:preveril|preverila|pregledal|pregledala)\s+sem\s+(?:\w+\s+){0,2}(?:podatk\w*|rezultat\w*|meritv\w*)|\b(?:i'?ve|i\s+have)\s+(?:checked|verified)\s+(?:the\s+)?data\b/;
const NAVEDEN_VIR = /\s*\((?:vir|viri|source|sources)\s*:[^()\n]{1,200}\)/gi;

/** Odstrani trditev o preverjanju na spletu in navedene vire; ce je kaj odstranila, doda opombo. Bloki kode in oznake [[…]] ostanejo. */
export function brezIzmisljenegaSpleta(besedilo: string, jezik: string): { besedilo: string; spremenjeno: boolean } {
  let spremenjeno = false;
  let vKodi = false;
  let vOznaki = false;
  const cisto = besedilo
    .split("\n")
    .map((v) => {
      const t = v.trim();
      if (t.startsWith("```")) { vKodi = !vKodi; return v; }
      if (vKodi) return v;
      if (vOznaki || t.startsWith("[[")) { vOznaki = !t.includes("]]"); return v; }
      return v.split(/(?<=[.!?])\s+/).filter((st) => {
        const f = fold(st.replace(/’/g, "'"));
        NAVEDEN_VIR.lastIndex = 0;
        const trdi = SPLET.test(f) || (PODATKI.test(f) && NAVEDEN_VIR.test(st));
        if (trdi) spremenjeno = true;
        return !trdi;
      }).join(" ").replace(NAVEDEN_VIR, () => { spremenjeno = true; return ""; });
    })
    .join("\n")
    .trim();
  if (!spremenjeno) return { besedilo, spremenjeno };
  const opomba = jezik === "en"
    ? "(Lina's note: I have no web access in this conversation, so I have not checked these figures at the source. They come from your message or image; check them at the source before deciding.)"
    : "(Opomba Line: V tem pogovoru nimam spleta, zato teh podatkov nisem preverila pri viru. Številke in trditve so iz tvojega sporočila ali slike; preden se odločiš, jih preveri pri viru.)";
  return { besedilo: `${cisto}\n\n${opomba}`.trim(), spremenjeno };
}
