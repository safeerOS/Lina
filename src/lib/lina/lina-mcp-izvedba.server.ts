/**
 * Lina MCP, stran Line: vticnica <mapa Line>/kanal/lina-mcp.sock (mapa 0700, vticnica 0600) in izvedba orodij v procesu Line.
 *
 * Prijava (kot kanal-claude): zeton iz lina-mcp.json (sifriran z glavnim kljucem), HMAC v obe smeri, Lina dokaze prva. Brez zetona,
 * brez lastnika (gesla) ali na Windows se streznik ne zazene. Preverba argumentov, meje velikosti in stevilo klicev veljajo TU (odjemalca
 * lahko obide vsak proces istega uporabnika).
 *
 * Vrata (ista kot pri Lininih orodjih in lokalnih ukazih): »Ustavi vse« in zaveza (vrataDejanja), stikali »videti« in »upravljati«,
 * nacin (dry-run, ozadje), okolje X11, zaklenjen zaslon, zasebno okno in okno Line (prepovedanoOkno), skrivnost v vpisu.
 * Potrditev: varni ukazi (varenZaGlas: drsenje, navigacijske tipke) na Lininem zaslonu tecejo takoj; vse drugo vrne caka_potrditev, vprasanje sestavi
 * koda in ga doda v pogovor Line, izvede pa se samo po lastnikovi frazi »da, pomočnik« v Lini (lokalni-ukazi.server.ts cakajociKlik; goli »da« ne velja). Odjemalec MCP
 * nima poti do potrditve: ne pise v pogovor kot lastnik, ne more poslati potrdi_klik in ne potrjeno: true (pravilo vticnice OS).
 * naroci_nalogo (27. 12. 2026): predlog naloge gre po isti potrditvi; po frazi stece po poti naloge iz pogovora kot cilj, ki ga ni napisal
 * lastnik (asistent-pogovor zazeniNalogoZunanjegaPomocnika), stanje_naloge pa odjemalcu vrne samo fazo projekta in stalen izid.
 *
 * Dva kljuca (lastnik 20. 12. 2026): vloga visi na PRIJAVLJENI povezavi. Odjemalec jo navede v pozdravu, ker Lina dokaze zeton prva in mora
 * ze takrat vedeti, kateri velja; preveri se samo zeton te vloge (bralni zeton se ne prijavi kot dejanja in obratno). Bralna povezava sme
 * samo stanje_naloge brez zahteve; vse drugo zavrne izvediKlicMcp v prvi vrstici, pred vsakim ucinkom. Kljuca za urejanje ni: vklop MCP,
 * nov zeton in stopnja opazovanja so samo v Lini (requireOwner).
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, lstat, mkdir, unlink } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import casovniki from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { ownerExists, requireOwner } from "./auth.server.ts";
import { ROK_PREDLOGA_IZDAJE_MS } from "./cevovod-izdaje.ts";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { enakoKonstantno, MAPA_KANALA, predolgaPot } from "./kanal-claude.ts";
import { dokazMcp, ID_ZAHTEVE, IZZIV_MCP, KODA_NALOGE, NAJVEC_OKEN, NAJVEC_SLIKE_B, NAJVEC_V_VRSTI, NAJVEC_VRSTICA_ZAHTEVE, nastavitveOdjemalcev, razberiKlic, REZERVA_VRSTE_MS, RezalnikVrstic, ROK_KLICA_MS, ROK_PRIJAVE_MS, veljavenIdKlica, vMeji, type IzidMcp, type KlicMcp, type NastavitveMcp, type VlogaMcp } from "./lina-mcp.ts";
import { dopolniBralniZetonMcp, potVticniceMcp, preberiZetonMcp, zapisiZetonMcp } from "./lina-mcp.server.ts";
import { cakajPotrditevMcp, izvediLokalniUkaz, cakaPotrditevLokalnih, jeJavenGostitelj, klikMcp, projektNalogeMcp, seIzvajaMcp, stanjePotrditveMcp, umakniPotrditevMcp, type IzidLokalnega, type OdvisnostiLokalnih, type UkazMcp } from "./lokalni-ukazi.server.ts";
import { premostiPotrditevMcp } from "./mcp-vprasanja.server.ts";
import { CAKAJOCA_LISTINA, ROK_LISTINE_V_POGOVORU_MS, type CakajocaListina } from "./listina-pogovor.server.ts";
import { CAKA_N8N_MS } from "./n8n.ts";
import { okoljeLininegaZaslona } from "./navidezni-zaslon.server.ts";
import { ovijPodatek } from "./orkestrator.ts";
import { PAKET_PREDLOG_MS } from "./paket-klepet.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { jeLokalnoVprasanje, jePonudbaPotrditve } from "./ponudba-potrditve.ts";
import { ziva } from "./povezava-os.server.ts";
import { readJsonFile, resolveDataDir } from "./store.server.ts";
import { kontekstUpravljanja, kratko, nacinUpravljanja, prepovedanoOkno, privzetiIzvajalec, skriptaAtspi } from "./upravljanje-zaslona.server.ts";
import { preveriSliko, vrsticaZasebno } from "./varovalo-slike.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { ROK_VPRASANJA_MS } from "./vprasanja-agentov.ts";
import { datotekaPaketa } from "./viri-paketa.server.ts";
import { opisZadetkov, zakrijZaPosiljanje } from "./varovala-agentov.ts";
import { ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";
import { konecZankeZaMcp, stanjeZankeZaMcp, type KonecZanke, type ZankaZaMcp } from "./zanka-zaslona.server.ts";

export type OdvMcp = OdvisnostiLokalnih & {
  /** DISPLAY in XAUTHORITY Lininega zaslona (privzeto okoljeLininegaZaslona); null = ni vklopljen. */
  linZaslon?: () => { DISPLAY: string; XAUTHORITY: string } | null;
  /** Vprasanje za lastnika na konec pogovora Line (privzeto dodajSporociloLine z izVirov). */
  sporociLastniku?: (root: string, besedilo: string) => Promise<void>;
  /** Zadnje Linino sporocilo v pogovoru in njegov cas ISO (privzeto preberiZgodovino). */
  zadnjeLinino?: (root: string) => Promise<{ besedilo: string; cas: string } | undefined>;
  /** Premor med branji stanja pri cakaj_s (privzeto casovnik, ki ne drzi procesa); preizkusi ga zamenjajo. */
  pocakaj?: (ms: number) => Promise<unknown>;
  /** Zanka na Lininem zaslonu za mapo (privzeto zanka te mape v procesu Line); preizkusi vbrizgajo svojo. Vedno samo njena ozka dostopa. */
  zanka?: (root: string) => ZankaZaMcp | undefined;
};

/** Seja klica: vloga prijavljene povezave, signal zaprte povezave in ali je klic v vrstah cakal predolgo (odjemalec izida ne caka vec). */
export type SejaMcp = { vloga?: VlogaMcp; signal?: AbortSignal; zastarel?: () => boolean };
const BRALNI_KLJUC = "Bralni ključ: dovoljeno je samo stanje_naloge brez zahteva (koda in faza naloge na Lininem zaslonu ter čakanje na njen konec). Nič ni izvedeno in lastnik ni vprašan.";
const ZASTAREL: IzidMcp = { koda: "napaka", besedilo: "Klic je predolgo čakal v vrsti: NI bil izveden in lastnik ni bil vprašan. Lahko ga pošljete znova." };
/** Premor med branji stanja pri cakanju na zahteva: casovnik, ki procesa ne drzi (ref: false). */
export const spanjeCakanja = (ms: number): Promise<unknown> => casovniki.setTimeout(ms, undefined, { ref: false });

const zavrnjeno = (besedilo: string, nezaupano = false): IzidMcp => ({ koda: "zavrnjeno", besedilo, ...(nezaupano ? { nezaupano } : {}) });
const razlog = (i: unknown) => (typeof (i as { napaka?: unknown } | null)?.napaka === "string" ? (i as { napaka: string }).napaka : "Ni dovoljeno.");
const ovij = (ime: string, s: string) => ovijPodatek(`lina-mcp ${ime}`, s, zakrijZnaneSkrivnosti).besedilo;

/** Dejanja MCP, ki cakajo potrditev (ID -> ukaz); stanje_naloge jih bere. */
const zahteve = new Map<string, { root: string; ukaz: object; cas: number }>();
const NAJVEC_ZAHTEV = 50;
function zapomni(root: string, ukaz: object): string {
  const id = `m-${randomBytes(9).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "0").slice(0, 12)}`;
  zahteve.set(id, { root, ukaz, cas: Date.now() });
  while (zahteve.size > NAJVEC_ZAHTEV) zahteve.delete(zahteve.keys().next().value as string);
  return id;
}

/**
 * Pokazana vprasanja zadnje ure: isto dejanje, ki ga lastnik ni potrdil, se nekaj minut ne vprasa znova, vseh vprasanj pa je na uro omejeno
 * (sicer bi odjemalec lastnika utrudil do potrditve).
 */
const ponudbe = new Map<string, Array<{ cas: number; kljuc: string; ukaz: object }>>();
export const PREMOR_PONUDBE_MS = 5 * 60_000;
/**
 * Hkratnih cakanj stanje_naloge (cakaj_s) na mapo ZA VSAKO VLOGO posebej; nad tem klic odgovori takoj. Meji sta loceni, da bralni kljuc
 * (cakanje na kodo) ne zasede mest kljucu za dejanja (cakanje na zahteva in na kodo) in obratno. Njuna vsota ne presega meje cakalcev
 * zanke (NAJVEC_CAKALCEV v zanka-zaslona.server.ts), zato tudi tam ena vloga ne izrine druge.
 */
export const NAJVEC_CAKANJ = 4;
export const NAJVEC_CAKANJ_BRANJA = 4;
export const NAJVEC_PONUDB_NA_URO = 20;
const svezePonudbe = (root: string) => (ponudbe.get(root) ?? []).filter((p) => Date.now() - p.cas < 3_600_000);

const privzetoZadnje = async (root: string) => [...(await (await import("./asistent-pogovor.server.ts")).preberiZgodovino(root))].reverse().find((s) => s.vloga === "lina");
const privzetoSporoci = async (root: string, b: string) => (await import("./asistent-pogovor.server.ts")).dodajSporociloLine(root, b, { izVirov: true });

type Okno = { xid: string; razred: string; naslov: string; neznano: boolean };
/** Vrstica xwininfo -root -tree: zamik, id, naslov (ali brez), instanca in razred, mere. */
const VRSTICA_DREVESA = /^(\s+)(0x[0-9a-fA-F]{1,10}) (?:"(.*)"|\(has no name\)): \((?:"[^"]*" "([^"]*)")?\)\s+(\d+)x(\d+)[+-]/;

/**
 * Okna na Lininem zaslonu (okolje izrecno: nikoli lastnikov :0, tudi ce se zaslon vmes ustavi). Zaslon nima upravljalnika oken, zato
 * drevo X11 in ne _NET_CLIENT_LIST. Okno brez razreda steje samo na vrhu drevesa, vecje od pomoznih 10x10 in brez znanega okna v sebi
 * (neznano); vrstica, ki je ni mogoce razbrati (npr. nova vrstica v naslovu), je neznano okno.
 */
async function oknaZaslona(k: ReturnType<typeof kontekstUpravljanja>, env: NodeJS.ProcessEnv): Promise<Okno[] | string> {
  const xw = k.program("xwininfo");
  if (!xw) return "Manjka program xwininfo. Namestite ga sami: sudo apt install x11-utils (Lina ne namešča paketov).";
  const izpis = await k.izvedi(xw, ["-root", "-tree"], { timeout: 5000, env }).then((r) => k.besedilo(r.stdout)).catch(() => null);
  const glava = izpis?.search(/^\s+\d+ child(?:ren)?[:.]/m) ?? -1;
  if (izpis === null || glava < 0) return "Oken na Lininem zaslonu ni mogoče prebrati (xwininfo).";
  const okna: Okno[] = [];
  let vrh: number | null = null;
  for (const v of izpis.slice(glava).split("\n").slice(1)) {
    if (!v.trim() || /^\s+\d+ child(?:ren)?[:.]\s*$/.test(v)) continue;
    const m = VRSTICA_DREVESA.exec(v);
    if (!m) { okna.push({ xid: "?", razred: "", naslov: "", neznano: true }); continue; }
    const zamik = m[1]!.length;
    vrh ??= zamik;
    const razred = m[4] ?? "";
    const prejsnje = okna.at(-1);
    if (razred) {
      // okvir brez razreda dobi pomen iz okna v sebi
      if (zamik > vrh && prejsnje?.neznano && prejsnje.xid !== "?") okna.pop();
      okna.push({ xid: String(parseInt(m[2]!, 16)), razred, naslov: m[3] ?? "", neznano: false });
    } else if (zamik === vrh && (Number(m[5]) > 10 || Number(m[6]) > 10)) {
      okna.push({ xid: String(parseInt(m[2]!, 16)), razred: "", naslov: "", neznano: true });
    }
  }
  return okna;
}
const skrito = (o: Okno) => o.neznano || prepovedanoOkno(o.razred, o.naslov);

/** Vsa okna Lininega zaslona skozi varovalo slike (PID pove streznik X); null = slika sme, sicer besedilo brez slike. */
async function varovaloMcp(k: ReturnType<typeof kontekstUpravljanja>, env: NodeJS.ProcessEnv, okna: Okno[], root: string, skripta?: string): Promise<string | null> {
  // prazen zaslon: na sliki ni nicesar zasebnega
  if (!okna.length) return null;
  const pidi = await k.pidiOken(okna.map((o) => o.xid));
  const s = okna.map((o, i) => ({ pid: pidi[i]!, naslov: o.naslov, razred: o.razred }));
  // okno brez PID ni mogoce preveriti: varovalo ga steje kot neznano (pid 0 = slike ni)
  const p = await preveriSliko({
    izvedi: k.izvedi, python: k.python(), skripta: skripta ?? skriptaAtspi(), env, jezik: () => razresiJezikUporabnika(root),
    // ista aplikacija z istim naslovom se pregleda enkrat
    okna: [...new Map(s.map((w) => [`${w.pid}\t${w.naslov}\t${w.razred}`, { pid: Number.isInteger(w.pid) && w.pid > 0 ? w.pid : 0, naslov: w.naslov, razred: w.razred }])).values()],
  });
  return p.slika ? null : p.besedilo;
}

/** Vrata pred dejanjem (enaka kot v izvediLokalniUkaz): okolje, stikali, dry-run, zaklep. null = naprej. */
async function predDejanjem(k: ReturnType<typeof kontekstUpravljanja>, ime: string): Promise<IzidMcp | null> {
  const r = k.okoljeRazlog();
  if (r) return zavrnjeno(r);
  const off = await k.stikali(true);
  if (off) return zavrnjeno(razlog(off));
  const suho = await k.suhoZagon(`MCP ${ime}`, { namen: `MCP ${ime}` }, true, true);
  if (suho) return "ok" in suho && suho.ok ? { koda: "dry_run", besedilo: suho.rezultat } : zavrnjeno(razlog(suho));
  const zaklep = await k.zaklep();
  return zaklep ? zavrnjeno(zaklep) : null;
}

const izLokalnega = (ime: string, iz: IzidLokalnega): IzidMcp =>
  iz.ok ? { koda: "ok", besedilo: iz.izVirov ? ovij(ime, iz.rezultat) : iz.rezultat, ...(iz.izVirov ? { nezaupano: true } : {}) } : zavrnjeno(iz.izVirov ? ovij(ime, iz.napaka) : iz.napaka, iz.izVirov === true);

/** Izvede en preverjen klic v procesu Line. */
export async function izvediKlicMcp(dir: string | undefined, klic: KlicMcp, odv: OdvMcp = {}, prekinjeno: () => boolean = () => false, seja: SejaMcp = {}): Promise<IzidMcp> {
  // bralni kljuc: seznam dovoljenega (ne prepovedanega), pred vsem drugim; zavrnitev ne pusti sledi (brez zahteve, vprasanja, programa, zapisa ponudbe)
  if (seja.vloga === "branje" && !(klic.orodje === "stanje_naloge" && klic.zahteva === undefined)) return zavrnjeno(BRALNI_KLJUC);
  const root = resolveDataDir(dir);
  const k = kontekstUpravljanja(root, odv);
  if (klic.orodje === "stanje_naloge") return stanje(root, k, klic, odv, prekinjeno, seja.signal, seja.vloga === "branje");
  if (await ustavljenoVse(root)) return zavrnjeno("Lastnik je ustavil vse (»Ustavi vse«): nič ni izvedeno.");

  if (klic.orodje === "seznam_oken" || klic.orodje === "posnetek_zaslona") {
    const z = (odv.linZaslon ?? okoljeLininegaZaslona)();
    if (!z) return zavrnjeno("Linin navidezni zaslon ni vklopljen (lastnik ga vklopi v Lini); lastnikovega zaslona MCP ne vidi.");
    const off = await k.stikali(false, false);
    if (off) return zavrnjeno(razlog(off));
    const env = { ...k.ozkoOkolje(), ...z };
    const okna = await oknaZaslona(k, env);
    if (typeof okna === "string") return zavrnjeno(okna);
    if (klic.orodje === "seznam_oken") {
      const vrstice = okna.slice(0, NAJVEC_OKEN).map((o) => (skrito(o) ? `- id ${o.xid}: (zasebno, neznano ali okno Line; naslov skrit)` : `- id ${o.xid}: ${kratko(o.razred, 80)} - ${kratko(o.naslov, 200)}`));
      return { koda: "ok", besedilo: ovij("seznam_oken", vrstice.length ? vrstice.join("\n") : "(na Lininem zaslonu ni oken)"), nezaupano: true };
    }
    // posnetek zajame slikovne pike celega zaslona: zasebno ali neznano okno kjerkoli = brez posnetka
    if (okna.some(skrito)) return zavrnjeno(`${await vrsticaZasebno(() => razresiJezikUporabnika(root))} (Na Lininem zaslonu je zasebno, neznano ali Linino okno.)`);
    const imp = k.program("import");
    if (!imp) return zavrnjeno("Manjka program import (ImageMagick). Namestite ga sami: sudo apt install imagemagick (Lina ne namešča paketov).");
    const png = await k.izvedi(imp, ["-silent", "-window", "root", "png:-"], { timeout: 20_000, maxBuffer: 4 * NAJVEC_SLIKE_B, env }).then((r) => r.stdout).catch(() => null);
    if (!png || !(png.length > 8 && png[0] === 0x89 && png.subarray(1, 4).toString("ascii") === "PNG")) return { koda: "napaka", besedilo: "Posnetek ni uspel." };
    if (png.length > NAJVEC_SLIKE_B) return { koda: "prevelik", besedilo: `Posnetek ima ${png.length} B (meja ${NAJVEC_SLIKE_B} B).` };
    // 0.2.51 varovalo slike: polje gesla ali neznano drevo v katerem koli oknu = slike ni, gre drevo brez gesel
    const v = await varovaloMcp(k, env, okna, root, odv.skripta);
    if (v) return { koda: "ok", besedilo: ovij("posnetek_zaslona", v), nezaupano: true };
    // pregled 0.2.51 D: seznam oken po varovalu mora biti enak kot ob posnetku (novo okno ali nov naslov = slika ni preverjena)
    const po = await oknaZaslona(k, env);
    const podpis = (s: Okno[]) => s.map((o) => `${o.xid}\t${o.razred}\t${o.naslov}\t${o.neznano}`).join("\n");
    if (typeof po === "string" || podpis(po) !== podpis(okna)) return zavrnjeno("Okna na Lininem zaslonu so se med posnetkom zamenjala: posnetka ni.");
    return { koda: "ok", besedilo: `Posnetek Lininega zaslona ${z.DISPLAY} (${okna.length} oken).`, slika: png.toString("base64"), nezaupano: true };
  }

  // eno dejanje naenkrat: preverba »lastnik ze odloca« in novo vprasanje se ne smeta prepletati med povezavami
  const delo = vrstaDejanj.then(() => dejanje(root, k, klic, odv, seja.zastarel ?? (() => false)));
  vrstaDejanj = delo.catch(() => undefined);
  return delo;
}
let vrstaDejanj: Promise<unknown> = Promise.resolve();

type KlicDejanja = Exclude<KlicMcp, { orodje: "stanje_naloge" | "seznam_oken" | "posnetek_zaslona" }>;

/**
 * Najdaljsi rok ponudb v pogovoru, ki jih iz besedila ni mogoce lociti (naloga, gradnja, n8n, izdaja, paket, orkestrator). Listina ima svoj
 * zapis. claude-naloge in gradnje-github smejo uvoziti samo dolocene datoteke (njuna preizkusa), zato njun rok primerja lina-mcp.test.ts.
 */
export const ROK_PONUDBE_MS = Math.max(CAKA_N8N_MS, ROK_PREDLOGA_IZDAJE_MS, PAKET_PREDLOG_MS, ROK_VPRASANJA_MS);

/** Ali lastnik ze odloca: cakajoci klik ali zadnje Linino sporocilo, ki ga je se mogoce potrditi. Potekla ponudba MCP ne zapira. */
async function lastnikOdloca(root: string, odv: OdvMcp): Promise<boolean> {
  if (cakaPotrditevLokalnih(root)) return true;
  const zadnje = await (odv.zadnjeLinino ?? privzetoZadnje)(root);
  // rok lokalnega vprasanja (klik, snemanje, program, MCP) steje cakaPotrditevLokalnih, po njem besedilo ne velja vec
  if (!zadnje || jeLokalnoVprasanje(zadnje.besedilo) || !jePonudbaPotrditve(zadnje.besedilo)) return false;
  const listina = await readJsonFile<CakajocaListina>(root, CAKAJOCA_LISTINA).catch(() => null);
  const rok = listina?.linaCas === zadnje.cas ? ROK_LISTINE_V_POGOVORU_MS : ROK_PONUDBE_MS;
  // neberljiv cas ali cas dlje v prihodnosti (premaknjena ura) ne zapre poti za vedno
  return Math.abs(Date.now() - Date.parse(zadnje.cas)) <= rok;
}

async function dejanje(root: string, k: ReturnType<typeof kontekstUpravljanja>, klic: KlicDejanja, odv: OdvMcp, zastarel: () => boolean): Promise<IzidMcp> {
  // vrsta dejanj je skupna vsem povezavam: klic, ki je v njej docakal rok odjemalca ali konec svoje povezave (izklop MCP, nov zeton), se ne izvede
  if (zastarel()) return ZASTAREL;
  const zeOdloca = zavrnjeno("Lastnik v Lini že odloča o drugem vprašanju; poskusi, ko odgovori ali ko vprašanje poteče.");
  // odjemalec ne zamenja vprasanja, na katero lastnik ravno odgovarja, in ne premakne okna pod njim
  if (await lastnikOdloca(root, odv)) return zeOdloca;
  const vsebina = klic.orodje === "vpisi_besedilo" ? klic.besedilo : klic.orodje === "naroci_nalogo" ? klic.naloga : klic.orodje === "odpri_naslov" ? klic.url : klic.orodje === "takojsnji_ukaz" ? JSON.stringify(klic.ukaz) : "";
  // shortcut: vhod "kanal-claude" (VhodDejanja in VEZAVE v zaveza-vrata.test.ts sta varovani datoteki); lasten vhod "lina-mcp" po lastnikovem »da«
  const vrata = await vrataDejanja(root, "kanal-claude", `lina-mcp ${klic.orodje}`, vsebina);
  if (vrata.odlocitev !== "dovoli") return zavrnjeno(vrata.besedilo || "Linina zaveza: dejanje ni dovoljeno.");
  // predlog naloge ni dejanje na zaslonu: stikali zaslona (videti, upravljati), okolje X11 in dry-run zanj ne veljajo (tudi za nalogo, ki jo
  // lastnik vpise sam, ne); velja zaklep lastnikove seje, ker mora lastnik predlog prebrati in potrditi
  const pred = klic.orodje === "naroci_nalogo" ? await predNalogo(root, k) : await predDejanjem(k, klic.orodje);
  if (pred) return pred;

  // takoj samo na Lininem zaslonu; na lastnikovem tudi Linin model vsako okno in dejanje vprasa (»Dovoli enkrat«)
  const zaslon = (odv.linZaslon ?? okoljeLininegaZaslona)();
  const naLininem = !!zaslon;
  // brez vprasanja: vsak program tik pred zagonom preveri, da je cilj se vedno Linin zaslon (ugasnjen zaslon = okolje pade na lastnikovega)
  const samoLinin: OdvMcp = {
    ...odv,
    izvedi: (p, a, o) => (zaslon && o?.env?.DISPLAY === zaslon.DISPLAY ? (odv.izvedi ?? privzetiIzvajalec)(p, a, o) : Promise.reject(new Error("Linin zaslon ni vec cilj"))),
  };
  // takojsnje dejanje nima vprasanja: zadnja preverba roka in povezave je tu (pred tem je bilo vec klicev await)
  if (zastarel()) return ZASTAREL;
  if (klic.orodje === "stevilke_elementov" && naLininem) return izLokalnega(klic.orodje, await izvediLokalniUkaz(root, { vrsta: "stevilke" }, samoLinin));
  if (klic.orodje === "takojsnji_ukaz" && klic.varen && (naLininem || klic.ukaz.vrsta === "skrij_stevilke")) return izLokalnega(klic.orodje, await izvediLokalniUkaz(root, klic.ukaz, klic.ukaz.vrsta === "skrij_stevilke" ? odv : samoLinin));

  let u: UkazMcp;
  let opis: string;
  let okno: { xid: string; pid: number; zagon: string; naslov?: string } | null = null;
  if (klic.orodje === "naroci_nalogo") {
    const z = zakrijZaPosiljanje(klic.naloga).zadetki;
    if (z.length) return zavrnjeno(`Besedilo vsebuje skrivnost (${opisZadetkov(z)}): Lina predloga ne sprejme.`);
    u = { vrsta: "naloga_mcp", besedilo: klic.naloga };
    opis = `predlog naloge za Lino (besedilo je napisal zunanji pomočnik, ne vi; po potrditvi teče kot Linina naloga): »${klic.naloga}«`;
  } else if (klic.orodje === "klikni_element") {
    const v = klikMcp(root, klic.stevilka);
    if ("napaka" in v) return zavrnjeno(v.napaka);
    ({ ukaz: u, opis, okno } = v);
  } else if (klic.orodje === "vpisi_besedilo") {
    const z = zakrijZaPosiljanje(klic.besedilo).zadetki;
    if (z.length) return zavrnjeno(`Besedilo vsebuje skrivnost (${opisZadetkov(z)}): Lina ga ne vnese.`);
    u = { vrsta: "vpisi", besedilo: klic.besedilo };
    opis = `vpis ${klic.besedilo.length} znakov: »${klic.besedilo}«`;
  } else if (klic.orodje === "odpri_naslov") {
    u = { vrsta: "odpri_url", url: klic.url };
    opis = `odpiranje naslova ${klic.url}`;
  } else if (klic.orodje === "stevilke_elementov") {
    u = { vrsta: "stevilke" };
    opis = "branje elementov (gumbi, polja, napisi)";
  } else if (klic.ukaz.vrsta === "tipke" || klic.ukaz.vrsta === "odpri" || klic.ukaz.vrsta === "drsi") {
    u = klic.ukaz;
    opis = u.vrsta === "tipke" ? `pritisk tipk ${u.tipke}` : u.vrsta === "drsi" ? `drsenje ${u.dy < 0 ? "gor" : "dol"}` : `odpiranje: ${klic.ukaz.vrsta === "odpri" ? klic.ukaz.kaj : ""}`;
  } else {
    return { koda: "neveljavno", besedilo: "Ukaz ni podprt." };
  }
  // isto dejanje = orodje in vsebina brez naslova okna (ta se lahko spreminja sam)
  const kljuc = createHash("sha256").update(`${klic.orodje}\n${opis}`).digest("hex");
  if (u.vrsta === "tipke" || u.vrsta === "vpisi" || u.vrsta === "stevilke") {
    // lastnik potrdi dejanje v TEM oknu: ime gre v vprasanje, izvedba pa preveri isto okno
    const o = await k.oknoVOspredju();
    if (typeof o === "string") return zavrnjeno(o);
    if (prepovedanoOkno(o.razred, o.naslov)) return zavrnjeno("Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja.");
    const zagon = await k.zagonProcesa(o.pid);
    if (!zagon) return zavrnjeno("Procesa okna ni mogoče preveriti.");
    okno = { xid: o.xid, pid: o.pid, zagon, naslov: o.naslov };
    opis += ` v oknu »${kratko(o.razred, 40)} – ${kratko(o.naslov, 80)}«`;
  }
  const prej = svezePonudbe(root);
  if (prej.length >= NAJVEC_PONUDB_NA_URO) return zavrnjeno("Preveč vprašanj za lastnika v eni uri; poskusi pozneje.");
  if (prej.some((p) => p.kljuc === kljuc && Date.now() - p.cas < PREMOR_PONUDBE_MS && stanjePotrditveMcp(root, p.ukaz).stanje === "ni_potrjeno")) return zavrnjeno("Lastnik tega dejanja pravkar ni potrdil; istega ne vprašaj znova nekaj minut.");
  // DNS sele po omejitvah: poizvedba za ime, ki ga izbere odjemalec, gre v omrezje pred lastnikovo potrditvijo
  if (u.vrsta === "odpri_url" && !(await jeJavenGostitelj(u.url, odv))) return zavrnjeno("Naslov kaže v zasebno omrežje ali ga ni mogoče razrešiti.");
  // od prve preverbe je minilo vec klicev await: Lina je lahko medtem kaj vprasala (pogovor), lastnik pa dal svoj ukaz (cakajPotrditevMcp)
  if (await lastnikOdloca(root, odv)) return zeOdloca;
  // zadnja preverba roka in povezave pred vprasanjem: lastnik ne sme dobiti vprasanja za klic, ki ga je odjemalec ze odpisal
  if (zastarel()) return ZASTAREL;
  const vprasanje = cakajPotrditevMcp(root, u, opis, okno);
  if (!vprasanje) return zeOdloca;
  // shramba vprasanj: racunalnik in telefon vidita isto cakanje; izvedba ostane pri frazi ali lastnikovem Dovoli z geslom
  premostiPotrditevMcp(root, u, vprasanje, odv);
  // vprasanje (besedilo odjemalca v njem je podatek) gre v pogovor Line; lastnik odgovori s frazo ali karkoli drugega (= ne)
  try {
    await (odv.sporociLastniku ?? privzetoSporoci)(root, vprasanje);
  } catch {
    umakniPotrditevMcp(root, u);
    return { koda: "napaka", besedilo: "Vprašanja ni bilo mogoče pokazati lastniku; nič ni izvedeno." };
  }
  ponudbe.set(root, [...prej, { cas: Date.now(), kljuc, ukaz: u }]);
  // med zapisom v pogovor je lastnik lahko dal svoj ukaz: njegovo vprasanje je zamenjalo to
  if (stanjePotrditveMcp(root, u).stanje === "ni_potrjeno") return zavrnjeno("Lastnik je medtem začel nekaj drugega; dejanje ne čaka več in ni izvedeno.");
  if (u.vrsta === "naloga_mcp") predane.set(root, u);
  const zahteva = zapomni(root, u);
  return { koda: "caka_potrditev", zahteva, besedilo: "Dejanje čaka lastnikovo potrditev v Lini (1 minuta). Stanje: stanje_naloge z zahteva.", nezaupano: true };
}

/** Zadnja predana naloga odjemalca MCP na mapo (naroci_nalogo): dokler caka lastnika (fraza, zagon, listina), nove ni. */
const predane = new Map<string, object>();
const fazaPredane = async (root: string, ukaz: object): Promise<string | undefined> => {
  const pid = projektNalogeMcp(ukaz);
  return pid ? (await (await import("./projekt.server.ts")).preberiProjekt(root, pid).catch(() => null))?.faza : undefined;
};
/** Kratek STALEN izid po fazi projekta: odjemalec ne dobi cilja, mape, meril, poteka ali odgovora naloge (lastnik 20. 12. 2026). */
const IZID_PREDANE: Record<string, string> = {
  razumem: "Lina pripravlja nalogo.", "cakam-listino": "Čaka lastnikovo potrditev listine v Lini.", izvajam: "Naloga teče.", preverjam: "Lina preverja izid.",
  "cakam-lastnika": "Čaka lastnika v Lini.", narejeno: "Narejeno; izid vidi lastnik v Lini.", "ni-narejeno": "Ni narejeno; razlog vidi lastnik v Lini.",
  "ni-zagnano": "Lina naloge ni začela; razlog vidi lastnik v Lini. Predloga ne pošiljaj znova brez lastnika.",
};
/** Vrata pred predlogom naloge: vklopljen orkestrator, zaklep lastnikove seje in najvec ena predana naloga, ki se caka lastnika. */
async function predNalogo(root: string, k: ReturnType<typeof kontekstUpravljanja>): Promise<IzidMcp | null> {
  if (!(await (await import("./orkestrator.server.ts")).jeOrkestratorVklopljen(root))) return zavrnjeno("Linine samostojne naloge so izklopljene (lastnik jih vklopi v Lini): predlog ni sprejet.");
  const zaklep = await k.zaklep(true);
  if (zaklep) return zavrnjeno(zaklep);
  const prej = predane.get(root);
  if (prej && (seIzvajaMcp(prej) || (await fazaPredane(root, prej)) === "cakam-listino")) return zavrnjeno("Prejšnja predana naloga še čaka lastnika v Lini; nove ne sprejmem, dokler ne odloči.");
  return null;
}

/** Hkratna cakanja na mapo in vlogo (zahteva in koda skupaj) in korak branja stanja zahteve (brez vrtenja v prazno). */
const cakanja = new Map<string, number>();
const KORAK_CAKANJA_MS = 300;
/** Zasede mesto cakanja za mapo in vlogo; null = meja te vloge je dosezena (klic odgovori takoj). Vrne sprostitev. */
function zasediCakanje(root: string, branje: boolean): (() => void) | null {
  // locilo NUL: pot mape ga ne more vsebovati
  const kljuc = `${branje ? "branje" : "dejanja"}\0${root}`;
  const hkrati = cakanja.get(kljuc) ?? 0;
  if (hkrati >= (branje ? NAJVEC_CAKANJ_BRANJA : NAJVEC_CAKANJ)) return null;
  cakanja.set(kljuc, hkrati + 1);
  return () => {
    const ostane = (cakanja.get(kljuc) ?? 1) - 1;
    if (ostane > 0) cakanja.set(kljuc, ostane);
    else cakanja.delete(kljuc);
  };
}

/**
 * Stanje ene kode naloge na Lininem zaslonu: koda, faza in kratek izid (nic drugega: brez cilja, opisa, poteka, oken in zetona odgovora).
 * S cakaj_s caka na DOGODEK konca te kode (brez ankete), do roka ali do zaprte povezave (signal). Neznana, pokvarjena ali koda iz
 * prejsnjega zagona Line: takoj »Neznana koda.« (cakanja ni, cas odgovora ne pove nic). Izid je stalno besedilo zanke (ozka oblika:
 * zanka-zaslona.server.ts) in tu se enkrat ena vrstica (prelom vrstice bi lahko ponaredil vrstico »faza:«).
 * »Ustavi vse« tega branja NE zavrne: stanje je samo branje, po »Ustavi vse« pa je prav faza (ustavljeno) tisto, kar agent potrebuje;
 * cakanje se konca, ko zanka ustavitev zabelezi (dogodek) ali ob roku cakaj_s, vedno z resnicno fazo.
 */
async function stanjeKode(root: string, koda: string, cakajS: number | undefined, odv: OdvMcp, signal: AbortSignal | undefined, branje: boolean): Promise<IzidMcp> {
  const konec = (ms: number, s?: AbortSignal) => konecZankeZaMcp(root, koda, ms, s, odv.zanka?.(root));
  const oblika = (z: KonecZanke): IzidMcp => (z.znana ? { koda: "ok", besedilo: `koda: ${z.koda}\nfaza: ${z.faza}\nizid: ${z.izid.replace(/\s+/g, " ").trim() || "-"}`, nezaupano: true } : { koda: "neveljavno", besedilo: "Neznana koda." });
  if (!KODA_NALOGE.test(koda)) return oblika({ koda: "", faza: "miruje", izid: "", znana: false });
  const sprosti = cakajS ? zasediCakanje(root, branje) : null;
  // brez cakaj_s ali nad mejo cakanj: trenutno stanje takoj (rok 0)
  if (!cakajS || !sprosti) return oblika(await konec(0));
  try {
    return oblika(await konec(cakajS * 1000, signal));
  } finally {
    sprosti();
  }
}

async function stanje(root: string, k: ReturnType<typeof kontekstUpravljanja>, { zahteva, koda, cakajS }: Extract<KlicMcp, { orodje: "stanje_naloge" }>, odv: OdvMcp, prekinjeno: () => boolean, signal?: AbortSignal, samoBranje = false): Promise<IzidMcp> {
  if (koda !== undefined) return stanjeKode(root, koda, cakajS, odv, signal, samoBranje);
  if (zahteva) {
    const neznana: IzidMcp = { koda: "neveljavno", besedilo: "Neznana zahteva." };
    const z = zahteve.get(zahteva);
    // neznana ali tuja zahteva nikoli ne caka (cas odgovora ne pove, ali ID obstaja drugje)
    if (!z || z.root !== root || !ID_ZAHTEVE.test(zahteva)) return neznana;
    // cakaj_s (zamisel: task_wait v muse4ai, MIT): samo bere stanje; ne potrdi, ne vprasa znova, ne podaljsa roka in ne bere pogovora
    const caka = () => zahteve.get(zahteva) === z && (stanjePotrditveMcp(root, z.ukaz).stanje === "caka_potrditev" || seIzvajaMcp(z.ukaz));
    const sprosti = cakajS && caka() ? zasediCakanje(root, samoBranje) : null;
    if (cakajS && sprosti) {
      try {
        // meja je stevilo korakov, ne ura: premaknjena ura cakanja ne podaljsa
        for (let i = Math.ceil((cakajS * 1000) / KORAK_CAKANJA_MS); i > 0 && caka() && !prekinjeno(); i--) {
          await (odv.pocakaj ?? spanjeCakanja)(KORAK_CAKANJA_MS);
          if (await ustavljenoVse(root)) return zavrnjeno("Lastnik je ustavil vse (»Ustavi vse«).");
        }
      } finally {
        sprosti();
      }
      if (zahteve.get(zahteva) !== z) return neznana;
    }
    // potrjeno, izida se ni: »ni_potrjeno ... nic ni izvedeno« bi bila laz in povabilo k ponovitvi dejanja
    if (seIzvajaMcp(z.ukaz)) return { koda: "ok", besedilo: "caka_potrditev: lastnik je potrdil, dejanje se izvaja; klici znova in dejanja ne ponavljaj." };
    const s = stanjePotrditveMcp(root, z.ukaz);
    if (s.stanje !== "izvedeno") return { koda: "ok", besedilo: s.stanje === "caka_potrditev" ? "caka_potrditev: lastnik še ni odgovoril." : "ni_potrjeno: lastnik ni potrdil (drugo sporocilo, rok ali novo dejanje); nic ni izvedeno." };
    if (await ustavljenoVse(root)) return zavrnjeno("Lastnik je ustavil vse (»Ustavi vse«).");
    if ((z.ukaz as { vrsta?: string }).vrsta === "naloga_mcp") {
      // sporocilo zagona (s.izid) nosi cilj, mapo in merila: odjemalec dobi samo fazo projekta in stalen izid
      const faza = (await fazaPredane(root, z.ukaz)) ?? "ni-zagnano";
      return { koda: "ok", besedilo: `zahteva: ${zahteva}\nfaza: ${Object.hasOwn(IZID_PREDANE, faza) ? faza : "neznano"}\nizid: ${IZID_PREDANE[faza] ?? "-"}` };
    }
    const iz = izLokalnega("stanje_naloge", s.izid);
    return { ...iz, koda: "ok", besedilo: `${s.izid.ok ? "izvedeno" : "napaka"}: ${iz.besedilo}` };
  }
  // koda in faza naloge na Lininem zaslonu (samo to: brez cilja, opisa in izida); brez naloge »-«
  const naloga = stanjeZankeZaMcp(root, odv.zanka?.(root));
  const kodaInFaza = [`koda: ${naloga.znana ? naloga.koda : "-"}`, `faza: ${naloga.faza}`];
  // bralni kljuc: samo koda in faza (brez nacina, zaklepa lastnikovega zaslona, Lininega zaslona in »Ustavi vse«) in brez zagona programa
  if (samoBranje) return { koda: "ok", besedilo: kodaInFaza.join("\n") };
  const deli = [
    `ustavi_vse: ${(await ustavljenoVse(root)) ? "da" : "ne"}`,
    `nacin: ${await nacinUpravljanja(root)}`,
    `linin_zaslon: ${(odv.linZaslon ?? okoljeLininegaZaslona)() ? "vklopljen" : "izklopljen"}`,
    `zaklenjen: ${({ zaklenjen: "da", zakrit: "zakrit", odklenjen: "ne", neznano: "neznano (dejanja zavrnjena)" } as const)[await k.stanjeZaklepa(!okoljeLininegaZaslona())]}`,
    ...kodaInFaza,
  ];
  return { koda: "ok", besedilo: deli.join("\n") };
}

/* ------------------------------------------------------------------ vticnica */

let aktivni: { streznik: net.Server; pot: string } | null = null;
let zaganjanje: Promise<Zagon> | null = null;
const odprte = new Set<net.Socket>();
/** Stevilo odprtih povezav odjemalcev (obe vlogi). */
export const odprtihSejMcp = (): number => odprte.size;

/** Zakaj MCP ne tece; vmesnik pokaze besedilo za kodo. */
export type RazlogMcp = "windows" | "skripta" | "pot" | "vticnica" | "geslo";
type Zagon = { pot: string } | { koda: RazlogMcp | "izklopljen" };

/** skripta in windows: samo preizkusi. */
/** ura: ura za starost klicev v vrsti povezave v ms (privzeto performance.now, ki ne skace); zdaj: ura za mejo klicev na minuto. */
export type MoznostiStreznikaMcp = { skripta?: string; windows?: boolean; root?: string; odv?: OdvMcp; dnevnik?: (s: string) => void; zdaj?: () => number; ura?: () => number };

/** Zazene vticnico (idempotentno). null = MCP ni vklopljen, ni lastnika, Windows ali mapa ni varna. */
export function zazeniLinaMcp(m: MoznostiStreznikaMcp = {}): Promise<string | null> {
  return zagon(m).then((z) => ("pot" in z ? z.pot : null));
}
function zagon(m: MoznostiStreznikaMcp): Promise<Zagon> {
  if (aktivni) return Promise.resolve({ pot: aktivni.pot });
  zaganjanje ??= zazeni(m).finally(() => { zaganjanje = null; });
  return zaganjanje;
}

/** Skripta odjemalca: svezenj v namestitvi (resources/lina/lina-mcp.mjs) ali izvorna skripta v razvoju. */
const SKRIPTA_RAZVOJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "lina-mcp.mts");
const skriptaMcp = (m: MoznostiStreznikaMcp) => m.skripta ?? datotekaPaketa("lina-mcp.mjs", SKRIPTA_RAZVOJ);
const ovira = (m: MoznostiStreznikaMcp): RazlogMcp | null => ((m.windows ?? jeWindows()) ? "windows" : existsSync(skriptaMcp(m)) ? null : "skripta");

/**
 * vklopljen = zeton obstaja in vticnica tece (tudi ce skripta manjka: lastnik ga mora moci izklopiti). nastavitve: vnosi za kljuc za
 * dejanja (kot prej), brez zetona. nastavitveBranja: vnosi za bralni kljuc; polja ni, dokler bralni kljuc ni izdan. koda: zakaj ni na
 * voljo ali ni uspelo.
 */
export type StanjeLinaMcp = { naVoljo: boolean; vklopljen: boolean; koda: RazlogMcp | null; nastavitve: NastavitveMcp | null; nastavitveBranja?: NastavitveMcp };

async function stanjeMcp(root: string, m: MoznostiStreznikaMcp, napaka: RazlogMcp | null = null): Promise<StanjeLinaMcp> {
  const o = ovira(m);
  const vklopljen = aktivni?.pot === potVticniceMcp(root) && (await preberiZetonMcp(root)) !== null;
  const skripta = skriptaMcp(m);
  const vnosi = (vloga: VlogaMcp) =>
    nastavitveOdjemalcev({
      ukaz: process.execPath,
      argumenti: [...(skripta.endsWith(".mts") ? ["--experimental-strip-types", "--no-warnings"] : []), skripta],
      // v namestitvi je process.execPath lupina Electron: brez te spremenljivke bi odjemalec MCP odprl okno Line
      okolje: { LINA_DATA: root, ...(vloga === "branje" ? { LINA_MCP_KLJUC: "branje" } : {}), ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: "1" } : {}) },
    });
  // klice ga samo lastnik (requireOwner): stara datoteka dobi bralni kljuc, ko lastnik odpre nastavitve vklopljenega MCP; izklopljen nikoli
  if (vklopljen && !o) await dopolniBralniZetonMcp(root).catch(() => false);
  const bralni = vklopljen && !o && (await preberiZetonMcp(root, "branje")) !== null;
  return { naVoljo: !o, vklopljen, koda: o ?? napaka, nastavitve: vklopljen && !o ? vnosi("dejanja") : null, ...(bralni ? { nastavitveBranja: vnosi("branje") } : {}) };
}

export async function stanjeLinaMcpLastnik(token: string | null, dir?: string, m: MoznostiStreznikaMcp = {}): Promise<StanjeLinaMcp> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return stanjeMcp(root, m);
}

/** Prekine odprte seje obeh vlog in zavrze vprasanje MCP, ki caka potrditev (ne lastnikovega klika). */
function prekiniSeje(root: string): void {
  for (const s of odprte) s.destroy();
  umakniPotrditevMcp(root);
}

/**
 * Lastnik vklopi ali izklopi MCP (privzeto izklopljeno; klice ga nastavitev v Lini). Vklop izda OBA kljuca (dejanja in branje), izklop
 * odstrani oba. Ponoven vklop zetonov ne zamenja (stari datoteki samo doda bralnega); nov zeton samo z izrecnim novZeton in zamenja OBA
 * (odprte seje obeh vlog odpadejo). Neuspel vklop zetona odstrani, sicer bi se MCP vklopil ob naslednjem zagonu Line.
 */
export async function nastaviLinaMcpLastnik(vklop: unknown, token: string | null, dir?: string, m: MoznostiStreznikaMcp = {}, novZeton: unknown = false): Promise<StanjeLinaMcp> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
  if (!vklop) {
    await zapisiZetonMcp(root, false);
    prekiniSeje(root);
    ustaviLinaMcp();
    return stanjeMcp(root, m);
  }
  if (ovira(m)) return stanjeMcp(root, m);
  // brez gesla lastnika zazeni() MCP ne odpre; lastniku povemo pravi razlog, ne »mapa kanal« (v zivo 17. 12. 2026)
  if (!(await ownerExists(root))) return stanjeMcp(root, m, "geslo");
  if (novZeton === true || !(await preberiZetonMcp(root))) {
    await zapisiZetonMcp(root, true);
    prekiniSeje(root);
  } else await dopolniBralniZetonMcp(root);
  const z = await zagon({ ...m, root });
  if ("pot" in z) return stanjeMcp(root, m);
  await zapisiZetonMcp(root, false);
  return stanjeMcp(root, m, z.koda === "izklopljen" ? "vticnica" : z.koda);
}

export function ustaviLinaMcp(): void {
  const a = aktivni;
  aktivni = null;
  if (!a) return;
  a.streznik.close(); // odstrani tudi datoteko vticnice; poznejsi unlink bi lahko izbrisal ze novo
}

async function zazeni(m: MoznostiStreznikaMcp): Promise<Zagon> {
  if (m.windows ?? jeWindows()) return { koda: "windows" }; // upravljanje racunalnika na Windows ni na voljo
  const root = resolveDataDir(m.root);
  const dnevnik = m.dnevnik ?? ((s: string) => console.log(s));
  if (!(await preberiZetonMcp(root)) || !(await ownerExists(root))) return { koda: "izklopljen" };
  const pot = potVticniceMcp(root);
  if (predolgaPot(pot)) return { koda: "pot" };
  const mapa = path.join(root, MAPA_KANALA);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const st = await lstat(mapa);
  // simbolna povezava ali tuja mapa bi vticnico postavila tja, kamor seze kdo drug
  if (st.isSymbolicLink() || !st.isDirectory() || (typeof process.getuid === "function" && st.uid !== process.getuid())) return { koda: "vticnica" };
  await chmod(mapa, 0o700);
  try {
    const s = await lstat(pot);
    if (!s.isSocket() || (await ziva(pot))) return { koda: "vticnica" };
    await unlink(pot); // ostanek po sesutju
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return { koda: "vticnica" };
  }
  // meja klicev velja za vse povezave iste vloge skupaj; bralni agent ne porabi meje kljuca za dejanja
  const klici: Record<VlogaMcp, number[]> = { dejanja: [], branje: [] };
  const streznik = net.createServer((sock) => povezava(sock, root, m, klici));
  streznik.maxConnections = 8;
  const ok = await new Promise<boolean>((res) => {
    streznik.on("error", () => res(false));
    streznik.listen(pot, () => res(true));
  });
  if (!ok) return { koda: "vticnica" };
  streznik.unref(); // kot povezava-os: vticnica sama ne drzi procesa
  await chmod(pot, 0o600);
  aktivni = { streznik, pot };
  dnevnik("lina-mcp: vticnica pripravljena");
  return { pot };
}

function povezava(sock: net.Socket, root: string, m: MoznostiStreznikaMcp, klici: Record<VlogaMcp, number[]>): void {
  const vrstice = new RezalnikVrstic(NAJVEC_VRSTICA_ZAHTEVE);
  let faza: "pozdrav" | "prijava" | "prijavljen" = "pozdrav";
  let c = "";
  let s = "";
  let zetonPrijave = "";
  let vloga: VlogaMcp = "dejanja";
  let veriga: Promise<void> = Promise.resolve();
  /** vrstice, ki so prisle in se cakajo na svoj korak v verigi */
  let vVrsti = 0;
  const ura = m.ura ?? (() => performance.now());
  const zaprta = new AbortController();
  const casovnik = setTimeout(() => sock.destroy(), ROK_PRIJAVE_MS);
  const poslji = (o: unknown) => { if (!sock.destroyed) sock.write(`${JSON.stringify(o)}\n`); };
  const zavrni = () => { poslji({ vrsta: "napaka", razlog: "zavrnjeno" }); sock.destroy(); };
  /** Zeton vloge te povezave se prebere ob vsakem koraku: zamenjan ali izbrisan zeton (izklop) velja takoj. null = povezava ne velja vec. */
  const zetonVloge = async (): Promise<string | null> => {
    const zeton = await preberiZetonMcp(root, vloga);
    return zeton && (await ownerExists(root)) ? zeton : null;
  };
  sock.setEncoding("utf8");
  sock.on("error", () => sock.destroy());
  odprte.add(sock);
  sock.on("close", () => { clearTimeout(casovnik); odprte.delete(sock); zaprta.abort(); });
  sock.on("data", (kos: string) => vrstice.dodaj(kos, (v) => {
    if (sock.destroyed) return;
    // omejena vrsta: odjemalec, ki posilja hitreje, kot Lina dela, ne polni pomnilnika (kot predolga vrstica: zavrnitev in konec)
    if (vVrsti >= NAJVEC_V_VRSTI) return zavrni();
    vVrsti++;
    const prejeto = ura();
    veriga = veriga.then(async () => {
      vVrsti--;
      if (sock.destroyed) return;
      let sp: Record<string, unknown>;
      try {
        sp = JSON.parse(v) as Record<string, unknown>;
      } catch {
        return zavrni();
      }
      if (faza === "pozdrav") {
        if (sp.vrsta !== "pozdrav" || typeof sp.c !== "string" || !IZZIV_MCP.test(sp.c)) return zavrni();
        // vlogo navede odjemalec (brez nje »dejanja«, kot pred bralnim kljucem); preveri se zeton SAMO te vloge, neznana vloga je zavrnjena
        if (sp.vloga !== undefined && sp.vloga !== "dejanja" && sp.vloga !== "branje") return zavrni();
        vloga = sp.vloga ?? "dejanja";
      }
      const zeton = await zetonVloge();
      if (!zeton) return zavrni();
      if (faza === "pozdrav") {
        c = sp.c as string;
        s = randomBytes(24).toString("base64url");
        faza = "prijava";
        return poslji({ vrsta: "izziv", s, dokaz: dokazMcp(zeton, "streznik", c, s) });
      }
      if (faza === "prijava") {
        if (sp.vrsta !== "prijava" || !enakoKonstantno(sp.dokaz, dokazMcp(zeton, "odjemalec", c, s))) return zavrni();
        faza = "prijavljen";
        zetonPrijave = zeton;
        clearTimeout(casovnik);
        return poslji({ vrsta: "pozdravljen" });
      }
      if (!enakoKonstantno(zeton, zetonPrijave)) return zavrni();
      if (sp.vrsta !== "klic" || !veljavenIdKlica(sp.id)) return;
      const id = sp.id;
      // klic je v vrsti docakal rok odjemalca (ta je svojemu programu ze vrnil napako ali jo bo vsak hip) ali pa povezave ni vec (izklop MCP,
      // nov zeton, odjemalec je odsel): ne izvede se in lastnika ne vprasa
      const zastarel = () => sock.destroyed || ura() - prejeto > ROK_KLICA_MS - REZERVA_VRSTE_MS;
      if (zastarel()) return poslji({ vrsta: "izid", id, ...ZASTAREL });
      if (!vMeji(klici[vloga], (m.zdaj ?? Date.now)())) return poslji({ vrsta: "izid", id, koda: "prevec", besedilo: "Prevec klicev v eni minuti; poskusi pozneje." });
      const k = razberiKlic(sp.ime, sp.argumenti);
      if (typeof k === "string") return poslji({ vrsta: "izid", id, koda: "neveljavno", besedilo: k });
      const izvedi = (kl: KlicMcp = k) => izvediKlicMcp(root, kl, m.odv, () => sock.destroyed, { vloga, signal: zaprta.signal, zastarel }).catch((): IzidMcp => ({ koda: "napaka", besedilo: "Izvedba ni uspela." }));
      if (k.orodje === "stanje_naloge" && k.cakajS) {
        // cas v vrsti se odsteje od cakanja: odgovor pride pred rokom odjemalca; manj kot sekunda = trenutno stanje brez cakanja
        const cakajS = Math.min(k.cakajS, Math.floor((ROK_KLICA_MS - REZERVA_VRSTE_MS - (ura() - prejeto)) / 1000));
        const skrajsan: KlicMcp = { ...k, cakajS: cakajS >= 1 ? cakajS : undefined };
        // cakanje (do NAJVEC_CAKANJA_S) tece ZUNAJ verige: drugi klici povezave ne cakajo nanj; dejanja ostanejo v verigi, eno za drugim.
        // Pozen odgovor gre ven samo, ce zeton se velja (ista preverba kot pri vsakem koraku verige).
        void izvedi(skrajsan).then(async (iz) => {
          if (sock.destroyed) return;
          const zdajsnji = await zetonVloge();
          if (!zdajsnji || !enakoKonstantno(zdajsnji, zetonPrijave)) return zavrni();
          poslji({ vrsta: "izid", id, ...iz });
        }).catch(() => { sock.destroy(); });
        return;
      }
      poslji({ vrsta: "izid", id, ...(await izvedi()) });
    }).catch(() => { sock.destroy(); });
  }, () => zavrni()));
}
