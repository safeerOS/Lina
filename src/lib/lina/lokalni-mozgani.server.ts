/**
 * NALOGA-77 (lastnik 29. 11. 2026): Lina sama namesti, zazene in odstrani lokalne AI mozgane (llama.cpp + model Qwen3).
 * - Ena potrditev lastnika (velikost prenosa in prostor napisana vnaprej), brez sudo, brez terminala, v Linino mapo
 *   <podatki Line>/lokalni-mozgani (oznaka lina-namestitev.json); odstrani se samo mapa z oznako.
 * - Prenos samo z uradnih virov (https, dovoljeni gostitelji tudi pri preusmeritvah), velikost in SHA-256 preverjena PRED uporabo.
 * - Streznik samo na 127.0.0.1, kljuc API v datoteki 600, okolje otroka samo z dovoljenega seznama. Tece samo, ko ga Lina rabi:
 *   zagon ob prvem klicu modela, ustavitev po mirovanju in ob koncu Line.
 * - Po namestitvi kratka meritev (hitrost, nekaj vsakdanjih nalog, zakasnitev obrata klica) in zapis rezultata uporabniku.
 * Vsebina modela je nezaupan podatek: gre skozi isti callProvider (izhodni filter, varovala) kot vsak drug ponudnik.
 * Windows: poti, zip in tar.exe so pripravljeni, a NEPREVERJENI na pravi napravi. Komentarji so brez sumnikov.
 */
import { execFile, spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, rm, statfs, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { requireOwner } from "./auth.server.ts";
import { ukazRazpakiranja, vsotaEnaka } from "./gcloud-namestitev.server.ts";
import { NALOGE_MERITVE } from "./izbira-mozganov-meritev.ts";
import { nastaviMocLokalnih } from "./izbira-mozganov.ts";
import {
  ALIAS_MODELA,
  argumentiStreznika,
  izvajalnikZa,
  jeDovoljenGostiteljPrenosa,
  MODELI,
  nacinKlica,
  naslovLokalnih,
  oceniRacunalnik,
  PRIVZETA_VRATA_LOKALNI,
  urlModela,
  type Dejstva,
  type Gpu,
  type ModelLokalni,
  type NacinKlica,
  type Ocena,
  type VrstaGpu,
} from "./lokalni-mozgani.ts";
import { jeLinux, kljucPlatforme, koncnicaIzvedljive, platformaZdaj, type Platforma } from "./platforma.server.ts";
import { readJsonFile, resolveDataDir, writeJson, zamenjajDatoteko } from "./store.server.ts";
import { tujPoslusalec } from "./vrata-poslusalci.server.ts";

const MAPA = "lokalni-mozgani";
const OZNAKA = "lina-namestitev.json";
const KLJUC = "kljuc-api.txt";
const NASTAVITVE = "lokalni-mozgani-nastavitve.json";
const KLJUC_STANJA = Symbol.for("lina.lokalni.mozgani");
/** Mirovanje, po katerem Lina ustavi streznik (pravilo lastnika: strezniki, ki jih ne rabimo, se zaprejo). */
export const MIROVANJE_MS = 10 * 60_000;

export type Faza = "caka" | "izvajalnik" | "model" | "zagon" | "meritev" | "koncano" | "napaka";
export type Meritev = { besedS: number | null; obratMs: number | null; uspesnih: number; nalog: number; moc: number; datum: string };
export type Oznaka = { izvajalnik: string; streznik: string; model: string; datotekaModela: string; vrata: number; meritev?: Meritev; pid?: number };

export type StanjeLokalnih = {
  ponudba: boolean;
  ocena: Ocena;
  namescen: boolean;
  model: string | null;
  tece: boolean;
  vTeku: boolean;
  faza: Faza;
  preneseno: number;
  skupaj: number;
  napaka: string | null;
  naslov: string | null;
  meritev: Meritev | null;
  klic: NacinKlica | null;
};

export type Odvisnosti = {
  fetch: typeof fetch;
  zazeni: (ukaz: string, args: string[], opcije: SpawnOptions) => ChildProcess;
  razpakiraj: (ukaz: string, args: string[]) => Promise<boolean>;
  dejstva: (root: string) => Promise<Dejstva>;
  platforma: Platforma;
  arh: string;
  vrata: number;
  rokZagonaMs: number;
  /** Viri (pripete tabele); preizkus jih nadomesti z laznimi, da vsota ustreza laznemu prenosu. */
  izvajalnik: typeof izvajalnikZa;
  modeli: readonly ModelLokalni[];
  /** Naloga 87 (R3-5): vrata drzi drug uporabnik (privzeto /proc/net na Linuxu; preizkus: nadomestek). */
  tujPoslusalec?: (vrata: number) => Promise<boolean>;
};

export function privzeteOdvisnosti(): Odvisnosti {
  return {
    fetch: (...a) => fetch(...a),
    zazeni: (ukaz, args, opcije) => spawn(ukaz, args, opcije),
    razpakiraj: (ukaz, args) => new Promise((r) => execFile(ukaz, args, { windowsHide: true, timeout: 5 * 60_000 }, (e) => r(!e))),
    dejstva: zberiDejstva,
    platforma: platformaZdaj(),
    arh: process.arch,
    vrata: PRIVZETA_VRATA_LOKALNI,
    rokZagonaMs: 120_000,
    izvajalnik: izvajalnikZa,
    modeli: MODELI,
  };
}

type Globalno = {
  vTeku: Promise<void> | null;
  faza: Faza;
  preneseno: number;
  skupaj: number;
  napaka: string | null;
  otrok: ChildProcess | null;
  zaganjam: Promise<void> | null;
  mirovanje: ReturnType<typeof setTimeout> | null;
  izhodPrijavljen: boolean;
  odv: Odvisnosti | null;
};

function g(): Globalno {
  const x = globalThis as { [KLJUC_STANJA]?: Globalno };
  x[KLJUC_STANJA] ??= { vTeku: null, faza: "caka", preneseno: 0, skupaj: 0, napaka: null, otrok: null, zaganjam: null, mirovanje: null, izhodPrijavljen: false, odv: null };
  return x[KLJUC_STANJA];
}

class NapakaNamestitve extends Error {}

export function korenLokalnih(dir?: string): string {
  return path.join(resolveDataDir(dir), MAPA);
}

// ---- Dejstva o racunalniku (samo branje) ---------------------------------------------------------------------------------

/** Vrstice `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits` (MiB). */
export function razberiNvidiaSmi(izhod: string): Gpu[] {
  const gpu: Gpu[] = [];
  for (const vrstica of izhod.split(/\r?\n/)) {
    const m = /^\s*(.+?)\s*,\s*(\d+)\s*$/.exec(vrstica);
    if (m) gpu.push({ vrsta: "nvidia", ime: m[1].slice(0, 80), vram: Number(m[2]) * 1024 ** 2 });
  }
  return gpu;
}

const PROIZVAJALCI: Record<string, VrstaGpu> = { "0x10de": "nvidia", "0x1002": "amd", "0x8086": "intel" };
/** AMD APU ima v mem_info_vram_total le majhen odrezek RAM-a; pod 2 GB steje kot vgrajen (deli RAM). */
const NAJMANJ_NAMENSKEGA = 2 * 1024 ** 3;

/** Linux sysfs: /sys/class/drm/cardN/device/{vendor,mem_info_vram_total}. Intel in NVIDIA tu ne povesta VRAM (NVIDIA: nvidia-smi). */
export function gpuIzSysfs(vnosi: ReadonlyArray<{ vendor: string; vram: number | null }>): Gpu[] {
  return vnosi
    .map((v) => ({ vrsta: PROIZVAJALCI[v.vendor.trim().toLowerCase()] ?? ("drugo" as const), vram: v.vram ?? 0 }))
    .map((v) => ({ vrsta: v.vrsta, ime: v.vrsta.toUpperCase(), vram: v.vram >= NAJMANJ_NAMENSKEGA ? v.vram : 0 }));
}

function zazeniBeri(ukaz: string, args: string[]): Promise<string | null> {
  return new Promise((r) =>
    execFile(ukaz, args, { windowsHide: true, timeout: 5000, maxBuffer: 64 * 1024 }, (e, out) => r(e ? null : String(out))),
  );
}

async function sysfsGpu(): Promise<Gpu[]> {
  const vnosi: Array<{ vendor: string; vram: number | null }> = [];
  let kartice: string[] = [];
  try {
    kartice = (await readdir("/sys/class/drm")).filter((k) => /^card\d+$/.test(k));
  } catch {
    return [];
  }
  for (const k of kartice) {
    try {
      const vendor = await readFile(`/sys/class/drm/${k}/device/vendor`, "utf8");
      const vram = await readFile(`/sys/class/drm/${k}/device/mem_info_vram_total`, "utf8").then(Number).catch(() => null);
      vnosi.push({ vendor, vram: Number.isFinite(vram) ? vram : null });
    } catch {
      /* ni naprave */
    }
  }
  return gpuIzSysfs(vnosi);
}

async function prostRam(): Promise<number> {
  try {
    const m = /^MemAvailable:\s+(\d+) kB$/m.exec(await readFile("/proc/meminfo", "utf8"));
    if (m) return Number(m[1]) * 1024;
  } catch {
    /* ni Linux */
  }
  return os.freemem();
}

/** Zbere RAM, disk, CPU in GPU. Samo bralni ukazi (nvidia-smi poizvedba, sysfs); napaka = manj podatkov, nikoli izjema. */
export async function zberiDejstva(root: string): Promise<Dejstva> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const s = await statfs(root);
  const nvidia = razberiNvidiaSmi((await zazeniBeri("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])) ?? "");
  const drugi = jeLinux() ? (await sysfsGpu()).filter((x) => x.vrsta !== "nvidia") : [];
  const cpu = os.cpus();
  return { ram: os.totalmem(), ramProst: await prostRam(), disk: s.bavail * s.bsize, jedra: cpu.length, cpu: cpu[0]?.model ?? "", gpu: [...nvidia, ...drugi] };
}

// ---- Prenos --------------------------------------------------------------------------------------------------------------

/**
 * Prenos z rocnim sledenjem preusmeritvam (najvec 5): vsak naslov mora biti dovoljen gostitelj (https). Velikost je omejena na
 * pricakovano, vsota se racuna med pisanjem; ob neujemanju datoteka ne ostane.
 */
export async function prenesiPreverjeno(
  odv: Pick<Odvisnosti, "fetch">,
  url: string,
  cilj: string,
  pricakovano: { sha256: string; velikost: number },
  napredek: (bajtov: number) => void = () => {},
): Promise<void> {
  let naslov = url;
  let odgovor: Response | null = null;
  for (let skok = 0; skok <= 5; skok++) {
    if (!jeDovoljenGostiteljPrenosa(naslov)) throw new NapakaNamestitve("Prenos je hotel z uradnega vira na nedovoljen naslov, zato sem ga ustavila.");
    const r = await odv.fetch(naslov, { redirect: "manual", signal: AbortSignal.timeout(60 * 60_000) });
    if (r.status >= 300 && r.status < 400) {
      const naprej = r.headers.get("location");
      if (!naprej) throw new NapakaNamestitve("Prenos ni uspel (preusmeritev brez naslova).");
      naslov = new URL(naprej, naslov).toString();
      continue;
    }
    odgovor = r;
    break;
  }
  if (!odgovor) throw new NapakaNamestitve("Preveč preusmeritev pri prenosu.");
  if (!odgovor.ok || !odgovor.body) throw new NapakaNamestitve("Prenos ni uspel. Preverite internetno povezavo.");
  const hash = createHash("sha256");
  let skupaj = 0;
  const vir = Readable.fromWeb(odgovor.body as never);
  vir.on("data", (kos: Buffer) => {
    skupaj += kos.length;
    if (skupaj > pricakovano.velikost) vir.destroy(new NapakaNamestitve("Prenesena datoteka je večja od pričakovane."));
    hash.update(kos);
    napredek(skupaj);
  });
  try {
    await pipeline(vir, createWriteStream(cilj, { mode: 0o600 }));
    if (skupaj !== pricakovano.velikost || !vsotaEnaka(hash.digest("hex"), pricakovano.sha256)) {
      throw new NapakaNamestitve("Prenesena datoteka ne ustreza pričakovani vsoti SHA-256, zato je nisem uporabila.");
    }
  } catch (e) {
    await rm(cilj, { force: true });
    throw e instanceof NapakaNamestitve ? e : new NapakaNamestitve("Prenos ni uspel. Preverite internetno povezavo.");
  }
}

/** llama-server v razpakirani mapi (Linux: llama-bNNNN/llama-server, Windows: llama-server.exe v korenu ali podmapi). */
export async function najdiStreznik(izhod: string, platforma: Platforma): Promise<string | null> {
  const ime = `llama-server${koncnicaIzvedljive(platforma)}`;
  if (existsSync(path.join(izhod, ime))) return path.join(izhod, ime);
  for (const v of await readdir(izhod, { withFileTypes: true }).catch(() => [])) {
    if (v.isDirectory() && existsSync(path.join(izhod, v.name, ime))) return path.join(izhod, v.name, ime);
  }
  return null;
}

// ---- Oznaka, nastavitve ---------------------------------------------------------------------------------------------------

async function preberiOznako(root: string): Promise<Oznaka | null> {
  const o = await readJsonFile<Oznaka>(path.join(root, MAPA), OZNAKA).catch(() => null);
  return o && typeof o.streznik === "string" && typeof o.datotekaModela === "string" && Number.isInteger(o.vrata) ? o : null;
}

/** Ponudba lokalnih mozganov v Nastavitvah (lastnik: privzeto VKLOPLJENA, s stikalom). */
async function ponudba(root: string): Promise<boolean> {
  const n = await readJsonFile<{ ponudba?: unknown }>(root, NASTAVITVE).catch(() => null);
  return n?.ponudba !== false;
}

export async function nastaviPonudbo(vklop: unknown, token: string | null, dir?: string): Promise<{ ponudba: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  await writeJson(root, NASTAVITVE, { ponudba: vklop !== false });
  return { ponudba: vklop !== false };
}

// ---- Stanje ---------------------------------------------------------------------------------------------------------------

export async function stanjeLokalnih(token: string | null, dir?: string, odv: Odvisnosti = g().odv ?? privzeteOdvisnosti()): Promise<StanjeLokalnih> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = g();
  const oznaka = await preberiOznako(root);
  if (oznaka?.meritev) nastaviMocLokalnih(oznaka.meritev.moc);
  const imaIzvajalnik = odv.izvajalnik(kljucPlatforme(odv.platforma, odv.arh), "cpu") !== null;
  const ocena = oceniRacunalnik(await odv.dejstva(root), imaIzvajalnik);
  return {
    ponudba: await ponudba(root),
    ocena,
    namescen: oznaka !== null,
    model: oznaka ? (odv.modeli.find((m) => m.id === oznaka.model)?.ime ?? oznaka.model) : null,
    tece: s.otrok !== null && s.otrok.exitCode === null,
    vTeku: s.vTeku !== null,
    faza: s.faza,
    preneseno: s.preneseno,
    skupaj: s.skupaj,
    napaka: s.napaka,
    naslov: oznaka ? naslovLokalnih(oznaka.vrata) : null,
    meritev: oznaka?.meritev ?? null,
    klic: oznaka?.meritev ? nacinKlica(oznaka.meritev.obratMs) : null,
  };
}

// ---- Zagon in ustavitev ----------------------------------------------------------------------------------------------------

function prijaviIzhod(s: Globalno): void {
  if (s.izhodPrijavljen) return;
  s.izhodPrijavljen = true;
  process.on("exit", () => {
    g().otrok?.kill("SIGTERM");
  });
}

async function kljucApi(koren: string): Promise<string> {
  return (await readFile(path.join(koren, KLJUC), "utf8")).trim();
}

function okolje(koren: string, mapaStreznika: string): Record<string, string> {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: koren,
    USERPROFILE: koren,
    LANG: "C.UTF-8",
    LD_LIBRARY_PATH: mapaStreznika,
  };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

const ziv = (o: ChildProcess) => o.exitCode === null && o.signalCode === null;

/**
 * Slepi pregled 77 #2: pripravljen je samo NAS streznik - /v1/models z nasim kljucem (tuj poslusalec na vratih kljuca ne pozna
 * ali ga ne sme dobiti: kljuc gre samo na naslov, kjer tece nas otrok) in otrok je po odgovoru se ziv.
 */
async function pripravljen(odv: Pick<Odvisnosti, "fetch" | "tujPoslusalec">, vrata: number, rokMs: number, otrok: ChildProcess, kljuc: string): Promise<boolean> {
  const konec = Date.now() + rokMs;
  while (Date.now() < konec) {
    if (!ziv(otrok)) return false;
    try {
      const h = await odv.fetch(`http://127.0.0.1:${vrata}/health`, { redirect: "error", signal: AbortSignal.timeout(2000) });
      // naloga 87 (R3-5): vrata med vrataProsta in vezavo otroka zasede drug uporabnik - njemu kljuca ne posljemo
      if (h.ok && ziv(otrok) && !(await (odv.tujPoslusalec ?? tujPoslusalec)(vrata))) {
        const r = await odv.fetch(`http://127.0.0.1:${vrata}/v1/models`, { redirect: "error", headers: { authorization: `Bearer ${kljuc}` }, signal: AbortSignal.timeout(2000) });
        if (r.ok && ziv(otrok)) return true;
      }
    } catch {
      /* se nalaga */
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  return false;
}

function ponastaviMirovanje(s: Globalno): void {
  if (s.mirovanje) clearTimeout(s.mirovanje);
  s.mirovanje = setTimeout(() => void ustaviLokalne(), MIROVANJE_MS);
  s.mirovanje.unref?.();
}

/** Slepi pregled 77 #3: nas llama-server iz prejsnjega zagona Line (po SIGKILL ali sesutju) - samo, ce je izvrsljiva datoteka nasa (Linux /proc). */
async function ustaviSiroto(pid: number | undefined, streznik: string): Promise<void> {
  if (!pid || !Number.isInteger(pid) || pid <= 1) return;
  try {
    if ((await realpath(`/proc/${pid}/exe`)) !== streznik) return;
    process.kill(pid, "SIGTERM");
    // pocakaj, da sirota sprosti vrata (najvec 5 s), nato SIGKILL
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        process.kill(pid, 0);
      } catch {
        return;
      }
    }
    process.kill(pid, "SIGKILL");
  } catch {
    /* ni procesa ali ni Linux (Windows: NEPREVERJENO, sirota ostane do odjave) */
  }
}

/** Ali so vrata na 127.0.0.1 prosta (nihce ne poslusa). */
function vrataProsta(vrata: number): Promise<boolean> {
  return new Promise((r) => {
    const st = net.createServer();
    st.once("error", () => r(false));
    st.listen(vrata, "127.0.0.1", () => st.close(() => r(true)));
  });
}

/** Proste vrata: zeljena, sicer nakljucna prosta od sistema. */
async function izberiVrata(zeljena: number): Promise<number> {
  if (await vrataProsta(zeljena)) return zeljena;
  return new Promise((r, z) => {
    const st = net.createServer();
    st.once("error", z);
    st.listen(0, "127.0.0.1", () => {
      const a = st.address();
      st.close(() => (a && typeof a === "object" ? r(a.port) : z(new Error("ni vrat"))));
    });
  });
}

async function zazeni(root: string, oznaka: Oznaka, odv: Odvisnosti): Promise<void> {
  const s = g();
  if (s.otrok && ziv(s.otrok)) return;
  const koren = path.join(root, MAPA);
  await obnoviPrekinjenoZamenjavo(koren);
  const streznik = await realpath(oznaka.streznik);
  const model = await realpath(oznaka.datotekaModela);
  // Varovalo: zaganjamo samo datoteke znotraj Linine mape (oznako bi lahko kdo spremenil na disku).
  const pravi = await realpath(koren);
  if (!streznik.startsWith(pravi + path.sep) || !model.startsWith(pravi + path.sep)) throw new NapakaNamestitve("Namestitev lokalnih možganov ni veljavna.");
  await ustaviSiroto(oznaka.pid, streznik);
  // Tuj poslusalec na nasih vratih: ne zazenemo in kljuca ne posljemo (pripravljen to preveri se z avtentikacijo).
  if (!(await vrataProsta(oznaka.vrata))) throw new NapakaNamestitve("Vrata lokalnih možganov zaseda drug program.");
  const izvajalnik = odv.izvajalnik(kljucPlatforme(odv.platforma, odv.arh), "vulkan");
  const gpu = izvajalnik !== null && oznaka.izvajalnik === izvajalnik.datoteka;
  // naloga 87 (R1-10b): kljuc API PRED zagonom (napaka tu ne pusti zivega otroka brez mirovanja)
  const kljuc = await kljucApi(koren);
  const args = argumentiStreznika({ model, vrata: oznaka.vrata, datotekaKljuca: path.join(koren, KLJUC), niti: Math.max(1, os.cpus().length - 1), gpu });
  const otrok = odv.zazeni(streznik, args, { cwd: path.dirname(streznik), env: okolje(koren, path.dirname(streznik)), stdio: "ignore", windowsHide: true, detached: false });
  s.otrok = otrok;
  prijaviIzhod(s);
  otrok.once("exit", () => {
    if (g().otrok === otrok) g().otrok = null;
  });
  if (otrok.pid) await writeJson(koren, OZNAKA, { ...oznaka, pid: otrok.pid }).catch(() => undefined);
  if (!(await pripravljen(odv, oznaka.vrata, odv.rokZagonaMs, otrok, kljuc))) {
    otrok.kill("SIGKILL");
    s.otrok = null;
    throw new NapakaNamestitve("Lokalni strežnik se ni zagnal. Morda je zaseden pomnilnik ali vrata.");
  }
  ponastaviMirovanje(s);
}

/**
 * Pred klicem modela (callProvider/callProviderZOrodji, ogrevanje klica): ce je naslov Linin lokalni streznik, ga zazene (ce ne tece)
 * in podaljsa mirovanje. Za drug naslov ne naredi nicesar. Napake ne vrze (klic sam vrne razumljivo napako, ce streznika ni).
 */
export async function zagotoviLokalne(naslov: string | undefined, dir?: string): Promise<boolean> {
  let nas = false;
  try {
    const root = resolveDataDir(dir);
    const oznaka = await preberiOznako(root);
    if (!oznaka || naslov !== naslovLokalnih(oznaka.vrata)) return true;
    nas = true;
    const s = g();
    // naloga 87 (R1-10a): otrok, ki se se zaganja (pripravljen se ni potrdil), ni pripravljen - drugi klic pocaka isti zagon
    if (s.zaganjam) {
      await s.zaganjam;
      return s.otrok !== null && ziv(s.otrok);
    }
    if (s.otrok && ziv(s.otrok)) {
      ponastaviMirovanje(s);
      return true;
    }
    s.zaganjam ??= zazeni(root, oznaka, s.odv ?? privzeteOdvisnosti()).finally(() => {
      g().zaganjam = null;
    });
    await s.zaganjam;
    return s.otrok !== null && ziv(s.otrok);
  } catch {
    // Slepi pregled 77 #2: Linin naslov brez nasega zivega streznika - klica (kljuc, vsebina) ne posljemo nikomur na teh vratih.
    return !nas;
  }
}

export async function ustaviLokalne(): Promise<void> {
  const s = g();
  if (s.mirovanje) clearTimeout(s.mirovanje);
  s.mirovanje = null;
  const otrok = s.otrok;
  if (!otrok || otrok.exitCode !== null) return;
  otrok.kill("SIGTERM");
  const rok = setTimeout(() => otrok.kill("SIGKILL"), 5000);
  await new Promise<void>((r) => (otrok.exitCode !== null ? r() : otrok.once("exit", () => r())));
  clearTimeout(rok);
  if (s.otrok === otrok) s.otrok = null;
}

// ---- Meritev ----------------------------------------------------------------------------------------------------------------

/** Moc za izbiro mozganov iz meritve (ne iz imena): 3 = prestal tudi zahtevne naloge, 2 = srednje, 1 = samo preproste ali nic. */
export function mocIzMeritve(izidi: ReadonlyArray<{ stopnja: string; uspeh: boolean }>): number {
  const vse = (st: string) => {
    const t = izidi.filter((i) => i.stopnja === st);
    return t.length > 0 && t.every((i) => i.uspeh);
  };
  if (vse("preprosto") && vse("srednje") && vse("zahtevno")) return 3;
  if (vse("preprosto") && vse("srednje")) return 2;
  return 1;
}

async function klicLokalnih(odv: Pick<Odvisnosti, "fetch">, vrata: number, kljuc: string, besedilo: string, najvec: number): Promise<{ text: string; ms: number; zetonovS: number | null }> {
  const zacetek = Date.now();
  const r = await odv.fetch(`http://127.0.0.1:${vrata}/v1/chat/completions`, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json", authorization: `Bearer ${kljuc}` },
    body: JSON.stringify({ model: ALIAS_MODELA, max_tokens: najvec, messages: [{ role: "user", content: besedilo }] }),
    signal: AbortSignal.timeout(120_000),
  });
  const ms = Date.now() - zacetek;
  const j = (await r.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: unknown } }>; timings?: { predicted_per_second?: unknown } };
  const text = typeof j.choices?.[0]?.message?.content === "string" ? (j.choices[0].message.content as string) : "";
  const zs = j.timings?.predicted_per_second;
  return { text: text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim(), ms, zetonovS: typeof zs === "number" && Number.isFinite(zs) ? zs : null };
}

/** Kratek stavek klicatelja (obrat klica): kot v pravem klicu, kratek odgovor. */
const STAVEK_KLICA = "Klicatelj: Dober dan, rad bi naročil dve palete opeke. Odgovori kot tajnica v enem kratkem stavku.";

export async function izmeriLokalne(odv: Pick<Odvisnosti, "fetch">, vrata: number, kljuc: string): Promise<Meritev> {
  const izidi: Array<{ stopnja: string; uspeh: boolean }> = [];
  const hitrosti: number[] = [];
  for (const n of NALOGE_MERITVE) {
    try {
      const r = await klicLokalnih(odv, vrata, kljuc, n.besedilo, 300);
      izidi.push({ stopnja: n.stopnja, uspeh: n.preveri(r.text) });
      if (r.zetonovS !== null) hitrosti.push(r.zetonovS);
    } catch {
      izidi.push({ stopnja: n.stopnja, uspeh: false });
    }
  }
  let obratMs: number | null = null;
  try {
    obratMs = (await klicLokalnih(odv, vrata, kljuc, STAVEK_KLICA, 40)).ms;
  } catch {
    obratMs = null;
  }
  const zs = hitrosti.length ? hitrosti.reduce((a, b) => a + b, 0) / hitrosti.length : null;
  return {
    besedS: zs === null ? null : Math.round((zs / 2) * 10) / 10,
    obratMs,
    uspesnih: izidi.filter((i) => i.uspeh).length,
    nalog: izidi.length,
    moc: mocIzMeritve(izidi),
    datum: new Date().toISOString(),
  };
}

// ---- Namestitev in odstranitev -------------------------------------------------------------------------------------------

function nastaviFazo(faza: Faza, skupaj = 0): void {
  const s = g();
  s.faza = faza;
  s.preneseno = 0;
  s.skupaj = skupaj;
}

/**
 * Namesti lokalne mozgane: izvajalnik in model po oceni racunalnika (ali izrecno izbran model, npr. preizkusni 0.6B), zagon,
 * meritev in samodejna nastavitev kot ponudnik asistentke (lasten streznik, naprava »lina«). Ena namestitev naenkrat.
 * soglasje: lastnik je videl velikost prenosa in prostor (ena potrditev).
 */
export async function namestiLokalne(
  vhod: { soglasje?: unknown; model?: unknown },
  token: string | null,
  dir?: string,
  odv: Odvisnosti = privzeteOdvisnosti(),
): Promise<StanjeLokalnih> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (vhod.soglasje !== true) throw new Error("Brez potrditve lastnika Lina ničesar ne prenese.");
  const s = g();
  s.odv = odv;
  if (!s.vTeku) {
    s.napaka = null;
    s.vTeku = izvediNamestitev(root, token, vhod.model, odv)
      .catch((e) => {
        s.faza = "napaka";
        s.napaka = e instanceof NapakaNamestitve ? e.message : "Namestitev lokalnih možganov ni uspela.";
      })
      .finally(() => {
        g().vTeku = null;
      });
  }
  return stanjeLokalnih(token, root, odv);
}

export async function pocakajNamestitevLokalnih(): Promise<void> {
  await g().vTeku;
}

/**
 * Nova mapa zamenja koncno. Stara gre najprej na stran (v zacasno mapo namestitve, ki jo finally pobrise); ce zamenjava pade,
 * se stara vrne, da prejsnji izvajalnik ostane.
 */
export async function zamenjajMapo(
  nova: string, koncna: string, staro: string,
  o: { preimenuj?: (a: string, b: string) => Promise<void> } = {},
): Promise<void> {
  const imaStaro = existsSync(koncna);
  if (imaStaro) await zamenjajDatoteko(koncna, staro);
  try {
    await zamenjajDatoteko(nova, koncna, o);
  } catch (napaka) {
    if (imaStaro) await zamenjajDatoteko(staro, koncna).catch(() => undefined);
    throw napaka;
  }
}

/**
 * Sesutje med zamenjavo (pregled 0250): izvajalnik/ manjka, stari pa lezi v namestitev-XXXX/staro. Vrni ga; ostanke nedokoncanih
 * namestitev pobrisi sele, ko izvajalnik spet obstaja.
 */
export async function obnoviPrekinjenoZamenjavo(koren: string): Promise<void> {
  const ostanki = (await readdir(koren).catch(() => [] as string[])).filter((i) => /^namestitev-[0-9a-f]+$/.test(i)).sort();
  if (ostanki.length === 0) return;
  const koncna = path.join(koren, "izvajalnik");
  if (!existsSync(koncna)) {
    const s = ostanki.map((i) => path.join(koren, i, "staro")).find((p) => existsSync(p));
    if (s) await zamenjajDatoteko(s, koncna);
  }
  if (!existsSync(koncna)) return; // ni kaj vrniti: ostanke pustimo, namestitev naredi nov izvajalnik
  for (const i of ostanki) await rm(path.join(koren, i), { recursive: true, force: true });
}

async function izvediNamestitev(root: string, token: string | null, izbran: unknown, odv: Odvisnosti): Promise<void> {
  const ocena = oceniRacunalnik(await odv.dejstva(root), odv.izvajalnik(kljucPlatforme(odv.platforma, odv.arh), "cpu") !== null);
  const model: ModelLokalni | undefined =
    typeof izbran === "string" ? odv.modeli.find((m) => m.id === izbran) : ocena.zmore ? odv.modeli.find((m) => m.id === ocena.model.id) : undefined;
  if (!model) throw new NapakaNamestitve(ocena.zmore ? "Neznan model." : ocena.besedilo);
  const pospesevanje = ocena.zmore ? ocena.pospesevanje : "cpu";
  const izvajalnik = odv.izvajalnik(kljucPlatforme(odv.platforma, odv.arh), pospesevanje);
  if (!izvajalnik) throw new NapakaNamestitve("Za ta sistem Lina lokalnih možganov ne zna namestiti sama.");
  const potrebno = model.velikost + izvajalnik.velikost * 3 + 1024 ** 3;
  const koren = path.join(root, MAPA);
  await mkdir(koren, { recursive: true, mode: 0o700 });
  const prosto = (await odv.dejstva(root)).disk;
  if (prosto < potrebno) throw new NapakaNamestitve("Na disku ni dovolj prostora za lokalne možgane.");
  await ustaviLokalne();

  // 1. izvajalnik: prenos, vsota, razpakiranje v zacasno mapo, nato preimenovanje
  nastaviFazo("izvajalnik", izvajalnik.velikost);
  const zacasna = path.join(koren, `namestitev-${randomBytes(4).toString("hex")}`);
  await mkdir(zacasna, { recursive: true, mode: 0o700 });
  try {
    const arhiv = path.join(zacasna, `arhiv.${izvajalnik.arhiv}`);
    await prenesiPreverjeno(odv, izvajalnik.url, arhiv, izvajalnik, (b) => (g().preneseno = b));
    const izhod = path.join(zacasna, "izhod");
    await mkdir(izhod, { recursive: true });
    const { ukaz, args } = ukazRazpakiranja(odv.platforma, arhiv, izhod);
    if (!(await odv.razpakiraj(ukaz, args))) throw new NapakaNamestitve("Razpakiranje izvajalnika ni uspelo.");
    if (!(await najdiStreznik(izhod, odv.platforma))) throw new NapakaNamestitve("V paketu izvajalnika ni strežnika llama-server.");
    await zamenjajMapo(izhod, path.join(koren, "izvajalnik"), path.join(zacasna, "staro"));
  } finally {
    await rm(zacasna, { recursive: true, force: true });
  }
  const streznik = await najdiStreznik(path.join(koren, "izvajalnik"), odv.platforma);
  if (!streznik) throw new NapakaNamestitve("V paketu izvajalnika ni strežnika llama-server.");

  // 2. model: prenos s prikazom napredka in preverbo (delna datoteka nikoli pod koncnim imenom)
  nastaviFazo("model", model.velikost);
  await mkdir(path.join(koren, "modeli"), { recursive: true, mode: 0o700 });
  const datotekaModela = path.join(koren, "modeli", model.datoteka);
  // Slepi pregled 77 #9: obstojeca datoteka (prejsnja namestitev) se uporabi samo z ujemajoco vsoto.
  if (existsSync(datotekaModela) && !(await vsotaDatoteke(datotekaModela, model.sha256))) await rm(datotekaModela, { force: true });
  if (!existsSync(datotekaModela)) {
    const delna = `${datotekaModela}.delno`;
    await prenesiPreverjeno(odv, urlModela(model), delna, model, (b) => (g().preneseno = b));
    await zamenjajDatoteko(delna, datotekaModela);
  }

  // 3. kljuc API (samo ta racunalnik, datoteka 600), oznaka, zagon
  nastaviFazo("zagon");
  const kljuc = randomBytes(24).toString("base64url");
  await writeFile(path.join(koren, KLJUC), `${kljuc}\n`, { mode: 0o600 });
  const oznaka: Oznaka = { izvajalnik: izvajalnik.datoteka, streznik, model: model.id, datotekaModela, vrata: await izberiVrata(odv.vrata) };
  await writeJson(koren, OZNAKA, oznaka);
  await zazeni(root, oznaka, odv);

  // 4. meritev in nastavitev kot ponudnik (naprava »lina« = streznik, ki ga je zagnala Lina)
  nastaviFazo("meritev");
  const meritev = await izmeriLokalne(odv, oznaka.vrata, kljuc);
  await writeJson(koren, OZNAKA, { ...oznaka, meritev });
  nastaviMocLokalnih(meritev.moc);
  const naslov = naslovLokalnih(oznaka.vrata);
  const { shraniLastniStreznik } = await import("./keys.server.ts");
  await shraniLastniStreznik({ naslov, model: ALIAS_MODELA, key: kljuc, uporabiZaPogovor: true }, token, root);
  const { zapisiMojoNapravo } = await import("./moje-naprave.server.ts");
  await zapisiMojoNapravo(naslov, "lina", root);
  nastaviFazo("koncano");
}

/** Odstrani samo, kar je Lina namestila (mapa z oznako), ustavi streznik in pozabi ponudnika, ce kaze na ta streznik. */
export async function odstraniLokalne(token: string | null, dir?: string): Promise<StanjeLokalnih> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (g().vTeku) throw new Error("Namestitev še teče.");
  const oznaka = await preberiOznako(root);
  await ustaviLokalne();
  if (oznaka) {
    const naslov = naslovLokalnih(oznaka.vrata);
    const p = await readJsonFile<{ ponudniki?: { custom?: { naslov?: unknown } } }>(root, "ponudniki.json").catch(() => null);
    const keys = await import("./keys.server.ts");
    await keys.obnoviKliceZaLokalnimi(naslov, root);
    if (p?.ponudniki?.custom?.naslov === naslov) await keys.odstraniLastniStreznik(token, root);
    const { pozabiMojoNapravo } = await import("./moje-naprave.server.ts");
    await pozabiMojoNapravo(root, { samoNaslov: naslov });
  }
  // Slepi pregled 77 #8: mapa lokalni-mozgani je samo Linina (tudi ostanki neuspele namestitve brez oznake).
  await rm(path.join(root, MAPA), { recursive: true, force: true });
  nastaviMocLokalnih(null);
  nastaviFazo("caka");
  g().napaka = null;
  return stanjeLokalnih(token, root);
}

/** Ali je Lina namestila lokalne mozgane (oznaka v mapi). */
export async function lokalniNamesceni(dir?: string): Promise<boolean> {
  return (await preberiOznako(resolveDataDir(dir))) !== null;
}

async function vsotaDatoteke(pot: string, pricakovana: string): Promise<boolean> {
  const hash = createHash("sha256");
  try {
    await pipeline(createReadStream(pot), hash);
    return vsotaEnaka(hash.digest("hex"), pricakovana);
  } catch {
    return false;
  }
}

/** Moc lokalnih mozganov iz meritve v oznaki (po ponovnem zagonu Line). */
export async function naloziMocLokalnih(dir?: string): Promise<void> {
  const o = await preberiOznako(resolveDataDir(dir));
  nastaviMocLokalnih(o?.meritev ? o.meritev.moc : null);
}
