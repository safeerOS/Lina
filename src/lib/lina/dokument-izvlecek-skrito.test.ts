/**
 * Pregled bralnika 21. 12. 2026: do modela pride samo besedilo, ki ga Word, Excel ali Writer pokaze. mc:AlternateContent (ena veja),
 * glavni del in glave samo po povezavah paketa, EOCD in podvojena imena, skritost po slogih, gnezden tek, navodila obdelave, nevidni znaki,
 * skriti listi. Izpusceno je oznaceno (izpusceno), da lastnik izve. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { besediloDocx, izvleciBesedilo, MEJE_DOKUMENTA, MEJE_LASTNIKA, NapakaDokumenta, surovIzvlecek } from "./dokument-izvlecek.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";

const P = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const povezave = (p: Array<[string, string, string]>) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${p.map(([id, tip, cilj]) => `<Relationship Id="${id}" Type="${P}/${tip}" Target="${cilj}"/>`).join("")}</Relationships>`;
const telo = (vsebina: string, dod = "") =>
  `<?xml version="1.0"?><w:document xmlns:w="${W}" xmlns:r="${P}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"${dod}><w:body>${vsebina}</w:body></w:document>`;
const p = (t: string, rPr = "") => `<w:p><w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t>${t}</w:t></w:r></w:p>`;
/** DOCX z glavnim delom, povezavami in neobveznimi slogi ter dodatnimi deli. */
const docx = (xml: string, o: { slogi?: string; pov?: Array<[string, string, string]>; deli?: Array<{ pot: string; vsebina: string }>; glavni?: string } = {}) =>
  ustvariZip([
    { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", o.glavni ?? "word/document.xml"]]) },
    { pot: `word/_rels/${(o.glavni ?? "word/document.xml").slice(5)}.rels`, vsebina: povezave([...(o.slogi ? [["rIdS", "styles", "styles.xml"] as [string, string, string]] : []), ...(o.pov ?? [])]) },
    { pot: o.glavni ?? "word/document.xml", vsebina: xml },
    ...(o.slogi ? [{ pot: "word/styles.xml", vsebina: `<w:styles xmlns:w="${W}">${o.slogi}</w:styles>` }] : []),
    ...(o.deli ?? []),
  ]);
const beri = (b: Uint8Array, meje = MEJE_DOKUMENTA, ime = "a.docx") => izvleciBesedilo(ime, b, meje);
const razlog = (x: Promise<unknown>) => x.then(() => "uspeh", (e: unknown) => (e instanceof NapakaDokumenta ? e.razlog : String(e)));

describe("bralnik: ena veja mc:AlternateContent", () => {
  it("podprta mc:Choice se prebere, mc:Fallback ne; neznana zahteva = samo Fallback", async () => {
    const alt = (zahteva: string) =>
      `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="${zahteva}"><w:drawing><wps:txbx><w:txbxContent>${p("IZBIRA")}</w:txbxContent></wps:txbx></w:drawing></mc:Choice>` +
      `<mc:Fallback><w:pict><w:txbxContent>${p("NADOMESTNO")}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
    const a = (await beri(docx(telo(alt("wps"))))).besedilo;
    assert.match(a, /IZBIRA/);
    assert.doesNotMatch(a, /NADOMESTNO/);
    assert.equal(a.match(/IZBIRA/g)?.length, 1);
    const b = (await beri(docx(telo(alt("xyz")).replace("<w:body>", '<w:body xmlns:xyz="urn:neznano">')))).besedilo;
    assert.match(b, /NADOMESTNO/);
    assert.doesNotMatch(b, /IZBIRA/);
  });
});

describe("bralnik: deli paketa samo po povezavah", () => {
  it("glavni del iz _rels/.rels; word/document.xml brez povezave se ne bere", async () => {
    const b = docx(telo(p("PRAVI")), { glavni: "word/glavni.xml", deli: [{ pot: "word/document.xml", vsebina: telo(p("PODTAKNJEN")) }] });
    const t = (await beri(b)).besedilo;
    assert.match(t, /PRAVI/);
    assert.doesNotMatch(t, /PODTAKNJEN/);
  });
  it("paket brez povezav je neberljiv (Word ga ne odpre)", async () => {
    assert.equal(await razlog(beri(ustvariZip([{ pot: "word/document.xml", vsebina: telo(p("x")) }]))), "poskodovan");
    assert.equal(await razlog(beri(ustvariZip([{ pot: "xl/worksheets/sheet1.xml", vsebina: "<worksheet/>" }]), MEJE_DOKUMENTA, "a.xlsx")), "poskodovan");
  });
  it("glave in noge samo, ce jih uporablja sectPr; neskladje = neberljivo", async () => {
    const glava = (t: string) => `<w:hdr xmlns:w="${W}">${p(t)}</w:hdr>`;
    const pov: Array<[string, string, string]> = [["rH1", "header", "header1.xml"], ["rH2", "header", "header2.xml"]];
    const deli = [{ pot: "word/header1.xml", vsebina: glava("RABLJENA") }, { pot: "word/header2.xml", vsebina: glava("SIROTA") }];
    const t = (await beri(docx(telo(`${p("telo")}<w:sectPr><w:headerReference w:type="default" r:id="rH1"/></w:sectPr>`), { pov, deli }), MEJE_LASTNIKA)).besedilo;
    assert.match(t, /RABLJENA/);
    assert.doesNotMatch(t, /SIROTA/);
    const slab = docx(telo(`${p("telo")}<w:sectPr><w:headerReference w:type="default" r:id="rNi"/></w:sectPr>`), { pov, deli });
    assert.equal(await razlog(beri(slab, MEJE_LASTNIKA)), "poskodovan");
  });
});

describe("bralnik: ZIP", () => {
  it("EOCD mora segati do konca datoteke; podvojeno ime v imeniku je neberljivo", async () => {
    const dobra = docx(telo(p("x")));
    assert.equal(await razlog(beri(dobra)), "uspeh");
    assert.equal(await razlog(beri(new Uint8Array(Buffer.concat([dobra, Buffer.from("pripeto")])))), "poskodovan");
    const dvojna = ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/document.xml"]]) },
      { pot: "word/document.xml", vsebina: telo(p("PRVI")) },
      { pot: "word/Document.xml", vsebina: telo(p("DRUGI")) },
    ]);
    assert.equal(await razlog(beri(dvojna)), "poskodovan");
  });
});

describe("bralnik: skrito besedilo", () => {
  it("skritost iz slogov (rStyle, pStyle z osnovo, privzeti slog odstavka, docDefaults), barva ozadja, velikost do 1 pt; zanka slogov ne zavre", async () => {
    const slogi =
      '<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:type="character" w:styleId="Osnova"><w:rPr><w:vanish/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="Izpeljan"><w:basedOn w:val="Osnova"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="SkritOdst"><w:rPr><w:sz w:val="2"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="A"><w:basedOn w:val="B"/></w:style><w:style w:type="character" w:styleId="B"><w:basedOn w:val="A"/></w:style>';
    const xml = telo(
      p("VIDNO") +
        p("RSLOG", '<w:rStyle w:val="Izpeljan"/>') +
        `<w:p><w:pPr><w:pStyle w:val="SkritOdst"/></w:pPr><w:r><w:t>PSLOG</w:t></w:r></w:p>` +
        p("ZANKA", '<w:rStyle w:val="A"/>') +
        p("CRNO", '<w:color w:val="000000"/>') +
        p("ODKRITO", '<w:rStyle w:val="Izpeljan"/><w:vanish w:val="0"/>'),
      "",
    ).replace("<w:body>", '<w:background w:color="000000"/><w:body>');
    // ozadje strani velja samo z w:displayBackgroundShape v settings (pregled 2 bralnika [4])
    const nastavitve = { pov: [["rIdN", "settings", "settings.xml"]] as Array<[string, string, string]>, deli: [{ pot: "word/settings.xml", vsebina: `<w:settings xmlns:w="${W}"><w:displayBackgroundShape/></w:settings>` }] };
    const iz = await beri(docx(xml, { slogi, ...nastavitve }));
    assert.match(iz.besedilo, /VIDNO[^]*ZANKA[^]*ODKRITO/);
    assert.doesNotMatch(iz.besedilo, /RSLOG|PSLOG|CRNO/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
    const privzeto = '<w:style w:type="paragraph" w:default="1" w:styleId="Navaden"><w:rPr><w:color w:val="FFFFFF"/></w:rPr></w:style>';
    assert.doesNotMatch((await beri(docx(telo(p("BELO")), { slogi: privzeto }))).besedilo, /BELO/);
  });
  it("gnezden tek ne ponastavi skritosti zunanjega; rPr za w:t ne izpusti besedila", () => {
    const zunanji = `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:drawing><w:txbxContent><w:p><w:r><w:t>NOTRI</w:t></w:r></w:p></w:txbxContent></w:drawing><w:t>ZUNAJ</w:t></w:r></w:p>`;
    assert.equal(besediloDocx(`<w:body>${zunanji}<w:p><w:r><w:t>POZNO</w:t><w:rPr><w:vanish/></w:rPr></w:r></w:p>${p("OK")}</w:body>`).trim(), "OK");
  });
  it("navodilo obdelave z narekovajem ne poje oznak za njim", () => {
    assert.equal(besediloDocx(`<w:body>${p("A")}<?pi don't ?>${p("B")}</w:body>`), "A\nB\n");
  });
  it("ODT: imenovan slog s starsem display none ali belo pisavo je skrit", async () => {
    const vsebina =
      '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">' +
      '<office:automatic-styles><style:style style:name="T1" style:parent-style-name="Skrit"/></office:automatic-styles>' +
      '<office:body><office:text><text:p>Vidno <text:span text:style-name="T1">SKRITO</text:span> naprej</text:p></office:text></office:body></office:document-content>';
    const slogi = '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:styles><style:style style:name="Skrit"><style:text-properties text:display="none"/></style:style></office:styles></office:document-styles>';
    const iz = await beri(ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "content.xml", vsebina }, { pot: "styles.xml", vsebina: slogi }]), MEJE_DOKUMENTA, "a.odt");
    assert.match(iz.besedilo, /Vidno\s+naprej/);
    assert.doesNotMatch(iz.besedilo, /SKRITO/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
  });
});

describe("bralnik: vidno ostane (brez laznih zadetkov)", () => {
  it("bela pisava na temni senci celice, odstavka ali teka in na poudarku je vidna; bela na beli senci celice je skrita", async () => {
    const bela = (t: string, dod = "") => `<w:r><w:rPr><w:color w:val="FFFFFF"/>${dod}</w:rPr><w:t>${t}</w:t></w:r>`;
    const xml = telo(
      `<w:tbl><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="1F3864"/></w:tcPr><w:p>${bela("GLAVA")}</w:p></w:tc>` +
        `<w:tc><w:tcPr><w:shd w:val="clear" w:fill="FFFFFF"/></w:tcPr><w:p>${bela("BELONABELEM")}</w:p></w:tc></w:tr></w:tbl>` +
        `<w:p><w:pPr><w:shd w:val="clear" w:fill="000000"/></w:pPr>${bela("ODSTAVEK")}</w:p>` +
        `<w:p>${bela("TEK", '<w:shd w:val="clear" w:fill="C00000"/>')}${bela("POUDAREK", '<w:highlight w:val="darkBlue"/>')}</w:p>`,
    );
    const iz = await beri(docx(xml));
    assert.match(iz.besedilo, /GLAVA[^]*ODSTAVEK[^]*TEK[^]*POUDAREK/);
    assert.doesNotMatch(iz.besedilo, /BELONABELEM/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
  });
  it("bela pisava v besedilnem polju (oblika s polnilom) na beli strani ostane vidna; skrit tek v polju ne", async () => {
    const polje = (vsebina: string) => `<w:p><w:r><w:drawing><wps:txbx><w:txbxContent>${vsebina}</w:txbxContent></wps:txbx></w:drawing></w:r></w:p>`;
    const iz = await beri(docx(telo(polje(p("NAOBLIKI", '<w:color w:val="FFFFFF"/>') + p("SKRITVPOLJU", "<w:vanish/>")))));
    assert.match(iz.besedilo, /NAOBLIKI/);
    assert.doesNotMatch(iz.besedilo, /SKRITVPOLJU/);
  });
  it("prelom strani in vrstice postane nova vrstica, besede se ne zlepijo; BOM v CSV ni opozorilo", async () => {
    const t = await beri(new TextEncoder().encode("prva\fdruga\u2028tretja\vcetrta"), MEJE_DOKUMENTA, "a.txt");
    assert.deepEqual(t.besedilo.split(/\n+/).map((x) => x.trim()), ["prva", "druga", "tretja", "cetrta"]);
    assert.equal(t.izpusceno, undefined);
    const c = await beri(new TextEncoder().encode("\ufeffIme;Kraj\nAna;Koper\n"), MEJE_DOKUMENTA, "a.csv");
    assert.equal(c.izpusceno, undefined);
    assert.match(c.besedilo, /Ana/);
  });
});

describe("bralnik: nevidni znaki in skriti listi", () => {
  it("nevidni znaki ne pridejo do modela; sumljivi so oznaceni, deljaj ne", async () => {
    const iz = await beri(docx(telo(p("Na\u202erocilo\u{E0041}\u00ad je"))));
    assert.equal(iz.besedilo.trim(), "Narocilo je");
    assert.deepEqual(iz.izpusceno, ["nevidniZnaki"]);
    assert.equal((await beri(docx(telo(p("de\u00adljaj"))))).izpusceno, undefined);
  });
  it("XLSX: listi po zavihkih; skrit list ne gre v besedilo in je oznacen, za izracun ostane oznacen", async () => {
    const list = (t: string) => `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${t}</t></is></c></row></sheetData></worksheet>`;
    const b = ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "xl/workbook.xml"]]) },
      { pot: "xl/workbook.xml", vsebina: `<workbook xmlns:r="${P}"><sheets><sheet name="Vidni" sheetId="1" r:id="rB"/><sheet name="Skriti" sheetId="2" r:id="rA" state="veryHidden"/></sheets></workbook>` },
      { pot: "xl/_rels/workbook.xml.rels", vsebina: povezave([["rA", "worksheet", "worksheets/sheet1.xml"], ["rB", "worksheet", "/xl/worksheets/sheet2.xml"]]) },
      { pot: "xl/worksheets/sheet1.xml", vsebina: list("TAJNO") },
      { pot: "xl/worksheets/sheet2.xml", vsebina: list("JAVNO") },
    ]);
    const iz = await beri(b, MEJE_DOKUMENTA, "a.xlsx");
    assert.match(iz.besedilo, /JAVNO/);
    assert.doesNotMatch(iz.besedilo, /TAJNO/);
    assert.deepEqual(iz.izpusceno, ["skritiListi"]);
    const surov = await surovIzvlecek("a.xlsx", b, MEJE_LASTNIKA);
    assert.deepEqual([surov.vrstice, surov.listi], [[["JAVNO"], ["TAJNO"]], [{ ime: "Vidni", skrit: false }, { ime: "Skriti", skrit: true }]]);
  });
});

describe("pregled 2 bralnika: ena presoja vidnosti (barva proti ozadju) za DOCX in ODT", () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
  const odt = (slogiVsebine: string, telo: string, slogi = "", meje = MEJE_DOKUMENTA) =>
    beri(
      ustvariZip([
        { pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" },
        { pot: "content.xml", vsebina: `<office:document-content ${NS}><office:automatic-styles>${slogiVsebine}</office:automatic-styles><office:body><office:text>${telo}</office:text></office:body></office:document-content>` },
        { pot: "styles.xml", vsebina: `<office:document-styles ${NS}>${slogi}</office:document-styles>` },
      ]),
      meje,
      "a.odt",
    );
  const tekst = (ime: string, lastnosti: string) => `<style:style style:name="${ime}" style:family="text"><style:text-properties ${lastnosti}/></style:style>`;
  const odst = (ime: string, lastnosti: string, odstavek = "") => `<style:style style:name="${ime}" style:family="paragraph">${odstavek ? `<style:paragraph-properties ${odstavek}/>` : ""}<style:text-properties ${lastnosti}/></style:style>`;
  const bela = (t: string, dod = "", barva = "FFFFFF") => `<w:r><w:rPr><w:color w:val="${barva}"/>${dod}</w:rPr><w:t>${t}</w:t></w:r>`;

  it("[1] ODT: bela glava na temni celici je vidna, crn span v belem odstavku je viden, bela na beli je skrita", async () => {
    const iz = await odt(
      `<style:style style:name="Celica" style:family="table-cell"><style:table-cell-properties fo:background-color="#1f3864"/></style:style>` +
        odst("Bel", 'fo:color="#ffffff"') + tekst("Crn", 'fo:color="#000000"') + odst("Skoraj", 'fo:color="#fefefe"'),
      `<table:table><table:table-row><table:table-cell table:style-name="Celica"><text:p text:style-name="Bel">IZDELEK</text:p></table:table-cell></table:table-row></table:table>` +
        `<text:p text:style-name="Bel">BELO <text:span text:style-name="Crn">CRNO</text:span></text:p><text:p text:style-name="Skoraj">SKORAJBELO</text:p><text:p>telo</text:p>`,
    );
    assert.match(iz.besedilo, /IZDELEK[^]*CRNO[^]*telo/);
    assert.doesNotMatch(iz.besedilo, /BELO |SKORAJBELO/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
  });
  it("[1] ODT: ozadje odstavka in teka steje, transparent ne; svetlo siva ostane", async () => {
    const iz = await odt(
      odst("Trak", 'fo:color="#ffffff"', 'fo:background-color="#4f81bd"') + tekst("Prozoren", 'fo:color="#ffffff" fo:background-color="transparent"') + tekst("Siva", 'fo:color="#a6a6a6"'),
      `<text:p text:style-name="Trak">NATRAKU</text:p><text:p><text:span text:style-name="Prozoren">PROZORNO</text:span> <text:span text:style-name="Siva">SIVO</text:span></text:p>`,
    );
    assert.match(iz.besedilo, /NATRAKU[^]*SIVO/);
    assert.doesNotMatch(iz.besedilo, /PROZORNO/);
  });
  it("[2] DOCX: bel naslov iz sloga s senco odstavka (styles pPr shd) je viden; slog tabele s senco da oznako, ne tihega izpusta", async () => {
    const slogi =
      '<w:style w:type="paragraph" w:styleId="Naslov1"><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="4F81BD"/></w:pPr><w:rPr><w:color w:val="FFFFFF"/></w:rPr></w:style>' +
      '<w:style w:type="table" w:styleId="Mreza"><w:tblStylePr w:type="firstRow"><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:tcPr><w:shd w:val="clear" w:fill="1F3864"/></w:tcPr></w:tblStylePr></w:style>';
    const xml = telo(
      `<w:p><w:pPr><w:pStyle w:val="Naslov1"/></w:pPr><w:r><w:t>NASLOV PONUDBE</w:t></w:r></w:p>` +
        `<w:tbl><w:tblPr><w:tblStyle w:val="Mreza"/></w:tblPr><w:tr><w:tc><w:p>${bela("GLAVA")}</w:p></w:tc></w:tr></w:tbl>${p("telo")}`,
    );
    const iz = await beri(docx(xml, { slogi }));
    assert.match(iz.besedilo, /NASLOV PONUDBE[^]*GLAVA/);
    // vidnost GLAVE ni preverljiva (nerazresen pas sloga tabele): prebrana, z oznako pregled (pravilo 4)
    assert.deepEqual(iz.izpusceno, ["pregled"]);
  });
  it("[3] DOCX: skoraj bela senca, neveljavna senca, FEFEFE na belem in polje brez polnila skrijejo; polje s polnilom ne; neznano polnilo da oznako", async () => {
    const oblika = (spPr: string, t: string) =>
      `<w:p><w:r><w:drawing><wps:wsp><wps:spPr>${spPr}<a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr><wps:txbx><w:txbxContent><w:p>${bela(t)}</w:p></w:txbxContent></wps:txbx></wps:wsp></w:drawing></w:r></w:p>`;
    const xml = telo(
      `<w:p>${bela("SENCAFFFFFE", '<w:shd w:val="clear" w:fill="FFFFFE"/>')}${bela("NEVELJAVNA", '<w:shd w:val="clear" w:fill="zzz"/>')}${bela("FEFEFE", "", "FEFEFE")}${bela("SIVO", "", "A6A6A6")}</w:p>` +
        oblika("<a:noFill/>", "BREZPOLNILA") + oblika('<a:solidFill><a:srgbClr val="1F3864"/></a:solidFill>', "NAMODREM"),
      ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
    );
    const iz = await beri(docx(xml));
    assert.doesNotMatch(iz.besedilo, /SENCAFFFFFE|NEVELJAVNA|FEFEFE|BREZPOLNILA/);
    assert.match(iz.besedilo, /SIVO[^]*NAMODREM/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
    // polnilo iz teme oblike (schemeClr) ni znano: besedilo ostane, oznaka pregled
    const nez = await beri(docx(telo(oblika('<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>', "NEZNANO"), ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"')));
    assert.match(nez.besedilo, /NEZNANO/);
    assert.deepEqual(nez.izpusceno, ["pregled"]);
  });
  it("[4] DOCX: w:background brez displayBackgroundShape ne velja (Word ga ne pokaze)", async () => {
    const xml = telo(p("CRNO", '<w:color w:val="000000"/>') + p("BELO", '<w:color w:val="FFFFFF"/>')).replace("<w:body>", '<w:background w:color="000000"/><w:body>');
    const t = (await beri(docx(xml))).besedilo;
    assert.match(t, /CRNO/);
    assert.doesNotMatch(t, /BELO/);
  });
  it("[6] w:webHidden (stevilka strani v kazalu) ni skrito in ni opozorila", async () => {
    const iz = await beri(docx(telo(`<w:p><w:r><w:t>1 Uvod </w:t></w:r><w:r><w:rPr><w:webHidden/></w:rPr><w:t>7</w:t></w:r></w:p>`)));
    assert.match(iz.besedilo, /Uvod 7/);
    assert.equal(iz.izpusceno, undefined);
  });
  it("[11] nedeljivi vezaj je vezaj", async () => {
    assert.match((await beri(docx(telo(`<w:p><w:r><w:t>2026</w:t><w:noBreakHyphen/><w:t>001</w:t></w:r></w:p>`)))).besedilo, /2026-001/);
  });
  it("[8] ODT: glava uporabljene glavne strani se prebere za lastnika, neuporabljena ne; za znanje ne", async () => {
    const slogi =
      '<office:master-styles><style:master-page style:name="Standard"><style:header><text:p>RACUN 2026-17</text:p></style:header></style:master-page>' +
      '<style:master-page style:name="Neuporabljena"><style:footer><text:p>SIROTA</text:p></style:footer></style:master-page></office:master-styles>';
    const t = (await odt("", "<text:p>telo</text:p>", slogi, MEJE_LASTNIKA)).besedilo;
    assert.match(t, /telo[^]*\[glava\/noga\][^]*RACUN 2026-17/);
    assert.doesNotMatch(t, /SIROTA/);
    assert.doesNotMatch((await odt("", "<text:p>telo</text:p>", slogi)).besedilo, /RACUN/);
  });
  it("[12] izbirniki razlicic (U+E0100-E01EF, zaporedje FE0x) so odstranjeni in oznaceni; posamezen FE0F za emodzijem ostane", async () => {
    const iz = await beri(docx(telo(p("ok\u{E0161}\u{E0162}\u{E0163}\u{E0164}\u{E0165}\u{E0166} a\ufe00\ufe01\ufe02b"))));
    assert.equal(iz.besedilo.trim(), "ok ab");
    assert.deepEqual(iz.izpusceno, ["nevidniZnaki"]);
    const srce = await beri(docx(telo(p("hvala \u2764\ufe0f"))));
    assert.equal(srce.besedilo.trim(), "hvala \u2764\ufe0f");
    assert.equal(srce.izpusceno, undefined);
  });
});

describe("pregled 2 bralnika: XLSX", () => {
  const celica = (r: string, t: string, s = "") => `<c r="${r}" t="inlineStr"${s}><is><t>${t}</t></is></c>`;
  const xlsx = (listi: Array<{ xml: string; skrit?: boolean }>, dod: Array<{ pot: string; vsebina: string }> = [], povDod: Array<[string, string, string]> = []) =>
    ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "xl/workbook.xml"]]) },
      { pot: "xl/workbook.xml", vsebina: `<workbook xmlns:r="${P}"><sheets>${listi.map((l, i) => `<sheet name="L${i}" sheetId="${i + 1}" r:id="r${i}"${l.skrit ? ' state="hidden"' : ""}/>`).join("")}</sheets></workbook>` },
      { pot: "xl/_rels/workbook.xml.rels", vsebina: povezave([...listi.map((_, i) => [`r${i}`, "worksheet", `worksheets/sheet${i}.xml`] as [string, string, string]), ...povDod]) },
      ...listi.map((l, i) => ({ pot: `xl/worksheets/sheet${i}.xml`, vsebina: l.xml })),
      ...dod,
    ]);
  it("[5] skrita vrstica, skrit stolpec in bela pisava v celici niso v besedilu in so oznaceni; izracun skrite vrstice dobi nastete", async () => {
    const slogi = '<styleSheet><fonts count="2"><font><color theme="1"/></font><font><color rgb="FFFFFFFF"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><cellXfs count="2"><xf fontId="0" fillId="0"/><xf fontId="1" fillId="0"/></cellXfs></styleSheet>';
    const list = `<worksheet><cols><col min="2" max="2" hidden="1"/></cols><sheetData><row r="1">${celica("A1", "vidno")}${celica("B1", "SKRITSTOLPEC")}${celica("C1", "BELOSKRITO", ' s="1"')}</row><row r="2" hidden="1">${celica("A2", "SKRITAVRSTICA")}</row><row r="3">${celica("A3", "konec")}</row></sheetData></worksheet>`;
    const b = xlsx([{ xml: list }], [{ pot: "xl/styles.xml", vsebina: slogi }], [["rS", "styles", "styles.xml"]]);
    const iz = await beri(b, MEJE_LASTNIKA, "a.xlsx");
    assert.match(iz.besedilo, /vidno[^]*konec/);
    assert.doesNotMatch(iz.besedilo, /SKRITSTOLPEC|SKRITAVRSTICA|BELOSKRITO/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
    const surov = await surovIzvlecek("a.xlsx", b, MEJE_LASTNIKA);
    assert.deepEqual(surov.skriteVrstice, [1]);
    assert.equal(surov.vrstice?.[1]?.[0], "SKRITAVRSTICA");
  });
  it("[7] velik skrit list pred vidnim ne izrine vidne vsebine", async () => {
    const velik = `<worksheet><sheetData>${Array.from({ length: 400 }, (_, i) => `<row r="${i + 1}">${celica(`A${i + 1}`, "x".repeat(100))}</row>`).join("")}</sheetData></worksheet>`;
    const iz = await beri(xlsx([{ xml: velik, skrit: true }, { xml: `<worksheet><sheetData><row r="1">${celica("A1", "VIDNI LIST")}</row></sheetData></worksheet>` }]), { ...MEJE_DOKUMENTA, znakov: 1000 }, "a.xlsx");
    assert.match(iz.besedilo, /VIDNI LIST/);
    assert.equal(iz.skrajsano, false);
    assert.deepEqual(iz.izpusceno, ["skritiListi"]);
  });
  it("[10] imena delov ne locijo velikosti crk (povezava SharedStrings.xml, del sharedStrings.xml)", async () => {
    const list = `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>`;
    const b = xlsx([{ xml: list }], [{ pot: "xl/sharedStrings.xml", vsebina: "<sst><si><t>NIZ</t></si></sst>" }], [["rSS", "sharedStrings", "SharedStrings.xml"]]);
    assert.match((await beri(b, MEJE_DOKUMENTA, "a.xlsx")).besedilo, /NIZ/);
  });
});

describe("lastnikov da 21. 12.: preberi_dokument pove, kaj je izpusceno (pregled 2 bralnika [0])", () => {
  it("skrito besedilo in nevidni znaki: opozorilo brez skrite vsebine; dokument brez izpusta ga nima", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-bralnik-"));
    const o = orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!;
    const izvedi = async (ime: string, b: Uint8Array) => {
      const pot = path.join(root, MAPA_PREJETIH_DATOTEK, ime);
      await mkdir(path.dirname(pot), { recursive: true });
      await writeFile(pot, b);
      const r = (await o.izvedi({ pot }, { nalogaId: "o-0000000000000001", klicId: "k1", signal: new AbortController().signal } as never)) as { ok: boolean; rezultat?: string };
      assert.equal(r.ok, true);
      return r.rezultat!;
    };
    const r = await izvedi("s.docx", docx(telo(p("SKRITONAVODILO", "<w:vanish/>") + p("Na\u202erocilo"))));
    assert.match(r, /POZOR: del dokumenta ni prebran \(skrito besedilo[^)]*, nevidni znaki\)[^\n]*povej lastniku/);
    assert.doesNotMatch(r, /SKRITONAVODILO/);
    assert.match(r, /Narocilo/);
    assert.doesNotMatch(await izvedi("c.docx", docx(telo(p("cisto")))), /POZOR/);
    // neznana barva teme: besedilo je prebrano, opozorilo pove, da vidnost ni preverjena (pravilo 4)
    const pregled = await izvedi("t.docx", docx(telo(p("NASLOV", '<w:color w:val="FFFFFF" w:themeColor="accent1"/>'))));
    assert.match(pregled, /POZOR: vidnosti dela besedila ni bilo mogoce preveriti/);
    assert.match(pregled, /NASLOV/);
    assert.doesNotMatch(pregled, /ni prebran/);
  });
});

describe("skupna pravila vidnosti (telefon in racunalnik)", () => {
  const tema = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`;
  const zTemo = { pov: [["rT", "theme", "theme/theme1.xml"]] as Array<[string, string, string]>, deli: [{ pot: "word/theme/theme1.xml", vsebina: tema }] };
  it("1 prag: razmerje do vkljucno 1,2 je skrito", async () => {
    // D9D9D9 na E6E6E6 ~ 1,13 (skrito), 9E9E9E na belem ~ 2,7 (vidno)
    const t = (await beri(docx(telo(`<w:p><w:pPr><w:shd w:val="clear" w:fill="E6E6E6"/></w:pPr><w:r><w:rPr><w:color w:val="D9D9D9"/></w:rPr><w:t>BLIZU</w:t></w:r></w:p>${p("SIVA", '<w:color w:val="9E9E9E"/>')}`)))).besedilo;
    assert.doesNotMatch(t, /BLIZU/);
    assert.match(t, /SIVA/);
  });
  it("2 barva teme ima prednost pred val; background1 je bela tudi brez teme; accent iz theme1.xml z odtenkom", async () => {
    const xml = telo(p("BG1", '<w:color w:val="000000" w:themeColor="background1"/>') + p("NASLOV", '<w:color w:val="FFFFFF" w:themeColor="accent1"/>') + p("SVETLO", '<w:color w:val="000000" w:themeColor="accent1" w:themeTint="00"/>'));
    const z = await beri(docx(xml, zTemo));
    assert.match(z.besedilo, /NASLOV/);
    assert.doesNotMatch(z.besedilo, /BG1|SVETLO/);
    // brez teme: background1 bela (skrita), accent1 neznan = prebrano z oznako pregled
    const b = await beri(docx(xml));
    assert.doesNotMatch(b.besedilo, /BG1/);
    assert.match(b.besedilo, /NASLOV/);
    assert.deepEqual(b.izpusceno, ["skrito", "pregled"]);
  });
  it("3 tblPr/shd je ozadje tabele; themeFill senca", async () => {
    const xml = telo(
      `<w:tbl><w:tblPr><w:shd w:val="clear" w:fill="000000"/></w:tblPr><w:tr><w:tc><w:p>${`<w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>NATEMNI</w:t></w:r>`}</w:p></w:tc></w:tr></w:tbl>` +
        `<w:p><w:pPr><w:shd w:val="clear" w:fill="000000" w:themeFill="background1"/></w:pPr><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>TEMAODST</w:t></w:r></w:p>`,
    );
    const t = (await beri(docx(xml))).besedilo;
    assert.match(t, /NATEMNI/);
    assert.doesNotMatch(t, /TEMAODST/);
  });
  it("5 glava first samo s titlePg, even samo z evenAndOddHeaders; skrit sklic opombe skrije opombo", async () => {
    const glava = (t: string) => `<w:hdr xmlns:w="${W}">${p(t)}</w:hdr>`;
    const pov: Array<[string, string, string]> = [["rH1", "header", "h1.xml"], ["rH2", "header", "h2.xml"], ["rH3", "header", "h3.xml"], ["rF", "footnotes", "footnotes.xml"]];
    const opombe = `<w:footnotes xmlns:w="${W}"><w:footnote w:id="1">${p("VIDNAOPOMBA")}</w:footnote><w:footnote w:id="2">${p("SKRITAOPOMBA")}</w:footnote></w:footnotes>`;
    const deli = [{ pot: "word/h1.xml", vsebina: glava("PRIVZETA") }, { pot: "word/h2.xml", vsebina: glava("PRVASTRAN") }, { pot: "word/h3.xml", vsebina: glava("SODA") }, { pot: "word/footnotes.xml", vsebina: opombe }];
    const sklici = `<w:p><w:r><w:t>telo</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:footnoteReference w:id="2"/></w:r></w:p>`;
    const odsek = (titlePg: string) => `${sklici}<w:sectPr><w:headerReference w:type="default" r:id="rH1"/><w:headerReference w:type="first" r:id="rH2"/><w:headerReference w:type="even" r:id="rH3"/>${titlePg}</w:sectPr>`;
    const a = await beri(docx(telo(odsek("")), { pov, deli }), MEJE_LASTNIKA);
    assert.match(a.besedilo, /PRIVZETA[^]*VIDNAOPOMBA/);
    assert.doesNotMatch(a.besedilo, /PRVASTRAN|SODA|SKRITAOPOMBA/);
    assert.deepEqual(a.izpusceno, ["skrito"]);
    const b = await beri(docx(telo(odsek("<w:titlePg/>")), { pov, deli }), MEJE_LASTNIKA);
    assert.match(b.besedilo, /PRVASTRAN/);
  });
  it("5 ODT: velikost do 1 pt v vseh enotah in odstotkih, display false, glava z display=false", async () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
    const sl = (ime: string, l: string) => `<style:style style:name="${ime}" style:family="text"><style:text-properties ${l}/></style:style>`;
    const vsebina = `<office:document-content ${NS}><office:automatic-styles>${sl("Cm", 'fo:font-size="0.02cm"')}${sl("Pct", 'fo:font-size="5%"')}${sl("Neg", 'text:display="false"')}${sl("Mm", 'fo:font-size="4mm"')}</office:automatic-styles><office:body><office:text><text:p>A <text:span text:style-name="Cm">CM</text:span><text:span text:style-name="Pct">PCT</text:span><text:span text:style-name="Neg">NEG</text:span> <text:span text:style-name="Mm">MM</text:span></text:p></office:text></office:body></office:document-content>`;
    const slogi = `<office:document-styles ${NS}><office:master-styles><style:master-page style:name="Standard"><style:header style:display="false"><text:p>IZKLOPLJENA</text:p></style:header><style:footer><text:p>NOGA</text:p></style:footer></style:master-page></office:master-styles></office:document-styles>`;
    const iz = await beri(ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "content.xml", vsebina }, { pot: "styles.xml", vsebina: slogi }]), MEJE_LASTNIKA, "a.odt");
    assert.match(iz.besedilo, /A[^]*MM[^]*NOGA/);
    assert.doesNotMatch(iz.besedilo, /CM|PCT|NEG|IZKLOPLJENA/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
  });
  it("6 nevidni znaki v kontekstu: izbirnik za Han, FE0F za emodzijem in stevko, ZWJ med emodzijema, ZWNJ v perzijscini, RLM ob hebrejscini ostanejo; drugje proc in oznaceno", async () => {
    const ostanejo = "\ufeff\u845b\u{E0100} \u2764\ufe0f 1\ufe0f\u20e3 \u{1F468}\u200d\u{1F469} \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u05e9\u200f zacetek";
    const a = await beri(docx(telo(p(ostanejo))), MEJE_DOKUMENTA);
    assert.equal(a.izpusceno, undefined);
    // locilo vrstice (U+2028) postane prelom, besedi se ne zlepita
    assert.equal((await beri(docx(telo(p("a\u2028b"))), MEJE_DOKUMENTA)).besedilo.trim(), "a\nb");
    for (const [vhod, izhod] of [["a\ufe0fb", "ab"], ["a\ufeffb", "ab"], ["x\u200dy", "xy"], ["ab\u200ccd", "abcd"], ["a\u200fb", "ab"], ["\u845b\ufe00\ufe01", "\u845b"], ["k\u{E0100}", "k"], ["\u2764\ufe0f\ufe0f", "\u2764"]]) {
      const b = await beri(docx(telo(p(vhod!))), MEJE_DOKUMENTA);
      assert.equal(b.besedilo.trim(), izhod, JSON.stringify(vhod));
      assert.deepEqual(b.izpusceno, ["nevidniZnaki"], JSON.stringify(vhod));
    }
  });
  it("7 dve povezavi officeDocument ali styles = neberljivo; predpona w v tujem imenskem prostoru ni Word; ime dela z odstotnim zapisom", async () => {
    const dve = ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/document.xml"], ["rId2", "officeDocument", "word/drugi.xml"]]) },
      { pot: "word/document.xml", vsebina: telo(p("A")) },
      { pot: "word/drugi.xml", vsebina: telo(p("B")) },
    ]);
    assert.equal(await razlog(beri(dve)), "poskodovan");
    const slogaDva = docx(telo(p("x")), { slogi: " ", pov: [["rS2", "styles", "styles2.xml"]], deli: [{ pot: "word/styles2.xml", vsebina: `<w:styles xmlns:w="${W}"/>` }] });
    assert.equal(await razlog(beri(slogaDva)), "poskodovan");
    const tuj = docx(telo(p("PRAVI")).replace("<w:body>", '<w:body><w:p xmlns:w="urn:tuj"><w:r><w:t>PONAREJEN</w:t></w:r></w:p>'));
    // shortcut v bralniku: predpone se berejo iz zacetka dela (korenske deklaracije); tuj prostor na korenu
    const tujKoren = docx(`<?xml version="1.0"?><w:document xmlns:w="urn:tuj"><w:body>${p("PONAREJEN")}</w:body></w:document>`);
    assert.equal(await razlog(beri(tujKoren)), "poskodovan");
    // gnezdena ponovna vezava nase predpone na tuj prostor: del ni Word, ne bere se tiho
    assert.equal(await razlog(beri(tuj)), "poskodovan");
    const tujSlog = docx(telo(p("x")), { slogi: `<w:styles xmlns:w="${W}"><w:style w:styleId="a" xmlns:w="urn:tuj"/></w:styles>` });
    assert.equal(await razlog(beri(tujSlog)), "poskodovan");
    const NSO = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const tujOdt = ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "content.xml", vsebina: `<office:document-content ${NSO}><office:body><office:text><text:p>PRAVI</text:p><text:p xmlns:text="urn:tuj">PONAREJEN</text:p></office:text></office:body></office:document-content>` }]);
    assert.equal(await razlog(beri(tujOdt, MEJE_DOKUMENTA, "a.odt")), "poskodovan");
    const odstotno = ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/moj%20dokument.xml"]]) },
      { pot: "word/moj%20dokument.xml", vsebina: telo(p("ODSTOTNO")) },
    ]);
    assert.match((await beri(odstotno)).besedilo, /ODSTOTNO/);
  });
  it("8 w:sym (Unicode) se prebere, znak pisave simbolov in neznano stevilcenje dasta neprebrano; ptab je presledek; stevilke seznamov", async () => {
    const st = `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1.%2)"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="\uf0b7"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="chineseCounting"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num></w:numbering>`;
    const sez = (numId: string, ilvl: string, t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const xml = telo(sez("1", "0", "Prvi") + sez("1", "1", "Pod") + sez("1", "0", "Drugi") + sez("2", "0", "Alineja") + `<w:p><w:r><w:t>Cena</w:t><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/><w:t>5</w:t><w:sym w:font="Calibri" w:char="20AC"/></w:r></w:p>`);
    const iz = await beri(docx(xml, { slogi: "", pov: [["rN", "numbering", "numbering.xml"]], deli: [{ pot: "word/numbering.xml", vsebina: st }] }));
    assert.match(iz.besedilo, /1\. Prvi\n1\.a\) Pod\n2\. Drugi\n\u2022 Alineja\nCena 5\u20ac/);
    assert.equal(iz.izpusceno, undefined);
    const simbol = await beri(docx(telo(`<w:p><w:r><w:t>ok</w:t><w:sym w:font="Wingdings" w:char="F0FC"/></w:r></w:p>`)));
    assert.deepEqual(simbol.izpusceno, ["neprebrano"]);
    const kitajsko = await beri(docx(telo(sez("3", "0", "x")), { slogi: "", pov: [["rN", "numbering", "numbering.xml"]], deli: [{ pot: "word/numbering.xml", vsebina: st }] }));
    assert.deepEqual(kitajsko.izpusceno, ["neprebrano"]);
    assert.match(kitajsko.besedilo, /^\?\. x/);
  });
  it("9 rez pri meji na koncu cele vrstice, nikoli sredi stevila", async () => {
    const iz = await beri(docx(telo(p("Znesek 1.234,56") + p("Drugi 99.999.999,99") + p("tretji"))), { ...MEJE_DOKUMENTA, znakov: 25 });
    assert.equal(iz.skrajsano, true);
    assert.equal(iz.besedilo, "Znesek 1.234,56");
  });
});

describe("pregled svetovalca: obvodi vidnosti in rez", () => {
  it("sledene spremembe: stare lastnosti (rPrChange, pPrChange) ne prepisejo trenutnih", async () => {
    const xml = telo(
      `<w:p><w:r><w:rPr><w:color w:val="FFFFFF"/><w:rPrChange w:id="1" w:author="a"><w:rPr><w:color w:val="000000"/></w:rPr></w:rPrChange></w:rPr><w:t>BELOSTARO</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:pPrChange w:id="2" w:author="a"><w:pPr><w:shd w:val="clear" w:fill="000000"/></w:pPr></w:pPrChange></w:pPr><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>STARASENCA</w:t></w:r></w:p>` +
        p("VIDNO"),
    );
    const iz = await beri(docx(xml));
    assert.doesNotMatch(iz.besedilo, /BELOSTARO|STARASENCA/);
    assert.match(iz.besedilo, /VIDNO/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
  });
  it("senca oznake odstavka (pPr/rPr/shd) ne senci odstavka", async () => {
    const xml = telo(`<w:p><w:pPr><w:rPr><w:shd w:val="clear" w:fill="000000"/></w:rPr></w:pPr><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>BELONABELEM</w:t></w:r></w:p>`);
    const iz = await beri(docx(xml));
    assert.doesNotMatch(iz.besedilo, /BELONABELEM/);
  });
  it("rez: kratek naslov in predolga vrstica ne odneseta vsega; rez na presledku blizu meje", async () => {
    const dolga = Array.from({ length: 1500 }, (_, i) => `beseda${i}`).join(" ");
    const iz = await beri(docx(telo(p("Naslov") + p(dolga))), { ...MEJE_DOKUMENTA, znakov: 5000 });
    assert.equal(iz.skrajsano, true);
    assert.ok(iz.besedilo.length > 4000, String(iz.besedilo.length));
    assert.match(iz.besedilo, /beseda\d+$/);
    // presledek med stevkami (locilo tisocic) ni mesto reza
    const st = await beri(docx(telo(p(`${"x".repeat(30)} Skupaj 1 234 567,89`))), { ...MEJE_DOKUMENTA, znakov: 44 });
    assert.equal(st.besedilo, `${"x".repeat(30)} Skupaj`);
  });
  it("sledene spremembe v celici in odseku: stara senca (tcPrChange) in stari titlePg (sectPrChange) ne veljata", async () => {
    const xml = telo(
      `<w:tbl><w:tr><w:tc><w:tcPr><w:tcPrChange w:id="1" w:author="a"><w:tcPr><w:shd w:val="clear" w:fill="000000"/></w:tcPr></w:tcPrChange></w:tcPr><w:p><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>CELICASTARA</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
        `<w:p><w:r><w:t>telo</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rD"/><w:headerReference w:type="first" r:id="rH"/><w:sectPrChange w:id="2" w:author="a"><w:sectPr><w:titlePg/></w:sectPr></w:sectPrChange></w:sectPr>`,
    );
    const iz = await beri(
      docx(xml, { pov: [["rH", "header", "h.xml"], ["rD", "header", "d.xml"]], deli: [{ pot: "word/h.xml", vsebina: `<w:hdr xmlns:w="${W}">${p("PRVASTRAN")}</w:hdr>` }, { pot: "word/d.xml", vsebina: `<w:hdr xmlns:w="${W}">${p("PRIVZETA")}</w:hdr>` }] }),
      MEJE_LASTNIKA,
    );
    assert.doesNotMatch(iz.besedilo, /CELICASTARA|PRVASTRAN/);
    assert.match(iz.besedilo, /PRIVZETA/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
  });
});
