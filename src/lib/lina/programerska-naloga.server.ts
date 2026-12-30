/**
 * NALOGA-100a (lastnik 30. 11. 2026: »Lina mora nalogo izvesti sama ... Lina sama napise datoteke, pozene preizkuse, popravi napake in
 * sporoci izmerjen izid.«). Izpit 30. 11.: dolga naloga je koncala v seznamu poti (vprasanjeOPotiKode: »program« + »mapi«), kratka pa
 * v predlogu za Claude Code, ki caka potrditev (model v pogovoru nima orodij).
 *
 * Pravila (allowlist):
 * - sprozi samo lastnikovo besedilo (glagol pisanja + koda TS/JS + preizkusi); Python in drugi jeziki gredo po stari poti;
 * - omejena delovna mapa: NOVA ali prazna mapa pod domaco (ne skrita, ne mapa podatkov Line, ne prepovedana, brez simbolnih povezav);
 *   brez mape privzeta ~/Lina-naloge/<cas>. Obstojeca neprazna ali mapa zunaj doma = vprasanje lastniku, nic se ne izvede;
 * - zapis samo imen brez map (dovoljene koncnice), O_NOFOLLOW, preverba mape in cilja pred VSAKIM zapisom (koda preizkusov lahko vmes
 *   podtakne povezavo);
 * - zagon: ukaz doloci koda (node --test, TAP), v peskovniku bwrap brez omrezja (ovojPeskovnikaZaMapo), meja kopice, rok, okolje brez
 *   kljucev; brez peskovnika (Windows, brez bwrap) se preizkusi NE pozenejo;
 * - »uspelo« samo iz izpisa: koda 0 + povzetek TAP (tests > 0, fail 0, pass = tests); porocilo sestavi koda.
 * Komentarji brez sumnikov.
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { filtrirajIzhod } from "./izhodni-filter.ts";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { vidniZnaki } from "./claude-naloge.ts";
import { zapisanePoti } from "./delovna-mapa.server.ts";
import { mapaMedPotmi, mapaProgramerske } from "./hiter-zagon-orkestratorja.server.ts";
import { odpriDelo } from "./izidi-cakajoci.server.ts";
import { opombaEnkrat } from "./openbot/routine-planner.ts";
import { prosiZaPonavljanje } from "./ponavljanje.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { ciljZaModel, odprtiDel } from "./projekt.ts";
import { ciljIzUkazaZagona } from "./ukaz-zagona.ts";

export const NAJVEC_OBRATOV = 4;
const NAJVEC_DATOTEK = 10;
/** NALOGA-100c A8: odgovor modela (maxTokens 4000 ~ 16 000 znakov) in najvecja datoteka sta usklajena - datoteke, ki je model ne more vrniti cele, ni. */
export const NAJVEC_ZNAKOV_ODGOVORA = 16_000;
export const NAJVEC_ZNAKOV_DATOTEKE = NAJVEC_ZNAKOV_ODGOVORA;
/** Privzeta meja vhoda: najstrozji klicatelj (naloga s telefona, asistent-streznik.server.ts). */
const NAJVEC_VHODA_NALOGE = 24_000;
const ROK_PREIZKUSOV_MS = 120_000;
/** Meja kopice V8 za preizkuse (MB); skupaj z rokom in peskovnikom. */
export const MEJA_KOPICE_MB = 512;
/** Najvecja datoteka, ki jo koda preizkusov zapise (prlimit --fsize). */
const NAJVEC_BAJTOV_ZAPISA = 50_000_000;
const IME_DATOTEKE = /^(?=.{1,100}$)[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*\.(?:ts|mts|js|mjs|cjs|json|md|yml|yaml|toml|sh|txt|html|css|sql)$/;
const JE_PREIZKUS = /\.test\.(?:ts|mts|js|mjs|cjs)$/;

const L = "\\p{L}";
const GLAGOL = new RegExp(`(?:^|[^${L}])(?:napi[sš]i|napi[sš]ite|ustvari|ustvarite|naredi|naredite|pripravi|pripravite|zapi[sš]i|zapi[sš]ite|sprogramiraj|programiraj|zgradi|zgradite|sestavi|implementiraj|spi[sš]i|za[zž]eni|write|create|prepare|build|implement)(?=[^${L}]|$)`, "iu");
// slepi pregled 100a #4: preizkusi/testi/zagon kot cele besede (ne »test« v »latest«)
const PREIZKUSI = /preizkus\p{L}*|node:test|(?<![\p{L}])tests?(?![\p{L}])|(?<![\p{L}])test(?:e|i|ov|om|iraj\p{L}*)(?![\p{L}])|(?<![\p{L}])za[zž]en\p{L}*/iu;
// NALOGA-100c B5: imena jezikov kot cele besede (»trust« ni Rust, »scargo« ni cargo); \b v JS ne pozna sumnikov, zato \p{L}
const DRUG_JEZIK = /(?<![\p{L}\d])(?:python\d*|pytest|rust|cargo|golang|java|kotlin)(?![\p{L}\d])|\.py(?![\p{L}\d])|c\+\+/iu;
const TS_JS = /typescript|javascript|node:test|\.(?:ts|mts|js|mjs)(?![\p{L}\d])/iu;
const KODA_NARAVNO = /(?<![\p{L}\d])(?:program(?:[cč]ek)?|skript[aeou]?|kodo|kalkulator|pretvornik|cli\s+orodje)(?![\p{L}\d])/iu;
/** NALOGA-100c CR6: JEZIK naloge (node:test je poganjalnik preizkusov, ne jezik) */
const JEZIK_TS_JS = /typescript|javascript|\.(?:ts|mts|js|mjs)(?![\p{L}\d])/iu;
const KONFIG_DATOTEKA = /(?:^|[\s"'`(«„])(?:[A-Za-z0-9][A-Za-z0-9_-]*\.(?:yml|yaml|toml|json|md|sh|txt|html|css|sql)|github\s+actions|ci\s+build|workflow)(?![\p{L}\d])/iu;
const NI_DATOTECNA_NALOGA = /(?<![\p{L}])(?:opomnik\w*|koledar\w*|sestan\w*|e-?po[sš]t\w*|mail\w*|sms|sporo[cč]il\w*\s+strank\w*)(?![\p{L}])/iu;

/**
 * T-1: naloga »preberi X in zapisi Y« ali »naredi po X« bere obstojece, zato ni nova prazna mapa. Steje: glagol branja pred glagolom
 * ustvarjanja, ali branje/izvedba, katere predmet je pot. »…, nato ga preglej v mapi ~/x« in »opravi naslednje: ustvari …« ne steje.
 */
const BESEDA_PRED = "(?<![\\p{L}\\p{N}_/.-])";
const POT_ALI_DATOTEKA = "[\"'«»“„(]?[^\\s/.]*(?:/|\\.\\p{L})";
const BERE = `${BESEDA_PRED}(?:(?:preberi|preglej|preu[cč]i)(?:te)?|read|review)(?![\\p{L}\\p{N}_/-]|\\.\\p{L})`;
const BERE_PREJ = new RegExp(BERE, "iu");
const PREDMET = "(?:(?:datotek[oe]|navodil[ao]|navodilih|nalog[oi]|mapo|kodo|projekt|the|file|folder|task|instructions)\\s+){0,2}(?:(?:v|iz|po|in|from)\\s+)?";
const BERE_POT = new RegExp(`(?:${BERE}|${BESEDA_PRED}(?:(?:opravi|izvedi)(?:te)?\\s+nalogo|follow|po))\\s+${PREDMET}${POT_ALI_DATOTEKA}`, "iu");

/** nejasnaPot (NALOGA-100c CR18): pot z nezakljucenim narekovajem - priprava mape vprasa lastnika, nic ne ustvari. */
export type ZaznanaNaloga = { mapa: string | null; nejasnaPot?: true; brezTestov?: true };

function izluciPoti(b: string): { poti: string[]; nejasna: boolean } {
  const poti: string[] = [];
  let nejasna = false;
  for (const m of b.matchAll(/(^|[\s"'«»“„(])((?:~\/|\/)[^\s"'«»“”„(),;]+)/g)) {
    const zapri = ({ '"': '"', "'": "'", "«": "»", "“": "”", "„": "“" } as Record<string, string>)[m[1]!];
    if (!zapri) {
      poti.push(m[2]!.replace(/[.:!?]+$/, ""));
      continue;
    }
    const od = m.index! + m[1]!.length;
    const konec = b.indexOf(zapri, od);
    if (konec < 0 || b.slice(od, konec).includes("\n")) nejasna = true;
    poti.push((konec < 0 ? m[2]! : b.slice(od, konec)).trim().replace(/[.:!?]+$/, ""));
  }
  return { poti, nejasna };
}

/** Pot do datoteke s kodo, tudi v mapi s presledkom (»~/Moji dokumenti/a.ts«). */
const imenujeKodo = (b: string, poti: readonly string[]): boolean => [...poti, ...zapisanePoti(b, homedir())].some((p) => /\.(?:ts|mts|tsx|js|mjs|cjs|jsx)$/i.test(p));

/** Naloga za zaznavo: odkljukana tocka ne izbere mape; vse odkljukano = "" (to pove pot orkestratorja). */
const odprtiCilj = (besedilo: string): string => {
  const { odprto, koncano } = odprtiDel(besedilo);
  return koncano ? "" : ciljIzUkazaZagona(odprto);
};

/** Programerska naloga za samostojno izvedbo (TS/JS ali naravna programska naloga brez drugega jezika s preizkusi); null = stara pot. */
export function zaznajProgramerskoNalogo(besedilo: string): ZaznanaNaloga | null {
  const b = odprtiCilj(besedilo); // »zazeni« v predponi ni zagon preizkusov
  if (!GLAGOL.test(b) || (!TS_JS.test(b) && !KODA_NARAVNO.test(b)) || !PREIZKUSI.test(b) || prosiZaPonavljanje(b)) return null;
  // NALOGA-100c CR6/A12: drug jezik brez izrecnega TS/JS gre po stari poti, tudi ce omeni node:test (prej mrtva vrstica)
  if (DRUG_JEZIK.test(b) && !JEZIK_TS_JS.test(b)) return null;
  // svetovalec: pot do datoteke s kodo = naloga o OBSTOJECI kodi (ne nova mapa) -> stara pot; sicer prva absolutna pot ali ~/... je mapa
  // NALOGA-100c CR18: pot v narekovajih (lahko s presledki) ostane CELA; nezakljucen narekovaj = nejasna pot (vprasanje, nikoli predpona)
  const { poti, nejasna } = izluciPoti(b);
  if (imenujeKodo(b, poti)) return null;
  return nejasna && poti.length ? { mapa: poti[0]!, nejasnaPot: true } : { mapa: poti[0] ?? null };
}

/**
 * Samostojna priprava in zapis datotek/konfiguracij (npr. build.yml, README.md, skripta) v ~/Lina-naloge/... ali podano prazno/novo mapo,
 * kadar lastnik izrecno naroci izdelavo datotek brez node:test preizkusov. Prepreci prazne chat-halucinacije brez zapisa na disk.
 */
export function zaznajDatotecnoNalogo(besedilo: string): ZaznanaNaloga | null {
  const b = odprtiCilj(besedilo);
  const glagol = GLAGOL.exec(b);
  if (!glagol || NI_DATOTECNA_NALOGA.test(b) || prosiZaPonavljanje(b)) return null;
  if (BERE_PREJ.test(b.slice(0, glagol.index)) || BERE_POT.test(b)) return null;
  const { poti, nejasna } = izluciPoti(b);
  const imaLinaNaloge = poti.some((p) => /(?:^~\/|\/)Lina-naloge(?:\/|$)/i.test(p));
  const imaKonfigInMapo = poti.length > 0 && KONFIG_DATOTEKA.test(b);
  if (!imaLinaNaloge && !imaKonfigInMapo) return null;
  if (imenujeKodo(b, poti)) return null;
  const mapa = mapaMedPotmi(poti);
  return nejasna && mapa ? { mapa, nejasnaPot: true, brezTestov: true } : { mapa, brezTestov: true };
}

export type Meje = { prepovedane: string[]; podatki: string };
/** izpis = stdout poganjalnika (TAP; izpis kode preizkusov ima v njem predpono »# «), stderr loceno (ne steje se). */
export type IzidZagona = { koda: number; izpis: string; stderr?: string };
export type OdgovorModela = { ok: true; text: string } | { ok: false; sporocilo: string };

export type OdvisnostiNaloge = {
  /** Klic modela (sistemsko navodilo, besedilo). */
  model: (sistem: string, besedilo: string) => Promise<OdgovorModela>;
  /** Ime modela za porocilo. */
  imeModela?: string;
  /** Koliko znakov besedila `model` poslje ponudniku; daljse bi ta tiho odrezal. Privzeto NAJVEC_VHODA_NALOGE. */
  najvecVhoda?: number;
  /** Zagon preizkusov v omejeni mapi; privzeto node --test v peskovniku. */
  zazeni?: (mapa: string, datoteke: string[]) => Promise<IzidZagona | { napaka: string }>;
  /** NALOGA-100c A17: poskusni zagon peskovnika PRED prvim klicem modela; vrne vzrok ali null. Privzeto samo s privzetim zagonom. */
  preveriPeskovnik?: () => Promise<string | null>;
  dom?: string;
  meje?: () => Promise<Meje>;
  ura?: () => number;
  najvecObratov?: number;
  /** NALOGA-100c A15: sporocila lastniku v anglescini (jezik vmesnika). */
  en?: boolean;
  /** NALOGA-100c CR16: zamiki ponovne dostave izida v pogovor (ms); privzeto 1 s, 5 s, 30 s. */
  zamikiDostave?: number[];
  /** Samostojno pisanje konfiguracijskih/workflow/dokumentnih datotek brez node:test preizkusov. */
  brezTestov?: boolean;
  /** Telefon: zavrnitev brez izvedbe (zasedeno, neuspela mapa) gre tudi v dodaj, sicer telefon izida ne dobi nikoli. */
  izidObZavrnitvi?: boolean;
  /** Odpre delovno mapo v urejevalniku (privzeto Zed, zed.server.ts); true = odprto, null = Zedove baze ni mogoce prebrati (lastnik to izve). */
  odpriUrejevalnik?: (mapa: string) => Promise<boolean | null>;
  /** Zapre odprto okno, ko se naloga konca; privzeto zapriKoKoncano (zed-okno.server.ts), ob vbrizganem odpiranju samo, ce je podana. */
  zapriUrejevalnik?: (mapa: string, konec: Promise<unknown>) => Promise<unknown>;
};

const znotraj = (koren: string, p: string) => znotrajPoti(koren, p, true);

/** Ime privzete mape po ljubljanskem casu (lastnik bere ure v CET/CEST), npr. 20261130-173800. */
/** NALOGA-100c A15: razlogi zavrnitve mape v anglescini (lastnik z angleskim vmesnikom). */
const RAZLOG_EN: Record<string, string> = {
  "pot mora biti absolutna, brez »..«": "the path must be absolute, without »..«",
  "ni v domači mapi": "it is not in the home folder",
  "skrite mape niso dovoljene": "hidden folders are not allowed",
  "to je mapa podatkov Line": "it is Lina's data folder",
  "mapa je prepovedana ali vsebuje prepovedano": "the folder is forbidden or contains a forbidden folder",
  "pot vsebuje simbolno povezavo": "the path contains a symbolic link",
  "nadmapa ne obstaja": "the parent folder does not exist",
  "privzeta mapa že obstaja, poskusite čez sekundo": "the default folder already exists, try again in a second",
  "na poti je datoteka ali povezava": "there is a file or a link at the path",
  "mapa ni prazna": "the folder is not empty",
  "mape ni bilo mogoče ustvariti": "the folder could not be created",
};

const cas = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Ljubljana", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(d).replace(/[-:]/g, "").replace(" ", "-");

/**
 * Omejena delovna mapa: nova ali prazna, pod domaco mapo, ne skrita, ne mapa podatkov Line in ne prepovedana, brez simbolnih povezav.
 * Vrne napako za lastnika (nic ni ustvarjeno), ce mapa tem pogojem ne ustreza.
 */
export async function pripraviMapo(zaznana: ZaznanaNaloga, o: { dom?: string; meje: Meje; zdaj?: Date; en?: boolean }): Promise<{ ok: true; mapa: string } | { ok: false; sporocilo: string }> {
  // svetovalec: kanonicen dom (dom ali delovna mapa prek simbolne povezave sicer zavrne vsako mapo)
  const dom = await realpath(path.resolve(o.dom ?? homedir())).catch(() => path.resolve(o.dom ?? homedir()));
  if (zaznana.nejasnaPot) {
    return { ok: false, sporocilo: o.en ? `The path »${zaznana.mapa}« in quotes is not closed. Write the whole path in quotes (e.g. "~/Lina tasks/first") and repeat the task; I created nothing.` : `Pot »${zaznana.mapa}« v narekovajih ni zaključena. Napišite celo pot med narekovaji (npr. "~/Lina naloge/prva"), nato nalogo ponovite; nič nisem ustvarila.` };
  }
  // »..« in kontrolni znaki na SUROVI poti (path.join spodaj bi »..« normaliziral)
  if (zaznana.mapa !== null && (/[\u0000-\u001f\u007f]/.test(zaznana.mapa) || zaznana.mapa.split(/[\\/]+/).includes(".."))) {
    return { ok: false, sporocilo: o.en ? `I will not use the folder »${zaznana.mapa}« for the task: the path must be absolute, without »..«. I do the task myself in a new or empty folder under the home folder; another folder needs your confirmation.` : `Mape »${zaznana.mapa}« ne uporabim za samostojno izvedbo: pot mora biti absolutna, brez »..«. Nalogo izvedem sama v novi ali prazni mapi pod domačo mapo; drugo mapo potrdite vi.` };
  }
  const domZapis = path.resolve(o.dom ?? homedir());
  const podana = zaznana.mapa?.startsWith(`${domZapis}/`) ? path.join(dom, zaznana.mapa.slice(domZapis.length + 1)) : zaznana.mapa;
  const zelena = podana === null || podana === undefined ? path.join(dom, "Lina-naloge", cas(o.zdaj ?? new Date())) : podana.startsWith("~/") ? path.join(dom, podana.slice(2)) : podana;
  const zavrni = (zakaj: string) => ({
    ok: false as const,
    sporocilo: o.en
      ? `I will not use the folder »${zelena}« for the task: ${RAZLOG_EN[zakaj] ?? zakaj}. I do the task myself in a new or empty folder under the home folder (e.g. ${path.join(dom, "Lina-naloge")}); another folder needs your confirmation.`
      : `Mape »${zelena}« ne uporabim za samostojno izvedbo: ${zakaj}. Nalogo izvedem sama v novi ali prazni mapi pod domačo mapo (npr. ${path.join(dom, "Lina-naloge")}); drugo mapo potrdite vi.`,
  });
  if (!path.isAbsolute(zelena) || /[\u0000-\u001f\u007f]/.test(zelena) || zelena.split(/[\\/]+/).includes("..")) return zavrni("pot mora biti absolutna, brez »..«");
  // NALOGA-100c A7: path.normalize ohrani koncni »/«, realpath ga ne (zapisiVMapo bi javil »zamenjana«)
  const mapa = path.normalize(zelena).replace(/(.)\/+$/, "$1");
  if (!znotraj(dom, mapa) || mapa === dom) return zavrni("ni v domači mapi");
  if (path.relative(dom, mapa).split(/[\\/]+/).some((d) => d.startsWith("."))) return zavrni("skrite mape niso dovoljene");
  if (znotraj(o.meje.podatki, mapa) || znotraj(mapa, o.meje.podatki)) return zavrni("to je mapa podatkov Line");
  if (o.meje.prepovedane.some((x) => znotraj(x, mapa) || znotraj(mapa, x))) return zavrni("mapa je prepovedana ali vsebuje prepovedano");
  // nadmapa mora obstajati brez simbolnih povezav (kanonicna pot = zapisana); privzeta ~/Lina-naloge nastane po potrebi
  const nad = path.dirname(mapa);
  const privzetaNad = path.join(dom, "Lina-naloge");
  if (zaznana.mapa === null || nad === privzetaNad) await mkdir(nad, { recursive: true, mode: 0o700 });
  const praviNad = await realpath(nad).catch(() => null);
  if (praviNad !== nad) return zavrni(praviNad ? "pot vsebuje simbolno povezavo" : "nadmapa ne obstaja");
  const st = await lstat(mapa).catch(() => null);
  if (st) {
    // privzeta mapa je vedno nova (slepi pregled 100a #3: druga naloga v isti sekundi ne prevzame mape prve)
    if (zaznana.mapa === null) return zavrni("privzeta mapa že obstaja, poskusite čez sekundo");
    if (!st.isDirectory() || st.isSymbolicLink()) return zavrni("na poti je datoteka ali povezava");
    if ((await readdir(mapa)).length > 0) return zavrni("mapa ni prazna");
  } else if (!(await mkdir(mapa, { mode: 0o700 }).then(() => true, () => false))) {
    return zavrni("mape ni bilo mogoče ustvariti");
  }
  return { ok: true, mapa };
}

/** Bloki »=== DATOTEKA: ime ===« ... »=== KONEC ===« iz odgovora modela; ograje ``` se odstranijo. */
export function razberiDatoteke(odgovor: string): Array<{ ime: string; vsebina: string }> {
  const izid: Array<{ ime: string; vsebina: string }> = [];
  for (const m of odgovor.replace(/\r\n/g, "\n").matchAll(/^=== DATOTEKA: *(.+?) *===\n([\s\S]*?)\n?^=== KONEC ===/gm)) {
    const vsebina = m[2]!.replace(/^```[\w-]*\n/, "").replace(/\n```\s*$/, "");
    izid.push({ ime: imeBloka(m[1]!), vsebina: vsebina.endsWith("\n") ? vsebina : `${vsebina}\n` });
  }
  return izid;
}
/** »./a.ts« je ista datoteka kot »a.ts«. */
const imeBloka = (surovo: string): string => surovo.trim().replace(/^(?:\.\/)+/, "");

/** Identiteta preverjene mape (NALOGA-100c CR13): ista pot z DRUGO mapo (dev/ino) ni vec preverjena mapa. */
export type IdentitetaMape = { dev: number; ino: number };

/**
 * Zakaj datoteka ni zapisana. Vrsto doloci koda tukaj, ne iskanje po besedilu: v razlogu so tudi ime in vsebina iz odgovora modela.
 * ustavi = mapa ali datoteka v njej ni vec tista, ki jo je Lina pripravila (varnost); ime in zapis sta povratna informacija modelu.
 */
export type NapakaZapisa = { vrsta: "ustavi" | "ime" | "zapis"; razlog: string };
/** Napake odprtja, ki po uspesni preverbi pomenijo, da je pot med njo in odprtjem nekdo zamenjal (povezava, mapa, odstranjena mapa). */
const ZAMENJANA_POT = new Set(["ELOOP", "EISDIR", "ENOTDIR", "ENOENT"]);

const razlogImena = (ime: string): string => `ime »${ime.slice(0, 80)}« ni dovoljeno (samo ime brez map, do 100 znakov, dovoljene besedilne končnice)`;

/**
 * Zapis ene datoteke v omejeno mapo; ime brez map, cilj ni povezava, mapa se ni zamenjana (vsak zapis znova; z [id] tudi ne z drugo
 * pravo mapo na isti poti). shortcut: preverba in odprtje sta dva klica (Node nima openat); okno je ozko, peskovnik mape ne more zamenjati
 * (nadmapa ni v peskovniku) - nadgradnja ob razpolozljivem openat ali O_BENEATH.
 */
export async function zapisiVMapo(mapa: string, ime: string, vsebina: string, id?: IdentitetaMape): Promise<NapakaZapisa | null> {
  if (!IME_DATOTEKE.test(ime) || ime.includes("..")) return { vrsta: "ime", razlog: razlogImena(ime) };
  if (vsebina.length > NAJVEC_ZNAKOV_DATOTEKE) return { vrsta: "zapis", razlog: `datoteka ${ime} je prevelika` };
  const zamenjana: NapakaZapisa = { vrsta: "ustavi", razlog: "delovna mapa je bila zamenjana" };
  const sm = await lstat(mapa).catch(() => null);
  if (!sm?.isDirectory() || sm.isSymbolicLink() || (await realpath(mapa).catch(() => null)) !== mapa) return zamenjana;
  if (id && (sm.dev !== id.dev || sm.ino !== id.ino)) return zamenjana;
  const cilj = path.join(mapa, ime);
  const st = await lstat(cilj).catch(() => null);
  if (st && !st.isFile()) return { vrsta: "ustavi", razlog: `${ime} ni navadna datoteka (povezava ali mapa)` };
  const f = await open(cilj, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0), 0o600).catch((e: NodeJS.ErrnoException) => e);
  if (f instanceof Error) return { vrsta: ZAMENJANA_POT.has(f.code ?? "") ? "ustavi" : "zapis", razlog: `${ime}: zapis ni uspel (${f.code ?? "napaka"})` };
  try {
    await f.writeFile(vsebina);
  } finally {
    await f.close();
  }
  return null;
}

/**
 * Povzetek TAP (zadnji v izpisu); uspeh samo s kodo 0, vsaj enim preizkusom, brez padcev. [datoteke] = pognane datoteke preizkusov:
 * NALOGA-100c A1/CR4 - datoteko BREZ preizkusa Node javi kot en uspel »test« z imenom datoteke (Node 22 in 24); taka datoteka ni uspeh.
 */
export function povzetekPreizkusov(z: IzidZagona, datoteke: readonly string[] = []): { preizkusov: number; uspelih: number; padlih: number; uspelo: boolean; brezPreizkusov: string[] } {
  const zadnja = (ime: string) => {
    const vse = [...z.izpis.matchAll(new RegExp(`^# ${ime} (\\d+)$`, "gm"))];
    return vse.length ? Number(vse.at(-1)![1]) : 0;
  };
  const preizkusov = zadnja("tests");
  const uspelih = zadnja("pass");
  const padlih = zadnja("fail");
  // slepi pregled 100a #2: povzetek se mora ujemati s stevilom porocil posameznih preizkusov v TAP (type: 'test')
  const porocil = (z.izpis.match(/^\s+type: 'test'$/gm) ?? []).length;
  // porocilo na vrhnji ravni z imenom pognane datoteke = datoteka brez registriranega preizkusa
  // NALOGA-100c B4: samo USPEL zapis datoteke (»not ok - datoteka« je napaka nalaganja, ne datoteka brez preizkusov)
  const imena = new Set([...z.izpis.matchAll(/^ok \d+ - (.+)$/gm)].map((m) => m[1]!.trim()));
  const brezPreizkusov = datoteke.filter((d) => imena.has(d));
  return { preizkusov, uspelih, padlih, brezPreizkusov, uspelo: z.koda === 0 && preizkusov > 0 && padlih === 0 && uspelih === preizkusov && porocil === preizkusov && !brezPreizkusov.length };
}

/** Za popravek: vsak padec TAP (ime, napaka, pricakovano, dejansko; brez sklada) in povzetek; brez padcev zacetek izpisa (npr. napaka prevajanja). */
export function padciZaPopravek(izpis: string, meja = 3000): string {
  const padci = [...izpis.matchAll(/^\s*not ok [^\n]*\n[\s\S]*?^\s*\.\.\.$/gm)]
    .map((m) => m[0].split("\n").filter((v) => /not ok|error:|expected:|actual:|^\s+['"\d-]/.test(v) && !/^\s+(?:at |file:|node:|TestContext|Test\.|async )/.test(v.trim())).join("\n"))
    .filter((p) => !/^\s*not ok \d+ - .*\n?\s*error: '\d+ subtests? failed'/.test(p));
  const povzetek = izpis.split("\n").filter((v) => /^# (?:tests|pass|fail) \d+$/.test(v)).slice(-3).join("\n");
  return `${(padci.length ? padci.join("\n") : izpis).slice(0, meja)}\n${povzetek}`;
}

/** Izpis kode je nezaupan: skrivnosti zakrite, oznake [[ ]] nevtralizirane, nevidni, smerni in kontrolni znaki (tudi ANSI ESC) vidni kot <U+XXXX>, skrajsan. */
export function varenIzpis(s: string, meja: number): string {
  return vidniZnaki(zakrijZnaneSkrivnosti(s.slice(-meja))).replace(/\[(?=\[)/g, "[ ").replace(/\](?=\])/g, "] ");
}

export const NAVODILO_PROGRAMERKE =
  "Si Lina, programerka. Nalogo izvedeš tako, da napišeš datoteke; program jih zapiše v omejeno mapo in požene preizkuse. " +
  "Odgovori SAMO z bloki te oblike (nič drugega):\n=== DATOTEKA: ime.ts ===\n<celotna vsebina>\n=== KONEC ===\n" +
  "Pravila: imena brez map; TypeScript, ki ga Node poganja z --experimental-strip-types (brez enum, namespace in parametrskih lastnosti; tipe uvozi z import type); " +
  "preizkusi z node:test in node:assert/strict v datoteki *.test.ts, modul uvozi z relativno potjo s končnico (import { f } from \"./modul.ts\"); " +
  "brez paketov npm in brez omrežja. Mapa naloge je med preizkusi samo za branje: začasne datoteke piši samo v os.tmpdir(). Vsak blok je CELOTNA datoteka.";

export const NAVODILO_DATOTEK =
  "Si Lina, inženirka. Lastnik zahteva ustvarjanje konkretnih datotek (npr. YAML/workflow, JSON, sh, Markdown). Program bo te bloke DEJANSKO zapisal na disk v njegovo mapo. " +
  "Odgovori SAMO z bloki te oblike (nič drugega):\n=== DATOTEKA: ime.ext ===\n<celotna veljavna vsebina>\n=== KONEC ===\n" +
  "Pravila: uporabi točno zahtevano ime datoteke (brez podmap; dovoljena so navadna imena s končnicami yml, yaml, json, md, toml, sh, txt, html, css, sql, ts, js). " +
  "Nikoli ne piši nadomestnega TypeScript generatorja namesto zahtevane YAML/JSON/sh datoteke. Vsebina mora biti popolna, veljavna in pripravljena za takojšnjo uporabo.";

export type IzidNaloge = { mapa: string; uspelo: boolean; obratov: number; preizkusov: number; uspelih: number; casMs: number; datoteke: string[]; besedilo: string };

/** Iz besedila naloge izlusci najmanjse zahtevano stevilo preizkusov (npr. »vsaj 15 primerov«, »>=15 testov«, »15 preizkusov«); privzeto 1, zgornja meja 500. */
export function zahtevanoSteviloPreizkusov(naloga: string): number {
  const vzorci = [
    /(?:vsaj|najmanj|minimalno|min\.?|>=|≥|at\s+least|minimum)\s*(\d{1,4})\s*(?:preizkus\p{L}*|test\p{L}*|primer\p{L}*|cases?)/giu,
    // »1000 primerov podatkov« ni stevilo preizkusov; stevilo za imenom orodja je razlicica (»Node 22 tests«), ne zahteva
    /(?<![\d.,])(?<!\b(?:node(?:\.?js)?|python|java|jdk|php|ruby|deno|bun|go|ts|typescript|junit|jest|vitest|mocha|kotlin|version|verzij\p{L}*|razlicic\p{L}*)\s{1,2})\b(\d{1,4})\s+(?:preizkus\p{L}*|test(?:ov|e|i|s)?)(?!\p{L})/giu,
  ];
  let najvec = 1;
  for (const r of vzorci) {
    if (najvec > 1) break; // izrecna zahteva (»vsaj N«) ima prednost pred golim stevilom
    for (const m of naloga.matchAll(r)) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n > 1) najvec = Math.max(najvec, Math.min(n, 500));
    }
  }
  return najvec;
}

/** Oznake, s katerimi izhodni filter v pozivu nadomesti vrednost; model vrne cele datoteke in bi jih zapisal namesto kode (»const password = [GESLO]«).
 *  `o[KLJUC]` je indeks samo, ce datoteka ime KLJUC pozna tudi zunaj oklepajev; za ubeznim znakom (»\n[KLJUC]« je zakrit PEM v nizu) nikoli. */
export const steviloOznak = (v: string): number => [...v.matchAll(/\[(GESLO|KLJUC|IBAN|KARTICA)\]/g)].filter((m) =>
  !(/(?<!\\)[\w$\])]$/.test(v.slice(Math.max(0, m.index - 2), m.index)) && new RegExp(`(?<![\\w$[])${m[1]}(?![\\w$\\]])`).test(v))).length;
/** Ali izhodni filter v besedilu za model res kaj odvzame: oznaka v odgovoru je takrat lahko izgubljena vrednost. Ze zapisano oznako filter
 *  zakrije se enkrat (»geslo: [GESLO]« postane »[GESLO]]«), zato stetje kategorij ne zadosca; stiki se v odgovoru obnovijo in tu ne stejejo. */
const zakrijeVrednost = (v: string): boolean => {
  const brezOznak = (t: string) => t.replace(/\[(?:GESLO|KLJUC|IBAN|KARTICA)\]|[\]`]/g, "");
  return brezOznak(filtrirajIzhod(v, { vsebinaKlica: true }).besedilo) !== brezOznak(v);
};

/** Preveri osnovno skladnjo zapisanih konfiguracijskih ali besedilnih datotek brez testov (YAML, JSON, nepraznost). */
function preveriDatotekoBrezTestov(ime: string, vsebina: string): string | null {
  if (!vsebina.trim()) return `datoteka ${ime} je prazna`;
  if (/\.json$/i.test(ime)) {
    try {
      JSON.parse(vsebina);
    } catch (e) {
      return `neveljaven JSON v ${ime}: ${e instanceof Error ? e.message.slice(0, 120) : "napaka"}`;
    }
  } else if (/\.ya?ml$/i.test(ime)) {
    const vrstice = vsebina.split("\n").filter((v) => v.trim() && !v.trimStart().startsWith("#"));
    if (vrstice.some((v) => v.startsWith("\t"))) return `YAML ${ime} vsebuje tabulatorje za zamik; uporabi presledke`;
    if (!vrstice.some((v) => /^[^:#\n]+:\s*/.test(v))) return `YAML ${ime} nima veljavnih ključev YAML`;
  }
  return null;
}

/** Zakaj datoteka iz odgovora modela ni na disku. */
type RazlogNezapisane = "odrez" | "oznaka" | "presezek" | "zapis";
const RAZLOG_NEZAPISANE: Record<RazlogNezapisane, { sl: string; en: string }> = {
  odrez: { sl: "odgovor modela je bil odrezan", en: "the model's answer was cut off" },
  oznaka: { sl: "namesto vrednosti je bila zakrita oznaka", en: "it had a redaction mark instead of a value" },
  presezek: { sl: `več kot ${NAJVEC_DATOTEK} datotek v enem odgovoru`, en: `more than ${NAJVEC_DATOTEK} files in one answer` },
  zapis: { sl: "vsebina ni veljavna ali zapis ni uspel", en: "the content is not valid or writing failed" },
};
/** Imena so iz odgovora modela: kratka, brez skritih znakov, najvec 12. */
const nastejImena = (imena: string[], en = false): string =>
  varenIzpis(imena.slice(0, 12).map((i) => (i.length > 100 ? `${i.slice(0, 99)}…` : i)).join(", "), 1300) + (imena.length > 12 ? (en ? ` and ${imena.length - 12} more` : ` in še ${imena.length - 12}`) : "");

/** Cikel: model napise datoteke -> zapis -> preizkusi (ali preverba datotek pri brezTestov) -> ob padcu popravek, do meje obratov. */
export async function izvediProgramerskoNalogo(naloga: string, mapa: string, odv: OdvisnostiNaloge & { root?: string }): Promise<IzidNaloge> {
  const ura = odv.ura ?? (() => Date.now());
  const zacetek = ura();
  const meja = Math.max(1, odv.najvecObratov ?? NAJVEC_OBRATOV);
  const brezTestov = odv.brezTestov === true;
  const zahtevano = brezTestov ? 0 : zahtevanoSteviloPreizkusov(odprtiDel(naloga).odprto);
  const zazeni = odv.zazeni ?? ((m: string, d: string[]) => privzetZagon(odv.root, m, d, odv.dom));
  const preveri = brezTestov ? null : (odv.preveriPeskovnik ?? (odv.zazeni ? null : () => preveriPrivzetZagon(odv.root, mapa, odv.dom)));
  const datoteke = new Map<string, string>();
  let povratna = "";
  let zadnji: ReturnType<typeof povzetekPreizkusov> & { izpis: string; koda: number; datotek: number } = { preizkusov: 0, uspelih: 0, padlih: 0, uspelo: false, brezPreizkusov: [], izpis: "", koda: -1, datotek: 0 };
  let datotecniUspeh = false;
  let obratov = 0;
  /** Datoteke, ki jih je model poslal, na disk pa (se) niso prisle, z razlogom. Dokler niso zapisane, naloga ni koncana. */
  const nezapisane = new Map<string, RazlogNezapisane>();
  /** Nedovoljena imena: pod njimi datoteke ne more biti, model jo poslje pod drugim. Konca ne ovirajo, porocilo jih pove. */
  const zavrnjena = new Set<string>();
  /** Datoteke na disku so se po zadnjem teku preizkusov spremenile. */
  let zastarel = false;
  // NALOGA-100c CR13: identiteta mape ob zacetku; vsak zapis jo preveri
  const zacetna = await lstat(mapa).catch(() => null);
  const id: IdentitetaMape | undefined = zacetna?.isDirectory() ? { dev: zacetna.dev, ino: zacetna.ino } : undefined;
  // NALOGA-100c A17: peskovnik, ki se ne zazene, ne porabi obratov modela (napaka bwrap ni padec preizkusa)
  let ustavljeno: string | null = preveri ? await preveri() : null;
  const navodiloModela = brezTestov ? NAVODILO_DATOTEK : NAVODILO_PROGRAMERKE;
  for (let obrat = 1; obrat <= meja && !ustavljeno; obrat++) {
    const trenutne = [...datoteke].map(([ime, v]) => `=== DATOTEKA: ${ime} ===\n${v}=== KONEC ===`).join("\n");
    const besedilo = obrat === 1
      ? `Naloga lastnika:\n${ciljZaModel(naloga)}`
      // NALOGA-100c A8: padci in navodilo PRED datotekami (rezanje vhoda pri najvecVhoda odreze konec datotek, ne navodila)
      : `Naloga lastnika:\n${ciljZaModel(naloga)}\n\n${povratna}\n${brezTestov ? "Popravi datoteke in vrni celotne popravljene bloke." : "Popravi KODO tako, da preizkusi uspejo (pričakovanj v preizkusih ne spreminjaj, razen če so v nasprotju z nalogo). Vrni celotne popravljene datoteke."}\n\nTrenutne datoteke:\n${trenutne}`;
    // odrezane datoteke bi model vrnil kot cele in z njimi prepisal kodo; ponudnik reze sele po izhodnem filtru, ta lahko besedilo podaljsa
    const znakov = Math.max(besedilo.length, filtrirajIzhod(besedilo, { vsebinaKlica: false }).besedilo.length), mejaVhoda = odv.najvecVhoda ?? NAJVEC_VHODA_NALOGE;
    if (znakov > mejaVhoda) {
      ustavljeno = odv.en
        ? `the task and the files together are too long for the model (${znakov} characters, limit ${mejaVhoda}), so it would get them cut off; split the task into smaller ones`
        : `naloga in datoteke so skupaj predolge za model (${znakov} znakov, meja ${mejaVhoda}), zato bi jih dobil odrezane; nalogo razdeli na manjše`;
      break;
    }
    obratov = obrat;
    // oznako je v nalogo zapisal lastnik (»geslo nadomesti z [GESLO]«) in v pozivu ni nic zakrito: tudi vsaka oznaka v odgovoru je dobesedna
    const dobesedne = steviloOznak(naloga) > 0 && !zakrijeVrednost(besedilo);
    const r = await odv.model(navodiloModela, besedilo);
    if (!r.ok) {
      // NALOGA-100c A3: besedilo ponudnika je nezaupano (gre v porocilo in zgodovino)
      ustavljeno = `model ni odgovoril (${varenIzpis(r.sporocilo.slice(0, 200), 200)})`;
      break;
    }
    const nove = razberiDatoteke(r.text);
    // NALOGA-100c A8: blok brez »=== KONEC ===« (odgovor odrezan) ni tih - model izve, katera datoteka manjka
    const odrezane = [...new Set([...r.text.matchAll(/^=== DATOTEKA: *(.+?) *===$/gm)].map((m) => imeBloka(m[1]!)).filter((ime) => !nove.some((d) => d.ime === ime)))];
    const odrezaneDobre = odrezane.filter((ime) => IME_DATOTEKE.test(ime));
    let opomba = odrezaneDobre.length ? `Odgovor je bil odrezan (meja ${NAJVEC_ZNAKOV_ODGOVORA} znakov) pri datoteki ${varenIzpis(odrezaneDobre.join(", "), 200)}: vrni jo znova celotno in krajšo. ` : "";
    for (const ime of odrezane) if (odrezaneDobre.includes(ime)) nezapisane.set(ime, "odrez"); else zavrnjena.add(ime);
    // nedovoljeno ime je povratna informacija, ne napaka zapisa: preizkusi vseeno tecejo
    const imenaNapake = odrezane.filter((ime) => !odrezaneDobre.includes(ime)).map(razlogImena);
    const opombaImen = () => (imenaNapake.length ? `Zapis ni uspel: ${varenIzpis(imenaNapake.join("; "), 600)}. ` : "");
    if (!nove.length) {
      povratna = opomba + opombaImen() + "Odgovor ni imel nobenega bloka === DATOTEKA: ... === / === KONEC ===.";
      continue;
    }
    const napake: string[] = [];
    let mesto = 0;
    for (const d of nove) {
      const prej = datoteke.get(d.ime);
      const enaka = prej === d.vsebina;
      const dovoljeno = IME_DATOTEKE.test(d.ime);
      if (!dovoljeno) zavrnjena.add(d.ime);
      else if (!dobesedne && steviloOznak(d.vsebina) > steviloOznak(prej ?? "")) {
        // odmev zakritega prikaza = nespremenjena datoteka; samo prava sprememba je izgubljena
        if (filtrirajIzhod(prej ?? "", { vsebinaKlica: false }).besedilo.trim() !== d.vsebina.trim()) nezapisane.set(d.ime, "oznaka");
        continue;
      } else if (!enaka && mesto++ >= NAJVEC_DATOTEK) {
        // enaka ne porabi mesta, sicer bi presezek ob ponovljenih datotekah za vedno ostal nezapisan
        nezapisane.set(d.ime, "presezek");
        continue;
      }
      const neveljavna = brezTestov && dovoljeno ? preveriDatotekoBrezTestov(d.ime, d.vsebina) : null;
      const napaka: NapakaZapisa | null = neveljavna ? { vrsta: "zapis", razlog: neveljavna } : await zapisiVMapo(mapa, d.ime, d.vsebina, id);
      if (napaka?.vrsta === "ustavi") {
        ustavljeno = napaka.razlog;
        break;
      }
      if (napaka) {
        // model izve, ostale datoteke se vseeno zapisejo
        (napaka.vrsta === "ime" ? imenaNapake : napake).push(napaka.razlog);
        if (dovoljeno) nezapisane.set(d.ime, "zapis");
        continue;
      }
      datoteke.set(d.ime, d.vsebina);
      nezapisane.delete(d.ime);
      // enaka gre vseeno skozi zapis (preverba mape, datoteka, ki jo je preizkus izbrisal), teka pa ne razveljavi
      if (enaka) continue;
      zadnji.uspelo = false; // disk se je spremenil: prejsnji uspesni tek ne velja vec
      zastarel = true;
    }
    if (ustavljeno) break;
    const manjkajo = (...razlogi: RazlogNezapisane[]) => [...nezapisane].filter(([ime, r]) => razlogi.includes(r) && !odrezane.includes(ime)).map(([ime]) => ime);
    const izgubljene = manjkajo("odrez", "oznaka");
    if (izgubljene.length) opomba += `Teh datotek nisem zapisala, ker je bila v njih namesto vrednosti zakrita oznaka (npr. [GESLO]) ali je bil odgovor odrezan: ${izgubljene.join(", ")}. Morebitna prejšnja različica je ostala. Napiši jih znova v celoti, brez oznake: spremenljivke ne imenuj samo password, pass, pwd ali geslo, prave skrivnosti pa nadomesti z VPISI_GESLO. `;
    const presezek = manjkajo("presezek");
    if (presezek.length) opomba += `Iz enega odgovora zapišem največ ${NAJVEC_DATOTEK} datotek; teh še nisem zapisala: ${nastejImena(presezek)}. Pošlji jih v naslednjem odgovoru, že zapisanih ne ponavljaj. `;
    const neveljavne = manjkajo("zapis");
    if (neveljavne.length) opomba += `Teh datotek ni na disku ali imajo prejšnjo različico, ker nova vsebina ni bila sprejeta: ${nastejImena(neveljavne)}. Vrni jih popravljene. `;
    opomba += opombaImen();
    if (napake.length) {
      povratna = opomba + `Zapis ni uspel: ${varenIzpis(napake.join("; "), 600)}.`;
      continue;
    }
    if (brezTestov) {
      // nedovoljeno ime konca ne ovira, model pa ga sme popraviti, dokler ima obrate
      if (!nezapisane.size && datoteke.size && (!opomba || obrat === meja)) {
        datotecniUspeh = true;
        break;
      }
      // odrezana ali zakrita datoteka manjka na disku: naloga ni koncana, model jo dobi v popravek
      povratna = opomba;
      continue;
    }
    const preizkusi = [...datoteke.keys()].filter((i) => JE_PREIZKUS.test(i));
    if (!preizkusi.length) {
      povratna = opomba + "Manjka datoteka s preizkusi (*.test.ts).";
      continue;
    }
    const z = await zazeni(mapa, preizkusi.sort());
    if ("napaka" in z) {
      ustavljeno = z.napaka;
      break;
    }
    const pov = povzetekPreizkusov(z, preizkusi);
    const premalo = pov.uspelo && pov.uspelih < zahtevano;
    zadnji = { ...pov, uspelo: pov.uspelo && !premalo, izpis: z.izpis, koda: z.koda, datotek: preizkusi.length };
    zastarel = false;
    if (zadnji.uspelo) {
      if (!nezapisane.size) break;
      povratna = opomba + "Preizkusi uspejo; pošlji še manjkajoče datoteke.";
      continue;
    }
    if (premalo) {
      povratna = opomba + `Preizkusi sicer uspejo (${zadnji.uspelih} od ${zadnji.preizkusov}), vendar naloga zahteva najmanj ${zahtevano} preizkusov. Dodaj manjkajoče posamezne test() primere (vključno z vsemi zahtevanimi robnimi primeri) in vrni celotno posodobljeno datoteko s preizkusi.`;
      continue;
    }
    const prazne = zadnji.brezPreizkusov.length ? ` Datoteke brez preizkusov (dodaj vsaj en test()): ${zadnji.brezPreizkusov.join(", ")}.` : "";
    povratna = opomba + `Preizkusi niso uspeli (koda ${z.koda}; uspelih ${zadnji.uspelih} od ${zadnji.preizkusov}).${prazne} Padci (node --test):\n${varenIzpis(padciZaPopravek(z.izpis + (z.stderr ? `\n${z.stderr}` : "")), 3500)}`;
  }
  const casMs = ura() - zacetek;
  const sekund = Math.max(1, Math.round(casMs / 1000));
  const imena = [...datoteke.keys()];
  const model = odv.imeModela ? ` Model: ${odv.imeModela}.` : "";
  const en = odv.en === true;
  const uspeh = datotecniUspeh || (zadnji.uspelo && !nezapisane.size);
  const zavrnjenaImena = zavrnjena.size ? (en ? ` Names that are not allowed, so no file has them: ${nastejImena([...zavrnjena], true)}.` : ` Nedovoljena imena, pod katerimi ni datoteke: ${nastejImena([...zavrnjena])}.`) : "";
  let besedilo: string;
  if (datotecniUspeh) {
    besedilo = en
      ? `I wrote the files into the folder ${mapa}: ${imena.join(", ")} (rounds: ${obratov}, time used: ${sekund} s).${zavrnjenaImena}${model}`
      : `Datoteke sem zapisala v mapo ${mapa}: ${imena.join(", ")} (obratov: ${obratov}, porabljen čas: ${sekund} s).${zavrnjenaImena}${model}`;
  } else if (uspeh) {
    besedilo = en
      ? `I did the programming task myself in the folder ${mapa}: ${zadnji.uspelih} of ${zadnji.preizkusov} tests passed in ${zadnji.datotek} ${zadnji.datotek === 1 ? "file" : "files"} (node --test output, exit code 0). Rounds: ${obratov} (fixes: ${obratov - 1}). Time used: ${sekund} s. Files: ${imena.join(", ")}.${zavrnjenaImena}${model}`
      : `Programersko nalogo sem izvedla sama v mapi ${mapa}: uspelo je ${zadnji.uspelih} od ${zadnji.preizkusov} preizkusov v ${zadnji.datotek} ${zadnji.datotek === 1 ? "datoteki" : "datotekah"} (izpis node --test, koda 0). Obratov: ${obratov} (popravkov: ${obratov - 1}). Porabljen čas: ${sekund} s. Datoteke: ${imena.join(", ")}.${zavrnjenaImena}${model}`;
  } else {
    const premaloOpomba = zadnji.koda === 0 && zadnji.padlih === 0 && zadnji.uspelih > 0 && zadnji.uspelih < zahtevano
      ? (en ? ` Required at least ${zahtevano} tests, got ${zadnji.uspelih}.` : ` Zahtevanih je bilo najmanj ${zahtevano} preizkusov, izvedenih pa le ${zadnji.uspelih}.`)
      : "";
    const brez = zadnji.brezPreizkusov.length ? (en ? ` Test files without tests: ${zadnji.brezPreizkusov.join(", ")}.` : ` Datoteke brez preizkusov: ${zadnji.brezPreizkusov.join(", ")}.`) : "";
    const pred = zastarel ? (en ? " (before the last file change)" : " (pred zadnjo spremembo datotek)") : "";
    const izmerjeno = brezTestov
      ? ""
      : zadnji.koda >= 0
      ? (en ? ` Last run${pred}: ${zadnji.uspelih} of ${zadnji.preizkusov} tests passed (exit code ${zadnji.koda}).${premaloOpomba}${brez}` : ` Zadnji tek${pred}: uspelo ${zadnji.uspelih} od ${zadnji.preizkusov} preizkusov (koda ${zadnji.koda}).${premaloOpomba}${brez}`)
      : en ? " The tests did not run." : " Preizkusi se niso pognali.";
    const zakaj = ustavljeno
      ? (en ? ` Stopped: ${varenIzpis(ustavljeno, 400)}.` : ` Ustavljeno: ${varenIzpis(ustavljeno, 400)}.`)
      : nezapisane.size && (brezTestov || zadnji.uspelo)
        ? (en ? ` After ${obratov} rounds (limit ${meja}) not every file was written.` : ` Po ${obratov} obratih (meja ${meja}) niso zapisane vse datoteke.`)
      : zastarel && zadnji.koda === 0 && zadnji.padlih === 0 && zadnji.uspelih >= Math.max(1, zahtevano) && !zadnji.brezPreizkusov.length
        ? (en ? ` After ${obratov} rounds (limit ${meja}) the files changed after the last successful run and the tests have not run on them.` : ` Po ${obratov} obratih (meja ${meja}) so se datoteke po zadnjem uspešnem teku spremenile, preizkusi na njih pa niso tekli.`)
      : brezTestov
        ? (en ? ` After ${obratov} rounds (limit ${meja}) the files were not valid.` : ` Po ${obratov} obratih (meja ${meja}) datoteke niso bile veljavne.`)
        : en ? ` After ${obratov} rounds (limit ${meja}) the tests still fail.` : ` Po ${obratov} obratih (meja ${meja}) preizkusi še ne uspejo.`;
    // datoteka s prejsnjo razlicico na disku je med »Datoteke«; nezapisana je samo njena sprememba
    const skupina = (naDisku: boolean) => {
      const kaj = naDisku ? (en ? "Changes not written" : "Sprememba ni zapisana") : en ? "Not written" : "Nisem zapisala";
      return (Object.keys(RAZLOG_NEZAPISANE) as RazlogNezapisane[]).map((r) => {
        const tu = [...nezapisane].filter(([ime, x]) => x === r && datoteke.has(ime) === naDisku).map(([ime]) => ime);
        return tu.length ? ` ${kaj}: ${nastejImena(tu, en)} (${RAZLOG_NEZAPISANE[r][en ? "en" : "sl"]}).` : "";
      }).join("");
    };
    const manjka = skupina(false) + skupina(true) + zavrnjenaImena;
    const izpis = zadnji.koda >= 0 && zadnji.izpis ? `\n${en ? "Last output (shortened)" : "Zadnji izpis (skrajšan)"}:\n${varenIzpis(zadnji.izpis, 800)}` : "";
    besedilo = en
      ? `I did not finish the programming task in the folder ${mapa}.${zakaj}${manjka}${izmerjeno} Time used: ${sekund} s.${imena.length ? ` Files: ${imena.join(", ")}.` : ""}${model}${izpis}`
      : `Programerske naloge v mapi ${mapa} nisem dokončala.${zakaj}${manjka}${izmerjeno} Porabljen čas: ${sekund} s.${imena.length ? ` Datoteke: ${imena.join(", ")}.` : ""}${model}${izpis}`;
  }
  return { mapa, uspelo: uspeh, obratov, preizkusov: zadnji.preizkusov, uspelih: zadnji.uspelih, casMs, datoteke: imena, besedilo };
}

/**
 * NALOGA-100c A2: meje kode modela poleg roka in kopice V8 - pomnilnik ZUNAJ kopice (Buffer, ArrayBuffer, WebAssembly: prlimit --data),
 * CPU, najvecja datoteka; s systemd --user tudi skupni pomnilnik enote (tudi tmpfs /tmp) in stevilo procesov (TasksMax).
 * Brez prlimit se koda ne pozene (fail-closed). shortcut: brez uporabniskega systemd ni meje stevila procesov (RLIMIT_NPROC steje vse
 * procese lastnika); nadgradnja ob prvem sistemu brez systemd --user.
 */
export const MEJA_POMNILNIKA_MB = 1024;
const NAJVEC_PROCESOV = 64;
const MEJA_CPU_S = 120;
const KVOTA_CPU = "200%";
/** NALOGA-100c B2: uspeh velja do ponovnega zagona; neuspeh samo RAZMIK_PONOVNE_ENOTE_MS (prvi poskus lahko pade zaradi obremenitve). */
const RAZMIK_PONOVNE_ENOTE_MS = 60_000;
let predponaSystemd: { p: Promise<string[]>; cas: number } | null = null;
const preveriEnoto = (p: string[]) => new Promise<boolean>((r) => execFile(p[0]!, [...p.slice(1), "/bin/true"], { timeout: 10_000, windowsHide: true }, (e) => r(!e)));
/** Samo za preizkuse: pozabi izid poskusa systemd-run (preizkus z laznim poskusom ne sme vplivati na prave zagone). */
export function ponastaviOmejitevEnoteZaPreizkus(): void {
  predponaSystemd = null;
}
/** systemd-run --user --scope z mejami (pomnilnik vkljucno s tmpfs, procesi, CPU), ce uporabniski systemd zares zazene enoto; sicer []. */
export async function omejitevEnote(najdi: (ime: string) => string | null, preveri: (p: string[]) => Promise<boolean> = preveriEnoto, zdaj = Date.now()): Promise<string[]> {
  if (predponaSystemd && ((await predponaSystemd.p).length || zdaj - predponaSystemd.cas < RAZMIK_PONOVNE_ENOTE_MS)) return predponaSystemd.p;
  const p = (async () => {
    const sr = najdi("systemd-run");
    if (!sr) return [];
    const ukaz = [sr, "--user", "--scope", "--quiet", "-p", `MemoryMax=${MEJA_POMNILNIKA_MB}M`, "-p", "MemorySwapMax=0", "-p", `TasksMax=${NAJVEC_PROCESOV}`, "-p", `CPUQuota=${KVOTA_CPU}`, "--"];
    return (await preveri(ukaz)) ? ukaz : [];
  })();
  predponaSystemd = { p, cas: zdaj };
  return p;
}

/** Ukaz za zagon [program] z Node v peskovniku z mejami; mapa je v peskovniku SAMO ZA BRANJE (NALOGA-100c CR7/A16). */
async function ukazVPeskovniku(root: string | undefined, mapa: string, dom: string | undefined, program: string[]): Promise<{ ukaz: string[]; node: string; okolje: Record<string, string> } | { napaka: string }> {
  const { najdiNaPoti, ovojPeskovnikaZaMapo } = await import("./claude-naloge.server.ts");
  const { resolveDataDir } = await import("./store.server.ts");
  const najden = najdiNaPoti("node");
  // drugi slepi pregled 100a: kanonicna pot (povezava nvm/volta pod skritim domom v peskovniku ne obstaja)
  const node = najden ? await realpath(najden).catch(() => null) : null;
  if (!node) return { napaka: "programa node ni na poti, zato preizkusov ne morem pognati" };
  // slepi pregled 100a #1: dom je v peskovniku prazen (izpis gre modelu); Node pod domom (nvm) samo za branje
  const domPot = path.resolve(dom ?? homedir());
  // NALOGA-100c CR7/A16: koda preizkusov ne pise v mapo (disk doma, podtaknjene .envrc/.git/hooks); zapisljiv je samo tmpfs /tmp
  const ovoj = await ovojPeskovnikaZaMapo(resolveDataDir(root), {}, mapa, { skrijDom: domPot, beri: [node], samoBranje: true, minimalno: true }); // B1: samo program Node
  if (!ovoj) return { napaka: "peskovnik (bubblewrap) ni na voljo, zato kode ne poganjam (brez peskovnika Lina kode ne izvaja)" };
  const prlimit = najdiNaPoti("prlimit");
  if (!prlimit) return { napaka: "program prlimit ni na voljo, zato kode brez meje pomnilnika ne poganjam" };
  const meje = [prlimit, `--fsize=${NAJVEC_BAJTOV_ZAPISA}`, `--data=${MEJA_POMNILNIKA_MB * 1024 * 1024}`, `--cpu=${MEJA_CPU_S}`, "--core=0"];
  const enota = await omejitevEnote(najdiNaPoti);
  // systemd-run potrebuje vodilo uporabnika; v peskovnik ta naslova ne gresta (osnovaPeskovnika odstrani DBUS_SESSION_BUS_ADDRESS)
  const okolje: Record<string, string> = {};
  for (const k of ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"] as const) if (enota.length && process.env[k]) okolje[k] = process.env[k]!;
  const brezVodila = [...ovoj.slice(0, -1), "--unsetenv", "XDG_RUNTIME_DIR", "--unsetenv", "DBUS_SESSION_BUS_ADDRESS", ovoj.at(-1)!];
  return { ukaz: [...enota, ...brezVodila, ...meje, node, `--max-old-space-size=${MEJA_KOPICE_MB}`, ...program], node, okolje };
}

function zazeniUkaz(u: { ukaz: string[]; node: string; okolje: Record<string, string> }, mapa: string, rok: number): Promise<IzidZagona> {
  const { ukaz, node } = u;
  return new Promise((koncaj) => {
    execFile(ukaz[0]!, ukaz.slice(1), { cwd: mapa, env: { ...u.okolje, HOME: mapa, LANG: "C.UTF-8", PATH: `/usr/bin:/bin:${path.dirname(node)}` }, timeout: rok, maxBuffer: 2_000_000, windowsHide: true }, (e, stdout, stderr) => {
      const koda = e ? (typeof (e as { code?: unknown }).code === "number" ? ((e as { code: number }).code || 1) : 1) : 0;
      koncaj({ koda, izpis: stdout, stderr });
    });
  });
}

/** Privzeti zagon: node --test (TAP) v peskovniku brez omrezja; brez peskovnika, prlimit ali Node se NE pozene. */
async function privzetZagon(root: string | undefined, mapa: string, preizkusi: string[], dom?: string): Promise<IzidZagona | { napaka: string }> {
  const u = await ukazVPeskovniku(root, mapa, dom, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test", "--test-reporter=tap", ...preizkusi]);
  return "napaka" in u ? u : zazeniUkaz(u, mapa, ROK_PREIZKUSOV_MS);
}

/** NALOGA-100c A17: isti ukaz z »node -e 0« (bwrap, prlimit, systemd, Node) - vzrok ali null. */
async function preveriPrivzetZagon(root: string | undefined, mapa: string, dom?: string): Promise<string | null> {
  const u = await ukazVPeskovniku(root, mapa, dom, ["-e", "0"]);
  if ("napaka" in u) return u.napaka;
  const z = await zazeniUkaz(u, mapa, 30_000);
  return z.koda === 0 ? null : `peskovnik se ne zažene (koda ${z.koda}${z.stderr ? `: ${z.stderr.replace(/\s+/g, " ").slice(0, 160)}` : ""})`;
}

// ------------------------------------------------------------------ vstop iz pogovora (asistent-pogovor.server.ts)

type Tekoca = { mapa: string; cilj: string; izvedba: Promise<string> };
// globalThis: enota stanja tudi, ce bi se modul nalozil dvakrat (kot aktivni-klic.ts, N-7)
const tekoce: Map<string, Tekoca> = ((globalThis as { [k: symbol]: Map<string, Tekoca> | undefined })[Symbol.for("lina.programerska.tekoce")] ??= new Map());
const zadnje = new Map<string, Promise<string>>();
let odvisnostiZaPreizkus: Partial<OdvisnostiNaloge> | null = null;
/** Samo za preizkuse: lazni zagon, dom, meje (model ostane iz pogovora, razen ce je podan). */
export function nastaviProgramerskoNalogoZaPreizkus(o: Partial<OdvisnostiNaloge> | null): void {
  odvisnostiZaPreizkus = o;
}
/** U1: programerska naloga iz pogovora, ki zdaj tece (posodobitev je ne prekine); vsaka izvedba je svoj objekt. */
export const tekocaProgramerskaNaloga = (root: string): Readonly<Tekoca> | undefined => tekoce.get(root);
/** Samo za preizkuse: pocaka konec izvedbe v ozadju. */
export async function pocakajProgramerskoNalogo(root: string): Promise<string | null> {
  return (await zadnje.get(root)?.catch(() => null)) ?? null;
}

/**
 * Zacetek samostojne izvedbe brez cakanja na potrditev (vse ostane v omejeni mapi, brez omrezja). Takoj vrne besedilo za pogovor;
 * izid (sestavi koda iz izpisa) gre v pogovor, ko je izvedba koncana (dodaj).
 */
export async function zacniProgramerskoNalogo(
  root: string,
  naloga: string,
  zaznana: ZaznanaNaloga,
  odv: OdvisnostiNaloge,
  dodaj: (besedilo: string) => Promise<void>,
): Promise<string> {
  const o = { ...odv, ...(odvisnostiZaPreizkus ?? {}) } as OdvisnostiNaloge;
  const odprto = odprtiDel(naloga).odprto;
  const zavrni = async (b: string) => {
    if (o.izidObZavrnitvi) await dodaj(b).catch(() => undefined);
    return b;
  };
  const zdaj = tekoce.get(root);
  if (zdaj) return zavrni(o.en ? `I am already doing a programming task in the folder ${zdaj.mapa}. Send the new task when it is finished.` : `Programersko nalogo že izvajam v mapi ${zdaj.mapa}. Novo nalogo pošlji, ko se ta konča.`);
  // slepi pregled 100a #3: zasedeno SINHRONO pred prvim await (dve sporocili hkrati ne pripravita iste mape)
  const zasedeno: Tekoca = { mapa: "(pripravljam mapo)", cilj: naloga, izvedba: Promise.resolve("") };
  tekoce.set(root, zasedeno);
  let p: Awaited<ReturnType<typeof pripraviMapo>>;
  try {
    const meje = o.meje ? await o.meje() : await (async () => {
      const cn = await import("./claude-naloge.server.ts");
      const m = await cn.mejeOrodijOrkestratorja(root);
      // NALOGA-100c A13: nepodpisan ali prazen seznam dovoljenih ne izklopi prepovedanih (strozje: tudi nepodpisane prepovedane)
      return { prepovedane: [...new Set([...m.prepovedane, ...(await cn.prepovedaneBrezPodpisa(root))])], podatki: m.podatki };
    })();
    const kam = zaznana.nejasnaPot ? zaznana : await mapaProgramerske(root, odprto, zaznana.mapa, zaznana.brezTestov === true, o.dom ?? homedir());
    if ("vprasanje" in kam) p = { ok: false, sporocilo: o.en ? kam.vprasanje.en : kam.vprasanje.sl };
    else {
      const pripravi = async () => {
        const r = await pripraviMapo({ ...zaznana, mapa: kam.mapa }, { dom: o.dom, meje, zdaj: new Date(o.ura ? o.ura() : Date.now()), en: o.en });
        if (r.ok) zasedeno.mapa = r.mapa;
        return r;
      };
      // G4: v mapi, ki jo je lastnik povedal, lahko ze dela druga naloga; privzeta mapa je vedno nova
      const { MapaZasedena, vProstoMapo } = await import("./projekt.server.ts");
      p = kam.mapa === null ? await pripravi() : await vProstoMapo(root, { cilj: naloga, mapa: kam.mapa }, pripravi).catch((e: unknown) => {
        if (e instanceof MapaZasedena) return { ok: false as const, sporocilo: e.message };
        throw e;
      });
    }
  } catch (e) {
    tekoce.delete(root);
    throw e;
  }
  if (!p.ok) {
    tekoce.delete(root);
    return zavrni(p.sporocilo);
  }
  const mapa = p.mapa;
  const brezTestov = o.brezTestov ?? zaznana.brezTestov === true;
  // obljubljeni izid prezivi konec Line: po zagonu odprta oznaka pove, da je bilo delo prekinjeno (javiPrekinjeno)
  const zapriDelo = await odpriDelo(root, mapa, o.en === true).catch(() => null);
  const izvedba = izvediProgramerskoNalogo(naloga, mapa, { ...o, root, brezTestov })
    .then((i) => i.besedilo)
    .catch((e: unknown) => {
      const zakaj = varenIzpis(e instanceof Error ? e.message.slice(0, 200) : "neznano", 200);
      return o.en ? `I did not finish the programming task in the folder ${mapa}: internal error (${zakaj}).` : `Programerske naloge v mapi ${mapa} nisem dokončala: notranja napaka (${zakaj}).`;
    })
    .then(async (b) => {
      // NALOGA-100c CR16: dostava se ponovi z ISTIM besedilom (naloga se nikoli ne izvede znova); neuspeh se zapise v dnevnik z izidom
      const zamiki = o.zamikiDostave ?? [1000, 5000, 30_000];
      for (let i = 0; ; i++) {
        const napaka = await dodaj(b).then(() => null, (e: unknown) => e);
        if (!napaka) break;
        if (i >= zamiki.length) {
          console.error(`LINA PROGRAMERSKA NALOGA: izida ni bilo mogoce dodati v pogovor (${napaka instanceof Error ? napaka.name : "napaka"}). Dolzina izida: ${b.length} znakov.`);
          break;
        }
        await new Promise((r) => setTimeout(r, zamiki[i]));
      }
      return b;
    })
    .finally(async () => {
      tekoce.delete(root);
      await zapriDelo?.().catch(() => undefined);
    });
  // isti objekt od priprave do konca: posodobitev po njem prepozna isto nalogo (tekocaProgramerskaNaloga)
  Object.assign(zasedeno, { mapa, izvedba });
  zadnje.set(root, izvedba);
  const enkrat = opombaEnkrat([odprto], !!o.en);
  // lastnik 25. 12. 2026: ob programerski nalogi Lina odpre mapo v Zedu; brez Zeda ali zaslona naloga tece enako naprej.
  // Priprava datotek brez preizkusov (README, nastavitve) ni programiranje: okna ne odpre.
  const vZedu = !brezTestov && await (o.odpriUrejevalnik ? o.odpriUrejevalnik(mapa) : import("./zed.server.ts").then((z) => z.odpriVZedu(mapa, { root, svezaMapa: true }))).catch(() => false);
  // naloga okna ne caka; Lina zapre samo okno, ki ga je odprla sama in ga lastnik ni uporabil
  const zapri = o.zapriUrejevalnik ?? (o.odpriUrejevalnik ? null : async (m: string, konec: Promise<unknown>) => (await import("./zed-okno.server.ts")).zapriKoKoncano(m, konec));
  if (vZedu && zapri) void zapri(mapa, izvedba).catch(() => undefined);
  const zed = vZedu ? (o.en ? " I opened the folder in the Zed editor." : " Mapo sem odprla v urejevalniku Zed.")
    : vZedu === null ? ` ${(await import("./zed.server.ts")).ZED_NI_ODPRT[o.en ? "en" : "sl"]}` : "";
  const zacetek = o.en
    ? (brezTestov
      ? `I am preparing and writing the requested files in the restricted folder ${mapa}. I will report the written files here when finished.`
      : `I am doing the programming task myself in the restricted folder ${mapa} (no network, tests in a sandbox, up to ${o.najvecObratov ?? NAJVEC_OBRATOV} fix rounds). I will report the measured result (number of passed tests and time used) here when it is finished.`)
    : (brezTestov
      ? `Pripravljam in zapisujem datoteke v omejeno mapo ${mapa}. Izid in seznam zapisanih datotek sporočim tukaj, ko bo končano.`
      : `Programersko nalogo izvajam sama v omejeni mapi ${mapa} (brez omrežja, preizkusi v peskovniku, do ${o.najvecObratov ?? NAJVEC_OBRATOV} obratov popravkov). Izmerjen izid (število uspelih preizkusov in porabljen čas) sporočim tukaj, ko je končana.`);
  return enkrat ? `${zacetek}${zed} ${enkrat}` : zacetek + zed;
}
