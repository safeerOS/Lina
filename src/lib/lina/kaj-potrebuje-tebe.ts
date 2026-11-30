/**
 * NALOGA-90 (zamisel »Needs you« in »honest connector state« iz FounderOS, Bennettxai/FounderOS, MIT; koda NI prevzeta, napisana
 * na novo po vzorcih Line): cisti del kartice »Kaj potrebuje tebe« na Domovu in pregleda »Stanje povezav«.
 * - Vir, ki ga ni bilo mogoce prebrati, je »napaka«, nikoli 0 (iskreno ali nic).
 * - Streznik vrne samo stevila in case, nobenega besedila iz poste ali vprasanj (nezaupan podatek ne pride na Domov).
 * - Povezava je zelena (»deluje«) samo, ce obstaja ziv dokaz (registracija SIP, zadnja prijava Google); shranjen kljuc je
 *   »nastavljeno« (preverjen ob shranjevanju, ne zdaj), nikoli zelena.
 * Komentarji so brez sumnikov.
 */

export type VirPotrebe = "vprasanja" | "avtonomija" | "n8n" | "posta" | "poraba" | "preklop" | "povezave" | "klici";

/** Vrstni red na kartici: najprej, kar ustavi delo agentov, nato posta, poraba in povezave. */
export const RED_VIROV: readonly VirPotrebe[] = ["vprasanja", "avtonomija", "n8n", "posta", "poraba", "preklop", "povezave", "klici"];

export type IzidVira =
  | { vir: VirPotrebe; stevilo: number; najstarejse: string | null; stopnja?: "opozorilo" | "dosezena" }
  | { vir: VirPotrebe; napaka: true };

export type KajPotrebujeTebe = { vklop: boolean; viri: IzidVira[] };

/** Zaslon (id strani v meniju), kjer lastnik odloci; kartica ne podvaja gumbov za potrditev. */
export const STRAN_VIRA: Record<VirPotrebe, string> = {
  vprasanja: "racunalnik",
  avtonomija: "znanje",
  n8n: "racunalnik",
  posta: "pogovor",
  poraba: "poraba",
  // NALOGA-95: izlocen ponudnik (potekla prijava Google, neveljaven kljuc) - Nastavitve → Mozgani
  preklop: "nastavitve",
  povezave: "nastavitve",
  klici: "klic",
};

/** Sidro (id razdelka) za globoko povezavo v podokno (podokna.tsx bere #sidro); brez sidra = privzeto podokno strani. */
export const SIDRO_VIRA: Partial<Record<VirPotrebe, string>> = { avtonomija: "zn-avtonomija", preklop: "nast-mozgani", povezave: "nast-dodatki" };

/** Napaka seje (LinaAuthError, auth.server.ts:21): ni lastnika ali je seja potekla - kartice ni, to ni »ne morem prebrati«. */
export function jePrijavaObvezna(napaka: unknown): boolean {
  const m = napaka instanceof Error ? napaka.message : typeof napaka === "string" ? napaka : "";
  return m.includes("Prijava je obvezna.");
}

export const jeNapakaVira = (i: IzidVira): i is { vir: VirPotrebe; napaka: true } => "napaka" in i;

/** Vrstice za prikaz: samo viri z vsaj enim cakajocim ali z napako branja, v stalnem vrstnem redu. */
export function vrsticePotreb(viri: readonly IzidVira[]): IzidVira[] {
  const izbrani = viri.filter((v) => jeNapakaVira(v) || v.stevilo > 0);
  return [...izbrani].sort((a, b) => RED_VIROV.indexOf(a.vir) - RED_VIROV.indexOf(b.vir));
}

/** Skupno stevilo cakajocih (napake branja se ne stejejo kot 0 ali 1: prikazejo se loceno). */
export function skupajPotreb(viri: readonly IzidVira[]): number {
  return viri.reduce((s, v) => s + (jeNapakaVira(v) ? 0 : v.stevilo), 0);
}

/** Doda nepregledane klice (stanje »preverjeno« zivi samo v brskalniku, preverjeni-klici.ts). */
export function zKlici(viri: readonly IzidVira[], nepregledani: number): IzidVira[] {
  return [...viri.filter((v) => v.vir !== "klici"), { vir: "klici", stevilo: Math.max(0, Math.floor(nepregledani) || 0), najstarejse: null }];
}

// ------------------------------------------------------------------ Stanje povezav

export type StanjePovezave = "deluje" | "nastavljeno" | "ni_nastavljeno" | "napaka";
export type IdPovezave = "google" | "sip" | "twilio" | "brave" | "tinyfish" | "github" | "soniox" | "n8n";
export type Povezava = { id: IdPovezave; stanje: StanjePovezave };

export const RED_POVEZAV: readonly IdPovezave[] = ["google", "sip", "twilio", "n8n", "brave", "tinyfish", "github", "soniox"];

/** Google: zelena samo po zadnjem uspehu prijave; neznano z datoteko prijave = nastavljeno (se ni preverjeno). */
export function stanjeGoogla(zdravje: "neznano" | "deluje" | "manjka" | "potekla", imaDatoteko: boolean): StanjePovezave {
  if (zdravje === "deluje") return "deluje";
  if (zdravje === "potekla") return "napaka";
  if (zdravje === "manjka") return "ni_nastavljeno";
  return imaDatoteko ? "nastavljeno" : "ni_nastavljeno";
}

/** SIP: registriran = ziv dokaz; ponovno = zadnji poskus ni uspel; zaganjam = nastavljeno; izklopljen = ni nastavitev. */
export function stanjeSipa(stanje: "izklopljen" | "zaganjam" | "registriran" | "ponovno"): StanjePovezave {
  if (stanje === "registriran") return "deluje";
  if (stanje === "ponovno") return "napaka";
  if (stanje === "zaganjam") return "nastavljeno";
  return "ni_nastavljeno";
}

/** n8n brez omrezja: izklopljen ali brez kljuca = ni nastavljeno, sicer nastavljeno (zivo preverbo naredi zaslon n8n). */
export function stanjeN8nBrezOmrezja(vklopljeno: boolean, imaKljuc: boolean): StanjePovezave {
  return vklopljeno && imaKljuc ? "nastavljeno" : "ni_nastavljeno";
}

export const steviloNapakPovezav = (p: readonly Povezava[]): number => p.filter((x) => x.stanje === "napaka").length;
