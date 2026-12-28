/**
 * Sistemsko obvestilo racunalnika na ID vprasanja (lastnik 27. 12. 2026: potrditev sproti na obeh napravah, prikazana v obvestilu).
 * Cista logika brez okna: katera obvestila odpreti in katera zapreti glede na seznam cakajocih; besedilo je stalno (brez vsebine vprasanja).
 */
import { t2 } from "./besedila.ts";

export type ObvestiloNamizja = { close(): void; onclick: unknown };

/** Id elementa kartice vprasanja (skok z obvestila na TO vprasanje). ID je 16 sestnajstiskih znakov. */
export function idElementaVprasanja(id: string): string {
  return `lina-vprasanje-${id}`;
}

/** Nadzor zanke zaslona: vprasanje zaslona ni na kartici agentov (brezZaslona). */
export const ID_NADZORA_ZANKE = "lina-nadzor-zanke";

/**
 * Kam vodi klik obvestila: na kartico TEGA vprasanja (Racunalnik) ali na kartico potrditve zanke (Domov).
 * Zanka na Pogovoru je lahko skrita (platno) ali se ni nalozena; na Domovu je kartica »Lina dela« vedno.
 * Klik ne odloca in ne klice streznika. Zamisel skoka na cakajoce vprasanje: Agent HUD (Apache-2.0), koda je nasa.
 */
export const ciljKlikaObvestila = (zaslon: boolean): "domov" | "racunalnik" => (zaslon ? "domov" : "racunalnik");

/** Toliko casa je po skoku obrobljena kartica, na katero je skok pripeljal (lina2.css, data-poudarek). */
const POUDAREK_MS = 2000;
const ugasne = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
/** Skok na mesto, ki caka odlocitev (obvestilo, »Čaka tebe«): pomik na zacetek, fokus in kratek poudarek TE kartice. Ne odloca. */
export function pokaziKartico(e: HTMLElement): void {
  e.dataset.poudarek = ""; // pred pomikom: nosi odmik, da zgornja obroba ni odrezana
  // vedno na zacetek: kartica je lahko visja od svojega drsnega okvirja, branje pa steje od zacetka
  e.scrollIntoView({ block: "start" });
  e.focus({ preventScroll: true });
  clearTimeout(ugasne.get(e)); // prejsnji skok na isto kartico ne ugasne novega poudarka
  ugasne.set(e, setTimeout(() => delete e.dataset.poudarek, POUDAREK_MS));
}

type Zaprto = { stanje: "caka" | "dovoljeno" | "zavrnjeno"; kdo: string | null };
/** Besedilo po sprejetem odgovoru, iz zapisa na strezniku: »Dovoljeno« samo, ce je res dovoljeno (dovoljenje brez zapisa v dnevnik se zavrne). */
export const izidOdgovora = (v: Zaprto | undefined): "vaPoDovoljeno" | "vaPoZavrnjeno" | "vaPoNiZapisa" | null =>
  !v || v.stanje === "caka" ? null : v.kdo === "dnevnik" ? "vaPoNiZapisa" : v.stanje === "dovoljeno" ? "vaPoDovoljeno" : "vaPoZavrnjeno";
/** Zakaj odgovor ni vec veljal: lastnik je ze odgovoril drugje; potek roka in konec agenta nista njegov odgovor. */
export const zeOdgovorjeno = (v: Zaprto | undefined): "vaZeNaNapravi" | "vaZeVOknu" | null =>
  !v || v.stanje === "caka" ? null : v.kdo?.startsWith("naprava:") ? "vaZeNaNapravi" : v.kdo === "lastnik" ? "vaZeVOknu" : null;

/** Kartica potrditve zanke: najprej drsno obmocje z besedilom, sicer plosca nadzora, ce je na strani. */
export function poisciKarticoZaslona(koren: ParentNode = document): HTMLElement | null {
  return koren.querySelector<HTMLElement>("[data-potrditev]") ?? koren.querySelector<HTMLElement>(`#${ID_NADZORA_ZANKE}`);
}

/**
 * Oznaka (tag) je ID vprasanja: obvestili dveh vprasanj se nikoli ne zamenjata. Ostane, dokler vprasanje caka (lastnik 28. 12. 2026);
 * tiho (»Ne moti« ali ure miru): brez zvoka in ne ostane, ker potrditve »Ne moti« ne prebijejo.
 */
export function moznostiObvestila(id: string, tiho: boolean, jezik?: "sl" | "en"): { tag: string; body: string; silent: boolean; requireInteraction: boolean } {
  return { tag: `lina-vprasanje-${id}`, body: t2("obvestiloPotrditveTelo", jezik), silent: tiho, requireInteraction: !tiho };
}

/**
 * Uskladi odprta obvestila s cakajocimi vprasanji: zaprto vprasanje (na katerikoli napravi) zapre svoje obvestilo, vsako novo dobi svoje -
 * tudi ko se skupno stevilo ne spremeni. `ustvari` vrne null, ce obvestila niso dovoljena (poskus se ponovi ob naslednji spremembi).
 */
export function uskladiObvestila(odprta: Map<string, ObvestiloNamizja>, caka: ReadonlyArray<{ id: string; zaslon?: boolean }>, ustvari: (id: string) => ObvestiloNamizja | null): void {
  const ziva = new Set(caka.map((v) => v.id));
  for (const [id, o] of odprta) {
    if (ziva.has(id)) continue;
    odprta.delete(id);
    try {
      o.close();
    } catch {
      /* ze zaprto */
    }
  }
  for (const id of ziva) {
    if (odprta.has(id)) continue;
    const o = ustvari(id);
    if (o) odprta.set(id, o);
  }
}
