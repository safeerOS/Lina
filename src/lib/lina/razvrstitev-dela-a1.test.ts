/** A1 (pregled svetovalca): ukazi brez »ozkega predmeta« (odvisnosti, aplikacija, sesuv) so delo, ne klepet. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jeNeposrednoDeloVOrkestratorju } from "./hiter-zagon-orkestratorja.server.ts";

describe("A1: razvrstitev ukaz/delo", () => {
  for (const b of [
    "Posodobi odvisnosti in preveri, da vse dela",
    "Poglej, zakaj se aplikacija sesuva",
    "Popravi napako v programu za klice in zazeni teste",
    "Preveri, ali streznik odgovarja",
  ]) it(`delo: ${b}`, () => assert.equal(jeNeposrednoDeloVOrkestratorju(b), true));
  for (const b of ["Kaj so odvisnosti?", "Zakaj se aplikacija sesuva?", "Hvala, to je vse", "Ali znas posodobiti odvisnosti?"])
    it(`ni delo: ${b}`, () => assert.equal(jeNeposrednoDeloVOrkestratorju(b), false));
});
