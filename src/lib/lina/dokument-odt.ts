import type { DelOdt, JedroSlogovOdt, NivoOdt, SlogiOdt, SlogOdt, StolpciOdt, VidezOdt } from "./dokument-odt-slogi.ts";
import type { JedroPostavitve, Lik, Mera, Prostor, Rob, Stran, Zamik } from "./dokument-postavitev.ts";
import type { IzidPolja, JedroSveta, SledPolj } from "./dokument-svet.ts";
import type { Barva, JedroVidnosti, Videz, Vidnost } from "./dokument-vidnost.ts";
import type { Oznaka, Xml } from "./dokument-xml.ts";

/** Vrednost spremenljivke ali uporabniskega polja; brez vrednosti = ni znana. */
type VrednostPolja = { tip: string; vrednost?: string; besedilo?: string };
/**
 * uporabljene: glavne strani dokumenta (za glave in noge) in stevilo njihovih dokazanih strani (0 = le, ce ima dokument vec strani, kot jih
 * je dokazanih). glave: besedilo glav in nog; dvom = morda ni na nobeni strani. slika: v telesu je slika. polja: sklici in stevilke strani, ki
 * se presodijo na koncu. vrednosti: spremenljivke (s:ime) in uporabniska polja (u:ime). lastnost, ime: lastnosti in ime dokumenta.
 */
export type SledOdt = { skrito: boolean; pregled?: boolean; neprebrano?: boolean; slika?: boolean; uporabljene: Map<string, number>; glave: Array<{ besedilo: string; dvom: boolean }>; polja: SledPolj; vrednosti: Map<string, VrednostPolja>; lastnost?: (ime: string) => string | undefined; ime?: string };

/** Bralnik ODT; SAMOSTOJNA funkcija kot jedroXml. */
export function jedroOdt(x: Xml, vid: JedroVidnosti, svet: JedroSveta, post: JedroPostavitve, slogiPisarne: JedroSlogovOdt) {
  const { atribut, atributi, odkodirajXml, prehodiXml, zbiralnik } = x;
  const { presodi, zdruzi, poPisavi, izSimbolov, stevilkaSeznama } = vid;
  const { dolzina, strni } = svet;
  const { slogiOdt } = slogiPisarne;
  const { presojevalec } = svet.svet("odt");
  const mnozica = (s: string) => new Set(s.split(" "));
  const NAVPICNO = /^(?:tb-|bt-|tb$)/;
  /** Smer pisave celice ali okvirja; loext ima zapis, ki ga ODF ne pozna. */
  const smerPisave = (mere: SlogOdt["mere"]) => mere["loext:writing-mode"] ?? mere["style:writing-mode"] ?? "";
  const novaSledOdt = (): SledOdt => ({ skrito: false, uporabljene: new Map(), glave: [], polja: svet.novaSledPolj(), vrednosti: new Map() });

  // --- zaprti svet (pravilo 10) -------------------------------------------------------------------------------------------------------------

  const BLOK = mnozica(
    "office:text text:section text:list-item text:list-header text:numbered-paragraph table:table-cell draw:text-box draw:custom-shape draw:rect draw:ellipse draw:circle draw:line draw:polyline draw:polygon draw:regular-polygon draw:path " +
      "draw:connector draw:caption draw:measure text:note-body text:index-body text:index-title style:header style:footer style:header-left style:footer-left style:header-first style:footer-first",
  );
  const VRSTICNI = mnozica("text:p text:h text:span text:a text:ruby-base text:ruby-text loext:content-control");
  /** Imen elementov je malo, klicev pa za vsako oznako: izid se hrani po imenu. */
  const poImenu = <T>(f: (ime: string) => T) => {
    const kes = new Map<string, T>();
    return (ime: string): T => {
      let v = kes.get(ime);
      if (v === undefined) kes.set(ime, (v = f(ime)));
      return v;
    };
  };
  /** Polja z izpisanim izidom (datum, stran, sklic, spremenljivka ...) so nasteta v tabeli dovoljenega; besedilo v njih je vidno. */
  const jeVrsticni = poImenu((ime) => VRSTICNI.has(ime) || svet.jePolje(ime));
  /** Kazala in njihovi naslovi so odseki. */
  const ODSEK = /^text:(?:section|table-of-content|illustration-index|table-index|object-index|user-index|alphabetical-index|bibliography|index-title)$/;
  const LIK = /^draw:(?:custom-shape|rect|ellipse|circle|line|polyline|polygon|regular-polygon|path|connector|caption|measure)$/;
  const OSTALI_NOSILCI = mnozica(
    "text:ruby text:note text:table-of-content text:illustration-index text:table-index text:object-index text:user-index text:alphabetical-index text:bibliography table:table-header-rows table:table-rows table:table-row-group table:table-columns table:table-header-columns table:table-column-group draw:frame draw:g draw:a",
  );
  const STARSI = new Map([
    ["table:table-row", mnozica("table:table table:table-rows table:table-header-rows table:table-row-group")],
    ["table:table-cell", mnozica("table:table-row")],
    ["text:list-item", mnozica("text:list")],
    ["text:list-header", mnozica("text:list")],
    ["draw:text-box", mnozica("draw:frame")],
    ["text:note-body", mnozica("text:note")],
    ["text:ruby-base", mnozica("text:ruby")],
    ["text:ruby-text", mnozica("text:ruby")],
  ]);
  const vrstaNosilca = poImenu((ime) => (/^(?:text:(?:p|h|list|section|index-body|index-title|numbered-paragraph)|table:table)$/.test(ime) ? "blok" : jeVrsticni(ime) ? "vrsticni" : OSTALI_NOSILCI.has(ime) || LIK.test(ime) || BLOK.has(ime) ? "drug" : ""));
  const jeNosilec = (ime: string, stars: string) => {
    const [starsi, vrsta] = [STARSI.get(ime), vrstaNosilca(ime)];
    return starsi ? starsi.has(stars) : vrsta === "blok" ? !jeVrsticni(stars) : vrsta === "vrsticni" ? jeVrsticni(stars) : vrsta !== "";
  };
  /** Alternativno besedilo slik in tabel ni vsebina dokumenta (ima ga vsak dopis z logotipom): ne prebere se in nima oznake; v DOCX je v atributih. */
  const OPIS = mnozica("svg:title svg:desc table:title table:desc");
  /** Znana nevidna vsebina: celice pod zdruzeno celico, skrita polja (skrito); drugo, npr. komentarji in sledene spremembe, je neprebrano. */
  const NEVIDNO = mnozica("table:covered-table-cell text:hidden-paragraph text:hidden-text");
  const DRUGJE = mnozica("draw:object draw:object-ole draw:control draw:applet draw:plugin draw:floating-frame");
  /** Besedilo teh elementov ni besedilo dokumenta (sklic opombe, predloga kazala, slika v base64, avtor komentarja): brez oznake. */
  const brezBesedila = (stars: string) => /^(?:dc|meta|config):|^(?:text:(?:note-citation|number|index-title-template|index-entry-span)|office:binary-data)$/.test(stars);

  // --- besedilo ------------------------------------------------------------------------------------------------------------------------------

  /** vLiku: videz brez imenovanih slogov, ki jih LibreOffice v liku risbe ne pozna */
  type Raven = { videz: Videz; vLiku?: Videz; izid?: Vidnost };
  /** zamiki: mozne lege odstavka (po ravni seznama ali samo po svojem slogu) */
  type Odstavek = { ozadje: readonly Barva[]; deli: string[]; dolzina: number; polja: string[]; stevilka: { besedilo: string; slog?: string }; videz: Videz; prvi?: Videz; skrito: boolean; prikrit?: Vidnost; zadnji: string; lega: number; mera: Mera; zamiki: Zamik[] };
  /**
   * Odstavek v drevesu seznama. steje = false: brez stevilke (glava seznama, drugi odstavek postavke). navidezen: raven brez svojega odstavka.
   * prazen: prvi v ravni in (se) brez ostevilcenega podseznama, zato ima eno manj. podPrej: zadnja stevilka podseznama pred tem odstavkom.
   */
  type Vozel = { n: number; slog?: string; steje: boolean; navidezen?: boolean; prazen?: boolean; podPrej?: number };
  /** pot: zadnji odstavek vsake ravni; koren: slog, po katerem se zacne vrhnja raven brez svojega odstavka */
  type Stevci = { pot: Vozel[]; slog?: string; koren?: string; zgodba: Zgodba };
  /** prvi: naslednji odstavek je prvi v postavki; podseznamov: v tej postavki; znova: prvi odstavek zacne steti znova. */
  type OdprtSeznam = { s: Stevci; slog?: string; prvi: boolean; zacetek?: number; negotov: boolean; podseznamov?: number; znova?: boolean };
  /** Telo, okvir, lik ali opomba: svoji odstavki, seznami in ozadje; znakovne lastnosti sidra se ne podedujejo, skritost pa. */
  type Zgodba = { vrsta: "telo" | "okvir" | "lik" | "opomba"; prostor: Prostor; tabele: Tabela[]; /** prostori odprtih celic */ celice: Prostor[]; deli: string[] | null; osnova: Videz; podlage: Array<readonly Barva[]>; ravni: Raven[]; odstavki: Odstavek[]; seznami: OdprtSeznam[]; poglavja: Stevci; skrita: Vidnost; /** najozji stolpec odseka, strani ali okvirja z vec stolpci, rob odseka in sirina med njegovima roboma */ stolpec?: number; odsek?: Zamik; polje?: number; /** prozoren lik, pod katerim je lahko drug lik ali slika */ negotova: boolean; /** podlaga pod likom; naPolnilu: besedilo je vidno samo na polnilu lika */ podLikom?: readonly Barva[]; naPolnilu?: boolean };

  /** stolpci: zapisana sirina v pt in delez; sirine: izracunane v pt; privzeti: slogi celic po stolpcih; mreza: stolpec trenutne celice; visina: najvisja celica vrstice. */
  type Tabela = { slog: SlogOdt; stolpci: Array<{ sirina?: number; delez?: number }>; sirine?: number[]; privzeti: Array<string | undefined>; mreza: number; vrstica?: SlogOdt; visina: number; /** prostori celic z navpicnim besedilom */ navpicne: Prostor[]; /** stevilo vrstic; zasedeni: do katere vrstice stolpec zaseda zdruzena celica */ vrst: number; zasedeni: number[] };
  /** Odprta celica ali vrstica; vrednost: celica z zapisano vrednostjo ali formulo, deli: njeno besedilo. */
  type Celica = { ponovljena: boolean; besedilo: boolean; vrednost?: Oznaka; deli: string[]; /** v njej LibreOffice besedila ne narise */ brezProstora?: boolean; vrh?: number; navpicno?: boolean };
  /** Odprto polje: besedilo od mesta »od« v odstavku caka na presojo, razen ce program pokaze shranjeno (vrsta »*«). izbire: spustni seznam. */
  type Polje = { o: Oznaka; vrsta: string; od: number; izbire: string[]; izbrana?: string };
  /** Odprt okvir ali lik; cez: kaj prekrije, ce je neprosojen; vsebin: prikaze se samo prva; visina: od tod naprej je besedilo odrezano. */
  type OdprtLik = { lik: Lik; /** sirina besedila, ce jo doloca delez strani; dvom velja za besedilo v liku */ sirina: number; dvom: boolean; slog?: string; skrit: Vidnost; vsebin: number; visina?: number; /** visina, ce je besedilo v okvirju navpicno */ navpicno?: number; /** oblika po meri, ki se ni povedala poti */ brezPoti: boolean; vrstici: boolean; /** besedilo ob strani lika ne tece, ampak pod njim */ potisne: boolean; neprosojen: boolean; cez: Lik["pokriva"] };

  /** Pogoj polja ali odseka: samo stevilo ali primerjava dveh stevil; drugo je odvisno od spremenljivk (undefined). */
  function pogojOdt(v: string | undefined, predpone: ReadonlySet<string>): boolean | undefined {
    const m = /^([\w-]+):=?\s*(-?[\d.]+|true|false)\s*(?:(==|=|EQ|!=|<>|NEQ|<=|LEQ|>=|GEQ|<|L|>|G)\s*(-?[\d.]+))?\s*$/i.exec(v ?? "");
    // brez predpone, vezane na prostor Writerja, LibreOffice pogoja ne izracuna
    if (!m || !predpone.has(m.splice(1, 1)[0]!)) return undefined;
    if (!m[2]) return /^true$/i.test(m[1]!) || Number(m[1]) !== 0 && !/^false$/i.test(m[1]!);
    const [a, b, op] = [Number(m[1]), Number(m[3]), m[2].toUpperCase()];
    if (op === "==" || op === "=" || op === "EQ") return a === b;
    if (op === "!=" || op === "<>" || op === "NEQ") return a !== b;
    return op === "<" || op === "L" ? a < b : op === ">" || op === "G" ? a > b : op === "<=" || op === "LEQ" ? a <= b : a >= b;
  }

  /**
   * ODT: besedilo telesa (glave = undefined) ali glav in nog teh glavnih strani. Lastnosti znaka se razresijo ob odprtju elementa (span nad
   * odstavkom), o besedilu odloca presodi(). tabele: vrstica tabele je ena vrstica izida (lastnikov dokument).
   */
  function besediloOdt(xml: string, rok = Infinity, znakov = Infinity, slogi: SlogiOdt = slogiOdt("", xml, rok), sled: SledOdt = novaSledOdt(), glave?: ReadonlyMap<string, number>, tabele = false): string {
    const del: DelOdt = glave ? "slogi" : "vsebina";
    const ven = zbiralnik(znakov);
    const novaZgodba = (vrsta: Zgodba["vrsta"], deli: string[] | null, spodaj: readonly Barva[], skrita: Vidnost): Zgodba => {
      const n = { vrsta, prostor: { y: 0 }, tabele: [], celice: [], deli, osnova: {}, podlage: [spodaj], ravni: [], odstavki: [], seznami: [], skrita, negotova: false } as unknown as Zgodba;
      n.poglavja = { pot: [], zgodba: n };
      return n;
    };
    let aktivno = 0; // globina telesa ali glave (+1)
    let glavna = "";
    /** odprta glava ali noga: morda je ni na nobeni strani; stalna visina njenega podrocja */
    let glava: { dvom: boolean; visina?: number } | null = null;
    let stran = slogi.prvaStran;
    let prviOdstavek = true;
    let zona = 0;
    let vrstaZone: "skrito" | "neprebrano" | "" = "";
    let celic = 0;
    const zgodbe: Zgodba[] = [novaZgodba("telo", null, ["ffffff"], "vidno")];
    let z = zgodbe[0]!;
    const poId = new Map<string, Stevci>();
    let zadnjiSeznam: Stevci | undefined;
    const slogiSeznamov = new Set<string | undefined>();
    const liki: OdprtLik[] = [];
    const odseki: Array<Pick<Zgodba, "skrita" | "stolpec" | "odsek" | "polje">> = [];
    const celice: Celica[] = [];
    const polja: Polje[] = [];
    const skupine: Oznaka[] = [];
    let [likNo, rob]: [number, Rob] = [0, post.novRob()];
    let visine: number[] = []; // visine besedila med izrecnimi prelomi strani
    const [zaznamki, stevecPolja] = [svet.zbirnikZaznamkov(sled.polja.cilji), svet.stevciPolj()];
    /** Zaznamek zbira besedilo svoje zgodbe in svojega polja (polje ga izpise sele ob koncu). */
    const raven = () => zgodbe.length * 1000 + polja.filter((p) => p.vrsta !== "*").length;
    let predpone: ReadonlySet<string> = new Set();
    const POGOJNA = mnozica("text:conditional-text text:hidden-text");
    const pogojnaBesedila: number[] = []; // globine polj s pogojem, katerih vsebina se bere
    let likov: number | undefined;
    const drugihLikov = () => {
      if (likov === undefined) {
        let n = 0;
        prehodiXml(xml, rok, (o) => void (!o.zapira && /^draw:(?:image|custom-shape|rect|ellipse|circle|polygon|path)$/.test(o.ime) && n++), () => undefined);
        likov = n;
      }
      return likov;
    };
    const prelom = () => (celic ? " " : "\n");
    const huje = (a: Vidnost, b: Vidnost): Vidnost => (a === "skrito" || b === "skrito" ? "skrito" : a === "dvom" || b === "dvom" ? "dvom" : "vidno");
    const izhod = (s: string) => {
      if (z.deli) z.deli.push(s);
      else ven.dodaj(s);
    };
    /** Mozna ozadja strani: trenutna glavna stran in njene naslednice (na katero stran pade odstavek, ni znano). */
    const ozadjeStrani = (ime: string): readonly Barva[] => {
      const barve = new Set<Barva>();
      const videne = new Set<string>();
      for (let i: string | undefined = ime; i !== undefined && !videne.has(i); i = slogi.strani.get(i)?.naslednja) {
        videne.add(i);
        for (const b of slogi.strani.get(i)?.ozadje ?? ["ffffff"]) barve.add(b);
      }
      return [...barve];
    };
    // Zadnji izid po slogu: odstavki istega sloga in deli besedila v njih dobijo isti predmet, zato tudi vidnosti ni treba znova presojati.
    const zadnjiCez = new Map<VidezOdt, { spodnji: Videz; izid: Videz }>();
    const cez = (zgornji: VidezOdt, spodnji: Videz): Videz => {
      const prej = zadnjiCez.get(zgornji);
      if (prej?.spodnji === spodnji) return prej.izid;
      const { rel, ...v } = zgornji;
      const izid: Videz = { ...spodnji, ...v };
      if (rel !== undefined && v.pt === undefined) izid.pt = (spodnji.pt ?? 12) * rel;
      zadnjiCez.set(zgornji, { spodnji, izid });
      return izid;
    };
    const vrh = (): Videz => z.ravni[z.ravni.length - 1]?.videz ?? z.osnova;
    const podlaga = () => z.podlage[z.podlage.length - 1]!;
    const naPodlago = (b: Barva | undefined) => z.podlage.push(b === undefined || b === "brez" ? podlaga() : [b]);

    // --- stevilke seznamov in poglavij ---
    /**
     * Nov odstavek na ravni r, kot ga v drevo seznama doda LibreOffice (SwNumberTreeNode). zac(slog, l) je zacetna vrednost ravni; raven brez
     * svojega odstavka se zacne po slogu odstavka nad njo (podseznam ima lahko drug slog), vrhnja po korenu seznama.
     */
    const dodajVozel = ({ pot, koren }: Stevci, r: number, zac: (slog: string | undefined, l: number) => number, slog: string | undefined, steje: boolean, znova = false, zacetek?: number, navidezen = false): void => {
      for (let l = 0; l < r; l++) if (!pot[l]) dodajVozel({ pot, koren, zgodba: z }, l, zac, l ? pot[l - 1]!.slog : koren, false, false, undefined, true);
      const [prej, pod, stars] = [pot[r], pot[r + 1], pot[r - 1]];
      // pod odstavkom brez stevilke se nadaljuje podseznam pred njim
      const nadaljuj = prej || znova || !stars || stars.steje ? undefined : stars.podPrej;
      const od = prej && !(znova && steje) ? prej.n : (nadaljuj ?? zac(slog, r) - 1);
      if (steje) for (let l = 0; l < r; l++) {
        const v = pot[l]!;
        if (v.prazen) (v.n++, (v.prazen = false));
        if (v.navidezen) v.steje = true;
      }
      pot.length = r;
      pot.push({ n: steje ? (zacetek ?? od + 1) : od, slog, steje, navidezen, prazen: !steje && !prej && nadaljuj === undefined, podPrej: prej && (pod ? pod.n : prej.steje ? undefined : prej.podPrej) });
    };
    const oznaka = (s: Stevci, r: number, nivo: (l: number) => NivoOdt | undefined, negotov: boolean): string => {
      const c = s.pot.map((v) => v.n);
      const v = nivo(r);
      if (!v) return (sled.neprebrano = true), "";
      if (v.alineja) return "•";
      let znano = true;
      const zapis = (l: number): string => {
        const u = nivo(l);
        if (l > r || !u) return (znano = false), "?";
        const t = u.alineja ? null : stevilkaSeznama(c[l]!, u.oblika);
        if (t === null) znano = false;
        return t ?? "?";
      };
      const sestavi = (pisi: (l: number) => string) => {
        const brez = (l: number) => nivo(l)?.oblika === "none";
        // raven brez stevilke pokaze samo predpono in pripono (tudi brez stevilk visjih ravni); visja raven brez stevilke odpade z locilom vred
        if (brez(r)) return v.zapis !== undefined ? v.zapis.replace(/%[^]*%/, "") : v.pred + v.za;
        if (v.zapis !== undefined) return v.zapis.replace(/%(\d+)%([^%]*)/g, (_: string, k: string, za: string) => (brez(Number(k) - 1) ? "" : pisi(Number(k) - 1) + za));
        const deli: string[] = [];
        for (let l = Math.max(0, r - v.prikaz + 1); l <= r; l++) deli.push(pisi(l));
        return v.pred + deli.filter(Boolean).join(".") + v.za;
      };
      const besedilo = sestavi(zapis);
      if ((znano && !negotov) || v.oblika === "none") return besedilo;
      sled.neprebrano = true;
      return negotov ? sestavi((l) => (nivo(l)?.oblika === "none" ? "" : "?")) : besedilo;
    };
    const nivoSeznama = (s: OdprtSeznam) => (l: number) => slogi.seznam(del, s.slog, l + 1);
    /** Stevilka prvega odstavka postavke ali naslova poglavja; steje tudi ob skritem odstavku (kot LibreOffice). */
    const ostevilci = (o: Oznaka, slog: SlogOdt): { besedilo: string; slog?: string } => {
      const s = z.seznami[z.seznami.length - 1];
      if (s) {
        const r = z.seznami.length - 1;
        const prvi = s.prvi;
        s.s.koren ??= s.slog;
        dodajVozel(s.s, r, (slog, l) => slogi.seznam(del, slog, l + 1)?.zacetek ?? 1, s.slog, prvi, s.znova, s.zacetek);
        s.prvi = s.znova = false;
        if (!prvi) return { besedilo: "" };
        // seznama v liku risbe in v opombi LibreOffice ne ostevilci kot v telesu
        const besedilo = oznaka(s.s, r, nivoSeznama(s), s.negotov || z.vrsta === "lik" || z.vrsta === "opomba");
        return { besedilo, slog: slogi.seznam(del, s.slog, r + 1)?.slog };
      }
      const raven = o.ime === "text:h" ? Number(atribut(o.notr, "text:outline-level") ?? 1) : slog.poglavje;
      if (!raven || !slogi.poglavje(raven) || atribut(o.notr, "text:is-list-header") === "true") return { besedilo: "" };
      const zacetek = atribut(o.notr, "text:start-value");
      const znova = atribut(o.notr, "text:restart-numbering") === "true";
      dodajVozel(z.poglavja, raven - 1, (_, l) => slogi.poglavje(l + 1)?.zacetek ?? 1, undefined, true, znova, znova && zacetek !== undefined ? Number(zacetek) : undefined);
      return { besedilo: oznaka(z.poglavja, raven - 1, (l) => slogi.poglavje(l + 1), z.vrsta === "lik"), slog: slogi.poglavje(raven)!.slog };
    };

    // --- lega na strani ---
    const PRIVZETA_STRAN: Stran = { sirina: 595, visina: 842, levo: 57, desno: 57, zgoraj: 57, spodaj: 57 };
    const mereStrani = (ime: string) => slogi.strani.get(ime)?.mere ?? PRIVZETA_STRAN;
    const novaStran = () => {
      sled.polja.prelomov++;
      visine.push(z.prostor.y);
      z.prostor.y = z.prostor.po = 0;
    };
    /**
     * Konec strani z isto glavno stranjo: lega besedila in likov; prva stran ima to glavno stran, naslednje njene naslednice. Stevilo strani je
     * dokazano le z izrecnimi prelomi ali dovolj visokim besedilom.
     */
    const konecOdseka = () => {
      const [p, m] = [zgodbe[0]!.prostor, mereStrani(stran)];
      sled.polja.prelomov++;
      if ((rob.vrstice.length || rob.liki.length) && (slogi.strani.get(stran)?.dvom || post.presodiStran(rob, m))) sled.pregled = true;
      let n = [...visine, p.y].reduce((v, y) => v + Math.floor((0.9 * y) / Math.max(1, m.visina - m.zgoraj - m.spodaj)), visine.length + 1);
      const videne = new Set<string>();
      for (let ime: string | undefined = stran; ime !== undefined && !videne.has(ime); n = Math.max(0, n - 1)) {
        videne.add(ime);
        const naslednja: string | undefined = slogi.strani.get(ime)?.naslednja;
        sled.uporabljene.set(ime, Math.max(sled.uporabljene.get(ime) ?? 0, naslednja === undefined || naslednja === ime ? n : Math.min(n, 1)));
        ime = naslednja;
      }
      (visine = []), (rob = post.novRob()), (p.y = p.po = 0);
    };
    let prelomZa = false;
    /** Odstavek ali tabela telesa: nova glavna stran ali prelom strani pred njim; v tabeli ju LibreOffice prezre. */
    const naStran = (slog: SlogOdt) => {
      if (z.tabele.length || z.skrita === "skrito") return;
      if (prviOdstavek || slog.stran !== undefined) {
        if (!prviOdstavek) konecOdseka();
        prviOdstavek = false;
        stran = slog.stran ?? stran;
        const m = mereStrani(stran);
        z.prostor.sirina = m.sirina - m.levo - m.desno;
        z.stolpec = stolpecOd(slogi.strani.get(stran)?.stolpci, z.prostor.sirina);
        // prozorne plasti nad stranjo kazejo isto ozadje (isti seznam barv)
        const [prej, zdaj] = [z.podlage[0], ozadjeStrani(stran)];
        z.podlage = z.podlage.map((p) => (p === prej ? zdaj : p));
      } else if (prelomZa || (slog.mere["fo:break-before"] === "page" && !slog.mere["fo:break-after"])) novaStran(); // prelom za odstavkom, tudi »auto«, preglasi prelom pred njim
      prelomZa = slog.mere["fo:break-after"] === "page";
    };
    /** Notranji prostor: celica ali zgodba. */
    const prostor = (): Prostor => z.celice[z.celice.length - 1] ?? z.prostor;
    const vsota = (y: readonly number[]) => y.reduce((a, b) => a + b, 0);
    /** Najozji od vec stolpcev; en sam ni omejitev. */
    const stolpecOd = (s: StolpciOdt | undefined, polje: number): number | undefined => {
      if (!s || s.stevilo < 2) return undefined;
      const vseh = vsota(s.delezi.map(([d]) => d));
      return vseh ? post.najozjiStolpec(polje, s.delezi.map(([d, r]) => [(d / vseh) * polje, r])) : (polje - (s.stevilo - 1) * s.razmik) / s.stevilo;
    };
    /** Sirina, od katere se meri tabela: zunanja celica ali zgodba. */
    const zunanja = (t: Tabela): number => z.celice[z.tabele.indexOf(t) - 1]?.sirina ?? z.polje ?? z.prostor.sirina ?? 480;
    /** Sirina tabele: brez izrecne poravnave ali sirine jo LibreOffice raztegne med robova prostora. */
    const sirinaTabele = (t: Tabela): { sirina: number; polna: boolean; delez: boolean } => {
      const { mere, zamik } = t.slog;
      const [w, delez] = [dolzina(mere["style:width"]), Number.parseFloat(mere["style:rel-width"] ?? "") / 100];
      const polna = (mere["table:align"] ?? "margins") === "margins" || (w === undefined && !(delez > 0));
      return { sirina: polna ? zunanja(t) - (zamik.levo ?? 0) - (zamik.desno ?? 0) : delez > 0 ? zunanja(t) * delez : w!, polna, delez: delez > 0 };
    };
    /**
     * Sirine stolpcev, kot jih izracuna LibreOffice: polna tabela ali tabela z delezem sirine deli po zapisanih delezih, sicer velja zapisana
     * sirina; vsota je sirina tabele. Stolpec brez sirine ima najmanjso (23 dvajsetin tocke).
     */
    const sirine = (t: Tabela): number[] => {
      if (t.sirine) return t.sirine;
      const { sirina, polna, delez } = sirinaTabele(t);
      const st = t.stolpci.map((y) => (y.delez !== undefined || y.sirina === undefined ? { delez: Math.max(23, y.delez ?? 0), w: 0 } : { delez: 0, w: Math.max(1.15, y.sirina) }));
      const [delezi, zapisane] = [st.flatMap((y) => (y.delez ? [y.delez] : [])), st.flatMap((y) => (y.w ? [y.w] : []))];
      const ostane = Math.max(1.15 * delezi.length, sirina - vsota(zapisane));
      const w = polna || delez ? st.map((y) => y.delez || (y.w * (delezi.length ? Math.min(...delezi) : 1)) / Math.min(...zapisane)) : st.map((y) => y.w || Math.max(1.15, (ostane * y.delez) / vsota(delezi)));
      return (t.sirine = w.map((y) => (y * sirina) / vsota(w)));
    };
    const zacetekCelice = (t: Tabela): number => {
      const [{ sirina, polna }, poravnava] = [sirinaTabele(t), t.slog.mere["table:align"]];
      return (polna || !/^(?:center|right)$/.test(poravnava!) ? (t.slog.zamik.levo ?? 0) : (zunanja(t) - sirina) / (poravnava === "center" ? 2 : 1)) + vsota(sirine(t).slice(0, t.mreza));
    };
    /** Notranja robova levo in desno. */
    const robova = (m: SlogOdt["mere"], a: string, b: string): number => (dolzina(m[`fo:padding-${a}`]) ?? 0) + (dolzina(m[`fo:padding-${b}`]) ?? 0);
    /** Mozni zamiki odstavka v seznamu: po ravni (stari nacin jo pristeje) ali samo po slogu, ki raven preglasi. */
    const zamikiOdstavka = (o: Oznaka, slog: SlogOdt): Zamik[] => {
      const s = z.seznami[z.seznami.length - 1];
      const poglavje = o.ime === "text:h" ? Number(atribut(o.notr, "text:outline-level") ?? 1) : slog.poglavje;
      const nivo = s ? slogi.seznam(del, s.slog, z.seznami.length) : poglavje ? slogi.poglavje(poglavje) : undefined;
      if (!nivo) return [slog.zamik];
      if (nivo.dvom) sled.pregled = true;
      const { levo, prva } = nivo.zamik;
      return [{ ...slog.zamik, levo: nivo.star ? (slog.zamik.levo ?? 0) + (levo ?? 0) : (levo ?? slog.zamik.levo), prva: prva ?? slog.zamik.prva }, slog.zamik];
    };
    /** Ali se odstavek zacne na strani (ali v celici oziroma okvirju); njegova visina se pristeje prostoru. */
    const postaviOdstavek = (o: Odstavek) => {
      const [t, p, m] = [z.tabele[0], prostor(), o.mera];
      const [y0, y1] = post.dodajOdstavek(p, m, o.zamiki[0]!, o.videz.vrstica, o.videz.pt);
      if (!m.pt) return; // brez vidnega besedila
      const notranja = z.tabele[z.tabele.length - 1];
      const [naStrani, x] = [!t && (z.vrsta === "telo" || z.vrsta === "opomba"), t && z.vrsta === "telo" ? vsota(z.tabele.map(zacetekCelice)) : undefined];
      // tabela v celici ali okvirju: celica zunaj tega prostora je odrezana; tabele v opombi LibreOffice ne pokaze
      if (notranja && (z.vrsta === "opomba" || ((z.tabele.length > 1 || z.vrsta !== "telo") && (zacetekCelice(notranja) < -12 || zacetekCelice(notranja) > zunanja(notranja) - 3)))) sled.pregled = true;
      for (const q of o.zamiki) {
        if (naStrani) post.naStran(rob, z.odsek ? { ...q, levo: (q.levo ?? 0) + (z.odsek.levo ?? 0), desno: (q.desno ?? 0) + (z.odsek.desno ?? 0) } : q, m);
        else if (post.cezRobProstora(p, q, m)) sled.pregled = true;
        if (naStrani && z.stolpec !== undefined && post.cezRobProstora({ sirina: z.stolpec }, q, m)) sled.pregled = true;
        if (x !== undefined) post.naStran(rob, { levo: Math.max(0, q.levo ?? 0) }, undefined, x + (z.odsek?.levo ?? 0));
        if (post.nenavaden(q, o.videz.vrstica, o.videz.pt) || (p.sirina ?? 480) - Math.max(0, q.levo ?? 0) - Math.max(0, q.desno ?? 0) < Math.min(10, (p.sirina ?? 480) - 1)) sled.pregled = true;
        // v vec stolpcih je vse cez rob stolpca odrezano ali pod sosednjim
        if (z.stolpec !== undefined && (z.stolpec < post.OZEK || (x ?? 0) + Math.max(0, q.levo ?? 0) > z.stolpec - 3)) sled.pregled = true;
      }
      if (t && celice[celice.length - 1]?.brezProstora) sled.pregled = true;
      if (z.vrsta !== "telo" || (t && x === undefined)) return;
      const [x0, vrh] = [(x ?? 0) + Math.max(0, o.zamiki[0]!.levo ?? 0), t ? vsota(z.celice.slice(0, -1).map((c) => c.y)) + z.prostor.y : 0];
      rob.vrstice.push({ stran: visine.length, y0: vrh + y0, y1: vrh + y1, x0, x1: x0 + m.sirina });
    };
    const slogGrafike = (o: Oznaka) => slogi.slog(del, "graphic", atribut(o.notr, "draw:style-name"));
    /** Okvir ali lik: lega in ovijanje iz sloga, velikost in odmik iz elementa. Lik v skupini ima sidro, izhodisce in ovijanje skupine. */
    const novLik = (o: Oznaka, okvir: boolean): OdprtLik => {
      const [slog, zunanji] = [slogGrafike(o), skupine[0]];
      const g = zunanji ? slogGrafike(zunanji) : slog;
      const a = (ime: string) => atribut((zunanji ?? o).notr, ime) ?? g.mere[ime];
      const m = (ime: string) => dolzina(atribut(o.notr, ime) ?? slog.mere[ime]) ?? 0;
      const [sidro, t] = [a("text:anchor-type"), z.vrsta === "telo" ? z.tabele[0] : undefined];
      const izhodisce = (od: string | undefined, os: "x" | "y"): Lik["xOd"] =>
        od === undefined ? (sidro === "page" ? "stran" : os === "x" ? "rob" : "odstavek") : /^page(?:-start-margin)?$/.test(od) ? "stran" : od === "page-end-margin" ? "daljniRob" : os === "x" || od === "page-content" ? "rob" : "odstavek";
      const odmik = (p: string | undefined, v: number): Lik["x"] => (zunanji || p === undefined || p.startsWith("from") ? v : /^(?:center|middle)$/.test(p) ? "sredina" : /^(?:right|bottom|outside)$/.test(p) ? "konec" : "zacetek");
      const [xOd, x] = [izhodisce(a("style:horizontal-rel"), "x"), odmik(a("style:horizontal-pos"), m("svg:x"))];
      const plast = a("style:run-through");
      const prikazan = [zunanji ?? o, o].every((y) => (atribut(y.notr, "draw:display") ?? "always") === "always");
      const cez: Lik["pokriva"] = sidro === "as-char" ? false : a("style:wrap") === "run-through" && (plast === undefined ? okvir : plast !== "background") ? true : "like";
      if (slog.dvom || g.dvom) sled.pregled = true;
      // delez sirine in visine velja v LibreOffice, zapisana mera v drugih programih: besedilo mora biti v obeh
      const delez = (ime: string) => (/%$/.test(atribut(o.notr, ime) ?? "") ? Number.parseFloat(atribut(o.notr, ime)!) / 100 : undefined);
      const [dw, dh, str] = [delez("style:rel-width"), delez("style:rel-height"), mereStrani(stran)];
      const manjsa = (mera: number, d: number | undefined, polje: number) => (d === undefined ? mera : Math.min(mera || Infinity, d * polje));
      // sidro »page« iz sloga brez zapisane strani na liku: LibreOffice lika za prvim odstavkom ne narise. Sidro »as-char« iz sloga, ki ga lik ne
      // ponovi, in risani lik v vrstici, ki visi pod crto: LibreOffice besedilo postavi mimo lika
      const [svoje, izSloga, navpicno] = [atribut((zunanji ?? o).notr, "text:anchor-type"), g.mere["text:anchor-type"], a("style:vertical-pos")];
      const tuje =
        (izSloga === "page" && (z.prostor.y > 0 || visine.length > 0) && !(svoje === izSloga && atribut((zunanji ?? o).notr, "text:anchor-page-number"))) ||
        (izSloga === "as-char" && svoje !== izSloga && !(okvir && !svoje)) ||
        (sidro === "as-char" && !okvir && (navpicno === "bottom" || (navpicno === "from-top" && (dolzina(a("svg:y")) ?? 0) >= 0)));
      const nicelna = ["svg:width", "svg:height"].some((ime) => (dolzina(atribut(o.notr, ime) ?? slog.mere[ime]) ?? 9) < 2);
      return {
        sirina: manjsa(m("svg:width"), dw, z.prostor.sirina ?? 480),
        dvom: nicelna || tuje || (dw ?? 0) > (okvir ? 1 : 0.99) || (dh ?? 0) > 1 || (!okvir && /^bt/.test(smerPisave(slog.mere))),
        lik: { x: t && xOd === "rob" && typeof x === "number" ? x + zacetekCelice(t) : x, xOd, y: odmik(a("style:vertical-pos"), m("svg:y")), yOd: izhodisce(a("style:vertical-rel"), "y"), sirina: m("svg:width"), visina: manjsa(m("svg:height"), dh, str.visina - str.zgoraj - str.spodaj), sidro: z.prostor.y, stran: visine.length, besedilo: false, pokriva: false, z: Number(atribut(o.notr, "draw:z-index") ?? ++likNo) },
        slog: atribut(o.notr, "draw:style-name"),
        skrit: prikazan ? "vidno" : "dvom",
        vsebin: 0,
        brezPoti: o.ime === "draw:custom-shape",
        vrstici: sidro === "as-char",
        potisne: sidro !== "as-char" && !zunanji && a("style:wrap") === "none",
        neprosojen: !slogi.polnilo(del, atribut(o.notr, "draw:style-name"), !okvir).includes("brez"),
        cez,
      };
    };
    const zapriLik = () => {
      const l = liki.pop();
      if (!l) return;
      const o = z.odstavki[z.odstavki.length - 1];
      if (l.vrstici && o) o.mera.visoko = Math.max(o.mera.visoko ?? 0, l.lik.visina);
      if (l.potisne && l.lik.yOd === "odstavek" && typeof l.lik.y === "number" && Math.abs(l.lik.y) < 12) post.dodajVisino(prostor(), l.lik.visina);
      if (l.neprosojen) l.lik.pokriva = l.cez;
      if (z.vrsta === "telo") (l.lik.besedilo || l.lik.pokriva) && rob.liki.push(l.lik);
      else if (l.lik.pokriva === true && l.lik.sirina > 12 && l.lik.visina > 4) sled.pregled = true; // lik cez besedilo v okvirju
    };

    // --- odstavki in besedilo ---
    const zacniOdstavek = (o: Oznaka) => {
      const slog = slogi.slog(del, "paragraph", atribut(o.notr, "text:style-name"));
      if (z.vrsta === "telo" && !glave) naStran(slog);
      // v liku risbe LibreOffice ozadja odstavka ne narise
      const ozadje = slog.ozadje !== undefined && slog.ozadje !== "brez" ? [slog.ozadje, ...(z.vrsta === "lik" ? podlaga() : [])] : podlaga();
      const videz = cez(slog.videz, z.osnova);
      const odst: Odstavek = { ozadje, deli: [], dolzina: 0, polja: [], stevilka: { besedilo: "" }, videz, skrito: false, zadnji: "", lega: 0, mera: { sirina: 0, pt: 0, prelomov: 0 }, zamiki: zamikiOdstavka(o, slog) };
      z.ravni.push({ videz, vLiku: z.vrsta === "lik" ? cez(slogi.samodejni(del, "paragraph", atribut(o.notr, "text:style-name")), z.osnova) : undefined });
      z.odstavki.push(odst);
      odst.stevilka = ostevilci(o, slog);
    };
    /** Stevilka pred odstavkom ima oblikovanje odstavka; LibreOffice ji da barvo besedila, ce ta velja za ves odstavek (razlicno = dvom). */
    const zapisStevilke = (o: Odstavek): string => {
      const besedilo = o.stevilka.besedilo.trim();
      if (!besedilo) return "";
      const slog = slogi.slog("", "text", o.stevilka.slog).videz;
      const vidnost = (v: Videz) => presodiOdt(v.skrit ? { ...v, skrit: false } : v, o.ozadje);
      const a = vidnost(cez(slog, o.videz));
      const b = o.prvi === undefined || o.prvi === o.videz ? a : vidnost(cez(slog, o.prvi));
      const stevilka = /[\p{L}\p{N}]/u.test(besedilo);
      if (a === "skrito" && b === "skrito") return stevilka && (sled.skrito = true), "";
      if (stevilka && zdruzi(a, b) === "dvom") sled.pregled = true;
      return `${besedilo} `;
    };
    /** Besedilo brez dolocene barve LibreOffice narise crno, Word pa samodejno (na temnem belo). */
    const zadnjaPresoja = new WeakMap<Videz, { ozadja: readonly Barva[]; izid: Vidnost }>();
    const presodiOdt = (v: Videz, ozadja: readonly Barva[], velikost: "pt" | "ptA" | "ptC" = "pt"): Vidnost => {
      const prej = velikost === "pt" ? zadnjaPresoja.get(v) : undefined;
      if (prej?.ozadja === ozadja) return prej.izid;
      const izid = v.barva !== undefined ? presodi([v], ozadja, velikost) : zdruzi(presodi([v], ozadja, velikost), presodi([{ barva: "000000" }, v], ozadja, velikost));
      if (velikost === "pt") zadnjaPresoja.set(v, { ozadja, izid });
      return izid;
    };
    const koncajOdstavek = () => {
      const o = z.odstavki.pop();
      z.ravni.pop();
      if (!o) return;
      const okolje = huje(z.skrita, o.prikrit ?? "vidno");
      const besedilo = o.deli.join("");
      if (okolje === "skrito") {
        if (besedilo.trim() || o.polja.length || o.skrito) sled.skrito = true;
        return;
      }
      if (okolje === "dvom" && (besedilo.trim() || o.polja.length)) sled.pregled = true;
      // odstavek s samim skritim besedilom se ne pokaze (tudi stevilka ne), prazen odstavek se
      if (besedilo || !o.skrito) postaviOdstavek(o), izhod(zapisStevilke(o) + besedilo + prelom());
      zaznamki.dodaj(" ", raven());
      for (const p of o.polja) izhod(celic ? `${p.replace(/\s*\n\s*/g, " ")} ` : `${p}\n`);
      const c = celice[celice.length - 1];
      if (c && besedilo.trim()) (c.besedilo = true), c.vrednost && c.deli.push(besedilo);
    };
    /** Vidnost trenutnega mesta za pisavo, ki ima svojo velikost (vzhodnoazijska, z desne na levo). */
    const vidnostTu = (velikost: "pt" | "ptA" | "ptC" = "pt"): Vidnost => {
      const r = z.ravni[z.ravni.length - 1];
      const o = z.odstavki[z.odstavki.length - 1];
      if (!r || !o) return "vidno";
      if (r.izid !== undefined && velikost === "pt") return r.izid;
      let v = presodiOdt(r.videz, o.ozadje, velikost);
      // skritosti (text:display) v liku risbe LibreOffice ne pozna in besedilo pokaze
      if (r.videz.skrit && z.vrsta === "lik") v = zdruzi("skrito", presodiOdt({ ...r.videz, skrit: false }, o.ozadje, velikost));
      if (r.vLiku) v = zdruzi(v, presodi([{ ...r.vLiku, skrit: r.videz.skrit }], o.ozadje, velikost));
      if (v === "skrito" && z.negotova && o.ozadje === z.podlage[0]) v = presodi([r.videz], ["?"], velikost);
      if (velikost === "pt") r.izid = v;
      if (v === "vidno" && z.podLikom && !z.naPolnilu && presodiOdt(r.videz, z.podLikom, velikost) !== "vidno") z.naPolnilu = true;
      return v;
    };
    const pisi = (s: string, v?: Vidnost) => {
      for (const [kos, pisava] of poPisavi(s)) pisiKos(kos, false, v ?? vidnostTu(pisava));
    };
    const pisiKos = (s: string, locilo: boolean, v: Vidnost) => {
      const o = z.odstavki[z.odstavki.length - 1];
      if (!o || !s) return;
      if (!locilo && s.trim()) o.prvi ??= vrh();
      if (v === "skrito") {
        if (s.trim()) o.skrito = sled.skrito = true;
        return;
      }
      if (!locilo) {
        const t = izSimbolov(s, vrh().pisava ?? "");
        s = t.besedilo;
        if (t.neprebrano) sled.neprebrano = true;
        if (v === "dvom" && s.trim() && z.skrita !== "skrito") sled.pregled = true;
        // dvignjena stevka ob stevki je potenca ali opomba, ne nadaljevanje stevila
        const { lega = 0 } = vrh();
        if (/^\d/.test(s) && /\d/.test(o.zadnji) && lega !== o.lega) s = `${lega > 0 ? "^" : lega < 0 ? "_" : " "}${s}`;
        if (s) o.lega = lega;
        post.dodajBesedilo(o.mera, s, vrh());
      } else if (/^[\t\n]$/.test(s)) post.dodajBesedilo(o.mera, s, {});
      if (!s) return;
      zaznamki.dodaj(s, raven());
      o.zadnji = s[s.length - 1]!;
      o.deli.push(s);
      // predolg odstavek ne caka konca: meja znakov velja sproti
      if ((o.dolzina += s.length) <= znakov || z.deli) return;
      if (huje(z.skrita, o.prikrit ?? "vidno") !== "skrito") izhod(zapisStevilke(o) + o.deli.join(""));
      (o.deli = []), (o.dolzina = 0), (o.skrito = true);
    };
    const odpriZgodbo = (vrsta: Zgodba["vrsta"], barve: readonly Barva[], skrita: Vidnost) => {
      const spodaj = z.odstavki[z.odstavki.length - 1]?.ozadje ?? podlaga();
      const nova = novaZgodba(vrsta, [], [...new Set(barve.flatMap((b) => (b === "brez" ? spodaj : [b])))], huje(huje(z.skrita, vrh().skrit ? "skrito" : "vidno"), skrita));
      if (vrsta === "lik" && !barve.includes("brez")) nova.podLikom = spodaj;
      nova.negotova = barve.includes("brez") && vrsta !== "opomba" && (skupine.length > 0 || drugihLikov() > (vrsta === "lik" ? 1 : 0));
      const { lik, sirina = 0, slog, navpicno } = liki[liki.length - 1] ?? {};
      const { mere, stolpci } = slogi.slog(del, "graphic", slog);
      nova.prostor.sirina = vrsta === "opomba" ? zgodbe[0]!.prostor.sirina : lik && sirina > 0 ? sirina - robova(mere, "left", "right") : undefined;
      if (navpicno !== undefined && vrsta === "okvir") nova.prostor.koraki = [];
      if (vrsta === "okvir") nova.stolpec = stolpecOd(stolpci, nova.prostor.sirina ?? 480);
      zgodbe.push(nova);
      z = nova;
    };
    const zapriZgodbo = () => {
      if (zgodbe.length < 2) return;
      const { vrsta, deli, prostor: p, naPolnilu } = zgodbe.pop()!;
      z = zgodbe[zgodbe.length - 1]!;
      const besedilo = deli!.join("").trim();
      if (!besedilo) return;
      const [o, l] = [z.odstavki[z.odstavki.length - 1], vrsta === "opomba" ? undefined : liki[liki.length - 1]];
      if (l) {
        l.lik.besedilo = true;
        l.lik.vsebina = Math.max(l.lik.vsebina ?? 0, p.vsebina ?? 0);
        // besedilo lika sega cez njegov rob na drugo podlago; po ena crka v vrstici ni vec besedilo
        const cez = vrsta === "lik" && l.neprosojen && l.lik.visina > 0 && !/^true$/.test(slogi.slog(del, "graphic", l.slog).mere["draw:auto-grow-height"] ?? "") && post.pretesno(p, l.lik.visina);
        const ozko = p.sirina !== undefined && p.sirina < 12 && (p.vsebina ?? 0) > 3 * (p.vrstica ?? 12);
        if (l.navpicno !== undefined && vrsta === "okvir" && post.navpicnoTesno(p, l.navpicno)) sled.pregled = true;
        if (l.dvom || cez || ozko || (l.brezPoti && naPolnilu) || (l.visina !== undefined && post.pretesno(p, l.visina)) || (vrsta === "okvir" && p.sirina !== undefined && p.sirina < 5)) sled.pregled = true;
      }
      if (vrsta === "opomba" && o) pisiKos(` [opomba: ${besedilo.replace(/\s*\n\s*/g, " ")}]`, true, "vidno");
      else if (o) o.polja.push(besedilo);
      else izhod(`${besedilo}${prelom()}`);
    };

    // --- polja ---
    const kljucPolja = (o: Oznaka) => `${o.ime.startsWith("text:user-field") ? "u" : "s"}:${atribut(o.notr, "text:name") ?? ""}`;
    /** Formula, ki je samo vrednost (»ooow:5«, »ooow:"Ana"«); drugih bralnik ne racuna. */
    const izFormule = (f: string): VrednostPolja => {
      const m = /^(?:[\w-]+:)?\s*(?:(-?[\d.]+)|"([^"]*)")\s*$/.exec(f);
      return m ? (m[1] !== undefined ? { tip: "float", vrednost: m[1] } : { tip: "string", vrednost: m[2] }) : { tip: "formula" };
    };
    /** Vrednost, zapisana ob polju, deklaraciji ali celici. */
    const vrednostIz = (o: Oznaka): VrednostPolja => {
      const a = (ime: string) => atribut(o.notr, `office:${ime}`);
      const tip = a("value-type") ?? "string";
      return { tip, vrednost: tip === "string" ? a("string-value") : /^(?:float|percentage|currency)$/.test(tip) ? a("value") : a(`${tip}-value`) };
    };
    /** Ali prikazano besedilo pove zapisano vrednost, v kateri koli obliki. */
    const ustreza = (s: string, { tip, vrednost, besedilo }: VrednostPolja): boolean => {
      if (besedilo !== undefined && strni(besedilo) === strni(s)) return true;
      if (vrednost === undefined) return false;
      return tip === "string" ? strni(vrednost) === strni(s) : tip === "date" || tip === "time" ? svet.jeDatum(s) && svet.enakDatum(s, vrednost) : tip !== "boolean" && svet.enakoStevilo(s, Number(vrednost));
    };
    const zacniPolje = (o: Oznaka) => {
      const a = (ime: string) => atribut(o.notr, `text:${ime}`);
      let vrsta = svet.vrstaPolja("odt", o.ime);
      if ((svet.stalno(o.ime) && a("fixed") === "true") || (/^text:(?:sequence|expression)$/.test(o.ime) && a("formula") === undefined)) vrsta = "*";
      else if (vrsta === "drugje") {
        const oblika = a("reference-format");
        if (oblika === "page" || /^text:(?:note|footnote|endnote)-ref$/.test(o.ime)) vrsta = "stran";
        else if (oblika === "direction") vrsta = "smer";
      }
      polja.push({ o, vrsta, od: z.odstavki[z.odstavki.length - 1]?.deli.length ?? 0, izbire: [] });
    };
    /** Ali program pokaze shranjeno besedilo s; vrednost: kar pokaze namesto njega, ce je znano. */
    const izidPolja = ({ o, vrsta, izbire, izbrana }: Polje, s: string): { izid: IzidPolja; vrednost?: string } => {
      const a = (ime: string) => atribut(o.notr, `text:${ime}`);
      const primerjaj = (v: VrednostPolja | undefined): { izid: IzidPolja; vrednost?: string } => ({ izid: v === undefined ? "skrito" : ustreza(s, v) ? "vidno" : "dvom", vrednost: v?.besedilo ?? v?.vrednost });
      const [formula, ime] = [a("formula"), a("name") ?? ""];
      if (o.ime === "text:drop-down") {
        const v = izbrana ?? izbire[0] ?? "";
        return { izid: strni(v) === strni(s) ? "vidno" : "skrito", vrednost: v };
      }
      if (/^text:(?:user-field-(?:get|input)|variable-get)$/.test(o.ime)) return primerjaj(sled.vrednosti.get(kljucPolja(o)));
      if (o.ime === "text:expression") return primerjaj(izFormule(formula!));
      if (o.ime === "text:variable-set") {
        const v = vrednostIz(o);
        const izid = formula !== undefined && v.tip !== "string" ? primerjaj(izFormule(formula)) : v.tip === "string" && v.vrednost !== undefined ? primerjaj(v) : { izid: "vidno" as const };
        // naslednje branje spremenljivke pokaze vrednost; prikazano besedilo velja, ce jo pove (ali vrednosti ni)
        sled.vrednosti.set(kljucPolja(o), { ...(formula !== undefined && v.tip !== "string" ? izFormule(formula) : v), ...(v.vrednost === undefined || ustreza(s, v) ? { besedilo: s } : {}) });
        return izid;
      }
      if (o.ime === "text:bibliography-mark") return { izid: strni(s).replace(/^\[|\]$/g, "") === (a("identifier") ?? "") ? "vidno" : "dvom", vrednost: `[${a("identifier") ?? ""}]` };
      if (o.ime === "text:user-defined") {
        const v = sled.lastnost?.(`user-defined:${ime}`);
        return { izid: v !== undefined && ["string", "float", "date"].some((tip) => ustreza(s, { tip, vrednost: v })) ? "vidno" : "dvom", vrednost: v };
      }
      const lastnost = /^(?:lastnost|datum) (.+)$/.exec(vrsta)?.[1];
      // zaporedna stevilka: »ime+1« ali izrecna; druge formule bralnik ne racuna (prazen obseg)
      const stevec = vrsta !== "stevec" ? undefined : stevecPolja(ime, (prej) => {
        if (/^(?:[\w-]+:)?(.+?)\s*\+\s*1$/.exec(formula!)?.[1] === ime) return [prej + 1, prej + 1];
        const n = Number(izFormule(formula!).vrednost ?? NaN);
        return Number.isNaN(n) ? [1, 0] : [n, n];
      });
      return {
        izid: svet.presodiPolje(vrsta, s, { lastnost: sled.lastnost, datoteka: sled.ime, datum: a("fixed") === "true" ? (a("date-value") ?? a("time-value")) : undefined, polja: sled.polja, stevec }),
        vrednost: lastnost === undefined ? undefined : sled.lastnost?.(lastnost),
      };
    };
    const koncajPolje = () => {
      const [p, o] = [polja.pop(), z.odstavki[z.odstavki.length - 1]];
      if (!p || !o || p.vrsta === "*") return;
      const s = o.deli.splice(p.od).join("");
      const { izid, vrednost } = izidPolja(p, s);
      const a = (ime: string) => atribut(p.o.notr, `text:${ime}`);
      let prikaz = s;
      if (!s.trim()) {
        // brez shranjenega izida program pokaze vrednost; izida, ki ga bralnik ne pozna, ni prebral
        if (vidnostTu() === "skrito") return void (sled.skrito ||= !!vrednost?.trim());
        prikaz = vrednost ?? s;
        if (vrednost === undefined && (izid === "dvom" || /^(?:samodejni datum|drugje|stevec)$/.test(p.vrsta))) sled.neprebrano = true;
      } else if (izid === "skrito") (sled.skrito = true), (prikaz = vrednost ?? "");
      else if (izid === "dvom") sled.pregled = true;
      else if (izid === "datum") prikaz = `${s.trimEnd()} [samodejni datum]${s.slice(s.trimEnd().length)}`;
      else if (izid === "drugje") {
        const vrsta = a("reference-format") === "text" ? ({ "text:bookmark-ref": "b", "text:reference-ref": "r" } as Record<string, string>)[p.o.ime] : a("reference-format") === "value" ? "q" : undefined;
        sled.polja.sklici.push({ besedilo: s, cilj: vrsta && `${vrsta}:${a("ref-name") ?? ""}` });
      }
      if (p.o.ime === "text:sequence" && a("ref-name") !== undefined) sled.polja.cilji.set(`q:${a("ref-name")}`, strni(prikaz));
      if (!prikaz) return;
      o.deli.push(prikaz);
      zaznamki.dodaj(prikaz, raven());
    };
    /** Celica z zapisano vrednostjo: LibreOffice besedilo naredi iz nje, formulo pa izracuna znova. true = besedilo ni preverjeno. */
    const neujemanjeCelice = (o: Oznaka, s: string): boolean => {
      if (atribut(o.notr, "table:formula") !== undefined) return true;
      const v = vrednostIz(o);
      return v.tip === "boolean" ? s.trim() !== "" : v.vrednost !== undefined && !ustreza(s, v);
    };

    // --- dogodki ---
    const zacniZono = (o: Oznaka, vrsta: typeof vrstaZone, globina: number) => {
      if (!o.prazna) (zona = globina + 1), (vrstaZone = vrsta);
    };
    /** Polja s pogojem in skrita polja: true = element je obdelan. */
    const pogojna = (o: Oznaka, globina: number): boolean => {
      const a = (ime: string) => atribut(o.notr, ime);
      if (o.ime === "text:hidden-paragraph") {
        const p = pogojOdt(a("text:condition"), predpone);
        const odst = z.odstavki[z.odstavki.length - 1];
        if (odst && p !== false) odst.prikrit = p === true ? "skrito" : "dvom";
        return zacniZono(o, "skrito", globina), true;
      }
      if (POGOJNA.has(o.ime)) {
        const p = pogojOdt(a("text:condition"), predpone);
        // LibreOffice pokaze vrednost iz atributa po izidu pogoja, shranjena vsebina polja je lahko zastarela
        const vrednost = a(o.ime === "text:hidden-text" ? "text:string-value" : p === undefined ? "" : `text:string-value-if-${p}`);
        if (o.ime === "text:hidden-text" && p === true) {
          if ((vrednost ?? "").trim()) sled.skrito = true;
          return zacniZono(o, "skrito", globina), true;
        }
        if (vrednost !== undefined) return pisi(vrednost, p === undefined ? huje(vidnostTu(), "dvom") : undefined), zacniZono(o, "", globina), true;
        if (o.prazna) return (sled.neprebrano = true);
        z.ravni.push({ videz: p === undefined ? { ...vrh(), dvom: true } : vrh() });
        return pogojnaBesedila.push(globina + 1), true;
      }
      if (svet.jePolje(o.ime) && a("text:display") === "none") {
        // spremenljivka se nastavi tudi brez prikaza
        if (o.ime === "text:variable-set") sled.vrednosti.set(kljucPolja(o), a("text:formula") !== undefined ? izFormule(a("text:formula")!) : vrednostIz(o));
        return zacniZono(o, "skrito", globina), true;
      }
      return false;
    };
    const stevila = (v: string | undefined) => (v?.match(/-?[\d.]+/g) ?? []).map(Number);
    /** Polnilo oblike pokrije obmocje besedila: polna oblika, katere pot ni brez polnila (F), brez ploskve ali samo v kotu lika. */
    const polnaGeometrija = (o: Oznaka): boolean => {
      const [pot, okno] = [atribut(o.notr, "draw:enhanced-path"), stevila(atribut(o.notr, "svg:viewBox"))];
      if (svet.oblika(atribut(o.notr, "draw:type") ?? "") !== "polna") return false;
      if (pot === undefined) return true;
      return !pot.includes("F") && /[LCTUABWVXYQG]/.test(pot) && (/[?$]/.test(pot) || Math.max(...stevila(pot)) >= 0.45 * Math.max(okno[2] ?? 0, okno[3] ?? 0));
    };
    /** Obmocje besedila je v liku in siroko vsaj desetino; izracunano iz enacb velja. */
    const obmocjeVLiku = (o: Oznaka): boolean => {
      const [obmocje, okno] = [atribut(o.notr, "draw:text-areas"), stevila(atribut(o.notr, "svg:viewBox"))];
      if (!obmocje || /[^-\d.\s]/.test(obmocje)) return true;
      const [[x0 = 0, y0 = 0, x1 = 0, y1 = 0], [ox = 0, oy = 0, w = 0, h = 0]] = [stevila(obmocje), okno];
      return !w || (x0 >= ox && y0 >= oy && x1 <= ox + w && y1 <= oy + h && x1 - x0 >= w / 10);
    };
    const samostojni = (o: Oznaka, stars: string) => {
      const zaznamek = /^text:(bookmark|reference-mark)(-start|-end)?$/.exec(o.ime);
      if (o.ime === "text:s") pisiKos(" ".repeat(Math.min(200, Math.max(1, Number(atribut(o.notr, "text:c") ?? 1) || 1))), true, vidnostTu());
      else if (o.ime === "text:tab") pisiKos("\t", true, vidnostTu());
      else if (o.ime === "text:line-break") {
        pisiKos(prelom(), true, vidnostTu());
        const odst = z.odstavki[z.odstavki.length - 1];
        if (odst) odst.mera.prelomov++;
      } else if (o.ime === "draw:enhanced-geometry" && z.vrsta === "lik") {
        liki[liki.length - 1]!.brezPoti = false;
        if ((svet.oblika(atribut(o.notr, "draw:type") ?? "non-primitive") === "neznana" || (z.naPolnilu && !polnaGeometrija(o)) || !obmocjeVLiku(o)) && z.deli!.some((d) => d.trim())) sled.pregled = true;
      } else if (zaznamek) {
        const ime = `${zaznamek[1]![0]}:${atribut(o.notr, "text:name") ?? ""}`;
        if (zaznamek[2] === "-start") zaznamki.zacni(ime, ime, raven());
        else if (zaznamek[2] === "-end") zaznamki.koncaj(ime);
        else sled.polja.cilji.set(ime, "");
      } else if (o.ime === "text:label") {
        const p = polja[polja.length - 1];
        p?.izbire.push(atribut(o.notr, "text:value") ?? "");
        if (p && atribut(o.notr, "text:current-selected") === "true") p.izbrana ??= atribut(o.notr, "text:value") ?? "";
      } else if (o.ime === "table:table-column") {
        const [t, { mere }] = [z.tabele[z.tabele.length - 1], uporabi("table-column", o)];
        const stolpec = { sirina: dolzina(mere["style:column-width"]), delez: /^\d+\*$/.test(mere["style:rel-column-width"] ?? "") ? Number.parseInt(mere["style:rel-column-width"]!) : undefined };
        if (t) t.sirine = undefined;
        for (let i = Math.min(1000 - (t?.stolpci.length ?? 0), ponovitev(o, "columns")); t && i > 0; i--) t.stolpci.push(stolpec), t.privzeti.push(atribut(o.notr, "table:default-cell-style-name"));
      } else if (DRUGJE.has(o.ime) || o.ime === "draw:image") {
        const l = liki[liki.length - 1];
        // slika ob predmetu je njegova nadomestna podoba
        if (stars === "draw:frame" && l) l.vsebin++, (l.neprosojen = true);
        sled.polja.prelomov++;
        if (o.ime !== "draw:image") sled.neprebrano = true;
        else if (!glave) sled.slika = true;
      }
    };
    /** Slog tabele, vrstice, celice ali odseka na mestu uporabe: neznana lastnost je dvom. */
    const uporabi = (druzina: string, o: Oznaka): SlogOdt => {
      const t = druzina === "table-cell" ? z.tabele[z.tabele.length - 1] : undefined;
      const s = slogi.slog(del, druzina, atribut(o.notr, druzina === "section" ? "text:style-name" : "table:style-name") ?? t?.privzeti[t.mreza]);
      if (s.dvom) sled.pregled = true;
      return s;
    };
    const ponovitev = (o: Oznaka, kaj: "columns" | "rows") => Math.max(1, Number(atribut(o.notr, `table:number-${kaj}-repeated`) ?? 1) || 1);
    const odpriSeznam = (o: Oznaka) => {
      const zunanji = z.seznami[z.seznami.length - 1];
      const slog = atribut(o.notr, "text:style-name") ?? zunanji?.slog;
      let s = zunanji?.s;
      let negotov = zunanji?.negotov ?? false;
      const nadaljuj = atribut(o.notr, "text:continue-numbering");
      let znova = false;
      if (s && zunanji) {
        // drugi podseznam iste postavke steje znova, prvi nadaljuje (seznam se lahko nadaljuje za odstavkom), razen ce atribut pove drugace
        zunanji.podseznamov = (zunanji.podseznamov ?? 0) + 1;
        znova = nadaljuj !== undefined ? nadaljuj !== "true" : zunanji.podseznamov > 1 || !!zunanji.znova;
        zunanji.prvi = zunanji.znova = false; // odstavek za podseznamom ni vec prvi v postavki
      } else {
        const id = atribut(o.notr, "text:continue-list");
        const prej = id !== undefined ? poId.get(id) : nadaljuj === "true" && zadnjiSeznam?.slog === slog ? zadnjiSeznam : undefined;
        // nadaljevanje seznama iz druge zgodbe (okvir vmes) ali neznanega seznama: stevilke niso zanesljive
        negotov = prej ? prej.zgodba !== z : id !== undefined;
        // koren je slog seznama samo pri prvem seznamu tega sloga, pri naslednjih slog prvega odstavka (LibreOffice)
        s = prej && !negotov ? prej : { pot: [], slog, koren: slogiSeznamov.has(slog) ? undefined : slog, zgodba: z };
        slogiSeznamov.add(slog);
        zadnjiSeznam = s;
      }
      for (const ime of ["xml:id", "text:id"]) {
        const id = atribut(o.notr, ime);
        if (id !== undefined) poId.set(id, s);
      }
      z.seznami.push({ s, slog, prvi: false, negotov, znova });
    };
    const odpri = (o: Oznaka) => {
      const a = (ime: string) => atribut(o.notr, ime);
      switch (o.ime) {
        case "text:p":
        case "text:h":
          zacniOdstavek(o);
          return o.prazna ? koncajOdstavek() : undefined;
        case "text:list":
          return o.prazna ? undefined : odpriSeznam(o);
        case "text:numbered-paragraph": {
          if (o.prazna) return;
          const id = `np:${a("text:list-id") ?? ""}`;
          const s = poId.get(id) ?? { pot: [], slog: a("text:style-name"), zgodba: z };
          poId.set(id, s);
          // raven je v atributu, ne v gnezdenju
          for (let l = 1; l < (Number(a("text:level")) || 1); l++) z.seznami.push({ s, slog: a("text:style-name"), prvi: false, negotov: false });
          z.seznami.push({ s, slog: a("text:style-name"), prvi: true, zacetek: a("text:start-value") === undefined ? undefined : Number(a("text:start-value")), negotov: s.zgodba !== z });
          return;
        }
        case "text:list-item":
        case "text:list-header": {
          const s = z.seznami[z.seznami.length - 1];
          if (s) (s.prvi = o.ime === "text:list-item"), (s.podseznamov = 0), (s.zacetek = a("text:start-value") === undefined ? undefined : Number(a("text:start-value")));
          return;
        }
        case "text:section": {
          if (o.prazna) return;
          const prikaz = a("text:display");
          const pogoj = pogojOdt(a("text:condition"), predpone);
          const skrita: Vidnost = prikaz === "none" ? "skrito" : prikaz !== "condition" ? "vidno" : a("text:condition") === undefined || pogoj === true ? "skrito" : pogoj === false ? "vidno" : "dvom";
          odseki.push({ skrita: z.skrita, stolpec: z.stolpec, odsek: z.odsek, polje: z.polje });
          z.skrita = huje(z.skrita, skrita);
          odpriOdsek(uporabi("section", o));
          return;
        }
        case "table:table": {
          if (o.prazna) return;
          const slog = uporabi("table", o);
          if (z.vrsta === "telo" && !glave) naStran(slog);
          z.tabele.push({ slog, stolpci: [], privzeti: [], mreza: 0, visina: 0, navpicne: [], zasedeni: [], vrst: 0 });
          return void naPodlago(slog.ozadje);
        }
        case "table:table-row": {
          if (o.prazna) return;
          const [t, vrstica] = [z.tabele[z.tabele.length - 1], uporabi("table-row", o)];
          if (t) (t.vrstica = vrstica), (t.mreza = 0), (t.visina = 0), (t.navpicne = []), t.vrst++;
          celice.push({ ponovljena: ponovitev(o, "rows") > 1, besedilo: false, deli: [] });
          return void naPodlago(vrstica.ozadje);
        }
        case "table:table-cell": {
          const t = z.tabele[z.tabele.length - 1];
          // celica brez pokritih celic za zdruzeno stoji za njo oziroma ob njej
          if (t) while ((t.zasedeni[t.mreza] ?? 0) >= t.vrst) t.mreza++;
          const slog = uporabi("table-cell", o);
          const smer = smerPisave(slog.mere);
          const [desno, dol] = ["columns", "rows"].map((kaj) => Number(a(`table:number-${kaj}-spanned`)) || 1) as [number, number];
          const sirina = (t ? vsota(sirine(t).slice(t.mreza, t.mreza + desno)) : 480) - robova(slog.mere, "left", "right");
          if (t && (desno > 1 || dol > 1)) for (let i = 0; i < Math.min(desno, 1000); i++) t.zasedeni[t.mreza + i] = t.vrst + dol - 1;
          // celice za zadnjim napovedanim stolpcem LibreOffice ne pokaze (prvo pokaze tudi brez stolpcev)
          const brezProstora = !!t && t.mreza > 0 && t.mreza >= t.stolpci.length ? true : !!t?.stolpci.length && sirina < 1;
          celice.push({ ponovljena: ponovitev(o, "columns") > 1, besedilo: false, vrednost: /office:|table:formula/.test(o.notr) ? o : undefined, deli: [], brezProstora, vrh: dolzina(slog.mere["fo:padding-top"]), navpicno: NAVPICNO.test(smer) });
          if (/^rl/.test(smer)) sled.pregled = true; // ob njej LibreOffice sosednjih celic ne pokaze
          z.celice.push({ y: 0, sirina: Math.max(0.01, sirina), koraki: NAVPICNO.test(smer) ? [] : undefined });
          if (tabele) celic++;
          naPodlago(slog.ozadje);
          if (o.prazna) for (let i = Math.min(100, ponovitev(o, "columns")); i > 0; i--) i === 1 ? zapri(o) : tabele && izhod(" | ");
          return;
        }
        case "draw:frame":
          return void (!o.prazna && liki.push(novLik(o, slogi.jeOkvir(del, a("draw:style-name")))));
        case "draw:text-box": {
          const f = liki[liki.length - 1];
          const vrsta = slogi.jeOkvir(del, f?.slog) ? "okvir" : "lik";
          if (o.prazna) return;
          // LibreOffice pokaze samo prvo vsebino okvirja, druge so nadomestne
          const drugi = !!f && f.vsebin++ > 0;
          // okvir stalne visine besedilo odreze, z najmanjso visino raste (do najvecje)
          if (f && vrsta === "okvir") {
            const { mere } = slogi.slog(del, "graphic", f.slog);
            const [notri, najmanj] = [f.lik.visina ? f.lik.visina - robova(mere, "top", "bottom") : undefined, dolzina(a("fo:min-height"))];
            f.visina = najmanj === undefined ? notri : dolzina(a("fo:max-height"));
            if (NAVPICNO.test(smerPisave(mere))) (f.visina = undefined), (f.navpicno = najmanj ?? notri ?? 0);
          } else if (f) f.visina = skrceno(f);
          // brez sirine je ozek kot crka (najmanjsa sirina velja samo okvirju pisarne, liku ne)
          if (f && !f.sirina && (vrsta === "lik" || a("fo:min-width") === undefined)) f.dvom = true;
          return odpriZgodbo(vrsta, slogi.polnilo(del, f?.slog, vrsta === "lik"), drugi ? "skrito" : (f?.skrit ?? "vidno"));
        }
        case "text:note-body":
          return o.prazna ? undefined : odpriZgodbo("opomba", zgodbe[0]!.podlage[0]!, "vidno");
      }
      if (ODSEK.test(o.ime)) {
        if (o.prazna) return;
        odseki.push({ skrita: z.skrita, stolpec: z.stolpec, odsek: z.odsek, polje: z.polje });
        return odpriOdsek(uporabi("section", o));
      }
      if (LIK.test(o.ime)) {
        const l = novLik(o, false);
        liki.push(l);
        if (o.prazna) return zapriLik();
        // z delezem visine ali kot okvir brez rasti LibreOffice besedilo odreze, sicer sega cez rob
        const { mere } = slogi.slog(del, "graphic", l.slog);
        const stalen = slogi.jeOkvir(del, l.slog) && mere["draw:auto-grow-height"] === "false" && l.lik.visina > 0 ? l.lik.visina - robova(mere, "top", "bottom") : undefined;
        l.visina = skrceno(l) ?? (/%$/.test(a("style:rel-height") ?? "") ? l.lik.visina : stalen);
        if (stalen !== undefined && l.neprosojen && slogi.cezBesedilo(del, l.slog)) l.dvom = true;
        // polnilo v slogu odstavka LibreOffice uporabi za lik; crta in risana pot besedila ne pokrijeta zanesljivo
        const izOdstavka = slogi.slog(del, "paragraph", a("draw:text-style-name")).ozadje;
        const barve = [...slogi.polnilo(del, l.slog, true), ...(izOdstavka === undefined ? [] : [izOdstavka]), ...(/^draw:(?:custom-shape|rect|ellipse|circle|caption)$/.test(o.ime) ? [] : ["brez"])];
        return odpriZgodbo("lik", [...new Set(barve)], l.skrit);
      }
      if (o.ime === "draw:g") return void (!o.prazna && skupine.push(o));
      if (!jeVrsticni(o.ime)) return;
      if (svet.jePolje(o.ime)) {
        zacniPolje(o);
        if (o.prazna) return koncajPolje();
      }
      if (o.prazna) return;
      // slog povezave in pisave nad besedilom (ruby) je imenovan slog znaka, samodejnega LibreOffice prezre
      const stil = o.ime === "text:span" ? del : /^text:(?:a|ruby-text)$/.test(o.ime) ? "" : undefined;
      const { vLiku } = z.ravni[z.ravni.length - 1] ?? {};
      z.ravni.push({ videz: stil === undefined ? vrh() : cez(slogi.slog(stil, "text", a("text:style-name")).videz, vrh()), vLiku: vLiku && (stil ? cez(slogi.samodejni(stil, "text", a("text:style-name")), vLiku) : vLiku) });
    };
    /** Ozadje, robova in stolpci odseka; robov zunanjega odseka LibreOffice ne pristeje. */
    const odpriOdsek = (slog: SlogOdt) => {
      const polje = (prostor().sirina ?? 480) - (slog.zamik.levo ?? 0) - (slog.zamik.desno ?? 0);
      if (Math.min(slog.zamik.levo ?? 0, slog.zamik.desno ?? 0) < -12) sled.pregled = true; // sirsi od prostora, v katerem je
      // odsek s stolpci na strani s stolpci: LibreOffice besedilo prvega stolpca izgubi
      if ((slog.stolpci?.stevilo ?? 1) > 1 && (slogi.strani.get(stran)?.stolpci?.stevilo ?? 1) > 1) sled.pregled = true;
      (z.odsek = slog.zamik), (z.stolpec = stolpecOd(slog.stolpci, polje) ?? (polje < post.OZEK ? polje : z.stolpec)), (z.polje = Math.max(1, Math.min(polje, z.stolpec ?? polje)));
      naPodlago(slog.ozadje);
    };
    /** Besedilo, stisnjeno v velikost lika (draw:fit-to-size): nad sestkratno visino je premajhno za branje. */
    const skrceno = (l: OdprtLik): number | undefined => {
      const { mere } = slogi.slog(del, "graphic", l.slog);
      return /^(?:true|all|shrink-to-fit)$/.test(mere["draw:fit-to-size"] ?? "") && l.lik.visina > 0 ? 6 * l.lik.visina : undefined;
    };
    const zapri = (o: Oznaka) => {
      switch (o.ime) {
        case "text:p":
        case "text:h":
          return koncajOdstavek();
        case "text:list":
          return void z.seznami.pop();
        case "text:numbered-paragraph":
          return void (z.seznami = []);
        case "text:list-item":
        case "text:list-header": {
          const s = z.seznami[z.seznami.length - 1];
          if (s) s.prvi = false;
          return;
        }
        case "text:section":
          z.podlage.pop();
          Object.assign(z, odseki.pop());
          return;
        case "table:table":
          z.tabele.pop();
          return void z.podlage.pop();
        case "table:table-row":
        case "table:table-cell": {
          z.podlage.pop();
          const [c, t] = [celice.pop(), z.tabele[z.tabele.length - 1]];
          const stalna = dolzina(t?.vrstica?.mere["style:row-height"]);
          if (o.ime === "table:table-cell") {
            const p = z.celice.pop();
            if (c?.vrednost && neujemanjeCelice(c.vrednost, c.deli.join(" "))) sled.pregled = true;
            if (p?.vsebina && c?.navpicno) t?.navpicne.push(p);
            else if (p?.vsebina && stalna !== undefined && post.tesnaVrstica(p, stalna - (c?.vrh ?? 0))) sled.pregled = true;
            if (t) (t.mreza += ponovitev(o, "columns")), (t.visina = Math.max(t.visina, c?.navpicno ? 0 : (p?.y ?? 0)));
          } else if (t) {
            const visina = stalna ?? Math.max(t.visina, dolzina(t.vrstica?.mere["style:min-row-height"]) ?? 0);
            if (t.navpicne.some((p) => post.navpicnoTesno(p, visina))) sled.pregled = true;
            post.dodajVisino(prostor(), visina);
          }
          // ponovljena celica ali vrstica z vsebino: LibreOffice jo pokaze veckrat
          if (c?.besedilo && c.ponovljena) sled.neprebrano = true;
          if (c?.besedilo && celice.length) celice[celice.length - 1]!.besedilo = true;
          if (!tabele) return;
          if (o.ime === "table:table-cell") celic = Math.max(0, celic - 1);
          return izhod(o.ime === "table:table-cell" ? " | " : prelom());
        }
        case "draw:frame":
          return zapriLik();
        case "draw:text-box":
        case "text:note-body":
          return zapriZgodbo();
      }
      if (ODSEK.test(o.ime)) return z.podlage.pop(), void Object.assign(z, odseki.pop());
      if (LIK.test(o.ime)) return zapriZgodbo(), zapriLik();
      if (o.ime === "draw:g") return void skupine.pop();
      if (!jeVrsticni(o.ime)) return;
      if (svet.jePolje(o.ime)) koncajPolje();
      z.ravni.pop();
    };
    /** Glava ali noga glavne strani. Glava sodih strani, glava ob posebni prvi in glava naslednje glavne strani so le na dokazani drugi strani. */
    const odpriGlavo = (o: Oznaka, vrsta: string, posebna: string | undefined) => {
      const [s, m] = [slogi.strani.get(glavna), mereStrani(glavna)];
      const podrocje = vrsta === "header" ? s?.glava : s?.noga;
      // glava ali noga s style:display="false" se ne izrise (pravilo 5)
      z = zgodbe[0] = novaZgodba("telo", [], podrocje?.barva ? [podrocje.barva] : (s?.ozadje ?? ["ffffff"]), atribut(o.notr, "style:display") === "false" ? "skrito" : "vidno");
      z.prostor.sirina = m.sirina - m.levo - m.desno - (podrocje?.levo ?? 0) - (podrocje?.desno ?? 0);
      z.odsek = podrocje && { levo: podrocje.levo, desno: podrocje.desno };
      glava = { dvom: glave!.get(glavna)! < (posebna === "-left" || (posebna === undefined && podrocje?.prva) ? 2 : 1), visina: podrocje?.visina };
      rob = post.novRob();
    };
    const koncajGlavo = ({ dvom, visina }: NonNullable<typeof glava>) => {
      const besedilo = z.deli!.join("").trim();
      if (!besedilo) return;
      if (slogi.strani.get(glavna)?.dvom || (visina !== undefined && post.pretesno(z.prostor, visina)) || z.prostor.sirina! < 10 || post.presodiStran(rob, mereStrani(glavna), true)) sled.pregled = true;
      sled.glave.push({ besedilo, dvom });
      ven.dodaj(`${besedilo}\n`);
    };

    const neznan = presojevalec();
    const izid = ven.zakljuci(() => {
      prehodiXml(
        xml,
        rok,
        (o, sklad) => {
          const n = sklad.length;
          // predpone, vezane na prostor pogojev Writerja; odlomek brez deklaracij ima nase
          if (!n && !o.zapira) predpone = o.notr.includes("xmlns") ? new Set(atributi(o.notr).flatMap(([ime, v]) => (ime.startsWith("xmlns:") && v === "http://openoffice.org/2004/writer" ? [ime.slice(6)] : []))) : new Set(["ooow"]);
          if (!aktivno) {
            if (o.zapira || o.prazna) return;
            if (o.ime === "style:master-page") glavna = atribut(o.notr, "style:name") ?? "";
            if (!glave) {
              if (o.ime === "office:text" || o.ime === "office:body") aktivno = n + 1;
              return;
            }
            const m = /^style:(header|footer)(-left|-first)?$/.exec(o.ime);
            if (!m || !glave.has(glavna)) return;
            aktivno = n + 1;
            return odpriGlavo(o, m[1]!, m[2]);
          }
          if (o.zapira) {
            if (aktivno === n + 1) return (aktivno = zona = 0), glava ? koncajGlavo(glava) : undefined;
            if (zona) return void (zona === n + 1 && (zona = 0));
            if (pogojnaBesedila[pogojnaBesedila.length - 1] === n + 1) return pogojnaBesedila.pop(), void z.ravni.pop();
            return zapri(o);
          }
          if (o.ime === "text:user-field-decl") sled.vrednosti.set(kljucPolja(o), atribut(o.notr, "text:formula") !== undefined ? izFormule(atribut(o.notr, "text:formula")!) : vrednostIz(o));
          if (zona) return;
          const stars = sklad[n - 1] ?? "";
          if (neznan(o, sklad)) sled.pregled = true; // element, atribut ali vrednost zunaj tabele dovoljenega (tocka 17)
          if (pogojna(o, n)) return;
          if (jeNosilec(o.ime, stars)) return odpri(o);
          samostojni(o, stars);
          if (o.ime === "table:covered-table-cell" && stars === "table:table-row") {
            const t = z.tabele[z.tabele.length - 1];
            if (t) t.mreza += ponovitev(o, "columns");
            for (let i = Math.min(100, ponovitev(o, "columns")); tabele && i > 0; i--) izhod(" | ");
          }
          zacniZono(o, OPIS.has(o.ime) ? "" : NEVIDNO.has(o.ime) ? "skrito" : "neprebrano", n);
        },
        (s, stars) => {
          if (!aktivno) return;
          if (!zona && (jeVrsticni(stars) || POGOJNA.has(stars))) {
            let t = odkodirajXml(s);
            if (/[\t\r\n]| {2}/.test(t)) t = t.replace(/[ \t\r\n]+/g, " ");
            return pisi(z.odstavki[z.odstavki.length - 1]?.dolzina ? t : t.trimStart());
          }
          if (!s.trim() || brezBesedila(stars)) return;
          if (zona && vrstaZone !== "neprebrano") {
            if (vrstaZone === "skrito") sled.skrito = true;
          } else sled.neprebrano = true;
        },
        () => aktivno && (sled.neprebrano = true),
      );
    });
    if (!glave && !prviOdstavek) konecOdseka(); // tudi ob rezu pri meji znakov
    return izid;
  }

  return { besediloOdt, novaSledOdt };
}
export type JedroOdt = ReturnType<typeof jedroOdt>;
