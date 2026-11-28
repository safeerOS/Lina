/**
 * Lina-Kernel povezovalnik (server-side):
 * Komunikacija s Python modulom scripts/lina-kernel.py preko varnega lokalnega API-ja (127.0.0.1).
 * Avtentikacija z žetonom, izvajanje ukazov v terminalu, branje/pisanje datotek ter Safeer ADB ukazi.
 */

import { ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { resolveDataDir } from "./store.server.ts";

export const PRIVZETI_HOST = "127.0.0.1";
export const PRIVZETA_VRATA = 7447;
export const DATOTEKA_ZETONA = "lina-kernel.zeton";

export type KernelStanje = {
  uspeh: boolean;
  modul: string;
  razlicica: string;
  pid: number;
  ppid: number;
  cas: string;
  adb: { namescen: boolean; naprave: Array<{ serijska: string; stanje: string }> };
};

export type KernelUkazIzid = {
  uspeh: boolean;
  koda: number;
  stdout: string;
  stderr: string;
  trajanje_ms: number;
  potekel?: boolean;
};

export type KernelDatotekaIzid = {
  uspeh: boolean;
  pot?: string;
  velikost?: number;
  vsebina?: string;
  napaka?: string;
};

/** Prebere žeton iz datoteke ali okolja ali ustvari novega varnega 32-bajtnega. */
export function dobiKernelZeton(dir?: string): string {
  if (process.env.LINA_KERNEL_TOKEN) {
    return process.env.LINA_KERNEL_TOKEN.trim();
  }
  const root = resolveDataDir(dir);
  const potZetona = path.join(root, DATOTEKA_ZETONA);
  if (existsSync(potZetona)) {
    try {
      const vsebina = readFileSync(potZetona, "utf-8").trim();
      if (vsebina.length >= 16) return vsebina;
    } catch {
      // nadaljuj z novim žetonom
    }
  }
  const novZeton = randomBytes(32).toString("hex");
  try {
    writeFileSync(potZetona, novZeton, { encoding: "utf-8", mode: 0o600 });
  } catch {
    // tiho nadaljuj z začasnim
  }
  return novZeton;
}

let kernelProces: ChildProcess | null = null;

/** Zažene lina-kernel.py v ozadju, če še ne teče. */
export async function zagnanKernel(korenProjekta: string, dir?: string, vrata = PRIVZETA_VRATA, moznosti: { path?: string } = {}): Promise<boolean> {
  const stanje = await preveriKernelStanje(vrata, dir);
  if (stanje) return true;

  const skripta = path.join(korenProjekta, "scripts", "lina-kernel.py");
  if (!existsSync(skripta)) return false;

  const zeton = dobiKernelZeton(dir);
  // naloga 38: zeton prek okolja, ne v argv (/proc/<pid>/cmdline vidi vsak lokalni proces)
  kernelProces = spawn("python3", [skripta, "--host", PRIVZETI_HOST, "--port", String(vrata)], {
    detached: false,
    stdio: "ignore",
    // moznosti.path: preizkus poda mapo z laznim adb (/api/stanje klice adb devices)
    env: { PATH: moznosti.path ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "", LINA_KERNEL_TOKEN: zeton },
  });
  kernelProces.on("error", () => undefined);

  // Počakaj do 3 sekunde na zagon
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const preverba = await preveriKernelStanje(vrata, dir);
    if (preverba) return true;
  }
  return false;
}

/** Preveri dosegljivost in stanje Lina-Kernel strežnika. */
export async function preveriKernelStanje(vrata = PRIVZETA_VRATA, dir?: string): Promise<KernelStanje | null> {
  const zeton = dobiKernelZeton(dir);
  try {
    const odziv = await fetch(`http://${PRIVZETI_HOST}:${vrata}/api/stanje`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${zeton}`,
      },
      signal: AbortSignal.timeout(1500),
    });
    if (!odziv.ok) return null;
    return (await odziv.json()) as KernelStanje;
  } catch {
    return null;
  }
}

/** Izvede terminalski ukaz preko Lina-Kernel API strežnika. */
export async function izvediKernelUkaz(
  ukaz: string | string[],
  mapa?: string,
  rok_s = 60,
  okolje?: Record<string, string>,
  vrata = PRIVZETA_VRATA,
  dir?: string,
): Promise<KernelUkazIzid> {
  const zeton = dobiKernelZeton(dir);
  try {
    const odziv = await fetch(`http://${PRIVZETI_HOST}:${vrata}/api/terminal`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${zeton}`,
      },
      body: JSON.stringify({ ukaz, mapa, rok_s, okolje }),
      signal: AbortSignal.timeout((rok_s + 5) * 1000),
    });
    if (!odziv.ok) {
      const err = await odziv.text().catch(() => "");
      return { uspeh: false, koda: odziv.status, stdout: "", stderr: `Napaka strežnika (${odziv.status}): ${err}`, trajanje_ms: 0 };
    }
    return (await odziv.json()) as KernelUkazIzid;
  } catch (napaka) {
    return {
      uspeh: false,
      koda: -1,
      stdout: "",
      stderr: napaka instanceof Error ? napaka.message : String(napaka),
      trajanje_ms: 0,
    };
  }
}

/** Prebere vsebino datoteke preko Lina-Kernel API. */
export async function kernelPreberiDatoteko(
  pot: string,
  najvecBajtov = 1_000_000,
  vrata = PRIVZETA_VRATA,
  dir?: string,
): Promise<KernelDatotekaIzid> {
  const zeton = dobiKernelZeton(dir);
  try {
    const odziv = await fetch(`http://${PRIVZETI_HOST}:${vrata}/api/datoteke/preberi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${zeton}`,
      },
      body: JSON.stringify({ pot, najvec_bajtov: najvecBajtov }),
      signal: AbortSignal.timeout(5000),
    });
    return (await odziv.json()) as KernelDatotekaIzid;
  } catch (napaka) {
    return { uspeh: false, napaka: napaka instanceof Error ? napaka.message : String(napaka) };
  }
}

/** Atomarno zapiše vsebino v datoteko preko Lina-Kernel API. */
export async function kernelZapisiDatoteko(
  pot: string,
  vsebina: string,
  ustvariMape = true,
  vrata = PRIVZETA_VRATA,
  dir?: string,
): Promise<KernelDatotekaIzid> {
  const zeton = dobiKernelZeton(dir);
  try {
    const odziv = await fetch(`http://${PRIVZETI_HOST}:${vrata}/api/datoteke/zapisi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${zeton}`,
      },
      body: JSON.stringify({ pot, vsebina, ustvari_mape: ustvariMape }),
      signal: AbortSignal.timeout(10000),
    });
    return (await odziv.json()) as KernelDatotekaIzid;
  } catch (napaka) {
    return { uspeh: false, napaka: napaka instanceof Error ? napaka.message : String(napaka) };
  }
}

/** Izvede ADB ukaz preko Lina-Kernel API. */
export async function izvediKernelAdb(
  ukaz: string | string[],
  naprava?: string,
  vrata = PRIVZETA_VRATA,
  dir?: string,
): Promise<KernelUkazIzid> {
  const zeton = dobiKernelZeton(dir);
  try {
    const odziv = await fetch(`http://${PRIVZETI_HOST}:${vrata}/api/adb`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${zeton}`,
      },
      body: JSON.stringify({ ukaz, naprava }),
      signal: AbortSignal.timeout(65000),
    });
    if (!odziv.ok) {
      const err = await odziv.text().catch(() => "");
      return { uspeh: false, koda: odziv.status, stdout: "", stderr: `ADB napaka (${odziv.status}): ${err}`, trajanje_ms: 0 };
    }
    return (await odziv.json()) as KernelUkazIzid;
  } catch (napaka) {
    return {
      uspeh: false,
      koda: -1,
      stdout: "",
      stderr: napaka instanceof Error ? napaka.message : String(napaka),
      trajanje_ms: 0,
    };
  }
}

/** Zaustavi lokalno tekoči proces kernelProces, če obstaja. */
export function ustaviKernel(): void {
  if (kernelProces && !kernelProces.killed) {
    try {
      kernelProces.kill("SIGTERM");
    } catch {
      // ignoriraj
    }
    kernelProces = null;
  }
}
