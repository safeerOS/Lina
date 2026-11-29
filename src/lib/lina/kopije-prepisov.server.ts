/**
 * NALOGA-92 (lastnik 29. 11. 2026): kopija pred vsakim prepisom obstojece datoteke (zapisi_datoteko, uredi_kodo, kernel_zapisi), da je
 * napako mogoce povrniti z enim klikom »Povrni prejsnjo razlicico«. Kopije so v mapi podatkov Line (kopije-prepisov/, 0600), seznam v
 * kopije-prepisov.json (shramba varoval v zaveza.ts: zapis vanjo je zavrnjen). Ena datoteka do NAJVEC_DATOTEKE; vecje se ne kopira -
 * orodje takrat prepisa ne izvede (brez kopije ni prepisa). Meje: kopije, mlajse od 24 h, ostanejo do NAJVEC_MLADIH / NAJVEC_SKUPAJ_MLADIH
 * (napadalec z mnogo prepisi ne izrine izvirnika zrtve), starejse do NAJVEC_KOPIJ / NAJVEC_SKUPAJ. Enaka vsebina iste poti se ne kopira
 * znova. Povrnitev preveri zgostitev kopije (podtaknjena kopija = zavrnitev), ne pise v datoteko varoval in pred povrnitvijo shrani
 * trenutno razlicico. Komentarji brez sumnikov.
 */
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { jeDatotekaVaroval } from "./zaveza.ts";

export const NAJVEC_KOPIJ = 30;
export const NAJVEC_DATOTEKE = 10 * 1024 * 1024;
export const NAJVEC_SKUPAJ = 60 * 1024 * 1024;
export const NAJVEC_MLADIH = 300;
export const NAJVEC_SKUPAJ_MLADIH = 200 * 1024 * 1024;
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
    await rename(zac, cilj);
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

type IzidKopije = { ok: true; id: string | null } | { ok: false; napaka: string };

async function kopiraj(root: string, pot0: string, vir: string, zdaj: number): Promise<IzidKopije> {
  // koncna / ali /. (ENOTDIR pri lstat) ne sme pomeniti »ni datoteke«
  const pot = path.resolve(pot0);
  let st;
  try {
    st = await lstat(pot);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return { ok: true, id: null };
    return { ok: false, napaka: "Datoteke ni mogoce preveriti; kopije pred prepisom ni, prepis ni izveden." };
  }
  if (!st.isFile()) return { ok: false, napaka: "Na poti ni navadna datoteka; kopije pred prepisom ni mogoce narediti." };
  if (st.size > NAJVEC_DATOTEKE) return { ok: false, napaka: `Datoteka je prevelika za kopijo pred prepisom (${st.size} B, najvec ${NAJVEC_DATOTEKE} B); prepis ni izveden.` };
  try {
    const buf = await readFile(pot);
    const zg = sha(buf);
    const prej = await beri(root);
    const zadnja = prej.find((x) => x.pot === pot);
    if (zadnja && zadnja.sha256 === zg && (await lstat(potKopije(root, zadnja.id)).then((s) => s.isFile(), () => false))) return { ok: true, id: zadnja.id };
    await mkdir(path.join(root, MAPA), { recursive: true, mode: 0o700 });
    const id = `${zdaj}-${randomBytes(4).toString("hex")}`;
    await writeFile(potKopije(root, id), buf, { mode: 0o600, flag: "wx" });
    const e: KopijaPrepisa = { id, pot, cas: new Date(zdaj).toISOString(), velikost: buf.length, sha256: zg, vir: vir.slice(0, 40), nacin: st.mode & 0o777 };
    const vse = [e, ...prej.filter((x) => x.id !== id)];
    const ostanejo: KopijaPrepisa[] = [];
    let skupaj = 0;
    for (const x of vse) {
      // starost po pravem casu (zdaj je samo cas nove kopije)
      const mlada = Date.now() - Date.parse(x.cas) < MLADA_MS;
      const ok = mlada
        ? ostanejo.length < NAJVEC_MLADIH && skupaj + x.velikost <= NAJVEC_SKUPAJ_MLADIH
        : ostanejo.length < NAJVEC_KOPIJ && skupaj + x.velikost <= NAJVEC_SKUPAJ;
      if (ok) {
        ostanejo.push(x);
        skupaj += x.velikost;
      }
    }
    await zapisi(root, ostanejo);
    for (const x of vse) if (!ostanejo.includes(x)) await unlink(potKopije(root, x.id)).catch(() => undefined);
    return { ok: true, id };
  } catch (e) {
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
  return (await beri(root).catch(() => [])).map(({ sha256, nacin: _n, ...x }) => ({ ...x, odtis: sha256.slice(0, 12) }));
}

/**
 * Povrni prejsnjo razlicico: kopija z veljavno zgostitvijo gre na izvirno pot (zacasna datoteka + preimenovanje). Pred tem se shrani
 * trenutna razlicica (povrnitev je povratna). Datoteka varoval, povezava ali mapa na poti, manjkajoca nadmapa = zavrnitev.
 */
export function povrniKopijo(root: string, id: unknown): Promise<{ ok: true; pot: string } | { ok: false; napaka: string }> {
  if (typeof id !== "string" || !ID.test(id)) return Promise.resolve({ ok: false, napaka: "Neveljaven id kopije." });
  return zaporedno(async () => {
    const e = (await beri(root).catch(() => [])).find((x) => x.id === id);
    if (!e) return { ok: false as const, napaka: "Kopije ni (morda je ze odstranjena zaradi meje)." };
    const buf = await readFile(potKopije(root, id)).catch(() => null);
    if (!buf || sha(buf) !== e.sha256) return { ok: false as const, napaka: "Kopija je spremenjena ali manjka; povrnitev ni izvedena." };
    const mapa = await realpath(path.dirname(e.pot)).catch(() => null);
    if (!mapa) return { ok: false as const, napaka: "Mapa izvirne datoteke ne obstaja vec." };
    const cilj = path.join(mapa, path.basename(e.pot));
    if (jeDatotekaVaroval(cilj) || jeDatotekaVaroval(e.pot)) return { ok: false as const, napaka: "Datoteke varoval Line povrnitev ne spreminja." };
    const st = await lstat(cilj).catch(() => null);
    if (st && !st.isFile()) return { ok: false as const, napaka: "Na izvirni poti ni vec navadna datoteka; povrnitev ni izvedena." };
    if (st) {
      const k = await kopiraj(root, cilj, "pred-povrnitvijo", Date.now());
      if (!k.ok) return k;
    }
    const zac = path.join(mapa, `.lina-povrni.${randomBytes(6).toString("hex")}`);
    try {
      const f = await open(zac, "wx", e.nacin & 0o777);
      try {
        await f.writeFile(buf);
      } finally {
        await f.close();
      }
      await rename(zac, cilj);
    } catch (x) {
      await unlink(zac).catch(() => undefined);
      return { ok: false as const, napaka: `Povrnitev ni uspela (${x instanceof Error ? x.message.slice(0, 120) : "napaka"}).` };
    }
    return { ok: true as const, pot: cilj };
  });
}
