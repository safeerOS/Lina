/**
 * E0h (cuvaj): preverjanje podpisane zahteve za zagon Line (budenje racunalnika zaupane naprave). SAMO logika in preizkusi;
 * storitve systemd se NE namesca (sprememba stanja naprave potrebuje lastnikovo izrecno »da«). Zasnova je predlog, ni dogovorjena.
 *
 * Zahteva: { naprava, cas (ms), nonce, podpis } kjer je podpis HMAC-SHA256(kljucNaprave, `${naprava}.${cas}.${nonce}`) v hex.
 * Zavrnjeno: neznana ali nezaupana naprava, napacen podpis, potekla (ali prihodnja) zahteva, ponovljen nonce, ze tecoca instanca.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const ROK_ZAHTEVE_MS = 60_000;
export const NAJVEC_NONCEV = 1000;

export type ZahtevaBudjenja = { naprava: string; cas: number; nonce: string; podpis: string };
export type ZaupanaNaprava = { id: string; kljuc: string; zaupana: boolean };
export type OdlocitevBudjenja = { ok: true; zazeni: boolean } | { ok: false; razlog: "oblika" | "neznana-naprava" | "nezaupana" | "podpis" | "potekla" | "ponovitev" };

export const podpisiZahtevo = (kljuc: string, naprava: string, cas: number, nonce: string): string =>
  createHmac("sha256", kljuc).update(`${naprava}.${cas}.${nonce}`).digest("hex");

const jeZahteva = (z: unknown): z is ZahtevaBudjenja => {
  const o = z as Partial<ZahtevaBudjenja> | null;
  return !!o && typeof o.naprava === "string" && o.naprava.length > 0 && o.naprava.length <= 80 && typeof o.cas === "number" && Number.isFinite(o.cas)
    && typeof o.nonce === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(o.nonce) && typeof o.podpis === "string" && /^[a-f0-9]{64}$/.test(o.podpis);
};

/**
 * Odloci, ali zahteva sme zagnati Lino. `videniNonci` je pomnilnik ze uporabljenih (Set; klicatelj ga drzi); `instancaTece` = Lina ze tece
 * (ena instanca: zahteva je veljavna, a se ne zazene druga). Nonce se zabelezi samo pri veljavni zahtevi.
 */
export function odlociBudjenje(
  zahteva: unknown,
  naprave: ReadonlyArray<ZaupanaNaprava>,
  videniNonci: Set<string>,
  instancaTece: boolean,
  zdaj = Date.now(),
): OdlocitevBudjenja {
  if (!jeZahteva(zahteva)) return { ok: false, razlog: "oblika" };
  const n = naprave.find((x) => x.id === zahteva.naprava);
  if (!n) return { ok: false, razlog: "neznana-naprava" };
  if (!n.zaupana) return { ok: false, razlog: "nezaupana" };
  const pricakovan = Buffer.from(podpisiZahtevo(n.kljuc, zahteva.naprava, zahteva.cas, zahteva.nonce), "hex");
  const dobljen = Buffer.from(zahteva.podpis, "hex");
  if (pricakovan.length !== dobljen.length || !timingSafeEqual(pricakovan, dobljen)) return { ok: false, razlog: "podpis" };
  if (Math.abs(zdaj - zahteva.cas) > ROK_ZAHTEVE_MS) return { ok: false, razlog: "potekla" };
  const kljucNonca = `${zahteva.naprava}|${zahteva.nonce}`;
  if (videniNonci.has(kljucNonca)) return { ok: false, razlog: "ponovitev" };
  videniNonci.add(kljucNonca);
  if (videniNonci.size > NAJVEC_NONCEV) videniNonci.delete(videniNonci.values().next().value as string);
  return { ok: true, zazeni: !instancaTece };
}
