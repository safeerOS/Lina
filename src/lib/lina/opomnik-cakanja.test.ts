/** Faza 3 (9. 12. 2026): opomnik za nalogo, ki caka odobritev vec kot 15 minut. Komentarji so brez sumnikov. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OPOMNIK_PO_MS, opomnikiZaCakajoce, type NalogaZaOpomnik } from "./opomnik-cakanja.ts";

const T0 = Date.parse("2026-12-09T10:00:00.000Z");
const naloga = (o: Partial<NalogaZaOpomnik> = {}): NalogaZaOpomnik => ({ id: "o-1", faza: "caka-potrditev", cilj: "Popravi skripto", posodobljeno: new Date(T0).toISOString(), cakanje: { klicId: "k1", vprasanje: "Potisnem vejo?" }, ...o });

describe("opomnik za cakajoce naloge", () => {
  it("pred 15 minutami nic; po 15 minutah en opomnik z vprasanjem; isti klic ne dobi drugega", () => {
    assert.deepEqual(opomnikiZaCakajoce([naloga()], T0 + OPOMNIK_PO_MS - 1, new Set()), []);
    const r = opomnikiZaCakajoce([naloga()], T0 + OPOMNIK_PO_MS, new Set());
    assert.equal(r.length, 1);
    assert.match(r[0]!.besedilo, /15 minut[\s\S]*Popravi skripto[\s\S]*Potisnem vejo\?/);
    assert.deepEqual(opomnikiZaCakajoce([naloga()], T0 + 3 * OPOMNIK_PO_MS, new Set([r[0]!.kljuc])), []);
  });
  it("nova odobritev iste naloge (drug klic) dobi nov opomnik; naloge, ki ne cakajo, ne", () => {
    const zdaj = T0 + 2 * OPOMNIK_PO_MS;
    assert.equal(opomnikiZaCakajoce([naloga({ cakanje: { klicId: "k2" } })], zdaj, new Set(["o-1:k1"])).length, 1);
    for (const faza of ["tece", "koncano", "ustavljeno"]) assert.deepEqual(opomnikiZaCakajoce([naloga({ faza })], zdaj, new Set()), [], faza);
    assert.deepEqual(opomnikiZaCakajoce([naloga({ posodobljeno: "ni datum" })], zdaj, new Set()), []);
  });
  it("angleski jezik", () => assert.match(opomnikiZaCakajoce([naloga()], T0 + OPOMNIK_PO_MS, new Set(), "en")[0]!.besedilo, /waiting for your answer/));
});
