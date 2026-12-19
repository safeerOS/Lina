/**
 * Naloga 69 (N54-3): Lina nikoli ne trdi dejanja, ki ga ni izvedla. V pogovoru model nima orodij: zapis v koledar, posiljanje in
 * opomnike izvede samo koda (koledarska namera, oznake s potrditvijo), ki svoje potrditve doda sama. Zato je trditev o opravljenem
 * zapisu opomnika, dogodka ali sporocila ali obljuba opomnika v BESEDILU MODELA neizvedena - koda jo oznaci (ne model).
 * shortcut: vzorci za pogoste oblike (SL in EN, prva oseba, glagol dejanja z opomnikom/dogodkom/koledarjem/sporocilom v blizini) iz
 * meritve 54; nova oblika ostane neoznacena, porocilo o dejanju, ki ga je koda izvedla v PREJSNJEM odgovoru, pa se oznaci - za vse jezike
 * in dejanja bi bil potreben klasifikator.
 */
import { fold } from "./guards.ts";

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

/** Ali besedilo modela trdi opravljen zapis/posiljanje ali obljublja opomnik. */
export function trdiDejanje(besedilo: string): boolean {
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
