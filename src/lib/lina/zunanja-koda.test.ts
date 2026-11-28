import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import {
  izracunajRazlike,
  razclenGithubPovezavo,
  razcleniVarenZip,
  ustvariZip,
} from "./zunanja-koda.ts";

describe("zunanja-koda: cista logika", () => {
  it("ustvariZip in razcleniVarenZip: popoln krog za veljavne datoteke", () => {
    const datoteke = [
      { pot: "src/index.ts", vsebina: "console.log(\"Hello\");\n" },
      { pot: "README.md", vsebina: "# Moj Projekt\nOpis projekta.\n" },
    ];
    const zipBuf = ustvariZip(datoteke);
    const izid = razcleniVarenZip(zipBuf);
    assert.ok(izid.ok);
    assert.equal(izid.vnosi.length, 2);
    assert.equal(izid.vnosi[0].pot, "src/index.ts");
    assert.equal(izid.vnosi[0].vsebina.toString("utf8"), "console.log(\"Hello\");\n");
    assert.equal(izid.vnosi[1].pot, "README.md");
    assert.equal(izid.vnosi[1].vsebina.toString("utf8"), "# Moj Projekt\nOpis projekta.\n");
  });

  it("zavrnitev Zip Slip: poti z .. ali absolutne poti ali poševnice nazaj", () => {
    // 1. ustvariZip takoj zavrne neveljavno pot
    assert.throws(() => ustvariZip([{ pot: "../nevarno.txt", vsebina: "x" }]), /nadmapo/);
    assert.throws(() => ustvariZip([{ pot: "mapa\\\\zloba.txt", vsebina: "x" }]), /posevnico nazaj/);

    // 2. Surovo sestavljen ZIP z zlonamernim imenom v glavi
    const name = Buffer.from("../pobeg.txt", "utf8");
    const data = Buffer.from("vsebina", "utf8");
    const crc = crc32(data);

    const lfh = Buffer.alloc(30 + name.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(0, 8); // stored
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(data.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(name.length, 26);
    name.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + name.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(0, 10);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(data.length, 20);
    cdh.writeUInt32LE(data.length, 24);
    cdh.writeUInt16LE(name.length, 28);
    cdh.writeUInt32LE(0, 42);
    name.copy(cdh, 46);

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(lfh.length + data.length, 16);

    const zipZlonamerni = Buffer.concat([lfh, data, cdh, eocd]);
    const r = razcleniVarenZip(zipZlonamerni);
    assert.equal(r.ok, false);
    assert.match(r.napaka, /nadmapo/);
  });

  it("zavrnitev zip bombe z visokim razmerjem stiskanja", () => {
    // 1 MB praznih bajtov (0x00), ki se stisnejo v zelo malo bajtov
    const velikost = 500 * 1024;
    const prazno = Buffer.alloc(velikost, 0);
    const z = ustvariZip([{ pot: "ogromno.bin", vsebina: prazno }]);
    // Nastavimo nizko mejo razmerja stiskanja za preizkus
    const r = razcleniVarenZip(z, {
      najvecBajtovZip: 10 * 1024 * 1024,
      najvecBajtovSkupaj: 10 * 1024 * 1024,
      najvecDatotek: 10,
      najvecBajtovDatoteke: 10 * 1024 * 1024,
      najvecjeRazmerjeStiskanja: 50,
    });
    assert.equal(r.ok, false);
    assert.match(r.napaka, /potencialna zip bomba/);
  });

  it("zavrnitev prekoracitve stevila datotek ali skupne velikosti", () => {
    const d = [
      { pot: "a.txt", vsebina: "1" },
      { pot: "b.txt", vsebina: "2" },
      { pot: "c.txt", vsebina: "3" },
    ];
    const z = ustvariZip(d);
    const r = razcleniVarenZip(z, {
      najvecBajtovZip: 1000,
      najvecBajtovSkupaj: 1000,
      najvecDatotek: 2, // meja je 2, vnosov pa 3
      najvecBajtovDatoteke: 1000,
      najvecjeRazmerjeStiskanja: 200,
    });
    assert.equal(r.ok, false);
    assert.match(r.napaka, /prevec vnosov/);
  });

  it("zavrnitev simlinkov in sifriranih datotek", () => {
    // Rocno pripravimo glavo z Unix mode za simlink (0120000)
    const name = Buffer.from("povezava.txt", "utf8");
    const data = Buffer.from("/etc/passwd", "utf8");
    const crc = crc32(data);
    const comp = deflateRawSync(data);

    const lfh = Buffer.alloc(30 + name.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(comp.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(name.length, 26);
    name.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + name.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(comp.length, 20);
    cdh.writeUInt32LE(data.length, 24);
    cdh.writeUInt16LE(name.length, 28);
    // Unix simlink mode: 0o120777
    cdh.writeUInt32LE((0o120777 * 0x10000) >>> 0, 38);
    cdh.writeUInt32LE(0, 42);
    name.copy(cdh, 46);

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(lfh.length + comp.length, 16);

    const zipSymlink = Buffer.concat([lfh, comp, cdh, eocd]);
    const r = razcleniVarenZip(zipSymlink);
    assert.equal(r.ok, false);
    assert.match(r.napaka, /Simbolne povezave/);
  });

  it("izracunajRazlike: vrne natancne vrsticne razlike in sha256 zgostitev", () => {
    const staro = new Map([
      ["a.txt", "vrstica 1\nvrstica 2\n"],
      ["odstrani.txt", "zbisi me\n"],
    ]);
    const novo = new Map([
      ["a.txt", "vrstica 1\nvrstica 2 spremenjena\nnova vrstica\n"],
      ["dodano.txt", "jaz sem nova\n"],
    ]);

    const dif = izracunajRazlike(staro, novo);
    assert.equal(dif.spremenjene.length, 1);
    assert.equal(dif.spremenjene[0], "a.txt");
    assert.equal(dif.dodane.length, 1);
    assert.equal(dif.dodane[0], "dodano.txt");
    assert.equal(dif.odstranjene.length, 1);
    assert.equal(dif.odstranjene[0], "odstrani.txt");
    assert.ok(dif.diffBesedilo.includes("+jaz sem nova"));
    assert.ok(dif.diffBesedilo.includes("-zbisi me"));
    assert.equal(typeof dif.sha256, "string");
    assert.equal(dif.sha256.length, 64);
  });

  it("razclenGithubPovezavo: preverja veljavne in zavraca tuje ali neveljavne", () => {
    const p1 = razclenGithubPovezavo("https://github.com/torvalds/linux");
    assert.ok(p1.ok);
    assert.equal(p1.owner, "torvalds");
    assert.equal(p1.repo, "linux");
    assert.equal(p1.ref, undefined);

    const p2 = razclenGithubPovezavo("https://github.com/safeer-si/lina/tree/v0.2.14");
    assert.ok(p2.ok);
    assert.equal(p2.owner, "safeer-si");
    assert.equal(p2.repo, "lina");
    assert.equal(p2.ref, "v0.2.14");

    // Tuji gostitelj
    const p3 = razclenGithubPovezavo("https://gitlab.com/user/repo");
    assert.equal(p3.ok, false);
    assert.match(p3.napaka, /github\.com/);

    // Neveljavno ime / poskus vbrizga
    const p4 = razclenGithubPovezavo("https://github.com/user/repo/tree/../../etc/passwd");
    assert.equal(p4.ok, false);
  });
});
