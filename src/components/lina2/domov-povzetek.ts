/**
 * Domov po skici lastnika (20. 12. 2026): povzetek nad karticami. Vsako stevilo pride iz podatkov, ki jih Lina ze ima (klici, koledar,
 * plosca pozornosti); neznano stevilo je null in se izrise kot »…«, nikoli kot 0. Cista logika (domov-povzetek.test.ts).
 */
import { vLjubljani } from "../../lib/lina/ui-videz.ts";
import type { Beseda2 } from "./besedila.ts";

/**
 * Del dneva za pozdrav po ljubljanski uri: 0-5 noc, 5-10 jutro, 10-17 dan, 17-24 vecer. Iste meje kot delPozdrava v
 * lib/lina/motivacija.ts (enakost za vsako uro drzi domov-povzetek.test.ts); tisti modul uvozi node:crypto in ne sme v brskalnik.
 */
export function delPozdravaDomov(zdaj: Date): "noc" | "jutro" | "dan" | "vecer" {
  const ura = vLjubljani(zdaj).getHours();
  return ura < 5 ? "noc" : ura < 10 ? "jutro" : ura < 17 ? "dan" : "vecer";
}

/** Klici z danasnjim ljubljanskim datumom, brez vaj (isti vir kot kartica Zadnji klici). */
export function klicevDanes(klici: readonly { updatedAt: string; vaja?: boolean; zavrnjen?: string }[], zdaj: Date): number {
  const dan = vLjubljani(zdaj).toDateString();
  return klici.filter((k) => !k.vaja && !k.zavrnjen && !Number.isNaN(Date.parse(k.updatedAt)) && vLjubljani(new Date(k.updatedAt)).toDateString() === dan).length;
}

export type Cip = { id: "klici" | "dogodki" | "naloge" | "vnos"; oznaka: Beseda2; stevilo: number | null; stran: string | null; /** stevila ni mogoce prebrati (ni »se berem«) */ napaka?: true };

/**
 * Koledar na Domovu (pregled delte 3, 20. 12. 2026): napaka branja PRED prvim uspehom je »napaka« (sporocilo s ponovitvijo), ne
 * neskoncni »…«; po prvem uspehu prej nalozeni zapisi ostanejo (napaka ni prazen dan).
 */
export function stanjeKoledarja(v: { prebrano: boolean; napaka: boolean }): "bere" | "napaka" | "znano" {
  return v.prebrano ? "znano" : v.napaka ? "napaka" : "bere";
}

/** Stirje stevilski cipi; `stran` je null, kadar strani v meniju tega nacina ni (cip je potem samo besedilo) ali cip odpre kartico na Domovu. */
export function cipiDomova(v: { klicev: number | null; dogodkov: number | null; tekocih: number | null; vnosov: number | null; strani?: readonly string[]; koledarNapaka?: boolean }): Cip[] {
  const stran = (s: string) => (!v.strani || s === "racunalnik" || v.strani.includes(s) ? s : null);
  return [
    { id: "klici", oznaka: "domCipKlici", stevilo: v.klicev, stran: stran("klic") },
    { id: "dogodki", oznaka: "domCipDogodki", stevilo: v.dogodkov, stran: stran("koledar"), ...(v.koledarNapaka ? { napaka: true as const } : {}) },
    { id: "naloge", oznaka: "domCipNaloge", stevilo: v.tekocih, stran: stran("racunalnik") },
    { id: "vnos", oznaka: "domCipVnos", stevilo: v.vnosov, stran: null },
  ];
}

/** Ena vrstica pod pozdravom. Brez trditve o zdravju sistema: ce nic ne caka in nic ne tece, je to vprasanje, ne »vse deluje«. */
export function vrsticaStanja(v: { vnosov: number | null; faza: string; cilj?: string }): { kljuc: Beseda2; n?: number; cilj?: string } {
  if (v.vnosov) return { kljuc: "domStanjeCaka", n: v.vnosov };
  if (v.faza === "dela") return v.cilj ? { kljuc: "domStanjeDela", cilj: v.cilj } : { kljuc: "domStanjeDelaBrez" };
  return { kljuc: "domStanjeMirno" };
}

/** Prvi danasnji dogodek ali opomnik po trenutni uri; `zdaj` in `cas` sta lokalna zapisa koledarja (»2026-12-20T14:30«). */
export function naslednjiDogodek<T extends { cas: string | null }>(vrstice: readonly T[], zdaj: string): T | null {
  return vrstice.filter((z): z is T & { cas: string } => z.cas !== null && z.cas > zdaj).sort((a, b) => a.cas.localeCompare(b.cas))[0] ?? null;
}
