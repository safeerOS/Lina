/**
 * NALOGA-76: vrata pred vsakim dejanjem modela ali agenta z ucinkom. Dve preverbi v tem vrstnem redu:
 * 1. »Ustavi vse« (lastnik): dokler je stanje avtonomije ustavljeno (ali pokvarjeno - fail-closed), se ne zacne nobeno dejanje agenta,
 *    orkestratorja, Groka ali Kernela; tudi »Dovoli podobne« ne velja. Nadaljuj lahko samo lastnik (avtonomija.server.ts).
 * 2. Linina zaveza (zaveza.ts): zavrni / vprasaj / dovoli.
 * Vsaka zavrnitev in vsako prisilno vprasanje gre v revizijo (veriga SHA-256, revizija.jsonl), ki jo clovek vidi - brez vsebine dejanja.
 * Bralno stikalo iz avtonomija-stanje.server.ts (samo preberiStanje; meja v naloga-avtonomija-uvozi.test.ts).
 */
import { realpath } from "node:fs/promises";
import path from "node:path";
import { preberiStanje } from "./avtonomija-stanje.server.ts";
import { zapisiRevizijo } from "./revizija.server.ts";
import { besediloPresoje, presodiDejanje, type PresojaDejanja } from "./zaveza.ts";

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
};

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
      const surove = (m.pisePoti ?? []).filter((x) => typeof x === "string").slice(0, 32);
      const pisePoti = [...surove, ...(await razresiPoti(surove))];
      const korenPodatkov = [root, ...(await realpath(root).then((r) => [r], () => []))];
      const p = presodiDejanje(opis, vsebina, { pisePoti, bere: m.bere === true, korenPodatkov });
      izid = { ...p, ustavljeno: false, besedilo: p.odlocitev === "dovoli" ? "" : besediloPresoje(p) };
    }
  } catch {
    izid = { odlocitev: "zavrni", pravilo: null, razlogi: ["napaka-presoje"], ustavljeno: false, besedilo: "Linina zaveza: presoja ni uspela, dejanje ni izvedeno." };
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

/** Absolutne poti -> realpath poti in (za datoteko, ki se ne obstaja) realpath njene mape + ime. Neobstojeca mapa: nic. */
export async function razresiPoti(poti: readonly string[]): Promise<string[]> {
  const izid: string[] = [];
  for (const p of poti.slice(0, 8)) {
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

/**
 * Poti, v katere orodje pise: kljuci pot, mapa, cilj, izvor (relativne glede na `mapa`, ce je absolutna) in - za ukaz, ki ni branje -
 * vsak argument ukaza, ki ni zastavica (relativno glede na `mapa`). Surove in absolutne; razresi jih vrataDejanja.
 */
export function potiIzArgumentov(argumenti: Record<string, unknown>, ukazPise = false): string[] {
  const a = argumenti ?? {};
  const osnova = typeof a.mapa === "string" && path.isAbsolute(a.mapa) ? a.mapa : null;
  const k = (p: string) => [p, ...(osnova && !path.isAbsolute(p) ? [path.resolve(osnova, p)] : [])];
  const poti = Object.entries(a).filter(([kk, v]) => /^(?:pot|mapa|cilj|izvor|path|dir)$/i.test(kk) && typeof v === "string").flatMap(([, v]) => k(v as string));
  if (ukazPise && Array.isArray(a.ukaz)) for (const x of a.ukaz.slice(1, 64)) if (typeof x === "string" && x && !x.startsWith("-") && x.length < 1024) poti.push(...k(x));
  return poti;
}
