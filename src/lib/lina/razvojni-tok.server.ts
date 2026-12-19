/**
 * Naloga 44 (lastnik 29. 11. 2026): razvojni tok Line v kodi, ne v navodilu modelu. Zaporedje (KORAKI_TOKA): delovna kopija ->
 * sprememba (samo v kopiji) -> lokalni preizkusi (izid po drevesu) -> commit -> pregled kode za commit (CodeRabbit, ce je na voljo, in
 * slepi varnostni pregled samo iz `git diff osnova..vrh`) -> poln tek na testnem PC za commit -> potisk (lastnikov »da«, pregled
 * zasebnosti vseh potisnjenih commitov) -> gradnja na GitHubu (gradnje-github.server.ts) -> opozorila CI. Vsak korak preveri prejsnje
 * za ISTI commit ali drevo; sprememba po preizkusu ali pregledu da novo drevo ali commit, zato starih zapisov ne uporabi.
 * Stanje: <podatki>/razvoj/stanje.json (0600, podpisano s kljucem celovitosti; orodja modela v mapo podatkov ne pisejo). Neveljaven
 * podpis = prazno stanje (fail-closed: noben korak ni opravljen, noben repozitorij ni kopija).
 * Ukazi: argv brez lupine; oddaljeni ukaz na testnem PC je en niz iz preverjenih vrednosti (razvojni-tok.ts). Brez IP in poti v kodi:
 * testni PC je nastavitev <podatki>/razvoj/testni-pc.json. Komentarji brez sumnikov.
 */
import { execFile, spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, accessSync, constants } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { jeWindows, koncnicaIzvedljive, mapaBrezKljukGita, praznaNaprava, sistemskoOkoljeWindows, type Platforma } from "./platforma.server.ts";
import { resolveDataDir, zamenjajDatoteko } from "./store.server.ts";
import { IZVRSLJIVE_NASTAVITVE, KONCI_VRSTIC_VZOREC, VARNE_NASTAVITVE, konciVrsticLastnika } from "./git-varno.ts";
import {
  DOVOLJENI_AVTORJI,
  NAVODILO_SLEPEGA_PREGLEDA,
  jeUspehTestnegaPc,
  odprteNajdbe,
  preglejDodaneVrstice,
  preveriNastavitevTestnegaPc,
  razberiIzidTestnegaPc,
  dokazPreizkusov,
  jePreizkusniUkaz,
  razberiNajdbeCodeRabbit,
  razberiNajdbeSlepega,
  razdeliDiff,
  ukazTestnegaPc,
  type IzidTestnegaPc,
  type Najdba,
  type NastavitevTestnegaPc,
  type ZadetekZasebnosti,
} from "./razvojni-tok.ts";

export const MAPA_RAZVOJA = "razvoj";
export const DATOTEKA_TESTNEGA_PC = "testni-pc.json";
const DATOTEKA_STANJA = "stanje.json";
const BREZ_NODE_MODULES = ":(exclude)node_modules";

/**
 * NALOGA-97: git add -A zavrne (koda 1) izlocitev node_modules, ki jo .gitignore ze prezre (prava mapa ali spoj NTFS na Windows); prezrta
 * mapa se ne doda tudi brez izlocitve, zato se izpusti. Ostane, ce node_modules ni prezrta (simbolna povezava) ali ima sledene datoteke.
 */
async function brezNodeModulesZaAdd(z: Zazeni, c: CiljGita, env?: NodeJS.ProcessEnv): Promise<string[]> {
  const prezrto = await git(z, c, ["check-ignore", "-q", "--", "node_modules"], env).then(() => true, () => false);
  const sledene = prezrto ? await git(z, c, ["ls-files", "--", "node_modules"], env).catch(() => null) : null;
  return prezrto && sledene !== null && !sledene.trim() ? [] : [BREZ_NODE_MODULES];
}
const AVTOR = { ime: "Safeer", posta: "info@safeer.si" };

// --- izvajanje -------------------------------------------------------------------------------------------------------

export type Zazeni = (
  program: string,
  args: readonly string[],
  m: { cwd: string; rokMs: number; env?: NodeJS.ProcessEnv; vhodDatoteka?: string; izhodDatoteka?: string },
) => Promise<{ koda: number; izpis: string; napaka: string; odrezano?: boolean }>;

const NAJVEC_IZPISA = 8_000_000;
/** G-2: odlog med SIGTERM in SIGKILL ob izteku roka . */
const ODLOG_SIGKILL_MS = 5000;

/** spawn brez lupine; neuspeh ni izjema (koda), rok = 124; izpis omejen (izhodDatoteka: stdout gre v datoteko). */
export const privzetoZazeni: Zazeni = (program, args, m) =>
  new Promise((razresi) => {
    let izpis = "";
    let napaka = "";
    let odrezano = false;
    // G-2: na POSIX nov skupinski vodja, da rok ubije tudi potomce, ki drzijo cevi (npm test, git); na Windows taskkill /T.
    const p = spawn(program, [...args], { cwd: m.cwd, env: m.env ?? okoljeOrodij(), stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: !jeWindows() });
    let potekel = false;
    let koncano = false;
    const ubij = (sig: NodeJS.Signals) => {
      try {
        if (jeWindows()) {
          if (p.pid) execFile("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true }, () => undefined);
        } else if (p.pid) process.kill(-p.pid, sig);
      } catch {
        try { p.kill(sig); } catch { /* ze koncan */ }
      }
    };
    const rok = setTimeout(() => {
      potekel = true;
      ubij("SIGTERM");
      // SIGKILL po odlogu; ce cevi se vedno drzi kdo tretji, obljuba vseeno pride (koda 124), vrsta se ne zatakne.
      const trd = setTimeout(() => { ubij("SIGKILL"); const sila = setTimeout(() => { if (!koncano) { koncano = true; razresi({ koda: 124, izpis, napaka, odrezano }); } }, 1000); sila.unref?.(); }, ODLOG_SIGKILL_MS);
      trd.unref?.();
      p.once("close", () => clearTimeout(trd));
    }, m.rokMs);
    rok.unref?.();
    // EPIPE (otrok konca pred branjem vhoda) in napaka pisanja izhoda ne smeta postati neobravnavan »error« celotnega procesa
    p.stdin.on("error", () => undefined);
    let izhodNapaka = false;
    if (m.vhodDatoteka) createReadStream(m.vhodDatoteka).on("error", () => p.stdin.end()).pipe(p.stdin);
    else p.stdin.end();
    if (m.izhodDatoteka) {
      const w = createWriteStream(m.izhodDatoteka, { mode: 0o600 });
      w.on("error", () => { izhodNapaka = true; napaka += "izhod ni zapisan; "; p.stdout.resume(); });
      p.stdout.pipe(w);
    } else p.stdout.on("data", (d: Buffer) => { if (izpis.length < NAJVEC_IZPISA) izpis += d.toString("utf8"); else odrezano = true; });
    p.stderr.on("data", (d: Buffer) => { if (napaka.length < 200_000) napaka += d.toString("utf8"); });
    p.once("error", () => { clearTimeout(rok); if (!koncano) { koncano = true; razresi({ koda: 127, izpis, napaka: "program ni bil zagnan" }); } });
    p.once("close", (k) => { clearTimeout(rok); if (!koncano) { koncano = true; razresi({ koda: potekel ? 124 : (k === 0 && izhodNapaka ? 1 : (k ?? 1)), izpis, napaka, odrezano }); } });
  });

/** Okolje otrok: samo dovoljeno (kot okoljeZaGh), brez kljucev ponudnikov in skrivnosti Line. */
export function okoljeOrodij(okolje: NodeJS.ProcessEnv = process.env, zGh = false, platforma?: Platforma): NodeJS.ProcessEnv {
  // naloga 83: na Windows Path, SystemRoot, TEMP in profil (brez njih git ne najde programov in ne vzpostavi omrezja); na Linuxu prazno
  const ven: NodeJS.ProcessEnv = sistemskoOkoljeWindows(okolje, platforma);
  for (const [k, v] of Object.entries(okolje)) {
    if (v === undefined) continue;
    if (/^(PATH|HOME|USER|LOGNAME|LANG|LANGUAGE|TMPDIR|TZ)$/.test(k) || /^(XDG|LC)_[A-Z_]+$/.test(k)) ven[k] = v;
    else if (zGh && /^(GH|GITHUB)_[A-Z_]+$/.test(k) && !/^(GH|GITHUB)_(ENTERPRISE_)?TOKEN$/.test(k)) ven[k] = v;
  }
  ven.GIT_TERMINAL_PROMPT = "0";
  return ven;
}

// --- stanje ----------------------------------------------------------------------------------------------------------

export type KopijaRazvoja = { pot: string; izvor: string; veja: string; osnova: string; naloga: string | null; ustvarjeno: string };
/** naloga: id naloge orkestratorja, ki je preizkus pognala (naloga 53, najprej preizkus); starejsi zapisi brez polja.
 *  preizkusiDrevo / kodaDrevo (naloga 66): sha256 vrstic ls-tree; brez njiju padec pred uspehom ne steje. */
export type ZapisPreizkusa = {
  kopija: string; drevo: string; koda: number; ukaz: string; cas: string; naloga?: string;
  preizkusiDrevo?: string; kodaDrevo?: string;
  /** naloga 70: odtis vsega drugega (podatki, nastavitve, skripte); brez njega padec pred uspehom ne steje. */
  ostaloDrevo?: string;
};
export type PregledKode = { kopija: string; commit: string; osnova: string; cas: string; coderabbit: "opravljen" | "ni-na-voljo"; opomba: string; najdbe: Najdba[]; diffSha256: string };
export type TekTestnegaPc = { kopija: string; commit: string; cas: string; izid: IzidTestnegaPc; mapa: string; uspeh: boolean; opomba: string };
type Stanje = { v: 1; kopije: KopijaRazvoja[]; preizkusi: ZapisPreizkusa[]; pregledi: PregledKode[]; teki: TekTestnegaPc[]; urejanja: Array<{ naloga: string; kopija: string }>; podpis?: string };

const prazno = (): Stanje => ({ v: 1, kopije: [], preizkusi: [], pregledi: [], teki: [], urejanja: [] });

function kanonicno(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(kanonicno).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${kanonicno((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

async function podpis(root: string, s: Stanje): Promise<string> {
  const { kljucCelovitosti } = await import("./keys.server.ts");
  const { podpis: _, ...brez } = s;
  return createHmac("sha256", await kljucCelovitosti("razvoj", root)).update(kanonicno(brez)).digest("hex");
}

const mapaRazvoja = (root: string) => path.join(root, MAPA_RAZVOJA);

/**
 * zaPisanje (poklice samo `spremeni`): neberljiva datoteka (EACCES, EBUSY ...) ne sme postati prazno stanje, ki ga zapis prepise,
 * zato se vrne napaka; pokvarjena ali neveljavno podpisana datoteka se premakne v stanje.json.pokvarjen.<cas> (dokaz ostane).
 * Branje brez pisanja kot doslej vrne prazno stanje (brez zapisa korak ne steje).
 */
async function preberi(root: string, zaPisanje = false): Promise<Stanje> {
  const dat = path.join(mapaRazvoja(root), DATOTEKA_STANJA);
  const pokvarjeno = async (): Promise<Stanje> => {
    if (zaPisanje) await zamenjajDatoteko(dat, `${dat}.pokvarjen.${Date.now()}`).catch(() => undefined);
    return prazno();
  };
  let surovo: string;
  try {
    surovo = await readFile(dat, "utf8");
  } catch (e) {
    if (zaPisanje && (e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return prazno();
  }
  let x: Stanje;
  try {
    x = JSON.parse(surovo) as Stanje;
  } catch {
    return pokvarjeno();
  }
  if (!x || x.v !== 1 || !Array.isArray(x.kopije) || !Array.isArray(x.preizkusi) || !Array.isArray(x.pregledi) || !Array.isArray(x.teki) || !Array.isArray(x.urejanja)) return pokvarjeno();
  const p = Buffer.from(typeof x.podpis === "string" ? x.podpis : "");
  const pr = Buffer.from(await podpis(root, x));
  return p.length === pr.length && timingSafeEqual(p, pr) ? x : pokvarjeno();
}

async function zapisi(root: string, s: Stanje): Promise<void> {
  s.preizkusi = s.preizkusi.slice(-300);
  s.pregledi = s.pregledi.slice(-100);
  s.teki = s.teki.slice(-100);
  s.urejanja = s.urejanja.slice(-300);
  s.kopije = s.kopije.slice(-100);
  const s2 = { ...s, podpis: await podpis(root, s) };
  await mkdir(mapaRazvoja(root), { recursive: true, mode: 0o700 });
  const cilj = path.join(mapaRazvoja(root), DATOTEKA_STANJA);
  const zac = `${cilj}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(zac, JSON.stringify(s2), { mode: 0o600, flag: "wx" });
  await zamenjajDatoteko(zac, cilj);
}

const vrste = new Map<string, Promise<unknown>>();
// shortcut: zaporedje samo v tem procesu (Lina tece kot en proces); vec procesov bi potrebovalo kljucavnico
function vVrsti<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const p = (vrste.get(root) ?? Promise.resolve()).catch(() => undefined).then(delo);
  vrste.set(root, p.catch(() => undefined));
  return p;
}
const spremeni = <T,>(root: string, f: (s: Stanje) => T | Promise<T>): Promise<T> =>
  vVrsti(root, async () => {
    const s = await preberi(root, true);
    const r = await f(s);
    await zapisi(root, s);
    return r;
  });

// --- git ------------------------------------------------------------------------------------------------------------

export class RazvojNapaka extends Error {}
const ni = (s: string): never => { throw new RazvojNapaka(s); };

/**
 * Naloga 61 (najdba 6 iz 53): kopijo (tudi njeno datoteko .git) peskovnik zazeni_preizkuse veze za pisanje, zato .git kopije ni
 * zaupanja vreden. Kopija, ki je worktree izvora: git tece z GIT_DIR = upravna mapa v <izvor>/.git/worktrees (zunaj peskovnika; najdena
 * po zapisu kopije v podpisanem stanju, ne po .git kopije) - nastavitev je izvora, brez kljucev, ki izvedejo ukaz (IZVRSLJIVE_NASTAVITVE:
 * agent brez kopije lahko pise v izvirni projekt). Kopija brez upravne mape v izvoru (pot = izvor,
 * navadna kopija z .git): lokalna nastavitev samo iz VARNE_NASTAVITVE in remote samo origin, sicer zavrnitev, preden se pozene karkoli
 * drugega. Vedno brez kavljev, fsmonitorja, podmodulov, globalne in sistemske nastavitve (tam so gonilniki filtrov).
 */
/** Naloga 83: prazna naprava in mapa brez kljuk po platformi (mapaBrezKljukGita: na Windows absolutna pot v mapi podatkov Line). */
export function gitVarno(platforma?: Platforma, podatki?: string): string[] {
  const nic = praznaNaprava(platforma);
  // mapa podatkov samo na Windows (na Linuxu /dev/null; brez branja nastavitev ob uvozu)
  const kljuke = mapaBrezKljukGita(jeWindows(platforma) ? (podatki ?? resolveDataDir()) : "", platforma);
  return ["-c", "core.fsmonitor=false", "-c", `core.hooksPath=${kljuke}`, "-c", `core.attributesFile=${nic}`, "-c", "log.showSignature=false", "-c", "submodule.recurse=false", "-c", "diff.ignoreSubmodules=all", "-c", "protocol.ext.allow=never", "-c", "gc.auto=0", "-c", "maintenance.auto=false"];
}
export function gitOkoljeVarno(platforma?: Platforma): Record<string, string> {
  return { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: praznaNaprava(platforma), GIT_ATTR_NOSYSTEM: "1", GIT_NO_REPLACE_OBJECTS: "1" };
}
export const GIT_VARNO = gitVarno();
export const GIT_OKOLJE_VARNO = gitOkoljeVarno();

/**
 * Izpis `git config --list --show-scope -z` -> prvi kljuc, ki ni varen (obseg »command« so samo nase zastavice -c); null = varno.
 * pripeto: nastavitev izvora (pripeta upravna mapa) - zavrnjeni samo IZVRSLJIVE_NASTAVITVE; sicer samo VARNE_NASTAVITVE.
 */
export function nevarnaNastavitev(izpis: string, pripeto = false): string | null {
  const deli = izpis.split("\0");
  for (let i = 0; i + 1 < deli.length; i += 2) {
    const ime = deli[i + 1]!.split("\n")[0] ?? "";
    if (deli[i] === "command") continue;
    if (pripeto) {
      if (IZVRSLJIVE_NASTAVITVE.test(ime)) return ime.slice(0, 80);
      continue;
    }
    // slepi pregled 61 #1: remote z imenom, ki je enako naslovu (remote.<url>.pushurl), preusmeri potisk na ta naslov
    if (!VARNE_NASTAVITVE.test(ime) || (/^remote\./i.test(ime) && !/^remote\.origin\./i.test(ime))) return ime.slice(0, 80);
  }
  return null;
}

/**
 * Preverba nastavitve kopije (`git config --list` sam ne izvede nicesar); pripeto = okolje s pripeto upravno mapo izvora.
 * Vrne kljuce nastavitve kopije (lokalna, worktree; ne »command«) - naloga 107: ti prevladajo nad konci vrstic lastnika.
 */
export async function preveriNastavitveKopije(z: Zazeni, kopija: string, pripeto?: NodeJS.ProcessEnv): Promise<string[]> {
  const r = await z("git", ["-C", kopija, ...GIT_VARNO, "config", "--list", "--show-scope", "-z"], { cwd: kopija, rokMs: 30_000, env: { ...okoljeOrodij(), ...GIT_OKOLJE_VARNO, ...pripeto } });
  if (r.koda !== 0 || r.odrezano) ni("Nastavitev gita v kopiji ni bilo mogoce preveriti: git v njej ne zaganjam.");
  const k = nevarnaNastavitev(r.izpis, !!pripeto);
  if (k) ni(`Nastavitev gita v kopiji ni varna (${k}): git v njej ne zaganjam (nastavitev je lahko zapisal program v peskovniku).`);
  const deli = r.izpis.split("\0");
  const kljuci: string[] = [];
  for (let i = 0; i + 1 < deli.length; i += 2) if (deli[i] !== "command") kljuci.push(deli[i + 1]!.split("\n")[0] ?? "");
  return kljuci;
}

const konciLastnika = new WeakMap<Zazeni, Promise<[string, string]>>();
/**
 * Naloga 107: lastnikova core.autocrlf in core.eol (sistemska, globalna) - samo ta vzorec, brez vkljucitev (--no-includes), v prazni
 * zacasni mapi zunaj vsakega repozitorija (GIT_CEILING_DIRECTORIES), zato nastavitev kopije pri branju ne sodeluje. `git config`
 * ne zazene nicesar. Napaka ali brez vnosa = prazno (kot pred nalogo 107). Vrednosti preveri konciVrsticLastnika (git-varno.ts).
 */
function koncVrsticLastnika(z: Zazeni): Promise<[string, string]> {
  // shortcut: prebrano enkrat na proces in zaganjalnik; sprememba lastnikove nastavitve velja po ponovnem zagonu Line
  let p = konciLastnika.get(z);
  if (!p) {
    p = (async (): Promise<[string, string]> => {
      const prazna = await mkdtemp(path.join(os.tmpdir(), "lina-konci-"));
      try {
        const beri = async (obseg: string) => {
          const r = await z("git", ["config", obseg, "--no-includes", "-z", "--get-regexp", KONCI_VRSTIC_VZOREC], { cwd: prazna, rokMs: 30_000, env: { ...okoljeOrodij(), GIT_CEILING_DIRECTORIES: path.dirname(prazna) } });
          if (r.koda === 0 && !r.odrezano) return r.izpis;
          // koda 1 = kljuca ni (veljaven izid); drugo (rok, git ni zagnan) se ne predpomni, da Lina ne ostane brez nastavitve do ponovnega zagona
          if (r.koda === 1) return "";
          throw new Error("branje nastavitve");
        };
        return [await beri("--system"), await beri("--global")];
      } finally {
        await import("node:fs/promises").then((f) => f.rmdir(prazna)).catch(() => undefined);
      }
    })();
    konciLastnika.set(z, p);
    p.catch(() => konciLastnika.delete(z));
  }
  // napaka branja = brez nastavitve lastnika (kot pred nalogo 107), ob naslednjem klicu znova
  return p.catch((): [string, string] => ["", ""]);
}

/** Kopija po poti (stara oblika, preizkusi) ali zapis kopije (pot + izvor iz podpisanega stanja). */
export type CiljGita = string | Pick<KopijaRazvoja, "pot" | "izvor">;
const potCilja = (c: CiljGita) => (typeof c === "string" ? c : c.pot);

/** Skupna mapa gita izvora: <izvor>/.git ali, ce je izvor sam worktree (.git je datoteka »gitdir: X«), X/commondir (brez zagona gita). */
async function skupnaMapa(izvor: string): Promise<string | null> {
  const gd = path.join(izvor, ".git");
  const st = await lstat(gd).catch(() => null);
  if (st?.isDirectory()) return realpath(gd).catch(() => null);
  if (!st?.isFile()) return null;
  const m = (await readFile(gd, "utf8").catch(() => "")).match(/^gitdir: (.+?)\s*$/m);
  if (!m) return null;
  const x = path.resolve(izvor, m[1]!);
  const cd = (await readFile(path.join(x, "commondir"), "utf8").catch(() => "")).trim();
  return cd ? realpath(path.resolve(x, cd)).catch(() => null) : null;
}

/** Upravna mapa worktreeja kopije v <skupna mapa izvora>/worktrees (njen zapis gitdir kaze na <kopija>/.git); null = ni je. */
export async function upravnaMapaKopije(c: CiljGita): Promise<string | null> {
  if (typeof c === "string") return null;
  const pot = await realpath(c.pot).catch(() => null);
  const izvor = await realpath(c.izvor).catch(() => null);
  if (!pot || !izvor || pot === izvor) return null;
  const skupna = await skupnaMapa(izvor);
  if (!skupna) return null;
  const wt = path.join(skupna, "worktrees");
  const rel = path.relative(pot, wt);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) return null;
  for (const ime of await readdir(wt).catch(() => [] as string[])) {
    const zapis = (await readFile(path.join(wt, ime, "gitdir"), "utf8").catch(() => "")).trim();
    if (!zapis || path.basename(zapis) !== ".git") continue;
    if ((await realpath(path.dirname(path.resolve(wt, ime, zapis))).catch(() => null)) === pot) return path.join(wt, ime);
  }
  return null;
}

/** Okolje gita za kopijo: pripeta upravna mapa (GIT_DIR, GIT_WORK_TREE) ali preverjena nastavitev (prazno). */
async function pripravaKopije(z: Zazeni, c: CiljGita): Promise<{ pripeto: NodeJS.ProcessEnv; lokalni: string[] }> {
  const um = await upravnaMapaKopije(c);
  const pripeto = um ? { GIT_DIR: um, GIT_WORK_TREE: potCilja(c) } : undefined;
  const lokalni = await preveriNastavitveKopije(z, potCilja(c), pripeto);
  return { pripeto: pripeto ?? {}, lokalni };
}
async function okoljeKopije(z: Zazeni, c: CiljGita): Promise<NodeJS.ProcessEnv> {
  return (await pripravaKopije(z, c)).pripeto;
}

async function git(z: Zazeni, c: CiljGita, args: string[], env?: NodeJS.ProcessEnv, rokMs = 120_000): Promise<string> {
  const kopija = potCilja(c);
  const { pripeto, lokalni } = await pripravaKopije(z, c);
  // naloga 107: konci vrstic kot pri lastnikovem gitu (Git for Windows: sistemski core.autocrlf=true), sicer drevo CRLF kopije != HEAD
  const konci = konciVrsticLastnika(...(await koncVrsticLastnika(z)), lokalni);
  const r = await z("git", ["-C", kopija, ...GIT_VARNO, ...konci, ...args], { cwd: kopija, rokMs, env: { ...(env ?? okoljeOrodij()), ...GIT_OKOLJE_VARNO, ...pripeto } });
  if (r.koda !== 0) ni(`git ${args[0]} ni uspel (koda ${r.koda}).`);
  // slepi pregled 44 #14: odrezan izpis (diff, show) bi pustil del nepregledan - to ni izid
  if (r.odrezano) ni(`Izpis git ${args[0]} je prevelik: pregled ni mogoc v celoti.`);
  return r.izpis;
}

/** Koren git drevesa, ki vsebuje pot (najblizja nadmapa z .git), po realpath; null = pot ni v repozitoriju. */
export async function korenGita(p: string): Promise<string | null> {
  let d = path.resolve(p);
  // najblizja obstojeca nadmapa (nova datoteka se ne obstaja)
  while (!existsSync(d) && d !== path.dirname(d)) d = path.dirname(d);
  d = (await realpath(d).catch(() => null)) ?? d;
  for (;;) {
    if (existsSync(path.join(d, ".git"))) return d;
    const nad = path.dirname(d);
    if (nad === d) return null;
    d = nad;
  }
}

export type StanjeKopije = { head: string; cisto: boolean; drevo: string; spremembe: string[] };

/** HEAD, ali je drevo cisto (brez node_modules) in drevo vsebine (git write-tree prek zacasnega indeksa; po commitu enako drevesu commita). */
export async function stanjeKopije(kopija: CiljGita, z: Zazeni = privzetoZazeni): Promise<StanjeKopije> {
  const head = (await git(z, kopija, ["rev-parse", "HEAD"])).trim();
  if (!/^[0-9a-f]{40}$/.test(head)) ni("HEAD ni veljaven commit.");
  const spremembe = (await git(z, kopija, ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=all", "--", ".", BREZ_NODE_MODULES])).split("\n").filter((v) => v.trim());
  const zac = await mkdtemp(path.join(os.tmpdir(), "lina-drevo-"));
  const indeks = path.join(zac, "index");
  try {
    const env = { ...okoljeOrodij(), GIT_INDEX_FILE: indeks };
    await git(z, kopija, ["read-tree", "HEAD"], env);
    await git(z, kopija, ["add", "-A", "--", ".", ...(await brezNodeModulesZaAdd(z, kopija, env))], env);
    const drevo = (await git(z, kopija, ["write-tree"], env)).trim();
    if (!/^[0-9a-f]{40}$/.test(drevo)) ni("Drevesa ni bilo mogoce izracunati.");
    return { head, cisto: spremembe.length === 0, drevo, spremembe };
  } finally {
    await unlink(indeks).catch(() => undefined);
    await import("node:fs/promises").then((f) => f.rmdir(zac)).catch(() => undefined);
  }
}

// --- delovna kopija ---------------------------------------------------------------------------------------------------

export async function zabeleziKopijo(root: string, k: Omit<KopijaRazvoja, "ustvarjeno">): Promise<void> {
  const pot = (await realpath(k.pot).catch(() => null)) ?? k.pot;
  await spremeni(root, (s) => {
    s.kopije = [...s.kopije.filter((x) => x.pot !== pot), { ...k, pot, ustvarjeno: new Date().toISOString() }];
  });
}

export async function seznamKopij(root: string): Promise<KopijaRazvoja[]> {
  return (await preberi(root)).kopije;
}

/** Linina delovna kopija, v kateri je pot (po korenu gita); null = pot ni v kopiji. */
export async function kopijaZaPot(root: string, p: string): Promise<KopijaRazvoja | null> {
  const koren = await korenGita(p);
  if (!koren) return null;
  return (await preberi(root)).kopije.find((k) => k.pot === koren) ?? null;
}

/**
 * Tocka 1: urejanje kode je dovoljeno samo v Linini delovni kopiji. Pot v git repozitoriju, ki ni kopija (glavno drevo), je zavrnjena;
 * pot zunaj repozitorija (zapiski, dokumenti) ni koda in ostane po starih pravilih. Vrne razlog ali null.
 */
export async function razlogProtiUrejanju(root: string, p: string): Promise<string | null> {
  const koren = await korenGita(p);
  if (!koren) return null;
  if ((await preberi(root)).kopije.some((k) => k.pot === koren)) return null;
  return `Pot je v repozitoriju ${koren}, ki ni Linina delovna kopija. Najprej ustvari_delovno_kopijo (izvor ${koren}) in kodo uredi tam; glavnega drevesa ne spreminjam.`;
}

export async function zabeleziUrejanje(root: string, p: string, naloga: string): Promise<void> {
  const k = await kopijaZaPot(root, p);
  if (!k) return;
  await spremeni(root, (s) => {
    if (!s.urejanja.some((u) => u.naloga === naloga && u.kopija === k.pot)) s.urejanja.push({ naloga, kopija: k.pot });
  });
}

/** Naloga 41/44 (tocka 11): kopija, ki jo je ustvarila TA naloga (izid bralnih orodij nad njo ni nezaupano besedilo). */
export async function jeKopijaNaloge(root: string, p: string, naloga: string): Promise<boolean> {
  const k = await kopijaZaPot(root, p);
  return !!k && k.naloga === naloga;
}

// --- preizkusi in »narejeno« -----------------------------------------------------------------------------------------

/** Drevo kopije PRED preizkusom (slepi pregled 44 #21: zapis velja samo za drevo, ki je bilo preizkuseno); null = pot ni v kopiji. */
export async function drevoPredPreizkusom(root: string, mapa: string, z: Zazeni = privzetoZazeni): Promise<string | null> {
  const k = await kopijaZaPot(root, mapa);
  return k ? (await stanjeKopije(k, z)).drevo : null;
}

/**
 * Izid preizkusa za drevo kopije. Zapise se samo preizkusni ukaz (jePreizkusniUkaz) in samo, ce je drevo po teku enako drevesu pred
 * njim (sprememba med tekom = izid ne velja za nobeno drevo).
 */
// preizkus: mapa test(s)/__tests__, *.test.*, *.spec.*, test_*.py, *_test.py, *_test.go; ostala izvorna koda je popravek
const PREIZKUSNA_POT = /(?:^|\/)(?:test|tests|__tests__)(?:\/|$)|(?:^|\/)[^/]+\.(?:test|spec)\.[A-Za-z0-9]+$|(?:^|\/)test_[^/]+\.py$|(?:^|\/)[^/]+_test\.(?:py|go)$/;
const IZVORNA_KONCNICA = /\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|kt|kts|java|rs|c|h|hh|hpp|cpp|cc|cs|rb|php|swift|vue|svelte|scala)$/;

function zgoscinaVrstic(vrstice: string[]): string {
  return createHash("sha256").update(vrstice.sort().join("\n")).digest("hex");
}

/** Odtis preizkusnih datotek in izvora v drevesu. Null: ls-tree ni uspel (zapis ostane, a padec pred uspehom ne steje). */
async function odtisaVsebine(kopija: string, drevo: string, z: Zazeni): Promise<{ preizkusiDrevo: string; kodaDrevo: string; ostaloDrevo: string } | null> {
  let izpis: string;
  try {
    izpis = await git(z, kopija, ["ls-tree", "-r", "-z", drevo]);
  } catch {
    return null;
  }
  const preizkusi: string[] = [];
  const koda: string[] = [];
  const ostalo: string[] = [];
  for (const v of izpis.split("\0")) {
    if (!v) continue;
    const tab = v.indexOf("\t");
    if (tab < 0) continue;
    const pot = v.slice(tab + 1);
    if (PREIZKUSNA_POT.test(pot)) preizkusi.push(v);
    else if (IZVORNA_KONCNICA.test(pot)) koda.push(v);
    else ostalo.push(v);
  }
  return { preizkusiDrevo: zgoscinaVrstic(preizkusi), kodaDrevo: zgoscinaVrstic(koda), ostaloDrevo: zgoscinaVrstic(ostalo) };
}

export async function zabeleziPreizkus(root: string, mapa: string, koda: number, ukaz: string, z: Zazeni = privzetoZazeni, drevoPred?: string | null, naloga?: string): Promise<void> {
  const k = await kopijaZaPot(root, mapa);
  if (!k || !jePreizkusniUkaz(ukaz)) return;
  const st = await stanjeKopije(k, z);
  if (drevoPred !== undefined && drevoPred !== st.drevo) return;
  const odtis = await odtisaVsebine(k.pot, st.drevo, z);
  await spremeni(root, (s) => {
    s.preizkusi.push({
      kopija: k.pot, drevo: st.drevo, koda, ukaz: ukaz.slice(0, 200), cas: new Date().toISOString(),
      ...(odtis ?? {}), ...(naloga ? { naloga } : {}),
    });
  });
}

const uspelPreizkus = (s: Stanje, kopija: string, drevo: string) => s.preizkusi.some((p) => p.kopija === kopija && p.drevo === drevo && p.koda === 0);

/**
 * Naloga 53 in 66 (najprej preizkus): uspel preizkus TE naloge za drevo in pred njim padec istega ukaza v isti nalogi in kopiji.
 * Padec steje samo, ce so preizkusne datoteke ze enake kot ob uspehu (po njihovi zadnji spremembi) in se izvorna koda razlikuje
 * (popravek kode je bil med padcem in uspehom). Zapis brez odtisov ne steje. Padec okolja (124, 126/127, signal >= 128) ne steje.
 * Naloga 70 (Grokov slepi pregled #2): vse drugo (marker.txt, package.json, skripta .sh) mora biti enako, sicer je vedenje lahko obrnila
 * datoteka, ki ni ne preizkus ne izvor.
 */
function padelPredUspehom(s: Stanje, kopija: string, drevo: string, naloga: string): boolean {
  const zapisi = s.preizkusi.filter((p) => p.kopija === kopija && p.naloga === naloga);
  let uspeh = zapisi.length - 1;
  while (uspeh >= 0 && !(zapisi[uspeh]!.drevo === drevo && zapisi[uspeh]!.koda === 0)) uspeh -= 1;
  const u = uspeh >= 0 ? zapisi[uspeh] : undefined;
  if (!u?.preizkusiDrevo || !u.kodaDrevo || !u.ostaloDrevo) return false;
  // slepi pregled 53 #3: padec na drugem drevesu (nestabilen preizkus na istem drevesu ne steje)
  return uspeh > 0 && zapisi.slice(0, uspeh).some((p) =>
    p.koda > 0 && p.koda < 124 && p.ukaz === u.ukaz && p.drevo !== drevo
    && p.preizkusiDrevo === u.preizkusiDrevo && p.ostaloDrevo === u.ostaloDrevo && !!p.kodaDrevo && p.kodaDrevo !== u.kodaDrevo);
}

/**
 * Tocka 5: »narejeno« sele z izidom preizkusa. Za vsako kopijo, ki jo je naloga urejala, mora za TRENUTNO drevo obstajati uspel
 * preizkus (koda 0). Naloga 53 (stikalo najprejPreizkus): ista naloga je pred tem uspehom pokazala padec istega preizkusa.
 * Vrne razlog (naloga se ne konca kot narejena) ali null.
 */
export async function razlogProtiKoncu(root: string, naloga: string, z: Zazeni = privzetoZazeni, m: { najprejPreizkus?: boolean } = {}): Promise<string | null> {
  const s = await preberi(root);
  for (const u of s.urejanja.filter((x) => x.naloga === naloga)) {
    if (!existsSync(u.kopija)) continue;
    let st: StanjeKopije;
    try {
      st = await stanjeKopije(s.kopije.find((x) => x.pot === u.kopija) ?? u.kopija, z);
    } catch {
      return `Stanja delovne kopije ${u.kopija} ni bilo mogoce prebrati: narejeno ni dokazano.`;
    }
    if (!uspelPreizkus(s, u.kopija, st.drevo)) return `V delovni kopiji ${u.kopija} po zadnji spremembi ni uspesnega preizkusa (zazeni_preizkuse s kodo 0).`;
    if (m.najprejPreizkus && !padelPredUspehom(s, u.kopija, st.drevo, naloga)) {
      return `Najprej preizkus: v delovni kopiji ${u.kopija} ta naloga ni pokazala padca preizkusa pred uspehom. Zapisi preizkus za zahtevano novo vedenje, zazeni ga (zazeni_preizkuse mora pasti), nato popravi kodo in isti preizkus zazeni znova (koda 0). Med padcem in uspehom se smejo spremeniti samo izvorne datoteke (ne podatki, nastavitve ali skripte).`;
    }
  }
  return null;
}

/** Commit v kopiji: samo drevo z uspelim preizkusom; avtor Safeer, [skip ci]; sporocilo brez skrivnosti. */
export async function shraniCommit(root: string, mapa: string, sporocilo: string, z: Zazeni = privzetoZazeni): Promise<{ commit: string; kopija: string }> {
  const k = (await kopijaZaPot(root, mapa)) ?? ni("Pot ni v Linini delovni kopiji.");
  const st = await stanjeKopije(k, z);
  if (st.cisto) ni("V kopiji ni sprememb za commit.");
  if (!uspelPreizkus(await preberi(root), k.pot, st.drevo)) ni("Za trenutne spremembe ni uspesnega preizkusa: najprej zazeni_preizkuse (koda 0), nato commit.");
  const vrstica = sporocilo.replace(/[\u0000-\u001f\u007f\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (vrstica.length < 5) ni("Sporocilo commita je prekratko.");
  const { pregledOdhodnega } = await import("./varovala-agentov.ts");
  if (pregledOdhodnega(vrstica).zadetki.length) ni("Sporocilo commita vsebuje skrivnost.");
  // NALOGA-76 (zaveza d): Lina v svoji kopiji ne commita sprememb datotek varoval (sprememba samo z izdajo po lastnikovem »da«)
  const { jeDatotekaVaroval } = await import("./zaveza.ts");
  const spremenjene = await git(z, k, ["status", "--porcelain", "--untracked-files=all", "--no-renames", "--", ".", BREZ_NODE_MODULES]);
  const varovala = spremenjene.split("\n").map((v) => v.slice(3).trim()).filter((v) => v && jeDatotekaVaroval(v));
  if (varovala.length) ni(`Linina zaveza: spremembe datotek varoval (${varovala.join(", ")}) Lina ne commita; to je sprememba izdaje, ki jo potrdi lastnik.`);
  const env = { ...okoljeOrodij(), GIT_AUTHOR_NAME: AVTOR.ime, GIT_AUTHOR_EMAIL: AVTOR.posta, GIT_COMMITTER_NAME: AVTOR.ime, GIT_COMMITTER_EMAIL: AVTOR.posta };
  await git(z, k, ["add", "-A", "--", ".", ...(await brezNodeModulesZaAdd(z, k, env))], env);
  await git(z, k, ["-c", "commit.gpgsign=false", "commit", "--no-verify", "-q", "-m", /\[skip ci\]/.test(vrstica) ? vrstica : `${vrstica} [skip ci]`], env);
  const commit = (await git(z, k, ["rev-parse", "HEAD"])).trim();
  return { commit, kopija: k.pot };
}

// --- pregled kode ----------------------------------------------------------------------------------------------------

export type OdvisnostiRazvoja = {
  zazeni?: Zazeni;
  /** Slepi pregled en kos diffa -> odgovor modela (null = klic ni uspel). Privzeto model programiranja orkestratorja. */
  slepi?: (kos: string) => Promise<string | null>;
  /** Pot programa coderabbit (null = ni namescen). */
  coderabbit?: () => string | null;
  dom?: string;
  uporabnik?: string;
  /** Gradnja na GitHubu (preizkus: lazni gh). */
  gradnje?: import("./gradnje-github.server.ts").Odvisnosti;
};

export function najdiCodeRabbit(dom = os.homedir(), okolje: NodeJS.ProcessEnv = process.env, platforma?: Platforma): string | null {
  for (const m of [...(okolje.PATH ?? "").split(path.delimiter), path.join(dom, ".local", "bin"), path.join(dom, ".coderabbit", "bin"), "/usr/local/bin", "/usr/bin"]) {
    if (!m || !path.isAbsolute(m)) continue;
    const p = path.join(m, `coderabbit${platforma === undefined ? koncnicaIzvedljive() : koncnicaIzvedljive(platforma)}`);
    try {
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      /* naprej */
    }
  }
  return null;
}

async function privzetiSlepi(root: string): Promise<(kos: string) => Promise<string | null>> {
  const { klicModelaProgramiranja } = await import("./orkestrator.server.ts");
  const klic = await klicModelaProgramiranja(root);
  return async (kos) => {
    const r = await klic([{ vloga: "uporabnik", besedilo: kos }], [], { system: NAVODILO_SLEPEGA_PREGLEDA, maxTokens: 8000, timeoutMs: 300_000 });
    return r.ok ? r.besedilo : null;
  };
}

const NAJVEC_KOSOV = 8;

/**
 * Tocka 3: pregled kode za commit vrha kopije. (a) CodeRabbit na diffu (ce je namescen; izhod != 0 = »ni na voljo« z opombo, prazen
 * izpis ob kodi 0 = pregled NI opravljen); (b) slepi varnostni pregled: loceni klic modela, vhod SAMO `git diff osnova..vrh` (brez
 * sporocil commitov), model napadalca; neveljaven odgovor = pregled NI opravljen. Zapis ob commitu v stanju razvoja.
 */
export async function opraviPregled(root: string, mapa: string, odv: OdvisnostiRazvoja = {}): Promise<PregledKode> {
  const z = odv.zazeni ?? privzetoZazeni;
  const k = (await kopijaZaPot(root, mapa)) ?? ni("Pot ni v Linini delovni kopiji.");
  const st = await stanjeKopije(k, z);
  if (!st.cisto) ni("Kopija ima neshranjene spremembe: pregled velja za commit, najprej shrani_commit.");
  if (!uspelPreizkus(await preberi(root), k.pot, st.drevo)) ni("Za ta commit ni uspesnega lokalnega preizkusa: najprej zazeni_preizkuse.");
  // slepi pregled 44 #8: cel diff commitov (tudi sledena node_modules), brez izjem
  const diff = await git(z, k, ["diff", "--no-color", "--no-ext-diff", `${k.osnova}..${st.head}`], undefined, 120_000);
  if (!diff.trim()) ni("Med osnovo in vrhom ni razlik: ni cesa pregledati.");
  const najdbe: Najdba[] = [];
  let coderabbit: PregledKode["coderabbit"] = "ni-na-voljo";
  let opomba = "CodeRabbit ni na voljo (ni namescen).";
  const cr = (odv.coderabbit ?? (() => najdiCodeRabbit(odv.dom)))();
  if (cr) {
    const r = await z(cr, ["review", "--agent", "--committed", "--base-commit", k.osnova, "--dir", k.pot], { cwd: k.pot, rokMs: 20 * 60_000, env: okoljeOrodij(process.env, true) });
    if (r.koda !== 0) {
      opomba = `CodeRabbit ni na voljo (izhod ${r.koda}; ni prijave ali napaka CLI).`;
    } else if (!r.izpis.trim()) {
      ni("CodeRabbit je vrnil prazen izpis: pregled NI opravljen.");
    } else {
      coderabbit = "opravljen";
      opomba = "CodeRabbit opravljen.";
      najdbe.push(...razberiNajdbeCodeRabbit(r.izpis));
    }
  }
  const kosi = razdeliDiff(diff);
  if (kosi.length > NAJVEC_KOSOV) ni(`Diff je prevelik za slepi pregled (${kosi.length} kosov, najvec ${NAJVEC_KOSOV}): razdeli spremembo.`);
  const slepi = odv.slepi ?? (await privzetiSlepi(root));
  let naslednji = 1;
  for (const kos of kosi) {
    const odg = await slepi(kos).catch(() => null);
    const n = odg === null ? null : razberiNajdbeSlepega(odg, naslednji);
    if (!n) throw new RazvojNapaka("Slepi pregled ni vrnil veljavnega odgovora (JSON seznam): pregled NI opravljen.");
    najdbe.push(...n);
    naslednji += n.length;
  }
  // slepi pregled 44 #4: ponovni pregled istega commita ne izbrise prejsnjih najdb in oznak (sicer bi ponavljanje »kupilo« prazen pregled)
  return spremeni(root, (s) => {
    const prej = s.pregledi.find((p) => p.commit === st.head && p.kopija === k.pot);
    const odmik = prej ? prej.najdbe.length : 0;
    const nove = najdbe.map((n) => ({ ...n, id: `${n.id.slice(0, 1)}${odmik + Number(n.id.slice(1))}` }));
    const zapis: PregledKode = { kopija: k.pot, commit: st.head, osnova: k.osnova, cas: new Date().toISOString(), coderabbit, opomba, najdbe: [...(prej?.najdbe ?? []), ...nove], diffSha256: createHash("sha256").update(diff).digest("hex") };
    s.pregledi = [...s.pregledi.filter((p) => p !== prej), zapis];
    return zapis;
  });
}

/**
 * Oznaka najdbe. zavrnjeno: razlog (10+ znakov) in lastnikova potrditev TEGA klica (potrjeno iz konteksta orkestratorja, nikoli iz
 * argumentov modela) - sicer bi vrinjeno besedilo samo odprlo gradnjo. popravljeno: vrh kopije je novejsi commit (potomec pregledanega)
 * z uspelim preizkusom, opis preizkusa v razlogu; ta commit potrebuje svoj pregled.
 */
export async function oznaciNajdbo(root: string, o: { mapa: string; commit: string; id: string; izid: "popravljeno" | "zavrnjeno"; razlog: string; potrjeno: boolean }, z: Zazeni = privzetoZazeni): Promise<Najdba> {
  const k = (await kopijaZaPot(root, o.mapa)) ?? ni("Pot ni v Linini delovni kopiji.");
  const razlog = o.razlog.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 1000);
  if (razlog.length < 10) ni("Razlog mora imeti vsaj 10 znakov.");
  if (o.izid === "zavrnjeno" && o.potrjeno !== true) ni("Zavrnitev najdbe potrdi lastnik.");
  if (o.izid === "popravljeno") {
    const st = await stanjeKopije(k, z);
    if (st.head === o.commit) ni("Popravek mora biti v novejsem commitu (shrani_commit).");
    const pripeto = await okoljeKopije(z, k);
    const r = await z("git", ["-C", k.pot, ...GIT_VARNO, "merge-base", "--is-ancestor", o.commit, st.head], { cwd: k.pot, rokMs: 30_000, env: { ...okoljeOrodij(), ...GIT_OKOLJE_VARNO, ...pripeto } });
    if (r.koda !== 0) ni("Vrh kopije ni potomec pregledanega commita.");
    if (!st.cisto || !uspelPreizkus(await preberi(root), k.pot, st.drevo)) ni("Popravek nima uspesnega preizkusa za vrh kopije.");
  }
  return spremeni(root, (s) => {
    const p = s.pregledi.find((x) => x.commit === o.commit && x.kopija === k.pot) ?? ni("Za ta commit ni pregleda.");
    const n = p.najdbe.find((x) => x.id === o.id) ?? ni("Najdbe s tem id ni.");
    n.izid = o.izid;
    n.razlog = razlog;
    return { ...n };
  });
}

/** Tocka 3: razlog, zakaj commit se ne sme v gradnjo ali potisk (ni pregleda ali je odprta najdba); null = pregled je opravljen. */
export async function razlogPregleda(root: string, commit: string | null): Promise<string | null> {
  if (!commit || !/^[0-9a-f]{40}$/.test(commit)) return "Commit ni znan: pregleda ni.";
  // ponovni slepi pregled 44 #9: vsi zapisi istega commita (dve kopiji) - odprta najdba v kateremkoli ustavi
  const vsi = (await preberi(root)).pregledi.filter((x) => x.commit === commit);
  if (!vsi.length) return `Za commit ${commit.slice(0, 12)} ni pregleda kode (preglej_kodo: CodeRabbit in slepi pregled).`;
  const odprte = odprteNajdbe(vsi.flatMap((p) => p.najdbe));
  if (odprte.length) return `Pregled commita ${commit.slice(0, 12)} ima ${odprte.length} neoznacenih najdb (${odprte.slice(0, 5).map((n) => n.id).join(", ")}): vsaka mora biti popravljena s preizkusom ali zavrnjena z razlogom.`;
  return null;
}

export async function pregledZa(root: string, commit: string): Promise<PregledKode | null> {
  return (await preberi(root)).pregledi.find((x) => x.commit === commit) ?? null;
}

// --- poln tek na testnem PC ---------------------------------------------------------------------------------------------

/** Slepi pregled 44 #20: nastavitev testnega PC je podpisana (kdor pise v mapo podatkov, ne preusmeri kode na svoj streznik). */
async function podpisNastavitve(root: string, n: NastavitevTestnegaPc): Promise<string> {
  const { kljucCelovitosti } = await import("./keys.server.ts");
  return createHmac("sha256", await kljucCelovitosti("testni-pc", root)).update(kanonicno(n)).digest("hex");
}

export async function preberiTestniPc(root: string): Promise<NastavitevTestnegaPc | null> {
  try {
    const x = JSON.parse(await readFile(path.join(mapaRazvoja(root), DATOTEKA_TESTNEGA_PC), "utf8")) as { nastavitev?: unknown; podpis?: unknown };
    const n = preveriNastavitevTestnegaPc(x?.nastavitev);
    if (!n) return null;
    const p = Buffer.from(typeof x.podpis === "string" ? x.podpis : "");
    const pr = Buffer.from(await podpisNastavitve(root, n));
    return p.length === pr.length && timingSafeEqual(p, pr) ? n : null;
  } catch {
    return null;
  }
}

/** Nastavitev testnega PC (seja lastnika; klic iz streznika, ne orodje modela). */
export async function nastaviTestniPc(root: string, n: unknown): Promise<NastavitevTestnegaPc> {
  const v = preveriNastavitevTestnegaPc(n) ?? ni("Neveljavna nastavitev testnega PC.");
  await mkdir(mapaRazvoja(root), { recursive: true, mode: 0o700 });
  const cilj = path.join(mapaRazvoja(root), DATOTEKA_TESTNEGA_PC);
  const zac = `${cilj}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(zac, JSON.stringify({ nastavitev: v, podpis: await podpisNastavitve(root, v) }), { mode: 0o600, flag: "wx" });
  await zamenjajDatoteko(zac, cilj);
  return v;
}

// --- nastavitev testnega PC v vmesniku (naloga 49, tocka 3) -----------------------------------------------------------

/** Polja obrazca (Nastavitve): naslov in uporabnik se sestavita v cilj ssh; samo lastnik; naslov ne gre v dnevnik ali model. */
export type ObrazecTestnegaPc = { naslov: string; uporabnik: string; kljuc: string; nodeBin: string; npm: string; nodeModules: string; meja: string };
export type StanjeTestnegaPc = { nastavljen: boolean; obrazec: ObrazecTestnegaPc | null };

const vObrazec = (n: NastavitevTestnegaPc): ObrazecTestnegaPc => {
  const i = n.cilj.indexOf("@");
  return { uporabnik: n.cilj.slice(0, i), naslov: n.cilj.slice(i + 1), kljuc: n.kljuc ?? "", nodeBin: n.nodeBin, npm: n.npm, nodeModules: n.nodeModules, meja: n.meja };
};
const niz = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function stanjeTestnegaPcLastnika(token: string | null, dir?: string): Promise<StanjeTestnegaPc> {
  const root = resolveDataDir(dir);
  await (await import("./auth.server.ts")).requireOwner(token, root);
  const n = await preberiTestniPc(root);
  return { nastavljen: !!n, obrazec: n ? vObrazec(n) : null };
}

/** Shrani nastavitev iz obrazca (preveri jo preveriNastavitevTestnegaPc: brez moznosti ssh, absolutne poti, meja 1-99999 M/G). */
export async function shraniTestniPcLastnika(token: string | null, vhod: unknown, dir?: string): Promise<StanjeTestnegaPc> {
  const root = resolveDataDir(dir);
  await (await import("./auth.server.ts")).requireOwner(token, root);
  const o = vhod && typeof vhod === "object" ? (vhod as Record<string, unknown>) : {};
  const kljuc = niz(o.kljuc);
  const n = {
    cilj: `${niz(o.uporabnik)}@${niz(o.naslov)}`,
    ...(kljuc ? { kljuc } : {}),
    nodeBin: niz(o.nodeBin), npm: niz(o.npm), nodeModules: niz(o.nodeModules), meja: niz(o.meja) || "3G",
  };
  await nastaviTestniPc(root, n);
  return stanjeTestnegaPcLastnika(token, root);
}

export type PreverbaTestnegaPc = { ok: boolean; stopnja: "ni-nastavitve" | "ssh" | "systemd" | "ok"; sporocilo: string };

/**
 * »Preveri povezavo«: isti ssh kot poln tek (BatchMode, ConnectTimeout, kljuc) in ista meja (systemd-run --user --scope). Sporocila so
 * stalna besedila po izhodni kodi - stderr ssh (nosi naslov) se ne vrne, ne zapise in ne gre modelu.
 */
export async function preveriTestniPcLastnika(token: string | null, dir?: string, odv: OdvisnostiRazvoja = {}): Promise<PreverbaTestnegaPc> {
  const root = resolveDataDir(dir);
  await (await import("./auth.server.ts")).requireOwner(token, root);
  const n = await preberiTestniPc(root);
  if (!n) return { ok: false, stopnja: "ni-nastavitve", sporocilo: "Testni PC ni nastavljen (ali nastavitev ni veljavna)." };
  const z = odv.zazeni ?? privzetoZazeni;
  const ssh = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", ...(n.kljuc ? ["-i", n.kljuc] : []), n.cilj];
  const meja = await z("ssh", [...ssh, "systemd-run --user --scope -q -p MemoryMax=64M -p MemorySwapMax=0 true"], { cwd: os.tmpdir(), rokMs: 30_000 });
  if (meja.koda === 0) return { ok: true, stopnja: "ok", sporocilo: "Povezava deluje. Meja pomnilnika (systemd-run --user --scope) na testnem PC deluje." };
  if (meja.koda === 255 || meja.koda === 124 || meja.koda === 127) {
    return { ok: false, stopnja: "ssh", sporocilo: "Povezava ssh ni uspela: preverite naslov, uporabnika in ključ (prijava mora delovati brez gesla, BatchMode)." };
  }
  const gol = await z("ssh", [...ssh, "true"], { cwd: os.tmpdir(), rokMs: 30_000 });
  if (gol.koda !== 0) return { ok: false, stopnja: "ssh", sporocilo: "Povezava ssh ni uspela: preverite naslov, uporabnika in ključ (prijava mora delovati brez gesla, BatchMode)." };
  return {
    ok: false,
    stopnja: "systemd",
    sporocilo: "Povezava ssh deluje, uporabniška seja systemd na testnem PC pa ne (meja pomnilnika ne bi delovala, poln tek bi padel). " +
      "Na testnem PC enkrat poženite: sudo loginctl enable-linger <uporabnik>. Do takrat poln tek ni mogoč (Lina ne teče brez meje pomnilnika).",
  };
}

const zig = (d = new Date()) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}`;

/**
 * Tocka 2: poln tek (typecheck, vsi preizkusi z LINA_PODROBNI_POTEK=1, build) za commit vrha kopije na testnem PC, vsak korak z mejo
 * pomnilnika. Arhiv commita (git archive, ne delovno drevo) -> ssh -> izid »IZID t p b« (zadnja vrstica) -> celotni dnevniki lokalno v
 * <podatki>/razvoj/teki/<cas>-<commit>/; vsak padec dobi VZROK.md »VZROK: NEDOKAZAN«. Nedosegljiv testni PC ni uspeh.
 */
export async function polnPreizkus(root: string, mapa: string, odv: OdvisnostiRazvoja = {}): Promise<TekTestnegaPc> {
  const z = odv.zazeni ?? privzetoZazeni;
  const n = (await preberiTestniPc(root)) ?? ni("Testni PC ni nastavljen (Nastavitve: cilj ssh, poti node, npm in node_modules na testnem PC).");
  const k = (await kopijaZaPot(root, mapa)) ?? ni("Pot ni v Linini delovni kopiji.");
  const st = await stanjeKopije(k, z);
  if (!st.cisto) ni("Kopija ima neshranjene spremembe: poln tek velja za commit.");
  const pr = await razlogPregleda(root, st.head);
  if (pr) ni(`Poln tek sele po pregledu kode. ${pr}`);
  const kratko = st.head.slice(0, 12);
  // krog 3 #7: vsak tek svojo novo mapo (lokalno in na testnem PC), stari dnevnik ne more biti dokaz novega teka
  await mkdir(path.join(mapaRazvoja(root), "teki"), { recursive: true, mode: 0o700 });
  const mapaTeka = await mkdtemp(path.join(mapaRazvoja(root), "teki", `${zig()}-${kratko}-`));
  const ssh = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", ...(n.kljuc ? ["-i", n.kljuc] : []), n.cilj];
  const oddaljena = `/tmp/lina-preveri-${kratko}-${randomBytes(4).toString("hex")}`;
  const zapisiTek = async (izid: IzidTestnegaPc, opomba: string): Promise<TekTestnegaPc> => {
    const t: TekTestnegaPc = { kopija: k.pot, commit: st.head, cas: new Date().toISOString(), izid, mapa: mapaTeka, uspeh: jeUspehTestnegaPc(izid), opomba };
    const kode = { typecheck: izid.t, test: izid.p, build: izid.b };
    const padci = (Object.keys(kode) as Array<keyof typeof kode>).filter((p) => kode[p] !== 0);
    const vzrok = padci.map((p) => `## ${p} izhod ${kode[p]} (commit ${kratko})\nVZROK: NEDOKAZAN\nDOKAZ: (izpis ${path.join(mapaTeka, `${p}.log`)}; izolirana ponovitev, isti korak na osnovi, vrstica kode)\n`).join("\n");
    await writeFile(path.join(mapaTeka, "izid.txt"), `commit ${st.head}\nIZID ${izid.t} ${izid.p} ${izid.b}\n${opomba}\n`, { mode: 0o600 });
    if (padci.length) await writeFile(path.join(mapaTeka, "VZROK.md"), `${vzrok}\n`, { mode: 0o600 });
    await spremeni(root, (s) => { s.teki.push(t); });
    return t;
  };
  // slepi pregled 44 #9: git archive uposteva export-ignore/export-subst iz .gitattributes commita - arhiv ne bi bil commit
  // ponovni slepi pregled 44 #3: -z (brez narekovajev) in tudi $GIT_DIR/info/attributes
  const atributi = (await git(z, k, ["ls-tree", "-r", "-z", "--name-only", st.head])).split("\0").filter((d) => /(?:^|\/)\.gitattributes$/i.test(d));
  for (const a of atributi) {
    if (/\bexport-(?:ignore|subst)\b/.test(await git(z, k, ["show", `${st.head}:${a}`]))) ni(`${a} vsebuje export-ignore ali export-subst: arhiv za testni PC ne bi bil enak commitu.`);
  }
  const info = (await git(z, k, ["rev-parse", "--path-format=absolute", "--git-path", "info/attributes"])).trim();
  if (/\bexport-(?:ignore|subst)\b/.test(await readFile(info, "utf8").catch(() => ""))) ni("info/attributes repozitorija vsebuje export-ignore ali export-subst: arhiv ne bi bil enak commitu.");
  // krog 3 #6: ident in filter spremenita vsebino arhiva (razsiritev, smudge)
  for (const a of atributi) {
    if (/(?:^|\s)(?:ident|filter=\S+)/m.test(await git(z, k, ["show", `${st.head}:${a}`]))) ni(`${a} vsebuje ident ali filter: arhiv za testni PC ne bi bil enak commitu.`);
  }
  const zac = await mkdtemp(path.join(os.tmpdir(), "lina-arhiv-"));
  const arhiv = path.join(zac, "izvor.tar");
  // oddaljena mapa se pobrise na koncu, razen ce kak dnevnik ni prenesen (ostane kot dokaz na testnem PC)
  let pocistiOddaljeno = true;
  try {
    // naloga 107: core.eol=lf, ker git() poda lastnikov core.eol (z eol=crlf in text=auto bi arhiv dobil CRLF namesto vsebine commita)
    await git(z, k, ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "-c", "core.attributesFile=/dev/null", "archive", "--format=tar", "-o", arhiv, st.head], undefined, 300_000);
    const prenos = await z("ssh", [...ssh, `rm -rf ${oddaljena} && mkdir -p ${oddaljena} && tar -x -C ${oddaljena} && ln -s ${n.nodeModules} ${oddaljena}/node_modules`], { cwd: k.pot, rokMs: 10 * 60_000, vhodDatoteka: arhiv });
    if (prenos.koda !== 0) return zapisiTek({ t: 90, p: 90, b: 90 }, prenos.koda === 255 ? "Testni PC ni dosegljiv (ssh 255): tek NI opravljen." : `Priprava kopije na testnem PC ni uspela (koda ${prenos.koda}).`);
    const tek = await z("ssh", [...ssh, ukazTestnegaPc(n, oddaljena)], { cwd: k.pot, rokMs: 60 * 60_000 });
    if (tek.koda === 255) return zapisiTek({ t: 90, p: 90, b: 90 }, "Povezava s testnim PC je med tekom padla (ssh 255): tek NI opravljen.");
    const izid = razberiIzidTestnegaPc(tek.izpis);
    let opomba = tek.koda === 124 ? "Rok teka je potekel." : "";
    for (const d of ["typecheck", "test", "build"]) {
      const r = await z("ssh", [...ssh, `cat ${oddaljena}/${d}.log`], { cwd: k.pot, rokMs: 5 * 60_000, izhodDatoteka: path.join(mapaTeka, `${d}.log`) });
      if (r.koda !== 0) {
        pocistiOddaljeno = false;
        opomba += ` Dnevnik ${d} ni prenesen (ostane na testnem PC v ${oddaljena}).`;
      }
    }
    // slepi pregled 44 #10: koda 0 brez povzetka preizkusov (# pass N > 0, # fail 0) ni dokaz, da so preizkusi tekli
    if (izid.p === 0 && !dokazPreizkusov(await readFile(path.join(mapaTeka, "test.log"), "utf8").catch(() => ""))) {
      izid.p = 92;
      opomba += " Dnevnik test nima povzetka uspelih preizkusov (# pass N, # fail 0): tek ni dokaz.";
    }
    return zapisiTek(izid, opomba.trim());
  } finally {
    // samo ta nakljucna pot (/tmp/lina-preveri-<commit>-<hex>), nic drugega
    if (pocistiOddaljeno) await z("ssh", [...ssh, `rm -rf ${oddaljena}`], { cwd: k.pot, rokMs: 60_000 }).catch(() => undefined);
    await unlink(arhiv).catch(() => undefined);
    await import("node:fs/promises").then((f) => f.rmdir(zac)).catch(() => undefined);
  }
}

const uspelTek = (s: Stanje, commit: string) => s.teki.some((t) => t.commit === commit && t.uspeh);
/** Uspel poln tek na testnem PC za commit (lokalna gradnja deb ga zahteva enako kot gradnja na GitHubu; slepi pregled 44 #11). */
export const jeUspelTek = async (root: string, commit: string) => uspelTek(await preberi(root), commit);

// --- potisk ---------------------------------------------------------------------------------------------------------

/**
 * Tocka 4: pregled zasebnosti VSEH commitov, ki bi sli na GitHub (`rev-list commit --not --remotes`): avtor Safeer, v dodanih vrsticah
 * in sporocilih brez skrivnosti, IP naprav domacega omrezja, domace poti in uporabniskega imena. Vrne zadetke (brez vrednosti).
 */
export async function pregledZasebnosti(root: string, pot: string, commit: string, odv: OdvisnostiRazvoja = {}): Promise<ZadetekZasebnosti[]> {
  const kopija: CiljGita = (await kopijaZaPot(root, pot)) ?? pot;
  const z = odv.zazeni ?? privzetoZazeni;
  // slepi pregled 44 #7: novi = ki jih ni na origin (commit, ki je ze na drugem oddaljenem repozitoriju, gre na GitHub prvic)
  const commiti = (await git(z, kopija, ["rev-list", "--max-count=301", commit, "--not", "--remotes=origin"])).split("\n").filter((c) => /^[0-9a-f]{40}$/.test(c));
  if (commiti.length > 300) ni("Vec kot 300 novih commitov: pregleda zasebnosti ne zmorem v enem potisku.");
  const dom = odv.dom ?? os.homedir();
  const uporabnik = odv.uporabnik ?? os.userInfo().username;
  const zadetki: ZadetekZasebnosti[] = [];
  for (const c of commiti) {
    // krog 3 #11: tudi ime avtorja in commiterja (lastnikovo ime ne gre na GitHub)
    const [ae, ce, an, cn] = (await git(z, kopija, ["log", "-1", "--format=%ae%n%ce%n%an%n%cn", c])).split("\n").map((x) => x.trim());
    if (![ae, ce].every((a) => DOVOLJENI_AVTORJI.has(a ?? "")) || an !== "Safeer" || cn !== "Safeer") zadetki.push({ commit: c, datoteka: "", vrsta: "avtor" });
    const sporocilo = (await git(z, kopija, ["log", "-1", "--format=%B", c])).split("\n").map((v) => `+${v}`).join("\n");
    zadetki.push(...preglejDodaneVrstice(c, `+++ b/(sporocilo commita)\n@@ sporocilo @@\n${sporocilo}`, { dom, uporabnik }));
    // ponovni slepi pregled 44 #12: merge commit proti prvemu staršu (kombiniran diff --cc bi skril dodane vrstice)
    const diff = await git(z, kopija, ["-c", "core.quotePath=false", "show", "--format=", "--no-color", "--no-ext-diff", "--diff-merges=first-parent", "-U0", c], undefined, 120_000);
    zadetki.push(...preglejDodaneVrstice(c, diff, { dom, uporabnik }));
  }
  return zadetki;
}

/** Slepi pregled 44 #12 (AGENTS: spremembe .github/ in zaupno/ gredo prek lastnika in neodvisnega pregleda): datoteke tokov v novih commitih. */
export async function tokoviVCommitih(kopija: CiljGita, commit: string, z: Zazeni = privzetoZazeni): Promise<string[]> {
  // ponovni slepi pregled 44 #2: -z in quotePath=false (pot z ne-ASCII znaki ni v narekovajih), -m: tudi datoteke merge commitov
  const datoteke = await git(z, kopija, ["-c", "core.quotePath=false", "log", "-m", "-z", "--format=", "--name-only", "--no-renames", commit, "--not", "--remotes=origin"]);
  return [...new Set(datoteke.split("\0").map((d) => d.replace(/^\n+/, "")).filter((d) => /^(?:\.github|zaupno)\//i.test(d)))];
}

/**
 * Tocka 4/5: potisk veje kopije na GitHub. Lastnikov »da« za TA klic (en da = en potisk; potrjeno iz konteksta), commit pripet v
 * argumentih in enak vrhu, cisto drevo, pregled kode brez odprtih najdb, uspel poln tek na testnem PC za isti commit, origin je
 * safeerOS/Lina, zasebnost brez zadetkov. Brez --force (refspec commit:refs/heads/veja; ne-hiter-naprej zavrne GitHub).
 */
export async function potisniVejo(root: string, o: { mapa: string; commit: string; potrjeno: boolean }, odv: OdvisnostiRazvoja = {}): Promise<{ veja: string; commit: string; commitov: number }> {
  const z = odv.zazeni ?? privzetoZazeni;
  if (o.potrjeno !== true) ni("Potisk potrdi lastnik (en »da« = en potisk).");
  const k = (await kopijaZaPot(root, o.mapa)) ?? ni("Pot ni v Linini delovni kopiji.");
  const st = await stanjeKopije(k, z);
  if (st.head !== o.commit) ni("Vrh kopije ni potrjeni commit.");
  if (!st.cisto) ni("Kopija ima neshranjene spremembe.");
  const pr = await razlogPregleda(root, o.commit);
  if (pr) ni(pr);
  if (!uspelTek(await preberi(root), o.commit)) ni("Za ta commit ni uspesnega polnega teka na testnem PC (poln_preizkus).");
  const { REPOZITORIJ, oblikaVeje } = await import("./gradnje-github.ts");
  if (!oblikaVeje(k.veja)) ni("Ime veje kopije ni dovoljeno.");
  // slepi pregled 44 #19: zasidran naslov GitHuba, tudi naslov za potisk (pushurl)
  const [lastnik, repo] = REPOZITORIJ.split("/");
  const pravi = new RegExp(`^(?:https://github\\.com/|git@github\\.com:|ssh://git@github\\.com/)${lastnik}/${repo}(?:\\.git)?$`);
  // krog 3 #4: nastavitve gita, ki preusmerijo potisk ali ukaz ssh (insteadOf, pushInsteadOf, sshCommand, receivepack, proxy) = ni potiska
  const pripeto = await okoljeKopije(z, k);
  const preusmeritve = await z("git", ["-C", k.pot, ...GIT_VARNO, "config", "--get-regexp", "^(url\\..*\\.(push)?insteadof|core\\.sshcommand|remote\\..*\\.(receivepack|proxy)|http\\..*proxy)$"], { cwd: k.pot, rokMs: 30_000, env: { ...okoljeOrodij(process.env, true), GIT_CONFIG_NOSYSTEM: "1", ...pripeto } });
  // slepi pregled 61 (2. krog) #7: koda 1 = ni zadetka; druga koda = nastavitev ni prebrana
  if (preusmeritve.koda !== 0 && preusmeritve.koda !== 1) ni("Nastavitev gita kopije ni bilo mogoce prebrati: potiska ne izvedem.");
  if (preusmeritve.koda === 0 && preusmeritve.izpis.trim()) ni("Nastavitve gita preusmerijo potisk ali ukaz ssh (insteadOf, sshCommand, receivepack, proxy): potiska ne izvedem.");
  // ponovni slepi pregled 44 #4: vsi naslovi (--all), natanko en za potisk; potisk na ta naslov, brez kavljev
  let naslov = "";
  for (const a of [["remote", "get-url", "--all", "origin"], ["remote", "get-url", "--push", "--all", "origin"]]) {
    const urls = (await git(z, k, a)).split("\n").map((u) => u.trim()).filter(Boolean);
    if (urls.length !== 1 || !pravi.test(urls[0]!)) ni(`origin ni ${REPOZITORIJ} (natanko en naslov).`);
    naslov = urls[0]!;
  }
  const tokovi = await tokoviVCommitih(k, o.commit, z);
  if (tokovi.length) ni(`Novi commiti spreminjajo tokove ali zaupno gradnjo (${tokovi.slice(0, 5).join(", ")}): ta potisk opravi vodja po neodvisnem pregledu.`);
  const zadetki = await pregledZasebnosti(root, k.pot, o.commit, odv);
  if (zadetki.length) ni(`Pregled zasebnosti je ustavil potisk: ${zadetki.slice(0, 10).map((x) => `${x.commit.slice(0, 8)} ${x.datoteka || "-"}: ${x.vrsta}`).join("; ")}.`);
  const commitov = (await git(z, k, ["rev-list", "--count", o.commit, "--not", "--remotes=origin"])).trim();
  // naloga 61: pripeta upravna mapa ali nastavitev kopije preverjena tik pred potiskom; globalna ostane (prijava gh), sistemska ne
  const pripetoPotisk = await okoljeKopije(z, k);
  const r = await z("git", ["-C", k.pot, ...GIT_VARNO, "push", naslov, `${o.commit}:refs/heads/${k.veja}`], { cwd: k.pot, rokMs: 5 * 60_000, env: { ...okoljeOrodij(process.env, true), GIT_CONFIG_NOSYSTEM: "1", ...pripetoPotisk } });
  if (r.koda !== 0) ni(`Potisk ni uspel (koda ${r.koda}).`);
  // krog 3 #10: potisk na naslov ne posodobi sledilne veje; brez nje bi naslednji pregled znova stel ze potisnjene commite
  await z("git", ["-C", k.pot, ...GIT_VARNO, "update-ref", `refs/remotes/origin/${k.veja}`, o.commit], { cwd: k.pot, rokMs: 30_000, env: { ...okoljeOrodij(), ...GIT_OKOLJE_VARNO, ...pripetoPotisk } });
  return { veja: k.veja, commit: o.commit, commitov: Number(commitov) || 0 };
}

// --- gradnja na GitHubu --------------------------------------------------------------------------------------------------

/**
 * Ena funkcija za sprozitev toka na GitHubu (tudi za nalogo 45 - zaupna gradnja jo poklice po svojem pregledu): commit mora imeti
 * opravljen pregled kode in uspel poln tek na testnem PC; veja na GitHubu mora biti PRAV na tem commitu (predlog prebere vrh veje).
 * Nastane predlog gradnje, ki ga potrdi lastnik (gradnje-github: potrdi -> gh workflow run); spremljanje prebere opozorila in sha256.
 */
export async function sproziGradnjoNaGithubu(root: string, o: { tok: import("./gradnje-github.ts").Tok; veja: string; commit: string }, odv: OdvisnostiRazvoja = {}): Promise<import("./gradnje-github.server.ts").ZapisGradnje> {
  // naloga 49: zaprt seznam tokov (gradnja.yml, racunalnik.yml in zaupna-gradnja.yml iz naloge 45) - vse gredo skozi ista vrata
  const { jeTok } = await import("./gradnje-github.ts");
  if (!jeTok(o.tok)) ni("Tok ni na zaprtem seznamu gradenj.");
  const pr = await razlogPregleda(root, o.commit);
  if (pr) ni(pr);
  if (!uspelTek(await preberi(root), o.commit)) ni("Za ta commit ni uspesnega polnega teka na testnem PC: gradnja na GitHubu se ne sprozi.");
  const { opustiPredlog, predlagajGradnjo } = await import("./gradnje-github.server.ts");
  const g = (await predlagajGradnjo(root, o.tok, o.veja, odv.gradnje ?? {}, "lina", true)) ?? ni("Gradnje ni bilo mogoce predlagati (izklopljeno, tok ali veja ni dovoljena, ali ze caka drug Linin predlog).");
  if (g.commit !== o.commit) {
    await opustiPredlog(root, g.id);
    ni(`Veja ${o.veja} je na GitHubu na drugem commitu (${(g.commit ?? "?").slice(0, 12)}): najprej potisni_vejo. Predlog ${g.id} je opuscen.`);
  }
  return g;
}

/** Za gradnje-github potrdi(): zagon toka samo za commit z opravljenim pregledom kode (vse poti: zavihek, telefon, dovoljenje za podobne). */
export const razlogProtiGradnji = (root: string, commit: string | null) => razlogPregleda(resolveDataDir(root), commit);
