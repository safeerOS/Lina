import { createHash, randomUUID } from "node:crypto";
import { casCakanja } from "./ponovitev-koraka.ts";
import { JE_PREVELIK_VHOD } from "./preklop-ponudnikov.ts";
import { ADC_MANJKA, vertexAccessToken } from "./adc.server.ts";
import { glavaProjekta, jeNapakaPrijave } from "./google-prijava-stanje.ts";
import { ponoviKlicVertexa } from "./google-rezerva.server.ts";
import {
  filtrirajIzhod,
  imaNajdeneKategorije,
  ustvariStanjePsevdonimov,
  zdruziKategorije,
  type Kategorija,
} from "./izhodni-filter.ts";
import { zapisiDnevnikFiltra } from "./izhodni-filter.server.ts";
import { BREZPLACNI_PODATEK_TRETJIH, BREZPLACNI_SAMO_ASISTENTKA, DEFAULT_BRAIN_MODELS, DEFAULT_VERTEX_LOCATION, IME_PONUDNIKA, jeBrezplacenModel, jeTocnoBrezplacen, type BrainProvider } from "./types.ts";
import { zabeleziOdgovor } from "./meritve.server.ts";
import { topliFetch } from "./povezave.server.ts";
import { naslovKlica, OMNIROUTE_PRIVZETI_NASLOV, smePrekPrehoda, veljavenNaslovOmniroute, veljavenNaslovPrehoda, type PrehodNastavitve } from "./omniroute.ts";
import { prehodZaKlic } from "./omniroute.server.ts";
import { tujPoslusalec } from "./vrata-poslusalci.server.ts";
import { filtriranKonec, jeNaslovOpenAI, lastniOdgovor, lastniZahtevek, NAJMANJ_ZETONOV_LASTNI, nedokoncanKonec, normirajNaslov } from "./lastni-streznik.ts";
import { dodatnaPoljaZahtevka, razcleniXmlKliceOrodij, urediRezultateOrodij } from "./qwen4-orodja.ts";
import {
  najvecStetih,
  pocistiPorabo,
  posnetekPorabe,
  razberiPorabo,
  razberiPoraboIzBesedila,
  verjetnaPoraba,
  zabeleziPorabo,
  type PorabaZetonov,
  type PosnetekPorabe,
  type ZapisPorabe,
} from "./poraba-modelov.ts";

export { pocistiPorabo, posnetekPorabe, razberiPorabo, type PorabaZetonov, type PosnetekPorabe, type ZapisPorabe };

/**
 * NALOGA-85: dnevna meja porabe (meja-porabe.server.ts). Preizkus jo vklopi z mapo podatkov; sicer pod node:test ni aktivna,
 * da preizkusi z laznim fetch ne pisejo in ne berejo stevca v privzeti mapi podatkov.
 * shortcut: zaznava preizkusa po NODE_TEST_CONTEXT (node --test) in VITEST; ce bo vec vrst preizkusov, izrecna registracija ob zagonu streznika.
 */
let mapaPorabeZaPreizkus: string | null = null;
export function nastaviMapoPorabeZaPreizkus(dir: string | null): void {
  mapaPorabeZaPreizkus = dir;
}
function dnevnaMejaAktivna(): { dir?: string } | null {
  if (mapaPorabeZaPreizkus) return { dir: mapaPorabeZaPreizkus };
  return process.env.NODE_TEST_CONTEXT || process.env.VITEST ? null : {};
}

/** Zabelezi porabo uspesnega klica: stevec v pomnilniku in dnevni stevec (brez polja usage ocena 4 znaki = 1 zeton, kot orkestrator). */
function zabeleziKlic(provider: BrainProvider, model: string, poraba: PorabaZetonov | null, nacin: "pogovor" | "orodja", znakov: () => number, sPriponkami = false): void {
  zabeleziPorabo(provider, model, poraba, nacin);
  const dnevna = dnevnaMejaAktivna();
  if (!dnevna) return;
  // tocka 11: neverjetna javljena poraba (0/0, 1/1, 1e308) ne doloca dnevnega stevca - isto merilo kot orkestrator (S5);
  // pregled 4: verjetna poraba nad tem, kar je klic lahko porabil, se steje do zgornje meje (brez priponk in zvoka)
  const zetoni = poraba && verjetnaPoraba(poraba, znakov())
    ? Math.min(poraba.vhod + poraba.izhod, sPriponkami ? Infinity : najvecStetih(znakov()))
    : Math.ceil(znakov() / 4);
  void import("./meja-porabe.server.ts").then((m) => m.pristejDnevniPorabi(provider, model, zetoni, dnevna)).catch(() => undefined);
}

/** Pred novim klicem: dnevna meja dosezena (null = klic sme). Napaka = klic sme (meja ne sme ustaviti tajnice). */
async function zavrnitevMeje(provider: BrainProvider, model: string, vsebinaKlica: boolean): Promise<string | null> {
  const dnevna = dnevnaMejaAktivna();
  if (!dnevna || vsebinaKlica) return null;
  try {
    return await (await import("./meja-porabe.server.ts")).zavrnitevDnevneMeje(provider, model, false, dnevna);
  } catch {
    return null;
  }
}
const znakovKlica = (input: { text: string; system?: string }, odgovor: string) => input.text.length + (input.system?.length ?? 0) + odgovor.length;

/** Klici ponudnikov so omejeni, da obešena povezava ne drži tajnice. */
export const PROVIDER_TIMEOUT_MS = 25_000;
/** Branje priponk (video, daljsi PDF) traja dlje kot obrat pogovora; rok velja samo za klice s priponkami. */
export const PROVIDER_TIMEOUT_PRIPONKE_MS = 120_000;
/** Najvec znakov vhoda: privzeto 4000 (klici, kratek pogovor); besedilne priponke smejo vec. */
export const NAJVEC_ZNAKOV_VHODA = 100_000;
/** Naloga 96 (R3-16b): ena meja vhoda za vse poti (neposredno, prehod, lasten streznik) - prej sta prehod in lasten streznik tiho rezala na 4000. */
const mejaVhoda = (input: { najvecVhoda?: number }) =>
  Math.max(1, Math.min(NAJVEC_ZNAKOV_VHODA, Number.isFinite(input.najvecVhoda) ? Math.floor(input.najvecVhoda as number) : 4000));

let izhodniFilterZaPreizkus: typeof filtrirajIzhod | null = null;

/** Samo za preizkuse: zamenja izhodni filter v callProvider. Brez argumenta ali z null povrne privzetega. */
export function nastaviIzhodniFilterZaPreizkus(filter: typeof filtrirajIzhod | null = null): void {
  izhodniFilterZaPreizkus = filter;
}

export type ProviderCall = {
  provider: BrainProvider;
  model: string;
  key: string;
  text: string;
  system?: string;
  maxTokens?: number;
  /** Branje podatkov in odgovori iz virov: temperatura 0 pri modelih Gemini, ki jo se sprejmejo (drugi jo ze dobijo ali je nimajo). */
  natancno?: boolean;
  project?: string;
  location?: string;
  /** Naslov lastnega streznika (»custom«, samo pogovor z asistentko) ali prehoda OmniRoute (»omniroute«; brez njega shranjeni). */
  naslov?: string;
  /** Rok klica v ms. Privzeto 25 s; obrat telefonskega pogovora ima krajsega, da klic ne molci. */
  timeoutMs?: number;
  /** Naloga 69: zgornja meja roka nad 25 s (samo izrecno, npr. mocan model v pogovoru); najvec PROVIDER_TIMEOUT_PRIPONKE_MS. */
  zgornjiRokMs?: number;
  /** Prekinitev od zunaj (npr. spekulativni klic, ki ni vec potreben). */
  signal?: AbortSignal;
  /** Pretakanje (samo pogovor z asistentko, vsebinaKlica false; Gemini in lasten streznik): vsak delec besedila sproti. Izid klica je enak kot brez pretakanja. */
  naDelec?: (delec: string) => void;
  /** Zvok za prepis govora (samo Gemini in Vertex): base64 brez predpone. */
  audio?: { mime: string; data: string };
  /** Neobvezen prehod OmniRoute (privzeto izklopljen). Kljuc prehoda je locen od kljuca ponudnika. */
  prehod?: PrehodNastavitve & { kljuc: string };
  /** Zahteva nosi vsebino klica (govor, prepis, sporocilo klicatelja): prek prehoda samo z locenim soglasjem za klice. */
  vsebinaKlica?: boolean;
  /** Najvec znakov odgovora. Privzeto 500 (kratki obrati klica); daljsi pogovor in Novice zahtevajo vec, zgornja meja 6000. */
  najvecZnakov?: number;
  /** Priponke lastnika (slika, PDF, video, zvok), ze preverjene s pripraviPriponke (priponke.ts). Samo pogovor z asistentko. */
  priponke?: ReadonlyArray<{ ime: string; mime: string; podatki: string; vrsta: string }>;
  /** Najvec znakov vhoda (privzeto 4000, zgornja meja NAJVEC_ZNAKOV_VHODA). */
  najvecVhoda?: number;
  /** Stikalo »brezplacni modeli (samo asistentka)« (pogovorBrain). Deny izpade SAMO z vsebinaKlica === false in modelom :free. */
  brezplacniDovoljeni?: boolean;
  /** Naloga 81: brezplacni model izklopljen zaradi podatka tretjih v oknu (brezBrezplacnih) - sporocilo pove ta razlog, ne stikala. */
  brezplacniZaradiPodatka?: boolean;
  /** C6: brezplacni model OpenRouter, ki enkrat odgovori, ce placljiv vrne 402 (samo asistentka, samo s stikalom). */
  rezervniBrezplacni?: string;
  /** Brez samodejne zamenjave modela (preizkusni klic, preverba kljuca): napaka »model ni na voljo« se samo vrne. */
  brezZamenjave?: boolean;
  /** Naloga 9 V11: vsebina ni pogovor lastnika (npr. izid orkestratorja) - deny tudi za :free s stikalom (izjema B2 ne velja). */
  vednoDeny?: boolean;
};

export const PRIVZETA_MEJA_ZNAKOV = 500;
// NALOGA-100c A8: programerska naloga vrne cele datoteke (maxTokens 4000 ~ 16 000 znakov); drugi klicatelji zahtevajo <= 6000
const NAJVEC_ZNAKOV = 16_000;

/** M5 (slepi pregled mozganov): najvec bajtov odgovora ponudnika ali prehoda; vecji odgovor se prekine (pomnilnik streznika). */
export const NAJVEC_BAJTOV_ODGOVORA = 2 * 1024 * 1024;

/** Telo odgovora kot besedilo, najvec `meja` bajtov; vecje telo prekine branje in vrze napako. */
/**
 * Pretocno branje toka SSE (vrstice »data: {json}«). Vsak veljaven dogodek gre v [naDogodek]; velikost je omejena kot pri besediloZMejo.
 * Napaka sredi toka se vrze naprej (klicatelj jo obravnava kot neuspel klic).
 */
/** Ponudnik/streznik ni nujno odgovoril s tokom (npr. star streznik ignorira stream): tedaj se telo bere kot navaden JSON. */
export function jeTokSse(odg: Response): boolean {
  return (odg.headers?.get("content-type") ?? "").toLowerCase().includes("text/event-stream");
}

export async function preberiTokSse(odg: Response, meja: number, naDogodek: (dogodek: Record<string, unknown>) => void): Promise<void> {
  if (!odg.body) throw new Error("Ponudnik ni vrnil toka.");
  const bralnik = odg.body.getReader();
  const dekoder = new TextDecoder();
  let skupaj = 0;
  let rep = "";
  const vrstica = (v: string) => {
    const t = v.trim();
    if (!t.startsWith("data:")) return;
    const podatek = t.slice(5).trim();
    if (!podatek || podatek === "[DONE]") return;
    let j: unknown;
    try { j = JSON.parse(podatek); } catch { return; }
    if (j && typeof j === "object" && !Array.isArray(j)) naDogodek(j as Record<string, unknown>);
  };
  try {
    for (;;) {
      const { done, value } = await bralnik.read();
      if (done) break;
      skupaj += value.byteLength;
      if (skupaj > meja) throw new Error("Odgovor ponudnika je prevelik.");
      rep += dekoder.decode(value, { stream: true });
      const deli = rep.split("\n");
      rep = deli.pop() ?? "";
      for (const d of deli) vrstica(d);
    }
    rep += dekoder.decode();
    if (rep) vrstica(rep);
  } catch (e) {
    await bralnik.cancel().catch(() => undefined);
    throw e;
  }
}

/** Gemini: dogodki toka -> isti JSON kot nepretocni odgovor (dela besedila se zlepijo, zadnji finishReason in usageMetadata). */
export async function geminiIzToka(odg: Response, naDelec: (d: string) => void): Promise<string> {
  const deli: Array<Record<string, unknown>> = [];
  let finishReason: unknown;
  let usage: unknown;
  let povratnaInfo: unknown;
  await preberiTokSse(odg, NAJVEC_BAJTOV_ODGOVORA, (e) => {
    if (e.error != null) throw new Error("Ponudnik je med tokom vrnil napako.");
    if (e.usageMetadata != null) usage = e.usageMetadata;
    if (e.promptFeedback != null) povratnaInfo = e.promptFeedback;
    const c0 = Array.isArray(e.candidates) ? (e.candidates[0] as Record<string, unknown> | undefined) : undefined;
    if (!c0) return;
    if (c0.finishReason != null) finishReason = c0.finishReason;
    const vsebina = c0.content as { parts?: unknown } | undefined;
    for (const d of Array.isArray(vsebina?.parts) ? (vsebina!.parts as Array<Record<string, unknown>>) : []) {
      const zadnji = deli.at(-1);
      if (typeof d.text === "string" && zadnji && typeof zadnji.text === "string" && Boolean(zadnji.thought) === Boolean(d.thought)) zadnji.text += d.text;
      else deli.push({ ...d });
      if (typeof d.text === "string" && d.thought !== true && d.text) naDelec(d.text);
    }
  });
  return JSON.stringify({ candidates: [{ content: { role: "model", parts: deli }, ...(finishReason != null ? { finishReason } : {}) }], ...(usage != null ? { usageMetadata: usage } : {}), ...(povratnaInfo != null ? { promptFeedback: povratnaInfo } : {}) });
}

/** Lasten streznik (OpenAI zdruzljiv): dogodki toka -> isti JSON kot nepretocni odgovor. */
export async function lastniIzToka(odg: Response, naDelec: (d: string) => void): Promise<string> {
  let vsebina = "";
  let razmislek = "";
  let konec: unknown;
  let usage: unknown;
  await preberiTokSse(odg, NAJVEC_BAJTOV_ODGOVORA, (e) => {
    if (e.error != null) throw new Error("Streznik je med tokom vrnil napako.");
    if (e.usage != null) usage = e.usage;
    const c0 = Array.isArray(e.choices) ? (e.choices[0] as Record<string, unknown> | undefined) : undefined;
    if (!c0) return;
    if (c0.finish_reason != null) konec = c0.finish_reason;
    const d = c0.delta as { content?: unknown; reasoning_content?: unknown; reasoning?: unknown } | undefined;
    if (typeof d?.content === "string" && d.content) { vsebina += d.content; naDelec(d.content); }
    const r = typeof d?.reasoning_content === "string" ? d.reasoning_content : typeof d?.reasoning === "string" ? d.reasoning : "";
    if (r) razmislek += r;
  });
  return JSON.stringify({ choices: [{ message: { role: "assistant", content: vsebina, ...(razmislek ? { reasoning_content: razmislek } : {}) }, ...(konec != null ? { finish_reason: konec } : {}) }], ...(usage != null ? { usage } : {}) });
}

export async function besediloZMejo(odg: Response, meja: number): Promise<string> {
  const dolzina = Number(odg.headers?.get("content-length") ?? NaN);
  if (Number.isFinite(dolzina) && dolzina > meja) {
    await odg.body?.cancel().catch(() => undefined);
    throw new Error("Odgovor ponudnika je prevelik.");
  }
  if (!odg.body) {
    const besedilo = await odg.text();
    if (Buffer.byteLength(besedilo) > meja) throw new Error("Odgovor ponudnika je prevelik.");
    return besedilo;
  }
  const bralnik = odg.body.getReader();
  const kosi: Uint8Array[] = [];
  let skupaj = 0;
  for (;;) {
    const { done, value } = await bralnik.read();
    if (done) break;
    skupaj += value.byteLength;
    if (skupaj > meja) {
      await bralnik.cancel().catch(() => undefined);
      throw new Error("Odgovor ponudnika je prevelik.");
    }
    kosi.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(kosi));
}

/** Veljavna meja odgovora: celo stevilo med 1 in 6000, sicer privzeta. */
export function mejaZnakov(vrednost: number | undefined): number {
  if (typeof vrednost !== "number" || !Number.isFinite(vrednost)) return PRIVZETA_MEJA_ZNAKOV;
  return Math.min(NAJVEC_ZNAKOV, Math.max(1, Math.floor(vrednost)));
}

/** povratek (C6): odgovoril je rezervni brezplacni model istega ponudnika - uporabnik mora to izvedeti. */
export type RezultatPonudnika =
  | { ok: true; text: string; odrezano?: true; filtrirano?: true; opozorilo?: string; povratek?: string }
  | { ok: false; sporocilo: string; vzrok?: VzrokNapake };

/** Oznaki nedokoncanega odgovora za izid (pregled 7: filtrirano = odrez zaradi filtra vsebine, nadaljevanje nima smisla). */
const oznakeKonca = (o: { odrezano?: boolean; filtrirano?: boolean }) => ({
  ...(o.odrezano ? { odrezano: true as const } : {}),
  ...(o.filtrirano ? { filtrirano: true as const } : {}),
});

/** D3 (naloga 29): ponudnik je vrnil ovojnico (choices/content/candidates) brez besedila. */
export const PRAZEN_ODGOVOR = "Ponudnik je vrnil prazen odgovor.";
/** D3: ponudnik je s 200 vrnil napako ali JSON brez ovojnice (npr. promptFeedback.blockReason). */
export const NEPRICAKOVAN_ODGOVOR = "Ponudnik je vrnil nepričakovan odgovor.";

/** Pravi vzrok zavrnitve ponudnika (lastnik 24. 11. 2026: uporabnik mora izvedeti pravi vzrok, ne »model: <ime>«). */
/** prijava (naloga 71): prijava v Google (Vertex) manjka ali je potekla; mozgani poskusijo drug kljuc. */
/** meja-porabe (NALOGA-85): dosezena dnevna meja placljivih modelov - lastnik odloci (»Da, nadaljuj danes«), ni prehodna napaka. */
/** vhod (NALOGA-100c A6): ponudnik zavrne vhod zaradi velikosti - ni omejitev hitrosti; veriga preklopi na naslednji model. */
/** nepodprto (S2): 400, ker model ne podpira parametra ali orodij te zahteve - lastnost modela, drug model jo lahko izvede. */
export type VzrokNapake = "model" | "kljuc" | "dobroimetje" | "omejitev" | "prijava" | "meja-porabe" | "vhod" | "nepodprto" | "zasebno-vprasaj";

/**
 * S2: 400 zaradi modela (nepodprt parameter, vrednost ali orodja; oblika napake OpenAI) - veriga gre na naslednjega kandidata.
 * 400 zaradi vsebine zahteve (prevelik vnos, neveljavna sporocila) ostane neprepoznan in konca verigo: isti vnos bi zavrnili vsi.
 * Locen od vzrokNapake: vzrok »model« sprozi samodejno zamenjavo modela, ta ne.
 */
export function nepodprtoZaModel(status: number, surovo: string): boolean {
  if (status !== 400) return false;
  let e: { code?: unknown; message?: unknown } = {};
  try {
    const j = JSON.parse(surovo) as { error?: unknown } | null;
    if (j && typeof j.error === "object" && j.error) e = j.error as typeof e;
  } catch {
    return false;
  }
  if (e.code === "unsupported_parameter" || e.code === "unsupported_value") return true;
  const sporocilo = typeof e.message === "string" ? e.message.slice(0, 500) : "";
  return /not supported (with|by|for) this model|only supported in v1\/responses|does not support (tools|tool calling|function calling)/i.test(sporocilo);
}

/**
 * Vzrok iz statusa IN telesa napake (nikoli samo iz 404: pri OpenRouter in Vertex 404 pomeni tudi drugo).
 * Oblike: Anthropic {error:{type:"not_found_error",message:"model: x"}}, OpenAI {error:{code:"model_not_found"}},
 * Google {error:{status:"NOT_FOUND"}}, OpenRouter/xAI sporocilo o neveljavnem modelu.
 */
export function vzrokNapake(status: number, surovo: string): VzrokNapake | null {
  let e: Record<string, unknown> = {};
  try {
    const j = JSON.parse(surovo) as unknown;
    const x = (Array.isArray(j) ? (j[0] as { error?: unknown } | undefined)?.error : (j as { error?: unknown } | null)?.error) ?? null;
    if (typeof x === "string") e = { message: x };
    else if (x && typeof x === "object") e = x as Record<string, unknown>;
  } catch {
    /* telo ni JSON */
  }
  const niz = (v: unknown): string => (typeof v === "string" ? v : "");
  const tip = niz(e.type);
  const koda = niz(e.code);
  const sporocilo = niz(e.message).slice(0, 500);
  if (status === 401 || status === 403) return "kljuc";
  if (status === 402 || koda === "insufficient_quota" || /credit balance|insufficient (credit|fund|balance)|billing/i.test(sporocilo)) return "dobroimetje";
  // NALOGA-100a (izpit 30. 11.): prehod DuckDuckGo vrne 429 ERR_INPUT_LIMIT za prevelik vhod - ni omejitev hitrosti, ponovitev ne pomaga
  // NALOGA-100c CR15: ena razvrstitev (koda, sporocilo ali golo besedilo brez JSON) za vzrok IN besedilo
  if ((status === 429 || status === 413) && (JE_PREVELIK_VHOD.test(koda) || JE_PREVELIK_VHOD.test(sporocilo) || (!tip && !koda && !sporocilo && JE_PREVELIK_VHOD.test(surovo.slice(0, 2000))))) return "vhod";
  if (status === 429) return "omejitev";
  if (status !== 400 && status !== 404) return null;
  if (tip === "not_found_error" || koda === "model_not_found") return "model";
  if (status === 404 && niz(e.status) === "NOT_FOUND") return "model";
  // Ozko: napaka parametra (»'max_tokens' is not supported with this model«) NI »model ne obstaja«.
  if (/not a valid model|invalid model|model\b[^\n]{0,80}\b(does not exist|not found|no longer available|has been retired)|(does not exist|not found)[^\n]{0,40}\bmodel/i.test(sporocilo)) {
    return "model";
  }
  return null;
}

/**
 * Naloga 69: kateri kljuc ne deluje in en korak za lastnika; besedilo ponudnika se ne prenese.
 * Gemini (tudi API_KEY_SERVICE_BLOCKED) dobi navodilo naloge 71 (navodiloKljucaGemini) pred tem klicem (zdruzitev 80).
 */
export function sporociloKljuca(provider: BrainProvider, status: number, _surovo: string): string {
  const ime = IME_PONUDNIKA[provider];
  // Vertex nima kljuca: 401/403 pomeni prijavo Google Cloud ali pravice projekta
  if (provider === "vertex") {
    return `Prijava Google Cloud (${ime}) nima dovoljenja ali je potekla (${status}). En korak: v Nastavitvah → Možgani kliknite »Prijava z Google« in preverite projekt.`;
  }
  return `Ključ ${ime} ni veljaven ali nima dovoljenja (${status}). En korak: v Nastavitve → Možgani vnesite nov ključ ${ime}.`;
}

/** Razumljivo besedilo za vzrok (brez imena modela iz telesa napake). */
export function razlogVzroka(provider: BrainProvider, vzrok: VzrokNapake): string {
  const ime = IME_PONUDNIKA[provider];
  if (vzrok === "kljuc") return `${ime}: ključ ni veljaven ali nima dovoljenja. V Nastavitve → Možgani vnesite nov ključ.`;
  if (vzrok === "dobroimetje") return `${ime}: na računu ni dobroimetja. Dopolnite ga pri ponudniku ali v Nastavitve → Možgani izberite drug model.`;
  if (vzrok === "omejitev") return `${ime}: dosežena omejitev zahtevkov, poskusite čez trenutek.`;
  if (vzrok === "prijava") return `${ime}: prijava v Google ni veljavna; v Nastavitvah → Možgani kliknite »Prijava z Google«.`;
  if (vzrok === "vhod") return `${ime}: ponudnik je zavrnil vhod kot prevelik (ERR_INPUT_LIMIT).`;
  if (vzrok === "meja-porabe") return `${ime}: dosežena je dnevna meja porabe plačljivih modelov.`;
  if (vzrok === "nepodprto") return `${ime}: izbrani model ne podpira te zahteve (parametra ali orodij); poskusite drug model.`;
  if (vzrok === "zasebno-vprasaj") return `${ime}: za pošiljanje prebranih podatkov ponudniku v oblaku je potrebna vaša privolitev.`;
  return `${ime}: izbrani model ni na voljo; ob shranjevanju ključa Lina sama izbere delujočega.`;
}

/**
 * Naloga 71: zavrnjen kljuc Gemini (AI Studio) po vzroku iz error.details[].reason (ne iz statusa), z navodilom in neposredno
 * povezavo. Besedila so stalna: telo odgovora in kljuc nikoli ne gresta v sporocilo.
 */
const POVEZAVA_AI_STUDIO = "https://aistudio.google.com/apikey";
const POVEZAVA_CREDENTIALS = "https://console.cloud.google.com/apis/credentials";
const NAVODILA_GEMINI = {
  omejen: `Gemini: ključ je omejen in ne sme klicati Gemini API (API_KEY_SERVICE_BLOCKED). V Google Cloud Console → APIs & Services → Credentials odprite ta ključ in pri »API restrictions« dovolite »Generative Language API« (ali izberite »Don't restrict key«): ${POVEZAVA_CREDENTIALS}`,
  omejitevOdjemalca: `Gemini: ključ dovoljuje klice samo z določenih spletnih strani, naslovov IP ali aplikacij. V Google Cloud Console → Credentials odprite ključ in pri »Application restrictions« izberite »None«: ${POVEZAVA_CREDENTIALS}`,
  neveljaven: `Gemini: ključ ni veljaven (napačno prepisan, izbrisan ali preklican). V Google AI Studio ustvarite nov ključ in ga prilepite v Nastavitve → Možgani: ${POVEZAVA_AI_STUDIO}`,
  izklopljen: `Gemini: v projektu tega ključa Generative Language API ni vklopljen. Ustvarite ključ v Google AI Studio (API vklopi sam) ali API vklopite v Google Cloud Console: ${POVEZAVA_AI_STUDIO}`,
  kvota: `Gemini: porabljena kvota ključa ali preveč zahtevkov. Počakajte nekaj minut; omejitve in obračun ključa preverite v Google AI Studio: ${POVEZAVA_AI_STUDIO}`,
  dovoljenje: `Gemini: ključ nima dovoljenja za ta klic. Preverite omejitve ključa v Google Cloud Console → Credentials ali ustvarite nov ključ v Google AI Studio: ${POVEZAVA_CREDENTIALS}`,
} as const;
const BESEDILA_NAVODIL_GEMINI: ReadonlySet<string> = new Set(Object.values(NAVODILA_GEMINI));

/** Ali je sporocilo stalno navodilo za kljuc Gemini (samodejna izbira modela ga pokaze namesto splosnega razloga). */
export function jeNavodiloKljucaGemini(sporocilo: string): boolean {
  return BESEDILA_NAVODIL_GEMINI.has(sporocilo);
}

export function navodiloKljucaGemini(status: number, surovo: string): { sporocilo: string; vzrok: VzrokNapake } | null {
  let e: { status?: unknown; details?: unknown } = {};
  try {
    const j = JSON.parse(surovo) as unknown;
    const x = (Array.isArray(j) ? (j[0] as { error?: unknown } | undefined)?.error : (j as { error?: unknown } | null)?.error) ?? null;
    if (x && typeof x === "object") e = x as typeof e;
  } catch {
    /* telo ni JSON */
  }
  const razlogi = Array.isArray(e.details)
    ? e.details.map((d) => (d && typeof d === "object" && typeof (d as { reason?: unknown }).reason === "string" ? (d as { reason: string }).reason : ""))
    : [];
  const ima = (...r: string[]) => r.some((x) => razlogi.includes(x));
  if (ima("API_KEY_SERVICE_BLOCKED")) return { sporocilo: NAVODILA_GEMINI.omejen, vzrok: "kljuc" };
  if (ima("API_KEY_HTTP_REFERRER_BLOCKED", "API_KEY_IP_ADDRESS_BLOCKED", "API_KEY_ANDROID_APP_BLOCKED", "API_KEY_IOS_APP_BLOCKED")) {
    return { sporocilo: NAVODILA_GEMINI.omejitevOdjemalca, vzrok: "kljuc" };
  }
  if (ima("API_KEY_INVALID", "API_KEY_EXPIRED")) return { sporocilo: NAVODILA_GEMINI.neveljaven, vzrok: "kljuc" };
  if (ima("SERVICE_DISABLED")) return { sporocilo: NAVODILA_GEMINI.izklopljen, vzrok: "kljuc" };
  // naloga 81 (pregled 80 #4): 429 z obracunom ali dobroimetjem ni omejitev (cakanje ne pomaga)
  if (vzrokNapake(status, surovo) === "dobroimetje") return { sporocilo: razlogVzroka("gemini", "dobroimetje"), vzrok: "dobroimetje" };
  if (status === 429 || e.status === "RESOURCE_EXHAUSTED") return { sporocilo: NAVODILA_GEMINI.kvota, vzrok: "omejitev" };
  if (status === 401 || status === 403) return { sporocilo: NAVODILA_GEMINI.dovoljenje, vzrok: "kljuc" };
  return null;
}

function jeOpenRouterPrehod(input: ProviderCall, url: string): boolean {
  if (input.provider === "openrouter") return true;
  if (cleanModel(input.model, input.provider).toLowerCase().startsWith("openrouter/")) return true;
  try {
    const gostitelj = new URL(url).hostname.toLowerCase();
    return gostitelj === "openrouter.ai" || gostitelj.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
}

/** Klic prek prehoda (oblika OpenAI): brez preusmeritev, rok kot pri ponudnikih. null = prehod ni uspel (razlog v opozorilo). */
async function klicPrekPrehoda(input: ProviderCall): Promise<{ text: string; odrezano: boolean; filtrirano: boolean } | { napaka: string }> {
  const prehod = input.prehod;
  const url = prehod ? naslovKlica(prehod) : null;
  if (!prehod || !url) return { napaka: "Naslov prehoda ni veljaven." };
  try {
    const odg = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", authorization: `Bearer ${prehod.kljuc}` },
      body: JSON.stringify({
        model: cleanModel(input.model, input.provider),
        // N4: prehod z naslovom api.openai.com dobi enako obliko meje kot neposredni klic OpenAI
        ...mejaInTemperatura(jeNaslovOpenAI(url) ? "openai" : "", input.maxTokens ?? 32, 0),
        messages: [...(input.system ? [{ role: "system", content: input.system }] : []), { role: "user", content: input.text.slice(0, mejaVhoda(input)) }],
        ...(jeOpenRouterPrehod(input, url) ? { provider: { data_collection: "deny" } } : {}),
      }),
      // rok kot pri neposrednem klicu (zgornjiRokMs) in preklic klicatelja
      signal: ((rok: AbortSignal) => (input.signal ? AbortSignal.any([input.signal, rok]) : rok))(AbortSignal.timeout(Math.max(500, Math.min(Math.max(PROVIDER_TIMEOUT_MS, input.zgornjiRokMs ?? 0), Math.round(input.timeoutMs ?? PROVIDER_TIMEOUT_MS))))),
    });
    if (!odg.ok) return { napaka: `Prehod je zavrnil klic (${odg.status}).` };
    const surovo = await besediloZMejo(odg, NAJVEC_BAJTOV_ODGOVORA);
    let besedilo = "";
    let odrezano = false;
    let filtrirano = false;
    try {
      const parsed = JSON.parse(surovo) as Parameters<typeof readText>[0];
      besedilo = readText(parsed);
      const konec = (parsed as { choices?: Array<{ finish_reason?: unknown }> }).choices?.[0]?.finish_reason;
      odrezano = nedokoncanKonec(konec);
      filtrirano = filtriranKonec(konec);
      zabeleziKlic(input.provider, cleanModel(input.model, input.provider), razberiPorabo(parsed), "pogovor", () => znakovKlica(input, besedilo));
    } catch { /* ni JSON */ }
    return besedilo ? { text: hideSecret(besedilo.slice(0, mejaZnakov(input.najvecZnakov)), prehod.kljuc), odrezano, filtrirano } : { napaka: "Prehod ni vrnil besedila." };
  } catch (error) {
    const besedilo = String(error);
    return { napaka: hideSecret(/redirect/i.test(besedilo) ? "Preusmeritev ni dovoljena." : /prevelik/.test(besedilo) ? "Odgovor prehoda je prevelik." : "Prehod ni dosegljiv.", prehod.kljuc) };
  }
}

const NVIDIA_GOSTITELJ = "integrate.api.nvidia.com";
const NVIDIA_NASLOV = `https://${NVIDIA_GOSTITELJ}/v1/chat/completions`;
/** Kljuc NVIDIA gre samo k NVIDIA in noben drug kljuc ne gre tja (zgresena veja v verigi ponudnikov ne sme poslati kljuca drugam). */
const NVIDIA_SAMO_SVOJ_GOSTITELJ = "Ključ NVIDIA sme samo na integrate.api.nvidia.com.";
/** NVIDIA modeli berejo besedilo in slike, ne zvoka: jasna zavrnitev namesto tihega izpada zvoka (CodeRabbit 1. krog, 1. 1. 2027). */
const NVIDIA_BREZ_ZVOKA = "NVIDIA ne sprejema zvoka; za prepis zvoka izberite Google (Gemini ali Vertex) ali OpenAI.";
/** Naslov, ki ga vpise lastnik (lasten streznik, OmniRoute), ni vgrajena veriga: tam odloca lastnik, kot pred NVIDIA. */
const jeTujGostiteljNvidia = (p: BrainProvider, gostitelj: string): boolean =>
  p === "nvidia" ? gostitelj !== NVIDIA_GOSTITELJ : p !== "custom" && p !== "omniroute" && gostitelj === NVIDIA_GOSTITELJ;

function cleanModel(model: string, provider: BrainProvider): string {
  const value = model.trim().slice(0, 80);
  return value || DEFAULT_BRAIN_MODELS[provider];
}

/** ID projekta ne sme spremeniti poti URL. */
export function gcpProject(value: unknown): string {
  const id = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!id) return "";
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)) throw new Error("ID projekta Google Cloud ni veljaven.");
  return id;
}

/** Prazen vnos pomeni global. */
export function gcpLocation(value: unknown): string {
  const loc = typeof value === "string" && value.trim() ? value.trim().toLowerCase() : DEFAULT_VERTEX_LOCATION;
  if (!/^[a-z][a-z0-9-]{0,38}[a-z0-9]$/.test(loc)) throw new Error("Lokacija Google Cloud ni veljavna.");
  return loc;
}

/** Skrije ključ ali žeton, če bi se pojavil v napaki ali odgovoru. */
export function hideSecret(message: string, secret: string): string {
  if (!secret) return message;
  return message.split(secret).join("••••");
}

/**
 * Ali model sprejme thinkingConfig.thinkingLevel "minimal".
 * Izmerjeno 10. 11. 2026 na gemini-3-flash-preview (Vertex): z minimal 0 zetonov razmisleka in 2,1 s,
 * brez nastavitve 191 zetonov razmisleka za isti kratek poziv. Pravilo je namenoma ozko: samo druzina
 * Gemini 3 Flash. Gemini 3 Pro stopnje minimal nima, modeli 2.x pa poznajo thinkingBudget, ne thinkingLevel -
 * nepodprto polje bi vrnilo napako 400, zato ga drugim ne posiljamo.
 */
export function podpiraMinimalniRazmislek(model: string): boolean {
  return /^gemini-3(?:\.\d+)?-flash(?:-|$)/.test(model.trim().toLowerCase());
}

/**
 * Google (ai.google.dev, gemini-3 in prompting-strategies, 17. 12. 2026): od Gemini 3.5 naprej je temperature opuscen in ga je treba
 * odstraniti (prihodnji modeli lahko vrnejo 400), pri prejsnjih Gemini 3 ostane privzet. Posljemo ga samo druzinama 1 in 2.
 */
export function geminiSprejmeTemperaturo(model: string): boolean {
  return /^(?:models\/)?gemini-[12](?:[.-]|$)/i.test(model.trim());
}

function geminiBody(input: ProviderCall, text: string, model: string): unknown {
  return {
    ...(input.system ? { systemInstruction: { parts: [{ text: input.system }] } } : {}),
    contents: [
      {
        role: "user",
        parts: [
          ...(input.audio ? [{ inlineData: { mimeType: input.audio.mime, data: input.audio.data } }] : []),
          ...(input.priponke ?? []).map((p) => ({ inlineData: { mimeType: p.mime, data: p.podatki } })),
          { text },
        ],
      },
    ],
    ...(podpiraMinimalniRazmislek(model) ? { generationConfig: { thinkingConfig: { thinkingLevel: "minimal" } } } : {}),
    ...(input.natancno && geminiSprejmeTemperaturo(model) ? { generationConfig: { temperature: 0 } } : {}),
  };
}

/**
 * OpenAI (api.openai.com): max_tokens je opuščen, novejši modeli ga zavrnejo, enako temperature, ki ni privzeta
 * (besedili napak v naloga-model-samodejno.test.ts). Drugi OpenAI-združljivi strežniki ostanejo pri max_tokens in temperature.
 * max_completion_tokens šteje tudi žetone razmisleka (dokumentacija OpenAI, 7. 12. 2026): pri majhni meji je odgovor prazen,
 * zato ista spodnja meja kot pri lastnem strežniku. reasoning_effort gre samo modelu gpt-6-luna pri klicu z orodji (spodaj).
 */
/**
 * Dokumentacija OpenAI (7. 12. 2026): gpt-6.1-terra, gpt-6.2-sol in gpt-6.2-astra za klice orodij zahtevajo Responses API (Lina ga
 * nima). Samo api.openai.com; isto ime pri drugem ponudniku (OpenRouter) ni zajeto. Orkestrator take modele preskoci.
 */
export function openaiBrezOrodij(provider: string, model: string): boolean {
  return provider === "openai" && /^gpt-6(\.\d+)?-(terra|sol|astra)(-|$)/i.test(model.trim());
}

function mejaInTemperatura(provider: string, maxTokens: number, temperatura: number): Record<string, number> {
  return provider === "openai" ? { max_completion_tokens: Math.max(NAJMANJ_ZETONOV_LASTNI, maxTokens) } : { max_tokens: maxTokens, temperature: temperatura };
}

/**
 * Oblika zahteve. Ključ in žeton sta v glavi, nikoli v naslovu. Samo https.
 * Gemini AI Studio ostane na generativelanguage.googleapis.com.
 * Vertex uporablja aiplatform.googleapis.com in žeton ADC.
 */
export function providerRequest(input: ProviderCall): { url: string; init: RequestInit } {
  const model = cleanModel(input.model, input.provider);
  const maxTokens = input.maxTokens ?? 32;
  const text = input.text.slice(0, mejaVhoda(input));
  if (input.provider === "custom") throw new Error("Lasten strežnik ima svojo pot klica.");
  const priponke = input.priponke ?? [];
  let url = "";
  let body: unknown;
  const headers: Record<string, string> = { "content-type": "application/json" };

  if (input.provider === "gemini") {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    headers["x-goog-api-key"] = input.key;
    body = geminiBody(input, text, model);
  } else if (input.provider === "vertex") {
    const project = gcpProject(input.project);
    if (!project) throw new Error("Vpišite ID projekta Google Cloud.");
    const location = gcpLocation(input.location);
    if (!input.key) throw new Error(ADC_MANJKA);
    // Polje thinkingLevel je izmerjeno na v1beta1 (10. 11. 2026); modeli brez njega ostanejo na v1 kot doslej.
    const razlicica = podpiraMinimalniRazmislek(model) ? "v1beta1" : "v1";
    url = `https://aiplatform.googleapis.com/${razlicica}/projects/${project}/locations/${location}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
    headers.authorization = `Bearer ${input.key}`;
    Object.assign(headers, glavaProjekta(project, input.key));
    body = geminiBody(input, text, model);
  } else if (input.provider === "openai" || input.provider === "grok" || input.provider === "openrouter" || input.provider === "omniroute" || input.provider === "nvidia") {
    const omniroute = input.provider === "omniroute" ? veljavenNaslovOmniroute(input.naslov ?? OMNIROUTE_PRIVZETI_NASLOV) : null;
    if (input.provider === "omniroute" && !omniroute) throw new Error("Naslov OmniRoute ni veljaven: http samo za 127.0.0.1 ali localhost, sicer https.");
    url = omniroute
      ? `${omniroute}/chat/completions`
      : input.provider === "openai"
        ? "https://api.openai.com/v1/chat/completions"
        : input.provider === "openrouter"
          ? "https://openrouter.ai/api/v1/chat/completions"
          : input.provider === "nvidia"
            ? NVIDIA_NASLOV
            : "https://api.x.ai/v1/chat/completions";
    headers.authorization = `Bearer ${input.key}`;
    // Neobvezna oznaka aplikacije pri OpenRouter (brez osebnih podatkov in brez naslova uporabnika).
    if (input.provider === "openrouter") headers["X-Title"] = "Lina";
    // Slike kot data URL, PDF kot »file« (OpenAI in OpenRouter); ostale vrste zavrne ze pripraviPriponke.
    const vsebina = priponke.length
      ? [
          { type: "text", text },
          ...priponke.map((p) =>
            p.vrsta === "pdf"
              ? { type: "file", file: { filename: p.ime, file_data: `data:${p.mime};base64,${p.podatki}` } }
              : { type: "image_url", image_url: { url: `data:${p.mime};base64,${p.podatki}` } },
          ),
        ]
      : text;
    const messages = [
      ...(input.system ? [{ role: "system", content: input.system }] : []),
      { role: "user", content: vsebina },
    ];
    body = {
      model,
      ...mejaInTemperatura(input.provider, maxTokens, 0),
      messages,
      ...(input.provider === "openrouter" && !smeBrezDeny(input, model) ? { provider: { data_collection: "deny" } } : {}),
      ...(input.provider === "nvidia" ? { stream: false } : {}),
    };
  } else {
    url = "https://api.anthropic.com/v1/messages";
    headers["x-api-key"] = input.key;
    headers["anthropic-version"] = "2023-06-01";
    body = {
      model,
      max_tokens: maxTokens,
      ...(input.system ? { system: input.system } : {}),
      messages: [
        {
          role: "user",
          content: priponke.length
            ? [
                ...priponke.map((p) =>
                  p.vrsta === "pdf"
                    ? { type: "document", source: { type: "base64", media_type: p.mime, data: p.podatki } }
                    : { type: "image", source: { type: "base64", media_type: p.mime, data: p.podatki } },
                ),
                { type: "text", text },
              ]
            : text,
        },
      ],
    };
  }

  const parsed = new URL(url);
  // OmniRoute: http samo na zanki (preverjeno z veljavenNaslovOmniroute zgoraj); vsi ostali samo https.
  if (parsed.protocol !== "https:" && input.provider !== "omniroute") throw new Error("Klic ponudnika je dovoljen samo prek https.");
  if (input.key && parsed.href.includes(input.key)) throw new Error("Ključ ne sme biti v naslovu.");
  if (input.provider === "openrouter" && parsed.hostname !== "openrouter.ai") {
    throw new Error("OpenRouter sme klicati samo openrouter.ai.");
  }
  if (jeTujGostiteljNvidia(input.provider, parsed.hostname)) throw new Error(NVIDIA_SAMO_SVOJ_GOSTITELJ);
  if (input.provider === "vertex" && parsed.hostname !== "aiplatform.googleapis.com") {
    throw new Error("Vertex sme klicati samo aiplatform.googleapis.com.");
  }
  return {
    url,
    init: {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  };
}

/** Brez sledenja preusmeritvam in z omejitvijo (privzeto in najvec 25 s). */
/**
 * NALOGA-77 (slepi pregled 77 #1): stikalo »Samo moje naprave« tudi v skupnih tockah za ponudnike na internetu (httpsFetch,
 * omnirouteFetch): preizkusni klici, seznami modelov, prepis in sinteza prek teh poti. Napaka pri branju = zavrnitev.
 */
async function zavrniCeSamoMoje(): Promise<void> {
  let samo = true;
  let sporocilo = "Nastavitve »Samo moje naprave« ni mogoče prebrati, zato klica nisem poslala.";
  try {
    const m = await import("./moje-naprave.server.ts");
    samo = await m.samoMojeNaprave();
    sporocilo = m.SPOROCILO_SAMO_MOJE;
  } catch {
    /* ostane zavrnitev */
  }
  if (samo) throw new Error(sporocilo);
}

export async function httpsFetch(url: string, init: RequestInit = {}, timeoutMs = PROVIDER_TIMEOUT_MS, zgornjaMeja = PROVIDER_TIMEOUT_MS): Promise<Response> {
  await zavrniCeSamoMoje();
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Klic je dovoljen samo prek https.");
  const rok = Math.max(500, Math.min(Math.min(zgornjaMeja, PROVIDER_TIMEOUT_PRIPONKE_MS), Math.round(timeoutMs)));
  const zacetek = performance.now();
  // Ogreti bazen samo za Googlove gostitelje in samo ob stikalu »toplePovezave«; sicer obicajni fetch.
  const odgovor = await topliFetch(parsed.toString(), {
    ...init,
    redirect: "error",
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(rok)]) : AbortSignal.timeout(rok),
  });
  zabeleziOdgovor(odgovor.status, performance.now() - zacetek);
  return odgovor;
}

/**
 * Klic prehoda OmniRoute: http samo na 127.0.0.1/localhost (sicer https), brez preusmeritev, z istim rokom kot httpsFetch.
 * Brez toplega bazena (ta je samo za Googlove gostitelje).
 */
export async function omnirouteFetch(url: string, init: RequestInit = {}, timeoutMs = PROVIDER_TIMEOUT_MS, zgornjaMeja = PROVIDER_TIMEOUT_MS): Promise<Response> {
  await zavrniCeSamoMoje();
  if (!veljavenNaslovOmniroute(url)) throw new Error("Naslov OmniRoute ni veljaven: http samo za 127.0.0.1 ali localhost, sicer https.");
  // naloga 87 (R3-4): ko nas OmniRoute ne tece, lahko na istih vratih zanke posluša drug uporabnik - njemu kljuca in vsebine ne posljemo
  const u = new URL(url);
  if (u.protocol === "http:" && (await tujPoslusalec(Number(u.port) || 80))) throw new Error("Na vratih OmniRoute posluša program drugega uporabnika; Lina mu klica ne pošlje.");
  const rok = Math.max(500, Math.min(Math.min(zgornjaMeja, PROVIDER_TIMEOUT_PRIPONKE_MS), Math.round(timeoutMs)));
  const zacetek = performance.now();
  const odgovor = await fetch(url, {
    ...init,
    redirect: "error",
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(rok)]) : AbortSignal.timeout(rok),
  });
  zabeleziOdgovor(odgovor.status, performance.now() - zacetek);
  return odgovor;
}

/** Naslov OmniRoute za klic: iz vhoda, sicer shranjen (klicatelji activeBrain ga ne podajo vsi), sicer privzeti. */
async function zNaslovomOmniroute(input: ProviderCall): Promise<ProviderCall> {
  if (input.provider !== "omniroute" || input.naslov) return input;
  const { naslovOmniroute } = await import("./keys.server.ts");
  return { ...input, naslov: (await naslovOmniroute().catch(() => null)) ?? OMNIROUTE_PRIVZETI_NASLOV };
}

function readText(json: {
  choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  content?: Array<{ text?: string }>;
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}): string {
  const c = json.choices?.[0]?.message?.content;
  return (
    // N8: OpenAI-zdruzljivi (OpenRouter) lahko vrnejo content kot polje delov
    (Array.isArray(c) ? c.map((d) => (typeof d?.text === "string" ? d.text : "")).join("") : c) ??
    json.content?.map((part) => part.text ?? "").join("") ??
    json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ??
    ""
  ).trim();
}

/** B2: deny izpade samo, ce so izpolnjeni VSI pogoji: OpenRouter, stikalo, izrecno pogovor z asistentko, tocen brezplacen model. */
function smeBrezDeny(input: ProviderCall, model: string): boolean {
  return input.provider === "openrouter" && input.brezplacniDovoljeni === true && input.vsebinaKlica === false && !input.audio && input.vednoDeny !== true && jeTocnoBrezplacen(model);
}

/** NALOGA-77: ena tocka odlocitve »moje naprave« (moje-naprave.server.ts). Napaka pri branju = zavrnitev (ob dvomu nic ven). */
async function zavrnitevZaKlic(provider: BrainProvider, naslov: string | undefined, vsebinaKlica: boolean): Promise<string | null> {
  try {
    const { zavrnitevMojihNaprav } = await import("./moje-naprave.server.ts");
    return await zavrnitevMojihNaprav({ provider, naslov }, vsebinaKlica);
  } catch {
    return "Nastavitve »Samo moje naprave« ni mogoče prebrati, zato klica nisem poslala.";
  }
}

/** NALOGA-77: Linin lokalni streznik tece samo, ko ga rabimo - zazene se pred klicem (za drug naslov nic). */
/** false = Linin lokalni naslov brez nasega zivega streznika: ne posljemo (slepi pregled 77 #2, tuj poslusalec na vratih). */
async function zagotoviLokalneZa(naslov: string | undefined): Promise<boolean> {
  try {
    const { zagotoviLokalne } = await import("./lokalni-mozgani.server.ts");
    return await zagotoviLokalne(naslov);
  } catch {
    return false;
  }
}
// »ni dosegljiv« in »pravočasno« sta prehodni napaki (jePrehodnaNapaka): izbira mozganov preklopi na naslednji kandidat (tocka 4).
const LOKALNI_NI_ZAGNAN = "Lokalni strežnik ni dosegljiv (ni se zagnal), zato klica nisem poslala.";
const LOKALNI_SE_ZAGANJA = "Lokalni strežnik se še zaganja in ni odgovoril pravočasno.";

/** Zagon lokalnega streznika ne sme drzati klica dlje od roka klica (nalaganje modela lahko traja). */
async function zagotoviLokalneVRoku(naslov: string | undefined, rokMs: number): Promise<string | null> {
  let rok: ReturnType<typeof setTimeout> | undefined;
  const izid = await Promise.race([
    zagotoviLokalneZa(naslov),
    new Promise<"rok">((r) => {
      rok = setTimeout(() => r("rok"), Math.max(500, rokMs));
    }),
  ]);
  clearTimeout(rok);
  return izid === "rok" ? LOKALNI_SE_ZAGANJA : izid ? null : LOKALNI_NI_ZAGNAN;
}

export async function callProvider(input: ProviderCall): Promise<RezultatPonudnika> {
  const modelKlica = cleanModel(input.model, input.provider);
  // Lastnik 1. 1. 2027: NVIDIA je dovoljena za klicno vsebino, a zvoka ne sprejema — zavrnitev, da zvok ne izpade tiho.
  if (input.provider === "nvidia" && input.audio) return { ok: false, sporocilo: NVIDIA_BREZ_ZVOKA };
  // B3 (lastnik 24. 11. 2026): brezplacen model (lahko uci na pozivih) nikoli ne dobi vsebine klica, ne glede na ponudnika ali prehod.
  if (jeBrezplacenModel(modelKlica) && (input.vsebinaKlica !== false || input.audio)) {
    return { ok: false, sporocilo: BREZPLACNI_SAMO_ASISTENTKA };
  }
  // Brez stikala brezplacni model ne gre v omrezje, tudi ko vsebinaKlica === false.
  if (jeBrezplacenModel(modelKlica) && input.brezplacniDovoljeni !== true) {
    return { ok: false, sporocilo: input.brezplacniZaradiPodatka ? BREZPLACNI_PODATEK_TRETJIH : "OpenRouter: vklopite stikalo za brezplačne modele." };
  }
  // Lasten streznik nima prepisa zvoka. Vsebino klica dobi samo na uporabnikovi napravi (NALOGA-77, lastnik 29. 11. 2026,
  // nadomesti omejitev 21. 11.); stikalo »Samo moje naprave« zavrne vsak drug ponudnik (moje-naprave.server.ts).
  if (input.provider === "custom" && input.audio) {
    return { ok: false, sporocilo: "Lasten strežnik ne prepisuje zvoka." };
  }
  const zavrnitev = await zavrnitevZaKlic(input.provider, input.naslov, input.vsebinaKlica !== false || Boolean(input.audio));
  if (zavrnitev) return { ok: false, sporocilo: zavrnitev };
  // NALOGA-85: dnevna meja samo pred novim klicem brez vsebine klica (pogovor, ozadje); klic tajnice gre vedno skozi
  const meja = await zavrnitevMeje(input.provider, modelKlica, input.vsebinaKlica !== false || Boolean(input.audio));
  if (meja) return { ok: false, sporocilo: meja, vzrok: "meja-porabe" };
  if (input.priponke?.length && (input.provider === "custom" || input.vsebinaKlica !== false)) {
    return { ok: false, sporocilo: "Priponke so dovoljene samo v pogovoru z asistentko." };
  }
  const vsebinaKlica = input.vsebinaKlica !== false;
  let filtriranVhod: ProviderCall;
  let obnovi: (odgovor: string) => string;
  let skupneKategorije: Record<Kategorija, number>;
  try {
    const stanje = ustvariStanjePsevdonimov();
    const izidBesedila = izhodniFilterZaPreizkus
      ? izhodniFilterZaPreizkus(input.text, { vsebinaKlica, stanje })
      : filtrirajIzhod(input.text, { vsebinaKlica, stanje });
    const izidSistema =
      input.system !== undefined
        ? izhodniFilterZaPreizkus
          ? izhodniFilterZaPreizkus(input.system, { vsebinaKlica, stanje })
          : filtrirajIzhod(input.system, { vsebinaKlica, stanje })
        : null;
    filtriranVhod = {
      ...input,
      text: izidBesedila.besedilo,
      ...(izidSistema !== null ? { system: izidSistema.besedilo } : {}),
    };
    obnovi =
      izhodniFilterZaPreizkus && izidSistema !== null
        ? (odgovor: string) => izidSistema.obnovi(izidBesedila.obnovi(odgovor))
        : izidBesedila.obnovi;
    skupneKategorije = zdruziKategorije(izidBesedila.kategorije, izidSistema?.kategorije);
  } catch {
    return { ok: false, sporocilo: "Izhodni filter ni uspel." };
  }

  if (imaNajdeneKategorije(skupneKategorije)) {
    await zapisiDnevnikFiltra(skupneKategorije).catch(() => undefined);
  }

  let opozorilo: string | undefined;
  // Nastavitve prehoda iz shrambe, ce jih klicatelj ni podal. Varno privzeto: vsak klic nosi vsebino klica, razen ce klicatelj
  // izrecno poda vsebinaKlica: false (pogovor lastnika z asistentko).
  // Lasten streznik nikoli ne gre prek prehoda (tretja stran).
  // OmniRoute kot ponudnik je ze prehod: ne gre se enkrat prek prehoda.
  const brezPrehoda = filtriranVhod.provider === "custom" || filtriranVhod.provider === "omniroute";
  const sPriponkami = (filtriranVhod.priponke?.length ?? 0) > 0;
  const prehod = filtriranVhod.prehod ?? (filtriranVhod.audio || sPriponkami || brezPrehoda ? undefined : await prehodZaKlic().catch(() => undefined));
  if (!filtriranVhod.audio && !sPriponkami && !brezPrehoda && smePrekPrehoda(prehod, vsebinaKlica)) {
    const izid = await klicPrekPrehoda({ ...filtriranVhod, prehod });
    if ("text" in izid) return { ok: true, text: obnovi(izid.text), ...oznakeKonca(izid) };
    // Ne tiho na tretjega: vrnemo se na izbranega ponudnika in uporabniku pokazemo razlog.
    opozorilo = `${izid.napaka} Uporabljen je izbrani ponudnik.`;
  } else if (prehod?.vklop === true && !veljavenNaslovPrehoda(prehod.naslov)) {
    // M8: vklopljen prehod z naslovom, ki ni vec dovoljen (http v domace omrezje) - brez prehoda, a uporabnik izve zakaj.
    opozorilo = "Naslov prehoda ni dovoljen (http samo za ta računalnik, sicer https). Uporabljen je izbrani ponudnik.";
  }
  let prejeto = 0;
  const naDelec = filtriranVhod.naDelec;
  const izidPonudnika = await callProviderNeposredno(naDelec ? { ...filtriranVhod, naDelec: (d: string) => { prejeto += d.length; naDelec(d); } } : filtriranVhod);
  // prekinitev lastnika med tokom: ponudnik zaracuna vhod in prejeti del - steje se kot ocena (4 znaki = 1 zeton), ker usage ni prisel
  if (!izidPonudnika.ok && naDelec && filtriranVhod.signal?.aborted && prejeto > 0) {
    const vhodZnakov = filtriranVhod.text.length + (filtriranVhod.system?.length ?? 0);
    zabeleziKlic(filtriranVhod.provider, modelKlica, { vhod: Math.ceil(vhodZnakov / 4), izhod: Math.ceil(prejeto / 4), predpomnjeni: 0, zapisPredpomnilnika: 0 }, "pogovor", () => vhodZnakov + prejeto);
  }
  if (!izidPonudnika.ok) return izidPonudnika;
  const obnovljeno = obnovi(izidPonudnika.text);
  const povratek = izidPonudnika.povratek ? { povratek: izidPonudnika.povratek } : {};
  const odrezano = oznakeKonca(izidPonudnika);
  return opozorilo ? { ok: true, text: obnovljeno, opozorilo, ...povratek, ...odrezano } : { ok: true, text: obnovljeno, ...povratek, ...odrezano };
}

/**
 * Razumljiv razlog zavrnitve OpenRouter. 401 pri neveljavnem kljucu je izmerjen 21. 11. 2026 (telo »User not found.«);
 * ostali statusi so po dokumentaciji OpenRouter (errors-and-debugging): 402 premalo dobroimetja, 429 omejitev,
 * 404 in 503 pa ob »data_collection: deny« najpogosteje pomenita, da model nima ponudnika brez zbiranja podatkov.
 */
export function razlogOpenRouter(status: number, kontekst?: { model: string; brezplacniDovoljeni?: boolean; asistentka?: boolean; vednoDeny?: boolean }): string | null {
  if (status === 401) return "OpenRouter: ključ ni veljaven.";
  // B6 in C8 (24. 11. 2026): sporocila za brezplacne modele in stanje racuna; brez konteksta ostanejo stara besedila.
  if (kontekst) {
    const brezplacen = jeBrezplacenModel(kontekst.model);
    if (status === 402 && (brezplacen || kontekst.asistentka)) {
      return "OpenRouter: na računu OpenRouter ni dobroimetja ali je negativen; izberite brezplačen model ali dodajte kredit.";
    }
    if (brezplacen && status === 429) {
      return "OpenRouter: dosežena omejitev brezplačnih modelov (20 zahtevkov na minuto; 50 na dan, z vsaj 10 kupljenimi krediti 1000).";
    }
    if (brezplacen && (status === 404 || status === 503)) {
      // naloga 11 N4: deny je vsilila Lina (orodja, tuja vsebina) - nastavitev racuna napake ne odpravi
      if (kontekst.vednoDeny) return "OpenRouter: za naloge in tujo vsebino Lina zahteva ponudnika, ki ne zbira podatkov; ta brezplačni model ga nima. Izberite plačljiv ali drug model.";
      return kontekst.brezplacniDovoljeni
        ? "OpenRouter: vklopite brezplačne modele v računu OpenRouter (Privacy) ali izberite drug model."
        : "OpenRouter: vklopite stikalo za brezplačne modele.";
    }
  }
  if (status === 402) return "OpenRouter: na računu ni dovolj dobroimetja.";
  if (status === 429) return "OpenRouter: preveč zahtevkov, poskusite čez trenutek.";
  if (status === 404 || status === 503) {
    return "OpenRouter: model ne obstaja ali nima ponudnika, ki ne zbira podatkov (Lina to zahteva). Izberite drug model.";
  }
  return null;
}

/** Lasten streznik: http samo na tem racunalniku ali v domacem omrezju (normirajNaslov), brez preusmeritev, rok kot pri drugih. */
async function lastniFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number = PROVIDER_TIMEOUT_MS,
  zgornjaMeja: number = PROVIDER_TIMEOUT_MS,
): Promise<Response> {
  const osnova = normirajNaslov(url.replace(/\/chat\/completions$/, ""));
  if (!osnova.ok) throw new Error(osnova.razlog);
  const rok = Math.max(500, Math.min(Math.min(zgornjaMeja, PROVIDER_TIMEOUT_PRIPONKE_MS), Math.round(timeoutMs)));
  // centralna omejitev hkratnih zahtevkov na lasten strežnik (Basalt): obe poti (pogovor, orodja) gresta skozi to funkcijo
  const { pridobiMesto, zavijTelo } = await import("./omejitev-lokalnih.server.ts");
  let model: string | null = null;
  try {
    const j: unknown = typeof init.body === "string" ? JSON.parse(init.body) : null;
    if (j && typeof j === "object" && typeof (j as { model?: unknown }).model === "string") model = (j as { model: string }).model.slice(0, 120);
  } catch { /* model ostane neznan */ }
  const mesto = await pridobiMesto(url, { ...(init.signal ? { signal: init.signal } : {}), model });
  try {
    const odgovor = await fetch(url, {
      ...init,
      redirect: "error",
      signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(rok)]) : AbortSignal.timeout(rok),
    });
    return zavijTelo(odgovor, mesto);
  } catch (e) {
    const preklic = e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
    mesto.sprosti({ izid: preklic ? "preklic" : "napaka", opis: e instanceof Error ? e.message : "napaka" });
    throw e;
  }
}

async function callLastni(input: ProviderCall): Promise<RezultatPonudnika> {
  const secret = input.key;
  try {
    const naslov = normirajNaslov(input.naslov);
    if (!naslov.ok) return { ok: false, sporocilo: naslov.razlog };
    const { url, init } = lastniZahtevek({
      naslov: naslov.naslov,
      model: cleanModel(input.model, "custom"),
      key: input.key,
      text: input.text,
      najvecVhoda: mejaVhoda(input),
      ...(input.system !== undefined ? { system: input.system } : {}),
      ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
    });
    const niZagnan = await zagotoviLokalneVRoku(naslov.naslov, input.timeoutMs ?? PROVIDER_TIMEOUT_MS);
    if (niZagnan) return { ok: false, sporocilo: niZagnan };
    // pretakanje: isto telo z stream:true; izid (besedilo, konec, poraba) se sestavi nazaj v navaden odgovor
    const pretok = input.naDelec !== undefined && input.vsebinaKlica === false;
    const initKlica = pretok && typeof init.body === "string" ? { ...init, body: JSON.stringify({ ...(JSON.parse(init.body) as Record<string, unknown>), stream: true }) } : init;
    // naloga 69: izrecno daljsi rok velja tudi za lasten streznik
    const response = await lastniFetch(url, input.signal ? { ...initKlica, signal: input.signal } : initKlica, input.timeoutMs, Math.max(PROVIDER_TIMEOUT_MS, input.zgornjiRokMs ?? 0));
    if (response.status >= 300 && response.status < 400) return { ok: false, sporocilo: "Preusmeritev ni dovoljena." };
    const raw = pretok && response.ok && jeTokSse(response) ? await lastniIzToka(response, input.naDelec!) : await besediloZMejo(response, NAJVEC_BAJTOV_ODGOVORA);
    if (!response.ok) return { ok: false, sporocilo: hideSecret(`Strežnik je zavrnil klic (${response.status}).`, secret) };
    const izid = lastniOdgovor(raw);
    if (!izid.ok) return { ok: false, sporocilo: hideSecret(izid.sporocilo, secret) };
    zabeleziKlic("custom", cleanModel(input.model, "custom"), razberiPoraboIzBesedila(raw), "pogovor", () => znakovKlica(input, izid.text));
    return { ok: true, text: hideSecret(izid.text.slice(0, mejaZnakov(input.najvecZnakov)), secret), ...oznakeKonca(izid) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Klic strežnika ni uspel.";
    if (error instanceof Error && error.name === "TimeoutError") return { ok: false, sporocilo: "Strežnik ni odgovoril pravočasno." };
    if (/redirect/i.test(message)) return { ok: false, sporocilo: "Preusmeritev ni dovoljena." };
    if (/fetch failed|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH/i.test(message)) {
      return { ok: false, sporocilo: "Strežnik ni dosegljiv. Preverite, ali je zagnan." };
    }
    return { ok: false, sporocilo: hideSecret(message, secret) };
  }
}

/**
 * Napaka OpenRouter. C6: placljiv model z 402 enkrat poskusi izbrani brezplacni model (samo asistentka, samo s stikalom), nikoli
 * drugega ponudnika (B9). C8: pri 429 brezplacnega modela pove, koliko zahtevkov je danes se ostalo (GET /api/v1/key).
 */
async function napakaOpenRouter(input: ProviderCall, status: number, secret: string): Promise<RezultatPonudnika> {
  const model = cleanModel(input.model, input.provider);
  const rezerva = input.rezervniBrezplacni?.trim() ?? "";
  if (status === 402 && !jeBrezplacenModel(model) && input.vsebinaKlica === false && input.brezplacniDovoljeni === true && jeTocnoBrezplacen(rezerva)) {
    const izid = await callProviderNeposredno({ ...input, model: rezerva, rezervniBrezplacni: undefined });
    if (izid.ok) return { ...izid, povratek: `Na računu OpenRouter ni dobroimetja, zato je odgovoril brezplačni model ${rezerva}.` };
    return izid;
  }
  const kontekst = { model, brezplacniDovoljeni: input.brezplacniDovoljeni === true, asistentka: input.vsebinaKlica === false, vednoDeny: input.vednoDeny === true };
  let sporocilo = razlogOpenRouter(status, kontekst) ?? `Ponudnik je zavrnil klic (${status}).`;
  if (status === 429 && jeBrezplacenModel(model)) {
    const { stanjeOpenRouter } = await import("./openrouter.server.ts");
    const st = await stanjeOpenRouter(input.key).catch(() => null);
    const d = st?.ok ? st.stanje.dnevno : null;
    if (d && d.preostalo !== null) sporocilo += ` Danes še ${d.preostalo}${d.meja !== null ? ` od ${d.meja}` : ""}.`;
  }
  return { ok: false, sporocilo: hideSecret(sporocilo, secret) };
}

/**
 * Model, ki ga ponudnik ne pozna vec -> delujoc model istega ponudnika (v tem procesu; trajno ga zapise keys.server.ts).
 * Kljuc zamenjave (slepi pregled M3): ponudnik + naslov + odtis kljuca racuna + model - zamenjava enega racuna nikoli ne preusmeri
 * drugega mimo preizkusa. Vloga je v kljucu samo pri OmniRoute (klici tam nimajo samodejne zamenjave, M2); drugje velja ista izbira
 * za obe vlogi, zato tekoci klic istega racuna s starim modelom dobi zamenjavo asistentke.
 */
function kljucZamenjaveModela(input: ProviderCall, model: string): string {
  const odtis = createHash("sha256").update(input.key ?? "").digest("hex").slice(0, 16);
  const vloga = input.provider === "omniroute" ? (input.vsebinaKlica === false ? "asistentka" : "klici") : "";
  return [input.provider, input.naslov ?? "", odtis, vloga, model].join("|");
}
const zamenjaniModeli = new Map<string, string>();
const izbireVTeku = new Map<string, Promise<{ ok: true; model: string } | { ok: false; sporocilo: string; vzrok?: VzrokNapake }>>();

/** Samo za preizkuse: pozabi zamenjave modelov v tem procesu. */
export function pozabiZamenjaveModelov(): void {
  zamenjaniModeli.clear();
  izbireVTeku.clear();
}

/** Preizkusni klic za samodejno izbiro: neposredno na uradni naslov (brez prehoda), brez zamenjave, brezplacen model ne za klice. */
export async function preizkusiModel(input: ProviderCall): Promise<RezultatPonudnika> {
  if (input.provider === "custom") return { ok: false, sporocilo: "Lasten strežnik nima samodejne izbire modela." };
  const modelKlica = cleanModel(input.model, input.provider);
  if (input.provider === "nvidia" && input.audio) return { ok: false, sporocilo: NVIDIA_BREZ_ZVOKA };
  if (jeBrezplacenModel(modelKlica) && (input.vsebinaKlica !== false || input.audio)) {
    return { ok: false, sporocilo: BREZPLACNI_SAMO_ASISTENTKA };
  }
  if (jeBrezplacenModel(modelKlica) && input.brezplacniDovoljeni !== true) {
    return { ok: false, sporocilo: input.brezplacniZaradiPodatka ? BREZPLACNI_PODATEK_TRETJIH : "OpenRouter: vklopite stikalo za brezplačne modele." };
  }
  const r = await callProviderNeposredno({ ...input, brezZamenjave: true, prehod: undefined });
  // Model, ki pri majhni meji (8 zetonov; pri OpenAI spodnja meja 1024) porabi vse za razmislek, vrne prazno ovojnico s 200: obstaja in dela (D3 velja za pravi odgovor).
  return !r.ok && r.sporocilo === PRAZEN_ODGOVOR ? { ok: true, text: "" } : r;
}

/**
 * Lastnik 24. 11. 2026: ce ponudnik vrne »model ne obstaja/ni na voljo«, Lina SAMA preklopi na delujoc model ISTEGA ponudnika
 * (isti kljuc; nikoli drug ponudnik, B9), ponovi zahtevo, shrani nov model in lastniku v eni vrstici pove, da ga je zamenjala.
 */
async function poZamenjaviModela(input: ProviderCall, model: string, secret: string, status: number): Promise<RezultatPonudnika> {
  if (input.brezZamenjave) return { ok: false, sporocilo: razlogVzroka(input.provider, "model"), vzrok: "model" };
  const zaKlice = input.vsebinaKlica !== false;
  // M2 (slepi pregled): OmniRoute posreduje k razlicnim (tudi brezplacnim, tretjim) ponudnikom; vsebine klica Lina ne preusmeri sama.
  if (input.provider === "omniroute" && zaKlice) {
    return { ok: false, sporocilo: hideSecret(`${razlogVzroka(input.provider, "model")} Za klice izberite model sami.`, secret), vzrok: "model" };
  }
  // Samo shranjen model (klici, ponudnik, izbira asistentke); klicatelj s stalnim, izmerjenim modelom (npr. razumevanje) ga obdrzi.
  const kljuci = await import("./keys.server.ts");
  if (!(await kljuci.jeShranjenModel(input.provider, model).catch(() => false))) {
    return { ok: false, sporocilo: hideSecret(`Ponudnik je zavrnil klic (${status}).`, secret), vzrok: "model" };
  }
  const kljucZamenjave = kljucZamenjaveModela(input, model);
  let izbira = izbireVTeku.get(kljucZamenjave);
  if (!izbira) {
    const { izberiDelujocModel } = await import("./samodejni-model.server.ts");
    izbira = izberiDelujocModel({
      provider: input.provider,
      key: input.key,
      ...(input.project !== undefined ? { project: input.project } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.naslov !== undefined ? { naslov: input.naslov } : {}),
      zaKlice,
      izkljuci: [model],
      istiIzdelovalecKot: model,
    }).finally(() => izbireVTeku.delete(kljucZamenjave));
    izbireVTeku.set(kljucZamenjave, izbira);
  }
  const izid = await izbira;
  if (!izid.ok) return { ok: false, sporocilo: hideSecret(izid.sporocilo, secret), ...(izid.vzrok ? { vzrok: izid.vzrok } : {}) };
  zamenjaniModeli.set(kljucZamenjave, izid.model);
  const ponovno = await callProviderNeposredno({ ...input, model: izid.model, brezZamenjave: true });
  if (!ponovno.ok) return ponovno;
  const obvestilo = `Model ${model} pri ponudniku ${IME_PONUDNIKA[input.provider]} ni več na voljo, zato je Lina preklopila na ${izid.model}.`;
  await kljuci.zamenjajModel(input.provider, model, izid.model, obvestilo, undefined, { zaKlice, kljuc: input.key }).catch(() => undefined);
  return { ...ponovno, povratek: obvestilo };
}

/**
 * D3 (naloga 29): besedilo iz odgovora 200. Uspeh je SAMO JSON ovojnica TEGA ponudnika z besedilom (Anthropic content[], OpenAI-
 * zdruzljivi choices[0].message, Gemini/Vertex candidates[]); surovo telo nikoli ne gre naprej kot odgovor in besedila ponudnika ne
 * vracamo (AGENTS.md: surovega sporocila uporabnik ne vidi). Lasten streznik (custom) ima svojo pot (callLastni).
 * PRAZEN_ODGOVOR = prava ovojnica brez besedila (preverbe z 8 zetoni jo smejo sprejeti); vse drugo (golo besedilo, HTML, prirezan
 * JSON, {error}, ovojnica drugega ponudnika ali tujega programa na vratih OmniRoute) = NEPRICAKOVAN_ODGOVOR.
 */
export function besediloOdgovora(
  provider: BrainProvider,
  raw: string,
): { ok: true; text: string; odrezano?: boolean; filtrirano?: boolean; predmet: Record<string, unknown> } | { ok: false; sporocilo: string; predmet: Record<string, unknown> | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, sporocilo: NEPRICAKOVAN_ODGOVOR, predmet: null };
  }
  const jePredmet = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!jePredmet(parsed)) return { ok: false, sporocilo: NEPRICAKOVAN_ODGOVOR, predmet: null };
  const p = parsed;
  const ne = { ok: false as const, sporocilo: NEPRICAKOVAN_ODGOVOR, predmet: p };
  if (p.error != null || p.type === "error") return ne;
  let ovojnica = false;
  let odrezano = false;
  let filtrirano = false;
  if (provider === "claude") {
    ovojnica = Array.isArray(p.content) && p.content.every((d) => jePredmet(d));
    odrezano = p.stop_reason === "max_tokens";
  } else if (provider === "gemini" || provider === "vertex") {
    const c0 = Array.isArray(p.candidates) ? p.candidates[0] : undefined;
    ovojnica = jePredmet(c0);
    odrezano = jePredmet(c0) && c0.finishReason === "MAX_TOKENS";
  } else {
    const prva = Array.isArray(p.choices) ? (p.choices[0] as unknown) : undefined;
    ovojnica = jePredmet(prva) && jePredmet(prva.message) && prva.error == null && prva.finish_reason !== "error";
    odrezano = jePredmet(prva) && nedokoncanKonec(prva.finish_reason);
    filtrirano = jePredmet(prva) && filtriranKonec(prva.finish_reason);
  }
  if (!ovojnica) return ne;
  let text = "";
  try {
    text = readText(p as Parameters<typeof readText>[0]);
  } catch {
    return ne;
  }
  if (text) return { ok: true, text, odrezano, filtrirano, predmet: p };
  // Prazna ovojnica Anthropic mora biti sporocilo (type message), sicer je tuj predmet z enakim imenom polja.
  if (provider === "claude" && p.type !== "message") return ne;
  return { ok: false, sporocilo: PRAZEN_ODGOVOR, predmet: p };
}

async function callProviderNeposredno(vhod: ProviderCall, ponovitev = false): Promise<RezultatPonudnika> {
  if (vhod.provider === "custom") return callLastni(vhod);
  // Model, ki ga je ponudnik ze zavrnil: takoj nadomestni (tekoci klic ima stari model v pomnilniku); samo isti racun, naslov in vloga.
  const zNaslovom = await zNaslovomOmniroute(vhod);
  const nadomestni = vhod.brezZamenjave ? undefined : zamenjaniModeli.get(kljucZamenjaveModela(zNaslovom, cleanModel(vhod.model, vhod.provider)));
  const input = nadomestni ? { ...zNaslovom, model: nadomestni } : zNaslovom;
  let secret = input.key;
  try {
    if (input.provider === "vertex") {
      secret = await vertexAccessToken();
    }
    const zahtevek = providerRequest(input.provider === "vertex" ? { ...input, key: secret } : input);
    const init = zahtevek.init;
    // pretakanje samo za pogovor z asistentko (brez vsebine klicev, brez priponk) pri Gemini
    const pretok = input.naDelec !== undefined && input.provider === "gemini" && input.vsebinaKlica === false && !input.priponke?.length && !input.audio;
    const url = pretok ? `${zahtevek.url.replace(":generateContent", ":streamGenerateContent")}${zahtevek.url.includes("?") ? "&" : "?"}alt=sse` : zahtevek.url;
    // naloga 69 (N54-4): klicatelj sme izrecno dovoliti daljsi rok (mocan model v pogovoru), najvec kot pri priponkah
    const zgornjaMeja = input.priponke?.length ? PROVIDER_TIMEOUT_PRIPONKE_MS : (input.provider === "omniroute" ? 60_000 : Math.min(PROVIDER_TIMEOUT_PRIPONKE_MS, Math.max(PROVIDER_TIMEOUT_MS, input.zgornjiRokMs ?? 0)));
    const timeoutMs = input.timeoutMs ?? (input.provider === "omniroute" ? 45_000 : undefined);
    const response = await (input.provider === "omniroute" ? omnirouteFetch : httpsFetch)(url, input.signal ? { ...init, signal: input.signal } : init, timeoutMs, zgornjaMeja);
    if (input.provider === "vertex" && ponoviKlicVertexa(secret, response.status) && !ponovitev) {
      await response.body?.cancel().catch(() => undefined);
      return callProviderNeposredno(vhod, true);
    }
    if (response.status >= 300 && response.status < 400) {
      return { ok: false, sporocilo: "Preusmeritev ni dovoljena." };
    }
    const raw = pretok && response.ok && jeTokSse(response) ? await geminiIzToka(response, input.naDelec!) : await besediloZMejo(response, NAJVEC_BAJTOV_ODGOVORA);
    if (!response.ok) {
      const vzrok = vzrokNapake(response.status, raw) ?? (nepodprtoZaModel(response.status, raw) ? "nepodprto" : null);
      const model = cleanModel(input.model, input.provider);
      // Brezplacni modeli OpenRouter imajo svoja sporocila (B6); zamenjava samo za placljive.
      if (vzrok === "model" && !(input.provider === "openrouter" && jeBrezplacenModel(model))) return poZamenjaviModela(input, model, secret, response.status);
      // NALOGA-100c CR14: prevelik vhod pred vejama OpenRouter in Gemini (ti bi ga pokazali kot omejitev oz. kvoto)
      if (vzrok === "vhod") return { ok: false, sporocilo: `Ponudnik je zavrnil klic (${response.status}): vhod je prevelik za model (ERR_INPUT_LIMIT).`, vzrok };
      if (input.provider === "openrouter") {
        const r = await napakaOpenRouter(input, response.status, secret);
        return !r.ok && vzrok ? { ...r, vzrok } : r;
      }
      // Naloga 71: zavrnjen kljuc Gemini dobi navodilo po vzroku (error.details[].reason) s povezavo.
      if (input.provider === "gemini") {
        const navodilo = navodiloKljucaGemini(response.status, raw);
        if (navodilo) return { ok: false, sporocilo: navodilo.sporocilo, vzrok: navodilo.vzrok };
      }
      // Naloga 69: neveljaven ali blokiran kljuc drugih ponudnikov - lastnik izve, kateri kljuc in en korak (ne gola stevilka statusa)
      // NALOGA-100a: prevelik vhod lastnik izve kot vzrok (prej samo stevilka 429, ki je videti kot omejitev hitrosti)
      const besedilo = vzrok === "kljuc" ? sporociloKljuca(input.provider, response.status, raw) : `Ponudnik je zavrnil klic (${response.status}).`;
      return { ok: false, sporocilo: hideSecret(besedilo, secret), ...(vzrok ? { vzrok } : {}) };
    }
    const izid = besediloOdgovora(input.provider, raw);
    // NALOGA-85: zaracunan je tudi odgovor brez besedila (predmet z usage); brez usage se oceni samo uspel odgovor
    const porabaKlica = izid.predmet ? razberiPorabo(izid.predmet) : null;
    if (porabaKlica || izid.ok) zabeleziKlic(input.provider, cleanModel(input.model, input.provider), porabaKlica, "pogovor", () => znakovKlica(input, izid.ok ? izid.text : ""), Boolean(input.audio) || (input.priponke?.length ?? 0) > 0);
    if (!izid.ok) return { ok: false, sporocilo: izid.sporocilo };
    const text = izid.text;
    const koncno = hideSecret(text.slice(0, input.audio ? 2000 : mejaZnakov(input.najvecZnakov)), secret);
    return { ok: true, text: koncno, ...oznakeKonca(izid) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Klic ponudnika ni uspel.";
    // Naloga 71: vzrok »prijava« sprozi preklop na drug kljuc (izbira-mozganov), besedilo pove, kaj klikniti.
    if (message === ADC_MANJKA || jeNapakaPrijave(message)) return { ok: false, sporocilo: message, vzrok: "prijava" };
    if (/redirect/i.test(message)) return { ok: false, sporocilo: "Preusmeritev ni dovoljena." };
    return { ok: false, sporocilo: hideSecret(message, secret) };
  }
}

// --- Klic modela z orodji (Lina programerka F1: vecobratni pogovor, orodja, poraba zetonov) ---------------------------

/** Privzeta meja izhodnih zetonov za klic z orodji (DIZAJN.md razdelek 3). */
export const PRIVZETI_MAX_ZETONOV_ORODJA = 8_000;
export const NAJVEC_ZETONOV_ORODJA = 16_384;

export type PonudnikZOrodji = {
  provider: BrainProvider;
  model: string;
  key: string;
  project?: string;
  location?: string;
  /** Naslov za »custom« ali »omniroute«. */
  naslov?: string;
  /** Stikalo »brezplacni modeli (samo asistentka)« za OpenRouter :free modele. */
  brezplacniDovoljeni?: boolean;
  /** Naloga 81: glej ProviderCall.brezplacniZaradiPodatka. */
  brezplacniZaradiPodatka?: boolean;
};

export type JsonShemaOrodja = {
  type: "object";
  properties?: Record<string, unknown>;
  required?: ReadonlyArray<string>;
  additionalProperties?: boolean;
  [kljuc: string]: unknown;
};

export type DefinicijaOrodja = {
  ime: string;
  opis: string;
  parametri: JsonShemaOrodja;
};

export type KlicOrodja = {
  /** Enolicen ID klica orodja. */
  id: string;
  /** Ime orodja. */
  ime: string;
  /** Preverjeni argumenti kot JSON objekt (nikoli polje ali primitiv). */
  argumenti: Record<string, unknown>;
  /** Gemini 3 thoughtSignature: mora se vrniti v naslednjem obratu, sicer Vertex/Gemini vrne 400. */
  podpis?: string;
};

/** Gemini functionDeclarations so OpenAPI shema: kljuca additionalProperties ne pozna; preverbo naredi orkestrator. */
function shemaZaGemini(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(shemaZaGemini);
  if (!jeJsonObjekt(v)) return v;
  const izhod: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) if (k !== "additionalProperties" && k !== "$schema") izhod[k] = shemaZaGemini(x);
  return izhod;
}

/** Nadomestni id, kadar ga ponudnik ne da: enolicen tudi med obrati (prej se je stevilo zacelo z 1 v vsakem odgovoru). */
const nadomestniId = (pred: string, n: number) => `${pred}-${randomUUID().slice(0, 8)}-${n}`;

export type SporociloOrodja =
  /** izid (naloga 49): sporocilo nese izid ODLOZENEGA klica (izveden po lastnikovi potrditvi) - varovala ga stejejo kot izid orodja.
   * id (naloga 78): id istega klica; dnevnik dejanj pari izid samo po njem (stari zapisi brez id = neznano).
   * orodja (samo v pozivu, kontekst.server.ts): orodja, ki so v strnjenih korakih vrnila izid. */
  | { vloga: "uporabnik"; besedilo: string; izid?: { ime: string; id?: string; zaupno?: true; napaka?: true; orodja?: string[] } }
  | { vloga: "asistent"; besedilo?: string; klici?: ReadonlyArray<KlicOrodja> }
  /** zaupno (naloga 44): izid je iz Lininega bralnega orodja nad delovno kopijo naloge - ne sprozi varovala po nezaupanem besedilu.
   * odlozeno (naloga 49): zacasni izid kode »caka lastnika« (klic NI izveden); varovala ga ne stejejo kot podatek. */
  | { vloga: "orodje"; id: string; ime: string; rezultat: string | Record<string, unknown>; napaka?: boolean; zaupno?: boolean; odlozeno?: true; brezPodatkov?: true; nenalozeno?: true };

export type MoznostiOrodij = {
  system?: string;
  /** Najvec izhodnih zetonov (privzeto 8000, najvec 16384). */
  maxTokens?: number;
  /** Najvec skupnih znakov vhodnih sporocil in sistema (privzeto in najvec NAJVEC_ZNAKOV_VHODA). */
  najvecVhoda?: number;
  /** Temperatura (privzeto 0). Claude in OpenAI (api.openai.com) je ne dobita: novejsi modeli zavrnejo vrednost, ki ni privzeta. */
  temperatura?: number;
  /** Rok klica v ms (privzeto PROVIDER_TIMEOUT_PRIPONKE_MS = 120 s). */
  timeoutMs?: number;
  /** Prekinitev od zunaj. */
  signal?: AbortSignal;
  /** Orkestrator: pred ponovitvijo koraka (poskus od 0) preveri meje, obvesti lastnika in pocaka; false = brez ponovitve. Ponudnik je ne dobi. */
  predPonovitvijo?: (napaka: Extract<RezultatOrodij, { ok: false }>, poskus: number) => Promise<boolean>;
  /** Ali zahteva nosi vsebino telefonskega klica (privzeto false). */
  vsebinaKlica?: boolean;
  /** Pri Claude doda cache_control na system in zadnje orodje (predpomnjenje stalne predpone). */
  predpomniPredpono?: boolean;
  /**
   * Neobvezna dodatna polja zahtevka SAMO za lasten OpenAI-zdruzljiv streznik (»custom«, npr. vLLM/SGLang), kot extra_body v
   * odjemalcu OpenAI (npr. { reasoning_effort: "off" }). Jedra zahtevka (model, messages, tools …) ne morejo prepisati.
   */
  extraBody?: Record<string, unknown>;
  /** Neobvezno polje chat_template_kwargs SAMO za lasten streznik (»custom«), npr. { enable_thinking: false }. */
  chatTemplateKwargs?: Record<string, unknown>;
};

/** »neveljaven-klic«: argumenti klica orodja niso razclenljivi (in odgovor ni bil odrezan); klicatelj model prosi za ponovitev. */
export type RazlogKoncaOrodij = "konec" | "orodje" | "dolzina" | "varnost" | "drugo" | "neveljaven-klic";

export type RezultatOrodij =
  | {
      ok: true;
      besedilo: string;
      klici: KlicOrodja[];
      usage: PorabaZetonov | null;
      razlogKonca: RazlogKoncaOrodij;
      /** Neobrezano besedilo: pri sestavljanju odrezanega odgovora presledki na stiku ostanejo. */
      neobrezano?: string;
      /** Samo ob razlogu »neveljaven-klic«: ime deklariranega orodja (prazno, ce ga model ni zadel) in stalno besedilo napake (nikoli surovi argumenti). */
      neveljavenKlic?: { ime: string; napaka: string };
      zavrzeno?: ZavrzenaPoraba;
      /** Obvestilo lastniku ob koraku (npr. svetovalec je prevzel nalogo, ker izbran model nima dostopa); orkestrator ga zapiše kot dogodek. */
      obvestilo?: string;
    }
  | {
      ok: false;
      sporocilo: string;
      vzrok?: VzrokNapake;
      zavrzeno?: ZavrzenaPoraba;
      /** N8: zahteva ni sla ponudniku (zavrnjena prej) - ni klic modela. */
      brezOmrezja?: true;
      /** Koliko ms naj po navedbi ponudnika klicatelj pocaka pred ponovitvijo (Infinity = dnevna kvota). */
      pocakajMs?: number;
      /** S7 »vprasaj«: ponudnik, ki ga vprasanje za privolitev imenuje (privolitev velja samo zanj). */
      ponudnik?: string;
    };

/**
 * Poraba zavrzenih poskusov istega koraka (slab klic orodja, ki ga je zamenjal drug model): placani odgovori, ki jih klicatelj sicer ne
 * vidi. Doda jo ovoj, ki izbira med modeli (ne callProviderZOrodji); null = ponudnik porabe ni vrnil (klicatelj oceni).
 */
export type ZavrzenaPoraba = Array<PorabaZetonov | null>;

function jeJsonObjekt(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function dolzinaVhodaOrodij(sporocila: ReadonlyArray<SporociloOrodja>, system?: string): number {
  let skupaj = system ? system.length : 0;
  for (const s of sporocila) {
    if (s.vloga === "uporabnik") {
      skupaj += s.besedilo.length;
    } else if (s.vloga === "asistent") {
      if (s.besedilo) skupaj += s.besedilo.length;
      if (s.klici) {
        for (const k of s.klici) {
          skupaj += k.ime.length + JSON.stringify(k.argumenti ?? {}).length;
        }
      }
    } else {
      skupaj += s.ime.length + (typeof s.rezultat === "string" ? s.rezultat.length : JSON.stringify(s.rezultat).length);
    }
  }
  return skupaj;
}

function sporocilaZaGemini(sporocila: ReadonlyArray<SporociloOrodja>): Array<{ role: string; parts: Array<Record<string, unknown>> }> {
  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
  let i = 0;
  while (i < sporocila.length) {
    const s = sporocila[i]!;
    if (s.vloga === "uporabnik") {
      contents.push({ role: "user", parts: [{ text: s.besedilo }] });
      i += 1;
    } else if (s.vloga === "asistent") {
      const parts: Array<Record<string, unknown>> = [];
      if (s.besedilo) parts.push({ text: s.besedilo });
      for (const k of s.klici ?? []) {
        parts.push({ functionCall: { name: k.ime, args: k.argumenti }, ...(k.podpis ? { thoughtSignature: k.podpis } : {}) });
      }
      if (parts.length === 0) parts.push({ text: "" });
      contents.push({ role: "model", parts });
      i += 1;
    } else {
      // Zaporedni rezultati orodij gredo v en obrat user z vec functionResponse deli (zahteva Gemini/Vertex).
      const parts: Array<Record<string, unknown>> = [];
      while (i < sporocila.length && sporocila[i]!.vloga === "orodje") {
        const o = sporocila[i] as Extract<SporociloOrodja, { vloga: "orodje" }>;
        const response =
          typeof o.rezultat === "string"
            ? o.napaka
              ? { error: o.rezultat }
              : { result: o.rezultat }
            : o.napaka
              ? { error: o.rezultat }
              : o.rezultat;
        parts.push({ functionResponse: { name: o.ime, response } });
        i += 1;
      }
      contents.push({ role: "user", parts });
    }
  }
  return contents;
}

function sporocilaZaOpenAI(sporocila: ReadonlyArray<SporociloOrodja>, system?: string): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  if (system) messages.push({ role: "system", content: system });
  for (const s of sporocila) {
    if (s.vloga === "uporabnik") {
      messages.push({ role: "user", content: s.besedilo });
    } else if (s.vloga === "asistent") {
      messages.push({
        role: "assistant",
        content: s.besedilo ?? null,
        ...(s.klici?.length
          ? {
              tool_calls: s.klici.map((k) => ({
                id: k.id,
                type: "function",
                function: { name: k.ime, arguments: JSON.stringify(k.argumenti) },
              })),
            }
          : {}),
      });
    } else {
      messages.push({
        role: "tool",
        tool_call_id: s.id,
        name: s.ime,
        content: typeof s.rezultat === "string" ? s.rezultat : JSON.stringify(s.rezultat),
      });
    }
  }
  return messages;
}

/** Sablone lokalnih modelov (npr. Gemma) zavrnejo dve zaporedni sporocili uporabnika; besedili ostaneta celi, z oznakami <<< >>>. */
function zdruziUporabnika(sporocila: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const izhod: Array<Record<string, unknown>> = [];
  for (const m of sporocila) {
    const prej = izhod.at(-1);
    if (m.role === "user" && prej?.role === "user") izhod[izhod.length - 1] = { ...prej, content: `${prej.content}\n\n${m.content}` };
    else izhod.push(m);
  }
  return izhod;
}

function sporocilaZaClaude(sporocila: ReadonlyArray<SporociloOrodja>): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  let i = 0;
  while (i < sporocila.length) {
    const s = sporocila[i]!;
    if (s.vloga === "uporabnik") {
      messages.push({ role: "user", content: s.besedilo });
      i += 1;
    } else if (s.vloga === "asistent") {
      if (!s.klici?.length) {
        messages.push({ role: "assistant", content: s.besedilo ?? "" });
      } else {
        const bloki: Array<Record<string, unknown>> = [];
        if (s.besedilo) bloki.push({ type: "text", text: s.besedilo });
        for (const k of s.klici) {
          bloki.push({ type: "tool_use", id: k.id, name: k.ime, input: k.argumenti });
        }
        messages.push({ role: "assistant", content: bloki });
      }
      i += 1;
    } else {
      // Zaporedni rezultati orodij gredo v ENO user sporocilo z vec tool_result bloki (zahteva Anthropic API).
      const bloki: Array<Record<string, unknown>> = [];
      while (i < sporocila.length && sporocila[i]!.vloga === "orodje") {
        const o = sporocila[i] as Extract<SporociloOrodja, { vloga: "orodje" }>;
        bloki.push({
          type: "tool_result",
          tool_use_id: o.id,
          content: typeof o.rezultat === "string" ? o.rezultat : JSON.stringify(o.rezultat),
          ...(o.napaka ? { is_error: true } : {}),
        });
        i += 1;
      }
      messages.push({ role: "user", content: bloki });
    }
  }
  return messages;
}

/** Sestavi HTTP zahtevo za klic modela z orodji (Vertex/Gemini, OpenAI-zdruzljivi, Claude). Kljuc je samo v glavi. */
export function providerRequestZOrodji(
  ponudnik: PonudnikZOrodji,
  sporocila: ReadonlyArray<SporociloOrodja>,
  orodja: ReadonlyArray<DefinicijaOrodja>,
  moznosti: MoznostiOrodij = {},
): { url: string; init: RequestInit } {
  const model = cleanModel(ponudnik.model, ponudnik.provider);
  const maxTokens = Math.max(
    1,
    Math.min(NAJVEC_ZETONOV_ORODJA, Math.floor(Number.isFinite(moznosti.maxTokens) ? (moznosti.maxTokens as number) : PRIVZETI_MAX_ZETONOV_ORODJA)),
  );
  const temperatura = typeof moznosti.temperatura === "number" && Number.isFinite(moznosti.temperatura) ? moznosti.temperatura : 0;
  const headers: Record<string, string> = { "content-type": "application/json" };
  let url = "";
  let body: unknown;

  if (ponudnik.provider === "gemini" || ponudnik.provider === "vertex") {
    if (ponudnik.provider === "gemini") {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      headers["x-goog-api-key"] = ponudnik.key;
    } else {
      const project = gcpProject(ponudnik.project);
      if (!project) throw new Error("Vpišite ID projekta Google Cloud.");
      const location = gcpLocation(ponudnik.location);
      if (!ponudnik.key) throw new Error(ADC_MANJKA);
      const razlicica = podpiraMinimalniRazmislek(model) ? "v1beta1" : "v1";
      url = `https://aiplatform.googleapis.com/${razlicica}/projects/${project}/locations/${location}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
      headers.authorization = `Bearer ${ponudnik.key}`;
      Object.assign(headers, glavaProjekta(project, ponudnik.key));
    }
    body = {
      ...(moznosti.system ? { systemInstruction: { parts: [{ text: moznosti.system }] } } : {}),
      contents: sporocilaZaGemini(sporocila),
      ...(orodja.length > 0
        ? {
            tools: [
              {
                functionDeclarations: orodja.map((o) => ({
                  name: o.ime,
                  description: o.opis,
                  parameters: shemaZaGemini(o.parametri),
                })),
              },
            ],
          }
        : {}),
      generationConfig: {
        maxOutputTokens: maxTokens,
        ...(geminiSprejmeTemperaturo(model) ? { temperature: temperatura } : {}),
      },
    };
  } else if (
    ponudnik.provider === "openai" ||
    ponudnik.provider === "grok" ||
    ponudnik.provider === "openrouter" ||
    ponudnik.provider === "omniroute" ||
    ponudnik.provider === "nvidia" ||
    ponudnik.provider === "custom"
  ) {
    if (ponudnik.provider === "custom") {
      const izid = normirajNaslov(ponudnik.naslov);
      if (!izid.ok) throw new Error(izid.razlog);
      url = `${izid.naslov}/chat/completions`;
      if (ponudnik.key) headers.authorization = `Bearer ${ponudnik.key}`;
    } else if (ponudnik.provider === "omniroute") {
      const omniroute = veljavenNaslovOmniroute(ponudnik.naslov ?? OMNIROUTE_PRIVZETI_NASLOV);
      if (!omniroute) throw new Error("Naslov OmniRoute ni veljaven: http samo za 127.0.0.1 ali localhost, sicer https.");
      url = `${omniroute}/chat/completions`;
      headers.authorization = `Bearer ${ponudnik.key}`;
    } else {
      url =
        ponudnik.provider === "openai"
          ? "https://api.openai.com/v1/chat/completions"
          : ponudnik.provider === "openrouter"
            ? "https://openrouter.ai/api/v1/chat/completions"
            : ponudnik.provider === "nvidia"
              ? NVIDIA_NASLOV
              : "https://api.x.ai/v1/chat/completions";
      headers.authorization = `Bearer ${ponudnik.key}`;
      if (ponudnik.provider === "openrouter") headers["X-Title"] = "Lina";
    }
    // Dokumentacija OpenAI (7. 12. 2026): gpt-6.1-terra, gpt-6.2-sol in gpt-6.2-astra za klice orodij zahtevajo Responses API (Lina
    // ga nima); gpt-6-luna jih v Chat Completions podpira samo z reasoning_effort "none". Samo api.openai.com, drugi ponudniki ne.
    const orodjaOpenAI = ponudnik.provider === "openai" && orodja.length > 0;
    if (orodja.length > 0 && openaiBrezOrodij(ponudnik.provider, model)) {
      // tocka 9: izbira za programiranje izbere ponudnika; model OpenAI z orodji vzame izmed shranjenih (orkestrator.server.ts)
      throw new Error(`Model ${model} pri OpenAI ne podpira orodij prek tega vmesnika. Za programiranje pri OpenAI dodajte model gpt-6-luna (Nastavitve → Možgani) ali za programiranje izberite drugega ponudnika.`);
    }
    // naloga 9 V11 (B9): klic z orodji nosi izide orodij (datoteke, splet), ne samo pogovor lastnika - deny vedno, tudi za :free
    body = {
      model,
      ...mejaInTemperatura(ponudnik.provider, maxTokens, temperatura),
      ...(orodjaOpenAI && /^gpt-6(\.\d+)?-luna(-|$)/i.test(model) ? { reasoning_effort: "none" } : {}),
      messages:
        ponudnik.provider === "custom"
          ? urediRezultateOrodij(zdruziUporabnika(sporocilaZaOpenAI(sporocila, moznosti.system)))
          : urediRezultateOrodij(sporocilaZaOpenAI(sporocila, moznosti.system)),
      ...(orodja.length > 0
        ? {
            tools: orodja.map((o) => ({
              type: "function",
              function: { name: o.ime, description: o.opis, parameters: o.parametri },
            })),
          }
        : {}),
      ...(ponudnik.provider === "openrouter" ? { provider: { data_collection: "deny" } } : {}),
      ...(ponudnik.provider === "nvidia" ? { stream: false } : {}),
      ...(ponudnik.provider === "custom" && (moznosti.extraBody !== undefined || moznosti.chatTemplateKwargs !== undefined)
        ? dodatnaPoljaZahtevka(moznosti.extraBody, moznosti.chatTemplateKwargs)
        : {}),
    };
  } else {
    url = "https://api.anthropic.com/v1/messages";
    headers["x-api-key"] = ponudnik.key;
    headers["anthropic-version"] = "2023-06-01";
    const predpomni = moznosti.predpomniPredpono === true;
    const systemField = moznosti.system
      ? predpomni
        ? [{ type: "text", text: moznosti.system, cache_control: { type: "ephemeral" } }]
        : moznosti.system
      : undefined;
    // Naloga 29 (D1): Anthropic vrne 400 za temperature, ki ni privzet, na Claude 4.7 in novejsih (model-deprecations, 26. 11. 2026): moznosti.temperatura tu ne velja.
    body = {
      model,
      max_tokens: maxTokens,
      ...(systemField !== undefined ? { system: systemField } : {}),
      messages: sporocilaZaClaude(sporocila),
      ...(orodja.length > 0
        ? {
            tools: orodja.map((o, idx) => ({
              name: o.ime,
              description: o.opis,
              input_schema: o.parametri,
              ...(predpomni && idx === orodja.length - 1 ? { cache_control: { type: "ephemeral" } } : {}),
            })),
          }
        : {}),
    };
  }

  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && ponudnik.provider !== "omniroute" && ponudnik.provider !== "custom") {
    throw new Error("Klic ponudnika je dovoljen samo prek https.");
  }
  if (ponudnik.key && parsed.href.includes(ponudnik.key)) throw new Error("Ključ ne sme biti v naslovu.");
  if (ponudnik.provider === "openrouter" && parsed.hostname !== "openrouter.ai") {
    throw new Error("OpenRouter sme klicati samo openrouter.ai.");
  }
  if (jeTujGostiteljNvidia(ponudnik.provider, parsed.hostname)) throw new Error(NVIDIA_SAMO_SVOJ_GOSTITELJ);
  if (ponudnik.provider === "vertex" && parsed.hostname !== "aiplatform.googleapis.com") {
    throw new Error("Vertex sme klicati samo aiplatform.googleapis.com.");
  }

  return {
    url,
    init: {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  };
}

function besediloIzOpenAIVsebine(vsebina: unknown): string {
  if (typeof vsebina === "string") return vsebina;
  if (Array.isArray(vsebina)) {
    return vsebina
      .map((d) => (jeJsonObjekt(d) && typeof d.text === "string" ? d.text : ""))
      .join("");
  }
  return "";
}

/**
 * Razbere odgovor klica z orodji v enotno obliko.
 * Ce so argumenti kateregakoli klica orodja napacen JSON ali ne-objekt, vrne { ok: false } (brez izvedbe orodij).
 */
export function razberiOdgovorZOrodji(provider: BrainProvider, surovo: string): RezultatOrodij {
  let json: unknown;
  try {
    json = JSON.parse(surovo);
  } catch {
    return { ok: false, sporocilo: "Ponudnik ni vrnil veljavnega JSON odgovora." };
  }
  if (!jeJsonObjekt(json)) {
    return { ok: false, sporocilo: "Ponudnik ni vrnil veljavnega JSON odgovora." };
  }
  const usage = razberiPorabo(json);

  if (provider === "gemini" || provider === "vertex") {
    const candidates = Array.isArray(json.candidates) ? json.candidates : null;
    const prvi = candidates && jeJsonObjekt(candidates[0]) ? candidates[0] : null;
    if (!prvi) return { ok: false, sporocilo: "Ponudnik ni vrnil odgovora." };
    const finishReason = typeof prvi.finishReason === "string" ? prvi.finishReason : "";
    if (finishReason === "MALFORMED_FUNCTION_CALL") {
      return { ok: false, sporocilo: "Model je vrnil neveljaven klic orodja." };
    }
    const content = jeJsonObjekt(prvi.content) ? prvi.content : null;
    const parts = content && Array.isArray(content.parts) ? content.parts : [];
    const besediloDeli: string[] = [];
    const klici: KlicOrodja[] = [];
    for (const part of parts) {
      if (!jeJsonObjekt(part)) continue;
      if (typeof part.text === "string") besediloDeli.push(part.text);
      if (part.functionCall !== undefined) {
        if (!jeJsonObjekt(part.functionCall)) {
          return { ok: false, sporocilo: "Klic orodja v odgovoru ni veljaven." };
        }
        const ime = typeof part.functionCall.name === "string" ? part.functionCall.name.trim() : "";
        if (!ime) return { ok: false, sporocilo: "Klic orodja nima imena." };
        const args = part.functionCall.args;
        if (args !== undefined && !jeJsonObjekt(args)) {
          return { ok: false, sporocilo: "Argumenti orodja morajo biti veljaven JSON objekt." };
        }
        const id =
          typeof part.functionCall.id === "string" && part.functionCall.id.trim()
            ? part.functionCall.id.trim()
            : nadomestniId("gemini", klici.length + 1);
        const podpis = typeof part.thoughtSignature === "string" && part.thoughtSignature ? part.thoughtSignature : undefined;
        klici.push({ id, ime, argumenti: args ?? {}, ...(podpis ? { podpis } : {}) });
      }
    }
    let razlogKonca: RazlogKoncaOrodij;
    if (finishReason === "STOP") {
      razlogKonca = klici.length > 0 ? "orodje" : "konec";
    } else if (finishReason === "MAX_TOKENS") {
      razlogKonca = "dolzina";
    } else if (/^(SAFETY|RECITATION|BLOCKLIST|PROHIBITED_CONTENT|SPII)$/.test(finishReason)) {
      razlogKonca = "varnost";
    } else {
      razlogKonca = klici.length > 0 ? "orodje" : "drugo";
    }
    return { ok: true, besedilo: besediloDeli.join("").trim(), neobrezano: besediloDeli.join(""), klici, usage, razlogKonca };
  }

  if (provider === "claude") {
    const content = Array.isArray(json.content) ? json.content : null;
    if (!content) return { ok: false, sporocilo: "Ponudnik ni vrnil vsebine odgovora." };
    const besediloDeli: string[] = [];
    const klici: KlicOrodja[] = [];
    for (const blok of content) {
      if (!jeJsonObjekt(blok)) continue;
      if (blok.type === "text" && typeof blok.text === "string") {
        besediloDeli.push(blok.text);
      } else if (blok.type === "tool_use") {
        const ime = typeof blok.name === "string" ? blok.name.trim() : "";
        if (!ime) return { ok: false, sporocilo: "Klic orodja nima imena." };
        if (!jeJsonObjekt(blok.input)) {
          return { ok: false, sporocilo: "Argumenti orodja morajo biti veljaven JSON objekt." };
        }
        const id = typeof blok.id === "string" && blok.id.trim() ? blok.id.trim() : nadomestniId("claude", klici.length + 1);
        klici.push({ id, ime, argumenti: blok.input });
      }
    }
    const stopReason = typeof json.stop_reason === "string" ? json.stop_reason : "";
    let razlogKonca: RazlogKoncaOrodij;
    if (stopReason === "tool_use") {
      razlogKonca = "orodje";
    } else if (stopReason === "end_turn" || stopReason === "stop_sequence") {
      razlogKonca = klici.length > 0 ? "orodje" : "konec";
    } else if (stopReason === "max_tokens") {
      razlogKonca = "dolzina";
    } else if (stopReason === "refusal") {
      razlogKonca = "varnost";
    } else {
      razlogKonca = klici.length > 0 ? "orodje" : "drugo";
    }
    return { ok: true, besedilo: besediloDeli.join("").trim(), neobrezano: besediloDeli.join(""), klici, usage, razlogKonca };
  }

  // OpenAI-zdruzljivi: openai, grok, openrouter, omniroute, custom.
  if (jeJsonObjekt(json.error) && typeof json.error.message === "string" && json.error.message.trim()) {
    // besedilo napake ponudnika lahko vsebuje del vhoda ali ime racuna: v odgovor gre stalno besedilo
    return { ok: false, sporocilo: "Ponudnik je vrnil napako." };
  }
  const choices = Array.isArray(json.choices) ? json.choices : null;
  const izbira = choices && jeJsonObjekt(choices[0]) ? choices[0] : null;
  if (!izbira) return { ok: false, sporocilo: "Ponudnik ni vrnil odgovora." };
  const message = jeJsonObjekt(izbira.message) ? izbira.message : null;
  if (!message) return { ok: false, sporocilo: "Ponudnik ni vrnil sporočila." };

  const neobrezano = besediloIzOpenAIVsebine(message.content);
  const besedilo = neobrezano.trim();
  const klici: KlicOrodja[] = [];
  const finishReason = typeof izbira.finish_reason === "string" ? izbira.finish_reason : "";
  // Ideja: OpenWorker (MIT), coworker/engine.py - nerazclenljiv klic orodja ni napaka ponudnika. Odrez (length) gre v obstojeci opomnik
  // »dolzina«, sicer »neveljaven-klic«; noben klic iz tega odgovora se ne izvede, surovi argumenti in sporocilo JSON.parse ne gredo naprej.
  // Varnostni filter ima prednost pred slabim klicem (ponovitev zavrnjenega odgovora ni popravek).
  const neveljaven = (ime: string, napaka: string): RezultatOrodij =>
    finishReason === "length" || finishReason === "content_filter"
      ? { ok: true, besedilo, neobrezano, klici: [], usage, razlogKonca: finishReason === "length" ? "dolzina" : "varnost" }
      : { ok: true, besedilo: "", klici: [], usage, razlogKonca: "neveljaven-klic", neveljavenKlic: { ime: ime.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 64), napaka } };
  if (message.tool_calls !== undefined && message.tool_calls !== null) {
    if (!Array.isArray(message.tool_calls)) {
      return { ok: false, sporocilo: "Polje tool_calls v odgovoru ni seznam." };
    }
    for (const tc of message.tool_calls) {
      if (!jeJsonObjekt(tc) || !jeJsonObjekt(tc.function)) {
        return { ok: false, sporocilo: "Klic orodja v odgovoru ni veljaven." };
      }
      const ime = typeof tc.function.name === "string" ? tc.function.name.trim() : "";
      if (!ime) return { ok: false, sporocilo: "Klic orodja nima imena." };
      const suroviArg = tc.function.arguments;
      let argumenti: Record<string, unknown>;
      if (typeof suroviArg === "string") {
        if (!suroviArg.trim()) {
          return neveljaven(ime, "Argumenti orodja niso veljaven JSON.");
        }
        let razclenjeno: unknown;
        try {
          razclenjeno = JSON.parse(suroviArg);
        } catch {
          return neveljaven(ime, "Argumenti orodja niso veljaven JSON.");
        }
        if (!jeJsonObjekt(razclenjeno)) {
          return neveljaven(ime, "Argumenti orodja morajo biti veljaven JSON objekt.");
        }
        argumenti = razclenjeno;
      } else if (jeJsonObjekt(suroviArg)) {
        argumenti = suroviArg;
      } else {
        return neveljaven(ime, "Argumenti orodja morajo biti veljaven JSON objekt.");
      }
      const id = typeof tc.id === "string" && tc.id.trim() ? tc.id.trim() : nadomestniId("openai", klici.length + 1);
      klici.push({ id, ime, argumenti });
    }
  }

  let razlogKonca: RazlogKoncaOrodij;
  if (finishReason === "tool_calls" || finishReason === "function_call") {
    razlogKonca = "orodje";
  } else if (finishReason === "stop") {
    razlogKonca = klici.length > 0 ? "orodje" : "konec";
  } else if (finishReason === "length") {
    razlogKonca = "dolzina";
  } else if (finishReason === "content_filter") {
    razlogKonca = "varnost";
  } else {
    razlogKonca = klici.length > 0 ? "orodje" : "drugo";
  }

  return { ok: true, besedilo, neobrezano, klici, usage, razlogKonca };
}

/** Nadomestna pot: XML klici orodij Qwen v besedilu odgovora lastnega streznika (glej klicZOrodji). */
function xmlKliciIzBesedila(izid: RezultatOrodij, surovo: string, orodja: ReadonlyArray<DefinicijaOrodja>): RezultatOrodij {
  if (!izid.ok || izid.klici.length > 0 || izid.neveljavenKlic || orodja.length === 0) return izid;
  if (izid.razlogKonca === "dolzina" || izid.razlogKonca === "varnost") return izid;
  const neobrezano = izid.neobrezano ?? izid.besedilo;
  if (!neobrezano.includes("<tool_call>")) return izid;
  // neprazni ali neveljavni strukturirani tool_calls: nadomestna pot ne velja (manjkajoc, null ali prazen seznam je dovoljen)
  try {
    const json = JSON.parse(surovo) as { choices?: Array<{ message?: { tool_calls?: unknown } }> };
    const tc = json.choices?.[0]?.message?.tool_calls;
    if (tc !== undefined && tc !== null && !(Array.isArray(tc) && tc.length === 0)) return izid;
  } catch {
    return izid;
  }
  const xml = razcleniXmlKliceOrodij(neobrezano, orodja);
  if (xml.zavrnjeno || xml.klici.length === 0) return izid;
  return {
    ...izid,
    besedilo: xml.besedilo,
    neobrezano: xml.besedilo,
    klici: xml.klici.map((k, n) => ({ id: nadomestniId("qwen-xml", n + 1), ime: k.ime, argumenti: k.argumenti })),
    razlogKonca: "orodje",
  };
}

/**
 * Vecobratni klic modela z orodji za Vertex/Gemini, OpenAI-zdruzljive (OpenAI, Grok, OpenRouter, OmniRoute, custom) in Claude.
 * Ne uporablja 6000-znakovne meje pogovora (velja meja bajtov NAJVEC_BAJTOV_ODGOVORA); zabelezi porabo zetonov.
 */
export async function callProviderZOrodji(
  ponudnik: PonudnikZOrodji,
  sporocila: ReadonlyArray<SporociloOrodja>,
  orodja: ReadonlyArray<DefinicijaOrodja>,
  moznosti: MoznostiOrodij = {},
): Promise<RezultatOrodij> {
  // N8: zavrnitev, preden je zahteva sla ponudniku (meja, model brez orodij, kljuc), ni klic modela
  const stanje: { poslano: boolean; pocakajMs?: number } = { poslano: false };
  const r = await klicZOrodji(ponudnik, sporocila, orodja, moznosti, stanje);
  if (r.ok) return r;
  return { ...r, ...(stanje.poslano ? {} : { brezOmrezja: true as const }), ...(stanje.pocakajMs === undefined ? {} : { pocakajMs: stanje.pocakajMs }) };
}

async function klicZOrodji(
  ponudnik: PonudnikZOrodji,
  sporocila: ReadonlyArray<SporociloOrodja>,
  orodja: ReadonlyArray<DefinicijaOrodja>,
  moznosti: MoznostiOrodij,
  stanje: { poslano: boolean; pocakajMs?: number },
  ponovitev = false,
): Promise<RezultatOrodij> {
  if (!sporocila.length) {
    return { ok: false, sporocilo: "Manjkajo sporočila za klic modela." };
  }
  const mejaVhoda = Math.max(1, Math.min(NAJVEC_ZNAKOV_VHODA, Math.floor(moznosti.najvecVhoda ?? NAJVEC_ZNAKOV_VHODA)));
  if (dolzinaVhodaOrodij(sporocila, moznosti.system) > mejaVhoda) {
    return { ok: false, sporocilo: "Vhod presega največjo dovoljeno dolžino." };
  }

  const model = cleanModel(ponudnik.model, ponudnik.provider);
  const vsebinaKlica = moznosti.vsebinaKlica === true;
  if (jeBrezplacenModel(model) && vsebinaKlica) {
    return { ok: false, sporocilo: BREZPLACNI_SAMO_ASISTENTKA };
  }
  if (jeBrezplacenModel(model) && ponudnik.brezplacniDovoljeni !== true) {
    return { ok: false, sporocilo: ponudnik.brezplacniZaradiPodatka ? BREZPLACNI_PODATEK_TRETJIH : "OpenRouter: vklopite stikalo za brezplačne modele." };
  }
  const zavrnitev = await zavrnitevZaKlic(ponudnik.provider, ponudnik.naslov, vsebinaKlica);
  if (zavrnitev) return { ok: false, sporocilo: zavrnitev };
  const meja = await zavrnitevMeje(ponudnik.provider, model, vsebinaKlica);
  if (meja) return { ok: false, sporocilo: meja, vzrok: "meja-porabe" };

  let zNaslovom = ponudnik;
  if (ponudnik.provider === "omniroute" && !ponudnik.naslov) {
    const { naslovOmniroute } = await import("./keys.server.ts");
    zNaslovom = { ...ponudnik, naslov: (await naslovOmniroute().catch(() => null)) ?? OMNIROUTE_PRIVZETI_NASLOV };
  }

  let secret = zNaslovom.key;
  try {
    if (zNaslovom.provider === "vertex") {
      secret = await vertexAccessToken();
    }
    const { url, init } = providerRequestZOrodji(
      zNaslovom.provider === "vertex" ? { ...zNaslovom, key: secret } : zNaslovom,
      sporocila,
      orodja,
      moznosti,
    );
    const reqInit = moznosti.signal ? { ...init, signal: moznosti.signal } : init;
    const rok = moznosti.timeoutMs ?? PROVIDER_TIMEOUT_PRIPONKE_MS;
    const niZagnan = zNaslovom.provider === "custom" ? await zagotoviLokalneVRoku(zNaslovom.naslov, rok) : null;
    if (niZagnan) return { ok: false, sporocilo: niZagnan };
    stanje.poslano = true;
    const response =
      zNaslovom.provider === "custom"
        ? await lastniFetch(url, reqInit, rok, PROVIDER_TIMEOUT_PRIPONKE_MS)
        : zNaslovom.provider === "omniroute"
          ? await omnirouteFetch(url, reqInit, rok, PROVIDER_TIMEOUT_PRIPONKE_MS)
          : await httpsFetch(url, reqInit, rok, PROVIDER_TIMEOUT_PRIPONKE_MS);

    if (zNaslovom.provider === "vertex" && ponoviKlicVertexa(secret, response.status) && !ponovitev) {
      await response.body?.cancel().catch(() => undefined);
      return klicZOrodji(ponudnik, sporocila, orodja, moznosti, stanje, true);
    }
    if (response.status >= 300 && response.status < 400) {
      return { ok: false, sporocilo: "Preusmeritev ni dovoljena." };
    }
    const raw = await besediloZMejo(response, NAJVEC_BAJTOV_ODGOVORA);
    if (!response.ok) {
      stanje.pocakajMs = casCakanja(response.headers, raw);
      const vzrok = vzrokNapake(response.status, raw) ?? (nepodprtoZaModel(response.status, raw) ? "nepodprto" : null);
      if (zNaslovom.provider === "openrouter") {
        const sporocilo =
          razlogOpenRouter(response.status, {
            model,
            brezplacniDovoljeni: zNaslovom.brezplacniDovoljeni === true,
            asistentka: !vsebinaKlica,
            vednoDeny: true, // klic z orodji vedno z deny (V11)
          }) ?? `Ponudnik je zavrnil klic (${response.status}).`;
        return { ok: false, sporocilo: hideSecret(sporocilo, secret), ...(vzrok ? { vzrok } : {}) };
      }
      // Naloga 71: tudi klic z orodji (orkestrator) pove vzrok zavrnitve kljuca Gemini s povezavo.
      if (zNaslovom.provider === "gemini") {
        const navodilo = navodiloKljucaGemini(response.status, raw);
        if (navodilo) return { ok: false, sporocilo: navodilo.sporocilo, vzrok: navodilo.vzrok };
      }
      return {
        ok: false,
        sporocilo: hideSecret(`Ponudnik je zavrnil klic (${response.status}).`, secret),
        ...(vzrok ? { vzrok } : {}),
      };
    }

    const razbrano = razberiOdgovorZOrodji(zNaslovom.provider, raw);
    // Nadomestna pot za lasten streznik (»custom«): model Qwen je klic orodja zapisal kot XML <tool_call><function=…> v besedilo
    // in strukturiranih tool_calls ni. Pretvori se samo, ce ni strukturiranih klicev, odgovor ni odrezan/filtriran in je VSAK blok
    // veljaven klic deklariranega orodja; sicer ostane izid nespremenjen (orkestrator puscen klic obravnava kot doslej).
    const izid = zNaslovom.provider === "custom" ? xmlKliciIzBesedila(razbrano, raw, orodja) : razbrano;
    if (!izid.ok) {
      return { ok: false, sporocilo: hideSecret(izid.sporocilo, secret) };
    }
    // definicije orodij so del poslanega vhoda (merilo verjetnosti in zgornja meja)
    zabeleziKlic(zNaslovom.provider, model, izid.usage, "orodja", () => JSON.stringify(sporocila).length + (moznosti.system?.length ?? 0) + JSON.stringify(orodja).length + izid.besedilo.length + JSON.stringify(izid.klici).length);
    return {
      ...izid,
      besedilo: hideSecret(izid.besedilo, secret),
      // ime iz odgovora modela je nezaupljivo (skrajsan kljuc uide hideSecret): naprej gre samo ime deklariranega orodja tega klica, sicer prazno
      ...(izid.neveljavenKlic ? { neveljavenKlic: { ...izid.neveljavenKlic, ime: orodja.some((o) => o.ime === izid.neveljavenKlic!.ime) ? izid.neveljavenKlic.ime : "" } } : {}),
      // model lahko kljuc ponovi tudi v argumentih; JSON.stringify ubezi narekovaje, zato zamenjava ostane veljaven JSON
      klici: izid.klici.map((k) => ({ ...k, argumenti: JSON.parse(hideSecret(JSON.stringify(k.argumenti), secret)) as Record<string, unknown> })),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Klic ponudnika ni uspel.";
    // Naloga 71: vzrok »prijava« sprozi preklop na drug kljuc tudi v klicu z orodji (orkestrator).
    if (message === ADC_MANJKA || jeNapakaPrijave(message)) return { ok: false, sporocilo: message, vzrok: "prijava" };
    if (error instanceof Error && error.name === "TimeoutError") return { ok: false, sporocilo: "Ponudnik ni odgovoril pravočasno." };
    if (/redirect/i.test(message)) return { ok: false, sporocilo: "Preusmeritev ni dovoljena." };
    return { ok: false, sporocilo: hideSecret(message, secret) };
  }
}
