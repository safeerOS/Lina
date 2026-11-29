/**
 * NALOGA-65 (b): pogovor asistentke zapise uporabo skilov lastnika (ime + razlicica) z izidom. Izid odgovora pove NASLEDNJE sporocilo
 * lastnika (koda, ne model): popravek lastnika (jePopravekLastnika) ali »ne« = neuspeh, sicer uspeh. Samo kode v tabelo uporabe,
 * nikoli besedilo pogovora. Upostevata se stikali ucenja iz izkusenj in kalibracije.
 *
 * Omejitev: vsi skili asistentke so v vsakem sistemskem navodilu, zato se vsak odgovor steje kot uporaba vseh; stevila locijo razlicice
 * istega skila (pred/po), ne skilov med seboj. Cakajoci odgovor je v pomnilniku: po ponovnem zagonu se izid zadnjega odgovora ne zapise.
 */
import { dodajUporabe } from "./izkusnje-zapis.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { preberiStanje } from "./ucenje-izkusenj.server.ts";

/** Izid odgovora se oceni samo, ce lastnik odgovori v tem casu (sicer ne vemo, na kaj se nanasa). */
export const ROK_OCENE_MS = 24 * 3_600_000;
const NAJVEC_CAKAJOCIH = 100;
type SkilVPogovoru = { ime: string; razlicica: number };
const cakajoci = new Map<string, { skili: SkilVPogovoru[]; cas: number }>();

/** Po odgovoru modela s skili v navodilu: zapomni si, kateri skili (in razlicice) so veljali. */
export function zapomniOdgovorSSkili(dir: string | undefined, skili: readonly SkilVPogovoru[], zdaj = Date.now()): void {
  const root = resolveDataDir(dir);
  cakajoci.delete(root);
  if (cakajoci.size >= NAJVEC_CAKAJOCIH) cakajoci.delete(cakajoci.keys().next().value!);
  cakajoci.set(root, { skili: skili.map((s) => ({ ime: s.ime, razlicica: s.razlicica })), cas: zdaj });
}

/** Ob naslednjem sporocilu lastnika: zapis izida prejsnjega odgovora za vsak skil, ki je veljal. Vrne stevilo zapisanih uporab. */
export async function oceniPrejsnjiOdgovor(dir: string | undefined, o: { popravek: boolean; zavrnjeno: boolean }, zdaj = Date.now()): Promise<number> {
  const root = resolveDataDir(dir);
  const c = cakajoci.get(root);
  cakajoci.delete(root);
  if (!c || zdaj - c.cas > ROK_OCENE_MS || zdaj < c.cas || !c.skili.length) return 0;
  const s = await preberiStanje(root);
  if (!s.vklopljen || s.kalibracija === false) return 0;
  const slabo = o.popravek || o.zavrnjeno;
  const ok = await dodajUporabe(
    c.skili.map((k) => ({
      cas: c.cas, vir: "pogovor" as const, skil: k.ime, razlicica: k.razlicica, naloga: "", izid: slabo ? ("neuspeh" as const) : ("uspeh" as const),
      popravek: slabo ? (1 as const) : (0 as const), razveljavitev: 0 as const, krak: "" as const, razlog: o.popravek ? "popravek" : o.zavrnjeno ? "zavrnjeno" : "uspeh",
    })),
    { dir: root },
  );
  return ok ? c.skili.length : 0;
}
