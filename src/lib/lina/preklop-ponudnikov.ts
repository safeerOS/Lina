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
  // NALOGA-100c A6: prevelik vhod - naslednji model (morda z vecjim kontekstom), brez ponovitve istega
  // S2: 400 zaradi modela (neznan model, nepodprt parameter ali orodja) - naslednji model iste ali vecje moci, brez ponovitve;
  // ni »dostop« (ta bi dovolil sibkejsega in izlocil cel kljuc). 400 zaradi vsebine zahteve nima vzroka in konca verigo.
  if (r.vzrok === "vhod" || r.vzrok === "model" || r.vzrok === "nepodprto") return "prehodna";
  return jePrehodnaNapaka(r) ? "prehodna" : "drugo";
}

/** Ponovitev istega modela ima smisel samo ob 429 in 5xx (ne ob roku, prevelikem vhodu ali napacnem modelu, ki so tudi »prehodna«). */
export const jeKratkaMotnja = (r: IzidKlica): boolean =>
  vrstaNapake(r) === "prehodna" && (r.vzrok === "omejitev" || /\(5\d\d\)/.test(r.sporocilo ?? ""));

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
  pocistiZdravje();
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
  // zapis izlocitve ne blokira preverbe: ob potekli prijavi ga jeIzlocen nikoli ne odstrani (razmik omeji spodnja vrstica)
  if (m.provider !== "vertex") return false;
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
  if (m.provider === "vertex") zadnjaPreverbaVertexa = ura();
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

/**
 * NALOGA-100c CR3: osnova pravila moci (»nikoli tiho sibkejsi«) je prvi NEizloceni v verigi - izlocen (dostop) velja, kot da je ze
 * odpadel zaradi dostopa. Isto pravilo uporabljata izbira (mozganiKlica) in klic po verigi, da se za isto stanje ujemata.
 */
export function mocOsnoveVerige(veriga: readonly KandidatKljuca[]): number {
  const prvi = veriga.find((m) => !jeIzlocen(m)) ?? veriga[0];
  return prvi ? oceniModel(prvi.provider, prvi.model).moc : -Infinity;
}

/** preskoceni (NALOGA-100a): nedelujoci modeli, ki jih ta obrat ni klical (lastnik izve, kateri in zakaj). */
export type IzidVerige<K, T> = { rezultat: T; izbran: K; indeks: number; preklop: boolean; poskuseni: K[]; novaIzlocitev: K[]; preskoceni: K[] };

/**
 * Klic po verigi (pravila na vrhu datoteke). Vrne zadnji izid, ce nihce ne uspe (klicatelj ga pokaze kot doslej). [cakaj] = kratka
 * ponovitev ob prehodni napaki (preizkusi jo nastavijo na 0).
 */
export async function klicPoVerigi<K extends KandidatKljuca, T extends IzidKlica>(
  veriga: readonly K[],
  klic: (m: K) => Promise<T>,
  o: { ponovitevMs?: number; dnevnik?: (vrstica: string) => void; samoDostop?: boolean; namen?: NamenKlica; brezPreskoka?: boolean; znakov?: number; mocOsnove?: number } = {},
): Promise<IzidVerige<K, T> | null> {
  if (!veriga.length) return null;
  // mocOsnove: klicatelj je prvega (lastnikovo izbiro) izlocil pred verigo (npr. model brez orodij) - pravilo moci velja po njem
  const mocPrvega = o.mocOsnove ?? mocOsnoveVerige(veriga);
  const poskuseni: K[] = [];
  const novaIzlocitev: K[] = [];
  const preskoceni: K[] = [];
  // NALOGA-100a: klic (tajnica) z VSEMI nedelujocimi ostane kot prej (brez odgovora bi bil klic slabsi); pogovor ima svoje zasilne poti
  const namen = o.namen;
  const zdravje = namen !== undefined && !o.brezPreskoka;
  let vsiDostop = true;
  // NALOGA-100c CR12: vsi KLICANI so odpadli zaradi dostopa (preskoceni nedelujoci se ne stejejo)
  let klicaniVsiDostop = true;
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
    // nedelujoc (zaporedne napake) se ne klice; za pravilo moci velja kot prehodna napaka (naloga 49: nikoli tiho sibkejsi), lastnik izve (preskoceni)
    if (zdravje && preskociNedelujocega(namen, m, o.znakov)) {
      preskoceni.push(m);
      vsiDostop = false;
      continue;
    }
    poskuseni.push(m);
    let r = await klic(m);
    let vrsta = vrstaNapake(r);
    if (namen && (o.samoDostop || !jeKratkaMotnja(r))) zabeleziIzidModela(namen, m, r, o.znakov);
    // samoDostop: prehodna ali druga napaka gre klicatelju takoj (njegove dosedanje rezervne poti, rok klica)
    if (o.samoDostop && vrsta !== "dostop") return { rezultat: r, izbran: m, indeks: i, preklop: poskuseni.length > 1 || i > 0, poskuseni, novaIzlocitev, preskoceni };
    // ponovitev samo ob 429 in 5xx; rok se ne ponovi (podvojil bi najdaljsi cas obrata), gre takoj na naslednjega.
    // Odlog: zadnji kandidat (ni na koga preklopiti) dobi se drugo ponovitev s 3x daljsim presledkom; klic tajnice ne (cas obrata).
    const ponovitev2 = i === veriga.length - 1 && namen !== "klic" ? 2 : 1;
    let ponovljeno = false;
    for (let p = 0; p < ponovitev2 && jeKratkaMotnja(r); p++) {
      await new Promise((res) => setTimeout(res, (o.ponovitevMs ?? 300) * 3 ** p));
      r = await klic(m);
      vrsta = vrstaNapake(r);
      ponovljeno = true;
    }
    // zdravje: en izid na obrat (koncni), kot pred odlogom - sicer trajni 429 steje dvojno in prej odklopi model
    if (namen && ponovljeno) zabeleziIzidModela(namen, m, r, o.znakov);
    zadnji = { r, m, i };
    if (vrsta === null || vrsta === "drugo") return { rezultat: r, izbran: m, indeks: i, preklop: poskuseni.length > 1 || i > 0, poskuseni, novaIzlocitev, preskoceni };
    if (vrsta === "dostop") {
      if (izloci(m, r.vzrok ?? "kljuc")) novaIzlocitev.push(m);
    } else {
      vsiDostop = false;
      klicaniVsiDostop = false;
    }
    o.dnevnik?.(`preklop ${m.provider} ${m.model}: ${vrsta}${r.vzrok ? ` (${r.vzrok})` : ""}`);
  }
  // odlog: zadnji po indeksu je bil preskocen (pravilo moci, zdravje, izlocitev) - drugo ponovitev dobi zadnji DEJANSKO klicani
  if (zadnji && zadnji.i !== veriga.length - 1 && namen !== "klic" && jeKratkaMotnja(zadnji.r)) {
    await new Promise((res) => setTimeout(res, (o.ponovitevMs ?? 300) * 3));
    const r = await klic(zadnji.m);
    const v = vrstaNapake(r);
    // zdravje: neuspeh je bil ta obrat ze zabelezen; zapise se samo uspeh (model spet dela)
    if (v === null || v === "drugo") {
      if (namen) zabeleziIzidModela(namen, zadnji.m, r, o.znakov);
      return { rezultat: r, izbran: zadnji.m, indeks: zadnji.i, preklop: poskuseni.length > 1 || zadnji.i > 0, poskuseni, novaIzlocitev, preskoceni };
    }
    zadnji = { ...zadnji, r };
  }
  // vsi so bili izloceni (npr. en sam kljuc): en pravi poskus prvega, da se popravljen kljuc ali prijava pozna takoj
  if (!zadnji) {
    // pogovor: nedelujocega ne klice niti zasilno (klicatelj ima svoje nadomestne poti in pove vzrok)
    if (zdravje && preskoceni.length) {
      if (namen !== "klic") return null;
      // klic (tajnica): po preskoku ni nikogar za klic - kot pred zdravjem (izid se zabelezi, uspeh model vrne)
      return klicPoVerigi(veriga, klic, { ...o, brezPreskoka: true });
    }
    const m = veriga[0]!;
    const k = kljucIzlocitve(m);
    if (ura() - (zadnjiPraviPoskus.get(k) ?? -Infinity) < RAZMIK_PRAVEGA_POSKUSA_MS) return null;
    zadnjiPraviPoskus.set(k, ura());
    const r = await klic(m);
    const vrsta = vrstaNapake(r);
    // NALOGA-100c CR5: izid zabelezi tudi zdravje (kot na obicajni poti), sicer uspeh pusti model v odklopu
    if (namen) zabeleziIzidModela(namen, m, r, o.znakov);
    if (vrsta === "dostop") izloci(m, r.vzrok ?? "kljuc");
    // samo uspeh dokaze, da kljuc spet dela (rok ali brez povezave ne)
    else if (vrsta === null) izbrisiIzlocitev(m);
    return { rezultat: r, izbran: m, indeks: 0, preklop: false, poskuseni: [m], novaIzlocitev, preskoceni };
  }
  // NALOGA-100c CR12: klic (tajnica) - nedelujoc je bil preskocen, klicani nadomestki so vsi zavrnili dostop: zadnja moznost kot pred
  // zdravjem (nadomestki so zdaj izloceni, zato jih ponovni prehod ne klice znova)
  if (zdravje && namen === "klic" && preskoceni.length && klicaniVsiDostop) {
    const zadnjaMoznost = await klicPoVerigi(veriga, klic, { ...o, brezPreskoka: true });
    if (zadnjaMoznost) return { ...zadnjaMoznost, novaIzlocitev: [...novaIzlocitev, ...zadnjaMoznost.novaIzlocitev.filter((m) => !novaIzlocitev.includes(m))] };
  }
  return { rezultat: zadnji.r, izbran: zadnji.m, indeks: zadnji.i, preklop: false, poskuseni, novaIzlocitev, preskoceni };
}

// ------------------------------------------------------------------ NALOGA-100a DOPOLNILO 3: zdravje modelov

/** NALOGA-100a: ponudnik zavrne vhod zaradi velikosti (izpit 30. 11.: prehod DuckDuckGo 429 ERR_INPUT_LIMIT). */
export const JE_PREVELIK_VHOD = /ERR_INPUT_LIMIT|input[ _-]?limit|context[ _-]?length[ _-]?exceeded/i;

/** Dejanski razlog napake modela iz izida ponudnika (status, rok, prevelik vhod), brez ugibanja »zacasno nedosegljiv«. */
export function razlogNapakeModela(r: { sporocilo?: string; vzrok?: string }, en = false): string {
  const s = r.sporocilo ?? "";
  if (r.vzrok === "vhod" || JE_PREVELIK_VHOD.test(s)) return en ? "input too large for this model" : "vhod je prevelik za ta model";
  if (r.vzrok === "rok" || /aborted due to timeout|timed? ?out|ni odgovoril pravočasno/i.test(s)) return en ? "no reply in time" : "ni odgovoril pravočasno";
  const status = /\b([45]\d\d)\b/.exec(s)?.[1];
  if (status) return en ? `error ${status}` : `napaka ${status}`;
  return en ? "provider error" : "napaka ponudnika";
}

/**
 * Lastnik 30. 11. 2026: »Lina mora nedelujoce modele PRENEHATI klicati.« Po NAPAK_DO_ODKLOPA zaporednih neuspelih obratih (ne dostop:
 * tega ze ureja izlocitev) je model za ta namen nedelujoc ODKLOP_MS; nato en poskusni klic (ostali ga medtem preskocijo), uspeh ga vrne.
 * Kljuc je namen + ponudnik + model (ne kljucIzlocitve: modeli istega prehoda delijo kljuc, a odpovejo vsak zase), stanje v pomnilniku.
 */
export const NAPAK_DO_ODKLOPA = 2;
export const ODKLOP_MS = 5 * 60_000;
/** priponke (NALOGA-100c CR2): velik vhod s priponkami ima svoje zdravje (ne zapre modela za kratka sporocila). */
export type NamenKlica = "pogovor" | "klic" | "agent" | "priponke";
type Zdravje = { zaporedne: number; od?: number; vzrok?: string; vzrokEn?: string; poskus?: number };
const zdravjeModelov = new Map<string, Zdravje>();
/**
 * NALOGA-100c B3 (lastnik, izpit 30. 11.: isti model ob vsakem sporocilu 429 ERR_INPUT_LIMIT): najmanjsi zavrnjeni vhod (znakov) po
 * modelu in namenu. Enako velik ali vecji vhod se ODKLOP_MS ne klice; krajsi da (model ni »nedelujoc«, CR10).
 */
const prevelikVhod = new Map<string, { znakov: number; cas: number }>();
// NALOGA-100c A11: tudi racun (kljucIzlocitve: odtis kljuca, Vertex projekt) - rezervni kljuc istega modela ima svoje zdravje
const kljucZdravja = (namen: NamenKlica, m: KandidatKljuca) => `${namen}|${kljucIzlocitve(m)}|${m.model}`;

/** Samo branje (prikaz, besedilo): oznacen in okno se ni poteklo ali poskus ze tece. */
export function stanjeNedelujocega(namen: NamenKlica, m: KandidatKljuca): { od: string; vzrok: string; vzrokEn: string } | null {
  const z = zdravjeModelov.get(kljucZdravja(namen, m));
  if (!z?.od) return null;
  // NALOGA-100c A10: premik ure nazaj (negativen razmik) ni »v oknu« - odklop se ne podaljsa za cas premika
  const vRoku = (od: number) => ura() - od >= 0 && ura() - od < ODKLOP_MS;
  const vOknu = vRoku(z.od) || (z.poskus !== undefined && vRoku(z.poskus));
  return vOknu ? { od: new Date(z.od).toISOString(), vzrok: z.vzrok ?? "", vzrokEn: z.vzrokEn ?? "" } : null;
}

/** Za izbiro: true = preskoci. Po izteku okna vrne false ENKRAT (poskusni klic), dokler izid poskusa ni zabelezen. */
/** Samo branje (NALOGA-100c B3): model je ta vhod (ali manjsega) nedavno zavrnil kot prevelik. */
export function prevelikZa(namen: NamenKlica, m: KandidatKljuca, znakov: number | undefined): boolean {
  const pv = znakov === undefined ? undefined : prevelikVhod.get(kljucZdravja(namen, m));
  return !!pv && znakov! >= pv.znakov && ura() - pv.cas >= 0 && ura() - pv.cas < ODKLOP_MS;
}

export function preskociNedelujocega(namen: NamenKlica, m: KandidatKljuca, znakov?: number): boolean {
  if (prevelikZa(namen, m, znakov)) return true;
  const z = zdravjeModelov.get(kljucZdravja(namen, m));
  if (!z?.od) return false;
  if (stanjeNedelujocega(namen, m)) return true;
  z.poskus = ura();
  return false;
}

/** Izid obrata (po morebitni ponovitvi). Uspeh pocisti; napaka dostopa se tu ne steje (izlocitev). */
export function zabeleziIzidModela(namen: NamenKlica, m: KandidatKljuca, r: IzidKlica, znakov?: number): void {
  const k = kljucZdravja(namen, m);
  if (r.ok) {
    zdravjeModelov.delete(k);
    // uspeh z vsaj tako velikim vhodom: meja ne velja vec
    if (znakov !== undefined && znakov >= (prevelikVhod.get(k)?.znakov ?? Infinity)) prevelikVhod.delete(k);
    return;
  }
  if (znakov !== undefined && (r.vzrok === "vhod" || JE_PREVELIK_VHOD.test(r.sporocilo ?? ""))) {
    const prej = prevelikVhod.get(k);
    prevelikVhod.set(k, { znakov: prej && ura() - prej.cas < ODKLOP_MS ? Math.min(prej.znakov, znakov) : znakov, cas: ura() });
  }
  // samo rok, 5xx in 429 (omejitev); dostop ureja izlocitev, meja porabe in druge napake niso »model ne dela«
  // NALOGA-100c CR10/A5: prevelik vhod je lastnost ZAHTEVE (kratko sporocilo isti model doseze) - veriga preklopi (A6), zdravje ne steje
  // NALOGA-100c CR9/CR8/A9: koncan obrat, ki ne steje, prekine niz zaporednih napak IN sprosti rezervacijo sonde (dostop ureja izlocitev)
  if (vrstaNapake(r) !== "prehodna" || r.vzrok === "vhod" || JE_PREVELIK_VHOD.test(r.sporocilo ?? "")) {
    zdravjeModelov.delete(k);
    return;
  }
  const z = zdravjeModelov.get(k) ?? { zaporedne: 0 };
  z.zaporedne++;
  if (z.zaporedne >= NAPAK_DO_ODKLOPA) Object.assign(z, { od: ura(), poskus: undefined, vzrok: razlogNapakeModela(r), vzrokEn: razlogNapakeModela(r, true) });
  zdravjeModelov.set(k, z);
}

/** Samo za preizkuse in pocistiIzlocitve. */
function pocistiZdravje(): void {
  zdravjeModelov.clear();
  prevelikVhod.clear();
}

/** Zabelezi, kdo je prevzel za izlocenega (za vrstico v kartici). */
export function zabeleziNadomestek(iz: KandidatKljuca, na: KandidatKljuca): void {
  zadnjiNadomestek.set(kljucIzlocitve(iz), `${na.provider} ${na.model}`);
}
