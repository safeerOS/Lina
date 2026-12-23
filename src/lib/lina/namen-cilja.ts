/**
 * Lina nikoli ne javi »koncano« za dejanje, ki ga ni izvedla (0.2.64, merilo 20 nalog). Naloga brez strojnih meril se je koncala z odgovorom
 * modela, tudi ce narocilo hoce dejanje (»poslji Ani …«), orodja z ucinkom pa ni uspelo nobeno. Koda zato iz lastnikovega narocila prebere,
 * kaj mora ostati za njim, in to primerja z dejanji naloge. Svet je zaprt: jasno je samo narocilo, ki v celoti ustreza pravilu za dejanje ali
 * pravilu za vprasanje; vse drugo je nejasno in dobi resnicno opombo namesto trditve ali poziva.
 */
import { fold } from "./guards.ts";
import { razdalja } from "./ponavljanje-sled.ts";

/** zunanje: poslano, objavljeno, narocen klic; lokalno: sprememba ali nastavitev na racunalniku; besedilo: dovolj je odgovor. Nic od tega = nejasno. */
export type NamenCilja = { zunanje: boolean; lokalno: boolean; besedilo: boolean };
/** klicev: uspeli klici navzven v tej nalogi; brez stevila se ne ve, koliko jih je bilo. odpovedano: lastnik dejanja noce vec (ne zahteva se), trditev o njem pa ni resnicna. */
export type UcinkiNaloge = { zunanji: boolean; lokalni: boolean; klicev?: number; odpovedano?: true };

// Dejanja so v velelniku, ker je samo ta lahko jasno narocilo; druge oblike (»kako pošljem«, »poslati«) doda koda in samo preprecijo jasno vprasanje.
const ZUNANJE = "(?:od|pre)?poslji|posreduj|sporoci|obvesti|(?:po)?klici|objavi|(?:pre)?naroci|kupi|placaj|nakazi|prijavi|odjavi|registriraj|rezerviraj|odpovej";
const LOKALNO = "nastavi|vklopi|izklopi|prizgi|ugasni|zakleni|odkleni|(?:iz|z|po)?brisi|odstrani|pocisti|pospravi|premakni|prestavi|preimenuj|kopiraj|namesti|odmesti|posodobi|zazeni|pozeni|ustavi|zapri|odpri|natisni|prenesi|nalozi|shrani|vpisi|vnesi|izpolni|klikni|opomni|spomni|blokiraj|odblokiraj|arhiviraj|predvajaj|utisaj|zmanjsaj|povecaj";
/** Niso jasno narocilo (»napiši mail« je lahko samo besedilo), jasno vprasanje pa tudi ne. */
const DRUGO = "napisi|pisi|odpisi|podpisi|javi|povabi|pozovi|kontaktiraj|oddaj|vlozi|potrdi|preklici|fakturiraj|izstavi|ponudi|dodaj|daj|dostavi|izroci|dogovori|poskrbi|ukrepaj|odgovori|vprasaj|opozori|prekini";
const ZUNANJE_EN = "send|publish|buy|pay|transfer|register|reserve|notify", LOKALNO_EN = "enable|disable|delete|remove|erase|rename|install|uninstall|download|upload|save|enter|click|unblock|unlock|(?:turn|switch) (?:on|off)";
/** Anglesko tudi samostalnik (»the call«, »order status«). */
const ZUNANJE_SAM = "e-?mail|call|order|phone|post|book", LOKALNO_SAM = "set|move|copy|update|run|start|stop|close|open|print|fill|block|archive|lock",
  NI_SAM = "(?! (?:the numbers|log|status|history|details|summary|numbers?|address\\w*|list|review|office|template|hours)\\b)";
const BERE = "(?:razlozi|pojasni|opisi|povzemi|primerjaj|nastej|prestej|preveri|poglej|preglej|preberi|beri|poisci|najdi|izracunaj|sestej|oceni|analiziraj|prevedi|ugotovi|razisci|poslusaj|predlagaj|priporoci|svetuj)(?:te)?", BERE_EN = "explain|describe|summari[sz]e|compare|check|look|review|find|calculate|estimate|analy[sz]e|translate|read|list|research|count|recommend|suggest";
const ZUNANJI_UKAZ = `(?:${ZUNANJE}|posl)(?:te)?|odgovori(?:te)?(?= (?:\\S+ )?na (?:\\S+ )?(?:e-?)?(?:mail|post|sporocil|sms))|${ZUNANJE_EN}|forward(?= (?:this|that|the|my|it|them|all|\\S+'s)\\b)|reply(?= to (?:\\S+ ){0,3}(?:e-?mail|mail|message|text)\\b)|cancel(?= (?:my|our)\\b)|(?:${ZUNANJE_SAM})${NI_SAM}`;
const LOKALNI_UKAZ = `(?:${LOKALNO})(?:te)?|dodaj(?:te)?(?= (?:\\S+ )?(?:opomnik|dogodek|sestanek|termin|budilk))|${LOKALNO_EN}|add(?= (?:an?|the) (?:\\S+ )?(?:event|reminder|appointment|meeting|alarm)\\b)|(?:${LOKALNO_SAM})${NI_SAM}`;
const UKAZ = new RegExp(`^(?:(?:ga|jo|jih|ju|mu|ji|jim|to|tudi|also) )*(?:(${ZUNANJI_UKAZ})|(${LOKALNI_UKAZ})|${BERE}|${BERE_EN})\\b(?! (?:je|pomeni|is|means|button)\\b)`);

const koren = (s: string): string => s.replace(/[ije](?=\||$)/g, "");
/** Osebne oblike, velelnik in nedolocnik; samostalniki (»klice«, »objave«, »prestave«) in delezniki (»poslan«, »odprti«) ne. */
const OBLIKE = "(?:[ij](?:te|mo|va|ta)?|j?[aei]?(?<=[aeij])(?:m|s|mo|te|jo|va|ta|ti?)|(?<=[^c]a|ove)|j?(?<!klic|jav|stav)e)";
const POSILJA = new RegExp(`\\b(?:(?:${koren(ZUNANJE)})${OBLIKE}|posl|poslati?|posilja(?!telj)\\w*|(?:odpoved|posredov)ati?|(?:${koren(ZUNANJE_EN)}|forward|reply)(?:e|s|es|ing)?)\\b`);
const DEJANJE = new RegExp(`${POSILJA.source}|\\b(?:(?:${koren(LOKALNO)})${OBLIKE}|zagnati?|(?:prenes|vnes)ti?|preimenovati?|(?:${koren(LOKALNO_EN)}|cancel)(?:e|s|es|ing)?)\\b`);
const DRUGO_DEJANJE = new RegExp(`\\b(?:bos(?:te)?|(?:povej|pokazi)(?:te)? (?:mi|nam) (?:in|ter)|(?:tell|show) (?:me|us) and|(?:${koren(DRUGO)})(?:[ij](?:te|va|mo)?|j?[aei]?s|[aei]te)|(?:remind|submit|deliver|invit|respond|contact|sign)(?:e|s|es|ing)?)\\b`);
const SAMOSTALNIK = `(?:${ZUNANJE_SAM}|${LOKALNO_SAM}|message|text)`;
const DEJANJE_SAM = new RegExp(`(?<!(?:\\b(?:the|an?|my|our|your|his|her|their|its|this|that|these|those|last|new|latest|next|first)|'s) )\\b${SAMOSTALNIK}(?:ing)?\\b|\\b(?:${SAMOSTALNIK}|mail) (?:it|them|him|her|the)\\b`);
const ANGLESKO = new RegExp(`^(?:(?:please|just|hey|lina),? )*(?:${ZUNANJE_EN}|${LOKALNO_EN}|${ZUNANJE_SAM}|${LOKALNO_SAM}|forward|reply|cancel|add|${BERE_EN})\\b|\\b(?:the|and|is|are|was|were|does|did|what|who|how|why|where|which|when|this|that|it|my|your|you|his|her|him|them|their|please|with|an|any|us|give|get|let's|i'[dm])\\b|\\w a \\w`);
/** Slovenski zacetek: besedilo z anglesko besedo je potem mesano (»Preveri račun in ping it«). */
const SLOVENSKO = new RegExp(`^(?:ali|a|mi|je|so|si|zanima|kaj|kdo|koga|komu|kako|kje|kam|kod|kdaj|zakaj|kolik\\w*|kater\\w*|kaksn\\w*|(?:${ZUNANJE}|${LOKALNO})(?:te)?|${BERE})\\b`);
const omenjaDejanje = (f: string): boolean => DEJANJE.test(f) || DRUGO_DEJANJE.test(f) || (ANGLESKO.test(f) && DEJANJE_SAM.test(f));

/** Pripisi kode v cilju projekta (asistent-pogovor.server.ts, projekt.ts razdeliNarocilo) niso lastnikove besede. */
const PRIPIS = /\n\n\[(?:Pripravljena delovna mapa: |Nadaljevanje naročila |The rest of the request )[^\n]*\]/g;
const uredi = (c: string): string => fold(c.replace(PRIPIS, "\n")).replace(/[^\S\n]+/g, " ").replace(/(?<=\w)’(?=\w)/g, "'");
const VLJUDNO = /^(?:(?:(?:prosim(?: te| vas)?|lina|hej|hey|hi|hello|zdravo|zivjo|please|hvala|thanks|thank you|just|actually|in|ter|and|nato|potem|then|but)(?![\w'])|(?:da|ja|lahko|yes)$) ?)+/;
const imena = (c: string): ReadonlySet<string> => new Set((c.match(/\p{Lu}\p{Ll}+/gu) ?? []).map(fold));
/** Deli narocila brez vljudnosti; »…, da zamujam« ostane pri svojem ukazu, angleski »in« ni veznik. */
const deli = (f: string): string[] => f.split(ANGLESKO.test(f) && !SLOVENSKO.test(f) ? /,(?! ?that\b)|[:;\n–—]|[.!?](?=\s|$)| - | (?:and|then|but) / : /,(?! ?da\b)|[:;\n–—]|[.!?](?=\s|$)| - | (?:in|ter|nato|potem|pa|ampak|and|then|but) /).map((d) => d.trim().replace(VLJUDNO, "").trim()).filter(Boolean);

const NAVEDEK = /[?:;"`´»«›‹„“”‚‘]|(?<!\w)['’]|['’](?!\w)/;
const LASTNIK = /\b(?:mi|nam|nama|meni|sebi|nas|me|mene|us|myself|ourselves)\b/, POGOVOR = /\b(?:tukaj|tu|sem|here|my way|pogovor\w*|klepet\w*|zaslon\w*|chat\w*|screen)\b/;
/** Poznejsi del, ki prejsnjega lahko umakne: »Ustavi pošiljanje«, »Izbriši to«. */
const UMAKNE = /^(?:(?:ga|jo|jih|to) )?(?:ustavi|odpovej|stop|cancel|\w*brisi|odstrani|delete|remove|erase)(?:te)?\b(?! \S+ \S)/;
/** Urejanje besedila v pogovoru (»izbriši zadnji odstavek«) je delo v odgovoru. */
const UREJA = /(?:brisi|odstrani|premakni|prestavi|preimenuj|posodobi|izpolni|vpisi|vnesi|delete|remove|erase|move|rename|update|fill|enter)(?:te)?$/, DEL_BESEDILA = /\b(?:odstav\w*|stav(?:ek|k\w*)|besed\w*|poved\w*|naslov\w*|alinej\w*|vejic\w*|uvod\w*|vrzel\w*|prazn\w+ mest\w*|tabel\w*|paragraphs?|sentences?|words?|titles?|headings?|text|blanks?|table)\b/;
/** Jasno dejanje: vsak del se zacne z znanim ukazom, zadrzka, navedka, drugega dejanja in lastnika kot naslovnika ni. Vrne stevilo razlicnih dejanj, null = ni jasno. */
function jasnoDejanje(c: string): { zunanja: number; lokalna: number } | null {
  const f = uredi(c), zunanja = new Set<string>(), lokalna = new Set<string>();
  if ([NAVEDEK, LASTNIK, POGOVOR].some((re) => re.test(f)) || ODLOG.test(f.replace(OBDOBJE, " "))) return null;
  const velike = imena(c), ostanki: string[] = [];
  for (const d of deli(f)) {
    const m = UKAZ.exec(d); // skupina 1 je zunanji ukaz, 2 lokalni, brez obeh je branje
    if (!m || omenjaDejanje(d.slice(m[0].length))) return null;
    ostanki.push(d.slice(m[0].length));
    const ukaz = m[1] ?? m[2];
    if (ukaz && (!d.includes(" ") || (UREJA.test(ukaz) && DEL_BESEDILA.test(d)) || (zunanja.size + lokalna.size && UMAKNE.test(d)))) return null;
    if (ukaz) (m[1] ? zunanja : lokalna).add(ukaz);
  }
  // zatipkan cas nazadnje: je najdrazji in steje samo pri dejanju
  return zunanja.size + lokalna.size && !ostanki.some((o) => zatipkanCas(o, velike)) ? { zunanja: zunanja.size, lokalna: lokalna.size } : null;
}

const KANAL = /\b(?:po|prek|preko|by|via|through|over) (?:\S+ )?(?:e-?)?(?:mail\w*|post[oi]|sms\w*|telefon\w*|phone|whats ?app\w*|viber\w*|telegram\w*|signal\w*|slack\w*|teams|messenger\w*)\b|\bna (?:moj )?(?:(?:e-?)?mail|telefon|mobi\w*)\b/;
const KDO = "(?:kaj(?! (?:ko|ce)\\b)|kva|kdo|koga|komu|kom|cem|cesa|kako|kok|kje|kam|kod|kdaj|zakaj|kolik\\w*|kolk\\w*|kater\\w*|ker[aei]|kaksn\\w*|cigav\\w*|(?:what|how)(?! (?:about|if)\\b)|who|whose|whom|which|where|(?:when|why) (?:is|are|was|were|do|does|did|has|have|will|can|should|am))\\b";
/** Vprasalnica ali branje. »Preveri, da Ana dobi račun« in »razloži Ani, da zamujam« nista branje, »povej« in »show« samo lastniku. */
const VPRASALNICA = `^(?:(?:v|na|od|do|pri|s|z|za|o|iz|po|ob|pred|on|at|for|from|with|by|to) )?${KDO}`;
const VPRASA = new RegExp(`${VPRASALNICA}|^(?:${BERE}|${BERE_EN})\\b(?! that\\b|.*\\bda\\b)|^(?:povej|pokazi|tell|show)(?:te)?(?:$| (?:(?:mi|nam|me|us|ali|o|v|iz|na|if|about)\\b|${KDO}))|^give (?:me|us) (?:\\S+ ){0,3}?(?:list|summary|overview|examples?|ideas?|tips?|advice|recipe|hints?|answer|explanation|details|reasons?|definition|opinion|comparison|translation|joke|steps|facts?)\\b`);
/** Razlaga ali predlog nekomu drugemu (»Razloži Petru …«, »Suggest Ana a date«, »Explain the plan to Ana«) je sporocilo, ne branje: dajalnik pred prvim predlogom, »to« ali beseda pred clenom. */
const KOMU = new RegExp(`^(?:razlozi|pojasni|opisi|predlagaj|priporoci|svetuj)(?:te)?(?: (?!(?:v|na|o|za|od|pri|s|z|iz|do|med|ob|po|pred|proti|kot|ki|${KDO})\\b)\\S+)*? (?!(?:mi|nam|meni|sebi|(?:zad|prejs|nasled|spod|zgor|danas|vceras)nji|prvi|drugi|tretji|tri|stiri|sedem|osem|novi|stari|mladi|mali|veliki|celotni|\\w+(?:ski|[bcdlprstvz]ni|jsi|ovi|osti|gram|izem)|\\w*(?:sistem|problem|ritem|pojem|teorem|simptom|atom|menu|intervju))\\b)\\w+(?:[iu]|[aeo]m)\\b` +
  `|^(?:explain|describe|recommend|suggest)(?: \\S+)*? (?<!\\b(?:how|what|which|where|when|who|whether|way|steps?|need|have|due|related|similar|compared|introduction|guide|answer|solution) )to (?!(?:me|us|stay|sleep|write|say|bring|take|start|avoid|improve|reduce|watch|read|eat|see|do|buy|visit|make|cook|use|try|play|learn|wear|drink|give|get|be|have|go)\\b)` +
  `|^(?:explain|describe|recommend|suggest) (?!(?:me|us|an?|the|my|our|your|his|her|their|its|this|that|these|those|some|any|all|both|two|three|what|why|how|when|where|who|which|if|whether|again|please|just|\\w+ly)\\b)\\S+ (?:an?|the|my|our|your|his|her|their|this|that|these|those|what|why|how|when|where|who|which)\\b|^(?:explain|describe|recommend|suggest) (?:the|my|our|your|his|her|their) \\S+ an? `);
const ALI = /^(?:ali|a(?= (?:je|so|si|ni|bo|ima)\b)|je|so|si|smo|ste|sta|ni|niso|nisi|nisem|ima\w*|nima\w*|bo|bodo|zanima|is|are|was|were|am|does|did|has|(?:do|have|had|should|shall|may) (?:i|you|we|they|any\w*))\b/;
/** Prosnja, zapisana kot vprasanje (»bi zrihtala …?«, »is it possible to …«), in oblika neznanega ukaza ali 2. osebe na zacetku dela (»zrihtaj«, »Davidu uredi«, »ali zrihtaš«). */
const PROSI = /\b(?:bi|naj|lahko|mogoce|mozno|se da|bova|treba|shall|can|could|would|will|possible|must|need)\b|^da\b/;
const VELELNO = /^(?!ali )(?:(?:ga|jo|jih|to|nam|\w+[ui]) )?\w{3,}[ij](?:te)?\b|^(?:(?:ali|a|ce|zanima|me|nas|mi|nam|ga|jo|jih|to) )*(?!(?:danes|servis|\w*pis)\b)\w{3,}[aei]s\b/;
const DOPOLNILO_EN = /^(?:the|an?|my|our|your|his|her|their|its|this|that|these|those|all|any|some|both|to|for|in|of|with|from|by|on|at|about|if|whether|because|or|not|briefly|today|too)\b/;
/** Branje, znanje in mnenje v osebni obliki (»kaj misliš«, »do you know«): edina dejavnost, pri kateri je stavek z 2. osebo ali zeljo lahko jasno vprasanje. */
const BERE_TI = new RegExp(`\\b(?:ve(?:s|ste|del[aio]?)|pove(?:s|ste|dal[aio]?)|rek(?:el|l[aio])|(?:razloz|pojasn|prever|ocen|ugotov|priporoc|misl|men|prav|slis|vid)i(?:s|te|l[aio]?)|videl[aio]?|(?:primerj|izracun|pregled|pogled|predlag|pozn|prebr|slis|svetov|poisk|opis)a(?:s|te|l[aio]?)|(?:pre)?bere(?:s|te)|najde(?:s|te)|nas(?:el|l[aio])|(?:poisc|opis|svetuj|razum|nastej)e(?:s|te|l[aio]?)|povz(?:ame(?:s|te)|el[aio]?)|preved(?:e(?:s|te|l)|l[aio])|ima(?:s|te)(?! (?:\\S+ )?(?:cas|moznost)))\\b|\\byou (?:(?:please|also|maybe|just|ever|really|to|be|able) )*(?:${BERE_EN}|know|think|mean|advise|(?:tell|show) (?:me|us))\\b(?! (?:to|that)\\b)`, "g");
const TI = /\byou\b|\b(?:able|mind|care to|feel like|up for|fancy|bos(?:te)?|(?:te|vas) prosim\w*|(?:ti|vam) uspe)\b|\bsi(?! (?:je|so)\b)(?: \S+){0,2}? (?:\w{2,}l[aio]?|pripravljen[ao]?)\b|\bste(?: \S+){0,2}? \w{2,}li\b|\bbi(?: \S+){0,3}? (?!bil)\w{2,}l[ai]?\b/;
const TI_SL = /\b(?!(?:danes|servis|tenis|interes|proces|kongres|stres|atlas|kompas|ananas|ekspres|pres|dres|kvas|klas|diabetes|herpes|\w*glas|\w+itis|\w*pis|\w*ris)\b)\w{2,}[aei]s\b/;
/** Vikanje: prvi glagol za vprasalnico, naslonkami in dajalnikom (»Kdaj Ani zrihtate …«). */
const POLNILO = new RegExp(`^(?:\\w*[iu]|a|nam|ga|jo|jih|to|lahko|hitro|se|pa|ze|${KDO})$`), VI = /^(?!(?:tablet|rezultat|paket|kandidat|planet)e$)\w{2,}[aei]te$/;
/** Zelja; za vprasalnico (»Kaj potrebujem za potico?«) in za »ali« je vsebina vprasanja. */
const ZELI = /^(?!(?:ali|a) )(?:.* )?(?:zelim|zelimo|hocem|hocemo|potrebujem|potrebujemo|rabim|rabimo|rad[aio]?)\b|^(?:is|are|was|were|do|does|did|has|have|should|shall|may|find|look) .*\b(?:want|wish|need|like|way|chance|ok(?:ay)?|fine|time|late) (?:to|if)\b/;
const JE_VPRASALNICA = new RegExp(VPRASALNICA);
const prosi = (x: string, sl: boolean): boolean => {
  const y = x.replace(BERE_TI, " ");
  return TI.test(y) || (!JE_VPRASALNICA.test(x) && ZELI.test(y)) || (sl && (TI_SL.test(y) || VI.test(y.split(" ").find((b) => b && !POLNILO.test(b)) ?? "")));
};
/** Ukaz, ki ga brez locil skrije vprasanje (»Kaj piše v mailu pošlji Ani«). Angleski glagol je v vprasanju za pomoznikom in osebkom ali za »to«, »open« za »are«. */
const SKRIT_UKAZ = new RegExp(`\\b(?:${ZUNANJE}|${LOKALNO}|${DRUGO})(?:te)?\\b|\\b(?:${koren(`${ZUNANJE}|${LOKALNO}|${DRUGO}`)})j?[aei]?te\\b|(?<!\\b(?:to|the|an?|my|our|your|his|her|their|its|this|that|these|those|last|new|latest|next|first|(?:do|does|did|can|could|should|will)(?: (?:the|an?|my|our|his|her|their|this|that))? [\\w']+) )\\b(?:${ZUNANJE_EN}|${LOKALNO_EN}|${SAMOSTALNIK}|forward|reply|cancel|remind|submit|deliver|invite|respond|contact|sign|mail (?:it|them|him|her|the))\\b(?<!\\b(?:is|are|was|were)(?: \\S+){0,2} open)`);
const SPRASUJE = new RegExp(`${VPRASALNICA}|^(?:is|are|was|were|does|did|has|will|je|so|ali (?:je|so))\\b`);
/** Lastnik sprasuje o sebi (»kako naj plačam«, »how can I pay«) ali napovedi (»will it rain«). */
const O_SEBI = /^will (?!you\b|some|any|lina\b)|\b(?:can|could|should|must|do) (?:i|we)\b|\b(?:lahko|naj)(?= (?:\S+ )?\w{2,}mo?\b)/g;
/** En sam del z vprasalnico ali »is«, »did«, »je« …: beseda, ki je lahko dejanje, je vsebina vprasanja (»Which programs are open?«, »Kako objavim aplikacijo?«); vabilo (»Zakaj ne pošljemo …«, »Is Lina sending …«) ni. */
const samoSprasuje = (x: string): boolean => SPRASUJE.test(x) && !SKRIT_UKAZ.test(x) && !/\b(?:da|ce|if|zakaj ne|lina)\b|^(?:is|are) (?:we|any\w+|some\w+)\b/.test(x) && !PROSI.test(x.replace(O_SEBI, " ")) && (omenjaDejanje(x) || !KANAL.test(x) || !JE_VPRASALNICA.test(x));
/** Jasno vprasanje: nikjer dejanja ne kanala, vsak del je vprasanje, branje ali neskodljivo dopolnilo. `poznejse` = sporocilo za vprasanjem, ki samo vprasanje ni nujno. */
function jasnoVprasanje(c: string, poznejse = false): boolean {
  const f = uredi(c.replace(/(?<=\p{L} )\p{Lu}\p{L}+[aei]s(?!\p{L})/gu, "Ime")), d = deli(f), en = ANGLESKO.test(f), sl = !en || SLOVENSKO.test(f);
  if ((PROSI.test(f) && TRDI_ZUNANJE.test(f)) || d.some((x) => prosi(x, sl) || KOMU.test(x))) return false;
  if (!poznejse && d.length === 1 && samoSprasuje(d[0]!)) return true;
  if (omenjaDejanje(f) || KANAL.test(f)) return false;
  if (!poznejse && !(d.length && (VPRASA.test(d[0]!) || ALI.test(d[0]!) || (!en && /^[^.!?\n]*\?/.test(f) && !TRDI_ZUNANJE.test(f))))) return false;
  return d.every((x, i) => VPRASA.test(x) || (!PROSI.test(x) && !VELELNO.test(x) && (!en || (!i && !poznejse) || ALI.test(x) || DOPOLNILO_EN.test(x))));
}

/** Niz je narocilo ali dopolnilo; { naVprasanje } je odgovor na vprasanje modela, torej podatek (»Pokličite me nazaj«): dejanje lahko odpove ali odlozi, doda ga nikoli. */
export type SporociloLastnika = string | { naVprasanje: string };
const besede = (x: SporociloLastnika): string => (typeof x === "string" ? x : x.naVprasanje);
const NEJASNO: NamenCilja = { zunanje: false, lokalno: false, besedilo: false };
/** Dopolnilo ali odgovor, ki dejanje omenja, odlozi ali odpove; »Ani je med stiki«, stevilka, naslov in »piši vljudno« so podatek. */
const dotakne = (c: string): boolean => DEJANJE.test(uredi(c)) || ODLOG.test(uredi(c).replace(/\d+|\bmed\b/g, ""));

/** Eno narocilo ali vec lastnikovih sporocil po vrsti (cilj in poznejsa dopolnila): dejanje ostane, ce je zadnje sporocilo o njem samo zase jasno dejanje. */
export function namenCilja(cilj: string | readonly SporociloLastnika[]): NamenCilja {
  if (typeof cilj !== "string") return cilj.length ? cilj.slice(1).reduce(poSporocilu, namenCilja(besede(cilj[0]!))) : NEJASNO;
  const d = jasnoDejanje(cilj);
  return d ? { zunanje: d.zunanja > 0, lokalno: d.lokalna > 0, besedilo: false } : { ...NEJASNO, besedilo: jasnoVprasanje(cilj) };
}
function poSporocilu(prej: NamenCilja, x: SporociloLastnika): NamenCilja {
  const c = besede(x), n = namenCilja(c), jasno = n.zunanje || n.lokalno;
  if (jasno && typeof x === "string") return { zunanje: prej.zunanje || n.zunanje, lokalno: prej.lokalno || n.lokalno, besedilo: false };
  if ((prej.zunanje || prej.lokalno) && zamenja(c, prej.zunanje, true)) return prej;
  const podatek = typeof x !== "string" && /^\S+$/.test(c.trim()) && !omenjaDejanje(uredi(c)); // »Prenosi« na vprasanje, katera mapa, ni velelnik
  return (prej.besedilo ? podatek || jasnoVprasanje(c, true) : jasno || !dotakne(c)) ? prej : NEJASNO;
}

/** Narocilo hoce dejanje, nalogi pa manjka uspelo orodje s takim ucinkom: »opravljeno« je samo trditev modela. */
export function nedokazano(cilj: string | readonly SporociloLastnika[], u: UcinkiNaloge): boolean {
  const { zunanje, lokalno } = namenCilja(cilj);
  return (zunanje && !u.zunanji) || (lokalno && !u.zunanji && !u.lokalni);
}

/** »jurti«, »ponedelk«, »latr«: beseda, ki je zatipek ali pogovorna oblika casovne, je cas (»water bill« in »laser« nista). */
const CASOVNE = "jutri pojutrisnjem zjutraj dopoldne opoldne popoldne zvecer nocoj enkrat pozneje kasneje naslednji prihodnji vikend ponedeljek torek sredo cetrtek petek soboto nedeljo tomorrow tonight morning afternoon evening midnight later shortly afterwards eventually sometime someday weekend monday tuesday wednesday thursday friday saturday sunday".split(" ");
/** Beseda z veliko zacetnico je ime samo na mestu naslovnika: takoj za ukazom ali za temi predlogi; drugod je »Mondaay« cas, ker se angleski dnevi pisejo z veliko. */
const NASLOVNIK = /(?:^|\b(?:to|for|za|od|k|h)) ([a-z]+)/g;
const zatipkanCas = (zaUkazom: string, velike: ReadonlySet<string>): boolean =>
  zaUkazom.replace(NASLOVNIK, (x, ime: string) => (velike.has(ime) ? " " : x)).split(/[^a-z]+/).some((w) => w.length > 3 && !/^(?:water|laser|layer|torej)$/.test(w) && CASOVNE.some((x) => razdalja(w, x, x.length < 8 ? 1 : 2) <= (x.length < 8 ? 1 : 2)));
const MESEC = "(?:janua?r\\w*|februar\\w*|mar(?:ec|c\\w*)|april\\w*|maj(?:a|u|em|sk\\w*)?|jun(?:ij(?:a|u|em)?|e)|jul(?:ij(?:a|u|em)?|y)|a[vu]gust\\w*|(?:septem|okto|octo|novem|decem)b\\w*)";
/** »ponudba za december«, »poročilo za leto 2026«: obdobje predmeta, ne cas dejanja. */
const OBDOBJE = new RegExp(`\\bza (?:${MESEC}(?: \\d{4})?|leto \\d{4})\\b`, "g");
/** Cas, pogoj, zadrzek ali tuje besede. Namenoma preobsiren (vsaka stevka, »po«, »ne«): odvec opomin poslje, cesar lastnik noce, manjkajoc ne skodi, ker opomba ostane. */
const ODLOG = new RegExp(`\\n|\\d|, a |\\b(?:${[
  MESEC,
  String.raw`\w*(?:jutr|vcer|vecer|poldn|poldan|polnoc|teden|tedn|mesec|minut|sekund|trenut|vikend|dnev|kvartal)\w*|\w*krat|\w+jic|dan[ae]s\w*|d(?:an|ni|ne[mh]?)|(?:po|opol)?noc(?:i|jo|oj\w*|n\w*)?|(?:po)?nedelj\w*|tor(?:ek|k[aiou]\w*)|sred(?:a|e|i|o|ah|in\w*)|cetrt\w*|pet(?:ek|k\w*)?|sobot\w*|pon|tor|sre|cet|sob|ned|kosil\w*|zajtrk\w*|malic\w*`,
  String.raw`ur(?:a|e|i|o|ah|am|ami|ico)?|let(?:o|a|u|i|om|ih|os\w*|n\w*)|cas(?:a|u|om|i|ih|ov\w*)?|\w*casn\w*|hkrati|rok(?:a|u|om|i|ih)?|hip\w*|kon(?:ec|c(?!ert)\w*)|zacet\w*|polet(?:i|j\w*|n\w*)|jesen(?:i|sk\w*)?|(?:po)?zim(?:a|e|i|o|sk\w*)|s?pomlad\w*|prazni[kc]\w*|bozic\w*|silvestr\w*|miklavz\w*|pust(?:a|u|ni\w*)|valentin\w*|martinov\w*|stefanov\w*|velikonoc\w*|rojst\w*|obletnic\w*|pocitnic\w*|dopust\w*|odmor\w*|pavz\w*|(?:pri|od)hod\w*`,
  String.raw`(?:en|dv|tr|stir|prv|drug|tretj|pet|sest|sede?m|ose?m|devet|dvajset|\w*(?:deset|najst))(?:[aeio]|[ei][hm]|ega)?|prvic|drugic|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|(?:twen|thir|for|fif)ty|third|(?:four|fif|six|seven|eigh|nin|ten|eleven|twelf|\w+teen|\w+tie)th`,
  String.raw`zdaj\w*|sedaj\w*|takoj\w*|nemudoma|kmal\w*|kdaj\w*|nekoc|kasnej\w*|poznej\w*|pozno|\w*zgodaj|tedaj|potem|potlej|nato|zatem|(?:naj)?prej|prejsnj\w*|(?:pred|med)tem|vmes|\w*slej|dotlej|vnaprej|naknadno|sproti|redno|obcasno|pogosto|vedno|zmeraj|ponavadi|postopoma|scasoma|pocasi|(?:prav|ravno)kar|cimprej|ze|vsak\w*|naslednj\w*|prihodn\w*|bodoc\w*|nadaljnj\w*|kratkem`,
  String.raw`po|ob|cez|med|pred|preden|proti|okoli|okrog|tekom|ko|kadar\w*|kakor|cim|brz|ce|ako|kolikor|razen|dokler|odkar|sele|primeru|pogoj\w*|morda|mogoce|morebit\w*|eventualn\w*|(?:po|pri|za)?cak\w*|odloz(?:i|ite|en\w*)|odlog\w*|odlas\w*|zamik\w*|zamakn\w*|zakasn\w*|planir\w*|razpored\w*|urnik\w*|ponavlj\w*|interval\w*|period\w*|cikl\w*|vzporedn\w*|nadaljevanj\w*`,
  String.raw`ne|ni|nikar|nikoli|ampak|vendar|toda|pa|samo|zgolj|le|raj(?:e|si)|(?<=\w )(?:ali|or)|zadrz\w*|pozab\w*|javim\w*|opomni\w*|znak\w*|signal\w*|ok(?:ej|ay)?|vpras\w*|potrdi(?!l)\w*|potrjen\w*|odobr\w*|dovol\w*|soglas\w*|no|not|never|don|but|only|except|however|though|ask\w*|confirm\w*|approv\w*|permission|forget|scratch`,
  String.raw`\w*(?:day|night|noon|week|month|year|hour|moment|morning|evening|time|clock|season)\w*|second\w*|quarter\w*|spring|summer|autumn|fall|winter|christmas|xmas|easter|eve|halloween|thanksgiving|mon|tues?|wed|thur?s?|fri|sat|sun|jan|feb|apr|jun|jul|aug|sept?|oct|dec|tonite|tomm?or+ow\w*|tmrw?|future|down the|last thing|eo[bdwmy]|cob|close of|deadline|lunch\w*|dinner|breakfast|am|pm|may|begin\w*|start|end|mid|middle|first|then|each|every\w*|daily`,
  String.raw`kot osnut\w*|(?:just|as)(?: a)? draft|just (?:show|draft|write|prepare)|maybe|perhaps|preklic\w*|(?:cancel|stop) (?:it|that|this)|brez naglic\w*|na suho|poskus\w*|dry run|nope|pravi\w*|rek(?:el|la|li)|says?|said`,
  String.raw`now|late|later|lately|soon\w*|asap|immediately|instantly|shortly|eventually|regularly|annually|gradual\w*|meanwhile|occasionally|often|always|usually|already|yet|still|ago|since|prior|ahead|due|next|after\w*|before\w*|following|subsequent\w*|upon|on (?:demand|request)|during|within|by|over|at|until|till|while|whilst|few|bit|secs?|mins?|in (?:an?|nov)|(?:post|pre)-\w+|when\w*|once|if|should|agree\w*|given|case|need\w*|required?|unless|whether|provided|assuming|pending|wait\w*|hold|delay\w*|postpon\w*|defer\w*|schedul\w*|remind\w*|recur\w*|repeat\w*`,
].join("|")})\\b`);
/** Opomin dobi samo jasno dejanje v enem sporocilu. Karkoli lastnik doda (tudi »da«), naredi konec NI POTRJENO ali opombo, nikoli drugega poskusa. */
export const smeOpomniti = (narocila: readonly string[]): boolean => narocila.length === 1 && jasnoDejanje(narocila[0]!) !== null;

/** Prosnja modelu, ki je koncal brez narocenega dejanja: pove dejstvo, dejanje pa zahteva samo, ce ga narocilo res zahteva zdaj. `izjavi` = orodje za izjavo izida (ima ga samo naloga projekta). */
export function prosnjaZaDejanje(en: boolean, izjavi?: string): string {
  return en
    ? `No tool that would send, save or set what the order asks for has succeeded in this task. If the owner's order requires the action now, perform it with a tool; do not repeat what is already done and do not perform what the owner has cancelled or postponed. If it is not possible, ${izjavi ? `declare ni_opravljeno with ${izjavi} and ` : ""}tell the owner what is missing. If the order does not require an action now, say only that you did not perform anything. Do not claim it is done. Your answer so far is saved; do not repeat it.`
    : `V tej nalogi ni uspelo nobeno orodje, ki bi poslalo, shranilo ali nastavilo, kar zahteva naročilo. Če lastnikovo naročilo zahteva dejanje zdaj, ga izvedi z orodjem; že opravljenega ne ponavljaj, odpovedanega ali odloženega ne izvedi. Če to ni mogoče, ${izjavi ? `z ${izjavi} izjavi ni_opravljeno in ` : ""}lastniku povej, kaj manjka. Če naročilo dejanja zdaj ne zahteva, povej samo, da nisi izvedla ničesar. Ne trdi, da je opravljeno. Dosedanji odgovor je shranjen; ne ponavljaj ga.`;
}
/** Naslov porocila, ki trdi dejanje brez uspelega orodja; `ustavljena` = naloga se po prosnji za dejanje ni koncala sama. */
export function naslovBrezDejanja(en: boolean, ustavljena = false): string {
  if (ustavljena) return en
    ? "NOT CONFIRMED: the task stopped before the action you asked for was confirmed. Below is only the answer."
    : "NI POTRJENO: naloga se je ustavila, preden je bilo naročeno dejanje potrjeno. Spodaj je samo odgovor.";
  return en
    ? "NOT CONFIRMED: no tool in this task performed the action you asked for. Below is only the answer."
    : "NI POTRJENO: v tej nalogi ni uspelo nobeno orodje, ki bi izvedlo naročeno. Spodaj je samo odgovor.";
}

const strnjeno = (b: string): string => ` ${b.replace(/\s+/g, " ").trim()} `;
/** shortcut: includes je pri ponavljajocem se besedilu kvadraten, zato ponovitve v ogromnem odgovoru (do 0,1 s) ne isce; linearno iskanje sele, ce bo kdo videl podvojeno. */
const vsebuje = (v: string, k: string): boolean => k.length * (v.length - k.length) < 5e7 && v.includes(k);
/** Drugi odgovor modela (po prosnji) prvega dopolni: iz prvega se nic ne izgubi, kar drugi ponovi (vse ali enak zacetek), se ne podvoji. */
export function dopolniOdgovor(prvi: string, drugi: string): string {
  if (vsebuje(strnjeno(drugi), strnjeno(prvi))) return drugi;
  let i = 0;
  while (i < drugi.length && drugi[i] === prvi[i]) i++;
  const enako = /^[\s\S]*(?:[^\d\s][.!?]\s|\n)/.exec(drugi.slice(0, i))?.[0].length ?? 0; // samo cele povedi in vrstice
  const novo = drugi.slice(enako).trim();
  return !novo || vsebuje(strnjeno(prvi), strnjeno(novo)) ? prvi : `${prvi}\n\n${novo}`;
}

/** Narocila skupaj z vsem, kar je lastnik povedal med nalogo, po vrsti; podatek (»Prenosi«, »da«) namena ne spremeni. */
export const zOdgovori = (narocila: readonly string[], odgovori: readonly SporociloLastnika[]): SporociloLastnika[] => [...narocila, ...odgovori];

const DAN = "(?:jutri|pojutrisnjem|zvecer|nocoj|zjutraj|popoldne|opoldne|tomorrow|tonight|ponedeljek|torek|sredo|cetrtek|petek|soboto|nedeljo|(?:mon|tues|wednes|thurs|fri|satur|sun)day)", URA = "(?:\\d\\S*|pol \\S+|(?:en|dv|tr|stir|pet|sest|sedm|osm|devet|deset|enajst|dvanajst)[ei]h\\b|noon\\b|midnight\\b)";
const URNIK = new RegExp(`\\b(?:vsak\\w*|every) (?:\\S+ )?(?:dan|jutro|vecer|noc|teden|mesec|leto|uro|day|morning|evening|night|week|month|year|hour|${DAN})\\b|\\b(?:ob|at) ${URA}`, "g");
const NA_NAPRAVO = /\b(?:na|v|to|on)\s+(?:(?:moj\w*|my)\s+)?(?:telefon\w*|mobi\w*|tablic\w*|racunalnik\w*|phone|tablet|computer)\b/g;
const omenjaPosiljanje = (f: string): boolean => POSILJA.test(f) || deli(f).some((d) => UKAZ.exec(d)?.[1]);
/**
 * Narocilo rutine za presojo na koncu teka: brez urnika (ob teku je »zdaj«) in brez dostave na lastnikovo napravo (izid rutine dobi v pogovor in
 * na telefon brez orodja). undefined = rutina nikomur nicesar ne poslje ali poslje samo ob pogoju.
 */
export function narociloRutine(navodilo: string): string | undefined {
  const n = fold(navodilo).replace(URNIK, " ").replace(NA_NAPRAVO, " ").replace(/[^\S\n]+/g, " ").trim();
  return omenjaPosiljanje(n) && !/\b(?:ce|ako|ko|kadar|if|when|unless)\b/.test(n) && (!LASTNIK.test(n) || KANAL.test(n)) ? n : undefined;
}

const NASPROTJE = /\b(?:ampak|temvec|marvec|raje|namesto|but|instead|rather)\b/g, JAZ = /\b(?:sama?|jaz|sem|smo|bom|bomo|i|i'(?:ll|ve|d)|we|myself)\b/;
/** Odgovor zanika samo del dejanja (»Ne pošlji Ani, pošlji Mihu«, »Ne pošiljaj Ani, ampak Mihu«): ostanek ga hoce naprej ali pove drugega naslovnika. »Jo pokličem« opravi lastnik. `jasno` = brez zadrzka (»pošlji jutri«). */
function zamenja(c: string, zunanje: boolean, jasno = false): boolean {
  const f = uredi(c), d = deli(f), drugace = f.search(NASPROTJE) >= 0, velike = imena(c);
  const ostanek = d.filter((x) => !ODPOVE.test(x) && !/^(?:ne|nikar|not?|don'?t|do not|never)\b/.test(x)).map((x) => x.replace(NASPROTJE, " ").replace(/ +/g, " ").trim()).filter(Boolean);
  if (ostanek.length === d.length || (jasno && ostanek.some((x) => ODLOG.test(x)))) return false;
  return ostanek.some((x) => {
    const m = UKAZ.exec(x);
    if (m) return zunanje ? !!m[1] : !!(m[1] ?? m[2]);
    return !JAZ.test(x) && ((zunanje ? POSILJA : DEJANJE).test(x.replace(/\b\w+m\b/g, " ")) || (drugace && !omenjaDejanje(x) && !ODLOG.test(x) && x.split(" ").length < 4 && (x.split(" ").some((b) => velike.has(b)) || !VELELNO.test(x))));
  });
}
const ODPOVE = new RegExp(`\\b(?:ne|nikar|don'?t|do not|never) (?:\\S+ ){0,2}?(?:${DEJANJE.source})|\\b(?:preklic|odpove|pozab|cancel|forget|never ?mind)\\w*`);
/** Ucinki za naslednjo nalogo istega projekta: dejanje, ki ga je lastnik v zadnjem odgovoru o njem izrecno odpovedal, steje kot urejeno in se ne zahteva znova. */
export function ucinkiZaNaprej(narocila: readonly string[], odgovori: readonly SporociloLastnika[], u: UcinkiNaloge): UcinkiNaloge {
  const zadnji = odgovori.map(besede).filter(dotakne).at(-1);
  return zadnji !== undefined && ODPOVE.test(uredi(zadnji)) && !zamenja(zadnji, namenCilja(narocila).zunanje) && nedokazano(narocila, u) ? { zunanji: true, lokalni: true, odpovedano: true } : u;
}

/** Trditev o dejanju zunaj racunalnika, po korenu besede (»odposlano«, »plačilo je izvedeno«, »poklicala sem«, »has been sent«). */
const TRDI_ZUNANJE = /posla[ln]|\bposilja[ml]|posredova[ln]|dostav(?:il|lj)|objav(?:il|lj|a\b)|(?<!ne)placa[ln]|placil|nakaza[ln]|nakazil|naroc(?:il[aio]?\b|en)|rezervira[ln]|rezervacij|klica[ln]|\bklic\b|odgovor(?:il|jen)|odpisa[ln]|\bpisal|obvest(?:il[aio]?\b|en)|obvescen|sporoc(?:il[ai]?\b|en)|\b(?:na)?kup(?:il|lj)|\b(?:pri|od)jav(?:il|lj)|registrira[ln]|odpoveda[ln]|povab(?:il|lj)|\bodda[ln]|\bpreda[ln]|\bprejel|\b(?:od)?s(?:el|l[aio]) ven\b|\bods(?:el|l[aio])\b|\b(?:je|so) dobil|izroc(?:il|en)|(?<!z)govoril|povedal|\bjavil|kontaktiral|\bnakup|transakcij|tvit|\bdelil|deljen|na splet\b|\b(?:(?:re)?sent|sending|e-?mailed|mailed|messaged|texted|posted|published|shared|paid|payment|transferred|(?:re)?ordered|purchased|bought|booked|reserved|reservation|called|phoned|rang|replied|responded|answered|informed|notified|told|contacted|forwarded|delivered|submitted|registered|signed up|subscribed|cancell?ed|invited|dispatched|shipped|wired|pinged|donated|uploaded|purchase|transaction|spoke|talked|let \w+ know)\b/;
/** Pri vprasanju ali povzetku: tuje, preteklo, prihodnje ali zanikano je vsebina (»Ana je poslala«, »je bil plačan«, »Miha replied«); »sem poslala«, »je poslan« in »poslano« ostanejo trditev. */
const O_VSEBINI = /\b(?:bi(?:l[aeio]?|ti)?|bodo?|bo|naj|ni(?:so)?)\b.*|\b\w+l[aeio]?\b|\b(?:klic|rezervacij\w*|payment|reservation)\b|(?<=\w )(?<!\b(?:is|are|been) )(?:\w+ed|sent|paid|bought|told|rang)\b/g;
/** Resnicen stavek pod odgovorom: nejasno narocilo brez ucinka, trditev o posiljanju, ki ga ni izvedlo nobeno orodje, in manj uspelih klicev navzven, kot je narocenih razlicnih dejanj. */
export function opombaBrezUcinka(cilj: string | readonly SporociloLastnika[], u: UcinkiNaloge, en: boolean, odgovor: string): string {
  const vse = typeof cilj === "string" ? [cilj] : cilj.map(besede);
  if (u.zunanji && !u.odpovedano) {
    const narocenih = (vse.length === 1 && jasnoDejanje(vse[0]!)?.zunanja) || 0;
    if ((u.klicev ?? Infinity) >= narocenih) return "";
    return en ? `(Outgoing actions you asked for: ${narocenih}, succeeded with a tool: ${u.klicev}.)` : `(Naročena dejanja navzven: ${narocenih}, z orodjem uspela: ${u.klicev}.)`;
  }
  const n = namenCilja(cilj), nejasno = !n.zunanje && !n.lokalno && !n.besedilo;
  if (!u.lokalni && (nejasno || n.lokalno)) return en ? "(Text only: nothing was saved, sent or set.)" : "(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)";
  const trditev = (s: string) => (!n.besedilo || /\b(?:sem|smo|i|we)\b/.test(s) ? s : s.replace(O_VSEBINI, " "));
  if (!(nejasno && vse.some((c) => omenjaPosiljanje(uredi(c)))) && !fold(odgovor).split(/(?<=[.!?])\s|\n/).some((s) => TRDI_ZUNANJE.test(trditev(s)))) return "";
  return en ? "(I have not sent, posted or paid anything.)" : "(Poslala, objavila ali plačala nisem ničesar.)";
}
