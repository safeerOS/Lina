/**
 * Lokalni ukazi lastnika (brez modela): celoten stavek se ujema z vgrajenim ukazom ali pa ni ukaz (null -> gre modelu).
 * Vir zamisli in angleskih fraz: OpenSky (github.com/saadkamal/opensky, MIT, Copyright (c) 2026 Saad Kamal and Opensky contributors,
 * app/commands.js in app/shortcuts.js @555e0118, prebrano 17. 12. 2026). Slovenske fraze, tipke za xdotool in omejitve so nase.
 * Vpis (»vpiši ...«) in oznaka sta dobesedna: besedilo za predpono se nikoli ne razbira kot ukaz.
 */
export type LokalniUkaz =
  | { vrsta: "drsi"; dy: number }
  | { vrsta: "tipke"; tipke: string }
  | { vrsta: "klik"; gumb: 1 | 3; krat: 1 | 2 }
  | { vrsta: "vpisi"; besedilo: string }
  | { vrsta: "oznaka"; besedilo: string }
  | { vrsta: "odpri"; kaj: CiljOdpiranja }
  | { vrsta: "posnetek" }
  | { vrsta: "snemaj"; sekund: number }
  /** OpenSky »show numbers«: ostevilcen seznam elementov okna pod Lino (drevo dostopnosti). */
  | { vrsta: "stevilke" }
  /** »klikni N« po seznamu stevilk: vedno z lastnikovim »da«. */
  | { vrsta: "klikni_st"; st: number }
  /** OpenSky »point to«: kazalec na element (brez klika). */
  | { vrsta: "pokazi"; ime: string };

export const MAPE = ["prenosi", "dokumenti", "slike", "videi", "namizje"] as const;
export const PROGRAMI = ["brskalnik", "datoteke", "kalkulator", "urejevalnik", "nastavitve"] as const;
export type CiljOdpiranja = (typeof MAPE)[number] | (typeof PROGRAMI)[number];

/** Imena (sl/en, brez sumnikov) -> cilj. */
const IMENA: Record<string, CiljOdpiranja> = {
  prenose: "prenosi", prenosi: "prenosi", downloads: "prenosi",
  dokumente: "dokumenti", dokumenti: "dokumenti", documents: "dokumenti",
  slike: "slike", pictures: "slike", photos: "slike",
  videe: "videi", videi: "videi", videos: "videi",
  namizje: "namizje", desktop: "namizje",
  brskalnik: "brskalnik", browser: "brskalnik", "web browser": "brskalnik", chrome: "brskalnik", firefox: "brskalnik",
  datoteke: "datoteke", files: "datoteke", "upravitelj datotek": "datoteke", "file manager": "datoteke",
  kalkulator: "kalkulator", calculator: "kalkulator", racunalo: "kalkulator",
  urejevalnik: "urejevalnik", "urejevalnik besedil": "urejevalnik", "text editor": "urejevalnik", notepad: "urejevalnik", notes: "urejevalnik", beleznica: "urejevalnik",
  nastavitve: "nastavitve", settings: "nastavitve", "system settings": "nastavitve",
};

/** Frazni ukazi -> tipke xdotool (Linux: primary = ctrl). Brez samostojnih besed (»nazaj«, »kopiraj«, »povečaj«, »krepko« ...): v klepetu z Lino pomenijo kaj drugega. */
const TIPKE: Record<string, string> = {
  "nov zavihek": "ctrl+t", "odpri nov zavihek": "ctrl+t", "new tab": "ctrl+t", "open a new tab": "ctrl+t", "open new tab": "ctrl+t",
  "naslednji zavihek": "ctrl+Tab", "next tab": "ctrl+Tab",
  "prejsnji zavihek": "ctrl+shift+Tab", "previous tab": "ctrl+shift+Tab",
  "zadnji zavihek": "ctrl+9", "last tab": "ctrl+9",
  "znova odpri zaprt zavihek": "ctrl+shift+t", "odpri zaprt zavihek": "ctrl+shift+t", "reopen closed tab": "ctrl+shift+t", "reopen the last tab": "ctrl+shift+t",
  "zapri zavihek": "ctrl+w", "close tab": "ctrl+w",
  "naslovna vrstica": "ctrl+l", "address bar": "ctrl+l", "focus the address bar": "ctrl+l", "select the address bar": "ctrl+l",
  "najdi na strani": "ctrl+f", "isci na strani": "ctrl+f", "find on page": "ctrl+f", "find on this page": "ctrl+f",
  "povecaj stran": "ctrl+plus", "zoom in": "ctrl+plus",
  "pomanjsaj stran": "ctrl+minus", "zoom out": "ctrl+minus",
  "ponastavi povecavo": "ctrl+0", "reset zoom": "ctrl+0", "actual size": "ctrl+0",
  "stran dol": "Next", "page down": "Next", "stran gor": "Prior", "page up": "Prior",
  "izberi vse": "ctrl+a", "select all": "ctrl+a",
  "kopiraj izbrano": "ctrl+c", "copy selection": "ctrl+c", "copy the selection": "ctrl+c", "copy selected text": "ctrl+c",
  "prilepi besedilo": "ctrl+v", "paste text": "ctrl+v",
  "razveljavi vnos": "ctrl+z", "undo typing": "ctrl+z",
  "odebeli izbrano": "ctrl+b", "bold the selection": "ctrl+b", "bold selected text": "ctrl+b",
  "postevi izbrano": "ctrl+i", "italicize the selection": "ctrl+i", "italicize selected text": "ctrl+i",
  "podcrtaj izbrano": "ctrl+u", "underline the selection": "ctrl+u", "underline selected text": "ctrl+u",
  "pojdi nazaj": "alt+Left", "go back": "alt+Left",
  "pojdi naprej": "alt+Right", "go forward": "alt+Right",
  "preklopi aplikacijo": "alt+Tab", "preklopi okno": "alt+Tab", "switch apps": "alt+Tab",
  "na vrh": "ctrl+Home", "pojdi na vrh": "ctrl+Home", "scroll to the top": "ctrl+Home",
  "na dno": "ctrl+End", "pojdi na dno": "ctrl+End", "scroll to the bottom": "ctrl+End",
  "zacetek vrstice": "Home", "start of line": "Home", "konec vrstice": "End", "end of line": "End",
  "izberi prejsnjo besedo": "ctrl+shift+Left", "select previous word": "ctrl+shift+Left",
  "izberi naslednjo besedo": "ctrl+shift+Right", "select next word": "ctrl+shift+Right",
  "izberi do zacetka vrstice": "shift+Home", "select to the start of the line": "shift+Home",
  "izberi do konca vrstice": "shift+End", "select to the end of the line": "shift+End",
};

const PUSCICE: Record<string, string> = { levo: "Left", left: "Left", desno: "Right", right: "Right", gor: "Up", up: "Up", dol: "Down", down: "Down" };
const MODIFIKATORJI: Record<string, string> = { ctrl: "ctrl", control: "ctrl", primary: "ctrl", cmd: "ctrl", alt: "alt", option: "alt", shift: "shift", meta: "super", super: "super", win: "super" };
const IMENA_TIPK: Record<string, string> = {
  enter: "Return", return: "Return", vnos: "Return", tab: "Tab", esc: "Escape", escape: "Escape", space: "space", presledek: "space",
  backspace: "BackSpace", delete: "Delete", del: "Delete", home: "Home", end: "End", pageup: "Prior", pagedown: "Next",
  left: "Left", right: "Right", up: "Up", down: "Down", levo: "Left", desno: "Right", gor: "Up", dol: "Down",
  "=": "equal", "-": "minus", plus: "plus", ",": "comma", ".": "period", "/": "slash", "[": "bracketleft", "]": "bracketright",
};

/** »ctrl+shift+t« -> keysym za xdotool; neveljavno (prazen del, vec kot 4 modifikatorji, neznana tipka) = null. */
export function tipkeIzBesedila(s: string): string | null {
  const deli = s.toLowerCase().replace(/\s*\+\s*/g, "+").trim().split("+");
  const tipka = deli.pop() ?? "";
  if (deli.length > 4 || deli.some((d) => !MODIFIKATORJI[d])) return null;
  // ctrl+alt+... (Delete, BackSpace, F1-F12) odjavi ali preklopi konzolo: ni lokalni ukaz
  if (deli.some((d) => MODIFIKATORJI[d] === "ctrl") && deli.some((d) => MODIFIKATORJI[d] === "alt")) return null;
  const ks = /^[a-z0-9]$/.test(tipka) ? tipka : /^f([1-9]|1[0-2])$/.test(tipka) ? tipka.toUpperCase() : IMENA_TIPK[tipka];
  if (!ks) return null;
  return [...new Set(deli.map((d) => MODIFIKATORJI[d]!)), ks].join("+");
}

const brezSumnikov = (s: string) => s.replace(/[čć]/g, "c").replace(/š/g, "s").replace(/ž/g, "z").replace(/đ/g, "d");
/** Pogovorni ovoj (»Lina, prosim ...«, »hey, can you ...«) in koncna locila stran; male crke, en presledek. */
function govorjeno(vnos: string): string {
  let t = brezSumnikov(vnos.trim().toLowerCase()).replace(/[.!?]+$/, "").trim().replace(/\s+/g, " ");
  t = t.replace(/^(?:(?:hej|hey|zivjo),?\s+)?lina,?\s+/, "").replace(/^(?:prosim|please),?\s+/, "").replace(/^(?:(?:can|could) you|ali lahko|lahko)\s+/, "");
  return t.replace(/,?\s+(?:prosim|please)$/, "");
}

/** Vpis in oznaka samo v izrecni obliki (»vpiši: ...« ali »vpiši "..."«): »napiši mi pesem« ali »type of cable« gre modelu. */
const DOBESEDNO = /^(?:vpisi|vpiši|natipkaj|type)(?:\s*:\s*([^\n]+)|\s+"([^"\n]+)")$/i;
const OZNAKA = /^(?:oznaka|label)(?:\s*:\s*([^\n]+)|\s+"([^"\n]+)")$/i;
export const NAJVEC_VPISA = 300;
/** Krmilni znaki (C0 z \r in \t, DEL, locila vrstic): xdotool type jih poslje kot tipke (\r = Return v terminalu izvede ukaz). */
const KRMILNI = /[\u0000-\u001F\u007F\u2028\u2029]/;

export function razberiLokalniUkaz(vnos: string): LokalniUkaz | null {
  const surovo = vnos.trim();
  const vpis = DOBESEDNO.exec(surovo);
  if (vpis) {
    const b = vpis[1] ?? vpis[2] ?? "";
    return b.trim() && b.length <= NAJVEC_VPISA && !KRMILNI.test(b) ? { vrsta: "vpisi", besedilo: b } : null;
  }
  const oznaka = OZNAKA.exec(surovo);
  if (oznaka) {
    const b = (oznaka[1] ?? oznaka[2] ?? "").trim();
    return b && b.length <= 120 ? { vrsta: "oznaka", besedilo: b } : null;
  }
  const t = govorjeno(vnos);
  if (!t) return null;

  if (Object.hasOwn(TIPKE, t)) return { vrsta: "tipke", tipke: TIPKE[t]! };
  const zavihek = /^(?:(?:pojdi|preklopi) na |go to |switch to )?(?:zavihek|tab) ([1-8])$/.exec(t);
  if (zavihek) return { vrsta: "tipke", tipke: `ctrl+${zavihek[1]}` };
  const puscica = /^(?:pritisni|press) (?:the )?(?:puscico )?(levo|desno|gor|dol|left|right|up|down)(?: arrow)?(?: key| tipko)?$/.exec(t);
  if (puscica) return { vrsta: "tipke", tipke: PUSCICE[puscica[1]!]! };
  const pritisni = /^(?:pritisni|press) (.+)$/.exec(t);
  if (pritisni) {
    const k = tipkeIzBesedila(pritisni[1]!);
    return k ? { vrsta: "tipke", tipke: k } : null;
  }

  const drsi = /^(?:pomakni|premakni|drsi|scroll)(?: se)? (dol|navzdol|down|gor|navzgor|up)(?: (malo|se malo|a bit|a little(?: bit)?|more|again|\d{1,4}))?$/.exec(t);
  if (drsi) {
    const gor = /^(?:gor|navzgor|up)$/.test(drsi[1]!);
    const k = drsi[2];
    const dy = !k || k === "more" || k === "again" ? 600 : /^\d/.test(k) ? Number(k) : 200;
    if (!Number.isInteger(dy) || dy < 1 || dy > 3000) return null;
    return { vrsta: "drsi", dy: gor ? -dy : dy };
  }

  if (/^(?:pokazi|show|ostevilci)(?: (?:stevilke|numbers|elemente))?$/.test(t) && t !== "pokazi" && t !== "show") return { vrsta: "stevilke" };
  const st = /^(?:klikni|click)(?: (?:stevilko|st\.?|number))? (\d{1,3})$/.exec(t);
  if (st) {
    const n = Number(st[1]);
    return n >= 1 && n <= 200 ? { vrsta: "klikni_st", st: n } : null;
  }
  const pokazi = /^(?:pokazi na|point to|point at) (?:the )?(.{1,80})$/.exec(t);
  if (pokazi) return { vrsta: "pokazi", ime: pokazi[1]!.trim() };
  if (/^(?:klikni|klik|click)$/.test(t)) return { vrsta: "klik", gumb: 1, krat: 1 };
  if (/^(?:dvoklik|dvojni klik|dvakrat klikni|double[ -]click)$/.test(t)) return { vrsta: "klik", gumb: 1, krat: 2 };
  if (/^(?:desni klik|klikni desno|right[ -]click)$/.test(t)) return { vrsta: "klik", gumb: 3, krat: 1 };

  if (/^(?:(?:naredi |zajemi )?posnetek(?: zaslona)?|(?:take a |copy a )?screenshot)$/.test(t)) return { vrsta: "posnetek" };
  const snemaj = /^(?:snemaj|posnemi|record) (\d{1,2})(?: (?:s|sekund[ea]?|sekundi|seconds?))?$/.exec(t);
  if (snemaj) {
    const s = Number(snemaj[1]);
    return s >= 1 && s <= 15 ? { vrsta: "snemaj", sekund: s } : null;
  }

  const odpri = /^(?:odpri|open)(?: up)? (?:(?:moj[eia]?|my|the) )?(?:(?:mapo|aplikacijo|program|folder|app) )?([a-z ]+?)(?: (?:mapo|aplikacijo|program|folder|app))?$/.exec(t);
  if (odpri) {
    const kaj = IMENA[odpri[1]!];
    return kaj ? { vrsta: "odpri", kaj } : null;
  }
  return null;
}

/** Stanje za »še malo« (OpenSky »a little more«): samo 15 s po uspesnem lokalnem drsenju; vsak drug vnos ga pozabi. Golo »še« ni ukaz (v klepetu pomeni kaj drugega). */
export class LokalniUkazi {
  private prejsnje: { cas: number; smer: number } | null = null;
  private readonly zdaj: () => number;
  constructor(zdaj: () => number = () => performance.now()) {
    this.zdaj = zdaj;
  }
  razberi(vnos: string): LokalniUkaz | null {
    const p = this.prejsnje;
    this.prejsnje = null;
    if (p && this.zdaj() - p.cas < 15_000 && /^(?:se malo|a little more|a bit more|scroll a little more)$/.test(govorjeno(vnos))) {
      return { vrsta: "drsi", dy: p.smer * 200 };
    }
    return razberiLokalniUkaz(vnos);
  }
  izvedeno(u: LokalniUkaz): void {
    if (u.vrsta === "drsi" && u.dy) this.prejsnje = { cas: this.zdaj(), smer: Math.sign(u.dy) };
  }
}
