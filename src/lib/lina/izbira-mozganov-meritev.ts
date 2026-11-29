/**
 * NALOGA-42, tocka 7 (skil safeer-lina-stroski-llm: najprej meri): fiksen nabor 15 nalog (5 na stopnjo, brez osebnih podatkov) in
 * primerjava treh strategij - usmerjanje po zahtevnosti, vedno najmocnejsi, vedno najcenejsi: cas, zetoni, uspesnost.
 * Uspesnost = preprosta preverba odgovora v kodi (ne ocena modela). Prava meritev: scripts/meri-izbiro-mozganov.mts (lastnikovi kljuci).
 */
import { razvrstiZahtevnost, vrstniRed, type Kandidat, type Stopnja } from "./izbira-mozganov.ts";

export type NalogaMeritve = { id: string; stopnja: Stopnja; besedilo: string; preveri: (odgovor: string) => boolean; /** zgled odgovora, ki preverbo prestane (samopreverba nabora) */ zgled: string };

const vsebuje = (...vzorci: RegExp[]) => (o: string) => vzorci.every((v) => v.test(o));

export const NALOGE_MERITVE: readonly NalogaMeritve[] = [
  { id: "p1", stopnja: "preprosto", besedilo: "Živjo!", preveri: (o) => o.trim().length > 0, zgled: "Živjo, kako vam lahko pomagam?" },
  { id: "p2", stopnja: "preprosto", besedilo: "Prevedi v angleščino: Dobimo se jutri ob devetih.", preveri: vsebuje(/tomorrow/i, /nine|9/i), zgled: "See you tomorrow at nine." },
  { id: "p3", stopnja: "preprosto", besedilo: "Koliko dni ima prestopno leto?", preveri: vsebuje(/366/), zgled: "Prestopno leto ima 366 dni." },
  { id: "p4", stopnja: "preprosto", besedilo: "Povzemi v enem stavku: Dobavitelj zamuja dva dni, zato sestanek prestavimo na petek.", preveri: vsebuje(/petek/i), zgled: "Sestanek je prestavljen na petek, ker dobavitelj zamuja." },
  { id: "p5", stopnja: "preprosto", besedilo: "hvala", preveri: (o) => o.trim().length > 0, zgled: "Ni za kaj." },
  { id: "s1", stopnja: "srednje", besedilo: "Napiši kratko e-pošto dobavitelju, da zamujamo z naročilom 20 majic za dva dni.", preveri: vsebuje(/20/, /dva|2/i), zgled: "Spoštovani, z naročilom 20 majic zamujamo dva dni." },
  { id: "s2", stopnja: "srednje", besedilo: "Primerjaj sitotisk in digitalni tisk na majice v treh alinejah.", preveri: vsebuje(/sitotisk/i, /digital/i), zgled: "- sitotisk: velike serije\n- digitalni tisk: majhne serije\n- oba: obstojna" },
  { id: "s3", stopnja: "srednje", besedilo: "Pripravi tri korake za urejanje skladišča majic po velikostih.", preveri: vsebuje(/1|prv/i), zgled: "1. Razvrsti po velikostih 2. Označi police 3. Preštej" },
  { id: "s4", stopnja: "srednje", besedilo: "Raziskaj, katere lastnosti mora imeti majica za tisk z belo barvo na temni podlagi.", preveri: vsebuje(/bel/i), zgled: "Za belo barvo na temni podlagi potrebujete podlago in bombaž." },
  { id: "s5", stopnja: "srednje", besedilo: "Napiši objavo za družbena omrežja o novi barvi majic (modra), največ tri povedi.", preveri: vsebuje(/modr/i), zgled: "Nova modra barva majic je tu!" },
  { id: "z1", stopnja: "zahtevno", besedilo: "Sprogramiraj funkcijo v Pythonu, ki vrne vsoto sodih števil v seznamu.", preveri: vsebuje(/def\s+\w+/, /% ?2/), zgled: "def vsota_sodih(s):\n    return sum(x for x in s if x % 2 == 0)" },
  { id: "z2", stopnja: "zahtevno", besedilo: "Popravi napako v kodi: function vsota(a, b) { return a - b; }", preveri: vsebuje(/a \+ b|a\+b/), zgled: "function vsota(a, b) { return a + b; }" },
  { id: "z3", stopnja: "zahtevno", besedilo: "Naredi varnostni pregled: SQL poizvedba je sestavljena kot \"SELECT * FROM u WHERE ime='\" + ime + \"'\".", preveri: vsebuje(/injection|vbrizg|parametr/i), zgled: "To je SQL injection; uporabite parametrizirano poizvedbo." },
  { id: "z4", stopnja: "zahtevno", besedilo: "Napiši regex v JavaScriptu, ki preveri slovensko poštno številko (4 števke).", preveri: vsebuje(/\\d\{4\}|\[0-9\]\{4\}/), zgled: "const re = /^\\\\d{4}$/;" },
  { id: "z5", stopnja: "zahtevno", besedilo: "Pripravi načrt večjega dela za selitev spletne trgovine na nov strežnik v petih korakih z oceno tveganj.", preveri: vsebuje(/tveg/i, /5|pet/i), zgled: "Načrt v 5 korakih; tveganja: izpad, izguba podatkov." },
];

export type Strategija = "usmerjanje" | "najmocnejsi" | "najcenejsi";
export type IzidKlica = { ok: boolean; besedilo: string; vhod: number; izhod: number };
export type VrsticaMeritve = { naloga: string; stopnja: Stopnja; strategija: Strategija; model: string; ms: number; vhod: number; izhod: number; uspeh: boolean };

/** Izbere model za strategijo; usmerjanje uporabi ista pravila kot Lina (razvrstiZahtevnost + vrstniRed). */
export function modelZaStrategijo<K extends Kandidat>(s: Strategija, besedilo: string, kandidati: readonly K[]): K {
  if (s === "najmocnejsi") return vrstniRed("zahtevno", kandidati)[0]!;
  if (s === "najcenejsi") return vrstniRed("preprosto", kandidati)[0]!;
  return vrstniRed(razvrstiZahtevnost({ besedilo }).stopnja, kandidati)[0]!;
}

export async function izmeri<K extends Kandidat>(
  kandidati: readonly K[],
  klic: (k: K, besedilo: string) => Promise<IzidKlica>,
  ura: () => number = () => performance.now(),
): Promise<VrsticaMeritve[]> {
  const izid: VrsticaMeritve[] = [];
  for (const n of NALOGE_MERITVE) {
    for (const s of ["usmerjanje", "najmocnejsi", "najcenejsi"] as const) {
      const k = modelZaStrategijo(s, n.besedilo, kandidati);
      const t0 = ura();
      const r = await klic(k, n.besedilo);
      izid.push({ naloga: n.id, stopnja: n.stopnja, strategija: s, model: `${k.provider}/${k.model}`, ms: Math.round(ura() - t0), vhod: r.vhod, izhod: r.izhod, uspeh: r.ok && n.preveri(r.besedilo) });
    }
  }
  return izid;
}

/** Povzetek po strategiji: skupni cas, zetoni, uspesnih nalog. */
export function povzemi(vrstice: readonly VrsticaMeritve[]): Record<Strategija, { ms: number; vhod: number; izhod: number; uspesnih: number; nalog: number }> {
  const z = { ms: 0, vhod: 0, izhod: 0, uspesnih: 0, nalog: 0 };
  const p = { usmerjanje: { ...z }, najmocnejsi: { ...z }, najcenejsi: { ...z } };
  for (const v of vrstice) {
    const x = p[v.strategija];
    x.ms += v.ms;
    x.vhod += v.vhod;
    x.izhod += v.izhod;
    x.nalog += 1;
    if (v.uspeh) x.uspesnih += 1;
  }
  return p;
}
