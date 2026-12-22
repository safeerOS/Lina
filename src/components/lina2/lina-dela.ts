/**
 * Kartica »Lina dela« na Domovu (skica lastnika 20. 12. 2026). Cista logika: stanje zanke na Lininem zaslonu -> nacin kartice, znacka
 * stanja, korak in seznam gumbov. Gumbe z zetonom zgradi NadzorZanke (ena instanca, v doku); kartica jih samo razporedi (lina-dela.tsx).
 * »Premor« iz skice ni med gumbi: streznik pozna ustavi / dovoli / zavrni / nadaljuj / naredil_sem / zapri_zaslon, premora ne.
 */
import type { DeloNalog } from "../../lib/lina/seje.ts";
import { stanjeZanke, type StanjeDela } from "./stanje-dela.ts";

export type NacinKartice = "neznano" | "miruje" | "dela" | "potrditev" | "polovica" | "caka_tebe" | "konec" | "naloga";
export type GumbKartice = "zaslon" | "ustavi" | "potek" | "dovoli" | "zavrni" | "nadaljuj" | "naredil_sem" | "zapri_zaslon" | "skrij" | "odpri" | "ustavi_nalogo";

const ODGOVOR: Record<string, { nacin: NacinKartice; gumbi: GumbKartice[] }> = {
  caka_potrditev: { nacin: "potrditev", gumbi: ["dovoli", "zavrni"] },
  polovica: { nacin: "polovica", gumbi: ["nadaljuj"] },
  caka_tebe: { nacin: "caka_tebe", gumbi: ["naredil_sem"] },
};
const KONEC = new Set(["koncano", "ustavljeno", "napaka"]);

export function stanjeKartice(st: { faza: string; korak?: unknown; najvec?: unknown } | null, koncanViden: boolean, naloge: DeloNalog | null = null): {
  nacin: NacinKartice;
  stanje: StanjeDela;
  gumbi: GumbKartice[];
  /** pravi korak in meja korakov s streznika; null, ko ju ni (nikoli izmisljen delez) */
  korak: { k: number; n: number } | null;
} {
  // C6: naloga orkestratorja, ko zanka na Lininem zaslonu ne tece (koncana zanka je ne skrije)
  if (naloge && naloge.caka + naloge.tece > 0 && !(st && (st.faza === "dela" || st.faza in ODGOVOR))) {
    return { nacin: "naloga", stanje: naloge.caka > 0 ? "caka" : "izvaja", gumbi: ["odpri", ...(naloge.ustavi ? (["ustavi_nalogo"] as const) : []), "zaslon"], korak: null };
  }
  if (!st) return { nacin: "neznano", stanje: "pripravljena", gumbi: ["zaslon"], korak: null };
  const tece = st.faza === "dela" || st.faza in ODGOVOR;
  if (tece) {
    const odgovor = ODGOVOR[st.faza];
    const { korak: k, najvec: n } = st;
    const korak = typeof k === "number" && typeof n === "number" && Number.isFinite(k) && Number.isFinite(n) && k >= 1 && n >= 1 ? { k: Math.min(Math.floor(k), Math.floor(n)), n: Math.floor(n) } : null;
    return { nacin: odgovor?.nacin ?? "dela", stanje: stanjeZanke(st.faza), gumbi: [...(odgovor?.gumbi ?? []), "zaslon", "ustavi", "potek"], korak };
  }
  if (KONEC.has(st.faza) && koncanViden) return { nacin: "konec", stanje: stanjeZanke(st.faza), gumbi: ["zaslon", "zapri_zaslon", "skrij"], korak: null };
  return { nacin: "miruje", stanje: "pripravljena", gumbi: ["zaslon"], korak: null };
}
