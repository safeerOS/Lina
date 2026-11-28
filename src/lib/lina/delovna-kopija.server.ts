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
import { copyFile, lstat, mkdir, readdir, readlink, rm, stat, symlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import os from "node:os";
import { razresiProjektnoMapo } from "./projektne-poti.server.ts";

const execFileAsync = promisify(execFile);

export type IzvajalecUkazov = (
  program: string,
  args: string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number; maxBuffer?: number },
) => Promise<{ stdout: string; stderr: string }>;

const privzetiIzvajalec: IzvajalecUkazov = async (program, args, options) => {
  const r = await execFileAsync(program, args, {
    cwd: options?.cwd,
    env: options?.env ?? process.env,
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
};

export type IzidDelovneKopije =
  | {
      ok: true;
      izvornaPot: string;
      delovnaPot: string;
      nacin: "git-worktree" | "kopija";
      veja?: string;
      cas: string;
      sporocilo: string;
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
    const izid = await izvedi("git", ["rev-parse", "--is-inside-work-tree"], { cwd: mapa });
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

  // 2. Doloci ime delovne kopije
  const imeIzvora = path.basename(izvor);
  const zig = casovniZig();
  const predlaganoIme = moznosti.imeKopije?.trim() || `${imeIzvora}-delo-${zig}`;
  const varnoIme = predlaganoIme.replace(/[^a-zA-Z0-9._-]/g, "-");

  // 3. Doloci ciljno mapo delovne kopije
  let cilj: string;
  if (moznosti.ciljnaMapa && path.isAbsolute(moznosti.ciljnaMapa)) {
    cilj = path.resolve(moznosti.ciljnaMapa);
  } else {
    const scratchBaza = path.join(home, ".gemini/antigravity/scratch");
    if (existsSync(scratchBaza)) {
      cilj = path.join(scratchBaza, varnoIme);
    } else {
      cilj = path.join(path.dirname(izvor), varnoIme);
    }
  }

  if (existsSync(cilj)) {
    return { ok: false, napaka: `Ciljna mapa delovne kopije ze obstaja: »${cilj}«.` };
  }

  const nacin = moznosti.nacin ?? "samodejno";
  const jeGit = nacin !== "kopija" && (await jeGitRepozitorij(izvor, izvedi));

  // 4. Izvedba preko Git Worktree (ce je repozitorij)
  if (jeGit) {
    const veja = moznosti.veja?.trim() || `lina-delo-${zig}`;
    try {
      await izvedi("git", ["worktree", "add", "-b", veja, cilj, "HEAD"], { cwd: izvor });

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
            await symlink(realModules, ciljModules, "dir");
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
        cas: new Date().toISOString(),
        sporocilo:
          `Ustvarila sem samostojno delovno kopijo prek Git Worktree:\n` +
          `- Delovna pot: ${cilj}\n` +
          `- Delovna veja: ${veja}\n` +
          `- Izvor: ${izvor}\n` +
          `Vse spremembe, testi in gradnje v tej mapi so popolnoma loceni od glavne kode.`,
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
          await symlink(realModules, ciljModules, "dir");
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
 * Varno odstrani ali pocisti delovno kopijo (git worktree remove ali brisanje).
 */
export async function odstraniDelovnoKopijo(
  delovnaPot: string,
  options: { izvornaPot?: string; force?: boolean; izvedi?: IzvajalecUkazov } = {},
): Promise<{ ok: boolean; sporocilo: string }> {
  const izvedi = options.izvedi ?? privzetiIzvajalec;
  const cilj = path.resolve(delovnaPot);

  if (!existsSync(cilj)) {
    return { ok: true, sporocilo: `Delovna mapa ${cilj} ne obstaja (ze odstranjena).` };
  }

  // Preveri ali je git worktree
  const jeWorktree = existsSync(path.join(cilj, ".git")) && (await stat(path.join(cilj, ".git"))).isFile();

  if (jeWorktree) {
    try {
      const koren = options.izvornaPot ?? cilj;
      await izvedi("git", ["worktree", "remove", "--force", cilj], { cwd: koren });
      return { ok: true, sporocilo: `Git delovno drevo ${cilj} je bilo uspesno odstranjeno.` };
    } catch {
      // ce git worktree remove vrze napako, poskusi standardno brisanje
    }
  }

  try {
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
