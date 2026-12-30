/**
 * Izvedba lokalnih ukazov lastnika (lokalni-ukazi.ts) brez modela, z istimi vrati kot orodja modela (upravljanje-zaslona.server.ts):
 * stikali »videti« in »upravljati«, nacin dry-run in ozadje, okolje (X11), zaklenjen zaslon, ena miska naenkrat.
 * Cilj: okno pod Lino (oknoVOspredju) ali okno pod kazalcem; nikoli okno Line ali zasebno okno (posta, klepet, gesla, banka).
 * Tipke in vpis gredo v okno s fokusom, zato Lina okno aktivira in TIK PRED tipkami preveri, da je v ospredju res to okno.
 * Ukaz lastnika je hkrati njegova potrditev (kot v OpenSkyju: vgrajeni ukazi se izvedejo takoj).
 * Klicatelj: asistent-pogovor.server.ts (samo lastnikovo besedilo po requireOwner, brez priponk) in ukazna vrstica (scripts/lina-ukaz.mts).
 * Oznake na zaslonu (stevilke, »oznaka:«): majhna okna override-redirect iz pomocnika lina-atspi.py (ukaz »oznake«, GTK, razred okna
 * »Lina«, vhod gre skozi) - izbira: pogovor slik ne prikazuje, okno X11 pa je brez novega paketa in ga zavrne prepovedanoOkno.
 * »klikni <ime>« (en sam omogocen element, vedno z »da«): zamisel iz OpenSky (github.com/Abhishek764/opensky @aebc0f7d72, MIT); koda je nasa.
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { chmod, lstat, mkdir, open, realpath, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { IzidOrodja } from "./orkestrator.ts";

/** izVirov: rezultat nosi besedilo tujega okna (imena elementov, naslov) - v zgodovini je podatek, ne Linina izjava. okno: vezano okno po »počakaj na« (postopek). */
/** samoPrikaz: vprasanje z besedilom tujega vnosa, ki ga vidi samo lastnik (modelu ne gre). */
export type IzidLokalnega = { ok: true; rezultat: string; izVirov?: true; samoPrikaz?: true; okno?: string } | { ok: false; napaka: string; izVirov?: true; samoPrikaz?: true };
/** Vrata vracajo samo ok/napaka; drugo (cakanje) pri lokalnem ukazu ne obstaja. */
const izVrat = (i: IzidOrodja): IzidLokalnega => ("ok" in i ? (i.ok ? { ok: true, rezultat: i.rezultat } : i) : { ok: false, napaka: "Lokalni ukaz ni mogoč." });
import { LokalniUkazi, MAPE, razberiLokalniUkaz, razberiVPogovoru, urlZaOdpiranje, varenZaGlas, type CiljOdpiranja, type LokalniUkaz } from "./lokalni-ukazi.ts";
import { KLIK_DEJANJA, kontekstUpravljanja, kratko, nacinUpravljanja, orodjaUpravljanja, prepovedanoOkno, smeOpazovati, takojsnjiUkaziVklopljeni, ukazNaZaslonu, vezavaNaloge, zaporednoMiska, type OdvisnostiUpravljanja, type VezavaOkna } from "./upravljanje-zaslona.server.ts";
import { opazujSpremembe, type OpcijeOpazovanja, type ZacetekOpazovanja } from "./spremembe-zaslona.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { okoljeLininegaZaslona } from "./navidezni-zaslon.server.ts";
import { BESEDILA_PESKOVNIKA, razlogBrezZagona, zazeniVPeskovniku } from "./peskovnik-zaslona.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";
import { brezLocil, jeLokalnoVprasanje, jePotrditevMcp, jeVprasanjeMcp, KONEC_MCP } from "./ponudba-potrditve.ts";
import { jeZasebniIp } from "./splet.ts";
import { razresiDns } from "./splet-povezava.server.ts";
import { jeZaslonVklopljen, zasebnoNaRacunalniku } from "./zaslon-naprave.server.ts";
import { SPLETNE_APLIKACIJE } from "./spletne-aplikacije.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { pozeni, type Program } from "./odpri-program.server.ts";
import { edenProgram, glasnostZavrnjena, predvajanjeZavrnjeno, dovoljeniProgrami, izvediUkazNamizja, jeZapomnjen, jeUkazNamizja, namesceniProgrami, oknaZaPreklop, ukazZaProgram } from "./lokalni-namizje.server.ts";

export type OdvisnostiLokalnih = OdvisnostiUpravljanja & {
  /** Ukaz z vticnice OS (lahko telefon ali glas): uporabniskega vnosa .desktop ne ponudi za potrditev (lokalni-namizje.server.ts). */
  izPovezaveOS?: true;
  /** »da« je prisel iz okna Line na racunalniku (asistent-pogovor): samo takrat si Lina zapomni potrditev zaganjalnika. */
  izOknaLine?: true;
  /** Zagon potrjene naloge odjemalca MCP (privzeto pot naloge iz pogovora: asistent-pogovor zazeniNalogoZunanjegaPomocnika); preizkus: lazen. */
  zazeniNalogoMcp?: (root: string, besedilo: string) => Promise<{ ok: boolean; sporocilo: string; projektId?: string }>;
  /** Zagon programa v ozadju (preizkus: lazen); vrne true, ce je proces zagnan. */
  zazeni?: (program: string, args: string[], env: NodeJS.ProcessEnv) => Promise<boolean>;
  /** Slika v odlozisce (xclip ostane lastnik odlozisca v ozadju); preizkus: lazno. */
  odlozisce?: (program: string, args: string[], png: Buffer, env: NodeJS.ProcessEnv) => Promise<boolean>;
  /** Ustavi proces oznak (preizkus: lazno, nikoli pravi PID). */
  ubij?: (pid: number) => void;
  /** Premor med koraki postopka (preizkus: takoj). */
  pocakaj?: (ms: number) => Promise<void>;
  /** Vsi naslovi IP gostitelja (privzeto DNS; preizkus: lazno). */
  razresi?: (gostitelj: string) => Promise<string[]>;
  /** F4: opazovalec sprememb Lininega zaslona (preizkus: lazen zajem). */
  opazuj?: (o: OpcijeOpazovanja) => ZacetekOpazovanja;
  /** Namesceni programi za »odpri <program>« (privzeto .desktop; preizkus: lazno). */
  programi?: () => Promise<Program[]>;
  /** Kot zazeni, a pocaka izhodno kodo: true samo ob 0 (gtk-launch). */
  pozeni?: (program: string, args: string[], env: NodeJS.ProcessEnv) => Promise<boolean>;
  /** Koliko casa caka na okno zagnanega programa (preizkus: krajse). */
  rokOkna?: number;
};

/** F4: po »počakaj« zaslon miren toliko casa (z rokom); brez opazovalca stari fiksni premor. */
export const MIR_MS = 300;
export const ROK_MIRU_MS = 3000;

/** Element okna za »klikni N« in »pokaži na« (iz drevesa dostopnosti, zaslonske koordinate). */
type Element = { id: string; vloga: string; ime: string; obseg: number[] | null };
type Potrditev = { vrsta: "potrdi_klik"; el: Element; okno: Okno } | { vrsta: "potrdi_snemanje"; sekund: number; okno: Okno };
/** pricakuj: korak postopka »počakaj na X« / »pričakuj X« (en element s tem imenom v oknu pod Lino). */
/** sporocilo_mcp, sporocilo: odgovor kode na »da« ali »ne« ob vprasanju MCP oziroma lastnem vprasanju (brez dejanja). */
export type UkazStreznika = LokalniUkaz | Potrditev | { vrsta: "pricakuj"; ime: string; ms: number } | { vrsta: "sporocilo_mcp"; besedilo: string } | { vrsta: "sporocilo"; besedilo: string; samoPrikaz?: true }
  /** naloga_mcp: predlog naloge odjemalca MCP (naroci_nalogo); nastane samo v lina-mcp-izvedba in stece samo po lastnikovi frazi. */
  | { vrsta: "naloga_mcp"; besedilo: string };
/** Lokalni ukazi imajo svojo »nalogo« za vezavo okna, eno na mapo podatkov (vezava se ob vsakem ukazu naredi znova za okno pod Lino). */
const nalogaLokalnih = (root: string) => `o-${createHash("sha256").update(`lokalni:${root}`).digest("hex").slice(0, 16)}`;
/** Okno, iz katerega je seznam: klik po »da« samo, ce je vezano isto okno (isti id, PID in cas zagona procesa). */
type Okno = { xid: string; pid: number; zagon: string; /** Samo MCP: naslov okna, ki ga je lastnik videl v vprasanju. */ naslov?: string };
const ROK_STEVILK_MS = 5 * 60_000;
const ROK_POTRDITVE_MS = 60_000;
/** Vprasanje, v katerem mora lastnik najprej prebrati ukaz (odpri program); besedilo pove »velja 3 minute«. */
const ROK_BRANJA_MS = 3 * 60_000;
const stevilke = new Map<string, { cas: number; elementi: Element[]; okno: Okno }>();
/** vprasanje: besedilo »Kliknem N?« ali »Posnamem N s?«; »da« potrdi samo, ce je to zadnje Linino sporocilo v pogovoru. */
type Cakajoci = { cas: number; ukaz: UkazStreznika; vprasanje: string; /** Besedilo vprasanja MCP brez opomnika. */ izvorno?: string; /** Privzeto ROK_POTRDITVE_MS. */ rok?: number };
const cakajociKlik = new Map<string, Cakajoci>();
const seCaka = (c: Cakajoci) => Date.now() - c.cas < (c.rok ?? ROK_POTRDITVE_MS);
/** Most v shrambo vprasanj (mcp-vprasanja.server.ts): konec cakanja MCP, da se kartica zapre z resnicnim izidom. */
type IzidCakanjaMcp = "potrjeno" | "umaknjeno";
let poslusalecMcp: ((root: string, ukaz: object, izid: IzidCakanjaMcp) => void) | null = null;
export function nastaviPoslusalcaMcp(p: typeof poslusalecMcp): void {
  poslusalecMcp = p;
}
function javiKonecMcp(root: string, c: Cakajoci | undefined, izid: IzidCakanjaMcp): void {
  if (c?.izvorno && opazovani.has(c.ukaz)) poslusalecMcp?.(root, c.ukaz, izid);
}
function javiCeKoncanoMcp(root: string, c: Cakajoci | undefined, odgovor: UkazStreznika | null): void {
  if (!c?.izvorno || !opazovani.has(c.ukaz)) return;
  if (cakajociKlik.get(root)?.ukaz === c.ukaz) return;
  javiKonecMcp(root, c, odgovor === c.ukaz ? "potrjeno" : "umaknjeno");
}
/** Vprasanje »… Odgovorite »da« (velja 3 minute)« za ukaz, ki ga lastnik potrdi v naslednjem sporocilu (lokalni-namizje.server.ts: uporabniski .desktop). */
export const cakajNaDa = (dir: string | undefined, ukaz: UkazStreznika, vprasanje: string) => void cakajociKlik.set(resolveDataDir(dir), { cas: Date.now(), ukaz, vprasanje, rok: ROK_BRANJA_MS });
/** Sporocilo, ki ne gre skozi lokalne ukaze (priponka, ponovitev s sibkejsim), zavrze cakajoci klik ali snemanje. */
export function zavrziCakajociKlik(dir: string | undefined): void {
  const root = resolveDataDir(dir);
  const c = cakajociKlik.get(root);
  cakajociKlik.delete(root);
  javiKonecMcp(root, c, "umaknjeno");
}
/** Proces oznak na zaslonu (PID in cas zagona: ustavi se samo isti proces, ne ponovno uporabljen PID). */
const oznakeNaZaslonu = new Map<string, { pid: number; zagon: string }>();

const stanja = new Map<string, LokalniUkazi>();
const stanje = (root: string) => {
  let s = stanja.get(root);
  if (!s) stanja.set(root, (s = new LokalniUkazi()));
  return s;
};
/**
 * Razbere ukaz s stanjem »še malo« za to mapo podatkov (null = ni lokalni ukaz, gre modelu). zadnjiLinin: zadnje Linino sporocilo v pogovoru;
 * vidnoVprasanje: zadnje vidno vprasanje, kadar je Lina za njim zapisala se kaj (izid naloge).
 */
export function lokalniUkazIzBesedila(dir: string | undefined, besedilo: string, zadnjiLinin?: string, vidnoVprasanje = zadnjiLinin): UkazStreznika | null {
  const root = resolveDataDir(dir);
  // »da« izvede samo sporocilo takoj za vprasanjem »Kliknem N?« (zadnje Linino sporocilo, ne izid naloge vmes) in v roku; vsako drugo sporocilo ga zavrze
  const c = cakajociKlik.get(root);
  cakajociKlik.delete(root);
  if (zadnjiLinin !== undefined) {
    const odgovor = odgovorNaMcp(root, besedilo, zadnjiLinin, c) ?? odgovorNaVprasanje(root, besedilo, zadnjiLinin, vidnoVprasanje ?? zadnjiLinin, c);
    if (odgovor) {
      javiCeKoncanoMcp(root, c, odgovor);
      return odgovor;
    }
  }
  const u = stanje(root).razberi(besedilo);
  const izid = u ? (u.vrsta === "postopek" && !jeUkazPostopka(root, u) ? null : u) : (razberiVPogovoru(besedilo) ?? ukazZaProgram(besedilo));
  javiCeKoncanoMcp(root, c, izid);
  return izid;
}

/** Celo sporocilo (brezLocil), ki je odgovor na vprasanje. */
const PRITRDILO = /^(?:da|ja|yes|yep|ok|okej|okay|potrdi|potrjujem|dovoli|dovolim|odobri|odobrim|confirm|seveda|izvedi|zacni|nadaljuj|v redu|lahko|kar daj)$/;
const ZAVRNITEV = /^(?:ne|no|nikar|preklici|preklicujem|odpovej)$/;
const POTEKLO = {
  sl: "Vprašanje je poteklo ali pa je vmes prišlo drugo sporočilo, zato nisem naredila ničesar. Vprašam znova.\n\n",
  en: "The question expired or another message came in between, so I did nothing. I am asking again.\n\n",
};

/**
 * Odgovor na lastno vprasanje (klik, snemanje, program; pregled 0.2.64, pogovor 3 in 4): »ne« zavrne SAMO njega, pravocasen »da« ga izvede, potekel
 * »da« pove, da se ni nic zgodilo, in vprasa znova. Nobeden ne gre modelu ali drugi potrditvi. null = sporocilo ni odgovor nanj.
 */
function odgovorNaVprasanje(root: string, besedilo: string, zadnjiLinin: string, vprasanje: string, c: Cakajoci | undefined): UkazStreznika | null {
  const nase = c && !c.izvorno && c.vprasanje === vprasanje ? c : null;
  if (!nase && !jeLokalnoVprasanje(vprasanje)) return null;
  const b = brezLocil(besedilo);
  const j = vprasanje.includes("(valid for ") ? "en" : "sl";
  if (ZAVRNITEV.test(b)) return { vrsta: "sporocilo", besedilo: j === "en" ? "All right, I will not do that." : "Prav, tega ne naredim." };
  if (!PRITRDILO.test(b)) return null;
  // ponovni zagon ali neuspelo sporocilo vmes: ukaza ni vec
  if (!nase) return { vrsta: "sporocilo", besedilo: j === "en" ? "That question is no longer waiting; nothing was done. Repeat the command if you still want it." : "To vprašanje ne čaka več; nič ni izvedeno. Če ukaz še želite, ga ponovite." };
  if (zadnjiLinin === vprasanje && seCaka(nase)) return nase.ukaz;
  const znova = POTEKLO[j] + vprasanje.replace(POTEKLO[j], "");
  cakajociKlik.set(root, { ...nase, cas: Date.now(), vprasanje: znova });
  return { vrsta: "sporocilo", besedilo: znova, samoPrikaz: true };
}

/**
 * Odgovor na vprasanje MCP: izvede ga samo FRAZA_MCP. Goli »da« (lahko namenjen drugemu vprasanju) in prehitra fraza ga pustita cakati,
 * lastnik pa dobi opomnik s frazo; rok se ne podaljsa. »ne« ga zavrze. null = sporocilo ni odgovor na MCP.
 */
function odgovorNaMcp(root: string, besedilo: string, zadnjiLinin: string, c: Cakajoci | undefined): UkazStreznika | null {
  const fraza = jePotrditevMcp(besedilo);
  const b = brezLocil(besedilo);
  const pritrdilo = PRITRDILO.test(b);
  if (!c?.izvorno || zadnjiLinin !== c.vprasanje || !seCaka(c)) {
    // mrtvo vprasanje MCP: »da« nanj ne sme k modelu ali h kateri od drugih potrditev
    return fraza || (pritrdilo && jeVprasanjeMcp(zadnjiLinin)) ? { vrsta: "sporocilo_mcp", besedilo: "Dejanje zunanjega pomočnika (MCP) ne čaka več na potrditev; nič ni izvedeno. Če ste odgovorili na drugo vprašanje, odgovorite še enkrat." } : null;
  }
  if (fraza && Date.now() - c.cas >= PREMISLEK_MCP_MS) {
    potrjeniMcp.set(c.ukaz, Date.now());
    return c.ukaz;
  }
  if (fraza || pritrdilo) {
    // opomnik postane zadnje Linino sporocilo, zato ponovi dejanje in vprasanje se veze nanj
    const opomnik = `Ni še izvedeno: samo »da« dejanja zunanjega pomočnika ne potrdi. ${c.izvorno}`;
    cakajociKlik.set(root, { ...c, vprasanje: opomnik });
    return { vrsta: "sporocilo_mcp", besedilo: opomnik };
  }
  return ZAVRNITEV.test(b) ? { vrsta: "sporocilo_mcp", besedilo: "Dejanje zunanjega pomočnika (MCP) je zavrnjeno; nič ni izvedeno." } : null;
}

/**
 * F3: sme ukaz mimo modela? Takojsnji (varni) ukazi samo, ce stikalo »takojsnjiUkazi« ni izklopljeno; izklopljeno = gre modelu.
 * Ostali lokalni ukazi (vpis, postopek z vrednostjo ...) ostanejo lokalni: njihovo besedilo je lahko geslo in ne sme modelu.
 */
export async function brezModela(dir: string | undefined, u: UkazStreznika, odv: OdvisnostiLokalnih = {}): Promise<boolean> {
  // potrjeno dejanje MCP ostane lokalno, sicer bi lastnikova potrditev ob izklopljenem stikalu sla modelu
  if (opazovani.has(u)) return true;
  // »klikni <ime>«: lokalno samo ob natanko enem zadetku (nic ali vec = modelu); zaprta vrata pove lokalna pot, okna se prej ne bere
  if (u.vrsta === "klikni_ime") {
    const k = kontekstUpravljanja(dir, odv);
    // brez besede vloge je stavek ob zaprtih vratih lahko navaden pogovor (»pritisni na plin«)
    if (await vrata(k, u)) return !u.golo;
    return typeof (await elementZImenom(k, u.ime, odv, u.golo)) !== "string";
  }
  // »odpri poročilo« ali »preklopi na angleščino«: brez zadetka (ali ob zaprtih vratih za okna) stavek ni bil ta ukaz in gre modelu
  if (u.vrsta === "odpri_program") return !!edenProgram(u.ime, await namesceniProgrami(odv), u.izrecno) || (!!u.stran && (await takojsnjiUkaziVklopljeni(dir)));
  if (u.vrsta === "dovoljeni_programi" && u.pozabi !== undefined) return jeZapomnjen(resolveDataDir(dir), u.pozabi);
  if (u.vrsta === "preklopi_okno" && !u.izrecno) {
    const k = kontekstUpravljanja(dir, odv);
    return !(await vrata(k, u)) && (await oknaZaPreklop(k, u)).length > 0;
  }
  // navigacija (drsenje, varne tipke), razporeditev okna, glasnost, predvajanje in zaklep; stevilke ostanejo lokalne, sicer bi »pokaži številke« sel modelu, »klikni N« pa ne
  const takojsnji = ["drsi", "odpri_url", "okno", "glasnost", "predvajanje", "zakleni"].includes(u.vrsta) || (u.vrsta === "tipke" && varenZaGlas(u));
  return !takojsnji || (await takojsnjiUkaziVklopljeni(dir));
}

/**
 * »zaženi postopek izdaje« je lahko navaden pogovor: lokalni ukaz je samo, ce postopek obstaja, ali ce nosi korake ali vrednost
 * (ti sta lahko geslo in ne smeta modelu, tudi ob tipkarski napaki v imenu).
 */
function jeUkazPostopka(root: string, u: Extract<LokalniUkaz, { vrsta: "postopek" }>): boolean {
  if (u.dejanje === "seznam") return true;
  if (u.dejanje === "shrani") return /[:[]/.test(u.ostanek);
  const { ime, vrednost } = razcleniPostopek(u);
  if (vrednost !== undefined) return true;
  try {
    const j = JSON.parse(readFileSync(path.join(root, DATOTEKA_POSTOPKOV), "utf8")) as unknown;
    return !!j && typeof j === "object" && Object.hasOwn(j, ime);
  } catch {
    return false;
  }
}

const XDG_MAPA: Record<Exclude<(typeof MAPE)[number], "domov">, string> = { prenosi: "DOWNLOAD", dokumenti: "DOCUMENTS", slike: "PICTURES", videi: "VIDEOS", namizje: "DESKTOP", glasba: "MUSIC", javno: "PUBLICSHARE", predloge: "TEMPLATES" };
/** Kaj je Lina odprla, za anglesko besedilo. */
const ODPRTO_EN: Record<CiljOdpiranja, string> = {
  prenosi: "the Downloads folder", dokumenti: "the Documents folder", slike: "the Pictures folder", videi: "the Videos folder", namizje: "the Desktop folder", glasba: "the Music folder", javno: "the Public folder", predloge: "the Templates folder", domov: "your home folder",
  brskalnik: "the browser", datoteke: "the file manager", kalkulator: "the calculator", urejevalnik: "the text editor", nastavitve: "the settings",
};
/** Programi (Linux Mint/Cinnamon najprej, nato GNOME); brez lupine, brez argumentov iz besedila. */
const PROGRAMI: Record<Exclude<CiljOdpiranja, (typeof MAPE)[number]>, string[][]> = {
  brskalnik: [["x-www-browser"], ["xdg-open", "about:blank"]],
  datoteke: [["nemo"], ["nautilus"], ["xdg-open", "~"]],
  kalkulator: [["gnome-calculator"], ["mate-calc"], ["galculator"]],
  urejevalnik: [["xed"], ["gnome-text-editor"], ["gedit"]],
  nastavitve: [["cinnamon-settings"], ["gnome-control-center"]],
};

const privzetZagon = (program: string, args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<boolean>((res) => {
    const p = spawn(program, args, { env, stdio: "ignore", detached: true });
    p.once("error", () => res(false));
    p.once("spawn", () => { p.unref(); res(true); });
  });

const OPIS: Record<UkazStreznika["vrsta"], string> = {
  stevilke: "številke elementov", klikni_st: "klik po številki", klikni_ime: "klik po imenu", pokazi: "kazalec na element", potrdi_klik: "potrjen klik",
  drsi: "drsenje", tipke: "tipke", klik: "klik", vpisi: "vpis", oznaka: "oznaka na zaslonu", odpri: "odpiranje", posnetek: "posnetek zaslona v odložišče", snemaj: "snemanje zaslona",
  skrij_stevilke: "skrij številke", postopek: "postopek", potrdi_snemanje: "potrjeno snemanje zaslona", pricakuj: "čakanje na element", odpri_url: "odpiranje strani v brskalniku", sporocilo_mcp: "odgovor zunanjemu pomočniku", sporocilo: "odgovor na vprašanje", naloga_mcp: "naloga zunanjega pomočnika",
  odpri_program: "odpiranje programa", preklopi_okno: "preklop na okno", okno: "razporeditev okna (povečanje, pomanjšanje, polovica zaslona)", glasnost: "glasnost računalnika", predvajanje: "predvajanje medijev", zakleni: "zaklep računalnika",
  dovoljeni_programi: "zapomnjene potrditve programov",
};

type Kontekst = ReturnType<typeof kontekstUpravljanja>;
type VOknu = Extract<LokalniUkaz, { vrsta: "drsi" | "tipke" | "klik" | "vpisi" }>;
const napaka = (n: string): IzidLokalnega => ({ ok: false, napaka: n });

/* ------------------------------------------------------------------ Lina MCP (lina-mcp-izvedba.server.ts) */

/** Ukazi odjemalca MCP, ki cakajo lastnikovo potrditev, in okno, ki ga je lastnik videl v vprasanju (null = brez vezave). */
const opazovani = new WeakMap<object, Okno | null>();
/** Izid izvedbe po potrditvi za stanje_naloge. */
const izidiOpazovanih = new WeakMap<object, IzidLokalnega>();
/** Dejanja MCP, ki jih je lastnik potrdil s frazo, in cas potrditve (vprasanje je ze umaknjeno, izida se ni). */
const potrjeniMcp = new WeakMap<object, number>();
/**
 * Potrjeno dejanje MCP se izvaja: stanjePotrditveMcp ta cas vraca ni_potrjeno, zato cakanje (cakaj_s) pocaka na izid. Samo branje.
 * Velja najvec ROK_POTRDITVE_MS po potrditvi: izvedba, ki pade brez izida, cakanja ne drzi za vedno.
 */
export const seIzvajaMcp = (ukaz: object): boolean => !izidiOpazovanih.has(ukaz) && Date.now() - (potrjeniMcp.get(ukaz) ?? -Infinity) < ROK_POTRDITVE_MS;
export const PREDPONA_MCP = "Zunanji pomočnik (MCP) prosi: ";
export const PREMISLEK_MCP_MS = 2000;

/** Ali lastnik ze odloca o kliku, snemanju ali dejanju MCP (odjemalec MCP vprasanja nikoli ne zamenja). */
export function cakaPotrditevLokalnih(dir: string | undefined): boolean {
  const c = cakajociKlik.get(resolveDataDir(dir));
  return !!c && seCaka(c);
}

export type UkazMcp = Extract<UkazStreznika, { vrsta: "drsi" | "tipke" | "vpisi" | "odpri" | "odpri_url" | "stevilke" | "potrdi_klik" | "naloga_mcp" }>;
/** Projekt, ki je nastal iz potrjene naloge odjemalca MCP (stanje_naloge bere samo njegovo fazo). */
const projektiNalogMcp = new WeakMap<object, string>();
export const projektNalogeMcp = (ukaz: object): string | undefined => projektiNalogMcp.get(ukaz);

/**
 * Dejanje odjemalca MCP caka lastnikovo frazo (ponudba-potrditve.ts FRAZA_MCP) v Lini (velja samo za zadnje Linino sporocilo in eno minuto). Vprasanje sestavi koda;
 * klicatelj ga doda v pogovor. Po potrditvi gre ukaz znova skozi vsa vrata. null = lastnik ze odloca: preverba in zapis sta v istem
 * koraku (brez await), zato MCP nikoli ne zamenja lastnikovega vprasanja; lastnikovo pa zamenja vprasanje MCP.
 */
export function cakajPotrditevMcp(dir: string | undefined, ukaz: UkazMcp, opis: string, okno: Okno | null): string | null {
  if (cakaPotrditevLokalnih(dir)) return null;
  const vprasanje = `${PREDPONA_MCP}${opis}${KONEC_MCP}`;
  cakajociKlik.set(resolveDataDir(dir), { cas: Date.now(), ukaz, vprasanje, izvorno: vprasanje });
  opazovani.set(ukaz, okno);
  return vprasanje;
}

/** Umakne to (ali katero koli) cakajoce dejanje MCP, nikoli lastnikovega vprasanja, ki ga je medtem zamenjalo. */
export function umakniPotrditevMcp(dir: string | undefined, ukaz?: object): void {
  const root = resolveDataDir(dir);
  const c = cakajociKlik.get(root);
  if (c && (ukaz ? c.ukaz === ukaz : opazovani.has(c.ukaz))) {
    cakajociKlik.delete(root);
    javiKonecMcp(root, c, "umaknjeno");
  }
}

/**
 * Lastnik na racunalniku dovoli cakajoce dejanje MCP iz shrambe vprasanj (geslo ze preverjeno). Ista vrata kot fraza: premislek,
 * rok in isto dejanje. null = ne caka vec, je prehitro ali je drugo dejanje. Izvedba ostane pri klicatelju.
 */
export function potrdiCakajociMcp(dir: string | undefined, ukaz: object): UkazMcp | null {
  const root = resolveDataDir(dir);
  const c = cakajociKlik.get(root);
  if (!c?.izvorno || c.ukaz !== ukaz || !seCaka(c) || Date.now() - c.cas < PREMISLEK_MCP_MS) return null;
  cakajociKlik.delete(root);
  potrjeniMcp.set(c.ukaz, Date.now());
  return c.ukaz as UkazMcp;
}

/** »klikni N« za odjemalca MCP: element s seznama stevilk in okno z naslovom, kot je bilo ob seznamu. */
export function klikMcp(dir: string | undefined, st: number): { ukaz: UkazMcp; opis: string; okno: Okno } | { napaka: string } {
  const e = elementSt(resolveDataDir(dir), st);
  if ("napaka" in e) return e;
  return { ukaz: { vrsta: "potrdi_klik", el: e.el, okno: e.okno }, opis: `klik ${st}: ${e.opis} v oknu »${kratko(e.okno.naslov ?? "", 80)}«`, okno: e.okno };
}

/** Ali ima gostitelj naslova samo javne naslove IP (brez odgovora DNS = ne). */
// shortcut: brskalnik ime razresi znova (DNS rebinding med preverbo in odpiranjem ostane mozen); poln popravek je le posrednik z vezanim IP
export async function jeJavenGostitelj(url: string, odv: OdvisnostiLokalnih): Promise<boolean> {
  // pocasen DNS ne sme ustaviti vrste dejanj: po 3 s velja, da naslov ni javen
  let ura: NodeJS.Timeout | undefined;
  const rok = new Promise<string[]>((r) => { ura = setTimeout(r, 3_000, []); });
  const ip = await Promise.race([(odv.razresi ?? razresiDns)(new URL(url).hostname).catch(() => [] as string[]), rok]).finally(() => clearTimeout(ura));
  return ip.length > 0 && !ip.some(jeZasebniIp);
}

/** Stanje dejanja MCP: se caka, izvedeno (z izidom) ali ni potrjeno (zavrzeno, poteklo, drugo sporocilo). */
export function stanjePotrditveMcp(dir: string | undefined, ukaz: object): { stanje: "caka_potrditev"; cas: number } | { stanje: "ni_potrjeno" } | { stanje: "izvedeno"; izid: IzidLokalnega } {
  const izid = izidiOpazovanih.get(ukaz);
  if (izid) return { stanje: "izvedeno", izid };
  const c = cakajociKlik.get(resolveDataDir(dir));
  return c?.ukaz === ukaz && seCaka(c) ? { stanje: "caka_potrditev", cas: c.cas } : { stanje: "ni_potrjeno" };
}

/** Izvede lokalni ukaz; odgovor je kratek opis za pogovor (uspeh ali razlog z navodilom). */
export async function izvediLokalniUkaz(dir: string | undefined, u: UkazStreznika, odv: OdvisnostiLokalnih = {}): Promise<IzidLokalnega> {
  if (!opazovani.has(u)) return izvediUkaz(dir, u, odv);
  const izid = (await zadrzekMcp(dir, opazovani.get(u) ?? null, odv)) ?? (await izvediUkaz(dir, u, odv));
  izidiOpazovanih.set(u, izid);
  return izid;
}

/** Po potrditvi dejanja MCP: »Ustavi vse« in isto okno, kot ga je lastnik videl v vprasanju; null = naprej skozi obicajna vrata. */
async function zadrzekMcp(dir: string | undefined, okno: Okno | null, odv: OdvisnostiLokalnih): Promise<IzidLokalnega | null> {
  if (await ustavljenoVse(resolveDataDir(dir))) return napaka("Lastnik je ustavil vse (»Ustavi vse«): dejanje ni izvedeno.");
  if (!okno) return null;
  const k = kontekstUpravljanja(dir, odv);
  const o = await k.oknoVOspredju();
  const isto = typeof o !== "string" && o.xid === okno.xid && o.pid === okno.pid && (okno.naslov === undefined || o.naslov === okno.naslov) && (await k.zagonProcesa(o.pid)) === okno.zagon;
  return isto ? null : napaka("Okno pod Lino se je od vprašanja zamenjalo: Lina dejanja ni izvedla.");
}

async function izvediUkaz(dir: string | undefined, u: UkazStreznika, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const k = kontekstUpravljanja(dir, odv);
  stanje(k.root).pozabi(); // »še enkrat« velja samo za ukaz, ki se je izvedel zadnji
  if (u.vrsta === "sporocilo_mcp") return { ok: true, rezultat: u.besedilo, izVirov: true }; // opomnik ponovi besedilo odjemalca
  if (u.vrsta === "sporocilo") return { ok: true, rezultat: u.besedilo, ...(u.samoPrikaz ? { izVirov: true, samoPrikaz: true } : {}) };
  // naloga odjemalca MCP: samo potrjena z lastnikovo frazo (lokalniUkazIzBesedila je iz besedila ne razbere; brez vprasanja MCP je ni)
  if (u.vrsta === "naloga_mcp") {
    if (!potrjeniMcp.has(u)) return napaka("Naloga zunanjega pomočnika ni potrjena.");
    const r = await (odv.zazeniNalogoMcp ?? (async (root, b) => (await import("./asistent-pogovor.server.ts")).zazeniNalogoZunanjegaPomocnika(root, b)))(k.root, u.besedilo);
    if (r.projektId) projektiNalogMcp.set(u, r.projektId);
    // sporocilo nosi besedilo odjemalca (cilj): v pogovoru je podatek
    return r.ok ? { ok: true, rezultat: r.sporocilo, izVirov: true } : { ok: false, napaka: r.sporocilo, izVirov: true };
  }
  // urejanje postopkov je datoteka v Linini mapi (ne dejanje na zaslonu); zagon gre skozi vrata pri vsakem koraku
  if (u.vrsta === "postopek") return postopek(dir, u, odv);
  // seznam in preklic zapomnjenih potrditev: datoteka v Linini mapi, ne dejanje na zaslonu (preklic deluje tudi ob zaprtih vratih)
  if (u.vrsta === "dovoljeni_programi") return dovoljeniProgrami(k, u);
  // skrivanje lastnih oznak ni dejanje v oknu
  if (u.vrsta === "skrij_stevilke") {
    stevilke.delete(k.root);
    await skrijOznake(k, odv);
    return { ok: true, rezultat: "Številke sem skrila." };
  }
  // namescen program z istim imenom ima prednost pred znano stranjo
  if (u.vrsta === "odpri_program" && u.stran && !edenProgram(u.ime, await namesceniProgrami(odv), u.izrecno)) return izvediUkaz(dir, { vrsta: "odpri_url", url: u.stran }, odv);
  const zaprto = await vrata(k, u);
  if (zaprto) {
    if (zaprto.ok) return zaprto;
    // razlog zaklepa je ze v jeziku uporabnika; da je razlog zaklep, povedo vrata (brez drugega branja zaklepa, ki bi lahko vrnilo drugo stanje)
    const { zaklep, ...izid } = zaprto;
    return u.vrsta === "glasnost" ? glasnostZavrnjena(k, izid.napaka, !!zaklep) : u.vrsta === "predvajanje" ? predvajanjeZavrnjeno(k, izid.napaka, !!zaklep) : izid;
  }
  if (jeUkazNamizja(u)) return izvediUkazNamizja(k, u, odv);
  if (u.vrsta === "odpri") return odpri(k, u.kaj, odv);
  if (u.vrsta === "odpri_url") return odpriUrl(k, u.url, odv, opazovani.has(u));
  if (u.vrsta === "klikni_st") return kliknemN(k.root, u.st);
  if (u.vrsta === "klikni_ime") return kliknemIme(k, u.ime, odv, u.golo);
  // izpis in napake teh ukazov nosijo besedilo tujega okna (imena, naslov): v zgodovini so podatek
  if (u.vrsta === "stevilke" || u.vrsta === "pokazi" || u.vrsta === "potrdi_klik") return { ...(await vDrevesu(k, u, odv)), izVirov: true };
  if (u.vrsta === "pricakuj") return vDrevesu(k, u, odv);
  if (!k.program("xdotool")) return { ok: false, napaka: "Manjka program xdotool. Namestite ga sami: sudo apt install xdotool (Lina ne namešča paketov)." };
  if (u.vrsta === "oznaka") return oznaka(k, u.besedilo, odv);
  if (u.vrsta === "posnetek") return posnetekVOdlozisce(k, odv);
  if (u.vrsta === "snemaj") return vprasajSnemanje(k, u.sekund);
  if (u.vrsta === "potrdi_snemanje") return snemaj(k, u);
  const izid = await zaporednoMiska(async () => {
    // znova: med cakanjem v vrsti se je zaslon lahko zaklenil
    const zaklep = await k.zaklep();
    return zaklep ? napaka(zaklep) : vOknu(k, u);
  });
  if (izid.ok) stanje(k.root).izvedeno(u);
  return izid;
}

/** Vrata pred vsakim dejanjem na zaslonu (okolje, stikali, dry-run, zaklep); null = naprej. zaklep: razlog zavrnitve je zaklep zaslona. */
async function vrata(k: Kontekst, u: UkazStreznika): Promise<(IzidLokalnega & { zaklep?: true }) | null> {
  const r = k.okoljeRazlog();
  if (r) return { ok: false, napaka: r };
  // tudi »odpri«: v nacinu »Ozadje« brez Lininega zaslona bi se program odprl na lastnikovem zaslonu
  const off = await k.stikali(true);
  if (off) return izVrat(off);
  // vpisano besedilo (lahko geslo) ne gre v opis dry-run: ta pride v odgovor, zgodovino in spomin
  const namen = JSON.stringify(u.vrsta === "vpisi" ? { vrsta: u.vrsta, znakov: u.besedilo.length } : u);
  const suho = await k.suhoZagon(`lokalni ukaz (${OPIS[u.vrsta]})`, { namen }, true, u.vrsta !== "zakleni");
  if (suho) return izVrat(suho);
  // »zakleni« gre tudi ob zaklenjenem ali neznanem stanju (varna smer); premor predvajanja prav tako (lastnik 27. 12. 2026: »Premor
  // predvajanja naj deluje tudi ob zaklenjenem zaslonu«) - samo premor, ne nadaljevanje ali preskok
  const zaklep = u.vrsta === "zakleni" || (u.vrsta === "predvajanje" && u.dejanje === "premor") ? null : await k.zaklep();
  return zaklep ? { ok: false, napaka: zaklep, zaklep: true } : null;
}

/** Okno pod kazalcem (xdotool getmouselocation); null = ni ga mogoce ugotoviti. */
async function podKazalcem(k: Kontekst): Promise<{ x: number; y: number; xid: string } | null> {
  const s = (await k.xdotool(["getmouselocation", "--shell"])) ?? "";
  const v = (ime: string) => new RegExp(`^${ime}=(\\d{1,12})$`, "m").exec(s)?.[1];
  const [x, y, xid] = [v("X"), v("Y"), v("WINDOW")];
  return x && y && xid ? { x: Number(x), y: Number(y), xid } : null;
}

/** Tik pred klikom gumba miske: kazalec je se vedno na (x, y) nad oknom xid (vmes se pojavi okno ali obvestilo, uporabnik premakne misko). */
async function seVedno(k: Kontekst, x: number, y: number, xid: string): Promise<boolean> {
  // naslov se lahko spremeni v istem oknu (zavihek brskalnika postane pošta ali banka): znova preverimo, nato položaj zadnji
  if (typeof (await dovoljeno(k, xid)) === "string") return false;
  const p = await podKazalcem(k);
  return !!p && p.xid === xid && p.x === x && p.y === y;
}
const DRUGO_OKNO = "Pod kazalcem je medtem drugo okno ali se kazalec premika: Lina ni kliknila.";

async function dovoljeno(k: Kontekst, xid: string): Promise<{ razred: string; naslov: string } | string> {
  const d = await k.podatkiOkna(xid);
  // okno brez razreda (otrok okna, koren, namizje) je neznano: zaprto, saj ne vemo, ali je Linino ali zasebno
  if (!d.razred) return "Okna pod kazalcem ni mogoče prepoznati.";
  if (prepovedanoOkno(d.razred, d.naslov)) return "To okno je Linino ali zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja.";
  return d;
}

/** Vpis po kosih: toliko znakov (grafemov) najvec se lahko vpise, potem ko okno izgubi fokus ali lastnik ustavi vse. */
const KOS_VPISA = 20;
const kosiVpisa = (b: string): string[] => {
  const g = [...new Intl.Segmenter("sl", { granularity: "grapheme" }).segment(b)].map((s) => s.segment);
  return Array.from({ length: Math.ceil(g.length / KOS_VPISA) }, (_, i) => g.slice(i * KOS_VPISA, (i + 1) * KOS_VPISA).join(""));
};

/**
 * Okno v ospredje pred tipkami ali vpisom. `tik` je dodatna preverba klicatelja (zanka: fokus); ZADNJI klic je vedno getactivewindow (med
 * branjem naslova fokus lahko prevzame drugo okno, npr. okno za geslo). Vrne razlog ali null.
 */
async function vOspredje(k: Kontekst, xid: string, tik?: () => Promise<string | null>): Promise<string | null> {
  await k.xdotool(["windowactivate", "--sync", xid]);
  // zavihek ali naslov se je lahko med aktivacijo spremenil v zasebnega
  const zdaj = await k.podatkiOkna(xid);
  if (!zdaj.razred || prepovedanoOkno(zdaj.razred, zdaj.naslov)) return "Okno je medtem postalo zasebno ali neznano: Lina ni pritisnila ničesar.";
  const razlog = await tik?.();
  if (razlog) return razlog;
  return (await k.xdotool(["getactivewindow"])) === xid ? null : "Okno se ni postavilo v ospredje, zato Lina ni pritisnila ničesar (tipke bi šle v drugo okno).";
}
/** Ena tipka ali bliznjica v okno `xid` (lokalni ukaz in zanka). null = oddana; negotov = xdotool je bil pognan, izida ni povedal. */
export async function pritisniTipke(k: Kontekst, xid: string, tipke: string, tik?: () => Promise<string | null>): Promise<{ napaka: string; negotov?: true } | null> {
  const razlog = await vOspredje(k, xid, tik);
  if (razlog) return { napaka: razlog };
  return (await k.xdotool(["key", "--clearmodifiers", tipke])) === null ? { napaka: "Pošiljanje tipk ni uspelo (xdotool).", negotov: true } : null;
}
/** Kolesce miske, kjer kazalec ze je, samo ce je na tej tocki res okno `xid` (lokalni ukaz in zanka). Vrne razlog ali null. */
export async function zavrtiKolesce(k: Kontekst, c: { x: number; y: number; xid: string }, gumb: string, krat: number): Promise<string | null> {
  if (!(await seVedno(k, c.x, c.y, c.xid))) return DRUGO_OKNO;
  return (await k.xdotool(["click", "--repeat", String(krat), "--delay", "15", gumb])) === null ? "Drsenje ni uspelo (xdotool)." : null;
}

async function vOknu(k: Kontekst, u: VOknu): Promise<IzidLokalnega> {
  if (u.vrsta === "klik" || u.vrsta === "drsi") {
    const p = await podKazalcem(k);
    const pod = p ? await dovoljeno(k, p.xid) : "Položaja kazalca ni mogoče ugotoviti.";
    if (u.vrsta === "klik") {
      // klik je vedno na kazalcu (kot v OpenSkyju): kazalec mora biti nad dovoljenim oknom, ne nad Lino
      if (typeof pod === "string") return { ok: false, napaka: `${pod} Za klik postavite kazalec nad okno, kamor naj Lina klikne.` };
      if (!(await seVedno(k, p!.x, p!.y, p!.xid))) return { ok: false, napaka: DRUGO_OKNO };
      const ok = await k.xdotool(["click", "--repeat", String(u.krat), "--delay", "80", String(u.gumb)]);
      const kaj = u.krat === 2 ? "Dvokliknila" : u.gumb === 3 ? "Desno kliknila" : "Kliknila";
      return ok === null ? { ok: false, napaka: "Klik ni uspel (xdotool)." } : { ok: true, rezultat: `${kaj} sem na kazalcu.` };
    }
    // drsenje: pod kazalcem, ce je tam dovoljeno okno; sicer kazalec na sredino okna pod Lino
    let cilj = typeof pod === "string" ? null : p!;
    if (!cilj) {
      const o = await k.oknoVOspredju();
      if (typeof o === "string") return { ok: false, napaka: o };
      if (prepovedanoOkno(o.razred, o.naslov)) return { ok: false, napaka: "Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne upravlja." };
      const g = await k.obsegOkna(o.xid);
      if (!g) return { ok: false, napaka: "Velikosti okna ni mogoče ugotoviti (xwininfo)." };
      cilj = { x: g.X + Math.floor(g.WIDTH / 2), y: g.Y + Math.floor(g.HEIGHT / 2), xid: o.xid };
      if ((await k.xdotool(["mousemove", "--sync", String(cilj.x), String(cilj.y)])) === null) return { ok: false, napaka: "Premik kazalca ni uspel." };
    }
    // sredina okna pod Lino je lahko pokrita (okno Line, zasebno okno): zavrtiKolesce preveri, da je na tocki res to okno
    const ni = await zavrtiKolesce(k, cilj, u.dy < 0 ? "4" : "5", Math.max(1, Math.round(Math.abs(u.dy) / 100)));
    return ni ? { ok: false, napaka: ni } : { ok: true, rezultat: `Pomaknila sem ${u.dy < 0 ? "gor" : "dol"} (lokalno, brez modela).` };
  }
  // tipke in vpis: okno pod Lino aktiviraj, preveri naslov in kot ZADNJI klic pred tipkami preveri, da je res v ospredju
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return { ok: false, napaka: o };
  if (prepovedanoOkno(o.razred, o.naslov)) return { ok: false, napaka: "Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina vanj ne tipka. Naredite to sami." };
  if (u.vrsta === "tipke") {
    const ni = await pritisniTipke(k, o.xid, u.tipke);
    return ni ? { ok: false, napaka: ni.napaka } : { ok: true, rezultat: `Pritisnila sem ${u.tipke} v oknu pod Lino.` };
  }
  const ni = await vOspredje(k, o.xid);
  if (ni) return { ok: false, napaka: ni };
  let vpisanih = 0;
  // razlog brez besedila: lahko je geslo
  const prekinjeno = (razlog: string): IzidLokalnega => ({ ok: false, napaka: `${razlog} Vpisala sem ${vpisanih} od ${u.besedilo.length} znakov; preostalih ne bom vpisala sama. Preverite, kaj je v polju.` });
  for (const kos of kosiVpisa(u.besedilo)) {
    if (vpisanih) {
      if (await ustavljenoVse(k.root)) return prekinjeno("Lastnik je ustavil vse (»Ustavi vse«).");
      // spet zadnji klic pred tipkami
      if ((await k.xdotool(["getactivewindow"])) !== o.xid) return prekinjeno("Okno med vpisom ni bilo več v ospredju.");
    }
    // besedilo (lahko geslo) po standardnem vhodu, ne v argumentih: /proc/<pid>/cmdline vidi vsak proces uporabnika
    if ((await k.xdotool(["type", "--clearmodifiers", "--delay", "12", "--file", "-"], kos)) === null) return prekinjeno(`Pošiljanje tipk ni uspelo (xdotool); zadnji del (do ${kos.length} znakov) je morda vpisan delno.`);
    vpisanih += kos.length;
  }
  return { ok: true, rezultat: `Vpisala sem ${vpisanih} znakov v okno pod Lino.` };
}

/** Okna upravljalnika (_NET_CLIENT_LIST_STACKING, od spodaj navzgor), desetiski id; [] = ni oken, null = seznama ni mogoce prebrati. */
async function idjiOken(k: Kontekst): Promise<string[] | null> {
  const xp = k.program("xprop");
  const seznam = xp ? await k.izvedi(xp, ["-root", "_NET_CLIENT_LIST_STACKING"], { timeout: 5000, env: k.ozkoOkolje() }).then((r) => k.besedilo(r.stdout)).catch(() => "") : "";
  return seznam.includes("window id #") ? [...seznam.matchAll(/0x[0-9a-fA-F]{1,10}/g)].map((m) => String(parseInt(m[0], 16))) : null;
}

/** Lastnik program vidi sam, zato na odgovor ne caka dolgo; na Lininem zaslonu velja daljsi rok peskovnika. */
const ROK_OKNA_MS = 2_000;
/** Odgovor po zagonu: »Odprla sem« samo ob vidnem oknu, sicer pove, da ga se ni; ob delu v ozadju pove se kraj. Besedili: [okno je, okna ni]. */
export async function izidOdpiranja(k: Kontekst, brezOkna: true | undefined, sl: readonly [string, string], en: readonly [string, string]): Promise<IzidLokalnega> {
  const ang = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en", linin = !!okoljeLininegaZaslona();
  const kje = !linin ? "" : ang ? " on Lina's screen" : " na Lininem zaslonu";
  const ni = !brezOkna ? "" : ang ? (linin ? ", but there is no window yet" : ", but I do not see a new window yet") : linin ? ", okna pa še ni" : ", novega okna pa še ne vidim";
  return { ok: true, rezultat: `${(ang ? en : sl)[brezOkna ? 1 : 0]}${kje}${ni}.` };
}

/**
 * N7: na Lininem zaslonu samo v peskovniku. `razlog` = zakaj programa ni zagnala; `brezOkna` = tece, a okna (se) ni. `caka`: zaganjalnik, ki se
 * konca (gtk-launch), mora vrniti kodo 0.
 */
export async function zazeniNaZaslonu(k: Kontekst, odv: OdvisnostiLokalnih, caka: boolean, program: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ ok: boolean; razlog?: string; brezOkna?: true }> {
  const v = await ukazNaZaslonu(k, program, args, env);
  if (!v) return { ok: false, razlog: BESEDILA_PESKOVNIKA[await razresiJezikUporabnika(k.root).catch(() => "sl" as const)][await razlogBrezZagona(k)] };
  const lazni = caka ? odv.pozeni : odv.zazeni;
  if (lazni) return { ok: await lazni(v.program, v.args, v.env) };
  const linin = !!okoljeLininegaZaslona();
  // okno je novo po oznaki, ne po naslovu: tega menja tudi samo (skladba, »● Pošta«). Na Lininem zaslonu se stran ali dokument lahko odpre v
  // zavihku ze odprtega okna, tam je nov naslov edini znak
  const zNaslovom = linin && args.length > (caka ? 1 : 0);
  const okno = async () => {
    const id = (await k.xdotool(["getactivewindow"])) ?? "";
    return id && zNaslovom ? `${id} ${await k.xdotool(["getwindowname", id])}` : id;
  };
  const prej = await okno();
  const novoAktivno = async () => !["", prej].includes(await okno());
  if (linin) {
    const izid = await zazeniVPeskovniku(k.root, v, caka, novoAktivno, odv.rokOkna);
    return { ok: izid !== "ni", ...(izid === "tece" ? { brezOkna: true as const } : {}) };
  }
  const prejOkna = await idjiOken(k);
  if (!(await (caka ? pozeni : privzetZagon)(v.program, v.args, v.env))) return { ok: false };
  if (!k.program("xdotool") && !k.program("xprop")) return { ok: true, brezOkna: true }; // oken ni s cim prebrati
  // shortcut: okno, na katero lastnik v tem casu preklopi sam, velja za odprto (brez seznama oken in brez aktivnega okna pred zagonom vsako, ki
  // postane aktivno); ce bo to motilo, primerjaj PID
  // rok klicatelja velja Lininemu zaslonu: zanka tam caka tudi 90 s
  for (const rok = performance.now() + Math.min(odv.rokOkna ?? ROK_OKNA_MS, ROK_OKNA_MS); ; await pocakajPrivzeto(200)) {
    // aktivnega okna pred zagonom ni bilo mogoce prebrati: odloca samo seznam oken, ce je
    if (((prej || !prejOkna?.length) && (await novoAktivno())) || (prejOkna && (await idjiOken(k))?.some((id) => !prejOkna.includes(id)))) return { ok: true };
    if (performance.now() >= rok) return { ok: true, brezOkna: true };
  }
}

async function odpri(k: Kontekst, kaj: CiljOdpiranja, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const env = k.ozkoOkolje();
  const dom = env.HOME || homedir();
  if ((MAPE as readonly string[]).includes(kaj)) {
    if (okoljeLininegaZaslona()) {
      return napaka((await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en" ? "Programs on Lina's screen do not see your folders, so I did not open it there. Give me a task that needs a file and I will ask you for exactly that one." : "Programi na Lininem zaslonu vaših map ne vidijo, zato je tam nisem odprla. Dajte mi nalogo, ki potrebuje datoteko, in vprašala vas bom natanko zanjo.");
    }
    const xdg = k.program("xdg-user-dir");
    const pot = kaj === "domov" ? dom : xdg ? await k.izvedi(xdg, [XDG_MAPA[kaj as keyof typeof XDG_MAPA]], { timeout: 3000, env }).then((r) => k.besedilo(r.stdout).trim()).catch(() => "") : "";
    // samo absolutna pot v domaci mapi (xdg-user-dir lahko vrne karkoli iz user-dirs.dirs); razresene povezave na obeh straneh (~/Prenosi -> /etc)
    const [pravaPot, pravDom] = pot && path.isAbsolute(pot) ? await Promise.all([realpath(pot), realpath(dom)]).catch(() => ["", ""]) : ["", ""];
    const rel = pravaPot && pravDom ? path.relative(pravDom, pravaPot) : "..";
    // za mapo, ki ni nastavljena, xdg-user-dir vrne dom
    if ((rel === "" && kaj !== "domov") || rel.startsWith("..") || path.isAbsolute(rel)) return { ok: false, napaka: `Mape »${kaj}« ni mogoče najti (xdg-user-dir).` };
    const xo = k.program("xdg-open");
    const zagnana = xo ? await zazeniNaZaslonu(k, odv, false, xo, [pravaPot], env) : { ok: false };
    if (!zagnana.ok) return { ok: false, napaka: "Odpiranje mape ni uspelo (xdg-open)." };
    const mapo = kaj === "domov" ? "domačo mapo" : `mapo ${kaj}`;
    return izidOdpiranja(k, zagnana.brezOkna, [`Odprla sem ${mapo}`, `Odpiram ${mapo}`], [`I opened ${ODPRTO_EN[kaj]}`, `I am opening ${ODPRTO_EN[kaj]}`]);
  }
  for (const [ime, ...args] of PROGRAMI[kaj as keyof typeof PROGRAMI]) {
    const prog = k.program(ime!);
    if (!prog) continue;
    const zagnan = await zazeniNaZaslonu(k, odv, false, prog, args.map((x) => (x === "~" ? (okoljeLininegaZaslona() ? "." : dom) : x)), env);
    if (zagnan.razlog) return napaka(zagnan.razlog);
    if (zagnan.ok) return izidOdpiranja(k, zagnan.brezOkna, [`Odprla sem ${kaj}`, `Zagnala sem ${kaj}`], [`I opened ${ODPRTO_EN[kaj]}`, `I started ${ODPRTO_EN[kaj]}`]);
  }
  return { ok: false, napaka: `Za »${kaj}« na tem računalniku ni nameščenega programa.` };
}

/** F3 »odpri example.com«: privzeti brskalnik prek xdg-open (brez lupine); zasebne strani (posta, banka, gesla) Lina ne odpira. */
async function odpriUrl(k: Kontekst, url: string, odv: OdvisnostiLokalnih, izMcp: boolean): Promise<IzidLokalnega> {
  // meja zaupanja: ukaz lahko pride tudi iz shranjenega postopka
  const href = urlZaOdpiranje(url);
  if (!href) return napaka("Naslov ni veljaven (samo http ali https, brez uporabniškega imena in gesla).");
  // začasni e-naslov iz kataloga (temp-mail.org) ni lastnikov poštni predal
  if (zasebnoNaRacunalniku(new URL(href).hostname) && !SPLETNE_APLIKACIJE.some((a) => a.naslov === href)) return napaka("To je zasebna stran (pošta, klepet, gesla, banka): odprite jo sami.");
  // naslov je izbral zunanji pomocnik: tudi DNS mora kazati v javno omrezje
  if (izMcp && !(href.startsWith("https:") && (await jeJavenGostitelj(href, odv)))) return napaka("Naslov kaže v zasebno omrežje ali ga ni mogoče razrešiti: Lina ga ni odprla.");
  const xo = k.program("xdg-open");
  const zagnan = xo ? await zazeniNaZaslonu(k, odv, false, xo, [href], k.ozkoOkolje()) : { ok: false };
  if (!zagnan.ok) return napaka(zagnan.razlog ?? "Odpiranje strani ni uspelo (xdg-open).");
  const stran = new URL(href).hostname;
  return izidOdpiranja(k, zagnan.brezOkna, [`Odprla sem ${stran} v brskalniku`, `Odpiram ${stran} v brskalniku (morda v novem zavihku)`], [`I opened ${stran} in the browser`, `I am opening ${stran} in the browser (maybe in a new tab)`]);
}

/** Okno pod Lino veze na nalogo lokalnih ukazov prek orodja dovoli_okno (iste preverbe: zasebno, PID, cas zagona, drevo). */
async function vezi(k: Kontekst, odv: OdvisnostiLokalnih): Promise<VezavaOkna | string> {
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return o;
  // zasebno okno in okno Line zavrne dovoli_okno_racunalnika sam
  const dovoli = orodjaUpravljanja(k.root, odv).find((x) => x.definicija.ime === "dovoli_okno_racunalnika")!;
  // lastnikov ukaz je potrditev vezave (kot »Dovoli enkrat«), samo za okno, ki je zdaj pod Lino
  const iz = await dovoli.izvedi({ okno: o.xid, aplikacija: o.razred, naslov: o.naslov, namen: "lokalni ukaz lastnika" }, { nalogaId: nalogaLokalnih(k.root), signal: AbortSignal.timeout(20_000), potrjeno: true });
  if (!("ok" in iz) || !iz.ok) return "ok" in iz && !iz.ok ? iz.napaka : "Okna ni mogoče dovoliti.";
  const v = await k.vezava(nalogaLokalnih(k.root));
  if (typeof v === "string") return v;
  if (!v.bus || !v.okno) return "Aplikacija pod Lino nima drevesa dostopnosti, zato številk in »pokaži na« ni.";
  return v;
}

async function elementiOkna(k: Kontekst, v: VezavaOkna, celo = false): Promise<Array<Element & { klik: boolean; omogocen: boolean }> | string> {
  const h = await k.pomocnik("drevo", { ...(await k.argVezave(v)), najvec: 300, rokMs: k.rokIskanja() });
  if (h.ok !== true || !Array.isArray(h.vozlisca)) return k.razlogPomocnika(h);
  if (celo && h.prekinjeno) return "Okno pod Lino ima več elementov, kot jih je mogoče prebrati naenkrat.";
  return (h.vozlisca as Record<string, unknown>[])
    .filter((e) => e.vloga !== "geslo" && typeof e.id === "string")
    .map((e) => ({
      id: e.id as string,
      vloga: String(e.vloga ?? ""),
      ime: String(e.ime ?? ""),
      obseg: Array.isArray(e.obseg) && e.obseg.length === 4 ? e.obseg.map(Number) : null,
      klik: Array.isArray(e.dejanja) && e.dejanja.some((d) => KLIK_DEJANJA.includes(String(d))),
      omogocen: !(Array.isArray(e.stanje) && e.stanje.includes("onemogoceno")),
    }));
}

// naglasi stran kot v govorjeno() (lokalni-ukazi.ts): »pokaži na Café« mora najti element »Café«
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC").toLowerCase().replace(/[čć]/g, "c").replace(/š/g, "s").replace(/ž/g, "z").replace(/\s+/g, " ").trim();
const BESEDE_VLOG = /^(?:gumb|gumbu|povezav[ao]|polje|meni|zavihek|button|link|field|menu|tab) | (?:gumb|povezava|polje|button|link|field)$/g;

const pocakajPrivzeto = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function vDrevesu(k: Kontekst, u: Extract<UkazStreznika, { vrsta: "stevilke" | "pokazi" | "potrdi_klik" | "pricakuj" }>, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  if (u.vrsta === "pricakuj") {
    // OpenSky »wait for« / »expect«: natanko en element s tem imenom (brez besed vlog); vezano okno gre postopku za preverbo naslednjega koraka
    const isci = norm(u.ime).replace(BESEDE_VLOG, "").trim();
    const konec = Date.now() + u.ms;
    for (;;) {
      const v = await vezi(k, odv);
      if (typeof v === "string") return napaka(v);
      const el = await elementiOkna(k, v);
      if (typeof el === "string") return napaka(el);
      const n = el.filter((e) => norm(e.ime) === isci).length;
      if (n === 1) return { ok: true, rezultat: `Element »${kratko(u.ime, 80)}« je v oknu pod Lino.`, okno: v.xid };
      if (Date.now() >= konec) return napaka(n > 1 ? `V oknu je več elementov »${kratko(u.ime, 80)}«.` : `Elementa »${kratko(u.ime, 80)}« v oknu pod Lino ni.`);
      await (odv.pocakaj ?? pocakajPrivzeto)(150);
    }
  }
  if (u.vrsta === "potrdi_klik") {
    stevilke.delete(k.root);
    await skrijOznake(k, odv);
    const zdaj = vezavaNaloge(nalogaLokalnih(k.root));
    if (!zdaj || zdaj.xid !== u.okno.xid || zdaj.pid !== u.okno.pid || zdaj.zagon !== u.okno.zagon) return { ok: false, napaka: "Okno se je od seznama številk zamenjalo: Lina ni kliknila. Recite znova »pokaži številke«." };
    // dejanje dostopnosti (brez miske) prek orodja: znova preveri vezavo, vlogo in ime elementa
    const dej = orodjaUpravljanja(k.root, odv).find((x) => x.definicija.ime === "dejanje_v_oknu_racunalnika")!;
    const iz = await dej.izvedi({ id: u.el.id, vloga: u.el.vloga, ime: u.el.ime, ...(u.el.obseg ? { obseg: u.el.obseg } : {}), dejanje: "klik", namen: "klikni N (lastnik potrdil z »da«)" }, { nalogaId: nalogaLokalnih(k.root), signal: AbortSignal.timeout(20_000), potrjeno: true });
    return "ok" in iz ? (iz.ok ? { ok: true, rezultat: iz.rezultat, izVirov: true } : iz) : { ok: false, napaka: "Klik ni uspel." };
  }
  const v = await vezi(k, odv);
  if (typeof v === "string") return { ok: false, napaka: v };
  // nova vezava (tudi »pokaži na«) razveljavi star seznam stevilk in njegove oznake
  stevilke.delete(k.root);
  await skrijOznake(k, odv);
  const el = await elementiOkna(k, v);
  if (typeof el === "string") return { ok: false, napaka: el };
  if (u.vrsta === "stevilke") {
    const klik = el.filter((e) => e.klik && e.omogocen).slice(0, 60).map(({ id, vloga, ime, obseg }) => ({ id, vloga, ime, obseg }));
    if (!klik.length) return { ok: false, napaka: "V oknu pod Lino ni elementov, na katere bi lahko kliknila." };
    stevilke.set(k.root, { cas: Date.now(), elementi: klik, okno: { xid: v.xid, pid: v.pid, zagon: v.zagon, naslov: v.naslov } });
    const vrstice = klik.map((e, i) => `${i + 1}. [${kratko(e.vloga, 30)}] ${kratko(e.ime, 80) || "(brez imena)"}`);
    // OpenSky: stevilke tudi na zaslonu (20 s), levo zgoraj na elementu; samo stevilke (ne imena), samo znotraj vezanega okna, brez prekrivanja
    const g = await k.obsegOkna(v.xid);
    const oznake: Array<{ x: number; y: number; besedilo: string }> = [];
    klik.forEach((e, i) => {
      const [x, y] = (e.obseg ?? []) as number[];
      if (!g || x === undefined || y === undefined || x < g.X || y < g.Y || x >= g.X + g.WIDTH || y >= g.Y + g.HEIGHT) return;
      if (oznake.some((o) => Math.abs(o.x - x) < 24 && Math.abs(o.y - y) < 20)) return;
      oznake.push({ x, y, besedilo: String(i + 1) });
    });
    const r = oznake.length ? await pokaziOznake(k, odv, oznake, 20) : "elementi nimajo položaja v oknu";
    return { ok: true, izVirov: true, rezultat: `Elementi okna pod Lino (recite »klikni N« ali »skrij številke«):\n${vrstice.join("\n")}${r ? `\n(Številk na zaslonu ni: ${r})` : ""}` };
  }
  // pokazi: enako ime ali en sam element, katerega ime vsebuje iskano (brez besed vlog: »gumb Shrani« = »Shrani«); vec zadetkov = vprasaj
  const isci = norm(u.ime).replace(BESEDE_VLOG, "").trim();
  if (!isci) return { ok: false, napaka: "Povejte ime elementa." };
  const enaki = el.filter((e) => norm(e.ime) === isci);
  const zadetki = enaki.length ? enaki : el.filter((e) => e.ime && norm(e.ime).includes(isci));
  if (zadetki.length > 1) return { ok: false, napaka: `Več elementov ustreza »${kratko(u.ime, 80)}«: ${zadetki.slice(0, 10).map((e) => `[${kratko(e.vloga, 30)}] »${kratko(e.ime, 80)}«`).join(", ")}. Povejte celo ime.` };
  const z = zadetki[0];
  if (!z?.obseg) return { ok: false, napaka: `Elementa »${kratko(u.ime, 80)}« v oknu pod Lino ni.` };
  const g = await k.obsegOkna(v.xid);
  const [x, y, w, h] = z.obseg as [number, number, number, number];
  const cx = Math.round(x + w / 2), cy = Math.round(y + h / 2);
  // kazalec samo znotraj okna, ki ga je Lina vezala
  if (!g || cx < g.X || cy < g.Y || cx >= g.X + g.WIDTH || cy >= g.Y + g.HEIGHT) return { ok: false, napaka: "Element je zunaj okna (ni viden)." };
  const ok = await zaporednoMiska(() => k.xdotool(["mousemove", String(cx), String(cy)]));
  if (ok === null) return { ok: false, napaka: "Premik kazalca ni uspel." };
  // 0.2.51 (Skydive 3): okvir okoli kontrolnika (meje AT-SPI, obrezane na vezano okno) in oznaka »Klikni: ime« - Lina NE klikne;
  // risba je lokalna (okno pomocnika, prepustno za klike, brez fokusa), izgine po 10 s, ob Esc ali kliku v kontrolnik
  const o = okvirVOknu([x, y, w, h], g);
  const en = (await razresiJezikUporabnika(k.root).catch(() => "sl")) === "en";
  const r = await pokaziOznake(k, odv, [{ ...polozajOznake(o, g), besedilo: `${en ? "Click" : "Klikni"}: ${kratko(z.ime, 60) || kratko(z.vloga, 30)}` }], SEKUND_OKVIRJA, o);
  const opis = `Kazalec je na [${kratko(z.vloga, 30)}] »${kratko(z.ime, 80)}«.`;
  return { ok: true, izVirov: true, rezultat: r ? `${opis} (Okvirja na zaslonu ni: ${r})` : `${opis} Okvir je na zaslonu ${SEKUND_OKVIRJA} s (Esc ali klik nanj ga skrije); kliknete sami.` };
}

function elementSt(root: string, st: number): { el: Element; okno: Okno; opis: string } | { napaka: string } {
  const s = stevilke.get(root);
  if (!s || Date.now() - s.cas > ROK_STEVILK_MS) return { napaka: "Najprej recite »pokaži številke« (seznam velja 5 minut)." };
  const el = s.elementi[st - 1];
  if (!el) return { napaka: `Številke ${st} ni (seznam ima ${s.elementi.length} elementov).` };
  return { el, okno: s.okno, opis: `[${kratko(el.vloga, 30)}] »${kratko(el.ime, 80) || "(brez imena)"}«` };
}

/** »klikni N«: samo vprasanje; klik sele po lastnikovem »da« v naslednjem sporocilu. */
function kliknemN(root: string, st: number): IzidLokalnega {
  const e = elementSt(root, st);
  if ("napaka" in e) return napaka(e.napaka);
  const vprasanje = `Kliknem ${st}: ${e.opis}? Odgovorite »da« (velja 1 minuto).`;
  cakajociKlik.set(root, { cas: Date.now(), ukaz: { vrsta: "potrdi_klik", el: e.el, okno: e.okno }, vprasanje });
  return { ok: true, izVirov: true, rezultat: vprasanje };
}

/** Edini omogoceni element s klikom, katerega ime je ENAKO iskanemu (brez besed vlog); sicer razlog (nic, vec, okna ni mogoce vezati). celo: tudi odrezano drevo je razlog, ker »edini« ni dokazan. */
async function elementZImenom(k: Kontekst, ime: string, odv: OdvisnostiLokalnih, celo?: boolean): Promise<{ el: Element; okno: Okno } | string> {
  const isci = norm(ime).replace(BESEDE_VLOG, "").trim();
  const v = isci ? await vezi(k, odv) : "Povejte ime elementa.";
  if (typeof v === "string") return v;
  const el = await elementiOkna(k, v, celo);
  if (typeof el === "string") return el;
  const zadetki = el.filter((e) => e.klik && e.omogocen && norm(e.ime) === isci);
  if (zadetki.length !== 1) return zadetki.length ? `V oknu pod Lino je več elementov »${kratko(ime, 80)}«: recite »pokaži številke« in »klikni N«.` : `Elementa »${kratko(ime, 80)}«, na katerega bi lahko kliknila, v oknu pod Lino ni.`;
  const { id, vloga, ime: imeEl, obseg } = zadetki[0]!;
  return { el: { id, vloga, ime: imeEl, obseg }, okno: { xid: v.xid, pid: v.pid, zagon: v.zagon } };
}

/** »klikni <ime>«: kot »klikni N« samo vprasanje; klik (ista pot potrdi_klik) sele po lastnikovem »da«, tudi za nedolzna imena. */
async function kliknemIme(k: Kontekst, ime: string, odv: OdvisnostiLokalnih, celo?: boolean): Promise<IzidLokalnega> {
  const e = await elementZImenom(k, ime, odv, celo);
  // nova vezava razveljavi star seznam stevilk (kot »pokaži na«)
  stevilke.delete(k.root);
  await skrijOznake(k, odv);
  if (typeof e === "string") return { ok: false, napaka: e, izVirov: true };
  const vprasanje = `Kliknem [${kratko(e.el.vloga, 30)}] »${kratko(e.el.ime, 80)}«? Odgovorite »da« (velja 1 minuto).`;
  cakajociKlik.set(k.root, { cas: Date.now(), ukaz: { vrsta: "potrdi_klik", el: e.el, okno: e.okno }, vprasanje });
  return { ok: true, izVirov: true, rezultat: vprasanje };
}

/* ------------------------------------------------------------------ oznake na zaslonu */

type Okvir = { x: number; y: number; w: number; h: number };
type Geometrija = { X: number; Y: number; WIDTH: number; HEIGHT: number };
const SEKUND_OKVIRJA = 10;
/** Meje kontrolnika (x, y, w, h) obrezane na vezano okno: okvir nikoli ne seze cez tuje okno. */
function okvirVOknu([x, y, w, h]: number[], g: Geometrija): Okvir {
  const x0 = Math.max(Math.round(x!), g.X), y0 = Math.max(Math.round(y!), g.Y);
  const x1 = Math.min(Math.round(x! + w!), g.X + g.WIDTH), y1 = Math.min(Math.round(y! + h!), g.Y + g.HEIGHT);
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}
/** Oznaka nad okvirjem (34 tock: okvir 7 + oznaka); ce nad njim v oknu ni prostora, pod njim. */
function polozajOznake(o: Okvir, g: Geometrija): { x: number; y: number } {
  return { x: o.x, y: o.y - 34 >= g.Y ? o.y - 34 : o.y + o.h + 10 };
}

async function skrijOznake(k: Kontekst, odv: OdvisnostiLokalnih): Promise<void> {
  const p = oznakeNaZaslonu.get(k.root);
  oznakeNaZaslonu.delete(k.root);
  if (!p || (await k.zagonProcesa(p.pid)) !== p.zagon) return; // proces je ze koncal (PID je morda zdaj drug proces)
  try {
    (odv.ubij ?? ((pid: number) => process.kill(pid, "SIGTERM")))(p.pid);
  } catch {
    /* ze koncal */
  }
}

/** Oznake (x, y v zaslonskih tockah) za `sekund` s, po zelji z okvirjem okoli kontrolnika; null = prikazane, sicer razlog. */
async function pokaziOznake(k: Kontekst, odv: OdvisnostiLokalnih, oznake: Array<{ x: number; y: number; besedilo: string }>, sekund: number, okvir?: Okvir): Promise<string | null> {
  await skrijOznake(k, odv);
  const h = await k.pomocnik("oznake", { oznake, sekund, ...(okvir ? { okvir } : {}) });
  if (h.ok !== true || typeof h.pid !== "number") return k.razlogPomocnika(h);
  const zagon = await k.zagonProcesa(h.pid);
  if (zagon) oznakeNaZaslonu.set(k.root, { pid: h.pid, zagon });
  return null;
}

/** OpenSky »label«: dobesedno besedilo ob kazalcu za 7 s. */
async function oznaka(k: Kontekst, besedilo: string, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const p = await podKazalcem(k);
  if (!p) return napaka("Položaja kazalca ni mogoče ugotoviti.");
  const r = await pokaziOznake(k, odv, [{ x: p.x + 14, y: p.y + 14, besedilo }], 7);
  return r ? napaka(`Oznake ni na zaslonu: ${r}`) : { ok: true, rezultat: "Oznaka je ob kazalcu (7 sekund)." };
}

/* ------------------------------------------------------------------ posnetek v odlozisce, snemanje */

const jePng = (b: Buffer) => b.length > 8 && b[0] === 0x89 && b.subarray(1, 4).toString("ascii") === "PNG";

/**
 * Posnetek in snemanje zajameta slikovne pike zaslona, ne vsebine okna: okno nad ciljem (tudi Lina s pogovorom ali posta) bi bilo na sliki.
 * Zato nobeno vidno okno nad ciljem (_NET_CLIENT_LIST_STACKING, od spodaj navzgor) ne sme sekati njegovega pravokotnika; neznano = zavrnjeno.
 * Pojavna okna brez upravljalnika (obvestila, meniji) v tem seznamu niso.
 */
async function prekrito(k: Kontekst, xid: string): Promise<string | null> {
  const xp = k.program("xprop");
  if (!xp) return "Manjka program xprop. Namestite ga sami: sudo apt install x11-utils (Lina ne namešča paketov).";
  const g = await k.obsegOkna(xid);
  if (!g) return "Velikosti okna ni mogoče ugotoviti (xwininfo).";
  const beri = (args: string[]) => k.izvedi(xp, args, { timeout: 5000, env: k.ozkoOkolje() }).then((r) => k.besedilo(r.stdout)).catch(() => "");
  const idji = (await idjiOken(k)) ?? [];
  const i = idji.indexOf(xid);
  if (i < 0) return "Okna ni na seznamu upravljalnika oken, zato Lina ne ve, ali ga kaj prekriva.";
  for (const id of idji.slice(i + 1)) {
    if (/_NET_WM_STATE_HIDDEN/.test(await beri(["-id", id, "_NET_WM_STATE"]))) continue;
    const o = await k.obsegOkna(id);
    if (!o || (o.X < g.X + g.WIDTH && g.X < o.X + o.WIDTH && o.Y < g.Y + g.HEIGHT && g.Y < o.Y + o.HEIGHT)) {
      return "Okno pod Lino je delno prekrito z drugim oknom (lahko z Lino): premaknite okna, da je celo vidno, in poskusite znova.";
    }
  }
  return null;
}

/** xclip prebere sliko s standardnega vhoda, se odcepi in ostane lastnik odlozisca; brez cevi na izhodu (sicer bi cakanje viselo). */
const privzetoOdlozisce = (program: string, args: string[], png: Buffer, env: NodeJS.ProcessEnv) =>
  new Promise<boolean>((res) => {
    const p = spawn(program, args, { env, stdio: ["pipe", "ignore", "ignore"], detached: true });
    const t = setTimeout(() => (p.unref(), res(true)), 5000); // ostal je v ospredju: je lastnik odlozisca
    p.once("error", () => (clearTimeout(t), res(false)));
    p.once("exit", (koda) => (clearTimeout(t), res(koda === 0)));
    p.stdin!.on("error", () => undefined);
    p.stdin!.end(png);
  });

/** OpenSky »screenshot«: posnetek okna pod Lino (ne celega zaslona: zasebna okna ostanejo zunaj) v odlozisce; slika ne gre na disk ali modelu. */
async function posnetekVOdlozisce(k: Kontekst, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const imp = k.program("import");
  if (!imp) return napaka("Manjka program import (ImageMagick). Namestite ga sami: sudo apt install imagemagick (Lina ne namešča paketov).");
  const xc = k.program("xclip");
  if (!xc) return napaka("Manjka program xclip. Namestite ga sami: sudo apt install xclip (Lina ne namešča paketov).");
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return napaka(o);
  if (prepovedanoOkno(o.razred, o.naslov)) return napaka("Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne posname.");
  const pokrito = await prekrito(k, o.xid);
  if (pokrito) return napaka(pokrito);
  // import -window <id>: samo to okno (gnome-screenshot -w in scrot -u bi posnela okno s fokusom, to je Lino)
  const png = await k.izvedi(imp, ["-silent", "-window", o.xid, "png:-"], { timeout: 20_000, maxBuffer: 60_000_000, env: k.ozkoOkolje() }).then((r) => r.stdout).catch(() => null);
  if (!png || !jePng(png)) return napaka("Posnetek ni uspel (import).");
  // okno se je med posnetkom spremenilo (zavihek je postal posta): slika ne gre v odlozisce
  const po = await k.podatkiOkna(o.xid);
  if (po.pid !== o.pid || po.razred !== o.razred || po.naslov !== o.naslov || prepovedanoOkno(po.razred, po.naslov) || (await prekrito(k, o.xid))) return napaka("Okno se je med posnetkom spremenilo ali ga je prekrilo drugo okno: posnetka ni v odložišču.");
  const ok = await (odv.odlozisce ?? privzetoOdlozisce)(xc, ["-selection", "clipboard", "-t", "image/png", "-i"], png, k.ozkoOkolje());
  const kje = okoljeLininegaZaslona() ? "v odložišču Lininega zaslona" : "v odložišču. Prilepite ga s Ctrl+V";
  return ok ? { ok: true, rezultat: `Posnetek okna pod Lino (${Math.max(1, Math.round(png.length / 1024))} KB) je ${kje}.` } : napaka("Kopiranje v odložišče ni uspelo (xclip).");
}

const NAJVEC_SNEMANJA_S = 15;
const veljavnihSekund = (s: number) => Number.isInteger(s) && s >= 1 && s <= NAJVEC_SNEMANJA_S;

/** OpenSky »record N«: samo vprasanje; snemanje sele po lastnikovem »da« (kot »klikni N«). */
async function vprasajSnemanje(k: Kontekst, sekund: number): Promise<IzidLokalnega> {
  if (!veljavnihSekund(sekund)) return napaka(`Snemam lahko 1 do ${NAJVEC_SNEMANJA_S} sekund.`);
  if (!k.program("ffmpeg")) return napaka("Manjka program ffmpeg. Namestite ga sami: sudo apt install ffmpeg (Lina ne namešča paketov).");
  const o = await k.oknoVOspredju();
  if (typeof o === "string") return napaka(o);
  if (prepovedanoOkno(o.razred, o.naslov)) return napaka("Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne snema.");
  const zagon = await k.zagonProcesa(o.pid);
  if (!zagon) return napaka("Procesa okna ni mogoče preveriti, zato Lina ne snema.");
  const vprasanje = `Posnamem ${sekund} s okna »${kratko(o.razred, 40)} – ${kratko(o.naslov, 80)}« (brez zvoka, datoteka ostane v Linini mapi)? Odgovorite »da« (velja 1 minuto).`;
  cakajociKlik.set(k.root, { cas: Date.now(), ukaz: { vrsta: "potrdi_snemanje", sekund, okno: { xid: o.xid, pid: o.pid, zagon } }, vprasanje });
  return { ok: true, izVirov: true, rezultat: vprasanje };
}

/** Po »da«: isto okno (id, PID, cas zagona), samo njegov pravokotnik, datoteka 0600 v Linini mapi; zasebno po snemanju = datoteka izbrisana. */
async function snemaj(k: Kontekst, u: Extract<Potrditev, { vrsta: "potrdi_snemanje" }>): Promise<IzidLokalnega> {
  if (!veljavnihSekund(u.sekund)) return napaka(`Snemam lahko 1 do ${NAJVEC_SNEMANJA_S} sekund.`);
  const ff = k.program("ffmpeg");
  if (!ff) return napaka("Manjka program ffmpeg. Namestite ga sami: sudo apt install ffmpeg (Lina ne namešča paketov).");
  const o = await k.oknoVOspredju();
  if (typeof o === "string" || o.xid !== u.okno.xid || o.pid !== u.okno.pid || (await k.zagonProcesa(o.pid)) !== u.okno.zagon) return napaka("Okno pod Lino se je od vprašanja zamenjalo: Lina ni snemala. Recite znova »snemaj N«.");
  if (prepovedanoOkno(o.razred, o.naslov)) return napaka("Okno pod Lino je zasebno (pošta, klepet, gesla, banka): Lina ga ne snema.");
  const pokrito = await prekrito(k, o.xid);
  if (pokrito) return napaka(pokrito);
  const g = await k.obsegOkna(o.xid);
  if (!g) return napaka("Velikosti okna ni mogoče ugotoviti (xwininfo).");
  const zaslon = k.ozkoOkolje().DISPLAY ?? "";
  if (!/^[A-Za-z0-9._-]*:\d{1,4}(?:\.\d{1,2})?$/.test(zaslon)) return napaka("Ni zaslona (DISPLAY).");
  const x = Math.max(0, g.X), y = Math.max(0, g.Y);
  const w = (g.WIDTH - (x - g.X)) & ~1, h = (g.HEIGHT - (y - g.Y)) & ~1; // libvpx: sode mere
  if (w < 2 || h < 2) return napaka("Okno je premajhno za snemanje.");
  const mapa = path.join(k.root, "posnetki-zaslona");
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  // lstat: povezava ni mapa; tuja ali presiroka obstojeca mapa se zapre na 0700
  const m = await lstat(mapa);
  if (!m.isDirectory() || (process.getuid && m.uid !== process.getuid())) return napaka("Mapa posnetkov ni prava mapa.");
  await chmod(mapa, 0o700);
  const pot = path.join(mapa, `zaslon-${Date.now()}-${randomBytes(3).toString("hex")}.webm`);
  // datoteka nastane 0600 pred ffmpeg (ta jo z -y samo prepise in ohrani pravice)
  await (await open(pot, "wx", 0o600)).close();
  const ok = await k
    .izvedi(ff, ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "x11grab", "-framerate", "15", "-video_size", `${w}x${h}`, "-i", `${zaslon}+${x},${y}`, "-t", String(u.sekund), "-an", "-c:v", "libvpx", "-deadline", "realtime", "-b:v", "1M", pot], { timeout: (u.sekund + 20) * 1000, env: k.ozkoOkolje() })
    .then(() => true, () => false);
  const po = await k.podatkiOkna(o.xid);
  const velikost = (await stat(pot).catch(() => null))?.size ?? 0;
  // premaknjeno, pomanjsano ali spremenjeno okno: pravokotnik je zajel nekaj drugega
  const g2 = await k.obsegOkna(o.xid);
  const xp = k.program("xprop");
  const stanjeOkna = xp ? await k.izvedi(xp, ["-id", o.xid, "_NET_WM_STATE"], { timeout: 5000, env: k.ozkoOkolje() }).then((r) => k.besedilo(r.stdout)).catch(() => null) : null;
  const premaknjeno = !g2 || g2.X !== g.X || g2.Y !== g.Y || g2.WIDTH !== g.WIDTH || g2.HEIGHT !== g.HEIGHT || stanjeOkna === null || /_NET_WM_STATE_HIDDEN/.test(stanjeOkna);
  // shortcut: okno, ki se cilju za hip pokaze vmes in izgine, ni zaznano (preverba samo pred in po snemanju)
  if (!ok || !velikost || premaknjeno || po.pid !== o.pid || prepovedanoOkno(po.razred, po.naslov) || (await prekrito(k, o.xid))) {
    await rm(pot, { force: true });
    return napaka(ok && velikost ? "Okno je med snemanjem postalo zasebno, se je premaknilo, pomanjšalo ali zaprlo ali ga je prekrilo drugo okno: posnetek je izbrisan." : "Snemanje ni uspelo (ffmpeg).");
  }
  return { ok: true, rezultat: `Posnela sem ${u.sekund} s okna (brez zvoka): ${pot}` };
}

/* ------------------------------------------------------------------ postopki (OpenSky »workflows«) */

const DATOTEKA_POSTOPKOV = "postopki.json";
const NAJVEC_KORAKOV = 8;
const NAJVEC_POSTOPKOV = 50;
type Korak = UkazStreznika | { vrsta: "cakaj" } | { vrsta: "vpisi_polje"; polje: string };

/**
 * Korak postopka: lokalni ukaz, »odpri <nameščen program>« ali »čakaj« / »počakaj na X« / »pričakuj X«. Vpis samo kot »vpiši: {{polje}}« (besedilo se ne shrani,
 * vrednost da lastnik ob zagonu); ukazi, ki potrebujejo »da« (klikni N, snemaj), in gnezdeni postopki niso dovoljeni.
 * Napake ne ponovijo besedila koraka (lahko bi bilo geslo).
 */
function prevediKorak(s: unknown, programi: readonly Program[]): Korak | string {
  if (typeof s !== "string" || !s.trim() || s.length > 400) return "korak mora biti kratek lokalni ukaz";
  const t = s.trim();
  if (/^(?:čakaj|cakaj|počakaj|pocakaj|wait)$/i.test(t)) return { vrsta: "cakaj" };
  const na = /^(?:(počakaj na|pocakaj na|wait for)|pričakuj|pricakuj|expect)\s+(.{1,96})$/i.exec(t);
  if (na) return { vrsta: "pricakuj", ime: na[2]!.trim(), ms: na[1] ? 4000 : 0 };
  const polje = /^(?:vpiši|vpisi|natipkaj|type)\s*:\s*\{\{([a-z][a-z0-9_]{0,31})\}\}$/i.exec(t);
  if (polje) return { vrsta: "vpisi_polje", polje: polje[1]!.toLowerCase() };
  const p = ukazZaProgram(t);
  // uporabniski vnos .desktop potrebuje lastnikov »da«, zato ga v postopku ni
  const ep = p && edenProgram(p.ime, programi);
  const u = razberiLokalniUkaz(t) ?? (ep && !ep.potrditev ? p : null);
  if (!u) return "ni lokalni ukaz";
  if (jeUkazNamizja(u) && u.vrsta !== "odpri_program") return "preklop in razporeditev oken, glasnost, predvajanje in zaklep niso korak postopka";
  if (u.vrsta === "vpisi") return "vpis v postopku je samo »vpiši: {{polje}}« (besedilo se ne shrani)";
  if (u.vrsta === "klikni_st" || u.vrsta === "klikni_ime" || u.vrsta === "snemaj") return "ta ukaz potrebuje vaš »da«, zato ga ni v postopku";
  if (u.vrsta === "postopek") return "postopek ne more zagnati postopka";
  if (u.vrsta === "dovoljeni_programi") return "dovoljenja programov niso korak postopka";
  return u;
}

function prevediPostopek(koraki: unknown, programi: readonly Program[]): { koraki: Korak[]; polja: string[] } | string {
  if (!Array.isArray(koraki) || !koraki.length || koraki.length > NAJVEC_KORAKOV) return `Postopek ima 1 do ${NAJVEC_KORAKOV} korakov.`;
  const izid: Korak[] = [];
  for (const [i, s] of koraki.entries()) {
    const k = prevediKorak(s, programi);
    if (typeof k === "string") return `Korak ${i + 1}: ${k}.`;
    izid.push(k);
  }
  const polja = [...new Set(izid.flatMap((k) => (k.vrsta === "vpisi_polje" ? [k.polje] : [])))];
  return polja.length > 1 ? "Postopek ima lahko samo eno polje za vpis (npr. {{besedilo}})." : { koraki: izid, polja };
}

const kljucPostopka = (ime: string) => norm(ime).replace(/[.!?]+$/, "").trim().replace(/ /g, "-");
const IME_POSTOPKA = /^[a-z][a-z0-9-]{0,47}$/;

/** Ostanek ukaza: ime in koraki (»: a; b« ali JSON seznam) ali vrednost (»z ...« / »with ...«). */
export function razcleniPostopek(u: Extract<LokalniUkaz, { vrsta: "postopek" }>): { ime: string; koraki?: string; vrednost?: string } {
  const m = u.dejanje === "shrani"
    ? /^([\p{L}][\p{L}\p{N} -]*?)\s*(?::\s*([\s\S]*)|(\[[\s\S]*\]))?$/u.exec(u.ostanek)
    : u.dejanje === "zazeni"
      ? /^([\p{L}][\p{L}\p{N} -]*?)(?:\s+(?:z|with)\s+([\s\S]+)|[.!?]*)$/u.exec(u.ostanek)
      : /^([\p{L}][\p{L}\p{N} -]*?)[.!?]*$/u.exec(u.ostanek);
  if (!m) return { ime: "" };
  return { ime: kljucPostopka(m[1]!), ...(u.dejanje === "shrani" ? { koraki: m[2] ?? m[3] ?? "" } : m[2] !== undefined ? { vrednost: m[2] } : {}) };
}

/** Zapis ukaza v zgodovino pogovora: vpisano besedilo in vrednost postopka (lahko geslo) se ne shranita. */
export function zapisUkaza(u: UkazStreznika, celo: string): string {
  if (u.vrsta === "vpisi") return `vpiši: (${u.besedilo.length} znakov)`;
  if (u.vrsta !== "postopek" || u.dejanje === "seznam") return celo;
  const { ime, vrednost } = razcleniPostopek(u);
  const glagol = { shrani: "shrani", zazeni: "zaženi", izbrisi: "izbriši" }[u.dejanje];
  return `${glagol} postopek ${ime || "(neveljavno ime)"}${vrednost !== undefined ? ` z (${vrednost.length} znakov)` : ""}`;
}

/** Shranjeni postopki: datoteka je meja zaupanja (vsak postopek se ob branju znova preveri). */
async function preberiPostopke(root: string): Promise<Record<string, string[]> | string> {
  const j = await readJsonFile<unknown>(root, DATOTEKA_POSTOPKOV).catch(() => undefined);
  if (j === null) return {};
  if (!j || typeof j !== "object" || Array.isArray(j)) return "Datoteka postopkov je pokvarjena (postopki.json).";
  return j as Record<string, string[]>;
}

async function postopek(dir: string | undefined, u: Extract<LokalniUkaz, { vrsta: "postopek" }>, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const root = resolveDataDir(dir);
  const vsi = await preberiPostopke(root);
  if (typeof vsi === "string") return napaka(vsi);
  if (u.dejanje === "seznam") {
    const imena = Object.keys(vsi).filter((i) => IME_POSTOPKA.test(i)).sort();
    return { ok: true, rezultat: imena.length ? `Shranjeni postopki: ${imena.join(", ")}.` : "Ni shranjenih postopkov." };
  }
  const { ime, koraki, vrednost } = razcleniPostopek(u);
  if (!IME_POSTOPKA.test(ime)) return napaka("Ime postopka: do 48 črk, številk ali vezajev, na začetku črka.");
  const obstaja = Object.hasOwn(vsi, ime);
  if (u.dejanje === "shrani") {
    if (obstaja) return napaka(`Postopek »${ime}« že obstaja. Najprej ga izbrišite (»izbriši postopek ${ime}«).`);
    if (Object.keys(vsi).length >= NAJVEC_POSTOPKOV) return napaka(`Shranjenih je že ${NAJVEC_POSTOPKOV} postopkov.`);
    let vrstice: unknown;
    try {
      vrstice = koraki?.trim().startsWith("[") ? JSON.parse(koraki) : (koraki ?? "").split(";").map((s) => s.trim()).filter(Boolean);
    } catch {
      return napaka("Preverite zapis korakov (JSON seznam ali koraki, ločeni s podpičjem).");
    }
    const p = prevediPostopek(vrstice, await namesceniProgrami(odv));
    if (typeof p === "string") return napaka(p);
    await writeJson(root, DATOTEKA_POSTOPKOV, { ...vsi, [ime]: (vrstice as string[]).map((s) => s.trim()) });
    return { ok: true, rezultat: `Shranila sem postopek »${ime}« (${p.koraki.length} korakov${p.polja.length ? `, vpis: ${p.polja[0]}` : ""}).` };
  }
  if (!obstaja) return napaka(`Postopka »${ime}« ni. Recite »seznam postopkov«.`);
  if (u.dejanje === "izbrisi") {
    const { [ime]: _, ...ostali } = vsi;
    await writeJson(root, DATOTEKA_POSTOPKOV, ostali);
    return { ok: true, rezultat: `Izbrisala sem postopek »${ime}«.` };
  }
  const p = prevediPostopek(vsi[ime], await namesceniProgrami(odv));
  if (typeof p === "string") return napaka(`Shranjeni postopek »${ime}« ni veljaven: ${p}`);
  // vrednost samo za vpis, enaka pravila kot »vpiši:« (ena vrstica, brez krmilnih znakov)
  let vpis: string | null = null;
  if (p.polja.length) {
    const v = vrednost !== undefined ? razberiLokalniUkaz(`vpiši: ${vrednost}`) : null;
    if (v?.vrsta !== "vpisi") return napaka(`Postopek »${ime}« potrebuje vrednost za ${p.polja[0]}: »zaženi postopek ${ime} z ...« (ena vrstica do 300 znakov).`);
    vpis = v.besedilo;
  } else if (vrednost !== undefined) return napaka(`Postopek »${ime}« nima vpisa.`);
  return zazeniPostopek(dir, ime, p.koraki, vpis, odv);
}

/** Vsak korak skozi izvediLokalniUkaz (vsa vrata znova); prva napaka ustavi postopek, opravljeni koraki ostanejo. */
async function zazeniPostopek(dir: string | undefined, ime: string, koraki: Korak[], vpis: string | null, odv: OdvisnostiLokalnih): Promise<IzidLokalnega> {
  const izidi: string[] = [];
  let izVirov = false;
  let pricakovanoOkno: string | null = null;
  const ustavi = (i: number, zakaj: string): IzidLokalnega => ({ ok: false, napaka: `Postopek »${ime}« se je ustavil pri koraku ${i + 1}/${koraki.length}: ${zakaj}${izidi.length ? `\nOpravljeno:\n${izidi.join("\n")}` : ""}`, ...(izVirov ? { izVirov: true as const } : {}) });
  // OpenSky »Paused · You took control«: premik miske med koraki (vec kot 5 tock od polozaja po prejsnjem koraku) ustavi postopek
  const k = kontekstUpravljanja(dir, odv);
  // F4: med postopkom Lina opazuje spremembe SVOJEGA zaslona (zavrne uporabnikov zaslon, dry-run, »videti« = Nikoli, izklop)
  const zac = okoljeLininegaZaslona()
    ? (odv.opazuj ?? opazujSpremembe)({
        okolje: odv.okolje,
        dryRun: (await nacinUpravljanja(dir).catch(() => "dry-run")) === "dry-run",
        videti: await jeZaslonVklopljen(dir).catch(() => false),
        dovoljeno: () => smeOpazovati(dir), // izklop med dolgim postopkom ustavi zajem pred naslednjo sliko
      })
    : null;
  const opaz = zac?.ok ? zac.opazovalec : null;
  try {
    const meri = async () => (k.okoljeRazlog() ? null : podKazalcem(k)); // brez veljavnega zaslona nic ne beremo
    let kazalec = await meri();
    for (const [i, kor] of koraki.entries()) {
      const zdaj = i ? await meri() : kazalec;
      // brez znanega polozaja kazalca prevzema ni mogoce zaznati: postopek se ne izvaja (zaprto)
      if (!kazalec || !zdaj) return ustavi(i, "položaja kazalca ni mogoče preveriti (zaslon, xdotool), zato Lina ne ve, ali ste prevzeli nadzor.");
      if (Math.hypot(zdaj.x - kazalec.x, zdaj.y - kazalec.y) > 5) return ustavi(i, "premaknili ste miško (prevzeli ste nadzor).");
      if (kor.vrsta === "cakaj") {
        const mir = opaz ? await opaz.pocakajMir(MIR_MS, ROK_MIRU_MS) : "ustavljeno";
        if (mir === "ustavljeno") await (odv.pocakaj ?? pocakajPrivzeto)(400);
        izidi.push(`${i + 1}. ${mir === "mir" ? "Zaslon se je umiril." : mir === "rok" ? `Zaslon se ni umiril v ${ROK_MIRU_MS / 1000} s.` : "Počakala sem 0,4 s."}`);
        kazalec = await meri();
        continue;
      }
      // OpenSky: pogoj in naslednje dejanje morata veljati za isto okno
      if (pricakovanoOkno && kor.vrsta !== "pricakuj") {
        const o = await k.oknoVOspredju();
        if (typeof o === "string" || o.xid !== pricakovanoOkno) return ustavi(i, "okno pod Lino se je zamenjalo.");
        pricakovanoOkno = null;
      }
      const iz = await izvediLokalniUkaz(dir, kor.vrsta === "vpisi_polje" ? { vrsta: "vpisi", besedilo: vpis ?? "" } : kor, odv);
      if (iz.izVirov) izVirov = true;
      if (!iz.ok) return ustavi(i, iz.napaka);
      izidi.push(`${i + 1}. ${iz.rezultat}`);
      // kazalec premakne samo Lina pri »pokaži na« in drsenju (sredina okna); po drugih korakih ostane izhodisce
      if (kor.vrsta === "pokazi" || kor.vrsta === "drsi") kazalec = await meri();
      if (kor.vrsta === "pricakuj") pricakovanoOkno = iz.okno ?? null;
    }
    return { ok: true, rezultat: `Postopek »${ime}« je končan:\n${izidi.join("\n")}`, ...(izVirov ? { izVirov: true as const } : {}) };
  } finally {
    opaz?.ustavi(); // konec ali prekinitev postopka (vsak return) ustavi zajem
  }
}

/* ------------------------------------------------------------------ ukazna vrstica (OpenSky opensky-cli) */

const NAVODILO_UKAZNE_VRSTICE = `Uporaba: node --experimental-strip-types scripts/lina-ukaz.mts [ukaz ...]
Izvede lokalni ukaz Line (npr. »pomakni dol«, »nov zavihek«, »zaženi postopek iskanje z ...«) z istimi vrati kot pogovor.
Brez ukaza bere en ukaz na vrstico s standardnega vhoda. Ukazi brez modela; česar Lina ne pozna, se ne izvede.
Klik (po številki ali imenu) in snemanje potrebujeta »da«, zato sta samo v pogovoru z Lino.
Standardni vhod velja kot lastnikov vnos (zaupan): ne preusmerjajte vanj besedila iz drugih virov.
Izhod: 0 vse uspelo, 1 ukaz ni uspel, 2 ni lokalni ukaz ali napačna uporaba.`;

export async function ukaznaVrstica(
  argv: string[],
  o: { dir?: string; odv?: OdvisnostiLokalnih; vrstice?: AsyncIterable<string> | Iterable<string>; izpis: (s: string) => void; napake: (s: string) => void },
): Promise<number> {
  if (argv.some((a) => a === "-h" || a === "--help")) {
    o.izpis(NAVODILO_UKAZNE_VRSTICE);
    return 0;
  }
  const en = argv.join(" ").trim();
  let koda = 0;
  for await (const vrstica of en ? [en] : (o.vrstice ?? [])) {
    if (!vrstica.trim()) continue;
    // brez zadnjega Lininega sporocila »da« nikoli ni potrditev
    const u = lokalniUkazIzBesedila(o.dir, vrstica);
    if (!u) {
      o.napake("Ni lokalni ukaz Line (ukazna vrstica ne kliče modela).");
      koda = Math.max(koda, 2);
      continue;
    }
    // klik po imenu bi samo vprasal in cakal »da«, ki ga tu ni: vprasanje ni izvedeno dejanje (in ne sme pustiti cakajocega klika)
    if (u.vrsta === "klikni_st" || u.vrsta === "klikni_ime" || u.vrsta === "snemaj") {
      o.napake("Klik (po številki ali imenu) in snemanje potrebujeta vaš »da«, zato dejanje NI izvedeno: uporabite pogovor z Lino.");
      koda = Math.max(koda, 1);
      continue;
    }
    const iz = await izvediLokalniUkaz(o.dir, u, o.odv);
    if (iz.ok) o.izpis(iz.rezultat);
    else {
      o.napake(iz.napaka);
      koda = Math.max(koda, 1);
    }
  }
  return koda;
}
