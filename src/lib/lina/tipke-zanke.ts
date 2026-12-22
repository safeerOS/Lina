/**
 * 0.2.64 D: pomik in tipke v zanki na LININEM zaslonu. Lastnik 22. 12. 2026 (»Da«): pomik strani, Tab, puscice in Escape brez vprasanja, Enter
 * in bliznjice samo z njegovo potrditvijo. Seznam je zaprt: besedila s tipkami, tipk za okna in sistem (Alt+F4, Ctrl+W, Super, F1 ...) tu ni.
 * Cista logika brez zaslona; oddaja in preverba, da gre res za Linin zaslon, sta v zanka-zaslona.server.ts. Komentarji brez sumnikov.
 */

/** Element s fokusom (nezaupno ime). vsebina = odtis; vsebina: undefined pri polju = neberljiva (geslo, koda). */
export type Fokus = { id: string; vloga: string; ime: string; polje: boolean; vecVrstic?: true; prazno?: true; vsebina?: string };
export type Smer = "gor" | "dol" | "levo" | "desno";
/** Najvec zobcev kolesca v enem koraku. */
export const NAJVEC_POMIKA = 10;
/** xdotool: gumb miske za smer kolesca. */
export const GUMB_KOLESCA: Record<Smer, string> = { gor: "4", dol: "5", levo: "6", desno: "7" };

/** Ime v koraku modela -> [ime za xdotool, kaj naredi (sl), kaj naredi (en), brez vprasanja]. */
const TIPKE = {
  "Tab": ["Tab", "premakne fokus na naslednji element", "moves the focus to the next element", true],
  "Shift+Tab": ["shift+Tab", "premakne fokus na prejšnji element", "moves the focus to the previous element", true],
  "Levo": ["Left", "puščica levo", "left arrow", true],
  "Desno": ["Right", "puščica desno", "right arrow", true],
  "Gor": ["Up", "puščica gor", "up arrow", true],
  "Dol": ["Down", "puščica dol", "down arrow", true],
  "Escape": ["Escape", "zapre ali prekliče", "closes or cancels", true],
  "PageUp": ["Prior", "stran gor", "page up", true],
  "PageDown": ["Next", "stran dol", "page down", true],
  "Home": ["Home", "na začetek", "to the beginning", true],
  "End": ["End", "na konec", "to the end", true],
  "Enter": ["Return", "potrdi, pošlje ali odpre, kar je izbrano", "confirms, sends or opens what is selected", false],
  "Ctrl+S": ["ctrl+s", "shrani", "saves", false],
  "Ctrl+F": ["ctrl+f", "odpre iskanje", "opens search", false],
  "Ctrl+A": ["ctrl+a", "izbere vse", "selects everything", false],
  "Ctrl+C": ["ctrl+c", "kopira izbrano", "copies the selection", false],
  "Ctrl+V": ["ctrl+v", "prilepi", "pastes", false],
  "Ctrl+Z": ["ctrl+z", "razveljavi zadnjo spremembo", "undoes the last change", false],
  "Ctrl+Tab": ["ctrl+Tab", "preklopi na naslednji zavihek", "switches to the next tab", false],
} as const satisfies Record<string, readonly [string, string, string, boolean]>;
export type TipkaZanke = keyof typeof TIPKE;
const PO_IMENU = new Map((Object.keys(TIPKE) as TipkaZanke[]).map((t) => [t.toLowerCase(), t]));
/** Tipka z zaprtega seznama (velikost crk ni pomembna) ali null. */
export const tipkaIzImena = (s: string): TipkaZanke | null => PO_IMENU.get(s.trim().toLowerCase().replace(/\s*\+\s*/g, "+")) ?? null;
export const zaXdotool = (t: TipkaZanke): string => TIPKE[t][0];
export const opisTipke = (t: TipkaZanke, jezik: "sl" | "en"): string => TIPKE[t][jezik === "en" ? 2 : 1];
export const SEZNAM_TIPK = { proste: imena(true), zVprasanjem: imena(false) };
function imena(proste: boolean): string {
  return (Object.keys(TIPKE) as TipkaZanke[]).filter((t) => TIPKE[t][3] === proste).join(", ");
}

export const JE_GESLO = /^(geslo|password text)$/;
/** Vloge, ki spremenijo stanje: vedno potrditev (tudi v »Ozadje«). */
export const NASTAVITVENE_VLOGE = /^(check box|toggle button|radio button|combo box|slider|spin button|check menu item|radio menu item)$/;
/** Vloge, ki povedo, da program kaj sprasuje ali sporoca: nova med nacrtom ga ugasne, Escape v njej lahko zavrze vnos. */
export const VLOGE_DIALOGA = /^(alert|dialog|file chooser|color chooser|font chooser|option pane|notification|info bar)$/;
/** Kjer puscice in Home/End/PageUp/PageDown samo premikajo izbiro ali pogled; drugod (platno, igra, neznano) lahko kaj spremenijo. */
const SAMO_PREMIK = /^(document (web|frame|text|spreadsheet|presentation|email)|scroll (pane|bar)|list|list box|list item|tree|tree table|tree item|table|table cell|table row|menu|menu bar|menu item|popup menu|page tab|page tab list|push button|link|icon|heading|paragraph|section|label)$/;

export type Presoja = { vrsta: "dovoli" | "potrdi" | "zavrni"; razlog: string };
/**
 * Sme Lina pritisniti tipko pri tem fokusu? `dialog`: odprto pogovorno okno; null = okna ni bilo mogoce prebrati do konca. Cesar koda ne more
 * lociti, vprasa lastnika; polje z geslom, terminal in neznan fokus so zavrnjeni tudi z vprasanjem.
 */
export function presodiTipko(t: TipkaZanke, f: Fokus | undefined, dialog: boolean | null): Presoja {
  const zavrni = (razlog: string): Presoja => ({ vrsta: "zavrni", razlog });
  const potrdi = (razlog: string): Presoja => ({ vrsta: "potrdi", razlog });
  if (!f) return zavrni("ni mogoče ugotoviti, kateri element ima fokus; tipka bi šla na slepo");
  if (JE_GESLO.test(f.vloga) || (f.polje && f.vsebina === undefined)) return zavrni("fokus je na polju z geslom ali kodo");
  if (f.vloga === "terminal") return zavrni("fokus je v terminalu");
  if (!TIPKE[t][3]) return potrdi("tipka, ki kaj spremeni ali odda");
  if (t === "Tab" || t === "Shift+Tab") return f.polje && f.vecVrstic ? potrdi("v večvrstičnem polju Tab spremeni besedilo") : { vrsta: "dovoli", razlog: "" };
  if (t === "Escape") {
    if (dialog !== false) return potrdi("Escape lahko zapre pogovorno okno in zavrže vnos");
    return f.polje && !f.prazno ? potrdi("Escape lahko zavrže vnos v polju") : { vrsta: "dovoli", razlog: "" };
  }
  if (NASTAVITVENE_VLOGE.test(f.vloga)) return potrdi("tipka lahko spremeni nastavitev");
  if (f.polje) return t === "Home" || t === "End" ? potrdi("tipka v polju za vnos") : { vrsta: "dovoli", razlog: "" };
  return SAMO_PREMIK.test(f.vloga) ? { vrsta: "dovoli", razlog: "" } : potrdi("ni znano, kaj tipka naredi v tem elementu");
}

/** Isti element s fokusom in z isto vsebino kot ob odlocitvi ali potrditvi. */
export const istiFokus = (a: Fokus | undefined, b: Fokus | undefined): boolean =>
  !!a && !!b && a.id === b.id && a.vloga === b.vloga && a.ime === b.ime && a.polje === b.polje && a.vsebina === b.vsebina;
