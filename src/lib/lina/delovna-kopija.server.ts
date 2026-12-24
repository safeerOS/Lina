/**
 * Samostojno ustvarjanje in upravljanje delovnih kopij programov in aplikacij
 * (lastnik 28. 11. 2026: »Lina mora sama znati tudi ustvariti lastno delovno kopijo
 * programa ali aplikacije, katero ji narocim da zgradi«).
 *
 * Podpira:
 * 1. Git Worktree z novo delovno vejo (bliskovito hitro, deli shrambo objektov .git,
 *    popolnoma loceno delovno drevo brez tveganja za glavno vejo ali produkcijsko kodo).
 * 2. Varno izolirano kopijo (za ne-git projekte ali neodvisne peskovnike s preskokom
 *    odvečnih orjaških map kot so node_modules, build, .output in .gradle).
 * 3. Samodejno povezavo obstojecih modulov (node_modules symlink), da je delovna kopija
 *    takoj pripravljena za preizkusanje in gradnjo (npm run build, gradnja deb/apk).
 *
 * Varnost:
 * - Brez osebnih poti v sporocilih (~ ali relativne poti).
 * - Preverjanje obstoja in varnih mej dovoljenih map.
 * Komentarji brez sumnikov.
 */
import { existsSync } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readlink, realpath, rm, stat, symlink, unlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import os from "node:os";
import { okoljeUkazov } from "./okolje-ukazov.server.ts";
import { razresiProjektnoMapo } from "./projektne-poti.server.ts";
import { znotrajPoti } from "./pot-znotraj.ts";

const execFileAsync = promisify(execFile);

/** Naloga 69 (N54-2): Linina mapa delovnih kopij, ob izvoru v dovoljeni mapi lastnika. */
export const MAPA_KOPIJ_LINE = "lina-delovne-kopije";

export type IzvajalecUkazov = (
  program: string,
  args: string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number; maxBuffer?: number },
) => Promise<{ stdout: string; stderr: string }>;

const privzetiIzvajalec: IzvajalecUkazov = async (program, args, options) => {
  const r = await execFileAsync(program, args, {
    cwd: options?.cwd,
    env: options?.env ?? (await okoljeUkazov()),
    timeout: options?.timeout ?? 120_000,
    maxBuffer: options?.maxBuffer ?? 10_000_000,
  });
  return { stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? "") };
};

export type NacinDelovneKopije = "samodejno" | "git-worktree" | "kopija";

export type MoznostiDelovneKopije = {
  izvornaPot: string;
  imeKopije?: string;
  ciljnaMapa?: string;
  nacin?: NacinDelovneKopije;
  veja?: string;
  poveziNodeModules?: boolean;
  dom?: string;
  izvedi?: IzvajalecUkazov;
  /** Naloga 38: meje orodij lastnika (mejeOrodijOrkestratorja); brez njih se kopija ne ustvari. */
  meje?: { dovoljene: string[]; prepovedane: string[]; podatki?: string };
};

const znotraj = (koren: string, p: string) => znotrajPoti(koren, p, true);

/**
 * Naloga 38: izvor kopije mora biti v dovoljeni mapi lastnika (podpisan seznam), ne prepovedana mapa in je ne sme vsebovati, ne domaca
 * mapa ali njena nadmapa, ne mapa podatkov Line (tudi zunanja koda), brez skritega dela poti. Vrne razlog zavrnitve ali null.
 */
export function razlogIzvoraKopije(izvor: string, dom: string, meje: { dovoljene: string[]; prepovedane: string[]; podatki?: string }): string | null {
  if (znotraj(izvor, dom)) return "Domaca mapa ali njena nadmapa se ne kopira.";
  if (meje.podatki && (znotraj(meje.podatki, izvor) || znotraj(izvor, meje.podatki))) return "Mapa podatkov Line (tudi zunanja koda) se ne kopira.";
  const koren = meje.dovoljene.find((k) => znotraj(k, izvor));
  if (!koren) return "Izvor ni v dovoljeni mapi lastnika (zavihek Racunalnik, dovoljene mape).";
  if (path.relative(koren, izvor).split(/[\\/]+/).some((d) => d.startsWith("."))) return "Skrite mape (ime s piko) se ne kopirajo.";
  if (meje.prepovedane.some((x) => znotraj(x, izvor) || znotraj(izvor, x))) return "Izvor je prepovedana mapa ali jo vsebuje.";
  return null;
}

export type IzidDelovneKopije =
  | {
      ok: true;
      izvornaPot: string;
      delovnaPot: string;
      nacin: "git-worktree" | "kopija";
      veja?: string;
      /** Naloga 44: commit izvora, iz katerega je kopija nastala (osnova za pregled kode); null pri navadni kopiji ali neveljavnem izpisu. */
      osnova?: string | null;
      cas: string;
      sporocilo: string;
      /** Worktree ima stanje zadnjega commita: opozorilo, kadar so v izvoru spremembe, ki jih v kopiji ni. */
      opozorilo?: string;
    }
  | {
      ok: false;
      napaka: string;
    };

/**
 * Ustvari cisto casovno oznako za ime delovne mape (YYYYMMDD-HHMMSS).
 */
export function casovniZig(d = new Date()): string {
  const leto = d.getFullYear();
  const mesec = String(d.getMonth() + 1).padStart(2, "0");
  const dan = String(d.getDate()).padStart(2, "0");
  const ura = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  const sek = String(d.getSeconds()).padStart(2, "0");
  return `${leto}${mesec}${dan}-${ura}${min}${sek}`;
}

/**
 * Preveri ali je pot veljaven Git repozitorij ali delovno drevo.
 */
export async function jeGitRepozitorij(mapa: string, izvedi: IzvajalecUkazov = privzetiIzvajalec): Promise<boolean> {
  if (!existsSync(mapa)) return false;
  try {
    const { GIT_VARNO, GIT_OKOLJE_VARNO } = await import("./razvojni-tok.server.ts");
    const izid = await izvedi("git", [...GIT_VARNO, "rev-parse", "--is-inside-work-tree"], { cwd: mapa, env: { ...(await okoljeUkazov()), ...GIT_OKOLJE_VARNO } });
    return izid.stdout.trim() === "true";
  } catch {
    return false;
  }
}

/**
 * Rekurzivno prekopira mapo s preskokom nepotrebnih tezjih map.
 */
async function kopirajMapoBrezSmeti(
  vir: string,
  cilj: string,
  preskoci: Set<string> = new Set(["node_modules", ".output", "build", ".gradle", "dist", ".cache", ".parcel-cache"]),
): Promise<void> {
  await mkdir(cilj, { recursive: true });
  const vnosi = await readdir(vir, { withFileTypes: true });

  for (const v of vnosi) {
    if (preskoci.has(v.name)) continue;
    const vPot = path.join(vir, v.name);
    const cPot = path.join(cilj, v.name);

    if (v.isSymbolicLink()) {
      try {
        const povezava = await readlink(vPot);
        await symlink(povezava, cPot);
      } catch {
        // v primeru napake preskoci povezavo
      }
    } else if (v.isDirectory()) {
      await kopirajMapoBrezSmeti(vPot, cPot, preskoci);
    } else if (v.isFile()) {
      await copyFile(vPot, cPot);
    }
  }
}

/**
 * Samodejno ustvari delovno kopijo programa ali aplikacije.
 */
export async function ustvariDelovnoKopijo(moznosti: MoznostiDelovneKopije): Promise<IzidDelovneKopije> {
  const izvedi = moznosti.izvedi ?? privzetiIzvajalec;
  const home = moznosti.dom ?? os.homedir();
  const surova = moznosti.izvornaPot.trim();

  // 1. Razresi izvorno pot (tudi ob omembi imena projekta kot »lina-racunalnik-0214«)
  let izvor: string | null = null;
  if (path.isAbsolute(surova) && existsSync(surova)) {
    izvor = path.resolve(surova);
  } else {
    izvor = await razresiProjektnoMapo(surova, surova, home);
  }

  if (!izvor || !existsSync(izvor)) {
    return { ok: false, napaka: `Izvorna mapa programa ali aplikacije ni bila najdena: »${surova}«.` };
  }

  try {
    const st = await stat(izvor);
    if (!st.isDirectory()) {
      return { ok: false, napaka: `Izvorna pot ni mapa: »${izvor}«.` };
    }
  } catch {
    return { ok: false, napaka: `Dostop do izvorne mape ni mogoc: »${izvor}«.` };
  }
  izvor = (await realpath(izvor).catch(() => null)) ?? izvor;
  const domK = (await realpath(home).catch(() => null)) ?? home;
  // naloga 38: meje poda klicatelj (mejeOrodijOrkestratorja); brez njih ni kopije (fail-closed)
  if (!moznosti.meje) return { ok: false, napaka: "Meje dovoljenih map niso podane: kopije ne ustvarim." };
  const zavrnitev = razlogIzvoraKopije(izvor, domK, moznosti.meje);
  if (zavrnitev) return { ok: false, napaka: zavrnitev };

  // 2. Doloci ime delovne kopije
  const imeIzvora = path.basename(izvor);
  const zig = casovniZig();
  const predlaganoIme = moznosti.imeKopije?.trim() || `${imeIzvora}-delo-${zig}`;
  const varnoIme = predlaganoIme.replace(/[^a-zA-Z0-9._-]/g, "-");
  if (varnoIme.startsWith(".")) return { ok: false, napaka: "Ime delovne kopije se ne sme zaceti s piko." };

  // 3. Doloci ciljno mapo delovne kopije
  let cilj: string;
  if (moznosti.ciljnaMapa && path.isAbsolute(moznosti.ciljnaMapa)) {
    cilj = path.resolve(moznosti.ciljnaMapa);
  } else {
    // naloga 44: kopija mora biti v dovoljeni mapi lastnika, sicer je orodja (uredi_kodo, zapisi_datoteko) ne morejo urejati
    // naloga 69 (N54-2): Linina lastna mapa kopij ob izvoru (ne ~/.gemini/antigravity/scratch, ki je mapa drugega programa)
    const mapaKopij = path.join(path.dirname(izvor), MAPA_KOPIJ_LINE);
    const meje = moznosti.meje;
    if (!meje.dovoljene.some((d) => znotraj(d, mapaKopij)) || meje.prepovedane.some((x) => znotraj(x, mapaKopij) || znotraj(mapaKopij, x))) {
      return { ok: false, napaka: `Delovne kopije nimam kam ustvariti v dovoljeni mapi lastnika (nadmapa izvora ${path.dirname(izvor)} ni dovoljena).` };
    }
    await mkdir(mapaKopij, { mode: 0o755 }).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
    // povezava ali datoteka namesto mape bi kopijo preusmerila izven dovoljene mape
    const st = await lstat(mapaKopij).catch(() => null);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) return { ok: false, napaka: `${mapaKopij} ni navadna mapa: kopije ne ustvarim.` };
    cilj = path.join(mapaKopij, varnoIme);
  }

  if (existsSync(cilj)) {
    return { ok: false, napaka: `Ciljna mapa delovne kopije ze obstaja: »${cilj}«.` };
  }
  const ciljK = path.join((await realpath(path.dirname(cilj)).catch(() => null)) ?? path.dirname(cilj), path.basename(cilj));
  if (znotraj(izvor, ciljK)) return { ok: false, napaka: "Ciljna mapa je znotraj izvora (kopija bi kopirala samo sebe)." };

  const nacin = moznosti.nacin ?? "samodejno";
  const jeGit = nacin !== "kopija" && (await jeGitRepozitorij(izvor, izvedi));

  // 4. Izvedba preko Git Worktree (ce je repozitorij)
  if (jeGit) {
    const veja = moznosti.veja?.trim() || `lina-delo-${zig}`;
    try {
      // naloga 61 (slepi pregled, 2. krog #1): agent brez kopije lahko pise v izvirni projekt (kavlji, filtri smudge) - worktree add
      // brez kavljev in globalne nastavitve, nastavitev izvora brez izvrsljivih kljucev, sicer kopije ne ustvarim
      const { GIT_VARNO, GIT_OKOLJE_VARNO, nevarnaNastavitev } = await import("./razvojni-tok.server.ts");
      const envIzvora: NodeJS.ProcessEnv = { ...(await okoljeUkazov()), ...GIT_OKOLJE_VARNO };
      const nast = await izvedi("git", [...GIT_VARNO, "config", "--list", "--show-scope", "-z"], { cwd: izvor, env: envIzvora }).catch(() => null);
      const nevarna = nast ? nevarnaNastavitev(nast.stdout, true) : "ni prebrana";
      if (nevarna) return { ok: false, napaka: `Nastavitev gita izvora ni varna (${nevarna}): kopije ne ustvarim (ukaz bi se izvedel zunaj peskovnika).` };
      // naloga 44: osnova = trenutni vrh izvora (pregled kode primerja osnova..vrh kopije)
      const vrh = (await izvedi("git", [...GIT_VARNO, "rev-parse", "HEAD"], { cwd: izvor, env: envIzvora }).catch(() => ({ stdout: "" }))).stdout.trim();
      const osnova = /^[0-9a-f]{40}$/.test(vrh) ? vrh : null;
      await izvedi("git", [...GIT_VARNO, "worktree", "add", "-b", veja, cilj, osnova ?? "HEAD"], { cwd: izvor, env: envIzvora });
      const stanje = (await izvedi("git", [...GIT_VARNO, "status", "--porcelain", "--ignore-submodules=all", "--", "."], { cwd: izvor, env: envIzvora }).catch(() => ({ stdout: "" }))).stdout;
      const neshranjenih = stanje.split("\n").filter((v) => v.trim() && !/^\?\? (?:.*\/)?node_modules\/?$/.test(v)).length;
      const opozorilo = neshranjenih ? `Pozor: v kopiji ni sprememb, ki v izvirniku še niso shranjene v git (datotek: ${neshranjenih}). Kopija ima stanje zadnjega commita.` : undefined;

      // Ce ima izvor node_modules, ga povezi s symlinkom, da je koda takoj pripravljena
      if (moznosti.poveziNodeModules !== false) {
        const virModules = path.join(izvor, "node_modules");
        const ciljModules = path.join(cilj, "node_modules");
        if (existsSync(virModules) && !existsSync(ciljModules)) {
          try {
            // ce je vir modules ze povezava, razresi cilj
            let realModules = virModules;
            try {
              realModules = (await lstat(virModules)).isSymbolicLink() ? await readlink(virModules) : virModules;
              if (!path.isAbsolute(realModules)) {
                realModules = path.resolve(izvor, realModules);
              }
            } catch {
              realModules = virModules;
            }
            await symlink(realModules, ciljModules, "junction"); // naloga 83: junction na Windows brez skrbniskih pravic (kot poveziOdvisnosti); drugod tip ni uporabljen
          } catch {
            // povezava node_modules ni kriticna za ne-node projekte
          }
        }
      }

      return {
        ok: true,
        izvornaPot: izvor,
        delovnaPot: cilj,
        nacin: "git-worktree",
        veja,
        osnova,
        cas: new Date().toISOString(),
        sporocilo:
          `Ustvarila sem samostojno delovno kopijo prek Git Worktree:\n` +
          `- Delovna pot: ${cilj}\n` +
          `- Delovna veja: ${veja}\n` +
          `- Izvor: ${izvor}\n` +
          `Vse spremembe, testi in gradnje v tej mapi so popolnoma loceni od glavne kode.${opozorilo ? `\n${opozorilo}` : ""}`,
        opozorilo,
      };
    } catch (e: unknown) {
      // ce git worktree spodleti in je bil samodejni nacin, poskusi s cisto kopijo
      if (nacin === "git-worktree") {
        const err = e as { stderr?: string; message?: string };
        return { ok: false, napaka: `Git worktree ni uspel: ${err.stderr || err.message || "neznana napaka"}` };
      }
    }
  }

  // 5. Izvedba preko varne rekurzivne kopije (za ne-git projekte ali rezervni nacin)
  try {
    await kopirajMapoBrezSmeti(izvor, cilj);

    // Po potrebi povezi node_modules
    if (moznosti.poveziNodeModules !== false) {
      const virModules = path.join(izvor, "node_modules");
      const ciljModules = path.join(cilj, "node_modules");
      if (existsSync(virModules) && !existsSync(ciljModules)) {
        try {
          let realModules = virModules;
          try {
            realModules = (await lstat(virModules)).isSymbolicLink() ? await readlink(virModules) : virModules;
            if (!path.isAbsolute(realModules)) realModules = path.resolve(izvor, realModules);
          } catch {
            realModules = virModules;
          }
          await symlink(realModules, ciljModules, "junction"); // naloga 83: junction na Windows brez skrbniskih pravic (kot poveziOdvisnosti); drugod tip ni uporabljen
        } catch {
          // preskoci ob napaki
        }
      }
    }

    return {
      ok: true,
      izvornaPot: izvor,
      delovnaPot: cilj,
      nacin: "kopija",
      cas: new Date().toISOString(),
      sporocilo:
        `Ustvarila sem izolirano delovno kopijo mape:\n` +
        `- Delovna pot: ${cilj}\n` +
        `- Izvor: ${izvor}\n` +
        `Kopija je pripravljena za samostojno delo in gradnjo brez vpliva na izvirnik.`,
    };
  } catch (e: unknown) {
    const err = e as { message?: string };
    return { ok: false, napaka: `Kopiranje delovne mape ni uspelo: ${err.message || "neznana napaka"}` };
  }
}

/**
 * Naloga 83 (slepi pregled #4): povezava node_modules (na Windows junction) se odstrani kot povezava, preden git ali rm brise drevo -
 * brisanje nikoli ne sledi v node_modules izvirnega projekta. Prava mapa (ne povezava) ostane in gre z drevesom.
 */
export async function odstraniPovezavoModulov(kopija: string): Promise<void> {
  const nm = path.join(kopija, "node_modules");
  if ((await lstat(nm).catch(() => null))?.isSymbolicLink()) await unlink(nm).catch(() => undefined);
}

/**
 * Varno odstrani ali pocisti delovno kopijo (git worktree remove ali brisanje).
 */
export async function odstraniDelovnoKopijo(
  delovnaPot: string,
  options: { izvornaPot?: string; force?: boolean; izvedi?: IzvajalecUkazov; dom?: string; kopije?: readonly string[] } = {},
): Promise<{ ok: boolean; sporocilo: string }> {
  const izvedi = options.izvedi ?? privzetiIzvajalec;
  // naloga 38: brise se SAMO kopija, ki jo je ustvarila Lina: neposredna podmapa scratch z »-delo-« v imenu, ne povezava (prej katera koli pot, prazna = cwd)
  if (typeof delovnaPot !== "string" || !path.isAbsolute(delovnaPot) || delovnaPot.split(/[\\/]+/).includes("..")) {
    return { ok: false, sporocilo: "Pot delovne kopije mora biti absolutna in brez .." };
  }
  const cilj = path.resolve(delovnaPot);
  const st = await lstat(cilj).catch(() => null);
  if (!st) return { ok: true, sporocilo: `Delovna mapa ${cilj} ne obstaja (ze odstranjena).` };
  const baza = path.join(options.dom ?? os.homedir(), ".gemini/antigravity/scratch");
  const bazaK = (await realpath(baza).catch(() => null)) ?? baza;
  const nadK = (await realpath(path.dirname(cilj)).catch(() => null)) ?? path.dirname(cilj);
  // naloga 44: tudi kopija, ki jo je Lina zapisala v stanje razvoja (kopije; ustvarjena v dovoljeni mapi lastnika)
  const ciljK = (await realpath(cilj).catch(() => null)) ?? cilj;
  const zapisana = (options.kopije ?? []).includes(ciljK);
  // naloga 69 (slepi pregled #1): kopija brez gita v lina-delovne-kopije ni v podpisanem stanju - ime mape ni dokaz (mapo s tem imenom
  // lahko vsebuje tuj repozitorij), zato je orodje ne brise; odstrani jo lastnik
  if (st.isSymbolicLink() || !st.isDirectory() || (!zapisana && (nadK !== bazaK || !path.basename(cilj).includes("-delo-")))) {
    return { ok: false, sporocilo: "Odstranim lahko samo delovno kopijo, ki jo je ustvarila Lina (zapisana kopija z gitom ali mapa *-delo-* neposredno v scratch)." };
  }

  // Preveri ali je git worktree
  const jeWorktree = existsSync(path.join(cilj, ".git")) && (await stat(path.join(cilj, ".git"))).isFile();

  if (jeWorktree) {
    try {
      // naloga 38: neshranjene spremembe v kopiji se ne izgubijo brez izrecnega force
      // naloga 61: .git kopije je zapisljiv iz peskovnika - git samo z varnimi zastavicami in po preverbi nastavitve (sicer ne brisem)
      const { GIT_VARNO, GIT_OKOLJE_VARNO, nevarnaNastavitev, upravnaMapaKopije } = await import("./razvojni-tok.server.ts");
      const um = options.izvornaPot ? await upravnaMapaKopije({ pot: ciljK, izvor: options.izvornaPot }) : null;
      const env: NodeJS.ProcessEnv = { ...(await okoljeUkazov()), ...GIT_OKOLJE_VARNO, ...(um ? { GIT_DIR: um, GIT_WORK_TREE: ciljK } : {}) };
      const nast = await izvedi("git", [...GIT_VARNO, "config", "--list", "--show-scope", "-z"], { cwd: cilj, env }).catch(() => null);
      const nevarna = nast ? nevarnaNastavitev(nast.stdout, !!um) : "ni prebrana";
      if (nevarna) return { ok: false, sporocilo: `Nastavitev gita v kopiji ${cilj} ni varna (${nevarna}): ne brisem.` };
      const stanje = await izvedi("git", [...GIT_VARNO, "status", "--porcelain", "--ignore-submodules=all"], { cwd: cilj, env }).catch(() => null);
      if (!stanje) return { ok: false, sporocilo: `Stanja kopije ${cilj} ni bilo mogoce prebrati (git status): ne brisem.` };
      // node_modules je povezava, ki jo je ustvarila Lina (ni neshranjeno delo)
      const neshranjeno = stanje.stdout.split("\n").filter((v) => v.trim() && !/^\?\? node_modules\/?$/.test(v.trim()));
      if (neshranjeno.length && !options.force) return { ok: false, sporocilo: `Kopija ${cilj} ima neshranjene spremembe: ne brisem.` };
      await odstraniPovezavoModulov(cilj);
      // s pripeto upravno mapo odstrani worktree izvor (lastnikova nastavitev), sicer kopija po preverbi nastavitve
      if (um) await izvedi("git", [...GIT_VARNO, "worktree", "remove", "--force", cilj], { cwd: options.izvornaPot!, env: { ...(await okoljeUkazov()), ...GIT_OKOLJE_VARNO } });
      else await izvedi("git", [...GIT_VARNO, "worktree", "remove", "--force", cilj], { cwd: cilj, env });
      return { ok: true, sporocilo: `Git delovno drevo ${cilj} je bilo uspesno odstranjeno.` };
    } catch {
      // ce git worktree remove vrze napako, poskusi standardno brisanje
    }
  }

  try {
    await odstraniPovezavoModulov(cilj);
    await rm(cilj, { recursive: true, force: true });
    return { ok: true, sporocilo: `Delovna mapa ${cilj} je bila uspesno izbrisana.` };
  } catch (e: unknown) {
    const err = e as { message?: string };
    return { ok: false, sporocilo: `Odstranjevanje mape ${cilj} ni uspelo: ${err.message || "neznana napaka"}` };
  }
}

/**
 * Seznam vseh aktivnih delovnih kopij, ki jih je ustvarila Lina.
 */
export async function seznamDelovnihKopij(dom?: string, izvedi: IzvajalecUkazov = privzetiIzvajalec): Promise<string[]> {
  const home = dom ?? os.homedir();
  const scratchBaza = path.join(home, ".gemini/antigravity/scratch");
  const najdene: string[] = [];

  if (existsSync(scratchBaza)) {
    try {
      const vnosi = await readdir(scratchBaza, { withFileTypes: true });
      for (const v of vnosi) {
        if (v.isDirectory() && v.name.includes("-delo-")) {
          najdene.push(path.join(scratchBaza, v.name));
        }
      }
    } catch {
      // preskoci
    }
  }

  return najdene;
}
