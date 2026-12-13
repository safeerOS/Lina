/** E0h: podpisana zahteva zaupane naprave zazene Lino; druge ne. Vsak primer zavrnitve je rdec brez preverjanja. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { odlociBudjenje, podpisiZahtevo, ROK_ZAHTEVE_MS, type ZaupanaNaprava } from "./cuvaj-budjenje.ts";

const NAPRAVE: ZaupanaNaprava[] = [{ id: "telefon-1", kljuc: "tajni-kljuc-telefona", zaupana: true }, { id: "tablica-2", kljuc: "kljuc-tablice", zaupana: false }];
const ZDAJ = 1_800_000_000_000;
const zahteva = (o: Partial<{ naprava: string; kljuc: string; cas: number; nonce: string }> = {}) => {
  const naprava = o.naprava ?? "telefon-1", cas = o.cas ?? ZDAJ, nonce = o.nonce ?? "nonce-0001";
  return { naprava, cas, nonce, podpis: podpisiZahtevo(o.kljuc ?? "tajni-kljuc-telefona", naprava, cas, nonce) };
};

describe("E0h: odlociBudjenje", () => {
  it("veljavna zahteva zaupane naprave zazene Lino", () => {
    assert.deepEqual(odlociBudjenje(zahteva(), NAPRAVE, new Set(), false, ZDAJ), { ok: true, zazeni: true });
  });
  it("brez podpisa / napacna oblika: zavrnjeno", () => {
    assert.deepEqual(odlociBudjenje({ naprava: "telefon-1", cas: ZDAJ, nonce: "nonce-0001" }, NAPRAVE, new Set(), false, ZDAJ), { ok: false, razlog: "oblika" });
    assert.deepEqual(odlociBudjenje(null, NAPRAVE, new Set(), false, ZDAJ), { ok: false, razlog: "oblika" });
  });
  it("napacen kljuc: zavrnjeno", () => {
    assert.deepEqual(odlociBudjenje(zahteva({ kljuc: "ukraden-ali-napacen" }), NAPRAVE, new Set(), false, ZDAJ), { ok: false, razlog: "podpis" });
  });
  it("potekla ali prihodnja zahteva: zavrnjeno", () => {
    assert.deepEqual(odlociBudjenje(zahteva({ cas: ZDAJ - ROK_ZAHTEVE_MS - 1 }), NAPRAVE, new Set(), false, ZDAJ), { ok: false, razlog: "potekla" });
    assert.deepEqual(odlociBudjenje(zahteva({ cas: ZDAJ + ROK_ZAHTEVE_MS + 1 }), NAPRAVE, new Set(), false, ZDAJ), { ok: false, razlog: "potekla" });
  });
  it("ponovitev iste zahteve (replay): druga je zavrnjena", () => {
    const videni = new Set<string>();
    assert.equal(odlociBudjenje(zahteva(), NAPRAVE, videni, false, ZDAJ).ok, true);
    assert.deepEqual(odlociBudjenje(zahteva(), NAPRAVE, videni, false, ZDAJ + 1000), { ok: false, razlog: "ponovitev" });
  });
  it("nezaupana in neznana naprava: zavrnjeno, tudi s pravilnim podpisom", () => {
    assert.deepEqual(odlociBudjenje(zahteva({ naprava: "tablica-2", kljuc: "kljuc-tablice" }), NAPRAVE, new Set(), false, ZDAJ), { ok: false, razlog: "nezaupana" });
    assert.deepEqual(odlociBudjenje(zahteva({ naprava: "tuja", kljuc: "x" }), NAPRAVE, new Set(), false, ZDAJ), { ok: false, razlog: "neznana-naprava" });
  });
  it("Lina ze tece: zahteva je veljavna, druga instanca se NE zazene", () => {
    assert.deepEqual(odlociBudjenje(zahteva(), NAPRAVE, new Set(), true, ZDAJ), { ok: true, zazeni: false });
  });
  it("zavrnjena zahteva ne porabi noncea (veljavna po napaki podpisa ostane uporabna)", () => {
    const videni = new Set<string>();
    odlociBudjenje(zahteva({ kljuc: "napacen" }), NAPRAVE, videni, false, ZDAJ);
    assert.equal(videni.size, 0);
    assert.equal(odlociBudjenje(zahteva(), NAPRAVE, videni, false, ZDAJ).ok, true);
  });
});
