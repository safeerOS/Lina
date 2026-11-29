/**
 * NALOGA-67 (tocka 4): dnevnik dejanj agenta, viden lastniku - do cesa je Lina dostopala, kaj je spremenila, katere zunanje storitve
 * je uporabila in kako se dejanje prekliče. Izpeljan iz CELEGA stanja naloge orkestratorja (klici v sporocilih, izidi, odprti in
 * odlozeni klici), ne iz zadnjih dogodkov; razvrstitev po razredu orodja iz registra (ne po seznamu imen).
 * Iz argumentov gre na zaslon samo eno polje z belega seznama (pot, mapa, naslov ...), skrajsano in z zakritimi skrivnostmi.
 * Cist modul. Komentarji brez sumnikov.
 */
import type { RazredTveganja } from "./orkestrator.ts";
import type { KlicOrodja, SporociloOrodja } from "./providers.ts";

export type SkupinaDejanja = "dostop" | "sprememba" | "zunanje" | "peskovnik";
export type StanjeDejanja = "izvedeno" | "ni-uspelo" | "caka" | "neznano";
export type DejanjeAgenta = { orodje: string; skupina: SkupinaDejanja; stanje: StanjeDejanja; cilj: string | null };

/** Polja argumentov, ki povedo, na kaj se dejanje nanasa (po vrsti prednosti); drugo (vsebina, besedilo) ne gre na zaslon. */
const POLJA_CILJA = ["githubUrl", "naslov", "apkPot", "ciljnaPot", "izhodnaMapa", "pot", "mapa", "naprava", "paket", "poizvedba", "tema", "opis", "namen"] as const;
/** Orodja za pogovor z lastnikom (niso dejanje nad podatki). */
const POGOVOR = new Set(["porocaj_vmesno", "vprasaj_lastnika"]);
export const NAJVEC_DEJANJ = 200;
const NAJDALJSI_CILJ = 160;

export const SKUPINA_RAZREDA: Readonly<Record<RazredTveganja, SkupinaDejanja>> = {
  branje: "dostop",
  pisanje: "sprememba",
  zunanje: "zunanje",
  peskovnik: "peskovnik",
};

type Stanje = { sporocila: ReadonlyArray<SporociloOrodja>; odprti: ReadonlyArray<{ id: string }>; odlozeni?: ReadonlyArray<{ klic: { id: string } }> };

const cisto = (v: string, zakrij: (s: string) => string) => {
  // nevidni in krmilni znaki ven (napis ne sme zamenjati smeri ali skriti dela poti)
  const s = zakrij(v.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim());
  // odrezan cilj pove, koliko je skritega (dolg naslov lahko v repu nese podatke ven)
  return s.length > NAJDALJSI_CILJ ? `${s.slice(0, NAJDALJSI_CILJ)}… [+${s.length - NAJDALJSI_CILJ} znakov]` : s;
};

/** Prvo polje z belega seznama; naprava se doda, ce ni prvo polje (posiljanje datoteke ali besedila na napravo). */
function cilj(a: KlicOrodja["argumenti"], zakrij: (s: string) => string): string | null {
  const k = POLJA_CILJA.find((x) => typeof a?.[x] === "string" && (a[x] as string).trim());
  if (!k) return null;
  const n = k !== "naprava" && typeof a?.naprava === "string" && a.naprava.trim() ? ` → ${cisto(a.naprava, zakrij)}` : "";
  return `${cisto(a[k] as string, zakrij)}${n}`;
}

/**
 * Vsak klic orodja iz registra natanko enkrat, v vrstnem redu klicev. Stanje: izid brez napake = izvedeno; izid z napako (tudi
 * zavrnjena potrditev) = ni-uspelo; odprt ali odlozen klic brez izida = caka; drugo = neznano. Odlozen klic, ki je bil po potrditvi
 * izveden, ima izid v sporocilu lastnika (izid.ime) - pripise se prvemu takemu klicu po vrsti.
 */
export function dejanjaNaloge(s: Stanje, razred: (ime: string) => RazredTveganja | undefined, zakrij: (s: string) => string): DejanjeAgenta[] {
  const izidi = new Map<string, { napaka: boolean; odlozeno: boolean }>();
  const odlozeniIzidi: Array<{ ime: string; napaka: boolean; porabljen: boolean }> = [];
  for (const x of s.sporocila) {
    if (x.vloga === "orodje") izidi.set(x.id, { napaka: x.napaka === true, odlozeno: x.odlozeno === true });
    else if (x.vloga === "uporabnik" && x.izid) odlozeniIzidi.push({ ime: x.izid.ime, napaka: x.izid.napaka === true, porabljen: false });
  }
  const cakajo = new Set([...s.odprti.map((k) => k.id), ...(s.odlozeni ?? []).map((e) => e.klic.id)]);
  const izid: DejanjeAgenta[] = [];
  const videni = new Set<string>();
  for (const x of s.sporocila) {
    if (x.vloga !== "asistent" || !x.klici) continue;
    for (const k of x.klici) {
      if (videni.has(k.id) || POGOVOR.has(k.ime)) continue;
      videni.add(k.id);
      const r = razred(k.ime);
      if (!r) continue;
      const i = izidi.get(k.id);
      let stanje: StanjeDejanja;
      if (i && !i.odlozeno) stanje = i.napaka ? "ni-uspelo" : "izvedeno";
      else if (cakajo.has(k.id)) stanje = "caka";
      else if (i?.odlozeno) {
        const o = odlozeniIzidi.find((e) => !e.porabljen && e.ime === k.ime);
        if (o) o.porabljen = true;
        stanje = o ? (o.napaka ? "ni-uspelo" : "izvedeno") : "neznano";
      } else stanje = "neznano";
      izid.push({ orodje: k.ime, skupina: SKUPINA_RAZREDA[r], stanje, cilj: cilj(k.argumenti, zakrij) });
    }
  }
  return izid;
}
