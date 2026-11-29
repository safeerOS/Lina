/**
 * NALOGA-58: zastavice piskotka seje na enem mestu (zapis, odjava, preizkus). Pot ostane »/«: stran (SSR nalagalniki) in
 * strezniske funkcije (/_serverFn/...) berejo sejo pod razlicnimi potmi; ozja pot bi prekinila prijavo.
 * Secure samo pri HTTPS (tunel ali posrednik z x-forwarded-proto): Lina na 127.0.0.1 tece po http in brez tega piskotka ne bi bilo.
 */
export const TRAJANJE_SEJE_S = 60 * 60 * 24 * 14;

export function jeHttpsZahteva(url: string | undefined, glave: { get(ime: string): string | null }): boolean {
  const posrednik = glave.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (posrednik === "https") return true;
  try {
    return url ? new URL(url).protocol === "https:" : false;
  } catch {
    return false;
  }
}

export function moznostiPiskotkaSeje(https: boolean) {
  return { httpOnly: true, sameSite: "strict" as const, path: "/", secure: https, maxAge: TRAJANJE_SEJE_S };
}

/** Brisanje mora imeti iste zastavice (pot, SameSite, Secure), sicer brskalnik piskotka ne zamenja. */
export function moznostiBrisanjaSeje(https: boolean) {
  return { httpOnly: true, sameSite: "strict" as const, path: "/", secure: https };
}
