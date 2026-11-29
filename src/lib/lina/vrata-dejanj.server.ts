/**
 * NALOGA-76: vrata pred vsakim dejanjem modela ali agenta z ucinkom. Dve preverbi v tem vrstnem redu:
 * 1. »Ustavi vse« (lastnik): dokler je stanje avtonomije ustavljeno (ali pokvarjeno - fail-closed), se ne zacne nobeno dejanje agenta,
 *    orkestratorja, Groka ali Kernela; tudi »Dovoli podobne« ne velja. Nadaljuj lahko samo lastnik (avtonomija.server.ts).
 * 2. Linina zaveza (zaveza.ts): zavrni / vprasaj / dovoli.
 * Vsaka zavrnitev in vsako prisilno vprasanje gre v revizijo (veriga SHA-256, revizija.jsonl), ki jo clovek vidi - brez vsebine dejanja.
 * Bralno stikalo iz avtonomija-stanje.server.ts (samo preberiStanje; meja v naloga-avtonomija-uvozi.test.ts).
 */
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

/**
 * Presoja enega dejanja. `opis` = kar bo izvedeno (ime, ukaz, poti, naslov), `vsebina` = besedilo ali datoteka, ki jo dejanje zapise.
 * Ne vrze: napaka v presoji je zavrnitev (fail-closed).
 */
export async function vrataDejanja(root: string, vhod: VhodDejanja, opis: string, vsebina = ""): Promise<IzidVrat> {
  let izid: IzidVrat;
  try {
    if (await ustavljenoVse(root)) {
      izid = { odlocitev: "zavrni", pravilo: "a", razlogi: ["ustavi-vse"], ustavljeno: true, besedilo: "Lastnik je ustavil vse (»Ustavi vse«): dejanje ni izvedeno." };
    } else {
      const p = presodiDejanje(opis, vsebina);
      izid = { ...p, ustavljeno: false, besedilo: p.odlocitev === "dovoli" ? "" : besediloPresoje(p) };
    }
  } catch {
    izid = { odlocitev: "zavrni", pravilo: null, razlogi: ["napaka-presoje"], ustavljeno: false, besedilo: "Linina zaveza: presoja ni uspela, dejanje ni izvedeno." };
  }
  if (izid.odlocitev !== "dovoli") {
    // e: preglednost - samo vhod, odlocitev, pravilo in imena vzorcev (nikoli vsebina dejanja)
    await zapisiRevizijo(root, {
      vrsta: "zaveza",
      opis: `${vhod}: ${izid.odlocitev} (${izid.razlogi.join(",")})`.slice(0, 300),
      podatki: { vhod, odlocitev: izid.odlocitev, pravilo: izid.pravilo ?? "", razlogi: izid.razlogi.join(",").slice(0, 200) },
    }).catch(() => undefined);
  }
  return izid;
}

/** Napaka za vhode, ki ob zavrnitvi vrzejo (sporocilo je za lastnika). */
export class ZavezaZavrnitev extends Error {
  readonly izid: IzidVrat;
  constructor(izid: IzidVrat) {
    super(izid.besedilo);
    this.name = "ZavezaZavrnitev";
    this.izid = izid;
  }
}

/** vrataDejanja, ki ob »zavrni« vrze ZavezaZavrnitev; vrne izid (»vprasaj« mora klicatelj spostovati sam: brez samodejne odobritve). */
export async function zahtevajVrata(root: string, vhod: VhodDejanja, opis: string, vsebina = ""): Promise<IzidVrat> {
  const izid = await vrataDejanja(root, vhod, opis, vsebina);
  if (izid.odlocitev === "zavrni") throw new ZavezaZavrnitev(izid);
  return izid;
}
