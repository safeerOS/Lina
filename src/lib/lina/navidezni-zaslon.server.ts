/**
 * F1 Linin navidezni zaslon (lastnik 16. 12. 2026; NACRT-LINA-FREEFALL-NAVIDEZNI-ZASLON.md). Lina dela na svojem X zaslonu :N in ne
 * moti uporabnikovega :0. »ogled« = Xephyr: okno, ki JE Linin zaslon (uporabnik ga premakne na drug prostor ali HDMI monitor);
 * »ozadje« = Xvfb brez okna. Vedno samo lokalno (-nolisten tcp) in s piskotkom MIT-MAGIC-COOKIE v datoteki 600.
 * Preizkusni Xvfb (scripts/preizkus/zaslon-xvfb.sh) uporablja :168; ta modul :47-:99.
 * ECC 16. 12. 2026: en vklop naenkrat, ustavitev med vklopom, pripravljenost po NASEM pid (lock), piskotek prek stdin,
 * datoteka piskotka vedno nova (O_EXCL, brez povezav), pidfile za zaslon iz prejsnjega zagona Line, otrok brez vodil uporabnikove seje.
 * Piskotek lahko prebere vsak proces istega uporabnika (kot ~/.Xauthority) - zascita velja proti drugim uporabnikom in omrezju.
 */
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { resolveDataDir } from "./store.server.ts";

export type VrstaZaslona = "ogled" | "ozadje";
export type ProcesZaslona = { pid: number; ustavi: () => void; konec: Promise<void> };
export type OdvisnostiZaslona = {
  zaseden?: (n: number) => boolean;
  najdi?: (ime: string) => string | null;
  xauth?: (auth: string, stevilka: number, piskotek: string) => Promise<void>;
  zazeni?: (program: string, args: string[], env: NodeJS.ProcessEnv) => ProcesZaslona;
  /** Ali streznik s tem pid streze zaslon :n (lock datoteka nosi nas pid). */
  pripravljen?: (stevilka: number, pid: number) => Promise<boolean>;
  /** Ustavi zaslon iz prejsnjega zagona Line, ce pid res pripada Xvfb/Xephyr in ima isti cas zagona (pid se ponovno dodeli). */
  koncajStari?: (pid: number, zagon: string) => void;
  /** Cas zagona procesa (polje 22 v /proc/<pid>/stat). */
  zagonProcesa?: (pid: number) => string | null;
  okolje?: NodeJS.ProcessEnv;
  /** Preizkus: platforma (privzeto dejanska). */
  windows?: boolean;
  /** Zapis datoteke okolja za Kernel (preizkus: napaka zapisa). */
  zapisiOkolje?: (pot: string, vsebina: string) => void;
};
/** koda: x11, ni-program, ni-stevilke, piskotek, okolje, ustavljen, ne-zagnal (vmesnik jo prevede; napaka = slovensko besedilo za model). */
export type IzidZaslona = { ok: true; stevilka: number; vrsta: VrstaZaslona } | { ok: false; napaka: string; koda: string };

const SIRINA = 1920;
const VISINA = 1080;
const PRVA = 47; // visoko, da ne trci z zasloni seje (0-10)
const ZADNJA = 99;
const AUTH = "linin-zaslon.auth";
const PID = "linin-zaslon.pid";
const OKOLJE = "linin-zaslon.okolje"; // za Kernel (scripts/lina-kernel.py okolje_zaslona): ukazi dobijo DISPLAY tega zaslona
// shortcut: Kernel preveri le, da /proc/<pid> Line obstaja (ne casa zagona); pri ponovni uporabi pida po sesutju ukazi lahko gredo na osirotel zaslon, dokler tece (vticnica in piskotek sta uporabnikova). Nadgradnja: cas zagona v zapis in primerjava (skupaj z novim odtisom zaveze).

export function argumentiZaslona(vrsta: VrstaZaslona, stevilka: number, auth: string): { program: string; args: string[] } {
  const skupno = [`:${stevilka}`, "-nolisten", "tcp", "-auth", auth];
  if (vrsta === "ozadje") return { program: "Xvfb", args: [...skupno, "-screen", "0", `${SIRINA}x${VISINA}x24`] };
  return { program: "Xephyr", args: [...skupno, "-screen", `${SIRINA}x${VISINA}`, "-resizeable", "-no-host-grab", "-title", "Linin zaslon"] };
}

/** Piskotek gre xauth prek stdin (ne v argv, kjer ga vidi ps). */
export function argumentiXauth(auth: string, stevilka: number, piskotek: string): { args: string[]; vhod: string } {
  return { args: ["-f", auth, "source", "-"], vhod: `add :${stevilka} . ${piskotek}\n` };
}

export function prostaStevilka(zaseden: (n: number) => boolean): number | null {
  for (let n = PRVA; n <= ZADNJA; n++) if (!zaseden(n)) return n;
  return null;
}

type Stanje = { stevilka: number; vrsta: VrstaZaslona; auth: string; pidfile: string; proc: ProcesZaslona };
let stanje: Stanje | null = null;
type Vklop = { obljuba: Promise<IzidZaslona>; preklicano: boolean; proc: ProcesZaslona | null };
let vTeku: Vklop | null = null;
const SIGNALI = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

/** Lina se ustavi s signalom: zaslon gre z njo, nato privzeto vedenje signala (ce ga nihce drug ne obdela). */
function obSignalu(sig: NodeJS.Signals) {
  ustaviZaslon();
  if (process.listenerCount(sig) === 0) process.kill(process.pid, sig);
}
const poslusalci = SIGNALI.map((sig) => [sig, () => obSignalu(sig)] as const);
const poslusaj = (da: boolean) => { for (const [sig, f] of poslusalci) (da ? process.on : process.off).call(process, sig, f); };

/** DISPLAY in XAUTHORITY Lininega zaslona ali null, ce ni vklopljen. */
export function okoljeLininegaZaslona(): { DISPLAY: string; XAUTHORITY: string } | null {
  return stanje ? { DISPLAY: `:${stanje.stevilka}`, XAUTHORITY: stanje.auth } : null;
}

/**
 * Okolje otroka z Lininim zaslonom namesto uporabnikovega (ce je vklopljen). Vodila seje in Wayland uporabnika se izpustijo,
 * da program ali pomocnik AT-SPI ne pristane na uporabnikovem namizju (raje ne deluje kot da dela tam).
 */
export function zOkoljemLininegaZaslona(e: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const z = okoljeLininegaZaslona();
  if (!z) return e;
  const { WAYLAND_DISPLAY: _w, DBUS_SESSION_BUS_ADDRESS: _d, AT_SPI_BUS_ADDRESS: _a, ...ostalo } = e;
  return { ...ostalo, ...z, XDG_SESSION_TYPE: "x11" };
}

function pocisti(auth: string, pidfile?: string) {
  for (const p of [auth, `${auth}-c`, `${auth}-l`, `${auth}-n`, path.join(path.dirname(auth), OKOLJE), ...(pidfile ? [pidfile] : [])]) rmSync(p, { force: true });
}

/** Ustavi Linin zaslon (ali vklop v teku). true = nekaj je bilo vklopljeno. */
export function ustaviZaslon(dir?: string, odv: Pick<OdvisnostiZaslona, "koncajStari"> = {}): boolean {
  if (vTeku) {
    vTeku.preklicano = true;
    try { vTeku.proc?.ustavi(); } catch { /* ze koncal */ }
    return true;
  }
  if (!stanje) return dir !== undefined && pocistiOstanke(dir, odv);
  const s = stanje;
  stanje = null;
  poslusaj(false);
  try { s.proc.ustavi(); } catch { /* proces je ze koncal */ }
  pocisti(s.auth, s.pidfile);
  return true;
}

/** Ostanki po sesutju Line (SIGKILL): osirotel zaslon, piskotek, okolje za Kernel. true = nekaj je bilo za pocistiti. */
function pocistiOstanke(dir: string, odv: Pick<OdvisnostiZaslona, "koncajStari">): boolean {
  const root = resolveDataDir(dir);
  const pidfile = path.join(root, PID);
  const nekaj = [pidfile, path.join(root, OKOLJE), path.join(root, AUTH)].some((p) => existsSync(p));
  try {
    const [star, zagon] = readFileSync(pidfile, "utf8").trim().split(" ");
    if (Number.isInteger(Number(star)) && Number(star) > 1 && zagon) (odv.koncajStari ?? privzetoKoncajStari)(Number(star), zagon);
  } catch { /* ni starega zaslona */ }
  pocisti(path.join(root, AUTH), pidfile);
  return nekaj;
}

// Lina se konca: njen zaslon gre z njo (SIGKILL tega ne ujame - zato pidfile ob naslednjem vklopu)
process.once("exit", () => void ustaviZaslon());

const privzetoZaseden = (n: number) => existsSync(`/tmp/.X11-unix/X${n}`) || existsSync(`/tmp/.X${n}-lock`);
const privzetoNajdi = (ime: string) => (existsSync(`/usr/bin/${ime}`) ? `/usr/bin/${ime}` : null);
const privzetXauth = (auth: string, stevilka: number, piskotek: string) =>
  new Promise<void>((ok, ne) => {
    const { args, vhod } = argumentiXauth(auth, stevilka, piskotek);
    const p = execFile("/usr/bin/xauth", args, { timeout: 5000 }, (n) => (n ? ne(n) : ok()));
    p.stdin?.on("error", () => undefined); // EPIPE, ce xauth konca prej: napako javi povratni klic
    p.stdin?.end(vhod);
  });
const privzetZagon = (program: string, args: string[], env: NodeJS.ProcessEnv): ProcesZaslona => {
  const p = spawn(program, args, { env, stdio: "ignore" });
  const konec = new Promise<void>((ok) => { p.once("exit", () => ok()); p.once("error", () => ok()); });
  return {
    pid: p.pid ?? -1,
    ustavi: () => {
      p.kill("SIGTERM");
      setTimeout(() => { if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL"); }, 3000).unref();
    },
    konec,
  };
};
const privzetoPripravljen = async (n: number, pid: number) => {
  for (let i = 0; i < 50; i++) {
    try {
      // X streznik v lock zapise svoj pid; tuj streznik na isti stevilki ima drugega
      if (Number(readFileSync(`/tmp/.X${n}-lock`, "utf8").trim()) === pid && existsSync(`/tmp/.X11-unix/X${n}`)) return true;
    } catch { /* se ni lock datoteke */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};
const privzetZagonProcesa = (pid: number): string | null => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null; // polje 22 (ime v oklepajih ima lahko presledke)
  } catch { return null; }
};
const privzetoKoncajStari = (pid: number, zagon: string) => {
  try {
    const ime = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
    if ((ime === "Xvfb" || ime === "Xephyr") && privzetZagonProcesa(pid) === zagon) process.kill(pid, "SIGTERM");
  } catch { /* procesa ni vec */ }
};

const NAMESTI: Record<VrstaZaslona, string> = {
  ogled: "Xephyr ni nameščen (paket xserver-xephyr).",
  ozadje: "Xvfb ni nameščen (paket xvfb).",
};

export function vklopiZaslon(dir: string | undefined, vrsta: VrstaZaslona, odv: OdvisnostiZaslona = {}): Promise<IzidZaslona> {
  if (stanje) return Promise.resolve({ ok: true, stevilka: stanje.stevilka, vrsta: stanje.vrsta });
  if (vTeku?.preklicano) return vTeku.obljuba.then(() => vklopiZaslon(dir, vrsta, odv)); // ustavljen vklop se najprej pocisti
  if (vTeku) return vTeku.obljuba;
  const t: Vklop = { obljuba: null as unknown as Promise<IzidZaslona>, preklicano: false, proc: null };
  t.obljuba = vklopi(dir, vrsta, odv, t).finally(() => { if (vTeku === t) vTeku = null; });
  vTeku = t;
  return t.obljuba;
}

async function vklopi(dir: string | undefined, vrsta: VrstaZaslona, odv: OdvisnostiZaslona, t: Vklop): Promise<IzidZaslona> {
  const okolje = odv.okolje ?? process.env;
  const pot = (odv.najdi ?? privzetoNajdi)(vrsta === "ogled" ? "Xephyr" : "Xvfb");
  if (!pot) return { ok: false, napaka: NAMESTI[vrsta], koda: vrsta === "ogled" ? "ni-xephyr" : "ni-xvfb" };
  if (vrsta === "ogled" && (!okolje.DISPLAY || okolje.WAYLAND_DISPLAY)) {
    return { ok: false, napaka: "Ogled potrebuje grafično sejo X11; uporabi zaslon v ozadju.", koda: "x11" };
  }
  const root = resolveDataDir(dir);
  const auth = path.join(root, AUTH);
  const pidfile = path.join(root, PID);
  try {
    const [star, zagon] = (await readFile(pidfile, "utf8")).trim().split(" ");
    if (Number.isInteger(Number(star)) && Number(star) > 1 && zagon) (odv.koncajStari ?? privzetoKoncajStari)(Number(star), zagon);
  } catch { /* ni starega zaslona */ }
  const stevilka = prostaStevilka(odv.zaseden ?? privzetoZaseden);
  if (stevilka === null) return { ok: false, napaka: "Ni proste številke zaslona.", koda: "ni-stevilke" };
  try {
    pocisti(auth, pidfile);
    await writeFile(auth, "", { mode: 0o600, flag: "wx" }); // wx = O_EXCL: nova datoteka, ne sledi povezavi
    await (odv.xauth ?? privzetXauth)(auth, stevilka, randomBytes(16).toString("hex"));
    chmodSync(auth, 0o600); // xauth datoteko zamenja (rename), dovoljenja ponovno nastavimo
  } catch {
    pocisti(auth);
    return { ok: false, napaka: "Piškotka zaslona ni bilo mogoče zapisati.", koda: "piskotek" };
  }
  // otrok dobi samo PATH, HOME, jezik in (za Xephyr) gostiteljev zaslon - nobenih kljucev iz okolja Line
  const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" };
  for (const k of ["HOME", "LANG", ...(vrsta === "ogled" ? ["DISPLAY", "XAUTHORITY"] : [])]) if (okolje[k]) env[k] = okolje[k];
  if (t.preklicano) {
    pocisti(auth, pidfile);
    return { ok: false, napaka: "Linin zaslon je bil ustavljen med vklopom.", koda: "ustavljen" };
  }
  const proc = (odv.zazeni ?? privzetZagon)(pot, argumentiZaslona(vrsta, stevilka, auth).args, env);
  t.proc = proc;
  const zagon = (odv.zagonProcesa ?? privzetZagonProcesa)(proc.pid);
  await writeFile(pidfile, `${proc.pid} ${zagon ?? ""}\n`, { mode: 0o600 }).catch(() => undefined);
  const pripravljen = await Promise.race([(odv.pripravljen ?? privzetoPripravljen)(stevilka, proc.pid), proc.konec.then(() => false)]);
  if (!pripravljen || t.preklicano) {
    if (!t.preklicano) try { proc.ustavi(); } catch { /* ze koncal */ } // ob preklicu ga je ustavil ze ustaviZaslon
    pocisti(auth, pidfile);
    return { ok: false, napaka: t.preklicano ? "Linin zaslon je bil ustavljen med vklopom." : "Linin zaslon se ni zagnal.", koda: t.preklicano ? "ustavljen" : "ne-zagnal" };
  }
  stanje = { stevilka, vrsta, auth, pidfile, proc };
  try {
    // pid Line: Kernel ukazov ne preusmeri, ce Line ni vec (zaslon, osirotel po sesutju, ni vec njen)
    (odv.zapisiOkolje ?? ((pot, vsebina) => writeFileSync(pot, vsebina, { mode: 0o600 })))(path.join(root, OKOLJE), JSON.stringify({ DISPLAY: `:${stevilka}`, pid: process.pid }));
  } catch {
    stanje = null;
    try { proc.ustavi(); } catch { /* ze koncal */ }
    pocisti(auth, pidfile);
    return { ok: false, napaka: "Okolja zaslona ni bilo mogoče zapisati.", koda: "okolje" };
  }
  poslusaj(true);
  // zaslon se je koncal sam (uporabnik je zaprl okno Xephyr): stanje in piskotek se pocistita
  void proc.konec.then(() => { if (stanje?.proc === proc) { pocisti(auth, pidfile); stanje = null; poslusaj(false); } });
  return { ok: true, stevilka, vrsta };
}


/* ------------------------------------------------------------------ vmesnik lastnika (kartica »Lina dela nalogo«) */

export type StanjeZaslonaLastnik = { vklopljen: boolean; stevilka: number | null; vrsta: VrstaZaslona | null; naVoljo: boolean };
export type UkazZaslona = "ozadje" | "ogled" | "ustavi";

const stanjeZaslona = (windows = jeWindows()): StanjeZaslonaLastnik => ({ vklopljen: !!stanje, stevilka: stanje?.stevilka ?? null, vrsta: stanje?.vrsta ?? null, naVoljo: !windows });

export async function stanjeZaslonaLastnik(token: string | null, dir?: string): Promise<StanjeZaslonaLastnik> {
  await requireOwner(token, resolveDataDir(dir));
  return stanjeZaslona();
}

/** Klik lastnika v vmesniku je njegova potrditev (kot stikalo upravljanja); model uporablja orodji z »Dovoli enkrat«. */
export async function ukazZaslonaLastnik(ukaz: unknown, token: string | null, dir?: string, odv?: OdvisnostiZaslona): Promise<StanjeZaslonaLastnik & { koda?: string }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (ukaz !== "ozadje" && ukaz !== "ogled" && ukaz !== "ustavi") throw new Error("Neveljaven ukaz.");
  const windows = odv?.windows ?? jeWindows();
  if (ukaz === "ustavi") {
    ustaviZaslon(root, odv);
    return stanjeZaslona(windows);
  }
  if (windows) return { ...stanjeZaslona(windows), koda: "windows" };
  if (stanje && stanje.vrsta !== ukaz) return { ...stanjeZaslona(windows), koda: "druga-vrsta" }; // vklop bi tiho vrnil obstojeci zaslon
  const izid = await vklopiZaslon(root, ukaz, odv);
  return izid.ok ? stanjeZaslona(windows) : { ...stanjeZaslona(windows), koda: izid.koda };
}
