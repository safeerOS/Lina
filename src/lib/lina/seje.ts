/**
 * Seje na strani Pogovor: vsak projekt in vsaka naloga orkestratorja brez projekta je ena seja z naslovom, stanjem in
 * največ eno odločitvijo, ki jo mora sprejeti lastnik. Čista logika nad stanjem, ki ga vmesnik že bere.
 */
import type { StanjeOrkestratorja } from "./orkestrator.server.ts";

type Naloga = StanjeOrkestratorja["naloge"][number];
type Projekt = StanjeOrkestratorja["projekti"][number];

export type StanjeSeje = "caka" | "dela" | "narejeno" | "ustavljeno";
export type OdlocitevSeje = "listina" | "odobritev" | "vprasanje" | "nadaljuj";
export type VrsticaSeje = { id: string; naslov: string; stanje: StanjeSeje; cas: string; odlocitev: OdlocitevSeje | null; /** Samo ziva seja: kaj Lina dela ali sprasuje ta hip in koliko casa ze dela. */ zdaj?: string; delaMs?: number };

/** Naloga, ki se je sama končala kot neuspela (»NI NAREJENO«), ni narejena, čeprav je njena faza »koncano«. */
export const nalogaNarejena = (n: { faza: string; razlog?: string | null }): boolean => n.faza === "koncano" && n.razlog !== "neuspeh";

/** Beseda za izid v dnevniku dela. */
export function izidDela(z: { faza: string; razlog: string | null }) {
  if (nalogaNarejena(z)) return "dnevnikNarejeno" as const;
  if (z.razlog === "preklic") return "dnevnikUstavljeno" as const;
  return ["koraki", "zetoni", "cas", "dnevna-meja"].includes(z.razlog ?? "") ? ("dnevnikMeja" as const) : ("dnevnikNiNarejeno" as const);
}

const KONCNE = ["koncano", "ustavljeno", "napaka"];
const RED: Record<StanjeSeje, number> = { caka: 0, dela: 1, narejeno: 2, ustavljeno: 2 };

/** Kaj mora lastnik odločiti v tej seji (ena stvar naenkrat; vrstni red = kar delo najbolj drži). */
export function odlocitevSeje(n: Naloga | null, p: Projekt | null): OdlocitevSeje | null {
  if (n?.nepreverjeno) return null;
  if (p?.faza === "cakam-listino" && p.listina) return "listina";
  if (n && !KONCNE.includes(n.faza)) {
    if (n.potrditev || n.odlozene.length > 0) return "odobritev";
    if (n.faza === "caka-lastnika" || n.primerCaka) return "vprasanje";
    return null;
  }
  if (p?.listina?.potrjeno && (p.zastal || (p.faza === "ni-narejeno" && p.razlog !== "listina"))) return "nadaljuj";
  return null;
}

function stanjeSeje(n: Naloga | null, p: Projekt | null, odlocitev: OdlocitevSeje | null): StanjeSeje {
  if (odlocitev) return "caka";
  if (n && !KONCNE.includes(n.faza) && !n.nepreverjeno) return "dela";
  if (n && nalogaNarejena(n) && !n.nepreverjeno && p?.faza !== "ni-narejeno") return "narejeno";
  return "ustavljeno";
}

/** Zadnja naloga projekta (po nadaljevanjih in popravkih jih ima več); seja projekta kaže to. */
function zadnjaNaloga(st: Pick<StanjeOrkestratorja, "naloge">, p: Projekt): Naloga | null {
  // nepreverjena naloga (zapis brez veljavnega podpisa) ne predstavlja projekta
  const njegove = st.naloge.filter((n) => !n.nepreverjeno && (n.projekt === p.id || n.id === p.naloga));
  return njegove.find((n) => n.id === p.naloga) ?? njegove.reduce<Naloga | null>((a, b) => (!a || b.posodobljeno > a.posodobljeno ? b : a), null);
}

/** Naloga in projekt izbrane seje: seja projekta ima ID projekta, seja naloge brez projekta ID naloge (ID naloge projekta vodi v sejo projekta). */
export function sejaPoId(st: Pick<StanjeOrkestratorja, "naloge" | "projekti">, id: string): { n: Naloga | null; p: Projekt | null } {
  const projekti = st.projekti ?? [];
  const naloga = st.naloge.find((x) => x.id === id) ?? null;
  // nepreverjen zapis naloge ne sme odpreti projekta, ki ga navaja
  const p = naloga?.nepreverjeno ? null : (projekti.find((x) => x.id === (naloga ? naloga.projekt : id)) ?? null);
  return { n: p ? zadnjaNaloga(st, p) : naloga, p };
}

/**
 * Ali lastnik v tej seji lahko napiše popravek ali dodelavo, s katero se končano ali ustavljeno delo nadaljuje:
 * "projekt" nadaljuje isti projekt z isto potrjeno listino, "naloga" začne novo nalogo z istim ciljem in popravkom.
 */
export function nadaljevanjeSeje(n: Naloga | null, p: Projekt | null): "projekt" | "naloga" | null {
  if (n?.nepreverjeno || (n && !KONCNE.includes(n.faza))) return null;
  // iste faze, kot jih sprejme nadaljujProjekt s popravkom
  if (p) return p.listina?.potrjeno && (["narejeno", "izvajam", "preverjam"].includes(p.faza) || (p.faza === "ni-narejeno" && p.razlog !== "listina")) ? "projekt" : null;
  // naloga projekta, ki ga ni več na seznamu, se ne nadaljuje kot samostojna naloga
  return n && !n.projekt ? "naloga" : null;
}

type Stavek = (orodje: string, predogled: string) => string | null;
const kratko = (b: string) => { const s = b.replace(/\s+/g, " ").trim(); return s.length > 160 ? `${s.slice(0, 159).trimEnd()}…` : s; };

/** Ena vrstica zive naloge: ob cakanju vprasanje v cloveskem jeziku, sicer zadnji dogodek. */
function zdajNaloge(n: Naloga | null, caka: boolean, stavek: Stavek): string {
  const p = n?.potrditev ? { orodje: n.cakanje?.orodje ?? "", predogled: n.potrditev.predogled } : n?.odlozene[0];
  return kratko((caka ? (p ? stavek(p.orodje, p.predogled) : n?.cakanje?.vprasanje) : n?.dogodki.at(-1)?.besedilo) ?? "");
}

/** casMs se zapise ob koncu koraka: med dolgim klicem modela ali orodja doda cas od zadnjega zapisa (konec klica modela nima dogodka). Naloga v vrsti nima zacetega koraka. */
function tekKoraka(n: Naloga, ura: number): number {
  const d = [...n.dogodki].reverse().find((x) => x.vrsta === "korak-zacet" || x.vrsta === "korak-koncan");
  if (d?.vrsta !== "korak-zacet" || (!d.klicId && !d.besedilo.startsWith("Klic modela"))) return 0;
  return Math.max(0, ura - Math.max(Date.parse(d.cas), Date.parse(n.posodobljeno) || 0) || 0);
}

/** Zivo delo orkestratorja za Linin dok in kartico »Lina dela«: `cilj` in `vrstica` sta od naloge, ki caka
 * lastnika (vrstica = vprasanje v cloveskem jeziku), sicer od najnovejse (vrstica = zadnji dogodek). */
export type DeloNalog = { caka: number; tece: number; cilj: string; vrstica: string; /** id edine zive naloge; pri vec nalogah null (dvoumno »Ustavi« se ne ponudi) */ ustavi: string | null };

export function deloNalog(st: Pick<StanjeOrkestratorja, "naloge" | "projekti"> | null | undefined, stavek: Stavek = () => null): DeloNalog | null {
  if (!st) return null;
  // »nadaljuj« (zastal projekt) ni zivo delo: v doku bi stal v nedogled, ostane v Nalogah
  const vrste = sejeIzStanja(st).filter((s) => s.stanje === "dela" || (s.stanje === "caka" && s.odlocitev !== "nadaljuj"));
  const prva = vrste[0];
  if (!prva) return null;
  const zive = st.naloge.filter((n) => !n.nepreverjeno && !KONCNE.includes(n.faza));
  const vrstica = zdajNaloge(sejaPoId(st, prva.id).n, prva.stanje === "caka", stavek);
  const caka = vrste.filter((s) => s.stanje === "caka").length;
  return { caka, tece: vrste.length - caka, cilj: kratko(prva.naslov), vrstica, ustavi: zive.length === 1 ? zive[0]!.id : null };
}

/**
 * C5: kam vodi »Odpri«: seja in id elementa, ki dobi fokus. Najprej vprasanje naloge; ce ga ni, caka pa zunanji agent (`vprasanj` > 0),
 * null (kartica njegovih vprasanj); sicer prva seja, ki caka odlocitev, nato prva, ki dela.
 */
export function sejaZaOdpri(st: Pick<StanjeOrkestratorja, "naloge" | "projekti">, vprasanj: number): { seja: string; fokus: string } | null {
  // vrstni red sejeIzStanja: caka, dela, ostalo
  const zive = sejeIzStanja(st).filter((s) => s.stanje === "caka" || s.stanje === "dela");
  const s = zive.find((x) => x.odlocitev === "odobritev" || x.odlocitev === "vprasanje") ?? (vprasanj > 0 ? undefined : zive[0]);
  if (!s) return null;
  const n = s.odlocitev === "odobritev" ? sejaPoId(st, s.id).n : null;
  return { seja: s.id, fokus: n ? `ork-odl-${n.id}` : s.stanje === "caka" ? "seja-caka" : "" };
}

/** Naslov seje projekta je lastnikov cilj brez pripisa o pripravljeni mapi. */
export const naslovProjekta = (p: Pick<Projekt, "cilj">) => p.cilj.split("\n\n[Pripravljena delovna mapa:")[0]!;

export function sejeIzStanja(st: Pick<StanjeOrkestratorja, "naloge" | "projekti"> | null | undefined, stavek: Stavek = () => null, ura = Date.now()): VrsticaSeje[] {
  if (!st) return [];
  const projekti = st.projekti ?? [];
  const zdaj = (n: Naloga | null, stanje: StanjeSeje, odlocitev: OdlocitevSeje | null) => {
    if (!n || n.nepreverjeno || KONCNE.includes(n.faza) || (stanje !== "dela" && stanje !== "caka")) return {};
    // listina projekta caka lastnika: dogodek naloge zanjo ni vprasanje
    if (odlocitev === "listina") return {};
    return { zdaj: zdajNaloge(n, stanje === "caka", stavek), ...(stanje === "dela" ? { delaMs: n.casMs + tekKoraka(n, ura) } : {}) };
  };
  // naloga brez projekta (ali s projektom, ki ga ni več na seznamu) je svoja seja
  const vrstice: VrsticaSeje[] = st.naloge.filter((n) => n.nepreverjeno || !projekti.some((p) => p.id === n.projekt)).map((n) => {
    const odlocitev = odlocitevSeje(n, null);
    const stanje = stanjeSeje(n, null, odlocitev);
    return { id: n.id, naslov: n.cilj, stanje, cas: n.posodobljeno, odlocitev, ...zdaj(n, stanje, odlocitev) };
  });
  // projekt je ena seja, tudi ko ima po nadaljevanjih in popravkih več nalog; končan projekt brez naloge ni seja
  for (const p of projekti) {
    const n = zadnjaNaloga(st, p);
    const odlocitev = odlocitevSeje(n, p);
    if (!n && !odlocitev) continue;
    const cas = n && n.posodobljeno > p.posodobljeno ? n.posodobljeno : p.posodobljeno;
    const stanje = stanjeSeje(n, p, odlocitev);
    vrstice.push({ id: p.id, naslov: naslovProjekta(p), stanje, cas, odlocitev, ...zdaj(n, stanje, odlocitev) });
  }
  return vrstice.sort((a, b) => RED[a.stanje] - RED[b.stanje] || b.cas.localeCompare(a.cas));
}
