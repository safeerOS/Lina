/**
 * Osebne finance (lastnik 17. 12. 2026: »... pri sposnih financnih izzivih v mojem vsakodnevnem zivljenju«): proracun, rezerva,
 * posojilo, dolgovi, varcevalni cilj. Vse lokalno: proracun je zaseben podatek (<data>/osebne-finance.json, 0600 prek writeJson),
 * izracuni so ciste funkcije brez omrezja. Lina svetuje, odloca lastnik. Komentarji brez sumnikov.
 */
import { requireOwner } from "./auth.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export const DATOTEKA_FINANC = "osebne-finance.json";
export const NAJVEC_ZNESKA = 1e9;
export const NAJVEC_MERE = 100;
/** Znesek v mejah (koncen, 0..1e9) in letna mera v % (0..100). */
const vMejah = (v: number) => Number.isFinite(v) && v >= 0 && v <= NAJVEC_ZNESKA;
const meraVMejah = (v: number) => Number.isFinite(v) && v >= 0 && v <= NAJVEC_MERE;
const NAJVEC_KATEGORIJ = 50;
const NAJVEC_DOLGOV = 20;
const NAJVEC_MESECEV = 1200;

export type Odhodek = { kategorija: string; znesek: number };
export type Proracun = { prihodki: number; odhodki: Odhodek[]; rezerva?: number };
export type Dolg = { ime: string; stanje: number; obrestnaMera: number; minObrok: number };

const znesek = (v: unknown, pozitiven = false) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= NAJVEC_ZNESKA && (!pozitiven || v > 0) ? v : null;
const ime = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 60) : "");

export function preveriProracun(x: unknown): { ok: true; p: Proracun } | { ok: false; razlog: string } {
  const o = (x ?? {}) as Record<string, unknown>;
  const prihodki = znesek(o.prihodki);
  if (prihodki === null) return { ok: false, razlog: "Prihodki morajo biti nenegativno stevilo." };
  if (!Array.isArray(o.odhodki) || o.odhodki.length > NAJVEC_KATEGORIJ) return { ok: false, razlog: `Odhodki so seznam (najvec ${NAJVEC_KATEGORIJ}) {kategorija, znesek}.` };
  const odhodki: Odhodek[] = [];
  for (const e of o.odhodki as unknown[]) {
    const k = ime((e as Record<string, unknown> | null)?.kategorija);
    const z = znesek((e as Record<string, unknown> | null)?.znesek);
    if (!k || z === null) return { ok: false, razlog: "Vsak odhodek ima kategorijo in nenegativen znesek." };
    odhodki.push({ kategorija: k, znesek: z });
  }
  const p: Proracun = { prihodki, odhodki };
  if (o.rezerva !== undefined && o.rezerva !== null) {
    const r = znesek(o.rezerva);
    if (r === null) return { ok: false, razlog: "Rezerva mora biti nenegativno stevilo." };
    p.rezerva = r;
  }
  return { ok: true, p };
}

export async function preberiProracun(root: string): Promise<Proracun | null> {
  const d = await readJsonFile<{ proracun?: unknown }>(root, DATOTEKA_FINANC).catch(() => null);
  const r = d?.proracun ? preveriProracun(d.proracun) : null;
  return r?.ok ? r.p : null;
}

/** Notranje: orodje orkestratorja po lastnikovi potrditvi. */
export async function shraniProracun(root: string, vnos: unknown): Promise<{ ok: true; p: Proracun } | { ok: false; razlog: string }> {
  const r = preveriProracun(vnos);
  if (r.ok) await writeJson(root, DATOTEKA_FINANC, { proracun: r.p });
  return r;
}

export async function preberiProracunLastnik(token: string | null, dir?: string): Promise<Proracun | null> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return preberiProracun(root);
}
export async function shraniProracunLastnik(token: string | null, vnos: unknown, dir?: string) {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return shraniProracun(root, vnos);
}

// --- izracuni (ciste funkcije) ----------------------------------------------------------------------------------------

export function izracunProracuna(p: Proracun) {
  const odhodki = p.odhodki.reduce((s, e) => s + e.znesek, 0);
  const najvecje = [...p.odhodki].sort((a, b) => b.znesek - a.znesek).slice(0, 3)
    .map((e) => ({ ...e, delez: odhodki > 0 ? e.znesek / odhodki : 0 }));
  return { prihodki: p.prihodki, odhodki, prihranek: p.prihodki - odhodki, stopnjaVarcevanja: p.prihodki > 0 ? (p.prihodki - odhodki) / p.prihodki : null, najvecje };
}

/** Meseci odhodkov, ki jih pokrije rezerva; cilj 3-6 mesecev. */
export function izracunRezerve(rezerva: number, mesecniOdhodki: number) {
  if (!vMejah(rezerva)) return { meseci: null, ocena: "neveljavna-rezerva" as const };
  if (!(mesecniOdhodki > 0)) return { meseci: null, ocena: "ni-odhodkov" as const };
  const meseci = rezerva / mesecniOdhodki;
  return { meseci, ocena: meseci < 3 ? ("premalo" as const) : meseci <= 6 ? ("v-cilju" as const) : ("nad-ciljem" as const) };
}

/** Anuitetni obrok: P * i / (1 - (1+i)^-n), i = letna mera / 12; ob meri 0 je obrok P / n. Povzetek amortizacije po letih. */
export function izracunPosojila(glavnica: number, letnaMeraPct: number, meseci: number) {
  if (!(glavnica > 0) || !vMejah(glavnica) || !meraVMejah(letnaMeraPct) || !Number.isInteger(meseci) || meseci < 1 || meseci > NAJVEC_MESECEV) return null;
  const i = letnaMeraPct / 100 / 12;
  const obrok = i === 0 ? glavnica / meseci : (glavnica * i) / (1 - (1 + i) ** -meseci);
  const poLetih: { leto: number; obresti: number; glavnica: number; preostanek: number }[] = [];
  let preostanek = glavnica;
  for (let m = 1; m <= meseci; m++) {
    const o = preostanek * i;
    const g = Math.min(preostanek, obrok - o);
    preostanek = Math.max(0, preostanek - g);
    const leto = Math.ceil(m / 12);
    if (!poLetih[leto - 1]) poLetih.push({ leto, obresti: 0, glavnica: 0, preostanek: 0 });
    const z = poLetih[leto - 1];
    z.obresti += o;
    z.glavnica += g;
    z.preostanek = preostanek;
  }
  return { obrok, skupajPlacano: obrok * meseci, skupajObresti: obrok * meseci - glavnica, poLetih };
}

export function preveriDolgove(x: unknown): Dolg[] | null {
  if (!Array.isArray(x) || !x.length || x.length > NAJVEC_DOLGOV) return null;
  const out: Dolg[] = [];
  for (const e of x as Record<string, unknown>[]) {
    const d = { ime: ime(e?.ime) || `dolg ${out.length + 1}`, stanje: znesek(e?.stanje), obrestnaMera: znesek(e?.obrestnaMera), minObrok: znesek(e?.minObrok) };
    if (d.stanje === null || d.obrestnaMera === null || d.obrestnaMera > NAJVEC_MERE || d.minObrok === null) return null;
    out.push(d as Dolg);
  }
  return out;
}

export type NacrtDolgov = { vrstniRed: string[]; meseci: number | null; obresti: number };

/**
 * Plaz (avalanche: najprej najvisja obrestna mera) ali snezna kepa (snowball: najprej najmanjse stanje). Mesecni proracun je vsota
 * najnizjih obrokov + dodatno; poplacan dolg sprosti svoj obrok za naslednjega. meseci null = proracun ne pokrije obresti (1200 mesecev).
 */
export function nacrtDolgov(dolgovi: readonly Dolg[], dodatno: number, nacin: "plaz" | "kepa"): NacrtDolgov {
  const d = dolgovi.map((x) => ({ ...x }));
  const red = [...d].sort((a, b) => (nacin === "plaz" ? b.obrestnaMera - a.obrestnaMera || a.stanje - b.stanje : a.stanje - b.stanje || b.obrestnaMera - a.obrestnaMera));
  const proracun = d.reduce((s, x) => s + x.minObrok, 0) + Math.max(0, dodatno);
  const vrstniRed: string[] = [];
  let obresti = 0;
  let m = 0;
  while (d.some((x) => x.stanje > 0.005)) {
    if (++m > NAJVEC_MESECEV) return { vrstniRed, meseci: null, obresti };
    for (const x of d) if (x.stanje > 0.005) { const o = (x.stanje * x.obrestnaMera) / 100 / 12; x.stanje += o; obresti += o; }
    let ostane = proracun;
    for (const x of d) if (x.stanje > 0.005) { const p = Math.min(x.minObrok, x.stanje, ostane); x.stanje -= p; ostane -= p; }
    for (const x of red) if (x.stanje > 0.005 && ostane > 0) { const p = Math.min(x.stanje, ostane); x.stanje -= p; ostane -= p; }
    for (const x of red) if (x.stanje <= 0.005 && !vrstniRed.includes(x.ime)) vrstniRed.push(x.ime);
  }
  return { vrstniRed, meseci: m, obresti };
}

/** Meseci od danes do ciljnega datuma (YYYY-MM-DD); vsaj 1. */
export function meseciDo(datum: string, zdaj = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum) || Number.isNaN(Date.parse(datum))) return null;
  const [l, mm] = datum.split("-").map(Number);
  const n = (l - zdaj.getUTCFullYear()) * 12 + (mm - 1 - zdaj.getUTCMonth());
  return n >= 1 && n <= NAJVEC_MESECEV ? n : null;
}

/** Mesecni prihranek za cilj: (FV - PV(1+i)^n) * i / ((1+i)^n - 1), ob i = 0 (FV - PV) / n; nikoli negativen. */
export function izracunCilja(cilj: number, meseci: number, letnaMeraPct: number, zacetno = 0) {
  if (!(cilj > 0) || !vMejah(cilj) || !Number.isInteger(meseci) || meseci < 1 || meseci > NAJVEC_MESECEV || !meraVMejah(letnaMeraPct) || !vMejah(zacetno)) return null;
  const i = letnaMeraPct / 100 / 12;
  const rast = (1 + i) ** meseci;
  const mesecno = i === 0 ? (cilj - zacetno) / meseci : ((cilj - zacetno * rast) * i) / (rast - 1);
  return { mesecno: Math.max(0, mesecno), meseci };
}
