/**
 * Naloga 45 (lastnik 29. 11. 2026): Lina zna sifrirati in delati s sifriranim javnim repozitorijem; kljuc za odsifriranje dobi lastnik.
 * Vzorec: safeerOS/Safeer-gradnja-javna (zaupna-webkit.yml, tools/zaupno.py): prekrivalo zaupno/prekrivalo.tar.gpg je sifrirano za
 * kljuc A (zasebni del samo v skrivnosti okolja GitHub `zaupno` in pri lastniku), izhodi teka so sifrirani za LOCEN kljuc B (zasebni del
 * samo pri lastniku), javni dnevnik ima samo izide korakov.
 *
 * Pravila tega modula (ne spreminjaj brez neodvisnega pregleda):
 * - zasebna dela obeh parov nastaneta v zacasni zbirki gpg (/dev/shm, 700), gresta SAMO v lastnikovo mapo (600) in se iz pomnilnika
 *   prepiseta; Lina obdrzi javna dela in odtisa, kljuc A pa samo sifriran za lastnikov javni kljuc (Lina ga ne more prebrati);
 * - noben zasebni kljuc ni argument orodja, izid orodja, vrstica dnevnika ali del napake; prejemnik sifriranja ni parameter (vedno
 *   shranjen odtis lastnika); odsifriran izid gre samo v lastnikovo mapo pod imenom, ki ga doloci streznik;
 * - potisk in nastavitev skrivnosti samo s potrditvijo, vezano na zgostitev prikazanega predloga (enkratna, z rokom, z nakljucnim
 *   delom, ki ga ima samo streznik; cilj potiska = URL oddaljenega); brez nje zavrnitev - tudi ko modul klice druga koda (naloga 44);
 * - pred potiskom pregled vseh nesifriranih datotek (delovno drevo, commiti in njihovi metapodatki, ki jih cilj se nima); kar ni
 *   mogoce pregledati (binarno, preveliko, napaka git), je najdba, ne tiho preskocena datoteka;
 * - v toku teka gradnja kot loceni uporabnik brez sudo; kljuc A je samo v env koraka prekrivala; javni kljuc lastnika je v toku
 *   samem (koda gradnje ga ne more zamenjati).
 * Komentarji brez sumnikov.
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { chmod, link, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rm, stat, unlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import path from "node:path";
import { PassThrough, type Readable } from "node:stream";
import { zakrijZnaneSkrivnosti } from "./cilj-naloge.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { VARNE_NASTAVITVE } from "./claude-naloge-vodja.server.ts";
import { zamenjajDatoteko } from "./store.server.ts";

export type ZaupnoOdv = {
  /** Pot do gpg (privzeto gpg iz PATH). */
  gpg?: string;
  gpgconf?: string;
  /** Pot do gh (privzeto gh iz PATH); preizkusi: lazni gh. */
  gh?: string;
  git?: string;
  /** Domaca mapa lastnika (privzeto homedir()); preizkusi: zacasna. */
  dom?: string;
  /** Koren za zacasne zbirke gpg (privzeto /dev/shm, sicer tmpdir). */
  zacasnaKoren?: string;
  /** Uporabnisko ime za pregled pred potiskom (privzeto userInfo().username). */
  uporabnik?: string;
  zdaj?: () => number;
  /**
   * Naloga 49 (tocka 4): ista vrata kot navadna gradnja - pregled kode in uspel poln tek na testnem PC za commit (razvojni-tok).
   * Vrne razlog zavrnitve ali null. Privzeto razvojni-tok; preizkusi lahko podajo svoja.
   */
  vrata?: (root: string, commit: string) => Promise<string | null>;
};

/** Naloga 49: privzeta vrata potiska zaupne kode (pregled kode + poln tek za TA commit); napaka = zavrnitev. */
async function vrataPotiska(root: string, commit: string, odv: ZaupnoOdv): Promise<string | null> {
  if (odv.vrata) return odv.vrata(root, commit).catch(() => "Vrat ni bilo mogoce preveriti.");
  try {
    const rt = await import("./razvojni-tok.server.ts");
    const pr = await rt.razlogPregleda(root, commit);
    if (pr) return pr;
    return (await rt.jeUspelTek(root, commit)) ? null : "Za ta commit ni uspesnega polnega teka na testnem PC (poln_preizkus).";
  } catch {
    return "Vrat (pregled kode, poln tek) ni bilo mogoce preveriti.";
  }
}

export const MAPA_ZAUPNO = "zaupno";
const DATOTEKA_STANJA = "stanje.json";
const DATOTEKA_PREDLOGOV = "predlogi.json";
export const IME_ZASEBNEGA_B = "lina-izhodi-zasebni.asc";
export const IME_ZASEBNEGA_A = "lina-ci-kljuc-A-zasebni.asc";
export const TOK_ZAUPNE_GRADNJE = ".github/workflows/zaupna-gradnja.yml";
export const PREKRIVALO = "zaupno/prekrivalo.tar.gpg";
const ROK_PREDLOGA_MS = 10 * 60_000;
const ROK_UKAZA_MS = 5 * 60_000;
/** Naloga 87 (R3-14c): sifriranje mape (tok tar) - en rok za celo mapo. */
const ROK_SIFRIRANJA_TOKA_MS = 2 * 60 * 60_000;
const NAJVEC_KLJUCA = 64 * 1024;
const NAJVEC_PREGLEDA_DATOTEKE = 2_000_000;
const NAJVEC_PREKRIVALA = 512 * 1024 * 1024;
const NAJVEC_ZAUPNIH = 500;
/** Najvec odsifriranega izida (zascita pred stisnjeno bombo, ki napolni disk). */
const NAJVEC_IZIDA = 4 * 1024 ** 3;
const ODTIS = /^[0-9A-F]{40}$/;
/** Varna relativna pot (tudi za .gitignore in YAML): brez presledkov, narekovajev, zvezdic, !, #, [ in $. */
const VARNA_REL = /^[A-Za-z0-9_][A-Za-z0-9._/-]{0,254}$/;
const ZASEBNI_KLJUC = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/;
const JAVNI_KLJUC = /^-----BEGIN PGP PUBLIC KEY BLOCK-----\n[A-Za-z0-9+/=:\n -]+\n-----END PGP PUBLIC KEY BLOCK-----\n?$/;

export class NapakaZaupno extends Error {}

type ZapisRepozitorija = { zaupne: string[]; skripta?: string; vrstice?: string[] };
type Stanje = {
  v: 1;
  lastnik?: { odtis: string; mapa: string; ustvarjen: string };
  ci?: { odtis: string; ustvarjen: string };
  repozitoriji?: Record<string, ZapisRepozitorija>;
};

const znotraj = (koren: string, p: string) => {
  const rel = path.relative(koren, p);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};
const mapaZaupno = (root: string) => path.join(root, MAPA_ZAUPNO);
const sha256 = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");

async function preberiStanje(root: string): Promise<Stanje> {
  const surovo = await readFile(path.join(mapaZaupno(root), DATOTEKA_STANJA), "utf8").catch(() => null);
  if (surovo === null) return { v: 1 };
  const s = JSON.parse(surovo) as Stanje;
  if (s.lastnik && !ODTIS.test(s.lastnik.odtis)) throw new NapakaZaupno("Stanje sifriranja je poskodovano (odtis lastnika).");
  if (s.ci && !ODTIS.test(s.ci.odtis)) throw new NapakaZaupno("Stanje sifriranja je poskodovano (odtis CI).");
  if (s.lastnik && (typeof s.lastnik.mapa !== "string" || !path.isAbsolute(s.lastnik.mapa) || path.resolve(s.lastnik.mapa) === path.parse(s.lastnik.mapa).root)) {
    throw new NapakaZaupno("Stanje sifriranja je poskodovano (mapa kljucev).");
  }
  return s;
}

async function zapisiAtomarno(pot: string, vsebina: string | Buffer, mode = 0o600): Promise<void> {
  const zacasna = `${pot}.${randomBytes(6).toString("hex")}.zacasno`;
  try {
    await writeFile(zacasna, vsebina, { flag: "wx", mode });
    await zamenjajDatoteko(zacasna, pot);
  } catch (e) {
    await unlink(zacasna).catch(() => undefined);
    throw e;
  }
}

async function pripraviMapoZaupno(root: string): Promise<string> {
  const m = mapaZaupno(root);
  await mkdir(m, { recursive: true, mode: 0o700 });
  await chmod(m, 0o700);
  return m;
}

async function zapisiStanje(root: string, s: Stanje): Promise<void> {
  await zapisiAtomarno(path.join(await pripraviMapoZaupno(root), DATOTEKA_STANJA), JSON.stringify(s, null, 2));
}

const vrste = new Map<string, Promise<unknown>>();
function vVrsti<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const prej = vrste.get(root) ?? Promise.resolve();
  const n = prej.then(delo, delo);
  vrste.set(root, n.catch(() => undefined));
  return n;
}

export const privzetaMapaKljucev = (dom = homedir()) => path.join(dom, "Dokumenti", "Lina-kljuci");
export const privzetaMapaIzidov = (dom = homedir()) => path.join(dom, "Dokumenti", "Lina-izidi");

/**
 * Mape s kljuci, ki jih je Lina predala lastniku (in privzeta mapa): orodja Line (branje, iskanje, pisanje) jih ne smejo doseci.
 * Poskodovano stanje = koren (zavrne vse poti): ne vemo, kje so kljuci, zato ne tvegamo (fail closed).
 */
export async function mapeKljucevLastnika(root: string): Promise<string[]> {
  const s = await preberiStanje(root).catch(() => null);
  if (!s) return [path.parse(path.resolve(root)).root];
  // naloga 87 (R3-18): tudi privzeta mapa odsifriranih izidov (preberiZaupniIzid); izid orodja je samo pot, vsebina ne sme do modela
  return [...new Set([privzetaMapaKljucev(), privzetaMapaIzidov(), ...(s.lastnik ? [s.lastnik.mapa] : [])])];
}

// --- izvajanje programov ------------------------------------------------------------------------------------------

type IzidUkaza = { koda: number; izhod: Buffer };

/** Program brez lupine; stdin iz bufferja ali toka, stdout v pomnilnik (z mejo) ali v datoteko; stderr se zavrze (lahko vsebuje podrobnosti). */
function zazeni(
  program: string,
  args: readonly string[],
  m: { env: NodeJS.ProcessEnv; cwd?: string; vhod?: Buffer | Readable; vDatoteko?: string; najvecIzhoda?: number; rokMs?: number },
): Promise<IzidUkaza> {
  return new Promise((resolve, reject) => {
    const p = spawn(program, [...args], { cwd: m.cwd, env: m.env, stdio: ["pipe", "pipe", "ignore"], shell: false, windowsHide: true });
    const kosi: Buffer[] = [];
    let velikost = 0;
    let prevec = false;
    const casovnik = setTimeout(() => p.kill("SIGKILL"), m.rokMs ?? ROK_UKAZA_MS);
    let pisanje: Promise<void> = Promise.resolve();
    if (m.vDatoteko) {
      const t = createWriteStream(m.vDatoteko, { flags: "wx", mode: 0o600 });
      p.stdout.pipe(t);
      pisanje = new Promise((ok, ne) => {
        t.on("finish", () => ok());
        t.on("error", ne);
      });
    } else {
      p.stdout.on("data", (k: Buffer) => {
        velikost += k.length;
        if (velikost > (m.najvecIzhoda ?? 4_000_000)) {
          prevec = true;
          p.kill("SIGKILL");
          return;
        }
        kosi.push(k);
      });
    }
    p.on("error", (e) => {
      clearTimeout(casovnik);
      reject(e);
    });
    p.on("close", (koda) => {
      clearTimeout(casovnik);
      const izhod = Buffer.concat(kosi);
      for (const k of kosi) k.fill(0); // kosi so lahko zasebni kljuc (izvoz); ostane samo kopija, ki jo prepise klicatelj
      pisanje.then(
        () => resolve({ koda: prevec ? 125 : (koda ?? 1), izhod }),
        (e) => reject(e),
      );
    });
    p.stdin.on("error", () => undefined);
    if (Buffer.isBuffer(m.vhod)) p.stdin.end(m.vhod);
    else if (m.vhod) (m.vhod as Readable).pipe(p.stdin);
    else p.stdin.end();
  });
}

const okoljeGpg = (zbirka: string): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: zbirka,
  GNUPGHOME: zbirka,
  LC_ALL: "C",
});

type Gpg = (args: string[], m?: { vhod?: Buffer | Readable; vDatoteko?: string; najvecIzhoda?: number }) => Promise<IzidUkaza>;

/** Zacasna zbirka gpg (RAM, 700); po delu ustavi agente, izbrise mapo in preveri, da je ni vec. */
async function zZacasnoZbirko<T>(odv: ZaupnoOdv, delo: (gpg: Gpg) => Promise<T>): Promise<T> {
  const koren = odv.zacasnaKoren ?? (existsSync("/dev/shm") ? "/dev/shm" : tmpdir());
  const zbirka = await mkdtemp(path.join(koren, "lina-gpg-"));
  await chmod(zbirka, 0o700);
  const env = okoljeGpg(zbirka);
  const gpg: Gpg = (args, m = {}) => zazeni(odv.gpg ?? "gpg", ["--homedir", zbirka, "--batch", "--no-tty", "--quiet", "--no-options", ...args], { env, ...m });
  try {
    return await delo(gpg);
  } finally {
    await zazeni(odv.gpgconf ?? "gpgconf", ["--homedir", zbirka, "--kill", "all"], { env }).catch(() => undefined);
    await rm(zbirka, { recursive: true, force: true });
    if (existsSync(zbirka)) throw new NapakaZaupno("Zacasne zbirke kljucev ni bilo mogoce pobrisati.");
  }
}

const odtisiIzSeznama = (izpis: Buffer, vrsta: "pub" | "sec") => {
  const odtisi: string[] = [];
  let naslednji = false;
  for (const v of izpis.toString("utf8").split("\n")) {
    const p = v.split(":");
    if (p[0] === vrsta) naslednji = true;
    else if (p[0] === "fpr" && naslednji) {
      odtisi.push(p[9] ?? "");
      naslednji = false;
    }
  }
  return odtisi;
};

/** Uvozi zasebni kljuc in vrne odtise uvozenih zasebnih kljucev. */
async function uvoziZasebni(gpg: Gpg, kljuc: Buffer): Promise<string[]> {
  if ((await gpg(["--import"], { vhod: kljuc })).koda !== 0) return [];
  return odtisiIzSeznama((await gpg(["--with-colons", "--list-secret-keys"])).izhod, "sec");
}

/** Par ed25519 (podpis) + cv25519 (sifriranje) brez gesla, kot naredi-kljuc.sh vzorca. Vrne odtis, javni in zasebni del (zasebni prepise klicatelj). */
async function ustvariPar(odv: ZaupnoOdv, ime: string): Promise<{ odtis: string; javni: Buffer; zasebni: Buffer }> {
  return zZacasnoZbirko(odv, async (gpg) => {
    const brezGesla = ["--pinentry-mode", "loopback", "--passphrase", ""];
    if ((await gpg([...brezGesla, "--quick-generate-key", ime, "ed25519", "cert,sign", "never"])).koda !== 0) throw new NapakaZaupno("gpg ni ustvaril kljuca.");
    const [odtis] = odtisiIzSeznama((await gpg(["--with-colons", "--list-keys"])).izhod, "pub");
    if (!odtis || !ODTIS.test(odtis)) throw new NapakaZaupno("gpg ni vrnil odtisa kljuca.");
    if ((await gpg([...brezGesla, "--quick-add-key", odtis, "cv25519", "encr", "never"])).koda !== 0) throw new NapakaZaupno("gpg ni dodal podkljuca za sifriranje.");
    const javni = await gpg(["--armor", "--export", odtis]);
    const zasebni = await gpg([...brezGesla, "--armor", "--export-secret-keys", odtis]);
    if (javni.koda !== 0 || zasebni.koda !== 0 || !ZASEBNI_KLJUC.test(zasebni.izhod.toString("latin1"))) {
      zasebni.izhod.fill(0);
      throw new NapakaZaupno("Izvoz kljuca ni uspel.");
    }
    return { odtis, javni: javni.izhod, zasebni: zasebni.izhod };
  });
}

/** Sifriranje toka za en sam prejemnik (odtis), preverjen po uvozu javnega dela. */
async function sifrirajTok(odv: ZaupnoOdv, javni: Buffer, odtis: string, vhod: Buffer | Readable, izhod: string): Promise<void> {
  await zZacasnoZbirko(odv, async (gpg) => {
    if ((await gpg(["--import"], { vhod: javni })).koda !== 0) throw new NapakaZaupno("Uvoz javnega kljuca ni uspel.");
    if (!odtisiIzSeznama((await gpg(["--with-colons", "--list-keys"])).izhod, "pub").includes(odtis)) throw new NapakaZaupno("Javni kljuc se ne ujema z odtisom.");
    // naloga 87 (R3-14c): tok iz tar (vsebina mape do NAJVEC datotek) - privzeti rok 5 min bi prekinil sifriranje vecje mape
    const r = await gpg(["--trust-model", "always", "--encrypt", "-r", odtis, "-o", "-"], { vhod, vDatoteko: izhod, ...(Buffer.isBuffer(vhod) ? {} : { rokMs: ROK_SIFRIRANJA_TOKA_MS }) });
    if (r.koda !== 0) throw new NapakaZaupno("Sifriranje ni uspelo.");
  });
}

// --- lastnikove mape ----------------------------------------------------------------------------------------------

/** Najblizja obstojeca nadmapa po realpath + preostanek (pot, ki se ne obstaja, se presoja po resnicni lokaciji nadmape). */
async function resnicnaPot(p: string): Promise<string> {
  let tren = p;
  const deli: string[] = [];
  for (;;) {
    const r = await realpath(tren).catch(() => null);
    if (r) return path.join(r, ...deli);
    if (tren === path.dirname(tren)) return p;
    deli.unshift(path.basename(tren));
    tren = path.dirname(tren);
  }
}

async function vGitDrevesu(p: string): Promise<boolean> {
  let tren = p;
  for (;;) {
    if (existsSync(path.join(tren, ".git"))) return true;
    if (tren === path.dirname(tren)) return false;
    tren = path.dirname(tren);
  }
}

/**
 * Lastnikova mapa (kljuci ali odsifrirani izidi): absolutna, v domaci mapi lastnika, brez skritih delov (~/.config/autostart ...), ne v
 * mapi podatkov Line, ne v repozitoriju git (sicer gre v potisk). Ustvari jo z 700; obstojece mape ne spreminja, mapa kljucev pa ne sme
 * biti dostopna drugim.
 */
async function preveriLastnikovoMapo(root: string, surova: unknown, namen: string, odv: ZaupnoOdv, zaKljuce = false): Promise<string> {
  if (typeof surova !== "string" || !path.isAbsolute(surova) || /[\u0000-\u001f\u007f]/.test(surova) || surova.split(/[\\/]+/).includes("..")) {
    throw new NapakaZaupno(`${namen}: pot mora biti absolutna, brez .. in kontrolnih znakov.`);
  }
  const prava = await resnicnaPot(path.normalize(surova));
  const dom = await resnicnaPot(path.resolve(odv.dom ?? homedir()));
  if (!znotraj(dom, prava) || prava === dom) throw new NapakaZaupno(`${namen}: mora biti podmapa domace mape lastnika.`);
  if (path.relative(dom, prava).split(path.sep).some((d) => d.startsWith("."))) throw new NapakaZaupno(`${namen}: skrite mape niso dovoljene.`);
  const podatki = await resnicnaPot(path.resolve(root));
  if (znotraj(podatki, prava) || znotraj(prava, podatki)) throw new NapakaZaupno(`${namen}: ne sme biti v mapi podatkov Line.`);
  if (await vGitDrevesu(prava)) throw new NapakaZaupno(`${namen}: ne sme biti v repozitoriju git (sla bi s potiskom).`);
  const obstaja = existsSync(prava);
  if (!obstaja) await mkdir(prava, { recursive: true, mode: 0o700 });
  const st = await lstat(prava);
  if (!st.isDirectory()) throw new NapakaZaupno(`${namen}: na poti ni mapa.`);
  if (!obstaja) await chmod(prava, 0o700);
  else if (zaKljuce && (st.mode & 0o077) !== 0) throw new NapakaZaupno(`${namen}: obstojeca mapa je dostopna drugim uporabnikom (dovoljenja 700 nastavi lastnik).`);
  return prava;
}

async function zapisiNovo(pot: string, vsebina: Buffer): Promise<void> {
  const f = await open(pot, "wx", 0o600);
  try {
    await f.writeFile(vsebina);
    await f.close();
  } catch (e) {
    await f.close().catch(() => undefined);
    await unlink(pot).catch(() => undefined);
    throw e;
  }
}

export function navodiloObnove(odtis: string, potKljuca: string): string {
  return [
    "Kako odsifriras izid ali kopijo z zasebnim kljucem (Lina ga nima):",
    `1. Kljuc je v datoteki ${potKljuca} (odtis ${odtis}). Shrani kopijo na varno (USB, upravitelj gesel) in ga po zelji umakni z diska; brez njega sifriranih izidov ni mogoce prebrati.`,
    "2. Odsifriranje brez uvoza v tvojo zbirko: H=$(mktemp -d /dev/shm/kljuc-XXXX); chmod 700 $H; gpg --homedir $H --batch --import <kljuc.asc>;",
    "   gpg --homedir $H --batch --decrypt <izid.tar.gpg> > izid.tar; gpgconf --homedir $H --kill all; rm -rf $H",
    "   mkdir izid && tar --no-same-owner --no-same-permissions -xf izid.tar -C izid (najprej tar -tvf izid.tar: brez povezav in absolutnih poti)",
    "3. Ali v Lini: orodje preberi_zaupni_izid s potjo do datoteke in do kljuca (kljuc uporabi samo za to dejanje in ga pozabi).",
    "Kljuca nikoli ne prilepi v pogovor; Lina ga ne potrebuje v besedilu.",
  ].join("\n");
}

/** Besedilo za lastnika ob NOVIH kljucih (oba: za izhode in za CI); brez vsebine kljucev. */
export function besediloNovihKljucev(k: IzidKljucev): string {
  if (!k.novo) return "";
  return [
    "",
    `NOVA kljuca sta v lastnikovi mapi ${k.mapa} (Lina ju nima):`,
    `- za odsifriranje izidov: ${k.lastnik.pot} (odtis ${k.lastnik.odtis})`,
    `- za CI (skrivnost ZAUPNO_KLJUC v okolju zaupno, nastavi jo samo lastnik): ${k.ci.pot} (odtis ${k.ci.odtis})`,
    "Shrani ju se na varno (USB, upravitelj gesel) in ju po zelji umakni z diska.",
    k.navodilo,
  ].join("\n");
}

export type IzidKljucev = {
  mapa: string;
  lastnik: { odtis: string; pot: string };
  ci: { odtis: string; pot: string };
  novo: boolean;
  navodilo: string;
};

/**
 * Ob prvem zagonu funkcije: par za izhode (B) in par za CI (A). Zasebna dela samo v lastnikovo mapo (600, nikoli prepis); Lina obdrzi
 * javna dela, odtisa in A sifriran za lastnikov javni kljuc. Drugi klic vrne obstojece podatke (brez novih kljucev). V vrsti: dva hkratna
 * klica ne ustvarita dveh parov.
 */
export function pripraviKljuce(root: string, moznosti: { mapa?: string } = {}, odv: ZaupnoOdv = {}): Promise<IzidKljucev> {
  return vVrsti(root, () => pripraviKljuceZdaj(root, moznosti, odv));
}

async function pripraviKljuceZdaj(root: string, moznosti: { mapa?: string }, odv: ZaupnoOdv): Promise<IzidKljucev> {
  const s = await preberiStanje(root);
  if (s.lastnik && s.ci) {
    return {
      mapa: s.lastnik.mapa,
      lastnik: { odtis: s.lastnik.odtis, pot: path.join(s.lastnik.mapa, IME_ZASEBNEGA_B) },
      ci: { odtis: s.ci.odtis, pot: path.join(s.lastnik.mapa, IME_ZASEBNEGA_A) },
      novo: false,
      navodilo: navodiloObnove(s.lastnik.odtis, path.join(s.lastnik.mapa, IME_ZASEBNEGA_B)),
    };
  }
  if (s.lastnik || s.ci) throw new NapakaZaupno("Stanje sifriranja je nepopolno; lastnik naj ga pregleda.");
  const mapa = await preveriLastnikovoMapo(root, moznosti.mapa ?? privzetaMapaKljucev(odv.dom), "Mapa kljucev", odv, true);
  const potB = path.join(mapa, IME_ZASEBNEGA_B);
  const potA = path.join(mapa, IME_ZASEBNEGA_A);
  if (existsSync(potB) || existsSync(potA)) throw new NapakaZaupno("V mapi kljucev ze so kljuci Line; izberi drugo mapo (obstojecih ne prepisem).");
  const m = await pripraviMapoZaupno(root);
  const b = await ustvariPar(odv, "Lina zaupni izhodi");
  try {
    await zapisiNovo(potB, b.zasebni);
  } finally {
    b.zasebni.fill(0);
  }
  const a = await ustvariPar(odv, "Lina zaupna gradnja CI");
  try {
    await zapisiNovo(potA, a.zasebni);
    // A ostane Lini samo sifriran za lastnika (B): brez lastnikovega kljuca ga Lina ne prebere
    const kopija = path.join(m, "ci-kljuc-A.asc.gpg");
    const zacasna = `${kopija}.${randomBytes(6).toString("hex")}.zacasno`;
    try {
      await sifrirajTok(odv, b.javni, b.odtis, a.zasebni, zacasna);
      await zamenjajDatoteko(zacasna, kopija);
    } finally {
      await unlink(zacasna).catch(() => undefined);
    }
  } finally {
    a.zasebni.fill(0);
  }
  await zapisiAtomarno(path.join(m, "lastnik.pub.asc"), b.javni, 0o644);
  await zapisiAtomarno(path.join(m, "ci.pub.asc"), a.javni, 0o644);
  const zdaj = new Date(odv.zdaj?.() ?? Date.now()).toISOString();
  await zapisiStanje(root, { ...s, v: 1, lastnik: { odtis: b.odtis, mapa, ustvarjen: zdaj }, ci: { odtis: a.odtis, ustvarjen: zdaj } });
  return { mapa, lastnik: { odtis: b.odtis, pot: potB }, ci: { odtis: a.odtis, pot: potA }, novo: true, navodilo: navodiloObnove(b.odtis, potB) };
}

async function javniDel(root: string, ime: "lastnik" | "ci"): Promise<Buffer> {
  return readFile(path.join(mapaZaupno(root), `${ime}.pub.asc`));
}

// --- tar ------------------------------------------------------------------------------------------------------------

/** Vse navadne datoteke pod mapo (relativno); povezave in posebne datoteke so zavrnjene (prekrivalo jih ne nese). */
async function navadneDatoteke(koren: string, rel: string, izid: string[]): Promise<void> {
  const st = await lstat(path.join(koren, rel));
  if (st.isSymbolicLink()) throw new NapakaZaupno(`Povezava ni dovoljena: ${rel}`);
  if (st.isFile()) {
    izid.push(rel);
  } else if (st.isDirectory()) {
    for (const v of (await readdir(path.join(koren, rel))).sort()) await navadneDatoteke(koren, rel ? `${rel}/${v}` : v, izid);
  } else {
    throw new NapakaZaupno(`Ni navadna datoteka: ${rel}`);
  }
  if (izid.length > 20_000) throw new NapakaZaupno("Prevec datotek.");
}

function tarTok(koren: string, datoteke: string[]): { tok: Readable; konec: Promise<number>; ustavi: () => void } {
  const p = spawn("tar", ["-C", koren, "--null", "--no-recursion", "-T", "-", "--sort=name", "--owner=0", "--group=0", "--numeric-owner", "-cf", "-"], {
    stdio: ["pipe", "pipe", "ignore"],
    shell: false,
  });
  p.stdin.end(datoteke.map((d) => `${d}\0`).join(""));
  // takoj v PassThrough: neprebran stdout Node ob izhodu procesa izprazni (flushStdio) in podatki bi se izgubili
  const tok = new PassThrough();
  p.stdout.pipe(tok);
  const konec = new Promise<number>((ok) => p.on("close", (k) => ok(k ?? 1)));
  // naloga 87 (R3-14b): ce gpg pade, tok nima bralca in tar bi ostal blokiran na pisanju (proces z odprto mapo do konca Line)
  const ustavi = () => { tok.destroy(); p.stdout.destroy(); if (p.exitCode === null) p.kill("SIGKILL"); };
  return { tok, konec, ustavi };
}

// --- sifriraj_mapo --------------------------------------------------------------------------------------------------

export async function sifrirajMapo(
  root: string,
  m: { mapa: string; izhod: string; mapaKljucev?: string },
  odv: ZaupnoOdv = {},
): Promise<{ izhod: string; datotek: number; odtis: string; kljuci: IzidKljucev }> {
  const kljuci = await pripraviKljuce(root, { mapa: m.mapaKljucev }, odv);
  const mapa = await realpath(m.mapa);
  if (!(await stat(mapa)).isDirectory()) throw new NapakaZaupno("Na poti ni mapa.");
  const izhod = path.resolve(m.izhod);
  if (!izhod.endsWith(".tar.gpg")) throw new NapakaZaupno("Izhod mora imeti koncnico .tar.gpg.");
  if (znotraj(mapa, await resnicnaPot(izhod))) throw new NapakaZaupno("Izhod ne sme biti v mapi, ki jo sifriram.");
  const kljucevMapa = await resnicnaPot(kljuci.mapa);
  if (znotraj(mapa, kljucevMapa)) throw new NapakaZaupno("Mapa vsebuje lastnikove kljuce; teh Lina ne pakira.");
  if (existsSync(izhod)) throw new NapakaZaupno("Izhod ze obstaja (ne prepisem).");
  const datoteke: string[] = [];
  for (const v of (await readdir(mapa)).sort()) await navadneDatoteke(mapa, v, datoteke);
  const zacasno = `${izhod}.${randomBytes(6).toString("hex")}.zacasno`;
  const t = tarTok(mapa, datoteke);
  try {
    await sifrirajTok(odv, await javniDel(root, "lastnik"), kljuci.lastnik.odtis, t.tok, zacasno).catch((e) => { t.ustavi(); throw e; });
    if ((await t.konec) !== 0) throw new NapakaZaupno("tar ni uspel.");
    // link + unlink: nikoli cez datoteko, ki je nastala vmes (rename bi jo prepisal)
    await link(zacasno, izhod).catch(async (e: NodeJS.ErrnoException) => {
      // FAT/exFAT (USB) nima trdih povezav: rename po ponovni preverbi
      if (e.code !== "EPERM" && e.code !== "ENOTSUP" && e.code !== "EOPNOTSUPP") throw e;
      if (existsSync(izhod)) throw new NapakaZaupno("Izhod je nastal med sifriranjem (ne prepisem).");
      await zamenjajDatoteko(zacasno, izhod);
    });
  } finally {
    await unlink(zacasno).catch(() => undefined);
  }
  return { izhod, datotek: datoteke.length, odtis: kljuci.lastnik.odtis, kljuci };
}

// --- preberi_zaupni_izid ------------------------------------------------------------------------------------------

const NAPACEN_KLJUC = "Kljuca ni mogoce uporabiti: to ni lastnikov zasebni kljuc za izhode Line.";

/**
 * Odsifriranje z lastnikovim zasebnim kljucem, ki ga lastnik da za TO dejanje (pot do datoteke, nikoli besedilo v pogovoru): kljuc se
 * prebere v pomnilnik, uvozi v zacasno zbirko v RAM, po odsifriranju se zbirka izbrise in buffer prepise. Cistopis (samo arhiv tar) gre v
 * lastnikovo mapo izidov pod imenom, ki ga doloci streznik (izid-<sha256>.tar), izid orodja je samo pot in velikost.
 */
export async function preberiZaupniIzid(
  root: string,
  m: { datoteka: string; kljuc: string; izhodnaMapa?: string },
  odv: ZaupnoOdv = {},
): Promise<{ pot: string; velikost: number }> {
  const s = await preberiStanje(root);
  if (!s.lastnik) throw new NapakaZaupno("Lina se nima lastnikovega kljuca za izhode (najprej sifriraj_mapo ali pripravi_zaupno_gradnjo).");
  const datoteka = await realpath(m.datoteka).catch(() => null);
  if (!datoteka || !datoteka.endsWith(".tar.gpg") || !(await stat(datoteka)).isFile()) throw new NapakaZaupno("Sifriran izid mora biti obstojeca datoteka .tar.gpg.");
  const kljucPot = await realpath(m.kljuc).catch(() => null);
  const kst = kljucPot ? await stat(kljucPot).catch(() => null) : null;
  if (!kljucPot || !kst?.isFile() || kst.size > NAJVEC_KLJUCA) throw new NapakaZaupno(NAPACEN_KLJUC);
  const mapa = await preveriLastnikovoMapo(root, m.izhodnaMapa ?? privzetaMapaIzidov(odv.dom ?? homedir()), "Mapa za izid", odv);
  const zgostitev = await new Promise<string>((ok, ne) => {
    const h = createHash("sha256");
    createReadStream(datoteka).on("data", (k) => h.update(k)).on("end", () => ok(h.digest("hex"))).on("error", ne);
  });
  const cilj = path.join(mapa, `izid-${zgostitev.slice(0, 16)}.tar`);
  if (existsSync(cilj)) throw new NapakaZaupno(`Izid ze obstaja: ${cilj} (ne prepisem).`);
  const kljuc = await readFile(kljucPot);
  try {
    if (!ZASEBNI_KLJUC.test(kljuc.toString("latin1"))) throw new NapakaZaupno(NAPACEN_KLJUC);
    await zZacasnoZbirko(odv, async (gpg) => {
      if (!(await uvoziZasebni(gpg, kljuc)).includes(s.lastnik!.odtis)) throw new NapakaZaupno(NAPACEN_KLJUC);
      // delni cistopis (napaka pisanja, ENOSPC, prekinitev) ne ostane: vsaka napaka pobrise ciljno datoteko, ki jo je ustvaril ta klic
      const r = await gpg(["--max-output", String(NAJVEC_IZIDA), "--decrypt", "--", datoteka], { vDatoteko: cilj }).catch(async (e: NodeJS.ErrnoException) => {
        if (e.code !== "EEXIST") await unlink(cilj).catch(() => undefined);
        throw new NapakaZaupno("Odsifriranje ni uspelo (napaka pisanja).");
      });
      if (r.koda !== 0) {
        await unlink(cilj).catch(() => undefined);
        throw new NapakaZaupno("Odsifriranje ni uspelo (datoteka ni za lastnikov kljuc ali je poskodovana).");
      }
    });
  } finally {
    kljuc.fill(0);
  }
  // samo arhiv tar (izhodi gradnje, sifriraj_mapo): drugo (npr. podtaknjena datoteka za javni kljuc) se ne obdrzi
  const f = await open(cilj, "r");
  const glava = Buffer.alloc(8);
  await f.read(glava, 0, 8, 257).finally(() => f.close());
  if (glava.subarray(0, 5).toString("latin1") !== "ustar") {
    await unlink(cilj).catch(() => undefined);
    throw new NapakaZaupno("Odsifrirana vsebina ni arhiv tar; ni shranjena.");
  }
  return { pot: cilj, velikost: (await stat(cilj)).size };
}

// --- kdaj sifrirati -------------------------------------------------------------------------------------------------

/** Lina sama predlaga sifriranje, ko koda vsebuje neobjavljeno ranljivost, kljuce ali kodo, ki je lastnik ne zeli javno (npr. Scit). */
export function kdajSifrirati(datoteke: ReadonlyArray<{ pot: string; vsebina: string }>): { sifriraj: boolean; razlogi: string[] } {
  const razlogi = new Set<string>();
  for (const d of datoteke) {
    if (ZASEBNI_KLJUC.test(d.vsebina) || zakrijZnaneSkrivnosti(d.vsebina) !== d.vsebina) razlogi.add("kljuci ali zetoni v kodi");
    if (/\bCVE-\d{4}-\d{4,}\b|\b(?:ranljivost\w*|vulnerab\w*|exploit\w*|zero-day|0day|neobjavljen\w*)\b/i.test(d.vsebina)) razlogi.add("neobjavljena ranljivost ali izkoriscanje");
    if (/(?:^|[/_.-])(?:scit|ščit|shield)(?:$|[/_.-])/i.test(d.pot)) razlogi.add("koda Scita (lastnik je ne zeli javno)");
    if (/(?:^|\/)\.env(?:\.|$)|\.(?:pem|key|p12|jks|keystore|asc)$/i.test(d.pot)) razlogi.add("datoteka s skrivnostmi");
  }
  return { sifriraj: razlogi.size > 0, razlogi: [...razlogi] };
}

// --- git --------------------------------------------------------------------------------------------------------------

/** git brez kavljev in fsmonitorja repozitorija (repozitorij iz zunanje kode ne sme izvesti svoje kode). */
function git(odv: ZaupnoOdv, mapa: string, args: string[], m: { vhod?: Buffer; najvecIzhoda?: number } = {}) {
  return zazeni(odv.git ?? "git", ["-c", "core.quotePath=false", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "protocol.ext.allow=never", "-c", "log.showSignature=false", ...args], {
    cwd: mapa,
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? homedir(), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" },
    najvecIzhoda: m.najvecIzhoda ?? 64_000_000,
    ...(m.vhod ? { vhod: m.vhod } : {}),
  });
}

/**
 * Lokalna nastavitev repozitorija (lahko iz zunanje kode) sme imeti samo kljuce, ki ne izvedejo ukaza in ne preusmerijo potiska
 * (VARNE_NASTAVITVE vodje: brez core.sshCommand, credential.*, url.*.insteadOf, gpg.*, filter.* ...). Globalna nastavitev je lastnikova.
 */
async function preveriNastavitveRepo(odv: ZaupnoOdv, repo: string): Promise<void> {
  const r = await git(odv, repo, ["config", "--list", "--show-scope", "-z"]);
  if (r.koda !== 0) throw new NapakaZaupno("Nastavitve repozitorija ni mogoce prebrati.");
  const deli = r.izhod.toString("utf8").split("\0");
  for (let i = 0; i + 1 < deli.length; i += 2) {
    const ime = deli[i + 1]!.split("\n")[0] ?? "";
    if ((deli[i] === "local" || deli[i] === "worktree") && !VARNE_NASTAVITVE.test(ime)) throw new NapakaZaupno(`Repozitorij ima nastavitev, ki lahko izvede ukaz ali preusmeri potisk: ${ime.slice(0, 80)}`);
  }
}

async function korenRepozitorija(odv: ZaupnoOdv, mapa: string): Promise<string> {
  const prava = await realpath(mapa);
  const r = await git(odv, prava, ["rev-parse", "--show-toplevel"]);
  if (r.koda !== 0 || (await realpath(r.izhod.toString("utf8").trim()).catch(() => "")) !== prava) throw new NapakaZaupno("Pot ni koren repozitorija git.");
  await preveriNastavitveRepo(odv, prava);
  return prava;
}

/** Noben obstojeci del poti v repozitoriju ni povezava (zapis prek povezave bi sel na tuje mesto). */
async function brezPovezav(repo: string, rel: string): Promise<void> {
  let tren = repo;
  for (const d of rel.split("/")) {
    tren = path.join(tren, d);
    const st = await lstat(tren).catch(() => null);
    if (st?.isSymbolicLink()) throw new NapakaZaupno(`V repozitoriju je povezava namesto datoteke ali mape: ${path.relative(repo, tren)}`);
  }
}

const IME_ODDALJENEGA = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

async function urlOddaljenega(odv: ZaupnoOdv, repo: string, oddaljeni: string): Promise<string> {
  if (!IME_ODDALJENEGA.test(oddaljeni)) throw new NapakaZaupno("Neveljavno ime oddaljenega repozitorija.");
  const r = await git(odv, repo, ["remote", "get-url", "--push", oddaljeni]);
  if (r.koda !== 0) throw new NapakaZaupno(`Oddaljeni repozitorij ${oddaljeni} ne obstaja.`);
  const url = r.izhod.toString("utf8").trim();
  if (!url || url.startsWith("-") || url.includes("::") || /[\u0000-\u001f\u007f]/.test(url)) throw new NapakaZaupno("Naslov oddaljenega repozitorija ni dovoljen.");
  return url;
}

/** URL brez poverilnic (https://zeton@...) za prikaz lastniku. */
const urlZaPrikaz = (url: string) => url.replace(/\/\/[^@/]*@/, "//***@");

// --- pregled pred potiskom ----------------------------------------------------------------------------------------

export type NajdbaPregleda = {
  datoteka: string;
  vrsta:
    | "zasebni kljuc"
    | "skrivnost"
    | "IP naprave"
    | "domaca pot ali ime"
    | "koda iz prekrivala"
    | "nesifrirana zaupna datoteka"
    | "binarna datoteka (ni pregledana)"
    | "prevelika datoteka (ni pregledana)"
    | "spremenjen zaupni tok"
    | "tok bere kljuc A";
  vir: "delovno drevo" | "commit";
  vrstica?: number;
};

const IP_NAPRAVE = /(?<![\d.])(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2})(?![\d.]*\d)/;
const ubezi = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const zgostitevVrstice = (v: string) => sha256(v.trim()).slice(0, 32);

/** Slike in pisave, ki so obicajne v javni kodi (ostala binarna vsebina je najdba). */
function jeZnanaBinarna(buf: Buffer, pot: string): boolean {
  const z = buf.subarray(0, 12);
  const h = z.toString("latin1");
  return (
    h.startsWith("\x89PNG") ||
    h.startsWith("\xff\xd8\xff") ||
    h.startsWith("GIF8") ||
    (h.startsWith("RIFF") && h.slice(8, 12) === "WEBP") ||
    h.startsWith("\x00\x00\x01\x00") ||
    h.startsWith("wOFF") ||
    h.startsWith("wOF2")
  );
}

/**
 * Drug tok v javnem repozitoriju z zaupnim prekrivalom ne sme dosegati okolij in skrivnosti: okolje (v kateri koli obliki), skrivnost
 * razen GITHUB_TOKEN, toJSON(secrets), secrets: inherit ali klic tujega/ponovno uporabnega toka. Hevristika po besedilu (brez razclenjevalnika YAML).
 */
const TOK_S_SKRIVNOSTMI = /\benvironment\b|secrets\s*\.\s*(?!GITHUB_TOKEN\b)[A-Za-z_]|secrets\s*\[|toJSON\(\s*secrets\s*\)|secrets\s*:\s*inherit|\buses\s*:\s*['"]?[^\s'"]*\.github\/workflows\//i;

type KontekstPregleda = { osebno: RegExp | null; prekrivalo: Set<string>; tok: string | null };

function preglejVsebino(datoteka: string, vir: NajdbaPregleda["vir"], buf: Buffer, k: KontekstPregleda, najdbe: NajdbaPregleda[]): void {
  const dodaj = (vrsta: NajdbaPregleda["vrsta"], i?: number) => {
    if (!najdbe.some((n) => n.datoteka === datoteka && n.vrsta === vrsta && n.vir === vir)) najdbe.push({ datoteka, vrsta, vir, ...(i !== undefined ? { vrstica: i + 1 } : {}) });
  };
  if (k.osebno?.test(datoteka)) dodaj("domaca pot ali ime");
  if (buf.length > NAJVEC_PREGLEDA_DATOTEKE) return dodaj("prevelika datoteka (ni pregledana)");
  let besedilo: string;
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)) {
    besedilo = new TextDecoder(buf[0] === 0xff ? "utf-16le" : "utf-16be").decode(buf);
  } else if (buf.subarray(0, 8000).includes(0)) {
    if (!jeZnanaBinarna(buf, datoteka)) return dodaj("binarna datoteka (ni pregledana)");
    // slika ali pisava z znano glavo: vsebina se vseeno preisce (glava je lahko samo preobleka za kodo ali zeton)
    besedilo = buf.toString("latin1");
  } else {
    besedilo = buf.toString("utf8");
  }
  if (datoteka === TOK_ZAUPNE_GRADNJE) {
    if (besedilo !== k.tok) dodaj("spremenjen zaupni tok");
  } else if (/^\.github\/workflows\//.test(datoteka) && TOK_S_SKRIVNOSTMI.test(besedilo)) {
    dodaj("tok bere kljuc A");
  }
  besedilo.split("\n").forEach((v, i) => {
    if (ZASEBNI_KLJUC.test(v)) dodaj("zasebni kljuc", i);
    else if (zakrijZnaneSkrivnosti(v) !== v) dodaj("skrivnost", i);
    if (IP_NAPRAVE.test(v)) dodaj("IP naprave", i);
    if (k.osebno?.test(v)) dodaj("domaca pot ali ime", i);
    if (k.prekrivalo.size && v.trim().length >= 24 && k.prekrivalo.has(zgostitevVrstice(v))) dodaj("koda iz prekrivala", i);
  });
}

/** Zgostitve vrstic zaupnih datotek (dovolj dolge, da niso splosne); shranijo se v stanje, da veljajo tudi, ko datoteke ni vec. */
async function vrsticePrekrivala(repo: string, datoteke: string[]): Promise<string[]> {
  const vrstice = new Set<string>();
  for (const d of datoteke) {
    const buf = await readFile(path.join(repo, d)).catch(() => null);
    if (!buf || buf.length > NAJVEC_PREGLEDA_DATOTEKE || buf.subarray(0, 8000).includes(0)) continue;
    for (const v of buf.toString("utf8").split("\n")) if (v.trim().length >= 24) vrstice.add(zgostitevVrstice(v));
  }
  return [...vrstice];
}

/**
 * Pregled pred potiskom: v nesifriranih datotekah (delovno drevo brez prezrtih in vsi blobi, poti in metapodatki commitov, ki jih CILJ
 * potiska se nima) ne sme biti kode iz prekrivala, zasebnih kljucev, zetonov, IP naprav, domace poti ali imena; zaupni tok mora biti
 * tak, kot ga je pripravila Lina. Kar ni mogoce pregledati, je najdba; napaka git zavrne pregled. Najdba nima vsebine (samo mesto).
 */
export async function preglejPredPotiskom(
  root: string,
  m: { repo: string; zaupne?: string[]; imena?: string[]; oddaljeni?: string; vrh?: string; vrhoviCilja?: string[] },
  odv: ZaupnoOdv = {},
): Promise<{ ok: boolean; najdbe: NajdbaPregleda[]; pregledanih: number }> {
  const repo = await korenRepozitorija(odv, m.repo);
  const oddaljeni = m.oddaljeni ?? "origin";
  if (!IME_ODDALJENEGA.test(oddaljeni)) throw new NapakaZaupno("Neveljavno ime oddaljenega repozitorija.");
  const s = await preberiStanje(root);
  const zapis = s.repozitoriji?.[repo];
  const zaupne = [...new Set([...(m.zaupne ?? []), ...(zapis?.zaupne ?? [])])];
  const dom = odv.dom ?? homedir();
  const uporabnik = odv.uporabnik ?? userInfo().username;
  const osebni = [dom.length > 1 ? ubezi(dom) : null, ...[uporabnik, ...(m.imena ?? [])].filter((x) => x && x.length >= 3).map((x) => `(?<![A-Za-z0-9])${ubezi(x)}(?![A-Za-z0-9])`)].filter(Boolean);
  const zdajsnje: string[] = [];
  for (const z of zaupne) await navadneDatoteke(repo, z, zdajsnje).catch(() => undefined);
  const k: KontekstPregleda = {
    osebno: osebni.length ? new RegExp(osebni.join("|"), "i") : null,
    prekrivalo: new Set([...(zapis?.vrstice ?? []), ...(await vrsticePrekrivala(repo, zdajsnje))]),
    tok: zapis?.skripta && s.lastnik ? tokZaupneGradnje(s.lastnik.odtis, zapis.skripta, (await javniDel(root, "lastnik")).toString("utf8")) : null,
  };
  const najdbe: NajdbaPregleda[] = [];
  const jeZaupna = (d: string) => zaupne.some((z) => d === z || d.startsWith(`${z.replace(/\/+$/, "")}/`));
  let pregledanih = 0;

  // delovno drevo: sledene in nove neprezrte datoteke (zaupna tu = sledena ali neprezrta, torej bi sla nesifrirana v commit)
  const ls = await git(odv, repo, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  if (ls.koda !== 0) throw new NapakaZaupno("git ls-files ni uspel; pregled ni mogoc.");
  for (const d of ls.izhod.toString("utf8").split("\0").filter(Boolean)) {
    if (jeZaupna(d)) {
      najdbe.push({ datoteka: d, vrsta: "nesifrirana zaupna datoteka", vir: "delovno drevo" });
      continue;
    }
    const st = await lstat(path.join(repo, d)).catch(() => null);
    if (!st?.isFile()) continue; // izbrisana v delovnem drevesu ali povezava (povezava nosi samo pot, ta je v commitu)
    if (d === PREKRIVALO) {
      // sifrirano prekrivalo je lahko veliko: samo prvi bajt (paket OpenPGP), vsebine ni smiselno preiskovati
      const f = await open(path.join(repo, d), "r");
      const b = Buffer.alloc(1);
      await f.read(b, 0, 1, 0).finally(() => f.close());
      if ((b[0] ?? 0) < 0x80) najdbe.push({ datoteka: d, vrsta: "nesifrirana zaupna datoteka", vir: "delovno drevo" });
      pregledanih++;
      continue;
    }
    if (st.size > NAJVEC_PREGLEDA_DATOTEKE) {
      najdbe.push({ datoteka: d, vrsta: "prevelika datoteka (ni pregledana)", vir: "delovno drevo" });
      continue;
    }
    preglejVsebino(d, "delovno drevo", await readFile(path.join(repo, d)), k, najdbe);
    pregledanih++;
  }

  // commiti, ki jih cilj potiska se nima (vsi, ce cilja se ni): blobi, poti in metapodatki (avtor, e-naslov, sporocilo)
  if ((await git(odv, repo, ["rev-parse", "--verify", "-q", "HEAD"])).koda === 0) {
    // pri potisku: dejanski vrhovi cilja (ls-remote), ki obstajajo lokalno; sicer lokalne sledilne veje cilja (samo za pripravo)
    const vrh = m.vrh ?? "HEAD";
    const obseg = m.vrhoviCilja ? ["--stdin"] : [vrh, "--not", `--remotes=${oddaljeni}`];
    const vhodObsega = m.vrhoviCilja ? Buffer.from([vrh, ...m.vrhoviCilja.map((x) => `^${x}`)].join("\n") + "\n") : undefined;
    const objekti = await git(odv, repo, ["rev-list", "--objects", ...obseg], vhodObsega ? { vhod: vhodObsega } : {});
    if (objekti.koda !== 0) throw new NapakaZaupno("git rev-list ni uspel; pregled ni mogoc.");
    const poti = new Map<string, string>();
    for (const v of objekti.izhod.toString("utf8").split("\n")) {
      const i = v.indexOf(" ");
      if (i > 0) poti.set(v.slice(0, i), v.slice(i + 1));
    }
    if (poti.size) {
      const vrsteObj = await git(odv, repo, ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], { vhod: Buffer.from([...poti.keys()].join("\n") + "\n") });
      if (vrsteObj.koda !== 0) throw new NapakaZaupno("git cat-file ni uspel; pregled ni mogoc.");
      for (const v of vrsteObj.izhod.toString("utf8").split("\n")) {
        const [sha, tip, vel] = v.split(" ");
        if (!sha || tip !== "blob") continue;
        const d = poti.get(sha)!;
        if (jeZaupna(d)) {
          najdbe.push({ datoteka: d, vrsta: "nesifrirana zaupna datoteka", vir: "commit" });
          continue;
        }
        if (d === PREKRIVALO) {
          const blob = await git(odv, repo, ["cat-file", "blob", sha], { najvecIzhoda: NAJVEC_PREKRIVALA });
          if (blob.koda !== 0) najdbe.push({ datoteka: d, vrsta: "prevelika datoteka (ni pregledana)", vir: "commit" });
          else if ((blob.izhod[0] ?? 0) < 0x80) najdbe.push({ datoteka: d, vrsta: "nesifrirana zaupna datoteka", vir: "commit" });
          pregledanih++;
          continue;
        }
        if (Number(vel) > NAJVEC_PREGLEDA_DATOTEKE) {
          najdbe.push({ datoteka: d, vrsta: "prevelika datoteka (ni pregledana)", vir: "commit" });
          continue;
        }
        const blob = await git(odv, repo, ["cat-file", "blob", sha]);
        if (blob.koda !== 0) throw new NapakaZaupno("git cat-file ni uspel; pregled ni mogoc.");
        preglejVsebino(d, "commit", blob.izhod, k, najdbe);
        pregledanih++;
      }
    }
    const dnevnik = await git(odv, repo, ["log", "--format=%H%x00%an%n%ae%n%cn%n%ce%n%B%x00", ...obseg], vhodObsega ? { vhod: vhodObsega } : {});
    if (dnevnik.koda !== 0) throw new NapakaZaupno("git log ni uspel; pregled ni mogoc.");
    const deli = dnevnik.izhod.toString("utf8").split("\0");
    for (let i = 0; i + 1 < deli.length; i += 2) {
      const sha = deli[i]!.trim();
      if (sha) preglejVsebino(`commit ${sha.slice(0, 12)}`, "commit", Buffer.from(deli[i + 1]!), k, najdbe);
    }
  }
  return { ok: najdbe.length === 0, najdbe, pregledanih };
}

// --- pripravi_zaupno_gradnjo --------------------------------------------------------------------------------------

/**
 * Tok po vzorcu zaupna-webkit.yml: samo rocni zagon s privzete veje in od lastnika, bash eksplicitno, kljuc A samo v env koraka
 * prekrivala, gradnja kot loceni uporabnik brez sudo (ne more spremeniti gpg, tar, datotek ukazov toka in izhodov), celoten izpis gradnje
 * samo v sifriranem artefaktu (javno samo izid), lastnikov javni kljuc dobesedno v toku in preverjen po odtisu, nalaganje samo, ce je
 * korak izhodov uspel (podtaknjen cistopis se ne objavi).
 */
export function tokZaupneGradnje(odtisLastnika: string, skripta: string, javniLastnika: string): string {
  if (!ODTIS.test(odtisLastnika)) throw new NapakaZaupno("Neveljaven odtis.");
  if (!VARNA_REL.test(skripta) || skripta.split("/").some((d) => d === ".." || d.startsWith("."))) throw new NapakaZaupno("Neveljavna pot skripte gradnje.");
  const javni = javniLastnika.replace(/\r/g, "");
  if (!JAVNI_KLJUC.test(javni) || javni.includes("KLJUC_LASTNIKA")) throw new NapakaZaupno("Neveljaven javni kljuc lastnika.");
  const javniVToku = javni.trimEnd().split("\n").map((v) => `          ${v}`.trimEnd()).join("\n");
  // samo lastnik repozitorija (kot vzorec): spremenljivke repozitorija lahko nastavi vsak sodelavec, zato niso dokaz identitete
  const pogoj = "${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner }}";
  return `name: Zaupna gradnja (Lina)
# Pripravila Lina (naloga 45). Neobjavljeno delo je SAMO v zaupno/prekrivalo.tar.gpg (kljuc A: skrivnost ZAUPNO_KLJUC v okolju
# zaupno, ki mora biti omejeno na privzeto vejo). Izhodi in dnevniki so sifrirani za lastnikov kljuc (odtis spodaj); tekac jih ne more
# prebrati. Javni dnevnik ima samo izide korakov. Gradnja tece kot uporabnik graditelj brez sudo. Spremembe tega toka in zaupno/ gredo
# samo prek lastnika. Preostalo tveganje: med gradnjo je prekrivalo odsifrirano in koda gradnje ga lahko bere (in poslje po omrezju).
on:
  workflow_dispatch:
permissions:
  contents: read
defaults:
  run:
    shell: bash
concurrency:
  group: zaupna-gradnja-lina
  cancel-in-progress: false
jobs:
  gradnja:
    environment: zaupno
    if: ${pogoj}
    runs-on: ubuntu-24.04
    timeout-minutes: 120
    env:
      ZAUPNO_GRADITELJ_DOM: /home/graditelj
    steps:
      - uses: actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0
        with:
          persist-credentials: false
      - name: Zaupno prekrivalo (kljuc A samo v tem koraku)
        env:
          ZAUPNO_KLJUC: \${{ secrets.ZAUPNO_KLJUC }}
        run: |
          set -euo pipefail
          H="$(mktemp -d /dev/shm/zaupno-XXXXXX)"; chmod 700 "$H"
          trap 'gpgconf --homedir "$H" --kill all >/dev/null 2>&1 || true; rm -rf "$H"' EXIT
          printf '%s\\n' "$ZAUPNO_KLJUC" | gpg --homedir "$H" --batch --quiet --import >/dev/null 2>&1 || { echo "::error::uvoz kljuca A ni uspel"; exit 1; }
          gpg --homedir "$H" --batch --quiet --decrypt zaupno/prekrivalo.tar.gpg 2>/dev/null | tar -x --no-same-owner -f - || { echo "::error::prekrivalo se ni odsifriralo"; exit 1; }
          echo "prekrivalo razpakirano"
      - name: Gradnja kot graditelj brez sudo (celoten izpis samo v sifriranem dnevniku)
        id: gradnja
        run: |
          set -euo pipefail
          G="$ZAUPNO_GRADITELJ_DOM"
          sudo useradd --create-home --home-dir "$G" --shell /bin/bash graditelj
          sudo install -d -o graditelj -g graditelj -m 700 "$G/delo" "$G/izdelki"
          sudo cp -a "$GITHUB_WORKSPACE/." "$G/delo/"
          sudo chown -R graditelj:graditelj "$G/delo"
          mkdir -p "$RUNNER_TEMP/dnevniki" "$RUNNER_TEMP/izdelki"
          if sudo -u graditelj -H env -i PATH=/usr/local/bin:/usr/bin:/bin HOME="$G" ZAUPNO_IZHOD="$G/izdelki" bash -c 'cd "$HOME/delo" && exec bash -- ./${skripta}' > "$RUNNER_TEMP/dnevniki/gradnja.txt" 2>&1 < /dev/null; then rc=0; else rc=$?; fi
          sudo pkill -KILL -u graditelj >/dev/null 2>&1 || true
          # izdelki: samo navadne datoteke in mape brez nove vrstice v imenu (imena doloca graditelj; javni dnevnik brez stderr)
          if [ -n "$(sudo find "$G/izdelki" -mindepth 1 \\( \\( ! -type f ! -type d \\) -o -name $'*\\n*' \\) -print -quit 2>/dev/null)" ]; then echo "::error::izdelki vsebujejo povezave ali posebne datoteke"; exit 1; fi
          sudo cp -r "$G/izdelki/." "$RUNNER_TEMP/izdelki/" >/dev/null 2>&1 || { echo "::error::izdelkov ni bilo mogoce prenesti"; exit 1; }
          sudo chown -R "$(id -u):$(id -g)" "$RUNNER_TEMP/izdelki" >/dev/null 2>&1
          echo "izid gradnje: $rc (celoten dnevnik je v sifriranem artefaktu)"
          exit "$rc"
      - name: Izhodi sifrirani za lastnika (tekac jih ne more prebrati)
        id: izhodi
        if: \${{ always() }}
        run: |
          set -euo pipefail
          H="$(mktemp -d /dev/shm/izhodi-XXXXXX)"; chmod 700 "$H"
          trap 'gpgconf --homedir "$H" --kill all >/dev/null 2>&1 || true; rm -rf "$H"' EXIT
          cat > "$H/lastnik.asc" <<'KLJUC_LASTNIKA'
${javniVToku}
          KLJUC_LASTNIKA
          gpg --homedir "$H" --batch --quiet --no-options --import "$H/lastnik.asc" >/dev/null 2>&1
          if ! gpg --homedir "$H" --batch --no-options --with-colons --list-keys ${odtisLastnika} 2>/dev/null | grep -qx 'fpr:::::::::${odtisLastnika}:'; then echo "::error::odtis lastnikovega kljuca se ne ujema"; exit 1; fi
          mkdir -m 700 "$RUNNER_TEMP/izhod"
          mkdir -p "$RUNNER_TEMP/dnevniki" "$RUNNER_TEMP/izdelki"
          tar -C "$RUNNER_TEMP" -cf - dnevniki izdelki 2>/dev/null | gpg --homedir "$H" --batch --quiet --no-options --trust-model always --encrypt -r ${odtisLastnika} -o "$RUNNER_TEMP/izhod/izhodi.tar.gpg" 2>/dev/null
          (cd "$RUNNER_TEMP/izhod" && sha256sum -- izhodi.tar.gpg > SHA256SUMS)
          echo "sifriranih datotek: 1"
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        if: \${{ always() && steps.izhodi.outcome == 'success' }}
        with:
          name: zaupno-izhodi
          path: |
            \${{ runner.temp }}/izhod/izhodi.tar.gpg
            \${{ runner.temp }}/izhod/SHA256SUMS
          if-no-files-found: error
          compression-level: 0
          retention-days: 7
`;
}

const OZNAKA_GITIGNORE = "# Lina: zaupne datoteke (samo v zaupno/prekrivalo.tar.gpg)";

export async function pripraviZaupnoGradnjo(
  root: string,
  m: { repo: string; zaupne: string[]; skripta: string; mapaKljucev?: string; imena?: string[] },
  odv: ZaupnoOdv = {},
): Promise<{ prekrivalo: string; tok: string; datotek: number; skriptaSha256: string | null; kljuci: IzidKljucev; pregled: Awaited<ReturnType<typeof preglejPredPotiskom>>; predlog: ReturnType<typeof kdajSifrirati> }> {
  const repo = await korenRepozitorija(odv, m.repo);
  if (!Array.isArray(m.zaupne) || !m.zaupne.length || m.zaupne.length > NAJVEC_ZAUPNIH) throw new NapakaZaupno("Seznam zaupnih datotek je prazen ali predolg.");
  const zaupne = [...new Set(m.zaupne.map((z) => String(z).replace(/\/+$/, "")))];
  for (const z of zaupne) {
    if (!VARNA_REL.test(z) || z.split("/").some((d) => d === ".." || d === "" || d.startsWith(".")) || /^zaupno(?:\/|$)/.test(z)) {
      throw new NapakaZaupno(`Neveljavna zaupna pot: ${z}`);
    }
    // vsak del poti brez povezave: realpath mora biti natanko pot v repozitoriju (povezava data -> ~/.ssh bi sicer sla v prekrivalo)
    const prava = await realpath(path.join(repo, z)).catch(() => null);
    if (prava !== path.join(repo, z)) throw new NapakaZaupno(`Zaupna pot ne obstaja ali vsebuje povezavo: ${z}`);
  }
  const kljuci = await pripraviKljuce(root, { mapa: m.mapaKljucev }, odv);
  if (znotraj(repo, await resnicnaPot(kljuci.mapa))) throw new NapakaZaupno("Mapa kljucev je v repozitoriju.");
  const datoteke: string[] = [];
  for (const z of zaupne) await navadneDatoteke(repo, z, datoteke);
  const tok = tokZaupneGradnje(kljuci.lastnik.odtis, m.skripta, (await javniDel(root, "lastnik")).toString("utf8"));
  for (const rel of [PREKRIVALO, TOK_ZAUPNE_GRADNJE, ".gitignore"]) await brezPovezav(repo, rel);

  await mkdir(path.join(repo, "zaupno"), { recursive: true });
  const prekrivalo = path.join(repo, PREKRIVALO);
  const zacasno = `${prekrivalo}.${randomBytes(6).toString("hex")}.zacasno`;
  const t = tarTok(repo, datoteke);
  try {
    await sifrirajTok(odv, await javniDel(root, "ci"), kljuci.ci.odtis, t.tok, zacasno);
    if ((await t.konec) !== 0) throw new NapakaZaupno("tar ni uspel.");
    await zamenjajDatoteko(zacasno, prekrivalo);
  } catch (e) {
    await unlink(zacasno).catch(() => undefined);
    throw e;
  }
  await mkdir(path.join(repo, ".github", "workflows"), { recursive: true });
  await zapisiAtomarno(path.join(repo, TOK_ZAUPNE_GRADNJE), tok, 0o644);

  // zaupne datoteke v .gitignore (nikoli nesifrirane v commit)
  const gi = path.join(repo, ".gitignore");
  const obstojece = (await readFile(gi, "utf8").catch(() => "")).split("\n");
  const manjkajo = zaupne.map((z) => `/${z}`).filter((z) => !obstojece.includes(z));
  if (manjkajo.length) {
    const glava = obstojece.includes(OZNAKA_GITIGNORE) ? [] : [OZNAKA_GITIGNORE];
    const prej = obstojece.join("\n");
    await zapisiAtomarno(gi, `${prej}${prej && !prej.endsWith("\n") ? "\n" : ""}${[...glava, ...manjkajo].join("\n")}\n`, 0o644);
  }

  // stanje: unija zaupnih poti in zgostitev vrstic (nikoli manj kot prej: pregled velja tudi za prejsnja prekrivala)
  await vVrsti(root, async () => {
    const s = await preberiStanje(root);
    const prej = s.repozitoriji?.[repo];
    const zapis: ZapisRepozitorija = {
      zaupne: [...new Set([...(prej?.zaupne ?? []), ...zaupne])],
      skripta: m.skripta,
      vrstice: [...new Set([...(prej?.vrstice ?? []), ...(await vrsticePrekrivala(repo, datoteke))])],
    };
    await zapisiStanje(root, { ...s, repozitoriji: { ...(s.repozitoriji ?? {}), [repo]: zapis } });
  });

  const vsebine: { pot: string; vsebina: string }[] = [];
  for (const d of datoteke.slice(0, 2000)) {
    const buf = await readFile(path.join(repo, d)).catch(() => null);
    if (buf && buf.length <= NAJVEC_PREGLEDA_DATOTEKE) vsebine.push({ pot: d, vsebina: buf.toString("utf8") });
  }
  const skriptaBuf = await readFile(path.join(repo, m.skripta)).catch(() => null);
  const pregled = await preglejPredPotiskom(root, { repo, zaupne, imena: m.imena }, odv);
  return {
    prekrivalo,
    tok: path.join(repo, TOK_ZAUPNE_GRADNJE),
    datotek: datoteke.length,
    skriptaSha256: skriptaBuf ? sha256(skriptaBuf) : null,
    kljuci,
    pregled,
    predlog: kdajSifrirati(vsebine),
  };
}

// --- lastnikov »da«: predlog z zgostitvijo ----------------------------------------------------------------------

export type Dejanje =
  | { vrsta: "potisk"; repo: string; oddaljeni: string; url: string; veja: string; commit: string }
  | { vrsta: "skrivnost"; repozitorij: string; okolje: string; ime: string; odtis: string };

type Predlog = { id: string; nakljucno: string; zgostitev: string; dejanje: Dejanje; potece: number };

const zgostitevDejanja = (nakljucno: string, d: Dejanje) => createHash("sha256").update(nakljucno).update("\0").update(JSON.stringify(d)).digest("hex");

async function preberiPredloge(root: string, zdaj: number): Promise<Predlog[]> {
  const surovo = await readFile(path.join(mapaZaupno(root), DATOTEKA_PREDLOGOV), "utf8").catch(() => "[]");
  return (JSON.parse(surovo) as Predlog[]).filter((p) => p.potece > zdaj);
}

const IME_VEJE = /^(?!.*\.\.)(?![/-])(?!.*\/$)(?!.*\.lock$)[A-Za-z0-9._/-]{1,200}$/;
const REPOZITORIJ = /^(?!\.{1,2}\/)[A-Za-z0-9_.-]{1,100}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
const IME_SKRIVNOSTI = /^[A-Z_][A-Z0-9_]{0,63}$/;
const IME_OKOLJA = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,64}$/;

/**
 * Predlog dejanja za lastnika. Vrne opis (lastnik ga vidi) in zgostitev, ki jo sme dobiti SAMO lastnikov vmesnik (ne model, ne izid
 * orodja): dejanje se izvede samo z isto zgostitvijo, enkrat, v 10 min. Nakljucni del je samo v mapi podatkov Line, zato zgostitve ni
 * mogoce izracunati vnaprej. Naloga 44: klicatelj, ki zgostitev preda modelu, potrditev izniči.
 */
export async function predlagajDejanje(
  root: string,
  vhod: { vrsta: "potisk"; repo: string; veja: string; oddaljeni?: string } | { vrsta: "skrivnost"; repozitorij: string; okolje?: string; ime?: string },
  odv: ZaupnoOdv = {},
): Promise<{ id: string; zgostitev: string; opis: string }> {
  let d: Dejanje;
  if (vhod.vrsta === "potisk") {
    const repo = await korenRepozitorija(odv, vhod.repo);
    const oddaljeni = vhod.oddaljeni ?? "origin";
    if (!IME_VEJE.test(vhod.veja)) throw new NapakaZaupno("Neveljavno ime veje.");
    const url = await urlOddaljenega(odv, repo, oddaljeni);
    const r = await git(odv, repo, ["rev-parse", "--verify", "HEAD^{commit}"]);
    if (r.koda !== 0) throw new NapakaZaupno("Repozitorij nima commita.");
    d = { vrsta: "potisk", repo, oddaljeni, url, veja: vhod.veja, commit: r.izhod.toString("utf8").trim() };
    // naloga 49: vrata ze ob predlogu (lastnik ne potrdi potiska, ki bi ga koda nato zavrnila)
    const v = await vrataPotiska(root, d.commit, odv);
    if (v) throw new NapakaZaupno(`Potisk zaupne kode gre skozi ista vrata kot gradnja: ${v}`);
  } else {
    const s = await preberiStanje(root);
    if (!s.ci) throw new NapakaZaupno("Kljuca A se ni (najprej pripravi_zaupno_gradnjo).");
    const okolje = vhod.okolje ?? "zaupno";
    const ime = vhod.ime ?? "ZAUPNO_KLJUC";
    if (!REPOZITORIJ.test(vhod.repozitorij) || !IME_OKOLJA.test(okolje) || !IME_SKRIVNOSTI.test(ime)) throw new NapakaZaupno("Neveljaven repozitorij, okolje ali ime skrivnosti.");
    d = { vrsta: "skrivnost", repozitorij: vhod.repozitorij, okolje, ime, odtis: s.ci.odtis };
  }
  return vVrsti(root, async () => {
    const zdaj = odv.zdaj?.() ?? Date.now();
    const id = randomBytes(8).toString("hex");
    const nakljucno = randomBytes(32).toString("hex");
    const zgostitev = zgostitevDejanja(nakljucno, d);
    const predlogi = [...(await preberiPredloge(root, zdaj)), { id, nakljucno, zgostitev, dejanje: d, potece: zdaj + ROK_PREDLOGA_MS }];
    await zapisiAtomarno(path.join(await pripraviMapoZaupno(root), DATOTEKA_PREDLOGOV), JSON.stringify(predlogi));
    const opis =
      d.vrsta === "potisk"
        ? `Potisk commita ${d.commit.slice(0, 12)} iz ${d.repo} na ${urlZaPrikaz(d.url)} (${d.oddaljeni}), veja ${d.veja} (brez --force; pred potiskom pregled nesifriranih datotek).`
        : `Nastavitev skrivnosti ${d.ime} v okolju ${d.okolje} repozitorija ${d.repozitorij} (kljuc A, odtis ${d.odtis}); okolje mora biti omejeno na veje, vrednost gre v gh prek stdin.`;
    return { id, zgostitev, opis };
  });
}

/** Porabi predlog (enkratno): brez ujemajoce zgostitve, po roku ali za drugo vrsto dejanja = zavrnitev. */
async function porabiPredlog(root: string, potrditev: unknown, vrsta: Dejanje["vrsta"], odv: ZaupnoOdv): Promise<Dejanje> {
  const p = potrditev as { id?: unknown; zgostitev?: unknown } | null | undefined;
  if (!p || typeof p.id !== "string" || typeof p.zgostitev !== "string") throw new NapakaZaupno("Brez lastnikovega izrecnega da (potrditev predloga) tega ne naredim.");
  return vVrsti(root, async () => {
    const zdaj = odv.zdaj?.() ?? Date.now();
    const predlogi = await preberiPredloge(root, zdaj);
    const i = predlogi.findIndex((x) => x.id === p.id);
    const pr = i >= 0 ? predlogi[i]! : null;
    const prava = pr ? zgostitevDejanja(pr.nakljucno, pr.dejanje) : "";
    if (!pr || pr.zgostitev !== prava || p.zgostitev !== prava || pr.dejanje.vrsta !== vrsta) {
      throw new NapakaZaupno("Potrditev ne ustreza predlogu, ki ga je lastnik videl (ali je potekla); dejanje zavrnjeno.");
    }
    predlogi.splice(i, 1);
    await zapisiAtomarno(path.join(await pripraviMapoZaupno(root), DATOTEKA_PREDLOGOV), JSON.stringify(predlogi));
    return pr.dejanje;
  });
}

/** Potisk samo s potrditvijo, samo potrjen commit na potrjen URL, brez --force in kavljev, samo ce pregled pred potiskom nima najdb. */
export async function potisniZaupno(root: string, potrditev: unknown, odv: ZaupnoOdv = {}, imena?: string[]): Promise<{ veja: string; commit: string }> {
  const d = await porabiPredlog(root, potrditev, "potisk", odv);
  if (d.vrsta !== "potisk") throw new NapakaZaupno("Napacna vrsta dejanja.");
  await preveriNastavitveRepo(odv, d.repo);
  const zdaj = await git(odv, d.repo, ["rev-parse", "--verify", "HEAD^{commit}"]);
  if (zdaj.izhod.toString("utf8").trim() !== d.commit) throw new NapakaZaupno("Veja se je od predloga premaknila; lastnik je potrdil drug commit.");
  if ((await urlOddaljenega(odv, d.repo, d.oddaljeni)) !== d.url) throw new NapakaZaupno("Naslov oddaljenega repozitorija se je od predloga spremenil.");
  // naloga 49: ista vrata kot navadna gradnja tudi ob izvedbi (pregled kode ali tek sta lahko medtem razveljavljena)
  const vrata = await vrataPotiska(root, d.commit, odv);
  if (vrata) throw new NapakaZaupno(`Potisk zaupne kode gre skozi ista vrata kot gradnja: ${vrata}`);
  // nastavitev se je lahko spremenila po predlogu (agent, zunanja koda): preveri pred vsakim ukazom, ki gre na omrezje
  await preveriNastavitveRepo(odv, d.repo);
  // lokalne sledilne veje lahko lazejo (podtaknjene ali zastarele): pregled od dejanskih vrhov cilja, ki jih lokalno imamo
  const ls = await git(odv, d.repo, ["ls-remote", "--", d.url]);
  if (ls.koda !== 0) throw new NapakaZaupno("Oddaljenega repozitorija ni mogoce prebrati (ls-remote); potisk ni varen.");
  const kandidati = [...new Set(ls.izhod.toString("utf8").split("\n").map((v) => v.split("\t")[0] ?? "").filter((x) => /^[0-9a-f]{40,64}$/.test(x)))];
  const vrhovi: string[] = [];
  if (kandidati.length) {
    const r = await git(odv, d.repo, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], { vhod: Buffer.from(kandidati.map((x) => `${x}^{commit}`).join("\n") + "\n") });
    for (const v of r.izhod.toString("utf8").split("\n")) if (/^[0-9a-f]{40,64} commit$/.test(v)) vrhovi.push(v.split(" ")[0]!);
  }
  const pregled = await preglejPredPotiskom(root, { repo: d.repo, imena, oddaljeni: d.oddaljeni, vrh: d.commit, vrhoviCilja: vrhovi }, odv);
  if (!pregled.ok) throw new NapakaZaupno(`Pregled pred potiskom je nasel ${pregled.najdbe.length} tezav: ${pregled.najdbe.map((n) => `${n.datoteka} (${n.vrsta})`).join(", ")}`);
  await preveriNastavitveRepo(odv, d.repo);
  const r = await git(odv, d.repo, ["push", "--porcelain", "--no-verify", "--", d.url, `${d.commit}:refs/heads/${d.veja}`]);
  if (r.koda !== 0) throw new NapakaZaupno("git push ni uspel (brez --force; preveri vejo na oddaljenem repozitoriju).");
  return { veja: d.veja, commit: d.commit };
}

/**
 * Kljuc A v skrivnost okolja GitHub: samo s potrditvijo; okolje mora imeti omejitev vej (sicer ga bere vsaka veja); datoteka mora
 * vsebovati natanko kljuc A (preverjen po odtisu); v gh gre SAMO prek stdin iz gpg izvozen kljuc A (nikoli argument, okolje ali cela
 * datoteka). Bufferji se po uporabi prepisejo.
 */
export async function nastaviSkrivnostCI(root: string, potrditev: unknown, m: { kljuc?: string } = {}, odv: ZaupnoOdv = {}): Promise<{ repozitorij: string; okolje: string; ime: string }> {
  const d = await porabiPredlog(root, potrditev, "skrivnost", odv);
  if (d.vrsta !== "skrivnost") throw new NapakaZaupno("Napacna vrsta dejanja.");
  const s = await preberiStanje(root);
  if (!s.lastnik || !s.ci || s.ci.odtis !== d.odtis) throw new NapakaZaupno("Kljuc A se je od predloga spremenil.");
  // gh dobi samo, kar potrebuje za prijavo (zbirka kljucev seje, zeton), ne okolja streznika Line
  const ghEnv: NodeJS.ProcessEnv = { GH_PROMPT_DISABLED: "1", NO_COLOR: "1", LC_ALL: "C" };
  for (const k of ["PATH", "HOME", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GH_HOST", "GH_CONFIG_DIR", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR"]) if (process.env[k]) ghEnv[k] = process.env[k];
  const api = async (pot: string): Promise<unknown> => {
    const r = await zazeni(odv.gh ?? "gh", ["api", "--", pot], { env: ghEnv, rokMs: 60_000 });
    if (r.koda !== 0) return null;
    try {
      return JSON.parse(r.izhod.toString("utf8"));
    } catch {
      return null;
    }
  };
  // okolje mora biti omejeno na NATANKO privzeto vejo (pravilo po imenu); sicer kljuc A dobi tok s katerekoli veje
  const privzeta = ((await api(`repos/${d.repozitorij}`)) as { default_branch?: unknown } | null)?.default_branch;
  const politika = ((await api(`repos/${d.repozitorij}/environments/${d.okolje}`)) as { deployment_branch_policy?: { custom_branch_policies?: unknown } | null } | null)?.deployment_branch_policy;
  const pravila = ((await api(`repos/${d.repozitorij}/environments/${d.okolje}/deployment-branch-policies`)) as { branch_policies?: { name?: unknown; type?: unknown }[] } | null)?.branch_policies;
  const omejeno =
    typeof privzeta === "string" && politika?.custom_branch_policies === true && Array.isArray(pravila) && pravila.length === 1 && pravila[0]!.name === privzeta && (pravila[0]!.type ?? "branch") === "branch";
  if (!omejeno) throw new NapakaZaupno(`Okolje ${d.okolje} v ${d.repozitorij} ne obstaja ali ni omejeno na natanko privzeto vejo; kljuca A ne nastavim (nastavi pravilo veje za privzeto vejo).`);
  const pot = await realpath(m.kljuc ?? path.join(s.lastnik.mapa, IME_ZASEBNEGA_A)).catch(() => null);
  const st = pot ? await stat(pot) : null;
  if (!pot || !st?.isFile() || st.size > NAJVEC_KLJUCA) throw new NapakaZaupno("Datoteke s kljucem A ni (lastnik jo hrani; podaj pot).");
  const kljuc = await readFile(pot);
  try {
    if (!ZASEBNI_KLJUC.test(kljuc.toString("latin1"))) throw new NapakaZaupno("Datoteka ni zasebni kljuc.");
    await zZacasnoZbirko(odv, async (gpg) => {
      const odtisi = await uvoziZasebni(gpg, kljuc);
      if (odtisi.length !== 1 || odtisi[0] !== d.odtis) throw new NapakaZaupno("Datoteka ni (samo) kljuc A te Line (odtis se ne ujema ali je v njej vec kljucev).");
      const izvoz = await gpg(["--pinentry-mode", "loopback", "--passphrase", "", "--armor", "--export-secret-keys", d.odtis]);
      try {
        if (izvoz.koda !== 0) throw new NapakaZaupno("Izvoz kljuca A ni uspel.");
        const r = await zazeni(odv.gh ?? "gh", ["secret", "set", d.ime, "--env", d.okolje, "-R", d.repozitorij], { env: ghEnv, vhod: izvoz.izhod, rokMs: 60_000 });
        if (r.koda !== 0) throw new NapakaZaupno("gh secret set ni uspel.");
      } finally {
        izvoz.izhod.fill(0);
      }
    });
  } finally {
    kljuc.fill(0);
  }
  return { repozitorij: d.repozitorij, okolje: d.okolje, ime: d.ime };
}

// --- orodja asistentke --------------------------------------------------------------------------------------------

type PreveriPot = (root: string, surova: unknown, nacin: "beri" | "pisi") => Promise<{ pot: string } | { napaka: string }>;

const napaka = (n: string) => ({ ok: false as const, napaka: n });
const sporocilo = (e: unknown) => (e instanceof NapakaZaupno ? e.message : "Napaka pri sifriranju (podrobnosti niso prikazane, ker lahko vsebujejo zaupne podatke).");
const BREZ_POTRDITVE = "Brez lastnikove potrditve tega klica ne sifriram in ne odsifriram.";

/** Tanka orodja za orkestratorja; vsa pisejo, zato vedno z lastnikovo potrditvijo. Potisk in skrivnost NISTA orodji modela (glej predlagajDejanje). */
export function orodjaZaupno(root: string, dovoljenaPot: PreveriPot, odv: ZaupnoOdv = {}): OrodjeOrkestratorja[] {
  return [
    {
      razred: "pisanje",
      potrditev: true,
      definicija: {
        ime: "sifriraj_mapo",
        opis:
          "Zapakira mapo (tar) in jo sifrira za lastnikov javni kljuc (gpg). Ob prvi rabi ustvari lastnikov par kljucev: zasebni del gre SAMO v " +
          "lastnikovo mapo kljucev (~/Dokumenti/Lina-kljuci, dovoljenja 600; drugo mapo lahko izbere samo lastnik v vmesniku), Lina ga ne obdrzi. Izid: pot, " +
          "odtis, navodilo za obnovo. Zasebnega kljuca nikoli ne izpisi, ne posiljaj in ne prosi lastnika, naj ga prilepi v pogovor.",
        parametri: {
          type: "object",
          properties: { mapa: { type: "string", maxLength: 512 }, izhod: { type: "string", maxLength: 512 } },
          required: ["mapa", "izhod"],
        },
      },
      izvedi: async (a, k) => {
        if (k.potrjeno !== true) return napaka(BREZ_POTRDITVE);
        const p = await dovoljenaPot(root, a.mapa, "beri");
        if ("napaka" in p) return napaka(p.napaka);
        const iz = await dovoljenaPot(root, a.izhod, "pisi");
        if ("napaka" in iz) return napaka(`Izhod: ${iz.napaka}`);
        try {
          const r = await sifrirajMapo(root, { mapa: p.pot, izhod: iz.pot }, odv);
          return { ok: true, rezultat: `Sifrirano: ${r.izhod} (${r.datotek} datotek, prejemnik odtis ${r.odtis}).${besediloNovihKljucev(r.kljuci)}` };
        } catch (e) {
          return napaka(sporocilo(e));
        }
      },
    },
    {
      razred: "pisanje",
      potrditev: true,
      definicija: {
        ime: "pripravi_zaupno_gradnjo",
        opis:
          "Pripravi zaupno gradnjo v JAVNEM repozitoriju po vzorcu Safeer-gradnja-javna: nastete zaupne datoteke sifrira v zaupno/prekrivalo.tar.gpg " +
          "(kljuc A za CI), doda tok .github/workflows/zaupna-gradnja.yml (bash, gradnja brez sudo, dnevniki in izhodi sifrirani za lastnikov kljuc, " +
          "javno samo izidi), zaupne datoteke doda v .gitignore in pregleda nesifrirane datoteke (prekrivalo, kljuci, IP naprav, ime, domaca pot). " +
          "Sifriranje predlagaj, ko koda vsebuje neobjavljeno ranljivost, kljuce ali kodo, ki je lastnik ne zeli javno (npr. Scit). Ne potiska in ne " +
          "nastavlja skrivnosti: to sta lastnikova potrditev predloga.",
        parametri: {
          type: "object",
          properties: {
            repo: { type: "string", maxLength: 512 },
            zaupne: { type: "array", items: { type: "string", maxLength: 255 }, maxItems: NAJVEC_ZAUPNIH },
            skripta: { type: "string", maxLength: 255 },
          },
          required: ["repo", "zaupne", "skripta"],
        },
      },
      izvedi: async (a, k) => {
        if (k.potrjeno !== true) return napaka(BREZ_POTRDITVE);
        const p = await dovoljenaPot(root, a.repo, "pisi");
        if ("napaka" in p) return napaka(p.napaka);
        try {
          const r = await pripraviZaupnoGradnjo(
            root,
            { repo: p.pot, zaupne: Array.isArray(a.zaupne) ? a.zaupne.map(String) : [], skripta: String(a.skripta ?? "") },
            odv,
          );
          const najdbe = r.pregled.najdbe.map((n) => `- ${n.datoteka}${n.vrstica ? `:${n.vrstica}` : ""}: ${n.vrsta} (${n.vir})`).join("\n");
          return {
            ok: true,
            rezultat:
              `Zaupna gradnja pripravljena: ${r.prekrivalo} (${r.datotek} datotek), tok ${r.tok}.\n` +
              `Skripta gradnje ${String(a.skripta)} sha256 ${r.skriptaSha256 ?? "(ni datoteke)"}: lastnik naj jo pregleda (na tekacu bere odsifrirano prekrivalo).\n` +
              `Predlog sifriranja: ${r.predlog.sifriraj ? `DA (${r.predlog.razlogi.join("; ")})` : "ni posebnega razloga (navadna javna koda je dovolj)"}.\n` +
              (r.pregled.ok ? `Pregled pred potiskom: brez najdb (${r.pregled.pregledanih} datotek).` : `Pregled pred potiskom: ${r.pregled.najdbe.length} najdb - pred potiskom popravi:\n${najdbe}`) +
              "\nPotisk in skrivnost ZAUPNO_KLJUC (okolje zaupno, omejeno na privzeto vejo) nastavi samo lastnik s potrditvijo." +
              besediloNovihKljucev(r.kljuci),
          };
        } catch (e) {
          return napaka(sporocilo(e));
        }
      },
    },
    {
      razred: "pisanje",
      potrditev: true,
      zasebniIzid: true,
      definicija: {
        ime: "preberi_zaupni_izid",
        opis:
          "Odsifrira sifriran izid .tar.gpg (npr. izhodi.tar.gpg iz zaupne gradnje) z lastnikovim zasebnim kljucem, ki ga lastnik da za TO dejanje: " +
          "podaj POT do datoteke s kljucem (npr. na USB), nikoli besedila kljuca. Kljuc se uporabi samo v pomnilniku in pozabi; arhiv gre v " +
          "~/Dokumenti/Lina-izidi pod imenom izid-<zgostitev>.tar, izid orodja je pot in velikost.",
        parametri: {
          type: "object",
          properties: { datoteka: { type: "string", maxLength: 512 }, kljuc: { type: "string", maxLength: 512 } },
          required: ["datoteka", "kljuc"],
        },
      },
      izvedi: async (a, k) => {
        if (k.potrjeno !== true) return napaka(BREZ_POTRDITVE);
        for (const v of [a.datoteka, a.kljuc]) {
          if (typeof v !== "string" || !path.isAbsolute(v) || /[\u0000-\u001f\u007f]/.test(v) || v.split(/[\\/]+/).includes("..")) return napaka("Poti morajo biti absolutne, brez .. in kontrolnih znakov.");
        }
        try {
          const r = await preberiZaupniIzid(root, { datoteka: String(a.datoteka), kljuc: String(a.kljuc) }, odv);
          return { ok: true, rezultat: `Odsifrirano v ${r.pot} (${r.velikost} B). Kljuc je pozabljen (zacasna zbirka pobrisana).` };
        } catch (e) {
          return napaka(sporocilo(e));
        }
      },
    },
  ];
}
