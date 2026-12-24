import type { Barva, JedroVidnosti, Tema, Vidnost } from "./dokument-vidnost.ts";
import type { Oznaka, Xml } from "./dokument-xml.ts";

/** Del obogatenega niza z lastno pisavo (barva, velikost); niz brez njih je navadno besedilo. */
type DelNiza = { t: string; barva?: Barva; pt?: number };
type Niz = string | DelNiza[];
/** Zeton oblike stevila: s mesto stevke, l dobesedno, d datum ali ura, E eksponent, G splosno, @ besedilo; drugo je znak sam (. , % /). */
type Zeton = [vrsta: "s" | "l" | "d" | "E" | "G" | "@" | "." | "," | "%" | "/", znak: string];
type Odsek = { zetoni: Zeton[]; pogoj?: { op: string; meja: number }; barva?: Barva };
type VrstaStevilke = "" | "datum" | "trajanje" | "odstotek";
type Oblika = { odseki: Odsek[]; vrsta: VrstaStevilke; /** predolga oblika: prikaz ni znan */ neznana?: boolean };
/** Videz sloga celice; polnilo undefined = brez polnila (bela podlaga ali slog tabele). */
type SlogCelice = { barva: Barva; pt?: number; polnilo?: Barva; oblika: Oblika };
/** Pogojno oblikovanje ali element sloga tabele; skrije = pokaze samo ikono ali vrstico brez vrednosti. */
type Pogojni = { barva?: Barva; polnilo?: Barva; oblika?: Oblika; skrije?: boolean };
type Obseg = readonly [r1: number, c1: number, r2: number, c2: number];
/** vrsta: b besedilo, s stevilka, d drugo (logicna vrednost, napaka, datum ISO, formula brez vrednosti). */
type Celica = { st: number; slog: number; vrsta: "b" | "s" | "d"; niz: Niz; premaknjena?: boolean };
type Vrstica = { st: number; vidnost: Vidnost; celice: Celica[] };
/** dodatki: kar je na listu zunaj celic (dokument-izvlecek ju prebere po povezavah lista). */
export type ListXlsx = { ime?: string; xml: string; neprebrano?: boolean; tabele?: Array<{ obseg: string; slog: string }> };
export type MoznostiXlsx = {
  nizi: string;
  slogi?: string;
  tema?: Tema;
  rok?: number;
  znakov?: number;
  /** ohrani stevilke, datume in mesto celic (lastnikov dokument); brez njih ostane samo besedilo (znanje za klice) */
  stevilke?: boolean;
  od1904?: boolean;
  /** skrite vrstice, stolpci in nevidne celice se izpustijo (skrito), dvomljive dobijo oznako pregled; sicer so skrite vrstice nastete */
  brez?: boolean;
  /** vrednosti, kot jih pokaze Excel (valuta, enota, vodilne nicle), imena listov in prazne vrstice: besedilo za model */
  prikaz?: boolean;
};
export type IzidXlsx = {
  vrstice: string[][];
  skrajsano: boolean;
  zacetkiListov: number[];
  besedilneStevilke?: string[];
  skriteVrstice?: number[];
  stevilkeVrstic?: number[];
  zdruzene?: Array<[number, number, number]>;
  skrito?: boolean;
  pregled?: boolean;
  neprebrano?: boolean;
};

/** Bralnik tabel XLSX in CSV; SAMOSTOJNA funkcija kot jedroXml. */
export function jedroTabel(x: Xml, vid: JedroVidnosti) {
  const CELICA = 10_000;
  const CELIC = 1000;
  const { Napaka, DOVOLJ, preveriRok, odkodirajXml, atribut, vklopljeno, prehodiXml } = x;
  const { hex, mesaj, osvetli, presodi, zdruzi } = vid;

  /** Tabela z mejami: celica najvec CELICA znakov, vrstica najvec CELIC celic, rok po vsaki celici in vrstici, znaki sproti. */
  function tabela(znakov: number, rok: number) {
    const vrstice: string[][] = [];
    let celice: string[] = [];
    let skupaj = 0;
    let skrajsano = false;
    return {
      vrstice,
      celica(c: string) {
        if (c.length > CELICA) throw new Napaka("bomba");
        if (celice.length >= CELIC) throw new Napaka("bomba");
        // Steje se izrisano besedilo (CodeRabbit): » | « samo med celicami, prelom samo med vrsticami.
        skupaj += c.length + (celice.length ? 3 : vrstice.length ? 1 : 0);
        celice.push(c);
        preveriRok(rok);
        if (skupaj > znakov) {
          skrajsano = true;
          throw DOVOLJ;
        }
      },
      vrstica() {
        if (celice.length) vrstice.push(celice);
        celice = [];
        preveriRok(rok);
      },
      zakljuci(delo: () => void): { vrstice: string[][]; skrajsano: boolean } {
        try {
          delo();
          if (celice.length) vrstice.push(celice);
        } catch (e) {
          if (e !== DOVOLJ) throw e;
          if (celice.length) vrstice.push(celice);
        }
        return { vrstice, skrajsano };
      },
    };
  }

  // --- nizi --------------------------------------------------------------------------------------------------------------------------------

  /** Besedilo celice: entitete XML in Excelov zapis znakov (»_x000D_«). */
  const odkodiraj = (s: string) => {
    const t = odkodirajXml(s);
    return t.includes("_x") ? t.replace(/_x([0-9A-Fa-f]{4})_/g, (_: string, k: string) => String.fromCharCode(parseInt(k, 16))) : t;
  };
  type Barvilo = (o: { notr: string }) => Barva;
  /** Zbiralnik enega niza (<si> ali <is>): deli z lastno barvo ostanejo loceni, ker so lahko nevidni; izgovorjava (rPh) ni besedilo. */
  function nizXlsx(barva: Barvilo) {
    let deli: DelNiza[] = [];
    let tren: DelNiza = { t: "" };
    let dolzina = 0;
    return {
      zacni: () => void ((deli = []), (tren = { t: "" }), (dolzina = 0)),
      oznaka(o: Oznaka, stars: string | undefined) {
        if (o.ime === "r") deli.push((tren = { t: "" }));
        else if (!o.zapira && stars === "rPr" && o.ime === "color") tren.barva = barva(o);
        else if (!o.zapira && stars === "rPr" && o.ime === "sz") tren.pt = Number(atribut(o.notr, "val"));
      },
      dodaj(s: string) {
        dolzina += s.length;
        if (!deli.length || deli[deli.length - 1] !== tren) deli.push(tren);
        if (dolzina <= CELICA) tren.t += odkodiraj(s);
      },
      /** null = daljsi od CELICA (sklic nanj je »bomba«) */
      koncaj: (): Niz | null => (dolzina > CELICA ? null : deli.some((d) => d.barva !== undefined || d.pt !== undefined) ? deli : deli.map((d) => d.t).join("")),
    };
  }
  /** Deljeni nizi XLSX. */
  function niziXlsx(xml: string, rok: number, barva: Barvilo): Array<Niz | null> {
    const nizi: Array<Niz | null> = [];
    const niz = nizXlsx(barva);
    let rph = 0;
    if (!xml) return nizi;
    prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        if (o.ime === "si") {
          if (o.prazna) nizi.push("");
          else if (o.zapira) nizi.push(niz.koncaj());
          else niz.zacni();
        } else if (o.ime === "rPh") {
          if (!o.prazna) rph = Math.max(0, rph + (o.zapira ? -1 : 1));
        } else if (!rph) niz.oznaka(o, sklad[sklad.length - 1]);
      },
      (s, stars) => void (rph || stars !== "t" || niz.dodaj(s)),
    );
    return nizi;
  }

  // --- oblike stevil -----------------------------------------------------------------------------------------------------------------------

  const BARVE_OBLIK: Record<string, string> = { black: "000000", white: "ffffff", red: "ff0000", green: "00ff00", blue: "0000ff", yellow: "ffff00", magenta: "ff00ff", cyan: "00ffff" };
  /** Vgrajene oblike brez zapisa v datoteki; valuta oblik 5 do 8, 42 in 44 je tista, ki jo ima racunalnik. */
  const VGRAJENE = new Map<number, string>([
    [1, "0"], [2, "0.00"], [3, "#,##0"], [4, "#,##0.00"], [9, "0%"], [10, "0.00%"], [11, "0.00E+00"], [12, "# ?/?"], [13, "# ??/??"], [37, "#,##0;-#,##0"], [38, "#,##0;-#,##0"], [39, "#,##0.00;-#,##0.00"], [40, "#,##0.00;-#,##0.00"],
    [41, "#,##0"], [43, "#,##0.00"], [46, "[h]:mm:ss"], [48, "##0.0E+0"], [49, "@"], ...[5, 6, 42].map((i): [number, string] => [i, '#,##0" (valuta sistema)"']), ...[7, 8, 44].map((i): [number, string] => [i, '#,##0.00" (valuta sistema)"']),
    ...[14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58].map((i): [number, string] => [i, "yyyy"]),
  ]);
  const SPLOSNA: Oblika = { odseki: [], vrsta: "" };
  /** Razclemba oblike (formatCode je v datoteki vedno v ameriskem zapisu). Excel dovoli 255 znakov; predolga oblika je neznana. */
  function razcleniObliko(koda: string): Oblika {
    if (!koda || /^general$/i.test(koda)) return SPLOSNA;
    if (koda.length > 1000) return { odseki: [], vrsta: "", neznana: true };
    const odseki: Odsek[] = [];
    let zetoni: Zeton[] = [];
    let o: Odsek = { zetoni };
    let trajanje = false;
    const dobesedno = (s: string) => void (s && zetoni.push(["l", s]));
    const koncaj = () => void (odseki.push(o), (zetoni = []), (o = { zetoni }));
    for (let i = 0; i < koda.length; i++) {
      const z = koda[i]!;
      if (z === '"') {
        const k = koda.indexOf('"', i + 1);
        dobesedno(koda.slice(i + 1, k < 0 ? koda.length : k));
        i = k < 0 ? koda.length : k;
      } else if (z === "\\") dobesedno(koda[++i] ?? "");
      else if (z === "_") i++, dobesedno(" ");
      else if (z === "*") i++;
      else if (z === ";") koncaj();
      else if (z === "[") {
        const k = koda.indexOf("]", i);
        const notri = koda.slice(i + 1, k < 0 ? koda.length : k);
        i = k < 0 ? koda.length : k;
        const pogoj = /^(<=|>=|<>|<|>|=)\s*(-?\d+(?:\.\d+)?)$/.exec(notri);
        const barva = /^(?:(black|white|red|green|blue|yellow|magenta|cyan)|color ?(\d+))$/i.exec(notri);
        if (notri[0] === "$") dobesedno(notri.slice(1).split("-")[0]!);
        else if (pogoj) o.pogoj = { op: pogoj[1]!, meja: Number(pogoj[2]) };
        else if (/^(?:h+|m+|s+)$/i.test(notri)) (trajanje = true), zetoni.push(["d", notri]);
        else if (barva) o.barva = barva[1] ? BARVE_OBLIK[barva[1].toLowerCase()]! : PALETA.slice((Number(barva[2]) - 1) * 6).slice(0, 6) || "?";
      } else if (/^general/i.test(koda.slice(i, i + 7))) (i += 6), zetoni.push(["G", ""]);
      else if (z === "0" || z === "#" || z === "?") zetoni.push(["s", z]);
      else if (z === "." || z === "," || z === "%" || z === "/" || z === "@") zetoni.push([z, z]);
      else if ((z === "E" || z === "e") && /[+-]/.test(koda[i + 1] ?? "")) i++, zetoni.push(["E", z]);
      else if (/^(?:am\/pm|a\/p)/i.test(koda.slice(i, i + 5))) (i += /^am/i.test(koda.slice(i)) ? 4 : 2), zetoni.push(["d", "a"]);
      else if (/[dmyhsbeg]/i.test(z) && !zetoni.some(([v]) => v === "s")) zetoni.push(["d", z.toLowerCase()]);
      else dobesedno(z);
    }
    koncaj();
    const ima = (v: Zeton[0]) => odseki.some((y) => y.zetoni.some(([w]) => w === v));
    return { odseki, vrsta: trajanje ? "trajanje" : ima("d") ? "datum" : ima("%") ? "odstotek" : "" };
  }
  /** Odsek, ki ga Excel uporabi za stevilo; negativna = samo za negativne (predznak pove odsek sam). undefined = nobeden (»####«). */
  function odsekStevila({ odseki }: Oblika, n: number): { o: Odsek; negativna: boolean } | undefined {
    const zadnji = odseki.length - 1;
    const a = odseki.length > 3 || (zadnji > 0 && odseki[zadnji]!.zetoni.some(([v]) => v === "@")) ? odseki.slice(0, Math.min(3, zadnji)) : odseki;
    const velja = ({ pogoj }: Odsek) => {
      if (!pogoj) return false;
      const { op, meja } = pogoj;
      return op === "<" ? n < meja : op === ">" ? n > meja : op === "<=" ? n <= meja : op === ">=" ? n >= meja : op === "=" ? n === meja : n !== meja;
    };
    const [p, d, t] = a;
    if (!p) return undefined;
    if (p.pogoj || d?.pogoj) {
      const o = velja(p) ? p : !d ? undefined : d.pogoj ? (velja(d) ? d : p.pogoj ? t : p) : t && n >= 0 ? t : d;
      return o && { o, negativna: !!o.pogoj && ((o.pogoj.op === "<" && o.pogoj.meja <= 0) || (o.pogoj.op === "<=" && o.pogoj.meja < 0)) };
    }
    return n < 0 && d ? { o: d, negativna: true } : { o: (n === 0 && t) || p, negativna: false };
  }
  /** Odsek za besedilo: cetrti ali zadnji z @; brez njega se besedilo pokaze, kot je. */
  const odsekBesedila = ({ odseki }: Oblika): Odsek | undefined => (odseki.length > 3 ? odseki[3] : odseki[odseki.length - 1]?.zetoni.some(([v]) => v === "@") ? odseki[odseki.length - 1] : undefined);

  const STEVILO = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/;
  /** |n| * 10^premik z d decimalkami kot [cela, decimalke]: na 15 mestih in polovica navzgor (kot Excel), celo stevilo natancno. */
  function desetisko(surova: string, premik: number, d: number): [string, string] {
    const celo = /^\s*[+-]?(\d+)\s*$/.exec(surova);
    const m = celo ? null : /^(\d)\.(\d+)e([+-]\d+)$/.exec(Math.abs(Number(surova)).toExponential(14))!;
    const k = (m ? Number(m[3]) - 14 : 0) + premik + d;
    // BigInt(10) namesto 10n: vir za telefon (scripts/android-bralnik.mts) je v skladnji ES2018
    let r = BigInt(m ? m[1]! + m[2]! : celo![1]!);
    if (k >= 0) r *= BigInt(10) ** BigInt(k);
    else {
      const delitelj = BigInt(10) ** BigInt(-k);
      r = (r + delitelj / BigInt(2)) / delitelj;
    }
    const s = r.toString().padStart(d + 1, "0");
    return [s.slice(0, s.length - d), d ? s.slice(-d) : ""];
  }
  /** Splosni zapis |n|: 15 mest brez napake dvojiskega zapisa, celo stevilo brez eksponenta natancno (ID, IBAN brez crk). */
  const splosno = (surova: string) => (/^\s*[+-]?\d+\s*$/.test(surova) ? BigInt(surova.trim().replace(/^[+-]/, "")).toString() : String(Number(Math.abs(Number(surova)).toPrecision(15))));
  /**
   * Stevilo, kot ga pokaze Excel: zaokrozeno, z valuto, enoto, vodilnimi niclami ali besedilom iz oblike. Zapis za model je enoumen: decimalna
   * pika, brez locil tisocic. Predznak negativnega stevila je vedno zapisan, tudi kadar ga v Excelu pove samo rdeca barva ali oklepaj.
   */
  function prikazStevila(surova: string, { o, negativna }: { o: Odsek; negativna: boolean }): string {
    const n = Number(surova);
    const z = o.zetoni;
    const mesto = (v: Zeton[0]) => v === "s" || v === "G" || v === "@";
    const prvo = z.findIndex(([v]) => mesto(v));
    const besede = (a: Zeton[]) => a.map(([v, s]) => (v === "l" || v === "%" || v === "/" || (v === "." && prvo < 0) ? s : "")).join("");
    if (prvo < 0) return besede(z);
    const zadnje = zadnjeMesto(z, mesto);
    const prej = z.slice(0, prvo);
    // decimalna pika pred prvim mestom (».00«) sodi k stevilu
    const zacetnaPika = prej.at(-1)?.[0] === ".";
    let stevilo: string;
    const jedro = z.slice(prvo, zadnje + 1);
    if (z[prvo]![0] !== "s" || jedro.some(([v]) => v === "E" || v === "/" || v === "d")) stevilo = splosno(surova);
    else {
      const pika = zacetnaPika ? -1 : jedro.findIndex(([v]) => v === ".");
      const cela = zacetnaPika ? [] : pika < 0 ? jedro : jedro.slice(0, pika);
      const dec = zacetnaPika ? jedro : pika < 0 ? [] : jedro.slice(pika + 1);
      // vejice za zadnjim mestom (pred piko ali na koncu) delijo s tisoc
      let tisocic = 0;
      for (let i = cela.length - 1; i >= 0 && cela[i]![0] === ","; i--) tisocic++;
      for (let i = zadnje + 1; z[i]?.[0] === ","; i++) tisocic++;
      const odstotkov = z.filter(([v]) => v === "%").length;
      const mestDec = dec.filter(([v]) => v === "s").length;
      const [c, d] = desetisko(surova, 2 * odstotkov - 3 * tisocic, mestDec);
      const prvaNicla = cela.findIndex(([v, s]) => v === "s" && s === "0");
      let ostane = c === "0" && prvaNicla < 0 ? "" : c;
      let levo = "";
      const prvoMesto = cela.findIndex(([v]) => v === "s");
      for (let i = cela.length - 1; i >= 0; i--) {
        const [v, s] = cela[i]!;
        if (v !== "s") levo = (v === "l" ? s : "") + levo;
        else if (i === prvoMesto) levo = (ostane || (s === "0" ? "0" : "")) + levo;
        else (levo = (ostane.slice(-1) || (prvaNicla >= 0 && i >= prvaNicla ? "0" : "")) + levo), (ostane = ostane.slice(0, -1));
      }
      if (zacetnaPika) levo = c === "0" ? "" : c;
      let desno = "";
      let k = mestDec;
      for (let i = dec.length - 1; i >= 0; i--) {
        const [v, s] = dec[i]!;
        if (v === "l") desno = s + desno;
        else if (v === "s") {
          const stevka = d[--k]!;
          if (desno || s === "0" || stevka !== "0") desno = stevka + desno;
        }
      }
      stevilo = desno ? `${levo || "0"}.${desno}` : levo;
    }
    const [pred, za] = [besede(zacetnaPika ? prej.slice(0, -1) : prej), besede(z.slice(zadnje + 1))];
    let izid = pred + stevilo + za;
    if (n < 0 && /[1-9]/.test(stevilo) && !(negativna && /[-−]/.test(pred + za))) izid = `-${negativna ? izid.replace(/[()]/g, "").trimStart() : izid.trimStart()}`;
    return izid;
  }

  const dve = (n: number) => String(n).padStart(2, "0");
  const zadnjeMesto = (z: Zeton[], je: (v: Zeton[0]) => boolean) => z.length - 1 - [...z].reverse().findIndex(([v]) => je(v));
  /** Datum ISO, trajanje v urah; undefined = stevilo ni datum (negativno ali preveliko: Excel pokaze »####«). */
  function casXlsx(n: number, vrsta: VrstaStevilke, od1904: boolean): string | undefined {
    if (vrsta === "trajanje" && n >= 0) {
      const sek = Math.round(n * 86400);
      return `${Math.floor(sek / 3600)}:${dve(Math.floor(sek / 60) % 60)}${sek % 60 ? `:${dve(sek % 60)}` : ""}`;
    }
    if (vrsta !== "datum" || n < 0 || n >= 2_958_466) return undefined;
    // koledar 1900 v Excelu steje neobstojeci 29. 2. 1900 (dan 60)
    const dan = od1904 ? n + 1462 : n < 60 ? n + 1 : n;
    const iso = new Date(Math.round((dan - 25569) * 86400) * 1000).toISOString();
    const ura = iso.slice(11, iso.slice(17, 19) === "00" ? 16 : 19);
    if (n < 1) return ura;
    return ura === "00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${ura}`;
  }
  /** Vrednost za izracun: 15 mest, datum ISO, trajanje v urah, odstotek; brez enote in valute. */
  function stevilkaXlsx(surova: string, vrsta: VrstaStevilke, od1904: boolean): string {
    const n = Number(surova);
    if (vrsta === "odstotek") return `${Number((n * 100).toPrecision(15))}%`;
    return casXlsx(n, vrsta, od1904) ?? (n < 0 ? "-" : "") + splosno(surova);
  }

  // --- slogi -------------------------------------------------------------------------------------------------------------------------------

  /** Privzeta paleta (indexed 8-63; 0-7 ponovijo prvih osem), po sest sestnajstiskih stevk. */
  const PALETA =
    "000000ffffffff000000ff000000ffffff00ff00ff00ffff800000008000000080808000800080008080c0c0c08080809999ff993366ffffccccffff660066ff80800066ccccccff" +
    "000080ff00ffffff0000ffff8000808000000080800000ff00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696003366339966003300333300993300993366333399333333";
  const TEMA_XLSX = ["background1", "text1", "background2", "text2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
  /** Barva XLSX (<color>, <fgColor>): rgb (ARGB), tema z odtenkom (svetlost HSL), indeks palete; auto in sistemska barva se prilagodita. */
  const barvaXlsx = (tema: Tema, paleta: string[] = []): Barvilo => (o) => {
    const [rgb, t, i] = [atribut(o.notr, "rgb"), atribut(o.notr, "theme"), Number(atribut(o.notr, "indexed") ?? 64)];
    const osnova = rgb !== undefined ? hex(rgb.slice(-6)) : t !== undefined ? tema.get(TEMA_XLSX[Number(t)] ?? "") : i >= 64 ? "auto" : (paleta[i] ?? PALETA.slice((i % 8 === i ? i : i - 8) * 6).slice(0, 6));
    const tint = Number(atribut(o.notr, "tint") ?? 0);
    return !osnova || osnova === "auto" || !tint ? osnova || "?" : tint < 0 ? osvetli(osnova, 1 + tint, 0) : osvetli(osnova, 1 - tint, tint);
  };
  type SurovoPolnilo = { vzorec?: string; barva?: Oznaka; podlaga?: Oznaka };
  const DELEZI = new Map([["none", 0], ["solid", 1], ["gray0625", 0.0625], ["gray125", 0.125], ["lightGray", 0.25]]);
  /** Otrok elementa font, fill ali dxf (slogi in pogojno oblikovanje v listu). */
  type Videz = { barva?: Oznaka; pt?: number; polnilo: SurovoPolnilo; oblika?: string };
  function videzOznaka(v: Videz, o: Oznaka, stars: string | undefined): void {
    if (stars === "font" && o.ime === "color") v.barva = o;
    else if (stars === "font" && o.ime === "sz") v.pt = Number(atribut(o.notr, "val"));
    else if (stars === "fill") v.polnilo.vzorec = o.ime === "patternFill" ? atribut(o.notr, "patternType") : "preliv";
    else if (stars === "patternFill" && (o.ime === "fgColor" || o.ime === "bgColor")) v.polnilo[o.ime === "fgColor" ? "barva" : "podlaga"] = o;
    else if (o.ime === "numFmt") v.oblika = atribut(o.notr, "formatCode") ?? "";
  }
  /** Polnilo sloga celice; undefined = brez polnila, »?« = preliv ali gost vzorec. */
  function polniloCelice(p: SurovoPolnilo, barva: Barvilo): Barva | undefined {
    const delez = DELEZI.get(p.vzorec ?? "none");
    if (delez === 0) return undefined;
    const [a, b] = [p.barva ? barva(p.barva) : "auto", p.podlaga ? barva(p.podlaga) : "auto"].map((c, i) => (c === "auto" ? ["000000", "ffffff"][i]! : c)) as [Barva, Barva];
    return delez === undefined || a === "?" || (delez < 1 && b === "?") ? "?" : delez === 1 ? a : mesaj(a, b, delez);
  }
  /** V pogojnem oblikovanju je barva enobarvnega polnila bgColor. */
  function pogojni(v: Videz, barva: Barvilo): Pogojni {
    const { vzorec, barva: a, podlaga: b } = v.polnilo;
    const polna = (b ?? a) && (vzorec === undefined || vzorec === "solid") ? barva((b ?? a)!) : vzorec === undefined || vzorec === "none" ? undefined : "?";
    return { ...(v.barva ? { barva: barva(v.barva) } : {}), ...(polna !== undefined ? { polnilo: polna === "auto" ? "ffffff" : polna } : {}), ...(v.oblika !== undefined ? { oblika: razcleniObliko(v.oblika) } : {}) };
  }
  type Slogi = { celice: SlogCelice[]; pogojni: Pogojni[]; tabel: Map<string, Pogojni[]>; barva: Barvilo };
  /** xl/styles.xml: slogi celic (indeks xf), pogojno oblikovanje (dxf) in lastni slogi tabel. */
  function slogiXlsx(xml: string, tema: Tema, rok: number): Slogi {
    const paleta: string[] = [];
    const barva = barvaXlsx(tema, paleta);
    if (!xml) return { celice: [], pogojni: [], tabel: new Map(), barva };
    const [pisave, polnila, dxf]: [Videz[], Videz[], Videz[]] = [[], [], []];
    const oblike = new Map<number, string>();
    const celice: Array<[pisava: number, polnilo: number, oblika: number]> = [];
    const tabel = new Map<string, number[]>();
    let slogTabele: number[] = [];
    prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        if (o.zapira) return;
        const [stars, dedek] = [sklad[sklad.length - 1], sklad[sklad.length - 2]];
        const n = (ime: string) => Number(atribut(o.notr, ime) ?? 0);
        if (stars === "numFmts" && o.ime === "numFmt") oblike.set(n("numFmtId"), atribut(o.notr, "formatCode") ?? "");
        else if (stars === "fonts" && o.ime === "font") pisave.push({ polnilo: {} });
        else if (stars === "fills" && o.ime === "fill") polnila.push({ polnilo: {} });
        else if (stars === "dxfs" && o.ime === "dxf") dxf.push({ polnilo: {} });
        else if (stars === "cellXfs" && o.ime === "xf") celice.push([n("fontId"), n("fillId"), n("numFmtId")]);
        else if (stars === "tableStyles" && o.ime === "tableStyle") tabel.set(atribut(o.notr, "name") ?? "", (slogTabele = []));
        else if (stars === "tableStyle" && atribut(o.notr, "dxfId") !== undefined) slogTabele.push(n("dxfId"));
        // paleta dokumenta stoji za pisavami, zato se barve razresijo na koncu
        else if (stars === "indexedColors" && o.ime === "rgbColor") paleta.push(hex((atribut(o.notr, "rgb") ?? "").slice(-6)) ?? "?");
        else {
          const cilj = sklad.includes("dxfs") ? dxf : stars === "font" && dedek === "fonts" ? pisave : dedek === "fills" || sklad[sklad.length - 3] === "fills" ? polnila : undefined;
          if (cilj?.length) videzOznaka(cilj[cilj.length - 1]!, o, stars);
        }
      },
      () => undefined,
    );
    const razclenjene = new Map<number, Oblika>(); // ista oblika se razcleni enkrat (dolga oblika x tisoc slogov = potekel rok)
    const oblika = (id: number) => {
      if (!razclenjene.has(id)) razclenjene.set(id, razcleniObliko(oblike.get(id) ?? VGRAJENE.get(id) ?? ""));
      return razclenjene.get(id)!;
    };
    const vsi = dxf.map((v) => pogojni(v, barva));
    return {
      celice: celice.map(([p, f, id]) => ({ barva: pisave[p]?.barva ? barva(pisave[p]!.barva!) : "auto", pt: pisave[p]?.pt, polnilo: polnila[f] ? polniloCelice(polnila[f]!.polnilo, barva) : undefined, oblika: oblika(id) })),
      pogojni: vsi,
      tabel: new Map([...tabel].map(([ime, i]) => [ime, i.flatMap((k) => vsi[k] ?? [])])),
      barva,
    };
  }

  // --- list --------------------------------------------------------------------------------------------------------------------------------

  const stolpecIz = (s: string) => {
    let st = 0;
    for (let i = 0; i < s.length; i++) st = st * 26 + s.charCodeAt(i) - 64;
    return st;
  };
  /** »A1«, »$A$1:C3«, »A:C« ali »2:5«. */
  function obseg(s: string): Obseg | undefined {
    const m = /^([A-Z]{0,3})(\d{0,7})(?::([A-Z]{0,3})(\d{0,7}))?$/.exec(s.replace(/\$/g, "").trim());
    if (!m || (!m[1] && !m[2])) return undefined;
    const [a, b, c, d] = [m[1] ? stolpecIz(m[1]) : 1, m[2] ? Number(m[2]) : 1, m[3] ? stolpecIz(m[3]) : m[1] && m[3] === undefined ? stolpecIz(m[1]) : 16_384, m[4] ? Number(m[4]) : m[2] && m[4] === undefined ? Number(m[2]) : 1_048_576];
    return [Math.min(b, d), Math.min(a, c), Math.max(b, d), Math.max(a, c)];
  }
  /** Besedilo v teh elementih lista ni vsebina, ki bi jo Excel pokazal (formule, naslovi obmocij, sidra), ali je obravnavano posebej. */
  const ZNANO_BESEDILO = new Set("f v t formula formula1 formula2 xm:f xm:sqref xdr:col xdr:colOff xdr:row xdr:rowOff oddHeader oddFooter evenHeader evenFooter firstHeader firstFooter".split(" "));
  /** Glava ali noga lista ima svoje besedilo; stevilka strani, datum in ime lista ali datoteke (kode &P, &D, &A, &F) niso vsebina. */
  const imaSvojeBesedilo = (s: string) =>
    /\p{L}/u.test(
      odkodirajXml(s)
        .replace(/&"[^"]*"|&K(?:[\dA-Fa-f]{6}|\d\d[+-]\d{3})|&\d+|&[A-Za-z]/g, " ")
        .replace(/(?<!\p{L})(?:page|stran|str|strana|str\u00e1nka|strona|seite|blatt|oldal|pagina|p\u00e1gina|sida|side|od|of|von|van|di|de|z|ze)(?!\p{L})/giu, " "),
    );

  type Prebran = {
    vrstice: Vrstica[];
    /** stevilke skritih vrstic, tudi praznih */
    skriteSt: Set<number>;
    stolpci: Array<readonly [number, number, Vidnost]>;
    zdruzeni: Obseg[];
    pogojni: Array<{ obsegi: Obseg[]; p: Pogojni }>;
    brezNicel: boolean;
    /** vrstice in stolpci nad zamrznjenim oknom, do katerih v Excelu ni mogoce priti */
    zamrznjeno: readonly [number, number];
    pregled: boolean;
    neprebrano: boolean;
    skrito: boolean;
    /** meja znakov je bila presezena ze med branjem */
    poln: boolean;
  };
  /** Prebere list v celoti (zdruzene celice in pogojno oblikovanje stojijo v XML za celicami); o vidnosti odloci izpis. */
  function preberiList(xml: string, nizi: Array<Niz | null>, slogi: Slogi, rok: number, znakov: number, stevilke: boolean, brez: boolean): Prebran {
    const l: Prebran = { vrstice: [], skriteSt: new Set(), stolpci: [], zdruzeni: [], pogojni: [], brezNicel: false, zamrznjeno: [1, 1], pregled: false, neprebrano: false, skrito: false, poln: false };
    const niz = nizXlsx(slogi.barva);
    let vrstica: Vrstica = { st: 0, vidnost: "vidno", celice: [] };
    let [tip, v, slog, stolpec, formula, imaV, vC, rph] = ["", "", 0, 0, false, false, false, 0];
    let zbranih = 0;
    let skritihCelic = 0;
    let pravila: Pogojni[] = [];
    let videz: Videz | null = null; // x14:dxf, katerega otroci se berejo
    let [sqref, zgoraj] = ["", ""];
    const glava = { razlicnaSoda: false, razlicnaPrva: false };
    const da = (o: Oznaka, ime: string) => atribut(o.notr, ime) !== undefined && vklopljeno(o.notr, ime);
    /** Skrit = skrit; visina ali sirina do 2 pt brez oznake skritosti je dvomljiva (Excel vsebine ne pokaze, LibreOffice jo lahko). */
    const skritost = (o: Oznaka, mera: string, prag: number): Vidnost => (da(o, "hidden") ? "skrito" : Number(atribut(o.notr, mera) ?? prag + 1) <= prag ? "dvom" : "vidno");
    const koncajPravila = (obmocja: string) => {
      const obsegi = obmocja.split(/\s+/).map(obseg).filter((o): o is Obseg => o !== undefined);
      if (obsegi.length) for (const p of pravila) l.pogojni.push({ obsegi, p });
      pravila = [];
    };
    const dodaj = (c: Celica) => {
      const dolzina = typeof c.niz === "string" ? c.niz.length : c.niz.reduce((a, d) => a + d.t.length, 0);
      if (dolzina > CELICA) throw new Napaka("bomba");
      const skrita = vrstica.vidnost === "skrito" || l.stolpci.some(([a, b, w]) => w === "skrito" && c.st >= a && c.st <= b);
      // skrita vsebina ne porabi meje znakov; prevec je ne hranimo (dovolj je vedeti, da je)
      if (skrita && brez && ++skritihCelic > 50_000) return void (l.skrito = true);
      if (!skrita || !brez) zbranih += dolzina + 3;
      if (l.poln) return;
      if (vrstica.celice.length >= CELIC) throw new Napaka("bomba");
      vrstica.celice.push(c);
      if (zbranih > znakov + CELICA) l.poln = true;
    };
    prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        const stars = sklad[sklad.length - 1];
        if (o.ime === "row" && stars === "sheetData") {
          if (!o.zapira) {
            vrstica = { st: Number(atribut(o.notr, "r")) || vrstica.st + 1, vidnost: skritost(o, "ht", 2), celice: [] };
            stolpec = 0;
            if (vrstica.vidnost === "skrito") l.skriteSt.add(vrstica.st);
          }
          if ((o.zapira || o.prazna) && vrstica.celice.length) l.vrstice.push(vrstica);
        } else if (o.ime === "c" && stars === "row") {
          if (!o.zapira) {
            tip = atribut(o.notr, "t") ?? "";
            v = "";
            if (tip === "inlineStr") niz.zacni();
            formula = imaV = false;
            slog = Number(atribut(o.notr, "s") ?? 0);
            const naslov = /^([A-Z]{1,3})(\d{0,7})$/.exec(atribut(o.notr, "r") ?? "");
            stolpec = naslov ? stolpecIz(naslov[1]!) : stolpec + 1;
            // naslov druge vrstice: programi celico postavijo razlicno
            if (naslov?.[2] && Number(naslov[2]) !== vrstica.st) l.pregled = true;
            vC = !o.prazna;
            return;
          }
          vC = false;
          const celica = (vrsta: Celica["vrsta"], vsebina: Niz) => dodaj({ st: stolpec, slog, vrsta, niz: vsebina });
          if (tip === "s") {
            const deljen = /^\d+$/.test(v.trim()) ? nizi[Number(v.trim())] : "";
            if (deljen === null) throw new Napaka("bomba");
            if (deljen) celica("b", deljen);
          } else if (tip === "inlineStr") {
            const n = niz.koncaj();
            if (n === null) throw new Napaka("bomba");
            if (n.length) celica("b", n);
          } else if (tip === "str" && (v || imaV || !formula)) v && celica("b", odkodiraj(v));
          // Znanje za klice: stevilke in datumi (brez t ali t="n") ostanejo zunaj, cene in kolicine niso znanje.
          else if (!stevilke) return;
          else if (!v.trim()) formula && celica("d", "[formula brez izracunane vrednosti]");
          else if (tip === "b") celica("d", v.trim() === "1" || /^true$/i.test(v.trim()) ? "DA" : "NE");
          else if (tip === "e" || tip === "d") celica("d", odkodiraj(v));
          else if (STEVILO.test(v) && Number.isFinite(Number(v))) celica("s", v.trim());
          // besedilo v stevilski celici: Excel datoteke ne odpre, LibreOffice pokaze 0
          else l.skrito = true;
        } else if (vC) {
          if (o.ime === "f") formula = true;
          else if (o.ime === "v") imaV = true;
          else if (o.ime === "rPh") rph += o.prazna ? 0 : o.zapira ? -1 : 1;
          else if (tip === "inlineStr" && !rph) niz.oznaka(o, stars);
        } else if (o.zapira) {
          if (o.ime === "conditionalFormatting") koncajPravila(sqref);
          else if (o.ime === "x14:conditionalFormatting") pravila = [];
          else if (o.ime === "x14:dxf" && videz) pravila.push(pogojni(videz, slogi.barva)), (videz = null);
        } else if (videz) videzOznaka(videz, o, stars);
        else if (o.ime === "col" && stars === "cols") {
          // sirina je v znakih (okrog 7 slikovnih pik): 2 pt sta priblizno 0,38 znaka
          const w = skritost(o, "width", 0.38);
          if (w !== "vidno") l.stolpci.push([Number(atribut(o.notr, "min") ?? 0), Number(atribut(o.notr, "max") ?? 0), w]);
        } else if (o.ime === "mergeCell" && stars === "mergeCells") {
          const m = obseg(atribut(o.notr, "ref") ?? "");
          if (m) l.zdruzeni.push(m);
        } else if (o.ime === "sheetView") {
          l.brezNicel = !vklopljeno(o.notr, "showZeros");
          // list pokaze formule namesto vrednosti
          if (da(o, "showFormulas")) l.pregled = true;
          zgoraj = atribut(o.notr, "topLeftCell") ?? "";
        } else if (o.ime === "pane") {
          const m = /^frozen/.test(atribut(o.notr, "state") ?? "") ? obseg(zgoraj) : undefined;
          if (m) l.zamrznjeno = [atribut(o.notr, "ySplit") ? m[0] : 1, atribut(o.notr, "xSplit") ? m[1] : 1];
        } else if (o.ime === "conditionalFormatting") (sqref = atribut(o.notr, "sqref") ?? ""), (pravila = []);
        else if (o.ime === "x14:conditionalFormatting") pravila = [];
        else if (o.ime === "cfRule" || o.ime === "x14:cfRule") {
          const id = atribut(o.notr, "dxfId");
          if (id !== undefined && slogi.pogojni[Number(id)]) pravila.push(slogi.pogojni[Number(id)]!);
        } else if (stars === "colorScale" && o.ime === "color") pravila.push({ polnilo: slogi.barva(o) });
        else if (/^(?:x14:)?(?:dataBar|iconSet)$/.test(o.ime) && !vklopljeno(o.notr, "showValue")) pravila.push({ skrije: true });
        else if (o.ime === "x14:dxf") videz = { polnilo: {} };
        else if (o.ime === "headerFooter") (glava.razlicnaSoda = da(o, "differentOddEven")), (glava.razlicnaPrva = da(o, "differentFirst"));
      },
      (s, stars) => {
        if (vC) {
          if (stars === "v") v += s;
          else if (stars === "t" && tip === "inlineStr" && !rph) niz.dodaj(s);
          if (v.length > CELICA) throw new Napaka("bomba");
        } else if (stars === "xm:sqref") koncajPravila(odkodirajXml(s));
        else if (/^(?:odd|even|first)(?:Header|Footer)$/.test(stars)) {
          if ((stars.startsWith("odd") || (stars.startsWith("even") ? glava.razlicnaSoda : glava.razlicnaPrva)) && imaSvojeBesedilo(s)) l.neprebrano = true;
        } else if (s.trim() && !ZNANO_BESEDILO.has(stars)) l.neprebrano = true;
      },
      () => (l.neprebrano = true),
    );
    return l;
  }

  /**
   * Listi XLSX v vrstice. Vrednosti za izracun so surove (15 mest, datum ISO), za model (prikaz) take, kot jih pokaze Excel, z imenom lista in
   * oznako praznih vrstic. Prekrite celice zdruzenega obmocja so prazne.
   */
  function vrsticeXlsx(listi: ListXlsx[], { nizi: deljeni, slogi: slogXml = "", tema = new Map(), rok = Infinity, znakov = Infinity, stevilke = false, od1904 = false, brez = false, prikaz = false }: MoznostiXlsx): IzidXlsx {
    const slogi = slogiXlsx(slogXml, tema, rok);
    const nizi = niziXlsx(deljeni, rok, slogi.barva);
    const t = tabela(znakov, rok);
    const [zacetkiListov, skriteVrstice, stevilkeVrstic]: [number[], number[], number[]] = [[], [], []];
    const besedilneStevilke: string[] = [];
    const zdruzene: Array<[number, number, number]> = [];
    let [skrito, pregled, neprebrano, poln] = [false, false, false, false];
    const BREZ_SLOGA: SlogCelice = { barva: "auto", oblika: SPLOSNA };
    /** Vidnost pisave celice; samodejna barva je v Excelu crna tudi na temnem polnilu, LibreOffice jo prilagodi. */
    const pisava = (s: SlogCelice, izOblike: Barva | undefined, d: DelNiza | undefined, p: Pogojni | undefined, vTabeli: boolean): Vidnost => {
      const pt = d?.pt ?? s.pt;
      const videz = { barva: izOblike ?? d?.barva ?? p?.barva ?? s.barva, ...(pt ? { pt } : {}) };
      const polnilo = p?.polnilo ?? s.polnilo;
      const v = presodi([videz], [polnilo ?? "ffffff"]);
      // celica brez polnila v tabeli s slogom: podlago doloci slog tabele, ki je lahko temna
      if (v === "skrito" && polnilo === undefined && vTabeli) return presodi([videz], ["?"]);
      return videz.barva === "auto" && v === "vidno" ? zdruzi(v, presodi([{ ...videz, barva: "000000" }], [polnilo ?? "ffffff"])) : v;
    };
    /** Navadna celica: isti slog in odsek oblike imata isto vidnost. */
    const kes = [new Map<SlogCelice, Map<unknown, Vidnost>>(), new Map<SlogCelice, Map<unknown, Vidnost>>()] as const;
    const pisavaCelice = (s: SlogCelice, o: Odsek | undefined, vTabeli: boolean): Vidnost => {
      const poSlogu = kes[vTabeli ? 1 : 0];
      let m = poSlogu.get(s);
      if (!m) poSlogu.set(s, (m = new Map()));
      let v = m.get(o);
      if (v === undefined) m.set(o, (v = pisava(s, o?.barva, undefined, undefined, vTabeli)));
      return v;
    };
    const izid = t.zakljuci(() => {
      for (const list of listi) {
        zacetkiListov.push(t.vrstice.length);
        if (!list.xml) continue;
        const l = preberiList(list.xml, nizi, slogi, rok, znakov, stevilke, brez);
        const { vrstice, skriteSt } = l;
        neprebrano ||= l.neprebrano || !!list.neprebrano;
        poln ||= l.poln;
        skrito ||= l.skrito;
        pregled ||= l.pregled;
        const poStevilki = (a: { st: number }, b: { st: number }) => a.st - b.st;
        // Excel vrstice in celice postavi po naslovu, ne po vrstnem redu v datoteki; dvojni naslov pomeni, da ena vsebina drugo prekrije
        const uredi = <T extends { st: number }>(y: T[]) => {
          if (y.some((v, i) => i > 0 && v.st < y[i - 1]!.st)) y.sort(poStevilki);
          if (y.some((v, i) => i > 0 && v.st === y[i - 1]!.st)) pregled = true;
        };
        uredi(vrstice);
        for (const v of vrstice) uredi(v.celice);
        if (brez && l.zdruzeni.length) premakniZdruzene(l);
        const tabele = (list.tabele ?? []).map(({ obseg: ref, slog }) => ({ o: obseg(ref), slog })).filter((y): y is { o: Obseg; slog: string } => y.o !== undefined);
        const zdruzenaV = tekoca(l.zdruzeni.map((o) => ({ o, p: null })));
        const pogojV = tekoca(brez ? [...l.pogojni.flatMap(({ obsegi, p }) => obsegi.map((o) => ({ o, p }))), ...tabele.flatMap(({ o, slog }) => (slogi.tabel.get(slog) ?? []).map((p) => ({ o, p })))] : []);
        const tabelaV = tekoca(brez ? tabele.map(({ o }) => ({ o, p: null })) : []);
        const zacetek = t.vrstice.length;
        const vrzel = vrzeli(skriteSt);
        let zIme = prikaz && list.ime !== undefined;
        for (const vrsta of vrstice) {
          preveriRok(rok);
          const r = vrsta.st;
          const [prekrivajo, pogoji, vTabelah] = [zdruzenaV(r), pogojV(r), tabelaV(r)];
          if (brez && vrsta.vidnost === "skrito") {
            skrito ||= vrsta.celice.some((c) => prikazano(c.niz));
            continue;
          }
          const ven: string[] = [];
          for (const c of vrsta.celice) {
            if (!c.premaknjena && prekrivajo.some(({ o }) => c.st >= o[1] && c.st <= o[3] && !(r === o[0] && c.st === o[1]))) {
              skrito ||= prikazano(c.niz);
              continue;
            }
            const s = slogi.celice[c.slog] ?? BREZ_SLOGA;
            const n = c.vrsta === "s" ? Number(c.niz) : 0;
            const odsek = odsekCelice(s.oblika, c, n);
            const prikazana = brez || prikaz ? pokazi(c, n, s.oblika, odsek, od1904) : c.niz;
            // oblika, ki besedilo nadomesti z drugim, ga skrije
            const nadomesceno = c.vrsta === "b" && !!odsek && !odsek.o.zetoni.some(([v]) => v === "@");
            const vsebina: Niz = prikaz ? prikazana : c.vrsta === "s" ? stevilkaXlsx(c.niz as string, s.oblika.vrsta, od1904) : brez && nadomesceno ? "" : c.niz;
            let besedilo = typeof vsebina === "string" ? vsebina : vsebina.map((d) => d.t).join("");
            if (brez && prikazano(c.niz)) {
              const prazna = !prikazano(prikazana);
              if (nadomesceno) skrito = true;
              // nicla brez prikaza (»0;-0;;@«, izklopljene nicle) ni skrita vsebina
              if (c.vrsta === "s" && n === 0 && (l.brezNicel || prazna)) besedilo = "";
              else {
                const vStolpcu = <T extends { o: Obseg }>(y: T[]) => (y.length ? y.filter(({ o }) => c.st >= o[1] && c.st <= o[3]) : y);
                const [vTabeli, veljavni] = [vStolpcu(vTabelah).length > 0, vStolpcu(pogoji)];
                const okolje: Vidnost = l.stolpci.find(([a, b]) => c.st >= a && c.st <= b)?.[2] ?? (vrsta.vidnost === "dvom" || r < l.zamrznjeno[0] || c.st < l.zamrznjeno[1] ? "dvom" : "vidno");
                const vidnost = (d?: DelNiza): Vidnost => {
                  if (okolje === "skrito") return okolje;
                  let w: Vidnost = prazna && !nadomesceno ? "skrito" : d ? pisava(s, odsek?.o.barva, d, undefined, vTabeli) : pisavaCelice(s, odsek?.o, vTabeli);
                  // pogoja oblikovanja bralnik ne racuna: drugacen izid pod pogojem = nepreverjeno
                  for (const { p } of veljavni) {
                    const y = p.oblika ? odsekCelice(p.oblika, c, n) : odsek;
                    const prazno = p.oblika !== undefined && !prikazano(pokazi(c, n, p.oblika, y, od1904));
                    w = zdruzi(w, (p.skrije && c.vrsta === "s") || prazno ? "skrito" : pisava(s, y?.o.barva, d, p, vTabeli));
                  }
                  // prikaza stevila ni mogoce dolociti (»####« ali predolga oblika)
                  const neznano = okolje === "dvom" || (c.vrsta === "s" && (s.oblika.neznana || (!odsek && s.oblika.odseki.length > 0) || (s.oblika.vrsta === "datum" && casXlsx(n, "datum", od1904) === undefined && odsek!.o.zetoni.some(([v]) => v === "d"))));
                  return neznano && w === "vidno" ? "dvom" : w;
                };
                const viden = (besedilo: string, d?: DelNiza) => {
                  const w = vidnost(d);
                  if (besedilo.trim()) (skrito ||= w === "skrito"), (pregled ||= w === "dvom");
                  return w !== "skrito";
                };
                if (typeof vsebina !== "string") besedilo = vsebina.filter((d) => viden(d.t, d)).map((d) => d.t).join("");
                else if (!viden(besedilo || " ")) (besedilo = ""), (skrito = true);
              }
            }
            if (!besedilo && !stevilke) continue;
            // prazne celice drzijo mesto stolpca; oddaljen naslov (npr. XFD) vrstice ne napihne
            if (stevilke && c.st <= CELIC) while (ven.length < c.st - 1) ven.push("");
            if (stevilke && c.vrsta === "b" && /\d/.test(besedilo)) besedilneStevilke.push(`${t.vrstice.length}:${ven.length}`);
            ven.push(besedilo);
          }
          if (prikaz) {
            if (!ven.some((c) => c.trim())) {
              if (vrsta.celice.some((c) => prikazano(c.niz))) vrzel.skrita(r);
              continue;
            }
            if (zIme) (zIme = false), t.celica(`[list: ${list.ime!.slice(0, 100)}]`), t.vrstica();
            const opis = vrzel.do(r);
            if (opis) t.celica(opis), t.vrstica();
          }
          if (!ven.length) continue;
          if (vrsta.vidnost === "skrito") skriteVrstice.push(t.vrstice.length);
          for (const c of ven) t.celica(c);
          t.vrstica();
          stevilkeVrstic.push(r);
        }
        if (stevilke && !prikaz) for (const [r1, c1, r2] of l.zdruzeni) {
          const mesto = (st: number) => {
            let [a, b] = [zacetek, stevilkeVrstic.length];
            while (a < b) {
              const c = (a + b) >> 1;
              if (stevilkeVrstic[c]! < st) a = c + 1;
              else b = c;
            }
            return a;
          };
          const [prva, zadnja] = [mesto(r1), mesto(r2 + 1) - 1];
          if (zadnja > prva && stevilkeVrstic[prva] === r1) zdruzene.push([prva, zadnja, c1 - 1]);
        }
        if (poln) throw DOVOLJ;
      }
    });
    return {
      vrstice: izid.vrstice,
      skrajsano: izid.skrajsano || poln,
      zacetkiListov,
      ...(stevilke && !prikaz ? { besedilneStevilke, stevilkeVrstic, ...(zdruzene.length ? { zdruzene } : {}) } : {}),
      ...(skriteVrstice.length ? { skriteVrstice } : {}),
      ...(skrito ? { skrito } : {}),
      ...(pregled ? { pregled } : {}),
      ...(neprebrano ? { neprebrano } : {}),
    };
  }
  const odsekCelice = (oblika: Oblika, c: Celica, n: number): { o: Odsek; negativna: boolean } | undefined => {
    if (c.vrsta === "s") return odsekStevila(oblika, n);
    const o = c.vrsta === "b" ? odsekBesedila(oblika) : undefined;
    return o && { o, negativna: false };
  };
  const dobesedno = (a: Zeton[]) => a.map(([v, b]) => (v === "l" ? b : "")).join("");
  /** Vsebina celice, kot jo pokaze Excel po odseku oblike; prazno = Excel ne pokaze nicesar. */
  function pokazi(c: Celica, n: number, oblika: Oblika, odsek: { o: Odsek; negativna: boolean } | undefined, od1904: boolean): Niz {
    if (c.vrsta === "d" || (c.vrsta === "b" && !odsek)) return c.niz;
    if (c.vrsta === "s" && !odsek) return (n < 0 ? "-" : "") + splosno(c.niz as string);
    const z = odsek!.o.zetoni;
    if (c.vrsta === "b") {
      const mesto = z.findIndex(([v]) => v === "@");
      if (mesto < 0) return dobesedno(z);
      const [pred, za] = [dobesedno(z.slice(0, mesto)), dobesedno(z.slice(mesto + 1))];
      return pred || za ? [{ t: pred }, ...(typeof c.niz === "string" ? [{ t: c.niz }] : c.niz), { t: za }] : c.niz;
    }
    const prvi = z.findIndex(([v]) => v === "d");
    if (prvi < 0) return prikazStevila(c.niz as string, odsek!);
    // negativno trajanje: Excel pokaze »####«, LibreOffice cas z minusom; stevilo zunaj koledarja ostane stevilo
    const cas = oblika.vrsta === "trajanje" && n < 0 ? `-${casXlsx(-n, "trajanje", od1904)}` : casXlsx(n, oblika.vrsta, od1904);
    if (cas === undefined) return (n < 0 ? "-" : "") + splosno(c.niz as string);
    // beseda pred datumom ali za njim (»Velja do «) je vidna, locila med deli datuma niso potrebna
    const [pred, za] = [dobesedno(z.slice(0, prvi)), dobesedno(z.slice(zadnjeMesto(z, (v) => v === "d") + 1))].map((b) => (/\p{L}/u.test(b) ? b : ""));
    return `${pred}${cas}${za}`;
  }
  /** Zdruzena celica s skrito prvo vrstico ali stolpcem se v Excelu in LibreOffice pokaze v prvi vidni celici obmocja. */
  function premakniZdruzene({ vrstice, skriteSt, stolpci, zdruzeni }: Prebran): void {
    const poSt = new Map(vrstice.map((v) => [v.st, v]));
    for (const [r1, c1, r2, c2] of zdruzeni) {
      const vir = poSt.get(r1);
      const i = vir ? vir.celice.findIndex((c) => c.st === c1) : -1;
      if (i < 0) continue;
      let [r, c] = [r1, c1];
      for (let h; (h = stolpci.find(([a, b, w]) => w === "skrito" && c >= a && c <= b)); ) c = h[1] + 1;
      while (r <= r2 && skriteSt.has(r)) r++;
      if ((r === r1 && c === c1) || r > r2 || c > c2) continue;
      const [celica] = vir!.celice.splice(i, 1);
      let cilj = poSt.get(r);
      if (!cilj) poSt.set(r, (cilj = { st: r, vidnost: "vidno", celice: [] })), vrstice.push(cilj);
      cilj.celice.push({ ...celica!, st: c, premaknjena: true });
      cilj.celice.sort((a, b) => a.st - b.st);
    }
    vrstice.sort((a, b) => a.st - b.st);
  }
  /** Obmocja, ki segajo v vrstico r (vrstice pri klicih narascajo). */
  function tekoca<T>(vsa: Array<{ o: Obseg; p: T }>): (r: number) => Array<{ o: Obseg; p: T }> {
    const y = vsa.sort((a, b) => a.o[0] - b.o[0]);
    let n = 0;
    let odprta: typeof y = [];
    return (r) => {
      while (n < y.length && y[n]!.o[0] <= r) odprta.push(y[n++]!);
      if (odprta.some(({ o }) => o[2] < r)) odprta = odprta.filter(({ o }) => o[2] >= r);
      return odprta;
    };
  }
  const prikazano = (n: Niz) => (typeof n === "string" ? n : n.map((d) => d.t).join("")).trim() !== "";
  /** Vrzeli v izpisu lista, da stevilke vrstic Excela ostanejo razvidne: »[vrstici 2-3 prazni]«. */
  function vrzeli(skriteSt: ReadonlySet<number>) {
    const skrite = [...skriteSt].sort((a, b) => a - b);
    let [k, zadnja, dodatnih] = [0, 0, 0];
    return {
      /** vrstica z vsebino, ki je v celoti skrita */
      skrita: (_r: number) => void dodatnih++,
      /** opis vrzeli med zadnjo izpisano vrstico in vrstico r */
      do(r: number): string {
        const [od, n] = [zadnja + 1, r - zadnja - 1];
        let skritih = dodatnih;
        for (; k < skrite.length && skrite[k]! < r; k++) if (skrite[k]! >= od) skritih++;
        (zadnja = r), (dodatnih = 0);
        if (n < 1) return "";
        const [ena, dveh, vec] = skritih >= n ? ["skrita", "skriti", "skrite"] : skritih ? ["", "skriti ali prazni", "skrite ali prazne"] : ["prazna", "prazni", "prazne"];
        return n === 1 ? `[vrstica ${od} ${ena}]` : n === 2 ? `[vrstici ${od}-${r - 1} ${dveh}]` : `[vrstice ${od}-${r - 1} ${vec}]`;
      },
    };
  }

  /** Vsebina lista zunaj celic: ali del (risba, komentarji, VML) vsebuje besedilo ali predmet, ki ga bralnik ne bere. Sama slika (logotip) ne. */
  function delImaVsebino(tip: string, xml: () => string, rok: number): boolean {
    let vsebina = false;
    try {
      prehodiXml(
        xml(),
        rok,
        (o) => {
          if (/^(?:c:chart|cx:chart|dgm:relIds|xdr:contentPart|xdr:oleObj)$/.test(o.ime)) vsebina = true;
        },
        (s, stars) => {
          if (!s.trim()) return;
          if (tip === "comments" ? stars === "t" : tip === "drawing" ? stars === "a:t" : !/^(?:x|o):/.test(stars)) vsebina = true;
        },
        () => (vsebina = true),
      );
    } catch (e) {
      // VML iz Excela ni vedno pravilen XML (<br> v polju), Excel ga vseeno pokaze
      if (tip !== "vmlDrawing" || (e as { razlog?: string }).razlog === "cas") throw e;
      return true;
    }
    return vsebina;
  }
  /** Tabela (ListObject) ali vrtilna tabela: obmocje in ime sloga. */
  function obmocjeTabele(xml: string, rok: number): Array<{ obseg: string; slog: string }> {
    let [ref, slog] = ["", ""];
    prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        if (o.zapira) return;
        if ((o.ime === "table" && !sklad.length) || o.ime === "location") ref = atribut(o.notr, "ref") ?? "";
        else if (o.ime === "tableStyleInfo" || o.ime === "pivotTableStyleInfo") slog = atribut(o.notr, "name") ?? "";
      },
      () => undefined,
    );
    return ref && slog ? [{ obseg: ref, slog }] : [];
  }

  // --- CSV --------------------------------------------------------------------------------------------------------------------------------

  /**
   * Locilo CSV: tisto, ki ima v najvec od prvih 50 vrstic isto stevilo pojavitev; ob izenacenju podpicje, nato tabulator, nato vejica. Steje se
   * zunaj narekovajev (polje odprejo samo na svojem zacetku, kot v vrsticeCsv). Vejica med stevkama ni dokaz (»Miza;10,50« je znesek), razen ce
   * zapis ni eno stevilo (»1,2,3«, »2026-01-05,11«).
   */
  function lociloCsv(s: string): string {
    const poVrsticah: string[] = [];
    let vNar = false;
    let zacetek = true;
    let vrstica = "";
    for (let i = 0; i < s.length && i < CELICA * 20 && poVrsticah.length < 50; i++) {
      const z = s[i]!;
      if (vNar && z === '"' && s[i + 1] === '"') i++;
      else if (z === '"' && (vNar || zacetek)) vNar = !vNar;
      else if (vNar) continue;
      else if (z !== "\n" && z !== "\r") {
        vrstica += z;
        zacetek = z === ";" || z === "\t" || z === "," || (zacetek && z === " ");
        continue;
      } else if (vrstica) poVrsticah.push(vrstica), (vrstica = "");
      zacetek = z !== '"';
      vrstica += vNar || z === '"' ? "\u0001" : "";
    }
    if (vrstica) poVrsticah.push(vrstica);
    const ocena = (locilo: string) => {
      const stetje = new Map<number, number>();
      for (const v of poVrsticah) {
        const n = (locilo === "," ? v.replace(/\d[\d.,:/-]*\d/g, (st) => (/^(?:\d+(?:[.,]\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/.test(st) ? "" : st)) : v).split(locilo).length - 1;
        if (n) stetje.set(n, (stetje.get(n) ?? 0) + 1);
      }
      return Math.max(0, ...stetje.values());
    };
    return [";", "\t", ","].reduce((a, c) => (ocena(c) > ocena(a) ? c : a), ";");
  }
  /**
   * Besedilo CSV: UTF-8, sicer windows-1250 (slovenski Excel) ali ISO-8859-2. Ta ima Š, Ž, š, ž na A9, AE, B9, BE, windows-1250 pa med 80 in
   * 9F: brez bajtov 80 do 9F in s takim bajtom ob crki je ISO-8859-2. Znaka © in ® za besedo nista crki.
   */
  function besediloCsv(b: Uint8Array): string {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch {
      const crka = (k: number | undefined) => k !== undefined && ((k >= 65 && k <= 90) || (k >= 97 && k <= 122) || k >= 0xc0);
      const velika = (k: number | undefined) => k !== undefined && ((k >= 65 && k <= 90) || (k >= 0xc0 && k <= 0xde));
      let iso = false;
      for (let i = 0; i < b.length; i++) {
        const k = b[i]!;
        if (k >= 0x80 && k <= 0x9f) return new TextDecoder("windows-1250").decode(b);
        if (((k === 0xb9 || k === 0xbe) && (crka(b[i - 1]) || crka(b[i + 1]))) || ((k === 0xa9 || k === 0xae) && (crka(b[i + 1]) || velika(b[i - 1])))) iso = true;
      }
      return new TextDecoder(iso ? "iso-8859-2" : "windows-1250").decode(b);
    }
  }
  /** CSV (RFC 4180, locilo po lociloCsv). Narekovaj sredi polja (Monitor 24") je znak, ne zacetek polja v narekovajih (kot Excel in LibreOffice). */
  function vrsticeCsv(b: Uint8Array, znakov = Infinity, rok = Infinity): { vrstice: string[][]; skrajsano: boolean } {
    let s = besediloCsv(b);
    if (s.includes("\u0000")) throw new Napaka("kodiranje");
    s = s.replace(/^﻿/, "");
    const locilo = lociloCsv(s);
    const t = tabela(znakov, rok);
    return t.zakljuci(() => {
      let celica = "";
      let narekovaj = false;
      for (let i = 0; i < s.length; i++) {
        const z = s[i];
        if (narekovaj) {
          if (z === '"' && s[i + 1] === '"') (celica += '"'), i++;
          else if (z === '"') narekovaj = false;
          else celica += z;
        } else if (z === '"' && !celica.trim()) narekovaj = true;
        else if (z === locilo) {
          t.celica(celica);
          celica = "";
          continue;
        } else if (z === "\n" || z === "\r") {
          if (z === "\r" && s[i + 1] === "\n") i++;
          t.celica(celica);
          t.vrstica();
          celica = "";
          continue;
        } else celica += z;
        if (celica.length > CELICA) throw new Napaka("bomba");
      }
      if (celica) t.celica(celica);
      t.vrstica();
    });
  }

  return { vrsticeXlsx, vrsticeCsv, delImaVsebino, obmocjeTabele };
}
export type JedroTabel = ReturnType<typeof jedroTabel>;
