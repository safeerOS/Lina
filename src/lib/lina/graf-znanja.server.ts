/**
 * Lokalna atomska shramba grafa znanja (graf-znanja.json v podatkovni mapi uporabnika).
 * Strogo samo za asistentko (nikoli dostopno tajnici / klicem).
 */
import { readJsonFile, writeJson } from "./store.server.ts";
import {
  PRAZEN_GRAF_ZNANJA,
  izluciOznakeZnanja,
  posodobiGraf,
  zgradiOdsekGrafaZnanja,
  type GrafZnanja,
  type PredlogZnanja,
} from "./graf-znanja.ts";

export const GRAF_ZNANJA_DATOTEKA = "graf-znanja.json";

export async function naloziGrafZnanja(root: string): Promise<GrafZnanja> {
  const surovo = await readJsonFile<Partial<GrafZnanja>>(root, GRAF_ZNANJA_DATOTEKA);
  if (!surovo || !Array.isArray(surovo.trditve)) return { ...PRAZEN_GRAF_ZNANJA, trditve: [] };
  return {
    razlicica: 1,
    trditve: surovo.trditve.filter(
      (t) => t && typeof t.id === "string" && typeof t.tema === "string" && typeof t.trditev === "string" && Array.isArray(t.predpostavke),
    ),
  };
}

export async function shraniGrafZnanja(root: string, graf: GrafZnanja): Promise<void> {
  await writeJson(root, GRAF_ZNANJA_DATOTEKA, graf);
}

/** Zgradi odsek grafa znanja in 4-faznega učnega navodila za pogovor asistentke. */
export async function odsekGrafaZnanja(root: string, vprasanje: string, jezik: "sl" | "en" = "sl"): Promise<string> {
  try {
    const graf = await naloziGrafZnanja(root);
    return zgradiOdsekGrafaZnanja(graf, vprasanje, jezik);
  } catch {
    return "";
  }
}

/**
 * Izlušči in odstrani oznake [[znanje: ...]] iz odgovora Line.
 * Če je dovoliZapis === true (brez nezaupanih priponk/dokumentov v oknu), trditve atomsko shrani v graf-znanja.json.
 */
export async function obdelajOznakeZnanja(root: string, odgovor: string, dovoliZapis: boolean, zdaj: Date = new Date()): Promise<string> {
  const { cisto, predlogi } = izluciOznakeZnanja(odgovor);
  if (dovoliZapis && predlogi.length > 0) {
    try {
      await zapisiPredlogeZnanja(root, predlogi, zdaj.toISOString());
    } catch {
      /* napaka shranjevanja grafa ne sme blokirati odgovora */
    }
  }
  return cisto;
}

export async function zapisiPredlogeZnanja(root: string, predlogi: PredlogZnanja[], zdajIso: string): Promise<GrafZnanja> {
  let graf = await naloziGrafZnanja(root);
  for (const p of predlogi) graf = posodobiGraf(graf, p, zdajIso);
  await shraniGrafZnanja(root, graf);
  return graf;
}
