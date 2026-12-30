/**
 * Lina 0.2.44 S1 (lastnik 14. 12. 2026): uporabnik Googla ne uporablja (brez prijave) in Lina dela prek svetovalca ali drugih možganov:
 * to ni napaka. Odlocitev je shranjena (google-ne-uporabljam.json): Vertex je izven verige klica in izven stevila »Ponudnik ne deluje«,
 * povezava Google je »ni v uporabi«. Samo lastnik jo nastavi; model je ne more.
 */
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const DATOTEKA_GOOGLE_NE_UPORABLJAM = "google-ne-uporabljam.json";

export async function googleNeUporabljam(dir?: string): Promise<boolean> {
  const z = await readJsonFile<{ ne?: unknown }>(resolveDataDir(dir), DATOTEKA_GOOGLE_NE_UPORABLJAM).catch(() => null);
  return z?.ne === true;
}

export async function nastaviGoogleNeUporabljam(ne: unknown, token: string | null, dir?: string): Promise<{ ne: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const v = ne === true;
  await writeJson(root, DATOTEKA_GOOGLE_NE_UPORABLJAM, { ne: v });
  // zastavica odloca, ali velja prijava, prejeta s telefona (prejetaPrijavaVertex): zeton prejsnje odlocitve ne sme ostati v pomnilniku
  (await import("./adc.server.ts")).pozabiZeton();
  return { ne: v };
}
