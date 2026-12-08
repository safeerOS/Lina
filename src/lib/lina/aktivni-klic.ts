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
