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
import { delezLokalnih } from "./delez-lokalnih.ts";
import { requireOwner } from "./auth.server.ts";
import { idKandidata, jePrehodnaNapaka, jeStopnja, oceniModel, opisPrehodne, razvrstiZahtevnost, STOPNJE, vrstniRed, type OpisNaloge, type Stopnja } from "./izbira-mozganov.ts";
import { kandidatiAsistentke, pogovorBrain } from "./keys.server.ts";
import { rezervniKljuci } from "./kljuci-mozganov.server.ts";
import { posnetekPorabe } from "./poraba-modelov.ts";
import { hideSecret } from "./providers.ts";
import { izlocitevVzrok, jeIzlocen, klicPoVerigi, prevelikZa, stanjeNedelujocega, verigaPreklopa, vrstaNapake, zabeleziNadomestek, type NamenKlica } from "./preklop-ponudnikov.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { IME_PONUDNIKA, jeBrezplacenModel, type BrainProvider } from "./types.ts";

export const NASTAVITVE_IZBIRE = "izbira-mozganov.json";

export type Mozgani = Awaited<ReturnType<typeof kandidatiAsistentke>>["kandidati"][number] & { oznaka?: string };
export type NacrtMozganov = { stopnja: Stopnja; razlog: string; red: Mozgani[]; /** S7: nacrt je za zasebne podatke (samo lokalni model) */ zasebno?: true };
export type OznakaMozganov = { ponudnik: BrainProvider; model: string; stopnja: Stopnja; razlog: string; preklop?: true };
/** veriga = NALOGA-95: lastnikov vrstni red preklopa ob izpadu ponudnika (id kandidatov; filtriran ob vsakem branju). */
type Nastavitve = { samodejno: boolean; sodelovanje?: boolean; zasebnoLokalno?: boolean; klicTajniceVOblak?: boolean; sprejemTwilioObZasebnem?: false; prvi: Partial<Record<Stopnja, string>>; veriga?: string[] };
export const NAJVEC_VERIGE = 40;
const veljavnaVeriga = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length <= 120))].slice(0, NAJVEC_VERIGE) : [];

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
  const o = d as { samodejno?: unknown; sodelovanje?: unknown; zasebnoLokalno?: unknown; klicTajniceVOblak?: unknown; sprejemTwilioObZasebnem?: unknown; prvi?: unknown };
  const prvi: Partial<Record<Stopnja, string>> = {};
  if (o.prvi && typeof o.prvi === "object") {
    for (const [s, v] of Object.entries(o.prvi as Record<string, unknown>)) if (jeStopnja(s) && typeof v === "string" && v.length <= 120) prvi[s] = v;
  }
  const veriga = veljavnaVeriga((o as { veriga?: unknown }).veriga);
  return { samodejno: o.samodejno !== false, ...(o.sodelovanje === true ? { sodelovanje: true } : {}), ...(o.zasebnoLokalno === true ? { zasebnoLokalno: true } : {}), ...(o.klicTajniceVOblak === true ? { klicTajniceVOblak: true } : {}), ...(o.sprejemTwilioObZasebnem === false ? { sprejemTwilioObZasebnem: false as const } : {}), prvi, ...(veriga.length ? { veriga } : {}) };
}

/** NALOGA-95: lastnikov vrstni red verige (pokvarjena datoteka = privzeti red). */
export async function urejenaVeriga(dir?: string): Promise<string[]> {
  return (await nastavitveIzbire(dir)).veriga ?? [];
}

/** Lokalni model = lasten streznik (ponudnik »custom«: Linin llama.cpp z aliasom lina-lokalni ali lastnikov OpenAI-zdruzljiv streznik; naslov mora biti domace omrezje, naprava potrjena - to preverja zavrnitevZaKlic ob klicu). */
export const jeLokalniMozgan = (k: { provider: string; model?: string }): boolean => k.provider === "custom";

async function vsiKandidati(root: string, o: { dovoljeni?: ReadonlySet<string>; zaupno?: boolean; zasebno?: boolean }): Promise<Mozgani[] | null> {
  // NALOGA-77: moc lokalnih mozganov iz meritve tudi po ponovnem zagonu Line (ne sele ob odprtih Nastavitvah)
  await (await import("./lokalni-mozgani.server.ts")).naloziMocLokalnih(root).catch(() => undefined);
  const { rocni, kandidati } = await kandidatiAsistentke(root);
  // S7 (lastnik 14. 12. 2026, fail-closed): zasebno pravilo ima prednost pred rocno izbiro modela
  if (rocni && !o.zasebno) return null;
  // S7 (zasebno -> lokalno): zasebni podatki gredo samo lokalnemu modelu (provider custom + alias lina-lokalni), nikoli v oblak
  const vsi: Mozgani[] = kandidati.filter((k) => (!o.dovoljeni || o.dovoljeni.has(k.provider)) && !(o.zaupno && jeBrezplacenModel(k.model)) && (!o.zasebno || jeLokalniMozgan(k)));
  // drugi kljuc istega ponudnika (nabor kljucev): isti model kot glavni, za glavnim (vrstniRed je stabilen)
  for (const r of await rezervniKljuci(root).catch(() => [])) {
    const glavni = vsi.find((k) => k.provider === r.ponudnik && !k.oznaka);
    if (glavni && r.vrednost !== glavni.key) vsi.push({ ...glavni, key: r.vrednost, oznaka: r.oznaka });
  }
  return vsi;
}

/**
 * Nacrt za eno nalogo: stopnja, razlog in vrstni red kandidatov. null = velja dosedanja pot (pogovorBrain): stikalo izklopljeno,
 * lastnik drzi rocno izbiro, ni kandidata ali je en sam ob izbranem modelu za pogovor.
 */
export async function nacrtMozganov(dir: string | undefined, opis: OpisNaloge, o: { dovoljeni?: ReadonlySet<string>; zaupno?: boolean; zasebno?: boolean } = {}): Promise<NacrtMozganov | null> {
  const root = resolveDataDir(dir);
  const n = await nastavitveIzbire(root);
  // S7: pravilo »zasebno -> lokalno« velja samo, ce ga je lastnik vklopil (nastavitev zasebnoLokalno; privzeto izklopljeno); velja TUDI ob izklopljeni samodejni izbiri
  const zasebno = o.zasebno === true && n.zasebnoLokalno === true;
  if (!n.samodejno && !zasebno) return null;
  const vsi = await vsiKandidati(root, { ...o, zasebno });
  // zasebno brez lokalnega modela: NI padca na dosedanjo (oblacno) pot; prazen vrstni red = klicatelj mora lastniku pošteno povedati
  if (zasebno && !vsi?.length) return { ...razvrstiZahtevnost(opis), razlog: "zasebno: ni lokalnega modela", red: [], zasebno: true };
  if (!vsi?.length) return null;
  // A8: en sam kandidat velja samo, ko izbranega modela za pogovor ni (sicer »ni asistentke«); z izbranim ostane dosedanja pot
  // z rezervnimi potmi (veriga, OmniRoute, slovenska rezerva), ki jih nacrt izkljuci
  if (!zasebno && vsi.length < 2 && (await pogovorBrain(root).catch(() => null))) return null;
  const r = razvrstiZahtevnost(opis);
  return { ...r, red: vrstniRed(r.stopnja, vsi, n.prvi[r.stopnja]), ...(zasebno ? { zasebno: true as const } : {}) };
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
  const sibkejsi = nacrt.red.find((k) => !poskuseni.includes(k) && !jeIzlocen(k));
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
  /** NALOGA-100a: zdravje modelov velja po namenu (pogovor, agent); isti model lahko odpove pri enem in dela pri drugem (velikost vhoda). */
  namen: NamenKlica = "pogovor",
  /** NALOGA-100c B3: velikost vhoda (znakov) za pravilo prevelikega vhoda. */
  znakov?: number,
  /** Moc lastnikove izbire, ki jo je klicatelj izlocil pred nacrtom (model brez orodij): nadomestek sme biti enako mocan kot ona. */
  mocOsnove?: number,
): Promise<{ rezultat: T | { ok: false; sporocilo: string }; mozgani: OznakaMozganov; izbran: Mozgani; sibkejsi?: Mozgani }> {
  const oznaka = (m: Mozgani, preklop: boolean): OznakaMozganov => ({ ponudnik: m.provider, model: m.model, stopnja: nacrt.stopnja, razlog: nacrt.razlog, ...(preklop ? { preklop: true as const } : {}) });
  // NALOGA-95: veriga preklopa (preklop-ponudnikov.ts). Dostop (kljuc, prijava, dobroimetje) -> takoj naslednji, tudi nizji (z oznako);
  // prehodna -> ena ponovitev, nato samo iste ali vecje moci (NALOGA-42). Izloceni kljuci (npr. potekla prijava Google) se ne klicejo znova.
  // Naloga 71: vsi kandidati Vertex delijo prijavo - ena izlocitev velja za vse (kljucIzlocitve).
  let prviPoskus: Mozgani | null = null;
  const napake = new Map<Mozgani, T>();
  const izid = await klicPoVerigi(nacrt.red, async (m) => {
    prviPoskus ??= m;
    const r = await klic(m);
    zabelezi(m, r.ok, m !== prviPoskus);
    if (!r.ok) napake.set(m, r);
    return r;
  }, { ponovitevMs: PONOVITEV_MS, namen, znakov, mocOsnove });
  // en zapis preklopa na odpadlega kandidata (ponovitev ob prehodni napaki ni nov preklop); opis iz vrste napake, ne surovo
  // sporocilo ponudnika (to lahko nosi telo odgovora); kljuc nikoli
  const poskuseni0 = izid?.poskuseni ?? [];
  poskuseni0.forEach((m, i) => {
    const r = napake.get(m);
    if (!r || (izid?.izbran === m && izid.rezultat.ok) || !(jePrehodnaNapaka(r) || vrstaNapake(r) !== "drugo")) return;
    const na = poskuseni0[i + 1];
    const zapis: Preklop = { cas: new Date().toISOString(), iz: `${imeKljuca(m)} ${m.model}`, na: na ? `${imeKljuca(na)} ${na.model}` : "-", vzrok: hideSecret(opisDostopa(r), m.key) };
    preklopi.push(zapis);
    if (preklopi.length > NAJVEC_PREKLOPOV) preklopi.shift();
    console.warn(`LINA MOZGANI: preklop ${zapis.iz} -> ${zapis.na} (${nacrt.stopnja}): ${zapis.vzrok}`);
  });
  if (izid && (izid.rezultat.ok || vrstaNapake(izid.rezultat) === "drugo")) {
    if (izid.preklop) for (const p of izid.poskuseni.slice(0, -1)) zabeleziNadomestek(p, izid.izbran);
    return { rezultat: izid.rezultat, mozgani: oznaka(izid.izbran, izid.preklop), izbran: izid.izbran };
  }
  // vsi so odpadli zaradi kljuca: lastnik dobi navodilo zadnjega ponudnika (npr. nov kljuc v AI Studio), kot pred nalogo 95
  if (izid && izid.rezultat.vzrok === "kljuc") return { rezultat: izid.rezultat, mozgani: oznaka(izid.izbran, izid.preklop), izbran: izid.izbran };
  // nihce ni bil klican (vsi izloceni): vzrok iz izlocitve prvega (npr. potekla prijava Google)
  const prvi0 = nacrt.red[0]!;
  // NALOGA-100a: prvi ni bil klican, ker je nedelujoc (zaporedne napake) - pravi vzrok, ne »kljuc ni veljaven«
  const nedelujoc = izid ? null : stanjeNedelujocega(namen, prvi0);
  // NALOGA-100c B3: preskocen zaradi prevelikega vhoda - pravi vzrok, ne »kljuc ni veljaven«
  const prevelik = !izid && !nedelujoc && nacrt.red.some((m) => prevelikZa(namen, m, znakov));
  const vzrok = izid
    ? hideSecret(opisDostopa(izid.rezultat), izid.izbran.key)
    : nedelujoc ? `model trenutno ne deluje (${nedelujoc.vzrok})` : prevelik ? "vhod je prevelik za model (krajše sporočilo ali nov pogovor pomaga)" : opisDostopa({ vzrok: izlocitevVzrok(prvi0) ?? (prvi0.provider === "vertex" ? "prijava" : "kljuc") });
  const poskuseni = izid?.poskuseni ?? [];
  // naloga 49: sibkejsi kandidat (iz istega nacrta, torej z istim filtrom zaupnosti) za lastnikov enkraten »Da, uporabi sibkejsega«
  const sibkejsi = nacrt.red.find((k) => !poskuseni.includes(k) && !jeIzlocen(k));
  const prvi = nacrt.red[0]!;
  return { rezultat: { ok: false, sporocilo: vprasanjeBrezNadomestka(nacrt, poskuseni, vzrok) }, mozgani: oznaka(prvi, false), izbran: prvi, ...(sibkejsi ? { sibkejsi } : {}) };
}

/** Kratka ponovitev ob prehodni napaki (preizkusi jo skrajsajo). */
let PONOVITEV_MS = 300;
export function nastaviPonovitevZaPreizkus(ms: number | null): void {
  PONOVITEV_MS = ms ?? 300;
}

/** Opis napake dostopa ali prehodne za lastnika (brez statusa in besedila ponudnika). */
export function opisDostopa(r: { sporocilo?: string; vzrok?: string }): string {
  if (r.vzrok === "kljuc") return "ključ ni veljaven ali nima dovoljenja";
  return opisPrehodne(r);
}

// --- nastavitve (samo lastnik) ----------------------------------------------------------------------------------------

export type StanjeIzbire = {
  samodejno: boolean;
  sodelovanje: boolean;
  /** lastnik drzi rocno izbiro modela za pogovor (ta ima prednost) */
  rocni: boolean;
  prvi: Partial<Record<Stopnja, string>>;
  kandidati: Array<{ id: string; ponudnik: BrainProvider; model: string; moc: number; cena: number }>;
  /** privzeti vrstni red (id) po stopnjah, z upostevano lastnikovo izbiro */
  red: Record<Stopnja, string[]>;
  /** NALOGA-95: veriga preklopa ob izpadu (kljuc, prijava Google, dobroimetje); izlocen = Lina ga zdaj preskoci */
  /** nedelujoc (NALOGA-100a): v pogovoru zaradi zaporednih napak preskocen do izteka okna (od = ISO cas, vzrok sl in en). */
  veriga: Array<{ id: string; ponudnik: BrainProvider; model: string; izlocen: boolean; vzrok?: string; nedelujoc?: { od: string; vzrok: string; vzrokEn: string } }>;
  vrstniRedUrejen: boolean;
  /** S7: delez odgovorov Line, ki jih je dal lokalni model (null = se ni odgovorov z oznako) */
  delezLokalnih: { lokalno: number; skupaj: number; delez: number | null };
} & ReturnType<typeof dnevnikIzbire>;

/**
 * S7: ob vklopljenem pravilu »zasebno samo lokalno« zasebna vsebina (sporocila klicateljev, glas, osebno razumevanje) NE gre ponudniku
 * v oblaku; lokalni (custom) smé. Napaka branja nastavitev = blokiraj (fail closed).
 */
export async function zasebnoBlokiraOblak(dir: string | undefined, ponudnik: string): Promise<boolean> {
  if (ponudnik === "custom") return false;
  return nastavitveIzbire(dir).then((n) => n.zasebnoLokalno === true, () => true);
}

/**
 * S7, lastnik 14. 12. 2026: Twilio je ob zasebnem pravilu nujni operater in je privzeto sprejet; lastnik ga izklopi s
 * sprejemTwilioObZasebnem: false (ostane samo SIP). Napaka branja nastavitev = zavrni (fail-closed kot ostala varovala).
 */
export async function zavrniTwilioObPravilu(dir: string | undefined): Promise<boolean> {
  return nastavitveIzbire(dir).then((n) => n.zasebnoLokalno === true && n.sprejemTwilioObZasebnem === false, () => true);
}

/** S7 (a), lastnik 14. 12. 2026: pravilo velja tudi za zive klice tajnice; edina izjema je izrecna nastavitev klicTajniceVOblak. */
export async function zasebnoBlokiraKlic(dir: string | undefined, ponudnik: string): Promise<boolean> {
  if (ponudnik === "custom") return false;
  return nastavitveIzbire(dir).then((n) => n.zasebnoLokalno === true && n.klicTajniceVOblak !== true, () => true);
}

export async function stanjeIzbire(token: string | null, dir?: string): Promise<StanjeIzbire> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const n = await nastavitveIzbire(root);
  // NALOGA-95: veriga velja tudi ob rocni izbiri, zato seznam vseh shranjenih (ne samo kandidatov samodejne izbire)
  const vsi = (await vsiKandidati(root, {})) ?? (await kandidatiAsistentke(root)).kandidati;
  const edini = vsi.filter((k, i) => vsi.findIndex((x) => idKandidata(x) === idKandidata(k)) === i);
  const red = Object.fromEntries(STOPNJE.map((s) => [s, vrstniRed(s, edini, n.prvi[s]).map(idKandidata)])) as Record<Stopnja, string[]>;
  return {
    samodejno: n.samodejno,
    sodelovanje: n.sodelovanje === true,
    rocni: (await kandidatiAsistentke(root)).rocni,
    prvi: n.prvi,
    kandidati: edini.map((k) => ({ id: idKandidata(k), ponudnik: k.provider, model: k.model, ...oceniModel(k.provider, k.model) })),
    red,
    veriga: verigaPreklopa(null, edini, n.veriga).map((k) => {
      const vzrok = izlocitevVzrok(k);
      const nedelujoc = stanjeNedelujocega("pogovor", k);
      return { id: idKandidata(k), ponudnik: k.provider, model: k.model, izlocen: jeIzlocen(k), ...(vzrok ? { vzrok } : {}), ...(nedelujoc ? { nedelujoc } : {}) };
    }),
    vrstniRedUrejen: Boolean(n.veriga?.length),
    delezLokalnih: delezLokalnih(await (await import("./asistent-pogovor.server.ts")).preberiZgodovino(root).catch(() => [])),
    ...dnevnikIzbire(),
  };
}

export async function nastaviIzbiroMozganov(vhod: { samodejno?: unknown; sodelovanje?: unknown; zasebnoLokalno?: unknown; klicTajniceVOblak?: unknown; sprejemTwilioObZasebnem?: unknown; stopnja?: unknown; prvi?: unknown; veriga?: unknown }, token: string | null, dir?: string): Promise<StanjeIzbire> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  const n = await nastavitveIzbire(root);
  if (typeof vhod.samodejno === "boolean") n.samodejno = vhod.samodejno;
  if (typeof vhod.sodelovanje === "boolean") n.sodelovanje = vhod.sodelovanje;
  if (typeof vhod.zasebnoLokalno === "boolean") { if (vhod.zasebnoLokalno) n.zasebnoLokalno = true; else delete n.zasebnoLokalno; }
  if (typeof vhod.klicTajniceVOblak === "boolean") { if (vhod.klicTajniceVOblak) n.klicTajniceVOblak = true; else delete n.klicTajniceVOblak; }
  if (typeof vhod.sprejemTwilioObZasebnem === "boolean") { if (vhod.sprejemTwilioObZasebnem) delete n.sprejemTwilioObZasebnem; else n.sprejemTwilioObZasebnem = false; }
  if (vhod.veriga !== undefined) {
    // NALOGA-95: samo id shranjenih kandidatov; prazen seznam = privzeti red
    if (!Array.isArray(vhod.veriga)) throw new Error("Vrstni red mora biti seznam.");
    const shranjeni = new Set((await kandidatiAsistentke(root)).kandidati.map(idKandidata));
    const v = veljavnaVeriga(vhod.veriga);
    if (v.length !== vhod.veriga.length || v.some((id) => !shranjeni.has(id))) throw new Error("Izberite model s seznama shranjenih.");
    if (v.length) n.veriga = v;
    else delete n.veriga;
  }
  if (vhod.stopnja !== undefined) {
    if (!jeStopnja(vhod.stopnja)) throw new Error("Neznana stopnja.");
    if (vhod.prvi === "" || vhod.prvi === null) delete n.prvi[vhod.stopnja];
    else if (typeof vhod.prvi === "string" && ((await vsiKandidati(root, {})) ?? []).some((k) => idKandidata(k) === vhod.prvi)) n.prvi[vhod.stopnja] = vhod.prvi;
    else throw new Error("Izberite model s seznama shranjenih.");
  }
  await writeJson(root, NASTAVITVE_IZBIRE, n);
  return stanjeIzbire(token, root);
}
