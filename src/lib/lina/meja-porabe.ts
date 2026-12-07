/**
 * NALOGA-85 (lastnik: uporabnik ne sme dobiti nepricakovanega racuna): dnevna meja porabe placljivih modelov.
 * Cista logika (brez diska): kaj se steje, dan po ljubljanskem casu, stopnja (pod / 80 % opozorilo / 100 % vprasanje), povzetek
 * danes in ta mesec. Disk in lastnik: meja-porabe.server.ts.
 * shortcut: meja je v zetonih (vhod + izhod), ne v evrih - cenika modelov v kodi ni (izbira-mozganov.ts oceniModel: red iz imena);
 * ce lastnik zeli mejo v denarju, tabela cen z datumom in virom.
 * Komentarji so brez sumnikov.
 */
import { oceniModel } from "./izbira-mozganov.ts";
import type { BrainProvider } from "./types.ts";

export type NastavitveMejePorabe = { vklop: boolean; dnevnaMejaZetonov: number };

/**
 * Privzeto 1 000 000 zetonov na dan: pogovor z asistentko porabi okoli 5-15 tisoc na sporocilo (vec kot 60 sporocil na dan),
 * ena naloga orkestratorja najvec 400 000 x 3 kroge (PRIVZETI_PRORACUN), zato najvecja naloga pred koncem vprasa.
 */
export const PRIVZETA_DNEVNA_MEJA_ZETONOV = 1_000_000;
export const NAJMANJ_DNEVNA_MEJA = 10_000;
export const NAJVEC_DNEVNA_MEJA = 100_000_000;
// Lastnik 7. 12. 2026: dnevna meja ni samodejno nastavljena; privzeto izklopljena, vklopi jo lastnik sam.
export const PRIVZETA_MEJA_PORABE: NastavitveMejePorabe = { vklop: false, dnevnaMejaZetonov: PRIVZETA_DNEVNA_MEJA_ZETONOV };
const NAJVEC_DNI = 62;
const NAJVEC_DNI_NALAGANJE = 400;
const NAJVEC_ODOBRITEV = 100;
const PONUDNIKI: ReadonlySet<string> = new Set<BrainProvider>(["gemini", "vertex", "openai", "claude", "grok", "openrouter", "omniroute", "nvidia", "custom"]);
const DAN = /^\d{4}-\d{2}-\d{2}$/;
/** Pravi koledarski dan (2026-02-30 ali 9999-99-99 ne). */
function jeDan(v: string): boolean {
  if (!DAN.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function jeObjekt(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
const celo = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

export function normirajMejoPorabe(v: unknown, prej: NastavitveMejePorabe = PRIVZETA_MEJA_PORABE): NastavitveMejePorabe {
  const o = jeObjekt(v) ? v : {};
  const m = o.dnevnaMejaZetonov;
  return {
    vklop: typeof o.vklop === "boolean" ? o.vklop : prej.vklop,
    dnevnaMejaZetonov:
      typeof m === "number" && Number.isFinite(m) ? Math.min(NAJVEC_DNEVNA_MEJA, Math.max(NAJMANJ_DNEVNA_MEJA, Math.floor(m))) : prej.dnevnaMejaZetonov,
  };
}

/**
 * Vnos meje v obrazcu: samo cela stevila - stevke ali skupine po 3 z locilom tisocic (sl ».«, en »,«, presledek). Decimalke, eksponent
 * in vrednosti izven meja vrnejo null (napaka v vmesniku, ne tihi popravek na strezniku).
 */
export function razberiVnosMeje(vnos: string): number | null {
  const v = vnos.trim();
  if (!/^\d+$/.test(v) && !/^\d{1,3}([.,\s\u00a0]\d{3})+$/.test(v)) return null;
  const n = Number(v.replace(/\D/g, ""));
  return Number.isSafeInteger(n) && n >= NAJMANJ_DNEVNA_MEJA && n <= NAJVEC_DNEVNA_MEJA ? n : null;
}

/** Steje se vse razen lokalnih mozganov Line in brezplacnih modelov (en vir: oceniModel cena 0). Lasten strezik se steje (lahko je prehod v oblak). */
export function stejeVMejo(provider: BrainProvider, model: string): boolean {
  return oceniModel(provider, model).cena > 0;
}

/** Dan YYYY-MM-DD po ljubljanskem casu (polnoc za lastnika, ne UTC). */
export function danPorabe(zdaj: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana", year: "numeric", month: "2-digit", day: "2-digit" }).format(zdaj);
}

export type DanPorabe = { zetoni: number; klici: number; poPonudniku: Partial<Record<BrainProvider, number>> };
export type DnevnikPorabe = {
  dnevi: Record<string, DanPorabe>;
  /** »Da, nadaljuj danes«: vsaka odobritev doda eno dnevno mejo, samo za ta dan. */
  odobreno?: { dan: string; krat: number };
  /** Opozorilo 80 % je bilo ze dano za to mejo tega dne (ne ob vsakem sporocilu). */
  opozorjeno?: { dan: string; pri: number };
};

export function prazenDnevnik(): DnevnikPorabe {
  return { dnevi: {} };
}

/** Dnevnik z diska: samo veljavni dnevi, nenegativna cela stevila in znani ponudniki. */
export function normirajDnevnik(v: unknown): DnevnikPorabe {
  const d = prazenDnevnik();
  const o = jeObjekt(v) ? v : {};
  if (jeObjekt(o.dnevi)) {
    for (const [dan, x] of Object.entries(o.dnevi)) {
      if (!jeDan(dan) || !jeObjekt(x)) continue;
      const poPonudniku: DanPorabe["poPonudniku"] = {};
      if (jeObjekt(x.poPonudniku)) for (const [p, n] of Object.entries(x.poPonudniku)) if (PONUDNIKI.has(p)) poPonudniku[p as BrainProvider] = celo(n);
      d.dnevi[dan] = { zetoni: celo(x.zetoni), klici: celo(x.klici), poPonudniku };
    }
  }
  if (jeObjekt(o.odobreno) && typeof o.odobreno.dan === "string" && jeDan(o.odobreno.dan)) {
    d.odobreno = { dan: o.odobreno.dan, krat: Math.min(NAJVEC_ODOBRITEV, celo(o.odobreno.krat)) };
  }
  if (jeObjekt(o.opozorjeno) && typeof o.opozorjeno.dan === "string" && jeDan(o.opozorjeno.dan)) {
    d.opozorjeno = { dan: o.opozorjeno.dan, pri: celo(o.opozorjeno.pri) };
  }
  // ob nalaganju danes ni znan: ohlapna meja (proti napihnjeni datoteki), natancno obrezovanje ob pristevanju
  obrezi(d, undefined, NAJVEC_DNI_NALAGANJE);
  return d;
}

/**
 * Najvec `najvec` dni; najstarejsi odidejo, DANASNJI NIKOLI (slepi pregled 85 #4 in drugi krog #2, #3): podtaknjeni »prihodnji« dnevi
 * ne izrinejo danasnjega, ura v preteklosti (zagon brez NTP) pa ne izbrise pravih dni.
 */
function obrezi(d: DnevnikPorabe, danes?: string, najvec = NAJVEC_DNI): void {
  const dnevi = Object.keys(d.dnevi).filter((k) => k !== danes).sort();
  const prevec = Object.keys(d.dnevi).length - najvec;
  for (const dan of dnevi.slice(0, Math.max(0, prevec))) delete d.dnevi[dan];
}

export function pristejPorabo(d: DnevnikPorabe, dan: string, provider: BrainProvider, zetoni: number): void {
  const x = (d.dnevi[dan] ??= { zetoni: 0, klici: 0, poPonudniku: {} });
  const n = celo(zetoni);
  x.zetoni += n;
  x.klici += 1;
  x.poPonudniku[provider] = (x.poPonudniku[provider] ?? 0) + n;
  obrezi(d, dan);
}

export function mejaDanes(n: NastavitveMejePorabe, d: DnevnikPorabe, dan: string): number {
  return n.dnevnaMejaZetonov * (1 + (d.odobreno?.dan === dan ? d.odobreno.krat : 0));
}

export type StopnjaMeje = "izklopljeno" | "pod" | "opozorilo" | "dosezena";

export function stopnjaMeje(n: NastavitveMejePorabe, d: DnevnikPorabe, dan: string): StopnjaMeje {
  if (!n.vklop) return "izklopljeno";
  const z = d.dnevi[dan]?.zetoni ?? 0;
  const meja = mejaDanes(n, d, dan);
  if (z >= meja) return "dosezena";
  // 80 % brez decimalk (z / meja >= 0.8 bi pri velikih stevilih zaokrozil)
  return z * 5 >= meja * 4 ? "opozorilo" : "pod";
}

export type PovzetekPorabe = NastavitveMejePorabe & {
  /** Stanja na disku ni bilo mogoce prebrati: meja velja s stevcem v pomnilniku, nic se ne zapise. */
  samoPomnilnik?: true;
  dan: string;
  danes: DanPorabe;
  mesec: { zetoni: number; klici: number };
  /** Veljavna meja danes (z odobritvami). */
  meja: number;
  odstotek: number;
  stopnja: StopnjaMeje;
};

export function povzetekPorabe(n: NastavitveMejePorabe, d: DnevnikPorabe, zdaj: Date): PovzetekPorabe {
  const dan = danPorabe(zdaj);
  const danes = d.dnevi[dan] ?? { zetoni: 0, klici: 0, poPonudniku: {} };
  const mesec = { zetoni: 0, klici: 0 };
  for (const [k, x] of Object.entries(d.dnevi)) {
    if (k.slice(0, 7) !== dan.slice(0, 7)) continue;
    mesec.zetoni += x.zetoni;
    mesec.klici += x.klici;
  }
  const meja = mejaDanes(n, d, dan);
  return {
    ...n,
    dan,
    danes: { zetoni: danes.zetoni, klici: danes.klici, poPonudniku: { ...danes.poPonudniku } },
    mesec,
    meja,
    odstotek: Math.floor((danes.zetoni * 100) / meja),
    stopnja: stopnjaMeje(n, d, dan),
  };
}
