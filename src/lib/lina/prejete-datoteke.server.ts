/**
 * Priponke s telefona na racunalnik (E0f b, lastnik 12. 12. 2026: »poslji nalogo, da prebere ta pdf«): naloga za racunalnik je bila
 * samo besedilo (4000 znakov), datoteka se ni prenesla. Tu je SHRANJEVANJE prejete datoteke v mapo prejetih; podpis in sprejem telesa
 * je v asistent-streznik.server.ts (vzorec fotografije kontrole tiska). Samo vrste iz PRIPONE (vsebina se preveri); ime iz zahteve
 * nikoli ne postane pot (samo varno ime znotraj mape); datoteka dobi 0600, mapa 0700.
 * Telefon posilja CSV kot »ime.csv.txt« ter preglednico in dokument kot »ime.xlsx.zip«, »ime.docx.zip«, »ime.odt.zip«, da ju sprejme tudi
 * starejsi racunalnik. Tu dobita pravo koncnico, ker orodji preberi_dokument in izracunaj_tabelo izbereta bralnik po njej.
 */
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

export const MAPA_PREJETIH_DATOTEK = "prejete-datoteke";
export const NAJVEC_BAJTOV_DATOTEKE = 20 * 1024 * 1024;
export const NAJVEC_PREJETIH_DATOTEK = 50;
const PRIPONE = ["pdf", "txt", "md", "zip", "csv", "xlsx", "docx", "odt"] as const;
/** Vnos v korenu, brez katerega ZIP ni dokument te vrste (imena glavnega dela se razlikujejo: word/document2.xml). */
const KORENSKI_VNOS: Partial<Record<(typeof PRIPONE)[number], string>> = { xlsx: "[Content_Types].xml", docx: "[Content_Types].xml", odt: "META-INF/manifest.xml" };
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

/** Osrednji imenik ZIP ima vnos s tocno tem imenom (brez razpakiranja; imena v vgnezdenem arhivu ne stejejo). */
export function imaVnos(b: Buffer, ime: string): boolean {
  const konec = b.lastIndexOf("PK\u0005\u0006", undefined, "latin1");
  if (konec < 0 || konec + 22 > b.length) return false;
  const zacetek = b.readUInt32LE(konec + 16);
  const imenik = b.subarray(zacetek, zacetek + b.readUInt32LE(konec + 12));
  for (let i = imenik.indexOf(ime); i >= 0; i = imenik.indexOf(ime, i + 1))
    if (i >= 46 && imenik.readUInt32LE(i - 46) === 0x02014b50 && imenik.readUInt16LE(i - 18) === ime.length) return true;
  return false;
}

/** »ime.csv.txt« -> csv; »ime.xlsx.zip« -> xlsx samo, ce je vsebina res dokument in je pod mejo dokumenta. */
function pravaVrsta(v: NonNullable<ReturnType<typeof varnoIme>>, b: Buffer): NonNullable<ReturnType<typeof varnoIme>> {
  const n = varnoIme(v.ime.slice(0, -v.pripona.length - 1));
  if (!n) return v;
  if (v.pripona === "txt") return n.pripona === "csv" ? n : v;
  const vnos = KORENSKI_VNOS[n.pripona];
  return vnos && b.length <= NAJVEC_BAJTOV_DATOTEKE && imaVnos(b, vnos) ? n : v;
}

export async function shraniPrejetoDatoteko(root: string, ime: unknown, b: Buffer): Promise<{ ok: true; pot: string; ime: string } | { ok: false; razlog: Razlog }> {
  const poslano = varnoIme(ime);
  if (!poslano) return { ok: false, razlog: "pripona" };
  const v = pravaVrsta(poslano, b);
  if (b.length === 0) return { ok: false, razlog: "prazna" };
  if (b.length > (v.pripona === "zip" ? NAJVEC_BAJTOV_ZIP : NAJVEC_BAJTOV_DATOTEKE)) return { ok: false, razlog: "prevelika" };
  const jeZip = b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const vnos = KORENSKI_VNOS[v.pripona];
  const jeVsebinaOk = v.pripona === "pdf" ? b.subarray(0, 5).toString("latin1") === "%PDF-" : v.pripona === "zip" ? jeZip : vnos ? jeZip && imaVnos(b, vnos) : jeBesedilo(b);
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
