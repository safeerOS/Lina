import { useEffect, useState, useMemo, useCallback } from "react";
import type { CallSession } from "./types.ts";

export const KLJUC_PREVERJENI_KLICI = "lina-klici-preverjeni";
export const KLJUC_OGLED_KLICEV = "lina-klici-ogled";
export const DOGODEK_PREVERJENI_KLICI = "lina-klici-preverjeni-posodobitev";

export type StanjePreverjenihKlicev = {
  sidi: Set<string>;
  zadnjiOgled: string | null;
};

/**
 * Prebere shranjeno stanje preverjenih klicev iz localStorage.
 */
export function preberiPreverjeneKlice(): StanjePreverjenihKlicev {
  if (typeof window === "undefined") {
    return { sidi: new Set<string>(), zadnjiOgled: null };
  }
  let sidi = new Set<string>();
  let zadnjiOgled: string | null = null;
  try {
    const raw = localStorage.getItem(KLJUC_PREVERJENI_KLICI);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        sidi = new Set(parsed.filter((x): x is string => typeof x === "string"));
      }
    }
  } catch {
    sidi = new Set();
  }
  try {
    zadnjiOgled = localStorage.getItem(KLJUC_OGLED_KLICEV);
  } catch {
    zadnjiOgled = null;
  }
  return { sidi, zadnjiOgled };
}

/**
 * Preveri, ali je posamezen klic že označen kot preverjen.
 * Klic je preverjen, če je njegov SID v seznamu preverjenih ali če je bil zaključen pred zadnjim množičnim ogledom.
 */
export function jeKlicPreverjen(call: CallSession, stanje: StanjePreverjenihKlicev): boolean {
  if (!call || !call.callSid) return false;
  if (call.zavrnjen) return true; // zavrnjen klic ne prizge zvonca
  if (stanje.sidi.has(call.callSid)) return true;
  if (stanje.zadnjiOgled) {
    const cas = call.startedAt || call.updatedAt || "";
    if (cas && cas <= stanje.zadnjiOgled) return true;
  }
  return false;
}

/**
 * Prešteje število nepreverjenih (novih) klicev med veljavnimi klici.
 */
export function steviloNepreverjenih(calls: CallSession[], stanje: StanjePreverjenihKlicev): number {
  return calls.filter((c) => !c.vaja && !jeKlicPreverjen(c, stanje)).length;
}

/**
 * Označi posamezen klic kot preverjenega ali nepreverjenega.
 */
export function oznaciKlicPreverjen(sid: string, preverjen: boolean): void {
  if (typeof window === "undefined" || !sid) return;
  try {
    const { sidi, zadnjiOgled } = preberiPreverjeneKlice();
    if (preverjen) {
      sidi.add(sid);
    } else {
      sidi.delete(sid);
    }
    localStorage.setItem(KLJUC_PREVERJENI_KLICI, JSON.stringify(Array.from(sidi)));
    window.dispatchEvent(new CustomEvent(DOGODEK_PREVERJENI_KLICI, { detail: { sid, preverjen, zadnjiOgled } }));
  } catch (e) {
    console.error("Napaka pri shranjevanju preverjenega klica:", e);
  }
}

/**
 * Označi naštete klice kot preverjene z enim klikom. Brez časovne meje: klic, ki ga telefon odda pozneje, lastnik še ni videl in ostane nov.
 */
export function oznaciVseKlicePreverjene(calls: CallSession[]): void {
  if (typeof window === "undefined") return;
  try {
    const { sidi } = preberiPreverjeneKlice();
    for (const c of calls) {
      if (c.callSid) sidi.add(c.callSid);
    }
    localStorage.setItem(KLJUC_PREVERJENI_KLICI, JSON.stringify(Array.from(sidi)));
    localStorage.removeItem(KLJUC_OGLED_KLICEV);
    window.dispatchEvent(new CustomEvent(DOGODEK_PREVERJENI_KLICI, { detail: { vse: true } }));
  } catch (e) {
    console.error("Napaka pri označevanju vseh klicev:", e);
  }
}

const zaStreznik = () => {
  const { sidi, zadnjiOgled } = preberiPreverjeneKlice();
  return { sidi: [...sidi], ogled: zadnjiOgled };
};

// šteje lokalne zapise: odgovor strežnika, ki pride po novi oznaki, je zastarel
let zapisov = 0;

// zaporedno pošiljanje: starejši klik ne sme prepisati novejšega stanja na strežniku
let vrstaPosiljanja: Promise<void> = Promise.resolve();
function posljiStrezniku(): Promise<void> {
  vrstaPosiljanja = vrstaPosiljanja.then(async () => {
    try {
      const { preverjeniKliciFn } = await import("./functions.ts");
      await preverjeniKliciFn({ data: { novo: zaStreznik() } });
    } catch {
      /* brez strežnika ostane samo v brskalniku */
    }
  });
  return vrstaPosiljanja;
}

/** Strežnik je glavni (preživi menjavo vrat); če ga še ni, dobi, kar ima brskalnik. */
async function uskladiSStreznikom(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const { preverjeniKliciFn } = await import("./functions.ts");
    const prej = zapisov;
    const s = await preverjeniKliciFn({ data: {} });
    if (prej !== zapisov) return;
    if (!s) {
      const moje = zaStreznik();
      if (moje.sidi.length || moje.ogled) await posljiStrezniku();
      return;
    }
    localStorage.setItem(KLJUC_PREVERJENI_KLICI, JSON.stringify(s.sidi));
    if (s.ogled) localStorage.setItem(KLJUC_OGLED_KLICEV, s.ogled);
    else localStorage.removeItem(KLJUC_OGLED_KLICEV);
  } catch {
    /* brez strežnika velja brskalnik */
  }
}

/**
 * Reaktivni React hook za upravljanje in spremljanje preverjenih klicev v vseh komponentah.
 */
export function usePreverjeniKlici(calls: CallSession[] = []) {
  const [stanje, setStanje] = useState<StanjePreverjenihKlicev>(() => preberiPreverjeneKlice());

  const osvezi = useCallback(() => {
    setStanje(preberiPreverjeneKlice());
  }, []);

  useEffect(() => {
    void uskladiSStreznikom().then(osvezi);
    osvezi();
    const obPosodobitvi = () => osvezi();
    window.addEventListener(DOGODEK_PREVERJENI_KLICI, obPosodobitvi);
    window.addEventListener("storage", obPosodobitvi);
    return () => {
      window.removeEventListener(DOGODEK_PREVERJENI_KLICI, obPosodobitvi);
      window.removeEventListener("storage", obPosodobitvi);
    };
  }, [osvezi]);

  const jePreverjen = useCallback(
    (call: CallSession) => jeKlicPreverjen(call, stanje),
    [stanje]
  );

  const nepreverjeniCount = useMemo(() => {
    return steviloNepreverjenih(calls, stanje);
  }, [calls, stanje]);

  const oznaci = useCallback((sid: string, preverjen: boolean) => {
    // časovna meja iz prejšnjih različic bi klic takoj spet označila: zamenjajo jo našteti klici
    if (!preverjen && stanje.zadnjiOgled) oznaciVseKlicePreverjene(calls.filter((c) => jeKlicPreverjen(c, stanje)));
    oznaciKlicPreverjen(sid, preverjen);
    setStanje(preberiPreverjeneKlice());
    zapisov++;
    void posljiStrezniku();
  }, [calls, stanje]);

  const oznaciVse = useCallback(() => {
    oznaciVseKlicePreverjene(calls);
    setStanje(preberiPreverjeneKlice());
    zapisov++;
    void posljiStrezniku();
  }, [calls]);

  return {
    stanje,
    jePreverjen,
    nepreverjeniCount,
    oznaciKlic: oznaci,
    oznaciVseKlice: oznaciVse,
  };
}
