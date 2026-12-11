import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

const DATOTEKA = "preverjeni-klici.json";
export type ShranjeniKlici = { sidi: string[]; ogled: string | null };

/**
 * Pregledani klici na strežniku (lastnik 11. 12. 2026: po namestitvi so bili spet vsi nepregledani): brskalniški spomin je vezan
 * na vrata strežnika. Brez podatka samo bere; s podatkom shrani (zadnje stanje vmesnika velja, ker se prej prebere).
 */
export async function preverjeniKlici(token: string | null, novo?: unknown, dir?: string): Promise<ShranjeniKlici | null> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (novo === undefined) return readJsonFile<ShranjeniKlici>(root, DATOTEKA).catch(() => null);
  const n = novo as { sidi?: unknown; ogled?: unknown };
  const zapis: ShranjeniKlici = {
    sidi: Array.isArray(n?.sidi) ? n.sidi.filter((x): x is string => typeof x === "string" && x.length < 100).slice(-5000) : [],
    ogled: typeof n?.ogled === "string" && n.ogled.length < 40 ? n.ogled : null,
  };
  await writeJson(root, DATOTEKA, zapis);
  return zapis;
}
