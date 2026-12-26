/**
 * Posodobitev urejevalnika Zed (lastnik 26. 12. 2026: Lina mora Zed »znati posodobiti«). Zedov ukaz zed posodobitve nima, zato Lina prenese
 * uradni arhiv zadnje izdaje z GitHuba in z njim zamenja mapo zed.app v domaci mapi uporabnika. Namestitve iz paketov sistema ne spreminja.
 * - Vsota SHA-256 in arhiv prideta iz istega vira (GitHub): to je dokaz celovitosti prenosa, NE pristnosti izdajatelja (Zed podpisa ne objavi).
 * - Zed med zamenjavo ne sme teci (neshranjeno delo, njegovi procesi iste mape); preveri se pred prenosom in tik pred zamenjavo.
 * - Stara razlicica ostane ob novi kot zed.app.lina-prej. Povezave ~/.local/bin/zed in nastavitev Zeda se Lina ne dotakne.
 * shortcut: izpad napajanja natanko med obema premikoma map pusti samo zed.app.lina-prej (rocno preimenovanje nazaj); Node nima zamenjave
 * dveh map v enem klicu - dodaj obnovo ob zagonu, ce se to kdaj zgodi.
 * Komentarji brez sumnikov.
 */
import { execFile } from "node:child_process";
import { accessSync, constants, readdirSync, readlinkSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { ukazRazpakiranja } from "./gcloud-namestitev.server.ts";
import { jeZasedenoUstvarjanje, kljucPlatforme, platformaZdaj } from "./platforma.server.ts";
import { zamenjajDatoteko } from "./store.server.ts";
import { casZagonaProcesa, potTar, prenesiPreverjeno, vsotaEnaka } from "./tunel.server.ts";
import { najdiZed } from "./zed.server.ts";

const NASLOV_IZDAJE = "https://api.github.com/repos/zed-industries/zed/releases/latest";
const NASLOV_PRENOSA = "https://github.com/zed-industries/zed/releases/download";
const STREZNIKI_DATOTEK = new Set(["release-assets.githubusercontent.com", "objects.githubusercontent.com"]);
const ARHIVI: Readonly<Record<string, string>> = { "linux-x64": "zed-linux-x86_64.tar.gz", "linux-arm64": "zed-linux-aarch64.tar.gz" };
const MAPA = "zed.app";
const PREJ = ".lina-prej";
const ZAKLEP = ".zed-lina.zaklep";
/** Zaklep brez zapisanega lastnika (konec Line med ustvarjanjem) velja za prekinjenega po tem casu. */
const PRAZEN_ZAKLEP_MS = 60_000;
/** Izdaja 1.33.0 ima 99 MB. */
const NAJVEC_ARHIVA = 400_000_000;
const NAJVEC_ODGOVORA = 2_000_000;
const ROK_PRENOSA_MS = 20 * 60_000;
const ROK_TAR_MS = 5 * 60_000;
const ROK_RAZLICICE_MS = 20_000;

/** [slovensko, anglesko] */
const SPOROCILA = {
  ni: ["Zed na tem računalniku ni nameščen.", "Zed is not installed on this computer."],
  sistem: [
    "Tega Zeda ne posodabljam sama, ker ni uradni arhiv v vaši domači mapi. Posodobi ga upravljalnik paketov, s katerim je bil nameščen.",
    "I don't update this Zed myself, because it is not the official archive in your home folder. Update it with the package manager that installed it.",
  ],
  platforma: ["Na tem sistemu Zeda ne znam posodobiti.", "I can't update Zed on this system."],
  razlicica: ["Različice nameščenega Zeda ne morem prebrati, zato ga ne posodobim.", "I can't read the version of the installed Zed, so I won't update it."],
  ze_tece: ["Posodobitev Zeda že teče.", "A Zed update is already running."],
  odprt: ["Zed je odprt. Shranite delo, ga zaprite in nato recite »posodobi zed«.", "Zed is open. Save your work, close it, then say \"update zed\"."],
  preverba: ["Ne morem preveriti, ali je Zed odprt, zato ga nisem posodobila.", "I can't check whether Zed is open, so I did not update it."],
  vir: [
    "Podatkov o najnovejši različici Zeda ne morem dobiti. Preverite internetno povezavo in poskusite znova.",
    "I can't get information about the latest Zed version. Check your internet connection and try again.",
  ],
  oblika: ["Podatki o izdaji Zeda niso v pričakovani obliki, zato nisem ničesar prenesla.", "The Zed release data is not in the expected form, so I downloaded nothing."],
  prenos: ["Prenos Zeda ni uspel. Nameščena različica je nespremenjena; poskusite znova.", "The Zed download failed. The installed version is unchanged; try again."],
  vsota: ["Preneseni Zed se ne ujema z objavljeno vsoto, zato ga nisem namestila.", "The downloaded Zed does not match the published checksum, so I did not install it."],
  arhiv: ["Preneseni arhiv Zeda ni v pričakovani obliki, zato ga nisem namestila.", "The downloaded Zed archive is not in the expected form, so I did not install it."],
  nova: ["Prenesena različica Zeda se ne zažene pravilno, zato sem obdržala prejšnjo.", "The downloaded Zed version does not start correctly, so I kept the previous one."],
  zamenjava: ["Nove različice Zeda nisem mogla postaviti na mesto; prejšnja je ostala nameščena.", "I could not put the new Zed version in place; the previous one is still installed."],
  povratek: [
    "Zamenjava Zeda ni uspela in prejšnje različice nisem mogla vrniti na mesto. Ostala je v mapi zed.app.lina-prej; preimenujte jo nazaj v zed.app.",
    "Replacing Zed failed and I could not put the previous version back. It is in the folder zed.app.lina-prej; change the folder name back to zed.app.",
  ],
  neznano: ["Različice nameščenega Zeda ne morem prebrati.", "I can't read the version of the installed Zed."],
  napaka: ["Posodobitev Zeda ni uspela. Nameščena različica je nespremenjena.", "The Zed update failed. The installed version is unchanged."],
} as const;
export type KodaZeda = keyof typeof SPOROCILA;

export class NapakaZeda extends Error {
  readonly koda: KodaZeda;
  constructor(koda: KodaZeda) {
    super(SPOROCILA[koda][0]);
    this.koda = koda;
  }
}

export type OdvisnostiPosodobitveZeda = {
  /** HOME in PATH; privzeto process.env. */
  okolje?: NodeJS.ProcessEnv;
  /** Pot do Zeda ali null; privzeto najdiZed(okolje). */
  najdi?: () => string | null;
  fetch?: typeof fetch;
  /** Zagon programa (tar, zed) brez lupine; vrne stdout ali vrze. */
  izvedi?: (program: string, args: string[], rokMs: number) => Promise<string>;
  /** Mapa procesov; privzeto /proc. */
  proc?: string;
  /** Premik mape; privzeto kot v zamenjajDatoteko. */
  preimenuj?: (a: string, b: string) => Promise<void>;
  /** Kljuc platforme (kljucPlatforme). */
  platforma?: string;
  rokPrenosaMs?: number;
};

/** razlicica null: Zed je na mestu, a svoje razlicice ne pove (pokvarjen ali druge izdaje, npr. Zed Preview). */
export type StanjeZeda = { vrsta: "ni" } | { vrsta: "sistem"; program: string } | { vrsta: "arhiv"; mapa: string; razlicica: string | null };
export type IzdajaZeda = { razlicica: string; ime: string; url: string; velikost: number; sha256: string };
export type IzidPosodobitveZeda =
  | { ok: true; prej: string; zdaj: string }
  | { ok: true; enaka: true; razlicica: string }
  | { ok: false; koda: KodaZeda; sporocilo: string };

/** Okolje brez kljucev in brez doma: ne tar ne `zed --version` ne potrebujeta uporabnikovih datotek. LC_ALL: seznam tar brez prevoda. */
const izvediProgram = (program: string, args: string[], rokMs: number) =>
  new Promise<string>((resi, zavrni) => {
    const env = { PATH: "/usr/bin:/bin", HOME: "/nonexistent", LC_ALL: "C" };
    execFile(program, args, { env, timeout: rokMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (napaka, izpis) => (napaka ? zavrni(napaka) : resi(izpis)));
  });

/** Preizkusi (node --test, vitest) brez podanih odvisnosti ne smejo v omrezje in ne do prave namestitve (kot odpriVZedu). */
const vPreizkusu = () => Boolean(process.env.NODE_TEST_CONTEXT || process.env.VITEST);

function pisljiva(pot: string): boolean {
  try {
    accessSync(pot, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

async function razlicicaV(mapa: string, odv: OdvisnostiPosodobitveZeda): Promise<string | null> {
  const izpis = await (odv.izvedi ?? izvediProgram)(path.join(mapa, "bin", "zed"), ["--version"], ROK_RAZLICICE_MS).catch(() => "");
  return /^Zed (\d+\.\d+\.\d+)(?=\s)/.exec(izpis)?.[1] ?? null;
}

/** Kaj je namesceno. »arhiv« je samo mapa zed.app v domaci mapi, v katero sme uporabnik pisati; vse drugo posodablja tisti, ki je namestil. */
export async function stanjeZeda(odv: OdvisnostiPosodobitveZeda = {}): Promise<StanjeZeda> {
  const okolje = odv.okolje ?? process.env;
  const program = (odv.najdi ?? (() => najdiZed(okolje)))();
  if (!program) return { vrsta: "ni" };
  const mapa = await realpath(program).then((p) => path.dirname(path.dirname(p)), () => null);
  const dom = await realpath(okolje.HOME ?? homedir()).catch(() => null);
  // druga izdaja (zed-preview.app) ima svoje razlicice: redna izdaja je ne sme zamenjati
  if (!mapa || !dom || path.basename(mapa) !== MAPA || !mapa.startsWith(dom + path.sep) || !pisljiva(mapa) || !pisljiva(path.dirname(mapa))) return { vrsta: "sistem", program };
  return { vrsta: "arhiv", mapa, razlicica: await razlicicaV(mapa, odv) };
}

async function beriOmejeno(odgovor: Response): Promise<string> {
  const kosi: Uint8Array[] = [];
  let skupaj = 0;
  for await (const kos of odgovor.body as unknown as AsyncIterable<Uint8Array>) {
    skupaj += kos.byteLength;
    if (skupaj > NAJVEC_ODGOVORA) throw new Error("Odgovor je prevelik.");
    kosi.push(kos);
  }
  return Buffer.concat(kosi).toString("utf8");
}

/** Zadnja redna izdaja za ta sistem. Odgovor mora biti natanko v pricakovani obliki, sicer NapakaZeda in brez prenosa. */
export async function najnovejsiZed(odv: OdvisnostiPosodobitveZeda = {}): Promise<IzdajaZeda> {
  if (vPreizkusu() && !odv.fetch) throw new NapakaZeda("vir");
  const ime = ARHIVI[odv.platforma ?? kljucPlatforme()];
  if (!ime) throw new NapakaZeda("platforma");
  let besedilo: string;
  try {
    const odgovor = await (odv.fetch ?? fetch)(NASLOV_IZDAJE, {
      redirect: "error",
      headers: { accept: "application/vnd.github+json", "user-agent": "lina" },
      signal: AbortSignal.timeout(30_000),
    });
    if (odgovor.status !== 200) {
      await odgovor.body?.cancel();
      throw new Error("GitHub ni odgovoril.");
    }
    besedilo = await beriOmejeno(odgovor);
  } catch {
    throw new NapakaZeda("vir");
  }
  let izdaja: { tag_name?: unknown; prerelease?: unknown; draft?: unknown; assets?: unknown } | null;
  try {
    izdaja = JSON.parse(besedilo);
  } catch {
    throw new NapakaZeda("oblika");
  }
  const oznaka = izdaja?.tag_name;
  const datoteke = (Array.isArray(izdaja?.assets) ? izdaja.assets : []).filter((d) => d?.name === ime) as Array<{ size?: unknown; digest?: unknown; browser_download_url?: unknown }>;
  const [d] = datoteke;
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(String(d?.digest))?.[1];
  const velikost = d?.size;
  if (
    typeof oznaka !== "string" || !/^v\d+\.\d+\.\d+$/.test(oznaka) || izdaja?.prerelease !== false || izdaja.draft !== false ||
    datoteke.length !== 1 || !sha256 || typeof velikost !== "number" || !Number.isSafeInteger(velikost) || velikost <= 0 || velikost > NAJVEC_ARHIVA ||
    d?.browser_download_url !== `${NASLOV_PRENOSA}/${oznaka}/${ime}`
  ) throw new NapakaZeda("oblika");
  return { razlicica: oznaka.slice(1), ime, url: d.browser_download_url, velikost, sha256 };
}

/** Stevilcna primerjava X.Y.Z (1.10.0 je novejsa od 1.9.0). */
export function jeNovejsa(nova: string, stara: string): boolean {
  const [a, b] = [nova, stara].map((r) => r.split(".").map(Number));
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
}

/**
 * Ali tece kak program iz te namestitve ali iz njene shranjene prejsnje razlicice (ta se ob zamenjavi umakne). Procesi, ki jih ni mogoce
 * prebrati (drug uporabnik, ravno koncan), se preskocijo; brez seznama procesov preverbe ni in posodobitve tudi ne. Sinhrono: med zadnjo
 * preverbo in zamenjavo ni cakanja.
 */
export function zedTece(mapa: string, proc = "/proc"): boolean {
  let procesi: string[] = [];
  try {
    procesi = readdirSync(proc).filter((p) => /^\d+$/.test(p));
  } catch {
    /* prazen seznam = napaka spodaj */
  }
  if (!procesi.length) throw new NapakaZeda("preverba");
  return procesi.some((p) => {
    try {
      // pripona » (deleted)« poti ne spremeni: primerja se zacetek
      const program = readlinkSync(path.join(proc, p, "exe"));
      return program.startsWith(`${mapa}/`) || program.startsWith(`${mapa}${PREJ}/`);
    } catch {
      return false;
    }
  });
}

/** Prenos z obstojecim preverjenim prenosom, zozen na najvec en skok, samo na streznika datotek GitHuba, in na natancno velikost. Vrne SHA-256. */
async function prenesi(izdaja: IzdajaZeda, cilj: string, odv: OdvisnostiPosodobitveZeda): Promise<string> {
  let klic = 0;
  const zozen: typeof fetch = async (naslov, moznosti) => {
    klic++;
    if (klic > 2 || (klic === 2 && !STREZNIKI_DATOTEK.has(new URL(String(naslov)).hostname))) throw new Error("Nedovoljena preusmeritev.");
    return (odv.fetch ?? fetch)(naslov, { ...moznosti, headers: { "user-agent": "lina" } });
  };
  const vsota = await prenesiPreverjeno(izdaja.url, cilj, zozen, { najvecBajtov: izdaja.velikost, rokMs: odv.rokPrenosaMs ?? ROK_PRENOSA_MS });
  if ((await stat(cilj)).size !== izdaja.velikost) throw new Error("Prenos ni popoln.");
  return vsota;
}

/** Vrstica `tar -tv --numeric-owner --quoting-style=c`: imena v narekovajih, zato » -> « v imenu ni povezava; ime z ubeznim znakom ne ustreza. */
const VNOS = /^([-dlh])\S+ +\S+ +\d+ +\S+ +\S+ +"([^"\\]+)"(?: (?:->|link to) "([^"\\]+)")?$/;
const vMapi = (pot: string) => (pot === MAPA || pot.startsWith(`${MAPA}/`)) && !pot.split("/").includes("..");

/** Seznam arhiva pred razpakiranjem: samo datoteke, mape in povezave pod zed.app/, ki ne kazejo ven. */
function varenSeznam(izpis: string): boolean {
  const vrstice = izpis.split("\n").filter(Boolean);
  return vrstice.length > 0 && vrstice.every((v) => {
    const [, vrsta, ime, cilj] = VNOS.exec(v) ?? [];
    if (!ime || !vMapi(ime)) return false;
    if (vrsta === "l") return Boolean(cilj) && !cilj.startsWith("/") && vMapi(path.posix.join(path.posix.dirname(ime), cilj));
    return vrsta === "h" ? Boolean(cilj) && vMapi(cilj) : !cilj;
  });
}

/** Verige povezav (povezava cez povezavo in nato ..) iz besedila seznama ni mogoce presoditi, zato se po razpakiranju vsaka razresi. */
async function povezaveOstanejoNotri(mapa: string): Promise<boolean> {
  for (const v of await readdir(mapa, { recursive: true, withFileTypes: true })) {
    if (v.isSymbolicLink() && !`${await realpath(path.join(v.parentPath, v.name)).catch(() => "")}/`.startsWith(`${mapa}/`)) return false;
  }
  return true;
}

/** Ostanki prenosov, pri katerih se je Lina ugasnila sredi dela (nekaj sto MB): starejsi od dneva. */
async function pocistiStare(kje: string): Promise<void> {
  for (const ime of (await readdir(kje).catch(() => [] as string[])).filter((i) => /^\.zed-lina-[A-Za-z0-9]{6}$/.test(i))) {
    const pot = path.join(kje, ime);
    const st = await lstat(pot).catch(() => null);
    if (st?.isDirectory() && Date.now() - st.mtimeMs > 24 * 60 * 60_000) await rm(pot, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Stara mapa -> zed.app.lina-prej, nova -> zed.app. Prejsnja lina-prej (sicer premik nanjo ne uspe) gre najprej v zacasno mapo in z njo izgine
 * sele, ko je nova na mestu. Ob napaki se narejeni premiki razveljavijo v obratnem vrstnem redu.
 */
async function zamenjaj(mapa: string, novo: string, zacasna: string, preveriZaprt: () => void, preimenuj: OdvisnostiPosodobitveZeda["preimenuj"]): Promise<void> {
  const prej = mapa + PREJ;
  const premiki: Array<[string, string]> = [[mapa, prej], [novo, mapa]];
  if (await lstat(prej).then(() => true, () => false)) premiki.unshift([prej, path.join(zacasna, "starejsa")]);
  const narejeni: Array<[string, string]> = [];
  preveriZaprt();
  try {
    for (const p of premiki) {
      await zamenjajDatoteko(p[0], p[1], { preimenuj });
      narejeni.unshift(p);
    }
  } catch {
    for (const [od, kam] of narejeni) {
      await zamenjajDatoteko(kam, od, { preimenuj }).catch(() => {
        if (od === mapa) throw new NapakaZeda("povratek");
      });
    }
    throw new NapakaZeda("zamenjava");
  }
}

const taProces = (): string => `${process.pid} ${casZagonaProcesa(process.pid)}`;
/** Lastnik zaklepa ne zivi vec. PID sam ne zadosca (po ponovnem zagonu ga dobi drug proces), zato je ob njem cas zagona. */
async function prekinjen(pot: string): Promise<boolean> {
  try {
    const [pid, zagon] = (await readFile(pot, "utf8")).split(" ");
    return zagon ? casZagonaProcesa(Number(pid)) !== zagon : Date.now() - (await stat(pot)).mtimeMs > PRAZEN_ZAKLEP_MS;
  } catch {
    return false; // ravno odstranjen ali neberljiv: ni kaj prevzeti
  }
}

/**
 * Zaklep med procesi: dve Lini (tudi z razlicnima mapama podatkov) imata isti zed.app. Datoteka »wx« kot pri avtonomija.lock; prekinjen
 * zaklep odstrani samo eden naenkrat, pod znacko »prekinitev«, sicer bi drugi odnesel ze svezega. null = posodobitev tece drugje.
 * shortcut: zivega lastnika pove /proc (samo Linux, kot vsa posodobitev Zeda); ob drugi platformi dodaj casovno mejo.
 */
async function zakleni(kje: string): Promise<(() => Promise<void>) | null> {
  const pot = path.join(kje, ZAKLEP);
  const znacka = `${pot}.prekinitev`;
  const ustvari = (p: string, vsebina: string) =>
    writeFile(p, vsebina, { flag: "wx", mode: 0o600 }).then(() => true, (e: NodeJS.ErrnoException) => {
      if (jeZasedenoUstvarjanje(e.code)) return false;
      throw e;
    });
  const moj = taProces();
  if (!(await ustvari(pot, moj))) {
    if (!(await prekinjen(pot))) return null;
    if (!(await ustvari(znacka, ""))) {
      if (await prekinjen(znacka)) await rm(znacka, { force: true });
      return null;
    }
    try {
      if (await prekinjen(pot)) await rm(pot, { force: true });
    } finally {
      await rm(znacka, { force: true });
    }
    if (!(await ustvari(pot, moj))) return null;
  }
  return () => rm(pot, { force: true }).catch(() => undefined);
}

async function posodobi(odv: OdvisnostiPosodobitveZeda): Promise<IzidPosodobitveZeda> {
  if (vPreizkusu() && !(odv.okolje && odv.fetch)) throw new NapakaZeda("napaka");
  const stanje = await stanjeZeda(odv);
  if (stanje.vrsta !== "arhiv") throw new NapakaZeda(stanje.vrsta);
  const odkleni = await zakleni(path.dirname(stanje.mapa));
  if (!odkleni) throw new NapakaZeda("ze_tece");
  try {
    return await posodobiZaklenjen(stanje.mapa, odv);
  } finally {
    await odkleni();
  }
}

async function posodobiZaklenjen(mapa: string, odv: OdvisnostiPosodobitveZeda): Promise<IzidPosodobitveZeda> {
  // sele pod zaklepom: drug proces je lahko posodobitev pravkar koncal
  const prej = await razlicicaV(mapa, odv);
  if (!prej) throw new NapakaZeda("razlicica");
  const izdaja = await najnovejsiZed(odv);
  if (!jeNovejsa(izdaja.razlicica, prej)) return { ok: true, enaka: true, razlicica: prej };
  const preveriZaprt = () => {
    if (zedTece(mapa, odv.proc)) throw new NapakaZeda("odprt");
  };
  preveriZaprt();
  const izvedi = odv.izvedi ?? izvediProgram;
  const kot = (koda: KodaZeda) => (): never => {
    throw new NapakaZeda(koda);
  };
  // ob zed.app (isti datotecni sistem, sicer premik mape ne uspe); mkdtemp da mapi pravice 0700
  await pocistiStare(path.dirname(mapa));
  const zacasna = await mkdtemp(path.join(path.dirname(mapa), ".zed-lina-"));
  try {
    const arhiv = path.join(zacasna, "zed.tar.gz");
    if (!vsotaEnaka(await prenesi(izdaja, arhiv, odv).catch(kot("prenos")), izdaja.sha256)) throw new NapakaZeda("vsota");
    const seznam = await izvedi(potTar(), ["--numeric-owner", "--quoting-style=c", "-tzvf", arhiv], ROK_TAR_MS).catch(kot("arhiv"));
    if (!varenSeznam(seznam)) throw new NapakaZeda("arhiv");
    const izhod = path.join(zacasna, "izhod");
    await mkdir(izhod);
    const { ukaz, args } = ukazRazpakiranja(platformaZdaj(), arhiv, izhod);
    await izvedi(ukaz, args, ROK_TAR_MS).catch(kot("arhiv"));
    const novo = path.join(izhod, MAPA);
    const programa = await Promise.all(["bin/zed", "libexec/zed-editor"].map((p) => lstat(path.join(novo, p)).then((s) => s.isFile(), () => false)));
    if (programa.includes(false) || !(await povezaveOstanejoNotri(novo))) throw new NapakaZeda("arhiv");
    if ((await razlicicaV(novo, odv)) !== izdaja.razlicica) throw new NapakaZeda("nova");
    await zamenjaj(mapa, novo, zacasna, preveriZaprt, odv.preimenuj);
    return { ok: true, prej, zdaj: izdaja.razlicica };
  } finally {
    // neuspelo ciscenje ne spremeni izida (nova razlicica je lahko ze na mestu)
    await rm(zacasna, { recursive: true, force: true }).catch(() => undefined);
  }
}

// v globalThis kot pri namestitvi OmniRoute: en zapor tudi, ce se modul nalozi dvakrat; med procesi varuje zakleni()
const ZAPOR = Symbol.for("lina.zed.posodobitev");
const skupno = globalThis as { [ZAPOR]?: boolean };

/** Posodobi Zed na zadnjo redno izdajo. Nikoli ne vrze; ob neuspehu ostane namescena prejsnja razlicica. */
export async function posodobiZed(odv: OdvisnostiPosodobitveZeda = {}): Promise<IzidPosodobitveZeda> {
  const neuspeh = (koda: KodaZeda): IzidPosodobitveZeda => ({ ok: false, koda, sporocilo: SPOROCILA[koda][0] });
  if (skupno[ZAPOR]) return neuspeh("ze_tece");
  skupno[ZAPOR] = true;
  try {
    return await posodobi(odv);
  } catch (e) {
    return neuspeh(e instanceof NapakaZeda ? e.koda : "napaka");
  } finally {
    skupno[ZAPOR] = false;
  }
}

// Zaprti svet: celo sporocilo je ukaz ali vprasanje o Zedu, sicer null (zanikanje, narek, nastevanje in ZFS zed gredo naprej v pogovor).
const VLJUDNO = "(?:(?:lina|hej|prosim|hey|please)[,!:]? )*";
const ZED = "(?:the )?(?:(?:urejevalnik|program|editor)[a-z]* )?zed(?:-?[au])?(?: editor)?";
const RAZLICICA = "(?:razlicic|verzij)[a-z]*";
const UKAZ = new RegExp(
  `^${VLJUDNO}(?:posodobi(?:te)?|nadgradi(?:te)?|update|upgrade)(?: mi)? ${ZED}(?: na (?:najnovejso|zadnjo|novo) ${RAZLICICA}| to the (?:latest|newest) version)?(?: zdaj| now)?(?:,? (?:prosim|please))?[.!]*$`,
);
const VPRASANJE = new RegExp(
  `^${VLJUDNO}(?:${[
    `(?:ali |a )?(?:je|obstaja)(?: ze)?(?: na voljo)?(?: kaksna)? (?:nova|novejsa) ${RAZLICICA} (?:za )?${ZED}(?: na voljo)?`,
    `(?:ali |a )?je za ${ZED}(?: ze)?(?: na voljo)?(?: kaksna)?(?: nova| novejsa)? (?:posodobitev|nadgradnja|${RAZLICICA})(?: na voljo)?`,
    `(?:ali |a )?je ${ZED} (?:ze )?(?:posodobljen|najnovejsi)`,
    `(?:katera|kaksna|katero|kaksno)(?: je)?(?: namescena| trenutna)? ${RAZLICICA} ${ZED}(?: (?:je(?: namescena| to)?|imam(?: namesceno)?|tece|uporabljam))?`,
    `(?:which|what)(?: is)?(?: the)?(?: installed| current)? (?:${ZED} version|version of ${ZED})(?: (?:is (?:installed|this)|do i have(?: installed)?|am i (?:using|running)))?`,
    `is (?:there )?(?:a |any )?(?:new|newer) (?:${ZED} version|version of ${ZED})(?: available)?`,
    `is there an? (?:${ZED} update|update for ${ZED})(?: available)?`,
    `is ${ZED} (?:up[ -]to[ -]date|updated)`,
  ].join("|")})(?: na (?:tem |mojem )?racunalniku)?(?:,? (?:prosim|please))?[?.!]*$`,
);

/** »posodobi zed« -> posodobi, »katera razlicica zeda je namescena« -> vprasanje, vse drugo null. */
export function ukazPosodobitveZeda(besedilo: string): "posodobi" | "vprasanje" | null {
  if (besedilo.length > 120) return null;
  const b = besedilo.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ {2,}/g, " ").replace(/^[»"“„'](.*)[«"”“']([.!?]*)$/, "$1$2");
  return UKAZ.test(b) ? "posodobi" : VPRASANJE.test(b) ? "vprasanje" : null;
}

/** V oznaki je proces, ki odgovor pripravlja (kot v zaklepu): druga Lina na isti mapi podatkov zive obljube ne sme razglasiti za prekinjeno. */
const OZNAKA = (vrsta: "posodobi" | "vprasanje") => `zed-${vrsta}-v-teku`;

/**
 * Ob zagonu Line: »Posodabljam Zed. Ko bo koncano, napisem tukaj« je prekinil konec Line. Lastnik izve izmerjeno stanje, ne domneve. Brez
 * oznake ne pogleda nicesar; oznaka ostane, dokler sporocilo ni zapisano.
 */
export async function javiPrekinjenoOZedu(root: string, en: boolean, sporoci: (besedilo: string) => Promise<void>, odv: OdvisnostiPosodobitveZeda = {}): Promise<void> {
  const j = en ? 1 : 0;
  for (const vrsta of ["posodobi", "vprasanje"] as const) {
    const oznaka = path.join(root, OZNAKA(vrsta));
    if (!(await prekinjen(oznaka))) continue;
    const stanje = await stanjeZeda(odv).catch(() => null);
    const prej = path.join((odv.okolje ?? process.env).HOME || homedir(), ".local", MAPA + PREJ);
    const zdaj =
      stanje?.vrsta === "arhiv" && stanje.razlicica ? (en ? `Zed ${stanje.razlicica} is installed now.` : `Zdaj je nameščen Zed ${stanje.razlicica}.`)
      // konec Line med obema premikoma map (zamenjaj): prejsnja razlicica caka ob praznem mestu
      : stanje?.vrsta === "ni" && vrsta === "posodobi" && (await lstat(prej).then((s) => s.isDirectory(), () => false)) ? SPOROCILA.povratek[j]
      : SPOROCILA[stanje?.vrsta === "arhiv" || !stanje ? "neznano" : stanje.vrsta][j];
    const naprej = vrsta === "posodobi" ? (en ? 'To check or finish the update, say "update zed".' : "Za preverbo ali dokončanje posodobitve recite »posodobi zed«.") : (en ? "Ask me again about a newer version." : "Za novejšo različico me vprašajte znova.");
    const kaj = vrsta === "posodobi" ? (en ? "I was restarted while updating Zed." : "Med posodabljanjem Zeda sem se znova zagnala.") : (en ? "I was restarted while checking Zed." : "Med preverjanjem Zeda sem se znova zagnala.");
    await sporoci(`${kaj} ${zdaj} ${naprej}`);
    if (await prekinjen(oznaka)) await rm(oznaka, { force: true });
  }
}

/**
 * Odgovor za pogovor: prenos lahko traja minute, pogovor pa sporocila obdeluje po vrsti. Kar ni znano v nekaj sekundah (odprt Zed in
 * najnovejsa razlicica sta), pride pozneje kot Linino sporocilo. Obljuba je zapisana na disk: ce se Lina med tem ustavi, jo ob naslednjem
 * zagonu izpolni javiPrekinjenoOZedu.
 */
export async function odgovorOZeduKmalu(root: string, vrsta: "posodobi" | "vprasanje", en: boolean, pozneje: (besedilo: string) => Promise<void>, odv: OdvisnostiPosodobitveZeda = {}, cakajMs = 5_000): Promise<string> {
  const odgovor = odgovorOZedu(vrsta, en, odv);
  let ura: ReturnType<typeof setTimeout> | undefined;
  const takoj = await Promise.race([odgovor, new Promise<null>((r) => void (ura = setTimeout(r, cakajMs, null)))]).finally(() => clearTimeout(ura));
  if (takoj !== null) return takoj;
  const oznaka = path.join(root, OZNAKA(vrsta));
  await writeFile(oznaka, taProces(), { mode: 0o600 }).catch(() => undefined);
  void odgovor.catch(() => SPOROCILA.napaka[en ? 1 : 0]).then(pozneje).then(() => rm(oznaka, { force: true })).catch(() => undefined);
  if (vrsta === "vprasanje") return en ? "Checking Zed. I'll write the answer here." : "Preverjam Zed. Odgovor napišem tukaj.";
  return en ? "I'm updating Zed. I'll write here when it's done." : "Posodabljam Zed. Ko bo končano, napišem tukaj.";
}

/** Besedilo za pogovor. »posodobi« pocaka konec posodobitve. */
export async function odgovorOZedu(vrsta: "posodobi" | "vprasanje", en: boolean, odv: OdvisnostiPosodobitveZeda = {}): Promise<string> {
  const j = en ? 1 : 0;
  if (vrsta === "posodobi") {
    const izid = await posodobiZed(odv);
    if (!izid.ok) return SPOROCILA[izid.koda][j];
    if ("enaka" in izid) return en ? `Zed ${izid.razlicica} is already the latest version.` : `Zed ${izid.razlicica} je že najnovejša različica.`;
    return en
      ? `Zed is updated from ${izid.prej} to ${izid.zdaj}. The previous version stays next to it in the folder zed.app.lina-prej.`
      : `Zed je posodobljen z različice ${izid.prej} na ${izid.zdaj}. Prejšnja ostane ob njem v mapi zed.app.lina-prej.`;
  }
  const stanje = await stanjeZeda(odv);
  if (stanje.vrsta !== "arhiv") return SPOROCILA[stanje.vrsta][j];
  if (!stanje.razlicica) return SPOROCILA.razlicica[j];
  const namescen = en ? `Zed ${stanje.razlicica} is installed.` : `Nameščen je Zed ${stanje.razlicica}.`;
  const izdaja = await najnovejsiZed(odv).catch(() => null);
  if (!izdaja) return en ? `${namescen} I can't check for a newer version right now.` : `${namescen} Ali je na voljo novejša različica, trenutno ne morem preveriti.`;
  if (!jeNovejsa(izdaja.razlicica, stanje.razlicica)) return en ? `${namescen} This is the latest version.` : `${namescen} To je najnovejša različica.`;
  return en ? `${namescen} Version ${izdaja.razlicica} is available; say "update zed" and I'll update it.` : `${namescen} Na voljo je različica ${izdaja.razlicica}; recite »posodobi zed« in ga posodobim.`;
}
