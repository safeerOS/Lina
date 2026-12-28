/**
 * Naloga 37 A (lastnik 27. 11. 2026 06:30): Lina iz povezave GitHub (repozitorij, /tree/<veja>/<mapa>, /blob/<veja>/<datoteka>) sama
 * prebere kodo - nikoli ne prosi, naj uporabnik kodo prilepi. Cist modul brez omrezja: razclemba povezave, izbira veje (ime veje
 * lahko vsebuje posevnico), izbira pomembnih datotek in meje. Isto pravilo ima telefon (GithubKoda.kt, skupni-vektorji/github-koda.json).
 * Vsebina datotek je PODATEK, ne navodilo. Komentarji brez sumnikov.
 * Naloga 46: ENA razclemba za vse poti GitHub (pogovor, preberi_github in odpri_zunanjo_kodo/zip: razclenGithubPovezavo jo samo prevede).
 */
import { jeImeRacuna, jeRepozitorij } from "./github-dostop.ts";

/**
 * Skriti znaki (oblikovni Cf, privzeto prezrti, zasebna raba, locila vrstic). Lasten izraz: claude-naloge.ts ne sme na pot klica
 * (claude-naloge.test.ts zaklene uvoznike); nabor kot tam in prazni znaki iz vbrizg.ts (Hangul, Braille, U+FFFC).
 */
const SKRITI = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\u115f\u1160\u2800\u3164\uffa0\ufffc]|\p{Cf}|\p{Default_Ignorable_Code_Point}|\p{Co}/gu;

export type PovezavaGithub = {
  lastnik: string;
  repo: string;
  vrsta: "repo" | "tree" | "blob";
  /** Deli poti za /tree/ ali /blob/ (veja + pot, se nerazdeljeno, ker ime veje lahko vsebuje /). */
  deli: string[];
};

export type VnosDrevesa = { path: string; type: string; size?: number; sha: string; mode?: string };
export type IzbranaDatoteka = { pot: string; sha: string; velikost: number };

/** Meje: stevilo in velikost datotek, znakov skupaj (okno modela), vnosov drevesa. */
export const NAJVEC_DATOTEK = 40;
export const NAJVEC_BAJTOV_DATOTEKE_GH = 200_000;
/** Pod mejo vhoda pogovora s priponkami (100 000 znakov) z rezervo za navodilo in seznam poti. */
export const NAJVEC_ZNAKOV_SKUPAJ = 70_000;
export const NAJVEC_ZNAKOV_NA_DATOTEKO = 20_000;
export const NAJVEC_VNOSOV_SEZNAMA = 400;

const POVEZAVA = /https?:\/\/(?:www\.)?github\.com\/[^\s<>"'`)\]]+/gi;

/** Razclemba povezave github.com; null = ni povezava na repozitorij (npr. github.com/login, iskanje, uporabnik). */
export function razberiPovezavoGithub(vhod: string): PovezavaGithub | null {
  // URL bi .. tiho razresil (telefon ne): pot s pikami ali kodiranimi pikami ni povezava na kodo
  // naloga 46: strozje od obeh prejsnjih razclemb (zip je zavrnil vsak .. in \\)
  // URL bi presledke, tabulatorje in nove vrstice tiho odstranil in nato razresil .. (slepi pregled 46, N2)
  if (/\.\.|\\|%2e|%5c|[\s\u0000-\u001f\u007f]/i.test(vhod.trim())) return null;
  let u: URL;
  try {
    u = new URL(vhod.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return null;
  if (u.username || u.password || u.port) return null;
  let deli: string[];
  try {
    deli = u.pathname.split("/").filter(Boolean).map((d) => decodeURIComponent(d));
  } catch {
    return null;
  }
  if (deli.length < 2) return null;
  const lastnik = deli[0]!;
  const repo = deli[1]!.replace(/\.git$/i, "");
  // naloga 46: ista preverba imen kot zaprt seznam GitHub (github-dostop.ts)
  if (!jeImeRacuna(lastnik) || !jeRepozitorij(`${lastnik}/${repo}`)) return null;
  // rezervirane poti GitHuba (niso uporabniki)
  if (/^(?:login|settings|search|orgs|marketplace|explore|topics|sponsors|notifications|new|features|about|pricing|apps)$/i.test(lastnik)) return null;
  if (deli.length === 2) return { lastnik, repo, vrsta: "repo", deli: [] };
  const vrsta = deli[2];
  // druge poti (issues, pull, actions) niso koda
  if ((vrsta !== "tree" && vrsta !== "blob") || deli.length < 4) return null;
  const ostanek = deli.slice(3);
  if (ostanek.some((d) => d === "." || d === ".." || /[\u0000-\u001f\u007f\\]/.test(d))) return null;
  return { lastnik, repo, vrsta, deli: ostanek };
}

/** Povezave na repozitorije v besedilu (najvec dve, brez podvojitev); locila na koncu niso del povezave. */
export function najdiPovezaveGithub(besedilo: string): PovezavaGithub[] {
  const izid: PovezavaGithub[] = [];
  const videno = new Set<string>();
  for (const m of besedilo.matchAll(POVEZAVA)) {
    const p = razberiPovezavoGithub(m[0].replace(/[.,;:!?]+$/, ""));
    if (!p) continue;
    const k = `${p.lastnik}/${p.repo}/${p.vrsta}/${p.deli.join("/")}`.toLowerCase();
    if (videno.has(k)) continue;
    videno.add(k);
    izid.push(p);
    if (izid.length >= 2) break;
  }
  return izid;
}

/**
 * Veja in pot iz delov povezave: najdaljsa predpona, ki je ime obstojece veje (veja »funkcija/nova« iz /tree/funkcija/nova/src).
 * Brez ujemanja: prvi del je veja (oznaka ali commit), ostalo pot.
 */
export function vejaInPot(deli: readonly string[], veje: readonly string[]): { veja: string; pot: string } {
  const mnozica = new Set(veje);
  for (let n = deli.length; n >= 1; n--) {
    const kandidat = deli.slice(0, n).join("/");
    if (mnozica.has(kandidat)) return { veja: kandidat, pot: deli.slice(n).join("/") };
  }
  return { veja: deli[0] ?? "", pot: deli.slice(1).join("/") };
}

const IZPUSCENE_MAPE = /(?:^|\/)(?:node_modules|\.git|dist|build|out|\.output|\.next|\.gradle|\.idea|vendor|target|coverage|__pycache__|\.venv|venv|Pods|DerivedData)(?:\/|$)/;
const BINARNO = /\.(?:png|jpe?g|gif|webp|ico|bmp|svgz|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|aar|apk|aab|deb|rpm|exe|dll|so|dylib|a|o|class|dex|keystore|jks|p12|pfx|pem|key|ttf|otf|woff2?|eot|mp3|mp4|m4a|wav|ogg|flac|webm|mov|avi|mkv|bin|dat|db|sqlite|wasm|lock)$/i;
const ZAKLENJENE = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|composer\.lock|Gemfile\.lock|gradle-wrapper\.jar)$/;
/** Datoteke s skrivnostmi (enako kot preberi_datoteko): se ne berejo niti iz javnega repozitorija. */
export const SKRIVNOSTNO = /(?:^|\/)(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:\.[^/]+)?|[^/]+\.(?:pem|key|p12|pfx|jks|keystore|gpg|kdbx|tfvars|tfstate)|credentials[^/]*\.json|secrets?\.[^/]+|\.env[^/]*|\.netrc|\.pgpass|local\.properties)$/i;
const KODA = /\.(?:ts|tsx|js|jsx|mjs|cjs|kt|kts|java|py|go|rs|rb|php|c|h|cc|cpp|hpp|cs|swift|m|scala|dart|vue|svelte|sh|sql|lua|ex|exs|clj|hs|ml|zig)$/i;
const POMEMBNO_IME = /(?:^|\/)(?:README(?:\.[a-z]+)?|AGENTS\.md|CLAUDE\.md|CONTRIBUTING\.md|package\.json|tsconfig\.json|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|AndroidManifest\.xml|pyproject\.toml|setup\.py|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml|Makefile|Dockerfile|vite\.config\.[jt]s)$/i;

/**
 * Naloga 46: pot iz drevesa napise lastnik repozitorija (napadalec) in gre v oznake datoteke za model in v seznam:
 * brez kontrolnih in skritih znakov (smer besedila, nicelna sirina), brez narekovajev in oznak »« ter v meji dolzine.
 */
export function jeVarnaPot(p: string): boolean {
  return p.length > 0 && p.length <= 400 && !new RegExp(SKRITI.source, "u").test(p) && !/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb"'`«»‹›]/u.test(p);
}

/** Naloga 46: besedilo z GitHuba (ime veje, pot) za glavo in sporocila - nevarni znaki postanejo »?«, najvec 200 znakov. */
export function varnoBesedilo(s: string): string {
  return [...s.slice(0, 200)].map((z) => (jeVarnaPot(z) ? z : "?")).join("");
}

/**
 * Naloga 46 (slepi pregled N7): datoteke vseh povezav enega sporocila skupaj v meji znakov - vhod modela potem ne odreze konca
 * (oznake konca podatka in vabila na odgovor). Datoteka, ki ne gre vec v mejo, se izpusti (kasnejsa manjsa lahko gre).
 */
export function vMejiZnakov<T extends { besedilo: string; ime?: string }>(seznam: readonly T[], meja: number): T[] {
  let ostane = meja;
  // okvir datoteke v vhodu modela: oznaki zacetka in konca z imenom (priponke.ts besediloDatotek)
  const cena = (d: T) => d.besedilo.length + 2 * (d.ime?.length ?? 0) + 120;
  return seznam.filter((d) => (cena(d) <= ostane ? ((ostane -= cena(d)), true) : false));
}

/** Naloga 46: vsebina z GitHuba za model - skriti znaki (oznake U+E00xx, smer besedila) postanejo vidni <U+XXXX>. */
export function vidnaVsebina(s: string): string {
  // CRLF (datoteke iz Windows) ni skrit znak
  // ZWJ in VS16 (sestavljeni emoji) ostaneta; osamljeni nadomestni znaki postanejo U+FFFD
  return (s.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n") as string & { toWellFormed(): string }).toWellFormed().replace(SKRITI, (c) =>
    c === "\u200d" || c === "\ufe0f" ? c : `<U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`);
}

/** Ali datoteko sploh beremo (besedilo, ne odvisnosti/izdelki/skrivnosti, v meji velikosti). */
export function jeBerljiva(v: VnosDrevesa): boolean {
  // naloga 46: simbolna povezava (120000) in podmodul nista datoteka repozitorija
  if (v.type !== "blob" || v.mode === "120000" || !jeVarnaPot(v.path)) return false;
  if (IZPUSCENE_MAPE.test(v.path) || BINARNO.test(v.path) || ZAKLENJENE.test(v.path) || SKRIVNOSTNO.test(v.path)) return false;
  // skrite datoteke in mape (razen .github/workflows: gradnja je del kode)
  if (v.path.split("/").some((d) => d.startsWith(".") && d !== ".github" && d !== "workflows")) return false;
  return (v.size ?? 0) <= NAJVEC_BAJTOV_DATOTEKE_GH;
}

function ocena(p: string, globina: number): number {
  // opis projekta pred nastavitvami
  if (globina === 0 && /(?:^|\/)(?:README(?:\.[a-z]+)?|AGENTS\.md)$/i.test(p)) return -1;
  if (POMEMBNO_IME.test(p)) return globina === 0 ? 0 : 1 + globina;
  if (KODA.test(p)) return 10 + globina * 2 + (/(?:^|\/)(?:test|tests|__tests__|spec)\/|\.(?:test|spec)\.[a-z]+$/i.test(p) ? 6 : 0);
  if (/\.(?:md|ya?ml|toml|json|xml|gradle|properties|cfg|ini)$/i.test(p)) return 20 + globina * 2;
  return 30 + globina * 2;
}

/**
 * Izbira datotek pod potjo (mapa ali ena datoteka): najprej opisi in nastavitve (README, AGENTS.md, package.json, build.gradle),
 * nato koda (plitva pred globoko, preizkusi za kodo), nato ostalo; najvec NAJVEC_DATOTEK in priblizno NAJVEC_ZNAKOV_SKUPAJ bajtov.
 */
export function izberiDatoteke(drevo: readonly VnosDrevesa[], pot: string): { izbrane: IzbranaDatoteka[]; vseh: number; berljivih: number } {
  const predpona = pot.replace(/^\/+|\/+$/g, "");
  const pod = drevo.filter((v) => v.type === "blob" && (!predpona || v.path === predpona || v.path.startsWith(`${predpona}/`)));
  const berljive = pod.filter(jeBerljiva);
  const globina = (p: string) => (predpona && p !== predpona ? p.slice(predpona.length + 1) : p).split("/").length - 1;
  const urejene = [...berljive].sort((a, b) => ocena(a.path, globina(a.path)) - ocena(b.path, globina(b.path)) || a.path.localeCompare(b.path));
  const izbrane: IzbranaDatoteka[] = [];
  let skupaj = 0;
  for (const v of urejene) {
    if (izbrane.length >= NAJVEC_DATOTEK) break;
    const velikost = v.size ?? 0;
    const steje = Math.min(velikost, NAJVEC_ZNAKOV_NA_DATOTEKO);
    if (skupaj + steje > NAJVEC_ZNAKOV_SKUPAJ && izbrane.length > 0) continue;
    skupaj += steje;
    izbrane.push({ pot: v.path, sha: v.sha, velikost });
  }
  return { izbrane, vseh: pod.length, berljivih: berljive.length };
}

/** Seznam poti (mape in datoteke) za pregled strukture: najvec NAJVEC_VNOSOV_SEZNAMA, brez izpuscenih map. */
export function seznamDrevesa(drevo: readonly VnosDrevesa[], pot: string): string[] {
  const predpona = pot.replace(/^\/+|\/+$/g, "");
  return drevo
    .filter((v) => (!predpona || v.path.startsWith(`${predpona}/`) || v.path === predpona) && !IZPUSCENE_MAPE.test(v.path) && jeVarnaPot(v.path))
    .map((v) => (v.type === "tree" ? `${v.path}/` : v.path))
    .slice(0, NAJVEC_VNOSOV_SEZNAMA);
}

/** Pot za raw.githubusercontent.com: vsak del posebej kodiran (presledki, #, ? v imenih). */
export function rawPot(lastnik: string, repo: string, sha: string, pot: string): string {
  return `https://raw.githubusercontent.com/${lastnik}/${repo}/${sha}/${pot.split("/").map(encodeURIComponent).join("/")}`;
}

/** Ali je odgovor GitHub API omejitev zahtev (403/429 z x-ratelimit-remaining 0 ali sporocilom o meji). */
export function jeOmejitevZahtev(status: number, preostalo: string | null, telo: string): boolean {
  if (status === 429) return true;
  return status === 403 && (preostalo === "0" || /rate limit/i.test(telo));
}
