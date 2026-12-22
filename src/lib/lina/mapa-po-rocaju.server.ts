/**
 * Delo v mapi, v katero hkrati pise nekdo drug (N7: program v peskovniku). Vsak klic je ENO ime pod ze odprtim rocajem mape
 * (/proc/self/fd/<fd>/<ime>, kar je openat) in povezavi se nikoli ne sledi. Kdor med delom mapo zamenja s povezavo, zato ne more preusmeriti
 * branja, zapisa ali izbrisa drugam: preverba poti pred uporabo tega ne zagotovi. Samo Linux.
 * Klici so sinhroni (skozi niti bi 20 000 map trajalo minuto); `predah` vmes sprosti streznik. Komentarji brez sumnikov.
 */
import { chmodSync, closeSync, constants, openSync, readdirSync, renameSync, rmdirSync, unlinkSync } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";

const O_MAPA = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
/** Node te zastavice ne izvozi: rocaj brez pravice do branja (za chmod mape, ki jo je program zaprl). */
const O_PATH = 0o10000000;

/** Rocaj mape po poti, na kateri program nima kaj zamenjati (vse nad njo je Linino). Zapre ga klicatelj (closeSync ali vMapi). */
export const odpriMapo = (pot: string): number => openSync(pot, O_MAPA);
export async function vMapi<T>(pot: string, delo: (m: number) => Promise<T> | T): Promise<T> {
  const m = odpriMapo(pot);
  try {
    return await delo(m);
  } finally {
    closeSync(m);
  }
}

/** Ime v mapi rocaja kot pot za fs; imena z locilom ali »..« ni (iz branja mape tako ne pride). */
export function tu(m: number, ime: string | Buffer = ""): string | Buffer {
  const b = Buffer.from(ime);
  if (b.includes(0x2f) || b.includes(0) || b.equals(Buffer.from(".")) || b.equals(Buffer.from(".."))) throw new Error("ime ni eno samo ime");
  const mapa = `/proc/self/fd/${m}/`;
  return typeof ime === "string" ? mapa + ime : Buffer.concat([Buffer.from(mapa), b]); // ime programa ni nujno veljaven UTF-8
}
export const podmapa = (m: number, ime: string | Buffer): number => openSync(tu(m, ime), O_MAPA);

/** Vrednost ali null; za klice, kjer lahko program ime medtem odstrani ali zamenja. */
export function poskusi<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}
/** Vsakih nekaj ms sprosti zanko dogodkov. */
export function predah(): () => Promise<void> {
  let od = performance.now();
  return async () => {
    if (performance.now() - od < 10) return;
    await new Promise((r) => setImmediate(r));
    od = performance.now();
  };
}

/** Rocaj poti znotraj mape (»a/b/c«), vsak del posebej; povezava kjerkoli na njej = napaka. */
export async function odpriVMapi(m: number, rel: string, zastavice: number): Promise<FileHandle> {
  const deli = rel.split("/");
  if (deli.includes("")) throw new Error("pot ni zaporedje imen");
  const zadnje = deli.pop()!;
  let h = m;
  try {
    for (const d of deli) {
      const n = podmapa(h, d);
      if (h !== m) closeSync(h);
      h = n;
    }
    return await open(tu(h, zadnje), zastavice | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } finally {
    if (h !== m) closeSync(h);
  }
}

const uspe = (f: () => void): boolean => poskusi(() => (f(), true)) === true;
/** Podmapa z vsemi pravicami, tudi ce ji jih je program odvzel (je Linina, ker tece z istim uporabnikom). */
function odkleni(m: number, ime: Buffer): number | null {
  const p = poskusi(() => openSync(tu(m, ime), O_PATH | O_MAPA));
  if (p === null) return null;
  try {
    return poskusi(() => (chmodSync(`/proc/self/fd/${p}`, 0o700), openSync(`/proc/self/fd/${p}`, constants.O_RDONLY | constants.O_DIRECTORY)));
  } finally {
    closeSync(p);
  }
}

/** Preimenuje ime iz ene mape rocaja v drugo; mapa brez pravice do pisanja se sicer ne da premakniti. */
export function premakni(iz: number, ime: string | Buffer, v: number, novo: string | Buffer): boolean {
  const f = () => renameSync(tu(iz, ime), tu(v, novo));
  if (uspe(f)) return true;
  const q = odkleni(iz, Buffer.from(ime));
  if (q !== null) closeSync(q);
  return uspe(f);
}

/**
 * Izprazni mapo rocaja; true = prazna je. Globina ni omejena: podmape se dvignejo v vrhnjo mapo, zato je hkrati odprt en sam rocaj vec.
 * `rokMs`: program, ki ustvarja hitreje, kot Lina brise, je ne zadrzi (ostanek pocisti naslednji zagon).
 */
export async function izprazni(m: number, rokMs = 60_000): Promise<boolean> {
  const rok = performance.now() + rokMs, dihaj = predah();
  for (let st = 0; ; ) {
    const imena = readdirSync(tu(m), { encoding: "buffer" });
    if (!imena.length) return true;
    let napredek = false;
    for (const ime of imena) {
      await dihaj();
      if (performance.now() > rok) return false;
      if (uspe(() => unlinkSync(tu(m, ime)))) { // datoteka ali povezava sama, nikoli njen cilj
        napredek = true;
        continue;
      }
      const p = odkleni(m, ime);
      if (p === null) continue;
      try {
        for (const x of readdirSync(tu(p), { encoding: "buffer" })) {
          await dihaj();
          if (uspe(() => unlinkSync(tu(p, x))) || premakni(p, x, m, `.lina-brisi-${process.pid}-${st++}`)) napredek = true;
        }
      } finally {
        closeSync(p);
      }
      if (uspe(() => rmdirSync(tu(m, ime)))) napredek = true;
    }
    if (!napredek) return false;
  }
}

/** Odstrani eno ime iz mape rocaja (datoteko, povezavo ali mapo z vso vsebino); true = imena ni vec. */
export async function odstrani(m: number, ime: string | Buffer, rokMs?: number): Promise<boolean> {
  const b = Buffer.from(ime);
  try {
    unlinkSync(tu(m, b));
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return true;
  }
  const p = odkleni(m, b);
  if (p === null) return false;
  try {
    if (!(await izprazni(p, rokMs))) return false;
  } finally {
    closeSync(p);
  }
  return uspe(() => rmdirSync(tu(m, b)));
}
