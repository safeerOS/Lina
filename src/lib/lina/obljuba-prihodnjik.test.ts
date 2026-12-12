/** A4 (pregled svetovalca): obljuba v prihodnjiku ob lastnikovem ukazu (»Bom pripravila in ti sporocim«) je prav tako zlaganje izvedbe. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jeHalucinacijaIzvedbe } from "./hiter-zagon-orkestratorja.server.ts";

const ukaz = "Posodobi odvisnosti projekta in preveri, da vsi preizkusi se vedno delajo";

describe("A4: obljuba v prihodnjiku brez naloge", () => {
  for (const odg of [
    "Dobro, bom pripravila posodobitev in ti sporocim, ko bo gotovo.",
    "Bom izvedla preizkuse in ti bom javila izid.",
    "Poskrbela bom za to in te obvestim.",
    "I will prepare the update and let you know when it is done.",
  ]) {
    it(`zazna: ${odg.slice(0, 40)}`, () => assert.equal(jeHalucinacijaIzvedbe(odg, ukaz), true));
  }
  it("navadni odgovor in vprasanje ostaneta nedotaknjena", () => {
    assert.equal(jeHalucinacijaIzvedbe("Odvisnosti so pakirane v package.json.", ukaz), false);
    assert.equal(jeHalucinacijaIzvedbe("Bom pripravila in ti sporocim.", "Kaj je package.json?"), false);
  });
});
