/**
 * Adapter podatkov za grafe (oblika po pogodbi OpenCharts `MarketDataSource`, vir: dylanpersonguy/OpenCharts @0deff15, MIT).
 * Samo branje: tip nima clana za trgovanje (narocila, pozicije pri posredniku, racuni) in ga ne sme dobiti; Lina nikoli ne kupuje,
 * ne prodaja in se ne povezuje s posrednikom, borzo ali denarnico. Brez uvoza knjiznice grafov, da ga preizkusi node:test.
 */

export type Sveca = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type Simbol = { id: string; ime: string; vrsta: string };
export type ZahtevaSvec = { symbol: string; timeframe: string; limit?: number; fromMs?: number; toMs?: number };
export type DogodekSvece = { type: "candle"; symbol: string; timeframe: string; timestamp: number } & Omit<Sveca, "time">;
export type Odjava = () => void;

export interface IzvorGrafov {
  getSymbols(): Promise<Simbol[]>;
  getCandles(zahteva: ZahtevaSvec): Promise<Sveca[]>;
  subscribe(handler: (d: DogodekSvece) => void): Odjava;
  setSymbolInterest(simboli: string[]): void;
}

/** Celoten adapter: samo marketData (brez trading). */
export type AdapterGrafov = { readonly marketData: IzvorGrafov };

/** Najkrajsi razmik osvezevanja: viri brez kljuca (Yahoo, CoinGecko) imajo ozke omejitve. */
export const NAJKRAJSI_INTERVAL_MS = 60_000;

export type MoznostiAdapterja = {
  naloziSimbole: () => Promise<Simbol[]>;
  naloziSvece: (id: string) => Promise<{ svece: Sveca[]; okvir: string }>;
  intervalMs?: number;
  casovnik?: { nastavi: (f: () => void, ms: number) => unknown; pocisti: (h: unknown) => void };
};

/** Okno, ki ga graf zahteva pri listanju nazaj: fromMs vkljucno, toMs izkljucno, zadnjih `limit`, najstarejsa prva. */
export function izreziOkno(svece: readonly Sveca[], z: Pick<ZahtevaSvec, "limit" | "fromMs" | "toMs">): Sveca[] {
  let x = svece.filter((s) => (z.fromMs === undefined || s.time * 1000 >= z.fromMs) && (z.toMs === undefined || s.time * 1000 < z.toMs));
  if (z.limit !== undefined && z.limit >= 0) x = x.slice(Math.max(0, x.length - Math.floor(z.limit)));
  return x;
}

export function ustvariAdapterGrafov(o: MoznostiAdapterja): AdapterGrafov {
  const interval = Math.max(NAJKRAJSI_INTERVAL_MS, o.intervalMs ?? NAJKRAJSI_INTERVAL_MS);
  const cas = o.casovnik ?? { nastavi: (f, ms) => setInterval(f, ms), pocisti: (h) => clearInterval(h as ReturnType<typeof setInterval>) };
  const poslusalci = new Set<(d: DogodekSvece) => void>();
  let zanimanje: string | null = null;
  let ura: unknown = null;

  const osvezi = async () => {
    const id = zanimanje;
    if (!id || poslusalci.size === 0) return;
    try {
      const { svece, okvir } = await o.naloziSvece(id);
      const z = svece.at(-1);
      if (!z || id !== zanimanje) return;
      const { time, ...ohlc } = z;
      for (const h of [...poslusalci]) h({ type: "candle", symbol: id, timeframe: okvir, timestamp: time * 1000, ...ohlc });
    } catch {
      /* vir trenutno ni dosegljiv: naslednji krog poskusi znova, brez zanke ponovitev */
    }
  };
  const ustavi = () => {
    if (ura !== null) cas.pocisti(ura);
    ura = null;
  };
  const zazeni = () => {
    if (ura === null && poslusalci.size > 0 && zanimanje) ura = cas.nastavi(() => void osvezi(), interval);
  };

  const marketData: IzvorGrafov = {
    getSymbols: () => o.naloziSimbole(),
    async getCandles(z) {
      const { svece } = await o.naloziSvece(z.symbol);
      return izreziOkno(svece, z);
    },
    subscribe(handler) {
      poslusalci.add(handler);
      zazeni();
      return () => {
        poslusalci.delete(handler);
        if (poslusalci.size === 0) ustavi();
      };
    },
    // osvezuje samo izbrani simbol (prvi), da ne porablja omejitev vira za vse pozicije
    setSymbolInterest(simboli) {
      zanimanje = simboli[0] ?? null;
      ustavi();
      zazeni();
    },
  };
  return Object.freeze({ marketData });
}
