/**
 * NALOGA-67 (lastnik 29. 11. 2026): opazovanje racunalnika v ozadju za stopnji »Obcasni povzetki« in »Sproti« (Nastavitve >
 * Zasebnost). Pri »Nikoli« in »Samo ko dam nalogo« (privzeto) opazovalec ne naredi nicesar. Vsak korak znova prebere stopnjo,
 * posname samo okno v ospredju po isti poti in z istimi vrati zasebnosti kot orodje naloge (zajemRacunalnika), posnetek po opisu
 * izbrise in shrani samo besedilni povzetek (kaj in zakaj) v opazovanje-povzetki.json (0600, najvec NAJVEC_POVZETKOV).
 * Komentarji brez sumnikov.
 */
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { resolveDataDir, writeJson } from "./store.server.ts";
import { stopnjaOpazovanja, zajemRacunalnika, type OdvisnostiZaslona, type StopnjaOpazovanja } from "./zaslon-naprave.server.ts";

export const DATOTEKA_POVZETKOV = "opazovanje-povzetki.json";
export const NAJVEC_POVZETKOV = 20;
/** Razmik med pogledi po stopnji (ms). »Sproti« isto okno ponovno opise sele po RAZMIK_ISTEGA_OKNA. */
export const RAZMIK: Readonly<Record<"obcasno" | "sproti", number>> = { obcasno: 30 * 60_000, sproti: 2 * 60_000 };
export const RAZMIK_ISTEGA_OKNA = 10 * 60_000;
const UTRIP_MS = 60_000;
const ZAKAJ: Readonly<Record<"obcasno" | "sproti", string>> = {
  obcasno: "Občasni povzetek, ker ste v Nastavitve > Zasebnost izbrali »Občasni povzetki«.",
  sproti: "Sprotni povzetek, ker ste v Nastavitve > Zasebnost izbrali »Sproti«.",
};

export type PovzetekOpazovanja = { cas: string; okno: string; opis: string; zakaj: string };
export type StanjeOpazovalca = { zadnji: number; zadnjeOkno: string; zadnjeOknoCas?: number; vTeku: boolean };

async function beriPovzetke(root: string): Promise<PovzetekOpazovanja[]> {
  try {
    const z: unknown = JSON.parse(await readFile(path.join(root, DATOTEKA_POVZETKOV), "utf8"));
    const s = z && typeof z === "object" ? (z as { povzetki?: unknown }).povzetki : null;
    if (!Array.isArray(s)) return [];
    return s
      .filter((p): p is PovzetekOpazovanja => !!p && typeof p === "object" && ["cas", "okno", "opis", "zakaj"].every((k) => typeof (p as Record<string, unknown>)[k] === "string"))
      .slice(-NAJVEC_POVZETKOV)
      .map((p) => ({ cas: p.cas.slice(0, 40), okno: p.okno.slice(0, 120), opis: p.opis.slice(0, 3000), zakaj: p.zakaj.slice(0, 200) }));
  } catch {
    return [];
  }
}

/**
 * En korak opazovalca (utrip). Vrne nov povzetek ali null (stopnja ne opazuje, prezgodaj, zavrnjeno, napaka). Stopnja se prebere
 * znova ob vsakem koraku IN tik pred zapisom: preklop na »Nikoli« med posnetkom zavrze povzetek.
 */
export async function korakOpazovanja(
  dir: string | undefined,
  st: StanjeOpazovalca,
  o: { odv?: OdvisnostiZaslona; zdaj?: number; signal?: AbortSignal } = {},
): Promise<PovzetekOpazovanja | null> {
  const root = resolveDataDir(dir);
  const zdaj = o.zdaj ?? Date.now();
  const stopnja: StopnjaOpazovanja = await stopnjaOpazovanja(root);
  if ((stopnja !== "obcasno" && stopnja !== "sproti") || st.vTeku) return null;
  if (zdaj - st.zadnji < RAZMIK[stopnja]) return null;
  st.vTeku = true;
  try {
    st.zadnji = zdaj;
    const zajem = zajemRacunalnika(root, o.odv ?? {});
    const z = await zajem(path.join(root, "delo", "opazovanje"), o.signal ?? AbortSignal.timeout(120_000));
    if ("napaka" in z) return null;
    if (stopnja === "sproti" && z.okno === st.zadnjeOkno && zdaj - (st.zadnjeOknoCas ?? 0) < RAZMIK_ISTEGA_OKNA) return null;
    if ((await stopnjaOpazovanja(root)) !== stopnja) return null;
    st.zadnjeOkno = z.okno;
    st.zadnjeOknoCas = zdaj;
    const p: PovzetekOpazovanja = { cas: new Date(zdaj).toISOString(), okno: z.okno, opis: z.opis, zakaj: ZAKAJ[stopnja] };
    await zaporedno(root, async () => writeJson(root, DATOTEKA_POVZETKOV, { v: 1, povzetki: [...(await beriPovzetke(root)), p].slice(-NAJVEC_POVZETKOV) }));
    return p;
  } finally {
    st.vTeku = false;
  }
}

const vrste = new Map<string, Promise<unknown>>();
function zaporedno<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const zdaj = (vrste.get(root) ?? Promise.resolve()).then(delo, delo);
  vrste.set(root, zdaj.catch(() => undefined));
  return zdaj;
}

const zagnani = new Set<string>();
/** Ob zagonu Line (zagon.server.ts): utrip vsako minuto (casovnik ne drzi procesa). */
export function zazeniOpazovanje(dir?: string): void {
  const root = resolveDataDir(dir);
  if (zagnani.has(root)) return;
  zagnani.add(root);
  const st: StanjeOpazovalca = { zadnji: 0, zadnjeOkno: "", vTeku: false };
  setInterval(() => void korakOpazovanja(root, st).catch(() => undefined), UTRIP_MS).unref();
}

export async function povzetkiOpazovanjaLastnik(token: string | null, dir?: string): Promise<{ povzetki: PovzetekOpazovanja[] }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return { povzetki: await beriPovzetke(root) };
}

/** Del »Pozabi«: izbrise povzetke; brez datoteke ni napake. */
export async function pozabiPovzetke(root: string): Promise<void> {
  await zaporedno(root, () =>
    unlink(path.join(root, DATOTEKA_POVZETKOV)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
    }),
  );
}

export async function pozabiPovzetkeLastnik(token: string | null, dir?: string): Promise<{ povzetki: PovzetekOpazovanja[] }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  await pozabiPovzetke(root);
  return { povzetki: [] };
}
