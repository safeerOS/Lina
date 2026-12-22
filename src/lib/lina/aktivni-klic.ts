/**
 * Stanje »klic tece« brez uvozov poti klica: bereta ga tudi pot telefona in uskladitev kljucev (racuna Google med klicem ni
 * dovoljeno menjati), ki modula voice.server.ts ne smeta uvoziti (kanal-claude.test.ts 4.4 T1-S2).
 */
import type { AktivniKlic } from "./zasedenost.ts";

// N-7: en vir stanja za vse instance modula (Vite/SSR lahko naloži modul dvakrat: pot Twilio in pot telefona); kot stanje() v glas-telefon.server.ts
const KLJUC_AKTIVNIH = Symbol.for("lina.voice.aktivniKlici");
/** Aktivni klic Line po podatkovni mapi (en klic naenkrat, lastnik 11. 11. 2026). */
export const aktivniKlici: Map<string, NonNullable<AktivniKlic>> = ((globalThis as { [KLJUC_AKTIVNIH]?: Map<string, NonNullable<AktivniKlic>> })[KLJUC_AKTIVNIH] ??= new Map());

/** Ali pri tej podatkovni mapi zdaj tece klic (racuna med klicem ni dovoljeno menjati). */
export function klicTece(root: string): boolean {
  return aktivniKlici.has(root);
}

/**
 * U1: klic, ki prek <Dial> zvoni pri lastniku ali tece z njim. Linije Line ne zaseda (drugi klic ni zavrnjen kot »zasedeno«), po koncu pa ga
 * Twilio vrne strezniku: posodobitev pocaka do konca zveze. Ce se konec izgubi, znak ugasne po 4 urah (takrat zvezo prekine tudi Twilio).
 */
const zvonjenja: Map<string, Map<string, number>> = ((globalThis as { [k: symbol]: Map<string, Map<string, number>> | undefined })[Symbol.for("lina.voice.zvonjenja")] ??= new Map());
const NAJDALJSI_DIAL_MS = 4 * 3600_000;
export function oznaciZvonjenje(root: string, sid: string): void {
  const klici = zvonjenja.get(root) ?? new Map<string, number>();
  zvonjenja.set(root, klici.set(sid, Date.now() + NAJDALJSI_DIAL_MS));
}
/** Konec zveze; cezMs: Twilio je koncal klicani krak in bo klic se vrnil strezniku. */
export function koncajZvonjenje(root: string, sid: string, cezMs = 0): void {
  const klici = zvonjenja.get(root);
  if (cezMs && klici?.has(sid)) klici.set(sid, Date.now() + cezMs);
  else if (!cezMs) klici?.delete(sid);
}
export function zvoneciKlici(root: string): string[] {
  const klici = zvonjenja.get(root) ?? new Map<string, number>();
  for (const [sid, rok] of klici) if (Date.now() >= rok) klici.delete(sid);
  return [...klici.keys()];
}

/** U1: glasovni pogovor v oknu Line (zunaj linije klicev). Vmesnik utripa, dokler mikrofon ali govor dela; brez utripa po tem casu ne steje. */
const IZTEK_GLASU_MS = 45_000;
const glasovni: Map<string, number> = ((globalThis as { [k: symbol]: Map<string, number> | undefined })[Symbol.for("lina.glasovniPogovori")] ??= new Map());
export function oznaciGlasovniPogovor(root: string): void {
  glasovni.set(root, Date.now());
}
export const glasovniPogovorTece = (root: string): boolean => Date.now() - (glasovni.get(root) ?? 0) < IZTEK_GLASU_MS;

/** U1: prenosi gradenj z GitHuba, ki tecejo (kljuc »koren NUL id«; pise gradnje-github.server.ts, bere posodobitev). */
export const prenosiGradenj: Set<string> = ((globalThis as { [k: symbol]: Set<string> | undefined })[Symbol.for("lina.gradnje.prenosi")] ??= new Set());
