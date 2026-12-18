/**
 * Lahek stevec porabe zetonov v pomnilniku za vse klice modelov (callProvider in callProviderZOrodji).
 * Zapisuje SAMO stevila zetonov, ponudnika, model, nacin in cas zadnjega klica — NIKOLI vsebine sporocil,
 * odgovorov, argumentov orodij ali kljucev. Izvoz posnetekPorabe() je pripravljen za vmesnik.
 * Komentarji so brez sumnikov.
 */
import type { BrainProvider } from "./types.ts";

export type PorabaZetonov = {
  /** Vhodni zetoni (prompt / input). */
  vhod: number;
  /** Izhodni zetoni (completion / output / candidates). */
  izhod: number;
  /** Predpomnjeni vhodni zetoni (cached / cache_read). */
  predpomnjeni: number;
  /** Zetoni, zapisani v predpomnilnik (Claude cache_creation_input_tokens), ce so prisotni. */
  zapisPredpomnilnika?: number;
};

export type NacinKlicaPorabe = "pogovor" | "orodja";

export type ZapisPorabe = {
  provider: BrainProvider;
  model: string;
  nacin: NacinKlicaPorabe;
  klici: number;
  vhod: number;
  izhod: number;
  predpomnjeni: number;
  zapisPredpomnilnika: number;
  zadnjiKlic: string;
};

export type PosnetekPorabe = {
  od: string;
  skupaj: {
    klici: number;
    vhod: number;
    izhod: number;
    predpomnjeni: number;
    zapisPredpomnilnika: number;
  };
  poModelu: ZapisPorabe[];
};

const NAJVEC_VRSTIC_PORABE = 200;

function jeObjekt(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Zgornja meja javljenih zetonov enega klica: noben kontekst ni tako velik; vec je pokvarjen ali podtaknjen zapis (vsota bi sla v Infinity). */
export const NAJVEC_JAVLJENIH_ZETONOV = 100_000_000;

// pregled 5: vrednost nad zgornjo mejo ni podatek (tudi stevec v pomnilniku bi sel v Infinity)
function nenegativnoCelo(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= NAJVEC_JAVLJENIH_ZETONOV ? Math.floor(v) : null;
}

/** Rezerva vhoda nad poslanimi znaki (oblika sporocil, posebni zetoni) in najvec izhoda enega klica (z razmislekom; Lina zahteva najvec 16384). */
export const REZERVA_VHODA = 1_000;
export const NAJVEC_IZHODA_KLICA = 64_000;

/**
 * Pregled 4: najvec zetonov, ki jih je klic s `znakov` znaki lahko porabil (najvec 1 zeton na znak + rezerva + izhod z razmislekom).
 * Ponudnik, ki za kratek klic javi 1e8, bi sicer izcrpal dnevno mejo (vsi placljivi klici do polnoci). Klic s priponkami ali zvokom
 * te meje nima (zetoni slike in zvoka niso v znakih).
 */
export const najvecStetih = (znakov: number): number => znakov + REZERVA_VHODA + NAJVEC_IZHODA_KLICA;

/**
 * S5: ali je javljena poraba sploh mogoca za klic, ki je nosil `znakov` znakov (vhod in izhod). Ponudnik, ki javlja 1/1 ali 1e308,
 * ne sme dolocati meje zetonov: neverjeten zapis klicatelj zamenja z lastno oceno (4 znaki = 1 zeton).
 * Spodnja meja je sestnajstina znakov. Merita se samo vhod in izhod, torej to, kar klicatelj tudi steje: predpomnjenega dela ni
 * mogoce preveriti in bi z njim poraba 1/1 postala »verjetna« (slepi pregled 8. 12. 2026). Posledica: Claude, ki javi vhod brez
 * predpomnjenega dela, se steje po lastni oceni celega poslanega vhoda.
 * shortcut: ponudnik, ki javlja ravno sestnajstino, steje ~4x manj od lastne ocene; ce se to pokaze, dvigni delitelj po meritvi.
 */
export function verjetnaPoraba(u: { vhod: unknown; izhod: unknown } | null | undefined, znakov: number): boolean {
  if (!u) return false;
  const deli = [u.vhod, u.izhod];
  if (!deli.every((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= NAJVEC_JAVLJENIH_ZETONOV)) return false;
  return deli.reduce((a, b) => a + b, 0) >= Math.ceil(znakov / 16);
}

/**
 * Razbere porabo zetonov iz surovega JSON odgovora ponudnika:
 * - Gemini / Vertex: usageMetadata { promptTokenCount, candidatesTokenCount, cachedContentTokenCount }
 * - OpenAI-zdruzljivi (OpenAI, Grok, OpenRouter, OmniRoute, custom): usage { prompt_tokens, completion_tokens, prompt_tokens_details.cached_tokens }
 * - Claude: usage { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens }
 * Vrne null, ce odgovor ne vsebuje polja usage/usageMetadata.
 */
export function razberiPorabo(json: unknown): PorabaZetonov | null {
  if (!jeObjekt(json)) return null;

  if (jeObjekt(json.usageMetadata)) {
    const m = json.usageMetadata;
    const vhod = nenegativnoCelo(m.promptTokenCount);
    const izhod = nenegativnoCelo(m.candidatesTokenCount);
    // pregled 0.2.37 #7: zetoni razmisleka (Gemini 2.5+) so zaracunani kot izhod, v candidatesTokenCount pa jih ni
    const razmislek = nenegativnoCelo(m.thoughtsTokenCount);
    const predpomnjeni = nenegativnoCelo(m.cachedContentTokenCount);
    if (vhod === null && izhod === null && predpomnjeni === null && razmislek === null) return null;
    return {
      vhod: vhod ?? 0,
      izhod: (izhod ?? 0) + (razmislek ?? 0),
      predpomnjeni: predpomnjeni ?? 0,
    };
  }

  if (jeObjekt(json.usage)) {
    const u = json.usage;
    const vhod = nenegativnoCelo(u.prompt_tokens) ?? nenegativnoCelo(u.input_tokens);
    const izhod = nenegativnoCelo(u.completion_tokens) ?? nenegativnoCelo(u.output_tokens);
    const podrobnosti = jeObjekt(u.prompt_tokens_details) ? u.prompt_tokens_details : null;
    const predpomnjeni =
      nenegativnoCelo(u.cache_read_input_tokens) ??
      nenegativnoCelo(podrobnosti?.cached_tokens) ??
      nenegativnoCelo(u.cached_tokens);
    const zapis = nenegativnoCelo(u.cache_creation_input_tokens);
    if (vhod === null && izhod === null && predpomnjeni === null && zapis === null) return null;
    // pregled 0.2.37 #7: Claude (input_tokens) predpomnjenih in zapisanih zetonov ne steje v input_tokens; OpenAI (prompt_tokens) jih ze
    const claude = nenegativnoCelo(u.prompt_tokens) === null && nenegativnoCelo(u.input_tokens) !== null;
    const dodatek = claude ? (nenegativnoCelo(u.cache_read_input_tokens) ?? 0) + (zapis ?? 0) : 0;
    return {
      vhod: (vhod ?? 0) + dodatek,
      izhod: izhod ?? 0,
      predpomnjeni: predpomnjeni ?? 0,
      ...(zapis !== null && zapis > 0 ? { zapisPredpomnilnika: zapis } : {}),
    };
  }

  return null;
}

/** Varno razbere porabo iz JSON niza (vrne null, ce niz ni JSON ali nima polja usage). */
export function razberiPoraboIzBesedila(surovo: string): PorabaZetonov | null {
  try {
    return razberiPorabo(JSON.parse(surovo) as unknown);
  } catch {
    return null;
  }
}

let zacetekPorabe = new Date().toISOString();
const poKljucu = new Map<string, ZapisPorabe>();
/** Poraba vrstic, izrinjenih ob meji NAJVEC_VRSTIC_PORABE: ostane v skupni vsoti, da ta ne pade. */
let izrinjeno = { klici: 0, vhod: 0, izhod: 0, predpomnjeni: 0, zapisPredpomnilnika: 0 };

/**
 * Zabelezi porabo enega uspesnega klica v stevec v pomnilniku.
 * Brez polja poraba ne naredi nicesar. Nikoli ne shrani vsebine sporocil.
 */
export function zabeleziPorabo(
  provider: BrainProvider,
  model: string,
  poraba: PorabaZetonov | null | undefined,
  nacin: NacinKlicaPorabe = "pogovor",
  zdaj: Date = new Date(),
): void {
  if (!poraba) return;
  const vhod = nenegativnoCelo(poraba.vhod) ?? 0;
  const izhod = nenegativnoCelo(poraba.izhod) ?? 0;
  const predpomnjeni = nenegativnoCelo(poraba.predpomnjeni) ?? 0;
  const zapis = nenegativnoCelo(poraba.zapisPredpomnilnika) ?? 0;
  const cistModel = model.trim().slice(0, 80) || "neznan";
  const kljuc = `${provider}|${cistModel}|${nacin}`;
  const cas = zdaj.toISOString();

  const obstojec = poKljucu.get(kljuc);
  if (obstojec) {
    obstojec.klici += 1;
    obstojec.vhod += vhod;
    obstojec.izhod += izhod;
    obstojec.predpomnjeni += predpomnjeni;
    obstojec.zapisPredpomnilnika += zapis;
    obstojec.zadnjiKlic = cas;
    return;
  }

  if (poKljucu.size >= NAJVEC_VRSTIC_PORABE) {
    const najstarejsi = poKljucu.keys().next().value;
    if (najstarejsi !== undefined) {
      const z = poKljucu.get(najstarejsi)!;
      for (const k of Object.keys(izrinjeno) as Array<keyof typeof izrinjeno>) izrinjeno[k] += z[k];
      poKljucu.delete(najstarejsi);
    }
  }

  poKljucu.set(kljuc, {
    provider,
    model: cistModel,
    nacin,
    klici: 1,
    vhod,
    izhod,
    predpomnjeni,
    zapisPredpomnilnika: zapis,
    zadnjiKlic: cas,
  });
}

/** Nepromenljiv posnetek porabe zetonov za vmesnik (brez vsebine sporocil in brez kljucev). */
export function posnetekPorabe(): PosnetekPorabe {
  const poModelu: ZapisPorabe[] = [];
  const skupaj = { ...izrinjeno };
  for (const z of poKljucu.values()) {
    poModelu.push({ ...z });
    skupaj.klici += z.klici;
    skupaj.vhod += z.vhod;
    skupaj.izhod += z.izhod;
    skupaj.predpomnjeni += z.predpomnjeni;
    skupaj.zapisPredpomnilnika += z.zapisPredpomnilnika;
  }
  return { od: zacetekPorabe, skupaj, poModelu };
}

/** Ponastavi stevec porabe v pomnilniku. */
export function pocistiPorabo(zdaj: Date = new Date()): void {
  poKljucu.clear();
  izrinjeno = { klici: 0, vhod: 0, izhod: 0, predpomnjeni: 0, zapisPredpomnilnika: 0 };
  zacetekPorabe = zdaj.toISOString();
}
