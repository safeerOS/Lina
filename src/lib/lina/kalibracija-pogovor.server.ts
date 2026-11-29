/**
 * NALOGA-65 (b): pogovor asistentke zapise uporabo skilov lastnika (ime + razlicica) z izidom. Izid odgovora pove NASLEDNJE sporocilo
 * lastnika (koda, ne model): popravek lastnika (jePopravekLastnika) = neuspeh; »ne« = zavrnjen predlog (steje v vplivu, ne kot neuspeh
 * skila); »da« ali sporocilo brez besedila (priponka) = brez zapisa; drugo besedilo = uspeh. Samo kode v tabelo uporabe, nikoli besedilo
 * pogovora. Upostevata se stikali ucenja iz izkusenj in kalibracije. Zaznava popravka je slovenska (jePopravekLastnika).
 *
 * Omejitev: vsi skili asistentke so v vsakem sistemskem navodilu, zato se vsak odgovor steje kot uporaba vseh; stevila locijo razlicice
 * istega skila (pred/po), ne skilov med seboj. Cakajoci odgovor je v pomnilniku: po ponovnem zagonu se izid zadnjega odgovora ne zapise.
 */
import { dodajUporabe, generacijaIzkusenj } from "./izkusnje-zapis.server.ts";
import { resolveDataDir } from "./store.server.ts";
import { preberiStanje } from "./ucenje-izkusenj.server.ts";

/** Izid odgovora se oceni samo, ce lastnik odgovori v tem casu (sicer ne vemo, na kaj se nanasa). */
export const ROK_OCENE_MS = 24 * 3_600_000;
const NAJVEC_CAKAJOCIH = 100;
type SkilVPogovoru = { ime: string; razlicica: number };
const cakajoci = new Map<string, { skili: SkilVPogovoru[]; cas: number; generacija: number }>();

/** Sporocilo, ki o prejsnjem odgovoru ne pove nic: prazno ali s priponkami (izid se ne oceni, cakajoci odgovor se zavrze). */
export const brezBesedila = (besedilo: string, priponke: unknown) => !besedilo.trim() || (Array.isArray(priponke) && priponke.length > 0);

/** Po odgovoru modela s skili v navodilu: zapomni si, kateri skili (in razlicice) so veljali. */
export function zapomniOdgovorSSkili(dir: string | undefined, skili: readonly SkilVPogovoru[], zdaj = Date.now()): void {
  const root = resolveDataDir(dir);
  cakajoci.delete(root);
  if (cakajoci.size >= NAJVEC_CAKAJOCIH) cakajoci.delete(cakajoci.keys().next().value!);
  cakajoci.set(root, { skili: skili.map((s) => ({ ime: s.ime, razlicica: s.razlicica })), cas: zdaj, generacija: generacijaIzkusenj(root) });
}

/** Lastnikov »Pozabi vse«: cakajoci odgovor se ne zapise vec. */
export function pozabiCakajoci(dir: string | undefined): void {
  cakajoci.delete(resolveDataDir(dir));
}

/** Ob naslednjem sporocilu lastnika: zapis izida prejsnjega odgovora za vsak skil, ki je veljal. Vrne stevilo zapisanih uporab. */
export async function oceniPrejsnjiOdgovor(dir: string | undefined, o: { popravek: boolean; potrditev: "da" | "ne" | null; brezBesedila: boolean }, zdaj = Date.now()): Promise<number> {
  const root = resolveDataDir(dir);
  const c = cakajoci.get(root);
  cakajoci.delete(root);
  if (!c || zdaj - c.cas > ROK_OCENE_MS || zdaj < c.cas || !c.skili.length) return 0;
  // slepi pregled 65 krog 2 #3: priponka, prazno sporocilo in »da« ne povedo nic o odgovoru - cakajoci odgovor se samo zavrze
  if (o.brezBesedila || (o.potrditev === "da" && !o.popravek)) return 0;
  const s = await preberiStanje(root);
  if (!s.vklopljen || s.kalibracija === false) return 0;
  const ne = !o.popravek && o.potrditev === "ne";
  const ok = await dodajUporabe(
    c.skili.map((k) => ({
      cas: c.cas, vir: "pogovor" as const, skil: k.ime, razlicica: k.razlicica, naloga: "", izid: o.popravek ? ("neuspeh" as const) : ne ? ("nepopolno" as const) : ("uspeh" as const),
      popravek: o.popravek ? (1 as const) : (0 as const), razveljavitev: 0 as const, krak: "" as const, razlog: o.popravek ? "popravek" : ne ? "zavrnjeno" : "uspeh",
    })),
    { dir: root, generacija: c.generacija },
  );
  return ok ? c.skili.length : 0;
}
