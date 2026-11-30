/**
 * Naloga 81 (iz POROCILA-57 §9): v kartici »Učenje iz izkušenj« sta »Izbriši« (veščina, nagrobnik) in »Pozabi vse izkušnje« brisala
 * ob prvem kliku. Kot drugi izbrisi v Lini (lhPotrdi, uciPotrdi, ktPocistiPotrdi) zahtevata drugi klik s potrditvenim besedilom.
 * Projekt nima jsdom: preverjeno z branjem izvorne kode komponente.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { en2, sl2 } from "../../components/lina2/besedila.ts";

const vir = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../components/lina2/ucenje-izkusenj-kartica.tsx"), "utf8");

describe("naloga 81: izbris v kartici ucenja iz izkusenj samo po potrditvi", () => {
  it("ukaz ucenje-izbrisi se poslje samo, ko je ista vescina ze potrjena (drugi klik)", () => {
    const klici = [...vir.matchAll(/vrsta: "ucenje-izbrisi"/g)];
    assert.equal(klici.length, 1);
    assert.match(vir, /potrjeno\(`izbrisi:\$\{v\.id\}`\) \? void ukaz\(\{ vrsta: "ucenje-izbrisi", vescina: v\.id \}\) : setPotrdi\(`izbrisi:\$\{v\.id\}`\)/);
  });

  it("ukaz ucenje-pozabi-vse se poslje samo po potrditvi", () => {
    assert.equal([...vir.matchAll(/vrsta: "ucenje-pozabi-vse"/g)].length, 1);
    assert.match(vir, /potrjeno\("pozabi"\) \? void ukaz\(\{ vrsta: "ucenje-pozabi-vse" \}\) : setPotrdi\("pozabi"\)/);
    assert.match(vir, /const potrjeno = \(k: string\) => potrdi === k && Date\.now\(\) - potrdiOd >= NAJMANJ_DO_POTRDITVE_MS/);
  });

  it("potrditev poteče in je sporocena bralniku zaslona; hiter dvojni klik ni potrditev (slepi pregled 81 #10)", () => {
    assert.match(vir, /aria-live="polite"/);
    assert.match(vir, /POTRDITEV_POTECE_MS/);
    assert.match(vir, /NAJMANJ_DO_POTRDITVE_MS/);
  });

  it("potrditveni besedili obstajata v sl in en in se razlikujeta od gumbov", () => {
    for (const b of [sl2, en2]) {
      assert.ok(b.izIzbrisiPotrdi && b.izIzbrisiPotrdi !== b.izIzbrisi);
      assert.ok(b.izPozabiPotrdi && b.izPozabiPotrdi !== b.izPozabi);
    }
    assert.match(vir, /t2\("izIzbrisiPotrdi"\)/);
    assert.match(vir, /t2\("izPozabiPotrdi"\)/);
  });
});
