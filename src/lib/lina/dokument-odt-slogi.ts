import type { JedroSveta } from "./dokument-svet.ts";
import type { Stran, Zamik } from "./dokument-postavitev.ts";
import type { Barva, JedroVidnosti, Videz } from "./dokument-vidnost.ts";
import type { Oznaka, Xml } from "./dokument-xml.ts";

/** Del, iz katerega se bere: samodejni slogi z istim imenom so v content.xml (vsebina) in styles.xml (slogi) razlicni; "" = samo imenovani. */
export type DelOdt = "vsebina" | "slogi" | "";
/** rel: velikost kot delez zunanje velikosti (fo:font-size v odstotkih). */
export type VidezOdt = Videz & { rel?: number };
/**
 * mere: atributi, ki dolocajo lego in velikost (fo:margin-left, svg:x, style:row-height ...); zamik iz njih je razresen. dvom: lastnost okvirja,
 * tabele ali odseka, ki je tabela dovoljenega ne pozna. prej: prejsnji zapis istega sloga.
 */
export type SlogOdt = { stars?: string; videz: VidezOdt; ozadje?: Barva; polnilo?: string; barvaPolnila?: Barva; /** kritje polnila v odstotkih, ce je manjse od 100 */ kritje?: number; stolpci?: StolpciOdt; stran?: string; poglavje?: number; mere: Readonly<Record<string, string>>; zamik: Zamik; dvom?: boolean; prej?: SlogOdt };
/** zamik: odmik besedila ravni od odstavka (star) ali namesto njega (label-alignment); prva vrstica je lega stevilke. */
export type NivoOdt = { oblika: string; alineja: boolean; pred: string; za: string; prikaz: number; zacetek: number; zapis?: string; slog?: string; zamik: Zamik; star?: boolean; dvom?: boolean };
/** Stolpci odseka, okvirja ali strani; delezi: [delez sirine, razmika ob stolpcu], sicer so enaki z razmikom med njimi. */
export type StolpciOdt = { stevilo: number; razmik: number; delezi: Array<[number, number]> };
type Obmocje = { barva?: Barva; /** stalna visina glave ali noge */ visina?: number; /** z rastjo je visoka vsaj toliko */ najmanj?: number; /** odmik besedila od robov strani */ levo?: number; desno?: number };
/** Glavna stran; prva: ima svojo glavo oziroma nogo prve strani. */
export type StranOdt = { naslednja?: string; ozadje: readonly Barva[]; mere: Stran; stolpci?: StolpciOdt; dvom?: boolean; glava: Obmocje & { je?: boolean; prva?: boolean }; noga: Obmocje & { je?: boolean; prva?: boolean } };
export type SlogiOdt = {
  slog: (del: DelOdt, druzina: string, ime: string | undefined) => SlogOdt;
  /** Samo lastnosti samodejnega sloga: imenovanih slogov (in starsev) LibreOffice v liku risbe ne pozna. */
  samodejni: (del: DelOdt, druzina: string, ime: string | undefined) => VidezOdt;
  /** Polnilo okvirja ali lika risbe; "brez" = prozorno, "?" = preliv, slika ali prosojno. */
  polnilo: (del: DelOdt, ime: string | undefined, lik: boolean) => readonly Barva[];
  /** draw:frame je okvir Writerja, razen s samodejnim slogom brez starsa: tak je lik risbe */
  jeOkvir: (del: DelOdt, ime: string | undefined) => boolean;
  cezBesedilo: (del: DelOdt, ime: string | undefined) => boolean;
  seznam: (del: DelOdt, ime: string | undefined, raven: number) => NivoOdt | undefined;
  poglavje: (raven: number) => NivoOdt | undefined;
  strani: Map<string, StranOdt>;
  prvaStran: string;
  /** element zunaj tabele dovoljenega, ki velja za cel dokument (tocka 17) */
  neznano: boolean;
};

/** Slogi ODT iz styles.xml in content.xml; SAMOSTOJNA funkcija kot jedroXml. */
export function jedroSlogovOdt(x: Xml, vid: JedroVidnosti, svet: JedroSveta) {
  const { DOVOLJ, atribut, atributi, odkodirajXml, prehodiXml } = x;
  const { hex } = vid;
  const { dolzina } = svet;
  const { presojevalec } = svet.svet("odt");
  const mnozica = (s: string) => new Set(s.split(" "));

  const barva = (v: string | undefined): Barva | undefined => (v === undefined ? undefined : v === "transparent" ? "brez" : (hex(v) ?? "?"));
  const OBLIKE = new Map([["", "none"], ["1", "decimal"], ["a", "lowerAlpha"], ["A", "upperAlpha"], ["i", "lowerRoman"], ["I", "upperRoman"]]);
  const ROBOVI = ["left", "right", "top", "bottom"];
  const DOLZINE = /^(?:fo:(?:margin-|padding-|text-indent|min-height)|svg:|style:(?:width|column-width|row-height))/;
  const MERE = mnozica(
    "fo:margin-left fo:margin-right fo:margin-top fo:margin-bottom fo:padding-left fo:padding-right fo:padding-top fo:padding-bottom fo:text-indent fo:line-height style:line-height-at-least fo:break-before fo:break-after style:contextual-spacing loext:contextual-spacing style:run-through style:flow-with-text style:wrap svg:x svg:y svg:width svg:height " +
      "style:horizontal-pos style:horizontal-rel style:vertical-pos style:vertical-rel fo:min-height draw:auto-grow-height draw:fit-to-size text:anchor-type style:width style:rel-width table:align style:column-width style:rel-column-width style:row-height style:min-row-height style:writing-mode loext:writing-mode",
  );
  /**
   * Mere elementa; fo:margin in fo:padding veljata za vse stiri robove, posebej zapisan rob ju preglasi. V LibreOffice velja zadnji zapis: ce se
   * skupni za posebnim od njega razlikuje, je izid odvisen od programa (dvojno).
   */
  const mereIz = (o: Oznaka): Record<string, string> => {
    const m: Record<string, string> = {};
    for (const [ime, zapis] of atributi(o.notr)) {
      const v = odkodirajXml(zapis);
      if (MERE.has(ime)) m[ime] = v;
      else if (ime === "fo:margin" || ime === "fo:padding") for (const r of ROBOVI) if ((m[`${ime}-${r}`] ??= v) !== v) m.dvojno = "";
    }
    return m;
  };
  /** Neberljiva dolzina ali delez in notranji rob, ki vsebino potisne s strani. */
  const neveljavna = (m: Readonly<Record<string, string>>) =>
    Object.entries(m).some(
      ([k, v]) =>
        k === "dvojno" ||
        (DOLZINE.test(k) && dolzina(v) === undefined && !/^-?[\d.]+%$/.test(v)) || (/^fo:padding-(?:top|bottom)$/.test(k) && dolzina(v)! > 100) || (k === "style:rel-width" && !(/^[\d.]+%$/.test(v) && Number.parseFloat(v) > 0)) || (/column-width$/.test(k) && !(Number.parseFloat(v) > 0)),
    );
  /** Rob odstavka z odmikom besedila od obrobe. */
  const odmik = (m: Readonly<Record<string, string>>, r: string) => {
    const [rob, notri] = [dolzina(m[`fo:margin-${r}`]), dolzina(m[`fo:padding-${r}`])];
    return notri ? (rob ?? 0) + notri : rob;
  };
  const zamikIz = (m: Readonly<Record<string, string>>): Zamik => ({
    levo: odmik(m, "left"),
    desno: odmik(m, "right"),
    prva: dolzina(m["fo:text-indent"]),
    pred: dolzina(m["fo:margin-top"]),
    po: dolzina(m["fo:margin-bottom"]),
    delez: /%$/.test(m["fo:line-height"] ?? "") ? Number.parseFloat(m["fo:line-height"]!) / 100 : undefined,
    najmanj: dolzina(m["style:line-height-at-least"]),
    strnjen: (m["style:contextual-spacing"] ?? m["loext:contextual-spacing"]) === "true",
    tabi: m["style:tab-stops"] ? Object.fromEntries(m["style:tab-stops"].split(" ").map((t) => [dolzina(t.split(":")[0]) ?? Infinity, /:(?:|left)$/.test(t) ? 1 : 2])) : undefined,
  });

  /**
   * Slogi iz styles.xml in content.xml: kljuc je del + druzina + ime (samodejni) ali druzina + ime (imenovani, office:styles); starsi so samo
   * imenovani slogi. Seznami in poglavja (oblika stevilk po ravneh) in glavne strani z ozadjem in merami.
   */
  function slogiOdt(slogXml: string, vsebina: string, rok = Infinity): SlogiOdt {
    const slogi = new Map<string, SlogOdt>();
    const privzeti = new Map<string, SlogOdt>();
    const seznami = new Map<string, Map<number, NivoOdt>>();
    const poglavja = new Map<number, NivoOdt>();
    const strani = new Map<string, StranOdt>();
    const prikazna = new Map<string, string>(); // prikazno ime strani -> ime
    const prikazni: Array<[string, SlogOdt]> = []; // imenovani slogi po prikaznem imenu
    type Postavitev = { ozadje?: Barva; mere: Stran; stolpci?: StolpciOdt; dvom?: boolean; glava: Obmocje; noga: Obmocje };
    const postavitve = new Map<string, Postavitev>();
    const stranskiSlogi: Array<[string, string, string | undefined]> = []; // glavna stran, postavitev, slog risbe
    let neznano = false;
    /** Barva podlage: draw:fill (ce je) odloca pred fo:background-color; slika ali preliv je neznan, prosojno polnilo delno pokaze, kar je pod njim. */
    const podlagaIz = (o: Oznaka): Barva | undefined => {
      const fill = atribut(o.notr, "draw:fill");
      const kritje = Number.parseFloat(atribut(o.notr, "draw:opacity") ?? "100");
      if (fill === "none" || kritje === 0) return "brez";
      const [podlaga, polnilo] = ["fo:background-color", "draw:fill-color"].map((ime) => barva(atribut(o.notr, ime)));
      const b = fill === "solid" ? (polnilo ?? "?") : fill !== undefined || (podlaga && polnilo && polnilo !== podlaga) ? "?" : podlaga;
      return b === undefined || b === "brez" || kritje === 100 ? b : "?";
    };
    for (const [xml, del] of [[slogXml, "slogi"], [vsebina, "vsebina"]] as const) {
      if (!xml) continue;
      let tren: SlogOdt | null = null;
      let druzina = "";
      let nivoji: Map<number, NivoOdt> | null = null;
      let nivo: NivoOdt | undefined;
      let postavitev: Postavitev | undefined;
      let stran: StranOdt | undefined;
      let stolpci: StolpciOdt | undefined;
      const pisave = new Map<string, string>(); // style:font-face: ime v dokumentu -> prava pisava
      const neznan = presojevalec();
      const novNivo = (o: Oznaka, a: (ime: string) => string | undefined): NivoOdt => {
        const oblika = a("style:num-format") ?? "1";
        const usklajene = a("style:num-letter-sync") === "true";
        return {
          oblika: (usklajene ? OBLIKE.get(oblika)?.replace("Alpha", "Letter") : OBLIKE.get(oblika)) ?? "?",
          alineja: o.ime.endsWith("bullet") || o.ime.endsWith("image"),
          pred: a("style:num-prefix") ?? "",
          za: a("style:num-suffix") ?? "",
          prikaz: Number(a("text:display-levels")) || 1,
          zacetek: Number(a("text:start-value") ?? 1),
          zapis: a("loext:num-list-format"),
          slog: a("text:style-name"),
          zamik: {},
        };
      };
      const odpri = (o: Oznaka, sklad: readonly string[]) => {
        const [stars, dedek] = [sklad[sklad.length - 1], sklad[sklad.length - 2]];
        const kje = sklad.includes("office:styles") ? "" : del;
        const a = (ime: string) => atribut(o.notr, ime);
        if (o.ime === "style:style" || o.ime === "style:default-style") {
          druzina = a("style:family") ?? "";
          tren = { stars: a("style:parent-style-name"), videz: {}, stran: a("style:master-page-name") || undefined, poglavje: Number(a("style:default-outline-level")) || undefined, mere: {}, zamik: {} };
          if (o.ime === "style:style") {
            const kljuc = `${kje}|${druzina}|${a("style:name")}`;
            tren.prej = slogi.get(kljuc);
            slogi.set(kljuc, tren);
            if (!kje && a("style:display-name") !== undefined) prikazni.push([`|${druzina}|${a("style:display-name")}`, tren]);
          } else privzeti.set(druzina, tren);
        } else if ((stars === "style:style" || stars === "style:default-style") && tren) lastnosti(tren, druzina, o, pisave);
        // tabulatorji se dedujejo v celoti: slog s svojimi preglasi vse podedovane
        else if (o.ime === "style:tab-stops" && dedek === "style:style" && tren) tren.mere = { ...tren.mere, "style:tab-stops": "" };
        else if (o.ime === "style:tab-stop" && tren) tren.mere = { ...tren.mere, "style:tab-stops": `${tren.mere["style:tab-stops"] ?? ""} ${(a("style:position") ?? "").replace(/\s/g, "")}:${a("style:type") ?? ""}`.trim() };
        // slika ozadja: <style:background-image/> brez naslova pomeni »brez slike«
        else if (o.ime === "style:background-image" && a("xlink:href") !== undefined) {
          if (dedek === "style:style" && tren) tren.ozadje = "?";
          else if (stars === "style:page-layout-properties" && postavitev) postavitev.ozadje = "?";
          else if (stars === "style:header-footer-properties" && postavitev) postavitev[dedek === "style:header-style" ? "glava" : "noga"].barva = "?";
        } else if (o.ime === "style:columns") {
          stolpci = { stevilo: Number(a("fo:column-count")) || 1, razmik: dolzina(a("fo:column-gap")) ?? 0, delezi: [] };
          if (stars === "style:page-layout-properties" && postavitev) postavitev.stolpci = stolpci;
          else if (dedek === "style:style" && tren) tren.stolpci = stolpci;
        } else if (o.ime === "style:column") stolpci?.delezi.push([Number.parseFloat(a("style:rel-width") ?? "") || 0, (dolzina(a("fo:start-indent")) ?? 0) + (dolzina(a("fo:end-indent")) ?? 0)]);
        else if (o.ime === "text:list-style") seznami.set(`${kje}|${a("style:name")}`, (nivoji = new Map()));
        else if (o.ime === "text:outline-style") nivoji = poglavja;
        else if (/^text:(?:list-level-style-(?:number|bullet|image)|outline-level-style)$/.test(o.ime) && nivoji && (stars === "text:list-style" || stars === "text:outline-style")) nivoji.set(Number(a("text:level")), (nivo = novNivo(o, a)));
        else if (o.ime === "style:list-level-properties" && nivo) {
          const [pred, sirina] = [dolzina(a("text:space-before")) ?? 0, dolzina(a("text:min-label-width")) ?? 0];
          (nivo.zamik = { levo: pred + sirina, prva: -sirina }), (nivo.star = true);
        } else if (o.ime === "style:list-level-label-alignment" && nivo) (nivo.zamik = { levo: dolzina(a("fo:margin-left")), prva: dolzina(a("fo:text-indent")) }), (nivo.star = false);
        else if (o.ime === "style:font-face") {
          // predloge LibreOffice isto ime zapisejo veckrat (drugi narekovaji, drug opis): prevlada pisava simbolov
          const [ime, prava] = [a("style:name") ?? "", (a("svg:font-family") ?? "").replace(/['"]/g, "").toLowerCase()];
          if (!vid.jeSimbolna(pisave.get(ime) ?? "")) pisave.set(ime, prava);
        }
        else if (o.ime === "style:page-layout") postavitve.set(a("style:name") ?? "", (postavitev = { mere: { sirina: 595, visina: 842, levo: 57, desno: 57, zgoraj: 57, spodaj: 57 }, glava: {}, noga: {} }));
        else if (o.ime === "style:page-layout-properties" && postavitev) {
          postavitev.ozadje = podlagaIz(o);
          const [m, rob] = [postavitev.mere, mereIz(o)];
          postavitev.dvom ||= neveljavna(rob);
          (m.sirina = dolzina(a("fo:page-width")) ?? m.sirina), (m.visina = dolzina(a("fo:page-height")) ?? m.visina);
          for (const [k, r] of [["levo", "left"], ["desno", "right"], ["zgoraj", "top"], ["spodaj", "bottom"]] as const) m[k] = (dolzina(rob[`fo:margin-${r}`]) ?? m[k]) + (dolzina(rob[`fo:padding-${r}`]) ?? 0);
        } else if (o.ime === "style:header-footer-properties" && postavitev) {
          const rob = mereIz(o);
          postavitev.dvom ||= neveljavna(rob);
          const vsota = (...imena: string[]) => imena.reduce((v, ime) => v + (dolzina(rob[ime]) ?? 0), 0);
          const visina = dolzina(a("svg:height"));
          postavitev[stars === "style:header-style" ? "glava" : "noga"] = {
            barva: podlagaIz(o),
            visina: visina && visina - vsota("fo:padding-top", "fo:padding-bottom"),
            najmanj: dolzina(a("fo:min-height")),
            levo: vsota("fo:margin-left", "fo:padding-left"),
            desno: vsota("fo:margin-right", "fo:padding-right"),
          };
        }
        else if (o.ime === "style:master-page") {
          const ime = a("style:name") ?? "";
          prikazna.set(a("style:display-name") ?? ime, ime);
          strani.set(ime, (stran = { naslednja: a("style:next-style-name"), ozadje: ["ffffff"], mere: { sirina: 595, visina: 842, levo: 57, desno: 57, zgoraj: 57, spodaj: 57 }, glava: {}, noga: {} }));
          stranskiSlogi.push([ime, a("style:page-layout-name") ?? "", a("draw:style-name")]);
        } else if (stars === "style:master-page" && stran && a("style:display") !== "false") {
          const m = /^style:(header|footer)(-first)?$/.exec(o.ime);
          if (m) stran[m[1] === "header" ? "glava" : "noga"][m[2] ? "prva" : "je"] = true;
        }
      };
      /** Neznana lastnost: dvom dobi besedilo, ki slog uporablja, sicer cel dokument. */
      const oznaciNeznano = (o: Oznaka, sklad: readonly string[]) => {
        const v = (ime: string) => o.ime === ime || sklad.includes(ime);
        if (tren && (v("style:style") || v("style:default-style"))) druzina === "text" || druzina === "paragraph" ? (tren.videz.dvom = true) : (tren.dvom = true);
        else if (nivo && (v("text:list-style") || v("text:outline-style"))) nivo.dvom = true;
        else if (postavitev && v("style:page-layout")) postavitev.dvom = true;
        else if (stran && v("style:master-page")) stran.dvom = true;
        else neznano = true;
      };
      const preberi = () =>
        prehodiXml(
          xml,
          rok,
          (o, sklad) => {
            if (o.zapira) {
              if (o.ime === "text:list-style" || o.ime === "text:outline-style") nivoji = null;
              return;
            }
            if (o.ime === "office:body") throw DOVOLJ;
            if (sklad.some((ime) => /^style:(?:header|footer)(?:-left|-first)?$/.test(ime))) return; // vsebina glav in nog
            const novo = neznan(o, sklad);
            odpri(o, sklad);
            if (novo) oznaciNeznano(o, sklad);
          },
          () => undefined,
        );
      try {
        preberi();
      } catch (e) {
        if (e !== DOVOLJ) throw e; // slogi so pred telesom; telo bere (in preveri) besediloOdt
      }
    }
    function lastnosti(s: SlogOdt, druzina: string, o: Oznaka, pisave: ReadonlyMap<string, string>): void {
      const a = (ime: string) => atribut(o.notr, ime);
      if (o.ime === "style:text-properties") {
        const v = s.videz;
        const prikaz = a("text:display");
        if (prikaz !== undefined) prikaz === "condition" ? (v.dvom = true) : (v.skrit = prikaz === "none" || prikaz === "false");
        // Samodejna barva se prilagodi ozadju in preglasi fo:color istega elementa. Vsaka barva doloci tudi kritje (0 % = polna barva);
        // kritje brez svoje barve ali ob samodejni LibreOffice prikaze z belo.
        const kritje = Number.parseFloat(a("loext:opacity") ?? "0") / 100;
        const samodejna = a("style:use-window-font-color") === "true";
        if (samodejna || a("fo:color") !== undefined) (v.barva = samodejna ? "auto" : (hex(a("fo:color")) ?? "?")), (v.kritje = 1);
        if (kritje && (samodejna || v.barva === undefined)) v.barva = "?";
        else if (kritje > 0 && kritje <= 1) v.kritje = kritje;
        const velikost = a("fo:font-size");
        if (/^[\d.]+%$/.test(velikost ?? "")) v.rel = Number.parseFloat(velikost!) / 100;
        else if (velikost !== undefined && (v.pt = dolzina(velikost)) === undefined) v.dvom = true;
        // odstotek velikosti drugih pisav je od velikosti starsa, ki je tu ni: majhen je neznan
        for (const [k, ime] of [["ptA", "style:font-size-asian"], ["ptC", "style:font-size-complex"]] as const) {
          const w = a(ime);
          if (/^[\d.]+%$/.test(w ?? "")) v.dvom ||= Number.parseFloat(w!) < 50 || undefined;
          else if (w !== undefined && (v[k] = dolzina(w)) === undefined) v.dvom = true;
        }
        const lega = /^\s*(super|sub|-?[\d.]+%)(?:\s+([\d.]+)%)?/.exec(a("style:text-position") ?? "");
        if (lega) (v.lega = lega[1] === "super" ? 1 : lega[1] === "sub" ? -1 : Math.sign(Number.parseFloat(lega[1]!))), (v.visina = Number(lega[2] ?? 100));
        const sirina = Number.parseFloat(a("style:text-scale") ?? "");
        if (sirina > 0 && sirina <= 200) v.sirina = sirina;
        else if (a("style:text-scale") !== undefined) v.dvom = true;
        const razmik = dolzina(a("fo:letter-spacing"));
        if (razmik !== undefined) v.razmik = razmik;
        const senca = barva(a("fo:background-color"));
        if (senca !== undefined) v.senca = senca;
        const okras = [a("fo:text-shadow"), a("style:font-relief"), a("style:text-outline")];
        if (okras.some((w) => w !== undefined)) v.okras = okras.some((w) => w !== undefined && w !== "none" && w !== "false");
        const pisava = a("style:font-name") ?? a("fo:font-family");
        if (pisava !== undefined) v.pisava = (pisave.get(pisava) || pisava).replace(/['"]/g, "").toLowerCase();
      } else if (druzina === "graphic" && /:graphic-properties$/.test(o.ime)) {
        s.polnilo = a("draw:fill");
        s.barvaPolnila = barva(a("draw:fill-color"));
        s.ozadje = barva(a("fo:background-color"));
        s.mere = mereIz(o);
        s.dvom ||= neveljavna(s.mere);
        const kritje = Math.min(Number.parseFloat(a("draw:opacity") ?? "100"), 100 - (Number.parseFloat(a("style:background-transparency") ?? "0") || 0));
        if (kritje < 100) s.kritje = kritje;
      } else if (/^(?:style|loext):(?:paragraph|graphic|table-cell|table-row|table-column|table|section|drawing-page)-properties$/.test(o.ime)) {
        // polnilo odstavka (preliv, slika) je v loext:graphic-properties, fo:background-color je takrat »transparent«
        const b = podlagaIz(o);
        if (b !== undefined) s.ozadje = s.ozadje === undefined || s.ozadje === b ? b : "?";
        if (o.ime !== "loext:graphic-properties") {
          const m = mereIz(o);
          s.mere = { ...m, ...s.mere }; // lastnosti odstavka za lastnostmi lika ali celice teh ne zamenjajo
          if (neveljavna(m)) druzina === "paragraph" ? (s.videz.dvom = true) : (s.dvom = true);
        }
        // natancna visina vrstice; najmanjsa (style:line-height-at-least) crk ne odreze
        if (o.ime === "style:paragraph-properties" && s.mere["fo:line-height"] !== undefined) {
          const v = dolzina(s.mere["fo:line-height"]);
          s.videz.vrstica = v === undefined ? 0 : Math.max(0.1, v);
        }
      }
    }

    const PRAZEN: SlogOdt = { videz: {}, mere: {}, zamik: {} };
    const razreseni: Record<DelOdt, Map<string, Map<string | undefined, SlogOdt>>> = { slogi: new Map(), vsebina: new Map(), "": new Map() };
    const najdi = (del: DelOdt, druzina: string, ime: string) => slogi.get(`${del}|${druzina}|${ime}`) ?? slogi.get(`|${druzina}|${ime}`);
    /** Mere starsa pod svojimi; odstotek roba velja od starsevega. */
    const mereCez = (svoje: SlogOdt["mere"], stars: SlogOdt["mere"]): SlogOdt["mere"] => {
      const m = { ...stars, ...svoje };
      for (const k of Object.keys(svoje)) if (k.startsWith("fo:margin") && svoje[k]!.endsWith("%") && stars[k] !== undefined) m[k] = `${((dolzina(stars[k]) ?? 0) * Number.parseFloat(svoje[k]!)) / 100}pt`;
      return m;
    };
    /** Isti slog, zapisan veckrat: LibreOffice ob gnezdeni tabeli ponovi enak zapis, dvom je drugacen. */
    const razlicen = ({ prej, ...y }: SlogOdt): boolean => prej !== undefined && (JSON.stringify({ ...prej, prej: undefined }) !== JSON.stringify(y) || razlicen(prej));
    /** Slog z verigo starsev in privzetim slogom druzine; odstavek brez (znanega) sloga ali starsa samodejnega sloga ima slog Standard. */
    const slog = (del: DelOdt, druzina: string, ime: string | undefined): SlogOdt => {
      const kes = razreseni[del].get(druzina) ?? new Map<string | undefined, SlogOdt>();
      if (!kes.size) razreseni[del].set(druzina, kes);
      const ze = kes.get(ime);
      if (ze) return ze;
      let s = ime === undefined ? undefined : najdi(del, druzina, ime);
      if (!s && druzina === "paragraph") s = najdi("", druzina, "Standard");
      const r: SlogOdt = { ...PRAZEN, videz: {} };
      const dodaj = (y: SlogOdt) => {
        const v = r.videz;
        // odstotek velikosti velja od velikosti starsa
        const pt = v.pt ?? (y.videz.pt !== undefined && v.rel !== undefined ? y.videz.pt * v.rel : y.videz.pt);
        const rel = v.pt !== undefined || pt !== undefined ? undefined : v.rel !== undefined && y.videz.rel !== undefined ? v.rel * y.videz.rel : (v.rel ?? y.videz.rel);
        const lastne = Object.fromEntries(Object.entries(v).filter(([, w]) => w !== undefined));
        r.videz = { ...y.videz, ...lastne };
        delete r.videz.rel;
        if (pt !== undefined) r.videz.pt = pt;
        else if (rel !== undefined) r.videz.rel = rel;
        if (r.ozadje === undefined) r.ozadje = y.ozadje;
        if (r.polnilo === undefined) (r.polnilo = y.polnilo), (r.kritje ??= y.kritje);
        r.barvaPolnila ??= y.barvaPolnila;
        r.stolpci ??= y.stolpci;
        r.stran ??= y.stran;
        r.poglavje ??= y.poglavje;
        r.dvom ||= y.dvom;
        r.mere = mereCez(r.mere, y.mere);
      };
      const videni = new Set<SlogOdt>();
      const skupni = (n: string | undefined) => (n === undefined ? undefined : slogi.get(`|${druzina}|${n}`));
      const samodejen = druzina === "paragraph" && s !== undefined && s !== skupni(ime);
      for (let y = s; y && !videni.has(y) && videni.size < 32; y = skupni(y.stars) ?? (samodejen && y === s ? skupni("Standard") : undefined)) {
        videni.add(y);
        dodaj(y);
        if (razlicen(y)) r.dvom = r.videz.dvom = true;
        // stars med samodejnimi slogi ni veljaven (LibreOffice ga prezre): ce kaj doloca, vidnosti ni mogoce preveriti
        const samodejni = y.stars !== undefined && !slogi.has(`|${druzina}|${y.stars}`) ? slogi.get(`${del}|${druzina}|${y.stars}`) : undefined;
        if (samodejni && (Object.keys(samodejni.videz).length || samodejni.ozadje !== undefined || samodejni.stars !== undefined)) r.videz.dvom = true;
      }
      const p = druzina === "paragraph" ? privzeti.get(druzina) : undefined;
      if (p) {
        // skritost in ozadje besedila v privzetem slogu LibreOffice prezre
        const { skrit, ...videz } = p.videz;
        const nejasno = (skrit && r.videz.skrit === undefined) || (r.videz.senca === undefined && (videz.senca ?? "brez") !== "brez");
        dodaj({ ...p, videz: nejasno ? { ...videz, dvom: true } : videz });
      }
      const q = druzina === "paragraph" ? undefined : privzeti.get(druzina);
      if (q) (r.mere = mereCez(r.mere, q.mere)), (r.dvom ||= q.dvom);
      r.zamik = zamikIz(r.mere);
      kes.set(ime, r);
      return r;
    };
    const jeOkvir = (del: DelOdt, ime: string | undefined): boolean => {
      const samodejen = slogi.get(`${del}|graphic|${ime}`);
      return !samodejen || samodejen.stars !== undefined;
    };
    /** Ob style:flow-with-text="true" v nadrejenem slogu LibreOffice polnilo lika stalne visine narise cez njegovo besedilo. */
    const cezBesedilo = (del: DelOdt, ime: string | undefined): boolean => {
      const s = slogi.get(`${del}|graphic|${ime}`);
      return jeOkvir(del, ime) && slog("", "graphic", s ? s.stars : ime).mere["style:flow-with-text"] === "true";
    };
    const polnilo = (del: DelOdt, ime: string | undefined, lik: boolean): readonly Barva[] => {
      const s = ime === undefined ? undefined : najdi(del, "graphic", ime);
      const r = s ? slog(del, "graphic", ime) : PRAZEN;
      const privzeta = privzeti.get("graphic")?.barvaPolnila ?? "729fcf";
      if (r.polnilo === "none" || r.kritje === 0 || (r.polnilo === undefined && r.ozadje === "brez")) return ["brez"];
      if (r.kritje !== undefined || (r.polnilo !== undefined && r.polnilo !== "solid")) return ["?"];
      if (r.polnilo === "solid") return [r.barvaPolnila ?? privzeta];
      // brez podatka o polnilu: okvir Writerja je prozoren, lik risbe ima privzeto barvo
      return [r.ozadje ?? (lik ? (r.barvaPolnila ?? privzeta) : "brez")];
    };
    // na slog in stran kaze ime ali prikazno ime; neobstojece strani LibreOffice prezre
    for (const [kljuc, s] of prikazni) if (!slogi.has(kljuc)) slogi.set(kljuc, s);
    const obstojeca = (ime: string | undefined) => (ime === undefined || strani.has(ime) ? ime : prikazna.get(ime));
    for (const s of [...slogi.values(), ...privzeti.values()]) s.stran = obstojeca(s.stran);
    for (const s of strani.values()) s.naslednja = obstojeca(s.naslednja);
    for (const [ime, postavitev, risba] of stranskiSlogi) {
      const p = postavitve.get(postavitev);
      const izRisbe = risba === undefined ? undefined : slog("slogi", "drawing-page", risba).ozadje;
      const barve = [p?.ozadje, izRisbe].filter((b): b is Barva => b !== undefined && b !== "brez");
      const stran = strani.get(ime)!;
      if (barve.length) stran.ozadje = [...new Set(barve)];
      if (!p) continue;
      stran.mere = { ...p.mere };
      stran.stolpci = p.stolpci;
      stran.dvom ||= p.dvom;
      for (const [k, rob] of [["glava", "zgoraj"], ["noga", "spodaj"]] as const) {
        stran[k] = { ...stran[k], ...p[k], barva: p[k].barva === "brez" ? undefined : p[k].barva };
        // glava in noga sta znotraj robov strani in besedilu telesa vzameta prostor
        if (stran[k].je) stran.mere[rob] += p[k].visina ?? p[k].najmanj ?? 0;
      }
    }
    // dokument se zacne s stranjo »Standard«; brez nje LibreOffice pokaze svojo prazno, drugi programi morda prvo
    let prvaStran = prikazna.get("Standard");
    if (prvaStran === undefined) {
      const [ime, prva] = [...strani][0] ?? ["Standard"];
      prvaStran = ime;
      if (prva && (prva.glava.je || prva.noga.je || prva.ozadje.some((b) => b !== "ffffff"))) prva.dvom = true;
    }
    return {
      slog,
      samodejni: (del, druzina, ime) => slogi.get(`${del}|${druzina}|${ime}`)?.videz ?? PRAZEN.videz,
      polnilo,
      jeOkvir,
      cezBesedilo,
      seznam: (del, ime, raven) => (ime === undefined ? undefined : (seznami.get(`${del}|${ime}`) ?? seznami.get(`|${ime}`))?.get(raven)),
      poglavje: (raven) => poglavja.get(raven),
      strani,
      prvaStran,
      neznano,
    };
  }
  return { slogiOdt };
}
export type JedroSlogovOdt = ReturnType<typeof jedroSlogovOdt>;
