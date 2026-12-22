/**
 * Linin dok (lastnik 20. 12. 2026: »Naj bo dok zgoraj na sredi«): en element v glavi namesto traku »Lina dela«. Cista logika:
 * zanka na Lininem zaslonu + glas + stevilo postavk »Potrebuje vnos« -> nacin in seznam gumbov (izris: dok.tsx).
 * Zamisel treh majhnih oken (pika, vrstica, tabletka): Abhishek764/opensky, licenca MIT; koda je nasa. Komentarji brez sumnikov.
 */
import type { Beseda2 } from "./besedila.ts";
import type { DeloNalog } from "../../lib/lina/seje.ts";
import { stanjeZanke, type StanjeDela } from "./stanje-dela.ts";

export type NacinDoka = "pika" | "vrstica" | "potrditev" | "konec";
export type GumbDoka = "mikrofon" | "odloci" | "vnos" | "zaslon" | "dovoli" | "zavrni" | "nadaljuj" | "naredil_sem" | "ustavi" | "skrij" | "vec" | "odpri" | "ustavi_nalogo";
export type GlasDoka = "mirno" | "poslusam" | "prepisujem";
/** Stanje zanke, kot ga vrne streznik; `potek` in `trajanje` sta novi polji, zato se bereta obrambno. */
export type ZankaDoka = { faza: string; cilj?: string; opis?: string; izid?: string; zadnje?: string; potek?: unknown; trajanje?: unknown };

export const KORAKOV_V_DOKU = 5;

/**
 * Kaj je pod vrstico doka: razsiritev, sicer vidna napaka ukaza (na Domovu jo kaze kartica), sicer med potrditvijo stavek, da je treba
 * najprej dovoliti ali zavrniti (kjer je nadzor na isti strani, ga nosi ta: Domov kartica, Pogovor plosca).
 */
export function podDokom(v: { razsirjeno: boolean; kartica: boolean; napaka: boolean; nadzorDrugje: boolean; nacin: NacinDoka }): "razsiritev" | "napaka" | "namig" | null {
  if (v.razsirjeno) return "razsiritev";
  if (!v.kartica && v.napaka) return "napaka";
  return !v.nadzorDrugje && v.nacin === "potrditev" ? "namig" : null;
}
const TECE = new Set(["dela", "caka_potrditev", "caka_tebe", "polovica"]);
const KONEC = new Set(["koncano", "ustavljeno", "napaka"]);

export function stanjeDoka(v: { zanka: ZankaDoka | null; glas: GlasDoka; vnosov: number; koncanViden: boolean; nadzorDrugje?: boolean; vnosDrugje?: boolean; skrijDrugje?: boolean; naloge?: DeloNalog | null }): {
  nacin: NacinDoka;
  stanje: StanjeDela;
  vrstica: string;
  vrsticaKljuc: Beseda2 | null;
  gumbi: GumbDoka[];
  stevec: number;
  /** potrditev fokusa ne premakne sama (lastnik bi lahko s presledkom dovolil nekaj, cesar ni prebral); napove jo aria-live */
  samodejniFokus: false;
  /** potrditev pokaze vprasanje in potek sama (lastnik mora videti, kaj dovoljuje); zapre jo »Potek« ali Esc, ko je fokus v doku (drugje Esc ustavi delo) */
  odprtoPrivzeto: boolean;
  potek: string[];
  trajanje: TrajanjeDoka | null;
  /** prikazana je naloga orkestratorja, ki caka lastnika (napoved bralniku) */
  nalogaCaka: boolean;
} {
  const z = v.zanka;
  const faza = z?.faza ?? "miruje";
  const tece = TECE.has(faza);
  // C6: delo orkestratorja; zanka na zaslonu in glas imata prednost, koncana zanka pa ne skrije dela, ki tece ali caka
  const nalog = !tece && v.naloge && v.naloge.caka + v.naloge.tece > 0 ? v.naloge : null;
  const konec = KONEC.has(faza) && v.koncanViden && !nalog;
  const glas = !tece && !konec && v.glas !== "mirno";
  const nacin: NacinDoka = faza === "caka_potrditev" ? "potrditev" : tece || glas || nalog ? "vrstica" : konec ? "konec" : "pika";
  const stevec = Math.max(0, Math.floor(v.vnosov) || 0);
  const stanje: StanjeDela = tece || konec ? stanjeZanke(faza) : glas ? "izvaja" : nalog ? (nalog.caka > 0 ? "caka" : "izvaja") : stevec > 0 ? "caka" : "pripravljena";
  const gumbi: GumbDoka[] = ["mikrofon"];
  // med potrditvijo je vnos, ki ga Lina potrebuje, prav ta potrditev: stevec bi samo odrinil Dovoli / Zavrni
  // Domov ima stevilo v vrstici povzetka in kartici »Čaka tebe«: gumb v doku bi ga podvojil (in pri 901-1280 px dodal vrstico glave)
  if (stevec > 0 && faza !== "caka_potrditev" && !nalog?.caka && !v.vnosDrugje) gumbi.push("vnos");
  // Domov: gumba sta v kartici »Lina dela«
  if (nalog && !v.vnosDrugje) gumbi.push("odpri", ...(nalog.ustavi ? (["ustavi_nalogo"] as const) : []));
  // vrstica »Čaka vas · potrditev: naloga«: klik odpre mesto z besedilom in gumbi (Domov kartica, Pogovor plosca, drugje razsiritev doka)
  if (faza === "caka_potrditev") gumbi.push("odloci");
  if (!v.nadzorDrugje && (tece || konec)) {
    gumbi.push("zaslon");
    if (faza === "caka_potrditev") gumbi.push("dovoli", "zavrni");
    if (faza === "polovica") gumbi.push("nadaljuj");
    if (faza === "caka_tebe") gumbi.push("naredil_sem");
    gumbi.push(tece ? "ustavi" : "skrij", "vec");
  } else if (konec && !v.skrijDrugje) gumbi.push("skrij"); // Pogovor: plosca je druga instanca nadzora, njen »Skrij« doka ne umakne
  const potek = potekZanke(z?.potek);
  return {
    nacin,
    stanje,
    vrstica: tece ? z?.opis || z?.zadnje || z?.cilj || "" : konec ? z?.izid || "" : nalog && !glas ? nalog.cilj : "",
    vrsticaKljuc: glas ? (v.glas === "poslusam" ? "dokPoslusam" : "dokPrepisujem") : null,
    gumbi,
    stevec,
    samodejniFokus: false,
    odprtoPrivzeto: faza === "caka_potrditev" && gumbi.includes("vec"),
    potek,
    trajanje: trajanjeKoraka(z?.trajanje),
    nalogaCaka: Boolean(nalog?.caka) && !glas,
  };
}

/** Orodna vrstica z enim postankom Tab: puscici krozita, Home / End skoceta na rob; druga tipka = null. */
export function premikFokusa(tipka: string, zdaj: number, stevilo: number): number | null {
  if (stevilo <= 0) return null;
  if (tipka === "ArrowRight") return (zdaj + 1) % stevilo;
  if (tipka === "ArrowLeft") return (zdaj - 1 + stevilo) % stevilo;
  if (tipka === "Home") return 0;
  if (tipka === "End") return stevilo - 1;
  return null;
}

/**
 * Postanek Tab (in cilj Ctrl+.) se pomni po IMENU gumba, ne po indeksu (pregled delte 20. 12. 2026): ko se seznam spremeni, bi indeks
 * pokazal na drug gumb, ob prehodu v potrditev prav na »Dovoli enkrat«. Gumb, ki ga ni vec (ali je onemogocen), = mikrofon.
 */
export function postanekTab(zelen: GumbDoka, naVoljo: readonly GumbDoka[]): GumbDoka {
  return naVoljo.includes(zelen) ? zelen : "mikrofon";
}

/**
 * Fokus je bil v doku in je padel na body (gumb Dovoli / Zavrni / Skrij je izginil): vrne se na neskodljiv gumb »Potek«. Nikoli na gumb z
 * ukazom ali mikrofon (ponavljanje tipke bi ga sprozilo). null = v doku ni vec nicesar, fokus gre na vsebino strani.
 */
export function fokusPoIzgubi(naVoljo: readonly GumbDoka[]): GumbDoka | null {
  return naVoljo.includes("vec") ? "vec" : null;
}

/**
 * Dok po straneh. Nadzor zanke imata drugje Pogovor (plosca ali platno) in Domov (kartica »Lina dela«, skica lastnika 20. 12. 2026);
 * na Nalogah (»racunalnik«) je stolpec pogovora z drugim nadzorom skrit, zato ga mora imeti dok. `napoved`: dok napoveduje bralniku
 * zaslona, razen na Pogovoru, kjer to ze dela nadzor v plosci ALI v platnu (zavihek »Lina dela« je isti NadzorZanke z vidnim
 * role=status; pregled delte 3: prej sta ob odprtem platnu napovedovala oba). Kartica na Domovu zivega obmocja nima (izris istega
 * nadzora kot dok). `mikNaPogovor`: mikrofon snema samo ob vidnem pogovoru (Domov, Pogovor), drugje klik najprej odpre Pogovor.
 * `vnosDrugje`: stevilo »Potrebuje vnos« je na Domovu v vrstici povzetka, zato ga dok tam ne kaze kot gumb.
 * `skrijDrugje`: »Skrij« po koncu je na Domovu v kartici »Lina dela« (ista instanca nadzora); na Pogovoru ga mora imeti dok.
 */
export function dokNaStrani(stran: string): { nadzorDrugje: boolean; napoved: boolean; mikNaPogovor: boolean; vnosDrugje: boolean; skrijDrugje: boolean } {
  const domov = stran === "domov";
  return { nadzorDrugje: stran === "pogovor" || domov, napoved: stran !== "pogovor", mikNaPogovor: !domov && stran !== "pogovor", vnosDrugje: domov, skrijDrugje: domov };
}

/**
 * Zivo obmocje doka (pregled delte 3, 20. 12. 2026): cakajoca potrditev (»Lina čaka ...: vprasanje«) ali stanje mikrofona. Domov nima
 * drugega zivega obmocja za »poslusam« / »prepisujem« (znacka stanja je zunaj aria-live), zanka poslusanja pa mikrofon odpre sama.
 * Besedilo se zamenja samo ob spremembi stanja, zato se napove enkrat. null = nic (na Pogovoru napoveduje plosca).
 */
export function napovedDoka(v: { napoved: boolean; nacin: NacinDoka; vrstica: string; glas: GlasDoka; nalogaCaka?: boolean }): { kljuc: Beseda2; dodatek: string } | null {
  // vprasanje naloge orkestratorja napove dok na VSEH straneh (plosca Pogovora pozna samo zanko zaslona)
  if (v.nalogaCaka) return { kljuc: "dokCaka", dodatek: v.vrstica };
  if (!v.napoved) return null;
  if (v.nacin === "potrditev") return { kljuc: "dokCaka", dodatek: v.vrstica };
  return v.glas === "mirno" ? null : { kljuc: v.glas === "poslusam" ? "dokPoslusam" : "dokPrepisujem", dodatek: "" };
}

/** Gumb mikrofona v doku: med prepisovanjem prejsnjega posnetka klik ne naredi nicesar (klikMikrofonaDoka), zato je onemogocen in tako imenovan. */
export function mikrofonDoka(glas: GlasDoka): { ime: Beseda2; onemogocen: boolean } {
  if (glas === "prepisujem") return { ime: "dokPrepisujem", onemogocen: true };
  return { ime: glas === "poslusam" ? "dokMikIzklopi" : "dokMikVklopi", onemogocen: false };
}

/** Zivo obmocje nadzora (korak, konec) med potrditvijo molci: vprasanje napove dok (»Čaka: ...«), sicer bi se prebralo dvakrat. */
export function nadzorNapove(faza: string, tece: boolean, konec: boolean): boolean {
  return (tece && faza !== "caka_potrditev") || konec;
}

/** Ctrl+. (na macOS Cmd+.) skoci v dok; `/` in Ctrl+K ostaneta za ukazno polje. */
export function jeBliznjicaDoka(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return e.key === "." && (e.ctrlKey || e.metaKey) && !e.altKey;
}

/** Trajanje zadnjega koraka s streznika: { korak, branje, model, lastnik, priprava, izvedba } (ms). Odsotno, pokvarjeno ali se brez koraka = null; manjkajoca faza = 0. */
export type TrajanjeDoka = { korak: number; branje: number; model: number; priprava: number; izvedba: number };
export function trajanjeKoraka(t: unknown): TrajanjeDoka | null {
  if (!t || typeof t !== "object") return null;
  const { korak, branje, model, priprava, izvedba } = t as Record<string, unknown>;
  const st = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
  return st(korak) && korak > 0 && st(model) && st(izvedba) ? { korak, branje: st(branje) ? branje : 0, model, priprava: st(priprava) ? priprava : 0, izvedba } : null;
}

/** »korak {k} · branje {b} s · model {m} s · priprava {p} s · dejanje {d} s« (predloga iz besedil), sekunde na eno decimalko. */
export function trajanjeBesedilo(predloga: string, t: TrajanjeDoka): string {
  const s = (ms: number) => (ms / 1000).toFixed(1);
  return predloga.replace("{k}", String(t.korak)).replace("{b}", s(t.branje)).replace("{m}", s(t.model)).replace("{p}", s(t.priprava)).replace("{d}", s(t.izvedba));
}

/** Zadnjih KORAKOV_V_DOKU vrstic poteka; polje s streznika je lahko odsotno ali pokvarjeno. */
export function potekZanke(p: unknown): string[] {
  return Array.isArray(p) ? p.filter((k): k is string => typeof k === "string" && k.trim() !== "").slice(-KORAKOV_V_DOKU) : [];
}
