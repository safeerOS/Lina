import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ukazIzPonudbeNaloge, vrsticeNapredka } from "./ponudba-naloge.ts";

describe("A1 ponudba naloge: ukaz za gumb", () => {
  it("razbere ukaz iz slovenske in angleske ponudbe", () => {
    assert.equal(ukazIzPonudbeNaloge("Odgovor.\n\n(Če želiš, da to izvedem kot nalogo na računalniku, napiši: »zazeni nalogo: popravi napako v ~/projekt«)"), "zazeni nalogo: popravi napako v ~/projekt");
    assert.equal(ukazIzPonudbeNaloge('Reply.\n\n(If you want me to do this as a task on the computer, send: "run task: fix the bug in ~/app")'), "run task: fix the bug in ~/app");
  });
  it("brez ponudbe ali ponudba sredi besedila: ni gumba", () => {
    assert.equal(ukazIzPonudbeNaloge("Navaden odgovor."), null);
    assert.equal(ukazIzPonudbeNaloge("Napiši »zazeni nalogo: nekaj« in nato še kaj drugega."), null);
  });
});

describe("A8 napredek med tekom", () => {
  const p = (faza: string, stanja: string[]) => ({ cilj: "popravi  napako", faza, merila: stanja.map((stanje) => ({ stanje })) });
  it("izvajam in preverjam se prikažeta z merili", () => {
    assert.deepEqual(vrsticeNapredka([p("izvajam", ["dokazano", "odprto", "dokazano"]), p("preverjam", ["dokazano"])], false), ["delam: popravi napako · merila 2/3", "preverjam: popravi napako · merila 1/1"]);
    assert.deepEqual(vrsticeNapredka([p("izvajam", ["odprto"])], true), ["working: popravi napako · criteria 0/1"]);
  });
  it("narejeno, ni-narejeno in čakanje se ne prikažejo kot delo", () => {
    assert.deepEqual(vrsticeNapredka([p("narejeno", ["dokazano"]), p("ni-narejeno", []), p("cakam-listino", [])], false), []);
  });
});
