/**
 * Izbira mozganov po zahtevnosti naloge (lastnik 29. 11. 2026, NALOGA-42: »Imam vnešenih več api lina naj lahko preklaplja med
 * njimi glede na zahtevnost naloge«). Cista logika brez diska in omrezja; enaka pravila v Kotlinu (samostojna/IzbiraMozganov.kt),
 * skupni vektorji v obeh preizkusih.
 *
 * Razvrstitev odloca SAMO lastnikovo besedilo in strukturni znaki (vrsta naloge, orodja) - nikoli zgodovina, priponke ali izid
 * orodij (to lahko napise tretji). Kjer pravila ne odlocijo, velja »srednje« brez klica modela.
 */
import { jeBrezplacenModel, type BrainProvider } from "./types.ts";

export const STOPNJE = ["preprosto", "srednje", "zahtevno"] as const;
export type Stopnja = (typeof STOPNJE)[number];
export const jeStopnja = (v: unknown): v is Stopnja => typeof v === "string" && (STOPNJE as readonly string[]).includes(v);

export type OpisNaloge = {
  /** Samo lastnikovo besedilo (ne zgodovina, ne priponke). */
  besedilo: string;
  /** Naloga z orodji (orkestrator, Lina-Kernel, programiranje). */
  vrsta?: "pogovor" | "orodja";
};

export type Razvrstitev = { stopnja: Stopnja; razlog: string };

/** Vzorec na zacetku besede (JS \b ne pozna sumnikov). */
const beseda = (vzorec: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${vzorec})`, "iu");

const ZAHTEVNO = beseda(
  "programir|sprogramir|kod[aoie]\\b|izvorn|funkcij|skript|hrošč|razhrošč|bug|debug|popravi napak|napak[ao]? v (kodi|programu|aplikaciji)|" +
    "varnostn|ranljiv|refaktor|arhitektur|implementir|načrt (večjega|projekta|celotnega|dela|aplikacije)|" +
    "typescript|javascript|python|kotlin|sql\\b|regex|code\\b|refactor|security|vulnerab|architect|implement",
);
const SREDNJE = beseda(
  "napiši|sestavi|pripravi|razišči|raziskaj|primerjaj|analiz|oceni|predlagaj|načrtuj|korak|e-?pošt|e-?mail|pismo|članek|poročil|objav|" +
    "write|draft|research|compare|analy|plan\\b|steps|report|article|letter",
);
const POZDRAV = /^(živjo|zdravo|hej|hvala|lp|dober dan|dobro jutro|dober večer|ok|okej|hi|hello|hey|thanks|thank you|good morning)\b[\s!.,?]*$/iu;
const PREVOD_POVZETEK = beseda("prevedi|prevod|povzemi|povzetek|translate|summari[sz]e|summary");

/** Meje dolzine (znaki lastnikovega besedila). */
export const KRATKO = 120;
export const KRATEK_POVZETEK = 1500;
export const DOLGO = 6000;

export function razvrstiZahtevnost(opis: OpisNaloge): Razvrstitev {
  const t = (typeof opis.besedilo === "string" ? opis.besedilo : "").trim();
  if (opis.vrsta === "orodja") return { stopnja: "zahtevno", razlog: "orodja" };
  if (ZAHTEVNO.test(t)) return { stopnja: "zahtevno", razlog: "kljucne-besede" };
  if (t.length > DOLGO) return { stopnja: "zahtevno", razlog: "dolzina" };
  if (POZDRAV.test(t)) return { stopnja: "preprosto", razlog: "pozdrav" };
  if (PREVOD_POVZETEK.test(t)) return t.length <= KRATEK_POVZETEK ? { stopnja: "preprosto", razlog: "prevod-povzetek" } : { stopnja: "srednje", razlog: "dolzina" };
  if (SREDNJE.test(t)) return { stopnja: "srednje", razlog: "kljucne-besede" };
  if (t.length <= KRATKO) return { stopnja: "preprosto", razlog: "kratko" };
  return { stopnja: "srednje", razlog: "privzeto" };
}

/**
 * Relativna moc in cena modela (1 = najmanj, 4 = najvec; brezplacni cena 0). Vir: poimenovanje druzin pri ponudnikih (Anthropic
 * haiku < sonnet < opus, Google flash-lite < flash < pro, OpenAI/xAI mini/nano/fast) in PRIPOROCENI_MODELI v types.ts, 29. 11. 2026.
 * shortcut: red iz imena, NE cena iz cenika (cenik iz seje ni dosegljiv) - neznan model je na sredini; ce lastnik zeli tocno ceno,
 * tabela s ceniki z datumom in virom.
 */
export type Ocena = { moc: number; cena: number };

/** NALOGA-77: moc lokalnih mozganov Line iz meritve ob namestitvi (lokalni-mozgani.server.ts), ne iz imena. null = ni meritve. */
let mocLokalnih: number | null = null;
export const ALIAS_LOKALNIH = "lina-lokalni";
export function nastaviMocLokalnih(moc: number | null): void {
  mocLokalnih = moc === null ? null : Math.max(1, Math.min(4, Math.round(moc)));
}

/** Stevilcna generacija modela iz imena (npr. gemini-4-neon -> 4, gemini-3.8-flash -> 3.8, claude-opus-5-5 -> 5.5). */
export function generacijaModela(model: string): number {
  const m = model.toLowerCase();
  const ver =
    /(?:gemini|gpt|grok|o|qwen|llama|deepseek)[-_ ]?(\d+(?:[.-]\d+)?)/i.exec(m) ??
    /(?:opus|sonnet|haiku)[-_ ]?(\d+(?:[.-]\d+)?)/i.exec(m);
  if (!ver) return 0;
  const n = Number.parseFloat(ver[1]!.replace("-", "."));
  return Number.isFinite(n) ? n : 0;
}

export function oceniModel(provider: BrainProvider, model: string): Ocena {
  // Lokalni mozgani: brez meritve najsibkejsi (ne ugibamo moci iz imena), cena 0 (tece na uporabnikovem racunalniku).
  if (provider === "custom" && model === ALIAS_LOKALNIH) return { moc: mocLokalnih ?? 1, cena: 0 };
  const m = model.toLowerCase();
  if (jeBrezplacenModel(model)) return { moc: 1, cena: 0 };
  if (/opus|(^|[-/.])pro($|[-/.])|ultra|-max($|-)/.test(m)) return { moc: 4, cena: 4 };
  if (/(^|[-/.:])(lite|mini|nano|haiku|small|fast)($|[-/.:])/.test(m)) return { moc: 1, cena: 1 };
  // NALOGA-48: stevilo parametrov v imenu je sibek kazalnik (Hoffmann in sod. 2022, Chinchilla, razd. 4: 70B premaga 280B);
  // samo majhen model (< 15B) je sibek, vecji (70b, 235b) ni »najsibkejsi« - gre na sredino kot neznan.
  const milijard = /(?:^|[-/.:])(\d+(?:\.\d+)?)b(?:$|[-/.:])/.exec(m);
  if (milijard && Number(milijard[1]) < 15) return { moc: 1, cena: 1 };
  // Gemini 4+ (npr. gemini-4-neon, gemini-4-hydrogen) ima prednost pred Gemini 3; Gemini 4 flash je mocnejsi od Gemini 3 flash
  if (/(?:^|\/)gemini-(?:[4-9]|[1-9]\d)/.test(m)) {
    return /flash/.test(m) ? { moc: 3, cena: 2 } : { moc: 4, cena: 4 };
  }
  if (/flash/.test(m)) return { moc: 2, cena: 1 };
  if (/sonnet/.test(m)) return { moc: 3, cena: 3 };
  if (provider === "omniroute" && m === "auto") return { moc: 2, cena: 1 };
  return { moc: 2, cena: 2 };
}

/**
 * Naloga 69 (N54-4): rok glavnega klica pogovora po moci modela. Meritev 54 (gemini-3.1-pro-preview, 52 pogovornih klicev): mediana
 * 8-11 s, p90 12,8 s med uspelimi, 3 od 42 odrezani pri 25 s. Mocni modeli (moc >= 3, razmisljanje) dobijo 60 s, ostali privzetih 25 s.
 */
export const ROK_POGOVORA_MOCNEGA_MS = 60_000;
export function rokPogovora(provider: BrainProvider, model: string): number | undefined {
  return oceniModel(provider, model).moc >= 3 ? ROK_POGOVORA_MOCNEGA_MS : undefined;
}

export type Kandidat = { provider: BrainProvider; model: string; oznaka?: string };
export const idKandidata = (k: Pick<Kandidat, "provider" | "model">) => `${k.provider}|${k.model}`;

/** Najnizja moc, ki se steje kot stopnja (za nadomestek: »iste ali visje stopnje«). */
export const najmanjsaMoc: Record<Stopnja, number> = { preprosto: 1, srednje: 2, zahtevno: 3 };

/**
 * Vrstni red kandidatov za stopnjo: preprosto = najcenejsi, zahtevno = najmocnejsi, srednje = najcenejsi z mocjo vsaj 2.
 * [prvi] = lastnikova izbira v nastavitvah (id kandidata), gre na zacetek, ce je med kandidati. Stabilno (enaki ostanejo v vrstnem redu).
 */
export function vrstniRed<K extends Kandidat>(stopnja: Stopnja, kandidati: readonly K[], prvi?: string): K[] {
  const z = kandidati.map((k, i) => ({ k, i, o: oceniModel(k.provider, k.model), gen: generacijaModela(k.model) }));
  const primerjaj = (a: (typeof z)[number], b: (typeof z)[number]): number => {
    if (stopnja === "preprosto") return a.o.cena - b.o.cena || a.o.moc - b.o.moc || b.gen - a.gen || a.i - b.i;
    if (stopnja === "zahtevno") return b.o.moc - a.o.moc || a.o.cena - b.o.cena || b.gen - a.gen || a.i - b.i;
    const da = a.o.moc >= 2 ? 0 : 1;
    const db = b.o.moc >= 2 ? 0 : 1;
    return da - db || a.o.cena - b.o.cena || b.o.moc - a.o.moc || b.gen - a.gen || a.i - b.i;
  };
  const red = z.sort(primerjaj).map((x) => x.k);
  const j = prvi ? red.findIndex((k) => idKandidata(k) === prvi) : -1;
  if (j > 0) red.unshift(...red.splice(j, 1));
  return red;
}

/**
 * Prednastavitve izbire (lastnikova zamisel iz Agent Zero, MIT, samo zamisel): en klik spremeni, kako Lina izbira med kandidati.
 * uravnotezeno = natanko vrstniRed (privzeto). Zasebnost se ne obide: prednastavitev dobi kandidate SELE po filtru zasebnosti.
 * [prvi] (lastnikova izbira za stopnjo) ostane prva pri vseh, pri »lokalno« samo, ce je lokalna.
 */
export const PREDNASTAVITVE = ["uravnotezeno", "hitro", "varcno", "lokalno", "najmocnejse"] as const;
export type Prednastavitev = (typeof PREDNASTAVITVE)[number];
export const jePrednastavitev = (v: unknown): v is Prednastavitev => typeof v === "string" && (PREDNASTAVITVE as readonly string[]).includes(v);

/** Lokalni kandidat = lasten streznik (enako kot jeLokalniMozgan v izbira-mozganov.server.ts). */
const jeLokalniKandidat = (k: Kandidat) => k.provider === "custom";

/** Vrstni red po prednastavitvi; »lokalno« brez lokalnega kandidata vrne [] (klicatelj pove razlog in izbere nadomestni red). */
export function vrstniRedPrednastavitve<K extends Kandidat>(p: Prednastavitev, stopnja: Stopnja, kandidati: readonly K[], prvi?: string): K[] {
  if (p === "najmocnejse") return vrstniRed("zahtevno", kandidati, prvi);
  if (p === "lokalno") return vrstniRed(stopnja, kandidati.filter(jeLokalniKandidat), prvi);
  if (p === "uravnotezeno") return vrstniRed(stopnja, kandidati, prvi);
  const meja = najmanjsaMoc[stopnja];
  const z = kandidati.map((k, i) => ({ k, i, o: oceniModel(k.provider, k.model), gen: generacijaModela(k.model) }));
  const red = z
    .sort((a, b) => {
      const pod = Number(a.o.moc < meja) - Number(b.o.moc < meja);
      if (pod) return pod;
      // hitro: brez dolgega roka pogovora (moc < 3) prej, nato cenejsi in lazji; varcno: cenejsi, nato mocnejsi
      if (p === "hitro") return Number(a.o.moc >= 3) - Number(b.o.moc >= 3) || a.o.cena - b.o.cena || a.o.moc - b.o.moc || b.gen - a.gen || a.i - b.i;
      return a.o.cena - b.o.cena || b.o.moc - a.o.moc || b.gen - a.gen || a.i - b.i;
    })
    .map((x) => x.k);
  const j = prvi ? red.findIndex((k) => idKandidata(k) === prvi) : -1;
  if (j > 0) red.unshift(...red.splice(j, 1));
  return red;
}

/** Nadomestki: samo kandidati z vsaj tako mocjo kot prvi (nikoli tiho nizje). */
export function nadomestki<K extends Kandidat>(red: readonly K[]): K[] {
  if (!red.length) return [];
  const moc = oceniModel(red[0]!.provider, red[0]!.model).moc;
  return red.slice(1).filter((k) => oceniModel(k.provider, k.model).moc >= moc);
}

/** Napaka, ob kateri Lina poskusi naslednji kljuc: 429, porabljena kvota/dobroimetje, 5xx, casovna omejitev, potekla prijava Google (naloga 71). */
export function jePrehodnaNapaka(r: { ok: boolean; sporocilo?: string; vzrok?: string }): boolean {
  if (r.ok) return false;
  if (r.vzrok === "omejitev" || r.vzrok === "dobroimetje" || r.vzrok === "prijava") return true;
  const s = r.sporocilo ?? "";
  return /\(5\d\d\)|pravočasno|timed? ?out|aborted due to timeout|ni dosegljiv/i.test(s);
}

/** Kratek opis prehodne napake za lastnika in dnevnik (brez stevilke statusa in brez besedila ponudnika). */
export function opisPrehodne(r: { sporocilo?: string; vzrok?: string }): string {
  if (r.vzrok === "omejitev") return "dosežena omejitev zahtevkov";
  if (r.vzrok === "dobroimetje") return "porabljena kvota ali ni dobroimetja";
  if (r.vzrok === "vhod") return "vhod je prevelik za model";
  if (r.vzrok === "model" || r.vzrok === "nepodprto") return "model ne obstaja ali te zahteve ne podpira";
  if (r.vzrok === "prijava") return "prijava v Google ni veljavna - čakam, da se znova prijavite (Nastavitve → Možgani → »Prijava z Google«)";
  if (/\(5\d\d\)/.test(r.sporocilo ?? "")) return "strežnik ponudnika ne odgovarja";
  return "ponudnik ni odgovoril pravočasno";
}
