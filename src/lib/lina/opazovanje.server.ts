/**
 * NALOGA-67 (lastnik 29. 11. 2026): opazovanje racunalnika v ozadju za stopnji »Obcasni povzetki« in »Sproti« (Nastavitve >
 * Zasebnost). Pri »Nikoli« in »Samo ko dam nalogo« (privzeto) opazovalec ne naredi nicesar. Vsak korak znova prebere stopnjo,
 * posname samo okno v ospredju po isti poti in z istimi vrati zasebnosti kot orodje naloge (zajemRacunalnika), posnetek po opisu
 * izbrise in shrani samo besedilni povzetek (kaj in zakaj) v opazovanje-povzetki.json (0600, najvec NAJVEC_POVZETKOV).
 * Komentarji brez sumnikov.
 */
import { lstat, readFile, rm, unlink } from "node:fs/promises";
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
export type StanjeOpazovalca = { zadnji: number; zadnjeOkno: string; zadnjeOknoCas?: number; vTeku: boolean; stopnja?: StopnjaOpazovanja };

const NAJVEC_DATOTEKA_B = 256_000;

async function beriPovzetke(root: string): Promise<PovzetekOpazovanja[]> {
  try {
    const pot = path.join(root, DATOTEKA_POVZETKOV);
    // podtaknjena velika datoteka, mapa ali povezava se ne bere (pomnilnik)
    const st = await lstat(pot);
    if (!st.isFile() || st.size > NAJVEC_DATOTEKA_B) return [];
    const z: unknown = JSON.parse(await readFile(pot, "utf8"));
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
/** Rod povzetkov po mapi: »Pozabi«, »Izbrisi povzetke« in nizja stopnja ga povecajo; povzetek iz starejsega rodu se ne zapise. */
const rodovi = new Map<string, number>();
const rodZdaj = (root: string) => rodovi.get(root) ?? 0;

export async function korakOpazovanja(
  dir: string | undefined,
  st: StanjeOpazovalca,
  o: { odv?: OdvisnostiZaslona; zdaj?: number; signal?: AbortSignal } = {},
): Promise<PovzetekOpazovanja | null> {
  const root = resolveDataDir(dir);
  const zdaj = o.zdaj ?? Date.now();
  const stopnja: StopnjaOpazovanja = await stopnjaOpazovanja(root);
  if ((stopnja !== "obcasno" && stopnja !== "sproti") || st.vTeku) {
    st.stopnja = stopnja;
    return null;
  }
  // nova stopnja: prvi pogled sele po celem razmiku (prehod s puscicami cez »Obcasni povzetki« ni izbira; opis obljublja razmik)
  if (st.stopnja !== stopnja) {
    st.stopnja = stopnja;
    st.zadnji = zdaj;
    return null;
  }
  if (zdaj - st.zadnji < RAZMIK[stopnja]) return null;
  st.vTeku = true;
  const rod = rodZdaj(root);
  try {
    st.zadnji = zdaj;
    const zajem = zajemRacunalnika(root, o.odv ?? {});
    // PRED posnetkom (nic ne gre modelu): isto okno pri »Sproti« sele po RAZMIK_ISTEGA_OKNA; stopnja se ni spremenila
    const z = await zajem(path.join(root, "delo", "opazovanje"), o.signal ?? AbortSignal.timeout(120_000), async (okno) => {
      if (stopnja === "sproti" && okno === st.zadnjeOkno && zdaj - (st.zadnjeOknoCas ?? 0) < RAZMIK_ISTEGA_OKNA) return false;
      return (await stopnjaOpazovanja(root)) === stopnja && rodZdaj(root) === rod;
    }, async () => (await stopnjaOpazovanja(root)) === stopnja && rodZdaj(root) === rod);
    // neuspel opis (ni modela, prevelik posnetek) ni povzetek: ne izrine pravih
    // stopnja je preverjena tik pred opisom (predOpisom); znizanje stopnje med opisom poveca rod (pozabiPovzetke) in zapis zavrne
    if ("napaka" in z || !z.opisan) return null;
    st.zadnjeOkno = z.okno;
    st.zadnjeOknoCas = zdaj;
    const p: PovzetekOpazovanja = { cas: new Date(zdaj).toISOString(), okno: z.okno, opis: z.opis, zakaj: ZAKAJ[stopnja] };
    const zapisan = await zaporedno(root, async () => {
      // »Pozabi« ali izklop med posnetkom: povzetek iz starega rodu se ne zapise (datoteka ne nastane znova)
      if (rodZdaj(root) !== rod || (await stopnjaOpazovanja(root)) !== stopnja) return false;
      await writeJson(root, DATOTEKA_POVZETKOV, { v: 1, povzetki: [...(await beriPovzetke(root)), p].slice(-NAJVEC_POVZETKOV) });
      return true;
    });
    return zapisan ? p : null;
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
  // posnetek, ki je ostal po prisilnem koncu procesa (SIGKILL, izpad) sredi opisa, se ob zagonu izbrise (samo prava mapa, ne povezava)
  const mapa = path.join(root, "delo", "opazovanje");
  void lstat(mapa).then((s) => (s.isDirectory() ? rm(mapa, { recursive: true, force: true }) : undefined)).catch(() => undefined);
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
  rodovi.set(root, rodZdaj(root) + 1);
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
