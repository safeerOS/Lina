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
  vejaInPot,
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
const ROK_MS = 60_000;

const privzetoAnonimno = async (url: string): Promise<OdgovorAnonimno> => {
  const h = new URL(url).hostname;
  if (h !== "api.github.com" && h !== "raw.githubusercontent.com") throw new GithubKodaNapaka("Nedovoljen streznik.");
  // brez preusmeritev: drug streznik ni dovoljen
  const r = await fetch(url, { redirect: "error", headers: { Accept: "application/vnd.github+json", "User-Agent": "Lina" }, signal: AbortSignal.timeout(20_000) });
  const dolzina = Number(r.headers.get("content-length") ?? "0");
  if (dolzina > NAJVEC_BAJTOV_ODGOVORA) throw new GithubKodaNapaka("Odgovor je prevelik.");
  const telo = await r.text();
  if (telo.length > NAJVEC_BAJTOV_ODGOVORA) throw new GithubKodaNapaka("Odgovor je prevelik.");
  return { status: r.status, telo, preostalo: r.headers.get("x-ratelimit-remaining") };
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
  if (!sha) throw new GithubKodaNapaka(`Veje »${veja.slice(0, 100)}« v repozitoriju ${repo} ne najdem.`);

  const drevoJson = (await api(`repos/${repo}/git/trees/${sha}?recursive=1`)) as { tree?: unknown; truncated?: unknown } | null;
  if (!drevoJson || !Array.isArray(drevoJson.tree)) throw new GithubKodaNapaka("Seznama datotek ni bilo mogoce prebrati.");
  const drevo: VnosDrevesa[] = (drevoJson.tree as Array<Record<string, unknown>>)
    .filter((v) => typeof v?.path === "string" && typeof v.type === "string" && typeof v.sha === "string")
    .map((v) => ({ path: v.path as string, type: v.type as string, sha: v.sha as string, size: typeof v.size === "number" ? v.size : 0 }));
  if (pot && !drevo.some((v) => v.path === pot || v.path.startsWith(`${pot}/`))) throw new GithubKodaNapaka(`Poti »${pot.slice(0, 200)}« na veji ${veja} ni.`);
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

/** Glava za model in uporabnika (koda sestavi dejstva, model jih ne ugiba). */
export function povzetekBranja(k: KodaGithub): string {
  const kje = `${k.repozitorij}, veja ${k.veja}${k.pot ? `, pot ${k.pot}` : ""}`;
  return `Prebrala sem kodo z GitHuba (${kje}${k.zaseben ? ", zasebni repozitorij" : ""}): ${k.datoteke.length} izbranih od ${k.berljivih} berljivih datotek (vseh ${k.vseh})${k.okrnjeno ? "; seznam GitHuba je okrnjen" : ""}.`;
}

/** Datoteke za pogovor: najprej struktura, nato izbrane datoteke (vsaka v oznakah podatka pri klicatelju). */
export function besedilaKode(k: KodaGithub): DatotekaKode[] {
  return [{ pot: `${k.repozitorij} (struktura)`, besedilo: k.seznam.join("\n") }, ...k.datoteke.map((d) => ({ pot: `${k.repozitorij}/${d.pot}`, besedilo: d.besedilo }))];
}
