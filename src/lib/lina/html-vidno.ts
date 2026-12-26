/**
 * Lina 0.2.64: vidno besedilo strani HTML, dela HTML e-poste in poglavja EPUB (datoteka-vsebina.server.ts), brez izrisa in omrezja.
 * Skrivanje presodi po zaprtem svetu: pravila s preprostim izbirnikom (.razred, #id, oznaka, oznaka.razred) in slog v oznaki veljajo po kaskadi
 * CSS; pravila, za katera iz strani ni mogoce vedeti, ali veljajo (sestavljen izbirnik, @media, zunanji slog, @import), so samo mozna. Kar je
 * skrito v vsakem primeru, je izpusceno; kar je skrito samo morda, ostane, izid pa pove, da vidnost ni preverjena.
 * shortcut: racunov v calc() in skript ne vrednoti (steje kot vidno), :hover in podobno velja v mirovanju; ce to ne zadosca, resi izris strani.
 */
import { jedroVidnosti } from "./dokument-vidnost.ts";
import { jedroXml } from "./dokument-xml.ts";
import { entitete, konecZnacke, SUROVI } from "./splet.ts";

/** Branje strani tece v glavni niti: sovrazna stran (25 MB samih oznak) je ne sme zadrzati, zato rok ter meji besedila in pravil. */
export const ROK_BESEDILA_MS = 2000;
const NAJVEC_SUROVEGA = 4 * 1024 * 1024;
const NAJVEC_PRAVIL = 50_000;

/** Nevidni in smerni znaki (tudi oznake Unicode, s katerimi se da zapisati skrito besedilo). */
const NEVIDNI = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}]/gu;
export const brezNevidnih = (s: string) => s.replace(NEVIDNI, "");

const NAGLASI: Record<string, string> = { caron: "\u030c", acute: "\u0301", grave: "\u0300", uml: "\u0308", circ: "\u0302", cedil: "\u0327", tilde: "\u0303", ring: "\u030a" };
const ZNAKI: Record<string, string> = { euro: "€", ndash: "–", mdash: "—", hellip: "…", bdquo: "„", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", laquo: "«", raquo: "»", apos: "'", deg: "°", sect: "§", times: "×", middot: "·", bull: "•", copy: "©", reg: "®", shy: "", zwnj: "", zwj: "", lrm: "", rlm: "", ensp: " ", emsp: " ", thinsp: " " };
const znakiHtml = (s: string) => entitete(s.replace(/&([a-z])(caron|acute|grave|uml|circ|cedil|tilde|ring);/gi, (_, c: string, n: string) => (c + NAGLASI[n.toLowerCase()]).normalize("NFC")).replace(/&([a-z]+);/g, (v, n: string) => ZNAKI[n] ?? v));
/** Znak, ki ga clovek vidi: presledki, &nbsp; in polnila glasil niso skrito besedilo. */
const imaVidne = (s: string) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(znakiHtml(s));

// ---------------------------------------------------------------- slogi

const { proti } = jedroVidnosti(jedroXml());
/** Imena barv CSS, tudi sistemska (svetel videz); prazno = prosojna. */
const BARVE = new Map(`
  aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff
  blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c
  cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgrey:a9a9a9 darkgreen:006400 darkkhaki:bdb76b darkmagenta:8b008b
  darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f
  darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222
  floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 grey:808080 green:008000
  greenyellow:adff2f honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00
  lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgreen:90ee90 lightgray:d3d3d3 lightgrey:d3d3d3 lightpink:ffb6c1
  lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00
  limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371
  mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5
  navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98
  paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399
  red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb
  slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0
  violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32 transparent: initial:000000 canvas:ffffff window:ffffff field:ffffff
  canvastext:000000 windowtext:000000 fieldtext:000000 buttontext:000000 buttonface:f0f0f0 linktext:0000ee
`.trim().split(/\s+/).map((x) => x.split(":") as [string, string]));
/** Ozadje je slika, barvo izbere brskalnik: barve ni s cim primerjati, besedilo steje kot vidno. */
const NEPRIMERLJIVA = "-";
/** Barva CSS kot rrggbb; "" = prosojna, "?" = je ni mogoce izracunati, null = ni barva (brskalnik tako dolocitev prezre). */
function barvaCss(v: string): string | null {
  const ime = BARVE.get(v);
  if (ime !== undefined) return ime;
  const h = /^#?([0-9a-f]{3,8})$/.exec(v)?.[1] ?? "";
  if (/^(?:.{3}|.{4}|.{6}|.{8})$/.test(h)) {
    const x = h.length < 6 ? [...h].map((c) => c + c).join("") : h;
    return x.length === 8 && parseInt(x.slice(6), 16) < 26 ? "" : x.slice(0, 6);
  }
  const m = /^(rgb|hsl)a?\(([^)]*)\)$/.exec(v);
  const k = m ? m[2]!.split(/[\s,/]+/).filter(Boolean) : [];
  if (k.length < 3) return v === "?" || v.includes("(") ? "?" : null;
  if (k[3] !== undefined && parseFloat(k[3]) < (k[3].endsWith("%") ? 10 : 0.1)) return "";
  const n = k.slice(0, 3).map((x) => (/turn|rad/.test(x) ? NaN : parseFloat(x)));
  const l = n[2]! / 100;
  const a = (n[1]! / 100) * Math.min(l, 1 - l);
  const kanal = (i: number) => { const y = (i + n[0]! / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(y - 3, 9 - y, 1))); };
  const c = m![1] === "hsl" ? [kanal(0), kanal(8), kanal(4)] : n.map((x, i) => x * (k[i]!.endsWith("%") ? 2.55 : 1));
  return c.some(Number.isNaN) ? "?" : c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0")).join("");
}
const SLIKA_OZADJA = /(?:url|image-set|[a-z-]*gradient)\((?:[^()]|\([^()]*\))*\)/g;
/** Barva v vrednosti background-color ali skupne lastnosti background. */
function barvaOzadja(v: string): string | null {
  const brez = v.replace(SLIKA_OZADJA, " ");
  const b = /#[0-9a-f]+|[a-z-]+\([^()]*\)|\?/.exec(brez)?.[0] ?? brez.split(/[\s,/]+/).find((x) => BARVE.has(x) && x !== "initial");
  return b === undefined ? "" : barvaCss(b);
}
const zlito = (barva: string, ozadje: string) => barva === "" || (/^[0-9a-f]{6}$/.test(barva) && /^[0-9a-f]{6}$/.test(ozadje) && proti(barva, ozadje, 1) === "skrito");

const PODEDUJE = /^(?:|inherit|unset|revert|currentcolor)$/;
type Dekl = [lastnost: string, vrednost: string, pomembno: boolean];
const LASTNOSTI = /^(?:display|visibility|opacity|font-size|color|position|left|top|right|bottom|text-indent|transform|clip|clip-path|max-height|height|width|overflow|margin-left|margin-top|animation|background-(?:color|image|clip))$/;
/** Vrednost, ki jo brskalnik pozna; ob drugi je dolocitev samo mozna (neveljavno prezre in obdrzi prejsnjo). */
const VELJAVNA = /^(?:[-+]?[\d.]|[\w-]+\(|(?:absolute|auto|block|clip|collapse|contents|fixed|flex|flow-root|grid|hidden|inherit|initial|inline(?:-block|-flex|-grid|-table)?|larger|list-item|medium|none|normal|relative|revert|scroll|smaller|static|sticky|table(?:-[a-z-]+)?|unset|visible|(?:xx?-)?(?:large|small)|(?:max|min|fit)-content)$)/;
/** Ubezni znaki CSS (d\69splay) in male crke; znak, ki ni del imena, postane nadomestni, da ne spremeni zgradbe. */
const odkodirajCss = (s: string) =>
  (s.includes("\\") ? s.replace(/\\(?:([0-9a-f]{1,6})\s?|([^\n]))/gi, (_, h: string | undefined, z: string | undefined) => { const c = h ? String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)) : z!; return /^[\w-]$/.test(c) ? c : "\ufffd"; }) : s).toLowerCase();
const imeCss = (s: string) => s.toLowerCase().replace(/[^\w\u0080-\uffff-]/g, "\ufffd");

/** Naslov slike: podpicje v data:...;base64 in oklepaji v SVG ne smejo razdeliti dolocitev. */
const NASLOV = /url\((?:\s*"[^"]*"\s*|\s*'[^']*'\s*|[^()"']*)\)/g;
function deklaracije(slog: string, s: Slogi): Dekl[] {
  return odkodirajCss(brezOpomb(slog)).replace(NASLOV, "url()").split(";").flatMap((d): Dekl[] => {
    const k = d.indexOf(":");
    if (k < 0) return [];
    const ime = d.slice(0, k).trim().replace(/^-(?:webkit|moz|ms|o)-/, "").replace(/^text-fill-color$/, "color").replace(/^overflow-[xy]$/, "overflow").replace(/^animation-name$/, "animation");
    // dolga vrednost bi izraze spodaj zadrzala; steje kot neznana
    const [v, konec] = d.length > 1000 ? ["?"] : d.slice(k + 1).replace(/\s+/g, " ").trim().split(/ ?! ?(?=important$)/) as [string, string?];
    const pomembno = konec !== undefined;
    if (ime.startsWith("--")) {
      const d = s.spremenljivke.get(ime) ?? new Set<string>();
      s.spremenljivke.set(ime, d.add(d.size < 8 ? v : "?"));
      return [];
    }
    if (ime === "background") return [["background-color", v, pomembno], ["background-image", v, pomembno]];
    if (ime === "font") {
      const velikost = /(?:^| )(0|[\d.]+(?:px|pt|r?em|%|v[wh]|ex|ch|cm|mm|in|pc))(?=[ /])/.exec(v)?.[1];
      return velikost ? [["font-size", velikost, pomembno]] : [];
    }
    return LASTNOSTI.test(ime) ? [[ime, v, pomembno]] : [];
  });
}
const brezOpomb = (css: string) => css.split("/*").map((d, i) => { if (!i) return d; const k = d.indexOf("*/"); return k < 0 ? "" : ` ${d.slice(k + 2)}`; }).join("");

/** predniki: imena, ki morajo biti med odprtimi elementi; vBarviOzadja: pravilo samo doloci barvo pisave in ozadja, ki se ne locita. */
type Pravilo = { imena: string[]; predniki: string[]; mozno: boolean; teza: number; dekl: Dekl[]; vBarviOzadja: boolean };
type Slogi = { pravila: Map<string, Pravilo[]>; pravil: number; nepreverljivo: boolean; spremenljivke: Map<string, Set<string>> };
/** Slog, ki nosi samo pisave (@font-face): vsa obicajna glasila ga nalagajo od tam. */
const SAMO_PISAVE = /^\s*(?:https?:)?\/\/fonts\.googleapis\.com\//i;

const BREZ_IMENA = /§|&|:[\w-]+/g;
const ATRIBUT_HIDDEN = ".\ufffdhidden";
/** Oznaka, razredi in id enega dela izbirnika (div.a#b) ali null, ce ga ne razumemo. */
function imenaDela(del: string): string[] | null {
  const m = /^(?:([a-z][\w-]*)|\*)?((?:[.#][\w\u0080-\uffff-]+)*)$/.exec(del.replace(BREZ_IMENA, ""));
  return m && [...(m[1] ? [m[1]] : []), ...(m[2]!.match(/[.#][^.#]+/g) ?? [])];
}

function dodajPravilo(s: Slogi, izbirnik: string, dekl: Dekl[], mozno: boolean): void {
  const barva = (l: string) => { const v = dekl.filter((d) => d[0] === l).at(-1)?.[1]; return v === undefined || PODEDUJE.test(v) ? "?" : (l === "color" ? barvaCss(v) : barvaOzadja(v)) ?? "?"; };
  const vBarviOzadja = barva("background-color") !== "" && zlito(barva("color"), barva("background-color"));
  // oklepaji ne smejo razdeliti seznama; [hidden] steje kot razred, drugih atributov ne presoja
  const golo = izbirnik.length > 20_000 ? "§" : izbirnik.replaceAll("[hidden]", ATRIBUT_HIDDEN).replace(/\[[^\]]*\]|\([^()]*\)/g, "§").replace(/\([^()]*\)/g, "§");
  for (const x of golo.split(",")) {
    const deli = x.split(/[\s>+~|]+/).filter(Boolean);
    const zadnji = deli.at(-1);
    // navidezni element ali stanje ob dotiku: besedila v mirovanju ne skrije
    if (!zadnji || /::|:(?:before|after|hover|focus|focus-within|focus-visible|active|visited|target)(?![\w-])/.test(x)) continue;
    if (++s.pravil > NAJVEC_PRAVIL) return void (s.nepreverljivo = true);
    const jedro = zadnji.replace(BREZ_IMENA, "");
    const imena = imenaDela(zadnji);
    // pri + in ~ prejsnji del ni prednik; html in body sta na strani tudi brez svoje oznake
    const predniki = /[+~]/.test(x) ? [] : deli.slice(0, -1).flatMap((d) => imenaDela(d) ?? []).filter((i) => i !== "html" && i !== "body");
    const stevilo = (r: RegExp) => x.match(r)?.length ?? 0;
    const teza = (stevilo(/#/g) * 1e4 + stevilo(/[.:§]/g) * 1e2 + deli.filter((d) => /^[a-z]/.test(d)).length) * 1e6 + s.pravil;
    const kljuc = imena?.find((i) => i[0] === "#") ?? imena?.find((i) => i[0] === ".") ?? imena?.[0] ?? "*";
    const pravilo: Pravilo = { imena: imena ?? [], predniki, mozno: mozno || deli.length > 1 || zadnji !== jedro || !imena, teza, dekl, vBarviOzadja };
    const enaka = s.pravila.get(kljuc);
    if (enaka) enaka.push(pravilo);
    else s.pravila.set(kljuc, [pravilo]);
  }
}

function dodajSlog(s: Slogi, slog: string, mozno: boolean, rok: number): void {
  if (slog.length > NAJVEC_SUROVEGA) s.nepreverljivo = true;
  // nezaprto pravilo na koncu brskalnik zapre sam
  const css = `${odkodirajCss(brezOpomb(slog.slice(0, NAJVEC_SUROVEGA))).replace(/<!--|-->/g, " ")}}}}}`;
  for (const [, vir] of css.matchAll(/@import\s*(?:url\(\s*)?["']?([^"');{}]{0,500})/g)) if (!SAMO_PISAVE.test(vir!)) s.nepreverljivo = true;
  const sklad: Array<{ izbirnik: string | null; prezri: boolean; mozno: boolean; dekl: string }> = [];
  for (const [, besedilo, meja] of css.matchAll(/([^{}]*)([{}])/gy)) {
    if (Date.now() > rok || s.pravil > NAJVEC_PRAVIL) return void (s.nepreverljivo = true);
    const vrh = sklad.at(-1);
    if (meja === "}") {
      sklad.pop();
      if (!vrh || vrh.izbirnik === null || vrh.prezri) continue;
      const dekl = deklaracije(`${vrh.dekl};${besedilo}`, s);
      if (dekl.length) dodajPravilo(s, vrh.izbirnik, dekl, vrh.mozno);
      continue;
    }
    const k = besedilo!.lastIndexOf(";") + 1;
    if (vrh) vrh.dekl += `;${besedilo!.slice(0, k)}`;
    const glava = besedilo!.slice(k).trim();
    const pogoj = glava.startsWith("@");
    // @keyframes, @font-face in slog za tisk strani na zaslonu ne skrijejo; pravilo v pravilu je samo mozno
    const prezri = vrh?.prezri === true || (pogoj && (!/^@(?:media|supports|container|layer|scope|starting-style)(?![\w-])/.test(glava) || /^@media (?:only )?print$/.test(glava)));
    sklad.push({ izbirnik: pogoj ? vrh?.izbirnik ?? null : glava, prezri, mozno: mozno || pogoj || vrh?.mozno === true || typeof vrh?.izbirnik === "string", dekl: "" });
  }
}

const ZANIMIVI = /^(?:background|bgcolor|class|color|hidden|href|id|media|open|popover|rel|style|text)$/;
function atributi(oznaka: string): Map<string, string> {
  const a = new Map<string, string>();
  if (!/\w/.test(oznaka)) return a;
  for (const m of oznaka.matchAll(/([^\s"'=<>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]*))?/g)) {
    const ime = m[1]!.toLowerCase();
    if (ZANIMIVI.test(ime) && !a.has(ime)) a.set(ime, entitete(/^["']/.test(m[2] ?? "") ? m[2]!.slice(1, -1) : m[2] ?? "").trim());
  }
  return a;
}

/** Slogi cele strani, tudi za vsebino, ki stoji pred njimi. slogKnjige vrne slog, ki je v isti datoteki (EPUB); drugega zunanjega ne nalaga. */
function zberiSloge(html: string, rok: number, slogKnjige?: (href: string) => string | undefined): Slogi {
  const s: Slogi = { pravila: new Map(), pravil: 0, nepreverljivo: false, spremenljivke: new Map() };
  const iskanje = /<!--|<(link|noscript|script|style|template|textarea|title)(?=[\s>/])/gi;
  /** Slog v <noscript> ali <template> velja samo v nekaterih programih. */
  let mozneDo = 0;
  for (let m: RegExpExecArray | null; Date.now() <= rok && (m = iskanje.exec(html)); ) {
    if (!m[1]) {
      const k = html.indexOf("-->", iskanje.lastIndex);
      if (k < 0) break;
      iskanje.lastIndex = k + 3;
      continue;
    }
    const gt = konecZnacke(html, m.index + 1);
    if (gt < 0) break;
    iskanje.lastIndex = gt + 1;
    const ime = m[1].toLowerCase();
    const a = atributi(html.slice(m.index + 1 + ime.length, gt));
    const medij = (a.get("media") ?? "").toLowerCase();
    const mozno = m.index < mozneDo || !/^(?:|all|screen)$/.test(medij);
    if (ime === "link") {
      if (!/(?:^|\s)stylesheet(?:\s|$)/i.test(a.get("rel") ?? "") || medij === "print") continue;
      const slog = slogKnjige?.(a.get("href") ?? "");
      if (slog !== undefined) dodajSlog(s, slog, mozno, rok);
      else if (!SAMO_PISAVE.test(a.get("href") ?? "")) s.nepreverljivo = true;
      continue;
    }
    const konec = new RegExp(`</${ime}\\s*>`, "gi");
    konec.lastIndex = iskanje.lastIndex;
    const z = konec.exec(html);
    if (ime === "noscript" || ime === "template") {
      mozneDo = z?.index ?? html.length;
      continue;
    }
    if (ime === "style" && medij !== "print") dodajSlog(s, html.slice(iskanje.lastIndex, z?.index), mozno, rok);
    if (!z) break;
    iskanje.lastIndex = konec.lastIndex;
  }
  return s;
}

// ---------------------------------------------------------------- videz elementa

/** Zaprti svet: ali je element lahko skrit (da) in ali je lahko viden (ne). */
type Moznost = { da: boolean; ne: boolean };
/** barvaNegotova: element stoji nad drugo vsebino (position) ali ima barvo iz var(), zlitje z ozadjem ni gotovo; animirano: skrito lahko animacija pokaze. */
type Videz = { barvaNegotova: boolean; animirano: boolean; skrit: Moznost; nevidna: Moznost; mala: Moznost; barve: readonly string[]; ozadja: readonly string[]; izid: "vidno" | "skrito" | "dvom" };
const NE: Moznost = { da: false, ne: true };
const ZACETEK: Videz = { barvaNegotova: false, animirano: false, skrit: NE, nevidna: NE, mala: NE, barve: ["000000"], ozadja: ["ffffff"], izid: "vidno" };

const stevilo = (v: string) => { const m = /^(?:calc\( ?)?([+-]?(?:\d+(?:\.\d*)?|\.\d+))([a-z%]*)(?: ?\))?$/.exec(v); return m ? { n: Number(m[1]), e: m[2]! } : null; };
const nic = (v: string) => stevilo(v)?.n === 0;
const dalec = (v: string) => { const x = stevilo(v); return !!x && x.n <= (/^r?em$/.test(x.e) ? -50 : /^(?:%|v[wh])$/.test(x.e) ? -100 : -900); };
/** Odmik roba je dalec sele pri 2000 tockah: -500px in -100 % sta obicajni postavitvi (sredinjenje, stolpci). */
const dalecRob = (v: string) => { const x = stevilo(v); return !!x && /^(?:|px|pt|r?em)$/.test(x.e) && x.n <= (x.e.endsWith("em") ? -150 : -2000); };
/** Vsaka vrstica: lastnosti, ki skupaj skrijejo element z vsebino vred. */
const SKRIJE: ReadonlyArray<ReadonlyArray<readonly [string, (v: string) => boolean]>> = [
  [["display", (v) => v === "none"]],
  [["opacity", (v) => { const x = stevilo(v); return !!x && x.n < (x.e === "%" ? 5 : 0.05); }]],
  ...["height", "max-height", "width"].map((l) => [[l, nic], ["overflow", (v: string) => /^(?:hidden|clip)/.test(v)]] as const),
  ...["left", "top", "right", "bottom"].map((l) => [["position", (v: string) => /^(?:absolute|fixed|relative)$/.test(v)], [l, dalec]] as const),
  [["text-indent", dalec]],
  [["margin-left", dalecRob]],
  [["margin-top", dalecRob]],
  [["transform", (v) => /translate(?:3d|x|y)?\([^)]{0,60}-\d{4,}(?:\.\d+)?px/.test(v) || /scale(?:3d|x|y)?\( ?0(?:\.0+)? ?[,)]/.test(v)]],
  [["position", (v) => /^(?:absolute|fixed)$/.test(v)], ["clip", (v) => /^rect\((?:0|0px|1px){4}\)$/.test(v.replace(/[\s,]/g, ""))]],
  [["clip-path", (v) => /^inset\((?:50|100)%\)$/.test(v)]],
];
/** Podedovana lastnost: null = velja, kar velja za starsa. */
function podeduj(stars: Moznost, vrednosti: string[], negotovo: boolean, skrije: (v: string) => boolean | null): Moznost {
  const m = { da: false, ne: negotovo };
  for (const x of vrednosti.map((v) => (PODEDUJE.test(v) ? null : skrije(v)))) {
    m.da ||= x === null ? stars.da : x;
    m.ne ||= x === null ? stars.ne : !x;
  }
  return m;
}

/** Mozne vrednosti var(): vse dolocitve spremenljivke na strani in rezerva; "?" = na strani je ni. */
function brezVar(v: string, s: Slogi, globina = 0): string[] {
  const m = /var\( ?(--[^\s,()]+) ?(?:, ?([^()]*))?\)/.exec(v);
  if (!m) return [v];
  const x = globina > 2 ? [] : [...(s.spremenljivke.get(m[1]!) ?? []), ...(m[2] ? [m[2].trim()] : [])];
  return x.length ? x.flatMap((d) => brezVar(v.replace(m[0], () => d), s, globina + 1)) : ["?"];
}

/** moja: imena elementa (oznaka, .razred, #id); odprtih: ista imena vseh prednikov. */
function videzElementa(ime: string, moja: ReadonlySet<string>, a: Map<string, string>, p: Videz, s: Slogi, odprtih: ReadonlyMap<string, number>): Videz {
  const gotovo = new Map<string, [number, string]>();
  const mozno: Array<[string, number, string]> = [];
  const dodaj = (dekl: readonly Dekl[], teza: number, samoMozno = false) => {
    for (const [l, v, pomembno] of dekl) {
      const t = teza + (pomembno ? 1e15 : 0);
      const barva = l === "color" || l.startsWith("background-");
      if (l === "color" && !PODEDUJE.test(v) && barvaCss(v) === null) continue;
      if (samoMozno || (!barva && l !== "animation" && !VELJAVNA.test(v))) mozno.push([l, t, v]);
      else if (t >= (gotovo.get(l)?.[0] ?? 0)) gotovo.set(l, [t, v]);
    }
  };
  // privzeti slog brskalnika: slog strani ga lahko preglasi
  if (a.has("hidden") || a.has("popover") || (ime === "dialog" && !a.has("open"))) dodaj([["display", "none", false]], 0);
  const barvaPisave = ime === "font" ? a.get("color") : ime === "body" ? a.get("text") : undefined;
  if (barvaPisave) dodaj([["color", barvaPisave.toLowerCase(), false]], 0);
  if (a.get("bgcolor")) dodaj([["background-color", a.get("bgcolor")!.toLowerCase(), false]], 0);
  if (a.get("background")) dodaj([["background-image", "url()", false]], 0);
  let vBarviOzadja = false;
  for (const k of ["*", ...moja])
    for (const r of s.pravila.get(k) ?? []) {
      if (!r.imena.every((x) => moja.has(x)) || !r.predniki.every((x) => odprtih.get(x))) continue;
      dodaj(r.dekl, r.teza, r.mozno);
      vBarviOzadja ||= r.mozno && r.vBarviOzadja;
    }
  if (a.get("style")) dodaj(deklaracije(a.get("style")!, s), 1e14);
  // povezava in polja obrazca imajo svojo barvo, ce je stran ne doloci
  const lastna = ime === "a" && a.has("href") ? "0000ee" : /^(?:button|option|select|textarea)$/.test(ime) ? NEPRIMERLJIVA : undefined;
  if (!gotovo.size && !mozno.length && lastna === undefined) return p;
  /** Vse vrednosti, ki jih lastnost lahko ima: gotova in mozne, ki bi jo preglasile. */
  const vrednosti = (l: string) => { const g = gotovo.get(l); return [g?.[1] ?? "", ...mozno.filter(([x, t]) => x === l && t >= (g?.[0] ?? 0)).map((x) => x[2])].flatMap((v) => brezVar(v, s)); };
  /** Dolocitev z var() tu morda ne velja (spremenljivka je dolocena drugje): iz nje nic ni gotovo. */
  const izVar = (l: string) => [...gotovo, ...mozno.map(([x, , v]): [string, [number, string]] => [x, [0, v]])].some(([x, [, v]]) => x === l && v.includes("var("));
  const skrije = (kako: "some" | "every") => SKRIJE.some((x) => x.every(([l, t]) => (kako === "some" || !izVar(l)) && vrednosti(l)[kako]((v) => v === "?" || t(v))));
  const skrit: Moznost = { da: p.skrit.da || skrije("some"), ne: p.skrit.ne && !skrije("every") };
  const nevidna = podeduj(p.nevidna, vrednosti("visibility"), izVar("visibility"), (v) => /^(?:hidden|collapse|\?)$/.test(v));
  const mala = podeduj(p.mala, vrednosti("font-size"), izVar("font-size"), (v) => { const x = stevilo(v); return !x ? v === "?" : x.n === 0 ? true : /^(?:%|em|ex|ch)$/.test(x.e) ? null : /^p[xt]$/.test(x.e) && x.n <= 1; });
  const barve = vrednosti("background-clip").includes("text") ? [NEPRIMERLJIVA] : [...new Set(vrednosti("color").flatMap((v) => (!v && lastna !== undefined ? [lastna] : PODEDUJE.test(v) ? p.barve : [barvaCss(v) ?? "?"])))];
  const svoja = vrednosti("background-color").map((v) => (PODEDUJE.test(v) ? "" : barvaOzadja(v) ?? ""));
  const ozadja = vrednosti("background-image").some((v) => v.search(SLIKA_OZADJA) >= 0) ? [NEPRIMERLJIVA] : [...new Set(svoja.flatMap((b) => (b === "" ? p.ozadja : [b])))];
  const barvaNegotova = izVar("color") || izVar("background-color") || (svoja.includes("") && vrednosti("position").some((v) => /^(?:absolute|fixed)$/.test(v))) || (p.barvaNegotova && (svoja.includes("") || barve.some((b) => p.barve.includes(b))));
  const animirano = p.animirano || vrednosti("animation").some((v) => !/^(?:none|0s|$)/.test(v) && !PODEDUJE.test(v));
  // prva barva in prvo ozadje sta gotova; mozna barva skrije le, ce se zlije z vsemi moznimi ozadji (bela pisava na temni glavi je obicajna)
  const prevec = barve.length * ozadja.length > 2500;
  const zlita = prevec || vBarviOzadja || barve.includes("?") || ozadja.includes("?") || zlito(barve[0]!, ozadja[0]!) || barve.some((b) => ozadja.every((o) => zlito(b, o))) || ozadja.some((o) => barve.every((b) => zlito(b, o)));
  const da = skrit.da || nevidna.da || mala.da || zlita;
  const ne = animirano || (skrit.ne && nevidna.ne && mala.ne && (prevec || barvaNegotova || barve.some((b) => ozadja.some((o) => !zlito(b, o)))));
  return { barvaNegotova, animirano, skrit, nevidna, mala, barve, ozadja, izid: !ne ? "skrito" : da ? "dvom" : "vidno" };
}

// ---------------------------------------------------------------- stran

const VRSTICNI = /^(?:address|article|aside|blockquote|br|caption|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hgroup|hr|legend|li|main|menu|nav|ol|optgroup|option|p|pre|search|section|summary|table|tbody|tfoot|thead|title|tr|ul)$/;
/** Elementi v vrstici, ki so na strani svoj okvir: besed ne smejo zlepiti. */
const OKVIR = /^(?:audio|button|canvas|embed|iframe|img|input|label|meter|object|output|progress|select|svg|text|textarea|video)$/;
const BREZ_VSEBINE = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
const DEL_TABELE = /^(?:caption|t(?:able|body|d|foot|h|head|r))$/;
const OBLIKOVNI = /^(?:a|b|big|code|em|font|i|nobr|s|small|strike|strong|tt|u)$/;
/** Elementi, ki jih HTML zapre sam: nova celica konca prejsnjo, nov blok konca odstavek; iskanje se ustavi pri ovoju. */
const SAMI_ZAPRO: ReadonlyArray<readonly [odpre: RegExp, konca: readonly string[], ovoj: readonly string[]]> = [
  [/^(?!br$|caption$|head$|legend$|opt|t(?:body|d|foot|h|head|itle|r)$)/, ["p"], ["button", "caption", "object", "table", "td", "th"]],
  [/^li$/, ["li"], ["menu", "ol", "ul"]],
  [/^d[dt]$/, ["dd", "dt"], ["dl"]],
  [/^opt/, ["option"], ["select"]],
  [/^t[dh]$/, ["td", "th"], ["table", "tr"]],
  [/^tr$/, ["tr"], ["table"]],
  [/^t(?:body|foot|head)$/, ["tbody", "tfoot", "thead"], ["table"]],
  [/^t(?:body|foot|head)$/, ["tr"], ["table"]],
];

export type VidnoBesedilo = { besedilo: string; skrito: boolean; nepreverjeno: boolean; delno: boolean };

/**
 * Vidno besedilo strani v enem linearnem prehodu, brez oznak, skript, slogov in opomb. skrito: del je izpuscen; nepreverjeno: del je morda skrit.
 * obSkritem dobi meje vsakega skritega kosa besedila v html, po izteku roka pa ves neprebrani ostanek.
 */
export function besediloHtml(html: string, rok = Date.now() + ROK_BESEDILA_MS, slogKnjige?: (href: string) => string | undefined, obSkritem?: (od: number, konec: number) => void): VidnoBesedilo {
  const slogi = zberiSloge(html, rok, slogKnjige);
  // <div/> je zaprt samo v XHTML; v HTML brskalnik posevnico prezre
  const xhtml = slogKnjige !== undefined || /^\s*<\?xml/.test(html.slice(0, 1000));
  const deli: string[] = [];
  let znakov = 0;
  let skrito = false;
  let nepreverjeno = false;
  let delno = false;
  const odprti: Array<{ ime: string; moja: ReadonlySet<string>; videz: Videz }> = [];
  const odprtih = new Map<string, number>();
  const videz = () => odprti.at(-1)?.videz ?? ZACETEK;
  const zapri = (od: number) => {
    for (const e of odprti.splice(od)) for (const x of e.moja) odprtih.set(x, odprtih.get(x)! - 1);
  };
  const najdi = (je: (ime: string) => boolean, ovoj: (ime: string) => boolean): number => {
    for (let i = odprti.length - 1; i >= 0; i--) {
      if (je(odprti[i]!.ime)) return i;
      if (ovoj(odprti[i]!.ime)) return -1;
    }
    return -1;
  };
  const dodaj = (od: number, konec: number) => {
    const s = html.slice(od, konec);
    if (!s) return;
    const v = videz().izid;
    if (v !== "vidno" && imaVidne(s)) v === "skrito" ? (skrito = true) : (nepreverjeno = true);
    if (v === "skrito") return obSkritem?.(od, konec);
    znakov += s.length;
    deli.push(s.slice(0, NAJVEC_SUROVEGA).replace(/\s+/g, " "));
  };
  const loci = (ime: string, zapiralna: boolean) => {
    if (videz().izid === "skrito") return;
    if (ime === "td" || ime === "th") deli.push(zapiralna ? " | " : "");
    else if (ime === "li" && !zapiralna) deli.push("\n- ");
    else if (OKVIR.test(ime)) deli.push(" ");
    else if (VRSTICNI.test(ime) && !(zapiralna && /^(?:d[dt]|li|tr)$/.test(ime)) && (deli.at(-1) !== "\n" || deli.at(-2) !== "\n")) deli.push("\n");
  };
  for (let i = 0; i < html.length; ) {
    if ((delno = znakov > NAJVEC_SUROVEGA || Date.now() > rok)) {
      obSkritem?.(i, html.length);
      break;
    }
    const lt = html.indexOf("<", i);
    dodaj(i, lt < 0 ? html.length : lt);
    if (lt < 0) break;
    if (html.startsWith("<!--", lt)) {
      const k = html.indexOf("-->", lt + 4);
      i = k < 0 ? html.length : k + 3;
      continue;
    }
    if (!/[a-z!?/]/i.test(html[lt + 1] ?? "")) {
      dodaj(lt, lt + 1);
      i = lt + 1;
      continue;
    }
    const gt = konecZnacke(html, lt + 1);
    if (gt < 0) {
      dodaj(lt, html.length);
      break;
    }
    i = gt + 1;
    const oznaka = html.slice(lt + 1, gt);
    const m = /^(\/?)([a-z][a-z0-9-]*)/i.exec(oznaka);
    if (!m) continue;
    const ime = m[2]!.toLowerCase();
    if (m[1] === "/") {
      loci(ime, true);
      if (!odprtih.get(ime)) continue;
      const vVrstici = !VRSTICNI.test(ime);
      const k = najdi((x) => x === ime, (x) => (DEL_TABELE.test(ime) ? x === "table" : /^(?:caption|table|t[dh])$/.test(x) || (vVrstici && !OBLIKOVNI.test(ime) && VRSTICNI.test(x))));
      if (k < 0) continue;
      if (!OBLIKOVNI.test(ime) || !odprti.slice(k + 1).some((x) => VRSTICNI.test(x.ime))) {
        zapri(k);
        continue;
      }
      // </b> sredi odstavka, ki je v njem odprt: odstavek ostane, samo brez poudarka
      const [e] = odprti.splice(k, 1);
      for (const x of e!.moja) odprtih.set(x, odprtih.get(x)! - 1);
      if (e!.videz !== (odprti[k - 1]?.videz ?? ZACETEK)) for (const x of odprti.slice(k)) x.videz = { ...x.videz, skrit: { da: true, ne: true }, izid: "dvom" };
      continue;
    }
    if (SUROVI.has(ime)) {
      const z = new RegExp(`</${ime}\\s*>`, "gi");
      z.lastIndex = i;
      i = z.test(html) ? z.lastIndex : html.length;
      continue;
    }
    if (VRSTICNI.test(ime))
      for (const [odpre, konca, ovoj] of SAMI_ZAPRO) {
        if (!odpre.test(ime) || !konca.some((x) => odprtih.get(x))) continue;
        const k = najdi((x) => konca.includes(x), (x) => ovoj.includes(x));
        if (k >= 0) zapri(k);
      }
    if (!BREZ_VSEBINE.test(ime) && !(xhtml && oznaka.endsWith("/"))) {
      const a = atributi(oznaka.slice(ime.length));
      const moja = new Set([ime]);
      for (const r of a.get("class")?.split(/\s+/) ?? []) if (r) moja.add(`.${imeCss(r)}`);
      if (a.has("hidden")) moja.add(ATRIBUT_HIDDEN);
      if (a.get("id")) moja.add(`#${imeCss(a.get("id")!)}`);
      odprti.push({ ime, moja, videz: videzElementa(ime, moja, a, videz(), slogi, odprtih) });
      for (const x of moja) odprtih.set(x, (odprtih.get(x) ?? 0) + 1);
    }
    loci(ime, false);
  }
  const vrstice = deli.join("").split("\n").map((v) => brezNevidnih(znakiHtml(v)).replace(/[ \t\u00a0]+/g, " ").replace(/^[ |]+$/, "").replace(/(?: \|)+ ?$/, "").trim());
  const besedilo = vrstice.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { besedilo, skrito, nepreverjeno: nepreverjeno || (slogi.nepreverljivo && besedilo !== ""), delno: delno || znakov > NAJVEC_SUROVEGA };
}
