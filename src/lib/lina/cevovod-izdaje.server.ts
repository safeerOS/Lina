/**
 * Strežniška izvedba 1-klik cevovoda izdaje (Lina 0.2.23).
 * - Eno vprašanje -> potrditev z "da" na računalniku ALI na telefonu (prek podpisanega POST /naloga).
 * - Izvaja izključno z execFile (brez shell vbrizga), brez force-push in brez brisanja uporabnikovih podatkov.
 * - Strogo samo za asistentko (nikoli dostopno tajnici).
 */
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { readJsonFile, writeJson } from "./store.server.ts";
import {
  ROK_PREDLOGA_IZDAJE_MS,
  oblikujIzidCevovoda,
  vprasanjeZaPotrditevIzdaje,
  zaznajVrstoCilja,
  type IzidCevovoda,
  type KorakIzida,
  type PredlogIzdaje,
  type VrstaCiljaIzdaje,
} from "./cevovod-izdaje.ts";
import { okoljeUkazov } from "./okolje-ukazov.server.ts";

const execFileAsync = promisify(execFile);
export const CEVOVOD_DATOTEKA = "cevovod-izdaje.json";

export type ZagonUkaza = (
  ukaz: string,
  arg: string[],
  cwd: string,
  timeoutMs?: number,
) => Promise<{ ok: boolean; stdout: string; stderr: string; koda: number }>;

async function privzetiZagon(ukaz: string, arg: string[], cwd: string, timeoutMs = 180_000): Promise<{ ok: boolean; stdout: string; stderr: string; koda: number }> {
  try {
    const r = await execFileAsync(ukaz, arg, { cwd, env: await okoljeUkazov(process.env, ukaz === "gh" || ukaz === "git"), timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 });
    return { ok: true, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? ""), koda: 0 };
  } catch (e: unknown) {
    const err = e as { stdout?: string; stderr?: string; code?: number; message?: string };
    return {
      ok: false,
      stdout: String(err.stdout ?? ""),
      stderr: String(err.stderr ?? err.message ?? "napaka"),
      koda: typeof err.code === "number" ? err.code : 1,
    };
  }
}

export async function cakajociPredlogIzdaje(root: string, zdajMs = Date.now()): Promise<PredlogIzdaje | null> {
  const p = await readJsonFile<PredlogIzdaje>(root, CEVOVOD_DATOTEKA).catch(() => null);
  if (!p || typeof p.id !== "string" || typeof p.mapa !== "string" || typeof p.veja !== "string") return null;
  if (p.poteceMs <= zdajMs) {
    await pocistiPredlogIzdaje(root);
    return null;
  }
  return p;
}

/** Absolutna pot (/... ali ~/...) iz zahteve lastnika; null = je ni. */
function mapaIzBesedila(besedilo: string): string | null {
  const m = besedilo.match(/(?:^|\s)((?:\/|~\/)[^\s"'«»,;]+)/);
  if (!m) return null;
  const pot = m[1]!.replace(/[.)]+$/, "");
  return pot.startsWith("~/") ? (process.env.HOME ? path.join(process.env.HOME, pot.slice(2)) : null) : pot;
}

export async function pocistiPredlogIzdaje(root: string): Promise<void> {
  await writeJson(root, CEVOVOD_DATOTEKA, null).catch(() => undefined);
}

/** Pripravi enoten predlog izdaje in vrne vprašanje, na katerega lastnik odgovori z "da" (na PC ali telefonu). */
export async function pripraviPredlogIzdaje(
  root: string,
  besedilo: string,
  opcije: { mapa?: string; veja?: string; vrsta?: VrstaCiljaIzdaje; en?: boolean; zdajMs?: number; zazeni?: ZagonUkaza } = {},
): Promise<{ predlog: PredlogIzdaje | null; vprasanje: string }> {
  const zazeni = opcije.zazeni ?? privzetiZagon;
  const vrsta = opcije.vrsta ?? zaznajVrstoCilja(besedilo);
  // A-K3 (0.2.50): brez izrecne mape (opcija ali absolutna pot v zahtevi) ni predloga; stara privzeta mapa bi izdala napacno kopijo
  const izBesedila = opcije.mapa ?? mapaIzBesedila(besedilo);
  const privzetaMapa = izBesedila ? path.resolve(izBesedila) : null;
  if (!privzetaMapa) {
    await pocistiPredlogIzdaje(root); // star predlog ne sme cakati na »da« za drugo zahtevo
    return {
      predlog: null,
      vprasanje: opcije.en
        ? "For a release I need the full path of the working copy (e.g. /home/…/lina-delo/<folder>). Send the request again with the path."
        : "Za izdajo potrebujem celotno pot delovne kopije (npr. /home/…/lina-delo/<mapa>). Zahtevo pošljite znova s potjo.",
    };
  }
  let veja = opcije.veja ?? "";
  if (!veja && existsSync(privzetaMapa)) {
    // samo koren delovne kopije: podmapa tujega repozitorija bi potisnila njegovo vejo
    const k = await zazeni("git", ["rev-parse", "--show-toplevel"], privzetaMapa, 10_000);
    if (k.ok && path.resolve(k.stdout.trim()) === realpathSync(privzetaMapa)) { // git vrne pravo pot (brez simbolnih povezav)
      const g = await zazeni("git", ["rev-parse", "--abbrev-ref", "HEAD"], privzetaMapa, 10_000);
      if (g.ok && g.stdout.trim()) veja = g.stdout.trim();
    }
  }
  if (!veja) {
    await pocistiPredlogIzdaje(root);
    return {
      predlog: null,
      vprasanje: opcije.en ? `${privzetaMapa} is not a git working copy: no release proposal.` : `${privzetaMapa} ni delovna kopija git: predloga izdaje nisem pripravila.`,
    };
  }

  const zdajMs = opcije.zdajMs ?? Date.now();
  const predlog: PredlogIzdaje = {
    id: `izd-${zdajMs.toString(36)}`,
    mapa: privzetaMapa,
    veja,
    vrsta,
    ustvarjenoMs: zdajMs,
    poteceMs: zdajMs + ROK_PREDLOGA_IZDAJE_MS,
  };
  await writeJson(root, CEVOVOD_DATOTEKA, predlog);
  return { predlog, vprasanje: vprasanjeZaPotrditevIzdaje(predlog, opcije.en === true) };
}

/** Korene, kjer se predlog ravno prevzema (sinhrona zapora: dva hkratna »da« ne prebereta istega predloga). */
const prevzemanje = new Set<string>();

/** Prebere in porabi cakajoci predlog; hkratni drugi klic za isti koren dobi null. */
async function vzemiPredlogIzdaje(root: string): Promise<PredlogIzdaje | null> {
  if (prevzemanje.has(root)) return null;
  prevzemanje.add(root);
  try {
    const p = await cakajociPredlogIzdaje(root);
    if (p) await pocistiPredlogIzdaje(root);
    return p;
  } finally {
    prevzemanje.delete(root);
  }
}

/**
 * Izvede potrjeni cevovod izdaje (CodeRabbit -> git push -> GitHub CI -> paket -> namestitev brez brisanja podatkov).
 * Predlog se takoj porabi (enkratna potrditev).
 */
export async function potrdiInIzvediIzdajo(
  root: string,
  opcije: { en?: boolean; zazeni?: ZagonUkaza; obKoraku?: (sporocilo: string) => void } = {},
): Promise<{ ok: boolean; besedilo: string; izid: IzidCevovoda }> {
  const predlog = await vzemiPredlogIzdaje(root);
  if (!predlog) {
    const prazno: IzidCevovoda = { ok: false, koraki: [], povzetek: opcije.en ? "No pending release proposal." : "Ni čakajočega predloga izdaje (ali je potekel)." };
    return { ok: false, besedilo: prazno.povzetek, izid: prazno };
  }

  const zazeni = opcije.zazeni ?? privzetiZagon;
  const koraki: KorakIzida[] = [];
  const javi = (s: string) => {
    try {
      opcije.obKoraku?.(s);
    } catch {
      /* prezri */
    }
  };

  if (!existsSync(predlog.mapa) && !opcije.zazeni) {
    const izid: IzidCevovoda = {
      ok: false,
      koraki: [{ korak: "Delovna mapa", ok: false, opis: `Mapa ${predlog.mapa} ne obstaja.` }],
      povzetek: "",
    };
    return { ok: false, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
  }

  // 1. CodeRabbit pregled
  javi("1/4: Zaganjam pregled kode z orodjem CodeRabbit ...");
  const cr = await zazeni("coderabbit", ["review", "--plain", "--type", "committed"], predlog.mapa, 240_000);
  const crUgotovitev = /\bMajor\s+[1-9]\d*/i.test(cr.stdout);
  if (!cr.ok || crUgotovitev) {
    koraki.push({
      korak: "CodeRabbit pregled",
      ok: false,
      opis: crUgotovitev ? "Najdene resne (Major) ugotovitve — potisk in namestitev ustavljena." : `Pregled ni uspel (${cr.stderr.slice(0, 140)}).`,
    });
    const izid: IzidCevovoda = { ok: false, koraki, povzetek: "" };
    return { ok: false, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
  }
  koraki.push({ korak: "CodeRabbit pregled", ok: true, opis: "Brez resnih (Major) napak." });

  // 2. Git push (brez --force, brez brisanja)
  javi(`2/4: Potiskam vejo ${predlog.veja} na GitHub ...`);
  const push = await zazeni("git", ["push", "-u", "origin", predlog.veja], predlog.mapa, 60_000);
  if (!push.ok) {
    koraki.push({ korak: "Git push", ok: false, opis: push.stderr.slice(0, 160) || "Potisk ni uspel." });
    const izid: IzidCevovoda = { ok: false, koraki, povzetek: "" };
    return { ok: false, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
  }
  koraki.push({ korak: "Git push", ok: true, opis: `Potisnjeno na origin/${predlog.veja}.` });

  // 3. GitHub CI / gradnja paketa
  if (predlog.vrsta === "android") {
    javi("3/4: Sprožam podpisano GitHub CI gradnjo (gradnja.yml) ...");
    const ci = await zazeni("gh", ["workflow", "run", "gradnja.yml", "--ref", predlog.veja], predlog.mapa, 30_000);
    koraki.push({
      korak: "GitHub Actions CI",
      ok: ci.ok,
      opis: ci.ok ? `Sprožen workflow gradnja.yml na veji ${predlog.veja}.` : ci.stderr.slice(0, 160),
    });
    if (!ci.ok) {
      const izid: IzidCevovoda = { ok: false, koraki, povzetek: "" };
      return { ok: false, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
    }
  } else {
    javi("3/4: Gradim Linux .deb paket ...");
    const build = await zazeni("npm", ["run", "build"], predlog.mapa, 180_000);
    if (!build.ok) {
      koraki.push({ korak: "Gradnja aplikacije", ok: false, opis: build.stderr.slice(0, 160) });
      const izid: IzidCevovoda = { ok: false, koraki, povzetek: "" };
      return { ok: false, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
    }
    const deb = await zazeni("npx", ["electron-builder", "--linux", "deb"], path.join(predlog.mapa, "lupina"), 240_000);
    if (!deb.ok) {
      koraki.push({ korak: "Paket .deb", ok: false, opis: deb.stderr.slice(0, 160) });
      const izid: IzidCevovoda = { ok: false, koraki, povzetek: "" };
      return { ok: false, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
    }
    koraki.push({ korak: "Paket .deb", ok: true, opis: "Linux .deb paket je uspešno zgrajen v mapi izid/." });
  }

  const izid: IzidCevovoda = {
    ok: true,
    koraki,
    povzetek: opcije.en ? "Review, push and build finished. Install the package yourself; tests and install were not run." : "Pregled, potisk in gradnja so končani. Paket namesti sam; preizkusov in namestitve cevovod ne izvede.",
  };
  return { ok: true, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
}
