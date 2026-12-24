import { createHash, randomBytes } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { jePodatek, MEJA_SPOROCIL, vVrstiPogovora, zasebnaSporocila, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { nastaviNavodilaIzTelefona, vVrstiPravil } from "./pravila.server.ts";
import { NAJVEC_ZAVRNJENIH } from "./filter-klicev.server.ts";
import { ocistiBlokirane } from "./filter-klicev.ts";
import { DAN_MS, DATOTEKA_CASOV, omejiNezelene, tujinaNezelenih, uskladiCaseNezelenih, vnosNezelenih, type TujinaNezelenih, type VnosNezelenih } from "./nezeleni-cas.server.ts";
import { obvestilaBeri } from "./obvestila.server.ts";
import { vE164 } from "./plast.ts";
import { praviUnicode } from "./kanal-claude.ts";
import { MEJA_DOBESEDNO } from "./dobesedno-meja.ts";
import { SEJA_ASISTENTA } from "./spomin-pogovor.server.ts";
import { zapisiObrat } from "./spomin-baza.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { preberi as preberiImenik } from "./imenik.server.ts";
import { imeVImeniku, klicIzTelefona, potekelKlicTelefona, type IzmenjavaSinhron, type KlicSinhron } from "./klici-telefon.ts";
import { normalizePravila, surovaPravila } from "./pravila.server.ts";
import type { CallSession, Pravila } from "./types.ts";
import { vsebinaZapiska } from "./zapiski.ts";
import { ZAPISEK_V_MAPI, izbrisiMapoKlica, mapaKlicaZaPosnetek, mapaZaPisanje, zapisiZapisekKlica } from "./zapiski.server.ts";
import { jeOdgovorNovic } from "./novice-pogovor.ts";
import { nacinZasebnega } from "./zasebno-varovala.server.ts";

/**
 * Sinhronizacija telefona z racunalnikom (lastnik 20. 11. 2026): zapisi klicev (ime, stevilka, podjetje, sporocilo; od 0.2.14 tudi
 * celoten prepis pogovora, naloga 17), pogovor in navodila lastnika. Racunalnik steje REVIZIJE (po zgledu Codync: vsaka sprememba dobi narascajoco stevilko, naprava se po
 * ponovni povezavi nadaljuje od zadnje, ki jo pozna): ni primerjanja ur in ni izgube ob prekinitvi. Zapisi klicev so nespremenljivi
 * (isti id = isti zapis), zato dvojnikov ni.
 */
export const DATOTEKA_SINHRON = "sinhron-telefon.json";
/**
 * Mape klicev s telefona (naloga 17): id klica -> id zapiska (zapiski.server.ts); "" = iz zapisa mape ni bilo mogoce narediti.
 * Locena majhna datoteka: velikega stanja sinhronizacije ni treba prepisati, ko nastane mapa, in k ostane enak, kot ga je poslal telefon.
 */
export const DATOTEKA_MAP = "sinhron-telefon-mape.json";
export const MEJA_KLICEV = 1000;
export const MEJA_ODGOVORA = 300;
/** Odgovor telefona sme imeti najvec 64 KiB (AsistentProtokol.NAJVEC_ODGOVORA): vnosi se dodajajo do te meje, ostalo v naslednjem krogu. */
export const MEJA_ODGOVORA_B = 48 * 1024;
export const MEJA_BESEDILA = 2000;
/** Rez na mejo za telefon brez razpolovljenega znaka (osamljen nadomestek bi preveriPogovor zavrnil in sporočilo bi izginilo iz pogovora). */
const zaTelefon = (b: unknown) => { const r = String(b).slice(0, MEJA_BESEDILA); return /[\uD800-\uDBFF]$/.test(r) ? r.slice(0, -1) : r; };
export { MEJA_DOBESEDNO };
export const MEJA_NAVODIL = 1500;
export const MEJA_VNOSOV_ZAHTEVE = 300;
const ID_KLICA = /^[A-Za-z0-9._-]{1,80}$/;
/**
 * Prepis klica s telefona (naloga 17; pogodba POROCILO-17-telefon.md): najvec 400 izmenjav, prepis <= 24 KiB JSON UTF-8 in cel zapis
 * <= 46 KiB. Zapis gre telefonu nazaj v odgovoru (MEJA_ODGOVORA_B, vsaj en vnos vedno), telefon sprejme najvec 64 KiB: vecji zapis bi
 * sinhronizacijo za vedno zataknil. Meje v bajtih, ne v znakih (3-bajtni znaki).
 */
export const MEJA_IZMENJAV = 400;
export const MEJA_PREPISA_B = 24 * 1024;
export const MEJA_ZAPISA_B = 46 * 1024;
/**
 * Najvec novih map klicev v enem krogu sinhronizacije (stari zapisi dobijo mapo postopoma): vsaka mapa je zapis s fsync v vrsti
 * sinhronizacije, zato vec map podaljsa odgovor telefonu (50 na krog je v preizkusu s 305 klici preseglo 5 s).
 */
const NAJVEC_MAP_NA_KROG = 10;
/**
 * Kaj racunalnik zna (pogodba s telefonom 0.2.14, POROCILO-17t-popravki.md): prepis-v1 = prepisPogovora sprejme in shrani, tudi za znan
 * id brez prepisa; izbris-v1 = klice s seznama izbrisani izbrise (zapis, prepis, mapa) in jih ne vrne vec. Telefon na izbris-v1 izbrise
 * svojo vrsto izbrisov, zato se javi samo, ko so vsi izbrisi te zahteve res opravljeni.
 */
export const ZMOZNOST_PREPIS = "prepis-v1";
export const ZMOZNOST_IZBRIS = "izbris-v1";
/** Telefon (zahteva) pozna oznako podatek: brez nje ob pravilu »zasebno samo lokalno« dobi namesto podatka NADOMESTEK_PODATKA. */
export const ZMOZNOST_PODATEK = "podatek-v1";
/** Enako besedilo je v SinhronLine.kt (telefon ga ob pravem zapisu zamenja); racunalnik ga s telefona ne sprejme. */
/** Enkrat na pogovor, ko star telefon poslje Linino sporocilo, ki ga racunalnik zato steje za zasebno. */
export const POJASNILO_STAREGA_TELEFONA = "Linina sporočila s starejšega telefona štejem za zasebna in jih ne pošiljam v oblak. Posodobite Lino na telefonu. / Lina's messages from an older phone are treated as private and not sent to the cloud. Update Lina on the phone.";
export const NADOMESTEK_PODATKA = "Zasebna vsebina ostane na računalniku. Za prikaz posodobite Lino na telefonu. / Private content stays on the computer. Update Lina on the phone to see it.";
/** Izbrisani klici (kot telefon MEJA_IZBRISANIH): zapis z id s tega seznama se ne sprejme vec. */
export const MEJA_IZBRISANIH = 1000;

export type { IzmenjavaSinhron, KlicSinhron };
/** podatek: zasebna vsebina (priponka, vir, ucna ura); telefon jo ohrani in je ne da v spomin. Starejsi telefon polja ne pozna. */
export type PogovorSinhron = { vloga: "lastnik" | "lina"; besedilo: string; cas: string; podatek?: true };
export type NavodilaSinhron = { besedilo: string; cas: number };
/** Skupna crna lista in stikalo tujine (0.2.64): telefon poslje svoje stanje, racunalnik vrne samo, kar je pri njem novejse. */
/** dejaven: Lina na telefonu klice res presoja pred zvonjenjem (privzeta aplikacija ali vloga presejanja klicev). */
export type NezeleniTelefona = { stevilke: VnosNezelenih[]; tujina: TujinaNezelenih | null; dejaven: boolean };
export type NezeleniOdgovor = {
  stevilke: VnosNezelenih[];
  tujina?: TujinaNezelenih;
  /** Tuje stevilke iz imenika Line in VIP: smejo klicati iz tujine (samo ob vklopljenem stikalu). */
  znane?: string[];
  /** Je se sprememb, ki niso sle v ta odgovor: telefon naj poslje stanje znova. */
  se?: true;
};
/** Najvec sprememb seznama v enem odgovoru (~50 B na vnos) in najvec znanih stevilk (telefon NAJVEC_ZNANIH). */
const NEZELENIH_NA_ODGOVOR = 150;
const NAJVEC_ZNANIH = 300;
/** Telefon hrani 500 blokiranih in 500 izbrisov; daljsi seznam se odreze, zahteva ne pade. */
const NEZELENIH_V_ZAHTEVI = 1000;

type Stanje = {
  /** Nakljucni id stanja: ce se stanje na racunalniku ponastavi, telefon opazi novo epoho in zacne pri reviziji 0. */
  epoha: string;
  rev: number;
  klici: Array<{ rev: number; k: KlicSinhron }>;
  /** nadomestek: telefon brez ZMOZNOST_PODATEK je dobil NADOMESTEK_PODATKA; posodobljen telefon dobi pravi zapis enkrat. */
  /** izTelefona: sporocilo je s starega telefona (telefon ga ima; nadomestka zanj ne dobi, tudi ce ga racunalnik oznaci kot podatek). */
  /** oznacilTelefon: telefon je oznako podatek poslal za sporocilo, ki ga je racunalnik ze imel brez nje (0.2.63). */
  pogovor: Array<{ rev: number; id: string; p: PogovorSinhron; nadomestek?: true; izTelefona?: true; oznacilTelefon?: true }>;
  navodila: { rev: number; n: NavodilaSinhron } | null;
  /** Id klicev, izbrisanih na telefonu ali po roku hrambe (naloga 17r2): ne sprejmejo se vec, mapa klica se izbrise. */
  izbrisani: string[];
  /**
   * Vloga in cas sporocil, umaknjenih z »Uredi in pošlji znova« ali izbrisanih s pogovorom, ki jih meja ne pokrije: telefon jih ima se vedno in jih
   * posilja, v pogovor in spomin ne pridejo vec.
   */
  umaknjeni: string[];
  /** Prva izmenjava s telefonom, ki pozna oznako podatek (ISO). Zapise od prej je naredil telefon 0.2.63 brez nje: brez oznake niso dokazano navadni. */
  zmozenOd?: string;
};

export type ZahtevaSinhron = {
  rev: number;
  epoha?: string;
  klici: KlicSinhron[];
  pogovor: PogovorSinhron[];
  navodila: NavodilaSinhron | null;
  /** Id klicev, ki jih je uporabnik izbrisal na telefonu (telefon 0.2.14). */
  izbrisani?: string[];
  /** Stevilo zapisov klicev, preskocenih zaradi casZacetka v prihodnosti (21r A8; za dnevnik, brez vsebine). */
  preskoceniPrihodnost?: number;
  /** Brez polja = starejsi telefon. */
  nezeleni?: NezeleniTelefona;
  /** Zmoznosti telefona (ZMOZNOST_PODATEK); starejsi telefon polja nima. */
  zmoznosti?: string[];
};
export type OdgovorSinhron = {
  epoha: string;
  rev: number;
  klici: KlicSinhron[];
  pogovor: PogovorSinhron[];
  navodila: NavodilaSinhron | null;
  /** true = je se novejsih vnosov od meje enega odgovora: naprava naj takoj poizve znova od vrnjene revizije. */
  ostane: boolean;
  zmoznosti: string[];
  /** Rok hrambe podjetniskih zapisov v dneh (pravila, celo stevilo 1..3650): telefon ga uporabi za svoj dnevnik (21t A7). Brez polja = pravila neberljiva. */
  rokHrambeDni?: number;
  /** Samo telefonu, ki je svoje stanje poslal; brez polja tudi, ce pravila niso berljiva. */
  nezeleni?: NezeleniOdgovor;
};

/** Zapis klica z zacetkom vec kot dan za uro racunalnika se ne sprejme (21t A8, kot telefon DnevnikKlicev DAN_MS). */
export const PRIHODNOST_KLICA_MS = 86_400_000;

export class NapakaSinhron extends Error {}

const prazno = (): Stanje => ({ epoha: randomBytes(8).toString("hex"), rev: 0, klici: [], pogovor: [], navodila: null, izbrisani: [], umaknjeni: [] });
const imaPrepis = (k: KlicSinhron) => Array.isArray(k.prepisPogovora) && k.prepisPogovora.length > 0;

function besedilo(v: unknown, meja: number, ime: string): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string" || v.length > meja || !praviUnicode(v)) throw new NapakaSinhron(`Polje ${ime} ni veljavno besedilo do ${meja} znakov.`);
  return v;
}

const bajtov = (v: unknown) => Buffer.byteLength(JSON.stringify(v), "utf8");

function izmenjava(v: unknown): IzmenjavaSinhron | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.govorec !== "klicatelj" && o.govorec !== "lina") return null;
  if (!Number.isSafeInteger(o.cas) || (o.cas as number) < 0) return null;
  if (typeof o.besedilo !== "string" || o.besedilo.length > MEJA_BESEDILA || !praviUnicode(o.besedilo)) return null;
  return { govorec: o.govorec, cas: o.cas as number, besedilo: o.besedilo };
}

/** Prepis je nezaupan: neveljavna izmenjava se preskoci (ne cel klic), cez mejo ostane zacetek in prepisOkrnjen = true. */
function sPrepisom(klic: KlicSinhron, o: Record<string, unknown>): KlicSinhron {
  if (bajtov({ ...klic, prepisPogovora: [], prepisOkrnjen: false }) > MEJA_ZAPISA_B) throw new NapakaSinhron("Zapis klica je prevelik.");
  if (!Array.isArray(o.prepisPogovora)) return klic;
  let okrnjen = o.prepisOkrnjen === true;
  const meja = Math.min(MEJA_PREPISA_B, MEJA_ZAPISA_B - bajtov({ ...klic, prepisPogovora: [], prepisOkrnjen: false }));
  const prepis: IzmenjavaSinhron[] = [];
  let b = 2;
  for (const v of o.prepisPogovora) {
    const x = izmenjava(v);
    if (!x) {
      okrnjen = true; // prepis ima vrzel: ne sme biti videti popoln
      continue;
    }
    const d = bajtov(x) + 1;
    if (prepis.length >= MEJA_IZMENJAV || b + d > meja) {
      okrnjen = true;
      break;
    }
    prepis.push(x);
    b += d;
  }
  return { ...klic, prepisPogovora: prepis, prepisOkrnjen: okrnjen };
}

/**
 * Preveri zapis klica; neveljaven vrze NapakaSinhron. Z uro `zdaj` vrne null za zapis s casZacetka > zdaj + 1 dan (21t A8): ta se
 * preskoci, ne zavrne, da en zapis z napacno uro ne zatakne vrste telefona.
 */
export function preveriKlic(v: unknown): KlicSinhron;
export function preveriKlic(v: unknown, zdaj: number): KlicSinhron | null;
export function preveriKlic(v: unknown, zdaj?: number): KlicSinhron | null {
  const k = preveriObliko(v);
  return zdaj !== undefined && k.casZacetka > zdaj + PRIHODNOST_KLICA_MS ? null : k;
}

function preveriObliko(v: unknown): KlicSinhron {
  if (!v || typeof v !== "object") throw new NapakaSinhron("Zapis klica ni objekt.");
  const o = v as Record<string, unknown>;
  const id = besedilo(o.id, 80, "id");
  if (!ID_KLICA.test(id)) throw new NapakaSinhron("Neveljaven id klica.");
  const cas = o.casZacetka;
  const trajanje = o.trajanjeS;
  // trajanje je na telefonu Int (ZapisKlicaSinhronizacija.trajanjeS): vecje bi telefon zavrnil skupaj s celim odgovorom (slepi pregled 17r2 N2)
  if (!Number.isSafeInteger(cas) || (cas as number) < 0 || !Number.isSafeInteger(trajanje) || (trajanje as number) < 0 || (trajanje as number) > 2 ** 31 - 1) {
    throw new NapakaSinhron("Neveljaven cas ali trajanje klica.");
  }
  const stevilka = besedilo(o.stevilka, 60, "stevilka");
  if (!stevilka.trim()) throw new NapakaSinhron("Stevilka klica je prazna.");
  return sPrepisom({
    id,
    casZacetka: cas as number,
    stevilka,
    trajanjeS: trajanje as number,
    nujno: o.nujno === true,
    povzetek: besedilo(o.povzetek, MEJA_BESEDILA, "povzetek"),
    nacin: o.nacin === "podjetje" ? "podjetje" : "osebna",
    klicatelj: besedilo(o.klicatelj, 240, "klicatelj"),
    podjetje: besedilo(o.podjetje, 240, "podjetje"),
    sporocilo: besedilo(o.sporocilo, MEJA_BESEDILA, "sporocilo"),
    sporociloDobesedno: besedilo(o.sporociloDobesedno, MEJA_DOBESEDNO, "sporociloDobesedno"),
    brezSporocilaRazlog: besedilo(o.brezSporocilaRazlog, MEJA_BESEDILA, "brezSporocilaRazlog"),
    ...(o.zavrnjen === "blokirana" || o.zavrnjen === "tujina" ? { zavrnjen: o.zavrnjen } : {}),
  }, o);
}

export function preveriPogovor(v: unknown): PogovorSinhron {
  if (!v || typeof v !== "object") throw new NapakaSinhron("Sporocilo pogovora ni objekt.");
  const o = v as Record<string, unknown>;
  if (o.vloga !== "lastnik" && o.vloga !== "lina") throw new NapakaSinhron("Neveljavna vloga sporocila.");
  const b = besedilo(o.besedilo, MEJA_BESEDILA, "besedilo");
  const cas = besedilo(o.cas, 40, "cas");
  if (!b.trim() || Number.isNaN(Date.parse(cas))) throw new NapakaSinhron("Sporocilo pogovora je prazno ali brez veljavnega casa.");
  return { vloga: o.vloga, besedilo: b, cas, ...(o.podatek === true ? { podatek: true as const } : {}) };
}

export function preveriZahtevo(v: unknown, zdaj: number = Date.now()): ZahtevaSinhron {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new NapakaSinhron("Vsebina ni objekt.");
  const o = v as Record<string, unknown>;
  const rev = o.rev === undefined ? 0 : o.rev;
  if (!Number.isSafeInteger(rev) || (rev as number) < 0) throw new NapakaSinhron("Neveljavna revizija.");
  const sez = (x: unknown, ime: string): unknown[] => {
    if (x === undefined) return [];
    if (!Array.isArray(x) || x.length > MEJA_VNOSOV_ZAHTEVE) throw new NapakaSinhron(`Seznam ${ime} je neveljaven ali predolg.`);
    return x;
  };
  let navodila: NavodilaSinhron | null = null;
  if (o.navodila !== undefined && o.navodila !== null) {
    const n = o.navodila as Record<string, unknown>;
    if (typeof n !== "object" || !Number.isSafeInteger(n.cas) || (n.cas as number) < 0) throw new NapakaSinhron("Neveljavna navodila.");
    // naloga 87 (R1-4b): cas v prihodnosti (npr. 2^53-1) bi za vedno zavrnil poznejsa navodila drugih naprav (n.cas > shranjeni);
    // taka navodila se preskocijo (ne zavrnejo cele zahteve, kot pri klicih: zastrupljen vnos ne zatakne sinhronizacije)
    const b = besedilo(n.besedilo, MEJA_NAVODIL, "navodila").trim();
    navodila = (n.cas as number) > zdaj + PRIHODNOST_KLICA_MS ? null : { besedilo: b, cas: n.cas as number };
  }
  let preskoceniPrihodnost = 0;
  // Posamezen neveljaven vnos se PRESKOCI (ne zavrne cele zahteve): zastrupljen zapis ne sme za vedno zatakniti sinhronizacije.
  const klici = sez(o.klici, "klici").flatMap((k) => {
    let p: KlicSinhron | null;
    try {
      p = preveriKlic(k, zdaj);
    } catch {
      return [];
    }
    if (!p) preskoceniPrihodnost += 1;
    return p ? [p] : [];
  });
  const n = o.nezeleni && typeof o.nezeleni === "object" && !Array.isArray(o.nezeleni) ? (o.nezeleni as Record<string, unknown>) : null;
  const vCasu = (cas: number) => cas <= zdaj + PRIHODNOST_KLICA_MS;
  const tujina = tujinaNezelenih(n?.tujina);
  return {
    rev: rev as number,
    epoha: typeof o.epoha === "string" && /^[0-9a-f]{16}$/.test(o.epoha) ? o.epoha : undefined,
    klici,
    preskoceniPrihodnost,
    // naloga 87 (R1-4c): sporocilo s casom v prihodnosti bi pri razvrscanju po casu izrinilo pravo zgodovino (meja MEJA_SPOROCIL)
    pogovor: sez(o.pogovor, "pogovor").flatMap((p) => { try { const v = preveriPogovor(p); return Date.parse(v.cas) > zdaj + PRIHODNOST_KLICA_MS ? [] : [v]; } catch { return []; } }),
    navodila,
    izbrisani: sez(o.izbrisani, "izbrisani").filter((x): x is string => typeof x === "string" && ID_KLICA.test(x)),
    ...(n ? {
      nezeleni: {
        stevilke: (Array.isArray(n.stevilke) ? n.stevilke.slice(0, NEZELENIH_V_ZAHTEVI) : []).flatMap((x) => { const v = vnosNezelenih(x); return v && vCasu(v.cas) ? [v] : []; }),
        tujina: tujina && vCasu(tujina.cas) ? tujina : null,
        dejaven: n.dejaven === true,
      },
    } : {}),
    // neveljavno polje = brez zmoznosti (telefon dobi nadomestek), zahteva ne pade
    zmoznosti: Array.isArray(o.zmoznosti) ? o.zmoznosti.slice(0, 20).filter((x): x is string => typeof x === "string") : [],
  };
}

/** Id sporocila pogovora: ista vloga, cas in besedilo = isto sporocilo (brez dvojnikov med napravama). */
export function idPogovora(p: PogovorSinhron): string {
  return createHash("sha256").update(`${p.vloga}\n${p.cas}\n${p.besedilo}`).digest("hex").slice(0, 24);
}

const kljucUmika = (p: { vloga: string; cas: string }) => `${p.vloga} ${p.cas}`;

let vrsta: Promise<unknown> = Promise.resolve();
/**
 * Zapisi stanja se izvajajo drug za drugim (dva telefona ob istem casu ne smeta izgubiti revizij). V isti vrsti teceta izbris pogovora in umik
 * izmenjave (pred vVrstiPogovora): sporocila, ki so pravkar prisla s telefona, so takrat ze v spominu.
 */
export function zaporedno<T>(f: () => Promise<T>): Promise<T> {
  const r = vrsta.then(f, f);
  vrsta = r.catch(() => undefined);
  return r;
}

async function preberiStanje(root: string): Promise<Stanje> {
  let s: Stanje | null;
  try {
    s = await readJsonFile<Stanje>(root, DATOTEKA_SINHRON);
  } catch {
    // vsebine datoteke (stevilke, imena) ne smemo izpisati v dnevnik napake
    throw new Error(`${DATOTEKA_SINHRON} ni berljiva.`);
  }
  if (!s || typeof s !== "object" || !Number.isSafeInteger(s.rev) || !Array.isArray(s.klici) || !Array.isArray(s.pogovor)) return prazno();
  // pokvarjen vnos (null, brez k/p ali rev) bi ob vsaki izmenjavi vrgel izjemo in za vedno ustavil sinhronizacijo: preskoci ga
  const vnos = (x: unknown, polje: "k" | "p") => !!x && typeof x === "object" && Number.isSafeInteger((x as { rev?: unknown }).rev) && !!(x as Record<string, unknown>)[polje] && typeof (x as Record<string, unknown>)[polje] === "object";
  const klici = s.klici.filter((x) => vnos(x, "k") && typeof x.k.id === "string");
  const pogovor = s.pogovor.filter((x) => vnos(x, "p") && typeof x.id === "string" && typeof x.p.cas === "string");
  const izbrisani = Array.isArray(s.izbrisani) ? s.izbrisani.filter((x): x is string => typeof x === "string" && ID_KLICA.test(x)).slice(-MEJA_IZBRISANIH) : [];
  const umaknjeni = Array.isArray(s.umaknjeni) ? s.umaknjeni.filter((x) => typeof x === "string") : [];
  return { epoha: typeof s.epoha === "string" && /^[0-9a-f]{16}$/.test(s.epoha) ? s.epoha : randomBytes(8).toString("hex"), rev: s.rev, klici, pogovor, navodila: s.navodila ?? null, izbrisani, umaknjeni, ...(Number.isFinite(Date.parse(String(s.zmozenOd))) ? { zmozenOd: s.zmozenOd } : {}) };
}

/**
 * Stanje sinhronizacije je kopija pogovora: iz njega gredo prejsnji pogovori (do meje, kot ob izmenjavi) in `umaknjena` sporocila. Kar je na telefonu,
 * tam ostane. Klice se v zaporedno.
 */
export async function pozabiVSinhronu(root: string, umaknjena: ReadonlyArray<{ vloga: string; cas: string }> = []): Promise<void> {
  const st = await preberiStanje(root).catch(() => null);
  if (!st?.rev) return; // telefona ni ali stanje ni berljivo: takrat stoji tudi sinhronizacija in nicesar ne vrne
  const meja = await (await import("./pogovori-arhiv.server.ts")).mejaPogovora(root);
  st.umaknjeni = [...st.umaknjeni, ...umaknjena.map(kljucUmika)].slice(-MEJA_IZBRISANIH);
  st.pogovor = st.pogovor.filter((x) => Date.parse(x.p.cas) > meja && !st.umaknjeni.includes(kljucUmika(x.p)));
  await writeJson(root, DATOTEKA_SINHRON, st);
}

/** Umik je razveljavljen: sporocila smejo spet v pogovor in k telefonu. Klice se v zaporedno. */
export async function vrniVSinhron(root: string, vrnjena: ReadonlyArray<{ vloga: string; cas: string }>): Promise<void> {
  const st = await preberiStanje(root).catch(() => null);
  if (!st?.rev) return;
  const kljuci = new Set(vrnjena.map(kljucUmika));
  st.umaknjeni = st.umaknjeni.filter((k) => !kljuci.has(k));
  await writeJson(root, DATOTEKA_SINHRON, st);
}

/** null = pravil ni mogoce prebrati (pokvarjen pravila.json): zasilnih 90 dni ne posljemo telefonu, da po njih ne brise (slepi pregled 21r #1). */
async function rokIzPravil(root: string): Promise<number | null> {
  try {
    // CRR6: veljaven JSON, ki ni objekt (null, [], stevilo), loadPravila tiho zamenja s privzetimi - to ni znan rok (manjkajoca datoteka je)
    // CRR3-4: en posnetek datoteke - drugo branje (loadPravila) bi lahko videlo »null« in vrnilo zasilnih 90. Manjkajoca datoteka ostane
    // privzetih 90 (CRR6; Lina pise s tmp+rename, zato je med zapisom ne zmanjka)
    const surovo = await readFile(path.join(root, "pravila.json"), "utf8").catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return null; throw e; });
    const j: unknown = surovo === null ? null : JSON.parse(surovo);
    if (surovo !== null && (!j || typeof j !== "object" || Array.isArray(j))) return null;
    return normalizePravila(j as Partial<Pravila> | null).zapiskiHrambaDni;
  } catch {
    return null;
  }
}

/**
 * Mapa klica (lastnik 22. 11. 2026) za klice s telefona, ki je se nimajo: nov klic in stari zapisi (postopoma). Mapa nastane enkrat;
 * ce jo uporabnik izbrise, se ne vrne. Napaka mape zapiskov (ni pisljiva) ne podre sinhronizacije: poskusi znova v naslednjem krogu.
 */
/** null = datoteke ni mogoce prebrati (pokvarjena): brez nje ne vemo, kateri klici ze imajo mapo. */
async function preberiMape(root: string): Promise<Record<string, string> | null> {
  let m: unknown;
  try {
    m = await readJsonFile<unknown>(root, DATOTEKA_MAP);
  } catch {
    return null;
  }
  const izid: Record<string, string> = Object.create(null);
  if (m && typeof m === "object" && !Array.isArray(m)) for (const [id, v] of Object.entries(m)) if (typeof v === "string") izid[id] = v;
  return izid;
}

async function zapisiMapeKlicev(root: string, st: Stanje): Promise<void> {
  const mape = await preberiMape(root);
  if (!mape) return; // nove mape bi podvojile obstojece (tudi izbrisane): raje nic
  const brez = st.klici.filter((x) => x && typeof x === "object" && typeof x.k?.id === "string" && !(x.k.id in mape)).slice(0, NAJVEC_MAP_NA_KROG);
  if (brez.length === 0) return;
  try {
    await mapaZaPisanje(root);
  } catch {
    return; // mapa zapiskov ni pisljiva: nobenega klica ne oznacimo, poskus v naslednjem krogu
  }
  const stiki = await preberiImenik(root).catch(() => []);
  // samo klici, ki so se v stanju (po roku hrambe ali meji odstranjeni ne ostanejo v datoteki)
  const ostali = new Set(st.klici.map((x) => x?.k?.id));
  const izbrisani = new Set(st.izbrisani);
  for (const x of brez) {
    const c = klicIzTelefona(x.k, imeVImeniku(stiki, x.k.stevilka));
    try {
      mape[x.k.id] = c && !c.zavrnjen ? await zapisiZapisekKlica(c, root) : "";
    } catch {
      continue; // napaka enega zapisa ne ustavi ostalih; zapis ostane brez oznake in se poskusi znova
    }
    // oznaka takoj po mapi: ce kasnejsi zapis pade, ta mapa ob naslednjem krogu ne nastane se enkrat; oznaka izbrisanega klica, cigar
    // mape se ni bilo mogoce izbrisati, ostane (izbrisiMapeKlicev jo poskusi znova)
    await writeJson(root, DATOTEKA_MAP, Object.fromEntries(Object.entries(mape).filter(([id]) => ostali.has(id) || izbrisani.has(id))));
  }
}

/**
 * Mape izbrisanih klicev (izbris na telefonu, rok hrambe): izbrise jih in odstrani oznako. Vrne id, katerih mape ni bilo mogoce izbrisati
 * (null = datoteka oznak ni berljiva, ne vemo nic). Oznaka neuspelega ostane za naslednji krog.
 */
async function izbrisiMapeKlicev(root: string, izbrisani: Iterable<string>): Promise<Set<string> | null> {
  const mape = await preberiMape(root);
  if (!mape) return null;
  const neuspeli = new Set<string>();
  let sprememba = false;
  for (const id of izbrisani) {
    if (!(id in mape)) continue;
    if (await izbrisiMapoKlica(mape[id], root)) {
      delete mape[id];
      sprememba = true;
    } else neuspeli.add(id);
  }
  if (sprememba) await writeJson(root, DATOTEKA_MAP, { ...mape });
  return neuspeli;
}

/**
 * Znan klic je dobil prepis (telefon 0.2.14 ga poslje znova po posodobitvi racunalnika): obstojeci zapisek v mapi klica se prepise s
 * prepisom. Mapa, ki je uporabnik izbrisal, se ne vrne; klic brez mape dobi mapo s prepisom v zapisiMapeKlicev.
 */
async function dopolniMape(root: string, klici: Array<{ prej: KlicSinhron; k: KlicSinhron }>): Promise<void> {
  if (klici.length === 0) return;
  const mape = await preberiMape(root);
  if (!mape) return;
  const stiki = await preberiImenik(root).catch(() => []);
  for (const { prej, k } of klici) {
    const zapisek = mape[k.id];
    if (!zapisek) continue;
    try {
      const mapa = await mapaKlicaZaPosnetek({ zapisek } as CallSession, root);
      const pot = mapa && path.join(mapa, ZAPISEK_V_MAPI);
      if (!pot || !(await lstat(pot)).isFile()) continue;
      const ime = imeVImeniku(stiki, k.stevilka);
      // zapisek, ki ga je uporabnik spremenil (ali je drugacen od zapiska brez prepisa), ostane (slepi pregled 17r2 N6)
      const star = klicIzTelefona(prej, ime, zapisek);
      if (!star || (await readFile(pot, "utf8")) !== vsebinaZapiska(star)) continue;
      const c = klicIzTelefona(k, ime, zapisek);
      if (c) await zapisiZapisekKlica(c, root);
    } catch {
      // zapisek ostane brez prepisa (prepis je v stanju in na zaslonu Klici); ponovnega poskusa ni
    }
  }
}

/**
 * Zdruzi crno listo in stikalo tujine s telefonom: za vsako stevilko in za stikalo velja zadnja sprememba, ob istem casu racunalnik.
 * null = pravil ni mogoce prebrati (nic se ne spremeni in telefon ohrani svoje).
 */
async function zdruziNezelene(root: string, tel: NezeleniTelefona, zdaj: number): Promise<{ stevilke: VnosNezelenih[]; tujina: TujinaNezelenih } | null> {
  return vVrstiPravil(root, async () => {
    const surova = await surovaPravila(root);
    if (surova !== null && (typeof surova !== "object" || Array.isArray(surova))) return null;
    // brez pravil (nova ali izbrisana datoteka) stari casi ne smejo pomeniti, da je uporabnik vse odblokiral
    if (surova === null) await writeJson(root, DATOTEKA_CASOV, {});
    const casi = await uskladiCaseNezelenih(root, normalizePravila(surova), zdaj);
    const m = new Map(casi.stevilke.map((v) => [v.s, v]));
    for (const v of tel.stevilke) if (v.cas > (m.get(v.s)?.cas ?? 0)) m.set(v.s, v);
    const stevilke = omejiNezelene(m.values());
    const t = tel.tujina && tel.tujina.cas > casi.tujina.cas ? tel.tujina : casi.tujina;
    const pravila = normalizePravila({
      ...(surova ?? normalizePravila(null)),
      blokirane: ocistiBlokirane(stevilke.filter((v) => v.b).map((v) => v.s).reverse()),
      zavrniTujino: t.vklop,
      tujinaIzjeme: t.izjeme,
    });
    const tujina = { vklop: t.vklop, izjeme: pravila.tujinaIzjeme ?? "", cas: t.cas };
    const sprememba = JSON.stringify([stevilke, tujina]) !== JSON.stringify([casi.stevilke, casi.tujina]);
    if (sprememba) {
      // samo tri polja: ostala pravila (tudi neznana novejsi Lini) ostanejo, kot so na disku
      await writeJson(root, "pravila.json", { ...(surova ?? pravila), blokirane: pravila.blokirane, zavrniTujino: tujina.vklop, tujinaIzjeme: tujina.izjeme });
    }
    // znak dejavnega filtra na dan natancno, da se datoteka ne pise ob vsaki uskladitvi. Nedejaven ga ne ugasne (morda je druga naprava, npr.
    // tablica); potece sam v 7 dneh.
    const telefon = tel.dejaven && zdaj - (casi.telefon ?? 0) >= DAN_MS ? zdaj : casi.telefon;
    if (sprememba || telefon !== casi.telefon) await writeJson(root, DATOTEKA_CASOV, { stevilke, tujina, ...(telefon ? { telefon } : {}) });
    return { stevilke, tujina };
  });
}

/** Odgovor v mejah [prostor] bajtov: samo, cesar telefon nima ali ima starejse. */
async function odgovorNezelenih(root: string, tel: NezeleniTelefona, zdaj: number, prostor: number): Promise<NezeleniOdgovor | null> {
  const stanje = await zdruziNezelene(root, tel, zdaj);
  if (!stanje) return null;
  const naTelefonu = new Map(tel.stevilke.map((v) => [v.s, v]));
  const novi = stanje.stevilke.filter((v) => { const n = naTelefonu.get(v.s); return !n || n.cas !== v.cas || n.b !== v.b; });
  const t = tel.tujina;
  const s = stanje.tujina;
  const znane = new Set<string>();
  if (s.vklop) {
    const [stiki, obvestila] = await Promise.all([preberiImenik(root).catch(() => []), obvestilaBeri(root).catch(() => ({ vip: [] as string[] }))]);
    for (const x of [...obvestila.vip, ...stiki.map((k) => k.telefon)]) {
      const cela = vE164(x);
      if (cela && !cela.startsWith("+386") && znane.size < NAJVEC_ZNANIH) znane.add(cela);
    }
  }
  const izid: NezeleniOdgovor = {
    stevilke: novi.slice(0, NEZELENIH_NA_ODGOVOR),
    ...(s.cas > 0 && (!t || t.cas !== s.cas || t.vklop !== s.vklop || t.izjeme !== s.izjeme) ? { tujina: s } : {}),
    znane: [...znane],
    ...(novi.length > NEZELENIH_NA_ODGOVOR ? { se: true as const } : {}),
  };
  return bajtov(izid) + 20 <= prostor ? izid : { stevilke: [], se: true };
}

/** Klici s telefona za zaslon Klici (samo branje). Pokvarjen ali neberljiv zapis se preskoci; seznam klicev racunalnika ostane. */
export async function kliciTelefona(dir?: string, odv: { zdaj?: () => number } = {}): Promise<CallSession[]> {
  const root = resolveDataDir(dir);
  let st: Stanje;
  try {
    st = await preberiStanje(root);
  } catch {
    return [];
  }
  const rok = await rokIzPravil(root); // null = rok ni znan: nic ne skrijemo (slepi pregled 24b)
  const zdaj = (odv.zdaj ?? Date.now)();
  const stiki = await preberiImenik(root).catch(() => []);
  const mape = (await preberiMape(root)) ?? {};
  return st.klici.flatMap((x) => {
    if (!x || typeof x !== "object" || (rok !== null && potekelKlicTelefona(x.k, rok, zdaj))) return [];
    const c = klicIzTelefona(x.k, imeVImeniku(stiki, x.k?.stevilka), (typeof x.k?.id === "string" && mape[x.k.id]) || undefined);
    return c ? [c] : [];
  });
}

/** Izmenja zapise: sprejme, kar je novega od naprave, vrne vse z revizijo nad `zahteva.rev`. */
export function izmenjajSinhron(zahteva: ZahtevaSinhron, dir?: string, odv: { zdaj?: () => number } = {}): Promise<OdgovorSinhron> {
  const root = resolveDataDir(dir);
  return zaporedno(async () => {
    const st = await preberiStanje(root);
    let sprememba = false;
    // Telefon pozna drugo epoho (stanje na racunalniku je bilo ponastavljeno): vse novejse od 0, telefon si zapomni novo epoho.
    const revTelefona = zahteva.epoha !== undefined && zahteva.epoha !== st.epoha ? 0 : zahteva.rev;
    // nacin »nikoli« ali »vprasaj« (napaka branja = »nikoli«): poznejsi priklic ne vprasa znova; »samodejno« = vedenje brez oznake podatek
    const pravilo = (await nacinZasebnega(root).catch(() => "nikoli" as const)) !== "samodejno";
    const zmozen = zahteva.zmoznosti?.includes(ZMOZNOST_PODATEK) === true;
    // Izbris na telefonu (17r2, N3): id gre na seznam izbrisanih (zadnji na konec), zapis s prepisom iz stanja, mapa klica spodaj.
    const izbrisani = new Set(st.izbrisani);
    const dodajIzbrisan = (id: string) => {
      izbrisani.delete(id);
      izbrisani.add(id);
      sprememba = true;
    };
    for (const id of zahteva.izbrisani ?? []) dodajIzbrisan(id);
    const znaniKlici = new Map(st.klici.map((x) => [x.k.id, x]));
    const dopolnjeni: Array<{ prej: KlicSinhron; k: KlicSinhron }> = [];
    for (const k of zahteva.klici) {
      if (izbrisani.has(k.id)) continue;
      const znan = znaniKlici.get(k.id);
      if (znan) {
        // Racunalnik 0.2.13 je klic shranil brez prepisa (17r2, N1): prepis se dopolni, ostala polja ostanejo, kot jih je prvic poslal telefon.
        if (!imaPrepis(znan.k) && imaPrepis(k)) {
          const { prepisPogovora: _p, prepisOkrnjen: _o, ...brez } = znan.k;
          const prej = znan.k;
          try {
            znan.k = sPrepisom(brez, k as unknown as Record<string, unknown>);
            dopolnjeni.push({ prej, k: znan.k });
            // nova revizija: dopolnjen prepis dobijo tudi druge naprave
            st.rev += 1;
            znan.rev = st.rev;
            sprememba = true;
          } catch {
            // obstojeci zapis je ze sam prevelik: ostane brez prepisa
          }
        }
        continue;
      }
      st.rev += 1;
      const vnos = { rev: st.rev, k };
      st.klici.push(vnos);
      znaniKlici.set(k.id, vnos);
      sprememba = true;
    }
    // Zavrnjeni klici imajo svojo mejo (kot zavrnjeni-klici.json): vztrajen klicatelj s crne liste ne izrine pravih klicev.
    const zavrnjenih = st.klici.filter((x) => x.k.zavrnjen).length;
    if (zavrnjenih > NAJVEC_ZAVRNJENIH) {
      let odvec = zavrnjenih - NAJVEC_ZAVRNJENIH;
      st.klici = st.klici.filter((x) => !x.k.zavrnjen || odvec-- <= 0);
    }
    if (st.klici.length > MEJA_KLICEV) st.klici = st.klici.slice(-MEJA_KLICEV);
    // Rok hrambe podjetniskih zapisov (lastnik 22. 11. 2026, privzeto 90 dni): zapis s prepisom gre iz sinhronizacije, mapa klica z njim (N4).
    // slepi pregled 24b: neberljiva pravila = rok ni znan -> nic ne izbrisemo (zasilnih 90 dni bi trajno izbrisalo zapise 90-365 dni, tudi na telefonu)
    const rokPravil = await rokIzPravil(root);
    const zdaj = (odv.zdaj ?? Date.now)();
    if (rokPravil !== null) for (const x of st.klici) if (x && typeof x === "object" && potekelKlicTelefona(x.k, rokPravil, zdaj)) dodajIzbrisan(x.k.id);
    const pred = st.klici.length;
    st.klici = st.klici.filter((x) => !izbrisani.has(x.k.id));
    if (st.klici.length !== pred) sprememba = true;
    st.izbrisani = [...izbrisani].slice(-MEJA_IZBRISANIH);

    const znaniPogovor = new Set(st.pogovor.map((x) => x.id));
    // F3: po »Nov pogovor« (racunalnik) starejsa sporocila ne pridejo nazaj ne iz telefona ne iz dnevnika sinhronizacije
    let meja = -Infinity; // prebrana v vrsti pogovora (skupaj z asistent.json)
    const dodajPogovor = (p: PogovorSinhron): boolean => {
      const id = idPogovora(p);
      if (znaniPogovor.has(id) || Date.parse(p.cas) <= meja || st.umaknjeni.includes(kljucUmika(p))) return false;
      st.rev += 1;
      st.pogovor.push({ rev: st.rev, id, p });
      znaniPogovor.add(id);
      sprememba = true;
      return true;
    };
    // Pogovor na racunalniku (asistent.json) gre k telefonu, pogovor s telefona na racunalnik: skupen pogovor.
    // Branje in zapis asistent.json v skupni vrsti pogovora (pregled 0225 B5): vmesni zapis pogovora ali sporocila o gradnji se ne izgubi.
    const noviIzTelefona: PogovorSinhron[] = [];
    const zmozenOd = zmozen && st.zmozenOd ? Date.parse(st.zmozenOd) : Infinity; // prva izmenjava prinese stare zapise
    if (zmozen !== Boolean(st.zmozenOd)) {
      if (zmozen) st.zmozenOd = new Date(zdaj).toISOString();
      else delete st.zmozenOd;
      sprememba = true;
    }
    /** Id sporocil, ki jih racunalnik steje za zasebna (zasebnaSporocila): tudi lastnikovo vprasanje, na katero je telefon odgovoril s podatkom. */
    let zasebni = new Set<string>();
    /** Kot zasebni, a brez neodlocenih: samo izrecno zasebno gre v spomin brez vsebine, neodloceno v celoti z oznako, da v oblak ne sme. */
    let izrecnoZasebni = new Set<string>();
    await vVrstiPogovora(root, async () => {
      meja = await (await import("./pogovori-arhiv.server.ts")).mejaPogovora(root);
      const predMejo = st.pogovor.length;
      st.pogovor = st.pogovor.filter((x) => Date.parse(x.p.cas) > meja);
      if (st.pogovor.length !== predMejo) sprememba = true;
      const lokalni = await readJsonFile<SporociloAsistenta[]>(root, "asistent.json");
      const zapisi = (Array.isArray(lokalni) ? lokalni : []).filter((s) => s && typeof s.besedilo === "string");
      const zasebniZapisi = zasebnaSporocila(zapisi);
      // do meje so samo v nadaljevanem starejsem pogovoru (»Nadaljuj«): ostanejo na racunalniku, v dnevnik sinhronizacije ne gredo (F3)
      const podMejo = zapisi.filter((s) => Date.parse(s.cas) <= meja);
      const znaniZapisi = new Map<string, SporociloAsistenta>();
      const jeIzrecnoZasebno = (s: SporociloAsistenta) => s.zasebno === true || s.izVirov === true || jePodatek(s);
      for (const s of zapisi) {
        try {
          const podatek = zasebniZapisi.has(s);
          const p = preveriPogovor({ vloga: s.vloga, besedilo: zaTelefon(s.besedilo), cas: s.cas, podatek });
          znaniZapisi.set(idPogovora(p), s);
          // oznaka velja tudi za sporocilo, ki je ze v stanju (zapisano pred oznako)
          if (!dodajPogovor(p) && podatek) for (const x of st.pogovor) if (x.id === idPogovora(p)) x.p.podatek = true;
        } catch {
          // pokvarjen vnos na racunalniku se preskoci, sinhronizacija ne odpove
        }
      }
      const najstarejsi = st.pogovor.length >= MEJA_SPOROCIL ? Math.min(...st.pogovor.map((x) => Date.parse(x.p.cas))) : -Infinity;
      // Spomin pogovorov (22. 11. 2026: Lina dela tudi brez racunalnika): sporocila, ki so s telefona prisla NA NOVO, gredo tudi v spomin
      // racunalnika (spomin.sqlite); racunalniska sporocila je zapisal ze asistentPogovor, zato jih tu ne podvajamo.
      // nadomestek, ki ga star telefon vrne, ni novo sporocilo, ce je izvirnik (podatek z istim vloga+cas) ze v stanju
      const jeOdmev = (p: PogovorSinhron) => p.besedilo === NADOMESTEK_PODATKA && st.pogovor.some((x) => x.p.podatek && x.p.vloga === p.vloga && x.p.cas === p.cas);
      let oznacenih = 0;
      for (const p0 of zahteva.pogovor) {
        if (jeOdmev(p0) || Date.parse(p0.cas) < najstarejsi) continue;
        // star telefon Lininega odgovora na priponko ne oznaci: ob nacinu »nikoli«/»vprasaj« je vsako njegovo Linino sporocilo podatek
        const p = pravilo && !zmozen && p0.vloga === "lina" && !p0.podatek ? { ...p0, podatek: true as const } : p0;
        if (!dodajPogovor(p)) {
          // telefon oznako poslje ob vsaki izmenjavi: velja tudi za sporocilo, ki ga je racunalnik 0.2.63 shranil brez nje (samo izrecna oznaka
          // telefona, ne domneva o starem telefonu: njegov odmev bi racunalnikova navadna sporocila naredil zasebna)
          const znano = p0.podatek ? st.pogovor.find((x) => x.id === idPogovora(p0)) : undefined;
          const zapis = znano && znaniZapisi.get(znano.id);
          if (znano && !znano.oznacilTelefon && !(zapis && jeIzrecnoZasebno(zapis))) znano.p.podatek = znano.oznacilTelefon = sprememba = true;
          continue;
        }
        noviIzTelefona.push(p);
        if (!zmozen) st.pogovor[st.pogovor.length - 1]!.izTelefona = true;
        if (p !== p0) oznacenih += 1;
      }
      if (oznacenih && !st.pogovor.some((x) => x.p.besedilo === POJASNILO_STAREGA_TELEFONA)) dodajPogovor({ vloga: "lina", besedilo: POJASNILO_STAREGA_TELEFONA, cas: new Date(zdaj).toISOString() });
      st.pogovor.sort((a, b) => Date.parse(a.p.cas) - Date.parse(b.p.cas) || a.rev - b.rev);
      // Neobrezena zdruzena zgodovina za primer, da arhiv ne uspe (N9): rez brez arhiva bi trajno izbrisal sporocila.
      const predRezom = st.pogovor;
      if (st.pogovor.length > MEJA_SPOROCIL) st.pogovor = st.pogovor.slice(-MEJA_SPOROCIL);

      const n = zahteva.navodila;
      if (n && (!st.navodila || n.cas > st.navodila.n.cas)) {
        if (await nastaviNavodilaIzTelefona(n.besedilo, root)) {
          st.rev += 1;
          st.navodila = { rev: st.rev, n };
          sprememba = true;
        }
      }

      // pred zapisom stanja: star telefon dobi nadomestek (oznaka ostane za poznejsi pravi zapis), posodobljen telefon pravi zapis enkrat
      for (const x of st.pogovor) {
        if (zmozen && x.nadomestek) {
          st.rev += 1;
          x.rev = st.rev;
          delete x.nadomestek;
          sprememba = true;
        } else if (!zmozen && pravilo && x.p.podatek && !x.nadomestek && !x.izTelefona && x.rev > revTelefona) {
          x.nadomestek = true;
          sprememba = true;
        }
      }
      if (sprememba) await writeJson(root, DATOTEKA_SINHRON, st);
      // Racunalniski pogovor dobi sporocila s telefona (zadnjih MEJA_SPOROCIL, po casu). Preverimo tudi brez spremembe,
      // da neuspel prejsnji zapis asistent.json ob ponovnem poskusu popravimo (brez nove revizije).
      // Kar racunalnik ze ima, ostane natanko, kot je (oznake podatka in zasebnega, model odgovora, dolgo besedilo): PogovorSinhron tega ne nese.
      // Odgovor posodobljenega telefona brez oznake podatek je navaden samo, ce pred njim v pogovoru ni izrecno zasebnega: odgovora, izpeljanega iz njega,
      // telefon ne oznaci. Sicer (star telefon, njegovi zapisi pred posodobitvijo) ostane brez odlocitve, torej zaseben (zasebnaSporocila).
      const noviOdgovori = new Set(noviIzTelefona.filter((p) => p.vloga === "lina" && !p.podatek && Date.parse(p.cas) > zmozenOd).map(idPogovora));
      let prejZasebno = podMejo.some(jeIzrecnoZasebno);
      const izStanja = predRezom.map((x): SporociloAsistenta => {
        const { podatek, ...p } = x.p;
        const z = znaniZapisi.get(x.id);
        const s: SporociloAsistenta = z ? { ...z, ...(x.oznacilTelefon ? { izVirov: true as const } : {}) }
          : { ...p, ...(podatek ? { izVirov: true as const } : p.besedilo === POJASNILO_STAREGA_TELEFONA || (!prejZasebno && noviOdgovori.has(x.id)) ? { zasebno: false } : {}) };
        prejZasebno ||= jeIzrecnoZasebno(s);
        return s;
      });
      const neobrezen = [...podMejo, ...izStanja];
      const zeljen = neobrezen.slice(-MEJA_SPOROCIL);
      // tudi sporocila, ki jih meja takoj odreze: v spomin gredo vseeno
      const idZasebnih = (samoIzrecno: boolean) => ((zasebna) => new Set(predRezom.filter((_, i) => zasebna.has(izStanja[i]!)).map((x) => x.id)))(zasebnaSporocila(neobrezen, samoIzrecno));
      zasebni = idZasebnih(false);
      izrecnoZasebni = idZasebnih(true);
      if (sprememba || JSON.stringify(Array.isArray(lokalni) ? lokalni : []) !== JSON.stringify(zeljen)) {
        // faza 3: sporocila, ki jih sinhronizacija odreze (meja ali telefon), gredo pred zapisom v trajni arhiv; ce arhiv ne uspe,
        // se zapise neobrezena zdruzena zgodovina (kot rezZArhivom v asistent-pogovor.server.ts), sinhronizacija pa uspe
        let zaZapis = zeljen;
        try {
          await (await import("./spomin-pogovor.server.ts")).arhivirajIzpadla(root, Array.isArray(lokalni) ? lokalni : [], zeljen);
        } catch {
          console.warn("lina sinhron: arhiv ni uspel, pogovor ostane neobrezen");
          zaZapis = neobrezen;
        }
        await writeJson(root, "asistent.json", zaZapis);
      }
    });
    // Mape izbrisanih klicev (po zapisu stanja: zapisa ni vec, tudi ce mapa ne uspe; oznaka ostane za ponovni poskus).
    const neuspeliIzbrisi = await izbrisiMapeKlicev(root, st.izbrisani).catch(() => null);
    const izbrisOpravljen = neuspeliIzbrisi !== null && !(zahteva.izbrisani ?? []).some((id) => neuspeliIzbrisi.has(id));
    await dopolniMape(root, dopolnjeni).catch(() => undefined);
    // Mapa klica za nove in stare klice (po zapisu stanja: klic je ze sprejet, ce mapa ne uspe).
    await zapisiMapeKlicev(root, st).catch(() => undefined);
    for (const p of noviIzTelefona) {
      try {
        // naloga 32 (slepi pregled V1): naslovi novic so podatek tretjih - v spomin (priklic kot Linina beseda) gre samo zapis
        // podatek (priponka, posta, vir) s telefona: v spomin samo zapis, vsebina ne (priklic bi jo prinesel v oblacni poziv)
        // ob pravilu: oznaka podatek ali star telefon (oznake ne poslje) = brez vsebine; brez pravila kot prej
        const besedilo = pravilo && (izrecnoZasebni.has(idPogovora(p)) || (!zmozen && p.vloga !== "lina")) ? "Zasebna vsebina (ni v spominu)." : p.vloga !== "lina" ? p.besedilo
          : jeOdgovorNovic(p.besedilo) ? "Prebrala sem novice (naslovi so bili prikazani lastniku)." : jePodatek(p) || pravilo ? "Odgovor iz podatkov (vsebina ni v spominu)." : p.besedilo;
        await zapisiObrat({ seja: SEJA_ASISTENTA, vloga: p.vloga === "lina" ? "lina" : "uporabnik", besedilo, cas: p.cas, navadno: !zasebni.has(idPogovora(p)) }, { dir: root });
      } catch {
        // napaka spomina ne podre sinhronizacije
      }
    }

    type Vnos = { rev: number; k?: KlicSinhron; p?: PogovorSinhron; n?: NavodilaSinhron };
    // oznaka podatek gre k telefonu samo ob pravilu; star telefon (brez zmoznosti) namesto vsebine dobi nadomestek
    const zaTelefonPodatek = ({ podatek, ...p }: PogovorSinhron, izTelefona?: true): PogovorSinhron =>
      !pravilo || !podatek ? p : zmozen ? { ...p, podatek } : izTelefona ? p : { ...p, besedilo: NADOMESTEK_PODATKA };
    const vnosi: Vnos[] = [
      ...st.klici.filter((x) => x.rev > revTelefona).map((x) => ({ rev: x.rev, k: x.k })),
      ...st.pogovor.filter((x) => x.rev > revTelefona).map((x) => ({ rev: x.rev, p: zaTelefonPodatek(x.p, x.izTelefona) })),
      ...(st.navodila && st.navodila.rev > revTelefona ? [{ rev: st.navodila.rev, n: st.navodila.n }] : []),
    ].sort((a, b) => a.rev - b.rev);
    const vzeti: Vnos[] = [];
    let bajti = 512;
    for (const v of vnosi) {
      let vnos = v;
      // Vnos nad mejo zapisa (star ali podtaknjen v stanju; 17r2, N2) bi presegel 64 KiB telefona in za vedno ustavil sinhronizacijo:
      // gre brez prepisa z oznako okrnjenosti; ce je prevelik tudi tako, se preskoci, revizija pa gre naprej.
      if (v.k && bajtov(v.k) > MEJA_ZAPISA_B) {
        const brez = { ...v.k, prepisPogovora: [], prepisOkrnjen: true };
        vnos = bajtov(brez) > MEJA_ZAPISA_B ? { rev: v.rev } : { rev: v.rev, k: brez };
      }
      const vsebina = vnos.k ?? vnos.p ?? vnos.n;
      const velikost = vsebina ? bajtov(vsebina) + 2 : 0;
      if (vzeti.length >= MEJA_ODGOVORA || (vzeti.length > 0 && bajti + velikost > MEJA_ODGOVORA_B)) break;
      vzeti.push(vnos);
      bajti += velikost;
    }
    const ostane = vnosi.length > vzeti.length;
    const nezeleni = zahteva.nezeleni ? await odgovorNezelenih(root, zahteva.nezeleni, zdaj, MEJA_ODGOVORA_B - bajti).catch(() => null) : null;
    return {
      epoha: st.epoha,
      rev: ostane ? vzeti[vzeti.length - 1].rev : st.rev,
      klici: vzeti.flatMap((x) => (x.k ? [x.k] : [])),
      pogovor: vzeti.flatMap((x) => (x.p ? [x.p] : [])),
      navodila: vzeti.find((x) => x.n)?.n ?? null,
      ostane,
      zmoznosti: izbrisOpravljen ? [ZMOZNOST_PREPIS, ZMOZNOST_IZBRIS] : [ZMOZNOST_PREPIS],
      ...(rokPravil === null ? {} : { rokHrambeDni: rokPravil }),
      ...(nezeleni ? { nezeleni } : {}),
    };
  });
}
