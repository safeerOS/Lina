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
 */
import { cpus, loadavg } from "node:os";
import type { UcenjeVmesnik } from "./orkestrator-ucenje.ts";
import { besediloVescine, krakNaloge, posodobiVescine, statistike, type Statistike, type Vescina } from "./izkusnje-analiza.ts";
import { naucIinPrimerjaj, type LokalniModel, DIM } from "./izkusnje-model.ts";
import { dodajIzkusnjo, preberiIzkusnje, pozabiIzkusnje, type Krak, type ZapisIzkusnje } from "./izkusnje-zapis.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const NASTAVITVE_UCENJA_IZKUSENJ = "ucenje-izkusenj.json";

/** Enako kot normirajTip v orkestrator-ucenje.ts (preizkus enakosti v naloga-57-brez-omrezja.test.ts); kopija, da graf uvozov
 * ucenja ostane majhen (orkestrator-ucenje dinamicno nalaga modul ucenje-lh). */
export function normirajTip(tip: unknown): string {
  const t = typeof tip === "string" ? tip.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) : "";
  return t || "splosno";
}
type Stanje = { vklopljen: boolean; vescine: Vescina[]; model: LokalniModel | null };

const ID = /^k-[a-f0-9]{12}$/;
const TIP = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ORODJE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const MOZGANI = /^[a-z0-9-]{2,24}\|[A-Za-z0-9._:/@-]{1,100}$/;
const nn = (x: unknown, najvec = 1e9) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= najvec;
const kon = (x: unknown) => typeof x === "number" && Number.isFinite(x);

function veljavnaVescina(x: unknown): Vescina | null {
  if (!x || typeof x !== "object") return null;
  const v = x as Record<string, unknown>;
  if (typeof v.id !== "string" || !ID.test(v.id) || typeof v.tip !== "string" || !TIP.test(v.tip)) return null;
  if (v.vrsta !== "veriga" && v.vrsta !== "mozgani") return null;
  if (!["preizkus", "sprejeta", "zavrnjena", "izbrisana"].includes(v.stanje as string)) return null;
  const d = v.odkritje as Record<string, unknown> | undefined;
  if (!d || !nn(d.n) || !nn(d.uspehov) || !nn(d.nPrimerjava) || !nn(d.uspehovPrimerjava)) return null;
  if (!nn(v.ustvarjena, 1e14) || (v.odlocena !== undefined && !nn(v.odlocena, 1e14))) return null;
  const veriga = v.veriga;
  if (v.vrsta === "veriga" && !(Array.isArray(veriga) && veriga.length >= 1 && veriga.length <= 3 && veriga.every((o) => typeof o === "string" && ORODJE.test(o)))) return null;
  if (v.vrsta === "mozgani" && !(typeof v.mozgani === "string" && MOZGANI.test(v.mozgani))) return null;
  const ab = v.ab as Record<string, unknown> | undefined;
  if (ab !== undefined && !(ab && nn(ab.z) && nn(ab.zUspehov) && nn(ab.brez) && nn(ab.brezUspehov))) return null;
  return {
    id: v.id, vrsta: v.vrsta, tip: v.tip, stanje: v.stanje as Vescina["stanje"], ustvarjena: v.ustvarjena as number,
    odkritje: { n: d.n as number, uspehov: d.uspehov as number, nPrimerjava: d.nPrimerjava as number, uspehovPrimerjava: d.uspehovPrimerjava as number },
    ...(v.vrsta === "veriga" ? { veriga: [...(veriga as string[])] } : { mozgani: v.mozgani as string }),
    ...(ab ? { ab: { z: ab.z as number, zUspehov: ab.zUspehov as number, brez: ab.brez as number, brezUspehov: ab.brezUspehov as number } } : {}),
    ...(v.odlocena !== undefined ? { odlocena: v.odlocena as number } : {}),
    ...(v.izklop === true ? { izklop: true as const } : {}),
  };
}

function veljavenModel(x: unknown): LokalniModel | null {
  if (!x || typeof x !== "object") return null;
  const m = x as Record<string, unknown>;
  if (!Array.isArray(m.utezi) || m.utezi.length !== DIM || !m.utezi.every(kon)) return null;
  if (!nn(m.ucnih) || !nn(m.zadrzanih) || !kon(m.natancnostModela) || !kon(m.natancnostPravil) || typeof m.sprejet !== "boolean" || !nn(m.cas, 1e14)) return null;
  return { utezi: m.utezi as number[], ucnih: m.ucnih as number, zadrzanih: m.zadrzanih as number, natancnostModela: m.natancnostModela as number, natancnostPravil: m.natancnostPravil as number, sprejet: m.sprejet, cas: m.cas as number };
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
  const vescine = (Array.isArray(o.vescine) ? o.vescine : []).map(veljavnaVescina).filter((v): v is Vescina => v !== null);
  return { vklopljen: o.vklopljen !== false, vescine: vescine.filter((v, i) => vescine.findIndex((x) => x.id === v.id) === i).slice(0, 500), model: veljavenModel(o.model) };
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
export type NacrtVescin = { uporabljene: Vescina[]; kandidat: string; krak: Krak };

/**
 * Za nalogo: sprejete vescine tipa veljajo vedno; en kandidat v preizkusu (najmanjsi id) dobi krak iz id naloge. Isti izid za isto
 * nalogo ob vsakem klicu (tudi po ponovnem zagonu), zato zapis izkusnje ve, katera vescina je veljala.
 */
export function nacrtVescin(s: Stanje, naloga: string, tip: string): NacrtVescin {
  if (!s.vklopljen) return { uporabljene: [], kandidat: "", krak: "" };
  const t = normirajTip(tip);
  const zive = s.vescine.filter((v) => v.tip === t && !v.izklop);
  const sprejete = zive.filter((v) => v.stanje === "sprejeta");
  const ab = zive.filter((v) => v.stanje === "preizkus").sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  if (ab) {
    const krak = krakNaloge(naloga, ab.id);
    return { uporabljene: krak === "z" ? [...sprejete, ab] : sprejete, kandidat: ab.id, krak };
  }
  return sprejete.length ? { uporabljene: sprejete, kandidat: sprejete[0]!.id, krak: "s" } : { uporabljene: [], kandidat: "", krak: "" };
}

/** Prednost mozganov za nalogo: sprejeta ali kandidat (krak z) vrste mozgani; lokalni model, ce je sprejet. */
export async function prednostMozganov(dir: string | undefined, naloga: string, tip: string): Promise<{ mozgani?: string; model: LokalniModel | null }> {
  const s = await preberiStanje(dir).catch(() => null);
  if (!s?.vklopljen) return { model: null };
  const m = nacrtVescin(s, naloga, tip).uporabljene.find((v) => v.vrsta === "mozgani");
  return { ...(m?.mozgani ? { mozgani: m.mozgani } : {}), model: s.model?.sprejet ? s.model : null };
}

// --- zapis po nalogi in analiza v ozadju ----------------------------------------------------------------------------

/** Jezik naloge iz cilja (koda, ne besedilo): sumniki ali pogoste slovenske besede = sl. */
export function jezikCilja(cilj: string): ZapisIzkusnje["jezik"] {
  if (/[čšžČŠŽ]|(?<![\p{L}])(in|je|za|na|ki|da|ali|pri|naredi|napisi|poisci)(?![\p{L}])/iu.test(cilj)) return "sl";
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

/** Ena analiza: A/B odlocitve, novi kandidati, lokalni model. Bere najvec 5000 zadnjih zapisov (meja pomnilnika). */
export async function analiziraj(dir: string | undefined, orodja: OrodjaZaUcenje, zdaj = Date.now()): Promise<Stanje> {
  if (!(await jeUcenjeIzkusenjVklopljeno(dir))) return preberiStanje(dir);
  const { zapisi } = await preberiIzkusnje({ dir, najvec: 5000 });
  const model = naucIinPrimerjaj(zapisi, zdaj);
  return spremeni(dir, (s) => (s.vklopljen ? { ...s, vescine: posodobiVescine(s.vescine, zapisi, { ...orodja, zdaj }), model: model ?? s.model } : null));
}

export type PodatkiNaloge = { naloga: string; tip: string; cilj: string; stopnja: ZapisIzkusnje["stopnja"]; mozgani: string; veriga: string[]; zetoni: number; cena: number; ms: number; okuzeno: boolean; znanje: boolean };

/**
 * Ovoj ucenja orkestratorja: pred korakom doda nasvete naucenih vescin (besedilo iz predloge), po nalogi zapise binarno izkusnjo
 * (samo kode in stevila) in nacrtuje analizo. podatki(id) da orkestrator iz stanja naloge (ne iz besedila modela).
 */
export function zVescinami(u: UcenjeVmesnik, o: { dir?: string; orodja: OrodjaZaUcenje; podatki: (naloga: string) => PodatkiNaloge | null }): UcenjeVmesnik {
  return {
    async predKorakom(v) {
      const enote = await u.predKorakom(v);
      if (!v.naloga) return enote;
      const s = await preberiStanje(o.dir).catch(() => null);
      if (!s) return enote;
      const dodatne = nacrtVescin(s, v.naloga, v.tip).uporabljene.flatMap((x) => {
        const b = besediloVescine(x, o.orodja.register);
        return b ? [{ naslov: `Naucena vescina ${x.id}`, besedilo: b, vir: "izkusnje" }] : [];
      });
      return [...dodatne, ...enote];
    },
    poKoraku: (v) => u.poKoraku(v),
    async poNalogi(i) {
      await u.poNalogi(i);
      const s = await preberiStanje(o.dir).catch(() => null);
      const p = o.podatki(i.naloga);
      if (!s?.vklopljen || !p) return;
      const n = nacrtVescin(s, p.naloga, p.tip);
      const ok = await dodajIzkusnjo({
        cas: Date.now(), naloga: /^o-[a-f0-9]{16}$/.test(p.naloga) ? p.naloga : "", tip: normirajTip(p.tip), stopnja: p.stopnja, mozgani: p.mozgani,
        veriga: p.veriga.filter((x) => o.orodja.register.has(x)).slice(0, 8), izid: i.izid, razlog: normirajTip(i.razlog),
        koraki: Math.max(0, Math.floor(i.koraki)), ms: Math.max(0, Math.round(p.ms)), zetoni: Math.max(0, Math.round(p.zetoni)), cena: Math.max(0, Math.min(4, Math.round(p.cena))),
        jezik: jezikCilja(p.cilj), znanje: p.znanje || n.uporabljene.length > 0 ? 1 : 0, okuzeno: p.okuzeno ? 1 : 0, kandidat: n.kandidat, krak: n.krak,
      }, { dir: o.dir }).catch(() => false);
      if (ok) nacrtujAnalizo(o.dir, o.orodja);
    },
  };
}

// --- lastnik: pregled, stikalo, izklop in izbris ----------------------------------------------------------------------

export type PregledUcenja = { vklopljen: boolean; vescine: Vescina[]; model: Omit<LokalniModel, "utezi"> | null; statistike: Statistike; preskocenih: number };

export async function pregledUcenja(dir?: string): Promise<PregledUcenja> {
  const s = await preberiStanje(dir);
  const { zapisi, preskocenih } = await preberiIzkusnje({ dir, najvec: 5000 }).catch(() => ({ zapisi: [] as ZapisIzkusnje[], preskocenih: 0 }));
  const { utezi: _u, ...model } = s.model ?? { utezi: [] };
  return { vklopljen: s.vklopljen, vescine: s.vescine.filter((v) => v.stanje !== "izbrisana"), model: s.model ? (model as Omit<LokalniModel, "utezi">) : null, statistike: statistike(zapisi), preskocenih };
}

export async function nastaviUcenjeIzkusenj(vklopljen: boolean, dir?: string): Promise<PregledUcenja> {
  await spremeni(dir, (s) => ({ ...s, vklopljen }));
  return pregledUcenja(dir);
}

export async function izklopiVescino(id: string, izklop: boolean, dir?: string): Promise<PregledUcenja> {
  if (!ID.test(id)) throw new Error("Neznana vescina.");
  await spremeni(dir, (s) => ({ ...s, vescine: s.vescine.map((v) => (v.id !== id ? v : izklop ? { ...v, izklop: true as const } : (({ izklop: _i, ...r }) => r)(v))) }));
  return pregledUcenja(dir);
}

/** Izbris: ostane samo nagrobnik (id, vrsta, tip), da ista analiza vescine ne ustvari znova. */
export async function izbrisiVescino(id: string, dir?: string): Promise<PregledUcenja> {
  if (!ID.test(id)) throw new Error("Neznana vescina.");
  await spremeni(dir, (s) => ({
    ...s,
    vescine: s.vescine.map((v) => (v.id !== id ? v : { id: v.id, vrsta: v.vrsta, tip: v.tip, ...(v.vrsta === "veriga" ? { veriga: v.veriga } : { mozgani: v.mozgani }), stanje: "izbrisana" as const, odkritje: { n: 0, uspehov: 0, nPrimerjava: 0, uspehovPrimerjava: 0 }, ustvarjena: v.ustvarjena, odlocena: Date.now() })),
  }));
  return pregledUcenja(dir);
}

/** Lastnik izbrise vse izkusnje (binarni zapis) in lokalni model; nagrobniki vescin ostanejo. */
export async function pozabiVseIzkusnje(dir?: string): Promise<PregledUcenja> {
  await pozabiIzkusnje({ dir });
  await spremeni(dir, (s) => ({ ...s, model: null }));
  return pregledUcenja(dir);
}
