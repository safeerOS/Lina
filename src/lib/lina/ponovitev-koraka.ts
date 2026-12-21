/**
 * Kratka ponovitev koraka naloge ob motnji ponudnika (lastnik 21. 12. 2026): isti model in ista zahteva po premoru 2 s in nato 6 s, samo
 * ob omejitvi hitrosti ali 5xx. Meje naloge, dogodek in klic ureja orkestrator. Komentarji brez sumnikov.
 */
import { setTimeout as cakaj } from "node:timers/promises";
import { jeKratkaMotnja, type IzidKlica } from "./preklop-ponudnikov.ts";
import { zUstavitvijo } from "./ustavi-cakanje.ts";

export const PREMORI_MS: readonly number[] = [2_000, 6_000];
/** Daljsega cakanja, ki ga zahteva ponudnik, naloga ne caka (minutna kvota se se sprosti, dnevna ne). */
export const NAJVEC_PREMORA_MS = 60_000;

/** Premor pred ponovitvijo (poskus od 0) ali null = brez ponovitve. */
export function premorPonovitve(r: IzidKlica & { brezOmrezja?: true; pocakajMs?: number }, poskus: number): number | null {
  const osnovni = PREMORI_MS[poskus];
  if (osnovni === undefined || r.brezOmrezja || !jeKratkaMotnja(r)) return null;
  const ms = Math.max(osnovni, r.pocakajMs ?? 0);
  return ms <= NAJVEC_PREMORA_MS ? ms : null;
}

/** Cas cakanja, ki ga poda ponudnik: glava Retry-After (sekunde ali datum) ali Googlov retryDelay; dnevna kvota = Infinity. */
export function casCakanja(glave: Headers, telo: string): number | undefined {
  if (/"quotaId"\s*:\s*"[^"]*PerDay/i.test(telo)) return Infinity;
  const glava = glave.get("retry-after")?.trim() ?? "";
  const izGlave = /^\d+(?:\.\d+)?$/.test(glava) ? Number(glava) * 1000 : Date.parse(glava) - Date.now();
  const izTelesa = Number(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(telo)?.[1]) * 1000;
  const casi = [izGlave, izTelesa].filter((x) => x >= 0);
  return casi.length ? Math.max(...casi) : undefined;
}

const privzetiPremor = (ms: number, signal: AbortSignal): Promise<void> => cakaj(ms, undefined, { signal, ref: false });

/** Premor, ki ga »Ustavi« prekine takoj; false = ustavljeno (klic ne sme ven). */
export async function pocakajPremor(ms: number, signal: AbortSignal, premor = privzetiPremor): Promise<boolean> {
  await zUstavitvijo(premor(ms, signal), signal).catch(() => undefined);
  return !signal.aborted;
}

export function sporociloPonovitve(ms: number, poskus: number, en: boolean): string {
  const s = Math.ceil(ms / 1000);
  return en
    ? `The model provider is busy or temporarily unavailable. Waiting ${s} s, then trying again (${poskus + 1} of ${PREMORI_MS.length}).`
    : `Ponudnik modela je zaseden ali začasno ni na voljo. Počakam ${s} s in poskusim znova (${poskus + 1} od ${PREMORI_MS.length}).`;
}

const kodaMotnje = (r: IzidKlica) => (r.vzrok === "omejitev" ? "429" : (/\((5\d\d)\)/.exec(r.sporocilo ?? "")?.[1] ?? "5xx"));

/** Kvota ponudnika ali čakanje nad mejo premora: besedilo za lastnika (kdaj bo spet na voljo), sicer null. */
export function besediloKvote(r: IzidKlica & { brezOmrezja?: true; pocakajMs?: number }, en: boolean): string | null {
  const ms = r.pocakajMs;
  if (r.brezOmrezja || ms === undefined || ms <= NAJVEC_PREMORA_MS || !jeKratkaMotnja(r)) return null;
  const min = Math.ceil(ms / 60_000);
  const dan = ms > 24 * 3_600_000;
  const koda = kodaMotnje(r);
  if (en) return `Stopped: the model provider hit its request limit (error ${koda}). ${ms === Infinity ? "The daily quota is used up; it is usually available again the next day." : `It says it will ${dan ? "not be available again for more than a day" : `be available again in about ${min} min`}; start the task again then.`}`;
  return `Ustavljeno: ponudnik modela je dosegel svojo omejitev zahtevkov (napaka ${koda}). ${ms === Infinity ? "Dnevna kvota je porabljena; običajno je spet na voljo naslednji dan." : `Po njegovem podatku bo spet na voljo ${dan ? "šele čez več kot dan" : `čez približno ${min} min`}; takrat nalogo zaženite znova.`}`;
}

/**
 * Konec naloge na meji po kratki motnji ponudnika, v jeziku lastnika. predPonovitvijo: meja je prepovedala ponovni poskus;
 * sicer je meja padla ob zadnjem neuspelem poskusu.
 */
export function besediloMejeMotnje(r: IzidKlica, meja: string, predPonovitvijo: boolean, en: boolean): string {
  const k = kodaMotnje(r);
  if (en) return `Stopped: limit reached (${meja}). The model provider reported a short disruption (error ${k}); ${predPonovitvijo ? "there was no room left within the task limit to retry" : "the task limit was reached at the last failed attempt"}.`;
  return `Ustavljeno: dosezena meja (${meja}). Ponudnik modela je javil kratko motnjo (napaka ${k}); ${predPonovitvijo ? "za ponovni poskus v meji naloge ni bilo več prostora" : "meja naloge je bila dosežena ob zadnjem neuspelem poskusu"}.`;
}
