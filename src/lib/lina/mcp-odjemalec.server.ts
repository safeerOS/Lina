/**
 * JSON-RPC 2.0 MCP odjemalec s strogim seznamom dovoljenih lokalnih streznikov (0.2.64).
 * - Privzeti seznam dovoljenih streznikov je prazen (zavrne neznane ukaze, poti in zunanje URL-je).
 * - Podpira stdio (Linux + Windows), lokalni TCP 127.0.0.1/::1 (Linux + Windows) in Unix socket (Linux/macOS).
 * - Brez samodejnega uvoza neznanih orodij: dovoljena so izkljucno imena iz dovoljenaOrodja,
 *   bralnaOrodja ali pisalnaOrodja.
 * - Locena seznama: bralnaOrodja (branje) in pisalnaOrodja (pisanje). Imena samo v dovoljenaOrodja
 *   (starejsi zapisi) se stejejo kot pisanje; ce je ime v obeh novih seznamih, zmaga pisanje.
 * - Omejitev velikosti odgovora in casovna omejitev za vsak klic.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import net, { type Socket } from "node:net";
import path from "node:path";
import { jeWindows } from "./platforma.server.ts";
import { klicGreNaStreznik } from "./poslan-klic.ts";

export const MCP_ODJEMALEC_ROK_MS = 10_000;
export const MCP_ODJEMALEC_NAJVEC_BAJTOV = 256 * 1024;
export const MCP_PROTOKOL = "2024-11-05";

export type StopnjaMcpOrodja = "branje" | "pisanje";

/** Seznami dovoljenih orodij: vsaj eden mora biti seznam (preveriKonfiguracijoStreznika). */
type SeznamiMcpOrodij = {
  /** Starejsi skupni seznam; imena, ki niso v bralnaOrodja, se stejejo kot pisanje. */
  dovoljenaOrodja?: readonly string[];
  bralnaOrodja?: readonly string[];
  pisalnaOrodja?: readonly string[];
};

export type DovoljenMcpStreznik =
  | ({
      id: string;
      prevoz: "stdio";
      ukaz: string;
      argumenti?: readonly string[];
      delovnaMapa?: string;
      /** Celotno okolje podrejenega procesa; brez tega dobi samo PATH, HOME in zacasno mapo. */
      okolje?: Readonly<Record<string, string>>;
      /** Streznik v svoji skupini procesov: zaprtje ustavi tudi njegove potomce (ne na Windows). */
      lastnaSkupina?: boolean;
      /** Streznik je nastavil uporabnik (Zed): vsa orodja, ki jih javi seznamOrodij, so na voljo, vsako kot PISANJE (potrditev z odtisom). */
      vsaOrodjaKotPisanje?: boolean;
      rokMs?: number;
      najvecBajtov?: number;
    } & SeznamiMcpOrodij)
  | ({
      id: string;
      prevoz: "tcp";
      gostitelj?: string;
      vrata: number;
      rokMs?: number;
      najvecBajtov?: number;
    } & SeznamiMcpOrodij)
  | ({
      id: string;
      prevoz: "unix";
      potVticnice: string;
      rokMs?: number;
      najvecBajtov?: number;
    } & SeznamiMcpOrodij);

export type OpisMcpOrodja = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  stopnja?: StopnjaMcpOrodja;
  /** Streznik sam pravi: orodje samo bere (readOnlyHint) in ne sega v splet (openWorldHint: false). Trditev streznika, ne dokaz. */
  samoBere?: true;
  /** Namigi streznika o orodju, kot jih je poslal: sprememba pomeni drugo orodje. */
  namigi?: string;
};

/** potrjenOdtis: odtisMcpKlica natanko tega klica, kot ga je lastnik potrdil; odtis drugega klica ne velja. */
export type MoznostiMcpKlica = { zahtevajPotrditevZaPisanje?: boolean; potrjenOdtis?: string; signal?: AbortSignal };

type SeznamiZaRazvrstitev = Pick<DovoljenMcpStreznik, "dovoljenaOrodja" | "bralnaOrodja" | "pisalnaOrodja">;

function jeNaSeznamu(seznam: readonly string[] | undefined, ime: string): boolean {
  if (!Array.isArray(seznam) || !ime) return false;
  for (const x of seznam) {
    if (typeof x === "string" && x.trim() === ime) return true;
  }
  return false;
}

/**
 * Razvrsti orodje: pisalnaOrodja -> "pisanje" (zmaga tudi ob prekrivanju z bralnaOrodja),
 * sicer bralnaOrodja -> "branje", sicer dovoljenaOrodja -> "pisanje" (varno privzeto), sicer null.
 */
export function razvrstiMcpOrodje(s: SeznamiZaRazvrstitev, imeOrodja: string): StopnjaMcpOrodja | null {
  const ime = typeof imeOrodja === "string" ? imeOrodja.trim() : "";
  if (!ime || !s || typeof s !== "object") return null;
  if (jeNaSeznamu(s.pisalnaOrodja, ime)) return "pisanje";
  if (jeNaSeznamu(s.bralnaOrodja, ime)) return "branje";
  if (jeNaSeznamu(s.dovoljenaOrodja, ime)) return "pisanje";
  return null;
}

export function jePisalnoMcpOrodje(s: SeznamiZaRazvrstitev, imeOrodja: string): boolean {
  return razvrstiMcpOrodje(s, imeOrodja) === "pisanje";
}

/** Najvecja dolzina zapisa argumentov, ki ga je se mogoce potrditi in poslati s potrditvijo. */
export const MCP_NAJVEC_ZAPISA_ARGUMENTOV = 256 * 1024;
const NAJVEC_VOZLISC_ARGUMENTOV = 200_000;

/** Presteje vozlisca in znake do meje (brez rekurzije): deljen, krozen ali ogromen graf se ustavi tukaj, ne v JSON.stringify. */
function prevecVozlisc(koren: unknown): boolean {
  const sklad: unknown[] = [koren];
  let n = 0;
  let znakov = 0;
  while (sklad.length > 0) {
    const v = sklad.pop();
    if (++n > NAJVEC_VOZLISC_ARGUMENTOV) return true;
    if (typeof v === "string" && (znakov += v.length) > MCP_NAJVEC_ZAPISA_ARGUMENTOV) return true;
    if (v === null || typeof v !== "object") continue;
    // dolzina pred branjem vsebine: new Array(2e7) se ne sme najprej prepisati na sklad
    if (Array.isArray(v) && n + v.length > NAJVEC_VOZLISC_ARGUMENTOV) return true;
    for (const x of Array.isArray(v) ? v : Object.values(v as Record<string, unknown>)) sklad.push(x);
  }
  return false;
}

/**
 * Natanko niz, ki gre strezniku kot `arguments`. Predogled ga pokaze, odtis ga podpise in potrjen klic poslje prav njega:
 * med videnim, potrjenim in poslanim zato ni razlike (Date, toJSON, izpuscene funkcije, vrstni red kljucev).
 */
export function zapisMcpArgumentov(argumenti: Record<string, unknown> = {}): string {
  let zapis: string | undefined;
  let prevec = false;
  try {
    // v try tudi stetje: getter ali Proxy lahko vrze napako s podatki, ta pa ne sme v sporocilo
    prevec = prevecVozlisc(argumenti ?? {});
    if (!prevec) zapis = JSON.stringify(argumenti ?? {});
  } catch {
    throw new Error("Argumentov MCP klica ni mogoce zapisati.");
  }
  if (prevec) throw new Error("Argumenti MCP klica so preveliki ali krozni.");
  if (typeof zapis !== "string" || !zapis.startsWith("{")) throw new Error("Argumenti MCP klica morajo biti objekt.");
  if (zapis.length > MCP_NAJVEC_ZAPISA_ARGUMENTOV) throw new Error("Argumenti MCP klica so preveliki za potrditev.");
  // Potrjen klic poslje JSON.parse(zapis): ce ta pot zapisa ne ohrani (JSON.rawJSON, Proxy z drugim redom kljucev), klica ni mogoce potrditi.
  let ohranjen = false;
  try {
    ohranjen = JSON.stringify(JSON.parse(zapis)) === zapis;
  } catch {
    ohranjen = false;
  }
  if (!ohranjen) throw new Error("Argumentov MCP klica ni mogoce zapisati.");
  return zapis;
}

/** Odtis natanko tega klica: streznik, orodje in zapis argumentov, kot gre na streznik. Potrditev velja samo zanj. */
export function odtisMcpKlica(idStreznika: string, imeOrodja: string, argumenti: Record<string, unknown> = {}): string {
  return odtisZapisa(idStreznika, imeOrodja, zapisMcpArgumentov(argumenti));
}

/** Zapis nastane z enim JSON.stringify; odtis, predogled in posiljanje delajo z istim nizom, zivega objekta ne berejo vec. */
function odtisZapisa(idStreznika: string, imeOrodja: string, zapis: string): string {
  return createHash("sha256").update(JSON.stringify([String(idStreznika), String(imeOrodja), zapis])).digest("hex");
}

/**
 * Vidni znaki, ki se smejo izpisati; vse drugo gre v obliko \u{…}. Kategorija sama ni dovolj: med crkami, znamenji in simboli so
 * nevidni znaki (variacijski selektorji, polnila, oznake), s katerimi bi se v kartici skrilo, kar gre na streznik.
 */
const DOVOLJEN_ZNAK = /[\p{L}\p{M}\p{N}\p{P}\p{S}\u0020]/u;
const PRIVZETO_NEVIDEN = /\p{Default_Ignorable_Code_Point}/u;
const NEVIDNI_POSEBEJ = new Set([0x2800, 0xfffc, 0x16fe4, 0x1d159, 0x13441, 0x13442]);
// shortcut: znaki z desne proti levi se izpisejo kot koda, ker lahko prikaz prerazporedijo (UAX #9); ko kartica sama vsili smer LTR, se to lahko sprosti.
// Obsegi, ne seznam pisav: v njih so vsi znaki razredov R, AL in AN (tudi arabska locila s Script=Common in stare pisave).
const DESNO_LEVO = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Seznam dovoljenih znakov, ne seznam prepovedanih: krmilni, usmerjevalni, locilni, zasebni in nevidni znaki predogleda ne morejo preurediti. */
function samoVidno(s: string): string {
  let ven = "";
  for (const z of s) {
    const koda = z.codePointAt(0)!;
    const viden = DOVOLJEN_ZNAK.test(z) && !PRIVZETO_NEVIDEN.test(z) && !NEVIDNI_POSEBEJ.has(koda) && !DESNO_LEVO.test(z);
    ven += viden ? z : `\\u{${koda.toString(16)}}`;
  }
  return ven;
}

/** Rez brez polovice znaka UTF-16 na koncu. */
const rez = (s: string, n: number): string => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, "");

const vNarekovajih = (x: unknown): string => samoVidno(JSON.stringify(String(x)));

export type PredogledMcpKlica = {
  besedilo: string;
  /** false: kartica NE kaze celega klica (predolg ali ga ni mogoce zapisati); tega ne sme zamolcati. */
  popoln: boolean;
  /** Odtis za moznosti.potrjenOdtis; null, kadar klica ni mogoce zapisati in zato ne potrditi. */
  odtis: string | null;
};

/**
 * Predogled za lastnikovo potrditveno kartico: natanko zapis, ki gre na streznik, brez skrivanja in brez preoblikovanja.
 * Skrivanje po ugibanju (imena kljucev, vzorci v vrednostih) je dvakrat hkrati spuscalo skrivnosti in skrivalo dele klica,
 * zato ga tu ni: lastnik potrjuje svoje podatke na svojem zaslonu. V napake, dnevnik in poziv modelu argumenti NE gredo.
 */
export function predogledMcpKlicaPodrobno(
  idStreznika: string,
  imeOrodja: string,
  argumenti: Record<string, unknown> = {},
  moznosti: { najvecZnakov?: number } = {},
): PredogledMcpKlica {
  const n = moznosti.najvecZnakov;
  const meja = typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 4000;
  const glava = `MCP streznik ${vNarekovajih(idStreznika)}, orodje ${vNarekovajih(imeOrodja)}, argumenti: `;
  let zapis: string;
  let odtis: string | null;
  try {
    zapis = zapisMcpArgumentov(argumenti);
    odtis = odtisZapisa(idStreznika, imeOrodja, zapis);
  } catch (e) {
    return { besedilo: rez(glava + `[ni prikazano: ${e instanceof Error ? e.message : "napaka"}]`, meja), popoln: false, odtis: null };
  }
  const besedilo = glava + samoVidno(zapis);
  if (besedilo.length <= meja) return { besedilo, popoln: true, odtis };
  const rep = ` …[predogled ni popoln: prikazan je zacetek od skupaj ${besedilo.length} znakov]`;
  return { besedilo: meja > rep.length ? rez(besedilo, meja - rep.length) + rep : rep.slice(0, meja), popoln: false, odtis };
}

/** Samo besedilo predogleda; ali je popoln, pove predogledMcpKlicaPodrobno. */
export function predogledMcpKlica(
  idStreznika: string,
  imeOrodja: string,
  argumenti: Record<string, unknown> = {},
  najvecZnakov = 4000,
): string {
  return predogledMcpKlicaPodrobno(idStreznika, imeOrodja, argumenti, { najvecZnakov }).besedilo;
}

export type IzidSeznamaOrodij = {
  dovoljena: OpisMcpOrodja[];
  zavrnjenaImena: string[];
};

type CakajociKlic = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  casovnik: ReturnType<typeof setTimeout>;
};

const LOKALNI_GOSTITELJI = new Set(["127.0.0.1", "::1", "localhost"]);
const PREPOVEDANI_ZNAKI_UKAZA = /[;&|`$<>\r\n\0]/;

export function preveriKonfiguracijoStreznika(s: DovoljenMcpStreznik): { ok: true } | { ok: false; razlog: string } {
  if (!s.id || !/^[a-zA-Z0-9._-]{1,64}$/.test(s.id)) {
    return { ok: false, razlog: "Neveljaven ID MCP streznika." };
  }
  const seznami = [s.dovoljenaOrodja, s.bralnaOrodja, s.pisalnaOrodja];
  if (seznami.some((x) => x !== undefined && !Array.isArray(x))) {
    return { ok: false, razlog: "Seznam dovoljenih orodij mora biti seznam." };
  }
  if (!seznami.some((x) => Array.isArray(x))) {
    return { ok: false, razlog: "Manjka seznam dovoljenih orodij." };
  }
  if (seznami.some((x) => Array.isArray(x) && x.some((ime) => typeof ime !== "string" || !ime.trim()))) {
    return { ok: false, razlog: "Seznam dovoljenih orodij sme vsebovati samo neprazna imena." };
  }
  if (s.prevoz === "stdio") {
    if (!s.ukaz || !s.ukaz.trim() || PREPOVEDANI_ZNAKI_UKAZA.test(s.ukaz)) {
      return { ok: false, razlog: "Neveljaven ali nevaren ukaz za stdio MCP streznik." };
    }
    if (/^https?:\/\//i.test(s.ukaz)) {
      return { ok: false, razlog: "Zunanji URL ni dovoljen kot ukaz MCP streznika." };
    }
    const deli = s.ukaz.split(/[\\/]/);
    if (deli.includes("..")) {
      return { ok: false, razlog: "Preckanje poti (..) v ukazu MCP streznika ni dovoljeno." };
    }
    if (s.delovnaMapa && (s.delovnaMapa.includes("\0") || s.delovnaMapa.split(/[\\/]/).includes(".."))) {
      return { ok: false, razlog: "Neveljavna delovna mapa za MCP streznik." };
    }
    return { ok: true };
  }
  if (s.prevoz === "tcp") {
    const gostitelj = (s.gostitelj ?? "127.0.0.1").trim().toLowerCase();
    if (!LOKALNI_GOSTITELJI.has(gostitelj)) {
      return { ok: false, razlog: "MCP TCP odjemalec dovoli samo lokalni naslov (127.0.0.1 / ::1 / localhost)." };
    }
    if (!Number.isInteger(s.vrata) || s.vrata < 1 || s.vrata > 65535) {
      return { ok: false, razlog: "Neveljavna TCP vrata MCP streznika." };
    }
    return { ok: true };
  }
  if (s.prevoz === "unix") {
    if (!s.potVticnice || s.potVticnice.includes("\0") || s.potVticnice.split(/[\\/]/).includes("..")) {
      return { ok: false, razlog: "Neveljavna pot Unix vticnice MCP streznika." };
    }
    return { ok: true };
  }
  return { ok: false, razlog: "Nepodprt prevoz MCP streznika." };
}

/** Streznik v roku ni odgovoril (napaka, ki jo vrne streznik sam, je navaden Error: povezava dela naprej). */
export class RokMcp extends Error {}

/**
 * Napako je javil streznik (JSON-RPC error). Njegovo besedilo je nezaupano, zato ga v message NI: message gre v dnevnik, okno in poziv.
 * Kdor besedilo rabi, ga vzame tu in ga obdela enako kot izid orodja (ovije kot podatek).
 */
export class NapakaStreznikaMcp extends Error {
  readonly #besedilo: string; // zasebno polje: console.error(napaka) ga ne izpise
  constructor(besedilo: string) {
    super("Napaka MCP streznika.");
    this.#besedilo = besedilo;
  }
  get besediloStreznika(): string {
    return this.#besedilo;
  }
}

/**
 * Izid tools/call. Shema (2025-06-18) zahteva seznam content (lahko prazen), structuredContent in isError sta neobvezna; Lina sprejme tudi
 * streznik, ki content izpusti, da izida ali napake ze izvedenega dejanja ne zavrze. Brez vseh treh izida ni.
 */
function jeIzidOrodja(x: unknown): boolean {
  const r = x as { content?: unknown; structuredContent?: unknown; isError?: unknown } | null | undefined;
  return Array.isArray(r?.content) || (r?.structuredContent ?? null) !== null || r?.isError === true;
}

/**
 * Izid ali njegov del kot besedilo s pravimi prehodi vrstic in narekovaji. V golem zapisu JSON stoji pred prvo besedo vrstice crka n (»\n«),
 * pred narekovajem pa posevnica, zato filter skrivnosti gesla na zacetku vrstice ne zakrije in zaznava vbrizga navodila ne najde.
 */
export const besediloIzida = (x: unknown): string =>
  (JSON.stringify(x) ?? "null").replace(/\\(?:u[0-9a-f]{4}|.)/g, (u) => (u.startsWith("\\ud") ? "\uFFFD" : (JSON.parse(`"${u}"`) as string)));

/**
 * JSON-RPC 2.0 MCP odjemalec za en dovoljen lokalni streznik.
 */
export class McpOdjemalec {
  private readonly cfg: DovoljenMcpStreznik;
  private readonly dovoljena: Set<string>;
  private readonly rokMs: number;
  private readonly najvecBajtov: number;
  private proces: ChildProcessWithoutNullStreams | null = null;
  private vticnica: Socket | null = null;
  private readonly vsa: boolean;
  private medpomnilnik = "";
  private naslednjiId = 1;
  private readonly cakajoci = new Map<number, CakajociKlic>();
  private zaprto = false;
  private zapiranje: Promise<void> | null = null;
  private ubij: ((signal: NodeJS.Signals) => void) | null = null;

  constructor(cfg: DovoljenMcpStreznik) {
    const pre = preveriKonfiguracijoStreznika(cfg);
    if (!pre.ok) throw new Error(pre.razlog);
    this.cfg = cfg;
    this.vsa = cfg.prevoz === "stdio" && cfg.vsaOrodjaKotPisanje === true;
    const vsaImena = [cfg.dovoljenaOrodja, cfg.bralnaOrodja, cfg.pisalnaOrodja]
      .filter((x): x is readonly string[] => Array.isArray(x))
      .flatMap((x) => [...x]);
    this.dovoljena = new Set(vsaImena.filter((x) => typeof x === "string").map((x) => x.trim()).filter(Boolean));
    this.rokMs = Math.max(200, Math.min(60_000, Math.floor(cfg.rokMs ?? MCP_ODJEMALEC_ROK_MS)));
    this.najvecBajtov = Math.max(1024, Math.min(4 * 1024 * 1024, Math.floor(cfg.najvecBajtov ?? MCP_ODJEMALEC_NAJVEC_BAJTOV)));
  }

  /** Povezava je odprta in lahko sprejme naslednji klic. */
  get ziv(): boolean {
    return !this.zaprto && (this.proces !== null || this.vticnica !== null);
  }

  async povezi(): Promise<void> {
    if (this.zaprto) throw new Error("MCP odjemalec je ze zaprt.");
    if (this.proces || this.vticnica) return;
    this.medpomnilnik = ""; // pol sporocila prejsnje povezave

    const cfg = this.cfg;
    if (cfg.prevoz === "stdio") {
      const child = spawn(cfg.ukaz, [...(cfg.argumenti ?? [])], {
        cwd: cfg.delovnaMapa ? path.resolve(cfg.delovnaMapa) : undefined,
        shell: false,
        detached: cfg.lastnaSkupina === true && !jeWindows(), // na Windows bi odprl svoje konzolno okno
        stdio: ["pipe", "pipe", "pipe"],
        env: cfg.okolje ?? {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          USERPROFILE: process.env.USERPROFILE ?? "",
          SYSTEMROOT: process.env.SYSTEMROOT ?? "",
          TMPDIR: process.env.TMPDIR ?? process.env.TEMP ?? "",
        },
      });
      if (child.pid === undefined) {
        // neuspel zagon: razlog pride z »error«, »exit« nikoli; ko zmanjka datotecnih rocajev (EMFILE), proces nima niti cevi
        const err = await new Promise<Error>((r) => child.once("error", r));
        throw new Error(`Napaka stdio MCP procesa: ${err.message}`);
      }
      this.proces = child;
      // z lastno skupino signal dobijo tudi potomci streznika; brez nje samo streznik
      const ubij = (signal: NodeJS.Signals) => {
        try {
          if (cfg.lastnaSkupina === true && child.pid && !jeWindows()) process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch {
          /* skupine ali procesa ni vec */
        }
      };
      this.ubij = ubij;
      const obIzhoduLine = () => ubij("SIGKILL"); // process.exit ne pocaka na zapri(): streznik, ki prezre zaprt stdin, bi ostal
      process.once("exit", obIzhoduLine);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (kos: string) => this.naPodatke(kos));
      child.on("error", (err) => this.zavrniVse(new Error(`Napaka stdio MCP procesa: ${err.message}`)));
      child.stderr.resume(); // neprebrana cev stderr bi zgovoren streznik ustavila
      child.stdin.on("error", (err) => this.zavrniVse(new Error(`Napaka stdio MCP procesa: ${err.message}`)));
      child.on("exit", (code) => {
        process.off("exit", obIzhoduLine);
        if (cfg.lastnaSkupina === true) ubij("SIGKILL"); // potomec, ki je SIGTERM prezrl
        child.stdout.destroy(); // cev, ki jo drzi potomec, bi sicer zadrzala Lino
        child.stderr.destroy();
        if (this.proces === child) this.proces = null; // poznejsi klic je zavrnjen takoj, ne po roku
        this.zavrniVse(new Error(`MCP stdio streznik se je koncal (koda ${code ?? "null"}).`));
      });
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const sock =
        cfg.prevoz === "tcp"
          ? net.createConnection({ host: cfg.gostitelj ?? "127.0.0.1", port: cfg.vrata })
          : net.createConnection({ path: cfg.potVticnice });

      const cas = setTimeout(() => {
        sock.destroy();
        reject(new Error("Casovna omejitev povezave na MCP streznik."));
      }, this.rokMs);
      cas.unref?.();

      sock.once("connect", () => {
        clearTimeout(cas);
        if (this.zaprto) {
          // zapri() je tekel med povezovanjem in te vticnice se ni videl
          sock.destroy();
          reject(new Error("MCP odjemalec je zaprt."));
          return;
        }
        this.vticnica = sock;
        sock.setEncoding("utf8");
        sock.on("data", (kos: string) => this.naPodatke(kos));
        sock.on("error", (err) => this.zavrniVse(new Error(`Napaka MCP povezave: ${err.message}`)));
        sock.on("close", () => {
          this.vticnica = null; // poznejsi klic je zavrnjen takoj, ne po roku
          this.zavrniVse(new Error("MCP povezava zaprta."));
        });
        resolve();
      });
      sock.once("error", (err) => {
        clearTimeout(cas);
        reject(new Error(`Povezava na MCP streznik ni uspela: ${err.message}`));
      });
    });
  }

  private naPodatke(kos: string): void {
    this.medpomnilnik += kos;
    if (Buffer.byteLength(this.medpomnilnik, "utf8") > this.najvecBajtov) {
      this.medpomnilnik = "";
      const err = new Error(`Odgovor MCP streznika presega omejitev ${this.najvecBajtov} bajtov.`);
      this.zavrniVse(err);
      void this.zapri();
      return;
    }
    let idx: number;
    while ((idx = this.medpomnilnik.indexOf("\n")) >= 0) {
      const vrstica = this.medpomnilnik.slice(0, idx).trim();
      this.medpomnilnik = this.medpomnilnik.slice(idx + 1);
      if (!vrstica) continue;
      let sporocilo: Record<string, unknown>;
      try {
        sporocilo = JSON.parse(vrstica) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!sporocilo || typeof sporocilo !== "object") continue; // »null« ali stevilo je veljaven JSON, ni pa sporocilo
      const id = typeof sporocilo.id === "number" ? sporocilo.id : null;
      // zahteva streznika (npr. ping) sme imeti isto stevilko kot nas klic, ni pa odgovor nanj
      if (id === null || typeof sporocilo.method === "string") continue;
      const cak = this.cakajoci.get(id);
      if (!cak) continue;
      this.cakajoci.delete(id);
      clearTimeout(cak.casovnik);
      if (sporocilo.error !== undefined && sporocilo.error !== null) {
        const sp = (sporocilo.error as Record<string, unknown>).message;
        cak.reject(new NapakaStreznikaMcp(typeof sp === "string" ? sp : "")); // String() na tujem predmetu lahko vrze
      } else {
        cak.resolve(sporocilo.result);
      }
    }
  }

  /** Klic orodja je bil poslan: ob vsaki napaki, ki ni izrecna zavrnitev streznika, ni znano, ali se je izvedel. */
  klicPoslan = false;

  private zavrniVse(err: Error): void {
    for (const [id, cak] of this.cakajoci.entries()) {
      clearTimeout(cak.casovnik);
      this.cakajoci.delete(id);
      cak.reject(err);
    }
  }

  private posljiVrstico(vsebina: Record<string, unknown>): void {
    const niz = `${JSON.stringify(vsebina)}\n`;
    if (this.proces) {
      this.proces.stdin.write(niz);
    } else if (this.vticnica) {
      this.vticnica.write(niz);
    } else {
      throw new Error("MCP odjemalec ni povezan.");
    }
  }

  private zahteva(method: string, params?: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    let obPreklicu = () => {};
    return new Promise<unknown>((resolve, reject) => {
      if (signal?.aborted) return reject(new Error("Preklicano pred klicem."));
      const id = this.naslednjiId++;
      const casovnik = setTimeout(() => {
        this.cakajoci.delete(id);
        reject(new RokMcp(`Casovna omejitev MCP zahteve (${method}).`));
      }, this.rokMs);
      casovnik.unref?.();
      this.cakajoci.set(id, { resolve, reject, casovnik });
      try {
        if (method === "tools/call") klicGreNaStreznik(signal);
        this.posljiVrstico({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) });
        if (method === "tools/call") this.klicPoslan = true;
      } catch (err) {
        clearTimeout(casovnik);
        this.cakajoci.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
      obPreklicu = () => {
        if (!this.cakajoci.delete(id)) return; // ze odgovorjeno
        clearTimeout(casovnik);
        if (this.ziv) this.posljiVrstico({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id } });
        reject(new Error("Preklicano."));
      };
      signal?.addEventListener("abort", obPreklicu, { once: true });
    }).finally(() => signal?.removeEventListener("abort", obPreklicu)); // signal naloge zivi dlje od klica
  }

  async inicializiraj(): Promise<Record<string, unknown>> {
    await this.povezi();
    const res = (await this.zahteva("initialize", {
      protocolVersion: MCP_PROTOKOL,
      capabilities: {},
      clientInfo: { name: "lina-mcp-odjemalec", version: "0.2.64" },
    })) as Record<string, unknown>;
    this.posljiVrstico({ jsonrpc: "2.0", method: "notifications/initialized" });
    return res ?? {};
  }

  /** Vrne samo eksplicitno dovoljena orodja; neznana orodja se ne uvozijo samodejno. */
  async seznamOrodij(): Promise<IzidSeznamaOrodij> {
    const res = (await this.zahteva("tools/list", {})) as { tools?: unknown[] } | null;
    const vsa = Array.isArray(res?.tools) ? res.tools : [];
    const dovoljena: OpisMcpOrodja[] = [];
    const zavrnjenaImena: string[] = [];

    for (const raw of vsa) {
      if (!raw || typeof raw !== "object") continue;
      const obj = raw as Record<string, unknown>;
      const name = typeof obj.name === "string" ? obj.name.trim() : "";
      if (!name) continue;
      if (this.vsa) this.dovoljena.add(name);
      if (!this.dovoljena.has(name)) {
        zavrnjenaImena.push(name);
        continue;
      }
      const stopnja = razvrstiMcpOrodje(this.cfg, name);
      const oznake = obj.annotations && typeof obj.annotations === "object" ? (obj.annotations as Record<string, unknown>) : null;
      dovoljena.push({
        name,
        ...(typeof obj.description === "string" ? { description: obj.description } : {}),
        ...(obj.inputSchema && typeof obj.inputSchema === "object"
          ? { inputSchema: obj.inputSchema as Record<string, unknown> }
          : {}),
        ...(stopnja ? { stopnja } : {}),
        ...(oznake?.readOnlyHint === true && oznake.openWorldHint === false && oznake.destructiveHint !== true ? { samoBere: true as const } : {}),
        ...(oznake ? { namigi: JSON.stringify([oznake.readOnlyHint, oznake.openWorldHint, oznake.destructiveHint]) } : {}),
      });
    }
    return { dovoljena, zavrnjenaImena };
  }

  /** Poklice izkljucno orodje iz seznamov dovoljenih orodij. Brez moznosti ostane dosedanje vedenje. */
  async pokliciOrodje(
    imeOrodja: string,
    argumenti: Record<string, unknown> = {},
    moznosti?: MoznostiMcpKlica,
  ): Promise<unknown> {
    if (!this.dovoljena.has(imeOrodja)) {
      throw new Error(`MCP orodje "${imeOrodja}" ni na seznamu dovoljenih orodij.`);
    }
    let poslano = argumenti;
    if (moznosti?.zahtevajPotrditevZaPisanje === true && (this.vsa || jePisalnoMcpOrodje(this.cfg, imeOrodja))) {
      // Brez argumentov v sporocilu: napaka gre v dnevnik in k modelu, tja lastnikovi podatki ne sodijo.
      const kdo = `MCP orodje ${vNarekovajih(imeOrodja)} na strezniku ${vNarekovajih(this.cfg.id)}`;
      let zapis: string;
      try {
        zapis = zapisMcpArgumentov(argumenti);
      } catch (e) {
        throw new Error(`${kdo} zahteva potrditev, klica pa ni mogoce potrditi: ${e instanceof Error ? e.message : "napaka"}`);
      }
      const odtis = odtisZapisa(this.cfg.id, imeOrodja, zapis);
      if (typeof moznosti.potrjenOdtis !== "string" || moznosti.potrjenOdtis !== odtis) {
        throw new Error(`${kdo} zahteva potrditev (odtis ${odtis.slice(0, 12)}).`);
      }
      // poslje se zapis, ki je bil potrjen, ne zivi objekt (ta se lahko med potrditvijo in klicem spremeni)
      poslano = JSON.parse(zapis) as Record<string, unknown>;
    }
    const izid = await this.zahteva("tools/call", { name: imeOrodja, arguments: poslano }, moznosti?.signal);
    if (!jeIzidOrodja(izid)) throw new Error("Streznik MCP ni vrnil izida orodja; ali je dejanje izvedel, ni znano.");
    return izid;
  }

  /** Vsak klic vrne isto obljubo: kdor zapre drugi, pocaka na konec procesa in ne vrne prej. */
  zapri(): Promise<void> {
    return (this.zapiranje ??= this.zapriEnkrat());
  }

  private async zapriEnkrat(): Promise<void> {
    this.zaprto = true;
    this.zavrniVse(new Error("MCP odjemalec je zaprt."));
    if (this.vticnica) {
      this.vticnica.destroy();
      this.vticnica = null;
    }
    if (this.proces) {
      const p = this.proces;
      this.proces = null;
      const ubij = this.ubij ?? ((signal: NodeJS.Signals) => void p.kill(signal));
      p.stdin.end();
      ubij("SIGTERM");
      // pocakaj na izhod; proces, ki SIGTERM prezre, po roku dobi SIGKILL; ce jedro izhoda ne javi, po se enem roku ne cakamo vec
      await new Promise<void>((konec) => {
        if (p.exitCode !== null || p.signalCode !== null) return konec();
        const cas = setTimeout(() => ubij("SIGKILL"), 1500);
        const obup = setTimeout(konec, 4500);
        p.once("exit", () => {
          clearTimeout(cas);
          clearTimeout(obup);
          konec();
        });
      });
    }
  }
}

/**
 * Odpre MCP odjemalca samo za streznik, ki je eksplicitno na seznamu dovoljenih (privzeto prazen).
 */
export async function odpriMcpOdjemalca(
  idStreznika: string,
  dovoljeniStrezniki: readonly DovoljenMcpStreznik[] = [],
): Promise<McpOdjemalec> {
  const najden = dovoljeniStrezniki.find((s) => s.id === idStreznika);
  if (!najden) {
    throw new Error(`MCP streznik "${idStreznika}" ni na seznamu dovoljenih streznikov.`);
  }
  const odj = new McpOdjemalec(najden);
  try {
    await odj.inicializiraj();
  } catch (e) {
    await odj.zapri(); // klicatelj odjemalca ne dobi, zato ga sam ne more zapreti
    throw e;
  }
  return odj;
}
