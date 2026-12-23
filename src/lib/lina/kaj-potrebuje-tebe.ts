/**
 * NALOGA-90 (zamisel »Needs you« in »honest connector state« iz FounderOS, Bennettxai/FounderOS, MIT; koda NI prevzeta, napisana
 * na novo po vzorcih Line): cisti del kartice »Kaj potrebuje tebe« na Domovu in pregleda »Stanje povezav«.
 * - Vir, ki ga ni bilo mogoce prebrati, je »napaka«, nikoli 0 (iskreno ali nic).
 * - Streznik vrne samo stevila in case, nobenega besedila iz poste ali vprasanj (nezaupan podatek ne pride na Domov).
 * - Povezava je zelena (»deluje«) samo, ce obstaja ziv dokaz (registracija SIP, zadnja prijava Google); shranjen kljuc je
 *   »nastavljeno« (preverjen ob shranjevanju, ne zdaj), nikoli zelena.
 * Komentarji so brez sumnikov.
 */

export type VirPotrebe = "tajnica" | "vprasanja" | "avtonomija" | "n8n" | "posta" | "poraba" | "preklop" | "povezave" | "okolje" | "klici";

/** F6 doctor: manjkajoci deli za upravljanje racunalnika (okolje-racunalnika.server.ts); streznik vrne samo id-je, besedilo je v vmesniku. */
export type IdOkolja = "wayland" | "xvfb" | "xephyr" | "upravljalnik" | "xdotool" | "atspi" | "bwrap" | "bwrapZaprt" | "rsdo" | "lokalni" | "safeerctl";
/** Brez teh upravljanje racunalnika ne dela: samo ti so na Domovu. Ostali so neobvezni in samo v porocilu scripts/lina-doctor.mts. */
export const OBVEZNO_OKOLJE: ReadonlySet<IdOkolja> = new Set<IdOkolja>(["wayland", "xvfb", "upravljalnik", "xdotool", "atspi", "bwrap", "bwrapZaprt"]);
/** bwrapZaprt (namescen, a ga sistem ne pusti) stopi na mesto bwrap. */
export const RED_OKOLJA: readonly IdOkolja[] = ["wayland", "xvfb", "xephyr", "upravljalnik", "xdotool", "atspi", "bwrap", "rsdo", "lokalni", "safeerctl"];

/** Vrstni red na kartici: najprej tajnica (klici), nato kar ustavi delo agentov, nato posta, poraba in povezave. */
export const RED_VIROV: readonly VirPotrebe[] = ["tajnica", "vprasanja", "avtonomija", "n8n", "posta", "poraba", "preklop", "povezave", "okolje", "klici"];

export type IzidVira =
  | { vir: VirPotrebe; stevilo: number; najstarejse: string | null; stopnja?: "opozorilo" | "dosezena"; pot?: "nadomestek" | "brez"; prek?: string; manjka?: IdOkolja[] }
  | { vir: VirPotrebe; napaka: true };

export type KajPotrebujeTebe = { vklop: boolean; viri: IzidVira[] };

/** Zaslon (id strani v meniju), kjer lastnik odloci; kartica ne podvaja gumbov za potrditev. */
export const STRAN_VIRA: Record<VirPotrebe, string> = {
  // NALOGA-105: tajnica prek nadomestka ali brez delujoce poti - kljuci in prijava Google sta v Nastavitve → Možgani
  tajnica: "nastavitve",
  vprasanja: "racunalnik",
  avtonomija: "znanje",
  n8n: "racunalnik",
  posta: "pogovor",
  poraba: "poraba",
  // NALOGA-95: izlocen ponudnik (potekla prijava Google, neveljaven kljuc) - Nastavitve → Možgani
  preklop: "nastavitve",
  povezave: "nastavitve",
  // F6: Linin zaslon in upravljanje oken sta na strani Racunalnik
  okolje: "racunalnik",
  klici: "klic",
};

/** Sidro (id razdelka) za globoko povezavo v podokno (podokna.tsx bere #sidro); brez sidra = privzeto podokno strani. */
export const SIDRO_VIRA: Partial<Record<VirPotrebe, string>> = { tajnica: "nast-mozgani", avtonomija: "zn-avtonomija", preklop: "nast-mozgani", povezave: "nast-dodatki" };

/** Vnos verige klica (preklop-ponudnikov.server.ts verigaKlica): id ponudnika in ali je zdaj izlocen (jeIzlocen). */
export type PotTajnice = { ponudnik: string; izlocen: boolean };

/**
 * NALOGA-105 (po vzorcu telefona, ZdravjeTajnice.nadomestek): ali tajnica na racunalniku dela prek glavne poti (prvi v verigi klica),
 * prek nadomestka (glavni izlocen: neveljaven kljuc, potekla prijava Google, dobroimetje; naslednji ni izlocen) ali brez delujoce poti
 * (vsi izloceni). Prazna veriga (mozgani za klice niso nastavljeni) je null: to ni »ne deluje vec«, ampak se nenastavljeno.
 */
export function zdravjeTajnice(veriga: readonly PotTajnice[]): { pot: "glavna" } | { pot: "nadomestek"; prek: string } | { pot: "brez" } | null {
  if (veriga.length === 0) return null;
  if (!veriga[0]!.izlocen) return { pot: "glavna" };
  const nad = veriga.find((p) => !p.izlocen);
  return nad ? { pot: "nadomestek", prek: nad.ponudnik } : { pot: "brez" };
}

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

export type StanjePovezave = "deluje" | "nastavljeno" | "ni_nastavljeno" | "ni_v_uporabi" | "napaka";
export type IdPovezave = "google" | "sip" | "twilio" | "brave" | "tinyfish" | "github" | "soniox" | "n8n";
export type Povezava = { id: IdPovezave; stanje: StanjePovezave };

export const RED_POVEZAV: readonly IdPovezave[] = ["google", "sip", "twilio", "n8n", "brave", "tinyfish", "github", "soniox"];

/** Google: zelena samo po zadnjem uspehu prijave; neznano z datoteko prijave = nastavljeno (se ni preverjeno). */
export function stanjeGoogla(zdravje: "neznano" | "deluje" | "manjka" | "potekla", imaDatoteko: boolean, neUporablja = false): StanjePovezave {
  if (zdravje === "deluje") return "deluje";
  // 0.2.44 S1: uporabnik Googla ne uporablja (odlocitev shranjena): brez veljavne prijave to ni napaka
  if (neUporablja) return "ni_v_uporabi";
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
