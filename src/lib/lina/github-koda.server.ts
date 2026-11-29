/**
 * Naloga 37 A: branje kode iz povezave GitHub. Javni repozitorij brez kljuca (api.github.com brez prijave + raw.githubusercontent.com),
 * zasebni z lastnikovim dostopom iz Nastavitve > GitHub (githubZahteva: zeton ali gh, samo na api.github.com, zaprt seznam poti).
 * Zeton nikoli ne gre na raw ali drug streznik in nikoli v izid. Drevo in vsebina se berejo po SHA (pot datoteke ni del naslova API).
 * Vsebina je nezaupan PODATEK. Komentarji brez sumnikov.
 */
import { resolveDataDir } from "./store.server.ts";
import {
  izberiDatoteke,
  jeOmejitevZahtev,
  NAJVEC_ZNAKOV_NA_DATOTEKO,
  rawPot,
  seznamDrevesa,
  varnoBesedilo,
  vejaInPot,
  vidnaVsebina,
  type PovezavaGithub,
  type VnosDrevesa,
} from "./github-koda.ts";

export type OdgovorAnonimno = { status: number; telo: string; preostalo: string | null };

export type OdvGithubKoda = {
  /** GET brez prijave (samo api.github.com in raw.githubusercontent.com, naslov sestavi ta modul); privzeto fetch. */
  anonimno?: (url: string) => Promise<OdgovorAnonimno>;
  /** GET z lastnikovim dostopom (relativna pot API); privzeto githubZahteva. Brez dostopa vrze. */
  prijavljeno?: (pot: string) => Promise<{ status: number; json: unknown }>;
  /** Ali je dostop GitHub nastavljen; privzeto nacinDostopaGithub. */
  imaDostop?: () => Promise<boolean>;
  rokMs?: number;
};

export type DatotekaKode = { pot: string; besedilo: string };
export type KodaGithub = {
  repozitorij: string;
  veja: string;
  pot: string;
  /** Prebrano z lastnikovim dostopom (zasebni podatek). */
  prijava: boolean;
  zaseben: boolean;
  seznam: string[];
  datoteke: DatotekaKode[];
  vseh: number;
  berljivih: number;
  okrnjeno: boolean;
};

export class GithubKodaNapaka extends Error {}

const API = "https://api.github.com";
const NAJVEC_BAJTOV_ODGOVORA = 12 * 1024 * 1024;
const NAJVEC_ZNAKOV_STRUKTURE = 12_000;
const ROK_MS = 60_000;

/** Naloga 46: gostitelji za branje kode (pogovor, preberi_github) in za prenos zipa (odpri_zunanjo_kodo). */
export const GOSTITELJI_BRANJA: ReadonlySet<string> = new Set(["api.github.com", "raw.githubusercontent.com"]);
export const GOSTITELJI_ZIPA: ReadonlySet<string> = new Set(["api.github.com", "codeload.github.com"]);
const PREUSMERITVE = new Set([301, 302, 303, 307, 308]);

export type OdgovorGithub = { status: number; bajti: Buffer; glave: Headers };

/**
 * Naloga 46: EN prenos za vse poti GitHub. Preusmeritve rocno (najvec 5): vsak skok https, brez uporabnika/vrat in z gostiteljem s
 * seznama, PREDEN gre zahteva tja. Zeton samo v glavi za api.github.com (nikoli raw, codeload ali drug streznik). Telo se bere po
 * kosih z mejo bajtov (ogromna datoteka ali neskoncen tok ne napolni pomnilnika).
 */
export async function githubGet(
  url: string,
  o: { dovoljeni: ReadonlySet<string>; najvecBajtov: number; zeton?: string; fetch?: typeof fetch; rokMs?: number },
): Promise<OdgovorGithub> {
  const f = o.fetch ?? globalThis.fetch;
  const dovoljen = (n: string): URL => {
    const u = new URL(n);
    if (u.protocol !== "https:" || u.username || u.password || u.port || !o.dovoljeni.has(u.hostname)) {
      // brez imena gostitelja: sporocilo gre v pogovor zunaj oznak podatka (slepi pregled 3)
      throw new GithubKodaNapaka("Nedovoljena preusmeritev na tuj gostitelj.");
    }
    return u;
  };
  let naslov = url;
  for (let skok = 0; skok <= 5; skok++) {
    const u = dovoljen(naslov);
    const glave: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "Lina" };
    if (o.zeton && u.hostname === "api.github.com") glave.Authorization = `Bearer ${o.zeton}`;
    const r = await f(naslov, { method: "GET", headers: glave, redirect: "manual", signal: AbortSignal.timeout(o.rokMs ?? 20_000) });
    // fetch, ki je preusmeritvi vseeno sledil, pove koncni naslov: tudi ta mora biti na seznamu
    if (r.url) dovoljen(r.url);
    if (PREUSMERITVE.has(r.status)) {
      const kam = r.headers.get("location");
      await r.body?.cancel().catch(() => undefined);
      if (!kam) throw new GithubKodaNapaka("GitHub je vrnil preusmeritev brez cilja.");
      naslov = new URL(kam, naslov).toString();
      continue;
    }
    return { status: r.status, bajti: await preberiZMejo(r, o.najvecBajtov), glave: r.headers };
  }
  throw new GithubKodaNapaka("Prevec preusmeritev.");
}

async function preberiZMejo(r: Response, meja: number): Promise<Buffer> {
  const prevec = (n: number) => new GithubKodaNapaka(`Odgovor presega največjo dovoljeno velikost (${n} > ${meja} B).`);
  const cl = Number(r.headers.get("content-length") ?? "0");
  if (cl > meja) throw prevec(cl);
  if (!r.body) {
    const ab = await r.arrayBuffer();
    if (ab.byteLength > meja) throw prevec(ab.byteLength);
    return Buffer.from(ab);
  }
  const bralnik = r.body.getReader();
  const deli: Uint8Array[] = [];
  let skupaj = 0;
  for (;;) {
    const { done, value } = await bralnik.read();
    if (done) break;
    skupaj += value.length;
    if (skupaj > meja) {
      await bralnik.cancel().catch(() => undefined);
      throw prevec(skupaj);
    }
    deli.push(value);
  }
  return Buffer.concat(deli);
}

const privzetoAnonimno = async (url: string): Promise<OdgovorAnonimno> => {
  const r = await githubGet(url, { dovoljeni: GOSTITELJI_BRANJA, najvecBajtov: NAJVEC_BAJTOV_ODGOVORA });
  return { status: r.status, telo: r.bajti.toString("utf8"), preostalo: r.glave.get("x-ratelimit-remaining") };
};

const SPOROCILO_MEJA = "GitHub je omejil branje brez prijave (60 zahtev na uro). Povežite GitHub v Nastavitve → GitHub ali poskusite čez eno uro.";
const SPOROCILO_NI = "Repozitorija ne najdem ali je zaseben. Za zasebni repozitorij povežite GitHub v Nastavitve → GitHub.";

function json(telo: string): unknown {
  try {
    return JSON.parse(telo);
  } catch {
    return null;
  }
}

function utf8(b: Buffer): string | null {
  if (b.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return null;
  }
}

/** Prebere kodo iz razclenjene povezave; ob napaki vrze GithubKodaNapaka z razumljivim sporocilom (brez zetona). */
export async function preberiKodoGithub(p: PovezavaGithub, dir?: string, o: OdvGithubKoda = {}): Promise<KodaGithub> {
  const root = resolveDataDir(dir);
  const anonimno = o.anonimno ?? privzetoAnonimno;
  const prijavljeno = o.prijavljeno ?? (async (pot: string) => (await import("./github-dostop.server.ts")).githubZahteva(pot, {}, root));
  const imaDostop = o.imaDostop ?? (async () => (await (await import("./github-dostop.server.ts")).nacinDostopaGithub(root)) !== null);
  const konec = Date.now() + (o.rokMs ?? ROK_MS);
  const repo = `${p.lastnik}/${p.repo}`;
  let prijava = false;

  /** API GET: najprej brez prijave; ce repozitorija ni (404/401/403 brez meje) in je dostop nastavljen, z lastnikovim dostopom. */
  async function api(pot: string): Promise<unknown> {
    if (Date.now() > konec) throw new GithubKodaNapaka("Branje repozitorija je trajalo predolgo.");
    if (!prijava) {
      const r = await anonimno(`${API}/${pot}`).catch(() => null);
      if (r && r.status === 200) return json(r.telo);
      if (r && jeOmejitevZahtev(r.status, r.preostalo, r.telo) && !(await imaDostop())) throw new GithubKodaNapaka(SPOROCILO_MEJA);
      if (!(await imaDostop())) {
        if (!r) throw new GithubKodaNapaka("GitHub ni dosegljiv. Preverite povezavo z internetom.");
        throw new GithubKodaNapaka(r.status === 404 || r.status === 401 || r.status === 403 ? SPOROCILO_NI : `GitHub je vrnil napako ${r.status}.`);
      }
      prijava = true;
    }
    const r = await prijavljeno(pot).catch(() => null);
    if (!r || r.status !== 200) throw new GithubKodaNapaka(SPOROCILO_NI);
    return r.json;
  }

  const info = (await api(`repos/${repo}`)) as { default_branch?: unknown; private?: unknown } | null;
  if (!info || typeof info.default_branch !== "string") throw new GithubKodaNapaka(SPOROCILO_NI);
  const zaseben = info.private === true;

  // veje (do 300): ime veje lahko vsebuje posevnico, SHA zadnjega commita
  const veje = new Map<string, string>();
  for (let stran = 1; stran <= 3; stran++) {
    const s = await api(`repos/${repo}/branches?per_page=100&page=${stran}`);
    if (!Array.isArray(s)) break;
    for (const v of s as Array<{ name?: unknown; commit?: { sha?: unknown } }>) {
      if (typeof v?.name === "string" && typeof v.commit?.sha === "string" && /^[0-9a-f]{40}$/.test(v.commit.sha)) veje.set(v.name, v.commit.sha);
    }
    if (s.length < 100) break;
  }
  const { veja, pot } = p.vrsta === "repo" ? { veja: info.default_branch, pot: "" } : vejaInPot(p.deli, [...veje.keys()]);
  const sha = veje.get(veja) ?? (/^[0-9a-f]{40}$/.test(veja) ? veja : null);
  // naloga 46 (slepi pregled 2, N1): ime veje je lahko privzeta veja napadalca - sporocilo gre v pogovor, zato brez imena
  if (!sha) throw new GithubKodaNapaka(`Veje iz povezave v repozitoriju ${repo} ne najdem.`);

  const drevoJson = (await api(`repos/${repo}/git/trees/${sha}?recursive=1`)) as { tree?: unknown; truncated?: unknown } | null;
  if (!drevoJson || !Array.isArray(drevoJson.tree)) throw new GithubKodaNapaka("Seznama datotek ni bilo mogoce prebrati.");
  const drevo: VnosDrevesa[] = (drevoJson.tree as Array<Record<string, unknown>>)
    .filter((v) => typeof v?.path === "string" && typeof v.type === "string" && typeof v.sha === "string")
    .map((v) => ({ path: v.path as string, type: v.type as string, sha: v.sha as string, size: typeof v.size === "number" ? v.size : 0, ...(typeof v.mode === "string" ? { mode: v.mode } : {}) }));
  if (pot && !drevo.some((v) => v.path === pot || v.path.startsWith(`${pot}/`))) throw new GithubKodaNapaka(`Poti iz povezave v repozitoriju ${repo} ni.`);
  const { izbrane, vseh, berljivih } = izberiDatoteke(drevo, pot);

  const datoteke: DatotekaKode[] = [];
  for (const d of izbrane) {
    if (Date.now() > konec) break;
    let bajti: Buffer | null = null;
    if (prijava) {
      const b = (await api(`repos/${repo}/git/blobs/${d.sha}`).catch(() => null)) as { content?: unknown; encoding?: unknown } | null;
      if (b && b.encoding === "base64" && typeof b.content === "string") bajti = Buffer.from(b.content.replace(/\s+/g, ""), "base64");
    } else {
      // javno: raw ne steje v mejo 60 zahtev API na uro; zeton nikoli ne gre sem
      const r = await anonimno(rawPot(p.lastnik, p.repo, sha, d.pot)).catch(() => null);
      if (r?.status === 200) bajti = Buffer.from(r.telo, "utf8");
    }
    const besedilo = bajti ? utf8(bajti) : null;
    if (besedilo === null) continue;
    datoteke.push({ pot: d.pot, besedilo: besedilo.length > NAJVEC_ZNAKOV_NA_DATOTEKO ? `${besedilo.slice(0, NAJVEC_ZNAKOV_NA_DATOTEKO)}\n[… datoteka je daljsa]` : besedilo });
  }
  return { repozitorij: repo, veja, pot, prijava, zaseben, seznam: seznamDrevesa(drevo, pot), datoteke, vseh, berljivih, okrnjeno: drevoJson.truncated === true };
}

/** Naloga 46: ime veje za povezavo v izidu orodja (napise ga lastnik repozitorija). */
export const varnaVeja = (v: string): string => varnoBesedilo(v);

/**
 * Glava za model in uporabnika (koda sestavi dejstva, model jih ne ugiba). brezImen (pogovor, slepi pregled 46 N5): glava gre za
 * lastnikovim besedilom zunaj oznak podatka, zato brez imena veje in poti (napise ju lastnik repozitorija) - ti sta v strukturi.
 */
export function povzetekBranja(k: KodaGithub, brezImen = false): string {
  // naloga 46: ime veje in pot napise lastnik repozitorija ali povezave - brez skritih znakov in narekovajev
  const kje = brezImen ? k.repozitorij : `${k.repozitorij}, veja ${varnoBesedilo(k.veja)}${k.pot ? `, pot ${varnoBesedilo(k.pot)}` : ""}`;
  return `Prebrala sem kodo z GitHuba (${kje}${k.zaseben ? ", zasebni repozitorij" : ""}): ${k.datoteke.length} izbranih od ${k.berljivih} berljivih datotek (vseh ${k.vseh})${k.okrnjeno ? "; seznam GitHuba je okrnjen" : ""}.`;
}

/** Datoteke za pogovor: najprej struktura, nato izbrane datoteke (vsaka v oznakah podatka pri klicatelju). */
export function besedilaKode(k: KodaGithub): DatotekaKode[] {
  // naloga 46: veja in pot (lahko od lastnika repozitorija) samo v podatku; vsebina s skritimi znaki vidno oznacena (slepi pregled N4)
  const glava = `veja: ${varnoBesedilo(k.veja)}${k.pot ? `\npot: ${varnoBesedilo(k.pot)}` : ""}\n`;
  const seznam = k.seznam.join("\n");
  // struktura ima svojo mejo (400 poti po 400 znakov bi izrinilo vse datoteke iz skupne meje pogovora)
  const struktura = seznam.length > NAJVEC_ZNAKOV_STRUKTURE ? `${seznam.slice(0, NAJVEC_ZNAKOV_STRUKTURE)}\n[… seznam je daljsi]` : seznam;
  return [{ pot: `${k.repozitorij} (struktura)`, besedilo: glava + struktura }, ...k.datoteke.map((d) => ({ pot: `${k.repozitorij}/${d.pot}`, besedilo: vidnaVsebina(d.besedilo) }))];
}
