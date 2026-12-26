/**
 * Kaj Lina pocne v urejevalniku Zed, na lastnikovem telefonu (samo prikaz, brez ukazov).
 *
 * Agent v Zedu je locen proces, zato stanje pove prek mape podatkov: <podatki>/zed-delo/<id pogovora>.json (mapa 0700, datoteka 0600).
 * - zapisovalecDela tece v procesu agenta: zapise potezo, korak in utrip; skrivnosti in domaco pot zakrije ze pred zapisom.
 * - poveziZedSTelefonom tece v strezniku Line: datoteke bere kot nezaupane in jih pokaze kot tek »zed-<id>« po obstojeci podpisani poti
 *   (GET /agent-vprasanja). Pot projekta (cwd) na telefon nikoli ne gre, samo njeno zadnje ime.
 * Vrstice teka so dogovor s telefonom (ZedLine.kt): »Projekt: ...«, »Naloga: ...«, »Dela: <korak>« in »Čaka: <korak>«.
 * Tek »tece« samo med potezo: konec, utrip, starejsi od 60 s, ali mrtev proces ga koncajo (tek, ki tece, zadrzi tudi posodobitev Line).
 * Komentarji brez sumnikov.
 */
import { constants } from "node:fs";
import { chmod, lstat, mkdir, readdir, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { imaPosixDovoljenja } from "./platforma.server.ts";
import { resolveDataDir, writeJson } from "./store.server.ts";
import { zakrijZaPosiljanje } from "./varovala-agentov.ts";

const STANJA = ["dela", "caka", "konec"] as const;
export type DeloZed = {
  v: 1; id: string; cwd: string;
  /** Zacetek lastnikovega sporocila, brez skrivnosti. */
  naloga: string;
  /** Ena vrstica stanja (»Berem src/a.ts«), nikoli koda. */
  korak: string;
  stanje: (typeof STANJA)[number];
  /** Zacetek poteze in zadnji znak zivljenja (ms). */
  zacetek: number; utrip: number; pid: number;
};
export type ZapisDela = Pick<DeloZed, "id" | "cwd" | "naloga" | "korak" | "stanje">;

const MAPA = "zed-delo";
const ID = /^lina-[a-z0-9-]{1,60}$/;
/** Samo svoje ime: datoteka stanja ali ostanek njenega nedokoncanega zapisa (writeJson). */
const NASE_IME = /^(?:(lina-[a-z0-9-]{1,60})\.json|\.lina-[a-z0-9-]{1,60}\.json\.\d+\.[0-9a-f]{8}\.tmp)$/;
const NAJVEC_NALOGA = 200;
const NAJVEC_KORAK = 160;
const NAJVEC_POT = 4096;
/** Pot je lahko v JSON ubezna, zato je meja datoteke precej nad mejami polj. */
const NAJVEC_DATOTEKA_B = 32 * 1024;
const RAZMIK_ZAPISA_MS = 500;
const UTRIP_MS = 15_000;
const STARO_MS = 60_000;
const DAN_MS = 24 * 60 * 60_000;
/** Shramba tekov je skupna (20): pogovori v Zedu ne smejo izriniti tekov drugih nalog. */
const NAJVEC_ODPRTIH = 5;
/** Telefon dobi zadnjih 30 vrstic: projekt in naloga (2 vrstici) se ponovita, preden bi izpadla. */
const NAJVEC_KORAKOV_BREZ_GLAVE = 20;

/** Mape absolutne poti (Linux, Windows, file://): zakrivanje pozna samo domaco mapo, te na telefon ne gredo. Ime datoteke in pot od ~ ostaneta. */
const MAPE_POTI = /(?:file:\/{2,4}|(?<![\p{L}\p{N}_.~/…:-])\/(?=\/)|(?<![\p{L}\p{N}_.~/…-]))(?:[A-Za-z]:)?(?:[\\/][^\s\\/]+){1,40}(?=[\\/][^\s\\/])/gu;
/** Zakrije pred rezom: odrezan kljuc ne bi bil vec prepoznan. */
const kratko = (b: string, meja: number): string =>
  Array.from(zakrijZaPosiljanje(b, homedir()).besedilo.replace(MAPE_POTI, "…").replace(/\s+/g, " ").trim()).slice(0, meja).join("");

/* ------------------------------------------------------------------ proces agenta */

/** `zapisi` nikoli ne vrze in ne caka diska; `zapri` zivim pogovorom zapise konec in pocaka na zadnji zapis (pred process.exit). */
export function zapisovalecDela(root: string, o: { razmikMs?: number; utripMs?: number } = {}): { zapisi(d: ZapisDela): void; zapri(): Promise<void> } {
  const razmik = o.razmikMs ?? RAZMIK_ZAPISA_MS;
  const mapa = path.join(root, MAPA);
  const dela = new Map<string, DeloZed>();
  const cakajo = new Set<string>();
  let vrsta: Promise<void> = Promise.resolve();
  let casovnik: ReturnType<typeof setTimeout> | undefined;
  let zadnjic = -Infinity;
  let zaprt = false;
  let javljeno = false;

  const izprazni = async () => {
    for (const id of [...cakajo]) {
      cakajo.delete(id);
      const d = dela.get(id);
      if (!d) continue;
      if (d.stanje === "konec") dela.delete(id);
      try {
        await mkdir(mapa, { recursive: true, mode: 0o700 });
        if (!(await lstat(mapa)).isDirectory()) throw new Error("zed-delo ni mapa");
        if (imaPosixDovoljenja()) await chmod(mapa, 0o700);
        await writeJson(mapa, `${id}.json`, { ...d, utrip: Date.now() });
      } catch (e) {
        // prikaz ne sme ustaviti dela v Zedu; naslednji utrip poskusi znova
        if (!javljeno) console.error(`lina: stanja dela v Zedu ni mogoce zapisati: ${e instanceof Error ? e.message : String(e)}`);
        javljeno = true;
      }
    }
  };
  const sprozi = (id: string) => {
    cakajo.add(id);
    casovnik ??= setTimeout(() => {
      casovnik = undefined;
      zadnjic = performance.now();
      vrsta = vrsta.then(izprazni);
    }, Math.max(0, zadnjic + razmik - performance.now()));
  };
  const ura = setInterval(() => {
    for (const id of dela.keys()) sprozi(id);
  }, o.utripMs ?? UTRIP_MS);
  ura.unref();

  return {
    zapisi(d) {
      try {
        if (zaprt || !ID.test(d.id)) return;
        const prej = dela.get(d.id);
        dela.set(d.id, {
          v: 1, id: d.id, cwd: d.cwd, naloga: kratko(d.naloga, NAJVEC_NALOGA), korak: kratko(/[^\r\n]+/.exec(d.korak)?.[0] ?? "", NAJVEC_KORAK),
          stanje: d.stanje, zacetek: prej && prej.stanje !== "konec" ? prej.zacetek : Date.now(), utrip: 0, pid: process.pid,
        });
        sprozi(d.id);
      } catch {
        // napacen vnos: brez prikaza, delo v Zedu tece naprej
      }
    },
    async zapri() {
      if (!zaprt) {
        zaprt = true;
        clearInterval(ura);
        clearTimeout(casovnik);
        for (const [id, d] of dela) {
          d.stanje = "konec";
          cakajo.add(id);
        }
        vrsta = vrsta.then(izprazni);
      }
      await vrsta;
    },
  };
}

/* ------------------------------------------------------------------ streznik Line */

const jeNiz = (v: unknown, najvec: number): v is string => typeof v === "string" && v.length <= najvec;
const jeCelo = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/** Nezaupana vsebina: natancni tipi in id, enak imenu datoteke; sicer null. Pid je pozitiven (0 in negativni pomenijo skupino procesov). */
function razberi(besedilo: string, id: string): DeloZed | null {
  const x = JSON.parse(besedilo) as Record<string, unknown> | null;
  if (!x || x.v !== 1 || x.id !== id || !jeNiz(x.cwd, NAJVEC_POT) || !path.isAbsolute(x.cwd) || !jeNiz(x.naloga, 2 * NAJVEC_NALOGA) || !jeNiz(x.korak, 2 * NAJVEC_KORAK)) return null;
  const stanje = STANJA.find((s) => s === x.stanje);
  if (!stanje || !jeCelo(x.zacetek) || !jeCelo(x.utrip) || !jeCelo(x.pid)) return null;
  return { v: 1, id, cwd: x.cwd, naloga: x.naloga, korak: x.korak, stanje, zacetek: x.zacetek, utrip: x.utrip, pid: x.pid };
}

async function preberi(pot: string, id: string): Promise<DeloZed | null> {
  const f = await odpriBrezPovezave(pot, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    if (!(await f.stat()).isFile()) return null;
    // vec se nikoli ne prebere; odrezan JSON je neveljaven
    const b = Buffer.alloc(NAJVEC_DATOTEKA_B);
    const { bytesRead } = await f.read(b, 0, b.length, 0);
    return razberi(b.toString("utf8", 0, bytesRead), id);
  } finally {
    await f.close();
  }
}

function zivProces(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Kaj je telefon o odprtem teku ze dobil. */
type Odprt = { glava: string; korak: string; korakov: number };
const zveze = new Map<string, () => void>();

/** Priklop ob zagonu programa (en na mapo podatkov, ponovljen ne naredi nicesar); vrne odklop, ki odprte teke konca. */
export async function poveziZedSTelefonom(
  dir: string, o: { aktivnoMs?: number; mirnoMs?: number; zdaj?: () => number; ziv?: (pid: number) => boolean } = {},
): Promise<() => void> {
  const root = resolveDataDir(dir);
  // sele tu: proces agenta v Zedu shrambe vprasanj ne potrebuje
  const { koncajTekVLini, odpriTekVLini, vrsticaTekaVLini } = await import("./vprasanja-agentov.server.ts");
  const prej = zveze.get(root);
  if (prej) return prej;
  const mapa = path.join(root, MAPA);
  const zdaj = o.zdaj ?? Date.now;
  const ziv = o.ziv ?? zivProces;
  const odprti = new Map<string, Odprt>();
  let ura: ReturnType<typeof setTimeout> | undefined;
  let odklopljen = false;

  const koncaj = (id: string, ok: boolean) => {
    odprti.delete(id);
    koncajTekVLini(root, `zed-${id}`, ok);
  };

  const pokazi = (d: DeloZed) => {
    const tek = `zed-${d.id}`;
    const vrstica = (b: string) => vrsticaTekaVLini(root, tek, zakrijZaPosiljanje(b, homedir()).besedilo.replace(/\s+/g, " "));
    let t = odprti.get(d.id);
    if (!t) {
      odprti.set(d.id, (t = { glava: "", korak: "", korakov: 0 }));
      // brez mape: na telefon bi sla cela in nezakrita
      odpriTekVLini(root, tek, "", false);
    }
    const glava = `${d.cwd}\n${d.naloga}`;
    const korak = `${d.stanje === "caka" ? "Čaka" : "Dela"}: ${d.korak}`;
    // primerja se vsebina, ne datoteka: utrip jo prepise vsakih 15 s
    if (glava === t.glava && korak === t.korak) return;
    if (glava !== t.glava || t.korakov >= NAJVEC_KORAKOV_BREZ_GLAVE) {
      vrstica(`Projekt: ${path.basename(d.cwd)}`);
      vrstica(`Naloga: ${d.naloga}`);
      t.korakov = 0;
    }
    vrstica(korak);
    t.korakov++;
    t.glava = glava;
    t.korak = korak;
  };

  const pregled = async () => {
    const aktivna: DeloZed[] = [];
    const koncana = new Set<string>();
    const jeMapa = await lstat(mapa).then((s) => s.isDirectory(), () => false);
    for (const ime of jeMapa ? await readdir(mapa) : []) {
      const m = NASE_IME.exec(ime);
      const pot = path.join(mapa, ime);
      const st = m && (await lstat(pot).catch(() => null));
      if (!st || !st.isFile()) continue;
      if (zdaj() - st.mtimeMs > DAN_MS) {
        await unlink(pot).catch(() => undefined);
        continue;
      }
      const d = m[1] ? await preberi(pot, m[1]).catch(() => null) : null;
      if (!d) continue;
      if (d.stanje === "konec") koncana.add(d.id);
      else if (Math.abs(zdaj() - d.utrip) <= STARO_MS && ziv(d.pid)) aktivna.push(d);
    }
    if (odklopljen) return;
    const vidna = aktivna.sort((a, b) => b.zacetek - a.zacetek).slice(0, NAJVEC_ODPRTIH);
    for (const id of [...odprti.keys()]) if (!vidna.some((d) => d.id === id)) koncaj(id, koncana.has(id));
    for (const d of vidna) pokazi(d);
  };

  const krog = async () => {
    // neberljiva mapa ne sme pustiti teka, ki »tece« brez dokaza
    await pregled().catch(() => [...odprti.keys()].forEach((id) => koncaj(id, false)));
    if (odklopljen) return;
    // fs.watch ni zanesljiv na vseh diskih; brez dela v Zedu se pogleda redkeje
    ura = setTimeout(() => void krog(), odprti.size ? (o.aktivnoMs ?? 3000) : (o.mirnoMs ?? 10_000));
    ura.unref();
  };

  const odklopi = () => {
    odklopljen = true;
    clearTimeout(ura);
    for (const id of [...odprti.keys()]) koncaj(id, false);
    if (zveze.get(root) === odklopi) zveze.delete(root);
  };
  zveze.set(root, odklopi);
  void krog();
  return odklopi;
}
