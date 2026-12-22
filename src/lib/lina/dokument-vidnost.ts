import type { Oznaka, Xml } from "./dokument-xml.ts";

/**
 * Ena presoja vidnosti za DOCX, ODT in XLSX (skupna pravila vidnosti telefona in racunalnika, naloge/PRAVILA-VIDNOSTI-DOKUMENTOV.md).
 * Bralnik svoj vir prevede v verigo ravni (Videz) in mozna ozadja; o vidnosti odloca samo presodi(). Kar ni enoumno (Word in LibreOffice
 * pokazeta drugace, neznana barva, slika), da »dvom«: besedilo se prebere in oznaci, nikoli tiho.
 */

/**
 * "rrggbb"; "auto" = prilagodi se ozadju; "brez" = izrecno brez barve (ustavi verigo); "?" = dolocena, a je ne znamo razresiti; "a/b" = dve
 * razlagi iste barve (Word vzame barvo teme, LibreOffice zapisano vrednost).
 */
export type Barva = string;
export type Vidnost = "vidno" | "skrito" | "dvom";
/** Lastnosti ene ravni verige (tek, slog znaka, slog odstavka, slog tabele, privzeto); undefined = raven je ne doloca. */
export type Videz = {
  skrit?: boolean;
  barva?: Barva;
  pt?: number;
  /** velikost vzhodnoazijskih znakov (ODT) in pisav z desne na levo ali indijskih (w:szCs, style:font-size-complex) */
  ptA?: number;
  ptC?: number;
  /** natancna visina vrstice v pt (0 = ni natancna): visje crke so odrezane */
  vrstica?: number;
  /** obris, senca ali relief crk: tudi besedilo v barvi ozadja je lahko vidno */
  okras?: boolean;
  /** vodoravno merilo znakov v % (1 % = neberljiva crta) */
  sirina?: number;
  /** dodaten razmik med znaki v pt */
  razmik?: number;
  /** visina dvignjenega ali spuscenega besedila v % velikosti (ODT) */
  visina?: number;
  poudarek?: Barva;
  senca?: Barva;
  /** delez barve 0..1 (prosojno besedilo) */
  kritje?: number;
  /** ime pisave z malimi crkami (pisave simbolov: znak ni crka, ki jo vidi lastnik) */
  pisava?: string;
  /** 1 dvignjeno, -1 spusceno, 0 navadno */
  lega?: number;
  /** lastnost, ki je bralnik ne pozna ali ne zna razresiti (pravilo 10) */
  dvom?: boolean;
};

export function jedroVidnosti(x: Xml) {
  const { atribut, prehodiXml } = x;

  /** Pravilo 1: razmerje svetlosti (WCAG) do vkljucno 1,2 je skrito: FEFEFE in F0F0F0 na belem da, E6E6E6 in svetlo siva ne. */
  const PRAG_KONTRASTA = 1.2;
  const POUDARKI = new Map(
    Object.entries({
      white: "ffffff", black: "000000", yellow: "ffff00", green: "00ff00", cyan: "00ffff", magenta: "ff00ff", blue: "0000ff", red: "ff0000",
      darkblue: "000080", darkcyan: "008080", darkgreen: "008000", darkmagenta: "800080", darkred: "800000", darkyellow: "808000", darkgray: "808080", lightgray: "c0c0c0",
    }),
  );
  /** Veljavna barva RRGGBB (z # ali brez) ali undefined. */
  const hex = (v: string | undefined): string | undefined => {
    const s = (v ?? "").trim().replace(/^#/, "").toLowerCase();
    return /^[0-9a-f]{6}$/.test(s) ? s : undefined;
  };
  const kanali = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const vHex = (k: number[]) => k.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("");
  /** Delez p barve a na barvi b. */
  const mesaj = (a: string, b: string, p: number): string => {
    const kb = kanali(b);
    return vHex(kanali(a).map((c, i) => c * p + kb[i]! * (1 - p)));
  };
  const svetlosti = new Map<string, number>();
  function svetlost(h: string): number {
    let s = svetlosti.get(h);
    if (s === undefined) {
      const k = kanali(h).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
      s = 0.2126 * k[0]! + 0.7152 * k[1]! + 0.0722 * k[2]!;
      if (svetlosti.size < 5000) svetlosti.set(h, s);
    }
    return s;
  }
  /** Ozadje, na katerem LibreOffice samodejno barvo spremeni v belo. */
  const temna = (h: string) => {
    const [r, g, b] = kanali(h) as [number, number, number];
    return (r * 76 + g * 151 + b * 29) / 256 <= 156;
  };
  /** Svetlost HSL po lumMod in lumOff (Office): novi L = L * mod + odmik. */
  function osvetli(h: string, mod: number, odmik: number): string {
    const [r, g, b] = kanali(h).map((c) => c / 255) as [number, number, number];
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    const [l0, d] = [(max + min) / 2, max - min];
    const l = Math.min(1, Math.max(0, l0 * mod + odmik));
    if (!d) return vHex([l * 255, l * 255, l * 255]);
    const s = d / (1 - Math.abs(2 * l0 - 1));
    const ton = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const [y, m] = [c * (1 - Math.abs((ton % 2) - 1)), l - c / 2];
    const k = [[c, y, 0], [y, c, 0], [0, c, y], [0, y, c], [y, 0, c], [c, 0, y]][Math.floor(ton) % 6]!;
    return vHex(k.map((v) => (v + m) * 255));
  }

  function proti(barva: Barva, ozadje: Barva, kritje: number): Vidnost {
    if (ozadje === "?" || barva === "?") return "dvom";
    if (barva === "auto") return "vidno"; // delno kritje samodejne barve je ze pri branju sloga »?«
    const [a, b] = [svetlost(kritje >= 1 ? barva : mesaj(barva, ozadje, kritje)), svetlost(ozadje)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) <= PRAG_KONTRASTA ? "skrito" : "vidno";
  }
  const razlage = (b: Barva): readonly Barva[] => (b.length > 6 ? b.split("/") : [b]);
  /** Dve razlagi istega besedila: ce se ne ujemata, je vidnost neznana. */
  const zdruzi = (a: Vidnost | undefined, b: Vidnost): Vidnost => (a === undefined || a === b ? b : "dvom");

  /**
   * Vidnost besedila po verigi od najmocnejse ravni navzdol (pravilo 11: »brez« in »auto« verigo ustavita). ozadja: mozne barve pod
   * besedilom brez poudarka in sence teka; vec moznosti z razlicnim izidom = dvom (pravilo 4). Poudarek je nad senco. velikost: katera
   * velikost velja za pisavo znakov.
   */
  function presodi(veriga: ReadonlyArray<Videz | undefined>, ozadja: readonly Barva[], velikost: "pt" | "ptA" | "ptC" = "pt"): Vidnost {
    // prva dolocena vrednost vsake lastnosti (en prehod: klice se za vsak tek)
    let { skrit, visina, sirina, poudarek, senca, barva, kritje, dvom, okras, vrstica, razmik }: Videz = veriga[0] ?? {};
    let pt = veriga[0]?.[velikost];
    for (let i = 1; i < veriga.length; i++) {
      const v = veriga[i];
      if (v === undefined) continue;
      skrit ??= v.skrit;
      pt ??= v[velikost];
      visina ??= v.visina;
      sirina ??= v.sirina;
      poudarek ??= v.poudarek;
      senca ??= v.senca;
      barva ??= v.barva;
      kritje ??= v.kritje;
      dvom ??= v.dvom;
      okras ??= v.okras;
      vrstica ??= v.vrstica;
      razmik ??= v.razmik;
    }
    if (skrit) return "skrito";
    const tock = ((pt ?? 10) * (visina ?? 100)) / 100;
    if (tock <= 1 || (tock * (sirina ?? 100)) / 100 <= 1) return "skrito";
    // do 3 pt, na manj kot pol sirine ali v vrstici, nizji od crk, so na zaslonu samo crtice
    // velikih crk (nad 96 pt) v vrstico ali na stran ne gre dovolj, da bi bilo besedilo zanesljivo celo
    if (tock < 3 || tock > 96 || (sirina ?? 100) < 50 || (vrstica && vrstica < tock * 0.6)) dvom = true;
    // narazen razstavljene ali druga cez drugo potisnjene crke
    if (razmik && (razmik > Math.max(10, tock) || razmik < -0.25 * tock)) dvom = true;
    poudarek ??= "brez";
    senca ??= "brez";
    barva ??= "auto";
    kritje ??= 1;
    const lastno = poudarek !== "brez" ? poudarek : senca !== "brez" ? senca : undefined;
    let izid: Vidnost | undefined;
    const barve = razlage(barva);
    for (const o of lastno === undefined ? ozadja : [lastno]) for (const p of razlage(o)) for (const b of barve) izid = zdruzi(izid, proti(b, p, kritje));
    // samodejna barva se v LibreOffice ravna po podlagi, ne po poudarku: s crnim poudarkom »zakrito« besedilo ostane crno
    if (barve.includes("auto") && poudarek !== "brez") for (const o of senca !== "brez" ? [senca] : ozadja) for (const p of razlage(o)) izid = zdruzi(izid, p === "?" ? "dvom" : proti(temna(p) ? "ffffff" : "000000", poudarek, kritje));
    return dvom || (okras && izid === "skrito") ? "dvom" : (izid ?? "vidno");
  }

  // --- tema -------------------------------------------------------------------------------------------------------------------------

  type Tema = Map<string, string>;
  /**
   * Barve teme (theme1.xml, prva a:clrScheme) pod vsemi imeni, ki jih uporabljajo w:themeColor, a:schemeClr in XLSX; preslikava je
   * w:clrSchemeMapping iz settings.xml (bg1 -> light1). Brez teme: ozadje bela, besedilo crna, ostalo neznano (pravilo 2). Poleg barv sta
   * pod »pisava:major« in »pisava:minor« latinski pisavi teme, »polnilo« = prvo polnilo oblik je enobarvno, »neznano« = tema ima element zunaj
   * dovoljenega.
   */
  function preberiTemo(xml: string | undefined, preslikava: ReadonlyMap<string, string> | undefined, rok: number, neznan?: (o: Oznaka, sklad: readonly string[]) => boolean): Tema {
    const t: Tema = new Map();
    if (!xml) {
      for (const n of ["background1", "background2", "bg1", "bg2"]) t.set(n, "ffffff");
      for (const n of ["text1", "text2", "tx1", "tx2"]) t.set(n, "000000");
      return t;
    }
    const MESTA = /^a:(?:(?:dk|lt)[12]|accent[1-6]|hlink|folHlink)$/;
    prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        const mesto = sklad[sklad.length - 1] ?? "";
        if (o.zapira) return;
        if (neznan?.(o, sklad) && !sklad.some((y) => /^a:(?:objectDefaults|extLst|ext)$/.test(y))) t.set("neznano", "da");
        if (o.ime === "a:latin" && /^a:m(?:aj|in)orFont$/.test(mesto)) t.set(mesto === "a:majorFont" ? "pisava:major" : "pisava:minor", (atribut(o.notr, "typeface") ?? "").toLowerCase());
        if (mesto === "a:fillStyleLst" && !t.has("polnilo")) t.set("polnilo", o.ime === "a:solidFill" ? "enobarvno" : "drugo");
        if (!MESTA.test(mesto) || t.has(mesto.slice(2))) return;
        const b = o.ime === "a:srgbClr" ? hex(atribut(o.notr, "val")) : o.ime === "a:sysClr" ? hex(atribut(o.notr, "lastClr")) : undefined;
        if (b) t.set(mesto.slice(2), b);
      },
      () => undefined,
    );
    const kratko = (n: string) => n.replace(/^dark/, "dk").replace(/^light/, "lt").replace(/^hyperlink$/, "hlink").replace(/^followedHyperlink$/, "folHlink");
    const dodaj = (ime: string, iz: string) => {
      const b = t.get(kratko(iz));
      if (b) t.set(ime, b);
    };
    for (const n of ["dark1", "light1", "dark2", "light2", "hyperlink", "followedHyperlink"]) dodaj(n, n);
    for (const [k, privzeto, imena] of [["bg1", "light1", ["background1", "bg1"]], ["t1", "dark1", ["text1", "tx1"]], ["bg2", "light2", ["background2", "bg2"]], ["t2", "dark2", ["text2", "tx2"]]] as const)
      for (const n of imena) dodaj(n, preslikava?.get(k) ?? privzeto);
    return t;
  }
  /** Barva teme z odtenkom (themeTint) ali senco (themeShade), hex 00-FF; »?« = barve teme ni mogoce razresiti. */
  function barvaTeme(tema: Tema, ime: string, odtenek?: string, senca?: string): Barva {
    const b = tema.get(ime);
    if (!b) return "?";
    const delez = (v: string | undefined) => (v && /^[0-9a-f]{2}$/i.test(v) ? parseInt(v, 16) / 255 : 1);
    return mesaj(mesaj(b, "000000", delez(senca)), "ffffff", delez(odtenek));
  }
  /** Barva iz elementa DrawingML ali w14 (srgbClr, schemeClr, sysClr ...); predpona atributa pri w14 je w14. */
  function barvaElementa(o: Oznaka, tema: Tema): Barva {
    const vrsta = o.ime.slice(o.ime.indexOf(":") + 1);
    const val = atribut(o.notr, "val") ?? atribut(o.notr, "w14:val") ?? "";
    if (vrsta === "srgbClr") return hex(val) ?? "?";
    if (vrsta === "schemeClr") return tema.get(val) ?? "?";
    if (vrsta === "sysClr") return hex(atribut(o.notr, "lastClr")) ?? "?";
    return vrsta === "prstClr" ? (POUDARKI.get(val.toLowerCase()) ?? "?") : "?";
  }
  /** Sprememba barve (otrok barvnega elementa): lumMod, lumOff, tint, shade; polna prosojnost = brez barve, druga sprememba = neznano. */
  function spremenjena(b: Barva, o: Oznaka): Barva {
    if (!hex(b)) return b;
    const vrsta = o.ime.slice(o.ime.indexOf(":") + 1);
    const v = Number(atribut(o.notr, "val") ?? atribut(o.notr, "w14:val")) / 100_000;
    if (!Number.isFinite(v)) return "?";
    if (vrsta === "lumMod") return osvetli(b, v, 0);
    if (vrsta === "lumOff") return osvetli(b, 1, v);
    if (vrsta === "tint") return mesaj(b, "ffffff", v);
    if (vrsta === "shade") return mesaj(b, "000000", v);
    if (vrsta === "alpha" && o.ime.startsWith("a:")) return v >= 1 ? b : v <= 0 ? "brez" : "?";
    return "?";
  }

  // --- pisave simbolov ----------------------------------------------------------------------------------------------------------------

  const PISAVE_SIMBOLOV = /^(?:symbol|wingdings(?: ?[23])?|webdings|(?:itc ?)?zapf ?dingbats|marlett|mt extra|ms outlook|bookshelf symbol 7)$/;
  /**
   * Besedilo v pisavi simbolov (Wingdings, Symbol) in zasebni znaki F000-F0FF: na zaslonu so drugi znaki. Obicajna alineja postane »•«,
   * v pisavi Symbol ostanejo stevke in locila (so iste), drugo se izpusti in oznaci (neprebrano; pravilo 8).
   */
  function izSimbolov(s: string, pisava = ""): { besedilo: string; neprebrano: boolean } {
    const simbolna = PISAVE_SIMBOLOV.test(pisava);
    if (!simbolna && !/[-]/.test(s)) return { besedilo: s, neprebrano: false };
    let neprebrano = false;
    const besedilo = [...s]
      .map((z) => {
        const k = z.codePointAt(0)!;
        const zasebni = k >= 0xe000 && k <= 0xf8ff;
        if (!zasebni && (!simbolna || /\s/.test(z))) return z;
        const mesto = k >= 0xf000 && k <= 0xf0ff ? k - 0xf000 : k;
        if ((mesto === 0xb7 && (pisava === "symbol" || !simbolna)) || (mesto === 0xa7 && pisava !== "symbol")) return "•";
        if (pisava === "symbol" && mesto < 0x80 && /[\d\s.,;:()[\]{}+\-=/%<>|!?&#_]/.test(String.fromCharCode(mesto))) return String.fromCharCode(mesto);
        neprebrano = true;
        return "";
      })
      .join("");
    return { besedilo, neprebrano };
  }

  // --- stevilke seznamov -----------------------------------------------------------------------------------------------------------------

  const RIMSKE: Array<[number, string]> = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  /** Stevilka seznama v obliki numFmt (lowerAlpha, upperAlpha: aa, ab ... v ODT); null = oblike ne znamo (nikoli ne ugibaj, pravilo 12). */
  function stevilkaSeznama(n: number, oblika: string, zapis = ""): string | null {
    if (oblika === "none") return "";
    if (!Number.isSafeInteger(n) || n < 0) return null;
    if (oblika === "decimal") return String(n);
    if (oblika === "decimalZero") return String(n).padStart(2, "0");
    if (oblika === "custom") {
      const m = /^(0*)1, (0*)2, (0*)3, \.\.\.$/.exec(zapis);
      return m && m[1] === m[2] && m[1] === m[3] ? String(n).padStart(m[1]!.length + 1, "0") : null;
    }
    const velika = oblika.startsWith("upper");
    let s = "";
    if (n < 1 || n > 3999) return null;
    if (/^(lower|upper)Letter$/.test(oblika)) s = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
    else if (/^(lower|upper)Alpha$/.test(oblika)) for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(97 + ((i - 1) % 26)) + s;
    else if (/^(lower|upper)Roman$/.test(oblika)) {
      let i = n;
      for (const [v, z] of RIMSKE) for (; i >= v; i -= v) s += z;
    } else return null;
    return velika ? s.toUpperCase() : s;
  }

  /** Znaki, ki imajo svojo velikost pisave: z desne na levo, indijski in jugovzhodnoazijski (ptC), vzhodnoazijski (ptA). */
  const KOMPLEKSNE = /[\u0590-\u08ff\u0900-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const AZIJSKE = /[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\uff00-\uffef\u{20000}-\u{3ffff}]/u;
  /** Besedilo, razrezano po pisavi, kadar je v njem vec kot latinica. */
  const poPisavi = (s: string): Array<[string, "pt" | "ptA" | "ptC"]> => {
    if (!/[\u0590-\u109f\u1100-\u11ff\u1780-\u17ff\u2e80-\uffef]/.test(s)) return [[s, "pt"]];
    const kosi: Array<[string, "pt" | "ptA" | "ptC"]> = [];
    for (const z of s) {
      const v = KOMPLEKSNE.test(z) ? "ptC" : AZIJSKE.test(z) ? "ptA" : /[\p{L}\p{N}]/u.test(z) ? "pt" : (kosi[kosi.length - 1]?.[1] ?? "pt");
      const zadnji = kosi[kosi.length - 1];
      if (zadnji?.[1] === v) zadnji[0] += z;
      else kosi.push([z, v]);
    }
    return kosi;
  };

  return { POUDARKI, hex, mesaj, osvetli, presodi, proti, zdruzi, poPisavi, jeSimbolna: (pisava: string) => PISAVE_SIMBOLOV.test(pisava), preberiTemo, barvaTeme, barvaElementa, spremenjena, izSimbolov, stevilkaSeznama };
}
export type JedroVidnosti = ReturnType<typeof jedroVidnosti>;
export type Tema = Map<string, string>;
