/**
 * Seje na strani Pogovor: vsak projekt in vsaka naloga orkestratorja brez projekta je ena seja z naslovom, stanjem in
 * največ eno odločitvijo, ki jo mora sprejeti lastnik. Čista logika nad stanjem, ki ga vmesnik že bere.
 */
import type { StanjeOrkestratorja } from "./orkestrator.server.ts";

type Naloga = StanjeOrkestratorja["naloge"][number];
type Projekt = StanjeOrkestratorja["projekti"][number];

export type StanjeSeje = "caka" | "dela" | "narejeno" | "ustavljeno";
export type OdlocitevSeje = "listina" | "odobritev" | "vprasanje" | "nadaljuj";
export type VrsticaSeje = { id: string; naslov: string; stanje: StanjeSeje; cas: string; odlocitev: OdlocitevSeje | null };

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
  // naloga, ki se je sama končala kot neuspela, ni narejena
  if (n?.faza === "koncano" && n.razlog !== "neuspeh" && !n.nepreverjeno && p?.faza !== "ni-narejeno") return "narejeno";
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

/** Naslov seje projekta je lastnikov cilj brez pripisa o pripravljeni mapi. */
export const naslovProjekta = (p: Pick<Projekt, "cilj">) => p.cilj.split("\n\n[Pripravljena delovna mapa:")[0]!;

export function sejeIzStanja(st: Pick<StanjeOrkestratorja, "naloge" | "projekti"> | null | undefined): VrsticaSeje[] {
  if (!st) return [];
  const projekti = st.projekti ?? [];
  // naloga brez projekta (ali s projektom, ki ga ni več na seznamu) je svoja seja
  const vrstice: VrsticaSeje[] = st.naloge.filter((n) => n.nepreverjeno || !projekti.some((p) => p.id === n.projekt)).map((n) => {
    const odlocitev = odlocitevSeje(n, null);
    return { id: n.id, naslov: n.cilj, stanje: stanjeSeje(n, null, odlocitev), cas: n.posodobljeno, odlocitev };
  });
  // projekt je ena seja, tudi ko ima po nadaljevanjih in popravkih več nalog; končan projekt brez naloge ni seja
  for (const p of projekti) {
    const n = zadnjaNaloga(st, p);
    const odlocitev = odlocitevSeje(n, p);
    if (!n && !odlocitev) continue;
    const cas = n && n.posodobljeno > p.posodobljeno ? n.posodobljeno : p.posodobljeno;
    vrstice.push({ id: p.id, naslov: naslovProjekta(p), stanje: stanjeSeje(n, p, odlocitev), cas, odlocitev });
  }
  return vrstice.sort((a, b) => RED[a.stanje] - RED[b.stanje] || b.cas.localeCompare(a.cas));
}
