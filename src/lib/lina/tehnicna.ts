/**
 * Tehnicni kazalniki (lastnik 17. 12. 2026: »vse moznosti ... tradingview«): TradingView nima javnega podatkovnega vmesnika in pogoji
 * prepovedujejo strganje, zato Lina kazalnike izracuna SAMA iz ze nalozenih cen (ciste funkcije, brez omrezja). Komentarji brez sumnikov.
 * Konvencije: EMA zacne s SMA prvih n vrednosti; RSI in ATR po Wilderju (prvo povprecje enostavno, nato (prej*(n-1)+novo)/n);
 * Bollinger s populacijskim odklonom (deljenje z n), kot v izvirniku.
 */

export type Sveca = { h: number; l: number; c: number };

/** Drsece povprecje; null, dokler ni n vrednosti. */
export function sma(x: readonly number[], n: number): (number | null)[] {
  let vsota = 0;
  return x.map((v, i) => {
    vsota += v - (i >= n ? x[i - n] : 0);
    return i >= n - 1 ? vsota / n : null;
  });
}

/** Eksponentno povprecje (k = 2 / (n + 1)), zacetek s SMA prvih n. */
export function ema(x: readonly number[], n: number): (number | null)[] {
  const k = 2 / (n + 1);
  const out: (number | null)[] = [];
  let prej: number | null = null;
  for (let i = 0; i < x.length; i++) {
    if (i < n - 1) out.push(null);
    else if (prej === null) out.push((prej = x.slice(0, n).reduce((a, b) => a + b, 0) / n));
    else out.push((prej = x[i] * k + prej * (1 - k)));
  }
  return out;
}

/** RSI po Wilderju; 100, ko ni izgub. */
export function rsi(x: readonly number[], n = 14): (number | null)[] {
  const out: (number | null)[] = x.map(() => null);
  if (x.length <= n) return out;
  let dobitek = 0, izguba = 0;
  for (let i = 1; i <= n; i++) {
    const d = x[i] - x[i - 1];
    dobitek += Math.max(0, d);
    izguba += Math.max(0, -d);
  }
  dobitek /= n;
  izguba /= n;
  const vrednost = () => (izguba === 0 ? 100 : 100 - 100 / (1 + dobitek / izguba));
  out[n] = vrednost();
  for (let i = n + 1; i < x.length; i++) {
    const d = x[i] - x[i - 1];
    dobitek = (dobitek * (n - 1) + Math.max(0, d)) / n;
    izguba = (izguba * (n - 1) + Math.max(0, -d)) / n;
    out[i] = vrednost();
  }
  return out;
}

/** MACD = EMA(hitra) - EMA(pocasna); signal = EMA(signal) crte MACD; histogram = MACD - signal. */
export function macd(x: readonly number[], hitra = 12, pocasna = 26, signal = 9) {
  const a = ema(x, hitra);
  const b = ema(x, pocasna);
  const crta = x.map((_, i) => (a[i] !== null && b[i] !== null ? (a[i] as number) - (b[i] as number) : null));
  const zacetek = crta.findIndex((v) => v !== null);
  const sig: (number | null)[] = x.map(() => null);
  if (zacetek >= 0) ema(crta.slice(zacetek) as number[], signal).forEach((v, i) => (sig[zacetek + i] = v));
  return crta.map((m, i) => ({ macd: m, signal: sig[i], histogram: m !== null && sig[i] !== null ? m - (sig[i] as number) : null }));
}

/** Bollingerjevi pasovi (sredina SMA, +-k populacijskih odklonov) za zadnjo tocko; null ob premalo podatkih. */
export function bollinger(x: readonly number[], n = 20, k = 2): { sredina: number; zgornji: number; spodnji: number } | null {
  if (x.length < n) return null;
  const okno = x.slice(-n);
  const m = okno.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(okno.reduce((a, b) => a + (b - m) ** 2, 0) / n);
  return { sredina: m, zgornji: m + k * sd, spodnji: m - k * sd };
}

/** ATR po Wilderju iz sveč (prava razpon: max(h-l, |h-c_prej|, |l-c_prej|)); zadnja vrednost ali null. */
export function atr(s: readonly Sveca[], n = 14): number | null {
  if (s.length <= n) return null;
  const tr = s.slice(1).map((x, i) => Math.max(x.h - x.l, Math.abs(x.h - s[i].c), Math.abs(x.l - s[i].c)));
  let a = tr.slice(0, n).reduce((p, q) => p + q, 0) / n;
  for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  return a;
}

/**
 * Podpora in odpor iz nihajnih vrhov/dolin zadnjih `zadnjih` tock: vrh = najvecja vrednost v oknu +-k. Podpora je najblizja dolina pod
 * zadnjo ceno, odpor najblizji vrh nad njo (null, ce ga ni).
 */
export function podporaOdpor(x: readonly number[], k = 3, zadnjih = 120): { podpora: number | null; odpor: number | null } {
  const y = x.slice(-zadnjih);
  const zadnja = y[y.length - 1];
  let podpora: number | null = null;
  let odpor: number | null = null;
  for (let i = k; i < y.length - k; i++) {
    const okno = y.slice(i - k, i + k + 1);
    if (y[i] === Math.max(...okno) && y[i] > zadnja && (odpor === null || y[i] < odpor)) odpor = y[i];
    if (y[i] === Math.min(...okno) && y[i] < zadnja && (podpora === null || y[i] > podpora)) podpora = y[i];
  }
  return { podpora, odpor };
}

const zadnji = <T>(x: readonly (T | null)[]): T | null => (x.length ? x[x.length - 1] : null);
const s2 = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(2));

/** Povzetek kazalnikov za zadnjo tocko (besedilo, sl). */
export function povzetekTehnicne(cene: readonly number[], svece?: readonly Sveca[]): string {
  if (cene.length < 30) return "Premalo podatkov za tehnicno analizo (vsaj 30 dni).";
  const c = cene[cene.length - 1];
  const s50 = zadnji(sma(cene, 50));
  const s200 = zadnji(sma(cene, 200));
  const r = zadnji(rsi(cene, 14));
  const m = zadnji(macd(cene));
  const b = bollinger(cene);
  const a = svece ? atr(svece, 14) : null;
  const po = podporaOdpor(cene);
  const trend = s50 === null ? "trend: premalo podatkov za SMA50"
    : s200 !== null ? (c > s50 && s50 > s200 ? "trend: navzgor (cena > SMA50 > SMA200)" : c < s50 && s50 < s200 ? "trend: navzdol (cena < SMA50 < SMA200)" : "trend: mesan")
    : c > s50 ? "trend: nad SMA50" : "trend: pod SMA50";
  const d = [
    `Zadnja cena ${s2(c)}; ${trend}.`,
    `SMA50 ${s50 === null ? "-" : s2(s50)}, SMA200 ${s200 === null ? "-" : s2(s200)}, EMA20 ${s2(zadnji(ema(cene, 20)) as number)}.`,
    r === null ? "RSI(14): -" : `RSI(14) ${r.toFixed(1)}${r > 70 ? " (prekupljeno)" : r < 30 ? " (preprodano)" : ""}.`,
    m?.macd != null && m.signal != null && m.histogram != null ? `MACD(12,26,9) ${m.macd.toFixed(3)}, signal ${m.signal.toFixed(3)}, histogram ${m.histogram.toFixed(3)} (${m.histogram > 0 ? "zagon navzgor" : "zagon navzdol"}).` : "MACD: premalo podatkov.",
    b ? `Bollinger(20,2): ${s2(b.spodnji)} - ${s2(b.sredina)} - ${s2(b.zgornji)}.` : "Bollinger: premalo podatkov.",
    a === null ? "ATR(14): ni podatkov o dnevnem razponu." : `ATR(14) ${s2(a)}.`,
    `Podpora ${po.podpora === null ? "-" : s2(po.podpora)}, odpor ${po.odpor === null ? "-" : s2(po.odpor)} (nihajne tocke zadnjih 120 dni).`,
  ];
  return d.join("\n");
}
