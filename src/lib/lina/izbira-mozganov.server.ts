/**
 * NALOGA-42: samodejna izbira mozganov asistentke po zahtevnosti in nadomestni kljuc (pravila v izbira-mozganov.ts).
 *
 * Meje (AGENTS.md B9, lastnik 29. 11. 2026):
 * - Samo za asistentko in naloge. Klici (tajnica) ostanejo na activeBrain - ta modul ga ne bere in ne spreminja.
 * - Samo lastnikovi kljuci iz ponudniki.json in nabora kljucev (nikoli kljuc iz okolja); brezplacni modeli samo s stikalom in nikoli
 *   pri zaupni vsebini (izid orkestratorja).
 * - Rocna izbira modela za pogovor ima prednost; stikalo izklopljeno = kot prej (pogovorBrain).
 * - Nadomestek samo ob prehodni napaki in samo na kljuc iste ali vecje moci; nikoli tiho nizje (raje vprasa).
 * - Nadomestek velja za ta klic: nic se ne shrani (ne zamenja modela, kljuca ali ponudnika za klice).
 */
import { requireOwner } from "./auth.server.ts";
import { idKandidata, jePrehodnaNapaka, jeStopnja, nadomestki, oceniModel, opisPrehodne, razvrstiZahtevnost, STOPNJE, vrstniRed, type OpisNaloge, type Stopnja } from "./izbira-mozganov.ts";
import { kandidatiAsistentke } from "./keys.server.ts";
import { rezervniKljuci } from "./kljuci-mozganov.server.ts";
import { posnetekPorabe } from "./poraba-modelov.ts";
import { hideSecret } from "./providers.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { IME_PONUDNIKA, jeBrezplacenModel, type BrainProvider } from "./types.ts";

export const NASTAVITVE_IZBIRE = "izbira-mozganov.json";

export type Mozgani = Awaited<ReturnType<typeof kandidatiAsistentke>>["kandidati"][number] & { oznaka?: string };
export type NacrtMozganov = { stopnja: Stopnja; razlog: string; red: Mozgani[] };
export type OznakaMozganov = { ponudnik: BrainProvider; model: string; stopnja: Stopnja; razlog: string; preklop?: true };
type Nastavitve = { samodejno: boolean; prvi: Partial<Record<Stopnja, string>> };

/** Ni datoteke = vklopljeno (lastnikova ideja). Pokvarjena datoteka = izklopljeno (kot pred nalogo 42). */
export async function nastavitveIzbire(dir?: string): Promise<Nastavitve> {
  const root = resolveDataDir(dir);
  let d: unknown;
  try {
    d = await readJsonFile<unknown>(root, NASTAVITVE_IZBIRE);
  } catch {
    return { samodejno: false, prvi: {} };
  }
  if (d === null) return { samodejno: true, prvi: {} };
  if (typeof d !== "object" || Array.isArray(d)) return { samodejno: false, prvi: {} };
  const o = d as { samodejno?: unknown; prvi?: unknown };
  const prvi: Partial<Record<Stopnja, string>> = {};
  if (o.prvi && typeof o.prvi === "object") {
    for (const [s, v] of Object.entries(o.prvi as Record<string, unknown>)) if (jeStopnja(s) && typeof v === "string" && v.length <= 120) prvi[s] = v;
  }
  return { samodejno: o.samodejno !== false, prvi };
}

async function vsiKandidati(root: string, o: { dovoljeni?: ReadonlySet<string>; zaupno?: boolean }): Promise<Mozgani[] | null> {
  // NALOGA-77: moc lokalnih mozganov iz meritve tudi po ponovnem zagonu Line (ne sele ob odprtih Nastavitvah)
  await (await import("./lokalni-mozgani.server.ts")).naloziMocLokalnih(root).catch(() => undefined);
  const { rocni, kandidati } = await kandidatiAsistentke(root);
  if (rocni) return null;
  const vsi: Mozgani[] = kandidati.filter((k) => (!o.dovoljeni || o.dovoljeni.has(k.provider)) && !(o.zaupno && jeBrezplacenModel(k.model)));
  // drugi kljuc istega ponudnika (nabor kljucev): isti model kot glavni, za glavnim (vrstniRed je stabilen)
  for (const r of await rezervniKljuci(root).catch(() => [])) {
    const glavni = vsi.find((k) => k.provider === r.ponudnik && !k.oznaka);
    if (glavni && r.vrednost !== glavni.key) vsi.push({ ...glavni, key: r.vrednost, oznaka: r.oznaka });
  }
  return vsi;
}

/**
 * Nacrt za eno nalogo: stopnja, razlog in vrstni red kandidatov. null = velja dosedanja pot (pogovorBrain): stikalo izklopljeno,
 * lastnik drzi rocno izbiro ali je manj kot dva kandidata.
 */
export async function nacrtMozganov(dir: string | undefined, opis: OpisNaloge, o: { dovoljeni?: ReadonlySet<string>; zaupno?: boolean } = {}): Promise<NacrtMozganov | null> {
  const root = resolveDataDir(dir);
  const n = await nastavitveIzbire(root);
  if (!n.samodejno) return null;
  const vsi = await vsiKandidati(root, o);
  if (!vsi || vsi.length < 2) return null;
  const r = razvrstiZahtevnost(opis);
  return { ...r, red: vrstniRed(r.stopnja, vsi, n.prvi[r.stopnja]) };
}

// --- dnevnik porabe po kljucu (brez kljuca; samo ponudnik in oznaka) ------------------------------------------------
// shortcut: v pomnilniku (od zagona Line) kot poraba-modelov.ts; zetoni so po ponudniku in modelu, ne po kljucu - ce lastnik zeli
// zgodovino, zapis v datoteko.

type VrsticaPorabe = { ponudnik: BrainProvider; oznaka: string; klici: number; napake: number; preklopi: number };
const porabaKljucev = new Map<string, VrsticaPorabe>();
export type Preklop = { cas: string; iz: string; na: string; vzrok: string };
const preklopi: Preklop[] = [];
const NAJVEC_PREKLOPOV = 20;

const imeKljuca = (m: Mozgani) => `${IME_PONUDNIKA[m.provider]}${m.oznaka ? ` (${m.oznaka})` : ""}`;

function zabelezi(m: Mozgani, ok: boolean, preklop: boolean): void {
  const kljuc = `${m.provider}|${m.oznaka ?? ""}`;
  const v = porabaKljucev.get(kljuc) ?? { ponudnik: m.provider, oznaka: m.oznaka ?? "", klici: 0, napake: 0, preklopi: 0 };
  v.klici += 1;
  if (!ok) v.napake += 1;
  if (preklop) v.preklopi += 1;
  porabaKljucev.set(kljuc, v);
}

/** Samo za preizkuse. */
export function pocistiDnevnikIzbire(): void {
  porabaKljucev.clear();
  preklopi.length = 0;
}

export function dnevnikIzbire(): { poKljucu: Array<VrsticaPorabe & { vhod: number; izhod: number }>; preklopi: Preklop[] } {
  const zetoni = posnetekPorabe().poModelu;
  const poKljucu = [...porabaKljucev.values()].map((v) => {
    const z = zetoni.filter((x) => x.provider === v.ponudnik);
    // zetoni ponudnika so skupni vsem njegovim kljucem: pri dodatnem kljucu jih ne pristejemo dvakrat
    const glavni = !v.oznaka;
    return { ...v, vhod: glavni ? z.reduce((s, x) => s + x.vhod, 0) : 0, izhod: glavni ? z.reduce((s, x) => s + x.izhod, 0) : 0 };
  });
  return { poKljucu, preklopi: [...preklopi] };
}

function vprasanjeBrezNadomestka(nacrt: NacrtMozganov, poskuseni: readonly Mozgani[], vzrok: string): string {
  const sibkejsi = nacrt.red.find((k) => !poskuseni.includes(k));
  const rep = sibkejsi
    ? ` Šibkejšega modela nisem uporabila sama. Želite, da odgovori ${IME_PONUDNIKA[sibkejsi.provider]} ${sibkejsi.model}? Izberite ga v izbirniku modela ali poskusite čez trenutek.`
    : " Poskusite čez trenutek.";
  return `Možgani za to nalogo (${nacrt.stopnja}) so zdaj nedosegljivi: ${vzrok}${rep}`;
}

/**
 * Klic z nadomestnim kljucem: prvi kandidat, ob prehodni napaki naslednji iste ali vecje moci. Preklop se zapise (brez kljuca).
 * Ko ni vec enako mocnih, vrne vprasanje lastniku (ok: false), nikoli tiho sibkejsega.
 */
export async function klicZNadomestnim<T extends { ok: boolean; sporocilo?: string; vzrok?: string }>(
  nacrt: NacrtMozganov,
  klic: (m: Mozgani) => Promise<T>,
): Promise<{ rezultat: T | { ok: false; sporocilo: string }; mozgani: OznakaMozganov; izbran: Mozgani; sibkejsi?: Mozgani }> {
  const poskusi = [nacrt.red[0]!, ...nadomestki(nacrt.red)];
  const oznaka = (m: Mozgani, i: number): OznakaMozganov => ({ ponudnik: m.provider, model: m.model, stopnja: nacrt.stopnja, razlog: nacrt.razlog, ...(i > 0 ? { preklop: true as const } : {}) });
  let vzrok = "";
  // Naloga 71 (slepi pregled 2, krog 2): vsi kandidati Vertex uporabljajo isto prijavo - po zavrnjeni prijavi jih ne klicemo znova.
  let prijavaZavrnjena = false;
  for (let i = 0; i < poskusi.length; i++) {
    const m = poskusi[i]!;
    if (prijavaZavrnjena && m.provider === "vertex") continue;
    const r = await klic(m);
    if (!r.ok && r.vzrok === "prijava") prijavaZavrnjena = true;
    zabelezi(m, r.ok, i > 0);
    if (r.ok || !jePrehodnaNapaka(r)) return { rezultat: r, mozgani: oznaka(m, i), izbran: m };
    // opis iz vrste napake, ne surovo sporocilo ponudnika (to lahko nosi telo odgovora); kljuc nikoli
    vzrok = hideSecret(opisPrehodne(r), m.key);
    const naslednji = poskusi[i + 1];
    const zapis: Preklop = { cas: new Date().toISOString(), iz: `${imeKljuca(m)} ${m.model}`, na: naslednji ? `${imeKljuca(naslednji)} ${naslednji.model}` : "-", vzrok };
    preklopi.push(zapis);
    if (preklopi.length > NAJVEC_PREKLOPOV) preklopi.shift();
    console.warn(`LINA MOZGANI: preklop ${zapis.iz} -> ${zapis.na} (${nacrt.stopnja}): ${vzrok}`);
  }
  // naloga 49: sibkejsi kandidat (iz istega nacrta, torej z istim filtrom zaupnosti) za lastnikov enkraten »Da, uporabi sibkejsega«
  const sibkejsi = nacrt.red.find((k) => !poskusi.includes(k));
  return { rezultat: { ok: false, sporocilo: vprasanjeBrezNadomestka(nacrt, poskusi, vzrok) }, mozgani: oznaka(poskusi[0]!, 0), izbran: poskusi[0]!, ...(sibkejsi ? { sibkejsi } : {}) };
}

// --- nastavitve (samo lastnik) ----------------------------------------------------------------------------------------

export type StanjeIzbire = {
  samodejno: boolean;
  /** lastnik drzi rocno izbiro modela za pogovor (ta ima prednost) */
  rocni: boolean;
  prvi: Partial<Record<Stopnja, string>>;
  kandidati: Array<{ id: string; ponudnik: BrainProvider; model: string; moc: number; cena: number }>;
  /** privzeti vrstni red (id) po stopnjah, z upostevano lastnikovo izbiro */
  red: Record<Stopnja, string[]>;
} & ReturnType<typeof dnevnikIzbire>;

export async function stanjeIzbire(token: string | null, dir?: string): Promise<StanjeIzbire> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const n = await nastavitveIzbire(root);
  const vsi = (await vsiKandidati(root, {})) ?? [];
  const edini = vsi.filter((k, i) => vsi.findIndex((x) => idKandidata(x) === idKandidata(k)) === i);
  const red = Object.fromEntries(STOPNJE.map((s) => [s, vrstniRed(s, edini, n.prvi[s]).map(idKandidata)])) as Record<Stopnja, string[]>;
  return {
    samodejno: n.samodejno,
    rocni: (await kandidatiAsistentke(root)).rocni,
    prvi: n.prvi,
    kandidati: edini.map((k) => ({ id: idKandidata(k), ponudnik: k.provider, model: k.model, ...oceniModel(k.provider, k.model) })),
    red,
    ...dnevnikIzbire(),
  };
}

export async function nastaviIzbiroMozganov(vhod: { samodejno?: unknown; stopnja?: unknown; prvi?: unknown }, token: string | null, dir?: string): Promise<StanjeIzbire> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const n = await nastavitveIzbire(root);
  if (typeof vhod.samodejno === "boolean") n.samodejno = vhod.samodejno;
  if (vhod.stopnja !== undefined) {
    if (!jeStopnja(vhod.stopnja)) throw new Error("Neznana stopnja.");
    if (vhod.prvi === "" || vhod.prvi === null) delete n.prvi[vhod.stopnja];
    else if (typeof vhod.prvi === "string" && ((await vsiKandidati(root, {})) ?? []).some((k) => idKandidata(k) === vhod.prvi)) n.prvi[vhod.stopnja] = vhod.prvi;
    else throw new Error("Izberite model s seznama shranjenih.");
  }
  await writeJson(root, NASTAVITVE_IZBIRE, n);
  return stanjeIzbire(token, root);
}
