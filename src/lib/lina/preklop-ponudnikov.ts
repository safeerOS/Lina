/**
 * NALOGA-95 (lastnik 29. 11. 2026 22:58: »Če prijava Google poteče in ima uporabnik vnesenih več API prijav, bi morala tajnica in
 * asistentka tudi delovati brez prijave Google.«): veriga preklopa med lastnikovimi VNESENIMI kljuci. Brez diska; stanje izlocitev
 * je v pomnilniku procesa (od zagona Line). Komentarji so brez sumnikov.
 *
 * Pravila (ODLOCITVE.md 29. 11. 2026 in ta naloga):
 * - Napaka DOSTOPA (kljuc 401/403, potekla prijava Google, 402 brez dobroimetja) -> takoj naslednji v verigi, brez ponovitve; ponudnik
 *   je izlocen, dokler se kljuc ne spremeni (odtis kljuca), prijava Google znova ne deluje ali (dobroimetje) ne mine RAZMIK_DOBROIMETJA_MS.
 * - Prehodna napaka (429, 5xx, rok) -> ena kratka ponovitev, nato naslednji iste ali vecje moci (nikoli tiho nizje: stari ponudnik se
 *   bo vrnil, zato raje vprasa kot prej).
 * - Nizje v verigi (sibkejsi, lokalni, brezplacni) samo, ce so VSI dosedanji odpadli zaradi dostopa, in nikoli tiho (oznaka preklop).
 * - Veriga je vedno podmnozica shranjenih kandidatov: ponarejena napaka lahko klic premakne samo na drug kljuc, ki ga je lastnik vnesel.
 */
import { createHash } from "node:crypto";
import { rodDelujocePrijave, zdravjePrijave } from "./google-prijava-stanje.ts";
import { ALIAS_LOKALNIH, idKandidata, jePrehodnaNapaka, oceniModel, type Kandidat } from "./izbira-mozganov.ts";
import { jeBrezplacenModel } from "./types.ts";

export type IzidKlica = { ok: boolean; sporocilo?: string; vzrok?: string };
export type VrstaNapake = "dostop" | "prehodna" | "drugo";

/** dostop = kljuc, prijava ali dobroimetje (ponudnik ta trenutek NE MORE odgovoriti); vzrok iz statusa ponudnika, ne iz besedila. */
export function vrstaNapake(r: IzidKlica): VrstaNapake | null {
  if (r.ok) return null;
  if (r.vzrok === "kljuc" || r.vzrok === "prijava" || r.vzrok === "dobroimetje") return "dostop";
  return jePrehodnaNapaka(r) ? "prehodna" : "drugo";
}

type KandidatKljuca = Kandidat & { key?: string; project?: string; naslov?: string; oznaka?: string };

/** Ista prijava/kljuc = isti zapis izlocitve (vsi modeli Vertex istega projekta delijo prijavo). Kljuc nikoli v besedilu, samo odtis. */
export function kljucIzlocitve(m: KandidatKljuca): string {
  if (m.provider === "vertex") return `vertex|${m.project ?? ""}`;
  const odtis = createHash("sha256").update(`${m.naslov ?? ""}\n${m.key ?? ""}`).digest("hex").slice(0, 16);
  return `${m.provider}|${odtis}`;
}

export const RAZMIK_DOBROIMETJA_MS = 15 * 60_000;
/** Napaka kljuca (403 je lahko tudi zavrnitev posamezne zahteve) in znano potekla prijava se preverita znova po tem razmiku. */
export const RAZMIK_PONOVNE_PREVERBE_MS = 30 * 60_000;
let zadnjaPreverbaVertexa = 0;
type Izlocitev = { vzrok: string; cas: number; ponudnik: string; model: string; oznaka: string; rodPrijave: number };
const izloceni = new Map<string, Izlocitev>();

let ura: () => number = () => Date.now();
/** Samo za preizkuse. */
export function nastaviUroPreklopa(u: (() => number) | null): void {
  ura = u ?? (() => Date.now());
}
/** Samo za preizkuse. */
export function pocistiIzlocitve(): void {
  zadnjaPreverbaVertexa = 0;
  zadnjiPraviPoskus.clear();
  izloceni.clear();
  obvesceni.clear();
  zadnjiNadomestek.clear();
}

/** Vertex brez delujoce prijave (stanje prijave iz adc.server.ts) je izlocen tudi brez poskusa: klic ne caka na znano napako. */
export function jeIzlocen(m: KandidatKljuca): boolean {
  const k = kljucIzlocitve(m);
  const z = izloceni.get(k);
  if (m.provider === "vertex") {
    const zdravje = zdravjePrijave();
    if (zdravje === "manjka" || zdravje === "potekla") return true;
    // lastnik se je znova prijavil (prehod v »deluje« po izlocitvi): Vertex spet velja
    if (z && zdravje === "deluje" && rodDelujocePrijave() !== z.rodPrijave) {
      izloceni.delete(k);
      obvesceni.delete(k);
      return false;
    }
  }
  if (!z) return false;
  if ((z.vzrok === "dobroimetje" && ura() - z.cas >= RAZMIK_DOBROIMETJA_MS) || ura() - z.cas >= RAZMIK_PONOVNE_PREVERBE_MS) {
    izloceni.delete(k);
    return false;
  }
  return true;
}

/**
 * Samo klic po verigi (ne bralci stanja): Vertex z znano potekla prijavo enkrat na RAZMIK_PONOVNE_PREVERBE_MS dobi pravi poskus
 * (prijava je morda spet veljavna, ne da bi lastnik odprl Nastavitve).
 */
function zrelZaPreverbo(m: KandidatKljuca): boolean {
  if (m.provider !== "vertex" || izloceni.has(kljucIzlocitve(m))) return false;
  if (ura() - zadnjaPreverbaVertexa < RAZMIK_PONOVNE_PREVERBE_MS) return false;
  zadnjaPreverbaVertexa = ura();
  return true;
}

/** Najvec en pravi poskus izlocenega prvega kljuca na ta razmik, ko so izloceni vsi (en sam kljuc). */
export const RAZMIK_PRAVEGA_POSKUSA_MS = 60_000;
const zadnjiPraviPoskus = new Map<string, number>();

/** Uspesen klic izlocenega kljuca: izlocitev in obvestilo ne veljata vec. */
export function izbrisiIzlocitev(m: KandidatKljuca): void {
  const k = kljucIzlocitve(m);
  izloceni.delete(k);
  obvesceni.delete(k);
}

export function izlocitevVzrok(m: KandidatKljuca): string | undefined {
  return izloceni.get(kljucIzlocitve(m))?.vzrok;
}

/** Kljuci, za katere je lastnik ze dobil obvestilo (enkrat na kljuc; po novi prijavi Google znova mogoce). */
const obvesceni = new Set<string>();

export function izloci(m: KandidatKljuca, vzrok: string): boolean {
  const k = kljucIzlocitve(m);
  const novo = !izloceni.has(k) && !obvesceni.has(k);
  obvesceni.add(k);
  izloceni.set(k, { vzrok, cas: ura(), ponudnik: m.provider, model: m.model, oznaka: m.oznaka ?? "", rodPrijave: rodDelujocePrijave() });
  return novo;
}

/** Odprta izlocitev za lastnika (kartica »Kaj potrebuje vas«, stanje): brez kljuca. */
export type OdprtaIzlocitev = { ponudnik: string; vzrok: string; cas: string; na: string | null };
const zadnjiNadomestek = new Map<string, string>();

export function odprteIzlocitve(): OdprtaIzlocitev[] {
  const izid: OdprtaIzlocitev[] = [];
  for (const [k, z] of izloceni) {
    if (z.vzrok === "dobroimetje" && ura() - z.cas >= RAZMIK_DOBROIMETJA_MS) continue;
    izid.push({ ponudnik: z.ponudnik, vzrok: z.vzrok, cas: new Date(z.cas).toISOString(), na: zadnjiNadomestek.get(k) ?? null });
  }
  return izid;
}

const lokalni = (k: Kandidat) => k.provider === "custom" && k.model === ALIAS_LOKALNIH;

/**
 * Privzeta veriga: izbrani -> drugi vneseni po kakovosti (moc navzdol, cena navzgor) -> lokalni mozgani -> brezplacni (samo ce jih je
 * lastnik dovolil, kandidati jih ze filtrirajo). [uredi] = lastnikov vrstni red (id kandidatov): neznani id se zavrze, manjkajoci
 * kandidati gredo za njim v privzetem redu. Podvojeni (isti ponudnik+model+oznaka) ostanejo enkrat.
 */
export function verigaPreklopa<K extends KandidatKljuca>(izbrani: K | null, kandidati: readonly K[], uredi?: readonly string[]): K[] {
  const skupina = (k: K) => (jeBrezplacenModel(k.model) ? 2 : lokalni(k) ? 1 : 0);
  const zOceno = kandidati.map((k, i) => ({ k, i, o: oceniModel(k.provider, k.model) }));
  zOceno.sort((a, b) => skupina(a.k) - skupina(b.k) || b.o.moc - a.o.moc || a.o.cena - b.o.cena || a.i - b.i);
  let red = zOceno.map((x) => x.k);
  if (uredi?.length) {
    const poId = (id: string) => red.filter((k) => idKandidata(k) === id);
    const urejeni = uredi.flatMap((id) => poId(id));
    red = [...urejeni, ...red.filter((k) => !urejeni.includes(k))];
  }
  const vsi = izbrani ? [izbrani, ...red] : red;
  const videni = new Set<string>();
  return vsi.filter((k) => {
    const id = `${kljucIzlocitve(k)}|${k.model}`;
    if (videni.has(id)) return false;
    videni.add(id);
    return true;
  });
}

export type IzidVerige<K, T> = { rezultat: T; izbran: K; indeks: number; preklop: boolean; poskuseni: K[]; novaIzlocitev: K[] };

/**
 * Klic po verigi (pravila na vrhu datoteke). Vrne zadnji izid, ce nihce ne uspe (klicatelj ga pokaze kot doslej). [cakaj] = kratka
 * ponovitev ob prehodni napaki (preizkusi jo nastavijo na 0).
 */
export async function klicPoVerigi<K extends KandidatKljuca, T extends IzidKlica>(
  veriga: readonly K[],
  klic: (m: K) => Promise<T>,
  o: { ponovitevMs?: number; dnevnik?: (vrstica: string) => void; samoDostop?: boolean } = {},
): Promise<IzidVerige<K, T> | null> {
  if (!veriga.length) return null;
  const mocPrvega = oceniModel(veriga[0]!.provider, veriga[0]!.model).moc;
  const poskuseni: K[] = [];
  const novaIzlocitev: K[] = [];
  let vsiDostop = true;
  let zadnji: { r: T; m: K; i: number } | null = null;
  for (let i = 0; i < veriga.length; i++) {
    const m = veriga[i]!;
    if (jeIzlocen(m) && !zrelZaPreverbo(m)) {
      // Vertex z znano potekla prijavo (osvezitev v ozadju, naloga 81) brez zapisa: zapis nastane zdaj, da lastnik dobi obvestilo enkrat
      if (!izloceni.has(kljucIzlocitve(m)) && izloci(m, "prijava")) novaIzlocitev.push(m);
      continue;
    }
    // nizji kot prvi samo, ce so vsi dosedanji odpadli zaradi dostopa (ne zaradi prehodne napake)
    if (i > 0 && !vsiDostop && oceniModel(m.provider, m.model).moc < mocPrvega) continue;
    poskuseni.push(m);
    let r = await klic(m);
    let vrsta = vrstaNapake(r);
    // samoDostop: prehodna ali druga napaka gre klicatelju takoj (njegove dosedanje rezervne poti, rok klica)
    if (o.samoDostop && vrsta !== "dostop") return { rezultat: r, izbran: m, indeks: i, preklop: poskuseni.length > 1 || i > 0, poskuseni, novaIzlocitev };
    // ponovitev samo ob 429 in 5xx; rok se ne ponovi (podvojil bi najdaljsi cas obrata), gre takoj na naslednjega
    if (vrsta === "prehodna" && (r.vzrok === "omejitev" || /\(5\d\d\)/.test(r.sporocilo ?? ""))) {
      await new Promise((res) => setTimeout(res, o.ponovitevMs ?? 300));
      r = await klic(m);
      vrsta = vrstaNapake(r);
    }
    zadnji = { r, m, i };
    if (vrsta === null || vrsta === "drugo") return { rezultat: r, izbran: m, indeks: i, preklop: poskuseni.length > 1 || i > 0, poskuseni, novaIzlocitev };
    if (vrsta === "dostop") {
      if (izloci(m, r.vzrok ?? "kljuc")) novaIzlocitev.push(m);
    } else vsiDostop = false;
    o.dnevnik?.(`preklop ${m.provider} ${m.model}: ${vrsta}${r.vzrok ? ` (${r.vzrok})` : ""}`);
  }
  // vsi so bili izloceni (npr. en sam kljuc): en pravi poskus prvega, da se popravljen kljuc ali prijava pozna takoj
  if (!zadnji) {
    const m = veriga[0]!;
    const k = kljucIzlocitve(m);
    if (ura() - (zadnjiPraviPoskus.get(k) ?? -Infinity) < RAZMIK_PRAVEGA_POSKUSA_MS) return null;
    zadnjiPraviPoskus.set(k, ura());
    const r = await klic(m);
    const vrsta = vrstaNapake(r);
    if (vrsta === "dostop") izloci(m, r.vzrok ?? "kljuc");
    // samo uspeh dokaze, da kljuc spet dela (rok ali brez povezave ne)
    else if (vrsta === null) izbrisiIzlocitev(m);
    return { rezultat: r, izbran: m, indeks: 0, preklop: false, poskuseni: [m], novaIzlocitev };
  }
  return { rezultat: zadnji.r, izbran: zadnji.m, indeks: zadnji.i, preklop: false, poskuseni, novaIzlocitev };
}

/** Zabelezi, kdo je prevzel za izlocenega (za vrstico v kartici). */
export function zabeleziNadomestek(iz: KandidatKljuca, na: KandidatKljuca): void {
  zadnjiNadomestek.set(kljucIzlocitve(iz), `${na.provider} ${na.model}`);
}
