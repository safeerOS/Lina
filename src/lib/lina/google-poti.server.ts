import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beriKljuc } from "./google-kljuc-storitve.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { potAdc } from "./prijava-google.server.ts";
import { resolveDataDir } from "./store.server.ts";

/** Lina lastna mapa za prijavo (CLOUDSDK_CONFIG) in za orodje gcloud; ob »pozabi« gre samo prva. Brez uvoza adc.server (krozni uvoz). */
export function mapaPrijave(root: string): string {
  return path.join(root, "google-prijava");
}
export function mapaOrodja(root: string): string {
  return path.join(root, "gcloud");
}

/** Trajna prijava (lastnik 26. 12. 2026): kljuc racuna storitve v isti mapi, da ga »pozabi« izbrise skupaj z obicajno prijavo. */
export const DATOTEKA_TRAJNE = "lina-service-account.json";
export function potTrajne(root: string): string {
  return path.join(mapaPrijave(root), DATOTEKA_TRAJNE);
}

export type NastavitevVertex = { project?: unknown; model?: unknown; location?: unknown };

/** Shranjene nastavitve Vertex: mozgani za klice (kljuci.json) in ponudnik asistentke (ponudniki.json). Brez kljucev. */
export function nastavitveVertex(root: string): NastavitevVertex[] {
  const beri = (ime: string): Record<string, unknown> | null => {
    try {
      return JSON.parse(readFileSync(path.join(root, ime), "utf8")) as Record<string, unknown> | null;
    } catch {
      return null;
    }
  };
  const klici = beri("kljuci.json");
  const ponudnik = (beri("ponudniki.json")?.ponudniki as { vertex?: NastavitevVertex } | undefined)?.vertex;
  return [klici?.provider === "vertex" ? (klici as NastavitevVertex) : null, ponudnik].filter((n): n is NastavitevVertex => typeof n?.project === "string" && n.project !== "");
}
export function shranjeniProjekti(root: string): string[] {
  return [...new Set(nastavitveVertex(root).map((n) => n.project as string))];
}

/** Linina obicajna prijava (ADC uporabnika), ce obstaja. */
export function adcUporabnika(root: string): string | null {
  const pot = potAdc(mapaPrijave(root));
  return existsSync(pot) ? pot : null;
}

/**
 * Pot do prijave Line, ce obstaja (za adc.server), sicer null. Trajna ima prednost, a samo za svoj projekt: v drugem projektu racun
 * storitve nima pravic, zato tam velja obicajna prijava.
 */
export function adcDatotekaLine(dir?: string): string | null {
  const root = resolveDataDir(dir);
  const trajna = beriKljuc(potTrajne(root));
  if (trajna && shranjeniProjekti(root).every((p) => p === trajna.projekt)) return potTrajne(root);
  return adcUporabnika(root);
}

/**
 * Privzeti ADC, ki ga brez lastne in prejete prijave uporabi izAdc (adc.server): iste poti kot google-auth-library
 * (GOOGLE_APPLICATION_CREDENTIALS, CLOUDSDK_CONFIG, sicer mapa gcloud uporabnika). Brez omrezja.
 */
export function privzetiAdcObstaja(): boolean {
  const izrecna = process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.google_application_credentials;
  if (izrecna) return existsSync(izrecna);
  const mapa =
    process.env.CLOUDSDK_CONFIG ||
    (jeWindows() ? process.env.APPDATA && path.join(process.env.APPDATA, "gcloud") : process.env.HOME && path.join(process.env.HOME, ".config", "gcloud"));
  return Boolean(mapa) && existsSync(path.join(mapa as string, "application_default_credentials.json"));
}
