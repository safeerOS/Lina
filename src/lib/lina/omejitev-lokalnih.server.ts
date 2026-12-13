/**
 * Centralna omejitev hkratnih zahtevkov na lastni (lokalni) strežnik (Basalt), za VSE klice Line: pogovor, orkestrator, projekti.
 * Lastnik 13. 12. 2026: 1 zahtevek = običajno; 2 samo, če meritve kažejo korist; 3 samo ob zadostnih virih. Brez novega večagentskega sistema.
 * - Vrsta je po naslovu strežnika (izvor), FIFO; čakanje ne šteje v rok zahtevka in ga prekine signal klicatelja.
 * - Meja = min(lastnikov strop, odločitev izberiMejo). Brez meritev ali brez znanih virov je meja 1 (varno).
 * - Meritev je približek: znaki odgovora na ms ob dani sočasnosti (ne pravi žetoni); primerjajo se razmerja med stopnjami.
 */
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export type Meritev = { socasnost: number; ms: number; znakov: number };
export type Viri = { vramProstoMb: number | null; ramProstoMb: number | null };

export const NAJMANJ_MERITEV = 5;
/** Poraba na 2 zahtevka se splača šele, če je skupna prepustnost vsaj 30 % višja kot pri 1. */
export const DOBICEK_ZA_2 = 1.3;
export const DOBICEK_ZA_3 = 1.15;
export const VRAM_ZA_2_MB = 2_000;
export const VRAM_ZA_3_MB = 4_000;
export const RAM_ZA_3_MB = 4_000;
const NAJVEC_VRSTA = 100;
const NAJVEC_CAKANJE_MS = 15 * 60_000;
const NAJVEC_MERITEV = 300;
const DATOTEKA = "omejitev-lokalnih.json";

/** Skupna prepustnost pri k hkratnih zahtevkih: k × povprečje (znakov/ms) vzorcev s to sočasnostjo; null, če je vzorcev premalo. */
export function prepustnost(meritve: readonly Meritev[], k: number): number | null {
  const v = meritve.filter((m) => m.socasnost === k && m.ms > 0 && m.znakov > 0);
  if (v.length < NAJMANJ_MERITEV) return null;
  return k * (v.reduce((s, m) => s + m.znakov / m.ms, 0) / v.length);
}

export function izberiMejo(o: { najvec: number; meritve: readonly Meritev[]; viri: Viri }): 1 | 2 | 3 {
  const najvec = Math.min(3, Math.max(1, Math.floor(o.najvec) || 1));
  const { vramProstoMb: vram, ramProstoMb: ram } = o.viri;
  const p1 = prepustnost(o.meritve, 1);
  const p2 = prepustnost(o.meritve, 2);
  if (najvec < 2 || p1 === null || p2 === null || p2 / p1 < DOBICEK_ZA_2 || vram === null || vram < VRAM_ZA_2_MB) return 1;
  const p3 = prepustnost(o.meritve, 3);
  if (najvec >= 3 && p3 !== null && p3 / p2 >= DOBICEK_ZA_3 && vram >= VRAM_ZA_3_MB && ram !== null && ram >= RAM_ZA_3_MB) return 3;
  return 2;
}

class Omejevalnik {
  dejavnih = 0;
  meja = 1;
  readonly vrsta: Array<{ zazeni: () => void; zavrni: (e: unknown) => void }> = [];
  pumpaj(): void {
    while (this.vrsta.length && this.dejavnih < this.meja) {
      this.dejavnih++;
      this.vrsta.shift()!.zazeni();
    }
  }
}

const omejevalniki = new Map<string, Omejevalnik>();
const meritve: Meritev[] = [];
let viriDajalec: (() => Promise<Viri>) | null = null;
let mapaPreizkus: string | null = null;
let prepisMeje: (() => Promise<number> | number) | null = null;
let predpomnilnik: { do: number; najvec: number } | null = null;

/** Vir prostih sredstev (npr. nvidia-smi na strežniku z modelom); brez njega so viri neznani in meja ostane 1. */
export function nastaviDajalcaVirov(f: (() => Promise<Viri>) | null): void {
  viriDajalec = f;
}
export function nastaviMapoZaPreizkus(dir: string | null): void {
  mapaPreizkus = dir;
  predpomnilnik = null;
}
export function nastaviMejoZaPreizkus(f: (() => Promise<number> | number) | null): void {
  prepisMeje = f;
}
export function pozabiMeritveZaPreizkus(): void {
  meritve.length = 0;
  omejevalniki.clear();
  predpomnilnik = null;
}
export function dodajMeritev(m: Meritev): void {
  meritve.push(m);
  if (meritve.length > NAJVEC_MERITEV) meritve.splice(0, meritve.length - NAJVEC_MERITEV);
}

export async function nastaviNajvecSocasnih(n: unknown, dir?: string): Promise<number> {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 3) throw new Error("Dovoljeno je 1, 2 ali 3.");
  await writeJson(resolveDataDir(dir ?? mapaPreizkus ?? undefined), DATOTEKA, { v: 1, najvec: n });
  predpomnilnik = null;
  return n;
}

async function lastnikovStrop(): Promise<number> {
  const zdaj = Date.now();
  if (predpomnilnik && predpomnilnik.do > zdaj) return predpomnilnik.najvec;
  const j = await readJsonFile<{ najvec?: unknown }>(resolveDataDir(mapaPreizkus ?? undefined), DATOTEKA).catch(() => null);
  const najvec = typeof j?.najvec === "number" && Number.isInteger(j.najvec) && j.najvec >= 1 && j.najvec <= 3 ? j.najvec : 1;
  predpomnilnik = { do: zdaj + 5_000, najvec };
  return najvec;
}

async function trenutnaMeja(): Promise<number> {
  if (prepisMeje) return Math.max(1, Math.floor(await prepisMeje()));
  const najvec = await lastnikovStrop();
  if (najvec < 2) return 1;
  const viri = await (viriDajalec ? viriDajalec().catch(() => ({ vramProstoMb: null, ramProstoMb: null })) : Promise.resolve({ vramProstoMb: null, ramProstoMb: null }));
  return izberiMejo({ najvec, meritve, viri });
}

export function stanjeOmejitve(naslov: string): { dejavnih: number; cakajo: number; meja: number } {
  const o = omejevalniki.get(izvor(naslov));
  return { dejavnih: o?.dejavnih ?? 0, cakajo: o?.vrsta.length ?? 0, meja: o?.meja ?? 1 };
}

function izvor(naslov: string): string {
  try {
    return new URL(naslov).origin;
  } catch {
    return naslov;
  }
}

/** Počaka na prosto mesto; vrne sprostitev (idempotentna), ki zabeleži meritev. */
export async function pridobiMesto(naslov: string, signal?: AbortSignal): Promise<(znakov: number) => void> {
  const k = izvor(naslov);
  let o = omejevalniki.get(k);
  if (!o) omejevalniki.set(k, (o = new Omejevalnik()));
  o.meja = await trenutnaMeja();
  if (signal?.aborted) throw signal.reason ?? new Error("Prekinjeno.");
  if (o.vrsta.length >= NAJVEC_VRSTA) throw new Error("Čakalna vrsta lokalnega modela je polna.");
  const omejevalnik = o;
  await new Promise<void>((zazeni, zavrni) => {
    let konec = false;
    const vrstica = {
      zazeni: () => {
        konec = true;
        clearTimeout(rok);
        signal?.removeEventListener("abort", prekini);
        zazeni();
      },
      zavrni,
    };
    const odstrani = (e: unknown) => {
      if (konec) return;
      konec = true;
      clearTimeout(rok);
      signal?.removeEventListener("abort", prekini);
      const i = omejevalnik.vrsta.indexOf(vrstica);
      if (i >= 0) omejevalnik.vrsta.splice(i, 1);
      zavrni(e);
    };
    const prekini = () => odstrani(signal?.reason ?? new Error("Prekinjeno."));
    const rok = setTimeout(() => odstrani(new Error("Predolgo čakanje na lokalni model.")), NAJVEC_CAKANJE_MS);
    signal?.addEventListener("abort", prekini, { once: true });
    omejevalnik.vrsta.push(vrstica);
    omejevalnik.pumpaj();
  });
  const zacetek = Date.now();
  const socasnost = omejevalnik.dejavnih;
  let sproscen = false;
  return (znakov: number) => {
    if (sproscen) return;
    sproscen = true;
    const ms = Date.now() - zacetek;
    if (znakov > 0 && ms > 0) dodajMeritev({ socasnost, ms, znakov });
    omejevalnik.dejavnih = Math.max(0, omejevalnik.dejavnih - 1);
    omejevalnik.pumpaj();
  };
}

/** Odgovor se vrne enak, mesto pa se sprosti šele, ko je telo prebrano (ali prekinjeno), ne ob prihodu glav. */
export function zavijTelo(r: Response, sprosti: (znakov: number) => void): Response {
  if (!r.body) {
    sprosti(0);
    return r;
  }
  const bralnik = r.body.getReader();
  let n = 0;
  const telo = new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        const { done, value } = await bralnik.read();
        if (done) {
          sprosti(n);
          c.close();
          return;
        }
        n += value.length;
        c.enqueue(value);
      } catch (e) {
        sprosti(n);
        c.error(e);
      }
    },
    cancel(razlog) {
      sprosti(n);
      return bralnik.cancel(razlog);
    },
  });
  return new Response(telo, { status: r.status, statusText: r.statusText, headers: r.headers });
}
