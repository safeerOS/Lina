/**
 * Klici tujih orodij, ki se dokazano niso bili poslani. Orkestrator ob »Ustavi« ali izteku roka ne caka na orodje, zato bi brez tega vsak
 * tak klic veljal za neznan izid, tudi ce je bila sele odprta povezava. Kljuc je signal klica (en signal = en klic orodja); neznan signal
 * pomeni »ni znano«, zato orodje, ki se ne prijavi, ostane pri varnem privzetku. Prekinjen signal odjemalec zavrne pred posiljanjem.
 */
const poslani = new WeakMap<AbortSignal, boolean>();

/** Orodje pred odpiranjem povezave. Ponovna najava istega signala ne pobrise, da je klic z njim ze sel na streznik. */
export function najaviKlic(signal: AbortSignal | undefined): void {
  if (signal && !poslani.has(signal)) poslani.set(signal, false);
}

/** Odjemalec tik PRED pisanjem na streznik: od tu naprej izid ni vec znan. */
export function klicGreNaStreznik(signal: AbortSignal | undefined): void {
  if (signal) poslani.set(signal, true);
}

export const klicNiPoslan = (signal: AbortSignal): boolean => poslani.get(signal) === false;
