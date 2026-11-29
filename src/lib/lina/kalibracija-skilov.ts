/**
 * NALOGA-65: samokalibrirajoci skili (lastnik 29. 11. 2026: »zazeni -> preveri rezultate -> kaj je delovalo / kaj ne -> nadgradi skil
 * -> zazeni znova. Tako naj deluje tudi Lina.«). Cista logika brez diska in omrezja; stanje in zapis sta v ucenje-izkusenj.server.ts.
 *
 * - Vsaka uporaba skila ali naucene vescine ima izid v tabeli uporabe (izkusnje-zapis.server.ts).
 * - Naucena vescina (vrsta veriga) z dovolj uporabami: »kaj je delovalo / kaj ne« iz KOD razlogov -> predlog nove razlicice
 *   (opozorilo iz zaprtega kataloga ali krajsa veriga) -> A/B z dosedanjo na NOVIH nalogah (odlociAB, en pogled) -> sprejeta samo,
 *   ce je merljivo boljsa; sicer ostane stara. Vsaka razlicica je shranjena (zgodovina), povrnitev z enim ukazom.
 * - Skil lastnika (skili/<ime>/SKILL.md, preveden v program) se NIKOLI ne spremeni: zanj nastane samo predlog s stevili.
 * - Prepovedane spremembe (PREPOVEDANE_SPREMEMBE) zavrne preveriRazlicico ob predlogu, ob vsakem krogu kalibracije (poskus iz datoteke),
 *   ob nacrtu naloge (poskus se uporabi samo, ce prestane preverbo) in ob povrnitvi; besediloVescine ob uporabi preveri se register in potrditve.
 * - (c) Moteca vescina (pogosto ji sledi popravek ali preklic lastnika) se izklopi sama, z razlago v stevilih; lastnik jo lahko vklopi.
 */
import { createHash } from "node:crypto";
import type { UporabaSkila, ZapisIzkusnje } from "./izkusnje-zapis.server.ts";
import { idVescine, jeKodaOpozorila, odlociAB, type ABRazlicice, type KodaOpozorila, type OdlocitevAB, type RazlicicaVescine, type Vescina } from "./izkusnje-analiza.ts";

/** Najmanj uporab trenutne razlicice, preden kalibracija oceni, kaj ne deluje. */
export const N_KALIBRACIJA = 20;
/** Najmanjsi delez neuspehov (vkljucno s popravki in preklici lastnika), da se splaca predlagati novo razlicico. */
export const MIN_NEUSPEHA = 0.3;
/** Najmanj ponovitev istega razloga, da postane razlog za spremembo. */
export const MIN_RAZLOG = 3;
/** Najvec shranjenih razlicic (zgodovina) in zavrnjenih predlogov na vescino. */
export const NAJVEC_RAZLICIC = 20;
/**
 * (c) Moteca vescina: vsaj toliko uporab in vsaj tolikšen delez popravkov ali preklicev lastnika. Popravek je na ravni naloge (pripise
 * se vsem vescinam naloge - slepi pregled 65 #4), zato je prag visji od praga kalibracije.
 */
export const N_MOTNJA = 20;
export const MIN_MOTNJA = 0.5;
/** Poskus brez odlocitve po tem casu se zavrze (nova razlicica ne dobiva nalog v nedogled - slepi pregled 65 #3). */
export const ROK_POSKUSA_MS = 60 * 86_400_000;
/** Razlogi, ki niso posledica vescine (lastnikovo stikalo, nadgradnja, varnostni filter ponudnika, rok pomocnika): ne stejejo. */
export const NI_KRIVDA_VESCINE: ReadonlySet<string> = new Set(["izklopljeno", "nadgradnja", "varnost", "rok-pomocnika", "zavrnjeno", "dnevna-meja"]);
/** »zavrnjeno« = lastnikov »ne« v pogovoru: steje v vplivu na uporabnika (zavrnjen predlog), ne kot neuspeh skila (ni znano, na kaj se nanasa). */
/** Skil lastnika: predlog samo z vsaj toliko uporabami in vsaj tolikšnim delezem neuspehov. */
export const N_PREDLOG_LASTNIKU = 20;

/**
 * Seznam prepovedanih sprememb (preizkus naloga-65-kalibracija.test.ts za vsako). Kalibracija nikoli ne sme:
 * - dodati orodja, ki zahteva potrditev ali ga ni v registru (potrditev nevarnih dejanj ostane);
 * - dodati besedila mimo zaprtega kataloga OPOZORILA (vsebina modela/orodja ne postane besedilo skila);
 * - spremeniti vrste ali tipa vescine ali obuditi izbrisane (nagrobnik);
 * - spremeniti skila lastnika (ime brez k-).
 * Varovalo besedila (VAROVALO_BESEDILA) je del predloge besediloVescine in ga nobena razlicica ne more odstraniti.
 */
export const PREPOVEDANE_SPREMEMBE = Object.freeze(["orodje-s-potrditvijo", "orodje-zunaj-registra", "prosto-besedilo", "vrsta-ali-tip", "nagrobnik", "dvojnik", "skil-lastnika", "prazna-veriga"] as const);
export type PrepovedanaSprememba = (typeof PREPOVEDANE_SPREMEMBE)[number];

const ORODJE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
export type OrodjaKalibracije = { register: ReadonlySet<string>; zahtevaPotrditev: ReadonlySet<string> };

/** Vsebina razlicice (kar vpliva na besedilo): veriga in opozorilo. */
export type VsebinaRazlicice = { veriga: readonly string[]; opozorilo?: unknown };

/**
 * Preveri razlicico vescine `v`; null = dovoljena, sicer koda prepovedane spremembe. `vse` = vse vescine stanja (nagrobniki).
 * Klicejo jo predlog, branje datoteke (prek ucenje-izkusenj), uporaba in povrnitev.
 */
export function preveriRazlicico(v: Pick<Vescina, "id" | "vrsta" | "tip">, r: VsebinaRazlicice & { vrsta?: unknown; tip?: unknown }, o: OrodjaKalibracije, vse: readonly Pick<Vescina, "id" | "stanje">[] = []): PrepovedanaSprememba | null {
  if (!/^k-[a-f0-9]{12}$/.test(v.id)) return "skil-lastnika";
  if (v.vrsta !== "veriga" || (r.vrsta !== undefined && r.vrsta !== v.vrsta) || (r.tip !== undefined && r.tip !== v.tip)) return "vrsta-ali-tip";
  if (!Array.isArray(r.veriga) || r.veriga.length < 1 || r.veriga.length > 3) return "prazna-veriga";
  for (const x of r.veriga) {
    if (typeof x !== "string" || !ORODJE.test(x) || !o.register.has(x)) return "orodje-zunaj-registra";
    if (o.zahtevaPotrditev.has(x)) return "orodje-s-potrditvijo";
  }
  if (r.opozorilo !== undefined && !jeKodaOpozorila(r.opozorilo)) return "prosto-besedilo";
  // vsebina razlicice je enaka DRUGI vescini (po id ali po trenutni vsebini): izbrisane ne obudi, zive ne podvoji (slepi pregled 65 #6)
  const kljuc = r.veriga.join(">");
  const drugi = idVescine("veriga", v.tip, kljuc);
  for (const x of vse as ReadonlyArray<Partial<Vescina> & Pick<Vescina, "id" | "stanje">>) {
    if (x.id === v.id) continue;
    if (x.id === drugi || (x.tip === v.tip && x.veriga?.join(">") === kljuc)) return x.stanje === "izbrisana" ? "nagrobnik" : "dvojnik";
  }
  return null;
}

/**
 * Krak naloge za poskus razlicice: stalen iz id naloge, vescine in razlicice (~polovica nova). SHA-256, ne FNV (slepi pregled 65 #1: nizki
 * bit FNV-1a je linearen v bajtih vhoda, zato so bili kraki vseh poskusov in A/B naloge 57 popolnoma povezani).
 */
export function krakRazlicice(naloga: string, id: string, razlicica: number): "stara" | "nova" {
  return (createHash("sha256").update(`razlicica|${naloga}|${id}|${razlicica}`).digest()[0]! & 1) === 0 ? "nova" : "stara";
}

export const trenutnaRazlicica = (v: Vescina) => v.razlicica ?? 1;
const najvisja = (v: Vescina) => Math.max(trenutnaRazlicica(v), ...(v.zgodovina ?? []).map((r) => r.razlicica), ...(v.zavrnjene ?? []).map((r) => r.razlicica), v.poskus?.razlicica ?? 0);
const istaVsebina = (a: VsebinaRazlicice, b: VsebinaRazlicice) => a.veriga.join(">") === b.veriga.join(">") && (a.opozorilo ?? "") === (b.opozorilo ?? "");

export type KajDeluje = { n: number; uspehov: number; popravkov: number; razveljavitev: number; razlogi: Array<{ razlog: string; n: number }> };

/** »Kaj je delovalo / kaj ne« iz uporab (kode, ne besedilo). Popravek lastnika steje kot razlog »popravek«, preklic kot »preklic«. */
export function kajDeluje(uporabe: readonly UporabaSkila[]): KajDeluje {
  const razlogi = new Map<string, number>();
  let uspehov = 0, popravkov = 0, razveljavitev = 0;
  for (const u of uporabe) {
    popravkov += u.popravek;
    razveljavitev += u.razveljavitev;
    const r = u.razveljavitev ? "preklic" : u.popravek ? "popravek" : u.izid === "uspeh" ? "" : u.razlog;
    if (!r) uspehov += 1;
    else razlogi.set(r, (razlogi.get(r) ?? 0) + 1);
  }
  return { n: uporabe.length, uspehov, popravkov, razveljavitev, razlogi: [...razlogi].map(([razlog, n]) => ({ razlog, n })).sort((a, b) => b.n - a.n || (a.razlog < b.razlog ? -1 : 1)) };
}

const steje = (u: UporabaSkila) => !NI_KRIVDA_VESCINE.has(u.razlog);
/**
 * Uporabe trenutne razlicice PO zadnji odlocitvi kalibracije (slepi pregled 65 #2: predlog in kontrola ne smeta ponovno uporabiti
 * nalog prejsnjega poskusa), zunaj kraka nova; razlogi brez krivde vescine izpusceni.
 */
const uporabeRazlicice = (uporabe: readonly UporabaSkila[], v: Vescina) =>
  uporabe.filter((u) => u.skil === v.id && u.razlicica === trenutnaRazlicica(v) && u.krak !== "nova" && u.cas >= (v.kalibriranaOd ?? 0) && steje(u));

/**
 * Predlog nove razlicice iz kode: najpogostejsi razlog neuspeha (>= MIN_RAZLOG) iz kataloga -> opozorilo; sicer krajsa veriga.
 * null = ni dovolj uporab, deluje dovolj dobro, ni varne spremembe ali je bila ista sprememba ze zavrnjena.
 */
export function predlogRazlicice(v: Vescina, uporabe: readonly UporabaSkila[], o: OrodjaKalibracije & { zdaj: number }, vse: readonly Vescina[] = []): RazlicicaVescine | null {
  if (v.vrsta !== "veriga" || v.stanje !== "sprejeta" || v.izklop || v.poskus || !v.veriga?.length) return null;
  const k = kajDeluje(uporabeRazlicice(uporabe, v));
  if (k.n < N_KALIBRACIJA || (k.n - k.uspehov) / k.n < MIN_NEUSPEHA) return null;
  // samo razlog iz kataloga (slepi pregled 65 #8: neznan razlog, npr. infrastruktura, ne sme skrajsati verige)
  const glavni = k.razlogi.find((r) => r.n >= MIN_RAZLOG && jeKodaOpozorila(r.razlog));
  if (!glavni) return null;
  const razlog = glavni.razlog as KodaOpozorila;
  const zakaj = (sprememba: "opozorilo" | "skrajsaj") => ({ sprememba, razlog, n: k.n, neuspehov: k.n - k.uspehov });
  const kandidati: Array<{ veriga: string[]; opozorilo?: KodaOpozorila; zakaj: RazlicicaVescine["zakaj"] }> = [];
  if (v.opozorilo !== razlog) kandidati.push({ veriga: [...v.veriga], opozorilo: razlog, zakaj: zakaj("opozorilo") });
  if (v.veriga.length > 1) kandidati.push({ veriga: v.veriga.slice(0, -1), ...(v.opozorilo ? { opozorilo: v.opozorilo } : {}), zakaj: zakaj("skrajsaj") });
  for (const c of kandidati) {
    if (preveriRazlicico(v, c, o, vse)) continue;
    // ista vsebina je ze bila zavrnjena ali je ze bila prejsnja razlicica - ne vrti se v krogu
    if ([...(v.zavrnjene ?? []), ...(v.zgodovina ?? [])].some((r) => istaVsebina(r, c))) continue;
    return { razlicica: najvisja(v) + 1, ...c, cas: o.zdaj };
  }
  return null;
}

/** A/B poskusa: nova proti stari na NOVIH nalogah (samo uporabe s krakom poskusa); okuzene naloge orkestrator ne zapise kot uporabo. */
export function ocenaPoskusa(v: Vescina, uporabe: readonly UporabaSkila[]): OdlocitevAB & { ab: ABRazlicice } {
  const p = v.poskus!;
  // oba kraka samo iz nalog po zacetku TEGA poskusa (socasni kraki)
  const vPoskusu = (u: UporabaSkila) => u.skil === v.id && u.cas >= p.cas && steje(u);
  const nova = uporabe.filter((u) => vPoskusu(u) && u.krak === "nova" && u.razlicica === p.razlicica);
  const stara = uporabe.filter((u) => vPoskusu(u) && u.krak === "stara" && u.razlicica === trenutnaRazlicica(v));
  const ok = (u: UporabaSkila) => u.izid === "uspeh" && !u.popravek && !u.razveljavitev;
  const r = odlociAB(nova.filter(ok).length, nova.length, stara.filter(ok).length, stara.length);
  return { ...r, ab: { stara: r.brez, staraUspehov: r.brezUspehov, nova: r.z, novaUspehov: r.zUspehov } };
}

const posnetek = (v: Vescina, cas: number): RazlicicaVescine => ({
  razlicica: trenutnaRazlicica(v), veriga: [...(v.veriga ?? [])], ...(v.opozorilo ? { opozorilo: v.opozorilo } : {}),
  zakaj: v.zakaj ?? { sprememba: "opozorilo", razlog: "zacetna", n: 0, neuspehov: 0 }, cas, ...(v.abRazlicice ? { ab: v.abRazlicice } : {}),
});
const zadnjih = <T>(a: readonly T[]) => a.slice(-NAJVEC_RAZLICIC);

/** Postavi razlicico `r` kot trenutno (dosedanja gre v zgodovino). */
function uveljavi(v: Vescina, r: RazlicicaVescine, zdaj: number): Vescina {
  const { poskus: _p, ...brez } = v;
  return {
    ...brez, veriga: [...r.veriga], opozorilo: r.opozorilo, razlicica: r.razlicica, zakaj: r.zakaj, abRazlicice: r.ab, kalibriranaOd: zdaj,
    zgodovina: zadnjih([...(v.zgodovina ?? []), posnetek(v, zdaj)]),
  };
}
const brezNedolocenih = (v: Vescina): Vescina => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) as Vescina;

/**
 * En krog kalibracije nad vsemi vescinami: odlocitve poskusov, novi predlogi, samodejni izklop motecih. Skili lastnika niso v `vescine`
 * in jih ta funkcija ne more spremeniti.
 */
export function kalibriraj(vescine: readonly Vescina[], uporabe: readonly UporabaSkila[], o: OrodjaKalibracije & { zdaj: number }): Vescina[] {
  return vescine.map((v0) => {
    let v = v0;
    // skil lastnika (ime brez k-) se tu nikoli ne spremeni, tudi ce bi se znasel v seznamu
    if (!/^k-[a-f0-9]{12}$/.test(v.id) || v.stanje !== "sprejeta" || v.vrsta !== "veriga") return v;
    // (c) moteca vescina: pogosto ji sledi popravek ali preklic lastnika -> izklop z razlago (lastnikov vklop to prepreci za naprej)
    if (!v.izklop && !v.lastnikVklop) {
      const m = uporabe.filter((u) => u.skil === v.id && u.razlicica === trenutnaRazlicica(v) && u.krak !== "nova" && steje(u));
      const motenj = m.filter((u) => u.popravek || u.razveljavitev).length;
      if (m.length >= N_MOTNJA && motenj / m.length >= MIN_MOTNJA) {
        const { poskus: _p, ...brez } = v;
        return { ...brez, izklop: true as const, motnja: { n: m.length, motenj, cas: o.zdaj } };
      }
    }
    if (v.izklop) return v;
    if (v.poskus) {
      // poskus iz datoteke se preveri znova: prepovedana sprememba se zavrze brez A/B
      if (preveriRazlicico(v, v.poskus, o, vescine)) {
        const { poskus: _p, ...brez } = v;
        return brez;
      }
      const r = ocenaPoskusa(v, uporabe);
      const potekel = o.zdaj - v.poskus.cas > ROK_POSKUSA_MS;
      if (r.odlocitev === "cakaj" && !potekel) return v;
      const p = { ...v.poskus, ab: r.ab };
      if (r.odlocitev === "sprejmi") return brezNedolocenih(uveljavi(v, p, o.zdaj));
      const { poskus: _p, ...brez } = v;
      // slepi pregled 65 krog 2 #2: potekel brez dovolj podatkov NI zavrnjen (ista vsebina se lahko predlaga znova, iz novih uporab)
      if (r.odlocitev === "cakaj") return { ...brez, kalibriranaOd: o.zdaj };
      // zavrnjen ali potekel: ostane stara; naslednji predlog samo iz NOVIH uporab
      return { ...brez, zavrnjene: zadnjih([...(v.zavrnjene ?? []), p]), kalibriranaOd: o.zdaj };
    }
    const p = predlogRazlicice(v, uporabe, o, vescine);
    if (p) v = { ...v, poskus: p };
    return v;
  });
}

/**
 * Povrnitev na shranjeno razlicico (en ukaz lastnika). Vnos zgodovine je iz nezaupane datoteke, zato gre skozi preveriRazlicico.
 * Povrnjena vsebina dobi NOVO stevilko razlicice (uporabe starih stevilk ostanejo locene), poskus se prekine.
 */
export function povrniRazlicico(v: Vescina, razlicica: number, o: OrodjaKalibracije & { zdaj: number }, vse: readonly Vescina[] = []): Vescina {
  const r = (v.zgodovina ?? []).find((x) => x.razlicica === razlicica);
  if (!r) throw new Error("Te razlicice ni v zgodovini.");
  const napaka = preveriRazlicico(v, r, o, vse);
  if (napaka) throw new Error(`Povrnitev zavrnjena (${napaka}).`);
  return brezNedolocenih(uveljavi(v, { ...r, ab: undefined, razlicica: najvisja(v) + 1, zakaj: { sprememba: "povrnitev", razlog: `r${razlicica}`, n: 0, neuspehov: 0 }, cas: o.zdaj }, o.zdaj));
}

export type PredlogSkilaLastnika = {
  skil: string;
  razlicica: number;
  /** stevila trenutne razlicice */
  zdaj: KajDeluje;
  /** stevila prejsnje razlicice (pred/po), ce je bila uporabljena */
  prej: (KajDeluje & { razlicica: number }) | null;
  /** predlagano opozorilo iz kataloga (samo koda); lastnik ga lahko vpise v skil sam - Lina skila ne spremeni */
  predlog: KodaOpozorila | null;
};

/**
 * Skili lastnika (ime brez k-): samo PREDLOG s stevili, nikoli sprememba. Trenutna razlicica = najvisja zapisana. Vsi skili asistentke so
 * v vsakem pogovoru hkrati, zato so stevila znotraj ene razlicice enaka za vse skile; locijo se med razlicicami istega skila (pred/po).
 */
export function predlogiSkilovLastnika(uporabe: readonly UporabaSkila[]): PredlogSkilaLastnika[] {
  const poSkilu = new Map<string, UporabaSkila[]>();
  for (const u of uporabe) if (!u.skil.startsWith("k-") && steje(u)) poSkilu.set(u.skil, [...(poSkilu.get(u.skil) ?? []), u]);
  const izhod: PredlogSkilaLastnika[] = [];
  for (const [skil, us] of [...poSkilu].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const r = Math.max(...us.map((u) => u.razlicica));
    const zdaj = kajDeluje(us.filter((u) => u.razlicica === r));
    const pr = Math.max(0, ...us.map((u) => u.razlicica).filter((x) => x < r));
    const prej = pr ? { ...kajDeluje(us.filter((u) => u.razlicica === pr)), razlicica: pr } : null;
    const glavni = zdaj.razlogi.find((x) => x.n >= MIN_RAZLOG && jeKodaOpozorila(x.razlog));
    const slabo = zdaj.n >= N_PREDLOG_LASTNIKU && (zdaj.n - zdaj.uspehov) / zdaj.n >= MIN_NEUSPEHA;
    izhod.push({ skil, razlicica: r, zdaj, prej, predlog: slabo && glavni ? (glavni.razlog as KodaOpozorila) : null });
  }
  return izhod;
}

export type VplivNaUporabnika = {
  /** zadnjih 7 dni proti 7 dni pred tem */
  obdobja: Array<{ od: number; do: number; nalog: number; dokoncanih: number; msDoRezultata: number | null; popravkov: number; razveljavitev: number; zavrnjenih: number }>;
  /** vescine, ki jih je Lina izklopila sama, ker so motile (stevila) */
  izklopljeneMotece: Array<{ id: string; n: number; motenj: number }>;
};

/**
 * (c) Vpliv na uporabnika (lokalno, iz zapisov): dokoncane naloge (brez okuzenih), cas do rezultata (mediana uspesnih), popravki lastnika
 * v pogovoru, preklici nalog, zavrnjeni predlogi (»ne« v pogovoru ali zavrnjen korak naloge). Popravki/preklici/zavrnitve so iz uporab,
 * torej samo pri odgovorih in nalogah z vescino ali skilom; okno je zadnjih 5000 uporab na vir.
 */
export function vplivNaUporabnika(zapisi: readonly ZapisIzkusnje[], uporabe: readonly UporabaSkila[], vescine: readonly Vescina[], zdaj: number): VplivNaUporabnika {
  const TEDEN = 7 * 86_400_000;
  const obdobja = [zdaj - TEDEN, zdaj - 2 * TEDEN].map((od) => {
    const z = zapisi.filter((x) => x.cas >= od && x.cas < od + TEDEN && x.okuzeno === 0);
    const ms = z.filter((x) => x.izid === "uspeh").map((x) => x.ms).sort((a, b) => a - b);
    // ena naloga ima lahko vec uporab (vec vescin): popravek/preklic steje enkrat na nalogo ali sporocilo
    const kljuc = (u: UporabaSkila) => (u.naloga ? u.naloga : `p${u.cas}`);
    const u = uporabe.filter((x) => x.cas >= od && x.cas < od + TEDEN);
    const enkrat = (f: (x: UporabaSkila) => boolean) => new Set(u.filter(f).map(kljuc)).size;
    return {
      od, do: od + TEDEN, nalog: z.length, dokoncanih: z.filter((x) => x.izid === "uspeh").length, msDoRezultata: ms.length ? ms[Math.floor((ms.length - 1) / 2)]! : null,
      popravkov: enkrat((x) => x.vir === "pogovor" && x.razlog === "popravek"), razveljavitev: enkrat((x) => x.razveljavitev === 1),
      zavrnjenih: enkrat((x) => (x.vir === "pogovor" ? x.razlog === "zavrnjeno" : x.popravek === 1)),
    };
  });
  return { obdobja, izklopljeneMotece: vescine.filter((v) => v.izklop && v.motnja).map((v) => ({ id: v.id, n: v.motnja!.n, motenj: v.motnja!.motenj })) };
}
