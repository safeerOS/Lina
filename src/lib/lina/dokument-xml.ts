/**
 * Osnova bralnika dokumentov (DOCX, ODT, XLSX): linearen prehod cez XML, atributi in meja izhoda.
 * jedroXml je SAMOSTOJNA funkcija (brez sklicev na karkoli zunaj nje): dokument-izvlecek.server.ts jo kot besedilo (Function.toString)
 * poslje v locen proces, zato deluje enako v izvorni kodi in v zgrajenem paketu. Isto velja za jedra vidnosti, DOCX in ODT.
 */
export type NapakaJedra = Error & { razlog: string };
/** ime: obicajna predpona in ime; notr: vsebina oznake z atributi. */
export type Oznaka = { ime: string; zapira: boolean; prazna: boolean; notr: string };

export function jedroXml() {
  // Brez razreda (polja razreda bi gradnja lahko prepisala s pomocnikom zunaj jedra): napaka je Error z lastnostjo razlog.
  const Napaka = function (razlog: string): NapakaJedra {
    return Object.assign(new Error(razlog), { razlog });
  } as unknown as new (razlog: string) => NapakaJedra;
  /** Ustavitev ob meji znakov (ni napaka: izvlecek je skrajsan). */
  const DOVOLJ = { dovolj: true };
  const preveriRok = (rok: number) => {
    if (Date.now() > rok) throw new Napaka("cas");
  };

  const ENTITETE: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
  function odkodirajXml(s: string): string {
    if (!s.includes("&")) return s;
    return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|lt|gt|amp|quot|apos);/gi, (_: string, e: string) => {
      if (e[0] !== "#") return ENTITETE[e.toLowerCase()] ?? "";
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    });
  }

  const presledek = (c: number) => c === 32 || (c >= 9 && c <= 13);
  /**
   * Vrednost atributa (dvojni ali enojni narekovaji, presledki okoli =), z razresenimi entitetami: »FFFFF&#70;« je bela barva. Atributi se
   * berejo po vrsti, zato zapis atributa v VREDNOSTI drugega atributa ne steje. Znak po znak, ker se klice za vsako oznako.
   */
  function atribut(notr: string, ime: string): string | undefined {
    if (!notr.includes(ime)) return undefined;
    let i = 0;
    while (i < notr.length) {
      if (!presledek(notr.charCodeAt(i))) {
        i++;
        continue;
      }
      while (presledek(notr.charCodeAt(i))) i++;
      const a = i;
      for (let c = notr.charCodeAt(i); i < notr.length && !presledek(c) && c !== 61 && c !== 47 && c !== 62 && c !== 34 && c !== 39; c = notr.charCodeAt(i)) i++;
      const b = i;
      while (presledek(notr.charCodeAt(i))) i++;
      if (notr.charCodeAt(i) !== 61) continue; // =
      i++;
      while (presledek(notr.charCodeAt(i))) i++;
      const narekovaj = notr[i];
      if (narekovaj !== '"' && narekovaj !== "'") continue;
      const konec = notr.indexOf(narekovaj, i + 1);
      if (konec < 0) return undefined;
      if (b - a === ime.length && notr.startsWith(ime, a)) return odkodirajXml(notr.slice(i + 1, konec));
      i = konec + 1;
    }
    return undefined;
  }
  /** w:val="0|false|off" pomeni lastnost izklopljeno. */
  const vklopljeno = (notr: string, ime = "w:val") => !/^(0|false|off)$/i.test(atribut(notr, ime) ?? "true");

  /**
   * Imenski prostori po URI -> obicajna predpona, ki jo uporabljajo bralniki in dokument-dovoljeno.json: veljaven dokument sme uporabiti
   * drugo predpono ali privzeti prostor. "" je SpreadsheetML.
   */
  const PROSTORI: Record<string, string> = Object.fromEntries(
    (
      [
        ["http://schemas.openxmlformats.org/", "w wordprocessingml/2006/main|_ spreadsheetml/2006/main|mc markup-compatibility/2006|r officeDocument/2006/relationships|a drawingml/2006/main|m officeDocument/2006/math|wp drawingml/2006/wordprocessingDrawing|pic drawingml/2006/picture|c drawingml/2006/chart|dgm drawingml/2006/diagram|xdr drawingml/2006/spreadsheetDrawing|rel package/2006/relationships|ds officeDocument/2006/customXml|cp package/2006/metadata/core-properties|ep officeDocument/2006/extended-properties|cup officeDocument/2006/custom-properties|vt officeDocument/2006/docPropsVTypes|sl schemaLibrary/2006/main"],
        // Strict Open XML: isti elementi v drugem imenskem prostoru
        ["http://purl.oclc.org/ooxml/", "w wordprocessingml/main|_ spreadsheetml/main|r officeDocument/relationships|a drawingml/main|m officeDocument/math|wp drawingml/wordprocessingDrawing|pic drawingml/picture|c drawingml/chart|dgm drawingml/diagram|xdr drawingml/spreadsheetDrawing|ds officeDocument/customXml|ep officeDocument/extendedProperties|vt officeDocument/docPropsVTypes"],
        ["http://schemas.microsoft.com/office/", "w14 word/2010/wordml|w15 word/2012/wordml|w16 word/2018/wordml|w16cex word/2018/wordml/cex|w16cid word/2016/wordml/cid|w16se word/2015/wordml/symex|w16sdtdh word/2020/wordml/sdtdatahash|w16sdtfl word/2024/wordml/sdtformatlock|w16du word/2023/wordml/word16du|wne word/2006/wordml|wps word/2010/wordprocessingShape|wpg word/2010/wordprocessingGroup|wpc word/2010/wordprocessingCanvas|wpi word/2010/wordprocessingInk|wp14 word/2010/wordprocessingDrawing|a14 drawing/2010/main|a16 drawing/2014/main|asvg drawing/2016/SVG/main|adec drawing/2017/decorative|aink drawing/2016/ink|am3d drawing/2017/model3d|cx drawing/2014/chartex|oel 2019/extlst|x14 spreadsheetml/2009/9/main|x15 spreadsheetml/2010/11/main|xm excel/2006/main"],
        ["urn:schemas-microsoft-com:", "v vml|o office:office|w10 office:word|x office:excel"],
        ["urn:oasis:names:tc:opendocument:xmlns:", "office office:1.0|text text:1.0|style style:1.0|fo xsl-fo-compatible:1.0|table table:1.0|draw drawing:1.0|svg svg-compatible:1.0|number datastyle:1.0|presentation presentation:1.0|dr3d dr3d:1.0|chart chart:1.0|form form:1.0|script script:1.0|config config:1.0|meta meta:1.0|manifest manifest:1.0|db database:1.0"],
        ["urn:org:documentfoundation:names:experimental:", "loext office:xmlns:loext:1.0|calcext calc:xmlns:calcext:1.0"],
        ["urn:openoffice:names:experimental:", "field ooo-ms-interop:xmlns:field:1.0|formx ooxml-odf-interop:xmlns:form:1.0"],
        // fo in svg: zgodnji ODF (OpenOffice.org 2.0, tudi predloge LibreOffice)
        ["http://www.w3.org/", "fo 1999/XSL/Format|svg 2000/svg|xlink 1999/xlink|math 1998/Math/MathML|xhtml 1999/xhtml|grddl 2003/g/data-view#|css3t TR/css3-text/|xsi 2001/XMLSchema-instance|xsd 2001/XMLSchema|xforms 2002/xforms|dom 2001/xml-events"],
        ["http://openoffice.org/", "ooo 2004/office|ooow 2004/writer|oooc 2004/calc|rpt 2005/report|tableooo 2009/table|drawooo 2010/draw|officeooo 2009/office"],
        ["http://purl.org/dc/", "dc elements/1.1/|dcterms terms/|dcmitype dcmitype/"],
      ] as const
    ).flatMap(([zacetek, ostali]) => ostali.split("|").map((y) => [zacetek + y.slice(y.indexOf(" ") + 1), y.slice(0, y.indexOf(" ")).replace("_", "")])),
  );
  const KANONICNE = new Set(Object.values(PROSTORI));
  /** Predpone, ki jih bralniki berejo: vezane na tuj URI niso nase (pravilo 7: ponarejen »w:t« v tujem prostoru Word ne pokaze). */
  const NASE_PREDPONE = new Set(["w", "office", "text", "mc", "r", "style", "fo", "table", "draw", "a", "wps", "v", "m"]);
  /** mc:Choice se bere samo, ce Word pozna vse zahtevane imenske prostore (Requires); sicer mc:Fallback. Nikoli oboje. */
  const MC_PODPRTO = new Set(["wps", "wpg", "wpc", "w14", "wpi", "wp14", "w15", "a14", "x14", "x15"]);
  /** Te zahteve izpolni tudi LibreOffice; pri drugih lahko pokaze drugo vejo kot Word. */
  const MC_ENOTNO = new Set(["wps", "wpg", "wpc", "w14", "x14", "x15"]);

  /**
   * Besedilo dela paketa: samo UTF-8 (strogo) in UTF-16, kot dovoli OPC. Drugo kodiranje v deklaraciji ali neveljavni bajti = »kodiranje«,
   * nikoli tiha zamenjava znakov: v drugem kodiranju je lahko komentar ali vrednost povsem druga.
   */
  function besediloDela(b: Uint8Array): string {
    const utf16 = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0x3c && b[1] === 0) ? "utf-16le" : (b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0 && b[1] === 0x3c) ? "utf-16be" : undefined;
    let s: string;
    try {
      s = new TextDecoder(utf16 ?? "utf-8", { fatal: true }).decode(b);
    } catch {
      throw new Napaka("kodiranje");
    }
    // deklaracija XML sme stati samo na zacetku dela
    const zapisano = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']*)["']/.exec(s.slice(0, 300))?.[1];
    if (s.includes("\u0000") || (zapisano !== undefined && !(utf16 ? /^utf-?16(?:le|be)?$/i : /^utf-?8$/i).test(zapisano))) throw new Napaka("kodiranje");
    return s;
  }

  /** Vezave predpon v trenutnem elementu; imena: samo predpone, ki se od obicajnih razlikujejo. */
  type Okolje = { uri: Map<string, string>; imena: Map<string, string>; prevedena: Map<string, string> };
  /** Atributi oznake po vrsti: ime in surova vrednost (z entitetami). */
  function atributi(notr: string): Array<[ime: string, vrednost: string]> {
    const izid: Array<[string, string]> = [];
    let i = 0;
    while (i < notr.length && !presledek(notr.charCodeAt(i))) i++;
    while (i < notr.length) {
      while (presledek(notr.charCodeAt(i))) i++;
      const a = i;
      for (let c = notr.charCodeAt(i); i < notr.length && !presledek(c) && c !== 61 && c !== 34 && c !== 39; c = notr.charCodeAt(i)) i++;
      const ime = notr.slice(a, i);
      while (presledek(notr.charCodeAt(i))) i++;
      if (notr.charCodeAt(i) !== 61) {
        if (i === a) i++;
        continue;
      }
      i++;
      while (presledek(notr.charCodeAt(i))) i++;
      const konec = notr.indexOf(notr[i]!, i + 1);
      if ((notr[i] !== '"' && notr[i] !== "'") || konec < 0) return izid;
      izid.push([ime, notr.slice(i + 1, konec)]);
      i = konec + 1;
    }
    return izid;
  }
  /** Okolje elementa z deklaracijami xmlns. Nasa predpona, vezana na tuj prostor: del ni Word/ODF, ne beri ga tiho (pravilo 7), razen v veji mc, ki se ne bere. */
  function novoOkolje(prej: Okolje, notr: string, preskoceno: boolean): Okolje {
    let novo: Okolje | undefined;
    for (const [ime, v] of atributi(notr)) {
      if (ime !== "xmlns" && !ime.startsWith("xmlns:")) continue;
      const [p, uri] = [ime.slice(6), odkodirajXml(v)];
      if (prej.uri.get(p) === uri) continue;
      const kanon = Object.hasOwn(PROSTORI, uri) ? PROSTORI[uri]! : undefined;
      if (kanon === undefined && NASE_PREDPONE.has(p) && !preskoceno) throw new Napaka("poskodovan");
      novo ??= { uri: new Map(prej.uri), imena: new Map(prej.imena), prevedena: new Map() };
      novo.uri.set(p, uri);
      // predpona, ki jo pozna bralnik, a je vezana drugam, dobi ime, ki ga ne pozna nihce
      const nova = kanon ?? (p && KANONICNE.has(p) ? `tuj-${p}` : p);
      if (nova === p) novo.imena.delete(p);
      else novo.imena.set(p, nova);
    }
    return novo ?? prej;
  }
  function kanonicno({ uri, imena, prevedena }: Okolje, ime: string, element = false): string {
    const ze = prevedena.get(ime);
    if (ze !== undefined) return ze;
    const i = ime.indexOf(":");
    // predpona velja samo v obsegu svoje deklaracije; elementa brez nje Word ne odpre
    if (element && i >= 0 && !uri.has(ime.slice(0, i))) throw new Napaka("poskodovan");
    const p = imena.get(i < 0 ? "" : ime.slice(0, i));
    const k = p === undefined ? ime : `${p ? `${p}:` : ""}${ime.slice(i + 1)}`;
    if (prevedena.size < 5000) prevedena.set(ime, k);
    return k;
  }
  /** Oznaka z obicajnimi predponami atributov (privzeti prostor za atribute ne velja). */
  const zNasimiPredponami = (ok: Okolje, ime: string, notr: string, prazna: boolean) =>
    `${ime}${atributi(notr).map(([a, v]) => ` ${a.includes(":") && !a.startsWith("xmlns:") ? kanonicno(ok, a) : a}="${v.replace(/"/g, "&quot;")}"`).join("")}${prazna ? "/" : ""}`;

  type Alternativa = { izbrana: boolean; preskocena: boolean; nadomestna: boolean; negotova: boolean; besedila: [izbrano: string, drugo: string] };
  /**
   * EDINI prehod cez XML za vse dele (glavni del, slogi, nastavitve, povezave, tema, komentarji, zvezek). oznaka dobi se sklad odprtih elementov
   * nad njo (zadnji je njen stars), besedilo pa ime elementa, v katerem je. Imena imajo obicajne predpone po imenskem prostoru elementa.
   * Komentarji in navodila obdelave se preskocijo, CDATA JE besedilo (Word in Writer ga pokazeta); rok se preveri vsakih 2048 oznak.
   * neizbrano: mc:AlternateContent brez veje, ki bi jo znali brati; razlika: Word in LibreOffice lahko pokazeta veji z razlicnim besedilom.
   * Nepravilen XML (tudi drugi koren in nedeklarirana predpona elementa) ali DTD (napad z entitetami) = »poskodovan«, nikoli delno branje.
   * Besedilo povsem brez xmlns je odlomek z nasimi predponami (neposredni klici); deli paketa ga ne smejo biti (glej preberi v jedru).
   */
  function prehodiXml(xml: string, rok: number, oznaka: (o: Oznaka, sklad: readonly string[]) => void, besedilo: (s: string, stars: string) => void, neizbrano?: () => void, razlika?: () => void): void {
    const neveljaven = (): never => {
      throw new Napaka("poskodovan");
    };
    let okolje: Okolje = { uri: new Map(), imena: new Map(), prevedena: new Map() };
    const zunanja: Array<{ globina: number; okolje: Okolje }> = [];
    const odprti: string[] = []; // imena, kot so zapisana
    const vsi: string[] = []; // ista, z obicajno predpono
    const sklad: string[] = []; // brez elementov mc
    const alternative: Alternativa[] = [];
    let preskok = 0; // globina, na kateri se je zacela preskocena veja mc
    let i = 0;
    let n = 0;
    let prostor = xml.indexOf("xmlns");
    const odlomek = prostor < 0;
    let koren = false;
    const beseda = (s: string) => {
      const stars = vsi[vsi.length - 1];
      if (stars === undefined) {
        if (s.trim()) neveljaven();
        return;
      }
      if (alternative.length && (stars === "w:t" || stars === "a:t" || stars === "m:t")) for (const a of preskok ? [alternative[alternative.length - 1]!] : alternative) a.besedila[preskok ? 1 : 0] += s;
      if (!preskok) besedilo(s, sklad[sklad.length - 1] ?? "");
    };
    while (i < xml.length) {
      const lt = xml.indexOf("<", i);
      if (lt < 0) {
        beseda(xml.slice(i));
        break;
      }
      if (lt > i) beseda(xml.slice(i, lt));
      if (++n % 2048 === 0) preveriRok(rok);
      const prvi = xml.charCodeAt(lt + 1);
      if (prvi === 33 || prvi === 63) {
        // navodilo obdelave se konca pri »?>« (narekovaj v njem ne sme pojesti oznak za njim)
        const [zacetek, konec] = prvi === 63 ? ["<?", "?>"] : xml.startsWith("<!--", lt) ? ["<!--", "-->"] : xml.startsWith("<![CDATA[", lt) ? ["<![CDATA[", "]]>"] : ["", ""];
        const k = zacetek ? xml.indexOf(konec, lt + zacetek.length) : -1;
        if (k < 0) neveljaven();
        if (konec === "]]>") beseda(xml.slice(lt + 9, k).replace(/&/g, "&amp;"));
        i = k + konec.length;
        continue;
      }
      // znak ">" je v XML dovoljen znotraj narekovajev vrednosti atributa: oznaka se konca sele zunaj njih (pregled 11. 12., V-11)
      let gt = -1;
      for (let j = lt + 1; j >= 0 && j < xml.length; j++) {
        const c = xml.charCodeAt(j);
        if (c === 62) {
          gt = j;
          break;
        }
        if (c === 34 || c === 39) if ((j = xml.indexOf(c === 34 ? '"' : "'", j + 1)) < 0) break;
      }
      if (gt < 0) neveljaven();
      i = gt + 1;
      if (prvi === 47) {
        const ime = vsi.pop();
        if (ime === undefined || odprti.pop() !== xml.slice(lt + 2, gt).trimEnd()) neveljaven();
        if (preskok) preskok = odprti.length < preskok ? 0 : preskok;
        else if (ime === "mc:AlternateContent") {
          const a = alternative.pop()!;
          if (!a.izbrana && a.preskocena) neizbrano?.();
          else if (a.negotova && a.besedila[0].replace(/\s+/g, "") !== a.besedila[1].replace(/\s+/g, "")) razlika?.();
        } else if (ime !== "mc:Choice" && ime !== "mc:Fallback") {
          sklad.pop();
          oznaka({ ime: ime!, zapira: true, prazna: false, notr: `/${ime}` }, sklad);
        }
        if (zunanja[zunanja.length - 1]?.globina === odprti.length + 1) okolje = zunanja.pop()!.okolje;
        continue;
      }
      let k = lt + 1;
      for (let c = prvi; k < gt && !presledek(c) && c !== 47; c = xml.charCodeAt(k)) k++;
      const surovo = xml.slice(lt + 1, k);
      if (!surovo) neveljaven();
      const prazna = xml.charCodeAt(gt - 1) === 47;
      let notr = xml.slice(lt + 1, gt);
      const zunanje = okolje;
      if (prostor >= 0 && prostor < lt) prostor = xml.indexOf("xmlns", lt);
      if (prostor >= 0 && prostor < gt) okolje = novoOkolje(okolje, notr, preskok > 0);
      const ime = odlomek ? surovo : kanonicno(okolje, surovo, true);
      if (!odprti.length && (koren || !(koren = true))) neveljaven();
      if (okolje.imena.size && !preskok && (okolje.imena.size > 1 || !okolje.imena.has(""))) notr = zNasimiPredponami(okolje, ime, notr, prazna);
      if (!prazna) {
        odprti.push(surovo);
        if (okolje !== zunanje) zunanja.push({ globina: odprti.length, okolje: zunanje });
      }
      const stars = vsi[vsi.length - 1];
      if (!prazna) vsi.push(ime);
      const a = alternative[alternative.length - 1];
      if (preskok) {
        // slika smeska (w16se:symEx) ima v nadomestni veji isti znak
        if (ime === "w16se:symEx" && a) a.negotova = false;
      } else if (ime === "mc:AlternateContent") {
        if (!prazna) alternative.push({ izbrana: false, preskocena: false, nadomestna: false, negotova: false, besedila: ["", ""] });
      } else if ((ime === "mc:Choice" || ime === "mc:Fallback") && stars === "mc:AlternateContent" && a) {
        const zahteve = (atribut(notr, "Requires") ?? "").split(/\s+/).filter(Boolean).map((p) => { const u = okolje.uri.get(p); return [p, u !== undefined && Object.hasOwn(PROSTORI, u) ? PROSTORI[u]! : ""] as const; });
        // LibreOffice ne gleda prostora, temvec ime predpone
        if (ime === "mc:Choice" && !zahteve.every(([p, k]) => p === k && MC_ENOTNO.has(k))) a.negotova = true;
        if (!a.izbrana && (ime === "mc:Fallback" || zahteve.every(([, k]) => MC_PODPRTO.has(k)))) a.izbrana = true;
        else if (!prazna) (a.preskocena = true), (preskok = odprti.length);
      } else {
        oznaka({ ime, zapira: false, prazna, notr }, sklad);
        if (!prazna) sklad.push(ime);
      }
      if (prazna) okolje = zunanje;
    }
    preveriRok(rok);
    if (odprti.length || !n) neveljaven();
  }
  /** Ime korenskega elementa z obicajno predpono (»w:document«, »workbook«). */
  function korenXml(xml: string, rok: number): string {
    let ime = "";
    try {
      prehodiXml(
        xml,
        rok,
        (o) => {
          ime = o.ime;
          throw DOVOLJ;
        },
        () => undefined,
      );
    } catch (e) {
      if (e !== DOVOLJ) throw e;
    }
    return ime;
  }

  /**
   * Izhod z mejo znakov SPROTI: ko je meja presezena, se razclemba ustavi (vrnjeno besedilo je daljse od meje = skrajsano). Doda se samo
   * preostanek proracuna (+1 znak kot oznaka prereza), zato delavec nikoli ne poslje dolgega teka v celoti (CodeRabbit, drugi pregled 0.2.10).
   */
  function zbiralnik(znakov: number) {
    const deli: string[] = [];
    let dolzina = 0;
    return {
      dodaj(s: string) {
        const ostane = znakov + 1 - dolzina;
        if (s.length >= ostane) {
          deli.push(s.slice(0, ostane));
          dolzina += ostane;
          if (dolzina > znakov) throw DOVOLJ;
          return;
        }
        deli.push(s);
        dolzina += s.length;
      },
      zakljuci(delo: () => void): string {
        try {
          delo();
        } catch (e) {
          if (e !== DOVOLJ) throw e;
        }
        return deli.join("");
      },
    };
  }

  return { Napaka, DOVOLJ, preveriRok, odkodirajXml, atribut, atributi, vklopljeno, besediloDela, prehodiXml, korenXml, zbiralnik };
}
export type Xml = ReturnType<typeof jedroXml>;
