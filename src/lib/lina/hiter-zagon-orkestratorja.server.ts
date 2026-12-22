import { lstat, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pogovorBrain } from "./keys.server.ts";
import { mejeOrodijOrkestratorja } from "./claude-naloge.server.ts";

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
  const poti = (b: string) => b.match(/\/(?:home|tmp|mnt|media)\/[^\s"'`)]+/g) ?? [];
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
  "(?:(?:mi|nam|si|en[oa]?|nov\\p{L}*|majhe?n\\p{L}*|mal\\p{L}*|preprost\\p{L}*|enostav\\p{L}*|kratek|kratk\\p{L}*|hiter|hitr\\p{L}*|uporab\\p{L}*|spletn\\p{L}*|namizn\\p{L}*|me|us|an?|new|small|little|tiny|simple|quick|useful|web|desktop|python|node|bash|javascript|js|php|html)\\s+){0,5}";
/** »program dela«, »program sestanka«, »program poti« je dnevni red, ne program. */
const PROGRAM = "(?:program(?:[cč]ek)?(?!\\s+(?:dela|sestank|sre[cč]anj|prireditv|proslav|dogodk|praznovanj|izlet|poti(?!\\p{L})|potovanj|obisk|vadb|trening|tekmovanj|po[cč]itnic))|aplikacij(?:ic)?o|skript(?:ic)?o?|igrico|app|application|script)";
/**
 * 0.2.64: naročilo NOVEGA programa. Zaprt seznam besed; neznano ostane po starem (lastnikova mapa in listina).
 * »napiši« samo s programom: »napiši eno stran o zgodovini« je besedilo.
 */
const NOV_PROGRAM = new RegExp(
  `(?<!\\p{L})(?:(?:naredi(?:[sš]|te)?|ustvari|zgradi|pripravi|izdelaj|sestavi|make|create|build|develop)\\s+${OPIS_PROGRAMA}(?:${PROGRAM}|orodje|igro|kalkulator|(?<=(?:spletno|html)\\s+)stran|tool|game|calculator|website|(?<=web\\s+)(?:page|site))|(?:napi[sš]i|sprogramiraj|write|code)\\s+${OPIS_PROGRAMA}${PROGRAM})(?!\\p{L})`,
  "iu",
);
/** Lastnik je povedal kraj (»v mapi Dokumenti«, »na namizje«, »v repozitoriju«): sveža mapa bi bila napačna. */
const IMENOVAN_KRAJ =
  /(?<!\p{L})(?:map(?:a|e|i|o|ico|ici)|imenik\p{L}*|folder|directory)(?!\p{L})|(?<!\p{L})(?:v|na|iz|in|into|on|to|from)\s+(?:(?:moj|svoj|the|my)\p{L}*\s+)?(?:namizj|desktop|dokument|document|prenos|download|projekt|project|repo)/iu;

function jeNovProgram(cilj: string, lastnikoveMape: readonly string[]): boolean {
  if (!NOV_PROGRAM.test(cilj) || IMENOVAN_KRAJ.test(cilj)) return false;
  // mapa je lahko imenovana brez besede mapa in v drugem sklonu (Dokumenti -> »v Dokumente«)
  const besede = (x: string) => ` ${x.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
  const c = besede(cilj);
  return !lastnikoveMape.some((m) => { const ime = besede(path.basename(m)); return ime.length > 1 && c.includes(ime.length > 5 ? ime.slice(0, -1) : ime); });
}

export type IzidHitregaZagona = {
  casMs: number;
  imaModel: boolean;
  modelOpis: string | null;
  delovnaMapa: string | null;
  samodejnoUstvarjena: boolean;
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

export async function pripraviHitriZagon(
  root: string,
  cilj: string,
  dom: string = homedir(),
): Promise<IzidHitregaZagona> {
  const zacetek = Date.now();
  const [brain, meje] = await Promise.all([
    pogovorBrain(root).catch(() => null),
    mejeOrodijOrkestratorja(root, { dom }).catch(() => ({ dovoljene: [] as string[], podatki: root, prepovedane: [] as string[] })),
  ]);

  const korenNaloge = path.join(dom, "Lina-naloge");
  const baza = meje.dovoljene.find((m) => m === korenNaloge || m.startsWith(korenNaloge + path.sep)) ?? meje.dovoljene[0] ?? null;
  let delovnaMapa: string | null = baza;
  let samodejnoUstvarjena = false;

  const imaEksplicitnoPot = /(?:^|\s)(?:~\/|\/(?:home|mnt|tmp|var|opt)\/)/i.test(cilj);
  const zeliNovProjekt = /\b(?:ustvari|naredi|zgradi|pripravi)\s+(?:nov\w*\s+)?(?:program|aplikacij|projekt|stran|orodje|skript)\b/iu.test(cilj);
  // brez lastnikove mape (ali če izrecno pravi Lina-naloge) dela Lina sama v sveži mapi pod svojo ~/Lina-naloge
  const svoja = !imaEksplicitnoPot && (/\bLina-naloge\b/i.test(cilj) || (meje.dovoljene.every((m) => m === korenNaloge) && /\b(?:ustvari|naredi|napi[sš]i|zapi[sš]i|pripravi|zgradi|shrani|create|write|build|save)\b/iu.test(cilj)));
  // nov program tudi ob lastnikovih mapah: sveža mapa (brez listine), razen če je Lina-naloge prepovedana ali povezava
  const novProgram = !svoja && !imaEksplicitnoPot && jeNovProgram(cilj, meje.dovoljene.filter((m) => m !== korenNaloge)) &&
    !meje.prepovedane.some((m) => (korenNaloge + path.sep).startsWith(m + path.sep)) &&
    (await mkdir(korenNaloge, { recursive: true, mode: 0o700 }).then(() => mejeOrodijOrkestratorja(root, { dom })).then((m) => m.dovoljene.includes(korenNaloge)).catch(() => false));
  if (svoja || novProgram) {
    try {
      await mkdir(korenNaloge, { recursive: true, mode: 0o700 });
      const pot = path.join(korenNaloge, `${slugDelovneMape(cilj)}-${Date.now().toString(36)}`);
      await mkdir(pot, { mode: 0o700 });
      delovnaMapa = pot;
      samodejnoUstvarjena = true;
    } catch {
      delovnaMapa = baza;
    }
  } else if (baza && !imaEksplicitnoPot && zeliNovProjekt) {
    try {
      const r = await pripraviMapoProjekta(baza, cilj);
      delovnaMapa = r.pot;
      samodejnoUstvarjena = r.sveza;
    } catch {
      delovnaMapa = baza;
    }
  }

  return {
    casMs: Date.now() - zacetek,
    imaModel: Boolean(brain),
    modelOpis: brain ? `${brain.provider}/${brain.model}` : null,
    delovnaMapa,
    samodejnoUstvarjena,
  };
}
