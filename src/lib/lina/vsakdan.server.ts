/**
 * Vsakdanji podatki iz prostih virov brez kljuca (lastnik 17. 12. 2026: »izberi koristne« s seznama public-apis): vreme (ARSO),
 * tecaji valut (Frankfurter) in zivilo po crtni kodi (Open Food Facts). Samo GET prek varenGet (https, dolocen gostitelj, rok, meja).
 * Pogoji, prebrani 17. 12. 2026: ARSO - ponovna uporaba dovoljena, vir je treba navesti; Frankfurter - tudi komercialno, brez kljuca;
 * Open Food Facts - ODbL, vir je treba navesti, 15 branj na minuto na naslov IP. Open-Meteo izpuscen: brezplacen samo nekomercialno.
 * Vse je nezaupan podatek tretjih: besedila gredo skozi varnoEnaVrstica. Komentarji brez sumnikov.
 */
import { varenGet, type KnjigeOdv } from "./knjige.server.ts";
import { varnoEnaVrstica } from "./samoucenje-pogovor.server.ts";

export const DEJANJA_VSAKDANA = ["vreme", "valute", "zivilo"] as const;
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

async function json(naslov: string, odv: KnjigeOdv, glave?: Record<string, string>): Promise<O> {
  const besedilo = await varenGet(naslov, NAJVEC_BAJTOV, odv, new Set([new URL(naslov).hostname]), ROK_MS, glave);
  try {
    return obj(JSON.parse(besedilo));
  } catch {
    throw new Error("neveljaven odgovor"); // sporocilo JSON.parse vsebuje odlomek telesa tretje osebe
  }
}

const kraj = (v: unknown) => obj(obj(sez(obj(v).features)[0]).properties);

async function vreme(a: O, odv: KnjigeOdv): Promise<string[]> {
  const iskani = niz(a.kraj, 60);
  const r = await json(`https://vreme.arso.gov.si/api/1.0/location/?location=${encodeURIComponent(iskani)}`, odv);
  const zdaj = kraj(r.observation);
  const dnevi = kraj(r.forecast24h);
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

async function valute(iz: string, v: string[], znesek: number, odv: KnjigeOdv): Promise<string[]> {
  const r = await json(`https://api.frankfurter.dev/v1/latest?base=${iz}&symbols=${v.join(",")}`, odv);
  const tecaji = obj(r.rates);
  const vrstice = v.map((x) => {
    const t = st(tecaji[x]);
    return t === null ? `${x}: ni podatka` : `${znesek} ${iz} = ${(znesek * t).toFixed(2)} ${x} (tečaj ${t})`;
  });
  return [...vrstice, `Referenčni tečaj z dne ${niz(r.date, 10) || "neznano"}; banka ali menjalnica zaračuna drugačnega.`, "Vir: Frankfurter (frankfurter.dev)"];
}

async function zivilo(koda: string, odv: KnjigeOdv): Promise<string[]> {
  const polja = "product_name,brands,nutriscore_grade,allergens_tags,ingredients_text_sl,ingredients_text,nutriments";
  const r = await json(`https://world.openfoodfacts.org/api/v2/product/${koda}?fields=${polja}`, odv, { "user-agent": "personal-assistant/1.0" });
  if (r.status === 0) throw new Error("HTTP 404"); // vir neznano kodo vcasih pove s 200 in status 0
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

/** Samo znana sporocila varenGet; drugo brez podrobnosti (lahko nosi besedilo tretje osebe). */
function napakaVira(e: unknown, ni: string): string {
  const m = e instanceof Error ? e.message : "";
  if (m === "HTTP 404") return ni;
  if (m === "HTTP 429") return "Vir trenutno omejuje število zahtev, poskusi čez minuto.";
  return /^HTTP [1-5]\d\d$/.test(m) || m === "neveljaven odgovor" ? `Vir ni dosegljiv (${m}).` : "Vir ni dosegljiv.";
}

/** Izvede eno bralno dejanje; vrne besedilo ali napako. */
export async function izvediVsakdan(a: O, odv: KnjigeOdv = {}): Promise<{ ok: true; besedilo: string } | { ok: false; napaka: string }> {
  const ne = (napaka: string) => ({ ok: false as const, napaka });
  let ni = "Vir ne pozna te poizvedbe.";
  try {
    let vrstice: string[];
    if (a.dejanje === "vreme") {
      if (niz(a.kraj, 60).length < 2) return ne("Podaj kraj, npr. Ljubljana.");
      ni = "ARSO ne pozna tega kraja. Poskusi z bližnjim večjim krajem v Sloveniji.";
      vrstice = await vreme(a, odv);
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
