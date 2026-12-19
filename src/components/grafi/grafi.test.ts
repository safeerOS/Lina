/**
 * Grafi (OpenCharts, samo ogled): adapter (okno, sekunde, limit, osvezevanje >= 60 s, brez trgovanja), prenesena pogojna preverjanja
 * trznih podatkov iz OpenCharts conformance.ts (node:test namesto vitest), streznik (samo shranjene pozicije, samo dovoljeni viri,
 * lastnik) in grep: nobena datoteka pod src/components/grafi ne omenja trgovalnih ali omreznih poti. Brez omrezja in pravega HOME.
 */
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OKOLJE = mkdtempSync(path.join(tmpdir(), "lina-grafi-env-"));
process.env.HOME = OKOLJE;
process.env.XDG_RUNTIME_DIR = OKOLJE;
process.env.LINA_DATA = path.join(OKOLJE, "lina");

const { mkdtemp } = await import("node:fs/promises");
const a = await import("./adapter.ts");
const g = await import("../../lib/lina/grafi.server.ts");
const n = await import("../../lib/lina/nalozbe.server.ts");
const kt = await import("../../lib/lina/kripto-trg.server.ts");
beforeEach(() => kt.pocistiPredpomnilnikCG());

const DAN = 86_400;
const svece = (k: number, zacetek = 1_767_225_600): import("./adapter.ts").Sveca[] =>
  Array.from({ length: k }, (_, i) => ({ time: zacetek + i * DAN, open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 100 }));

function casovnik() {
  const zagnani: { f: () => void; ms: number; h: number }[] = [];
  const ustavljeni: number[] = [];
  let st = 0;
  return {
    zagnani,
    ustavljeni,
    c: { nastavi: (f: () => void, ms: number) => (zagnani.push({ f, ms, h: ++st }), st), pocisti: (h: unknown) => void ustavljeni.push(h as number) },
  };
}
const adapter = (sv = svece(200), c = casovnik().c, intervalMs?: number) => {
  const klici: string[] = [];
  const ad = a.ustvariAdapterGrafov({
    naloziSimbole: async () => [{ id: "delnica:AAPL", ime: "AAPL", vrsta: "delnica" }],
    naloziSvece: async (id) => (klici.push(id), { svece: sv, okvir: "1d" }),
    casovnik: c,
    ...(intervalMs === undefined ? {} : { intervalMs }),
  });
  return { ad, klici };
};

// --- prenesena conformance (trzni podatki) ---

test("conformance: vsaj en simbol, sveče najstarejša prva, končne cene, high >= low, sekunde", async () => {
  const { ad } = adapter();
  const s = await ad.marketData.getSymbols();
  assert.ok(s.length > 0 && typeof s[0]!.id === "string");
  const c = await ad.marketData.getCandles({ symbol: s[0]!.id, timeframe: "1d", limit: 50 });
  assert.ok(c.length > 0);
  for (const x of c) {
    assert.ok([x.time, x.open, x.high, x.low, x.close].every(Number.isFinite) && x.high >= x.low);
    assert.ok(x.time < 1e11, "sekunde, ne milisekunde");
  }
  assert.deepEqual(c.map((x) => x.time), [...c.map((x) => x.time)].sort((p, q) => p - q));
});

test("conformance: limit, okno toMs (izključno), fromMs (vključno), pred najstarejšo prazno", async () => {
  const { ad } = adapter();
  const sym = "delnica:AAPL";
  assert.ok((await ad.marketData.getCandles({ symbol: sym, timeframe: "1d", limit: 5 })).length <= 5);
  const zadnjih = await ad.marketData.getCandles({ symbol: sym, timeframe: "1d", limit: 100 });
  assert.equal(zadnjih.length, 100);
  assert.equal(zadnjih.at(-1)!.time, svece(200).at(-1)!.time, "limit vzame najnovejše");
  const meja = zadnjih[50]!.time;
  const okno = await ad.marketData.getCandles({ symbol: sym, timeframe: "1d", toMs: meja * 1000 });
  assert.ok(okno.length > 0 && okno.every((x) => x.time < meja));
  const od = await ad.marketData.getCandles({ symbol: sym, timeframe: "1d", fromMs: meja * 1000 });
  assert.equal(od[0]!.time, meja);
  assert.deepEqual(await ad.marketData.getCandles({ symbol: sym, timeframe: "1d", toMs: svece(1)[0]!.time * 1000 }), [], "listanje nazaj se konča");
});

test("conformance: subscribe vrne odjavo; po odjavi ni več dogodkov", async () => {
  const t = casovnik();
  const { ad } = adapter(svece(3), t.c);
  let prejeto = 0;
  const odjava = ad.marketData.subscribe(() => prejeto++);
  assert.equal(typeof odjava, "function");
  ad.marketData.setSymbolInterest(["delnica:AAPL"]);
  const krog = t.zagnani.at(-1)!;
  krog.f();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(prejeto, 1);
  odjava();
  assert.ok(t.ustavljeni.includes(krog.h), "osvezevanje ustavljeno");
  krog.f();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(prejeto, 1);
});

// --- adapter ---

test("osvezevanje: nikoli hitreje kot 60 s, samo izbrani simbol, dogodek je zadnja sveča v ms", async () => {
  const t = casovnik();
  const { ad, klici } = adapter(svece(3), t.c, 1000);
  const dogodki: import("./adapter.ts").DogodekSvece[] = [];
  ad.marketData.subscribe((d) => dogodki.push(d));
  assert.equal(t.zagnani.length, 0, "brez zanimanja ni osvezevanja");
  ad.marketData.setSymbolInterest(["delnica:AAPL", "kripto:bitcoin"]);
  assert.equal(t.zagnani.length, 1);
  assert.ok(t.zagnani[0]!.ms >= 60_000 && a.NAJKRAJSI_INTERVAL_MS === 60_000);
  t.zagnani[0]!.f();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(klici, ["delnica:AAPL"]);
  assert.equal(dogodki[0]!.timestamp, svece(3).at(-1)!.time * 1000);
  assert.equal(dogodki[0]!.type, "candle");
});

test("adapter nima trgovanja: samo marketData, zamrznjen, brez poti za naročila", () => {
  const { ad } = adapter();
  assert.deepEqual(Object.keys(ad), ["marketData"]);
  assert.ok(Object.isFrozen(ad));
  assert.equal((ad as Record<string, unknown>).trading, undefined);
  assert.deepEqual(Object.keys(ad.marketData).sort(), ["getCandles", "getSymbols", "setSymbolInterest", "subscribe"]);
});

// --- grep: nobena datoteka pod src/components/grafi ---

const KOREN = path.dirname(fileURLToPath(import.meta.url));
const vse = (d: string): string[] => readdirSync(d).flatMap((x) => (statSync(path.join(d, x)).isDirectory() ? vse(path.join(d, x)) : [path.join(d, x)]));
const PREPOVEDANO = /hyperliquid|viem|wallet|signTypedData|tradingview\.com\/external-embedding|placeOrder|OrderTicket|\bfetch\b|WebSocket|EventSource|XMLHttpRequest|sendBeacon|window\.open|<script|<iframe|dangerouslySetInnerHTML|\beval\(|new Function/i;
// licenčni datoteki (dobesedno ime) smeta vsebovati spletne naslove licenc; prepovedane besede veljajo tudi zanju
const LICENCNE = new Set(["LICENSE", "NOTICE"]);

test("grep: brez trgovanja, denarnic, vdelanih skript in omreznih ponorov pod src/components/grafi", () => {
  const datoteke = vse(KOREN).filter((f) => f !== fileURLToPath(import.meta.url));
  assert.ok(datoteke.length >= 9, String(datoteke.length));
  for (const f of datoteke) {
    const s = readFileSync(f, "utf8");
    assert.ok(!PREPOVEDANO.test(s), `${path.relative(KOREN, f)}: ${PREPOVEDANO.exec(s)?.[0]}`);
    if (!LICENCNE.has(path.basename(f))) assert.ok(!/https?:\/\//.test(s), `${path.relative(KOREN, f)} vsebuje spletni naslov`);
  }
  for (const f of datoteke.filter((x) => x.includes(`${path.sep}opencharts${path.sep}lib${path.sep}`))) {
    assert.ok(readFileSync(f, "utf8").startsWith("// Vir: dylanpersonguy/OpenCharts @0deff15, MIT"), f);
  }
  assert.ok(readFileSync(path.join(KOREN, "opencharts", "NOTICE"), "utf8").includes("attributionLogo"));
  assert.ok(!/attributionLogo\s*:/.test(readFileSync(path.join(KOREN, "grafi.tsx"), "utf8")), "logotip TradingView ostane privzeto vklopljen");
});

// --- streznik ---

type Odziv = { status?: number; body?: string };
function lazniFetch(poti: Record<string, Odziv>) {
  const klici: string[] = [];
  const fe = (async (u: string | URL) => {
    klici.push(String(u));
    const o = poti[String(u)];
    return o ? new Response(o.body ?? "", { status: o.status ?? 200 }) : new Response("ni", { status: 404 });
  }) as typeof fetch;
  return { f: fe, klici };
}
const mapa = () => mkdtemp(path.join(OKOLJE, "root-"));
const Y = (s: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=1y&interval=1d`;

test("streznik: samo shranjene pozicije (tuj simbol ne gre na splet), Yahoo OHLC v sekundah, CoinGecko ms -> s, 4h", async () => {
  const root = await mapa();
  const { f: fe, klici } = lazniFetch({
    [Y("AAPL")]: { body: JSON.stringify({ chart: { error: null, result: [{ meta: { currency: "USD" }, timestamp: [2 * DAN + 50, DAN + 10, 3 * DAN, 2 * DAN + 70], indicators: { quote: [{ open: [2, 1, null, 2], high: [3, 2, 4, 3], low: [1, 0.5, 2, 1], close: [2.5, 1.5, 3, 2.7], volume: [10, null, 5, 11] }] } }] } }) },
    "https://api.coingecko.com/api/v3/coins/bitcoin/ohlc?vs_currency=eur&days=30": { body: JSON.stringify([[2_000_000, 1, 2, 0.5, 1.5], [1_000_000, 1, 2, 0.5, 1.5], ["x"], [3_000_000, 5, 4, 1, 2]]) },
  });
  await assert.rejects(g.sveceGrafa(root, "AAPL", "delnica", { fetch: fe }), /shranjene/);
  assert.equal(klici.length, 0);
  await n.dodajPozicijo(root, { simbol: "AAPL", kolicina: 1 });
  await n.dodajPozicijo(root, { simbol: "btc", vrsta: "kripto", kolicina: 1 });
  const y = await g.sveceGrafa(root, "aapl", "delnica", { fetch: fe });
  assert.deepEqual(y.svece.map((s) => s.time), [DAN, 2 * DAN], "urejeno, zacetek dneva, null vrstica izpuscena");
  assert.equal(y.svece[1]!.close, 2.7, "isti dan = ena svec, zadnja zmaga");
  assert.equal(y.svece[0]!.volume, 0);
  assert.equal(y.okvir, "1d");
  assert.equal(y.valuta, "USD");
  const c = await g.sveceGrafa(root, "bitcoin", "kripto", { fetch: fe });
  assert.deepEqual(c.svece.map((s) => s.time), [1000, 2000], "neveljavna (high < open) in smeti izpusceni");
  assert.equal(c.okvir, "4h");
  assert.ok(klici.every((u) => ["query1.finance.yahoo.com", "api.coingecko.com"].includes(new URL(u).hostname)));
  assert.deepEqual((await g.simboliGrafov(root)).map((s) => s.id), ["delnica:AAPL", "kripto:bitcoin"]);
});

test("streznik: brez seje lastnika zavrnjeno", async () => {
  const root = await mapa();
  await assert.rejects(g.simboliGrafovLastnik(null, root));
  await assert.rejects(g.sveceGrafaLastnik("ponarejen", "AAPL", "delnica", root));
});
