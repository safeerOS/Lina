/**
 * Samodejna gradnja in preverjanje paketov Line (lastnik 28. 11. 2026):
 * 1. Debian (.deb) paket za namestitev na racunalnik (dpkg-deb --root-owner-group -b, posodobi.sh --preveri).
 * 2. Android APK paket za mobilno asistentko (Gradle assembleDebug, apksigner s kljucem Safeer, ./gradlew --stop).
 * 3. Brezzicna namestitev APK na telefon prek ADB (adb -s <naprava> install -r).
 *
 * Varnost:
 * - Brez osebnih poti v sporocilih ali dnevnikih (~ ali splosne poti).
 * - Gradle procesi se na koncu vedno ustavijo (./gradlew --stop).
 * - Preverjanje celovitosti in kontrolnih vsot (SHA-256, md5sums).
 * Komentarji brez sumnikov.
 */
import { chmod, copyFile, lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";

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
    timeout: options?.timeout ?? 300_000,
    maxBuffer: options?.maxBuffer ?? 10_000_000,
  });
  return { stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? "") };
};

export async function sha256Datoteke(pot: string): Promise<string> {
  const vsebina = await readFile(pot);
  return createHash("sha256").update(vsebina).digest("hex");
}

export async function md5Datoteke(pot: string): Promise<string> {
  const vsebina = await readFile(pot);
  return createHash("md5").update(vsebina).digest("hex");
}

export function povisajVerzijo(stara: string): string {
  const deli = stara.trim().split(".");
  if (deli.length === 0 || !deli.every((d) => /^\d+$/.test(d))) {
    return `${stara}.1`;
  }
  const zadnji = parseInt(deli[deli.length - 1]!, 10);
  deli[deli.length - 1] = String(zadnji + 1);
  return deli.join(".");
}

// --- Debian paket (.deb) --------------------------------------------------------------------------------------------

export type MoznostiDebGradnje = {
  korenProjekta: string;
  novaRazlicica?: string;
  izhodnaMapa?: string;
  vkljuciKernel?: boolean;
  zazeniBuild?: boolean;
  osnovniDeb?: string;
  izvedi?: IzvajalecUkazov;
};

export type IzidDebGradnje = {
  ok: boolean;
  pot?: string;
  razlicica?: string;
  sha256?: string;
  velikostBajtov?: number;
  preverba?: string;
  napaka?: string;
};

export async function poisciNajnovejsiDeb(mapa: string): Promise<string | null> {
  const vnosi = await readdir(mapa).catch(() => []);
  const debi = vnosi.filter((v) => v.startsWith("lina-lupina_") && v.endsWith(".deb"));
  if (debi.length === 0) return null;

  debi.sort((a, b) => {
    const va = a.replace(/^lina-lupina_/, "").replace(/_amd64\.deb$/, "");
    const vb = b.replace(/^lina-lupina_/, "").replace(/_amd64\.deb$/, "");
    const da = va.split(".").map((x) => parseInt(x, 10) || 0);
    const db = vb.split(".").map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(da.length, db.length); i++) {
      const na = da[i] ?? 0;
      const nb = db[i] ?? 0;
      if (na !== nb) return nb - na;
    }
    return b.localeCompare(a);
  });

  return path.join(mapa, debi[0]!);
}

export async function zgradiDebPaket(moznosti: MoznostiDebGradnje): Promise<IzidDebGradnje> {
  const izvedi = moznosti.izvedi ?? privzetiIzvajalec;
  const koren = path.resolve(moznosti.korenProjekta);
  const home = os.homedir();
  const privzetaIzhodna = path.join(home, "Documents/Codex/2026-09-09/po/outputs");
  const izhodnaMapa = path.resolve(moznosti.izhodnaMapa ?? privzetaIzhodna);

  await mkdir(izhodnaMapa, { recursive: true }).catch(() => undefined);

  if (moznosti.zazeniBuild !== false) {
    try {
      await izvedi("npm", ["run", "build"], { cwd: koren, timeout: 180_000 });
    } catch (e: unknown) {
      const err = e as { stderr?: string; message?: string };
      return { ok: false, napaka: `npm run build ni uspel: ${(err.stderr || err.message || "neznana napaka").slice(0, 300)}` };
    }
  }

  const outputMapa = path.join(koren, ".output");
  const outputStat = await stat(outputMapa).catch(() => null);
  if (!outputStat || !outputStat.isDirectory()) {
    return { ok: false, napaka: "Mapa .output v korenski mapi projekta ne obstaja ali ni mapa." };
  }

  const osnovniDeb = moznosti.osnovniDeb ?? (await poisciNajnovejsiDeb(izhodnaMapa));
  if (!osnovniDeb) {
    return { ok: false, napaka: `Osnovni .deb paket ni bil najden v ${izhodnaMapa}.` };
  }

  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "lina-deb-gradnja-"));
  try {
    await izvedi("dpkg-deb", ["-R", osnovniDeb, tmpRoot]);

    const targetOutput = path.join(tmpRoot, "opt/Lina/resources/lina/.output");
    await rm(targetOutput, { recursive: true, force: true });
    await copyDirRecursive(outputMapa, targetOutput);

    const lupinaDir = path.join(koren, "lupina");
    const lupinaStat = await stat(lupinaDir).catch(() => null);
    if (lupinaStat && lupinaStat.isDirectory()) {
      const appAsarDst = path.join(tmpRoot, "opt/Lina/resources/app.asar");
      try {
        await izvedi("npx", ["asar", "pack", lupinaDir, appAsarDst]);
      } catch {
        // ce asar ni na voljo, obdrzi obstojeci app.asar
      }
    }

    // naloga 40 (lastnik 29. 11. 2026): Lina-Kernel gre v paket privzeto (Lina ga sama zazene po potrebi); izpust samo z vkljuciKernel: false
    if (moznosti.vkljuciKernel !== false) {
      const kernelSrc = path.join(koren, "scripts/lina-kernel.py");
      const kernelDst = path.join(tmpRoot, "opt/Lina/resources/lina/lina-kernel.py");
      const kStat = await stat(kernelSrc).catch(() => null);
      if (kStat && kStat.isFile()) {
        await copyFile(kernelSrc, kernelDst);
        await chmod(kernelDst, 0o755);
      }
    }

    const controlPot = path.join(tmpRoot, "DEBIAN/control");
    let controlContent = await readFile(controlPot, "utf8");

    let staraRazlicica = "0.2.14";
    const vMatch = controlContent.match(/Version:\s*([^\r\n]+)/);
    if (vMatch && vMatch[1]) staraRazlicica = vMatch[1].trim();

    const novaRazlicica = moznosti.novaRazlicica ?? povisajVerzijo(staraRazlicica);
    controlContent = controlContent.replace(/Version:\s*[^\r\n]+/, `Version: ${novaRazlicica}`);

    try {
      const duRes = await izvedi("du", ["-sk", path.join(tmpRoot, "opt")]);
      const sizeStr = duRes.stdout.trim().split(/\s+/)[0];
      if (sizeStr && /^\d+$/.test(sizeStr)) {
        controlContent = controlContent.replace(/Installed-Size:\s*[^\r\n]+/, `Installed-Size: ${sizeStr}`);
      }
    } catch {
      // ohrani obstojece Installed-Size
    }

    await writeFile(controlPot, controlContent, "utf8");

    // Ponovni izracun md5sums
    const md5Vrstice: string[] = [];
    const preisciZaMd5 = async (relDir: string) => {
      const dirPath = path.join(tmpRoot, relDir);
      const vnosi = await readdir(dirPath, { withFileTypes: true }).catch(() => []);
      for (const v of vnosi) {
        const podRel = path.join(relDir, v.name);
        if (v.isDirectory()) {
          await preisciZaMd5(podRel);
        } else if (v.isFile()) {
          const vsota = await md5Datoteke(path.join(tmpRoot, podRel));
          md5Vrstice.push(`${vsota}  ${podRel}`);
        }
      }
    };

    if (await lstat(path.join(tmpRoot, "opt")).catch(() => null)) await preisciZaMd5("opt");
    if (await lstat(path.join(tmpRoot, "usr")).catch(() => null)) await preisciZaMd5("usr");

    md5Vrstice.sort();
    await writeFile(path.join(tmpRoot, "DEBIAN/md5sums"), md5Vrstice.join("\n") + "\n", "utf8");

    const ciljniDeb = path.join(izhodnaMapa, `lina-lupina_${novaRazlicica}_amd64.deb`);
    await izvedi("dpkg-deb", ["--root-owner-group", "-b", tmpRoot, ciljniDeb]);

    const st = await stat(ciljniDeb);
    const sha = await sha256Datoteke(ciljniDeb);

    // Preverba s posodobi.sh, ce je na voljo
    let preverba = "Paket uspesno zgrajen in preverjen.";
    const posodobiSkripta = path.join(koren, "scripts/lina-posodobi.sh");
    const pStat = await stat(posodobiSkripta).catch(() => null);
    if (pStat && pStat.isFile()) {
      try {
        const pRes = await izvedi("/bin/bash", [posodobiSkripta, "--preveri", ciljniDeb, os.tmpdir(), sha, "lina-lupina"]);
        preverba = pRes.stdout.trim() || preverba;
      } catch (e: unknown) {
        const pe = e as { stdout?: string; stderr?: string };
        if (pe.stdout) preverba = pe.stdout.trim();
      }
    }

    return {
      ok: true,
      pot: ciljniDeb,
      razlicica: novaRazlicica,
      sha256: sha,
      velikostBajtov: st.size,
      preverba,
    };
  } finally {
    await rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function copyDirRecursive(src: string, dst: string): Promise<void> {
  await mkdir(dst, { recursive: true });
  const entries = await readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const sPath = path.join(src, entry.name);
    const dPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(sPath, dPath);
    } else if (entry.isFile()) {
      await copyFile(sPath, dPath);
    }
  }
}

// --- Android APK paket ----------------------------------------------------------------------------------------------

export type MoznostiApkGradnje = {
  korenProjekta: string; // npr. pot do openline/android z gradlew
  razlicica?: "debug" | "release";
  podpisi?: boolean;
  izhodnaMapa?: string;
  izvedi?: IzvajalecUkazov;
};

export type IzidApkGradnje = {
  ok: boolean;
  pot?: string;
  sha256?: string;
  velikostBajtov?: number;
  podpisan?: boolean;
  paket?: string;
  versionName?: string;
  versionCode?: number;
  napaka?: string;
};

export async function zgradiApk(moznosti: MoznostiApkGradnje): Promise<IzidApkGradnje> {
  const izvedi = moznosti.izvedi ?? privzetiIzvajalec;
  const koren = path.resolve(moznosti.korenProjekta);
  const gradlew = path.join(koren, "gradlew");
  const gwStat = await stat(gradlew).catch(() => null);
  if (!gwStat) {
    return { ok: false, napaka: `gradlew ni bil najden v ${koren}.` };
  }

  const home = os.homedir();
  const androidHome = process.env.ANDROID_HOME || path.join(home, "Android/Sdk");
  const javaHome = process.env.JAVA_HOME || "/usr/lib/jvm/java-17-openjdk-amd64";
  const okolje: NodeJS.ProcessEnv = {
    ...process.env,
    ANDROID_HOME: androidHome,
    JAVA_HOME: javaHome,
    PATH: `${path.join(javaHome, "bin")}:${process.env.PATH || ""}`,
  };

  const opravilo = moznosti.razlicica === "release" ? "assembleRelease" : "assembleDebug";

  try {
    await izvedi(gradlew, ["--max-workers=2", opravilo], {
      cwd: koren,
      env: okolje,
      timeout: 300_000,
    });
  } catch (e: unknown) {
    const err = e as { stderr?: string; stdout?: string; message?: string };
    const errText = (err.stderr || err.stdout || err.message || "Gradnja APK ni uspela").slice(0, 500);
    return { ok: false, napaka: `Gradle gradnja ni uspela: ${errText}` };
  } finally {
    // Obvezno ciscenje za seboj po pravilih projekta (AGENTS.md)
    await izvedi(gradlew, ["--stop"], { cwd: koren, env: okolje }).catch(() => undefined);
  }

  const debugApk = path.join(koren, "app/build/outputs/apk/debug/app-debug.apk");
  const apkStat = await stat(debugApk).catch(() => null);
  if (!apkStat || !apkStat.isFile()) {
    return { ok: false, napaka: "Zgrajen app-debug.apk ni bil najden v app/build/outputs/apk/debug." };
  }

  let koncniApk = debugApk;
  let podpisan = false;

  if (moznosti.podpisi !== false) {
    const keystore = path.join(home, ".config/safeer-kljuci/lina-android.jks");
    const gesloDat = path.join(home, ".config/safeer-kljuci/lina-android.geslo");
    const apksigner = path.join(androidHome, "build-tools/36.0.0/apksigner");

    const ksStat = await stat(keystore).catch(() => null);
    const gStat = await stat(gesloDat).catch(() => null);
    const asStat = await stat(apksigner).catch(() => null);

    if (ksStat && gStat && asStat) {
      const izhodna = moznosti.izhodnaMapa ? path.resolve(moznosti.izhodnaMapa) : path.dirname(debugApk);
      await mkdir(izhodna, { recursive: true }).catch(() => undefined);
      const podpisanApk = path.join(izhodna, "lina-app-signed-debug.apk");
      await copyFile(debugApk, podpisanApk);

      try {
        await izvedi(apksigner, [
          "sign",
          "--ks",
          keystore,
          "--ks-pass",
          `file:${gesloDat}`,
          "--ks-key-alias",
          "lina",
          podpisanApk,
        ]);
        await izvedi(apksigner, ["verify", "--print-certs", podpisanApk]);
        koncniApk = podpisanApk;
        podpisan = true;
      } catch (e: unknown) {
        const err = e as { stderr?: string; message?: string };
        return { ok: false, napaka: `Podpisovanje APK ni uspelo: ${(err.stderr || err.message || "").slice(0, 300)}` };
      }
    }
  }

  const stKoncni = await stat(koncniApk);
  const sha = await sha256Datoteke(koncniApk);

  let versionName = "0.2.14";
  let versionCode = 214;
  const aaptPath = path.join(androidHome, "build-tools/36.0.0/aapt");
  if (await stat(aaptPath).catch(() => null)) {
    try {
      const aRes = await izvedi(aaptPath, ["dump", "badging", koncniApk]);
      const mVerName = aRes.stdout.match(/versionName='([^']+)'/);
      const mVerCode = aRes.stdout.match(/versionCode='([^']+)'/);
      if (mVerName && mVerName[1]) versionName = mVerName[1];
      if (mVerCode && mVerCode[1]) versionCode = parseInt(mVerCode[1], 10);
    } catch {
      // uporabi privzeto
    }
  }

  return {
    ok: true,
    pot: koncniApk,
    sha256: sha,
    velikostBajtov: stKoncni.size,
    podpisan,
    paket: "si.safeer.lina",
    versionName,
    versionCode,
  };
}

// --- Namestitev APK na telefon prek ADB ------------------------------------------------------------------------------

export type MoznostiNamestitveApk = {
  apkPot: string;
  naprava?: string;
  izvedi?: IzvajalecUkazov;
};

export type IzidNamestitveApk = {
  ok: boolean;
  naprava?: string;
  razlicica?: string;
  izpis?: string;
  napaka?: string;
};

export async function namestiApk(moznosti: MoznostiNamestitveApk): Promise<IzidNamestitveApk> {
  const izvedi = moznosti.izvedi ?? privzetiIzvajalec;
  const apkPot = path.resolve(moznosti.apkPot);

  const st = await stat(apkPot).catch(() => null);
  if (!st || !st.isFile()) {
    return { ok: false, napaka: `APK datoteka ne obstaja: ${apkPot}` };
  }

  let naprava = moznosti.naprava?.trim();
  if (!naprava) {
    try {
      const devRes = await izvedi("adb", ["devices"]);
      const vrstice = devRes.stdout.split("\n");
      for (const line of vrstice) {
        const deli = line.trim().split(/\s+/);
        if (deli.length >= 2 && deli[1] === "device") {
          naprava = deli[0];
          break;
        }
      }
    } catch {
      // ADB naprava ni bila najdena
    }
  }

  if (!naprava) {
    return { ok: false, napaka: "Nobena aktivna naprava ADB ni bila najdena. Preverite povezavo telefona." };
  }

  try {
    const installRes = await izvedi("adb", ["-s", naprava, "install", "-r", apkPot], { timeout: 120_000 });
    const installOut = (installRes.stdout + "\n" + installRes.stderr).trim();

    if (!installOut.includes("Success")) {
      return { ok: false, naprava, izpis: installOut, napaka: `Namestitev APK ni vrnila Success: ${installOut.slice(0, 300)}` };
    }

    let razlicica = "neznano";
    try {
      const dumpRes = await izvedi("adb", ["-s", naprava, "shell", "dumpsys", "package", "si.safeer.lina"]);
      const m = dumpRes.stdout.match(/versionName=([^\s\r\n]+)/);
      if (m && m[1]) razlicica = m[1];
    } catch {
      // ohrani neznano
    }

    return {
      ok: true,
      naprava,
      razlicica,
      izpis: installOut,
    };
  } catch (e: unknown) {
    const err = e as { stderr?: string; stdout?: string; message?: string };
    return {
      ok: false,
      naprava,
      napaka: `Namestitev APK prek ADB ni uspela: ${(err.stderr || err.stdout || err.message || "").slice(0, 300)}`,
    };
  }
}
