/**
 * Naloga 81 (iz POROCILA-80, slepi pregled #4): navodiloKljucaGemini je pri 429 vedno vrnil »omejitev« (pocakajte), tudi ko telo napake
 * pove, da gre za obracun ali dobroimetje (vzrokNapake -> dobroimetje). Lastnik bi cakal, namesto da doda kredit.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { navodiloKljucaGemini, vzrokNapake } from "./providers.ts";

const BILLING = JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Your prepayment credits are depleted. Please check your plan and billing details." } });
const KVOTA = JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Resource has been exhausted (e.g. check quota)." } });

describe("naloga 81: Gemini 429 z obracunom je dobroimetje, ne omejitev", () => {
  it("telo z »billing«: vzrok dobroimetje in sporocilo o dobroimetju", () => {
    assert.equal(vzrokNapake(429, BILLING), "dobroimetje", "predpogoj: splosna razvrstitev ze pozna obracun");
    const n = navodiloKljucaGemini(429, BILLING);
    assert.equal(n?.vzrok, "dobroimetje", JSON.stringify(n));
    assert.match(n!.sporocilo, /dobroimetj/i);
  });

  it("kontrola: navadna kvota ostane omejitev", () => {
    assert.equal(navodiloKljucaGemini(429, KVOTA)?.vzrok, "omejitev");
  });
});
