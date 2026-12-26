/**
 * Kaj Lina pocne v urejevalniku Zed, na lastnikovem telefonu (samo prikaz, brez ukazov).
 *
 * Agent v Zedu je locen proces, zato stanje pove prek mape podatkov: <podatki>/zed-delo/<id pogovora>.json (mapa 0700, datoteka 0600).
 * - zapisovalecDela tece v procesu agenta: zapise potezo, korak in utrip; skrivnosti in domaco pot zakrije ze pred zapisom.
 * - poveziZedSTelefonom tece v strezniku Line: datoteke bere kot nezaupane in jih pokaze na enem od 5 stalnih mest »zed-lina-1« do
 *   »zed-lina-5« po obstojeci podpisani poti (GET /agent-vprasanja). Pot projekta (cwd) na telefon nikoli ne gre, samo njeno zadnje ime.
 * Vrstice teka so dogovor s telefonom (ZedLine.kt): »Projekt: ...«, »Naloga: ...«, »Dela: <korak>« in »Čaka: <korak>«. Predpone so v vsakem
 * jeziku iste (okno jih prevede, zed-vrstica.ts), korak je v jeziku vmesnika.
 * Tek »tece« samo med potezo: konec, utrip, starejsi od 60 s, ali mrtev proces ga koncajo (tek, ki tece, zadrzi tudi posodobitev Line).
 * Komentarji brez sumnikov.
 */
import { constants } from "node:fs";
import { chmod, lstat, mkdir, readdir, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { razresiJezikUporabnika } from "./jezik.server.ts";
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
  /** Samo ob »caka«: od kdaj (ms) dovoljenje caka. */
  cakaOd?: number;
};
/** korak in korakEn sta isti korak v obeh jezikih; zapise se tisti v jeziku vmesnika. */
export type ZapisDela = Pick<DeloZed, "id" | "cwd" | "naloga" | "korak" | "stanje"> & { korakEn: string };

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
/** Shramba tekov je skupna (20): pogovori v Zedu ne smejo izriniti tekov drugih nalog, zato imajo tudi koncani samo teh 5 mest. */
const NAJVEC_ODPRTIH = 5;
/** Dovoljenje, ki caka dlje, ne pomeni, da lastnik dela: posodobitve Line ne zadrzuje vec (v Zedu caka naprej). */
const DOLGO_CAKA_MS = 15 * 60_000;
/** Telefon dobi zadnjih 30 vrstic: projekt in naloga (2 vrstici) se ponovita, preden bi izpadla. */
const NAJVEC_KORAKOV_BREZ_GLAVE = 20;

/** Mape absolutne poti (Linux, Windows, file://): zakrivanje pozna samo domaco mapo, te na telefon ne gredo. Ime datoteke in pot od ~ ostaneta. */
const MAPE_POTI = /(?:file:\/{2,4}|(?<![\p{L}\p{N}_.~/…:-])\/(?=\/)|(?<![\p{L}\p{N}_.~/…-]))(?:[A-Za-z]:)?(?:[\\/][^\s\\/]+)+(?=[\\/][^\s\\/])/gu;
const zakrij = (b: string): string => zakrijZaPosiljanje(b, homedir()).besedilo.replace(MAPE_POTI, "…").replace(/\s+/g, " ");
/** Zakrije pred rezom: odrezan kljuc ne bi bil vec prepoznan. */
const kratko = (b: string, meja: number): string => Array.from(zakrij(b).trim()).slice(0, meja).join("");

/* ------------------------------------------------------------------ proces agenta */

/** `zapisi` nikoli ne vrze in ne caka diska; `zapri` zivim pogovorom zapise konec in pocaka na zadnji zapis (pred process.exit). */
export function zapisovalecDela(root: string, o: { razmikMs?: number; utripMs?: number; jezik?: () => Promise<"sl" | "en"> } = {}): { zapisi(d: ZapisDela): void; zapri(): Promise<void> } {
  const razmik = o.razmikMs ?? RAZMIK_ZAPISA_MS;
  const mapa = path.join(root, MAPA);
  const jezik = o.jezik ?? (() => razresiJezikUporabnika(root));
  const dela = new Map<string, DeloZed & { korakEn: string }>();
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
      try {
        await mkdir(mapa, { recursive: true, mode: 0o700 });
        if (!(await lstat(mapa)).isDirectory()) throw new Error("zed-delo ni mapa");
        if (imaPosixDovoljenja()) await chmod(mapa, 0o700);
        // jezik ob vsakem zapisu: sprememba v Nastavitvah velja brez ponovnega zagona Zeda
        const { korakEn, ...zapis } = d;
        if ((await jezik().catch(() => "sl")) === "en") zapis.korak = korakEn;
        await writeJson(mapa, `${id}.json`, { ...zapis, utrip: Date.now() });
        // sele zapisan konec je konec (neuspelega ponovi utrip); med zapisom je lahko prisla nova poteza ali zapri()
        if (zapis.stanje === "konec" && dela.get(id) === d) dela.delete(id);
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
        const korak = (k: string) => kratko(/[^\r\n]+/.exec(k)?.[0] ?? "", NAJVEC_KORAK);
        dela.set(d.id, {
          v: 1, id: d.id, cwd: d.cwd, naloga: kratko(d.naloga, NAJVEC_NALOGA), korak: korak(d.korak), korakEn: korak(d.korakEn),
          stanje: d.stanje, zacetek: prej && prej.stanje !== "konec" ? prej.zacetek : Date.now(), utrip: 0, pid: process.pid,
          // vsako dovoljenje posebej: lastnik, ki odgovarja, dela
          ...(d.stanje === "caka" ? { cakaOd: Date.now() } : {}),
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
  return { v: 1, id, cwd: x.cwd, naloga: x.naloga, korak: x.korak, stanje, zacetek: x.zacetek, utrip: x.utrip, pid: x.pid, ...(stanje === "caka" && jeCelo(x.cakaOd) ? { cakaOd: x.cakaOd } : {}) };
}

/** Strogo in omejeno branje enega zapisa: povezave ne odpre, na cevi ne obstane; null = ni veljaven zapis tega pogovora. */
export async function preberiDelo(pot: string, id: string): Promise<DeloZed | null> {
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
type Odprt = { tek: string; glava: string; korak: string; korakov: number; cakaOd?: number };
const zveze = new Map<string, () => void>();
/** Odprta dela v Zedu po mapi podatkov (za dolgoCakaVZedu). */
const odprtaDela = new Map<string, ReadonlyMap<string, Odprt>>();

/** Tek Zeda, v katerem dovoljenje caka tako dolgo, da posodobitve Line ne sme vec zadrzati. Brez branja diska: klice jo tekoceDelo. */
export function dolgoCakaVZedu(root: string, tek: string, zdaj: number = Date.now()): boolean {
  for (const t of odprtaDela.get(root)?.values() ?? []) if (t.tek === tek) return t.cakaOd !== undefined && zdaj - t.cakaOd > DOLGO_CAKA_MS;
  return false;
}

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
  odprtaDela.set(root, odprti);
  /** Mesta tekov, najdlje nerabljeno prvo: pogovor se vrne na svoje, nov dobi prazno, sicer najdlje prosto. */
  const mesta: Array<{ tek: string; id: string; naloga: string }> = [];
  let ura: ReturnType<typeof setTimeout> | undefined;
  let odklopljen = false;

  const koncaj = (id: string, ok: boolean) => {
    const t = odprti.get(id);
    odprti.delete(id);
    if (t) koncajTekVLini(root, t.tek, ok);
  };
  const zasedi = (d: DeloZed): (typeof mesta)[number] & { zamenjan: boolean } => {
    let i = mesta.findIndex((m) => m.id === d.id);
    if (i < 0 && mesta.length < NAJVEC_ODPRTIH) i = mesta.push({ tek: `zed-lina-${mesta.length + 1}`, id: d.id, naloga: "" }) - 1;
    if (i < 0) i = mesta.findIndex((m) => !odprti.has(m.id));
    const [m] = mesta.splice(i, 1);
    // isto besedilo naloge v drugem pogovoru: telefon bi mu pripisal korake prejsnjega
    const zamenjan = m!.id !== d.id && m!.naloga === d.naloga;
    const novo = { tek: m!.tek, id: d.id, naloga: d.naloga };
    mesta.push(novo);
    return { ...novo, zamenjan };
  };

  const pokazi = (d: DeloZed) => {
    let t = odprti.get(d.id);
    let zamenjan = false;
    if (!t) {
      const m = zasedi(d);
      zamenjan = m.zamenjan;
      odprti.set(d.id, (t = { tek: m.tek, glava: "", korak: "", korakov: 0 }));
      // brez mape: na telefon bi sla cela in nezakrita
      odpriTekVLini(root, m.tek, "", false);
    }
    const { tek } = t;
    const vrstica = (b: string) => vrsticaTekaVLini(root, tek, zakrij(b));
    if (zamenjan) vrstica("Naloga:");
    t.cakaOd = d.cakaOd;
    const glava = `${d.cwd}\n${d.naloga}`;
    const korak = `${d.stanje === "caka" ? "Čaka" : "Dela"}: ${d.korak}`;
    // primerja se vsebina, ne datoteka: utrip jo prepise vsakih 15 s
    if (glava === t.glava && korak === t.korak) return;
    if (glava !== t.glava || t.korakov >= NAJVEC_KORAKOV_BREZ_GLAVE) {
      mesta.find((m) => m.id === d.id)!.naloga = d.naloga;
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
      const d = m[1] ? await preberiDelo(pot, m[1]).catch(() => null) : null;
      if (!d) continue;
      if (d.stanje === "konec") koncana.add(d.id);
      else if (Math.abs(zdaj() - d.utrip) <= STARO_MS && ziv(d.pid)) aktivna.push(d);
    }
    if (odklopljen) return;
    // ze prikazan pogovor obdrzi mesto: izrinjen bi bil na telefonu »napaka«, ceprav tece; prosta mesta dobijo najnovejsi
    const odprt = (d: DeloZed) => Number(odprti.has(d.id));
    const vidna = aktivna.sort((a, b) => odprt(b) - odprt(a) || b.zacetek - a.zacetek).slice(0, NAJVEC_ODPRTIH);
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
