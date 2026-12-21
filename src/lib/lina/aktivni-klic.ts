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

/** U1: glasovni pogovor v oknu Line (zunaj linije klicev). Vmesnik utripa, dokler mikrofon ali govor dela; brez utripa po tem casu ne steje. */
const IZTEK_GLASU_MS = 45_000;
const glasovni: Map<string, number> = ((globalThis as { [k: symbol]: Map<string, number> | undefined })[Symbol.for("lina.glasovniPogovori")] ??= new Map());
export function oznaciGlasovniPogovor(root: string): void {
  glasovni.set(root, Date.now());
}
export const glasovniPogovorTece = (root: string): boolean => Date.now() - (glasovni.get(root) ?? 0) < IZTEK_GLASU_MS;

/** U1: prenosi gradenj z GitHuba, ki tecejo (kljuc »koren NUL id«; pise gradnje-github.server.ts, bere posodobitev). */
export const prenosiGradenj: Set<string> = ((globalThis as { [k: symbol]: Set<string> | undefined })[Symbol.for("lina.gradnje.prenosi")] ??= new Set());
export const prenosGradnjeTece = (root: string): boolean => [...prenosiGradenj].some((k) => k.startsWith(`${root}\u0000`));
