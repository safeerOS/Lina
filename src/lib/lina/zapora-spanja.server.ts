/**
 * Lina 0.2.44 Z2: med tekoco nalogo racunalnik ne sme zaspati (naloga s telefona sicer tiho zamrzne). Streznik prosi lupino (Electron
 * powerSaveBlocker) prek kanala IPC; brez lupine (razvojni zagon, CI) zapora ne naredi nicesar. Stevec: prva zapora vklopi, zadnja
 * sprostitev izklopi. Utrip vsakih 10 s zazna zbujenje (vrzel nad pragom) in javi trajanje spanja.
 */
export type CasovnikZapore = { nastavi: (f: () => void, ms: number) => unknown; pocisti: (id: unknown) => void };
export type ZaporaSpanja = { zapri: () => () => void };
export type OdvisnostiZapore = {
  /** true = sporocilo je odslo lupini; false = ni kanala. */
  posljiLupini?: (vklop: boolean) => boolean;
  zdaj?: () => number;
  casovnik?: CasovnikZapore;
  /** Zbujenje po spanju: minute (zaokrozeno navzgor). */
  obSpanju?: (minut: number) => void;
  /** false: brez utripa (preizkusi, ki zaporo samo stejejo). */
  nadzor?: boolean;
};

const UTRIP_MS = 10_000;
const PRAG_SPANJA_MS = 60_000;

export function ustvariZaporoSpanja(odv: OdvisnostiZapore = {}): ZaporaSpanja {
  const poslji = odv.posljiLupini ?? ((vklop: boolean) => {
    const p = process as unknown as { channel?: unknown; send?: (m: unknown) => boolean };
    if (!p.channel || typeof p.send !== "function") return false;
    try { return p.send({ lina: "zapora-spanja", vklop }) !== false; } catch { return false; }
  });
  const zdaj = odv.zdaj ?? Date.now;
  const cas: CasovnikZapore = odv.casovnik ?? { nastavi: (f, ms) => { const t = setInterval(f, ms); t.unref(); return t; }, pocisti: (id) => clearInterval(id as NodeJS.Timeout) };
  let drzi = 0;
  let utrip: unknown = null;
  let zadnji = 0;
  return {
    zapri() {
      let sprosceno = false;
      if (drzi++ === 0) {
        poslji(true);
        if (odv.nadzor !== false) {
          zadnji = zdaj();
          utrip = cas.nastavi(() => {
            const t = zdaj();
            if (t - zadnji > PRAG_SPANJA_MS) odv.obSpanju?.(Math.ceil((t - zadnji) / 60_000));
            zadnji = t;
          }, UTRIP_MS);
        }
      }
      return () => {
        if (sprosceno) return;
        sprosceno = true;
        if (--drzi === 0) {
          if (utrip !== null) { cas.pocisti(utrip); utrip = null; }
          poslji(false);
        }
      };
    },
  };
}

/** Privzeta zapora procesa (ena za vse naloge): zbujenje se javi z obSpanju, ki ga nastavi orkestrator. */
let obSpanjuProcesa: ((minut: number) => void) | null = null;
export function nastaviObSpanju(f: ((minut: number) => void) | null) { obSpanjuProcesa = f; }
export const zaporaProcesa: ZaporaSpanja = ustvariZaporoSpanja({ obSpanju: (m) => obSpanjuProcesa?.(m) });
/** Za preizkuse in lupino: sproži enak odziv kot zbujenje po spanju. */
export function javiSpanje(minut: number) { obSpanjuProcesa?.(minut); }
