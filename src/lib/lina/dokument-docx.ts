import type { Barva, JedroVidnosti, Tema, Vidnost } from "./dokument-vidnost.ts";
import type { Oznaka, Xml } from "./dokument-xml.ts";
import type { JedroPostavitve, Lik, Meje, Mera, Pas, Prostor, Rob, Robovi, Stran, Zamik } from "./dokument-postavitev.ts";
import type { JedroSlogovDocx, Raven, Razlicica, RazresenSlog, SlogiDocx, StevilcenjeDocx, VidezDocx } from "./dokument-docx-slogi.ts";
import type { JedroSveta, SledPolj } from "./dokument-svet.ts";

type Oznake = { skrito: boolean; pregled?: boolean; neprebrano?: boolean };
/** Opomba je prebrana pred telesom; njene oznake veljajo sele, ko ima viden sklic. */
export type OpombaDocx = { besedilo: string; oznake: Oznake; rabljena?: boolean };
/**
 * Sled cez dele enega dokumenta: kaj je bilo izpusceno (skrito), kaj ni preverjeno (pregled = NEPREVERJENO, pravilo 4) ali prebrano
 * (neprebrano), ozadje strani, glave in noge po odsekih (r:id -> ali se pokaze: dvom = le, ce ima odsek vec strani, kot je dokazano) in
 * opombe po oznaki sklica. slika: del ima sliko. stran: ta del je glava ali noga strani te velikosti. polja: sklici in stevilke strani, ki se
 * presodijo na koncu. lastnost, ime, vezava: lastnosti in ime dokumenta, vrednost vezanega polja (undefined = cilja ni, null = ni razresljiva).
 */
export type SledDocx = Oznake & {
  slika?: boolean;
  ozadje: Barva[];
  prikaziOzadje?: boolean;
  sodeStrani?: boolean;
  vOpombah?: boolean;
  glave: Map<string, { tip: "header" | "footer"; vidna: Vidnost; stran: Stran }>;
  opombe: Map<string, OpombaDocx>;
  stran?: Stran;
  polja: SledPolj;
  lastnost?: (ime: string) => string | undefined;
  ime?: string;
  vezava?: (id: string, pot: string) => string | null | undefined;
};

/** Bralnik DOCX; SAMOSTOJNA funkcija kot jedroXml. */
export function jedroDocx(x: Xml, vid: JedroVidnosti, svet: JedroSveta, post: JedroPostavitve, lastnostiDocx: JedroSlogovDocx) {
  const { atribut, vklopljeno, odkodirajXml, prehodiXml, zbiralnik } = x;
  const { POUDARKI, hex, presodi, zdruzi, poPisavi, barvaElementa, spremenjena, izSimbolov, stevilkaSeznama } = vid;
  const { BREZ_RAVNI, mera: beriMero, senca, barvaZnaka, lastnostTeka, lastnost14, lastnostOdstavka, robCelice, zdruziZamik, jeStara, slogiDocx } = lastnostiDocx;
  const { presojevalec, neznanoBesedilo } = svet.svet("docx");
  const mnozica = (s: string) => new Set(s.split(" "));

  // --- zaprti svet (pravilo 10): besedilo je navadno samo na znani poti -------------------------------------------------------------------

  /** Elementi, skozi katere je besedilo vidno. Vse drugo je neznano: besedilo v njem se ne izpise in dobi oznako neprebrano. */
  const NOSILCI = mnozica(
    "w:document w:body w:hdr w:ftr w:footnotes w:endnotes w:footnote w:endnote w:sdt w:sdtContent w:customXml w:smartTag w:hyperlink w:fldSimple w:ins w:moveTo w:dir w:bdo w:ruby w:rt w:rubyBase " +
      "w:drawing w:pict wp:inline wp:anchor a:graphic a:graphicData wpc:wpc wpg:wgp wpg:grpSp wps:wsp wps:txbx w:txbxContent v:group v:shape v:rect v:roundrect v:oval v:line v:polyline v:arc v:curve v:image v:textbox " +
      "m:oMathPara m:oMath m:e m:num m:den m:sup m:sub m:deg m:fName m:lim m:f m:sSup m:sSub m:sSubSup m:sPre m:rad m:nary m:d m:m m:mr m:eqArr m:limLow m:limUpp m:acc m:bar m:groupChr m:func m:box m:borderBox",
  );
  const BLOK = mnozica(" w:body w:tc w:txbxContent w:hdr w:ftr w:footnote w:endnote w:sdtContent w:customXml w:ins w:moveTo");
  /** Nosilci, ki smejo stati samo tu: odstavka v odstavku, teka v teku ali besedila brez teka Word in LibreOffice ne pokazeta. */
  const STARSI = new Map([
    ["w:t", mnozica("w:r")],
    ["m:t", mnozica("m:r")],
    ["w:r", mnozica("w:p w:hyperlink w:fldSimple w:ins w:moveTo w:dir w:bdo w:smartTag w:customXml w:sdtContent w:rt w:rubyBase")],
    ["m:r", mnozica("m:oMath m:e m:num m:den m:sup m:sub m:deg m:fName m:lim")],
    ["w:p", BLOK],
    ["w:tbl", BLOK],
    ["w:tr", mnozica("w:tbl w:sdtContent w:customXml w:ins w:moveTo")],
    ["w:tc", mnozica("w:tr w:sdtContent w:customXml")],
  ]);
  const jeNosilec = (ime: string, stars: string) => STARSI.get(ime)?.has(stars) ?? NOSILCI.has(ime);
  /** Pot do lika z besedilom, kot jo pisejo programi; lika drugje (brez wp:inline ali wp:anchor, brez a:graphic, zunaj teka) LibreOffice ne narise. */
  const POT_LIKA = /(?:^| )w:r (?:w:drawing wp:(?:inline|anchor) a:graphic a:graphicData(?: wp[cg]:\w+)* wps:wsp|w:pict(?: v:\w+)+)$/;
  /** Vrste likov WordArt (o:spt): napisa (v:textpath) v liku druge ali nezapisane vrste LibreOffice ne narise. */
  const VRSTA_NAPISA = /^(?:2[4-9]|3[01]|13[6-9]|1[4-6]\d|17[0-5])$/;
  /** Znani elementi, katerih besedilo ni besedilo dokumenta (kode polj, odmiki, priloge); brez oznake. */
  const BREZ_BESEDILA = mnozica("w:instrText w:delInstrText w:fldData w:binData wp:posOffset wp:align wp14:pctWidth wp14:pctHeight wp14:pctPosHOffset wp14:pctPosVOffset o:LinkType o:LockedField o:FieldCodes");
  /** Vidna vsebina, ki je zapisana drugje ali kot slika (grafikon, SmartArt, vdelan dokument, danasnji datum): neprebrano. */
  const DRUGJE = mnozica("w:object w:altChunk w:subDoc w:control c:chart cx:chart dgm:relIds w:dayShort w:dayLong w:monthShort w:monthLong w:yearShort w:yearLong");
  /** Polja brez shranjenega izida, ki nic ne pokazejo ali pokazejo samo stevilko strani. */
  const POLJA_BREZ_VSEBINE = /^\s*(?:PAGE|NUMPAGES|SECTIONPAGES|SECTION|XE|TC|TA|RD|SET|ASK|PRIVATE|NEXT|NEXTIF|SKIPIF|TOC|INDEX|HYPERLINK|FORMTEXT|FORMCHECKBOX|FORMDROPDOWN|INCLUDEPICTURE|ADVANCE)\b/i;
  /** Elementi z lastnostmi, ki jih beremo; vsi drugi neznani elementi so samo preskoceni. */
  const LASTNOSTI = mnozica("w:rPr w:pPr w:tblPr w:tblPrEx w:tblGrid w:trPr w:tcPr w:sectPr w:sdtPr w:fldChar wps:spPr wps:style wps:bodyPr wpg:grpSpPr wp:positionH wp:positionV m:dPr");

  // --- besedilo -----------------------------------------------------------------------------------------------------------------------------

  /** Od kod je stevilka odstavka: slog ali neposredno w:numPr. */
  type Vir = { slog?: string; numId?: string; ilvl?: string };
  /** zapis: ze presteta stevilka po razlagi LibreOffice */
  type SkritVir = Vir & { zapis: Array<string | null> };
  type Odstavek = Vir & { senca?: Barva; konec: VidezDocx; /** neposredne lastnosti odstavka, ki veljajo za vse znake */ lastno: VidezDocx; zamik: Zamik; mera: Mera; novaStran?: boolean; okvir?: { kljuc: string; sirina?: number; visina: number; tocna: boolean; lik: Lik }; /** zadnji odstavek odseka */ odsek?: boolean; brisan: boolean; izpisano: boolean; ostevilcen: boolean; polja: string[]; /** seznam odstavka s skritim koncem, ki se nadaljuje tu ("" = brez) */ nadaljevanje?: string; imaSkrito?: boolean; /** v celoti skrit odstavek tik pred tem */ skritPred?: SkritVir };
  /** deli: besedilo in sklici opomb po vrsti */
  type Tek = { l: VidezDocx; slog?: string; deli: Array<string | { opomba: string }>; polja: Polje[]; neprebrano: boolean; prelomov: number; strani: number };
  type Celica = { prostor: Prostor; /** za tabele v celici in pasovi besedila od njenega roba */ meje: Meje; pasovi: Pas[]; brezPreloma?: boolean; navpicno?: boolean; /** w:tcW v pt */ zelena?: number; robovi?: Robovi; senca?: Barva; skrita?: Vidnost; /** za odstavkom s slogom brez opisa LibreOffice opusti pisavo iz sloga tabele */ brezSloga?: boolean; razpon: number; zdruzena?: "zacetek" | "nadaljevanje"; razlicice?: readonly Razlicica[] };
  type Tabela = { slog?: string; senca?: Barva; videzi: number[]; vrstica: number; stolpec: number; mreza: number; vrsticaSenca?: Barva; /** sirine stolpcev mreze in zamik tabele v pt */ stolpci: number[]; /** w:tblW v pt; delez = od sirine prostora, ki je znana sele na koncu; robovi vseh celic */ sirina?: number; delez?: number; samodejna?: boolean; robovi?: Robovi; zamik: number; /** 0 levo, 0,5 na sredini, 1 desno */ poravnava: number; odDesne?: boolean; stalna: boolean; /** celice odprte vrstice */ celice: Array<Pick<Celica, "meje" | "pasovi" | "razpon" | "zelena"> & { od: number; robova: number }>; plavajoca?: Lik; /** zadnja vrsta, zaradi katere LibreOffice stolpce potisne s strani */ potisnjena?: boolean; /** natancna in ocenjena visina vrstice, y vsebine po celicah */ tocna?: number; visina: number; /** prostor in zgornji rob celic */ vsebina: Array<readonly [Prostor, number]>; /** prostori celic z navpicnim besedilom */ navpicne: Prostor[]; y0: number; dvom?: boolean; vrsticaDvom?: boolean; celica?: Celica; spodaj: readonly Barva[]; zdruzeni: Set<number>; /** ob slogu brez opisa LibreOffice od tam naprej opusti sence celic */ brezSenc?: boolean };
  /**
   * Odprto polje (w:fldChar, w:fldSimple) ali vezano kontrolno polje. ulov: izpis, ki caka na presojo: koda polja (se ne pokaze), izid polja, ki
   * ga program izracuna sam, vsebina vezanega polja.
   */
  type Koda = { ukaz: string; izid: boolean; zaklenjeno: boolean; vrsta: string; ulov?: string[]; /** prikaz polja obrazca (spustni seznam, potrditveno polje) */ prikaz?: string; vezava?: { vrednost: string | null; kontrola: Kontrola } };
  /** w:sdtPr: vezava na podatke, datum in izbire (vrednost -> prikazano besedilo). */
  type Kontrola = { vezava?: { id: string; pot: string }; datum?: boolean; potrditev?: boolean; izbire: Map<string, string> };
  type Skupina = { odX: number; odY: number; x: number; y: number; mx: number; my: number };
  type Otrok = { x: number; y: number; sirina: number; visina: number; besedilo: boolean; neprosojen: boolean };
  /** Notranja robova besedilnega polja, rast z besedilom, navpicno besedilo, vrstice brez preloma, stolpci in razmik med njimi. */
  type Polnjenje = { robX: number; robY: number; raste: boolean; navpicno?: boolean; brezPreloma?: boolean; stolpcev?: number; razmik?: number };
  /** Odprt lik (wp:anchor, wp:inline, zunanji element VML); polja: prostor besedila in visina polja. */
  type OdprtLik = { lik: Lik; vrstici: boolean; /** wp:effectExtent zgoraj in spodaj skupaj */ ucinek?: number; brezOvijanja: boolean; spredaj: boolean; neprosojen: boolean; neznan: boolean; os: "x" | "y"; mere: Record<string, number>; polja: Array<Polnjenje & { polje: Polje; prostor: Prostor; visina?: number }>; /** stevilo polj pred odprtim wps:wsp */ prejPolj?: number; skupine: Skupina[]; otroci: Otrok[]; otrok?: Otrok; /** relativna velikost: od cesa je delez in najmanjsi del zapisane mere */ odDeleza?: string; skrcen: { sirina: number; visina: number } };
  type Oblika = { /** polnilo morda ne pokrije obmocja besedila */ prazna?: boolean; /** del sirine in visine lika, ki ga ima besedilo */ delez?: readonly [number, number]; polnilo?: Barva; slogovno?: Barva; pisava?: Barva; idx?: number; skrita?: Vidnost; /** lik je vrste WordArt */ napis?: boolean };
  /**
   * Zgodba je telo dela, opomba ali vsebina enega besedilnega polja; polje ima svoje teke, odstavke in tabele, od sidra podeduje samo skritost.
   * prozorna: polje brez polnila; samodejna barva se v LibreOffice ne prilagodi temu, kar je pod njim.
   * negotova: prozorno polje, pod katerim je lahko drug lik ali slika (beli napis na sliki je viden).
   */
  /** Koncano polje caka na konec sidrnega teka: skrito sidro zavrze tudi njegove oznake. */
  type Polje = { besedilo: string; oznake: Oznake };
  type Zgodba = { vrsta: "telo" | "polje" | "opomba"; prostor: Prostor; meje: Meje; /** odprt okvir odstavkov (w:framePr) */ okvir?: { kljuc: string; prostor: Prostor }; liki: OdprtLik[]; kontrole: Kontrola[]; oznake: Oznake; teki: Tek[]; odstavki: Odstavek[]; tabele: Tabela[]; kode: Koda[]; deli: string[] | null; spodaj: readonly Barva[]; skrita?: Vidnost; osnova?: VidezDocx; prozorna: boolean; negotova: boolean; skritPred: SkritVir | null; nadaljuj: Odstavek | null; zadnji: string; lega: number };
  type Stevec = { c: Array<number | undefined>; zaceti: Set<string> };

  const NESKRIT: VidezDocx = { skrit: false };
  const BREZ_TABELE: readonly Razlicica[] = [{ znak: {} }];
  const novaSled = (): SledDocx => ({ skrito: false, ozadje: ["ffffff"], glave: new Map(), opombe: new Map(), polja: svet.novaSledPolj() });
  const EMU = 12700;

  /**
   * DOCX: besedilo dela (telo, glava, noga, opombe), kot ga pokaze Word. O teku se odloci ob njegovem koncu (rPr za w:t ne izpusti
   * besedila) po verigi tek, slog znaka, slog odstavka, slog tabele, docDefaults; ozadje: poudarek, senca teka, odstavek, celica, tabela,
   * besedilno polje, stran. Kjer Word in LibreOffice pokazeta drugace, je izid »dvom« (pregled), pri stevilkah seznamov »?« (neprebrano).
   */
  function besediloDocx(xml: string, rok = Infinity, znakov = Infinity, tabele = false, slogi: SlogiDocx = slogiDocx("", new Map()), tema: Tema = vid.preberiTemo(undefined, undefined, Infinity), stevilcenje?: StevilcenjeDocx, sled: SledDocx = novaSled()): string {
    const ven = zbiralnik(znakov);
    const zgodba = (deli: string[] | null, spodaj: readonly Barva[], oznake: Oznake, vrsta: Zgodba["vrsta"] = "telo"): Zgodba => ({ vrsta, prostor: { y: 0 }, meje: post.noveMeje(), liki: [], kontrole: [], oznake, teki: [], odstavki: [], tabele: [], kode: [], deli, spodaj, prozorna: false, negotova: false, nadaljuj: null, skritPred: null, zadnji: "", lega: 0 });
    const zgodbe: Zgodba[] = [zgodba(null, sled.ozadje, sled)];
    let z = zgodbe[0]!;
    let celic = 0; // odprte celice (izpis tabel): v njih je prelom presledek, vrstica tabele je ena vrstica
    let zona = 0; // globina neznanega elementa (+1), 0 = na znani poti
    let beriLastnosti = false;
    const oblike: Oblika[] = [];
    /** Zapisana mera; tista, ki je bralnik ne zna prebrati (»500%« v w:tblInd), je neznana. */
    const mera = (v: string | undefined): number | undefined => {
      const pt = beriMero(v);
      if (v && pt === undefined) z.oznake.pregled = true;
      return pt;
    };
    /** Izklopljen atribut VML (»f«). */
    const jeNe = (o: Oznaka, ime: string) => /^(?:f|false|0|off)$/i.test(atribut(o.notr, ime) ?? "");
    const NEPROSOJNO = /^(?:1|1\.0|100%|65536f)?$/;
    /** Obmocje besedila v obliki, ki ni pravokotnik (delez sirine in visine). */
    const OBMOCJA: ReadonlyArray<readonly [RegExp, readonly [number, number]]> = [
      [/^(?:star[45]|sun|moon|lightningBolt)$/, [0.25, 0.25]],
      [/^(?:triangle|rtTriangle|diamond|upDownArrow|arc|star(?:7|12|16|24|32)|heart|irregularSeal[12]|quadArrow\w*|(?:leftUp|leftRightUp|bentUp)Arrow|(?:left|right)Brace|math(?:Plus|Minus|Divide)|flowChart(?:Decision|Collate|Sort|Extract|Merge|OfflineStorage))$/, [0.5, 0.5]],
      [/^(?:upArrow|downArrow|(?:ellipseR|r)ibbon2?|pentagon|flowChart(?:InputOutput|Preparation|ManualOperation|MagneticDrum))$/, [0.55, 1]],
    ];
    const RAVNA_POT = "m,l,21600r21600,l21600,xe"; // pravokotnik v v:shape in v:shapetype
    const potiVml = new Map<string, string>();
    const vrsteNapisov = new Set<string>();
    let risba: { skrita?: Vidnost } = {};
    let likov = 0;
    let rob: Rob = post.novRob();
    /** Mere odseka, ki se bere, in visine besedila med izrecnimi prelomi strani. */
    let stran: Partial<Stran> = {};
    let visine: number[] = [];
    /** Stolpci odseka (w:cols). */
    let stolpci: { stevilo: number; razmik: number; sirine: Array<[number, number]>; enaki?: boolean } = { stevilo: 1, razmik: 36, sirine: [] };
    let [odsekov, vrstaOdseka] = [0, "nextPage"];
    let seznamPolja: { vnosi: string[]; izbran?: number; privzet?: number } | null = null;
    let potrditev: { izbrana?: boolean; privzeta?: boolean } | null = null;
    let odsek: Array<{ tip: "header" | "footer"; vrsta: string; id: string }> = [];
    let prvaStran = false;
    const velja = new Map<string, string>(); // glave in noge po vrsti; odsek brez svoje jih podeduje
    let opomba = ""; // odprta opomba (vrsta:w:id)
    let locilo = false; // odprta opomba je locilo (w:type)
    let vecLikov: boolean | undefined;
    /** Lik v vrstici (wp:inline) drugega ne prekrije: za prekrivanje je vsaj eden zasidran. Nadomestna veja mc je ze izpuscena. */
    const drugiLiki = () => {
      if (vecLikov === undefined) {
        let [n, zasidran] = [0, false];
        prehodiXml(
          xml,
          rok,
          (o) => {
            if (o.zapira) return;
            if (/^(?:pic:pic|wps:wsp|v:(?:shape|rect|roundrect|oval))$/.test(o.ime)) n++;
            zasidran ||= o.ime === "wp:anchor" || (o.ime.startsWith("v:") && slogVml(o).get("position") === "absolute");
          },
          () => undefined,
        );
        vecLikov = zasidran && n > 1;
      }
      return vecLikov;
    };
    const prelom = () => (celic ? " " : "\n");
    const [zaznamki, stevecPolja] = [svet.zbirnikZaznamkov(sled.polja.cilji), svet.stevciPolj()];
    /** Mesto notranjega polja, ki lovi izpis (0 = nobeno); zaznamek zbira besedilo svoje zgodbe in svojega polja. */
    const lovec = () => {
      let i = z.kode.length;
      while (i > 0 && !z.kode[i - 1]!.ulov) i--;
      return i;
    };
    /** dodano: stevilka seznama in vsebina besedilnega polja nista besedilo zaznamka. */
    const izhod = (s: string, dodano = false) => {
      if (!s) return;
      z.zadnji = s[s.length - 1]!;
      const i = lovec();
      if (!dodano) zaznamki.dodaj(s, zgodbe.length * 1000 + i);
      if (i) return void z.kode[i - 1]!.ulov!.push(s);
      if (z.deli) z.deli.push(s);
      else ven.dodaj(s);
    };

    // --- vidnost ---
    /** Word slogom izmenicno sesteva skritost (ISO 29500 17.7.3), LibreOffice le znaku in odstavku in prezre privzeto; neujemanje = dvom. */
    const skritost = (tek?: boolean, znak?: boolean, odst?: boolean, tab?: boolean): Vidnost => {
      if (tek !== undefined) return tek ? "skrito" : "vidno";
      const lo = znak && odst ? false : (znak ?? odst ?? tab ?? false);
      const word = !!slogi.privzeto.skrit || (znak === true) !== ((odst === true) !== (tab === true));
      return lo !== word ? "dvom" : lo ? "skrito" : "vidno";
    };
    const razliciceSloga = new Map<RazresenSlog, Map<string, readonly Razlicica[]>>();
    /** Oblikovanje celice po slogu tabele: osnovna razlicica in vsaka negotova (zadnja vrstica in stolpec, kot, sirina pasov, podedovani pogoji). */
    const razlicice = (t: Tabela | undefined): readonly Razlicica[] => {
      if (!t) return BREZ_TABELE;
      const s = slogi.tabela(t.slog ?? slogi.privzetaTabela);
      if (!s || !t.celica) return BREZ_TABELE;
      if (t.celica.razlicice) return t.celica.razlicice;
      const [pasV, pasS] = [s.pasV ?? 1, s.pasS ?? 1];
      // celice z isto lego v pasovih (perioda dveh pasov, prva posebej) imajo isto oblikovanje
      const lega = (n: number, pas: number) => (n > 0 ? 1 + (n % (2 * pas)) : 0);
      const kljuc = [t.slog === undefined, !!t.celica.brezSloga, t.videzi.join(), lega(t.vrstica, pasV), lega(t.stolpec, pasS), t.mreza === t.stolpec ? "" : lega(t.mreza, pasS)].join("|");
      const kes = razliciceSloga.get(s) ?? new Map<string, readonly Razlicica[]>();
      if (!kes.size) razliciceSloga.set(s, kes);
      const ze = kes.get(kljuc);
      if (ze) return (t.celica.razlicice = ze);
      const iz = (pogoji: readonly string[], mapa = s.pogoji): Razlicica => {
        let r: Razlicica = { znak: s.znak, odstavek: s.odstavek, celica: s.celica, tabela: s.tabela };
        for (const k of pogoji) {
          const p = mapa.get(k);
          if (p) r = { znak: { ...r.znak, ...p.znak }, odstavek: p.odstavek ?? r.odstavek, celica: p.celica ?? r.celica, tabela: r.tabela };
        }
        return r;
      };
      const pogoji = (videz: number, stolpec: number, pasV: number, pasS: number): string[] => {
        const [prvaV, prviS] = [!!(videz & 0x20), !!(videz & 0x80)];
        const [v, c] = [t.vrstica - (prvaV ? 1 : 0), stolpec - (prviS ? 1 : 0)];
        const p = ["wholeTable"];
        if (!(videz & 0x400) && c >= 0) p.push(`band${(Math.floor(c / pasS) % 2) + 1}Vert`);
        if (!(videz & 0x200) && v >= 0) p.push(`band${(Math.floor(v / pasV) % 2) + 1}Horz`);
        if (prviS && t.stolpec === 0) p.push("firstCol");
        if (prvaV && t.vrstica === 0) p.push("firstRow");
        if (prvaV && prviS && t.vrstica === 0 && t.stolpec === 0) p.push("nwCell");
        return p;
      };
      const izid: Razlicica[] = [];
      if (!s.pogoji.size) izid.push(iz([]));
      else {
        for (const videz of t.videzi) {
          const osnovni = pogoji(videz, t.stolpec, pasV, pasS);
          izid.push(iz(osnovni));
          // zadnja vrstica in stolpec med branjem nista znana; ce sta oznacena (w:tblLook), nimata oblikovanja pasu
          for (const [k, da, pas] of [["lastRow", videz & 0x40, "Horz"], ["lastCol", videz & 0x100, "Vert"], ["seCell", videz & 0x40 && videz & 0x100, "-"], ["neCell", videz & 0x20 && videz & 0x100 && t.vrstica === 0, "-"], ["swCell", videz & 0x40 && videz & 0x80 && t.stolpec === 0, "-"]] as const)
            if (da && (s.pogoji.has(k) || osnovni.some((o) => o.endsWith(pas) && s.pogoji.has(o)))) izid.push(iz([...osnovni.filter((o) => !o.endsWith(pas)), k]));
          // kot prve vrstice in prvega stolpca: prednost ima vrstica (vgrajeni slog Colorful Shading), brez nwCell pa po ISO 29500 stolpec
          if (osnovni.includes("firstCol") && osnovni.includes("firstRow") && !s.pogoji.has("nwCell")) izid.push(iz([...osnovni.filter((k) => k !== "firstCol" && k !== "nwCell"), "firstCol", "nwCell"]));
          if (pasV !== 1 || pasS !== 1) izid.push(iz(pogoji(videz, t.stolpec, 1, 1)));
          if (t.mreza !== t.stolpec) izid.push(iz(pogoji(videz, t.mreza, pasV, pasS)));
          // podedovane pogoje (basedOn) uposteva samo Word
          if (s.lastni.size !== s.pogoji.size || [...s.pogoji].some(([k, p]) => s.lastni.get(k) !== p)) izid.push(iz(osnovni, s.lastni));
        }
      }
      if (t.slog === undefined || t.celica.brezSloga) izid.push(BREZ_TABELE[0]!); // privzeti slog tabele uposteva samo Word
      kes.set(kljuc, izid);
      return (t.celica.razlicice = izid);
    };
    /** Mozna ozadja v celici (pravilo 3). Senco cele tabele (tblPr, tblPrEx) Word in LibreOffice pri celicah prezreta: obe moznosti. */
    const ozadjeCelice = (t: Tabela, r: Razlicica): readonly Barva[] => (t.brezSenc ? [...sencaCelice(t, r), ...t.spodaj] : sencaCelice(t, r));
    const sencaCelice = (t: Tabela, r: Razlicica): readonly Barva[] => {
      const lastna = t.celica?.senca;
      if (lastna !== undefined && lastna !== "brez") return [lastna];
      const slogovna = r.celica !== undefined && r.celica !== "brez" ? r.celica : undefined;
      // izrecno »brez sence« v celici: Word pokaze prozorno celico, LibreOffice senco sloga
      if (lastna === "brez") return slogovna !== undefined ? [...t.spodaj, slogovna] : t.spodaj;
      if (slogovna !== undefined) return [slogovna];
      const cela = [t.vrsticaSenca, t.senca, r.tabela].find((b) => b !== undefined && b !== "brez");
      return cela !== undefined ? [cela, ...t.spodaj] : t.spodaj;
    };
    /** Vse barve, ki so lahko pod trenutnim mestom (za gnezdeno tabelo ali polje). */
    const podlaga = (): readonly Barva[] => {
      const t = z.tabele[z.tabele.length - 1];
      return t ? [...new Set(razlicice(t).flatMap((r) => ozadjeCelice(t, r)))] : z.spodaj;
    };
    /** Skritost okolice: skrito polje, celica za navpicno zdruzitvijo, vrstica nicelne visine. */
    const okolica = (): Vidnost => {
      let v: Vidnost = z.skrita ?? "vidno";
      for (const t of z.tabele) {
        const c = t.celica?.skrita ?? (t.dvom || t.vrsticaDvom ? "dvom" : "vidno");
        if (c === "skrito" || v === "skrito") return "skrito";
        if (c === "dvom") v = "dvom";
      }
      return v;
    };
    const vidnostVerige = (l: VidezDocx, slog: string | undefined, dodatno?: VidezDocx, velikost: "pt" | "ptC" = "pt"): { v: Vidnost; videz: <K extends keyof VidezDocx>(k: K) => VidezDocx[K] } => {
      const o = z.odstavki[z.odstavki.length - 1];
      const odst = slogi.odstavek(o?.slog);
      const t = z.tabele[z.tabele.length - 1];
      const razl = razlicice(t);
      const znaki = slog === undefined && slogi.privzetiZnak ? [undefined, slogi.privzetiZnak] : [slogi.znak(slog)];
      // poudarka iz sloga znaka LibreOffice ne narise
      if (znaki[0]?.poudarek !== undefined && l.poudarek === undefined) znaki.push({ ...znaki[0], poudarek: undefined });
      const lastnaSenca = o?.senca ?? odst.odstavek;
      let izid: Vidnost | undefined;
      for (const r of razl)
        for (const znak of znaki)
          for (const privzeto of slogi.razlage) {
            const s = skritost(l.skrit ?? dodatno?.skrit, znak?.skrit, odst.znak.skrit, r.znak.skrit);
            let v: Vidnost = "skrito";
            if (s !== "skrito") {
              const veriga = [NESKRIT, l, dodatno, znak, o?.lastno, odst.znak, r.znak, privzeto, z.osnova];
              const senca = lastnaSenca ?? r.odstavek ?? slogi.privzetaSenca ?? "brez";
              const pod = t ? ozadjeCelice(t, r) : z.spodaj;
              // odstavek s slogom, ki ga dokument ne doloca: Word njegovo senco pokaze, LibreOffice je ne
              const ozadja = senca === "brez" ? pod : slogi.brezOpisa(o?.slog) ? [senca, ...pod] : [senca];
              v = presodi(veriga, ozadja, velikost);
              const prva = (k: "barva" | "senca") => veriga.find((w) => w?.[k] !== undefined)?.[k];
              if (v === "vidno" && z.prozorna && senca === "brez" && (prva("barva") ?? "auto") === "auto" && (prva("senca") ?? "brez") === "brez") v = zdruzi(v, presodi([NESKRIT, { barva: "000000" }, ...veriga], ozadja, velikost));
              // w:webHidden: LibreOffice besedilo pokaze samo v kazalu, Word v natisu vedno
              if (v === "vidno" && !vKazalu() && veriga.find((w): w is VidezDocx => (w as VidezDocx)?.spletno !== undefined)?.spletno) v = "dvom";
              const b14 = veriga.find((w): w is VidezDocx => w?.barva14 !== undefined)?.barva14;
              if (b14 !== undefined) v = zdruzi(v, b14 === "brez" ? (veriga.find((w) => w?.okras !== undefined)?.okras ? "dvom" : "skrito") : presodi([NESKRIT, { barva: b14 }, ...veriga], ozadja, velikost));
              // prozorno polje nad drugim likom: skrito je samo, kar skrije pisava sama
              if (v === "skrito" && z.negotova && senca === "brez") v = presodi(veriga, ["?"], velikost);
              if (s === "dvom" && v === "vidno") v = "dvom";
            }
            izid = zdruzi(izid, v);
          }
      const ok = okolica();
      const v = ok === "skrito" ? ok : ok === "dvom" && izid === "vidno" ? ok : (izid ?? "vidno");
      return { v, videz: (k) => [l, dodatno, znaki[0], o?.lastno, odst.znak, razl[0]!.znak, slogi.privzeto].find((w) => w?.[k] !== undefined)?.[k] };
    };

    // --- stevilke seznamov (pravilo 12) ---
    /** ravni: po razlagah [0] LibreOffice (prepis ravni v seznamu dopolni abstraktno raven), [1] Word (prepis jo zamenja). */
    const seznami = new Map<string, { kljuc: string; ravni: readonly [Array<Raven | undefined>, Array<Raven | undefined>]; prepisi: Map<number, number> } | null>();
    const seznam = (numId: string) => {
      if (!seznami.has(numId)) {
        const n = stevilcenje?.num.get(numId);
        let kljuc = n?.abs ?? "";
        const videni = new Set<string>();
        // w:numStyleLink: ravni so v abstraktnem seznamu s tem slogom (w:styleLink) oziroma v seznamu sloga
        for (let a = stevilcenje?.abstrakt.get(kljuc); a?.povezava !== undefined && !videni.has(kljuc); a = stevilcenje?.abstrakt.get(kljuc)) {
          videni.add(kljuc);
          const cilj = a.povezava;
          kljuc = [...stevilcenje!.abstrakt].find(([, y]) => y.slog === cilj)?.[0] ?? stevilcenje!.num.get(slogi.seznam(cilj) ?? "")?.abs ?? "";
        }
        const a = stevilcenje?.abstrakt.get(kljuc);
        const ravni = (m: 0 | 1) =>
          [0, 1, 2, 3, 4, 5, 6, 7, 8].map((l): Raven | undefined => {
            const [osnova, prepis] = [a?.ravni.get(l), n?.ravni.get(l)];
            if (!prepis || (m === 0 && !osnova)) return m === 0 && prepis ? undefined : osnova;
            return m === 0 ? { ...osnova!, ...prepis, pravno: osnova!.pravno || !!prepis.pravno } : { ...BREZ_RAVNI, ...prepis };
          });
        seznami.set(numId, n && a ? { kljuc, ravni: [ravni(0), ravni(1)], prepisi: n.zacetki } : null);
      }
      return seznami.get(numId)!;
    };
    /** Seznam (null = ni ga v dokumentu) in raven odstavka po razlagi m: 0 LibreOffice, 1 Word. null = brez stevilke. */
    const mestoSeznama = (o: Vir, m: 0 | 1) => {
      const odst = slogi.odstavek(o.slog);
      const numId = o.numId ?? odst.numId;
      if (numId === undefined || numId === "0") return null;
      const s = seznam(numId);
      // raven iz sloga odstavka: Word vzame raven, ki kaze na slog (w:pStyle), LibreOffice zapisano w:ilvl
      const povezana = m === 1 && o.numId === undefined && o.ilvl === undefined ? [0, 1, 2, 3, 4, 5, 6, 7, 8].find((l) => odst.numSlog !== undefined && s?.ravni[1][l]?.slog === odst.numSlog) : undefined;
      const r = povezana ?? Math.min(8, Math.max(0, Number(o.ilvl ?? (m === 0 || o.numId === undefined ? odst.ilvl : undefined) ?? 0) || 0));
      return { numId, s, r, raven: s?.ravni[m][r] };
    };
    /**
     * Stevci po abstraktnem seznamu (vec w:num istega seznama steje skupaj) po obeh razlagah. Razlikujeta se pri w:lvlRestart, podravni brez
     * zacete visje ravni, zacetku po ponovnem stetju, izbrisanih in skritih odstavkih. zmeda: isti seznam v telesu in polju.
     */
    const stevci = new Map<string, { zgodba: Zgodba; razlagi: [Stevec, Stevec]; zmeda: boolean }>();
    const stevciSeznama = (kljuc: string) => {
      let st = stevci.get(kljuc);
      if (!st) stevci.set(kljuc, (st = { zgodba: z, razlagi: [{ c: [], zaceti: new Set() }, { c: [], zaceti: new Set() }], zmeda: !!sled.vOpombah }));
      if (st.zgodba !== z) st.zmeda = true;
      return st;
    };
    /** Presteje odstavek po razlagi m; vrne zapise ravni 1 do 9 (null ali brez = stevilka ni znana). */
    const stej = (m: 0 | 1, mesto: ReturnType<typeof mestoSeznama>): Array<string | null> => {
      if (!mesto?.s) return [];
      const { numId, s, r } = mesto;
      const { c, zaceti } = stevciSeznama(s.kljuc).razlagi[m];
      const ravni = s.ravni[m];
      const zacetek = (l: number) => (m === 1 ? s.prepisi.get(l) : undefined) ?? ravni[l]?.start ?? 0;
      const [kljuc, prepis] = [`${numId}:${r}`, s.prepisi.get(r)];
      c[r] = prepis !== undefined && !zaceti.has(kljuc) ? prepis : c[r] === undefined ? zacetek(r) : c[r]! + 1;
      zaceti.add(kljuc);
      if (m === 0) for (let l = 0; l < r; l++) c[l] ??= ravni[l]?.start ?? 0;
      for (let l = r + 1; l < 9; l++) {
        const znova = ravni[l]?.znova;
        if (m === 0 || znova === undefined || znova > l || r < znova) c[l] = undefined;
      }
      return ravni.slice(0, r + 1).map((u, l) => {
        const n = c[l];
        if (!u || n === undefined || u.oblika === "bullet") return null;
        // vodilno niclo LibreOffice obdrzi tudi pri pravnem stetju (w:isLgl), stevilu 0 pa je ne doda
        const nicla = m === 0 && u.oblika === "decimalZero";
        return stevilkaSeznama(n, nicla ? (n ? u.oblika : "decimal") : ravni[r]?.pravno && u.oblika !== "none" ? "decimal" : u.oblika, u.zapis);
      });
    };
    /** Odstavek, ki ga LibreOffice zdruzi s prejsnjim, svoje stevilke nima, zacetek stetja iz w:startOverride pa je porabljen. */
    const porabiZacetek = (o: Vir) => {
      const y = mestoSeznama(o, 0);
      if (y?.s) stevciSeznama(y.s.kljuc).razlagi[0].zaceti.add(`${y.numId}:${y.r}`);
    };
    const oznakaSeznama = (o: Odstavek): { besedilo: string; neznano: boolean; raven?: Raven } | null => {
      // odstavek za v celoti skritim: LibreOffice ju zdruzi in pokaze stevilko skritega, Word stevilko vidnega
      const [a, b] = [mestoSeznama(o.skritPred ?? o, 0), mestoSeznama(o, 1)];
      if (!a && !b) return null;
      const [zapisA, zapisB] = [o.skritPred?.zapis ?? stej(0, a), stej(1, b)];
      if (o.skritPred) porabiZacetek(o);
      const manjka = (a !== null && !a.raven) || (b !== null && !b.raven);
      const raven = b?.raven ?? a?.raven;
      if (!manjka && [a, b].every((y) => !y || y.raven?.oblika === "bullet")) {
        if (!b) return null;
        const znak = raven!.besedilo.trim();
        return { besedilo: znak || !raven!.besedilo ? "\u2022" : "", neznano: [...znak].length > 1, raven };
      }
      const razlicna = a?.raven?.besedilo !== b?.raven?.besedilo;
      let neznano = manjka || (razlicna && [a, b].some((y) => /%[1-9]/.test(y?.raven?.besedilo ?? "")));
      const zmeda = [a, b].some((y) => y?.s && stevciSeznama(y.s.kljuc).zmeda);
      // del stevilke, v katerem se razlagi razlikujeta, je »?« (»2.?.«)
      const besedilo = (raven?.besedilo ?? "").replace(/%([1-9])/g, (_: string, k: string) => {
        const [x, y] = [zapisA[Number(k) - 1], zapisB[Number(k) - 1]];
        // na ravni brez stevilke (numFmt none) LibreOffice opusti tudi stevilke visjih ravni, Word jih pokaze
        const brezLastne = raven?.oblika === "none" && Number(k) - 1 !== (b ?? a)!.r;
        if (typeof x === "string" && x === y && !razlicna && !zmeda && !brezLastne) return x;
        neznano = true;
        return "?";
      });
      return { besedilo, neznano, raven };
    };
    /** Stevilka ali alineja pred prvim vidnim besedilom odstavka (ali praznim odstavkom). */
    const ostevilci = (o: Odstavek) => {
      if (o.ostevilcen) return;
      o.ostevilcen = true;
      if (o.nadaljevanje !== undefined) {
        // zdruzen odstavek ima stevilko prvega; drugacnega seznama Word in LibreOffice ne pokazeta enako
        if (![o.nadaljevanje, "", "0"].includes(o.numId ?? slogi.odstavek(o.slog).numId ?? "")) z.oznake.neprebrano = true;
        return porabiZacetek(o);
      }
      const n = oznakaSeznama(o);
      if (!n) return;
      if (n.neznano) z.oznake.neprebrano = true;
      if (!n.besedilo) return;
      const { v } = vidnostVerige({ ...n.raven?.videz, skrit: false }, undefined, { ...o.konec, skrit: false });
      const stevilka = /[\p{L}\p{N}]/u.test(n.besedilo);
      if (v === "skrito") return void (stevilka && (z.oznake.skrito = true));
      // skrito stevilko ravni (w:lvl/w:rPr/w:vanish) LibreOffice vseeno pokaze
      if (stevilka && (v === "dvom" || n.raven?.videz.skrit || (n.raven?.desno && n.besedilo.length > 12))) z.oznake.pregled = true;
      izhod(`${n.besedilo} `, true);
    };
    const izpisi = (s: string) => {
      if (!s) return;
      const o = z.odstavki[z.odstavki.length - 1];
      if (o && !vKodi()) ostevilci(o), (o.izpisano = true);
      izhod(s);
    };

    // --- odstavki in teki ---
    /** Konec zadnjega odprtega odstavka (do konca je na skladu: stevilka se presoja z njegovim slogom). */
    const konecOdstavka = () => {
      const o = z.odstavki[z.odstavki.length - 1];
      if (!o) return;
      const prazen = !o.izpisano;
      const t = z.tabele[z.tabele.length - 1];
      postaviOdstavek(o);
      const skritKonec = skritost(o.konec.skrit, undefined, slogi.odstavek(o.slog).znak.skrit, razlicice(t)[0]!.znak.skrit) === "skrito";
      if (o.brisan) z.oznake.neprebrano = true; // sledena sprememba (pravilo 13)
      if (o.brisan && prazen) {
        // izbrisan odstavek: v koncnem besedilu ga ni, LibreOffice ga se steje
        if (o.nadaljevanje !== undefined || o.skritPred) porabiZacetek(o);
        else stej(0, mestoSeznama(o, 0));
      } else if (skritKonec) {
        // skrit znak konca: vidno besedilo se nadaljuje v naslednjem odstavku, prazen odstavek se ne pokaze in ne steje
        if (!prazen) return void (z.nadaljuj = z.odstavki.pop()!);
        if (o.skritPred) (z.skritPred = o.skritPred), porabiZacetek(o);
        else if (o.imaSkrito) z.skritPred = { ...o, zapis: stej(0, mestoSeznama(o, 0)) };
      } else {
        ostevilci(o);
        izhod(prelom());
      }
      z.odstavki.pop();
      for (const p of o.polja) izhod(celic ? `${p.replace(/\s*\n\s*/g, " ")} ` : `${p}\n`, true);
    };
    /** Notranji prostor (celica ali zgodba) in ali je to stran sama. */
    const prostor = (): Prostor => {
      for (let i = z.tabele.length - 1; i >= 0; i--) if (z.tabele[i]!.celica) return z.tabele[i]!.celica!.prostor;
      return z.prostor;
    };
    /** Zamiki odstavka po verigi: neposredno, raven seznama, slog, privzeto. Pri seznamu iz sloga je vrstni red ravni in sloga v Wordu odvisen od prednika: obe moznosti. */
    const zamikiOdstavka = (o: Odstavek): Zamik[] => {
      const slog = zdruziZamik(slogi.privzetZamik, slogi.odstavek(o.slog).zamik);
      const raven = mestoSeznama(o, 1)?.raven?.zamik;
      o.mera.stevilka = raven !== undefined;
      const vse = [zdruziZamik(slog, raven), ...(raven && slog && o.numId === undefined ? [zdruziZamik(raven, slog)] : [])];
      return vse.map((q) => zdruziZamik(q, o.zamik) ?? o.zamik);
    };
    /** Ali se odstavek zacne in konca na strani (ali v celici oziroma polju); njegova visina se pristeje prostoru. */
    const postaviOdstavek = (o: Odstavek) => {
      const t = z.tabele[z.tabele.length - 1];
      const [p, q, m] = [prostor(), zamikiOdstavka(o), o.mera];
      const naStrani = z.vrsta !== "polje" && !t;
      if (naStrani && (o.novaStran ?? slogi.odstavek(o.slog).novaStran) && p.y > 0) novaStran();
      const [vrstica, pt] = [o.lastno.vrstica ?? slogi.odstavek(o.slog).znak.vrstica ?? slogi.privzeto.vrstica, o.konec.pt ?? slogi.odstavek(o.slog).znak.pt ?? slogi.privzeto.pt];
      const [y0, y1] = post.dodajOdstavek(p, m, q[0]!, vrstica, pt);
      if (!o.okvir) z.okvir = undefined;
      else if (z.okvir?.kljuc !== o.okvir.kljuc) z.okvir = { kljuc: o.okvir.kljuc, prostor: { y: 0, sirina: o.okvir.sirina } };
      const h = z.okvir ? post.dodajOdstavek(z.okvir.prostor, m, {})[1] : 0; // zaporedni odstavki z enakim okvirjem so v istem
      if (!m.pt) return; // brez vidnega besedila
      for (const y of q) {
        if (!naStrani && post.cezRobProstora(t && p.sirina ? { ...p, sirina: p.sirina - Math.max(0, robova(t) - 10.8) } : p, y, m)) z.oznake.pregled = true;
        if (naStrani) post.naStran(rob, y, m);
        if (post.nenavaden(y, vrstica, pt)) z.oznake.pregled = true;
      }
      if (t?.celica?.brezPreloma && t.stalna && p.sirina !== undefined && m.sirina > 1.3 * p.sirina + 6) z.oznake.pregled = true;
      if (o.okvir) {
        const { sirina, visina: v, tocna, lik } = o.okvir;
        if (tocna && post.pretesno(z.okvir!.prostor, v)) z.oznake.pregled = true;
        rob.liki.push({ ...lik, sirina: sirina ?? 100, visina: tocna ? v : h, sidro: z.prostor.y, stran: visine.length, besedilo: true, vsebina: h });
      } else if (z.vrsta !== "polje") {
        const vrh = t ? z.tabele.slice(0, -1).reduce((a, y) => a + (y.celica?.prostor.y ?? 0), z.prostor.y) : 0;
        const x0 = Math.max(0, q[0]!.levo ?? 0);
        (t ? t.celica?.pasovi : rob.vrstice)?.push({ stran: visine.length, y0: vrh + y0, y1: vrh + y1, x0, x1: x0 + m.sirina });
      }
    };
    const novaStran = () => {
      sled.polja.prelomov++;
      visine.push(z.prostor.y);
      z.prostor.y = z.prostor.po = 0;
    };
    const vsota = (y: readonly number[]) => y.reduce((a, b) => a + b, 0);
    /** Sirina besedila na strani A4; prava je znana sele na koncu odseka. */
    const SIRINA_POLJA = 480;
    const zacetekCelice = (t: Tabela): number | undefined => (t.stolpci.length && !t.poravnava ? t.zamik + vsota(t.stolpci.slice(0, t.mreza)) * merilo(t) : undefined);
    const koncajNadaljevanje = () => {
      z.skritPred = null; // za skritim odstavkom ni odstavka za zdruzitev (tabela, konec celice)
      if (!z.nadaljuj) return;
      z.odstavki.push({ ...z.nadaljuj, konec: { skrit: false }, brisan: false, mera: novaMera() });
      z.nadaljuj = null;
      konecOdstavka();
    };
    const novaMera = (): Mera => ({ sirina: 0, pt: 0, prelomov: 0 });
    const konecTeka = (t: Tek) => {
      if (!t.deli.length && !t.polja.length && !t.neprebrano && !t.strani) return;
      const { v, videz } = vidnostVerige(t.l, t.slog);
      const m = z.odstavki[z.odstavki.length - 1]?.mera;
      if (m && v !== "skrito" && !vKodi()) {
        m.prelomov += t.prelomov;
        for (; t.strani > 0 && z.vrsta === "telo" && !z.tabele.length; t.strani--) z.prostor.y += m.sirina / 40, novaStran();
      }
      // polje in opomba: barva in velikost sidra ne veljata, skrit (vanish) sidrni tek ju skrije
      const sidro = (): Vidnost => {
        const odst = slogi.odstavek(z.odstavki[z.odstavki.length - 1]?.slog).znak.skrit;
        const moznosti = razlicice(z.tabele[z.tabele.length - 1]).map((r) => skritost(t.l.skrit, slogi.znak(t.slog)?.skrit, odst, r.znak.skrit));
        return okolica() === "skrito" ? "skrito" : moznosti.reduce((a, b) => zdruzi(a, b));
      };
      let kos = "";
      for (const d of t.deli) {
        if (typeof d === "string") kos += d;
        else razreziKos(t, kos, v, videz), (kos = ""), vstaviOpombo(d.opomba, sidro(), v);
      }
      razreziKos(t, kos, v, videz);
      if (!t.polja.length) return;
      const s = sidro();
      if (s !== "skrito") for (const p of t.polja) pripniPolje(p, s);
      else if (t.polja.some((p) => p.besedilo || p.oznake.skrito || p.oznake.neprebrano)) z.oznake.skrito = true;
    };
    /** Besedilo opombe stoji na mestu sklica (enako v ODT), zato stevilke opomb niso potrebne in ne morejo biti napacne (pravilo 12). */
    const vstaviOpombo = (id: string, sidro: Vidnost, znak: Vidnost) => {
      const o = sled.opombe.get(id);
      if (!o) return;
      o.rabljena = true;
      const besedilo = o.besedilo.replace(/\s*\n\s*/g, " ").trim();
      if (sidro === "skrito") return void (z.oznake.skrito ||= besedilo !== "" || o.oznake.skrito || !!o.oznake.neprebrano);
      z.oznake.skrito ||= o.oznake.skrito;
      if (o.oznake.neprebrano) z.oznake.neprebrano = true;
      if (o.oznake.pregled || (besedilo && (sidro === "dvom" || znak !== "vidno"))) z.oznake.pregled = true;
      if (besedilo) vZunanjiTek(` [opomba: ${besedilo}]`);
    };
    /** Vsebina gnezdenega teka gre v zunanjega, sicer v odstavek. */
    const vZunanjiTek = (s: string) => {
      const zunanji = z.teki[z.teki.length - 1];
      if (zunanji) zunanji.deli.push(s);
      else izpisi(s);
    };
    /** Arabske, hebrejske in indijske crke imajo svojo velikost (w:szCs); v teku w:rtl ali w:cs jo Word uporabi za vse znake, LibreOffice ne. */
    const razreziKos = (t: Tek, kos: string, v: Vidnost, videz: <K extends keyof VidezDocx>(k: K) => VidezDocx[K]) => {
      const kosi = poPisavi(kos);
      if (kosi.length === 1 && kosi[0]![1] !== "ptC" && !t.l.desno) return konecKosa(t, kos, v, videz);
      const c = vidnostVerige(t.l, t.slog, undefined, "ptC").v;
      for (const [s, pisava] of kosi) konecKosa(t, s, pisava === "ptC" ? c : t.l.desno ? zdruzi(v, c) : v, videz);
      if (!kos) konecKosa(t, kos, v, videz);
    };
    const konecKosa = (t: Tek, besedilo: string, v: Vidnost, videz: <K extends keyof VidezDocx>(k: K) => VidezDocx[K]) => {
      if (v === "skrito") {
        if (besedilo.trim() || t.neprebrano) z.oznake.skrito = true;
        const o = z.odstavki[z.odstavki.length - 1];
        if (o && besedilo) o.imaSkrito = true;
      } else {
        const s = izSimbolov(besedilo, videz("pisava") ?? "");
        besedilo = s.besedilo;
        if (s.neprebrano || t.neprebrano) z.oznake.neprebrano = true;
        if (v === "dvom" && (besedilo.trim() || t.neprebrano)) z.oznake.pregled = true;
        // dvignjena stevka ob stevki je potenca ali opomba, ne nadaljevanje stevila (»10« in dvignjen »6« ni 106)
        const lega = videz("lega") ?? 0;
        if (/^\d/.test(besedilo) && /\d/.test(z.zadnji) && lega !== z.lega) besedilo = `${lega > 0 ? "^" : lega < 0 ? "_" : " "}${besedilo}`;
        if (besedilo) z.lega = lega;
        const m = z.odstavki[z.odstavki.length - 1]?.mera;
        if (m && besedilo && !vKodi()) {
          post.dodajBesedilo(m, besedilo, { pt: videz("pt"), sirina: videz("sirina"), razmik: videz("razmik"), pisava: videz("pisava") });
        }
        vZunanjiTek(besedilo);
      }
    };
    const pripniPolje = (p: Polje, sidro: Vidnost) => {
      if (p.oznake.skrito) z.oznake.skrito = true;
      if (p.oznake.neprebrano) z.oznake.neprebrano = true;
      if (p.oznake.pregled || (sidro === "dvom" && p.besedilo)) z.oznake.pregled = true;
      const o = z.odstavki[z.odstavki.length - 1];
      if (!p.besedilo) return;
      if (vKodi()) return void (z.oznake.skrito = true);
      if (o) o.polja.push(p.besedilo);
      else izhod(`${p.besedilo}${prelom()}`);
    };
    const novTek = (): Tek => ({ l: {}, deli: [], polja: [], neprebrano: false, prelomov: 0, strani: 0 });
    /** Vsebina teka do tega mesta (meja polja je lahko sredi teka). */
    const izprazni = (t: Tek | undefined) => {
      if (!t) return;
      konecTeka(t);
      Object.assign(t, { ...novTek(), l: t.l, slog: t.slog });
    };

    // --- polja in vezave ---
    /** V kodi katerega koli odprtega polja: med begin in separate (ali end) program ne pokaze nicesar. */
    const vKodi = () => z.kode.some((k) => !k.izid);
    const vKazalu = () => z.kode.some((k) => /^\s*(?:TOC|INDEX|TOA)\b/i.test(k.ukaz));
    const zacniIzid = (k: Koda) => {
      k.izid = true;
      k.vrsta = svet.vrstaPolja("docx", k.ukaz);
      if (k.zaklenjeno && k.vrsta === "samodejni datum") k.vrsta = "datum";
      else if (k.vrsta === "drugje" && /\\p\b/i.test(k.ukaz)) k.vrsta = "smer"; // »zgoraj« ali »spodaj«
      k.ulov = undefined;
      if (k.vrsta === "*" && k.prikaz === undefined) return;
      // stevilka seznama pred poljem ni del izida
      const [o, t] = [z.odstavki[z.odstavki.length - 1], z.teki[z.teki.length - 1]];
      if (o && !o.ostevilcen && !vKodi() && vidnostVerige(t?.l ?? {}, t?.slog).v !== "skrito") ostevilci(o);
      k.ulov = [];
    };
    /** Koda polja se ne pokaze: kar je v njej zapisano kot besedilo, je skrito. */
    const zavrziKodo = (k: Koda) => {
      if (k.ulov?.join("").trim()) z.oznake.skrito = true;
      k.ulov = undefined;
    };
    const konecPolja = (k: Koda, t: Tek | undefined) => {
      if (k.prikaz !== undefined) {
        // polje obrazca pokaze izbiro, ne shranjenega besedila
        if (![undefined, "", k.prikaz].includes(k.ulov?.join("").trim())) z.oznake.skrito = true;
        return void t?.deli.push(k.prikaz);
      }
      if (!k.izid) {
        zavrziKodo(k);
        if (svet.vrstaPolja("docx", k.ukaz) === "koda") return void t?.deli.push(/^\s*\S+\s+\S+\s+(.*?)\s*$/s.exec(k.ukaz)?.[1] ?? "");
        // polje brez shranjenega izida (DATE, AUTONUM, EQ): Word ga izracuna ob prikazu
        if (!POLJA_BREZ_VSEBINE.test(k.ukaz)) t ? (t.neprebrano = true) : (z.oznake.neprebrano = true);
        return;
      }
      if (!k.ulov) return;
      const s = k.ulov.join("");
      const izid = svet.presodiPolje(k.vrsta, s, { lastnost: sled.lastnost, datoteka: sled.ime, polja: sled.polja, stevec: k.vrsta === "stevec" ? stevecSeq(k.ukaz) : undefined });
      if (izid === "skrito") return void (z.oznake.skrito = true);
      if (izid === "dvom") z.oznake.pregled = true;
      // stikala \n \r \w (stevilka odstavka) in \t \f \d: izid ni besedilo zaznamka
      else if (izid === "drugje") sled.polja.sklici.push({ besedilo: s, cilj: /^\s*REF\s+"?([^\s"\\]+)"?(?![^]*\\[nrwtfd]\b)/i.exec(k.ukaz)?.[1]!.toLowerCase() });
      izhod(izid === "datum" ? `${s.trimEnd()} [samodejni datum]${s.slice(s.trimEnd().length)}` : s);
    };
    /** SEQ: naslednja stevilka stevca, z \c ista, z \r n ali \s (raven naslova) zaceta znova; polje z zaznamkom kaze starejso stevilko. */
    const stevecSeq = (ukaz: string) => {
      const [, ime = "", ostalo = ""] = /^\s*SEQ\s+("[^"]*"|[^\s\\]+)([^]*)$/i.exec(ukaz) ?? [];
      const [znova, zaznamek] = [/\\r\s*"?(\d+)/i.exec(ostalo)?.[1], /^\s*"?[^\s"\\]/.test(ostalo)];
      return stevecPolja(ime.toLowerCase(), (prej) => (znova !== undefined ? [Number(znova), Number(znova)] : /\\c\b/i.test(ostalo) ? [prej, prej] : [/\\s\b/i.test(ostalo) || zaznamek ? 1 : prej + 1, prej + 1]));
    };
    /** Polje brez konca do konca zgodbe: LibreOffice skrije vse za njegovim zacetkom, Word ne; besedilo ostane in dobi oznako. */
    const koncajPolja = () => {
      while (z.kode.length) {
        const k = z.kode.pop()!;
        z.oznake.pregled = true;
        if (k.ulov) izhod(k.ulov.join(""));
      }
    };
    /** Vezano kontrolno polje pokaze vrednost iz vezanega dela (customXml, lastnosti dokumenta), ne shranjene; brez cilja ostane shranjena. */
    const konecVezave = ({ vrednost, kontrola }: NonNullable<Koda["vezava"]>, ulov: string) => {
      const cisto = (s: string) => s.replace(/\s+/g, " ").trim();
      const [shranjeno, vezano] = [cisto(ulov), cisto(vrednost ?? "")];
      const prikaz = cisto(kontrola.izbire.get(vezano) ?? vezano);
      const datum = kontrola.datum && /^\d{4}-\d\d-\d\d/.test(vezano) ? vezano.slice(0, 10).split("-").map(Number) : undefined;
      const mesto = shranjeno.indexOf(prikaz);
      // pred vrednostjo sme stati le stevilka seznama, za njo locilo celice
      const enako = datum
        ? svet.jeDatum(shranjeno) && [datum[2]!, datum[0]! % 100].every((n) => (shranjeno.match(/\d+/g) ?? []).some((d) => Number(d) % 100 === n))
        : vrednost !== null && (kontrola.potrditev || (mesto >= 0 && /^[\s|\u2022]*(?:[\divxlc]+[.)]\s*)*$/i.test(shranjeno.slice(0, mesto)) && /^[\s|]*$/.test(shranjeno.slice(mesto + prikaz.length))));
      if (enako || !vezano) return izhod(ulov);
      z.oznake.pregled = true;
      izhod(vrednost === null ? ulov : prikaz + (/\s*$/.exec(ulov)?.[0] ?? ""));
    };
    const oznaciNeprebrano = () => {
      const t = z.teki[z.teki.length - 1];
      if (t) t.neprebrano = true;
      else z.oznake.neprebrano = true;
    };
    /**
     * Konec odseka: lega besedila glede na stran in glave, ki jih odsek pokaze. Stevilo strani je dokazano le z izrecnimi prelomi ali dovolj
     * visokim besedilom; glava, ki se pokaze sele na naslednji strani (privzeta ob w:titlePg, soda, glava zveznega odseka), je sicer dvom.
     */
    const konecOdseka = () => {
      sled.polja.prelomov++;
      const s: Stran = { ...post.A4, ...stran };
      const vrsta = Math.max(1, s.visina - Math.abs(s.zgoraj) - Math.abs(s.spodaj));
      if ((rob.vrstice.length || rob.liki.length) && (s.levo < 0 || s.desno < 0 || post.presodiStran(rob, s))) sled.pregled = true;
      const { stevilo, razmik, sirine } = stolpci;
      const polje = s.sirina - s.levo - s.desno;
      const stolpec = sirine.length ? post.najozjiStolpec(polje, sirine.map(([w, r], i) => [w + ((sirine[i - 1]?.[1] ?? 0) + (sirine[i + 1] ? r : 0)) / 2, ((sirine[i - 1]?.[1] ?? 0) + (sirine[i + 1] ? r : 0)) / 2])) : (polje - (stevilo - 1) * razmik) / stevilo;
      // v vec stolpcih je vse cez rob stolpca odrezano ali pod sosednjim
      if (rob.vrstice.length && (sirine.length > 1 || stevilo > 1) && (stolpec < post.OZEK || Math.max(rob.zacetek, rob.tab, rob.konec - 9) > stolpec - 3 || post.cezRob(rob, stolpec, 12, -3))) sled.pregled = true;
      const nova = !odsekov++ || !/^(?:continuous|nextColumn)$/.test(vrstaOdseka);
      const strani = [...visine, zgodbe[0]!.prostor.y].reduce((n, y) => n + Math.floor((0.9 * y * Math.min(1, 480 / Math.max(480, s.sirina - s.levo - s.desno))) / vrsta), visine.length + (nova ? 1 : 0));
      const lihaPrva = odsekov === 1 || vrstaOdseka === "oddPage";
      for (const g of odsek) {
        velja.set(`${g.tip}:${g.vrsta}`, g.id);
        if (!sled.glave.has(g.id)) sled.glave.set(g.id, { tip: g.tip, vidna: "skrito", stran: s });
      }
      const potrebno = sled.sodeStrani ? (prvaStran ? 3 : lihaPrva ? 1 : 2) : prvaStran ? 2 : 1;
      for (const [k, id] of velja) {
        const g = sled.glave.get(id)!;
        const v: Vidnost = k.endsWith(":first") ? (!prvaStran ? "skrito" : nova ? "vidno" : "dvom") : k.endsWith(":even") ? (!sled.sodeStrani ? "skrito" : strani >= 2 ? "vidno" : "dvom") : strani >= potrebno ? "vidno" : "dvom";
        if (v === "vidno" || g.vidna === "skrito") (g.vidna = v), (g.stran = s);
      }
      (odsek = []), (prvaStran = false), (vrstaOdseka = "nextPage"), (stran = { ...stran }), (stolpci = { stevilo: 1, razmik: 36, sirine: [] }), (rob = post.novRob()), (visine = []), (zgodbe[0]!.prostor.y = zgodbe[0]!.prostor.po = 0);
    };

    // --- liki ---
    /** Slog VML (CSS) po imenih. */
    const slogVml = (o: Oznaka) =>
      new Map((atribut(o.notr, "style") ?? "").split(";").flatMap((d): Array<[string, string]> => (d.includes(":") ? [[d.slice(0, d.indexOf(":")).trim().toLowerCase(), d.slice(d.indexOf(":") + 1).trim().toLowerCase()]] : [])));
    const odpriLik = (y: Partial<OdprtLik>, lik: Partial<Lik> = {}) => {
      const t = z.tabele[z.tabele.length - 1];
      z.liki.push({ vrstici: false, brezOvijanja: false, spredaj: true, neprosojen: false, neznan: false, os: "x", mere: {}, polja: [], skupine: [], otroci: [], skrcen: { sirina: 1, visina: 1 }, ...y, lik: { x: (t && zacetekCelice(t)) || 0, xOd: "rob", y: 0, yOd: "odstavek", sirina: 0, visina: 0, sidro: z.prostor.y, stran: visine.length, besedilo: false, pokriva: false, z: ++likov, ...lik } });
    };
    /** Konec lika: mere besedilnega polja so v DrawingML za besedilom. Tesno polje brez rasti, neznana lastnost ali lega zunaj skupine = dvom. */
    const zapriLik = () => {
      const l = z.liki.pop();
      if (!l) return;
      for (const [i, a] of l.otroci.entries()) {
        const zunaj = a.x + a.sirina < 6 || a.y + a.visina < 6 || a.x > l.lik.sirina - 6 || a.y > l.lik.visina - 6;
        const pokrit = l.otroci.slice(i + 1).some((b) => b.neprosojen && Math.min(a.x + a.sirina, b.x + b.sirina) - Math.max(a.x, b.x) > 0.3 * a.sirina && Math.min(a.y + a.visina, b.y + b.visina) - Math.max(a.y, b.y) > 0.3 * a.visina);
        if (a.besedilo && (zunaj || pokrit)) l.neznan = true;
      }
      const { skrcen } = l;
      for (const { polje, prostor: p, visina, robX, robY, raste, navpicno, brezPreloma, stolpcev = 1, razmik = 0 } of l.polja) {
        if (!polje.besedilo) continue;
        l.lik.besedilo = true;
        const mere = [p.sirina === undefined ? undefined : (p.sirina + 14.4) * skrcen.sirina - robX, visina === undefined ? undefined : visina * skrcen.visina - robY];
        const [w, h] = navpicno ? mere.reverse() : mere;
        const stolpec = w === undefined ? undefined : (w - (stolpcev - 1) * razmik) / stolpcev;
        l.lik.vsebina = Math.max(l.lik.vsebina ?? 0, p.vsebina ?? 0);
        const tesno = (visina: number) => post.pretesno(post.naSirino(p, brezPreloma ? 1e5 : stolpec), visina * stolpcev) || (navpicno && w !== undefined && post.navpicnoTesno({ ...p, sirina: visina }, w));
        if (l.neznan || (stolpec !== undefined && stolpec < 5) || (!raste && h !== undefined && tesno(h))) polje.oznake.pregled = true;
      }
      if (l.vrstici) {
        const m = z.odstavki[z.odstavki.length - 1]?.mera;
        if (m) m.visoko = Math.max(m.visoko ?? 0, l.lik.visina + (l.ucinek || 0));
        return;
      }
      if (l.spredaj && (l.neprosojen || l.neznan) && l.lik.sirina > 12 && l.lik.visina > 4) l.lik.pokriva = l.brezOvijanja || "like";
      if (z.vrsta !== "polje" && (l.lik.besedilo || l.lik.pokriva)) rob.liki.push(l.lik);
    };
    /** Mesto in velikost otroka skupine v tockah znotraj zunanjega lika. */
    const vSkupiniNad = (g: Skupina, x: number, y: number, sirina: number, visina: number): Otrok => ({ x: g.x + (x - g.odX) * g.mx, y: g.y + (y - g.odY) * g.my, sirina: sirina * g.mx, visina: visina * g.my, besedilo: false, neprosojen: false });
    const vSkupini = (l: OdprtLik, x: number, y: number, sirina: number, visina: number) => vSkupiniNad(l.skupine[l.skupine.length - 1] ?? { odX: 0, odY: 0, x: 0, y: 0, mx: 1, my: 1 }, x, y, sirina, visina);
    /** Element, atribut ali vrednost, ki je tabela dovoljenega ne pozna (tocka 17): dvom dobi besedilo, na katero se nanasa, sicer cel del. */
    const oznaciNeznano = (o: Oznaka, sklad: readonly string[]) => {
      if (jeStara(sklad)) return;
      const koren = zona ? sklad[zona - 1]! : o.ime;
      const [stars, tek, odst, t, lik] = [sklad[(zona || sklad.length + 1) - 2], z.teki[z.teki.length - 1], z.odstavki[z.odstavki.length - 1], z.tabele[z.tabele.length - 1], z.liki[z.liki.length - 1]];
      if (DRUGJE.has(koren) || koren === "w:del" || koren === "w:moveFrom") return; // ze javljeno kot neprebrano
      if (koren === "w:rPr" && (stars === "w:r" || stars === "m:r") && tek) tek.l.dvom = true;
      else if (koren === "w:pPr" && odst && !sklad.includes("w:sectPr")) (sklad.includes("w:rPr") ? odst.konec : odst.lastno).dvom = true;
      else if ((koren === "w:tblPr" || koren === "w:tblGrid") && t) t.dvom = true;
      else if ((koren === "w:trPr" || koren === "w:tblPrEx") && t) t.vrsticaDvom = true;
      else if (koren === "w:tcPr" && t?.celica) t.celica.skrita ??= "dvom";
      else if (lik) {
        lik.neznan = true;
        if (o.ime === "wp:extent" || o.ime === "wp:effectExtent") z.oznake.pregled = true; // premakne tudi besedilo ob sliki
      } else z.oznake.pregled = true;
    };

    // --- dogodki ---
    /** Element brez besedila (samozakljucen ali z lastnostmi): locila, sklici, znaki, kode polj, lastnosti likov. */
    const samostojni = (o: Oznaka, stars: string) => {
      const tek = z.teki[z.teki.length - 1];
      if (DRUGJE.has(o.ime)) return sled.polja.prelomov++, oznaciNeprebrano();
      if (o.ime === "w:bookmarkStart") return zaznamki.zacni(atribut(o.notr, "w:id") ?? "", (atribut(o.notr, "w:name") ?? "").toLowerCase(), zgodbe.length * 1000 + lovec());
      if (o.ime === "w:bookmarkEnd") return zaznamki.koncaj(atribut(o.notr, "w:id") ?? "");
      const lik = z.liki[z.liki.length - 1];
      if (o.ime === "pic:pic" || o.ime === "v:imagedata") {
        sled.slika = true;
        sled.polja.prelomov++;
        if (lik && !lik.skupine.length) lik.neprosojen = true;
      }
      if (stars === "w:r" && tek) {
        if (o.ime === "w:tab" || o.ime === "w:ptab") tek.deli.push("\t");
        else if (o.ime === "w:br" || o.ime === "w:cr") tek.deli.push(prelom()), atribut(o.notr, "w:type") === "page" ? tek.strani++ : tek.prelomov++;
        // nedeljivi vezaj (stevilke nalogov, telefonov) je vezaj (pregled 2 bralnika [11])
        else if (o.ime === "w:noBreakHyphen") tek.deli.push("-");
        else if (o.ime === "w:sym") {
          const k = parseInt(atribut(o.notr, "w:char") ?? "", 16);
          const znak = k > 0x1f && k <= 0x10ffff && !(k >= 0xd800 && k <= 0xdfff) ? izSimbolov(String.fromCodePoint(k), (atribut(o.notr, "w:font") ?? "").toLowerCase()) : { besedilo: "", neprebrano: true };
          tek.deli.push(znak.besedilo);
          if (znak.neprebrano) tek.neprebrano = true;
        } else if (o.ime === "w:footnoteReference" || o.ime === "w:endnoteReference") tek.deli.push({ opomba: `${o.ime.slice(0, -9)}:${atribut(o.notr, "w:id")}` });
        else if (o.ime === "w:fldChar") {
          // meja polja je lahko sredi teka: besedilo pred njo gre v izpis ali v kodo pred spremembo stanja
          izprazni(tek);
          const vrsta = atribut(o.notr, "w:fldCharType");
          const k = z.kode[z.kode.length - 1];
          if (vrsta === "begin") z.kode.push({ ukaz: "", izid: false, zaklenjeno: atribut(o.notr, "w:fldLock") !== undefined && vklopljeno(o.notr, "w:fldLock"), vrsta: "", ulov: [] });
          else if (vrsta === "separate" && k && !k.izid) zavrziKodo(k), zacniIzid(k);
          else if (vrsta === "end" && k && !k.vezava) z.kode.pop(), konecPolja(k, tek);
        }
      } else if (o.ime === "w:fldSimple") !POLJA_BREZ_VSEBINE.test(atribut(o.notr, "w:instr") ?? "") && oznaciNeprebrano();
      else if (o.ime === "w:background" && sled.prikaziOzadje) {
        // Word ozadje strani pokaze samo z w:displayBackgroundShape v settings; slika ali preliv (otrok v:background) je neznan
        const b = o.prazna ? barvaZnaka(o, "w:color", tema) : "?";
        zgodbe[0]!.spodaj = sled.ozadje = [b.replace("auto", "ffffff")];
      }
      // lik brez prikaza (hidden) Word skrije, LibreOffice pokaze; polje brez velikosti se ne vidi
      else if ((o.ime === "wp:docPr" || o.ime === "wps:cNvPr") && /^(1|true)$/.test(atribut(o.notr, "hidden") ?? "")) risba.skrita = "dvom";
      else if (o.ime === "wp:extent" && lik) {
        [lik.lik.sirina, lik.lik.visina] = [Number(atribut(o.notr, "cx")) / EMU, Number(atribut(o.notr, "cy")) / EMU];
        if (!(lik.lik.sirina >= 2 && lik.lik.visina >= 2)) lik.neznan = true;
      }
      else if (o.ime === "wp:effectExtent" && lik) lik.ucinek = (Number(atribut(o.notr, "t")) + Number(atribut(o.notr, "b"))) / EMU;
      else if ((o.ime === "wp14:sizeRelH" || o.ime === "wp14:sizeRelV") && lik) (lik.os = o.ime.endsWith("H") ? "x" : "y"), (lik.odDeleza = atribut(o.notr, "relativeFrom"));
      else if (o.ime === "wp:wrapNone" && lik) lik.brezOvijanja = true;
      else if (o.ime === "w10:wrap" && lik) lik.brezOvijanja = (atribut(o.notr, "type") ?? "none") === "none";
      else if ((o.ime === "wp:positionH" || o.ime === "wp:positionV") && lik) {
        const od = atribut(o.notr, "relativeFrom") ?? "";
        lik.os = o.ime === "wp:positionH" ? "x" : "y";
        lik.lik[lik.os === "x" ? "xOd" : "yOd"] = izhodisce(od, lik.os);
      } else if (o.ime === "wps:bodyPr" && lik && lik.polja.length > (lik.prejPolj ?? 0)) {
        const [polje, tocke] = [lik.polja[lik.polja.length - 1]!, (a: string, privzeto: number) => (atribut(o.notr, a) === undefined ? privzeto : Number(atribut(o.notr, a)) / EMU)];
        (polje.robX = tocke("lIns", 7.2) + tocke("rIns", 7.2)), (polje.robY = tocke("tIns", 3.6) + tocke("bIns", 3.6));
        (polje.navpicno = /vert/i.test(atribut(o.notr, "vert") ?? "")), (polje.brezPreloma = atribut(o.notr, "wrap") === "none");
        (polje.stolpcev = Math.max(1, Number(atribut(o.notr, "numCol") ?? 1) || 1)), (polje.razmik = tocke("spcCol", 0));
      }
      else if (o.ime === "v:fill" && oblike.length) {
        const ob = oblike[oblike.length - 1]!;
        if (jeNe(o, "on")) ob.polnilo = "brez";
        else if ((atribut(o.notr, "type") ?? "solid") !== "solid" || !NEPROSOJNO.test(atribut(o.notr, "opacity") ?? "")) ob.polnilo = "?";
        else if (atribut(o.notr, "color") !== undefined) ob.polnilo = barvaVml(atribut(o.notr, "color")!);
      } else if (o.ime === "v:shapetype") {
        const vrsta = atribut(o.notr, "id") ?? "";
        potiVml.set(vrsta, jeNe(o, "filled") ? "" : (atribut(o.notr, "path") ?? ""));
        if (VRSTA_NAPISA.test(atribut(o.notr, "o:spt") ?? "")) vrsteNapisov.add(vrsta);
      }
      else if (o.ime === "v:path" && jeNe(o, "fillok") && oblike.length) oblike[oblike.length - 1]!.prazna = true;
      else if (o.ime === "v:textpath" && atribut(o.notr, "string") && tek) {
        // WordArt: besedilo je v atributu, barva je polnilo lika
        const v = presodi([{ barva: oblike[oblike.length - 1]?.polnilo ?? "?" }], podlaga());
        const polje: Polje = { besedilo: v === "skrito" ? "" : atribut(o.notr, "string")!, oznake: { skrito: v === "skrito", pregled: v === "dvom" || !oblike[oblike.length - 1]?.napis } };
        tek.polja.push(polje);
        lik?.polja.push({ polje, prostor: { y: 0, sirina: meraLika(lik, "sirina") - 14.4 }, visina: meraLika(lik, "visina"), robX: 0, robY: 0, raste: false });
      }
    };
    const izhodisce = (od: string, os: "x" | "y"): Lik["xOd"] =>
      /^(?:page|(?:left|top|inside)-?margin(?:-area)?|outside-?margin(?:-area)?)$/i.test(od) ? "stran" : /^(?:right|bottom)-?margin(?:-area)?$/i.test(od) ? "daljniRob" : os === "x" || /^margin$/i.test(od) ? "rob" : "odstavek";
    /** Lega in velikost lika VML; stevilo brez enote je v slikovnih pikah, v skupini pa v njenih enotah. */
    const mereVml = (o: Oznaka, vSkupiniVml: boolean) => {
      const slog = slogVml(o);
      const n = (ime: string) => (vSkupiniVml ? Number.parseFloat(slog.get(ime) ?? "0") || 0 : (svet.dolzina(slog.get(ime)) ?? (Number.parseFloat(slog.get(ime) ?? "0") || 0) * 0.75));
      return { slog, x: n("left") + n("margin-left"), y: n("top") + n("margin-top"), sirina: n("width"), visina: n("height") };
    };
    const par = (v: string | undefined, privzeto: number): [number, number] => {
      const [a, b] = (v ?? "").split(/[,\s]+/).map(Number);
      return [a || (v ? 0 : privzeto), b || (v ? 0 : privzeto)];
    };
    /** Zunanji lik VML ali otrok skupine (v:group). */
    const odpriVml = (o: Oznaka) => {
      const [zunanji, skupina] = [z.liki[z.liki.length - 1], o.ime === "v:group"];
      const m = mereVml(o, !!zunanji);
      const [ox, oy] = par(atribut(o.notr, "coordorigin"), 0);
      const [w, h] = par(atribut(o.notr, "coordsize"), 1000);
      if (zunanji) {
        const r = vSkupini(zunanji, m.x, m.y, m.sirina, m.visina);
        if (skupina) zunanji.skupine.push({ odX: ox, odY: oy, x: r.x, y: r.y, mx: r.sirina / (w || 1000), my: r.visina / (h || 1000) });
        else zunanji.otrok = r;
        return;
      }
      const poravnava = (v: string | undefined): Lik["x"] | undefined => (v === undefined || v === "absolute" ? undefined : v === "center" ? "sredina" : /^(?:right|bottom|outside)$/.test(v) ? "konec" : "zacetek");
      const v = (ime: string) => m.slog.get(`mso-position-${ime}`);
      odpriLik(
        { vrstici: m.slog.get("position") !== "absolute", brezOvijanja: true, spredaj: !(Number(m.slog.get("z-index")) < 0) },
        { x: poravnava(v("horizontal")) ?? m.x, y: poravnava(v("vertical")) ?? m.y, xOd: izhodisce(v("horizontal-relative") ?? "text", "x"), yOd: izhodisce(v("vertical-relative") ?? "text", "y"), sirina: m.sirina, visina: m.visina },
      );
      if (skupina) z.liki[z.liki.length - 1]!.skupine.push({ odX: ox, odY: oy, x: 0, y: 0, mx: m.sirina / (w || 1000), my: m.visina / (h || 1000) });
    };
    const barvaVml = (v: string): Barva => {
      const b = v.trim().split(/\s/)[0]!.toLowerCase();
      const kratka = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(b);
      return kratka ? [1, 2, 3].map((i) => kratka[i]!.repeat(2)).join("") : (hex(b) ?? POUDARKI.get(b) ?? (b === "silver" ? "c0c0c0" : b === "window" ? "ffffff" : "?"));
    };
    /** Otrok elementa z lastnostmi. Stare lastnosti sledenih sprememb (w:rPrChange ...) imajo drugega prednika in ne veljajo. */
    const lastnosti = (o: Oznaka, sklad: readonly string[]) => {
      const n = sklad.length;
      const [stars, dedek, pra] = [sklad[n - 1], sklad[n - 2], sklad[n - 3]];
      const tek = z.teki[z.teki.length - 1];
      const odst = z.odstavki[z.odstavki.length - 1];
      const t = z.tabele[z.tabele.length - 1];
      const val = () => atribut(o.notr, "w:val");
      if (o.zapira) {
        if (o.ime === "w:sectPr" && dedek === "w:p" && odst) odst.odsek = true;
        else if (o.ime === "a:xfrm") konecMer(stars ?? "");
        else if (o.ime === "w:ddList" && seznamPolja) {
          const izbran = seznamPolja.vnosi[seznamPolja.izbran ?? seznamPolja.privzet ?? 0];
          const k = z.kode[z.kode.length - 1];
          if (izbran === undefined || !k) oznaciNeprebrano();
          else k.prikaz = izbran;
          seznamPolja = null;
        } else if (o.ime === "w:checkBox" && potrditev) {
          const k = z.kode[z.kode.length - 1];
          if (k) k.prikaz = (potrditev.izbrana ?? potrditev.privzeta) ? "\u2612" : "\u2610";
          potrditev = null;
        }
        return;
      }
      switch (stars) {
        case "w:rPr":
          if ((dedek === "w:r" || dedek === "m:r") && tek) {
            if (o.ime === "w:rStyle") tek.slog = val();
            else lastnostTeka(tek.l, o, tema);
          } else if (dedek === "w:pPr" && pra === "w:p" && odst) {
            if (o.ime === "w:del" || o.ime === "w:moveFrom") odst.brisan = true;
            else lastnostTeka(odst.konec, o, tema);
          }
          break;
        case "w:pPr":
          if (dedek !== "w:p" || !odst) break;
          if (o.ime === "w:pStyle") {
            odst.slog = val();
            if (slogi.brezOpisa(odst.slog))
              for (const y of z.tabele) {
                if (!y.brezSenc) (y.brezSenc = true), (y.spodaj = [...y.spodaj, ...z.spodaj]);
                if (y.celica && !y.celica.brezSloga) (y.celica.brezSloga = true), (y.celica.razlicice = undefined);
              }
          }
          else if (o.ime === "w:shd") odst.senca = senca(o, tema);
          else if (o.ime === "w:pageBreakBefore") odst.novaStran = vklopljeno(o.notr);
          else if (o.ime === "w:framePr" && ((atribut(o.notr, "w:dropCap") ?? "none") === "none" || atribut(o.notr, "w:hRule") === "exact")) {
            const a = (ime: string) => atribut(o.notr, `w:${ime}`);
            const lega = (l: string | undefined, poravnava: string | undefined): Lik["x"] => (poravnava === undefined || poravnava === "inline" ? (mera(l) ?? 0) : poravnava === "center" ? "sredina" : /^(?:right|bottom|outside)$/.test(poravnava) ? "konec" : "zacetek");
            odst.okvir = { kljuc: o.notr, sirina: mera(a("w")), visina: mera(a("h")) ?? 0, tocna: a("hRule") === "exact", lik: { x: lega(a("x"), a("xAlign")), y: lega(a("y"), a("yAlign")), xOd: izhodisce(a("hAnchor") ?? "text", "x"), yOd: izhodisce(a("vAnchor") ?? "text", "y"), sirina: 0, visina: 0, sidro: 0, stran: 0, besedilo: true, pokriva: false, z: 0 } };
          } else lastnostOdstavka(odst.zamik, odst.lastno, o, stars);
          break;
        case "w:tabs":
          if (dedek === "w:pPr" && pra === "w:p" && odst) lastnostOdstavka(odst.zamik, odst.lastno, o, stars);
          break;
        case "w:tblGrid":
          if (dedek === "w:tbl" && t && o.ime === "w:gridCol") t.stolpci.push(mera(atribut(o.notr, "w:w")) ?? 0);
          break;
        case "w:sdtPr": {
          const k = z.kontrole[z.kontrole.length - 1];
          if (!k || dedek !== "w:sdt") break;
          const a = (ime: string) => atribut(o.notr, `w:${ime}`) ?? atribut(o.notr, `w15:${ime}`) ?? "";
          if (/^w(?:15)?:dataBinding$/.test(o.ime)) k.vezava = { id: a("storeItemID"), pot: a("xpath") };
          else if (o.ime === "w:date") k.datum = true;
          else if (o.ime === "w14:checkbox") k.potrditev = true;
          break;
        }
        case "w:dropDownList":
        case "w:comboBox":
          if (o.ime === "w:listItem") z.kontrole[z.kontrole.length - 1]?.izbire.set(atribut(o.notr, "w:value") ?? "", atribut(o.notr, "w:displayText") ?? atribut(o.notr, "w:value") ?? "");
          break;
        case "a:xfrm": {
          const m = z.liki[z.liki.length - 1]?.mere;
          for (const a of ["x", "y", "cx", "cy"]) if (m && atribut(o.notr, a) !== undefined) m[`${o.ime.slice(2)}.${a}`] = Number(atribut(o.notr, a));
          break;
        }
        case "wps:bodyPr": {
          const lik = z.liki[z.liki.length - 1];
          if (o.ime === "a:spAutoFit" && lik && lik.polja.length > (lik.prejPolj ?? 0)) lik.polja[lik.polja.length - 1]!.raste = true;
          break;
        }
        case "w:numPr":
          if (dedek === "w:pPr" && pra === "w:p" && odst && (o.ime === "w:numId" || o.ime === "w:ilvl")) odst[o.ime === "w:numId" ? "numId" : "ilvl"] = val();
          break;
        case "w:tblPr":
          if (dedek !== "w:tbl" || !t) break;
          if (o.ime === "w:tblStyle") t.slog = val();
          else if (o.ime === "w:shd") t.senca = senca(o, tema);
          else if (o.ime === "w:tblInd") t.zamik = mera(atribut(o.notr, "w:w")) ?? 0;
          else if (o.ime === "w:tblW") {
            const [vrsta, w] = [atribut(o.notr, "w:type") ?? "dxa", atribut(o.notr, "w:w") ?? ""];
            const delez = /%$/.test(w) ? Number.parseFloat(w) / 100 : vrsta === "pct" ? Number(w) / 5000 : undefined;
            t.delez = delez;
            t.samodejna = delez === undefined && vrsta !== "dxa";
            t.sirina = delez !== undefined ? delez * (z.tabele[z.tabele.length - 2]?.celica?.prostor.sirina ?? z.prostor.sirina ?? SIRINA_POLJA) : vrsta === "dxa" ? mera(w) : undefined;
          }
          else if (o.ime === "w:jc") t.poravnava = /^(?:left|start)$/.test(val() ?? "left") ? 0 : val() === "center" ? 0.5 : 1;
          else if (o.ime === "w:bidiVisual") t.odDesne = vklopljeno(o.notr);
          else if (o.ime === "w:tblLayout") t.stalna = atribut(o.notr, "w:type") === "fixed";
          else if (o.ime === "w:tblpPr") {
            const a = (ime: string) => atribut(o.notr, `w:${ime}`);
            t.plavajoca = { x: a("tblpXSpec") !== undefined ? "sredina" : (mera(a("tblpX")) ?? 0), y: a("tblpYSpec") !== undefined ? "sredina" : (mera(a("tblpY")) ?? 0), xOd: izhodisce(a("horzAnchor") ?? "text", "x"), yOd: izhodisce(a("vertAnchor") ?? "margin", "y"), sirina: 0, visina: 0, sidro: z.prostor.y, stran: visine.length, besedilo: true, pokriva: false, z: ++likov };
          }
          else if (o.ime === "w:tblLook") {
            const biti = [["w:firstRow", 0x20], ["w:lastRow", 0x40], ["w:firstColumn", 0x80], ["w:lastColumn", 0x100], ["w:noHBand", 0x200], ["w:noVBand", 0x400]] as const;
            const osnovni = parseInt(val() ?? "", 16);
            const izAtributov = biti.reduce((b, [ime, bit]) => (atribut(o.notr, ime) === undefined ? b : vklopljeno(o.notr, ime) ? b | bit : b & ~bit), osnovni || 0);
            // atributi in w:val si lahko nasprotujejo, brez w:val pa LibreOffice vzame privzete pogoje: obe moznosti
            const drugi = Number.isNaN(osnovni) ? 0x4a0 : osnovni;
            t.videzi = drugi === izAtributov ? [drugi] : [izAtributov, drugi];
          }
          break;
        case "w:tblCellMar":
          if (t && dedek === "w:tblPr" && pra === "w:tbl") t.robovi = robCelice(t.robovi, o);
          else if (t && dedek === "w:tblPrEx") t.robovi = robCelice(t.robovi, o, true);
          break;
        case "w:tcMar":
          if (t?.celica && dedek === "w:tcPr" && pra === "w:tc") t.celica.robovi = robCelice(t.celica.robovi, o);
          break;
        case "w:tblPrEx":
          if (dedek === "w:tr" && t && o.ime === "w:shd") t.vrsticaSenca = senca(o, tema);
          break;
        case "w:trPr":
          if (dedek !== "w:tr" || !t) break;
          if (o.ime === "w:gridBefore") {
            t.mreza = Number(val()) || 0;
            // vrstica se zacne za zadnjim stolpcem mreze; brez zapisane mreze stisne tudi vrstice pred seboj
            if (t.stolpci.length && t.mreza > t.stolpci.length) t.vrsticaDvom = true;
            else if (!t.stolpci.length && t.mreza > 4) z.oznake.pregled = true;
          } else if (o.ime === "w:gridAfter") {
            if (Number(val()) > Math.max(t.stolpci.length, 2)) t.vrsticaDvom = true; // izpuscenih je vec, kot je vseh stolpcev: LibreOffice celico stisne
          } else if (o.ime === "w:trHeight") atribut(o.notr, "w:hRule") === "exact" ? (t.tocna = mera(val()) ?? 0) : (t.visina = mera(val()) ?? 0);
          break;
        case "w:tcPr":
          if (dedek !== "w:tc" || !t?.celica) break;
          if (o.ime === "w:shd") t.celica.senca = senca(o, tema);
          else if (o.ime === "w:gridSpan") {
            if (Number(val()) < 0) z.oznake.pregled = true;
            (t.celica.razpon = Math.max(1, Number(val()) || 1)), sirinaCelice(t);
          }
          else if (o.ime === "w:tcW") (t.celica.zelena = /^(?:dxa)?$/.test(atribut(o.notr, "w:type") ?? "") ? mera(atribut(o.notr, "w:w")) : undefined), sirinaCelice(t);
          else if (o.ime === "w:noWrap") t.celica.brezPreloma = vklopljeno(o.notr);
          else if (o.ime === "w:textDirection" && !/^(?:lr)?tbV?$/i.test(val() ?? "")) (t.celica.navpicno = true), (t.celica.prostor.koraki = []);
          else if (o.ime === "w:vMerge") {
            t.celica.zdruzena = val() === "restart" ? "zacetek" : "nadaljevanje";
            // vsebina nadaljevanja se ne pokaze; brez zacetka nad njo jo LibreOffice pokaze
            if (t.celica.zdruzena === "nadaljevanje") t.celica.skrita = t.zdruzeni.has(t.mreza) ? "skrito" : "dvom";
          } else if (o.ime === "w:hMerge" && val() !== "restart") t.celica.skrita = "dvom";
          break;
        case "w:sectPr":
          if (dedek !== "w:body" && !(dedek === "w:pPr" && pra === "w:p") && dedek !== "w:sdtContent") break;
          if (o.ime === "w:titlePg") prvaStran = vklopljeno(o.notr);
          else if (o.ime === "w:type") vrstaOdseka = val() ?? "nextPage";
          else if (o.ime === "w:pgSz") (stran.sirina = mera(atribut(o.notr, "w:w")) ?? 595), (stran.visina = mera(atribut(o.notr, "w:h")) ?? 842);
          else if (o.ime === "w:pgMar") {
            for (const [k, a] of [["levo", "left"], ["desno", "right"], ["zgoraj", "top"], ["spodaj", "bottom"]] as const) stran[k] = mera(atribut(o.notr, `w:${a}`)) ?? 72;
            stran.levo! += mera(atribut(o.notr, "w:gutter")) ?? 0;
          }
          else if (o.ime === "w:cols") stolpci = { stevilo: Math.max(1, Number(atribut(o.notr, "w:num") ?? 1) || 1), razmik: mera(atribut(o.notr, "w:space")) ?? 36, sirine: [], enaki: atribut(o.notr, "w:equalWidth") !== undefined && vklopljeno(o.notr, "w:equalWidth") };
          else if (o.ime === "w:pgNumType") sled.polja.prelomov += Number(atribut(o.notr, "w:start")) || 0;
          else if (o.ime === "w:headerReference" || o.ime === "w:footerReference") odsek.push({ tip: o.ime === "w:headerReference" ? "header" : "footer", vrsta: atribut(o.notr, "w:type") ?? "default", id: atribut(o.notr, "r:id") ?? "" });
          break;
        case "w:cols":
          // ob w:equalWidth so stolpci enaki: mere posameznih ne veljajo
          if (dedek === "w:sectPr" && pra !== "w:sectPrChange" && o.ime === "w:col" && !stolpci.enaki) stolpci.sirine.push([mera(atribut(o.notr, "w:w")) ?? 0, mera(atribut(o.notr, "w:space")) ?? 0]);
          break;
        case "w:ffData":
          if (o.ime === "w:ddList" && !o.prazna) seznamPolja = { vnosi: [] };
          else if (o.ime === "w:checkBox" && !o.prazna) potrditev = {};
          break;
        case "w:ddList":
          if (o.ime === "w:listEntry") seznamPolja?.vnosi.push(val() ?? "");
          else if (seznamPolja && (o.ime === "w:result" || o.ime === "w:default")) seznamPolja[o.ime === "w:result" ? "izbran" : "privzet"] = Number(val());
          break;
        case "w:checkBox":
          if (potrditev && (o.ime === "w:checked" || o.ime === "w:default")) potrditev[o.ime === "w:checked" ? "izbrana" : "privzeta"] = vklopljeno(o.notr);
          break;
        case "m:dPr":
          if (oklepaji.length && (o.ime === "m:begChr" || o.ime === "m:endChr" || o.ime === "m:sepChr")) oklepaji[oklepaji.length - 1]![o.ime === "m:begChr" ? 0 : o.ime === "m:endChr" ? 1 : 2] = atribut(o.notr, "m:val") ?? "";
          break;
        default:
          if (o.ime.startsWith("w14:")) lastnost14(o, sklad, tema);
          else polniloLika(o, stars ?? "", dedek ?? "", pra ?? "");
      }
    };
    /** Polnilo lika DrawingML: neposredni otrok spPr (crta a:ln ima svojo barvo) ali slog lika; fontRef je privzeta barva besedila v njem. */
    const polniloLika = (o: Oznaka, stars: string, dedek: string, pra: string) => {
      const ob = oblike[oblike.length - 1];
      if (!ob) return;
      if (stars === "wps:spPr") {
        if (o.ime === "a:noFill") ob.polnilo = "brez";
        else if (/^a:(solidFill|gradFill|pattFill|blipFill|grpFill)$/.test(o.ime)) ob.polnilo = "?";
        else if (o.ime === "a:custGeom") ob.prazna = true;
        else if (o.ime === "a:prstGeom") {
          const [ime, lik] = [atribut(o.notr, "prst") ?? "", z.liki[z.liki.length - 1]];
          (ob.prazna = svet.oblika(ime) !== "polna"), (ob.delez = OBMOCJA.find(([vzorec]) => vzorec.test(ime))?.[1]);
          if (lik && svet.oblika(ime) === "neznana") lik.neznan = true;
        }
      } else if (stars === "a:solidFill" && dedek === "wps:spPr") ob.polnilo = barvaElementa(o, tema);
      else if (dedek === "a:solidFill" && pra === "wps:spPr") ob.polnilo = spremenjena(ob.polnilo ?? "?", o);
      else if (stars === "wps:style" && o.ime === "a:fillRef") (ob.idx = Number(atribut(o.notr, "idx") ?? 0)), (ob.slogovno = ob.idx === 0 ? "brez" : "?");
      // prvo polnilo teme (idx 1) je enobarvno, naslednja so prelivi
      else if (stars === "a:fillRef" && ob.idx === 1 && tema.get("polnilo") === "enobarvno") ob.slogovno = barvaElementa(o, tema);
      else if (dedek === "a:fillRef" && ob.idx === 1) ob.slogovno = spremenjena(ob.slogovno ?? "?", o);
      else if (stars === "a:fontRef") ob.pisava = barvaElementa(o, tema);
      else if (dedek === "a:fontRef") ob.pisava = spremenjena(ob.pisava ?? "?", o);
    };
    /** Konec a:xfrm: preslikava skupine ali mesto otroka v njej (mere samega lika so v wp:extent). */
    const konecMer = (stars: string) => {
      const l = z.liki[z.liki.length - 1];
      if (!l) return;
      const m = (ime: string) => l.mere[ime] ?? 0;
      if (stars === "wpg:grpSpPr") {
        const nad = l.skupine[l.skupine.length - 2];
        const r = nad ? vSkupiniNad(nad, m("off.x"), m("off.y"), m("ext.cx"), m("ext.cy")) : { x: 0, y: 0, sirina: l.lik.sirina, visina: l.lik.visina };
        l.skupine[l.skupine.length - 1] = { odX: m("chOff.x"), odY: m("chOff.y"), x: r.x, y: r.y, mx: r.sirina / (m("chExt.cx") || m("ext.cx") || 1), my: r.visina / (m("chExt.cy") || m("ext.cy") || 1) };
      } else if (l.skupine.length) {
        l.otrok = vSkupini(l, m("off.x"), m("off.y"), m("ext.cx"), m("ext.cy"));
        if (stars === "pic:spPr") l.otroci.push({ ...l.otrok, neprosojen: true }), (l.otrok = undefined);
      }
      l.mere = {};
    };
    /**
     * Konec vrstice: vsaka celica z besedilom mora biti sirsa od svojih robov in se zaceti v prostoru, v katerem je tabela (stran, stolpec,
     * polje, celica). Lege in sirine so x + od * sirina prostora, ki je znana sele na koncu (zunanje celice, polja, odseka). Tabela brez
     * sirine in mreze je siroka kot prostor; vrstica, ki se z mrezo ne ujema, ima enake stolpce ali stolpce po w:tcW: veljati morata obe
     * moznosti. Gnezdeno tabelo brez w:tblW LibreOffice stisne v celico, pri samodejni sirini velja mreza.
     */
    const konecVrste = (t: Tabela) => {
      const nad = z.tabele[z.tabele.length - 2]?.celica;
      const zunaj = nad ?? (z.vrsta === "polje" ? z : undefined);
      const [meje, pasovi] = [zunaj?.meje ?? rob.meje, nad ? nad.pasovi : z.vrsta === "polje" || t.plavajoca ? undefined : rob.vrstice];
      const predpona = [0];
      for (const w of t.stolpci) predpona.push(predpona[predpona.length - 1]! + w);
      const mreza = predpona[t.stolpci.length]!;
      const izMreze = mreza > 0 && t.mreza <= t.stolpci.length;
      const stisnjena = !!nad && izMreze && !t.sirina && t.delez === undefined && !t.samodejna;
      let zelene = izMreze ? 0 : t.celice.reduce((a, c) => a + (c.zelena || NaN), 0);
      const sirine: Array<[number, number]> = [t.delez !== undefined ? [0, t.delez] : t.sirina ? [t.sirina, 0] : izMreze ? [mreza, 0] : [0, 1]];
      // druga moznost podvoji pasove vseh gnezdenih tabel: globlje od seste ravni velja samo prva, vidnost pa je neznana
      if ((stisnjena || zelene > 0) && z.tabele.length > 6) (z.oznake.pregled = true), (zelene = 0);
      else if (stisnjena) sirine.push([0, 1]);
      // delez sirine brez mreze, v ZADNJI vrsti pa zdruzena celica z w:tcW: LibreOffice stolpce potisne s strani
      t.potisnjena = !izMreze && !t.stalna && t.delez !== undefined && t.celice.some((c) => c.razpon > 1) && t.celice.some((c) => c.zelena);
      for (const [w, dw] of sirine)
        for (const poZelenih of zelene > 0 ? [false, true] : [false]) {
          let konec = 0;
          for (const c of t.celice) {
            const od = izMreze ? predpona[c.od]! / mreza : poZelenih ? konec : c.od / t.mreza;
            konec = izMreze ? predpona[Math.min(c.od + c.razpon, t.stolpci.length)]! / mreza : poZelenih ? od + c.zelena! / zelene : od + c.razpon / t.mreza;
            if (!c.meje[0] && c.meje[1] === Infinity) continue; // brez besedila
            const [p, dp] = [(konec - od) * w - c.robova, (konec - od) * dw];
            post.zahtevaj(meje, p - c.meje[0], dp);
            if (c.meje[1] < Infinity) post.zahtevaj(meje, c.meje[1] - p, -dp);
            const lega = (t.odDesne ? 1 - konec : od) - t.poravnava;
            const [x, dx] = [(t.poravnava ? 0 : t.zamik) + lega * w, t.poravnava + lega * dw];
            if (zunaj && !stisnjena) post.zahtevaj(meje, x + 12, dx), post.zahtevaj(meje, -x - 3, 1 - dx);
            if (t.plavajoca) (t.plavajoca.prva = Math.min(t.plavajoca.prva ?? Infinity, x + dx * SIRINA_POLJA)), (t.plavajoca.zadnja = Math.max(t.plavajoca.zadnja ?? 0, x + dx * SIRINA_POLJA));
            const q = Math.max(0, p); // neberljiv rob celice je neskoncen
            for (const v of c.pasovi) pasovi?.push({ ...v, x0: x + v.x0 + (v.od ?? 0) * q, x1: x + v.x1 + (v.od ?? 0) * q, od: dx + (v.od ?? 0) * dp });
          }
        }
      t.celice = [];
    };
    /** Raztegnjenost mreze na zapisano sirino tabele. */
    const merilo = (t: Tabela): number => (t.sirina && vsota(t.stolpci) ? t.sirina / vsota(t.stolpci) : 1);
    const robovi = (t: Tabela): Robovi => ({ levo: 5.4, desno: 5.4, ...slogi.tabela(t.slog ?? slogi.privzetaTabela)?.robovi, ...t.robovi, ...t.celica?.robovi });
    const robova = (t: Tabela): number => robovi(t).levo! + robovi(t).desno!;
    const sirinaCelice = (t: Tabela) => {
      const c = t.celica!;
      const [mreza, zelena] = [vsota(t.stolpci.slice(t.mreza, t.mreza + c.razpon)) * merilo(t), c.zelena ?? 0];
      // pri samodejni sirini program stolpec razsiri, pri stalni velja ozja od obeh
      const w = mreza > 0 && zelena > 0 ? (t.stalna ? Math.min(mreza, zelena) : Math.max(mreza, zelena)) : mreza || zelena;
      c.prostor.sirina = w > 0 && (t.stalna || w > 60) ? w : undefined;
    };
    const oklepaji: Array<[string, string, string, number]> = []; // m:d: zacetni, koncni, locilo, stevilo delov
    const odpri = (o: Oznaka, stars: string) => {
      switch (o.ime) {
        case "w:p": {
          const prej = z.nadaljuj;
          if (o.prazna) return koncajNadaljevanje();
          z.nadaljuj = null;
          z.odstavki.push({ skritPred: z.skritPred ?? undefined, konec: {}, lastno: {}, zamik: {}, mera: novaMera(), brisan: false, izpisano: !!prej, ostevilcen: false, polja: prej?.polja ?? [], ...(prej ? { nadaljevanje: prej.nadaljevanje ?? prej.numId ?? slogi.odstavek(prej.slog).numId ?? "" } : {}) });
          z.skritPred = null;
          if (!prej) (z.zadnji = ""), (z.lega = 0);
          return;
        }
        case "w:r":
        case "m:r":
          if (!o.prazna) z.teki.push(novTek());
          return;
        case "w:tbl":
          koncajNadaljevanje();
          if (!o.prazna) z.tabele.push({ videzi: [0x4a0, 0], vrstica: -1, stolpec: -1, mreza: 0, stolpci: [], zamik: 0, poravnava: 0, celice: [], stalna: false, visina: 0, vsebina: [], navpicne: [], y0: prostor().y, spodaj: podlaga(), zdruzeni: new Set() });
          return;
        case "w:tr": {
          const t = z.tabele[z.tabele.length - 1];
          if (t && !o.prazna) t.vrstica++, (t.stolpec = -1), (t.mreza = 0), (t.tocna = undefined), (t.visina = 0), (t.vsebina = []), (t.navpicne = []), (t.vrsticaDvom = false), (t.vrsticaSenca = undefined);
          return;
        }
        case "w:tc": {
          const t = z.tabele[z.tabele.length - 1];
          // w:gridBefore: znesek ostane pod svojo glavo
          if (tabele && t && t.stolpec < 0 && t.mreza > 0) izhod(" | ".repeat(Math.min(63, t.mreza)));
          if (t) t.stolpec++, (t.celica = { razpon: 1, prostor: { y: 0 }, meje: post.noveMeje(), pasovi: [] }), sirinaCelice(t);
          if (tabele) celic++;
          if (o.prazna) konecCelice();
          return;
        }
        case "w:footnote":
        case "w:endnote":
          if (!o.prazna) zgodbe.push((z = zgodba([], sled.ozadje, { skrito: false }, "opomba"))), (opomba = `${o.ime}:${atribut(o.notr, "w:id")}`), (locilo = !/^(?:normal)?$/.test(atribut(o.notr, "w:type") ?? ""));
          return;
        case "w:drawing":
        case "w:pict":
          risba = {};
          return;
        case "wp:inline":
        case "wp:anchor": {
          if (o.prazna) return;
          const a = (ime: string) => atribut(o.notr, ime);
          if (/^(?:1|true)$/.test(a("hidden") ?? "")) risba.skrita = "dvom";
          return odpriLik({ vrstici: o.ime === "wp:inline", spredaj: !/^(?:1|true)$/.test(a("behindDoc") ?? "") }, a("relativeHeight") === undefined ? {} : { z: Number(a("relativeHeight")) });
        }
        case "wpg:wgp":
        case "wpg:grpSp":
        case "wpc:wpc":
          // mere pridejo v wpg:grpSpPr; v risalni povrsini so otroci v enotah EMU
          if (!o.prazna) z.liki[z.liki.length - 1]?.skupine.push({ odX: 0, odY: 0, x: 0, y: 0, mx: 1 / EMU, my: 1 / EMU });
          return;
        case "v:group":
          return o.prazna ? undefined : odpriVml(o);
        case "w:sdt":
          if (!o.prazna) z.kontrole.push({ izbire: new Map() });
          return;
        case "w:sdtContent": {
          const kontrola = z.kontrole[z.kontrole.length - 1];
          const vrednost = !o.prazna && kontrola?.vezava ? sled.vezava?.(kontrola.vezava.id, kontrola.vezava.pot) : undefined;
          if (vrednost !== undefined) izprazni(z.teki[z.teki.length - 1]), z.kode.push({ ukaz: "", izid: true, zaklenjeno: false, vrsta: "vezava", ulov: [], vezava: { vrednost, kontrola: kontrola! } });
          return;
        }
        case "wps:wsp": {
          if (!o.prazna) oblike.push({ skrita: risba.skrita }), (risba = { skrita: risba.skrita });
          const lik = z.liki[z.liki.length - 1];
          if (lik) lik.prejPolj = lik.polja.length; // robovi in rast so lastnosti polja tega lika, ne prejsnjega v skupini
          return;
        }
        case "w:txbxContent":
          if (!o.prazna) odpriPolje();
          return;
        case "w:fldSimple": {
          if (o.prazna) return samostojni(o, stars);
          const k: Koda = { ukaz: atribut(o.notr, "w:instr") ?? "", izid: true, zaklenjeno: atribut(o.notr, "w:fldLock") !== undefined && vklopljeno(o.notr, "w:fldLock"), vrsta: "" };
          izprazni(z.teki[z.teki.length - 1]);
          z.kode.push(k);
          return zacniIzid(k);
        }
        case "m:d":
          if (!o.prazna) oklepaji.push(["(", ")", "|", 0]);
          return;
      }
      if (o.ime === "v:textbox") {
        const v = (atribut(o.notr, "inset") ?? "").split(",").map((m) => svet.dolzina(m));
        const slog = slogVml(o);
        vml = { raste: /^t/.test(slog.get("mso-fit-shape-to-text") ?? ""), navpicno: slog.get("layout-flow")?.startsWith("vertical"), robX: (v[0] ?? 7.2) + (v[2] ?? 7.2), robY: (v[1] ?? 3.6) + (v[3] ?? 3.6) };
      }
      if (/^v:(?!group|textbox|image)/.test(o.ime)) {
        // VML: privzeto polnilo je belo; »filled=f« = prozorno; barva lahko ima dodatek (»#4f81bd [3204]«)
        const barva = atribut(o.notr, "fillcolor");
        const slog = slogVml(o);
        odpriVml(o);
        const tip = atribut(o.notr, "type")?.slice(1) ?? "";
        const pot = atribut(o.notr, "path") ?? potiVml.get(tip) ?? "";
        oblike.push({ prazna: o.ime === "v:shape" ? pot.replace(/\s/g, "").toLowerCase() !== RAVNA_POT : !/^v:(?:rect|roundrect|oval)$/.test(o.ime), polnilo: jeNe(o, "filled") ? "brez" : !NEPROSOJNO.test(atribut(o.notr, "opacity") ?? "") ? "?" : barva === undefined ? "ffffff" : barvaVml(barva), napis: vrsteNapisov.has(tip), skrita: slog.get("visibility") === "hidden" || slog.get("display") === "none" ? "dvom" : undefined });
        if (o.prazna) zapri(o, stars);
      } else if (o.ime.startsWith("m:") && !o.prazna) enacba(o, stars);
    };
    /** Zgradba enacbe: ulomek, potenca in koren se ne smejo zliti v eno stevilo; razen oklepajev je zapis samo priblizek (neprebrano). */
    const enacba = (o: Oznaka, stars: string) => {
      const d = oklepaji[oklepaji.length - 1];
      if (stars === "m:d" && o.ime === "m:e" && d) {
        if (!o.zapira) izpisi(d[3]++ ? d[2] : d[0]);
        return;
      }
      if (/^m:(oMath|oMathPara|e|r|t|d)$/.test(o.ime)) return;
      if (/^m:(num|den|sup|sub|deg|lim|fName)$/.test(o.ime)) return izpisi(o.zapira ? ")" : o.ime === "m:den" ? "/(" : o.ime === "m:sup" ? "^(" : o.ime === "m:sub" ? "_(" : "(");
      if (o.zapira) izpisi(" ");
      else oznaciNeprebrano();
    };
    /** Mera lika ali otroka skupine z besedilom; manjkajoca, nicelna, negativna ali neberljiva je 0: polje je tesno, ne brez podatka. */
    const meraLika = (lik: OdprtLik | undefined, kaj: "sirina" | "visina", delez = 1) => Math.max(0, ((lik?.skupine.length ? lik.otrok : lik?.lik)?.[kaj] || 0) * delez);
    /** Vsebina besedilnega polja je svoja zgodba in gre v izid za odstavek, v katerem je polje zasidrano (ne razreze zneska v vrstici). */
    const odpriPolje = () => {
      const ob = oblike[oblike.length - 1];
      const polnilo = ob ? (ob.polnilo ?? ob.slogovno ?? "brez") : "?";
      const o = z.odstavki[z.odstavki.length - 1];
      const sidro = o?.senca ?? slogi.odstavek(o?.slog).odstavek ?? "brez";
      const podLikom = sidro !== "brez" ? [sidro, ...podlaga()] : podlaga();
      const nova = zgodba([], polnilo === "brez" ? podLikom : ob?.prazna ? [polnilo, ...podLikom] : [polnilo], { skrito: false });
      const ok = okolica();
      nova.skrita = ok === "skrito" ? ok : (ob?.skrita ?? risba.skrita ?? (ok === "dvom" ? ok : undefined));
      nova.prozorna = polnilo === "brez";
      const lik = z.liki[z.liki.length - 1];
      nova.negotova = nova.prozorna && (!!lik?.skupine.length || drugiLiki());
      nova.osnova = ob?.pisava !== undefined ? { barva: ob.pisava } : undefined;
      nova.vrsta = "polje";
      nova.prostor = { y: 0, sirina: meraLika(lik, "sirina", ob?.delez?.[0]) - 14.4, koraki: [] };
      zgodbe.push(nova);
      z = nova;
    };
    const zapriPolje = () => {
      koncajNadaljevanje();
      koncajPolja();
      const { deli, oznake, prostor: p, meje } = zgodbe.pop()!;
      if (post.zunajMej(meje, p.sirina ?? 0)) oznake.pregled = true;
      z = zgodbe[zgodbe.length - 1]!;
      const polje: Polje = { besedilo: (deli ?? []).join("").trim(), oznake };
      const lik = z.liki[z.liki.length - 1];
      lik?.polja.push({ polje, prostor: p, visina: meraLika(lik, "visina", oblike[oblike.length - 1]?.delez?.[1]), ...vml });
      if (lik?.otrok && polje.besedilo) lik.otrok.besedilo = true;
      vml = NAVADEN_ROB;
      const tek = z.teki[z.teki.length - 1];
      if (tek) tek.polja.push(polje);
      else pripniPolje(polje, "vidno");
    };
    const NAVADEN_ROB: Polnjenje = { raste: false, robX: 14.4, robY: 7.2 };
    let vml = NAVADEN_ROB; // notranji rob in rast odprtega v:textbox; v DrawingML pove isto wps:bodyPr za besedilom
    const zapriCelico = (t: Tabela) => {
      if (!t.celica) return;
      const { razpon, zelena, meje, pasovi, prostor: p } = t.celica;
      if (p.vsebina !== undefined) meje[0] = Math.max(1, meje[0]);
      t.celice.push({ od: t.mreza, razpon, zelena, meje, pasovi, robova: robova(t) });
      t.mreza += razpon;
      t.celica = undefined;
    };
    const konecCelice = () => {
      const t = z.tabele[z.tabele.length - 1];
      const razpon = Math.min(63, t?.celica?.razpon ?? 1);
      koncajNadaljevanje();
      if (t?.celica) {
        if (t.celica.zdruzena === "zacetek") t.zdruzeni.add(t.mreza);
        else if (!t.celica.zdruzena) t.zdruzeni.delete(t.mreza);
        if (t.celica.navpicno) t.navpicne.push(t.celica.prostor);
        else t.vsebina.push([t.celica.prostor, robovi(t).zgoraj ?? 0]), (t.visina = Math.max(t.visina, t.celica.prostor.y));
        zapriCelico(t);
      }
      // tabele (lastnikov dokument): vrstica tabele = ena vrstica s celicami, sicer se zneski ob praznih celicah premaknejo med stolpci;
      // celica cez vec stolpcev drzi mesto vseh (enako ODT)
      if (tabele) (celic = Math.max(0, celic - 1)), izhod(" | ".repeat(razpon));
    };
    const zapri = (o: Oznaka, stars: string) => {
      switch (o.ime) {
        case "w:p": {
          const o = z.odstavki[z.odstavki.length - 1];
          konecOdstavka();
          return o?.odsek && !zgodbe[1] ? konecOdseka() : undefined;
        }
        case "w:r":
        case "m:r": {
          const t = z.teki.pop();
          if (t) konecTeka(t);
          return;
        }
        case "w:tc":
          return konecCelice();
        case "w:tr": {
          const t = z.tabele[z.tabele.length - 1];
          if (t) {
            if (t.tocna !== undefined && t.vsebina.some(([p, vrh]) => p.vsebina && post.tesnaVrstica(p, t.tocna! - vrh))) z.oznake.pregled = true;
            if (t.navpicne.some((p) => p.vsebina && post.navpicnoTesno(p, t.tocna ?? t.visina))) z.oznake.pregled = true;
            konecVrste(t);
            post.dodajVisino(prostor(), t.tocna ?? t.visina);
          }
          return tabele ? izhod(prelom()) : undefined;
        }
        case "w:tbl": {
          const t = z.tabele.pop();
          if (t?.potisnjena) z.oznake.pregled = true;
          if (t?.plavajoca && !z.tabele.length && z.vrsta !== "polje") {
            rob.liki.push({ ...t.plavajoca, sirina: vsota(t.stolpci) || 100, visina: Math.max(12, prostor().y - t.y0) });
            prostor().y = t.y0;
          }
          return;
        }
        case "wp:inline":
        case "wp:anchor":
          return zapriLik();
        case "w:sdt":
          return void z.kontrole.pop();
        case "w:sdtContent": {
          let i = z.kode.length - 1;
          while (i >= 0 && !z.kode[i]!.vezava) i--;
          if (i < 0 || z.kode[i]!.vezava!.kontrola !== z.kontrole[z.kontrole.length - 1]) return;
          izprazni(z.teki[z.teki.length - 1]);
          const [k] = z.kode.splice(i, 1);
          return konecVezave(k!.vezava!, k!.ulov!.join(""));
        }
        case "w:fldSimple": {
          izprazni(z.teki[z.teki.length - 1]);
          const k = z.kode.pop();
          return k ? konecPolja(k, undefined) : undefined;
        }
        case "w:txbxContent":
          return zgodbe.length > 1 ? zapriPolje() : undefined;
        case "w:footnote":
        case "w:endnote": {
          koncajNadaljevanje();
          koncajPolja();
          const { deli, oznake } = zgodbe.pop()!;
          z = zgodbe[zgodbe.length - 1]!;
          if (locilo) oznake.pregled = true; // besedila locila med opombami program ob sklicu ne pokaze
          if (sled.opombe.has(opomba)) z.oznake.neprebrano = true; // dve opombi z istim w:id: prva ostane brez besedila
          return void sled.opombe.set(opomba, { besedilo: deli!.join("").trim(), oznake });
        }
        case "wpg:wgp":
        case "wpg:grpSp":
        case "wpc:wpc":
          return void z.liki[z.liki.length - 1]?.skupine.pop();
        case "v:group":
          z.liki[z.liki.length - 1]?.skupine.pop();
          return z.liki[z.liki.length - 1]?.skupine.length ? undefined : zapriLik();
        case "m:d": {
          const d = oklepaji.pop();
          return d ? izpisi(d[1]) : undefined;
        }
      }
      if (o.ime === "wps:wsp" || /^v:(?!group|textbox|image)/.test(o.ime)) {
        const [ob, l] = [oblike.pop(), z.liki[z.liki.length - 1]];
        const neprosojen = !!ob && !ob.skrita && (ob.polnilo ?? ob.slogovno ?? "brez") !== "brez";
        if (l?.otrok) l.otroci.push({ ...l.otrok, neprosojen: l.otrok.neprosojen || neprosojen }), (l.otrok = undefined);
        else if (l) l.neprosojen ||= neprosojen;
        if (o.ime !== "wps:wsp" && !l?.skupine.length) zapriLik();
      }
      else if (o.ime.startsWith("m:")) enacba(o, stars);
    };

    const neznan = presojevalec();
    const besedilo = ven.zakljuci(() => {
      prehodiXml(
        xml,
        rok,
        (o, sklad) => {
          const n = sklad.length;
          const stars = n ? sklad[n - 1]! : "";
          if (!o.zapira && neznan(o, sklad)) oznaciNeznano(o, sklad);
          if (zona) {
            if (beriLastnosti) lastnosti(o, sklad);
            if (o.zapira && zona === n + 1) {
              zona = 0;
              if (o.ime === "w:sectPr" && !zgodbe[1]) konecOdseka();
            }
          } else if (o.zapira) zapri(o, stars);
          else if (jeNosilec(o.ime, stars)) {
            if (/^(?:wps:wsp|v:)/.test(o.ime) && !POT_LIKA.test([...sklad.slice(-40), o.ime].join(" "))) z.oznake.pregled = true;
            odpri(o, stars);
          } else {
            samostojni(o, stars);
            if (o.prazna) return;
            zona = n + 1;
            beriLastnosti = LASTNOSTI.has(o.ime);
          }
        },
        (s, stars) => {
          if (!zona && (stars === "w:t" || stars === "m:t")) z.teki[z.teki.length - 1]?.deli.push(odkodirajXml(s).replace(/[\r\n\t]/g, " "));
          else if (stars === "w:instrText") {
            // zunaj kode polja je w:instrText navadno besedilo (ISO 29500 17.16.23)
            const k = z.kode[z.kode.length - 1];
            if (!k || k.izid) z.teki[z.teki.length - 1]?.deli.push(odkodirajXml(s).replace(/[\r\n\t]/g, " "));
            else if (k.ukaz.length < 2000) k.ukaz += odkodirajXml(s);
          } else if (stars === "wp:posOffset" || stars === "wp:align") {
            const l = z.liki[z.liki.length - 1];
            if (l && s.trim()) l.lik[l.os] = stars === "wp:posOffset" ? Number(s) / EMU : s.trim() === "center" ? "sredina" : /^(?:right|bottom|outside)$/.test(s.trim()) ? "konec" : "zacetek";
          } else if (stars.startsWith("wp14:")) {
            const l = z.liki[z.liki.length - 1];
            if (l && neznanoBesedilo(s, stars)) l.neznan = true;
            else if (l && Number(s) > 0 && stars === `wp14:pct${l.os === "x" ? "Width" : "Height"}`) {
              // delez strani, besedila ali enega roba strani; LibreOffice uposteva delez, starejsi programi zapisano mero
              const [polje, rob, stran] = l.os === "x" ? [450, 70, 595] : [700, 70, 842];
              const mera = l.os === "x" ? "sirina" : "visina";
              l.skrcen[mera] = Math.min(1, ((Number(s) / 1e5) * (l.odDeleza === "margin" ? polje : l.odDeleza === "page" ? stran : rob)) / (l.lik[mera] || 1));
            }
          } else if (s.trim() && !BREZ_BESEDILA.has(stars)) z.oznake.neprebrano = true;
        },
        () => (z.oznake.neprebrano = true),
        () => (z.oznake.pregled = true),
      );
      koncajNadaljevanje();
      koncajPolja();
    });
    // tudi ob rezu pri meji znakov (kot v ODT): odprte tabele in stran presodi po prebranem
    for (z = zgodbe[0]!; z.tabele.length; z.tabele.pop()) zapriCelico(z.tabele[z.tabele.length - 1]!), konecVrste(z.tabele[z.tabele.length - 1]!);
    if (sled.stran || sled.vOpombah) {
      if (post.presodiStran(rob, sled.stran ?? post.A4, true)) sled.pregled = true;
    } else if (rob.vrstice.length || rob.liki.length || odsek.length) konecOdseka();
    return besedilo;
  }

  return { besediloDocx, novaSled };
}
export type JedroDocx = ReturnType<typeof jedroDocx>;
