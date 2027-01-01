/**
 * Stikalo »Linin glas s prijavo Google s telefona« (lastnik 1. 1. 2027: »da, z izrecnim stikalom«). Glas in mozgani sta locena sistema:
 * lastnik lahko za klice izbere npr. NVIDIA, glas pa dela s prijavo Google, prejeto s telefona. Privzeto izklopljeno; samo lastnik, model
 * ga ne more. Vklop velja SAMO za glas: mozganom Vertex prijave s telefona brez izbire Vertexa ne da (prejetaPrijavaVertex ostane, B9).
 */
import { pozabiZeton, prijavaGlasuPotekla } from "./adc.server.ts";
import { requireOwner } from "./auth.server.ts";
import { adcDatotekaLine } from "./google-poti.server.ts";
import { zdravjePrijave } from "./google-prijava-stanje.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const DATOTEKA_GLAS_S_TELEFONA = "glas-s-telefona.json";

/** lastna = racunalnik ima svojo prijavo (ta ima prednost); ni_prijave = telefon je se ni poslal; potekla = obnovi se na telefonu. */
export type StanjeGlasaSTelefona = { da: boolean; stanje: "izklopljeno" | "google_izklopljen" | "lastna" | "ni_prijave" | "potekla" | "pripravljeno" };

export async function glasSTelefona(dir?: string): Promise<boolean> {
  const z = await readJsonFile<{ da?: unknown }>(resolveDataDir(dir), DATOTEKA_GLAS_S_TELEFONA).catch(() => null);
  return z?.da === true;
}

export async function stanjeGlasaSTelefona(token: string | null, dir?: string): Promise<StanjeGlasaSTelefona> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!(await glasSTelefona(root))) return { da: false, stanje: "izklopljeno" };
  if (await (await import("./google-ne-uporabljam.server.ts")).googleNeUporabljam(root)) return { da: true, stanje: "google_izklopljen" };
  if (adcDatotekaLine(root) !== null) return { da: true, stanje: "lastna" };
  const { prejetaPrijavaVertex, prijavaSamoZaGlas } = await import("./keys.server.ts");
  const samoGlas = await prijavaSamoZaGlas(root).catch(() => null);
  if (samoGlas) return { da: true, stanje: prijavaGlasuPotekla(samoGlas) ? "potekla" : "pripravljeno" };
  // Vertex je izbran: prejeto prijavo uporabljajo ze klici, glas z njo dela po isti poti
  const skupna = await prejetaPrijavaVertex(root).catch(() => null);
  return { da: true, stanje: !skupna ? "ni_prijave" : zdravjePrijave() === "potekla" ? "potekla" : "pripravljeno" };
}

export async function nastaviGlasSTelefona(da: unknown, token: string | null, dir?: string): Promise<StanjeGlasaSTelefona> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  await writeJson(root, DATOTEKA_GLAS_S_TELEFONA, { da: da === true });
  // zeton prejsnje odlocitve ne sme ostati v pomnilniku
  pozabiZeton();
  return stanjeGlasaSTelefona(token, root);
}
