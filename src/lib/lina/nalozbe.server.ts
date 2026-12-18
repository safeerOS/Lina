/**
 * Nalozbe (lastnik 17. 12. 2026: »Zelim da mi lina svetuje pri nalozbah ... odlocim se sam«): Lina pomaga premisliti nalozbe
 * (delnice, kriptovalute, plemenite kovine), odloca lastnik.
 * Meje: Lina NIKOLI ne kupi, ne proda, ne prenese in se ne poveze z borznim posrednikom, borzo ali denarnico - poti kode za narocila ni
 * (samo GET tecajev). Pozicije so zasebni podatki: samo lokalno (<data>/nalozbe.json, 0600 prek writeJson). Simbol gre samo viru tecaja:
 * delnice in kovine -> query1.finance.yahoo.com, kripto -> api.coingecko.com (tocen gostitelj, https, preusmeritve preverjene, rok 20 s,
 * meja 2 MB). Yahoo Finance je NEURADEN vmesnik (brez kljuca): lahko preneha delovati ali blokira; takrat se pozicija preskoci z razlogom
 * (brez piskotkov, crumba ali obhoda zascite pred roboti).
 * Metrike se izracunajo lokalno (ciste funkcije). Komentarji brez sumnikov.
 */
import { requireOwner } from "./auth.server.ts";
import { varenGet } from "./knjige.server.ts";
import { readJsonFile, resolveDataDir, writeJson } from "./store.server.ts";
import { cgJson, GOSTITELJ_COINGECKO, KRIPTO_ID_RE, napakaVira, type CgOdv } from "./kripto-trg.server.ts";
import { povzetekTehnicne, type Sveca } from "./tehnicna.ts";

export { GOSTITELJ_COINGECKO, KRIPTO_ID_RE };

export type NalozbeOdv = CgOdv & { /** skupni rok na pozicijo (tudi cakanje v vrsti CoinGecko); privzeto 60 s */ rokPozicijeMs?: number };
export const ROK_POZICIJE_MS = 60_000;
export type VrstaNalozbe = "delnica" | "kripto" | "kovina";
export type Pozicija = { simbol: string; vrsta: VrstaNalozbe; kolicina: number; nakupnaCena?: number; valuta?: string };
export type Tocka = { datum: string; cena: number };

export const DATOTEKA_NALOZB = "nalozbe.json";
export const NAJVEC_POZICIJ = 30;
export const SIMBOL_RE = /^[A-Za-z0-9.^-]{1,15}$/;
/** Kovine kot terminske pogodbe Yahoo (najblizji rok, USD za troy unco; kolicina kovine je v uncah); sprejmemo tudi stara imena. */
export const KOVINE: Readonly<Record<string, string>> = { xauusd: "GC=F", xagusd: "SI=F", xptusd: "PL=F", xpdusd: "PA=F" };
const KOVINE_YAHOO: ReadonlySet<string> = new Set(Object.values(KOVINE));
const KRIPTO_OZNAKE: Readonly<Record<string, string>> = {
  btc: "bitcoin", eth: "ethereum", sol: "solana", ada: "cardano", xrp: "ripple", dot: "polkadot", ltc: "litecoin", doge: "dogecoin",
};
export const GOSTITELJ_YAHOO: ReadonlySet<string> = new Set(["query1.finance.yahoo.com"]);
/** Splosen UA (Yahoo pogosto zavrne odjemalce brez njega; ni preizkuseno brez UA), nic drugega: brez piskotkov in crumba. */
export const GLAVE_YAHOO = { "user-agent": "Mozilla/5.0" };
export const ROK_TECAJA_MS = 20_000;
export const NAJVEC_BAJTOV_TECAJA = 2 * 1024 * 1024;
const VRSTE: ReadonlySet<string> = new Set(["delnica", "kripto", "kovina"]);
const NAJVEC_KOLICINE = 1e12;

export const OPOZORILO = {
  sl: "To ni priporočilo licenciranega finančnega svetovalca; odločitev je vaša.",
  en: "This is not a recommendation from a licensed financial advisor; the decision is yours.",
};
/** Navodilo modelu: koncni odgovor lastniku nosi opozorilo (orkestrator ga lastniku pokaze tudi kot dogodek naloge). */
export const NAVODILO_OPOZORILA = "V odgovoru lastniku navedi zgornje opozorilo (v njegovem jeziku) in da odloci lastnik; ne predlagaj nakupa ali prodaje kot dejanja Line.";
export const OPOMBA_KOVINE_TERMINSKE = {
  sl: "Kovine: cene so terminske pogodbe najbližjega roka (futures), ne promptne (spot).",
  en: "Metals: prices are front-month futures, not spot.",
};
export const OPOMBA_YAHOO = "Tečaji delnic in kovin: Yahoo Finance je neuradni vmesnik in lahko preneha delovati. / Stock and metal quotes: Yahoo Finance is an unofficial interface and may stop working.";
export const OPOMBA_KRIPTO_KOVINE = {
  sl: "Kripto in kovine: višja nihajnost, brez dividend, tveganje hrambe in skrbništva.",
  en: "Crypto and metals: higher volatility, no dividends, storage and custody risk.",
};

// --- pozicije ---------------------------------------------------------------------------------------------------------

const stevilo = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);

/** Preveri in poenoti pozicijo (vnos modela ali zapis z diska); simbol gre pozneje v naslov vira, zato vedno skozi to. */
export function preveriPozicijo(x: unknown): { ok: true; p: Pozicija } | { ok: false; razlog: string } {
  if (!x || typeof x !== "object") return { ok: false, razlog: "Pozicija ni objekt." };
  const o = x as Record<string, unknown>;
  const vrsta = (o.vrsta ?? "delnica") as string;
  if (typeof vrsta !== "string" || !VRSTE.has(vrsta)) return { ok: false, razlog: "Vrsta je delnica, kripto ali kovina." };
  if (typeof o.simbol !== "string") return { ok: false, razlog: "Manjka simbol." };
  let simbol = o.simbol.trim();
  let valuta: string | undefined;
  if (vrsta === "delnica") {
    if (!SIMBOL_RE.test(simbol)) return { ok: false, razlog: "Neveljaven simbol delnice (najvec 15 znakov: crke, stevke, . ^ -)." };
    simbol = simbol.toUpperCase();
  } else if (vrsta === "kovina") {
    const s = simbol.toLowerCase();
    simbol = Object.hasOwn(KOVINE, s) ? KOVINE[s] : simbol.toUpperCase();
    if (!KOVINE_YAHOO.has(simbol)) return { ok: false, razlog: `Kovina mora biti ena od: ${Object.keys(KOVINE).join(", ")} ali ${[...KOVINE_YAHOO].join(", ")}.` };
    valuta = "USD";
  } else {
    const s = simbol.toLowerCase();
    simbol = Object.hasOwn(KRIPTO_OZNAKE, s) ? KRIPTO_OZNAKE[s] : s;
    if (!KRIPTO_ID_RE.test(simbol)) return { ok: false, razlog: "Neveljaven id kriptovalute (CoinGecko id, npr. bitcoin)." };
    valuta = "EUR";
  }
  const kolicina = stevilo(o.kolicina);
  if (!Number.isFinite(kolicina) || kolicina <= 0 || kolicina > NAJVEC_KOLICINE) return { ok: false, razlog: "Količina mora biti pozitivno število." };
  const p: Pozicija = { simbol, vrsta: vrsta as VrstaNalozbe, kolicina };
  if (o.nakupnaCena !== undefined && o.nakupnaCena !== null) {
    const c = stevilo(o.nakupnaCena);
    if (!Number.isFinite(c) || c <= 0 || c > NAJVEC_KOLICINE) return { ok: false, razlog: "Nakupna cena mora biti pozitivno stevilo." };
    p.nakupnaCena = c;
  }
  if (valuta) p.valuta = valuta;
  else if (typeof o.valuta === "string" && o.valuta.trim()) {
    const v = o.valuta.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(v)) return { ok: false, razlog: "Valuta je tricrkovna oznaka (npr. EUR)." };
    p.valuta = v;
  }
  return { ok: true, p };
}

const kljuc = (p: Pick<Pozicija, "simbol" | "vrsta">) => `${p.vrsta}:${p.simbol}`;

/** Pozicije z diska; neveljaven zapis se izpusti (nikoli v naslov vira). */
export async function preberiPozicije(root: string): Promise<Pozicija[]> {
  const d = await readJsonFile<{ pozicije?: unknown }>(root, DATOTEKA_NALOZB).catch(() => null);
  const s = Array.isArray(d?.pozicije) ? d.pozicije : [];
  const out: Pozicija[] = [];
  for (const x of s.slice(0, NAJVEC_POZICIJ)) {
    const r = preveriPozicijo(x);
    if (r.ok && !out.some((y) => kljuc(y) === kljuc(r.p))) out.push(r.p);
  }
  return out;
}

/** Vrsta na koren: branje in zapis nalozbe.json se ne prekrivata (sicer socasna sprememba izgubi drugo). */
const vrste = new Map<string, Promise<unknown>>();
function vVrsti<T>(root: string, delo: () => Promise<T>): Promise<T> {
  const tek = (vrste.get(root) ?? Promise.resolve()).then(delo, delo);
  vrste.set(root, tek.catch(() => undefined));
  return tek;
}

/** Doda pozicijo ali zamenja obstojeco z istim simbolom in vrsto (notranje: orodje orkestratorja po lastnikovi potrditvi). */
export async function dodajPozicijo(root: string, vnos: unknown): Promise<{ ok: true; p: Pozicija } | { ok: false; razlog: string }> {
  const r = preveriPozicijo(vnos);
  if (!r.ok) return r;
  return vVrsti(root, async (): Promise<{ ok: true; p: Pozicija } | { ok: false; razlog: string }> => {
    const vse = await preberiPozicije(root);
    const i = vse.findIndex((y) => kljuc(y) === kljuc(r.p));
    if (i < 0 && vse.length >= NAJVEC_POZICIJ) return { ok: false, razlog: `Najvec ${NAJVEC_POZICIJ} pozicij.` };
    if (i < 0) vse.push(r.p);
    else vse[i] = r.p;
    await writeJson(root, DATOTEKA_NALOZB, { pozicije: vse });
    return r;
  });
}

export async function odstraniPozicijo(root: string, simbol: unknown, vrsta?: unknown): Promise<boolean> {
  const r = preveriPozicijo({ simbol, vrsta, kolicina: 1 });
  if (!r.ok) return false;
  return vVrsti(root, async () => {
    const vse = await preberiPozicije(root);
    const ostale = vse.filter((y) => kljuc(y) !== kljuc(r.p));
    if (ostale.length === vse.length) return false;
    await writeJson(root, DATOTEKA_NALOZB, { pozicije: ostale });
    return true;
  });
}

const MOJE_NALOZBE = "(?:moj\\p{L}*|my)\\s+(?:nalo[zž]b\\p{L}*|portfelj\\p{L}*|portfolio|investments?)";
const ZACETEK = "^(?:(?:lina|prosim|please)[\\s,:!]+)*";
const STEVILO = "\\d{1,12}(?:[.,]\\d{1,8})?";
const VRSTA_V_STAVKU = "(?:(?<vrsta>delnic\\p{L}*|stocks?|shares?|kripto\\p{L}*|crypto|kovin\\p{L}*|metals?)\\s+)?";
const DODAJ_RE = new RegExp(
  `${ZACETEK}(?<glagol>dodaj|vpi[sš]i|add|nastavi|spremeni|set|change)\\s+(?:(?<k1>${STEVILO})\\s+)?${VRSTA_V_STAVKU}(?<simbol>[\\p{L}\\d.^=-]{1,40})(?:\\s+(?<k2>${STEVILO}))?(?:\\s+(?:po|at|@)\\s+(?<cena>${STEVILO})(?:\\s+(?<valuta>[a-z]{3}))?)?\\s+(?:v|med|to|in(?=\\s+my))\\s+${MOJE_NALOZBE}[.!]?$`, "iu");
const ODSTRANI_RE = new RegExp(`${ZACETEK}(?:odstrani|izbri[sš]i|remove)\\s+${VRSTA_V_STAVKU}(?<simbol>[\\p{L}\\d.^=-]{1,40})\\s+(?:iz|from)\\s+${MOJE_NALOZBE}[.!]?$`, "iu");
const SEZNAM_RE = new RegExp(`${ZACETEK}(?:(?:poka[zž]i|na[sš]tej|show|list)(?:\\s+mi|\\s+me)?\\s+)?${MOJE_NALOZBE}[.!?]?$`, "iu");

/** Imena, ki jih lastnik napise namesto simbola (»zlato 2« ni delnica ZLATO). */
const IMENA_KOVIN: Readonly<Record<string, string>> = {
  zlato: "xauusd", zlata: "xauusd", gold: "xauusd", srebro: "xagusd", srebra: "xagusd", silver: "xagusd",
  platina: "xptusd", platine: "xptusd", platinum: "xptusd", paladij: "xpdusd", paladija: "xpdusd", palladium: "xpdusd",
};
const simbolIzImena = (s: string) => (Object.hasOwn(IMENA_KOVIN, s.toLowerCase()) ? IMENA_KOVIN[s.toLowerCase()]! : s);

function vrstaSimbola(beseda: string | undefined, simbol: string): VrstaNalozbe {
  if (beseda) return /^(?:kripto|crypto)/iu.test(beseda) ? "kripto" : /^(?:kovin|metal)/iu.test(beseda) ? "kovina" : "delnica";
  const s = simbol.toLowerCase();
  if (Object.hasOwn(KOVINE, s) || KOVINE_YAHOO.has(simbol.toUpperCase())) return "kovina";
  return Object.hasOwn(KRIPTO_OZNAKE, s) || Object.values(KRIPTO_OZNAKE).includes(s) ? "kripto" : "delnica";
}

/**
 * Lastnikov cel stavek »dodaj AAPL 10 v moje naložbe« (tako ga predlaga pogled Grafi), »odstrani AAPL iz mojih naložb«, »pokaži moje
 * naložbe«: takoj, brez modela in brez listine projekta (17. 12. 2026 v živo: dobil je listino za programiranje). Stavek je lastnikov
 * ukaz; klicatelj ga ne poda iz vticnice OS. null = ni tak stavek. Zapis samo lokalno; Lina nicesar ne kupi.
 */
export async function ukazPozicijeIzBesedila(root: string, besedilo: string, en = false): Promise<string | null> {
  const c = besedilo.trim();
  if (c.length > 160) return null;
  if (SEZNAM_RE.test(c)) {
    const p = await preberiPozicije(root);
    return p.length ? `${en ? "Your positions" : "Vaše pozicije"} (${p.length}):\n${p.map(vrsticaSeznama).join("\n")}` : en ? "No saved positions." : "Ni shranjenih pozicij.";
  }
  const o = ODSTRANI_RE.exec(c)?.groups;
  if (o) {
    const simbol = simbolIzImena(o.simbol!);
    const vrsta = vrstaSimbola(o.vrsta, simbol);
    const je = await odstraniPozicijo(root, simbol, vrsta);
    return je ? (en ? `Removed ${o.simbol} (${vrsta}).` : `Odstranjeno: ${o.simbol} (${vrsta}).`) : en ? `There is no ${o.simbol} (${vrsta}) in your positions.` : `Pozicije ${o.simbol} (${vrsta}) ni med vašimi naložbami.`;
  }
  const d = DODAJ_RE.exec(c)?.groups;
  if (!d || !/\p{L}/u.test(d.simbol!) || !!d.k1 === !!d.k2) return null;
  const kolicina = d.k1 ?? d.k2!;
  // »1.000« je v slovenscini tisoc, v anglescini ena: brez ugibanja
  if ([kolicina, d.cena].some((x) => x && /^\d{1,3}[.,]\d{3}$/.test(x) && !x.startsWith("0"))) {
    return en ? "Is that a thousand or a decimal number? Write it without a separator, e.g. 1000 or 1.5." : "Je to tisoč ali decimalno število? Napišite brez ločila tisočic, npr. 1000 ali 1,5.";
  }
  const simbol = simbolIzImena(d.simbol!);
  const vnos = { simbol, vrsta: vrstaSimbola(d.vrsta, simbol), kolicina: kolicina.replace(",", "."), nakupnaCena: d.cena?.replace(",", "."), valuta: d.valuta };
  // »dodaj budilko 10 v moje naložbe«: dolga beseda z malimi crkami ni oznaka delnice
  if (!d.vrsta && vnos.vrsta === "delnica" && /^\p{Ll}{6,}$/u.test(simbol)) {
    return en ? `I do not know "${simbol}". Use the symbol, e.g. "add AAPL 10 to my investments", or say "crypto ${simbol}".` : `»${simbol}« ne poznam. Napišite oznako, npr. »dodaj AAPL 10 v moje naložbe«, ali »kripto ${simbol}«.`;
  }
  const p = preveriPozicijo(vnos);
  if (!p.ok) return en ? `I did not save the position: ${p.razlog}` : `Pozicije nisem shranila: ${p.razlog}`;
  // kripto je vedno v EUR, kovine v USD: cene v drugi valuti ne zapisemo tiho z napacno oznako
  if (d.valuta && p.p.valuta !== d.valuta.toUpperCase()) {
    return en ? `I did not save it: for ${p.p.simbol} I keep the purchase price in ${p.p.valuta}. Please give the price in ${p.p.valuta}.` : `Nisem shranila: za ${p.p.simbol} vodim nakupno ceno v ${p.p.valuta}. Napišite ceno v ${p.p.valuta}.`;
  }
  const stara = (await preberiPozicije(root)).find((x) => kljuc(x) === kljuc(p.p));
  const nastavi = /^(?:nastavi|spremeni|set|change)$/iu.test(d.glagol!);
  // »dodaj 5« ob obstojecih 10 je lahko 15 ali 5: brez ugibanja
  if (stara && !nastavi) {
    return en ? `You already have ${vrsticaPozicije(stara).slice(2)}. Write the new total, e.g. "set ${d.simbol} ${kolicina} in my investments".` : `To pozicijo že imate: ${vrsticaPozicije(stara).slice(2)}. Napišite novo skupno količino, npr. »nastavi ${d.simbol} ${kolicina} v mojih naložbah«.`;
  }
  // nova kolicina brez cene ne izbrise prejsnje nakupne cene
  const r = await dodajPozicijo(root, stara?.nakupnaCena && !d.cena ? { ...vnos, nakupnaCena: stara.nakupnaCena, valuta: stara.valuta } : vnos);
  if (!r.ok) return en ? `I did not save the position: ${r.razlog}` : `Pozicije nisem shranila: ${r.razlog}`;
  return `${stara ? (en ? "Changed" : "Spremenjeno") : en ? "Saved" : "Shranjeno"}: ${vrsticaPozicije(r.p).slice(2)}${stara ? (en ? ` (before: ${vrsticaPozicije(stara).slice(2)})` : ` (prej: ${vrsticaPozicije(stara).slice(2)})`) : ""}. ${en ? "The chart is under More > Charts. I only keep the record; I never buy or sell." : "Graf je pod Več > Grafi. Samo vodim zapis, nikoli ne kupujem ali prodajam."}`;
}

/** Lastnikove poti (seja lastnika, kot slack.server.ts). */
export async function seznamPozicijLastnik(token: string | null, dir?: string): Promise<Pozicija[]> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return preberiPozicije(root);
}
export async function dodajPozicijoLastnik(token: string | null, vnos: unknown, dir?: string) {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return dodajPozicijo(root, vnos);
}
export async function odstraniPozicijoLastnik(token: string | null, simbol: unknown, vrsta?: unknown, dir?: string): Promise<boolean> {
  const root = resolveDataDir(dir);
  await requireOwner(token, root);
  return odstraniPozicijo(root, simbol, vrsta);
}

// --- tecaji -----------------------------------------------------------------------------------------------------------

const DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
const urediPoDatumu = (m: Map<string, number>): Tocka[] => [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([datum, cena]) => ({ datum, cena }));

/**
 * Yahoo chart v8: chart.result[0].timestamp[] in indicators.adjclose[0].adjclose[] (sicer quote[0].close); null tocke se izpustijo,
 * chart.error ali smeti -> prazno. Valuta iz meta.currency dobesedno (»GBp« = penij ostane GBp in se nikoli ne zdruzi z GBP).
 */
export function razcleniYahoo(podatek: unknown): { tocke: Tocka[]; valuta?: string; svece?: Sveca[] } {
  const chart = (podatek as { chart?: { result?: unknown; error?: unknown } } | null)?.chart;
  const r = Array.isArray(chart?.result) ? (chart.result[0] as Record<string, unknown> | undefined) : undefined;
  if (!r || (chart?.error !== null && chart?.error !== undefined)) return { tocke: [] };
  const ts = Array.isArray(r.timestamp) ? (r.timestamp as unknown[]) : [];
  const ind = r.indicators as { adjclose?: { adjclose?: unknown }[]; quote?: { close?: unknown; high?: unknown; low?: unknown }[] } | undefined;
  const adj = ind?.adjclose?.[0]?.adjclose;
  const vrsta = Array.isArray(adj) && adj.length === ts.length ? adj : ind?.quote?.[0]?.close;
  const m = new Map<string, number>();
  if (Array.isArray(vrsta)) {
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      const c = vrsta[i];
      if (typeof t !== "number" || !Number.isFinite(t) || typeof c !== "number" || !Number.isFinite(c) || c <= 0) continue;
      const d = new Date(t * 1000);
      if (!Number.isNaN(d.getTime())) m.set(d.toISOString().slice(0, 10), c);
    }
  }
  // sveče (h, l, c; nepopravljene) za ATR: samo tocke, kjer so vse tri veljavne
  const q = ind?.quote?.[0];
  const svece: Sveca[] = [];
  if (Array.isArray(q?.high) && Array.isArray(q?.low) && Array.isArray(q?.close)) {
    for (let i = 0; i < ts.length; i++) {
      const [h, l, c] = [q.high[i], q.low[i], q.close[i]];
      if ([h, l, c].every((v) => typeof v === "number" && Number.isFinite(v) && v > 0) && (h as number) >= (l as number)) svece.push({ h: h as number, l: l as number, c: c as number });
    }
  }
  const cur = (r.meta as { currency?: unknown } | undefined)?.currency;
  return { tocke: urediPoDatumu(m), ...(typeof cur === "string" && /^[A-Za-z]{3}$/.test(cur) ? { valuta: cur } : {}), ...(svece.length ? { svece } : {}) };
}

/** CoinGecko market_chart: {prices: [[ms, cena], ...]}; zadnja tocka dneva velja (zadnja je lahko danasnja med dnevom). */
export function razcleniCoinGecko(podatek: unknown): Tocka[] {
  const s = (podatek as { prices?: unknown } | null)?.prices;
  if (!Array.isArray(s)) return [];
  const m = new Map<string, number>();
  for (const t of s) {
    if (!Array.isArray(t) || typeof t[0] !== "number" || typeof t[1] !== "number" || !Number.isFinite(t[0]) || !(t[1] > 0) || !Number.isFinite(t[1])) continue;
    const d = new Date(t[0]);
    if (Number.isNaN(d.getTime())) continue;
    m.set(d.toISOString().slice(0, 10), t[1]);
  }
  return urediPoDatumu(m);
}

/** Naslov vira za pozicijo (samo GET; simbol je ze preverjen). */
export function naslovTecaja(p: Pick<Pozicija, "simbol" | "vrsta">): string {
  return p.vrsta === "kripto"
    ? `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(p.simbol)}/market_chart?vs_currency=eur&days=365&interval=daily`
    : `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(p.simbol)}?range=1y&interval=1d`;
}

/** Tecaji za eno pozicijo; gostitelj je izbran strogo po vrsti (simbol nikoli ne gre drugemu viru). */
export async function naloziTecaje(p: Pick<Pozicija, "simbol" | "vrsta">, odv: NalozbeOdv = {}): Promise<{ tocke: Tocka[]; valuta?: string; svece?: Sveca[] }> {
  // kripto gre skozi skupno vrsto in predpomnilnik CoinGecko (en klic naenkrat, omejitve vira)
  if (p.vrsta === "kripto") return { tocke: razcleniCoinGecko(await cgJson(naslovTecaja(p).slice("https://api.coingecko.com/api/v3/".length), odv)) };
  const besedilo = await varenGet(naslovTecaja(p), NAJVEC_BAJTOV_TECAJA, odv, GOSTITELJ_YAHOO, ROK_TECAJA_MS, GLAVE_YAHOO);
  try {
    return razcleniYahoo(JSON.parse(besedilo));
  } catch {
    return { tocke: [] };
  }
}

const TV_KOVINE: Readonly<Record<string, string>> = { "GC=F": "TVC:GOLD", "SI=F": "TVC:SILVER", "PL=F": "TVC:PLATINUM", "PA=F": "TVC:PALLADIUM" };
const TV_INDEKSI: Readonly<Record<string, string>> = { "^GSPC": "SP:SPX", "^IXIC": "NASDAQ:IXIC", "^DJI": "DJ:DJI" };
// pripona Yahoo -> borza TradingView (samo znane; neznana pripona = brez povezave, Lina ne ugiba)
const TV_BORZE: Readonly<Record<string, string>> = { LJ: "LJSE", DE: "XETR", F: "FWB", L: "LSE", PA: "EURONEXT", AS: "EURONEXT", BR: "EURONEXT", MI: "MIL", SW: "SIX", TO: "TSX", VI: "VIE", WA: "GPW", ZG: "ZSE" };

/**
 * Povezava na graf TradingView (samo povezava: Lina je nikoli ne odpre sama in ne klice nobenega gostitelja TradingView; javnega
 * podatkovnega vmesnika ni, pogoji prepovedujejo strganje). null, ko oznake ni mogoce zanesljivo sestaviti.
 */
export function povezavaTradingView(p: Pick<Pozicija, "simbol" | "vrsta">): string | null {
  let oznaka: string | null = null;
  if (p.vrsta === "kovina") oznaka = TV_KOVINE[p.simbol] ?? null;
  else if (p.vrsta === "kripto") {
    const t = Object.entries(KRIPTO_OZNAKE).find(([, idk]) => idk === p.simbol)?.[0];
    oznaka = t ? `BINANCE:${t.toUpperCase()}USDT` : null;
  } else if (Object.hasOwn(TV_INDEKSI, p.simbol)) oznaka = TV_INDEKSI[p.simbol];
  else if (!p.simbol.startsWith("^")) {
    const [osnova, pripona] = p.simbol.split(".", 2);
    if (pripona === undefined) oznaka = osnova.replace(/-/g, ".");
    else if (Object.hasOwn(TV_BORZE, pripona) && osnova) oznaka = `${TV_BORZE[pripona]}:${osnova}`;
  }
  return oznaka ? `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(oznaka)}` : null;
}

/** Dejanje tehnicna: kazalniki iz ze nalozenih cen (lokalno) in povezava TradingView. */
export async function tehnicnaAnaliza(vnos: unknown, odv: NalozbeOdv = {}): Promise<{ ok: true; besedilo: string } | { ok: false; razlog: string }> {
  const r = preveriPozicijo({ ...(vnos as object), kolicina: 1 });
  if (!r.ok) return r;
  let t: Awaited<ReturnType<typeof naloziTecaje>>;
  try {
    t = await naloziTecaje(r.p, odv);
  } catch (e) {
    return { ok: false, razlog: napakaVira(e) };
  }
  if (!t.tocke.length) return { ok: false, razlog: "vir ni vrnil podatkov (napacen simbol ali ni podatkov)" };
  const tv = povezavaTradingView(r.p);
  return {
    ok: true,
    besedilo: `${glavaOpozorila([r.p.vrsta])}\n\nTehnicna analiza ${r.p.simbol} (${r.p.vrsta}, dnevne cene ${t.tocke[0].datum} - ${t.tocke[t.tocke.length - 1].datum}):\n` +
      `${povzetekTehnicne(t.tocke.map((x) => x.cena), t.svece)}${tv ? `\nGraf TradingView (povezava za lastnika): ${tv}` : ""}`,
  };
}

// --- metrike (ciste funkcije) -----------------------------------------------------------------------------------------

/** Dni trgovanja na leto: kripto se trguje vsak dan (365), delnice in kovine 252. */
export const dniNaLeto = (v: VrstaNalozbe) => (v === "kripto" ? 365 : 252);

export function logDonosi(c: readonly number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  return r;
}

const povprecje = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;
/** Vzorcni standardni odklon (n-1). */
function odklon(x: readonly number[]): number {
  const m = povprecje(x);
  return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
}

/** Letni donos exp(povprecje log donosov * dni) - 1 in letna nihajnost odklon(n-1) * sqrt(dni); potrebuje vsaj 3 cene. */
export function letnaStatistika(c: readonly number[], dni: number): { donos: number; nihajnost: number } | null {
  const r = logDonosi(c);
  if (r.length < 2) return null;
  return { donos: Math.exp(povprecje(r) * dni) - 1, nihajnost: odklon(r) * Math.sqrt(dni) };
}

/** Najvecji padec od vrha (delez, 0..1). */
export function najvecjiPadec(c: readonly number[]): number {
  let vrh = -Infinity;
  let pad = 0;
  for (const x of c) {
    vrh = Math.max(vrh, x);
    pad = Math.max(pad, (vrh - x) / vrh);
  }
  return pad;
}

/**
 * Zgodovinski VaR na dnevnih podatkih (borzni dnevi za delnice, koledarski za kripto; mesana skupina ni strogo 1-dnevna) in pricakovani primanjkljaj (ES): urejeni donosi narascajoce, k = max(1, floor(n * (1 - raven)));
 * VaR = -r[k-1], ES = -povprecje(r[0..k-1]). Pozitivno stevilo = izguba (delez). Potrebuje vsaj 20 donosov.
 */
export function varEs(donosi: readonly number[], raven = 0.95): { var: number; es: number } | null {
  if (donosi.length < 20) return null;
  const s = [...donosi].sort((a, b) => a - b);
  const k = Math.max(1, Math.floor(s.length * (1 - raven) + 1e-9));
  return { var: -s[k - 1], es: -povprecje(s.slice(0, k)) };
}

/** Pearsonova korelacija; null ob premalo podatkih ali nicelni nihajnosti. */
export function korelacija(a: readonly number[], b: readonly number[]): number | null {
  if (a.length !== b.length || a.length < 3) return null;
  const ma = povprecje(a);
  const mb = povprecje(b);
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < a.length; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}

/** Notranji stik po datumu (kripto ima tudi vikende). */
export function poravnaj(vrste: readonly (readonly Tocka[])[]): number[][] {
  if (!vrste.length) return [];
  const mape = vrste.map((v) => new Map(v.map((t) => [t.datum, t.cena])));
  const datumi = [...mape[0].keys()].filter((d) => mape.every((m) => m.has(d))).sort();
  return mape.map((m) => datumi.map((d) => m.get(d) as number));
}

export function koncentracija(utezi: readonly number[]): { najvecja: number; hhi: number } {
  return { najvecja: Math.max(0, ...utezi), hhi: utezi.reduce((a, w) => a + w * w, 0) };
}

// --- analiza ----------------------------------------------------------------------------------------------------------

export type AnalizaPozicije = Pozicija & {
  valutaPrikaza: string; cena: number; datum: string; vrednost: number;
  dobicek: { znesek: number; delez: number } | null;
  letno: { donos: number; nihajnost: number } | null; padec: number;
};
export type SkupinaValute = { valuta: string; vrednost: number; utezi: { simbol: string; utez: number }[]; najvecja: number; hhi: number; tveganje: { var: number; es: number } | null };
export type Analiza = {
  pozicije: AnalizaPozicije[];
  preskocene: { simbol: string; razlog: string }[];
  skupine: SkupinaValute[];
  korelacije: { a: string; b: string; r: number }[];
  /** Opombe sestavi Lina (npr. neskladje valute vira in lastnikove valute). */
  opombe?: string[];
};

const NEZNANA = "neznana valuta";
const NAJVEC_V_KORELACIJI = 10;

/** Cista analiza iz pozicij in ze nalozenih tecajev (napaka vira = niz z razlogom). */
export function analizaIzTecajev(pozicije: readonly Pozicija[], tecaji: ReadonlyMap<string, readonly Tocka[] | string>): Analiza {
  const a: Analiza = { pozicije: [], preskocene: [], skupine: [], korelacije: [] };
  const vrste = new Map<string, readonly Tocka[]>();
  for (const p of pozicije) {
    const t = tecaji.get(kljuc(p));
    if (typeof t === "string" || !t) { a.preskocene.push({ simbol: p.simbol, razlog: typeof t === "string" ? t : "ni tecaja" }); continue; }
    if (!t.length) { a.preskocene.push({ simbol: p.simbol, razlog: "vir ni vrnil podatkov (napacen simbol ali ni podatkov)" }); continue; }
    const c = t.map((x) => x.cena);
    const zadnja = t[t.length - 1];
    vrste.set(kljuc(p), t);
    a.pozicije.push({
      ...p, valutaPrikaza: p.valuta ?? NEZNANA, cena: zadnja.cena, datum: zadnja.datum, vrednost: zadnja.cena * p.kolicina,
      dobicek: p.nakupnaCena ? { znesek: (zadnja.cena - p.nakupnaCena) * p.kolicina, delez: zadnja.cena / p.nakupnaCena - 1 } : null,
      letno: letnaStatistika(c, dniNaLeto(p.vrsta)), padec: najvecjiPadec(c),
    });
  }
  // shortcut: utezi in tveganje portfelja samo znotraj ene valute (Lina tecajev ne ugiba); ce lastnik zeli skupno sliko, dodaj vir tecajev EUR
  const poValuti = new Map<string, AnalizaPozicije[]>();
  // brez znane valute (delnica brez valuta) ni skupnega racuna: dve taki delnici sta lahko v razlicnih valutah
  for (const p of a.pozicije) if (p.valuta) poValuti.set(p.valuta, [...(poValuti.get(p.valuta) ?? []), p]);
  for (const [valuta, ps] of poValuti) {
    const vsota = ps.reduce((s, p) => s + p.vrednost, 0);
    const utezi = ps.map((p) => p.vrednost / vsota);
    // stalne utezi danes (priblizek): dnevni enostavni donos portfelja = vsota w_i * (p_t / p_{t-1} - 1) na skupnih datumih
    const cene = poravnaj(ps.map((p) => vrste.get(kljuc(p)) as readonly Tocka[]));
    const donosi: number[] = [];
    for (let t = 1; t < (cene[0]?.length ?? 0); t++) donosi.push(cene.reduce((s, c, i) => s + utezi[i] * (c[t] / c[t - 1] - 1), 0));
    a.skupine.push({ valuta, vrednost: vsota, utezi: ps.map((p, i) => ({ simbol: p.simbol, utez: utezi[i] })), ...koncentracija(utezi), tveganje: varEs(donosi) });
  }
  const zaKor = a.pozicije.slice(0, NAJVEC_V_KORELACIJI);
  for (let i = 0; i < zaKor.length; i++) {
    for (let j = i + 1; j < zaKor.length; j++) {
      const [x, y] = poravnaj([vrste.get(kljuc(zaKor[i])) as readonly Tocka[], vrste.get(kljuc(zaKor[j])) as readonly Tocka[]]);
      const ra = logDonosi(x);
      const r = ra.length >= 20 ? korelacija(ra, logDonosi(y)) : null;
      if (r !== null) a.korelacije.push({ a: zaKor[i].simbol, b: zaKor[j].simbol, r });
    }
  }
  return a;
}

/**
 * Nalozi tecaje vzporedno; vsaka pozicija ima skupni rok (vkljucno s cakanjem v vrsti CoinGecko): pocasen vir preskoci samo svojo
 * pozicijo, orodje ne zgresi svojega roka. Valuta vira (Yahoo meta.currency, CoinGecko EUR, kovine USD) ima prednost pred lastnikovo:
 * cena je v valuti vira. Ce se razlikujeta, dobicek/izguba ni izracunan (nakupna cena je v drugi valuti) - opomba. Telo odgovora vira
 * se v napaki nikoli ne izpise.
 */
export async function analizirajNalozbe(root: string, odv: NalozbeOdv = {}): Promise<{ pozicije: Pozicija[]; analiza: Analiza }> {
  const surove = await preberiPozicije(root);
  const tecaji = new Map<string, Tocka[] | string>();
  const opombe: string[] = [];
  const rok = odv.rokPozicijeMs ?? ROK_POZICIJE_MS;
  const pozicije = await Promise.all(surove.map(async (p): Promise<Pozicija> => {
    const ac = new AbortController();
    const signal = odv.signal ? AbortSignal.any([odv.signal, ac.signal]) : ac.signal;
    let ura: ReturnType<typeof setTimeout> | undefined;
    const potekel = new Promise<never>((_, zavrni) => { ura = setTimeout(() => { ac.abort(); zavrni(new Error("rok")); }, rok); });
    try {
      const t = await Promise.race([naloziTecaje(p, { ...odv, signal }), potekel]);
      tecaji.set(kljuc(p), t.tocke);
      if (!t.valuta || t.valuta === p.valuta) return p;
      if (p.valuta) {
        opombe.push(`${p.simbol}: vir navaja ceno v ${t.valuta}, vpisana valuta je ${p.valuta} - dobicek/izguba ni izracunan (Lina tecajev ne ugiba).`);
        const { nakupnaCena: _brez, ...ostalo } = p;
        return { ...ostalo, valuta: t.valuta };
      }
      return { ...p, valuta: t.valuta };
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      tecaji.set(kljuc(p), m === "rok" ? "vir ni odgovoril pravocasno" : napakaVira(e));
      return p;
    } finally {
      clearTimeout(ura);
    }
  }));
  return { pozicije, analiza: { ...analizaIzTecajev(pozicije, tecaji), opombe } };
}

const st = (x: number) => (Math.abs(x) >= 1000 ? x.toFixed(0) : x.toFixed(2));
const pct = (x: number) => `${(x * 100).toFixed(1)} %`;

/** Glava z opozorilom (vedno na zacetku izida: ovojnica orkestratorja odreze rep). */
export function glavaOpozorila(vrste: Iterable<VrstaNalozbe>): string {
  const v = new Set(vrste);
  const kk = v.has("kripto") || v.has("kovina") ? `\n${OPOMBA_KRIPTO_KOVINE.sl}\n${OPOMBA_KRIPTO_KOVINE.en}` : "";
  const ko = v.has("kovina") ? `\n${OPOMBA_KOVINE_TERMINSKE.sl}\n${OPOMBA_KOVINE_TERMINSKE.en}` : "";
  const y = v.has("delnica") || v.has("kovina") ? `\n${OPOMBA_YAHOO}` : "";
  return `${OPOZORILO.sl}\n${OPOZORILO.en}${kk}${ko}${y}`;
}

/** Vrstica seznama s povezavo na graf TradingView (samo povezava za lastnika). */
export function vrsticaSeznama(p: Pozicija): string {
  const tv = povezavaTradingView(p);
  return `${vrsticaPozicije(p)}${tv ? `, graf ${tv}` : ""}`;
}

/** Ali je pozicija s tem simbolom in vrsto shranjena (tehnicna za lastnikove pozicije ne caka lastnika). */
export async function jeShranjenaPozicija(root: string, simbol: unknown, vrsta: unknown): Promise<boolean> {
  const r = preveriPozicijo({ simbol, vrsta, kolicina: 1 });
  return r.ok && (await preberiPozicije(root)).some((p) => kljuc(p) === kljuc(r.p));
}

export function vrsticaPozicije(p: Pozicija): string {
  return `- ${p.simbol} (${p.vrsta}): količina ${p.kolicina}${p.vrsta === "kovina" ? " unc (troy oz)" : ""}${p.nakupnaCena ? `, nakupna cena ${p.nakupnaCena}` : ""}${p.valuta ? ` ${p.valuta}` : ""}`;
}

export function oblikujAnalizo(pozicije: readonly Pozicija[], a: Analiza): string {
  const d: string[] = [glavaOpozorila(pozicije.map((p) => p.vrsta)), "", `Pozicije (${pozicije.length}):`, ...pozicije.map(vrsticaPozicije), ""];
  for (const p of a.pozicije) {
    d.push(
      `${p.simbol} (${p.vrsta}, ${p.valutaPrikaza}): cena ${st(p.cena)} (${p.datum}), vrednost ${st(p.vrednost)}` +
        (p.dobicek ? `, dobicek/izguba ${st(p.dobicek.znesek)} (${pct(p.dobicek.delez)})` : "") +
        (p.letno ? `, letni donos ${pct(p.letno.donos)}, letna nihajnost ${pct(p.letno.nihajnost)}` : "") +
        `, najvecji padec ${pct(p.padec)}`,
    );
  }
  for (const s of a.preskocene) d.push(`Preskoceno ${s.simbol}: ${s.razlog}.`);
  for (const o of a.opombe ?? []) d.push(o);
  const brezValute = a.pozicije.filter((p) => !p.valuta).map((p) => p.simbol);
  if (brezValute.length) d.push(`Brez valute (${brezValute.join(", ")}): niso v utezeh in tveganju portfelja; dodaj jih z valuto.`);
  if (a.skupine.length > 1) d.push("", `Valute niso preracunane (Lina tecajev ne ugiba): utezi in tveganje so po valutah (${a.skupine.map((s) => s.valuta).join(", ")}).`);
  for (const s of a.skupine) {
    d.push(
      "",
      `Portfelj ${s.valuta}: vrednost ${st(s.vrednost)}; utezi ${s.utezi.map((u) => `${u.simbol} ${pct(u.utez)}`).join(", ")}; najvecja utez ${pct(s.najvecja)}, HHI ${s.hhi.toFixed(3)}` +
        (s.tveganje ? `; zgodovinski VaR 95 % na dnevnih podatkih ${pct(s.tveganje.var)}, ES 95 % ${pct(s.tveganje.es)}` : "; VaR/ES: premalo skupnih podatkov"),
    );
  }
  if (a.korelacije.length) d.push("", `Korelacije dnevnih donosov: ${a.korelacije.map((k) => `${k.a}/${k.b} ${k.r.toFixed(2)}`).join(", ")}`);
  return d.join("\n").slice(0, 7000);
}
