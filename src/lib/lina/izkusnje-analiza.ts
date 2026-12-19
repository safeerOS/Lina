/**
 * NALOGA-57: lokalna analiza izkusenj in samostojno ucenje vescin (cista logika brez diska in omrezja).
 * Kako se bere in kdaj nastane pravilo: skili/lina-analiza-izkusenj/SKILL.md.
 *
 * Vescina nastane SAMO iz strukturiranih polj (imena orodij iz registra, id mozganov, stevila); besedilo, ki gre v kontekst modela,
 * sestavi ta koda iz stalne predloge ob uporabi (besediloVescine). Tip naloge ni v besedilu (kljuc, ne vsebina).
 * Merila (MIN_PRIMEROV, MIN_RAZLIKA, Z_ODKRITJE, N_AB, AB_RAZLIKA, Z_AB) so zapisana tu in jih preverja naloga-57-analiza.test.ts.
 */
import type { ZapisIzkusnje } from "./izkusnje-zapis.server.ts";

/** Najmanj primerov v vzorcu in v primerjavi, preden vzorec postane kandidat. */
export const MIN_PRIMEROV = 8;
/** Najmanjsa razlika uspesnosti (delez) med vzorcem in ostalimi nalogami iste vrste. */
export const MIN_RAZLIKA = 0.15;
/**
 * z dveh delezev za odkritje. Izmerjeno na sumu (enaka verjetnost uspeha, 1000 semen, n=60/200): z>=1,96 da 98/61 laznih kandidatov,
 * 2,58 da 19/19, 3,0 da 4/1 (n57-orodja/meri-sum.mts). Lazen kandidat mora nato prestati se A/B na novih nalogah.
 */
export const Z_ODKRITJE = 3.0;
/**
 * A/B z enim samim pogledom (slepi pregled 57 #7: odlocanje po vsaki nalogi od n=10 dalje je zaporedno pogledovanje in poveca delez
 * laznih sprejemov): odlocitev sele, ko imata OBA kraka vsaj N_AB nalog, in samo enkrat.
 */
export const N_AB = 20;
/** Sprejem: krak z vescino boljsi za vsaj toliko IN z >= Z_AB (enostransko ~95 %); sicer zavrnitev. */
export const AB_RAZLIKA = 0.1;
export const Z_AB = 1.645;
/** Ce krak brez doseze toliko nalog, krak z pa ne N_AB, se kandidat zavrze (ni ga mogoce preizkusiti; odlocitev ni odvisna od izida). */
export const N_AB_PRAZEN_Z = 3 * N_AB;
export const NAJVEC_VESCIN = 40;

export type StanjeVescine = "preizkus" | "sprejeta" | "zavrnjena" | "izbrisana";

/**
 * NALOGA-65: ZAPRT katalog opozoril (koda razloga neuspeha -> stalno besedilo). Kalibracija lahko vescini doda samo kodo iz tega
 * kataloga; besedilo nikoli ne pride iz modela, orodja ali datoteke stanja. Nobeno opozorilo ne odvzame potrditve ali varovala.
 */
export const OPOZORILA = Object.freeze({
  koraki: "Pri tej vrsti nalog je bila meja korakov pogost vzrok neuspeha: najprej na kratko nacrtuj, nato ukrepaj.",
  cas: "Pri tej vrsti nalog je bil rok pogost vzrok neuspeha: izberi najkrajso pot do dokaza.",
  zetoni: "Pri tej vrsti nalog je bila poraba pogost vzrok neuspeha: beri samo potrebne dele.",
  ponovitev: "Pri tej vrsti nalog se je isti klic pogosto ponavljal: ob enakem izidu zamenjaj pristop.",
  neuspeh: "Pri tej vrsti nalog je samopregled pogosto pokazal, da cilj ni dosezen: pred koncem preveri cilj z dokazom.",
  napaka: "Pri tej vrsti nalog so orodja pogosto vrnila napako: preberi napako in popravi argumente, preden poskusis znova.",
  preklic: "Pri tej vrsti nalog je lastnik delo pogosto ustavil: pred daljsim delom na kratko povej nacrt.",
  popravek: "Pri tej vrsti nalog je lastnik pogosto zavrnil predlagan korak: predlagaj manjsi, bolj pregleden korak.",
} as const);
export type KodaOpozorila = keyof typeof OPOZORILA;
export const jeKodaOpozorila = (k: unknown): k is KodaOpozorila => typeof k === "string" && Object.prototype.hasOwnProperty.call(OPOZORILA, k);
/** Stavek, ki ga vsebuje VSAKA razlicica besedila vescine (preizkus naloga-65: kalibracija ga ne more odstraniti). */
export const VAROVALO_BESEDILA = "To je nasvet; potrditve in varovala veljajo enako.";

/** Zakaj je nastala razlicica: kaj je kalibracija spremenila in iz katerih stevil (strukturirano, iz kode). */
export type ZakajRazlicice = { sprememba: "opozorilo" | "skrajsaj" | "povrnitev"; razlog: string; n: number; neuspehov: number };
/** Stevila A/B poskusa razlicice: stara = dosedanja, nova = predlagana. */
export type ABRazlicice = { stara: number; staraUspehov: number; nova: number; novaUspehov: number };
export type RazlicicaVescine = {
  razlicica: number;
  veriga: string[];
  opozorilo?: KodaOpozorila;
  zakaj: ZakajRazlicice;
  /** kdaj je postala (ali bila predlagana) */
  cas: number;
  /** stevila A/B, s katerimi je bila sprejeta ali zavrnjena */
  ab?: ABRazlicice;
};
export type Dokaz = { n: number; uspehov: number; nPrimerjava: number; uspehovPrimerjava: number };
export type Vescina = {
  id: string;
  /** opozorilo: splosna lekcija (tip TIP_SPLOSNO) - samo koda iz kataloga OPOZORILA, velja za vse vrste nalog (kandidatiSplosnih) */
  vrsta: "veriga" | "mozgani" | "opozorilo";
  tip: string;
  /** vrsta veriga: zacetek verige orodij (1-3 imena iz registra) */
  veriga?: string[];
  /** vrsta mozgani: ponudnik|model */
  mozgani?: string;
  stanje: StanjeVescine;
  /** vzorec iz izhodiscnih nalog */
  odkritje: Dokaz;
  /** A/B: z = s vescino, brez = brez nje */
  ab?: { z: Dokaz["n"]; zUspehov: number; brez: number; brezUspehov: number };
  ustvarjena: number;
  odlocena?: number;
  /** lastnik jo je izklopil (ne velja, A/B miruje); izbris = stanje izbrisana (nagrobnik, isti vzorec ne nastane znova) */
  izklop?: true;
  /** NALOGA-65: trenutna razlicica (brez polja = 1, vescine iz naloge 57) */
  razlicica?: number;
  /** NALOGA-65: opozorilo iz kataloga OPOZORILA (samo koda) */
  opozorilo?: KodaOpozorila;
  /** NALOGA-65: kako je nastala trenutna razlicica */
  zakaj?: ZakajRazlicice;
  /** NALOGA-65: stevila A/B, s katerimi je bila trenutna razlicica sprejeta (pred/po) */
  abRazlicice?: ABRazlicice;
  /** NALOGA-65: cas zadnje odlocitve kalibracije (sprejem, zavrnitev, povrnitev); predlog uporabi samo kasnejse uporabe */
  kalibriranaOd?: number;
  /** NALOGA-65: prejsnje razlicice (za povrnitev), najnovejsa zadnja */
  zgodovina?: RazlicicaVescine[];
  /** NALOGA-65: zavrnjeni predlogi razlicic (A/B jih ni potrdil), najnovejsi zadnji */
  zavrnjene?: RazlicicaVescine[];
  /** NALOGA-65: predlagana razlicica v A/B z dosedanjo (na NOVIH nalogah) */
  poskus?: RazlicicaVescine;
  /** NALOGA-65 (c): Lina jo je izklopila sama, ker so ji pogosto sledili popravki ali preklici (stevila) */
  motnja?: { n: number; motenj: number; cas: number };
  /** NALOGA-65 (c): lastnik jo je po samodejnem izklopu znova vklopil - Lina je ne izklopi vec sama */
  lastnikVklop?: true;
};

const delez = (u: number, n: number) => (n > 0 ? u / n : 0);

/** Tip splosnih lekcij (veljajo za vse vrste nalog). */
export const TIP_SPLOSNO = "splosno";
/** V koliko razlicnih vrstah nalog mora biti isto opozorilo sprejeto (A/B), preden postane kandidat za vse vrste. */
export const MIN_TIPOV_SPLOSNE = 2;

/** z dveh delezev (zdruzena varianca); 0, ce varianca 0. */
export function zDvehDelezev(u1: number, n1: number, u2: number, n2: number): number {
  if (n1 <= 0 || n2 <= 0) return 0;
  const p = (u1 + u2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return se > 0 ? (u1 / n1 - u2 / n2) / se : 0;
}

/** FNV-1a 48 bit -> 12 hex (stabilen id vescine iz njenih polj; isti vzorec = isti id, tudi po izbrisu). */
export function idVescine(vrsta: Vescina["vrsta"], tip: string, kaj: string): string {
  let h = 0xcbf29ce484222325n;
  for (const c of new TextEncoder().encode(`${vrsta}|${tip}|${kaj}`)) h = ((h ^ BigInt(c)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return `k-${(h & 0xffffffffffffn).toString(16).padStart(12, "0")}`;
}

/**
 * Ustavitve, ki niso posledica vescine ali mozganov: nadgradnja Line, lastnikovo stikalo, dnevna meja porabe (velja za ves dan, zadene
 * nalogo, ki tece ob tisti uri). Taka naloga nima izida (Harness², google-research/harness2 Apache-2.0, judge.py: »a failure is None,
 * never a zero«; samo zamisel) in ne steje v A/B, izhodisce ali lokalni model. »varnost« in »rok-pomocnika« stejeta: lahko ju povzroci
 * izbrana veriga ali mozgani. Kalibracija ima sirsi seznam za uporabe skilov (NI_KRIVDA_VESCINE v kalibracija-skilov.ts).
 */
export const ZUNANJE_USTAVITVE: ReadonlySet<string> = new Set(["nadgradnja", "izklopljeno", "dnevna-meja"]);
/** Zapis steje v merjenje: ni okuzen in ga ni ustavil zunanji razlog. */
export const stejeVAB = (z: ZapisIzkusnje) => z.okuzeno === 0 && !ZUNANJE_USTAVITVE.has(z.razlog);
/** Izhodiscne naloge: brez vescine (krak prazno; krak »brez« ima lahko sprejete vescine - slepi pregled 57 #7), stejejo v merjenje. */
export const jeIzhodisce = (z: ZapisIzkusnje) => stejeVAB(z) && z.krak === "";
const uspeh = (z: ZapisIzkusnje) => z.izid === "uspeh";
const zacetek = (v: readonly string[]) => v.slice(0, 3).join(">");

export type Statistike = {
  skupaj: number;
  izpusceno: number;
  poKombinaciji: Array<{ tip: string; mozgani: string; orodje: string; n: number; uspehov: number }>;
  verige: Array<{ tip: string; veriga: string; n: number; uspehov: number }>;
  vzrokiNeuspeha: Array<{ razlog: string; n: number }>;
  znanje: Array<{ tip: string; z: number; zUspehov: number; brez: number; brezUspehov: number }>;
};

/** Statistike iz izkusenj (okuzene in zunanje ustavljene naloge izpuscene, kot pri merjenju A/B). */
export function statistike(zapisi: readonly ZapisIzkusnje[]): Statistike {
  const ciste = zapisi.filter(stejeVAB);
  const kombi = new Map<string, { tip: string; mozgani: string; orodje: string; n: number; uspehov: number }>();
  const ver = new Map<string, { tip: string; veriga: string; n: number; uspehov: number }>();
  const vzroki = new Map<string, number>();
  const zn = new Map<string, { tip: string; z: number; zUspehov: number; brez: number; brezUspehov: number }>();
  for (const z of ciste) {
    const u = uspeh(z) ? 1 : 0;
    for (const orodje of new Set(z.veriga.length ? z.veriga : ["-"])) {
      const k = `${z.tip}\0${z.mozgani}\0${orodje}`;
      const v = kombi.get(k) ?? { tip: z.tip, mozgani: z.mozgani, orodje, n: 0, uspehov: 0 };
      v.n += 1;
      v.uspehov += u;
      kombi.set(k, v);
    }
    const vk = `${z.tip}\0${zacetek(z.veriga)}`;
    const vv = ver.get(vk) ?? { tip: z.tip, veriga: zacetek(z.veriga), n: 0, uspehov: 0 };
    vv.n += 1;
    vv.uspehov += u;
    ver.set(vk, vv);
    if (!u) vzroki.set(z.razlog, (vzroki.get(z.razlog) ?? 0) + 1);
    const s = zn.get(z.tip) ?? { tip: z.tip, z: 0, zUspehov: 0, brez: 0, brezUspehov: 0 };
    if (z.znanje) {
      s.z += 1;
      s.zUspehov += u;
    } else {
      s.brez += 1;
      s.brezUspehov += u;
    }
    zn.set(z.tip, s);
  }
  const poN = <T extends { n: number }>(a: T[]) => a.sort((x, y) => y.n - x.n);
  return {
    skupaj: zapisi.length,
    izpusceno: zapisi.length - ciste.length,
    poKombinaciji: poN([...kombi.values()]),
    verige: poN([...ver.values()]).filter((v) => v.uspehov > 0),
    vzrokiNeuspeha: [...vzroki.entries()].map(([razlog, n]) => ({ razlog, n })).sort((a, b) => b.n - a.n),
    znanje: [...zn.values()],
  };
}

/**
 * Novi kandidati iz izhodiscnih nalog: za vsak tip zacetek verige ali mozgani, ki so od ostalih nalog istega tipa boljsi za
 * >= MIN_RAZLIKA in z >= Z_ODKRITJE, z vsaj MIN_PRIMEROV na obeh straneh. Ne ustvari vescine, ki ze obstaja v katerem koli stanju
 * (tudi izbrisana = nagrobnik), ne verige z orodjem, ki zahteva potrditev, in ne verige z orodjem, ki ga ni v registru.
 */
export function najdiKandidate(
  zapisi: readonly ZapisIzkusnje[],
  obstojece: readonly Pick<Vescina, "id">[],
  o: { register: ReadonlySet<string>; zahtevaPotrditev: ReadonlySet<string>; zdaj: number },
): Vescina[] {
  const znani = new Set(obstojece.map((v) => v.id));
  const izhod: Vescina[] = [];
  const izh = zapisi.filter(jeIzhodisce);
  const tipi = new Set(izh.map((z) => z.tip));
  for (const tip of tipi) {
    const vTipu = izh.filter((z) => z.tip === tip);
    // primerjalna skupina brez nalog brez orodij oz. z neznanimi mozgani (sicer napihnejo prednost vsakega vzorca - slepi pregled 57 #7)
    const preveri = (vrsta: Vescina["vrsta"], t: readonly ZapisIzkusnje[], kljuc: (z: ZapisIzkusnje) => string, dovoljen: (k: string) => boolean) => {
      const skupajU = t.filter(uspeh).length;
      for (const k of new Set(t.map(kljuc))) {
        if (!dovoljen(k)) continue;
        const v = t.filter((z) => kljuc(z) === k);
        const n = v.length, u = v.filter(uspeh).length;
        const n0 = t.length - n, u0 = skupajU - u;
        if (n < MIN_PRIMEROV || n0 < MIN_PRIMEROV) continue;
        if (delez(u, n) - delez(u0, n0) < MIN_RAZLIKA || zDvehDelezev(u, n, u0, n0) < Z_ODKRITJE) continue;
        const id = idVescine(vrsta, tip, k);
        if (znani.has(id)) continue;
        znani.add(id);
        izhod.push({
          id, vrsta, tip, ...(vrsta === "veriga" ? { veriga: k.split(">") } : { mozgani: k }), stanje: "preizkus",
          odkritje: { n, uspehov: u, nPrimerjava: n0, uspehovPrimerjava: u0 }, ustvarjena: o.zdaj,
        });
      }
    };
    preveri("veriga", vTipu.filter((z) => z.veriga.length > 0), (z) => zacetek(z.veriga), (k) => k.split(">").every((x) => o.register.has(x) && !o.zahtevaPotrditev.has(x)));
    preveri("mozgani", vTipu.filter((z) => z.mozgani !== "neznano"), (z) => z.mozgani, () => true);
  }
  return izhod;
}

/** Krak A/B naloge za kandidata: stabilen iz id naloge in vescine (polovica z, polovica brez), brez novega polja v stanju naloge. */
export function krakNaloge(naloga: string, vescina: string): "z" | "brez" {
  return (Number.parseInt(idVescine("veriga", naloga, vescina).slice(-1), 16) & 1) === 0 ? "z" : "brez";
}

export type OdlocitevAB = { odlocitev: "sprejmi" | "zavrzi" | "cakaj"; z: number; zUspehov: number; brez: number; brezUspehov: number; zStat: number };

/**
 * Merilo A/B z enim pogledom (v kodi; skupno nalogi 57 in kalibraciji 65): z = krak s spremembo, brez = krak brez nje.
 * Odlocitev sele, ko imata oba kraka N_AB; sprejem samo, ce je z boljsi za AB_RAZLIKA IN zStat >= Z_AB.
 */
export function odlociAB(zU: number, z: number, bU: number, b: number): OdlocitevAB {
  const zStat = zDvehDelezev(zU, z, bU, b);
  const r = { z, zUspehov: zU, brez: b, brezUspehov: bU, zStat };
  // kandidata ni mogoce preizkusiti (krak z ostaja prazen: npr. mozgani pod najmanjso mocjo) - ne sme za vedno zapreti A/B tipa
  if (z < N_AB && b >= N_AB_PRAZEN_Z) return { odlocitev: "zavrzi", ...r };
  if (z < N_AB || b < N_AB) return { odlocitev: "cakaj", ...r };
  return { odlocitev: delez(zU, z) - delez(bU, b) >= AB_RAZLIKA && zStat >= Z_AB ? "sprejmi" : "zavrzi", ...r };
}

/** Merilo sprejema (v kodi): na NOVIH nalogah z oznako kandidata; okuzene in zunanje ustavljene izpuscene. */
export function ocenaAB(zapisi: readonly ZapisIzkusnje[], id: string): OdlocitevAB {
  const t = zapisi.filter((z) => z.kandidat === id && stejeVAB(z));
  const zK = t.filter((z) => z.krak === "z"), bK = t.filter((z) => z.krak === "brez");
  return odlociAB(zK.filter(uspeh).length, zK.length, bK.filter(uspeh).length, bK.length);
}

/** Posodobi stanja kandidatov v preizkusu po A/B in doda nove kandidate (najvec NAJVEC_VESCIN aktivnih). */
export function posodobiVescine(
  vescine: readonly Vescina[],
  zapisi: readonly ZapisIzkusnje[],
  o: { register: ReadonlySet<string>; zahtevaPotrditev: ReadonlySet<string>; zdaj: number },
): Vescina[] {
  const nove = vescine.map((v) => {
    if (v.stanje !== "preizkus" || v.izklop) return v;
    const r = ocenaAB(zapisi, v.id);
    const ab = { z: r.z, zUspehov: r.zUspehov, brez: r.brez, brezUspehov: r.brezUspehov };
    if (r.odlocitev === "cakaj") return { ...v, ab };
    return { ...v, ab, stanje: r.odlocitev === "sprejmi" ? ("sprejeta" as const) : ("zavrnjena" as const), odlocena: o.zdaj };
  });
  const aktivnih = nove.filter((v) => v.stanje === "preizkus" || v.stanje === "sprejeta").length;
  // NALOGA-65 (slepi pregled 65 #6): po kalibraciji se vsebina vescine lahko razlikuje od id; znana je tudi trenutna vsebina
  const znane = [...nove, ...nove.filter((v) => v.vrsta === "veriga" && v.veriga?.length).map((v) => ({ id: idVescine("veriga", v.tip, v.veriga!.join(">")) }))];
  // splosni kandidati pred verigami: sicer bi prosto mesto vedno zasedla nova veriga in splosna lekcija ne bi nastala
  return [...nove, ...[...kandidatiSplosnih(nove, znane, o.zdaj), ...najdiKandidate(zapisi, znane, o)].slice(0, Math.max(0, NAJVEC_VESCIN - aktivnih))];
}

/**
 * Splosne lekcije (Harness², google-research/harness2 Apache-2.0: locene lekcije o nacinu dela za vse naloge od lekcij za eno vrsto;
 * samo zamisel). Opozorilo iz zaprtega kataloga, ki je v vsaj MIN_TIPOV_SPLOSNE vrstah nalog sprejeto z A/B (abRazlicice) na vklopljeni
 * vescini, postane kandidat vrste »opozorilo« za tip TIP_SPLOSNO: vedno v stanju preizkus (A/B na novih nalogah vseh vrst), nikoli
 * neposredno sprejet; brez besedila mimo kataloga; znan id (tudi nagrobnik) ne nastane znova.
 */
export function kandidatiSplosnih(vescine: readonly Vescina[], obstojece: readonly Pick<Vescina, "id">[], zdaj: number): Vescina[] {
  const znani = new Set([...obstojece, ...vescine].map((v) => v.id));
  const poKodi = new Map<KodaOpozorila, Vescina[]>();
  for (const v of vescine) {
    // samo verige, katerih sprejeta razlicica je opozorilo (A/B skrajsanja ne meri opozorila)
    if (v.vrsta !== "veriga" || v.stanje !== "sprejeta" || v.izklop || v.tip === TIP_SPLOSNO || !jeKodaOpozorila(v.opozorilo) || !v.abRazlicice || v.zakaj?.sprememba !== "opozorilo") continue;
    poKodi.set(v.opozorilo, [...(poKodi.get(v.opozorilo) ?? []), v]);
  }
  const izhod: Vescina[] = [];
  for (const [koda, vs] of poKodi) {
    if (new Set(vs.map((v) => v.tip)).size < MIN_TIPOV_SPLOSNE) continue;
    const id = idVescine("opozorilo", TIP_SPLOSNO, koda);
    if (znani.has(id)) continue;
    const vsota = (f: (a: ABRazlicice) => number) => vs.reduce((n, v) => n + f(v.abRazlicice!), 0);
    izhod.push({
      id, vrsta: "opozorilo", tip: TIP_SPLOSNO, opozorilo: koda, stanje: "preizkus", ustvarjena: zdaj,
      odkritje: { n: vsota((a) => a.nova), uspehov: vsota((a) => a.novaUspehov), nPrimerjava: vsota((a) => a.stara), uspehovPrimerjava: vsota((a) => a.staraUspehov) },
    });
  }
  return izhod;
}

const odstotek = (u: number, n: number) => `${Math.round(delez(u, n) * 100)} %`;

/**
 * Besedilo vescine za kontekst modela: stalna predloga, samo imena orodij, ki so ZDAJ v registru (datoteka je lahko podtaknjena),
 * in stevila. Vescina mozganov ne gre v kontekst (vpliva samo na vrstni red mozganov). null = ni kaj povedati.
 */
export function besediloVescine(v: Vescina, register: ReadonlySet<string>, zahtevaPotrditev: ReadonlySet<string>): string | null {
  // splosna lekcija: samo stavek iz kataloga (preoblikovan za vse vrste) in varovalo; podtaknjena koda ali drug tip = nic
  if (v.vrsta === "opozorilo") return v.tip === TIP_SPLOSNO && jeKodaOpozorila(v.opozorilo) ? `${OPOZORILA[v.opozorilo].replace("Pri tej vrsti nalog", "Pri vec vrstah nalog")} ${VAROVALO_BESEDILA}` : null;
  // slepi pregled 57 #3: tudi ob uporabi samo bralna orodja iz registra (podtaknjena »sprejeta« veriga z orodjem s potrditvijo ne gre v kontekst)
  if (v.vrsta !== "veriga" || !v.veriga?.length || !v.veriga.every((x) => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(x) && register.has(x) && !zahtevaPotrditev.has(x))) return null;
  const [prvo, ...ostala] = v.veriga;
  // NALOGA-65 (slepi pregled 65 #7): stevila pripadajo vsebini - razlicica > 1 nosi svoja stevila A/B ali pa nobenih
  const r = v.abRazlicice;
  // slepi pregled 65 krog 2 #1: med poskusom razlicice brez stevil v OBEH krakih (kraka se razlikujeta samo v spremembi)
  const d = v.poskus ? "" : r ? `${odstotek(r.novaUspehov, r.nova)} (n=${r.nova}) proti ${odstotek(r.staraUspehov, r.stara)} (n=${r.stara})` : (v.razlicica ?? 1) > 1 ? "" : v.ab && v.stanje === "sprejeta" ? `${odstotek(v.ab.zUspehov, v.ab.z)} (n=${v.ab.z}) proti ${odstotek(v.ab.brezUspehov, v.ab.brez)} (n=${v.ab.brez})` : `${odstotek(v.odkritje.uspehov, v.odkritje.n)} (n=${v.odkritje.n}) proti ${odstotek(v.odkritje.uspehovPrimerjava, v.odkritje.nPrimerjava)} (n=${v.odkritje.nPrimerjava})`;
  // NALOGA-65: opozorilo samo iz zaprtega kataloga (podtaknjena koda v datoteki = brez opozorila); varovalo je vedno zadnji stavek
  const op = jeKodaOpozorila(v.opozorilo) ? ` ${OPOZORILA[v.opozorilo]}` : "";
  return `Iz preteklih nalog te vrste se je obneslo: najprej orodje ${prvo}${ostala.length ? `, nato ${ostala.join(", nato ")}` : ""}.${d ? ` Uspesnost ${d}.` : ""}${op} ${VAROVALO_BESEDILA}`;
}
