/**
 * Lokalna atomska shramba grafa znanja (graf-znanja.json v podatkovni mapi uporabnika).
 * Strogo samo za asistentko (nikoli dostopno tajnici / klicem).
 * »Kaj vem o tebi« (16. 12. 2026): vsaka trditev je vidna, popravljiva in izbrisljiva; stikalo ustavi zapis in rabo v pogovoru.
 * Vse spremembe gredo zaporedno (en bralec-pisec naenkrat), sprememba uporabnika poveca rod: odgovor, zacet prej, ne zapise nazaj.
 */
import { readJsonFile, writeJson } from "./store.server.ts";
import { jeSkrivnost } from "./spomin.ts";
import {
  NAJVEC_TRDITEV,
  PRAZEN_GRAF_ZNANJA,
  izluciOznakeZnanja,
  ocistiPolje,
  posodobiGraf,
  zgradiOdsekGrafaZnanja,
  type GrafZnanja,
  type PredlogZnanja,
  type StatusZnanja,
  type TrditevZnanja,
} from "./graf-znanja.ts";

export const GRAF_ZNANJA_DATOTEKA = "graf-znanja.json";
const STANJA: readonly StatusZnanja[] = ["razumljeno", "v_teku", "zmeda"];

export type GrafZnanjaPogled = { vklopljen: boolean; trditve: TrditevZnanja[]; najvec: number };

let rodGrafa = 0;
/** Rod se poveca ob vsaki spremembi uporabnika (popravek, izbris, pozaba, stikalo). */
export function trenutniRodGrafa(): number {
  return rodGrafa;
}

let vrsta: Promise<unknown> = Promise.resolve();
function zaporedno<T>(f: () => Promise<T>): Promise<T> {
  const p = vrsta.then(f, f);
  vrsta = p.catch(() => undefined);
  return p;
}

export async function naloziGrafZnanja(root: string): Promise<GrafZnanja> {
  const surovo = await readJsonFile<Partial<GrafZnanja>>(root, GRAF_ZNANJA_DATOTEKA);
  const izklopljeno = surovo?.izklopljeno === true ? { izklopljeno: true as const } : {};
  if (!surovo || !Array.isArray(surovo.trditve)) return { ...PRAZEN_GRAF_ZNANJA, trditve: [], ...izklopljeno };
  return {
    razlicica: 1,
    trditve: surovo.trditve.filter(
      (t) => t && typeof t.id === "string" && typeof t.tema === "string" && typeof t.trditev === "string" && Array.isArray(t.predpostavke),
    ),
    ...izklopljeno,
  };
}

export async function shraniGrafZnanja(root: string, graf: GrafZnanja): Promise<void> {
  await writeJson(root, GRAF_ZNANJA_DATOTEKA, graf);
}

function pogled(graf: GrafZnanja): GrafZnanjaPogled {
  const trditve = [...graf.trditve].sort((a, b) => b.posodobljeno.localeCompare(a.posodobljeno));
  return { vklopljen: graf.izklopljeno !== true, trditve, najvec: NAJVEC_TRDITEV };
}

/**
 * Zgradi odsek grafa znanja in 4-faznega učnega navodila za pogovor asistentke. Izklopljen graf ne gre v pogovor.
 * samoNavadno: za oblak, kadar zasebno tja ne sme - brez trditev, ki niso dokazano iz navadnega obrata.
 */
export async function odsekGrafaZnanja(root: string, vprasanje: string, jezik: "sl" | "en" = "sl", samoNavadno = false): Promise<string> {
  try {
    const cel = await naloziGrafZnanja(root);
    const graf = samoNavadno ? { ...cel, trditve: cel.trditve.filter((t) => t.navadna === true) } : cel;
    return zgradiOdsekGrafaZnanja(graf.izklopljeno ? PRAZEN_GRAF_ZNANJA : graf, vprasanje, jezik);
  } catch {
    return "";
  }
}

/**
 * Izlušči in odstrani oznake [[znanje: ...]] iz odgovora Line.
 * Če je dovoliZapis === true (brez nezaupanih priponk/dokumentov v oknu), trditve atomsko shrani v graf-znanja.json;
 * rod (iz trenutniRodGrafa ob zacetku odgovora) prepreci zapis, ce je uporabnik medtem graf spremenil.
 */
export async function obdelajOznakeZnanja(root: string, odgovor: string, dovoliZapis: boolean, zdaj: Date = new Date(), rod?: number, navadno = false): Promise<string> {
  const { cisto, predlogi } = izluciOznakeZnanja(odgovor);
  if (dovoliZapis && predlogi.length > 0) {
    try {
      await zapisiPredlogeZnanja(root, predlogi, zdaj.toISOString(), rod, navadno);
    } catch {
      /* napaka shranjevanja grafa ne sme blokirati odgovora */
    }
  }
  return cisto;
}

export function zapisiPredlogeZnanja(root: string, predlogi: PredlogZnanja[], zdajIso: string, rod?: number, navadno = false): Promise<GrafZnanja> {
  return zaporedno(async () => {
    let graf = await naloziGrafZnanja(root);
    if (graf.izklopljeno || (rod !== undefined && rod !== rodGrafa)) return graf;
    for (const p of predlogi) graf = posodobiGraf(graf, p, zdajIso, navadno);
    await shraniGrafZnanja(root, graf);
    return graf;
  });
}

function spremeni(root: string, f: (graf: GrafZnanja) => GrafZnanja): Promise<GrafZnanjaPogled> {
  return zaporedno(async () => {
    const graf = f(await naloziGrafZnanja(root));
    rodGrafa++;
    await shraniGrafZnanja(root, graf);
    return pogled(graf);
  });
}

export async function pregledGrafaZnanja(root: string): Promise<GrafZnanjaPogled> {
  return pogled(await naloziGrafZnanja(root));
}

export function izbrisiTrditevZnanja(root: string, id: unknown): Promise<GrafZnanjaPogled> {
  return spremeni(root, (graf) => {
    const trditve = graf.trditve.filter((t) => t.id !== id);
    if (trditve.length === graf.trditve.length) throw new Error("Te trditve ni več.");
    return { ...graf, trditve };
  });
}

export function urediTrditevZnanja(root: string, id: unknown, vnos: { trditev?: unknown; status?: unknown }): Promise<GrafZnanjaPogled> {
  return spremeni(root, (graf) => {
    const t = graf.trditve.find((x) => x.id === id);
    if (!t) throw new Error("Te trditve ni več.");
    const nova = { ...t };
    if (vnos.status !== undefined) {
      if (!STANJA.includes(vnos.status as StatusZnanja)) throw new Error("Neveljavno stanje.");
      nova.status = vnos.status as StatusZnanja;
    }
    if (vnos.trditev !== undefined) {
      const besedilo = typeof vnos.trditev === "string" ? ocistiPolje(vnos.trditev, 240) : "";
      if (!besedilo) throw new Error("Trditev je prazna.");
      // trditev gre v navodilo modelu: skrivnosti (kljuci, gesla, kartice) ne sodijo vanjo
      if (jeSkrivnost(besedilo)) throw new Error("Trditev je videti kot skrivnost (ključ, geslo, številka kartice) in ni shranjena.");
      nova.trditev = besedilo;
    }
    nova.posodobljeno = new Date().toISOString();
    return { ...graf, trditve: graf.trditve.map((x) => (x.id === t.id ? nova : x)) };
  });
}

/** Izbrise vse trditve; stikalo ostane, kakrsno je. */
export function pozabiGrafZnanja(root: string): Promise<GrafZnanjaPogled> {
  return spremeni(root, (graf) => ({ ...graf, trditve: [] }));
}

export function nastaviGrafZnanja(root: string, vklopljen: unknown): Promise<GrafZnanjaPogled> {
  return spremeni(root, (graf) => {
    const { izklopljeno: _, ...brez } = graf;
    return vklopljen === true ? brez : { ...brez, izklopljeno: true };
  });
}
