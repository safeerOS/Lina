/**
 * Lina kot vodja (lastnik 24. 11. 2026): kopija za agenta, diff za slepi pregled, zdruzitev po vrsti s preizkusi z mejo pomnilnika in
 * uveljavitev v izvirniku. Samo disk in procesi (argv, brez lupine); odlocitve o poteku so v claude-naloge.server.ts (korakVodje).
 *
 * Varnost:
 * - Vse poti so pod <podatki>/delo (izpeljane v kodi, nikoli iz vhoda); izvirnik se spremeni samo v uveljavi() po potrditvi zgostitve.
 * - git z izklopljenimi kljukami (core.hooksPath), brez zunanjega diffa in textconv, z identiteto Line; diff brez sledenja povezavam,
 *   z mejo velikosti in rokom. N1 (pregled agentov 24. 11.): git Line bere samo lokalno nastavitev repozitorija (brez globalne in
 *   sistemske) in pred vsakim ukazom zavrne vsak kljuc zunaj seznama VARNE_NASTAVITVE (filter.*, merge.*, diff.*, include ...), ki bi
 *   izvedel ukaz; worktree pod <podatki>/delo mora imeti .git datoteko, ki kaze v <projekt>/.git/worktrees (zamenjan .git = zavrnitev).
 * - Preizkusi dela agenta z omejenimi mapami (N4) tecejo samo v peskovniku (DepsVodje.peskovnik), sicer se ne pozenejo.
 * - Preizkusi samo z mejo pomnilnika (systemd-run --user --scope, MemoryMax); brez nje se ne pozenejo in se ne zdruzi.
 * - Brez brisanja: neuspel poskus zdruzitve brez gita ostane v svoji mapi; z gitom se razveljavi samo v worktree zdruzitve (reset na
 *   prejsnjo potrditev zdruzitve, ki je tudi varnostna kopija pred zdruzitvijo).
 * Tajnica (klici) te datoteke ne uvaza (kanal-claude.test.ts PREPOVEDANO_ZA_KLIC: claude-naloge*).
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { chmod, copyFile, cp, lstat, mkdir, open, readdir, readFile, readlink, realpath, rm, symlink, unlink } from "node:fs/promises";
import path from "node:path";
import { MAPA_NALOG } from "./claude-naloge.ts";
import { jeWindows, ukazUstavitveDrevesa } from "./platforma.server.ts";
import { VARNE_NASTAVITVE } from "./git-varno.ts";
import { jeDatotekaVaroval } from "./zaveza.ts";
import { DATOTEKA_DIFFA, MAPA_DELA, jeArgvPreizkusa, zgostitevUveljavitve, type OpisNapake, type VodjaNaloge } from "./claude-naloge-vodja.ts";
import { odpriBrezPovezave } from "./odpri-brez-povezave.server.ts";
import { znotrajPoti } from "./pot-znotraj.ts";

/** izpis = stdout (git ga razbira kot oznako commita), napaka = stderr (opozorila gita ne pokvarijo izpisa). */
export type IzidUkaza = { koda: number | null; izpis: string; potekel: boolean; napaka?: string };
/** Zagon programa brez lupine z rokom (ubije celo skupino procesov); izhod v datoteko z mejo velikosti (diff). */
export type Izvedi = (program: string, args: readonly string[], o: { cwd: string; rokMs: number; okolje: NodeJS.ProcessEnv; izhod?: string }) => Promise<IzidUkaza>;

export type DepsVodje = {
  najdi: (ime: string) => string | null;
  platforma: NodeJS.Platform;
  izvedi: Izvedi;
  /** Zagon ukazov preizkusov (ze z mejo pomnilnika); locen, da preizkusi Line ne pozenejo pravega npm test. */
  izvediPreizkus: Izvedi;
  okolje: NodeJS.ProcessEnv;
  /** N4: predpona bwrap (do "--") za preizkuse v mapi zdruzitve; brez nje se preizkusi dela agenta z omejenimi mapami ne pozenejo. */
  peskovnik?: (mapa: string) => Promise<string[] | null>;
};

/** Zdruzeno delo vec agentov enega projekta (locen worktree ali mapa pod <podatki>/delo/zdruzitev-<id>). */
export type Zdruzitev = {
  id: string;
  projekt: string;
  git: boolean;
  /** Trenutno zdruzeno stanje (git: worktree veje zdruzitve; sicer zadnja uspela mapa poskusa). */
  pot: string;
  /** git: commit izvirnika ob nastanku; sicer posnetek izvirnika ob nastanku. */
  osnova: string;
  /** git: zadnja uspela potrditev zdruzitve (varnostna kopija pred naslednjo); sicer prazno. */
  glava: string;
  veja: string | null;
  naloge: string[];
  n: number;
  /** Zgostitev, ki jo lastnik potrdi z »Uveljavi« (projekt + sha diffa od osnove do zdruzitve). */
  zgostitev: string | null;
  diff: string | null;
  /** Lastnik je kliknil »Uveljavi«, izvirnik pa je sel naprej: Lina zdruzitev posodobi z izvirnikom (korak vodje). */
  osvezi?: boolean;
  /** Zakaj zadnja posodobitev z izvirnikom ni uspela (lastnik odloci). */
  razlog?: "spor" | "padlo" | "brez-meje" | "vrnjen" | "brez-peskovnika" | "uveljavi" | null;
  /** Tocki 7/8: zakaj »Uveljavi« ni uspel (besedilo za lastnika) in pot izvozenega popravka za rocni pregled. */
  opis?: OpisNapake;
  podrobnost?: string;
  izvoz?: string;
  /** N4: v zdruzitvi je delo agenta z omejenimi mapami - preizkusi samo v peskovniku (za vedno, tudi po neuspelem poskusu). */
  omejeno?: boolean;
  /**
   * T1 (27. 12. 2026): pregledani commiti nalog iz posnetka, katerih delez (posnetek..glava) je bil PRENESEN na zdruzitev (posnetek sam ni
   * prednik zdruzitve). Dokaz za odcepljene naloge in za odstranitev kopije; »Uveljavi« sme ob lastnikovih neshranjenih spremembah samo tu.
   */
  preneseni?: string[];
};

const NAJVEC_IZPISA = 64 * 1024;
export const MEJA_DIFFA_B = 20 * 1024 * 1024;
const NAJVEC_DATOTEK = 50_000;
const NAJVEC_BAJTOV_KOPIJE = 1024 * 1024 * 1024;
const ROK_GIT_MS = 120_000;
const ROK_PREIZKUSA_MS = 20 * 60_000;
export const MEJA_POMNILNIKA = "3G";
/** Mape, ki ne gredo v kopijo ali diff: odvisnosti (povezava na izvirnik), naloge Line, git. */
const IZPUSCENO = new Set(["node_modules", MAPA_NALOG, ".git"]);

/** SIGKILL celemu drevesu otroka, zagnanega z detached (privzetoIzvedi, privzetaPreverba): skupina procesov, na Windows taskkill /T. */
export function ubijDrevo(otrok: ChildProcess): void {
  const pid = otrok.pid;
  if (!pid) return;
  const u = ukazUstavitveDrevesa(pid);
  if (u) {
    execFile(u.ukaz, u.args, { windowsHide: true }, (napaka) => {
      if (napaka) otrok.kill("SIGKILL");
    });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    otrok.kill("SIGKILL");
  }
}

export const privzetoIzvedi: Izvedi = (program, args, o) =>
  new Promise((razresi) => {
    let izpis = "";
    let napaka = "";
    let potekel = false;
    let koncano = false;
    let bajtov = 0;
    const datoteka = o.izhod ? createWriteStream(o.izhod, { flags: "w", mode: 0o600 }) : null;
    const otrok = spawn(program, [...args], {
      cwd: o.cwd,
      env: o.okolje,
      // kot privzetaPreverba: svoja skupina procesov (po roku se ubije cela skupina)
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: false,
    });
    const ubij = () => {
      potekel = true;
      ubijDrevo(otrok);
    };
    const konec = (koda: number | null) => {
      if (koncano) return;
      koncano = true;
      clearTimeout(rok);
      clearTimeout(varovalo);
      const izid = { koda: potekel ? null : koda, izpis: izpis.slice(0, NAJVEC_IZPISA), potekel, napaka: napaka.slice(0, NAJVEC_IZPISA) };
      if (datoteka) datoteka.end(() => razresi(izid));
      else razresi(izid);
    };
    datoteka?.on("error", ubij);
    otrok.stdout?.on("data", (k: Buffer) => {
      if (datoteka) {
        bajtov += k.length;
        if (bajtov > MEJA_DIFFA_B) ubij();
        else datoteka.write(k);
      } else if (izpis.length < NAJVEC_IZPISA) izpis += k.toString("utf8");
    });
    otrok.stderr?.on("data", (k: Buffer) => {
      if (napaka.length < NAJVEC_IZPISA) napaka += k.toString("utf8");
    });
    const rok = setTimeout(ubij, o.rokMs);
    const varovalo = setTimeout(() => konec(null), o.rokMs + 5000);
    otrok.once("error", () => konec(null));
    otrok.once("close", (koda) => konec(koda));
  });

/** Preizkus z mejo pomnilnika (systemd-run --user --scope; samo Linux s systemd); brez systemd-run ali na Windows null (ni zagona brez meje). */
export function ukazZMejo(najdi: (ime: string) => string | null, platforma: NodeJS.Platform, argv: readonly string[], meja = MEJA_POMNILNIKA): string[] | null {
  if (jeWindows(platforma)) return null;
  const sr = najdi("systemd-run");
  if (!sr) return null;
  return [sr, "--user", "--scope", "--quiet", "-p", `MemoryMax=${meja}`, "-p", "MemorySwapMax=0", ...argv];
}

/** Polna oznaka commita (argument gitu iz zapisa stanja nikoli ne more biti zastavica). */
const jeCommit = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{40,64}$/.test(v);

function znotraj(koren: string, pot: string): boolean {
  return znotrajPoti(koren, pot, false);
}

/** Pot mora biti pod <podatki>/delo (zapis stanja je Linin, a poti se ne verjame na slepo). */
export function vDelu(root: string, p: unknown): p is string {
  return typeof p === "string" && path.isAbsolute(p) && znotraj(path.join(root, MAPA_DELA), path.resolve(p));
}

const GIT_NASTAVITVE = [
  "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "user.name=Lina", "-c", "user.email=lina@localhost.invalid",
  "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", "-c", "core.quotePath=false", "-c", "core.attributesFile=/dev/null",
];
/** N1: brez globalne in sistemske nastavitve in atributov (tam so lahko gonilniki filtrov, npr. lfs) - velja samo lokalna, ki se preveri. */
const GIT_OKOLJE = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ATTR_NOSYSTEM: "1" };

// naloga 61: seznam je v git-varno.ts (uporabi ga tudi razvojni-tok.server.ts); izvoz ostane za zaupno.server.ts
export { VARNE_NASTAVITVE };

/** Klic gita brez preverbe (samo za preverbo nastavitve). */
async function gitSurovo(d: DepsVodje, cwd: string, args: readonly string[], izhod?: string): Promise<IzidUkaza> {
  const g = d.najdi("git");
  if (!g) return { koda: null, izpis: "git ni najden", potekel: false };
  return d.izvedi(g, [...GIT_NASTAVITVE, ...args], { cwd, rokMs: ROK_GIT_MS, okolje: { ...d.okolje, ...GIT_OKOLJE }, izhod });
}

/**
 * N1: nastavitev repozitorija v cwd (lokalna + worktree + vkljucene) ima samo VARNE_NASTAVITVE; sicer napaka »git nastavitve«. Preverba
 * pred VSAKIM ukazom (agent lahko nastavitev spremeni vmes); `git config --list` sam ne izvede nicesar.
 */
async function preveriNastavitve(d: DepsVodje, cwd: string): Promise<void> {
  const r = await gitSurovo(d, cwd, ["config", "--list", "--show-scope", "-z"]);
  // odrezan izpis bi pustil del nastavitve nepreverjen
  if (r.koda !== 0 || r.izpis.length >= NAJVEC_IZPISA) throw new Error("git nastavitve");
  // -z: »obseg\0kljuc\nvrednost\0« ...; obseg »command« so samo zastavice -c Line (GIT_NASTAVITVE)
  const deli = r.izpis.split("\0");
  for (let i = 0; i + 1 < deli.length; i += 2) {
    const ime = deli[i + 1]!.split("\n")[0] ?? "";
    if (deli[i] !== "command" && !VARNE_NASTAVITVE.test(ime)) throw new Error(`git nastavitve: ${ime.slice(0, 80)}`);
  }
}

export async function git(d: DepsVodje, cwd: string, args: readonly string[], izhod?: string): Promise<IzidUkaza> {
  try {
    await preveriNastavitve(d, cwd);
  } catch (e) {
    return { koda: null, izpis: "", potekel: false, napaka: (e as Error).message };
  }
  return gitSurovo(d, cwd, args, izhod);
}

/**
 * N1b: worktree Line (kopija naloge ali zdruzitev pod <podatki>/delo) mora imeti .git kot navadno datoteko »gitdir: X«, kjer je X v
 * <projekt>/.git/worktrees - agent, ki .git zamenja z lastnim repozitorijem (ali povezavo), se zavrne z »git kopije«.
 */
async function preveriWorktree(projekt: string, mapa: string): Promise<void> {
  const v = await preberiMalo(path.join(mapa, ".git"));
  const m = v?.match(/^gitdir: (.+)\n?$/);
  const koren = await realpath(path.join(projekt, ".git", "worktrees")).catch(() => null);
  const cilj = m && path.isAbsolute(m[1]!) ? await realpath(m[1]!).catch(() => null) : null;
  if (!koren || !cilj || !znotraj(koren, cilj) || path.dirname(cilj) !== koren) throw new Error("git kopije");
}

/**
 * NALOGA-97: git add zavrne (koda 1, »paths are ignored«) izlocitev poti, ki jo .gitignore ze prezre - npr. node_modules kot prava mapa
 * ali kot spoj NTFS na Windows (poveziOdvisnosti). Taka pot se v add ne doda tudi brez izlocitve, zato se izlocitev izpusti; ostane, ce pot
 * ni prezrta (simbolna povezava na Linuxu) ali ima sledene datoteke (add -A bi jih sicer dodal).
 */
async function izlocitveZaAdd(d: DepsVodje, cwd: string, imena: readonly string[]): Promise<string[]> {
  const izid: string[] = [];
  for (const ime of imena) {
    const prezrto = (await git(d, cwd, ["check-ignore", "-q", "--", ime])).koda === 0;
    const sledene = prezrto ? (await git(d, cwd, ["ls-files", "--", ime])) : null;
    if (!prezrto || !sledene || sledene.koda !== 0 || sledene.izpis.trim()) izid.push(`:(exclude)${ime}`);
  }
  return izid;
}

async function gitOk(d: DepsVodje, cwd: string, args: readonly string[]): Promise<string> {
  const r = await git(d, cwd, args);
  if (r.koda !== 0) throw new Error(`git ${args[0]}: ${(r.napaka || r.izpis).slice(0, 300)}`);
  return r.izpis.trim();
}

/** Naloga 60: izvirnik je cist git repozitorij (koren = mapa) - samo tak dobi samodejno kopijo. */
export async function jeCistGit(d: DepsVodje, projekt: string): Promise<boolean> {
  return (await cistGit(d, projekt)) !== null;
}

/** Commit HEAD, ce je mapa koren git repozitorija brez nezapisanih sprememb (razen nalog Line); sicer null (kopija mape). */
async function cistGit(d: DepsVodje, projekt: string): Promise<string | null> {
  try {
    const top = await gitOk(d, projekt, ["rev-parse", "--show-toplevel"]);
    if ((await realpath(top)) !== (await realpath(projekt))) return null;
    // brez trim: prva vrstica » M pot« bi izgubila presledek in slice(3) bi odrezal prvo crko poti
    const r = await git(d, projekt, ["status", "--porcelain"]);
    if (r.koda !== 0) return null;
    const status = r.izpis.replace(/\n+$/, "");
    if (status.split("\n").some((v) => v.trim() && !v.slice(3).startsWith(`${MAPA_NALOG}/`))) return null;
    return await gitOk(d, projekt, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    return null;
  }
}

/** Kopija mape brez node_modules, .lina-naloge in .git; povezave se kopirajo dobesedno; meja stevila datotek in bajtov. */
async function kopirajMapo(iz: string, v: string): Promise<void> {
  let datotek = 0;
  let bajtov = 0;
  await cp(iz, v, {
    recursive: true,
    verbatimSymlinks: true,
    errorOnExist: true,
    force: false,
    filter: async (src) => {
      if (src !== iz && IZPUSCENO.has(path.basename(src))) return false;
      const st = await lstat(src);
      if (++datotek > NAJVEC_DATOTEK) throw new Error("kopija: prevec datotek");
      if (st.isFile()) bajtov += st.size;
      if (bajtov > NAJVEC_BAJTOV_KOPIJE) throw new Error("kopija: prevelika");
      return st.isFile() || st.isDirectory() || st.isSymbolicLink();
    },
  });
}

/** node_modules izvirnika kot povezava (preizkusi v kopiji); ne kopira se in ni v diffu. */
async function poveziOdvisnosti(projekt: string, kopija: string): Promise<void> {
  const nm = path.join(projekt, "node_modules");
  try {
    if (!(await lstat(nm)).isDirectory()) return;
    // vrsta velja samo na Windows (junction ne potrebuje skrbniskih pravic); drugod je Node ne uporablja
    await symlink(nm, path.join(kopija, "node_modules"), "junction");
  } catch {
    /* brez odvisnosti ali ze obstaja */
  }
}

/** Stanje izvirnika za samodejno kopijo: cist git, git z neshranjenimi spremembami (kopija iz oznacenega posnetka) ali null (ni git, ni koren). */
export async function stanjeGita(d: DepsVodje, projekt: string): Promise<"cist" | "umazan" | null> {
  if ((await cistGit(d, projekt)) !== null) return "cist";
  return (await glavaKorena(d, projekt).catch(() => null)) ? "umazan" : null;
}

/** HEAD, ce je mapa koren git repozitorija (ne glede na neshranjene spremembe); sicer napaka. */
async function glavaKorena(d: DepsVodje, projekt: string): Promise<string> {
  const top = await gitOk(d, projekt, ["rev-parse", "--show-toplevel"]);
  if ((await realpath(top)) !== (await realpath(projekt))) throw new Error("posnetek: ni koren");
  const glava = await gitOk(d, projekt, ["rev-parse", "--verify", "HEAD"]);
  if (!jeCommit(glava)) throw new Error("posnetek: HEAD");
  return glava;
}

/** Meja skupne velikosti spremenjenih in novih datotek v posnetku (vsaka gre kot objekt v .git izvirnika in ostane tam): nad njo naloga dela v izvirniku. */
export const NAJVEC_BAJTOV_NESLEDENIH = 200 * 1024 * 1024;

/**
 * Lastnikova GLOBALNA nastavitev gita (samo branje ene vrednosti poti; nic se ne izvede) - Linin git globalne nastavitve sicer ne vidi
 * (GIT_OKOLJE). Privzeta pot po gitu, ce ni nastavljena; null = ni uporabne poti.
 */
async function lastnikovaPot(d: DepsVodje, projekt: string, kljuc: "core.excludesFile" | "core.attributesFile", privzeta: string): Promise<string | null> {
  const g = d.najdi("git");
  if (!g) return null;
  const r = await d.izvedi(g, ["config", "--global", "--includes", "--type=path", "--get", kljuc], { cwd: projekt, rokMs: ROK_GIT_MS, okolje: d.okolje });
  const dom = d.okolje.HOME ?? "";
  const pot = r.koda === 0 && r.izpis.trim() ? r.izpis.trim() : path.join(d.okolje.XDG_CONFIG_HOME || path.join(dom, ".config"), "git", privzeta);
  return path.isAbsolute(pot) && !/[\n\0]/.test(pot) ? pot : null;
}

/**
 * Lastnik 27. 12. 2026 (»Spremebe se morejo shraniti označeno«): neshranjene spremembe izvirnika kot commit pod refs/lina/posnetek/<id>
 * (stars HEAD, avtor Lina). Lastnikovo delovno drevo, indeks, veja in HEAD se NE spremenijo: zacasni indeks v Linini mapi naloge je KOPIJA
 * lastnikovega (nespremenjene datoteke se ne zgostijo znova, zastavice skip-worktree veljajo), nato `add -A`, write-tree, commit-tree.
 * `add -A` spostuje .gitignore projekta IN lastnikov globalni core.excludesFile (T2); kar ni prezrto, GRE v posnetek (tudi datoteka s
 * skrivnostjo, ki je lastnik ni prezrl) - posnetek zato nikoli ne postane prednik lastnikove veje (T1, zdruzi) in pregledovalec ga ne vidi.
 * Posnetka NI (naloga dela v izvirniku z razlogom): spremenjena ali nova pot z atributom filter (LFS - Linin git gonilnika nima, v
 * objekte bi sla surova vsebina), nov vgnezden repozitorij (bil bi kazalec brez vsebine), spremembe nad mejo velikosti, nerazreseni spori
 * v indeksu. Brez stash, veje ali taga. Obstojeca oznaka se nikoli ne prepise (update-ref s praznim pricakovanim stanjem).
 */
export async function posnetekSprememb(d: DepsVodje, root: string, id: string, projekt: string, zdaj = new Date()): Promise<{ ref: string; commit: string }> {
  if (!/^[a-f0-9]{8,32}$/.test(id)) throw new Error("posnetek: id");
  const glava = await glavaKorena(d, projekt);
  const mapa = path.join(root, MAPA_DELA, id);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const indeks = path.join(mapa, "posnetek.index");
  const prezri = await lastnikovaPot(d, projekt, "core.excludesFile", "ignore");
  const atributi = await lastnikovaPot(d, projekt, "core.attributesFile", "attributes");
  const c = prezri ? ["-c", `core.excludesFile=${prezri}`] : [];
  // GIT_OPTIONAL_LOCKS=0: noben ukaz posnetka ne osvezi lastnikovega indeksa
  const di: DepsVodje = { ...d, okolje: { ...d.okolje, GIT_INDEX_FILE: indeks, GIT_OPTIONAL_LOCKS: "0" } };
  try {
    const lastnikov = path.resolve(projekt, await gitOk(d, projekt, ["rev-parse", "--git-path", "index"]));
    if (await lstat(lastnikov).then((x) => x.isFile(), () => false)) await copyFile(lastnikov, indeks);
    else await gitOk(di, projekt, ["read-tree", glava]);
    // poti, ki bodo v posnetku drugacne kot v HEAD: spremenjene in izbrisane sledene, nove neprezrte, ze pripravljene v indeksu
    const [delovne, pripravljene] = [
      await git(di, projekt, [...c, "ls-files", "-z", "--modified", "--deleted", "--others", "--exclude-standard"]),
      await git(di, projekt, ["diff", "--cached", "--no-renames", "--name-only", "-z", glava]),
    ];
    // odrezan izpis = seznama ni mogoce preveriti
    if (delovne.koda !== 0 || pripravljene.koda !== 0 || delovne.izpis.length >= NAJVEC_IZPISA || pripravljene.izpis.length >= NAJVEC_IZPISA) throw new Error("kopija: prevec datotek");
    const poti = [...new Set([...delovne.izpis.split("\0"), ...pripravljene.izpis.split("\0")])]
      .filter((rel) => rel.trim() && !rel.startsWith(`${MAPA_NALOG}/`) && !rel.startsWith("node_modules/"));
    let bajtov = 0;
    for (const rel of poti) {
      const st = await lstat(path.join(projekt, rel)).catch(() => null);
      if (st?.isFile()) bajtov += st.size;
      if (bajtov > NAJVEC_BAJTOV_NESLEDENIH) throw new Error("kopija: prevelika");
    }
    // T2: atribut filter na spremenjeni poti (LFS): Linin git gonilnika ne pozna, v objekte bi sla surova vsebina namesto kazalca
    for (let i = 0; i < poti.length; i += 200) {
      const r = await git(di, projekt, [...(atributi ? ["-c", `core.attributesFile=${atributi}`] : []), "check-attr", "-z", "filter", "--", ...poti.slice(i, i + 200)]);
      if (r.koda !== 0 || r.izpis.length >= NAJVEC_IZPISA) throw new Error("posnetek: filter");
      const deli = r.izpis.split("\0");
      for (let j = 2; j < deli.length; j += 3) if (deli[j] !== "unspecified" && deli[j] !== "unset") throw new Error("posnetek: filter");
    }
    await gitOk(di, projekt, [...c, "add", "-A", "--", ".", ...(await izlocitveZaAdd(di, projekt, [MAPA_NALOG, "node_modules"]))]);
    // T12: nov vgnezden repozitorij bi bil v posnetku samo kazalec (gitlink) brez vsebine - zacasni indeks se zavrze, posnetka ni
    const surovo = await git(di, projekt, ["diff", "--cached", "--no-renames", "--raw", glava]);
    if (surovo.koda !== 0 || surovo.izpis.length >= NAJVEC_IZPISA || /^:000000 160000 /m.test(surovo.izpis)) throw new Error("posnetek: vgnezden");
    const drevo = await gitOk(di, projekt, ["write-tree"]);
    const commit = await gitOk(di, projekt, ["commit-tree", drevo, "-p", glava, "-m", `Lina: posnetek neshranjenih sprememb pred nalogo ${id} (${zdaj.toISOString()})`]);
    if (!jeCommit(commit)) throw new Error("posnetek: commit");
    const ref = `refs/lina/posnetek/${id}`;
    await gitOk(di, projekt, ["update-ref", ref, commit, "0".repeat(commit.length)]);
    return { ref, commit };
  } finally {
    await rm(indeks, { force: true }).catch(() => undefined);
    await rm(`${indeks}.lock`, { force: true }).catch(() => undefined);
  }
}

/** T11/T14: izbrise Linino oznako posnetka (samo refs/lina/posnetek/<id>); commit ostane v objektih do gitovega ciscenja. */
export async function odstraniPosnetek(d: DepsVodje, projekt: string, ref: string): Promise<void> {
  if (!/^refs\/lina\/posnetek\/[a-f0-9]{8,32}$/.test(ref)) throw new Error("posnetek: oznaka");
  await gitOk(d, projekt, ["update-ref", "-d", ref]);
}

export type Kopija = { kopija: string; git: boolean; osnova: string; veja?: string };

/**
 * N11: simbolna povezava v kopiji, ki kaze ven iz kopije (dobesedno ali razreseno), bi agentu dala zapis mimo diffa in pregleda - kopija se
 * zavrne (»kopija: povezava ven«). Povezave znotraj kopije so dovoljene; .git, node_modules in naloge Line se ne pregledujejo.
 */
async function preveriPovezave(koren: string): Promise<void> {
  const vrsta = [koren];
  let vnosov = 0;
  while (vrsta.length) {
    const mapa = vrsta.pop()!;
    for (const v of await readdir(mapa, { withFileTypes: true })) {
      if (++vnosov > NAJVEC_DATOTEK) throw new Error("kopija: prevec datotek");
      const pot = path.join(mapa, v.name);
      if (mapa === koren && IZPUSCENO.has(v.name)) continue;
      if (v.isSymbolicLink()) {
        const cilj = path.resolve(mapa, await readlink(pot));
        const resnicni = await realpath(pot).catch(() => cilj);
        const k = await realpath(koren);
        if (!znotraj(koren, cilj) || !znotraj(k, resnicni)) throw new Error(`kopija: povezava ven (${path.relative(koren, pot)})`);
      } else if (v.isDirectory()) vrsta.push(pot);
    }
  }
}

/**
 * Kopija za nalogo: git worktree na veji `veja` (privzeto lina/<id>; naloga 60: lina/<agent>-<id>) iz vrha izvirnika ali iz commita `od`
 * (naloga 60: odcep od veje tekoce naloge, ki spreminja iste datoteke - osnova je potem `od`), sicer kopija mape v <podatki>/delo/<id>/.
 */
export async function ustvariKopijo(d: DepsVodje, root: string, id: string, projekt: string, o: { veja?: string; od?: string; samoGit?: boolean; posnetek?: string } = {}): Promise<Kopija> {
  // posnetek (commit iz posnetekSprememb): izvirnik ima neshranjene spremembe, kopija in osnova pregleda sta posnetek
  // T1: odcep v git projektu z neshranjenimi spremembami: osnova je commit prve naloge (njena veja ze nosi njen posnetek), izvirnik se ne bere
  const glava = o.posnetek !== undefined ? (jeCommit(o.posnetek) ? o.posnetek : null)
    : (await cistGit(d, projekt)) ?? (jeCommit(o.od) && (await stanjeGita(d, projekt)) === "umazan" ? o.od : null);
  // pregled krog 2 #5: samodejna kopija (naloga 60) samo za cist git - kopija mape je velika in se ne odstrani
  if (o.samoGit && !glava) throw new Error("kopija: ni git");
  const mapa = path.join(root, MAPA_DELA, id);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const kopija = path.join(mapa, "delo");
  if (o.od !== undefined && (!glava || !jeCommit(o.od))) throw new Error("kopija: odcep");
  if (glava) {
    const veja = o.veja ?? `lina/${id}`;
    if (!/^lina\/[a-z0-9-]+$/.test(veja)) throw new Error("kopija: veja");
    const osnova = o.od ?? glava;
    // T14: veja prejsnjega poskusa iste naloge, ki ni pustil kopije, drugi `worktree add -b` zavrne z »already exists«
    if ((await git(d, projekt, ["show-ref", "--verify", "--quiet", `refs/heads/${veja}`])).koda === 0) {
      const drevesa = await gitOk(d, projekt, ["worktree", "list", "--porcelain"]);
      if (drevesa.split("\n").includes(`branch refs/heads/${veja}`)) throw new Error("kopija: veja");
      await gitOk(d, projekt, ["branch", "-D", veja]);
    }
    await gitOk(d, projekt, ["worktree", "add", "-q", "-b", veja, kopija, osnova]);
    // slepi pregled #5: neuspela preverba ne pusti worktreeja (pravkar ga je ustvarila Lina, v njem je samo checkout)
    // T14: veja neuspele kopije tudi ne ostane - ponovni poskus iste naloge jo znova potrebuje za svez posnetek
    await preveriPovezave(kopija).catch(async (e) => {
      await git(d, projekt, ["worktree", "remove", "--force", kopija]);
      await git(d, projekt, ["branch", "-D", veja]);
      throw e;
    });
    await poveziOdvisnosti(projekt, kopija);
    return { kopija, git: true, osnova, veja };
  }
  const osnova = path.join(mapa, "osnova");
  await kopirajMapo(projekt, osnova);
  await kopirajMapo(osnova, kopija);
  await preveriPovezave(kopija);
  await poveziOdvisnosti(projekt, kopija);
  return { kopija, git: false, osnova };
}

async function shaDatoteke(p: string): Promise<{ sha: string; velikost: number }> {
  const b = await readFile(p);
  return { sha: createHash("sha256").update(b).digest("hex"), velikost: b.length };
}

/**
 * NALOGA-84: datoteke varoval v drevesu brez gita (src/lib/lina, scripts) -> vrsta in vsebina. Mapa na poti, ki ni prava mapa
 * (povezava, datoteka) ali je ni mogoce prebrati = null (ni mogoce preveriti). Primerjava pred in po patch: odloca drevo, ne glave diffa.
 */
async function odtisVaroval(koren: string): Promise<Map<string, string> | null> {
  for (const m of ["src", "src/lib", "src/lib/lina", "scripts"]) {
    const s = await lstat(path.join(koren, m)).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? undefined : null));
    if (s === null || (s && !s.isDirectory())) return null;
  }
  const izid = new Map<string, string>();
  for (const m of ["src/lib/lina", "scripts"]) {
    const imena = await readdir(path.join(koren, m)).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? [] : null));
    if (imena === null) return null;
    for (const ime of imena) {
      const rel = `${m}/${ime}`;
      if (!jeDatotekaVaroval(rel)) continue;
      const p = path.join(koren, rel);
      const s = await lstat(p);
      izid.set(rel, s.isFile() ? `f:${(await shaDatoteke(p)).sha}` : s.isSymbolicLink() ? `l:${await readlink(p)}` : `x:${s.mode}`);
    }
  }
  return izid;
}

/** diff -ruN brez sledenja povezavam; obe mapi morata biti v isti nadmapi (poti a/x in b/x za patch -p1). */
async function diffMap(d: DepsVodje, osnova: string, delo: string, izhod: string): Promise<void> {
  const prog = d.najdi("diff");
  if (!prog || path.dirname(osnova) !== path.dirname(delo)) throw new Error("diff ni na voljo");
  const izp = [...IZPUSCENO].flatMap((x) => ["-x", x]);
  const r = await d.izvedi(prog, ["-ruN", "--no-dereference", ...izp, path.basename(osnova), path.basename(delo)], {
    cwd: path.dirname(osnova),
    rokMs: ROK_GIT_MS,
    okolje: d.okolje,
    izhod,
  });
  // N11: napaka diff (npr. nova povezava) z besedilom iz stderr; binarne datoteke in posebne datoteke patch tiho preskoci -> zavrni
  if (r.koda !== 0 && r.koda !== 1) throw new Error(`diff: ${(r.napaka || r.izpis || `izhod ${r.koda}`).slice(0, 300)}`);
  const izpis = await readFile(izhod, "utf8");
  const posebno = izpis.match(/^(Binary files .* differ|File .* is a .* while file .*)$/m);
  if (posebno) throw new Error(`diff: binarne ali posebne datoteke niso podprte brez gita (${posebno[0].slice(0, 200)})`);
}

/** glava: git commit, ki ga je Lina zapisala in pregledala (zdruzi se natanko ta, ne veja ob casu zdruzitve). */
export type Diff = { pot: string; sha: string; prazen: boolean; glava?: string };

/**
 * Diff dela naloge od osnove (krog = stevilka pregleda). git: Lina sama zapise vse spremembe v kopiji na veji lina/<id> (tudi nesledene;
 * brez .lina-naloge in node_modules) in vzame `git diff osnova..HEAD`; sicer diff -ruN osnova delo.
 */
export async function diffKopije(d: DepsVodje, root: string, id: string, kopija: string, v: Pick<VodjaNaloge, "git" | "osnova" | "projekt" | "veja">, krog: number): Promise<Diff> {
  if (!vDelu(root, kopija)) throw new Error("kopija zunaj dela");
  if (v.git ? !jeCommit(v.osnova) : !vDelu(root, v.osnova)) throw new Error("osnova");
  const pot = path.join(root, MAPA_DELA, id, `krog-${krog}.diff`);
  if (v.git) {
    await preveriWorktree(v.projekt, kopija);
    if ((await gitOk(d, kopija, ["rev-parse", "--abbrev-ref", "HEAD"])) !== (v.veja ?? `lina/${id}`)) throw new Error("veja kopije ni lina/<id>");
    const brez = [":(exclude)" + MAPA_NALOG, ":(exclude)node_modules"];
    await gitOk(d, kopija, ["add", "-A", "--", ".", ...(await izlocitveZaAdd(d, kopija, [MAPA_NALOG, "node_modules"]))]);
    const r = await git(d, kopija, ["diff", "--cached", "--quiet"]);
    if (r.koda === 1) await gitOk(d, kopija, ["commit", "-q", "--no-verify", "-m", `Lina: delo naloge ${id}`]);
    else if (r.koda !== 0) throw new Error("git diff --cached");
    const glava = await gitOk(d, kopija, ["rev-parse", "--verify", "HEAD"]);
    if (!jeCommit(glava)) throw new Error("git HEAD");
    const izid = await git(d, kopija, ["diff", "--no-ext-diff", "--no-textconv", "--binary", v.osnova, glava, "--", ".", ...brez], pot);
    if (izid.koda !== 0) throw new Error(`git diff: ${(izid.napaka || izid.izpis).slice(0, 300)}`);
    const s = await shaDatoteke(pot);
    return { pot, sha: s.sha, prazen: s.velikost === 0, glava };
  }
  await diffMap(d, v.osnova, kopija, pot);
  const s = await shaDatoteke(pot);
  return { pot, sha: s.sha, prazen: s.velikost === 0 };
}

/** Mapa za slepi pregled: samo diff (pregledovalec ne dobi porocila, besedila naloge ali spomina). */
export async function pripraviPregled(root: string, id: string, krog: number | string, diff: string): Promise<string> {
  if (!/^\d{1,4}(-\d{1,3})?$/.test(String(krog))) throw new Error("pregled: krog");
  const mapa = path.join(root, MAPA_DELA, id, `pregled-${krog}`);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  await copyFile(diff, path.join(mapa, DATOTEKA_DIFFA));
  return mapa;
}

/** Varno branje majhne datoteke (brez povezav). */
async function preberiMalo(p: string): Promise<string | null> {
  try {
    const h = await odpriBrezPovezave(p, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const st = await h.stat();
      if (!st.isFile() || st.size > 64 * 1024) return null;
      const buf = Buffer.alloc(st.size);
      const { bytesRead } = await h.read(buf, 0, st.size, 0);
      return buf.subarray(0, bytesRead).toString("utf8");
    } finally {
      await h.close();
    }
  } catch {
    return null;
  }
}

async function obstaja(p: string): Promise<boolean> {
  return lstat(p).then(
    () => true,
    () => false,
  );
}

/** Ukazi preizkusov: nastavljeni za projekt ali zaznani (npm test, ce ima package.json skript test; tsc --noEmit, ce sta tsconfig in tsc). */
export async function ukaziPreizkusov(d: DepsVodje, mapa: string, nastavljeni?: readonly string[][]): Promise<string[][]> {
  const razresi = (a: readonly string[]) => [path.isAbsolute(a[0]!) ? a[0]! : (d.najdi(a[0]!) ?? a[0]!), ...a.slice(1)];
  if (nastavljeni?.length) return nastavljeni.filter(jeArgvPreizkusa).map(razresi);
  const ukazi: string[][] = [];
  const pkg = await preberiMalo(path.join(mapa, "package.json"));
  try {
    const p = pkg ? (JSON.parse(pkg) as { scripts?: Record<string, unknown> }) : null;
    if (typeof p?.scripts?.test === "string") ukazi.push(razresi(["npm", "test"]));
  } catch {
    /* neveljaven package.json: brez npm test */
  }
  const tsc = path.join(mapa, "node_modules", ".bin", "tsc");
  if ((await obstaja(path.join(mapa, "tsconfig.json"))) && (await obstaja(tsc))) ukazi.push([tsc, "--noEmit"]);
  return ukazi;
}

export type IzidPreizkusov = { izid: "ok" | "padlo" | "brez-meje" | "brez-peskovnika"; izpis: string };

/** systemd-run ni ustvaril obsega (ni vodila seje uporabnika ipd.): ukaz se ni zagnal - to ni padec preizkusov (teki/22-systemd-run-pravi.log). */
const MEJA_NI_ZAGNANA = /^(Failed to (connect to bus|create bus connection|start transient scope unit)|Job for .* failed)/m;

async function preizkusi(d: DepsVodje, mapa: string, ukazi: readonly string[][], omejeno = false): Promise<IzidPreizkusov> {
  // N4: koda agenta z omejenimi mapami samo v peskovniku (brez omrezja, brez vodila seje, prepovedane mape skrite); brez njega ni zagona
  // tocka 5 (vodja 24. 11.): lasten razlog »brez-peskovnika« (besedilo SL/EN), ne »brez-meje« (ta ostane za mejo pomnilnika)
  const ovoj = omejeno ? ((await d.peskovnik?.(mapa)) ?? null) : [];
  if (!ovoj) return { izid: "brez-peskovnika", izpis: "" };
  const zMejo = ukazi.map((a) => ukazZMejo(d.najdi, d.platforma, [...ovoj, ...a]));
  if (zMejo.some((a) => a === null)) return { izid: "brez-meje", izpis: "" };
  for (const a of zMejo as string[][]) {
    const r = await d.izvediPreizkus(a[0]!, a.slice(1), { cwd: mapa, rokMs: ROK_PREIZKUSA_MS, okolje: d.okolje });
    if (r.koda !== 0 && MEJA_NI_ZAGNANA.test(r.napaka ?? "")) return { izid: "brez-meje", izpis: r.napaka ?? "" };
    if (r.koda !== 0) return { izid: "padlo", izpis: `${r.izpis}\n${r.napaka ?? ""}`.slice(0, NAJVEC_IZPISA) };
  }
  return { izid: "ok", izpis: "" };
}

/** Nova zdruzitev iz TRENUTNEGA izvirnika (git: HEAD; sicer posnetek), da uveljavitev preveri, ali se je izvirnik vmes spremenil. */
async function novaZdruzitev(d: DepsVodje, root: string, projekt: string, git_: boolean): Promise<Zdruzitev> {
  const id = randomBytes(6).toString("hex");
  const mapa = path.join(root, MAPA_DELA, `zdruzitev-${id}`);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  if (git_) {
    const glava = await gitOk(d, projekt, ["rev-parse", "--verify", "HEAD"]);
    const veja = `lina/zdruzitev-${id}`;
    const pot = path.join(mapa, "delo");
    await gitOk(d, projekt, ["worktree", "add", "-q", "-b", veja, pot, glava]);
    await poveziOdvisnosti(projekt, pot);
    return { id, projekt, git: true, pot, osnova: glava, glava, veja, naloge: [], n: 0, zgostitev: null, diff: null };
  }
  const osnova = path.join(mapa, "osnova");
  await kopirajMapo(projekt, osnova);
  const pot = path.join(mapa, "0");
  await kopirajMapo(osnova, pot);
  await poveziOdvisnosti(projekt, pot);
  return { id, projekt, git: false, pot, osnova, glava: "", veja: null, naloge: [], n: 0, zgostitev: null, diff: null };
}

/** Diff celotne zdruzitve od osnove in zgostitev za potrditev. */
async function diffZdruzitve(d: DepsVodje, root: string, zd: Zdruzitev): Promise<{ pot: string; zgostitev: string }> {
  const pot = path.join(root, MAPA_DELA, `zdruzitev-${zd.id}`, "zdruzitev.diff");
  if (zd.git) {
    const r = await git(d, zd.pot, ["diff", "--no-ext-diff", "--no-textconv", "--binary", zd.osnova, zd.glava], pot);
    if (r.koda !== 0) throw new Error("git diff zdruzitve");
  } else {
    await diffMap(d, zd.osnova, zd.pot, pot);
  }
  return { pot, zgostitev: zgostitevUveljavitve(zd.projekt, zd.osnova, (await shaDatoteke(pot)).sha) };
}

/** lastnik: spor, ki ga agent ne more razresiti (delez naloge iz posnetka se ne da prenesti, datoteke varoval) - odloci lastnik. */
export type IzidZdruzitve = { izid: "ok" | "spor" | "padlo" | "brez-meje" | "brez-peskovnika" | "odcep"; zd: Zdruzitev; izpis: string; datoteke?: string[]; lastnik?: true; prenos?: true };

/**
 * Naloga 60: poskusna zdruzitev `git merge-tree --write-tree` (git >= 2.38; ne spremeni drevesa, indeksa ne vej). Izhod 0 = brez spora,
 * 1 = spor (datoteke iz --name-only), drugo (star git, napaka) = ni mogoce preveriti -> napaka, nikoli »brez spora«.
 */
export async function poskusnaZdruzitev(d: DepsVodje, cwd: string, a: string, b: string): Promise<{ spor: boolean | null; datoteke: string[] }> {
  if (!jeCommit(a) || !jeCommit(b)) throw new Error("merge-tree: commit");
  const r = await git(d, cwd, ["merge-tree", "--write-tree", "--name-only", "--no-messages", a, b]);
  if (r.koda === 0) return { spor: false, datoteke: [] };
  // slepi pregled #4: git < 2.38 (izhod 129) ali druga napaka = ni znano; klicatelj ostane pri pravi zdruzitvi z merge --abort ob sporu
  if (r.koda !== 1) return { spor: null, datoteke: [] };
  // prva vrstica je drevo; nato imena datotek s sporom (vidni znaki, najvec 50)
  const datoteke = [...new Set(r.izpis.split("\n").slice(1).map((v) => v.replace(/[^\x20-\x7e\u00a0-\u024f]/g, "").trim()).filter(Boolean))].slice(0, 50);
  return { spor: true, datoteke };
}

/**
 * Naloga 60: datoteke, ki jih je naloga spremenila v svoji kopiji (sledene od osnove, tudi nezapisane, in nove nesledene; brez .lina-naloge
 * in node_modules). Samo branje (git diff, ls-files); null = ni mogoce prebrati (klicatelj to steje kot dvom).
 */
export async function spremenjeneDatoteke(d: DepsVodje, projekt: string, kopija: string, osnova: string): Promise<string[] | null> {
  try {
    if (!jeCommit(osnova)) return null;
    // slepi pregled #2: agent morda se dela in lahko menja kopija/.git - git dobi upravno mapo iz <projekt>/.git/worktrees (agent je v
    // peskovniku ne more pisati) prek GIT_DIR/GIT_WORK_TREE; .git kopije se ne bere
    const uprava = await upravnaMapa(projekt, kopija);
    if (!uprava) return null;
    // pregled krog 2 #8: branje brez neobveznega zaklepa indeksa (ne trci z git add v diffKopije)
    const dz: DepsVodje = { ...d, okolje: { ...d.okolje, GIT_DIR: uprava, GIT_WORK_TREE: kopija, GIT_OPTIONAL_LOCKS: "0" } };
    const brez = [":(exclude)" + MAPA_NALOG, ":(exclude)node_modules"];
    const sledene = await gitOk(dz, kopija, ["diff", "--no-ext-diff", "--no-textconv", "--name-only", osnova, "--", ".", ...brez]);
    const nove = await gitOk(dz, kopija, ["ls-files", "--others", "--exclude-standard", "--", ".", ...brez]);
    return [...new Set(`${sledene}\n${nove}`.split("\n").map((v) => v.trim()).filter((v) => v && v !== "node_modules"))];
  } catch {
    return null;
  }
}

/** Upravna mapa worktreeja v <projekt>/.git/worktrees, katere datoteka gitdir kaze na <kopija>/.git (iz izvirnika, ne iz kopije). */
async function upravnaMapa(projekt: string, kopija: string): Promise<string | null> {
  const koren = await realpath(path.join(projekt, ".git", "worktrees")).catch(() => null);
  if (!koren) return null;
  const cilj = path.join(await realpath(kopija).catch(() => kopija), ".git");
  for (const e of await readdir(koren, { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue;
    const v = (await preberiMalo(path.join(koren, e.name, "gitdir")))?.trim();
    if (v && path.resolve(v) === cilj) return path.join(koren, e.name);
  }
  return null;
}

/**
 * Pregled krog 4: ali je kopija na disku NATANKO drevo commita `vrh`? Lasten obhod (lstat, brez sledenja povezavam): vsaka datoteka ima
 * blob z isto surovo vsebino (zgostitev brez filtrov, ident, eol) in isti bit izvrsljivosti, povezava isti cilj, vsaka mapa je predpona
 * poti v drevesu; nic odvec (tudi ignorirano, prazne mape, .git v podmapi, FIFO), nic manjkajoce, brez podmodulov. Izjeme samo na korenu:
 * datoteka .git, .lina-naloge (porocila gredo v arhiv) in povezava node_modules. Meja: NAJVEC_DATOTEK vnosov, NAJVEC_BAJTOV_KOPIJE.
 */
export async function kopijaEnakaCommitu(d: DepsVodje, kopija: string, vrh: string, zacasna: string): Promise<boolean> {
  try {
    if (!jeCommit(vrh)) return false;
    // izpis v Linino zacasno datoteko (veliko drevo preseze mejo izpisa v pomnilniku; meja MEJA_DIFFA_B ubije git)
    const r = await git(d, kopija, ["ls-tree", "-r", "-z", "--full-tree", vrh], zacasna);
    const izpis = r.koda === 0 ? await readFile(zacasna) : null;
    await unlink(zacasna).catch(() => undefined);
    if (izpis === null) return false;
    // pregled krog 5 #1/#2: imena so BAJTI (ne-UTF-8 ime se ne sme zliti z drugim); kljuc = latin1 (bijektivno)
    const drevo = new Map<string, { nacin: string; oid: string }>();
    const mape = new Set<string>();
    let zacetek = 0;
    while (zacetek < izpis.length) {
      let konec = izpis.indexOf(0, zacetek);
      if (konec < 0) konec = izpis.length;
      const v = izpis.subarray(zacetek, konec);
      zacetek = konec + 1;
      if (!v.length) continue;
      const tab = v.indexOf(9);
      if (tab < 0) return false;
      const m = /^(\d{6}) (\w+) ([0-9a-f]{40,64})$/.exec(v.subarray(0, tab).toString("latin1"));
      if (!m || m[2] !== "blob") return false; // podmodul (commit) ali neznano
      const pot = v.subarray(tab + 1).toString("latin1");
      drevo.set(pot, { nacin: m[1]!, oid: m[3]! });
      const deli = pot.split("/");
      for (let k = 1; k < deli.length; k++) mape.add(deli.slice(0, k).join("/"));
    }
    const videno = new Set<string>();
    let vnosov = 0;
    let bajtov = 0;
    let sFiltri = 0;
    const koren = Buffer.from(kopija);
    const vrsta = [""];
    while (vrsta.length) {
      const rel = vrsta.pop()!;
      const absMapa = rel ? Buffer.concat([koren, Buffer.from("/"), Buffer.from(rel, "latin1")]) : koren;
      for (const e of await readdir(absMapa, { withFileTypes: true, encoding: "buffer" })) {
        if (++vnosov > NAJVEC_DATOTEK) return false;
        const ime = e.name.toString("latin1");
        const p = rel ? `${rel}/${ime}` : ime;
        const abs = Buffer.concat([absMapa, Buffer.from("/"), e.name]);
        const st = await lstat(abs);
        if (!rel && ime === ".git" && st.isFile()) continue;
        if (!rel && ime === MAPA_NALOG && st.isDirectory()) continue;
        if (!rel && ime === "node_modules" && st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
          if (!mape.has(p)) return false;
          vrsta.push(p);
          continue;
        }
        const t = drevo.get(p);
        if (!t) return false;
        let vsebina: Buffer;
        if (st.isSymbolicLink()) {
          if (t.nacin !== "120000") return false;
          vsebina = await readlink(abs, { encoding: "buffer" });
        } else if (st.isFile()) {
          // pregled krog 5 #5: git gleda samo bit lastnika
          const izvrsljiva = (st.mode & 0o100) !== 0;
          if (t.nacin !== (izvrsljiva ? "100755" : "100644")) return false;
          bajtov += st.size;
          if (bajtov > NAJVEC_BAJTOV_KOPIJE) return false;
          vsebina = await readFile(abs);
        } else return false;
        const glava = Buffer.from(`blob ${vsebina.length}\0`);
        const oid = createHash(t.oid.length === 64 ? "sha256" : "sha1").update(glava).update(vsebina).digest("hex");
        if (oid !== t.oid) {
          // pregled krog 5 #3: checkout s pretvorbo (eol, ident, autocrlf) - disk mora biti natanko to, kar bi checkout zapisal iz commita
          // (ident razsiri v $Id: <oid> $, ne v agentovo besedilo); samo za datoteke z UTF-8 imenom, najvec 2000 takih
          const utf = Buffer.from(p, "latin1").toString("utf8");
          if (!st.isFile() || Buffer.from(utf, "utf8").toString("latin1") !== p || ++sFiltri > 2000) return false;
          const izhod = `${zacasna}-f`;
          const c = await git(d, kopija, ["cat-file", "--filters", `${vrh}:${utf}`], izhod);
          const checkout = c.koda === 0 ? await readFile(izhod).catch(() => null) : null;
          await unlink(izhod).catch(() => undefined);
          if (!checkout || !checkout.equals(vsebina)) return false;
        }
        videno.add(p);
      }
    }
    return videno.size === drevo.size;
  } catch {
    return false;
  }
}

/**
 * Krog 4 #5 in krog 5 #8: upravna mapa brez stanja, ki ga remove izbrise (zdruzevanje, rebase, bisect, refs/worktree) in brez commitov,
 * dosegljivih samo prek refloga HEAD te kopije (npr. commit na locenem HEAD, nato nazaj na vejo).
 */
async function upravaBrezStanja(d: DepsVodje, uprava: string): Promise<boolean> {
  for (const ime of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply", "sequencer"]) {
    if (await obstaja(path.join(uprava, ime))) return false;
  }
  const r = await git(d, uprava, ["for-each-ref", "--format=%(refname)", "refs/worktree", "refs/bisect", "refs/rewritten"]);
  if (r.koda !== 0 || r.izpis.trim() !== "") return false;
  const log = path.join(uprava, "logs", "HEAD");
  const st = await lstat(log).catch(() => null);
  if (!st) return true;
  if (!st.isFile() || st.size > 10 * 1024 * 1024) return false;
  const commiti = [...new Set((await readFile(log, "utf8")).split("\n").map((v) => v.split(" ")[1] ?? "").filter((x) => jeCommit(x) && !/^0+$/.test(x)))];
  if (!commiti.length) return true;
  if (commiti.length > 1000) return false;
  const n = await git(d, uprava, ["rev-list", "--ignore-missing", "-n", "1", ...commiti, "--not", "--branches", "--tags", "--remotes"]);
  return n.koda === 0 && n.izpis.trim() === "";
}

/** Naloga 60: zapis lastnistva mape (naprava:inode brez sledenja povezavi). */
export async function idMapeKopije(p: string): Promise<string | null> {
  const st = await lstat(p).catch(() => null);
  return st && st.isDirectory() && !st.isSymbolicLink() ? `${st.dev}:${st.ino}` : null;
}

/**
 * Naloga 60: odstrani git worktree kopije naloge, ki ga je ustvarila Lina. Pogoji (vsak neuspeh = zavrnitev, nic se ne izbrise):
 * pot pod <podatki>/delo/<id>/delo, ni povezava, zapis lastnistva se ujema, .git kaze v <projekt>/.git/worktrees, ni nezapisanih sprememb
 * (razen .lina-naloge in povezave node_modules), commit naloge je ze v izvirniku (merge-base --is-ancestor). Porocila (.lina-naloge) se
 * pred odstranitvijo prekopirajo v <podatki>/delo/<id>/arhiv. Veja ostane (brez brisanja zgodovine). Vrne pot arhiva.
 */
export async function odstraniKopijo(
  d: DepsVodje,
  root: string,
  id: string,
  v: { projekt: string; kopija: string; lastnistvo?: string; glava?: string; osnova?: string; zahtevajZdruzeno?: boolean },
): Promise<string> {
  const pricakovana = path.join(root, MAPA_DELA, id, "delo");
  if (!/^[a-f0-9]{8,32}$/.test(id) || path.resolve(v.kopija) !== pricakovana || !vDelu(root, v.kopija)) throw new Error("odstrani: pot");
  const st = await lstat(pricakovana).catch(() => null);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) throw new Error("odstrani: ni mape");
  if (!v.lastnistvo || (await idMapeKopije(pricakovana)) !== v.lastnistvo) throw new Error("odstrani: lastnistvo");
  // realna pot mora ostati v delu (nadmapa ni zamenjana s povezavo)
  const resnicna = await realpath(pricakovana);
  const delo = await realpath(path.join(root, MAPA_DELA));
  if (!znotraj(delo, resnicna)) throw new Error("odstrani: pot");
  await preveriWorktree(v.projekt, pricakovana);
  // pregled krog 2 #4: kopija brez dela (prazno, neuspel zagon) nima glave - takrat mora biti vrh enak osnovi
  const pricakovanVrh = v.glava ?? (v.zahtevajZdruzeno === false ? v.osnova : undefined);
  if (!jeCommit(pricakovanVrh)) throw new Error("odstrani: commit");
  // pregled krog 2 #2: git prek upravne mape iz izvirnika (ne prek .git kopije, ki bi lahko kazal na tujo kopijo)
  const uprava = await upravnaMapa(v.projekt, pricakovana);
  // pregled krog 3 #4: ista upravna mapa, kot jo je odobril preveriWorktree (cilj .git kopije)
  const gitKopije = (await preberiMalo(path.join(pricakovana, ".git")))?.match(/^gitdir: (.+)\n?$/)?.[1];
  const ciljGit = gitKopije && path.isAbsolute(gitKopije) ? await realpath(gitKopije).catch(() => null) : null;
  if (!uprava || !ciljGit || (await realpath(uprava).catch(() => null)) !== ciljGit) throw new Error("odstrani: uprava");
  const dz: DepsVodje = { ...d, okolje: { ...d.okolje, GIT_DIR: uprava, GIT_WORK_TREE: pricakovana } };
  // slepi pregled #3: tudi ignorirane datoteke so delo (worktree remove --force jih izbrise); node_modules sme biti samo Linina povezava
  const nm = await lstat(path.join(pricakovana, "node_modules")).catch(() => null);
  if (nm && !nm.isSymbolicLink()) throw new Error("odstrani: nezapisano");
  // pregled krog 3 #1: podmodul (tudi z ignore=all v .gitmodules) skrije delo - status brez izjeme za podmodule, podmodul = zavrnitev
  const status = await gitOk(dz, pricakovana, ["status", "--porcelain", "--ignored", "--untracked-files=all", "--ignore-submodules=none", "--", ".", ":(exclude)" + MAPA_NALOG, ":(exclude)node_modules"]);
  if (status.split("\n").some((x) => x.trim())) throw new Error("odstrani: nezapisano");
  const vpisi = await gitOk(dz, pricakovana, ["ls-files", "-s", "--", "."]);
  if (vpisi.split("\n").some((x) => x.startsWith("160000 "))) throw new Error("odstrani: nezapisano");
  // pregled krog 3 #3: commiti na locenem HEAD so dosegljivi samo prek reflogov upravne mape, ki jo remove izbrise
  const naVeji = await git(dz, pricakovana, ["symbolic-ref", "-q", "HEAD"]);
  if (naVeji.koda !== 0 || !naVeji.izpis.trim().startsWith("refs/heads/lina/")) throw new Error("odstrani: nezapisano");
  // pregled krog 2 #1: skip-worktree/assume-unchanged skrije spremembe pred statusom - vsaka oznaka razen H = zavrnitev
  const oznake = await gitOk(dz, pricakovana, ["ls-files", "-v", "--", ".", ":(exclude)" + MAPA_NALOG]);
  if (oznake.split("\n").some((x) => x.trim() && !x.startsWith("H "))) throw new Error("odstrani: nezapisano");
  const vrh = await gitOk(dz, pricakovana, ["rev-parse", "--verify", "HEAD"]);
  if (vrh !== pricakovanVrh) throw new Error("odstrani: nezapisano");
  // pregled krog 4: POZITIVNA surova primerjava (brez filtrov, atributov in nastavitev gita) - disk mora biti natanko commit
  const drevoIzpis = () => path.join(root, MAPA_DELA, id, `drevo-${randomBytes(4).toString("hex")}`);
  if (!(await kopijaEnakaCommitu(dz, pricakovana, vrh, drevoIzpis()))) throw new Error("odstrani: nezapisano");
  if (!(await upravaBrezStanja(dz, uprava))) throw new Error("odstrani: nezapisano");
  // samodejna odstranitev samo po zdruzitvi v izvirnik; lastnikov gumb tudi prej (vse je zapisano na veji, ki ostane)
  if (v.zahtevajZdruzeno !== false) {
    const vIzvirniku = await git(d, v.projekt, ["merge-base", "--is-ancestor", pricakovanVrh, "HEAD"]);
    if (vIzvirniku.koda !== 0) throw new Error("odstrani: ni zdruzeno");
  }
  // slepi pregled #7: nova mapa arhiva za vsak poskus (delni prejsnji ne blokira), samo datoteke in mape, meja stevila in bajtov
  const arhiv = path.join(root, MAPA_DELA, id, `arhiv-${randomBytes(3).toString("hex")}`);
  const nalogeV = path.join(pricakovana, MAPA_NALOG);
  if (await obstaja(nalogeV)) {
    if (!(await lstat(nalogeV)).isDirectory()) throw new Error("odstrani: naloge");
    await mkdir(arhiv, { recursive: true, mode: 0o700 });
    let datotek = 0;
    let bajtov = 0;
    await cp(nalogeV, path.join(arhiv, MAPA_NALOG), {
      recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false,
      filter: async (src) => {
        const st = await lstat(src);
        if (++datotek > 5000) throw new Error("odstrani: arhiv prevelik");
        if (st.isFile()) bajtov += st.size;
        if (bajtov > 100 * 1024 * 1024) throw new Error("odstrani: arhiv prevelik");
        return st.isFile() || st.isDirectory();
      },
    });
  }
  // krog 4 #7: se enkrat tik pred brisanjem (agent bi lahko pisal med arhiviranjem)
  if (!(await kopijaEnakaCommitu(dz, pricakovana, vrh, drevoIzpis()))) throw new Error("odstrani: nezapisano");
  const r = await git(d, v.projekt, ["worktree", "remove", "--force", pricakovana]);
  if (r.koda !== 0) throw new Error(`odstrani: ${(r.napaka || r.izpis).slice(0, 200)}`);
  return arhiv;
}

/**
 * Zdruzi delo naloge v zdruzitev projekta (po vrsti, ena naenkrat). git: merge --no-ff veje lina/<id> v worktree zdruzitve, spor ->
 * merge --abort; sicer patch --forward --batch v NOVO mapo poskusa. Po zdruzitvi preizkusi z mejo pomnilnika; neuspeh = razveljavi
 * v kopiji (git reset na prejsnjo glavo zdruzitve; mapa poskusa se ne uporabi). Izvirnik se tu nikoli ne spremeni.
 */
export async function zdruzi(
  d: DepsVodje,
  root: string,
  prej: Zdruzitev | undefined,
  z: { id: string; vodja: VodjaNaloge; omejeno?: boolean; odcepOsnova?: string; prenos?: string; /** ze uveljavljen prenos prve naloge: njen commit in commit, ki ga je prinesel v izvirnik */ uveljavljenPrenos?: { glava: string; v: string } },
  diff: string,
  nastavljeni?: readonly string[][],
): Promise<IzidZdruzitve> {
  // T1: prazna zdruzitev (se nobene naloge) na stari osnovi se ne uporabi vec, ce je izvirnik sel naprej (lastnik je po sporu zapisal svoje
  // spremembe): nova zdruzitev od trenutnega vrha; stara ostane na disku (brez brisanja), kot pri »zdruzitev-znova«
  const zastarela = !!prej?.git && prej.naloge.length === 0 && (await gitOk(d, prej.projekt, ["rev-parse", "--verify", "HEAD"]).catch(() => prej.osnova)) !== prej.osnova;
  const zd: Zdruzitev = prej && !zastarela ? { ...prej, naloge: [...prej.naloge] } : await novaZdruzitev(d, root, z.vodja.projekt, z.vodja.git);
  if (zd.git !== z.vodja.git) throw new Error("zdruzitev: git in kopija mape se ne mesata");
  if (z.omejeno) zd.omejeno = true;
  if (zd.omejeno && !d.peskovnik) return { izid: "brez-peskovnika", zd, izpis: "" };
  // brez meje pomnilnika se ne zdruzi (preizkusov ni mogoce varno pognati)
  const ukazi = await ukaziPreizkusov(d, zd.pot, nastavljeni);
  if (ukazi.some((a) => ukazZMejo(d.najdi, d.platforma, a) === null)) return { izid: "brez-meje", zd, izpis: "" };
  if (zd.git) {
    await preveriWorktree(zd.projekt, zd.pot);
    // prekinjen prejsnji poskus (ponovni zagon Line): nazaj na zadnjo uspelo zdruzitev
    await git(d, zd.pot, ["merge", "--abort"]);
    await git(d, zd.pot, ["cherry-pick", "--abort"]);
    await gitOk(d, zd.pot, ["reset", "-q", "--hard", zd.glava]);
    // natanko pregledani commit (agent je lahko po pregledu na veji se kaj zapisal)
    if (!jeCommit(z.vodja.glava)) throw new Error("zdruzitev: ni pregledanega commita");
    // naloga 60: najprej poskusna zdruzitev brez dotika drevesa; spor = brez zdruzitve, datoteke spora za porocilo
    // slepi pregled #1: odcepljena naloga nosi commite prve naloge - zdruzi se samo, ce je njena osnova (pregledani commit prve) ze v
    // zdruzitvi; prva je med tem lahko prepisala zgodovino in zdruzila drug commit
    // T1: naloga iz posnetka lastnikovih neshranjenih sprememb (prenos = posnetek) - na zdruzitev gre SAMO agentov delez prenos..glava
    let prenos = z.prenos;
    if (z.odcepOsnova !== undefined) {
      const vZdruzitvi = jeCommit(z.odcepOsnova) ? await git(d, zd.pot, ["merge-base", "--is-ancestor", z.odcepOsnova, zd.glava]) : null;
      if (vZdruzitvi?.koda !== 0) {
        // T1: prva naloga je bila PRENESENA (njen commit ni prednik zdruzitve): osnova odcepa mora biti v prenesenem commitu; tudi delez
        // odcepljene se prenese (njena veja nosi posnetek prve)
        let vPrenesenem = false;
        if (jeCommit(z.odcepOsnova)) for (const g of zd.preneseni ?? []) vPrenesenem ||= (await git(d, zd.pot, ["merge-base", "--is-ancestor", z.odcepOsnova, g])).koda === 0;
        // prva je ze uveljavljena in zapisa zdruzitve ni vec: dokaz velja samo, dokler je uveljavljeni commit v osnovi te zdruzitve
        const u = z.uveljavljenPrenos;
        if (!vPrenesenem && u && jeCommit(z.odcepOsnova) && jeCommit(u.glava) && jeCommit(u.v)) {
          vPrenesenem = (await git(d, zd.pot, ["merge-base", "--is-ancestor", u.v, zd.glava])).koda === 0
            && (await git(d, zd.pot, ["merge-base", "--is-ancestor", z.odcepOsnova, u.glava])).koda === 0;
        }
        if (!vPrenesenem) return { izid: "odcep", zd, izpis: "" };
        prenos = z.odcepOsnova;
      }
    }
    if (prenos !== undefined && !jeCommit(prenos)) throw new Error("zdruzitev: prenos");
    const poskus = prenos !== undefined ? { spor: null, datoteke: [] } : await poskusnaZdruzitev(d, zd.pot, zd.glava, z.vodja.glava);
    if (poskus.spor) return { izid: "spor", zd, izpis: poskus.datoteke.join("\n"), datoteke: poskus.datoteke };
    // NALOGA-76 (zaveza d): delo agenta, ki spremeni datoteke varoval, Lina ne zdruzi sama - odloci lastnik (kot spor); napaka = ne zdruzi.
    // Od skupne osnove (tri pike: samo spremembe naloge) in brez zaznave preimenovanj (premik datoteke varoval je tudi sprememba).
    // T3: pri prenosu od posnetka (dve piki) - lastnikova neshranjena sprememba datoteke varoval ni delo naloge.
    // Tri pike ostanejo v istem klicu kot --no-renames --name-only: vrata zaveze berejo prav ta niz.
    const spremenjene = prenos !== undefined
      ? await git(d, zd.pot, ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", prenos, z.vodja.glava])
      : await git(d, zd.pot, ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-only", `${zd.glava}...${z.vodja.glava}`]);
    // odrezan izpis (64 KiB, izhod 0) ali rok = ni mogoce preveriti (3. slepi pregled B1: tisoc datotek pred src/ skrije datoteko varoval)
    const celo = spremenjene.koda === 0 && !spremenjene.potekel && spremenjene.izpis.length < NAJVEC_IZPISA;
    const varovala = celo ? spremenjene.izpis.split("\n").map((v) => v.trim()).filter((v) => v && jeDatotekaVaroval(v)) : null;
    if (varovala === null || varovala.length) {
      return { izid: "spor", zd, izpis: `Linina zaveza: delo spremeni datoteke varoval (${(varovala ?? ["ni mogoce preveriti"]).join(", ")}); zdruzi samo lastnik.`, datoteke: varovala ?? [], ...(prenos !== undefined ? { lastnik: true as const } : {}) };
    }
    if (prenos !== undefined) {
      // en commit z drevesom pregledane glave in starsem posnetek; cherry-pick ga prenese na zdruzitev (tristranska zdruzitev z osnovo
      // posnetek), zato posnetek NI prednik zdruzitve in lastnikove neshranjene spremembe ne pridejo v zgodovino. Spor: odloci lastnik.
      const delez = await gitOk(d, zd.pot, ["commit-tree", `${z.vodja.glava}^{tree}`, "-p", prenos, "-m", `Lina: delez naloge ${z.id}`]);
      const cp = jeCommit(delez) ? await git(d, zd.pot, ["cherry-pick", "--no-commit", "--allow-empty", delez]) : { koda: 1, izpis: "", potekel: false };
      if (cp.koda !== 0) {
        const u = await git(d, zd.pot, ["diff", "--name-only", "--diff-filter=U"]);
        const datoteke = u.koda === 0 ? [...new Set(u.izpis.split("\n").map((v) => v.replace(/[^\x20-\x7e\u00a0-\u024f]/g, "").trim()).filter(Boolean))].slice(0, 50) : [];
        await git(d, zd.pot, ["cherry-pick", "--abort"]);
        await gitOk(d, zd.pot, ["reset", "-q", "--hard", zd.glava]);
        return { izid: "spor", zd, izpis: datoteke.join("\n"), datoteke, lastnik: true, prenos: true };
      }
      await gitOk(d, zd.pot, ["commit", "-q", "--allow-empty", "--no-verify", "-m", `Lina: zdruzi nalogo ${z.id}`]);
    } else {
      const m = await git(d, zd.pot, ["merge", "--no-ff", "--no-edit", "-m", `Lina: zdruzi nalogo ${z.id}`, z.vodja.glava]);
      if (m.koda !== 0) {
        await git(d, zd.pot, ["merge", "--abort"]);
        return { izid: "spor", zd, izpis: m.izpis };
      }
    }
    const zdruzeno = await gitOk(d, zd.pot, ["rev-parse", "HEAD"]);
    const p = await preizkusi(d, zd.pot, ukazi, zd.omejeno);
    if (p.izid !== "ok") {
      await gitOk(d, zd.pot, ["reset", "-q", "--hard", zd.glava]);
      return { izid: p.izid, zd, izpis: p.izpis };
    }
    // NALOGA-84: ukazi preizkusov (iz dela agenta) tecejo v worktree zdruzitve - commit med preizkusi bi prenesel nepregledano (tudi varovala)
    if ((await gitOk(d, zd.pot, ["rev-parse", "HEAD"])) !== zdruzeno) {
      await gitOk(d, zd.pot, ["reset", "-q", "--hard", zd.glava]);
      return { izid: "spor", zd, izpis: "Linina zaveza: preizkusi so spremenili zgodovino zdruzitve (nov commit); zdruzi samo lastnik.", datoteke: [] };
    }
    zd.glava = zdruzeno;
    if (prenos !== undefined) zd.preneseni = [...(zd.preneseni ?? []), z.vodja.glava];
  } else {
    const prog = d.najdi("patch");
    if (!prog) throw new Error("patch ni na voljo");
    // zdruzi se natanko pregledani diff (zgostitev ob pregledu)
    if (!z.vodja.diff || (await shaDatoteke(diff)).sha !== z.vodja.diff) throw new Error("zdruzitev: diff ni pregledani");
    const nova = path.join(path.dirname(zd.pot), String(zd.n + 1) + "-" + randomBytes(3).toString("hex"));
    await kopirajMapo(zd.pot, nova);
    await poveziOdvisnosti(zd.projekt, nova);
    const r = await d.izvedi(prog, ["-p1", "--forward", "--batch", "--no-backup-if-mismatch", "-r", "-", "-d", nova, "-i", diff], {
      cwd: path.dirname(nova),
      rokMs: ROK_GIT_MS,
      okolje: d.okolje,
    });
    if (r.koda !== 0) return { izid: "spor", zd, izpis: r.izpis };
    // NALOGA-76/84 (zaveza d): delo, ki spremeni datoteke varoval, Lina ne zdruzi sama (kot pri gitu); ni mogoce preveriti = ne zdruzi
    const pred = await odtisVaroval(zd.pot);
    const spremenjenaVarovala = async () => {
      const po = await odtisVaroval(nova);
      return pred && po ? [...new Set([...pred.keys(), ...po.keys()])].filter((k) => pred.get(k) !== po.get(k)) : null;
    };
    const sporVaroval = (v: string[] | null): IzidZdruzitve => (
      { izid: "spor", zd, izpis: `Linina zaveza: delo spremeni datoteke varoval (${(v ?? ["ni mogoce preveriti"]).join(", ")}); zdruzi samo lastnik.`, datoteke: v ?? [] });
    const varovala = await spremenjenaVarovala();
    if (varovala === null || varovala.length) return sporVaroval(varovala);
    const p = await preizkusi(d, nova, ukazi, zd.omejeno);
    if (p.izid !== "ok") return { izid: p.izid, zd, izpis: p.izpis };
    // preizkusi tecejo v novi mapi (ukazi projekta iz dela agenta): znova po njih, sicer bi preizkus sam zapisal datoteko varoval
    const poPreizkusih = await spremenjenaVarovala();
    if (poPreizkusih === null || poPreizkusih.length) return sporVaroval(poPreizkusih);
    zd.pot = nova;
    zd.n += 1;
  }
  zd.naloge.push(z.id);
  const dz = await diffZdruzitve(d, root, zd);
  zd.diff = dz.pot;
  zd.zgostitev = dz.zgostitev;
  return { izid: "ok", zd, izpis: "" };
}

/**
 * Izvirnik je sel NAPREJ (nov commit, stara osnova je njegov prednik): git merge --no-ff izvirnika v worktree zdruzitve, preizkusi z mejo,
 * nova osnova in zgostitev (lastnik potrdi znova). Vrnitev izvirnika na starejsi commit ali razhajanje -> »vrnjen« (lastnik odloci; Lina
 * lastnikove vrnitve ne povozi). Izvirnik se tu ne spremeni.
 */
export async function osveziZIzvirnikom(d: DepsVodje, root: string, prej: Zdruzitev, nastavljeni?: readonly string[][]): Promise<IzidZdruzitve> {
  const zd: Zdruzitev = { ...prej, naloge: [...prej.naloge] };
  if (!zd.git) return { izid: "spor", zd, izpis: "brez gita" };
  const glava = await gitOk(d, zd.projekt, ["rev-parse", "--verify", "HEAD"]);
  if (glava === zd.osnova) return { izid: "ok", zd, izpis: "" };
  const naprej = await git(d, zd.projekt, ["merge-base", "--is-ancestor", zd.osnova, glava]);
  if (naprej.koda !== 0) return { izid: "spor", zd: { ...zd, razlog: "vrnjen" }, izpis: "" };
  const ukazi = await ukaziPreizkusov(d, zd.pot, nastavljeni);
  if (ukazi.some((a) => ukazZMejo(d.najdi, d.platforma, a) === null)) return { izid: "brez-meje", zd, izpis: "" };
  await preveriWorktree(zd.projekt, zd.pot);
  await git(d, zd.pot, ["merge", "--abort"]);
  await gitOk(d, zd.pot, ["reset", "-q", "--hard", zd.glava]);
  const m = await git(d, zd.pot, ["merge", "--no-ff", "--no-edit", "-m", "Lina: posodobitev z izvirnikom", glava]);
  if (m.koda !== 0) {
    await git(d, zd.pot, ["merge", "--abort"]);
    return { izid: "spor", zd, izpis: m.napaka || m.izpis };
  }
  const zdruzeno = await gitOk(d, zd.pot, ["rev-parse", "HEAD"]);
  const p = await preizkusi(d, zd.pot, ukazi, zd.omejeno);
  if (p.izid !== "ok") {
    await gitOk(d, zd.pot, ["reset", "-q", "--hard", zd.glava]);
    return { izid: p.izid, zd, izpis: p.izpis };
  }
  // NALOGA-84: kot pri zdruzi - commit med preizkusi (ukazi iz dela agenta) ne pride v zdruzitev
  if ((await gitOk(d, zd.pot, ["rev-parse", "HEAD"])) !== zdruzeno) {
    await gitOk(d, zd.pot, ["reset", "-q", "--hard", zd.glava]);
    return { izid: "spor", zd, izpis: "Linina zaveza: preizkusi so spremenili zgodovino zdruzitve (nov commit); zdruzi samo lastnik.", datoteke: [] };
  }
  zd.glava = zdruzeno;
  zd.osnova = glava;
  const dz = await diffZdruzitve(d, root, zd);
  zd.diff = dz.pot;
  zd.zgostitev = dz.zgostitev;
  return { izid: "ok", zd, izpis: "" };
}

/**
 * Spor brez gita: nova osnova in delo iz trenutne zdruzitve, diff naloge zraven (v .lina-naloge, ki ni v diffu). Agent vnese
 * spremembe rocno; naslednji diff je od nove osnove.
 */
export async function pripraviSporMape(root: string, id: string, zd: Zdruzitev, diff: string): Promise<{ kopija: string; osnova: string; vir: string }> {
  const oznaka = randomBytes(3).toString("hex");
  const mapa = path.join(root, MAPA_DELA, id);
  const osnova = path.join(mapa, `osnova-${oznaka}`);
  const kopija = path.join(mapa, `delo-${oznaka}`);
  await kopirajMapo(zd.pot, osnova);
  await kopirajMapo(zd.pot, kopija);
  await poveziOdvisnosti(zd.projekt, kopija);
  await mkdir(path.join(kopija, MAPA_NALOG), { mode: 0o700 });
  const vir = `${MAPA_NALOG}/spor-${id}.diff`;
  await copyFile(diff, path.join(kopija, vir));
  return { kopija, osnova, vir };
}

/**
 * Uveljavitev v izvirniku (lastnikov gumb »Uveljavi«): zgostitev mora ustrezati SVEZE izracunanemu diffu zdruzitve. git: izvirnik mora
 * biti na osnovi zdruzitve brez sprememb sledenih datotek; varnostna veja lina/varnost-<id>, nato merge --ff-only. Sicer: varnostna
 * kopija izvirnika v <podatki>/delo/varnostne/, patch --dry-run in sele nato patch. Napaka: "zgostitev" ali "izvirnik".
 */
export async function uveljavi(d: DepsVodje, root: string, zd: Zdruzitev, zgostitev: string): Promise<void> {
  if (zd.git) {
    // N1: nevarna nastavitev izvirnika ali zamenjan worktree zdruzitve -> nic se ne izvede
    await preveriNastavitve(d, zd.projekt);
    await preveriWorktree(zd.projekt, zd.pot);
  }
  const sveza = await diffZdruzitve(d, root, zd);
  if (sveza.zgostitev !== zgostitev || zd.zgostitev !== zgostitev) throw new Error("zgostitev");
  if (zd.git) {
    // tocka 8: vsak vzrok svoje sporocilo (premaknjen -> osvezitev; veja, umazan -> lastnik dobi besedilo in izhod), nikoli ista zavrnitev v krogu
    if (!jeCommit(zd.glava)) throw new Error("izvirnik: veja");
    const glava = await gitOk(d, zd.projekt, ["rev-parse", "--verify", "HEAD"]).catch(() => "");
    if (glava !== zd.osnova) throw new Error("izvirnik: premaknjen");
    if (zd.preneseni?.length) {
      // T1: zdruzitev nosi delez naloge iz posnetka, lastnikove spremembe so lahko se neshranjene. »Uveljavi« sme samo, ce se poti
      // zdruzitve in lastnikove neshranjene ali nesledene poti NE prekrivajo (preverba tu, ne zanasanje na zavrnitev gita); sicer »umazan«.
      const [nase, njegove] = [
        await git(d, zd.pot, ["diff", "--no-renames", "--name-only", "-z", zd.osnova, zd.glava]),
        // normal: nesledena mapa je ena vrstica »mapa/« (velika nesledena mapa ne preseze meje izpisa); primerjava spodaj je po predponi
        await git(d, zd.projekt, ["status", "--porcelain", "--no-renames", "-z", "--untracked-files=normal"]),
      ];
      if (nase.koda !== 0 || njegove.koda !== 0 || nase.izpis.length >= NAJVEC_IZPISA || njegove.izpis.length >= NAJVEC_IZPISA) throw new Error("izvirnik: umazan");
      const poti = new Set(nase.izpis.split("\0").filter(Boolean));
      const lastnikove = njegove.izpis.split("\0").filter(Boolean).map((v) => v.slice(3)).filter((v) => !v.startsWith(`${MAPA_NALOG}/`));
      if (lastnikove.some((l) => poti.has(l) || [...poti].some((x) => x.startsWith(`${l.replace(/\/$/, "")}/`) || l.startsWith(`${x}/`)))) throw new Error("izvirnik: umazan");
    } else {
      const status = await git(d, zd.projekt, ["status", "--porcelain", "--untracked-files=no"]);
      if (status.koda !== 0 || status.izpis.trim() !== "") throw new Error("izvirnik: umazan");
    }
    // N2: veja zdruzitve mora biti se na pregledanem commitu (agent bi jo lahko premaknil); zdruzi se natanko zd.glava, ne veja
    const veja = await gitOk(d, zd.projekt, ["rev-parse", "--verify", "-q", `refs/heads/${zd.veja}^{commit}`]).catch(() => "");
    if (veja !== zd.glava) throw new Error("izvirnik: veja");
    await gitOk(d, zd.projekt, ["branch", `lina/varnost-${zd.id}`, glava]).catch(() => undefined);
    const m = await git(d, zd.projekt, ["merge", "--ff-only", "-q", zd.glava]);
    if (m.koda !== 0) throw new Error("izvirnik: patch");
    return;
  }
  const prog = d.najdi("patch");
  const dprog = d.najdi("diff");
  if (!prog || !dprog || !zd.diff || !vDelu(root, zd.osnova)) throw new Error("izvirnik: patch");
  // N6: izvirnik mora biti enak posnetku osnove (lastnik ga je vmes spremenil -> »izvirnik«, nikoli patch z zamikom na nepreizkuseno stanje)
  const enak = await d.izvedi(dprog, ["-rq", "--no-dereference", ...[...IZPUSCENO].flatMap((x) => ["-x", x]), zd.osnova, zd.projekt], {
    cwd: root, rokMs: ROK_GIT_MS, okolje: d.okolje,
  });
  if (enak.koda !== 0) throw new Error("izvirnik: spremenjen");
  const varnostna = path.join(root, MAPA_DELA, "varnostne", `${new Date().toISOString().replace(/[:.]/g, "-")}-${zd.id}`);
  await mkdir(path.dirname(varnostna), { recursive: true, mode: 0o700 });
  await kopirajMapo(zd.projekt, varnostna);
  const args = ["-p1", "-F0", "--forward", "--batch", "--no-backup-if-mismatch", "-r", "-", "-d", zd.projekt, "-i", sveza.pot];
  const suho = await d.izvedi(prog, ["--dry-run", ...args], { cwd: root, rokMs: ROK_GIT_MS, okolje: d.okolje });
  if (suho.koda !== 0) throw new Error("izvirnik: patch");
  const r = await d.izvedi(prog, args, { cwd: root, rokMs: ROK_GIT_MS, okolje: d.okolje });
  if (r.koda !== 0) throw new Error("izvirnik: patch");
}

/**
 * Tocka 8, izhod »prenesi kot popravek za rocni pregled«: natanko diff zdruzitve (pregledana vsebina, sveze izracunan in preverjen z
 * zgostitvijo) v <podatki>/delo/izvoz/<id>-<cas>.diff (0600, nikoli prepis). Izvirnik se ne spremeni; lastnik ga uveljavi sam.
 */
export async function izvoziZdruzitev(root: string, zd: Zdruzitev): Promise<string> {
  if (!zd.diff || !vDelu(root, zd.diff) || !zd.zgostitev) throw new Error("izvoz: ni diffa");
  if (zgostitevUveljavitve(zd.projekt, zd.osnova, (await shaDatoteke(zd.diff)).sha) !== zd.zgostitev) throw new Error("zgostitev");
  const mapa = path.join(root, MAPA_DELA, "izvoz");
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const pot = path.join(mapa, `${zd.id}-${new Date().toISOString().replace(/[:.]/g, "-")}.diff`);
  await copyFile(zd.diff, pot, constants.COPYFILE_EXCL);
  await chmod(pot, 0o600);
  return pot;
}

/** Zdruzitev iz zapisa stanja (Linin, a poti se preverijo). */
export function jeZdruzitev(v: unknown, root: string): v is Zdruzitev {
  const z = v as Partial<Zdruzitev> | null;
  return (
    !!z &&
    typeof z === "object" &&
    typeof z.id === "string" &&
    /^[a-f0-9]{12}$/.test(z.id) &&
    typeof z.projekt === "string" &&
    path.isAbsolute(z.projekt) &&
    typeof z.git === "boolean" &&
    vDelu(root, z.pot) &&
    (z.git ? jeCommit(z.osnova) && jeCommit(z.glava) && typeof z.veja === "string" && /^lina\/zdruzitev-[a-f0-9]{12}$/.test(z.veja) : vDelu(root, z.osnova) && z.glava === "") &&
    Array.isArray(z.naloge) &&
    z.naloge.every((x) => typeof x === "string") &&
    typeof z.n === "number" &&
    (z.omejeno === undefined || typeof z.omejeno === "boolean") &&
    (z.preneseni === undefined || (Array.isArray(z.preneseni) && z.preneseni.every(jeCommit)))
  );
}
