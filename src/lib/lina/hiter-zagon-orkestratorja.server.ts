import { lstat, mkdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pogovorBrain } from "./keys.server.ts";
import { mejeOrodijOrkestratorja } from "./claude-naloge.server.ts";
import { mejeNaloge } from "./dovoljenje-iz-narocila.server.ts";
import { brezOpisaPrograma, izberiDelovnoMapo, povedaneMape, skupnaMapa, vpisaneMape, vprasanjeMape, zapisanePoti } from "./delovna-mapa.server.ts";
import { ciljIzUkazaZagona } from "./ukaz-zagona.ts";

/**
 * Hitri zagon orkestratorja, vzporedna priprava delovnega okolja in zascita pred halucinacijami v pogovoru.
 * - Analiza poti ukaza: deterministična ločitev med informativnim vprašanjem, ponavljajočo rutino in dejansko nalogo.
 * - Vzporedna orkestracija: hkrati preveri razpoložljivost modela/agentov in pripravi delovno mapo.
 * - Hitri zagon (po vzoru Taje): samodejno ustvari in pooblasti delovno mapo v ~/Lina-naloge/<slug>,
 *   da orkestrator nikoli ne obstane v povratni zanki zaradi manjkajoče dovoljene mape.
 */

const INFORMATIVNO_VPRASANJE =
  /^(?:kaj\s+(?:je|so|pomeni|pomenijo|bi)|kako\s+(?:deluje|delujejo|bi|nastavim|lahko)|zakaj\b|ali\s+(?:zna[sš]|lahko|obstaja|podpira)|razlo[zž]i\b|kaj\s+je\s+razlika|what\s+(?:is|are|does|do)\b|how\s+(?:does|do|to)\b|why\b|explain\b|can\s+you\s+explain\b)/iu;

const UKAZ_SLACK_DEJANJE =
  /\b(?:preber\w*|poglej\w*|povzem\w*|napi[sš]\w*|po[sš]lj\w*|objav\w*|sporo[cč]i\w*|odgovor\w*|prever\w*|read|check|summar\w*|send|post|reply|write)\b/iu;

const UKAZ_ORKESTRATOR_IZRECNO =
  /(?:z\s+orkestratorj\w*|v\s+orkestratorju|za[zž]eni\s+orkestrator\w*|samostojno\s+z\s+orodj\w*|uporabi\s+(?:svoja\s+)?orodja)/iu;

const UKAZ_RACUNALNIK_AKCIJA =
  /(?:dokon[cč]aj\s+nalog|nadaljuj\s+nalog|v\s+zavihku\s+ra[cč]unalnik|na\s+ra[cč]unalniku\s+(?:izvedi|naredi|pripravi|odpri|preveri)|Lina-naloge)/iu;

const UKAZ_DELO_V_MAPI_ALI_REPOJU =
  /(?:^(?:preveri|poglej|za[zž]eni|popravi|ustvari|naredi|preglej|izvedi|posodobi|zgradi|poi[sš][cč]i|o[cč]isti)\b[^?]{0,120}(?:\b(?:git|repo|repozitorij|test\w*|preizkus\w*|gradnj\w*|build|map[aioe]|datotek\w*|kodo|projekt\w*|paket|apk|deb|npm|pnpm|node|script|skript|odvisnost\w*|aplikacij\w*|stre[zž]nik\w*|sesuv\w*|knji[zž]nic\w*)\b|~\/|\/home\/))/iu;

// Nalozbe in osebne finance (lastnik 17. 12. 2026): v orkestrator (orodji nalozbe, osebne_finance) gre samo (a) svojilni zaimek lastnika TIK pred
// financnim samostalnikom (»mojimi naložbami«, »my portfolio«) ali (b) sporocilo, ki se zacne z glagolom izracuna/nasveta. »Sestra mi je
// posojila«, »Napiši Ani, da sem izračunal kredit« in splosna vprasanja (»kaj so delnice«) ostanejo v pogovoru.
const SAMOSTALNIK_FINANCE =
  "(?:nalo[zž]b|portfelj|portfolio|investment|delnic|stock|kript|crypto|bitcoin|prora[cč]un|budget|posojil|kredit|loan|dolg(?:ov\\w*)?\\b|debt|var[cč]evan|savings|rezerv[aoei]?\\b|zlat[ou]\\b|srebr[ou]\\b|kovin|\\bgold\\b|\\bsilver\\b|\\bmetals?\\b)";
const UKAZ_FINANCE = new RegExp(
  `(?:\\b(?:moj|svoj)\\p{L}*|\\bmy)\\s+${SAMOSTALNIK_FINANCE}|^(?:(?:lina|prosim)[\\s,!:]+)*(?:analiziraj\\p{L}*|svetuj\\p{L}*|izra[cč]unaj\\p{L}*|koliko|analy[sz]e|calculate)\\b[^\\n]{0,80}?${SAMOSTALNIK_FINANCE}`,
  "iu",
);

/** Kratko lastnikovo financno vprasanje v eni vrstici, brez mape ali naslova: branje podatkov, ki ne potrebuje listine projekta. */
export function jeFinancnoVprasanje(besedilo: string): boolean {
  const c = besedilo.trim();
  // glagol zapisa ali posiljanja: to ni vec samo vprasanje, listina ostane
  const dejanje = /(?<!\p{L})(?:ustvari|naredi|shrani|zapi[sš]i|napi[sš]i|pripravi|zgradi|po[sš]lji|objavi|izbri[sš]i|odstrani|namesti|za[zž]eni|create|make|write|build|save|send|delete|remove|install|run)(?!\p{L})/iu;
  return c.length <= 300 && !/[\n/~\\]/.test(c) && !dejanje.test(c) && UKAZ_FINANCE.test(c);
}

const UKAZ_USTVARI_DATOTEKO = /(?:^|[\s,])(?:ustvari|naredi|shrani)\s[^?]{0,100}?(?:datotek|\bmap[aoiue]\b)/iu;

/**
 * Brez potrditve listine se zažene samo čist ukaz: ena vrstica brez navedka, ki se začne z velelnikom. Zanikan stavek, »povzemi
 * to: …« in prilepljeno besedilo ne štejejo (lastnika vprašamo enkrat).
 */
export const ZANIKANJE = /(?<![\p{L}])(?:ne|nikar|nikoli|nič|nic|brez|don'?t|do\s+not|never|not)(?![\p{L}])/iu;

export function jeCistUkaz(besedilo: string): boolean {
  const c = besedilo.trim();
  if (/[\n"»«“”„'‘’`?:]/u.test(c) || /\bpovzet\w*/iu.test(c) || ZANIKANJE.test(c)) return false;
  return /^(?:(?:v|lina|prosim)(?:[\s,:]+))*(?:ustvari|naredi|shrani|zapi[sš]i|napi[sš]i|pripravi|zgradi|iz\s+mape|create|make|write|build)(?![\p{L}])/iu.test(c);
}

/**
 * Deterministična zaznava ukaza za neposreden zagon Lininega orkestratorja iz pogovora
 * (brez nepotrebnega vmesnega klica klepetalnega modela, ki nima orodij in zato halucinira).
 */
export function jeNeposrednoDeloVOrkestratorju(besedilo: string): boolean {
  const c = besedilo.trim();
  if (!c) return false;
  // pred informativnim vprasanjem: »kaj je z mojim portfeljem« je vprasanje o lastnikovih podatkih (rabi orodje), »kaj je ETF« ne zadene
  if (UKAZ_FINANCE.test(c)) return true;
  if (INFORMATIVNO_VPRASANJE.test(c)) return false;
  // Povezave GitHub obravnava namenski bralnik kode GitHub (z vsemi varovali podatkov tretjih)
  if (/https?:\/\/(?:www\.)?github\.com\//i.test(c)) return false;

  const jeSlack =
    /\bslack\w*\b/iu.test(c) &&
    !/(?:kako|zakaj|ali\s+zna[sš]|kaj\s+pomeni|what\s+does|how\s+to|why)/iu.test(c) &&
    UKAZ_SLACK_DEJANJE.test(c);

  if (jeSlack) return true;
  if (UKAZ_ORKESTRATOR_IZRECNO.test(c)) return true;
  if (UKAZ_RACUNALNIK_AKCIJA.test(c)) return true;
  if (UKAZ_DELO_V_MAPI_ALI_REPOJU.test(c)) return true;
  // lastnik 11. 12. 2026: »V ustvari svojo delovno mapo … datoteko« je šlo v klepet, ker ukaz ni bil na začetku
  if (UKAZ_USTVARI_DATOTEKO.test(c)) return true;
  return false;
}

const HALUCINACIJA_IZVEDBE =
  /(?:(?:zdaj|sedaj|takoj)\s+(?:jo\s+)?(?:spro[zž]am|zaganjam|za[zž]enem)|ko\s+program\s+sporo[cč]i\s+izid|(?:zagnala|spro[zž]ila|za[cč]ela)\s+sem\s+(?:samostojno\s+)?nalog|zapletl\w*[^.]{0,40}protokol|nisem\s+uporab\w*[^.]{0,40}orodj|pravkar\s+(?:zapisujem|preverjam|zaganjam|izvajam|po[sš]iljam|ustvarjam)|sem\s+(?:pravkar\s+)?(?:zagnala|spro[zž]ila|odprla\s+mapo|preverila\s+(?:mapo|repo|datotek|git|slack)|popravila\s+kodo|ustvarila\s+datoteko|poslala\s+v\s+slack)|za[cč]enjam\s+(?:z\s+delom|samostojno\s+nalogo|izvajanje\s+naloge)|naloga\s+je\s+(?:že\s+)?(?:v\s+teku|zagnana|spro[zž]ena)|\bbom\s+\w+[^.]{0,80}\b(?:ti\s+(?:bom\s+)?(?:sporo[cč]|jav)|te\s+(?:bom\s+)?obvest)|\bposkrbela\s+bom\s+za\b|\bI(?:'ll|\s+will)\s+[^.]{0,80}let\s+you\s+know)/iu;

/**
 * Zazna, kadar je klepetalni model (ki nima orodij) v odgovoru trdil, da izvaja ali je že izvedel nalogo,
 * ne da bi oddal oznako [[orkestrator:...]] ali dejansko sprožil nalogo v sistemu.
 */
export function jeHalucinacijaIzvedbe(odgovorModela: string, besediloLastnika: string): boolean {
  if (!odgovorModela.trim()) return false;
  if (INFORMATIVNO_VPRASANJE.test(besediloLastnika.trim())) return false;
  return HALUCINACIJA_IZVEDBE.test(odgovorModela);
}

/**
 * Cilj naloge iz pogovora (lastnik 12. 12. 2026: »to je napaka, da se naloga ni izvedla«): kratko nadaljevanje (izbrana pot, »da«,
 * pritozba »zakaj«) ni naloga, zato se vzame zadnja lastnikova zahteva, ki je naloga; kasnejse poti se ji dodajo.
 */
export function ciljNalogeIzPogovora(prejsnjaLastnikova: readonly string[], novo: string): string {
  const jeNaloga = (b: string) =>
    b.trim().length >= 25 && !INFORMATIVNO_VPRASANJE.test(b.trim()) && !(b.trim().length < 60 && /\bzakaj\b|ni\s+pri[sš]lo|ni\s+nastal|se\s+ni\b/iu.test(b)) && !/^[•\-\s]*\S+:\s*\/\S+\s*$/u.test(b.trim());
  const poti = (b: string) => zapisanePoti(b, homedir()).map((p) => (/\s/.test(p) ? `"${p}"` : p));
  if (jeNaloga(novo)) return novo;
  const vsa = [...prejsnjaLastnikova.slice(-8), novo];
  for (let i = vsa.length - 2; i >= 0; i--) {
    if (!jeNaloga(vsa[i]!)) continue;
    const novePoti = vsa.slice(i + 1).flatMap(poti).filter((x, k, v) => v.indexOf(x) === k);
    return novePoti.length ? `${vsa[i]}\n[Izbrana pot: ${novePoti.join(", ")}]` : vsa[i]!;
  }
  return novo;
}

export function slugDelovneMape(cilj: string): string {
  const ocisceno = cilj
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return ocisceno || `naloga-${Date.now().toString(36)}`;
}

const OPIS_PROGRAMA =
  "(?:(?:mi|nam|si|en[oa]?|nov\\p{L}*|majhe?n\\p{L}*|manj[sš]\\p{L}*|mal\\p{L}*|preprost\\p{L}*|enostav\\p{L}*|testn\\p{L}*|mobiln\\p{L}*|kratek|kratk\\p{L}*|hiter|hitr\\p{L}*|uporab\\p{L}*|spletn\\p{L}*|namizn\\p{L}*|me|us|an?|the|new|small|little|tiny|simple|quick|useful|web|desktop|python|node|bash|javascript|js|php|html)\\s+){0,5}";
/** »program dela«, »program sestanka«, »program poti« je dnevni red, ne program. */
const PROGRAM = "(?:program(?:[cč]ek)?(?!\\s+(?:dela|sestank|sre[cč]anj|prireditv|proslav|dogodk|praznovanj|izlet|poti(?!\\p{L})|potovanj|obisk|vadb|trening|tekmovanj|po[cč]itnic))|aplikacij(?:ic)?o|skript(?:ic)?o?|igrico|app|application|script)";
/** Izdelek, ki je sam po sebi program; »stran« samo spletna (»napiši eno stran o zgodovini« je besedilo). */
const IZDELEK = `(?:${PROGRAM}|orodje|igro|kalkulator|bota?|spleti[sš][cč]e|(?<=(?:spletno|html)\\s+)stran|tool|game|calculator|website|(?<=web\\s+)(?:page|site))`;
/** 0.2.64: naročilo NOVEGA programa. Zaprt seznam besed; neznano ostane po starem (lastnikova mapa in listina). »Napiši projekt« je besedilo. */
const NOV_PROGRAM = new RegExp(
  `(?<!\\p{L})(?:(?:naredi(?:[sš]|te)?|ustvari|zgradi|pripravi|izdelaj|sestavi|razvij|sprogramiraj|make|create|build|develop)\\s+${OPIS_PROGRAMA}(?:${IZDELEK}|projekt|project)|(?:napi[sš]i|write|code)\\s+${OPIS_PROGRAMA}${IZDELEK})(?!\\p{L})`,
  "iu",
);
/** Lastnik naroca nov program ali stran (»naredi mi programček«, »napiši skripto«), ne dela na obstojecem. */
export const zeliNovProjekt = (cilj: string): boolean => NOV_PROGRAM.test(cilj);
/** Glavni stavek narocila programa: v njem je mapa programa, opis (»ki bere ~/a.csv«) je ne pove. */
const glavniStavek = (cilj: string): string => {
  const m = NOV_PROGRAM.exec(cilj) ?? /(?<!\p{L})(?:ustvari|naredi|zgradi|pripravi|napi[sš]i|sestavi|sprogramiraj|izdelaj|razvij|create|make|build|write|develop|code)(?!\p{L})/iu.exec(cilj);
  return brezOpisaPrograma(cilj, m ? m.index + m[0].length : 0);
};

/** Lastnik je povedal kraj (»v mapi Dokumenti«, »na namizje«, »v repozitoriju«): sveža mapa bi bila napačna. */
const IMENOVAN_KRAJ =
  /(?<!\p{L})(?:map(?:a|e|i|o|ico|ici)|imenik\p{L}*|folder|directory)(?!\p{L})|(?<!\p{L})(?:v|na|iz|in|into|on|to|from)\s+(?:(?:moj|svoj|the|my)\p{L}*\s+)?(?:namizj|desktop|dokument|document|prenos|download|projekt|project|repo)/iu;

/** Kraj, ki ga povedaneMape ne prepozna: beseda za kraj ali ime mape v drugem sklonu (Dokumenti -> »za Dokumente«). */
function omenjaKraj(cilj: string, mape: readonly string[]): boolean {
  if (IMENOVAN_KRAJ.test(cilj)) return true;
  const besede = (x: string) => ` ${x.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
  const c = besede(cilj);
  return mape.some((m) => { const ime = besede(path.basename(m)); return ime.length > 1 && c.includes(ime.length > 5 ? ime.slice(0, -1) : ime); });
}

export type IzidHitregaZagona = {
  casMs: number;
  imaModel: boolean;
  modelOpis: string | null;
  delovnaMapa: string | null;
  samodejnoUstvarjena: boolean;
  /** Mapa novega projekta ni jasna: nic ni ustvarjeno, klicatelj vrne vprasanje lastniku. */
  vprasanje?: { sl: string; en: string };
};

/**
 * Vzporedna orkestracija ob zagonu naloge:
 * 1) Hkrati preveri razpoložljivost modela in seznam dovoljenih delovnih map.
 * 2) Če ni nobene dovoljene mape (ali če v cilju ni izrecne absolutne poti), samodejno ustvari
 *    in pooblasti svežo delovno mapo v ~/Lina-naloge/<slug>, da se orkestrator izogne zankam.
 */
/**
 * B4 (pregled svetovalca): obstoječa mapa (z datotekami ali simbolna povezava) NI sveža. Sveža je samo mapa, ki jo ustvarimo mi;
 * povezava se ne uporabi (delo bi šlo drugam), obstoječa navadna mapa se uporabi, a ni »samodejno ustvarjena« (listina se ne preskoči).
 */
export async function pripraviMapoProjekta(baza: string, cilj: string): Promise<{ pot: string; sveza: boolean }> {
  const pot = path.join(baza, slugDelovneMape(cilj));
  const st = await lstat(pot).catch(() => null);
  if (st) {
    if (st.isSymbolicLink() || !st.isDirectory()) return { pot: baza, sveza: false };
    return { pot, sveza: false };
  }
  await mkdir(pot);
  return { pot, sveza: true };
}

/**
 * Mapa programerske poti (nova ali prazna). Zaznava pot odreze pri presledku in imena mape ne pozna: zapisana pot velja cela, v mapi po imenu
 * nastane nova podmapa, nejasna je vprasanje. mapa: kot jo vidi zaznava; datoteke: pot do datoteke da njeno mapo.
 */
export async function mapaProgramerske(root: string, cilj: string, mapa: string | null, datoteke: boolean, dom: string): Promise<{ mapa: string | null } | { vprasanje: { sl: string; en: string } }> {
  const [{ dovoljene }, vpisane] = await Promise.all([mejeOrodijOrkestratorja(root, { dom }), vpisaneMape(root)]);
  const glavni = glavniStavek(cilj);
  const povedane = povedaneMape(glavni, dovoljene, dom, vpisane).filter((p) => !p.izvzeta);
  const vprasanje = { vprasanje: vprasanjeMape(povedane, dovoljene, dom, true) };
  if (povedane.some((p) => p.vprasaj && p.vprasaj !== "neznana")) return vprasanje;
  const poti = zapisanePoti(glavni, dom, vpisane);
  if (poti.length && !mapa?.split("/").includes("..")) {
    const skupna = skupnaMapa(poti);
    return skupna === undefined ? vprasanje : { mapa: poti.length > 1 ? skupna : datoteke ? mapaMedPotmi(poti) : poti[0]! };
  }
  if (!poti.length && zapisanePoti(cilj, dom, vpisane).length) mapa = null; // zaznava je videla pot iz opisa programa
  if (mapa !== null || !povedane.length) return { mapa };
  const pot = povedane.length === 1 ? povedane[0]!.pot : undefined;
  if (!pot) return dovoljene.length || vpisane.length ? vprasanje : { mapa };
  return { mapa: path.join(pot, `${slugDelovneMape(ciljIzUkazaZagona(cilj))}-${Date.now().toString(36)}`) };
}
/** Prva pot, ki ni datoteka, sicer mapa prve datoteke. */
export const mapaMedPotmi = (poti: readonly string[]): string | null => poti.find((p) => !/\.[A-Za-z0-9]{1,8}$/i.test(p)) ?? poti[0]?.replace(/\/[^/]+\.[A-Za-z0-9]{1,8}$/i, "") ?? null;

export async function pripraviHitriZagon(
  root: string,
  cilj: string,
  dom: string = homedir(),
): Promise<IzidHitregaZagona> {
  const zacetek = Date.now();
  const [brain, meje, vpisane] = await Promise.all([
    pogovorBrain(root).catch(() => null),
    mejeNaloge(root, "mape", dom).catch(() => ({ dovoljene: [] as string[], podatki: root, prepovedane: [] as string[], razlog: undefined })),
    vpisaneMape(root),
  ]);

  const korenNaloge = path.join(dom, "Lina-naloge");
  const narocaProgram = zeliNovProjekt(cilj);
  const kraji = narocaProgram ? glavniStavek(cilj) : cilj;
  const povedane = povedaneMape(kraji, meje.dovoljene, dom, vpisane);
  const baza = izberiDelovnoMapo(kraji, meje.dovoljene, dom, vpisane);
  let delovnaMapa: string | null = baza;
  let samodejnoUstvarjena = false;
  const izid = (v: { vprasanje?: { sl: string; en: string } }): IzidHitregaZagona => ({
    casMs: Date.now() - zacetek,
    imaModel: Boolean(brain),
    modelOpis: brain ? `${brain.provider}/${brain.model}` : null,
    delovnaMapa: v.vprasanje ? null : delovnaMapa,
    samodejnoUstvarjena,
    ...v,
  });

  const vprasaj = () => izid({ vprasanje: vprasanjeMape(povedane, meje.dovoljene, dom) });
  // mapa je povedana, a ni med dovoljenimi ali ni ena sama: vprasanje, nikoli tiho druga mapa; nepotrjen seznam (razlog) pojasnijo orodja.
  // Dokler lastnik nima seznama map, ga mapa, ki je na disku ni, ne ustavi: ukaz se izvede (lastnik 12. 12. 2026)
  const seznam = meje.dovoljene.length > 0 || vpisane.length > 0;
  if (!meje.razlog && povedane.some((p) => p.vprasaj && (seznam || p.pot || p.vprasaj !== "neznana"))) return vprasaj();
  const mestaPrograma = zapisanePoti(kraji, dom, vpisane);
  const imaEksplicitnoPot = mestaPrograma.length > 0;
  // »naredi program v ~/a ali ~/b«: ena od poti ni nikoli izbrana na tiho
  if (narocaProgram && imaEksplicitnoPot && skupnaMapa(mestaPrograma) === undefined) return vprasaj();
  const nov = !imaEksplicitnoPot && narocaProgram;
  // nov projekt brez jasne mape dela v svezi mapi pod ~/Lina-naloge, nikoli v prvi dovoljeni; ob dveh omenjenih mapah Lina vprasa
  const lastnikove = meje.dovoljene.filter((m) => m !== korenNaloge);
  const linaNalogeZaprta = meje.prepovedane.some((m) => (korenNaloge + path.sep).startsWith(m + path.sep)) || (await lstat(korenNaloge).then((x) => !x.isDirectory(), () => false));
  // edina dovoljena mapa ostane kraj dela, ce jo lastnik omenja ali je ~/Lina-naloge zanj zaprta
  const novBrezMape = nov && meje.dovoljene.length > 0 && (!baza || (!povedane.length && !linaNalogeZaprta && !omenjaKraj(cilj, lastnikove)));
  if (novBrezMape && povedane.length > 1) return vprasaj();
  // brez lastnikove mape (ali če izrecno pravi Lina-naloge) dela Lina sama v sveži mapi pod svojo ~/Lina-naloge
  const svoja = !imaEksplicitnoPot && (novBrezMape || /\bLina-naloge\b/i.test(cilj) || (meje.dovoljene.every((m) => m === korenNaloge) && /\b(?:ustvari|naredi|napi[sš]i|zapi[sš]i|pripravi|zgradi|shrani|create|write|build|save)\b/iu.test(cilj)));
  if (svoja) {
    try {
      await mkdir(korenNaloge, { recursive: true, mode: 0o700 });
      // prepovedana mapa ali povezava: orodja vanjo ne smejo, zato vprasanje namesto naloge, ki bi obstala
      if (novBrezMape && !(await mejeOrodijOrkestratorja(root, { dom })).dovoljene.includes(await realpath(korenNaloge))) return vprasaj();
      const pot = path.join(korenNaloge, `${slugDelovneMape(cilj)}-${Date.now().toString(36)}`);
      await mkdir(pot, { mode: 0o700 });
      delovnaMapa = pot;
      samodejnoUstvarjena = true;
    } catch {
      if (novBrezMape) return vprasaj();
      delovnaMapa = baza;
    }
  } else if (baza && nov) {
    try {
      const r = await pripraviMapoProjekta(baza, cilj);
      delovnaMapa = r.pot;
      samodejnoUstvarjena = r.sveza;
    } catch {
      delovnaMapa = baza;
    }
  }

  return izid({});
}
