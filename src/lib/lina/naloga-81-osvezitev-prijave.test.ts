/**
 * Naloga 81 (iz POROCILA-80, slepi pregled #3): ko osvezitev zetona v ozadju dobi invalid_grant, se veriga ustavi, zdravje prijave pa je
 * ostalo »deluje«, dokler naslednji klic ni padel (obvestilo »Prijava je potekla« se ni pokazalo pravocasno).
 */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import * as adc from "./adc.server.ts";
import { zdravjePrijave } from "./google-prijava-stanje.ts";

after(() => {
  adc.nastaviPridobitevZaPreizkus(null);
  adc.nastaviOsvezevanjeZetona(false);
  adc.pozabiZeton();
});

describe("naloga 81: osvezitev v ozadju z invalid_grant zabelezi potekla prijavo", () => {
  it("prvi klic deluje, osvezitev dobi invalid_grant -> zdravje »potekla«", async () => {
    const naloge: Array<() => void> = [];
    adc.pozabiZeton();
    adc.nastaviOsvezevanjeZetona(true, (naredi) => (naloge.push(naredi), setTimeout(() => undefined, 0)), true);
    let zavrni = false;
    const pridobi = async () => {
      if (zavrni) throw Object.assign(new Error("invalid_grant"), { response: { status: 400, data: { error: "invalid_grant" } } });
      return { token: "ya29.izmisljen", pretece: Date.now() + 3_600_000 };
    };
    assert.equal(await adc.vertexAccessToken(pridobi), "ya29.izmisljen");
    assert.equal(zdravjePrijave(), "deluje");
    assert.equal(naloge.length, 1, "nacrtovana osvezitev");
    zavrni = true;
    naloge[0]!();
    for (let i = 0; i < 20 && zdravjePrijave() === "deluje"; i++) await new Promise((r) => setImmediate(r));
    assert.equal(zdravjePrijave(), "potekla");
  });
});
