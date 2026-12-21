/**
 * NALOGA-57: Lina se uci sama iz lastnih izkusenj, lokalno (lastnik 29. 11. 2026). Privzeto VKLOPLJENO, stikalo v ucenje-izkusenj.json.
 *
 * Zanka: zapis (izkusnje-zapis.server.ts) -> analiza in kandidati (izkusnje-analiza.ts) -> A/B na novih nalogah iste vrste ->
 * sprejem ali zavrnitev po merilu v kodi -> uporaba (nasvet v kontekstu ali vrstni red mozganov). Lokalni model (izkusnje-model.ts)
 * vpliva na izbiro mozganov samo, ko na zadrzanih podatkih premaga pravila.
 *
 * Varovala:
 * - vescina je samo nasvet ali vrstni red: potrditve, okuzba in meje orkestratorja ostanejo; verige z orodji, ki lahko zahtevajo
 *   potrditev, ne nastanejo;
 * - datoteka stanja je nezaupana: vsako polje se ob branju preveri, besedilo se sestavi iz predloge, imena orodij morajo biti v registru;
 * - okuzene naloge ne stejejo; lastnik vidi vsako vescino s stevili, jo izklopi ali izbrise (izbris = nagrobnik);
 * - brez omrezja (naloga-57-brez-omrezja.test.ts).
 *
 * NALOGA-65 (samokalibracija, kalibracija-skilov.ts): vsaka uporaba vescine v nalogi in vsakega skila v pogovoru asistentke zapise izid
 * (tabela uporabe); analiza nato za sprejete vescine predlaga novo razlicico, jo preizkusi A/B z dosedanjo in sprejme samo boljso.
 * Stikalo »kalibracija« (privzeto vklopljeno) v isti datoteki; skili lastnika dobijo samo predloge.
 */
import { cpus, loadavg } from "node:os";
import type { UcenjeVmesnik } from "./orkestrator-ucenje.ts";
import { besediloVescine, jeKodaOpozorila, krakNaloge, posodobiVescine, statistike, TIP_SPLOSNO, type RazlicicaVescine, type Statistike, type Vescina } from "./izkusnje-analiza.ts";
import { kalibriraj, krakRazlicice, povrniRazlicico, preveriRazlicico, predlogiSkilovLastnika, trenutnaRazlicica, vplivNaUporabnika, type PredlogSkilaLastnika, type VplivNaUporabnika } from "./kalibracija-skilov.ts";
import { naucIinPrimerjaj, type LokalniModel, DIM } from "./izkusnje-model.ts";
import { dodajIzkusnjo, dodajUporabe, generacijaIzkusenj, preberiIzkusnje, preberiUporabe, pozabiIzkusnje, type Krak, type UporabaSkila, type ZapisIzkusnje } from "./izkusnje-zapis.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const NASTAVITVE_UCENJA_IZKUSENJ = "ucenje-izkusenj.json";

/** Enako kot normirajTip v orkestrator-ucenje.ts (preizkus enakosti v naloga-57-brez-omrezja.test.ts); kopija, da graf uvozov
 * ucenja ostane majhen (orkestrator-ucenje poklice dodatek ucenje-lh prek vrat). */
export function normirajTip(tip: unknown): string {
  const t = typeof tip === "string" ? tip.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) : "";
  return t || "splosno";
}
type Stanje = { vklopljen: boolean; vescine: Vescina[]; model: LokalniModel | null; /** NALOGA-65: samokalibracija (privzeto vklopljena) */ kalibracija?: boolean };

const ID = /^k-[a-f0-9]{12}$/;
const TIP = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ORODJE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const MOZGANI = /^[a-z0-9-]{2,24}\|[A-Za-z0-9._:/@-]{1,100}$/;
const nn = (x: unknown, najvec = 1e9) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= najvec;
const kon = (x: unknown) => typeof x === "number" && Number.isFinite(x);

const KODA_RAZLOGA = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SPREMEMBE = ["opozorilo", "skrajsaj", "povrnitev"];
/** NALOGA-65: zakaj in A/B razlicice iz nezaupane datoteke (samo kode in stevila). */
function veljavenZakaj(x: unknown): RazlicicaVescine["zakaj"] | null {
  const z = x as Record<string, unknown> | undefined;
  if (!z || typeof z !== "object" || !SPREMEMBE.includes(z.sprememba as string) || typeof z.razlog !== "string" || !KODA_RAZLOGA.test(z.razlog) || !nn(z.n) || !nn(z.neuspehov) || (z.neuspehov as number) > (z.n as number)) return null;
  return { sprememba: z.sprememba as RazlicicaVescine["zakaj"]["sprememba"], razlog: z.razlog, n: z.n as number, neuspehov: z.neuspehov as number };
}
const veljavnaVeriga = (x: unknown): x is string[] => Array.isArray(x) && x.length >= 1 && x.length <= 3 && x.every((o) => typeof o === "string" && ORODJE.test(o));
/** Razlicica iz datoteke: oblika in katalog; register in potrditve preveri preveriRazlicico ob uporabi, kalibraciji in povrnitvi. */
function veljavnaRazlicica(x: unknown): RazlicicaVescine | null {
  const r = x as Record<string, unknown> | undefined;
  if (!r || typeof r !== "object" || !nn(r.razlicica, 1e6) || (r.razlicica as number) < 1 || !veljavnaVeriga(r.veriga) || !nn(r.cas, 1e14)) return null;
  if (r.opozorilo !== undefined && !jeKodaOpozorila(r.opozorilo)) return null;
  const zakaj = veljavenZakaj(r.zakaj);
  if (!zakaj) return null;
  const ab = r.ab === undefined ? undefined : veljavenABRazlicice(r.ab);
  if (ab === null) return null;
  return { razlicica: r.razlicica as number, veriga: [...(r.veriga as string[])], ...(r.opozorilo !== undefined ? { opozorilo: r.opozorilo as RazlicicaVescine["opozorilo"] } : {}), zakaj, cas: r.cas as number, ...(ab ? { ab } : {}) };
}
function veljavenABRazlicice(ab: unknown): RazlicicaVescine["ab"] | null {
  const a = ab as Record<string, unknown> | undefined;
  if (!a || typeof a !== "object" || !nn(a.stara) || !nn(a.staraUspehov) || !nn(a.nova) || !nn(a.novaUspehov) || (a.staraUspehov as number) > (a.stara as number) || (a.novaUspehov as number) > (a.nova as number)) return null;
  return { stara: a.stara as number, staraUspehov: a.staraUspehov as number, nova: a.nova as number, novaUspehov: a.novaUspehov as number };
}
const seznamRazlicic = (x: unknown) => (Array.isArray(x) ? x.slice(-20).map(veljavnaRazlicica).filter((r): r is RazlicicaVescine => r !== null) : []);

function veljavnaVescina(x: unknown): Vescina | null {
  if (!x || typeof x !== "object") return null;
  const v = x as Record<string, unknown>;
  if (typeof v.id !== "string" || !ID.test(v.id) || typeof v.tip !== "string" || !TIP.test(v.tip)) return null;
  if (v.vrsta !== "veriga" && v.vrsta !== "mozgani" && v.vrsta !== "opozorilo") return null;
  // splosna lekcija: samo tip TIP_SPLOSNO in koda iz kataloga, brez verige in mozganov
  if (v.vrsta === "opozorilo" && (v.tip !== TIP_SPLOSNO || !jeKodaOpozorila(v.opozorilo) || v.veriga !== undefined || v.mozgani !== undefined)) return null;
  if (!["preizkus", "sprejeta", "zavrnjena", "izbrisana"].includes(v.stanje as string)) return null;
  const d = v.odkritje as Record<string, unknown> | undefined;
  // uspehov <= n (podtaknjena datoteka ne sme kazati 5000 % - slepi pregled 57 #3)
  if (!d || !nn(d.n) || !nn(d.uspehov) || !nn(d.nPrimerjava) || !nn(d.uspehovPrimerjava) || (d.uspehov as number) > (d.n as number) || (d.uspehovPrimerjava as number) > (d.nPrimerjava as number)) return null;
  if (!nn(v.ustvarjena, 1e14) || (v.odlocena !== undefined && !nn(v.odlocena, 1e14))) return null;
  const veriga = v.veriga;
  if (v.vrsta === "veriga" && !(Array.isArray(veriga) && veriga.length >= 1 && veriga.length <= 3 && veriga.every((o) => typeof o === "string" && ORODJE.test(o)))) return null;
  if (v.vrsta === "mozgani" && !(typeof v.mozgani === "string" && MOZGANI.test(v.mozgani))) return null;
  const ab = v.ab as Record<string, unknown> | undefined;
  if (ab !== undefined && !(ab && nn(ab.z) && nn(ab.zUspehov) && nn(ab.brez) && nn(ab.brezUspehov) && (ab.zUspehov as number) <= (ab.z as number) && (ab.brezUspehov as number) <= (ab.brez as number))) return null;
  // NALOGA-65: polja kalibracije (vescina iz naloge 57 jih nima in ostane veljavna); neveljavno polje = cela vescina zavrnjena
  if (v.razlicica !== undefined && (!nn(v.razlicica, 1e6) || (v.razlicica as number) < 1)) return null;
  if (v.opozorilo !== undefined && (v.vrsta === "mozgani" || !jeKodaOpozorila(v.opozorilo))) return null;
  const zakaj = v.zakaj === undefined ? undefined : veljavenZakaj(v.zakaj);
  if (zakaj === null) return null;
  const poskus = v.poskus === undefined ? undefined : veljavnaRazlicica(v.poskus);
  if (poskus === null || (poskus && v.vrsta !== "veriga")) return null;
  const mo = v.motnja as Record<string, unknown> | undefined;
  if (mo !== undefined && !(mo && typeof mo === "object" && nn(mo.n) && nn(mo.motenj) && (mo.motenj as number) <= (mo.n as number) && nn(mo.cas, 1e14))) return null;
  const zgodovina = seznamRazlicic(v.zgodovina), zavrnjene = seznamRazlicic(v.zavrnjene);
  const abR = v.abRazlicice === undefined ? undefined : veljavenABRazlicice(v.abRazlicice);
  if (abR === null) return null;
  if (v.kalibriranaOd !== undefined && !nn(v.kalibriranaOd, 1e14)) return null;
  return {
    id: v.id, vrsta: v.vrsta, tip: v.tip, stanje: v.stanje as Vescina["stanje"], ustvarjena: v.ustvarjena as number,
    odkritje: { n: d.n as number, uspehov: d.uspehov as number, nPrimerjava: d.nPrimerjava as number, uspehovPrimerjava: d.uspehovPrimerjava as number },
    ...(v.vrsta === "veriga" ? { veriga: [...(veriga as string[])] } : v.vrsta === "mozgani" ? { mozgani: v.mozgani as string } : {}),
    ...(ab ? { ab: { z: ab.z as number, zUspehov: ab.zUspehov as number, brez: ab.brez as number, brezUspehov: ab.brezUspehov as number } } : {}),
    ...(v.odlocena !== undefined ? { odlocena: v.odlocena as number } : {}),
    ...(v.izklop === true ? { izklop: true as const } : {}),
    ...(v.razlicica !== undefined ? { razlicica: v.razlicica as number } : {}),
    ...(v.opozorilo !== undefined ? { opozorilo: v.opozorilo as Vescina["opozorilo"] } : {}),
    ...(zakaj ? { zakaj } : {}),
    ...(abR ? { abRazlicice: abR } : {}),
    ...(v.kalibriranaOd !== undefined ? { kalibriranaOd: v.kalibriranaOd as number } : {}),
    ...(zgodovina.length ? { zgodovina } : {}),
    ...(zavrnjene.length ? { zavrnjene } : {}),
    ...(poskus ? { poskus } : {}),
    ...(mo ? { motnja: { n: mo.n as number, motenj: mo.motenj as number, cas: mo.cas as number } } : {}),
    ...(v.lastnikVklop === true ? { lastnikVklop: true as const } : {}),
  };
}

function veljavenModel(x: unknown): LokalniModel | null {
  if (!x || typeof x !== "object") return null;
  const m = x as Record<string, unknown>;
  const utez = (x: unknown) => kon(x) && Math.abs(x as number) <= 1e6;
  const delez = (x: unknown) => kon(x) && (x as number) >= 0 && (x as number) <= 1;
  if (!Array.isArray(m.utezi) || m.utezi.length !== DIM || !m.utezi.every(utez)) return null;
  if (!nn(m.ucnih) || !nn(m.zadrzanih) || !delez(m.natancnostModela) || !delez(m.natancnostPravil) || !delez(m.natancnostVecine) || !kon(m.mcnemarZ) || typeof m.sprejet !== "boolean" || !nn(m.cas, 1e14)) return null;
  return { utezi: m.utezi as number[], ucnih: m.ucnih as number, zadrzanih: m.zadrzanih as number, natancnostModela: m.natancnostModela as number, natancnostPravil: m.natancnostPravil as number, natancnostVecine: m.natancnostVecine as number, mcnemarZ: m.mcnemarZ as number, sprejet: m.sprejet, cas: m.cas as number };
}

/** Ni datoteke = vklopljeno (lastnikova ideja). Pokvarjena ali tuja datoteka = izklopljeno in brez vescin. */
export async function preberiStanje(dir?: string): Promise<Stanje> {
  let d: unknown;
  try {
    d = await readJsonFile<unknown>(resolveDataDir(dir), NASTAVITVE_UCENJA_IZKUSENJ);
  } catch {
    return { vklopljen: false, vescine: [], model: null };
  }
  if (d === null) return { vklopljen: true, vescine: [], model: null };
  if (typeof d !== "object" || Array.isArray(d)) return { vklopljen: false, vescine: [], model: null };
  const o = d as Record<string, unknown>;
  // slepi pregled 57 #8: najprej obrezi (najnovejsih 500 na koncu seznama), nato brez podvojenih v O(n)
  const videni = new Set<string>();
  const vescine = (Array.isArray(o.vescine) ? o.vescine.slice(-500) : []).map(veljavnaVescina).filter((v): v is Vescina => v !== null && !videni.has(v.id) && !!videni.add(v.id));
  return { vklopljen: o.vklopljen !== false, vescine, model: veljavenModel(o.model), kalibracija: o.kalibracija !== false };
}

let vrsta: Promise<unknown> = Promise.resolve();
function vVrsti<T>(f: () => Promise<T>): Promise<T> {
  const n = vrsta.then(f, f);
  vrsta = n.catch(() => undefined);
  return n;
}
const spremeni = (dir: string | undefined, f: (s: Stanje) => Stanje | null) =>
  vVrsti(async () => {
    const s = await preberiStanje(dir);
    const n = f(s);
    if (n) await writeJson(resolveDataDir(dir), NASTAVITVE_UCENJA_IZKUSENJ, n);
    return n ?? s;
  });

export const jeUcenjeIzkusenjVklopljeno = async (dir?: string) => (await preberiStanje(dir)).vklopljen;

// --- registry orodij in nacrt vescin za nalogo ------------------------------------------------------------------------

export type OrodjaZaUcenje = { register: ReadonlySet<string>; zahtevaPotrditev: ReadonlySet<string> };
/** kraki: NALOGA-65 krak poskusa razlicice za sprejeto vescino s poskusom (uporabljene nosi vsebino tega kraka). */
export type NacrtVescin = { uporabljene: Vescina[]; kandidat: string; krak: Krak; kraki?: Record<string, "stara" | "nova"> };

/**
 * Slepi pregled 57 #2: nacrt vescin se za nalogo doloci ENKRAT (prvi predKorakom ali prvi klic modela) in se zapomni; zapis izkusnje ob
 * koncu vzame ta nacrt in zabelezi, kaj je bilo RES uporabljeno (nasvet dodan, mozgani res preurejeni). Po ponovnem zagonu se nacrt
 * izracuna znova iz istega stanja (krak je stalen iz id naloge).
 */
type NacrtNaloge = NacrtVescin & { uporabljenoAB: boolean; sprejeta: string; /** NALOGA-65: vse RES uporabljene vescine */ uporabljeno: Set<string>; /** generacija brisanja ob nacrtu */ generacija: number };
const nacrtiNalog = new Map<string, NacrtNaloge>();
/** Kljuc: podatkovna mapa + id naloge (id je enolicen samo znotraj mape). */
const kljucNacrta = (dir: string | undefined, naloga: string) => `${resolveDataDir(dir)}\0${naloga}`;
async function nacrtNaloge(dir: string | undefined, naloga: string, tip: string, orodja?: OrodjaZaUcenje): Promise<NacrtNaloge> {
  const kljuc = kljucNacrta(dir, naloga);
  let n = nacrtiNalog.get(kljuc);
  if (!n) {
    const s = await preberiStanje(dir).catch(() => null);
    n = { ...(s ? nacrtVescin(s, naloga, tip, orodja) : { uporabljene: [], kandidat: "", krak: "" as const }), uporabljenoAB: false, sprejeta: "", uporabljeno: new Set<string>(), generacija: generacijaIzkusenj(dir) };
    // brez registra (klic modela pred predKorakom) nacrt ni dokoncen - ne zapomni si ga; predKorakom ga sestavi z registrom
    // (nacrt je zato enak ne glede na vrstni red klicev; slepi pregled 65 krog 3 #6)
    if (!orodja) return n;
    nacrtiNalog.set(kljuc, n);
    // naloga brez konca (izbrisana sredi teka) ne sme rasti v nedogled: najstarejsi nacrt gre ven
    if (nacrtiNalog.size > 1000) nacrtiNalog.delete(nacrtiNalog.keys().next().value!);
  }
  return n;
}
/** Vescina je bila RES uporabljena v nalogi (nasvet v kontekstu ali mozgani na prvem mestu). */
export function oznaciUporabo(dir: string | undefined, naloga: string, id: string): void {
  const n = nacrtiNalog.get(kljucNacrta(dir, naloga));
  if (!n) return;
  if (n.uporabljene.some((v) => v.id === id)) n.uporabljeno.add(id);
  if (id === n.kandidat && n.krak === "z") n.uporabljenoAB = true;
  // splosna lekcija (vrsta opozorilo) ne naredi kraka »s«: naloga ostane izhodisce, sicer se iskanje novih vescin ustavi za vse vrste
  else if (!n.sprejeta && n.uporabljene.some((v) => v.id === id && v.stanje === "sprejeta" && v.tip !== TIP_SPLOSNO)) n.sprejeta = id;
}
/** Kandidat in krak za zapis: »z« samo, ce je bil kandidat res uporabljen; »s« samo, ce je bila sprejeta vescina res uporabljena. */
function kandidatZaZapis(n: NacrtNaloge | undefined): { kandidat: string; krak: Krak } {
  if (!n) return { kandidat: "", krak: "" };
  if (n.krak === "brez") return { kandidat: n.kandidat, krak: "brez" };
  if (n.krak === "z" && n.uporabljenoAB) return { kandidat: n.kandidat, krak: "z" };
  return n.sprejeta ? { kandidat: n.sprejeta, krak: "s" } : { kandidat: "", krak: "" };
}

/**
 * Za nalogo: sprejete vescine tipa veljajo vedno; en kandidat v preizkusu (najmanjsi id) dobi krak iz id naloge. Isti izid za isto
 * nalogo ob vsakem klicu (tudi po ponovnem zagonu), zato zapis izkusnje ve, katera vescina je veljala.
 */
export function nacrtVescin(s: Stanje, naloga: string, tip: string, orodja?: OrodjaZaUcenje): NacrtVescin {
  if (!s.vklopljen) return { uporabljene: [], kandidat: "", krak: "" };
  const t = normirajTip(tip);
  // splosne lekcije (vrsta opozorilo, TIP_SPLOSNO) veljajo za vse vrste nalog, razen ce sprejeta vescina vrste ze nosi isto kodo
  const svoje = s.vescine.filter((v) => v.tip === t && !v.izklop);
  const kodeVrste = new Set(svoje.filter((v) => v.stanje === "sprejeta").map((v) => v.opozorilo));
  const zive = [...svoje, ...s.vescine.filter((v) => v.vrsta === "opozorilo" && v.tip === TIP_SPLOSNO && !v.izklop && !kodeVrste.has(v.opozorilo))];
  // NALOGA-65: sprejeta vescina s poskusom razlicice dobi krak iz id naloge; v kraku »nova« velja vsebina poskusa
  const kraki: Record<string, "stara" | "nova"> = {};
  const sprejete = zive.filter((v) => v.stanje === "sprejeta").map((v) => {
    // poskus iz datoteke velja samo, ce prestane preverbo z zdajsnjim registrom (brez registra ni poskusa)
    if (!v.poskus || s.kalibracija === false || !orodja || preveriRazlicico(v, v.poskus, orodja, s.vescine)) return v;
    if ((kraki[v.id] = krakRazlicice(naloga, v.id, v.poskus.razlicica)) === "stara") return v;
    const { opozorilo: _o, abRazlicice: _a, ...brez } = v;
    return { ...brez, veriga: [...v.poskus.veriga], ...(v.poskus.opozorilo ? { opozorilo: v.poskus.opozorilo } : {}), razlicica: v.poskus.razlicica };
  });
  const k = Object.keys(kraki).length ? { kraki } : {};
  // Grok pred 0.2.50: kandidat vrste ima edino A/B mesto pred splosno lekcijo (prej je zmagal manjsi id)
  const ab = zive.filter((v) => v.stanje === "preizkus").sort((a, b) => Number(a.tip === TIP_SPLOSNO) - Number(b.tip === TIP_SPLOSNO) || (a.id < b.id ? -1 : 1))[0];
  if (ab) {
    const krak = krakNaloge(naloga, ab.id);
    return { uporabljene: krak === "z" ? [...sprejete, ab] : sprejete, kandidat: ab.id, krak, ...k };
  }
  // sprejeta splosna lekcija tece, a ne naredi kraka »s« (naloga ostane izhodisce)
  const vrste = sprejete.filter((v) => v.tip !== TIP_SPLOSNO);
  return vrste.length ? { uporabljene: sprejete, kandidat: vrste[0]!.id, krak: "s", ...k } : { uporabljene: sprejete, kandidat: "", krak: "", ...k };
}

/**
 * Prednost mozganov za nalogo: sprejeta ali kandidat (krak z) vrste mozgani; lokalni model, ce je sprejet. Kljuci so imena moznosti
 * preurediMozgane (slepi pregled 57 #1: prej »mozgani« namesto »prednost« - vescina mozganov ni delovala). id = vescina za oznaciUporabo.
 */
export async function prednostMozganov(dir: string | undefined, naloga: string, tip: string): Promise<{ prednost?: string; id?: string; model: LokalniModel | null }> {
  const s = await preberiStanje(dir).catch(() => null);
  if (!s?.vklopljen) return { model: null };
  // kandidat v kraku z ima prednost pred sprejeto vescino mozganov (sicer se nikoli ne preizkusi - slepi pregled 57, krog 2 #2)
  const n = await nacrtNaloge(dir, naloga, tip);
  const m = n.uporabljene.find((v) => v.vrsta === "mozgani" && v.id === n.kandidat && n.krak === "z") ?? n.uporabljene.find((v) => v.vrsta === "mozgani");
  return { ...(m?.mozgani ? { prednost: m.mozgani, id: m.id } : {}), model: s.model?.sprejet ? s.model : null };
}

// --- zapis po nalogi in analiza v ozadju ----------------------------------------------------------------------------

/** Jezik naloge iz cilja (koda, ne besedilo): sumniki ali pogoste slovenske besede = sl. */
export function jezikCilja(cilj: string): ZapisIzkusnje["jezik"] {
  // brez »in«, »na«, »da«: so tudi angleske (slepi pregled 57 #10)
  if (/[čšžČŠŽ]|(?<![\p{L}])(je|za|ki|ali|pri|naredi|napisi|poisci|preveri|prosim|datoteko)(?![\p{L}])/iu.test(cilj)) return "sl";
  if (/(?<![\p{L}])(the|and|for|with|please|write|find|make)(?![\p{L}])/iu.test(cilj)) return "en";
  return "drugo";
}

let casovnik: ReturnType<typeof setTimeout> | null = null;
/** Analiza ob nizki obremenitvi: zamik, nato samo ce je povprecna obremenitev pod polovico jeder (sicer kasneje). */
export function nacrtujAnalizo(dir: string | undefined, orodja: OrodjaZaUcenje, zamikMs = 60_000): void {
  if (casovnik) return;
  casovnik = setTimeout(() => {
    casovnik = null;
    if (loadavg()[0]! > Math.max(1, cpus().length) / 2) return nacrtujAnalizo(dir, orodja, zamikMs * 2 > 3_600_000 ? 3_600_000 : zamikMs * 2);
    void analiziraj(dir, orodja).catch(() => undefined);
  }, zamikMs);
  casovnik.unref?.();
}

/** Vhod analize: zapisi, uporabe in lokalni model (bere najvec 5000 zadnjih zapisov - meja pomnilnika). */
async function vhodAnalize(dir: string | undefined, zdaj: number) {
  const { zapisi } = await preberiIzkusnje({ dir, najvec: 5000 });
  const { uporabe } = await preberiUporabe({ dir, najvec: 5000, vir: "orkestrator" }).catch(() => ({ uporabe: [] as UporabaSkila[] }));
  // ucenje modela je sinhrono: najvec NAJVEC_ZA_UCENJE zapisov in 100 epoh (~10 M operacij); pred tem en obrat zanke dogodkov
  await new Promise((r) => setImmediate(r));
  return { zapisi, uporabe, model: naucIinPrimerjaj(zapisi, zdaj) };
}
/** En korak analize kot cista funkcija stanja (skupna analiziraj in predogledAnalize); null = ucenje izklopljeno, nic se ne spremeni. */
function korakAnalize(s: Stanje, v: Awaited<ReturnType<typeof vhodAnalize>>, orodja: OrodjaZaUcenje, zdaj: number): Stanje | null {
  if (!s.vklopljen) return null;
  const vescine = posodobiVescine(s.vescine, v.zapisi, { ...orodja, zdaj });
  // DI4: null = trenutni zapisi (brez zunanjih ustavitev) ne zadoscajo; star model, naucen na izlocenih, ne ostane
  return { ...s, vescine: s.kalibracija === false ? vescine : kalibriraj(vescine, v.uporabe, { ...orodja, zdaj }), model: v.model };
}

/** Ena analiza: A/B odlocitve, novi kandidati, lokalni model. */
export async function analiziraj(dir: string | undefined, orodja: OrodjaZaUcenje, zdaj = Date.now()): Promise<Stanje> {
  if (!(await jeUcenjeIzkusenjVklopljeno(dir))) return preberiStanje(dir);
  const v = await vhodAnalize(dir, zdaj);
  return spremeni(dir, (s) => korakAnalize(s, v, orodja, zdaj));
}

/** Kaj bi analiza spremenila pri eni vescini (nova = je se ni bilo). */
export type SpremembaAnalize = { id: string; tip: string; vrsta: Vescina["vrsta"]; prej: Vescina["stanje"] | null; potem: Vescina["stanje"]; razlicicaPrej: number; razlicicaPotem: number; poskus: boolean; izklop: boolean };
/**
 * Predogled analize (Harness², google-research/harness2 Apache-2.0, --dry-run; samo zamisel): isti korak kot analiziraj, a NIC ne zapise.
 * Lastnik vidi, kaj bi se Lina naucila (novi kandidati, sprejete, zavrnjene, nove razlicice), preden se zgodi.
 */
export async function predogledAnalize(dir: string | undefined, orodja: OrodjaZaUcenje, zdaj = Date.now()): Promise<{ stanje: Stanje; spremembe: SpremembaAnalize[] }> {
  const s = await preberiStanje(dir);
  const n = korakAnalize(s, await vhodAnalize(dir, zdaj), orodja, zdaj) ?? s;
  const prej = new Map(s.vescine.map((v) => [v.id, v]));
  const spremembe = n.vescine.flatMap((v): SpremembaAnalize[] => {
    const p = prej.get(v.id);
    const r = (x: Vescina) => x.razlicica ?? 1;
    if (p && p.stanje === v.stanje && !!p.izklop === !!v.izklop && r(p) === r(v) && !!p.poskus === !!v.poskus && p.poskus?.razlicica === v.poskus?.razlicica) return [];
    return [{ id: v.id, tip: v.tip, vrsta: v.vrsta, prej: p?.stanje ?? null, potem: v.stanje, razlicicaPrej: p ? r(p) : 0, razlicicaPotem: r(v), poskus: !!v.poskus, izklop: !!v.izklop }];
  });
  return { stanje: n, spremembe };
}

export type PodatkiNaloge = { naloga: string; tip: string; cilj: string; stopnja: ZapisIzkusnje["stopnja"]; mozgani: string; veriga: string[]; zetoni: number; cena: number; ms: number; okuzeno: boolean; znanje: boolean; /** NALOGA-65: koliko odlozenih korakov je lastnik zavrnil (popravek) */ zavrnjenih?: number };

/**
 * Ovoj ucenja orkestratorja: pred korakom doda nasvete naucenih vescin (besedilo iz predloge), po nalogi zapise binarno izkusnjo
 * (samo kode in stevila) in nacrtuje analizo. podatki(id) da orkestrator iz stanja naloge (ne iz besedila modela).
 */
export function zVescinami(u: UcenjeVmesnik, o: { dir?: string; orodja: OrodjaZaUcenje; podatki: (naloga: string) => PodatkiNaloge | null }): UcenjeVmesnik {
  return {
    async predKorakom(v) {
      const enote = await u.predKorakom(v);
      if (!v.naloga) return enote;
      const n = await nacrtNaloge(o.dir, v.naloga, v.tip, o.orodja);
      const naloga = v.naloga;
      const dodatne = n.uporabljene.flatMap((x) => {
        const b = besediloVescine(x, o.orodja.register, o.orodja.zahtevaPotrditev);
        if (!b) return [];
        oznaciUporabo(o.dir, naloga, x.id);
        return [{ naslov: `Naucena vescina ${x.id}`, besedilo: b, vir: "izkusnje" }];
      });
      return [...dodatne, ...enote];
    },
    poKoraku: (v) => u.poKoraku(v),
    async poNalogi(i) {
      // slepi pregled 57 #10: napaka osnovnega ucenja ne sme tiho izgubiti binarnega zapisa
      try {
        await u.poNalogi(i);
      } catch {
        /* zapis izkusnje gre naprej */
      }
      const n = nacrtiNalog.get(kljucNacrta(o.dir, i.naloga));
      nacrtiNalog.delete(kljucNacrta(o.dir, i.naloga));
      const s = await preberiStanje(o.dir).catch(() => null);
      const p = o.podatki(i.naloga);
      if (!s?.vklopljen || !p) return;
      const k = kandidatZaZapis(n);
      const ok = await dodajIzkusnjo({
        cas: Date.now(), naloga: /^o-[a-f0-9]{16}$/.test(p.naloga) ? p.naloga : "", tip: normirajTip(p.tip), stopnja: p.stopnja, mozgani: p.mozgani,
        veriga: p.veriga.filter((x) => o.orodja.register.has(x)).slice(0, 8), izid: i.izid, razlog: normirajTip(i.razlog),
        koraki: Math.max(0, Math.floor(i.koraki)), ms: Math.max(0, Math.round(p.ms)), zetoni: Math.max(0, Math.round(p.zetoni)), cena: Math.max(0, Math.min(4, Math.round(p.cena))),
        jezik: jezikCilja(p.cilj), znanje: p.znanje || k.krak === "z" || k.krak === "s" ? 1 : 0, okuzeno: p.okuzeno ? 1 : 0, ...k,
      }, { dir: o.dir, generacija: n?.generacija }).catch(() => false);
      // NALOGA-65: izid vsake RES uporabljene vescine (ime + razlicica, krak poskusa); okuzena naloga ne steje
      // slepi pregled 65 #5: izklopljena kalibracija ne zapisuje uporab
      if (n && n.uporabljeno.size && !p.okuzeno && s.kalibracija !== false) {
        const razlog = i.razlog === "preklic" ? "preklic" : normirajTip(i.razlog);
        await dodajUporabe([...n.uporabljeno].map((id) => {
          const v = n.uporabljene.find((x) => x.id === id)!;
          return {
            cas: Date.now(), vir: "orkestrator" as const, skil: id, razlicica: trenutnaRazlicica(v), naloga: /^o-[a-f0-9]{16}$/.test(p.naloga) ? p.naloga : "", izid: i.izid,
            popravek: (p.zavrnjenih ?? 0) > 0 ? (1 as const) : (0 as const), razveljavitev: i.razlog === "preklic" ? (1 as const) : (0 as const), krak: n.kraki?.[id] ?? "", razlog,
          };
        }), { dir: o.dir, generacija: n.generacija }).catch(() => false);
      }
      if (ok) nacrtujAnalizo(o.dir, o.orodja);
    },
  };
}

// --- lastnik: pregled, stikalo, izklop in izbris ----------------------------------------------------------------------

export type PregledUcenja = {
  vklopljen: boolean; vescine: Vescina[]; model: Omit<LokalniModel, "utezi"> | null; statistike: Statistike; preskocenih: number;
  /** NALOGA-65 */ kalibracija: boolean; predlogiSkilov: PredlogSkilaLastnika[]; vpliv: VplivNaUporabnika; uporab: number;
};

export async function pregledUcenja(dir?: string): Promise<PregledUcenja> {
  const s = await preberiStanje(dir);
  const { zapisi, preskocenih } = await preberiIzkusnje({ dir, najvec: 5000 }).catch(() => ({ zapisi: [] as ZapisIzkusnje[], preskocenih: 0 }));
  const prazno = () => ({ uporabe: [] as UporabaSkila[], preskocenih: 0 });
  const uo = await preberiUporabe({ dir, najvec: 5000, vir: "orkestrator" }).catch(prazno);
  const up = await preberiUporabe({ dir, najvec: 5000, vir: "pogovor" }).catch(prazno);
  const u = { uporabe: [...uo.uporabe, ...up.uporabe], preskocenih: uo.preskocenih + up.preskocenih };
  const { utezi: _u, ...model } = s.model ?? { utezi: [] };
  return {
    vklopljen: s.vklopljen, vescine: s.vescine.filter((v) => v.stanje !== "izbrisana"), model: s.model ? (model as Omit<LokalniModel, "utezi">) : null, statistike: statistike(zapisi), preskocenih: preskocenih + u.preskocenih,
    kalibracija: s.kalibracija !== false, predlogiSkilov: predlogiSkilovLastnika(up.uporabe).slice(0, 20), vpliv: vplivNaUporabnika(zapisi, u.uporabe, s.vescine, Date.now()), uporab: u.uporabe.length,
  };
}

export async function nastaviUcenjeIzkusenj(vklopljen: boolean, dir?: string): Promise<PregledUcenja> {
  await spremeni(dir, (s) => ({ ...s, vklopljen }));
  return pregledUcenja(dir);
}

export async function izklopiVescino(id: string, izklop: boolean, dir?: string): Promise<PregledUcenja> {
  if (!ID.test(id)) throw new Error("Neznana vescina.");
  // NALOGA-65 (c): lastnikov vklop vescine, ki jo je Lina izklopila sama (motnja), velja za naprej - Lina je ne izklopi vec sama
  await spremeni(dir, (s) => ({ ...s, vescine: s.vescine.map((v) => (v.id !== id ? v : izklop ? { ...v, izklop: true as const } : (({ izklop: _i, motnja, ...r }) => (motnja ? { ...r, lastnikVklop: true as const } : r))(v))) }));
  return pregledUcenja(dir);
}

/** NALOGA-65: stikalo samokalibracije (privzeto vklopljeno). Izklop ustavi nove predloge in poskuse; trenutne razlicice ostanejo. */
export async function nastaviKalibracijo(vklop: boolean, dir?: string): Promise<PregledUcenja> {
  await spremeni(dir, (s) => ({ ...s, kalibracija: vklop }));
  return pregledUcenja(dir);
}

/** NALOGA-65: povrnitev vescine na shranjeno razlicico (en ukaz lastnika); preveriRazlicico z zdajsnjim registrom orodij. */
export async function povrniVescino(id: string, razlicica: number, orodja: OrodjaZaUcenje, dir?: string): Promise<PregledUcenja> {
  if (!ID.test(id) || !Number.isInteger(razlicica) || razlicica < 1) throw new Error("Neznana vescina.");
  let napaka: Error | null = null;
  await spremeni(dir, (s) => {
    try {
      return { ...s, vescine: s.vescine.map((v) => (v.id !== id || v.stanje === "izbrisana" ? v : povrniRazlicico(v, razlicica, { ...orodja, zdaj: Date.now() }, s.vescine))) };
    } catch (e) {
      napaka = e as Error;
      return null;
    }
  });
  if (napaka) throw napaka;
  return pregledUcenja(dir);
}

/** Izbris: ostane samo nagrobnik (id, vrsta, tip), da ista analiza vescine ne ustvari znova. */
export async function izbrisiVescino(id: string, dir?: string): Promise<PregledUcenja> {
  if (!ID.test(id)) throw new Error("Neznana vescina.");
  await spremeni(dir, (s) => ({
    ...s,
    vescine: s.vescine.map((v) => (v.id !== id ? v : { id: v.id, vrsta: v.vrsta, tip: v.tip, ...(v.vrsta === "veriga" ? { veriga: v.veriga } : v.vrsta === "mozgani" ? { mozgani: v.mozgani } : { opozorilo: v.opozorilo }), stanje: "izbrisana" as const, odkritje: { n: 0, uspehov: 0, nPrimerjava: 0, uspehovPrimerjava: 0 }, ustvarjena: v.ustvarjena, odlocena: Date.now() })),
  }));
  return pregledUcenja(dir);
}

/**
 * Lastnik izbrise vse izkusnje in uporabe (binarni zapis) in lokalni model; nagrobniki in shranjene razlicice vescin ostanejo.
 * NALOGA-65: poskus razlicice se prekine (njegovi podatki so izbrisani), predlogi samo iz novih uporab.
 */
export async function pozabiVseIzkusnje(dir?: string): Promise<PregledUcenja> {
  // cakajoci odgovor pogovora in tekoce naloge po brisanju ne zapisejo nicesar (generacija brisanja v izkusnje-zapis)
  await pozabiIzkusnje({ dir });
  const zdaj = Date.now();
  // vse vescine: naslednji predlog samo iz novih uporab (stari so izbrisani); poskus se prekine
  await spremeni(dir, (s) => ({ ...s, model: null, vescine: s.vescine.map((v) => (({ poskus: _p, ...r }) => (v.stanje === "izbrisana" ? v : { ...r, kalibriranaOd: zdaj }))(v)) }));
  return pregledUcenja(dir);
}
