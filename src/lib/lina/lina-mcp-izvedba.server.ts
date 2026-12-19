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
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, lstat, mkdir, unlink } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ownerExists, requireOwner } from "./auth.server.ts";
import { ROK_PREDLOGA_IZDAJE_MS } from "./cevovod-izdaje.ts";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import { enakoKonstantno, MAPA_KANALA, predolgaPot } from "./kanal-claude.ts";
import { dokazMcp, ID_ZAHTEVE, IZZIV_MCP, NAJVEC_OKEN, NAJVEC_SLIKE_B, NAJVEC_VRSTICA_ZAHTEVE, nastavitveOdjemalcev, razberiKlic, RezalnikVrstic, ROK_PRIJAVE_MS, veljavenIdKlica, vMeji, type IzidMcp, type KlicMcp, type NastavitveMcp } from "./lina-mcp.ts";
import { potVticniceMcp, preberiZetonMcp, zapisiZetonMcp } from "./lina-mcp.server.ts";
import { cakajPotrditevMcp, izvediLokalniUkaz, cakaPotrditevLokalnih, jeJavenGostitelj, klikMcp, stanjePotrditveMcp, umakniPotrditevMcp, type IzidLokalnega, type OdvisnostiLokalnih, type UkazMcp } from "./lokalni-ukazi.server.ts";
import { CAKAJOCA_LISTINA, ROK_LISTINE_V_POGOVORU_MS, type CakajocaListina } from "./listina-pogovor.server.ts";
import { CAKA_N8N_MS } from "./n8n.ts";
import { okoljeLininegaZaslona } from "./navidezni-zaslon.server.ts";
import { ovijPodatek } from "./orkestrator.ts";
import { PAKET_PREDLOG_MS } from "./paket-klepet.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { jePonudbaPotrditve } from "./ponudba-potrditve.ts";
import { ziva } from "./povezava-os.server.ts";
import { readJsonFile, resolveDataDir } from "./store.server.ts";
import { kontekstUpravljanja, nacinUpravljanja, prepovedanoOkno, privzetiIzvajalec, skriptaAtspi } from "./upravljanje-zaslona.server.ts";
import { preveriSliko, vrsticaZasebno } from "./varovalo-slike.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { ROK_VPRASANJA_MS } from "./vprasanja-agentov.ts";
import { datotekaPaketa } from "./viri-paketa.server.ts";
import { opisZadetkov, zakrijZaPosiljanje } from "./varovala-agentov.ts";
import { ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";

export type OdvMcp = OdvisnostiLokalnih & {
  /** DISPLAY in XAUTHORITY Lininega zaslona (privzeto okoljeLininegaZaslona); null = ni vklopljen. */
  linZaslon?: () => { DISPLAY: string; XAUTHORITY: string } | null;
  /** Vprasanje za lastnika na konec pogovora Line (privzeto dodajSporociloLine z izVirov). */
  sporociLastniku?: (root: string, besedilo: string) => Promise<void>;
  /** Zadnje Linino sporocilo v pogovoru in njegov cas ISO (privzeto preberiZgodovino). */
  zadnjeLinino?: (root: string) => Promise<{ besedilo: string; cas: string } | undefined>;
};

const zavrnjeno = (besedilo: string, nezaupano = false): IzidMcp => ({ koda: "zavrnjeno", besedilo, ...(nezaupano ? { nezaupano } : {}) });
const razlog = (i: unknown) => (typeof (i as { napaka?: unknown } | null)?.napaka === "string" ? (i as { napaka: string }).napaka : "Ni dovoljeno.");
const ovij = (ime: string, s: string) => ovijPodatek(`lina-mcp ${ime}`, s, zakrijZnaneSkrivnosti).besedilo;
const kratko = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);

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

/** Vsa okna Lininega zaslona skozi varovalo slike (PID iz xdotool na Lininem zaslonu); null = slika sme, sicer besedilo brez slike. */
async function varovaloMcp(k: ReturnType<typeof kontekstUpravljanja>, env: NodeJS.ProcessEnv, okna: Okno[], root: string, skripta?: string): Promise<string | null> {
  // prazen zaslon: na sliki ni nicesar zasebnega
  if (!okna.length) return null;
  const xd = k.program("xdotool");
  const s = await Promise.all(okna.map(async (o) => ({ pid: xd ? Number(await k.izvedi(xd, ["getwindowpid", o.xid], { timeout: 5000, env }).then((r) => k.besedilo(r.stdout).trim()).catch(() => "")) : NaN, naslov: o.naslov, razred: o.razred })));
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
  if (await k.zaslonZaklenjen()) return zavrnjeno(k.ZAKLENJEN);
  return null;
}

const izLokalnega = (ime: string, iz: IzidLokalnega): IzidMcp =>
  iz.ok ? { koda: "ok", besedilo: iz.izVirov ? ovij(ime, iz.rezultat) : iz.rezultat, ...(iz.izVirov ? { nezaupano: true } : {}) } : zavrnjeno(iz.izVirov ? ovij(ime, iz.napaka) : iz.napaka, iz.izVirov === true);

/** Izvede en preverjen klic v procesu Line. */
export async function izvediKlicMcp(dir: string | undefined, klic: KlicMcp, odv: OdvMcp = {}): Promise<IzidMcp> {
  const root = resolveDataDir(dir);
  const k = kontekstUpravljanja(root, odv);
  if (klic.orodje === "stanje_naloge") return stanje(root, k, klic.zahteva, odv);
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
  const delo = vrstaDejanj.then(() => dejanje(root, k, klic, odv));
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
/** Lokalno vprasanje (klik, snemanje, MCP): njegov rok steje cakaPotrditevLokalnih, po njem besedilo ne velja vec. */
const LOKALNO_VPRASANJE = /Odgovorite »da(?:, pomočnik)?« \(velja 1 minuto\)\.$/;

/** Ali lastnik ze odloca: cakajoci klik ali zadnje Linino sporocilo, ki ga je se mogoce potrditi. Potekla ponudba MCP ne zapira. */
async function lastnikOdloca(root: string, odv: OdvMcp): Promise<boolean> {
  if (cakaPotrditevLokalnih(root)) return true;
  const zadnje = await (odv.zadnjeLinino ?? privzetoZadnje)(root);
  if (!zadnje || LOKALNO_VPRASANJE.test(zadnje.besedilo) || !jePonudbaPotrditve(zadnje.besedilo)) return false;
  const listina = await readJsonFile<CakajocaListina>(root, CAKAJOCA_LISTINA).catch(() => null);
  const rok = listina?.linaCas === zadnje.cas ? ROK_LISTINE_V_POGOVORU_MS : ROK_PONUDBE_MS;
  // neberljiv cas ali cas dlje v prihodnosti (premaknjena ura) ne zapre poti za vedno
  return Math.abs(Date.now() - Date.parse(zadnje.cas)) <= rok;
}

async function dejanje(root: string, k: ReturnType<typeof kontekstUpravljanja>, klic: KlicDejanja, odv: OdvMcp): Promise<IzidMcp> {
  const zeOdloca = zavrnjeno("Lastnik v Lini že odloča o drugem vprašanju; poskusi, ko odgovori ali ko vprašanje poteče.");
  // odjemalec ne zamenja vprasanja, na katero lastnik ravno odgovarja, in ne premakne okna pod njim
  if (await lastnikOdloca(root, odv)) return zeOdloca;
  const vsebina = klic.orodje === "vpisi_besedilo" ? klic.besedilo : klic.orodje === "odpri_naslov" ? klic.url : klic.orodje === "takojsnji_ukaz" ? JSON.stringify(klic.ukaz) : "";
  // shortcut: vhod "kanal-claude" (VhodDejanja in VEZAVE v zaveza-vrata.test.ts sta varovani datoteki); lasten vhod "lina-mcp" po lastnikovem »da«
  const vrata = await vrataDejanja(root, "kanal-claude", `lina-mcp ${klic.orodje}`, vsebina);
  if (vrata.odlocitev !== "dovoli") return zavrnjeno(vrata.besedilo || "Linina zaveza: dejanje ni dovoljeno.");
  const pred = await predDejanjem(k, klic.orodje);
  if (pred) return pred;

  // takoj samo na Lininem zaslonu; na lastnikovem tudi Linin model vsako okno in dejanje vprasa (»Dovoli enkrat«)
  const zaslon = (odv.linZaslon ?? okoljeLininegaZaslona)();
  const naLininem = !!zaslon;
  // brez vprasanja: vsak program tik pred zagonom preveri, da je cilj se vedno Linin zaslon (ugasnjen zaslon = okolje pade na lastnikovega)
  const samoLinin: OdvMcp = {
    ...odv,
    izvedi: (p, a, o) => (zaslon && o?.env?.DISPLAY === zaslon.DISPLAY ? (odv.izvedi ?? privzetiIzvajalec)(p, a, o) : Promise.reject(new Error("Linin zaslon ni vec cilj"))),
  };
  if (klic.orodje === "stevilke_elementov" && naLininem) return izLokalnega(klic.orodje, await izvediLokalniUkaz(root, { vrsta: "stevilke" }, samoLinin));
  if (klic.orodje === "takojsnji_ukaz" && klic.varen && (naLininem || klic.ukaz.vrsta === "skrij_stevilke")) return izLokalnega(klic.orodje, await izvediLokalniUkaz(root, klic.ukaz, klic.ukaz.vrsta === "skrij_stevilke" ? odv : samoLinin));

  let u: UkazMcp;
  let opis: string;
  let okno: { xid: string; pid: number; zagon: string; naslov?: string } | null = null;
  if (klic.orodje === "klikni_element") {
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
  const vprasanje = (await lastnikOdloca(root, odv)) ? null : cakajPotrditevMcp(root, u, opis, okno);
  if (!vprasanje) return zeOdloca;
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
  const zahteva = zapomni(root, u);
  return { koda: "caka_potrditev", zahteva, besedilo: "Dejanje čaka lastnikovo potrditev v Lini (1 minuta). Stanje: stanje_naloge z zahteva.", nezaupano: true };
}

async function stanje(root: string, k: ReturnType<typeof kontekstUpravljanja>, zahteva: string | undefined, odv: OdvMcp): Promise<IzidMcp> {
  if (zahteva) {
    const z = zahteve.get(zahteva);
    if (!z || z.root !== root || !ID_ZAHTEVE.test(zahteva)) return { koda: "neveljavno", besedilo: "Neznana zahteva." };
    const s = stanjePotrditveMcp(root, z.ukaz);
    if (s.stanje !== "izvedeno") return { koda: "ok", besedilo: s.stanje === "caka_potrditev" ? "caka_potrditev: lastnik še ni odgovoril." : "ni_potrjeno: lastnik ni potrdil (drugo sporocilo, rok ali novo dejanje); nic ni izvedeno." };
    if (await ustavljenoVse(root)) return zavrnjeno("Lastnik je ustavil vse (»Ustavi vse«).");
    const iz = izLokalnega("stanje_naloge", s.izid);
    return { ...iz, koda: "ok", besedilo: `${s.izid.ok ? "izvedeno" : "napaka"}: ${iz.besedilo}` };
  }
  const deli = [
    `ustavi_vse: ${(await ustavljenoVse(root)) ? "da" : "ne"}`,
    `nacin: ${await nacinUpravljanja(root)}`,
    `linin_zaslon: ${(odv.linZaslon ?? okoljeLininegaZaslona)() ? "vklopljen" : "izklopljen"}`,
    `zaklenjen: ${(await k.zaslonZaklenjen()) ? "da" : "ne"}`,
  ];
  return { koda: "ok", besedilo: deli.join("\n") };
}

/* ------------------------------------------------------------------ vticnica */

let aktivni: { streznik: net.Server; pot: string } | null = null;
let zaganjanje: Promise<Zagon> | null = null;
const odprte = new Set<net.Socket>();

/** Zakaj MCP ne tece; vmesnik pokaze besedilo za kodo. */
export type RazlogMcp = "windows" | "skripta" | "pot" | "vticnica" | "geslo";
type Zagon = { pot: string } | { koda: RazlogMcp | "izklopljen" };

/** skripta in windows: samo preizkusi. */
export type MoznostiStreznikaMcp = { skripta?: string; windows?: boolean; root?: string; odv?: OdvMcp; dnevnik?: (s: string) => void; zdaj?: () => number };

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

/** vklopljen = zeton obstaja in vticnica tece (tudi ce skripta manjka: lastnik ga mora moci izklopiti). nastavitve: brez zetona. koda: zakaj ni na voljo ali ni uspelo. */
export type StanjeLinaMcp = { naVoljo: boolean; vklopljen: boolean; koda: RazlogMcp | null; nastavitve: NastavitveMcp | null };

async function stanjeMcp(root: string, m: MoznostiStreznikaMcp, napaka: RazlogMcp | null = null): Promise<StanjeLinaMcp> {
  const o = ovira(m);
  const vklopljen = aktivni?.pot === potVticniceMcp(root) && (await preberiZetonMcp(root)) !== null;
  const skripta = skriptaMcp(m);
  return {
    naVoljo: !o,
    vklopljen,
    koda: o ?? napaka,
    nastavitve: vklopljen && !o
      ? nastavitveOdjemalcev({
        ukaz: process.execPath,
        argumenti: [...(skripta.endsWith(".mts") ? ["--experimental-strip-types", "--no-warnings"] : []), skripta],
        // v namestitvi je process.execPath lupina Electron: brez te spremenljivke bi odjemalec MCP odprl okno Line
        okolje: { LINA_DATA: root, ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: "1" } : {}) },
      })
      : null,
  };
}

export async function stanjeLinaMcpLastnik(token: string | null, dir?: string, m: MoznostiStreznikaMcp = {}): Promise<StanjeLinaMcp> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return stanjeMcp(root, m);
}

/** Prekine odprte seje in zavrze vprasanje MCP, ki caka potrditev (ne lastnikovega klika). */
function prekiniSeje(root: string): void {
  for (const s of odprte) s.destroy();
  umakniPotrditevMcp(root);
}

/**
 * Lastnik vklopi ali izklopi MCP (privzeto izklopljeno; klice ga nastavitev v Lini). Ponoven vklop zetona ne zamenja; nov zeton samo z
 * izrecnim novZeton (odprte seje odpadejo). Neuspel vklop zeton odstrani, sicer bi se MCP vklopil ob naslednjem zagonu Line.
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
  }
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
  const klici: number[] = []; // meja klicev velja za vse povezave skupaj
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

function povezava(sock: net.Socket, root: string, m: MoznostiStreznikaMcp, klici: number[]): void {
  const vrstice = new RezalnikVrstic(NAJVEC_VRSTICA_ZAHTEVE);
  let faza: "pozdrav" | "prijava" | "prijavljen" = "pozdrav";
  let c = "";
  let s = "";
  let zetonPrijave = "";
  let veriga: Promise<void> = Promise.resolve();
  const casovnik = setTimeout(() => sock.destroy(), ROK_PRIJAVE_MS);
  const poslji = (o: unknown) => { if (!sock.destroyed) sock.write(`${JSON.stringify(o)}\n`); };
  const zavrni = () => { poslji({ vrsta: "napaka", razlog: "zavrnjeno" }); sock.destroy(); };
  sock.setEncoding("utf8");
  sock.on("error", () => sock.destroy());
  odprte.add(sock);
  sock.on("close", () => { clearTimeout(casovnik); odprte.delete(sock); });
  sock.on("data", (kos: string) => vrstice.dodaj(kos, (v) => {
    veriga = veriga.then(async () => {
      if (sock.destroyed) return;
      let sp: Record<string, unknown>;
      try {
        sp = JSON.parse(v) as Record<string, unknown>;
      } catch {
        return zavrni();
      }
      // zeton se prebere ob vsakem koraku: zamenjan ali izbrisan zeton (izklop) velja takoj
      const zeton = await preberiZetonMcp(root);
      if (!zeton || !(await ownerExists(root))) return zavrni();
      if (faza === "pozdrav") {
        if (sp.vrsta !== "pozdrav" || typeof sp.c !== "string" || !IZZIV_MCP.test(sp.c)) return zavrni();
        c = sp.c;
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
      if (!vMeji(klici, (m.zdaj ?? Date.now)())) return poslji({ vrsta: "izid", id, koda: "prevec", besedilo: "Prevec klicev v eni minuti; poskusi pozneje." });
      const k = razberiKlic(sp.ime, sp.argumenti);
      const iz: IzidMcp = typeof k === "string" ? { koda: "neveljavno", besedilo: k } : await izvediKlicMcp(root, k, m.odv).catch(() => ({ koda: "napaka" as const, besedilo: "Izvedba ni uspela." }));
      poslji({ vrsta: "izid", id, ...iz });
    }).catch(() => { sock.destroy(); });
  }, () => zavrni()));
}
