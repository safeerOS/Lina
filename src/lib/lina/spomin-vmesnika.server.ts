/**
 * NALOGA-58: spomin vmesnika na strezniku (spomin-vmesnika.ts). Branje in zapis samo lastnik (osnutek je vsebina pogovora),
 * zapis zaporedno in atomarno (writeJson, 0600), pokvarjen zapis da privzete vrednosti in se ob naslednjem zapisu prepise.
 */
import { unlink } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { DATOTEKA_OKNA, DATOTEKA_SPOMINA, prazenSpomin, razberiSpomin, uporabiPopravek, type SpominVmesnika } from "./spomin-vmesnika.ts";

const vrste = new Map<string, Promise<unknown>>();
function zaporedno<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const prej = vrste.get(root) ?? Promise.resolve();
  const zdaj = prej.then(delo, delo);
  vrste.set(root, zdaj.catch(() => undefined));
  return zdaj;
}

async function beri(root: string): Promise<SpominVmesnika> {
  try {
    return razberiSpomin(await readJsonFile<unknown>(root, DATOTEKA_SPOMINA));
  } catch {
    // Pokvarjen ali neberljiv zapis: izklopljeno do izrecnega vklopa (izklop uporabnika se ne vklopi tiho).
    return prazenSpomin(false);
  }
}

/** Samo »ni datoteke« je uspeh; drugo (EPERM, EBUSY) javi napako, da »Pozabi« ne trdi »Pozabljeno«, ce okno ostane. */
async function odstraniOkno(root: string): Promise<void> {
  await unlink(path.join(root, DATOTEKA_OKNA)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
}

export async function preberiSpominVmesnika(token: string | null, dir?: string): Promise<SpominVmesnika> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return beri(root);
}

export async function shraniSpominVmesnika(popravek: unknown, token: string | null, dir?: string): Promise<SpominVmesnika> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const star = await beri(root);
    const nov = uporabiPopravek(star, popravek);
    // Najprej stikalo na disk, sele nato brisanje okna: lupina pred zapisom okna bere stikalo (pregled N2).
    // Izrecen izklop vedno zapise cist zapis (tudi cez pokvarjeno datoteko, ki bi lahko se hranila osnutek).
    const izklop = !!popravek && typeof popravek === "object" && (popravek as { zapomni?: unknown }).zapomni === false;
    if (izklop || JSON.stringify(nov) !== JSON.stringify(star)) await writeJson(root, DATOTEKA_SPOMINA, nov);
    // Stikalo je ze izklopljeno na disku; lupina pri izklopu okna ne bere ne pise, zato napaka brisanja izklopa ne razveljavi.
    if (!nov.zapomni) await odstraniOkno(root).catch(() => undefined);
    return nov;
  });
}

/** »Pozabi«: izbrise vse zapomnjeno (tudi okno lupine); stikalo ostane, kot je. Seja (piskotek) ostane. */
export async function pozabiSpominVmesnika(token: string | null, dir?: string): Promise<SpominVmesnika> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const nov = prazenSpomin((await beri(root)).zapomni);
    await writeJson(root, DATOTEKA_SPOMINA, nov);
    await odstraniOkno(root);
    return nov;
  });
}
