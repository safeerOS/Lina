/**
 * NALOGA-85: dnevna meja porabe placljivih modelov - stanje na disku in odlocitve lastnika.
 * - poraba-dnevna.json: samo stevila zetonov in klicev po dnevu in ponudniku (nikoli model, vsebina ali kljuc); prezivi ponovni zagon.
 * - meja-porabe.json: stikalo (privzeto izklopljeno, lastnik 7. 12. 2026) in dnevna meja.
 * - Ena kopija stanja v procesu na mapo podatkov; zapisi gredo po vrsti (atomicen writeJson), ne preberi-spremeni-zapisi ob klicu.
 * - Zavrnitev velja samo za klice brez vsebine klica (pogovor z asistentko, naloge, ozadje); klic tajnice se nikoli ne ustavi.
 * Komentarji so brez sumnikov.
 */
import { requireOwner } from "./auth.server.ts";
import {
  danPorabe,
  normirajDnevnik,
  normirajMejoPorabe,
  povzetekPorabe,
  pristejPorabo,
  stejeVMejo,
  stopnjaMeje,
  mejaDanes,
  type DnevnikPorabe,
  type NastavitveMejePorabe,
  type PovzetekPorabe,
} from "./meja-porabe.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import type { BrainProvider } from "./types.ts";

const DATOTEKA_PORABE = "poraba-dnevna.json";
const DATOTEKA_MEJE = "meja-porabe.json";

/** Brez stevilk v besedilu: pogovor besedila s »503« ipd. prepise v napako ponudnika. */
export const SPOROCILO_DNEVNA_MEJA_EN =
  "The daily usage limit for paid models is reached, so I did not send this request (no unexpected bill). Shall I continue? Click »Yes, continue today« (adds one more daily limit) or wait until tomorrow. Secretary calls continue. Details: Usage.";
export const SPOROCILO_DNEVNA_MEJA =
  "Dosežena je dnevna meja porabe plačljivih modelov, zato tega klica nisem poslala (da ne nastane nepričakovan račun). Ali nadaljujem? Kliknite »Da, nadaljuj danes« (doda še eno dnevno mejo) ali počakajte do jutri. Klici tajnice tečejo naprej. Stanje: Poraba.";

/**
 * samoPomnilnik (slepi pregled 85, drugi krog #1): datoteke ni bilo mogoce prebrati (EACCES, EIO, mapa namesto datoteke). Meja
 * velja naprej s stevcem v pomnilniku (od 0) in privzetimi nastavitvami, na disk se nic ne zapise (prazen stevec ne prepise pravega),
 * lastnik to vidi v Porabi. shortcut: stanje ostane do ponovnega zagona; ce bo pogosto, ponovno branje ob popravljenih pravicah.
 */
type Stanje = { dnevnik: DnevnikPorabe; nastavitve: NastavitveMejePorabe; vrsta: Promise<void>; samoPomnilnik: boolean };
const stanja = new Map<string, Promise<Stanje>>();

type Moznosti = { zdaj?: Date; dir?: string };

/** Manjkajoca datoteka = prazno; pokvarjena se premakne (.pokvarjen) in je prazna; druga napaka = undefined (samo pomnilnik). */
async function beri(root: string, ime: string): Promise<unknown | undefined> {
  try {
    return await readJsonFile(root, ime, { premakniPokvarjen: true });
  } catch {
    return undefined;
  }
}

function stanjeZa(root: string): Promise<Stanje> {
  let s = stanja.get(root);
  if (!s) {
    s = (async () => {
      const dnevnik = await beri(root, DATOTEKA_PORABE);
      const nastavitve = await beri(root, DATOTEKA_MEJE);
      return {
        dnevnik: normirajDnevnik(dnevnik ?? null),
        nastavitve: normirajMejoPorabe(nastavitve ?? null),
        vrsta: Promise.resolve(),
        samoPomnilnik: dnevnik === undefined || nastavitve === undefined,
      };
    })();
    stanja.set(root, s);
  }
  return s;
}

/** Delo po vrsti (zapisi in odlocitve lastnika); napaka ne zatakne vrste. */
function vVrsti<T>(s: Stanje, delo: () => Promise<T>): Promise<T> {
  const izid = s.vrsta.then(delo);
  s.vrsta = izid.then(
    () => undefined,
    () => undefined,
  );
  return izid;
}

async function zapisiDisk(root: string, s: Stanje, ime: string, vrednost: unknown): Promise<void> {
  if (s.samoPomnilnik) throw new Error("Stanja porabe na disku ni mogoče prebrati, zato ga ne zapisujem.");
  await writeJson(root, ime, vrednost);
}

const povzetek = (s: Stanje, zdaj: Date): PovzetekPorabe => ({ ...povzetekPorabe(s.nastavitve, s.dnevnik, zdaj), ...(s.samoPomnilnik ? { samoPomnilnik: true as const } : {}) });

/** Samo za preizkuse: pozabi stanje v pomnilniku (posnema ponovni zagon). */
export function pocistiStanjaPorabe(): void {
  stanja.clear();
}

/** Pristeje zetone uspesnega klica (takoj v pomnilniku, nato zapis po vrsti); lokalni in brezplacni modeli se ne stejejo. */
export async function pristejDnevniPorabi(provider: BrainProvider, model: string, zetoni: number, o: Moznosti = {}): Promise<void> {
  if (!stejeVMejo(provider, model)) return;
  const root = resolveDataDir(o.dir);
  const s = await stanjeZa(root);
  pristejPorabo(s.dnevnik, danPorabe(o.zdaj ?? new Date()), provider, zetoni);
  await vVrsti(s, () => zapisiDisk(root, s, DATOTEKA_PORABE, s.dnevnik));
}

/**
 * Pred NOVIM klicem: besedilo zavrnitve, ce je dnevna meja dosezena in lastnik ni rekel »nadaljuj«, sicer null.
 * vsebinaKlica = klic tajnice: nikoli zavrnjen (klic v teku se dokonca) in se vrne, se preden se stanje bere.
 * shortcut: preverba pred klicem, stetje po odgovoru (brez rezervacije) - socasni klici pri 99 % mejo presezejo za najvec svoj odgovor;
 * ce bo vec socasnih nalog, rezervacija ocene vhoda ob preverbi.
 */
export async function zavrnitevDnevneMeje(provider: BrainProvider, model: string, vsebinaKlica: boolean, o: Moznosti = {}): Promise<string | null> {
  if (vsebinaKlica || !stejeVMejo(provider, model)) return null;
  const s = await stanjeZa(resolveDataDir(o.dir));
  return stopnjaMeje(s.nastavitve, s.dnevnik, danPorabe(o.zdaj ?? new Date())) === "dosezena" ? SPOROCILO_DNEVNA_MEJA : null;
}

/**
 * Lastnik 9. 12. 2026 (»vsak uporabnik sam doloci svojo mejo«): slike in video (Vertex) so vedno placljivi in se stejejo v isto dnevno mejo.
 * shortcut: meja je v zetonih, zato fiksni enakovrednik na sliko / sekundo videa (ne cena iz cenika); ce lastnik zeli tocnost, cenik z virom.
 */
export const ZETONOV_NA_SLIKO = 5_000;
export const ZETONOV_NA_SEKUNDO_VIDEA = 20_000;

/** Pred placljivim klicem slike ali videa: besedilo zavrnitve, ce je dnevna meja dosezena, sicer null. */
export async function zavrnitevMedija(o: Moznosti = {}): Promise<string | null> {
  const s = await stanjeZa(resolveDataDir(o.dir));
  return stopnjaMeje(s.nastavitve, s.dnevnik, danPorabe(o.zdaj ?? new Date())) === "dosezena" ? SPOROCILO_DNEVNA_MEJA : null;
}

/** Po uspesnem klicu slike ali videa. */
export async function pristejPoraboMedija(zetoni: number, o: Moznosti = {}): Promise<void> {
  const root = resolveDataDir(o.dir);
  const s = await stanjeZa(root);
  pristejPorabo(s.dnevnik, danPorabe(o.zdaj ?? new Date()), "vertex", zetoni);
  await vVrsti(s, () => zapisiDisk(root, s, DATOTEKA_PORABE, s.dnevnik));
}

const fmt = (n: number, jezik: "sl" | "en") => n.toLocaleString(jezik === "en" ? "en-GB" : "sl-SI");

/** Opozorilo ob 80 % v pogovoru: enkrat na veljavno mejo dneva (ponovno sele po »nadaljuj danes«). */
export async function opozoriloDnevneMeje(jezik: "sl" | "en", o: Moznosti = {}): Promise<string | null> {
  const root = resolveDataDir(o.dir);
  const s = await stanjeZa(root);
  const dan = danPorabe(o.zdaj ?? new Date());
  if (stopnjaMeje(s.nastavitve, s.dnevnik, dan) !== "opozorilo") return null;
  const meja = mejaDanes(s.nastavitve, s.dnevnik, dan);
  if (s.dnevnik.opozorjeno?.dan === dan && s.dnevnik.opozorjeno.pri === meja) return null;
  s.dnevnik.opozorjeno = { dan, pri: meja };
  // drugi krog #6: neuspel zapis ne pogoltne opozorila (v pomnilniku je ze oznaceno)
  await vVrsti(s, () => zapisiDisk(root, s, DATOTEKA_PORABE, s.dnevnik)).catch(() => undefined);
  const z = s.dnevnik.dnevi[dan]?.zetoni ?? 0;
  const odstotek = Math.floor((z * 100) / meja);
  return jezik === "en"
    ? `Note: ${odstotek} % of today's daily limit for paid models is used (${fmt(z, "en")} of ${fmt(meja, "en")} tokens). At 100 % I will ask before continuing. Details: Usage.`
    : `Opozorilo: porabljenih je ${odstotek} % današnje dnevne meje plačljivih modelov (${fmt(z, "sl")} od ${fmt(meja, "sl")} žetonov). Ob 100 % vas vprašam, ali nadaljujem. Pregled: Poraba.`;
}

/** Pregled porabe (danes, ta mesec, meja) - samo lastnik. */
export async function stanjeMejePorabe(token: string | null, dir?: string, zdaj: Date = new Date()): Promise<PovzetekPorabe> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return povzetek(await stanjeZa(root), zdaj);
}

/** Stikalo in meja (delni popravek; ostalo ostane) - samo lastnik. */
export async function shraniMejoPorabe(popravek: unknown, token: string | null, dir?: string, zdaj: Date = new Date()): Promise<PovzetekPorabe> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = await stanjeZa(root);
  // najprej disk, nato pomnilnik (ob neuspelem zapisu ostane stara nastavitev); izracun v vrsti, da socasni popravki ne povozijo drug drugega
  return vVrsti(s, async () => {
    const nove = normirajMejoPorabe(popravek, s.nastavitve);
    // samo pomnilnik (datoteke ni mogoce brati): velja v pomnilniku, da lastnik lahko izklopi ali dvigne mejo
    if (!s.samoPomnilnik) await zapisiDisk(root, s, DATOTEKA_MEJE, nove);
    s.nastavitve = nove;
    return povzetek(s, zdaj);
  });
}

/** Lastnikov »Da, nadaljuj danes«: se ena dnevna meja, samo za danes (ne neomejeno). */
export async function nadaljujPorabaDanes(token: string | null, dir?: string, zdaj: Date = new Date()): Promise<PovzetekPorabe> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = await stanjeZa(root);
  const dan = danPorabe(zdaj);
  // najprej disk: neuspel zapis ne odobri (ponovni klik ne doda dveh mej)
  return vVrsti(s, async () => {
    const krat = s.dnevnik.odobreno?.dan === dan ? s.dnevnik.odobreno.krat : 0;
    const odobreno = { dan, krat: Math.min(100, krat + 1) };
    // samo pomnilnik: odobritev velja v pomnilniku (sicer lastnik ne more nadaljevati do ponovnega zagona)
    if (!s.samoPomnilnik) await zapisiDisk(root, s, DATOTEKA_PORABE, { ...s.dnevnik, odobreno });
    s.dnevnik.odobreno = odobreno;
    return povzetek(s, zdaj);
  });
}
