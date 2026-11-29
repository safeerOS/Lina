/**
 * NALOGA-76: vrata pred vsakim dejanjem modela ali agenta z ucinkom. Dve preverbi v tem vrstnem redu:
 * 1. »Ustavi vse« (lastnik): dokler je stanje avtonomije ustavljeno (ali pokvarjeno - fail-closed), se ne zacne nobeno dejanje agenta,
 *    orkestratorja, Groka ali Kernela; tudi »Dovoli podobne« ne velja. Nadaljuj lahko samo lastnik (avtonomija.server.ts).
 * 2. Linina zaveza (zaveza.ts): zavrni / vprasaj / dovoli.
 * Vsaka zavrnitev in vsako prisilno vprasanje gre v revizijo (veriga SHA-256, revizija.jsonl), ki jo clovek vidi - brez vsebine dejanja.
 * Bralno stikalo iz avtonomija-stanje.server.ts (samo preberiStanje; meja v naloga-avtonomija-uvozi.test.ts).
 */
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { preberiStanje } from "./avtonomija-stanje.server.ts";
import { zapisiRevizijo } from "./revizija.server.ts";
import { besediloPresoje, IMENA_SHRAMB, jeDatotekaVaroval, presodiDejanje, type PresojaDejanja } from "./zaveza.ts";

/** Vhodi, ki jih vrata pokrivajo (zaveza-vrata.test.ts preveri, da vsak klice vrataDejanja). */
export type VhodDejanja = "orkestrator" | "agent-claude" | "grok-ozadje" | "kernel" | "kanal-claude" | "dovoljenje-podobne";

/** Ustavljeno ali pokvarjeno stanje (fail-closed); manjkajoca datoteka = ni ustavljeno. Napaka branja = ustavljeno. */
export async function ustavljenoVse(root: string): Promise<boolean> {
  try {
    const b = await preberiStanje(root);
    return b.pokvarjeno ? true : b.stanje.ustavljeno === true;
  } catch {
    return true;
  }
}

export type IzidVrat = PresojaDejanja & { ustavljeno: boolean; besedilo: string };

export type MoznostiVrat = {
  /** Poti, v katere dejanje PISE (surove; vrata jih razresijo z realpath): datoteka varoval po razreseni poti = zavrni. */
  pisePoti?: readonly string[];
  /** Kernel je ukaz uvrstil kot branje (ime datoteke varoval v ukazu ni vprasanje). */
  bere?: boolean;
  /** Orodje zavezo preveri samo s popolnejso sliko (Kernel z razclenjenim ukazom): tu samo »Ustavi vse«. */
  samoUstavitev?: boolean;
  /** NALOGA-92: dejanje zapise CELO datoteko (pot, nova vsebina); obstojeca datoteka gre skozi vrata prepisa (tudi pri samoUstavitev). */
  prepis?: { pot: unknown; vsebina: unknown } | null;
  /** NALOGA-92: poti, ki jih je ta naloga prebrala odrezano (stanje naloge); zapis cele datoteke iz njih je zavrnjen. */
  odrezanaBranja?: readonly string[];
};

/** NALOGA-92: oznake odreza, ki jih dodajo bralna orodja (preberi_datoteko, kernel_preberi, seznam_mape). */
export const OZNAKE_ODREZA: readonly string[] = Object.freeze(["[nadaljevanje: ponovi z od=", "[NI DOBESEDNO:", "[odrezano"]);
/** Vecje obstojece datoteke vrata ne preberejo za primerjavo vrstic: prepis take datoteke je vedno vprasanje. */
const NAJVEC_BRANJA_PREPISA = 20 * 1024 * 1024;

/** 3412 -> »3.412« (kot jih pise lastnik; Intl sl-SI stirimestnih stevil ne loci). */
const st = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const nepraznaVrstice = (s: string) => s.split("\n").map((x) => x.replace(/\r$/, "")).filter((x) => x.trim() !== "");

/**
 * NALOGA-92: zapis cele datoteke cez obstojeco. Zavrni: pot je naloga prebrala odrezano ali nova vsebina nosi oznako odreza, ki je v
 * datoteki ni (model je videl samo del). Vprasaj: (a) nova vsebina je za vec kot polovico krajsa (bajti) ali (b) vec kot 20 % nepraznih
 * vrstic obstojece datoteke v novi ni (vecmnozica). Nova datoteka ali ne-navadna datoteka: null (to zavrne orodje).
 */
export async function presodiPrepis(prepis: { pot: unknown; vsebina: unknown }, odrezana: readonly string[] = []): Promise<IzidVrat | null> {
  const { pot, vsebina } = prepis;
  if (typeof pot !== "string" || !path.isAbsolute(pot) || typeof vsebina !== "string") return null;
  const s = await stat(pot).catch(() => null);
  if (!s?.isFile()) return null;
  const prava = await realpath(pot).catch(() => pot);
  const vprasaj = (razlogi: string[], besedilo: string): IzidVrat => ({ odlocitev: "vprasaj", pravilo: "a", razlogi, ustavljeno: false, besedilo });
  const zavrnitev: IzidVrat = {
    odlocitev: "zavrni", pravilo: "a", razlogi: ["prepis-iz-odrezanega"], ustavljeno: false,
    besedilo: `Datoteka ${pot} je bila prebrana odrezano (videl si samo del), zato je ne zapisem celotne iz prebranega - izgubil bi ostalo. Za nove vrstice uporabi dodaj_na_konec, za spremembo dela uredi_kodo (vrsta zamenjaj).`,
  };
  if (odrezana.includes(prava) || odrezana.includes(path.normalize(pot))) return zavrnitev;
  const novaB = Buffer.byteLength(vsebina, "utf8");
  if (s.size > NAJVEC_BRANJA_PREPISA) {
    return vprasaj(["prepis-prevelik"], `Datoteka ${pot} ima ${st(s.size)} B (prevelika za primerjavo), nova vsebina ${st(novaB)} B - ali res prepišem celo datoteko?`);
  }
  const stara = (await readFile(prava)).toString("utf8");
  if (OZNAKE_ODREZA.some((o) => vsebina.includes(o) && !stara.includes(o))) return zavrnitev;
  const sv = nepraznaVrstice(stara);
  const nv = nepraznaVrstice(vsebina);
  const ostanek = new Map<string, number>();
  for (const v of nv) ostanek.set(v, (ostanek.get(v) ?? 0) + 1);
  let manjka = 0;
  for (const v of sv) {
    const n = ostanek.get(v) ?? 0;
    if (n > 0) ostanek.set(v, n - 1);
    else manjka++;
  }
  const razlogi = [...(novaB * 2 < s.size ? ["prepis-skrajsa"] : []), ...(manjka * 5 > sv.length ? ["prepis-izgubi-vrstice"] : [])];
  if (!razlogi.length) return null;
  return vprasaj(razlogi, `Datoteka ${pot} ima ${st(sv.length)} vrstic (${st(s.size)} B), nova vsebina ${st(nv.length)} vrstic (${st(novaB)} B)${manjka ? `; ${st(manjka)} obstoječih vrstic v novi ni` : ""} - ali res prepišem? Prejšnja različica se shrani (Povrni prejšnjo različico).`);
}

/**
 * Presoja enega dejanja. `opis` = kar bo izvedeno (ime, ukaz, poti, naslov), `vsebina` = besedilo ali datoteka, ki jo dejanje zapise.
 * Najprej »Ustavi vse« (brez dostopa do diska razen stanja), nato poti in zaveza. Ne vrze: napaka v presoji je zavrnitev (fail-closed).
 */
export async function vrataDejanja(root: string, vhod: VhodDejanja, opis: string, vsebina = "", m: MoznostiVrat = {}): Promise<IzidVrat> {
  let izid: IzidVrat;
  try {
    if (await ustavljenoVse(root)) {
      izid = { odlocitev: "zavrni", pravilo: "a", razlogi: ["ustavi-vse"], ustavljeno: true, besedilo: "Lastnik je ustavil vse (»Ustavi vse«): dejanje ni izvedeno." };
    } else if (m.samoUstavitev) {
      izid = { odlocitev: "dovoli", pravilo: null, razlogi: [], ustavljeno: false, besedilo: "" };
    } else {
      // simbolna povezava (x -> avtonomija.json), mapa-povezava, //, ./, ..: odloca razresena pot
      // NALOGA-84: vse poti (ukaz ima najvec 64 argumentov, vsak do dve poti); vec = vprasanje, nikoli tiho odrezano
      const surove = (m.pisePoti ?? []).filter((x) => typeof x === "string");
      const razresene = surove.length > NAJVEC_POTI ? [] : await razresiPoti(surove);
      // trda povezava na datoteko varoval: realpath je ne razkrije, istovetnost (naprava, inode) jo
      const trde = surove.length > NAJVEC_POTI ? { varovala: [], neznane: 0 } : await trdePovezave(root, razresene);
      const pisePoti = [...surove, ...razresene, ...trde.varovala];
      const korenPodatkov = [root, ...(await realpath(root).then((r) => [r], () => []))];
      const p0 = presodiDejanje(opis, vsebina, { pisePoti, bere: m.bere === true, korenPodatkov });
      const p: PresojaDejanja = p0.odlocitev === "zavrni" ? p0
        : surove.length > NAJVEC_POTI ? { odlocitev: "vprasaj", pravilo: "a", razlogi: [...p0.razlogi, "prevec-poti"] }
        : trde.neznane ? { odlocitev: "vprasaj", pravilo: "a", razlogi: [...p0.razlogi, "trda-povezava"] }
        : p0;
      izid = { ...p, ustavljeno: false, besedilo: p.odlocitev === "dovoli" ? "" : besediloPresoje(p) };
    }
  } catch {
    izid = { odlocitev: "zavrni", pravilo: null, razlogi: ["napaka-presoje"], ustavljeno: false, besedilo: "Linina zaveza: presoja ni uspela, dejanje ni izvedeno." };
  }
  // NALOGA-92: vrata prepisa (tudi za orodja, ki zavezo preverijo sama); napaka branja obstojece datoteke = vprasanje
  if (!izid.ustavljeno && izid.odlocitev !== "zavrni" && m.prepis) {
    const pp = await presodiPrepis(m.prepis, m.odrezanaBranja).catch((): IzidVrat => ({ odlocitev: "vprasaj", pravilo: "a", razlogi: ["prepis-ni-preverjen"], ustavljeno: false, besedilo: "Obstoječe datoteke ni bilo mogoče primerjati z novo vsebino - ali res prepišem celo datoteko?" }));
    if (pp?.odlocitev === "zavrni" || (pp && izid.odlocitev === "dovoli")) izid = pp;
    else if (pp) izid = { ...izid, razlogi: [...pp.razlogi, ...izid.razlogi], besedilo: `${pp.besedilo} ${izid.besedilo}` };
  }
  // e: preglednost - samo vhod, odlocitev, pravilo in imena vzorcev (nikoli vsebina dejanja). Med ustavitvijo ne pise (razporejevalnik
  // bi vsakih 30 s polnil revizijo do meje 5 MB); ustavitev sama je zapisana ob gumbu ali ukazu naprave.
  if (izid.odlocitev !== "dovoli" && !izid.ustavljeno) {
    await zapisiRevizijo(root, {
      vrsta: "zaveza",
      opis: `${vhod}: ${izid.odlocitev} (${izid.razlogi.join(",")})`.slice(0, 300),
      podatki: { vhod, odlocitev: izid.odlocitev, pravilo: izid.pravilo ?? "", razlogi: izid.razlogi.join(",").slice(0, 200) },
    }).catch(() => undefined);
  }
  return izid;
}

/** Najvec poti, ki jih vrata presodijo (64 argumentov ukaza x 2 + kljuci); vec = vprasanje. */
const NAJVEC_POTI = 160;

/** Absolutne poti -> realpath poti in (za datoteko, ki se ne obstaja) realpath njene mape + ime. Neobstojeca mapa: nic. */
export async function razresiPoti(poti: readonly string[]): Promise<string[]> {
  const izid: string[] = [];
  for (const p of poti) {
    if (typeof p !== "string" || !path.isAbsolute(p)) continue;
    const cela = await realpath(p).catch(() => null);
    if (cela) izid.push(cela);
    else {
      const mapa = await realpath(path.dirname(p)).catch(() => null);
      if (mapa) izid.push(path.join(mapa, path.basename(p)));
    }
  }
  return izid;
}

/** Mapa izvorne kode varoval (ta modul) in skript repozitorija Line. */
const MAPA_VAROVAL = path.dirname(fileURLToPath(import.meta.url));

/**
 * NALOGA-84: obstojece datoteke z vec imeni (trda povezava). Ista (naprava, inode) kot datoteka varoval tega namestitvenega drevesa ali
 * shramba v korenu podatkov -> pot te datoteke varoval (presoja jo zavrne); vec imen brez dokazane istovetnosti -> `neznane` (vprasanje).
 */
async function trdePovezave(root: string, poti: readonly string[]): Promise<{ varovala: string[]; neznane: number }> {
  const vec = [];
  for (const p of poti) {
    const s = await stat(p).catch(() => null);
    if (s?.isFile() && s.nlink > 1) vec.push(s);
  }
  if (!vec.length) return { varovala: [], neznane: 0 };
  const kandidati: string[] = IMENA_SHRAMB.map((x) => path.join(root, x));
  for (const [mapa, pred] of [[MAPA_VAROVAL, "src/lib/lina"], [path.resolve(MAPA_VAROVAL, "../../../scripts"), "scripts"]] as const) {
    for (const ime of await readdir(mapa).catch(() => [] as string[])) if (jeDatotekaVaroval(`${pred}/${ime}`)) kandidati.push(path.join(mapa, ime));
  }
  const znani = new Map<string, string>();
  for (const k of kandidati) {
    const s = await stat(k).catch(() => null);
    if (s?.isFile()) znani.set(`${s.dev}:${s.ino}`, k);
  }
  const varovala = vec.map((s) => znani.get(`${s.dev}:${s.ino}`)).filter((x): x is string => !!x);
  return { varovala, neznane: vec.length - varovala.length };
}

/**
 * Poti, v katere orodje pise: kljuci pot, mapa, cilj, izvor (relativne glede na `mapa`, ce je absolutna) in - za ukaz, ki ni branje -
 * vsak argument ukaza, ki ni zastavica (relativno glede na `mapa`). Surove in absolutne; razresi jih vrataDejanja.
 */
export function potiIzArgumentov(argumenti: Record<string, unknown>, ukazPise = false): string[] {
  const a = argumenti ?? {};
  const osnova = typeof a.mapa === "string" && path.isAbsolute(a.mapa) ? a.mapa : null;
  const k = (p: string) => [p, ...(osnova && !path.isAbsolute(p) ? [path.resolve(osnova, p)] : [])];
  const poti = Object.entries(a).filter(([kk, v]) => /^(?:pot|mapa|cilj|izvor|path|dir)$/i.test(kk) && typeof v === "string").flatMap(([, v]) => k(v as string));
  if (ukazPise && Array.isArray(a.ukaz)) {
    for (const x of a.ukaz.slice(1, 64)) {
      if (typeof x !== "string" || !x || x.length >= 1024) continue;
      // NALOGA-84: vrednost zastavice je lahko pot (--output=x, -ox): --ime=vrednost in kratka zastavica z vrednostjo zraven
      const v = !x.startsWith("-") ? x : /^--[^=]+=(.+)$/s.exec(x)?.[1] ?? /^-[^-](.+)$/s.exec(x)?.[1];
      if (v) poti.push(...k(v));
    }
  }
  return poti;
}
