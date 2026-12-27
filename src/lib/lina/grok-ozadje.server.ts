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
import net from "node:net";
import { lookup } from "node:dns/promises";
import { homedir, networkInterfaces } from "node:os";
import path from "node:path";
import { ownerExists } from "./auth.server.ts";
import { jeZasebniIp } from "./splet.ts";
import {
  NAJVEC_BAJTOV_DNEVNIKA,
  NAJVEC_BAJTOV_GLAVE,
  NAJVEC_OBDELANIH_VRSTIC,
  VTICNICA_POSREDNIKA,
  ciljPosrednika,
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
  /** Povezava posrednika do gostitelja s seznama (preizkusi: lokalni streznik namesto xAI). */
  povezi?: Povezi;
  /** Klic ob koncu (preizkusi); izid je ze zapisan. */
  obKoncu?: (izid: IzidGroka) => void;
};

/** Pot dnevnika, izida in mape vticnice posrednika teka (id naloge izda koda). */
export function potiTeka(root: string, naloga: string): { dnevnik: string; izid: string; omrezje: string } {
  if (!/^[a-f0-9]{16}$/.test(naloga)) throw new Error("id naloge");
  const m = path.join(path.resolve(root), MAPA_OZADJA);
  return { dnevnik: path.join(m, `${naloga}.log`), izid: path.join(m, `${naloga}.izid.json`), omrezje: path.join(m, `${naloga}.omrezje`) };
}

const ROK_GLAVE_MS = 10_000;
export const NAJVEC_POVEZAV = 64;
export type Povezi = (gostitelj: string, vrata: number) => net.Socket;
/** Javni naslovi tega racunalnika; pri IPv6 celo domace omrezje (/64), ker je tam vsaka naprava javno naslovljena. */
export const domaciNaslov = (ip: string, vmesniki = networkInterfaces()): boolean =>
  Object.values(vmesniki).flat().some((v) => {
    if (!v) return false;
    if (v.family === "IPv4") return v.address === ip.replace(/^::ffff:/i, "");
    if (!net.isIPv6(ip)) return false;
    const omrezje = new net.BlockList();
    omrezje.addSubnet(v.address.replace(/%.*/, ""), 64, "ipv6");
    return omrezje.check(ip.replace(/%.*/, ""), "ipv6");
  });
type Razresi = (ime: string) => Promise<{ address: string; family: number }[]>;
/** Povezava na natanko tisti naslov, ki je bil preverjen: ime, ki kaze v domace omrezje ali na ta racunalnik, je zavrnjeno. */
export const poveziJavno = (razresi: Razresi = (ime) => lookup(ime, { all: true }), domac: (ip: string) => boolean = domaciNaslov): Povezi => (gostitelj, vrata) =>
  net.connect({
    host: gostitelj, port: vrata, autoSelectFamily: true,
    lookup: (ime, _o, vrni) => {
      razresi(ime).then((n) => (n.length && !n.some((x) => jeZasebniIp(x.address) || domac(x.address)) ? vrni(null, n) : vrni(new Error("naslov ni javen"), [])), (e: Error) => vrni(e, []));
    },
  });

/**
 * Naloga 70: posrednik CONNECT na vticnici Unix v NOVI mapi (0700; obstojeca = napaka). Peskovnik jo veze samo za branje
 * (MAPA_OMREZJA_V_PESKOVNIKU); vse, kar ni ciljPosrednika (gostitelj s seznama, vrata 443), dobi 403. Glava najvec NAJVEC_BAJTOV_GLAVE in
 * ROK_GLAVE_MS; bajti za glavo (zacetek TLS) gredo naprej. Napaka poslusanja = izjema (zagon Groka se ne zgodi, nikoli omrezje gostitelja).
 */
export async function zazeniPosrednikGroka(mapa: string, povezi: Povezi = (g, v) => net.connect(v, g), najdiCilj = ciljPosrednika): Promise<{ vticnica: string; zapri: () => void }> {
  const vticnica = path.join(mapa, VTICNICA_POSREDNIKA);
  // sun_path ima 108 bajtov (z nicelnim znakom)
  if (Buffer.byteLength(vticnica) > 107) throw new Error("pot vticnice posrednika je predolga");
  await mkdir(mapa, { mode: 0o700 });
  const odprte = new Set<net.Socket>();
  const streznik = net.createServer((c) => {
    odprte.add(c);
    c.on("close", () => odprte.delete(c));
    c.on("error", () => c.destroy());
    c.setTimeout(ROK_GLAVE_MS, () => c.destroy());
    let glava = Buffer.alloc(0);
    const beri = (d: Buffer) => {
      glava = Buffer.concat([glava, d]);
      const konec = glava.indexOf("\r\n\r\n");
      if (konec < 0) {
        if (glava.length > NAJVEC_BAJTOV_GLAVE) c.end("HTTP/1.1 431 Request Header Fields Too Large\r\n\r\n");
        return;
      }
      c.off("data", beri);
      c.pause();
      const cilj = konec <= NAJVEC_BAJTOV_GLAVE ? najdiCilj(glava.subarray(0, konec).toString("latin1")) : null;
      if (!cilj) return void c.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      const ostanek = glava.subarray(konec + 4);
      const t = povezi(cilj.gostitelj, cilj.vrata);
      odprte.add(t);
      t.on("close", () => odprte.delete(t));
      t.on("error", () => c.destroy());
      c.on("close", () => t.destroy());
      t.once("connect", () => {
        c.setTimeout(0);
        c.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (ostanek.length) t.write(ostanek);
        c.pipe(t);
        t.pipe(c);
        c.resume();
      });
    };
    c.on("data", beri);
  });
  // slepi pregled 70 #3: najvec NAJVEC_POVEZAV hkrati (deskriptorji Line); napaka po zagonu (EMFILE) ne podre Line
  streznik.maxConnections = NAJVEC_POVEZAV;
  await new Promise<void>((r, z) => {
    streznik.once("error", z);
    streznik.listen(vticnica, () => {
      streznik.off("error", z);
      streznik.on("error", () => undefined);
      r();
    });
  });
  return {
    vticnica,
    zapri: () => {
      streznik.close();
      for (const s of odprte) s.destroy();
    },
  };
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
 * Zazene ukaz (ukaz[0] = bwrap, ki ovije posredovalnik in grok) in vrne PID vodje skupine; prej posrednik omrezja (zazeniPosrednikGroka). Napaka zagona = izjema (zazeniZapis: stanje »napaka«).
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
  // naloga 70: posrednik PRED zagonom (peskovnik veze njegovo mapo); brez njega ni zagona
  const posrednik = await zazeniPosrednikGroka(poti.omrezje, m.povezi);
  const dnevnik = await open(poti.dnevnik, "wx", 0o600).catch((e) => {
    posrednik.zapri();
    throw e;
  });
  const dom = m.dom ?? homedir();
  const vrstice: string[] = [];
  let bajtov = 0;
  let zacetek = Date.now();
  let zadnjiIzpis = zacetek;
  let javljen = false;
  let cas = false;
  let obdelanih = 0;

  let otrok: ReturnType<typeof spawn>;
  // slepi pregled 70 #3: tudi izjema pred zagonom (ownerExists, odpriTekVLini, sinhroni spawn) zapre posrednik
  try {
    odpriTekVLini(root, naloga, cwd, await ownerExists(root));
    otrok = spawn(ukaz[0]!, ukaz.slice(1), { cwd, env: okolje, detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, shell: false });
    await new Promise<void>((r, z) => {
      otrok.once("spawn", () => r());
      otrok.once("error", z);
    });
  } catch (e) {
    posrednik.zapri();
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
    posrednik.zapri();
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
