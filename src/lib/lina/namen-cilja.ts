/**
 * Lina nikoli ne javi »koncano« za dejanje, ki ga ni izvedla (0.2.64, merilo 20 nalog). Naloga brez strojnih meril se je koncala z odgovorom
 * modela, tudi ce narocilo hoce dejanje (»poslji Ani …«), orodja z ucinkom pa ni uspelo nobeno. Koda zato iz lastnikovega narocila prebere,
 * kaj mora ostati za njim, in to primerja z dejanji naloge. Seznama glagolov sta zaprta: cesar ne poznata, ni ne dejanje ne besedilo, ampak
 * nejasno in dobi resnicno opombo namesto trditve.
 */
import { fold } from "./guards.ts";

/** zunanje: poslano, objavljeno, narocen klic; lokalno: sprememba ali nastavitev na racunalniku; besedilo: dovolj je odgovor. Nic od tega = nejasno. */
export type NamenCilja = { zunanje: boolean; lokalno: boolean; besedilo: boolean };
export type UcinkiNaloge = { zunanji: boolean; lokalni: boolean };

// velelnik in 2. oseba (»poslji«, »posljite«, »lahko posljes«); 1. in 3. oseba (»kako posljem«, »se odpre«) nista narocilo
const ZUNANJE = /\b(?:(?:od|pre)?poslj(?:i|ite|es|ete)|posl|posreduj(?:te|es)?|odgovor(?:i|ite|is)(?= (?:\S+ )?na (?:\S+ )?(?:e-?)?(?:mail|post|sporocil|sms))|sporoc(?:i|ite|is)|obvest(?:i|ite|is)|(?:po)?klic(?:i|ite|es)|objav(?:i|ite|is)|(?:pre)?naroc(?:i|ite|is)|kup(?:i|ite|is)|plac(?:aj|ajte|as)|nakaz(?:i|ite|es)|prijav(?:i|ite|is)|odjav(?:i|ite|is)|registrir(?:aj|ajte|as)|rezervir(?:aj|ajte|as)|prenaroc(?:i|ite|is)|odpovej(?:te)?)\b/;
const LOKALNO = /\b(?:nastav(?:i|ite|is)|dodaj(?:te|s)?(?= (?:\S+ )?(?:opomnik|dogodek|sestanek|termin|budilk))|(?:v|iz)klop(?:i|ite|is)|prizg(?:i|ite|es)|ugasn(?:i|ite|es)|(?:za|od)klen(?:i|ite|es)|(?:iz|z|po)?bris(?:i|ite|es)|odstran(?:i|ite|is)|po(?:cist|sprav)(?:i|ite|is)|premakn(?:i|ite|es)|prestav(?:i|ite|is)|preimenuj(?:te|es)?|kopir(?:aj|ajte|as)|(?:na|od)mest(?:i|ite|is)|posodob(?:i|ite|is)|(?:za|po)zen(?:i|ite|es)|ustav(?:i|ite|is)|zapr(?:i|ite|es)|odpr(?:i|ite|es)|natisn(?:i|ite|es)|prenes(?:i|ite|es)|naloz(?:i|ite|is)|shran(?:i|ite|is)|v(?:pis|nes)(?:i|ite|es)|izpoln(?:i|ite|is)|klikn(?:i|ite|es)|(?:o|s)pomn(?:i|ite|is)|(?:od)?blokir(?:aj|ajte|as)|arhivir(?:aj|ajte|as)|predvaj(?:aj|ajte|as)|utis(?:aj|ajte|as)|(?:zmanjs|povec)(?:aj|ajte|as)|daj(?:te)? (?:(?:mi|ga|jo|jih|to) ){0,2}(?:v|na)(?! (?:kratko|hitro)))\b/;
// anglesko: samo na zacetku ukaza (»open issues«, »the call«, »order status« in »I just call« niso ukaz)
const ZACETEK_EN = "(?:^|\\b(?:and|then|please|also|(?<!\\b(?:i|we|he|she|they) (?:(?:will|would|should|can|could|must|shall|do|did) )?)(?:actually|just))\\s+|\\b(?:can|could|would|will)\\s+you\\s+(?:please\\s+)?)";
const ZUNANJE_EN = new RegExp(`${ZACETEK_EN}(?:send|forward (?:this|that|the|my|it|them|all|\\S+'s)|reply to (?:\\S+ ){0,3}(?:e-?mail|mail|message|text)|e-?mail|call(?! (?:log|status|history|details|summary|number(?! \\d))\\b)|order(?! (?:log|status|history|details|summary|number)\\b)|phone|publish|post|buy|pay|transfer|register|sign\\s+(?:me|us)\\s+up|book|reserve|notify|cancel)\\b`);
const LOKALNO_EN = new RegExp(`${ZACETEK_EN}(?:set|turn\\s+(?:on|off)|switch\\s+(?:on|off)|enable|disable|delete|remove|erase|move|rename|copy|install|uninstall|update|run(?! the numbers)|start|stop|close|open|print|download|upload|save|fill|enter|click|remind|add(?= (?:an?|the) (?:\\S+ )?(?:event|reminder|appointment|meeting|alarm)\\b)|block|unblock|archive|lock|unlock)\\b`);
const NAGOVOR = String.raw`(?:(?:lina|prosim|please|hej|hey|zdaj|najprej|samo|mi|nam|se|in|ter|nato|potem|and|then|but|just|ali|a|pa)[\s,]+)*`;
/**
 * Del narocila, ki je izpolnjen z odgovorom: branje, iskanje, razlaga, racun, vprasalnica. »povej« in »tell« samo, ce je naslovnik lastnik
 * (»povej Ani, da zamujam« je sporocilo).
 */
const BERE = new RegExp(`^${NAGOVOR}(?:(?:razloz|pojasn|opis|povzem|primerj|nastej|prever|pogle|pregle|preber|beri|poisc|najd|izracunaj|sestej|ocen|analizir|preved|svetuj|predlag(?!\\w* \\w+[iu]\\b)|priporoc(?!\\w* \\w+[iu]\\b)|pokaz|ugotov|razisc|poslusaj|zanima|kolik|kolk|kater|ker[aei]|kaksn|cigav|explain|describe|summari[sz]|compar|check|look|review|find|calculat|estimat|analy[sz]|translat|advis|show|research|suggest|recommend)\\w*`
  + "|povej(?=$| (?:mi|nam|kaj|kako|kdo|kje|kdaj|zakaj|kolik\\w*|kolk|kater\\w*|ker[aei]|ali|o|na|v|iz|po|se)\\b)|tell (?:me|us)|(?:kaj|kdo|kako|kje|kdaj|zakaj|kam|je|so|ima|sem|si|list|read|what|who|how|where|when|why|which|whose|is|are|was|were|does|do(?! not)|did|has|have|should)\\b)");
/** »bi poslala …?«, »mi lahko rezervirate …?«: prosnja, ceprav je zapisana kot vprasanje. */
const PROSI = new RegExp(`^${NAGOVOR}(?:(?:bi|lahko|si lahko|bi lahko|can|could|would|will)\\b)`);
/** Vljudna oblika brez »mi« in z najvec eno besedo za glagolom (»can you send mail?«) je lahko vprasanje o zmoznosti: nejasno, z resnicno opombo. */
const ZMOZNOST = /^(?:(?!mi |nam |me |us )\S+\s+){0,3}?(?:lahko|can you|could you|would you|will you)\s+(?!mi |nam |prosim |please )\S+(?:\s+\S+)?$/;
/** »ničesar ne pošlji«, »do not delete anything«: prepoved ne zahteva dejanja. »ali moram …« je vprasanje tudi brez vprasaja. */
const NEGIRANO = new RegExp(`^${NAGOVOR}(?:(?:ga|jo|jih|ju|to|mu|ji|jim|it|them)\\s+)?(?:do not|don'?t|never|without|ne|nikar|nikoli|nicesar|nic|brez)\\b`);
const ALI = /^(?:(?:lina|hej|hey)[\s,]+)?ali\s+(?!(?:mi |nam )?(?:lahko|bi)\b)/;
/** Dopolnilo brez ukaza (»na kratko«, »hvala«, »z ddv«): slovenski velelnik se konca na -i ali -j(te), prva oseba (»in odpišem«) na -am, -em, -im. */
const JE_VELELNIK = /(?:[^\W\d_](?:i|j)|(?:i|j)te|\w{3,}[aei]m)$/;
const NI_VELELNIK = /^(?:danes|jutri|vceraj|zdaj|ti|ji|mi|vi|oni|vsi|ki|si|bi|ni|tudi|kaj|pri|proti|najbolj|manj|vec|zadnji|prvi|drugi|moji|tvoji|njeni|vseeno|hvala|prosim|program|sistem|problem|telegram|najem|prevzem|vsem|njim|katerim)$/;
const ZACETEK_ANGLESKI = /^(?:\S+\s+){0,2}?(?:tell|explain|describe|summari[sz]\w*|compare|list|check|look|review|read|find|calculate|estimate|analy[sz]e|translate|advise|show|research|what|who|how|where|when|why|which|is|are|does|do|did|has|have)\b/;
const DOPOLNILO_EN = /^(?:(?:the|a|an|my|our|your|its|their|all|any|some|both|to|for|in|of|with|from|by)\b.*|today|tomorrow|please|thanks|thank you|briefly|too|also)$/;
const ZANIKANO = /\b(?:ne|nikar|nikoli|nic|nicesar|brez|don'?t|do not|never|without|not)\s+(?:\S+\s+){0,2}$/;
/** »zakaj se ustavi«, »kako se izklopi«, »ki poslje«: velelnik in 3. oseba sta enaka, za vprasalnico ali veznikom pa ni ukaza. */
const ODVISNO = /\b(?:kaj|kako|kdo|kje|kdaj|zakaj|kam|kolik\w*|kater\w*|kaksn\w*|cigav\w*|ki|ko|ce|ker|da|ali(?!(?: \w+)? lahko)|what|how|who|where|when|why|which|whether|if|that)\b/;
/** »Zelim, da poklices Ano«: 2. oseba za »da« je prosnja. */
const PROSNJA = /(?:^|\s)da (?:\S+\s+){0,4}\w+(?:s|te)$/;

/**
 * Naslovnik je lastnik (»pošlji mi povzetek«, »mi sporoči vsoto«): odgovor je ze dostava. Z navedenim kanalom ali napravo je posiljanje, s poznejsim
 * casom ali dogodkom opomnik ali rutina (lokalno); »ko koncas« je konec te naloge. Kar ostane, je nejasno: resnicna opomba, nikoli »ni potrjeno«.
 */
const LASTNIKU = /(?:^|\s)(?:mi|nam|me|nas)\s+(?:(?:ga|jo|jih|to|lahko|bi|prosim|tudi|nato|takoj)\s+)*(?:od)?(?:poslj\w*|posl|sporoc\w*|obvest\w*)\b|\b(?:poslj\w*|posl|sporoc\w*|obvest\w*|send|notify)\s+(?:mi|nam|me|nas|us)\b/;
const KANAL = /\b(?:na|po|prek|preko|v|to|by|via|on|through)\s+(?:(?:moj\w*|svoj\w*|nas\w*|my|our|the)\s+)?(?:e-?mail\w*|mail\w*|e-?post\w*|post[oi]|sms\w*|whats\s?app\w*|viber\w*|telegram\w*|signal\w*|slack\w*|teams\w*|messenger\w*|telefon\w*|mobi\w*|tabli\w*|naprav\w*|racunalnik\w*|prenosnik\w*|televiz\w*|tv|phone|tablet|laptop|computer)\b|\b(?:mi|nam|me|us)\s+(?:(?:en|eno|a|an)\s+)?(?:e-?mail|mail|e-?posto|sms)\b/;
const POZNEJE = /\bvsak\w* (?:\w+ )?(?:dan|jutro|vecer|noc|teden|mesec|leto|uro|ure|minut\w*|ponedeljek|torek|sredo|cetrtek|petek|soboto|nedeljo)\b|\bevery\b|(?:^|\b(?:mi|nam|me|nas|us) )(?:danes |jutri |pojutrisnjem |today |tomorrow )?(?:jutri\b|pojutrisnjem\b|zvecer\b|nocoj\b|zjutraj\b|popoldne\b|ob \d|cez \S+|v (?:ponedeljek|torek|sredo|cetrtek|petek|soboto|nedeljo)\b|tomorrow\b(?!')|tonight\b(?!')|at \d|in (?:an?|\d+) (?:minute|hour|day)|on (?:mon|tues|wednes|thurs|fri|satur|sun)day\b)|\b(?:ko|kadar|kadarkoli|cim)\b(?! (?:\S+ ){0,3}?(?:(?!cas\b)\w+[aei]s\b|bos\b|konc|gotov|narejen|opravljen|pripravljen|zakljuc))|\b(?:when|whenever|once|as soon as)\b(?! (?:\S+ ){0,3}?(?:you|done|finished|ready|complete)\b)/;

/** »sporoči mi vsoto«, »povej znesek«, »let me know how much …«: odgovor je celotno narocilo. Datoteka, cas ali pogoj: morda je treba se kaj, zato nejasno. */
const JE_ODGOVOR = "(?:kaj|kako|kdo|kje|kdaj|zakaj|kam|kolik\\w*|kolk\\w*|kater\\w*|kaksn\\w*|vsot\\w*|znes\\w*|cen[aeo]|datum\\w*|rok[ei]?|vremensk\\w*|napoved\\w*|temperatur\\w*|razlik\\w*|rezultat\\w*|izid\\w*|povzet\\w*|seznam\\w*|stanj[eau]|stevil\\w*|podatk\\w*|novic\\w*|bistv\\w*|mnenj\\w*|what|who|how|where|why|which|summary|list|overview|results?|totals?|sum|prices?|forecast|news|status|points)\\b";
const DOSTAVI = new RegExp(`\\b(?:(?:mi|nam|me|nas)\\s+)(?:sporoci\\w*|javi\\w*|obvesti\\w*|posl(?:ji\\w*)?)\\s+(?:\\S+\\s+){0,2}?${JE_ODGOVOR}|\\b(?:sporoci\\w*|javi\\w*|obvesti\\w*|posl(?:ji\\w*)?|send|let)\\s+(?:mi|nam|me|nas|us)\\s+(?:know\\s+)?(?:\\S+\\s+){0,2}?${JE_ODGOVOR}|\\bpovej\\s+(?:(?:tudi|samo|skupno|skupni|na kratko)\\s+)*${JE_ODGOVOR}`);
/** »obvesti me, kaj je novega«: vejica je razdelila prosnjo in vprasanje. */
const DOSTAVI_KONEC = /\b(?:sporoci\w*|javi\w*|obvesti\w*|let (?:me|us) know|(?:sporoci\w*|javi\w*|obvesti\w*) (?:mi|nam|me|nas))$/;
const NE_ZADOSCA = /\b(?:datotek[oe]|slik[oe]|fotografij[oe]|posnet(?:ek|ke)|prilog[oe]|files?|photos?|pictures?|attachments?|jutri|pojutrisnjem|zvecer|nocoj|zjutraj|popoldne|opoldne|ob|cez|ponedeljek|torek|sredo|cetrtek|petek|soboto|nedeljo|ko|kadar|kadarkoli|ce|cim|dokler|pozneje|kasneje|redno|sproti|tomorrow|tonight|later|when|whenever|if|once|at \d+)\b/;

/**
 * Dejanje pod pogojem (»če je disk poln, izbriši …«, »pošlji ga, ko pride«) ali posiljanje ob poznejsem casu (»jutri ob 8 pošlji Ani račun«): Lina ga
 * v tej nalogi morda prav nicesar ne sme izvesti, zato je nejasno: brez poziva »izvedi«, z resnicno opombo. »ko koncas« je konec te naloge.
 */
const VEZNIK = "(?:razen ce|ce|ako|kadar|ko|cim|if|when|whenever|once(?! (?:a|per|every)\\b)|unless|as soon as)(?! (?:konca|zakljuci|naredi|bos gotov|you'?re (?:done|finished)|you (?:are )?(?:done|finish)|done|finished))";
const POGOJ = new RegExp(`^${NAGOVOR}${VEZNIK}\\b`);
const POGOJ_V_DELU = new RegExp(`\\s${VEZNIK}\\s`);
/** »če lahko«, »ko utegneš«, »if you can«: vljudnost, ne pogoj; velja samo cela (»če lahko plačam jutri« je pogoj). */
const VLJUDNO = /\b(?:(?:ce|ako|ko|kadar|cim) (?:bos )?(?:lahko|ti pase|nimas nic proti|ti je vseeno|si (?:tako )?prijazn\w+|se (?:le )?da|ti (?:ni|ne bo) (?:pre)?tezko|je (?:to )?mogoce|ti uspe|zmores|utegnes|utegnila?|(?:si )?(?:nared|pripravljena?|prosta?)|(?:imas|imela?) (?:cas|trenutek|minuto))|(?:if|when|whenever|once|as soon as) (?:(?:it'?s |it is )?possible|you(?:'re| are) (?:ready|free)|you (?:can|could|would|don'?t mind|(?:have|get) (?:(?:a|some) )?(?:time|minute|moment|chance|second))))$/;
const DAN = "(?:jutri|pojutrisnjem|zvecer|nocoj|zjutraj|popoldne|opoldne|tomorrow|tonight|ponedeljek|torek|sredo|cetrtek|petek|soboto|nedeljo|(?:mon|tues|wednes|thurs|fri|satur|sun)day)";
const URA = "(?:\\d\\S*|pol \\S+|(?:en|dv|tr|stir|pet|sest|sedm|osm|devet|deset|enajst|dvanajst)[ei]h\\b|noon\\b|midnight\\b)";
const CAS_DEJANJA = new RegExp(`\\b(?:${DAN}\\b|(?:ob|at) ${URA}|cez \\S+ (?:\\S+ )?(?:ur|min|dni|dan|teden|tedn|mesec)|in (?:an?|\\w+) (?:min|hour|day|week)|vsak\\w* |every )`);
/** »za jutri ob 19«, »do petka«, »sestanek v petek ob 9«: cas predmeta, rok ali tema, ne cas dejanja. Pri rezervaciji in narocilu je cas vedno predmet. */
const DOGODEK = "(?:sestan\\w*|vabil\\w*|termin\\w*|srecanj\\w*|dogod\\w*|kosil\\w*|vecerj\\w*|zabav\\w*|meetings?|invit\\w*|appointments?|lunch|dinner|events?|party)";
const CAS_PREDMETA = new RegExp(`\\b(?:(?:za|do|o|od|for|by|until|from|about|due) (?:(?:last|next|this) )?${DAN}\\b|${DOGODEK} (?:(?:v|on) )?(?:${DAN}\\b|(?:ob|at) ${URA}))(?: ${DAN}\\b)?(?: (?:ob|at) \\S+)?`, "g");
const REZERVIRA = /^(?:rezervir|(?:pre)?naroc|kup|prijav|registrir|book|reserve|order|buy|register)/;
/** Vsebina sporocila (»…, da jutri zamujam«) ni cas ali pogoj dejanja. */
const brezVsebine = (d: string) => d.replace(/\s(?:da|naj|that|saying|asking|telling)\s.*$/, "").replace(VLJUDNO, "").trim();

/** Deli povedi, ki veljajo samo ob pogoju: za uvodnim pogojem vsi, pred dodanim samo zadnji. */
function pogojniDeli(d: string[]): Set<number> {
  const i = d.findIndex((x) => POGOJ.test(x) && !VLJUDNO.test(x));
  if (i < 0 || d.slice(0, i).some((x) => /^(?:da|naj|that)\b/.test(x))) return new Set();
  if (i && [ZUNANJE, LOKALNO, ZUNANJE_EN, LOKALNO_EN].some((re) => re.test(d[i - 1]!))) return new Set([i - 1]);
  return new Set(d.map((_, j) => j).filter((j) => j > i));
}

/** Urejanje dela besedila (»izbriši drugi odstavek«) je delo v odgovoru; na racunalniku je sele, ko narocilo omenja datoteko, program ali napravo. */
const UREJA = /(?:bris\w*|odstran\w*|premakn\w*|prestav\w*|preimenuj\w*|posodob\w*|izpoln\w*|vpis\w*|vnes\w*|daj.*|delete|remove|erase|move|rename|update|fill|enter)$/;
const DEL_BESEDILA = /\b(?:odstav\w*|stav(?:ek|k\w*)|besed\w*|poved\w*|naslov\w*|alinej\w*|vejic\w*|uvod\w*|vrzel\w*|prazn\w+ mest\w*|tabel\w*|paragraphs?|sentences?|words?|titles?|headings?|text|blanks?|table)\b/;
const NA_RACUNALNIKU = /\b(?:datotek\w*|dokument\w*|map[aeio]\w*|odlozisc\w*|disk\w*|namiz\w*|telefon\w*|tablic\w*|racunalnik\w*|zaslon\w*|okn\w*|program\w*|aplikacij\w*|koledar\w*|stik\w*|opomnik\w*|mail\w*|e-?mail\w*|e-?post\w*|post[aeio]|sporocil\w*|belezk\w*|excel\w*|word(?:u|a|om)|writer\w*|calc\w*|pdf|docx?|xlsx?|od[ts]|txt|csv|md|rtf|pptx?|html?|files?|folders?|documents?|clipboard|desktop|spreadsheet|calendar|contacts?|notes?|app|window|screen|(?:spletn\w+|web) ?\w*|obraz(?:ec|c\w*)|form)\b/;

/** Glagoli, za katerimi stoji vsebina, ne ukaz: »zapiši: kupi mleko«, »opomni me pokliči Ano«, »prevedi: pošlji račun«. */
const VSEBINSKI = "opomn\\w*|spomn\\w*|budilk\\w*|zapis\\w*|belez\\w*|(?:v|na|do)pis\\w*|dodaj\\w*|seznam\\w*|osnut\\w*|sestav\\w*|remind\\w*|notes?|write|draft|add|lists?";
const PRED_VSEBINO = new RegExp(`\\b(?:${VSEBINSKI})\\b`);
/** Za dvopicjem je vsebina tudi pri branju, popravku besedila in vsakem ukazu; »naredi naslednje:«, »prosim:« in »nujno:« uvedejo ukaze. */
const UVOD_VSEBINE = new RegExp(`\\b(?:${VSEBINSKI}|popravi\\w*|skrajsaj\\w*|podaljsaj\\w*|izboljsaj\\w*|preoblikuj\\w*|prepis\\w*|lektorir\\w*|rewrite|rephrase|shorten|proofread|correct|fix|improve)\\b`);
const PRILEPLJENO = /\b(?:ta|to|tole|tega|te|spodnj\w*|naslednj\w*|this|these|the following|below)\b/;
/** Cista predelava besedila: vsebina za dvopicjem je v celoti podatek. Pri »preveri račun: …« je za dvopicjem lahko tudi ukaz (nejasno). */
const SAMO_BESEDILO = /\b(?:preved|povzem|razloz|pojasn|lektorir|translat|summari[sz]|explain)/;
const SPET_UKAZ = /^(?:in )?(?:nato|potem|zatem|na koncu|then|and then|after that|finally)\b/;
/** Pripisi kode v cilju projekta (asistent-pogovor.server.ts, projekt.ts razdeliNarocilo) niso lastnikove besede. */
const PRIPIS = /\n\n\[(?:Pripravljena delovna mapa: |Nadaljevanje naročila |The rest of the request )[^\n]*\]/g;

/** Deli narocila: brez navedkov in podane vsebine (tuje besedilo ni ukaz), po povedih in vezniku. skrito = podana vsebina, ki ni nujno samo besedilo. */
function deli(cilj: string): { ukazi: string[]; pogojni: Set<number>; skrito: string } {
  const cisto = fold(cilj.replace(/»[^»«]*«|«[^»«]*»|“[^“”]*”|„[^„“”]*[“”]|"[^"\n]*"/g, " ")).replace(/[ \t]+/g, " ");
  const ukazi: string[] = [];
  const pogojni = new Set<number>();
  let skrito = "";
  let vsebina: false | "besedilo" | "nejasno" = false;
  for (const [st, odsek] of cisto.split(/\n\s*\n/).entries()) {
    // »povzemi ta dopis«, prazna vrstica, dopis
    if (st === 1 && !vsebina && ukazi.length && BERE.test(ukazi[0]!) && PRILEPLJENO.test(ukazi.join(" "))) vsebina = "nejasno";
    for (const surova of odsek.split(/[.!?;\n]+\s*/)) {
      const poved = surova.trim();
      if (vsebina && !SPET_UKAZ.test(poved)) {
        if (vsebina === "nejasno") skrito += ` ${poved}`;
        continue;
      }
      vsebina = false;
      const j = poved.search(/:(?=\s|$)/);
      const uvod = j > 0 ? poved.slice(0, j).trim() : "";
      if (uvod && (BERE.test(uvod) || UVOD_VSEBINE.test(uvod) || ZUNANJE.test(uvod) || LOKALNO.test(uvod) || LOKALNO_EN.test(uvod) || ZUNANJE_EN.test(uvod))) {
        vsebina = SAMO_BESEDILO.test(uvod) ? "besedilo" : "nejasno";
        if (vsebina === "nejasno") skrito += ` ${poved.slice(j + 1)}`;
      }
      let sledi = false; // »opomni me pošlji račun in pokliči servis«: tudi drugi del je vsebina opomnika
      const deliPovedi = (vsebina ? uvod : poved).split(/:\s*|,\s*|\s+(?:in|ter|nato|potem|pa|ampak|temvec|and|then|but)\s+(?=\S)/).map((x) => x.trim()).filter(Boolean);
      const obPogoju = pogojniDeli(deliPovedi);
      for (const [j, d] of deliPovedi.entries()) {
        if (obPogoju.has(j)) pogojni.add(ukazi.length);
        const m = PRED_VSEBINO.exec(d);
        const zacetek = m ? m.index + m[0].length : 0;
        const ukaz = m ? [ZUNANJE, LOKALNO].map((re) => re.exec(d.slice(zacetek))?.index ?? Infinity).reduce((a, b) => Math.min(a, b)) : Infinity;
        if (sledi || ukaz !== Infinity) {
          skrito += ` ${sledi ? d : d.slice(zacetek + ukaz)}`;
          if (!sledi) ukazi.push(d.slice(0, zacetek + ukaz).trim());
          sledi = true;
        } else ukazi.push(d);
      }
    }
  }
  return { ukazi, pogojni, skrito };
}

const PREKLICE = /\b(?:ne|nikar|don'?t|do not)\s+(?:\S+\s+){0,2}?(?:poslj|posilj|sporoc|obvest|obvesc|objav|klic|poklic|naroc|kup|plac|rezervir|bris|izbris|send|call|publish|order|buy|pay|book|delete)|\b(?:preklic\w*|pocakaj\w*|cancel|stop|wait)\b/;

/** Umik ali odlog brez glagola dejanja: »ne rabi«, »pozabi«, »ne zdaj«, »never mind«. */
const UMIK = /^(?:ne rabi\w*|ni (?:vec )?treba|raje ne|pozabi\w*|never ?mind|forget (?:it|that)|leave it|ne (?:zdaj|se|danes)|not (?:now|yet|today)|kasneje|pozneje|later)\b/;
/** Medmet pred novim ukazom (»počakaj, pošlji ga še Ani«) ali sam umik (»cancel the email«); brez njega »počakaj do jutri in pošlji« ostane umik. */
const MEDMET = /^(?:cancel(?: (?:it|that|this|the \w+))?|stop(?: it| that)?|wait|pocakaj\w*|preklici\w*)\s*(?:[,.!]+\s*|$)/;
const ODLOZI = /^(?:wait|pocakaj\w*|preklici\w*|stop|cancel(?! (?:my|our|your)\b))\b/;

/** Eno narocilo ali vec lastnikovih sporocil po vrsti (cilj in poznejsa dopolnila): zadnja beseda velja, »ne pošiljaj še« prejsnje dejanje umakne. */
export function namenCilja(cilj: string | readonly string[]): NamenCilja {
  if (typeof cilj === "string") {
    const { zunanje, lokalno, besedilo } = namenSporocila(cilj);
    return { zunanje, lokalno, besedilo };
  }
  return cilj.slice(1).reduce<NamenCilja>((prej, c) => {
    const f = fold(c.replace(PRIPIS, "")).trim();
    if (UMIK.test(f) || PREKLICE.test(f)) {
      const novo = f.replace(MEDMET, "");
      return ODLOZI.test(novo) ? NEJASNO : { ...namenCilja(novo), besedilo: false };
    }
    const n = namenSporocila(c);
    // »jutri ob 8 ga pošlji«: takojsnje posiljanje iz prejsnjega sporocila ne velja vec
    if (n.odlozeno) return { zunanje: n.zunanje, lokalno: n.lokalno, besedilo: false };
    const zunanje = prej.zunanje || n.zunanje, lokalno = prej.lokalno || n.lokalno;
    return { zunanje, lokalno, besedilo: !zunanje && !lokalno && prej.besedilo && n.besedilo };
  }, cilj.length ? namenCilja(cilj[0]!) : NEJASNO);
}
const NEJASNO: NamenCilja = { zunanje: false, lokalno: false, besedilo: false };

/** odlozeno: posiljanje ob poznejsem casu ali dejanje pod pogojem. */
function namenSporocila(surov: string): NamenCilja & { odlozeno: boolean } {
  const cilj = surov.replace(PRIPIS, "");
  const { ukazi: vsi, pogojni, skrito } = deli(cilj);
  const vse = vsi.join(" ");
  const ima = (d: string, re: RegExp): RegExpExecArray | null => {
    const m = re.exec(d);
    if (!m) return null;
    const pred = d.slice(0, m.index);
    return !ZANIKANO.test(pred) && (!ODVISNO.test(pred) || PROSNJA.test(pred + m[0])) && !(PROSI.test(d) && ZMOZNOST.test(d)) ? m : null;
  };
  let zunanje = false, lokalno = false, odlozeno = false;
  for (const [i, d] of vsi.entries()) {
    const jedro = brezVsebine(d);
    const obPogoju = pogojni.has(i) || POGOJ_V_DELU.test(jedro);
    const posli = ima(d, ZUNANJE) ?? ima(d, ZUNANJE_EN);
    if (posli) {
      if (LASTNIKU.test(d) && POZNEJE.test(`${d} ${vsi[i + 1] ?? ""}`)) lokalno = true; // rutina ali opomnik
      else if (!LASTNIKU.test(d) || KANAL.test(d)) {
        if (obPogoju || (!REZERVIRA.test(posli[0].trim()) && CAS_DEJANJA.test(jedro.replace(CAS_PREDMETA, "")))) odlozeno = true;
        else zunanje = true;
      }
    }
    const m = ima(d, LOKALNO) ?? ima(d, LOKALNO_EN);
    // »fill in the blanks«: angleski »in« je razdelil glagol in predmet
    const predmet = m && d === m[0] ? `${d} ${vsi[i + 1] ?? ""}` : d;
    if (m && !(UREJA.test(m[0]) && DEL_BESEDILA.test(predmet) && !NA_RACUNALNIKU.test(vse))) {
      if (obPogoju) odlozeno = true;
      else lokalno = true;
    }
  }
  if (zunanje || lokalno || odlozeno || !vsi.length) return { zunanje, lokalno, besedilo: false, odlozeno };
  // besedilo je samo, kar je v CELOTI branje, vprasanje, prepoved ali dopolnilo: en sam neznan ukaz (»preberi mail in odgovori«) pomeni nejasno
  const lastniku = (d: string, i: number): boolean => {
    const cel = DOSTAVI_KONEC.test(d) ? `${d} ${vsi[i + 1] ?? ""}` : d;
    return (DOSTAVI.test(cel) || (cel !== d && BERE.test(vsi[i + 1] ?? ""))) && !NE_ZADOSCA.test(vse);
  };
  const beseda = (d: string, i = vsi.indexOf(d)) => BERE.test(d) || NEGIRANO.test(d) || ALI.test(d) || lastniku(d, i);
  const anglesko = ZACETEK_ANGLESKI.test(vsi[0]!);
  const dopolnilo = (d: string) => (anglesko ? DOPOLNILO_EN.test(d) : d.split(" ").every((b) => NI_VELELNIK.test(b) || !JE_VELELNIK.test(b)));
  const prvi = !PROSI.test(vsi[0]!) && (beseda(vsi[0]!) || /\?\s*$/.test(cilj));
  return { zunanje, lokalno, odlozeno, besedilo: prvi && !ZUNANJE.test(skrito) && !LOKALNO.test(skrito) && vsi.slice(1).every((d) => beseda(d) || dopolnilo(d)) };
}

/** Narocilo hoce dejanje, nalogi pa manjka uspelo orodje s takim ucinkom: »opravljeno« je samo trditev modela. */
export function nedokazano(cilj: string | readonly string[], u: UcinkiNaloge): boolean {
  const { zunanje, lokalno } = namenCilja(cilj);
  return (zunanje && !u.zunanji) || (lokalno && !u.zunanji && !u.lokalni);
}

/** Nejasno narocilo brez vsakega ucinka: resnicen stavek pod odgovorom (osnutek ni poslan, seznam ni shranjen). */
export function opombaBrezUcinka(cilj: string | readonly string[], u: UcinkiNaloge, en: boolean): string {
  const n = namenCilja(cilj);
  if (u.zunanji || u.lokalni || n.zunanje || n.lokalno || n.besedilo) return "";
  return en ? "(Text only: nothing was saved, sent or set.)" : "(Samo besedilo: ničesar nisem shranila, poslala ali nastavila.)";
}
