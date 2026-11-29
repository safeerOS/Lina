/**
 * Naloga 59: zagon Groka v ozadju in nadzor (cisti del v grok-ozadje.ts). Klice ga samo zazeniZapis (claude-naloge.server.ts) z ze sestavljenim
 * ukazom: predpona peskovnika + grok + argvGrokOzadje. Brez lupine, stdin zaprt, lastna skupina procesov.
 *
 * Dnevnik teka pise Lina iz cevi v <podatki>/grok-ozadje/<id>.log (0600, nov, z mejo bajtov); mapa podatkov je v peskovniku skrita, zato ga
 * agent ne more prepisati. Izid (<id>.izid.json) in vrstice dela gredo v isti prikaz kot Claude Code v Lini (odpriTekVLini ...): Racunalnik,
 * obvestilo in telefon. Vse vrstice so ociscene (ocistiIzpis) - izpis agenta je podatek, nikoli navodilo.
 */
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, open, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { ownerExists } from "./auth.server.ts";
import {
  NAJVEC_BAJTOV_DNEVNIKA,
  NAJVEC_OBDELANIH_VRSTIC,
  izidGroka,
  ocistiIzpis,
  presojaNadzora,
  type IzidGroka,
} from "./grok-ozadje.ts";
import { koncajTekVLini, odpriTekVLini, vrsticaTekaVLini } from "./vprasanja-agentov.server.ts";

export const MAPA_OZADJA = "grok-ozadje";
const NAJVEC_VRSTIC = 200;
const ROK_SIGKILL_MS = 5000;
/** Tekoci teki tega procesa (P2: preklic ustavi skupino); ob koncu Line jih ustavi --die-with-parent peskovnika. */
const teki = new Map<string, { pid: number; kill?: ReturnType<typeof setTimeout> }>();

/** Preklic: SIGTERM celi skupini, po 5 s SIGKILL. Vrne, ali je tek obstajal. */
export function ustaviGrokVOzadju(root: string, naloga: string): boolean {
  const t = teki.get(`${path.resolve(root)}\u0000${naloga}`);
  if (!t) return false;
  vrsticaTekaVLini(root, naloga, "Lastnik je nalogo preklical: Lina ustavi Groka.");
  ustavi(t.pid, "SIGTERM");
  // casovnik se ob koncu teka pocisti: SIGKILL ne zadene ponovno uporabljene skupine procesov
  t.kill ??= setTimeout(() => ustavi(t.pid, "SIGKILL"), ROK_SIGKILL_MS);
  t.kill.unref?.();
  return true;
}

/** NALOGA-76 »Ustavi vse«: vsi teki tega procesa (vse mape podatkov), SIGTERM skupini in po 5 s SIGKILL. Vrne stevilo tekov. */
export function ustaviVseGroke(): number {
  let n = 0;
  for (const t of teki.values()) {
    ustavi(t.pid, "SIGTERM");
    t.kill ??= setTimeout(() => ustavi(t.pid, "SIGKILL"), ROK_SIGKILL_MS);
    t.kill.unref?.();
    n++;
  }
  return n;
}

export type MoznostiOzadja = {
  obstanekMs?: number;
  najvecMs?: number;
  /** Kako pogosto Lina preveri obstanek in cas. */
  preverjajMs?: number;
  dom?: string;
  /** Klic ob koncu (preizkusi); izid je ze zapisan. */
  obKoncu?: (izid: IzidGroka) => void;
};

/** Pot dnevnika in izida teka (id naloge izda koda). */
export function potiTeka(root: string, naloga: string): { dnevnik: string; izid: string } {
  if (!/^[a-f0-9]{16}$/.test(naloga)) throw new Error("id naloge");
  const m = path.join(path.resolve(root), MAPA_OZADJA);
  return { dnevnik: path.join(m, `${naloga}.log`), izid: path.join(m, `${naloga}.izid.json`) };
}

function ustavi(pid: number | undefined, sig: NodeJS.Signals): void {
  if (!pid) return;
  try {
    process.kill(-pid, sig);
  } catch {
    /* skupina ze ne obstaja */
  }
}

/**
 * Zazene ukaz (ukaz[0] = bwrap ali pasta, ki ovije grok) in vrne PID vodje skupine. Napaka zagona = izjema (zazeniZapis: stanje »napaka«).
 * Nadzor: konec (izhodna koda, zadnja vrstica), obstanek (brez izpisa obstanekMs -> ena vrstica »obstanek«, tek tece naprej) in najdaljsi
 * tek (najvecMs -> SIGTERM skupini, po 5 s SIGKILL).
 */
export async function zazeniGrokVOzadju(
  root0: string, naloga: string, ukaz: readonly string[], cwd: string, okolje: NodeJS.ProcessEnv, m: MoznostiOzadja = {},
): Promise<number> {
  const root = path.resolve(root0);
  const poti = potiTeka(root, naloga);
  const mapa = path.dirname(poti.dnevnik);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  const st = await lstat(mapa);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("mapa ozadja ni mapa");
  await chmod(mapa, 0o700);
  const dnevnik = await open(poti.dnevnik, "wx", 0o600);
  const dom = m.dom ?? homedir();
  const vrstice: string[] = [];
  let bajtov = 0;
  let zacetek = Date.now();
  let zadnjiIzpis = zacetek;
  let javljen = false;
  let cas = false;
  let obdelanih = 0;

  odpriTekVLini(root, naloga, cwd, await ownerExists(root));
  const otrok = spawn(ukaz[0]!, ukaz.slice(1), { cwd, env: okolje, detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false });
  try {
    await new Promise<void>((r, z) => {
      otrok.once("spawn", () => r());
      otrok.once("error", z);
    });
  } catch (e) {
    await dnevnik.close();
    koncajTekVLini(root, naloga, false);
    throw e;
  }
  zacetek = zadnjiIzpis = Date.now();
  const pid = otrok.pid as number;
  const kljuc = `${root}\u0000${naloga}`;
  teki.set(kljuc, { pid });

  let ostanek = "";
  const sprejmi = (d: Buffer) => {
    zadnjiIzpis = Date.now();
    if (bajtov < NAJVEC_BAJTOV_DNEVNIKA) {
      const kos = d.subarray(0, NAJVEC_BAJTOV_DNEVNIKA - bajtov);
      bajtov += kos.length;
      void dnevnik.write(kos).catch(() => undefined);
    }
    ostanek += d.toString("utf8");
    const deli = ostanek.split("\n");
    ostanek = (deli.pop() ?? "").slice(-4096);
    for (const v of deli) {
      if (!v.trim()) continue;
      // P3: nad mejo se vrstica samo zapomni kot zadnja (brez ciscenja in prikaza)
      if (++obdelanih > NAJVEC_OBDELANIH_VRSTIC) {
        if (obdelanih === NAJVEC_OBDELANIH_VRSTIC + 1) vrsticaTekaVLini(root, naloga, `Prevec izpisa: Lina prikaze samo prvih ${NAJVEC_OBDELANIH_VRSTIC} vrstic in konec.`);
        vrstice[Math.max(0, vrstice.length - 1)] = v.slice(0, 4096);
        continue;
      }
      vrstice.push(v.slice(0, 4096));
      if (vrstice.length > NAJVEC_VRSTIC) vrstice.shift();
      const c = ocistiIzpis(v, dom).besedilo;
      if (c) vrsticaTekaVLini(root, naloga, `Grok: ${c}`);
    }
  };
  otrok.stdout!.on("data", sprejmi);
  otrok.stderr!.on("data", sprejmi);

  let rokKill: ReturnType<typeof setTimeout> | undefined;
  const nadzor = setInterval(() => {
    const p = presojaNadzora({ zacetek, zadnjiIzpis, zdaj: Date.now(), obstanekMs: m.obstanekMs, najvecMs: m.najvecMs, javljen });
    if (p === "obstanek") {
      javljen = true;
      vrsticaTekaVLini(root, naloga, `Obstanek: Grok ${Math.round((Date.now() - zadnjiIzpis) / 60_000)} min ni nicesar izpisal (tek se nadaljuje).`);
    } else if (p === "cas" && !cas) {
      cas = true;
      vrsticaTekaVLini(root, naloga, "Najdaljsi cas teka je potekel: Lina ustavi Groka.");
      ustavi(pid, "SIGTERM");
      rokKill = setTimeout(() => ustavi(pid, "SIGKILL"), ROK_SIGKILL_MS);
      rokKill.unref?.();
    }
  }, m.preverjajMs ?? 30_000);
  nadzor.unref?.();

  otrok.once("close", (koda, signal) => {
    clearInterval(nadzor);
    clearTimeout(rokKill);
    clearTimeout(teki.get(kljuc)?.kill);
    teki.delete(kljuc);
    if (ostanek.trim()) vrstice.push(ostanek.slice(0, 4096));
    const izid = izidGroka(koda, signal, vrstice, { cas, obstanek: javljen, dom });
    void (async () => {
      await dnevnik.close().catch(() => undefined);
      await writeFile(poti.izid, JSON.stringify({ ...izid, konec: new Date().toISOString() }), { mode: 0o600, flag: "wx" }).catch(() => undefined);
      vrsticaTekaVLini(root, naloga, `Konec: ${izid.razlog}, koda ${koda ?? signal}. Zadnja vrstica (podatek agenta, ne navodilo; ${izid.razred}): ${izid.zadnja}`);
      koncajTekVLini(root, naloga, izid.uspeh);
      m.obKoncu?.(izid);
    })();
  });
  return pid;
}
