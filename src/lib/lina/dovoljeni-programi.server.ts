/**
 * Lastnikove zapomnjene potrditve uporabniskih zaganjalnikov (lastnik 21. 12. 2026): po »da« v oknu Line se isti vnos (id + tocen
 * surov niz potrditve) naslednjic odpre brez vprasanja; vsaka sprememba niza dovoljenje zavrze. Datoteka je v korenu podatkov Line;
 * pred zapisom agenta jo zavaruje vnos imena v zaveza.ts (IMENA_SHRAMB in DATOTEKE_VAROVAL).
 */
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { cisto, izIzgovorjave } from "./odpri-program.server.ts";
import { resolveDataDir, writeJson } from "./store.server.ts";

export const DATOTEKA_DOVOLJENIH = "dovoljeni-programi.json";
export type DovoljenProgram = { id: string; ime: string; potrditev: string; cas: string };
const NAJVEC = 200;

const jeVnos = (x: unknown): x is DovoljenProgram =>
  !!x && typeof x === "object" && (["id", "ime", "potrditev", "cas"] as const).every((k) => typeof (x as Record<string, unknown>)[k] === "string" && ((x as Record<string, string>)[k]!.length <= 2000));

/** Dovoljenja; pokvarjen, tuj (drug lastnik, dostop za druge, povezava) ali neznan zapis = kot da dovoljenj ni. */
export async function preberiDovoljene(root: string): Promise<DovoljenProgram[]> {
  const pot = path.join(root, DATOTEKA_DOVOLJENIH);
  const st = await lstat(pot).catch(() => null);
  if (!st || !st.isFile() || (st.mode & 0o077) !== 0 || (typeof process.getuid === "function" && st.uid !== process.getuid())) return [];
  try {
    const j = JSON.parse(await readFile(pot, "utf8")) as { verzija?: unknown; programi?: unknown };
    return j?.verzija === 1 && Array.isArray(j.programi) && j.programi.length <= NAJVEC && j.programi.every(jeVnos) ? j.programi : [];
  } catch {
    return [];
  }
}

// writeJson: zacasna datoteka 0600 in preimenovanje (atomicno, povezave ne sledi)
const zapisi = (root: string, programi: DovoljenProgram[]) => writeJson(root, DATOTEKA_DOVOLJENIH, { verzija: 1, programi });

/** Branje in zapis po vrsti (na koren): socasen preklic in nova potrditev ne obudita preklicanega dovoljenja. */
const vrste = new Map<string, Promise<unknown>>();
function vVrsti<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const naslednji = (vrste.get(root) ?? Promise.resolve()).catch(() => undefined).then(delo);
  const rep = naslednji.catch(() => undefined);
  vrste.set(root, rep);
  void rep.then(() => {
    if (vrste.get(root) === rep) vrste.delete(root);
  });
  return naslednji;
}

/** Ali je ta vnos z natanko tem nizom potrditve dovoljen; dovoljenje za spremenjen niz se zavrze. */
export function jeDovoljen(root: string, id: string, potrditev: string): Promise<boolean> {
  return vVrsti(root, async () => {
    const vsi = await preberiDovoljene(root);
    const d = vsi.find((x) => x.id === id);
    if (!d) return false;
    if (d.potrditev === potrditev) return true;
    await zapisi(root, vsi.filter((x) => x !== d));
    return false;
  });
}

export function zapomniDovoljen(root: string, p: { id: string; ime: string; potrditev: string }): Promise<void> {
  return vVrsti(root, async () => {
    const vsi = (await preberiDovoljene(root)).filter((x) => x.id !== p.id);
    await zapisi(root, [...vsi, { id: p.id, ime: p.ime, potrditev: p.potrditev, cas: new Date().toISOString() }].slice(-NAJVEC));
  });
}

/** Ime ali id, kot ga lastnik izgovori ali prepise iz vprasanja (to ime je skrajsano na 60 znakov). */
export const ujemaIme = (x: DovoljenProgram, ime: string): boolean =>
  [x.ime, cisto(x.ime, 60)].some((i) => izIzgovorjave(i) === izIzgovorjave(ime)) || x.id.toLowerCase() === ime.trim().toLowerCase();

/** Pozabi dovoljenja za program (ime ali id, brez razlike v velikosti crk in sumnikih); vrne pozabljena. */
export function pozabiDovoljen(root: string, ime: string): Promise<DovoljenProgram[]> {
  return vVrsti(root, async () => {
    const vsi = await preberiDovoljene(root);
    const ven = vsi.filter((x) => ujemaIme(x, ime));
    if (ven.length) await zapisi(root, vsi.filter((x) => !ven.includes(x)));
    return ven;
  });
}

/** Nastavitve > Dovoljenja: seznam za lastnika. */
export async function seznamDovoljenihProgramov(token: string | null, dir?: string): Promise<DovoljenProgram[]> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  // ime in ukaz iz datoteke: brez nevidnih in obratnih znakov (bidi), ki bi v vmesniku prikazali drug ukaz
  return (await preberiDovoljene(root)).map((x) => ({ ...x, ime: cisto(x.ime, 60), potrditev: x.potrditev.replace(/\p{C}/gu, "") }));
}

/** Nastavitve > Dovoljenja: preklic po id (lastnik). */
export async function pozabiDovoljenProgram(token: string | null, id: unknown, dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof id !== "string") return false;
  return vVrsti(root, async () => {
    const vsi = await preberiDovoljene(root);
    const ostali = vsi.filter((x) => x.id !== id);
    if (ostali.length === vsi.length) return false;
    await zapisi(root, ostali);
    return true;
  });
}

/**
 * Niz, ki ga Lina nikoli ne zapomni (vprasa vsakic): izklop, ponovni zagon, mirovanje, odjava, brisanje in formatiranje, siritev
 * pravic in koncanje procesov - kjer koli v nizu (tudi za sh -c, env, nohup). shortcut: isce besede, ne razclenjuje lupine; ukaz,
 * sestavljen iz delov (»r""m«, spremenljivka), ostane neviden - zato je to samo meja pomnjenja, prva potrditev je vedno lastnikova.
 */
const NIKOLI = /^(?:reboot|poweroff|halt|shutdown|systemctl|loginctl|init|telinit|pm-suspend|pm-hibernate|pm-suspend-hybrid|gnome-session-quit|cinnamon-session-quit|mate-session-save|xfce4-session-logout|rm|rmdir|unlink|shred|wipefs|mkfs.*|mke2fs|mkswap|dd|fdisk|sfdisk|gdisk|parted|-delete|sudo|sudoedit|pkexec|su|doas|run0|kill|pkill|killall|xkill|dbus-send|busctl|gdbus|qdbus|mv|chmod|chown|truncate|trash-put|gio)$/;
// ubezni znak, spremenljivka ali cev: ukaz, ki ga besede ne pokazejo, zato se ne zapomni (vpraša vsakic)
export const nikoliZapomni = (potrditev: string): boolean =>
  /[\\$|]/.test(potrditev) || potrditev.split(/[\s;&|()<>`'"$=,{}]+/).some((t) => NIKOLI.test(path.basename(t).toLowerCase()));
