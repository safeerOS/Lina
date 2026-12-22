/**
 * F1 Linin navidezni zaslon (lastnik 16. 12. 2026; NACRT-LINA-FREEFALL-NAVIDEZNI-ZASLON.md). Lina dela na svojem X zaslonu :N in ne
 * moti uporabnikovega :0. »ogled« = Xephyr: okno, ki JE Linin zaslon (uporabnik ga premakne na drug prostor ali HDMI monitor);
 * »ozadje« = Xvfb brez okna. Vedno samo lokalno (-nolisten tcp) in s piskotkom MIT-MAGIC-COOKIE v datoteki 600.
 * Preizkusni Xvfb (scripts/preizkus/zaslon-xvfb.sh) uporablja :168; ta modul :47-:99.
 * ECC 16. 12. 2026: en vklop naenkrat, ustavitev med vklopom, pripravljenost po NASEM pid (lock), piskotek prek stdin,
 * datoteka piskotka vedno nova (O_EXCL, brez povezav), pidfile za zaslon iz prejsnjega zagona Line, otrok brez vodil uporabnikove seje.
 * Piskotek lahko prebere vsak proces istega uporabnika (kot ~/.Xauthority) - zascita velja proti drugim uporabnikom in omrezju.
 */
import { odstraniKazalecZaslona, zapisiKazalecZaslona } from "./kazalec-zaslona.server.ts";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { jeWindows } from "./platforma.server.ts";
import { resolveDataDir, zamenjajDatoteko } from "./store.server.ts";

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
  koncajStari?: (pid: number, zagon: string, imena?: string[]) => void;
  /** Cas zagona procesa (polje 22 v /proc/<pid>/stat). */
  zagonProcesa?: (pid: number) => string | null;
  okolje?: NodeJS.ProcessEnv;
  /** Lastno vodilo seje (dbus) za AT-SPI na Lininem zaslonu; null = ni (zaslon deluje brez dostopnosti). */
  vodilo?: (root: string, env: NodeJS.ProcessEnv) => Promise<Vodilo | null>;
  /** Preizkus: platforma (privzeto dejanska). */
  windows?: boolean;
  /** Zapis datoteke okolja za Kernel (preizkus: napaka zapisa). */
  zapisiOkolje?: (pot: string, vsebina: string) => void;
};
/** koda: x11, ni-program, ni-stevilke, piskotek, okolje, ustavljen, ne-zagnal (vmesnik jo prevede; napaka = slovensko besedilo za model). */
/** Lastno vodilo seje Lininega zaslona: svoj XDG_RUNTIME_DIR pod mapo podatkov (nikoli pod /run/user: POROCILO-64). */
export type Vodilo = { naslov: string; run: string; pid: number; ustavi: () => void; /** Konec procesa vodila (nadzor: umrlo vodilo se ne daje vec ukazom). */ konec?: Promise<void> };
export type IzidZaslona = { ok: true; stevilka: number; vrsta: VrstaZaslona } | { ok: false; napaka: string; koda: string };

const SIRINA = 1920;
const VISINA = 1080;
const PRVA = 47; // visoko, da ne trci z zasloni seje (0-10)
const ZADNJA = 99;
const AUTH = "linin-zaslon.auth";
const PID = "linin-zaslon.pid";
const RUN = "linin-zaslon-run";
const DBUS = "linin-zaslon.dbus"; // pid in cas zagona vodila (osirotelo vodilo po sesutju)
const OKOLJE = "linin-zaslon.okolje"; // za Kernel (scripts/lina-kernel.py okolje_zaslona): ukazi dobijo DISPLAY tega zaslona
// zapis nosi pid in cas zagona Line (zagon, polje 22); Kernel preusmeri samo, ce zivi proces s tem pidom ima isti cas zagona (po sesutju in ponovni uporabi pida ne).

export function argumentiZaslona(vrsta: VrstaZaslona, stevilka: number, auth: string): { program: string; args: string[] } {
  // brez MIT-SHM: program v peskovniku (N7) ima svoj IPC in se na deljeni pomnilnik streznika X ne more priklopiti; Mesa takrat narise crno okno
  // brez abstraktne vticnice (»local«): programu v peskovniku jo Landlock zapre, libxcb pa bi najprej poskusil njo in obupal; ostane datotecna
  const skupno = [`:${stevilka}`, "-nolisten", "tcp", "-nolisten", "local", "-extension", "MIT-SHM", "-auth", auth];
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

type Stanje = { stevilka: number; vrsta: VrstaZaslona; auth: string; pidfile: string; proc: ProcesZaslona; vodilo: Vodilo | null; upravljalnik?: ProcesZaslona | null };
let stanje: Stanje | null = null;
type Vklop = { obljuba: Promise<IzidZaslona>; preklicano: boolean; proc: ProcesZaslona | null; vodilo?: Vodilo | null };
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

/** Lastnik zaslona :n po lock datoteki streznika X (njegov pid); null = ni ga. */
const lastnikZaslona = (n: number): number | null => {
  try {
    return Number(readFileSync(`/tmp/.X${n}-lock`, "utf8").trim()) || null;
  } catch {
    return null;
  }
};
/**
 * D: ali okolje res kaze na Linin ZIVI zaslon - stevilka 47-99, ki ji streze nas proces, njen piskotek in njeno vodilo. Tipke in kolesce gredo
 * samo tja: preverba velja za okolje, s katerim se program pozene, zato napacna nastavitev (npr. lastnikov :0) pomeni, da se ne zgodi nic.
 */
export function jeLininZaslon(env: NodeJS.ProcessEnv, lastnik: (n: number) => number | null = lastnikZaslona): boolean {
  const s = stanje;
  if (!s || s.stevilka < PRVA || s.stevilka > ZADNJA || env.DISPLAY !== `:${s.stevilka}` || env.XAUTHORITY !== s.auth || env.WAYLAND_DISPLAY) return false;
  return !!s.vodilo && env.DBUS_SESSION_BUS_ADDRESS === s.vodilo.naslov && lastnik(s.stevilka) === s.proc.pid;
}

/** Lastno vodilo seje in omogocena dostopnost za programe na Lininem zaslonu ({} brez vodila). */
function okoljeVodila(): NodeJS.ProcessEnv {
  const v = stanje?.vodilo;
  return v ? { DBUS_SESSION_BUS_ADDRESS: v.naslov, XDG_RUNTIME_DIR: v.run, GTK_A11Y: "atspi", QT_ACCESSIBILITY: "1", QT_LINUX_ACCESSIBILITY_ALWAYS_ON: "1", GNOME_ACCESSIBILITY: "1", NO_AT_BRIDGE: "0" } : {};
}

/**
 * Okolje otroka z Lininim zaslonom namesto uporabnikovega (ce je vklopljen). Vodila seje, XDG_RUNTIME_DIR (od tam Gio najde
 * uporabnikovo vodilo seje) in Wayland uporabnika se izpustijo: program ali pomocnik AT-SPI ne sme pristati na uporabnikovem
 * namizju (raje ne deluje kot da dela tam). Namesto njih pride Linino vodilo seje, ce ga ima.
 */
export function zOkoljemLininegaZaslona(e: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const z = okoljeLininegaZaslona();
  if (!z) return e;
  const { WAYLAND_DISPLAY: _w, DBUS_SESSION_BUS_ADDRESS: _d, AT_SPI_BUS_ADDRESS: _a, XDG_RUNTIME_DIR: _x, ...ostalo } = e;
  return { ...ostalo, ...z, ...okoljeVodila(), XDG_SESSION_TYPE: "x11" };
}

/**
 * Izprazni in odstrani mapo vodila BREZ prehoda cez priklope: v XDG_RUNTIME_DIR programi (xdg-document-portal) priklopijo FUSE (doc/),
 * rekurzivni rm bi lahko brisal tuje datoteke. Datoteke in mape na drugi napravi (st_dev) se preskocijo, povezave se samo odstranijo.
 */
export function pocistiMapoBrezPriklopov(mapa: string): void {
  let dev: number;
  try {
    const st0 = lstatSync(mapa);
    if (st0.isSymbolicLink() || !st0.isDirectory()) { rmSync(mapa, { force: true }); return; } // povezava na mapo: odstrani povezavo, cilja ne prazni
    dev = st0.dev;
  } catch { return; }
  const pojdi = (m: string) => {
    for (const ime of readdirSync(m)) {
      const pot = path.join(m, ime);
      try {
        const st = lstatSync(pot);
        if (st.dev !== dev) continue; // priklop (FUSE, tmpfs): ne diraj
        if (st.isDirectory()) { pojdi(pot); rmdirSync(pot); } else rmSync(pot, { force: true });
      } catch { /* zasedeno ali ze odstranjeno */ }
    }
  };
  try { pojdi(mapa); rmdirSync(mapa); } catch { /* ostane, ce je kaj priklopljeno: naslednji vklop jo poskusi znova */ }
}

/** XDG_RUNTIME_DIR, kamor je bil zapisan kazalec za Safeer Link (undefined = ni zapisan). */
let runKazalca: string | undefined;

function pocisti(auth: string, pidfile?: string) {
  const mapa = path.dirname(auth);
  if (runKazalca) { odstraniKazalecZaslona(mapa, runKazalca); runKazalca = undefined; }
  rmSync(path.join(mapa, DBUS), { force: true });
  pocistiMapoBrezPriklopov(path.join(mapa, RUN));
  for (const p of [auth, `${auth}-c`, `${auth}-l`, `${auth}-n`, path.join(path.dirname(auth), OKOLJE), ...(pidfile ? [pidfile] : [])]) rmSync(p, { force: true });
}

/** Ustavi Linin zaslon (ali vklop v teku). true = nekaj je bilo vklopljeno. */
/** Programi, ki jih je Lina zagnala na svojem zaslonu (zanka): ob ustavitvi zaslona se koncajo. */
const obUstavitvi = new Set<() => void>();
export function obUstavitviZaslona(fn: () => void): () => void {
  obUstavitvi.add(fn);
  return () => void obUstavitvi.delete(fn);
}
const sporociUstavitev = () => {
  for (const fn of [...obUstavitvi]) try { fn(); } catch { /* ze koncano */ }
};

export function ustaviZaslon(dir?: string, odv: Pick<OdvisnostiZaslona, "koncajStari"> = {}): boolean {
  if (vTeku) {
    vTeku.preklicano = true;
    try { vTeku.proc?.ustavi(); } catch { /* ze koncal */ }
    try { vTeku.vodilo?.ustavi(); } catch { /* ze koncalo */ }
    return true;
  }
  if (!stanje) return dir !== undefined && pocistiOstanke(dir, odv);
  const s = stanje;
  stanje = null;
  poslusaj(false);
  sporociUstavitev();
  try { s.upravljalnik?.ustavi(); } catch { /* ze koncal */ }
  try { s.vodilo?.ustavi(); } catch { /* ze koncalo */ }
  try { s.proc.ustavi(); } catch { /* proces je ze koncal */ }
  pocisti(s.auth, s.pidfile);
  return true;
}

/** Ostanki po sesutju Line (SIGKILL): osirotel zaslon, piskotek, okolje za Kernel. true = nekaj je bilo za pocistiti. */
function pocistiOstanke(dir: string, odv: Pick<OdvisnostiZaslona, "koncajStari">): boolean {
  const root = resolveDataDir(dir);
  const pidfile = path.join(root, PID);
  const nekaj = [pidfile, path.join(root, OKOLJE), path.join(root, AUTH), path.join(root, DBUS), path.join(root, RUN)].some((p) => existsSync(p));
  try {
    const [star, zagon] = readFileSync(pidfile, "utf8").trim().split(" ");
    if (Number.isInteger(Number(star)) && Number(star) > 1 && zagon) (odv.koncajStari ?? privzetoKoncajStari)(Number(star), zagon);
  } catch { /* ni starega zaslona */ }
  try {
    const [star, zagon] = readFileSync(path.join(root, DBUS), "utf8").trim().split(" ");
    if (Number.isInteger(Number(star)) && Number(star) > 1 && zagon) (odv.koncajStari ?? privzetoKoncajStari)(Number(star), zagon, ["dbus-daemon"]);
  } catch { /* ni starega vodila */ }
  pocisti(path.join(root, AUTH), pidfile);
  return nekaj;
}

// Lina se konca: njen zaslon gre z njo (SIGKILL tega ne ujame - zato pidfile ob naslednjem vklopu)
process.once("exit", () => void ustaviZaslon());

const privzetoZaseden = (n: number) => existsSync(`/tmp/.X11-unix/X${n}`) || existsSync(`/tmp/.X${n}-lock`);
export const privzetoNajdi = (ime: string) => (existsSync(`/usr/bin/${ime}`) ? `/usr/bin/${ime}` : null);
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
const privzetoKoncajStari = (pid: number, zagon: string, imena: string[] = ["Xvfb", "Xephyr"]) => {
  try {
    const ime = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
    if (imena.includes(ime) && privzetZagonProcesa(pid) === zagon) process.kill(pid, "SIGTERM");
  } catch { /* procesa ni vec */ }
};

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Nastavitev vodila: aktivirajo se samo storitve iz nase mape (AT-SPI), ne 128 sistemskih in ne ~/.local/share/dbus-1/services
 *  (privzeta seja bi ukazu z dbus-send/gdbus/busctl zagnala katerokoli storitev mimo pravil Kernela). UpdateActivationEnvironment je
 *  zavrnjen: sicer bi ukaz podtaknil LD_PRELOAD/PATH v aktiviran at-spi-bus-launcher. deny za allow, da prevlada. */
export function nastavitevVodila(run: string, storitve: string): string {
  return `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><keep_umask/><listen>unix:path=${xml(path.join(run, "bus"))}</listen><auth>EXTERNAL</auth><servicedir>${xml(storitve)}</servicedir>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/>
<deny send_destination="org.freedesktop.DBus" send_interface="org.freedesktop.DBus" send_member="UpdateActivationEnvironment"/></policy></busconfig>
`;
}
/** Nova datoteka (wx, 0600) in atomska zamenjava cilja. */
async function zapisiAtomsko(pot: string, vsebina: string, veljavno: () => boolean = () => true): Promise<void> {
  const tmp = `${pot}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, vsebina, { mode: 0o600, flag: "wx" });
    if (!veljavno()) { rmSync(tmp, { force: true }); return; } // med pisanjem ustavljen ali nov zaslon: ne prepisi njegovega okolja
    await zamenjajDatoteko(tmp, pot);
  } catch (e) { rmSync(tmp, { force: true }); throw e; }
}
export const ZAGANJALNIK_ATSPI = ["/usr/libexec/at-spi-bus-launcher", "/usr/lib/at-spi2-core/at-spi-bus-launcher"];

/** dbus-daemon z lastno nastavitvijo (samo AT-SPI), DISPLAY Lininega zaslona (iz njegovega okolja se zazene at-spi-bus-launcher) in lastnim XDG_RUNTIME_DIR. */
export const privzetoVodilo = async (root: string, env: NodeJS.ProcessEnv): Promise<Vodilo | null> => {
  const dbus = "/usr/bin/dbus-daemon";
  if (!existsSync(dbus)) return null;
  const run = path.join(root, RUN);
  pocistiMapoBrezPriklopov(run);
  try { mkdirSync(run, { mode: 0o700, recursive: false }); } catch (e) { const st = (e as NodeJS.ErrnoException).code === "EEXIST" ? lstatSync(run, { throwIfNoEntry: false }) : undefined; if (!st?.isDirectory() || st.uid !== process.getuid?.()) return null; chmodSync(run, 0o700); }
  const storitve = path.join(run, "storitve");
  const nastavitev = path.join(run, "vodilo.conf");
  try {
    mkdirSync(storitve, { mode: 0o700 });
    const atspi = ZAGANJALNIK_ATSPI.find((z) => existsSync(z)); // brez zaganjalnika: vodilo brez storitev (zaslon dela, brez dostopnosti)
    if (atspi) writeFileSync(path.join(storitve, "org.a11y.Bus.service"), `[D-BUS Service]\nName=org.a11y.Bus\nExec=${atspi}\n`, { mode: 0o600, flag: "wx" });
    writeFileSync(nastavitev, nastavitevVodila(run, storitve), { mode: 0o600, flag: "wx" });
  } catch {
    pocistiMapoBrezPriklopov(run);
    return null;
  }
  const p = spawn(dbus, [`--config-file=${nastavitev}`, "--nofork", "--print-address=1", `--address=unix:path=${path.join(run, "bus")}`], { env: { ...env, XDG_RUNTIME_DIR: run }, stdio: ["ignore", "pipe", "ignore"] });
  const konec = new Promise<void>((ok) => { p.once("exit", () => ok()); p.once("error", () => ok()); });
  const naslov = await new Promise<string | null>((ok) => {
    let b = "";
    const rok = setTimeout(() => ok(null), 5000);
    p.stdout!.on("data", (d: Buffer) => { b += d.toString(); const i = b.indexOf("\n"); if (i >= 0) { clearTimeout(rok); ok(b.slice(0, i).trim()); } });
    p.once("exit", () => { clearTimeout(rok); ok(null); });
    p.once("error", () => { clearTimeout(rok); ok(null); });
  });
  if (!naslov || !naslov.startsWith(`unix:path=${path.join(run, "bus")}`) || !/^unix:[A-Za-z0-9_=,:/.\-]+$/.test(naslov) || p.pid === undefined) { // vticnica MORA biti v nasi mapi run (Kernel to preveri)
    p.kill("SIGTERM");
    pocistiMapoBrezPriklopov(run);
    return null;
  }
  return { naslov, run, pid: p.pid, ustavi: () => void p.kill("SIGTERM"), konec };
};

/**
 * Upravljalnik oken na Lininem zaslonu: brez njega ni okna v ospredju (xdotool getactivewindow pade) in Lina ne more tipkati ali
 * klikati. Nastavitve so v pomnilniku, vodilo in HOME sta Linina (nikoli uporabnikova). Brez openboxa: njegov meni na praznem
 * namizju zazene terminal mimo Lininih vrat.
 */
export const UPRAVLJALNIKI_OKEN: ReadonlyArray<readonly [string, readonly string[]]> = [["metacity", ["--sm-disable"]], ["marco", ["--sm-disable", "--no-composite"]]];
function zazeniUpravljalnik(stevilka: number, auth: string, vodilo: Vodilo | null, odv: OdvisnostiZaslona): ProcesZaslona | null {
  const najdi = odv.najdi ?? privzetoNajdi;
  for (const [ime, args] of UPRAVLJALNIKI_OKEN) {
    const pot = najdi(ime);
    if (!pot) continue;
    return (odv.zazeni ?? privzetZagon)(pot, [...args], {
      HOME: path.join(path.dirname(auth), RUN), PATH: "/usr/bin:/bin", LANG: "C.UTF-8", DISPLAY: `:${stevilka}`, XAUTHORITY: auth, GSETTINGS_BACKEND: "memory",
      DBUS_SESSION_BUS_ADDRESS: vodilo?.naslov ?? "disabled:", ...(vodilo ? { XDG_RUNTIME_DIR: vodilo.run } : {}),
    });
  }
  return null;
}

export const NAMESTI: Record<VrstaZaslona, string> = {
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
  try {
    const [star, zagon] = (await readFile(path.join(root, DBUS), "utf8")).trim().split(" ");
    if (Number.isInteger(Number(star)) && Number(star) > 1 && zagon) (odv.koncajStari ?? privzetoKoncajStari)(Number(star), zagon, ["dbus-daemon"]);
  } catch { /* ni starega vodila */ }
  const stevilka = prostaStevilka(odv.zaseden ?? privzetoZaseden);
  if (stevilka === null) return { ok: false, napaka: "Ni proste številke zaslona.", koda: "ni-stevilke" };
  try {
    pocisti(auth, pidfile);
    await writeFile(auth, "", { mode: 0o600, flag: "wx" }); // wx = O_EXCL: nova datoteka, ne sledi povezavi
    await (odv.xauth ?? privzetXauth)(auth, stevilka, randomBytes(16).toString("hex"));
    chmodSync(auth, 0o600); // xauth datoteko zamenja z novo, dovoljenja ponovno nastavimo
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
  // lastno vodilo seje za AT-SPI (brez njega zaslon deluje, a brez dostopnosti); okolje demona = zaslon Line + lasten XDG_RUNTIME_DIR
  let vodilo: Vodilo | null = null;
  try {
    vodilo = await (odv.vodilo ?? privzetoVodilo)(root, { PATH: "/usr/bin:/bin", LANG: "C.UTF-8", DISPLAY: `:${stevilka}`, XAUTHORITY: auth }); // brez HOME (glej nastavitevVodila)
  } catch { vodilo = null; }
  t.vodilo = vodilo;
  if (t.preklicano) {
    try { vodilo?.ustavi(); } catch { /* ze koncalo */ }
    pocisti(auth, pidfile);
    return { ok: false, napaka: "Linin zaslon je bil ustavljen med vklopom.", koda: "ustavljen" };
  }
  if (vodilo) {
    const zv = (odv.zagonProcesa ?? privzetZagonProcesa)(vodilo.pid);
    await writeFile(path.join(root, DBUS), `${vodilo.pid} ${zv ?? ""}\n`, { mode: 0o600 }).catch(() => undefined);
  }
  stanje = { stevilka, vrsta, auth, pidfile, proc, vodilo };
  const zapisiOkolje = odv.zapisiOkolje ?? ((pot: string, vsebina: string) => writeFileSync(pot, vsebina, { mode: 0o600 }));
  try {
    // pid Line: Kernel ukazov ne preusmeri, ce Line ni vec (zaslon, osirotel po sesutju, ni vec njen)
    zapisiOkolje(path.join(root, OKOLJE), JSON.stringify({ DISPLAY: `:${stevilka}`, pid: process.pid, zagon: privzetZagonProcesa(process.pid) ?? "", ...(vodilo ? { dbus: vodilo.naslov } : {}) }));
  } catch {
    stanje = null;
    try { vodilo?.ustavi(); } catch { /* ze koncalo */ }
    try { proc.ustavi(); } catch { /* ze koncal */ }
    pocisti(auth, pidfile);
    return { ok: false, napaka: "Okolja zaslona ni bilo mogoče zapisati.", koda: "okolje" };
  }
  // kazalec za Safeer Link (izbrana mapa podatkov); brez njega Safeer bere LINA_DATA in privzeto mapo
  const run = (odv.okolje ?? process.env).XDG_RUNTIME_DIR;
  if (zapisiKazalecZaslona(root, run)) runKazalca = run;
  poslusaj(true);
  try { stanje.upravljalnik = zazeniUpravljalnik(stevilka, auth, vodilo, odv); } catch { /* zaslon deluje za ogled; manjkajoci program pove pregled okolja */ }
  // vodilo je umrlo samo (sesutje, SIGKILL): Kernel ga ne sme vec dajati ukazom; vticnica bi lahko ostala in prestala njegovo preverbo
  void vodilo?.konec?.then(async () => {
    if (stanje?.vodilo !== vodilo) return; // nasa ustavitev ali ze drug zaslon
    stanje.vodilo = null;
    rmSync(path.join(root, DBUS), { force: true });
    rmSync(path.join(vodilo.run, "bus"), { force: true });
    const vsebina = JSON.stringify({ DISPLAY: `:${stevilka}`, pid: process.pid, zagon: privzetZagonProcesa(process.pid) ?? "" });
    // zamenjava, ne prepis na mestu: Kernel bi med skrajsanjem prebral prazno datoteko in ukaze poslal na uporabnikov zaslon
    try { await (odv.zapisiOkolje ? Promise.resolve(odv.zapisiOkolje(path.join(root, OKOLJE), vsebina)) : zapisiAtomsko(path.join(root, OKOLJE), vsebina, () => stanje?.proc === proc)); } catch { /* brez vticnice Kernel vodila ne da */ }
  });
  // zaslon se je koncal sam (uporabnik je zaprl okno Xephyr): stanje in piskotek se pocistita
  void proc.konec.then(() => { if (stanje?.proc === proc) { sporociUstavitev(); try { stanje.upravljalnik?.ustavi(); } catch { /* ze koncal */ } try { stanje.vodilo?.ustavi(); } catch { /* ze koncalo */ } pocisti(auth, pidfile); stanje = null; poslusaj(false); } });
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

/** ImageMagick import: celo korensko okno Lininega zaslona kot jpeg na stdout. */
export const ARGUMENTI_ZAJEMA = ["-window", "root", "-quality", "70", "jpeg:-"] as const;
export type IzidPosnetka = { slika: string | null; koda?: "izklopljen" | "ni-import" | "napaka" };
type Zajem = (okolje: Record<string, string>) => Promise<Buffer>;

// shortcut: potrebuje /usr/bin/import (ImageMagick, privzeto na Mintu); brez njega ogled pove »ni-import«, takrat zajem prek Gdk
const privzetZajem: Zajem = (okolje) =>
  new Promise((resolve, reject) => {
    execFile("/usr/bin/import", [...ARGUMENTI_ZAJEMA], { env: { ...okolje, PATH: "/usr/bin:/bin" }, encoding: "buffer", timeout: 5000, maxBuffer: 32 * 1024 * 1024 }, (napaka, izhod) =>
      napaka ? reject(napaka) : resolve(izhod),
    );
  });

/**
 * Lastnik 20. 12. 2026 (gumb »Pokaži Linin zaslon« je odprl Naloge): posnetek Lininega zaslona SAMO lastniku v Lini, brez ustavljanja
 * zaslona ali naloge (zaslon v ozadju nima okna). Ni orodje modela in ni v MCP: zanka modelu nikoli ne da slike.
 */
export async function posnetekZaslonaLastnik(
  token: string | null,
  dir?: string,
  odv: { okolje?: () => { DISPLAY: string; XAUTHORITY: string } | null; zajemi?: Zajem } = {},
): Promise<IzidPosnetka> {
  await requireOwner(token, resolveDataDir(dir));
  const okolje = (odv.okolje ?? okoljeLininegaZaslona)();
  if (!okolje) return { slika: null, koda: "izklopljen" };
  try {
    return { slika: `data:image/jpeg;base64,${(await (odv.zajemi ?? privzetZajem)(okolje)).toString("base64")}` };
  } catch (e) {
    return { slika: null, koda: (e as NodeJS.ErrnoException)?.code === "ENOENT" ? "ni-import" : "napaka" };
  }
}
