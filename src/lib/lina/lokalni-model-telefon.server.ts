/**
 * Telefon vprasa LOKALNI MODEL na racunalniku (lastnik 7. 12. 2026: model tece na eni od uporabnikovih naprav, asistentka na telefonu
 * ga klice prek Local ali Global Linka; samo asistentka, ne tajnica). Pot /lokalni-model v asistent-streznik.server.ts.
 * Klice SAMO shranjen lasten streznik (»custom«): brez verige modelov in brez preklopa - ob napaki telefon dobi napako in sam odloci,
 * ali vprasa svoj model. Brez orodij, brez dejanj; odgovor je besedilo.
 */
import { lastniStreznik, lastniStreznikNaMojiNapravi } from "./keys.server.ts";
import { callProvider, type ProviderCall, type RezultatPonudnika } from "./providers.ts";

/**
 * Navodilo in besedilo skupaj. shortcut: stalna meja za okno 16.384 zetonov (nacrt lokalne infrastrukture, 7. 12. 2026); ko bo okno
 * lastnega streznika nastavljivo, naj meja izhaja iz njega.
 */
export const NAJVEC_ZNAKOV_LOKALNI_MODEL = 48_000;
/** Najdaljsi rok, ki ga lasten streznik dovoli (providers.ts PROVIDER_TIMEOUT_PRIPONKE_MS). */
const ROK_MS = 120_000;

type Lastni = NonNullable<Awaited<ReturnType<typeof lastniStreznik>>>;

export async function vprasajLokalniModel(
  sistem: string,
  besedilo: string,
  m: { root?: string; lastni?: () => Promise<Lastni | null>; klic?: (v: ProviderCall) => Promise<RezultatPonudnika> },
): Promise<{ ok: true; text: string } | { ok: false; sporocilo: string }> {
  const b = await (m.lastni ?? (() => lastniStreznikNaMojiNapravi(m.root)))();
  if (!b) return { ok: false, sporocilo: "Lokalni model na računalniku ni nastavljen." };
  const r = await (m.klic ?? callProvider)({
    ...b, text: besedilo, ...(sistem ? { system: sistem } : {}),
    maxTokens: 2048, najvecZnakov: 16_000, najvecVhoda: NAJVEC_ZNAKOV_LOKALNI_MODEL, timeoutMs: ROK_MS, zgornjiRokMs: ROK_MS, vsebinaKlica: false,
  });
  return r.ok ? { ok: true, text: r.text } : { ok: false, sporocilo: r.sporocilo };
}
