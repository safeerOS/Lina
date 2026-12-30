/**
 * Mapa, ki jo je lastnik povedal v ukazu: s potjo (~/Slike stare) ali po imenu v sklonu (»v Prejetem«). Zaprti svet: povedana mapa je ena
 * od dovoljenih, sicer Lina vprasa; krajsa, istoimenska ali njena lastna mapa je nikoli tiho ne nadomesti.
 */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { DATOTEKA_STANJA } from "./claude-naloge.server.ts";
import { MASILA, OSEBKI_EN, PODREDNI, PREDLOGI, PRISLOV, UKAZI_EN, VPRASALNICE, ZNANE_STVARI, oblika } from "./ponavljanje-besede.ts";
import { jeAngleski } from "./ponavljanje-cas.ts";
import { razdalja } from "./ponavljanje-sled.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { readJsonFile } from "./store.server.ts";

const osnovno = (t: string): string => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** Primerjava imen na disku: brez velikosti crk in stresic, »-« in »_« sta presledek; dolzina besedila ostane ista. */
const zlozeno = (t: string): string => osnovno(t).replace(/[_-]/g, " ");
const brezNaslovov = (t: string): string => t.replace(/(?<![\p{L}\d])file:\/\/(?=\/)/giu, "").replace(/(?<![\p{L}\d])[a-z][a-z\d+.-]{1,20}:\/\/\S+/giu, " ");
const besede = (t: string): RegExpExecArray[] => [...t.matchAll(/[\p{L}\p{N}_-]+/gu)];
const vsebina = (mapa: string, samoMape = false): string[] => {
  try {
    return readdirSync(mapa, { withFileTypes: true }).filter((e) => !samoMape || (!e.name.startsWith(".") && (e.isDirectory() || e.isSymbolicLink()))).map((e) => e.name);
  } catch {
    return [];
  }
};

/** Kanonicna pot, tudi ko njen konec se ne obstaja (»~/Dokumenti/nova.csv« ob povezavi ~/Dokumenti). */
export function kanonicno(pot: string): string {
  if (!path.isAbsolute(pot) || pot.length > 4096) return pot; // daljse poti na disku ni; branje vsake nadmape bi bilo kvadratno
  for (let nad = pot, rep = ""; ; rep = path.join(path.basename(nad), rep), nad = path.dirname(nad)) {
    try {
      return path.join(realpathSync(nad), rep);
    } catch {
      if (path.dirname(nad) === nad) return pot;
    }
  }
}

const KRAJ = /^(?:v|iz|into|from)$/;
const BESEDA_MAPA = /^(?:map(?:a|e|i|o|ah)|imenik\p{L}*|direktorij\p{L}*|projekt(?:a|u|om)?|project|repo(?:j\p{L}*|zitorij\p{L}*|sitor(?:y|ies))?|folders?|director(?:y|ies))$/u;
/** Z veliko zacetnico sredi povedi je glagol samo slovenski velelnik: »the folder Reports« je ime. */
const jeGlagol = (w: string, en: boolean): boolean => {
  const o = oblika(osnovno(w), w.toLowerCase());
  return /^\p{Lu}\p{Ll}/u.test(w) ? o === "u" || o === "d" : (en && UKAZI_EN.has(osnovno(w))) || o !== "";
};
/** Beseda, ki ne more biti del imena mape: predlog, veznik, zaimek, prislov ali glagol. »stare«, »nove«, »backup« in »2020« so lahko ime. */
function niIme(w: string, en: boolean): boolean {
  const o = osnovno(w);
  return [PREDLOGI, MASILA, VPRASALNICE, PODREDNI, OSEBKI_EN].some((m) => m.has(o)) || (PRISLOV.test(o) && !/^nov/.test(o)) || BESEDA_MAPA.test(o) || (en && /ly$/.test(o))
    || /^(?:vsak\p{L}*|kater\p{L}*|vse(?:h|m|mi)|da|ze|danes|jutri|vceraj|lani|letos|zased\p{L}*|lezi(?:jo)?|hrani(?:jo)?|preseg\p{L}*|all|every|each|any|only|except|excluding|but|not|without|again|today|contains|uses|takes)$/u.test(o) || jeGlagol(w, en);
}
/** »razen v Slikah«, »ne brisi v ~/Slike«: imenovana mapa ni tista, v kateri naj dela. */
const ZANIKANO = /(?<!\p{L})(?:razen|izven|ne|nikar|brez|except|not|without|don't|never)(?:[ \t]+[\p{L}\d]+){0,3}[ \t]+["'»„“]?$/iu;
/** »gumb ne dela in popravi ~/x«: veznik pred dovršnim velelnikom začne nov ukaz (prepoved je nedovršna: »ne popravljaj«), zato »ne« pred njim zanj ne velja. */
export const NOV_UKAZ = /(?<!\p{L})(?:in|ter|zato|nato|potem)[ \t]+(?=(?:(?:ga|jo|jih|to|vse|prosim)[ \t]+)?(?:popravi|spremeni|shrani|zapi[sš]i|prepi[sš]i)(?:te)?(?!\p{L}))/giu;
const jeZanikano = (pred: string): boolean => ZANIKANO.test(pred.slice([...pred.matchAll(NOV_UKAZ)].at(-1)?.index ?? 0));

const NAREKOVAJI: Readonly<Record<string, string>> = { '"': '"', "'": "'", "`": "`", "»": "«", "«": "»", "„": "“”", "“": "”" };
/** »v mapi "moje stvari"«, »folder named Reports«: beseda, za katero stoji ime mape, in ime (2: v narekovajih, 3: beseda, 4: »the Reports folder«). */
const UVOD_MAPE = /(?<!\p{L})(map(?:a|e|i|o|ah)|imenik\p{L}*|direktorij\p{L}*|folder|directory)[ \t]+(?:z imenom[ \t]+|named[ \t]+|called[ \t]+)?/u;
const IME_MAPE = /(?:["'»„“`]([^"'«»“”„`\n]{1,60})["'«”“`]|([\p{L}\p{N}][\p{L}\p{N}_-]*))|(?<=\bthe[ \t]+)(\p{Lu}[\p{L}\p{N}_-]*)[ \t]+(?:folder|directory)\b/u;
const MAPA_Z_IMENOM = new RegExp(UVOD_MAPE.source + IME_MAPE.source, "gu");
/** Ime mape v narekovajih tik za besedo mapa: kot IME_MAPE (do 60 znakov, zaprto v vrstici) in brez »/« ali »~« - narekovan opis s potjo (»folder "that reads ~/a"«) ostane opis. */
const MAPA_V_NAREKOVAJIH = new RegExp(`${UVOD_MAPE.source}["'»„“\`]([^"'«»“”„\`\n/~]{1,60})(?=["'«”“\`])`, "gu");
/**
 * Mesto zakljucnega narekovaja pred mejo, samo za razponiPoti (ali je veznik del imena): prvi. Enojni, ki mu sledi crka, je apostrof v imenu
 * (»'/srv/x'da y/nova'«): zakljuci tisti pred presledkom, locilom ali koncem, razen ce se vmes za presledkom zacne nova pot ali narekovaj.
 * poti() tega ne uporablja: tam bi zlitje dveh poti skrilo drugo (prepovedano) mapo. najdi: prvo mesto vzorca od danega mesta naprej ali Infinity.
 */
function konecNarekovaja(najdi: (vzorec: string, od: number) => number, od: number, zapri: string, meja: number): number | undefined {
  const prvi = najdi(`[${zapri}]`, od);
  if (prvi >= meja) return undefined;
  if (zapri !== "'" || najdi("'(?=\\p{L})", prvi) !== prvi) return prvi;
  const pravi = najdi("'(?![^\\s.,;:!?)\\]])", prvi);
  return pravi < meja && najdi("(?<=\\s)(?:['/~$]|\\.\\.\\/|[A-Za-z]:\\\\|[A-Za-z][A-Za-z\\d+.-]{1,20}:\\/\\/)", prvi) > pravi ? pravi : prvi;
}
const ZACETEK_POTI = /(?<![^\s("'»«„“`:=[])(?:~(?=[\s/]|$)|~[a-z_][\w.-]*(?=\/)|\$HOME(?!\w)|\$\{HOME\}|\.\.(?=\/)|[a-z]:(?=\\)|(?=\/[^\s/]))/giu;
/** Vec omemb poti ali map ni ukaz, ki bi ga lahko zanesljivo razbrala: vprasanje (in meja za cas branja). */
const NAJVEC_KRAJEV = 100;
/** Besedilo pred omembo, kolikor ga preverbe potrebujejo; vse do zacetka bi bilo pri dolgem besedilu kvadratno. */
const predOmembo = (b: string, i: number): string => b.slice(Math.max(0, i - 400), i);
const LOCILO_POTI = path.sep === "\\" ? /^[\\/]+/ : /^\/+/;
const LOCILA = /[.,;:!?\]]+$/;

/** Beseda tik za imenom ali potjo, ki je lahko njegov konec (»Slike stare«); pot: ime se z njo nadaljuje (»Slike stare/a.py«). Primerjava (»starejše od«) ni. */
function nadaljevanje(rep: string, en: boolean): { beseda: string; pot: boolean } | undefined {
  const [, w, posevnica] = /^[ \t]+([\p{L}\p{N}][^\s"'«»“”„`()\\/]*)([\\/]?)/u.exec(rep) ?? [];
  const beseda = w?.replace(LOCILA, "");
  return !beseda || (niIme(beseda, en) && !(posevnica && BESEDA_MAPA.test(osnovno(beseda)))) || /^\s+\S+\s+(?:od|kot|kakor|than)(?!\p{L})/u.test(rep) ? undefined : { beseda, pot: posevnica !== "" };
}

/** Vnosi mape (in vpisane mape v njej), s katerimi se besedilo zacne do meje besede, od najdaljsega: »slike stare in ...« je Slike stare. */
function vnosi(nad: string, besedilo: string, vNarekovajih: boolean, vpisane: readonly string[], prebrane: Map<string, Array<[string, string]>>): string[] {
  const t = zlozeno(besedilo.slice(0, 300)); // ime na disku ima najvec 255 znakov
  const meja = vNarekovajih ? /^(?:$|[\\/])/ : /^(?:$|[ \t\\/"'«»“”`)\]]|[.,;:!?]+(?:\s|$))/;
  const imena = prebrane.get(nad) ?? [...vsebina(nad), ...vpisane.filter((v) => path.dirname(v) === nad).map((v) => path.basename(v))].map((ime): [string, string] => [ime, zlozeno(ime)]);
  prebrane.set(nad, imena);
  return imena.filter(([ime, zl]) => t.startsWith(zl) && meja.test(besedilo.slice(ime.normalize("NFC").length))).map(([ime]) => ime)
    .sort((x, y) => y.length - x.length || Number(besedilo.startsWith(y)) - Number(besedilo.startsWith(x)))
    .filter((ime, i, vsi) => i === 0 || ime.length < vsi[i - 1]!.length);
}

/** Glagol in predlog tik pred potjo (»ustvari v ~/Dokumenti datoteko«): kar sledi poti, je predmet, ne konec imena. */
function predmetSledi(pred: string, en: boolean): boolean {
  const w = besede(pred.split(/[.!?;:\n]/).at(-1)!).map(([b]) => b);
  const vseh = w.length;
  while (w.length && !jeGlagol(w.at(-1)!, en) && niIme(w.at(-1)!, en)) w.pop();
  return w.length > 0 && w.length < vseh && jeGlagol(w.at(-1)!, en);
}

type ZapisanaPot = { pot: string; od: number; do: number; /** Druga pot, ki jo stavek lahko pomeni (»v ~/Slike stare datoteke ...«). */ ali?: string };
/**
 * Poti, ki jih je lastnik zapisal (~/x, /srv/x, $HOME/x, file:///x), v absolutni obliki. Naslov URL ni pot. V narekovajih seze pot do
 * zakljucnega, brez njih pa po diskovnih imenih cez presledke. Pot, ki je ni mogoce razresiti (~drugi/x, ../x, C:\\x), ostane, kot je: v
 * nobeni dovoljeni mapi ni. shortcut: branje map je sinhrono; mrtva omrezna mapa v ukazu ustavi Lino do izteka, takrat preidi na async.
 */
function poti(b: string, dom: string, vpisane: readonly string[]): ZapisanaPot[] {
  const izid: ZapisanaPot[] = [];
  const en = jeAngleski(b);
  const prebrane = new Map<string, Array<[string, string]>>(); // vsaka mapa se prebere enkrat
  let konec = 0;
  for (const m of b.matchAll(ZACETEK_POTI)) {
    if (m.index < konec) continue;
    if (izid.length > NAJVEC_KRAJEV) break;
    const vrstica = b.slice(m.index + m[0].length).split("\n", 1)[0]!;
    const zapri = NAREKOVAJI[b[m.index - 1] ?? ""];
    const doKonca = zapri ? vrstica.search(new RegExp(`[${zapri}]`, "u")) : -1; // vedno prvi: z apostrofom v imenu (konecNarekovaja) bi se dve poti zlili v eno
    const cela = doKonca >= 0;
    let rep = cela ? vrstica.slice(0, doKonca) : vrstica;
    const dolzina = rep.length;
    const pogon = path.sep === "\\" && /^[a-z]:$/i.test(m[0]);
    const koren = m[0] === "" ? path.sep : pogon ? `${m[0]}\\` : /^(?:~|\$.*)$/.test(m[0]) ? dom : null;
    let pot = koren ?? m[0];
    let krajsa: string | undefined;
    let naDisku = koren !== null;
    while (koren === null || LOCILO_POTI.test(rep)) {
      if (koren !== null) rep = rep.replace(LOCILO_POTI, "");
      const [ime, krajse] = koren === null ? [] : vnosi(pot, rep, cela, vpisane, prebrane);
      if (ime === undefined) {
        const novo = cela ? rep : /^[^ \t"'«»“”`)]*/u.exec(rep)![0];
        const cisto = cela ? novo : novo.replace(LOCILA, "");
        rep = rep.slice(cisto.length);
        if (cisto) naDisku = false;
        krajsa = undefined; // »~/Slike stare/nova«: posevnica za imenom pove, da je mapa daljsa
        pot = koren === null ? pot + cisto : path.join(pot, cisto);
        break;
      }
      krajsa = krajse && path.join(pot, krajse);
      pot = path.join(pot, ime);
      rep = rep.slice(ime.normalize("NFC").length);
    }
    // za potjo je beseda, ki je lahko se del imena: pomen je dvoumen, ce obstaja tudi krajsa ali ce je beseda ostala brez pomena
    const za = cela ? undefined : nadaljevanje(rep, en);
    const ali = za && (krajsa ?? (za.pot || (naDisku && !lstatSync(pot, { throwIfNoEntry: false })?.isFile() && !predmetSledi(predOmembo(b, m.index), en)) ? `${pot} ${za.beseda}` : undefined));
    const lep = (p: string): string => p.replace(/\u00a0/g, " ").replace(/(.)[\\/]$/, "$1");
    konec = m.index + m[0].length + dolzina - rep.length;
    izid.push({ pot: lep(pot), od: m.index, do: konec, ...(ali ? { ali: lep(ali) } : {}) });
  }
  return izid;
}
/** »ukaz /start«, »stran /kontakt«: naslov v programu. Pot je, ce je vrhnja mapa na disku ali ce je pred njo kraj, mapa ali glagol (razen »dodaj /x«). */
const brezStrani = (t: string): string => t.replace(/(?<=([\p{L}\d-]+)[ \t]+)\/([\p{L}\d_.-]+)(?:\/[\p{L}\d_.:{}-]*)*/gu, (cela: string, prej: string, vrh: string) =>
  existsSync(path.sep + vrh) || KRAJ.test(osnovno(prej)) || BESEDA_MAPA.test(osnovno(prej)) || (jeGlagol(prej, true) && !/^(?:dodaj|ustvari|naredi|napi[sš]i|add|create|make|write)$/iu.test(prej)) ? cela : " ".repeat(cela.length));
/** Enotno besedilo za obe branji: »\\ « je presledek v imenu (nedeljivi presledek ga loci od konca poti); izbrana pot velja namesto prvotnih. */
const pripravi = (cilj: string, dom: string): string => {
  const c = brezNaslovov(cilj.normalize("NFC")).replace(/\\ /g, "\u00a0");
  return /\[Izbrana pot: ([^\n]+)\]/u.exec(c)?.[1] ?? odDoma(brezStrani(c), dom);
};
/** »popravi Dokumenti/pismo.txt« pove ~/Dokumenti/pismo.txt: mapa je v domači, cilj je na disku ali datoteka v splošni mapi. »Slike/Dokumenti« (ali) ostane besedilo. */
const odDoma = (t: string, dom: string): string => t.replace(/(?<![\p{L}\p{N}/\\~.@:_-])(\p{L}[\p{L}\p{N}_-]*)\/[^\s"'«»“”`()]+/gu, (cela: string, vrh: string) => {
  const pot = path.join(dom, cela.replace(LOCILA, ""));
  return existsSync(pot) || (SPLOSNE_MAPE.includes(vrh) && existsSync(path.join(dom, vrh)) && /\.[A-Za-z0-9]{1,8}$/.test(pot)) ? `~/${cela}` : cela;
});
export const zapisanePoti = (cilj: string, dom: string, vpisane: readonly string[] = []): string[] => poti(pripravi(cilj, dom), dom, vpisane).map((p) => p.pot);

/** Sklonske koncnice po zadnji crki: Dokumenti -> Dokumentih, Slike stare -> Slikah starih, Prejeto -> Prejetem, Skupna -> Skupni. */
const SKLONI: Readonly<Record<string, readonly string[]>> = {
  i: ["e", "ov", "ev", "om", "ih"], e: ["", "am", "ah", "ami", "a", "u", "em", "ih"], o: ["a", "u", "em", "om", "ega", "emu", "im", "ih"], a: ["e", "i", "o"],
};
function oblikeImena(beseda: string): ReadonlySet<string> {
  const o = osnovno(beseda);
  const koncnice = o.length > 3 ? SKLONI[o.at(-1)!] : undefined;
  if (koncnice) return new Set([o, ...koncnice.map((k) => o.slice(0, -1) + k)]);
  const osnove = /e[^aeiou]$/.test(o) ? [o, o.slice(0, -2) + o.at(-1)!] : [o]; // Zvezek -> v Zvezku
  return new Set([o, ...osnove.flatMap((x) => ["a", "u", "om", "em"].map((k) => x + k))]);
}

/**
 * moc: 3 »v mapi X« in »v Računih« za podmapo dovoljene, 2 »v X« pred glagolom, predlogom ali koncem in sestavljeno ime (»Moji računi«), 1 velika zacetnica sredi povedi.
 * dalje: beseda, s katero je ime lahko daljse (»Slike stare«, »Slikah starih«, »Slike 2020«), ne predmet (»ustvari v Slike datoteko«).
 */
type Omemba = { od: number; do: number; tocno: boolean; moc: 1 | 2 | 3; pred: string; dalje?: string };
/** Najmocnejsa omemba imena mape; »napiši dokument o prejetih slikah«, »v dokumentih stranke«, »Slike.xlsx« in nagovor »Lina, ...« niso omembe. `osn`: osnovno() besed `z`, enkrat za vse mape. */
function omemba(b: string, z: readonly RegExpExecArray[], osn: readonly string[], ime: string, en: boolean, podmapa: boolean): Omemba | null {
  const deli = besede(ime).map(([d]) => d);
  const oblike = deli.map(oblikeImena);
  let naj: Omemba | null = null;
  for (let i = 0; deli.length && i + deli.length <= z.length; i++) {
    if (!oblike.every((o, k) => o.has(osn[i + k]!))) continue;
    const zadnja = z[i + deli.length - 1]!;
    const pred = predOmembo(b, z[i]!.index);
    const rep = b.slice(zadnja.index + zadnja[0].length);
    if (/[,;:!?\n"»«]/.test(b.slice(z[i]!.index, zadnja.index)) || /[/\\.@]$/.test(pred) || /^\.[\p{L}\p{N}]/u.test(rep)) continue;
    let k = i - 1;
    while (/^(?:my|the|moj\p{L}{0,3}|svoj\p{L}{0,3})$/u.test(osn[k] ?? "")) k--;
    const prej = osn[k] ?? "";
    const zacetek = !/[^\s("'»„“]/u.test(pred) || /[.!?:\n]\s*[("'»„“]?$/u.test(pred);
    const velika = [z[i]![0], ime].every((x) => /^\p{Lu}/u.test(x)) && !zacetek && osnovno(ime) !== "lina";
    const kraj = KRAJ.test(prej) || (/^(?:na|on|onto|to)$/.test(prej) && /^(?:namizj|desktop)/.test(osnovno(ime))) || (prej === "in" && en);
    // »daj mi na namizje datoteko racun.pdf«: namizje je eno, beseda za njim ni del imena
    const za = kraj && /^namizj/.test(osnovno(ime)) ? undefined : nadaljevanje(rep, en);
    const moc = BESEDA_MAPA.test(prej) || /^(?:imenom|named|called)$/.test(prej) || /^[ \t]+(?:folder|directory)(?!\p{L})/iu.test(rep) || (podmapa && kraj && !zacetek && /^\p{Lu}/u.test(z[i]![0])) ? 3
      : /[^\p{L}]/u.test(ime) || (kraj && !za) ? 2
      : velika && !/^(?:za|o|s|z|for|about|with)$/.test(prej) ? 1 : 0;
    if (!moc || moc <= (naj?.moc ?? 0)) continue;
    const tocno = deli.every((d, k) => osnovno(d) === osn[i + k]);
    const predmet = predmetSledi(pred, en);
    const dalje = za && (za.pot || /^(?:\d|\p{Lu}\p{Ll})/u.test(za.beseda) || (tocno && !predmet)
      || (osnovno(zadnja[0]).at(-1) === osnovno(za.beseda).at(-1) && !(predmet && ZNANE_STVARI.test(osnovno(za.beseda))))) ? za.beseda : undefined;
    naj = { od: i, do: i + deli.length, tocno, moc, pred, dalje };
  }
  return naj;
}

/**
 * Mape s seznama in splošne mape (Slike, Dokumenti …), ki jih besedilo pove s predlogom ali besedo »mapa«, tudi ko zaradi besed za njimi ni jasno, ali je ime
 * daljše (»skopiraj v slike počakal bom«). Samo meja, v kateri naloga sme brati in vprašati model, ali je korak naročen; pomena ne pove.
 */
export function omenjeneMape(besedilo: string, dovoljene: readonly string[], dom: string): string[] {
  // »~/Dokumenti/pismo.txt« pove datoteko, ne mape
  const b = pripravi(besedilo, dom), z = besede(b).map((m) => (/[\\/]/.test(b[m.index - 1] ?? "") || /^[\\/]/.test(b.slice(m.index + m[0].length)) ? "" : osnovno(m[0])));
  const splosne = SPLOSNE_MAPE.map((i) => path.join(dom, i)).filter((p) => existsSync(p));
  const imena = [...[...dovoljene, ...splosne].map((d) => [path.basename(d), d] as const), ...[...druga_imena(dom)].map(([ime, pot]) => [path.basename(ime), pot] as const)];
  const predlog = jeAngleski(b) ? /^(?:in|of|to|into|from|under)$/ : /^(?:v|iz|med|pod|into|from|to)$/; // slovenski »in« je veznik, »na slikah« pa ne mapa
  const naMapi = (w: string, ime: string): boolean => /^(?:na|on|onto)$/.test(w) && /^(?:namizj|desktop)/.test(osnovno(ime));
  return [...new Set(imena.filter(([ime]) => {
    const oblike = besede(ime).map(([d]) => oblikeImena(d));
    return oblike.length > 0 && z.some((w, i) => (predlog.test(w) || BESEDA_MAPA.test(w) || naMapi(w, ime)) && oblike.every((o, k) => o.has(z[i + 1 + k] ?? "")));
  }).map(([, pot]) => kanonicno(pot)))];
}

/** Mape, ki jih ima vsak racunalnik: omenjena je povedana mapa, tudi ko je ni. */
const SPLOSNE: Readonly<Record<string, readonly string[]>> = {
  DESKTOP: ["Namizje", "Desktop"], DOWNLOAD: ["Prenosi", "Prejeto", "Prejemi", "Downloads"], DOCUMENTS: ["Dokumenti", "Documents"],
  PICTURES: ["Slike", "Pictures"], MUSIC: ["Glasba", "Music"], VIDEOS: ["Videi", "Video", "Videoposnetki", "Videos"],
};
const SPLOSNE_MAPE = Object.values(SPLOSNE).flat();
/** Ime splošne mape, ki je na tem disku ni -> prava mapa: po ~/.config/user-dirs.dirs, sicer edina, ki pod katerim od teh imen obstaja. */
function druga_imena(dom: string): Map<string, string> {
  let xdg = "";
  try { xdg = readFileSync(path.join(dom, ".config", "user-dirs.dirs"), "utf8").slice(0, 10_000); } catch { /* ni datoteke (Windows, nov uporabnik) */ }
  const izid = new Map<string, string>();
  for (const [kljuc, imena] of Object.entries(SPLOSNE)) {
    const zapisana = new RegExp(`^XDG_${kljuc}_DIR="\\$HOME/([^"\n]+)"`, "m").exec(xdg)?.[1];
    const so = imena.map((i) => path.join(dom, i)).filter((p) => existsSync(p));
    const pot = zapisana && path.join(dom, zapisana, ".");
    const prava = pot && pot !== dom && existsSync(pot) ? pot : so.length === 1 ? so[0] : undefined;
    if (prava) for (const i of imena) if (!so.includes(path.join(dom, i))) izid.set(path.join(dom, i), prava);
  }
  return izid;
}
/** Ime za tem je ime nove mape, ce je se ni (»ustvari mapo Računi«, »premakni dvojnike v mapo Dvojniki«, »v novi mapi Poročila«); »v mapi X« in »iz mape X« pomenita obstojeco. */
const NOVA_MAPA = new RegExp("(?<!\\p{L})(?:(?:ustvari|naredi|dodaj|shrani|pripravi|zapi[sš]i|premakni|prestavi|razporedi|razvrsti|zlo[zž]i)(?:[ \\t]+[\\p{L}\\d-]+){0,3}[ \\t]+(?<!(?:iz|od)[ \\t]+)(?:map[oe]|imenik|direktorij)"
  + "|nov\\p{L}{1,3}[ \\t]+(?:map|imenik|direktorij)\\p{L}*|(?:create|make|new|add)(?:[ \\t]+(?:an?|the|new)){0,2}[ \\t]+(?:folder|directory)|(?:to|into)[ \\t]+(?:an?|the)[ \\t]+(?:new[ \\t]+)?(?:folder|directory))"
  + "[ \\t]+(?:named[ \\t]+|called[ \\t]+|z imenom[ \\t]+)?[\"'»„“]?$", "iu");
/** »v Računih«, »v mapi računi«: podmape druge ravni se berejo samo, ko jih ukaz lahko imenuje. */
const IMENUJE_PODMAPO = /(?<!\p{L})(?:[vV]|[iI]z|[iI]n|[iI]nto|[fF]rom)[ \t]+["'»„“]?\p{Lu}|(?<!\p{L})(?:map\p{L}|imenik|direktorij|folder|director)/u;
/** Podmape dovoljene mape, z drugo ravnjo ali brez nje; povezav ne odpre. shortcut: najvec 200 podmap prve ravni, vec jih potrebuje kazalo map. */
function podmape(d: string, druga: boolean): string[] {
  const prva = vsebina(d, true).map((i) => path.join(d, i));
  const mapa = (p: string): boolean => { try { return lstatSync(p).isDirectory(); } catch { return false; } };
  return druga ? [...prva, ...prva.slice(0, 200).filter(mapa).flatMap((p) => vsebina(p, true).map((i) => path.join(p, i)))] : prva;
}
/** Delovno kopijo mape, ki ni med dovoljenimi, sme Lina narediti ze zato, ker jo je lastnik imenoval (mapa-iz-ukaza.server.ts). */
const KOPIJA = /(?<!\p{L})(?:kopi\p{L}+|copy|copies|clone|kloniraj)(?!\p{L})/iu;
const V_MAPO = /(?<!\p{L})(?:v|na|to|into|on|onto)[ \t]+(?:map\p{L}+[ \t]+|(?:the|my|moj\p{L}{0,3}|svoj\p{L}{0,3})[ \t]+)?["'»„“]?$/iu;

/**
 * mapa: dovoljena mapa, v kateri je povedana; null = v nobeni. vprasaj: naloga se brez odgovora ne sme zaceti (mape ni med dovoljenimi, enakih
 * je vec, pot je dvoumna). Zapisana pot, ki obstaja zunaj dovoljenih (/etc/hosts), ni vprasanje: mejo preverijo orodja. izvzeta: »razen v Slikah«.
 * pot: prav ta mapa na disku, ko je povedana po imenu (mapa je lahko njena nadmapa).
 */
export type PovedanaMapa = { mapa: string | null; ime: string; vprasaj?: "neznana" | "enake" | "dvoumna" | "prevec"; moznosti?: string[]; izvzeta?: true; pot?: string; /** Od tod naročilo kopira: ni delovna mapa naloge in ni vprašanje. */ vir?: true };
export const povedaneMape = (cilj: string, dovoljene: readonly string[], dom: string, vpisane: readonly string[] = []): PovedanaMapa[] =>
  krajiVBesedilu(cilj, dovoljene, dom, vpisane).kraji.flatMap(({ od: _od, do: _do, vir, ...p }) => (vir ? [] : [p]));
/** Iste mape z mestom v pripravljenem besedilu `b`: dovoljenje-iz-narocila.server.ts bere, kaj naj Lina s krajem naredi. */
export function krajiVBesedilu(cilj: string, dovoljene: readonly string[], dom: string, vpisane: readonly string[] = []): { b: string; kraji: Array<PovedanaMapa & { od: number; do: number }> } {
  const b = pripravi(cilj, dom);
  const dovoljenaZa = (p: string): string | null => {
    const k = kanonicno(p);
    return path.isAbsolute(k) ? (dovoljene.filter((m) => znotrajPoti(m, k, true)).sort((x, y) => y.length - x.length)[0] ?? null) : null;
  };
  const obstaja = (p: string): boolean => path.isAbsolute(p) && existsSync(p);
  // datoteke se ni, mapa zanjo pa je; »~/Prejto« (tipkarska napaka) nima svoje mape
  const razresljiva = (p: string): boolean => obstaja(p) || (obstaja(path.dirname(p)) && ![dom, path.parse(p).root].includes(path.dirname(p)));
  const lastna = path.join(dom, "Lina-naloge");
  const zapisane = poti(b, dom, vpisane);
  const prevec = (): { b: string; kraji: Array<PovedanaMapa & { od: number; do: number }> } => ({ b, kraji: [{ mapa: null, ime: "", vprasaj: "prevec", od: 0, do: b.length }] });
  if (zapisane.length > NAJVEC_KRAJEV) return prevec();
  if (zapisane.length) {
    const vse = zapisane.map(({ pot, od, do: konec, ali }): PovedanaMapa & { naslov?: boolean; od: number; do: number } => {
      const m = { od, do: konec };
      if (jeZanikano(predOmembo(b, od))) return { ...m, mapa: null, ime: pot, izvzeta: true };
      const mapa = dovoljenaZa(pot);
      if (ali && (dovoljenaZa(ali) !== mapa || (!mapa && !obstaja(pot)))) return { ...m, mapa: null, ime: pot, vprasaj: "dvoumna", moznosti: [pot, ali] };
      if (mapa || razresljiva(pot) || znotrajPoti(lastna, pot, true)) return { ...m, mapa, ime: pot };
      return { ...m, mapa, ime: pot, vprasaj: "neznana", naslov: path.isAbsolute(pot) && !existsSync(pot.split(path.sep).slice(0, 2).join(path.sep)) };
    });
    // »v /api/users dodaj preverjanje v ~/projekti/stran«: mapa je povedana, /api je naslov v programu
    return { b, kraji: vse.some((p) => p.mapa) ? vse.filter((p) => !p.naslov) : vse };
  }

  const z = besede(b);
  const osn = z.map(([w]) => osnovno(w));
  const en = jeAngleski(b);
  // najmanjsa moc omembe: 1 mapa s seznama, 2 sosednja (pove, da je ime daljse ali da mapa ni dovoljena) ali splosna, ki je ni, 3 podmapa dovoljene
  const prag = new Map<string, number>(dovoljene.flatMap((d) => podmape(d, IMENUJE_PODMAPO.test(b))).map((p): [string, number] => [p, 3]));
  const naSeznamu = new Set([...vpisane, ...dovoljene]);
  for (const nad of new Set([dom, ...[...naSeznamu].map((m) => path.dirname(m))])) for (const i of vsebina(nad, true)) prag.set(path.join(nad, i), SPLOSNE_MAPE.includes(i) ? 1 : 2);
  const prave = druga_imena(dom);
  for (const i of SPLOSNE_MAPE) if (!prag.has(path.join(dom, i))) prag.set(path.join(dom, i), prave.has(path.join(dom, i)) ? 1 : 2);
  for (const m of naSeznamu) prag.set(m, 1);
  const crke = new Set(osn.map((w) => w[0]));
  const poImenu = new Map<string, Omemba | null>(); // podmape z istim imenom (src, docs) imajo isto omembo
  const omembe = [...prag].flatMap(([povedana, najmanj]) => {
    const ime = path.basename(povedana);
    const pot = prave.get(povedana) ?? povedana;
    const kljuc = `${najmanj === 3}/${ime}`;
    if (!poImenu.has(kljuc)) poImenu.set(kljuc, crke.has(osnovno(besede(ime)[0]?.[0] ?? "")[0]) ? omemba(b, z, osn, ime, en, najmanj === 3) : null);
    const o = poImenu.get(kljuc);
    if (!o) return [];
    const znana = naSeznamu.has(pot) || dovoljene.includes(kanonicno(pot)); // seznam hrani pravo pot, lastnik pozna ime povezave (~/Dokumenti)
    return o.moc >= (znana ? 1 : najmanj) && (znana || pot !== lastna) ? [{ ...o, pot, ime, podmapa: !znana && najmanj === 3 }] : [];
  });
  const najdaljse = omembe.filter((x) => !omembe.some((y) => y.od <= x.od && y.do >= x.do && y.do - y.od > x.do - x.od));
  const izid: Array<PovedanaMapa & { od: number; do: number }> = [];
  for (const od of [...new Set(najdaljse.map((x) => x.od))].sort((x, y) => x - y)) {
    let tu = najdaljse.filter((x) => x.od === od);
    // »v Naloge« je mapa Naloge, ne Naloga; podmapa ne tekmuje z mapo, mapa, ki je ni, ne z obstojeco, splosna pa ne z vpisano
    for (const f of [(x: (typeof tu)[number]) => x.tocno, (x: (typeof tu)[number]) => !x.podmapa, (x: (typeof tu)[number]) => obstaja(x.pot), (x: (typeof tu)[number]) => obstaja(x.pot) || naSeznamu.has(x.pot)])
      if (tu.some(f)) tu = tu.filter(f);
    const razlicne = [...new Map(tu.map((x) => [kanonicno(x.pot), x])).values()];
    const { pot, ime, pred, dalje, do: konec } = razlicne[0]!;
    const m = { od: z[od]!.index, do: z[konec - 1]!.index + z[konec - 1]![0].length };
    const mapa = dovoljenaZa(pot);
    if (jeZanikano(pred)) izid.push({ ...m, mapa: null, ime, izvzeta: true, pot });
    else if (razlicne.length > 1) izid.push({ ...m, mapa: null, ime, vprasaj: "enake", moznosti: razlicne.map((x) => x.pot).sort((x, y) => Number(!dovoljenaZa(x)) - Number(!dovoljenaZa(y))) });
    else if (dalje && obstaja(pot)) izid.push({ ...m, mapa: null, ime, vprasaj: "dvoumna", moznosti: [pot, omembe.find((x) => x.od === od && x.do < konec)?.pot ?? `${pot} ${dalje}`] });
    else if (mapa) izid.push({ ...m, mapa, ime, pot });
    else if (obstaja(pot)) {
      izid.push({ ...m, mapa: null, ime: pot, vprasaj: "neznana", pot, ...(!KOPIJA.test(b) || V_MAPO.test(pred) ? {} : { vir: true }) });
    } else if (!NOVA_MAPA.test(pred)) izid.push({ ...m, mapa: null, ime, vprasaj: "neznana" });
  }
  // »v Prejto«: ime, ki je za crko ali dve drugacno od obstojece mape, je vprasanje z njenim imenom in ne tiho druga mapa
  const zasedene = new Set(omembe.flatMap((o) => Array.from({ length: o.do - o.od }, (_x, k) => o.od + k)));
  const imena = (): Array<[string, readonly string[]]> => [...prag.keys()].filter((p) => p !== lastna && besede(path.basename(p)).length === 1 && (naSeznamu.has(p) || obstaja(p))).map((p) => [p, [...oblikeImena(path.basename(p))]]);
  let znane: ReturnType<typeof imena> | undefined;
  let ponovitev = 0;
  for (const [i, m] of z.entries()) {
    if (izid.length > NAJVEC_KRAJEV) return prevec();
    const [w, prej] = [osn[i]!, osn[i - 1] ?? ""];
    if (w.length < 5 || zasedene.has(i) || !(BESEDA_MAPA.test(prej) || (/^\p{Lu}/u.test(m[0]) && (KRAJ.test(prej) || prej === "in")))) continue; // »in Prejto« je v obeh jezikih lahko mapa
    const max = w.length < 7 ? 1 : 2;
    // »v Projektni skupini«, »v Prenosnem računalniku«: pridevnik ob samostalniku ni ime mape s tipkarsko napako
    if (/(?:n|sk|[oe]v)(?:i|em|ih|a|o|e|ega|emu|im)$/.test(w) && !BESEDA_MAPA.test(prej) && nadaljevanje(b.slice(m.index + m[0].length), en)?.pot === false) continue;
    if ((znane ??= imena()).some(([, oblike]) => oblike.includes(w))) { // »iz Dokumentov …, v Dokumentih jih ne rabim več«: ista mapa v drugem sklonu
      if (++ponovitev > NAJVEC_KRAJEV) return prevec();
      continue;
    }
    const moznosti = znane.filter(([, oblike]) => oblike.some((o) => o[0] === w[0] && o !== w && razdalja(o, w, max) <= max)).map(([p]) => p);
    const pred = predOmembo(b, m.index);
    if (!moznosti.length || NOVA_MAPA.test(pred)) continue;
    izid.push({ od: m.index, do: m.index + m[0].length, mapa: null, ime: m[0], ...(jeZanikano(pred) ? { izvzeta: true } : { vprasaj: "dvoumna", moznosti: moznosti.slice(0, 3) }) });
  }
  if (izid.length > NAJVEC_KRAJEV) return prevec();
  if (izid.length || omembe.length) return { b, kraji: izid };
  // »v mapi Zaprto«, »v mapi racuni«, »v mapi "moje stvari"«, »the Reports folder«: mape s tem imenom ni nikjer
  for (const m of b.matchAll(MAPA_Z_IMENOM)) {
    const ime = (m[2] ?? m[3] ?? m[4])!.trim();
    const zacetek = m.index + m[0].length - (m[2] ? m[2].length + 1 : m[3] ? m[3].length : m[0].length);
    const pred = predOmembo(b, zacetek);
    if (izid.length > NAJVEC_KRAJEV) return prevec();
    const imeMape = m[2] || m[4] || (nadaljevanje(` ${b.slice(zacetek, zacetek + 300)}`, en) && (/^\p{Lu}/u.test(ime) || !/^(?:mapa|folder|directory)$/u.test(m[1]!)));
    if (!imeMape || /^lina-naloge/i.test(ime) || NOVA_MAPA.test(pred)) continue;
    izid.push({ od: m.index, do: m.index + m[0].length, mapa: null, ime, ...(jeZanikano(pred) ? { izvzeta: true } : { vprasaj: "neznana" }) });
  }
  return { b, kraji: izid };
}

/**
 * Isto naročilo z mapami v narekovajih, kot jih Lina predlaga v vprašanju (»v ~/Slike asap« -> »v "~/Slike" asap«); null, če kakšna ostane nejasna. Samo, kadar je na
 * disku ena sama od ponujenih in beseda za njo ni številka ali lastno ime (»Slike 2020«). mape: katere je lastnik mislil, mora potrditi še presoja.
 */
export function zNarekovaji(cilj: string, dovoljene: readonly string[], dom: string, vpisane: readonly string[] = []): { cilj: string; mape: string[] } | null {
  const { b, kraji } = krajiVBesedilu(cilj, dovoljene, dom, vpisane);
  const mape: string[] = [];
  let nov = b;
  for (const k of [...kraji].sort((x, y) => y.od - x.od)) {
    const [mapa, ...druge] = k.vprasaj === "dvoumna" ? (k.moznosti ?? []).filter((p) => path.isAbsolute(p) && existsSync(p)) : k.pot ? [k.pot] : [];
    if (k.vprasaj === "dvoumna") {
      if (!mapa || druge.length || mapa.includes('"') || k.moznosti!.some((p) => /^ [\d\p{Lu}]/u.test(p.slice(mapa.length)))) return null;
      mape.unshift(mapa);
    }
    if (mapa) nov = `${nov.slice(0, k.od)}"${mapa}"${nov.slice(k.do)}`;
  }
  return mape.length ? { cilj: nov, mape: [...new Set(mape)] } : null;
}

/**
 * Dovoljena mapa, v kateri naloga res dela: tista z zapisano potjo, omenjena po imenu, Linina ali edina dovoljena. null = ni jasno: listina
 * mape ne navede (prej je bila to prva dovoljena, npr. ~/Dokumenti pri vprasanju o disku).
 */
export function izberiDelovnoMapo(cilj: string, dovoljene: readonly string[], dom: string, vpisane: readonly string[] = []): string | null {
  const povedane = povedaneMape(cilj, dovoljene, dom, vpisane);
  if (povedane.length) return povedane.every((p) => p.mapa === povedane[0]!.mapa) ? povedane[0]!.mapa : null;
  return dovoljene.find((m) => znotrajPoti(path.join(dom, "Lina-naloge"), m, true)) ?? (dovoljene.length === 1 ? dovoljene[0]! : null);
}

/**
 * Podredni veznik za narocilom programa zacne opis, kaj naj program dela. Meja je ohlapna (»skripto-ki«, »da/ne«, »...ki« so vezniki); da »da« v
 * imenu mape (»/tmp/dom-Da9C7Y«, »"~/slike ki jih imam"«) ni veznik, pove razponiPoti, ne meja.
 */
const OPIS = /(?<!\p{L})(?:ki|da|kater\p{L}*|that|which|to)(?!\p{L})/giu;
const ZETON = /(?:\\ |\S)*/y;
/**
 * Kje v besedilu so zapisane poti, naslovi in imena map v narekovajih (»v mapi "moja da mapa"«): [od, do, v narekovajih]. Isti zacetek in narekovaji
 * kot poti(), brez branja diska: v narekovajih do zakljucnega v isti vrstici, sicer do presledka (»\\ « je del imena). Veznik v takem razponu je del imena, ne zacetek opisa.
 * shortcut: nenarekovana pot s presledki (»~/to do/x«) in gola relativna (»Dokumenti/da/x«, »x.da«) nista locljivi od stavka, ime, ki se konca na locilo in veznik (»a,da«, »a:ki«, »a..ki«) pred presledkom, velja za veznik, »~/a.Ki bere« in »~/a-ki bere« pa ne (»x.da«, »dom-Da9«); ko bo to motilo, naj razpone da poti() z diska.
 */
function razponiPoti(b: string): Array<[number, number, boolean]> {
  const izid: Array<[number, number, boolean]> = [];
  const naslednji = new Map<string, number>(); // iskanje zakljucka gre samo naprej, zato je skupaj linearno
  const najdi = (vzorec: string, od: number): number => {
    let i = naslednji.get(vzorec) ?? -2;
    if (i !== -1 && i < od) {
      const re = new RegExp(vzorec, "gu");
      re.lastIndex = od;
      naslednji.set(vzorec, (i = re.exec(b)?.index ?? -1));
    }
    return i === -1 ? Infinity : i;
  };
  const zacetki: Array<[number, number]> = [ // [mesto, konec imena mape, 0 ali -1 za URL]
    ...[...b.matchAll(ZACETEK_POTI)].map((m): [number, number] => [m.index, 0]),
    ...[...b.matchAll(/(?<![\p{L}\d])[a-z][a-z\d+.-]{1,20}:\/\//giu)].map((m): [number, number] => [m.index, m[0].toLowerCase() === "file://" ? 0 : -1]), // naslov URL (razen file://, ki je pot) ni mapa: brez razpona do narekovaja, sicer pot iz opisa za njim tiho postane mapa programa
    ...[...b.matchAll(MAPA_V_NAREKOVAJIH)].map((m): [number, number] => [m.index + m[0].length - m[2]!.length, m.index + m[0].length]),
  ].sort((x, y) => x[0] - y[0]);
  let konec = 0;
  for (const [od, ime] of zacetki) {
    if (od < konec) continue;
    const zapri = ime < 0 ? undefined : NAREKOVAJI[b[od - 1] ?? ""];
    const doNarekovaja = (ime > 0 && ime) || (zapri ? konecNarekovaja(najdi, od, zapri, najdi("\n", od)) : undefined);
    ZETON.lastIndex = od;
    konec = doNarekovaja ?? od + ZETON.exec(b)![0].length;
    // veznik kot ZADNJI del naslova URL (»https://x.si/ki odpre ~/a«) ni del naslova: razpon se konca pred njim, da zacne opis kot prej
    const rep = ime < 0 ? (/\/(?:ki|da|kater\p{L}*|that|which|to)$/iu.exec(b.slice(od, konec))?.[0].length ?? 1) - 1 : 0;
    izid.push([od, konec - rep, doNarekovaja !== undefined]);
  }
  return izid;
}
/** »ki naj bo v ~/a«, »that lives in ~/a« je mesto programa; »to the folder ~/a« ni opis. */
const NI_OPIS = /^(?:\s+(?:naj|bo|bodo|je|bi|bil[aoi]?|se|[zž]ivi|stoji|nahaja|shranjen\p{L}*|should|must|will|can|is|be|lives?|stays?|stored|saved|placed|located|goes|sits?))+\s+(?:v|pod|na|in|into|under|at|to|inside)\s/iu;
const TO_KRAJ = /^\s+(?:(?:the|my|an?|this|that|it|me|us|disk|file|console|stdout|folder|directory)(?!\p{L})|[^a-z\s])/u;
const NOV_UKAZ_SL = /(,?)\s+(in|ter|pa|nato|potem)\s+(?:(?:jo|ga|jih|mi|to|vse|nato|potem|tudi)\s+){0,2}(\p{L}+)|(,)\s*()(\p{L}+)/gu;
const NOV_UKAZ_EN = /(,?)\s+(?:and|then|but)\s+(?:then\s+|also\s+|please\s+)?([a-z]+)(\s+(?:it|them|the\s+(?:script|program|tool|app|project))(?!\p{L}))?|(,)\s*(?:then\s+)?([a-z]+)(\s+(?:it|the\s+(?:script|program|tool|app|project))(?!\p{L}))/gu;
/** Konec opisa programa: konec povedi, nov ukaz (»..., in jo poženi«) ali kraj za vejico (»..., v ~/Programi«). */
function konecOpisa(b: string, od: number, en: boolean, nedolocnik: boolean): number {
  const naprej = (re: RegExp): number => { re.lastIndex = od; const m = re.exec(b); return m ? m.index : b.length; };
  let konec = Math.min(naprej(/[.!?;](?=\s|$)|\n/gu), naprej(en ? /,\s*(?:in|into|under|inside)\s+(?:the\s+|my\s+|folder\s+)*["'»„“]?(?:[~/$]|\p{Lu})/gu : /,\s*(?:v|na|pod)\s+(?:map\p{L}*\s+)?["'»„“]?(?:[~/$]|\p{Lu})/gu));
  for (const m of b.slice(od, konec).matchAll(en ? NOV_UKAZ_EN : NOV_UKAZ_SL)) {
    const oblikaUkaza = en ? "" : oblika(osnovno(m[3] ?? m[6]!), (m[3] ?? m[6]!).toLowerCase());
    // »ki prebere a in shrani b«: »shrani« brez vejice je 3. oseba; »to move a and save b« je se vedno namen
    const nov = en ? UKAZI_EN.has(m[2] ?? m[5]!) && (!nedolocnik || !!((m[1] || m[4]) && (m[3] ?? m[6]))) : oblikaUkaza === "u" || (oblikaUkaza === "d" && m[1] === ",");
    if (nov) { konec = od + m.index; break; }
  }
  return konec;
}
/**
 * Ukaz za nov program brez opisa, kaj program dela: »napiši skripto, ki premakne slike iz ~/Prenosi v ~/Slike, in jo poženi« ne pove mape programa.
 * od: konec narocila (»napiši skripto«); pred njim je vse glavni stavek (»rada bi, da v ~/a narediš program«). Dolzina besedila ostane ista.
 */
export function brezOpisaPrograma(cilj: string, od: number): string {
  if (/\[Izbrana pot: /.test(cilj)) return cilj;
  const en = jeAngleski(cilj);
  let b = cilj;
  let i = od;
  const razponi = razponiPoti(cilj); // dolzina besedila ostane ista, zato mesta veljajo do konca
  let r = 0;
  for (;;) {
    OPIS.lastIndex = i;
    const m = OPIS.exec(b);
    if (!m) return b;
    i = m.index + m[0].length;
    while (r < razponi.length && razponi[r]![1] <= m.index) r++;
    // del poti ni veznik; »~/a,ki bere«, »~/a(ki bere«, »~/a...ki bere« brez presledka pred veznikom pa je
    if (r < razponi.length && razponi[r]![0] <= m.index && (razponi[r]![2] || !/(?:[,;:!?(…]|\.\.)$/.test(b.slice(m.index - 2, m.index)) || /\S/.test(b[i] ?? " "))) continue;
    const [za, nedolocnik] = [b.slice(i, i + 200), /^to$/i.test(m[0])];
    if (NI_OPIS.test(za) || (nedolocnik && (!en || TO_KRAJ.test(za)))) continue;
    const konec = konecOpisa(b, i, en, nedolocnik);
    b = b.slice(0, m.index) + "\n".repeat(konec - m.index) + b.slice(konec); // prelom: vzorci, ki gledajo nazaj cez presledke, bi bili kvadratni
    i = konec;
  }
}
/** Ena mapa ali njene podmape (»v ~/a za ~/a/podatki.csv«) -> najvisja; undefined = vec razlicnih ali nobena. */
export function skupnaMapa(poti: readonly string[]): string | undefined {
  const mape = poti.map((p) => (/\.[A-Za-z0-9]{1,8}$/.test(p) ? path.dirname(p) : p));
  return mape.find((m) => mape.every((x) => znotrajPoti(m, x, true)));
}

/** Mape s seznama v nastavitvah, tudi izbrisane (med dovoljenimi jih ni vec). Podpis tu ni preverjen: samo za ime mape, nikoli za dovoljenje. */
export async function vpisaneMape(root: string): Promise<string[]> {
  const s = await readJsonFile<{ mape?: unknown }>(root, DATOTEKA_STANJA).catch(() => null);
  return Array.isArray(s?.mape) ? s.mape.filter((m): m is string => typeof m === "string" && path.isAbsolute(m)).map((m) => path.normalize(m).replace(/(.)[\\/]$/, "$1")) : [];
}

/** Mape, v katerih naloga po svojem cilju dela (varovalo »ena naloga na mapo«); null = cilj ne pove nobene, zato je lahko katera koli. */
export function mapeCilja(cilj: string, dovoljene: readonly string[], dom: string, vpisane: readonly string[]): string[] | null {
  const mape = povedaneMape(cilj, dovoljene, dom, vpisane).filter((p) => !p.izvzeta).flatMap((p) => p.mapa ?? (path.isAbsolute(p.ime) ? kanonicno(p.ime) : []));
  return mape.length ? [...new Set(mape)] : null;
}

/** Vprasanje po razlogu. Mape imenuje, kot jih lastnik vidi v domaci mapi (povezava); zgled je pot, ker po njej ime ni vec dvoumno. nova: dela se samo v novi mapi. */
export function vprasanjeMape(povedane: readonly PovedanaMapa[], dovoljene: readonly string[], dom: string, nova = false): { sl: string; en: string } {
  const domace = new Map(vsebina(dom).map((i) => [kanonicno(path.join(dom, i)), path.join(dom, i)]));
  const kratko = (m: string): string => {
    const v = path.dirname(m) === dom ? m : (domace.get(m) ?? m);
    return v.startsWith(dom + path.sep) ? `~${v.slice(dom.length)}` : v;
  };
  const zapis = (m: string): string => ((v) => (/\s/.test(v) ? `"${v}"` : v))(nova ? `${m}/nov-projekt` : m);
  const p = povedane.find((x) => x.vprasaj);
  const moznosti = (p?.moznosti ?? []).map(kratko);
  if (p?.vprasaj === "prevec") return {
    sl: `Nisem še začela: v ukazu je več kot ${NAJVEC_KRAJEV} poti ali map. Napiši ukaz še enkrat z eno mapo.`,
    en: `I have not started yet: the request has more than ${NAJVEC_KRAJEV} paths or folders. Send it again with one folder.`,
  };
  if (p?.vprasaj === "dvoumna") return {
    sl: `Nisem še začela: ne vem, ali misliš ${moznosti.join(" ali ")}. Napiši ukaz še enkrat s potjo v narekovajih, na primer »… v "${moznosti[0]}${nova ? "/nov-projekt" : ""}"«.`,
    en: `I have not started yet: I am not sure if you mean ${moznosti.join(" or ")}. Send the request again with the path in quotes, for example “… in "${moznosti[0]}${nova ? "/nov-projekt" : ""}"”.`,
  };
  if (p?.vprasaj === "enake") return {
    sl: `Nisem še začela: map z imenom ${p.ime} je več (${moznosti.join(", ")}). Napiši ukaz še enkrat s celo potjo, na primer »… v ${zapis(moznosti[0]!)}«.`,
    en: `I have not started yet: there are several folders named ${p.ime} (${moznosti.join(", ")}). Send the request again with the whole path, for example “… in ${zapis(moznosti[0]!)}”.`,
  };
  const mape = dovoljene.map(kratko).join(", ");
  const zgled = zapis(kratko(povedane.find((x) => x.mapa)?.mapa ?? dovoljene[0] ?? path.join(dom, "Dokumenti")));
  if (p && !mape) return {
    sl: `Nisem še začela: »${kratko(p.ime)}« ni v dovoljenih mapah in nobena druga mapa zdaj ni dovoljena. Mapo dodaj v zavihku Računalnik ali napiši ukaz brez nje: potem delam v ~/Lina-naloge.`,
    en: `I have not started yet: “${kratko(p.ime)}” is not in an allowed folder and no other folder is allowed now. Add the folder under Computer or send the request without it: then I work in ~/Lina-naloge.`,
  };
  return p ? {
    sl: `Nisem še začela: »${kratko(p.ime)}« ni v dovoljenih mapah. Dovoljene mape: ${mape}. Napiši ukaz še enkrat z eno od njih, na primer »… v ${zgled}«, ali mapo dodaj v zavihku Računalnik.`,
    en: `I have not started yet: “${kratko(p.ime)}” is not in an allowed folder. Allowed folders: ${mape}. Send the request again with one of them, for example “… in ${zgled}”, or add the folder under Computer.`,
  } : {
    sl: `Nisem še začela: v katero mapo naj dam nov projekt? Dovoljene mape: ${mape}. Napiši ukaz še enkrat z eno mapo, na primer »… v ${zgled}«.`,
    en: `I have not started yet: which folder should the new project go into? Allowed folders: ${mape}. Send the request again with one folder, for example “… in ${zgled}”.`,
  };
}
