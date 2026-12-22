/**
 * Pregled bralnika 21. 12. 2026: do modela pride samo besedilo, ki ga Word, Excel ali Writer pokaze. mc:AlternateContent (ena veja),
 * glavni del in glave samo po povezavah paketa, EOCD in podvojena imena, skritost po slogih, gnezden tek, navodila obdelave, nevidni znaki,
 * skriti listi. Izpusceno je oznaceno (izpusceno), da lastnik izve. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { inflateRawSync } from "node:zlib";
import { besediloDocx, izvleciBesedilo, jedroRazclembe, ogrejBralnik, MEJE_DOKUMENTA, MEJE_LASTNIKA, NapakaDokumenta, surovIzvlecek } from "./dokument-izvlecek.server.ts";
import { jedroSlogovDocx } from "./dokument-docx-slogi.ts";
import { jedroDocx } from "./dokument-docx.ts";
import DOVOLJENO from "./dokument-dovoljeno.json" with { type: "json" };
import { jedroSlogovOdt } from "./dokument-odt-slogi.ts";
import { jedroOdt } from "./dokument-odt.ts";
import { jedroPostavitve } from "./dokument-postavitev.ts";
import { jedroSveta } from "./dokument-svet.ts";
import { jedroTabel } from "./dokument-tabele.ts";
import { jedroVidnosti } from "./dokument-vidnost.ts";
import { jedroXml } from "./dokument-xml.ts";
import { ustvariZip } from "./zunanja-koda.ts";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";

const P = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const povezave = (p: Array<[string, string, string]>) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${p.map(([id, tip, cilj]) => `<Relationship Id="${id}" Type="${tip.includes("://") ? tip : `${P}/${tip}`}" Target="${cilj}"/>`).join("")}</Relationships>`;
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
/** Deli bralnika v tem procesu (otrok na dokument je za stotine kratkih primerov prepocasen). */
const deliBralnika = () => {
  const x = jedroXml();
  const v = jedroVidnosti(x);
  const [svet, post] = [jedroSveta(x, DOVOLJENO), jedroPostavitve()];
  const [slogiDocx, slogiOdt] = [jedroSlogovDocx(x, v, svet), jedroSlogovOdt(x, v, svet)];
  return { x, v, svet, slogiDocx, slogiOdt, word: jedroDocx(x, v, svet, post, slogiDocx), writer: jedroOdt(x, v, svet, post, slogiOdt) };
};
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
      '<office:automatic-styles><style:style style:name="T1" style:family="text" style:parent-style-name="Skrit"/></office:automatic-styles>' +
      '<office:body><office:text><text:p>Vidno <text:span text:style-name="T1">SKRITO</text:span> naprej</text:p></office:text></office:body></office:document-content>';
    const slogi = '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:styles><style:style style:name="Skrit" style:family="text"><style:text-properties text:display="none"/></style:style></office:styles></office:document-styles>';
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
  it("[3] DOCX: skoraj bela senca, FEFEFE na belem in polje brez polnila skrijejo; polje s polnilom ne; neznano polnilo da oznako", async () => {
    const oblika = (spPr: string, t: string) =>
      `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="2540000" cy="508000"/><a:graphic><a:graphicData><wps:wsp><wps:spPr>${spPr}<a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr>` +
      `<wps:txbx><w:txbxContent><w:p>${bela(t)}</w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    const prostora = ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
    const xml = telo(
      `<w:p>${bela("SENCAFFFFFE", '<w:shd w:val="clear" w:fill="FFFFFE"/>')}${bela("FEFEFE", "", "FEFEFE")}${bela("SIVO", "", "A6A6A6")}</w:p>` +
        oblika("<a:noFill/>", "BREZPOLNILA") + oblika('<a:solidFill><a:srgbClr val="1F3864"/></a:solidFill>', "NAMODREM"),
      prostora,
    );
    const iz = await beri(docx(xml));
    assert.doesNotMatch(iz.besedilo, /SENCAFFFFFE|FEFEFE|BREZPOLNILA/);
    assert.match(iz.besedilo, /SIVO[^]*NAMODREM/);
    assert.deepEqual(iz.izpusceno, ["skrito"]);
    // polnilo iz teme oblike (schemeClr) ni znano: besedilo ostane, oznaka pregled
    const nez = await beri(docx(telo(oblika('<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>', "NEZNANO"), prostora)));
    assert.match(nez.besedilo, /NEZNANO/);
    assert.deepEqual(nez.izpusceno, ["pregled"]);
  });
  it("[4] DOCX: w:background brez displayBackgroundShape ne velja (Word ga ne pokaze)", async () => {
    const xml = telo(p("CRNO", '<w:color w:val="000000"/>') + p("BELO", '<w:color w:val="FFFFFF"/>')).replace("<w:body>", '<w:background w:color="000000"/><w:body>');
    const t = (await beri(docx(xml))).besedilo;
    assert.match(t, /CRNO/);
    assert.doesNotMatch(t, /BELO/);
  });
  it("[6] w:webHidden: v kazalu (stevilka strani) ni opozorila, drugod ga LibreOffice ne pokaze", async () => {
    const tek = (x: string) => `<w:r>${x}</w:r>`;
    const [zacetek, konec] = [tek('<w:fldChar w:fldCharType="begin"/>') + tek('<w:instrText> TOC \\h </w:instrText>') + tek('<w:fldChar w:fldCharType="separate"/>'), tek('<w:fldChar w:fldCharType="end"/>')];
    for (const [vKazalu, oznake] of [[true, undefined], [false, ["pregled"]]] as const) {
      const iz = await beri(docx(telo(`<w:p>${vKazalu ? zacetek : ""}${tek("<w:t>1 Uvod </w:t>")}${tek("<w:rPr><w:webHidden/></w:rPr><w:t>7</w:t>")}${vKazalu ? konec : ""}</w:p>`)));
      assert.match(iz.besedilo, /Uvod 7/);
      assert.deepEqual(iz.izpusceno, oznake);
    }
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

describe("pregled 22. 12.: navadne datoteke", () => {
  it("dokument z geslom pove »sifriran« (Office je vsebnik CFB, ODT ima encryption-data v manifestu); stari .doc ostane »vrsta«", async () => {
    const cfb = (tok: string) => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(1016), Buffer.from(tok, "utf16le"), Buffer.alloc(200)]);
    for (const ime of ["a.docx", "a.xlsx"]) assert.equal(await razlog(beri(cfb("EncryptedPackage"), MEJE_LASTNIKA, ime)), "sifriran");
    assert.equal(await razlog(beri(cfb("WordDocument"), MEJE_LASTNIKA, "a.doc")), "vrsta");
    const M = "urn:oasis:names:tc:opendocument:xmlns:manifest:1.0";
    const odt = (vnos: string) => ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "META-INF/manifest.xml", vsebina: `<manifest:manifest xmlns:manifest="${M}"><manifest:file-entry manifest:full-path="content.xml">${vnos}</manifest:file-entry></manifest:manifest>` }, { pot: "content.xml", vsebina: Buffer.from([1, 200, 3, 255]) }]);
    assert.equal(await razlog(beri(odt("<manifest:encryption-data/>"), MEJE_LASTNIKA, "a.odt")), "sifriran");
    assert.equal(await razlog(beri(odt(""), MEJE_LASTNIKA, "a.odt")), "kodiranje");
  });
  it("nicle ali prelom vrstice za koncem datoteke (posta, prenos) ne pokvarijo dokumenta", async () => {
    const b = docx(telo(p("x")));
    for (const rep of ["\0\0\0\0", "\r\n", "\n"]) assert.equal(await razlog(beri(Buffer.concat([b, Buffer.from(rep)]))), "uspeh");
  });
  it("XLSX za izracun: surove vrednosti brez valute, stevilke vrstic Excela, obmocja, zdruzena cez vrstice; prekrita celica je prazna in oznacena", async () => {
    const c = (r: string, x: string) => (/^\d/.test(x) ? `<c r="${r}" s="1"><v>${x}</v></c>` : `<c r="${r}" t="inlineStr"><is><t>${x}</t></is></c>`);
    const list = `<worksheet><sheetData><row r="1">${c("A1", "Skupina")}${c("B1", "Znesek")}</row><row r="3">${c("A3", "Hrana")}${c("B3", "1234.5")}</row><row r="4">${c("A4", "999")}${c("B4", "20")}</row><row r="7">${c("A7", "Pijaca")}${c("B7", "5")}</row></sheetData><mergeCells><mergeCell ref="A3:A5"/><mergeCell ref="A7:B7"/></mergeCells></worksheet>`;
    const b = ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["r1", "officeDocument", "xl/workbook.xml"]]) },
      { pot: "xl/workbook.xml", vsebina: `<workbook xmlns:r="${P}"><sheets><sheet name="A" sheetId="1" r:id="a"/></sheets></workbook>` },
      { pot: "xl/_rels/workbook.xml.rels", vsebina: povezave([["a", "worksheet", "worksheets/sheet1.xml"], ["s", "styles", "styles.xml"]]) },
      { pot: "xl/worksheets/sheet1.xml", vsebina: list },
      { pot: "xl/styles.xml", vsebina: '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><cellXfs><xf/><xf numFmtId="170"/></cellXfs></styleSheet>' },
    ]);
    const surov = await surovIzvlecek("a.xlsx", b, MEJE_LASTNIKA);
    assert.deepEqual(surov.vrstice, [["Skupina", "Znesek"], ["Hrana", "1234.5"], ["", "20"], ["Pijaca"]]);
    assert.deepEqual([surov.stevilkeVrstic, surov.zdruzene, surov.izpusceno], [[1, 3, 4, 7], [[1, 2, 0]], ["skrito"]]);
    assert.equal((await beri(b, MEJE_LASTNIKA, "a.xlsx")).besedilo, "[list: A]\nSkupina | Znesek\n[vrstica 2 prazna]\nHrana | 1234.50 €\n | 20.00 €\n[vrstici 5-6 prazni]\nPijaca");
    // znanje za klice ostane samo besedilo, brez imen listov in zneskov
    assert.equal((await beri(b, MEJE_DOKUMENTA, "a.xlsx")).besedilo, "Skupina\nHrana\nPijaca");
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

describe("lastnikov da 22. 12. 09:05: opozorilo za neprebrano pove, kaj res manjka", () => {
  it("komentar, grafikon in sledena sprememba: svoj stavek, loceno od skritega in nepreverjenega", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-bralnik-"));
    const o = orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!;
    const pozor = async (b: Uint8Array) => {
      const pot = path.join(root, MAPA_PREJETIH_DATOTEK, "a.docx");
      await mkdir(path.dirname(pot), { recursive: true });
      await writeFile(pot, b);
      const r = (await o.izvedi({ pot }, { nalogaId: "o-0000000000000001", klicId: "k1", signal: new AbortController().signal } as never)) as { rezultat?: string };
      return r.rezultat!.split("\n").filter((v) => v.startsWith("POZOR"));
    };
    const NEPREBRANO = /^POZOR: del vidne vsebine ni prebran \(npr\. komentar, sledena sprememba, grafikon, [^)]*enacba, znak posebne pisave ali stevilka seznama\): v besedilu spodaj manjka ali je nepopoln; povej lastniku\.$/;
    const komentar = docx(telo(p("Pogodba")), { pov: [["rK", "comments", "comments.xml"]], deli: [{ pot: "word/comments.xml", vsebina: `<w:comments xmlns:w="${W}"><w:comment w:id="1">${p("Popravi na 450 EUR")}</w:comment></w:comments>` }] });
    const grafikon = docx(telo(`${p("Porocilo")}<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rG"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`, ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"'));
    const sprememba = docx(telo(`<w:p><w:r><w:t xml:space="preserve">Cena </w:t></w:r><w:del w:id="1" w:author="a"><w:r><w:delText>500</w:delText></w:r></w:del><w:ins w:id="2" w:author="a"><w:r><w:t>450</w:t></w:r></w:ins></w:p>`));
    for (const [ime, b] of [["komentar", komentar], ["grafikon", grafikon], ["sledena sprememba", sprememba]] as const) {
      const v = await pozor(b);
      assert.equal(v.length, 1, ime);
      assert.match(v[0]!, NEPREBRANO, ime);
    }
    const vse = await pozor(docx(telo(p("Skrito", "<w:vanish/>") + p("Neznana barva", '<w:color w:val="FFFFFF" w:themeColor="accent1"/>') + `<w:p><w:r><w:t>Cena</w:t></w:r><w:del w:id="1" w:author="a"><w:r><w:delText>500</w:delText></w:r></w:del></w:p>`)));
    assert.equal(vse.length, 3);
    assert.match(vse[0]!, /^POZOR: del dokumenta ni prebran \(skrito besedilo[^)]*\): Word ali Excel ga ne pokazeta, zato ga ni v besedilu spodaj; povej lastniku\.$/);
    assert.match(vse[1]!, NEPREBRANO);
    assert.match(vse[2]!, /^POZOR: vidnosti dela besedila ni bilo mogoce preveriti/);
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
  it("2 barva teme in val: usklajena velja (background1 je bela tudi brez teme, odtenek se izracuna), nasprotje je prebrano z oznako", async () => {
    const xml = (bg: string, naslov: string, svetlo: string) =>
      telo(p("BG1", `<w:color w:val="${bg}" w:themeColor="background1"/>`) + p("NASLOV", `<w:color w:val="${naslov}" w:themeColor="accent1"/>`) + p("SVETLO", `<w:color w:val="${svetlo}" w:themeColor="accent1" w:themeTint="00"/>`));
    const z = await beri(docx(xml("FFFFFF", "4F81BD", "FFFFFF"), zTemo));
    assert.equal(z.besedilo.trim(), "NASLOV");
    assert.deepEqual(z.izpusceno, ["skrito"]);
    // Word vzame temo, LibreOffice val
    const n = await beri(docx(xml("000000", "FFFFFF", "000000"), zTemo));
    assert.equal(n.besedilo.trim(), "BG1\nNASLOV\nSVETLO");
    assert.deepEqual(n.izpusceno, ["pregled"]);
    // brez teme: background1 bela (skrita), accent1 neznan = prebrano z oznako pregled
    const b = await beri(docx(xml("FFFFFF", "FFFFFF", "FFFFFF")));
    assert.doesNotMatch(b.besedilo, /BG1/);
    assert.match(b.besedilo, /NASLOV/);
    assert.deepEqual(b.izpusceno, ["skrito", "pregled"]);
  });
  it("3 tblPr/shd je ozadje tabele; themeFill senca", async () => {
    const xml = telo(
      `<w:tbl><w:tblPr><w:shd w:val="clear" w:fill="000000"/></w:tblPr><w:tr><w:tc><w:p>${`<w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>NATEMNI</w:t></w:r>`}</w:p></w:tc></w:tr></w:tbl>` +
        `<w:p><w:pPr><w:shd w:val="clear" w:fill="FFFFFF" w:themeFill="background1"/></w:pPr><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>TEMAODST</w:t></w:r></w:p>`,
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
    assert.match(a.besedilo, /telo \[opomba: VIDNAOPOMBA\][^]*PRIVZETA/);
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
  it("8 w:sym (Unicode) se prebere, znak pisave simbolov in neznano stevilcenje dasta neprebrano; ptab je tabulator (»1<tab>234,00« ni 1 234,00); stevilke seznamov", async () => {
    const st = `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1.%2)"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="\uf0b7"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="chineseCounting"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num></w:numbering>`;
    const sez = (numId: string, ilvl: string, t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const xml = telo(sez("1", "0", "Prvi") + sez("1", "1", "Pod") + sez("1", "0", "Drugi") + sez("2", "0", "Alineja") + `<w:p><w:r><w:t>Cena</w:t><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/><w:t>5</w:t><w:sym w:font="Calibri" w:char="20AC"/></w:r></w:p>`);
    const iz = await beri(docx(xml, { slogi: "", pov: [["rN", "numbering", "numbering.xml"]], deli: [{ pot: "word/numbering.xml", vsebina: st }] }));
    assert.match(iz.besedilo, /1\. Prvi\n1\.a\) Pod\n2\. Drugi\n\u2022 Alineja\nCena\t5\u20ac/);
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

/**
 * Skupna tabela primerov telefona in racunalnika (pravilo 15): nov primer gre v to datoteko, ne v kodo tega preizkusa. Isto datoteko bere
 * VidnostPrimeriTest.kt; sestava paketa je opisana v njenem polju »navodilo«.
 */
describe("skupna tabela primerov vidnosti (telefon in racunalnik)", () => {
  type Primer = { id: string; vrsta: string; deli: Record<string, string>; povezave?: string[][]; vsebuje?: string[]; neVsebuje?: string[]; oznake?: string[]; neberljiv?: boolean; razlog?: string; najvecZnakov?: number; kodiranje?: Record<string, "utf-16le" | "utf-16be" | "latin1"> };
  const TABELA = JSON.parse(readFileSync(new URL("../../../openline/android/samostojna/src/test/resources/dokumenti/vidnost-primeri.json", import.meta.url), "utf8")) as {
    prostori: Record<string, string>;
    primeri: Primer[];
    primeriTabel: Primer[];
    primeriVrednosti: Array<Omit<Primer, "vsebuje"> & { element: string; atribut: string; cisto: string[]; pregled: string[] }>;
  };
  /** Vrednosti tik na meji tabele dovoljenega (cisto) in tik zunaj nje (pregled): »@@« v delih je vrednost, besedilo »Vidno« ostane vedno. */
  const VREDNOSTI: Primer[] = TABELA.primeriVrednosti.flatMap((q) =>
    [...q.cisto.map((v) => [v, false] as const), ...q.pregled.map((v) => [v, true] as const)].map(([v, zunaj]) => ({
      ...q,
      id: `${q.id} = ${v}`,
      deli: Object.fromEntries(Object.entries(q.deli).map(([pot, x]) => [pot, x.replaceAll("@@", () => v)])),
      vsebuje: ["Vidno"],
      oznake: zunaj ? ["NEPREVERJENO"] : [],
    })),
  );
  const NS = Object.entries(TABELA.prostori).map(([k, v]) => ` xmlns:${k}="${v}"`).join("");
  const KORENI: Array<[RegExp, string]> = [[/^word\/styles\d*\.xml$/, "w:styles"], [/^word\/settings\.xml$/, "w:settings"], [/^word\/header\d*\.xml$/i, "w:hdr"], [/^word\/footer\d*\.xml$/, "w:ftr"], [/^word\/footnotes\.xml$/, "w:footnotes"], [/^content\.xml$/, "office:document-content"], [/^styles\.xml$/, "office:document-styles"]];
  const ovij = (ime: string, x: string): string => {
    if (/^(?:\ufeff|<\?xml)/.test(x)) return x; // cel del
    const koren = (k: string, notri: string) => (x.startsWith(`<${k}`) ? x : `<${k}${NS}>${notri}</${k}>`);
    if (ime === "word/document.xml") return koren("w:document", /^<w:(body|background)/.test(x) ? x : `<w:body>${x}</w:body>`);
    if (ime.startsWith("word/theme/")) return koren("a:theme", `<a:themeElements><a:clrScheme name="t">${x}</a:clrScheme></a:themeElements>`);
    const k = KORENI.find(([r]) => r.test(ime))?.[1];
    return k ? koren(k, x) : x;
  };
  /** Del v kodiranju iz primera (latin1: znak je bajt), sicer UTF-8. */
  const bajti = (v: Primer, pot: string, x: string): Buffer => {
    const k = v.kodiranje?.[pot];
    return k === "utf-16be" ? Buffer.from(x, "utf16le").swap16() : Buffer.from(x, k === "utf-16le" ? "utf16le" : (k ?? "utf8"));
  };
  const paket = (v: Primer): Uint8Array => {
    if (v.vrsta === "csv") return bajti(v, "a.csv", v.deli["a.csv"]!);
    const deli = Object.entries(v.deli).map(([pot, x]) => ({ pot, vsebina: bajti(v, pot, ovij(pot, x)) }));
    if (v.vrsta === "odt") return ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "META-INF/manifest.xml", vsebina: "<manifest/>" }, ...deli]);
    if (v.vrsta === "xlsx") return ustvariZip([{ pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "xl/workbook.xml"]]) }, ...deli]);
    const pov = v.povezave ?? deli.flatMap(({ pot }) => {
      const vrsta = pot.startsWith("word/theme/") ? "theme" : /^word\/(header|footer|footnotes|endnotes|styles|settings|comments)\d*\.xml$/.exec(pot)?.[1];
      return vrsta ? [[vrsta === "theme" ? vrsta : pot.slice(5, -4), vrsta, pot.slice(5)]] : [];
    });
    const privzeti = [
      { pot: "[Content_Types].xml", vsebina: "<Types/>" },
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/document.xml"]]) },
      { pot: "word/_rels/document.xml.rels", vsebina: povezave(pov as Array<[string, string, string]>) },
    ];
    return ustvariZip([...privzeti.filter(({ pot }) => !v.deli[pot]), ...deli]);
  };
  /** Oznake namizja v skupnih imenih; komentarje in sledene spremembe (PREGLED) namizje javi z isto oznako kot NEPREBRANO. */
  const RAZLOGI: Record<string, string> = { sken: "pdfSken" };
  const SKUPNA: Record<string, string> = { skrito: "SKRITO", nevidniZnaki: "SKRITO", skritiListi: "SKRITO", pregled: "NEPREVERJENO", neprebrano: "NEPREBRANO" };
  it("vsi primeri skozi pravi izvleciBesedilo (locen proces)", async () => {
    const primeri = [...TABELA.primeri, ...TABELA.primeriTabel];
    assert.ok(primeri.length >= 250, "tabela primerov ni cela");
    const napake: string[] = [];
    for (const v of primeri) {
      const iz = await beri(paket(v), { ...MEJE_LASTNIKA, ...(v.najvecZnakov ? { znakov: v.najvecZnakov } : {}) }, `a.${v.vrsta}`).catch((e: unknown) => e as NapakaDokumenta);
      if (v.neberljiv || iz instanceof Error) {
        if (!v.neberljiv || !(iz instanceof NapakaDokumenta)) napake.push(`${v.id}: ${iz instanceof Error ? `napaka ${iz.message}` : "pricakovan neberljiv"}`);
        else if (v.razlog && iz.razlog !== (RAZLOGI[v.razlog] ?? v.razlog)) napake.push(`${v.id}: razlog ${iz.razlog}, pricakovan ${v.razlog}`);
        continue;
      }
      for (const x of v.vsebuje ?? []) if (!iz.besedilo.includes(x)) napake.push(`${v.id}: manjka »${x}« v »${iz.besedilo}«`);
      for (const x of v.neVsebuje ?? []) if (iz.besedilo.includes(x)) napake.push(`${v.id}: ne bi smelo biti »${x}« v »${iz.besedilo}«`);
      const oznake = [...new Set([...(iz.izpusceno ?? []).map((x) => SKUPNA[x]!), ...(iz.skrajsano ? ["DELNO"] : [])])].sort().join();
      const pricakovane = [...new Set((v.oznake ?? []).map((x) => (x === "PREGLED" ? "NEPREBRANO" : x)))].sort().join();
      if (oznake !== pricakovane) napake.push(`${v.id}: oznake [${oznake}], pricakovano [${pricakovane}]`);
    }
    assert.equal(napake.join("\n"), "", `${napake.length} napak v ${primeri.length} primerih`);
  });
  it("vrednosti na meji tabele dovoljenega nimajo oznake, tik zunaj nje imajo NEPREVERJENO; besedilo ostane", async () => {
    const d = deliBralnika();
    const jedro = jedroRazclembe(inflateRawSync, () => Promise.reject(new Error("brez PDF")), d.x, d.v, d.svet, d.slogiDocx, d.slogiOdt, d.word, d.writer, jedroTabel(d.x, d.v));
    const napake: string[] = [];
    for (const v of VREDNOSTI) {
      const iz = await jedro.izvleci(`a.${v.vrsta}`, paket(v), { ...MEJE_LASTNIKA, brezSkritih: true, prikaz: true });
      const oznake = (iz.izpusceno ?? []).map((x) => SKUPNA[x]).join();
      if (!iz.besedilo?.includes("Vidno") || oznake !== v.oznake!.join()) napake.push(`${v.id}: [${oznake}] »${iz.besedilo}«`);
    }
    assert.equal(napake.join("\n"), "", `${napake.length} napak v ${VREDNOSTI.length} vrednostih`);
  });
  it("vsako koncno pravilo tabele dovoljenega (obseg, nabor, neznan element) ima primer vrednosti na meji in zunaj nje", () => {
    const ima = (vrsta: string, imena: string, atributi: string) => TABELA.primeriVrednosti.some((q) => q.vrsta === vrsta && imena.split(" ").includes(q.element) && atributi.split(" ").includes(q.atribut) && q.pregled.length > 0);
    const brez: string[] = [];
    for (const vrsta of ["docx", "odt"] as const) {
      for (const [imena, pravila] of Object.entries(DOVOLJENO[vrsta])) {
        if (imena === "v:image") continue; // besedilo v njem je vedno oznaceno
        if (pravila === null ? !ima(vrsta, imena, "") : typeof pravila === "object" && Object.entries(pravila).some(([a, obseg]) => obseg !== "*" && obseg !== "razresi" && !ima(vrsta, imena, a))) brez.push(imena);
      }
    }
    assert.deepEqual(brez, []);
  });
});

describe("bralnik: poskodovan del ni tiho skrajsan", () => {
  it("nepravilno gnezden ali odrezan XML je neberljiv (Word ga ne odpre), ne tiho krajsi", async () => {
    const cel = telo(p("PRVI") + p("DRUGI"));
    assert.equal(await razlog(beri(docx(cel.replace("<w:t>DRUGI</w:t></w:r></w:p>", "<w:t>DRUGI</w:t></w:p></w:r>")))), "poskodovan");
    assert.equal(await razlog(beri(docx(cel.slice(0, cel.indexOf("DRUGI"))))), "poskodovan");
    assert.equal(await razlog(beri(docx(cel, { slogi: '<w:style w:styleId="A"><w:rPr>' }))), "poskodovan");
    assert.equal(await razlog(beri(docx(cel))), "uspeh");
  });
  it("ogrevanje prvega otroka: vzorca sta se prebrala (sicer predpomnilnik nima bralnih funkcij in je vsako branje pocasnejse)", () => {
    const d = deliBralnika();
    const [word, writer] = ogrejBralnik(d.v, d.slogiDocx, d.slogiOdt, d.word, d.writer);
    assert.match(word!, /^1\. naslov[^]*besedilo[^]*celica 1[^|]*\| celica 2/);
    assert.match(writer!, /^1\. tocka  1\ncelica  1/);
  });
  it("enacba: ulomek in potenca ne postaneta eno stevilo, zgradba je oznacena (neprebrano)", async () => {
    const m = (t: string) => `<m:r><m:t>${t}</m:t></m:r>`;
    const xml = `<w:p><w:r><w:t xml:space="preserve">Delez </w:t></w:r><m:oMath><m:f><m:num>${m("12")}</m:num><m:den>${m("5")}</m:den></m:f></m:oMath><w:r><w:t xml:space="preserve"> in </w:t></w:r><m:oMath><m:sSup><m:e>${m("10")}</m:e><m:sup>${m("6")}</m:sup></m:sSup></m:oMath></w:p>`;
    const iz = await beri(docx(telo(xml, ' xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"')));
    assert.match(iz.besedilo, /^Delez \(12\)\/\(5\) {1,2}in 10\^\(6\)/);
    assert.deepEqual(iz.izpusceno, ["neprebrano"]);
  });
  it("isti slog tabele ima na drugem mestu, z drugim videzom ali za nedolocenim slogom drugo oblikovanje (predpomnilnik razlicic)", async () => {
    const bela = '<w:rPr><w:color w:val="FFFFFF"/></w:rPr>';
    const slog = (pogoj: string, dod = "") => `<w:style w:type="table" w:styleId="T"${dod}>${pogoj ? `<w:tblStylePr w:type="${pogoj}">${bela}</w:tblStylePr>` : bela}</w:style>`;
    const celica = (vsebina: string, tcPr = "") => `<w:tc><w:tcPr>${tcPr}</w:tcPr>${vsebina}</w:tc>`;
    const tabela = (videz: string, vrstice: string[][], tblStyle = '<w:tblStyle w:val="T"/>') => `<w:tbl><w:tblPr>${tblStyle}<w:tblLook w:val="${videz}"/></w:tblPr>${vrstice.map((v) => `<w:tr>${v.join("")}</w:tr>`).join("")}</w:tbl>`;
    const c = (t: string) => celica(p(t));
    for (const [ime, slogi, xml, vidno, oznake] of [
      ["videz", slog("firstRow"), tabela("0020", [[c("A1")]]) + tabela("0000", [[c("B1")]]), ["B1"], ["skrito"]],
      ["vrstica", slog("firstRow"), tabela("0020", [[c("A1")], [c("B1")]]), ["B1"], ["skrito"]],
      ["stolpec", slog("firstCol"), tabela("0080", [[c("A1"), c("B1")]]), ["B1"], ["skrito"]],
      ["perioda pasov", slog("band2Horz"), tabela("0000", [[c("B1")], [c("A1")], [c("B2")], [c("A2")]]), ["B1", "B2"], ["skrito"]],
      ["mreza (zdruzena celica pred njo)", slog("band1Vert"), tabela("0000", [[c("A1"), c("B1")]]) + tabela("0000", [[celica(p("A2"), '<w:gridSpan w:val="2"/>'), c("B2")]]), ["B1", "B2"], ["pregled", "skrito"]],
      ["privzeti slog", slog("", ' w:default="1"'), tabela("0000", [[c("A1")]]) + tabela("0000", [[c("B1")]], ""), ["B1"], ["pregled", "skrito"]],
      ["nedolocen slog odstavka v celici", slog(""), tabela("0000", [[c("A1")]]) + tabela("0000", [[celica('<w:p><w:pPr><w:pStyle w:val="Ni"/></w:pPr></w:p>' + p("B1"))]]), ["B1"], ["pregled", "skrito"]],
    ] as const) {
      const iz = await beri(docx(telo(xml), { slogi }), MEJE_LASTNIKA);
      assert.deepEqual([iz.besedilo.match(/[AB]\d/g), [...(iz.izpusceno ?? [])].sort()], [[...vidno], [...oznake]], ime);
    }
  });
  it("senca gnezdene tabele (slog in tblPr/shd) ne velja za besedilo za njo v zunanji celici", async () => {
    const notranja = `<w:tbl><w:tblPr><w:tblStyle w:val="T"/><w:shd w:val="clear" w:color="auto" w:fill="000000"/></w:tblPr><w:tr><w:tc>${p("Notri", '<w:color w:val="FFFFFF"/>')}</w:tc></w:tr></w:tbl>`;
    const slogi = '<w:style w:type="table" w:styleId="T"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="1F3864"/></w:tcPr></w:style>';
    const za = async (barva: string) => {
      const iz = await beri(docx(telo(`<w:tbl><w:tr><w:tc>${notranja}${p("ZNESEK 100", `<w:color w:val="${barva}"/>`)}</w:tc></w:tr></w:tbl>`), { slogi }), MEJE_LASTNIKA);
      return [iz.besedilo.includes("Notri"), iz.besedilo.includes("ZNESEK 100"), iz.izpusceno];
    };
    assert.deepEqual(await za("000000"), [true, true, undefined]);
    assert.deepEqual(await za("FFFFFF"), [true, false, ["skrito"]]);
  });
  it("rez: zelo dolgo stevilo brez presledkov se ne prereze", async () => {
    const iz = await beri(docx(telo(p(`Znesek${"7".repeat(3000)}`))), { ...MEJE_DOKUMENTA, znakov: 2500 });
    assert.deepEqual([iz.besedilo, iz.skrajsano], ["Znesek", true]);
  });
  it("preberi_dokument: pri predolgem dokumentu pove, da zneski v neprebranem delu niso znani (pravilo 9)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-bralnik-"));
    const pot = path.join(root, MAPA_PREJETIH_DATOTEK, "dolg.csv");
    await mkdir(path.dirname(pot), { recursive: true });
    await writeFile(pot, "Miza;10,50\n".repeat(60_000));
    const r = (await orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!.izvedi({ pot }, { nalogaId: "o-0000000000000001", klicId: "k1", signal: new AbortController().signal } as never)) as { rezultat?: string };
    assert.match(r.rezultat!.slice(0, 400), /POZOR: prebran je samo zacetek dokumenta[^\n]*zneskov in vsot v neprebranem delu ne poznas/);
    assert.match(r.rezultat!, /Miza \| 10,50$/);
  });
});

/**
 * Hitra razlicica nakljucnih generatorjev (stalno seme): resnico racuna preizkus sam, brez kode bralnika. Barve so izbrane tako, da je par
 * neviden natanko takrat, ko sta v isti skupini (bela, skoraj bela in rumena na beli ali med seboj; druge samo same s seboj).
 */
describe("neodvisni pregled 22. 12.: globina, komentar, meje", () => {
  const odt = (vsebina: string, slogi = "") => {
    const ns = ["office", "text", "style", "table", "fo"].map((x) => `xmlns:${x}="urn:oasis:names:tc:opendocument:xmlns:${x === "fo" ? "xsl-fo-compatible" : x}:1.0"`).join(" ");
    return ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "content.xml", vsebina: `<office:document-content ${ns}><office:automatic-styles>${slogi}</office:automatic-styles><office:body><office:text>${vsebina}</office:text></office:body></office:document-content>` }]);
  };

  it("DOCX: 60 gnezdenih tabel se prebere v roku (prej je vsaka raven delo podvojila), globlje od seste ravni z oznako", async () => {
    const gnezdi = (n: number, mreza: string): string => (n ? `<w:tbl>${mreza}<w:tr><w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>${gnezdi(n - 1, mreza)}${p(`Raven ${n}`)}</w:tc></w:tr></w:tbl>` : p("DNO"));
    for (const mreza of ['<w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid>', ""]) {
      const iz = await beri(docx(telo(gnezdi(60, mreza))));
      assert.match(iz.besedilo, /DNO/);
      assert.deepEqual(iz.izpusceno, ["pregled"]);
      assert.equal((await beri(docx(telo(gnezdi(5, mreza))))).izpusceno, undefined);
    }
  });

  it("komentar da isto oznako pri privzetih in lastnikovih mejah, v DOCX in ODT", async () => {
    const a = docx(telo(p("Vidno")), { pov: [["rK", "comments", "comments.xml"]], deli: [{ pot: "word/comments.xml", vsebina: `<w:comments xmlns:w="${W}"><w:comment w:id="1">${p("Opazka")}</w:comment></w:comments>` }] });
    const b = odt("<text:p>Vidno<office:annotation><text:p>Opazka</text:p></office:annotation></text:p>");
    for (const meje of [MEJE_DOKUMENTA, MEJE_LASTNIKA]) for (const [ime, d] of [["a.docx", a], ["a.odt", b]] as const) {
      const iz = await beri(d, meje, ime);
      assert.deepEqual([iz.besedilo.trim(), iz.izpusceno], ["Vidno", ["neprebrano"]], ime);
    }
  });

  it("ZIP z vec vnosi od meje je zavrnjen", async () => {
    const vnosi = Array.from({ length: MEJE_DOKUMENTA.vnosov }, (_, i) => ({ pot: `x/${i}`, vsebina: "" }));
    assert.equal(await razlog(beri(docx(telo(p("Vidno")), { deli: vnosi }))), "bomba");
  });

  it("CDATA je dobesedno besedilo: &amp; v njem ni znak &", async () => {
    assert.equal((await beri(docx(telo(p("<![CDATA[R&amp;D < 5]]>"))))).besedilo.trim(), "R&amp;D < 5");
  });

  it("w:noWrap v tabeli stalnih sirin: predolga vrstica je odrezana (oznaka), kratka ne", async () => {
    const tabela = (t: string) => docx(telo(`<w:tbl><w:tblPr><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="1600"/><w:gridCol w:w="1600"/></w:tblGrid><w:tr>${[t, "Drugi"].map((x) => `<w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/><w:noWrap/></w:tcPr>${p(x)}</w:tc>`).join("")}</w:tr></w:tbl>`));
    assert.deepEqual((await beri(tabela("Predolgo besedilo, ki se v celici ne prelomi"))).izpusceno, ["pregled"]);
    assert.equal((await beri(tabela("Kratko"))).izpusceno, undefined);
  });

  it("ODT: celica s smerjo od desne na levo ima oznako (LibreOffice sosednjih celic ne pokaze)", async () => {
    const tabela = (smer: string) => odt(`<table:table><table:table-column/><table:table-column/><table:table-row><table:table-cell table:style-name="C"><text:p>Prva</text:p></table:table-cell><table:table-cell><text:p>Druga</text:p></table:table-cell></table:table-row></table:table>`, `<style:style style:name="C" style:family="table-cell"><style:table-cell-properties style:writing-mode="${smer}"/></style:style>`);
    assert.deepEqual((await beri(tabela("rl-tb"), MEJE_DOKUMENTA, "a.odt")).izpusceno, ["pregled"]);
    assert.equal((await beri(tabela("lr-tb"), MEJE_DOKUMENTA, "a.odt")).izpusceno, undefined);
  });
});

describe("nakljucni dokumenti s stalnim semenom", () => {
  const nakljucno = (seme: number) => () => {
    seme = (seme + 0x6d2b79f5) | 0;
    let t = Math.imul(seme ^ (seme >>> 15), 1 | seme);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  type Nakljucje = () => number;
  const eden = <T>(r: Nakljucje, x: readonly T[]): T => x[Math.floor(r() * x.length)]!;
  const BARVE = ["FFFFFF", "FEFEFE", "FFFF00", "000000", "1F3864", "C00000"] as const;
  const nevidno = (a: string, b: string) => a === b || (BARVE.indexOf(a as never) < 3 && BARVE.indexOf(b as never) < 3);
  type L = { barva?: string; senca?: string; poudarek?: string; mala?: boolean; skrit?: boolean };
  /** Prva dolocena vrednost po verigi. */
  const prva = <K extends keyof L>(veriga: L[], k: K): L[K] => veriga.find((x) => x[k] !== undefined)?.[k];
  const presodi = (veriga: L[], plasti: Array<string | undefined>): boolean => {
    if (prva(veriga, "skrit") || prva(veriga, "mala")) return false;
    const pod = [prva(veriga, "poudarek"), prva(veriga, "senca"), ...plasti].find((b) => b !== undefined && b !== "brez") ?? "FFFFFF";
    return !nevidno(prva(veriga, "barva") ?? "000000", pod);
  };
  const preveri = (besedilo: string, izpusceno: string[] | undefined, resnica: Map<string, boolean>, opis: string) => {
    for (const [t, vidno] of resnica) assert.equal(besedilo.includes(t), vidno, `${opis}: ${t} ${vidno ? "je vidno in manjka" : "je skrito in je v izidu"}`);
    assert.deepEqual(izpusceno ?? [], [...resnica.values()].includes(false) ? ["skrito"] : [], `${opis}: oznake`);
  };
  const lastnosti = (r: Nakljucje, delez: number): L => ({
    ...(r() < delez ? { barva: eden(r, BARVE) } : {}),
    ...(r() < delez * 0.5 ? { senca: eden(r, [...BARVE, "brez"]) } : {}),
    ...(r() < delez * 0.1 ? { mala: r() < 0.5 } : {}),
  });

  it("DOCX: veriga tek, znak, odstavek, tabela, privzeto; ozadje poudarek, senca, odstavek, celica, slog tabele", async () => {
    const shd = (b: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${b === "brez" ? "auto" : b}"/>`;
    const rPr = (l: L, dod = "") =>
      `<w:rPr>${dod}${l.skrit ? "<w:vanish/>" : ""}${l.barva ? `<w:color w:val="${l.barva}"/>` : ""}${l.mala !== undefined ? `<w:sz w:val="${l.mala ? 2 : 22}"/>` : ""}${l.poudarek ? `<w:highlight w:val="${{ FFFF00: "yellow", "000000": "black", brez: "none" }[l.poudarek]}"/>` : ""}${l.senca ? shd(l.senca) : ""}</w:rPr>`;
    for (let d = 0; d < 14; d++) {
      const r = nakljucno(4000 + d);
      const [z1, z2, o1, o2, t] = [lastnosti(r, 0.4), lastnosti(r, 0.4), lastnosti(r, 0.3), lastnosti(r, 0.3), lastnosti(r, 0.3)] as [L, L, L, L, L];
      const [so1, so2, sc] = [r() < 0.4 ? eden(r, [...BARVE, "brez"]) : undefined, r() < 0.4 ? eden(r, [...BARVE, "brez"]) : undefined, r() < 0.5 ? eden(r, BARVE) : undefined];
      const slog = (v: string, id: string, l: L, dod = "") => `<w:style w:type="${v}" w:styleId="${id}">${dod}${rPr(l)}</w:style>`;
      const slogi =
        slog("character", "Z1", z1) + slog("character", "Z2", z2, '<w:basedOn w:val="Z1"/>') + slog("paragraph", "O1", o1, so1 ? `<w:pPr>${shd(so1)}</w:pPr>` : "") + slog("paragraph", "O2", o2, `<w:basedOn w:val="O1"/>${so2 ? `<w:pPr>${shd(so2)}</w:pPr>` : ""}`) +
        `<w:style w:type="table" w:styleId="T">${rPr(t)}${sc ? `<w:tcPr>${shd(sc)}</w:tcPr>` : ""}</w:style>`;
      const resnica = new Map<string, boolean>();
      let xml = "";
      for (let i = 0; i < 40; i++) {
        const [tek, zs, os, vTabeli] = [lastnosti(r, 0.5), eden(r, ["", "Z1", "Z2"]), eden(r, ["", "O1", "O2"]), r() < 0.5];
        if (r() < 0.15) tek.poudarek = eden(r, ["FFFF00", "000000", "brez"]);
        if (r() < 0.05) tek.skrit = true;
        const [so, celica] = [r() < 0.25 ? eden(r, [...BARVE, "brez"]) : undefined, vTabeli && r() < 0.3 ? eden(r, BARVE) : undefined];
        const veriga = [tek, ...(zs === "Z2" ? [z2, z1] : zs ? [z1] : []), ...(os === "O2" ? [o2, o1] : os ? [o1] : []), ...(vTabeli ? [t] : [])];
        const odstavek = [so, ...(os === "O2" ? [so2, so1] : os ? [so1] : [])].find((b) => b !== undefined);
        // samodejna barva na poudarku je v LibreOffice in Wordu razlicna: tu je barva takrat vedno dolocena
        if (prva(veriga, "poudarek") && prva(veriga, "poudarek") !== "brez" && prva(veriga, "barva") === undefined) tek.barva = "C00000";
        const samodejna = prva(veriga, "barva") === undefined;
        const beseda = `Q${d}x${i}Q`;
        resnica.set(beseda, samodejna ? !prva(veriga, "skrit") && !prva(veriga, "mala") : presodi(veriga, [odstavek, ...(vTabeli ? [celica, sc] : [])]));
        const odst = `<w:p><w:pPr>${os ? `<w:pStyle w:val="${os}"/>` : ""}${so ? shd(so) : ""}</w:pPr><w:r>${rPr(tek, zs ? `<w:rStyle w:val="${zs}"/>` : "")}<w:t>${beseda}</w:t></w:r></w:p>`;
        xml += vTabeli ? `<w:tbl><w:tblPr><w:tblStyle w:val="T"/><w:tblLook w:val="0000"/></w:tblPr><w:tr><w:tc><w:tcPr>${celica ? shd(celica) : ""}</w:tcPr>${odst}</w:tc></w:tr></w:tbl>` : odst;
      }
      const iz = await beri(docx(telo(xml), { slogi }), MEJE_LASTNIKA);
      preveri(iz.besedilo, iz.izpusceno, resnica, `DOCX seme ${4000 + d}`);
    }
  });

  it("ODT: gnezdeni spani, slog odstavka s starsem, privzeti slog; ozadje span, odstavek, celica, vrstica, tabela", async () => {
    const NSO = ["office", "text", "style", "table"].map((x) => `xmlns:${x}="urn:oasis:names:tc:opendocument:xmlns:${x}:1.0"`).join(" ") + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
    const ozadje = (b?: string) => (b ? ` fo:background-color="${b === "brez" ? "transparent" : `#${b}`}"` : "");
    const znak = (l: L) => `<style:text-properties${l.barva ? ` fo:color="#${l.barva}"` : ""}${l.mala !== undefined ? ` fo:font-size="${l.mala ? "0.3mm" : "11pt"}"` : ""}${l.skrit !== undefined ? ` text:display="${l.skrit ? "none" : "true"}"` : ""}${ozadje(l.senca)}/>`;
    for (let d = 0; d < 14; d++) {
      const r = nakljucno(5000 + d);
      const resnica = new Map<string, boolean>();
      let [samodejni, imenovani, xml] = ["", "", ""];
      let n = 0;
      // enaki slogi so en slog (tako shrani tudi LibreOffice): isti slog zato stoji v razlicnih okoljih, predpomnilnik bralnika tega ne sme zamenjati
      const ze = new Map<string, string>();
      const enkrat = (kljuc: string, zapisi: (ime: string) => void) => {
        if (!ze.has(kljuc)) zapisi(`S${n}`), ze.set(kljuc, `S${n++}`);
        return ze.get(kljuc)!;
      };
      const slog = (druzina: string, vsebina: string, stars = "") =>
        enkrat(`${druzina}|${stars}|${vsebina}`, (ime) => void (samodejni += `<style:style style:name="${ime}" style:family="${druzina}"${stars ? ` style:parent-style-name="${stars}"` : ""}>${vsebina}</style:style>`));
      const imenovan = (druzina: string, vsebina: string) => enkrat(`I|${druzina}|${vsebina}`, (ime) => void (imenovani += `<style:style style:name="${ime}" style:family="${druzina}">${vsebina}</style:style>`));
      const skritost = (l: L): L => (r() < 0.1 ? { ...l, skrit: r() < 0.6 } : l);
      for (let i = 0; i < 30; i++) {
        const [odst, stars] = [skritost(lastnosti(r, 0.4)), lastnosti(r, 0.4)];
        const [bo, bs] = [r() < 0.3 ? eden(r, [...BARVE, "brez"]) : undefined, r() < 0.3 ? eden(r, [...BARVE, "brez"]) : undefined];
        const os = slog("paragraph", `<style:paragraph-properties${ozadje(bo)}/>${znak(odst)}`, imenovan("paragraph", `<style:paragraph-properties${ozadje(bs)}/>${znak(stars)}`));
        const plasti = r() < 0.4 ? [0, 0, 0].map(() => (r() < 0.4 ? eden(r, [...BARVE, "brez"]) : undefined)) : null;
        const odprti: L[] = [];
        const beseda = (k: number) => {
          const t = `Q${d}x${i}x${k}Q`;
          resnica.set(t, presodi([...odprti, odst, stars, { barva: "000000" }], [bo ?? bs, ...(plasti ?? [])]));
          return t;
        };
        let [zacetek, konec] = [beseda(0), ""];
        for (let k = 1; k <= eden(r, [1, 2, 3]); k++) {
          const s = skritost(lastnosti(r, 0.45));
          odprti.unshift(s);
          zacetek += `<text:span text:style-name="${slog("text", znak(s))}">${beseda(k)}`;
          konec += "</text:span>";
        }
        const p = `<text:p text:style-name="${os}">${zacetek}${konec}</text:p>`;
        xml += plasti ? `<table:table table:style-name="${slog("table", `<style:table-properties${ozadje(plasti[2])}/>`)}"><table:table-row table:style-name="${slog("table-row", `<style:table-row-properties${ozadje(plasti[1])}/>`)}"><table:table-cell table:style-name="${slog("table-cell", `<style:table-cell-properties${ozadje(plasti[0])}/>`)}">${p}</table:table-cell></table:table-row></table:table>` : p;
      }
      const b = ustvariZip([
        { pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" },
        { pot: "content.xml", vsebina: `<office:document-content ${NSO}><office:automatic-styles>${samodejni}</office:automatic-styles><office:body><office:text>${xml}</office:text></office:body></office:document-content>` },
        { pot: "styles.xml", vsebina: `<office:document-styles ${NSO}><office:styles><style:default-style style:family="paragraph"><style:text-properties fo:color="#000000"/></style:default-style>${imenovani}</office:styles></office:document-styles>` },
      ]);
      const iz = await beri(b, MEJE_LASTNIKA, "a.odt");
      preveri(iz.besedilo, iz.izpusceno, resnica, `ODT seme ${5000 + d}`);
    }
  });

  it("stevilke veckravnih seznamov v DOCX in ODT so enake lastnemu stetju", async () => {
    const NSO = ["office", "text", "style"].map((x) => `xmlns:${x}="urn:oasis:names:tc:opendocument:xmlns:${x}:1.0"`).join(" ");
    for (let d = 0; d < 6; d++) {
      const r = nakljucno(6000 + d);
      const zacetki = [eden(r, [1, 1, 4]), eden(r, [1, 1, 3]), 1];
      const ravni: number[] = [0];
      while (ravni.length < 40) ravni.push(Math.min(2, Math.floor(r() * (ravni.at(-1)! + 2))));
      const stevci: number[] = [];
      const pricakovano = ravni.map((l, i) => {
        stevci[l] = stevci[l] === undefined ? zacetki[l]! : stevci[l]! + 1;
        stevci.length = l + 1;
        return `${stevci.join(".")}. T${i}`;
      });
      const stevilcenje = `<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0">${zacetki.map((z, l) => `<w:lvl w:ilvl="${l}"><w:start w:val="${z}"/><w:numFmt w:val="decimal"/><w:lvlText w:val="${[1, 2, 3].slice(0, l + 1).map((k) => `%${k}`).join(".")}."/></w:lvl>`).join("")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
      const xml = ravni.map((l, i) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${eden(r, [1, 2])}"/></w:numPr></w:pPr><w:r><w:t>T${i}</w:t></w:r></w:p>`).join("");
      const a = await beri(docx(telo(xml), { pov: [["rN", "numbering", "numbering.xml"]], deli: [{ pot: "word/numbering.xml", vsebina: stevilcenje }] }), MEJE_LASTNIKA);
      assert.deepEqual([a.besedilo.trim().split("\n"), a.izpusceno], [pricakovano, undefined], `DOCX seme ${6000 + d}`);
      let [odt, odprtih] = ["", 0];
      ravni.forEach((l, i) => {
        for (; odprtih > l + 1; odprtih--) odt += "</text:list-item></text:list>";
        odt += odprtih === l + 1 ? "</text:list-item><text:list-item>" : `<text:list${odprtih ? "" : ' text:style-name="L"'}><text:list-item>`;
        odprtih = l + 1;
        odt += `<text:p>T${i}</text:p>`;
      });
      odt += "</text:list-item></text:list>".repeat(odprtih);
      const nivoji = zacetki.map((z, l) => `<text:list-level-style-number text:level="${l + 1}" style:num-format="1" style:num-suffix="." text:display-levels="${l + 1}" text:start-value="${z}"/>`).join("");
      const b = await beri(ustvariZip([{ pot: "mimetype", vsebina: "application/vnd.oasis.opendocument.text" }, { pot: "content.xml", vsebina: `<office:document-content ${NSO}><office:automatic-styles><text:list-style style:name="L">${nivoji}</text:list-style></office:automatic-styles><office:body><office:text>${odt}</office:text></office:body></office:document-content>` }]), MEJE_LASTNIKA, "a.odt");
      assert.deepEqual([b.besedilo.trim().split("\n"), b.izpusceno], [pricakovano, undefined], `ODT seme ${6000 + d}`);
    }
  });
});
