/**
 * Lokalni ukazi lastnika (brez modela): celoten stavek se ujema z vgrajenim ukazom ali pa ni ukaz (null -> gre modelu).
 * Vir zamisli in angleskih fraz: OpenSky (github.com/saadkamal/opensky, MIT, Copyright (c) 2026 Saad Kamal and Opensky contributors,
 * app/commands.js in app/shortcuts.js @555e0118, prebrano 17. 12. 2026). Slovenske fraze, tipke za xdotool in omejitve so nase.
 * »Še enkrat« za zadnji ponovljivi ukaz in »klikni <ime>«: zamisli iz OpenSky (github.com/Abhishek764/opensky @aebc0f7d72, MIT); koda je nasa.
 * Vpis (»vpiši ...«) in oznaka sta dobesedna: besedilo za predpono se nikoli ne razbira kot ukaz.
 */
import { prosiZaPonavljanje } from "./ponavljanje.ts";
import { aplikacijaPoImenu } from "./spletne-aplikacije.ts";

export type LokalniUkaz =
  | { vrsta: "drsi"; dy: number }
  | { vrsta: "tipke"; tipke: string }
  | { vrsta: "klik"; gumb: 1 | 3; krat: 1 | 2 }
  | { vrsta: "vpisi"; besedilo: string }
  | { vrsta: "oznaka"; besedilo: string }
  | { vrsta: "odpri"; kaj: CiljOdpiranja }
  /** F3 »odpri example.com«: samo gol gostitelj ali naslov http(s), preverjen z urlZaOdpiranje (href). */
  | { vrsta: "odpri_url"; url: string }
  | { vrsta: "posnetek" }
  | { vrsta: "snemaj"; sekund: number }
  /** OpenSky »show numbers«: ostevilcen seznam elementov okna pod Lino (drevo dostopnosti). */
  | { vrsta: "stevilke" }
  /** »klikni N« po seznamu stevilk: vedno z lastnikovim »da«. */
  | { vrsta: "klikni_st"; st: number }
  /** »klikni gumb Shrani«: streznik klikne samo, ce je v oknu natanko en omogocen element s tem imenom, in vedno po lastnikovem »da«. */
  | { vrsta: "klikni_ime"; ime: string; /** Brez besede vloge (»klikni Shrani«): kar ni natanko en element v oknu, gre modelu. */ golo?: true }
  /** OpenSky »point to« in »kje je gumb X«: kazalec in okvir okoli elementa (brez klika). */
  | { vrsta: "pokazi"; ime: string }
  /** OpenSky »hide numbers«: skrije oznake na zaslonu in porabi seznam. */
  | { vrsta: "skrij_stevilke" }
  /** OpenSky »save/run/delete/list workflow«: ostanek (ime in koraki ali vrednost) preveri streznik. */
  | { vrsta: "postopek"; dejanje: "shrani" | "zazeni" | "izbrisi" | "seznam"; ostanek: string }
  /** »odpri <nameščen program>«: razbere ga samo streznik (ukazZaProgram), zato ga MCP, glas in povezava OS ne dobijo. */
  | { vrsta: "odpri_program"; ime: string; /** Stavek ima besedo »program« (»odpri program obvestila«): sme zadeti tudi rezervirano prevedeno ime. */ izrecno?: boolean; /** Znana javna stran z istim imenom: odpre se, ko takega programa ni. */ stran?: string; /** Po lastnikovem »da« za uporabniski vnos .desktop: isti id in Exec. */ potrjeno?: { id: string; exec: string } }
  /** »preklopi na <okno>«; izrecno = z besedo okno/window (takrat velja tudi naslov okna, ne samo ime programa). */
  | { vrsta: "preklopi_okno"; ime: string; izrecno: boolean }
  /** Glasnost lastnikovega racunalnika (ne Lininega govora). */
  | { vrsta: "glasnost"; dejanje: "nastavi"; raven: number }
  | { vrsta: "glasnost"; dejanje: "znizaj" | "zvisaj" | "utisaj" | "vklopi" | "nazaj" }
  | { vrsta: "okno"; dejanje: "povecaj" | "pomanjsaj" | "obnovi" | "levo" | "desno" }
  | { vrsta: "predvajanje"; dejanje: "premor" | "nadaljuj" | "naslednja" | "prejsnja" }
  | { vrsta: "zakleni" }
  /** Zapomnjene potrditve zaganjalnikov: seznam ali preklic (pozabi = ime programa). */
  | { vrsta: "dovoljeni_programi"; pozabi?: string };

export const MAPE = ["prenosi", "dokumenti", "slike", "videi", "namizje", "glasba", "javno", "predloge", "domov"] as const;
export const PROGRAMI = ["brskalnik", "datoteke", "kalkulator", "urejevalnik", "nastavitve"] as const;
export type CiljOdpiranja = (typeof MAPE)[number] | (typeof PROGRAMI)[number];

/** Imena (sl/en, brez sumnikov) -> cilj. */
const IMENA: Record<string, CiljOdpiranja> = {
  prenose: "prenosi", prenosi: "prenosi", downloads: "prenosi",
  dokumente: "dokumenti", dokumenti: "dokumenti", documents: "dokumenti",
  slike: "slike", pictures: "slike", photos: "slike",
  videe: "videi", videi: "videi", videos: "videi",
  namizje: "namizje", desktop: "namizje", glasbo: "glasba",
  brskalnik: "brskalnik", browser: "brskalnik", "web browser": "brskalnik", chrome: "brskalnik", firefox: "brskalnik",
  datoteke: "datoteke", files: "datoteke", "upravitelj datotek": "datoteke", "file manager": "datoteke",
  kalkulator: "kalkulator", calculator: "kalkulator", racunalo: "kalkulator",
  urejevalnik: "urejevalnik", "urejevalnik besedil": "urejevalnik", "text editor": "urejevalnik", notepad: "urejevalnik", notes: "urejevalnik", beleznica: "urejevalnik",
  nastavitve: "nastavitve", settings: "nastavitve", "system settings": "nastavitve",
};
/** Vsakdanje besede (»odpri predloge«, »open music«) so mapa samo z besedo »mapo« ali »folder«. */
const IMENA_MAP: Record<string, CiljOdpiranja> = {
  glasba: "glasba", music: "glasba", javno: "javno", public: "javno", predloge: "predloge", templates: "predloge", domov: "domov", domaco: "domov", home: "domov",
};
/** Znane javne strani; posta, banke in druge zasebne strani namenoma niso na seznamu. Zamisel: Freefall (MIT, 9c899c04) open_sites.py. */
const STRANI: Record<string, string> = {
  youtube: "https://www.youtube.com/", wikipedijo: "https://sl.wikipedia.org/", wikipedia: "https://www.wikipedia.org/", github: "https://github.com/", google: "https://www.google.com/",
  zemljevide: "https://www.google.com/maps", "google zemljevide": "https://www.google.com/maps", maps: "https://www.google.com/maps", "google maps": "https://www.google.com/maps", openstreetmap: "https://www.openstreetmap.org/",
  "google prevajalnik": "https://translate.google.com/", "google translate": "https://translate.google.com/", "rtv slo": "https://www.rtvslo.si/", "24ur": "https://www.24ur.com/",
};

/** Frazni ukazi -> tipke xdotool (Linux: primary = ctrl). Brez samostojnih besed (»nazaj«, »kopiraj«, »povečaj«, »krepko« ...): v klepetu z Lino pomenijo kaj drugega. */
const TIPKE: Record<string, string> = {
  "nov zavihek": "ctrl+t", "odpri nov zavihek": "ctrl+t", "new tab": "ctrl+t", "open a new tab": "ctrl+t", "open new tab": "ctrl+t",
  "naslednji zavihek": "ctrl+Tab", "next tab": "ctrl+Tab", "pojdi na naslednji zavihek": "ctrl+Tab", "go to the next tab": "ctrl+Tab", "switch to the next tab": "ctrl+Tab",
  "prejsnji zavihek": "ctrl+shift+Tab", "previous tab": "ctrl+shift+Tab", "pojdi na prejsnji zavihek": "ctrl+shift+Tab", "go to the previous tab": "ctrl+shift+Tab", "switch to the previous tab": "ctrl+shift+Tab",
  "zadnji zavihek": "ctrl+9", "last tab": "ctrl+9", "pojdi na zadnji zavihek": "ctrl+9", "go to the last tab": "ctrl+9", "switch to the last tab": "ctrl+9",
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
  // F3: Escape zapre pojavno okno, meni ali prekrivni sloj; samo vecbesedno (golo »zapri« / »close« v klepetu pomeni kaj drugega)
  "zapri pojavno okno": "Escape", "zapri pojavni meni": "Escape", "zapri prekrivni sloj": "Escape",
  "close popup": "Escape", "close the popup": "Escape", "close the overlay": "Escape", "dismiss the popup": "Escape",
  "preklopi aplikacijo": "alt+Tab", "preklopi okno": "alt+Tab", "switch apps": "alt+Tab",
  "na vrh": "ctrl+Home", "pojdi na vrh": "ctrl+Home", "scroll to the top": "ctrl+Home",
  "na dno": "ctrl+End", "pojdi na dno": "ctrl+End", "scroll to the bottom": "ctrl+End",
  "zacetek vrstice": "Home", "start of line": "Home", "konec vrstice": "End", "end of line": "End",
  "izberi prejsnjo besedo": "ctrl+shift+Left", "select previous word": "ctrl+shift+Left",
  "izberi naslednjo besedo": "ctrl+shift+Right", "select next word": "ctrl+shift+Right",
  "izberi do zacetka vrstice": "shift+Home", "select to the start of the line": "shift+Home",
  "izberi do konca vrstice": "shift+End", "select to the end of the line": "shift+End",
};
/** Kot TIPKE, a vprasaj na koncu jih ne sprozi. */
const TIPKE_BREZ_VPRASANJA: Record<string, string> = {
  "osvezi stran": "F5", "znova nalozi stran": "F5", "refresh page": "F5", "refresh the page": "F5", "refresh this page": "F5", "reload page": "F5", "reload the page": "F5", "reload this page": "F5",
  "se eno stran dol": "Next", "one more page down": "Next", "another page down": "Next", "se eno stran gor": "Prior", "one more page up": "Prior", "another page up": "Prior",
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
  if (deli.length > 4 || deli.some((d) => !Object.hasOwn(MODIFIKATORJI, d))) return null;
  // ctrl+alt+... (Delete, BackSpace, F1-F12) odjavi ali preklopi konzolo: ni lokalni ukaz
  if (deli.some((d) => MODIFIKATORJI[d] === "ctrl") && deli.some((d) => MODIFIKATORJI[d] === "alt")) return null;
  const ks = /^[a-z0-9]$/.test(tipka) ? tipka : /^f([1-9]|1[0-2])$/.test(tipka) ? tipka.toUpperCase() : Object.hasOwn(IMENA_TIPK, tipka) ? IMENA_TIPK[tipka] : null;
  if (!ks) return null;
  return [...new Set(deli.map((d) => MODIFIKATORJI[d]!)), ks].join("+");
}

const brezSumnikov = (s: string) => s.replace(/[čć]/g, "c").replace(/š/g, "s").replace(/ž/g, "z").replace(/đ/g, "d");
/** Pogovorni ovoj (»Lina, prosim ...«, »hey, can you ...«), narekovaji in koncna locila stran; male crke brez naglasov (tudi NFD), en presledek. */
function govorjeno(vnos: string): string {
  const crke = brezSumnikov(vnos.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC").trim().toLowerCase());
  let t = crke.replace(/^["'»«„“”‘’]+|["'»«„“”‘’]+$/g, "").replace(/[.!?…]+$/, "").trim().replace(/\s+/g, " ");
  t = t.replace(/^(?:(?:hej|hey|zivjo),?\s+)?lina[,:]?\s+/, "").replace(/^(?:prosim|please),?\s+/, "").replace(/^(?:(?:can|could) you|ali lahko|lahko)\s+/, "");
  return t.replace(/,?\s+(?:prosim|please)$/, "");
}

/** Vpis in oznaka samo v izrecni obliki (»vpiši: ...« ali »vpiši "..."«): »napiši mi pesem« ali »type of cable« gre modelu. */
const DOBESEDNO = /^(?:vpisi|vpiši|natipkaj|type)(?:\s*:\s*([^\n]+)|\s+"([^"\n]+)")$/i;
const OZNAKA = /^(?:oznaka|label)(?:\s*:\s*([^\n]+)|\s+"([^"\n]+)")$/i;
export const NAJVEC_VPISA = 300;
/** Krmilni znaki (C0 z \r in \t, DEL, locila vrstic): xdotool type jih poslje kot tipke (\r = Return v terminalu izvede ukaz). */
const KRMILNI = /[\u0000-\u001F\u007F\u2028\u2029]/;

/** Stevila z besedo za glas (»klikni številko tri«, »click number two«), 1-20. */
const STEVILA: Record<string, number> = Object.fromEntries([
  ..."ena dve tri stiri pet sest sedem osem devet deset enajst dvanajst trinajst stirinajst petnajst sestnajst sedemnajst osemnajst devetnajst dvajset".split(" ").map((b, i) => [b, i + 1]),
  ..."one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ").map((b, i) => [b, i + 1]),
  ["en", 1], ["eno", 1], ["dva", 2],
]);

/** Postopek (OpenSky »workflow«): predpona velja tudi ob napaki v nadaljevanju (nepravilen zapis ne gre modelu). Velike crke ostanejo (koraki, vrednost). */
const POSTOPEK = /^(?:(?:hej|hey|živjo|zivjo),?\s+)?(?:lina,?\s+)?(?:(?:prosim|please),?\s+)?(shrani|zaženi|zazeni|poženi|pozeni|izbriši|izbrisi|save|run|delete)\s+(?:postopek|workflow)\b\s*([\s\S]*)$/i;
const DEJANJE_POSTOPKA: Record<string, "shrani" | "zazeni" | "izbrisi"> = { shrani: "shrani", save: "shrani", zazeni: "zazeni", pozeni: "zazeni", run: "zazeni", izbrisi: "izbrisi", delete: "izbrisi" };

/** Koncnice datotek: »odpri zapiski.txt« ni spletna stran (shortcut: kratek seznam, razsiri ob napacnem zadetku). */
const KONCNICE = /\.(?:txt|md|rst|pdf|docx?|odt|ods|xlsx?|pptx?|csv|json|xml|ya?ml|toml|lock|env|cfg|png|jpe?g|gif|svg|webp|ico|mp[34]|mkv|webm|wav|ogg|zip|tar|gz|xz|7z|rar|deb|rpm|apk|exe|msi|sh|bash|py|ts|tsx|js|jsx|mjs|cjs|rs|go|java|kt|kts|c|h|cpp|hpp|cs|rb|php|swift|dart|lua|sql|qml|html?|css|scss|log|conf|ini|bak|tmp|iso|img)$/i;
const GOL_GOSTITELJ = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\/?$/i;

/** Usmerjevalnik, localhost in naslovi IP: brez modela jih ne odpiramo (GET na skrbniske strani). URL zapise 127.1 in 0x7f.1 ze pretvori v obliko s stirimi stevili. */
const jeLokalniGostitelj = (g: string) => {
  const h = g.replace(/\.$/, "");
  return !h.includes(".") || /^\d+(?:\.\d+){3}$/.test(h) || /\.(?:local|localhost|lan|internal|home\.arpa)$/i.test(h);
};

/** Naslov za brskalnik ali null: gol gostitelj (-> https) ali http(s) brez uporabnika/gesla; nobena druga shema (javascript:, file:, data: ...). */
export function urlZaOdpiranje(s: string): string | null {
  if (!s || s.length > 2048 || /[\s\u0000-\u001F\u007F]/.test(s)) return null;
  const gol = GOL_GOSTITELJ.test(s);
  if (gol && KONCNICE.test(s.replace(/\/$/, ""))) return null;
  if (!gol && !/^https?:\/\//i.test(s)) return null;
  let u: URL;
  try {
    u = new URL(gol ? `https://${s}` : s);
  } catch {
    return null;
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || jeLokalniGostitelj(u.hostname)) return null;
  return u.href;
}

/** Vedno s predmetom (glasnost, zvok, racunalnik): »utišaj Lino« ni ukaz za racunalnik, golo »tišje« pa samo v pogovoru (razberiVPogovoru). */
const NA_RACUNALNIKU = "(?: racunalnika| na racunalniku)";
const GLASNOST: ReadonlyArray<["znizaj" | "zvisaj" | "utisaj" | "vklopi" | "nazaj", RegExp]> = [
  ["znizaj", new RegExp(`^(?:(?:zmanjsaj|znizaj|stisaj) (?:glasnost|zvok)${NA_RACUNALNIKU}?|stisaj racunalnik|(?:lower|decrease|reduce|turn down) (?:the )?(?:computer )?(?:volume|sound)|turn (?:the )?(?:computer )?(?:volume|sound) down|volume down)$`)],
  ["zvisaj", new RegExp(`^(?:(?:povecaj|zvisaj) glasnost${NA_RACUNALNIKU}?|(?:raise|increase|turn up) (?:the )?(?:computer )?(?:volume|sound)|turn (?:the )?(?:computer )?(?:volume|sound) up|volume up)$`)],
  ["utisaj", new RegExp(`^(?:utisaj racunalnik|utisaj zvok${NA_RACUNALNIKU}?|izklopi zvok${NA_RACUNALNIKU}|mute (?:the |my )?(?:computer|(?:computer )?(?:sound|volume)))$`)],
  ["vklopi", new RegExp(`^(?:vklopi zvok${NA_RACUNALNIKU}|unmute (?:the |my )?(?:computer|(?:computer )?(?:sound|volume)))$`)],
  ["nazaj", /^(?:glasnost nazaj|vrni glasnost|(?:restore|put back) (?:the )?volume)$/],
];
/** Vedno s predmetom (predvajanje, glasba, pesem, skladba): golo »ustavi« je Linin Ustavi, golo »premor« beseda iz videa ali pogovora, »predvajaj <ime>« in druga naprava gresta modelu. */
const PREDVAJANJE: ReadonlyArray<["premor" | "nadaljuj" | "naslednja" | "prejsnja", RegExp]> = [
  ["premor", /^(?:(?:ustavi|zaustavi|pavziraj|pavza|premor) (?:predvajanje|glasbo|pesem|skladbo)|(?:premor|pavza) (?:predvajanja|glasbe)|pause (?:the )?(?:playback|music|song|track))$/],
  ["nadaljuj", /^(?:nadaljuj (?:predvajanje|glasbo|pesem|skladbo)|nadaljuj s predvajanjem|predvajaj naprej|resume (?:the )?(?:playback|music|song|track))$/],
  ["naslednja", /^(?:(?:predvajaj )?naslednj[ao] (?:pesem|skladb[ao])|(?:play (?:the )?)?next (?:track|song))$/],
  ["prejsnja", /^(?:(?:predvajaj )?prejsnj[ao] (?:pesem|skladb[ao])|(?:play (?:the )?)?previous (?:track|song))$/],
];
/** Okno pod Lino; beseda »okno« je obvezna (»povečaj stran« je povecava strani, »preklopi na okno levo« je preklop). */
const OKNO: ReadonlyArray<["povecaj" | "pomanjsaj" | "obnovi" | "levo" | "desno", RegExp]> = [
  ["povecaj", /^(?:(?:povecaj|maksimiraj) okno|maximi[sz]e (?:the |this )?window)$/],
  ["pomanjsaj", /^(?:(?:pomanjsaj|minimiraj) okno|minimi[sz]e (?:the |this )?window)$/],
  ["obnovi", /^(?:obnovi okno|restore (?:the |this )?window)$/],
  ["levo", /^(?:(?:pripni |postavi )?okno (?:na )?levo|snap (?:the |this )?window (?:to the )?left)$/],
  ["desno", /^(?:(?:pripni |postavi )?okno (?:na )?desno|snap (?:the |this )?window (?:to the )?right)$/],
];
const RAVEN = new RegExp(`^(?:(?:nastavi )?glasnost${NA_RACUNALNIKU}?(?: na)? |(?:(?:set|turn) )?(?:the )?(?:computer )?volume (?:to|at) )(\\d{1,3})(?: ?%| odstotkov| percent)?$`);

const VPRASAJ = /[?？؟\u037e՞][\s!?？؟.…"'»“”)]*$/u;

export function razberiLokalniUkaz(vnos: string): LokalniUkaz | null {
  const u = razberiUkaz(vnos);
  // ime je prosto besedilo: »zaženi postopek X z Y vsak dan ob 7h« bi stekel enkrat; vpis, oznaka in shranjen postopek so dobesedni
  const dobesedno = u?.vrsta === "vpisi" || u?.vrsta === "oznaka" || (u?.vrsta === "postopek" && u.dejanje === "shrani");
  // vprasanje ni ukaz (»Povečaj okno?«, »Naslednja pesem?«): okno in predvajanje gresta takrat modelu. Starejse vrste ukazov imajo isto
  // izpostavljenost in ostanejo nespremenjene do lastnikove razsodbe
  if ((u?.vrsta === "okno" || u?.vrsta === "predvajanje" || Object.hasOwn(TIPKE_BREZ_VPRASANJA, govorjeno(vnos))) && VPRASAJ.test(vnos)) return null;
  return u && (dobesedno || !prosiZaPonavljanje(vnos)) ? u : null;
}

function razberiUkaz(vnos: string): LokalniUkaz | null {
  const surovo = vnos.trim();
  const postopek = POSTOPEK.exec(surovo);
  if (postopek) return { vrsta: "postopek", dejanje: DEJANJE_POSTOPKA[brezSumnikov(postopek[1]!.toLowerCase())]!, ostanek: postopek[2]!.trim() };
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

  if (/^(?:seznam postopkov|pokazi postopke|list workflows)$/.test(t)) return { vrsta: "postopek", dejanje: "seznam", ostanek: "" };
  if (/^(?:(?:pokazi|prikazi) dovoljene programe|(?:show|list) (?:the )?allowed programs)$/.test(t)) return { vrsta: "dovoljeni_programi" };
  const pozabi = /^(?:(?:pozabi|preklici) dovoljenje za|(?:forget|revoke) (?:the )?permission for) (.{1,60})$/.exec(t);
  if (pozabi) return { vrsta: "dovoljeni_programi", pozabi: pozabi[1]! };
  if (Object.hasOwn(TIPKE, t)) return { vrsta: "tipke", tipke: TIPKE[t]! };
  if (Object.hasOwn(TIPKE_BREZ_VPRASANJA, t)) return { vrsta: "tipke", tipke: TIPKE_BREZ_VPRASANJA[t]! };
  const zavihek = /^(?:(?:pojdi|preklopi) na |go to |switch to )?(?:zavihek|tab) ([1-9])$/.exec(t);
  if (zavihek) return { vrsta: "tipke", tipke: `ctrl+${zavihek[1]}` };
  const okno = /^(?:(?:preklopi|pojdi) na okno|(?:switch|go) to (?:the )?window) (.{1,80})$/.exec(t) ?? /^(?:switch|go) to (?:the )?(?!(?:the|next|previous|last|other) )(.{1,80}) window$/.exec(t);
  if (okno) return { vrsta: "preklopi_okno", ime: okno[1]!, izrecno: true };
  const program = /^(?:preklopi na|switch to) (?:the )?(.{1,40})$/.exec(t);
  if (program) return { vrsta: "preklopi_okno", ime: program[1]!, izrecno: false };
  const raven = RAVEN.exec(t);
  if (raven) return Number(raven[1]) <= 100 ? { vrsta: "glasnost", dejanje: "nastavi", raven: Number(raven[1]) } : null;
  const zvok = GLASNOST.find(([, re]) => re.test(t));
  if (zvok) return { vrsta: "glasnost", dejanje: zvok[0] };
  const okno2 = OKNO.find(([, re]) => re.test(t));
  if (okno2) return { vrsta: "okno", dejanje: okno2[0] };
  const predvajaj = PREDVAJANJE.find(([, re]) => re.test(t));
  if (predvajaj) return { vrsta: "predvajanje", dejanje: predvajaj[0] };
  if (/^(?:zakleni (?:racunalnik|zaslon)|lock (?:the |my )?(?:computer|screen))$/.test(t)) return { vrsta: "zakleni" };
  const puscica = /^(?:pritisni|press) (?:the )?(?:puscico )?(levo|desno|gor|dol|left|right|up|down)(?: arrow)?(?: key| tipko)?$/.exec(t);
  if (puscica) return { vrsta: "tipke", tipke: PUSCICE[puscica[1]!]! };
  const pritisni = /^(?:pritisni|press) (.+)$/.exec(t);
  if (pritisni) {
    const k = tipkeIzBesedila(pritisni[1]!);
    return k ? { vrsta: "tipke", tipke: k } : null;
  }

  const drsi = /^(?:pomakni|premakni|drsi|scroll)(?: se)? (dol|navzdol|down|gor|navzgor|up)(?: (malo|se malo|a bit(?: more)?|a little(?: bit)?(?: more)?|more|again|\d{1,4}))?$/.exec(t);
  if (drsi) {
    const gor = /^(?:gor|navzgor|up)$/.test(drsi[1]!);
    const k = drsi[2];
    const dy = !k || k === "more" || k === "again" ? 600 : /^\d/.test(k) ? Number(k) : 200;
    if (!Number.isInteger(dy) || dy < 1 || dy > 3000) return null;
    return { vrsta: "drsi", dy: gor ? -dy : dy };
  }

  if (/^(?:pokazi|show|ostevilci)(?: (?:stevilke|numbers|elemente))?$/.test(t) && t !== "pokazi" && t !== "show") return { vrsta: "stevilke" };
  if (/^(?:skrij|hide)(?: the)? (?:stevilke|numbers)$/.test(t)) return { vrsta: "skrij_stevilke" };
  const st = /^(?:klikni|click)(?: (?:stevilko|st\.?|number))? (\d{1,3}|[a-z]+)$/.exec(t);
  if (st && (/^\d/.test(st[1]!) || Object.hasOwn(STEVILA, st[1]!))) {
    const n = /^\d/.test(st[1]!) ? Number(st[1]) : STEVILA[st[1]!]!;
    return n >= 1 && n <= 200 ? { vrsta: "klikni_st", st: n } : null;
  }
  // samo z besedo vloge (»klikni shrani« ostane modelu, kot »kje je«); stevilo brez vloge je ze obdelano zgoraj
  const poImenu = /^(?:klikni|click)(?: (?:na|on))? (?:the )?((?:gumb|povezav[ao]|polje|zavihek|button|link|field|menu|tab) .{1,70}|(?!the ).{1,70} (?:gumb|button|link|field))$/.exec(t);
  if (poImenu) return { vrsta: "klikni_ime", ime: poImenu[1]!.trim() };
  const pokazi = /^(?:pokazi na|point to|point at) (?:the )?(.{1,80})$/.exec(t);
  if (pokazi) return { vrsta: "pokazi", ime: pokazi[1]!.trim() };
  // 0.2.51 »kje je gumb X« / »where is the X button«: samo z besedo vloge (»kje je Ljubljana« je vprasanje za model);
  // brez »meni«, ker je tudi zaimek (»kje je meni najbližja lekarna«); neuspel lokalni ukaz NE gre modelu (asistent-pogovor)
  const kje = /^(?:pokazi,? )?(?:kje je|kje so|where is|where's) (?:the )?((?:gumb|povezava|polje|zavihek|button|link|field|menu|tab) .{1,70}|(?!the ).{1,70} (?:gumb|button|link|field|menu|tab))$/.exec(t);
  if (kje) return { vrsta: "pokazi", ime: kje[1]!.trim() };
  if (/^(?:klikni|klik|click)$/.test(t)) return { vrsta: "klik", gumb: 1, krat: 1 };
  if (/^(?:dvoklik|dvojni klik|dvakrat klikni|double[ -]click)$/.test(t)) return { vrsta: "klik", gumb: 1, krat: 2 };
  if (/^(?:desni klik|klikni desno|right[ -]click)$/.test(t)) return { vrsta: "klik", gumb: 3, krat: 1 };

  if (/^(?:(?:naredi |zajemi )?posnetek(?: zaslona)?|(?:take a |copy a )?screenshot)$/.test(t)) return { vrsta: "posnetek" };
  const snemaj = /^(?:snemaj|posnemi|record) (\d{1,2})(?: (?:s|sekund[ea]?|sekundi|seconds?))?$/.exec(t);
  if (snemaj) {
    const s = Number(snemaj[1]);
    return s >= 1 && s <= 15 ? { vrsta: "snemaj", sekund: s } : null;
  }

  // »odpri photopea«: spletna aplikacija, ki jo Lina pozna po imenu
  const aplikacija = /^(?:odpri|zazeni|open|launch)(?: mi| up)? (?:(?:spletno )?(?:stran|aplikacijo) |(?:the )?(?:website|web ?app|page|app) )?(.{2,40})$/.exec(t);
  const znana = aplikacija && aplikacijaPoImenu(aplikacija[1]!);
  if (znana) {
    // stran, ki ne dela več, ostane modelu: ta pove, kaj namesto nje
    const url = znana.zaprta ? null : urlZaOdpiranje(znana.naslov);
    return url ? { vrsta: "odpri_url", url } : null;
  }

  // »odpri example.com« / »open https://...«: en sam zeton; velike crke poti vzamemo iz izvirnika
  const splet = /^(?:odpri|open)(?: (?:stran|spletno stran|website|the website|page))? (\S+)$/.exec(t);
  if (splet && /[.:]/.test(splet[1]!)) {
    const izvirnik = surovo.split(/\s+/).map((w) => w.replace(/^["'»«„“]+|["'»«“”,.!?…]+$/g, "")).find((w) => w.toLowerCase() === splet[1]!.replace(/[.]+$/, ""));
    const url = izvirnik ? urlZaOdpiranje(izvirnik) : null;
    return url ? { vrsta: "odpri_url", url } : null;
  }
  const odpri = /^(?:odpri|open)(?: up)? (?:(?:moj[eiao]?|my|the) )?(?:(mapo|folder|aplikacijo|program|app) )?([a-z ]+?)(?: (?:(mapo|folder)|aplikacijo|program|app))?$/.exec(t);
  if (odpri) {
    const ime = odpri[2]!, mapa = odpri[3] !== undefined || odpri[1] === "mapo" || odpri[1] === "folder";
    const imena = mapa && Object.hasOwn(IMENA_MAP, ime) ? IMENA_MAP : IMENA;
    return Object.hasOwn(imena, ime) ? { vrsta: "odpri", kaj: imena[ime]! } : null;
  }
  return null;
}

/** Kaze na mesto, ne na ime elementa (»klikni tukaj«), ali pa imena ni (»click on«). */
const KAZALNO = /^(?:na|tu|tukaj|tam|sem|to|ta|on|the|here|there|it|this|that)$/;
/** Samo za lastnikov vnos (pogovor in ukazna vrstica): hitra glasovna pot razbira ze delni prepis ob premoru (»Tisje … mora biti glasba«), MCP in postopki pa teh oblik ne dobijo. */
export function razberiVPogovoru(vnos: string): LokalniUkaz | null {
  if (VPRASAJ.test(vnos)) return null;
  const t = govorjeno(vnos);
  if (/^(?:glasneje|louder)$/.test(t)) return { vrsta: "glasnost", dejanje: "zvisaj" };
  if (/^(?:tisje|quieter)$/.test(t)) return { vrsta: "glasnost", dejanje: "znizaj" };
  const odpri = /^(?:odpri|zazeni|open|launch)(?: mi| up)? (?:the )?((?:spletno )?stran |website |page )?(.+?)( website| page)?$/.exec(t);
  if (odpri && Object.hasOwn(STRANI, odpri[2]!)) {
    const url = STRANI[odpri[2]!]!;
    return odpri[1] || odpri[3] ? { vrsta: "odpri_url", url } : { vrsta: "odpri_program", ime: odpri[2]!, stran: url };
  }
  // zamisel: Freefall (MIT, 9c899c04) instant.py
  const klik = /^(?:pritisni|klikni|press|click)(?: (?:na|on))? (?:the )?[»„“"']?(?=.{1,60}$)(\S+(?: \S+){0,5})$/.exec(t);
  return klik && !KAZALNO.test(klik[1]!) && !/^(?:(?:stevilko|st\.?|number) )?\d+$/.test(klik[1]!) ? { vrsta: "klikni_ime", ime: klik[1]!, golo: true } : null;
}

/**
 * »Razveljavi zadnje« (razveljavi-zapis.server.ts): namenoma NI LokalniUkaz - tega razbirajo tudi MCP, povezava OS, postopki in ukazna
 * vrstica, datoteke pa sme obnoviti samo lastnik v pogovoru. »Razveljavi vnos« ostane Ctrl+Z.
 */
export const jeRazveljaviZadnje = (vnos: string): boolean =>
  /^(?:razveljavi zadnj(?:e|i (?:zapis|premik)(?: datoteke?)?|o spremembo|o datoteko)|undo (?:the )?last(?: (?:change|file|(?:file )?(?:write|move)))?)$/.test(govorjeno(vnos));
/** Vrsta dejanja, ki jo stavek za razveljavitev imenuje (besedi z gumbov na kartici naloge); druge vrste Lina ne razveljavi brez vprasanja. */
export const imenovanaVrsta = (vnos: string): "premik" | "zapis" | undefined => {
  const beseda = /\b(?:(premik|move)|zapis|write)\b/.exec(govorjeno(vnos));
  return beseda ? (beseda[1] ? "premik" : "zapis") : undefined;
};

/** Ponovljivi ukazi za »še enkrat«: drsenje ter povecava in zavihek naprej/nazaj; nikoli vpis, klik ali tipke, ki kaj zaprejo ali odprejo. */
const PONOVLJIVE_TIPKE = /^ctrl\+(?:plus|minus|Tab|shift\+Tab)$/;
type Ponovljiv = Extract<LokalniUkaz, { vrsta: "drsi" | "tipke" }>;

/**
 * Stanje za »še malo« (OpenSky »a little more«, samo drsenje) in »še enkrat« / »again« (zadnji ponovljivi ukaz): samo 15 s po uspesni
 * izvedbi; vsak drug vnos ga pozabi. Golo »še« ni ukaz (v klepetu pomeni kaj drugega).
 */
export class LokalniUkazi {
  private prejsnje: { cas: number; ukaz: Ponovljiv } | null = null;
  private readonly zdaj: () => number;
  constructor(zdaj: () => number = () => performance.now()) {
    this.zdaj = zdaj;
  }
  razberi(vnos: string): LokalniUkaz | null {
    const p = this.prejsnje;
    this.prejsnje = null;
    if (p && this.zdaj() - p.cas < 15_000) {
      const t = govorjeno(vnos);
      if (p.ukaz.vrsta === "drsi" && /^(?:se malo|a little more|a bit more|scroll a little more)$/.test(t)) return { vrsta: "drsi", dy: Math.sign(p.ukaz.dy) * 200 };
      if (/^(?:se enkrat|again|once more)$/.test(t)) return { ...p.ukaz };
    }
    return razberiLokalniUkaz(vnos);
  }
  /** Pred vsako izvedbo: tudi ukaz, ki ni prisel skozi razberi (»da« za klik, postopek, odjemalec MCP), prejsnjega pozabi. */
  pozabi(): void {
    this.prejsnje = null;
  }
  /** Po uspesni izvedbi; neponovljiv ukaz (vpis, klik, druge tipke) prejsnjega pozabi, tudi ce ni prisel skozi razberi. */
  izvedeno(u: LokalniUkaz): void {
    const ponovljiv = (u.vrsta === "drsi" && u.dy !== 0) || (u.vrsta === "tipke" && PONOVLJIVE_TIPKE.test(u.tipke));
    this.prejsnje = ponovljiv ? { cas: this.zdaj(), ukaz: u as Ponovljiv } : null;
  }
}

/** Tipke brez posledic za vsebino (premik, zavihki, povecava, iskanje): samo te gredo po hitri glasovni poti. */
const VARNE_TIPKE = /^(?:Escape|Next|Prior|Home|End|Left|Right|Up|Down|ctrl\+(?:Tab|shift\+Tab|[1-9]|Home|End|plus|minus|0|t|l|f)|alt\+(?:Left|Right|Tab))$/;
/**
 * Hitra glasovna pot (OpenSky fast voice): okoliski zvok ali napacen prepis ne sme vpisati besedila, zagnati postopka, klikniti,
 * posneti ali snemati (glasnost sme samo znizati ali utisati, predvajanje samo ustaviti) - taki ukazi gredo po obicajni poti pogovora (prepis ponudnika).
 */
export function varenZaGlas(u: LokalniUkaz | null): boolean {
  if (!u) return false;
  if (u.vrsta === "drsi" || u.vrsta === "stevilke" || u.vrsta === "skrij_stevilke") return true;
  if (u.vrsta === "glasnost") return u.dejanje === "znizaj" || u.dejanje === "utisaj";
  if (u.vrsta === "predvajanje") return u.dejanje === "premor";
  return u.vrsta === "tipke" && VARNE_TIPKE.test(u.tipke);
}
