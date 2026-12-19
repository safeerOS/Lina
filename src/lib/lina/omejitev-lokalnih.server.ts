/**
 * Centralna omejitev hkratnih zahtevkov na lasten (lokalni) strežnik (Basalt), za VSE klice Line: pogovor, orodja, orkestrator, projekti.
 * Lastnik 13. 12. 2026: privzeto 1 zahtevek; 2 in 3 sta izključena, dokler lastnik ne potrdi meritev; potem 2 samo ob izmerjeni koristi in
 * 3 samo ob zadostnih, SVEŽIH virih. Brez meritve VRAM ali ob napaki/zastarelosti meja nikoli ne naraste.
 * - Vrsta je po naslovu strežnika (izvor), FIFO; čakanje ne šteje v rok zahtevka in ga prekine signal klicatelja.
 * - Mesto se vedno sprosti: konec telesa, napaka, preklic ali varovalni rok (zadržano telo).
 * - Meritve se trajno beležijo (JSONL v podatkovni mapi, 0600) in preživijo ponovni zagon.
 * - Prepustnost: žetoni (usage.completion_tokens) na ms, če jih strežnik javi, sicer znaki/4; primerjajo se razmerja med stopnjami (približek).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { execFile } from "node:child_process";
import { appendFile, chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";

export type Meritev = { socasnost: number; ms: number; znakov: number };
/** cas = Date.now() ob meritvi; brez njega ali ob starosti nad NAJVEC_STAROST_VIROV_MS so viri neznani. */
export type Viri = { vramProstoMb: number | null; ramProstoMb: number | null; vramSkupajMb?: number | null; cas?: number };
export type Izid = "ok" | "napaka" | "preklic";
export type ZapisMeritve = {
  cas: string;
  model: string | null;
  izvajalnik: string;
  socasnost: number;
  vramProstoMb: number | null;
  vramSkupajMb: number | null;
  zetoni: number | null;
  znakov: number;
  hitrostZetonovNaS: number | null;
  prviBajtMs: number | null;
  trajanjeMs: number;
  izid: Izid;
  koda: number | null;
  opis?: string;
};

export const NAJMANJ_MERITEV = 5;
export const DOBICEK_ZA_2 = 1.3;
export const DOBICEK_ZA_3 = 1.15;
export const VRAM_ZA_2_MB = 2_000;
export const VRAM_ZA_3_MB = 4_000;
export const RAM_ZA_3_MB = 4_000;
export const NAJVEC_STAROST_VIROV_MS = 15_000;
const NAJVEC_VRSTA = 100;
const NAJVEC_CAKANJE_MS = 15 * 60_000;
const NAJVEC_MERITEV = 300;
const NAJVEC_ZAPIS_BAJTOV = 1024 * 1024;
const VELIKOST_ZA_STISKANJE = 512 * 1024;
const DATOTEKA = "omejitev-lokalnih.json";
const DATOTEKA_MERITEV = "omejitev-meritve.jsonl";
let rokDrzanjaMs = 10 * 60_000;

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

/** Izhod `nvidia-smi --query-gpu=memory.free,memory.total --format=csv,noheader,nounits`: pri več GPU konservativno najmanjši prosti. */
export function razberiNvidiaSmi(izpis: string): { vramProstoMb: number; vramSkupajMb: number } | null {
  const vrstice = izpis.split("\n").map((v) => v.trim()).filter(Boolean);
  if (!vrstice.length || vrstice.length > 16) return null;
  let naj: { vramProstoMb: number; vramSkupajMb: number } | null = null;
  for (const v of vrstice) {
    const m = /^(\d{1,7})\s*,\s*(\d{1,7})$/.exec(v);
    if (!m) return null;
    const prosto = Number(m[1]);
    const skupaj = Number(m[2]);
    if (!(skupaj > 0) || prosto > skupaj) return null;
    if (!naj || prosto < naj.vramProstoMb) naj = { vramProstoMb: prosto, vramSkupajMb: skupaj };
  }
  return naj;
}

/**
 * Privzeti vir: gonilnik sam (nvidia-smi) pove dejansko prosti VRAM ob tem trenutku, vključno z vsemi procesi (ne razlika celote in porabe
 * enega procesa). Deluje samo, če Lina teče na računalniku z GPU; drugače izpade (neznano → meja 1).
 */
export function nvidiaSmiDajalec(izvedi: (ukaz: string, args: string[]) => Promise<string> = zazeniNvidiaSmi): () => Promise<Viri> {
  return async () => {
    const izpis = await izvedi("nvidia-smi", ["--query-gpu=memory.free,memory.total", "--format=csv,noheader,nounits"]);
    const g = razberiNvidiaSmi(izpis);
    if (!g) throw new Error("nvidia-smi: neveljaven izpis");
    return { ...g, ramProstoMb: Math.floor(os.freemem() / (1024 * 1024)), cas: Date.now() };
  };
}
function zazeniNvidiaSmi(ukaz: string, args: string[]): Promise<string> {
  return new Promise((res, rej) => execFile(ukaz, args, { timeout: 3000, maxBuffer: 64 * 1024, shell: false }, (e, out) => (e ? rej(e) : res(String(out)))));
}

class Omejevalnik {
  dejavnih = 0;
  meja = 1;
  readonly vrsta: Array<{ zazeni: () => void; zavrni: (e: unknown) => void; klic?: boolean }> = [];
  pumpaj(): void {
    while (this.vrsta.length && this.dejavnih < this.meja) {
      this.dejavnih++;
      this.vrsta.shift()!.zazeni();
    }
  }
}

const omejevalniki = new Map<string, Omejevalnik>();
let zapisi: ZapisMeritve[] = [];
let nalozenoZa: string | null = null;
let veriga: Promise<void> = Promise.resolve();
const cakajoci = new Set<Promise<void>>();
let dajalecViri: (() => Promise<Viri>) | null = nvidiaSmiDajalec();
let mapaPreizkus: string | null = null;
let prepisMeje: (() => Promise<number> | number) | null = null;
let predpomnilnik: { do: number; strop: number } | null = null;
let zadnjiViri: { do: number; viri: Viri } | null = null;

/** Vir prostih sredstev; null = brez vira (viri neznani, meja 1). */
export function nastaviDajalcaVirov(f: (() => Promise<Viri>) | null): void {
  dajalecViri = f;
  zadnjiViri = null;
}
export function nastaviMapoZaPreizkus(dir: string | null): void {
  mapaPreizkus = dir;
  predpomnilnik = null;
  nalozenoZa = null;
  nalaganje = null;
  zapisi = [];
}
export function nastaviMejoZaPreizkus(f: (() => Promise<number> | number) | null): void {
  prepisMeje = f;
}
export function nastaviRokDrzanjaZaPreizkus(ms: number): void {
  rokDrzanjaMs = ms;
}
/** Kot ponovni zagon Line: pomnilnik se pozabi, datoteka ostane. */
export function pozabiPomnilnik(): void {
  zapisi = [];
  nalozenoZa = null;
  nalaganje = null;
  omejevalniki.clear();
  predpomnilnik = null;
  zadnjiViri = null;
}
export async function pocakajZapis(): Promise<void> {
  while (cakajoci.size) await Promise.all([...cakajoci]);
  await veriga;
}
/** Meritve iz pomnilnika; po ponovnem zagonu se najprej preberejo iz datoteke. */
export async function meritveIzDatoteke(): Promise<readonly ZapisMeritve[]> {
  await nalozi();
  return zapisi;
}

const mapa = () => resolveDataDir(mapaPreizkus ?? undefined);

function jeZapis(v: unknown): v is ZapisMeritve {
  if (!v || typeof v !== "object") return false;
  const z = v as Record<string, unknown>;
  const st = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  const stN = (x: unknown) => x === null || st(x);
  return typeof z.cas === "string" && (z.model === null || typeof z.model === "string") && typeof z.izvajalnik === "string" && st(z.socasnost) &&
    stN(z.vramProstoMb) && stN(z.vramSkupajMb) && stN(z.zetoni) && st(z.znakov) && stN(z.hitrostZetonovNaS) && stN(z.prviBajtMs) &&
    st(z.trajanjeMs) && (z.izid === "ok" || z.izid === "napaka" || z.izid === "preklic") && stN(z.koda);
}

let nalaganje: { dir: string; p: Promise<void> } | null = null;
/** Prvo branje datoteke je skupno vsem hkratnim klicem (sicer drugo branje povozi zapis, ki ga je med tem dodal prvi). */
function nalozi(dir: string = mapa()): Promise<void> {
  if (nalozenoZa === dir) return Promise.resolve();
  if (nalaganje?.dir === dir) return nalaganje.p;
  const p = preberiDatoteko(dir).finally(() => { if (nalaganje?.p === p) nalaganje = null; });
  nalaganje = { dir, p };
  return p;
}
async function preberiDatoteko(dir: string): Promise<void> {
  const nalozeno: ZapisMeritve[] = [];
  const besedilo = await readFile(path.join(dir, DATOTEKA_MERITEV), "utf8").catch(() => "");
  for (const v of besedilo.split("\n")) {
    if (!v.trim()) continue;
    try {
      const j: unknown = JSON.parse(v);
      if (jeZapis(j)) nalozeno.push(j);
    } catch { /* pokvarjena vrstica (prekinjen zapis) se preskoči */ }
  }
  zapisi = nalozeno.slice(-NAJVEC_MERITEV);
  nalozenoZa = dir;
}

function dodajZapis(z: ZapisMeritve, dir: string): Promise<void> {
  if (nalozenoZa === dir) {
    zapisi.push(z);
    if (zapisi.length > NAJVEC_MERITEV) zapisi.splice(0, zapisi.length - NAJVEC_MERITEV);
  }
  veriga = veriga.then(async () => {
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const pot = path.join(dir, DATOTEKA_MERITEV);
      await appendFile(pot, JSON.stringify(z) + "\n", { mode: 0o600 });
      await chmod(pot, 0o600).catch(() => undefined);
      if ((await stat(pot)).size > VELIKOST_ZA_STISKANJE) {
        const tmp = `${pot}.${process.pid}.tmp`;
        await writeFile(tmp, zapisi.map((x) => JSON.stringify(x)).join("\n") + "\n", { mode: 0o600 });
        await (await import("./store.server.ts")).zamenjajDatoteko(tmp, pot);
      }
    } catch { /* beleženje meritev ne sme zrušiti klica */ }
  });
  return veriga;
}

/** Nastavitev stropa. 2 in 3 se shranita, a ne veljata, dokler lastnik ne potrdi meritev (potrdiMeritve). */
export async function nastaviNajvecSocasnih(n: unknown, dir?: string): Promise<number> {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 3) throw new Error("Dovoljeno je 1, 2 ali 3.");
  const root = resolveDataDir(dir ?? mapaPreizkus ?? undefined);
  const prej = await readJsonFile<{ meritvePotrjene?: unknown }>(root, DATOTEKA).catch(() => null);
  await writeJson(root, DATOTEKA, { v: 1, najvec: n, meritvePotrjene: prej?.meritvePotrjene === true });
  predpomnilnik = null;
  return n;
}
export async function potrdiMeritve(da: boolean, dir?: string): Promise<void> {
  const root = resolveDataDir(dir ?? mapaPreizkus ?? undefined);
  const prej = await readJsonFile<{ najvec?: unknown }>(root, DATOTEKA).catch(() => null);
  await writeJson(root, DATOTEKA, { v: 1, najvec: typeof prej?.najvec === "number" ? prej.najvec : 1, meritvePotrjene: da === true });
  predpomnilnik = null;
}

/** Veljaven strop: 1, dokler meritve niso potrjene. */
async function veljavniStrop(): Promise<number> {
  const zdaj = Date.now();
  if (predpomnilnik && predpomnilnik.do > zdaj) return predpomnilnik.strop;
  const j = await readJsonFile<{ najvec?: unknown; meritvePotrjene?: unknown }>(mapa(), DATOTEKA).catch(() => null);
  const najvec = typeof j?.najvec === "number" && Number.isInteger(j.najvec) && j.najvec >= 1 && j.najvec <= 3 ? j.najvec : 1;
  const strop = j?.meritvePotrjene === true ? najvec : 1;
  predpomnilnik = { do: zdaj + 5_000, strop };
  return strop;
}

const BREZ_VIROV: Viri = { vramProstoMb: null, ramProstoMb: null, vramSkupajMb: null };

/** Svež vir ali BREZ_VIROV (odpoved, zastaranost, neveljavne vrednosti); rezultat velja 5 s, napaka 2 s (ne zaganjamo orodja ob vsakem klicu). */
async function svezeViri(): Promise<Viri> {
  const zdaj = Date.now();
  if (zadnjiViri && zadnjiViri.do > zdaj) return zadnjiViri.viri;
  let viri = BREZ_VIROV;
  let veljavnost = 2_000;
  if (dajalecViri) {
    try {
      const v = await dajalecViri();
      const staro = typeof v.cas !== "number" || zdaj - v.cas > NAJVEC_STAROST_VIROV_MS || v.cas > zdaj + 1000;
      const dobro = (x: number | null) => x === null || (Number.isFinite(x) && x >= 0);
      if (!staro && dobro(v.vramProstoMb) && dobro(v.ramProstoMb)) {
        viri = v;
        veljavnost = 5_000;
      }
    } catch { /* odpoved vira = neznano */ }
  }
  zadnjiViri = { do: zdaj + veljavnost, viri };
  return viri;
}

async function trenutnaMeja(): Promise<number> {
  if (prepisMeje) return Math.max(1, Math.floor(await prepisMeje()));
  const strop = await veljavniStrop();
  if (strop < 2) return 1;
  await nalozi();
  const meritve: Meritev[] = zapisi.filter((z) => z.izid === "ok" && z.trajanjeMs > 0).map((z) => ({ socasnost: z.socasnost, ms: z.trajanjeMs, znakov: z.zetoni ?? z.znakov / 4 }));
  return izberiMejo({ najvec: strop, meritve, viri: await svezeViri() });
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

export type Sprostitev = {
  izid: Izid;
  znakov?: number;
  zetoni?: number | null;
  koda?: number | null;
  prviBajtMs?: number | null;
  opis?: string;
};
export type Mesto = { sprosti: (r: Sprostitev) => void; zacetek: number };

/** Telefonski odziv (spec Hybrid AI: klic ne caka za dolgo nalogo): zahteve lokalnemu modelu znotraj fn gredo v vrsti pred navadne. */
const prednostKlica = new AsyncLocalStorage<true>();
export function vKlicu<T>(fn: () => Promise<T>): Promise<T> {
  return prednostKlica.run(true, fn);
}

/** Počaka na prosto mesto; vrnjena sprostitev je idempotentna in zabeleži meritev (tudi ob napaki in preklicu). */
export async function pridobiMesto(naslov: string, o: { signal?: AbortSignal; model?: string | null } = {}): Promise<Mesto> {
  const k = izvor(naslov);
  let omej = omejevalniki.get(k);
  if (!omej) omejevalniki.set(k, (omej = new Omejevalnik()));
  const omejevalnik = omej;
  omejevalnik.meja = await trenutnaMeja();
  const signal = o.signal;
  if (signal?.aborted) throw signal.reason ?? new Error("Prekinjeno.");
  const klic = prednostKlica.getStore() === true;
  // klic ni zavrnjen zaradi polne vrste dolgih nalog (samo navadne zahteve imajo mejo vrste)
  if (!klic && omejevalnik.vrsta.length >= NAJVEC_VRSTA) throw new Error("Čakalna vrsta lokalnega modela je polna.");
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
      klic,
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
    // klic za ze cakajocimi klici, pred navadnimi zahtevami; tekoce zahteve se ne prekinejo
    const mesto = klic ? omejevalnik.vrsta.findIndex((v) => !v.klic) : -1;
    if (mesto < 0) omejevalnik.vrsta.push(vrstica);
    else omejevalnik.vrsta.splice(mesto, 0, vrstica);
    omejevalnik.pumpaj();
  });
  const zacetek = Date.now();
  const socasnost = omejevalnik.dejavnih;
  const viri = zadnjiViri && zadnjiViri.do > zacetek ? zadnjiViri.viri : BREZ_VIROV;
  let sproscen = false;
  const sprosti = (r: Sprostitev): void => {
    if (sproscen) return;
    sproscen = true;
    clearTimeout(varovalo);
    const trajanjeMs = Math.max(0, Date.now() - zacetek);
    const znakov = r.znakov ?? 0;
    const zetoni = r.zetoni ?? null;
    omejevalnik.dejavnih = Math.max(0, omejevalnik.dejavnih - 1);
    omejevalnik.pumpaj();
    const dir = mapa();
    const delo = nalozi(dir).then(() =>
      dodajZapis({
        cas: new Date(zacetek).toISOString(),
        model: o.model ?? null,
        izvajalnik: k,
        socasnost,
        vramProstoMb: viri.vramProstoMb,
        vramSkupajMb: viri.vramSkupajMb ?? null,
        zetoni,
        znakov,
        hitrostZetonovNaS: zetoni !== null && trajanjeMs > 0 ? Math.round((zetoni / trajanjeMs) * 1000 * 100) / 100 : null,
        prviBajtMs: r.prviBajtMs ?? null,
        trajanjeMs,
        izid: r.izid,
        koda: r.koda ?? null,
        ...(r.opis ? { opis: r.opis.slice(0, 200) } : {}),
      }, dir),
    ).catch(() => undefined);
    cakajoci.add(delo);
    void delo.finally(() => cakajoci.delete(delo));
  };
  // varovalo: zadržano telo (klicatelj ga nikoli ne prebere) ne sme za vedno zasesti mesta
  const varovalo = setTimeout(() => sprosti({ izid: "napaka", opis: "telo ni bilo prebrano v roku" }), rokDrzanjaMs);
  varovalo.unref?.();
  return { sprosti, zacetek };
}

function zetoniIzTelesa(deli: Uint8Array[]): number | null {
  try {
    const j = JSON.parse(Buffer.concat(deli).toString("utf8")) as { usage?: { completion_tokens?: unknown } };
    const n = j?.usage?.completion_tokens;
    return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

/** Odgovor se vrne enak, mesto pa se sprosti šele, ko je telo prebrano (ali prekinjeno), ne ob prihodu glav. */
export function zavijTelo(r: Response, mesto: Mesto): Response {
  const koncno = (izid: Izid, znakov: number, deli: Uint8Array[], prvi: number | null) =>
    mesto.sprosti({
      izid: izid === "ok" && !r.ok ? "napaka" : izid,
      znakov,
      zetoni: izid === "ok" ? zetoniIzTelesa(deli) : null,
      koda: r.status,
      prviBajtMs: prvi,
    });
  if (!r.body) {
    koncno("ok", 0, [], null);
    return r;
  }
  const bralnik = r.body.getReader();
  let n = 0;
  let prvi: number | null = null;
  const deli: Uint8Array[] = [];
  let shranjeno = 0;
  const telo = new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        const { done, value } = await bralnik.read();
        if (done) {
          koncno("ok", n, shranjeno <= NAJVEC_ZAPIS_BAJTOV ? deli : [], prvi);
          c.close();
          return;
        }
        if (prvi === null) prvi = Date.now() - mesto.zacetek;
        n += value.length;
        if (shranjeno <= NAJVEC_ZAPIS_BAJTOV) {
          deli.push(value);
          shranjeno += value.length;
        }
        c.enqueue(value);
      } catch (e) {
        const preklic = e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
        mesto.sprosti({ izid: preklic ? "preklic" : "napaka", znakov: n, koda: r.status, prviBajtMs: prvi, opis: e instanceof Error ? e.message : "napaka" });
        c.error(e);
      }
    },
    cancel(razlog) {
      mesto.sprosti({ izid: "preklic", znakov: n, koda: r.status, prviBajtMs: prvi });
      return bralnik.cancel(razlog);
    },
  });
  return new Response(telo, { status: r.status, statusText: r.statusText, headers: r.headers });
}
