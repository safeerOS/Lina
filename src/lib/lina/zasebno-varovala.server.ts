/**
 * S7 (lastnik 14. 12. 2026): branje nastavitev izbire in varovala zasebnosti v lahkem modulu, da poti klica (tajnica) ne uvozijo
 * modulov asistentke in GitHuba (preizkusa grafa uvozov). izbira-mozganov.server.ts vse ponovno izvozi.
 */
import { jePrednastavitev, jeStopnja, type Prednastavitev, type Stopnja } from "./izbira-mozganov.ts";
import { readJsonFile, resolveDataDir } from "./store.server.ts";
import { normirajNaslov } from "./lastni-streznik.ts";

export const NASTAVITVE_IZBIRE = "izbira-mozganov.json";

/** veriga = NALOGA-95: lastnikov vrstni red preklopa ob izpadu ponudnika (id kandidatov; filtriran ob vsakem branju). */
export type Nastavitve = { samodejno: boolean; sodelovanje?: boolean; zasebnoLokalno?: boolean; klicTajniceVOblak?: boolean; sprejemTwilioObZasebnem?: false; vprasajZasebno?: true; prvi: Partial<Record<Stopnja, string>>; veriga?: string[]; prednastavitev?: Exclude<Prednastavitev, "uravnotezeno"> };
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
  return razsifrirajIzbiro(d);
}

/** 4/Z1: edini razčlenjevalec surovih nastavitev — uporabljata ga nastavitveIzbire IN varovalo (izbiraZaVarvalo), tako varovalo ne naredi
 *  drugega branja, ki bi ob napaki tiho vrnilo privzeto (fail-open brez pravila). */
function razsifrirajIzbiro(d: unknown): Nastavitve {
  if (d === null) return { samodejno: true, prvi: {} };
  if (typeof d !== "object" || Array.isArray(d)) return { samodejno: false, prvi: {} };
  const o = d as { samodejno?: unknown; sodelovanje?: unknown; zasebnoLokalno?: unknown; klicTajniceVOblak?: unknown; sprejemTwilioObZasebnem?: unknown; vprasajZasebno?: unknown; prvi?: unknown; prednastavitev?: unknown };
  const prvi: Partial<Record<Stopnja, string>> = {};
  if (o.prvi && typeof o.prvi === "object") {
    for (const [s, v] of Object.entries(o.prvi as Record<string, unknown>)) if (jeStopnja(s) && typeof v === "string" && v.length <= 120) prvi[s] = v;
  }
  const veriga = veljavnaVeriga((o as { veriga?: unknown }).veriga);
  return { samodejno: o.samodejno !== false, ...(o.sodelovanje === true ? { sodelovanje: true } : {}), ...(o.zasebnoLokalno === true ? { zasebnoLokalno: true } : {}), ...(o.klicTajniceVOblak === true ? { klicTajniceVOblak: true } : {}), ...(o.sprejemTwilioObZasebnem === false ? { sprejemTwilioObZasebnem: false as const } : {}), ...(o.vprasajZasebno === true ? { vprasajZasebno: true as const } : {}), prvi, ...(veriga.length ? { veriga } : {}), ...(jePrednastavitev(o.prednastavitev) && o.prednastavitev !== "uravnotezeno" ? { prednastavitev: o.prednastavitev } : {}) };
}

/**
 * S7: ob vklopljenem pravilu »zasebno samo lokalno« zasebna vsebina (sporocila klicateljev, glas, osebno razumevanje) NE gre ponudniku
 * v oblaku; lokalni (custom) smé. Napaka branja nastavitev = blokiraj (fail closed).
 */
/** Za varovala: pokvarjena datoteka nastavitev je napaka (nastavitveIzbire jo tiho zamenja s privzetim = fail-open). */
async function izbiraZaVarovalo(dir: string | undefined): Promise<Nastavitve> {
  const d = await readJsonFile<unknown>(resolveDataDir(dir), NASTAVITVE_IZBIRE);
  if (d !== null && (typeof d !== "object" || Array.isArray(d))) throw new Error("pokvarjene nastavitve izbire");
  // neznana vrednost stikala zasebnosti (ne true/false) = pokvarjeno, nikoli tiho »izklopljeno« (opazanje 0307)
  for (const k of ["zasebnoLokalno", "vprasajZasebno"] as const) {
    const v = d === null ? undefined : (d as Record<string, unknown>)[k];
    if (v !== undefined && typeof v !== "boolean") throw new Error("pokvarjene nastavitve izbire");
  }
  return razsifrirajIzbiro(d);
}

/**
 * S7, lastnik 14. 12. 2026, nacin za zasebno vsebino: »nikoli« = pravilo zasebnoLokalno (blokira, ne vprasa); »vprasaj« = pravilo
 * izklopljeno in vprasajZasebno (vprasa enkrat na nalogo, odgovor velja za to nalogo); »samodejno« = oboje izklopljeno.
 * Pokvarjena datoteka = »nikoli« (fail-closed).
 */
export type NacinZasebnega = "nikoli" | "vprasaj" | "samodejno";
export async function nacinZasebnega(dir: string | undefined): Promise<NacinZasebnega> {
  return izbiraZaVarovalo(dir).then((n) => (n.zasebnoLokalno === true ? "nikoli" : n.vprasajZasebno === true ? "vprasaj" : "samodejno"), () => "nikoli" as const);
}

/** Naloga pogovora z asistentko (privolitev velja za ta pogovor do izteka ali spremembe nacina). */
export const NALOGA_POGOVORA = "pogovor";
export const TRAJANJE_PRIVOLITVE_MS = 12 * 3_600_000;
/** Privolitve samo v pomnilniku streznika: ponovni zagon = Lina vprasa znova (ne za vedno). Kljuc: podatkovna mapa + naloga. */
const privolitve = new Map<string, number>();
const kljucPrivolitve = (dir: string | undefined, naloga: string) => `${resolveDataDir(dir)}\n${naloga}`;
/** Klicati SAMO iz poti s preverjeno sejo lastnika (dovoliZasebnoZaPogovor); nikoli iz izida modela, orodja ali nastavitev. */
export function zabeleziPrivolitev(dir: string | undefined, naloga: string, zdaj = Date.now()): void {
  privolitve.set(kljucPrivolitve(dir, naloga), zdaj + TRAJANJE_PRIVOLITVE_MS);
}
/** Izbrise vse privolitve te podatkovne mape (ob spremembi nacina) ali samo privolitev ene naloge (»Nov pogovor«: NALOGA_POGOVORA). */
export function prekliciPrivolitve(dir: string | undefined, naloga?: string): void {
  if (naloga !== undefined) return void privolitve.delete(kljucPrivolitve(dir, naloga));
  const predpona = `${resolveDataDir(dir)}\n`;
  for (const k of [...privolitve.keys()]) if (k.startsWith(predpona)) privolitve.delete(k);
}
function imaPrivolitev(dir: string | undefined, naloga: string | undefined, zdaj = Date.now()): boolean {
  if (!naloga) return false;
  const k = kljucPrivolitve(dir, naloga);
  const do_ = privolitve.get(k);
  if (do_ === undefined) return false;
  if (do_ <= zdaj) { privolitve.delete(k); return false; }
  return true;
}

/**
 * Sme zasebna vsebina te naloge v oblak? Nacin se prebere ob VSAKEM klicu (pravilo, vklopljeno sredi naloge, velja takoj, tudi ob
 * privolitvi). Brez naloge (pot v ozadju, ni koga vprasati) v nacinu »vprasaj« ne.
 */
export async function zasebnoVOblakDovoljeno(dir: string | undefined, naloga?: string): Promise<boolean> {
  const nacin = await nacinZasebnega(dir);
  return nacin === "samodejno" || (nacin === "vprasaj" && imaPrivolitev(dir, naloga));
}

/** Je pravilo »zasebno samo lokalno« vklopljeno? Pokvarjena datoteka = da (fail-closed). */
export async function zasebnoPraviloVklopljeno(dir: string | undefined): Promise<boolean> {
  return izbiraZaVarovalo(dir).then((n) => n.zasebnoLokalno === true, () => true);
}

/** 4/Z3: lasten strežnik (»custom“) je izvzet iz zasebnega pravila SAMO, če je njegov naslov res lokalen (loopback/zasebni IP —
 *  ista razsodba kot normirajNaslov). Oddaljen (tuj https) ali neznan naslov ni dokazana lokalnost => blokira kot oblak (fail-closed). */
function jeLokalniCustom(naslov: string | null | undefined): boolean {
  if (typeof naslov !== "string" || !naslov) return false;
  const izid = normirajNaslov(naslov);
  return izid.ok && izid.lokalen;
}

/** 4/Z3: naslov custom (»lasten strežnik«) iz ponudniki.json — vir resnice (naslov je v cleartextu; šifriran ključ se ne bere).
 *  Brez zapisa/naslova/napaka branja => undefined => jeLokalniCustom false => oddaljen custom se obravnava kot oblak (fail-safe). */
async function customNaslovIzNastavitev(dir: string | undefined): Promise<string | undefined> {
  try {
    const p = await readJsonFile<{ ponudniki?: { custom?: { naslov?: unknown } } }>(resolveDataDir(dir), "ponudniki.json");
    const naslov = p?.ponudniki?.custom?.naslov;
    return typeof naslov === "string" ? naslov : undefined;
  } catch {
    return undefined;
  }
}

export async function zasebnoBlokiraOblak(dir: string | undefined, ponudnik: string, naloga?: string, naslov?: string | null): Promise<boolean> {
  // 4/Z3: lasten strežnik (custom) je izvzet SAMO, če je res lokalen (naslov kandidata ali ponudniki.json); oddaljen custom = kot oblak.
  if (ponudnik === "custom" && jeLokalniCustom(naslov ?? (await customNaslovIzNastavitev(dir)))) return false;
  return !(await zasebnoVOblakDovoljeno(dir, naloga));
}

/**
 * S7, lastnik 14. 12. 2026: Twilio je ob zasebnem pravilu nujni operater in je privzeto sprejet; lastnik ga izklopi s
 * sprejemTwilioObZasebnem: false (ostane samo SIP). Napaka branja nastavitev = zavrni (fail-closed kot ostala varovala).
 */
export async function zavrniTwilioObPravilu(dir: string | undefined): Promise<boolean> {
  return izbiraZaVarovalo(dir).then((n) => n.zasebnoLokalno === true && n.sprejemTwilioObZasebnem === false, () => true);
}

/** S7 (a), lastnik 14. 12. 2026: pravilo velja tudi za zive klice tajnice; edina izjema je izrecna nastavitev klicTajniceVOblak. */
export async function zasebnoBlokiraKlic(dir: string | undefined, ponudnik: string, naslov?: string | null): Promise<boolean> {
  // 4/Z3: lasten strežnik (custom) je izvzet SAMO, če je res lokalen; oddaljen custom = kot oblak (blokira ga pravilo za klice).
  if (ponudnik === "custom" && jeLokalniCustom(naslov ?? (await customNaslovIzNastavitev(dir)))) return false;
  return izbiraZaVarovalo(dir).then((n) => n.zasebnoLokalno === true && n.klicTajniceVOblak !== true, () => true);
}

/** NALOGA-95: lastnikov vrstni red verige (pokvarjena datoteka = privzeti red). */
export async function urejenaVeriga(dir?: string): Promise<string[]> {
  return (await nastavitveIzbire(dir)).veriga ?? [];
}

/** Posteno sporocilo poti, ki zasebnega ne poslje: pravilo ali nacin »vprasaj« na poti, ki ne zna vprasati za privolitev. */
export async function razlogZasebno(dir: string | undefined, kaj: string): Promise<string> {
  return (await nacinZasebnega(dir)) === "vprasaj"
    ? `Način »vprašaj«: ${kaj} ne pošiljam v oblak, ker tu ne morem vprašati za vašo privolitev. Dodaj »Lasten strežnik« ali v Nastavitvah izberi »samodejno«.`
    : `Zasebno pravilo je vklopljeno: ${kaj} ne pošiljam v oblak. Dodaj »Lasten strežnik« ali izklopi pravilo v Nastavitvah.`;
}
