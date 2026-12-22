/**
 * F5 pretocni glas za upravljanje zaslona (nacrt Freefall, vrstica »Glas: začne med govorjenjem«).
 * Brskalnik med snemanjem posilja kose PCM (16 kHz mono, ~250 ms) prek iste overjene poti kot prepis (streznikova funkcija,
 * zeton seje, requireOwner ob VSAKEM kosu). Streznik:
 * - zaznava govor in konec izreka (glas-tok.ts); ob koncu odjemalec ustavi snemanje in posnetek gre po obicajni poti (prepisFn);
 * - delni prepis z RSDO SAMO, ko je stalni proces nalozen (dodatek »slovenski«): RSDO nima vmesnika za kose, zato delni prepis
 *   znova prepise rastoci posnetek; CLI bi vsakic nalozil model (11 s, 1,65 GB), zato ga tu ni;
 * - prepis samo ob premoru PREMOR_MS (merjen v zvoku, ne po prihodu kosov): »pomakni dol in odpri posto« brez premora se zato ne
 *   izvede na pol. Ce je VES dosedanji govor varen glasovni ukaz (razberiLokalniUkaz + varenZaGlas, kot povezava-os.server.ts), se
 *   izvede skozi ista vrata (zavrziCakajociKlik, izvediLokalniUkaz) in zapise v pogovor kot natipkan ukaz; po uspehu velja isto za
 *   naslednji ukaz (samo govor za prejsnjim), neuspeh hitro pot posnetka konca;
 *   snemanje tece naprej: govor za ukazom (od vzorca `od`) odjemalec poslje po obicajni poti. Vse drugo pocaka konec izreka.
 * - delni prepis, ki ni ukaz, gre lastniku v odgovoru kosa SAMO za prikaz (polje delni).
 * Delni prepis se NIKOLI ne zapise v dnevnik (samo dolzine in kode). Posnetek je v pomnilniku seje (najvec 60 s);
 * za RSDO gre v zacasno datoteko 0600, ki se takoj po delnem prepisu izbrise.
 * Stikalo: glas-tok.json, privzeto vklopljeno, izklop vedno na voljo. Komentarji so brez sumnikov.
 */
import { randomBytes } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { requireOwner } from "./auth.server.ts";
import { HITROST, Koncevalnik, NAJDALJE_MS } from "./glas-tok.ts";
import { razberiLokalniUkaz, varenZaGlas, type LokalniUkaz } from "./lokalni-ukazi.ts";
import type { IzidLokalnega } from "./lokalni-ukazi.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { ucenjeLHUraOdprta } from "./ucenje-lh-vrata.server.ts";

export const DATOTEKA_TOKA = "glas-tok.json";
/** En kos najvec 4 s (odjemalec med cakanjem na odgovor zdruzi kose). */
export const NAJVEC_KOSA = HITROST * 2 * 4;
const NAJVEC_SKUPAJ = (HITROST * 2 * NAJDALJE_MS) / 1000;
/** Tisina v zvoku za govorom, po kateri sme ukaz steci (lastnik/koordinator 17. 12. 2026). */
export const PREMOR_MS = 200;
/** Rez za ukazom je malo pred koncem premora, da se zacetek naslednje besede ne odreze. */
const PREDTEK_VZORCEV = (HITROST * 100) / 1000;
/** Takojsnji ukazi so kratki: po toliko govora se ukaz ne izvede vec. */
const NAJVEC_GOVORA_UKAZA_MS = 4_000;
/** Do te dolzine govora se delni prepis se pokaze; nad mejo ukaza sele po PRIKAZ_NA_MS novega govora (vsak prepise ves posnetek znova). */
const NAJVEC_GOVORA_PRIKAZA_MS = 15_000;
const PRIKAZ_NA_MS = 1_500;
const MIROVANJE_MS = 15_000;

export type OdvisnostiToka = {
  /** Ali je RSDO pripravljen za delni prepis (privzeto: dodatek »slovenski« + nalozen stalni proces). */
  rsdoPripravljen?: (root: string) => Promise<boolean>;
  /** Delni prepis PCM (privzeto: WAV v zacasno datoteko 0600 -> stalni proces RSDO). */
  prepisi?: (pcm: Buffer) => Promise<string | null>;
  izvedi?: (root: string, u: LokalniUkaz) => Promise<IzidLokalnega>;
  /** Zapis v pogovor (privzeto zapisiLokalniUkaz, ista funkcija kot za natipkan ukaz). */
  zapisi?: (root: string, u: LokalniUkaz, besedilo: string, iz: IzidLokalnega) => Promise<unknown>;
  zavrzi?: (root: string) => Promise<void> | void;
  dnevnik?: (s: string) => void;
};

/** Izid takojsnjega ukaza; od: vzorec toka (16 kHz), od katerega je govor se neobdelan (za ukazom). */
export type IzidUkaza = { uspeh: boolean; sporocilo: string; od: number };

type Seja = {
  id: string;
  /** Zvok od vzorca zacetekKosov naprej (za zadnjim izvedenim ukazom). */
  kosi: Buffer[];
  zacetekKosov: number;
  bajtov: number;
  vad: Koncevalnik;
  zaporedje: number;
  /** Izvedba takojsnjega ukaza v teku ali neuspela (najvec ena naenkrat); nastavljena pred prvim await, zato poznejsi delni prepis ne izvede znova. */
  izvedba: Promise<IzidUkaza> | null;
  /** Zadnji uspesno izveden ukaz in govor (ms), ki je z njim ze obdelan. */
  zadnji: IzidUkaza | null;
  obdelanGovorMs: number;
  delniVTeku: boolean;
  zadnjiDelniGovorMs: number;
  mirovanje: ReturnType<typeof setTimeout>;
};

/** Ena seja na mapo podatkov (nov zacetek zamenja staro). */
const seje = new Map<string, Seja>();

export async function tokVklopljen(dir?: string): Promise<boolean> {
  try {
    return (await readJsonFile<{ vklop?: unknown }>(resolveDataDir(dir), DATOTEKA_TOKA))?.vklop !== false;
  } catch {
    return true;
  }
}

export async function nastaviTok(vklop: unknown, token: string | null, dir?: string): Promise<{ vklop: boolean }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (typeof vklop !== "boolean") throw new Error("Neveljavna nastavitev.");
  await writeJson(root, DATOTEKA_TOKA, { vklop });
  if (!vklop) koncaj(root);
  return { vklop };
}

function koncaj(root: string, s?: Seja): void {
  const t = seje.get(root);
  if (!t || (s && t !== s)) return;
  clearTimeout(t.mirovanje);
  seje.delete(root);
}

function podaljsaj(root: string, s: Seja): void {
  clearTimeout(s.mirovanje);
  s.mirovanje = setTimeout(() => koncaj(root, s), MIROVANJE_MS);
  s.mirovanje.unref?.();
}

export type IzidZacetka = { ok: true; id: string } | { ok: false; razlog: "izklopljeno" };

export async function zacniTok(token: string | null, dir?: string): Promise<IzidZacetka> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  if (!(await tokVklopljen(root))) return { ok: false, razlog: "izklopljeno" };
  koncaj(root);
  const s = { id: randomBytes(16).toString("hex"), kosi: [], zacetekKosov: 0, bajtov: 0, vad: new Koncevalnik(), zaporedje: 0, izvedba: null, zadnji: null, obdelanGovorMs: 0, delniVTeku: false, zadnjiDelniGovorMs: 0 } as unknown as Seja;
  s.mirovanje = setTimeout(() => koncaj(root, s), MIROVANJE_MS);
  s.mirovanje.unref?.();
  seje.set(root, s);
  return { ok: true, id: s.id };
}

export type IzidKosa =
  /** delni: dosedanji prepis govora, samo za prikaz lastniku. */
  | { ok: true; stanje: "poslusam"; delni?: string }
  | { ok: true; stanje: "konec" }
  | ({ ok: true; stanje: "izvedeno" } & IzidUkaza)
  | { ok: false; razlog: "ni-seje" | "neveljavno" };

export async function privzetoPripravljen(root: string, prost?: () => boolean): Promise<boolean> {
  const { loadPravila } = await import("./pravila.server.ts");
  const p = await loadPravila(root).catch(() => null);
  if (p?.dodatki?.slovenski !== true) return false;
  if (!(await (await import("./upravljanje-zaslona.server.ts")).takojsnjiUkaziVklopljeni(root))) return false;
  // zaseden RSDO (narek, klic, koncni prepis) ima prednost: delni prepis pocaka na naslednji kos istega premora
  return prost ? prost() : (await import("./rsdo-streznik.server.ts")).rsdoProst();
}

async function privzetPrepis(pcm: Buffer): Promise<string | null> {
  const { wavIzPcm } = await import("./glas-pogovor.server.ts");
  const { ocistiBesedilo, prepisiDelnoPrekStreznika } = await import("./rsdo-streznik.server.ts");
  const wav = path.join(tmpdir(), `lina-tok-${randomBytes(8).toString("hex")}.wav`);
  try {
    await writeFile(wav, wavIzPcm(pcm, HITROST), { mode: 0o600, flag: "wx" });
    return ocistiBesedilo((await prepisiDelnoPrekStreznika(wav)) ?? "").trim() || null;
  } catch {
    return null;
  } finally {
    await unlink(wav).catch(() => undefined);
  }
}

const privzetoIzvedi = async (root: string, u: LokalniUkaz) => (await import("./lokalni-ukazi.server.ts")).izvediLokalniUkaz(root, u);
const privzetoZapisi: NonNullable<OdvisnostiToka["zapisi"]> = async (root, u, b, iz) => (await import("./asistent-pogovor.server.ts")).zapisiLokalniUkaz(root, u, b, iz);
const privzetoZavrzi = async (root: string) => (await import("./lokalni-ukazi.server.ts")).zavrziCakajociKlik(root);

/** Kos PCM (base64, Int16 LE) z zaporedno stevilko od 0; napacna seja, zaporedje ali oblika koncajo sejo. */
export async function kosToka(id: string, zaporedje: number, pcmB64: string, token: string | null, dir?: string, odv: OdvisnostiToka = {}): Promise<IzidKosa> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = seje.get(root);
  if (!s || typeof id !== "string" || s.id !== id) return { ok: false, razlog: "ni-seje" };
  const dnevnik = odv.dnevnik ?? ((x: string) => console.info(`[lina] ${x}`));
  if (zaporedje !== s.zaporedje || typeof pcmB64 !== "string" || pcmB64.length > Math.ceil(NAJVEC_KOSA / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(pcmB64)) {
    koncaj(root, s);
    return { ok: false, razlog: "neveljavno" };
  }
  const pcm = Buffer.from(pcmB64, "base64");
  if (pcm.length % 2 !== 0 || s.bajtov + pcm.length > NAJVEC_SKUPAJ) {
    koncaj(root, s);
    return { ok: false, razlog: "neveljavno" };
  }
  s.zaporedje += 1;
  podaljsaj(root, s);
  s.kosi.push(pcm);
  s.bajtov += pcm.length;
  // kopija: Int16Array zahteva sodo poravnavo, Buffer iz zaloge je ne zagotavlja
  const vad = s.vad.dodaj(new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)));
  if (vad.konec) {
    koncaj(root, s);
    dnevnik(`glas-tok: konec ms=${vad.skupajMs}`);
    return { ok: true, stanje: "konec" };
  }
  // en delni prepis na premor in naenkrat (drugi se izpusti, ne caka v vrsti)
  const govorMs = vad.govorMs - s.obdelanGovorMs; // govor za zadnjim izvedenim ukazom
  if (s.izvedba || s.delniVTeku || govorMs <= 0 || vad.tihoMs < PREMOR_MS || vad.govorMs === s.zadnjiDelniGovorMs) return { ok: true, stanje: "poslusam" };
  if (govorMs > NAJVEC_GOVORA_PRIKAZA_MS || (govorMs > NAJVEC_GOVORA_UKAZA_MS && vad.govorMs - s.zadnjiDelniGovorMs < PRIKAZ_NA_MS)) return { ok: true, stanje: "poslusam" };
  s.delniVTeku = true;
  let delni: string | null;
  try {
    if (!(await (odv.rsdoPripravljen ?? privzetoPripravljen)(root))) return { ok: true, stanje: "poslusam" };
    s.zadnjiDelniGovorMs = vad.govorMs;
    delni = await (odv.prepisi ?? privzetPrepis)(Buffer.concat(s.kosi));
  } finally {
    s.delniVTeku = false;
  }
  const u = delni ? razberiLokalniUkaz(delni) : null;
  // odprta ucna ura: izrek je odgovor v uri in gre po obicajni poti (asistentPogovor), ne kot takojsnji ukaz
  const varen = varenZaGlas(u) && govorMs <= NAJVEC_GOVORA_UKAZA_MS && !(await ucenjeLHUraOdprta(root));
  dnevnik(`glas-tok: delni znakov=${delni?.length ?? 0} ukaz=${varen ? u!.vrsta : "ne"}`);
  // seja je medtem koncana ali zamenjana, ali se je govor nadaljeval (prepis ne pokriva vsega): izid se zavrze
  if (s.izvedba || seje.get(root) !== s || s.vad.stanje().govorMs !== vad.govorMs) return { ok: true, stanje: "poslusam" };
  if (!varen) return { ok: true, stanje: "poslusam", ...(delni ? { delni } : {}) };
  s.izvedba = izvediEnkrat(root, u!, delni!, Math.max(0, s.bajtov / 2 - PREDTEK_VZORCEV), odv, dnevnik);
  // seja pocaka na izid ne glede na mirovanje: brez nje koncajTok ne bi vedel za ukaz in posnetek bi ga ponovil
  clearTimeout(s.mirovanje);
  const izid = await s.izvedba;
  if (izid.uspeh) {
    // naslednji ukaz: samo govor za tem (tudi ce je prisel med izvajanjem); konec izreka meri ista zaznava naprej
    s.kosi = [Buffer.concat(s.kosi).subarray((izid.od - s.zacetekKosov) * 2)];
    s.zacetekKosov = izid.od;
    s.obdelanGovorMs = vad.govorMs;
    s.zadnji = izid;
    s.izvedba = null;
  }
  if (seje.get(root) === s) podaljsaj(root, s);
  dnevnik(`glas-tok: izveden ${u!.vrsta} ok=${izid.uspeh}`);
  return { ok: true, stanje: "izvedeno", ...izid };
}

/** Ista vrata kot povezava-os.server.ts; izjema je neuspeh izvedbe, ne razlog za ponovitev po obicajni poti. */
async function izvediEnkrat(root: string, u: LokalniUkaz, besedilo: string, od: number, odv: OdvisnostiToka, dnevnik: (s: string) => void): Promise<IzidUkaza> {
  let iz: IzidLokalnega;
  try {
    // kot vsako drugo sporocilo zavrze cakajoci »Kliknem N?«
    await (odv.zavrzi ?? privzetoZavrzi)(root);
    iz = await (odv.izvedi ?? privzetoIzvedi)(root, u);
  } catch {
    iz = { ok: false, napaka: "Lokalni ukaz ni uspel." };
  }
  try {
    await (odv.zapisi ?? privzetoZapisi)(root, u, besedilo, iz);
  } catch {
    dnevnik("glas-tok: zapis v pogovor ni uspel");
  }
  return { uspeh: iz.ok, sporocilo: iz.ok ? iz.rezultat : iz.napaka, od };
}

/**
 * Odjemalec je koncal snemanje (svoj konec, preklic): seja se zavrze, delni prepis v teku ne izvede nicesar vec. Ce je bil ukaz ze
 * sprozen (tudi ce odgovor kosa se ni prisel), vrne zadnji izid: odjemalec takrat v prepis poslje samo govor za ukazom (sicer dvojna izvedba).
 */
export async function koncajTok(id: string, token: string | null, dir?: string): Promise<{ izveden: IzidUkaza | null }> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const s = seje.get(root);
  if (!s || s.id !== id) return { izveden: null };
  koncaj(root, s);
  return { izveden: s.izvedba ? await s.izvedba : s.zadnji };
}
