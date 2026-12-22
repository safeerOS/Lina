import type { Robovi, Zamik } from "./dokument-postavitev.ts";
import type { JedroSveta } from "./dokument-svet.ts";
import type { Barva, JedroVidnosti, Tema, Videz } from "./dokument-vidnost.ts";
import type { Oznaka, Xml } from "./dokument-xml.ts";

/** Lastnosti DOCX: slogi, stevilcenje in nastavitve. Besedilo bere dokument-docx.ts. */

/** barva14: w14:textFill; Word jo pokaze namesto w:color, LibreOffice je ne pozna. desno: w:rtl ali w:cs, velja velikost w:szCs. */
export type VidezDocx = Videz & { barva14?: Barva; desno?: boolean; /** w:webHidden */ spletno?: boolean };
/** Oblikovanje iz sloga ali pogoja sloga tabele: znak (z visino vrstice odstavka), zamiki in senca odstavka, senca celice. */
type Pogoj = { znak: VidezDocx; zamik?: Zamik; odstavek?: Barva; celica?: Barva };
type Slog = Pogoj & { osnova?: string; tabela?: Barva; numId?: string; ilvl?: string; pogoji: Map<string, Pogoj>; pasV?: number; pasS?: number; novaStran?: boolean; /** robovi celic tabele */ robovi?: Robovi };
/** Slog z vsemi predniki; numSlog je prednik, ki doloca seznam, lastni so pogoji brez podedovanih. */
export type RazresenSlog = Omit<Slog, "osnova"> & { numSlog?: string; lastni: Map<string, Pogoj> };
export type Razlicica = Pogoj & { tabela?: Barva };
export type SlogiDocx = {
  privzeto: VidezDocx;
  /** privzeto z razlago LibreOffice (brez poudarka in sence teka iz docDefaults), ce sta dolocena */
  razlage: readonly VidezDocx[];
  privzetaSenca?: Barva;
  privzetiZnak?: VidezDocx;
  privzetaTabela?: string;
  privzetZamik?: Zamik;
  odstavek: (id: string | undefined) => RazresenSlog;
  /** odstavek ima slog, ki ga dokument ne doloca */
  brezOpisa: (id: string | undefined) => boolean;
  znak: (id: string | undefined) => VidezDocx | undefined;
  tabela: (id: string | undefined) => RazresenSlog | undefined;
  /** numId sloga seznama (w:numStyleLink) */
  seznam: (id: string) => string | undefined;
  /** zunaj slogov je element, ki ga tabela dovoljenega ne pozna */
  neznano: boolean;
};
/** desno: stevilka je poravnana v levo od zamika (w:lvlJc right) */
export type Raven = { start: number; oblika: string; zapis?: string; besedilo: string; pravno: boolean; znova?: number; slog?: string; videz: VidezDocx; zamik?: Zamik; desno?: boolean };
type PrepisRavni = Partial<Raven> & Pick<Raven, "videz">;
export type StevilcenjeDocx = {
  abstrakt: Map<string, { ravni: Map<number, Raven>; povezava?: string; slog?: string }>;
  /** ravni: w:lvlOverride/w:lvl, samo zapisane lastnosti */
  num: Map<string, { abs: string; zacetki: Map<number, number>; ravni: Map<number, PrepisRavni> }>;
  neznano?: boolean;
};

/** SAMOSTOJNA funkcija kot jedroXml. */
export function jedroSlogovDocx(x: Xml, vid: JedroVidnosti, svet: JedroSveta) {
  const { atribut, vklopljeno, prehodiXml } = x;
  const { POUDARKI, hex, mesaj, barvaTeme, barvaElementa, spremenjena } = vid;
  const { presojevalec } = svet.svet("docx");
  /** Stare lastnosti sledenih sprememb ne veljajo in se ne presojajo. */
  const jeStara = (sklad: readonly string[]) => sklad.some((y) => /^w:\w+Change$/.test(y));

  /** Mera v tockah: stevilo enot (w:sz polovice tocke, drugo dvajsetine) ali dolzina z enoto (»1pt«). */
  function mera(v: string | undefined, enot = 20): number | undefined {
    return /^\s*[-+]?\d+(?:\.\d+)?\s*$/.test(v ?? "") ? Number(v) / enot : svet.dolzina(v);
  }
  /**
   * Barva iz atributov (pravilo 2): Word vzame barvo teme, LibreOffice zapisano vrednost, zato sta pri neujemanju dve razlagi. Neveljavna
   * vrednost je neznana. razlaga 0 = Word, 1 = LibreOffice.
   */
  function barvaIz(o: Oznaka, vrednost: string, ime: string, odtenek: string, sencenje: string, tema: Tema, razlaga: 0 | 1): Barva {
    const [t, v] = [atribut(o.notr, ime), atribut(o.notr, vrednost)];
    if (t && t !== "none" && (razlaga === 0 || v === undefined)) return barvaTeme(tema, t, atribut(o.notr, odtenek), atribut(o.notr, sencenje));
    return v === undefined || v === "auto" ? "auto" : (hex(v) ?? "?");
  }
  const obeRazlagi = (f: (razlaga: 0 | 1) => Barva): Barva => {
    const [a, b] = [f(0), f(1)];
    return a === b || a === "?" ? a : a === "brez" || b === "brez" ? "?" : `${a}/${b}`;
  };
  const barvaZnaka = (o: Oznaka, vrednost: string, tema: Tema) => obeRazlagi((r) => barvaIz(o, vrednost, "w:themeColor", "w:themeTint", "w:themeShade", tema, r));
  /**
   * Ozadje iz w:shd: clear = polnilo, solid = barva vzorca, redek vzorec (do pct45) = mesanica; gost ali crtast vzorec in »nil« s polnilom
   * sta neznana (Word in LibreOffice ju narisata razlicno). Polnilo auto je izrecno »brez sence«.
   */
  const senca = (o: Oznaka, tema: Tema): Barva =>
    obeRazlagi((r) => {
      const polnilo = barvaIz(o, "w:fill", "w:themeFill", "w:themeFillTint", "w:themeFillShade", tema, r);
      const crta = barvaIz(o, "w:color", "w:themeColor", "w:themeTint", "w:themeShade", tema, r);
      const vzorec = atribut(o.notr, "w:val") ?? "clear";
      if (vzorec === "clear" || vzorec === "nil") return polnilo === "auto" ? "brez" : vzorec === "nil" ? "?" : polnilo;
      const [c, p] = [crta === "auto" ? "000000" : crta, polnilo === "auto" ? "ffffff" : polnilo];
      if (vzorec === "solid" && crta === "auto") return "?"; // Word crna, LibreOffice polnilo ali nic
      if (vzorec === "solid" || c === p) return c;
      const delez = Number(/^pct(\d\d?)$/.exec(vzorec)?.[1] ?? 100);
      return delez < 50 && c !== "?" && p !== "?" ? mesaj(c, p, delez / 100) : "?";
    });

  let polnilo14: VidezDocx | null = null; // w14:textFill ali w14:textOutline, katerega otroci se berejo
  /** Otrok w:rPr. Lastnosti, ki je tabela dovoljenega ne pozna, oznaci klicatelj. */
  function lastnostTeka(l: VidezDocx, o: Oznaka, tema: Tema): void {
    const val = atribut(o.notr, "w:val");
    switch (o.ime) {
      case "w:vanish":
        return void (l.skrit = vklopljeno(o.notr));
      case "w:webHidden":
        return void (l.spletno = vklopljeno(o.notr));
      case "w:specVanish":
        return void (vklopljeno(o.notr) && (l.skrit = true));
      case "w:color":
        return void (l.barva = barvaZnaka(o, "w:val", tema));
      case "w:sz":
      case "w:szCs": {
        const pt = mera(val, 2);
        if (pt !== undefined) l[o.ime === "w:sz" ? "pt" : "ptC"] = pt;
        return;
      }
      case "w:w": {
        const p = Number.parseFloat(val ?? "");
        // nad 200 % (najvec v Wordovem oknu) so besede razlomljene
        if (p > 200) l.dvom = true;
        else if (p > 0) l.sirina = p;
        return;
      }
      case "w:spacing":
        return void (l.razmik = mera(val));
      case "w:rtl":
      case "w:cs":
        return void (vklopljeno(o.notr) && (l.desno = true));
      case "w:highlight":
        return void (l.poudarek = val === "none" ? "brez" : (POUDARKI.get((val ?? "").toLowerCase()) ?? "?"));
      case "w:shd":
        return void (l.senca = senca(o, tema));
      case "w:vertAlign":
        return void (l.lega = val === "superscript" ? 1 : val === "subscript" ? -1 : 0);
      case "w:outline":
      case "w:shadow":
      case "w:emboss":
      case "w:imprint":
      case "w14:shadow":
      case "w14:glow":
      case "w14:reflection":
      case "w14:textOutline":
        if (vklopljeno(o.notr)) l.okras = true;
        if (o.ime === "w14:textOutline") polnilo14 = l;
        return;
      case "w:rFonts": {
        const izTeme = atribut(o.notr, "w:asciiTheme") ?? atribut(o.notr, "w:hAnsiTheme");
        const p = izTeme !== undefined ? (tema.get(izTeme.startsWith("major") ? "pisava:major" : "pisava:minor") ?? "") : (atribut(o.notr, "w:ascii") ?? atribut(o.notr, "w:hAnsi"));
        if (p !== undefined) l.pisava = p.toLowerCase();
        return;
      }
      case "w14:textFill":
        (l.barva14 = "?"), (polnilo14 = l);
    }
  }
  /** Polnilo in obris besedila w14 (globlje v w:rPr): noFill, enobarvno (z odtenki); preliv ostane neznan. */
  function lastnost14(o: Oznaka, sklad: readonly string[], tema: Tema): void {
    if (!polnilo14 || o.zapira) return;
    const [stars, dedek] = [sklad[sklad.length - 1], sklad[sklad.length - 2]];
    if (stars === "w14:textOutline" && o.ime === "w14:noFill") polnilo14.okras = undefined;
    else if (stars === "w14:textFill" && o.ime === "w14:noFill") polnilo14.barva14 = "brez";
    else if (stars === "w14:solidFill" && dedek === "w14:textFill") polnilo14.barva14 = barvaElementa(o, tema);
    else if (dedek === "w14:solidFill" && sklad[sklad.length - 3] === "w14:textFill") polnilo14.barva14 = spremenjena(polnilo14.barva14 ?? "?", o);
  }
  /** Zamiki, razmik in tabulatorji odstavka; natancna visina vrstice gre med lastnosti znaka, ker crke odreze. */
  function lastnostOdstavka(z: Zamik, l: VidezDocx, o: Oznaka, stars: string): void {
    const a = (...imena: string[]) => mera(imena.map((i) => atribut(o.notr, i)).find((v) => v !== undefined));
    if (stars === "w:tabs" && o.ime === "w:tab") {
      const lega = a("w:pos");
      if (lega !== undefined) z.tabi = { ...z.tabi, [lega]: /^(?:clear|bar)$/.test(atribut(o.notr, "w:val") ?? "") ? 0 : /^(?:center|right|end|decimal)$/.test(atribut(o.notr, "w:val") ?? "") ? 2 : 1 };
    } else if (stars !== "w:pPr") return;
    else if (o.ime === "w:ind") {
      const [levo, desno, viseca, prva] = [a("w:left", "w:start"), a("w:right", "w:end"), a("w:hanging"), a("w:firstLine")];
      if (levo !== undefined) z.levo = levo;
      if (desno !== undefined) z.desno = desno;
      if (viseca !== undefined || prva !== undefined) z.prva = viseca !== undefined ? -viseca : prva;
    } else if (o.ime === "w:spacing") {
      const [pred, po, vrstica, pravilo] = [a("w:before"), a("w:after"), a("w:line"), atribut(o.notr, "w:lineRule")];
      if (pred !== undefined) z.pred = pred;
      if (po !== undefined) z.po = po;
      if (vrstica !== undefined) (l.vrstica = pravilo === "exact" ? Math.max(0.1, vrstica) : 0), (z.delez = pravilo === "exact" || pravilo === "atLeast" ? 1 : vrstica / 12), (z.najmanj = pravilo === "atLeast" ? vrstica : 0);
    } else if (o.ime === "w:contextualSpacing") z.strnjen = vklopljeno(o.notr);
  }

  const ROB_CELICE: Record<string, keyof Robovi | undefined> = { "w:left": "levo", "w:start": "levo", "w:right": "desno", "w:end": "desno", "w:top": "zgoraj" };
  /** Robovi celice z dodanim robom (otrok w:tblCellMar ali w:tcMar); najvec: rob iz pogoja tabele velja le za nekatere celice, zato steje najvecji. */
  function robCelice(r: Robovi | undefined, o: Oznaka, najvec = false): Robovi {
    const k = ROB_CELICE[o.ime];
    return k ? { ...r, [k]: Math.max(najvec ? (r?.[k] ?? 0) : 0, mera(atribut(o.notr, "w:w")) ?? (atribut(o.notr, "w:w") === undefined ? 0 : Infinity)) } : (r ?? {});
  }

  // --- slogi -------------------------------------------------------------------------------------------------------------------------------

  const zdruziZamik = (spodnji: Zamik | undefined, zgornji: Zamik | undefined): Zamik | undefined =>
    spodnji && zgornji ? { ...spodnji, ...zgornji, tabi: spodnji.tabi && zgornji.tabi ? { ...spodnji.tabi, ...zgornji.tabi } : (zgornji.tabi ?? spodnji.tabi) } : (zgornji ?? spodnji);

  /** word/styles.xml: slogi znakov, odstavkov in tabel (s pogoji), privzeti slogi in docDefaults. */
  function slogiDocx(xml: string, tema: Tema, rok = Infinity): SlogiDocx {
    const slogi = new Map<string, Slog>();
    const privzeti = new Map<string, string>();
    const osnova: Slog = { znak: {}, pogoji: new Map() };
    let tren: Slog | null = null;
    let pogoj: Pogoj | null = null;
    let neznano = false;
    const neznan = presojevalec();
    if (xml) prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        const stars = sklad[sklad.length - 1] ?? "";
        const oznaciNeznano = () => {
          if (jeStara(sklad)) return;
          const c = pogoj ?? tren ?? (sklad.includes("w:docDefaults") ? osnova : null);
          if (c) c.znak.dvom = true;
          else neznano = true;
        };
        if (o.ime === "w:style") {
          tren = null;
          if (o.zapira || o.prazna) return;
          const id = atribut(o.notr, "w:styleId") ?? "";
          slogi.set(id, (tren = { znak: {}, pogoji: new Map() }));
          if (atribut(o.notr, "w:default") !== undefined && vklopljeno(o.notr, "w:default")) privzeti.set(atribut(o.notr, "w:type") ?? "", id);
          if (neznan(o, sklad)) oznaciNeznano();
          return;
        }
        if (o.ime === "w:tblStylePr") {
          pogoj = null;
          if (!tren || o.zapira || o.prazna) return;
          (tren as Slog).pogoji.set(atribut(o.notr, "w:type") ?? "", (pogoj = { znak: {} }));
          if (neznan(o, sklad)) oznaciNeznano();
          return;
        }
        if (o.zapira) return;
        // lastnosti znaka v privzetem odstavku shema ne pozna, LibreOffice pa jih da vsemu besedilu
        if (neznan(o, sklad) || (o.ime === "w:rPr" && !o.prazna && stars === "w:pPr" && sklad[sklad.length - 2] === "w:pPrDefault")) oznaciNeznano();
        const [dedek, pra] = [sklad[sklad.length - 2], sklad[sklad.length - 3]];
        const t = tren as Slog | null;
        if (stars === "w:style" && o.ime === "w:basedOn" && t) t.osnova = atribut(o.notr, "w:val");
        else if (stars === "w:numPr" && dedek === "w:pPr" && pra === "w:style" && t) {
          if (o.ime === "w:numId") t.numId = atribut(o.notr, "w:val");
          else if (o.ime === "w:ilvl") t.ilvl = atribut(o.notr, "w:val");
        } else if (o.ime.startsWith("w14:") && stars !== "w:rPr") lastnost14(o, sklad, tema);
        else if (t && (stars === "w:tblCellMar" || stars === "w:tcMar")) t.robovi = robCelice(t.robovi, o, stars === "w:tcMar");
        else {
          // stare lastnosti (w:rPrChange ...) imajo drugega dedka in ne veljajo
          const nad = stars === "w:tabs" ? pra : dedek;
          const cilj: Slog | Pogoj | null = nad === "w:style" ? t : nad === "w:tblStylePr" ? pogoj : nad === "w:rPrDefault" || nad === "w:pPrDefault" ? osnova : null;
          if (!cilj) return;
          if (stars === "w:rPr") lastnostTeka(cilj.znak, o, tema);
          else if (stars === "w:pPr" && o.ime === "w:pageBreakBefore" && t) t.novaStran = vklopljeno(o.notr);
          else if (stars === "w:tabs" || (stars === "w:pPr" && o.ime !== "w:shd")) lastnostOdstavka((cilj.zamik ??= {}), cilj.znak, o, stars);
          else if (o.ime === "w:shd") {
            if (stars === "w:pPr") cilj.odstavek = senca(o, tema);
            else if (stars === "w:tcPr") cilj.celica = senca(o, tema);
            else if (stars === "w:tblPr" && t) t.tabela = senca(o, tema);
          } else if (stars === "w:tcPr" && o.ime === "w:textDirection" && !/^(?:lr)?tbV?$/i.test(atribut(o.notr, "w:val") ?? "")) cilj.znak.dvom = true;
          else if (stars === "w:tblPr" && t && /^w:tblStyle(Row|Col)BandSize$/.test(o.ime)) t[o.ime === "w:tblStyleRowBandSize" ? "pasV" : "pasS"] = Number(atribut(o.notr, "w:val")) || 1;
        }
      },
      () => undefined,
    );

    const PRAZEN: RazresenSlog = { znak: {}, pogoji: new Map(), lastni: new Map() };
    const razreseni = new Map<string, RazresenSlog>();
    /** Slog z verigo basedOn (zanka in meja globine): blizja raven ima prednost, pogoji tabele se zdruzijo po vrsti. */
    const razresi = (id: string): RazresenSlog => {
      const ze = razreseni.get(id);
      if (ze) return ze;
      const r: RazresenSlog = { ...PRAZEN, znak: {}, pogoji: new Map(), lastni: slogi.get(id)?.pogoji ?? new Map() };
      const videni = new Set<string>();
      for (let i: string | undefined = id; i !== undefined && slogi.has(i) && !videni.has(i) && videni.size < 32; i = slogi.get(i)!.osnova) {
        videni.add(i);
        const s = slogi.get(i)!;
        r.znak = { ...s.znak, ...r.znak };
        r.zamik = zdruziZamik(s.zamik, r.zamik);
        r.novaStran ??= s.novaStran;
        r.odstavek ??= s.odstavek;
        r.celica ??= s.celica;
        r.tabela ??= s.tabela;
        r.robovi = { ...s.robovi, ...r.robovi };
        r.ilvl ??= s.ilvl;
        r.pasV ??= s.pasV;
        r.pasS ??= s.pasS;
        if (r.numId === undefined && s.numId !== undefined) (r.numId = s.numId), (r.numSlog = i);
        for (const [k, p] of s.pogoji) {
          const n = r.pogoji.get(k);
          r.pogoji.set(k, n ? { znak: { ...p.znak, ...n.znak }, zamik: zdruziZamik(p.zamik, n.zamik), odstavek: n.odstavek ?? p.odstavek, celica: n.celica ?? p.celica } : p);
        }
      }
      razreseni.set(id, r);
      return r;
    };
    const privzetOdstavek = privzeti.get("paragraph");
    const [privzetiZnak, privzetaTabela] = [privzeti.get("character"), privzeti.get("table")];
    const imaVidez = (v: VidezDocx) => Object.keys(v).some((k) => k !== "pisava" && k !== "lega" && k !== "vrstica");
    return {
      privzeto: osnova.znak,
      razlage: [osnova.znak, ...(osnova.znak.poudarek !== undefined || osnova.znak.senca !== undefined ? [{ ...osnova.znak, poudarek: undefined, senca: undefined }] : [])],
      privzetaSenca: osnova.odstavek,
      // privzeti slog znaka: LibreOffice njegovega oblikovanja ne uposteva
      privzetiZnak: privzetiZnak !== undefined && imaVidez(razresi(privzetiZnak).znak) ? razresi(privzetiZnak).znak : undefined,
      privzetaTabela,
      privzetZamik: osnova.zamik,
      neznano,
      odstavek: (id) => (id !== undefined && slogi.has(id) ? razresi(id) : privzetOdstavek !== undefined ? razresi(privzetOdstavek) : PRAZEN),
      brezOpisa: (id) => id !== undefined && !slogi.has(id),
      znak: (id) => (id !== undefined && slogi.has(id) ? razresi(id).znak : undefined),
      tabela: (id) => (id !== undefined && slogi.has(id) ? razresi(id) : undefined),
      seznam: (id) => (slogi.has(id) ? razresi(id).numId : undefined),
    };
  }

  /** Brez w:start se raven zacne z 0 (ISO 29500 17.9.25; enako LibreOffice). */
  const BREZ_RAVNI = { start: 0, oblika: "decimal", besedilo: "", pravno: false };
  /** word/numbering.xml: abstraktni seznami (ravni, povezave s slogi seznamov) in seznami (prepisi ravni in zacetkov). */
  function stevilcenjeDocx(xml: string, tema: Tema, rok = Infinity): StevilcenjeDocx {
    const st: StevilcenjeDocx = { abstrakt: new Map(), num: new Map() };
    let abs: { ravni: Map<number, Raven>; povezava?: string; slog?: string } | undefined;
    let num: { abs: string; zacetki: Map<number, number>; ravni: Map<number, PrepisRavni> } | undefined;
    let raven: PrepisRavni | undefined;
    let prepis = 0;
    let neznano = false;
    const neznan = presojevalec();
    prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        if (o.zapira) {
          if (o.ime === "w:lvl") raven = undefined;
          return;
        }
        const [stars, dedek] = [sklad[sklad.length - 1] ?? "", sklad[sklad.length - 2]];
        if ((neznan(o, sklad) || (o.ime === "w:rPr" && !o.prazna && stars === "w:pPr")) && !jeStara(sklad)) raven ? (raven.videz.dvom = true) : (neznano = true);
        const val = atribut(o.notr, "w:val");
        if (o.ime === "w:abstractNum") st.abstrakt.set(atribut(o.notr, "w:abstractNumId") ?? "", (abs = { ravni: new Map() }));
        else if (o.ime === "w:num") st.num.set(atribut(o.notr, "w:numId") ?? "", (num = { abs: "", zacetki: new Map(), ravni: new Map() }));
        else if (stars === "w:abstractNum" && abs && o.ime === "w:numStyleLink") abs.povezava = val;
        else if (stars === "w:abstractNum" && abs && o.ime === "w:styleLink") abs.slog = val;
        else if (stars === "w:num" && num && o.ime === "w:abstractNumId") num.abs = val ?? "";
        else if (stars === "w:num" && o.ime === "w:lvlOverride") prepis = Number(atribut(o.notr, "w:ilvl") ?? 0);
        else if (stars === "w:lvlOverride" && num && o.ime === "w:startOverride") num.zacetki.set(prepis, Number(val ?? 0));
        else if (o.ime === "w:lvl") {
          const l = Number(atribut(o.notr, "w:ilvl") ?? prepis);
          if (stars === "w:abstractNum") {
            const nova: Raven = { ...BREZ_RAVNI, videz: {} };
            abs?.ravni.set(l, (raven = nova));
          } else if (stars === "w:lvlOverride" && dedek === "w:num") num?.ravni.set(l, (raven = { videz: {} }));
          else raven = undefined;
        } else if (stars === "w:lvl" && raven) {
          if (o.ime === "w:start") raven.start = Number(val ?? 0);
          else if (o.ime === "w:numFmt") (raven.oblika = val ?? "decimal"), (raven.zapis = atribut(o.notr, "w:format"));
          else if (o.ime === "w:lvlText") raven.besedilo = val ?? "";
          else if (o.ime === "w:isLgl") raven.pravno = vklopljeno(o.notr);
          else if (o.ime === "w:lvlRestart") raven.znova = Number(val ?? 0);
          else if (o.ime === "w:pStyle") raven.slog = val;
          else if (o.ime === "w:lvlPicBulletId") raven.oblika = "bullet";
          else if (o.ime === "w:lvlJc") raven.desno = val === "right" || val === "end";
        } else if (stars === "w:rPr" && dedek === "w:lvl" && raven) lastnostTeka(raven.videz, o, tema);
        else if (raven && ((stars === "w:pPr" && dedek === "w:lvl") || (stars === "w:tabs" && sklad[sklad.length - 3] === "w:lvl"))) lastnostOdstavka((raven.zamik ??= {}), raven.videz, o, stars);
        else if (o.ime.startsWith("w14:")) lastnost14(o, sklad, tema);
      },
      () => undefined,
    );
    return { ...st, neznano };
  }

  /** word/settings.xml: samo neposredni otroci korena (komentar, CDATA ali gnezden element ne velja); bg1 ... iz w:clrSchemeMapping. */
  function nastavitveDocx(xml: string | undefined, rok = Infinity): { sodeStrani: boolean; prikaziOzadje: boolean; preslikava: Map<string, string>; neznano: boolean } {
    const n = { sodeStrani: false, prikaziOzadje: false, preslikava: new Map<string, string>(), neznano: false };
    const neznan = presojevalec();
    if (xml) prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        if (o.zapira) return;
        if (neznan(o, sklad)) n.neznano = true;
        if (sklad.length !== 1 || sklad[0] !== "w:settings") return;
        if (o.ime === "w:evenAndOddHeaders") n.sodeStrani = vklopljeno(o.notr);
        else if (o.ime === "w:displayBackgroundShape") n.prikaziOzadje = vklopljeno(o.notr);
        else if (o.ime === "w:clrSchemeMapping") for (const k of ["bg1", "t1", "bg2", "t2"]) if (atribut(o.notr, `w:${k}`) !== undefined) n.preslikava.set(k, atribut(o.notr, `w:${k}`)!);
      },
      () => undefined,
    );
    return n;
  }

  /** word/fontTable.xml: vdelana pisava ima lahko zamenjane znake, nadomestna pisava simbolov pokaze simbole namesto crk. */
  function pisaveDocx(xml: string, rok = Infinity): boolean {
    let [neznano, ime] = [false, ""];
    const neznan = presojevalec();
    prehodiXml(
      xml,
      rok,
      (o, sklad) => {
        if (o.zapira) return;
        if (o.ime === "w:font") ime = (atribut(o.notr, "w:name") ?? "").toLowerCase();
        if (neznan(o, sklad) || (o.ime === "w:altName" && (atribut(o.notr, "w:val") ?? "").split(",").some((a) => vid.jeSimbolna(a.trim().toLowerCase()) && !vid.jeSimbolna(ime)))) neznano = true;
      },
      () => undefined,
    );
    return neznano;
  }

  return { BREZ_RAVNI, mera, senca, barvaZnaka, lastnostTeka, lastnost14, lastnostOdstavka, robCelice, zdruziZamik, jeStara, nastavitveDocx, slogiDocx, stevilcenjeDocx, pisaveDocx };
}
export type JedroSlogovDocx = ReturnType<typeof jedroSlogovDocx>;
