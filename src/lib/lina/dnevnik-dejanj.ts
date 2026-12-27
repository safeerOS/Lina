/**
 * NALOGA-67 (tocka 4): dnevnik dejanj agenta, viden lastniku - do cesa je Lina dostopala, kaj je spremenila, katere zunanje storitve
 * je uporabila in kako se dejanje prekliče. Izpeljan iz CELEGA stanja naloge orkestratorja (klici v sporocilih, izidi, odprti in
 * odlozeni klici), ne iz zadnjih dogodkov; razvrstitev po razredu orodja iz registra (ne po seznamu imen).
 * Iz argumentov gre na zaslon samo eno polje z belega seznama (pot, mapa, naslov ...), skrajsano in z zakritimi skrivnostmi.
 * Cist modul. Komentarji brez sumnikov.
 */
import type { RazredTveganja } from "./orkestrator.ts";
import type { Sklop } from "./premiki.server.ts";
import type { KlicOrodja, SporociloOrodja } from "./providers.ts";
import { jeBralniUkaz } from "./stavek-dejanja.ts";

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
/**
 * Orodja, ki niso razreda »branje«, a lastniku ne pustijo nicesar za razveljavitev (branje, preizkus, Linin zaslon, dovoljenje v nalogi).
 * Vsako drugo orodje, tudi novo ali neznano, velja za dejanje s trajnim ucinkom brez kopije.
 * vprasaj_svetovalca ostane tu: posvet, ki bi stel kot poslano sporocilo, bi »poslji Ani« lazno razglasil za opravljeno.
 */
const BREZ_UCINKA: ReadonlySet<string> = new Set([
  "kernel_preberi", "isci_splet", "preberi_stran", "preberi_novice", "preberi_github", "preberi_slack", "brskaj_splet", "knjige", "kripto_trg", "vsakdan", "vprasaj_svetovalca",
  "odpri_zunanjo_kodo", "preglej_kodo", "oznaci_najdbo", "zazeni_preizkuse", "poln_preizkus", "vklopi_linin_zaslon", "ustavi_linin_zaslon", "dovoli_okno_racunalnika", "dovoli_datoteko_na_zaslonu",
  "izberi_aplikacijo_za_preizkus", "preveri_aplikacijo_na_napravi",
  // 0.2.64: izolirano branje javne strani in seznam orodij lokalnega MCP streznika samo bereta
  "preberi_stran_izolirano", "mcp_seznam_orodij",
]);
/** Bralni adb: isto pravilo kot adb_dovoljen v scripts/lina-kernel.py (preizkus ju primerja); dumpsys na splosno in pm clear napravo spremenita. */
const jeBralniAdb = (u: unknown): boolean => {
  if (!Array.isArray(u) || !u.every((x) => typeof x === "string")) return false;
  const [prvi, drugi, tretji, cetrti] = u as string[];
  if (["devices", "get-state", "get-serialno", "version"].includes(prvi!)) return u.length <= 2;
  if (prvi !== "shell" || u.slice(1).some((x) => /[;|&`$<>\n]/.test(x))) return false;
  if (drugi === "pm") return tretji === "list" || tretji === "path";
  if (drugi === "dumpsys") return u.length === 4 && tretji === "package" && /^[A-Za-z]\w*(?:\.\w+)+$/.test(cetrti!);
  return drugi === "pidof" || (drugi === "getprop" && u.length <= 3);
};
/** Orodja, ki berejo in pisejo: s temi argumenti samo berejo. Ukaz sirse kot jeBralniUkaz (ta varuje potrditev; grep in git status pa nimata ucinka). */
const SAMO_BERE: Readonly<Record<string, (a: Record<string, unknown>) => boolean>> = {
  kernel_ukaz: ({ ukaz: u }) => jeBralniUkaz(u) || (Array.isArray(u) && /^(?:[ef]?grep|rg|diff|cmp|file(?!.* -C)|which|git (?:status|log|diff|show|ls-files|rev-parse))(?= |$)(?!.* --(?:output|pre\b|hostname-bin|ext-diff|textconv))/s.test(u.join(" "))),
  kernel_adb: ({ ukaz: u }) => jeBralniAdb(u),
  orca: (a) => a.dejanje === "seznam" || a.dejanje === "preberi",
  n8n: (a) => a.dejanje === "seznam",
  nalozbe: (a) => a.dejanje !== "dodaj" && a.dejanje !== "odstrani",
  osebne_finance: (a) => a.dejanje !== "shrani_proracun",
};
const NAJDALJSI_CILJ = 160;

export const SKUPINA_RAZREDA: Readonly<Record<RazredTveganja, SkupinaDejanja>> = {
  branje: "dostop",
  pisanje: "sprememba",
  zunanje: "zunanje",
  peskovnik: "peskovnik",
};

type Stanje = {
  sporocila: ReadonlyArray<SporociloOrodja>;
  odprti: ReadonlyArray<{ id: string }>;
  odlozeni?: ReadonlyArray<{ klic: { id: string } }>;
  dogodki?: ReadonlyArray<{ st: number; cas: string; vrsta: string; klicId?: string }>;
};

const kliciNaloge = (s: Pick<Stanje, "sporocila">) => new Map(s.sporocila.flatMap((x) => (x.vloga === "asistent" ? (x.klici ?? []) : [])).map((k) => [k.id, k]));
/** Koncani izidi klicev po vrsti, vsak s svojim klicem (po id, tudi pozni izid odlozenega koraka); odlozen klic brez izida ne pride zraven. */
function izidiKlicev(s: Pick<Stanje, "sporocila">): Array<{ k: KlicOrodja; napaka: boolean; besedilo: string }> {
  const klici = kliciNaloge(s);
  return s.sporocila.flatMap((x) => {
    const i = x.vloga === "orodje" && !x.odlozeno ? { id: x.id, napaka: !!x.napaka, besedilo: String(x.rezultat) } : x.vloga === "uporabnik" && x.izid?.id ? { id: x.izid.id, napaka: !!x.izid.napaka, besedilo: x.besedilo } : null;
    const k = i && klici.get(i.id);
    return k ? [{ k, napaka: i.napaka, besedilo: i.besedilo }] : [];
  });
}
/** Orodje po seznamih pusti trajen ucinek; razred (branje, peskovnik) presodi klicatelj. */
const imaUcinek = (k: KlicOrodja) => !BREZ_UCINKA.has(k.ime) && !SAMO_BERE[k.ime]?.(k.argumenti ?? {});

type Ucinki = { zunanji: boolean; lokalni: boolean; klicev?: number };
/** Lahko kaj poslje, odda, zazene ali spremeni zunaj racunalnika (spletna stran v oknu, druga naprava, tok n8n, agent v terminalu, GitHub), sled pa pusti tudi na njem. */
const ZUNAJ_IN_TU = ["kernel_ukaz", "kernel_adb", "orca", "n8n", "dodeli_pomocniku", "ustvari_sliko", "dejanje_v_oknu_racunalnika", "klik_v_oknu_racunalnika", "vnos_v_aplikaciji", "vnos_na_napravi",
  "naprava_poslji_besedilo", "naprava_poslji_datoteko", "naprava_zazeni_aplikacijo", "namesti_apk_na_telefon", "zgradi_apk", "zgradi_deb_paket"];
/** Orodja, pri katerih razred ne pove, kje je ucinek; nalozbe (razred »zunanje« zaradi cen) pisejo samo na racunalnik. */
const UCINEK: ReadonlyMap<string, Ucinki> = new Map<string, Ucinki>([...ZUNAJ_IN_TU.map((ime): [string, Ucinki] => [ime, { zunanji: true, lokalni: true }]), ["nalozbe", { zunanji: false, lokalni: true }]]);
/**
 * Ali je v nalogi USPELO vsaj eno orodje s trajnim ucinkom zunaj racunalnika (razred »zunanje«) oziroma na njem (»pisanje«, »peskovnik«); izjeme so v
 * UCINEK. Neuspel, zavrnjen ali cakajoc klic in neznano orodje ne stejeta. klicev: uspeli klici navzven; en klic orodja z obojim (ukaz, n8n, agent) lahko
 * stori vec dejanj, zato takrat stevila ni.
 */
export function ucinkiNaloge(s: Pick<Stanje, "sporocila">, razred: (ime: string) => RazredTveganja | undefined): Ucinki {
  const uspeli = izidiKlicev(s).filter((x) => !x.napaka && imaUcinek(x.k)).map(({ k: { ime } }): Ucinki => UCINEK.get(ime) ?? { zunanji: razred(ime) === "zunanje", lokalni: razred(ime) === "pisanje" || razred(ime) === "peskovnik" });
  const zunaj = uspeli.filter((x) => x.zunanji);
  return { zunanji: zunaj.length > 0, lokalni: uspeli.some((x) => x.lokalni), ...(zunaj.some((x) => x.lokalni) ? {} : { klicev: zunaj.length }) };
}

/** Premik z napako je lahko del datotek vseeno premaknil: besedili delnega in prekinjenega izida (premiki.server.ts, orkestrator.server.ts). */
// zadnja moznost: izid, ki ga je stiskanje stanja zamenjalo z oznako (orkestrator.ts skrciZgodovino), je lahko delen premik;
// gumb ga pokaze, kaj je res premaknjeno, ve dnevnik premikov na strezniku
const DELNI_PREMIK = /DELNO PREMAKNJENO|(?:Orodje je bilo prekinjeno|Orodje ni koncalo v roku)(?!\. Klic ni bil poslan\.)|^\[star izid izpuscen zaradi dolzine\]$/;

/**
 * Zadnji USPELI zapis datoteke v nalogi (izid po id klica, tudi pozni izid odlozenega koraka); ista logika za gumb in razveljavitev.
 * premiki: id klicev premika, ki so po dnevniku na disku res kaj premaknili (ve razveljavitev); brez njega presodi besedilo izida.
 */
export function zadnjiZapis(s: Pick<Stanje, "sporocila">, premiki?: ReadonlySet<string>): KlicOrodja | null {
  let zadnji: KlicOrodja | null = null;
  for (const { k, napaka, besedilo } of izidiKlicev(s)) {
    if (k.ime === "premakni_datoteke" ? !(premiki ? premiki.has(k.id) : !napaka || DELNI_PREMIK.test(besedilo)) : napaka) continue;
    if (ORODJA_RAZVELJAVITVE.has(k.ime) || ZAPIS_BREZ_KOPIJE.has(k.ime)) zadnji = k;
  }
  return zadnji;
}

/** Kaj je v nalogi ze vrnjeno: sklopi premikov iz dnevnika (null = ni berljiv) in id klicev, katerih zapis je lastnik ze razveljavil. */
export type VrnitveNaloge = { sklopi: ReadonlyArray<Sklop> | null; razveljavljeni: ReadonlySet<string> };
/**
 * zadnje: zadnje dejanje naloge s trajnim ucinkom, ki se ni razveljavljeno. vrnljiva: zapisi in premiki, ki jih zna vrniti Lina, od
 * najnovejsega (prvi je `zadnje`, ce po njem ni ukaza ali orodja brez kopije). ze: vse je ze razveljavljeno, `zadnje` je zadnji tak zapis.
 * izpadel: zadnjega premika ni vec v berljivem dnevniku (dnevnik je omejen).
 */
export type IzbiraRazveljavitve = { nejasno: true; izpadel?: true } | { nejasno?: undefined; zadnje: KlicOrodja | null; vrnljiva: KlicOrodja[]; ze?: true };

/** Cas izvedbe klica iz dogodkov naloge (ISO); brez obeh = null (dogodki so omejeni, star zapis ju lahko izgubi). */
export function casKlica(s: { dogodki: ReadonlyArray<{ st: number; cas: string; vrsta: string; klicId?: string }> }, id: string): { od: string; do: string } | null {
  const moji = s.dogodki.filter((d) => d.klicId === id).reverse();
  const konec = moji.find((d) => d.vrsta === "izid-orodja");
  const zacetek = konec && moji.find((d) => d.vrsta === "korak-zacet" && d.st < konec.st);
  return konec && zacetek ? { od: zacetek.cas, do: konec.cas } : null;
}

/** Orodje z napako je lahko delo vseeno opravilo (koda izhoda, prekinitev, iztek roka, ponovni zagon Line: »ni znano«); zavrnjen ukaz tega nima. */
const UKAZ_JE_TEKEL = /Izhodna koda: |(?:Orodje je bilo prekinjeno|Orodje ni koncalo v roku)(?!\. Klic ni bil poslan\.)|Lina se je ponovno zagnala med izvajanjem|^\[star izid izpuscen zaradi dolzine\]$/;

/** Skripta šteje, kadar je v lastnikovih mapah res kaj ostalo (izid skripta-orodje.server.ts; skrčen izid tega ne pove več). */
const SKRIPTA_PRENESLA = /^(?:DELNO\. )?Preneseno: |^\[star izid izpuscen zaradi dolzine\]$/m;

/** Ena izbira za gumb (napis in cilj) in za razveljavitev na strezniku. */
export function izberiRazveljavitev(s: Pick<Stanje, "sporocila"> & Parameters<typeof casKlica>[0], razred: (ime: string) => RazredTveganja | undefined, v: VrnitveNaloge): IzbiraRazveljavitve {
  if (!v.sklopi) return { nejasno: true };
  const klici = kliciNaloge(s);
  // samo sklopi, ki imajo se kaj premaknjenega: v celoti vrnjen premik ne steje vec
  const premaknjeni = v.sklopi.filter((x) => x.pari.some((p) => p.stanje === "zacet" || p.stanje === "premaknjen"));
  // uspel premik brez zapisa v dnevniku (obrezan star dnevnik): ne vemo, ali je vrnjen, zato nicesar pred njim ne razveljavimo
  const neznan = (k: KlicOrodja) => k.ime === "premakni_datoteke" && !v.sklopi!.some((x) => x.klic === k.id);
  const zIzidom = new Set<string>();
  let dejanja: KlicOrodja[] = [];
  for (const { k, napaka, besedilo } of izidiKlicev(s)) {
    zIzidom.add(k.id);
    const r = razred(k.ime);
    const steje = k.ime === "pozeni_skripto" ? SKRIPTA_PRENESLA.test(besedilo) : k.ime === "premakni_datoteke" ? premaknjeni.some((x) => x.klic === k.id) || (!napaka && neznan(k))
      : (ORODJA_RAZVELJAVITVE.has(k.ime) || (r !== "branje" && r !== "peskovnik" && imaUcinek(k))) && (!napaka || UKAZ_JE_TEKEL.test(besedilo));
    if (steje) dejanja.push(k);
  }
  // sesutje sredi premika: klic nima izida v sporocilih, dnevnik pa ve, da se je zacel; mesto med dejanji mu da cas
  const brezIzida = premaknjeni.filter((x) => !zIzidom.has(x.klic)).at(-1);
  if (brezIzida) {
    const k = klici.get(brezIzida.klic);
    if (!k) return { nejasno: true };
    let mesto = dejanja.length;
    for (; mesto > 0; mesto--) {
      const c = casKlica(s, dejanja[mesto - 1]!.id);
      if (!c && mesto === dejanja.length) return { nejasno: true }; // cas zadnjega dejanja izgubljen: ne vemo, kaj je poznejse
      if (!c || !(c.do > brezIzida.cas)) break;
    }
    dejanja.splice(mesto, 0, k);
  }
  const vsa = dejanja;
  dejanja = vsa.filter((k) => !v.razveljavljeni.has(k.id));
  const zadnje = dejanja.at(-1);
  if (!zadnje) return { zadnje: vsa.at(-1) ?? null, vrnljiva: vsa.slice(-1), ze: true };
  if (neznan(zadnje)) return { nejasno: true, izpadel: true };
  return { zadnje, vrnljiva: dejanja.slice(dejanja.map(neznan).lastIndexOf(true) + 1).filter((k) => ORODJA_RAZVELJAVITVE.has(k.ime)).reverse() };
}

export const cisto = (v: string, zakrij: (s: string) => string) => {
  // nevidni in krmilni znaki ven (napis ne sme zamenjati smeri ali skriti dela poti)
  const s = zakrij(v.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim());
  // odrezan cilj pove, koliko je skritega (dolg naslov lahko v repu nese podatke ven)
  return s.length > NAJDALJSI_CILJ ? `${s.slice(0, NAJDALJSI_CILJ)}… [+${s.length - NAJDALJSI_CILJ} znakov]` : s;
};

/** Prvo polje z belega seznama; naprava se doda, ce ni prvo polje (posiljanje datoteke ali besedila na napravo). */
export function cilj(a: KlicOrodja["argumenti"], zakrij: (s: string) => string): string | null {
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
 * vrnitve: kaj je ze vrnjeno; z njimi je `razveljavljivo` natanko dejanje, ki bi ga razveljavil streznik, brez njih (dnevnik dela) presodi izid.
 */
export function dejanjaNaloge(s: Stanje, razred: (ime: string) => RazredTveganja | undefined, zakrij: (s: string) => string, vrnitve?: VrnitveNaloge): DejanjeAgenta[] {
  const izidi = new Map<string, { napaka: boolean; odlozeno: boolean }>();
  const odlozeniIzidi = new Map<string, { napaka: boolean }>();
  for (const x of s.sporocila) {
    if (x.vloga === "orodje") izidi.set(x.id, { napaka: x.napaka === true, odlozeno: x.odlozeno === true });
    else if (x.vloga === "uporabnik" && x.izid?.id) odlozeniIzidi.set(x.izid.id, { napaka: x.izid.napaka === true });
  }
  const cakajo = new Set([...s.odprti.map((k) => k.id), ...(s.odlozeni ?? []).map((e) => e.klic.id)]);
  const izbira = vrnitve && izberiRazveljavitev({ dogodki: [], ...s }, razred, vrnitve);
  const zapis = !izbira ? zadnjiZapis(s) : izbira.nejasno || izbira.ze ? null : izbira.zadnje;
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
