/**
 * Priponke s telefona na racunalnik (E0f b, lastnik 12. 12. 2026: »poslji nalogo, da prebere ta pdf«): naloga za racunalnik je bila
 * samo besedilo (4000 znakov), datoteka se ni prenesla. Tu je SHRANJEVANJE prejete datoteke v mapo prejetih; podpis in sprejem telesa
 * je v asistent-streznik.server.ts (vzorec fotografije kontrole tiska). Samo PDF, TXT, MD (vsebina se preveri); ime iz zahteve nikoli
 * ne postane pot (samo varno ime znotraj mape); datoteka dobi 0600, mapa 0700.
 */
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

export const MAPA_PREJETIH_DATOTEK = "prejete-datoteke";
export const NAJVEC_BAJTOV_DATOTEKE = 20 * 1024 * 1024;
export const NAJVEC_PREJETIH_DATOTEK = 50;
const PRIPONE = ["pdf", "txt", "md", "zip"] as const;
/** Zip projekta s telefona (lastnik 12. 12. 2026): do 50 MiB, ostali tipi do NAJVEC_BAJTOV_DATOTEKE. */
export const NAJVEC_BAJTOV_ZIP = 50 * 1024 * 1024;
const IME_PREJETE = /^[a-z0-9]{6,12}-[0-9a-f]{6}-/;
export type Razlog = "pripona" | "vsebina" | "prevelika" | "polno" | "prazna";

/** Varno ime: samo osnova poti, znaki [A-Za-z0-9._-], do 80 znakov; pripona mora biti na seznamu; sicer null. */
export function varnoIme(ime: unknown): { ime: string; pripona: (typeof PRIPONE)[number] } | null {
  if (typeof ime !== "string") return null;
  const osnova = ime.split(/[\\/]/).pop() ?? "";
  const pika = osnova.lastIndexOf(".");
  if (pika <= 0) return null;
  const pripona = osnova.slice(pika + 1).toLowerCase();
  if (!(PRIPONE as readonly string[]).includes(pripona)) return null;
  const telo = osnova.slice(0, pika).normalize("NFD").replace(/\p{M}+/gu, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "").slice(0, 60) || "datoteka";
  return { ime: `${telo}.${pripona}`, pripona: pripona as (typeof PRIPONE)[number] };
}

function jeBesedilo(b: Buffer): boolean {
  if (b.includes(0)) return false;
  try { new TextDecoder("utf-8", { fatal: true }).decode(b); return true; } catch { return false; }
}

export async function shraniPrejetoDatoteko(root: string, ime: unknown, b: Buffer): Promise<{ ok: true; pot: string; ime: string } | { ok: false; razlog: Razlog }> {
  const v = varnoIme(ime);
  if (!v) return { ok: false, razlog: "pripona" };
  if (b.length === 0) return { ok: false, razlog: "prazna" };
  if (b.length > (v.pripona === "zip" ? NAJVEC_BAJTOV_ZIP : NAJVEC_BAJTOV_DATOTEKE)) return { ok: false, razlog: "prevelika" };
  const jeVsebinaOk = v.pripona === "pdf" ? b.subarray(0, 5).toString("latin1") === "%PDF-" : v.pripona === "zip" ? b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) : jeBesedilo(b);
  if (!jeVsebinaOk) return { ok: false, razlog: "vsebina" };
  const mapa = path.join(root, MAPA_PREJETIH_DATOTEK);
  await mkdir(mapa, { recursive: true, mode: 0o700 });
  // 0.2.44 Z4: polna mapa ne blokira pošiljanja za vedno: najstarejša NAŠA datoteka (ime <cas36>-<6 hex>-<ime>) se odstrani (FIFO); tujih ne brišemo
  const vse = await readdir(mapa);
  if (vse.length >= NAJVEC_PREJETIH_DATOTEK) {
    const nase = vse.filter((i) => IME_PREJETE.test(i)).sort((x, y) => parseInt(x.split("-")[0]!, 36) - parseInt(y.split("-")[0]!, 36) || x.localeCompare(y));
    let odstraniti = vse.length - NAJVEC_PREJETIH_DATOTEK + 1;
    for (const i of nase) {
      if (odstraniti <= 0) break;
      await unlink(path.join(mapa, i)).then(() => { odstraniti--; }).catch(() => undefined);
    }
    if (odstraniti > 0) return { ok: false, razlog: "polno" };
  }
  const koncno = `${Date.now().toString(36)}-${randomBytes(3).toString("hex")}-${v.ime}`;
  const pot = path.join(mapa, koncno);
  await writeFile(pot, b, { flag: "wx", mode: 0o600 });
  return { ok: true, pot, ime: koncno };
}
