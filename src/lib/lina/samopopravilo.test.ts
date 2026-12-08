// Samodejna odprava zastoja: odločitev po pravem razlogu konca naloge (seznam dovoljenih), meja dveh nadaljevanj.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NAJVEC_SAMODEJNIH_NADALJEVANJ, navodiloSamopopravila, odlocitevSamopopravila } from "./samopopravilo.ts";

const osnova = { zastal: false, faza: "ni-narejeno", razlogProjekta: "napaka" as string | null, listinaPotrjena: true, samodejno: 0, razlogKonca: "napaka" as string | null, okuzeno: false, zadnjiPadec: null as string | null };
const odl = (d: Partial<typeof osnova>) => odlocitevSamopopravila({ ...osnova, ...d });

describe("samodejna odprava zastoja: odločitev", () => {
  it("nadaljuje ob napaki modela, zanki, padlih merilih in prekinitvi", () => {
    assert.deepEqual(odl({ razlogKonca: "napaka" }), { nadaljuj: true, vzrok: "napaka-modela" });
    assert.deepEqual(odl({ razlogKonca: "ponovitev" }), { nadaljuj: true, vzrok: "zanka" });
    assert.deepEqual(odl({ razlogKonca: "neuspeh", razlogProjekta: "ni-dokaza" }), { nadaljuj: true, vzrok: "merila" });
    assert.deepEqual(odl({ zastal: true, faza: "izvajam", razlogProjekta: null, razlogKonca: null }), { nadaljuj: true, vzrok: "prekinitev" });
    assert.deepEqual(odl({ razlogKonca: null, razlogProjekta: "ni-dokaza" }), { nadaljuj: true, vzrok: "merila" });
  });

  it("nikoli ne nadaljuje po lastnikovi ustavitvi, izklopu, varnostni zavrnitvi ali meji", () => {
    assert.deepEqual(odl({ razlogKonca: "preklic" }), { nadaljuj: false, zakaj: "lastnik" });
    assert.deepEqual(odl({ razlogKonca: "izklopljeno" }), { nadaljuj: false, zakaj: "izklopljeno" });
    assert.deepEqual(odl({ razlogKonca: "varnost" }), { nadaljuj: false, zakaj: "varnost" });
    for (const m of ["koraki", "zetoni", "cas", "dnevna-meja"]) assert.deepEqual(odl({ razlogKonca: m }), { nadaljuj: false, zakaj: "meja" }, m);
  });

  it("neznan razlog in združeni razlog projekta brez naloge čakata lastnika", () => {
    assert.deepEqual(odl({ razlogKonca: "nekaj-novega" }), { nadaljuj: false, zakaj: "neznano" });
    assert.deepEqual(odl({ razlogKonca: "dosezeno" }), { nadaljuj: false, zakaj: "neznano" });
    assert.deepEqual(odl({ razlogKonca: "constructor" }), { nadaljuj: false, zakaj: "neznano" });
    assert.deepEqual(odl({ razlogKonca: null, razlogProjekta: "napaka" }), { nadaljuj: false, zakaj: "neznano" });
    assert.deepEqual(odl({ razlogKonca: null, razlogProjekta: "ustavil" }), { nadaljuj: false, zakaj: "lastnik" });
    assert.deepEqual(odl({ razlogKonca: null, razlogProjekta: "meja" }), { nadaljuj: false, zakaj: "meja" });
  });

  it("nepotrjena ali zavrnjena listina, projekt, ki ni ustavljen, in nezaupana vsebina ne nadaljujejo", () => {
    assert.deepEqual(odl({ listinaPotrjena: false }), { nadaljuj: false, zakaj: "listina" });
    assert.deepEqual(odl({ razlogProjekta: "listina" }), { nadaljuj: false, zakaj: "listina" });
    assert.deepEqual(odl({ faza: "izvajam" }), { nadaljuj: false, zakaj: "ni-ustavljeno" });
    assert.deepEqual(odl({ faza: "narejeno" }), { nadaljuj: false, zakaj: "ni-ustavljeno" });
    assert.deepEqual(odl({ okuzeno: true }), { nadaljuj: false, zakaj: "okuzeno" });
    assert.deepEqual(odl({ okuzeno: true, zastal: true, faza: "izvajam", razlogKonca: null }), { nadaljuj: false, zakaj: "okuzeno" });
  });

  it("manjkajoč program ni Linin popravek; po dveh samodejnih nadaljevanjih vpraša lastnika", () => {
    assert.deepEqual(odl({ razlogKonca: "neuspeh", zadnjiPadec: "[NI PROGRAMA] pytest ni nameščen" }), { nadaljuj: false, zakaj: "program" });
    assert.deepEqual(odl({ razlogKonca: "napaka", zadnjiPadec: "[NI PROGRAMA] x" }), { nadaljuj: true, vzrok: "napaka-modela" });
    assert.equal(NAJVEC_SAMODEJNIH_NADALJEVANJ, 2);
    assert.deepEqual(odl({ samodejno: 1 }), { nadaljuj: true, vzrok: "napaka-modela" });
    assert.deepEqual(odl({ samodejno: 2 }), { nadaljuj: false, zakaj: "izcrpano" });
    // razlog, ki ga Lina ne sme odpraviti, ostane pravi razlog tudi po izčrpanih poskusih
    assert.deepEqual(odl({ samodejno: 2, razlogKonca: "preklic" }), { nadaljuj: false, zakaj: "lastnik" });
  });

  it("navodilo delavcu je samo ob samodejnem nadaljevanju in zahteva najprej vzrok", () => {
    assert.equal(navodiloSamopopravila(0), "");
    assert.match(navodiloSamopopravila(1), /^SAMODEJNO NADALJEVANJE \(1\/2\).*VZROK/);
  });
});
