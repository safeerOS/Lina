/**
 * 0.2.64 (lastnik 22. 12. 2026): Linin zaslon z obeh naprav. »Kadar lina dela na svojem ločenem zaslonu če potrebuje mojo potrditev velja
 * potrditev ali na telefonu ki jo pokaze ali na mojem zaslonu. Z telefona ali mojega zaslona lahko kadarkoli dopolnim nalogo ali jo ustavim
 * ali spremenim nalogo.«
 *
 * Most med zanko (zanka-zaslona.server.ts: naZanko, ukazZanke) in potmi, ki jih telefon ze ima; nove poti na omrezju ni:
 * - vprasanje zanke gre v shrambo vprasanj agentov: telefon ga bere in nanj odgovori s podpisom (agent-vprasanja, agent-vprasanje/odgovor);
 * - dopolni, spremeni in ustavi gredo po podpisani poti naloge (dogodki, nadaljuj, ustavi) z id-jem »zaslon-<koda>-<kanal naprave>«:
 *   podpis in napravo preveri AsistentStreznik, izvajalec nalog (izvajalec-orkestrator.server.ts) take id-je poda sem.
 * ukazZanke lastnika NE preverja, zato ime naprave (kdo) pride sem samo iz teh dveh poti: AsistentStreznik.preveri ob VSAKI zahtevi preveri
 * podpis P-256 s kljucem naprave iz trenutnega seznama ozjega kroga (odstranjena naprava ga nima vec), okno casa in enkratni niz.
 * Prvi odgovor velja (zeton porabi zanka). Rok, konec, nov cilj in ponovni zagon Line vprasanje zaprejo kot zavrnjeno. Dopolnilo ali nov cilj
 * ni odgovor: dovoljenje nastane samo iz odgovora na prikazano vprasanje (id in zgostitev), tudi »samo prvi korak« nacrta.
 * Slika okna (L1b): naprava jo dobi po podpisu samo za odprto vprasanje in samo v pomnilnik (slikaVprasanja); sele potem jo sme dovoliti.
 * Vsebina zaslona (naslovi oken, imena gumbov) je nezaupan navedek samo za prikaz, brez skrivnosti. Komentarji brez sumnikov.
 */
import { createHash } from "node:crypto";
import { appendFile } from "node:fs/promises";
import path from "node:path";
import type { Dogodek } from "./asistent.server.ts";
import { razresiJezikUporabnika } from "./jezik.server.ts";
import { jeLastnikovVir, type VirNadaljevanja } from "./kanal-claude.ts";
import { ORODJA_ZASLONA, ORODJE_SAMO_PRVI, ORODJE_SLIKA, stavekZaslona, type VrstaVprasanjaZaslona } from "./stavek-dejanja.ts";
import { resolveDataDir } from "./store.server.ts";
import { zakrijZaPosiljanje } from "./varovala-agentov.ts";
import { koncajTekVLini, odpriTekVLini, prekliciVprasanjeVLini, zapriOdgovorjenoDrugje, stanjeVprasanjZaRoot, telefonOdgovor, vrsticaTekaVLini, zastaviVprasanjeVLini, type OdgovorVLini } from "./vprasanja-agentov.server.ts";
import { DNEVNIK_ODLOCITEV, NAJVEC_PREDOGLED_TELEFON, predogledVnosa, ROK_VPRASANJA_MS, tekZaslona, VnosZaslona } from "./vprasanja-agentov.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";

type OdgovorZaslona = "dovoli" | "samo_prvi" | "zavrni" | "nadaljuj" | "naredil_sem";
/** Del StanjeZanke, ki ga most potrebuje; priklop ob zagonu (zagon.server.ts) poda pravo zanko, zato razhod tipov ustavi prevajanje. */
export type StanjeZaslona = {
  koda: string; faza: string; korak: number; najvec: number; opis: string; zadnje: string; cilj: string; dopolnila?: readonly string[];
  /** vprasanje je o sliki okna (predogledZanke) */
  predogled?: boolean;
  /** rok (ISO): takrat zanka nalogo ustavi sama; koraki: pri nacrtu vsak klik posebej */
  /** zadnji SPREJETI lastnikov ukaz (zanka ga zapise sama): iz njega most izve, kaj je okno odgovorilo */
  zadnjiUkaz?: { cas: string; vrsta: string; odgovor?: OdgovorZaslona; kdo: string; koda: string };
  vprasanje?: { zeton: string; vrsta: VrstaVprasanjaZaslona; besedilo: string; moznosti: readonly OdgovorZaslona[]; rok?: string; koraki?: readonly string[] };
};
export type UkazZaslona = { vrsta: "dopolni" | "cilj" | "ustavi" | "odgovor"; besedilo?: string; odgovor?: OdgovorZaslona; zeton?: string; kdo: "okno" | `naprava:${string}` };
/** Dogovorjen vmesnik zanke; podan od zunaj, da ga preizkus nadomesti z lazno zanko. */
export type VmesnikZanke = {
  naZanko: (root: string, ob: (s: StanjeZaslona) => void) => () => void;
  ukazZanke: (root: string, u: UkazZaslona) => Promise<{ izid: "sprejeto" | "ze_odgovorjeno" | "ne_tece" | "neveljavno" }>;
  /** PNG kot data URL za vprasanje s tem zetonom ali null; po njem zanka od `kdo` sprejme »dovoli« */
  predogledZanke: (root: string, zeton: string, kdo: UkazZaslona["kdo"]) => string | null;
};
type Vprasanje = NonNullable<StanjeZaslona["vprasanje"]>;

type IzidUkaza = Awaited<ReturnType<VmesnikZanke["ukazZanke"]>>["izid"];

/**
 * samoPrvi: vprasanje ponuja tudi »samo prvi korak« nacrta; izbran = naprava ga je izbrala namesto vsega. izid: kaj je na odgovor rekla zanka.
 * slika (L1b): katere naprave so jo dobile in SHA-256 njenih bajtov; undefined = telefon tega vprasanja ne more dovoliti.
 */
type Zastavljeno = { zeton: string; id: string; naloga: string; /** zadnjiUkaz zanke ob nastanku vprasanja (JSON) */ prejUkaz: string; samoPrvi: boolean; izbran?: "samo_prvi"; izid?: Promise<IzidUkaza>; slika?: { poslane: Set<string>; odtis: string } };
type Zveza = {
  root: string; z: VmesnikZanke; jezik: "sl" | "en"; stanje: StanjeZaslona;
  /** odprti tek v shrambi vprasanj (prazno = zanka ne tece) */
  naloga: string; vrstica: string; vrsticaNaloge: string;
  vprasanje: Zastavljeno | null;
  kanali: Map<string, { posiljatelj: string; naDogodek: (d: Dogodek) => void }>;
  ura: ReturnType<typeof setInterval> | undefined;
  odklopi: () => void;
};
const zveze = new Map<string, Zveza>();

const TECE = new Set(["dela", "caka_potrditev", "caka_tebe", "polovica"]);
const jeVTeku = (s: StanjeZaslona) => TECE.has(s.faza) && !!s.koda;
/** Pot vprasanj pozna samo »dovoli« in »zavrni«; kaj pomeni pritrdilni odgovor, povedo moznosti, ki jih zanka prav zdaj sprejme. */
const pritrdilni = (v: Vprasanje) => (["dovoli", "naredil_sem", "nadaljuj"] as const).find((o) => v.moznosti.includes(o));
const NAJVEC_ROK_MS = 24 * 60 * 60_000;
const NAJVEC_OPISA = 200;
/** Vecja slika ostane na racunalniku (ob 1 Mbit/s je to ze skoraj minuta prenosa); okno Lininega zaslona je najvec 1920 x 1080. */
const NAJVEC_SLIKE_B = 6 * 1024 * 1024;
/** Na napravo: najvec 5 poslanih slik v 10 s in ena hkrati; vse naprave skupaj dve, ker velik odgovor caka v pomnilniku, dokler ni prevzet. */
const NAJVEC_SLIK_V_OKNU = 5;
const OKNO_SLIK_MS = 10_000;
const NAJVEC_SLIK_HKRATI = 2;
/** Koren in naprava -> casi poslanih slik (meja velja za napravo, tudi ko se vprasanje zamenja). */
const poslaneSlike = new Map<string, number[]>();
/** Naprava -> njen prevzem slike, ki prav zdaj tece. */
const prevzemi = new Map<string, symbol>();
/** »Ustavi vse« zanke med cakanjem na odgovor ne doseze (vrata bere pred korakom), zato ga med delom preverja most. */
const RAZMIK_USTAVI_VSE_MS = 1000;

/** Za bralca dnevnika odlocitev: zakaj »dovoli« s telefona ni obveljal. */
const RAZLOG_ZAVRNITVE: Readonly<Record<string, string>> = {
  ze_odgovorjeno: "vprašanje je bilo že zaprto (odgovor v oknu, ustavitev ali nov cilj)", ne_tece: "naloga ne teče več", neveljavno: "zanka odgovora ni sprejela",
};

const zakrito = (b: string) => zakrijZaPosiljanje(b).besedilo;

/** »Korak 3 od 25: ...« je dogovor s telefonom (ZaslonLine.kt), ki stevilki prevede in opis pokaze kot navedek. */
function vrsticaKoraka(s: StanjeZaslona): string {
  const zdaj = /^Korak \d+: ([\s\S]+)$/.exec(s.opis)?.[1];
  const opis = zakrito(s.vprasanje?.besedilo ?? zdaj ?? (s.zadnje || s.opis)).replace(/\b(na|v) \[[a-z -]{1,30}\] (?=»)/g, "$1 ").replace(/\s+/g, " ").trim();
  return `Korak ${s.korak} od ${s.najvec}: ${opis.length > NAJVEC_OPISA ? `${opis.slice(0, NAJVEC_OPISA)}…` : opis}`;
}

/** Kaj, v katerem oknu in zakaj: stavek o vrsti vprasanja, lastnikova naloga in celo besedilo zanke (pri nacrtu vsi kliki). */
function besediloVprasanja(v: Vprasanje, s: StanjeZaslona, jezik: "sl" | "en", slika: boolean): string {
  const en = jezik === "en";
  const [stavek, gumba] = stavekZaslona(v.vrsta, jezik);
  return [
    stavek,
    en ? `Task: ${s.cilj} (${s.koda}, step ${s.korak} of ${s.najvec})` : `Naloga: ${s.cilj} (${s.koda}, korak ${s.korak} od ${s.najvec})`,
    v.besedilo,
    v.koraki?.some((k) => !v.besedilo.includes(k)) ? v.koraki.map((k, i) => `${i + 1}. ${k}`).join("\n") : "",
    slika ? (en ? "If the phone does not show the picture of the window, you can only deny it there; allow it in Lina on the computer." : "Če telefon slike okna ne pokaže, jo na njem lahko samo zavrnete; dovolite jo v Lini na računalniku.") : "",
    gumba,
  ].filter(Boolean).join("\n\n");
}

/**
 * Vprasanje gre iz shrambe (zeton se je zamenjal, konec, nov cilj, odklop). Ce zanka po nastanku tega vprasanja izkazuje NOV sprejet odgovor okna v
 * isti nalogi, je to odgovor nanj (zeton je enkraten, novo vprasanje nastane sele po odgovoru) - shramba zapise resnicni izid in »okno«
 * (lastnik 27. 12. 2026). Brez tega dokaza ostane preklic; »dovoli« se nikoli ne zapise na ugibanje.
 */
function umakniVprasanje(zv: Zveza): void {
  const v = zv.vprasanje;
  zv.vprasanje = null;
  if (!v) return;
  const u = zv.stanje.zadnjiUkaz;
  if (u?.vrsta === "odgovor" && u.kdo === "okno" && u.odgovor && tekZaslona(u.koda) === v.naloga && JSON.stringify(u) !== v.prejUkaz) {
    zapriOdgovorjenoDrugje(zv.root, v.id, u.odgovor === "zavrni" ? "zavrni" : "dovoli", "okno");
  } else prekliciVprasanjeVLini(zv.root, v.id);
}

/** `naprej`: nov cilj med delom - nova koda, zanka tece naprej (kanali naprav in njihov konec pocakajo). */
function koncajTek(zv: Zveza, ok: boolean, naprej: boolean): void {
  if (!zv.naloga) return;
  umakniVprasanje(zv);
  koncajTekVLini(zv.root, zv.naloga, ok || naprej);
  zv.naloga = "";
  if (naprej) return;
  clearInterval(zv.ura);
  zv.ura = undefined;
  const kanali = [...zv.kanali.values()];
  zv.kanali.clear();
  // brez vsebine zaslona: dogodek gre v dnevnik naloge na disku
  for (const k of kanali) k.naDogodek({ vrsta: "izid", ok, besedilo: ok ? "Delo na Lininem zaslonu je končano." : "Delo na Lininem zaslonu je ustavljeno." });
}

function zacniTek(zv: Zveza, s: StanjeZaslona): void {
  zv.naloga = tekZaslona(s.koda);
  zv.vrstica = zv.vrsticaNaloge = "";
  // brez gesla: »Dovoli« po poti vprasanj agentov na racunalniku ni mogoc, okno odgovori v nadzoru zanke
  odpriTekVLini(zv.root, zv.naloga, "", false);
  if (zv.ura) return;
  void razresiJezikUporabnika(zv.root).then((j) => (zv.jezik = j)).catch(() => undefined);
  zv.ura = setInterval(() => {
    void ustavljenoVse(zv.root).then((u) => (u && zv.naloga ? zv.z.ukazZanke(zv.root, { vrsta: "ustavi", kdo: "okno" }) : undefined)).catch(() => undefined);
  }, RAZMIK_USTAVI_VSE_MS);
  zv.ura.unref?.();
}

/** Odgovor iz shrambe -> ukaz zanki; izid pove zanka. »neveljavno« = odgovor ne velja, vprasanje se vedno caka. */
async function predajOdgovor(zv: Zveza, moje: Zastavljeno, v: Vprasanje, o: OdgovorVLini): Promise<IzidUkaza> {
  // medtem je odgovorilo okno, prisel nov cilj ali konec (obvestilo o tem je lahko se na poti)
  if (zv.vprasanje !== moje || trenutnoStanje(zv).vprasanje?.zeton !== v.zeton) return "ze_odgovorjeno";
  if (o.kdo === "dnevnik") return "neveljavno"; // »dovoli«, ki ga ni bilo mogoce zapisati v dnevnik odlocitev
  const kdo = o.kdo === "lastnik" ? "okno" : o.kdo.startsWith("naprava:") ? (o.kdo as `naprava:${string}`) : null;
  if (!kdo) return "ne_tece"; // rok ali preklic: zanka od tod ne dobi nicesar, zlasti ne »da«
  const odgovor = o.dovoli ? (moje.izbran ?? pritrdilni(v)) : v.moznosti.includes("zavrni") ? "zavrni" : null;
  // »ne« na »naj nadaljujem?« ali »ko je narejeno, nadaljuj« je ustavitev
  return (await zv.z.ukazZanke(zv.root, odgovor ? { vrsta: "odgovor", odgovor, zeton: v.zeton, kdo } : { vrsta: "ustavi", kdo })).izid;
}

/**
 * `odobritev`: isto vprasanje o sliki kot dovoljivo, z uvodom za dnevnik odlocitev (dovoliSliko nanj odgovori v istem koraku); sicer ga telefon
 * lahko samo zavrne, ker starejsi slike ne pokaze.
 */
function zastavi(zv: Zveza, s: StanjeZaslona, v: Vprasanje, odobritev = ""): void {
  if (!Object.hasOwn(ORODJA_ZASLONA, v.vrsta)) return; // vrsta, ki je ta most ne pozna: odgovori se v oknu
  const slika = s.predogled === true;
  const samoPrvi = v.vrsta === "nacrt" && v.moznosti.includes("samo_prvi");
  const celo = odobritev + besediloVprasanja(v, s, zv.jezik, slika);
  const besedilo = zakrito(celo);
  // telefon dovoli samo, kar je pokazal v celoti: ne zakrite skrivnosti in ne odgovora, ki ga zanka prav zdaj ne sprejme
  const brezDela = besedilo !== celo || !pritrdilni(v);
  const vnos = new VnosZaslona({ besedilo, zeton: v.zeton, tvegano: /\b(?:Pozor|Careful): /.test(v.besedilo), samoZavrni: (slika && !odobritev) || brezDela });
  // novejsi telefon sliko dobi s slikaVprasanja, ce je besedilo sicer videl celo (rezerva je za uvod odobritve)
  const zSliko = slika && !brezDela && besedilo.length <= NAJVEC_PREDOGLED_TELEFON - 200 + odobritev.length && !predogledVnosa(new VnosZaslona({ ...vnos, samoZavrni: false })).odrezano;
  const rok = Date.parse(v.rok ?? "") - Date.now();
  const { id, odgovor } = zastaviVprasanjeVLini(zv.root, zv.naloga, zSliko ? ORODJE_SLIKA : samoPrvi ? ORODJE_SAMO_PRVI : ORODJA_ZASLONA[v.vrsta], vnos, Number.isFinite(rok) ? Math.min(Math.max(rok, 1), NAJVEC_ROK_MS) : ROK_VPRASANJA_MS);
  const moje: Zastavljeno = (zv.vprasanje = { zeton: v.zeton, id, naloga: zv.naloga, prejUkaz: JSON.stringify(s.zadnjiUkaz), samoPrvi, ...(zSliko ? { slika: { poslane: new Set<string>(), odtis: "" } } : {}) });
  moje.izid = odgovor.then(async (o) => {
    const izid = await predajOdgovor(zv, moje, v, o).catch(() => "neveljavno" as const);
    // telefon dobi 202 ze ob zapisu odgovora; ali je odgovor res veljal, pove ta vrstica (dogovor z ZaslonLine.kt), tudi v koncanem teku
    if (o.kdo.startsWith("naprava:")) vrsticaTekaVLini(zv.root, moje.naloga, `Odgovor ${id}: ${izid === "sprejeto" ? "velja" : "ne velja"}`);
    if (izid === "neveljavno" && zv.vprasanje === moje) {
      zv.vprasanje = null;
      uskladi(zv, zv.stanje);
    }
    // shramba je »dovoli« ze zapisala; ce ga zanka ni sprejela, mora to povedati isti dnevnik
    if (o.dovoli && izid !== "sprejeto") {
      const zapis = { cas: new Date().toISOString(), naloga: moje.naloga, id, odlocitev: "zavrni", kdo: "zanka", razlog: RAZLOG_ZAVRNITVE[izid] ?? izid };
      await appendFile(path.join(zv.root, DNEVNIK_ODLOCITEV), JSON.stringify(zapis) + "\n", { mode: 0o600 })
        .catch((e) => console.error(`lina: zavrnitev zanke ni zapisana v dnevnik odlocitev (${id}): ${e instanceof Error ? e.message : String(e)}`));
    }
    return izid;
  });
  moje.izid.catch(() => undefined); // nezavrnjena obljuba bi ustavila streznik; vprasanje v oknu ostane
}

/** Stanje zanke -> tek, vrstica in vprasanje na telefonu. Enako stanje ne naredi nicesar. */
function uskladi(zv: Zveza, s: StanjeZaslona): void {
  zv.stanje = s;
  const tece = jeVTeku(s);
  if (!tece || zv.naloga !== tekZaslona(s.koda)) koncajTek(zv, s.faza === "koncano", tece);
  if (!tece) return;
  if (!zv.naloga) zacniTek(zv, s);
  const v = s.vprasanje;
  if (zv.vprasanje && zv.vprasanje.zeton !== v?.zeton) umakniVprasanje(zv);
  const vrstica = vrsticaKoraka(s);
  // naloga ob vsakem novem koraku in dopolnilu: telefon dobi samo zadnje vrstice
  const naloga = `${s.korak}\n${[s.cilj, ...(s.dopolnila ?? [])].join(" + ")}`;
  if (naloga !== zv.vrsticaNaloge) vrsticaTekaVLini(zv.root, zv.naloga, `Naloga: ${zakrito((zv.vrsticaNaloge = naloga).slice(naloga.indexOf("\n") + 1))}`);
  if (vrstica !== zv.vrstica) vrsticaTekaVLini(zv.root, zv.naloga, (zv.vrstica = vrstica));
  if (v && !zv.vprasanje) zastavi(zv, s, v);
}

/** Priklop ob zagonu programa (ena zanka na mapo podatkov); vrne odklop, ki odprto vprasanje zapre kot zavrnjeno. */
export function poveziZaslonSTelefonom(dir: string, z: VmesnikZanke): () => void {
  const root = resolveDataDir(dir);
  const prej = zveze.get(root);
  // ponovljen zagon poda isto zanko (lahko v novem predmetu): delo, vprasanje in kanali naprav ostanejo, sicer bi telefon dobil lazni konec
  if (prej && prej.z.naZanko === z.naZanko && prej.z.ukazZanke === z.ukazZanke) return prej.odklopi;
  prej?.odklopi();
  const zv: Zveza = {
    root, z, jezik: "sl", stanje: { koda: "", faza: "miruje", korak: 0, najvec: 0, opis: "", zadnje: "", cilj: "" },
    naloga: "", vrstica: "", vrsticaNaloge: "", vprasanje: null, kanali: new Map(), ura: undefined, odklopi: () => undefined,
  };
  // najprej priklop: ce pade, zveza ne sme ostati zapisana (naslednji poskus bi jo imel za zivo)
  const odjavi = z.naZanko(root, (s) => uskladi(zv, s));
  zveze.set(root, zv);
  zv.odklopi = () => {
    odjavi();
    koncajTek(zv, false, false);
    if (zveze.get(root) === zv) zveze.delete(root);
  };
  return zv.odklopi;
}

/* ------------------------------------------------------------------ dopolni, spremeni, ustavi (podpisana pot naloge) */

const KANAL = /^zaslon-(N-\d{4,12})-[A-Za-z0-9_-]{8,40}$/;
export const jeKanalZaslona = (id: string): boolean => KANAL.test(id);
/** Izrecna izbira gumba na telefonu je v podpisanem besedilu; brez oznake se iz besedila nikoli ne ugiba. */
const OZNAKA = /^\[zaslon:(dopolni|spremeni|samo_prvi|dovoli_sliko)\]\n([\s\S]*)$/;

/** Stanje tik pred ukazom: narocnina ga poda takoj, redno obvestilo o zadnji spremembi je lahko se na poti. */
function trenutnoStanje(zv: Zveza): StanjeZaslona {
  let s = zv.stanje;
  zv.z.naZanko(zv.root, (x) => (s = x))();
  return s;
}

const kodaKanala = (id: string) => KANAL.exec(id)?.[1];

/**
 * Naprava, katere podpis je streznik ze preveril, se priklopi, dokler zanka tece; false = ne tece nic. Tudi kanal koncane naloge (staro
 * obvestilo), ce tece druga: brez priklopa bi streznik na »Ustavi« odgovoril 202 in telefon bi javil »ustavljeno«. Ukaze zavrne koda.
 */
export function priklopiKanal(dir: string, id: string, posiljatelj: string, naDogodek: (d: Dogodek) => void): boolean {
  const zv = zveze.get(resolveDataDir(dir));
  if (!zv || !jeKanalZaslona(id) || !jeVTeku(trenutnoStanje(zv))) return false;
  zv.kanali.set(id, { posiljatelj, naDogodek });
  return true;
}

/** Ustavi nalogo iz id-ja; ce ne tece nic, je zahteva izpolnjena. Vse drugo je napaka: telefon ne sme javiti »ustavljeno«, ce Lina dela. */
export async function ustaviKanal(dir: string, id: string): Promise<void> {
  const zv = zveze.get(resolveDataDir(dir));
  const s = zv && trenutnoStanje(zv);
  if (!zv || !s || !jeVTeku(s)) return;
  const k = zv.kanali.get(id);
  if (!k || s.koda !== kodaKanala(id)) throw new Error("Na Lininem zaslonu teče druga naloga.");
  const { izid } = await zv.z.ukazZanke(zv.root, { vrsta: "ustavi", kdo: `naprava:${k.posiljatelj}` });
  if (izid !== "sprejeto" && izid !== "ne_tece") throw new Error("Linin zaslon ustavitve ni sprejel.");
}

/** Nacrt: »samo prvi korak« je odgovor na prikazano vprasanje, zato gre skozi isto preverbo, mejo telefona in dnevnik odlocitev kot »dovoli«. */
async function dovoliSamoPrvi(zv: Zveza, vsebina: string, posiljatelj: string): Promise<void> {
  const [id, zgostitev] = vsebina.split("\n");
  const v = zv.vprasanje;
  if (!v?.samoPrvi || v.id !== id) throw new Error("Vprašanje z Lininega zaslona ni več odprto.");
  v.izbran = "samo_prvi";
  try {
    await telefonOdgovor(zv.root, id, "dovoli", zgostitev, posiljatelj);
  } catch (e) {
    v.izbran = undefined;
    throw e;
  }
  if ((await v.izid) !== "sprejeto") throw new Error("Zanka odgovora ni sprejela: nanj je bilo že odgovorjeno.");
}

/**
 * L1b: slika okna za napravo, katere podpis je streznik ze preveril; samo za vprasanje, ki prav zdaj caka (zeton pozna samo most), nikoli na
 * disk. Klicatelj mora poklicati `konec`, ko je prenos koncan ali prekinjen. Naprava jo po tem sme dovoliti (dovoliSliko).
 */
export function slikaVprasanja(dir: string, id: string, naprava: string): { png: Buffer; konec: () => void } | { napaka: "ni" | "prevec" | "prevelika" } {
  const zv = zveze.get(resolveDataDir(dir));
  const v = zv?.vprasanje;
  const slika = v?.slika;
  if (!zv || !slika || v.id !== id) return { napaka: "ni" };
  const zdaj = Date.now();
  const kljuc = `${zv.root}\n${naprava}`;
  const poslane = (poslaneSlike.get(kljuc) ?? []).filter((t) => zdaj - t < OKNO_SLIK_MS);
  if (prevzemi.has(naprava) || prevzemi.size >= NAJVEC_SLIK_HKRATI || poslane.length >= NAJVEC_SLIK_V_OKNU) return { napaka: "prevec" };
  const b64 = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(zv.z.predogledZanke(zv.root, v.zeton, `naprava:${naprava}`) ?? "")?.[1] ?? "";
  if (b64.length * 0.75 > NAJVEC_SLIKE_B + 3) return { napaka: "prevelika" }; // pred dekodiranjem
  const png = Buffer.from(b64, "base64");
  if (!png.length) return { napaka: "ni" };
  if (png.length > NAJVEC_SLIKE_B) return { napaka: "prevelika" };
  poslaneSlike.set(kljuc, [...poslane, zdaj]);
  slika.poslane.add(naprava);
  slika.odtis = createHash("sha256").update(png).digest("hex");
  const prevzem = Symbol(naprava);
  prevzemi.set(naprava, prevzem);
  return { png, konec: () => void (prevzemi.get(naprava) === prevzem && prevzemi.delete(naprava)) };
}

/**
 * L1b: »Dovoli« na prikazano vprasanje o sliki, od naprave, ki jo je dobila; odtis dokazuje, da celo (prekinjen prenos ga ne da) in da prav to,
 * ki gre modelu. Shramba vprasanje vodi kot »samo zavrni« (starejsi telefon slike ne pokaze), zato ga most umakne, isto vprasanje zastavi kot
 * dovoljivo in nanj v istem koraku odgovori po obicajni poti: najprej zapis v dnevnik odlocitev (brez njega dovoljenja ni), nato zanka. Vmes ni
 * await, zato ga druga naprava nikoli ne vidi odprtega.
 */
async function dovoliSliko(zv: Zveza, s: StanjeZaslona, vsebina: string, posiljatelj: string): Promise<void> {
  const [id, zgostitev, odtis] = vsebina.split("\n");
  const v = zv.vprasanje;
  const odprto = (x: string | undefined) => stanjeVprasanjZaRoot(zv.root).vprasanja.find((y) => y.id === x && y.stanje === "caka");
  if (!v?.slika?.poslane.has(posiljatelj) || v.slika.odtis !== odtis || v.id !== id || odprto(id)?.zgostitev !== zgostitev || s.vprasanje?.zeton !== v.zeton) throw new Error("Te slike naprava ne more dovoliti.");
  umakniVprasanje(zv);
  zastavi(zv, s, s.vprasanje, zv.jezik === "en" ? `The device has shown the picture (question ${id}).\n\n` : `Naprava je sliko pokazala (vprašanje ${id}).\n\n`);
  const moje = zv.vprasanje as Zastavljeno | null;
  await telefonOdgovor(zv.root, moje?.id, "dovoli", odprto(moje?.id)?.zgostitev, posiljatelj);
  if ((await moje?.izid) !== "sprejeto") throw new Error("Zanka dovoljenja ni sprejela.");
}

/**
 * »Dopolni«, »Spremeni« ali »Samo prvi korak« s telefona: samo podpisan lastnikov vir (glas, tipkano), izrecna oznaka in naloga, ki jo je
 * lastnik videl (koda v id-ju) in se tece - »cilj« brez tekoce naloge bi zacel NOVO. Dopolnilo in nov cilj cakajoce vprasanje zapreta
 * nepotrjeno. Zavrnjen ukaz je za telefon napaka 409, zato mora sam pokazati meje (dopolnilo 300, cilj 1000 znakov, 10 dopolnil).
 */
export async function ukazSKanala(dir: string, id: string, besedilo: string, posiljatelj: string, vir: VirNadaljevanja | undefined): Promise<void> {
  const zv = zveze.get(resolveDataDir(dir));
  const m = OZNAKA.exec(besedilo);
  const vsebina = m?.[2]?.trim();
  if (!zv || zv.kanali.get(id)?.posiljatelj !== posiljatelj || !m || !vsebina || !jeLastnikovVir(vir)) throw new Error("Ukaz za Linin zaslon ni veljaven.");
  const s = trenutnoStanje(zv);
  if (!jeVTeku(s) || s.koda !== kodaKanala(id)) throw new Error("Naloga na Lininem zaslonu se je medtem končala ali spremenila.");
  if (m[1] === "samo_prvi") return dovoliSamoPrvi(zv, vsebina, posiljatelj);
  if (m[1] === "dovoli_sliko") return dovoliSliko(zv, s, vsebina, posiljatelj);
  const { izid } = await zv.z.ukazZanke(zv.root, { vrsta: m[1] === "dopolni" ? "dopolni" : "cilj", besedilo: vsebina, kdo: `naprava:${posiljatelj}` });
  if (izid !== "sprejeto") throw new Error(`Linin zaslon ukaza ni sprejel (${izid}).`);
}
