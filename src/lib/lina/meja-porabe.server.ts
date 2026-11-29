/**
 * NALOGA-85: dnevna meja porabe placljivih modelov - stanje na disku in odlocitve lastnika.
 * - poraba-dnevna.json: samo stevila zetonov in klicev po dnevu in ponudniku (nikoli model, vsebina ali kljuc); prezivi ponovni zagon.
 * - meja-porabe.json: stikalo (privzeto vklopljeno) in dnevna meja.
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

type Stanje = { dnevnik: DnevnikPorabe; nastavitve: NastavitveMejePorabe; vrsta: Promise<void> };
const stanja = new Map<string, Promise<Stanje>>();

type Moznosti = { zdaj?: Date; dir?: string };

function stanjeZa(root: string): Promise<Stanje> {
  let s = stanja.get(root);
  if (!s) {
    // slepi pregled 85 #3: manjkajoca datoteka = prazno stanje; pokvarjena se premakne (.pokvarjen); druga napaka branja (EACCES,
    // EIO) zavrne stanje, da prazen stevec ne prepise diska - naslednji klic poskusi znova
    s = (async () => ({
      dnevnik: normirajDnevnik(await readJsonFile(root, DATOTEKA_PORABE, { premakniPokvarjen: true })),
      nastavitve: normirajMejoPorabe(await readJsonFile(root, DATOTEKA_MEJE, { premakniPokvarjen: true })),
      vrsta: Promise.resolve(),
    }))();
    stanja.set(root, s);
    s.catch(() => stanja.delete(root));
  }
  return s;
}

/** Zapis po vrsti; stevec v pomnilniku ostane pravilen tudi ob napaki zapisa (klic modela jo prezre, nastavitev jo javi). */
function zapisi(root: string, s: Stanje, ime: string, vrednost: () => unknown): Promise<void> {
  const zapis = s.vrsta.then(() => writeJson(root, ime, vrednost()));
  s.vrsta = zapis.catch(() => undefined);
  // slepi pregled 85 #9: klicatelj izve za neuspel zapis (nastavitev lastnika ne javi uspeha); vrsta ostane zdrava
  return zapis;
}

/** Samo za preizkuse: pozabi stanje v pomnilniku (posnema ponovni zagon). */
export function pocistiStanjaPorabe(): void {
  stanja.clear();
}

/** Pristeje zetone uspesnega klica; lokalni in brezplacni modeli se ne stejejo. */
export async function pristejDnevniPorabi(provider: BrainProvider, model: string, zetoni: number, o: Moznosti = {}): Promise<void> {
  if (!stejeVMejo(provider, model)) return;
  const root = resolveDataDir(o.dir);
  const s = await stanjeZa(root);
  pristejPorabo(s.dnevnik, danPorabe(o.zdaj ?? new Date()), provider, zetoni);
  await zapisi(root, s, DATOTEKA_PORABE, () => s.dnevnik);
}

/**
 * Pred NOVIM klicem: besedilo zavrnitve, ce je dnevna meja dosezena in lastnik ni rekel »nadaljuj«, sicer null.
 * vsebinaKlica = klic tajnice: nikoli zavrnjen (klic v teku se dokonca). Napaka branja = ni zavrnitve (meja ne sme ustaviti tajnice).
 * shortcut: preverba pred klicem, stetje po odgovoru (brez rezervacije) - socasni klici pri 99 % mejo presezejo za najvec svoj odgovor;
 * ce bo vec socasnih nalog, rezervacija ocene vhoda ob preverbi.
 */
export async function zavrnitevDnevneMeje(provider: BrainProvider, model: string, vsebinaKlica: boolean, o: Moznosti = {}): Promise<string | null> {
  if (vsebinaKlica || !stejeVMejo(provider, model)) return null;
  const s = await stanjeZa(resolveDataDir(o.dir)).catch(() => null);
  if (!s) return null;
  return stopnjaMeje(s.nastavitve, s.dnevnik, danPorabe(o.zdaj ?? new Date())) === "dosezena" ? SPOROCILO_DNEVNA_MEJA : null;
}

const fmt = (n: number, jezik: "sl" | "en") => n.toLocaleString(jezik === "en" ? "en-GB" : "sl-SI");

/** Opozorilo ob 80 % v pogovoru: enkrat na veljavno mejo dneva (ponovno sele po »nadaljuj danes«). */
export async function opozoriloDnevneMeje(jezik: "sl" | "en", o: Moznosti = {}): Promise<string | null> {
  const root = resolveDataDir(o.dir);
  const s = await stanjeZa(root).catch(() => null);
  if (!s) return null;
  const dan = danPorabe(o.zdaj ?? new Date());
  if (stopnjaMeje(s.nastavitve, s.dnevnik, dan) !== "opozorilo") return null;
  const meja = mejaDanes(s.nastavitve, s.dnevnik, dan);
  if (s.dnevnik.opozorjeno?.dan === dan && s.dnevnik.opozorjeno.pri === meja) return null;
  s.dnevnik.opozorjeno = { dan, pri: meja };
  await zapisi(root, s, DATOTEKA_PORABE, () => s.dnevnik);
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
  const s = await stanjeZa(root);
  return povzetekPorabe(s.nastavitve, s.dnevnik, zdaj);
}

/** Stikalo in meja (delni popravek; ostalo ostane) - samo lastnik. */
export async function shraniMejoPorabe(popravek: unknown, token: string | null, dir?: string, zdaj: Date = new Date()): Promise<PovzetekPorabe> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = await stanjeZa(root);
  // najprej disk, nato pomnilnik: ob neuspelem zapisu ostane stara nastavitev (vmesnik pokaze napako, ne nove vrednosti)
  const nove = normirajMejoPorabe(popravek, s.nastavitve);
  await zapisi(root, s, DATOTEKA_MEJE, () => nove);
  s.nastavitve = nove;
  return povzetekPorabe(s.nastavitve, s.dnevnik, zdaj);
}

/** Lastnikov »Da, nadaljuj danes«: se ena dnevna meja, samo za danes (ne neomejeno). */
export async function nadaljujPorabaDanes(token: string | null, dir?: string, zdaj: Date = new Date()): Promise<PovzetekPorabe> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = await stanjeZa(root);
  const dan = danPorabe(zdaj);
  const krat = s.dnevnik.odobreno?.dan === dan ? s.dnevnik.odobreno.krat : 0;
  // najprej disk: neuspel zapis ne odobri (ponovni klik ne doda dveh mej)
  const odobreno = { dan, krat: Math.min(100, krat + 1) };
  await zapisi(root, s, DATOTEKA_PORABE, () => ({ ...s.dnevnik, odobreno }));
  s.dnevnik.odobreno = odobreno;
  return povzetekPorabe(s.nastavitve, s.dnevnik, zdaj);
}
