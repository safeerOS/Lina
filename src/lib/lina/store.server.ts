import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { lstat, mkdir, open, readdir, readFile, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { jePrehodnaNapakaZamenjave, jeZasedenoUstvarjanje } from "./platforma.server.ts";

export const NASTAVITVE_DATOTEKA = "nastavitve.json";

type Nastavitve = {
  mapa?: unknown;
};

/**
 * Privzeta mapa po sistemu. Platforma je parameter, da preizkus teče tudi na drugem sistemu.
 * Linux: ~/.local/share/lina, ali XDG_DATA_HOME/lina, če je nastavljen.
 * Windows: %LOCALAPPDATA%\Lina.
 */
export function defaultDataDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  const paths = platform === "win32" ? path.win32 : path.posix;
  if (platform === "win32") {
    const local = env.LOCALAPPDATA?.trim();
    const base = local || paths.join(env.USERPROFILE?.trim() || "C:\\Users\\Default", "AppData", "Local");
    return paths.join(base, "Lina");
  }
  const xdg = env.XDG_DATA_HOME?.trim();
  const base = xdg || paths.join(env.HOME?.trim() || "", ".local", "share");
  return paths.join(base, "lina");
}

/** Izbrana mapa je zapisana v privzeti mapi, ne v mapi s podatki. */
export function readChosenDir(configDir = defaultDataDir()): string | null {
  try {
    const raw = readFileSync(path.join(configDir, NASTAVITVE_DATOTEKA), "utf8");
    const parsed = JSON.parse(raw) as Nastavitve;
    if (typeof parsed.mapa !== "string") return null;
    const mapa = parsed.mapa.trim();
    return mapa || null;
  } catch {
    return null;
  }
}

/**
 * Izrecna pot, sicer LINA_DATA (preizkusi), sicer izbrana mapa, sicer privzeta.
 * Ključ je na disku samo šifriran.
 */
export function resolveDataDir(dir?: string): string {
  if (dir && dir.trim()) return path.resolve(dir);
  const fromEnv = process.env.LINA_DATA?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  const chosen = readChosenDir();
  if (chosen) return path.resolve(chosen);
  return path.resolve(defaultDataDir());
}

export type MoznostiBranjaJson = { premakniPokvarjen?: boolean; pricakujPolje?: boolean };

async function readJson<T>(dir: string, name: string, moznosti?: MoznostiBranjaJson): Promise<T | null> {
  const file = path.join(dir, name);
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    throw error;
  }
  try {
    const parsed = JSON.parse(raw) as T;
    if (moznosti?.premakniPokvarjen) {
      // Privzeto se pricakuje objekt; klicatelj, ki bere polje (npr. kakovost-predlogi.json,
      // asistent.json), to pove z pricakujPolje — sicer bi karantena kvarila zdravo polje (N2).
      const jePolje = Array.isArray(parsed);
      const pricakovanoPolje = moznosti.pricakujPolje === true;
      if (!parsed || typeof parsed !== "object" || (pricakovanoPolje ? !jePolje : jePolje)) {
        throw new SyntaxError(pricakovanoPolje ? "Pričakovano JSON polje." : "Pričakovan JSON objekt.");
      }
    }
    return parsed;
  } catch (error) {
    if (moznosti?.premakniPokvarjen && error instanceof SyntaxError) {
      // Dokler smo razclenjevali, je lahko drug zapis ze zamenjal datoteko z veljavno: premakne se samo ista pokvarjena vsebina.
      const zdaj = await readFile(file, "utf8").catch(() => null);
      if (zdaj === null) return null;
      if (zdaj !== raw) return readJson<T>(dir, name, moznosti);
      // Karantena ne sme prepisati prejšnje: ponovna pokvarjenost bi sicer izbrisala prejšnjo vsebino.
      let cilj = `${file}.pokvarjen`;
      if (await lstat(cilj).then(() => true, () => false)) cilj = `${file}.pokvarjen.${Date.now()}`;
      await zamenjajDatoteko(file, cilj).catch(() => undefined);
      return null;
    }
    throw error;
  }
}

/**
 * Atomarni zapis: vsebina gre najprej v začasno datoteko v isti mapi,
 * šele rename jo naredi vidno. Bralec vidi staro ali novo celoto.
 */
export async function writeJson(dir: string, name: string, value: unknown): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, name);
  const tmp = path.join(dir, `.${name}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  const handle = await open(tmp, "w", 0o600);
  try {
    await handle.writeFile(JSON.stringify(value, null, 2), "utf8");
    await handle.sync();
  } catch (error) {
    await handle.close().catch(() => undefined);
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
  await handle.close();
  try {
    await zamenjajDatoteko(tmp, target);
  } catch (error) {
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
}

/**
 * Atomska zamenjava (rename). NALOGA-97: na Windows rename cez datoteko, ki jo kdo bere, vrne EPERM (prehodno) - ponovi z rastocim
 * premorom do roka (privzeto 2 s); na Linuxu en poskus kot prej. Moznosti so za preizkus (lazen rename, platforma).
 */
export async function zamenjajDatoteko(
  tmp: string, cilj: string,
  o: { preimenuj?: (a: string, b: string) => Promise<void>; platforma?: NodeJS.Platform; rokMs?: number } = {},
): Promise<void> {
  const preimenuj = o.preimenuj ?? rename;
  const konec = Date.now() + (o.rokMs ?? 2000);
  for (let premor = 1; ; premor = Math.min(premor * 2, 50)) {
    try {
      return await preimenuj(tmp, cilj);
    } catch (error) {
      if (!jePrehodnaNapakaZamenjave((error as NodeJS.ErrnoException).code, o.platforma) || Date.now() >= konec) throw error;
      await new Promise((r) => setTimeout(r, premor));
    }
  }
}

/**
 * NALOGA-106: ustvarjanje (wx, link, mkdir) je padlo, ker je ime zasedeno - EEXIST, na Windows tudi EPERM, a samo ce ime res obstaja
 * ali je v brisanju (lstat ne vrne ENOENT). EPERM brez imena (FAT brez trdih povezav, zascitena mapa) ostane prava napaka.
 */
export async function zasedenoIme(koda: string | undefined, pot: string, platforma?: NodeJS.Platform): Promise<boolean> {
  if (!jeZasedenoUstvarjanje(koda, platforma)) return false;
  return koda === "EEXIST" || lstat(pot).then(() => true, (e: NodeJS.ErrnoException) => e.code !== "ENOENT");
}

export async function readJsonFile<T>(dir: string, name: string, moznosti?: MoznostiBranjaJson): Promise<T | null> {
  return readJson<T>(dir, name, moznosti);
}

export async function listDataFiles(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
