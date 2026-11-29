/**
 * NALOGA-58: logika odjemalca spomina vmesnika brez strezniskih funkcij (te dobi kot odvisnosti), da jo preizkus pozene v node.
 * - en nalaganje na zagon strani; neuspelo branje se ne predpomni (naslednji klic poskusi znova) in ne obnovi nicesar;
 * - zapomniSi popravek takoj uveljavi v predpomnilniku (ponovno odprt zaslon vidi zadnji osnutek), na streznik gre z zamikom;
 * - »Pozabi« in stikalo pocakata zadnje posiljanje, zavrzeta cakajoce in zastarele odgovore (rod) in zapise iz casovnikov,
 *   ki so nastali pred njima.
 */
import { prazenSpomin, razberiSpomin, uporabiPopravek, type PopravekSpomina, type SpominVmesnika } from "./spomin-vmesnika.ts";

export type StrezniskeFunkcije = {
  preberi: () => Promise<unknown>;
  shrani: (popravek: PopravekSpomina) => Promise<unknown>;
  pozabi: () => Promise<unknown>;
};

export type MoznostiOdjemalca = { zamikMs?: number; casovnik?: { nastavi: (f: () => void, ms: number) => unknown; pocisti: (id: unknown) => void } };

function zdruziPopravek(a: PopravekSpomina, b: PopravekSpomina): PopravekSpomina {
  return {
    ...a,
    ...b,
    ...(a.podokna || b.podokna ? { podokna: { ...a.podokna, ...b.podokna } } : {}),
    ...(a.drsniki || b.drsniki ? { drsniki: { ...a.drsniki, ...b.drsniki } } : {}),
    ...(a.filtri || b.filtri ? { filtri: { ...a.filtri, ...b.filtri } } : {}),
  };
}

export function ustvariOdjemalecSpomina(fn: StrezniskeFunkcije, moznosti: MoznostiOdjemalca = {}) {
  const zamik = moznosti.zamikMs ?? 600;
  const cas = moznosti.casovnik ?? { nastavi: (f: () => void, ms: number) => setTimeout(f, ms), pocisti: (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>) };
  let nalozen: Promise<SpominVmesnika> | null = null;
  let znan: SpominVmesnika | null = null;
  let cakajoce: PopravekSpomina = {};
  let casovnik: unknown = null;
  let zadnjePosiljanje: Promise<unknown> = Promise.resolve();
  let rod = 0;

  function nastaviZnan(s: SpominVmesnika) {
    znan = s;
    nalozen = Promise.resolve(s);
  }

  function nalozi(): Promise<SpominVmesnika> {
    if (nalozen) return nalozen;
    const moj = rod;
    const p = fn
      .preberi()
      .then((z) => {
        const s = razberiSpomin(z);
        if (moj === rod) znan = s;
        return s;
      })
      .catch(() => {
        // Ne predpomni napake (odjava, streznik se zaganja): nicesar ne obnovi, naslednji klic poskusi znova.
        if (nalozen === p) nalozen = null;
        return prazenSpomin(false);
      });
    nalozen = p;
    return p;
  }

  function izprazni(): void {
    if (casovnik !== null) cas.pocisti(casovnik);
    casovnik = null;
    const p = cakajoce;
    cakajoce = {};
    if (Object.keys(p).length === 0) return;
    // Posiljanja v verigi (pregled 4): na streznik pridejo po vrsti, »Pozabi« in stikalo pocakata vsa, ne samo zadnjega.
    // Odgovor je stanje streznika; kar je medtem cakalo, se uporabi nanj, da predpomnilnik ne skoci nazaj.
    zadnjePosiljanje = zadnjePosiljanje
      .then(() => fn.shrani(p))
      .then((s) => nastaviZnan(uporabiPopravek(razberiSpomin(s), cakajoce)))
      .catch(() => undefined);
  }

  /** Rod ob nastanku zapisa: zapis iz casovnika, ki je nastal pred »Pozabi«/stikalom, se zavrze. */
  function rodZdaj(): number {
    return rod;
  }

  function zapomni(popravek: PopravekSpomina, odRodu = rod): void {
    if (odRodu !== rod) return;
    if (znan && !znan.zapomni) return;
    cakajoce = zdruziPopravek(cakajoce, popravek);
    if (znan) nastaviZnan(uporabiPopravek(znan, popravek));
    if (casovnik !== null) cas.pocisti(casovnik);
    casovnik = cas.nastavi(izprazni, zamik);
  }

  async function ustaviCakajoce(): Promise<void> {
    rod++;
    cakajoce = {};
    if (casovnik !== null) cas.pocisti(casovnik);
    casovnik = null;
    await zadnjePosiljanje;
  }

  async function nastaviZapomni(vklop: boolean): Promise<SpominVmesnika> {
    await ustaviCakajoce();
    const s = razberiSpomin(await fn.shrani({ zapomni: vklop }));
    nastaviZnan(s);
    return s;
  }

  async function pozabiVse(): Promise<SpominVmesnika> {
    await ustaviCakajoce();
    const s = razberiSpomin(await fn.pozabi());
    nastaviZnan(s);
    return s;
  }

  /** Zadnje znano stanje stikala (sinhrono); dokler spomin ni nalozen, privzeto lastnika (vklopljeno). */
  function zapomniVklopljen(): boolean {
    return znan ? znan.zapomni : true;
  }

  return { nalozi, zapomni, izprazni, nastaviZapomni, pozabiVse, zapomniVklopljen, rodZdaj };
}
