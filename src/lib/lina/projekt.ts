import { createHash } from "node:crypto";
import type { Proracun } from "./orkestrator.ts";
import type { AgentId } from "./claude-naloge.ts";

/**
 * Plast Projekt nad StanjeNaloge (orkestrator ostane delavec korakov, Projekt pa je podpisani sodnik izida).
 * Cist modul brez diska in omrezja: shema, zgostitev listine, razclenitev dokazov (TAP, pytest, Gradle, koda-0),
 * razvrstitev namere (potrditev | pogovor | delo) in sestava svežega kontekstnega bloka za model.
 */

import { oblika, UKAZI_EN } from "./ponavljanje-besede.ts";
import { NAJVEC_SAMODEJNIH_NADALJEVANJ, navodiloSamopopravila } from "./samopopravilo.ts";
import { ciljIzUkazaZagona, NAJVEC_CILJ_PROJEKTA, POTRDITEV_RE, UKAZ_ZAGON_NALOGE_RE } from "./ukaz-zagona.ts";

export { ciljIzUkazaZagona, NAJVEC_CILJ_PROJEKTA, UKAZ_ZAGON_NALOGE_RE } from "./ukaz-zagona.ts";
export const NAJVEC_MERIL = 12;
export const NAJVEC_KORAKOV_PROJEKTA = 40;
export const NAJVEC_DOKAZOV = 60;
export const NAJVEC_SPOROCIL_LASTNIKA = 20;
/** Znakov enega dodatnega sporocila lastnika; daljse se razdeli (razdeliBesedilo), nic se ne odreze tiho. */
const NAJVEC_ZNAKOV_SPOROCILA = 2000;
/** Najvec znakov enega narocila: cilj in nadaljevanje v dodatnih sporocilih (do 12 od 20, ostala so za dopolnila med delom). */
export const NAJVEC_NAROCILA = 24_000;

/** Kosi do `meja` znakov; rez na koncu vrstice ali besede v zadnji desetini kosa, sicer trdo (nikoli sredi para nadomestkov). */
export function razdeliBesedilo(besedilo: string, meja = NAJVEC_ZNAKOV_SPOROCILA): string[] {
  const kosi: string[] = [];
  let b = besedilo;
  while (b.length > meja) {
    const kos = b.slice(0, meja + 1);
    const rez = [kos.lastIndexOf("\n"), kos.lastIndexOf(" ")].find((i) => i >= meja * 0.9);
    const konec = rez ?? (/[\uD800-\uDBFF]/.test(b[meja - 1]!) ? meja - 1 : meja);
    kosi.push(b.slice(0, konec));
    b = b.slice(rez === undefined ? konec : rez + 1);
  }
  return [...kosi, b].filter((k) => k.trim());
}

/** Cilj projekta (do NAJVEC_CILJ_PROJEKTA) in nadaljevanje daljsega narocila, ki ga delavec dobi kot dodatna sporocila lastnika. */
export function razdeliNarocilo(narocilo: string, en = false): { cilj: string; nadaljevanje: string[] } {
  if (narocilo.length <= NAJVEC_CILJ_PROJEKTA) return { cilj: narocilo, nadaljevanje: [] };
  const opomba = en
    ? "\n\n[The rest of the request is in the owner's additional messages; the task is finished only with the whole request.]"
    : "\n\n[Nadaljevanje naročila je v dodatnih sporočilih lastnika; naloga je končana šele s celim naročilom.]";
  const prvi = razdeliBesedilo(narocilo, NAJVEC_CILJ_PROJEKTA - opomba.length)[0]!;
  return { cilj: prvi + opomba, nadaljevanje: razdeliBesedilo(narocilo.slice(prvi.length).trimStart()) };
}

const NAJVEC_BESED = 200;
/** Sporočil je bilo preveč (200 ali 200.000 znakov): starejših omejitev ni več mogoče upoštevati, zato ta projekt dovoljenja iz naročila nima več. */
const PREPOLNO = "\u0000\u0000";
export const veljavneBesede = (x: unknown): boolean => x === undefined || (Array.isArray(x) && x.length <= NAJVEC_BESED && x.every((b) => typeof b === "string"));
/**
 * Pred sporočilom, ki ni dokazano lastnikovo (telefon ga je lahko povzel): novega dovoljenja ne da, od njega naprej pa Lina za zapis spet vpraša.
 * Tudi pred krajcema sporočila, daljšega od 20.000 znakov: ob prilepljenem besedilu so lastnikove besede (»samo preberi«) spredaj ali zadaj.
 */
export const NEDOKAZANO = "\u0000";
const KRAJEC = 1_500;
/** Pred besedilom iskanja po spletu, ki ga je lastnik potrdil: natanko to je pisalo ob vprašanju. */
export const POTRJENO = "\u0001";
/**
 * Doda sporočilo med besede, iz katerih sme nastati dovoljenje. Oznaki zapiše samo ta funkcija: sporočilo, ki se z njo že začne, velja za nedokazano. Že
 * shranjene besede zato ne gredo znova skoznjo (nova naloga jih dobi v `prejBesede`).
 */
export function dodajBesede(besede: readonly string[] | undefined, nova: string, dokazano: boolean | "iskanje" = true): string[] {
  if (besede?.[0] === PREPOLNO) return [PREPOLNO];
  const prevec = (v: readonly string[]): boolean => v.length > NAJVEC_BESED || v.reduce((n, b) => n + b.length, 0) > 200_000;
  const vse = [...(besede ?? []), nova.length > 20_000 ? `${NEDOKAZANO}${nova.slice(0, KRAJEC)}\n${nova.slice(-KRAJEC)}` : (dokazano === "iskanje" ? POTRJENO : dokazano && !/^[\u0000\u0001]/.test(nova) ? "" : NEDOKAZANO) + nova];
  if (!prevec(vse)) return vse;
  // od enakih sporočil (»ok«, »nadaljuj«) šteje samo zadnje
  const razna = vse.filter((b, i) => vse.lastIndexOf(b) === i);
  return prevec(razna) ? [PREPOLNO] : razna;
}

/**
 * Dodatna sporocila lastnika z novim dopolnilom. Nadaljevanje narocila (prvih `nadaljevanj`) nikoli ne odpade, od dopolnil najstarejsa kot doslej.
 * Dopolnilo, ki samo ne gre vanje, se ne zapise: napaka pove, koliko gre, da delavec nikoli ne dela po odrezanem navodilu.
 */
export function dodajDopolnilo(p: Pick<Projekt, "sporocilaLastnika" | "nadaljevanj" | "jezik">, dopolnilo: string): string[] {
  const stalnih = p.nadaljevanj ?? 0;
  const prostora = NAJVEC_SPOROCIL_LASTNIKA - stalnih;
  const kosi = razdeliBesedilo(dopolnilo);
  if (kosi.length > prostora) {
    const znakov = prostora * 1800; // rez na koncu besede: kos ima vsaj 90 % meje
    throw new Error(p.jezik === "en"
      ? `The addition is too long: this task can take about ${znakov} characters in one message. Nothing was added; shorten it or start a new task: "new task: …".`
      : `Dopolnilo je predolgo: v to nalogo gre naenkrat približno ${znakov} znakov. Ničesar nisem dodala; skrajšajte ga ali začnite novo nalogo: »nova naloga: …«.`);
  }
  return [...p.sporocilaLastnika.slice(0, stalnih), ...[...p.sporocilaLastnika.slice(stalnih), ...kosi].slice(-prostora)];
}
/** Lastnikova narocila, po katerih se presodi konec: celo narocilo z dopolnili ali samo nov krog (popravek po opravljenem delu). */
export function narocilaKroga(p: Pick<Projekt, "ciljLastnika" | "sporocilaLastnika" | "nadaljevanj" | "vKrogu">): string[] {
  // odkljukana tocka ni narocilo: konec dela se po njej ne presoja
  const odprto = (b: string): string => odprtiDel(b).odprto;
  if (p.vKrogu) return p.sporocilaLastnika.slice(-p.vKrogu).map(odprto);
  const n = p.nadaljevanj ?? 0, deli = [p.ciljLastnika, ...p.sporocilaLastnika.slice(0, n)], celo = deli.join("\n"), brez = odprto(celo);
  return [brez === celo ? deli.join(" ") : brez, ...p.sporocilaLastnika.slice(n).map(odprto)];
}
export const NAJVEC_IZPISA_DOKAZA = 4000;
export const NAJVEC_POSKUSOV_KORAKA = 3;

export const ID_PROJEKTA_RE = /^p-[a-f0-9]{16}$/;
export const ID_NALOGE_RE = /^o-[a-f0-9]{16}$/;
export const ID_MERILA_RE = /^m(?:[1-9]|1[0-2])$/;
export const ID_KORAKA_RE = /^k(?:[1-9]|[1-3]\d|40)$/;
export const ID_DOKAZA_RE = /^d-[a-f0-9]{8}$/;

export type FazaProjekta =
  | "razumem"
  | "cakam-listino"
  | "izvajam"
  | "preverjam"
  | "cakam-lastnika"
  | "narejeno"
  | "ni-narejeno";

/** brez-meril: končano brez strojnega dokaza (kartica tega ne pokaže kot dokazano). delno: delavec sam izjavlja, da ni narejeno vse (T-11). */
export type RazlogProjekta = "listina" | "meja" | "ustavil" | "ni-dokaza" | "napaka" | "brez-meril" | "delno" | null;

export type VrstaMerila = "datoteka" | "preizkus" | "drevo" | "gradnja" | "besedilo" | "rocno" | "sprememba";

export type ParserPreizkusa = "tap" | "pytest" | "gradle" | "koda-0";

export type Preverjanje =
  | { vrsta: "datoteka"; pot: string; minBajtov: number }
  | { vrsta: "preizkus"; ukaz: string[]; parser: ParserPreizkusa }
  | { vrsta: "drevo"; poti: string[]; morajoBitiSpremenjene: boolean }
  | { vrsta: "gradnja"; ukaz: string[] }
  | { vrsta: "besedilo"; pot: string; vsebuje: string }
  | { vrsta: "rocno"; vprasanje: string }
  /** V delovni mapi je po času `od` nastala ali se spremenila vsaj ena datoteka (privzeto merilo, ko cilj ne pove nič preverljivega). */
  | { vrsta: "sprememba"; od: string };

export type StanjeMerila = "odprto" | "dokazano" | "padlo" | "cakam";

export type Merilo = {
  id: string;
  besedilo: string;
  vrsta: VrstaMerila;
  preverjanje: Preverjanje;
  stanje: StanjeMerila;
  dokazId: string | null;
  zadnjiPoskus: string | null;
};

export type Listina = {
  povzetek: string;
  merila: string[];
  neBom: string[];
  vprasalBomZa: string[];
  zgostitev: string;
  potrjeno: string | null;
};

export type StanjeKoraka =
  | "cakam"
  | "pripravljen"
  | "tece"
  | "cakam-agenta"
  | "cakam-lastnika"
  | "dokazan"
  | "padel"
  | "opusceno";

export type Korak = {
  id: string;
  naslov: string;
  navodilo: string;
  izvajalec: "lina" | "agent";
  agent: AgentId | null;
  zapisId: string | null;
  kopija: string | null;
  merila: string[];
  odvisnosti: string[];
  stanje: StanjeKoraka;
  poskusi: number;
  zadnjiIzid: string | null;
  /** Predaja naslednjemu koraku: kaj je delavec porocal ob koncu koraka (podatek, ne ukaz). */
  predaja?: string | null;
  /** Celoten odgovor ob koncu koraka, ki ga lastnik se ni dobil: v pogovor pride s koncnim porocilom. */
  porocilo?: string;
  ustvarjen: "listina" | "model" | "vodja" | "zastoj";
};

export type Dokaz = {
  id: string;
  meriloId: string;
  korakId: string;
  vrsta: VrstaMerila;
  uspeh: boolean;
  izpis: string;
  koda: number | null;
  sha256: string | null;
  pot: string | null;
  cas: string;
  vir: "orodje" | "preizkus" | "git" | "lastnik";
};

export type Projekt = {
  id: string;
  verzija: number;
  ciljLastnika: string;
  jezik: "sl" | "en";
  faza: FazaProjekta;
  razlog: RazlogProjekta;
  listina: Listina | null;
  merila: Merilo[];
  koraki: Korak[];
  dokazi: Dokaz[];
  delovnaMapa: string | null;
  /** Delovno mapo je Lina ustvarila prav za to nalogo: v njej so samo njene datoteke. */
  svezaMapa?: boolean;
  izvornaMapa: string | null;
  nalogaOrkestratorja: string | null;
  agenti: string[];
  sporocilaLastnika: string[];
  /** Prvih toliko dodatnih sporocil je nadaljevanje dolgega narocila (razdeliNarocilo); manjka = 0. */
  nadaljevanj?: number;
  /** Zaporedna samodejna nadaljevanja po ustavitvi (samopopravilo.ts); lastnikov »Nadaljuj« števec ponastavi. Starejši zapisi polja nimajo. */
  samodejno?: number;
  /** 0.2.64: kaj so ze pustile za seboj koncane naloge tega kroga; nadaljevanje ne sme znova zahtevati, kar je ze poslano. */
  ucinki?: { zunanji: boolean; lokalni: boolean; odpovedano?: true };
  /** Lastnikove besede po vrsti (cela sporočila, tudi odgovori nalogi): samo iz njih nastane dovoljenje (dovoljenje-iz-narocila.server.ts). Manjka = niso dokazano njegove. */
  besede?: string[];
  /** Toliko zadnjih dodatnih sporocil je nov krog po opravljenem delu (popravek in kar je sledilo); manjka = velja celo narocilo. */
  vKrogu?: number;
  /** 0.2.64: narocilo kroga ni vec nedotaknjeno (nadaljevanje po prvi nalogi, urejeni koraki ali merila): dejanja Lina ne zahteva z opominom. */
  brezOpomina?: boolean;
  /** N2 (0.2.64): orodja, katerih izid ob koncu zadnje naloge projekta ni bil znan; nadaljevanje jih najprej preveri. */
  negotovi?: string[];
  /** Lastnik je listino potrdil s klikom in s tem videl okvirno oceno (takojšnja potrditev brez klika je nima). */
  ocenaPotrjena?: boolean;
  poraba: { korakiModela: number; zetoni: number; casMs: number };
  proracun: Proracun;
  zacetek: string;
  posodobljeno: string;
};

export const DOVOLJENI_UKAZI_PREVERJANJA = new Set([
  "node",
  "npm",
  "pnpm",
  "python3",
  "python",
  "pytest",
  "tsc",
  "gradle",
  "gradlew",
  "./gradlew",
]);

/** Zastavice, s katerimi tolmač izvede kodo ali modul iz argumenta (tudi prilepljeno: -cKODA, -mmodul); izhod 0 brez preizkusa. */
const ZASTAVICA_KODE_RE = /^(?:-[a-zA-Z]*[ecpmr]|--(?:eval|print|require|import|loader|experimental-loader)(?:=|$))/;
const IME_SKRIPTE_RE = /^[\w:.-]{1,60}$/;

/** Preveri varno relativno pot (brez .., absolutnega zacetka, nicelnega bajta ali novih vrstic). */
export function jeVarnaRelativnaPot(pot: string): boolean {
  if (!pot || pot.length > 300) return false;
  if (pot.includes("\0") || pot.includes("\n") || pot.includes("\r")) return false;
  if (pot.startsWith("/") || pot.startsWith("\\") || /^[a-zA-Z]:/.test(pot)) return false;
  const deli = pot.split(/[\\/]+/);
  return deli.every((d) => d !== "" && d !== ".." && d !== ".");
}

/** Preveri varno zaporedje argumentov ukaza za preverjanje (brez lupinskih metaznakov). */
export function jeVarenUkazPreverjanja(ukaz: readonly string[]): boolean {
  if (!Array.isArray(ukaz) || ukaz.length < 1 || ukaz.length > 8) return false;
  const prog = ukaz[0];
  if (typeof prog !== "string" || !DOVOLJENI_UKAZI_PREVERJANJA.has(prog)) return false;
  if (!ukaz.every((a) => typeof a === "string" && a.length > 0 && a.length <= 200 && !/[|;&$`\n\r]|\.\./.test(a))) return false;
  // absolutna pot v argumentu bi preverjanje izpeljala iz delovne mape (npr. npm --prefix /drugam)
  if (ukaz.slice(1).some((a) => a.startsWith("/") || a.startsWith("~") || /^--?[\w-]+=[/~]/.test(a))) return false;
  // npm exec / pnpm dlx sta isto kot npx (tuja koda): dovoljena sta samo `test` in `run <skripta>`
  if (prog === "npm" || prog === "pnpm") {
    return (ukaz.length === 2 && ukaz[1] === "test") || (ukaz.length === 3 && ukaz[1] === "run" && IME_SKRIPTE_RE.test(ukaz[2]!));
  }
  if (/^python3?$/.test(prog)) {
    // edina dovoljena oblika z -m: python -m unittest|pytest ...
    const zMod = ukaz[1] === "-m" && (ukaz[2] === "unittest" || ukaz[2] === "pytest");
    return !ukaz.slice(zMod ? 3 : 1).some((a) => ZASTAVICA_KODE_RE.test(a));
  }
  // node -e / -p / --require: poljubna koda z izhodom 0 ni preverjanje
  if (prog === "node" && ukaz.slice(1).some((a) => ZASTAVICA_KODE_RE.test(a))) return false;
  return true;
}

/** Kanonicni JSON (urejeni kljuci) za deterministično SHA-256 zgostitev listine. */
function kanonicniJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(kanonicniJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  const k = Object.keys(o).filter((x) => o[x] !== undefined).sort();
  return `{${k.map((x) => `${JSON.stringify(x)}:${kanonicniJson(o[x])}`).join(",")}}`;
}

/**
 * SHA-256 zgostitev listine (brez polja potrjeno): »da« velja izkljucno za to zgostitev.
 * Z `merila` zgostitev veze tudi preverjanja (ukaz, pot, prag): zamenjan ukaz pri istem id-ju je druga listina.
 * Brez `merila` je to oblika 0.2.35 (samo za branje ze koncanih projektov).
 */
export const NASLOV_PRIVZETEGA_KORAKA = "Izvedba cilja in preverjanje";

export function zgostitevListine(
  projektId: string,
  l: Pick<Listina, "povzetek" | "merila" | "neBom" | "vprasalBomZa">,
  merila?: readonly Pick<Merilo, "id" | "besedilo" | "preverjanje">[],
  // G5: koraki so del tega, kar lastnik potrdi. Privzeti eni korak (zapisi pred G5) se ne steje, zato stare zgostitve ostanejo veljavne.
  koraki?: readonly Pick<Korak, "id" | "naslov" | "navodilo">[],
): string {
  const vkljuciKorake = !!koraki && (koraki.length !== 1 || koraki[0]!.naslov !== NASLOV_PRIVZETEGA_KORAKA);
  return createHash("sha256")
    .update(kanonicniJson({
      id: projektId,
      povzetek: l.povzetek,
      merila: l.merila,
      neBom: l.neBom,
      vprasalBomZa: l.vprasalBomZa,
      ...(merila ? { preverjanja: merila.map((m) => ({ id: m.id, besedilo: m.besedilo, preverjanje: m.preverjanje })) } : {}),
      ...(vkljuciKorake ? { koraki: koraki!.map((k) => ({ id: k.id, naslov: k.naslov, navodilo: k.navodilo })) } : {}),
    }))
    .digest("hex");
}

const PARSERJI = new Set(["tap", "pytest", "gradle", "koda-0"]);

/** Oblika in varnost enega preverjanja (ista vrata za branje z diska in za popravek meril na kartici). */
export function jeVeljavnoPreverjanje(x: unknown): x is Preverjanje {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const p = x as Record<string, unknown>;
  const niz = (v: unknown, najvec: number) => typeof v === "string" && v.length > 0 && v.length <= najvec;
  switch (p.vrsta) {
    case "datoteka":
      return typeof p.pot === "string" && jeVarnaRelativnaPot(p.pot) && Number.isInteger(p.minBajtov) && (p.minBajtov as number) >= 0;
    case "besedilo":
      return typeof p.pot === "string" && jeVarnaRelativnaPot(p.pot) && niz(p.vsebuje, 500);
    case "preizkus": {
      if (!Array.isArray(p.ukaz) || !jeVarenUkazPreverjanja(p.ukaz as string[]) || typeof p.parser !== "string" || !PARSERJI.has(p.parser)) return false;
      // Gradle: BUILD SUCCESSFUL brez naloge test/check ni dokaz preizkusov (npr. ./gradlew help)
      return p.parser !== "gradle" || (p.ukaz as string[]).slice(1).some((a) => /(?:^|:)(?:test|check)\w*$/i.test(a));
    }
    case "gradnja":
      return Array.isArray(p.ukaz) && jeVarenUkazPreverjanja(p.ukaz as string[]);
    case "drevo":
      // prazen seznam poti bi vedno uspel
      return Array.isArray(p.poti) && p.poti.length >= 1 && p.poti.length <= 20 && p.poti.every((q) => typeof q === "string" && jeVarnaRelativnaPot(q)) && typeof p.morajoBitiSpremenjene === "boolean";
    case "rocno":
      return niz(p.vprasanje, 500);
    case "sprememba":
      return typeof p.od === "string" && p.od.length <= 40 && Number.isFinite(Date.parse(p.od));
    default:
      return false;
  }
}

/** Kratek opis preverjanja za kartico (lastnik vidi, KAJ se bo merilo). */
export function opisPreverjanja(p: Preverjanje): string {
  switch (p.vrsta) {
    case "datoteka": return p.pot;
    case "besedilo": return `${p.pot}: »${p.vsebuje.slice(0, 80)}«`;
    case "preizkus": case "gradnja": return p.ukaz.join(" ");
    case "drevo": return p.poti.join(", ");
    case "rocno": return p.vprasanje;
    case "sprememba": return "";
  }
}

export type IzidRazclenitvePreizkusa = {
  uspeh: boolean;
  povzetek: string;
  opravljenih: number;
  padlih: number;
};

/**
 * Enotni razclenjevalnik izpisa preizkusov (TAP / node --test, pytest, Gradle, koda-0).
 * Trdo merilo: izhodna koda mora biti 0 in stevilo padcev 0; pri TAP/pytest mora biti opravljen vsaj 1 preizkus.
 */
export function razcleniDokazPreizkusa(
  parser: ParserPreizkusa,
  izpis: string,
  koda: number | null,
): IzidRazclenitvePreizkusa {
  const cist = izpis || "";
  if (parser === "koda-0") {
    return {
      uspeh: koda === 0,
      povzetek: koda === 0 ? "Ukaz uspešen (koda 0)." : `Ukaz spodletel (koda ${koda ?? "neznana"}).`,
      opravljenih: koda === 0 ? 1 : 0,
      padlih: koda === 0 ? 0 : 1,
    };
  }
  if (parser === "tap") {
    const testsM = [...cist.matchAll(/^[#ℹ]\s*tests\s+(\d+)/gm)].at(-1);
    const passM = [...cist.matchAll(/^[#ℹ]\s*pass\s+(\d+)/gm)].at(-1);
    const failM = [...cist.matchAll(/^[#ℹ]\s*fail\s+(\d+)/gm)].at(-1);
    const planM = /^1\.\.(\d+)/m.exec(cist);
    const okCount = (cist.match(/^ok\s+\d+/gm) ?? []).length;
    const notOkCount = (cist.match(/^not ok\s+\d+/gm) ?? []).length;

    const stevec = (ime: string) => Number([...cist.matchAll(new RegExp(`^[#ℹ]\\s*${ime}\\s+(\\d+)`, "gm"))].at(-1)?.[1] ?? 0);
    const tests = testsM ? Number(testsM[1]) : planM ? Number(planM[1]) : okCount + notOkCount;
    const pass = passM ? Number(passM[1]) : okCount;
    const fail = failM ? Number(failM[1]) : notOkCount;
    // vsak preizkus mora biti opravljen ali izrecno preskocen (skipped/todo); »# tests 5« brez pass ni dokaz
    const uspeh = koda === 0 && tests > 0 && fail === 0 && pass > 0 && stevec("cancelled") === 0 && pass + stevec("skipped") + stevec("todo") === tests;
    return {
      uspeh,
      povzetek: uspeh
        ? `TAP: ${pass}/${tests} uspešnih, 0 padcev (koda 0).`
        : `TAP spodletel: koda=${koda ?? "?"}, tests=${tests}, pass=${pass}, fail=${fail}.`,
      opravljenih: pass,
      padlih: fail,
    };
  }
  if (parser === "pytest") {
    const passM = /(\d+)\s+passed\b/i.exec(cist);
    const failM = /(\d+)\s+(?:failed|errors?)\b/i.exec(cist);
    const pass = passM ? Number(passM[1]) : 0;
    const fail = failM ? Number(failM[1]) : 0;
    const uspeh = koda === 0 && pass > 0 && fail === 0;
    return {
      uspeh,
      povzetek: uspeh
        ? `pytest: ${pass} uspešnih, 0 padcev (koda 0).`
        : `pytest spodletel: koda=${koda ?? "?"}, passed=${pass}, failed=${fail}.`,
      opravljenih: pass,
      padlih: fail,
    };
  }
  // gradle
  const gradOk = /BUILD SUCCESSFUL/i.test(cist) && !/BUILD FAILED/i.test(cist);
  const uspeh = koda === 0 && gradOk;
  return {
    uspeh,
    povzetek: uspeh ? "Gradle: BUILD SUCCESSFUL (koda 0)." : `Gradle spodletel (koda ${koda ?? "?"}).`,
    opravljenih: uspeh ? 1 : 0,
    padlih: uspeh ? 0 : 1,
  };
}

// Naslednje tri funkcije: vzorci iz HolmesGPT (Apache-2.0, https://github.com/HolmesGPT/holmesgpt; samo ideje, koda je naša):
// omejitev enega izpisa orodja s kazalcem na izpuščeno, namig o vzroku (»[OOM]«) namesto gole kode, zaznava ponovitve.

/** Glava in rep izpisa: seštevek in padli preizkus sta praviloma na koncu, ukaz in prva napaka na začetku. */
export function skrajsajIzpis(izpis: string, meja = NAJVEC_IZPISA_DOKAZA): string {
  if (izpis.length <= meja) return izpis;
  if (meja < 64) return izpis.slice(0, meja);
  const oznaka = (n: number) => `\n… [izpuščeno ${n} znakov] …\n`;
  const prostor = meja - oznaka(izpis.length).length;
  const glava = Math.floor(prostor / 3);
  const rep = prostor - glava;
  return izpis.slice(0, glava) + oznaka(izpis.length - glava - rep) + izpis.slice(izpis.length - rep);
}

/** Zakaj se ukaz preverjanja ni končal sam: namig pove delavcu, kaj naj spremeni (ne »koda 1«). */
export function vzrokPadcaUkaza(
  e: { code?: number | string | null; killed?: boolean; signal?: string | null },
  rokS: number,
): { koda: number; namig: string | null } {
  const koda = typeof e.code === "number" ? e.code : 1;
  if (e.code === "ENOENT") return { koda, namig: "[NI PROGRAMA] Programa za preverjanje ni na tem računalniku; to ni napaka v tvojem delu. Vprašaj lastnika." };
  if (e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return { koda, namig: "[IZPIS] Preverjanje je izpisalo preveč in je bilo prekinjeno. Zmanjšaj izpis preizkusov (brez razhroščevalnih izpisov)." };
  if (e.signal === "SIGKILL" || e.code === 137 || e.code === -9) return { koda, namig: "[POMNILNIK] Sistem je preverjanje ubil, verjetno zaradi pomnilnika. Zoži preizkuse ali zmanjšaj podatke; istega ukaza ne ponavljaj." };
  if (e.killed || e.signal === "SIGTERM") return { koda, namig: `[ČAS] Preverjanje je bilo prekinjeno po ${rokS} s. Poišči preizkus, ki visi (odprt strežnik, časovnik, čakanje na vnos), ne ponavljaj istega.` };
  return { koda, namig: null };
}

/** Imena padlih preizkusov iz izpisa (TAP »not ok N - ime«, spec »✖ ime«); delavec jih dobi pred skrajšanim izpisom. */
export function padliPreizkusi(izpis: string, najvec = 5): string[] {
  const imena = [...izpis.matchAll(/^\s*(?:not ok \d+ - |✖ )(.+)$/gm)].map((m) => m[1]!.replace(/\s*\([\d.]+m?s\)$/, "").trim());
  return [...new Set(imena)].slice(0, najvec);
}

/** Izpis padca brez trajanj: dva teka istega padca se razlikujeta samo v milisekundah. */
export function jedroPadca(izpis: string): string {
  return izpis.replace(/duration_ms:?\s*[\d.]+/g, "").replace(/\(?\b[\d.]+\s*m?s\b\)?/g, "").replace(/… \[izpuščeno \d+ znakov\] …/g, "…").replace(/[ \t]+$/gm, "");
}

export type NameraSporocila = "potrditev" | "pogovor" | "delo";

const INFORMATIVNO_RE =
  /^(?:kaj\s+(?:je|so|pomeni|pomenijo|bi)|kako\s+(?:deluje|delujejo|bi|nastavim|lahko)|zakaj\b|ali\s+(?:zna[sš]|lahko|obstaja|podpira)|razlo[zž]i\b|kaj\s+je\s+razlika|what\s+(?:is|are|does|do)\b|how\s+(?:does|do|to)\b|why\b|explain\b|can\s+you\s+explain\b)/iu;

const DELO_GLAGOL_RE =
  /^(?:naredi|ustvari|zgradi|popravi|implementiraj|refaktoriraj|za[zž]eni|preveri|preglej|posodobi|o[cč]isti|build|create|fix|implement|refactor|run|test)\b/iu;

const DELO_PREDMET_RE =
  /\b(?:projekt\w*|program\w*|aplikacij\w*|spletn\w+\s+stran|repo\w*|git\b|datotek\w*|map[aioe]\b|skript\w*|test\w*|preizkus\w*|gradnj\w*|build\b|apk\b|deb\b|gradle|pytest|slack\w*|orkestrator\w*|ra[cč]unalnik\w*|disk(?:a|u|om|i|e|ov)?\b|ssd\b|python\w*|rust\w*|kotlin\w*|java\b|typescript\w*|javascript\w*|golang)\b|~\/|\/home\/|\b[\w.-]+\.(?:py|rs|kt|kts|java|ts|tsx|js|mjs|go|c|cpp|h|sh|rb|php|cs|swift|json|ya?ml|toml|md)\b/iu;

/** »Napiši/dodaj/spremeni/uredi« so tudi narocila tajnici (mail, sestanek): delo samo s programerskim predmetom ali datoteko. */
const DELO_PISANJE_RE =
  /^(?:write|code)\s+(?:me\s+)?(?:an?\s+|the\s+)?(?:[\w-]+\s+){0,2}(?:script|program|app)s?\b.*\b(?:run|execute|save)\s+it\b|^(?:napi[sš](?:i|e[sš])|doda(?:j|[sš])|spremeni[sš]?|uredi[sš]?)(?!\p{L})(?:(?:\s+mi)?\s+(?:program|skript|kodo|aplikacij|funkcij|test(?!\p{L}*\s+krvi)|preizkus)|.*(?:\b(?:kod[aeio]|repo\w*|git\b|gradle|pytest|apk\b|deb\b|python\w*|rust\w*|kotlin\w*|java\b|typescript\w*|javascript\w*|golang)\b|~\/|\/home\/|\b[\w.-]+\.(?:py|rs|kt|kts|java|ts|tsx|js|mjs|go|c|cpp|h|sh|rb|php|cs|swift|json|ya?ml|toml|md)\b))/iu;

/** »Napiši (Ani) mail/SMS ...« je sporocilo, tudi ce omenja kodo ali naslov s koncnico (.rs). */
const SPOROCILO_RE = /^napi[sš]\S*\s+(?:\S+\s+)?(?:e-?mail|mail|sms|sporo[cč]ilo|pismo)(?!\p{L})/iu;

/** Nagovor in vljudnost pred ukazom (»Lina, prosim, ...«, »Ali lahko ...«) - razvrstitev gleda ukaz za njim. */
const UVOD_RE = /^(?:(?:lina|prosim|hej)\b[\s,!:.]*|(?:ali\s+)?lahko\b\s*)+/iu;

/** Prošnja v drugi osebi po »(ali) lahko« (»Ali lahko popraviš ...«): naročilo, ne vprašanje (»Ali lahko zaženem ...« ostane vprašanje). */
const DELO_2OS_RE =
  /^(?:popravi[sš]|naredi[sš]|napi[sš]e[sš]|ustvari[sš]|zgradi[sš]|za[zž]ene[sš]|doda[sš]|spremeni[sš]|uredi[sš]|implementira[sš]|preveri[sš])(?!\p{L})/iu;

/**
 * Ena vrata za razvrstitev namere lastnikovega sporočila (brez rezanja na 2000 znakov):
 * - "potrditev": kratek da/ne odgovor (nikoli ne odpre novega projekta),
 * - "delo": konkretna izvedbena naloga (program, popravki, gradnja, testi, datoteke, Slack akcija),
 * - "pogovor": informativna vprašanja, klepet, koledar, novice, GitHub branje povezave.
 */
const PROSNJA_DELA_RE = /\b(?:popravi|naredi|ustvari|zgradi|preveri|za[zž]eni|dodaj|spremeni|uredi|napi[sš]i|posodobi|implementiraj|fix|run|build|create)\b/iu;

/**
 * A1: sporočilo, ki je razvrščeno kot pogovor, a ima znake naloge (prošnja za delo + programerski predmet). Lina odgovori, a doda
 * ponudbo »izvedi kot nalogo«; nikoli ne zažene sama (ni ugibanja).
 */
export function nejasnoDelo(besedilo: string): boolean {
  const c = besedilo.trim();
  if (c.length < 20 || razvrstiNamero(c, { cakaPotrditev: false }) !== "pogovor") return false;
  if (INFORMATIVNO_RE.test(c) || /https?:\/\/(?:www\.)?github\.com\//i.test(c)) return false;
  return PROSNJA_DELA_RE.test(c) && DELO_PREDMET_RE.test(c);
}

/** Predaja koraka: porocilo delavca strnjeno v kratek podatek za naslednji korak (brez oznak nalog, omejeno). */
export function predajaKoraka(odgovor: string): string | null {
  const c = odgovor.replace(/\[\[[\s\S]*?\]\]/g, " ").replace(/\s+/g, " ").trim();
  return c ? c.slice(0, 600) : null;
}

/** Clen 3: izid zaprtega vmesnega koraka - dokaz je izmerjen ali pa je izrecno oznacen kot trditev modela (nikoli tiho »dokazan«). */
export function izidZaprtegaKoraka(steviloMeril: number, padlih = 0): string {
  if (padlih > 0) return `zaprt po 3 poskusih: ${steviloMeril - padlih}/${steviloMeril} meril prestalo`;
  return steviloMeril > 0 ? `dokazan: ${steviloMeril}/${steviloMeril} meril izmerjenih` : "zaprt brez strojnega merila (trditev modela)";
}

export type PraviloNamere = "prazno" | "ukaz-zagona" | "potrditev" | "informativno" | "github" | "pisanje" | "glagol-predmet" | "orkestrator" | "privzeto";

/** Razvrstitev z razlogom: ENA odlocitev v kodi (model je ne sprejema); pravilo gre v dnevnik odlocitev. */
export function razvrstiNamereZRazlogom(
  besedilo: string,
  moznosti: { cakaPotrditev?: boolean } = {},
): { namera: NameraSporocila; pravilo: PraviloNamere } {
  const c = besedilo.trim();
  if (!c) return { namera: "pogovor", pravilo: "prazno" };
  // izrecen ukaz lastnika (A1/A2: ponudba »zazeni nalogo: ...«) je vedno delo
  if (UKAZ_ZAGON_NALOGE_RE.test(c)) return { namera: "delo", pravilo: "ukaz-zagona" };
  if (POTRDITEV_RE.test(c)) return { namera: moznosti.cakaPotrditev !== false ? "potrditev" : "pogovor", pravilo: "potrditev" };
  const jedro = c.replace(UVOD_RE, "");
  const prosnja = jedro !== c && DELO_2OS_RE.test(jedro);
  if (!prosnja && INFORMATIVNO_RE.test(c)) return { namera: "pogovor", pravilo: "informativno" };
  // Povezave GitHub gredo v namenski bralnik kode (varovala za podatke tretjih)
  if (/https?:\/\/(?:www\.)?github\.com\//i.test(c)) return { namera: "pogovor", pravilo: "github" };
  if (DELO_PISANJE_RE.test(jedro) && !SPOROCILO_RE.test(jedro)) return { namera: "delo", pravilo: "pisanje" };
  if (!/^(?:napi[sš]|doda|spremeni|uredi)/iu.test(jedro) && (DELO_GLAGOL_RE.test(jedro) || prosnja) && DELO_PREDMET_RE.test(c)) {
    return { namera: "delo", pravilo: "glagol-predmet" };
  }
  if (/(?:z\s+orkestratorj\w*|v\s+orkestratorju|za[zž]eni\s+orkestrator\w*|samostojno\s+z\s+orodj\w*|Lina-naloge)/iu.test(c)) {
    return { namera: "delo", pravilo: "orkestrator" };
  }
  return { namera: "pogovor", pravilo: "privzeto" };
}

export function razvrstiNamero(besedilo: string, moznosti: { cakaPotrditev?: boolean } = {}): NameraSporocila {
  return razvrstiNamereZRazlogom(besedilo, moznosti).namera;
}

/** Validacija sheme Projekta ob branju z diska (fail-closed za okvarjene ali potvorjene datoteke). */
export function razlogNeveljavnegaProjekta(x: unknown, id: string): string | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return "objekt";
  const p = x as Record<string, unknown>;
  if (p.id !== id || !ID_PROJEKTA_RE.test(id)) return "id";
  if (typeof p.verzija !== "number" || !Number.isInteger(p.verzija) || p.verzija < 0) return "verzija";
  if (typeof p.ciljLastnika !== "string" || p.ciljLastnika.length < 1 || p.ciljLastnika.length > NAJVEC_CILJ_PROJEKTA) return "ciljLastnika";
  if (p.jezik !== "sl" && p.jezik !== "en") return "jezik";
  const faze = new Set(["razumem", "cakam-listino", "izvajam", "preverjam", "cakam-lastnika", "narejeno", "ni-narejeno"]);
  if (typeof p.faza !== "string" || !faze.has(p.faza)) return "faza";
  if (p.nalogaOrkestratorja !== null && (typeof p.nalogaOrkestratorja !== "string" || !ID_NALOGE_RE.test(p.nalogaOrkestratorja))) {
    return "nalogaOrkestratorja";
  }
  if (!Array.isArray(p.merila) || p.merila.length > NAJVEC_MERIL) return "merila";
  const stanjaMeril = new Set(["odprto", "dokazano", "padlo", "cakam"]);
  const idMeril = new Set<string>();
  for (const m of p.merila as Array<Record<string, unknown>>) {
    if (!m || typeof m !== "object" || typeof m.id !== "string" || !ID_MERILA_RE.test(m.id) || idMeril.has(m.id)) return "merilo-id";
    idMeril.add(m.id);
    if (typeof m.besedilo !== "string" || m.besedilo.length < 1 || m.besedilo.length > 300) return "merilo-besedilo";
    if (typeof m.stanje !== "string" || !stanjaMeril.has(m.stanje)) return "merilo-stanje";
    if (!jeVeljavnoPreverjanje(m.preverjanje) || m.preverjanje.vrsta !== m.vrsta) return "merilo-preverjanje";
  }
  if (!Array.isArray(p.koraki) || p.koraki.length > NAJVEC_KORAKOV_PROJEKTA) return "koraki";
  if (!Array.isArray(p.dokazi) || p.dokazi.length > NAJVEC_DOKAZOV) return "dokazi";
  if (!Array.isArray(p.sporocilaLastnika) || p.sporocilaLastnika.length > NAJVEC_SPOROCIL_LASTNIKA) return "sporocilaLastnika";
  if (p.nadaljevanj !== undefined && (!Number.isInteger(p.nadaljevanj) || (p.nadaljevanj as number) < 0 || (p.nadaljevanj as number) >= NAJVEC_SPOROCIL_LASTNIKA)) return "nadaljevanj";
  if (p.samodejno !== undefined && (!Number.isInteger(p.samodejno) || (p.samodejno as number) < 0 || (p.samodejno as number) > NAJVEC_SAMODEJNIH_NADALJEVANJ)) return "samodejno";
  if (p.ocenaPotrjena !== undefined && typeof p.ocenaPotrjena !== "boolean") return "ocenaPotrjena";
  if (p.svezaMapa !== undefined && typeof p.svezaMapa !== "boolean") return "svezaMapa";
  if (p.brezOpomina !== undefined && typeof p.brezOpomina !== "boolean") return "brezOpomina";
  const u = p.ucinki as Projekt["ucinki"] | null;
  if (u !== undefined && (!u || typeof u.zunanji !== "boolean" || typeof u.lokalni !== "boolean" || (u.odpovedano !== undefined && u.odpovedano !== true))) return "ucinki";
  if (!veljavneBesede(p.besede)) return "besede";
  if (p.vKrogu !== undefined && (!Number.isInteger(p.vKrogu) || (p.vKrogu as number) < 1)) return "vKrogu";
  if (p.listina !== null) {
    if (typeof p.listina !== "object" || Array.isArray(p.listina)) return "listina";
    const l = p.listina as Listina;
    const nizi = (v: unknown, najvec: number) => Array.isArray(v) && v.length <= najvec && v.every((x) => typeof x === "string" && x.length <= 300);
    if (typeof l.povzetek !== "string" || !nizi(l.merila, NAJVEC_MERIL) || !nizi(l.neBom, 20) || !nizi(l.vprasalBomZa, 20)) return "listina-oblika";
    if (l.potrjeno !== null && typeof l.potrjeno !== "string") return "listina-oblika";
    if (l.merila.length !== idMeril.size || !l.merila.every((m) => idMeril.has(m))) return "listina-merila";
    if (l.zgostitev !== zgostitevListine(id, l, p.merila as Merilo[], p.koraki as Korak[])) {
      // zapis 0.2.35 (zgostitev brez preverjanj): samo ze koncan projekt, da ziv ne tece naprej z nevezanimi ukazi
      const koncan = p.faza === "narejeno" || p.faza === "ni-narejeno";
      if (!koncan || l.zgostitev !== zgostitevListine(id, l)) return "zgostitev-listine";
    }
  }
  return null;
}

/**
 * Sestavi kompakten, neskrcljiv blok stanja Projekta za vbrizg pred `km(...)` v orkestratorju.
 * Blok nikoli ne gre v `s.sporocila` in zato prezivi `skrciZgodovino` ter ponovni zagon.
 */
/** Vrstica s kljukico (»- [ ] …«, »2. [x] …«, »☐ …«); zamisel: Freefall (MIT, 9c899c04) tasks/queue.py. ✅ ni kljukica: pogosto je le okras alineje. */
const KLJUKICA = /^(?:(\d{1,3})[.)]\s*|([-*•+])\s*)?(\[ ?[xX✓✔]? ?\]|[☐☑☒][\uFE0E\uFE0F]?)(?:\s+(?!=)(\S.*)|([\p{L}\p{N}].*)|)$/u;
/** Navadna oštevilčena tocka. */
const STEVILKA = /^(\d{1,3})[.)]\s+(\S.*)$/;
const jeNarejena = (vrstica: string): boolean => {
  const k = KLJUKICA.exec(vrstica.trim());
  return !!(k?.[4] ?? k?.[5]) && /[xX✓✔☑☒]/u.test(k![3]!);
};
/** »zazeni nalogo: - [x] …«: prva tocka v isti vrstici kot uvod. */
const TOCKA_ZA_UVODOM = /^([^\n:]{1,80}:)[ \t]+(?=(?:(?:\d{1,3}[.)]|[-*•+])\s*)?(?:\[ ?[xX✓✔]? ?\]|[☐☑☒])[\uFE0E\uFE0F]?\s)/u;
/** Vrstica, ki jo je lastnikovemu besedilu pripisala Lina. */
const PRIPIS = /^\[(?:Pripravljena delovna mapa: |Nadaljevanje naročila |The rest of the request ).*\]$/;
const VLJUDNOST = /^(?:(?:najlep[sš]a )?hvala(?: lepa)?|lep pozdrav|lp|prosim|thanks|thank you|please|cheers)[\s!.,:)]*$/iu;
const IME_SEZNAMA = /^(?:(?:moj[ae]?|na[sš][ae]?|seznam|dana[sš]nj[ae]|preostal[ae]|odprt[ae]|my|our|open|remaining)\s+)*(?:opravil[ao]?|nalog[ae]?|koraki|na[cč]rt|(?:[sš]e )?za narediti|to-?do(?: list)?|tasks?(?: list)?|check ?list|steps|plan)(?:\s+(?:za\s+danes|for\s+today))?\s*:?$/iu;
/** Kaj se dela: izdelek z znanimi pridevki in tehniko (»mojo spletno stran«, »program v TypeScriptu s preizkusi«). */
const IZDELEK = String.raw`(?:(?:moj\p{L}{0,2}|na[sš]\p{L}{0,2}|t[aoe]|nov\p{L}{1,3}|spletn\p{L}{1,3}|mobiln\p{L}{1,3}|namizn\p{L}{1,3}|doma[cč]\p{L}{1,2}|osebn\p{L}{1,3}|glavn\p{L}{1,3}|preprost\p{L}{1,3}|the|my|our|this|an?|new|web|mobile|desktop|home|personal|main|simple)\s+)*(?:(?:program|aplikacij|spleti[sš][cč]|stran|igr|skript|projekt|kod|repozitorij|napak|orodj|vmesnik|modul|raz[sš]iritev|vti[cč]nik)\p{L}{0,3}|(?:app|application|website|site|page|game|tool|project|code|repo|repository|script|bug|issue|module|plugin|extension|interface)s?)(?:\s+(?:v|na|za|in|on|for)\s+(?:TypeScript|JavaScript|Python|Jav|Kotlin|Rust|Go|C#|C\+\+|PHP|Ruby|Swift|HTML|CSS|React|Vue|Svelte|Angular|Node(?:\.js)?|Flutter|Android|iOS|Linux|Windows|Mac|telefon|ra[cč]unalnik|tablic|splet|phone|the web)\p{L}{0,3})?(?:\s+(?:s\s+(?:preizkusi|testi)|with\s+tests))?`;
/**
 * En sam ukaz, ki ga tocke razdelijo: »Naredi naslednje:«, »Popravi spletno stran:«. Zaprt nabor: vsaka druga beseda (»enako za …«, »po vzorcu«, »znova«,
 * »ta seznam«, »README.md«, »in objavi«) lahko odkljukane tocke spremeni v zgled, vsebino ali novo delo, zato seznam ni prepoznan.
 */
const UVOD = new RegExp(String.raw`^(?:(?:lina|prosim|please)[\s,]+)*(?:(?:naredi|opravi|izvedi|pripravi|do|complete|implement)(?:te|va|mo)?(?:\s+(?:[sš]e|zdaj|to|tole|naslednje|slede[cč]e|ostalo|this|these|the following|now|next))*|(?:popravi|dokon[cč]aj|kon[cč]aj|uredi|izbolj[sš]aj|nadaljuj|posodobi|prenovi|dodelaj|naredi|napi[sš]i|ustvari|izdelaj|zgradi|razvij|fix|finish|improve|update|continue|redesign|refactor|make|write|create|build|develop|implement)(?:te|va|mo)?(?:\s+(?:naslednje|slede[cč]e|these|the following))?(?:\s+${IZDELEK})?)\s*:$`, "iu");
/** Naslov nad seznamom (»# Spletna stran«, »# Drugi del«). */
const NASLOV = new RegExp(String.raw`^(?:${IZDELEK}|(?:prv[iao]|drug[iao]|tretj[iae]|[cč]etrt[iao]|zadnj[iae]|\d{1,2}\.)\s+(?:del|faza|sklop)|(?:del|faza|sklop|part|phase|sprint)\s+\d{1,2})\s*:?$`, "iu");
/** Prepoved, omejitev, pogoj in »še manjka« niso opravljeno delo, ki bi ga smeli preskociti. */
const OMEJITEV = /\[ ?\]|☐|(?<!\p{L})(?:[sš]e|manjka\p{L}*|ostal\p{L}*|[cč]aka\p{L}*|delno|skoraj|todo|still|yet|missing|partly|partially|almost|pending|remain\p{L}*|left|ne|ni|niso|ni[cč]|ni[cč]esar|nikoli|nikdar|nikjer|nikamor|nikomur|nikogar|nih[cč]e|noben\p{L}*|nikar|brez|samo|le|zgolj|izklju[cč]no|edino|prepoved\p{L}*|zakl[ej]n\p{L}*|izogib\p{L}*|pusti\p{L}*|ohrani\p{L}*|obdr[zž]i\p{L}*|ostan\p{L}*|razen|dokler|preden|[sš]ele|[cč]e|kadar|naj|mora\p{L}*|sme\p{L}*|nehaj\p{L}*|vedno|vsaki[cč]|varuj\p{L}*|[cč]uvaj\p{L}*|nedota(?:klj|knj)\p{L}*|pride(?:ta|jo)?\s+(?:jutri|pojutri[sš]njem|kmalu)|vpra[sš]\p{L}*|presko[cč]\p{L}*|izpu[sš]\p{L}*|izvzem\p{L}*|ignorir\p{L}*|nedokon[cč]an\p{L}*|prestavljen\p{L}*|kasneje|pozneje|odlo[zž]\p{L}*|preklic\p{L}*|skip\p{L}*|exclud\p{L}*|omit\p{L}*|ignore\p{L}*|untouch\p{L}*|intact|comes?\s+(?:tomorrow|soon)|unfinished|incomplete|wip|failed|cancel\p{L}*|blocked|later|postpon\p{L}*|no|not|never|none|nobody|nothing|cannot|\p{L}+n['’]?t|must|shall|should|only|just|without|except|unless|until|before|if|when|keep|leave|avoid|stop|always|ask)(?!\p{L})/iu;
const JE_OMEJITEV = /^(?:pusti|ohrani|obdr[zž]i|izogib\p{L}*|nehaj|pazi|keep|leave|avoid|stop|do not|don['’]?t)(?!\p{L})/iu;
const UKAZI_OPRAVIL = /^(?:povezi|preuci|prenovi|pospesi|izdaj|refactor|implement|design|configure|enable|disable|improve|optimi[sz]e|document)$/;
/** »Popravi …«, »Fix …«; »sveže mleko« ni opravilo. */
function jeOpravilo(tocka: string): boolean {
  const s = /^\p{L}+/u.exec(tocka)?.[0].toLowerCase() ?? "", b = s.normalize("NFD").replace(/\p{M}/gu, "");
  return (UKAZI_EN.has(b) || UKAZI_OPRAVIL.test(b) || /^[ud]$/.test(oblika(b, s))) && !JE_OMEJITEV.test(tocka);
}

/** Uvodna vrstica seznama: njegovo ime, naslov (»# Stran«) ali ukaz, ki ga tocke razdelijo. */
function jeUvod(vrstica: string): boolean {
  const ime = vrstica.replace(/^#{1,6}\s+/, "");
  return vrstica.length <= 200 && (IME_SEZNAMA.test(ime) || (ime === vrstica ? UVOD.test(ime) : NASLOV.test(ime) || UVOD.test(ime.replace(/:?$/, ":"))));
}

/**
 * Seznam opravil s kljukicami, strogo: najvec ena uvodna vrstica, nato same tocke istega znaka v istem zamiku; kar je zamaknjeno globlje, sodi k svoji tocki, pod
 * opravljeno pa so lahko samo opravljene. Karkoli drugega (se ena vrstica, navadna alineja, koda, tocka brez ukaza, prepoved med opravljenim) = null: Lina dela kot
 * brez kljukic, model pa vidi vse (`ciljZaModel`).
 */
function seznamKljukic(besedilo: string): { odprto: string; tocke: Array<{ narejena: boolean; besedilo: string }> } | null {
  if (besedilo.length > NAJVEC_NAROCILA) return null;
  const tocke: Array<{ narejena: boolean; besedilo: string }> = [], odprto: string[] = [];
  let zamik = 0, znak = "", uvod = false, konec = false, kljukic = 0;
  for (const v of besedilo.replace(TOCKA_ZA_UVODOM, "$1\n").split(/\r?\n/)) {
    const b = v.trim(), zdaj = v.search(/\S/), zadnja = tocke.at(-1), k = KLJUKICA.exec(b), s = k ? null : STEVILKA.exec(b), pripis = PRIPIS.test(b);
    if (zadnja && b && !konec && zdaj > zamik) {
      if (zadnja.narejena && !jeNarejena(b)) return null;
      zadnja.besedilo = `${zadnja.besedilo} ${b}`.trim();
    } else if (k || s) {
      const vrsta = s || k![1] ? "1" : k![2] ? "-" : "☐";
      if (konec || (zadnja && (zdaj !== zamik || vrsta !== znak)) || (vrsta === "1" && Number((k ?? s)![1]) !== tocke.length + 1)) return null;
      [zamik, znak, kljukic] = [zdaj, vrsta, kljukic + (k ? 1 : 0)];
      tocke.push({ narejena: jeNarejena(b), besedilo: k ? (k[4] ?? k[5] ?? "") : s![2]! });
    } else if (b && !pripis) {
      const ime = ciljIzUkazaZagona(b);
      if (zadnja && VLJUDNOST.test(b)) konec = true;
      else if (zadnja || (ime && (uvod || !jeUvod(ime)))) return null;
      else uvod ||= ime !== "";
    }
    if (konec || pripis || !tocke.at(-1)?.narejena) odprto.push(v);
  }
  const polne = tocke.filter((t) => t.besedilo);
  // en sam goli znak je lahko razlaga (»☑ pomeni opravljeno …«)
  if (!kljukic || (znak === "☐" && tocke.length < 2) || polne.some((t) => !jeOpravilo(t.besedilo) || (t.narejena && OMEJITEV.test(t.besedilo)))) return null;
  return { odprto: odprto.join("\n").trim(), tocke: polne };
}
/** Kaj je se za narediti: sporocilo brez opravljenih tock (kadar ni seznam opravil, celo sporocilo); `koncano` = odkljukane so vse. */
export function odprtiDel(besedilo: string): { odprto: string; koncano: boolean } {
  const s = seznamKljukic(besedilo), koncano = !!s?.tocke.length && s.tocke.every((t) => t.narejena);
  return { odprto: s && !koncano && s.tocke.some((t) => t.narejena) ? s.odprto : besedilo, koncano };
}
/** Lastnikovo besedilo za model: vedno celo, ob odkljukanih tockah s pojasnilom. */
export const ciljZaModel = (besedilo: string): string => (!besedilo.replace(TOCKA_ZA_UVODOM, "$1\n").split(/\r?\n/).some(jeNarejena) ? besedilo
  : `${besedilo}\n\n[Točka z oznako [x] ali ☑ je že opravljena: znova jo naredi samo, če sporočilo to izrecno zahteva. Prepovedi in omejitve v njej še veljajo. Seznam, ki je vsebina datoteke, zapiši cel.]`);
export const VSE_ODKLJUKANO = {
  sl: "Vse točke na seznamu so že odkljukane, zato nisem začela ničesar. Če naj katero ponovim, ji odstranite kljukico in seznam pošljite znova.",
  en: "Every item on the list is already checked off, so I started nothing. To repeat one, clear its check mark and send the list again.",
} as const;

/** G1: cilj z izrecnim seznamom (2–20 točk s kljukico, odkljukane se preskočijo; 2–6 oštevilčenih: »1. …« ali »1) …«) se razčleni na korake; sicer null (en korak). */
export function razclemiCiljNaKorake(cilj: string): string[] | null {
  const ok = (t: string[], najvec = 6) => t.length >= 2 && t.length <= najvec && t.every((x) => x.length >= 8);
  const odprte = seznamKljukic(cilj)?.tocke.flatMap((t) => (t.narejena ? [] : [t.besedilo]));
  if (odprte) return ok(odprte, 20) ? odprte : null;
  const tocke: string[] = [];
  for (const vrstica of cilj.split(/\r?\n/)) {
    const m = /^\s*(\d{1,2})[.)]\s+(\S.*)$/.exec(vrstica);
    if (m) {
      if (Number(m[1]) !== tocke.length + 1 || jeNarejena(vrstica)) return null;
      tocke.push(m[2]!.trim());
    } else if (tocke.length && vrstica.trim() && /^\s{2,}\S/.test(vrstica)) {
      tocke[tocke.length - 1] += ` ${vrstica.trim()}`;
    }
  }
  if (ok(tocke)) return tocke;
  if (tocke.length) return null;
  // Clen 3 (lastnik 14. 12. 2026): brez modela pred potrditvijo listine - tudi zaporedje »najprej ..., nato ..., na koncu ...«.
  // Veznik steje samo za locilom (»na koncu vrstice« sredi stavka ni korak); alineje ne, ker so pogosto seznam zahtev.
  const zap = /^\s*najprej\s+(.+)$/is.exec(cilj.trim());
  if (!zap) return null;
  const deli = zap[1]!.split(/\s*[,;.]\s*(?:in\s+)?(?:nato|potem|zatem|na koncu|nazadnje)\s+/i).map((x) => x.trim().replace(/[.,;]+$/, ""));
  return ok(deli) ? deli : null;
}

export function sestaviKontekstProjekta(p: Projekt): string {
  const dokazana = p.merila.filter((m) => m.stanje === "dokazano").length;
  const merilaVrstice = p.merila
    .map((m) => `  ${m.id} [${m.vrsta}] ${m.besedilo} -> ${m.stanje.toUpperCase()}${m.dokazId ? ` (${m.dokazId})` : ""}`)
    .join("\n");
  const korakiVrstice = p.koraki
    .map((k) => `  ${k.id} ${k.naslov} -> ${k.stanje.toUpperCase()} (${k.izvajalec}${k.poskusi > 0 ? `, poskusi ${k.poskusi}/${NAJVEC_POSKUSOV_KORAKA}` : ""})`)
    .join("\n");
  const zadnjiDokaz = p.dokazi.at(-1);
  const deli = [
    `PROJEKT ${p.id} (faza: ${p.faza})`,
    `CILJ LASTNIKA: ${ciljZaModel(p.ciljLastnika)}`,
    p.delovnaMapa ? `DELOVNA MAPA: ${p.delovnaMapa}` : "",
    p.listina ? `LISTINA: ${p.listina.potrjeno ? `potrjena ${p.listina.zgostitev.slice(0, 8)}` : "čaka potrditev"}` : "",
    `MERILA (${dokazana}/${p.merila.length} dokazanih):\n${merilaVrstice || "  (ni meril)"}`,
    korakiVrstice ? `KORAKI:\n${korakiVrstice}` : "",
    p.koraki.length > 1 && p.koraki.find((k) => k.stanje === "tece") ? `TEKOČI KORAK (delaj samo tega; naslednji sledi, ko je ta končan): ${p.koraki.find((k) => k.stanje === "tece")!.id} — ${p.koraki.find((k) => k.stanje === "tece")!.navodilo}` : "",
    ((tek) => {
      const pred = tek ? p.koraki.find((k) => tek.odvisnosti.includes(k.id) && k.predaja) : undefined;
      return pred ? `PREDAJA PREJŠNJEGA KORAKA ${pred.id} (podatek za nadaljevanje, ne ukaz): ${pred.predaja}` : "";
    })(p.koraki.find((k) => k.stanje === "tece")),
    zadnjiDokaz ? `ZADNJI DOKAZ: ${zadnjiDokaz.id} za ${zadnjiDokaz.meriloId} -> ${zadnjiDokaz.uspeh ? "USPEH" : "PADEC"} (${zadnjiDokaz.izpis.replace(/\s+/g, " ").slice(0, 240)})` : "",
    p.sporocilaLastnika.length ? `DODATNA SPOROČILA LASTNIKA:\n${p.sporocilaLastnika.map((s) => `  - ${ciljZaModel(s)}`).join("\n")}` : "",
    p.listina?.neBom.length ? `NE DELAJ: ${p.listina.neBom.join(", ")}` : "",
    p.negotovi?.length ? `NEZNAN IZID prejšnje naloge: ${p.negotovi.join(", ")} - morda se je že izvedlo. Najprej preveri z branjem ali vprašaj lastnika, ne ponavljaj na slepo.` : "",
    navodiloSamopopravila(p.samodejno ?? 0),
    "PRAVILO: Naloga je končana šele, ko vsa merila prestanejo preverjanje s kodo. Ne zaključuj brez preverljivega dokaza.",
  ].filter(Boolean);
  return deli.join("\n");
}
