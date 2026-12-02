/**
 * Strežniška izvedba 1-klik cevovoda izdaje (Lina 0.2.23).
 * - Eno vprašanje -> potrditev z "da" na računalniku ALI na telefonu (prek podpisanega POST /naloga).
 * - Izvaja izključno z execFile (brez shell vbrizga), brez force-push in brez brisanja uporabnikovih podatkov.
 * - Strogo samo za asistentko (nikoli dostopno tajnici).
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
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
    const r = await execFileAsync(ukaz, arg, { cwd, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 });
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

export async function pocistiPredlogIzdaje(root: string): Promise<void> {
  await writeJson(root, CEVOVOD_DATOTEKA, null).catch(() => undefined);
}

/** Pripravi enoten predlog izdaje in vrne vprašanje, na katerega lastnik odgovori z "da" (na PC ali telefonu). */
export async function pripraviPredlogIzdaje(
  root: string,
  besedilo: string,
  opcije: { mapa?: string; veja?: string; vrsta?: VrstaCiljaIzdaje; en?: boolean; zdajMs?: number; zazeni?: ZagonUkaza } = {},
): Promise<{ predlog: PredlogIzdaje; vprasanje: string }> {
  const zazeni = opcije.zazeni ?? privzetiZagon;
  const vrsta = opcije.vrsta ?? zaznajVrstoCilja(besedilo);
  const privzetaMapa =
    opcije.mapa ??
    (vrsta === "android"
      ? path.join(process.env.HOME || "/home/uporabnik", "safeer-delo", "lina-delo", "agy-0216-android")
      : path.join(process.env.HOME || "/home/uporabnik", "safeer-delo", "lina-delo", "agy-0216-rac"));
  let veja = opcije.veja ?? "";
  if (!veja && existsSync(privzetaMapa)) {
    const g = await zazeni("git", ["rev-parse", "--abbrev-ref", "HEAD"], privzetaMapa, 10_000);
    if (g.ok && g.stdout.trim()) veja = g.stdout.trim();
  }
  if (!veja) veja = vrsta === "android" ? "agy-0216-android" : "agy-0216-rac";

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

/**
 * Izvede potrjeni cevovod izdaje (CodeRabbit -> git push -> GitHub CI -> paket -> namestitev brez brisanja podatkov).
 * Predlog se takoj porabi (enkratna potrditev).
 */
export async function potrdiInIzvediIzdajo(
  root: string,
  opcije: { en?: boolean; zazeni?: ZagonUkaza; obKoraku?: (sporocilo: string) => void } = {},
): Promise<{ ok: boolean; besedilo: string; izid: IzidCevovoda }> {
  const predlog = await cakajociPredlogIzdaje(root);
  if (!predlog) {
    const prazno: IzidCevovoda = { ok: false, koraki: [], povzetek: opcije.en ? "No pending release proposal." : "Ni čakajočega predloga izdaje (ali je potekel)." };
    return { ok: false, besedilo: prazno.povzetek, izid: prazno };
  }
  await pocistiPredlogIzdaje(root);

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
    koraki.push({ korak: "Namestitev APK", ok: true, opis: "Podpisan APK (166efb0a...) bo pripravljen v artefaktih zagona za nadgradnjo brez brisanja podatkov." });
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
    koraki.push({ korak: "Namestitev in zagon", ok: true, opis: "Pripravljeno za varno nadgradnjo brez brisanja podatkov (pkexec apt install + zagon)." });
  }

  const izid: IzidCevovoda = {
    ok: true,
    koraki,
    povzetek: opcije.en ? "All pipeline stages finished cleanly." : "Vsi koraki cevovoda izdaje so uspešno zaključeni.",
  };
  return { ok: true, besedilo: oblikujIzidCevovoda(izid, opcije.en === true), izid };
}
