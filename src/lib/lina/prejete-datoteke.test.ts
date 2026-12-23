import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { randomBytes } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { NAJVEC_BAJTOV_DATOTEKE, NAJVEC_PREJETIH_DATOTEK, shraniPrejetoDatoteko, varnoIme } from "./prejete-datoteke.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100, 1)]);

/** ZIP z enim neskrcenim vnosom (ustvariZip ga praviloma stisne). */
function neskrcenZip(ime: string, vsebina: Buffer): Buffer {
  const stisnjen = deflateRawSync(vsebina);
  const z = ustvariZip([{ pot: ime, vsebina }]);
  const i = z.indexOf(stisnjen);
  if (i < 0) return z; // ustvariZip je vsebino pustil neskrceno
  const lokalna = Buffer.concat([z.subarray(0, i), vsebina]);
  const imenik = Buffer.from(z.subarray(i + stisnjen.length));
  lokalna.writeUInt16LE(0, 8); lokalna.writeUInt32LE(vsebina.length, 18); lokalna.writeUInt32LE(vsebina.length, 22);
  imenik.writeUInt16LE(0, 10); imenik.writeUInt32LE(vsebina.length, 20); imenik.writeUInt32LE(vsebina.length, 24);
  imenik.writeUInt32LE(lokalna.length, imenik.length - 6);
  return Buffer.concat([lokalna, imenik]);
}

describe("prejete datoteke s telefona (E0f b)", () => {
  it("shrani PDF z varnim imenom v mapo, datoteka 0600", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const r = await shraniPrejetoDatoteko(root, "Talking with psychopaths - Čšž (WeLib.org).pdf", pdf);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.ok(r.pot.startsWith(path.join(root, "prejete-datoteke") + path.sep));
    assert.match(r.ime, /^[a-z0-9]+-[0-9a-f]{6}-[A-Za-z0-9._-]+\.pdf$/);
    assert.equal((await stat(r.pot)).mode & 0o777, 0o600);
  });

  it("ime iz zahteve nikoli ne pobegne iz mape", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const r = await shraniPrejetoDatoteko(root, "../../etc/passwd.pdf", pdf);
    assert.ok(r.ok);
    if (r.ok) assert.ok(r.pot.startsWith(path.join(root, "prejete-datoteke") + path.sep));
    assert.equal(varnoIme("a/b\\c.PDF")?.ime, "c.pdf");
  });

  it("zavrne neznano pripono, lazni PDF, binarni txt, prazno in preveliko", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.exe", pdf), { ok: false, razlog: "pripona" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.pdf", Buffer.from("MZ lazni")), { ok: false, razlog: "vsebina" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.txt", Buffer.from([65, 0, 66])), { ok: false, razlog: "vsebina" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.txt", Buffer.alloc(0)), { ok: false, razlog: "prazna" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.pdf", Buffer.alloc(NAJVEC_BAJTOV_DATOTEKE + 1, 1)), { ok: false, razlog: "prevelika" });
    assert.deepEqual(await readdir(root), []);
  });

  // Telefon pošlje CSV kot »ime.csv.txt« in preglednico kot »ime.xlsx.zip« (starejši računalnik drugih končnic ne sprejme). Orodji
  // preberi_dokument in izracunaj_tabelo berejo po končnici, zato mora datoteka na disku dobiti pravo.
  const zip = (imena: string[]) => ustvariZip(imena.map((pot) => ({ pot, vsebina: Buffer.from("<x/>") })));
  const ooxml = (jedro: string) => zip(["[Content_Types].xml", "_rels/.rels", jedro]);
  const koncnica = async (ime: string, b: Buffer) => {
    const r = await shraniPrejetoDatoteko(await mkdtemp(path.join(tmpdir(), "lina-pd-")), ime, b);
    return r.ok ? r.ime.replace(/^[a-z0-9]+-[0-9a-f]{6}-/, "") : r.razlog;
  };

  it("tabela in dokument s telefona dobita pravo koncnico", async () => {
    assert.equal(await koncnica("Promet 2026.csv.txt", Buffer.from("a;b\n1;2\n")), "Promet_2026.csv");
    assert.equal(await koncnica("CENE.CSV.TXT", Buffer.from("a;b\n")), "CENE.csv");
    assert.equal(await koncnica("cenik.xlsx.zip", ooxml("xl/workbook.xml")), "cenik.xlsx");
    assert.equal(await koncnica(`${"a".repeat(55)}.xlsx.zip`, ooxml("xl/workbook.xml")), `${"a".repeat(55)}.xlsx`, "najdaljse ime s telefona (Priponke.kt imePreglednice)");
    assert.equal(await koncnica("pismo.docx.zip", ooxml("word/document2.xml")), "pismo.docx");
    assert.equal(await koncnica("pismo.odt.zip", zip(["mimetype", "content.xml", "META-INF/manifest.xml"])), "pismo.odt");
    assert.equal(await koncnica("cene.csv", Buffer.from("a;b\n")), "cene.csv");
    assert.equal(await koncnica("cenik.xlsx", ooxml("xl/workbook.xml")), "cenik.xlsx");
  });

  it("arhiv ostane arhiv, lazna preglednica je zavrnjena", async () => {
    assert.equal(await koncnica("projekt.zip", ooxml("xl/workbook.xml")), "projekt.zip", "ime brez .xlsx: uporabnik je poslal zip");
    assert.equal(await koncnica("zapiski.csv.md", Buffer.from("a")), "zapiski.csv.md");
    // macOS »Stisni« naredi cenik.xlsx.zip, v katerem je preglednica kot datoteka (tudi neskrcena, z lastnim imenikom)
    const vZipu = ustvariZip([{ pot: "cenik.xlsx", vsebina: ooxml("xl/workbook.xml") }]);
    assert.equal(await koncnica("cenik.xlsx.zip", vZipu), "cenik.xlsx.zip");
    const surov = neskrcenZip("cenik.xlsx", ooxml("xl/workbook.xml"));
    assert.ok(surov.includes("[Content_Types].xml"));
    assert.equal(await koncnica("cenik.xlsx.zip", surov), "cenik.xlsx.zip");
    assert.equal(await koncnica("cenik.xlsx.zip", zip(["cenik/[Content_Types].xml", "cenik/xl/workbook.xml"])), "cenik.xlsx.zip", "razpakirana preglednica v podmapi");
    assert.equal(await koncnica("cenik.xlsx", zip(["a.txt"])), "vsebina");
    assert.equal(await koncnica("cenik.xlsx", Buffer.from("PK\u0003\u0004", "latin1")), "vsebina");
    assert.equal(await koncnica("cenik.docx", Buffer.from("<html>")), "vsebina");
    assert.equal(await koncnica("cene.csv", Buffer.from([65, 0, 66])), "vsebina");
  });

  it("preglednica nad mejo dokumenta ostane zip (sprejme se do 50 MiB)", async () => {
    const velik = ustvariZip([{ pot: "[Content_Types].xml", vsebina: "<x/>" }, { pot: "xl/media/slika.png", vsebina: randomBytes(NAJVEC_BAJTOV_DATOTEKE) }]);
    assert.equal(await koncnica("velik.xlsx.zip", velik), "velik.xlsx.zip");
    assert.equal(await koncnica("velik.xlsx", velik), "prevelika");
  });

  it("mapa je omejena: 51. datoteka je sprejeta, najstarejsa se odstrani (0.2.44 Z4)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const imena: string[] = [];
    for (let i = 0; i < NAJVEC_PREJETIH_DATOTEK; i++) {
      const r = await shraniPrejetoDatoteko(root, `k${i}.txt`, Buffer.from("a"));
      assert.ok(r.ok);
      if (r.ok) imena.push(r.ime);
      await new Promise((x) => setTimeout(x, 2)); // razlicen casovni predpis v imenu
    }
    const r = await shraniPrejetoDatoteko(root, "x.txt", Buffer.from("a"));
    assert.ok(r.ok, JSON.stringify(r));
    const ostale = await readdir(path.join(root, "prejete-datoteke"));
    assert.equal(ostale.length, NAJVEC_PREJETIH_DATOTEK);
    assert.ok(!ostale.includes(imena[0]!), "najstarejsa datoteka je ostala");
    assert.ok(ostale.includes(imena[1]!) && ostale.includes(r.ok ? r.ime : ""));
  });

  it("tuja datoteka v mapi se ne brise; ce ni kaj odstraniti, je polno", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const mapa = path.join(root, "prejete-datoteke");
    await mkdir(mapa, { recursive: true });
    for (let i = 0; i < NAJVEC_PREJETIH_DATOTEK; i++) await writeFile(path.join(mapa, `tuja${i}.txt`), "a");
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.txt", Buffer.from("a")), { ok: false, razlog: "polno" });
    assert.equal((await readdir(mapa)).length, NAJVEC_PREJETIH_DATOTEK);
  });
});
