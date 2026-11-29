import { pozabiSpominVmesnikaFn, preberiSpominVmesnikaFn, shraniSpominVmesnikaFn } from "@/lib/lina/functions.ts";
import { pocistiLokalnoShrambo, prazenSpomin, razberiSpomin, type PopravekSpomina, type SpominVmesnika } from "@/lib/lina/spomin-vmesnika.ts";

/**
 * NALOGA-58: odjemalec spomina vmesnika. Spomin se nalozi enkrat na zagon strani; zapisi se zdruzijo in gredo na streznik
 * z zamikom (tipkanje osnutka, drsnik), ob skritju strani takoj. Napaka (odjava, brez streznika) nikoli ne zrusi vmesnika.
 */
let nalozen: Promise<SpominVmesnika> | null = null;
let cakajoce: PopravekSpomina = {};
let casovnik: ReturnType<typeof setTimeout> | null = null;
const ZAMIK_MS = 600;

export function naloziSpomin(): Promise<SpominVmesnika> {
  nalozen ??= preberiSpominVmesnikaFn()
    .then(razberiSpomin)
    .catch(() => prazenSpomin());
  return nalozen;
}

function zdruziPopravek(a: PopravekSpomina, b: PopravekSpomina): PopravekSpomina {
  return {
    ...a,
    ...b,
    ...(a.podokna || b.podokna ? { podokna: { ...a.podokna, ...b.podokna } } : {}),
    ...(a.drsniki || b.drsniki ? { drsniki: { ...a.drsniki, ...b.drsniki } } : {}),
    ...(a.filtri || b.filtri ? { filtri: { ...a.filtri, ...b.filtri } } : {}),
  };
}

export function izprazniSpomin(): void {
  if (casovnik) clearTimeout(casovnik);
  casovnik = null;
  const p = cakajoce;
  cakajoce = {};
  if (Object.keys(p).length === 0) return;
  void shraniSpominVmesnikaFn({ data: p })
    .then((s) => {
      nalozen = Promise.resolve(razberiSpomin(s));
    })
    .catch(() => undefined);
}

/** Zapomni si (z zamikom). Ce je stikalo izklopljeno, streznik popravek zavrze. */
export function zapomniSi(popravek: PopravekSpomina): void {
  cakajoce = zdruziPopravek(cakajoce, popravek);
  if (casovnik) clearTimeout(casovnik);
  casovnik = setTimeout(izprazniSpomin, ZAMIK_MS);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) izprazniSpomin();
  });
  window.addEventListener("pagehide", izprazniSpomin);
}

export async function nastaviZapomni(vklop: boolean): Promise<SpominVmesnika> {
  cakajoce = {};
  if (casovnik) clearTimeout(casovnik);
  casovnik = null;
  const s = razberiSpomin(await shraniSpominVmesnikaFn({ data: { zapomni: vklop } }));
  nalozen = Promise.resolve(s);
  return s;
}

/** »Pozabi«: streznik (zaslon, osnutek, drsniki, filtri, okno) in vsi lokalni zapisi vmesnika v brskalniku. */
export async function pozabiVse(): Promise<SpominVmesnika> {
  cakajoce = {};
  if (casovnik) clearTimeout(casovnik);
  casovnik = null;
  try {
    pocistiLokalnoShrambo(window.localStorage);
  } catch {
    /* brez shrambe ni cesa pocistiti */
  }
  const s = razberiSpomin(await pozabiSpominVmesnikaFn());
  nalozen = Promise.resolve(s);
  return s;
}
