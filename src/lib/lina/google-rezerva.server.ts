import { pozabiZeton } from "./adc.server.ts";
import { adcUporabnika } from "./google-poti.server.ts";
import { jeZetonStoritve, pozabiNamesto, trajnaZavrnjena, zabeleziNamesto, zabeleziOdgovorVertexa, zetonNamesto, type VrstaKlica } from "./google-prijava-stanje.ts";
import { resolveDataDir } from "./store.server.ts";

/**
 * Pogovor: Google je klic s trajno prijavo zavrnil (odvzet dostop, izbrisan racun). true = isti klic poslji enkrat znova, naslednji zeton
 * je obicajne prijave: brez tega bi Vertex izpadel iz verige modelov za pol ure, ceprav obicajna prijava dela.
 */
export function ponoviKlicVertexa(zeton: string, status: number): boolean {
  const zeZnano = trajnaZavrnjena() === "dostop";
  if (zabeleziOdgovorVertexa(zeton, status) || status === 401) pozabiZeton();
  // ze znan odvzem brez obicajne prijave bi dal isti zeton; ob dveh hkratnih klicih pa ga je zabelezil sele sosednji
  return jeZetonStoritve(zeton) && (status === 401 || (status === 403 && (!zeZnano || adcUporabnika(resolveDataDir()) !== null)));
}

/** Zeton uporabnikove prijave, ko je podani od racuna storitve; null, ce ga ni ali drugega ni. */
export async function uporabnikovNamesto(zeton: string): Promise<string | null> {
  const root = resolveDataDir();
  if (!jeZetonStoritve(zeton) || !adcUporabnika(root)) return null;
  const { zetonUporabnika } = await import("./google-trajna-prijava.server.ts");
  const drugi = await zetonUporabnika(root).catch(() => null);
  return drugi === zeton ? null : drugi;
}

/** Preklic ali rok ne caka na prijavo pri Googlu; pozen zeton se zavrze. */
export function doPreklica<T>(delo: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return delo;
  return Promise.race([delo, new Promise<never>((_, zavrni) => {
    const koncaj = (): void => zavrni(signal.reason);
    if (signal.aborted) koncaj();
    else signal.addEventListener("abort", koncaj, { once: true });
  })]);
}

const jeZavrnitev = (o: Response): boolean => o.status === 401 || o.status === 403;

/**
 * Govor, slika, video: za sliko, video in zivi pogovor dokumentacija ne pove, ali vloga Vertex AI User zadosca (prebrano 26. 12. 2026).
 * Zavrnjen klic gre enkrat se z uporabnikovo prijavo, naslednji pa takoj z njo, dokler velja (govor ima zahtevo na stavek); o stanju
 * trajne odloca samo pogovor, da zavrnjen video ne ugasne delujoce prijave. signal: rok in preklic klica, zajame tudi cakanje na prijavo.
 */
export async function zRezervoUporabnika(vrsta: VrstaKlica, zeton: string, signal: AbortSignal, poslji: (zeton: string) => Promise<Response>): Promise<Response> {
  // odjavo je lahko naredil drug proces Line: brez uporabnikove prijave na disku zapomnjeni zeton ne velja vec
  const znan = adcUporabnika(resolveDataDir()) ? zetonNamesto(vrsta, zeton) : null;
  if (znan) {
    const odgovor = await poslji(znan);
    if (!jeZavrnitev(odgovor)) return odgovor;
    pozabiNamesto();
    await odgovor.body?.cancel().catch(() => undefined);
  }
  const odgovor = await poslji(zeton);
  if (odgovor.status === 401) pozabiZeton();
  const drugi = jeZavrnitev(odgovor) ? await doPreklica(uporabnikovNamesto(zeton), signal) : null;
  if (!drugi) return odgovor;
  await odgovor.body?.cancel().catch(() => undefined);
  const drugiOdgovor = await poslji(drugi);
  if (!jeZavrnitev(drugiOdgovor)) zabeleziNamesto(vrsta, zeton, drugi);
  return drugiOdgovor;
}
