import { createHash } from "node:crypto";
import type { Proracun } from "./orkestrator.ts";
import type { AgentId } from "./claude-naloge.ts";

/**
 * Plast Projekt nad StanjeNaloge (orkestrator ostane delavec korakov, Projekt pa je podpisani sodnik izida).
 * Cist modul brez diska in omrezja: shema, zgostitev listine, razclenitev dokazov (TAP, pytest, Gradle, koda-0),
 * razvrstitev namere (potrditev | pogovor | delo) in sestava svežega kontekstnega bloka za model.
 */

export const NAJVEC_CILJ_PROJEKTA = 4000;
export const NAJVEC_MERIL = 12;
export const NAJVEC_KORAKOV_PROJEKTA = 40;
export const NAJVEC_DOKAZOV = 60;
export const NAJVEC_SPOROCIL_LASTNIKA = 20;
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

export type RazlogProjekta = "listina" | "meja" | "ustavil" | "ni-dokaza" | "napaka" | null;

export type VrstaMerila = "datoteka" | "preizkus" | "drevo" | "gradnja" | "besedilo" | "rocno";

export type ParserPreizkusa = "tap" | "pytest" | "gradle" | "koda-0";

export type Preverjanje =
  | { vrsta: "datoteka"; pot: string; minBajtov: number }
  | { vrsta: "preizkus"; ukaz: string[]; parser: ParserPreizkusa }
  | { vrsta: "drevo"; poti: string[]; morajoBitiSpremenjene: boolean }
  | { vrsta: "gradnja"; ukaz: string[] }
  | { vrsta: "besedilo"; pot: string; vsebuje: string }
  | { vrsta: "rocno"; vprasanje: string };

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
  izvornaMapa: string | null;
  nalogaOrkestratorja: string | null;
  agenti: string[];
  sporocilaLastnika: string[];
  poraba: { korakiModela: number; zetoni: number; casMs: number };
  proracun: Proracun;
  zacetek: string;
  posodobljeno: string;
};

export const DOVOLJENI_UKAZI_PREVERJANJA = new Set([
  "node",
  "npm",
  "npx",
  "pnpm",
  "python3",
  "python",
  "pytest",
  "tsc",
  "gradle",
  "gradlew",
  "./gradlew",
  "git",
]);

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
  return ukaz.every((a) => typeof a === "string" && a.length > 0 && a.length <= 200 && !/[|;&$`\n\r]|\.\./.test(a));
}

/** Kanonicni JSON (urejeni kljuci) za deterministično SHA-256 zgostitev listine. */
function kanonicniJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(kanonicniJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  const k = Object.keys(o).filter((x) => o[x] !== undefined).sort();
  return `{${k.map((x) => `${JSON.stringify(x)}:${kanonicniJson(o[x])}`).join(",")}}`;
}

/** SHA-256 zgostitev listine (brez polja potrjeno): »da« velja izkljucno za to zgostitev. */
export function zgostitevListine(
  projektId: string,
  l: Pick<Listina, "povzetek" | "merila" | "neBom" | "vprasalBomZa">,
): string {
  return createHash("sha256")
    .update(kanonicniJson({
      id: projektId,
      povzetek: l.povzetek,
      merila: l.merila,
      neBom: l.neBom,
      vprasalBomZa: l.vprasalBomZa,
    }))
    .digest("hex");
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

    const tests = testsM ? Number(testsM[1]) : planM ? Number(planM[1]) : okCount + notOkCount;
    const pass = passM ? Number(passM[1]) : okCount;
    const fail = failM ? Number(failM[1]) : notOkCount;
    const uspeh = koda === 0 && tests > 0 && fail === 0;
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

export type NameraSporocila = "potrditev" | "pogovor" | "delo";

const POTRDITEV_RE =
  /^(?:da|ja|potrdi|potrjujem|izvedi|za[cč]ni|nadaljuj|v redu|ok|okej|yes|lahko|kar daj|ne|nikar|prekli[cč]i|odpovej|preklicujem|no)[\s.!]*$/iu;

const INFORMATIVNO_RE =
  /^(?:kaj\s+(?:je|so|pomeni|pomenijo|bi)|kako\s+(?:deluje|delujejo|bi|nastavim|lahko)|zakaj\b|ali\s+(?:zna[sš]|lahko|obstaja|podpira)|razlo[zž]i\b|kaj\s+je\s+razlika|what\s+(?:is|are|does|do)\b|how\s+(?:does|do|to)\b|why\b|explain\b|can\s+you\s+explain\b)/iu;

const DELO_GLAGOL_RE =
  /^(?:naredi|ustvari|zgradi|napi[sš]i\s+(?:program|skript|kodo|aplikacij|funkcij|test|preizkus)|popravi|implementiraj|refaktoriraj|za[zž]eni|preveri|preglej|posodobi|o[cč]isti|build|create|fix|implement|refactor|run|test)\b/iu;

const DELO_PREDMET_RE =
  /\b(?:projekt\w*|program\w*|aplikacij\w*|spletn\w+\s+stran|repo\w*|git\b|datotek\w*|map[aioe]\b|skript\w*|test\w*|preizkus\w*|gradnj\w*|build\b|apk\b|deb\b|gradle|pytest|slack\w*|orkestrator\w*|ra[cč]unalnik\w*)\b|~\/|\/home\//iu;

/**
 * Ena vrata za razvrstitev namere lastnikovega sporočila (brez rezanja na 2000 znakov):
 * - "potrditev": kratek da/ne odgovor (nikoli ne odpre novega projekta),
 * - "delo": konkretna izvedbena naloga (program, popravki, gradnja, testi, datoteke, Slack akcija),
 * - "pogovor": informativna vprašanja, klepet, koledar, novice, GitHub branje povezave.
 */
export function razvrstiNamero(
  besedilo: string,
  moznosti: { cakaPotrditev?: boolean } = {},
): NameraSporocila {
  const c = besedilo.trim();
  if (!c) return "pogovor";
  if (POTRDITEV_RE.test(c)) return moznosti.cakaPotrditev !== false ? "potrditev" : "pogovor";
  if (INFORMATIVNO_RE.test(c)) return "pogovor";
  // Povezave GitHub gredo v namenski bralnik kode (varovala za podatke tretjih)
  if (/https?:\/\/(?:www\.)?github\.com\//i.test(c)) return "pogovor";
  if (DELO_GLAGOL_RE.test(c) && DELO_PREDMET_RE.test(c)) return "delo";
  if (/(?:z\s+orkestratorj\w*|v\s+orkestratorju|za[zž]eni\s+orkestrator\w*|samostojno\s+z\s+orodj\w*|Lina-naloge)/iu.test(c)) {
    return "delo";
  }
  return "pogovor";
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
  if (!Array.isArray(p.koraki) || p.koraki.length > NAJVEC_KORAKOV_PROJEKTA) return "koraki";
  if (!Array.isArray(p.dokazi) || p.dokazi.length > NAJVEC_DOKAZOV) return "dokazi";
  if (!Array.isArray(p.sporocilaLastnika) || p.sporocilaLastnika.length > NAJVEC_SPOROCIL_LASTNIKA) return "sporocilaLastnika";
  if (p.listina !== null) {
    if (typeof p.listina !== "object" || Array.isArray(p.listina)) return "listina";
    const l = p.listina as Listina;
    const pricakovana = zgostitevListine(id, l);
    if (l.zgostitev !== pricakovana) return "zgostitev-listine";
  }
  return null;
}

/**
 * Sestavi kompakten, neskrcljiv blok stanja Projekta za vbrizg pred `km(...)` v orkestratorju.
 * Blok nikoli ne gre v `s.sporocila` in zato prezivi `skrciZgodovino` ter ponovni zagon.
 */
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
    `CILJ LASTNIKA: ${p.ciljLastnika}`,
    p.delovnaMapa ? `DELOVNA MAPA: ${p.delovnaMapa}` : "",
    p.listina ? `LISTINA: ${p.listina.potrjeno ? `potrjena ${p.listina.zgostitev.slice(0, 8)}` : "čaka potrditev"}` : "",
    `MERILA (${dokazana}/${p.merila.length} dokazanih):\n${merilaVrstice || "  (ni meril)"}`,
    korakiVrstice ? `KORAKI:\n${korakiVrstice}` : "",
    zadnjiDokaz ? `ZADNJI DOKAZ: ${zadnjiDokaz.id} za ${zadnjiDokaz.meriloId} -> ${zadnjiDokaz.uspeh ? "USPEH" : "PADEC"} (${zadnjiDokaz.izpis.slice(0, 240)})` : "",
    p.sporocilaLastnika.length ? `DODATNA SPOROČILA LASTNIKA:\n${p.sporocilaLastnika.map((s) => `  - ${s}`).join("\n")}` : "",
    p.listina?.neBom.length ? `NE DELAJ: ${p.listina.neBom.join(", ")}` : "",
    "PRAVILO: Naloga je končana šele, ko vsa merila prestanejo preverjanje s kodo. Ne zaključuj brez preverljivega dokaza.",
  ].filter(Boolean);
  return deli.join("\n");
}
