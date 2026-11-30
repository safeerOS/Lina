/**
 * Naloga 31 (lastnik 26. 11. 2026 18:36): Lina sama namesti, zazene in odstrani OmniRoute (lokalni prehod do modelov).
 * - Vir: uradni paket npm »omniroute« (MIT, github.com/cheaper-inference/OmniRoute, prej diegosouzapw), PRIPETA razlicica in zaklepna
 *   datoteka omniroute-zaklep.json z integriteto (sha512) VSEH paketov; npm sam je pripet s sha512 iz registra. Nikoli »latest«:
 *   novejso razlicico prinese nova Lina z novo zaklepno datoteko.
 * - `npm ci --ignore-scripts` (namestitvene skripte ne tecejo; namesto postinstall Lina skopira sql.js in node-machine-id v dist).
 * - Node je Electron Line (ELECTRON_RUN_AS_NODE); uporabnik ne potrebuje ne ukazne vrstice ne sudo.
 * - Mapa <podatki Line>/omniroute (oznaka lina-namestitev.json); poslusanje SAMO 127.0.0.1; okolje samo z dovoljenega seznama
 *   (nikoli kljuci in zetoni Line); geslo nadzorne plosce, skrivnosti in kljuc API ustvari Lina in jih hrani sifrirano.
 * - Ob koncu Line se OmniRoute ustavi (pravilo: strezniki, ki jih ne rabimo, se zaprejo). Odstrani samo mapo z oznako Line.
 * Komentarji so brez sumnikov.
 */
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { cp, lstat, mkdir, readdir, readFile, rm, statfs, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { odsifrirajSkrivnost, odstraniOmnirouteNaslova, saveBrain, sifrirajSkrivnost } from "./keys.server.ts";
import ZAKLEP from "./omniroute-zaklep.json" with { type: "json" };
import { veljavenNaslovOmniroute } from "./omniroute.ts";
import { readJsonFile, resolveDataDir, writeJson, zamenjajDatoteko } from "./store.server.ts";
import { poslusaZunajZanke, tujPoslusalec } from "./vrata-poslusalci.server.ts";
import { kljucPlatforme } from "./platforma.server.ts";

export const OMNIROUTE_RAZLICICA = "3.8.54";
/** npm 11.21.3: sha512 iz registra (npm view npm@11.21.3 dist.integrity), preverjeno 26. 11. 2026. */
export const NPM_PRIPET = { razlicica: "11.21.3", sha512: "5Cf+jE+XctbhH/zjOOqXC+ity7eec/Tkk4Ql38tf6w+1htp2wYPHmE4c1R1Es3DY227Ac14+SLrlYJwkBicbTg==" };
export const REGISTER = "https://registry.npmjs.org";
/**
 * Naloga 96 (R3-7): `playwright install --only-shell chromium` prenese brskalnik in ffmpeg brez preverbe vsote (Playwright je ne
 * objavi). Po namestitvi Lina preveri odtis drevesa (odtisDrevesa) vsake mape pod brskalniki/ (revizije iz browsers.json
 * playwright-core te razlicice); mapa, ki je ni na seznamu, ali neujemanje = brskalniki/ odstranjeni, namestitev ni koncana.
 * Odtisi linux-x64: namestitev Line 28. 11. 2026 s cdn.playwright.dev (287 + 2 datoteki), izracun v Pythonu neodvisno od te kode;
 * uradne vsote ni, zato je to odtis ob prvi namestitvi, ne potrdilo izdajatelja.
 * Odtisi win32-x64 (NALOGA-108, 30. 11. 2026): razsirjeni uradni arhivi; chrome-headless-shell-win64.zip s cdn.playwright.dev je
 * po bajtih enak Googlovemu (storage.googleapis.com/chrome-for-testing-public), ffmpeg-win64.zip in winldd-win64.zip sta enaka na
 * vseh treh zrcalih Playwrighta (isti izdajatelj). Isti postopek z arhivoma linux64 da natanko pripeta odtisa linux-x64.
 * Na Windows Playwright poleg chromium namesti tudi winldd (playwright-core 1.62.1 coreBundle.js, installBrowsersForNpmInstall in registry), zato tri mape.
 */
export const BRSKALNIK_PRIPET: { playwright: string; odtisi: Readonly<Record<string, Readonly<Record<string, string>>>> } = {
  playwright: "1.62.1",
  odtisi: {
    "linux-x64": {
      "chromium_headless_shell-1234": "9763c303edffb23663d1026abcf3c1f66804da875c98650c8983b4873a4038b3",
      "ffmpeg-1011": "b130d0331ba45808ba05f287d1352ed0fd57b412c8ddf121fea9a2e56cb56750",
    },
    "win32-x64": {
      "chromium_headless_shell-1234": "acc64da683d25cc6df141978fe50b28f853e7a3c705f6a260521609dee445c68",
      "ffmpeg-1011": "9f08a435b956954b83402dd005319f873d7c9675090a25ded3d5be817f5bad03",
      "winldd-1007": "17d9ea7dcd4077bfcb41ec1f136f983b4082ade52b410676b31024c445c560d9",
    },
  },
};
/** Pomozni vnosi Playwrighta pod brskalniki/ (.links, morebitna kljucavnica __dirlock): niso brskalnik in se ne izvajajo. */
const pomozniVnos = (ime: string) => ime.startsWith(".") || ime.startsWith("__");
/** Oznake, ki jih Playwright zapise po razsiritvi (niso del arhiva). */
const OZNAKE_PLAYWRIGHT = new Set(["INSTALLATION_COMPLETE", "DEPENDENCIES_VALIDATED"]);
export const VRATA_OMNIROUTE = 20128;
const MAPA = "omniroute";
const OZNAKA = "lina-namestitev.json";
/** Slepi pregled #1: namestitev je koncana sele, ko so vsi koraki (tudi brskalnik in kopije) uspeli. */
const KONCANO = "koncano";
/**
 * Naloga 97d/8: oznaka namestitve = razlicica + odtis zaklepne datoteke. Nova Lina z drugim zaklepom namesti v DRUGO rezo (koren ali
 * koren/nadgradnja); stara teče, dokler nova z nasim kljucem ne vrne seznama modelov, sele nato se preklopi in stara odstrani.
 */
export const OZNAKA_ZAKLEPA = `${OMNIROUTE_RAZLICICA}+${createHash("sha256").update(JSON.stringify(ZAKLEP)).digest("hex").slice(0, 16)}`;
const NADGRADNJA = "nadgradnja";
/** Rezo sestavljajo te mape (dom in oznake so skupni korenu). */
const VSEBINA_REZE = ["app", "npm", "npm.zacasno", "brskalniki", "prenos", "podatki"] as const;
type Koncano = { oznaka: string; mapa: "" | typeof NADGRADNJA; staraOblika: boolean };
/** Oznaka zaklepa, katerega nadgradnja ni uspela (ob zagonu Line se ne ponovi). */
const NEUSPELA = "nadgradnja-neuspela";
/** Neuspela nadgradnja se ob zagonu Line ponovi sele po toliko casa (vsak poskus je ~3 GB prenosa in kratka prekinitev). */
const NEUSPELA_PRESKOK_MS = 7 * 24 * 60 * 60_000;
/**
 * NALOGA-97e, odlocitev lastnika 30. 11. 2026: nadgradnja ob zagonu Line NE tece brez vprasanja. Odgovor (da/ne) za ta zaklep je v tej
 * datoteki (koren z oznako Line); brez »da« se nic ne prenese. Nov zaklep (nova Lina) vprasa znova.
 */
const ODLOCITEV = "nadgradnja-odlocitev.json";
/** Priblizen prenos nadgradnje, ki ga Lina pokaze v vprasanju (izmerjeno 26. 11. 2026: app ~2,9 GB + brskalnik). */
export const VELIKOST_NADGRADNJE_GB = 3;
/** Nadgradnja pocaka konec klica najvec toliko (zapis aktivnega klica brez konca ne sme ustaviti nadgradnje za vedno). */
const NAJDLJE_CAKANJA_KLICA_MS = 60 * 60_000;
const SKRIVNOSTI = "omniroute-lokalno.json";
const AAD = "lina-omniroute-lokalno";
/** Izmerjeno na testnem PC 26. 11. 2026: app ~2,9 GB + predpomnilnik npm + brskalnik; zahtevamo rezervo. */
const NAJMANJ_PROSTORA = 5 * 1024 ** 3;
const KLJUC_STANJA = Symbol.for("lina.omniroute.namestitev");

export type Korak = "prenos" | "namestitev" | "zagon" | "preverba";
export type StanjeKoraka = "caka" | "tece" | "uspeh" | "napaka";
export type StanjeNamestitve = {
  /** Lina je OmniRoute namestila (oznaka v mapi). */
  namescen: boolean;
  /** Proces, ki ga je zagnala Lina, tece. */
  tece: boolean;
  vTeku: boolean;
  pripravljeno: boolean;
  koraki: { korak: Korak; stanje: StanjeKoraka }[];
  napaka: string | null;
  naslov: string | null;
  razlicica: string;
  /** NALOGA-97e: namescena razlicica ni ta iz zaklepa te Line; odlocitev null = se ni vprasano (vmesnik vprasa Da/Ne, privzeto Ne). */
  nadgradnja: { razlicica: string; velikostGb: number; odlocitev: "da" | "ne" | null } | null;
};

export type Odvisnosti = {
  fetch: typeof fetch;
  zazeni: (ukaz: string, args: string[], opcije: SpawnOptions) => ChildProcess;
  /** Node za otroke: v namestitvi izvrsljivi Electron (ELECTRON_RUN_AS_NODE), v preizkusih node. */
  izvrsljivo: string;
  register: string;
  vrata: number;
  rokZagonaMs: number;
  rokOdgovoraMs: number;
  prostor: (dir: string) => Promise<number>;
  npm: { razlicica: string; sha512: string };
  /** Naloga 96 (R3-7): pricakovan odtis drevesa vsake mape pod brskalniki/; null = platforma brez pripetega odtisa (brez preverbe). */
  brskalnik?: { odtisi: Readonly<Record<string, string>> | null };
  /** Naloga 87 (R3-4, R3-17): kdo posluša na vratih (privzeto /proc/net na Linuxu; preizkus: nadomestek). */
  vrataDrzi?: { tuj: (vrata: number) => Promise<boolean>; zunajZanke: (vrata: number) => Promise<boolean> };
  /** Naloga 97d/8: ali tece klic (privzeto voice.server klicTece); nadgradnja do konca klica OmniRoute ne ustavi. */
  klic?: { tece: () => boolean | Promise<boolean>; korakMs?: number; najvecMs?: number };
};

export function privzeteOdvisnosti(): Odvisnosti {
  return {
    fetch: (...a) => fetch(...a),
    zazeni: (ukaz, args, opcije) => spawn(ukaz, args, opcije),
    izvrsljivo: process.execPath,
    register: REGISTER,
    vrata: VRATA_OMNIROUTE,
    rokZagonaMs: 90_000,
    rokOdgovoraMs: 90_000,
    prostor: async (dir) => {
      const s = await statfs(dir);
      return s.bavail * s.bsize;
    },
    npm: NPM_PRIPET,
    // shortcut: odtis je pripet za linux-x64 in win32-x64 (NALOGA-108); druga platforma namesti brez preverbe drevesa - dodaj odtis
    // iz razsirjenih uradnih arhivov, ko bo platforma podprta. Ob novi razlicici Playwrighta je treba odtise izracunati znova.
    brskalnik: { odtisi: BRSKALNIK_PRIPET.odtisi[kljucPlatforme()] ?? null },
  };
}

/**
 * Odtis drevesa: SHA-256 nad urejenimi vrsticami »JSON relativne poti<TAB>sha256 vsebine« vseh navadnih datotek (oznake Playwrighta
 * na vrhu izvzete; ime v JSON, da TAB ali nova vrstica v imenu ne zdruzi dveh vrstic). Povezava ali posebna datoteka = napaka.
 */
export async function odtisDrevesa(mapa: string): Promise<string> {
  const vrstice: string[] = [];
  const pojdi = async (rel: string): Promise<void> => {
    for (const ime of await readdir(rel ? path.join(mapa, rel) : mapa)) {
      const r = rel ? `${rel}/${ime}` : ime;
      if (!rel && OZNAKE_PLAYWRIGHT.has(ime)) continue;
      const st = await lstat(path.join(mapa, r));
      if (st.isDirectory()) await pojdi(r);
      else if (st.isFile()) {
        const h = createHash("sha256");
        for await (const kos of createReadStream(path.join(mapa, r))) h.update(kos as Buffer);
        vrstice.push(`${JSON.stringify(r)}\t${h.digest("hex")}\n`);
      } else throw new Error(`Nepricakovana datoteka v brskalniku: ${r}`);
    }
  };
  await pojdi("");
  vrstice.sort();
  return createHash("sha256").update(vrstice.join("")).digest("hex");
}

/** Mape pod brskalniki/ so natanko mape seznama in vsaka ima pripet odtis (drugi slepi krog #1: pomozni vnosi ne stejejo). */
export async function brskalnikiUjemajo(brskalniki: string, odtisi: Readonly<Record<string, string>>): Promise<boolean> {
  const mape = (await readdir(brskalniki).catch(() => [] as string[])).filter((m) => !pomozniVnos(m)).sort();
  if (mape.join("\n") !== Object.keys(odtisi).sort().join("\n")) return false;
  for (const m of mape) if ((await odtisDrevesa(path.join(brskalniki, m)).catch(() => null)) !== odtisi[m]) return false;
  return true;
}

type Skrivnosti = { geslo: string; jwt: string; apiKeySecret: string; storageKey: string; kljuc?: string };
type Globalno = {
  vTeku: Promise<void> | null;
  koraki: Record<Korak, StanjeKoraka>;
  napaka: string | null;
  pripravljeno: boolean;
  otrok: ChildProcess | null;
  izhodPrijavljen: boolean;
  vrata: number;
  /** Slepi pregled #2: en zagon naenkrat (zagon ob zagonu Line in namestitev). */
  zaganjam: Promise<Skrivnosti> | null;
  /** Slepi pregled #3: tudi namestitveni otroci (tar, npm, playwright) se ob koncu Line ustavijo. */
  otroci: Set<ChildProcess>;
  /** Pregled 2 #7: nas OmniRoute iz prejsnjega zagona Line, ki ga je Lina prevzela; ob koncu Line se ustavi. */
  sirotaPid: number | null;
};

function g(): Globalno {
  const x = globalThis as { [KLJUC_STANJA]?: Globalno };
  x[KLJUC_STANJA] ??= { vTeku: null, koraki: zacetniKoraki(), napaka: null, pripravljeno: false, otrok: null, izhodPrijavljen: false, vrata: VRATA_OMNIROUTE, zaganjam: null, otroci: new Set(), sirotaPid: null };
  return x[KLJUC_STANJA];
}

function zacetniKoraki(): Record<Korak, StanjeKoraka> {
  return { prenos: "caka", namestitev: "caka", zagon: "caka", preverba: "caka" };
}

/** Napaka z besedilom za uporabnika (navaden jezik); surovih napak omrezja ne kazemo. */
class NapakaNamestitve extends Error {}

export function korenOmniroute(dir?: string): string {
  return path.join(resolveDataDir(dir), MAPA);
}

export function naslovLokalnega(vrata = VRATA_OMNIROUTE): string {
  return `http://127.0.0.1:${vrata}/v1`;
}

/** Pregled 2 #4: localhost in 127.0.0.1 sta isti naslov tega racunalnika. */
function istiNaslov(a: unknown, b: unknown): boolean {
  const n = (x: unknown) => veljavenNaslovOmniroute(x)?.replace("://localhost:", "://127.0.0.1:") ?? null;
  const na = n(a);
  return na !== null && na === n(b);
}

/** Okolje otroka: samo dovoljeni seznam (nikoli process.env: kljuci ponudnikov, zetoni lupine, LINA_*). */
export function okoljeOtroka(koren: string, dodatno: Record<string, string> = {}): Record<string, string> {
  const dom = path.join(koren, "dom");
  const env: Record<string, string> = {
    ELECTRON_RUN_AS_NODE: "1",
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: dom,
    USERPROFILE: dom,
    LANG: "C.UTF-8",
    NO_UPDATE_NOTIFIER: "1",
  };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return { ...env, ...dodatno };
}

/** Okolje streznika OmniRoute: samo zanka, kljuc API obvezen, brez obvestil o posodobitvah in telemetrije. */
export function okoljeStreznika(koren: string, vrata: number, s: Skrivnosti, reza: string = koren): Record<string, string> {
  return okoljeOtroka(koren, {
    HOSTNAME: "127.0.0.1",
    OMNIROUTE_SERVER_HOST: "127.0.0.1",
    PORT: String(vrata),
    NODE_ENV: "production",
    DATA_DIR: path.join(reza, "podatki"),
    INITIAL_PASSWORD: s.geslo,
    JWT_SECRET: s.jwt,
    API_KEY_SECRET: s.apiKeySecret,
    STORAGE_ENCRYPTION_KEY: s.storageKey,
    REQUIRE_API_KEY: "true",
    OMNIROUTE_NO_UPDATE_NOTIFIER: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    PLAYWRIGHT_BROWSERS_PATH: path.join(reza, "brskalniki"),
  });
}

function mapaReze(koren: string, mapa: Koncano["mapa"]): string {
  return mapa ? path.join(koren, mapa) : koren;
}

/** Oznaka koncane namestitve; stara oblika (0.2.14 in prej) je samo razlicica v korenu. Pokvarjena = kot stara oblika brez razlicice. */
async function preberiKoncano(koren: string): Promise<Koncano | null> {
  const b = await readFile(path.join(koren, KONCANO), "utf8").catch(() => null);
  if (b === null) return null;
  try {
    const j = JSON.parse(b) as { oznaka?: unknown; mapa?: unknown };
    if (j && typeof j === "object" && typeof j.oznaka === "string" && (j.mapa === "" || j.mapa === NADGRADNJA)) return { oznaka: j.oznaka, mapa: j.mapa, staraOblika: false };
  } catch {
    /* stara oblika */
  }
  return { oznaka: b.trim(), mapa: "", staraOblika: true };
}

/**
 * Ujema se z zaklepom te Line. Stara oblika z ISTO razlicico velja za ujemanje (sicer bi vsaka namestitev 0.2.14 ob prvem zagonu
 * znova prenesla ~3 GB). shortcut: sprememba zaklepa brez nove razlicice omniroute stare oblike ne nadgradi - ob takem zaklepu dvigni razlicico.
 */
function ujemaZaklep(k: Koncano): boolean {
  return k.oznaka === OZNAKA_ZAKLEPA || (k.staraOblika && k.oznaka === OMNIROUTE_RAZLICICA);
}

async function zapisiKoncano(koren: string, mapa: Koncano["mapa"]): Promise<void> {
  const zacasna = path.join(koren, `${KONCANO}.zacasno`);
  await writeFile(zacasna, `${JSON.stringify({ oznaka: OZNAKA_ZAKLEPA, mapa })}\n`);
  await zamenjajDatoteko(zacasna, path.join(koren, KONCANO));
}

/** Odstrani vsebino reze (ostanek prekinjene nadgradnje ali stara reza po preklopu); koren obdrzi oznake in dom. rm ne sledi povezavam. */
async function pocistiRezo(koren: string, mapa: Koncano["mapa"]): Promise<void> {
  if (mapa) {
    await rm(path.join(koren, mapa), { recursive: true, force: true });
    return;
  }
  for (const m of VSEBINA_REZE) await rm(path.join(koren, m), { recursive: true, force: true });
}

async function preberiSkrivnosti(root: string): Promise<Skrivnosti | null> {
  const f = await readJsonFile<{ iv: string; tag: string; ciphertext: string }>(root, SKRIVNOSTI);
  if (!f?.ciphertext) return null;
  const s = await odsifrirajSkrivnost(f, root, AAD);
  return s ? (JSON.parse(s) as Skrivnosti) : null;
}

async function zapisiSkrivnosti(root: string, s: Skrivnosti): Promise<void> {
  await writeJson(root, SKRIVNOSTI, await sifrirajSkrivnost(JSON.stringify(s), root, AAD));
}

async function skrivnosti(root: string): Promise<Skrivnosti> {
  const s = await preberiSkrivnosti(root);
  if (s) return s;
  const nove = {
    geslo: randomBytes(24).toString("base64url"),
    jwt: randomBytes(48).toString("base64"),
    apiKeySecret: randomBytes(32).toString("hex"),
    storageKey: randomBytes(32).toString("hex"),
  };
  await zapisiSkrivnosti(root, nove);
  return nove;
}

/** Pocaka konec otroka; izhod ne zbira v pomnilnik (stdio ignore). */
function pocakaj(otrok: ChildProcess, rokMs: number): Promise<number> {
  return new Promise((ok) => {
    const rok = setTimeout(() => {
      otrok.kill("SIGKILL");
      ok(-1);
    }, rokMs);
    otrok.once("error", () => {
      clearTimeout(rok);
      ok(-1);
    });
    otrok.once("exit", (koda) => {
      clearTimeout(rok);
      ok(koda ?? -1);
    });
  });
}

async function prenesiPreverjeno(odv: Odvisnosti, url: string, sha512: string): Promise<Buffer> {
  let odgovor: Response;
  try {
    odgovor = await odv.fetch(url, { redirect: "error", signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new NapakaNamestitve("Prenos ni uspel. Preverite povezavo z internetom in poskusite znova.");
  }
  if (!odgovor.ok) throw new NapakaNamestitve("Prenos ni uspel (strežnik paketov ni vrnil datoteke). Poskusite znova pozneje.");
  const vsebina = Buffer.from(await odgovor.arrayBuffer());
  if (createHash("sha512").update(vsebina).digest("base64") !== sha512) {
    throw new NapakaNamestitve("Prenesena datoteka se ne ujema s pričakovano (preverba integritete). Namestitev je ustavljena zaradi varnosti.");
  }
  return vsebina;
}

function vrataProsta(vrata: number): Promise<boolean> {
  return new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(false));
    s.listen(vrata, "127.0.0.1", () => s.close(() => ok(true)));
  });
}

/** Ali OmniRoute na naslovu sprejme NAS kljuc (seznam modelov). */
async function seznamModelov(odv: Odvisnosti, naslov: string, kljuc: string): Promise<string[] | null> {
  try {
    const r = await odv.fetch(`${naslov}/models`, { headers: { authorization: `Bearer ${kljuc}` }, redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { data?: { id?: unknown }[] };
    return (j.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string");
  } catch {
    return null;
  }
}

/** Kljuc API ustvari Lina: prijava z geslom, ki ga je nastavila, nato POST /api/keys (nadzorna plosca na isti zanki). */
async function ustvariKljuc(odv: Odvisnosti, vrata: number, geslo: string): Promise<string> {
  // naloga 87 (R3-4): geslo nadzorne plosce samo nasemu OmniRoute, ne poslusalcu drugega uporabnika na istih vratih
  if (await (odv.vrataDrzi?.tuj ?? tujPoslusalec)(vrata)) throw new NapakaNamestitve(TUJ_POSLUSALEC(vrata));
  const osnova = `http://127.0.0.1:${vrata}`;
  const glave = { "content-type": "application/json", origin: osnova };
  const prijava = await odv.fetch(`${osnova}/api/auth/login`, { method: "POST", headers: glave, body: JSON.stringify({ password: geslo }), redirect: "error", signal: AbortSignal.timeout(odv.rokOdgovoraMs) });
  const piskotki = prijava.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  await prijava.body?.cancel();
  if (!prijava.ok || !piskotki) throw new NapakaNamestitve("Lina se ni mogla prijaviti v OmniRoute (geslo). Odstranite OmniRoute in ga namestite znova.");
  const r = await odv.fetch(`${osnova}/api/keys`, { method: "POST", headers: { ...glave, cookie: piskotki }, body: JSON.stringify({ name: "Lina" }), redirect: "error", signal: AbortSignal.timeout(odv.rokOdgovoraMs) });
  const j = (await r.json().catch(() => null)) as { key?: unknown } | null;
  if (!r.ok || typeof j?.key !== "string" || j.key.length < 8) throw new NapakaNamestitve("OmniRoute ni ustvaril ključa za Lino.");
  return j.key;
}

function prijaviIzhod(s: Globalno): void {
  if (s.izhodPrijavljen) return;
  s.izhodPrijavljen = true;
  // Ob koncu Line se OmniRoute ustavi (exit je sinhron: samo signal).
  process.on("exit", () => {
    g().otrok?.kill("SIGTERM");
    for (const o of g().otroci) o.kill("SIGKILL");
    const pid = g().sirotaPid;
    if (pid) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        /* ze ustavljen */
      }
    }
  });
}

function sledi(otrok: ChildProcess): ChildProcess {
  const s = g();
  s.otroci.add(otrok);
  prijaviIzhod(s);
  otrok.once("exit", () => s.otroci.delete(otrok));
  otrok.once("error", () => s.otroci.delete(otrok));
  return otrok;
}

/**
 * Slepi pregled #3: OmniRoute iz prejsnjega zagona Line (Lina je bila ubita, exit se ni izvedel) ustavi po streznik.pid, samo ce je
 * to res nas proces (delovna mapa = nas dist). Brez /proc (Windows) ga ne ustavi.
 */
/** PID iz streznik.pid samo, ce je delovna mapa procesa nas dist (realpath: pot podatkov je lahko simbolna povezava). */
// CodeRabbit 97d #12: sinhrono (male datoteke), da med zadnjo preverbo klica in signalom ustavitve ni await (vmes bi se sprejel klic)
function nasProces(koren: string, reze: readonly string[] = [koren, path.join(koren, NADGRADNJA)]): number | null {
  const poskusi = <T>(f: () => T, privzeto: T): T => {
    try {
      return f();
    } catch {
      return privzeto;
    }
  };
  const pid = Number(poskusi(() => readFileSync(path.join(koren, "streznik.pid"), "utf8"), "").trim());
  if (!Number.isInteger(pid) || pid <= 1) return null;
  const cwd = poskusi(() => readlinkSync(`/proc/${pid}/cwd`), "");
  // naloga 97d/8: za ustavitev sirote je nas proces iz katere koli reze; za prevzem samo iz zahtevane (slepi pregled 97d #3)
  for (const reza of reze) {
    const dist = poskusi<string | null>(() => realpathSync(path.join(reza, "app", "node_modules", "omniroute", "dist")), null);
    if (dist && cwd === dist) return pid;
  }
  return null;
}

async function ustaviSiroto(koren: string, reze?: readonly string[]): Promise<void> {
  const pid = nasProces(koren, reze);
  if (!pid) return;
  if (g().sirotaPid === pid) g().sirotaPid = null;
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  for (let i = 0; i < 50; i += 1) {
    await new Promise((ok) => setTimeout(ok, 100));
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    /* ze ustavljen */
  }
}

/**
 * CodeRabbit 97d #13: Lina je bila ubita po zagonu nove reze in pred zapisom oznake - sirota druge reze drzi vrata in ni prevzeta kot
 * aktivna reza. Ustavi jo (samo nas proces iz druge reze), da se lahko zazene reza iz trajne oznake.
 */
async function ustaviSirotoDrugeReze(root: string): Promise<void> {
  const koren = path.join(root, MAPA);
  const k = await preberiKoncano(koren);
  if (k) await ustaviSiroto(koren, [mapaReze(koren, k.mapa === "" ? NADGRADNJA : "")]);
}

/** Zazene OmniRoute, ki ga je namestila Lina (ce se ne tece), in pocaka, da odgovori. Hkratni klici dobijo isti zagon. */
function zazeniNamescenega(root: string, odv: Odvisnosti, mapa?: Koncano["mapa"]): Promise<Skrivnosti> {
  const s = g();
  s.zaganjam ??= zazeniEnkrat(root, odv, mapa).finally(() => {
    s.zaganjam = null;
  });
  return s.zaganjam;
}

const TUJ_POSLUSALEC = (vrata: number) => `Vrata ${vrata} drži program drugega uporabnika tega računalnika; Lina mu gesla in ključa ne pošlje.`;

async function zazeniEnkrat(root: string, odv: Odvisnosti, mapa?: Koncano["mapa"]): Promise<Skrivnosti> {
  const s = g();
  const koren = path.join(root, MAPA);
  const sk = await skrivnosti(root);
  const naslov = naslovLokalnega(odv.vrata);
  if (s.otrok && s.otrok.exitCode === null && s.otrok.signalCode === null) return sk;
  if (!(await vrataProsta(odv.vrata))) {
    // Na vratih ze nekaj tece: prevzamemo ga samo, ce je nas proces (streznik.pid + delovna mapa) in sprejme nas kljuc; tujega ne ustavimo
    // in mu kljuca ne posljemo (pregled 2, CodeRabbit: odgovor seznama ni dokaz lastnistva).
    // slepi pregled 97d #3: prevzem samo procesa iz zahtevane reze (sicer bi nadgradnja »potrdila« staro, ki se se ustavlja)
    const pid = nasProces(koren, [mapaReze(koren, mapa ?? (await preberiKoncano(koren))?.mapa ?? "")]);
    const modeli = pid && sk.kljuc && !(await (odv.vrataDrzi?.tuj ?? tujPoslusalec)(odv.vrata)) ? await seznamModelov(odv, naslov, sk.kljuc) : null;
    if (pid && modeli && modeli.length > 0) {
      s.sirotaPid = pid;
      prijaviIzhod(s);
      return sk;
    }
    throw new NapakaNamestitve(`Vrata ${odv.vrata} že uporablja drug program, zato Lina OmniRoute ne more zagnati. Lina tega programa ne ustavi.`);
  }
  // Ponovna preverba pod zaporo zagona (odstranitev med cakanjem, CodeRabbit).
  if (!existsSync(path.join(koren, OZNAKA)) || !existsSync(path.join(koren, KONCANO))) throw new NapakaNamestitve("OmniRoute ni nameščen.");
  // naloga 97d/8: privzeto aktivna reza iz oznake koncano; nadgradnja poda novo rezo izrecno
  const reza = mapaReze(koren, mapa ?? (await preberiKoncano(koren))?.mapa ?? "");
  const dist = path.join(reza, "app", "node_modules", "omniroute", "dist");
  const vstop = existsSync(path.join(dist, "server-ws.mjs")) ? "server-ws.mjs" : "server.js";
  let otrok: ChildProcess;
  try {
    otrok = odv.zazeni(odv.izvrsljivo, [vstop], { cwd: dist, env: okoljeStreznika(koren, odv.vrata, sk, reza), stdio: "ignore", shell: false });
  } catch {
    throw new NapakaNamestitve("OmniRoute se ni zagnal.");
  }
  s.otrok = otrok;
  prijaviIzhod(s);
  // Pregled 2 #5: neuspel zagon (npr. manjka mapa) sprozi »error«; brez poslusalca bi podrl Lino.
  otrok.once("error", () => {
    if (s.otrok === otrok) {
      s.otrok = null;
      s.pripravljeno = false;
    }
  });
  otrok.once("exit", () => {
    if (s.otrok === otrok) {
      s.otrok = null;
      s.pripravljeno = false;
    }
  });
  await writeFile(path.join(koren, "streznik.pid"), String(otrok.pid ?? ""), { mode: 0o600 }).catch(() => undefined);
  const zacetek = Date.now();
  while (Date.now() - zacetek < odv.rokZagonaMs) {
    if (s.otrok !== otrok) throw new NapakaNamestitve("OmniRoute se je ob zagonu ustavil.");
    let odgovoril = false;
    try {
      const r = await odv.fetch(`${naslov}/models`, { redirect: "error", signal: AbortSignal.timeout(2000) });
      await r.body?.cancel();
      // 503 med zagonom ni pripravljen; 401/403 je OmniRoute, ki zahteva kljuc (CodeRabbit).
      odgovoril = r.ok || r.status === 401 || r.status === 403;
    } catch {
      /* se zaganja */
    }
    if (odgovoril) {
      // naloga 87 (R3-4, R3-17): odgovoril je lahko poslusalec drugega uporabnika (vrata zasedel pred otrokom) ali OmniRoute,
      // ki ne uposteva HOSTNAME in posluša tudi v omrezju - v obeh primerih ga ustavimo in mu nic ne posljemo (zunaj try: napaka
      // se ne sme izgubiti v ponovnem poskusu)
      const drzi = odv.vrataDrzi ?? { tuj: tujPoslusalec, zunajZanke: poslusaZunajZanke };
      if (await drzi.tuj(odv.vrata)) { otrok.kill("SIGTERM"); throw new NapakaNamestitve(TUJ_POSLUSALEC(odv.vrata)); }
      if (await drzi.zunajZanke(odv.vrata)) { otrok.kill("SIGTERM"); throw new NapakaNamestitve("OmniRoute posluša tudi zunaj tega računalnika (ne samo na 127.0.0.1), zato ga je Lina ustavila."); }
      return sk;
    }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  otrok.kill("SIGTERM");
  throw new NapakaNamestitve(`OmniRoute se ni zagnal v ${Math.round(odv.rokZagonaMs / 1000)} sekundah.`);
}

async function namestiDatoteke(root: string, odv: Odvisnosti, nastavi: (k: Korak, st: StanjeKoraka) => void, mapa: Koncano["mapa"] = ""): Promise<void> {
  const koren = path.join(root, MAPA);
  // naloga 97d/8: datoteke programa v rezi (koren ali koren/nadgradnja); oznaka Line in dom ostaneta v korenu
  const reza = mapaReze(koren, mapa);
  const app = path.join(reza, "app");
  const npmCli = path.join(reza, "npm", "bin", "npm-cli.js");
  const prenos = path.join(reza, "prenos");
  nastavi("prenos", "tece");
  await mkdir(root, { recursive: true, mode: 0o700 });
  if ((await odv.prostor(root)) < NAJMANJ_PROSTORA) {
    throw new NapakaNamestitve("Na disku je premalo prostora: OmniRoute potrebuje približno 5 GB. Sprostite prostor in poskusite znova.");
  }
  // CodeRabbit: obstojece mape brez oznake Line (rocna namestitev) Lina ne prevzame in je kasneje ne izbrise.
  if (existsSync(koren) && !existsSync(path.join(koren, OZNAKA))) {
    throw new NapakaNamestitve(`Mapa ${koren} že obstaja in je ni ustvarila Lina, zato je Lina ne uporabi.`);
  }
  await mkdir(koren, { recursive: true, mode: 0o700 });
  // Oznaka najprej: tudi napol namescen OmniRoute lahko Lina odstrani (samo mapo z oznako).
  if (!existsSync(path.join(koren, OZNAKA))) await writeFile(path.join(koren, OZNAKA), `${JSON.stringify({ omniroute: OMNIROUTE_RAZLICICA, npm: odv.npm.razlicica, namesceno: new Date().toISOString() })}\n`);
  await mkdir(path.join(koren, "dom"), { recursive: true, mode: 0o700 });
  await mkdir(prenos, { recursive: true });
  if (!existsSync(npmCli)) {
    const tgz = await prenesiPreverjeno(odv, `${odv.register}/npm/-/npm-${odv.npm.razlicica}.tgz`, odv.npm.sha512);
    const datoteka = path.join(prenos, "npm.tgz");
    await writeFile(datoteka, tgz);
    // CodeRabbit: razsiri v zacasno mapo in jo preimenuj sele po uspehu (napol razsirjen npm se ne uporabi).
    const zacasna = path.join(reza, "npm.zacasno");
    await rm(zacasna, { recursive: true, force: true });
    await rm(path.join(reza, "npm"), { recursive: true, force: true });
    await mkdir(zacasna, { recursive: true });
    const tar = sledi(odv.zazeni("tar", ["-xzf", datoteka, "-C", zacasna, "--strip-components=1", "--no-same-owner"], { stdio: "ignore", shell: false }));
    if ((await pocakaj(tar, 120_000)) !== 0) throw new NapakaNamestitve("Razširjanje prenesenega paketa ni uspelo.");
    await zamenjajDatoteko(zacasna, path.join(reza, "npm"));
  }
  nastavi("prenos", "uspeh");
  nastavi("namestitev", "tece");
  await mkdir(app, { recursive: true });
  const koreniZaklep = (ZAKLEP as { packages: Record<string, { dependencies?: Record<string, string> }> }).packages[""];
  await writeFile(path.join(app, "package.json"), `${JSON.stringify({ name: "lina-omniroute", version: "1.0.0", private: true, dependencies: koreniZaklep?.dependencies ?? {} }, null, 2)}\n`);
  await writeFile(path.join(app, "package-lock.json"), `${JSON.stringify(ZAKLEP, null, 2)}\n`);
  const okolje = okoljeOtroka(koren);
  const ci = sledi(odv.zazeni(
    odv.izvrsljivo,
    [npmCli, "ci", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", "--no-update-notifier", `--registry=${odv.register}/`, "--cache", path.join(prenos, "npm-predpomnilnik")],
    { cwd: app, env: okolje, stdio: "ignore", shell: false },
  ));
  if ((await pocakaj(ci, 30 * 60_000)) !== 0) throw new NapakaNamestitve("Namestitev OmniRoute ni uspela (prenos paketov). Preverite povezavo z internetom in prostor na disku ter poskusite znova.");
  // Brezplacni modeli brez kljucev (»auto«) potrebujejo brskalnik za Playwright (izmerjeno 26. 11. 2026: brez njega auto vrne 502).
  const pw = sledi(odv.zazeni(odv.izvrsljivo, [path.join(app, "node_modules", "playwright", "cli.js"), "install", "--only-shell", "chromium"], {
    cwd: app,
    env: { ...okolje, PLAYWRIGHT_BROWSERS_PATH: path.join(reza, "brskalniki") },
    stdio: "ignore",
    shell: false,
  }));
  if ((await pocakaj(pw, 15 * 60_000)) !== 0) throw new NapakaNamestitve("Namestitev brskalnika za brezplačne modele ni uspela. Poskusite znova.");
  const odtisi = odv.brskalnik?.odtisi;
  if (odtisi) {
    const brskalniki = path.join(reza, "brskalniki");
    if (!(await brskalnikiUjemajo(brskalniki, odtisi))) {
      // mapa pod korenom z oznako Line (0700, napolnila jo je ta namestitev); rm ne sledi povezavam
      await rm(brskalniki, { recursive: true, force: true });
      throw new NapakaNamestitve("Prenesen brskalnik za brezplačne modele se ne ujema s pričakovano vsoto in je odstranjen. Poskusite znova.");
    }
  }
  const dist = path.join(app, "node_modules", "omniroute", "dist");
  if (!existsSync(dist)) throw new NapakaNamestitve("Namestitev OmniRoute ni popolna.");
  // Namesto postinstall (ne tece): isto kot ensureStandaloneRuntimePackages v omniroute/scripts/build/postinstall.mjs.
  for (const paket of ["sql.js", "node-machine-id"]) {
    await cp(path.join(app, "node_modules", paket), path.join(dist, "node_modules", paket), { recursive: true, force: true });
  }
  // Predpomnilnik npm (~1 GB) po namestitvi ni vec potreben; v mapi je samo, kar je prenesla Lina.
  await rm(prenos, { recursive: true, force: true });
  nastavi("namestitev", "uspeh");
}

/**
 * Naloga 97d/8: nova razlicica v drugo rezo, medtem ko stara tece; nato stara ustavljena, podatki kopirani (stara reza ostane veljavna za
 * povratek), nova zagnana. Preklop (oznaka koncano) sele, ko nova z nasim kljucem vrne seznam modelov; sicer nova odstranjena, stara zagnana.
 */
async function nadgradi(root: string, odv: Odvisnosti, k: Koncano, nastavi: (k: Korak, st: StanjeKoraka) => void): Promise<void> {
  const koren = path.join(root, MAPA);
  const nova: Koncano["mapa"] = k.mapa === "" ? NADGRADNJA : "";
  // CodeRabbit 97d #3: mapa brez oznake Line (rocna namestitev) - nic ne ustavi in nic ne brisi
  if (!existsSync(path.join(koren, OZNAKA))) throw new NapakaNamestitve(`Mapa ${koren} že obstaja in je ni ustvarila Lina, zato je Lina ne uporabi.`);
  // drugi slepi krog #3: sirota nove reze (Lina ubita sredi prejsnjega preklopa) bi drzala vrata; stara reza, ki tece, ostane
  await ustaviSiroto(koren, [mapaReze(koren, nova)]);
  // CodeRabbit 97d #13: med prenosom mora streci stara reza (iz trajne oznake), tudi ce je vrata do zdaj drzala sirota
  await zazeniNamescenega(root, odv, k.mapa).catch(() => undefined);
  await pocistiRezo(koren, nova);
  try {
    await namestiDatoteke(root, odv, nastavi, nova);
  } catch (e) {
    // stara tece naprej; tudi neuspela namestitev (npm, brskalnik) se ob zagonu Line ne ponavlja (svetovalec: oznaka samo ob zagonu je bila pol popravka)
    await pocistiRezo(koren, nova).catch(() => undefined);
    await writeFile(path.join(koren, NEUSPELA), `${OZNAKA_ZAKLEPA}\n`).catch(() => undefined);
    throw e;
  }
  await g().zaganjam?.catch(() => undefined);
  // slepi pregled 97d #1: ne ustavi OmniRoute sredi klica (pogovor klica gre lahko prek njega); najvec NAJDLJE_CAKANJA_KLICA_MS, potem preklop
  const klic = odv.klic ?? { tece: async () => (await import("./voice.server.ts")).klicTeceZdaj(root) };
  for (const konec = Date.now() + (klic.najvecMs ?? NAJDLJE_CAKANJA_KLICA_MS); (await klic.tece()) && Date.now() < konec; ) {
    await new Promise((ok) => setTimeout(ok, klic.korakMs ?? 5000));
  }
  // CodeRabbit 97d #12: oba signala sinhrono takoj po zadnji preverbi klica (brez await vmes)
  await Promise.all([ustaviOmniroute(), ustaviSiroto(koren)]);
  const podatki = path.join(mapaReze(koren, k.mapa), "podatki");
  let novKljuc: Skrivnosti | null = null;
  try {
    // drugi slepi krog #5: napaka kopije (stara je ze ustavljena) gre v povratek
    if (existsSync(podatki)) await cp(podatki, path.join(mapaReze(koren, nova), "podatki"), { recursive: true, force: true });
    const sk = await zazeniNamescenega(root, odv, nova);
    // CodeRabbit 97d #2: brez kljuca (prejsnja namestitev ga ni ustvarila) ga ustvari na novi rezi; preklop samo, ce nova z nasim kljucem
    // vrne NEPRAZEN seznam modelov. Nov kljuc se shrani sele po preklopu (stara reza ga ne pozna).
    const kljuc = sk.kljuc ?? (await ustvariKljuc(odv, odv.vrata, sk.geslo));
    const modeli = await seznamModelov(odv, naslovLokalnega(odv.vrata), kljuc);
    if (!modeli || modeli.length === 0) throw new NapakaNamestitve("brez seznama modelov");
    if (!sk.kljuc) novKljuc = { ...sk, kljuc };
    // CodeRabbit 97d #6: neuspel zapis oznake gre v povratek (sicer bi nova stregla, ponovni zagon pa izbral staro in nova bila izbrisana)
    await zapisiKoncano(koren, nova);
  } catch {
    await ustaviOmniroute();
    // CodeRabbit 97d #14: stara se zazene ne glede na ciscenje nove reze (ostanek pobere naslednja nadgradnja); sporocilo samo po izidu
    await pocistiRezo(koren, nova).catch(() => undefined);
    const staraTece = await zazeniNamescenega(root, odv, k.mapa).then(() => true, () => false);
    // slepi pregled 97d #2: ob zagonu Line se ista neuspela nadgradnja ne ponavlja (~3 GB in prekinitev); gumb v vmesniku jo poskusi znova
    await writeFile(path.join(koren, NEUSPELA), `${OZNAKA_ZAKLEPA}\n`).catch(() => undefined);
    throw new NapakaNamestitve(staraTece
      ? "Nova različica OmniRoute se ni odzvala, zato Lina še naprej uporablja prejšnjo (ostala je nameščena)."
      : "Nova različica OmniRoute se ni odzvala, prejšnje pa Lina ni mogla znova zagnati. Zaprite in znova odprite Lino; če ne pomaga, OmniRoute odstranite in namestite znova.");
  }
  if (novKljuc) await zapisiSkrivnosti(root, novKljuc).catch(() => undefined);
  await rm(path.join(koren, NEUSPELA), { force: true }).catch(() => undefined);
  // slepi pregled 97d #4: preklop je ze zapisan; neuspelo brisanje (Windows EBUSY) ni napaka, ostanek pobere naslednja nadgradnja
  await pocistiRezo(koren, k.mapa).catch(() => undefined);
}

/**
 * Soglasje za klice ostane, kot je bilo. Ce klici uporabljajo OmniRoute na DRUGEM naslovu, jih namestitev ne sme preusmeriti
 * na lokalnega (svetovalec, naloga 31): vrne null in Mozganov Lina ne spremeni.
 */
async function soglasjeZaKlice(root: string, naslov: string): Promise<boolean | null> {
  const k = await readJsonFile<{ provider?: unknown; naslov?: unknown; klici?: unknown }>(root, "kljuci.json");
  // Pregled 2 #2: tudi lasten OmniRoute na drugem naslovu v ponudniki.json (kljuc, asistentka) Lina ne prepise.
  const p = await readJsonFile<{ ponudniki?: { omniroute?: { naslov?: unknown } } }>(root, "ponudniki.json");
  const drugZapis = p?.ponudniki?.omniroute;
  if (drugZapis && !istiNaslov(drugZapis.naslov, naslov)) return null;
  if (k?.provider !== "omniroute") return false;
  if (!istiNaslov(k.naslov, naslov)) return null;
  return k.klici === true;
}

async function potek(token: string | null, root: string, odv: Odvisnosti): Promise<void> {
  const s = g();
  const nastavi = (k: Korak, st: StanjeKoraka) => {
    s.koraki[k] = st;
  };
  let trenutni: Korak = "prenos";
  try {
    const koren = path.join(root, MAPA);
    const koncano = await preberiKoncano(koren);
    const korak = (k: Korak, st: StanjeKoraka) => {
      trenutni = k;
      nastavi(k, st);
    };
    if (!koncano) {
      await namestiDatoteke(root, odv, korak);
      await zapisiKoncano(koren, "");
    } else if (!ujemaZaklep(koncano) && (await preberiOdlocitev(koren)) === "da") {
      // NALOGA-97e: nadgradnja samo z lastnikovim »Da« (odlociNadgradnjo); gumb »Zaženi« zastarele namestitve ne prenese nicesar
      await nadgradi(root, odv, koncano, korak);
    } else {
      nastavi("prenos", "uspeh");
      nastavi("namestitev", "uspeh");
    }
    trenutni = "zagon";
    nastavi("zagon", "tece");
    const sk = await zazeniNamescenega(root, odv);
    nastavi("zagon", "uspeh");
    trenutni = "preverba";
    nastavi("preverba", "tece");
    const naslov = naslovLokalnega(odv.vrata);
    if (!sk.kljuc || !(await seznamModelov(odv, naslov, sk.kljuc))) {
      sk.kljuc = await ustvariKljuc(odv, odv.vrata, sk.geslo);
      await zapisiSkrivnosti(root, sk);
    }
    const modeli = await seznamModelov(odv, naslov, sk.kljuc);
    if (!modeli) throw new NapakaNamestitve("OmniRoute teče, a ni vrnil seznama modelov.");
    // Lina sama vpise naslov in izbere delujoc model; soglasje za klice ostane, kot je bilo (nikoli ga ne vklopi sama).
    const zaKlice = await soglasjeZaKlice(root, naslov);
    if (zaKlice === null) {
      throw new NapakaNamestitve("OmniRoute je nameščen in teče, a v Možganih je že OmniRoute na drugem naslovu. Lina ga ne zamenja sama: naslov po želji spremenite v Možganih.");
    }
    await saveBrain({ provider: "omniroute", key: sk.kljuc, naslov, samodejno: true, zaKlice }, token, root);
    nastavi("preverba", "uspeh");
    s.pripravljeno = true;
  } catch (e) {
    nastavi(trenutni, "napaka");
    s.napaka = e instanceof NapakaNamestitve ? e.message : "Namestitev OmniRoute ni uspela. Poskusite znova.";
  }
}

export async function stanjeNamestitve(token: string | null, dir?: string): Promise<StanjeNamestitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = g();
  const tece = !!s.otrok && s.otrok.exitCode === null && s.otrok.signalCode === null;
  const koren = path.join(root, MAPA);
  const k = existsSync(path.join(koren, OZNAKA)) ? await preberiKoncano(koren) : null;
  return {
    namescen: existsSync(path.join(root, MAPA, OZNAKA)),
    tece,
    vTeku: s.vTeku !== null,
    pripravljeno: s.pripravljeno,
    koraki: (["prenos", "namestitev", "zagon", "preverba"] as const).map((korak) => ({ korak, stanje: s.koraki[korak] })),
    napaka: s.napaka,
    naslov: tece || s.pripravljeno ? naslovLokalnega(s.vrata) : null,
    razlicica: OMNIROUTE_RAZLICICA,
    nadgradnja: k && !ujemaZaklep(k) ? { razlicica: OMNIROUTE_RAZLICICA, velikostGb: VELIKOST_NADGRADNJE_GB, odlocitev: await preberiOdlocitev(koren) } : null,
  };
}

/** Odgovor lastnika na nadgradnjo za TA zaklep (drug zaklep = se ni vprasano). */
async function preberiOdlocitev(koren: string): Promise<"da" | "ne" | null> {
  const j = await readFile(path.join(koren, ODLOCITEV), "utf8").then((b) => JSON.parse(b) as { oznaka?: unknown; odgovor?: unknown }, () => null);
  return j?.oznaka === OZNAKA_ZAKLEPA && (j.odgovor === "da" || j.odgovor === "ne") ? j.odgovor : null;
}

/**
 * NALOGA-97e (lastnik 30. 11. 2026): odgovor na »Na voljo je nova razlicica OmniRoute ... Jo prenesem?«. Ne = stara ostane, nic se ne
 * prenese in vprasanje se ob zagonu ne ponavlja; Da = nadgradnja zdaj (in ob zagonu, ce bi bila prekinjena). Spremenljivo v Mozganih.
 */
export async function odlociNadgradnjo(token: string | null, da: boolean, dir?: string, odv: Odvisnosti = privzeteOdvisnosti()): Promise<StanjeNamestitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const koren = path.join(root, MAPA);
  if (!existsSync(path.join(koren, OZNAKA))) throw new Error("Lina tega OmniRoute ni namestila.");
  // slepi pregled 97e P4: edinstveno ime zacasne datoteke (dvojni klik: dva hkratna zapisa)
  const zacasna = path.join(koren, `${ODLOCITEV}.${randomBytes(6).toString("hex")}.zacasno`);
  await writeFile(zacasna, `${JSON.stringify({ oznaka: OZNAKA_ZAKLEPA, odgovor: da ? "da" : "ne" })}\n`, { mode: 0o600 });
  await zamenjajDatoteko(zacasna, path.join(koren, ODLOCITEV));
  if (!da) return stanjeNamestitve(token, dir);
  // slepi pregled 97e P2: zapor drzi druga operacija (zagon, branje oznak) - Da se ne sme tiho izgubiti; pocaka konec in nato nadgradi
  await g().vTeku?.catch(() => undefined);
  return namestiOmniroute(token, dir, odv);
}

/**
 * Namesti (ce se ni) in zazene OmniRoute ter ga nastavi v Mozganih. Tece v ozadju; vmesnik bere stanjeNamestitve.
 * `odv` samo v preizkusih (nadomestni register, lazni npm).
 */
export async function namestiOmniroute(token: string | null, dir?: string, odv: Odvisnosti = privzeteOdvisnosti()): Promise<StanjeNamestitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = g();
  if (!s.vTeku) {
    s.koraki = zacetniKoraki();
    s.napaka = null;
    s.pripravljeno = false;
    s.vrata = odv.vrata;
    s.vTeku = potek(token, root, odv).finally(() => {
      s.vTeku = null;
    });
  }
  return stanjeNamestitve(token, dir);
}

/** Za preizkuse in vmesnik: pocaka tekoco namestitev. */
export async function pocakajNamestitev(): Promise<void> {
  await g().vTeku;
}

/** Ustavi OmniRoute, ki ga je zagnala Lina (SIGTERM, po 5 s SIGKILL). */
export async function ustaviOmniroute(): Promise<void> {
  const otrok = g().otrok;
  if (!otrok || otrok.exitCode !== null || otrok.signalCode !== null) return;
  const konec = new Promise<void>((ok) => otrok.once("exit", () => ok()));
  otrok.kill("SIGTERM");
  const rok = setTimeout(() => otrok.kill("SIGKILL"), 5000);
  await konec;
  clearTimeout(rok);
}

/**
 * Odstrani OmniRoute, ki ga je namestila Lina: samo mapo <podatki Line>/omniroute z oznako Line in sifrirane skrivnosti.
 * Ce je OmniRoute izbran za klice, ne odstrani (klici bi ostali brez ponudnika).
 */
export async function odstraniOmniroute(token: string | null, dir?: string): Promise<StanjeNamestitve> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const koren = path.join(root, MAPA);
  if (!existsSync(path.join(koren, OZNAKA))) throw new Error("Lina tega OmniRoute ni namestila, zato ga ne odstrani.");
  const s = g();
  if (s.vTeku) throw new Error("Namestitev še teče. Počakajte, da se konča.");
  // Slepi pregled #2: odstranitev zasede isto zaporo kot namestitev (med odstranjevanjem se namestitev ne zacne).
  let napaka: unknown = null;
  s.vTeku = (async () => {
    const k = await readJsonFile<{ provider?: unknown }>(root, "kljuci.json");
    if (k?.provider === "omniroute") throw new Error("OmniRoute je izbran za klice. Najprej v Možganih izberite drugega ponudnika za klice.");
    // CodeRabbit: vklopljen Prehod OmniRoute na Lininem naslovu bi po odstranitvi kazal v prazno.
    const prehod = await readJsonFile<{ vklop?: unknown; naslov?: unknown }>(root, "omniroute-nastavitve.json");
    if (prehod?.vklop === true && istiNaslov(prehod.naslov, naslovLokalnega(s.vrata))) {
      throw new Error("Prehod OmniRoute je vklopljen. Najprej ga izklopite v nastavitvah prehoda.");
    }
    await s.zaganjam?.catch(() => undefined);
    await ustaviOmniroute();
    await ustaviSiroto(koren);
    // Najprej Mozgani in skrivnosti, mapa z oznako zadnja: ob napaki gre odstranitev ponoviti (CodeRabbit).
    // Slepi pregled #4: asistentka ne sme ostati na odstranjenem OmniRoute (samo zapis z naslovom Lininega OmniRoute).
    await odstraniOmnirouteNaslova(token, naslovLokalnega(s.vrata), root);
    await rm(path.join(root, SKRIVNOSTI), { force: true });
    await rm(koren, { recursive: true, force: true });
    s.koraki = zacetniKoraki();
    s.napaka = null;
    s.pripravljeno = false;
  })()
    .catch((e: unknown) => {
      napaka = e;
    })
    .finally(() => {
      s.vTeku = null;
    });
  await s.vTeku;
  if (napaka) throw napaka;
  return stanjeNamestitve(token, dir);
}

/** Ob zagonu Line: ce je OmniRoute namestila Lina in je v Mozganih, ga zazene (napaka ni usodna). */
export async function zazeniObZagonu(dir?: string, odv: Odvisnosti = privzeteOdvisnosti()): Promise<void> {
  const root = resolveDataDir(dir);
  if (g().vTeku) return;
  if (!existsSync(path.join(root, MAPA, OZNAKA)) || !existsSync(path.join(root, MAPA, KONCANO))) return;
  const p = await readJsonFile<{ ponudniki?: Record<string, unknown> }>(root, "ponudniki.json");
  const k = await readJsonFile<{ provider?: unknown }>(root, "kljuci.json");
  if (!p?.ponudniki?.omniroute && k?.provider !== "omniroute") return;
  await ustaviSirotoDrugeReze(root);
  await zazeniNamescenega(root, odv).catch(() => undefined);
  // naloga 97d/8: namescena razlicica ni ta iz zaklepa te Line - nadgradnja v ozadju (stara tece, dokler nova ne odgovori); isti zapor kot namestitev
  const s = g();
  // CodeRabbit 97d #10: zapor se zasede sinhrono, PRED branjem oznak (sicer dva hkratna zagona oba zacneta nadgradnjo iste reze)
  if (s.vTeku) return;
  s.vTeku = (async () => {
    const koncano = await preberiKoncano(path.join(root, MAPA));
    if (!koncano || ujemaZaklep(koncano)) return;
    // NALOGA-97e (lastnik 30. 11. 2026): brez lastnikovega »Da« za ta zaklep se ob zagonu nic ne prenese (vmesnik vprasa, privzeto Ne)
    if ((await preberiOdlocitev(path.join(root, MAPA))) !== "da") return;
    // drugi slepi krog #1: gumb se ob tekoci stari razlicici ne pokaze, zato preskok samo NEUSPELA_PRESKOK_MS in z vidnim sporocilom
    const neuspela = path.join(root, MAPA, NEUSPELA);
    const cas = (await lstat(neuspela).catch(() => null))?.mtimeMs ?? 0;
    if ((await readFile(neuspela, "utf8").catch(() => "")).trim() === OZNAKA_ZAKLEPA && Date.now() - cas < NEUSPELA_PRESKOK_MS) {
      s.napaka = "Posodobitev OmniRoute zadnjič ni uspela. Lina uporablja prejšnjo različico in jo bo znova poskusila čez nekaj dni.";
      return;
    }
    s.koraki = zacetniKoraki();
    s.napaka = null;
    s.vrata = odv.vrata;
    try {
      await nadgradi(root, odv, koncano, (korak, st) => {
        s.koraki[korak] = st;
      });
      s.koraki.zagon = "uspeh";
      s.koraki.preverba = "uspeh";
      s.pripravljeno = true;
    } catch (e) {
      s.napaka = e instanceof NapakaNamestitve ? e.message : "Posodobitev OmniRoute ni uspela. Lina uporablja prejšnjo različico.";
    }
  })().finally(() => {
    s.vTeku = null;
  });
}

/** Za preizkus: prebere oznako (ali je mapa Linina). */
export async function oznakaNamestitve(dir?: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(korenOmniroute(dir), OZNAKA), "utf8"));
}
