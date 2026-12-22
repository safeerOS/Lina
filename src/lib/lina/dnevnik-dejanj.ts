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
/** razveljavljivo: zadnji zapis naloge, ki ga zna razveljaviti razveljavi-zapis.server.ts (gumb na kartici). */
/** klic: id klica vrnljivega dejanja; gumb ga poslje, da strezik razveljavi samo dejanje, ki ga lastnik vidi. */
export type DejanjeAgenta = { orodje: string; skupina: SkupinaDejanja; stanje: StanjeDejanja; cilj: string | null; razveljavljivo?: true; klic?: string };

/** Polja argumentov, ki povedo, na kaj se dejanje nanasa (po vrsti prednosti); drugo (vsebina, besedilo) ne gre na zaslon. */
const POLJA_CILJA = ["githubUrl", "naslov", "apkPot", "ciljnaPot", "izhodnaMapa", "pot", "mapa", "naprava", "paket", "poizvedba", "tema", "opis", "namen"] as const;
/** Orodja za pogovor z lastnikom (niso dejanje nad podatki). */
const POGOVOR = new Set(["porocaj_vmesno", "vprasaj_lastnika"]);
export const NAJVEC_DEJANJ = 200;
/** Zapisi, ki jih lastnik lahko razveljavi (razveljavi-zapis.server.ts): pred prepisom naredijo kopijo, premik pa ima svoj dnevnik (premiki.server.ts). */
export const ORODJA_RAZVELJAVITVE: ReadonlySet<string> = new Set(["zapisi_datoteko", "uredi_kodo", "kernel_zapisi", "premakni_datoteke"]);
/** Orodji, ki datoteko spremenita brez kopije: ce je zadnji zapis njihov, se starejsi namesto njega NE razveljavi. */
const ZAPIS_BREZ_KOPIJE: ReadonlySet<string> = new Set(["dodaj_na_konec", "shrani_nov_zip"]);
const NAJDALJSI_CILJ = 160;

export const SKUPINA_RAZREDA: Readonly<Record<RazredTveganja, SkupinaDejanja>> = {
  branje: "dostop",
  pisanje: "sprememba",
  zunanje: "zunanje",
  peskovnik: "peskovnik",
};

type Stanje = { sporocila: ReadonlyArray<SporociloOrodja>; odprti: ReadonlyArray<{ id: string }>; odlozeni?: ReadonlyArray<{ klic: { id: string } }> };

/** Premik z napako je lahko del datotek vseeno premaknil: besedili delnega in prekinjenega izida (premiki.server.ts, orkestrator.server.ts). */
// zadnja moznost: izid, ki ga je stiskanje stanja zamenjalo z oznako (orkestrator.ts skrciZgodovino), je lahko delen premik;
// gumb ga pokaze, kaj je res premaknjeno, ve dnevnik premikov na strezniku
const DELNI_PREMIK = /DELNO PREMAKNJENO|Orodje je bilo prekinjeno|Orodje ni koncalo v roku|^\[star izid izpuscen zaradi dolzine\]$/;

/**
 * Zadnji USPELI zapis datoteke v nalogi (izid po id klica, tudi pozni izid odlozenega koraka); ista logika za gumb in razveljavitev.
 * premiki: id klicev premika, ki so po dnevniku na disku res kaj premaknili (ve razveljavitev); brez njega presodi besedilo izida.
 */
export function zadnjiZapis(s: Pick<Stanje, "sporocila">, premiki?: ReadonlySet<string>): KlicOrodja | null {
  const klici = new Map(s.sporocila.flatMap((x) => (x.vloga === "asistent" ? (x.klici ?? []) : [])).map((k) => [k.id, k]));
  let zadnji: KlicOrodja | null = null;
  for (const x of s.sporocila) {
    const i = x.vloga === "orodje" && !x.odlozeno ? { id: x.id, napaka: !!x.napaka, besedilo: String(x.rezultat) } : x.vloga === "uporabnik" && x.izid ? { id: x.izid.id, napaka: !!x.izid.napaka, besedilo: x.besedilo } : null;
    const k = i?.id ? klici.get(i.id) : undefined;
    if (k?.ime === "premakni_datoteke" ? !(premiki ? premiki.has(k.id) : !i!.napaka || DELNI_PREMIK.test(i!.besedilo)) : i?.napaka) continue;
    if (k && (ORODJA_RAZVELJAVITVE.has(k.ime) || ZAPIS_BREZ_KOPIJE.has(k.ime))) zadnji = k;
  }
  return zadnji;
}

const cisto = (v: string, zakrij: (s: string) => string) => {
  // nevidni in krmilni znaki ven (napis ne sme zamenjati smeri ali skriti dela poti)
  const s = zakrij(v.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim());
  // odrezan cilj pove, koliko je skritega (dolg naslov lahko v repu nese podatke ven)
  return s.length > NAJDALJSI_CILJ ? `${s.slice(0, NAJDALJSI_CILJ)}… [+${s.length - NAJDALJSI_CILJ} znakov]` : s;
};

/** Prvo polje z belega seznama; naprava se doda, ce ni prvo polje (posiljanje datoteke ali besedila na napravo). */
function cilj(a: KlicOrodja["argumenti"], zakrij: (s: string) => string): string | null {
  if (Array.isArray(a?.premiki)) {
    const [p] = a.premiki as Array<{ iz?: unknown; v?: unknown } | null>;
    return p && typeof p.iz === "string" && typeof p.v === "string" ? `${cisto(p.iz, zakrij)} → ${cisto(p.v, zakrij)}${a.premiki.length > 1 ? ` (+${a.premiki.length - 1})` : ""}` : null;
  }
  const k = POLJA_CILJA.find((x) => typeof a?.[x] === "string" && (a[x] as string).trim());
  if (!k) return null;
  const n = k !== "naprava" && typeof a?.naprava === "string" && a.naprava.trim() ? ` → ${cisto(a.naprava, zakrij)}` : "";
  return `${cisto(a[k] as string, zakrij)}${n}`;
}

/**
 * Vsak klic orodja iz registra natanko enkrat, v vrstnem redu klicev. Stanje: izid brez napake = izvedeno; izid z napako (tudi
 * zavrnjena potrditev) = ni-uspelo; odprt ali odlozen klic brez izida = caka; drugo = neznano. Odlozen klic, ki je bil po potrditvi
 * izveden, ima izid v sporocilu lastnika - pripise se samo klicu z istim id (izid.id), nikoli po imenu orodja (naloga 78).
 */
export function dejanjaNaloge(s: Stanje, razred: (ime: string) => RazredTveganja | undefined, zakrij: (s: string) => string): DejanjeAgenta[] {
  const izidi = new Map<string, { napaka: boolean; odlozeno: boolean }>();
  const odlozeniIzidi = new Map<string, { napaka: boolean }>();
  for (const x of s.sporocila) {
    if (x.vloga === "orodje") izidi.set(x.id, { napaka: x.napaka === true, odlozeno: x.odlozeno === true });
    else if (x.vloga === "uporabnik" && x.izid?.id) odlozeniIzidi.set(x.izid.id, { napaka: x.izid.napaka === true });
  }
  const cakajo = new Set([...s.odprti.map((k) => k.id), ...(s.odlozeni ?? []).map((e) => e.klic.id)]);
  const zapis = zadnjiZapis(s);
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
        const o = odlozeniIzidi.get(k.id);
        stanje = o ? (o.napaka ? "ni-uspelo" : "izvedeno") : "neznano";
      } else stanje = "neznano";
      izid.push({ orodje: k.ime, skupina: SKUPINA_RAZREDA[r], stanje, cilj: cilj(k.argumenti, zakrij), ...(k.id === zapis?.id && ORODJA_RAZVELJAVITVE.has(k.ime) ? { razveljavljivo: true as const, klic: k.id } : {}) });
    }
  }
  return izid;
}
