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
  it("0.2.46 dokaz na koncu: nedavno koncana naloga pokaze, kaj je narejeno, in dokazana merila", () => {
    const zdaj = Date.parse("2026-12-15T20:00:00Z");
    const k = (faza: string, merila: { stanje: string; besedilo: string }[], minut: number) => ({ cilj: "popravi  napako", faza, merila, posodobljeno: new Date(zdaj - minut * 60_000).toISOString() });
    assert.deepEqual(
      vrsticeNapredka([k("narejeno", [{ stanje: "dokazano", besedilo: "preizkusi so zeleni" }, { stanje: "dokazano", besedilo: "datoteka README obstaja" }], 2)], false, zdaj),
      ["narejeno: popravi napako · dokaz: merila 2/2 (preizkusi so zeleni; datoteka README obstaja)"],
    );
    assert.deepEqual(vrsticeNapredka([k("ni-narejeno", [{ stanje: "dokazano", besedilo: "a" }, { stanje: "padlo", besedilo: "b" }], 3)], false, zdaj), ["ni narejeno: popravi napako · dokazano 1/2"]);
    assert.deepEqual(vrsticeNapredka([k("narejeno", [{ stanje: "dokazano", besedilo: "a" }], 3)], true, zdaj), ["done: popravi napako · proof: criteria 1/1 (a)"]);
    // starejse od 10 minut ne zasede pogovora; brez zdaj (stari klicatelji) ostane kot prej
    assert.deepEqual(vrsticeNapredka([k("narejeno", [{ stanje: "dokazano", besedilo: "a" }], 11)], false, zdaj), []);
    assert.deepEqual(vrsticeNapredka([k("narejeno", [{ stanje: "dokazano", besedilo: "a" }], 1)], false), []);
    // narejeno brez dokazanega merila ni »dokaz«
    assert.deepEqual(vrsticeNapredka([k("narejeno", [], 1)], false, zdaj), ["narejeno: popravi napako · brez strojnega dokaza"]);
    // Grok 15. 12.: tekoce delo je pred koncanim (rez na 5 ga ne izrine)
    const tece = { cilj: "teče", faza: "izvajam", merila: [] };
    assert.equal(vrsticeNapredka([k("narejeno", [], 1), tece], false, zdaj)[0], "delam: teče");
  });
});
