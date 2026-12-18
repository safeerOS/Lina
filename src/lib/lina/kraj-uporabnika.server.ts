/**
 * Kraj uporabnika (lastnik 18. 12. 2026: »Privzeti bi moral biti kraj uporabnika«). Lina ga uporabi, ko v vprasanju kraja ni
 * (vreme, kolesa, sonce, kraj). Vrstni red: kraj, ki ga uporabnik vpise v nastavitve, nato priblizek iz casovnega pasu sistema.
 * GPS telefona se ni vgrajen. Kraj ostane v mapi podatkov Line; navzven gre samo kot poizvedba vira (kot rocno vpisan kraj).
 */
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const DATOTEKA_KRAJA = "kraj-uporabnika.json";
export type KrajUporabnika = { kraj: string; vir: "nastavitev" | "sistem" };

export function cistKraj(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s.length >= 2 && s.length <= 120 && !/[\p{Cc}\p{Cf}<>]/u.test(s) ? s : null;
}

/** Europe/Ljubljana -> Ljubljana; UTC in Etc/* nimata kraja. */
export function krajIzCasovnegaPasu(pas: string | undefined = Intl.DateTimeFormat().resolvedOptions().timeZone): string | null {
  const m = /^(?:Europe|America|Asia|Africa|Australia|Pacific|Atlantic|Indian)\/(?:[A-Za-z_]+\/)?([A-Za-z_]+)$/.exec(pas ?? "");
  return m ? m[1].replaceAll("_", " ") : null;
}

async function shranjen(root: string): Promise<string | null> {
  try {
    return cistKraj((await readJsonFile<{ kraj?: unknown }>(root, DATOTEKA_KRAJA))?.kraj);
  } catch {
    return null;
  }
}

/** Za orodja na strezniku (brez zetona): ne razkrije nicesar, kar uporabnik ne bi vprasal sam. */
export async function krajUporabnika(dir?: string, pas?: string): Promise<KrajUporabnika | null> {
  const s = await shranjen(resolveDataDir(dir));
  if (s) return { kraj: s, vir: "nastavitev" };
  const k = krajIzCasovnegaPasu(pas);
  return k ? { kraj: k, vir: "sistem" } : null;
}

export async function preberiKrajUporabnika(token: string | null, dir?: string): Promise<{ kraj: string; sistem: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { kraj: (await shranjen(root)) ?? "", sistem: krajIzCasovnegaPasu() ?? "" };
}

/** Prazen niz izbrise vpisani kraj (spet velja casovni pas). */
export async function shraniKrajUporabnika(kraj: unknown, token: string | null, dir?: string): Promise<{ kraj: string; sistem: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const c = cistKraj(kraj);
  if (!c && !(typeof kraj === "string" && kraj.trim() === "")) throw new Error("Kraj mora imeti od 2 do 120 znakov.");
  await writeJson(root, DATOTEKA_KRAJA, { kraj: c ?? "" });
  return preberiKrajUporabnika(token, dir);
}
