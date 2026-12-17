/**
 * Vsakdanji podatki iz prostih virov brez kljuca (lastnik 17. 12. 2026: »izberi koristne« s seznama public-apis, tudi globalne): vreme
 * (ARSO, v tujini MET Norway), kraji (OpenStreetMap Nominatim), valute (Frankfurter), zivila (Open Food Facts), pojmi (Wikipedija), potresi
 * (EMSC), drzave (Svetovna banka), serije (TVmaze). Samo GET prek varenGet (https, dolocen gostitelj, rok, meja), predpomnilnik 10 minut.
 * Pogoji, prebrani 17. 12. 2026: ARSO - ponovna uporaba dovoljena, vir je treba navesti; Frankfurter - tudi komercialno, brez kljuca;
 * Open Food Facts - ODbL, vir, 15 branj na minuto na naslov IP; MET Norway - CC BY 4.0, vir in stik v User-Agent; Nominatim - ODbL, vir,
 * najvec 1 zahteva na sekundo, brez samodokoncanja; Wikipedija - CC BY-SA, stik; EMSC in Svetovna banka - CC BY 4.0; TVmaze - CC BY-SA.
 * Izpusceno: Open-Meteo, MusicBrainz, RainViewer, Nager.Date (samo nekomercialno), VIES (samo za lastno poslovanje).
 * Vse je nezaupan podatek tretjih: besedila gredo skozi varnoEnaVrstica. Komentarji brez sumnikov.
 */
import { varenGet, type KnjigeOdv } from "./knjige.server.ts";
import { samoHttps } from "./kripto-trg.server.ts";
import { varnoEnaVrstica } from "./samoucenje-pogovor.server.ts";

export type VsakdanOdv = KnjigeOdv & { zdaj?: () => number; pocakaj?: (ms: number) => Promise<void> };

export const DEJANJA_VSAKDANA = ["vreme", "valute", "zivilo", "kraj", "pojem", "potresi", "drzava", "serija"] as const;
/** Viri zahtevajo prepoznavno ime in stik; lastnik je 17. 12. 2026 odobril naslov strani (brez imena in e-naslova). */
const GLAVE = { "user-agent": "Lina/1.0 (https://safeer.si)" };
const ZIVLJENJE_MS = 10 * 60_000;
const NAJVEC_V_PREDPOMNILNIKU = 50;
const NI_ZADETKA = "HTTP 404";
const ROK_MS = 20_000;
const NAJVEC_BAJTOV = 1024 * 1024;
const VALUTA_RE = /^[A-Z]{3}$/;

type O = Record<string, unknown>;
const obj = (v: unknown): O => (v && typeof v === "object" && !Array.isArray(v) ? (v as O) : {});
const sez = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const niz = (v: unknown, n = 80) => (typeof v === "string" ? varnoEnaVrstica(v, n) : "");
/** Stevilo ali stevilo v nizu (ARSO); prazno ali neveljavno = null, nikoli 0. */
const st = (v: unknown): number | null => {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};
/** Vir da cas v UTC; lastnik bere slovenskega. */
const ura = (v: unknown) => {
  const d = new Date(typeof v === "string" ? v : NaN);
  return Number.isNaN(d.getTime()) ? "čas ni podan" : d.toLocaleString("sl-SI", { timeZone: "Europe/Ljubljana", dateStyle: "short", timeStyle: "short" });
};
const zEnoto = (v: unknown, enota: string) => (st(v) === null ? "ni podatka" : `${st(v)} ${enota}`);

const predpomnilnik = new Map<string, { cas: number; podatek: unknown }>();
export function pocistiPredpomnilnikVsakdana(): void {
  predpomnilnik.clear();
}

/** Prazen odgovor (EMSC: 204, ni dogodkov) = null. */
async function json(naslov: string, odv: VsakdanOdv): Promise<unknown> {
  const zdaj = (odv.zdaj ?? Date.now)();
  const p = predpomnilnik.get(naslov);
  if (p && zdaj - p.cas < ZIVLJENJE_MS) return p.podatek;
  const besedilo = await varenGet(naslov, NAJVEC_BAJTOV, odv, new Set([new URL(naslov).hostname]), ROK_MS, GLAVE);
  let podatek: unknown = null;
  try {
    if (besedilo.trim()) podatek = JSON.parse(besedilo);
  } catch {
    throw new Error("neveljaven odgovor"); // sporocilo JSON.parse vsebuje odlomek telesa tretje osebe
  }
  if (predpomnilnik.size >= NAJVEC_V_PREDPOMNILNIKU) predpomnilnik.delete(predpomnilnik.keys().next().value as string);
  predpomnilnik.set(naslov, { cas: zdaj, podatek });
  return podatek;
}

// --- kraji (Nominatim): ena zahteva naenkrat in najvec ena na sekundo (pogoj vira) ---

type Kraj = { ime: string; lat: number; lon: number; vrsta: string };
let vrstaKrajev: Promise<unknown> = Promise.resolve();

async function poisciKraje(iskani: string, odv: VsakdanOdv): Promise<Kraj[]> {
  const naslov = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(iskani)}&format=jsonv2&limit=3&accept-language=sl`;
  const klic = vrstaKrajev.then(() => json(naslov, odv));
  // razmik tece po koncu klica (tudi neuspelega), klicatelj nanj ne caka
  const pocakaj = odv.pocakaj ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  vrstaKrajev = klic.catch(() => undefined).then(() => pocakaj(1100));
  const kraji = sez(await klic).flatMap((x0) => {
    const x = obj(x0);
    const [lat, lon] = [st(x.lat), st(x.lon)];
    return lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 ? [] : [{ ime: niz(x.display_name, 200) || iskani, lat, lon, vrsta: niz(x.addresstype, 40) }];
  });
  if (!kraji.length) throw new Error(NI_ZADETKA);
  return kraji;
}
const VIR_OSM = "Vir krajev: © OpenStreetMap contributors (ODbL)";

async function krajOpis(iskani: string, odv: VsakdanOdv): Promise<string[]> {
  const k = await poisciKraje(iskani, odv);
  return [...k.map((x) => `${x.ime}${x.vrsta ? ` (${x.vrsta})` : ""}: ${x.lat.toFixed(5)}, ${x.lon.toFixed(5)}, https://www.openstreetmap.org/?mlat=${x.lat.toFixed(5)}&mlon=${x.lon.toFixed(5)}`), VIR_OSM];
}

const arsoKraj = (v: unknown) => obj(obj(sez(obj(v).features)[0]).properties);

async function vremeArso(iskani: string, odv: VsakdanOdv): Promise<string[]> {
  const r = obj(await json(`https://vreme.arso.gov.si/api/1.0/location/?location=${encodeURIComponent(iskani)}`, odv));
  const zdaj = arsoKraj(r.observation);
  const dnevi = arsoKraj(r.forecast24h);
  const ime = niz(dnevi.title) || niz(zdaj.title) || iskani;
  const z = obj(sez(obj(sez(zdaj.days)[0]).timeline)[0]);
  const vrstice = [`Vreme: ${ime}`];
  if (st(z.t) !== null) vrstice.push(`Zadnja meritev (${ura(z.valid)}): ${st(z.t)} °C, ${niz(z.clouds_shortText_wwsyn_shortText) || "brez opisa"}, vlaga ${zEnoto(z.rh, "%")}, veter ${niz(z.ff_shortText) || "ni podatka"}`);
  for (const d0 of sez(dnevi.days).slice(0, 5)) {
    const d = obj(d0);
    const t = obj(sez(d.timeline)[0]);
    vrstice.push(`${niz(d.date, 10)}: ${niz(t.clouds_shortText_wwsyn_shortText) || "brez opisa"}, najnižja ${zEnoto(t.tnsyn, "°C")}, najvišja ${zEnoto(t.txsyn, "°C")}, padavine ${zEnoto(t.tp_24h_acc, "mm")}`);
  }
  if (vrstice.length === 1) throw new Error("neveljaven odgovor");
  return [...vrstice, "Vir: Agencija Republike Slovenije za okolje (ARSO)"];
}

/** Oznaka MET Norway (npr. »lightrainshowers_day«, »heavysnowandthunder«) v slovenski opis. */
function opisMet(v: unknown): string {
  const k = niz(v, 60).replace(/_.*$/, "");
  const znani: Record<string, string> = { clearsky: "jasno", fair: "pretežno jasno", partlycloudy: "delno oblačno", cloudy: "oblačno", fog: "megla" };
  if (Object.hasOwn(znani, k)) return znani[k];
  const m = /^(light|heavy)?s?(rain|sleet|snow)(showers)?(andthunder)?$/.exec(k); // »lightssleet…« je tipkarska napaka vira
  if (!m) return "brez opisa";
  const kaj = { rain: "dež", sleet: "dež s snegom", snow: "sneg" }[m[2] as "rain" | "sleet" | "snow"];
  return `${m[1] === "light" ? "rahel " : m[1] === "heavy" ? "močan " : ""}${kaj}${m[3] ? " v plohah" : ""}${m[4] ? " z grmenjem" : ""}`;
}

async function vremeSvet(iskani: string, odv: VsakdanOdv): Promise<string[]> {
  const k = (await poisciKraje(iskani, odv))[0];
  // vir zahteva najvec 4 decimalke (predpomnjenje)
  const r = obj(await json(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${k.lat.toFixed(2)}&lon=${k.lon.toFixed(2)}`, odv));
  // shortcut: dan po soncnem casu (dolzina / 15), ne po uradnem pasu; natancen pas, ko bo Lina imela tabelo pasov
  const zamik = Math.round(k.lon / 15) * 3_600_000;
  const dnevi = new Map<string, { t: number[]; mm: number | null; opis: string; odPoldneva: number }>();
  for (const x0 of sez(obj(r.properties).timeseries)) {
    const x = obj(x0);
    const cas = new Date(typeof x.time === "string" ? x.time : NaN).getTime();
    const d = obj(x.data);
    const t = st(obj(obj(d.instant).details).air_temperature);
    if (Number.isNaN(cas) || t === null) continue;
    const tu = new Date(cas + zamik);
    const kljuc = tu.toISOString().slice(0, 10);
    const dan = dnevi.get(kljuc) ?? { t: [], mm: null, opis: "brez opisa", odPoldneva: Infinity };
    dan.t.push(t);
    const naslednje = obj(d.next_1_hours ?? d.next_6_hours); // urni koraki, pozneje sesturni: nikoli oboje za isti cas
    const mm = st(obj(naslednje.details).precipitation_amount);
    if (mm !== null) dan.mm = (dan.mm ?? 0) + mm;
    const od = Math.abs(tu.getUTCHours() - 12);
    const oznaka = obj(obj(d.next_6_hours ?? d.next_1_hours).summary).symbol_code;
    if (oznaka && od < dan.odPoldneva) Object.assign(dan, { opis: opisMet(oznaka), odPoldneva: od });
    dnevi.set(kljuc, dan);
  }
  if (!dnevi.size) throw new Error("neveljaven odgovor");
  const vrstice = [...dnevi].slice(0, 5).map(([datum, d], i) =>
    `${datum}${i === 0 ? " (preostanek dneva)" : ""}: ${d.opis}, približno od ${Math.min(...d.t)} do ${Math.max(...d.t)} °C, padavine ${d.mm === null ? "ni podatka" : `${d.mm.toFixed(1)} mm`}`);
  return [`Napoved: ${k.ime}`, ...vrstice, "Vir: MET Norway (CC BY 4.0)", VIR_OSM];
}

async function vreme(iskani: string, odv: VsakdanOdv): Promise<string[]> {
  try {
    return await vremeArso(iskani, odv);
  } catch (e) {
    if (!(e instanceof Error) || e.message !== NI_ZADETKA) throw e;
    return vremeSvet(iskani, odv); // ARSO kraja ne pozna
  }
}

async function valute(iz: string, v: string[], znesek: number, odv: VsakdanOdv): Promise<string[]> {
  const r = obj(await json(`https://api.frankfurter.dev/v1/latest?base=${iz}&symbols=${v.join(",")}`, odv));
  const tecaji = obj(r.rates);
  const vrstice = v.map((x) => {
    const t = st(tecaji[x]);
    return t === null ? `${x}: ni podatka` : `${znesek} ${iz} = ${(znesek * t).toFixed(2)} ${x} (tečaj ${t})`;
  });
  return [...vrstice, `Referenčni tečaj z dne ${niz(r.date, 10) || "neznano"}; banka ali menjalnica zaračuna drugačnega.`, "Vir: Frankfurter (frankfurter.dev)"];
}

async function zivilo(koda: string, odv: VsakdanOdv): Promise<string[]> {
  const polja = "product_name,brands,nutriscore_grade,allergens_tags,ingredients_text_sl,ingredients_text,nutriments";
  const r = obj(await json(`https://world.openfoodfacts.org/api/v2/product/${koda}?fields=${polja}`, odv));
  if (r.status === 0) throw new Error(NI_ZADETKA); // vir neznano kodo vcasih pove s 200 in status 0
  const p = obj(r.product);
  const n = obj(p.nutriments);
  const alergeni = sez(p.allergens_tags).map((x) => niz(x, 40).replace(/^[a-z]{2}:/, "")).filter(Boolean).slice(0, 20);
  const ocena = niz(p.nutriscore_grade, 20);
  return [
    `${niz(p.product_name, 120) || "Brez imena"}${niz(p.brands) ? ` (${niz(p.brands)})` : ""}`,
    `Na 100 g: energija ${zEnoto(n["energy-kcal_100g"], "kcal")}, maščobe ${zEnoto(n.fat_100g, "g")}, sladkorji ${zEnoto(n.sugars_100g, "g")}, beljakovine ${zEnoto(n.proteins_100g, "g")}, sol ${zEnoto(n.salt_100g, "g")}`,
    `Nutri-Score: ${/^[a-e]$/.test(ocena) ? ocena.toUpperCase() : "ni podatka"}`,
    `Sestavine: ${niz(p.ingredients_text_sl, 600) || niz(p.ingredients_text, 600) || "ni podatka"}`,
    // prazen seznam ne pomeni, da alergenov ni
    `Alergeni: ${alergeni.join(", ") || "v bazi niso vpisani (to ne pomeni, da jih ni)"}`,
    "Podatke vpisujejo prostovoljci in so lahko napačni; pri alergiji velja samo napis na embalaži.",
    "Vir: Open Food Facts (ODbL)",
  ];
}

async function pojem(iskani: string, jeziki: string[], odv: VsakdanOdv): Promise<string[]> {
  for (const j of jeziki) {
    const r = obj(await json(`https://${j}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(iskani)}&gsrlimit=3&prop=extracts%7Cinfo&exintro=1&explaintext=1&exchars=1200&exlimit=3&inprop=url&format=json&formatversion=2`, odv));
    const strani = sez(obj(r.query).pages).map(obj).sort((a, b) => (st(a.index) ?? 99) - (st(b.index) ?? 99));
    const prva = strani[0];
    if (!prva || !niz(prva.extract)) continue;
    const drugi = strani.slice(1).map((x) => niz(x.title)).filter(Boolean);
    return [
      `${niz(prva.title, 120)}: ${niz(prva.extract, 1300)}`,
      ...(drugi.length ? [`Drugi zadetki: ${drugi.join("; ")}`] : []),
      `Vir: Wikipedija (${j}, CC BY-SA 4.0) ${samoHttps(prva.fullurl) ?? ""}`.trim(),
    ];
  }
  throw new Error(NI_ZADETKA);
}

async function potresi(iskani: string, najmanj: number, odv: VsakdanOdv): Promise<string[]> {
  const k = iskani ? (await poisciKraje(iskani, odv))[0] : null;
  const od = new Date((odv.zdaj ?? Date.now)() - 7 * 86_400_000).toISOString().slice(0, 10);
  const obmocje = k ? `&lat=${k.lat.toFixed(2)}&lon=${k.lon.toFixed(2)}&maxradius=3` : "";
  const r = obj(await json(`https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=10&orderby=time&minmag=${najmanj}&start=${od}${obmocje}`, odv));
  const vrstice = sez(r.features).map((x) => {
    const p = obj(obj(x).properties);
    return `${ura(p.time)}: ${niz(p.flynn_region) || "neznano območje"}, magnituda ${st(p.mag) ?? "ni podatka"}, globina ${zEnoto(p.depth, "km")}`;
  });
  return [
    `Potresi od ${od}, magnituda najmanj ${najmanj}${k ? `, približno 330 km okoli: ${k.ime}` : ", ves svet"} (slovenski čas, največ 10 zadnjih, seznam je lahko star do 10 minut):`,
    ...(vrstice.length ? vrstice : ["Vir v tem obdobju ne navaja nobenega."]),
    "Vir: EMSC (CC BY 4.0)",
    ...(k ? [VIR_OSM] : []),
  ];
}

const KAZALNIKI: ReadonlyArray<readonly [string, string, string]> = [
  ["SP.POP.TOTL", "Prebivalstvo", ""],
  ["NY.GDP.PCAP.CD", "BDP na prebivalca", " USD"],
  ["FP.CPI.TOTL.ZG", "Letna inflacija", " %"],
  ["SL.UEM.TOTL.ZS", "Brezposelnost", " %"],
];

async function drzava(koda: string, odv: VsakdanOdv): Promise<string[]> {
  let ime = "";
  const vrstice: string[] = [];
  for (const [id, naziv, enota] of KAZALNIKI) {
    const x = obj(sez(sez(await json(`https://api.worldbank.org/v2/country/${koda}/indicator/${id}?format=json&mrnev=1`, odv))[1])[0]);
    ime ||= niz(obj(x.country).value);
    const v = st(x.value);
    vrstice.push(`${naziv}: ${v === null ? "ni podatka" : `${v.toLocaleString("sl-SI", { maximumFractionDigits: 1 })}${enota} (leto ${niz(x.date, 10) || "neznano"})`}`);
  }
  if (!ime) throw new Error(NI_ZADETKA);
  return [ime, ...vrstice, "Vir: Svetovna banka (CC BY 4.0)"];
}

async function serija(iskana: string, odv: VsakdanOdv): Promise<string[]> {
  const zadetki = sez(await json(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(iskana)}`, odv)).slice(0, 3).map((x) => obj(obj(x).show));
  if (!zadetki.length) throw new Error(NI_ZADETKA);
  const vrstice = zadetki.map((x, i) => {
    const kje = niz(obj(x.webChannel).name) || niz(obj(x.network).name);
    const opis = typeof x.summary === "string" ? varnoEnaVrstica(x.summary.replace(/<[^>]*>/g, " ").replaceAll("&amp;", "&"), i === 0 ? 600 : 150) : "";
    return `${niz(x.name, 120) || "Brez imena"} (${niz(x.premiered, 10) || "?"}–${niz(x.ended, 10) || ""}): ${sez(x.genres).map((g) => niz(g, 30)).filter(Boolean).join(", ") || "žanr ni naveden"}, stanje ${niz(x.status, 40) || "ni podatka"}, prvotno na ${kje || "ni podatka"}, ocena ${st(obj(x.rating).average) ?? "ni podatka"}. ${opis} ${samoHttps(x.url) ?? ""}`.trim();
  });
  return [...vrstice, "Vir: TVmaze (CC BY-SA 4.0)"];
}

/** Samo znana sporocila varenGet; drugo brez podrobnosti (lahko nosi besedilo tretje osebe). */
function napakaVira(e: unknown, ni: string): string {
  const m = e instanceof Error ? e.message : "";
  if (m === NI_ZADETKA) return ni;
  if (m === "HTTP 429") return "Vir trenutno omejuje število zahtev, poskusi čez minuto.";
  return /^HTTP [1-5]\d\d$/.test(m) || m === "neveljaven odgovor" ? `Vir ni dosegljiv (${m}).` : "Vir ni dosegljiv.";
}

const NI_KRAJA = "Tega kraja ne najdem. Poskusi z imenom večjega kraja in države.";

/** Izvede eno bralno dejanje; vrne besedilo ali napako. */
export async function izvediVsakdan(a: O, odv: VsakdanOdv = {}): Promise<{ ok: true; besedilo: string } | { ok: false; napaka: string }> {
  const ne = (napaka: string) => ({ ok: false as const, napaka });
  const iskaniKraj = niz(a.kraj, 120);
  let ni = "Vir ne pozna te poizvedbe.";
  try {
    let vrstice: string[];
    if (a.dejanje === "vreme") {
      if (iskaniKraj.length < 2) return ne("Podaj kraj, npr. Ljubljana.");
      ni = NI_KRAJA;
      vrstice = await vreme(iskaniKraj, odv);
    } else if (a.dejanje === "kraj") {
      if (iskaniKraj.length < 2) return ne("Podaj kraj ali naslov.");
      ni = NI_KRAJA;
      vrstice = await krajOpis(iskaniKraj, odv);
    } else if (a.dejanje === "potresi") {
      const najmanj = a.najmanj === undefined ? (iskaniKraj ? 2 : 5) : st(a.najmanj);
      if (najmanj === null || najmanj < 0 || najmanj > 10) return ne("Najmanjša magnituda mora biti število od 0 do 10.");
      ni = NI_KRAJA;
      vrstice = await potresi(iskaniKraj, najmanj, odv);
    } else if (a.dejanje === "pojem" || a.dejanje === "serija") {
      const iskano = niz(a.poizvedba, 120);
      if (iskano.length < 2) return ne("Podaj poizvedbo (2 do 120 znakov).");
      ni = a.dejanje === "pojem" ? "V Wikipediji ni zadetka." : "TVmaze ne pozna te serije.";
      vrstice = a.dejanje === "pojem" ? await pojem(iskano, a.jezik === "en" ? ["en"] : ["sl", "en"], odv) : await serija(iskano, odv);
    } else if (a.dejanje === "drzava") {
      const koda = String(a.drzava ?? "").trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(koda)) return ne("Podaj trimestno kodo države ISO, npr. SVN ali JPN.");
      ni = "Svetovna banka nima podatkov za to kodo države.";
      vrstice = await drzava(koda, odv);
    } else if (a.dejanje === "valute") {
      const iz = String(a.iz ?? "EUR").trim().toUpperCase();
      const v = [...new Set(sez(a.v).map((x) => String(x).trim().toUpperCase()))].filter((x) => x !== iz);
      const znesek = a.znesek === undefined ? 1 : st(a.znesek);
      if (!VALUTA_RE.test(iz) || !v.length || v.length > 10 || !v.every((x) => VALUTA_RE.test(x))) return ne("Podaj trimestne kode valut: iz (npr. EUR) in v (npr. [\"USD\"], največ 10).");
      if (znesek === null || znesek < 0 || znesek > 1e12) return ne("Znesek mora biti število od 0 do 1e12.");
      ni = "Vir ne pozna katere od teh valut.";
      vrstice = await valute(iz, v, znesek, odv);
    } else if (a.dejanje === "zivilo") {
      const koda = String(a.koda ?? "").replace(/[\s-]/g, "");
      if (!/^\d{8,14}$/.test(koda)) return ne("Podaj črtno kodo z embalaže (8 do 14 številk).");
      ni = "Tega živila ni v bazi Open Food Facts.";
      vrstice = await zivilo(koda, odv);
    } else return ne(`Neznano dejanje (${DEJANJA_VSAKDANA.join(", ")}).`);
    return { ok: true, besedilo: vrstice.join("\n") };
  } catch (e) {
    return ne(napakaVira(e, ni));
  }
}
