/**
 * NALOGA-92 (lastnik 29. 11. 2026): kopija pred vsakim prepisom obstojece datoteke (zapisi_datoteko, uredi_kodo, kernel_zapisi), da je
 * napako mogoce povrniti z enim klikom »Povrni prejsnjo razlicico«. Kopije so v mapi podatkov Line (kopije-prepisov/, 0600), seznam v
 * kopije-prepisov.json (shramba varoval v zaveza.ts: zapis vanjo je zavrnjen). Najvec NAJVEC_KOPIJ kopij in NAJVEC_SKUPAJ bajtov, ena
 * datoteka do NAJVEC_DATOTEKE; vecje se ne kopira - orodje takrat prepisa ne izvede (brez kopije ni prepisa).
 * Povrnitev preveri zgostitev kopije (podtaknjena kopija = zavrnitev) in pred povrnitvijo shrani trenutno razlicico.
 * Komentarji brez sumnikov.
 */
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

export const NAJVEC_KOPIJ = 30;
export const NAJVEC_DATOTEKE = 10 * 1024 * 1024;
export const NAJVEC_SKUPAJ = 60 * 1024 * 1024;
const MAPA = "kopije-prepisov";
const SEZNAM = "kopije-prepisov.json";
const ID = /^[0-9]{13}-[0-9a-f]{8}$/;

export type KopijaPrepisa = { id: string; pot: string; cas: string; velikost: number; sha256: string; vir: string; nacin: number };
export type JavnaKopija = Omit<KopijaPrepisa, "sha256" | "nacin">;

const veljaven = (x: unknown): x is KopijaPrepisa => {
  const e = x as KopijaPrepisa;
  return !!e && typeof e === "object" && typeof e.id === "string" && ID.test(e.id) && typeof e.pot === "string" && path.isAbsolute(e.pot)
    && typeof e.cas === "string" && Number.isSafeInteger(e.velikost) && e.velikost >= 0 && typeof e.sha256 === "string" && /^[0-9a-f]{64}$/.test(e.sha256)
    && typeof e.vir === "string" && Number.isSafeInteger(e.nacin);
};

async function beri(root: string): Promise<KopijaPrepisa[]> {
  const s = await readFile(path.join(root, SEZNAM), "utf8").catch(() => null);
  if (!s) return [];
  try {
    const j = JSON.parse(s) as { kopije?: unknown };
    return Array.isArray(j.kopije) ? j.kopije.filter(veljaven) : [];
  } catch {
    return [];
  }
}

async function zapisi(root: string, kopije: KopijaPrepisa[]): Promise<void> {
  const cilj = path.join(root, SEZNAM);
  const zac = `${cilj}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(zac, JSON.stringify({ v: 1, kopije }), { mode: 0o600, flag: "wx" });
    await rename(zac, cilj);
  } catch (e) {
    await unlink(zac).catch(() => undefined);
    throw e;
  }
}

/** Zaporedje sprememb seznama v tem procesu (dva hkratna prepisa ne izgubita vnosa). */
let vrsta: Promise<unknown> = Promise.resolve();
function zaporedno<T>(delo: () => Promise<T>): Promise<T> {
  const p = vrsta.then(delo, delo);
  vrsta = p.catch(() => undefined);
  return p;
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const potKopije = (root: string, id: string) => path.join(root, MAPA, `${id}.kopija`);

/**
 * Kopija obstojece navadne datoteke pred prepisom. Ni datoteke = ni kaj kopirati (ok). Povezava, mapa, prevelika datoteka ali napaka
 * zapisa = ok: false (klicatelj prepisa NE izvede). Vrne id kopije.
 */
export function kopijaPredPrepisom(root: string, pot: string, vir: string): Promise<{ ok: true; id: string | null } | { ok: false; napaka: string }> {
  return zaporedno(async () => {
    const st = await lstat(pot).catch(() => null);
    if (!st) return { ok: true as const, id: null };
    if (!st.isFile()) return { ok: false as const, napaka: "Na poti ni navadna datoteka; kopije pred prepisom ni mogoce narediti." };
    if (st.size > NAJVEC_DATOTEKE) return { ok: false as const, napaka: `Datoteka je prevelika za kopijo pred prepisom (${st.size} B, najvec ${NAJVEC_DATOTEKE} B); prepis ni izveden.` };
    try {
      const buf = await readFile(pot);
      await mkdir(path.join(root, MAPA), { recursive: true, mode: 0o700 });
      const id = `${Date.now()}-${randomBytes(4).toString("hex")}`;
      await writeFile(potKopije(root, id), buf, { mode: 0o600, flag: "wx" });
      const e: KopijaPrepisa = { id, pot, cas: new Date().toISOString(), velikost: buf.length, sha256: sha(buf), vir: vir.slice(0, 40), nacin: st.mode & 0o777 };
      // najnovejsa prva; meja stevila in skupne velikosti (najstarejse odidejo)
      const vse = [e, ...(await beri(root)).filter((x) => x.id !== id)];
      const ostanejo: KopijaPrepisa[] = [];
      let skupaj = 0;
      for (const x of vse) {
        if (ostanejo.length < NAJVEC_KOPIJ && skupaj + x.velikost <= NAJVEC_SKUPAJ) {
          ostanejo.push(x);
          skupaj += x.velikost;
        }
      }
      await zapisi(root, ostanejo);
      for (const x of vse) if (!ostanejo.includes(x)) await unlink(potKopije(root, x.id)).catch(() => undefined);
      return { ok: true as const, id };
    } catch (e) {
      return { ok: false as const, napaka: `Kopija pred prepisom ni uspela (${e instanceof Error ? e.message.slice(0, 120) : "napaka"}); prepis ni izveden.` };
    }
  });
}

/** Seznam kopij za lastnika (najnovejsa prva). */
export async function seznamKopij(root: string): Promise<JavnaKopija[]> {
  return (await beri(root)).map(({ sha256: _s, nacin: _n, ...x }) => x);
}

/**
 * Povrni prejsnjo razlicico: kopija z veljavno zgostitvijo gre na izvirno pot (zacasna datoteka + preimenovanje). Pred tem se shrani
 * trenutna razlicica (povrnitev je povratna). Na poti povezava ali mapa = zavrnitev; manjkajoca nadmapa = zavrnitev.
 */
export function povrniKopijo(root: string, id: unknown): Promise<{ ok: true; pot: string } | { ok: false; napaka: string }> {
  if (typeof id !== "string" || !ID.test(id)) return Promise.resolve({ ok: false, napaka: "Neveljaven id kopije." });
  return (async () => {
    const e = (await beri(root)).find((x) => x.id === id);
    if (!e) return { ok: false as const, napaka: "Kopije ni (morda je ze odstranjena zaradi meje)." };
    const buf = await readFile(potKopije(root, id)).catch(() => null);
    if (!buf || sha(buf) !== e.sha256) return { ok: false as const, napaka: "Kopija je spremenjena ali manjka; povrnitev ni izvedena." };
    const mapa = await realpath(path.dirname(e.pot)).catch(() => null);
    if (!mapa) return { ok: false as const, napaka: "Mapa izvirne datoteke ne obstaja vec." };
    const cilj = path.join(mapa, path.basename(e.pot));
    const st = await lstat(cilj).catch(() => null);
    if (st && !st.isFile()) return { ok: false as const, napaka: "Na izvirni poti ni vec navadna datoteka; povrnitev ni izvedena." };
    if (st) {
      const k = await kopijaPredPrepisom(root, cilj, "pred-povrnitvijo");
      if (!k.ok) return k;
    }
    const zac = path.join(mapa, `.${path.basename(cilj)}.${randomBytes(6).toString("hex")}.lina-povrni`);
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
  })();
}
