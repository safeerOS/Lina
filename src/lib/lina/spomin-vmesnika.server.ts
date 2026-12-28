/**
 * NALOGA-58: spomin vmesnika na strezniku (spomin-vmesnika.ts). Branje in zapis samo lastnik (osnutek je vsebina pogovora),
 * zapis zaporedno in atomarno (writeJson, 0600), pokvarjen zapis da privzete vrednosti in se ob naslednjem zapisu prepise.
 */
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { resolveDataDir, writeJson } from "./store.server.ts";
import { DATOTEKA_OKNA, DATOTEKA_SPOMINA, pozabiSpomin, prazenSpomin, razberiSpomin, uporabiPopravek, type SpominVmesnika } from "./spomin-vmesnika.ts";

/** U1: znak »po posodobitvi odpri pogovor«. */
const DATOTEKA_ODPRI = "posodobitev-odpri.json";

const vrste = new Map<string, Promise<unknown>>();
function zaporedno<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const prej = vrste.get(root) ?? Promise.resolve();
  const zdaj = prej.then(delo, delo);
  vrste.set(root, zdaj.catch(() => undefined));
  return zdaj;
}

/** Ura racunalnika proti enakomerni uri (ms), ki je prestavitev ure in spanje ne premakneta; ob zadnjem zapisu, po mapi podatkov. */
const odmikUre = () => Date.now() - performance.now();
const odmikZapisa = new Map<string, number>();

/** Shranjeni casi po zdajsnji uri racunalnika, kot jih izracuna odjemalec (spomin-odjemalec.ts). */
// shortcut: po ponovnem zagonu streznika odmik ni znan in velja cas iz datoteke; ce bi motilo, zapisi v datoteko se uro od zagona racunalnika
function poZdajsnjiUri(root: string, z: unknown): unknown {
  const premik = Math.round(odmikUre() - (odmikZapisa.get(root) ?? odmikUre()));
  const { vpisan, izbrisano, stikalo } = (z ?? {}) as Record<string, unknown>;
  // pod sekundo je sum merjenja (Date.now je zaokrozen na milisekundo)
  return Math.abs(premik) < 1000 || typeof vpisan !== "number" ? z : { ...(z as object), vpisan: vpisan + premik, izbrisano: Number(izbrisano) + premik, stikalo: Number(stikalo) + premik };
}

async function zapisi(root: string, spomin: SpominVmesnika): Promise<void> {
  await writeJson(root, DATOTEKA_SPOMINA, spomin);
  odmikZapisa.set(root, odmikUre());
}

/**
 * Ni datoteke = privzeto (vklopljeno); pokvarjena ali vsebina `null` = izklopljeno do izrecnega vklopa (izklop uporabnika se ne
 * vklopi tiho). Neberljiva (EACCES, EBUSY ...) = izklopljeno za prikaz, zapis in »Pozabi« pa javita napako (ne prepiseta).
 */
async function beri(root: string): Promise<{ spomin: SpominVmesnika; neberljiv: boolean }> {
  let besedilo: string;
  try {
    besedilo = await readFile(path.join(root, DATOTEKA_SPOMINA), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { spomin: prazenSpomin(), neberljiv: false };
    return { spomin: prazenSpomin(false), neberljiv: true };
  }
  try {
    const z: unknown = JSON.parse(besedilo);
    return { spomin: razberiSpomin(z === null ? "pokvarjen" : poZdajsnjiUri(root, z)), neberljiv: false };
  } catch {
    return { spomin: prazenSpomin(false), neberljiv: false };
  }
}

async function beriZaZapis(root: string): Promise<SpominVmesnika> {
  const { spomin, neberljiv } = await beri(root);
  if (neberljiv) throw new Error("Spomina vmesnika ni mogoče prebrati; nič ni spremenjeno.");
  return spomin;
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
  // Neberljiv zapis javi napako: odjemalec ga ne predpomni kot izklop in poskusi znova (pregled 4).
  const spomin = await beriZaZapis(root);
  // U1: znak posodobitve se porabi sele tu, po preverbi lastnika - ce je prijava potekla, pocaka na branje po prijavi
  const znak = await unlink(path.join(root, DATOTEKA_ODPRI)).then(() => true, () => false);
  return znak ? { ...spomin, stran: spomin.stran === "racunalnik" ? spomin.stran : "pogovor", poPosodobitvi: true } : spomin;
}

/** U1: naslednja Lina enkrat odpre pogovor (posodobitev tik pred zaprtjem Line); false znak umakne. Brez vsebine, zato brez prijave. */
export async function odpriPogovorPoZagonu(root: string, da: boolean): Promise<void> {
  if (da) await writeJson(root, DATOTEKA_ODPRI, { cas: new Date().toISOString() });
  else await unlink(path.join(root, DATOTEKA_ODPRI)).catch(() => undefined);
}

export async function shraniSpominVmesnika(popravek: unknown, token: string | null, dir?: string): Promise<SpominVmesnika> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    const izklop = !!popravek && typeof popravek === "object" && (popravek as { zapomni?: unknown }).zapomni === false;
    // Izrecen izklop se zapise tudi cez neberljivo ali pokvarjeno datoteko.
    const star = izklop ? (await beri(root)).spomin : await beriZaZapis(root);
    const nov = uporabiPopravek(star, popravek);
    // Najprej stikalo na disk, sele nato brisanje okna: lupina pred zapisom okna bere stikalo (pregled N2).
    if (izklop || JSON.stringify(nov) !== JSON.stringify(star)) await zapisi(root, nov);
    // Stikalo je ze izklopljeno na disku; lupina pri izklopu okna ne bere ne pise, zato napaka brisanja izklopa ne razveljavi.
    if (izklop || !nov.zapomni) await odstraniOkno(root).catch(() => undefined);
    return nov;
  });
}

/** »Pozabi« (`klik`: cas klika, ms): izbrise vse zapomnjeno (tudi okno lupine); stikalo ostane, kot je. Seja (piskotek) ostane. */
export async function pozabiSpominVmesnika(token: string | null, dir?: string, klik?: unknown): Promise<SpominVmesnika> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return zaporedno(root, async () => {
    // NALOGA-67: »Pozabi« izbrise tudi povzetke opazovanja (najprej, najbolj obcutljivi) in profil osebnih predlogov. Vsak del se
    // poskusi neodvisno: napaka enega ne pusti drugih; ce kateri ne uspe, »Pozabi« javi napako (ne trdi »Pozabljeno«).
    const deli = await Promise.allSettled([
      import("./opazovanje.server.ts").then((m) => m.pozabiPovzetke(root)),
      import("./predlogi.server.ts").then((m) => m.pozabiProfilPredlogov(root)),
      (async () => {
        const nov = pozabiSpomin(await beriZaZapis(root), klik);
        await zapisi(root, nov);
        await odstraniOkno(root);
        return nov;
      })(),
    ]);
    const napaka = deli.find((d) => d.status === "rejected");
    if (napaka) throw (napaka as PromiseRejectedResult).reason;
    return (deli[2] as PromiseFulfilledResult<SpominVmesnika>).value;
  });
}
