/**
 * Naloga 56 (del A, tocki 1 in 2; lastnik 29. 11. 2026): iskanje po VSEH dokumentih uporabnika za asistentko (ne samo znanje za klice).
 * Isto iskanje kot drugod v Lini: FTS5 (unicode61 remove_diacritics 2), predpona 5 (iskanje-predpona.ts), BM25; brez kodirnika (NALOGA-51).
 *
 * Pravila:
 * - Stikalo privzeto VKLOPLJENO (lastnikove ideje privzeto vklopljene); samo izrecni false v dokumenti-podjetja.json izklopi.
 * - Viri: znanje podjetja (katalog.znanje, line.json) in mapa, ki jo izbere uporabnik (samo lastnik prek seje).
 * - Ponovno indeksiranje ob spremembi: ob vsakem iskanju se primerja cas spremembe in velikost datotek (samo stat); spremenjena
 *   datoteka se prebere znova, izbrisana izpade. Najvec NAJVEC_BRANJ_NA_KROG branj na iskanje (prvo indeksiranje velike mape se razdeli).
 * - Simbolnih povezav ne sledi (ne datotek ne map), globina, stevilo in velikost datotek so omejeni; branje prek dokument-izvlecek (meje, bombe).
 * - Vsebina dokumentov je NEZAUPAN podatek: v model gre z oznako podatka (dokumenti-viri.ts), nikoli kot navodilo.
 * - Baza dokumenti.sqlite 0600, neobicajna ali pokvarjena datoteka se zavrne; v dnevnik nikoli vsebina.
 */
import { constants, type Dirent } from "node:fs";
import { lstat, open, readdir, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { requireOwner } from "./auth.server.ts";
import { izvleciBesedilo, MEJE_DOKUMENTA, MEJE_LASTNIKA } from "./dokument-izvlecek.server.ts";
import { cistoIme, neNajdemMedPrebranimi, NI_MAPE, type ZadetekDokumenta } from "./dokumenti-viri.ts";
import { predponaIskanja } from "./iskanje-predpona.ts";
import { besediloIzBajtov } from "./priponke.ts";
import { ubeziPoizvedboFts } from "./spomin-baza.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { razdeliNaOdseke } from "./znanje-odseki.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";

export const DOKUMENTI_NASTAVITVE = "dokumenti-podjetja.json";
export const DOKUMENTI_BAZA = "dokumenti.sqlite";
export const NAJVEC_DATOTEK = 300;
export const NAJVEC_GLOBINE = 3;
export const NAJVEC_BRANJ_NA_KROG = 20;
export const MEJA_BAJTOV_NA_KROG = 20 * 1024 * 1024;
export const MEJA_CASA_NA_KROG_MS = 3000;
export const NAJVEC_VNOSOV_SPREHODA = 5000;
export const MEJA_CASA_SPREHODA_MS = 1000;
export const NAJVEC_ZADETKOV_DOKUMENTOV = 4;
/** Ime vira za znanje podjetja (polje znanje v katalogu). */
export const VIR_ZNANJA = "Znanje podjetja";
const POT_ZNANJA = "\0znanje";
const KONCNICE = new Set([".pdf", ".docx", ".odt", ".xlsx", ".csv", ".txt", ".md"]);
const SQLITE_GLAVA = Buffer.from("SQLite format 3\0", "ascii");
const O_VARNO_BRANJE = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

export class DokumentiNapaka extends Error {
  readonly razlog: "mapa" | "baza";
  constructor(razlog: "mapa" | "baza") {
    super(razlog === "mapa" ? "Mape ni mogoče uporabiti (mora obstajati, biti mapa in ne simbolna povezava)." : "Kazalo dokumentov ni veljavno.");
    this.razlog = razlog;
  }
}

export type NastavitveDokumentov = { vklopljen: boolean; mapa: string };

export async function nastavitveDokumentov(dir?: string): Promise<NastavitveDokumentov> {
  const j = await readJsonFile<{ vklopljen?: unknown; mapa?: unknown }>(resolveDataDir(dir), DOKUMENTI_NASTAVITVE).catch(() => null);
  return { vklopljen: j?.vklopljen !== false, mapa: typeof j?.mapa === "string" ? j.mapa : "" };
}

/** Mapa mora biti absolutna, obstojeca mapa (ne simbolna povezava) in ne koren datotecnega sistema; shrani se razresena pot. */
export async function veljavnaMapa(mapa: string): Promise<string> {
  if (typeof mapa !== "string" || !mapa.trim() || !path.isAbsolute(mapa.trim()) || mapa.includes("\0")) throw new DokumentiNapaka("mapa");
  const p = path.resolve(mapa.trim());
  const st = await lstat(p).catch(() => null);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) throw new DokumentiNapaka("mapa");
  const prava = await realpath(p);
  if (path.parse(prava).root === prava) throw new DokumentiNapaka("mapa");
  return prava;
}

// ------------------------------------------------------------------ Baza (vzorec samoucenje-baza.server.ts)

type SqliteModul = { DatabaseSync: new (location: string) => DatabaseSync };
let sqlite: Promise<SqliteModul> | null = null;
const naloziSqlite = () => (sqlite ??= import("node:sqlite") as unknown as Promise<SqliteModul>);

let vrsta: Promise<unknown> = Promise.resolve();
function vVrsti<T>(f: () => Promise<T>): Promise<T> {
  const n = vrsta.then(f, f);
  vrsta = n.catch(() => undefined);
  return n;
}

async function preveriDatoteko(pot: string, glava: boolean): Promise<boolean> {
  const st = await lstat(pot).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? null : Promise.reject(e)));
  if (!st) return false;
  if (!st.isFile()) throw new DokumentiNapaka("baza");
  const h = await odpriBrezPovezave(pot, O_VARNO_BRANJE).catch(() => {
    throw new DokumentiNapaka("baza");
  });
  try {
    await h.chmod(0o600).catch(() => undefined);
    const s = await h.stat();
    if (glava && s.size > 0) {
      const g = Buffer.alloc(SQLITE_GLAVA.length);
      const { bytesRead } = await h.read(g, 0, g.length, 0);
      if (bytesRead < g.length || !g.equals(SQLITE_GLAVA)) throw new DokumentiNapaka("baza");
    }
    return true;
  } finally {
    await h.close().catch(() => undefined);
  }
}

async function odpri(root: string): Promise<DatabaseSync> {
  const glavna = path.join(root, DOKUMENTI_BAZA);
  const obstaja = await preveriDatoteko(glavna, true);
  await preveriDatoteko(`${glavna}-wal`, false);
  await preveriDatoteko(`${glavna}-shm`, false);
  if (!obstaja) await (await odpriBrezPovezave(glavna, constants.O_CREAT | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 0o600)).close();
  const { DatabaseSync } = await naloziSqlite();
  const db = new DatabaseSync(glavna);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS datoteke (pot TEXT PRIMARY KEY, ime TEXT NOT NULL, mtime INTEGER NOT NULL, velikost INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS odseki (id INTEGER PRIMARY KEY AUTOINCREMENT, pot TEXT NOT NULL, ime TEXT NOT NULL, st INTEGER NOT NULL, besedilo TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS odseki_pot ON odseki (pot);
      CREATE VIRTUAL TABLE IF NOT EXISTS odseki_fts USING fts5(besedilo, content='odseki', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
      CREATE TRIGGER IF NOT EXISTS odseki_ai AFTER INSERT ON odseki BEGIN INSERT INTO odseki_fts(rowid, besedilo) VALUES (new.id, new.besedilo); END;
      CREATE TRIGGER IF NOT EXISTS odseki_ad AFTER DELETE ON odseki BEGIN INSERT INTO odseki_fts(odseki_fts, rowid, besedilo) VALUES ('delete', old.id, old.besedilo); END;
    `);
    // kazalo do 0.2.63 je bilo brez stevilk iz tabel: datoteke se preberejo znova, stari zapis velja do takrat
    if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < 1) db.exec("UPDATE datoteke SET mtime = -1; PRAGMA user_version = 1;");
  } catch (e) {
    db.close();
    const m = `${(e as Error)?.message ?? ""}`.toLowerCase();
    if (m.includes("malformed") || m.includes("not a database") || m.includes("corrupt")) throw new DokumentiNapaka("baza");
    throw e;
  }
  return db;
}

// ------------------------------------------------------------------ Indeksiranje

type Datoteka = { pot: string; ime: string; mtime: number; velikost: number; dev?: number; ino?: number };

/** Datoteke podprtih vrst v mapi (brez simbolnih povezav, do NAJVEC_GLOBINE map globoko, najvec NAJVEC_DATOTEK). */
export async function datotekeMape(mapa: string): Promise<Datoteka[]> {
  const izid: Datoteka[] = [];
  // krog 2 (4): omejen tudi sprehod (vnosi vseh vrst in cas), ne samo stevilo podprtih datotek
  let vnosov = 0;
  const konec = Date.now() + MEJA_CASA_SPREHODA_MS;
  const pojdi = async (m: string, globina: number): Promise<void> => {
    if (vnosov >= NAJVEC_VNOSOV_SPREHODA || Date.now() > konec) return;
    let vnosi: Dirent[];
    try {
      vnosi = await readdir(m, { withFileTypes: true });
    } catch {
      return;
    }
    vnosi.sort((a, b) => (a.name < b.name ? -1 : 1));
    vnosov += vnosi.length;
    for (const v of vnosi) {
      if (izid.length >= NAJVEC_DATOTEK || vnosov >= NAJVEC_VNOSOV_SPREHODA || Date.now() > konec) return;
      if (v.name.startsWith(".") || v.isSymbolicLink()) continue;
      const p = path.join(m, v.name);
      if (v.isDirectory()) {
        if (globina < NAJVEC_GLOBINE) await pojdi(p, globina + 1);
      } else if (v.isFile() && KONCNICE.has(path.extname(v.name).toLowerCase())) {
        const st = await lstat(p).catch(() => null);
        if (st?.isFile() && st.size > 0 && st.size <= MEJE_DOKUMENTA.bajtov) izid.push({ pot: p, ime: path.relative(mapa, p), mtime: Math.floor(st.mtimeMs), velikost: st.size, dev: st.dev, ino: st.ino });
      }
    }
  };
  await pojdi(mapa, 0);
  return izid;
}

async function preberiVarno(d: Datoteka, mapa: string): Promise<Uint8Array | null> {
  const h = await odpriBrezPovezave(d.pot, O_VARNO_BRANJE).catch(() => null);
  if (!h) return null;
  try {
    // krog 2 (4): odprta datoteka mora biti pod izbrano mapo (podmapa, zamenjana s povezavo med pregledom in branjem, odpade)
    const prava = await readlink(`/proc/self/fd/${h.fd}`).catch(() => realpath(d.pot).catch(() => ""));
    if (!prava || !prava.startsWith(mapa + path.sep)) return null;
    const st = await h.stat();
    // slepi pregled 56 (10): O_NOFOLLOW velja samo za zadnji clen poti; odprta datoteka mora biti ista kot ob pregledu mape
    // (podmapa, zamenjana s simbolno povezavo, da drug dev/ino)
    if (!st.isFile() || st.size > MEJE_DOKUMENTA.bajtov || st.dev !== d.dev || st.ino !== d.ino) return null;
    const b = Buffer.alloc(st.size);
    const { bytesRead } = await h.read(b, 0, b.length, 0);
    return b.subarray(0, bytesRead);
  } finally {
    await h.close().catch(() => undefined);
  }
}

/** FNV-1a (32 bit): oznaka spremembe znanja podjetja brez shranjevanja vsebine v tabelo datotek. */
function zgostitev(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

function zamenjaj(db: DatabaseSync, d: Datoteka, odseki: string[]): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM odseki WHERE pot = ?").run(d.pot);
    const ins = db.prepare("INSERT INTO odseki (pot, ime, st, besedilo) VALUES (?, ?, ?, ?)");
    odseki.forEach((o, i) => ins.run(d.pot, d.ime, i + 1, o));
    db.prepare("INSERT INTO datoteke (pot, ime, mtime, velikost) VALUES (?, ?, ?, ?) ON CONFLICT(pot) DO UPDATE SET ime = excluded.ime, mtime = excluded.mtime, velikost = excluded.velikost").run(d.pot, d.ime, d.mtime, d.velikost);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Uskladi kazalo z mapo in znanjem podjetja (samo spremembe); vrne stevilo prebranih datotek in tistih, ki zaradi mej kroga se cakajo. */
async function uskladi(db: DatabaseSync, mapa: string, znanje: string): Promise<{ prebranih: number; caka: number }> {
  const zdaj = mapa ? await datotekeMape(mapa) : [];
  const stare = new Map((db.prepare("SELECT pot, mtime, velikost FROM datoteke").all() as Array<{ pot: string; mtime: number; velikost: number }>).map((r) => [r.pot, r]));
  const vir: Datoteka = { pot: POT_ZNANJA, ime: VIR_ZNANJA, mtime: zgostitev(znanje), velikost: znanje.length };
  const ostanejo = new Set<string>([...zdaj.map((d) => d.pot), ...(znanje.trim() ? [POT_ZNANJA] : [])]);
  for (const pot of stare.keys()) {
    if (ostanejo.has(pot)) continue;
    db.prepare("DELETE FROM odseki WHERE pot = ?").run(pot);
    db.prepare("DELETE FROM datoteke WHERE pot = ?").run(pot);
  }
  const s = stare.get(POT_ZNANJA);
  if (znanje.trim() && (!s || s.mtime !== vir.mtime || s.velikost !== vir.velikost)) zamenjaj(db, vir, razdeliNaOdseke(znanje));
  let prebranih = 0;
  let caka = 0;
  let bajtov = 0;
  const zacetek = Date.now();
  for (const d of zdaj) {
    const prej = stare.get(d.pot);
    if (prej && prej.mtime === d.mtime && prej.velikost === d.velikost) continue;
    // slepi pregled 56 (9): na en krog najvec N branj, MEJA_BAJTOV_NA_KROG in MEJA_CASA_NA_KROG_MS; ostalo v naslednjem krogu
    if (prebranih >= NAJVEC_BRANJ_NA_KROG || bajtov >= MEJA_BAJTOV_NA_KROG || Date.now() - zacetek > MEJA_CASA_NA_KROG_MS) {
      caka++;
      continue;
    }
    const bajti = await preberiVarno(d, mapa);
    // krog 2 (9): neuspelo branje se ne zapise kot prazen dokument (sicer bi ostal brez vsebine do naslednje spremembe)
    if (bajti === null) continue;
    prebranih++;
    bajtov += d.velikost;
    let besedilo = "";
    const ime = path.basename(d.pot);
    try {
      // glave in opombe bere samo MEJE_LASTNIKA: ce so pokvarjene, ostane v kazalu telo dokumenta. Tabele ne, tam bi manjkale stevilke
      besedilo = (await izvleciBesedilo(ime, bajti, MEJE_LASTNIKA).catch((e) => (/\.(?:docx|odt)$/i.test(ime) ? izvleciBesedilo(ime, bajti) : Promise.reject(e)))).besedilo;
    } catch (e) {
      // besedilo v windows-1250 ali UTF-16 prebere tudi preberi_dokument; drug neberljiv dokument (sifriran, bomba, sken) se zapise brez
      // odsekov, ponovno branje sele ob spremembi
      besedilo = (e as { razlog?: string }).razlog === "kodiranje" ? (besediloIzBajtov(bajti) ?? "").slice(0, MEJE_DOKUMENTA.znakov) : "";
    }
    zamenjaj(db, d, besedilo.trim() ? razdeliNaOdseke(besedilo) : []);
  }
  return { prebranih, caka };
}

/** Brez stresic in velikih crk (kot tokenizer unicode61 remove_diacritics 2). */
const vsebinaZaIskanje = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Razlicni izrazi vprasanja kot predpone (besede z vsaj 3 crkami, enako kot ubeziPoizvedboFts). */
/** Pogoste besede brez vsebine (sl, en): ne stejejo kot izraz vprasanja (»ali mi lahko pripravis« ni vprasanje o dokumentu). */
const MASILA = new Set(
  ("ali kaj kako kje kdaj zakaj koliko kateri katera katero lahko prosim tudi samo zdaj danes jutri pri pod nad med brez kot ker ter "
    + "sem smo ste sta bil bila bilo bodo bom bos bo imam imas ima imamo imate nas vas njih moj moja moje tvoj tvoja tisto tega temu "
    + "cena cene ceni ceno cen stane stanejo znasa znasajo zelo malo vec manj prav hvala dober dan lep zivjo pozdravljeni mogoce morda potem nato vedno nikoli kar naj bi "
    + "the and for with what how can you your are was were this that from have has will would could should please about into").split(" "),
);

export function izraziVprasanja(vprasanje: string): string[] {
  const besede = vsebinaZaIskanje(vprasanje.slice(0, 500)).match(/[\p{L}\p{N}]+/gu) ?? [];
  // vprasalnice v vseh sklonih (kateri/katerem, kaksen/kaksni) in kod/kam niso vsebina vprasanja
  const masilo = (b: string) => MASILA.has(b) || /^(?:kater|kaks|kolik)/.test(b) || b === "kod" || b === "kam";
  return [...new Set(besede.filter((b) => b.length >= 3 && !masilo(b)).slice(0, 16).map(predponaIskanja))];
}

async function znanjePodjetja(root: string): Promise<string> {
  const line = await readJsonFile<{ catalog?: { znanje?: unknown } }>(root, "line.json").catch(() => null);
  return typeof line?.catalog?.znanje === "string" ? line.catalog.znanje : "";
}

/** Iskanje je vklopljeno in ima vsaj en vir (mapo ali znanje podjetja); takrat model ob vprasanju o dokumentih ne sme ugibati. */
export async function iskanjeDokumentovAktivno(root: string, znanje?: string): Promise<boolean> {
  const n = await nastavitveDokumentov(root).catch(() => null);
  if (!n?.vklopljen) return false;
  if ((znanje ?? (await znanjePodjetja(root))).trim()) return true;
  return n.mapa ? Boolean(await veljavnaMapa(n.mapa).catch(() => "")) : false;
}

type MoznostiIskanja = { znanje?: string; najvec?: number };

export const zadetkiDokumentov = async (root: string, vprasanje: string, moznosti: MoznostiIskanja = {}): Promise<ZadetekDokumenta[]> =>
  (await poisciVDokumentih(root, vprasanje, moznosti)).zadetki;

/**
 * Zadetki za vprasanje lastnika (najvec NAJVEC_ZADETKOV_DOKUMENTOV); ob izklopu, brez virov ali ob napaki prazen seznam (pogovor ne pade).
 * neNajdem: stavek namesto NE_NAJDEM, kadar iskanje ni zajelo vseh dokumentov (se cakajo na branje v ozadju ali mape ni mogoce odpreti).
 * `znanje` za preizkuse; privzeto iz line.json.
 */
export async function poisciVDokumentih(root: string, vprasanje: string, moznosti: MoznostiIskanja = {}): Promise<{ zadetki: ZadetekDokumenta[]; neNajdem?: string }> {
  let neNajdem: string | undefined;
  const zadetki = await vVrsti(async () => {
    try {
      const n = await nastavitveDokumentov(root);
      if (!n.vklopljen) return [];
      const znanje = moznosti.znanje ?? (await znanjePodjetja(root));
      const mapa = n.mapa ? await veljavnaMapa(n.mapa).catch(() => "") : "";
      if (n.mapa && !mapa) neNajdem = NI_MAPE;
      if (!mapa && !znanje.trim()) return [];
      const q = ubeziPoizvedboFts(vprasanje.slice(0, 500).split(/\s+/).slice(0, 16).join(" "), true);
      const db = await odpri(root);
      try {
        const krog = await uskladi(db, mapa, znanje);
        if (krog.caka) neNajdem = neNajdemMedPrebranimi(krog.caka);
        // brez napredka (datotek ni mogoce odpreti) se krog ne ponovi
        if (krog.caka && krog.prebranih) void poisciVDokumentih(root, "", moznosti);
        if (!q) return [];
        const najvec = Math.min(Math.max(1, moznosti.najvec ?? NAJVEC_ZADETKOV_DOKUMENTOV), 10);
        const vrstice = db
          .prepare("SELECT o.ime AS ime, o.st AS odsek, o.besedilo AS besedilo FROM odseki_fts f JOIN odseki o ON o.id = f.rowid WHERE odseki_fts MATCH ? ORDER BY bm25(odseki_fts) LIMIT 20")
          .all(q) as ZadetekDokumenta[];
        // Iskanje OR skoraj vedno kaj vrne (opazanje 0157): odsek gre modelu samo, ce vsebuje vsaj dva razlicna izraza vprasanja
        // (ali edinega, ce ima vprasanje en izraz) - sicer bi vsako obicajno sporocilo dobilo nakljucne odseke.
        const izrazi = izraziVprasanja(vprasanje);
        // nikoli prag 0 (sporocilo brez izrazov, npr. »ok«, »ne«, ne dobi nobenega odseka); izraz se ujema na ZACETKU besede
        if (izrazi.length === 0) return [];
        // vsaj dva izraza in vsaj 60 % izrazov vprasanja (dolgo obicajno sporocilo z nakljucnim prekrivanjem ne dobi odseka)
        const prag = Math.max(Math.min(2, izrazi.length), Math.ceil(0.6 * izrazi.length));
        return vrstice
          .filter((v) => {
            // »po ceniku«, »v pogodbi«: vrsta dokumenta je pogosto samo v imenu datoteke
            const besede = vsebinaZaIskanje(`${v.ime} ${v.besedilo}`).match(/[\p{L}\p{N}]+/gu) ?? [];
            return izrazi.filter((i) => besede.some((b) => b.startsWith(i))).length >= prag;
          })
          .slice(0, najvec)
          .map((v) => ({ ...v, ime: cistoIme(v.ime) }));
      } finally {
        db.close();
      }
    } catch {
      return [];
    }
  });
  return { zadetki, neNajdem };
}

async function izprazniKazalo(root: string): Promise<void> {
  const glavna = path.join(root, DOKUMENTI_BAZA);
  if (!(await preveriDatoteko(glavna, true))) return;
  const db = await odpri(root);
  try {
    db.exec("DELETE FROM odseki; DELETE FROM datoteke; INSERT INTO odseki_fts(odseki_fts) VALUES ('rebuild');");
    db.exec("VACUUM");
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}

export async function stanjeDokumentov(token: string | null, dir?: string): Promise<NastavitveDokumentov & { datotek: number }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const n = await nastavitveDokumentov(root);
  const mapa = n.mapa ? await veljavnaMapa(n.mapa).catch(() => "") : "";
  return { ...n, datotek: mapa ? (await datotekeMape(mapa)).length : 0 };
}

/** Samo lastnik (seja): vklop/izklop in izbira mape (prazen niz = brez mape). */
export async function nastaviDokumente(token: string | null, vnos: { vklop?: unknown; mapa?: unknown }, dir?: string): Promise<NastavitveDokumentov & { datotek: number }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const prej = await nastavitveDokumentov(root);
  const vklopljen = typeof vnos?.vklop === "boolean" ? vnos.vklop : prej.vklopljen;
  let mapa = prej.mapa;
  if (typeof vnos?.mapa === "string") mapa = vnos.mapa.trim() ? await veljavnaMapa(vnos.mapa) : "";
  await writeJson(root, DOKUMENTI_NASTAVITVE, { vklopljen, mapa });
  // slepi pregled 56 (16): ob izklopu ali menjavi mape kazalo ne hrani vec vsebine starih dokumentov (izpeljan predpomnilnik Line)
  if (!vklopljen || mapa !== prej.mapa) await vVrsti(() => izprazniKazalo(root));
  return stanjeDokumentov(token, root);
}
