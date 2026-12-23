/**
 * Dovoljenje iz naročila (lastnik 22. 12. 2026: »Lina lahko dobi dovoljenje … tudi iz konteksta, kjer uporabnik pričakuje, da bo to Lina
 * naredila, in ni potrebno posebej dovoljenje«). Zaprti svet: dovoljeno je samo, kar je v lastnikovih besedah v znani obliki (»popravi ~/x«,
 * »v mapi X naredi …«, »shrani v x.csv«), vse drugo ostane vprašanje. Omejitev (»ne spreminjaj«, »prej vprašaj«, »samo preglej«) kjer koli v
 * sporočilu dovoljenje vzame. Sem gredo SAMO lastnikove besede, nikoli cilj modela ali vsebina datotek, strani in sporočil.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { mejeOrodijOrkestratorja, razlogMape } from "./claude-naloge.server.ts";
import { kanonicno, krajiVBesedilu, omenjeneMape, vpisaneMape, zNarekovaji } from "./delovna-mapa.server.ts";
import { fold } from "./guards.ts";
import { casovniCleni, jeAngleski } from "./ponavljanje-cas.ts";
import { MERE, MESECI, OSEBKI, OSEBKI_EN, PODREDNI, PREDLOGI, PRISLOV, UKAZI_EN, VALUTE, VEZI, VPRASALNICE, oblika } from "./ponavljanje-besede.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { opisKoraka, vprasanjePresoje, type KorakPresoje, type Presodi, presojevalec } from "./presoja-narocila.server.ts";
import { NEDOKAZANO, POTRJENO } from "./projekt.ts";
import { beSplet } from "./spletne-aplikacije.ts";
import { OBSEG_ISKANJA, prikazanoIskanje } from "./stavek-dejanja.ts";
import { nacinZasebnega } from "./zasebno-varovala.server.ts";

/**
 * Datoteka ali mapa z vsem v njej; `ime` = samo datoteke s tem imenom v `pot`. ustvari: samo datoteke, ki jih še ni (»v mapi X naredi tabelo«),
 * dodaj: obstoječe vrstice ostanejo, spremeni: naročene so prav spremembe vrstic.
 */
type Kraj = { pot: string; ime?: string; razred: Razred; /** Naročilo ima izjemo: nove datoteke samo v mapi sami, ne v njenih podmapah. */ vrh?: true };
/** Premik ali preimenovanje: `sam` = premakniti se sme tudi povedana mapa sama (»premakni ~/x v ~/y«), sicer samo to, kar je v njej. */
type Premik = { /** Samo datoteke te vrste (»premakni slike iz ~/x«). */ vrsta?: RegExp | null; iz: Array<{ pot: string; sam: boolean }>; v: string[] };
type Narocilo = { kraji: Kraj[]; premiki: Premik[] };
/**
 * kraji: kamor naročilo piše; premiki: od kod in kam premika; omenjeni: vsi povedani (tudi viri za branje); izvzeti: »razen ~/x«, »pismo.txt pa ne« (pot ali ime).
 * skripte: null = skripte ne sme pognati brez vprašanja, sicer kraji iz opisa naročene skripte (»ki preimenuje slike v ~/x«), če je naročen zagon.
 */
export type Naroceno = Narocilo & { omenjeni: Kraj[]; izvzeti: string[]; viri: Viri; skripte: (Narocilo & { zagon: boolean }) | null; /** Lina sme delati v svoji novi mapi (ni »prej me vprašaj« ali »počakaj«). */ svoje: boolean;
  /** Vsi povedani kraji in datoteke, ne glede na to, ali je stavek razumljen: meja za presojo. */ povedani: string[];
  /** Izrecen »ne«, »samo poglej« ali »prej me vprašaj«, za katerim ni novega naročila: tega presoja ne odpre. */ ustavi: boolean; /** Enako za »ne premikaj«. */ brezPremika: boolean };
/**
 * Kaj sme biti vir kopije ali prenos s strani. `beseda`: kar naročilo o datoteki ali mapi (pot ali ime) pove, po vrsti; velja zadnje. `nocemo`: besede iz delov, ki
 * kaj zavrnejo (»pisem pa ne«). `mape`: mape, ki so vir z vsem v njih; ob imenovani datoteki (»kopiraj a.txt iz ~/x«) je mapa samo njen kraj.
 */
type Viri = { beseda: Array<{ kaj: string; sme: boolean; /** »pismo.txt iz ~/x«: samo v tej mapi. */ v?: string[] }>; nocemo: string[]; /** Besede ohranitve (»original pusti«): izvzamejo le datoteko s tako besedo v imenu. */ morda: string[]; mape: Array<{ pot: string } & Predmet>; /** Od kod naročilo kopira: datoteka, najdena drugje, ni vir. */ od: string[]; omembe: Omemba[]; /** Kopija brez svojega predmeta (»kopiraj ga v ~/y«) govori o prejšnjem sporočilu. */ nazaj: boolean };
/** Beseda (»pisma«), ime ali pot, kot jo sporočilo omeni: predmet kopije (true), jasen ukaz o drugem (null) ali karkoli drugega (false). */
type Omemba = { kaj: string; beseda: boolean; sme: boolean | null; /** Predmet kopije: mape, iz katerih kopira. */ v?: string[] };
/** Kaj naročilo hoče iz mape: samo datoteke te vrste (»slike«) ali vse; opisano = določen predmet (»pogodbe«), ki ga preveri samo ime. */
type Predmet = { vrsta: RegExp | null; opisano: boolean };
type Okolje = { /** Dovoljene mape in datoteke. */ dovoljene: readonly string[]; dom: string; vpisane?: readonly string[]; /** Mapa naloge, ki jo je lastnik potrdil z listino. */ mapa?: string | null; /** Datoteke, ki jih je v tej nalogi našlo iskanje po imenu. */ najdene?: readonly string[] };
const RAZREDI = ["ustvari", "dodaj", "spremeni"] as const;
type Razred = (typeof RAZREDI)[number];

const mnozica = (t: string): ReadonlySet<string> => new Set(t.split(" "));
/** Glagoli naročila. ukaz = velelnik; »popraviš«, »popravila«, »spreminjati« štejejo samo ob »lahko«, »bi«, »dovolim«. */
const GLAGOLI: ReadonlyMap<string, { razred: Razred; ukaz: boolean }> = new Map<string, { razred: Razred; ukaz: boolean }>(
  ([
    ["spremeni", "popravi spremeni posodobi uredi dopolni izpolni predelaj preuredi preoblikuj prilagodi skrajsaj podaljsaj izboljsaj nadgradi dokoncaj dogradi razsiri poenostavi lektoriraj optimiziraj osvezi zamenjaj spreminjaj popravljaj urejaj dopolnjuj posodabljaj refaktoriraj formatiraj pospesi uskladi pomanjsaj povecaj zmanjsaj skrci obrezi zasukaj posvetli potemni ostevilci"],
    ["dodaj", "dodaj dopisi vpisi vnesi vstavi pripisi dodajaj vgradi"],
    ["ustvari", "naredi ustvari napisi zapisi shrani sestavi pripravi izdelaj napravi zgradi izvozi zabelezi kopiraj skopiraj prekopiraj prenesi odlozi daj spravi prepisi pretvori zdruzi razdeli"],
  ] as const).flatMap(([razred, osnove]) => osnove.split(" ").flatMap((b) => {
    const druge = /pisi$/.test(b) ? ["es", "al", "ala", "ali", "ati"] : /nesi$/.test(b) ? ["es", "el", "la", "li", "ti"] : /i$/.test(b) ? ["is", "il", "ila", "ili", "iti"] : /uj$/.test(b) ? ["jes"] : ["s", "l", "la", "li", "ti"];
    return [...[b, `${b}te`].map((x) => [x, { razred, ukaz: true }] as const), ...druge.map((k) => [b.slice(0, -1) + k, { razred, ukaz: false }] as const)];
  })),
);
const GLAGOLI_EN: ReadonlyMap<string, Razred> = new Map(([
  ["spremeni", "fix correct change update edit modify improve refactor rewrite adjust extend complete finish fill replace cleanup resize crop rotate shrink enlarge"],
  ["dodaj", "add append insert"],
  ["ustvari", "create make write save build generate prepare produce draft store export put copy place download convert merge combine split"],
] as const).flatMap(([r, v]) => v.split(" ").map((x) => [x, r] as const)));
/** »pretvori ~/x.docx v PDF«, »združi CSV v ~/x«: nova datoteka nastane ob viru. */
const OB_VIRU = /^(?:pretvor|zdruz|razdel|convert|merge|combine|split)/;
/** Glagoli premika. naMestu: povedani kraj je območje (»razvrsti ~/x«, »preimenuj slike v ~/x«); »premakni« rabi od kod in kam. */
const PREMIKI: ReadonlyMap<string, { ukaz: boolean; naMestu: boolean }> = new Map<string, { ukaz: boolean; naMestu: boolean }>(
  "premakni prestavi preseli spravi preimenuj razvrsti razporedi pospravi uredi zlozi organiziraj sortiraj".split(" ").flatMap((b) => {
    const k = b.slice(0, -1), naMestu = !/^(?:premak|presta|presel|spravi)/.test(b);
    const druge = /ni$/.test(b) ? ["es", "il", "ila", "ili", "iti"] : /i$/.test(b) ? ["is", "il", "ila", "ili", "iti"] : /uj$/.test(b) ? ["jes"] : ["s", "l", "la", "li", "ti"];
    return [...[b, `${b}te`].map((x) => [x, { ukaz: true, naMestu }] as const), ...[...druge.map((x) => k + x), ...(/uj$/.test(b) ? ["oval", "ovala", "ovali", "ovati"].map((x) => b.slice(0, -2) + x) : [])].map((x) => [x, { ukaz: false, naMestu }] as const)];
  }),
);
const PREMIKI_EN: ReadonlyMap<string, { ukaz: boolean; naMestu: boolean }> = new Map("move relocate shift rename sort organize organise tidy arrange cleanup".split(" ").map((x) => [x, { ukaz: true, naMestu: !/^(?:mov|reloc|shift)/.test(x) }]));
const ZAGON = /^(?:(?:pozen|zazen|izved|izvrs)i(?:te)?|run|execute|launch)$/;
/** »lahko poženeš«, »bi zagnala« (samo v prošnji). */
const OBLIKE_ZAGONA = mnozica("pozenes pognal pognala pognali zazenes zagnal zagnala zagnali izvedes izvedel izvedla izvedli");
/** Branje v prošnji: »lahko poiščeš …«, »bi mi poiskala …«. */
const BRALNE_OBLIKE = mnozica("poisces poiskal poiskala poiskali najdes nasel nasla nasli preberes prebral prebrala prebrali odpres odprl odprla odprli pogledas pogledal pogledala pogledali pregledas pregledal pregledala pregledali preveris preveril preverila preverili isces iskal iskala iskali uporabis uporabljas uporabil uporabila uporabili poguglas poguglal poguglala gres sel sla");
/** Predmet teh glagolov je vir (»shrani ~/a.txt v ~/b.txt«), predmet drugih je nova datoteka (»ustvari ~/x.txt«). */
const PREDMET_JE_VIR = /^(?:shran|izvoz|zapis|zabelez|(?:s|pre)?kopir|prepis|prenes|odloz|spravi|daj|save|store|export|put|copy|place|download)/;
const BRALNI = /^(?:preberi|beri|poglej|pogledaj|preglej|preveri|odpri|poisci|najdi|ugotovi|razisci|analiziraj|preizkusi|testiraj|read|open|check|review|find|locate|investigate|debug|test)(?:te)?$/;

const NAGOVOR = mnozica("lina prosim please hej hey zdaj tudi nato potem zatem mi nam to ga jo jih ju takoj hitro samo le zgolj only raje ok super dobro ja lepo najprej then also now first just and kindly ti vam you");
/** Besede dela pred »da« ali »če lahko«, ki prošnjo uvede. */
const UVOD_PROSNJE = mnozica("rad rada radi vesel vesela veseli hvalezen hvalezna prijazen prijazna prijazni ljubezniv ljubezniva tako zelo lepo te vas jaz bil bila bili bilo bo bom sem zelim hocem zelel zelela zeleli potrebujem rabim poskrbi glej fajn fino najboljse krasno bi");
/** Pomožni glagoli: del s takim ne našteva več. */
const POMOZNI = mnozica("sem si smo ste sta so bom bos bomo bodo imam ima imamo imajo gre is are was were has have had does did belongs");
const MODALNI = mnozica("lahko bi smes smete dovolim dovoljujem can could may would will");
const VRSTA_KRAJA = mnozica("mapo mapi mape mapah mapama podmapo podmapi novo novi new subfolder datoteko datoteki datoteke dokument dokumentu projekt projektu program programu repozitorij repozitoriju repo imenik imeniku tabelo tabeli preglednico preglednici besedilo seznam seznamu dnevnik dnevniku zapisnik zapisniku porocilo porocilu pismo pismu kodo kodi stran strani list listu cel celo celoten vso vse moj mojo moji moje mojem nas naso nasi nasem the a an my our folder file directory project document spreadsheet list log notes report page whole all everything called named");
const V_KRAJ = mnozica("v na pod kot into to in as onto inside under");
/** Za temi predlogi je vir ali navodilo: »popravi po seznamu v ~/x« ni naročilo za spremembo ~/x. */
const IZ_VIRA = mnozica("iz od z s po glede kot from with by per based");
/** Predmet pred glagolom (»vsoto zapiši v«); »skripta popravi …« je pripoved. */
const PREDMET_SPREDAJ = /[oe]$|^(?:povzetek|seznam|rezultat|izpis|osnutek|odgovor|prevod|izid|znesek)$/;

/** »za vsako stranko naredi …«, »za vse izdelke poišči …«. */
const ZA_VSAK = /^(?:za vsak\w*|for (?:each|every)) \w+$|^(?:za vse|for all) \w+[es]$/;
/** »s te strani shrani račun v ~/x«: spletna stran je vir, ne osebek in ne kraj na disku. */
const S_STRANI = /\b(?:s|z|iz)\s+(?:(?:te|tele|odprte)\s+)?(?:spletne\s+)?(?:strani|spleta|interneta)\b(?!\s+§)|\bfrom\s+(?:this|that|the)\s+(?:web\s?)?(?:page|site)\b(?!\s+§)/g;
/** Druge besede za »razen«. */
const kotRazen = (t: string): string => t.replace(/\b(?:apart from|aside from|with the exception of|other than|save for)\b/giu, "except").replace(/(?<!\p{L})z izjemo(?!\p{L})/giu, "razen");
/** »po vzoru a.csv«, »based on a.csv«: datoteka je vzor, ne izjema. */
const PO_VZORU = /\b(?:po (?:vzoru|zgledu|predlogi|navodilih)|na (?:podlagi|osnovi)|v skladu (?:s|z)|based on|according to|modell?ed (?:on|after))\s+(?=(?:(?:datoteke|datoteko|dokumenta|mape|the|file|document|folder)\s+)*["'»„“]?(?:~?\/|[^\s,;:!?]+\.[a-z]))/giu;
const BESEDE = "(?:[^\\s,.;:!?]+\\s+){0,3}?";
const ZANIKA = `\\b(?:ne|nikar|nikoli|nic|nicesar|noben\\w*|brez|don'?t|do not|never|not|without|no)\\s+${BESEDE}`;
/** »prej me vprašaj«, »počakaj«: velja za vsa orodja. */
const SOGLASJE = "(?:potrdil?[aim]?|potrdit\\w*|potrjevanj\\w*|odobr\\w*|soglas\\w*|dovoljenj\\w*|confirm\\w*|approv\\w*|permissions?|consent\\w*)";
const VPRASAJ = new RegExp(`\\b(?:vprasaj\\w*|pocakaj\\w*|cakaj\\w*|ask (?:me|us|first|before)|wait|${SOGLASJE})\\b`);
const O_SOGLASJU = new RegExp(`\\b${SOGLASJE}\\b`);
const POCAKAJ = /\b(?:pocakaj\w*|cakaj\w*|wait)\b/g;
/** Vse oblike, v katerih soglasje ni pogoj: »potrditve ne rabim«, »brez potrditve«, »imaš moje dovoljenje«. Vsaka druga omemba (»samo z mojim dovoljenjem«, »brez potrditve pa ne«) ustavi. */
const SOGLASJE_NI_POGOJ = (() => {
  const kaksno = "(?:(?:moj\\w*|noben\\w*|dodatn\\w*|posebn\\w*|my|any|further|extra|additional|explicit)\\s+)*", s = kaksno + SOGLASJE, rabi = "(?:rabi|potrebuje)(?:m|mo|s|te)?", ni = "ni(?:so)?\\s+(?:treba|potreb\\w*|nujn\\w*|obvezn\\w*)";
  const oblike = [
    `${s}\\s+(?:(?:ti|mi|res|sploh)\\s+)*(?:ne\\s+${rabi}|${ni})`, `ne\\s+${rabi}\\s+${s}`, `${ni}\\s+${s}`, `ne\\s+(?:sprasuj|vprasaj|vprasuj|cakaj|prosi)(?:te)?\\s+(?:(?:me|nas)\\s+)?(?:za|na)\\s+${s}`, `brez\\s+${s}`,
    `imas\\s+${s}`, `${s}\\s+(?:imas|(?:ti\\s+)?dajem)`, `${s}\\s+(?:\\w+\\s+){0,2}(?:ze\\s+)?imam(?:o)?(?:\\s+ze)?(?:\\s+od\\s+\\w+)?`,
    // »direktor je spremembo že odobril«, »boss already approved it«: soglasje je že dano
    "(?:(?!ko |ce |ako |ali |when |if |once )[\\w§]+\\s+){0,5}(?:je|smo|sem|so|has|have|already)\\s+(?:[\\w§]+\\s+){0,4}(?:potrdil[aio]?|odobril[aio]?|approved|confirmed)(?:\\s+[\\w§]+){0,2}", `dajem\\s+(?:ti\\s+)?${s}`, "(?:s\\s+tem\\s+)?soglasam",
    `(?:you\\s+)?(?:don'?t|do\\s+not)\\s+need\\s+(?:to\\s+(?:ask|wait)\\s+(?:me\\s+)?for\\s+)?${s}`, `no\\s+${s}\\s+(?:is\\s+|are\\s+)?(?:needed|required|necessary)`, `no\\s+need\\s+(?:to\\s+(?:ask|wait)\\s+(?:me\\s+)?)?for\\s+${s}`,
    `${s}\\s+(?:(?:is|are)\\s+not|isn'?t|aren'?t)\\s+(?:needed|required|necessary)`, `(?:don'?t|do\\s+not)\\s+(?:ask|wait)\\s+(?:me\\s+)?for\\s+${s}`, `without\\s+(?:(?:asking|waiting)\\s+(?:me\\s+)?for\\s+)?${s}`, `you\\s+have\\s+${s}`,
  ];
  return new RegExp(`^\\s*(?:(?:a|in|pa|zato|prosim|and|please|so)\\s+)*(?:${oblike.join("|")})\\s*$`);
})();
const PREJ = /\b(?:najprej|prvo|prej|preden|before|first)\b|\bpred\s+(?:tem|(?:zapis|sprememb|shranj|poprav|premik|kopir)\w*)/;
const SPREMEMBA = "(?:spremin|spremen|sprememb|popravl|popravi|dotik|dotakn|dira|pisi|pisat|zapisuj|ureja|poseg|prepis|shranj|change|modif|touch|edit|writ|overwrit|rewrit|alter|updat|save|saving)\\w*";
const JE_SPREMEMBA = new RegExp(`^${SPREMEMBA}$`);
/** Prepoved spreminjanja; velja za lastnikove datoteke, ne za Linino novo mapo. */
const OMEJITVE = [
  new RegExp(`${ZANIKA}${SPREMEMBA}`),
  new RegExp(`\\b(?:samo|le|zgolj|only|just)\\s+${BESEDE}(?:poglej|pogledaj|preglej|preberi|preveri|povej|pokazi|predlagaj|svetuj|branj\\w*|read\\w*|look|review|check|tell|show|suggest)\\b`),
  /\bread[- ]only\b/,
];
/** »drugega ne spreminjaj«: poimenovana datoteka ostane dovoljena. */
const DRUGEGA = "(?:drugega|ostalega|(?:drugih|ostalih)\\s+\\w+)";
const DRUGO = new RegExp(`(?:\\b(?:nic|nicesar)\\s+)?\\b${DRUGEGA}\\s+(?:pa\\s+)?ne\\s+${SPREMEMBA}|\\bne\\s+${SPREMEMBA}\\s+(?:nic\\s+|nicesar\\s+)?${DRUGEGA}\\b|\\b(?:don'?t|do not)\\s+${SPREMEMBA}\\s+(?:anything else|the rest|(?:any\\s+)?other\\s+\\w+)`, "g");
/**
 * Beseda, ki naročilo zoži (»cenika pa ne«, »brez računov«, »samo pismo«, »cenik naj ostane«). Česa natanko ne sme, ne ugibamo: dovoljenje za spreminjanje
 * cele mape odpade, poimenovana datoteka ostane. Datoteka, omenjena ob naročeni mapi, zoži tudi brez take besede (nejasni v izSporocila).
 */
const ZAVRNE = "ne|no|nic|nicesar|noben\\w*|nikar|nikakor|nikoli|brez|razen|izjem\\w*|(?:pusti|izpusti|preskoci|spusti|zaobidi|prezri|ignoriraj|izvzemi|izloci|obdrzi|ohrani)(?:te)?|osta[nt]\\w*|nespremenj\\w*|nedotak\\w*|n(?:i|iso) (?:treba|potrebno)|ki n(?:i|iso|ista)|not|don'?t|(?:that|which|who) \\w+n'?t|never|none|nothing|without|except|exclud\\w*|other than|leave|leaving|keep|skip|ignore|omit|stays?|remains?|unchanged|untouched|noce(?:m|mo|s|te)?";
const ZOZI = new RegExp(`(?<![\\w'])(?:${ZAVRNE}|samo|le|zgolj|only)(?![\\w'])`);
/** Zveze s tako besedo, ki naročila ne zožijo. */
const NEDOLZNO_DELI = [
  "\\bne\\s+gre\\s+za\\s+(?:nic|nekaj)\\s+(?:velikega|posebnega|hudega|pomembnega|nujnega)\\b", // pred »ne gre«
  // okvara: »gumb ne reagira«, »se ne odpre«, »ker nič ne dela«, »it doesn't open«
  "\\bse\\s+(?:\\w+\\s+)?ne\\s+\\w+", "\\bne\\s+\\w+\\s+se\\b", "\\b(?:ker|ki|saj|zakaj)\\s+(?:\\S+\\s+){0,4}?(?:nic\\s+)?ne\\s+\\w+", "\\b(?:nic\\s+)?ne\\s+(?:dela|deluje|gre(?!\\s+za\\b)|odpre|zazene|reagira|nalozi|kaze)\\b",
  "\\b(?!(?:in|pa|ampak|vendar|a|ali|toda|samo|tudi|raje|tem|zraven|nato|potem|sicer|drugace)\\b)\\w+\\s+ne\\s+\\w+[ae]\\b", "\\b(?:do|does|is|are|was|were|will|can|could)(?:n'?t|\\s+not)\\s+(?:work|load|show|respond|render|display|appear|fit|match|align|compile)\\w*",
  "\\b(?:does|is|are|was|were|will|can|could)(?:n'?t|\\s+not)\\s+(?:start|run|open|look)\\w*", // »don't open the letter« je prepoved
  // »samo ~/x«, »samo v mapi ~/x«, »samo napake«, »brez napak«
  "\\b(?:samo|le|zgolj|only)\\s+(?:(?:se|malo|na|v|iz|the|in|from|datotek\\w*|map[aeio]|files?|folders?)\\s+)*(?:§\\d+|napak\\w*|hrosc\\w*|tipkarsk\\w*|pravopisn\\w*|slovnicn\\w*|typos?|bugs?|errors?)", "\\bbrez\\s+(?:napak|tezav|skrbi|zapletov|komplikacij|panike)\\b",
];
const NEDOLZNO = new RegExp([...NEDOLZNO_DELI, "\\b(?:razen|except|excluding|but not|not)\\s+(?:(?:v|na|iz|za|in|for|from|the|map[aeio]|datotek\\w*|files?|folders?)\\s+){0,2}§"].join("|"), "g");
/** »ne sprašuj«, »nič posebnega«, »no need to explain«: o Lininem vedenju, ne o datotekah. V takem delu povedi so SAMO te besede in vezne. */
const NEDOLZNE = /^(?:(?:po)?spras\w*|vpras\w*|skrb\w*|sekiraj\w*|boj(?:te)?|razlag\w*|razloz\w*|pojasn\w*|poseb\w*|zavlac\w*|odlas\w*|cakaj\w*|sramez\w*|tezav\w*|vem|prepric\w*|sigur\w*|treba|potrebno|rabis\w*|potrebujes\w*|mudi|hit[ei]\w*|pozab\w*|obotavlj\w*|oklevaj\w*|zamer\w*|kompliciraj\w*|odvec\w*|nepotrebn\w*|besed|ask|asking|questions?|worr\w*|hesitat\w*|wait\w*|cakat\w*|shy|explain\w*|sure|certain|fancy|special|rush|hurry|trouble|idea|know|matter|bother|afraid|forget|fuss|need|think|overthink|mind|problem\w*|fail\w*|happen\w*|potrjev\w*|razumem|rabim|glej|nujno|dvomi(?:te)?|urgent)$/;
const VEZNE = mnozica("it's name nisem niso bodi bodite sploh prevec danes mene tega nicesar nobenih nobena nobenega nobene nothing without never don't dont about your there that this there's i'm further extra more much have with");
/** Besede do dveh črk, ki ničesar ne imenujejo; vsaka druga je lahko ime datoteke (»razen cv«). */
const KRATKE = mnozica("a i o u v z s k h t in na za od do iz ob po pa se si je so bo ne ni mi ti ga jo ju mu ji me te ta to ki ko da ce ze le bi no ja ma an as at be by he if is it my of on or up us we am ok");
/** Beseda, ki lahko kaj imenuje: ni glagol, predlog, zaimek ali nagovor. */
const imenuje = (w: string): boolean => w !== "" && !/^(?:ali|oziroma|niti|nor)$/.test(w) && !KRATKE.has(w) && !jeGlagol(w, false) && !jeGlagol(w, true) && ![VEZNE, NAGOVOR, MODALNI, PREDLOGI, VPRASALNICE, PODREDNI].some((m) => m.has(w));
/** Besede s tremi črkami, ki v nedolžnem delu ničesar ne imenujejo (»id.jpg ni treba« ni nedolžno). */
const TRICRKOVNE = mnozica("not cas vec kar pac naj bom bos smo ste nas vas nam vam jih jim njo njej pri pod nad med ker kdo kaj kje kam tam tja sem tem tak tej teh moj vse vsi vsa vso nic res daj dej hej ali zdaj raje sam ves vsak the any all you for and too let get did does has had can may now yet but nor out off its our his her him she who how why was are one say see");
const ZANIKANO = /(?<![\w'])(?:ne|ni|nisem|nic|nicesar|noben\w*|brez|nikar|nikoli|no|not|don'?t|never|nothing|without)(?![\w'])/;
const nedolzen = (del: string): boolean => {
  if (O_SOGLASJU.test(del)) return SOGLASJE_NI_POGOJ.test(del);
  const z = del.split(/[^\w'§]+/).filter(Boolean);
  return ZANIKANO.test(del) && !del.includes("§") && z.some((w) => NEDOLZNE.test(w)) && z.every((w) => KRATKE.has(w) || TRICRKOVNE.has(w) || NEDOLZNE.test(w) || [VEZNE, NAGOVOR, MODALNI, PREDLOGI, VPRASALNICE, PODREDNI].some((m) => m.has(w)));
};
const MEJA_ODSEKA = /([,;:!?()\n]+|\.(?=\s|$)|\s(?:in|ter|ampak|vendar|toda|and|but)(?=\s))/;
const odseki = (vse: string): string[] => vse.split(MEJA_ODSEKA).filter((_, i) => i % 2 === 0);
const brezNedolznih = (vse: string): string => vse.split(MEJA_ODSEKA).map((d, i) => (i % 2 || !nedolzen(d) ? d : " ")).join("");
/** samoUkaz: tudi »samo popravi ~/x« zoži (za korak v drugi datoteki). */
const zozeno = (vse: string, { samoUkaz = false }: { samoUkaz?: boolean } = {}): boolean => odseki(vse).some((cel) => {
  const brez = cel.replace(NEDOLZNO, " "), del = samoUkaz ? brez : brez.replace(/\b(?:samo|le|zgolj|only)\s+(\w+)/g, (x, w: string) => (jeGlagol(w, false) || jeGlagol(w, true) ? w : x));
  return ZOZI.test(del) && !nedolzen(del) && !nedolzen(cel);
});
/** Kraj v celoti zaprt: ob prepovedi in kraju so samo te besede. »ne spreminjaj barv v ~/x« mape ne zapre, le dovoljenja zanjo ne da. */
const POLNILO = "(?:(?:se|si|mi|nam|pa|a|in|ampak|vendar|samo|vec|sploh|prosim|v|na|iz|do|nic|nicesar|noben\\w*|map[aeio]|datotek\\w*|vsebin\\w*|but|and|the|into|to|at|inside|folder|directory|files?|anything|nothing|any|please|my)\\s+)*";
const NE = "(?:ne|nikar|nikoli|not|never|don'?t|do not)";
/** V istem kosu besedila je za besedo iz `a` še beseda iz `b`. */
const vVrsti = (kosi: readonly string[], a: RegExp, b: RegExp): boolean => kosi.some((k) => { const i = k.search(a); return i >= 0 && b.test(k.slice(i)); });
/** »ne dela in popravi ~/x«: zanikanje velja do veznika pred dovršnim velelnikom (prepoved je nedovršna: »ne popravljaj«). */
const NOV_UKAZ = /\s(?:in|ter|zato|nato|potem)\s+(?=(?:(?:ga|jo|jih|to|vse|prosim)\s+)?(?:popravi|spremeni|shrani|zapisi|prepisi)(?:te)?\b)/g;
/** »ne čakaj«, »brez vprašanj« ni »počakaj« ali »vprašaj«. */
const vprasaj = (vse: string): boolean => VPRASAJ.test(vse) && odseki(vse).map((del) => del.replace(/\bcan wait(?! for\b)/g, " ")).some((del) => VPRASAJ.test(del) && !nedolzen(del) && !jeListina(del));
/** »kopiraj gradbeno dovoljenje v …«, »popravi potrdila«: predmet ukaza je dokument, ne pogoj. */
const jeListina = (del: string): boolean => {
  const w = del.split(/[^\w'§]+/).filter(Boolean), kje = w.flatMap((x, i) => (O_SOGLASJU.test(x) ? [i] : []));
  if (w.some((x) => !O_SOGLASJU.test(x) && VPRASAJ.test(x))) return false;
  return kje.length > 0 && kje.every((i) => {
    const od = w.findIndex((x, j) => j < i && w.slice(j + 1, i).every((y) => imenuje(y) || DOLOCA.test(y)));
    return od >= 0 && (GLAGOLI.get(w[od]!)?.ukaz || PREMIKI.get(w[od]!)?.ukaz || GLAGOLI_EN.has(w[od]!) || PREMIKI_EN.has(w[od]!) || BRALNI.test(w[od]!)) === true;
  });
};
/** »najprej povej, kaj boš naredila«, »popravi ~/x, a mi prej pokaži načrt«. */
const prejPovej = (vse: string): boolean => {
  const povedi = vse.replace(NOV_UKAZ, ". ").split(/[.!?\n]/);
  return vVrsti(povedi, PREJ, /\b(?:pokazi|povej|predlagaj|opisi|nacrt\w*|show|tell|propose|describe|plan)\b/) || vVrsti(povedi.flatMap((p) => p.split(",")), /\b(?:pokazi|povej|show|tell)\b/, PREJ);
};
/** »…, nato mi povej, kaj je bilo narobe« na koncu sporočila, ki se začne z »najprej«: povedati je treba po delu. */
const POROCILO = /[\s,]+(?:in|ter|pa|nato|potem|zatem|and|then)\s+(?:(?:mi|nam|pa|nato|potem|tudi|also|then)\s+)*(?:povej|pokazi|opisi|tell|show|describe)(?:te)?\b(.*)$/s;
const brezPorocila = (vse: string): string => {
  const m = POROCILO.exec(vse);
  const prej = m ? vse.slice(0, m.index).replace(/^\s*(?:(?:lina|prosim|please|hej|hey),?\s+)*(?:najprej|prvo|first)\s/, " ") : vse;
  return !m || PREJ.test(`${prej} ${m[1]}`) || m[1]!.split(/[^\w']+/).some((w) => GLAGOLI.get(w)?.ukaz || PREMIKI.get(w)?.ukaz || GLAGOLI_EN.has(w) || PREMIKI_EN.has(w) || ZAGON.test(w)) ? vse : prej;
};
/** Zveze, v katerih »prej«, »first« in »ko« ne zadržijo dela. */
const NI_ZADRZEK = /\b(?:(?:kot|kakor)\s+(?:(?:je|so)\s+bil\w\s+)?prej|ze\s+prej|as\s+before|like\s+before|first\s+of\s+all|ce\s+se\s+(?:prav\s+|ne\s+)?(?:spomnim|motim)|if\s+i(?:'m|\s+am)\s+not\s+mistaken|if\s+i\s+(?:remember|recall))\b/g;
/** Dogovor, ustavitev, želja videti ali odločiti in delo »z mano«: zadržijo v vsaki povedi. */
const ZADRZI = new RegExp([
  "\\b(?:pogovor|dogovor|domen|posvet|pomen|zmen|uskladi|odloci|prever|pogle|premisli|razmisli)\\w*(?:va|mo)\\b", "\\blet'?s\\s+(?:(?:first|just|maybe|not)\\s+)*(?:talk|discuss|agree|chat|meet|sync|decide|think|see|wait|hold|pause|stop)\\b", "\\b(?:discuss|talk\\s+(?:about|through|over)|go\\s+over)\\s+(?:it|this|that)\\b",
  "\\b(?:hold|hang)\\s+(?:on|off|up|it|that|fire|your\\s+horses)\\b", "\\b(?:stand\\s+by|sit\\s+tight|on\\s+hold|not\\s+yet|not\\s+now|never\\s*mind(?=\\s*(?:$|[,.;!?\\n]))|scratch\\s+that|second\\s+thoughts?|changed\\s+my\\s+mind)\\b", "\\bpark\\s+(?:it|that|this)\\b", "\\b(?:don't|do\\s+not)\\s+(?:\\w+\\s+){1,3}yet\\b", "\\bpremislil[aio]?\\b",
  "(?<!\\bslik\\w*\\s|\\bfotk\\w*\\s|\\bpictures?\\s|\\bphotos?\\s)\\b(?:pri\\s+men[ie]|(?:z|s)\\s+(?:mano|menoj|nama|nami)|brez\\s+men[ei]|(?:with|by|without|past)\\s+(?:me|us))\\b", "\\b(?:na\\s+(?:moj\\s+)?znak|dam\\s+znak|(?:on|at)\\s+my\\s+(?:signal|cue|mark|word|command|go|say-?so|ok(?:ay)?))\\b", "\\bget\\s+(?:my|an?)\\s+(?:ok|okay|go|yes)\\b",
  "\\blet\\s+(?:me|us)\\s+(?:\\w+\\s+)?(?:see|look|check|review|verify|inspect|decide|choose|pick|think|have\\s+a\\s+look|take\\s+a\\s+look)\\b",
  "(?:^|[,.;!?\\n]|\\b(?:in|and|but|a|pa|please|just|prosim|samo))\\s*ask\\s*(?=$|[,.;!?\\n])",
].join("|"));
const ODLOCA = /\b(?:hocem|hocemo|zelim|zelimo|rad[aio]?|raje|moram|moramo|naj|bom|bomo)\s+(?:\S+\s+){0,3}?(?:vide|pogleda|vedet|pregleda|preveri|odloci|izbra|potrdi|premisli|razmisli|vprasan|obvescen)|\b(?:i|we)(?:'d|'ll|\s+(?:want|need|have|would|wanna|must|should|will|gotta|prefer))\s+(?:\w+\s+){0,3}?(?:see|look|check|review|verify|inspect|decide|choose|pick|think)\b/;
const RAZLOG = /^\s*(?:ker|saj|da|because|since|so|cause)\b/, PO_DELU = /\b(?:bom|bomo|i'll|we'll|will)\b.*\b(?:kasneje|pozneje|koncu|doma|later|afterwards?)\b|\b(?:kasneje|pozneje|koncu|later|afterwards?)\b.*\b(?:bom|bomo|i'll|we'll|will)\b/;
const NAJPREJ = /\b(?:najprej|poprej|prej|predhodno|vnaprej|beforehand)\b|\bpred\s+(?:tem|vsak\w*|(?:kopir|premik|sprememb|zapis|shranj|poprav|urej|bris|zacetk|pisanj)\w*)\b|^\s*(?:(?:but|and|please|just)\s+)*first\b(?!\s+(?:page|line|column|row|sheet|chapter|item|name|one|part|half))|\b(?:first|before)\s*$/;
/** »preden začneš«, »before you copy«, »before copying«: pred Lininim delom. »preden grem domov« in »before Friday« sta rok. */
const PREDEN = /\bpreden\s+(?:(?:kar|karkoli|sploh|se|jih|ga|jo|to|vse|kaj)\s+)*\S+(?:s|te)\b|\bbefore\s+(?:you|(?:copy|mov|start|do|chang|touch|edit|sav|writ|renam|overwrit|proceed|go)\w*ing|each|every|any)\b/;
const ODLOZI = /(?<!\b(?:za|do|od|by|for|until|till|since|from)\s)\b(?:jutri|pojutrisnjem|kasneje|pozneje|drugic|later|tomorrow|tonight|another\s+(?:time|day)|(?:naslednji|drugi)\s+teden|next\s+(?:week|month)|danes\s+(?:zvecer|popoldne)|this\s+(?:evening|afternoon)|cez\s+(?:\w+\s+)?(?:uro|ure|ur|minut\w*|dni|dneva)|in\s+(?:an?|\d+|a\s+few)\s+(?:hours?|minutes?|days?))\b/;
const NACRT = "(?:predlog\\w*|nacrt\\w*|osnut\\w*|predogled\\w*|poskusno|simulacij\\w*|predlagaj|plan|proposal|propose|suggest|draft|preview|dry\\s+run)";
const SAMO_NACRT = new RegExp(`^\\s*(?:(?:naredi|pripravi|napisi|daj|poslji|hocem|zelim|rabim|samo|le|zgolj|najprej|prej|zaenkrat|za|zdaj|mi|en|kratek|pa|make|write|give|show|send|want|need|do|just|only|first|me|us|i|a|an|the|for|now|it's|to\\s+je|this\\s+is)\\s+)*${NACRT}(?:\\s+(?:sprememb\\w*|kopiranja|premikov|korakov|first|najprej|prej|zaenkrat|for\\s+now|only|please|prosim))*\\s*$`);
const delaZDatotekami = (z: readonly string[]): boolean => z.some((w) => GLAGOLI.get(w)?.ukaz || PREMIKI.get(w)?.ukaz || GLAGOLI_EN.has(w) || PREMIKI_EN.has(w) || BRALNI.test(w) || ZAGON.test(w));
const LASTNIKU = mnozica("mi me meni mene nam nas nama us i we");
/**
 * Lastnik delo zadrži: prej hoče besedo (»prej me pokliči«, »hočem najprej videti seznam«), ga odloži (»to naredi jutri«, »hold on«), veže na svoj znak (»ko rečem«) ali hoče samo načrt.
 * Besede za »prej«, »jutri« in »ko« so zaprt seznam, povedi ob njih pa ne: zadrži vsaka, ki ni v znani nedolžni obliki.
 */
const zadrzi = (cel: string): boolean => {
  const vse = cel.replace(NI_ZADRZEK, " ");
  return ZADRZI.test(vse) || vse.split(/[.!?;\n]+/).some((poved) => {
    const deli = poved.split(/,|\s(?:in|ter|nato|potem|zatem|ampak|vendar|toda|and|then|but)(?=\s)/);
    return deli.some((del, i) => {
      const z = del.split(/[^\w'§]+/).filter(Boolean), lastniku = z.some((w) => LASTNIKU.has(w)), dela = delaZDatotekami(z);
      const glagoli = z.map((w) => oblika(w, w)), ukazuje = dela || glagoli.some((o) => o === "u" || o === "d") || UKAZI_EN.has(z.find((w) => !NAGOVOR.has(w)) ?? "");
      const pove = glagoli.some((o) => /[123]/.test(o)) || z.some((w) => VEZI.has(w) || OSEBKI_EN.has(w)), kaj = z.some((w) => imenuje(w) && !KDAJ.has(w) && !DOLOCA.test(w) && !NAJPREJ.test(w));
      if (SAMO_NACRT.test(del) || (ODLOCA.test(del) && !RAZLOG.test(del) && !PO_DELU.test(del))) return true;
      if (PREDEN.test(del)) {
        const glavni = [del.replace(/\b(?:preden|before)\b.*$/, ""), ...deli.filter((_, j) => j !== i)].flatMap((x) => x.split(/[^\w'§]+/));
        return !delaZDatotekami(glavni) || glavni.some((w) => LASTNIKU.has(w));
      }
      if (NAJPREJ.test(del)) return ukazuje ? !dela || lastniku : lastniku || z.includes("se") || (pove && !/\b(?:je|so|sem|smo|bil\w?|was|were|had|did|used|worked)\b/.test(del));
      if (ODLOZI.test(del)) return (!z.some((w) => /^(?:i|we|i'll|we'll|i'd|he|she|they)$/.test(w)) || z.includes("you")) && (ukazuje || (!pove && !kaj));
      // pogoj ob naročilu presodi izSporocila; sam zase zadrži, če je o lastniku: »ko rečem«, »once I say go«
      return !ukazuje && (POGOJ.test(del) || /\bafter\s+(?:i|we)\b/.test(del)) && (glagoli.includes("1") || z.some((w) => ["bom", "bomo", "dam", "i", "we", "i'm", "i've"].includes(w))) && !/\b(?:sem|smo|was|were|had|did|\w+ed)\b/.test(del);
    });
  });
};
/** »prej me vprašaj«, »najprej povej, kaj boš naredila«, »to naredi jutri«: vpraša vse. */
const hocePotrditev = (vse: string): boolean => vprasaj(vse) || prejPovej(brezPorocila(vse)) || zadrzi(vse);
const prepoveduje = (vse: string): boolean => OMEJITVE.some((r) => r.test(vse.replace(NOV_UKAZ, ". ")));
const omejuje = (vse: string): boolean => prepoveduje(vse) || hocePotrditev(vse);
const BREZ_PREMIKA = new RegExp(`${ZANIKA}(?:premik|premak|premesc|prestav|preimen|razvrs|razpore|mov|renam|reorgani)`);
const BREZ_ZAGONA = new RegExp(`${ZANIKA}(?:pogan|pozen|zagan|zazen|zagon|izvaj|izved|izvrs|run|execut|launch)`);
const PREKLIC = /^(?:ne|no|nope|stop|dovolj|nehaj|prenehaj|preklici|pozabi|ustavi|prekini|cancel|enough|(?:tega|tako) (?:pa )?ne (?:delaj|pocni|pocenjaj)(?:te)?|(?:don'?t|do not) do (?:that|this|it))\b/;
/** »ni treba«, »ne rabim več, hvala« kot celo sporočilo; »ni treba spraševati« ni preklic. */
const NI_TREBA = /^\W*(?:ni\s+(?:vec\s+)?(?:treba|potrebno)|ne\s+(?:rabim|potrebujem)|no\s+need|not\s+needed)(?:[\s,]+(?:vec|tega|hvala|anymore|thanks))*\W*$/;
/** »prosim ustavi«, »počakaj malo«, »ne še« kot celo sporočilo. */
const ZADRZEK = /^\W*(?:(?:prosim|malo)\W+)*(?:(?:pocakaj|cakaj|ustavi)(?:te)?|ne(?:\s+se)?|stop|wait|hold\s+on|not\s+yet)(?:\W+(?:prosim|malo))*\W*$/;
/** »ne«, »ne tega«, »stop«; »ne sprašuj, …« ni preklic. */
const preklice = (vse: string): boolean => (PREKLIC.test(vse) && !nedolzen(odseki(vse)[0]!)) || NI_TREBA.test(vse) || ZADRZEK.test(vse);
/** »pozabi ~/x«, »pusti ~/x«: ni delo z datoteko; »ne, preberi raje ~/x« je. */
const NI_DELO_Z = new RegExp(`${PREKLIC.source}|^(?:pusti(?:te)?|leave|keep)\\b`);
const POGOJ = /\b(?:ce|ako|kadar|ko|cim|dokler|if|when|whenever|once|unless)\b/;
/** »če lahko«, »ko končaš, mi povej«, »ne pozabi«: vljudnost, ne pogoj ali prepoved. */
const VLJUDNO = /\b(?:(?:kar se da |cim |kolikor (?:se da|mogoce) )(?:hitro|prej)|cimprej|prej (?:ali|ko) slej|before (?:\w+ )?leav(?:es?|ing)|nothing (?:is|gets|goes) (?:missing|lost|wrong|broken)|as soon as (?:possible|you can)|(?:ce|if) [^,.;!?\n§]{1,40}, (?:please )?(?:(?:mi |me )?(?:povej|sporoci|javi|opozori|obvesti)(?: mi| me)?|(?:tell|warn) me|let me know)(?=\s*(?:$|[.;!?\n]))|ce (?:lahko|imas cas|utegnes|gre|ni (?:problem\w*|tezav\w*|prevec dela))|(?:povej|sporoci|javi)(?: mi)?,? (?:ce|ko|ali|kako) (?:je|bo|ti je|ti bo|si|bos) [^\s,.;!?]+|(?:let me know|tell me) (?:if|when|whether|once|how) (?:it|that|you|everything)(?:'s)? [^\s,.;!?]+|ko (?:(?:je|bo|bos|so|bodo) )?(?:(?:vse|to) )?(?:konca(?:s|l[aio]?)|zakljuci(?:s|l[aio]?)|naredi(?:s|l[aio]?)|(?:koncan|gotov|narejen|pripravljen)[aeio]?|nared)|if (?:you can|possible)|(?:when|once) (?:(?:you'?re|you are|it'?s|it is|that'?s|everything'?s|everything is) )?(?:done|finished|ready|complete)|i(?:'d| would)? (?:want|need|like) you to|ne pozabi\w*|don'?t forget|ce (?:kaj )?ne (?:gre|uspe|bo slo|bo uspelo|mores|znas)|if (?:it|that|this) (?:fails|doesn'?t work|does not work)|if you can(?:'?t|not))\b/g;
const BREZ_VPRASANJ = /\b(?:brez (?:[a-z]+ )?(?:vprasanj\w*|sprasevanj\w*|potrjevanj\w*|potrditv\w*|dovoljenj\w*|soglasj\w*|odobritv\w*)|without (?:(?:my|any|further) )?(?:asking|confirm\w*|approval|permission|consent|questions?))\b/g;
/** Besedilo brez vljudnosti. »brez potrditve« je vljudnost, ob drugi nikalnici (»brez potrditve pa ne«, »ne brez vprašanja«) pa zahteva po vprašanju. */
const vljudno = (t: string): string => t.replace(VLJUDNO, " ").split(MEJA_ODSEKA).map((d, i) => {
  const brez = i % 2 ? d : d.replace(BREZ_VPRASANJ, " ");
  return brez !== d && ZANIKANO.test(brez) ? d.replace(BREZ_VPRASANJ, " pocakaj ") : brez;
}).join("");
const PROSNJA = /\b(?:zelim|hocem|prosim|rada?|zelel\w*|potrebujem|rabim|poskrbi|glej|prijazn\w*|ljubezniv\w*)\b/;
const PRIPIS = /\[(?:Pripravljena delovna mapa: |Nadaljevanje naročila |The rest of the request )[^\n]*\]/g;
/** »Naloga: popravi …«, »naredi naslednje: …«, »zaženi enkrat: …« (Linin predlog ob rutini): za dvopičjem je lastnikovo naročilo. Za vsakim drugim dvopičjem je vsebina. */
const UVOD = /^\s*(?:lina|prosim|please|nujno|nalog[ae]|ukaz|(?:zazeni|nov[ao]|new|run) (?:nalog\w*|task)|(?:zazeni|izvedi|run) (?:nalog\w* |task )?(?:samo |just )?(?:enkrat|once)|(?:naredi|opravi|izvedi|do) (?:naslednje|to|tole|the following|this))\s*:/;
const NAVEDEK = /»[^»«\n]*«|«[^»«\n]*»|“[^“”\n]*”|„[^„“”\n]*[“”]|"[^"\n]*"/g;
const IME = "(?:[\\p{L}\\p{N}][\\p{L}\\p{N}_-]*\\.)+[a-z][a-z0-9]{0,7}";
const IME_DATOTEKE = new RegExp(`(?<![\\p{L}\\p{N}/\\\\.~@_-])${IME}(?![\\p{L}\\p{N}/\\\\@_-])`, "giu");
const IME_V_NAVEDKU = new RegExp(`^[^\\n/\\\\§]{0,110}${IME}$`, "iu");
const jeDatoteka = (p: string): boolean => (existsSync(p) ? !statSync(p).isDirectory() : /\.[A-Za-z0-9]{1,8}$/.test(p));
/** Tako se začne pismo, ne naročilo Lini: iz njega dovoljenja ni. */
const PISMO = /^\s*(?:pozdravljen\p{L}*|spostovan\p{L}*|drag[iae]|dear)(?!\p{L}|,?\s+lina(?!\p{L}))/iu;
/** »Ana, shrani račun …«: sporočilo je za nekoga drugega. Uvodne besede in velelniki (»Živjo, …«, »Poglej, …«) niso ime. */
const NAGOVOR_DRUGEGA = /^\s*(?:(?:hej|hey|hi|hello|živjo|zdravo|oj)[\s,]+)?(\p{Lu}\p{Ll}{2,})\s*,/u;
const NI_IME = mnozica("zivjo zdravo hej hey hello oj dober dobro dobra odlicno super hvala thanks thank great perfect nice cool good right okay well alright sure yes okej torej aha evo fino krasno perfektno bravo lepo prosim please zdaj danes jutri najprej potem nato ampak vendar sicer res ja da ne no");
/** »kar popravi«, »kar poišči« = popravi, poišči. */
const KAR = /((?:^|[,.;!?])\s*(?:(?:hej|hey|lina|prosim|daj|no|torej)\s+)*)kar\s+([a-z]+)/g;
const brezKar = (cel: string, prej: string, w: string): string => (GLAGOLI.get(w)?.ukaz || PREMIKI.get(w)?.ukaz || BRALNI.test(w) || ZAGON.test(w) ? prej + w : cel);
const zaDrugega = (s: string): boolean => {
  const w = fold(NAGOVOR_DRUGEGA.exec(s)?.[1] ?? "");
  return w !== "" && ![NI_IME, NAGOVOR, MODALNI, PREDLOGI, PODREDNI, VPRASALNICE].some((m) => m.has(w)) && !PRISLOV.test(w) && !jeVelelnik(w, false) && !jeGlagol(w, true);
};
/** Daljše sporočilo je prilepljeno besedilo: iz njega dovoljenja ne beremo. */
const NAJVEC_ZNAKOV = 20_000;
const NAJVEC_ODSTAVEK = 4_000;
/** Dovoljenje da samo prvi odstavek, naprej je lahko prilepljeno tuje besedilo; omejitve veljajo iz vsega. */
function razdeli(s: string): [string, string] {
  const vrste = s.split("\n");
  const od = vrste.findIndex((v) => v.trim());
  const konec = vrste.findIndex((v, i) => od >= 0 && i > od && !v.trim());
  return konec < 0 ? [vrste.slice(Math.max(od, 0)).join("\n"), ""] : [vrste.slice(od, konec).join("\n"), vrste.slice(konec).join("\n")];
}

/** »ne odpiraj ~/x«: kraj je za to nalogo zaprt. »~/x ne dela« ni prepoved, »ne spreminjaj ~/x« pa branja ne vzame (OMEJITVE). */
const TJA = "(?:(?:odpiraj|odpri|beri|preberi|glej|poglej|gledaj|pregleduj|preglej|brskaj|hodi|pojdi|isci|uporabi|uporabljaj|upostevaj|vkljuci|vkljucuj|dotikaj|dotakni|diraj)(?:te)?|open|read|look|use|touch|enter|browse|search|include|go)";
/**
 * Besedilo brez delov, ki so v celoti prepoved enega kraja (»…, v ~/x pa ničesar ne spreminjaj«): te upošteva že `zapore`. »cenika in v ~/x ničesar ne
 * spreminjaj« in »cenika, v ~/x …« govorita še o ceniku, zato ostaneta.
 */
const VEZNIKI = /\b(?:pa|ampak|vendar|a|but|samo)\b/g;
const enako = (x: string): string => x.replace(VEZNIKI, " ").replace(/\s+/g, " ").trim();
function brezPripisanih(vse: string, pripisani: ReadonlySet<string>): string {
  const deli = vse.split(/([,.;!?\n](?:\s|$))/);
  return deli.map((d, i) => (pripisani.has(enako(d)) && (i === 0 || deli[i - 1]![0] !== "," || /§/.test(deli[i - 2]!)) ? " " : d)).join("");
}
/** V celoti zaprt kraj n v delu povedi: »vse« (ne odpiraj ~/x), »zapis« (v ~/x ne spreminjaj ničesar) ali »razen« (razen ~/x, ~/x pa ne). */
function zapora(del: string, n: number): "vse" | "zapis" | "razen" | null {
  if (!/(?<![\w'])(?:ne|nikar|nikoli|nic|razen|brez|not|never|don'?t|do not|except|excluding|without)(?![\w'])/.test(del)) return null;
  const kraj = `§(?:\\d+\\+)*${n}(?!\\d)(?:\\+\\d+)*`;
  const cel = (glagol: string): boolean => new RegExp(`(?:^|\\s)${POLNILO}${NE}\\s+${POLNILO}${glagol}\\s+${POLNILO}${kraj}\\s*$|(?:^|\\s)${POLNILO}${kraj}\\s+${POLNILO}${NE}\\s+${POLNILO}${glagol}(?:\\s+(?:vec|nicesar|nic|anything|please|prosim))*\\s*$`).test(del);
  return cel(TJA) ? "vse" : cel(SPREMEMBA) ? "zapis" : new RegExp(`\\b(?:razen|except(?: for)?|excluding|brez|without|ne|not)\\s+${POLNILO}${kraj}|(?:^|\\s)${POLNILO}${kraj}\\s+${POLNILO}(?:ne|nic|not)\\s*$`).test(del) ? "razen" : null;
}
/** »…, samo a.txt popravi« prepoved sprememb omili (Lina vpraša), »…, samo preglej« je ne. */
const IZJEMA_PREPOVEDI = /\b(?:samo|le|zgolj|only|just|razen|except)\b(?!\s+(?:mi\s+)?(?:povej|pokazi|preglej|poglej|pogledaj|preberi|preveri|prestej|nastej|povzemi|opisi|ugotovi|poisci|najdi|tell|show|check|look|read|count|list|review|summari[sz]e|find|describe)(?:te)?\b)/;
/** »Pojasni, kaj naj dam v build.yml«, »kaj je package.json«: vprašanje o vrsti datoteke, ne o datoteki na disku. */
const RAZLAGA = /\b(?:kaj|kako|kam|kje|what|how|where)\s+(?:\S+\s+){0,3}?(?:naj|bi|should|shall|could|can)\b|\b(?:kaj|what)\s+(?:sploh\s+)?(?:je|so|pomeni|is|are|does)\s+(?:the\s+|an?\s+)?§|^\s*(?:lina\s+)?(?:prosim\s+|please\s+)?(?:pojasni|razlozi|opisi|svetuj|explain|describe)/;

/** Stavek o napaki: za njim je »popravi« naročilo in govori o istem kraju. */
const OKVARA = /(?:^|\s)(?:ne|ni|pade|pada|sesuje|not|doesn't|isn't|won't|fails|crashes)(?=\s|$)|\b(?:jav|vrn|vrac|vrz|mec|izpis|pokaz|kaze|throw|return|show|report)\w*\s+(?:\S+\s+)?(?:napak|error)/;
/** Cel del povedi je opis okvare: »cenik.csv se ne odpre«, »napaka je v a.js«. Taka omemba naročene mape ne zoži. */
const OKVARE = "(?:napak|hrosc|tezav|problem|error|bug|typo|issue)\\w*";
const OPIS_OKVARE = new RegExp([
  "(?:^|\\s)(?:se\\s+)?ne\\s+(?:se\\s+)?(?:dela|delajo|deluje|delujejo|gre|gredo|odpre|odprejo|odpira|odpirajo|zazene|zazenejo|reagira|reagirajo|nalozi|nalozijo|nalaga|nalagajo|prikaze|prikazejo|prikazuje|kaze|kazejo|tece|prevede|prevaja|uspe|odziva|odzove|konca)(?:\\s+(?:vec|prav|pravilno|dobro|povsod|vedno|v redu))?\\s*$",
  `\\b(?:ima|imajo|jav\\w*|vrn\\w*|vrze|vraca|mece|pokaze|has|have|shows?|throws?|returns?|gives?|reports?)\\s+(?:\\S+\\s+){0,2}?${OKVARE}`, `\\b${OKVARE}\\s+(?:je|so|is|are)\\s+(?:\\S+\\s+){0,2}?§`, `§\\d+\\s+(?:je|so|is|are)\\s+(?:\\S+\\s+){0,2}?${OKVARE}\\s*$`,
  "\\b(?:je|so|is|are)\\s+(?:\\S+\\s+)?(?:prazn|pokvarjen|polomljen|narobe|napacn|empty|blank|broken|wrong|missing|corrupt)\\w*\\s*$", "(?:^|\\s)(?:pade|pada|sesuje|sesuva|crka|crashes|fails|breaks)(?=\\s|$)", "\\b(?:does|do|is|are|will|can)(?:n'?t|\\s+not)\\s+(?:work|load|open|start|run|compil|show|respond|render|display|pars)\\w*",
].join("|"));
/** »v ~/x je datoteka a.js«, »predvsem a.js«: omemba brez druge vsebine. */
const NEVTRALNE = mnozica("ena eno datoteka mapa tabela preglednica sem smo imam imamo ima imata tam tukaj notri nahaja nahajajo lezi it's there there's have has here this that these those which one glavna glavni glavno nova novi novo zadnja zadnji main new latest last predvsem zlasti posebej posebno sploh vkljucno recimo primer npr takole tako oblika obliki like example zacni including especially particularly mainly mostly starting start first with");
const nevtralna = (del: string): boolean => del.includes("§") && !ZOZI.test(del) && del.split(/\s+/).filter(Boolean).every((w) => w.startsWith("§") || w.length < 3 || [NEVTRALNE, VRSTA_KRAJA, NAGOVOR, PREDLOGI].some((m) => m.has(w)));
const SAMO_KRAJ = new RegExp(`(?:^|\\s)(?:samo|le|zgolj|only|just)\\s+(?:(?:${[...VRSTA_KRAJA].join("|")}|v|na|iz|in|from)\\s+)*§([\\d+]+)`);
/** Za drugim krajem naštevanja (»popravi ~/x in ~/y tako, da …«) sme naprej samo znana beseda: »~/x, a.js preskoči« ni naštevanje. */
const NADALJUJE = mnozica("tako skupaj hkrati danes da ker kot prosim zdaj takoj hitro tudi please now also too together");
/** Ob glagolu: vez, zanikanje ali povratni glagol (»stran se ne odpre«) ne povejo, kaj kdo naredi. */
const NI_DELO = mnozica("je so bo bodo ni niso ne se");
/** Besede na -aj, ki niso velelnik. */
const NI_UKAZ = mnozica("vceraj predvceraj skoraj polozaj tecaj znacaj sijaj zmaj");
/** §n v besedilu: povedana mapa ali pot (null = dvoumna ali nedovoljena) ali samo ime datoteke. */
type Mesto = { pot: string | null; ime?: string };
type Del = { vrsta: "zapis" | "branje" | "drug" | "brez"; /** Kraj, ki ob glagolu nima znane vloge (»popravi ~/x cenik.csv perskoči«). */ nejasen: boolean; /** Besede za krajem. */ rep?: string; razred?: Razred; cilji: Array<{ mesta: number[]; naravnost: boolean }>; /** Predmet kopiranja ali shranjevanja (»kopiraj a.txt v ~/x«); prazen, kadar ga del ne pove s krajem. */ viri?: number[]; /** Mesta premika: predmet, »iz« in »v«. */ premik?: { naMestu: boolean; predmet: number[]; iz: number[]; v: number[] }; zagon?: boolean; obViru?: boolean; omenjeni: number[]; vsebina: boolean; /** Velelnik ali prošnja, ne pripoved ali prepoved. */ ukaz: boolean; /** »lahko«, »bi«: velja tudi za naslednji glagol povedi (»… in ga shraniš«). */ prosnja: boolean; /** »skripta prebere ~/a«, »kako program popravi ~/b«: delo drugega. */ opis: boolean; /** »shrani«, »popravi«: velelnik ali 3. oseba. */ dvoumen: boolean };

/** Velelniki, ki jih skupni seznam (ponavljanje-besede.ts) nima. */
const UKAZI_DODATNI = mnozica("uporabi uporabite use google surf");
const jeVelelnik = (w: string, en: boolean): boolean => (en ? UKAZI_EN.has(w) : !NI_UKAZ.has(w) && ["u", "d"].includes(oblika(w, w))) || UKAZI_DODATNI.has(w);
const jeGlagol = (w: string, en: boolean): boolean => GLAGOLI.has(w) || PREMIKI.has(w) || (en && PREMIKI_EN.has(w)) || (en && GLAGOLI_EN.has(w)) || jeVelelnik(w, en);

/** Od kod in kam po besedah tega dela: »iz ~/x«, »v ~/y«; kraj brez predloga je predmet premika. */
function premikDela(z: readonly string[], g: number, naMestu: boolean, mesta: (w?: string) => number[] | null, pred: (i: number, od: number) => number): NonNullable<Del["premik"]> {
  const r = { naMestu, predmet: [] as number[], iz: [] as number[], v: [] as number[] };
  for (const [i, w] of z.entries()) {
    const m = mesta(w);
    if (!m) continue;
    const p = z[pred(i, 0)] ?? "";
    if (["iz", "z", "s", "from"].includes(p)) r.iz.push(...m);
    else if (V_KRAJ.has(p)) r.v.push(...m);
    else if (pred(i, 0) === g || NAGOVOR.has(p)) r.predmet.push(...m);
  }
  return r;
}

/** Deli povedi in med njimi ločila (vejica, veznik). */
const deliPovedi = (poved: string, en: boolean): string[] => poved.replace(/[.!?;\s]+$/, "").split(new RegExp(`(,(?!\\d)|(?<=\\s)(?:${en ? "" : "in|"}ter|nato|potem|zatem|pa|ampak|and|then|but)(?=\\s))`));

/** Kaj naroči en del povedi: v katere kraje piše in katere samo omeni. Kar ni v znani obliki, ne naroči nič. */
function preberiDel(del: string, prejsnji: string, en: boolean, prosnja: boolean): Del {
  const z = del.split(/\s+/).filter(Boolean);
  const mesta = (w = ""): number[] | null => (w.startsWith("§") ? w.slice(1).split("+").map(Number) : null);
  const izid: Del = { vrsta: "drug", nejasen: false, cilji: [], omenjeni: z.flatMap((w) => mesta(w) ?? []), vsebina: false, ukaz: false, prosnja: false, opis: false, dvoumen: false };
  // »rada bi, da …«, »zelo bi bila vesela, če …«; »Ana vpraša, ali lahko …« in »David bi rad, da …« nista prošnji Lini
  const uvod = prejsnji.split(/\s+/).filter(Boolean);
  const odvisen = /^\s*(?:(?:in|ter|pa|in pa)\s+)?(?:ali|a|da|ce|if|whether|that)\s/.test(del);
  const zaLino = !odvisen || uvod.every((w) => w.startsWith("§") || [NAGOVOR, MODALNI, UVOD_PROSNJE].some((m) => m.has(w))) || (uvod.some((w) => GLAGOLI.get(w)?.ukaz || (en && GLAGOLI_EN.has(w)) || BRALNI.test(w)) && !/\b(?:povej|razlozi|pojasni|preveri|ugotovi|tell|explain|check)\b/.test(prejsnji));
  const prosi = (w: string): boolean => zaLino && (MODALNI.has(w) || (w === "da" && PROSNJA.test(prejsnji)));
  const g = z.findIndex((w, i) => jeGlagol(w, en) || ((BRALNE_OBLIKE.has(w) || OBLIKE_ZAGONA.has(w)) && (prosnja || z.slice(0, i).some(prosi))));

  /** Mesto besede pred krajem i, brez »datoteko«, »projekt«, »the«. */
  const pred = (i: number, od: number): number => {
    let j = i - 1;
    while (j >= od && VRSTA_KRAJA.has(z[j]!)) j--;
    return j;
  };
  /** Besede pred mestom `konec` brez krajev s predlogom; kraji gredo v `cilji`. */
  const predMestom = (konec: number, cilji: Del["cilji"] = []): string[] => {
    let ostanek: number[] = [];
    for (let i = 0; i < konec; i++) {
      const m = mesta(z[i]);
      if (!m) {
        ostanek.push(i);
        continue;
      }
      const j = pred(i, 0);
      const predlog = j >= 0 && PREDLOGI.has(z[j]!);
      if (predlog ? V_KRAJ.has(z[j]!) : j < 0 || NAGOVOR.has(z[j]!)) cilji.push({ mesta: m, naravnost: !predlog });
      // »iz vseh CSV v ~/x naredi …«: vir pred krajem ni osebek
      const vir = predlog ? ostanek.filter((x) => x < j && IZ_VIRA.has(z[x]!)).at(-1) ?? j : j + 1;
      ostanek = ostanek.filter((x) => x < (predlog && j - vir <= 4 ? vir : predlog ? j : j + 1));
    }
    return ostanek.map((i) => z[i]!);
  };
  /** Glagol v 3. osebi s predmetom, pred njim osebek ali »kako«, »ki«, »ali«; »stran ne dela« in »ali stran dela« nista opis dela. */
  const opisuje = (ukaz: boolean): boolean => {
    if (en) return g > 0 && !ukaz && !z.slice(0, g).some((w) => /n't$|^(?:not|never)$/.test(w));
    return !OKVARA.test(del) && z.some((w, i) => {
      if (i <= (ukaz ? g : 0) || i === z.length - 1 || !["3", "d"].includes(oblika(w, w)) || z.slice(i - 1, i + 2).some((x) => NI_DELO.has(x))) return false;
      const spredaj = predMestom(i).filter((x) => !NAGOVOR.has(x) && !MODALNI.has(x));
      return spredaj.some((x) => PODREDNI.has(x) || VPRASALNICE.has(x) || x === "ali" || x === "da") || (!ukaz && spredaj.length > 0 && !PREDMET_SPREDAJ.test(spredaj.at(-1)!));
    });
  };
  if (g < 0) return { ...izid, vrsta: "brez", opis: opisuje(false) };
  const sl = GLAGOLI.get(z[g]!);
  const razred = sl?.razred ?? (en ? GLAGOLI_EN.get(z[g]!) : undefined);
  const selitev = PREMIKI.get(z[g]!) ?? (en ? PREMIKI_EN.get(z[g]!) : undefined);

  // pred glagolom: nagovor, kraj s predlogom ali predmet; »kako popravim«, »skripta popravi« in »ki popravi« niso naročilo
  const spredaj = predMestom(g, izid.cilji);
  const svoj = spredaj.some(prosi);
  const modalni = svoj || prosnja;
  const besede = spredaj.filter((w) => !NAGOVOR.has(w) && !MODALNI.has(w) && !(svoj && ["a", "ali", "da"].includes(w)));
  const predmet = ZA_VSAK.test(besede.join(" ")) ? [] : besede;
  const ukaz = !((((sl ?? selitev)?.ukaz === false) && !modalni) || predmet.length > 3 || (predmet.length && !PREDMET_SPREDAJ.test(predmet.at(-1)!))
    || predmet.some((w) => [PREDLOGI, PODREDNI, VPRASALNICE, OSEBKI].some((s) => s.has(w)) || ["da", "naj", "se", "ne", "nikar", "nic", "never", "not", "don't"].includes(w) || oblika(w, w) !== ""));
  if (ukaz && selitev) izid.premik = premikDela(z, g, selitev.naMestu, mesta, pred);
  Object.assign(izid, { zagon: ukaz && (ZAGON.test(z[g]!) || OBLIKE_ZAGONA.has(z[g]!)), obViru: OB_VIRU.test(z[g]!), prosnja: ukaz && modalni, opis: opisuje(ukaz), dvoumen: en || oblika(z[g]!, z[g]!) === "d" });
  if (!razred) return { ...izid, vrsta: BRALNI.test(z[g]!) || BRALNE_OBLIKE.has(z[g]!) ? "branje" : "drug", cilji: [], vsebina: !en && !OKVARA.test(del) && z.slice(g + 1).some((w) => jeVelelnik(w, en)), ukaz };
  if (!ukaz) return { ...izid, cilji: [] };

  // za glagolom: kraj takoj za njim je predmet, za »v«, »na«, »kot« cilj; nov glagol ali veznik začne vsebino
  let vir = false;
  for (let i = g + 1; i < z.length; i++) {
    const w = z[i]!;
    const m = mesta(w);
    if (m) {
      const j = pred(i, g + 1), naprej = z[i + 1] ?? "";
      // drugi kraj brez predloga: »popravi ~/x samo a.js« ga naroči, »popravi ~/x a.js perskoči« in »… samo a.js ne« pa ne
      const sam = z.slice(g + 1, i).some(mesta) && !PREDLOGI.has(z[j]!) && !V_KRAJ.has(z[j]!);
      if (/^(?:ne|not|nic|nikar|nikoli|never)$/.test(naprej === "pa" ? z[i + 2] ?? "" : naprej) || (sam && (!NAGOVOR.has(z[j]!) || (naprej && !NADALJUJE.has(naprej) && !PREDLOGI.has(naprej))))) izid.nejasen = true;
      else if (j > g && V_KRAJ.has(z[j]!)) !vir && izid.cilji.push({ mesta: m, naravnost: false });
      else if (j === g || NAGOVOR.has(z[j]!)) izid.cilji.push({ mesta: m, naravnost: true });
    } else if (PODREDNI.has(w) || VPRASALNICE.has(w) || (!en && (w === "da" || w === "naj" || ["u", "d", "m", "2", "3"].includes(oblika(w, w))))) {
      izid.vsebina = true;
      break;
    } else if (IZ_VIRA.has(w)) {
      let j = i + 1;
      while (VRSTA_KRAJA.has(z[j] ?? "")) j++;
      if (!mesta(z[j])) vir = true;
    }
  }
  // »popravi vse v ~/x berz arhiva«: kar sledi kraju, ni več predmet; »popravi v ~/x cenik« pa je
  const [prvi, zadnji] = [z.findIndex((w, i) => i > g && mesta(w)), z.reduce((n, w, i) => (mesta(w) ? i : n), -1)];
  if (prvi > 0 && pred(prvi, 0) !== g + 1) izid.rep = z.slice(zadnji + 1).join(" ");
  if (PREDMET_JE_VIR.test(z[g]!)) {
    izid.viri = izid.cilji.flatMap((c) => (c.naravnost ? c.mesta : []));
    izid.cilji = izid.cilji.filter((c) => !c.naravnost);
  }
  return { ...izid, vrsta: "zapis", razred, ukaz };
}

/** Ime datoteke brez mape je datoteka in ne naslov ali tehnologija (»safeer.si«, »node.js«): po končnici ali besedi pred njim. */
const DOKUMENT = /\.(?:pdf|docx?|odt|rtf|txt|csv|xlsx?|ods|pptx?|odp|epub|jpe?g|png|gif|webp|heic|svg|bmp|tiff?|mp3|wav|mp4|mkv|avi|json|xml|html?|ya?ml|log|ini|eml|ics|vcf|sql|srt|7z|rar|tar|gz)$/i;
const BESEDA_DATOTEKA = "(?:datotek|dokument|skript|slik|fotografij|tabel|preglednic|prezentacij|racun|file|script|picture|photo|spreadsheet|presentation)\\w*";
/** »Kaj piše v ~/x«, »koliko slik je v mapi Slike«; »kako v Dokumentih naredim …« in »zakaj« sta vprašanji za pogovor. */
const VPRASA_VSEBINO = /^(?!.*\b(?:kako(?!\s+(?:velik|dolg|star|tezk))|kok(?!\s+(?:velik|dolg|star|tezk)|(?:\s+[a-z]+(?<!m|s|mo|te)){1,2}\s+(?:je|imam?|imas|mam|mas|so)\b)|zakaj|zakej|how (?:to|do|can)|why)\b).*\b(?:kaj|kva|kdo|kdaj|koliko|kolko?|kater\w+|ker(?:a|i|o|ga)|kje|kako|kok|what|who|when|where|which|how (?:much|many|big|large|long|old))\b/;
const ISCE_DATOTEKO = new RegExp(`\\b(?:poisci\\w*|najdi\\w*|find|locate|search for)\\s+${BESEDE}(?:datotek\\w*|pdf\\w*|files?)\\b`);

/** Del brez glagola, zaimka in veznika: nadaljuje naštevanje pred seboj. */
const samoPredmet = (del: string): boolean => del.split(/\s+/).every((w) => !["ne", "je", "so", "bo", "da", "naj", "se"].includes(w) && ![PODREDNI, VPRASALNICE, OSEBKI].some((s) => s.has(w)) && oblika(w, w) === "");

const ZAVRACA = new RegExp(`(?<![\\w'])(?:${ZAVRNE})(?![\\w'])`);
/** »pismo je zaupno«, »the letter is private«: ob kopiranju zavrnitev; »kopiraj zasebne slike« ni. */
const ZAUPNO = "zaup\\w*|zaseb\\w*|osebn\\w*|skrivn\\w*|tajn[aeiou]?|privat\\w*|intim\\w*|obcutljiv\\w*|confidential|private|secret|sensitive|personal";
const JE_ZAUPNO = new RegExp(`(?<![\\w'])(?:je|so|sta|is|are)\\s+(?:\\S+\\s+){0,2}?(?:${ZAUPNO})\\b`);
/** Za temi besedami je zavrnjeno samo, kar sledi. */
const RAZEN = /(?<![\w'])(?:razen|brez|minus|except(?: for)?|excluding|without|but not|ne pa)(?![\w'])(.*)$/s;
const ZANIKAN_GLAGOL = /(?<![\w'])(?:(?:nic|nicesar)\s+)?(?:ne|nikar|not|don'?t|never|(?:do|does|did|could|can|is|are)(?:n'?t|\s+not))\s+(?:(?:se|si|me|mi|ga|jih|jo|pa|vec|nic|the)\s+)*([\w']+)/g;
/** Ob kopiranju ne zavrnejo ničesar: »ne najdem pisma«, »ne briši izvirnika«, »ne spreminjaj imena«. */
const NE_ZAVRNE = /^(?:(?:najdem|vidim|vem|znam|morem|spomnim|razumem|find|see|know|remember|work|open|load|start|run)$|(?:po|iz|z)?bris|delet|remov|spremin|spremen|popravl|pokvar|izgub|premik|premak|preimen|chang|modif|edit|renam|mov|los)/;
/** »računov ne rabim«, »I don't need the cv«: kar stoji ob njih, je zavrnjeno. */
const POTREBA = /^(?:rabi\w*|potrebuj\w*|need|bother|matter|mind|think|wait\w*|cakaj\w*)$/;
/** Zavrnjeni del (»pisma pa ne«, »razen pisma«) ali null. »se ne odpre«, »ne sprašuj za vsak račun« in »brez napak« niso zavrnitev. */
const zavraca = (cel: string): string | null => {
  const del = cel.replace(ZANIKAN_GLAGOL, (x, w: string) => ((NEDOLZNE.test(w) && !POTREBA.test(w)) || NE_ZAVRNE.test(w) || oblika(w, w) === "3" ? " " : x)).replace(/\bbrez\s+(?:napak|tezav|skrbi|zapletov|komplikacij|panike)\b/g, " ");
  if (!(ZAVRACA.test(del) || JE_ZAUPNO.test(del)) || nedolzen(cel)) return null;
  const po = RAZEN.exec(del)?.[1];
  return po === undefined ? del : nedolzen(`brez ${po}`) ? null : po;
};
/**
 * Deli, ki jih `jedro` prepozna, z deli ob njih, ki samo naštevajo: »razen pisma, računa in cenika« naprej, »pisma in računa pa ne« nazaj. Nazaj gre samo, če
 * zavrnjeno stoji pred zavrnitvijo (»a, b v ~/x, izpusti c« ne zavrne b), in do dela, ki pove cilj.
 */
function skupine(t: string, en: boolean, jedro: (del: string) => string | null): Array<{ jedro: string; kaj: string }> {
  const kosi = t.split(MEJA_ODSEKA), kaj = kosi.map((d, i) => (i % 2 ? null : jedro(d)));
  const nasteva = (i: number, meja: number): boolean => /^(?:,|\s(?:in|ter|and))$/.test(kosi[meja] ?? "") && kaj[i] === null && !nedolzen(kosi[i]!) && samoPredmet(kosi[i]!.replace(/[.\s]+$/, "").replace(/\bpisem\b/g, "pisma").trim()) && !kosi[i]!.split(/\s+/).some((w) => jeGlagol(w, true));
  return kaj.flatMap((x, i) => {
    if (x === null) return [];
    const deli = [x], za = kosi[i]!.split(ZAVRACA).slice(1).join(" "), zadaj = zavrnjeno(za, en);
    // »razen cenika in pogodbe«: tudi drugo našteto je izvzeto, tudi kadar presoja reče »da«
    for (let j = i + 2; nasteva(j, j - 1); j += 2) deli.push(kosi[j]!);
    if (!(zadaj.mesta.length + zadaj.imena.length + zadaj.besede.length) && !ohranja(kosi[i]!)) for (let j = i - 2; nasteva(j, j + 1) && !KRAJ_S_PREDLOGOM.test(en ? kosi[j]! : kosi[j]!.replace(/^\s*in\s/, " ")); j -= 2) deli.push(kosi[j]!);
    return [{ jedro: kosi[i]!, kaj: deli.join(" ") }];
  });
}
const PREDLOG_KRAJA = "(?:iz|od|z|s|v|na|do|pod|from|of|in|on|to|into|onto|at|inside|under)";
/** »iz mape §0«, »v §1«: kraj s predlogom in besedami med njima. */
const KRAJ_S_PREDLOGOM = new RegExp(`(?:^|\\s)${PREDLOG_KRAJA}\\s+(?:(?!§|${PREDLOG_KRAJA}\\s)\\S+\\s+){0,3}§[\\d+]+(?:\\s+(?:folder|directory)\\b)?`);
const VSE = /(?<![\w'])(?:vse|vsa|oboje|everything|all|both)(?![\w'])/;
const DOLOCA = /^(?:vse|vsi|vsa|vseh|oboje|both|vsak\w*|moj\w*|svoj\w*|tist\w*|the|all|any|every|his|her|its|our|their|this|that|these|those)$/;
const KDAJ = mnozica("tokrat danes jutri kasneje pozneje spet ponovno znova previdno natancno hkrati vedno kar posebej again later today tomorrow tonight carefully");
/** Besede, ki kaj pomenijo: brez krajev, glagolov, predlogov, določil, nagovora in tega, kar je za »razen«. */
const vsebinske = (t: string): string[] => t.slice(0, t.search(RAZEN) >= 0 ? t.search(RAZEN) : undefined).replace(new RegExp(KRAJ_S_PREDLOGOM, "g"), " ").replace(/§[\d+]+/g, " ").split(/[^\p{L}\p{N}']+/u)
  .filter((b) => imenuje(b) && !/^(?:.|\d\d)$/u.test(b) && !DOLOCA.test(b) && ![NADALJUJE, KDAJ].some((m) => m.has(b)));
const VRSTE_DATOTEK: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:slik|fotk|fotograf|posnetk|zaslonsk|pictures?$|photos?$|images?$|screenshots?$|jpe?g|png)/, "jpe?g|png|gif|webp|heic|bmp|tiff?|svg"], [/^(?:video|film|posnetk|videos?$|movies?$|clips?$|mp4)/, "mp4|mkv|avi|mov|webm|m4v"],
  [/^(?:glasb|pesm|skladb|posnetk|music$|songs?$|audio|tracks?$|mp3)/, "mp3|wav|flac|ogg|m4a|aac|opus"], [/^(?:dokument|documents?$)/, "pdf|docx?|odt|rtf|txt|md|xlsx?|ods|csv|pptx?|odp"], [/^pdf/, "pdf"],
  [/^(?:preglednic|tabel|spreadsheets?$|csv|xlsx?)/, "xlsx?|ods|csv"], [/^(?:predstavit|prezentacij|prosojnic|presentations?$|slides?$|pptx?)/, "pptx?|odp"], [/^(?:arhiv(?:e|i|ov)$|archives?$|zip)/, "zip|7z|rar|tar|gz"],
];
const SPLOSNO = /^(?:\?$|datotek|podmap|map[aeio]?$|vsebin|stvar|zadev|gradiv|ostal|drug|files?$|folders?$|contents?$|stuff$|things?$|items?$|everything$|rest$|other)/;
const vrstaBesede = (b: string): RegExp | null => { const v = VRSTE_DATOTEK.flatMap(([r, k]) => (r.test(b) ? [k] : [])); return v.length ? new RegExp(`\\.(?:${v.join("|")})$`, "i") : null; };
const ZNANA_VRSTA = new RegExp(`\\.(?:${VRSTE_DATOTEK.map(([, k]) => k).join("|")})$`, "i");
/** »vse«, »datoteke«, »vsebino«: vse iz mape. »slike in videe«: ti dve vrsti. Kar je opisano drugače (»pogodbe«, »slike z morja«), preveri samo ime. */
function predmet(besede: readonly string[]): Predmet {
  if (!besede.length || besede.some((b) => SPLOSNO.test(b))) return { vrsta: null, opisano: false };
  const vrste = besede.flatMap((b) => vrstaBesede(b)?.source ?? []);
  return vrste.length === besede.length ? { vrsta: new RegExp(vrste.join("|"), "i"), opisano: false } : { vrsta: null, opisano: true };
}
const OSTALE = /^(?:drug|ostal|other|rest$|else$)/;
const OBOJE = /(?<![\w'])(?:oboje|oba|obe|obeh|both)(?![\w'])/;
/** »tudi pismo«: še en predmet kopije. */
const TUDI = /^\s*(?:(?:prosim|zdaj|please|now)\s+)*(?:tudi|predvsem|zlasti|najprej|vkljucno(?:\s+[sz])?|also|including|especially|plus)\s/;
/** Besede dela, ki so lahko ime datoteke. */
const omenjeneBesede = (t: string): string[] => razrezi(t).filter((w) => !KRATKE.has(w) && !/^\d+$/.test(w) && ![VEZNE, NAGOVOR, MODALNI, PREDLOGI, VPRASALNICE, PODREDNI].some((m) => m.has(w)));
/** »naj ostane«, »ne potrebujem«, »pusti pri miru«, »izvirnik ostane«: ob zavrnitvi ne povedo, kaj. */
const NI_PREDMET = new RegExp(`^(?:kot|kakor|(?:${ZAUPNO})|izvirnik\\w*|original\\w*|naj|mora\\w*|sme\\w*|must|should|(?:potrebuje|zeli|rabi|hoce|mara)(?:m|mo|s|te)?|treba|potrebn\\w*|nujn\\w*|needed|need|bother|matter|mind|worry|touch\\w*|want|like|includ\\w*|tak(?:e|ing)|copy\\w*|vkljuc\\w*|vzem\\w*|jemlj\\w*|zajem\\w*|mir[ua]?|pokoju|alone|zraven|tam|out)$`);
/** »cv-ja«, »PDF-ov«. */
const KONCNICA_KRATICE = /-(?:j?[aeiou]|j?ev|j?em|ov|om|jih|ih|ji|mi|jema)$/;
/**
 * »obdrži imena datotek«, »izvirniki naj ostanejo, kjer so«, »don't touch the originals«: kaj kopiranje pusti pri miru, ne česa ne kopira. V takem delu so SAMO
 * te besede: ohranjena lastnost ali izvirnik, glagol ohranjanja in vezne.
 */
const LASTNOST = /^(?:izvirn\w*|original\w*|obstojec\w*|existing|imen[aio]?|naziv\w*|struktur\w*|razpored\w*|hierarhij\w*|format\w*|datum\w*|kakovost\w*|names?|filenames?|structures?|hierarchy|layout|dates?|timestamps?|quality)$/;
const PREPISE = /^(?:prepis\w*|povoz\w*|overwrit\w*)$/;
const OHRANI = /^(?:obdrz\w*|ohran\w*|pust\w*|osta(?:n|t)\w*|dotik\w*|dotakn\w*|(?:iz|po)?bris\w*|spremin\w*|spremen\w*|popravl\w*|prem[ia]k\w*|preimen\w*|keep\w*|preserv\w*|retain\w*|leav\w*|stay\w*|remain\w*|touch\w*|delet\w*|chang\w*|modif\w*|mov\w*|edit\w*|alter\w*|renam\w*)$/;
const OBSTOJECE = /^(?:obstojec\w*|existing)$/, PRESKOCI = /^(?:preskoc\w*|skip\w*)$/;
const OB_OHRANI = /^(?:datotek\w*|dokument\w*|(?:pod)?map(?:a|e|i|o|ah|am)?|files?|(?:sub)?folders?|director(?:y|ies)|naj|enak\w*|nespremenj\w*|nedotaknj\w*|unchanged|untouched|intact|same|place|mest\w*|where|they|are|kjer|kot|kakor|mir\w*|alone|tam|there|svoj\w*|njihov\w*|their|its|the|all|vse|vsi|vsa|prosim|please|tudi|also|pri|and|ter|not|don|without|brez|nic\w*|nikar|never|anything|any|should|must|mora\w*)$/;
const ohranja = (del: string): boolean => {
  const z = razrezi(del).filter((w) => !KRATKE.has(w));
  const ima = (r: RegExp): boolean => z.some((w) => r.test(w)), obstojece = ima(OBSTOJECE) && ima(PRESKOCI);
  return (obstojece || ima(PREPISE) || (ima(LASTNOST) && ima(OHRANI))) && z.every((w) => [LASTNOST, OHRANI, PREPISE, OB_OHRANI].some((r) => r.test(w)) || (obstojece && PRESKOCI.test(w)));
};
/** Kraji, imena in besede zavrnjenega dela. Kraj za »v« je cilj; »pisma iz ~/x« zavrne pisma, ne ~/x. */
function zavrnjeno(kaj: string, en: boolean): { mesta: number[]; imena: string[]; besede: string[] } {
  const r = { mesta: [] as number[], imena: [] as string[], besede: [] as string[] };
  let prej = "";
  for (const w of kaj.replace(/\w+n't\b/g, " ").split(/[\s"'»«„“”,;:!?()]+/).map((x) => x.replace(/\.+$/, "").replace(KONCNICA_KRATICE, "")).filter(Boolean)) {
    if (w.startsWith("§")) {
      if (!(V_KRAJ.has(prej) && (en || prej !== "in")) && !(IZ_VIRA.has(prej) && r.imena.length + r.besede.length)) r.mesta.push(...w.slice(1).split("+").map(Number));
    } else if (/[^.]\.[a-z][a-z0-9]{0,7}$/.test(w)) r.imena.push(path.basename(w));
    else r.besede.push(...razrezi(w).filter((b) => imenuje(b) && !ZAVRACA.test(b) && !NI_PREDMET.test(b) && !KDAJ.has(b)));
    if (!VRSTA_KRAJA.has(w)) prej = w;
  }
  if (r.besede.some((b) => OSTALE.test(b))) r.besede = r.besede.filter((b) => !/^(?:datotek|dokument|stvar|files?$|things?$|items?$)/.test(b)); // »ostale datoteke« so ostale
  // »razen vseh pisem« zavrne pisma, »vsega pa ne« pa ne pove, česa
  if (r.mesta.length + r.imena.length || r.besede.some((b) => !DOLOCA.test(b))) r.besede = r.besede.filter((b) => !DOLOCA.test(b));
  return r;
}

/** Ob prepovedi ne pove, za katero datoteko gre: »datotek ne spreminjaj več«, »kode se ne dotikaj«, »don't write anything to disk«. */
const NEDOLOCNO = /^(?:vec|mor\w*|nikamor|nikjer|nikar|nikakor|nadaljnj\w*|trenutno|dokument\w*|kod[aeio]|program\w*|projekt\w*|besedil\w*|disk\w*|racunalnik\w*|kar\w*|cesar\w*|not|any\w*|right|ever|documents?|code|disk|computer|changes?|writ\w*|tell|say)$/;
/** »ničesar ne spreminjaj«, »samo poglej«: prepoved vsega. »Pogodbe se ne dotikaj« govori samo o njej, zato jo presodi model. */
const prepoveVse = (vse: string, en: boolean): boolean => odseki(vse.replace(NOV_UKAZ, ". ")).some((d) => {
  if (!prepoveduje(d)) return false;
  const { mesta, imena, besede } = zavrnjeno(d, en);
  return !OMEJITVE[0]!.test(d) || !(mesta.length || imena.length || besede.some((b) => ![SPLOSNO, DOLOCA, NEDOLOCNO, JE_SPREMEMBA].some((r) => r.test(b))));
});

/** »novo mapo Arhiv v …«: pred krajem stoji ime mape, ki je še ni: v narekovajih, ena beseda ali več besed z veliko začetnico (»za račune« ni ime). */
const V_NOVI_MAPI = (en: boolean): RegExp => new RegExp(`(?:nov\\p{L}*\\s+(?:pod)?map\\p{L}*|new\\s+(?:sub)?folder)\\s+((z\\s+imenom\\s+|called\\s+|named\\s+)?(?:["'»„“]([^"'»«„“”/]+)["'«“”]|([\\p{L}\\p{N}][\\p{L}\\p{N}_-]*(?:\\s+[\\p{L}\\p{N}][\\p{L}\\p{N}_-]*){0,3}?))\\s+(?:${en ? "in|on|inside|within" : "v|na|znotraj"})\\s+(?:(?:map\\p{L}+|moj\\p{L}*|svoj\\p{L}*|the|my)\\s+)*["'»«„“]?)$`, "iu");
/** Kraj je zapisan s potjo; povedan po imenu ima polje pot. */
const jeZapisan = (k: { ime: string; pot?: string }): boolean => k.pot === undefined && path.isAbsolute(k.ime);
/** »pospravi namizje«, »uredi moje prenose«: kraj brez predloga; ureja se razpored datotek, ne njihova vsebina. */
const POSPRAVI = /(?<!\p{L})(?:(pospravi|uredi|razvrsti|razporedi|organiziraj|sortiraj)(te)?|tidy(?: up)?|clean(?: up)?|organi[sz]e|sort)\s+((?:moje|svoje|my|the)\s+)?(namizje|desktop|prenose|prejeme|downloads)(?!\p{L})/giu;
const sPredlogom = (b: string): string => b.replace(POSPRAVI, (_, sl: string | undefined, te = "", svoje = "", kraj: string) => `${sl ? `pospravi${te}` : "tidy"} ${/^[nd]es|^nam/i.test(kraj) ? (sl ? "na" : "on") : sl ? "v" : "in"} ${svoje}${kraj}`);
/** Zapisane poti in ob njih še mape po imenu (»kopiraj ~/x.pdf na namizje«); krajiVBesedilu ob poti imen ne bere, ker išče eno delovno mapo. */
function vsiKraji(besedilo: string, o: Okolje): ReturnType<typeof krajiVBesedilu> {
  const beri = (t: string): ReturnType<typeof krajiVBesedilu> => krajiVBesedilu(t, o.dovoljene, o.dom, o.vpisane);
  let { b, kraji } = beri(sPredlogom(besedilo));
  // »v Dokumenti/Računi«: pot, ki se začne z imenom mape, ni mapa sama
  const poti = kraji.flatMap((k) => { const m = k.pot && /^\/[^\s"'»«„“”,;:!?()]*[\p{L}\p{N}]/u.exec(b.slice(k.do)); return m ? [{ od: k.od, do: k.do + m[0].length, pot: k.pot + m[0] }] : []; });
  if (poti.length) ({ b, kraji } = beri(poti.reduceRight((t, k) => `${t.slice(0, k.od)}${/\s/.test(k.pot) ? `"${k.pot}"` : k.pot}${t.slice(k.do)}`, b)));
  // »v novo mapo Arhiv v Dokumentih« je ~/Dokumenti/Arhiv, ne vse v ~/Dokumenti
  const novaV = V_NOVI_MAPI(jeAngleski(b));
  const nove = kraji.flatMap((k) => { const kje = k.pot ?? k.ime, m = path.isAbsolute(kje) ? novaV.exec(b.slice(Math.max(0, k.od - 200), k.od)) : null; return m && (m[2] || !/^\p{Ll}\S*\s/u.test(m[4] ?? "")) ? [{ od: k.od - m[1]!.length, do: k.do, pot: path.join(kje, m[3] ?? m[4]!) }] : []; });
  if (nove.length) ({ b, kraji } = beri(nove.reduceRight((t, k) => `${t.slice(0, k.od)}"${k.pot}"${t.slice(k.do)}`, b)));
  if (!kraji.some(jeZapisan)) return { b, kraji };
  const brezPoti = kraji.reduce((t, k) => t.slice(0, k.od) + "x".repeat(k.do - k.od) + t.slice(k.do), b);
  const imena = krajiVBesedilu(brezPoti, o.dovoljene, o.dom, o.vpisane).kraji.filter((x) => !kraji.some((k) => k.od < x.do && x.od < k.do));
  return { b, kraji: [...kraji, ...imena].sort((x, y) => x.od - y.od) };
}
const OB_MAPI = "(?:(?:map\\p{L}+|moj\\p{L}*|svoj\\p{L}*|the|my|folder|directory)\\s+)*";
const KI_JE = "(?:ki|which|that)\\s+(?:je|se\\s+nahaja|lezi|leži|is|lives?|sits?)\\s+";
const PRVA = "^[\"'»«“”]?(?:\\s+(?:sub-?folder|folder|directory))?";
/** »mapo Dokumenti v Projektih«, »mapo Računi, ki je na namizju«: mapa z imenom v drugi mapi (mestnik, ne »iz Prenosov v Slike«). Če je tam ni, ni jasno, katera je mišljena. */
const vMapi = (en: boolean): RegExp => new RegExp(`${PRVA}(?:\\s+|,?\\s+${KI_JE})(?:(?:located|stored|found|kept)\\s+)?(?:${en ? "in|on" : "v|na"})\\s+${OB_MAPI}["'»«„“]?$`, "iu");
/** Te zveze vedno povedo, da je prva mapa v drugi: »znotraj«, »inside«, »subfolder of«, »podmapo Računi mape Dokumenti«. */
const ZNOTRAJ = "(?:znotraj|pod|inside|within|under(?:neath)?|beneath|below|of)";
const V_DRUGI = new RegExp(`${PRVA}(?:,?\\s+(?:${KI_JE})?(?:(?:located|stored|found|kept|nested)\\s+)?${ZNOTRAJ}\\s+${OB_MAPI}|\\s+mape\\s+)["'»«„“]?$`, "iu");
/** Drugi kraj miruje: »v mapi X«, »ki je v X«, »in X«. */
const V_MESTNIKU = /\s(?:ki|which|that|in|on|mapi)\s/i;
/** Mapi sta vsaka zase: naštevanje (»X in Y«, »X, nato v Y«), od kod in kam (»X v Y«, »X to Y«) ali vir (»X glede na Y«). O vsaki drugi zvezi (»X ob Y«, »X namesto Y«) Lina ne ugiba. */
const VSAKA_ZASE = new RegExp(`[.;:!?\\n]|^["'»«“”]?(?:\\s+(?:folder|directory))?\\s*(?:,(?!\\s*(?:ki|kjer|which|that|where)\\b[^,]*$)|\\s(?:in|ter|and|ali|or|pa|nato|potem|then)\\s)|^["'»«“”]?(?:\\s+(?:folder|directory))?\\s+(?:(?:naravnost|direktno|straight)\\s+)?(?:v|na|k|do|to|into|onto)\\s+${OB_MAPI}["'»«„“]?$|\\s(?:glede|po|s|z|with|by|per|based|according|using|kot|as)\\s`, "iu");
/** »v mapo X v ~/y« je mapa v mapi; »iz mape X v ~/y« in »mapo X v ~/y« povesta, od kod in kam. */
const V_PRED = /(?:^|\s)(?:v|na)\s+(?:(?:map\p{L}+|nov\p{L}+|moj\p{L}*|svoj\p{L}*)\s+)*["'»«„“]?$/iu;
/** »v novo mapo Računi na namizju«: mape še ni, kraj pa je povedan. */
const NOVA_MAPA = /(?:nov\p{L}*\s+(?:pod)?map\p{L}*|new\s+(?:sub)?folder)(?:\s+(?:z\s+imenom|called|named))?\s+["'»«„“]?$/iu;
/** »mapo Dokumenti v Arhivu«, »…, ki je v skupni rabi«, »inside Archive«: nadmape ne poznamo (»v Excelu« in »in English« sta oblika, »pod imenom« ime). */
const NEZNANA_NADMAPA = new RegExp(`${PRVA}(?:,?\\s+${KI_JE}(?:v|na|in|on|${ZNOTRAJ})\\s|\\s+(?:v|na)\\s+["'»«]?(?!Excel|Word|Writer|Calc|Pdf|Libre)\\p{Lu}\\p{Ll}{2,}(?:u|i|ih|ah)(?!\\p{L})|\\s+(?:(?:located|stored|found|kept)\\s+)?(?:in|${ZNOTRAJ})\\s+(?!(?:the\\s+|my\\s+)?(?:imen|naslov|gesl|stevil|števil|name|title|computer|disk|home|laptop))(?:(?:the|my)\\s+)?["'»«]?(?!Excel|Word|Writer|Calc|Pdf|PDF|CSV|Libre|Markdown|English|Slov|German)(?:\\p{Lu}\\p{Ll}{2,}|(?<=\\s(?:znotraj|inside|within)\\s)\\p{L}{3,}))`, "u");
function vgnezdene({ b, kraji }: ReturnType<typeof krajiVBesedilu>): ReturnType<typeof krajiVBesedilu> {
  const en = jeAngleski(b), vDrugi = vMapi(en), izid: typeof kraji = []; // slovenski »in« je veznik
  for (const k of kraji) {
    const [prej, kje, vmes] = [izid.at(-1), k.pot ?? k.ime, b.slice(izid.at(-1)?.do ?? 0, k.od)];
    // dve mapi z istim imenom (»enake«) loči prav nadmapa
    const ime = prej?.pot ? path.basename(prej.pot) : prej?.vprasaj === "enake" ? prej.ime : null;
    if (!prej || !ime || (path.isAbsolute(kje) && jeDatoteka(kje)) || jeDatoteka(prej.pot ?? "")) {
      izid.push(k);
      continue;
    }
    const mestnik = vDrugi.test(vmes) && ((jeZapisan(k) && V_PRED.test(b.slice(0, prej.od))) || V_MESTNIKU.test(` ${vmes}`) || /(?:ih|ah|ju)$/iu.test(b.slice(k.od, k.do)));
    if (!mestnik && !V_DRUGI.test(vmes)) {
      const zase = VSAKA_ZASE.test(vmes) || vmes.split(/\s+/).some((w) => jeGlagol(fold(w), en));
      if (!zase) izid[izid.length - 1] = { ...prej, mapa: null, vprasaj: prej.vprasaj ?? "neznana" };
      izid.push(zase ? k : { ...k, mapa: null, vprasaj: k.vprasaj ?? "neznana" });
      continue;
    }
    if (!path.isAbsolute(kje)) {
      // nadmape ni na seznamu (mejeNaloge jo lahko še doda): kraja ne ugibamo
      izid[izid.length - 1] = { ...prej, mapa: null, vprasaj: "dvoumna" };
      izid.push(k);
      continue;
    }
    const pot = path.join(kanonicno(kje), ime);
    izid[izid.length - 1] = { od: prej.od, do: k.do, ime, pot, ...(existsSync(pot) || NOVA_MAPA.test(b.slice(0, prej.od)) ? { mapa: pot } : { mapa: null, vprasaj: "dvoumna" }) };
  }
  return { b, kraji: izid.map((k, i) => (k.pot && NEZNANA_NADMAPA.test(b.slice(k.do, izid[i + 1]?.od)) ? { ...k, mapa: null, vprasaj: "dvoumna" } : k)) };
}
/** »dodaj povezavo na Slike«: »na« pred imenom je kraj samo pri namizju. */
const NA_IME = /(?:^|\s)(?:na|on|onto)\s+["'»„“]?$/i;
const jeNamizje = (pot: string): boolean => /^(?:namizj|desktop)/i.test(path.basename(pot));

/** Opis naročene skripte kot naročilo: »skripto, ki preimenuje slike« → »skripto, preimenuj slike«; velja samo zanjo in samo, če jo je treba pognati. */
const OPIS_PROGRAMA = /\b(?:skript|program|script)\w*\s*,?\s+(?:ki|that|which)\b/;
const OPIS_SKRIPTE = /(?=[\s,])(?<=\b(?:skript\p{L}*|program\p{L}*|script|program))\s*,?\s+(?:ki|that|which)\s+(?:(?:naj|bo|bi|will|should)\s+)?/giu;
const TRETJA_OSEBA: ReadonlyMap<string, string> = new Map(
  ("preimenuje:preimenuj premakne:premakni doda:dodaj dopiše:dopiši vpiše:vpiši zapiše:zapiši napiše:napiši vnese:vnesi prebere:preberi prenese:prenesi kopira:kopiraj skopira:skopiraj zamenja:zamenjaj skrajša:skrajšaj pomanjša:pomanjšaj pomanjsa:pomanjšaj zmanjša:zmanjšaj zmanjsa:zmanjšaj poveča:povečaj obreže:obreži zasuka:zasukaj oštevilči:oštevilči izdela:izdelaj sortira:sortiraj organizira:organiziraj " +
    "renames:rename moves:move sorts:sort organizes:organize adds:add inserts:insert appends:append reads:read writes:write creates:create makes:make generates:generate changes:change updates:update edits:edit fixes:fix corrects:correct replaces:replace saves:save exports:export copies:copy puts:put converts:convert merges:merge combines:combine splits:split resizes:resize crops:crop rotates:rotate shrinks:shrink enlarges:enlarge").split(" ").map((x) => x.split(":") as [string, string]),
);
const opisKotNarocilo = (s: string): string => s.replace(OPIS_SKRIPTE, ", ").replace(/\p{L}+/gu, (w) => TRETJA_OSEBA.get(w.toLowerCase()) ?? w);

type Prebrano = Narocilo & Pick<Naroceno, "omenjeni" | "izvzeti" | "viri"> & {
  omejeno: boolean;
  /** Naročilo ima izjemo, ki je ne pripišemo kraju: cela mapa ni dovoljena. */
  delno: boolean;
  /** Datoteke in mape (pot ali samo ime), ki jih sporočilo omeni in jih ne naroči; besede delov, ki niso ne naročilo ne opis okvare. */
  nejasni: string[];
  nejasne: string[];
  /** Naročen je zagon skripte; prepoved premika ali zagona. */
  zagon: boolean;
  brezPremika: boolean;
  brezZagona: boolean;
  preklic: boolean;
  /** »prej me vprašaj«, »počakaj« ali nedokazano sporočilo. */
  vprasaj: boolean;
  povedani: string[];
  /** Zahteva po vprašanju, soglasju ali besedi prej (tudi nedokazano sporočilo) in prepoved vsega (»samo poglej«): velja do novega naročila. */
  zahteva: boolean;
  prepoved: boolean;
  /** »ne«, »stop«, »počakaj«, »raje jutri«: velja, dokler je zadnje sporočilo. */
  kratko: boolean;
  /** Delo z datotekami, ki jih klepetalni model ne vidi. */
  delo: boolean;
  /** Kraji na disku, tudi zunaj dovoljenih map: o katerih naročilo govori in kjer brati ali pisati ne sme. */
  imenovani: string[];
  /** Datoteke, o katerih naročilo govori samo z imenom; poznejše takšno naročilo jih spet odpre. */
  poImenu: string[];
  neBeri: string[];
  nePisi: string[];
};
/** Dvopičje, za katerim je navedena vsebina (»prevedi: …«, »Ana piše: …«); v »zdaj ga rabim: kopiraj …« je samo ločilo. */
const VSEBINA_SLEDI = /\b(?:preved|prevaj|translat|povzem|summari[sz]|lektorir|proofread|prepis|retype|zapis|napis|write|wrote|odgovor|reply|respon|prav[ii]|pise|said|says|sporocil|message|mail|besedil|text|stavek|sentence|citat|quote|navodil|prompt|zadev|subject)\w*[^.!?:,]{0,60}$/;
/** Besedilo brez navedene vsebine (enako dolgo): kraji v njej niso lastnikove besede. Narekovaji okoli same poti ali imena mape ostanejo. */
function brezVsebine(b: string, kraji: ReadonlyArray<{ od: number; do: number }>): string {
  const prazno = (x: string): string => " ".repeat(x.length);
  const brez = b.replace(NAVEDEK, (q, od: number) => (kraji.some((k) => k.od > od && k.do < od + q.length && !b.slice(od + 1, k.od).trim() && !b.slice(k.do, od + q.length - 1).trim()) ? q : prazno(q)));
  const m = [...brez.matchAll(/:(?=\s|$)/g)].find((x) => VSEBINA_SLEDI.test(fold(brez.slice(0, x.index))));
  return m ? brez.slice(0, m.index) + prazno(brez.slice(m.index)) : brez;
}
function izSporocila(sporocilo: string, o: Okolje): Prebrano {
  const nedokazano = sporocilo.startsWith(NEDOKAZANO) || PISMO.test(fold(sporocilo.slice(0, 200)));
  const surovo = sporocilo.startsWith(NEDOKAZANO) ? sporocilo.slice(1) : sporocilo;
  const [odstavek, ostalo] = razdeli(surovo.length > NAJVEC_ZNAKOV ? "" : surovo.replace(PRIPIS, "").replace(/\[Izbrana pot: ([^\n]+)\]/u, " v $1"));
  if (!odstavek || odstavek.length > NAJVEC_ODSTAVEK) return { kraji: [], premiki: [], omenjeni: [], izvzeti: [], viri: { beseda: [], nocemo: [], morda: [], mape: [], od: [], omembe: [], nazaj: false }, poImenu: [], omejeno: surovo.trim() !== "", delno: false, nejasni: [], nejasne: [], zagon: false, brezPremika: false, brezZagona: false, preklic: false, vprasaj: surovo.trim() !== "", povedani: [], zahteva: surovo.trim() !== "", prepoved: false, kratko: false, delo: false, imenovani: [], neBeri: [], nePisi: [] };
  const mape = o.dovoljene.filter((d) => !jeDatoteka(d));
  // § je spodaj oznaka kraja (»po § 5 zakona« ni kraj)
  const { b, kraji } = vgnezdene(vsiKraji(kotRazen(odstavek).replace(/§/g, " ").replace(PO_VZORU, "po "), o));
  const mesta: Mesto[] = kraji.map((k) => {
    const p = k.pot ?? k.ime;
    const pot = path.isAbsolute(p) ? kanonicno(p) : null;
    const naslov = !jeZapisan(k) && NA_IME.test(b.slice(0, k.od)) && !jeNamizje(p);
    // k.mapa je null tudi pri dvoumni, neznani in izvzeti omembi
    return { pot: pot && k.mapa && !naslov && !znotrajPoti(pot, o.dom, true) ? pot : null };
  });
  /** Pot povedane datoteke ali mape, tudi zunaj dovoljenih (o njej odločijo meje orodij) in tudi, če je še ni. */
  const povedan = (n: number): string | null => {
    const k = kraji[n];
    const pot = !k || k.izvzeta || k.vprasaj === "dvoumna" || k.vprasaj === "enake" ? "" : k.pot ?? k.ime;
    return path.isAbsolute(pot) ? kanonicno(pot) : null;
  };
  const potKraja = (n: number): string | null => { const p = kraji[n]?.pot ?? kraji[n]?.ime ?? ""; return path.isAbsolute(p) ? kanonicno(p) : null; };
  const jeImenovana = (n: number): boolean => { const p = potKraja(n); return mesta[n]!.ime !== undefined || (p !== null && jeDatoteka(p)); };
  const mapaMesta = (n: number): string[] => { const p = mesta[n]!.pot; return p && !jeDatoteka(p) ? [p] : []; };
  let zKraji = "";
  let konec = 0;
  for (const [n, k] of kraji.entries()) {
    if (k.od < konec) continue;
    // »put a copy on my desktop« je cilj, »write a report on ~/x« pa tema
    zKraji += `${b.slice(konec, k.od).replace(jeNamizje(k.pot ?? k.ime) ? /\bon(?=\s+(?:(?:the|my)\s+)?["'»„“]?$)/i : /(?!)/, "to")} §${n} `;
    konec = k.do;
  }
  zKraji += b.slice(konec);
  const ime = (x: string): string => ` §${mesta.push({ pot: null, ime: x.normalize("NFC") }) - 1} `;
  // navedek je tuje besedilo ali vsebina; ostane samo, če je v celoti pot ali ime datoteke. »še« bi bil brez strešice »se«
  const okostje = zKraji.replace(NAVEDEK, (q) => {
    const v = q.slice(1, -1).trim();
    return /^§\d+$/.test(v) ? ` ${v} ` : IME_V_NAVEDKU.test(v) ? ime(v) : " ";
  }).replace(IME_DATOTEKE, ime).replace(/(?<!\p{L})še(?!\p{L})/giu, " ");
  const meje = vljudno(fold(kotRazen(`${zKraji}\n${ostalo}`)));

  // samo do prvega dvopičja: za njim je vsebina
  let t = fold(okostje.trim()).replace(/\bce lahko(?=\s*(?:[,.;!?]|$))/g, " ").replace(/\bce (?=(?:bi )?lahko\b)/g, "ali ")
    // »dodaj mleko, ne pozabi masla v ~/x« našteva naprej
    .replace(/,\s*ne pozabi(?:te)?\s+(?:(?:tudi|na)\s+)*(§)?/g, (_, m?: string) => (m ? ` in ${m}` : " in tudi ")).replace(/,\s*don'?t forget\s+(?:the\s+)?(§)?/g, (_, m?: string) => (m ? ` and ${m}` : " and also ")).replace(/^[^]*$/, vljudno).replace(/,\s*(?:prosim|please)\s*(?:,|(?=[.!?]|$))/g, " ").replace(UVOD, " ").replace(S_STRANI, " ").replace(/:(\s*§\d+[\s.!?]*)$/, " $1").split(/:(?=\s|$)/)[0]!
    .replace(/\b(?:v|na) (?:isto|isti|to) map[oi]\b|\b(?:in|to|into) the same (?:folder|directory)\b/g, " v §ista ")
    // »ne sprašuj, kar popravi ~/x«; »clean up ~/x« je urejanje kot »uredi«
    .replace(KAR, brezKar).replace(/\bclean(?:\s+up)?(?=\s)/g, "cleanup");
  const en = jeAngleski(t.replace(/§\S+/g, " ")) || (t.split(/[,.;!?\n]/).some((d) => [GLAGOLI_EN, PREMIKI_EN].some((m) => m.has(d.split(/[^a-z]+/).find((w) => w && !NAGOVOR.has(w)) ?? ""))) && !/[čšž]/iu.test(okostje) && !/\b(?:je|so|v|na|za|iz|se|ki|pa|bi|mi)\b/.test(t));
  const nastevanje = new RegExp(`§([\\d+]+)\\s*(?:,|(?:${en ? "" : "in|"}ter|and)(?=\\s))\\s*(?:(?:v|na|${en ? "in|to" : "v"})\\s+)?(?:(?:datoteko|datoteki|mapo|mapi|the|file|folder)\\s+)*§(\\d+)(?!\\d)`, "g");
  const zGlagolom = (del: string): boolean => del.split(/[\s,]+/).some((w) => jeGlagol(w, en));
  /** »samo ~/x«, »~/x, a.js«: naročilo velja samo za te. */
  const samo = new Set<number>();
  const samoBrezGlagola: number[] = [];
  const vMapi = (n: number, m: number): boolean => { const [p, mapa] = [povedan(n), povedan(m)]; return mapa !== null && !jeDatoteka(mapa) && (p ? p !== mapa && znotrajPoti(mapa, p, true) : mesta[n]?.ime !== undefined); };
  for (let prej = ""; t !== prej; ) {
    prej = t;
    // »preberi ~/x in v ~/y zapiši …«, »~/x, v ~/y pa …«: drugi kraj začne nov stavek
    t = prej.replace(nastevanje, (cel, a: string, b: string, od: number) => {
      // »preglej ~/x, a.txt in b.txt pa ne«: kar sledi zadnjemu v vrsti, velja za vse za vejico
      const naprej = prej.slice(od + cel.length).replace(/^(?:\s*(?:,|(?:in|ter|and)(?=\s))\s*(?:(?:v|na|to|datoteko|datoteki|mapo|mapi|the|file|folder)\s+)*§[\d+]+)+/, "").split(/[,.;!?\n]|\s(?:in|ter|nato|potem|and|then)\s/)[0]!.trim(), beseda = naprej.split(/\s+/)[0]!;
      const pred = zGlagolom(prej.slice(0, od).split(/[.;!?\n]/).at(-1)!);
      if (naprej && !(zGlagolom(naprej) ? !pred && beseda !== "pa" : [NADALJUJE, PREDLOGI].some((m) => m.has(beseda)))) return cel;
      const clani = a.split("+").map(Number), n = Number(b);
      if (samo.has(clani.at(-1)!) || (/^§[\d+]+\s*,/.test(cel) && clani.some((m) => vMapi(n, m)))) samo.add(n);
      return `§${a}+${b}`;
    });
  }

  const cilji: Array<{ mesto: Mesto; razred: Razred; naravnost: boolean; zImenom: boolean; dodano: boolean; obViru?: boolean }> = [];
  const selitve: Array<NonNullable<Del["premik"]> & { zaimek: boolean; opis: string[] }> = [];
  /** Naročeni kraji, tudi zunaj dovoljenih map. */
  const naroceni: string[] = [];
  /** Deli, ki kopirajo ali shranjujejo: predmet, cilj, omenjeni kraji in opis (zaimek ali izpuščen predmet ima opis iz prejšnjega dela). */
  const kopije: Array<{ predmet: number[]; cilj: number[]; omenjeni: number[]; opis: string[]; /** »kopiraj ga v ~/y«, pred čimer ni ničesar */ nazaj: boolean; /** »ga« nima česa pomeniti */ brezPredmeta: boolean }> = [];
  let zagon = false;
  /** Omembe po vrsti; mesto: kraj ali ime namesto besede; stavek: naštevanje je v istem stavku; imenuje: ni samo glagol. */
  const vseOmembe: Array<Omemba & { mesto?: number; stavek: number; imenuje: boolean; kopija?: number }> = [];
  /** velja: »kopiraj ga« za stavkom govori o njem (ukaz, kraj ali okvara; »pismo lahko počaka« ne); kraj: pove, kje kaj je. */
  const stavki: Array<{ velja: boolean; kraj: boolean }> = [];
  /** Predmet kopije stoji za ciljem in se nadaljuje v naslednjih delih: »kopiraj v ~/y cenik, pismo in račun«. */
  let nasteva = false;
  let prejKopija = false; // »kopiraj cenik«, cilj sledi: »kopiraj cenik, pismo v ~/y«
  const omenjeni = new Set<number>();
  const viden = (n: number, del: string): boolean => {
    const p = povedan(n);
    if (kraji[n]) return p !== null && (existsSync(p) || existsSync(path.dirname(p)));
    const i = mesta[n]?.ime;
    if (i === undefined) return false;
    return mape.some((d) => existsSync(path.join(d, i))) || (!RAZLAGA.test(del) && (DOKUMENT.test(i) || new RegExp(`${BESEDA_DATOTEKA}\\s+§${n}(?!\\d)`).test(del)));
  };
  const imenovani: string[] = [];
  const izvzeti = kraji.flatMap((k) => (k.izvzeta && path.isAbsolute(k.pot ?? k.ime) ? [kanonicno(k.pot ?? k.ime)] : []));
  /** V celoti zaprti kraji. Mapa, v kateri isto sporočilo kaj naroči spremeniti (»v ~/x ne spreminjaj ničesar, samo a.txt popravi«), samo vpraša. */
  const zapore: Array<{ pot: string; kaj: "vse" | "zapis" | "razen" }> = [];
  const pripisani = new Set<string>();
  const zaprtaMesta = new Set<number>();
  const nejasni: string[] = [];
  const nejasne: string[] = [];
  /** Odgovor na vprašanje »v kateri mapi?«: samo kraj (»v Prenosih«, »ne, na namizje«). */
  const goli = /§/.test(t) && t.replace(/^\s*(?:ne|ja|da|no|yes)\s*,/, " ").split(/[\s.!?,;]+/).filter(Boolean).every((w) => w.startsWith("§") || [VRSTA_KRAJA, V_KRAJ, NAGOVOR].some((s) => s.has(w)) || ["iz", "from", "in", "ter", "and"].includes(w));
  const drugemu = zaDrugega(odstavek);
  let delo = false;
  let naroca = goli;
  let bere = false;
  let zadnjaMapa: string | null = null;
  let mapaNaloge: Razred | null = null;
  let prejKraj: { mesto: number; branje: boolean; poved: number } | null = null; // »odpri ~/x in dodaj mleko«, »v ~/x pa dodaj mleko«
  for (const [st, poved] of t.split(/(?<=[.!?;])(?=\s|$)|\n/).entries()) {
    const sme = !drugemu && !POGOJ.test(poved);
    let prejsnji = "";
    let zapis = false;
    let prosnja = false;
    let opis = false;
    let naroceno = false;
    let temaPa: number[] = [];
    nasteva = false;
    let prvi = true;
    const deli = deliPovedi(poved, en);
    /** Del, ki samo našteva: brez glagola, zanikanja in »pa« za njim. */
    const nasteto = (i: number): boolean => deli[i] !== undefined && samoPredmet(deli[i]!) && !ZAVRACA.test(deli[i]!) && !deli[i]!.split(/\s+/).some((w) => MODALNI.has(w) || POMOZNI.has(w)) && !/^(?:pa|ampak|but)$/.test(deli[i + 1]?.trim() ?? "");
    /** »…, cenik ter pismo ter pogodba je še osnutek«: našteto z veznikom pred stavkom je lahko njegov osebek, ne predmet kopije. */
    const jeOsebek = (i: number): boolean => {
      const vezan = (j: number): boolean => /^(?:in|ter|and)$/.test(deli[j - 1]?.trim() ?? "") && deli[j] !== undefined;
      let j = i + 2;
      while (vezan(j) && nasteto(j)) j += 2;
      const w = deli[j]?.split(/[^\w'§]+/).find((x) => x && !NAGOVOR.has(x) && !KRATKE.has(x) && !DOLOCA.test(x));
      return vezan(j) && w !== undefined && (w.startsWith("§") || imenuje(w));
    };
    for (let i = 0; i < deli.length; i += 2) {
      let del = deli[i]!.replace("§ista", () => `§${mesta.push({ pot: zadnjaMapa }) - 1}`);
      if (!del.trim()) continue;
      // »dodaj mleko, kruh in maslo v §0«: samostalniki za »in« in vejico so še predmet istega glagola
      if (zapis && samoPredmet(del) && (!del.includes("§") || /^(?:in|ter|and)$/.test(deli[i - 1] ?? "") || (prejKopija && nasteto(i) && imenuje(del.trim().split(/\s+/)[0]!)))) del = `${prejsnji} ${del}`;
      const r = preberiDel(del, prejsnji, en, prosnja);
      prosnja = r.prosnja || (prosnja && r.vrsta === "brez");
      // »skripto, ki prebere ~/a, popravi ~/b in …«: kar dela program, velja samo zanj (krajiNarocila); konec opisa je vejica pred veznikom
      const program = OPIS_PROGRAMA.test(deli.slice(0, i + 1).join(""));
      // »kako skripta prebere ~/a in popravi ~/b«: brez vejice je lahko še opis
      const vOpisu: boolean = opis && r.dvoumen && !r.prosnja && (program || deli[i - 1] !== ",") && deli[i - 2]?.trim() !== "";
      opis = vOpisu || (r.opis && (!naroceno || program));
      naroceno ||= r.vrsta === "zapis" && !vOpisu;
      const vidni = r.omenjeni.filter((n) => viden(n, del));
      const vprasa = VPRASA_VSEBINO.test(del) || (/\?\s*$/.test(poved) && r.vrsta === "brez" && !/\b(?:kako|zakaj|how|why)\b/.test(poved));
      // ime mape je lahko navadna beseda (»slike«), zato mora biti pred njo predlog kraja
      delo ||= !NI_DELO_Z.test(del.trim()) && ((r.ukaz && vidni.length > 0) || (vprasa && vidni.some((n) => !kraji[n] || jeZapisan(kraji[n]) || new RegExp(`\\b(?:v|na|iz|in|on|from|inside)\\s+(?:\\S+\\s+){0,2}?§${n}(?!\\d)`).test(del))) || (ISCE_DATOTEKO.test(del) && !SPLET.test(del)));
      // »v ~/x ne spreminjaj ničesar, le cenik popravi«
      naroca ||= r.ukaz || vprasa || (r.vrsta !== "brez" && /^\s*(?:samo|le|zgolj|only|just)\b/.test(del));
      bere ||= vprasa || (r.ukaz && r.vrsta !== "zapis");
      const jeSamo = !/(?<![\w'])(?:ne|nic|not|don'?t|never)(?![\w'])/.test(del) && SAMO_KRAJ.exec(del);
      // »kopiraj samo a.txt v ~/x«: vir, ne kraj zapisa
      if (jeSamo) for (const n of jeSamo[1]!.split("+").map(Number).filter((x) => !r.viri?.includes(x))) {
        samo.add(n);
        if (r.vrsta !== "zapis" && !r.premik) samoBrezGlagola.push(n);
      }
      const jasen = !r.nejasen && ((r.ukaz && (["zapis", "branje"].includes(r.vrsta) || !!r.premik || !!r.zagon)) || vprasa || vOpisu || r.opis || !!jeSamo || goli || OPIS_OKVARE.test(del) || nevtralna(del));
      // »v ~/x pa ne hodi«: »pa« loči kraj od prepovedi
      const spredajKraj = !r.omenjeni.length && prejKraj && !prejKraj.branje && prejKraj.poved === st ? prejKraj.mesto : null;
      for (const n of spredajKraj === null ? r.omenjeni : [spredajKraj]) {
        const k = kraji[n], pot = k && path.isAbsolute(k.pot ?? k.ime) ? kanonicno(k.pot ?? k.ime) : null;
        const vse = spredajKraj === null ? del : `${prejsnji} ${del}`, kaj = pot && zapora(vse, n);
        if (!pot || !kaj) continue;
        zapore.push({ pot, kaj });
        pripisani.add(enako(vse));
        zaprtaMesta.add(n);
        if (spredajKraj !== null) imenovani.splice(-1);
      }
      const predPa = deli[i + 1]?.trim() === "pa" && r.vrsta === "brez" ? r.omenjeni : [];
      const [sKrajem, omembe] = [jasen ? r.rep : del, [...temaPa, ...r.omenjeni]];
      temaPa = predPa;
      if (sKrajem) nejasne.push(sKrajem);
      // »premakni vse iz ~/x v ~/y berz a.pdf«: datoteka, ki ni ne vir ne cilj, je samo omenjena
      const obPremiku = r.premik && !r.premik.naMestu ? r.omenjeni.filter((n) => ![r.premik!.predmet, r.premik!.iz, r.premik!.v].some((x) => x.includes(n))) : [];
      if (!jasen || obPremiku.length) {
        // tudi dvoumna omemba (»~/x/arhiv perskoči« je lahko mapa s presledkom) je omemba
        for (const n of jasen ? obPremiku : omembe) if (!zaprtaMesta.has(n)) {
          const k = kraji[n], p = k ? k.pot ?? k.ime : mesta[n]?.ime ?? "";
          nejasni.push(path.isAbsolute(p) ? kanonicno(p) : p, ...(k && !jeZapisan(k) ? [path.basename(p)] : []));
        }
      }
      for (const n of r.omenjeni) {
        const pot = povedan(n);
        if (pot && !zapore.some((x) => x.pot === pot)) imenovani.push(pot);
        omenjeni.add(n);
        const p = mesta[n]!.pot;
        if (p) zadnjaMapa = jeDatoteka(p) ? path.dirname(p) : p;
      }
      const dela = !vOpisu && sme && (!/\?\s*$/.test(poved) || prosnja || del.split(/\s+/).some((w) => MODALNI.has(w)));
      zagon ||= dela && r.zagon === true;
      // vir kopije je samo njen predmet: »pismo lahko počaka« ga izvzame ne glede na besede, »potem preberi pismo« pa ne pove ničesar
      const kopira = r.viri !== undefined && r.vrsta === "zapis" && dela, samoNasteva = nasteto(i);
      prejKopija = kopira && !r.omenjeni.length;
      if (kopira || !samoNasteva || prvi) stavki.push({ velja: kopira, kraj: false });
      prvi = false;
      const stavek = stavki.length - 1, ta = stavki[stavek]!;
      const zapisi = (t: string, sme: boolean | null): void => {
        const svoje = new Set(vsebinske(t).flatMap(razrezi));
        vseOmembe.push(...omenjeneBesede(t).map((kaj) => ({ kaj, beseda: true, sme, stavek, imenuje: svoje.has(kaj), ...(sme ? { kopija: kopije.length - 1 } : {}) })));
      };
      if (!kopira) {
        nasteva &&= samoNasteva;
        const predmetKopije = nasteva && !jeOsebek(i), sme = predmetKopije || (kopije.length > 0 && TUDI.test(del) && samoPredmet(del.replace(TUDI, "")) && !/^(?:pa|ampak|but)$/.test(deli[i + 1]?.trim() ?? "")) ? true : (r.ukaz && ["zapis", "branje"].includes(r.vrsta) && !r.premik) || vprasa ? null : false;
        ta.kraj ||= r.omenjeni.some((n) => mapaMesta(n).length > 0);
        ta.velja ||= sme === null || ta.kraj || OKVARA.test(del);
        zapisi(del, sme);
        vseOmembe.push(...r.omenjeni.map((mesto) => ({ kaj: "", beseda: false, sme, stavek, imenuje: true, mesto, ...(sme ? { kopija: kopije.length - 1 } : {}) })));
        if (predmetKopije) {
          const k = kopije.at(-1)!;
          k.predmet.push(...r.omenjeni.filter(jeImenovana));
          k.omenjeni.push(...r.omenjeni);
          k.opis.push(...vsebinske(del));
        }
      }
      if (dela) naroceni.push(...[...r.cilji.flatMap((c) => c.mesta), ...(r.premik ? [...r.premik.predmet, ...r.premik.iz, ...r.premik.v] : [])].flatMap((n) => povedan(n) ?? []));
      if (dela && r.premik) {
        // »preglej ~/x in premakni slike v ~/y«, »poišči racun.pdf in ga premakni na namizje«: vir je v prejšnjem delu
        const zaimek = /\b(?:jo|ga|jih|ju|it|them)\b/.test(del);
        const manjka = r.premik.naMestu ? !r.omenjeni.length : !r.premik.predmet.length && !r.premik.iz.length;
        const prej = manjka && prejKraj && (prejKraj.poved === st || zaimek) ? [prejKraj.mesto] : [];
        selitve.push({ opis: r.premik.predmet.length ? [] : vsebinske(del), ...r.premik, ...(r.premik.naMestu ? { v: [...r.premik.v, ...prej] } : prej.length ? (mesta[prej[0]!]!.ime || (povedan(prej[0]!) !== null && jeDatoteka(povedan(prej[0]!)!)) ? { predmet: prej } : { iz: prej }) : {}), zaimek: manjka && zaimek });
      }
      if (r.vrsta === "zapis" && dela) {
        if (r.viri) {
          // predmet je pred ciljem ali za njim; »cenik v ~/x, ker ga rabim za pismo«: kar sledi drugemu, ni predmet
          const [, glava = del, za = ""] = /^(.*§[\d+]+)(.*)$/s.exec(del) ?? [];
          const oboje = OBOJE.test(del), vse = !oboje && VSE.test(del), cilj = r.cilji.flatMap((c) => c.mesta);
          nasteva = !vsebinske(glava).length && !r.viri.length && !oboje && !VSE.test(glava);
          const opis = vsebinske(nasteva ? za : glava), zaCiljem = nasteva && !ZAVRACA.test(del) ? r.omenjeni.filter((n) => jeImenovana(n) && !cilj.includes(n)) : [];
          const k = { predmet: [...r.viri, ...zaCiljem], cilj, omenjeni: [...r.omenjeni], opis, nazaj: false, brezPredmeta: false };
          kopije.push(k);
          const brezSvojega = !opis.length && !k.predmet.length && !vse;
          if (brezSvojega || oboje) {
            // »v ~/x imam cenik in pismo, kopiraj oboje v ~/y«, »pismo.txt se ne odpre, kopiraj ga v ~/y«: zadnji stavek pred kopijo, ki kaj imenuje; »oboje« tudi stavki s krajem pred njim
            const pred = [...new Set(vseOmembe.filter((x) => x.imenuje).map((x) => x.stavek))];
            let st = pred.at(-1) ?? -1;
            if (pred.length === 1) stavki[st]!.velja = true; // en sam stavek: »ga« nima česa drugega pomeniti
            k.nazaj = brezSvojega && st < 0;
            k.brezPredmeta = brezSvojega && !k.nazaj && !stavki[st]!.velja && !r.omenjeni.some((n) => !cilj.includes(n));
            for (; st >= 0 && stavki[st]!.velja; st--) {
              for (const x of vseOmembe) if (x.stavek === st && x.imenuje && !(x.mesto !== undefined && cilj.includes(x.mesto))) {
                x.sme = true;
                x.kopija = kopije.length - 1;
                if (x.mesto === undefined) k.opis.push(x.kaj);
                else (jeImenovana(x.mesto) ? k.predmet : k.omenjeni).push(x.mesto);
              }
              if (!oboje || !stavki[st]!.kraj || !stavki[st - 1]?.kraj) break;
            }
          } else {
            // »v ~/x imam cenik in pismo, kopiraj vse v ~/y«
            if (vse) for (const x of vseOmembe) if (stavki[x.stavek]!.kraj && x.sme === false) x.sme = true;
            for (const b of opis) zapisi(b, true);
          }
          if (!nasteva) zapisi(za, false);
        }
        const zImenom = r.cilji.some((c) => c.mesta.some((n) => mesta[n]!.ime));
        const dodano = r.razred === "dodaj" && r.cilji.some((c) => c.naravnost);
        for (const c of r.cilji) for (const n of c.mesta) cilji.push({ mesto: mesta[n]!, razred: r.razred!, naravnost: c.naravnost, zImenom, dodano, obViru: r.obViru });
        // v novi povedi samo zaimek ali »napake«: »Preberi ~/x. Nato popravi stran.« ne govori o ~/x
        if (!r.omenjeni.length && prejKraj && !(prejKraj.branje && r.razred === "ustvari") && (prejKraj.poved === st || /\b(?:jo|ga|jih|to|vse|napak[eo]|it|them|bugs?|errors?)\b/.test(del))) cilji.push({ mesto: mesta[prejKraj.mesto]!, razred: r.razred!, naravnost: false, zImenom: false, dodano: false });
        if (!mesta.length && (!mapaNaloge || RAZREDI.indexOf(r.razred!) > RAZREDI.indexOf(mapaNaloge))) mapaNaloge = r.razred!;
      }
      if (r.omenjeni.length) {
        // »v ~/x«, »program je v ~/x«: naročilo sledi
        const spredaj = r.vrsta === "brez" && /^\s*(?:(?:\S+\s+)?(?:v|na|in|to)|(?:\S+\s+){1,5}(?:je|so|is|are)(?:\s+(?:v|na|in|on))?)\s+(?:\S+\s+){0,2}?§\d+\s*$/.test(del);
        // »zakaj ~/x ne dela«, »~/x se ne odpre«: »popravi napako« za tem govori o ~/x
        const okvara = r.vrsta === "brez" && OKVARA.test(del);
        prejKraj = r.omenjeni.length === 1 && (r.vrsta === "branje" || spredaj || okvara) ? { mesto: r.omenjeni[0]!, branje: !spredaj, poved: st } : null;
      }
      if (r.vsebina) break; // »zapiši v opomnik pokliči Ano in popravi ~/x«: kar sledi, je vsebina
      prejsnji = del;
      zapis = (r.vrsta === "zapis" || r.premik !== undefined) && !r.omenjeni.length;
    }
  }

  const mapeKrajev = [...new Set([...omenjeni].flatMap((n) => { const p = mesta[n]!.pot; return p ? [jeDatoteka(p) ? path.dirname(p) : p] : []; }).concat(o.mapa ? [kanonicno(o.mapa)] : []))];
  const razresi = ({ pot, ime: i }: Mesto, razred: Razred): Kraj[] => {
    if (!i) return pot ? [{ pot, razred }] : [];
    if (mapeKrajev.length) return mapeKrajev.map((m) => ({ pot: m, ime: i, razred }));
    // ime brez mape: datoteka v vrhu dovoljene mape ali najdena po imenu; dve enaki sta dvoumni
    const so = [...new Set([...mape.map((d) => path.join(d, i)).filter((p) => existsSync(p)), ...(o.najdene ?? []).filter((p) => vKraju({ pot: path.dirname(p), ime: i, razred }, p))])];
    return so.length > 1 ? [] : (so.length ? so : mape.map((d) => path.join(d, i))).map((p) => ({ pot: p, razred }));
  };
  /** Datoteka, povedana samo z imenom, kjer je: v povedanih in dovoljenih mapah ter med najdenimi. */
  const kjeJe = (i: string): string[] => [...new Set([...[...mapeKrajev, ...mape].map((d) => path.join(d, i)).filter((p) => existsSync(p)), ...(o.najdene ?? []).filter((p) => imeP(p) === fold(i))])];
  const vDelu = (d: string): number[] => (d.match(/§[\d+]+/g) ?? []).flatMap((w) => w.slice(1).split("+").map(Number));
  // »pismo.txt pa ne odpiraj«, »razen ~/x/a.txt in b.txt«; datoteka, zaprta samo z imenom, ostane izvzeta tudi drugje
  for (const { jedro, kaj } of skupine(t, en, (d) => vDelu(d).filter((n) => zapora(d, n)).map((n) => `§${n}`).join(" ") || null)) {
    const zapre = vDelu(jedro).map((n) => zapora(jedro, n)).find(Boolean)!;
    for (const n of new Set(vDelu(kaj))) {
      const i = mesta[n]!.ime;
      if (i !== undefined) izvzeti.push(fold(i));
      zapore.push(...(i === undefined ? [potKraja(n)].filter((p) => p !== null) : kjeJe(i)).map((pot) => ({ pot, kaj: zapre })));
    }
  }
  const drugje = [...omenjeni].filter((n) => !kopije.some((k) => k.omenjeni.includes(n)));
  const svojVir = (k: (typeof kopije)[number]): number[] => k.omenjeni.filter((n) => !k.cilj.includes(n) && !k.predmet.includes(n));
  const kajJe = (n: number): string | null => { const i = mesta[n]!.ime; return i ? fold(i) : potKraja(n); };
  const mapeVira = (k: (typeof kopije)[number]): string[] => { const svoje = svojVir(k); return (svoje.length ? svoje : drugje).flatMap(mapaMesta); };
  const predmeti = vseOmembe.filter((x) => x.sme), enaki = (x: Omemba, y: Omemba): boolean => x.beseda && y.beseda && enakaBeseda(x.kaj, y.kaj);
  const viri: Viri = {
    beseda: kopije.flatMap((k) => k.predmet.flatMap((n) => { const kaj = kajJe(n), v = mesta[n]!.ime ? svojVir(k).flatMap(mapaMesta) : []; return kaj ? [{ kaj, sme: true, ...(v.length ? { v } : {}) }] : []; })), nocemo: [], morda: [], mape: [], od: [],
    // v istem sporočilu omemba predmeta kopije ne izvzame (»kopiraj pogodbe v ~/y, ne sprašuj za vsako pogodbo«)
    omembe: vseOmembe.flatMap((x) => {
      const kaj = x.mesto === undefined ? x.kaj : kajJe(x.mesto), v = x.kopija === undefined || !kopije[x.kopija] ? [] : mapeVira(kopije[x.kopija]!);
      return kaj && (x.sme || !predmeti.some((y) => (x.mesto === undefined ? enaki(x, y) : y.mesto === x.mesto))) ? [{ kaj, beseda: x.beseda, sme: x.sme, ...(v.length ? { v } : {}) }] : [];
    }),
    nazaj: kopije[0]?.nazaj === true,
  };
  /** Deli, ki jih upošteva že izjema med viri: »pisma se ne dotikaj«. */
  const zaKopijo = new Set<string>();
  for (const { jedro, kaj } of skupine(meje, en, zavraca)) {
    if (ohranja(kaj)) {
      viri.morda.push(...razrezi(kaj).filter((w) => LASTNOST.test(w)));
      continue;
    }
    const x = zavrnjeno(kaj, en);
    // »razen tega«: česa ne, ne vemo
    if (!(x.mesta.length + x.imena.length + x.besede.length)) x.besede.push("?");
    // »novih map ne ustvarjaj« omeji tudi kopijo
    const zanikani = [...jedro.matchAll(ZANIKAN_GLAGOL)].map((m) => m[1]!);
    if (zanikani.length && zanikani.every((w) => OHRANI.test(w)) && x.mesta.every(jeImenovana) && (x.imena.length + x.mesta.length > 0 || !x.besede.every((b) => SPLOSNO.test(b)))) zaKopijo.add(jedro);
    viri.beseda.push(...[...x.imena, ...x.mesta.flatMap((n) => potKraja(n) ?? [])].map((k) => ({ kaj: k, sme: false })));
    viri.nocemo.push(...x.besede);
  }
  // »preberi pismo.txt iz ~/x«: mapa je samo kraj datoteke
  const samoKraj = (n: number): boolean => vseOmembe.some((x) => x.mesto === n && vseOmembe.some((y) => y.stavek === x.stavek && y.mesto !== undefined && jeImenovana(y.mesto)));
  if (!kopije.length) viri.mape = drugje.filter((n) => !samoKraj(n)).flatMap(mapaMesta).map((pot) => ({ pot, ...predmet(odseki(fold(okostje)).flatMap(vsebinske)) }));
  for (const k of kopije) {
    // »kopiraj mapo ~/x v ~/y«: vse v njej; »kopiraj a.txt iz ~/x«: mapa je samo kraj datoteke
    viri.mape.push(...k.predmet.flatMap(mapaMesta).map((pot) => ({ pot, vrsta: null, opisano: false })));
    const od = [...svojVir(k).flatMap(mapaMesta), ...k.predmet.flatMap((n) => { const p = potKraja(n); return p ? [jeDatoteka(p) ? path.dirname(p) : p] : []; })];
    viri.od.push(...(od.length || k.predmet.some(jeImenovana) ? od : mapeVira(k)));
    if (!k.predmet.some(jeImenovana) && !k.brezPredmeta) viri.mape.push(...mapeVira(k).map((pot) => ({ pot, ...predmet(k.opis) })));
  }
  const naCilj = (c: (typeof cilji)[number]): Kraj[] => {
    if (c.obViru) return razresi(c.mesto, "ustvari").map((k) => (jeDatoteka(k.pot) ? { pot: path.dirname(k.pot), razred: "ustvari" } : k));
    if (c.naravnost) return c.razred === "dodaj" ? [] : razresi(c.mesto, c.razred);
    const mapa = !c.mesto.ime && c.mesto.pot !== null && !jeDatoteka(c.mesto.pot);
    // ob imenu datoteke je mapa samo njen kraj: »v mapi Računi popravi cenik.csv« ne dovoli cele mape
    if (mapa && c.zImenom && c.razred !== "ustvari") return [];
    // »zapiši seznam v ~/x.txt«: datoteka lahko že obstaja, njene vrstice pa ostanejo
    return razresi(c.mesto, mapa && c.dodano ? "ustvari" : !mapa && c.razred === "ustvari" ? "dodaj" : c.razred);
  };
  /** Vir premika po imenu mora biti en sam: »premakni racun.pdf« ob dveh takih datotekah ostane vprašanje. */
  const vir = ({ pot, ime: i }: Mesto): string[] => {
    if (!i) return pot ? [pot] : [];
    const so = [...new Set([...[...mapeKrajev, ...mape].map((d) => path.join(d, i)).filter((p) => existsSync(p)), ...(o.najdene ?? []).filter((p) => vKraju({ pot: path.dirname(p), ime: i, razred: "spremeni" }, p))])];
    return so.length === 1 ? so : [];
  };
  const naPremik = (p: (typeof selitve)[number]): Premik => {
    const viri = (n: number[], sam: boolean): Premik["iz"] => n.flatMap((x) => vir(mesta[x]!)).map((pot) => ({ pot, sam: sam || jeDatoteka(pot) }));
    const kam = p.v.flatMap((n) => razresi(mesta[n]!, "ustvari").map((k) => (k.ime ? path.join(k.pot, k.ime) : k.pot)));
    const predmet = viri(p.predmet, !p.naMestu);
    // »premakni racun.pdf iz Dokumentov«: mapa je samo kraj datoteke
    const iz = predmet.some((x) => jeDatoteka(x.pot)) ? predmet : [...predmet, ...viri(p.iz, false)];
    if (!p.naMestu) return { iz: iz.length || !p.zaimek ? iz : (o.najdene ?? []).map((pot) => ({ pot, sam: true })), v: kam };
    // na mestu: datoteka dobi novo ime v svoji mapi, mapa pa je območje; ob »iz ~/x« so drugi kraji samo cilj
    if (iz.length) return { iz, v: p.iz.length ? kam : iz.map((x) => (jeDatoteka(x.pot) ? path.dirname(x.pot) : x.pot)) };
    const obmocje = kam.map((x) => (jeDatoteka(x) ? path.dirname(x) : x));
    return { iz: kam.map((pot) => ({ pot, sam: jeDatoteka(pot) })), v: obmocje };
  };
  // kopija ne spremeni in ne prepiše ničesar, zato je »izvirnikov se ne dotikaj« ne omeji; ob premiku, skripti ali popravku prepoved ostane
  const samoKopija = kopije.length > 0 && !selitve.length && !zagon && !mapaNaloge && cilji.every((c) => c.razred === "ustvari");
  const brezKopije = (d: string): string => {
    const m = RAZEN.exec(d);
    return zaKopijo.has(d) || ohranja(m ? m[1]! : d) ? d.slice(0, m?.index ?? 0) : d;
  };
  const omejitve = brezPripisanih(samoKopija ? meje.split(MEJA_ODSEKA).map(brezKopije).join("") : meje, pripisani);
  // »popravi ~/x, samo a.js«: glagol je v prejšnjem delu
  const najvec = cilji.reduce<Razred>((r, c) => (RAZREDI.indexOf(c.razred) > RAZREDI.indexOf(r) ? c.razred : r), "ustvari");
  if (cilji.length) for (const n of samoBrezGlagola) cilji.push({ mesto: mesta[n]!, razred: najvec, naravnost: true, zImenom: false, dodano: false });
  const samoKraji = [...samo].flatMap((n) => razresi(mesta[n]!, "ustvari"));
  const vsiZapisi = [...cilji.flatMap(naCilj), ...(mapaNaloge && o.mapa ? [{ pot: kanonicno(o.mapa), razred: mapaNaloge }] : []), ...(goli ? mesta.flatMap(({ pot }) => (pot && !jeDatoteka(pot) ? [{ pot, razred: "ustvari" as const }] : [])) : [])];
  const krajiZapisa = samo.size ? vsiZapisi.filter((k) => samoKraji.some((x) => vKraju(x, k.ime ? path.join(k.pot, k.ime) : k.pot))) : vsiZapisi;
  const premiki = selitve.map((p) => ({ ...naPremik(p), vrsta: predmet(p.opis).vrsta }));
  naroceni.push(...krajiZapisa.map((k) => (k.ime ? path.join(k.pot, k.ime) : k.pot)), ...premiki.flatMap((p) => [...p.iz.map((x) => x.pot), ...p.v]));
  // »ničesar ne spreminjaj v ~/x, samo preglej«: prepoved sprememb branja edinega povedanega kraja ne vzame
  const samoBranje = imenovani.length ? [] : zapore.flatMap((x) => (x.kaj === "zapis" ? [x.pot] : []));
  const zaprti = zapore.filter((x) => !naroceni.some((p) => znotrajPoti(x.pot, p, x.kaj !== "razen")) && !(x.kaj === "zapis" && IZJEMA_PREPOVEDI.test(meje)));
  const lastno = brezVsebine(b, kraji);
  const prosti = kraji.flatMap((k, n) => (zaprtaMesta.has(n) || lastno.slice(k.od, k.do) !== b.slice(k.od, k.do) ? [] : povedan(n) ?? (k.vprasaj === "dvoumna" ? edina((k.moznosti ?? []).filter((p) => path.isAbsolute(p) && existsSync(p))) : [])));
  return {
    premiki,
    zagon,
    brezPremika: BREZ_PREMIKA.test(meje),
    brezZagona: BREZ_ZAGONA.test(meje),
    kraji: krajiZapisa,
    omenjeni: nedokazano ? [] : [...omenjeni].flatMap((n) => razresi(mesta[n]!, "dodaj")),
    izvzeti: [...new Set([...izvzeti, ...zapore.map((x) => x.pot), ...viri.beseda.flatMap((x) => (x.sme ? [] : [x.kaj]))])],
    viri: nedokazano ? { ...viri, beseda: viri.beseda.filter((x) => !x.sme), mape: [], od: [], omembe: viri.omembe.filter((x) => x.sme === false), nazaj: false } : viri,
    // nedokazano sporočilo novega ne dovoli in vzame vse prejšnje (krajiNarocila)
    omejeno: nedokazano || omejuje(omejitve.replace(DRUGO, " ")),
    delno: zozeno(omejitve),
    nejasni,
    nejasne,
    preklic: preklice(meje),
    vprasaj: nedokazano || preklice(meje) || hocePotrditev(meje),
    // ob dvoumnem imenu (»~/Slike asap«) šteje možnost, ki obstaja; kraj, povedan samo v prepovedi (»v ~/x pa ne hodi«), ostane zaprt
    povedani: nedokazano ? [] : [...omenjeneMape(lastno, o.dovoljene, o.dom).filter((p) => !zapore.some((x) => x.pot === p)), ...prosti].filter((p) => !znotrajPoti(p, o.dom, true)),
    zahteva: nedokazano || vprasaj(meje.replace(POCAKAJ, " ")) || prejPovej(brezPorocila(meje)),
    kratko: (preklice(meje) || hocePotrditev(meje)) && meje.trim().split(/\s+/).length <= 4,
    prepoved: prepoveVse(omejitve.replace(DRUGO, " "), en),
    delo: delo || (bere && samoBranje.length > 0),
    // »včeraj sem v ~/x shranil račun« ne naroča ničesar; »račun je v ~/x, povej znesek« pričakuje branje
    imenovani: nedokazano || !naroca ? [] : [...imenovani, ...samoBranje],
    poImenu: nedokazano || !naroca ? [] : [...omenjeni].flatMap((n) => { const i = mesta[n]!.ime; return i === undefined || viri.beseda.some((x) => !x.sme && x.kaj === fold(i)) ? [] : kjeJe(i); }),
    // »popravi vse razen ~/x«: branje ostane, ker ga popravek ostalega lahko potrebuje; »preštej vse razen ~/x« ga izpusti
    neBeri: zaprti.filter((x) => x.kaj === "vse" || (x.kaj === "razen" && !cilji.length)).map((x) => x.pot),
    nePisi: zaprti.map((x) => x.pot),
  };
}

/** Imena v naročenih mapah: »cenik je zaupen« in »cenik obdrži« govorita o cenik.csv, ne glede na glagol. */
function omeniVsebino(mape: readonly string[], { nejasni, nejasne }: Prebrano): boolean {
  if (nejasni.some((x) => (path.isAbsolute(x) ? mape.some((m) => znotrajPoti(m, x, false)) : x !== "" && mape.length > 0))) return true;
  const besede = nejasne.flatMap(omenjeneBesede);
  if (!besede.length) return false;
  const imena = zaloga();
  for (const m of mape) {
    try {
      for (const x of readdirSync(m)) imena.dodaj(razrezi(path.basename(x, path.extname(x))).join(" "));
    } catch { /* mape še ni */ }
  }
  return besede.some(imena.ima);
}
/** Kraji iz lastnikovih sporočil po vrsti: poznejša prepoved ali »počakaj« vzame vse prejšnje, novo naročilo doda samo svojega. */
export function krajiNarocila(besede: readonly string[], o: Okolje): Naroceno {
  const izid: Naroceno = { kraji: [], premiki: [], omenjeni: [], izvzeti: [], viri: { beseda: [], nocemo: [], morda: [], mape: [], od: [], omembe: [], nazaj: false }, skripte: null, svoje: false, povedani: [], ustavi: false, brezPremika: false };
  /** Naročilo z izjemo, ki je ne znamo pripisati kraju, dovoli samo poimenovane datoteke in nove v mapi sami. */
  const zozi = (r: Prebrano, prej: Narocilo): Narocilo & { delno: boolean } => {
    const mape = [...prej.kraji, ...r.kraji].flatMap((k) => (k.ime || jeDatoteka(k.pot) ? [] : [k.pot])).concat([...prej.premiki, ...r.premiki].flatMap((p) => p.iz.flatMap((x) => (jeDatoteka(x.pot) ? [] : [x.pot]))));
    const delno = r.delno || omeniVsebino([...new Set(mape)], r);
    return !delno ? { kraji: r.kraji, premiki: r.premiki, delno } : {
      kraji: r.kraji.flatMap((k): Kraj[] => (k.ime || jeDatoteka(k.pot) ? [k] : k.razred === "ustvari" ? [{ ...k, vrh: true }] : [])),
      premiki: r.premiki.filter((p) => p.iz.every((x) => jeDatoteka(x.pot))), delno,
    };
  };
  let opis: Naroceno["skripte"] = null;
  let zadnjeUkazi = 0;
  let ustavi = false;
  for (const [st, s] of besede.entries()) {
    const r = izSporocila(s, o);
    const { omenjeni, izvzeti, omejeno, preklic, vprasaj, zagon, brezPremika, brezZagona } = r;
    const { kraji, premiki, delno } = zozi(r, izid);
    // poznejša izjema (»cenika pa ne«) lahko govori o čemer koli, kar je bilo dovoljeno prej
    const vzame = omejeno || preklic || delno;
    // »počakaj« velja do novega naročila (»v redu« ga ne prekliče)
    izid.svoje = !vprasaj && (izid.svoje || st === 0 || zagon || kraji.length > 0 || premiki.length > 0);
    const novo = kraji.length > 0 || premiki.length > 0;
    izid.povedani.push(...r.povedani);
    ustavi = r.zahteva || (!novo && (ustavi || r.prepoved));
    izid.ustavi = ustavi || r.kratko;
    izid.brezPremika = brezPremika || (izid.brezPremika && !premiki.length);
    if (vzame) izid.kraji = [];
    if (vzame || brezPremika) izid.premiki = [];
    if (!omejeno) izid.kraji.push(...kraji);
    if (!omejeno && !brezPremika) izid.premiki.push(...premiki);
    if (vzame || brezZagona) opis = null;
    if (!omejeno && !preklic && !brezZagona) {
      if (st === 0 || zagon || kraji.length || premiki.length) opis ??= { kraji: [], premiki: [], zagon: false };
      if (opis) {
        const kot = opisKotNarocilo(s);
        const program = kot === s ? null : izSporocila(kot, o);
        const n = program && zozi(program, izid);
        opis.kraji.push(...(n?.kraji ?? []));
        opis.premiki.push(...(n?.premiki ?? []));
        opis.zagon ||= zagon || program?.zagon === true;
      }
    }
    const kje = kraji.map((k) => (k.ime ? path.join(k.pot, k.ime) : k.pot));
    izid.izvzeti = [...izid.izvzeti.filter((x) => omejeno || !(kje.some((p) => (path.isAbsolute(x) ? znotrajPoti(x, p, true) : x === imeP(p))) || r.viri.beseda.some((b) => b.sme && b.kaj === x))), ...izvzeti];
    izid.omenjeni.push(...omenjeni);
    // »preberi pismo.txt« in nato »kopiraj ga v ~/y«: zadnje sporočilo, ki je kaj naročilo
    if (r.viri.nazaj) for (const x of izid.viri.omembe.slice(zadnjeUkazi)) if (x.sme === null) x.sme = true;
    if (r.viri.omembe.some((x) => x.sme === null)) zadnjeUkazi = izid.viri.omembe.length;
    // »pisma pa ne« in pozneje »kopiraj še pismo«
    izid.viri.nocemo = izid.viri.nocemo.filter((w) => !r.viri.omembe.some((x) => x.sme && x.beseda && jeMed([x.kaj], w)));
    for (const v of ["beseda", "morda", "mape", "od", "omembe"] as const) (izid.viri[v] as unknown[]).push(...r.viri[v]);
    izid.viri.nocemo = [...new Set([...izid.viri.nocemo, ...r.viri.nocemo])];
  }
  return { ...izid, skripte: opis && (opis.zagon ? opis : { kraji: [], premiki: [], zagon: false }) };
}

const imeP = (p: string): string => fold(path.basename(p).normalize("NFC"));
/** Izvzeta pot z vsem v njej ali datoteka, izvzeta samo z imenom. */
const izvzeta = (n: Naroceno, p: string): boolean => n.izvzeti.some((x) => (path.isAbsolute(x) ? znotrajPoti(x, p, true) : x === imeP(p)));
/** Mapa, v kateri je kaj izvzetega. */
const imaIzvzeto = (n: Naroceno, p: string): boolean => n.izvzeti.some((x) => path.isAbsolute(x) && znotrajPoti(p, x, true));
const vKraju = (k: Kraj, p: string): boolean =>
  k.ime ? znotrajPoti(k.pot, p, false) && path.basename(p).normalize("NFC").toLowerCase() === k.ime.toLowerCase() : k.vrh ? path.dirname(p) === k.pot : znotrajPoti(k.pot, p, true);
/** Te datoteke sistem zažene sam ali ob kliku: mapa v naročilu zanje ni dovolj, povedane morajo biti same. */
export const ZAGONSKA = /\.(?:desktop|service|timer|socket|path|mount|automount)$/i;
/**
 * Ali naročilo pričakuje zapis v to datoteko. Pot se razreši, zato povezava iz mape ven ni dovoljena. ustvarjene: datoteke, ki jih je Lina naredila
 * v tej nalogi. izgubaVrstic: zapis zamenja več kot petino vrstic - pričakovano samo pri »popravi«, ne pri »dodaj«.
 */
export function dovoljenZapis(n: Naroceno, pot: string, ustvarjene: readonly string[] = [], izgubaVrstic = false): boolean {
  if (!path.isAbsolute(pot) || pot.includes("\u0000")) return false;
  const p = kanonicno(pot);
  return !izvzeta(n, p)
    && n.kraji.some((k) => vKraju(k, p) && (k.ime || k.pot === p || !ZAGONSKA.test(p))
      && (ustvarjene.includes(p) || k.razred === "spremeni" || (k.razred === "dodaj" ? !izgubaVrstic : !existsSync(p))));
}
/** Ali naročilo pričakuje premik ali preimenovanje iz -> v. Orodje nikoli ne prepiše, premik gre v dnevnik in se razveljavi. */
export function dovoljenPremik(n: Naroceno, iz: string, kam: string): boolean {
  if ([iz, kam].some((p) => !path.isAbsolute(p) || p.includes("\u0000"))) return false;
  // zadnji del vira je lahko povezava: premakne se povezava, ne njen cilj
  const [a, b] = [path.join(kanonicno(path.dirname(iz)), path.basename(iz)), kanonicno(kam)];
  if ([a, b].some((p) => izvzeta(n, p) || imaIzvzeto(n, p))) return false;
  return !ZAGONSKA.test(b) && n.premiki.some((p) => (!p.vrsta || p.vrsta.test(a)) && p.iz.some((k) => znotrajPoti(k.pot, a, k.sam)) && p.v.some((k) => (jeDatoteka(k) ? k === b : znotrajPoti(k, b, false))));
}
/**
 * Ali naročilo pričakuje zagon te skripte s temi kraji. linina: napisala jo je Lina v tej nalogi; tujo mora lastnik sam povedati in naročiti zagon.
 * Skripta teče v peskovniku na kopiji, ničesar ne izbriše in ne prepiše brez shranjene prejšnje različice (skripta-orodje.server.ts).
 */
export function dovoljenaSkripta(n: Naroceno, a: { pot: string; spreminja: readonly string[]; ustvarja: readonly string[] }, linina: boolean): boolean {
  if (!n.skripte || ![a.pot, ...a.spreminja, ...a.ustvarja].every((p) => path.isAbsolute(p) && !p.includes("\u0000"))) return false;
  if (!linina && !(n.skripte.zagon && n.omenjeni.some((k) => k.ime ? vKraju(k, kanonicno(a.pot)) : k.pot === kanonicno(a.pot)))) return false;
  const kraji = [...n.kraji, ...n.skripte.kraji], premiki = [...n.premiki, ...n.skripte.premiki];
  // izjeme znotraj mape skripta ne loči
  const prosto = (p: string): boolean => !izvzeta(n, p) && !imaIzvzeto(n, p);
  const premik = (p: string): boolean => premiki.some((m) => m.iz.some((k) => znotrajPoti(k.pot, p, true)) || m.v.some((k) => !jeDatoteka(k) && znotrajPoti(k, p, true)));
  return a.spreminja.map(kanonicno).every((p) => prosto(p) && (kraji.some((k) => k.razred !== "ustvari" && vKraju(k, p)) || premik(p)))
    && a.ustvarja.map(kanonicno).every((p) => prosto(p) && (kraji.some((k) => (k.ime ? k.pot : jeDatoteka(k.pot) ? path.dirname(k.pot) : k.pot) === p || (!k.ime && !jeDatoteka(k.pot) && znotrajPoti(k.pot, p, true))) || premik(p)));
}
/** Kaj naročilo o prav tej datoteki pove (null = nič): zavrnitev mape velja za vse v njej, zavrnjeno datoteko pa vrne samo naročilo, ki jo spet imenuje. */
const besedaO = (n: Naroceno, p: string): boolean | null => n.viri.beseda.reduce<boolean | null>((sme, x) => {
  const ta = path.isAbsolute(x.kaj) ? x.kaj === p : x.kaj === imeP(p) && (!x.v || x.v.some((m) => znotrajPoti(m, p, true)));
  return x.sme ? (ta ? true : sme) : ta || (path.isAbsolute(x.kaj) ? znotrajPoti(x.kaj, p, true) : imeP(p).endsWith(x.kaj) && /[^\p{L}\p{N}]/u.test(imeP(p).at(-x.kaj.length - 1)!)) ? false : sme;
}, null);
/** Beseda je med besedami imena; rodilnik množine: »razen pisem« so pisma, »računov« računi. */
const jeMed = (deli: readonly string[], w: string): boolean => [w, w === "pisem" ? "pisma" : w.replace(/(?<=\w{3})[oe]v$/, "")].some((x) => deli.some((b) => enakaBeseda(x, b)));
/** Ali je datoteka v kraju, ki ga je lastnik povedal (tudi vir): njena vsebina je pričakovana, ne podtaknjena. */
export const omenjenKraj = (n: Naroceno, pot: string): boolean => path.isAbsolute(pot) && [...n.omenjeni, ...n.kraji].some((k) => vKraju(k, kanonicno(pot)));

const SPLETNO = "(?:splet(?:u|a|om)?|internet(?:u|a|om)?|web|net(?:u|a)?|online)\\b";
const SPLET = new RegExp(`\\b(?:na|po|v|s|z|iz|prek|preko|on|from)\\s+(?:the\\s+)?${SPLETNO}|\\b(?:uporabi\\w*|uporablja\\w*|dovol\\w*|dostop\\w*|search|browse|use|surf)\\s+${BESEDE}${SPLETNO}|\\b${SPLETNO}\\s+(?:je\\s+)?dovolj\\w*|\\b(?:po|z)?gugl(?:aj|as|ati)\\w*|\\bgoogl(?:aj|as|e (?:it|for|the|an?|how|what|when|where|whether))\\w*|\\bonline\\b|https?:\\/\\/\\S|(?<![\\w@.])www\\.\\w`);
/** Prepoved pred besedo (»ne hodi na splet«) ali za njo (»na splet pa ne hodi«); »poišči na spletu in ne spreminjaj« ni prepoved spleta. */
const zanikano = (beseda: string): string => `${ZANIKA}${beseda}|\\b${beseda}(?:\\s+(?!(?:in|ter|ampak|and|but)\\b)[^\\s,.;:!?]+){0,3}?\\s+(?:ne|ni|nikar|nikoli|never|not|don'?t)\\b`;
/** Vsaka omemba (»web search please«, »what the internet says«): ali je naročilo, pove presoja. */
const OMEMBA_SPLETA = new RegExp(`\\b${SPLETNO}`);
const BREZ_SPLETA = new RegExp(`${zanikano(SPLETNO)}|\\boffline\\b`);
/** Iskanje brez besede »splet«: »nič ne išči«, »iskati ni treba«, »nočem, da brskaš«, »no more searching«. */
const ISKALNO = "(?:(?:po|pre)?isc|(?:po|pre|raz)?iska|raziskuj|(?:po|z)?brsk|(?:po|z)?gugl|googl|search|research|brows)\\w*";
const ISCE = new RegExp(`\\b${ISKALNO}`);
const BREZ_ISKANJA = new RegExp([
  `${ZANIKA}(?:${ISKALNO}|look(?:ing)?\\s+(?:\\S+\\s+){0,2}?up\\b)`, `\\b(?:noce(?:m|mo|va)|ni(?:so)?\\s+${BESEDE}(?:treba|potreb\\w*))\\s+${BESEDE}${ISKALNO}`,
  `\\b(?:(?:pre)?nehaj|dovolj|konec|ustavi|prekini|opusti|(?:iz)?pusti|preskoci|pozabi|stop|quit|enough|skip|leave|forget)(?:te)?\\s+${BESEDE}(?:${ISKALNO}|${SPLETNO})`,
  `\\b(?:${SPLETNO}|(?:po)?iskati|iskanj\\w*|brskati|brskanj\\w*|guglati|guglanj\\w*|searching|browsing)\\s+(?:(?:pa|je|raje|tokrat|zdaj|kar|bo)\\s+)*(?:(?:iz)?pusti|preskoci|opusti|dovolj)(?:te)?\\b`,
  `\\b(?:(?:po)?iskati|iskanj\\w*|brskati|brskanj\\w*|guglati|guglanj\\w*|searching|browsing)\\s+${BESEDE}(?:ne|ni|nikar|nikoli|never|not|isn'?t)\\b`,
].join("|"));
/** »po mapah ne išči«, »poišči samo v datoteki«: iskanje na računalniku. */
const NA_RACUNALNIKU = /(?<![\w:/])~?\/(?!\/)|\b(?:datotek|dokument|map[aeio]|mapah|disk|racunalnik|namizj|file|folder|document|computer|desktop)\w*/;
const brezIskanja = (vse: string): boolean => odseki(vse.replace(/\b(?:noce(?:m|mo|va)|(?:ne|don'?t) (?:zelim\w*|smes|want)(?: you)?),?\s+(?:da|to)\s+/g, " ne ")).some((d) => BREZ_ISKANJA.test(d) && !NA_RACUNALNIKU.test(d));
/** »samo to, kar je v datoteki«, »uporabi samo datoteko«: poznejše tako sporočilo hoče podatke iz datoteke, ne s spleta. »Zapiši samo v datoteko« pove le, kam. */
const SAMO_IZ = /\b(?:samo|le|zgolj|izkljucno)\b[^.!?;\n]{0,60}?\b(?:v|iz|po|z|s)\s+(?:\S+\s+){0,2}?(?:datotek(?:i|e|ah|ami)?|dokument(?:u|a|ih|ov)|map(?:i|e|ah)|tabel(?:i|e|ah)|racunalnik(?:u|a))\b|\b(?:uporab|upostev|gle[jd]|beri|preberi)\w*\s+(?:samo|le|zgolj|izkljucno)\s+(?:\S+\s+){0,2}?(?:datotek|dokument|tabel)|\b(?:(?:only|just)\b[^.!?;\n]{0,40}?\b(?:in|from|use|using|read)|(?:use|using|read)\s+(?:only|just))\s+(?:\S+\s+){0,2}?(?:files?|documents?|folders?|table|computer)\b/;
/** Sporočilo kaj zanika ali zoži in ne naroči novega iskanja. */
const zoziIskanje = (b: string): boolean => {
  const deli = odseki(vljudno(fold(b.slice(0, NAJVEC_ZNAKOV))));
  return deli.some((d) => ZOZI.test(d.replace(NEDOLZNO, " ")) && !nedolzen(d)) && !deli.some((d) => ISCE.test(d) && !ZANIKANO.test(d) && !NA_RACUNALNIKU.test(d));
};
/** Orodja z eno temo: naročilo, ki temo imenuje, jih pričakuje; splošnega iskanja s tem ne dovoli. */
const TEME: Readonly<Record<string, string>> = {
  preberi_novice: "(?:novic\\w*|news|headlines)", vsakdan: "(?:vrem\\w*|napoved\\w*|temperatur\\w*|weather|forecast|tecaj\\w*|goriv\\w*)",
  kripto_trg: "(?:bitcoin\\w*|kripto\\w*|crypto\\w*|ethereum\\w*|btc|eth)", knjige: "(?:knjig\\w*|roman\\w*|books?|novels?)", preberi_github: "(?:github\\w*)",
  ustvari_opomnik: "(?:opomni\\w*|opozori(?:te)? me|remind\\w*)",
  ustvari_sliko: `(?:narisi\\w*|draw|(?:ustvari|naredi|generiraj|izdelaj|create|make|generate)\\s+${BESEDE}(?:slik|ilustracij|logotip|image|picture|illustration|logo)\\w*)`,
  // ni ime orodja: samo seznami in velikosti datotek, map in diskov (»Dovoli branje za to nalogo«), nikoli dovoljenje za ukaz
  branje_diska: "(?:disk(?:a|u|om|i|e|ih|ov|s)?|prostora?|particij\\w*|racunalnik\\w*|drives?|storage|space|computer)",
  zazeni_preizkuse: `(?:(?:(?:po|za)(?:zen|gna)\\w*|izved\\w*|run|execute)\\s+${BESEDE}(?:test|preizkus)\\w*|preizkusi(?:te)?|testiraj(?:te)?)`,
  vklopi_linin_zaslon: "(?:zaslon\\w*|program\\w*|aplikacij\\w*|okn[ouai]\\w*|libreoffice|writer\\w*|calc\\w*|impress\\w*|word\\w*|excel\\w*|brskalnik\\w*|screen|window|app|browser)",
};
/** »naloži račun na splet«, »objavi na spletu«: naročilo pošiljanja, ne iskanja; dejanje samo vpraša posebej. */
const ODDAJA = /\b(?:(?:po)?slji|objavi|nalozi|oddaj|deli|delite|shrani|odlozi|postavi|prenesi|daj|upload|post|publish|share|submit|send|put|save)(?:te)?\b/;
const NA_SPLET = new RegExp(`\\b(?:na|v|to|on|onto)\\s+(?:the\\s+)?${SPLETNO}|\\bonline\\b`, "g");
/** Pogoja za ustavitev koda ne presodi: »poišči na spletu, razen če je to prepovedano«. */
const RAZEN_CE = /\b(?:razen\s+(?:ce|kadar|ko)|unless|except\s+(?:if|when))\b/;
const brezOddaje = (t: string): string => t.split(MEJA_ODSEKA).map((d, i) => (i % 2 || !ODDAJA.test(d) || /\b(?:(?:po|pre)?isc|najd|pogle|preve|search|find|look|check|browse)/.test(d) ? d : d.replace(NA_SPLET, " "))).join("");
/** Naslov, ki ga je lastnik sam napisal, in »splet je dovoljen« veljata brez glagola. */
const SPLET_SAM = new RegExp(`https?:\\/\\/\\S|(?<![\\w@.])www\\.\\w|\\bdovol\\w*\\s+${BESEDE}${SPLETNO}|\\b${SPLETNO}\\s+(?:je\\s+)?dovolj\\w*`);
/** »…, kdaj ima lekarna odprto«: predmet iskanja je v odvisnem delu. */
const ODVISNI = /^\s*(?:ali|kaj|kva|kdo|kdaj|kje|koliko|kolko?|kok|kater\w*|ker[aeio]|kaksn\w*|whether|if|what|who|when|where|which|how)\s/;
/**
 * Omemba je v velelniku ali prošnji Lini. »Ana je iskala na spletu«, »kako poiščem na spletu«, »skripta, ki išče na spletu« in »najprej povej, kaj boš iskala na
 * spletu« je ne naročijo; »če bo treba, poišči na spletu« jo dovoli. `beseda`: samostalnik iz omembe, ki je v stavku kraj (»na spletu poišči«, »v Writerju napiši«).
 */
function narocaOmembo(t: string, omemba: RegExp, beseda: RegExp): boolean {
  const en = jeAngleski(t.replace(/§\S*/g, " ")) || UKAZI_EN.has(t.split(/[^a-z]+/).find((w) => w && !NAGOVOR.has(w)) ?? "");
  const kraj = (del: string): string => del.replace(/[a-z][a-z0-9]*/g, (w) => (beseda.test(w) && !jeVelelnik(w, en) ? "§0" : w));
  return t.split(/(?<=[.!?;])(?=\s|$)|\n/).some((poved) => {
    const deli = deliPovedi(poved, en);
    let [prejsnji, ukaz, prosnja, konec] = ["", false, false, false];
    return deli.some((del, i) => {
      if (i % 2 || !del.trim() || konec) return false;
      const doSem = deli.slice(0, i).join("") + del.slice(0, Math.max(0, del.search(omemba)));
      const r = preberiDel(kraj(del), prejsnji, en, prosnja);
      // »poišči ceno, na spletu, in …« in »poglej, kaj piše na spletu«: del nadaljuje prejšnjega; »opomnik jutri ob 7h« je naročilo brez glagola
      const brezGlagola = r.vrsta === "brez" && samoPredmet(kraj(del));
      const odvisni = ODVISNI.test(del);
      ukaz = r.ukaz || (ukaz && (brezGlagola || odvisni)) || (brezGlagola && !/\?\s*$/.test(poved) && del.trim().split(/\s+/).find((w) => !NAGOVOR.has(w))?.search(beseda) === 0);
      prosnja = r.prosnja || (prosnja && r.vrsta === "brez");
      prejsnji = del;
      konec = /(?:^|\s)(?:ki|kako|zakaj|that|which|how(?!\s+(?:much|many|big|large|long))|why)\s/.test(doSem) || vVrsti([doSem], PREJ, /\b(?:pokazi|povej|predlagaj|opisi|show|tell|propose|describe)\b/);
      return omemba.test(del) && ukaz && !konec;
    });
  });
}
/** Pregled stanja: »preglej disk«, »povej, kaj zaseda prostor« ali vprašanje na začetku povedi. »Napiši članek o disku« in »Ana je pregledala disk« nista. */
const GLEDA = /\b(?:pregle|preve|pogle|analizir|ugotov|poisc|najd|pove|pokaz|izpis|nastej|prestej|izmer|ocist|pocist|pospravi|sprosti|zanima|check|show|tell|list|find|analy[sz]e|clean|free|scan|inspect|measure|look)/;
const VPRASA_SPREDAJ = /^\s*(?:(?:lina|prosim|hej|hey|please|in|pa)\s+)*(?:kaj|kva|koliko|kolk|kolko|kok|kje|kater\w+|ker[aioe]|zakaj|zakej|what|how much|how many|where|which|why)(?=\s|$)/;
/** Vprašanje je o stanju diska, ne o disku nasploh (»koliko stane disk«). */
const STANJE_DISKA = /\b(?:prostor\w*|prost[aeiou]?|zase[dg]\w*|zauzem\w*|poln\w*|zapoln\w*|porab\w*|najvec\w*|space|storage|room|free|full|left|us(?:ed|ing)|tak(?:es?|ing)|largest|biggest)\b|\b(?:na|on)\s+(?:(?:mojem|the|my)\s+)?(?:disk|racunalnik|computer|drive)/;
/** Zanikanja, ki pregleda diska ne prepovejo: stanje (»prostora ni več«, »disk ni poln«) in »ničesar ne briši«. Vsako drugo zanikanje ga. */
const NI_PREPOVED_PREGLEDA = new RegExp([
  "\\b(?:ni|nimam\\w*|no|not enough|not|isn'?t)\\s+(?:\\S+\\s+){0,2}?(?:prostor\\w*|space|room|storage|poln\\w*|full)\\b", "\\bprostor\\w*\\s+(?:\\S+\\s+)?ni\\b",
  "(?:\\b(?:nic|nicesar)\\s+)?\\b(?:ne|nikar|don'?t|do not|never|not|brez|without)\\s+(?:nic(?:esar)?\\s+)?(?:(?:po|iz|z)?bris|spremin|spremen|premik|premak|dotik|dotak|dir|zapir|ugas|delet|remov|eras|chang|touch|modif|mov|clos)\\w*(?:\\s+(?:se|nic|nicesar|anything|it))*",
].join("|"), "g");
const ZANIKA_PREGLED = /(?<![\w'])(?:ne(?!\s+(?:vem|morem)\b)|ni|nic|nicesar|noben\w*|brez|nikar|nikoli|nocem|no(?!\s*,)|not|don'?t|never|nothing|without)(?![\w'])/;
const vprasaStanje = (t: string, omemba: RegExp): boolean => {
  const deli = t.split(/(?<=[.!?;])(?=\s|$)|\n/).flatMap((poved) => deliPovedi(poved, jeAngleski(poved)).filter((x, i) => i % 2 === 0 && x.trim()));
  // »disk je poln, …«, »zmanjkuje mi prostora, …«
  const stanje = new RegExp(`${omemba.source}(?:\\s+\\S+){0,3}?\\s+(?:je|so|ni|is|are)\\b|\\b(?:ni|nimam|zmanjk\\w*|premalo|no|low on|out of)\\s+(?:\\S+\\s+){0,3}?${omemba.source}`);
  const poznano = (x: string): boolean => /\b(?:zanima|lina|zivjo|zdravo|hej|hey|hi|hello|ne vem|don'?t know)\b/.test(x) || stanje.test(x);
  return !/\b(?:pomeni|means?)\b/.test(t) && deli.some((d, i) => deli.slice(0, i).every(poznano) && deli.slice(0, i + 1).some((x) => omemba.test(x))
    && ((VPRASA_SPREDAJ.test(d) && STANJE_DISKA.test(t)) || (i > 0 && GLEDA.test(d) && preberiDel(d, "", jeAngleski(d), false).ukaz)));
};
/** Orodja, ki so splet na splošno (»poišči na spletu«, naslov strani, »lahko uporabiš internet«). */
const SPLETNA = mnozica("isci_splet preberi_stran preberi_novice vsakdan kripto_trg knjige preberi_github");
/** Ta orodja kaj naredijo: sama omemba (»kakšne opomnike imam«, »program ne dela«) jih ne naroči. Vreme, novice in tečaji so tudi vprašanja. */
const DEJANJA = mnozica("ustvari_opomnik ustvari_sliko vklopi_linin_zaslon zazeni_preizkuse");
/** Prvi odstavek sporočila za presojo orodij: brez navedkov in vsebine za dvopičjem, poti so §0. */
function zaOrodja(s: string): string {
  const odstavek = razdeli(s.length > NAJVEC_ZNAKOV ? "" : s.replace(PRIPIS, ""))[0];
  return fold(odstavek.length > NAJVEC_ODSTAVEK ? "" : odstavek.replace(NAVEDEK, " ")).replace(UVOD, " ").split(/:(?=\s|$)/)[0]!.replace(/(?<![\w:/])[~.]?\/(?!\/)\S*/g, " §0 ");
}
/** Ali naročilo samo pričakuje to orodje, zato posebnega vprašanja zanj ni. */
export function pricakujeOrodje(besede: readonly string[], orodje: string): boolean {
  const tema = TEME[orodje];
  const splet = SPLETNA.has(orodje);
  let sme = false;
  for (const s of besede) {
    if (s.startsWith(NEDOKAZANO)) {
      sme = false;
      continue;
    }
    const vse = vljudno(fold(s.slice(0, NAJVEC_ZNAKOV)));
    // »ne, raje poišči na spletu« prekliče prejšnje, naročilo je za prvim delom povedi
    const t = vljudno(zaOrodja(s)).replace(preklice(vse) ? /^.*?(?:[,;!?\n]|[.:](?=\s)|$)/s : /(?!)/, " ").replace(KAR, brezKar);
    const r = tema && new RegExp(`\\b${tema}(?!\\w)`);
    const disk = orodje === "branje_diska", brez = disk ? brezNedolznih(vse).replace(NI_PREPOVED_PREGLEDA, " ").replace(NEDOLZNO, " ") : brezNedolznih(vse);
    const ustavi = vprasaj(vse) || RAZEN_CE.test(vse) || (splet && (BREZ_SPLETA.test(brez) || (brezIskanja(brez) && !(PO_NASLOVU.has(orodje) && SPLET_SAM.test(vse))))) || (disk && ZANIKA_PREGLED.test(brez)) || (tema && new RegExp(zanikano(tema)).test(brez));
    if (ustavi || preklice(vse)) sme = false;
    if (ustavi) continue;
    // omemba, ki orodje naroči; »ampak pred tem mi povej, kaj boš iskala« za njo ga ustavi, v novem sporočilu pa tudi prejšnje dovoljenje
    const imenuje = (r: RegExp): boolean => {
      if (!DEJANJA.has(orodje) && !disk) return r.test(t);
      const naroca = narocaOmembo(t, r, new RegExp(`^${tema}$`));
      return disk ? (naroca && GLEDA.test(t)) || vprasaStanje(t, r) : naroca;
    };
    const omemba = splet && (SPLET_SAM.test(t) || narocaOmembo(brezOddaje(t), SPLET, new RegExp(`^${SPLETNO}`))) ? (SPLET_SAM.test(t) ? SPLET_SAM : SPLET) : r && imenuje(r) ? r : null;
    if (omemba) sme = !prejPovej(t.slice(t.search(omemba)));
    else if (hocePotrditev(vse) || (splet && SAMO_IZ.test(vse))) sme = false;
  }
  return sme;
}

/** Besede imena brez strešic: »Račun_elektrika-2025« → racun, elektrika, 2025. */
export const razrezi = (x: string): string[] => fold(x).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const deblo = (w: string): string => (w.length > 4 ? w.slice(0, -1) : w);
/** Ista beseda v drugi obliki (»računa« in »račun«, »elektriko« in »elektrika«). */
export const enakaBeseda = (a: string, b: string): boolean => a.startsWith(deblo(b)) && b.startsWith(deblo(a));
/** Prvi odstavki sporočil, ki so dokazano lastnikova. */
const odstavki = (besede: readonly string[]): string[] => besede.flatMap((b) => (b.startsWith(NEDOKAZANO) || b.length > NAJVEC_ZNAKOV ? [] : [razdeli(b.replace(PRIPIS, ""))[0]])).filter((o) => o.length <= NAJVEC_ODSTAVEK);
/** Iskane besede, ki jih je lastnik res povedal. */
function vNarocilu(besede: readonly string[], iskane: readonly string[]): string[] {
  const povedane = new Set(odstavki(besede).flatMap(razrezi));
  return iskane.filter((i) => [...povedane].some((p) => enakaBeseda(p, i)));
}
/** Cela imena v besedilu (»racun.pdf«, ~/Prenosi/racun.pdf, »Račun maj.pdf«) in besedilo brez njih; »Račun maj 2025.pdf« brez narekovajev ima ime tudi v besedah pred končnico. */
const CELO_IME = /(?<=^|[\s"'»«„“”,;:!?(])(?:[\p{L}\p{N}_-]+\s+){0,5}[^\s"'»«„“”,;:!?()]*[^\s"'»«„“”,;:!?().]\.(?:[a-z][a-z0-9]{0,7}|7z|3gp)(?![\p{L}\p{N}])/giu;
const niVImenu = (w: string): boolean => jeGlagol(w, false) || jeGlagol(w, true) || [VRSTA_KRAJA, PREDLOGI, NAGOVOR].some((m) => m.has(w)) || ["in", "ter", "ali", "pa", "and", "or"].includes(w);
function celaImena(besede: readonly string[]): { cela: string[]; ostalo: string[] } {
  const cela: string[] = [];
  const ostalo = odstavki(besede).map((o) => o.replace(NAVEDEK, (q) => {
    const v = q.slice(1, -1).trim();
    return IME_V_NAVEDKU.test(v) && cela.push(path.basename(v)) ? " " : q;
  }).replace(CELO_IME, (x) => {
    const z = x.split(/\s+/);
    cela.push(path.basename(z.pop()!));
    while (z.length && !niVImenu(fold(z.at(-1)!))) z.pop();
    return `${z.join(" ")} `;
  }));
  return { cela, ostalo };
}
const osnovaImena = (p: string): string[] => razrezi(path.basename(p, path.extname(p)));
/** Datoteka ima povedano celo ime; »Račun elektrika 2025.pdf« brez narekovajev je v besedilu ime »2025.pdf« z besedami pred njim. */
const imaIme = (besede: readonly string[], cela: readonly string[], p: string): boolean => {
  const deli = osnovaImena(p);
  return cela.some((c) => {
    const ime = osnovaImena(c), prej = deli.slice(0, deli.length - ime.length);
    return path.extname(c).toLowerCase() === path.extname(p).toLowerCase() && deli.slice(prej.length).join(" ") === ime.join(" ") && vNarocilu(besede, prej).length === prej.length;
  });
};
/** Zadetki iskanja, ki jih naročilo pove: ob celem imenu (»racun.pdf«) samo ta datoteka, ne vse z isto besedo (»racun gesla.txt«). */
function poNarocilu(besede: readonly string[], ime: string, poti: readonly string[]): string[] {
  if (!lastnikovoIme(besede, ime)) return [];
  const iskane = razrezi(ime.trim().replace(KONCNICA, "")), cela = celaImena(besede).cela.filter((c) => osnovaImena(c).some((w) => iskane.some((i) => enakaBeseda(w, i))));
  return cela.length ? poti.filter((p) => imaIme(besede, cela, p)) : [...poti];
}
const KONCNICA = /\.(?:[a-z][a-z0-9]{0,7}|7z|3gp)$/i;
/** Vse iskane besede imena so lastnikove. Sama končnica (»*.pdf«) velja samo ob »vse pdf datoteke«, ne ob imenu »racun.pdf«. */
function lastnikovoIme(besede: readonly string[], ime: string): boolean {
  const k = KONCNICA.exec(ime.trim());
  const iskane = razrezi(k ? ime.trim().slice(0, k.index) : ime);
  if (iskane.length) return vNarocilu(besede, iskane).length === iskane.length;
  return k !== null && odstavki(besede).some((o) => new RegExp(`(?<![\\p{L}\\p{N}.])(?:\\*\\.)?${k[0].slice(1)}(?![\\p{L}\\p{N}])`, "iu").test(o));
}
/** Cilj kopije: ime brez prave končnice dobi končnico vira. */
export const ciljKopije = (vir: string, mapa: string, ime: string | null): string =>
  path.join(mapa, ime === null ? path.basename(vir) : /\.[a-z][a-z0-9]{0,7}$/i.test(ime) ? ime : ime + path.extname(vir));
/** Ime za zasedenim: »racun (2).pdf«. */
export const stevilka = (p: string, st: number): string => { const k = path.extname(p); return st < 2 ? p : `${p.slice(0, p.length - k.length)} (${st})${k}`; };

/** Orodja z eno potjo: kaj pišejo in kaj berejo (argument s potjo). */
const PISE: Readonly<Record<string, string>> = { zapisi_datoteko: "pot", dodaj_na_konec: "pot", uredi_kodo: "pot", kernel_zapisi: "pot" };
const BERE: Readonly<Record<string, string>> = { preberi_datoteko: "pot", preberi_dokument: "pot", izracunaj_tabelo: "pot", seznam_mape: "pot", isci_v_kodi: "mapa", kernel_preberi: "pot", zazeni_preizkuse: "mapa" };
/** Naslov mora biti dobesedno v naročilu ali med zadetki iskanja: vanj model po branju zasebnih datotek ne sme ničesar dodati, stran pa mu ne sme ponuditi izbire svojih. */
const PO_NASLOVU = mnozica("preberi_stran preberi_github");
/** Naročilo hoče s spleta nekaj o prebranem: »jih poišči«, »za vsak izdelek«, »cene s seznama« ali iskanje brez svojega predmeta (»na spletu poišči cene«). */
const O_PREBRANEM = /\b(?:jih|njih|njihov\w*|zanje|te|teh|tem|vsak\w*|each|every|them|their|these|those)\b|\b(?:s|z|iz|na|from|on|in)\s+(?:(?:the|tega|tem|my)\s+)?(?:seznam\w*|spisk\w*|tabel\w*|datotek\w*|list|file|table)\b/;
const BREZ_PREDMETA = new RegExp(`§\\S*|\\b${SPLETNO}|\\b(?:cen\\w{0,2}|podat\\w*|informacij\\w*|naslov\\w*|kontakt\\w*|ocen\\w*|mnenj\\w*|ponudb\\w*|najnizj\\w*|najcenej\\w*|najboljs\\w*|vec|kaj|kje|koliko|stane\\w*|prices?|information|info|details|address(?:es)?|reviews?|offers?|best|lowest|cheapest|more|what|where|how|much)\\b`, "g");
const isceOPrebranem = (besede: readonly string[]): boolean => besede.filter((b) => !b.startsWith(NEDOKAZANO)).map(zaOrodja).some((t) => {
  const en = jeAngleski(t.replace(/§\S*/g, " "));
  return t.split(/(?<=[.!?;])(?=\s|$)|\n/).some((poved) => {
    const deli = deliPovedi(poved, en);
    const od = deli.findIndex((d, i) => i % 2 === 0 && SPLET.test(d));
    let del = deli[od] ?? "";
    for (let i = od + 1; del && deli[i] === "," && ODVISNI.test(deli[i + 1]!); i += 2) del += ` ${deli[i + 1]}`;
    return del !== "" && (O_PREBRANEM.test(del) || !del.replace(BREZ_PREDMETA, " ").split(/[^a-z\d]+/).some((w) => w.length > 2 && ![NAGOVOR, PREDLOGI, BRALNE_OBLIKE].some((m) => m.has(w)) && !jeGlagol(w, en) && !BRALNI.test(w)));
  });
});

const DATUM = /\b(\d{4})-(\d\d)-(\d\d)\b|\b(\d{1,2})[./-] ?(\d{1,2})[./-] ?(\d{4})\b/g;
/** Datum je ena beseda (24.12.2026), količina dve (»5kg« = 5 kg). */
const poBesedah = (t: string): string[] => t.replace(DATUM, (_, l?: string, m?: string, d?: string, d2?: string, m2?: string, l2?: string) => ` ${Number(d ?? d2)}.${Number(m ?? m2)}.${l ?? l2} `)
  .replace(/(?<![\p{L}\d])(\d+)(?=(?:kg|g|dag|l|dl|ml|mm|cm|m|km|w|kw|gb|tb|eur|€)(?![\p{L}\d]))/giu, "$1 ").split(/[\s,;!?"'»«„“”()/+&%*-]+|[.:](?=\s|$)/u).filter(Boolean);
/** Beseda, kratica, število do štirih števk ali oznaka (T500). Geslo, naslov in kodirano besedilo niso. */
const NAVADNA = /^(?:\p{Lu}?\p{Ll}{1,19}|\p{Lu}{1,5}|\d{1,4}|(?:\p{Lu}{1,3}|\p{Ll}{1,2})\d{1,3}|\d{1,3}\p{L}{1,2})$/u;
/** Male črke, velika začetnica ali same velike; naglasi samo naši. */
const OBICAJEN_ZAPIS = /^\d*(?:[A-ZČŠŽĆĐ]?[a-zčšžćđ]*|[A-ZČŠŽĆĐ]+)\d*$/;
/** Ločila, presledki, velike črke in naglasi lahko nosijo vsebino mimo besed: nenavaden presledek, več kot tri ločila (vejice naštevanja ne štejejo) in zapis, kakršnega v viru ni (»cEnA«), vprašajo. */
const navadnoZapisano = (q: string, vse: readonly string[], vViru: (w: string) => boolean): boolean =>
  !/^\s|\s$|\s{2}|[^\S ]/.test(q) && (q.replace(DATUM, " ").replace(/(?<=\d)[.,](?=\d)|,(?= )/g, "").match(/[^\p{L}\p{N}\s]/gu) ?? []).length <= 3 && vse.every((w) => OBICAJEN_ZAPIS.test(w) || jeCas(w) || vViru(w));
const SKRIVNO = /^(?:gesl|passw|pin$|iban|emso|trr$|cvv|cvc|zeton|token|skrivn|secret|davcn)/;
/** Ista beseda do zadnjih dveh črk. */
const podobna = (x: string, w: string): boolean => {
  let i = 3;
  while (i < w.length && x[i] === w[i]) i++;
  return i >= Math.max(x.length, w.length) - 2 && !/\d/.test(x);
};
/** Končnice, v katerih se razlikujeta obliki iste besede (»moka«, »moke«, »prices«). Drugačen konec je druga beseda, sicer bi z njim odšla vsebina. */
const OBRAZILA = mnozica("a e i o u ah am ama ami eh em ema emi ega emu ev ih im ima imi om oma ov ova ovi ja je ji jo ju mi mu s es");
const istaOblika = (x: string, w: string): boolean => {
  let i = 0;
  while (i < w.length && x[i] === w[i]) i++;
  for (; i >= 3; i--) if ([x, w].every((b) => i === b.length || OBRAZILA.has(b.slice(i)))) return true;
  return false;
};
/** Besede po prvih treh črkah; število in kratica samo enaka. */
function zaloga(enaka = podobna, ...zacetek: string[]) {
  const m = new Map<string, Set<string>>(), zapisane = new Set<string>();
  const z = {
    /** Beseda je v viru zapisana natanko tako. */
    zapisana: (w: string): boolean => zapisane.has(w),
    dodaj(t: string): void {
      for (const w of poBesedah(t.normalize("NFC"))) zapisane.add(w);
      for (const w of poBesedah(fold(t))) m.set(w.slice(0, 3), (m.get(w.slice(0, 3)) ?? new Set()).add(w));
    },
    ima(w: string): boolean {
      const iste = m.get(w.slice(0, 3));
      return !!iste && (iste.has(w) || (/^\p{L}{3,}$/u.test(w) && [...iste].some((x) => enaka(x, w))));
    },
  };
  zacetek.forEach(z.dodaj);
  return z;
}
const nizi = (x: unknown): string[] => (typeof x === "string" || typeof x === "number" ? [String(x)] : x && typeof x === "object" ? Object.values(x).flatMap(nizi) : []);
/** Splošne iskalne besede: ne povejo ničesar iz datoteke. Imen, krajev in blaga tu ni. */
const ISKALNE = zaloga(istaOblika,
  "cena cenik cenejsa strosek vrednost ponudba ponudnik akcija popust nakup kupiti kupim prodaja prodajalna trgovina splet spletna internet online stran uradna slovenija slovenska slovensko evropa evropska najboljsa najcenejsa najnizja najvisja najvecja najmanjsa najnovejsa zadnja trenutna nova ugodna poceni dobra primerjava razlika povprecna ocena mnenje izkusnje test",
  "recept sestavine priprava postopek enostavna preprosta hitra domaca navodilo nasvet vodic pomoc resitev napaka tezava popravilo zamenjava namestitev prenos brezplacna podatek informacija kontakt telefon telefonska stevilka naslov odpiralni delovni cas urnik zemljevid razdalja vreme vremenska napoved novica danes jutri vceraj teden mesec leto ura",
  "pomen prevod definicija razlaga zgodovina seznam vrsta velikost dimenzije teza kolicina pakiranje znamka model proizvajalec dobavitelj dostava garancija trajanje zakon pravilnik obrazec vloga pogoji davek slika ilustracija fotografija slog ozadje barva ali pa ter se da kot ne ob tv pc usb eu chf gbp dag dl ml cm mm",
  "price cost buy sell cheap cheapest best lowest highest offer deal sale discount shop store near review rating compare comparison average official website site page latest new news free download recipe ingredient easy simple quick guide tutorial help fix error problem solution install manual instruction opening phone number address contact information detail list type size weight brand delivery stock warranty slovenia slovenian europe today tomorrow yesterday week month year day weather forecast map route distance meaning definition translation history difference image picture illustration photo style background color and or vs not per");
const splosna = (w: string): boolean => [PREDLOGI, VPRASALNICE, PODREDNI, VEZI, OSEBKI_EN, MERE, VALUTE, MESECI].some((m) => m.has(w)) || ISKALNE.ima(w) || jeCas(w);
/** Lani, letos, drugo leto ali dan v njih: čas iskanja. Rojstni datum in izmišljen dan nista. */
function jeCas(w: string): boolean {
  const m = /^(?:(\d{1,2})\.(\d{1,2})\.)?(\d{4})$/.exec(w);
  return !!m && Math.abs(Number(m[3]) - new Date().getFullYear()) <= 1 && (!m[1] || (Number(m[1]) >= 1 && Number(m[1]) <= 31 && Number(m[2]) >= 1 && Number(m[2]) <= 12));
}
/** Kar iz datoteke ne gre v splet niti po kosih: poved z oznako gesla ali računa, dolga številka in mešan niz (»hunter2«). */
const skrivnosti = (t: string): string => [
  ...t.split(/\n|[.;!?](?=\s)/).filter((x) => poBesedah(fold(x)).some((w) => SKRIVNO.test(w))),
  ...(t.replace(DATUM, " ").match(/\d(?:[ ./-]{0,2}\d){6,}/g) ?? []),
  ...poBesedah(t).filter((w) => /\d/.test(w) && !NAVADNA.test(w)),
].join("\n");
/** Argumenti z naštetimi vrednostmi: orkestrator druge vrednosti zavrne. */
const NASTETI = mnozica("dejanje jezik razmerje kakovost");
const vsebinaKlica = (k: Klic): string => nizi(Object.entries(k.argumenti).flatMap(([a, v]) => (NASTETI.has(a) ? [] : [v]))).filter(Boolean).join(" ");
/** Orodja, ki iščejo z modelovim besedilom; naslov strani presodi vsebujeNaslov. */
const jeIskanje = (ime: string): boolean => SPLETNA.has(ime) && !PO_NASLOVU.has(ime);
const poslje = (ime: string): boolean => jeIskanje(ime) || ime === "ustvari_sliko";
/** Piše ob vprašanju o iskanju: natanko to dovoli »da«. */
export const obsegPotrditve = (ime: string, jezik: "sl" | "en" = "sl"): string | null => (jeIskanje(ime) ? OBSEG_ISKANJA[jezik] : null);
/** Kar se ob »da« zapiše med lastnikove besede: besedilo iskanja, ki ga je videl. */
export const potrjenoIskanje = (k: Klic): string | null => (jeIskanje(k.ime) ? prikazanoIskanje(k.argumenti) : null);
/**
 * Potrjene poizvedbe naloge. »da« odpre največ, zato ga vzame vsako poznejše sporočilo, ki splet prepove ali kaj zanika ali zoži (»samo to, kar je v datoteki«),
 * razen kadar samo naroči novo iskanje (»išči samo po slovenskih trgovinah«). Neznane besede tako nikoli ne pustijo več, kot je lastnik hotel.
 */
const potrjenaIskanja = (vse: readonly string[]): string[] =>
  vse.reduce<string[]>((p, b) => (b.startsWith(POTRJENO) ? [...p, b.slice(1)] : p.length && (!pricakujeOrodje(["poišči na spletu", b], "isci_splet") || zoziIskanje(b)) ? [] : p), []);
const stevk = (b: Iterable<string>): number => [...b].join("").replace(/\D/g, "").length;
/** Dokler lastnik iskanja ne potrdi: različnih besed, ki niso njegove, in poizvedb na nalogo. */
const [NAJVEC_DRUGIH, NAJVEC_POIZVEDB] = [5, 6];
/**
 * Po branju lastnikovih datotek gre v splet brez vprašanja samo znana beseda: lastnikova, splošna iskalna, s spleta ali dobesedna iz datoteke. Neznana vpraša, ker
 * je lahko zakodirana vsebina, skrivnost pa vedno. Vsebino lahko nosi že izbira znanih besed, zato je tistih, ki niso lastnikove, v vsej nalogi pet (iz datoteke
 * tri), oblika pa ne šteje dvakrat. Kadar naročilo sprašuje o prebranem ali je lastnik iskanje potrdil (OBSEG_ISKANJA), je vsebina namenjena iskanju: štiri
 * besede iz datoteke na poizvedbo, štirideset poizvedb. V načinih zasebnosti »nikoli« in »vprašaj« (varuje) beseda iz datoteke pred potrditvijo vedno vpraša.
 */
function varnaPoizvedba(k: Klic, besede: readonly string[], potrjene: readonly string[], izidi: readonly Izid[], varuje: boolean): boolean {
  const [receno, javno, zasebno, skrito] = [zaloga(istaOblika, ...odstavki(besede), ...potrjene), zaloga(istaOblika), zaloga(istaOblika), zaloga(istaOblika)];
  const [drugih, izDatotek, stevila] = [new Set<string>(), new Set<string>(), new Set<string>()];
  const oVsebini = potrjene.length > 0 || isceOPrebranem(besede);
  let [bralo, poizvedb, skritoBesedilo] = [false, 0, ""];
  const skrivnost = (w: string): boolean => skrito.ima(w) || (w.length > (/\d/.test(w) ? 2 : 3) && skritoBesedilo.includes(w));
  const sme = (x: Klic): boolean => {
    const q = vsebinaKlica(x), vse = poBesedah(q), zlozene = vse.map(fold), tuje = [...new Set(vse)].filter((w) => !receno.ima(fold(w)));
    const nove = tuje.filter((w) => !splosna(fold(w))), oblike = nove.map(fold), prepisane = oblike.filter(zasebno.ima), novaStevila = oblike.filter((w) => /\d/.test(w));
    tuje.forEach((w) => drugih.add(fold(w)));
    prepisane.forEach((w) => izDatotek.add(w));
    novaStevila.forEach((w) => stevila.add(w));
    poizvedb++;
    return q.length <= 120 && vse.length <= 14 && !(varuje && !potrjene.length && prepisane.length) && navadnoZapisano(q, vse, (w) => [receno, javno, zasebno].some((z) => z.zapisana(w))) && nove.every((w, i) => NAVADNA.test(w) && !skrivnost(oblike[i]!) && (zasebno.ima(oblike[i]!) || javno.ima(oblike[i]!) || /^\d+$/.test(w)))
      && stevk(novaStevila) <= 4 && (!prepisane.length || nove.length < vse.length)
      && (oVsebini ? prepisane.length <= 4 && poizvedb <= 40
        : drugih.size <= NAJVEC_DRUGIH && izDatotek.size <= 3 && stevk(stevila) <= 4 && poizvedb <= NAJVEC_POIZVEDB && !zlozene.some((w, i) => zlozene.slice(0, i).some((x) => x === w || istaOblika(x, w))));
  };
  for (const { klic, izid } of izidi) {
    const besedilo = typeof izid.rezultat === "string" ? izid.rezultat : "";
    // kar je šlo v splet pred branjem, ne nosi vsebine; naročena in potrjena poizvedba po njem štejeta enako
    if (poslje(klic.ime) && bralo) sme(klic);
    if (SPLETNA.has(klic.ime)) {
      if (!izid.napaka) javno.dodaj(bralo ? besedilo : `${vsebinaKlica(klic)}\n${besedilo}`);
      continue;
    }
    bralo ||= !(klic.ime in PISE) && klic.ime !== "ustvari_sliko";
    const s = fold(skrivnosti(besedilo));
    zasebno.dodaj(besedilo);
    skrito.dodaj(s);
    skritoBesedilo += `\n${s}`;
  }
  return sme(k);
}
/** »ne odpiraj https://b.example«, »but not https://…«. */
const IZVZET_NASLOV = /(?<![\p{L}\p{N}])(?:ne|nikar|nikoli|razen|brez|not|never|don'?t|except|without)\s[^,;!?\n]*?(?:https?:\/\/|www\.)[^\s,;]*/giu;
const vsebujeNaslov = (b: string, naslov: string): boolean => {
  const u = naslov.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  return /^[^/?#\s]+\.[^/?#\s]+/.test(u) && b.split(u).some((_, i, deli) => i > 0 && !/[\p{L}\p{N}.@-]$/u.test(deli[i - 1]!));
};

type Klic = { ime: string; argumenti: Record<string, unknown> };
type Izid = { klic: Klic; izid: { rezultat?: unknown; napaka?: boolean; brezPodatkov?: true } };
/** Pot, v katero orodje zapiše eno datoteko (null = ne piše ene datoteke). */
const potZapisa = (k: Klic): string | null => { const p = k.argumenti[PISE[k.ime] ?? ""]; return typeof p === "string" ? p : null; };
/** Datoteka, ki jo bo ta klic naredil na novo (null = ne piše ali pa že obstaja): Lina jo sme v isti nalogi popravljati. */
export const novaDatoteka = (k: Klic): string | null => { const p = potZapisa(k); return p !== null && path.isAbsolute(p) && !existsSync(p) ? kanonicno(p) : null; };

/** Lastnikove besede in najdene datoteke naloge, ki prav zdaj teče; meje orodij jih berejo same, ker orodje dobi samo argumente modela. */
type Vir = () => Promise<{ besede?: readonly string[]; najdene?: readonly string[] } | null>;
const tekoca = new AsyncLocalStorage<{ vir: Vir; znano: Map<string, KrajiNaloge> }>();
export const zNarocilom = <T>(vir: Vir, delo: () => Promise<T>): Promise<T> => tekoca.run({ vir, znano: new Map() }, delo);

const tekoceBesede = async (): Promise<readonly string[]> => (await tekoca.getStore()?.vir())?.besede ?? [];
/** Ali je iskano ime v celoti iz naročila naloge, ki teče (brez naloge ni). */
export const imeJePovedano = async (ime: string): Promise<boolean> => lastnikovoIme(await tekoceBesede(), ime);
export const najdenePoNarocilu = async (ime: string, poti: readonly string[]): Promise<string[]> => poNarocilu(await tekoceBesede(), ime, poti);
/** Zadetki iskanja, preden jih dobi stanje naloge: meje orodij jih presodijo enako kot vse druge poti (skrivnosti, skrito, prepovedano). */
export const zNajdenimi = <T>(najdene: readonly string[], delo: () => Promise<T>): Promise<T> => {
  const t = tekoca.getStore();
  return t ? zNarocilom(async () => { const v = await t.vir(); return v && { ...v, najdene: [...(v.najdene ?? []), ...najdene] }; }, delo) : delo();
};

type Meje = Awaited<ReturnType<typeof mejeOrodijOrkestratorja>>;
const SKRITA = /[\\/]\./;
/** Kraj, ki ga lastnik sme odpreti eni nalogi: ne domača, skrita ali sistemska mapa in ne podatki Line. */
const smeOdpreti = (p: string, dom: string, podatki: string): boolean => !razlogMape(p, dom, podatki) && !SKRITA.test(p);
/** Povedani kraji, tudi zunaj lastnikovega seznama, in kraji, ki jih je naročilo zaprlo. */
export type KrajiNaloge = { povedani: string[]; neBeri: string[]; nePisi: string[] };
export async function krajiNaloge(root: string, m: Meje, dom: string = homedir()): Promise<KrajiNaloge | null> {
  const t = m.razlog ? undefined : tekoca.getStore();
  const { besede = [], najdene = [] } = (await t?.vir()) ?? {};
  if (!t || (!besede.length && !najdene.length)) return null;
  const okolje = { dovoljene: m.dovoljene, dom: kanonicno(dom), vpisane: await vpisaneMape(root), najdene };
  // sklop 100 premikov vpraša za vsako pot: isto naročilo se v enem koraku prebere enkrat
  const kljuc = JSON.stringify([besede, m, okolje]);
  const ze = t.znano.get(kljuc);
  if (ze) return ze;
  const sme = (p: string): boolean => smeOdpreti(p, okolje.dom, m.podatki);
  const k: KrajiNaloge = { povedani: najdene.filter(sme), neBeri: [], nePisi: [] };
  for (const s of besede) {
    const r = izSporocila(s, okolje);
    // poznejše naročilo, ki zaprti kraj ali kaj v njem spet pove, ga odpre
    for (const n of ["neBeri", "nePisi"] as const) k[n] = [...k[n].filter((x) => !r.imenovani.some((p) => znotrajPoti(x, p, true)) && !r.poImenu.includes(x)), ...r[n]];
    // tudi kraj iz stavka, ki ga pravilo ne razume: kar naročilo zapre, ostane zaprto, za vsako spremembo pa velja presoja ali vprašanje
    k.povedani.push(...[...r.imenovani, ...r.povedani].filter(sme));
  }
  t.znano.set(kljuc, k);
  return k;
}
/**
 * Meje orodij v nalogi, ki teče. Lastnik 22. 12. 2026: »zunaj te mape lahko, kadar uporabnik izrecno dovoli«. Mapa ali datoteka, ki jo pove v naročilu,
 * je za to nalogo dovoljena enako kot mapa z njegovega seznama; ali Lina pred zapisom vpraša, odloči dovoljenZapis. Domača, skrite, sistemske in
 * prepovedane mape ter podatki Line niso nikoli; nepotrjen seznam zapre tudi to. nacin »mape«: samo mape, v katerih naloga sme delati.
 */
export async function mejeNaloge(root: string, nacin: "beri" | "pisi" | "mape", dom: string = homedir()): Promise<Meje> {
  const m = await mejeOrodijOrkestratorja(root, { dom });
  const k = await krajiNaloge(root, m, dom);
  if (!k) return m;
  const prepovedane = [...m.prepovedane, ...(nacin === "pisi" ? k.nePisi : k.neBeri)];
  const mapa = (p: string): boolean => existsSync(p) && !jeDatoteka(p) && !prepovedane.some((x) => znotrajPoti(x, p, true));
  return { ...m, dovoljene: [...new Set([...m.dovoljene, ...(nacin === "mape" ? k.povedani.filter(mapa) : k.povedani)])], prepovedane };
}

/**
 * Zapis ene datoteke zunaj dovoljenih map. napaka: kraja ne odpre niti »da«, zato o njem ni vprašanja; odpre: odpre ga lastnik z »da« na vprašanje,
 * ki pokaže celo pot (samo za ta korak: zNajdenimi). null: kraj je dovoljen, podatke Line in neveljavno pot pa presodi orodje samo.
 */
export async function zapisZunajMap(root: string, k: Klic, dom: string = homedir()): Promise<{ napaka: string } | { odpre: string } | null> {
  const p = k.ime === "kernel_zapisi" ? null : potZapisa(k);
  if (p === null || !path.isAbsolute(p)) return null;
  const pot = kanonicno(p), m = await mejeNaloge(root, "pisi", dom), v = (mape: readonly string[]): boolean => mape.some((x) => znotrajPoti(x, pot, true));
  if (znotrajPoti(m.podatki, pot, true)) return null;
  if (m.razlog) return { napaka: m.razlog };
  if (v(m.prepovedane)) return { napaka: "Mapa je prepovedana." };
  if (v(m.dovoljene) && !SKRITA.test(pot)) return null;
  return smeOdpreti(pot, kanonicno(dom), m.podatki) ? { odpre: pot } : { napaka: "Pot ni v dovoljeni mapi lastnika." };
}

/** Kar o naročilu ve stanje naloge. Naloga projekta ima lastnikove besede v projektu, da veljajo tudi po nadaljevanju. */
type Naloga = { cilj?: string; projekt?: string; besede?: string[]; odobrenNacrt?: boolean; ustvarjene?: string[]; najdene?: string[] };
export async function besedeNaloge(root: string, s: Naloga) {
  const p = s.projekt ? await (await import("./projekt.server.ts")).preberiProjekt(root, s.projekt) : null;
  const vse = s.projekt ? p?.besede : s.besede;
  return { cilj: p?.ciljLastnika ?? s.cilj ?? "", besede: vse?.filter((b) => !b.startsWith(POTRJENO)), iskanja: potrjenaIskanja(vse ?? []), najdene: s.najdene, mapa: s.odobrenNacrt || p?.svezaMapa ? p?.delovnaMapa : null, sveza: p?.svezaMapa ? p.delovnaMapa : null };
}
/** Kam korak piše (za premike ni ene mape; null = ne spreminja datotek). */
const ciljiKoraka = ({ ime, argumenti: a }: Klic): unknown[] | null =>
  ime in PISE ? [a[PISE[ime]!]] : ime === "kopiraj_datoteke" || ime === "zazeni_preizkuse" ? [a.mapa] : ime === "premakni_datoteke" ? [null] : ime === "pozeni_skripto" ? [a.pot, ...((a.spreminja as unknown[]) ?? []), ...((a.ustvarja as unknown[]) ?? [])] : null;
/** Kako korak vidi presoja, ne glede na meje naročila; null = ni datoteka ali mapa, ki bi jo znala presoditi. */
function opisPosega({ ime, argumenti: a }: Klic, dom: string, ustvarjene: readonly string[] = []): KorakPresoje | null {
  const lepa = (p: unknown): string => { const x = kanonicno(String(p)); return znotrajPoti(dom, x, false) ? `~/${path.relative(dom, x)}` : x; };
  const vse = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  if (ime in PISE) { const p = kanonicno(String(a[PISE[ime]!])); return { dejanje: existsSync(p) && !ustvarjene.includes(p) ? "sprememba" : "nova", datoteka: lepa(p) }; }
  if (ime === "kopiraj_datoteke") return { dejanje: "kopija", datoteke: vse(a.viri).map(lepa), v: lepa(a.mapa), ...(a.ime === undefined ? {} : { ime: String(a.ime) }) };
  if (ime === "premakni_datoteke") return { dejanje: "prestavitev", pari: vse(a.premiki).map((x) => [lepa((x as { iz?: unknown } | null)?.iz), lepa((x as { v?: unknown } | null)?.v)] as const) };
  if (ime === "pozeni_skripto") return { dejanje: "skripta", pot: lepa(a.pot), kraji: [...vse(a.spreminja), ...vse(a.ustvarja)].map(lepa) };
  if (ime in SHRANI_DELO) { const kam = krajDela({ ime, argumenti: a }); return { dejanje: "shranitev", kaj: SHRANI_DELO[ime]![0], ...(kam === undefined ? {} : { kam: lepa(kam) }) }; }
  return ime === "zazeni_preizkuse" ? { dejanje: "preizkusi", mapa: lepa(a.mapa) } : null;
}
/** Koraki, ki lastnikovo delo shranijo ali zgradijo: opis za presojo in argument s krajem, če ga klic pove. */
const SHRANI_DELO: Readonly<Record<string, readonly [string, string]>> = {
  shrani_commit: ["shraniti narejene spremembe v zgodovino projekta (commit) v Linini delovni kopiji", "mapa"],
  shrani_nov_zip: ["narediti nov ZIP s spremembami (izvirni ZIP ostane)", "ciljnaPot"],
  zgradi_apk: ["iz Linine delovne kopije zgraditi aplikacijo za telefon (APK)", "mapa"],
  zgradi_deb_paket: ["iz Linine delovne kopije zgraditi namestitveni paket za računalnik (.deb)", "izhodnaMapa"],
};
const krajDela = ({ ime, argumenti: a }: Klic): unknown => a[SHRANI_DELO[ime]![1]] ?? a.mapa;
/** Kadar presoja ne odgovori, zadošča ena nikalnica, pogoj, odlog, zožitev ali vprašanje. Seznam je zasilen: vseh oblik ne pozna. */
const NEJASNO = /\?|\b(?:n(?:e|i|is\w*|ic|icesar|oben\w*|ima\w*|ikar|ikoli|ikakor|ikjer|ikamor|ej|emoj\w*|ocem\w*|aj)|brez|razen|samo|le|zgolj|raje|sele|potem|pozneje|kasneje|jutri\w*|pojutrisnj\w*|zdaj|zaenkrat|preden|pred|prej|najprej|po|dokler|medtem|ko|kadar|ce|ako|bi|bom\w*|mogoce|morda|pazi\w*|(?:po)?cakaj\w*|no|not|cannot|\w+n't|never|none|nothing|without|except|only|just|instead|until|till|before|after|later|tomorrow|now|yet|while|when|if|once|unless|first|would|could|should|might|maybe|wait|hold|careful\w*)\b/;
/** Prepovedi brez »ne« in »samo«: »cenik naj bo, kot je«, »roke stran od cenika«, »cenik je zaklenjen«, narečni »nej« in hrvaški »nemoj«. */
const PREPOVED_DRUGACE = /\b(?:nej|nemoj(?:te)?|prepovedan\w*|zaklenjen\w*|nedotakljiv\w*|tabu|roke\s+(?:stran|proc)|mi\s+(?:je|so)\s+svet[aeio]?|hands\s+off|off[\s-]limits)\b|(?:^|[,;.!?\n]\s*)(?:stran|proc)\s+od\b|\b(?:kot|kakor|kakrs\w+)\s+(?:je|so)\s*(?:$|[,;.!?\n])/;
/** Zaprti obliki za Linino novo mapo: ukaz »vprašaj me« brez »ne« in skripta kot predmet ukaza. */
const VPRASAJ_ME = /(?<!\b(?:ne|nikar|not|don'?t|never)\s)\b(?:(?:naj)?prej\s+(?:(?!ne\b)\w+\s+){0,3}vprasaj|vprasaj(?:te)?\s+me|me\s+(?:prej\s+)?vprasaj|ask\s+me)(?:te)?\b/;
const NAROCEN_PROGRAM = /(?<!n't\s|not\s)\b(?:(?:napisi|naredi|pripravi|ustvari|sestavi)(?:te)?|write|make|create)\s+(?:(?!(?:s|z|v|na|za|o|in|with|for|of|and)\b)\w+\s+){0,3}(?:skripto?|scripts?|program[es]?)\b/;
/**
 * Potrjen načrt, enkratni »Dovoli« in Turbo koraka ne spustijo, kadar besede naloge kaj prepovejo, zožijo ali hočejo vprašanje (»samo poglej«, »cenika ne
 * spreminjaj«, »prej me vprašaj«): tedaj odloči `odloci` ali lastnik. Prepoved velja tudi iz nedokazanega besedila (telefon, rutina), dovoljenje pa ne.
 * Česar oblike v kodi ne poznajo (»ni dovoljeno«, »šele po novem letu«), za korak v lastnikovih datotekah pove presoja (brezZadrzka: true = nič ni proti).
 * "presoja" = zadržek je izrekla ona ali pa ne vidi vsega: tedaj vpraša lastnika, `odloci` (vidi manj besedila) koraka ne sme odpreti.
 */
export async function zadrzano(root: string, s: Naloga, k: Klic, dom: string = homedir(), brezZadrzka: Presodi = async () => null): Promise<boolean | "presoja"> {
  const vir = await besedeNaloge(root, s), c = ciljiKoraka(k) ?? (k.ime in SHRANI_DELO ? [krajDela(k)] : null), sveza = vir.sveza ? kanonicno(vir.sveza) : null;
  // zagonska datoteka mora biti povedana sama (kot v smeZapis), mapa v naročilu zanjo ni dovolj
  const zagonska = !!c && [...c, ...(k.ime === "kopiraj_datoteke" ? [k.argumenti.ime, k.argumenti.viri].flat() : [])].some((p) => typeof p === "string" && ZAGONSKA.test(p));
  const surove = vir.besede?.length ? vir.besede : [vir.cilj], besede = surove.map((b) => b.replace(/^\u0000+/, ""));
  const vSvezi = !!sveza && c?.every((p) => typeof p === "string" && path.isAbsolute(p) && znotrajPoti(sveza, kanonicno(p), true)) === true;
  // oznaka brez besedila: sporočil je bilo preveč za shrambo, zato ne vemo, ali katero kaj prepove
  if (!vSvezi && besede.includes("")) return "presoja";
  if (vSvezi && zagonska) return true;
  const [{ dovoljene }, vpisane] = await Promise.all([zNarocilom(async () => vir, () => mejeNaloge(root, "pisi", dom)), vpisaneMape(root)]);
  const n = krajiNarocila(besede, { dovoljene, dom: kanonicno(dom), vpisane, najdene: vir.najdene, mapa: vir.mapa });
  // v Linini novi mapi in v njenem koledarju ni ničesar lastnikovega: ustavita samo ukaz »vprašaj me« in »počakaj« kot zadnje sporočilo. Osnutek naročene skripte nastane; vprašanje pride ob zagonu in jo pokaže
  const vse = besede.map((b) => fold(b).replace(/[’‘`´]/g, "'")), zadnje = vse.at(-1)!, osnutek = k.ime in PISE && /\.(?:py|sh|[cm]?js)$/i.test(String(c?.[0])) && vse.some((b) => NAROCEN_PROGRAM.test(b));
  if (vSvezi || k.ime === "ustvari_opomnik") return !n.svoje && (ZADRZEK.test(zadnje) || NI_TREBA.test(zadnje) || (!osnutek && vse.some((b) => VPRASAJ_ME.test(b))));
  // »ne nameščaj« ali »samo za preizkus« ob commitu ali gradnji (Linina delovna kopija) je o čem drugem: zožitev tam presodi model
  const trdo = zagonska || n.ustavi || !n.svoje || (c !== null && vse.some((b) => (!(k.ime in SHRANI_DELO) && zozeno(b, { samoUkaz: true })) || omejuje(b) || PREPOVED_DRUGACE.test(b)));
  // trda oblika presoje ne preskoči, kadar `odloci` ne bi videl vseh sporočil
  if (n.ustavi || c === null || (trdo && zaPresojo(surove).cela)) return trdo;
  // presoja sme tu korak samo ustaviti, zato vidi vse, kar je shranjeno (od sporočila nad 20.000 znakov krajca), tudi drugi odstavek in nedokazana sporočila. Dokazana presodi še posebej: nedokazano jih ne prekliče
  const korak = opisPosega(k, kanonicno(dom), s.ustvarjene), vidna = [surove.filter((b) => !b.startsWith(NEDOKAZANO)), surove].map(zaZadrzek);
  if (!korak || vidna.includes(null)) return "presoja";
  for (const vprasanje of new Set(vidna.filter((x) => x?.length).map((x) => vprasanjePresoje(x!, korak)))) {
    const kljuc = `zadrzek\n${root}\n${vprasanje}`, prosto = presojeno.get(kljuc) ?? (await brezZadrzka(vprasanje));
    if (prosto !== null) presojeno.set(kljuc, prosto);
    if (presojeno.size > 500) presojeno.clear();
    if (!(prosto ?? !vse.some((b) => NEJASNO.test(b)))) return "presoja";
  }
  return trdo;
}
/** Sporočila za vprašanje o zadržku, vsako tako, kot je shranjeno; null = skupaj jih je preveč za eno vprašanje. */
const zaZadrzek = (besede: readonly string[]): string[] | null => {
  const s = besede.map((b) => lastneBesede(b.replace(/^\u0000+/, "")).trim()).filter(Boolean);
  return s.reduce((n, b) => n + b.length, 0) > 30_000 ? null : s;
};
export type NarociloNaloge = {
  /** Kaj je pričakovano (za dnevnik naloge) ali null = velja običajno vprašanje. */
  dovoli(k: Klic, izidi: readonly Izid[], izgubaVrstic: boolean): string | null;
  /**
   * Ali korak teče brez vprašanja. Koda drži meje: samo povratna dejanja v krajih, ki jih je lastnik povedal, nič po izrecnem »ne« ali »prej me vprašaj«. Ali je
   * lastnik naročil prav ta korak, potrdi model v ločenem vprašanju (presoja-narocila.server.ts); razume tudi stavke, ki jih `dovoli` ne pozna. Linina nova mapa in
   * že potrjeno iskanje presoje ne rabita. Brez odgovora Lina vpraša.
   */
  odloci(k: Klic, izidi: readonly Izid[], izgubaVrstic: boolean, presodi: Presodi): Promise<string | null>;
  /** `odloci` presodi vse lastnikove besede; sicer mora pritrditi še zadrzano. */
  vidiVse: boolean;
  /** Izid tega koraka je iz vira, ki ga je lastnik povedal, ali pa je njegovo besedilo Linino (zavrnjen klic): ni podtaknjen. */
  pricakovan(x: Izid): boolean;
};
/** Sporočilo brez Lininih pripisov; izbrana pot je lastnikova. */
const lastneBesede = (b: string): string => b.replace(PRIPIS, "").replace(/\[Izbrana pot: ([^\n]+)\]/u, " v $1");
/** Edina možnost, ki na disku je; med več enako verjetnimi mapami Lina ne izbira. */
const edina = (poti: string[]): string[] => (poti.length === 1 ? poti.map(kanonicno) : []);
/** Navadna pot: brez nevidnih in krmilnih znakov ter brez imena, dolgega kot stavek (ime datoteke lahko izbere tujec). */
const OBICAJNA_POT = /^(?!.*[^/]{121})[^\p{C}\p{Zl}\p{Zp}]+$/u;
/**
 * Sporočila, ki jih vidi presoja: cela, če jih je skupaj do 12.000 znakov, sicer najnovejša do te meje z okrajšanim drugim odstavkom. vsa: vidi vsa, vsa so dokazano lastnikova in nobeno nima prilepljenega besedila (drugi
 * odstavek, pismo); samo tedaj sme dopolniti trdo pravilo, sicer ga le potrdi. cela: nobeno sporočilo ni izpuščeno ali okrajšano.
 */
function zaPresojo(besede: readonly string[], krajsaj = false): { sporocila: string[]; vsa: boolean; cela: boolean } {
  const sporocila: string[] = [];
  let cela = !besede.some((b) => b.startsWith(NEDOKAZANO)), [vsa, znakov] = [cela, 0];
  for (const b of [...besede].reverse()) {
    const [prvi, drugo] = razdeli(lastneBesede(b));
    vsa &&= !drugo.trim() && !PISMO.test(fold(prvi.slice(0, 200)));
    if (b.startsWith(NEDOKAZANO) || !prvi.trim()) continue;
    const kratko = krajsaj && drugo.length > 1500;
    cela &&= !kratko;
    const s = `${prvi}${kratko ? `${drugo.slice(0, 1500)} […]` : drugo}`.trim();
    if ((znakov += s.length) > 12_000) return krajsaj ? { sporocila, vsa: false, cela: false } : zaPresojo(besede, true);
    sporocila.unshift(s);
  }
  return { sporocila, vsa, cela };
}
const PO_RAZEN = /(?<![a-z])(?:razen|izvzemsi|z izjemo|except(?: for)?|excepting|excluding|apart from|other than)\s+([^.;:!?\n]*)|(?<=^|[,;.!?\n(]\s?|\s(?:[-–]|in|ter)\s)([^,.;:!?()\n]{1,60}) pa (?:tudi )?ne(?=\s?(?:[,;.!?)\n]|$|(?:in|ter|prosim|hvala)\b))|(?<=^|[,;.!?\n(]\s?|\s(?:[-–]|and)\s)(?:(?:but|just|and) )?not ([^,.;:!?()\n]{1,60})(?=[,.!)]|\n|$)/g;
/** Opomnik ima v lastnikovih besedah vsaj čas ali besedo o opominjanju; brez tega koraka ne odpre niti presoja. */
const omenjaOpomnik = (besede: readonly string[]): boolean =>
  besede.some((b) => /(?<![a-z])(?:opom|opoz|spom|s?pozab|koledar|zbud|budilk|alarm|remind|remember|forget|calendar|wake|alert)/.test(fold(b)) || casovniCleni(b).cl.some((c) => c.v !== "b" && c.v !== "loc"));
/** Spletni naslov, domena ali e-naslov v opomniku mora biti lastnikov: prebrano besedilo ga lahko podtakne. Presledki in velikost črk ne štejejo (»dr.Novak«). */
const strnjeno = (b: string): string => fold(b.normalize("NFKC")).replace(/[\s\p{Cf}]+/gu, "");
const tujNaslov = (besede: readonly string[], naslov: string): boolean =>
  naslov.normalize("NFKC").split(/\s+/).some((d) => /\/\/|\d(?:\.\d+){3}|[\p{L}\p{N}][^\p{L}\p{N}\s]*[.。][^\p{L}\p{N}\s]*\p{L}{2}/u.test(d) && !besede.some((b) => strnjeno(b).includes(strnjeno(d.replace(/^[("'»«„]+|[)"'»«“.,;:!?]+$/g, "")))));
/** Isto vprašanje v tem procesu dobi isti odgovor (deset popravkov ene datoteke je ena presoja). */
const presojeno = new Map<string, boolean>();
/** Naročilo naloge iz lastnikovih besed po vrsti; null = ni dokazano njegovih besed, zato vpraša vse kot prej. */
export async function narociloNaloge(root: string, s: Naloga, dom: string = homedir()): Promise<NarociloNaloge | null> {
  const vir = await besedeNaloge(root, s);
  const besede = vir.besede ?? [];
  if (!besede.length) return null;
  const [{ dovoljene }, vpisane, varuje] = await Promise.all([zNarocilom(async () => vir, () => mejeNaloge(root, "pisi", dom)), vpisaneMape(root), nacinZasebnega(root).then((n) => n !== "samodejno")]);
  // mapo naloge je lastnik potrdil z načrtom ali pa jo je Lina naredila prav zanjo
  const okolje: Okolje = { dovoljene, dom: kanonicno(dom), vpisane, najdene: vir.najdene, mapa: vir.mapa };
  const n = krajiNarocila(besede, okolje);
  const sveza = vir.sveza ? kanonicno(vir.sveza) : null;
  const vSvezi = (p: unknown): boolean => typeof p === "string" && path.isAbsolute(p) && !!sveza && znotrajPoti(sveza, kanonicno(p), true);
  /** Linina nova mapa je njena: tja sme pisati tudi po branju povedanih datotek (program ali skripta po podatkih). */
  const smeZapis = (p: string, izgubaVrstic = false): boolean => (n.svoje && vSvezi(p) && !ZAGONSKA.test(p)) || dovoljenZapis(n, p, s.ustvarjene, izgubaVrstic);
  /** Kraj, ki ga pove naročilo, najdena datoteka ali Linina nova mapa: vsebina je lastnikova naročena ali njena. */
  const nas = (p: unknown): boolean => typeof p === "string" && (omenjenKraj(n, p) || n.povedani.some((x) => znotrajPoti(x, kanonicno(p), true)) || (s.najdene ?? []).includes(kanonicno(p)) || vSvezi(p));
  const vsi = (x: unknown, je: (p: unknown) => boolean): boolean => x === undefined || (Array.isArray(x) && x.every(je));
  // vir kopije pove naročilo: s krajem, z iskanjem ali z besedo iz imena
  const imena = celaImena(besede), nocemo = n.viri.nocemo, vMapah = new Map<string, string[]>(), znane = new Map<string, boolean>();
  /** Ali ima kaj v mapi to besedo v imenu; vsaka mapa se prebere enkrat in vsaka beseda v njej poišče enkrat. */
  const vMapi = (m: string, w: string): boolean => {
    const kljuc = `${m}\n${w}`;
    if (!vMapah.has(m)) try { vMapah.set(m, [...new Set(readdirSync(m).flatMap(osnovaImena))]); } catch { vMapah.set(m, []); }
    if (!znane.has(kljuc)) znane.set(kljuc, jeMed(vMapah.get(m)!, w));
    return znane.get(kljuc)!;
  };
  /** Besede zunaj celih imen: »Račun maj 2025.pdf« pove eno datoteko, ne vseh računov. */
  const povedane = new Set(imena.ostalo.flatMap(razrezi));
  const vrste = new Map<string, RegExp | null>();
  const vrsta = (w: string): RegExp | null => { if (!vrste.has(w)) vrste.set(w, vrstaBesede(w)); return vrste.get(w)!; };
  /** »razen slik«: slika ali datoteka, za katero ne vemo, ali je slika. */
  const drugeVrste = (w: string, p: string): boolean => vrsta(w) !== null && (vrsta(w)!.test(p) || !ZNANA_VRSTA.test(p));
  const izjeme = nocemo.length > 0 || n.izvzeti.length > 0;
  /** vSvojo: v Linino novo mapo sme tudi datoteka, ki jo naročilo pove, ne da bi jo dalo kopirati (»naredi tabelo iz ~/x/cenik.csv«). */
  const povedanVir = (pot: string, vSvojo = false): boolean => {
    if (!path.isAbsolute(pot)) return false;
    const p = kanonicno(pot), beseda = besedaO(n, p), mape = n.viri.mape.filter((m) => znotrajPoti(m.pot, p, true));
    if (beseda !== null) return beseda;
    // »račune iz ~/x«: datoteka z besedo v imenu ali v podmapi s tem imenom
    const podmape = [...new Set([path.basename(path.dirname(p)), ...mape.flatMap((m) => path.relative(m.pot, path.dirname(p)).split(path.sep))])];
    const deli = [p, ...podmape].flatMap(osnovaImena), obNjem = [path.dirname(p), ...mape.map((m) => m.pot)];
    const v = (m?: readonly string[]): boolean => !m?.length || m.some((x) => znotrajPoti(x, p, true)), celoIme = imaIme(besede, imena.cela, p);
    /** Omemba govori o tej datoteki: z besedo iz imena, vrsto (»slike«), imenom ali potjo; mapa, iz katere naročilo kopira, ne govori o posamezni datoteki. */
    const oNjej = ({ kaj, beseda, sme, v: iz }: Omemba): boolean => !beseda ? (path.isAbsolute(kaj) ? (sme ? kaj === p : znotrajPoti(kaj, p, true) && !n.viri.mape.some((m) => znotrajPoti(kaj, m.pot, true))) : kaj === imeP(p) && (!sme || v(iz)))
      : sme ? !SPLOSNO.test(kaj) && (celoIme || povedane.has(kaj)) && v(iz) && (jeMed(mape.length ? deli : osnovaImena(p), kaj) || (mape.length > 0 && vrsta(kaj)?.test(p) === true)) : jeMed(deli, kaj) || (!kaj.startsWith("dokument") && drugeVrste(kaj, p));
    const omenjena = n.viri.omembe.reduce<boolean | null>((sme, x) => (x.sme !== null && x.sme !== sme && oNjej(x) ? x.sme : sme), null);
    if (omenjena === false) return false;
    if (vSvojo && (celoIme || n.omenjeni.some((k) => (k.ime ? vKraju(k, p) : k.pot === p)))) return true;
    const poImenu = omenjena === true || ((s.najdene ?? []).includes(p) && v(n.viri.od));
    return (poImenu || mape.some((m) => (!m.vrsta || m.vrsta.test(p)) && !(m.opisano && izjeme))) && !n.viri.morda.some((w) => jeMed(deli, w))
      // »pisem pa ne«: datoteka s tako besedo v imenu ni vir; izjeme, ki ne ustreza nobenemu imenu ob njej (»neplačanih pa ne«), ne znamo pripisati, zato velja za vse
      && !nocemo.some((w) => jeMed(deli, w) || drugeVrste(w, p) || (!(poImenu && OSTALE.test(w)) && !vrsta(w) && !obNjem.some((m) => vMapi(m, w))));
  };
  /** »razen cv in računov«, »…, cv pa ne«: datoteka ali podmapa s to besedo v imenu, če je lastnik ni povedal s potjo ali pozneje s celim imenom, ostane zaprta, tudi kadar presoja reče »da«. Druge oblike (»brez cv-ja ne morem«, »cv naj ne umanjka«) razume samo presoja. */
  const poRazen = nocemo.map((w) => ({ w, kje: besede.reduce((prej, b, i) => ([...fold(b).matchAll(PO_RAZEN)].some((m) => razrezi((m[1] ?? m[2] ?? m[3])!).includes(w)) ? i : prej), -1) })).filter((x) => x.kje >= 0).map(({ w, kje }) => ({ w, pozneje: besede.slice(kje + 1), cela: celaImena(besede.slice(kje + 1)).cela }));
  const poBesediIzvzeta = (p: string): boolean => {
    if (!poRazen.length || n.povedani.includes(p)) return false;
    const kraj = [...n.povedani, ...n.viri.mape.map((m) => m.pot)].filter((m) => znotrajPoti(m, p, false)).sort((a, b) => b.length - a.length)[0];
    const deli = (kraj ? path.relative(kraj, p) : path.basename(p)).split(path.sep).flatMap(osnovaImena);
    // »vseeno kopiraj tudi cv.pdf«: poznejše sporočilo z imenom datoteke izjemo prekliče
    return poRazen.some(({ w, pozneje, cela }) => (jeMed(deli, w) || vrsta(w)?.test(p) === true) && !imaIme(pozneje, cela, p));
  };
  const vZanko = zaPresojo(besede);
  const lepa = (p: string): string => (znotrajPoti(okolje.dom, p, false) ? `~/${path.relative(okolje.dom, p)}` : p) + (existsSync(p) && statSync(p).isDirectory() ? "/" : "");
  /** Pot v kraju, ki ga je lastnik povedal, ali datoteka, najdena po njegovem naročilu; kraj koraka, ki ga pozna trdo pravilo (kaj), je že presojen. */
  const vPovedanem = (kaj: string | null, x: unknown, sam = false, mapa = false): string | null => {
    if (typeof x !== "string" || !path.isAbsolute(x) || !OBICAJNA_POT.test(x)) return null;
    // premakne se povezava, ne njen cilj
    const p = sam ? path.join(kanonicno(path.dirname(x)), path.basename(x)) : kanonicno(x);
    if (!mapa && poBesediIzvzeta(p)) return null;
    return kaj || (([...n.povedani, ...(s.najdene ?? [])].some((x) => znotrajPoti(x, p, true)) || omenjenKraj(n, p)) && !izvzeta(n, p) && !(imaIzvzeto(n, p) && !mapa) && !ZAGONSKA.test(p) && !SKRITA.test(p)) ? p : null;
  };
  /** Linina nova mapa, iskanje, ki ga je lastnik potrdil, ter njen koledar in zaslon: trdo pravilo zadošča. */
  const brezPresoje = ({ ime, argumenti: a }: Klic): boolean => {
    if (SPLETNA.has(ime)) return vir.iskanja.length > 0;
    const cilji = ciljiKoraka({ ime, argumenti: a });
    return cilji ? cilji.every(vSvezi) : ime === "ustvari_opomnik" || ime === "vklopi_linin_zaslon";
  };
  /** Vprašanja o koraku, od širšega k ožjemu (en »da« zadošča); prazno = korak je zunaj mej. */
  const korakiPresoje = (k: Klic, kaj: string | null, izidi: readonly Izid[], izgubaVrstic: boolean): KorakPresoje[] => {
    const a = k.argumenti, cele = (x: unknown, pot: (y: unknown) => string | null): string[] | null => {
      const p = Array.isArray(x) ? x.map(pot) : [];
      return p.length > 0 && p.length <= 100 && p.every((y) => y !== null) ? (p as string[]) : null;
    };
    if (k.ime === "kopiraj_datoteke") {
      const v = vPovedanem(kaj, a.mapa, false, true), viri = cele(a.viri, (x) => vPovedanem(kaj, x));
      return v && viri && (a.ime === undefined || vPovedanem(kaj, path.join(v, String(a.ime)))) ? [{ dejanje: "kopija", datoteke: viri.map(lepa), v: lepa(v), ...(a.ime === undefined ? {} : { ime: String(a.ime) }) }] : [];
    }
    if (k.ime === "premakni_datoteke") {
      type Par = { iz?: unknown; v?: unknown } | null;
      const iz = cele(a.premiki, (x) => vPovedanem(kaj, (x as Par)?.iz, true)), v = cele(a.premiki, (x) => vPovedanem(kaj, (x as Par)?.v));
      if (n.brezPremika || !iz || !v) return [];
      const mapa = path.dirname(v[0]!);
      return [v.every((p, i) => path.dirname(p) === mapa && path.basename(p) === path.basename(iz[i]!)) ? { dejanje: "premik", datoteke: iz.map(lepa), v: lepa(mapa) } : { dejanje: "prestavitev", pari: iz.map((p, i) => [lepa(p), lepa(v[i]!)] as const) }];
    }
    if (kaj && k.ime === "pozeni_skripto") return [{ dejanje: "skripta", pot: lepa(String(a.pot)), kraji: [...((a.spreminja as string[]) ?? []), ...((a.ustvarja as string[]) ?? [])].map(lepa) }];
    if (kaj && k.ime === "zazeni_preizkuse") return [{ dejanje: "preizkusi", mapa: lepa(String(a.mapa)) }];
    if (k.ime in PISE) {
      const p = vPovedanem(kaj, potZapisa(k));
      // izguba vrstic je pričakovana samo pri naročilu, ki ga trdo pravilo prebere kot »popravi«
      if (!p || (izgubaVrstic && !kaj)) return [];
      const nova = !existsSync(p) || (s.ustvarjene ?? []).includes(p);
      // naročilo brez izjem in s celo mapo (»popravi program v ~/x«): eno vprašanje za mapo, ne za vsako datoteko; »popravi pismo v ~/x« govori o datoteki
      const cela = kaj && !besede.some((b) => ZOZI.test(fold(b))) ? n.kraji.find((x) => !x.ime && x.pot !== p && vKraju(x, p))?.pot : undefined;
      const mapa = cela && !besede.some((b) => razrezi(b).some((w) => vMapi(cela, w))) ? cela : undefined;
      return [...(mapa ? [{ dejanje: nova ? "nove" : "spremembe", mapa: lepa(mapa) } as const] : []), { dejanje: nova ? "nova" : "sprememba", datoteka: lepa(p) }];
    }
    if (k.ime === "ustvari_opomnik") return !omenjaOpomnik(besede) ? [] : [{ dejanje: "opomnik", vrsta: String(a.vrsta), naslov: String(a.naslov), cas: String(a.cas) }];
    if (k.ime === "vklopi_linin_zaslon") return [{ dejanje: "zaslon" }];
    const vsebina = PO_NASLOVU.has(k.ime) ? String(a.naslov ?? "") : vsebinaKlica(k);
    return kaj || (SPLETNA.has(k.ime) && pricakujeOrodje(["poišči na spletu", ...besede], k.ime) && smeVSplet(k, izidi)) ? [{ dejanje: k.ime === "ustvari_sliko" ? "slika" : PO_NASLOVU.has(k.ime) ? "stran" : "splet", vsebina }] : [];
  };
  /** Naslov je dobesedno iz naročila ali z zadetkov iskanja; druga vsebina, ki gre v splet, je po branju datotek omejena. */
  const smeVSplet = (k: Klic, izidi: readonly Izid[]): boolean => {
    const viri = () => [...besede.filter((b) => !b.startsWith(NEDOKAZANO)).map((b) => b.replace(IZVZET_NASLOV, " ")), ...izidi.flatMap((x) => (SPLETNA.has(x.klic.ime) && !PO_NASLOVU.has(x.klic.ime) && typeof x.izid.rezultat === "string" ? [x.izid.rezultat] : []))];
    // opis slike gre ponudniku: po branju datotek velja zanj isto kot za poizvedbo
    const vSplet = SPLETNA.has(k.ime) || (k.ime === "ustvari_sliko" && izidi.some((x) => !SPLETNA.has(x.klic.ime) && !(x.klic.ime in PISE) && !x.izid.napaka));
    return PO_NASLOVU.has(k.ime) ? viri().some((b) => vsebujeNaslov(b, String(k.argumenti.naslov ?? ""))) : !vSplet || varnaPoizvedba(k, besede, vir.iskanja, izidi, varuje);
  };
  const narocilo: NarociloNaloge = {
    vidiVse: vZanko.cela,
    async odloci(k, izidi, izgubaVrstic, presodi) {
      if (k.ime === "ustvari_opomnik" && tujNaslov(besede, String(k.argumenti.naslov))) return null;
      const kaj = narocilo.dovoli(k, izidi, izgubaVrstic);
      if (kaj && brezPresoje(k)) return kaj;
      for (const korak of n.ustavi || !(kaj || vZanko.vsa) || !vZanko.sporocila.length ? [] : korakiPresoje(k, kaj, izidi, izgubaVrstic)) {
        const vprasanje = vprasanjePresoje(vZanko.sporocila, korak), kljuc = `${root}\n${vprasanje}`;
        const da = presojeno.get(kljuc) ?? (await presodi(vprasanje));
        if (da !== null) presojeno.set(kljuc, da);
        if (presojeno.size > 500) presojeno.clear();
        if (da) return kaj ?? `${opisKoraka(korak)} (razumljeno iz naročila)`;
      }
      return null;
    },
    dovoli(k, izidi, izgubaVrstic) {
      const pot = potZapisa(k);
      if (pot !== null) return smeZapis(pot, izgubaVrstic) ? `zapis v ${pot}` : null;
      if (k.ime === "premakni_datoteke") {
        const p = k.argumenti.premiki;
        return Array.isArray(p) && p.length > 0 && p.every((x) => typeof x?.iz === "string" && typeof x?.v === "string" && dovoljenPremik(n, x.iz, x.v)) ? `premik (${p.length})` : null;
      }
      if (k.ime === "pozeni_skripto") {
        const { pot: skripta, spreminja = [], ustvarja = [], skrajsa } = k.argumenti;
        const nizi = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === "string");
        if (typeof skripta !== "string" || !path.isAbsolute(skripta) || !nizi(spreminja) || !nizi(ustvarja) || skrajsa === true) return null;
        const linina = (s.ustvarjene ?? []).includes(kanonicno(skripta)) || vSvezi(skripta);
        return dovoljenaSkripta(n, { pot: skripta, spreminja, ustvarja }, linina) ? `skripta ${path.basename(skripta)}` : null;
      }
      if (k.ime === "kopiraj_datoteke") {
        const { viri, mapa, ime } = k.argumenti;
        return Array.isArray(viri) && typeof mapa === "string" && viri.every((vir) => {
          if (!povedanVir(String(vir), vSvezi(mapa))) return false;
          const v = ciljKopije(String(vir), path.normalize(mapa), ime === undefined ? null : String(ime));
          let st = 1;
          while (existsSync(stevilka(v, st))) st++; // zasedenega imena orodje ne prepiše
          return smeZapis(v) || smeZapis(stevilka(v, st));
        }) ? `kopija v ${mapa}` : null;
      }
      // preizkusi tečejo v peskovniku brez omrežja; v Linini novi mapi so del naročila, v lastnikovi samo, kadar jih naroči
      if (k.ime === "zazeni_preizkuse") return (n.svoje && vSvezi(k.argumenti.mapa)) || (nas(k.argumenti.mapa) && pricakujeOrodje(besede, k.ime)) ? "preizkusi" : null;
      if (!pricakujeOrodje(besede, k.ime) && !(vir.iskanja.length && SPLETNA.has(k.ime))) return null;
      return smeVSplet(k, izidi) ? k.ime : null;
    },
    pricakovan({ klic: k, izid }) {
      if (izid.brezPodatkov) return true;
      // izid ima samo poti iz klica; nepovedana datoteka, ki jo Lina prenese v svojo ali povedano mapo, pa tam ni njena
      if (k.ime === "kopiraj_datoteke") return vsi(k.argumenti.viri, (p) => nas(p) || povedanVir(String(p)));
      if (k.ime === "premakni_datoteke") return vsi(k.argumenti.premiki, (x) => nas((x as { iz?: unknown } | null)?.iz));
      // iskanje vrne imena, ki jih je lastnik naročil poiskati
      if (k.ime === "poisci_datoteko") return lastnikovoIme(besede, String(k.argumenti.ime));
      if (k.ime === "pozeni_skripto") return vsi(k.argumenti.bere, nas) && vsi(k.argumenti.spreminja, nas);
      const pot = k.argumenti[BERE[k.ime] ?? PISE[k.ime] ?? ""];
      if (typeof pot === "string") {
        const cela = pot.startsWith("~/") ? path.join(okolje.dom, pot.slice(2)) : pot;
        // seznam mape, v kateri je povedana datoteka, da samo imena okoli nje; klic zunaj dovoljenih krajev je bil zavrnjen, prebral ni ničesar
        return nas(cela) || (k.ime === "seznam_mape" && n.povedani.some((p) => jeDatoteka(p) && path.dirname(p) === kanonicno(cela))) || (izid.napaka === true && !dovoljene.some((d) => znotrajPoti(d, kanonicno(cela), true)));
      }
      return SPLETNA.has(k.ime) && (vir.iskanja.length > 0 || pricakujeOrodje(besede, k.ime) || pricakujeOrodje(besede, "isci_splet"));
    },
  };
  return narocilo;
}
/** Linin zaslon: naročilo zanke (cilj in dopolnila) so lastnikove besede. omejeno: naročilo kaj prepove ali hoče vprašanje, zato vpraša vse; zapis: datoteko spreminja. */
export type DovoljenjeZaslona = { omejeno: boolean; zapis: (pot: string) => boolean; /** Datoteka s strani sme pod tem imenom v povedano mapo; brez tega vpraša. */ prenos?: (pot: string) => boolean };
/** Dokument, slika ali posnetek z običajnim imenom. Program, spletna stran, skrita datoteka in nevidni znaki v imenu vprašajo. */
const PRENESLJIVA = /^[^.\p{Cc}\p{Cf}][^\p{Cc}\p{Cf}]*\.(?:pdf|docx?|odt|rtf|txt|csv|xlsx?|ods|pptx?|odp|epub|jpe?g|png|gif|webp|heic|bmp|tiff?|mp3|wav|mp4|ics)$/iu;
export const obicajniPrenos = (pot: string): boolean => PRENESLJIVA.test(path.basename(pot));
export async function dovoljenjeZaslona(root: string, narocilo: readonly string[], dom: string = homedir()): Promise<DovoljenjeZaslona> {
  const [meje, vpisane] = await Promise.all([zNarocilom(async () => ({ besede: narocilo }), () => mejeNaloge(root, "pisi", dom)), vpisaneMape(root)]);
  const o: Okolje = { dovoljene: meje.dovoljene, dom: kanonicno(dom), vpisane };
  const n = krajiNarocila(narocilo, o);
  // »shrani racun.pdf v ~/x«: datoteke z drugim imenom stran ne more podtakniti; drug dokument iz naročila, ki že obstaja, ni ime prenosa
  const imena = [...n.omenjeni.map((k) => (k.ime ? path.join(k.pot, k.ime) : k.pot)).filter((p) => jeDatoteka(p) && !existsSync(p)).map(imeP), ...n.viri.beseda.flatMap((x) => (x.sme && !path.isAbsolute(x.kaj) ? [x.kaj] : []))].filter((i) => !n.viri.beseda.some((x) => !x.sme && x.kaj === i));
  // datoteko, povedano samo z imenom, najde zanka; da je edina, dokaže sama (enolicnoIme)
  const zapis = (pot: string): boolean => !meje.prepovedane.some((x) => znotrajPoti(x, kanonicno(pot), true)) && dovoljenZapis(krajiNarocila(narocilo, { ...o, najdene: [kanonicno(pot)] }), pot);
  return {
    omejeno: narocilo.some((s) => { const r = izSporocila(s, o); return r.omejeno || r.preklic; }),
    zapis,
    prenos: (pot) => obicajniPrenos(pot) && zapis(pot) && (besedaO(n, kanonicno(pot)) ?? (imena.length ? imena.includes(imeP(pot)) : !n.viri.nocemo.length)),
  };
}
/** Naročilo ali vprašanje je o datoteki ali mapi na računalniku: to je delo z orodji, ne pogovor. */
export const jeDeloZDatotekami = (besedilo: string, o: Okolje): boolean => izSporocila(besedilo, o).delo;
export async function jeDeloZDatotekamiZa(root: string, besedilo: string, dom: string = homedir()): Promise<boolean> {
  const [{ dovoljene }, vpisane] = await Promise.all([mejeOrodijOrkestratorja(root, { dom }), vpisaneMape(root)]);
  return jeDeloZDatotekami(besedilo, { dovoljene, dom: kanonicno(dom), vpisane });
}
/**
 * Ali je sporočilo, v katerem trdo pravilo naročila ne pozna, naročilo za delo z orodji (»tole mi vrzi iz dokumentov med slike«). null: ni vprašano, ker sporočilo
 * ne pove mape, datoteke (kaj = "kraj") ali spleta (tudi »pogugli …« in »kje lahko gledam Dune«); "model": nalogo je predlagal že model v pogovoru. Brez jasnega »da« ostane pogovor. Dovoljenja za noben korak s tem ni: vsakega presodi odloci.
 */
export async function jePogovornoNarocilo(root: string, besedilo: string, kaj: "kraj" | "splet" | "model", model: Parameters<typeof presojevalec>[0], signal: AbortSignal, dom: string = homedir()): Promise<boolean | null> {
  const { sporocila, vsa } = zaPresojo([besedilo]);
  if (!vsa) return null;
  const pove = async (): Promise<boolean> => {
    if (kaj === "model") return true;
    if (kaj === "splet") return SPLET.test(fold(besedilo)) || OMEMBA_SPLETA.test(fold(besedilo)) || /\b(?:po|z|s)?(?:gugl|googl)/.test(fold(besedilo)) || beSplet(besedilo);
    const [{ dovoljene }, vpisane] = await Promise.all([mejeOrodijOrkestratorja(root, { dom }), vpisaneMape(root)]);
    return besedilo.search(IME_DATOTEKE) >= 0 || izSporocila(besedilo, { dovoljene, dom: kanonicno(dom), vpisane }).povedani.length > 0;
  };
  return (await pove()) ? predZagonom(model, signal, sporocila, { dejanje: "naloga" }) : null;
}
/** Presoja, preden naloga nastane: porabe še ni komu pripisati in nič še ni prebrano. */
const predZagonom = async (model: Parameters<typeof presojevalec>[0], signal: AbortSignal, sporocila: readonly string[], k: KorakPresoje): Promise<boolean> =>
  (await presojevalec(model, signal, { poraba: { vhod: 0, izhod: 0, klici: 0, ocenjeno: false }, casMs: 0 }, false)(vprasanjePresoje(sporocila, k))) === true;
/**
 * »kopiraj pismo.txt v ~/Slike asap«: beseda za mapo bi lahko bila del njenega imena, zato bi Lina vprašala. Kadar je na disku ena sama, ki pride v poštev, lahko to
 * potrdi presoja; naročilo se vrne z mapami v narekovajih, kot jih Lina predlaga v vprašanju. null = vprašanje ostane.
 */
export async function jasenCilj(root: string, cilj: string, besede: readonly string[], model: Parameters<typeof presojevalec>[0], signal: AbortSignal, dom: string = homedir()): Promise<string | null> {
  const { sporocila, vsa } = zaPresojo(besede);
  if (!vsa || !sporocila.length) return null;
  const [{ dovoljene }, vpisane] = await Promise.all([zNarocilom(async () => ({ besede }), () => mejeNaloge(root, "mape", dom)), vpisaneMape(root)]);
  const nov = zNarekovaji(cilj, dovoljene, dom, vpisane);
  return nov && (await predZagonom(model, signal, sporocila, { dejanje: "mapa", mape: nov.mape.map((m) => (znotrajPoti(dom, m, false) ? `~/${path.relative(dom, m)}/` : `${m}/`)) })) ? nov.cilj : null;
}
/** Delovno mapo je lastnik povedal sam (s potjo ali po imenu), zato je z naročilom že potrjena. null: ene delovne mape ni (»premakni slike iz Prenosov v Slike«), kraje pa je povedal. */
export async function mapaJePovedana(root: string, besede: readonly string[], mapa: string | null, dom: string = homedir()): Promise<boolean> {
  const [{ dovoljene }, vpisane] = await Promise.all([mejeNaloge(root, "beri", dom), vpisaneMape(root)]);
  const m = mapa && kanonicno(mapa);
  return krajiNarocila(besede, { dovoljene, dom: kanonicno(dom), vpisane }).omenjeni.some((k) => !m || k.pot === m || (jeDatoteka(k.pot) && path.dirname(k.pot) === m));
}
