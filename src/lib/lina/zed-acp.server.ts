/**
 * Lina kot agent v Zedu, stran diska in procesa (protokol: zed-acp.ts). Proces zazene Zed (scripts/lina-acp.mts); tece kot lastnik,
 * mapo podatkov Line dobi iz LINA_DATA, model in kljuc prebere iz Lininih nastavitev (v nastavitvah Zeda ni nobene skrivnosti).
 * Na stdout gre samo JSON-RPC; dnevnik na stderr. Komentarji brez sumnikov.
 */
import { constants, type Stats } from "node:fs";
import { randomBytes } from "node:crypto";
import { access, link, lstat, mkdir, open, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { RezalnikVrstic } from "./lina-mcp.ts";
import { jeLinux } from "./platforma.server.ts";
import { resolveDataDir, zamenjajDatoteko } from "./store.server.ts";
import { datotekaPaketa } from "./viri-paketa.server.ts";
import { ustavljenoVse } from "./vrata-dejanj.server.ts";
import { mostMcpAcp, spominAcp } from "./zed-acp-mcp.server.ts";
import { dovoljenjaAcp, sejeAcp } from "./zed-acp-seje.server.ts";
import { zapisovalecDela } from "./zed-delo.server.ts";
import { AgentAcp, NAJVEC_VRSTICA_ACP, SpremenjenaAcp, zakriteVrstice, type DiskAcp, type OdgovorModelaAcp, type VsebinaAcp } from "./zed-acp.ts";

const NAJVEC_DATOTEKA_B = 2 * 1024 * 1024;
const NAJVEC_SEZNAM = 300;
const PRESKOCI = new Set(["node_modules", "dist", "build", "target", "out", "__pycache__", "venv"]);
// koren datotecnega sistema (»/«, ki ga vrne poskodovano stanje kljucev = zavrni vse) ze ima locilo na koncu
const znotraj = (koren: string, p: string) => p === koren || p.startsWith(koren.endsWith(path.sep) ? koren : koren + path.sep);

/** Ena vrata za povezave: mapa (in vsi njeni predniki) je prava mapa brez simbolnih povezav. Vse stiri operacije diska gredo skoznja. */
const brezPovezav = async (mapa: string): Promise<boolean> => (await realpath(mapa).catch(() => null)) === mapa;

const zacasnoIme = (): string => `.lina-${randomBytes(6).toString("hex")}.tmp`;
/**
 * Konec procesa med link in rm pusti novi datoteki se Linino zacasno ime; dve povezavi pomenita, da je Lina ne bere in ne pise vec. Odstrani
 * samo to ime (ista mapa, isti inode); klicatelj stevilo povezav prebere znova, zato vsaka druga trda povezava ostane zavrnjena (tudi ob neberljivi mapi).
 */
async function odstraniOstanek(pot: string, st: Stats): Promise<void> {
  for (const ime of await readdir(path.dirname(pot)).catch(() => [])) {
    const p = path.join(path.dirname(pot), ime);
    if (!/^\.lina-[0-9a-f]{12}\.tmp$/.test(ime) || p === pot) continue;
    const o = await lstat(p).catch(() => null);
    if (o?.ino === st.ino && o.dev === st.dev) await rm(p, { force: true }).catch(() => undefined);
  }
}

/** Razlog, zakaj Lina v mapi (cwd, ki jo poslje Zed) ne dela, ali null. Mapa je nezaupana. */
export async function razlogMapeAcp(root: string, cwd: string, dom: string = homedir()): Promise<string | null> {
  if (!path.isAbsolute(cwd) || path.resolve(cwd) !== cwd) return "pot ni absolutna";
  // ime gre v poziv modela: nova vrstica bi vrinila svoje vrstice
  if (/[\p{Cc}\u2028\u2029]/u.test(cwd)) return "ime mape vsebuje nadzorne znake";
  const prava = await realpath(cwd).catch(() => null);
  if (prava === null) return "mape ni";
  if (prava !== cwd) return "pot vsebuje simbolno povezavo";
  if (!(await lstat(cwd)).isDirectory()) return "to ni mapa";
  const pravDom = await realpath(dom).catch(() => dom);
  const rel = path.relative(pravDom, cwd);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return "ni v domači mapi";
  if (rel.split(path.sep).some((d) => d.startsWith("."))) return "skrite mape niso dovoljene";
  if (rel.split(path.sep).includes("node_modules")) return "mapa node_modules ni dovoljena";
  const cn = await import("./claude-naloge.server.ts");
  // mapa podatkov je lahko podana prek povezave (LINA_DATA): velja tudi njena prava pot
  const pravRoot = await realpath(root).catch(() => root);
  if (cn.razlogMape(cwd, pravDom, root) || cn.razlogMape(cwd, pravDom, pravRoot) || [root, pravRoot].some((r) => znotraj(r, cwd) || znotraj(cwd, r))) return "to je mapa podatkov Line ali sistemska mapa";
  // nepodpisan seznam prepovedanih velja enako strogo kot podpisan (kot pri programerski nalogi); mape kljucev lastnika vedno
  const kljuci = await (await import("./zaupno.server.ts")).mapeKljucevLastnika(root);
  const surove = [...(await cn.mejeOrodijOrkestratorja(root)).prepovedane, ...(await cn.prepovedaneBrezPodpisa(root)), ...kljuci];
  const prepovedane = [...new Set([...surove, ...(await Promise.all(surove.map((p) => realpath(p).catch(() => p))))])];
  if (prepovedane.some((p) => znotraj(p, cwd) || znotraj(cwd, p))) return "mapa je prepovedana ali vsebuje prepovedano";
  return null;
}

export const diskAcp = (): DiskAcp => ({
  async dovoljena(cwd, pot) {
    if (!znotraj(cwd, pot) || pot === cwd) return false;
    if (!(await brezPovezav(cwd))) return false;
    // zaprti svet: vsak del poti pod mapo projekta je prava mapa (zadnji: navadna datoteka) ali ga se ni; povezava kjerkoli = ne
    const deli = path.relative(cwd, pot).split(path.sep);
    let p = cwd;
    for (let i = 0; i < deli.length; i++) {
      p = path.join(p, deli[i]!);
      const st = await lstat(p).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? null : undefined));
      if (st === undefined) return false;
      if (st === null) return true;
      if (i < deli.length - 1 ? !st.isDirectory() : !st.isFile()) return false;
    }
    return true;
  },
  async beri(pot): Promise<VsebinaAcp> {
    // mape nove datoteke morda se ni (»src/novo/x.ts«): vrata veljajo za najblizjega obstojecega prednika, izid je »ni«
    let mapa = path.dirname(pot);
    while (mapa !== path.dirname(mapa) && !(await lstat(mapa).catch(() => null))) mapa = path.dirname(mapa);
    if (!(await brezPovezav(mapa))) return { vrsta: "neberljiva" };
    // O_NONBLOCK: cev (FIFO), ki bi se pojavila med preverbo in odpiranjem, ne sme ustaviti poteze
    const f = await open(pot, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? null : undefined));
    if (f === null) return { vrsta: "ni" };
    if (f === undefined) return { vrsta: "neberljiva" };
    try {
      let st = await f.stat();
      if (st.nlink === 2) {
        await odstraniOstanek(pot, st);
        st = await f.stat();
      }
      // trda povezava (nlink > 1): isti inode je lahko datoteka zunaj projekta
      if (!st.isFile() || st.nlink > 1 || st.size > NAJVEC_DATOTEKA_B) return { vrsta: "neberljiva" };
      const b = await f.readFile();
      // binarna ali ne-UTF-8 datoteka (Latin-1) ni besedilo: prepis bi jo pokvaril
      if (b.includes(0)) return { vrsta: "neberljiva" };
      return { vrsta: "besedilo", besedilo: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b) };
    } catch {
      return { vrsta: "neberljiva" };
    } finally {
      await f.close();
    }
  },
  async pisi(pot, vsebina, staro) {
    const mapa = path.dirname(pot);
    if (staro === null) {
      // najgloblji obstojeci prednik mora biti brez povezav PRED ustvarjanjem map (mkdir -p povezavam sledi)
      let p = mapa;
      while (!(await lstat(p).catch(() => null))) p = path.dirname(p);
      if (!(await brezPovezav(p))) throw new Error("pot vsebuje simbolno povezavo");
      await mkdir(mapa, { recursive: true });
    }
    if (!(await brezPovezav(mapa))) throw new Error("pot vsebuje simbolno povezavo");
    // cela vsebina najprej v zacasno datoteko: konec procesa sredi zapisa ne pusti napol zapisane. Ime ni odvisno od imena cilja (meja 255 bajtov).
    const zacasna = path.join(mapa, zacasnoIme());
    const zapisi = async (cilj: string, nacin: number) => {
      // O_EXCL: datoteka (ali cev, povezava), ki je nastala po preverbi, se ne prepise
      const f = await open(cilj, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, nacin);
      try {
        // nacin pri odpiranju gre skozi umask (0775 bi postal 0755): nastavi ga izrecno
        await f.chmod(nacin);
        await f.writeFile(vsebina, "utf8");
      } catch (e) {
        // datoteko smo ustvarili mi (O_EXCL): delna ne ostane (ponovni poskus bi sicer dobil »ze obstaja«)
        await rm(cilj, { force: true });
        throw e;
      } finally {
        await f.close();
      }
    };
    if (staro === null) {
      const nacin = 0o644 & ~process.umask();
      await zapisi(zacasna, nacin);
      try {
        // link obstojece datoteke ne prepise (kot O_EXCL)
        await link(zacasna, pot);
      } catch {
        // datotecni sistem brez trdih povezav (FAT, nekatere omrezne mape): neposreden zapis, ki obstojece (O_EXCL) prav tako ne prepise
        await zapisi(pot, nacin);
      } finally {
        await rm(zacasna, { force: true });
      }
      return;
    }
    // obstojeca: zacasna datoteka in preimenovanje, da ob prekinitvi (konec stdin, poln disk) stara vsebina ostane cela
    let st = await lstat(pot);
    if (st.nlink === 2) {
      await odstraniOstanek(pot, st);
      st = await lstat(pot);
    }
    if (!st.isFile() || st.nlink > 1) throw new Error("ni navadna datoteka");
    // preimenovanje bi zamenjalo tudi datoteko, ki jo je uporabnik zascitil pred pisanjem (0444)
    await access(pot, constants.W_OK);
    await zapisi(zacasna, st.mode & 0o777);
    try {
      // tik pred zamenjavo: drug proces (urejevalnik, drugo okno) je datoteko lahko spremenil med pisanjem zacasne
      const zdaj = await this.beri(pot);
      if (zdaj.vrsta !== "besedilo" || zdaj.besedilo !== staro) throw new SpremenjenaAcp();
      await zamenjajDatoteko(zacasna, pot);
    } catch (e) {
      await rm(zacasna, { force: true });
      throw e;
    }
  },
  async seznam(cwd) {
    const izid: string[] = [];
    if (!(await brezPovezav(cwd))) return izid;
    const vrsta: Array<[string, number]> = [[cwd, 0]];
    while (vrsta.length && izid.length < NAJVEC_SEZNAM) {
      const [mapa, globina] = vrsta.shift()!;
      const vnosi = await readdir(mapa, { withFileTypes: true }).catch(() => []);
      for (const v of vnosi.sort((a, b) => a.name.localeCompare(b.name))) {
        if (v.name.startsWith(".") || PRESKOCI.has(v.name)) continue;
        if (v.isDirectory() && globina < 4) vrsta.push([path.join(mapa, v.name), globina + 1]);
        else if (v.isFile() && izid.length < NAJVEC_SEZNAM) izid.push(path.relative(cwd, path.join(mapa, v.name)).split(path.sep).join("/"));
      }
    }
    return izid;
  },
});

/**
 * Klic izbranega modela Line. Koda projekta je tuja vsebina: vednoDeny (ponudnik, ki ne zbira podatkov), kot pri datotekah in zaslonu.
 * Stikalo »samo moje naprave« velja v callProvider. Odgovor je omejen na 16 000 znakov (providers.ts), vhod na 100 000. Klic vhod
 * filtrira (kljuci, gesla, e-naslovi) in ga lahko odreze; agent zato ne predpostavlja, kaj je model videl (zed-acp.ts, zamenjave).
 */
export type OdvModelaAcp = {
  /** Izbrani model Line; null = ni izbranega. */
  ponudnik?: (system: string, text: string, signal: AbortSignal) => Promise<OdgovorModelaAcp | null>;
  /** Svetovalec kot mozgani (besediloPrekSvetovalca); null = ni oznacenega svetovalca ali velja »Samo moje naprave«. */
  svetovalec?: (system: string, text: string, signal: AbortSignal) => Promise<{ ok: true; besedilo: string } | { ok: false; razlog: string } | null>;
  /** Lastnik je za mozgane pogovora izbral svetovalce (soSvetovalciMozgani). */
  svetovalciPrvi?: () => Promise<boolean>;
};
/**
 * Mozgani agenta. Lastnik 25. 12. 2026: »Da delujejo Linini možgani je dovolj da deluje samo 1 svetovalec ni potrebe da sprasuje po
 * Gemini ključu«. Zato: ce so svetovalci izbrani za mozgane, odgovori svetovalec; sicer izbrani model, in ko ga ni ali ne odgovori
 * (ni kljuca, ni dobroimetja), prevzame svetovalec. Sporocilo o kljucu ponudnika uporabnik dobi samo, ce tudi svetovalca ni.
 * Koda projekta je vsebina tretjih: k svetovalcu gre samo, ce zasebno pravilo to dovoli (podatkiTretjih).
 */
export const modelAcp = (root: string, odv: OdvModelaAcp = {}) => async (system: string, vhod: string, signal: AbortSignal): Promise<OdgovorModelaAcp> => {
  // datoteke so ze zakrite po vrsti; tu se zakrije se uporabnikovo besedilo (DB_PASSWORD=...), ki ga skupni filter ne pozna
  const text = zakriteVrstice(vhod).join("\n");
  const ponudnik = odv.ponudnik ?? (async () => {
    const [{ pogovorBrain }, { callProvider }] = await Promise.all([import("./keys.server.ts"), import("./providers.ts")]);
    const b = await pogovorBrain(root).catch(() => null);
    if (!b) return null;
    // koda projekta je zasebna: ob pravilu »zasebno samo lokalno« ali »vprasaj« ne gre niti k ponudniku v oblaku (callProvider tega ne preveri)
    const { zasebnoBlokiraOblak, razlogZasebno } = await import("./zasebno-varovala.server.ts");
    if (await zasebnoBlokiraOblak(root, b.provider)) return { ok: false as const, sporocilo: await razlogZasebno(root, "kode projekta") };
    const r = await callProvider({ ...b, text, system, maxTokens: 4000, najvecZnakov: 16_000, najvecVhoda: 100_000, vsebinaKlica: false, vednoDeny: true, timeoutMs: 180_000, signal });
    return r.ok ? { ok: true as const, text: r.text, odrezano: r.odrezano === true || r.text.length >= 16_000 } : { ok: false as const, sporocilo: r.sporocilo };
  });
  const svetovalec = odv.svetovalec ?? (async (navodilo, besedilo, signal) => (await import("./besedilo-svetovalca.server.ts")).besediloPrekSvetovalca(root, navodilo, besedilo, { podatkiTretjih: true, kaj: "kode projekta", signal, brezPosveta: true }));
  const prvi = await (odv.svetovalciPrvi ?? (async () => (await import("./svetovalec-mozgani.server.ts")).soSvetovalciMozgani(root)))().catch(() => false);
  // cel odgovor svetovalca; ali je popoln, pove zakljucna vrstica odgovora (zed-acp.ts), ne dolzina
  const s = prvi ? await svetovalec(system, text, signal).catch(() => null) : undefined;
  if (s?.ok) return { ok: true, text: s.besedilo };
  const p = signal.aborted ? null : await ponudnik(system, text, signal).catch(() => ({ ok: false as const, sporocilo: "izbrani model ni odgovoril" }));
  if (p?.ok) return p;
  const r = s !== undefined || signal.aborted ? s : await svetovalec(system, text, signal).catch(() => null);
  if (r?.ok) return { ok: true, text: r.besedilo };
  // nobeden ni odgovoril: razlog svetovalca (prijava, zasebno pravilo) je za lastnika uporabnejsi od zahteve po kljucu ponudnika
  return { ok: false, sporocilo: r ? r.razlog : (p?.sporocilo ?? "v Lini ni izbranega modela in ni označenega svetovalca (Nastavitve → Možgani)") };
};

/** Id zahteve z zacetka predolge vrstice ali null (odgovor odjemalca, id ni na zacetku). Celotne vrstice ni vec, zato samo najvisja raven pred params. */
export function idPredolge(zacetek: string): string | number | null {
  const m = /^\s*\{(?:\s*"(?:jsonrpc|method)"\s*:\s*"[^"\\]*"\s*,)*\s*"id"\s*:\s*(\d{1,15}|"[^"\\]{1,100}")\s*,/.exec(zacetek);
  if (!m) return null;
  // »method« v vsebini odgovora ni zahteva: ime polja mora biti na najvisji ravni, pred id ali takoj za njim
  const zahteva = m[0].includes('"method"') || /^\s*(?:"jsonrpc"\s*:\s*"[^"\\]*"\s*,\s*)?"(?:method|params)"\s*:/.test(zacetek.slice(m[0].length));
  return zahteva ? (JSON.parse(m[1]!) as string | number) : null;
}

/** Zazene agenta na stdio. Klice ga scripts/lina-acp.mts, ko je console ze preusmerjen na stderr. */
export function zazeniAcpStdio(razlicica?: string): AgentAcp {
  const root = resolveDataDir();
  const mcp = mostMcpAcp();
  const prikaz = zapisovalecDela(root);
  const agent = new AgentAcp({
    mcp,
    spomin: spominAcp(root),
    dovoljenja: dovoljenjaAcp(root),
    ustavljeno: () => ustavljenoVse(root),
    seje: sejeAcp(root),
    delo: prikaz.zapisi,
    poslji: (s) => void process.stdout.write(`${JSON.stringify(s)}\n`),
    model: modelAcp(root),
    preveriMapo: (cwd) => razlogMapeAcp(root, cwd),
    disk: diskAcp(),
    razlicica,
  });
  const rezalnik = new RezalnikVrstic(NAJVEC_VRSTICA_ACP);
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (kos: string) => rezalnik.dodaj(kos, (v) => agent.obVrstici(v), (zacetek) => {
    // z id zahteve odjemalec ne caka v tisini; brez njega dobi vsaj napako
    process.stderr.write("lina-acp: predolga vrstica zavrzena\n");
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: idPredolge(zacetek), error: { code: -32600, message: "Lina: sporočilo je preveliko (največ 4 MiB)." } })}\n`);
  }));
  // strezniki MCP dobijo priloznost za urejen konec; process.exit jih sicer ubije (mcp-odjemalec). Prikaz na telefonu dobi »konec«.
  const koncaj = (koda = 0) => void Promise.allSettled([agent.zapri(), mcp.zapri(), prikaz.zapri()]).finally(() => process.exit(koda));
  process.stdin.on("end", () => koncaj());
  // Zed je zaprl cev: pogovor se mora se zapisati, neujeta napaka cevi bi proces ubila sredi zapisa
  process.stdout.on("error", () => koncaj());
  process.once("uncaughtException", (e) => {
    process.stderr.write(`lina-acp: neujeta napaka: ${e instanceof Error ? e.message : "napaka"}\n`);
    koncaj(1);
  });
  // signal sam ne sprozi dogodka »exit«: strezniki v svojih skupinah bi ostali
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(s, () => koncaj());
  return agent;
}

/* ------------------------------------------------------------------ vpis agenta v nastavitve Zeda */

const SKRIPTA_RAZVOJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "lina-acp.mts");
export const skriptaAcp = (): string => datotekaPaketa("lina-acp.mjs", SKRIPTA_RAZVOJ);

const ZASTAVICE_TS = ["--experimental-strip-types", "--no-warnings"];
export type VnosZedAgenta = { type: "custom"; command: string; args: string[]; env: Record<string, string> };
/** Vnos agent_servers.lina: absolutna pot do Node (Zed nima nujno istega PATH), brez skrivnosti. */
export const vnosZedAgenta = (root: string, skripta: string = skriptaAcp(), okolje: NodeJS.ProcessEnv = process.env): VnosZedAgenta => ({
  type: "custom",
  command: process.execPath,
  args: [...(skripta.endsWith(".mts") ? ZASTAVICE_TS : []), skripta],
  // v namestitvi je process.execPath lupina Electron: brez te spremenljivke bi Zed odprl okno Line
  env: { LINA_DATA: root, ...(okolje.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: "1" } : {}) },
});

const jeZapis = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Kot Zed: na Linuxu velja absolutna XDG_CONFIG_HOME, sicer ~/.config. Tuja [dom] (preizkus) spremenljivke tega procesa ne uposteva. */
export const potNastavitevZeda = (dom: string = homedir()): string => path.join(mapaXdg("XDG_CONFIG_HOME", ".config", dom), "zed", "settings.json");
/** Mapa po XDG, kot jo na Linuxu isce tudi Zed; tuj dom ima vedno privzeto. */
export function mapaXdg(ime: "XDG_CONFIG_HOME" | "XDG_DATA_HOME", privzeta: string, dom: string): string {
  const xdg = jeLinux() && dom === homedir() ? process.env[ime] : undefined;
  return xdg && path.isAbsolute(xdg) ? xdg : path.join(dom, privzeta);
}

type Zeton = { v: string; od: number; do: number };
/** Znacilni zetoni JSONC (brez presledkov in komentarjev); null = nezakljucen niz ali komentar. */
function zetoniJsonc(t: string): Zeton[] | null {
  const izid: Zeton[] = [];
  for (let i = 0; i < t.length; ) {
    const z = t[i];
    // samo presledki JSON: BOM, nedeljivi presledek in podobno niso presledek (datoteka ostane nedotaknjena)
    if (" \t\r\n".includes(z)) i++;
    else if (t.startsWith("//", i)) i = (t.indexOf("\n", i) + 1 || t.length + 1) - 1;
    else if (t.startsWith("/*", i)) {
      const k = t.indexOf("*/", i + 2);
      if (k < 0) return null;
      i = k + 2;
    } else {
      let k = i + 1;
      if (z === '"') {
        while (k < t.length && t[k] !== '"' && t[k] !== "\n") k += t[k] === "\\" ? 2 : 1;
        if (t[k] !== '"') return null;
        k++;
      } else if (!"{}[],:".includes(z)) while (k < t.length && !/[ \t\r\n{}[\],:"/]/.test(t[k])) k++;
      izid.push({ v: t.slice(i, k), od: i, do: k });
      i = k;
    }
  }
  return izid;
}
/** Vrednost JSONC (komentarji in koncne vejice dovoljeni); undefined = ni veljavno. */
function vrednostJsonc(z: Zeton[]): unknown {
  try {
    // presledek med zetoni: »1 2« ne sme postati »12«
    return JSON.parse(z.filter((x, i) => !(x.v === "," && /^[}\]]$/.test(z[i + 1]?.v ?? "") && !/^[{[,]$/.test(z[i - 1]?.v ?? "{"))).map((x) => x.v).join(" "));
  } catch {
    return undefined;
  }
}
/**
 * Vnos, ki ga sme Lina zamenjati: natanko oblika, ki jo zapise sama (pregled kroga 6: uporabnikov dodani kljuc v vnosu, npr.
 * env.HTTPS_PROXY ali default_mode, bi zamenjava izbrisala; krog 7: enako dodan argument). Prosti sta samo pot programa in pot skripte,
 * ker ju zamenja nadgradnja. Vse drugo je uporabnikovo: »rocno«.
 */
const jeNasVnos = (v: unknown): v is { env?: object } => {
  if (!jeZapis(v) || !Object.keys(v).every((k) => ["type", "command", "args", "env"].includes(k))) return false;
  const { args, env } = v;
  if (v.type !== "custom" || typeof v.command !== "string" || !Array.isArray(args)) return false;
  const skripta: unknown = args.at(-1);
  if (typeof skripta !== "string" || !/(^|[\\/])lina-acp\.m[jt]s$/.test(skripta)) return false;
  if (![[], ZASTAVICE_TS].some((z) => isDeepStrictEqual(args.slice(0, -1), z))) return false;
  return env === undefined || (jeZapis(env) && Object.entries(env).every(([k, x]) => ["LINA_DATA", "ELECTRON_RUN_AS_NODE"].includes(k) && typeof x === "string"));
};
const zamik = (v: unknown, n: number): string => JSON.stringify(v, null, 2).replace(/\n/g, `\n${" ".repeat(n)}`);

/**
 * Besedilo nastavitev Zeda (JSONC) z dodanim ali posodobljenim agent_servers.lina. Vse drugo ostane bajt za bajtom (komentarji,
 * oblikovanje, vrstni red): novo besedilo je staro z ENIM vstavkom ali eno zamenjano vrednostjo. Izid se razcleni se enkrat in mora
 * biti enak staremu z novim vnosom, sicer null. »ze« = vnos je ze tak. null = Lina datoteke ne spremeni (ni predmet, podvojen
 * kljuc, agent_servers ni predmet, vnos »lina« ni Linin - uporabnik ga je napisal sam).
 */
export function vstaviAgentaVJsonc(besedilo: string, vnos: VnosZedAgenta): string | "ze" | null {
  try {
    return vstavi(besedilo, vnos);
  } catch {
    return null; // zelo globoko gnezdenje (RangeError v primerjavi): datoteka ostane nedotaknjena
  }
}
function vstavi(besedilo: string, vnos: VnosZedAgenta): string | "ze" | null {
  const z = zetoniJsonc(besedilo);
  const prej = z && vrednostJsonc(z);
  if (!z || !jeZapis(prej)) return null;
  // zaklepaj, ki zapira predmet z zacetkom pri zetonu a
  const konec = (a: number): number => {
    for (let i = a, g = 0; i < z.length; i++) {
      if ("{[".includes(z[i].v)) g++;
      else if ("}]".includes(z[i].v) && --g === 0) return i;
    }
    return -1;
  };
  // indeks vrednosti kljuca na prvi ravni predmeta a..b; -1 = ni, -2 = podvojen
  const kljuc = (a: number, b: number, ime: string): number => {
    let najden = -1;
    for (let i = a + 1, g = 0; i < b; i++) {
      if (g === 0 && z[i].v[0] === '"' && z[i + 1]?.v === ":" && JSON.parse(z[i].v) === ime) najden = najden === -1 ? i + 2 : -2;
      if ("{[".includes(z[i].v)) g++;
      else if ("}]".includes(z[i].v)) g--;
    }
    return najden;
  };
  // konci vrstic kot v datoteki
  const konci = (t: string) => (besedilo.includes("\r\n") ? t.replace(/\n/g, "\r\n") : t);
  const dodaj = (b: number, ime: string, vrednost: unknown, n: number): string => {
    const p = z[b - 1];
    const vstavek = `${p.v === "{" || p.v === "," ? "" : ","}\n${" ".repeat(n)}${JSON.stringify(ime)}: ${zamik(vrednost, n)}${p.v === "{" ? `\n${" ".repeat(n - 2)}` : ""}`;
    return besedilo.slice(0, p.do) + konci(vstavek) + besedilo.slice(p.do);
  };
  const koren = konec(0);
  const as = kljuc(0, koren, "agent_servers");
  let novo: string;
  if (as === -2) return null;
  if (as === -1) novo = dodaj(koren, "agent_servers", { lina: vnos }, 2);
  else {
    if (z[as].v !== "{") return null;
    const kas = konec(as);
    const l = kljuc(as, kas, "lina");
    if (l === -2) return null;
    if (l === -1) novo = dodaj(kas, "lina", vnos, 4);
    else {
      const stari = (prej.agent_servers as Record<string, unknown>).lina;
      if (JSON.stringify(stari) === JSON.stringify(vnos)) return "ze";
      if (!jeNasVnos(stari)) return null;
      const kl = "{[".includes(z[l].v) ? konec(l) : l;
      // komentar v vnosu je uporabnikov: zamenjava bi ga izbrisala
      for (let i = l; i < kl; i++) if (/[^ \t\r\n]/.test(besedilo.slice(z[i].do, z[i + 1].od))) return null;
      // podvojen kljuc v vnosu: razclenjen vnos je videti Linin, zamenjava pa bi izbrisala uporabnikovo vrstico
      if (z.slice(l, kl).filter((x) => x.v === ":").length !== Object.keys({ ...stari }).length + Object.keys({ ...stari.env }).length) return null;
      novo = besedilo.slice(0, z[l].od) + konci(zamik(vnos, 4)) + besedilo.slice(z[kl].do);
    }
  }
  // neodvisna preverba: razclenjeno novo = razclenjeno staro z vnosom lina (kljuc __proto__ in podobno: primerjava besedila JSON)
  const zn = zetoniJsonc(novo);
  const potem = zn && vrednostJsonc(zn);
  if (!jeZapis(potem) || !jeZapis(potem.agent_servers) || JSON.stringify(potem.agent_servers.lina) !== JSON.stringify(vnos)) return null;
  const brez = (v: Record<string, unknown>) => JSON.stringify(v, (k, x) => (k === "lina" && jeZapis(x) && x === (v.agent_servers as Record<string, unknown>)?.lina ? undefined : x));
  const prejBrez = jeZapis(prej.agent_servers) ? brez(prej) : JSON.stringify({ ...prej, agent_servers: {} });
  return isDeepStrictEqual(JSON.parse(brez(potem)), JSON.parse(prejBrez)) ? novo : null;
}

/**
 * Agent »lina« v nastavitvah Zeda (lastnik 25. 12. 2026: »samodejni vpis agenta lina v obstoječe nastavitve Zeda«). Nove datoteke
 * ni: ustvari jo. Obstojeci doda ali posodobi SAMO agent_servers.lina (vstaviAgentaVJsonc); pred prvo spremembo shrani kopijo
 * settings.json.lina-kopija; zapis je zacasna datoteka + preimenovanje, tik pred njim se vsebina prebere se enkrat. »ze« = vnos je
 * ze tak. »rocno« = datoteke ne spremeni: simbolna ali trda povezava (dotfiles), ni navadna datoteka, nad 1 MiB, ni UTF-8, ni
 * razclenljiva, uporabnikov lasten ali dopolnjen vnos »lina«, mapa nastavitev prek simbolne povezave, kopije ni mogoce shraniti.
 * shortcut: izid »rocno« se uporabniku se ne pokaze; ko bo, uporabi odlomekZaZed.
 */
export async function vpisiAgentaVZed(vnos: VnosZedAgenta, datoteka: string = potNastavitevZeda()): Promise<"vpisano" | "ze" | "rocno"> {
  // mapa nastavitev ali mapa nad njo je simbolna povezava (dotfiles, stow): zapis bi sel v cilj povezave
  const mapa = path.dirname(datoteka);
  const nad = path.dirname(mapa);
  const povezava = async (p: string) => (await lstat(p).catch(() => null))?.isSymbolicLink() === true;
  if ((await povezava(mapa)) || (await povezava(nad))) return "rocno";
  if (!(await mkdir(mapa, { recursive: true }).then(() => true, () => false))) return "rocno";
  if ((await realpath(mapa).catch(() => "")) !== path.join(await realpath(path.dirname(nad)).catch(() => "\0"), path.basename(nad), path.basename(mapa))) return "rocno";
  // ustvari samo, ce datoteke (ali povezave) ni: cela vsebina v zacasno datoteko, nato link (obstojece ne prepise; datoteka se pojavi cela)
  const zacasna = path.join(mapa, zacasnoIme());
  const ustvarjena = await writeFile(zacasna, odlomekZaZed(vnos), { mode: 0o600, flag: "wx" }).then(() => link(zacasna, datoteka)).then(() => true, () => false);
  await rm(zacasna, { force: true });
  if (ustvarjena) return "vpisano";
  // cela vsebina obstojece datoteke; null = ni navadna datoteka brez povezav do 1 MiB (cev ne obesi: O_NONBLOCK)
  const preberi = async (): Promise<{ bajti: Buffer; nacin: number } | null> => {
    const f = await open(datoteka, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    try {
      let st = await f.stat();
      // tudi, ko drug proces datoteko pravkar ustvarja (link zgoraj): njegovo zacasno ime ni vec potrebno
      if (st.nlink === 2) {
        await odstraniOstanek(datoteka, st);
        st = await f.stat();
      }
      return st.isFile() && st.nlink === 1 && st.size <= 1024 * 1024 ? { bajti: await f.readFile(), nacin: st.mode & 0o777 } : null;
    } finally {
      await f.close();
    }
  };
  try {
    const stara = await preberi();
    if (!stara) return "rocno";
    const novo = vstaviAgentaVJsonc(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(stara.bajti), vnos);
    if (novo === "ze" || novo === null) return novo ?? "rocno";
    // kopija stanja pred Lininim PRVIM posegom (poznejsi je ne prepisejo)
    await writeFile(`${datoteka}.lina-kopija`, stara.bajti, { mode: 0o600, flag: "wx" }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "EEXIST") throw e;
    });
    // na mestu kopije je povezava ali mapa: kopije ni, zato Lina datoteke ne spremeni
    if (!(await lstat(`${datoteka}.lina-kopija`)).isFile()) return "rocno";
    const f = await open(zacasna, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
      await f.chmod(stara.nacin);
      await f.writeFile(novo, "utf8");
      await f.close();
      // uporabnik ali Zed je datoteko med tem spremenil: Lina odstopi, naslednji zagon poskusi znova
      if (!(await preberi())?.bajti.equals(stara.bajti)) return "rocno";
      // en sam poskus: ponavljanje (Windows) bi po preverbi zgoraj prepisalo uporabnikovo hkratno spremembo
      await zamenjajDatoteko(zacasna, datoteka, { rokMs: 0 });
      return "vpisano";
    } finally {
      await f.close().catch(() => {});
      await rm(zacasna, { force: true });
    }
  } catch {
    return "rocno";
  }
}
/** Odlomek nastavitev Zeda z agentom »lina« (za novo datoteko ali za rocni vnos). */
export const odlomekZaZed = (vnos: VnosZedAgenta): string => `${JSON.stringify({ agent_servers: { lina: vnos } }, null, 2)}\n`;
