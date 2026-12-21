/**
 * NALOGA-92 (lastnik 29. 11. 2026): kopija pred vsakim prepisom obstojece datoteke (zapisi_datoteko, uredi_kodo, kernel_zapisi), da je
 * napako mogoce povrniti z enim klikom »Povrni prejsnjo razlicico«. Kopije so v mapi podatkov Line (kopije-prepisov/, 0600), seznam v
 * kopije-prepisov.json (shramba varoval v zaveza.ts: zapis vanjo je zavrnjen). Ena datoteka do NAJVEC_DATOTEKE; vecje se ne kopira -
 * orodje takrat prepisa ne izvede (brez kopije ni prepisa). Meje: kopije, mlajse od 24 h, ostanejo do NAJVEC_MLADIH / NAJVEC_SKUPAJ_MLADIH
 * (prepisovanje ene poti ne izrine kopij drugih; globalni meji ostaneta - disk), starejse do NAJVEC_KOPIJ / NAJVEC_SKUPAJ. Enaka vsebina iste poti se ne kopira
 * znova. Povrnitev preveri zgostitev kopije (podtaknjena kopija = zavrnitev), ne pise v datoteko varoval in pred povrnitvijo shrani
 * trenutno razlicico. Komentarji brez sumnikov.
 */
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { IMENA_SHRAMB, jeDatotekaVaroval } from "./zaveza.ts";
import { jeWindows } from "./platforma.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { zamenjajDatoteko } from "./store.server.ts";

export const NAJVEC_KOPIJ = 30;
export const NAJVEC_DATOTEKE = 10 * 1024 * 1024;
export const NAJVEC_SKUPAJ = 60 * 1024 * 1024;
export const NAJVEC_MLADIH = 300;
export const NAJVEC_SKUPAJ_MLADIH = 200 * 1024 * 1024;
/** Mladih kopij ene poti najvec toliko (najstarejsa te poti ostane vedno, dokler je mlada): ena pot ne izrine drugih. */
export const NAJVEC_MLADIH_POTI = 10;
const MLADA_MS = 24 * 60 * 60_000;
const MAPA = "kopije-prepisov";
const SEZNAM = "kopije-prepisov.json";
const ID = /^[0-9]{13}-[0-9a-f]{8}$/;

export type KopijaPrepisa = { id: string; pot: string; cas: string; velikost: number; sha256: string; vir: string; nacin: number };
export type JavnaKopija = Omit<KopijaPrepisa, "sha256" | "nacin"> & { odtis: string };

const veljaven = (x: unknown): x is KopijaPrepisa => {
  const e = x as KopijaPrepisa;
  return !!e && typeof e === "object" && typeof e.id === "string" && ID.test(e.id) && typeof e.pot === "string" && path.isAbsolute(e.pot)
    && typeof e.cas === "string" && Number.isSafeInteger(e.velikost) && e.velikost >= 0 && typeof e.sha256 === "string" && /^[0-9a-f]{64}$/.test(e.sha256)
    && typeof e.vir === "string" && Number.isSafeInteger(e.nacin);
};

/** Seznam kopij. Manjka = prazen; napaka branja ali pokvarjen seznam = izjema (prepis se ne izvede, seznam se ne prepise s praznim). */
async function beri(root: string): Promise<KopijaPrepisa[]> {
  let s: string;
  try {
    s = await readFile(path.join(root, SEZNAM), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw e;
  }
  const j = JSON.parse(s) as { kopije?: unknown };
  if (!Array.isArray(j.kopije)) throw new Error("seznam kopij je pokvarjen");
  return j.kopije.filter(veljaven);
}

async function zapisi(root: string, kopije: KopijaPrepisa[]): Promise<void> {
  const cilj = path.join(root, SEZNAM);
  const zac = `${cilj}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    const f = await open(zac, "wx", 0o600);
    try {
      await f.writeFile(JSON.stringify({ v: 1, kopije }));
      await f.sync();
    } finally {
      await f.close();
    }
    await zamenjajDatoteko(zac, cilj);
  } catch (e) {
    await unlink(zac).catch(() => undefined);
    throw e;
  }
}

/** Zaporedje kopiranja in povrnitev v tem procesu (dva hkratna prepisa ne izgubita vnosa, povrnitev ne tece hkrati s kopijo). */
let vrsta: Promise<unknown> = Promise.resolve();
function zaporedno<T>(delo: () => Promise<T>): Promise<T> {
  const p = vrsta.then(delo, delo);
  vrsta = p.catch(() => undefined);
  return p;
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const potKopije = (root: string, id: string) => path.join(root, MAPA, `${id}.kopija`);

/**
 * Ena oblika poti za vrata, kopijo in povrnitev: brez koncnih »/« in »/.«, realpath nadmape + ime. »..« = null (Kernel razresi povezave
 * PRED »..«, Node pa leksikalno: /proc/self/root/../x bi tu pomenil drugo datoteko kot pri zapisu).
 */
export async function kanonicnaPot(p: string): Promise<string | null> {
  const win = jeWindows();
  if (typeof p !== "string" || !path.isAbsolute(p) || p.split(win ? /[\\/]+/ : /\/+/).includes("..")) return null;
  // linearno (slepi pregled 92, 3. krog: regularni izraz z gnezdenim kvantifikatorjem je ob 40 posevnicah visel ure); »\« je locilo samo na Windows
  const loc = (c: string | undefined) => c === "/" || (win && c === "\\");
  const koren = path.parse(p).root.length;
  let konec = p.length;
  for (;;) {
    if (konec > koren && loc(p[konec - 1])) konec--;
    else if (konec - 1 > koren && p[konec - 1] === "." && loc(p[konec - 2])) konec -= 2;
    else break;
  }
  const brez = p.slice(0, konec) || path.parse(p).root;
  const mapa = await realpath(path.dirname(brez)).catch(() => null);
  return mapa ? path.join(mapa, path.basename(brez)) : path.normalize(brez);
}

/** Vsebina kopije poti z dano zgostitvijo (preverjena); ni je ali je spremenjena = null. Za izhodisce vrat prepisa. */
export async function preberiKopijo(root: string, pot: string, zgostitev: string): Promise<Buffer | null> {
  const e = (await beri(root).catch(() => [])).find((x) => x.pot === pot && x.sha256 === zgostitev);
  if (!e) return null;
  const buf = await readFile(potKopije(root, e.id)).catch(() => null);
  return buf && sha(buf) === zgostitev ? buf : null;
}

/** Preizkus obnove: vsako kopijo prebere in primerja z zapisano zgostitvijo (samo branje). */
export async function preveriKopije(root: string): Promise<{ vse: number; pokvarjene: string[] }> {
  // pokvarjen seznam = napaka, ne »0 / 0«
  const vsi = await beri(root);
  const pokvarjene: string[] = [];
  for (const e of vsi) {
    const buf = await readFile(potKopije(root, e.id)).catch(() => null);
    if (!buf || sha(buf) !== e.sha256) pokvarjene.push(e.pot);
  }
  return { vse: vsi.length, pokvarjene };
}

type IzidKopije = { ok: true; id: string | null } | { ok: false; napaka: string };

async function kopiraj(root: string, pot0: string, vir: string, zdaj: number): Promise<IzidKopije> {
  // koncna / ali /. (ENOTDIR pri lstat) ne sme pomeniti »ni datoteke«; »..« ni dovoljen
  const pot = await kanonicnaPot(pot0);
  if (!pot) return { ok: false, napaka: "Pot z »..« ni dovoljena za prepis (kopije ni mogoce narediti zanesljivo)." };
  let st;
  try {
    st = await lstat(pot);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return { ok: true, id: null };
    return { ok: false, napaka: "Datoteke ni mogoce preveriti; kopije pred prepisom ni, prepis ni izveden." };
  }
  if (!st.isFile()) return { ok: false, napaka: "Na poti ni navadna datoteka; kopije pred prepisom ni mogoce narediti." };
  if (st.size > NAJVEC_DATOTEKE) return { ok: false, napaka: `Datoteka je prevelika za kopijo pred prepisom (${st.size} B, najvec ${NAJVEC_DATOTEKE} B); prepis ni izveden.` };
  let nova: string | null = null;
  try {
    // branje prek rocaja brez sledenja povezavi (zamenjava poti po lstat ne podtakne druge datoteke), velikost iz istega rocaja
    const { constants } = await import("node:fs");
    const r = await odpriBrezPovezave(pot, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    let buf: Buffer;
    try {
      const fs2 = await r.stat();
      if (!fs2.isFile() || fs2.size > NAJVEC_DATOTEKE) return { ok: false, napaka: "Datoteka se je med kopiranjem spremenila; prepis ni izveden." };
      buf = await r.readFile();
    } finally {
      await r.close();
    }
    const zg = sha(buf);
    const prej = await beri(root);
    const zadnja = prej.find((x) => x.pot === pot);
    // ista vsebina: obstojeca kopija, ce je cela (zgostitev); sicer nova
    if (zadnja && zadnja.sha256 === zg && (await readFile(potKopije(root, zadnja.id)).then((b) => sha(b) === zg, () => false))) return { ok: true, id: zadnja.id };
    await mkdir(path.join(root, MAPA), { recursive: true, mode: 0o700 });
    const id = `${zdaj}-${randomBytes(4).toString("hex")}`;
    await writeFile(potKopije(root, id), buf, { mode: 0o600, flag: "wx" });
    nova = id;
    const e: KopijaPrepisa = { id, pot, cas: new Date(zdaj).toISOString(), velikost: buf.length, sha256: zg, vir: vir.slice(0, 40), nacin: st.mode & 0o777 };
    const vse = [e, ...prej.filter((x) => x.id !== id)];
    // locena proracuna: mlade kopije (24 h) ne izrinejo starejsih in obratno; mlade ene poti najvec NAJVEC_MLADIH_POTI, najstarejsa
    // mlada kopija poti ostane (stanje pred prvim prepisom). Starost po pravem casu (zdaj je samo cas nove kopije).
    const sedaj = Date.now();
    const najstarejsaMlada = new Map<string, string>();
    for (const x of vse) if (sedaj - Date.parse(x.cas) < MLADA_MS) najstarejsaMlada.set(x.pot, x.id);
    const ostanejo: KopijaPrepisa[] = [];
    const mlade = { st: 0, b: 0 };
    const stare = { st: 0, b: 0 };
    const naPot = new Map<string, number>();
    for (const x of vse) {
      const mlada = sedaj - Date.parse(x.cas) < MLADA_MS;
      const r = mlada ? mlade : stare;
      const n = naPot.get(x.pot) ?? 0;
      const ok = mlada
        ? r.st < NAJVEC_MLADIH && r.b + x.velikost <= NAJVEC_SKUPAJ_MLADIH && (n < NAJVEC_MLADIH_POTI - 1 || najstarejsaMlada.get(x.pot) === x.id)
        : r.st < NAJVEC_KOPIJ && r.b + x.velikost <= NAJVEC_SKUPAJ;
      if (ok) {
        ostanejo.push(x);
        r.st++;
        r.b += x.velikost;
        if (mlada) naPot.set(x.pot, n + 1);
      }
    }
    await zapisi(root, ostanejo);
    nova = null;
    for (const x of vse) if (!ostanejo.includes(x)) await unlink(potKopije(root, x.id)).catch(() => undefined);
    return { ok: true, id };
  } catch (e) {
    // kopija brez vnosa v seznamu ne ostane (ne steje v meje, disk)
    if (nova) await unlink(potKopije(root, nova)).catch(() => undefined);
    return { ok: false, napaka: `Kopija pred prepisom ni uspela (${e instanceof Error ? e.message.slice(0, 120) : "napaka"}); prepis ni izveden.` };
  }
}

/**
 * Kopija obstojece navadne datoteke pred prepisom. Ni datoteke = ni kaj kopirati (ok, id null). Povezava, mapa, prevelika datoteka,
 * napaka branja ali zapisa = ok: false (klicatelj prepisa NE izvede). `zdaj` samo za preizkus (starost kopij).
 */
export function kopijaPredPrepisom(root: string, pot: string, vir: string, zdaj = Date.now()): Promise<IzidKopije> {
  return zaporedno(() => kopiraj(root, pot, vir, zdaj));
}

/** Seznam kopij za lastnika (najnovejsa prva); odtis = zacetek zgostitve (locevanje razlicic iste datoteke). */
export async function seznamKopij(root: string): Promise<JavnaKopija[]> {
  // pokvarjen seznam = napaka za lastnika (ne »ni kopij«)
  return (await beri(root)).map(({ sha256, nacin: _n, ...x }) => ({ ...x, odtis: sha256.slice(0, 12) }));
}

/** Zgostitev navadne datoteke, brana prek rocaja brez sledenja povezavi; ni je ali ni berljiva = null. */
async function zgostitevDatoteke(pot: string): Promise<string | null> {
  try {
    const { constants } = await import("node:fs");
    const r = await odpriBrezPovezave(pot, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      const st = await r.stat();
      return st.isFile() && st.size <= NAJVEC_DATOTEKE ? sha(await r.readFile()) : null;
    } finally {
      await r.close();
    }
  } catch {
    return null;
  }
}

/**
 * Povrni prejsnjo razlicico: kopija z veljavno zgostitvijo gre na izvirno pot (zacasna datoteka + preimenovanje). Pred tem se shrani
 * trenutna razlicica (povrnitev je povratna). Datoteka varoval, povezava ali mapa na poti, manjkajoca nadmapa = zavrnitev.
 * `pricakovana` (SHA-256 sedanje vsebine, neobvezno): datoteka, ki je tik pred zamenjavo drugacna, ostane (`spremenjena`).
 */
export function povrniKopijo(root: string, id: unknown, pricakovana?: string): Promise<{ ok: true; pot: string } | { ok: false; napaka: string; spremenjena?: true }> {
  if (typeof id !== "string" || !ID.test(id)) return Promise.resolve({ ok: false, napaka: "Neveljaven id kopije." });
  return zaporedno(async () => {
    const e = (await beri(root).catch(() => [])).find((x) => x.id === id);
    if (!e) return { ok: false as const, napaka: "Kopije ni (morda je ze odstranjena zaradi meje)." };
    const buf = await readFile(potKopije(root, id)).catch(() => null);
    if (!buf || sha(buf) !== e.sha256) return { ok: false as const, napaka: "Kopija je spremenjena ali manjka; povrnitev ni izvedena." };
    const mapa = await realpath(path.dirname(e.pot)).catch(() => null);
    if (!mapa) return { ok: false as const, napaka: "Mapa izvirne datoteke ne obstaja vec." };
    // pot je bila ob kopiji ze kanonicna: ce mapa zdaj kaze drugam (povezava zamenjana), povrnitev ne gre tja
    if (mapa !== path.dirname(e.pot)) return { ok: false as const, napaka: "Mapa izvirne datoteke se je spremenila (povezava); povrnitev ni izvedena." };
    const cilj = path.join(mapa, path.basename(e.pot));
    const korenP = await realpath(root).catch(() => path.resolve(root));
    if (jeDatotekaVaroval(cilj) || (mapa === korenP && IMENA_SHRAMB.includes(path.basename(cilj))) || mapa === path.join(korenP, MAPA)) {
      return { ok: false as const, napaka: "Datoteke varoval in shramb Line povrnitev ne spreminja." };
    }
    const st = await lstat(cilj).catch(() => null);
    if (st && !st.isFile()) return { ok: false as const, napaka: "Na izvirni poti ni vec navadna datoteka; povrnitev ni izvedena." };
    if (st) {
      const k = await kopiraj(root, cilj, "pred-povrnitvijo", Date.now());
      if (!k.ok) return k;
    }
    let spremenjena = false;
    // pred VSAKIM poskusom preimenovanja (Windows ga ob zasedeni datoteki ponavlja do 2 s). Med branjem in preimenovanjem ostane le se
    // trenutek: pogojne zamenjave datotecni sistem nima
    const preimenuj = async (a: string, b: string) => {
      if (pricakovana !== undefined && (await zgostitevDatoteke(b)) !== pricakovana) {
        spremenjena = true;
        throw new Error("datoteka se je medtem spremenila");
      }
      await zamenjajDatoteko(a, b, { rokMs: 0 }); // en poskus; ponavlja zunanji klic
    };
    const zac = path.join(mapa, `.lina-povrni.${randomBytes(6).toString("hex")}`);
    try {
      const f = await open(zac, "wx", e.nacin & 0o777);
      try {
        await f.writeFile(buf);
      } finally {
        await f.close();
      }
      await zamenjajDatoteko(zac, cilj, { preimenuj });
    } catch (x) {
      await unlink(zac).catch(() => undefined);
      return { ok: false as const, napaka: `Povrnitev ni uspela (${x instanceof Error ? x.message.slice(0, 120) : "napaka"}).`, ...(spremenjena ? { spremenjena: true as const } : {}) };
    }
    return { ok: true as const, pot: cilj };
  });
}
