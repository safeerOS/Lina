/**
 * Lastnik 21. 12. 2026: »Zakaj lina izpustil stevilke kdo ji je to dovolil«, »Popravi kjer vidis napako«. Filter cen za znanje klicev
 * (cenik ni vir znanja, AGENTS.md) je od 12. 12. veljal tudi za lastnikove dokumente: zneski, kolicine in datumi so izginili brez besede.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { izvleciBesedilo, MEJE_DOKUMENTA, MEJE_LASTNIKA } from "./dokument-izvlecek.server.ts";
import { DATOTEKA_NAROCIL, uvoziNarocila } from "./narocila.server.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const CSV = new TextEncoder().encode("Dobavitelj;Datum;Znesek;Opomba\nPapirnica;2026-03-04;1.234,56;\nElektro;;99,90;5 kos\n");

/** s: 1 datum (vgrajen), 2 lasten datum z uro, 3 znesek z EUR in besedilom, 4 odstotek, 5 trajanje, 6 ura */
const SLOGI =
  '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="d\\.\\ m\\.\\ yyyy\\ hh:mm"/><numFmt numFmtId="165" formatCode="#,##0.00\\ [$EUR-424]&quot; dni&quot;"/>' +
  '<numFmt numFmtId="166" formatCode="[h]:mm"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs>' +
  '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="9"/><xf numFmtId="166"/><xf numFmtId="20"/></cellXfs></styleSheet>';
const P = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const povezave = (p: Array<[string, string, string]>) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${p.map(([id, tip, cilj]) => `<Relationship Id="${id}" Type="${P}/${tip}" Target="${cilj}"/>`).join("")}</Relationships>`;
/** Povezave paketa, kot jih zapise Excel: glavni del, en list, deljeni nizi in slogi. */
const POVEZAVE_XLSX = [
  { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "xl/workbook.xml"]]) },
  { pot: "xl/_rels/workbook.xml.rels", vsebina: povezave([["rId1", "worksheet", "worksheets/sheet1.xml"], ["rId2", "styles", "styles.xml"], ["rId3", "sharedStrings", "sharedStrings.xml"]]) },
];
const zListom = (zvezek: string) => zvezek.replace(/<workbook\s*\/>|<\/workbook>/, (z) => `${z === "</workbook>" ? "" : "<workbook>"}<sheets><sheet name="List1" sheetId="1" r:id="rId1" xmlns:r="${P}"/></sheets></workbook>`);
const xlsx = (vrstice: string, zvezek = "<workbook/>", slogi = SLOGI) =>
  ustvariZip([
    ...POVEZAVE_XLSX,
    { pot: "xl/workbook.xml", vsebina: zListom(zvezek) },
    { pot: "xl/styles.xml", vsebina: slogi },
    { pot: "xl/sharedStrings.xml", vsebina: "<sst><si><t>Dobavitelj</t></si><si><t>Papirnica</t></si></sst>" },
    { pot: "xl/worksheets/sheet1.xml", vsebina: `<worksheet><sheetData>${vrstice}</sheetData></worksheet>` },
  ]);
const beri = async (b: Uint8Array, ime = "racuni.xlsx") => (await izvleciBesedilo(ime, b, MEJE_LASTNIKA)).besedilo;

describe("lastnikove tabele ohranijo stevilke", () => {
  it("CSV: zneski, datumi in prazna polja ostanejo na svojem mestu", async () => {
    assert.equal(await beri(CSV, "racuni.csv"), "Dobavitelj | Datum | Znesek | Opomba\nPapirnica | 2026-03-04 | 1.234,56 | \nElektro |  | 99,90 | 5 kos");
  });

  it("XLSX: stevilke, datumi, odstotki, trajanje, logicne vrednosti in prazne celice", async () => {
    const b = xlsx(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="D1" t="inlineStr"><is><t>Znesek</t></is></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="1"><v>46085</v></c><c r="C2" s="2"><v>46085.5</v></c><c r="D2" s="3"><v>1234.5600000000001</v></c></row>' +
        '<row r="3"><c r="B3" s="4"><v>0.22</v></c><c r="C3" s="5"><v>1.0625</v></c><c r="D3" s="6"><v>0.75</v></c><c r="E3" t="b"><v>1</v></c><c r="F3" t="str"><f>A1</f><v>A &amp; B</v></c><c r="G3"><v>-7</v></c></row>',
    );
    assert.equal(await beri(b), "[list: List1]\nDobavitelj |  |  | Znesek\nPapirnica | 2026-03-04 | 2026-03-04 12:00 | 1234.56 EUR dni\n | 22% | 25:30 | 18:00 | DA | A & B | -7");
  });

  it("XLSX: koledar 1904, formula brez vrednosti in napaka v celici se povejo, ne izginejo", async () => {
    const b = xlsx('<row r="1"><c r="A1" s="1"><v>44623</v></c><c r="B1"><f>SUM(C1:C9)</f></c><c r="C1" t="e"><v>#DIV/0!</v></c></row>', '<workbook><workbookPr date1904="1"/></workbook>');
    assert.equal(await beri(b), "[list: List1]\n2026-03-04 | [formula brez izracunane vrednosti] | #DIV/0!");
  });

  it("XLSX brez slogov in brez naslovov celic: stevilke vseeno ostanejo", async () => {
    const b = ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "xl/workbook.xml"]]) },
      { pot: "xl/_rels/workbook.xml.rels", vsebina: povezave([["rId1", "worksheet", "worksheets/sheet1.xml"]]) },
      { pot: "xl/workbook.xml", vsebina: zListom("<workbook/>") },
      { pot: "xl/worksheets/sheet1.xml", vsebina: "<worksheet><sheetData><row><c><v>120</v></c><c><v>1E-3</v></c></row></sheetData></worksheet>" },
    ]);
    assert.equal(await beri(b), "[list: List1]\n120 | 0.001");
  });

  it("oddaljen naslov celice ne napihne vrstice in ne podre branja", async () => {
    assert.equal(await beri(xlsx('<row r="1"><c r="XFD1"><v>5</v></c></row>')), "[list: List1]\n5");
  });

  it("znanje za klice ostane brez cen (privzeto)", async () => {
    assert.equal((await izvleciBesedilo("racuni.csv", CSV)).besedilo.includes("1.234,56"), false);
    assert.equal((await izvleciBesedilo("racuni.xlsx", xlsx('<row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1"><v>77</v></c></row>'), MEJE_DOKUMENTA)).besedilo, "Papirnica");
  });

  it("uvoz narocil iz XLSX ohrani stevilko naloga, kolicino in rok (prej so stevilke izginile, stolpci pa se premaknili)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-narocila-"));
    const mapa = path.join(root, "vir");
    await mkdir(mapa);
    const n = (r: string, t: string) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
    const glava = `<row r="1">${n("A1", "Order no")}${n("B1", "Customer")}${n("C1", "Qty")}${n("D1", "Due date")}</row>`;
    await writeFile(path.join(mapa, "n.xlsx"), xlsx(`${glava}<row r="2"><c r="A2"><v>1042</v></c>${n("B2", "Demo")}<c r="C2"><v>10</v></c><c r="D2" s="1"><v>46388</v></c></row>`));
    assert.equal((await uvoziNarocila(mapa, root)).narocila, 1);
    const [z] = JSON.parse(await readFile(path.join(root, DATOTEKA_NAROCIL), "utf8")).narocila;
    assert.deepEqual([z.stevilka, z.stranka, z.kolicina, z.rok], ["1042", "Demo", 10, "2027-01-01"]);
  });

  it("DOCX: vrstica tabele ostane skupaj tudi ob prazni celici, glava dokumenta se prebere", async () => {
    const c = (t: string) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
    const b = ustvariZip([
      { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/document.xml"]]) },
      { pot: "word/_rels/document.xml.rels", vsebina: povezave([["rId7", "header", "header1.xml"]]) },
      { pot: "word/document.xml", vsebina: `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:tbl><w:tr>${c("Papir")}${c("")}${c("12,50")}</w:tr><w:tr>${c("Toner")}${c("2")}${c("99,90")}</w:tr></w:tbl><w:sectPr><w:headerReference w:type="default" r:id="rId7"/></w:sectPr></w:body></w:document>` },
      { pot: "word/header1.xml", vsebina: '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Racun 2026-117</w:t></w:r></w:p></w:hdr>' },
    ]);
    const vrstice = (await beri(b, "racun.docx")).split("\n").map((v) => v.replace(/\s+/g, " ").trim());
    assert.deepEqual(vrstice.filter(Boolean), ["Papir | | 12,50 |", "Toner | 2 | 99,90 |", "[glava]", "Racun 2026-117"]);
  });

  it("XLSX z zelo dolgo obliko in veliko slogi se prebere pravocasno", async () => {
    const oblika = Array.from({ length: 200_000 }, (_, i) => ((i * 7919) % 9973).toString(36).replace(/[dmyhsa]/g, "x")).join("");
    const slogi = `<styleSheet><numFmts><numFmt numFmtId="200" formatCode="${oblika}"/></numFmts><cellXfs>${'<xf numFmtId="200"/>'.repeat(5000)}</cellXfs></styleSheet>`;
    assert.equal(await beri(xlsx('<row r="1"><c r="A1" s="3"><v>5</v></c></row>', "<workbook/>", slogi)), "[list: List1]\n5");
  });

  it("orodje preberi_dokument vrne zneske in jasno pove, ce je prebran samo zacetek", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-tabela-"));
    const o = orodjaLine(root).find((x) => x.definicija.ime === "preberi_dokument")!;
    const izvedi = async (ime: string, b: Uint8Array) => {
      const pot = path.join(root, MAPA_PREJETIH_DATOTEK, ime);
      await mkdir(path.dirname(pot), { recursive: true });
      await writeFile(pot, b);
      return String(((await o.izvedi({ pot }, { root } as any)) as any).rezultat);
    };
    const r = await izvedi("racuni.csv", CSV);
    assert.match(r, /1\.234,56/);
    assert.doesNotMatch(r, /POZOR/);
    const dolg = await izvedi("dolg.csv", new TextEncoder().encode("a;1\n".repeat(200_000)));
    assert.match(dolg.slice(0, 300), /POZOR: prebran je samo zacetek/);
  });
});
