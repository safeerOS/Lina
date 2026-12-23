/**
 * Besede za ponavljanje.ts: male crke, brez stresic. Locene od pravil, da se seznam dopolni brez posega v razclenitev.
 * Seznam ni potreben, da Lina ponavljanje opazi (to naredi slovnica casa); pove le, ali je stavek ukaz ali pripoved. Neznana beseda = vprasanje.
 */
const mnozica = (...v: string[]): ReadonlySet<string> => new Set(v.join(" ").trim().split(/\s+/));
const poVrsti = (v: string, od = 1): Record<string, number> => Object.fromEntries(v.split(" ").map((b, i) => [b, i + od]));

export type Del = "zjutraj" | "dopoldne" | "popoldne" | "zvecer" | "ponoci";
export type Enota = "min" | "ura" | "dan" | "teden" | "dalje";

/** Glavni stevniki (sl, en). */
export const STEVILA: Readonly<Record<string, number>> = {
  ...poVrsti("en dva tri stiri pet sest sedem osem devet deset enajst dvanajst trinajst stirinajst petnajst sestnajst sedemnajst osemnajst devetnajst dvajset enaindvajset dvaindvajset triindvajset"),
  ena: 1, eno: 1, dve: 2, trije: 3, stirje: 4, petindvajset: 25, trideset: 30, petintrideset: 35, stirideset: 40, petinstirideset: 45, petdeset: 50, petinpetdeset: 55, sestdeset: 60, devetdeset: 90, sto: 100,
  ...poVrsti("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty"),
  thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90,
};
/** Oblike, ki povedo uro: mestnik (»osmih«) in vrstilni stevnik (»osmi uri«, »do osme ure«). */
export const URE: Readonly<Record<string, number>> = {
  eni: 1, enih: 1, dveh: 2, treh: 3, stirih: 4,
  ...Object.fromEntries(
    Object.entries(poVrsti("prv drug tretj cetrt pet sest sedm osm devet deset enajst dvanajst trinajst stirinajst petnajst sestnajst sedemnajst osemnajst devetnajst dvajset enaindvajset dvaindvajset triindvajset"))
      .flatMap(([deblo, n]) => [...(n >= 5 ? [[`${deblo}ih`, n]] : []), ...["a", "e", "i", "o"].map((k) => [deblo + k, n])]),
  ),
};
/** Minute pred uro ali po njej: »ob pet do osmih«, »ten past nine« (mestnik »ob petih do osmih« je obdobje). */
export const MINUTE_OB_URI: Readonly<Record<string, number>> = { pet: 5, deset: 10, petnajst: 15, dvajset: 20, five: 5, ten: 10, fifteen: 15, twenty: 20 };
export const DELI: Readonly<Record<string, Del>> = {
  zjutraj: "zjutraj", zjutra: "zjutraj", zjutrej: "zjutraj", dopoldne: "dopoldne", dopoldan: "dopoldne", popoldne: "popoldne", popoldan: "popoldne", zvecer: "zvecer", ponoci: "ponoci",
  morning: "zjutraj", afternoon: "popoldne", evening: "zvecer", night: "ponoci", tonight: "zvecer",
};
/** »vsako jutro«, »ob vecerih«, »every morning«. */
export const DELI_PONAVLJANJA: Readonly<Record<string, Del>> = {
  jutro: "zjutraj", jutra: "zjutraj", vecera: "zvecer", popoldneva: "popoldne", dopoldneva: "dopoldne", noci: "ponoci", jutrih: "zjutraj", dopoldne: "dopoldne", dopoldan: "dopoldne", popoldne: "popoldne", popoldan: "popoldne", popoldnevih: "popoldne",
  vecer: "zvecer", vecerih: "zvecer", noc: "ponoci", noceh: "ponoci", morning: "zjutraj", mornings: "zjutraj", afternoon: "popoldne", afternoons: "popoldne",
  evening: "zvecer", evenings: "zvecer", night: "ponoci", nights: "ponoci",
};
export const ENOTE: Readonly<Record<string, Enota>> = Object.fromEntries((
  [["min", "min mins minut minuta minuti minute minuto minutah minutes minutka minutko minutke minutki minutk"], ["ura", "h ura uro uri ure ur urah hour hours hr hrs urica urico urice urici uric urca urco urce urci urc"], ["dan", "dan dni dneva dneve dnevi dneh dnevih day days"],
    ["teden", "teden tedna tedne tedni tednov week weeks"],
    ["dalje", "mesec meseca mesece mesecev meseci month months leto leta let year years zimo zima pomlad poletje jesen pocitnice bozic winter summer spring autumn sekundo sekund sekunde seconds cetrtletje kvartal polletje semester vikend vikenda weekend praznik holiday trimester"]] as const
).flatMap(([e, v]) => v.split(" ").map((b) => [b, e])));
/** Prislovi ponavljanja: »dnevno preveri« je ponavljanje, »dnevno poročilo« ne (odloci naslednja beseda). */
export const PRISLOVI: Readonly<Record<string, "dan" | "teden" | "ura" | "neznano">> = {
  dnevno: "dan", vsakodnevno: "dan", vsakdan: "dan", daily: "dan", everyday: "dan", tedensko: "teden", weekly: "teden", hourly: "ura",
  ...Object.fromEntries("mesecno letno kvartalno urno redno stalno nenehno neprestano neprekinjeno konstantno periodicno rutinsko obcasno pogosto monthly yearly annually quarterly nightly biweekly fortnightly nonstop non-stop pogosteje regularly constantly continuously periodically ciklicno kontinuirano nepretrgano nepretrgoma repeatedly routinely occasionally frequently often half-hourly".split(" ").map((b) => [b, "neznano" as const])),
};
export const MESECI = mnozica("januar januarja januarju februar februarja februarju marec marca marcu april aprila aprilu maj maju junij junija juniju julij julija juliju avgust avgusta avgustu september septembra septembru oktober oktobra oktobru november novembra novembru december decembra decembru january february march april may june july august september october november december");
/** »vsako torkovo jutro«: pridevnik dneva z delom dneva. */
export const PRIDEVNIKI_DNI: ReadonlyArray<[RegExp, number]> = [[/^nedeljsk/, 0], [/^ponedeljkov/, 1], [/^torkov/, 2], [/^sredin/, 3], [/^cetrtkov/, 4], [/^petkov/, 5], [/^sobotn/, 6]];
/** Kratice dni samo ob »vsak«, »ob«, »on« in v razponu (»pon-pet«): same zase so drugi pomeni (pet = 5, sun, wed). */
export const KRATICE_DNI: Readonly<Record<string, number>> = { pon: 1, tor: 2, sre: 3, cet: 4, pet: 5, sob: 6, ned: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6, sun: 0 };
/** Dogodek pred uro: »preveri vlak ob 15.20« je lahko ura vlaka. */
export const DOGODKI = /^(?:sestan|vlak|avtobus|bus$|let$|polet|film|oddaj|tekm|termin|predavanj|trening|kosil|klic|dogod|koncert|odhod|prihod|vadb|sej[aeio]|izpit|zmenek|obisk|meeting|train|flight|call|appointment|show$|game|match|movie|lunch|dinner|class|lesson|event|session|standup)/;
/** Dogodek za »ob vsakem ...«, »on every ...«: ponavljanje po dogodku, ki ga urnik ne zmore. */
export const DOGODKI_EN = /^(?:login|startup|start|boot|commit|push|change|save|update|launch|shutdown)$/;
/** »ob prijavi«, »ob zagonu računalnika«, »on login«: ponavljanje po dogodku tudi brez »vsak«; za napako ali obvestilom (»popravi napako ob zagonu«) je lastnost. */
export const OB_DOGODKU = /^(?:(?:prijav|odjav|spremem?b)(?:i|ah)$|(?:zagon|vklop|izklop|priklop|odklop|odklep|zaklep|prihod|odhod|prejem)(?:u|ih)$|prebujanju$|poln(?:i|ih)$|login$|logon$|logout$|startup$|boot$|shutdown$|launch$|wakeup$|unlock$)/;
export const OB_DOGODKU_LASTNOST = /^(?:napak|tezav|sesut|zastoj|zamrz|obvestil|sporocilo$|opozoril|zvok|hrup|okn|zaslon|animacij|piskanj|logotip|pozdrav|errors?$|crash|bugs?$|issues?$|problems?$|delay|messages?$|notifications?$|warnings?$|sounds?$|noise|splash|screen|logo$)/;
/** Samostalnik, ki je za »vsak« cas, a ga urnik ne zmore (»vsako izmeno«, »every shift«); drugi samostalniki so stvari ali jih razresi zgradba stavka. */
export const CAS_ZA_VSAK = /^(?:izmen|smen[aeo]$|siht|turnus|odmor|trimesec|tromesec|dekad|desetlet|stolet|sekund|trenut|hip$|kvatr|lun[aeo]$|pavz|shift|break$|fortnight|decade|sunrise|sunset|dawn$|dusk$|moment|second$|term$|payday|birthday|harvest)/;
/** »preveri vsak račun«, »vsako sliko obreži«: znane stvari, ob katerih »vsak« ni cas. */
export const ZNANE_STVARI = /^(?:racun|faktur|datotek|dokument|map[aeo]$|slik|fotograf|posnet|sporocil|mail|epost|klic|stran$|strani$|vrstic|stolp|celic|tabel|odstav|poglavj|stavek|stavk|besed|napak|nalog|opravil|projekt|program|aplikacij|streznik|naprav|racunalnik|telefon|strank|kupc|kupec|clan|sodelav|zaposlen|uporabnik|oseb|izdel|narocil|ponudb|predlog|povezav|zavih|okn|knjig|pesem|pesmi|film|video|skladb|recept|novic|seznam|zapis|vnos|polj[eau]|gumb|funkcij|test|modul|paket|razlicic|podat|vprasanj|odgovor|korak|tock|sob[aeo]$|luc$|nacin|primer|slucaj|cast$|invoice|file|document|folder|photo|picture|image|message|e?mail|call|page|row|column|cell|table|paragraph|chapter|sentence|word|error|bug|mistake|typo|task|project|app|server|device|computer|phone|customer|client|user|member|employee|person|product|order|offer|link|tab$|window|book|song|recipe|article|item|entry|field|button|function|package|version|question|answer|step|point|room|light|line|record|receipt|ticket|contact|name|number|one$|of$|other$|single$|guest|opportunity)/;
/** »vsak nov mail«, »every incoming order«: kar sele pride, je ponavljanje ob dogodku, ne obstojeca stvar. */
export const NOVO = /^(?:nov(?:a|o|e|i|ega|emu|em|im)?|(?:prejet|dohodn|vhodn|prihajajoc|prispel|neuspel|neuspesn)\p{L}*|new|newly|incoming|inbound|received|failed)$/u;
/** Dogodek za »pri vsakem ...«, »with every ...«. */
export const DOGODEK_VSAK = /^(?:zagon|prijav|odjav|spremem?b|zaustavit|izklop|vklop|priklop|odklop|odklep|zaklep|klic|obisk|nakup|placil|prihod|odhod|prejem|posodobit|objav|commit|push|log[io]n|logout|startup|boot|change|deploy|build|release|update|visit|purchase|payment|call|launch|shutdown)/;
/** Kar prihaja samo: »obvesti me o vsakem klicu«, »zabeleži vsako prijavo«; »opozori me na vsako napako v besedilu« je en pregled. */
export const PRIHAJA = /^(?:klic|mail|e?post[aeio]$|sporocil|narocil|prijav|odjav|spremem?b|obisk|placil|nakaz|nakup|transakc|objav|komentar|posiljk|paket|dostav|rezervac|zahtev|call|e?mail|message|order|log[io]n|signup|payment|visit|purchase|transaction|post$|comment|reply|change|deliver|booking|request|sale)/;
/** »ob rojstnem dnevu vsake stranke«: dan, ki ga ima vsak svojega. */
export const SVOJ_DAN = /^(?:rojstn|god$|godu$|obletnic|birthday|anniversar)/;
/** Nedovrsni velelnik, ki sam prosi za ponavljanje (»preverjaj pošto«), in tisti, ki prosi zanj samo ob uri (»zapiraj rolete ob 22h«). */
export const NEDOVRSNI = mnozica("preverjaj spremljaj nadzoruj nadziraj opazuj pregleduj obvescaj opominjaj spominjaj opozarjaj javljaj posiljaj sporocaj zbujaj");
export const NEDOVRSNI_OB_URI = mnozica("porocaj odpiraj zapiraj prizigaj ugasaj zalivaj shranjuj osvezuj posodabljaj zaganjaj pripravljaj");
/** Navodilo, kako naj Lina govori: »odslej odgovarjaj krajše«, »from now on answer in Slovenian«. */
export const SLOG = mnozica("odgovarjaj govori pogovarjaj uporabljaj naslavljaj imenuj tikaj vikaj speak talk address use");
/** Isto le z dopolnilom (»piši v angleščini«, »kliči me šef«); »odslej odgovori na sporočila« je naloga. */
export const SLOG_KAKO = mnozica("odgovori pisi bodi klici vprasaj sprasuj answer reply respond write be call ask keep");
/** »jutranje poročilo ob 7«, »the weekly summary at 8«: ime ponavljajocega se dela, ob uri je lahko narocilo urnika. */
export const PRIDEVNIKI_POROCIL = /^(?:(?:jutranj|vecern|dopoldansk|popoldansk|nocn|dnevn|tedensk|mesecn|cetrtletn|letn|urn|vsakodnevn|vsakdanj)(?:i|a|e|o|ega|emu|em|im|ih)|morning|afternoon|evening|nightly|daily|weekly|monthly|hourly|quarterly|yearly)$/;
/** Podatki, ki imajo svoj cas: »klici od ponedeljka do petka« so obdobje, ne urnik. */
export const S_CASOM = /^(?:klic|mail|e?post[aeo]$|sporocil|racun|narocil|dogod|sestan|objav|transakc|merit|podatk|opravil|nalog|prodaj|promet|strosk|temperatur|ure?$|termin|rezervacij|call|message|order|meeting|sale|expense|invoice|appointment|event)/;
/** »po kosilu«, »pred spanjem«: trenutek brez ure. */
export const TRENUTKI = /^(?:kosil|zajtrk|vecerj|malic|spanj|sluzb|sol[aioe]$|soncn|zor[aio]$|mrak|lunch|breakfast|dinner|supper|work$|school|bed$|prihod|odhod|vrnit|pouk|bedtime|sunrise|sunset|dawn|dusk)/;
/** Samostalniki casa za predlogom so okvir, ki ga urnik ne zmore. OMEJI: izbere dneve (»med počitnicami«, »do konca leta«) = vedno vprasanje. */
export const CAS_OMEJI = /^(?:let(?:o|a|u|om|ih)$|sezon|obdobj|semest|kvartal|cetrtlet|polletj|poletj|poletn|zim[aeio]$|pomlad|jesen|pocitnic|praznik|dopust|bolnisk|advent|bozic|vikend|tedn|mesec|konc(?:a|u|em)$|zacetk|season|summer|winter|spring$|autumn|holiday|vacation|weekend|christmas|easter|zimsk|spomladansk|jesensk|solsk|pouk|quarter$|weeks?$|months?$|years?$|end$|beginning$)/;
/** OKVIR: del dneva brez ure (»v delovnem času«, »v jutranjih urah«); ob jasni uri ne spremeni nicesar. */
export const CAS_OKVIR = /^(?:cas(?:a|u|om)$|ur(?:ah|ami)?$|dnev(?:a|u|om)$|noc(?:i|jo)$|jutr(?:a|u|om)$|vecer(?:a|u|om)?$|popoldnev|dopoldnev|poldnev|poldne$|hours$|time$|day$|daytime$|nighttime$)/;
/** Kar ima svoj cas v prihodnosti: »vreme naslednjih 5 dni«, »načrt za dva tedna«, »meetings for the next 3 days« so vsebina. */
export const PRIHODNJE = /^(?:nacrt|jedilnik|meni|plan|urnik|razpored|seznam|koledar|vreme|napoved|prognoz|sestan|dogod|termin|opravil|rezervac|obveznost|rok|zapadl|menu|schedule|weather|forecast|meeting|event|calendar|task|booking|appointment|deadline|agenda|bill|flight|train|hotel|room|apartma|sob[aeo]$|avto$|car$|parki)/;
/** Pridevnik pred samostalnikom casa, ki kaze na podatke: »v zadnjih 24 urah«, »v realnem času«. */
export const CAS_PODATKOV = /^(?:zadnj|prejsnj|pretekl|minul|tekoc|letosnj|lansk|realn|krat|last$|past$|previous$|recent$|current$|real$|short$)/;
/** »do ...« kot kraj ali mera; vsak drug samostalnik na koncu ukaza (»do izpita«, »do poroke«) je meja casa. */
export const DO_KRAJA = /^(?:doma|sluzb|sol[ea]$|trgovin|postaj|letalisc|mej[ea]$|vrh|dna$|polovic|rob|tal$|konca$|streznik|vrat|sobe$|mest|racunalnik|nadaljnj|preklic|further)/;
export const VALUTE = mnozica("eur evro evra evre evri evrov usd dolar dolarja dolarjev euro euros dollar dollars € $ % £ odstotkov odstotek percent");
/** Merske enote: »10 km na dan« ni narocilo za ponavljanje. */
export const MERE = mnozica("km m kg g l gb mb kwh kcal kalorij korakov ur ure uri minut minute litrov hour hours minutes mins calories steps miles");
/** »stalno preveri« je ponavljanje; »ves čas imej odprto okno« in »neprekinjeno predvajaj« sta eno trajno dejanje (TRAJNO_STANJE). */
export const NEPREKINJENO = mnozica("venomer perpetually indefinitely kontinuirano nepretrgano nepretrgoma stalno nenehno neprestano neprekinjeno konstantno nonstop non-stop constantly continuously");
export const NEPREKINJENE_ZVEZE = /^(?:kar naprej|non stop|ves cas|ves dan|cel dan|cele dneve|noc in dan|dan in noc|podnevi in ponoci|24 ur na dan|a?round the clock|all the time|all day long|all day|throughout the day|day and night|night and day|24 hours (?:a|per) day|in a loop|on (?:a )?loop)(?= |$)/;
export const TRAJNO_STANJE = /^(?:predvajaj|igraj|imej|drzi|pusti|vrti|kazi|snemaj|izklopi|vklopi|ustavi|zaustavi|utisaj|zakleni|odklopi|ugasni|prizgi|preklopi|onemogoci|omogoci|skrij|zapri|odpri|ostani|blokiraj|zadrzi|play|keep|leave|stream|record|display|turn|switch|disable|enable|mute|pause|stop|loop|hold|lock|hide|shut|open|close|stay|block)$/;
/** »poskrbi, da bo gumb vedno viden«: lastnost izdelka; »skrbi, da je mapa vedno pospravljena« pa je naročilo za naprej. */
export const DEL_IZDELKA = /^(?:gumb|stran|meni|naslov|vrstic|okn|slik|tabel|celic|stolp|besedil|graf|napis|ikon|pasic|glav[aeio]$|nog[aeio]$|polj|kod[aeo]$|funkcij|test|button|page|menu|header|footer|title|text|image|window|icon|row|column|cell|chart|field|function|code|test)/;
/** »redno zaposlitev«, »stalno prebivališče«: lastnost; »redno mi pošlji vreme« je ponavljanje. */
export const STALNA_LASTNOST = /^(?:zaposl|prebival|del[oa]v|del[oa]$|mest|nasl|cen[aeo]$|strank|razmerj|clanst|sol[aeo]$|vzdrz|povezav|bival)/;
/** Deli besedila: »pred vsako vrstico dodaj številko« je mesto, ne cas. */
export const DELI_BESEDILA = /^(?:vrstic|stolp|celic|odstav|poglavj|stavk|stavek|besed|slik|stran(?!k)|tabel|naslov|tock|korak|crk|zapis|vnos|row|column|cell|paragraph|chapter|sentence|word|image|picture|page|table|heading|line|item|step|letter|entry|section|pik[aeio]$|vejic|locil|znak|presled|oklepaj|imen|priimk|comma|character|space$|names?$)/;

/** Velelnik, ki je enak 3. osebi ednine (»preveri« = ukaz ali »program preveri«). */
const UKAZI_3OS = mnozica(`preveri naredi javi obvesti opozori opomni spomni posodobi popravi pripravi uredi ocisti pocisti shrani razvrsti razdeli zdruzi loci potrdi objavi nastavi ustvari
  omogoci onemogoci sporoci nalozi odstrani osvezi napolni izprazni izklopi vklopi izvozi uvozi prestavi sestavi dostavi obnovi ponovi spremeni dopolni izpolni zgradi podvoji oznaci naroci resi
  skrci zgosti razporedi pospravi zbudi opravi preizkusi odgovori izmeri poskrbi zagotovi ugotovi zabelezi belezi vodi ponudi priporoci pretvori izloci izlusci razlozi preklopi sprozi zakljuci
  prijavi odjavi vkljuci izkljuci obesi posusi prezraci zatemni osvetli zlozi vstavi polozi kupi sprehodi namoci izpusti nadgradi namesti sledi vadi uci poroci pokosi posadi pometi zgladi ponastavi nakupi oceni ohrani pretoci pognoji nakrmi napoji telovadi dovoli prepreci sprosti zasenci pohvali predstavi zavrti utisi preusmeri pohiti ustavi ukini deli meri povabi odobri zavrni napravi ohladi natoci operi poberi pozabi nahrani zalozi poravnaj pobegni`);
/** Velelnik, ki ni enak 3. osebi. Koncnice -aj/-ej/-uj prepozna pravilo v ponavljanje.ts. */
const UKAZI = mnozica(`poslji preberi beri povzemi poisci isci najdi zazeni pozeni izvedi odpri zapri vzemi pojdi klikni poklici klici odpisi pisi napisi zapisi izpisi vpisi prepisi podpisi
  narisi prevedi izberi posnemi natisni pokazi prikazi kazi vnesi izvleci potegni dvigni spusti ugasni prizgi zberi zacni prekini prenesi premakni izbrisi zbrisi pobrisi brisi zakleni odkleni
  jej zauzij obrezi razisci preisci prisluhni raztegni zagrni razgrni zastri postrezi odvrzi zavrzi vrzi zasij namazi nakazi poj zapoj pozvoni
  pij popij izpij spij umij pomij obrij zavij odvij ovij nalij polij sesij pokrij odkrij pelji odpelji pripelji zapelji obleci
  zalij preklici nehaj prenehaj pomeri reci povej poglej pogledaj preglej preimenuj daj nesi prinesi odnesi vrni zamrzni odmrzni umakni stisni razsiri obrisi skuhaj speci spakiraj pritisni posesaj`);
/** Besede na -aj, -ej, -uj, ki niso velelnik. */
const NI_VELELNIK = mnozica("izdaj prodaj navodaj zjutraj posebej najprej vnaprej potlej dotlej odtlej zdaj sedaj tedaj kdaj nekdaj marsikdaj znotraj zunaj spodaj zgoraj zadaj spredaj kaj nekaj marsikaj karkaj tukaj naj saj vsaj skupaj nazaj zakaj maj kraj caj tecaj obicaj slucaj gaj raj zmaj tramvaj prej naprej odslej doslej poslej vselej slej hej torej prehej tuj detajl nasploh");
/** Pomozni glagol (»je bil«, »sem delal«): sam ne pove, ali je kaj navada. */
export const VEZI = mnozica("sem si je sva sta smo ste so bom bo bova bosta bomo bodo nisem nisi ni nisva nista nismo niste niso bil bila bilo bili bile");
/** »včasih«, »običajno«: opis navade. */
export const NAVADA = mnozica("vcasih obicajno ponavadi navadno sometimes usually normally");
/** 3. oseba, ki ni enaka velelniku. */
export const TRETJA = mnozica(`imam ima imava imata imamo imate imajo nimam nima nimamo nimajo obstaja deluje zmoti moti zacnejo gre grem gresta gremo gredo pride prihaja odhaja dobi dobiva poslje posilja dela tece stane znasa poteka zamuja zgodi dogaja ponavlja sesuje sesuva ugasne ugasa crkne pade pada
  zmanjka traja klice poklice pise pove naraste raste zapade zapise izpise izbrise prebere bere vzame vrne javlja spreminja menja placa placuje zasluzi porabi porablja zacne zacenja konca odpre odpira zapre
  zapira manjka ostane ostaja postane postaja izgleda zveni zvoni boli moti jezi veseli zanima hodi vozi pelje vstane zaspi spi igra gleda poslusa kuha vidi slisi misli ve mara ljubi trenira potrebuje zebe srbi pogleda zavrne steje obide
  odprto odprta odprti zaprto zaprta zaprti bodo gredo vedo povedo jedo pojedo izvedo najdejo pridejo odpelje pripelje zapelje zazvoni uporablja zvonijo zazene zaganja izvede izvaja kopira arhivira pregleda pregleduje preverja brise dostavlja zaracuna nastane nastaja pristane prispe sreca obisce deli poje sije dezuje snezi laja joka jejo
  pojavi pojavlja zatakne zatika zamrzne izgine odpove
  jem jemo jejta dobijo naredijo govorijo trdijo zelijo prosijo zamudijo spremenijo zgodijo trgajo pristanejo`);
const NI_PRVA = mnozica("seznam telegram instagram diagram gram kilogram spam podsistem ekosistem strankam sodelavcem sodelavkam prijateljem otrokom vsakim zadnjim naslednjim prosim samo tamo kamo film alarm problem sistem program album atom osem sedem vsem tem njim temam sploh nekam nikam potem zatem pesem doma kjerkoli prvim novim starim objem sprejem prevzem posnem pregledom");
const NI_TRETJA = mnozica("mejo vejo grajo krajo vajo idejo kajo sejo");
/** Besede brez vsebine: zaimki, vljudnost, vezniki; same ne povedo, kaj naj Lina naredi. */
export const MASILA = mnozica(`mi me ti te ga jo jih jim nam nas vam vas si se mu ji to tudi najprej potem nato zatem in ter pa torej sicer lina prosim raje rajsi ne ja odslej odzdaj hej ej zivjo zdravo pac tuki tule itak seveda recimo hvala ok okej vedno zmeraj zmerom avtomatsko samodejno
  samo le enkrat sproti spet znova takoj res lepo a ali se natanko tocno no prav oziroma oz please pls plz hey hi hello okay also just then and always automatically so now first exactly kindly`);
export const PREDLOGI = mnozica("poleg razen namesto glede zaradi kljub mimo blizu izmed z s pred med nad pod za po k h ob v pri o na od do iz cez brez sredi proti izven zunaj znotraj tekom skozi preko okoli okrog during until till over around within outside through with to for from in on at by of about into before after");
export const CASOVNI_VEZNIKI = mnozica("in ter pa nato potem zatem and then");
export const VPRASALNICE = mnozica("kaj kva kdo koga komu cemu kdaj kje kam kod kako kok zakaj zakej koliko kolk kolko kera keri kero kolikokrat kateri katera katero katere katerih kaksen kaksna kaksno kaksni kaksne cigav cigava odkod doklej how what who whom whose when where why which");
export const PODREDNI = mnozica("ki kjer ko kadar kadarkoli kamor ce ker ceprav dokler preden odkar saj medtem cetudi until till that which who whom whose where when how why whether if unless because what while although though");
/** Zahteva, ki ji sledi »da ...«: »poskrbi, da ...«, »želim, da ...«. */
export const ZAHTEVE_DA = mnozica("poskrbi zagotovi uredi nastavi naredi glej skrbi zelim hocem rad rada zelel zelela hotel hotela prosim rabim potrebujem opomni opozori spomni lahko treba");
/** Glagol, ki sporocilo preda drugemu: »sporoči Marku, naj vsak ponedeljek pokliče«. */
export const PREDAJNI = mnozica("povej reci sporoci napisi zapisi pisi poslji javi obvesti odgovori prosi vprasaj");
/** Besedilo, ki nastaja (»letak: odprto vsak dan ...«, »z napisom ...«): kar sledi, je njegova vsebina. */
export const NOSILCI_BESEDILA = /^(?:tekst|citat|listek|letak|plakat|napis|oglas|vabil|objav|sporocil|e?mail|epost|pism|stav[ek]|besedil|naslov|opis$|slogan|geslo|tabl|flyer|poster|sign$|banner|ad$|advert|invitation|post$|message|email|note$|sentence|text$|caption|slogan|sms)/;
export const Z_BESEDILOM = mnozica("napisom naslovom besedilom tekstom stavkom geslom sloganom saying reading titled");
/** Besedilo za dvopicjem je gradivo: »prevedi: vsak dan ob 7h preveri pošto«. */
export const BESEDILNI = mnozica("prevedi lektoriraj popravi preoblikuj prepisi napisi zapisi razlozi povzemi odgovori vpisi natipkaj translate rewrite proofread explain summarize summarise write reply");
/** Racunanje po obdobjih: »seštej vsak mesec iz tabele« (obdobje je predmet, ne urnik). */
export const RACUNSKI = mnozica("sestej prestej izracunaj primerjaj nastej povzemi naredi pripravi sestavi izpisi analiziraj preglej povej pokazi prikazi sum count compare total list summarize summarise");
/** Samostalniki dejanja: »vsak dan ob 7 pregled pošte« je narocilo brez glagola. */
export const DEJANJA = mnozica(`pregled preverjanje preverba budilka budnica alarm porocilo povzetek kopija kopiranje arhiv arhiviranje ciscenje sinhronizacija analiza seznam kontrola posodobitev posodabljanje obvestilo opomnik
  nadzor statistika izpis izvoz uvoz zagon preizkus novice vreme napoved pregledi backup summary report review reminder weather news digest check`);
/** Osebki v imenovalniku: »program vsak dan naredi kopijo« je pripoved. */
export const OSEBKI = mnozica(`jaz lastnik uporabnik klicatelj vodja midva on ona ono oni one kdo nekdo nihce vsi program racunalnik streznik sistem telefon robot sef sodelavec otrok otroci sin mama oce ata prijatelj sosed kolega clovek ljudje avtobus vlak alarm
  brat moz stroj skripta aplikacija stranka banka zena sestra teta babica soseda sodelavka sefica tajnica firma ekipa sola kopija budilka naprava kamera pec klima trgovina posta ura moja nasa njena njihova`);
/** Osebki, ki sami (brez glagola) lahko poimenujejo narocilo: »alarm vsak dan ob 7h«, »vsak dan ob 7h varnostna kopija«. */
export const STVARI = mnozica("program racunalnik streznik sistem telefon robot avtobus vlak alarm stroj skripta aplikacija kopija budilka naprava kamera pec klima trgovina posta ura");
/** Glagoli nastavljanja in cakanja: »nastavi časovnik na 10 minut«, »počakaj na ...« ni ponavljanje. */
export const NASTAVITVE = mnozica("odlozi prelozi zavleci snooze postpone delay nastavi skrajsaj podaljsaj pocakaj cakaj prestavi omeji zamakni premakni zmanjsaj povecaj spremeni popravi preklopi set wait limit shorten");
export const RUTINA_UKAZI = mnozica("ustvari naredi dodaj nastavi pripravi uredi napravi shrani create add set make schedule setup");
/** Dejanja nad obstojeco rutino in preklic: iz takega stavka nova rutina nikoli ne nastane. */
export const UPRAVLJANJE = mnozica("izbrisi zbrisi odstrani ustavi izklopi vklopi spremeni premakni prestavi preklici pokazi prikazi izpisi zazeni poimenuj preimenuj popravi preveri preglej poglej zapri prekini delete remove stop pause disable enable change edit show list cancel move rename");
/** Opomnik za dogodek, ki se ponavlja (»vsak ponedeljek ob 8h je sestanek, opomni me«), je prosnja za ponavljanje. */
export const OPOMNI = mnozica("opomni spomni opominjaj spominjaj opozori zbudi remind wake alert");
export const PREKLIC = mnozica("pozabi nehaj prenehaj preklici ukini stop cancel quit");

/** Angleski velelniki (osnovna oblika glagola na zacetku stavka). */
export const UKAZI_EN = mnozica(`check send tell give show make create build run read write summarize summarise report remind backup back copy sync synchronize clean delete remove archive update upload download
  fetch get look find search scan monitor watch track list count calculate compute compare analyze analyse review verify validate test start restart turn open close save store move rename sort organize organise
  export import convert translate draft prepare compile generate post publish push pull commit deploy print log record email mail message text call notify alert inform let set schedule add put refresh reload reset
  reboot shut lock play pause collect gather extract parse merge split append insert replace fix repair install upgrade query ping visit browse ask answer reply respond forward pick select choose take bring keep
  ensure remember do perform execute trigger launch measure evaluate audit inspect examine investigate resume dump restore purge prune empty wipe compress zip encrypt water feed wake tidy file note plan review be switch
  repeat order buy pay book follow detect flag warn sum total begin draw paint cook wash charge rotate rebuild rerun retry transcribe crawl scrape index tag label mark clear flush sweep`);
/** Zacetek stavka, ki pove osebek: pripoved. */
export const OSEBKI_EN = mnozica("i we he she it they you there the a an my our your his her their this these those some everyone someone nobody somebody people is are was were does did has have had it's i'm we're they're that's i've we've they've he's she's");
/** Prislov pred ukazom (»doma preveri luči«) ni osebek. */
export const PRISLOV = /^(?:kot|cim|prej|nic|dalje|primer|tokrat|takrat|zares|zdaj|zgolj|naprej|nazaj|vnaprej|posebej|skupaj|pravzaprav|vsekakor|mimogrede|skratka|hkrati|obenem|zaenkrat|trenutno|zacasno|resno|koncno|raje|rajsi|morda|mogoce|verjetno|bistvu|kar|\p{L}*(?:[aeiou]no|[lrsvc]no|ito|ato|sko|bro|itro|iho)|doma|tam|tukaj|hitro|obvezno|nujno|najprej|kasneje|pozneje|zunaj|spodaj|zgoraj|natancno|previdno|tiho|redno|vedno|vse|vsa|vso|cel[aeio]?|nov[aeio])$/u;

/** Dan v tednu iz sklonjene oblike; mnozina = »ob petkih«, »on Fridays«. */
export function dan(b: string): { dan: number; mnozina: boolean } | null {
  const sl = /^(?:(ponedelj)(?:ek|ka|ke|ku|kom|ki|kih)|(tor)(?:ek|k|ka|ke|ku|kom|ki|kih)|(sred)(?:a|o|e|ah)|(cetrt)(?:ek|ka|ke|ku|kom|ki|kih)|(pet)(?:ek|ka|ke|ku|kom|ki|kih)|(sobot)(?:a|o|e|i|ah)|(nedelj)(?:a|o|e|i|ah))$/.exec(b);
  if (sl) return { dan: (sl.slice(1).findIndex((x) => x) + 1) % 7, mnozina: /(?:kih|ah)$/.test(b) };
  const en = /^(sun|mon|tues|wednes|thurs|fri|satur)day(s?)$/.exec(b);
  return en ? { dan: ["sun", "mon", "tues", "wednes", "thurs", "fri", "satur"].indexOf(en[1]!), mnozina: en[2] === "s" } : null;
}

/**
 * Oblika slovenske besede: u velelnik, d velelnik ali 3. oseba (»preveri«), m prva oseba mnozine velelnika (»preverimo«), 1/2/3 oseba,
 * n nedolocnik. Koncnica -š se bere iz izvirnika, da »danes« ni 2. oseba.
 */
export function oblika(b: string, s: string): "u" | "d" | "m" | "1" | "2" | "3" | "n" | "" {
  const ukaz = (x: string): boolean => UKAZI.has(x) || UKAZI_3OS.has(x);
  if (UKAZI.has(b) || s === "kliči") return "u";
  if (UKAZI_3OS.has(b)) return "d";
  if (/te$/.test(b) && ukaz(b.slice(0, -2))) return "u";
  if (/mo$/.test(b) && ukaz(b.slice(0, -2))) return "m";
  if (/(?:aj|ej|uj)(?:te)?$/.test(b) && b.length > 3 && !NI_VELELNIK.has(b)) return "u";
  if (VEZI.has(b) || TRETJA.has(b) || (/e$/.test(b) && UKAZI.has(`${b.slice(0, -1)}i`)) || (/(?:ira|uje)$/.test(b) && b.length > 5 && !/^(?:papira|krompira|klavira|satira)$/.test(b))) return "3"; // »prinese«, »arhivira«
  if (/[aei]š$/.test(s) && s.length > 3) return "2";
  if (/s$/.test(b) && (UKAZI_3OS.has(b.slice(0, -1)) || TRETJA.has(b.slice(0, -1)))) return "2"; // brez stresic: »preveris«
  if (/[aei]mo?$/.test(b) && b.length > 3 && !NI_PRVA.has(b)) return "1";
  if (/(?:ajo|ejo)$/.test(b) && !NI_TRETJA.has(b)) return "3";
  if (/[aei]t$/.test(b) && [b.slice(0, -1), `${b.slice(0, -1)}j`].some((x) => ukaz(x) || (/aj$/.test(x) && b.length > 6))) return "n"; // »preverit«, »pogledat«
  return /(?:[aeiu]ti|sci)$/.test(b) && b.length > 4 ? "n" : "";
}
