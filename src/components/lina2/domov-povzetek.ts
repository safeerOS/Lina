/**
 * Domov po skici lastnika (20. 12. 2026): povzetek nad karticami. Vsako stevilo pride iz podatkov, ki jih Lina ze ima (klici, koledar,
 * plosca pozornosti); neznano stevilo je null in se izrise kot »…«, nikoli kot 0. Cista logika (domov-povzetek.test.ts).
 */
import { lokalniCas } from "../../lib/lina/koledar.ts";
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

type Misel = { dan: string; del: "jutro" | "vecer"; besedilo: string };
/**
 * Misel dneva po isti uri kot pozdrav (prej ponoci »Misel dneva · Jutro«): ponoci velja se vcerajsnja vecerna, jutranja
 * nastopi ob 5. uri. Oznaka dela dneva samo, ko se ujema s pozdravom. null = misli za to uro ni (kartica pokaze stalno geslo).
 */
export function miselZaUro(p: { jutro: Misel | null; vecer: Misel | null; prejsnje: readonly Misel[] }, zdaj: Date): { besedilo: string; oznaka: Beseda2 | null } | null {
  const del = delPozdravaDomov(zdaj);
  const dan = vLjubljani(zdaj);
  if (del === "noc") dan.setDate(dan.getDate() - 1);
  const kljuc = lokalniCas(dan).slice(0, 10);
  const dneva = [p.vecer, p.jutro, ...p.prejsnje].filter((m): m is Misel => m?.dan === kljuc);
  const m = dneva.find((x) => x.del === "vecer") ?? (del === "noc" ? undefined : dneva[0]);
  if (!m) return null;
  return { besedilo: m.besedilo, oznaka: m.del !== del ? null : m.del === "vecer" ? "motVecer" : "motJutro" };
}

/** Klici z danasnjim ljubljanskim datumom, brez vaj (isti vir kot kartica Zadnji klici). */
export function klicevDanes(klici: readonly { updatedAt: string; vaja?: boolean; zavrnjen?: string }[], zdaj: Date): number {
  const dan = vLjubljani(zdaj).toDateString();
  return klici.filter((k) => !k.vaja && !k.zavrnjen && !Number.isNaN(Date.parse(k.updatedAt)) && vLjubljani(new Date(k.updatedAt)).toDateString() === dan).length;
}

export type Cip = { id: "klici" | "dogodki" | "naloge"; oznaka: Beseda2; stevilo: number | null; stran: string | null; /** stevila ni mogoce prebrati (ni »se berem«) */ napaka?: true };

/**
 * Koledar na Domovu (pregled delte 3, 20. 12. 2026): napaka branja PRED prvim uspehom je »napaka« (sporocilo s ponovitvijo), ne
 * neskoncni »…«; po prvem uspehu prej nalozeni zapisi ostanejo (napaka ni prazen dan).
 */
export function stanjeKoledarja(v: { prebrano: boolean; napaka: boolean }): "bere" | "napaka" | "znano" {
  return v.prebrano ? "znano" : v.napaka ? "napaka" : "bere";
}

/**
 * Trije stevilski cipi; `stran` je null, kadar strani v meniju tega nacina ni (cip je potem samo besedilo). Kar caka lastnika, ni cip:
 * stevilo nosi naslov kartice »Čaka tebe« tik pod njimi (0.2.64: isto sporocilo je bilo na Domovu petkrat).
 */
export function cipiDomova(v: { klicev: number | null; dogodkov: number | null; tekocih: number | null; strani?: readonly string[]; koledarNapaka?: boolean }): Cip[] {
  const stran = (s: string) => (!v.strani || s === "racunalnik" || v.strani.includes(s) ? s : null);
  return [
    { id: "klici", oznaka: "domCipKlici", stevilo: v.klicev, stran: stran("klic") },
    { id: "dogodki", oznaka: "domCipDogodki", stevilo: v.dogodkov, stran: stran("koledar"), ...(v.koledarNapaka ? { napaka: true as const } : {}) },
    { id: "naloge", oznaka: "domCipNaloge", stevilo: v.tekocih, stran: stran("racunalnik") },
  ];
}

/** Ena vrstica pod pozdravom: kaj Lina dela, sicer vprasanje (ne trditev »vse deluje«). Kar caka lastnika, pove kartica »Čaka tebe«. */
export function vrsticaStanja(v: { faza: string; cilj?: string }): { kljuc: Beseda2; cilj?: string } {
  if (v.faza === "dela") return v.cilj ? { kljuc: "domStanjeDela", cilj: v.cilj } : { kljuc: "domStanjeDelaBrez" };
  return { kljuc: "domStanjeMirno" };
}

/** Prvi danasnji dogodek ali opomnik po trenutni uri; `zdaj` in `cas` sta lokalna zapisa koledarja (»2026-12-20T14:30«). */
export function naslednjiDogodek<T extends { cas: string | null }>(vrstice: readonly T[], zdaj: string): T | null {
  return vrstice.filter((z): z is T & { cas: string } => z.cas !== null && z.cas > zdaj).sort((a, b) => a.cas.localeCompare(b.cas))[0] ?? null;
}
