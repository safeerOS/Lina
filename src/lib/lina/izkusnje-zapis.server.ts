/**
 * NALOGA-57 (lastnik 29. 11. 2026: »podatke zapisuje v binarno datoteko, kar ze znamo ... podatkov ne rabi posiljati v oblak«):
 * binarni zapis izkusenj v izkusnje.sqlite. Format je SQLite po vzorcu samoucenje/spomin-baza (odlocitev 21. 11. 2026: binarna
 * datoteka Line je SQLite, ne lasten format), LOCENA datoteka, da je pozabiVse samoucenja in njegova meja ne pobriseta.
 *
 * - Glava z razlicico: SQLite + PRAGMA application_id (LIZK) + user_version 1; tuj program ali druga razlicica = zavrnjeno, nikoli prepisano.
 * - Samo dodajanje (INSERT); vrtenje: nad mejo zapisov ali velikosti se brisejo najstarejsi zapisi.
 * - Kontrolna vsota CRC32 na zapis (kanonicna polja); pokvarjen zapis se pri branju preskoci in presteje.
 * - Samo strukturirana polja in kode (imena orodij iz registra, stevila, nastevanja) - nikoli vsebina pogovora, cilj ali besedilo
 *   modela/orodja. Vsako polje se preveri ob zapisu IN ob branju (datoteko lahko podtakne tretji).
 * - Dovoljenja 0600, brez sledenja simbolni povezavi. Brez omrezja (preizkus naloga-57-brez-omrezja.test.ts).
 * - NALOGA-65: druga tabela `uporabe` (uporaba skila ali naucene vescine z izidom) v ISTI datoteki; nastane z IF NOT EXISTS, zato
 *   datoteka razlicice 1 ostane veljavna (user_version se ne spremeni, stara koda tabelo prezre). Enaka pravila: samo kode, CRC, meja.
 */
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { crc32 } from "node:zlib";
import { resolveDataDir } from "./store.server.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { jeZasedenoUstvarjanje } from "./platforma.server.ts";

export const IZKUSNJE_DATOTEKA = "izkusnje.sqlite";
/** 'LIZK' (Lina izkusnje) - application_id v glavi SQLite. */
export const IZKUSNJE_APP_ID = 0x4c495a4b;
export const IZKUSNJE_RAZLICICA = 1;
export const NAJVEC_ZAPISOV = 20000;
export const IZKUSNJE_MEJA_B = 8 * 1024 * 1024;
export const NAJVEC_UPORAB = 20000;

const SQLITE_GLAVA = Buffer.from("SQLite format 3\0", "ascii");
const O_VARNO = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

export class IzkusnjeNeveljavne extends Error {
  constructor(m = "Datoteka izkusenj ni veljavna (tuj program, druga razlicica ali ni obicajna datoteka).") {
    super(m);
    this.name = "IzkusnjeNeveljavne";
  }
}

export type IzidIzkusnje = "uspeh" | "neuspeh" | "nepopolno";
export type Krak = "" | "z" | "brez" | "s";

/** En zapis. Vsa polja so kode ali stevila; nobeno ne nosi besedila modela, orodja ali lastnika. */
export type ZapisIzkusnje = {
  cas: number;
  /** id naloge orkestratorja (o-<16 hex>) ali prazno */
  naloga: string;
  /** normiran tip naloge [a-z0-9-] */
  tip: string;
  stopnja: "preprosto" | "srednje" | "zahtevno";
  /** ponudnik|model ali »neznano« */
  mozgani: string;
  /** zaporedje orodij (samo imena iz registra), najvec 8 */
  veriga: string[];
  izid: IzidIzkusnje;
  /** koda razloga ustavitve [a-z0-9-] */
  razlog: string;
  koraki: number;
  ms: number;
  zetoni: number;
  /** razred cene modela 0..4 (oceniModel; cenika ni) */
  cena: number;
  jezik: "sl" | "en" | "drugo";
  /** 1 = v kontekstu je bilo znanje/izkusnja/naucena vescina */
  znanje: 0 | 1;
  /** naloga je bila okuzena (vbrizg v izidu orodja) - analiza jo izpusti */
  okuzeno: 0 | 1;
  /** id vescine (k-<12 hex>) v preizkusu A/B ali sprejete; prazno = brez */
  kandidat: string;
  /** z = s kandidatom (A/B), brez = brez kandidata (A/B), s = sprejeta vescina uporabljena, prazno = izhodisce */
  krak: Krak;
};

/** NALOGA-65: ena uporaba skila lastnika (ime) ali naucene vescine (k-id) z izidom. Samo kode in stevila. */
export type UporabaSkila = {
  cas: number;
  vir: "orkestrator" | "pogovor";
  /** ime skila lastnika [a-z0-9-] ali id naucene vescine k-<12 hex> */
  skil: string;
  /** razlicica skila (glava SKILL.md) ali naucene vescine */
  razlicica: number;
  /** id naloge orkestratorja ali prazno (pogovor) */
  naloga: string;
  izid: IzidIzkusnje;
  /** lastnik je popravil Lino ali zavrnil predlagano dejanje */
  popravek: 0 | 1;
  /** lastnik je nalogo ustavil (preklic) */
  razveljavitev: 0 | 1;
  /** krak poskusa nove razlicice: stara, nova ali prazno (ni poskusa) */
  krak: "" | "stara" | "nova";
  /** koda razloga izida [a-z0-9-] (npr. koraki, cas, popravek, zavrnjeno, preklic, dosezeno) */
  razlog: string;
};
const SKIL = /^(k-[a-f0-9]{12}|[a-z0-9][a-z0-9-]{0,62})$/;
/** Razlogi ustavitve naloge, ki niso krivda vescine (enako kot NI_KRIVDA_VESCINE v kalibracija-skilov.ts, razen »zavrnjeno«). */
const RAZLOGI_NALOGE = new Set(["izklopljeno", "nadgradnja", "varnost", "rok-pomocnika", "dnevna-meja"]);
/**
 * Generacija brisanja na podatkovno mapo: »Pozabi vse« jo poveca v ISTI vrsti kot zapis, zato zapis, ki ga je nekdo pripravil pred
 * brisanjem (cakajoci odgovor, tekoca naloga), po brisanju ne pride v datoteko (slepi pregled 65 krog 3 #2).
 */
const generacije = new Map<string, number>();
export const generacijaIzkusenj = (dir?: string) => generacije.get(resolveDataDir(dir)) ?? 0;
const VIRI = new Set(["orkestrator", "pogovor"]);
const KRAKI_RAZLICICE = new Set(["", "stara", "nova"]);

const IME_ORODJA = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const KODA = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MOZGANI = /^(neznano|[a-z0-9-]{2,24}\|[A-Za-z0-9._:/@-]{1,100})$/;
/** id mozganov (ponudnik|model), ki ga zapis sprejme; drugacen id orkestrator zapise kot »neznano« (zapis se ne izgubi). */
export const jeIdMozganov = (m: string) => MOZGANI.test(m);
const NALOGA = /^(|o-[a-f0-9]{16})$/;
const KANDIDAT = /^(|k-[a-f0-9]{12})$/;
const STOPNJE = new Set(["preprosto", "srednje", "zahtevno"]);
const IZIDI = new Set(["uspeh", "neuspeh", "nepopolno"]);
const JEZIKI = new Set(["sl", "en", "drugo"]);
const KRAKI = new Set(["", "z", "brez", "s"]);
const cel = (n: unknown, najvec: number): number | null => (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= najvec ? n : null);

/** Preveri in normira zapis; null = zavrnjen (nobeno polje ne sme biti prosto besedilo). */
export function veljavenZapis(z: unknown): ZapisIzkusnje | null {
  if (!z || typeof z !== "object") return null;
  const v = z as Record<string, unknown>;
  const veriga = Array.isArray(v.veriga) ? v.veriga : null;
  if (!veriga || veriga.length > 8 || !veriga.every((x) => typeof x === "string" && IME_ORODJA.test(x))) return null;
  const s = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : null);
  const naloga = s("naloga"), tip = s("tip"), stopnja = s("stopnja"), mozgani = s("mozgani"), izid = s("izid"), razlog = s("razlog");
  const jezik = s("jezik"), kandidat = s("kandidat"), krak = s("krak");
  const cas = cel(v.cas, 1e14), koraki = cel(v.koraki, 1e6), ms = cel(v.ms, 1e10), zetoni = cel(v.zetoni, 1e10), cena = cel(v.cena, 4);
  if (naloga === null || !NALOGA.test(naloga) || tip === null || !KODA.test(tip) || stopnja === null || !STOPNJE.has(stopnja)) return null;
  if (mozgani === null || !MOZGANI.test(mozgani) || izid === null || !IZIDI.has(izid) || razlog === null || !KODA.test(razlog)) return null;
  if (jezik === null || !JEZIKI.has(jezik) || kandidat === null || !KANDIDAT.test(kandidat) || krak === null || !KRAKI.has(krak)) return null;
  if ((krak === "") !== (kandidat === "")) return null;
  if (cas === null || koraki === null || ms === null || zetoni === null || cena === null) return null;
  if ((v.znanje !== 0 && v.znanje !== 1) || (v.okuzeno !== 0 && v.okuzeno !== 1)) return null;
  return {
    cas, naloga, tip, stopnja: stopnja as ZapisIzkusnje["stopnja"], mozgani, veriga: [...veriga] as string[], izid: izid as IzidIzkusnje, razlog,
    koraki, ms, zetoni, cena, jezik: jezik as ZapisIzkusnje["jezik"], znanje: v.znanje, okuzeno: v.okuzeno, kandidat, krak: krak as Krak,
  };
}

/** Preveri uporabo skila; null = zavrnjena. */
export function veljavnaUporaba(z: unknown): UporabaSkila | null {
  if (!z || typeof z !== "object") return null;
  const v = z as Record<string, unknown>;
  const cas = cel(v.cas, 1e14), razlicica = cel(v.razlicica, 1e6);
  if (cas === null || razlicica === null || razlicica < 1) return null;
  if (typeof v.vir !== "string" || !VIRI.has(v.vir) || typeof v.skil !== "string" || !SKIL.test(v.skil)) return null;
  if (typeof v.naloga !== "string" || !NALOGA.test(v.naloga) || typeof v.izid !== "string" || !IZIDI.has(v.izid)) return null;
  if (typeof v.krak !== "string" || !KRAKI_RAZLICICE.has(v.krak)) return null;
  if ((v.popravek !== 0 && v.popravek !== 1) || (v.razveljavitev !== 0 && v.razveljavitev !== 1)) return null;
  if (typeof v.razlog !== "string" || !KODA.test(v.razlog)) return null;
  // slepi pregled 65 krog 3 #4: razlog, ki ga kalibracija izpusti, mora ustrezati viru in izidu (podtaknjena vrstica ne skrije neuspeha)
  if (v.razlog === "zavrnjeno" && !(v.vir === "pogovor" && v.izid === "nepopolno" && v.popravek === 0)) return null;
  if (RAZLOGI_NALOGE.has(v.razlog) && v.vir !== "orkestrator") return null;
  return { cas, vir: v.vir as UporabaSkila["vir"], skil: v.skil, razlicica, naloga: v.naloga, izid: v.izid as IzidIzkusnje, popravek: v.popravek, razveljavitev: v.razveljavitev, krak: v.krak as UporabaSkila["krak"], razlog: v.razlog };
}
const kanonicnoUporabe = (u: UporabaSkila) => JSON.stringify([u.cas, u.vir, u.skil, u.razlicica, u.naloga, u.izid, u.popravek, u.razveljavitev, u.krak, u.razlog]);
export const vsotaUporabe = (u: UporabaSkila): number => crc32(Buffer.from(kanonicnoUporabe(u), "utf8")) >>> 0;
function uporabaIzKanonicne(podatki: string): UporabaSkila | null {
  let a: unknown;
  try {
    a = JSON.parse(podatki);
  } catch {
    return null;
  }
  if (!Array.isArray(a) || a.length !== 10) return null;
  const [cas, vir, skil, razlicica, naloga, izid, popravek, razveljavitev, krak, razlog] = a;
  return veljavnaUporaba({ cas, vir, skil, razlicica, naloga, izid, popravek, razveljavitev, krak, razlog });
}

/** Kanonicna oblika za kontrolno vsoto (vrstni red polj je del formata razlicice 1). */
function kanonicno(z: ZapisIzkusnje): string {
  return JSON.stringify([z.cas, z.naloga, z.tip, z.stopnja, z.mozgani, z.veriga.join(">"), z.izid, z.razlog, z.koraki, z.ms, z.zetoni, z.cena, z.jezik, z.znanje, z.okuzeno, z.kandidat, z.krak]);
}
export const vsotaZapisa = (z: ZapisIzkusnje): number => crc32(Buffer.from(kanonicno(z), "utf8")) >>> 0;

type SqliteModul = { DatabaseSync: new (location: string) => DatabaseSync };
async function naloziSqlite(): Promise<SqliteModul> {
  return (await import("node:sqlite")) as unknown as SqliteModul;
}

let vrsta: Promise<unknown> = Promise.resolve();
function vVrsti<T>(f: () => Promise<T>): Promise<T> {
  const n = vrsta.then(f, f);
  vrsta = n.catch(() => undefined);
  return n;
}

/** Obicajna datoteka (brez simbolne povezave), 0600, glava SQLite. */
async function preveri(pot: string, glava: boolean): Promise<{ obstaja: boolean; velikost: number }> {
  let st;
  try {
    st = await lstat(pot);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { obstaja: false, velikost: 0 };
    throw e;
  }
  if (!st.isFile()) throw new IzkusnjeNeveljavne();
  const h = await odpriBrezPovezave(pot, O_VARNO);
  try {
    const st2 = await h.stat();
    if (!st2.isFile() || st2.ino !== st.ino) throw new IzkusnjeNeveljavne();
    await h.chmod(0o600).catch(() => undefined);
    if (glava && st2.size > 0) {
      const g = Buffer.alloc(SQLITE_GLAVA.length);
      const { bytesRead } = await h.read(g, 0, g.length, 0);
      if (bytesRead < g.length || !g.equals(SQLITE_GLAVA)) throw new IzkusnjeNeveljavne();
    }
    return { obstaja: true, velikost: st2.size };
  } finally {
    await h.close().catch(() => undefined);
  }
}

const poti = (root: string) => {
  const g = path.join(root, IZKUSNJE_DATOTEKA);
  return [g, `${g}-wal`, `${g}-shm`] as const;
};

async function odpri(root: string, ustvari: boolean): Promise<DatabaseSync | null> {
  const [glavna, wal, shm] = poti(root);
  const s = await preveri(glavna, true);
  await preveri(wal, false);
  await preveri(shm, false);
  if (!s.obstaja && !ustvari) return null;
  const { DatabaseSync } = await naloziSqlite();
  if (!s.obstaja) {
    // slepi pregled 57 #9: drug proces jo je ustvaril vmes - nadaljuj (glava se preveri spodaj)
    try {
      await (await open(glavna, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600)).close();
    } catch (e) {
      if (!jeZasedenoUstvarjanje((e as NodeJS.ErrnoException).code)) throw e; // NALOGA-106: na Windows tudi EPERM (ime v brisanju), kot NALOGA-97 a4
      await preveri(glavna, true);
    }
  }
  const db = new DatabaseSync(glavna);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const app = Number((db.prepare("PRAGMA application_id").get() as Record<string, unknown>).application_id);
    const raz = Number((db.prepare("PRAGMA user_version").get() as Record<string, unknown>).user_version);
    const prazna = Number((db.prepare("SELECT count(*) AS n FROM sqlite_master").get() as { n: number }).n) === 0;
    if (prazna && app === 0 && raz === 0) {
      db.exec(`PRAGMA journal_mode = WAL;
        PRAGMA application_id = ${IZKUSNJE_APP_ID};
        PRAGMA user_version = ${IZKUSNJE_RAZLICICA};
        CREATE TABLE zapisi (id INTEGER PRIMARY KEY AUTOINCREMENT, podatki TEXT NOT NULL, vsota INTEGER NOT NULL);`);
    } else if (app !== IZKUSNJE_APP_ID || raz !== IZKUSNJE_RAZLICICA) {
      throw new IzkusnjeNeveljavne();
    }
    // NALOGA-65: tudi v obstojeci datoteki razlicice 1 (iz naloge 57); samo pri pisanju (slepi pregled 65 #10: branje ne pise)
    if (ustvari) db.exec("CREATE TABLE IF NOT EXISTS uporabe (id INTEGER PRIMARY KEY AUTOINCREMENT, vir TEXT NOT NULL, podatki TEXT NOT NULL, vsota INTEGER NOT NULL);");
  } catch (e) {
    try {
      db.close();
    } catch {
      /* ze zaprto */
    }
    if (e instanceof IzkusnjeNeveljavne) throw e;
    const m = `${(e as Error)?.message ?? ""}`.toLowerCase();
    if (m.includes("malformed") || m.includes("not a database") || m.includes("corrupt")) throw new IzkusnjeNeveljavne();
    throw e;
  }
  return db;
}

async function velikost(root: string): Promise<number> {
  let n = 0;
  for (const p of poti(root)) n += (await preveri(p, false)).velikost;
  return n;
}

export type MoznostiZapisa = { dir?: string; najvec?: number; mejaB?: number; /** zapisi samo, ce od te generacije ni bilo brisanja */ generacija?: number };

const imaUporabe = (db: DatabaseSync) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'uporabe'").get();

/**
 * Meja vrstic (zapisi skupaj, uporabe po viru) in meja velikosti datoteke: ob preseganju gre ven najstarejsa cetrtina tabele, ki zaseda
 * VEC prostora (slepi pregled 65 #10: rast uporab ne sme brisati izkusenj, ce jih je manj). WAL se skrci ob checkpoint.
 */
async function obrezi(db: DatabaseSync, root: string, tabela: "zapisi" | "uporabe", najvec: number, mejaB?: number, vir?: string): Promise<void> {
  if (tabela === "zapisi") db.prepare("DELETE FROM zapisi WHERE id <= (SELECT max(id) FROM zapisi) - ?").run(Math.max(1, najvec));
  else db.prepare("DELETE FROM uporabe WHERE vir = ? AND id IN (SELECT id FROM uporabe WHERE vir = ? ORDER BY id DESC LIMIT -1 OFFSET ?)").run(vir ?? "", vir ?? "", Math.max(1, najvec));
  if ((await velikost(root)) > (mejaB ?? IZKUSNJE_MEJA_B)) {
    const bajtov = (t: string) => Number((db.prepare(`SELECT coalesce(sum(length(podatki)), 0) AS b FROM ${t}`).get() as { b: number }).b);
    if (imaUporabe(db) && bajtov("uporabe") > bajtov("zapisi")) {
      // v tabeli uporabe samo vir, ki zaseda vec (pogovor ne izrine uporab nalog - slepi pregled 65 krog 2 #10)
      const v = db.prepare("SELECT vir, count(*) AS n FROM uporabe GROUP BY vir ORDER BY sum(length(podatki)) DESC LIMIT 1").get() as { vir: string; n: number };
      db.prepare("DELETE FROM uporabe WHERE id IN (SELECT id FROM uporabe WHERE vir = ? ORDER BY id LIMIT ?)").run(v.vir, Math.max(1, Math.floor(Number(v.n) / 4)));
    } else {
      const n = Number((db.prepare("SELECT count(*) AS n FROM zapisi").get() as { n: number }).n);
      if (n > 0) db.prepare("DELETE FROM zapisi WHERE id IN (SELECT id FROM zapisi ORDER BY id LIMIT ?)").run(Math.max(1, Math.floor(n / 4)));
    }
    db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
  }
}

/**
 * NALOGA-65: doda uporabe skila v eni transakciji (samo dodajanje, meja NAJVEC_UPORAB na VIR: pogovor ne izrine uporab nalog -
 * slepi pregled 65 #3). Vse uporabe v klicu morajo biti istega vira. false = zavrnjena (neveljavno polje).
 */
export function dodajUporabe(uporabe: readonly UporabaSkila[], o: MoznostiZapisa = {}): Promise<boolean> {
  return vVrsti(async () => {
    const u = uporabe.map(veljavnaUporaba);
    if (!u.length || u.some((x) => x === null) || new Set(u.map((x) => x!.vir)).size !== 1) return false;
    const root = resolveDataDir(o.dir);
    if (o.generacija !== undefined && o.generacija !== (generacije.get(root) ?? 0)) return false;
    const db = (await odpri(root, true))!;
    try {
      const st = db.prepare("INSERT INTO uporabe (vir, podatki, vsota) VALUES (?, ?, ?)");
      db.exec("BEGIN");
      try {
        for (const x of u as UporabaSkila[]) st.run(x.vir, kanonicnoUporabe(x), vsotaUporabe(x));
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      await obrezi(db, root, "uporabe", o.najvec ?? NAJVEC_UPORAB, o.mejaB, u[0]!.vir);
      return true;
    } finally {
      db.close();
    }
  });
}

/** Zadnjih `najvec` uporab enega vira (od najstarejse); pokvarjene ali z napacnim virom preskocene in prestete. */
export function preberiUporabe(o: { dir?: string; najvec?: number; vir: UporabaSkila["vir"] }): Promise<{ uporabe: UporabaSkila[]; preskocenih: number }> {
  return vVrsti(async () => {
    const db = await odpri(resolveDataDir(o.dir), false);
    if (!db) return { uporabe: [], preskocenih: 0 };
    try {
      if (!imaUporabe(db)) return { uporabe: [], preskocenih: 0 };
      const vrstice = db.prepare("SELECT podatki, vsota FROM uporabe WHERE vir = ? ORDER BY id DESC LIMIT ?").all(o.vir, Math.max(1, Math.min(o.najvec ?? 5000, NAJVEC_UPORAB))) as Array<{ podatki: unknown; vsota: unknown }>;
      const uporabe: UporabaSkila[] = [];
      let preskocenih = 0;
      for (const v of vrstice.reverse()) {
        const u = typeof v.podatki === "string" ? uporabaIzKanonicne(v.podatki) : null;
        if (u && u.vir === o.vir && kanonicnoUporabe(u) === v.podatki && Number(v.vsota) === vsotaUporabe(u)) uporabe.push(u);
        else preskocenih += 1;
      }
      return { uporabe, preskocenih };
    } finally {
      db.close();
    }
  });
}

/** Doda en zapis (samo dodajanje) in zavrti najstarejse nad mejo. false = zapis zavrnjen (neveljavno polje). */
export function dodajIzkusnjo(zapis: ZapisIzkusnje, o: MoznostiZapisa = {}): Promise<boolean> {
  return vVrsti(async () => {
    const z = veljavenZapis(zapis);
    if (!z) return false;
    const root = resolveDataDir(o.dir);
    // naloga 87 (R3-13): naloga, ki se konca po »Pozabi vse«, zapisa ne vrne (kot dodajUporabe)
    if (o.generacija !== undefined && o.generacija !== (generacije.get(root) ?? 0)) return false;
    const db = (await odpri(root, true))!;
    try {
      db.prepare("INSERT INTO zapisi (podatki, vsota) VALUES (?, ?)").run(kanonicno(z), vsotaZapisa(z));
      await obrezi(db, root, "zapisi", o.najvec ?? NAJVEC_ZAPISOV, o.mejaB);
      return true;
    } finally {
      db.close();
    }
  });
}

function izKanonicnega(podatki: string): ZapisIzkusnje | null {
  let a: unknown;
  try {
    a = JSON.parse(podatki);
  } catch {
    return null;
  }
  if (!Array.isArray(a) || a.length !== 17 || typeof a[5] !== "string") return null;
  const [cas, naloga, tip, stopnja, mozgani, veriga, izid, razlog, koraki, ms, zetoni, cena, jezik, znanje, okuzeno, kandidat, krak] = a;
  return veljavenZapis({ cas, naloga, tip, stopnja, mozgani, veriga: veriga ? (veriga as string).split(">") : [], izid, razlog, koraki, ms, zetoni, cena, jezik, znanje, okuzeno, kandidat, krak });
}

/** Zadnjih `najvec` zapisov (od najstarejsega). Zapis z napacno vsoto ali poljem se preskoci in presteje. */
export function preberiIzkusnje(o: { dir?: string; najvec?: number } = {}): Promise<{ zapisi: ZapisIzkusnje[]; preskocenih: number }> {
  return vVrsti(async () => {
    const db = await odpri(resolveDataDir(o.dir), false);
    if (!db) return { zapisi: [], preskocenih: 0 };
    try {
      const vrstice = db.prepare("SELECT podatki, vsota FROM zapisi ORDER BY id DESC LIMIT ?").all(Math.max(1, Math.min(o.najvec ?? 5000, NAJVEC_ZAPISOV))) as Array<{ podatki: unknown; vsota: unknown }>;
      const zapisi: ZapisIzkusnje[] = [];
      let preskocenih = 0;
      for (const v of vrstice.reverse()) {
        const z = typeof v.podatki === "string" ? izKanonicnega(v.podatki) : null;
        if (z && kanonicno(z) === v.podatki && Number(v.vsota) === vsotaZapisa(z)) zapisi.push(z);
        else preskocenih += 1;
      }
      return { zapisi, preskocenih };
    } finally {
      db.close();
    }
  });
}

/** Lastnikov izbris vseh izkusenj in uporab skilov (vrstice; datoteka ostane z glavo). */
export function pozabiIzkusnje(o: { dir?: string } = {}): Promise<number> {
  return vVrsti(async () => {
    generacije.set(resolveDataDir(o.dir), (generacije.get(resolveDataDir(o.dir)) ?? 0) + 1);
    const db = await odpri(resolveDataDir(o.dir), false);
    if (!db) return 0;
    try {
      const r = db.prepare("DELETE FROM zapisi").run();
      if (imaUporabe(db)) db.prepare("DELETE FROM uporabe").run();
      db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
      return Number(r.changes);
    } finally {
      db.close();
    }
  });
}
