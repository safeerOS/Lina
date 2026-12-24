/**
 * F3: vec pogovorov. »Nov pogovor« shrani trenutni pogovor (asistent.json) v svojo datoteko z naslovom in zacne praznega;
 * stari pogovori so na seznamu in v iskanju. Nic se ne zavrze: pogovor je v arhivu, dokler ga lastnik ne izbrise.
 * shortcut: iskanje je podniz v pomnilniku (brez indeksa), ko bo arhiv velik, ga zamenja indeks.
 */
import { randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { listDataFiles, readJsonFile, resolveDataDir, writeJson, zamenjajDatoteko } from "./store.server.ts";
import { requireOwner } from "./auth.server.ts";
import { jeNeberljivSpomin } from "./spomin-baza.server.ts";
import { ARHIV_POGOVORA, DATOTEKA_ZAVRZENO, MEJA_POGOVORA, idTrenutnegaPogovora, pozabiIzmenjave, zavrziPovzemanje, type VrsticaPogovora } from "./spomin-pogovor.server.ts";
import { MEJA_SPOROCIL, vVrstiPogovora, vVrstiSporocil, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { pozabiVSinhronu, zaporedno } from "./sinhron-telefon.server.ts";
import { NALOGA_POGOVORA, prekliciPrivolitve } from "./zasebno-varovala.server.ts";

const PREDPONA = "pogovor-arhiv-";
export const POVZETEK = "asistent-povzetek.json";

/** Cas zadnjega sporocila pred »Nov pogovor«: sinhronizacija s telefonom starejsih sporocil ne vrne v pogovor (F3). */
export async function mejaPogovora(root: string): Promise<number> {
  const m = await readJsonFile<{ cas?: unknown }>(root, MEJA_POGOVORA).catch(() => null);
  const t = typeof m?.cas === "string" ? Date.parse(m.cas) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
}
export const NAJVEC_NASLOVA = 60;
export const IZREZANO = "izrezano";

export type ArhivPogovora = { id: string; naslov: string; zacetek: string; konec: string; sporocila: SporociloAsistenta[]; povzetek?: { do?: string; doStevilo?: number; besedilo?: string } };
export type VnosSeznama = { id: string; naslov: string; zacetek: string; konec: string; stevilo: number };
export type Zadetek = { id: string; naslov: string; cas: string; izsek: string };

/** Naslov = prvo vprasanje lastnika, skrajsano; brez njega »Pogovor« z datumom. */
export function naslovPogovora(sporocila: SporociloAsistenta[]): string {
  const prvo = sporocila.find((s) => s.vloga === "lastnik" && s.besedilo.trim());
  if (!prvo) return `Pogovor ${sporocila[0]?.cas?.slice(0, 10) ?? ""}`.trim();
  const b = prvo.besedilo.replace(/\s+/g, " ").trim();
  return b.length > NAJVEC_NASLOVA ? `${b.slice(0, NAJVEC_NASLOVA - 1)}…` : b;
}

const jeId = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{16}$/.test(id);
const datoteka = (id: string) => `${PREDPONA}${id}.json`;

async function preberiVrsto(root: string): Promise<SporociloAsistenta[]> {
  const v = await readJsonFile<SporociloAsistenta[]>(root, "asistent.json", { premakniPokvarjen: true, pricakujPolje: true });
  return Array.isArray(v) ? v.filter((s) => s && typeof s.besedilo === "string") : [];
}

/** Trenutni pogovor gre v arhiv, nov je prazen. Prazen pogovor se ne arhivira (vrne null). Arhiv mora uspeti PREJ kot se zacne nov. */
export async function novPogovor(token: string | null, dir?: string): Promise<{ id: string | null }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return vVrstiSporocil(root, () => vVrstiPogovora(root, () => {
    prekliciPrivolitve(root, NALOGA_POGOVORA); // »Dovoli za ta pogovor« velja samo za prejsnjega (tudi, ce je bil prazen)
    return arhivirajTrenutni(root);
  }));
}

/** Telo »Nov pogovor« brez vrste: klice se samo znotraj vVrstiPogovora (vrsta ni ponovno vstopna). */
async function arhivirajTrenutni(root: string): Promise<{ id: string | null }> {
  const sporocila = await preberiVrsto(root);
  if (sporocila.length === 0) return { id: null };
  const id = await idTrenutnegaPogovora(root);
  const povzetek = await readJsonFile<NonNullable<ArhivPogovora["povzetek"]>>(root, POVZETEK).catch(() => null);
  const vnos: ArhivPogovora = {
    id, naslov: naslovPogovora(sporocila), zacetek: sporocila[0].cas, konec: sporocila.at(-1)!.cas, sporocila,
    ...(povzetek ? { povzetek } : {}),
  };
  await writeJson(root, datoteka(id), vnos);
  // meja ne gre nazaj (nadaljevan starejsi pogovor): telefon bi sicer vrnil sporocila vmesnega, morda izbrisanega pogovora. Meja v prihodnosti
  // (ura telefona ali racunalnika je prehitevala) gre na zdaj, sicer sporocil do tistega casa ne bi vec sprejeli
  const zadnji = sporocila.reduce((m, x) => (x.cas > m ? x.cas : m), sporocila[0].cas);
  const prejsnja = Math.min(await mejaPogovora(root), Date.now());
  await writeJson(root, MEJA_POGOVORA, { cas: Date.parse(zadnji) < prejsnja ? new Date(prejsnja).toISOString() : zadnji });
  zavrziPovzemanje(root);
  await writeJson(root, "asistent.json", []);
  await rm(path.join(root, POVZETEK), { force: true }); // povzetek je izpeljan iz starega pogovora; kopija je v arhivu
  return { id };
}

export async function vsiArhivi(root: string): Promise<ArhivPogovora[]> {
  const imena = (await listDataFiles(root)).filter((i) => i.startsWith(PREDPONA) && i.endsWith(".json"));
  const izid: ArhivPogovora[] = [];
  for (const ime of imena) {
    const a = await readJsonFile<ArhivPogovora>(root, ime).catch(() => null);
    if (a && jeId(a.id) && Array.isArray(a.sporocila)) izid.push(a);
  }
  return izid.sort((x, y) => y.konec.localeCompare(x.konec));
}

export async function seznamPogovorov(token: string | null, dir?: string): Promise<VnosSeznama[]> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return (await vsiArhivi(root)).map((a) => ({ id: a.id, naslov: a.naslov, zacetek: a.zacetek, konec: a.konec, stevilo: a.sporocila.length }));
}

export async function preberiArhiviranPogovor(token: string | null, id: unknown, dir?: string): Promise<ArhivPogovora | null> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!jeId(id)) return null;
  return readJsonFile<ArhivPogovora>(root, datoteka(id)).catch(() => null);
}

/** Iskanje po vseh arhiviranih pogovorih (brez razlike velikosti crk); najvec 50 zadetkov, novejsi prej. */
export async function isciPogovore(token: string | null, iskano: unknown, dir?: string): Promise<Zadetek[]> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const q = typeof iskano === "string" ? iskano.trim().toLowerCase() : "";
  if (q.length < 2) return [];
  const zadetki: Zadetek[] = [];
  for (const a of await vsiArhivi(root)) {
    for (const s of a.sporocila) {
      const i = s.besedilo.toLowerCase().indexOf(q);
      if (i < 0) continue;
      zadetki.push({ id: a.id, naslov: a.naslov, cas: s.cas, izsek: s.besedilo.slice(Math.max(0, i - 40), i + q.length + 80).replace(/\s+/g, " ") });
      if (zadetki.length >= 50) return zadetki;
      break; // en zadetek na pogovor je dovolj za seznam
    }
  }
  // sporocila, odrezana ob rezu na 200 (asistent-arhiv.jsonl): najnovejsa najprej, id = IZREZANO (ni pogovor za odpiranje)
  if (zadetki.length < 50) {
    const surovo = await readFile(path.join(root, ARHIV_POGOVORA), "utf8").catch(() => "");
    const vrstice = surovo.split("\n").filter(Boolean).reverse();
    for (const v of vrstice) {
      let s: { besedilo?: unknown; cas?: unknown };
      try { s = JSON.parse(v); } catch { continue; }
      if (typeof s.besedilo !== "string") continue;
      const i = s.besedilo.toLowerCase().indexOf(q);
      if (i < 0) continue;
      zadetki.push({ id: IZREZANO, naslov: "", cas: typeof s.cas === "string" ? s.cas : "", izsek: s.besedilo.slice(Math.max(0, i - 40), i + q.length + 80).replace(/\s+/g, " ") });
      if (zadetki.length >= 50) break;
    }
  }
  return zadetki;
}

/**
 * Nadaljuj stari pogovor: trenutni se prej arhivira (ce ni prazen), izbrani se vrne v asistent.json z vsemi sporocili in povzetkom.
 * Vsebina se premakne (nic se ne izgubi); datoteka arhiva se odstrani sele po uspesnem zapisu.
 */
export async function nadaljujArhiviranPogovor(token: string | null, id: unknown, dir?: string): Promise<{ ok: boolean; zgodovina: SporociloAsistenta[] }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!jeId(id)) return { ok: false, zgodovina: [] };
  // arhiviranje trenutnega in vrnitev izbranega v ISTI vrsti: vmesno sporocilo se ne prepise
  return vVrstiSporocil(root, () => vVrstiPogovora(root, async () => {
    const izbran = await readJsonFile<ArhivPogovora>(root, datoteka(id)).catch(() => null);
    if (!izbran || !Array.isArray(izbran.sporocila)) return { ok: false, zgodovina: [] };
    prekliciPrivolitve(root, NALOGA_POGOVORA);
    await arhivirajTrenutni(root); // trenutni gre v arhiv (prazen se ne arhivira)
    await writeJson(root, "asistent.json", izbran.sporocila);
    if (izbran.povzetek) await writeJson(root, POVZETEK, izbran.povzetek);
    await idTrenutnegaPogovora(root, id); // za vsebino: datoteke arhiva z istim id ne sme prepisati drug pogovor
    await rm(path.join(root, datoteka(id)), { force: true });
    return { ok: true, zgodovina: izbran.sporocila };
  }));
}

/** Vrstica ARHIV_POGOVORA ali DATOTEKA_ZAVRZENO; brez `pogovor` jo je zapisala Lina do 0.2.64, s = null je neberljiva. */
type Vrstica = { zapis: string; s: (VrsticaPogovora & { pogovor?: string }) | null };

async function preberiVrstice(root: string, ime: string): Promise<Vrstica[]> {
  const surovo = await readFile(path.join(root, ime), "utf8").catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return ""; throw e; });
  return surovo.split("\n").filter(Boolean).map((zapis) => {
    try {
      const s = JSON.parse(zapis) as Vrstica["s"];
      return { zapis, s: typeof s?.cas === "string" ? s : null };
    } catch { return { zapis, s: null }; }
  });
}

/** Prepise datoteko brez `izbrisane` (atomarno, 0600); brez vrstic je ni vec. */
async function odstraniVrstice(root: string, ime: string, vse: readonly Vrstica[], izbrisane: ReadonlySet<Vrstica>): Promise<void> {
  const ostane = vse.filter((v) => !izbrisane.has(v));
  if (ostane.length === vse.length) return;
  const pot = path.join(root, ime);
  if (!ostane.length) return rm(pot, { force: true });
  const zacasna = `${pot}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(zacasna, `${ostane.map((v) => v.zapis).join("\n")}\n`, { mode: 0o600, flag: "wx", flush: true });
    await zamenjajDatoteko(zacasna, pot);
  } catch (e) {
    await rm(zacasna, { force: true }).catch(() => undefined);
    throw e;
  }
}

/**
 * Izbris enega arhiviranega pogovora (samo na lastnikovo zahtevo v vmesniku): tudi iz trajnega spomina, odrezanih in umaknjenih sporocil in stanja
 * sinhronizacije. Najprej spomin, datoteka arhiva zadnja: ob vsaki napaki pogovor ostane na seznamu, lastnik dobi napako in lahko poskusi znova.
 * razlog: ponovni poskus ne pomaga - »spomin« = baze ni mogoce brati (pomaga izbris vsega spomina), »nadaljevan« = pogovor je spet trenutni.
 */
export async function izbrisiArhiviranPogovor(token: string | null, id: unknown, dir?: string): Promise<{ izbrisan: boolean; razlog?: "spomin" | "nadaljevan" }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!jeId(id)) return { izbrisan: false };
  return zaporedno(() => vVrstiPogovora(root, async () => {
    const arhiv = await readJsonFile<ArhivPogovora>(root, datoteka(id));
    // datoteke ni: nadaljevan pogovor je trenutni (isti id), sicer ga je lastnik ze izbrisal (drugo okno)
    if (!arhiv) return (await idTrenutnegaPogovora(root)) === id ? { izbrisan: false, razlog: "nadaljevan" } : { izbrisan: true };
    const sporocila = Array.isArray(arhiv.sporocila) ? arhiv.sporocila : [];
    const ostali = [...(await vsiArhivi(root)).filter((a) => a.id !== id).flatMap((a) => a.sporocila), ...(await preberiVrsto(root))];
    const odrezane = await preberiVrstice(root, ARHIV_POGOVORA);
    const umaknjene = await preberiVrstice(root, DATOTEKA_ZAVRZENO);
    // vrstica brez oznake pripada pogovoru, cigar znano sporocilo ji prvo sledi (enako dalec = dvom, ostane). Umaknjena brez ponovitve je na koncu
    // svojega pogovora, zato gre tudi s pogovorom, ki je tik pred njo: v nobenem pogovoru je ni vec in v priklic ne sme
    const casi = (v: readonly VrsticaPogovora[]) => v.map((s) => Date.parse(s.cas));
    const [casiTega, casiOstalih] = [casi(sporocila), casi(ostali)];
    const prviPo = (v: readonly number[], t: number) => v.reduce((m, c) => (c >= t && c < m ? c : m), Infinity);
    const sledi = (s: VrsticaPogovora) => { const t = Date.parse(s.cas); return prviPo(casiTega, t) < prviPo(casiOstalih, t); };
    const zadnjiPred = (v: readonly number[], t: number) => v.reduce((m, c) => (c <= t && c > m ? c : m), -Infinity);
    const jePred = (s: VrsticaPogovora) => { const t = Date.parse(s.cas); return zadnjiPred(casiTega, t) > zadnjiPred(casiOstalih, t); };
    // odrezanih brez oznake nima pogovor, ki do meje nikoli ni segel
    const poln = sporocila.length >= MEJA_SPOROCIL;
    const izbrisane = new Set([
      ...odrezane.filter(({ s }) => s && (s.pogovor ? s.pogovor === id : poln && sledi(s))),
      ...umaknjene.filter(({ s }) => s && (s.pogovor ? s.pogovor === id : sledi(s) || jePred(s))),
    ]);
    const vrstice = (brisane: boolean) => [...odrezane, ...umaknjene].flatMap((v) => (v.s && izbrisane.has(v) === brisane ? [v.s] : []));
    const vse = [...sporocila, ...vrstice(true)];
    try {
      await pozabiIzmenjave(root, vse, [...ostali, ...vrstice(false)]);
    } catch (e) {
      if (jeNeberljivSpomin(e)) return { izbrisan: false, razlog: "spomin" };
      throw e;
    }
    // cesar meja (iz prihodnosti gre ob »Nov pogovor« na zdaj) ne pokrije, bi telefon vrnil; kar ima tudi drug pogovor, ostane. Pred vrsticami, iz katerih
    // ob ponovnem poskusu dobi oznake
    const meja = Math.min(await mejaPogovora(root), Date.now());
    await pozabiVSinhronu(root, vse.filter((s) => Date.parse(s.cas) > meja && !ostali.some((o) => o.vloga === s.vloga && o.cas === s.cas)));
    await odstraniVrstice(root, ARHIV_POGOVORA, odrezane, izbrisane);
    await odstraniVrstice(root, DATOTEKA_ZAVRZENO, umaknjene, izbrisane);
    await rm(path.join(root, datoteka(id)), { force: true });
    return { izbrisan: true };
  }));
}
