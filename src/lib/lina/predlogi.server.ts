/**
 * NALOGA-67: osebni predlogi na strezniku (predlogi.ts). Samo lastnik; zapis zaporedno in atomarno (writeJson, 0600). Datoteka je
 * locena od spomina vmesnika: kategoriji (funkcionalno, osebni predlogi) se vklapljata in izklapljata neodvisno.
 * Ni datoteke = privzeto vklopljeno; pokvarjena = izklopljeno; neberljiva (EACCES ...) = napaka pri zapisu (nic se ne prepise).
 */
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { resolveDataDir, writeJson } from "./store.server.ts";
import {
  DATOTEKA_PREDLOGOV,
  izracunajPredlog,
  nastaviVklop,
  odzivNaPredlog,
  pozabiObiske,
  prazenProfil,
  razberiProfil,
  zabeleziObisk,
  type Predlog,
  type ProfilPredlogov,
} from "./predlogi.ts";

export type StanjePredlogov = { vklop: boolean; manj: number; nikoli: string[]; predlog: Predlog | null };

const vrste = new Map<string, Promise<unknown>>();
function zaporedno<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const zdaj = (vrste.get(root) ?? Promise.resolve()).then(delo, delo);
  vrste.set(root, zdaj.catch(() => undefined));
  return zdaj;
}

const NAJVEC_DATOTEKA_B = 64_000;

/** Omejeno branje: mapa, povezava ali prevelika datoteka (podtaknjena) = pokvarjeno (izklopljeno), ne bere se v pomnilnik. */
async function preberiOmejeno(pot: string): Promise<string | null> {
  const st = await lstat(pot);
  if (!st.isFile() || st.size > NAJVEC_DATOTEKA_B) return null;
  return readFile(pot, "utf8");
}

async function beri(root: string, zaZapis: boolean): Promise<ProfilPredlogov> {
  let b: string | null;
  try {
    b = await preberiOmejeno(path.join(root, DATOTEKA_PREDLOGOV));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return prazenProfil();
    if (zaZapis) throw new Error("Profila predlogov ni mogoče prebrati; nič ni spremenjeno.");
    return prazenProfil(false);
  }
  if (b === null) return prazenProfil(false);
  try {
    return razberiProfil(JSON.parse(b));
  } catch {
    return prazenProfil(false);
  }
}

const javno = (p: ProfilPredlogov, pripete: ReadonlyArray<unknown>, zdaj: number, dovoljene?: unknown): StanjePredlogov => ({
  vklop: p.vklop,
  manj: p.manj,
  nikoli: [...p.nikoli],
  predlog: izracunajPredlog(p, pripete, zdaj, Array.isArray(dovoljene) ? dovoljene.slice(0, 24) : undefined),
});

const pripeteIz = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 24) : []);

export async function stanjePredlogov(pripete: unknown, token: string | null, dir?: string, zdaj = Date.now(), dovoljene?: unknown): Promise<StanjePredlogov> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return javno(await beri(root, false), pripeteIz(pripete), zdaj, dovoljene);
}

/** Obisk zaslona (lastni dogodek Line); izklopljeno = nic se ne zapise. */
export async function zabeleziObiskLastnik(stran: unknown, token: string | null, dir?: string, zdaj = Date.now()): Promise<{ ok: true }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  await zaporedno(root, async () => {
    const p = await beri(root, true);
    const nov = zabeleziObisk(p, stran, zdaj);
    if (nov !== p) await writeJson(root, DATOTEKA_PREDLOGOV, nov);
  });
  return { ok: true };
}

export async function odzivNaPredlogLastnik(odziv: unknown, ploscica: unknown, pripete: unknown, token: string | null, dir?: string, zdaj = Date.now(), dovoljene?: unknown): Promise<StanjePredlogov> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const nov = odzivNaPredlog(await beri(root, true), odziv, ploscica);
    await writeJson(root, DATOTEKA_PREDLOGOV, nov);
    return javno(nov, pripeteIz(pripete), zdaj, dovoljene);
  });
}

export async function nastaviPredlogeLastnik(vklop: unknown, token: string | null, dir?: string, zdaj = Date.now()): Promise<StanjePredlogov> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    // izrecen izklop zapise cist izklop tudi cez neberljiv ali pokvarjen zapis (umik ne sme spodleteti)
    const star = vklop === false ? await beri(root, false).catch(() => prazenProfil(false)) : await beri(root, true);
    const nov = nastaviVklop(star, vklop);
    await writeJson(root, DATOTEKA_PREDLOGOV, nov);
    return javno(nov, [], zdaj);
  });
}

/** Del »Pozabi« (Nastavitve > Zasebnost): izbrise profil uporabe; brez datoteke ni cesa brisati. Klice ga strezniski »Pozabi«. */
export async function pozabiProfilPredlogov(root: string): Promise<void> {
  await zaporedno(root, async () => {
    let b: string | null;
    try {
      b = await preberiOmejeno(path.join(root, DATOTEKA_PREDLOGOV));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw new Error("Profila predlogov ni mogoče prebrati; nič ni pozabljeno.");
    }
    let p: ProfilPredlogov;
    try {
      p = b === null ? prazenProfil(false) : razberiProfil(JSON.parse(b));
    } catch {
      p = prazenProfil(false);
    }
    await writeJson(root, DATOTEKA_PREDLOGOV, pozabiObiske(p));
  });
}
