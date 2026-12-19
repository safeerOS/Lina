/**
 * Sveče za pogled »Grafi« (OpenCharts/Lightweight Charts v brskalniku): samo za lastnikove shranjene pozicije, zato streznik ni
 * posrednik za poljuben simbol. Delnice in kovine: Yahoo (dnevne sveče, 1 leto). Kripto: CoinGecko OHLC 30 dni (vir vrne 4-urne
 * sveče; Lina jih ne preračunava in ne izmišljuje). Cas sveče v sekundah, najstarejša prva. Brez trgovanja, borze ali denarnice.
 */
import { requireOwner } from "./auth.server.ts";
import { varenGet } from "./knjige.server.ts";
import { cgJson, type CgOdv } from "./kripto-trg.server.ts";
import { GLAVE_YAHOO, GOSTITELJ_YAHOO, NAJVEC_BAJTOV_TECAJA, ROK_TECAJA_MS, naslovTecaja, preberiPozicije, preveriPozicijo, type Pozicija } from "./nalozbe.server.ts";
import { resolveDataDir } from "./store.server.ts";

export type SvecaGrafa = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type SveceGrafa = { svece: SvecaGrafa[]; okvir: "1d" | "4h"; valuta?: string };
export type SimbolGrafa = { id: string; ime: string; vrsta: Pozicija["vrsta"] };

const DAN = 86_400;
const st = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Veljavna sveča: vse cene pozitivne, high >= max(open, close, low), low <= min(open, close). */
const veljavna = (s: SvecaGrafa) =>
  [s.open, s.high, s.low, s.close].every((v) => st(v) && v > 0) && s.high >= Math.max(s.open, s.close, s.low) && s.low <= Math.min(s.open, s.close) && st(s.time) && s.time > 0;

function uredi(svece: SvecaGrafa[]): SvecaGrafa[] {
  const m = new Map<number, SvecaGrafa>();
  for (const s of svece) if (veljavna(s)) m.set(s.time, s);
  return [...m.values()].sort((a, b) => a.time - b.time);
}

/** Yahoo chart v8 -> OHLCV (nepopravljene cene; null vrstice izpusti). */
export function razcleniYahooSvece(podatek: unknown): { svece: SvecaGrafa[]; valuta?: string } {
  const chart = (podatek as { chart?: { result?: unknown; error?: unknown } } | null)?.chart;
  const r = Array.isArray(chart?.result) ? (chart.result[0] as Record<string, unknown> | undefined) : undefined;
  if (!r || (chart?.error !== null && chart?.error !== undefined)) return { svece: [] };
  const ts = Array.isArray(r.timestamp) ? (r.timestamp as unknown[]) : [];
  const q = (r.indicators as { quote?: Record<string, unknown>[] } | undefined)?.quote?.[0] ?? {};
  const sez = (k: string) => (Array.isArray(q[k]) ? (q[k] as unknown[]) : []);
  const [o, h, l, c, v] = ["open", "high", "low", "close", "volume"].map(sez);
  const svece: SvecaGrafa[] = [];
  for (let i = 0; i < ts.length; i++) {
    const vol = v[i];
    const t = ts[i] as number;
    // dnevne svece: zacetek dneva UTC (tekoca svec ima lahko cas zadnjega posla; enak dan = ista svec, zadnja zmaga)
    svece.push({ time: st(t) ? t - (t % DAN) : NaN, open: o[i] as number, high: h[i] as number, low: l[i] as number, close: c[i] as number, volume: st(vol) && vol >= 0 ? vol : 0 });
  }
  const cur = (r.meta as { currency?: unknown } | undefined)?.currency;
  return { svece: uredi(svece), ...(typeof cur === "string" && /^[A-Za-z]{3}$/.test(cur) ? { valuta: cur } : {}) };
}

/** CoinGecko /coins/{id}/ohlc: [[ms, o, h, l, c], ...] -> sekunde, volumen 0 (vir ga tu ne da). */
export function razcleniCgSvece(podatek: unknown): SvecaGrafa[] {
  if (!Array.isArray(podatek)) return [];
  const svece: SvecaGrafa[] = [];
  for (const x of podatek) {
    if (!Array.isArray(x) || x.length < 5 || !x.slice(0, 5).every(st)) continue;
    svece.push({ time: Math.floor((x[0] as number) / 1000), open: x[1], high: x[2], low: x[3], close: x[4], volume: 0 });
  }
  return uredi(svece);
}

/** Pozicija iz vnosa, samo ce je shranjena (sicer null: graf za tuj simbol ne gre na splet). */
async function shranjena(root: string, simbol: unknown, vrsta: unknown): Promise<Pozicija | null> {
  const r = preveriPozicijo({ simbol, vrsta, kolicina: 1 });
  if (!r.ok) return null;
  return (await preberiPozicije(root)).find((p) => p.simbol === r.p.simbol && p.vrsta === r.p.vrsta) ?? null;
}

export async function simboliGrafov(root: string): Promise<SimbolGrafa[]> {
  return (await preberiPozicije(root)).map((p) => ({ id: `${p.vrsta}:${p.simbol}`, ime: p.simbol, vrsta: p.vrsta }));
}

export async function sveceGrafa(root: string, simbol: unknown, vrsta: unknown, odv: CgOdv = {}): Promise<SveceGrafa> {
  const p = await shranjena(root, simbol, vrsta);
  if (!p) throw new Error("Graf je samo za shranjene pozicije.");
  if (p.vrsta === "kripto") return { svece: razcleniCgSvece(await cgJson(`coins/${encodeURIComponent(p.simbol)}/ohlc?vs_currency=eur&days=30`, odv)), okvir: "4h", valuta: "EUR" };
  const besedilo = await varenGet(naslovTecaja(p), NAJVEC_BAJTOV_TECAJA, odv, GOSTITELJ_YAHOO, ROK_TECAJA_MS, GLAVE_YAHOO);
  let json: unknown = null;
  try {
    json = JSON.parse(besedilo);
  } catch {
    /* smeti -> brez sveč */
  }
  return { ...razcleniYahooSvece(json), okvir: "1d" };
}

export async function simboliGrafovLastnik(token: string | null, dir?: string): Promise<SimbolGrafa[]> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return simboliGrafov(root);
}

export async function sveceGrafaLastnik(token: string | null, simbol: unknown, vrsta: unknown, dir?: string): Promise<SveceGrafa> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return sveceGrafa(root, simbol, vrsta);
}
