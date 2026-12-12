/**
 * NALOGA-76: vrata pred vsakim dejanjem modela ali agenta z ucinkom. Dve preverbi v tem vrstnem redu:
 * 1. »Ustavi vse« (lastnik): dokler je stanje avtonomije ustavljeno (ali pokvarjeno - fail-closed), se ne zacne nobeno dejanje agenta,
 *    orkestratorja, Groka ali Kernela; tudi »Dovoli podobne« ne velja. Nadaljuj lahko samo lastnik (avtonomija.server.ts).
 * 2. Linina zaveza (zaveza.ts): zavrni / vprasaj / dovoli.
 * Vsaka zavrnitev in vsako prisilno vprasanje gre v revizijo (veriga SHA-256, revizija.jsonl), ki jo clovek vidi - brez vsebine dejanja.
 * Bralno stikalo iz avtonomija-stanje.server.ts (samo preberiStanje; meja v naloga-avtonomija-uvozi.test.ts).
 */
import { createHash } from "node:crypto";
import { readdir, readFile, readlink, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { preberiStanje } from "./avtonomija-stanje.server.ts";
import { datotekaPaketa } from "./viri-paketa.server.ts";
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

export type IzidVrat = PresojaDejanja & {
  ustavljeno: boolean;
  besedilo: string;
  /** NALOGA-92: velikost in neprazne vrstice obstojece datoteke pred prepisom (orkestrator ga zapise kot izhodisce naloge). */
  prepisStanje?: StanjePrepisa & { pot: string };
};

/** NALOGA-92: velikost (B), stevilo nepraznih vrstic in zgostitev datoteke. */
export type StanjePrepisa = { velikost: number; vrstic: number; sha256: string };

/** NALOGA-92: zapis cele datoteke (vsebina) ali zamenjava enega dela (stara -> nova, kot uredi_kodo zamenjaj). */
export type PrepisDatoteke = { pot: unknown; vsebina?: unknown; stara?: unknown; nova?: unknown };

export type MoznostiVrat = {
  /** Poti, v katere dejanje PISE (surove; vrata jih razresijo z realpath): datoteka varoval po razreseni poti = zavrni. */
  pisePoti?: readonly string[];
  /** Kernel je ukaz uvrstil kot branje (ime datoteke varoval v ukazu ni vprasanje). */
  bere?: boolean;
  /** Orodje zavezo preveri samo s popolnejso sliko (Kernel z razclenjenim ukazom): tu samo »Ustavi vse«. */
  samoUstavitev?: boolean;
  /** NALOGA-92: dejanje prepise obstojeco datoteko; gre skozi vrata prepisa (tudi pri samoUstavitev). */
  prepis?: PrepisDatoteke | null;
  /** NALOGA-92: poti, ki jih je ta naloga prebrala odrezano (stanje naloge); zapis cele datoteke iz njih je zavrnjen. */
  odrezanaBranja?: readonly string[];
  /** NALOGA-92: stanje datotek ob prvem prepisu v tej nalogi (postopno krajsanje se primerja z njim, ne samo s trenutno datoteko). */
  izhodiscaPrepisov?: Readonly<Record<string, StanjePrepisa>>;
  /** NALOGA-92: tabela izhodisc naloge je polna - prepis poti brez izhodisca je vprasanje (meja ne izklopi presoje). */
  izhodiscaPolna?: boolean;
};

/** NALOGA-92: oznake odreza, ki jih dodajo bralna orodja (preberi_datoteko, kernel_preberi, seznam_mape). */
export const OZNAKE_ODREZA: readonly string[] = Object.freeze(["[nadaljevanje: ponovi z od=", "[NI DOBESEDNO:", "[odrezano"]);
/** Vecje obstojece datoteke vrata ne preberejo za primerjavo vrstic (pomnilnik): prepis take datoteke je vedno vprasanje. */
const NAJVEC_BRANJA_PREPISA = 4 * 1024 * 1024;

/** 3412 -> »3.412« (kot jih pise lastnik; Intl sl-SI stirimestnih stevil ne loci). */
const st = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const nepraznaVrstice = (s: string) => s.split("\n").map((x) => x.replace(/\r$/, "")).filter((x) => x.trim() !== "");

/** Stevilo nepraznih vrstic `stara`, ki jih v `nova` ni (vecmnozica). */
function manjkajoce(stara: readonly string[], nova: readonly string[]): number {
  const ostanek = new Map<string, number>();
  for (const v of nova) ostanek.set(v, (ostanek.get(v) ?? 0) + 1);
  let manjka = 0;
  for (const v of stara) {
    const n = ostanek.get(v) ?? 0;
    if (n > 0) ostanek.set(v, n - 1);
    else manjka++;
  }
  return manjka;
}

/**
 * NALOGA-92: prepis obstojece datoteke. Zavrni (samo zapis cele datoteke): pot je naloga prebrala odrezano ali nova vsebina nosi oznako
 * odreza, ki je v datoteki ni (model je videl samo del). Vprasaj: (a) nova vsebina je za vec kot polovico krajsa (bajti) ali (b) vec kot
 * 20 % nepraznih vrstic datoteke v novi ni (vecmnozica) - oboje tudi glede na izhodisce naloge (vsebina izhodisca iz kopije pred prepisom,
 * zato postopna zamenjava ne obide presoje). Pot: »..« = vprasanje (Kernel razresi povezave pred »..«), sicer realpath(nadmape) + ime;
 * napaka stat razen ENOENT = vprasanje. Nova datoteka: izid null (to presodi orodje).
 */
export async function presodiPrepis(
  root: string,
  prepis: PrepisDatoteke,
  odrezana: readonly string[] = [],
  izhodisca: Readonly<Record<string, StanjePrepisa>> = {},
  polna = false,
): Promise<{ izid: IzidVrat | null; stanje?: StanjePrepisa & { pot: string } }> {
  const vprasaj = (razlogi: string[], besedilo: string): IzidVrat => ({ odlocitev: "vprasaj", pravilo: "a", razlogi, ustavljeno: false, besedilo });
  const zamenjava = typeof prepis.stara === "string";
  if (typeof prepis.pot !== "string" || !path.isAbsolute(prepis.pot) || (zamenjava ? typeof prepis.nova !== "string" : typeof prepis.vsebina !== "string")) return { izid: null };
  const { kanonicnaPot, preberiKopijo } = await import("./kopije-prepisov.server.ts");
  const pot = await kanonicnaPot(prepis.pot);
  if (!pot) return { izid: vprasaj(["prepis-ni-preverjen"], `Pot ${prepis.pot.slice(0, 300)} vsebuje »..«; Lina je ne more zanesljivo primerjati - ali res zapišem?`) };
  let s;
  try {
    s = await stat(pot);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return { izid: null };
    return { izid: vprasaj(["prepis-ni-preverjen"], `Datoteke ${pot} ni bilo mogoče preveriti - ali res prepišem?`) };
  }
  if (!s.isFile()) return { izid: null };
  const zavrnitev: IzidVrat = {
    odlocitev: "zavrni", pravilo: "a", razlogi: ["prepis-iz-odrezanega"], ustavljeno: false,
    besedilo: `Datoteka ${pot} je bila prebrana odrezano (videl si samo del), zato je ne zapisem celotne iz prebranega - izgubil bi ostalo. Za nove vrstice uporabi dodaj_na_konec, za spremembo dela uredi_kodo (vrsta zamenjaj).`,
  };
  // zamenjava enega dela je priporocena pot za odrezano prebrano datoteko: (c) zanjo ne velja
  if (!zamenjava && odrezana.includes(pot)) return { izid: zavrnitev };
  if (s.size > NAJVEC_BRANJA_PREPISA) {
    const novaB = zamenjava ? null : Buffer.byteLength(prepis.vsebina as string, "utf8");
    return { izid: vprasaj(["prepis-prevelik"], `Datoteka ${pot} ima ${st(s.size)} B (prevelika za primerjavo)${novaB === null ? "" : `, nova vsebina ${st(novaB)} B`} - ali res prepišem?`) };
  }
  const surovo = await readFile(pot);
  const stara = surovo.toString("utf8");
  let vsebina: string;
  if (zamenjava) {
    const del = prepis.stara as string;
    if (!del || stara.split(del).length !== 2) return { izid: null }; // ni najden ali veckraten: orodje zavrne
    vsebina = stara.replace(del, () => prepis.nova as string);
  } else {
    vsebina = prepis.vsebina as string;
    if (OZNAKE_ODREZA.some((o) => vsebina.includes(o) && !stara.includes(o))) return { izid: zavrnitev };
  }
  const sv = nepraznaVrstice(stara);
  const nv = nepraznaVrstice(vsebina);
  const stanje = { pot, velikost: s.size, vrstic: sv.length, sha256: createHash("sha256").update(surovo).digest("hex") };
  const b = izhodisca[pot];
  if (!b && polna) return { izid: vprasaj(["prepis-brez-izhodisca"], `Datoteka ${pot} ima ${st(sv.length)} vrstic (${st(s.size)} B), nova vsebina ${st(nv.length)} vrstic - ali res prepišem?`), stanje };
  const novaB = Buffer.byteLength(vsebina, "utf8");
  let manjka = manjkajoce(sv, nv);
  let manjkaIzh = 0;
  let izhVrstic = 0;
  if (b && b.sha256 !== stanje.sha256) {
    // vsebina izhodisca: kopija pred prvim prepisom te naloge (zgostitev preverjena); brez nje samo stevila
    const k = await preberiKopijo(root, pot, b.sha256);
    if (k) {
      const bv = nepraznaVrstice(k.toString("utf8"));
      izhVrstic = bv.length;
      manjkaIzh = manjkajoce(bv, nv);
    }
  }
  const refB = Math.max(s.size, b?.velikost ?? 0);
  const refV = Math.max(sv.length, b?.vrstic ?? 0);
  const razlogi = [
    ...(novaB * 2 < refB ? ["prepis-skrajsa"] : []),
    ...(manjka * 5 > sv.length || nv.length * 5 < refV * 4 || (izhVrstic > 0 && manjkaIzh * 5 > izhVrstic) ? ["prepis-izgubi-vrstice"] : []),
  ];
  if (!razlogi.length) return { izid: null, stanje };
  if (manjkaIzh > manjka) manjka = manjkaIzh;
  const prej = b && b.sha256 !== stanje.sha256 ? ` (na začetku naloge ${st(b.vrstic)} vrstic, ${st(b.velikost)} B)` : "";
  return {
    izid: vprasaj(razlogi, `Datoteka ${pot} ima ${st(sv.length)} vrstic (${st(s.size)} B)${prej}, nova vsebina ${st(nv.length)} vrstic (${st(novaB)} B)${manjka ? `; ${st(manjka)} ${prej ? "vrstic z začetka naloge" : "obstoječih vrstic"} v novi ni` : ""} - ali res prepišem? Prejšnja različica se shrani (Povrni prejšnjo različico).`),
    stanje,
  };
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
      // NALOGA-99: pred vrati prepisa se poti zapisa (datoteka varoval, trda povezava nanjo) - zavrnitev prehiti vprasanje prepisa;
      // besedilo (vzorce) presodi orodje samo, zato tu brez opisa in vsebine, in vprasanje poti (trda povezava) ostane orodju
      const p = m.prepis ? await presodiSPotmi(root, "", "", { pisePoti: m.pisePoti }) : null;
      izid = p?.odlocitev === "zavrni" ? { ...p, ustavljeno: false, besedilo: besediloPresoje(p) } : { odlocitev: "dovoli", pravilo: null, razlogi: [], ustavljeno: false, besedilo: "" };
    } else {
      const p = await presodiSPotmi(root, opis, vsebina, m);
      izid = { ...p, ustavljeno: false, besedilo: p.odlocitev === "dovoli" ? "" : besediloPresoje(p) };
    }
  } catch {
    izid = { odlocitev: "zavrni", pravilo: null, razlogi: ["napaka-presoje"], ustavljeno: false, besedilo: "Linina zaveza: presoja ni uspela, dejanje ni izvedeno." };
  }
  // NALOGA-92: vrata prepisa (tudi za orodja, ki zavezo preverijo sama); napaka branja obstojece datoteke = vprasanje
  if (!izid.ustavljeno && izid.odlocitev !== "zavrni" && m.prepis) {
    const r = await presodiPrepis(root, m.prepis, m.odrezanaBranja, m.izhodiscaPrepisov, m.izhodiscaPolna === true).catch(() => ({ izid: { odlocitev: "vprasaj", pravilo: "a", razlogi: ["prepis-ni-preverjen"], ustavljeno: false, besedilo: "Obstoječe datoteke ni bilo mogoče primerjati z novo vsebino - ali res prepišem?" } as IzidVrat }));
    const pp = r.izid;
    if (pp?.odlocitev === "zavrni" || (pp && izid.odlocitev === "dovoli")) izid = pp;
    else if (pp) izid = { ...izid, razlogi: [...pp.razlogi, ...izid.razlogi], besedilo: `${pp.besedilo} ${izid.besedilo}` };
    if ("stanje" in r && r.stanje) izid = { ...izid, prepisStanje: r.stanje };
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

/**
 * Zaveza s potmi zapisa (brez »Ustavi vse« in brez revizije): isto, kot odloci vrataDejanja. Za orodje, ki mora PRED vprasanjem lastnika
 * vedeti, ali bo vrata vprasala (Kernel `potrditevZa`) - sicer vprasanje poti (trda povezava, prevec poti) nikoli ne pride do lastnika.
 */
export async function presodiSPotmi(root: string, opis: string, vsebina = "", m: Pick<MoznostiVrat, "pisePoti" | "bere"> = {}): Promise<PresojaDejanja> {
  // simbolna povezava (x -> avtonomija.json), mapa-povezava, //, ./, ..: odloca razresena pot
  // NALOGA-84: vse poti (ukaz ima najvec 64 argumentov, vsak do dve poti); vec = vprasanje, nikoli tiho odrezano
  const surove = (m.pisePoti ?? []).filter((x) => typeof x === "string");
  // N-01 (pregled 12. 12.): tudi ob preveliko poteh se razresi prvih NAJVEC_POTI neprazno (povezava na varovala ostane zavrnitev, ne vprasanje)
  const zaRazresitev = surove.filter((x) => x).slice(0, NAJVEC_POTI);
  const razresene = await razresiPoti(zaRazresitev);
  // trda povezava na datoteko varoval: realpath je ne razkrije, istovetnost (naprava, inode) jo
  const trde = await trdePovezave(root, razresene);
  const pisePoti = [...surove, ...razresene, ...trde.varovala];
  const korenPodatkov = [root, ...(await realpath(root).then((r) => [r], () => []))];
  const p0 = presodiDejanje(opis, vsebina, { pisePoti, bere: m.bere === true, korenPodatkov });
  return p0.odlocitev === "zavrni" ? p0
    : surove.length > NAJVEC_POTI ? { odlocitev: "vprasaj", pravilo: "a", razlogi: [...p0.razlogi, "prevec-poti"] }
    : trde.neznane ? { odlocitev: "vprasaj", pravilo: "a", razlogi: [...p0.razlogi, "trda-povezava"] }
    : p0;
}

/** Najvec poti, ki jih vrata presodijo (64 argumentov ukaza x 2 + kljuci); vec = vprasanje. */
const NAJVEC_POTI = 160;

/** Absolutne poti -> realpath poti in (za datoteko, ki se ne obstaja) realpath njene mape + ime. Neobstojeca pot: razresen najblizji obstojeci prednik + preostanek. */
export async function razresiPoti(poti: readonly string[]): Promise<string[]> {
  const izid: string[] = [];
  for (const p of poti) {
    if (typeof p !== "string" || !path.isAbsolute(p)) continue;
    const cela = await realpath(p).catch(() => null);
    if (cela) izid.push(cela);
    else {
      // pot, ki se ne obstaja: razresi najblizjega obstojecega prednika (povezava v neobstojeco podmapo ne sme ostati nevidna, pregled 11. 12., V-1)
      // brez path.resolve: »povezava/..« mora razresiti jedro (realpath), ne besedilo
      let tren = p;
      const ostanek: string[] = [];
      let skoki = 0;
      for (;;) {
        const mapa = await realpath(tren).catch(() => null);
        if (mapa) {
          izid.push(path.join(mapa, ...ostanek.reverse()));
          break;
        }
        // viseca povezava (cilj se ne obstaja): sledi ji, sicer bi pot ostala ime povezave (pregled 12. 12., N-02)
        const cilj = skoki < 40 ? await readlink(tren).catch(() => null) : null;
        if (cilj !== null) {
          skoki++;
          tren = path.resolve(path.dirname(tren), cilj);
          continue;
        }
        const nad = path.dirname(tren);
        if (nad === tren) break;
        ostanek.push(path.basename(tren));
        tren = nad;
      }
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
  // V-13 (pregled 11. 12.): v zgrajenem paketu so skripte varoval v mapi virov namestitve, ne ob izvoru
  const mapaSkript = path.resolve(MAPA_VAROVAL, "../../../scripts");
  const namescena = path.dirname(datotekaPaketa("lina-kernel.py", path.join(mapaSkript, "lina-kernel.py")));
  for (const [mapa, pred] of [[MAPA_VAROVAL, "src/lib/lina"], [mapaSkript, "scripts"], [namescena, "scripts"], ["/opt/Lina/resources/lina", "scripts"]] as const) {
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
      if (typeof x !== "string" || !x) continue;
      // V-2 (pregled 11. 12.): predolg argument (nad PATH_MAX) ali preveliko argumentov se ne preskoci tiho: izzove vprasanje (prevec poti)
      if (x.length > 4096) { poti.push(...Array<string>(NAJVEC_POTI + 1).fill("")); continue; }
      // NALOGA-84: vrednost zastavice je lahko pot (--output=x, -ox): --ime=vrednost in kratka zastavica z vrednostjo zraven
      const v0 = !x.startsWith("-") ? x : /^--[^=]+=(.+)$/s.exec(x)?.[1] ?? /^-[^-](.+)$/s.exec(x)?.[1];
      const v = v0?.startsWith("=") ? v0.slice(1) : v0; // -o=/pot
      if (v) poti.push(...k(v));
      // oblika ime=/pot (npr. of=/pot/do/varoval): tudi vrednost za = je lahko pot
      const ob = x.startsWith("-") ? null : /^[^=/]+=(.+)$/s.exec(x)?.[1];
      if (ob) poti.push(...k(ob));
    }
    if (a.ukaz.length > 64) poti.push(...Array<string>(NAJVEC_POTI + 1).fill(""));
  }
  return poti;
}
