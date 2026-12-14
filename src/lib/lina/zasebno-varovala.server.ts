/**
 * S7 (lastnik 14. 12. 2026): branje nastavitev izbire in varovala zasebnosti v lahkem modulu, da poti klica (tajnica) ne uvozijo
 * modulov asistentke in GitHuba (preizkusa grafa uvozov). izbira-mozganov.server.ts vse ponovno izvozi.
 */
import { jeStopnja, type Stopnja } from "./izbira-mozganov.ts";
import { readJsonFile, resolveDataDir } from "./store.server.ts";

export const NASTAVITVE_IZBIRE = "izbira-mozganov.json";

/** veriga = NALOGA-95: lastnikov vrstni red preklopa ob izpadu ponudnika (id kandidatov; filtriran ob vsakem branju). */
export type Nastavitve = { samodejno: boolean; sodelovanje?: boolean; zasebnoLokalno?: boolean; klicTajniceVOblak?: boolean; sprejemTwilioObZasebnem?: false; prvi: Partial<Record<Stopnja, string>>; veriga?: string[] };
export const NAJVEC_VERIGE = 40;
export const veljavnaVeriga = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length <= 120))].slice(0, NAJVEC_VERIGE) : [];

/** Ni datoteke = vklopljeno (lastnikova ideja). Pokvarjena datoteka = izklopljeno (kot pred nalogo 42). */
export async function nastavitveIzbire(dir?: string): Promise<Nastavitve> {
  const root = resolveDataDir(dir);
  let d: unknown;
  try {
    d = await readJsonFile<unknown>(root, NASTAVITVE_IZBIRE);
  } catch {
    return { samodejno: false, prvi: {} };
  }
  if (d === null) return { samodejno: true, prvi: {} };
  if (typeof d !== "object" || Array.isArray(d)) return { samodejno: false, prvi: {} };
  const o = d as { samodejno?: unknown; sodelovanje?: unknown; zasebnoLokalno?: unknown; klicTajniceVOblak?: unknown; sprejemTwilioObZasebnem?: unknown; prvi?: unknown };
  const prvi: Partial<Record<Stopnja, string>> = {};
  if (o.prvi && typeof o.prvi === "object") {
    for (const [s, v] of Object.entries(o.prvi as Record<string, unknown>)) if (jeStopnja(s) && typeof v === "string" && v.length <= 120) prvi[s] = v;
  }
  const veriga = veljavnaVeriga((o as { veriga?: unknown }).veriga);
  return { samodejno: o.samodejno !== false, ...(o.sodelovanje === true ? { sodelovanje: true } : {}), ...(o.zasebnoLokalno === true ? { zasebnoLokalno: true } : {}), ...(o.klicTajniceVOblak === true ? { klicTajniceVOblak: true } : {}), ...(o.sprejemTwilioObZasebnem === false ? { sprejemTwilioObZasebnem: false as const } : {}), prvi, ...(veriga.length ? { veriga } : {}) };
}

/**
 * S7: ob vklopljenem pravilu »zasebno samo lokalno« zasebna vsebina (sporocila klicateljev, glas, osebno razumevanje) NE gre ponudniku
 * v oblaku; lokalni (custom) smé. Napaka branja nastavitev = blokiraj (fail closed).
 */
/** Za varovala: pokvarjena datoteka nastavitev je napaka (nastavitveIzbire jo tiho zamenja s privzetim = fail-open). */
async function izbiraZaVarovalo(dir: string | undefined): Promise<Nastavitve> {
  const d = await readJsonFile<unknown>(resolveDataDir(dir), NASTAVITVE_IZBIRE);
  if (d !== null && (typeof d !== "object" || Array.isArray(d))) throw new Error("pokvarjene nastavitve izbire");
  return nastavitveIzbire(dir);
}

/** Je pravilo »zasebno samo lokalno« vklopljeno? Pokvarjena datoteka = da (fail-closed). */
export async function zasebnoPraviloVklopljeno(dir: string | undefined): Promise<boolean> {
  return izbiraZaVarovalo(dir).then((n) => n.zasebnoLokalno === true, () => true);
}

export async function zasebnoBlokiraOblak(dir: string | undefined, ponudnik: string): Promise<boolean> {
  if (ponudnik === "custom") return false;
  return izbiraZaVarovalo(dir).then((n) => n.zasebnoLokalno === true, () => true);
}

/**
 * S7, lastnik 14. 12. 2026: Twilio je ob zasebnem pravilu nujni operater in je privzeto sprejet; lastnik ga izklopi s
 * sprejemTwilioObZasebnem: false (ostane samo SIP). Napaka branja nastavitev = zavrni (fail-closed kot ostala varovala).
 */
export async function zavrniTwilioObPravilu(dir: string | undefined): Promise<boolean> {
  return izbiraZaVarovalo(dir).then((n) => n.zasebnoLokalno === true && n.sprejemTwilioObZasebnem === false, () => true);
}

/** S7 (a), lastnik 14. 12. 2026: pravilo velja tudi za zive klice tajnice; edina izjema je izrecna nastavitev klicTajniceVOblak. */
export async function zasebnoBlokiraKlic(dir: string | undefined, ponudnik: string): Promise<boolean> {
  if (ponudnik === "custom") return false;
  return izbiraZaVarovalo(dir).then((n) => n.zasebnoLokalno === true && n.klicTajniceVOblak !== true, () => true);
}

/** NALOGA-95: lastnikov vrstni red verige (pokvarjena datoteka = privzeti red). */
export async function urejenaVeriga(dir?: string): Promise<string[]> {
  return (await nastavitveIzbire(dir)).veriga ?? [];
}
