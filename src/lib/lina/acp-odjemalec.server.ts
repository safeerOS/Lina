/**
 * Zagon agenta ACP (cisti del in pravila: acp-odjemalec.ts). Klice ga samo zazeniZapis (claude-naloge.server.ts) z ukazom, ki je ze ovit v
 * peskovnik. Vprasanja gredo po isti poti kot pri Claude Code v Lini (zastaviVprasanjeVLini: Racunalnik, obvestilo, telefon, geslo za »dovoli«,
 * rok = zavrnitev, dnevnik odlocitev). Proces je prijavljen med Linine agente, zato ga »Ustavi vse« in izhod Line ustavita.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import { odjemalecAcp, type IzidAcp } from "./acp-odjemalec.ts";
import { ownerExists } from "./auth.server.ts";
import { NAJVEC_TEKA_MS, ocistiIzpis } from "./grok-ozadje.ts";
import { koncajTekVLini, odpriTekVLini, prijaviAgenta, vrsticaTekaVLini, zastaviVprasanjeVLini } from "./vprasanja-agentov.server.ts";
import { NAJVEC_VRSTICA_ACP } from "./zed-acp.ts";

/** Od prijaznega signala do SIGKILL (peskovnik umre z vsemi otroki). */
const ROK_USTAVITVE_MS = 2000;

const teki = new Map<string, () => void>();
const kljuc = (root: string, naloga: string) => `${path.resolve(root)}\u0000${naloga}`;

export const teceAcp = (root: string, naloga: string): boolean => teki.has(kljuc(root, naloga));

/** Lastnik je nalogo preklical. Vrne, ali je tek obstajal. */
export function ustaviAcp(root: string, naloga: string): boolean {
  const u = teki.get(kljuc(root, naloga));
  u?.();
  return u !== undefined;
}

export type MoznostiAcp = { ime: string; model?: string | null; najvecMs?: number; rokVprasanjaMs?: number; obKoncu?: (i: IzidAcp) => void | Promise<void>; zapri?: () => void };

/** OpenCode po vsakem zapisu poskusi se fs/write_text_file, ki ga Lina ne podpira; sled klicev lastniku nic ne pove. */
export const SLED_NAPAKE = /^\s+(?:at .+:\d+:\d+\)?|code: -?\d+,?|data: undefined,?)$/;

export async function zazeniAcp(root0: string, naloga: string, ukaz: readonly string[], cwd: string, okolje: NodeJS.ProcessEnv, poziv: string, m: MoznostiAcp): Promise<number> {
  const root = path.resolve(root0);
  const vrstica = (v: string) => vrsticaTekaVLini(root, naloga, v);
  const odAgenta = (v: string) => {
    const c = ocistiIzpis(v).besedilo;
    if (c) vrstica(`${m.ime}: ${c}`);
  };
  let otrok: ChildProcessWithoutNullStreams;
  try {
    odpriTekVLini(root, naloga, cwd, await ownerExists(root));
    otrok = spawn(ukaz[0]!, ukaz.slice(1), { cwd, env: okolje, detached: true, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, shell: false });
    await new Promise<void>((r, z) => {
      otrok.once("spawn", () => r());
      otrok.once("error", z);
    });
  } catch (e) {
    koncajTekVLini(root, naloga, false);
    m.zapri?.();
    throw e;
  }
  prijaviAgenta(otrok);
  const pid = otrok.pid as number;
  let izid: IzidAcp | null = null;
  let kill: ReturnType<typeof setTimeout> | undefined;
  const signal = (s: NodeJS.Signals) => {
    try {
      process.kill(-pid, s);
    } catch {
      /* skupine ni vec */
    }
  };
  const ustavi = (i: IzidAcp) => {
    izid ??= i;
    odjemalec.preklici();
    signal("SIGTERM");
    kill ??= setTimeout(() => signal("SIGKILL"), ROK_USTAVITVE_MS);
  };
  const odjemalec = odjemalecAcp({
    poslji: (s) => {
      if (otrok.stdin.writable) otrok.stdin.write(JSON.stringify(s) + "\n");
    },
    vprasaj: async (orodje, vnos) => (await zastaviVprasanjeVLini(root, naloga, orodje, vnos, m.rokVprasanjaMs).odgovor).dovoli,
    vrstica: odAgenta,
    model: m.model,
    krsitev: (razlog) => {
      vrstica(`Lina je ustavila agenta: ${ocistiIzpis(razlog).besedilo}`);
      ustavi({ uspeh: false, razlog });
    },
  });
  otrok.stdin.on("error", () => undefined);
  teki.set(kljuc(root, naloga), () => {
    vrstica(`Lastnik je nalogo preklical: Lina ustavi agenta ${m.ime}.`);
    ustavi({ uspeh: false, razlog: "preklicano" });
  });
  const rok = setTimeout(() => ustavi({ uspeh: false, razlog: "najdaljsi cas teka je potekel" }), m.najvecMs ?? NAJVEC_TEKA_MS);
  rok.unref();

  let ostanek = "";
  otrok.stdout.setEncoding("utf8");
  otrok.stdout.on("data", (d: string) => {
    ostanek += d;
    let i: number;
    while ((i = ostanek.indexOf("\n")) >= 0) {
      const v = ostanek.slice(0, i);
      ostanek = ostanek.slice(i + 1);
      odjemalec.sprejmi(v);
    }
    // predolge vrstice Lina ne more prebrati, v njej pa je lahko dogodek: brez nadzora agent ne dela naprej
    if (ostanek.length > NAJVEC_VRSTICA_ACP) {
      ostanek = "";
      ustavi({ uspeh: false, razlog: "agent je poslal predolgo sporocilo" });
    }
  });
  let napake = "";
  otrok.stderr.setEncoding("utf8");
  otrok.stderr.on("data", (d: string) => {
    napake += d;
    const deli = napake.split("\n");
    napake = (deli.pop() ?? "").slice(-2000);
    for (const v of deli) if (v.trim() && !SLED_NAPAKE.test(v)) odAgenta(v);
  });

  otrok.once("close", (koda, s) => {
    clearTimeout(kill);
    clearTimeout(rok);
    odjemalec.preklici();
    m.zapri?.();
    const i = izid ?? { uspeh: false, razlog: `agent se je koncal (koda ${koda ?? s})` };
    vrstica(`Konec: ${ocistiIzpis(i.razlog).besedilo}.`);
    koncajTekVLini(root, naloga, i.uspeh);
    // dokler izid ni zapisan, naloga tece: razporejevalnik sicer sprejme porocilo ustavljenega agenta
    void Promise.resolve(m.obKoncu?.(i)).catch(() => undefined).finally(() => teki.delete(kljuc(root, naloga)));
  });
  void odjemalec.teci(cwd, poziv).then((i) => {
    izid ??= i;
    // agent po odgovoru caka na naslednji poziv: naloga je ena, zato ga Lina zapre
    if (otrok.exitCode === null && otrok.signalCode === null) ustavi(i);
  });
  return pid;
}
