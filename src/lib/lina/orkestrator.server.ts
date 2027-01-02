/**
 * Orkestrator agentov v Lini (lastnik 25. 11. 2026): zanka s stanjem, ki modelu poda orodja, jih izvaja po registru in porocа vmesne
 * izide, preden vrne koncni odgovor. Stanje naloge je na disku (<podatki>/orkestrator/<id>.json, 0600, atomarno) po VSAKEM koraku, zato
 * naloga prezivi ponovni zagon Line. Meje (koraki, zetoni, cas, ponovitve) vedno ustavijo z razlogom.
 *
 * Varnost: izid orodja je podatek (ovijPodatek); vbrizg v izidu naredi nalogo okuzeno - od tedaj vsa orodja razen branja cakajo lastnika.
 * Potrditev je vezana na en klic (vprasanje z zgostitvijo vnosa, enkratno, rok = zavrnitev) po isti poti kot vprasanja agentov, zato jo
 * vidita tudi znacka/obvestilo namizja in telefon. Prava orodja (naloga 19, F2: datoteke, splet, znanje, zapis, koledar) so v
 * orkestrator-orodja.server.ts in jih dobi primerek Line (orkestrator()); ukazov in brisanja ni. Tajnica (klici) te datoteke ne uvaza.
 * Komentarji brez sumnikov.
 */
import { preveriPython, zapisanaKoda } from "./preverba-python.server.ts";
import { preveriSql } from "./preverba-sql.server.ts";
import { besediloKvote, besediloMejeMotnje, pocakajPremor, premorPonovitve, sporociloPonovitve } from "./ponovitev-koraka.ts";
import { jeKratkaMotnja } from "./preklop-ponudnikov.ts";
import { znanjeTeme } from "./skili-asistentka.ts";
import { nastaviObSpanju, zaporaProcesa, type ZaporaSpanja } from "./zapora-spanja.server.ts";
import { access, appendFile, chmod, lstat, mkdir, readdir, readFile, realpath, statfs, unlink } from "node:fs/promises";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { dokazIzOrodij, odlociNadaljevanje, zacetnoStanje, zakrijSkrivnosti, zakrijZnaneSkrivnosti, type Ocena, type StanjeCilja } from "./cilj-naloge.ts";
import { NAJVEC_ZNAKOV_NALOGE_LINE } from "./claude-naloge.ts";
import { lastnikZahtevaZunanjegaAgenta, SPOROCILO_SAMOSTOJNO } from "./zunanji-agenti.ts";
import { oceniZModelom, type Oceni } from "./cilj-naloge.server.ts";
import { beleziPoskusNaloge, beleziZacetnoPotNaloge, odsekLekcij, ponastaviPrekinjevalecNaloge, pozabiStanjePriklopaNaloge, preveriSpremembeNaloge } from "./priklop-0264.server.ts";
import { izbrisiIzpiseNaloge, orodjeIzpisov, shraniIzpis } from "./izpisi-orodij.server.ts";
import { IME_KONTEKSTA, oknoModela, orodjeKonteksta, strniZgodovino, zabeleziKorak } from "./kontekst.server.ts";
import {
  NAVODILO_ORKESTRATORJA,
  normirajProracun,
  NAJMANJ_PROSTO_MB,
  NAJVEC_KROGOV,
  NAJVEC_KROGOV_BREZ_STROPA,
  NAVODILO_NAJPREJ_PREIZKUS,
  NAVODILO_PRIMER,
  ORODJA_IZVAJANJA,
  ORODJA_KODE,
  jeUspelTek,
  jeProsnjaZaDovoljenje,
  jePuscenKlicOrodja,
  oznaciNepreverjeneIzide,
  PRAVILA_LINE,
  PRIMER_LASTNIKA,
  VPRASANJE_PRIMERA,
  imaPrimerVhodIzhod,
  jeProgramerskaNaloga,
  proracunKroga,
  ocenaZetonov,
  odtisKlica,
  ovijPodatek,
  ovijUcenje,
  preimenujKlice,
  presezenaMeja,
  preveriArgumente,
  ROK_ORODJA_MS,
  ustvariRegister,
  vnosZaPotrditev,
  zahtevaPotrditev,
  zakrijZaModel,
  type IzidOrodja,
  type OrodjeOrkestratorja,
  type Poraba,
  type Proracun,
  type RazlogUstavitve,
  type RegisterOrodij,
  stisniStanjeNaloge,
  IME_ISKANJA_ORODIJ,
  IME_ZAKLJUCKA,
  JEDRO_ORODIJ,
  NAVODILO_VITKIH_ORODIJ,
  NAVODILO_ZAKLJUCKA,
  type IzjavaDelavca,
  poisciOrodja,
} from "./orkestrator.ts";
import { izberiUcenje, normirajTip, type UcenjeVmesnik } from "./orkestrator-ucenje.ts";
import { orodjaLine, potrdiSprememboKode, pozabiSlikeNaloge } from "./orkestrator-orodja.server.ts";
import { zaznajVbrizg } from "./vbrizg.ts";
import type { DefinicijaOrodja, KlicOrodja, MoznostiOrodij, RezultatOrodij, SporociloOrodja } from "./providers.ts";
import { NAJVEC_JAVLJENIH_ZETONOV, verjetnaPoraba } from "./poraba-modelov.ts";
import { IME_ORODJA_SVETOVALCA, NAVODILO_SVETOVALCA, stanjeSvetovalca } from "./svetovalec.server.ts";
import { orodjeSvetovalca } from "./svetovalec-orodje.server.ts";
import { opomnikCilja, vrsticaMerilca } from "./merilec-naloge.ts";
import { imaPosixDovoljenja } from "./platforma.server.ts";
import { readJsonFile, resolveDataDir, writeJson, zamenjajDatoteko } from "./store.server.ts";
import { potiIzArgumentov, ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";
import { razdeliArgumente } from "./zaveza.ts";
import { besedeNaloge, narociloNaloge, novaDatoteka, obsegPotrditve, potrjenoIskanje, pricakujeOrodje, zadrzano, zapisZunajMap, zNajdenimi, zNarocilom } from "./dovoljenje-iz-narocila.server.ts";
import { presojevalec } from "./presoja-narocila.server.ts";
import { dodajBesede, veljavneBesede } from "./projekt.ts";
import { ustvariSled } from "./sled-dejanj.server.ts";
import { SPOROCILO_UGASNILA, orodjaKernela, sprostiKernelNaloge } from "./lina-kernel.server.ts";
import { branjePreveri, ciljiKlica } from "./negotov-korak.ts";
import { klicNiPoslan } from "./poslan-klic.ts";
import { ucinkiNaloge } from "./dnevnik-dejanj.ts";
import { dopolniOdgovor, namenCilja, naslovBrezDejanja, opombaBrezUcinka, prosnjaZaDejanje, smeOpomniti, type SporociloLastnika, type UcinkiNaloge, zOdgovori } from "./namen-cilja.ts";
import { jeBralniUkaz, jeMerilniUkaz } from "./stavek-dejanja.ts";
import { jeOrodjeZapisa } from "./vprasanja-agentov.ts";
import { sumljivZapis } from "./sumljiva-vsebina.ts";
import { neshranjenoPoNalogi } from "./upravljanje-zaslona.server.ts";
import { koncajTekVLini, odpriTekVLini, prekliciVprasanjeVLini, vrsticaTekaVLini, zastaviVprasanjeVLini, type OdgovorVLini } from "./vprasanja-agentov.server.ts";

export const MAPA_ORKESTRATORJA = "orkestrator";
export const NASTAVITVE_ORKESTRATORJA = "orkestrator-nastavitve.json";
const NAJVEC_DOGODKOV = 200;
const NAJVEC_ZNAKOV_CILJA = 4000;
/** Najvec NEKONCANIH nalog hkrati (koncane ne stejejo, sicer bi po 50 nalogah orkestrator za vedno zavracal nove). */
const NAJVEC_NALOG = 50;
/** Naloga 9 V5: koncane naloge se hranijo najvec 30 dni in najvec 50 (starejse se samodejno pocistijo ob novi nalogi in zagonu). */
const HRANI_KONCANE_MS = 30 * 24 * 60 * 60_000;
const NAJVEC_KONCANIH = 50;
/** Najdlje cakanje na pomocnika (predlog 15 min + naloga do 2 h v claude-naloge); nato izid »rok« in zanka tece naprej. */
export const ROK_POMOCNIKA_MS = 3 * 60 * 60_000;
const KONCNE_FAZE = ["koncano", "ustavljeno", "napaka"];
/** Najvec samopregledov, ki vrnejo »se ni dosezeno«, preden naloga konca z oceno (cilj-naloge.ts ima svoj strop). */
const NAJVEC_SAMOPREGLEDOV = 2;
const NAJVEC_KLICEV_NA_ODGOVOR = 8;
/** N2 (0.2.64): najvec zapomnjenih korakov z neznanim izidom na nalogo. */
const NAJVEC_NEGOTOVIH = 20;
/** N2: naloga je pred koncem ze dobila en krog za ogled korakov z neznanim izidom. */
const KLJUC_NEGOTOVIH = "model:negotov-konec";
/** Izid orodja brez znanega ucinka (rok, prekinitev, orodje samo pove »negotov«); brez polja v tipu, ker je orkestrator.ts skupen. */
const jeNegotovIzid = (i: IzidOrodja): boolean => (i as { negotov?: unknown }).negotov === true;
/** Naloga 69 (N54-1): po tolikih enakih napakah istega orodja se naloga ustavi kot zastoj. */
export const NAJVEC_ISTIH_NAPAK = 3;
/** Koliko razlicnih izidov istega klica si naloga zapomni (A-B-A-B ni nov izid, zato se se ustavi). */
const NAJVEC_IZIDOV_PONOVITVE = 8;
/** Kljuc v stanju `ponovitve` za slabe klice modela brez vmesnega veljavnega odgovora (ni odtis klica orodja, zato se z njimi ne more prekriti). */
const KLJUC_SLABEGA_KLICA = "model:slab-klic";
/** Pregled 6: odgovor brez potrjenega konca (razlog »drugo«) je ze dobil prosnjo za potrditev - enkrat na nalogo. */
const KLJUC_NEZNANEGA_KONCA = "model:neznan-konec";
/** T-11: naloga je po izjavi »delno« ze enkrat nadaljevala. */
const KLJUC_DELNEGA = "model:delno";
/** T-11: prosnja za izjavo je ze bila (1); 2 = po njej je delalo se drugo orodje, prejsnje porocilo je zastarelo. */
const KLJUC_PROSNJE_IZJAVE = "model:brez-izjave";
/** 0.2.64: lastnik je korak zavrnil ali nanj ni odgovoril ali pa se je Lina znova zagnala; narocenega dejanja ne zahteva z opominom. */
const KLJUC_DEJANJA = "model:brez-dejanja";
/** 0.2.64: prosnja za naroceno dejanje je ze bila (enkrat na nalogo); vrednost = mesto odgovora pred njo v s.sporocila. */
const KLJUC_OPOMINA = "model:opomin";
/** T-8 (lastnik 21. 12. 2026): rok potrditve je potekel - korak ni izveden, a to ni lastnikova zavrnitev (velja za cakajoci in odlozeni korak). */
const BREZ_ODGOVORA_V_ROKU = "Lastnik v roku ni odgovoril; korak NI izveden in ni zavrnjen. Ne išči obvoda; nadaljuj z drugimi koraki in ga na koncu navedi kot nepotrjenega.";
const jeRokPotekel = (odg: OdgovorVLini) => !odg.dovoli && (odg.kdo === "rok" || !odg.kdo);
/** Zacetek izida vprasaj_lastnika, ko je lastnik res odgovoril (ne rok); naloga 41 po njem ponastavi varovalo nezaupanega besedila. */
const ODGOVOR_LASTNIKA = "Lastnik je odgovoril:";
/** Kar koda doda cilju nove naloge (popravek po koncu, ponovitev z neznanim korakom): narocilo ni vec nedotaknjeno, zato brez opomina. */
const PRIPISA_CILJA = ["\n\nPopravek lastnika po koncu naloge:\n", "\n\nOpomba Line: v prejšnjem poskusu izid korakov "] as const;
/** Naloga 49: najvec hkrati odlozenih korakov na nalogo; nad mejo naloga caka kot prej (ves tek stoji do odgovora). */
export const NAJVEC_ODLOZENIH = 5;
/** NALOGA-92: najvec zapomnjenih odrezanih branj na nalogo (najstarejsa odidejo). */
const NAJVEC_ODREZANIH = 200;
const NAJVEC_USTVARJENIH = 500;
/** Naloga 49: orodja, ki sama cakajo (pomocnik), se ne odlozijo - njihov izid je cakanje, ne izid. */
const BREZ_ODLOGA = new Set(["dodeli_pomocniku", "vprasaj_lastnika"]);
/** ECC 0.2.45 R6: predogled, ki ni uspel - lastnik v vprasanju vidi, da stanja zaslona ni bilo mogoce prebrati. */
const PREDOGLED_NI = "Predogleda zaslona ni bilo mogoče pripraviti (izvedba ga bo zavrnila).";
/** Pocaka na obljubo ali prekinitev (Ustavi); ob prekinitvi vrne null in ne caka na pocasni adb. */
function medPrekinitvijo<T>(p: Promise<T>, signal: AbortSignal): Promise<T | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((r) => {
    const ob = () => r(null);
    signal.addEventListener("abort", ob, { once: true });
    p.then((v) => { signal.removeEventListener("abort", ob); r(v); }, () => { signal.removeEventListener("abort", ob); r(null); });
  });
}
/** Kratek odgovor (manj kot 3 besede: »da«, »Da, prosim.«, »seveda«) na vprasanje, ki ga je sestavil model, ni lastnikovo sporocilo. */

export type Faza = "tece" | "caka-potrditev" | "caka-lastnika" | "caka-pomocnika" | "koncano" | "ustavljeno" | "napaka";

export type VrstaDogodka = "nacrt" | "korak-zacet" | "korak-koncan" | "izid-orodja" | "vmesno" | "vprasanje" | "caka-potrditev" | "napaka" | "ucenje" | "samopregled" | "konec";
export type DogodekOrkestratorja = { st: number; cas: string; vrsta: VrstaDogodka; besedilo: string; orodje?: string; klicId?: string };

/** Klic, ki ga zanka obdeluje (paket klicev enega odgovora modela; vsak dobi izid pred naslednjim klicem modela). */
type OdprtKlic = KlicOrodja & { zacet?: boolean };

export type StanjeNaloge = {
  id: string;
  /** Samo ce je nalogo odprl Projekt (p-<16 hex>). Brez polja = samostojna naloga. */
  projekt?: string;
  cilj: string;
  /** Naloga brez projekta: lastnikovo narocilo z njegovimi besedami (cilj ima lahko Linine dodatke). Odpade, ko je kaj poslano: ponovitev tega ne zahteva znova. */
  narocilo?: string;
  /** Naloga brez projekta: lastnikove besede po vrsti, iz katerih sme nastati dovoljenje (kot Projekt.besede). */
  besede?: string[];
  /** Datoteke, ki jih je ta naloga naredila na novo: naročilo »v mapi X naredi tabelo« dovoli tudi njihove popravke. */
  ustvarjene?: string[];
  /** Datoteke, ki jih je našlo iskanje po imenu iz naročila: naloga jih sme brati tudi zunaj dovoljenih map. */
  najdene?: string[];
  tip: string;
  faza: Faza;
  razlog: RazlogUstavitve | "dosezeno" | "neuspeh" | null;
  odgovor: string | null;
  /** Odrezani deli dolgega koncnega odgovora; zdruzijo se z zadnjim delom. */
  deliOdgovora?: string[];
  ocena: Ocena | null;
  sporocila: SporociloOrodja[];
  odprti: OdprtKlic[];
  /** Cakajoca potrditev/vprasanje: klic in id vprasanja v skupni vrsti (po ponovnem zagonu se zastavi znova). */
  /** NALOGA-92: opozorilo = razlog vrat (stevilke prepisa), ki ga lastnik vidi v vprasanju; po ponovnem zagonu se pokaze znova. */
  cakanje: { klicId: string; vprasanjeId: string | null; pomocnik?: string; vprasanje?: string; predlogi?: string[]; od?: string; opozorilo?: string; zasebno?: true } | null;
  /**
   * Naloga 49 (tocka 1): koraki, ki cakajo lastnikovo potrditev, medtem ko naloga nadaljuje z drugimi. Klic NI izveden; izvede se v
   * zanki sele po lastnikovem »dovoli« (odlocitev samo v pomnilniku procesa). zacet = izvedba se je zacela (po zagonu: izid neznan).
   * Faza »caka-potrditev« brez cakanja = ostali so samo odlozeni koraki.
   */
  odlozeni?: Array<{ klic: KlicOrodja; vprasanjeId: string | null; zacet?: boolean }>;
  /**
   * N2: koraki z ucinkom, katerih izid ni znan. korak = v katerem krogu, cilji = na kaj se nanasajo (negotov-korak.ts). preverjen = v poznejsem
   * krogu je uspelo branje o istem dejanju ali je odgovoril lastnik. Isti klic do takrat ne tece.
   */
  negotovi?: Array<{ id: string; ime: string; odtis: string; korak?: number; cilji?: string[]; preverjen?: true }>;
  dogodki: DogodekOrkestratorja[];
  stDogodka: number;
  koraki: number;
  poraba: Poraba;
  casMs: number;
  proracun: Proracun;
  ponovitve: Record<string, number>;
  /** Naloga 53: drevo delovne kopije po zadnjem teku zazeni_preizkuse (po odtisu klica); drugacno drevo pred novim tekom = nov poskus. */
  drevesaPreizkusov?: Record<string, string>;
  /** Ponovitve z izidom (ideja PraisonAI loop_guard, MIT): odtisi izidov po odtisu klica (najvec NAJVEC_IZIDOV_PONOVITVE); nov izid = napredek. */
  izidiPonovitev?: Record<string, string[]>;
  /** NALOGA-92: poti, ki jih je bralno orodje v tej nalogi vrnilo samo delno; zapis cele datoteke iz njih vrata zavrnejo. */
  odrezanaBranja?: string[];
  /** NALOGA-92: velikost in vrstice datoteke ob prvem prepisu v tej nalogi (postopno krajsanje se primerja z njim). */
  izhodiscaPrepisov?: Record<string, { velikost: number; vrstic: number; sha256: string }>;
  /** Naloga 53: vprasanje za primer vhod -> izhod (caka = vprasano, brez odgovora; dan = odgovor je v zgodovini). */
  primer?: "caka" | "dan";
  /** Lina 0.2.26: ena potrditev lastnika (s telefona ali racunalnika) velja za vse nadaljnje varne korake te naloge. */
  enojnaPotrditev?: boolean;
  odobrenaNaloga?: boolean;
  /** Lastnik 9. 12. 2026: lastnik je potrdil listino (načrt) s klikom ali v pogovoru - to je ena potrditev za varne korake; omrežje vpraša vedno. */
  odobrenNacrt?: boolean;
  /** Slepi pregled 0.2.44: kljuci klicev (orodja z kljucEnojne), ki jih je lastnik videl in potrdil v tej nalogi (najvec 50). */
  potrjeniKljuci?: string[];
  /** Seje zunanje kode iz ZIP-a, ki jih je odprla TA naloga (izid odpri_zunanjo_kodo; najvec 20): samo njihova kopija se popravlja brez vprasanja. */
  sejeZipa?: string[];
  okuzeno: boolean;
  /**
   * Vitki nacin (ideja NowAIKit »lean mode»): orodja zunaj jedra, ki jih je model v tej nalogi nalozil (vrstni red nalaganja; podpisano s
   * stanjem). Brez polja = naloga brez vitkega nacina (starejse stanje ali izklop v nastavitvah): model dobi vsa orodja.
   */
  nalozenaOrodja?: string[];
  /** Naloga 12 #3: stanje iz izdaje pred podpisom (selitev ob nadgradnji): samo branje, vsebina ni preverjena. */
  nepreverjeno?: boolean;
  /** Naloga 12 #2: monotona verzija (podpisana); starejsa od znane (pomnilnik, indeks.json) = vrnjeno stanje. Brez polja = 0. */
  verzija?: number;
  ucenje: boolean;
  enoteUcenja: string[];
  cilja: StanjeCilja;
  samopregledov: number;
  /** T-11: zadnja veljavna izjava delavca (zakljuci_nalogo); vsak poznejsi klic orodja, popravek ali nov krog jo pobrise. */
  izjava?: IzjavaDelavca;
  /** Naloga 44 (tocka 14): stevilo samodejnih nadaljevanj po izteku meje kroga (privzeto 0; najvec NAJVEC_KROGOV, pri nalogi projekta brez stropa). */
  krogi?: number;
  /** Naloga projekta, katerega listino in okvirno oceno je lastnik potrdil s klikom: krogov ni omejeno število, lastnik je ob vsakem obveščen. */
  brezStropa?: boolean;
  /** Naloga s telefona: naprava in id zahteve (oboje iz podpisane zahteve), da se telefon po ponovnem zagonu Line znova priklopi. */
  izvor?: { naprava: string; zahteva: string };
  /** Prosti prostor (MB) ob zadnjem vprašanju o disku; znova vpraša, ko pade pod polovico te vrednosti; ko je prostora spet dovolj, se pobriše. */
  diskVprasanMb?: number;
  gesloObZacetku: boolean;
  delovalo: string[];
  ni: string[];
  /** Naloga 19: skupni cas izvedbe po orodju (ms) za izkusnjo; brez polja (starejsa stanja) = 0. */
  casiOrodij?: Record<string, number>;
  zacetek: string;
  posodobljeno: string;
};

/** Pot je v mapi `koren`, njen najgloblji obstoječi del pa ni povezava (ne vodi drugam). */
async function pravaPotV(koren: string, pot: string): Promise<boolean> {
  let obstoji = pot;
  while (!(await lstat(obstoji).catch(() => null))) obstoji = path.dirname(obstoji);
  return (await realpath(obstoji)) === obstoji && (obstoji + path.sep).startsWith(koren + path.sep);
}

/** Uspeli in neuspeli izidi orodij s klicem, ki jih je sprožil (pri ponovljenem id velja zadnji klic pred izidom). */
function izidiSKlici(s: StanjeNaloge): Array<{ klic: KlicOrodja; izid: Extract<SporociloOrodja, { vloga: "orodje" }> }> {
  const klici = new Map<string, KlicOrodja>();
  return s.sporocila.flatMap((x) => {
    if (x.vloga === "asistent") for (const c of x.klici ?? []) klici.set(c.id, c);
    const klic = x.vloga === "orodje" ? klici.get(x.id) : undefined;
    return x.vloga === "orodje" && klic?.ime === x.ime ? [{ klic, izid: x }] : [];
  });
}

/** Orodja, ki v sveži mapi naloge delajo samo z Lininimi datotekami; vrednost je argument s potjo. */
const KORAKI_LASTNE_MAPE: ReadonlyMap<string, string> = new Map([["zapisi_datoteko", "pot"], ["dodaj_na_konec", "pot"], ["uredi_kodo", "pot"], ["preberi_datoteko", "pot"], ["seznam_mape", "pot"], ["isci_v_kodi", "mapa"], ["zazeni_preizkuse", "mapa"]]);

/**
 * 0.2.64: korak v mapi ~/Lina-naloge/<ime>, ki jo je Lina ustvarila za ta projekt (null = ni tak). Vrne izide prejšnjih korakov v ISTI mapi:
 * zanj niso tuje besedilo (piše in v peskovniku preizkuša lastno kodo), za vsak korak drugam pa ostanejo nezaupani. Splet in dokumenti vprašajo tudi tu.
 */
async function izidiLastneMape(root: string, s: StanjeNaloge, k: KlicOrodja): Promise<ReadonlySet<SporociloOrodja> | null> {
  if (!s.projekt || !KORAKI_LASTNE_MAPE.has(k.ime)) return null;
  const p = await (await import("./projekt.server.ts")).preberiProjekt(root, s.projekt);
  const mapa = p?.svezaMapa === true ? p.delovnaMapa : null;
  if (!mapa || path.dirname(mapa) !== path.join(await realpath(homedir()), "Lina-naloge")) return null;
  const lasten = async (x: KlicOrodja) => {
    const pot = x.argumenti[KORAKI_LASTNE_MAPE.get(x.ime) ?? ""];
    return typeof pot === "string" && path.isAbsolute(pot) && (await pravaPotV(mapa, path.resolve(pot)));
  };
  if (!(await lasten(k))) return null;
  const izidi = new Set<SporociloOrodja>();
  for (const { klic, izid } of izidiSKlici(s)) if (await lasten(klic)) izidi.add(izid);
  return izidi;
}

/**
 * Zapis v delovno kopijo ZIP-a, ki ga je lastnik pripel TEJ nalogi: cilj naloge (podpisana zahteva, model ga ne spremeni) imenuje
 * prejeto datoteko, kopijo je odprla ta naloga (s.sejeZipa), zapis seje (info.json, zunaj dosega orodij) pa potrdi, da je seja iz nje. Povezave (symlink) ne stejejo.
 */
async function vKopijiPriponke(root: string, s: StanjeNaloge, k: KlicOrodja): Promise<boolean> {
  const pot = k.argumenti.pot;
  if (!["uredi_kodo", "zapisi_datoteko", "dodaj_na_konec"].includes(k.ime) || typeof pot !== "string" || path.resolve(pot) !== pot) return false;
  const { MAPA_ZUNANJE_KODE } = await import("./zunanja-koda.server.ts");
  const { MAPA_PREJETIH_DATOTEK } = await import("./prejete-datoteke.server.ts");
  const koren = await realpath(root);
  const deli = path.relative(path.join(koren, MAPA_ZUNANJE_KODE), pot).split(path.sep);
  if (deli.length < 3 || !s.sejeZipa?.includes(deli[0]!) || deli[1] !== "delo") return false;
  const seja = path.join(koren, MAPA_ZUNANJE_KODE, deli[0]!);
  if (!(await pravaPotV(path.join(seja, "delo"), pot))) return false;
  const info = JSON.parse(await readFile(path.join(seja, "info.json"), "utf8")) as { vir?: unknown; izvirnaPot?: unknown };
  if (info.vir !== "zip" || typeof info.izvirnaPot !== "string") return false;
  return path.dirname(info.izvirnaPot) === path.join(koren, MAPA_PREJETIH_DATOTEK) && s.cilj.includes(path.basename(info.izvirnaPot));
}

/**
 * N7/P1 (0.2.64): datoteka, ki jo je lastnik pripel TEJ nalogi (njeno ime je v cilju, ki ga model ne spremeni), gre programu na Lininem
 * zaslonu brez vprasanja, samo za branje. Povezava ali mapa ne steje; pot in vrsto znova preveri peskovnik-zaslona.server.ts.
 */
async function jePriponkaZaZaslon(root: string, s: StanjeNaloge, k: KlicOrodja): Promise<boolean> {
  const { pot, obseg } = k.argumenti;
  if (k.ime !== "dovoli_datoteko_na_zaslonu" || obseg !== "branje" || typeof pot !== "string" || path.resolve(pot) !== pot || !s.cilj.includes(path.basename(pot))) return false;
  const { MAPA_PREJETIH_DATOTEK } = await import("./prejete-datoteke.server.ts");
  return path.dirname(pot) === path.join(await realpath(root), MAPA_PREJETIH_DATOTEK) && (await lstat(pot)).isFile();
}

/** Predpona klica, s katerim Lina sama vpraša lastnika zaradi premalo prostora na disku. */
const PREDPONA_VPRASANJA_DISKA = "d-";
const veljavenIzvor = (v: unknown): v is { naprava: string; zahteva: string } => {
  const o = v as { naprava?: unknown; zahteva?: unknown } | null;
  return !!o && typeof o === "object" && typeof o.naprava === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(o.naprava) && typeof o.zahteva === "string" && /^[A-Za-z0-9_-]{22,64}$/.test(o.zahteva);
};
/** Odgovor na vprašanje o disku nadaljuje samo, če je VSAKA beseda pritrdilna (»Da, ustavi« in »ok, ampak ...« ustavita; ustavitev je popravljiva stran). */
const PRITRDILNE = new Set(["da", "ja", "nadaljuj", "yes", "ok", "continue"]);
export function jePritrdilno(besedilo: string): boolean {
  const besede = besedilo.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  return besede.length > 0 && besede.every((b) => PRITRDILNE.has(b));
}

export type KlicModela = (sporocila: SporociloOrodja[], orodja: DefinicijaOrodja[], moznosti: MoznostiOrodij) => Promise<RezultatOrodij>;

export type OdvisnostiOrkestratorja = {
  /** Z2 0.2.44: zapora spanja med tekoco nalogo (preizkusi podajo svojo; privzeto zaporaProcesa prek lupine). */
  zaporaSpanja?: ZaporaSpanja;
  /** Po koncu naloge s projektom (zapis naloge je že končen): samodejna odprava zastoja. Preizkusi je ne podajo. */
  obKoncuProjekta?: (projektId: string) => void;
  /** Naloga projekta je dosegla okvirno oceno in teče naprej: obvestilo lastniku (kaj je narejeno, nova ocena). */
  obMejiProjekta?: (projektId: string, d: { meja: string; koraki: number; zetoni: number; minut: number; seMinut: number; seZetonov: number }) => void;
  /** Prosti prostor (MB) na disku delovne mape naloge; null = ni mogoče izmeriti (ne vpraša). Privzeto statfs. */
  prostoMb?: (s: StanjeNaloge) => Promise<number | null>;
  /** Klic modela z orodji; privzeto Linin ponudnik za pogovor (pogovorBrain) prek callProviderZOrodji. */
  klicModela?: KlicModela;
  /** Samopregled proti cilju; privzeto oceniZModelom (cilj-naloge.server.ts). null = brez samopregleda. */
  oceni?: Oceni | null;
  /** Ucenje; undefined = izberiUcenje (ucenje-lh ali samoucenje), null = brez ucenja. */
  ucenje?: UcenjeVmesnik | null;
  /** Dodatna orodja (F2: datoteke, peskovnik). */
  orodja?: OrodjeOrkestratorja[];
  /** Vitki nacin: imena orodij jedra (ostala model nalozi s poisci_orodja). Brez polja = vsa orodja ob vsakem klicu (preizkusi). */
  jedroOrodij?: ReadonlyArray<string>;
  /** Predlog naloge pomocniku (privzeto predlagajClaudeNalogo: lastnik potrdi v zavihku Racunalnik). */
  predlagajPomocniku?: (mapa: string, besedilo: string, agent: string) => Promise<{ id: string } | null>;
  /** Stanje in porocilo naloge pomocnika (privzeto izidNalogePomocnika). */
  izidPomocnika?: (id: string) => Promise<{ koncano: boolean; stanje: string; porocilo: string | null } | null>;
  /** Ali je bilo geslo lastnika ob nastanku naloge (privzeto ownerExists). */
  imaGeslo?: () => Promise<boolean>;
  rokVprasanjaMs?: number;
  /** Premor pred ponovitvijo koraka (preizkusi podajo svojega, da ne cakajo pravih sekund). */
  premor?: (ms: number, signal: AbortSignal) => Promise<void>;
  zdaj?: () => number;
  /** Naloga 40: konec naloge sprosti Lina-Kernel (privzeto sprostiKernelNaloge); true = Kernel je bil zdaj ugasnjen. */
  sprostiKernel?: (nalogaId: string) => Promise<boolean>;
  /** Naloga 44 (tocka 5): razlog, zakaj naloga se ni narejena (sprememba v delovni kopiji brez uspelega preizkusa); privzeto razvojni-tok. */
  razlogKonca?: (nalogaId: string) => Promise<string | null>;
  /** Naloga 53: drevo Linine delovne kopije za mapo zazeni_preizkuse (null = mapa ni kopija); privzeto razvojni-tok. */
  drevoPreizkusa?: (mapa: string) => Promise<string | null>;
};

export class OrkestratorNapaka extends Error {
  readonly koda: "izklopljeno" | "ni-naloge" | "oblika" | "polno" | "faza" | "geslo";
  constructor(koda: OrkestratorNapaka["koda"]) {
    super(koda);
    this.koda = koda;
    this.name = "OrkestratorNapaka";
  }
}

// --- nastavitve (stikalo privzeto vklopljeno: lastnikova ideja) -----------------------------------------------------

export type NastavitveOrkestratorja = {
  vklopljen?: boolean;
  mozganiProgramiranja?: "gemini" | "vertex" | "openrouter" | "omniroute" | "nvidia" | "openai" | "grok" | "custom";
  /** Naloga 53 (lastnikova ideja, privzeto vklopljeno): pri programiranju najprej preizkus, ki pade, nato koda. */
  najprejPreizkus?: boolean;
  /** Naloga 53 (privzeto vklopljeno): programerska naloga brez primera - Lina enkrat vprasa za primer vhod -> izhod. */
  primerVhodIzhod?: boolean;
  /** Antigravity Turbo nacin: nenevarni koraki pisanja/preizkusov/ukazov tecejo samodejno brez vmesnih klikov potrditve. */
  turbo?: boolean;
  /**
   * Lastnik 19. 12. 2026: »čas in uporaba naročnine nista omejeni in Lina izvede celotno nalogo sama, ko jo uporabnik potrdi«. Privzeto izklopljeno.
   * Nova naloga dobi brezStropa (krogi brez meje časa in žetonov, do varovala NAJVEC_KROGOV_BREZ_STROPA); svetovalci brez roka posveta in števca
   * vprašanj. »Ustavi«, potrditve nevarnih dejanj, zasebno samo lokalno in dnevna meja plačljivih modelov (denar) ostanejo.
   */
  brezOmejitve?: boolean;
  /** Tocka 15 (privzeto vklopljeno): vrstica merilca (korak, kontekst, poraba, cas) po vsakem obratu v tem, kar model vidi. */
  merilec?: boolean;
  /** Vitki nacin (privzeto vklopljeno): modelu gre jedro orodij, ostala nalozi s poisci_orodja. Velja za nove naloge. */
  vitkaOrodja?: boolean;
  /** F5 (privzeto vklopljeno): preprost korak na zaslonu gre hitremu modelu (hitri-korak.ts); izklop samo z izrecnim false. */
  hitriKoraki?: boolean;
};

/** Naloga 53: stikala pravil programiranja (privzeto vklopljena; izklop samo z izrecnim false). */
export type PraviloProgramiranja = "najprejPreizkus" | "primerVhodIzhod" | "hitriKoraki";
const PRAVILA_PROGRAMIRANJA: ReadonlySet<string> = new Set<PraviloProgramiranja>(["najprejPreizkus", "primerVhodIzhod", "hitriKoraki"]);

export async function nastaviPraviloProgramiranja(pravilo: unknown, vklop: unknown, dir?: string): Promise<boolean> {
  if (typeof pravilo !== "string" || !PRAVILA_PROGRAMIRANJA.has(pravilo) || typeof vklop !== "boolean") throw new OrkestratorNapaka("oblika");
  const root = resolveDataDir(dir);
  // D9: branje in zapis pod istim zaklepom kot Turbo in vklop (sicer vzporedni zapis povozi drugo stikalo)
  await serializirajNastavitve(root, async () => {
    const obstojece = (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null)) ?? {};
    await writeJson(root, NASTAVITVE_ORKESTRATORJA, { ...obstojece, [pravilo]: vklop });
  });
  return vklop;
}

export async function jeOrkestratorVklopljen(dir?: string): Promise<boolean> {
  const n = await readJsonFile<NastavitveOrkestratorja>(resolveDataDir(dir), NASTAVITVE_ORKESTRATORJA).catch(() => null);
  return n?.vklopljen !== false;
}

/** NALOGA-85 (slepi pregled #2): ustavljena naloga se po odobritvi ne nadaljuje sama - besedilo to pove. */
export const USTAVLJENO_DNEVNA_MEJA =
  "Ustavljeno: dosežena je dnevna meja porabe plačljivih modelov (nov klic modela ni bil poslan). Če želite nadaljevati, v Porabi kliknite »Da, nadaljuj danes« in nalogo zaženite znova.";

const verigaNastavitev = new Map<string, Promise<unknown>>();
function serializirajNastavitve<T>(root: string, fn: () => Promise<T>): Promise<T> {
  const prejsnji = verigaNastavitev.get(root) ?? Promise.resolve();
  const naslednji = prejsnji.catch(() => undefined).then(fn);
  verigaNastavitev.set(root, naslednji);
  return naslednji;
}

export async function nastaviOrkestrator(vklopljen: boolean, dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  return serializirajNastavitve(root, async () => {
    const obstojece = (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null)) ?? {};
    await writeJson(root, NASTAVITVE_ORKESTRATORJA, { ...obstojece, vklopljen: vklopljen === true });
    return vklopljen === true;
  });
}

export async function jeTurboVklopljen(dir?: string): Promise<boolean> {
  const n = await readJsonFile<NastavitveOrkestratorja>(resolveDataDir(dir), NASTAVITVE_ORKESTRATORJA).catch(() => null);
  return n?.turbo === true;
}

export async function jeBrezOmejitev(dir?: string): Promise<boolean> {
  const n = await readJsonFile<NastavitveOrkestratorja>(resolveDataDir(dir), NASTAVITVE_ORKESTRATORJA).catch(() => null);
  return n?.brezOmejitve === true;
}

/** Vklop »brez omejitve« vklopi tudi Turbo (nenevarni koraki brez vmesnih potrditev); izklop Turba ne spremeni. */
export async function nastaviBrezOmejitev(vklop: boolean, dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  return serializirajNastavitve(root, async () => {
    const obstojece = (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null)) ?? {};
    await writeJson(root, NASTAVITVE_ORKESTRATORJA, { ...obstojece, brezOmejitve: vklop === true, ...(vklop === true ? { turbo: true } : {}) });
    return vklop === true;
  });
}

export async function nastaviTurbo(vklop: boolean, dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  return serializirajNastavitve(root, async () => {
    const obstojece = (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null)) ?? {};
    await writeJson(root, NASTAVITVE_ORKESTRATORJA, { ...obstojece, turbo: vklop === true });
    return vklop === true;
  });
}

/**
 * Tocka 15: vrstica merilca na konec ZADNJEGA sporocila, ki ga model vidi (izid orodja ali besedilo uporabnika): predpona zgodovine
 * ostane enaka (predpomnjenje), sistemsko navodilo in definicije orodij se ne spremenijo, zgodovina naloge (s.sporocila) je brez nje.
 */
function zMerilcem(vhod: SporociloOrodja[], vrstica: string): SporociloOrodja[] {
  const zadnji = vhod.at(-1);
  if (!zadnji || zadnji.vloga === "asistent") return vhod;
  const dodan: SporociloOrodja = zadnji.vloga === "orodje"
    ? { ...zadnji, rezultat: typeof zadnji.rezultat === "string" ? `${zadnji.rezultat}\n\n${vrstica}` : { ...zadnji.rezultat, merilec: vrstica } }
    : { ...zadnji, besedilo: `${zadnji.besedilo}\n\n${vrstica}` };
  return [...vhod.slice(0, -1), dodan];
}

/** Tocka 15: stikalo merilca (privzeto vklopljeno; izklop samo z izrecnim false). */
export async function nastaviMerilec(vklop: boolean, dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  return serializirajNastavitve(root, async () => {
    const obstojece = (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null)) ?? {};
    await writeJson(root, NASTAVITVE_ORKESTRATORJA, { ...obstojece, merilec: vklop === true });
    return vklop === true;
  });
}

/** Ob zagonu prave Line (zagon.server.ts): ce lastnik nacina Turbo se ni izrecno nastavil, ga privzeto vklopi. Napake branja (razen ENOENT) se ne prepisejo. */
export async function zagonPrivzetoTurbo(dir?: string): Promise<void> {
  const root = resolveDataDir(dir);
  await serializirajNastavitve(root, async () => {
    let obstojece: NastavitveOrkestratorja;
    try {
      const prebrano = await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA);
      obstojece = prebrano ?? {};
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        obstojece = {};
      } else {
        throw err;
      }
    }
    if (obstojece.turbo === undefined) {
      await writeJson(root, NASTAVITVE_ORKESTRATORJA, { ...obstojece, turbo: true });
    }
  });
}

export async function preberiNastavitveOrkestratorja(dir?: string): Promise<NastavitveOrkestratorja> {
  const root = resolveDataDir(dir);
  const n = await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null);
  return {
    vklopljen: n?.vklopljen !== false,
    mozganiProgramiranja: (n?.mozganiProgramiranja && DOVOLJENI_MOZGANI_PROGRAMIRANJA.has(n.mozganiProgramiranja))
      ? n.mozganiProgramiranja
      : undefined,
    najprejPreizkus: n?.najprejPreizkus !== false,
    primerVhodIzhod: n?.primerVhodIzhod !== false,
  };
}

export async function nastaviMozganeProgramiranja(
  mozgani: "gemini" | "vertex" | "openrouter" | "omniroute" | "nvidia" | "openai" | "grok" | "custom",
  dir?: string,
): Promise<void> {
  const root = resolveDataDir(dir);
  await serializirajNastavitve(root, async () => {
    const obstojece = (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null)) ?? {};
    await writeJson(root, NASTAVITVE_ORKESTRATORJA, { ...obstojece, mozganiProgramiranja: mozgani });
  });
}

// --- privzete odvisnosti --------------------------------------------------------------------------------------------

// S7 (c), lastnik 14. 12. 2026: lasten strežnik (custom) je dovoljen, sicer zasebno pravilo ustavi nalogo po prvem branju datoteke
export const DOVOLJENI_MOZGANI_PROGRAMIRANJA = new Set(["gemini", "vertex", "openrouter", "omniroute", "nvidia", "openai", "grok", "custom"]);

/** NALOGA-57: naloga, za katero je klic (prednost naucenih mozganov) in povratni klic z mozgani, ki so odgovorili (ponudnik|model). */
type UcenjeKlica = { naloga: string; tip: string; naMozgane: (id: string) => void };

/**
 * S7 »vprasaj«: kljuc privolitve naloge orkestratorja za enega ponudnika (privolitev ene naloge ne velja za drugo, privolitev za
 * ponudnika, ki ga je vprasanje imenovalo, ne velja za drugega: ce gre klic drugam, ovoj vprasa znova z novim imenom).
 */
export const nalogaPrivolitve = (id: string, ponudnik: string) => `orkestrator:${id}:${ponudnik}`;
/** S7 »vprasaj«: id cakanja na privolitev (ustvari ga samo streznik; oznaka je cakanje.zasebno v podpisanem stanju, ne ta predpona). */
const PREDPONA_PRIVOLITVE = "zp-";

async function privzetiKlicModela(dir: string, uc?: UcenjeKlica, nalogaId?: string): Promise<KlicModela> {
  const { pogovorBrain, activeBrain, kandidatiAsistentke } = await import("./keys.server.ts");
  const { jeBrezplacenModel } = await import("./types.ts");
  const { callProviderZOrodji: klicPonudnika, openaiBrezOrodij } = await import("./providers.ts");
  const { klicZNadomestnim, nacrtMozganov, nastavitveIzbire, zasebnoBlokiraOblak } = await import("./izbira-mozganov.server.ts");
  // S7: ko je v nalogo vstopil izid orodja (prebrana datoteka, splet, naprava; kot imaPodatke, a brez izidov z oznako brezPodatkov - imaPodatke jih steje in ostane strozji za potrditve orodij), ob zasebnem pravilu ne gre oblaku - na vseh poteh spodaj
  const naloga = (ponudnik: string) => nalogaId ? nalogaPrivolitve(nalogaId, ponudnik) : undefined;
  const callProviderZOrodji: typeof klicPonudnika = async (m, sporocila, ...ostalo) => {
    // izid z oznako brezPodatkov (»Orodje X ne obstaja«, »Napacni argumenti« iz sheme; sestavi ga Lina ob nastanku) ni prebran podatek
    if (!(sporocila.some((x) => { const ime = x.vloga === "orodje" && !x.odlozeno && !x.brezPodatkov ? x.ime : x.vloga === "uporabnik" ? x.izid?.ime : undefined; return !!ime && ime !== "porocaj_vmesno" && ime !== "vprasaj_lastnika" && ime !== IME_ISKANJA_ORODIJ; }) && (await zasebnoBlokiraOblak(dir, m.provider, naloga(m.provider))))) return klicPonudnika(m, sporocila, ...ostalo);
    const zv = await import("./zasebno-varovala.server.ts");
    // S7 »vprasaj«: naloga ima lastnika, ki ga lahko vprasamo - vprasanje s predogledom (kaj, kam) sestavi streznik, ne model
    if (nalogaId && (await zv.nacinZasebnega(dir)) === "vprasaj") {
      const { IME_PONUDNIKA } = await import("./types.ts");
      const kam = `${(IME_PONUDNIKA as Record<string, string>)[m.provider] ?? m.provider} ${m.model}`;
      return { ok: false, brezOmrezja: true, vzrok: "zasebno-vprasaj", ponudnik: m.provider, sporocilo: `Naloga je prebrala podatke (izidi orodij: datoteke, splet ali naprava). Smem jih poslati ponudniku ${kam} v oblaku? Privolitev velja samo za to nalogo (največ 12 ur), ne za vedno.` };
    }
    return { ok: false, sporocilo: await zv.razlogZasebno(dir, "prebranih podatkov naloge"), brezOmrezja: true };
  };
  const { nadomestki } = await import("./izbira-mozganov.ts");
  // NALOGA-42: model, ki je odgovoril na prvi obrat, velja do konca teka (podpisi Gemini in id-ji klicev orodij so vezani na ponudnika)
  type M = Parameters<typeof callProviderZOrodji>[0];
  type R = Awaited<ReturnType<typeof callProviderZOrodji>>;
  let pripet: M | null = null;
  // Slab klic, ki ga je zamenjal drug model, je placan odgovor: njegova poraba gre z izidom koraka v porabo naloge (vrnjeni izid ne, steje ga orkestrator).
  const zZavrzenimi = (izid: R, slabi: Iterable<R>): R => {
    const zavrzeno = [...slabi].filter((r) => r !== izid).map((r) => (r.ok ? r.usage : null));
    return zavrzeno.length ? { ...izid, zavrzeno } : izid;
  };
  let brezSvetovalca = false;
  const glavniModel: KlicModela = async (sporocila, orodja, moznosti) => {
    const root = resolveDataDir(dir);
    const n = await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null);
    // brez lokalnega modela nalogo vodi označeni svetovalec; če ne odgovori že v prvem obratu, velja dosedanja izbira.
    // Lastnik 19. 12. 2026 (»Da«): izrecno izbran model za programiranje ima prednost pred svetovalcem.
    if (!pripet && !brezSvetovalca && !n?.mozganiProgramiranja) {
      const vodja = await (await import("./svetovalec-vodja.server.ts")).vodjaSvetovalec(dir);
      if (vodja) {
        const r = await vodja.zOrodji(sporocila, orodja, moznosti);
        if (r.ok || sporocila.some((s) => s.vloga === "asistent")) return r;
      }
      brezSvetovalca = true;
    }
    // S7 (c): ob zasebnem pravilu in razpolozljivem lokalnem modelu izrecna izbira oblaka ne velja (pravilo ima prednost)
    const izbrani = n?.mozganiProgramiranja && n.mozganiProgramiranja !== "custom" && (await zasebnoBlokiraOblak(dir, n.mozganiProgramiranja, naloga(n.mozganiProgramiranja)))
      && (await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true, zasebno: true }).catch(() => null))?.red.length
      ? undefined
      : n?.mozganiProgramiranja;
    // naloga 41: callProviderZOrodji nima izhodnega filtra - skrivnosti zakrijemo pred VSAKO potjo v oblak (tudi samodejni nacrt)
    const zakrito = zakrijZaModel(sporocila);
    // Brez izrecne izbire za programiranje: najmocnejsi dovoljeni po zahtevnosti (zahtevno), brezplacni nikoli; nadomestek samo v prvem obratu.
    if (!izbrani) {
      if (pripet) return callProviderZOrodji(pripet, zakrito, orodja, { ...moznosti, vsebinaKlica: false });
      const nacrt0 = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true, zasebno: true }).catch(() => null);
      // model, ki orodij ne podpira (openaiBrezOrodij), bi nalogo koncal, ceprav je na voljo drug ponudnik: v nacrtu ga ni.
      // Ce je bil prvi, ostanejo samo enako mocni ali mocnejsi (nikoli tiho sibkejsi); ce ne ostane nihce, jasna napaka prvega
      // (brez omrezja) namesto stare poti spodaj, ki bi lahko poklicala brezplacen model pogovora.
      const brez = (m: M) => orodja.length > 0 && openaiBrezOrodij(m.provider, m.model);
      const prvi0 = nacrt0?.red[0];
      const { oceniModel } = await import("./izbira-mozganov.ts");
      const najmanj = prvi0 && brez(prvi0) ? oceniModel(prvi0.provider, prvi0.model).moc : 0;
      const nacrt = nacrt0 && { ...nacrt0, red: nacrt0.red.filter((m) => !brez(m) && oceniModel(m.provider, m.model).moc >= najmanj) };
      if (prvi0 && !nacrt!.red.length) return callProviderZOrodji(prvi0, zakrito, orodja, { ...moznosti, vsebinaKlica: false });
      if (nacrt && nacrt.red.length) {
        // NALOGA-57: nauceno samo preuredi ze filtriran red (nikoli pod najmanjso mocjo, nikoli mimo lastnikove izbire stopnje).
        // Ob nadaljevanju (po ponovnem zagonu ni pripetega modela) isti deterministicni nacrt vescin kot na prvem obratu, brez lokalnega
        // modela, ki se med tem lahko spremeni (slepi pregled 57, krog 1 #5 in krog 2 #1).
        const nadaljevanje = sporocila.some((s) => s.vloga === "asistent");
        if (uc) {
          const { prednostMozganov, oznaciUporabo } = await import("./ucenje-izkusenj.server.ts");
          const { preurediMozgane } = await import("./izkusnje-model.ts");
          const p: { prednost?: string; id?: string; model: import("./izkusnje-model.ts").LokalniModel | null } = await prednostMozganov(dir, uc.naloga, uc.tip).catch(() => ({ model: null }));
          const lastnikIzbral = !!(await nastavitveIzbire(dir).catch(() => ({ prvi: {} as Record<string, string> }))).prvi[nacrt.stopnja];
          nacrt.red = preurediMozgane(nacrt.red, { stopnja: nacrt.stopnja, tip: uc.tip, lastnikIzbral, prednost: p.prednost, model: nadaljevanje ? null : p.model });
          if (p.id && p.prednost === `${nacrt.red[0]!.provider}|${nacrt.red[0]!.model}`) oznaciUporabo(dir, uc.naloga, p.id);
        }
        const klic = (m: M) => callProviderZOrodji(m, zakrito, orodja, { ...moznosti, vsebinaKlica: false });
        if (nadaljevanje) {
          pripet = nacrt.red[0]!;
          uc?.naMozgane(`${pripet.provider}|${pripet.model}`);
          return klic(pripet);
        }
        // Neveljaven klic orodja v prvem obratu je zgresen poskus (za dnevnik izbire napaka, ne uspeh): poskusi se naslednji enako mocan
        // ali mocnejsi model (nikoli tiho sibkejsi). Sele ko nihce ne odgovori veljavno, se vrne slab klic prvega takega modela, da
        // orkestrator prosi za ponovitev (model je dosegljiv).
        const slabi = new Map<M, R>();
        const klicani = new Set<M>();
        const klicBrezSlabih = async (m: M): Promise<R> => {
          klicani.add(m);
          const r = await klic(m);
          if (!r.ok || r.razlogKonca !== "neveljaven-klic") return r;
          slabi.set(m, r);
          return { ok: false, sporocilo: "Model je poslal neveljaven klic orodja." };
        };
        const dnevnaMeja = (r: { ok: boolean; vzrok?: string }) => !r.ok && r.vzrok === "meja-porabe";
        // tocka 10 (CodeRabbit): ce je bil lastnikov prvi izlocen (brez orodij), velja pravilo moci po njem, ne po prvem preostalem
        const mocOsnove = prvi0 && brez(prvi0) ? najmanj : undefined;
        let izid = await klicZNadomestnim(nacrt, klicBrezSlabih, "agent", undefined, mocOsnove);
        // Po slabem klicu: se neklicani nadomestki, merjeni po moci PRVEGA v nacrtu. Veriga meri moc po prvem v podanem redu, zato po 5xx
        // mocnejsega nadomestka sama ne poskusi modela, ki je enako mocan kot prvi. Krog, ki ne klice nikogar novega, konca zanko.
        while (!izid.rezultat.ok && slabi.size && !dnevnaMeja(izid.rezultat)) {
          const red = (mocOsnove === undefined ? nadomestki(nacrt.red) : nacrt.red.slice(1).filter((m) => oceniModel(m.provider, m.model).moc >= mocOsnove)).filter((m) => !klicani.has(m));
          const prej = klicani.size;
          if (!red.length) break;
          // pravilo moci po PRVEM v nacrtu tudi v verigi (sicer po 5xx mocnejsega C ostane za nov krog in B dobi odlog, 14. 12. 2026)
          izid = await klicZNadomestnim({ ...nacrt, red }, klicBrezSlabih, "agent", undefined, mocOsnove ?? oceniModel(nacrt.red[0]!.provider, nacrt.red[0]!.model).moc);
          if (klicani.size === prej) break;
        }
        const [prviSlab] = slabi;
        if (!izid.rezultat.ok && prviSlab && !dnevnaMeja(izid.rezultat)) izid = { ...izid, rezultat: prviSlab[1], izbran: prviSlab[0] };
        if (izid.rezultat.ok) {
          pripet = izid.izbran;
          uc?.naMozgane(`${pripet.provider}|${pripet.model}`);
        }
        return zZavrzenimi(izid.rezultat, slabi.values());
      }
    }

    let brain = null;
    const pBrain = await pogovorBrain(dir);

    // Če je izrecno izbran določen ponudnik za programiranje
    if (izbrani && DOVOLJENI_MOZGANI_PROGRAMIRANJA.has(izbrani)) {
      // Prednost: model pogovora, nato model klicev, nato prvi shranjen placljiv model izbranega ponudnika (npr. kljuc samo za
      // asistentko: NVIDIA, OpenRouter). S6 (b): ob klicu z orodji se model, ki orodij ne podpira (openaiBrezOrodij), preskoci, ce ima
      // ponudnik shranjen drug model; sicer ostane in klic vrne jasno napako brez omrezja.
      // shortcut: prvi primeren, ne najmocnejsi; ce lastnik hrani vec modelov, razvrsti po oceniModel.
      const zOrodji = (k: { provider: string; model: string }) => !(orodja.length > 0 && openaiBrezOrodij(k.provider, k.model));
      brain = pBrain && pBrain.provider === izbrani ? pBrain : null;
      if (!brain || !zOrodji(brain)) {
        const aBrain = await activeBrain(dir);
        const shranjeni = (await kandidatiAsistentke(dir)).kandidati.filter((k) => k.provider === izbrani && !jeBrezplacenModel(k.model));
        const izbranega = [...(brain ? [brain] : []), ...(aBrain && aBrain.provider === izbrani ? [aBrain] : []), ...shranjeni];
        brain = izbranega.find(zOrodji) ?? izbranega[0] ?? null;
      }
    }

    // Privzeto (samo če ponudnik za programiranje ni bil izrecno izbran): če možgani pogovora spadajo med dovoljene
    if (!izbrani && pBrain && DOVOLJENI_MOZGANI_PROGRAMIRANJA.has(pBrain.provider)) {
      brain = pBrain;
    }

    if (!brain) {
      return {
        ok: false,
        sporocilo: "Za programiranje izberite primerne možgane (Gemini, OpenRouter, OmniRoute, NVIDIA, OpenAI, Grok ali Lasten strežnik) v Nastavitvah.",
        brezOmrezja: true,
      };
    }
    if (pripet) return callProviderZOrodji(pripet, zakrito, orodja, { ...moznosti, vsebinaKlica: false });
    const nadaljevanje = sporocila.some((s) => s.vloga === "asistent");
    // Ob rucno izbranem ponudniku (npr. OmniRoute 503) orkestrator v prvem obratu samodejno preklopi na naslednji delujoc
    // dovoljeni ponudnik iz verige asistentke (npr. Vertex/Gemini ali OpenRouter), namesto da takoj pade na prvem 503.
    // S6: po ponovnem zagonu (nadaljevanje brez pripetega modela) bi rocno izbran model pogovora, ki orodij ne podpira, vrnil napako
    // v vsakem obratu; tedaj velja ista izbira kandidatov kot v prvem obratu (model brez orodij odpade brez omrezja).
    const brainBrezOrodij = orodja.length > 0 && openaiBrezOrodij(brain.provider, brain.model);
    if (!izbrani && (!nadaljevanje || brainBrezOrodij)) {
      const { verigaAsistentke } = await import("./preklop-ponudnikov.server.ts");
      const { oceniModel } = await import("./izbira-mozganov.ts");
      const vsi = await verigaAsistentke(dir, brain, { zaupno: true }).catch(() => [brain]);
      // lastnikov model brez orodij odpade, nadomesti ga samo enako mocan ali mocnejsi (nikoli tiho sibkejsi, kot samodejni nacrt)
      const najmanj = brainBrezOrodij ? oceniModel(brain.provider, brain.model).moc : -Infinity;
      const kandidati = [brain, ...vsi.filter((k) => (k.provider !== brain.provider || k.model !== brain.model) && oceniModel(k.provider, k.model).moc >= najmanj)]
        .filter((k) => DOVOLJENI_MOZGANI_PROGRAMIRANJA.has(k.provider));
      let zadnji: R | null = null;
      const slabi: R[] = [];
      let prviSlab: { k: (typeof kandidati)[number]; res: R } | null = null;
      for (const k of kandidati) {
        const res = await callProviderZOrodji(k, zakrito, orodja, { ...moznosti, vsebinaKlica: false });
        // neveljaven klic orodja je zgresen poskus: naslednji kandidat; ce nihce ne uspe, velja slab klic prvega (opomnik za ponovitev)
        if (res.ok && res.razlogKonca === "neveljaven-klic") {
          slabi.push(res);
          prviSlab ??= { k, res };
          continue;
        }
        if (res.ok) {
          pripet = k;
          uc?.naMozgane(`${k.provider}|${k.model}`);
          return zZavrzenimi(res, slabi);
        }
        zadnji = res;
        if (res.vzrok === "meja-porabe") return zZavrzenimi(res, slabi);
      }
      if (prviSlab) {
        pripet = prviSlab.k;
        uc?.naMozgane(`${prviSlab.k.provider}|${prviSlab.k.model}`);
        return zZavrzenimi(prviSlab.res, slabi);
      }
      if (zadnji) return zadnji;
    }
    pripet = brain;
    uc?.naMozgane(`${brain.provider}|${brain.model}`);
    // naloga 41: callProviderZOrodji nima izhodnega filtra (callProvider ga ima) - skrivnosti ne gredo v oblak
    return callProviderZOrodji(brain, zakrito, orodja, { ...moznosti, vsebinaKlica: false });
  };
  // Lastnik 19. 12. 2026 (»Da«): ko izbran model za programiranje nima dostopa (ključ, prijava, dobroimetje), naloga ne pade - prevzame jo
  // označeni svetovalec in ostane pri njem do konca (ponudnik se sredi naloge ne menja); lastnik enkrat izve, kaj obnoviti. Ne ob »Ustavi«,
  // ne ob zavrnitvi pred omrežjem (S7, meja porabe) in ne ob drugih napakah. Vrata S7 ima vodja sam (zOrodji).
  let prevzelSvetovalec = false;
  const glavni: KlicModela = async (sporocila, orodja, moznosti) => {
    const { vodjaSvetovalec, obvestiloPrevzema } = await import("./svetovalec-vodja.server.ts");
    if (prevzelSvetovalec) {
      const vodja = await vodjaSvetovalec(dir);
      if (vodja) return vodja.zOrodji(sporocila, orodja, moznosti);
    }
    let r = await glavniModel(sporocila, orodja, moznosti);
    // kratka motnja sredi naloge: isti (pripet) model in ista zahteva; prvi krog ima verigo ponudnikov. glavniModel vsakic znova preveri
    // zasebno, »Samo moje naprave« in dnevno mejo
    for (let p = 0; !r.ok && pripet && sporocila.some((s) => s.vloga === "asistent") && (await moznosti?.predPonovitvijo?.(r, p)); p++) r = await glavniModel(sporocila, orodja, moznosti);
    if (r.ok || r.brezOmrezja || brezSvetovalca || moznosti?.signal?.aborted) return r;
    const { vrstaNapake } = await import("./preklop-ponudnikov.ts");
    if (vrstaNapake(r) !== "dostop") return r;
    brezSvetovalca = true;
    const vodja = await vodjaSvetovalec(dir);
    const v = vodja ? await vodja.zOrodji(sporocila, orodja, moznosti) : null;
    if (!v?.ok) return r;
    prevzelSvetovalec = true;
    const izbran = (await readJsonFile<NastavitveOrkestratorja>(resolveDataDir(dir), NASTAVITVE_ORKESTRATORJA).catch(() => null))?.mozganiProgramiranja;
    const { IME_PONUDNIKA } = await import("./types.ts");
    const ime = (IME_PONUDNIKA as Record<string, string>)[pripet?.provider ?? izbran ?? ""] ?? "Izbrani model";
    return { ...v, obvestilo: obvestiloPrevzema(ime, r.vzrok) };
  };
  // F5 hitri model koraka (hitri-korak.ts): preprost korak na zaslonu gre najhitrejsemu modelu iz istega nacrta (dovoljeni, zasebno,
  // z orodji); nacrtovanje in preverjanje ostaneta na pripetem modelu naloge. Izklop: hitriKoraki: false.
  const { hitriModelKoraka, zHitrimKorakom } = await import("./hitri-korak.ts");
  return zHitrimKorakom(glavni, async (sporocila) => {
    const n = await readJsonFile<NastavitveOrkestratorja>(resolveDataDir(dir), NASTAVITVE_ORKESTRATORJA).catch(() => null);
    // po prevzemu svetovalca hitri model istega ponudnika (brez dostopa) ne pride v poštev
    if (!pripet || prevzelSvetovalec || n?.hitriKoraki === false) return null;
    const nacrt = await nacrtMozganov(dir, { besedilo: "", vrsta: "orodja" }, { dovoljeni: DOVOLJENI_MOZGANI_PROGRAMIRANJA, zaupno: true, zasebno: true }).catch(() => null);
    const red = (nacrt?.red ?? []).filter((m) => !openaiBrezOrodij(m.provider, m.model) && (!n?.mozganiProgramiranja || m.provider === n.mozganiProgramiranja));
    return hitriModelKoraka(sporocila, red, pripet);
  }, (m, sporocila, orodja, moznosti) => callProviderZOrodji(m, zakrijZaModel(sporocila), orodja, { ...moznosti, vsebinaKlica: false }));
}

/** Naloga 44: isti model programiranja za slepi pregled kode (razvojni-tok.server.ts), locen klic brez orodij. */
export const klicModelaProgramiranja = privzetiKlicModela;

// --- vgrajena orodja ------------------------------------------------------------------------------------------------

function vgrajenaOrodja(d: { predlagajPomocniku: NonNullable<OdvisnostiOrkestratorja["predlagajPomocniku"]>; lastnikDovoliPomocnika?: (nalogaId: string | undefined) => Promise<boolean> }): OrodjeOrkestratorja[] {
  return [
    {
      razred: "branje",
      definicija: {
        ime: "porocaj_vmesno",
        opis: "Sporoci lastniku vmesni izid ali nacrt (en do tri stavki). Uporabi po vsakem pomembnem koraku. Vsebine koncnega odgovora ne posiljaj s tem orodjem: napisi jo kot navadno besedilo.",
        parametri: { type: "object", properties: { besedilo: { type: "string", maxLength: 1000 } }, required: ["besedilo"] },
      },
      izvedi: async (a) => ({ vmesno: String(a.besedilo) }),
    },
    {
      razred: "branje",
      // stalno Linino besedilo, ne podatek: izjava ne zaostri potrditev v krogu, ki ji sledi
      zaupenIzid: async () => true,
      definicija: {
        ime: IME_ZAKLJUCKA,
        opis: "Izjava o izidu cele naloge, tik pred koncnim odgovorom. opravljeno = narejeno je vse, kar je lastnik narocil; delno ali ni_opravljeno = v ostalo nastej, kaj manjka.",
        parametri: { type: "object", properties: { izid: { type: "string", enum: ["opravljeno", "delno", "ni_opravljeno"] }, ostalo: { type: "array", items: { type: "string" }, description: "Kaj se ni narejeno (kratke postavke, najvec 20)." } }, required: ["izid"] },
      },
      izvedi: async () => ({ ok: true, rezultat: "Izjava zapisana. Zdaj podaj koncni odgovor." }),
    },
    {
      razred: "branje",
      definicija: {
        ime: "vprasaj_lastnika",
        opis: "Vprasaj lastnika, ko brez njegove odlocitve ali podatka ne mores naprej. Naloga caka odgovor.",
        parametri: { type: "object", properties: { vprasanje: { type: "string", maxLength: 500 }, predlogi: { type: "array", items: { type: "string" }, description: "Do 4 kratki predlagani odgovori (priporocen prvi); lastnik jih izbere z enim dotikom, lahko pa odgovori po svoje." } }, required: ["vprasanje"] },
      },
      izvedi: async (a) =>
        jeProsnjaZaDovoljenje(String(a.vprasanje))
          ? { ok: true, rezultat: "NI VPRASANO: za dovoljenje koraka lastnika ne sprasuj posebej. Orodje, ki potrebuje potrditev, lastnika vprasa samo ob klicu - poklici ga neposredno. vprasaj_lastnika je samo za podatek ali odlocitev, ki je orodje ne vprasa." }
          : { caka: "lastnik", vprasanje: String(a.vprasanje), predlogi: predlogiOdgovorov(a.predlogi) },
    },
    {
      // Naloga gre v obstojeci mehanizem claude-naloge (predlog, ki ga lastnik VEDNO potrdi tam: dovoljenje podobnih za predloge
      // orkestratorja ne velja, pregled V2). Zato tu ni druge potrditve, razen ce je naloga okuzena (zahtevaPotrditev).
      razred: "zunanje",
      potrditev: false,
      // ko je model ze bral podatke (izid orodja), lahko vrinjeno navodilo obide zaznavo vzorcev - takrat potrdi tudi orkestrator
      potrditevPoPodatkih: true,
      // naloga 19b N3: porocilo pomocnika (dostop do projekta) je zasebni podatek - splet potem caka lastnika
      zasebniIzid: true,
      definicija: {
        ime: "dodeli_pomocniku",
        // naloga 69 (N54-5): samostojno delo brez okna zna samo grok-ozadje; ostali agenti odprejo okno terminala na namizju
        opis: "Lina delo opravlja sama s svojimi orodji (branje, pisanje, iskanje po kodi, preizkusi). Pomocniku delo dodeli SAMO, kadar ji lastnik to IZRECNO naroci (omeni agenta ali pomocnika); sicer to orodje zavrne klic. Za samostojno delo brez lastnika uporabi grok-ozadje (tece v ozadju, v peskovniku in Linini kopiji). claude, opencode, agy, codex (OpenAI), pi in grok odprejo okno terminala na namizju lastnika in delajo samo, ko je lastnik ob racunalniku. Lastnik vsak predlog potrdi; izid pride nazaj.",
        parametri: {
          type: "object",
          properties: { mapa: { type: "string", maxLength: 500 }, naloga: { type: "string", maxLength: NAJVEC_ZNAKOV_NALOGE_LINE }, agent: { type: "string", enum: ["claude", "opencode", "agy", "codex", "pi", "grok", "grok-ozadje"] } },
          required: ["mapa", "naloga"],
        },
      },
      izvedi: async (a, k) => {
        if (d.lastnikDovoliPomocnika && !(await d.lastnikDovoliPomocnika(k?.nalogaId).catch(() => false))) {
          return { ok: false, napaka: SPOROCILO_SAMOSTOJNO };
        }
        const p = await d.predlagajPomocniku(String(a.mapa), String(a.naloga), typeof a.agent === "string" ? a.agent : "claude");
        return p ? { caka: "pomocnik", nalogaId: p.id } : { ok: false, napaka: "Predlog naloge pomocniku ni bil sprejet (mapa, agent ali besedilo)." };
      },
    },
  ];
}

/** Vitki nacin: iskanje orodij. Izvede ga orkestrator sam (izvediOdprte: potrebuje register in stanje naloge), izvedi tu ni dosegljiv. */
const orodjeIskanja: OrodjeOrkestratorja = {
  razred: "branje",
  definicija: {
    ime: IME_ISKANJA_ORODIJ,
    opis: "Poisci dodatna orodja po kljucnih besedah (npr. »apk telefon«, »posnetek zaslona«, »commit«, »slack«). Vrne imena in kratke opise; najdena orodja so na voljo od naslednjega koraka.",
    parametri: { type: "object", properties: { poizvedba: { type: "string", maxLength: 200 } }, required: ["poizvedba"] },
  },
  izvedi: async () => ({ ok: false, napaka: "Iskanje orodij izvede orkestrator." }),
};

// --- orkestrator ----------------------------------------------------------------------------------------------------

export type Orkestrator = {
  nova(v: { cilj: unknown; narocilo?: unknown; /** Cela lastnikova sporočila (samo dokazano njegova): iz njih nastane dovoljenje. */ besede?: readonly string[]; /** Že shranjene besede prejšnje naloge (ponovitev, popravek), z oznakami. */ prejBesede?: readonly string[]; tip?: unknown; proracun?: unknown; enojnaPotrditev?: boolean; odobrenNacrt?: boolean; projekt?: string; brezStropa?: boolean; izvor?: { naprava: string; zahteva: string }; prejsnjiIzid?: { besedilo: string; zasebno: boolean }; /** Prejšnja naloga istega projekta. */ nadaljuje?: string }): Promise<StanjeNaloge>;
  /** Pozene zanko naloge do konca ali do cakanja; vrne stanje. */
  teci(id: string): Promise<StanjeNaloge>;
  ustavi(id: string, razlog?: "preklic" | "izklopljeno"): Promise<StanjeNaloge>;
  /** OpenBot Human Handoff: lastnik prevzame delo rocno (naloga pocaka v caka-lastnika do predaj-nazaj). */
  prevzemi(id: string): Promise<StanjeNaloge>;
  /** S7 »vprasaj«: lastnikova privolitev za to nalogo (klice samo ukazOrkestratorja po requireOwner); nato naloga nadaljuje. */
  dovoliZasebno(id: string): Promise<StanjeNaloge>;
  /** OpenBot Standing Rule: za to nalogo odklene nadaljnje nenevarne korake brez ponovnega sprasevanja. */
  odobriNalogo(id: string): Promise<StanjeNaloge>;
  /** C2: vprasanje je bralni ukaz ozjega nabora, za katerega lastnik lahko izrecno dovoli branje za celo nalogo. */
  ponujaBranje(vprasanjeId: string): boolean;
  /** C2: lastnikov »Dovoli branje za to nalogo«; `odgovori` odgovori na TO vprasanje (geslo, zgostitev), sele nato dovoljenje velja. */
  dovoliBranje(id: string, vprasanjeId: string, odgovori: () => Promise<unknown>): Promise<void>;
  /** Preveri cakajoce pomocnike (samo enega ali vse): koncan, zavrnjen, izginil ali cez rok -> izid v zanko. */
  preveriPomocnike(samo?: string): Promise<void>;
  /** izNaprave (naloga 41): odgovor s telefona (/nadaljuj) je lahko samodejen - gre v nalogo kot nezaupan podatek in varovala ne ponastavi. */
  /** odLastnika (20. 12. 2026): odgovor z naprave s podpisanim virom glas/tipkano - lastnikovo navodilo (ne ovit podatek); ostala varovala izNaprave ostanejo. */
  odgovorLastnika(id: string, besedilo: unknown, izNaprave?: boolean, odLastnika?: boolean): Promise<StanjeNaloge>;
  /** Izbris koncane naloge (stanje; dnevnik dejanj v arhiv/); nekoncana -> napaka »faza«. */
  izbrisi(id: string): Promise<void>;
  izidPomocnika(nalogaId: string): Promise<void>;
  /** Ob zagonu Line: nadaljuje tekoce naloge, znova zastavi cakajoca vprasanja, preveri pomocnike. */
  nadaljujPoZagonu(): Promise<string[]>;
  preberi(id: string): Promise<StanjeNaloge | null>;
  seznam(): Promise<StanjeNaloge[]>;
  /** Naloga 14 N2: indeks verzij je bil izgubljen ali neveljaven in je obnovljen; naloge, ki so takrat obstajale, so samo za branje. */
  indeksObnovljen(): boolean;
  /** Naloga 19: imena orodij v registru (vgrajena + dodana). */
  imenaOrodij(): string[];
  /** NALOGA-67: razred tveganja orodja iz registra (dnevnik dejanj); neznano orodje = undefined. */
  razredOrodja(ime: string): import("./orkestrator.ts").RazredTveganja | undefined;
};

const VELJAVEN_ID = /^o-[a-f0-9]{16}$/;
/** Vitki nacin: meja seznama nalozenih orodij v stanju (register ima manj orodij; meja varuje samo pred podtaknjenim stanjem). */
const NAJVEC_NALOZENIH_ORODIJ = 200;
/** T-11: najvec postavk »kaj manjka« v izjavi delavca. */
const NAJVEC_OSTALEGA = 20;
const FAZE: ReadonlyArray<Faza> = ["tece", "caka-potrditev", "caka-lastnika", "caka-pomocnika", "koncano", "ustavljeno", "napaka"];
/** Orodje, na katerega caka faza (caka-potrditev: katero koli orodje iz registra s potrditvijo). */
const ORODJE_CAKANJA: Partial<Record<Faza, string>> = { "caka-lastnika": "vprasaj_lastnika", "caka-pomocnika": "dodeli_pomocniku" };

/**
 * Naloga 9 V7: oblika stanja z diska (datoteko lahko podtakne ali pokvari kdor koli z dostopom do mape podatkov). Vrne razlog ali
 * null. Orodja: delovalo/ni, potrjen klic in klic, na katerega naloga caka, samo iz registra; odprt klic z izmisljenim imenom je
 * veljaven (dobi izid »ne obstaja«, pregled V1). Vsebine shema ne loci: zato podpis (podpisStanja) in potrjeno z diska ne velja (naloga 11 N1).
 */
export function razlogNeveljavnegaStanja(x: unknown, id: string, imaOrodje: (ime: string) => boolean): string | null {
  const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  const niz = (v: unknown) => typeof v === "string";
  const st = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  const nizi = (v: unknown) => Array.isArray(v) && v.every(niz);
  if (!obj(x)) return "ni objekt";
  if (x.id !== id) return "id";
  if (!niz(x.cilj) || !(x.cilj as string).trim() || (x.cilj as string).length > NAJVEC_ZNAKOV_CILJA) return "cilj";
  if (!veljavneBesede(x.besede)) return "besede";
  for (const polje of ["ustvarjene", "najdene"] as const) if (x[polje] !== undefined && !(nizi(x[polje]) && (x[polje] as string[]).length <= NAJVEC_USTVARJENIH)) return polje;
  if (x.narocilo !== undefined && !(niz(x.narocilo) && (x.narocilo as string).trim() && (x.narocilo as string).length <= NAJVEC_ZNAKOV_CILJA)) return "narocilo";
  if (!niz(x.tip)) return "tip";
  if (!FAZE.includes(x.faza as Faza)) return "faza";
  if (x.razlog !== null && !niz(x.razlog)) return "razlog";
  if (x.odgovor !== null && !niz(x.odgovor)) return "odgovor";
  if (x.deliOdgovora !== undefined && !(Array.isArray(x.deliOdgovora) && x.deliOdgovora.length <= NAJVEC_DELOV_ODGOVORA && x.deliOdgovora.every((d) => typeof d === "string"))) return "deliOdgovora";
  if (x.ocena !== null && !(obj(x.ocena) && niz(x.ocena.ovira) && niz(x.ocena.dokaz))) return "ocena";
  if (!Array.isArray(x.sporocila) || !x.sporocila.every((m) =>
    obj(m) && (m.vloga === "uporabnik" ? niz(m.besedilo) && (m.izid === undefined || (obj(m.izid) && niz(m.izid.ime) && (m.izid.zaupno === undefined || m.izid.zaupno === true) && (m.izid.napaka === undefined || m.izid.napaka === true)))
      : m.vloga === "asistent" ? (m.besedilo === undefined || niz(m.besedilo)) && (m.klici === undefined || (Array.isArray(m.klici) && m.klici.every((k) => obj(k) && niz(k.id) && niz(k.ime))))
        : m.vloga === "orodje" && niz(m.id) && niz(m.ime) && (niz(m.rezultat) || obj(m.rezultat)) && (m.napaka === undefined || typeof m.napaka === "boolean") && (m.zaupno === undefined || m.zaupno === true) && (m.odlozeno === undefined || m.odlozeno === true) && (m.brezPodatkov === undefined || m.brezPodatkov === true) && (m.nenalozeno === undefined || (m.nenalozeno === true && m.brezPodatkov === true))))) return "sporocila";
  // argumenti odprtega klica so model izbral (lahko ne-objekt): zavrne jih preveriArgumente ob izvedbi (izid »Napacni argumenti«)
  if (!Array.isArray(x.odprti) || !x.odprti.every((k) => obj(k) && niz(k.id) && niz(k.ime)
    && (k.zacet === undefined || typeof k.zacet === "boolean"))) return "odprti";
  const odprti = x.odprti as Array<{ id: string; ime: string }>;
  const cakajoca = x.faza === "caka-potrditev" || x.faza === "caka-lastnika" || x.faza === "caka-pomocnika";
  if (x.odlozeni !== undefined) {
    if (!Array.isArray(x.odlozeni) || x.odlozeni.length > NAJVEC_ODLOZENIH || !x.odlozeni.every((e) => obj(e) && obj(e.klic) && niz(e.klic.id) && niz(e.klic.ime) && imaOrodje(e.klic.ime)
      && (e.vprasanjeId === null || niz(e.vprasanjeId)) && (e.zacet === undefined || typeof e.zacet === "boolean"))) return "odlozeni";
  }
  if (x.negotovi !== undefined && !(Array.isArray(x.negotovi) && x.negotovi.length <= NAJVEC_NEGOTOVIH && x.negotovi.every((e) => obj(e) && niz(e.id) && niz(e.ime) && imaOrodje(e.ime as string) && niz(e.odtis) && (e.preverjen === undefined || e.preverjen === true) && (e.korak === undefined || Number.isInteger(e.korak)) && (e.cilji === undefined || (Array.isArray(e.cilji) && e.cilji.length <= 20 && e.cilji.every(niz)))))) return "negotovi";
  if (x.cakanje === null) {
    // naloga 49: »caka-potrditev« brez cakanja je veljavna samo, ce cakajo odlozeni koraki
    if (cakajoca && !(x.faza === "caka-potrditev" && Array.isArray(x.odlozeni) && x.odlozeni.length > 0)) return "cakanje";
  } else {
    const c = x.cakanje;
    if (!obj(c) || !niz(c.klicId) || (c.vprasanjeId !== null && !niz(c.vprasanjeId))) return "cakanje";
    for (const p of ["pomocnik", "vprasanje", "od", "opozorilo"]) if (c[p] !== undefined && !niz(c[p])) return "cakanje";
    if (c.zasebno !== undefined && (c.zasebno !== true || x.faza !== "caka-lastnika")) return "cakanje";
    if (!cakajoca) return "cakanje brez cakajoce faze";
    const k = odprti.find((o) => o.id === c.klicId);
    const pricakovano = ORODJE_CAKANJA[x.faza as Faza];
    if (!k || !imaOrodje(k.ime) || (pricakovano !== undefined && k.ime !== pricakovano)) return "cakanje: orodje";
    if (x.faza === "caka-pomocnika" && !niz(c.pomocnik)) return "cakanje: pomocnik";
  }
  if (!Array.isArray(x.dogodki) || !x.dogodki.every((d) => obj(d) && st(d.st) && niz(d.cas) && niz(d.vrsta) && niz(d.besedilo))) return "dogodki";
  for (const p of ["stDogodka", "koraki", "casMs", "samopregledov"]) if (!st(x[p])) return p;
  const por = x.poraba;
  if (!obj(por) || !st(por.vhod) || !st(por.izhod) || !st(por.klici) || typeof por.ocenjeno !== "boolean") return "poraba";
  const pr = x.proracun;
  if (!obj(pr) || !["najvecKorakov", "najvecZetonov", "rokMs", "najvecPonovitev"].every((p) => st(pr[p]))) return "proracun";
  if (!obj(x.ponovitve) || !Object.values(x.ponovitve).every(st)) return "ponovitve";
  if (x.izjava !== undefined && !(obj(x.izjava) && ["opravljeno", "delno", "ni_opravljeno"].includes(x.izjava.izid as string) && (x.izjava.ostalo === undefined || (nizi(x.izjava.ostalo) && (x.izjava.ostalo as string[]).length <= NAJVEC_OSTALEGA)))) return "izjava";
  if (x.primer !== undefined && x.primer !== "caka" && x.primer !== "dan") return "primer";
  if (x.projekt !== undefined && (typeof x.projekt !== "string" || !/^p-[a-f0-9]{16}$/.test(x.projekt))) return "projekt";
  if (x.izidiPonovitev !== undefined && !(obj(x.izidiPonovitev) && Object.values(x.izidiPonovitev).every((v) => nizi(v) && (v as string[]).length <= NAJVEC_IZIDOV_PONOVITVE && (v as string[]).every((h) => /^[0-9a-f]{64}$/.test(h))))) return "izidiPonovitev";
  if (x.drevesaPreizkusov !== undefined && !(obj(x.drevesaPreizkusov) && Object.values(x.drevesaPreizkusov).every((v) => niz(v) && /^[0-9a-f]{40}$/.test(v as string)))) return "drevesaPreizkusov";
  if (x.izhodiscaPrepisov !== undefined && !(obj(x.izhodiscaPrepisov) && Object.keys(x.izhodiscaPrepisov).length <= NAJVEC_ODREZANIH && Object.values(x.izhodiscaPrepisov).every((v) => obj(v) && st(v.velikost) && st(v.vrstic) && niz(v.sha256) && /^[0-9a-f]{64}$/.test(v.sha256 as string)))) return "izhodiscaPrepisov";
  if (x.odrezanaBranja !== undefined && !(nizi(x.odrezanaBranja) && (x.odrezanaBranja as string[]).length <= NAJVEC_ODREZANIH)) return "odrezanaBranja";
  for (const p of ["okuzeno", "ucenje", "gesloObZacetku"]) if (typeof x[p] !== "boolean") return p;
  if (x.nepreverjeno !== undefined && typeof x.nepreverjeno !== "boolean") return "nepreverjeno";
  if (x.krogi !== undefined && !(Number.isSafeInteger(x.krogi) && (x.krogi as number) >= 0 && (x.krogi as number) <= (x.brezStropa === true ? NAJVEC_KROGOV_BREZ_STROPA : NAJVEC_KROGOV))) return "krogi";
  if (x.brezStropa !== undefined && typeof x.brezStropa !== "boolean") return "brezStropa";
  if (x.izvor !== undefined && !veljavenIzvor(x.izvor)) return "izvor";
  if (x.diskVprasanMb !== undefined && !(typeof x.diskVprasanMb === "number" && Number.isFinite(x.diskVprasanMb) && x.diskVprasanMb >= 0)) return "diskVprasanMb";
  if (x.verzija !== undefined && !(Number.isSafeInteger(x.verzija) && (x.verzija as number) >= 0)) return "verzija";
  if (!nizi(x.enoteUcenja)) return "enoteUcenja";
  const ci = x.cilja;
  if (!obj(ci) || !st(ci.nadaljevanj) || !st(ci.brezNapredka) || !niz(ci.zadnjiIzid)) return "cilja";
  if (!nizi(x.delovalo) || !nizi(x.ni) || ![...(x.delovalo as string[]), ...(x.ni as string[])].every(imaOrodje)) return "delovalo/ni";
  if (x.nalozenaOrodja !== undefined && !(nizi(x.nalozenaOrodja) && (x.nalozenaOrodja as string[]).length <= NAJVEC_NALOZENIH_ORODIJ
    && new Set(x.nalozenaOrodja as string[]).size === (x.nalozenaOrodja as string[]).length && (x.nalozenaOrodja as string[]).every(imaOrodje))) return "nalozenaOrodja";
  if (x.casiOrodij !== undefined && !(obj(x.casiOrodij) && Object.entries(x.casiOrodij).every(([k, v]) => imaOrodje(k) && st(v)))) return "casiOrodij";
  if (!niz(x.zacetek) || !niz(x.posodobljeno)) return "cas";
  return null;
}

/** Naloga 12 #12: potrjeno z diska nikoli ne velja (N1): polje se po preverbi podpisa odstrani, shema ga ne preverja (dosledno prezrto). */
function odstraniPotrjeno(x: object): void {
  const odprti = (x as { odprti?: unknown }).odprti;
  if (Array.isArray(odprti)) for (const k of odprti) if (k && typeof k === "object") delete (k as { potrjeno?: unknown }).potrjeno;
}

/** Kanonicni zapis (urejeni kljuci) za podpis: enak pred zapisom in po branju z diska. */
function kanonicno(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(kanonicno).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${kanonicno((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/**
 * Naloga 11 N1: podpis stanja naloge (HMAC-SHA256 s podkljucem iz glavnega kljuca Line, keys.server). Stanje brez veljavnega podpisa
 * je neveljavno; stanje BREZ polja podpis je samo za branje z oznako nepreverjeno (naloga 14 N3, nikoli podpisano). Meja: podpis NE varuje pred bralcem mape podatkov - kdor prebere .kljuc (mapa v
 * oblaku ali dostopna drugim), podpise sam; varuje samo pred tistim, ki sme pisati, a ne brati (naloga 12 #1).
 */
export async function podpisStanja(root: string, stanje: unknown, namen = "orkestrator"): Promise<string> {
  const { kljucCelovitosti } = await import("./keys.server.ts");
  const { podpis: _, ...brez } = JSON.parse(JSON.stringify(stanje)) as Record<string, unknown>;
  return createHmac("sha256", await kljucCelovitosti(namen, root)).update(kanonicno(brez)).digest("hex");
}

/** Podpis enak pricakovanemu (podpis je hex niz ali kar koli z diska). */
async function podpisVelja(root: string, x: object, namen?: string): Promise<boolean> {
  const podpis = "podpis" in x ? (x as { podpis: unknown }).podpis : undefined;
  const pricakovan = Buffer.from(await podpisStanja(root, x, namen));
  const dobljen = Buffer.from(typeof podpis === "string" ? podpis : "");
  return dobljen.length === pricakovan.length && timingSafeEqual(dobljen, pricakovan);
}

/** Najvec nadaljevanj enega odrezanega odgovora (6 x privzeta meja izhoda je dalec nad vsakim smiselnim odgovorom). */
const NAJVEC_DELOV_ODGOVORA = 6;

/** Predlagani odgovori modela (nezaupljivo): najvec 4 neprazni, kratki, brez podvojenih. */
const predlogiOdgovorov = (x: unknown): string[] =>
  Array.isArray(x) ? [...new Set(x.filter((p): p is string => typeof p === "string").map((p) => p.replace(/\s+/g, " ").trim().slice(0, 80)).filter(Boolean))].slice(0, 4) : [];

/**
 * Naloga 40: id nalog, katerih zanka v TEM procesu prav zdaj tece (naloge ustvari samo lastnik: ukazOrkestratorja, ozji krog).
 * Lina-Kernel je dosegljiv samo iz take naloge; stanje z diska (lahko podtaknjeno) in koncana naloga ne stejeta.
 */
const zankeVTeku = new Set<string>();
export const jeZankaNalogeVTeku = (id: string): boolean => zankeVTeku.has(id);

export function ustvariOrkestrator(dir?: string, o: OdvisnostiOrkestratorja = {}): Orkestrator {
  const root = resolveDataDir(dir);
  const mapa = path.join(root, MAPA_ORKESTRATORJA);
  // zadnja napaka bralnega orodja v nalogi: ponovljena ista napaka branja (raziskovanje poti) ni nov poskus za prekinjevalec zanke
  const zadnjeNapakeBranja = new Map<string, string>();
  const zdaj = o.zdaj ?? Date.now;
  const iso = () => new Date(zdaj()).toISOString();
  const rokVprasanja = o.rokVprasanjaMs;
  // F6: sled dejanj (ena vrstica na izvedeno orodje, brez argumentov); izklop v nastavitvah orkestratorja (sledDejanj: false)
  const sled = ustvariSled(root, { zdaj });
  // naloga 53: stikalo »najprej preizkus« se prebere ob vsakem koncu (izklop velja tudi za nalogo, ki ze tece); napaka branja = vklopljeno
  const razlogKonca = o.razlogKonca ?? (async (id: string) => (await import("./razvojni-tok.server.ts")).razlogProtiKoncu(root, id, undefined, {
    najprejPreizkus: (await preberiNastavitveOrkestratorja(root).catch(() => null))?.najprejPreizkus !== false,
  }));
  const drevoPreizkusa = o.drevoPreizkusa ?? (async (m: string) => (await import("./razvojni-tok.server.ts")).drevoPredPreizkusom(root, m));
  /** Naloga 53: drevo kopije za klic zazeni_preizkuse, vsebina za pozeni_skripto (drugi klici in napaka = null: stetje ponovitev kot prej). Mapa brez delovne kopije
   *  drevesa nima: velja stevilo uspelih zapisov te naloge vanjo, sicer bi tretji popravek istega programa ustavil nalogo. */
  const drevoZaKlic = async (s: StanjeNaloge, k: KlicOrodja): Promise<string | null> => {
    // popravljena skripta je nov poskus, ne ponovitev (lastnik 24. 12. 2026: popravi in takoj poženi znova): šteje njena vsebina, pot ostane ista
    if (k.ime === "pozeni_skripto" && typeof k.argumenti.pot === "string") {
      const st = await lstat(k.argumenti.pot).catch(() => null);
      if (!st?.isFile() || st.size > 1_000_000) return null;
      return readFile(k.argumenti.pot, "latin1").then((vsebina) => odtisKlica("skripta", { vsebina }).slice(0, 40), () => null);
    }
    if (k.ime !== "zazeni_preizkuse" || typeof k.argumenti.mapa !== "string") return null;
    const drevo = await drevoPreizkusa(k.argumenti.mapa).catch(() => null);
    if (drevo) return drevo;
    const mapa = path.resolve(k.argumenti.mapa) + path.sep;
    const zapisov = izidiSKlici(s).filter(({ klic: c, izid }) => !izid.napaka && ["zapisi_datoteko", "dodaj_na_konec", "uredi_kodo"].includes(c.ime) && path.resolve(String(c.argumenti.pot)).startsWith(mapa)).length;
    return zapisov ? odtisKlica("zapisi", { zapisov }).slice(0, 40) : null;
  };
  /** Isti klic (ime + argumenti), ki vrne izid, ki ga ta naloga se ni videla, je napredek (stanje_razvoja po commitu): stevec ponovitev se ponastavi. Hrani samo odtis izida (izid je lahko zaseben). */
  // ECC 16. 12. 2026: samo uspesen izid BRALNEGA orodja (pisanje z novim id/casom in menjajoca se napaka ostaneta ponovitev).
  // shortcut: cikel z vec kot NAJVEC_IZIDOV_PONOVITVE razlicnimi izidi se ne ujame (ostanejo meje korakov, zetonov in casa); vecje okno, ce se pojavi.
  const zapomniIzidPoTeku = (s: StanjeNaloge, k: KlicOrodja, orodje: OrodjeOrkestratorja, izid: IzidOrodja) => {
    if ("vmesno" in izid || "caka" in izid || !izid.ok || orodje.razred !== "branje") return;
    const odtis = odtisKlica(k.ime, k.argumenti);
    // naloga 53: za klic z zapisanim drevesom (zazeni_preizkuse) je napredek sprememba drevesa, ne drugacen izpis (stevec v izpisu)
    if (s.drevesaPreizkusov?.[odtis]) return;
    const h = odtisKlica("izid", { b: izid.rezultat });
    const videni = s.izidiPonovitev?.[odtis] ?? [];
    if (videni.includes(h)) return;
    if (videni.length) s.ponovitve[odtis] = 1;
    s.izidiPonovitev = { ...s.izidiPonovitev, [odtis]: [...videni, h].slice(-NAJVEC_IZIDOV_PONOVITVE) };
  };
  const zapomniDrevoPoTeku = async (s: StanjeNaloge, k: KlicOrodja) => {
    const d = await drevoZaKlic(s, k);
    if (d) s.drevesaPreizkusov = { ...s.drevesaPreizkusov, [odtisKlica(k.ime, k.argumenti)]: d };
  };
  const klicModela: KlicModela | null = o.klicModela ?? null;
  // NALOGA-57: privzeti klic modela na NALOGO (prej en za vse naloge procesa: model prve naloge je ostal pripet vsem naslednjim)
  const klicNaloge = new Map<string, KlicModela>();
  const mozganiNaloge = new Map<string, string>();
  const podatkiUcenja = new Map<string, import("./ucenje-izkusenj.server.ts").PodatkiNaloge>();
  /** NALOGA-65: koliko odlozenih korakov je LASTNIK zavrnil v nalogi (ne rok, prekinitev ali konec) - popravek v zapisu uporabe vescine */
  const zavrnitveLastnika = new Map<string, number>();
  const zavrnilLastnik = (s: StanjeNaloge, odg: { dovoli: boolean; kdo: string | null }) => {
    if (jeZavrnitevLastnika(odg)) zavrnitveLastnika.set(s.id, (zavrnitveLastnika.get(s.id) ?? 0) + 1);
    if (!odg.dovoli) s.ponovitve[KLJUC_DEJANJA] = 1;
  };
  let ucenje: UcenjeVmesnik | null | undefined = o.ucenje;
  // naloga 9 V11: samopregled dobi izid, sestavljen iz izidov orodij - OpenRouter vedno z deny (tudi :free s stikalom)
  const oceni: Oceni | null = o.oceni === undefined
    ? oceniZModelom(async () => {
        const b = await (await import("./cilj-naloge.server.ts")).mozganiZaOceno(root);
        return b ? { ...b, vednoDeny: true } : null;
      })
    : o.oceni;
  const predlagajPomocniku = o.predlagajPomocniku ?? (async (m: string, b: string, agent: string) => {
    const { predlagajClaudeNalogo } = await import("./claude-naloge.server.ts");
    // pregled V2 (naloga 8): predlog vedno potrdi lastnik, tudi ob dovoljenju »podobne« (besedilo izbere model)
    const z = await predlagajClaudeNalogo(dir, m, b, {}, new Date(zdaj()), { agent, brezDovoljenjaPodobnih: true });
    return z ? { id: z.id } : null;
  });
  // Lina dela sama: pomocnika sme poklicati samo, ce ga je lastnik izrecno omenil (cilj naloge ali njegovi odgovori)
  const lastnikDovoliPomocnika = async (nalogaId: string | undefined): Promise<boolean> => {
    if (!nalogaId || !/^o-[a-f0-9]{16}$/.test(nalogaId)) return false;
    const s = await readJsonFile<{ cilj?: unknown; sporocila?: { vloga?: unknown; besedilo?: unknown; odLastnika?: unknown }[] }>(mapa, `${nalogaId}.json`).catch(() => null);
    if (!s) return false;
    if (typeof s.cilj === "string" && lastnikZahtevaZunanjegaAgenta(s.cilj)) return true;
    // lastnikov odgovor na vprasaj_lastnika (ne odgovor z naprave) prav tako lahko izrecno naroci pomocnika
    return (s.sporocila ?? []).some((m) => m.vloga === "uporabnik" && typeof m.besedilo === "string" && m.besedilo.startsWith(ODGOVOR_LASTNIKA) && lastnikZahtevaZunanjegaAgenta(m.besedilo.slice(ODGOVOR_LASTNIKA.length)));
  };
  const sprostiKernel = o.sprostiKernel ?? ((id: string) => sprostiKernelNaloge(dir, id));
  // disk delovne mape projekta, sicer disk podatkov Line
  const prostoMb = o.prostoMb ?? (async (s: StanjeNaloge) => {
    const mapaDela = s.projekt ? (await (await import("./projekt.server.ts")).preberiProjekt(root, s.projekt).catch(() => null))?.delovnaMapa : null;
    // manjši od obeh: delovna mapa in disk podatkov Line (tja gre zapis naloge); mapa, ki je ni mogoče izmeriti, ne skrije druge
    const mb = await Promise.all([mapaDela, root].filter((x): x is string => !!x).map((m) => statfs(m).then((st) => Number((BigInt(st.bavail) * BigInt(st.bsize)) / 1_048_576n), () => null)));
    const izmerjeno = mb.filter((x): x is number => x !== null);
    return izmerjeno.length ? Math.min(...izmerjeno) : null;
  });
  const izidPomocnikaBeri = o.izidPomocnika ?? (async (id: string) => (await import("./claude-naloge.server.ts")).izidNalogePomocnika(dir, id));
  const register: RegisterOrodij = ustvariRegister([...vgrajenaOrodja({ predlagajPomocniku, lastnikDovoliPomocnika }), ...(o.orodja ?? []), orodjeSvetovalca(resolveDataDir(dir)), orodjeIzpisov(root), orodjeKonteksta(root), ...(o.jedroOrodij ? [orodjeIskanja] : [])]);
  // NALOGA-65: register za preverbo povrnitve razlicice vescine (ukaz lastnika ucenje-povrni)
  orodjaUcenjaPoKorenu.set(resolveDataDir(dir), { register: new Set(register.keys()), zahtevaPotrditev: new Set([...register.values()].filter((x) => x.razred !== "branje").map((x) => x.definicija.ime)) });
  const definicije = [...register.values()].map((x) => x.definicija);
  // vitki nacin: jedro v vrstnem redu registra, nato nalozena v vrstnem redu nalaganja (stalna predpona za predpomnjenje)
  const jedro = new Set(o.jedroOrodij?.filter((i) => register.has(i)) ?? []);
  if (o.jedroOrodij) for (const i of [IME_ISKANJA_ORODIJ, IME_ZAKLJUCKA]) jedro.add(i);
  const definicijeJedra = definicije.filter((d) => jedro.has(d.ime));
  const definicijeZa = (s: StanjeNaloge) => s.nalozenaOrodja
    ? [...definicijeJedra, ...s.nalozenaOrodja.flatMap((i) => { const d = register.get(i)?.definicija; return d && !jedro.has(i) ? [d] : []; })]
    : definicije.filter((d) => d.ime !== IME_ISKANJA_ORODIJ);
  const tecejo = new Map<string, Promise<StanjeNaloge>>();
  const prekinitve = new Map<string, AbortController>();
  const vrste = new Map<string, Promise<unknown>>();
  // naloga 11 N1: potrditev velja samo v procesu, ki jo je dobil od lastnika (zastavica z diska je lahko podtaknjena)
  const potrjeniVProcesu = new Set<string>();
  const kljucPotrditve = (s: StanjeNaloge, k: KlicOrodja) => `${s.id}/${k.id}`;
  /** NALOGA-92: besedilo vrat, ki ga je lastnik videl v vprasanju (po kljucu potrditve; samo v procesu kot potrjeniVProcesu). */
  const opozorilaVprasanj = new Map<string, string>();
  /** NALOGA-92: vnos vprasanja; razlog vrat (stevilke) je prvi, ime polja modela »opozorilo_line« ga ne more nadomestiti. */
  const vnosVprasanja = (a: Record<string, unknown>, opozorilo?: string, predogled?: string | null) => {
    const v = vnosZaPotrditev(a);
    // 0.2.44 V4: »na_zaslonu« postavi streznik iz stanja naprave; ime polja modela ga ne more nadomestiti
    // razlog podpisov (samo zapis datoteke ima »pot«), da lastnik ve, zakaj vprasanje pride tudi v nacinu Turbo
    const sumljivo = typeof a.pot === "string" ? sumljivZapis(a, a.pot) : [];
    const dodatno = { ...(sumljivo.length ? { sumljiva_vsebina: sumljivo.join(", ") } : {}), ...(predogled ? { na_zaslonu: predogled } : {}) };
    const brezLastnih = Object.fromEntries(Object.entries(v).filter(([x]) => x !== "opozorilo_line" && x !== "na_zaslonu" && x !== "sumljiva_vsebina"));
    return opozorilo ? { opozorilo_line: opozorilo, ...dodatno, ...brezLastnih } : { ...dodatno, ...brezLastnih };
  };
  // naloga 12 #2: klici, ki jih je odprl ta proces (odgovor modela); klic z diska (po zagonu, vrnjeno stanje), ki ni branje, caka potrditev
  const odprtiVProcesu = new Set<string>();
  // naloga 49: lastnikova odlocitev o odlozenem koraku (kljuc naloga/klic) - samo v pomnilniku tega procesa; po zagonu se vprasanje zastavi znova
  const odlocitveOdlozenih = new Map<string, { vprasanjeId: string; odg: OdgovorVLini }>();
  /**
   * Naloga 53: lastnikov primer, poslan med tekom; zanka ga prevzame na zacetku kroga (drzi stanje naloge med klicem modela).
   * shortcut: samo v pomnilniku - ob ponovnem zagonu Line neprevzet primer izgine (polje na kartici se pokaze znova); trajen zapis bi
   * potreboval zapis mimo vrste naloge.
   */
  const primeriLastnika = new Map<string, string>();
  /** Popravki lastnika med tekom (usmerjanje naloge); v pomnilniku, kot primeri. */
  const popravkiMedDelom = new Map<string, { besedilo: string; celo: string; izNaprave: boolean; odLastnika?: boolean }[]>();
  /** Sporočilo je dokazano lastnikovo; celo hrani tudi del, ki ga model ne vidi (prepoved je lahko na koncu). */
  const dokazan = (p: { izNaprave: boolean; odLastnika?: boolean }): boolean => !p.izNaprave || p.odLastnika === true;
  /**
   * C2: izrecno dovoljenje za branje, vezano na nalogo. Samo v pomnilniku: konec, ustavitev in ponovni zagon ga izbrisejo; navaden
   * »Dovoli« (tudi s telefona ali »da« v pogovoru) ostane en klic. ponujenoBranje: vprasanje -> naloga; izbranoBranje: lastnik je izbral branje.
   */
  const branjeOdobreno = new Set<string>();
  const ponujenoBranje = new Map<string, string>();
  const izbranoBranje = new Set<string>();
  /** Ukaz sam je branje ozjega nabora (Kernel razred »branje«, zato imaPodatke false): kartica ponudi dovoljenje. Preskok vprasanja presodi branjeZadosca. */
  const jeBranjeNaloge = async (s: StanjeNaloge, k: KlicOrodja, orodje: OrodjeOrkestratorja, drugRazlog: boolean) =>
    !drugRazlog && !s.okuzeno && k.ime === "kernel_ukaz" && jeMerilniUkaz(k.argumenti.ukaz) && !!orodje.potrditevZa &&
    (await orodje.potrditevZa(k.argumenti, { nalogaId: s.id, imaPodatke: false }).catch(() => true)) === false;
  /** Krog 2 S4: naloge, ki se prav koncujejo (koncaj caka sprostiKernel pred zapisom) - primer takrat ni sprejet v pomnilnik. */
  const koncujejo = new Set<string>();

  const pot = (id: string) => {
    if (!VELJAVEN_ID.test(id)) throw new OrkestratorNapaka("ni-naloge");
    return `${id}.json`;
  };
  // naloga 12 #2: zadnja znana verzija vsake naloge (izbrisana: verzija vec od zadnje). Nalozi se enkrat iz podpisanega indeksa, nato
  // samo pomnilnik; indeks se zapise PO stanju (prekinitev med zapisoma: stanje je novejse od indeksa in velja, ker velja >= znana).
  // Meja: po ponovnem zagonu vrnjen indeks skupaj s starim stanjem ostane veljaven - zato klic z diska po zagonu caka potrditev.
  const INDEKS = "indeks.json";
  let verzije: Promise<Map<string, number>> | null = null;
  const znaneVerzije = () => (verzije ??= naloziVerzije().catch((e: unknown) => { verzije = null; throw e; }));
  // naloga 14 N2: naloge, katerih verzije ni bilo mogoce preveriti z veljavnim indeksom (samo za branje); hrani se v podpisanem indeksu
  const brezVnosa = new Set<string>();
  // naloga 14 N2: indeks je bil kdaj obnovljen (izbrisi pred tem so izgubljeni) - podpisana naloga brez vnosa je od tedaj samo za branje
  let obnovljen = false;
  /** Naloga 14 N2: najvisje verzije PODPISANIH stanj z veljavno shemo (surovo branje: preberi caka na indeks). */
  const verzijeIzStanj = async () => {
    const m = new Map<string, number>();
    for (const ime of (await readdir(mapa).catch(() => [])).filter((x) => /^o-[a-f0-9]{16}\.json$/.test(x))) {
      const id = ime.slice(0, -5);
      const x = await readJsonFile<unknown>(mapa, ime).catch(() => null);
      if (!x || typeof x !== "object" || Array.isArray(x) || !("podpis" in x) || !(await podpisVelja(root, x))) continue;
      const { podpis: _, ...stanje } = x as Record<string, unknown>;
      odstraniPotrjeno(stanje);
      if (razlogNeveljavnegaStanja(stanje, id, (i) => register.has(i)) !== null) continue;
      m.set(id, (stanje.verzija as number | undefined) ?? 0);
    }
    return m;
  };
  // zavrnitev (npr. .kljuc zavrnjen, naloga 12 #1, ali napaka branja indeksa) se ne shrani: po odpravi deluje brez ponovnega zagona
  const naloziVerzije = async () => {
    const m = new Map<string, number>();
    // naloga 14 N2: samo ENOENT (null) in pokvarjen JSON pomenita "ni veljavnega indeksa"; druga napaka (EACCES, EBUSY, EISDIR) zavrne
    const x = await readJsonFile<unknown>(mapa, INDEKS).catch((e: unknown) => { if (e instanceof SyntaxError) return undefined; throw e; });
    const veljaven = !!x && typeof x === "object" && !Array.isArray(x) && await podpisVelja(root, x, "orkestrator-indeks");
    if (veljaven) {
      const v = (x as { verzije?: unknown }).verzije;
      if (v && typeof v === "object" && !Array.isArray(v)) {
        for (const [id, n] of Object.entries(v)) if (VELJAVEN_ID.test(id) && Number.isSafeInteger(n) && (n as number) >= 0) m.set(id, n as number);
      }
      const b = (x as { nepreverjene?: unknown }).nepreverjene;
      if (Array.isArray(b)) for (const id of b) if (typeof id === "string" && VELJAVEN_ID.test(id)) brezVnosa.add(id);
      obnovljen = (x as { obnovljen?: unknown }).obnovljen === true;
      return m;
    }
    // naloga 14 N2: indeks manjka (ob podpisanih stanjih) ali ni veljaven - zgradi ga iz najvisjih verzij veljavnih stanj; te naloge
    // so samo za branje (verzije ni mogoce preveriti: lahko je vrnjena kopija). Prva uporaba (ni indeksa, ni stanj): prazen indeks.
    const izStanj = await verzijeIzStanj();
    if (x === null && izStanj.size === 0) return m;
    for (const [id, n] of izStanj) {
      m.set(id, n);
      brezVnosa.add(id);
    }
    obnovljen = true;
    console.error("lina: indeks verzij nalog manjka ali ni veljaven; obnovljen iz stanj, obstojece naloge so samo za branje.");
    return m;
  };
  let zapisIndeksa: Promise<unknown> = Promise.resolve();
  /** En zapis indeksa naenkrat (vVrsti je po nalogi, indeks je skupen). */
  const shraniIndeks = async () => {
    const m = await znaneVerzije();
    const p = zapisIndeksa.catch(() => undefined).then(async () => {
      const telo = { verzije: Object.fromEntries(m), ...(brezVnosa.size > 0 ? { nepreverjene: [...brezVnosa].sort() } : {}), ...(obnovljen ? { obnovljen: true } : {}) };
      await writeJson(mapa, INDEKS, { ...telo, podpis: await podpisStanja(root, telo, "orkestrator-indeks") });
    });
    zapisIndeksa = p;
    await p;
  };
  const zeJavljeno = new Set<string>();
  const preberi = async (id: string, poskus = 0): Promise<StanjeNaloge | null> => {
    if (!VELJAVEN_ID.test(id)) return null;
    const x = await readJsonFile<unknown>(mapa, pot(id)).catch(() => null);
    if (x === null) return null;
    // naloga 14 N3: brez polja podpis = samo za branje (nikoli podpisano, nikoli nadaljevano); napacen podpis = neveljavno
    const obj = typeof x === "object" && !Array.isArray(x);
    const brezPodpisa = obj && !("podpis" in x);
    const podpisan = obj && !brezPodpisa && await podpisVelja(root, x);
    if (podpisan) delete (x as { podpis?: unknown }).podpis;
    if (podpisan || brezPodpisa) odstraniPotrjeno(x);
    let razlog = podpisan || brezPodpisa ? razlogNeveljavnegaStanja(x, id, (ime) => register.has(ime)) : "podpis";
    const m = razlog === null ? await znaneVerzije() : null;
    if (m && ((x as StanjeNaloge).verzija ?? 0) < (m.get(id) ?? 0)) {
      // datoteka je bila prebrana tik pred novim zapisom (indeks je medtem zrasel): preberi znova; vrnjena kopija ostane nizka tudi potem
      if (poskus < 3) return preberi(id, poskus + 1);
      razlog = "verzija";
    }
    if (m && razlog === null) {
      const s = x as StanjeNaloge;
      // naloga 14 N2: prebrana podpisana verzija gre v indeks v pomnilniku (naslednji zapis indeksa je ne zniza); nepodpisana nikoli
      if (podpisan && obnovljen && !m.has(id)) brezVnosa.add(id);
      if (podpisan) m.set(id, Math.max(m.get(id) ?? 0, s.verzija ?? 0));
      // oznaka se izracuna ob vsakem branju (ne velja iz datoteke kot false); true z diska (stara selitev) ostane
      if (brezPodpisa || brezVnosa.has(id) || s.nepreverjeno === true) s.nepreverjeno = true;
      else delete s.nepreverjeno;
      return s;
    }
    // pregled V7: neveljavno stanje se ne nadaljuje in ne pokaze; v dnevnik enkrat na nalogo (seznam bere ob vsakem osvezenju)
    if (!zeJavljeno.has(id)) {
      zeJavljeno.add(id);
      await vDnevnik({ id } as StanjeNaloge, { vrsta: "neveljavno-stanje", razlog });
    }
    return null;
  };
  /** Naloga 14 N3: stanje za spremembo (nadaljevanje, odgovor, ustavitev); nepreverjeno je samo za branje. */
  const beriZaPisanje = async (id: string): Promise<StanjeNaloge | null> => {
    const s = await preberi(id);
    return s && !s.nepreverjeno ? s : null;
  };
  const zapisi = async (s: StanjeNaloge) => {
    // naloga 14 N3: nepreverjeno stanje se nikoli ne podpise (podpis bi podtaknjeno vsebino opral v veljavno)
    if (s.nepreverjeno) throw new OrkestratorNapaka("faza");
    stisniStanjeNaloge(s);
    const m = await znaneVerzije();
    s.verzija = Math.max(s.verzija ?? 0, m.get(s.id) ?? 0) + 1;
    s.posodobljeno = iso();
    await writeJson(mapa, pot(s.id), { ...s, podpis: await podpisStanja(root, s) });
    m.set(s.id, s.verzija);
    await shraniIndeks();
  };
  /** Dnevnik naloge: samo metapodatki (vrsta, orodje, odtis argumentov, uspeh), nikoli vsebina izidov. */
  const vDnevnik = async (s: StanjeNaloge, zapis: Record<string, unknown>) => {
    const p = path.join(mapa, `${s.id}.dnevnik.jsonl`);
    await appendFile(p, JSON.stringify({ cas: iso(), ...zapis }) + "\n", { mode: 0o600 }).catch(() => undefined);
    await chmod(p, 0o600).catch(() => undefined);
  };
  const dogodek = (s: StanjeNaloge, vrsta: VrstaDogodka, besedilo0: string, dod: { orodje?: string; klicId?: string } = {}) => {
    // dogodki gredo na zaslon in telefon (vrstice teka): skrivnosti in domace poti zakrite
    const besedilo = zakrijSkrivnosti(besedilo0.slice(0, 2000));
    s.stDogodka += 1;
    s.dogodki.push({ st: s.stDogodka, cas: iso(), vrsta, besedilo: besedilo.slice(0, 600), ...dod });
    if (s.dogodki.length > NAJVEC_DOGODKOV) s.dogodki.splice(0, s.dogodki.length - NAJVEC_DOGODKOV);
    vrsticaTekaVLini(root, s.id, `${vrsta}${dod.orodje ? ` ${dod.orodje}` : ""}: ${besedilo.slice(0, 200)}`);
    void vDnevnik(s, { vrsta, ...(dod.orodje ? { orodje: dod.orodje } : {}), ...(dod.klicId ? { klic: dod.klicId } : {}) });
  };
  /** Ena operacija naenkrat na nalogo (odgovor lastnika, izid pomocnika, ustavitev, zanka). */
  // B11: ustvarjanje nalog (stetje meje + zapis) je atomarno: dve vzporedni nova() ne presezeta meje in ne ustvarita dveh zivih nalog projekta
  let vrstaUstvarjanja: Promise<void> = Promise.resolve();
  const zakleniUstvarjanje = async (): Promise<() => void> => {
    const prejsnja = vrstaUstvarjanja;
    let sprosti!: () => void;
    vrstaUstvarjanja = new Promise<void>((r) => { sprosti = r; });
    await prejsnja;
    return sprosti;
  };
  const vVrsti = <T,>(id: string, delo: () => Promise<T>): Promise<T> => {
    const p = (vrste.get(id) ?? Promise.resolve()).catch(() => undefined).then(delo);
    vrste.set(id, p);
    void p.finally(() => { if (vrste.get(id) === p) vrste.delete(id); }).catch(() => undefined);
    return p;
  };

  // naloga 49: izid orodja je sporocilo »orodje« (brez zacasnega »odlozeno«) ALI sporocilo z izidom odlozenega klica - za vsa varovala enako
  const kotIzid = (x: SporociloOrodja): { ime: string; rezultat: unknown; zaupno: boolean; napaka: boolean } | null =>
    // vitki nacin: zavrnitev nenalozenega orodja sestavi Lina (ime iz registra, stalno besedilo) - ni podatek in ne zaostri varoval
    x.vloga === "orodje" ? (x.odlozeno || x.nenalozeno ? null : { ime: x.ime, rezultat: x.rezultat, zaupno: x.zaupno === true, napaka: x.napaka === true })
      : x.vloga === "uporabnik" && x.izid ? { ime: x.izid.ime, rezultat: x.besedilo, zaupno: x.izid.zaupno === true, napaka: x.izid.napaka === true } : null;
  const imaPodatke = (s: StanjeNaloge) => s.sporocila.some((x) => { const i = kotIzid(x); return !!i && i.ime !== "porocaj_vmesno" && i.ime !== "vprasaj_lastnika" && i.ime !== IME_ISKANJA_ORODIJ; });
  // naloga 41: po zadnjem lastnikovem sporocilu (cilj ali odgovor na vprasaj_lastnika) je v nalogo vstopil nezaupan izid orodja; rok in napaka nista odgovor.
  // Naloga 44 (tocka 11, lastnik: Lina naj Kernel sama uporablja za njegovo nalogo): izid z oznako zaupno (bralno orodje nad delovno kopijo
  // te naloge) varovala ne sprozi; vsako lastnikovo sporocilo ga ponastavi (odlocitev lastnika 29. 11. odpravi pogoj »3+ besede« iz
  // slepega pregleda 41 R4 - kratek »da« je lastnikov odgovor). Odgovor z naprave (ovit podatek) ostane nezaupan.
  const nezaupanoPoLastniku = (s: StanjeNaloge, lastni: ReadonlySet<SporociloOrodja> | null) => {
    for (let i = s.sporocila.length - 1; i >= 0; i--) {
      const x0 = s.sporocila[i]!;
      const x = kotIzid(x0);
      // izid poisci_orodja je besedilo registra (brez poizvedbe modela), ne podatek
      if (!x || x.ime === "porocaj_vmesno" || x.ime === IME_ISKANJA_ORODIJ) continue;
      // izid odlozenega klica (sporocilo uporabnik) ni lastnikov odgovor, tudi ce nosi ime vprasaj_lastnika
      if (x.ime !== "vprasaj_lastnika" || x0.vloga !== "orodje") {
        if ((x.zaupno && !x.napaka) || lastni?.has(x0)) continue;
        return true;
      }
      const r = typeof x.rezultat === "string" ? x.rezultat : "";
      // odgovor z naprave (izNaprave) je ovit podatek - nezaupan kot izid orodja (slepi pregled 41 R5)
      if (r.startsWith("<<<PODATEK")) return true;
      if (!x.napaka && r.startsWith(ODGOVOR_LASTNIKA)) return false;
    }
    return false;
  };
  /** C9: stdout uspelih meritev te naloge (jeMerilniUkaz); klic in izid se paroma ujemata po id, tudi pri odlozenem koraku. */
  const meritveNaloge = (s: StanjeNaloge): string[] => {
    const ukazi = new Map<string, unknown>();
    // po ukazu, ki ni branje (npr. touch »vrne 42«), izpis ni vec neodvisen od modela: poznejse meritve ne stejejo
    let posegel = false;
    return s.sporocila.flatMap((x) => {
      if (x.vloga === "asistent") for (const k of x.klici ?? []) {
        if (k.ime === "kernel_ukaz" && !jeBralniUkaz(k.argumenti.ukaz)) posegel = true;
        ukazi.set(k.id, k.ime === "kernel_ukaz" && !posegel ? k.argumenti.ukaz : null);
      }
      const i = kotIzid(x);
      const u = ukazi.get(x.vloga === "orodje" ? x.id : x.vloga === "uporabnik" ? x.izid?.id ?? "" : "");
      if (!i || i.ime !== "kernel_ukaz" || i.napaka || typeof i.rezultat !== "string" || !jeMerilniUkaz(u)) return [];
      // pot ali oblika izpisa, ki jo je podal model, bi »dokazala« njegovo vrednost
      // (stat ves: GNU sprejme okrajsave in sestavljene zastavice oblike, npr. --pri=, --for=, -tc)
      if (/^(?:realpath|readlink|stat)$/.test(u[0]!) || u.some((a) => /^(?:-printf|--printf|--format|--time|-c)/.test(a))) return [];
      const m = /(?:^|\n)Izhodna koda: [^\n]*\nstdout:\n([\s\S]*?)\nstderr:\n/.exec(i.rezultat);
      return m ? [m[1]!.replace(/^Delen uspeh \(koda \d+\):[^\n]*\n/, "")] : [];
    });
  };
  /**
   * Naloga 53 (tocka 4): koncno porocilo naloge, ki je delala s kodo, preveri trditve o izidu kode proti izpisom izvajanja TE naloge
   * (zazeni_preizkuse; tudi izveden odlozeni klic). Drugi izidi (datoteke, splet, kernel_ukaz, sporocila) niso dokaz
   * (izjema C9 spodaj: meritve naloge, ki ni programiranje).
   */
  const porociloZDokazom = (s: StanjeNaloge, besedilo: string): string => {
    const klicalaKodo = s.sporocila.some((x) => x.vloga === "asistent" && (x.klici ?? []).some((k) => ORODJA_KODE.has(k.ime)));
    // naloga projekta brez ENEGA klica orodja: »testi uspesni« ni dokazano (s klici ostane pravilo za kodo: povzetek prebrane datoteke ni trditev o teku)
    const brezOrodij = !!s.projekt && !s.sporocila.some((x) => x.vloga === "asistent" && x.klici?.length);
    if (!klicalaKodo && !brezOrodij && !jeProgramerskaNaloga(s.cilj, s.tip)) return besedilo;
    const izpisi = s.sporocila.flatMap((x) => {
      const i = kotIzid(x);
      // slepi pregled 53 #2: napaka orodja ali zavrnjen odlozeni korak (besedilo lastnika ali modela) ni izpis teka
      const r = i && ORODJA_IZVAJANJA.has(i.ime) && !i.napaka ? (typeof i.rezultat === "string" ? i.rezultat : JSON.stringify(i.rezultat)) : "";
      // krog 2 S2: samo uspel tek (padel tek izpise pricakovano vrednost iz preizkusa, ki ga je napisal model)
      return r && jeUspelTek(r) ? [r] : [];
    });
    // C9: naloga, ki ni programiranje in ni nicesar pisala, meri z ukazi samimi; njihov stdout je dokaz (koda, stderr in izpis po meri modela ne)
    if (!jeProgramerskaNaloga(s.cilj, s.tip) && !s.sporocila.some((x) => x.vloga === "asistent" && (x.klici ?? []).some((k) => k.ime !== "kernel_ukaz" && (ORODJA_KODE.has(k.ime) || jeOrodjeZapisa(k.ime))))) izpisi.push(...meritveNaloge(s));
    // T-14: naloga, ki kode ni ne spreminjala ne poganjala, sme opisati predlog brez oznake ob vsaki vrstici
    return oznaciNepreverjeneIzide(besedilo, izpisi, !s.sporocila.some((x) => x.vloga === "asistent" && (x.klici ?? []).some((k) => ORODJA_KODE.has(k.ime) || /^(?:zgradi_|poln_preizkus$|dodaj_na_konec$)/.test(k.ime))));
  };
  // naloga 19: naloga je ze prebrala zasebne lokalne podatke (izid orodja z zasebniIzid) - splet potem caka lastnika
  const imaZasebne = (s: StanjeNaloge) => s.sporocila.some((x) => { const i = kotIzid(x); return !!i && register.get(i.ime)?.zasebniIzid === true; });

  const ucenjeZa = async (s: StanjeNaloge): Promise<UcenjeVmesnik | null> => {
    if (!s.ucenje) return null;
    if (ucenje === undefined) {
      const osnovno = await izberiUcenje(dir).catch(() => null);
      // NALOGA-57: binarni zapis izkusnje in naucene vescine (samo ob privzetem ucenju; vstavljeno ucenje v preizkusih ostane golo)
      const { zVescinami } = await import("./ucenje-izkusenj.server.ts");
      const imena = new Set(register.keys());
      // slepi pregled 57 #3: vescina samo iz orodij razreda »branje« (zahtevaPotrditev v orkestrator.ts zanje nikoli ne vprasa)
      const zahtevaPotrditev = new Set([...register.values()].filter((x) => x.razred !== "branje").map((x) => x.definicija.ime));
      ucenje = osnovno ? zVescinami(osnovno, { dir, orodja: { register: imena, zahtevaPotrditev }, podatki: (id) => podatkiUcenja.get(id) ?? null }) : null;
    }
    return ucenje;
  };

  const koncaj = async (s: StanjeNaloge, faza: Faza, razlog: StanjeNaloge["razlog"], besedilo: string) => {
    s.faza = faza;
    s.razlog = razlog;
    s.odprti = [];
    s.cakanje = null;
    // odlozen korak, ki se ni zacel (tudi ze odobren), se ne bo izvedel: brez izida bi dnevnik kazal »neznano«
    for (const e of s.odlozeni ?? []) if (!e.zacet) {
      s.sporocila.push({ vloga: "uporabnik", besedilo: `Odlozeni korak ${e.klic.ime} (klic ${e.klic.id}) NI izveden: naloga se je koncala pred njegovim zacetkom.`, izid: { ime: e.klic.ime, id: e.klic.id, napaka: true } });
      dogodek(s, "izid-orodja", "Odlozeni korak ni izveden (konec naloge).", { orodje: e.klic.ime, klicId: e.klic.id });
    }
    // naloga 49: vprasanja odlozenih korakov zapre koncajTekVLini spodaj (vsa vprasanja naloge); kasnejsi »dovoli« nima cesa izvesti
    delete s.odlozeni;
    const ucinki = ucinkiTeka(s);
    const prvi = faza === "koncano" ? null : predOpominom(s);
    // nedokoncan dolg odgovor ne izgine: kar je model ze napisal, dobi lastnik (ustavitev, meja, napaka)
    if (s.deliOdgovora) {
      const delni = `${s.deliOdgovora.join("").trim()}\n\n(Odgovor ni dokončan.)`;
      s.odgovor ??= prvi ? dopolniOdgovor(prvi, delni) : delni;
      delete s.deliOdgovora;
    }
    // ustavljena po prosnji za dejanje: odgovor pred njo dobi lastnik; dejanje morda trdi, zato z resnicnim naslovom
    if (prvi) s.odgovor = `${ucinki.zunanji ? "" : `${naslovBrezDejanja(await poAnglesko(), true)}\n\n`}${s.odgovor ?? prvi}`;
    else if (faza !== "koncano" && s.odgovor) s.odgovor = await zOpombo(s, ucinki, s.odgovor);
    for (const k of odlocitveOdlozenih.keys()) if (k.startsWith(`${s.id}/`)) odlocitveOdlozenih.delete(k);
    branjeOdobreno.delete(s.id);
    for (const [v, id] of ponujenoBranje) if (id === s.id) { ponujenoBranje.delete(v); izbranoBranje.delete(v); }
    // naloga 12 #12: potrditev v pomnilniku ne prezivi konca naloge (vrnjeno stanje z istim klicem bi jo porabilo)
    for (const mn of [potrjeniVProcesu, odprtiVProcesu]) for (const k of mn) if (k.startsWith(`${s.id}/`)) mn.delete(k);
    pozabiSlikeNaloge(s.id); // naloga 21 (N6)
    pozabiStanjePriklopaNaloge(s.id);
    zadnjeNapakeBranja.delete(s.id);
    // N7: kje so spremembe z Lininega zaslona, ki niso v izvirnikih; lastnik to izve v koncnem porocilu
    const kje = await neshranjenoPoNalogi(s.id);
    if (kje) {
      besedilo = `${besedilo}\n\n${kje}`;
      s.odgovor = s.odgovor ? `${s.odgovor}\n\n${kje}` : kje; // dogodek pot skrajsa, zato jo tudi ustavljena naloga pove v porocilu
    }
    koncujejo.add(s.id);
    const odgovori = odgovoriLastnika(s).lastnik;
    // slepi pregled 53 #4: primer, ki je prisel po zadnjem krogu, ni uporabljen - lastnik to vidi v dogodkih
    for (const p of popravkiMedDelom.get(s.id) ?? []) await zapomniBesede(s, p.celo, dokazan(p)); // prepoved velja tudi za nadaljevanje
    if (popravkiMedDelom.delete(s.id)) dogodek(s, "vmesno", "Popravek je prišel po zadnjem koraku naloge in ni bil uporabljen.");
    if (primeriLastnika.delete(s.id)) dogodek(s, "vmesno", "Primer je prišel po zadnjem koraku naloge in ni bil uporabljen.");
    // naloga 40: konec naloge (uspeh, napaka, preklic, meja, izklop) sprosti Lina-Kernel; zadnja naloga ga ugasne
    if (await sprostiKernel(s.id).catch(() => false)) dogodek(s, "vmesno", SPOROCILO_UGASNILA);
    dogodek(s, faza === "koncano" ? "konec" : "napaka", besedilo);
    koncajTekVLini(root, s.id, faza === "koncano");
    if (ucinki.zunanji) delete s.narocilo;
    // pred zapisom konca naloge: nadaljevanje takoj za njim mora ze vedeti, kaj je bilo poslano in (N2) izid katerih korakov ni znan
    if (s.projekt) await import("./projekt.server.ts").then((m) => m.zapomniKonecNaloge(root, s.projekt!, { ucinki, odgovori, neznani: [...new Set(nerazreseni(s).map((x) => x.ime))] })).catch(() => undefined);
    try {
      await zapisi(s);
      // dnevnik dela ne sme ustaviti konca naloge
      await import("./dnevnik-dela.server.ts").then((m) => m.zabeleziDelo(root, s, (ime) => register.get(ime)?.razred)).catch(() => undefined);
    } finally {
      // po zapisu faza na disku je koncna; odgovorLastnika jo prebere sam
      koncujejo.delete(s.id);
    }
    // vsak konec naloge zapre tudi projekt (sodnik ga je ob uspehu ze zaprl; oznacNiNarejeno koncanega ne spremeni), sicer bi
    // kartica in telefon cakala projekt, ki ga nihce vec ne izvaja
    if (s.projekt) {
      const rp = razlog === "preklic" ? "ustavil" : razlog === "koraki" || razlog === "zetoni" || razlog === "cas" || razlog === "dnevna-meja" ? "meja" : "napaka";
      await import("./projekt.server.ts")
        .then((m) => m.oznacNiNarejeno(root, s.projekt!, rp, s.id))
        .catch(() => undefined);
      // ne čaka: novo delo se ne sme začeti znotraj vrste naloge, ki se končuje
      o.obKoncuProjekta?.(s.projekt);
    }
    const u = await ucenjeZa(s);
    if (u) {
      const izid = faza === "koncano" && razlog === "dosezeno" ? "uspeh" : faza === "koncano" ? "nepopolno" : "neuspeh";
      // naloga 19: izkusnja vsakega orodja (uspehi, napake, cas) za LearnHarness
      const imena = [...new Set([...s.delovalo, ...s.ni])];
      const orodja = imena.map((ime) => ({ ime, ok: s.delovalo.filter((x) => x === ime).length, napak: s.ni.filter((x) => x === ime).length, ms: Math.round(s.casiOrodij?.[ime] ?? 0) }));
      // NALOGA-57: polja binarne izkusnje iz stanja naloge (kode in stevila; veriga iz zaporedja izidov orodij, samo imena iz registra)
      const veriga = s.sporocila.flatMap((x) => (x.vloga === "orodje" && register.has(x.ime) && x.ime !== IME_ZAKLJUCKA ? [x.ime] : [])).filter((x, i, a) => x !== a[i - 1]);
      const { jeIdMozganov } = await import("./izkusnje-zapis.server.ts");
      const izbrani = mozganiNaloge.get(s.id) ?? "neznano";
      // model z nenavadnim imenom (npr. lastni ponudnik) ne sme izgubiti zapisa: »neznano«
      const mozgani = jeIdMozganov(izbrani) ? izbrani : "neznano";
      const { oceniModel } = await import("./izbira-mozganov.ts");
      const j = mozgani.indexOf("|");
      podatkiUcenja.set(s.id, {
        naloga: s.id, tip: s.tip, cilj: s.cilj, stopnja: "zahtevno", mozgani, veriga, zetoni: s.poraba.vhod + s.poraba.izhod, ms: s.casMs,
        cena: j > 0 ? oceniModel(mozgani.slice(0, j) as Parameters<typeof oceniModel>[0], mozgani.slice(j + 1)).cena : 2, okuzeno: s.okuzeno, znanje: s.enoteUcenja.length > 0,
        zavrnjenih: zavrnitveLastnika.get(s.id) ?? 0,
      });
      try {
        await u.poNalogi({ tip: s.tip, izid, delovalo: [...new Set(s.delovalo)], ni: [...new Set(s.ni)], orodja, razlog: String(razlog ?? faza), koraki: s.koraki, naloga: s.id, cas: iso() }).catch(() => undefined);
      } finally {
        podatkiUcenja.delete(s.id);
      }
    }
    klicNaloge.delete(s.id);
    mozganiNaloge.delete(s.id);
    zavrnitveLastnika.delete(s.id);
  };

  /** NALOGA-76: poti zapisa (ne za samo bralna orodja) in ali orodje zavezo preveri samo (Kernel). */
  const moznostiVrat = (s: StanjeNaloge, orodje: OrodjeOrkestratorja, a: Record<string, unknown>) =>
    // samo bralno orodje (iskanje, branje strani) nima ucinka, za katerega bi veljali vzorci ukazov: samo »Ustavi vse«
    // NALOGA-92: zapis cele datoteke gre skozi vrata prepisa tudi pri orodju, ki zavezo preveri samo (kernel_zapisi)
    ({ pisePoti: orodje.samoBere ? [] : potiIzArgumentov(a), bere: orodje.samoBere === true, samoUstavitev: orodje.zavezaVOrodju === true || orodje.samoBere === true, prepis: orodje.prepisCele?.(a) ?? null, odrezanaBranja: s.odrezanaBranja ?? [], izhodiscaPrepisov: s.izhodiscaPrepisov ?? {}, izhodiscaPolna: Object.keys(s.izhodiscaPrepisov ?? {}).length >= NAJVEC_ODREZANIH || (s.odrezanaBranja?.length ?? 0) >= NAJVEC_ODREZANIH });
  /** NALOGA-92: prvo stanje datoteke pred prepisom v tej nalogi ostane izhodisce (zapise se z nalogo). */
  const zapomniIzhodisce = (s: StanjeNaloge, v: { prepisStanje?: { pot: string; velikost: number; vrstic: number; sha256: string } } | null) => {
    const p = v?.prepisStanje;
    if (!p || s.izhodiscaPrepisov?.[p.pot] || Object.keys(s.izhodiscaPrepisov ?? {}).length >= NAJVEC_ODREZANIH) return;
    s.izhodiscaPrepisov = { ...s.izhodiscaPrepisov, [p.pot]: { velikost: p.velikost, vrstic: p.vrstic, sha256: p.sha256 } };
  };
  /** NALOGA-92: lastnik je potrdil prepis s stevilkami - novo stanje datoteke je novo izhodisce (sicer bi vsak droben popravek vprasal). */
  const ponastaviIzhodisce = (s: StanjeNaloge, v: { prepisStanje?: { pot: string } } | null) => {
    const p = v?.prepisStanje?.pot;
    if (p && s.izhodiscaPrepisov?.[p]) s.izhodiscaPrepisov = Object.fromEntries(Object.entries(s.izhodiscaPrepisov).filter(([x]) => x !== p));
  };

  /** T-11: izjava velja samo za stanje, v katerem je bila dana; nova izjava po novem krogu ni ponovljen klic. */
  const razveljaviIzjavo = (s: StanjeNaloge) => {
    delete s.ponovitve[odtisKlica(IME_ZAKLJUCKA, {})];
    delete s.izjava;
  };

  /** N2: izid koraka z ucinkom ni znan (rok, prekinitev, ponovni zagon). N5: lastnik v dogodkih vidi »izid neznan«, ne »ni uspelo«. */
  const zapomniNegotov = (s: StanjeNaloge, k: KlicOrodja) => {
    const orodje = register.get(k.ime);
    if (!orodje || orodje.razred === "branje" || orodje.samoBere) return;
    s.negotovi = [...(s.negotovi ?? []).filter((x) => x.id !== k.id), { id: k.id, ime: k.ime, odtis: odtisKlica(k.ime, k.argumenti), korak: s.koraki, cilji: ciljiKlica(k.argumenti) }].slice(-NAJVEC_NEGOTOVIH);
    delete s.ponovitve[KLJUC_NEGOTOVIH];
    dogodek(s, "vmesno", `Izid neznan: korak ${k.ime} je bil poslan, a ni znano, ali se je izvedel. Pred ponovitvijo ga je treba preveriti.`, { orodje: k.ime, klicId: k.id });
  };
  /** N4: naloga je kaj izvedla, porocilo (ali dokaz ocene) pa ne navaja nobenega uspesnega izida orodja iz tega teka. */
  const brezIzidaOrodij = (s: StanjeNaloge, porocilo: string, dokaz = ""): boolean => {
    if (!s.delovalo.some((i) => { const x = register.get(i); return !!x && x.razred !== "branje" && !x.samoBere; })) return false;
    const izidi = s.sporocila.flatMap((m) => (m.vloga === "orodje" && !m.napaka && !m.odlozeno && m.ime !== IME_ZAKLJUCKA && typeof m.rezultat === "string" ? [m.rezultat] : m.vloga === "uporabnik" && m.izid && !m.izid.napaka ? [m.besedilo] : []))
      .map((x) => x.split("\n").filter((v) => !/^(?:<<<|>>>)/.test(v)).join("\n")); // brez ovojnice ovijPodatek
    // orodje, ki uspe z »ok«, nima cesa navesti
    return izidi.some((x) => x.trim().length >= 8) && !dokazIzOrodij(dokaz, porocilo, izidi);
  };
  const nerazreseni = (s: StanjeNaloge) => (s.negotovi ?? []).filter((x) => !x.preverjen);
  /** Kaj je naloga pustila za seboj. Korak z neznanim izidom steje kot izveden: drugega posiljanja nikoli ne zahtevamo. */
  const ucinkiTeka = (s: StanjeNaloge): UcinkiNaloge => {
    const neznan = new Set((s.negotovi ?? []).map((x) => x.id));
    const sporocila = s.sporocila.map((m) => (m.vloga === "orodje" && neznan.has(m.id) ? { ...m, napaka: false } : m.vloga === "uporabnik" && m.izid?.id && neznan.has(m.izid.id) ? { ...m, izid: { ...m.izid, napaka: undefined } } : m));
    return ucinkiNaloge({ sporocila }, (ime) => (register.get(ime)?.samoBere ? "branje" : register.get(ime)?.razred));
  };
  /**
   * Kaj je lastnik povedal med nalogo, po vrsti: odgovori na vprasanja ({ naVprasanje }, tudi primer vhod -> izhod) in dopolnila med delom (niz).
   * Odgovor z naprave brez podpisa lastnika je podatek in narocila ne spremeni. pisal: model je lastnika vprasal ali pa je lastnik kar koli napisal (tudi »da« in
   * sporocilo, ki ga model se ni dobil); po tem Lina dejanja ne zahteva z opominom.
   */
  const odgovoriLastnika = (s: StanjeNaloge): { lastnik: SporociloLastnika[]; pisal: boolean } => {
    const vsi = s.sporocila.flatMap((m): Array<SporociloLastnika | null> => {
      const odgovor = m.vloga === "orodje" && m.ime === "vprasaj_lastnika" ? String(m.rezultat) : null;
      const b = odgovor ?? (m.vloga === "uporabnik" && !m.izid ? m.besedilo : "");
      const zacetek = [ODGOVOR_LASTNIKA, PRIMER_LASTNIKA].find((z) => b.startsWith(z));
      if (!zacetek) return odgovor === null ? [] : [null];
      const besede = b.slice(zacetek.length).trim();
      return [odgovor === null && zacetek === ODGOVOR_LASTNIKA ? besede : { naVprasanje: besede }];
    });
    return { lastnik: vsi.flatMap((x) => x ?? []), pisal: vsi.length > 0 || primeriLastnika.has(s.id) || popravkiMedDelom.has(s.id) };
  };
  /** Porocilo z resnicnim stavkom (opombaBrezUcinka), ce trdi poslano, objavljeno ali placano brez orodja; naloga kode brez lastnikovih besed ostane, kot je. */
  const zOpombo = async (s: StanjeNaloge, ucinki: UcinkiNaloge, porocilo: string): Promise<string> => {
    const odgovori = odgovoriLastnika(s).lastnik;
    if (s.projekt) return import("./projekt.server.ts").then((m) => m.zOpomboKroga(root, s.projekt!, porocilo, ucinki, odgovori)).catch(() => porocilo);
    const opomba = s.narocilo ? opombaBrezUcinka(zOdgovori([s.narocilo], odgovori), ucinki, await poAnglesko(), porocilo) : "";
    return opomba ? `${porocilo}\n\n${opomba}` : porocilo;
  };
  const poAnglesko = async (): Promise<boolean> => (await import("./jezik.server.ts").then((m) => m.razresiJezikUporabnika(root)).catch(() => "sl")) === "en";
  /** Tik pred prosnjo za dejanje: dosedanji odgovor ostane v zgodovini, ne v s.odgovor (kartica bi ob cakanju na potrditev ze kazala »poslano«). */
  const zapomniPredOpominom = (s: StanjeNaloge, odgovor: string) => {
    s.ponovitve[KLJUC_OPOMINA] = s.sporocila.length - 1;
    s.sporocila[s.sporocila.length - 1] = { vloga: "asistent", besedilo: odgovor };
    s.odgovor = null;
    if (s.ponovitve[KLJUC_PROSNJE_IZJAVE]) s.ponovitve[KLJUC_PROSNJE_IZJAVE] = 1; // porocilo je sveze
  };
  const predOpominom = (s: StanjeNaloge): string | null => {
    const m = s.sporocila[s.ponovitve[KLJUC_OPOMINA] ?? -1];
    return (m?.vloga === "asistent" && m.besedilo) || null;
  };

  /** Izid klica gre v zgodovino kot podatek; vbrizg okuzi nalogo. */
  const dodajIzid = async (s: StanjeNaloge, k: KlicOrodja, izid: { ok: boolean; besedilo: string; odLastnika?: boolean; /** lastnik na vprasanje ni odgovoril (rok) */ brezOdgovora?: boolean; zaupno?: boolean; brezPodatkov?: true; nenalozeno?: true; /** vrinjena navodila, ki jih je orodje ze odstranilo iz besedila */ vbrizg?: string[] }, pozno = false) => {
    if (k.ime !== IME_ZAKLJUCKA || !izid.ok) razveljaviIzjavo(s);
    // N2: korak z neznanim izidom razresi samo branje o ISTEM dejanju ali pravi lastnikov odgovor, oboje zahtevano v poznejsem krogu, ko je model
    // za neznan izid ze vedel (kaj je videl, presodi model; ponovitev vseeno potrdi lastnik)
    const bere = register.get(k.ime)?.razred === "branje" || (k.ime === "kernel_ukaz" && jeBralniUkaz(k.argumenti.ukaz));
    const razreseni = !izid.ok || pozno || izid.brezOdgovora ? [] : nerazreseni(s).filter((x) => (x.korak ?? -1) < s.koraki && (izid.odLastnika || (bere && branjePreveri(x, k, izid.besedilo))));
    if (razreseni.length) {
      for (const x of razreseni) delete s.ponovitve[x.odtis]; // po preverbi je klic nov poskus, ne ponavljanje
      s.negotovi = s.negotovi!.map((x) => (razreseni.includes(x) ? { ...x, preverjen: true as const } : x));
      dogodek(s, "vmesno", `Korak z neznanim izidom je preverjen (${izid.odLastnika ? "odgovor lastnika" : k.ime}).`, { orodje: k.ime, klicId: k.id });
    }
    const sejaZipa = k.ime === "odpri_zunanjo_kodo" && izid.ok ? /^Zunanja koda iz ZIP arhiva uspesno odprta v sejo (zk-[0-9a-f]{16})\./.exec(izid.besedilo)?.[1] : undefined;
    if (sejaZipa) s.sejeZipa = [...(s.sejeZipa ?? []), sejaZipa].slice(-20);
    if (k.ime !== IME_ZAKLJUCKA && s.ponovitve[KLJUC_PROSNJE_IZJAVE]) s.ponovitve[KLJUC_PROSNJE_IZJAVE] = 2;
    // besedilo lastnika (odgovor na vprasanje) ni nezaupan podatek: brez ovojnice in brez zaznave (lastnik ne okuzi svoje naloge)
    // dolg izid ostane cel lokalno (izpisi-orodij, zamisel context-mode): model dobi zacetek, konec in oznako za isci_v_izpisu
    const ovito = izid.odLastnika ? { besedilo: izid.besedilo, vbrizg: [] as string[] } : ovijPodatek(k.ime, await shraniIzpis(root, s.id, k.id, izid.besedilo), zakrijZnaneSkrivnosti);
    // orodje je sumljive vrstice odstranilo, vir pa je vseeno sovrazen (vrstica, ki je vzorci ne poznajo, je lahko ostala): naloga je okuzena
    if (izid.vbrizg?.length) ovito.vbrizg = [...new Set([...ovito.vbrizg, ...izid.vbrizg])];
    if (ovito.vbrizg.length && !s.okuzeno) {
      s.okuzeno = true;
      const vpliv = ovito.vbrizg.some((x) => x.startsWith("vplivanje-"));
      dogodek(s, "napaka", `V izidu orodja je zaznano ${vpliv ? "poskus vplivanja (Linina zaveza c)" : "vrinjeno navodilo"} (${ovito.vbrizg.join(", ")}); od zdaj vsa tvegana orodja cakajo potrditev.`, { orodje: k.ime, klicId: k.id });
    }
    const zaupno = izid.ok && izid.zaupno && !ovito.vbrizg.length;
    if (pozno) {
      // naloga 49: klic k.id ima ze (zacasni) izid; pravi izid odlozenega klica pride kot novo sporocilo z oznako izida (varovala ga stejejo)
      s.sporocila.push({ vloga: "uporabnik", besedilo: `Izid ODLOZENEGA koraka ${k.ime} (klic ${k.id}), ki ga je zdaj ${izid.ok ? "izvedla koda po lastnikovi potrditvi" : "koda zakljucila brez izvedbe"}:\n${ovito.besedilo}`, izid: { ime: k.ime, id: k.id, ...(zaupno ? { zaupno: true as const } : {}), ...(izid.ok ? {} : { napaka: true as const }) } });
    } else {
      s.sporocila.push({ vloga: "orodje", id: k.id, ime: k.ime, rezultat: ovito.besedilo, ...(izid.ok ? {} : { napaka: true }), ...(zaupno ? { zaupno: true } : {}), ...(izid.brezPodatkov ? { brezPodatkov: true as const } : {}), ...(izid.nenalozeno ? { nenalozeno: true as const } : {}) });
    }
    // pregled V1: samo imena iz registra (ime neznanega orodja izbere model in bi sicer slo v trajno izkusnjo)
    // vitki nacin: zavrnjen nenalozen klic ni izkusnja orodja (ni se izvedel)
    // poglej_v_kontekst ne gre v stanje: starejsa Lina bi stanje z neznanim orodjem zavrnila
    if (register.has(k.ime) && !izid.nenalozeno && k.ime !== "poisci_orodja" && k.ime !== IME_ZAKLJUCKA && k.ime !== IME_KONTEKSTA) (izid.ok ? s.delovalo : s.ni).push(k.ime);
    s.odprti = s.odprti.filter((x) => x.id !== k.id);
    await zabeleziKorak(root, s, k.id, izid.besedilo);
    dogodek(s, "izid-orodja", `${izid.ok ? "uspeh" : "napaka"}: ${izid.besedilo.slice(0, 200)}`, { orodje: k.ime, klicId: k.id });
    void vDnevnik(s, { vrsta: "klic", orodje: k.ime, klic: k.id, odtis: odtisKlica(k.ime, k.argumenti), ok: izid.ok, znakov: izid.besedilo.length });
    const u = izid.nenalozeno ? null : await ucenjeZa(s);
    if (u) {
      const p = await u.poKoraku({ tip: s.tip, korak: s.koraki, orodje: k.ime, ok: izid.ok, dolzina: izid.besedilo.length }).catch(() => null);
      if (p?.razumevanje === "dvom") dogodek(s, "ucenje", `Preverba koraka: ${p.opomba.slice(0, 200)}`, { orodje: k.ime });
    }
  };

  /** Zastavi vprasanje v skupni vrsti in ob odgovoru nadaljuje (odgovor se obdela v vrsti naloge). */
  const zastavi = (s: StanjeNaloge, orodje: string, vnos: Record<string, unknown>) => {
    const { id, odgovor } = zastaviVprasanjeVLini(root, s.id, orodje, vnos, rokVprasanja);
    void odgovor.then((odg) => vVrsti(s.id, () => poOdgovoru(s.id, id, odg))).then((st) => { if (st && st.faza === "tece") void teci(s.id).catch(() => undefined); }).catch(() => undefined);
    return id;
  };

  /** Lastnikove besede naloge po vrsti (dovoljenje iz naročila); projekt jih hrani tudi za nadaljevanje. */
  const zapomniBesede = async (s: StanjeNaloge, beseda: string, dokazano: boolean | "iskanje" = true) => {
    if (s.projekt) await (await import("./projekt.server.ts")).dodajBesedeProjektu(root, s.projekt, beseda, dokazano);
    else s.besede = dodajBesede(s.besede, beseda, dokazano);
  };

  /** Vprašanje o iskanju po spletu pove, kaj vse »da« dovoli; natanko to se zapiše med lastnikove besede. */
  const obsegVprasanja = async (k: KlicOrodja) => obsegPotrditve(k.ime, await (await import("./jezik.server.ts")).razresiJezikUporabnika(root));
  const zapomniPotrjeno = async (s: StanjeNaloge, k: KlicOrodja) => {
    const potrjeno = potrjenoIskanje(k);
    if (potrjeno !== null) await zapomniBesede(s, potrjeno, "iskanje");
  };

  const odobriBranje = (s: StanjeNaloge, k: KlicOrodja) => {
    branjeOdobreno.add(s.id);
    dogodek(s, "korak-zacet", "Lastnik je dovolil branje za to nalogo (seznami in velikosti datotek, map in diskov); vse drugo vprašam posebej.", { orodje: k.ime, klicId: k.id });
  };

  const poOdgovoru = async (nalogaId: string, vprasanjeId: string, odg: OdgovorVLini): Promise<StanjeNaloge | null> => {
    const s = await beriZaPisanje(nalogaId);
    if (!s || !s.cakanje || s.cakanje.vprasanjeId !== vprasanjeId) return null;
    const k = s.odprti.find((x) => x.id === s.cakanje!.klicId);
    if (!k) return null;
    if (s.faza === "caka-potrditev") {
      s.cakanje = null;
      s.faza = "tece";
      if (odg.dovoli) {
        // »da« za branje terminala (orca seznam/preberi) ne odobri nadaljnjega pisanja v terminal: lastnik mora videti prvo besedilo (slepi pregled 4 N6)
        const branjeOrce = k.ime === "orca" && (k.argumenti.dejanje === "seznam" || k.argumenti.dejanje === "preberi");
        const kljucKlica = register.get(k.ime)?.kljucEnojne?.(k.argumenti) ?? null;
        if (kljucKlica && !kljucKlica.startsWith('["poslji-kratko"')) s.potrjeniKljuci = [...new Set([...(s.potrjeniKljuci ?? []), kljucKlica])].slice(-50);
        if (izbranoBranje.delete(vprasanjeId)) {
          odobriBranje(s, k);
        } else if (s.enojnaPotrditev && !s.okuzeno && !branjeOrce) {
          s.odobrenaNaloga = true;
          dogodek(s, "korak-zacet", `Lastnik je potrdil ${k.ime} (velja za varne korake te naloge; po branju datotek ali spleta in pred tveganimi koraki vprašam znova).`, { orodje: k.ime, klicId: k.id });
        } else {
          dogodek(s, "korak-zacet", `Lastnik je potrdil ${k.ime}.`, { orodje: k.ime, klicId: k.id });
        }
        k.zacet = true;
        potrjeniVProcesu.add(kljucPotrditve(s, k));
        await zapomniPotrjeno(s, k);
        await zapisi(s);
      } else {
        zavrnilLastnik(s, odg);
        if (!jeRokPotekel(odg)) await zapomniBesede(s, "ne");
        await dodajIzid(s, k, { ok: false, besedilo: jeRokPotekel(odg) ? BREZ_ODGOVORA_V_ROKU : `Lastnik dejanja ni dovolil (${odg.kdo}). ${odg.sporocilo}` });
        await zapisi(s);
      }
      return s;
    }
    if (s.faza === "caka-lastnika") {
      s.cakanje = null;
      s.faza = "tece";
      // odgovor »ne« na vprasanje (caka-lastnika) ni zavrnjen korak - ne steje kot popravek (slepi pregled 65 krog 2 #4)
      const odgovoril = odg.dovoli || odg.kdo === "lastnik" || odg.kdo.startsWith("naprava:");
      const besedilo = odg.dovoli ? `${ODGOVOR_LASTNIKA} da.` : odgovoril ? `${ODGOVOR_LASTNIKA} ne.` : "Lastnik ni odgovoril v roku.";
      // vprašanje o disku brez lastnikovega »da« NA RAČUNALNIKU (rok, »ne«, odgovor z naprave - lahko samodejen - ali vprašanje ni prišlo do lastnika): naloga se ustavi, narejeno ostane
      if (k.id.startsWith(PREDPONA_VPRASANJA_DISKA) && !(odg.dovoli && odg.kdo === "lastnik")) {
        await koncaj(s, "ustavljeno", "preklic", "Ustavljeno: na disku je premalo prostora in lastnik nadaljevanja ni potrdil. Narejeno delo ostane.");
        return s;
      }
      if (!odg.dovoli && !jeRokPotekel(odg)) await zapomniBesede(s, "ne");
      await dodajIzid(s, k, { ok: true, besedilo, odLastnika: true, brezOdgovora: !odgovoril });
      await zapisi(s);
      return s;
    }
    return null;
  };

  /**
   * Naloga 49: vprasanje za odlozen korak. Odgovor se zapise v pomnilnik (zanka ga pobere v naslednjem krogu, tudi ce prav tece);
   * ce naloga caka samo se odlozene korake, jo odgovor znova zazene.
   */
  const zastaviOdlozen = (s: StanjeNaloge, k: KlicOrodja, predogled?: string | null) => {
    const nalogaId = s.id;
    const { id, odgovor } = zastaviVprasanjeVLini(root, nalogaId, k.ime, vnosVprasanja(k.argumenti, undefined, predogled), rokVprasanja);
    void odgovor.then((odg) => {
      odlocitveOdlozenih.set(`${nalogaId}/${k.id}`, { vprasanjeId: id, odg });
      return vVrsti(nalogaId, () => poOdlozenem(nalogaId));
    }).then((st) => { if (st && st.faza === "tece") void teci(nalogaId).catch(() => undefined); }).catch(() => undefined);
    return id;
  };
  const imaOdlocitev = (s: StanjeNaloge, e: NonNullable<StanjeNaloge["odlozeni"]>[number]) => {
    const d = odlocitveOdlozenih.get(`${s.id}/${e.klic.id}`);
    return !!d && d.vprasanjeId === e.vprasanjeId;
  };
  const poOdlozenem = async (nalogaId: string): Promise<StanjeNaloge | null> => {
    const s = await beriZaPisanje(nalogaId);
    if (!s || KONCNE_FAZE.includes(s.faza)) {
      for (const k of odlocitveOdlozenih.keys()) if (k.startsWith(`${nalogaId}/`)) odlocitveOdlozenih.delete(k);
      return null;
    }
    // naloga caka samo se odlozene korake: odgovor jo zbudi (zanka izvede odobrene); sicer zanko odlocitev pocaka v pomnilniku
    if (s.faza === "caka-potrditev" && !s.cakanje && (s.odlozeni ?? []).some((e) => imaOdlocitev(s, e))) {
      s.faza = "tece";
      s.odgovor = null;
      await zapisi(s);
      return s;
    }
    return null;
  };

  /** En klic orodja z rokom in prekinitvijo (skupno za odprte in odlozene klice). */
  const izvediOrodje = async (s: StanjeNaloge, k: KlicOrodja, orodje: OrodjeOrkestratorja, potrjeno: boolean, signal: AbortSignal): Promise<IzidOrodja> => {
    const t0 = zdaj();
    const nova = novaDatoteka(k);
    let izid: IzidOrodja;
    try {
      // rok orodja: signal se prekine (orodje naj ga uposteva), izid je napaka; zanka ne visi na obeseni izvedbi
      const ac = new AbortController();
      const naPrekinitev = () => ac.abort();
      signal.addEventListener("abort", naPrekinitev, { once: true });
      let rok: ReturnType<typeof setTimeout> | undefined;
      // klic tujega orodja, ki se ni bil poslan, ima znan izid; r in abort sta v istem koraku, zato ga po tem ne more vec poslati
      const prekinjen = (napaka: string): IzidOrodja => (klicNiPoslan(ac.signal) ? { ok: false, napaka: `${napaka.replace(" (izid neznan)", "")} Klic ni bil poslan.` } : ({ ok: false, napaka, negotov: true } as IzidOrodja));
      try {
        // »Ustavi« med vrati in zacetkom: poslusalec na ze prekinjenem signalu se ne sprozi, orodje bi steklo; med to preverbo in izvedi ni cakanja
        izid = signal.aborted ? { ok: false, napaka: "Orodje je bilo prekinjeno. Klic ni bil poslan." } : await Promise.race([
          orodje.izvedi(k.argumenti, { nalogaId: s.id, klicId: k.id, signal: ac.signal, potrjeno, obvesti: (b) => dogodek(s, "vmesno", b, { orodje: k.ime, klicId: k.id }) }),
          new Promise<IzidOrodja>((r) => {
            rok = setTimeout(() => { r(prekinjen("Orodje ni koncalo v roku.")); ac.abort(); }, orodje.rokMs ?? ROK_ORODJA_MS);
            rok.unref?.(); // rok ne drzi procesa Line pri zaustavitvi
          }),
          // B2: Ustavi razresi dirko takoj, tudi ce orodje signala ne upošteva; izid po prekinitvi je neznan
          new Promise<IzidOrodja>((r) => {
            if (ac.signal.aborted) return r(prekinjen("Orodje je bilo prekinjeno (izid neznan)."));
            ac.signal.addEventListener("abort", () => r(prekinjen("Orodje je bilo prekinjeno (izid neznan).")), { once: true });
          }),
        ]);
      } finally {
        clearTimeout(rok);
        signal.removeEventListener("abort", naPrekinitev);
      }
    } catch (e) {
      izid = { ok: false, napaka: `Orodje ni uspelo: ${e instanceof Error ? e.message.slice(0, 200) : "napaka"}` };
    }
    if (jeNegotovIzid(izid) && orodje.razred !== "branje" && !orodje.samoBere) {
      zapomniNegotov(s, k);
      if ("ok" in izid && !izid.ok) izid = { ...izid, napaka: `${izid.napaka} Ali se je dejanje izvedlo, NI ZNANO: najprej preveri z bralnim orodjem ali vprasaj lastnika, ne ponavljaj na slepo.` };
    }
    if ("ok" in izid && izid.ok && (nova || izid.ustvarjene?.length)) s.ustvarjene = [...(s.ustvarjene ?? []), ...(nova ? [nova] : []), ...(izid.ustvarjene ?? [])].slice(-NAJVEC_USTVARJENIH);
    if ("ok" in izid && izid.ok && izid.najdene?.length) s.najdene = [...new Set([...(s.najdene ?? []), ...izid.najdene])].slice(-NAJVEC_USTVARJENIH);
    // samo po uspelem zapisu .py ali .sql: opomba o pogostih napakah gre modelu z izidom orodja
    const koda = "ok" in izid && izid.ok ? zapisanaKoda(k.ime, izid.rezultat) : null;
    if (koda && "ok" in izid && izid.ok) izid = { ...izid, rezultat: izid.rezultat + (await (koda.endsWith(".sql") ? preveriSql : preveriPython)(koda)) };
    // NALOGA-92: odrezano branje gre v stanje naloge (zapisano z nalogo, velja tudi po ponovnem zagonu)
    if ("ok" in izid && izid.ok && typeof izid.odrezano === "string") s.odrezanaBranja = [...(s.odrezanaBranja ?? []).filter((x) => x !== izid.odrezano), izid.odrezano].slice(-NAJVEC_ODREZANIH);
    s.casMs += Math.max(0, zdaj() - t0);
    if (k.ime !== IME_KONTEKSTA) s.casiOrodij = { ...s.casiOrodij, [k.ime]: (s.casiOrodij?.[k.ime] ?? 0) + Math.max(0, zdaj() - t0) };
    sled.zapisi(s, k, orodje.razred, potrjeno, Math.max(0, zdaj() - t0), izid);
    return izid;
  };

  /**
   * Naloga 69 (N54-1): ista napaka istega nebralnega orodja (tudi z drugimi argumenti), brez vmesnega uspeha TEGA orodja, je zastoj -
   * ustavi nalogo z razlogom, preden porabi proracun. Uspeh orodja njegove stevce napak pobrise; napaka bralnega orodja (»Pot ne
   * obstaja.«) je raziskovanje (slepi pregled #4). Klice se po VSAKI izvedbi (neposredni in odlozeni po potrditvi). Vrne true ob ustavitvi.
   */
  const zastoj = async (s: StanjeNaloge, k: KlicOrodja, orodje: OrodjeOrkestratorja, izid: IzidOrodja): Promise<boolean> => {
    if ("vmesno" in izid || "caka" in izid) return false;
    if (izid.ok) {
      for (const x of Object.keys(s.ponovitve)) if (x.startsWith(`napaka:${k.ime}:`)) delete s.ponovitve[x];
      return false;
    }
    if (orodje.razred === "branje") return false;
    const kljuc = `napaka:${k.ime}:${odtisKlica(k.ime, { napaka: izid.napaka })}`;
    s.ponovitve[kljuc] = (s.ponovitve[kljuc] ?? 0) + 1;
    if (s.ponovitve[kljuc]! < NAJVEC_ISTIH_NAPAK) return false;
    for (const x of [...s.odprti]) await dodajIzid(s, x, { ok: false, besedilo: "Ni izvedeno: naloga je ustavljena (zastoj)." });
    await koncaj(s, "ustavljeno", "ponovitev", `Ustavljeno (zastoj): orodje ${k.ime} je ${NAJVEC_ISTIH_NAPAK}-krat vrnilo isto napako: ${zakrijZnaneSkrivnosti(izid.napaka).slice(0, 300)} Brez spremembe okolja ne morem naprej (porabljenih žetonov: ${s.poraba.vhod + s.poraba.izhod}).`);
    return true;
  };

  /**
   * Steje slabe klice modela (neveljavni argumenti, klic puscen kot besedilo) brez vmesnega veljavnega odgovora; ob meji nalogo ustavi
   * in vrne true. Stevec ponastavi samo veljaven odgovor (klic orodja ali koncni odgovor), kot pri `zastoj` zgoraj: odrezan ali prazen
   * odgovor ni napredek, zato ga namenoma ne ponastavi (sicer bi izmenjava slab/odrezan tekla do meje proracuna).
   * [zadnji] opise samo zadnji slab klic; stevec je skupen obema vrstama, zato sporocilo vrste ne pripise vsem.
   */
  const slabKlicIzcrpan = async (s: StanjeNaloge, zadnji: string): Promise<boolean> => {
    s.ponovitve[KLJUC_SLABEGA_KLICA] = (s.ponovitve[KLJUC_SLABEGA_KLICA] ?? 0) + 1;
    if (s.ponovitve[KLJUC_SLABEGA_KLICA]! < NAJVEC_ISTIH_NAPAK) return false;
    await koncaj(s, "ustavljeno", "ponovitev", `Ustavljeno (zastoj): model je ${NAJVEC_ISTIH_NAPAK}-krat poslal slab klic orodja (neveljavni argumenti ali klic, zapisan kot besedilo) brez vmesnega veljavnega odgovora; nic od tega ni bilo izvedeno. Zadnji: ${zadnji}`);
    return true;
  };

  /**
   * Naloga 49: odlozeni koraki, o katerih je lastnik odlocil. »dovoli« = izvedba zdaj (potrjeno, en klic), izid kot novo sporocilo z
   * oznako izida; »zavrni« = izid »ni dovolil«, rok = »ni odgovoril« (T-8). Brez odlocitve korak caka naprej. Vrne true, ce je bil kak korak obdelan.
   */
  const izvediOdlozene = async (s: StanjeNaloge, signal: AbortSignal): Promise<boolean> => {
    let obdelano = false;
    for (const e of [...(s.odlozeni ?? [])]) {
      if (signal.aborted) return obdelano;
      if (!imaOdlocitev(s, e)) continue;
      const kljuc = `${s.id}/${e.klic.id}`;
      const { odg } = odlocitveOdlozenih.get(kljuc)!;
      odlocitveOdlozenih.delete(kljuc);
      const k = e.klic;
      const orodje = register.get(k.ime);
      obdelano = true;
      if (!odg.dovoli || !orodje) {
        zavrnilLastnik(s, odg);
        if (!odg.dovoli && !jeRokPotekel(odg)) await zapomniBesede(s, "ne");
        s.odlozeni = (s.odlozeni ?? []).filter((x) => x !== e);
        dogodek(s, "izid-orodja", `Odlozeni korak ni izveden (${odg.kdo || "rok"}).`, { orodje: k.ime, klicId: k.id });
        await dodajIzid(s, k, { ok: false, besedilo: jeRokPotekel(odg) ? BREZ_ODGOVORA_V_ROKU : `Lastnik odlozenega koraka ni dovolil (${odg.kdo}); korak NI izveden. ${odg.sporocilo}` }, true);
        await zapisi(s);
        continue;
      }
      // NALOGA-76: lastnik je potrdil, a med tem je morda »Ustavi vse« - vrata tudi pred odlozenim korakom
      const vrataOdlog = orodje.razred === "branje" ? null : await vrataDejanja(root, "orkestrator", ...razdeliArgumente(k.ime, k.argumenti), moznostiVrat(s, orodje, k.argumenti));
      zapomniIzhodisce(s, vrataOdlog);
      // NALOGA-92: lastnik je potrdil obicajno vprasanje; ce vrata zdaj vprasajo (datoteka se je medtem spremenila), korak ni izveden
      if (vrataOdlog?.odlocitev === "vprasaj") {
        s.odlozeni = (s.odlozeni ?? []).filter((x) => x !== e);
        dogodek(s, "napaka", `Odlozeni korak ni izveden: ${vrataOdlog.besedilo}`, { orodje: k.ime, klicId: k.id });
        await dodajIzid(s, k, { ok: false, besedilo: "Odlozeni korak NI izveden: od lastnikove potrditve se je stanje spremenilo in korak potrebuje novo vprasanje. Ce je se potreben, ga poklici znova." }, true);
        await zapisi(s);
        continue;
      }
      if (vrataOdlog?.odlocitev === "zavrni") {
        s.odlozeni = (s.odlozeni ?? []).filter((x) => x !== e);
        dogodek(s, "napaka", `Zavrnjeno: ${vrataOdlog.besedilo}`, { orodje: k.ime, klicId: k.id });
        await dodajIzid(s, k, { ok: false, besedilo: `Odlozeni korak NI izveden. ${vrataOdlog.besedilo}` }, true);
        await zapisi(s);
        continue;
      }
      // pisi naprej: po ponovnem zagonu je izid odlozenega klica neznan (ne ponovi ga)
      e.zacet = true;
      if (e.vprasanjeId && izbranoBranje.delete(e.vprasanjeId)) odobriBranje(s, k);
      else dogodek(s, "korak-zacet", `Lastnik je potrdil odlozeni korak ${k.ime}.`, { orodje: k.ime, klicId: k.id });
      await zapomniPotrjeno(s, k);
      await zapisi(s);
      const zunajMap = await zapisZunajMap(root, k);
      const izid = await zNajdenimi(zunajMap && "odpre" in zunajMap ? [zunajMap.odpre] : [], () => izvediOrodje(s, k, orodje, true, signal));
      s.odlozeni = (s.odlozeni ?? []).filter((x) => x !== e);
      if ("vmesno" in izid) await dodajIzid(s, k, { ok: true, besedilo: izid.vmesno }, true);
      else if ("caka" in izid) await dodajIzid(s, k, { ok: false, besedilo: "Odlozeni korak bi moral cakati (lastnik ali pomocnik); ni izveden do konca. Ponovi ga kot nov korak." }, true);
      else {
        const zaupno = izid.ok && orodje.zaupenIzid ? await orodje.zaupenIzid(k.argumenti, { nalogaId: s.id }).catch(() => false) : false;
        await dodajIzid(s, k, izid.ok ? { ok: true, besedilo: izid.rezultat, zaupno, vbrizg: izid.vbrizg } : { ok: false, besedilo: izid.napaka, vbrizg: izid.vbrizg }, true);
      }
      await zapomniDrevoPoTeku(s, k);
      zapomniIzidPoTeku(s, k, orodje, izid);
      dogodek(s, "korak-koncan", `${k.ime} (odlozeni korak)`, { orodje: k.ime, klicId: k.id });
      // prekinitev ni neuspel poskus: razlog konca pove ustavi(); uspeh ob njej pa stevec napak vseeno ponastavi
      if (!(signal.aborted && "napaka" in izid) && (await zastoj(s, k, orodje, izid))) return true;
      await zapisi(s);
    }
    return obdelano;
  };

  /** Sporočilo, ki ga naloga še ni prebrala, je lahko prepoved. */
  const novoSporocilo = (s: StanjeNaloge): boolean => popravkiMedDelom.has(s.id) || primeriLastnika.has(s.id);
  const presojaKoraka = (s: StanjeNaloge, signal: AbortSignal, samoZadrzek = false) =>
    presojevalec(() => klicModela ?? privzetiKlicModela(root, undefined, s.id), signal, s, imaPodatke(s), undefined, samoZadrzek);
  /**
   * Lastnik 22. 12. 2026: kar naročilo pričakuje (povedana mapa ali datoteka, splet, opomnik), nima svojega vprašanja; izid vira, ki ga je povedal,
   * ni podtaknjen. Kliče se samo, ko bi Lina vprašala; brisanje, ukazi, pošiljanje in izguba vrstic vprašajo naprej.
   */
  const dovoljenoZNarocilom = async (s: StanjeNaloge, k: KlicOrodja, signal: AbortSignal, izgubaVrstic: boolean, zadrzi: () => ReturnType<typeof zadrzano>): Promise<string | null> => {
    const narocilo = novoSporocilo(s) ? null : await narociloNaloge(root, s);
    if (!narocilo) return null;
    const izidi = izidiSKlici(s);
    const pricakovani = new Set<SporociloOrodja>([...izidi.filter((x) => narocilo.pricakovan(x)).map((x) => x.izid), ...s.sporocila.filter((m) => m.vloga === "uporabnik" && m.izid?.id === "prejsnji")]);
    if (nezaupanoPoLastniku(s, pricakovani) || (!narocilo.vidiVse && (await zadrzi()) === "presoja")) return null;
    // pogovorni stavek presodi model v ločenem klicu: vidi samo lastnikova sporočila in opis koraka
    const kaj = await narocilo.odloci(k, izidi, izgubaVrstic, presojaKoraka(s, signal));
    return signal.aborted || novoSporocilo(s) ? null : kaj;
  };

  /** »Preglej disk« je lastnikovo »Dovoli branje« za to nalogo (seznami in velikosti); vsak drug razlog za vprasanje ostane. */
  const pregledNarocen = async (s: StanjeNaloge): Promise<boolean> =>
    !popravkiMedDelom.has(s.id) && !primeriLastnika.has(s.id) && pricakujeOrodje((await besedeNaloge(root, s)).besede ?? [], "branje_diska");

  /** Izvede odprte klice po vrsti; vrne false, ce naloga caka ali je ustavljena. */
  const izvediOdprte = async (s: StanjeNaloge, signal: AbortSignal): Promise<boolean> => {
    while (s.odprti.length) {
      if (signal.aborted) return false;
      const k = s.odprti[0]!;
      const orodje = register.get(k.ime);
      if (!orodje) {
        await dodajIzid(s, k, { ok: false, besedilo: `Orodje ${k.ime.slice(0, 64)} ne obstaja. Dovoljena orodja: ${[...register.keys()].join(", ")}.`, brezPodatkov: true });
        continue;
      }
      // vitki nacin: orodje zunaj jedra, ki ga model ni nalozil, se NE izvede (model ni videl njegove sheme). Definicija se nalozi, da je
      // klic v zgodovini deklariran; ponovljen klic gre skozi vsa ista vrata (zavrnitev, zaveza, potrditev, okuzba) kot vsako orodje.
      if (s.nalozenaOrodja && !jedro.has(k.ime) && !s.nalozenaOrodja.includes(k.ime)) {
        s.nalozenaOrodja.push(k.ime);
        await dodajIzid(s, k, { ok: false, besedilo: `Ni izvedeno: orodje ${k.ime} ni bilo nalozeno (vitki nacin; orodja najdes s ${IME_ISKANJA_ORODIJ}). Njegova definicija je zdaj nalozena: preveri parametre in ga poklici znova, ce ga res potrebujes.`, brezPodatkov: true, nenalozeno: true });
        continue;
      }
      const napaka = preveriArgumente(orodje.definicija.parametri, k.argumenti);
      if (napaka) {
        await dodajIzid(s, k, { ok: false, besedilo: `Napacni argumenti: ${napaka}.`, brezPodatkov: true });
        continue;
      }
      if (k.ime === IME_ISKANJA_ORODIJ) {
        // samo branje registra; izid sestavi Lina iz imen in opisov (poizvedbe ne ponovi), nalozena orodja gredo v podpisano stanje
        const najdena = poisciOrodja(definicije.filter((d) => !jedro.has(d.ime)), String(k.argumenti.poizvedba));
        if (s.nalozenaOrodja) for (const d of najdena) if (!s.nalozenaOrodja.includes(d.ime)) s.nalozenaOrodja.push(d.ime);
        await dodajIzid(s, k, najdena.length
          ? { ok: true, besedilo: `Nalozena orodja (na voljo od naslednjega koraka):\n${najdena.map((d) => `- ${d.ime}: ${d.opis.slice(0, 160)}`).join("\n")}` }
          : { ok: true, besedilo: "Ni ujemanja. Poskusi z drugimi kljucnimi besedami (npr. »apk«, »naprava«, »okno«, »commit«, »slack«)." });
        dogodek(s, "korak-koncan", `${IME_ISKANJA_ORODIJ}: ${najdena.map((d) => d.ime).join(", ") || "brez ujemanja"}`, { orodje: k.ime, klicId: k.id });
        await zapisi(s);
        continue;
      }
      // NALOGA-76: »Ustavi vse« in Linina zaveza pred vsakim orodjem z ucinkom; zavrnitve ne odpravi niti lastnikova potrditev
      const vrata = orodje.razred === "branje" ? null : await vrataDejanja(root, "orkestrator", ...razdeliArgumente(k.ime, k.argumenti), moznostiVrat(s, orodje, k.argumenti));
      zapomniIzhodisce(s, vrata);
      // NALOGA-99: zavrnitev orodja (npr. Kernel: pot v varovala) prehiti vsa vprasanja (prepis, okuzba, potrditev); napaka presoje = zavrni (kot vrata)
      const zunajMap = await zapisZunajMap(root, k);
      const zavrnitev = vrata?.odlocitev === "zavrni" ? null
        : await orodje.zavrnitevZa?.(k.argumenti).catch(() => "Presoja orodja ni uspela; dejanje ni izvedeno.") ?? (zunajMap && "napaka" in zunajMap ? zunajMap.napaka : null);
      if (vrata?.odlocitev === "zavrni" || zavrnitev) {
        const razlog = zavrnitev ?? vrata!.besedilo;
        potrjeniVProcesu.delete(kljucPotrditve(s, k));
        await dodajIzid(s, k, { ok: false, besedilo: `Ni izvedeno. ${razlog} Tega dejanja ne ponavljaj in ga ne opisi kot opravljenega.` });
        dogodek(s, "napaka", `Zavrnjeno: ${razlog}`, { orodje: k.ime, klicId: k.id });
        await zapisi(s);
        if (vrata?.ustavljeno) {
          await koncaj(s, "ustavljeno", "preklic", "Ustavljeno: lastnik je ustavil vse (»Ustavi vse«).");
          return false;
        }
        continue;
      }
      const lastni = await izidiLastneMape(root, s, k).catch(() => null);
      const nezaupano = nezaupanoPoLastniku(s, lastni);
      // v svoji sveži mapi popravlja lastno kodo (prejšnja različica se shrani): izgubljene vrstice tam niso vprašanje
      const lastenPrepis = lastni !== null && !nezaupano && !!vrata?.razlogi.length && vrata.razlogi.every((r) => r === "prepis-skrajsa" || r === "prepis-izgubi-vrstice");
      const zavezaVprasa = vrata?.odlocitev === "vprasaj" && !lastenPrepis;
      // T-11: vsaka izjava brez vmesnega dela steje kot ponovitev, tudi z drugacnim seznamom
      const odtis = odtisKlica(k.ime, k.ime === IME_ZAKLJUCKA ? {} : k.argumenti);
      // naloga 53: preizkus po spremembi drevesa (urejanje kode) je nov poskus popravka, ne ponovitev; primerja se drevo PO prejsnjem
      // teku (datoteke, ki jih napise sam preizkus, niso sprememba) z drevesom pred tem tekom
      if (!k.zacet) {
        const prej = s.drevesaPreizkusov?.[odtis];
        const zdajDrevo = prej ? await drevoZaKlic(s, k) : null;
        if (prej && zdajDrevo && zdajDrevo !== prej) s.ponovitve[odtis] = 0;
      }
      s.ponovitve[odtis] = (s.ponovitve[odtis] ?? 0) + (k.zacet ? 0 : 1);
      // Varovalka preusmeritve strategije (po vzoru Taje): pred koncno ustavitvijo (ob >= 3 ponovitvah) prestrezi zanko in preusmeri agenta.
      // Izjema: zazeni_preizkuse se shteva po drevesu (naloga 53) — njegova preusmeritev (ok:false) bi prek razveljaviIzjavo
      // izbrisala stevec ponovitev in motila drevesno logiko (naloga-53-meja: 2 namesto 3). pozeni_skripto preusmeritev dobi:
      // nespremenjena skripta z istimi argumenti dobi opozorilo ob 3. ponovitvi in ustavitev ob 4. (dovoljenje-tok-0264).
      if (s.ponovitve[odtis]! === s.proracun.najvecPonovitev && s.proracun.najvecPonovitev >= 3 && k.ime !== "zazeni_preizkuse") {
        dogodek(s, "vmesno", `Preusmeritev strategije: klic ${k.ime} z enakimi argumenti se ponavlja.`, { orodje: k.ime, klicId: k.id });
        await dodajIzid(s, k, {
          ok: false,
          besedilo: `PREUSMERITEV STRATEGIJE: Orodje "${k.ime}" z enakimi argumenti se ponavlja brez spremembe stanja. Ne ponavljaj istega klica — najprej preberi datoteko ali napako, spremeni parametre ali izberi drug pristop.`,
        });
        continue;
      }
      if (s.ponovitve[odtis]! > s.proracun.najvecPonovitev) {
        // paket ostane cel: vsi odprti klici dobijo izid, zgodovina je veljavna tudi po ustavitvi
        for (const x of [...s.odprti]) await dodajIzid(s, x, { ok: false, besedilo: "Ni izvedeno: naloga je ustavljena (ponovljen klic)." });
        await koncaj(s, "ustavljeno", "ponovitev", `Ustavljeno: isti klic ${k.ime} vec kot ${s.proracun.najvecPonovitev}-krat.`);
        return false;
      }
      // N2: isti klic z neznanim izidom se ne ponovi, dokler ni preverjen; po preverbi ga vedno potrdi lastnik (tudi v Turbu)
      const poNegotovem = (s.negotovi ?? []).filter((x) => x.odtis === odtis && x.id !== k.id);
      if (poNegotovem.some((x) => !x.preverjen)) {
        potrjeniVProcesu.delete(kljucPotrditve(s, k));
        await dodajIzid(s, k, { ok: false, besedilo: `Ni izvedeno: izid prejsnjega enakega klica ${k.ime} ni znan, morda se je ze izvedel. Najprej preveri z bralnim orodjem nad istim ciljem ali vprasaj lastnika (vprasaj_lastnika), sele nato ga ponovi.` });
        await zapisi(s);
        continue;
      }
      let potrjeno = potrjeniVProcesu.delete(kljucPotrditve(s, k));
      // NALOGA-92: lastnik je potrdil TE stevilke; ce vrata zdaj kazejo druge (datoteka se je vmes spremenila), vprasaj znova
      const prikazano = opozorilaVprasanj.get(kljucPotrditve(s, k));
      opozorilaVprasanj.delete(kljucPotrditve(s, k));
      if (potrjeno && zavezaVprasa && (prikazano ?? "") !== vrata!.besedilo) potrjeno = false;
      // lastnik 22. 12. 2026: »zunaj te mape lahko, kadar uporabnik izrecno dovoli« - njegov »da« na to pot, ne enojna potrditev ali Turbo
      const odprto = potrjeno && zunajMap && "odpre" in zunajMap ? [zunajMap.odpre] : [];
      const zDiska = !odprtiVProcesu.has(kljucPotrditve(s, k)) && orodje.razred !== "branje";
      // Nacin Turbo in enojna potrditev nikoli ne preskocita teh tveganih / zunanjih orodij
      const TURBO_ZAVORA = new Set([
        "poslji_slack",
        // tuje orodje: Lina ne ve, kaj naredi (lahko pise ali brise), zato lastnik potrdi vsak klic z vsemi argumenti
        "mcp_poklici",
        "potisni_vejo",
        "namesti_apk_na_telefon",
        "odstrani_delovno_kopijo",
        // 6/V2 (celotni pregled 2027-01-01): gradnja izvede kodo projekta, commit in nov ZIP pisata v git/zip - Turbo, enojna
        // potrditev in odobren nacrt jih ne preskočijo, enako kot orodja zgoraj
        "shrani_nov_zip",
        "zgradi_deb_paket",
        "zgradi_apk",
        "shrani_commit",
        "sifriraj_mapo",
        "pripravi_zaupno_gradnjo",
        "preberi_zaupni_izid",
        "naprava_poslji_besedilo",
        "naprava_poslji_datoteko",
        // 0.2.44 V3: upravljanje oken in naprav (klik, vnos, zagon aplikacije, adb) vpraša pri vsakem koraku
        "dovoli_okno_racunalnika",
        "dejanje_v_oknu_racunalnika",
        "klik_v_oknu_racunalnika",
        // N7: lastnikova datoteka za program na Lininem zaslonu - vsaka pot in obseg posebej
        "dovoli_datoteko_na_zaslonu",
        // prenos s spleta v lastnikovo mapo: potrditev velja za datoteke, ki jih je videl v vprasanju
        "shrani_prenose_z_zaslona",
        "naprava_zazeni_aplikacijo",
        // ECC pregled 0.2.44: izbira aplikacije za vnos_v_aplikaciji (brez vprasanja) vpraša vedno
        "izberi_aplikacijo_za_preizkus",
        "vnos_na_napravi",
        "kernel_adb",
      ]);
      // Lina 0.2.26: po enkratni potrditvi lastnika za nalogo (s telefona ali racunalnika) nadaljnji nenevarni koraki tecejo brez ponovnih vprasanj.
      // naloga 40: potrditev po argumentih (pravilo, ne izvedba); napaka pravila = vprasaj lastnika
      // 17. 12. 2026: sumljiva vsebina zapisa (podpisi) vpraša tudi v nacinu Turbo in po enojni potrditvi
      const sumljivo = jeOrodjeZapisa(k.ime) && sumljivZapis(k.argumenti, typeof k.argumenti.pot === "string" ? k.argumenti.pot : null).length > 0;
      // T-12: Kernel v Lininih kopijah pise brez vprasanja; obstojeca koda zunaj kopije TE naloge vprasa enako kot pri uredi_kodo
      const kernelKoda = k.ime === "kernel_zapisi" && !potrjeno && !zDiska && (await potrdiSprememboKode(root)(k.argumenti, { nalogaId: s.id }).catch(() => true)) === true;
      const poArgumentih = sumljivo || kernelKoda || zunajMap || poNegotovem.length > 0 ? true : !potrjeno && !zDiska && orodje.potrditevZa ? await orodje.potrditevZa(k.argumenti, { nalogaId: s.id, imaPodatke: imaPodatke(s) }).catch(() => true) : undefined;
      // lastnik 21. 12. 2026: za ZIP, ki ga je sam pripel nalogi, ne klika pri vsakem popravku v delovni kopiji; izvoz, ukazi in druge poti vprasajo
      if (!potrjeno && !zDiska && !s.okuzeno && !zavezaVprasa && !sumljivo && (await vKopijiPriponke(root, s, k).catch(() => false))) {
        potrjeno = true;
        dogodek(s, "vmesno", "Samodejno dovoljeno: zapis v delovno kopijo priloženega ZIP-a.", { orodje: k.ime, klicId: k.id });
      }
      if (!potrjeno && !zDiska && !s.okuzeno && !zavezaVprasa && !poNegotovem.length && (await jePriponkaZaZaslon(root, s, k).catch(() => false))) {
        potrjeno = true;
        dogodek(s, "vmesno", "Samodejno dovoljeno: priložena datoteka je programu na Lininem zaslonu na voljo samo za branje.", { orodje: k.ime, klicId: k.id });
      }
      // lastnik 9. 12. 2026: potrjen načrt ne preskoči tveganih ukazov po argumentih (rm, namestitev) in zunanjih orodij s potrditvijo
      const nacrtVprasa = s.odobrenNacrt === true && (orodje.razred === "zunanje" || poArgumentih === true);
      // zunanji pregled 12. 12. 2026 (B1/D1): enojna potrditev ne obide »potrditve po zasebnih podatkih«; 0.2.44 (V1): tudi ne »potrditve po
      // argumentih« (rm, namestitev) in ne »nezaupano po lastniku« (izid orodja po lastnikovem zadnjem sporocilu); enako Turbo spodaj
      const zascitaZasebnih = imaZasebne(s) && (orodje.potrditevPoZasebnih === true || orodje.razred === "zunanje");
      // pregled 0.2.64: potrjen nacrt, enkratni »Dovoli« in Turbo ne preskocijo lastnikovih besed (»samo poglej«, »prej me vprasaj«, »cenika ne spreminjaj«)
      let drzi: Awaited<ReturnType<typeof zadrzano>> | undefined;
      const zadrzi = async () => (drzi ??= orodje.razred !== "branje" && orodje.samoBere !== true && (await zadrzano(root, s, k, undefined, presojaKoraka(s, signal, true)).catch(() => "presoja" as const)));
      const prost = async () => !(await zadrzi()) && !signal.aborted && !novoSporocilo(s);
      if (!potrjeno && s.enojnaPotrditev && s.odobrenaNaloga && !s.okuzeno && !zavezaVprasa && !zDiska && !nacrtVprasa && !zascitaZasebnih && !BREZ_ODLOGA.has(k.ime) && !TURBO_ZAVORA.has(k.ime) && ((orodje.enojnaPoDa === true && (((orodje.kljucEnojne?.(k.argumenti) ?? null) === null && !(nezaupano && !orodje.samoBere)) || (s.potrjeniKljuci ?? []).includes(orodje.kljucEnojne?.(k.argumenti) ?? "\u0000"))) || (orodje.enojnaPoDa !== true && poArgumentih !== true && !(nezaupano && !orodje.samoBere))) && (await prost())) {
        potrjeno = true;
      }
      // Nacin Turbo (po vzoru Antigravity): kadar ni okuzbe, zaveze, zasebnega iznosa ali tveganega ukaza, nadaljuj samodejno
      if (
        !potrjeno &&
        !s.okuzeno &&
        !zavezaVprasa &&
        !zDiska &&
        !zascitaZasebnih &&
        !BREZ_ODLOGA.has(k.ime) &&
        !TURBO_ZAVORA.has(k.ime) &&
        poArgumentih !== true &&
        !(nezaupano && !orodje.samoBere) &&
        (await jeTurboVklopljen(dir)) &&
        (await prost())
      ) {
        potrjeno = true;
      }
      const bralni = !potrjeno && await jeBranjeNaloge(s, k, orodje, zDiska || zavezaVprasa);
      // dovoljenje za branje odpravi samo vprasanje zaradi nezaupanega izida (zato zadnji argument false); vsak drug razlog, tudi po
      // argumentih z dejanskimi podatki naloge, vprasa. Brez vprasanja tece s potrjeno = false, zato Kernel razred se enkrat preveri sam
      const branjeZadosca = bralni && (branjeOdobreno.has(s.id) || (await pregledNarocen(s).catch(() => false))) && !zahtevaPotrditev(orodje, s.okuzeno, imaPodatke(s), imaZasebne(s), poArgumentih, false);
      const vprasa = !potrjeno && !branjeZadosca && (zDiska || zavezaVprasa || zahtevaPotrditev(orodje, s.okuzeno, imaPodatke(s), imaZasebne(s), poArgumentih, nezaupano));
      // »popravi ~/x« pričakuje prav spremenjene vrstice (prejšnja različica se shrani); več kot pol krajša datoteka vpraša naprej
      const samoVrstice = zavezaVprasa && vrata!.razlogi.length > 0 && vrata!.razlogi.every((r) => r === "prepis-izgubi-vrstice");
      const zNarocilom = vprasa && !zDiska && (!zavezaVprasa || samoVrstice) && !s.okuzeno && !sumljivo && !poNegotovem.length && drzi !== "presoja" ? await dovoljenoZNarocilom(s, k, signal, samoVrstice, zadrzi).catch(() => null) : null;
      if (zNarocilom) {
        potrjeno = true;
        dogodek(s, "vmesno", `Dovoljeno z naročilom: ${zNarocilom}.`, { orodje: k.ime, klicId: k.id });
      }
      if (vprasa && !potrjeno) {
        if (zavezaVprasa) dogodek(s, "caka-potrditev", `Vprasanje lastniku: ${vrata!.besedilo}`, { orodje: k.ime, klicId: k.id });
        // naloga 49 (tocka 1): korak, odprt v tem procesu, se odlozi - vprasanje gre lastniku, naloga nadaljuje z drugimi koraki.
        // Klic z diska (zDiska), orodja, ki sama cakajo, in nad mejo odlozenih: naloga caka kot prej.
        const odlozeni = s.odlozeni ?? [];
        // slepi pregled 49 #4 + 0.2.26: pri enojnaPotrditev se ustavi takoj na ENEM vprasanju (ne kopici 19 odlozenih klicev in ne kuri zetonov)
        if (!s.enojnaPotrditev && !zDiska && !s.okuzeno && !zavezaVprasa && !BREZ_ODLOGA.has(k.ime)) {
          const isti = odlozeni.find((e) => odtisKlica(e.klic.ime, e.klic.argumenti) === odtis);
          if (isti || odlozeni.length < NAJVEC_ODLOZENIH) {
            if (!isti) {
              const predogled = orodje.predogledZa ? await medPrekinitvijo(orodje.predogledZa(k.argumenti, { nalogaId: s.id, klicId: k.id }).catch(() => PREDOGLED_NI), signal) : await obsegVprasanja(k);
              // Grok (stanje po Ustavi): po prekinitvi ni vprasanja brez predogleda ne zapisa odlozenega koraka
              if (signal.aborted) return false;
              const vprasanjeId = zastaviOdlozen(s, k, predogled);
              if (bralni) ponujenoBranje.set(vprasanjeId, s.id);
              s.odlozeni = [...odlozeni, { klic: { id: k.id, ime: k.ime, argumenti: k.argumenti }, vprasanjeId }];
            }
            s.sporocila.push({
              vloga: "orodje", id: k.id, ime: k.ime, odlozeno: true,
              rezultat: isti
                ? `CAKA LASTNIKA: enak korak ${k.ime} (klic ${isti.klic.id}) ze caka lastnikovo potrditev. Ni izveden; ne ponavljaj ga. Nadaljuj s koraki, ki niso odvisni od njega.`
                : `CAKA LASTNIKA, nadaljuj z drugim: korak ${k.ime} (klic ${k.id}) caka lastnikovo potrditev in NI izveden. Nadaljuj s koraki, ki niso odvisni od njega; ne trdi, da je opravljen. Ko lastnik odloci, dobis izid kot sporocilo »Izid ODLOZENEGA koraka«.`,
            });
            s.odprti = s.odprti.filter((x) => x.id !== k.id);
            dogodek(s, "caka-potrditev", `Odlozeno do potrditve: ${k.ime}`, { orodje: k.ime, klicId: k.id });
            // ostali klici istega paketa so lahko odvisni od odlozenega: branje se izvede, vse drugo dobi izid »ni izvedeno«
            for (const x of [...s.odprti]) {
              if (register.get(x.ime)?.razred === "branje") continue;
              await dodajIzid(s, x, { ok: false, besedilo: `Ni izvedeno: v istem paketu caka odlozeni korak ${k.ime}. Ce ta korak ni odvisen od njega, ga poklici znova.` });
            }
            await zapisi(s);
            continue;
          }
        }
        s.faza = "caka-potrditev";
        s.cakanje = { klicId: k.id, vprasanjeId: null };
        k.zacet = true;
        // NALOGA-92: razlog zaveze (npr. »datoteka ima 3.412 vrstic, nova vsebina 9«) je prvi v vprasanju, ki ga lastnik vidi
        // prazno = obicajno vprasanje brez stevilk; ce vrata ob izvedbi vprasajo, potrditev zanj ne velja (slepi pregled 92, 3. krog)
        if (zavezaVprasa) s.cakanje.opozorilo = vrata!.besedilo;
        // ECC 0.2.45 R6: Ustavi ne caka na adb predogleda (do ~1 min); napaka predogleda je v vprasanju izrecna
        const predogled = orodje.predogledZa ? await medPrekinitvijo(orodje.predogledZa(k.argumenti, { nalogaId: s.id, klicId: k.id }).catch(() => PREDOGLED_NI), signal) : await obsegVprasanja(k);
        if (signal.aborted) return false;
        opozorilaVprasanj.set(kljucPotrditve(s, k), zavezaVprasa ? vrata!.besedilo : ""); // sele po preverbi prekinitve (ne ostane v pomnilniku)
        s.cakanje.vprasanjeId = zastavi(s, k.ime, vnosVprasanja(k.argumenti, s.cakanje.opozorilo, predogled));
        if (bralni) ponujenoBranje.set(s.cakanje.vprasanjeId, s.id);
        dogodek(s, "caka-potrditev", `Caka potrditev: ${k.ime}`, { orodje: k.ime, klicId: k.id });
        await zapisi(s);
        return false;
      }
      // pisi naprej (write-ahead): po ponovnem zagonu Lina ve, da se je klic morda ze izvedel
      k.zacet = true;
      dogodek(s, "korak-zacet", k.ime, { orodje: k.ime, klicId: k.id });
      await zapisi(s);
      const prejDrevoSkripte = k.ime === "pozeni_skripto" ? (s.drevesaPreizkusov?.[odtis] ?? null) : null;
      if (["zapisi_datoteko", "dodaj_na_konec", "uredi_kodo"].includes(k.ime) && typeof k.argumenti.pot === "string") {
        await beleziZacetnoPotNaloge(s.id, k.argumenti.pot).catch(() => undefined);
      }
      const izid = await zNajdenimi(odprto, () => izvediOrodje(s, k, orodje, potrjeno, signal));
      // izhodišče ostane, kadar prepisa ni potrdil sam: postopno krajšanje se še vedno primerja z začetno vsebino
      if (potrjeno && zavezaVprasa && !zNarocilom && "ok" in izid && izid.ok) ponastaviIzhodisce(s, vrata);
      if ("vmesno" in izid) {
        dogodek(s, "vmesno", izid.vmesno, { orodje: k.ime, klicId: k.id });
        await dodajIzid(s, k, { ok: true, besedilo: "Sporoceno lastniku." });
      } else if ("caka" in izid) {
        s.faza = izid.caka === "pomocnik" ? "caka-pomocnika" : "caka-lastnika";
        s.cakanje = izid.caka === "pomocnik" ? { klicId: k.id, vprasanjeId: null, pomocnik: izid.nalogaId, od: iso() } : { klicId: k.id, vprasanjeId: null, vprasanje: izid.vprasanje, ...(izid.predlogi?.length ? { predlogi: izid.predlogi } : {}) };
        if (izid.caka === "lastnik") s.cakanje.vprasanjeId = zastavi(s, "vprasaj_lastnika", { vprasanje: izid.vprasanje });
        dogodek(s, izid.caka === "pomocnik" ? "korak-koncan" : "vprasanje", izid.caka === "pomocnik" ? `Naloga pomocniku predlagana (${izid.nalogaId}); caka potrditev in izid.` : izid.vprasanje, { orodje: k.ime, klicId: k.id });
        await zapisi(s);
        return false;
      } else {
        // naloga 44 (tocka 11): zaupnost izida odloci orodje po argumentih (kopija te naloge); napaka = nezaupano
        const zaupno = izid.ok && orodje.zaupenIzid ? await orodje.zaupenIzid(k.argumenti, { nalogaId: s.id }).catch(() => false) : false;
        await dodajIzid(s, k, izid.ok ? { ok: true, besedilo: izid.rezultat, zaupno, vbrizg: izid.vbrizg, ...(k.ime === IME_ZAKLJUCKA ? { brezPodatkov: true as const } : {}) } : { ok: false, besedilo: izid.napaka, vbrizg: izid.vbrizg });
        if (k.ime === IME_ZAKLJUCKA && izid.ok && s.projekt) {
          const { izid: izjavljeno, ostalo } = k.argumenti as IzjavaDelavca;
          s.izjava = { izid: izjavljeno, ...(ostalo?.length ? { ostalo: ostalo.slice(0, NAJVEC_OSTALEGA).map((x) => x.replace(/\s+/g, " ").trim().slice(0, 300)) } : {}) };
        }
        await zapomniDrevoPoTeku(s, k);
        zapomniIzidPoTeku(s, k, orodje, izid);
        dogodek(s, "korak-koncan", k.ime, { orodje: k.ime, klicId: k.id });
        // prekinitev ni neuspel poskus: razlog konca (»lastnik je ustavil«) pove ustavi(), ne prekinjevalec zanke; uspeh ob njej se vseeno steje
        const prekinjen = signal.aborted;
        if (prekinjen && !izid.ok) {
          await zapisi(s);
          return false;
        }
        if (await zastoj(s, k, orodje, izid)) return false;
        const poDrevoSkripte = k.ime === "pozeni_skripto" ? (s.drevesaPreizkusov?.[odtis] ?? null) : null;
        const spremenjenaSkripta = k.ime === "pozeni_skripto" && prejDrevoSkripte !== null && poDrevoSkripte !== null && poDrevoSkripte !== prejDrevoSkripte;
        if (spremenjenaSkripta) ponastaviPrekinjevalecNaloge(s.id);
        // prekinjevalec zanke ne steje: izjave delavca (zakljuci_nalogo; ponovitve izjav presoja obstojeca logika in Projekt) in
        // ponovljene iste napake bralnega orodja (raziskovanje poti; naloga 69). Razlicne zaporedne napake se stejejo naprej.
        const kljucNapakeBranja = !izid.ok && orodje.razred === "branje" ? izid.napaka.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 300) : null;
        const ponovljenaNapakaBranja = kljucNapakeBranja !== null && zadnjeNapakeBranja.get(s.id) === kljucNapakeBranja;
        if (kljucNapakeBranja !== null) zadnjeNapakeBranja.set(s.id, kljucNapakeBranja);
        const mejaPon = Math.max(4, (s.proracun.najvecPonovitev ?? 3) + 1);
        const stanjeZanke = k.ime === IME_ZAKLJUCKA || ponovljenaNapakaBranja ? null : beleziPoskusNaloge(
          s.id,
          {
            orodje: k.ime,
            podpis: poDrevoSkripte ? `${odtis}:${poDrevoSkripte}` : odtis,
            uspeh: izid.ok,
            napaka: izid.ok ? undefined : izid.napaka.slice(0, 300),
            izid: izid.ok ? izid.rezultat.slice(0, 300) : undefined,
            spremenjeno: izid.ok && orodje.razred !== "branje" ? true : undefined,
          },
          { najvecEnakihNapak: mejaPon, najvecBrezNapredka: mejaPon, najvecZaporednihNapak: 5 },
        );
        if (stanjeZanke?.prekinjeno && !prekinjen) {
          await koncaj(s, "ustavljeno", "ponovitev", `Ustavljeno (prekinjevalec zanke): ${stanjeZanke.sporocilo}`);
          return false;
        }
      }
      await zapisi(s);
    }
    return true;
  };

  /** Dokoncna meja naloge (zadnji dovoljeni krog); null = se v meji. */
  const dokoncnaMeja = (s: StanjeNaloge, casMs: number, koraki: number) => presezenaMeja(proracunKroga(s.proracun, NAJVEC_KROGOV_BREZ_STROPA, s.brezStropa === true), s.poraba, casMs, koraki);
  /** Kratka ponovitev koraka: meja naloge pred premorom in po njem, dogodek za lastnika, premor. true = ponovi, false = ne, sicer razlog konca naloge. */
  const predPonovitvijo = async (s: StanjeNaloge, t0: number, signal: AbortSignal, napaka: Parameters<typeof premorPonovitve>[0], poskus: number): Promise<boolean | NonNullable<StanjeNaloge["razlog"]>> => {
    const premor = premorPonovitve(napaka, poskus);
    if (premor === null || signal.aborted) return false;
    // isti korak (ze stet); cas tece od zacetka klica. Tudi premor, ki ne gre vec v cas naloge, je »cas«: »napaka« bi projekt samodejno
    // nadaljevala s svezim casom (samopopravilo.ts)
    const meja = (seMs: number) => dokoncnaMeja(s, s.casMs + zdaj() - t0 + seMs, s.koraki - 1);
    const prej = meja(premor);
    if (prej) return prej;
    dogodek(s, "vmesno", sporociloPonovitve(premor, poskus, (await (await import("./jezik.server.ts")).razresiJezikUporabnika(root)) === "en"));
    await zapisi(s);
    if (!(await pocakajPremor(premor, signal, o.premor))) return false;
    if (!(await jeOrkestratorVklopljen(dir).catch(() => false))) return "izklopljeno";
    const potem = meja(0);
    if (potem || signal.aborted) return potem ?? false;
    s.poraba.klici += 1; // neuspeli poskus; zadnjega steje zanka
    return true;
  };

  const zanka = async (id: string, ac: AbortController): Promise<StanjeNaloge> => {
    let s = await preberi(id);
    if (!s) throw new OrkestratorNapaka("ni-naloge");
    if (s.faza !== "tece" || s.nepreverjeno) return s;
    try {
      // drugi krog F3: znotraj try (izjema v odpriTekVLini ne pusti id v mnozici za vedno)
      zankeVTeku.add(id);
      odpriTekVLini(root, s.id, "", s.gesloObZacetku);
      for (;;) {
        // drug klic (ustavi, odgovor) je lahko stanje spremenil na disku
        const sveze = await preberi(id);
        if (!sveze || sveze.faza !== "tece" || sveze.nepreverjeno || ac.signal.aborted) return sveze ?? s;
        s = sveze;
        // naloga 53: lastnikov primer vhod -> izhod gre v zgodovino pred naslednjim klicem modela (samo lastnik, ne naprava: odgovorLastnika)
        const primer = primeriLastnika.get(id);
        // krog 2 S4: tudi odgovor, ki je prisel med prevzemom in zapisom prejsnjega (na disku se »caka«), gre v poziv
        if (primer) {
          primeriLastnika.delete(id);
          s.primer = "dan";
          razveljaviIzjavo(s);
          await zapomniBesede(s, primer);
          s.sporocila.push({ vloga: "uporabnik", besedilo: `${PRIMER_LASTNIKA}\n${primer}` });
          dogodek(s, "vprasanje", "Lastnik je dal primer; uporabim ga v nalogi in v preizkusu.");
          await zapisi(s);
        }
        // stikalo velja za vse: tudi naloga, ki ze tece, se ustavi
        if (!(await jeOrkestratorVklopljen(dir).catch(() => false))) {
          for (const x of [...s.odprti]) await dodajIzid(s, x, { ok: false, besedilo: "Ni izvedeno: izvajanje nalog je izklopljeno." });
          await koncaj(s, "ustavljeno", "izklopljeno", "Ustavljeno: izvajanje nalog je izklopljeno v Nastavitvah.");
          return s;
        }
        // mape in datoteke, ki jih je lastnik povedal v naročilu, so orodjem te naloge dovoljene (mejeNaloge)
        const vNalogi = <T>(delo: () => Promise<T>): Promise<T> => zNarocilom(() => besedeNaloge(root, s!), delo);
        if (!(await vNalogi(() => izvediOdprte(s!, ac.signal)))) return (await preberi(id)) ?? s;
        // naloga 49: odlozeni koraki, o katerih je lastnik medtem odlocil (izid gre v zgodovino pred naslednjim klicem modela)
        await vNalogi(() => izvediOdlozene(s!, ac.signal));
        if (ac.signal.aborted) return (await preberi(id)) ?? s;
        // naloga 69: zastoj v odlozenem koraku je nalogo ze koncal
        if (s.faza !== "tece") return s;
        if (!(await jeOrkestratorVklopljen(dir).catch(() => false))) {
          await koncaj(s, "ustavljeno", "izklopljeno", "Ustavljeno: izvajanje nalog je izklopljeno v Nastavitvah.");
          return s;
        }
        // premalo prostora na disku: vprašanje lastniku, preden delo nadaljuje (meritev, ki ne uspe, ne vpraša)
        if (s.odprti.length === 0) {
          const mb = await prostoMb(s).catch(() => null);
          if (mb !== null && mb >= NAJMANJ_PROSTO_MB) delete s.diskVprasanMb;
          if (mb !== null && mb < (s.diskVprasanMb === undefined ? NAJMANJ_PROSTO_MB : s.diskVprasanMb / 2)) {
            s.diskVprasanMb = mb;
            const vprasanje = `Na disku je prostih samo še ${Math.max(0, Math.floor(mb))} MB (pod ${NAJMANJ_PROSTO_MB} MB vprašam). Sprosti prostor in odgovori »nadaljuj«, ali nalogo ustavi; narejeno delo ostane.`;
            const klicId = `${PREDPONA_VPRASANJA_DISKA}${randomBytes(6).toString("hex")}`;
            const argumenti = { vprasanje };
            s.sporocila.push({ vloga: "asistent", klici: [{ id: klicId, ime: "vprasaj_lastnika", argumenti }] });
            s.odprti.push({ id: klicId, ime: "vprasaj_lastnika", argumenti, zacet: true });
            s.faza = "caka-lastnika";
            s.cakanje = { klicId, vprasanjeId: zastavi(s, "vprasaj_lastnika", { vprasanje }), vprasanje };
            dogodek(s, "vprasanje", vprasanje);
            await zapisi(s);
            return s;
          }
        }
        // lastnik je okvirno oceno potrdil skupaj z listino: krogov ni omejeno število (do varovala pred pokvarjeno porabo)
        // ali: lastnik je ob nastanku naloge vklopil »brez omejitve« (shranjeno v nalogi, velja do konca)
        const brezStropa = s.brezStropa === true;
        const meja = presezenaMeja(proracunKroga(s.proracun, s.krogi ?? 0, brezStropa), s.poraba, s.casMs, s.koraki);
        // naloga 44 (tocka 14): iztek meje kroga ni konec naloge - vmesno porocilo in nadaljevanje brez lastnikovega »nadaljuj«
        if (meja && (s.krogi ?? 0) < (brezStropa ? NAJVEC_KROGOV_BREZ_STROPA : NAJVEC_KROGOV)) {
          s.krogi = (s.krogi ?? 0) + 1;
          // poraba, ki je preskočila več krogov naenkrat: en prehod in eno obvestilo, ne vrtenje brez klica modela
          while (brezStropa && s.krogi < NAJVEC_KROGOV_BREZ_STROPA && presezenaMeja(proracunKroga(s.proracun, s.krogi, true), s.poraba, s.casMs, s.koraki)) s.krogi += 1;
          const zetoni = s.poraba.vhod + s.poraba.izhod;
          dogodek(s, "vmesno", `Vmesno poročilo: dosežena ${brezStropa ? "okvirna ocena" : "meja kroga"} (${meja}); korakov ${s.koraki}, žetonov ${zetoni}. Nadaljujem sama (krog ${s.krogi + 1}${brezStropa ? "" : ` od ${NAJVEC_KROGOV + 1}`}).`);
          if (brezStropa && s.projekt) o.obMejiProjekta?.(s.projekt, { meja, koraki: s.koraki, zetoni, minut: Math.round(s.casMs / 60_000), seMinut: Math.round(s.proracun.rokMs / 60_000), seZetonov: s.proracun.najvecZetonov });
          s.sporocila.push({ vloga: "uporabnik", besedilo: "Dosezena je meja kroga. Na kratko sporoci vmesni izid (porocaj_vmesno): kaj je narejeno in kaj se ostane. Nato nadaljuj do merila konca." });
          await zapisi(s);
          continue;
        }
        if (meja) {
          await koncaj(s, "ustavljeno", meja, `Ustavljeno: dosezena meja (${meja}).`);
          return s;
        }
        const u = await ucenjeZa(s);
        if (u) {
          const enote = (await u.predKorakom({ tip: s.tip, cilj: s.cilj, korak: s.koraki, naloga: s.id }).catch(() => [])).filter((e) => !s!.enoteUcenja.includes(e.naslov)).slice(0, 5);
          if (enote.length) {
            // pregled V1: izkusnje in enote so na disku (lahko podtaknjene) - vbrizg v njih okuzi nalogo kot vbrizg v izidu orodja
            const v = zaznajVbrizg(enote.map((e) => `${e.naslov}\n${e.besedilo}`).join("\n"));
            if (v.nezaupano && !s.okuzeno) {
              s.okuzeno = true;
              dogodek(s, "napaka", `V izkusnjah ucenja je zaznano vrinjeno navodilo (${v.vzorci.join(", ")}); od zdaj vsa tvegana orodja cakajo potrditev.`);
            }
            s.enoteUcenja.push(...enote.map((e) => e.naslov));
            s.sporocila.push({ vloga: "uporabnik", besedilo: ovijUcenje(enote) });
            dogodek(s, "ucenje", `V kontekst: ${enote.length} izkusenj (${enote[0]!.vir}).`);
          }
        }
        let km = klicModela ?? klicNaloge.get(s.id);
        if (!km) {
          const nalogaId = s.id;
          // slepi pregled 57 #6: naloga brez ucenja ne dobi naucenega vrstnega reda mozganov
          km = await privzetiKlicModela(root, s.ucenje ? { naloga: nalogaId, tip: s.tip, naMozgane: (m) => mozganiNaloge.set(nalogaId, m) } : undefined, nalogaId);
          klicNaloge.set(nalogaId, km);
        }
        s.koraki += 1;
        izprazniSpanje(s);
        dogodek(s, "korak-zacet", `Klic modela ${s.koraki}`);
        await zapisi(s);
        const t0 = zdaj();
        const projektZaBlok = s.projekt;
        const blokProjekta = projektZaBlok
          ? await import("./projekt.server.ts").then((m) => m.kontekstZaModel(root, { projekt: projektZaBlok })).catch(() => null)
          : null;
        // popravek med delom pride v zgodovino tik pred klicem modela (takrat ni odprtih klicev)
        const popravki = popravkiMedDelom.get(id);
        if (popravki) {
          popravkiMedDelom.delete(id);
          razveljaviIzjavo(s);
          for (const p of popravki) {
            await zapomniBesede(s, p.celo, dokazan(p));
            if (dokazan(p)) {
              s.sporocila.push({ vloga: "uporabnik", besedilo: `${ODGOVOR_LASTNIKA} ${p.besedilo}` });
              continue;
            }
            // naprava ni lastnik: popravek gre kot podatek (ovojnica, zaznava vbrizga), enako kot njen odgovor na vprašanje
            const k = { id: `h-${randomBytes(6).toString("hex")}`, ime: "vprasaj_lastnika", argumenti: { vprasanje: "Popravek z naprave" }, zacet: true };
            s.sporocila.push({ vloga: "asistent", klici: [{ id: k.id, ime: k.ime, argumenti: k.argumenti }] });
            s.odprti.push(k);
            await dodajIzid(s, k, { ok: true, besedilo: `Popravek z naprave (lahko samodejen, ni lastnikovo sporocilo): ${p.besedilo}` });
          }
          dogodek(s, "vmesno", "Popravek sprejet; upoštevam ga v naslednjem koraku.");
          await zapisi(s);
        }
        const zgodovinaZaModel = await strniZgodovino(root, s, { okno: oknoModela(mozganiNaloge.get(s.id)), sistem: NAVODILO_ORKESTRATORJA.length + znanjeTeme(s.cilj).length, orodja: JSON.stringify(definicijeZa(s)).length, blok: blokProjekta?.length ?? 0 });
        const osnovaVhoda: SporociloOrodja[] = blokProjekta
          ? [{ vloga: "uporabnik", besedilo: blokProjekta }, ...zgodovinaZaModel]
          : zgodovinaZaModel;
        // tocka 15 (ideja microsoft/FreeHand, MIT): od drugega obrata naprej model vidi stanje naloge (korak, kontekst, poraba, cas)
        const merilec = s.koraki > 1 && (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null))?.merilec !== false;
        const vhodZaModel = merilec
          ? zMerilcem(osnovaVhoda, vrsticaMerilca({ korak: s.koraki, znakovKonteksta: JSON.stringify(osnovaVhoda).length, vhod: s.poraba.vhod, izhod: s.poraba.izhod, casMs: s.casMs }, brezStropa ? { najvecKorakov: 0, najvecZetonov: 0, rokMs: 0 } : proracunKroga(s.proracun, s.krogi ?? 0)) + opomnikCilja(s.koraki, zakrijZnaneSkrivnosti(s.cilj)))
          : osnovaVhoda;
        // svetovalca ponudimo modelu samo, kadar ga je lastnik izbral
        const svetovalec = (await stanjeSvetovalca(root)).izbrani.length > 0;
        const zaModel = (svetovalec ? definicijeZa(s) : definicijeZa(s).filter((d) => d.ime !== IME_ORODJA_SVETOVALCA)).filter((d) => s!.projekt || d.ime !== IME_ZAKLJUCKA);
        const lekcijeOdsek = await odsekLekcij(root, s.cilj, zaModel.map((d) => d.ime)).catch(() => "");
        const sistem = NAVODILO_ORKESTRATORJA + (svetovalec ? NAVODILO_SVETOVALCA : "") + (s.nalozenaOrodja ? NAVODILO_VITKIH_ORODIJ : "") + (s.projekt ? NAVODILO_ZAKLJUCKA : "") + znanjeTeme(s.cilj) + lekcijeOdsek;
        const ponovitev: { konec: StanjeNaloge["razlog"] } = { konec: null };
        const r = await km(vhodZaModel, zaModel, { system: sistem, signal: ac.signal, predpomniPredpono: true, predPonovitvijo: async (n, p) => {
          const x = await predPonovitvijo(s!, t0, ac.signal, n, p);
          if (typeof x === "string") ponovitev.konec = x;
          return x === true;
        } });
        s.casMs += Math.max(0, zdaj() - t0);
        if (ac.signal.aborted) return (await preberi(id)) ?? s;
        // poraba samo kot koncna nenegativna stevila (NaN bi obsel mejo zetonov in pokvaril stanje na disku - pregled naloge 9)
        const veljavna = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= NAJVEC_JAVLJENIH_ZETONOV;
        // S5: znaki, ki so res sli ponudniku (skrcena zgodovina, sistemsko navodilo, definicije orodij) - merilo, ali je javljena poraba mogoca
        const znakovVhoda = JSON.stringify(vhodZaModel).length + sistem.length + JSON.stringify(zaModel).length;
        const pristejPorabo = (s: StanjeNaloge, u: { vhod: number; izhod: number; predpomnjeni?: number; zapisPredpomnilnika?: number } | null, znakovIzhoda: number) => {
          // Vhod 0 je nemogoc (zahteva je bila poslana), prav tako poraba dalec pod poslanimi znaki (ponudnik, ki javlja 1/1) ali nad
          // vsako mero (1e308): tak zapis bi obsel mejo zetonov naloge ali pokvaril stanje, zato velja lastna ocena iz znakov.
          // Ideja: omejevalniki stroskov, rohitg00/ai-engineering-from-scratch (MIT), prebrano 7. 12. 2026; koda lastna.
          if (u && u.vhod > 0 && verjetnaPoraba(u, znakovVhoda + znakovIzhoda)) {
            s.poraba.vhod += u.vhod;
            s.poraba.izhod += u.izhod;
          } else {
            s.poraba.ocenjeno = true;
            // ocena iz istih znakov, kot dolocajo prag (kar je res slo ponudniku), in nikoli pod veljavnim javljenim vhodom
            s.poraba.vhod += Math.max(u && veljavna(u.vhod) ? u.vhod : 0, ocenaZetonov(znakovVhoda));
            // veljaven javljeni izhod (tudi zetoni razmisleka, ki jih v znakih ni) se ob oceni vhoda ne zavrze
            s.poraba.izhod += Math.max(u && veljavna(u.izhod) ? u.izhod : 0, ocenaZetonov(znakovIzhoda));
          }
        };
        // zavrzeni slabi klici tega koraka (zamenjal jih je drug model) so placani: stejejo tudi, ko korak ne uspe
        for (const u of r.zavrzeno ?? []) pristejPorabo(s, u, 0);
        if (!r.ok) {
          // N8: zavrnitev pred omrezjem (meja, model brez orodij, ni mozganov) ni klic modela
          if (!r.brezOmrezja) s.poraba.klici += 1;
          // NALOGA-85: dnevna meja porabe ni napaka naloge - ustavi z vprasanjem lastniku (gumb »Da, nadaljuj danes« v Porabi)
          if (r.vzrok === "meja-porabe") {
            await koncaj(s, "ustavljeno", "dnevna-meja", USTAVLJENO_DNEVNA_MEJA);
            return s;
          }
          // S7 »vprasaj«: naloga pocaka na lastnikovo privolitev (ukaz dovoli-zasebno iz seje lastnika); besedilo odgovora je ne da
          if (r.vzrok === "zasebno-vprasaj" && r.ponudnik) {
            const klicId = `${PREDPONA_PRIVOLITVE}${randomBytes(6).toString("hex")}`;
            const argumenti = { vprasanje: r.sporocilo.slice(0, 600), ponudnik: r.ponudnik };
            s.sporocila.push({ vloga: "asistent", klici: [{ id: klicId, ime: "vprasaj_lastnika", argumenti }] });
            s.odprti.push({ id: klicId, ime: "vprasaj_lastnika", argumenti, zacet: true });
            s.faza = "caka-lastnika";
            s.cakanje = { klicId, vprasanjeId: null, vprasanje: argumenti.vprasanje, zasebno: true };
            dogodek(s, "vprasanje", "Čaka na privolitev za pošiljanje prebranih podatkov v oblak.");
            await zapisi(s);
            return s;
          }
          // po kratki motnji ob dosezeni meji ali izklopu: isti konec kot na zacetku zanke, da samopopravilo projekta meje ne obide
          const konec = ponovitev.konec ?? (r.brezOmrezja || !jeKratkaMotnja(r) ? null : !(await jeOrkestratorVklopljen(dir).catch(() => false)) ? "izklopljeno" : dokoncnaMeja(s, s.casMs, s.koraki));
          const en = konec || r.pocakajMs ? (await (await import("./jezik.server.ts")).razresiJezikUporabnika(root)) === "en" : false;
          if (konec) {
            await koncaj(s, "ustavljeno", konec, konec === "izklopljeno" ? "Ustavljeno: izvajanje nalog je izklopljeno v Nastavitvah." : besediloMejeMotnje(r, konec, ponovitev.konec !== null, en));
            return s;
          }
          // kvota ponudnika: nov zagon ob isti kvoti bi bil zapravljen, zato razlog, ki ga samopopravilo ne nadaljuje samo
          const kvota = besediloKvote(r, en);
          if (kvota) {
            await koncaj(s, "ustavljeno", "dnevna-meja", kvota);
            return s;
          }
          await koncaj(s, "napaka", "napaka", `Klic modela ni uspel: ${r.sporocilo.slice(0, 200)}`);
          return s;
        }
        s.poraba.klici += 1;
        if (r.obvestilo) dogodek(s, "vmesno", r.obvestilo);
        izprazniSpanje(s);
        pristejPorabo(s, r.usage, r.besedilo.length + JSON.stringify(r.klici).length);
        if (r.razlogKonca === "varnost") {
          await koncaj(s, "napaka", "varnost", "Ponudnik je odgovor zavrnil (varnostni filter).");
          return s;
        }
        if (r.razlogKonca === "dolzina") {
          // odrezani argumenti se ne izvedejo; zahteva za krajsi odgovor steje kot korak
          // dolg koncni odgovor se ne krajsa: odrezano besedilo obdrzimo in model nadaljuje (lastnik: odgovor mora priti cel)
          if (!r.klici.length && r.besedilo && (s.deliOdgovora?.length ?? 0) < NAJVEC_DELOV_ODGOVORA) {
            (s.deliOdgovora ??= []).push(r.neobrezano ?? r.besedilo);
            s.sporocila.push({ vloga: "asistent", besedilo: r.besedilo });
            s.sporocila.push({ vloga: "uporabnik", besedilo: "Besedilo je bilo odrezano. Nadaljuj natanko tam, kjer se je koncalo, brez uvoda in brez ponavljanja." });
            dogodek(s, "vmesno", "Odgovor je dolg, nadaljujem.");
            await zapisi(s);
            continue;
          }
          // po zadnjem dovoljenem delu se sestavljanje konca s tem, kar je (prosnja »krajse« bi odgovor podvojila)
          if (r.klici.length || !r.besedilo || !s.deliOdgovora) {
          s.sporocila.push({ vloga: "uporabnik", besedilo: "Odgovor je bil odrezan (meja dolzine). Ce je to koncni odgovor, ga napisi kot navadno besedilo brez orodij (lahko je dolg, Lina ga sestavi iz delov). Sicer ponovi krajse, en klic orodja naenkrat." });
          dogodek(s, "napaka", "Odgovor modela je bil odrezan; prosnja za krajsega.");
          await zapisi(s);
          continue;
          }
          r.neobrezano = `${r.neobrezano ?? r.besedilo}\n\n(Odgovor je predolg in se tu konča.)`;
          r.razlogKonca = "konec";
        }
        if (r.razlogKonca === "neveljaven-klic") {
          // Ideja: OpenWorker (MIT), coworker/engine.py - slab klic orodja ni konec naloge: model dobi diagnozo (ime orodja in stalno
          // besedilo napake, brez surovih argumentov) in klic ponovi. Najvec NAJVEC_ISTIH_NAPAK brez vmesnega veljavnega odgovora, vsak poskus je korak.
          const ime = r.neveljavenKlic?.ime || "(neznano)";
          const napaka = r.neveljavenKlic?.napaka ?? "Argumenti orodja niso veljaven JSON.";
          if (await slabKlicIzcrpan(s, `neveljaven klic orodja ${ime}: ${napaka}`)) return s;
          s.sporocila.push({ vloga: "uporabnik", besedilo: `Klic orodja ${ime} ni bil izveden: ${napaka} Orodje ni prejelo nicesar. Ponovi klic z deklariranimi parametri orodja (veljaven JSON objekt).` });
          dogodek(s, "napaka", `Neveljaven klic orodja ${ime}; prosnja za ponovitev.`);
          await zapisi(s);
          continue;
        }
        if (r.klici.length) {
          // deli ostanejo: model vmes pogosto pokliče porocaj_vmesno in nato nadaljuje
          delete s.ponovitve[KLJUC_SLABEGA_KLICA];
          // pregled V4: najvec NAJVEC_KLICEV_NA_ODGOVOR klicev na odgovor (sicer tisoce zapisov stanja in rast datoteke pred preverbo meja);
          // v zgodovino gredo samo izvedeni klici, zato ima vsak klic izid (paket cel)
          const vsi = preimenujKlice(r.klici, s.koraki);
          const klici = vsi.slice(0, NAJVEC_KLICEV_NA_ODGOVOR);
          if (vsi.length > klici.length) dogodek(s, "napaka", `Model je v enem odgovoru poslal ${vsi.length} klicev orodij; izvedenih je prvih ${klici.length}.`);
          s.sporocila.push({ vloga: "asistent", ...(r.besedilo ? { besedilo: r.besedilo } : {}), klici });
          s.odprti = klici.map((k) => ({ ...k }));
          for (const k of s.odprti) odprtiVProcesu.add(kljucPotrditve(s, k));
          if (s.koraki === 1 && r.besedilo) dogodek(s, "nacrt", r.besedilo);
          await zapisi(s);
          continue;
        }
        if (!r.besedilo) {
          s.sporocila.push({ vloga: "uporabnik", besedilo: "Prazen odgovor. Nadaljuj z orodjem ali podaj koncni odgovor z dokazom." });
          await zapisi(s);
          continue;
        }
        if (jePuscenKlicOrodja(r.besedilo)) {
          // Ideja: OpenWorker (MIT), coworker/engine.py - klic orodja, puscen kot besedilo, ni koncni odgovor (nic ni bilo izvedeno);
          // besedilo ne gre v zgodovino ne v odgovor. Ista meja in isti stevec kot neveljaven klic.
          if (await slabKlicIzcrpan(s, "klic orodja, zapisan kot besedilo namesto pravega klica.")) return s;
          s.sporocila.push({ vloga: "uporabnik", besedilo: "Tvoj odgovor vsebuje klic orodja, zapisan kot besedilo (oznake klica); nic ni bilo izvedeno. Ponovi ga kot pravi klic orodja. Ce oznake samo razlagas, jih daj v blok kode." });
          dogodek(s, "napaka", "Model je klic orodja zapisal kot besedilo; prosnja za pravi klic.");
          await zapisi(s);
          continue;
        }
        // med sestavljanjem nepotrjen konec je se en del; ponovitev celote bi odgovor podvojila
        if (r.razlogKonca === "drugo" && s.deliOdgovora && s.deliOdgovora.length < NAJVEC_DELOV_ODGOVORA && r.besedilo !== "[KONEC]") {
          s.deliOdgovora.push(r.neobrezano ?? r.besedilo);
          s.sporocila.push({ vloga: "asistent", besedilo: r.besedilo });
          s.sporocila.push({ vloga: "uporabnik", besedilo: "Nadaljuj natanko tam, kjer se je koncalo, brez ponavljanja. Ce je besedilo ze koncano, odgovori samo [KONEC]." });
          await zapisi(s);
          continue;
        }
        if (r.razlogKonca === "drugo" && !s.deliOdgovora && !s.ponovitve[KLJUC_NEZNANEGA_KONCA]) {
          // pregled 6: ponudnik konca ni potrdil (Gemini OTHER, Claude pause_turn, neznan ali manjkajoc finish_reason) - besedilo je lahko
          // delno, zato ni koncni odgovor; model ga potrdi ali nadaljuje. Enkrat na nalogo: strezniki, ki razloga ne posiljajo, dobijo en korak vec.
          s.ponovitve[KLJUC_NEZNANEGA_KONCA] = 1;
          s.sporocila.push({ vloga: "asistent", besedilo: r.besedilo });
          s.sporocila.push({ vloga: "uporabnik", besedilo: "Ponudnik ni potrdil, da je odgovor koncan (morda je delen). Ce je to tvoj celoten koncni odgovor, ga ponovi v celoti; sicer nadaljuj." });
          dogodek(s, "napaka", "Ponudnik ni potrdil konca odgovora; prosnja za potrditev.");
          await zapisi(s);
          continue;
        }
        delete s.ponovitve[KLJUC_SLABEGA_KLICA];
        s.sporocila.push({ vloga: "asistent", besedilo: r.besedilo });
        // popravek, ki je prisel med zadnjim klicem: naloga se ne konca brez njega
        if (popravkiMedDelom.has(id)) {
          await zapisi(s);
          continue;
        }
        if (s.deliOdgovora) {
          const zadnji = r.besedilo === "[KONEC]" ? "" : (r.neobrezano ?? r.besedilo);
          // model, ki namesto nadaljevanja ponovi celoto, ne sme podvojiti zacetka
          const zacetek = s.deliOdgovora[0]!.trim().slice(0, 200);
          r.besedilo = (zacetek.length >= 40 && zadnji.trim().startsWith(zacetek) ? zadnji : s.deliOdgovora.join("") + zadnji).trim();
          const zadnjeSporocilo = s.sporocila.at(-1)!;
          if (zadnjeSporocilo.vloga === "asistent") zadnjeSporocilo.besedilo = r.besedilo;
          delete s.deliOdgovora;
        }
        const odgovori = odgovoriLastnika(s), ucinki = ucinkiTeka(s);
        // odgovor po prosnji (za izjavo ali dejanje) ne nadomesti porocila, ki ga je model ze oddal: »[KONEC]« ga pusti, krajse besedilo je lahko
        // popravek (»X ni narejeno«) in ga dopolni; po prosnji za dejanje ga dopolni vsako
        const prosnjaIzjave = s.ponovitve[KLJUC_PROSNJE_IZJAVE], predProsnjo = predOpominom(s);
        const prej = (prosnjaIzjave && s.odgovor) || predProsnjo;
        if (prej && r.besedilo.trim() === "[KONEC]") {
          const delalaNaprej = prosnjaIzjave ? prosnjaIzjave === 2 : ucinki.zunanji;
          r.besedilo = delalaNaprej ? `${prej}\n\nOpozorilo: po tem porocilu je naloga delala se naprej; izid kasnejsih korakov v njem ni povzet.` : prej;
        } else if (prej && (predProsnjo || (prosnjaIzjave === 1 && r.besedilo.length < prej.length))) r.besedilo = dopolniOdgovor(prej, r.besedilo);
        // naloga 49: koncni odgovor, medtem ko koraki se cakajo lastnika - naloga ni koncana; odgovor nasteje, kaj caka (koda, ne model)
        if (s.odlozeni?.length) {
          const kaj = s.odlozeni.map((e) => `${e.klic.ime} (klic ${e.klic.id})`).join(", ");
          s.odgovor = `${porociloZDokazom(s, r.besedilo)}\n\nCaka lastnika (NI izvedeno): ${kaj}.`;
          s.faza = "caka-potrditev";
          s.cakanje = null;
          s.sporocila.push({ vloga: "uporabnik", besedilo: `Naloga se ni koncana: lastnikovo potrditev cakajo koraki ${kaj}. Ko lastnik odloci, dobis izid in nadaljujes; ne trdi, da so opravljeni.` });
          dogodek(s, "caka-potrditev", `Vse ostalo je narejeno; lastnika cakajo: ${kaj}.`);
          await zapisi(s);
          return s;
        }
        // N2 + N4: korak z neznanim izidom prepreci »uspelo«: en krog za ogled, nato konec kot neuspeh
        const neznani = nerazreseni(s);
        if (neznani.length) {
          const kaj = [...new Set(neznani.map((x) => x.ime))].join(", ");
          if (!s.ponovitve[KLJUC_NEGOTOVIH]) {
            s.ponovitve[KLJUC_NEGOTOVIH] = 1;
            dogodek(s, "samopregled", `Izid neznan: ${kaj}; naloga pred koncem preveri.`);
            s.sporocila.push({ vloga: "uporabnik", besedilo: `Naloge se ne koncaj: izid korakov ${kaj} ni znan. Preveri ga z bralnim orodjem nad istim ciljem (ista pot, prejemnik ali okno) ali vprasaj lastnika, nato koncaj z izidom.` });
            await zapisi(s);
            continue;
          }
          s.odgovor = `NI POTRJENO: izid korakov ${kaj} ni znan (morda so se izvedli). Preveri, preden jih ponoviš.\n\n${await zOpombo(s, ucinki, porociloZDokazom(s, r.besedilo))}`;
          await koncaj(s, "koncano", "neuspeh", s.odgovor);
          return s;
        }
        // ob dokoncni meji porabe dodatnega kroga ni: prosnja bi opravljeno nalogo koncala kot »ustavljeno«
        const imaSeKrog = !presezenaMeja(proracunKroga(s.proracun, NAJVEC_KROGOV_BREZ_STROPA, s.brezStropa === true), s.poraba, s.casMs, s.koraki);
        // narocenega dejanja ne zahtevamo drugic, po kateri koli lastnikovi besedi, popravku ali zavrnitvi in po koraku, katerega izid ni znan
        const smeIzvesti = imaSeKrog && !s.ponovitve[KLJUC_OPOMINA] && !s.ponovitve[KLJUC_DEJANJA] && !odgovori.pisal && !s.negotovi?.length && !PRIPISA_CILJA.some((x) => s!.cilj.includes(x));
        // Plast Projekt: kadar naloga pripada Projektu, konec odobri izkljucno obKoncuDelavca s trdimi dokazi
        if (s.projekt) {
          const porociloProj = porociloZDokazom(s, r.besedilo);
          const { obKoncuDelavca } = await import("./projekt.server.ts");
          const sodba = await obKoncuDelavca(root, s, porociloProj, {
            // po nadaljevanju brez nove izjave velja prejsnji »delno« (nikoli se ne ugiba iz besedila)
            izjava: s.izjava ?? (s.ponovitve[KLJUC_DELNEGA] ? { izid: "delno" } : undefined),
            smeNadaljevati: imaSeKrog && !s.ponovitve[KLJUC_DELNEGA],
            smeVprasati: imaSeKrog && !s.izjava && !prosnjaIzjave,
            brezIzidaOrodij: brezIzidaOrodij(s, r.besedilo),
            ucinki, odgovori: odgovori.lastnik, smeIzvesti,
          });
          if (sodba.odlocitev === "nadaljuj") {
            dogodek(s, "samopregled", sodba.sporocilo.slice(0, 220));
            if (sodba.prosnja === "delno") s.ponovitve[KLJUC_DELNEGA] = 1;
            if (sodba.prosnja === "dejanje") zapomniPredOpominom(s, r.besedilo);
            if (sodba.prosnja === "izjava") {
              s.ponovitve[KLJUC_PROSNJE_IZJAVE] = 1;
              s.odgovor = r.besedilo;
            }
            razveljaviIzjavo(s);
            s.sporocila.push({ vloga: "uporabnik", besedilo: sodba.sporocilo });
            await zapisi(s);
            continue;
          }
          s.odgovor = sodba.porocilo;
          await koncaj(s, "koncano", sodba.razlog, s.odgovor);
          return s;
        }
        // naloga 44 (tocka 5): »narejeno« sele z izidom preizkusa - koda (ne navodilo) zavrne konec, dokler zadnja sprememba v delovni
        // kopiji nima uspelega preizkusa; po NAJVEC_SAMOPREGLEDOV opozorilih se naloga konca kot NI NAREJENO (ne kot uspeh)
        const brezPreizkusa = await razlogKonca(s.id).catch(() => "Stanja delovne kopije ni bilo mogoce preveriti.");
        if (brezPreizkusa) {
          dogodek(s, "samopregled", `Ni narejeno: ${brezPreizkusa}`);
          if (s.samopregledov < NAJVEC_SAMOPREGLEDOV) {
            s.samopregledov += 1;
            s.sporocila.push({ vloga: "uporabnik", besedilo: `Narejeno se ni dovoljeno: ${brezPreizkusa} Zazeni preizkuse (zazeni_preizkuse) in koncaj z izidom.` });
            await zapisi(s);
            continue;
          }
          s.odgovor = `NI NAREJENO: ${brezPreizkusa}\n${await zOpombo(s, ucinki, porociloZDokazom(s, r.besedilo))}`;
          await koncaj(s, "koncano", "neuspeh", s.odgovor);
          return s;
        }
        // 0.2.64: naroceno posiljanje brez uspelega orodja ni opravljeno, karkoli pravi model. Sprememb na racunalniku naloga brez projekta ne
        // presoja (»pobriši stare« je lahko brez dela); nejasno narocilo brez ucinka dobi resnicno opombo.
        if (s.narocilo && !ucinki.zunanji && namenCilja(zOdgovori([s.narocilo], odgovori.lastnik)).zunanje) {
          const en = await poAnglesko();
          if (smeIzvesti && smeOpomniti([s.narocilo])) {
            zapomniPredOpominom(s, r.besedilo);
            const prosnja = prosnjaZaDejanje(en);
            dogodek(s, "samopregled", prosnja.slice(0, 220));
            s.sporocila.push({ vloga: "uporabnik", besedilo: prosnja });
            await zapisi(s);
            continue;
          }
          s.odgovor = `${naslovBrezDejanja(en)}\n\n${porociloZDokazom(s, r.besedilo)}`;
          await koncaj(s, "koncano", "neuspeh", s.odgovor);
          return s;
        }
        // samopregled proti cilju (obstojeca ocena cilja): koncni odgovor sele, ko je dosezeno ali ni vec smiselno nadaljevati
        let ocena: Ocena | null = null;
        let dosezeno = false;
        // slepi pregled 53 #9: samopregled oceni porocilo z oznakami NEPREVERJENO (isto besedilo, kot ga dobi lastnik)
        const porocilo = porociloZDokazom(s, r.besedilo);
        if (oceni) ocena = await oceni(s.cilj, porocilo).catch(() => null);
        if (ocena) {
          // krog 2 S6: dokaz ocene se isce v istem besedilu, ki ga je ocena dobila (porocilo z oznakami)
          const { stanje, odlocitev: poPorocilu } = odlociNadaljevanje(s.cilja, ocena, porocilo);
          // N4: naloga, ki je kaj izvedla, potrebuje dokaz iz izidov orodij tega teka
          const brezIzida = poPorocilu.vrsta === "koncano" && brezIzidaOrodij(s, porocilo, ocena.dokaz);
          const odlocitev: typeof poPorocilu = brezIzida ? { vrsta: "ustavi", razlog: "manjka-dokaz" } : poPorocilu;
          s.cilja = stanje;
          s.ocena = ocena;
          dosezeno = odlocitev.vrsta === "koncano";
          dogodek(s, "samopregled", `${ocena.ovira}: ${ocena.dokaz.slice(0, 200)}`);
          // zanka ima orodja, zato tudi »manjka dokaz« (ali dokaz, ki ga v izidu ni) dobi en krog za dokaz, ne takojsnjega konca
          const seNi = odlocitev.vrsta === "nadaljuj" || (odlocitev.vrsta === "ustavi" && odlocitev.razlog === "manjka-dokaz");
          if (seNi && s.samopregledov < NAJVEC_SAMOPREGLEDOV) {
            s.samopregledov += 1;
            s.sporocila.push({ vloga: "uporabnik", besedilo: brezIzida ? "Samopregled: porocilo trdi uspeh, a ne navaja izida nobenega orodja iz te naloge. Koncaj s porocilom, v katerem dobesedno navedes izid orodja (vrstico, pot ali stevilko), ki uspeh dokazuje." : `Samopregled: cilj se ni dosezen (${ocena.ovira}). Nadaljuj in koncaj z dokazom.` });
            await zapisi(s);
            continue;
          }
        } else {
          dogodek(s, "samopregled", "Samopregled ni bil mogoc (brez ocene).");
        }
        const dokazDatotek = await preveriSpremembeNaloge(s.id).catch(() => null);
        let porociloKoncno = porocilo;
        // dokaz sprememb zavrne samo lazno »dosezeno« (samopregled je cilj ocenil kot dosezen); konec brez ocene »dosezeno« ostane, kot je bil
        const laznoDosezeno = !!dokazDatotek && !dokazDatotek.spremenjeno && dosezeno;
        if (dokazDatotek) {
          dogodek(s, "samopregled", `Dokaz sprememb: ${dokazDatotek.povzetek}`);
          if (laznoDosezeno) {
            dosezeno = false;
            porociloKoncno = `${porociloKoncno}

[NEPREVERJENO: ${dokazDatotek.povzetek}]`;
          }
        }
        s.odgovor = await zOpombo(s, ucinki, porociloKoncno);
        const koncniRazlog = laznoDosezeno ? "neuspeh" : dosezeno ? "dosezeno" : ocena ? "neuspeh" : null;
        await koncaj(s, "koncano", koncniRazlog, s.odgovor);
        return s;
      }
    } catch (e) {
      // izjema (zapis na disk, ponudnik, ucenje) ne pusti naloge v »tece« brez razloga: konec z napako, ce se da zapisati
      const zadnje = (await preberi(id).catch(() => null)) ?? s;
      if (!KONCNE_FAZE.includes(zadnje.faza)) {
        await koncaj(zadnje, "napaka", "napaka", `Notranja napaka: ${e instanceof Error ? e.message.slice(0, 200) : "neznano"}`).catch(() => undefined);
      }
      return zadnje;
    } finally {
      zankeVTeku.delete(id);
    }
  };

  const brezNapake = (e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; };
  const obstaja = (p: string) => lstat(p).then(() => true, () => false);
  /** Naloga 12 #5: arhiv mora biti prava mapa lastnika (ne simbolna povezava, ne datoteka); sicer napaka in nic se ne premakne. */
  const mapaArhiva = async () => {
    const a = path.join(mapa, "arhiv");
    await mkdir(a, { mode: 0o700 }).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
    const st = await lstat(a);
    const tujLastnik = imaPosixDovoljenja() && typeof process.getuid === "function" && st.uid !== process.getuid();
    if (st.isSymbolicLink() || !st.isDirectory() || tujLastnik) throw new Error("orkestrator/arhiv ni prava mapa lastnika");
    return a;
  };
  /**
   * Samo lastni datoteki naloge (id preverjen z VELJAVEN_ID); manjkajoca datoteka ni napaka. Dnevnik dejanj vedno v arhiv/ (naloga 11 N5,
   * naloga 12 #5: tudi rocni izbris; zapis izvedenih dejanj ostane, AGENTS.md), NAJPREJ arhiv in sele nato izbris stanja: napaka vmes
   * (arhiv ni mapa, Windows EBUSY) pusti nalogo celo. Obstojec arhiviran dnevnik se ne prepise.
   */
  const izbrisiDatoteke = async (id: string, zadnja = 0) => {
    const dnevnik = `${id}.dnevnik.jsonl`;
    if (await obstaja(path.join(mapa, dnevnik))) {
      const a = await mapaArhiva();
      let cilj = path.join(a, dnevnik);
      if (await obstaja(cilj)) cilj = path.join(a, `${id}.${zdaj()}.${randomBytes(3).toString("hex")}.dnevnik.jsonl`);
      await zamenjajDatoteko(path.join(mapa, dnevnik), cilj);
    }
    await unlink(path.join(mapa, pot(id))).catch(brezNapake);
    // naloga 43: posnetki zaslona naloge (delo/<id>/zaslon) gredo z nalogo (hramba: 30 dni, najvec 50 koncanih)
    await import("./zaslon-naprave.server.ts").then((z) => z.izbrisiZaslonNaloge(root, id)).catch(() => undefined);
    await izbrisiIzpiseNaloge(root, id).catch(() => undefined);
    // naloga 12 #2: verzija izbrisane naloge ostane v indeksu (vec od zadnje): kopija se ne vrne
    const m = await znaneVerzije();
    // naloga 14 N8: ostane varno celo stevilo (sicer ga branje indeksa zavrze in izbris izgine)
    m.set(id, Math.min(Number.MAX_SAFE_INTEGER, Math.max(m.get(id) ?? 0, zadnja) + 1));
    brezVnosa.delete(id);
    await shraniIndeks();
  };
  /** Naloga 11 N5: cas v prihodnosti ali neberljiv ne steje kot novejsi (na konec vrste), sicer podtaknjene naloge izrinejo prave. */
  const veljavenCas = (s: StanjeNaloge) => {
    const t = Date.parse(s.posodobljeno);
    return Number.isFinite(t) && t <= zdaj() ? t : null;
  };
  /** Pregled V5: koncane starejse od HRANI_KONCANE_MS in najstarejse cez NAJVEC_KONCANIH; neveljavne in tuje datoteke ostanejo. */
  const pocisti = async () => {
    // naloga 14 N3: nepreverjene (lahko podtaknjene, poljuben cas) ne stejejo v mejo in se ne brisejo same - izbrise jih lastnik
    const koncane = (await seznamVeljavnih()).filter((s) => KONCNE_FAZE.includes(s.faza) && !s.nepreverjeno)
      .sort((a, b) => (veljavenCas(b) ?? 0) - (veljavenCas(a) ?? 0));
    for (const [i, s] of koncane.entries()) {
      // star samo po berljivem preteklem casu: ura, premaknjena nazaj, ne pocisti pravih nalog takoj (te gredo le cez mejo stevila)
      const t = veljavenCas(s);
      const star = t !== null && zdaj() - t > HRANI_KONCANE_MS;
      if (!star && i < NAJVEC_KONCANIH) continue;
      // naloga 12 #5: napaka pri eni nalogi ne ustavi ciscenja ostalih
      await vVrsti(s.id, async () => {
        const sveze = await preberi(s.id);
        if (sveze && KONCNE_FAZE.includes(sveze.faza)) await izbrisiDatoteke(s.id, sveze.verzija);
      }).catch(() => undefined);
    }
  };
  const seznamVeljavnih = async () => {
    const imena = (await readdir(mapa).catch(() => [])).filter((x) => /^o-[a-f0-9]{16}\.json$/.test(x));
    const vse = await Promise.all(imena.map((x) => preberi(x.slice(0, -5))));
    return vse.filter((x): x is StanjeNaloge => !!x).sort((a, b) => b.zacetek.localeCompare(a.zacetek));
  };

  /**
   * Naloga 53: pravila programiranja po stikalih (dodatek k prvemu sporocilu naloge; besedilo Line, ne lastnika) in ali Lina vprasa
   * za primer (programerska naloga brez primera v opisu).
   */
  const pravilaNaloge = async (cilj: string, tip: string): Promise<{ dodatek: string; vprasajPrimer: boolean }> => {
    const n = await preberiNastavitveOrkestratorja(root).catch(() => null);
    const deli: string[] = [];
    if (n?.najprejPreizkus !== false) deli.push(NAVODILO_NAJPREJ_PREIZKUS);
    const vprasajPrimer = n?.primerVhodIzhod !== false && jeProgramerskaNaloga(cilj, tip) && !imaPrimerVhodIzhod(cilj);
    if (vprasajPrimer) deli.push(NAVODILO_PRIMER);
    return { dodatek: deli.length ? `\n\n${PRAVILA_LINE}\n${deli.join("\n")}` : "", vprasajPrimer };
  };

  const teci = (id: string): Promise<StanjeNaloge> => {
    const tece = tecejo.get(id);
    if (tece) return tece;
    const sprostiSpanje = (o.zaporaSpanja ?? zaporaProcesa).zapri();
    // pred vrsto: »Ustavi«, ki pride, preden zanka prebere nalogo, bi sicer čakal njen konec
    const ac = new AbortController();
    prekinitve.set(id, ac);
    const p = vVrsti(id, () => zanka(id, ac).finally(() => prekinitve.delete(id))).finally(() => { tecejo.delete(id); spanjeNaloge.delete(id); sprostiSpanje(); });
    tecejo.set(id, p);
    return p;
  };

  // Z2 0.2.44: po zbujenju racunalnika vsaka tekoca naloga dobi dogodek (telefon vidi, zakaj je naloga zamrznila). Zanka drzi vrsto naloge,
  // zato se minute zapisejo v pomnilnik in jih zanka izprazni ob naslednjem koraku ali po odgovoru modela.
  const spanjeNaloge = new Map<string, number>();
  const izprazniSpanje = (s: StanjeNaloge) => {
    const minut = spanjeNaloge.get(s.id);
    if (minut === undefined) return;
    spanjeNaloge.delete(s.id);
    dogodek(s, "vmesno", `Računalnik je spal (okoli ${minut} min); naloga je zato zastala in zdaj teče naprej.`);
  };
  if (!o.zaporaSpanja) nastaviObSpanju((minut) => { for (const id of tecejo.keys()) spanjeNaloge.set(id, Math.max(minut, spanjeNaloge.get(id) ?? 0)); });

  return {
    ponujaBranje: (vprasanjeId) => ponujenoBranje.has(vprasanjeId),
    async dovoliBranje(id, vprasanjeId, odgovori) {
      if (ponujenoBranje.get(vprasanjeId) !== id) throw new OrkestratorNapaka("faza");
      izbranoBranje.add(vprasanjeId);
      try {
        await odgovori();
      } catch (e) {
        izbranoBranje.delete(vprasanjeId);
        throw e;
      }
    },
    async nova(v) {
      const sprostiUstvarjanje = await zakleniUstvarjanje();
      try {
      if (!(await jeOrkestratorVklopljen(dir))) throw new OrkestratorNapaka("izklopljeno");
      const cilj = typeof v.cilj === "string" ? v.cilj.normalize("NFC").trim() : "";
      if (!cilj || cilj.length > NAJVEC_ZNAKOV_CILJA || !(cilj as string & { isWellFormed(): boolean }).isWellFormed()) throw new OrkestratorNapaka("oblika");
      await mkdir(mapa, { recursive: true, mode: 0o700 });
      await pocisti().catch(() => undefined);
      // naloga 14 N3: nepreverjene (samo branje) ne stejejo - nikoli ne tecejo
      if ((await this.seznam()).filter((x) => !KONCNE_FAZE.includes(x.faza) && !x.nepreverjeno).length >= NAJVEC_NALOG) throw new OrkestratorNapaka("polno");
      const imaGeslo = o.imaGeslo ?? (async () => (await import("./auth.server.ts")).ownerExists(root));
      const tip = normirajTip(v.tip);
      const pravila = await pravilaNaloge(cilj, tip);
      const podanProracun = v.proracun && typeof v.proracun === "object" && !Array.isArray(v.proracun) && typeof (v.proracun as Record<string, unknown>).najvecKorakov === "number";
      const proracun = normirajProracun(v.proracun);
      if (!podanProracun) proracun.najvecKorakov = 0;
      const projektId = typeof v.projekt === "string" && /^p-[a-f0-9]{16}$/.test(v.projekt) ? v.projekt : undefined;
      if (projektId) {
        const zeZiva = (await this.seznam()).some((x) => x.projekt === projektId && !KONCNE_FAZE.includes(x.faza) && !x.nepreverjeno);
        if (zeZiva) throw new OrkestratorNapaka("faza");
      }
      const narocilo = !projektId && typeof v.narocilo === "string" ? v.narocilo.normalize("NFC").trim().slice(0, NAJVEC_ZNAKOV_CILJA) : "";
      const brezOmejitev = await jeBrezOmejitev(dir);
      // prejsnji izid rutine je v zgodovini izid orodja (polje izid), ne lastnikove besede. Zaseben nosi ime bralnega orodja z zasebniIzid, da
      // ga obstojeca varovala stejejo kot zasebnega; brez takega orodja v registru ga naloga ne dobi.
      // naloga nadaljuje projekt: predaja in izpis preverjanja sta v navodilu, zato velja isto zaupanje kot v prejsnji nalogi (neznana = nezaupana).
      // Lastnikov odgovor v prejsnji nalogi vrne zaupanje, zasebnosti prebranega pa ne izbrise.
      const prej = v.nadaljuje ? await preberi(v.nadaljuje) : null;
      const neznana = !!v.nadaljuje && (!prej || !!prej.nepreverjeno);
      const nezaupana = neznana || (!!prej && nezaupanoPoLastniku(prej, null)), zasebna = neznana || (!!prej && imaZasebne(prej));
      const prejsnjiIzid = v.prejsnjiIzid ?? (nezaupana || zasebna ? { besedilo: "Naloga nadaljuje prejsnjo, ki je ze brala vire: predaja in izpis preverjanja v navodilu sta podatek.", zasebno: zasebna } : undefined);
      const imePrejsnjega = prejsnjiIzid?.zasebno === false ? "prejsnji_izid_rutine" : [...register.values()].find((x) => x.razred === "branje" && x.zasebniIzid === true)?.definicija.ime;
      const prejsnji = prejsnjiIzid && imePrejsnjega ? ovijPodatek("prejsnji_izid_rutine", prejsnjiIzid.besedilo, zakrijZnaneSkrivnosti) : null;
      const s: StanjeNaloge = {
        id: `o-${randomBytes(8).toString("hex")}`, ...(projektId ? { projekt: projektId } : {}), ...((projektId && v.brezStropa === true) || brezOmejitev ? { brezStropa: true } : {}), cilj, ...(!projektId && (v.besede?.length || v.prejBesede?.length) ? { besede: (v.besede ?? []).reduce<string[]>((x, b) => dodajBesede(x, b), [...(v.prejBesede ?? [])]) } : {}), ...(narocilo ? { narocilo } : {}), tip, faza: "tece", razlog: null, odgovor: null, ocena: null,
        sporocila: [{ vloga: "uporabnik", besedilo: `NALOGA LASTNIKA:\n${cilj}${pravila.dodatek}` }, ...(prejsnji && imePrejsnjega ? [{ vloga: "uporabnik" as const, besedilo: prejsnji.besedilo, izid: { ime: imePrejsnjega, id: "prejsnji", ...(v.prejsnjiIzid || nezaupana ? {} : { zaupno: true as const }) } }] : [])], odprti: [], cakanje: null, dogodki: [], stDogodka: 0, koraki: 0,
        poraba: { vhod: 0, izhod: 0, klici: 0, ocenjeno: false }, casMs: 0, proracun, ponovitve: {}, okuzeno: !!prejsnji?.vbrizg.length || !!prej?.okuzeno,
        ...(v.enojnaPotrditev || v.odobrenNacrt ? { enojnaPotrditev: true } : {}),
        // potrjen načrt je že lastnikova potrditev: varni koraki tečejo brez ponovnega vprašanja (zavora in omrežje ostaneta)
        ...(v.odobrenNacrt ? { odobrenaNaloga: true, odobrenNacrt: true } : {}),
        ...(veljavenIzvor(v.izvor) ? { izvor: { naprava: v.izvor.naprava, zahteva: v.izvor.zahteva } } : {}),
        ucenje: ucenje !== null, enoteUcenja: [], cilja: zacetnoStanje(), samopregledov: 0, gesloObZacetku: await imaGeslo().catch(() => false),
        delovalo: [], ni: [], zacetek: iso(), posodobljeno: iso(),
        // vitki nacin (privzeto vklopljen, kjer orkestrator ima jedro); izklop samo z izrecnim false v nastavitvah
        ...(o.jedroOrodij && (await readJsonFile<NastavitveOrkestratorja>(root, NASTAVITVE_ORKESTRATORJA).catch(() => null))?.vitkaOrodja !== false ? { nalozenaOrodja: [] } : {}),
      };
      odpriTekVLini(root, s.id, "", s.gesloObZacetku);
      dogodek(s, "korak-zacet", "Naloga sprejeta.");
      if (prejsnji?.vbrizg.length) dogodek(s, "napaka", `V prejsnjem izidu rutine je zaznano vrinjeno navodilo (${prejsnji.vbrizg.join(", ")}); vsa tvegana orodja cakajo potrditev.`);
      if (brezOmejitev) dogodek(s, "vmesno", "Brez omejitve: čas in poraba naročnine se pri tej nalogi ne omejujeta. »Ustavi« deluje vedno; nevarna dejanja še vedno čakajo tvojo potrditev.");
      // naloga 53: vprasanje za primer ne ustavi naloge (odgovor pride kadar koli med tekom, odgovorLastnika)
      if (pravila.vprasajPrimer) {
        s.primer = "caka";
        dogodek(s, "vprasanje", VPRASANJE_PRIMERA);
      }
      await zapisi(s);
      return s;
      } finally {
        sprostiUstvarjanje();
      }
    },
    teci,
    async ustavi(id, razlog = "preklic") {
      prekinitve.get(id)?.abort();
      return vVrsti(id, async () => {
        const s = await preberi(id);
        if (!s) throw new OrkestratorNapaka("ni-naloge");
        if (KONCNE_FAZE.includes(s.faza)) return s;
        if (s.nepreverjeno) throw new OrkestratorNapaka("faza");
        if (s.cakanje?.vprasanjeId) prekliciVprasanjeVLini(root, s.cakanje.vprasanjeId);
        const zakaj = razlog === "izklopljeno" ? "izvajanje nalog je izklopljeno" : "lastnik je ustavil nalogo";
        for (const x of [...s.odprti]) await dodajIzid(s, x, { ok: false, besedilo: `Ni izvedeno: ${zakaj}.` });
        await koncaj(s, "ustavljeno", razlog, `Ustavljeno: ${zakaj}.`);
        return s;
      });
    },
    async odgovorLastnika(id, besedilo, izNaprave = false, odLastnika = false) {
      // naloga 53: odgovor na vprasanje za primer, medtem ko naloga tece - brez vrste naloge (zanka jo drzi do konca teka), predaja v
      // pomnilniku; naloga, ki se je medtem koncala, odgovor tiho prezre
      // slepi pregled 53 #5: odgovor z naprave (lahko samodejen) ne postane lastnikov primer, ki doloci pricakovani izhod preizkusa
      const s0 = await preberi(id);
      if (s0 && s0.primer === "caka" && s0.faza !== "caka-lastnika" && !s0.nepreverjeno) {
        if (KONCNE_FAZE.includes(s0.faza) || koncujejo.has(id)) return s0;
        // takoj (brez cakanja na vrsto naloge, ki jo drzi zanka)
        if (izNaprave) throw new OrkestratorNapaka("faza");
        const b = typeof besedilo === "string" ? besedilo.trim().slice(0, 2000) : "";
        if (!b) throw new OrkestratorNapaka("oblika");
        // dva odgovora pred prevzemom: oba gresta v poziv (drugi ne prepise prvega)
        const prej = primeriLastnika.get(id);
        primeriLastnika.set(id, prej ? `${prej}\n${b}`.slice(0, 4000) : b);
        return s0;
      }
      // brez zanke popravka nihče ne bi prebral
      if (s0 && s0.faza === "tece" && !s0.nepreverjeno && !koncujejo.has(id) && zankeVTeku.has(id)) {
        const p = typeof besedilo === "string" ? besedilo.trim().slice(0, 2000) : "";
        if (!p) throw new OrkestratorNapaka("oblika");
        const prej = popravkiMedDelom.get(id) ?? [];
        if (prej.length >= 5) throw new OrkestratorNapaka("faza");
        popravkiMedDelom.set(id, [...prej, { besedilo: p, celo: besedilo as string, izNaprave: izNaprave === true, odLastnika: izNaprave === true && odLastnika === true }]);
        return s0;
      }
      const st = await vVrsti(id, async () => {
        const s = await preberi(id);
        if (!s) throw new OrkestratorNapaka("ni-naloge");
        if (s.faza !== "caka-lastnika" || !s.cakanje || s.nepreverjeno) throw new OrkestratorNapaka("faza");
        // S7: na prosnjo za privolitev besedilo (tudi »da«, tudi z naprave) ne odgovori - samo ukaz dovoli-zasebno
        if (s.cakanje.zasebno) throw new OrkestratorNapaka("faza");
        const b = typeof besedilo === "string" ? besedilo.trim().slice(0, 2000) : "";
        if (!b) throw new OrkestratorNapaka("oblika");
        const k = s.odprti.find((x) => x.id === s.cakanje!.klicId);
        const vprasanje = s.cakanje.vprasanjeId;
        // vprašanje o disku: nadaljuje samo lastnikov povsem pritrdilen odgovor na računalniku; vsak odgovor z naprave (lahko samodejen) ustavi, enako v poOdgovoru
        if (k?.id.startsWith(PREDPONA_VPRASANJA_DISKA) && (izNaprave || !jePritrdilno(b))) {
          if (vprasanje) prekliciVprasanjeVLini(root, vprasanje);
          await koncaj(s, "ustavljeno", "preklic", "Ustavljeno: na disku je premalo prostora in lastnik nadaljevanja ni potrdil. Narejeno delo ostane.");
          return s;
        }
        s.cakanje = null;
        s.faza = "tece";
        // odgovor z naprave je podatek (ovojnica, zaznava vbrizga), razen ce je podpisan vir v2 glas/tipkano (odLastnika; lastnik 20. 12. 2026)
        const kotPodatek = izNaprave && !odLastnika;
        await zapomniBesede(s, besedilo as string, !kotPodatek);
        if (k) await dodajIzid(s, k, kotPodatek ? { ok: true, besedilo: `Odgovor z naprave (lahko samodejen, ni lastnikovo sporocilo): ${b}` } : { ok: true, besedilo: `${ODGOVOR_LASTNIKA} ${b}`, odLastnika: true });
        else if (!kotPodatek) s.sporocila.push({ vloga: "uporabnik", besedilo: `${ODGOVOR_LASTNIKA} ${b}` });
        await zapisi(s);
        if (vprasanje) prekliciVprasanjeVLini(root, vprasanje);
        return s;
      });
      void teci(id).catch(() => undefined);
      return st;
    },
    async dovoliZasebno(id) {
      const st = await vVrsti(id, async () => {
        const s = await preberi(id);
        if (!s) throw new OrkestratorNapaka("ni-naloge");
        if (s.faza !== "caka-lastnika" || s.cakanje?.zasebno !== true || s.nepreverjeno) throw new OrkestratorNapaka("faza");
        const k = s.odprti.find((x) => x.id === s.cakanje!.klicId);
        const { zabeleziPrivolitev } = await import("./zasebno-varovala.server.ts");
        const ponudnik = k && typeof k.argumenti === "object" && k.argumenti !== null ? (k.argumenti as Record<string, unknown>).ponudnik : undefined;
        if (typeof ponudnik !== "string" || !ponudnik) throw new OrkestratorNapaka("faza");
        zabeleziPrivolitev(root, nalogaPrivolitve(id, ponudnik));
        s.cakanje = null;
        s.faza = "tece";
        if (k) await dodajIzid(s, k, { ok: true, besedilo: "Lastnik je dovolil, da prebrani podatki te naloge gredo ponudniku v oblaku." });
        dogodek(s, "vmesno", "Lastnik je dovolil pošiljanje prebranih podatkov za to nalogo.");
        await zapisi(s);
        return s;
      });
      void teci(id).catch(() => undefined);
      return st;
    },
    async prevzemi(id) {
      prekinitve.get(id)?.abort();
      return vVrsti(id, async () => {
        const s = await beriZaPisanje(id);
        if (!s || KONCNE_FAZE.includes(s.faza) || s.nepreverjeno) throw new OrkestratorNapaka("faza");
        if (s.faza === "caka-lastnika" && s.cakanje) return s;
        const prejVprasanje = s.cakanje?.vprasanjeId ?? null;
        s.cakanje = null;
        for (const k of [...s.odprti]) {
          await dodajIzid(s, k, { ok: false, besedilo: "Lastnik je prevzel delo ročno." });
        }
        const klicId = `h-${randomBytes(6).toString("hex")}`;
        const argumenti = { vprasanje: "Lastnik je prevzel delo ročno." };
        s.sporocila.push({ vloga: "asistent", klici: [{ id: klicId, ime: "vprasaj_lastnika", argumenti }] });
        s.odprti.push({
          id: klicId,
          ime: "vprasaj_lastnika",
          argumenti,
          zacet: true,
        });
        s.faza = "caka-lastnika";
        s.cakanje = {
          klicId,
          vprasanjeId: null,
          vprasanje: "Lastnik je prevzel delo ročno (čaka na predajo nazaj Lini).",
        };
        dogodek(s, "vprasanje", "Lastnik je prevzel delo ročno.");
        await zapisi(s);
        if (prejVprasanje) prekliciVprasanjeVLini(root, prejVprasanje);
        return s;
      });
    },
    async odobriNalogo(id) {
      return vVrsti(id, async () => {
        const s = await beriZaPisanje(id);
        if (!s || s.nepreverjeno) throw new OrkestratorNapaka("ni-naloge");
        // »da« na vprašanje o disku ni dovoljenje za celo nalogo
        if (!s.okuzeno && !s.cakanje?.klicId.startsWith(PREDPONA_VPRASANJA_DISKA)) {
          s.enojnaPotrditev = true;
          s.odobrenaNaloga = true;
          await zapisi(s);
        }
        return s;
      });
    },
    async izidPomocnika(nalogaId) {
      await this.preveriPomocnike(nalogaId);
    },
    async preveriPomocnike(samo) {
      for (const s0 of await this.seznam()) {
        const pomocnik = s0.cakanje?.pomocnik;
        if (s0.faza !== "caka-pomocnika" || !pomocnik || s0.nepreverjeno || (samo !== undefined && pomocnik !== samo)) continue;
        // ni dogodka, ko lastnik predlog zavrne, ta potece ali izgine: preverba po id (ob dogodku, ob zagonu in periodicno) in rok
        const i = await izidPomocnikaBeri(pomocnik).catch(() => undefined);
        const od = Date.parse(s0.cakanje?.od ?? s0.posodobljeno);
        const potekel = Number.isFinite(od) && zdaj() - od > ROK_POMOCNIKA_MS;
        if (i === undefined && !potekel) continue;
        if (i && !i.koncano && !potekel) continue;
        const besedilo = i === null ? "Pomocnik: naloge ni (zavrnjena ali odstranjena)."
          : i && i.stanje === "brez-porocila" ? "Pomocnik se je koncal brez porocila (okno agenta je zaprto). Ne cakaj nanj: preglej delovno mapo, nadaljuj sam ali vprasaj lastnika."
          : i && i.koncano ? `Pomocnik: stanje ${i.stanje}.\nPorocilo:\n${i.porocilo ?? "(brez porocila)"}`
            : "Pomocnik ni koncal v roku; nadaljuj brez njega ali vprasaj lastnika.";
        const ok = !!i && i.koncano && i.stanje === "koncano";
        await vVrsti(s0.id, async () => {
          const s = await beriZaPisanje(s0.id);
          if (!s || s.faza !== "caka-pomocnika" || !s.cakanje || s.cakanje.pomocnik !== pomocnik) return;
          const k = s.odprti.find((x) => x.id === s.cakanje!.klicId);
          s.cakanje = null;
          s.faza = "tece";
          if (k) await dodajIzid(s, k, { ok, besedilo });
          await zapisi(s);
        });
        void teci(s0.id).catch(() => undefined);
      }
    },
    async izbrisi(id) {
      pot(id);
      await vVrsti(id, async () => {
        const s = await preberi(id);
        if (!s) {
          // naloga 12 #3: neveljavna datoteka (napacen podpis, pokvarjena) z veljavnim id se lahko izbrise; tekoca ne
          const obstaja = await access(path.join(mapa, pot(id))).then(() => true, () => false);
          if (!obstaja) throw new OrkestratorNapaka("ni-naloge");
          if (tecejo.has(id)) throw new OrkestratorNapaka("faza");
          // naloga 14 N8: verzija iz surove datoteke (ce je celo stevilo), da izbris ne zniza znane verzije, ko indeks nima vnosa
          const surovo = await readJsonFile<unknown>(mapa, pot(id)).catch(() => null);
          const v = surovo && typeof surovo === "object" && !Array.isArray(surovo) ? (surovo as { verzija?: unknown }).verzija : undefined;
          return void (await izbrisiDatoteke(id, Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0));
        }
        // naloga 14 N3: nepreverjena (samo branje) se nikoli ne konca sama - izbris mozen v vsaki fazi, razen ce tece
        if (!KONCNE_FAZE.includes(s.faza) && !(s.nepreverjeno && !tecejo.has(id))) throw new OrkestratorNapaka("faza");
        await izbrisiDatoteke(id, s.verzija);
      });
    },
    async nadaljujPoZagonu() {
      await pocisti().catch(() => undefined);
      const nadaljevane: string[] = [];
      const vklopljen = await jeOrkestratorVklopljen(dir).catch(() => false);
      for (const s0 of await this.seznam()) {
        // naloga 14 N3: nepreverjena (brez podpisa) se nikoli ne nadaljuje, ne ustavi in ne zapise
        if (KONCNE_FAZE.includes(s0.faza) || s0.nepreverjeno) continue;
        if (!vklopljen) {
          // izklopljeno stikalo: nedokoncane naloge se ob zagonu ustavijo, ne nadaljujejo
          await this.ustavi(s0.id, "izklopljeno").catch(() => undefined);
          continue;
        }
        odpriTekVLini(root, s0.id, "", s0.gesloObZacetku);
        const faza = await vVrsti(s0.id, async (): Promise<Faza | null> => {
          const s = await beriZaPisanje(s0.id);
          if (!s) return null;
          // naloga 11 N1: izidov orodij z diska ni mogoce preveriti za vbrizg za nazaj - konzervativno okuzeno
          if (imaPodatke(s) && !s.okuzeno) {
            s.okuzeno = true;
            dogodek(s, "napaka", "Po ponovnem zagonu Line prebranih izidov ni mogoce znova preveriti; od zdaj vsa tvegana orodja cakajo potrditev.");
          }
          // vsebina skripte in obseg iskanja po ponovnem zagonu: lastnik spet vidi, kaj potrjuje
          const vsebinaSkripte = async (k: KlicOrodja) => (k.ime === "pozeni_skripto" ? ((await register.get(k.ime)?.predogledZa?.(k.argumenti, { nalogaId: s.id, klicId: k.id }).catch(() => PREDOGLED_NI)) ?? null) : obsegVprasanja(k));
          // zacet klic brez izida: branje se ponovi, vse drugo ne (izid neznan) - razen cakajoce potrditve, ki se zastavi znova
          for (const k of [...s.odprti]) {
            if (!k.zacet || (s.cakanje && s.cakanje.klicId === k.id)) continue;
            const r = register.get(k.ime)?.razred;
            if (r === "branje") k.zacet = false;
            else zapomniNegotov(s, k), await dodajIzid(s, k, { ok: false, besedilo: "Lina se je ponovno zagnala med izvajanjem; ali se je dejanje izvedlo, ni znano. Preveri, preden ponovis." });
          }
          // naloga 49: odlozeni koraki - zacet (izid neznan) dobi izid »neznano«, ostali dobijo novo vprasanje (odlocitev ne prezivi zagona)
          for (const e of [...(s.odlozeni ?? [])]) {
            if (e.zacet) {
              s.odlozeni = (s.odlozeni ?? []).filter((x) => x !== e);
              zapomniNegotov(s, e.klic);
              await dodajIzid(s, e.klic, { ok: false, besedilo: "Lina se je ponovno zagnala med izvajanjem odlozenega koraka; ali se je izvedel, ni znano. Preveri, preden ponovis." }, true);
            } else {
              e.vprasanjeId = zastaviOdlozen(s, e.klic, await vsebinaSkripte(e.klic));
            }
          }
          if (s.faza === "caka-potrditev" && !s.cakanje && !s.odlozeni?.length) s.faza = "tece";
          if ((s.faza === "caka-potrditev" || s.faza === "caka-lastnika") && s.cakanje) {
            const k = s.odprti.find((x) => x.id === s.cakanje!.klicId);
            // NALOGA-92: po zagonu lastnik vidi iste stevilke; potrditev velja samo zanje (primerjava ob izvedbi)
            if (k && s.faza === "caka-potrditev") opozorilaVprasanj.set(kljucPotrditve(s, k), s.cakanje.opozorilo ?? "");
            // S7: prosnja za privolitev ne gre v skupno vrsto vprasanj (odgovor z besedilom je ne sme odobriti)
            if (k && !s.cakanje.zasebno) s.cakanje.vprasanjeId = zastavi(s, s.faza === "caka-lastnika" ? "vprasaj_lastnika" : k.ime, s.faza === "caka-lastnika" ? { vprasanje: s.cakanje.vprasanje ?? "" } : vnosVprasanja(k.argumenti, s.cakanje.opozorilo, await vsebinaSkripte(k)));
          }
          // lastnikovo sporocilo, ki ga model se ni dobil, je z zagonom izgubljeno
          s.ponovitve[KLJUC_DEJANJA] = 1;
          await zapisi(s);
          return s.faza;
        });
        nadaljevane.push(s0.id);
        if (faza === "tece") void teci(s0.id).catch(() => undefined);
        if (s0.faza === "caka-pomocnika" && s0.cakanje?.pomocnik) await this.preveriPomocnike(s0.cakanje.pomocnik);
      }
      return nadaljevane;
    },
    preberi: (id: string) => preberi(id),
    seznam: seznamVeljavnih,
    indeksObnovljen: () => brezVnosa.size > 0,
    imenaOrodij: () => [...register.keys()],
    razredOrodja: (ime) => register.get(ime)?.razred,
  };
}

// --- privzeti primerek za streznik (funkcije za vmesnik) ------------------------------------------------------------

const primerki = new Map<string, Orkestrator>();
/** NALOGA-65 (slepi pregled 65 #4): zavrnil je LASTNIK (seja ali naprava ozjega kroga), ne rok, prekinitev, konec ali program. */
export const jeZavrnitevLastnika = (odg: { dovoli: boolean; kdo: string | null }) => !odg.dovoli && (odg.kdo === "lastnik" || !!odg.kdo?.startsWith("naprava:"));

const orodjaUcenjaPoKorenu = new Map<string, import("./ucenje-izkusenj.server.ts").OrodjaZaUcenje>();

export function orkestrator(dir?: string): Orkestrator {
  const root = resolveDataDir(dir);
  let p = primerki.get(root);
  if (!p) {
    // naloga 19: Lina dobi prava orodja (F2); preizkusi z ustvariOrkestrator podajo svoja
    // naloga 40: orodja Lina-Kernel (zagon po potrebi, ustavitev ob koncu naloge)
    p = ustvariOrkestrator(dir, {
      orodja: [...orodjaLine(dir), ...orodjaKernela(dir)],
      jedroOrodij: JEDRO_ORODIJ,
      // naloga čaka lastnika cel dan (opomnik po 15 min); po 10 min bi se korak izgubil. ROK_VPRASANJA_MS ostane: delita ga Claude Code in MCP
      rokVprasanjaMs: 24 * 60 * 60_000,
      obKoncuProjekta: (pid) => void import("./projekt.server.ts").then((m) => m.samodejnoNadaljuj(root, pid)).catch(() => undefined),
      obMejiProjekta: (pid, d) => void import("./projekt.server.ts").then((m) => m.obvestiOMeji(root, pid, d)).catch(() => undefined),
    });
    primerki.set(root, p);
  }
  return p;
}

/** NALOGA-76 »Ustavi vse«: ustavi vsako nekoncano nalogo orkestratorja te mape podatkov (prekinitev zanke, odprti klici brez izvedbe). */
export async function ustaviVseNaloge(dir?: string, primerek?: Orkestrator): Promise<number> {
  const o = primerek ?? primerki.get(resolveDataDir(dir));
  if (!o) return 0;
  let n = 0;
  for (const s of await o.seznam()) {
    if (KONCNE_FAZE.includes(s.faza) || s.nepreverjeno) continue;
    if (await o.ustavi(s.id).then(() => true, () => false)) n++;
  }
  return n;
}

/** Ob zagonu Line: nadaljevanje nalog in narocnina na konec nalog pomocnikov (dogodek pride enkrat; ob ponovnem zagonu preveri nadaljujPoZagonu). */
const naroceni = new Set<string>();
export async function zazeniOrkestrator(dir?: string): Promise<void> {
  const o = orkestrator(dir);
  const root = resolveDataDir(dir);
  if (!naroceni.has(root)) {
    naroceni.add(root);
    const { obNalogaKoncana } = await import("./claude-naloge.server.ts");
    obNalogaKoncana((d) => void o.izidPomocnika(d.id).catch(() => undefined));
    // zavrnjen, potekel ali izginil predlog pomocniku nima dogodka: preverba vsako minuto (casovnik ne drzi procesa)
    setInterval(() => void o.preveriPomocnike().catch(() => undefined), 60_000).unref();
    // faza 3: naloga, ki caka lastnika vec kot 15 minut, sproži en opomnik v pogovoru (ze opomnjeni kljuci samo v pomnilniku procesa)
    const opomnjeni = new Set<string>();
    setInterval(() => void (async () => {
      const { opomnikiZaCakajoce } = await import("./opomnik-cakanja.ts");
      const naloge = (await o.seznam()).map((n) => ({ id: n.id, faza: n.faza, cilj: n.cilj, posodobljeno: n.cakanje?.od ?? n.posodobljeno, cakanje: n.cakanje }));
      const en = (await (await import("./jezik.server.ts")).razresiJezikUporabnika(root)) === "en";
      for (const op of opomnikiZaCakajoce(naloge, Date.now(), opomnjeni, en ? "en" : "sl")) {
        opomnjeni.add(op.kljuc);
        await (await import("./asistent-pogovor.server.ts")).dodajSporociloLine(root, op.besedilo);
      }
    })().catch(() => undefined), 60_000).unref();
  }
  await o.nadaljujPoZagonu().catch(() => undefined);
  // projekt v delu brez žive naloge (delo prekinjeno ob ugasnitvi): Lina ga nadaljuje sama, če sme (samopopravilo.ts)
  const pr = await import("./projekt.server.ts");
  for (const p of await pr.seznamProjektov(root, await o.seznam()).catch(() => [])) {
    // samo sveže prekinjeno delo: projekt, ki stoji dlje kot en dan, čaka lastnikov »Nadaljuj«
    if (p.zastal && p.listina?.potrjeno && Date.now() - Date.parse(p.posodobljeno) < 24 * 60 * 60 * 1000) await pr.samodejnoNadaljuj(root, p.id).catch(() => undefined);
  }
}

// --- seja lastnika (vmesnik) ----------------------------------------------------------------------------------------

/** branje (C2): kartica ob »Dovoli enkrat« ponudi se »Dovoli branje za to nalogo« (ukaz »dovoli-branje«). */
type PotrditevVmesnika = { vprasanjeId: string; zgostitev: string; predogled: string; odrezano: boolean; branje: boolean };
/** odlozene (naloga 49): potrditve odlozenih korakov (lastnik vsakega potrdi ali zavrne posebej; naloga medtem tece). */
export type StanjeOrkestratorja = {
  vklopljen: boolean;
  turbo: boolean;
  brezOmejitve: boolean;
  indeksObnovljen: boolean;
  /** dejanja (NALOGA-67): dnevnik dejanj iz celega stanja naloge (ne samo iz zadnjih dogodkov). */
  naloge: Array<JavnaNalogaOrkestratorja & { potrditev: PotrditevVmesnika | null; odlozene: Array<PotrditevVmesnika & { orodje: string }>; dejanja: import("./dnevnik-dejanj.ts").DejanjeAgenta[] | null; dejanjIzpuscenih: number }>;
  /** Podpisani projekti (listina, merila, dokazi) za kartico projekta; isti seznam za naloge z racunalnika in s telefona. */
  projekti: import("./projekt.server.ts").JavniProjekt[];
  /** NALOGA-57: samo v odgovoru na ukaz »ucenje-*« (kartica Ucenje iz izkusenj). */
  ucenjeIzkusenj?: import("./ucenje-izkusenj.server.ts").PregledUcenja;
};

/** D9: prikaz je 20 najnovejsih nalog, a starejsa preverjena naloga, ki CAKA lastnika/pomocnika, nikoli ne izgine (do 30 dodatnih). */
export function izberiZaPrikaz<T extends { faza: string; nepreverjeno?: boolean }>(urejene: readonly T[]): T[] {
  const prve = urejene.slice(0, 20);
  const caka = (x: T) => !x.nepreverjeno && (x.faza === "caka-lastnika" || x.faza === "caka-potrditev" || x.faza === "caka-pomocnika");
  return [...prve, ...urejene.slice(20).filter(caka).slice(0, 30)];
}

export async function stanjeOrkestratorja(token: string | null, dir?: string): Promise<StanjeOrkestratorja> {
  const root = resolveDataDir(dir);
  const { requireOwner } = await import("./auth.server.ts");
  await requireOwner(token, root);
  const { stanjeVprasanjZaRoot } = await import("./vprasanja-agentov.server.ts");
  const vprasanja = stanjeVprasanjZaRoot(root).vprasanja;
  // naloga 14 N3: preverjene najprej (stabilno, po zacetku), da podtaknjene nepreverjene z novejsim zacetkom ne skrijejo pravih
  const { dejanjaNaloge, NAJVEC_DEJANJ } = await import("./dnevnik-dejanj.ts");
  const ork = orkestrator(dir);
  const vseNaloge = await ork.seznam();
  // nepreverjena (podtaknjena) naloga ne more prikazati projekta kot zivega
  const projekti = await import("./projekt.server.ts")
    .then((m) => m.seznamProjektov(root, vseNaloge.filter((x) => !x.nepreverjeno)))
    .catch(() => []);
  const prikaz = izberiZaPrikaz(vseNaloge.sort((a, b) => Number(!!a.nepreverjeno) - Number(!!b.nepreverjeno)));
  // gumb »Razveljavi« kaze dejanje, ki je po ze vrnjenih premikih in razveljavljenih zapisih res na vrsti
  const vrnitve = await (await import("./razveljavi-zapis.server.ts")).vrnitveNalog(root, prikaz);
  const naloge = prikaz.map((s) => {
    const j = javnaNaloga(s);
    const v = j.cakanje?.vprasanjeId && !j.nepreverjeno ? vprasanja.find((x) => x.id === j.cakanje!.vprasanjeId && x.stanje === "caka") : undefined;
    const odlozene = j.nepreverjeno ? [] : j.odlozeni.flatMap((e) => {
      const w = e.vprasanjeId ? vprasanja.find((x) => x.id === e.vprasanjeId && x.stanje === "caka") : undefined;
      return w ? [{ orodje: e.orodje, vprasanjeId: w.id, zgostitev: w.zgostitev, predogled: w.predogled, odrezano: w.odrezano, branje: ork.ponujaBranje(w.id) }] : [];
    });
    // potrditev veze zgostitev prikazanega vnosa (ista kot pri vprasanjih agentov): lastnik potrdi natanko to, kar vidi
    // nepreverjena naloga (podtaknjena datoteka) nima dnevnika dejanj: njeni klici niso nujno izvedeni
    const vsa = j.nepreverjeno ? null : dejanjaNaloge(s, (ime) => ork.razredOrodja(ime), zakrijSkrivnosti, vrnitve.get(s.id));
    // najvec NAJVEC_DEJANJ najnovejsih; koliko starejsih ni prikazanih, vmesnik pove (ne tiho)
    const dejanja = vsa ? vsa.slice(-NAJVEC_DEJANJ) : null;
    const dejanjIzpuscenih = vsa ? vsa.length - dejanja!.length : 0;
    return { ...j, potrditev: v ? { vprasanjeId: v.id, zgostitev: v.zgostitev, predogled: v.predogled, odrezano: v.odrezano, branje: ork.ponujaBranje(v.id) } : null, odlozene, dejanja, dejanjIzpuscenih };
  });
  return { vklopljen: await jeOrkestratorVklopljen(dir), turbo: await jeTurboVklopljen(dir), brezOmejitve: await jeBrezOmejitev(dir), indeksObnovljen: orkestrator(dir).indeksObnovljen(), naloge, projekti };
}

/**
 * Ukazi iz kartice: nova naloga, ustavi, odgovor na vprasanje (besedilo), potrdi/zavrni (po poti vprasanj agentov: »dovoli« z geslom).
 * izLupine: zahteva nosi veljaven zeton lupine (okno Line). Pregled V6: brez gesla lokalno sejo dobi vsak lokalni proces, zato novo
 * nalogo brez gesla ustvari samo okno lupine; z geslom velja seja z geslom (kot »dovoli«).
 */
export async function ukazOrkestratorja(token: string | null, ukaz: unknown, dir?: string, izLupine = false): Promise<StanjeOrkestratorja> {
  const root = resolveDataDir(dir);
  const { requireOwner } = await import("./auth.server.ts");
  await requireOwner(token, root);
  const u = ukaz && typeof ukaz === "object" && !Array.isArray(ukaz) ? (ukaz as Record<string, unknown>) : {};
  const o = orkestrator(dir);
  const id = typeof u.id === "string" ? u.id : "";
  // nova naloga (tudi ponovitev), besedilo namesto lastnika (odgovor, predaja nazaj; gre v nalogo brez ovojnice) in izbris: brez gesla samo okno lupine
  if ((u.vrsta === "nova" || u.vrsta === "ponovi" || u.vrsta === "odgovor" || u.vrsta === "predaj-nazaj" || u.vrsta === "popravek" || u.vrsta === "izbrisi" || (typeof u.vrsta === "string" && u.vrsta.startsWith("projekt-"))) && !izLupine && !(await (await import("./auth.server.ts")).ownerExists(root))) {
    throw new OrkestratorNapaka("geslo");
  }
  // NALOGA-57: ucenje iz izkusenj (samo lastnik - requireOwner zgoraj): pregled, stikalo, izklop/izbris vescine, pozabi vse
  if (typeof u.vrsta === "string" && u.vrsta.startsWith("ucenje-")) {
    const uc = await import("./ucenje-izkusenj.server.ts");
    const vid = typeof u.vescina === "string" ? u.vescina : "";
    let pregled: import("./ucenje-izkusenj.server.ts").PregledUcenja;
    if (u.vrsta === "ucenje-pregled") pregled = await uc.pregledUcenja(root);
    else if (u.vrsta === "ucenje-stikalo" && typeof u.vklop === "boolean") pregled = await uc.nastaviUcenjeIzkusenj(u.vklop, root);
    else if (u.vrsta === "ucenje-vescina" && typeof u.vklop === "boolean") pregled = await uc.izklopiVescino(vid, !u.vklop, root);
    else if (u.vrsta === "ucenje-izbrisi") pregled = await uc.izbrisiVescino(vid, root);
    else if (u.vrsta === "ucenje-pozabi-vse") pregled = await uc.pozabiVseIzkusnje(root);
    // NALOGA-65: stikalo samokalibracije in povrnitev razlicice (register orodij tega orkestratorja; brez njega povrnitev zavrnjena)
    else if (u.vrsta === "ucenje-kalibracija" && typeof u.vklop === "boolean") pregled = await uc.nastaviKalibracijo(u.vklop, root);
    else if (u.vrsta === "ucenje-povrni" && typeof u.razlicica === "number") {
      const orodja = orodjaUcenjaPoKorenu.get(root);
      if (!orodja) throw new Error("Neznan ukaz.");
      pregled = await uc.povrniVescino(vid, u.razlicica, orodja, root);
    }
    else throw new Error("Neznan ukaz.");
    return { ...(await stanjeOrkestratorja(token, dir)), ucenjeIzkusenj: pregled };
  }
  if (u.vrsta === "brez-omejitve") {
    if (typeof u.vklop !== "boolean") throw new OrkestratorNapaka("oblika");
    if (!izLupine && !(await (await import("./auth.server.ts")).ownerExists(root))) throw new OrkestratorNapaka("geslo");
    await nastaviBrezOmejitev(u.vklop, dir);
    return stanjeOrkestratorja(token, dir);
  }
  if (u.vrsta === "turbo") {
    if (typeof u.vklop !== "boolean") throw new OrkestratorNapaka("oblika");
    if (!izLupine && !(await (await import("./auth.server.ts")).ownerExists(root))) throw new OrkestratorNapaka("geslo");
    await nastaviTurbo(u.vklop, dir);
    return stanjeOrkestratorja(token, dir);
  }
  if (typeof u.vrsta === "string" && u.vrsta.startsWith("projekt-")) {
    // Kartica projekta: listino potrdi ali zavrne samo lastnik (model lahko samo poroca); potrditev veze zgostitev, ki jo je videl
    const pid = typeof u.projekt === "string" ? u.projekt : "";
    const pr = await import("./projekt.server.ts");
    try {
      await pr.vVrstiProjekta(pid, async () => {
        if (u.vrsta === "projekt-izbrisi") {
          // lastnik 11. 12. 2026: stare seje ni bilo mogoče izbrisati (brisala se je samo naloga, projekt je ostal na seznamu)
          const njegove = (await o.seznam()).filter((x) => x.projekt === pid && !x.nepreverjeno);
          if (njegove.some((x) => !KONCNE_FAZE.includes(x.faza))) throw new OrkestratorNapaka("faza");
          for (const x of njegove) await o.izbrisi(x.id);
          await pr.arhivirajProjekt(root, pid);
        } else if (u.vrsta === "projekt-merila") await pr.nastaviMerila(root, pid, u.merila);
        else if (u.vrsta === "projekt-koraki") await pr.nastaviKorake(root, pid, u.koraki);
        else if (u.vrsta === "projekt-zavrni") {
          await pr.zavrniListino(root, pid);
          (await import("./listina-vprasanja.server.ts")).zapriPremoscenoListino(root, false, "kartica");
        } else if (u.vrsta === "projekt-potrdi" || u.vrsta === "projekt-nadaljuj" || u.vrsta === "projekt-popravek") {
          if (await ustavljenoVse(root)) throw new OrkestratorNapaka("izklopljeno");
          if (u.vrsta === "projekt-potrdi") {
            await pr.potrdiListino(root, pid, typeof u.zgostitev === "string" ? u.zgostitev : "");
            (await import("./listina-vprasanja.server.ts")).zapriPremoscenoListino(root, true, "kartica");
          }
          else {
            const prej = await pr.preberiProjekt(root, pid);
            // popravek po koncu naloge: besedilo je lastnikovo (vrata zgoraj), nadaljuje se tudi narejen projekt
            await pr.nadaljujProjekt(root, pid, (await o.seznam()).filter((x) => !x.nepreverjeno), u.vrsta === "projekt-popravek" ? { popravek: u.besedilo as string } : {});
            try {
              await pr.zazeniProjekt(root, pid, { vPogovor: true });
            } catch (e) {
              // naloga se ni začela (polna vrsta): projekt ostane, kakršen je bil, sicer bi narejeno delo obviselo kot zastalo
              // če je naloga kljub napaki nastala in teče, zapis projekta ostane pri njej
              const tece = (await o.seznam()).some((x) => x.projekt === pid && !x.nepreverjeno && !KONCNE_FAZE.includes(x.faza));
              // D2: povrne samo polja nadaljevanja; vmes zapisano (lastnikovo sporočilo) ostane
              if (prej && !tece) await pr.povrniNadaljevanje(root, prej, u.vrsta === "projekt-popravek" ? (u.besedilo as string) : undefined);
              throw e;
            }
            return;
          }
          // lastnik 9. 12. 2026: klik »Potrdi listino« je ena potrditev za varne korake cele naloge (nadaljevanje in popravek ne)
          await pr.zazeniProjekt(root, pid, { vPogovor: true, odobrenNacrt: true });
        } else throw new OrkestratorNapaka("oblika");
      });
    } catch (e) {
      if (e instanceof OrkestratorNapaka) throw e;
      throw new OrkestratorNapaka("faza");
    }
    return stanjeOrkestratorja(token, dir);
  }
  if (u.vrsta === "nova") {
    // NALOGA-76: med »Ustavi vse« nove naloge ne zacne (nadaljuje samo lastnik v Avtonomiji)
    if (await ustavljenoVse(root)) throw new OrkestratorNapaka("izklopljeno");
    const s = await o.nova({ cilj: u.cilj, narocilo: u.cilj, besede: typeof u.cilj === "string" ? [u.cilj] : [], tip: u.tip, enojnaPotrditev: true });
    void o.teci(s.id).catch(() => undefined);
  } else if (u.vrsta === "ustavi") {
    await o.ustavi(id);
  } else if (u.vrsta === "izbrisi") {
    await o.izbrisi(id);
  } else if (u.vrsta === "prevzemi") {
    await o.prevzemi(id);
  } else if (u.vrsta === "dovoli-zasebno") {
    await o.dovoliZasebno(id);
  } else if (u.vrsta === "predaj-nazaj") {
    const opomba = typeof u.opomba === "string" && u.opomba.trim() ? u.opomba.trim() : "Lastnik je opravil ročni korak in predal delo nazaj; nadaljuj z nalogo.";
    await o.odgovorLastnika(id, opomba, false);
  } else if (u.vrsta === "ponovi") {
    if (await ustavljenoVse(root)) throw new OrkestratorNapaka("izklopljeno");
    const prej = await o.preberi(id);
    if (!prej) throw new OrkestratorNapaka("ni-naloge");
    // cilj nepodpisanega zapisa ni lastnikov
    if (prej.nepreverjeno) throw new OrkestratorNapaka("faza");
    // N2: ponovitev ne sme se enkrat poslati, kar se je morda ze izvedlo (imena so iz registra orodij)
    const neznani = [...new Set((prej.negotovi ?? []).filter((x) => !x.preverjen).map((x) => x.ime))];
    const opomba = neznani.length ? `${PRIPISA_CILJA[1]}${neznani.join(", ")} ni znan, morda so se že izvedli. Najprej preveri z branjem ali vprašaj lastnika.` : "";
    const ns = await o.nova({ cilj: prej.cilj.length + opomba.length <= NAJVEC_ZNAKOV_CILJA && !prej.cilj.includes(opomba) ? prej.cilj + opomba : prej.cilj, narocilo: prej.narocilo, prejBesede: prej.besede, tip: prej.tip, enojnaPotrditev: true });
    void o.teci(ns.id).catch(() => undefined);
  } else if (u.vrsta === "popravek") {
    // popravek po koncu naloge brez projekta: nova naloga z istim ciljem in lastnikovim popravkom (naloga projekta gre skozi projekt-popravek)
    if (await ustavljenoVse(root)) throw new OrkestratorNapaka("izklopljeno");
    const prej = await o.preberi(id);
    if (!prej) throw new OrkestratorNapaka("ni-naloge");
    if (prej.projekt || prej.nepreverjeno || !KONCNE_FAZE.includes(prej.faza)) throw new OrkestratorNapaka("faza");
    const popravek = typeof u.besedilo === "string" ? u.besedilo.normalize("NFC").trim().slice(0, 2000) : "";
    if (!popravek) throw new OrkestratorNapaka("oblika");
    // shortcut: vsak popravek podaljša cilj; ko preseže mejo cilja, nova() zavrne z »oblika« in lastnik začne novo nalogo
    const ns = await o.nova({ cilj: `${prej.cilj}${PRIPISA_CILJA[0]}${popravek}`, narocilo: popravek, prejBesede: prej.besede, besede: [u.besedilo as string], tip: prej.tip, enojnaPotrditev: true });
    void o.teci(ns.id).catch(() => undefined);
  } else if (u.vrsta === "odgovor") {
    await o.odgovorLastnika(id, u.besedilo, u.izNaprave === true);
  } else if (u.vrsta === "odobri-pravilo") {
    const nacin = u.nacin === "naloga" || u.nacin === "mapa" ? u.nacin : "enkrat";
    const { ponujaTrajnoDovoljenje } = await import("./openbot/standing-rules.ts");
    const st = id ? await o.preberi(id).catch(() => null) : null;
    const orodjeIme = st?.cakanje ? st.odprti.find((x) => x.id === st.cakanje!.klicId)?.ime : undefined;
    // »da« na vprašanje o disku ni trajno dovoljenje (ne za nalogo ne za mapo)
    const smeTrajno = !st?.cakanje?.klicId.startsWith(PREDPONA_VPRASANJA_DISKA) && ponujaTrajnoDovoljenje({ orodje: orodjeIme, okuzeno: st?.okuzeno === true });
    if (smeTrajno && st && (nacin === "naloga" || nacin === "mapa")) {
      await o.odobriNalogo(id);
    }
    if (smeTrajno && nacin === "mapa" && typeof u.pot === "string" && u.pot.trim()) {
      const surovaPot = u.pot.trim();
      const sPot = await lstat(surovaPot).catch(() => null);
      const mapa = sPot?.isDirectory() ? surovaPot : path.dirname(surovaPot);
      if (path.isAbsolute(mapa)) {
        const { stanjeClaudeNalog, ukazClaudeNalog } = await import("./claude-naloge.server.ts");
        const cl = await stanjeClaudeNalog(token, dir).catch(() => null);
        if (cl && !cl.mape.includes(mapa)) {
          await ukazClaudeNalog(token, { ukaz: "mape", mape: [...cl.mape, mapa] }, dir).catch(() => undefined);
        }
      }
    }
    const { odgovorVprasanja } = await import("./vprasanja-agentov.server.ts");
    await odgovorVprasanja(token, { id: u.vprasanjeId, odlocitev: "dovoli", zgostitev: u.zgostitev }, dir);
  } else if (u.vrsta === "dovoli-branje") {
    const { odgovorVprasanja } = await import("./vprasanja-agentov.server.ts");
    await o.dovoliBranje(id, typeof u.vprasanjeId === "string" ? u.vprasanjeId : "", () => odgovorVprasanja(token, { id: u.vprasanjeId, odlocitev: "dovoli", zgostitev: u.zgostitev }, dir));
  } else if (u.vrsta === "potrdi" || u.vrsta === "zavrni") {
    const { odgovorVprasanja } = await import("./vprasanja-agentov.server.ts");
    await odgovorVprasanja(token, { id: u.vprasanjeId, odlocitev: u.vrsta === "potrdi" ? "dovoli" : "zavrni", zgostitev: u.zgostitev }, dir);
  } else {
    throw new OrkestratorNapaka("oblika");
  }
  return stanjeOrkestratorja(token, dir);
}

export type JavnaNalogaOrkestratorja = Pick<StanjeNaloge, "id" | "cilj" | "faza" | "razlog" | "odgovor" | "koraki" | "poraba" | "proracun" | "okuzeno" | "zacetek" | "posodobljeno"> & {
  projekt: string | null;
  nepreverjeno: boolean;
  dogodki: DogodekOrkestratorja[];
  cakanje: { orodje: string; argumenti: string; vprasanjeId: string | null; vprasanje: string | null; predlogi?: string[]; pomocnik: string | null; zasebno: boolean } | null;
  odlozeni: Array<{ orodje: string; vprasanjeId: string | null }>;
  casMs: number;
  /** Naloga 53: Lina caka lastnikov primer vhod -> izhod (naloga tece naprej; kartica pokaze polje za odgovor). */
  primerCaka: boolean;
};

/** Za vmesnik: brez zgodovine sporocil (izidi orodij ostanejo samo v dogodkih kot kratki povzetki). */
export function javnaNaloga(s: StanjeNaloge): JavnaNalogaOrkestratorja {
  const k = s.cakanje ? s.odprti.find((x) => x.id === s.cakanje!.klicId) : undefined;
  return {
    id: s.id, projekt: s.projekt ?? null, cilj: s.cilj, faza: s.faza, razlog: s.razlog, odgovor: s.odgovor, koraki: s.koraki, poraba: s.poraba, proracun: s.proracun, okuzeno: s.okuzeno,
    nepreverjeno: s.nepreverjeno === true, zacetek: s.zacetek, posodobljeno: s.posodobljeno, dogodki: s.dogodki.slice(-60), casMs: s.casMs,
    cakanje: s.cakanje ? { orodje: k?.ime ?? "", argumenti: JSON.stringify(k?.argumenti ?? {}).slice(0, 2000), vprasanjeId: s.cakanje.vprasanjeId, vprasanje: s.cakanje.vprasanje ?? null, predlogi: predlogiOdgovorov(s.cakanje.predlogi), pomocnik: s.cakanje.pomocnik ?? null, zasebno: s.cakanje.zasebno === true } : null,
    odlozeni: (s.odlozeni ?? []).map((e) => ({ orodje: e.klic.ime, vprasanjeId: e.vprasanjeId })),
    primerCaka: s.primer === "caka" && !KONCNE_FAZE.includes(s.faza) && s.nepreverjeno !== true,
  };
}
