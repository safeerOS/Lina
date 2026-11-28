import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { razresiProjektnoMapo } from "./projektne-poti.server.ts";

describe("razresiProjektnoMapo", () => {
  it("samodejno razreši računalniški projekt ob omembi računalnika ali deb", async () => {
    const pot = await razresiProjektnoMapo("lina-racunalnik", "uredi okvir.tsx v računalniku");
    assert.ok(pot && pot.includes("lina-racunalnik-0214"), `Pričakovana pot z lina-racunalnik, dobljeno: ${pot}`);
  });

  it("samodejno razreši mobilni projekt ob omembi telefona ali apk", async () => {
    const pot = await razresiProjektnoMapo("telefon", "zgradi apk za telefon");
    assert.ok(pot && pot.includes("lina-android-0214"), `Pričakovana pot z lina-android, dobljeno: ${pot}`);
  });

  it("samodejno razreši privzeti projekt pri generičnem namigu Lina-Project", async () => {
    const pot = await razresiProjektnoMapo("Lina-Project", "dodaj nov gumb v vmesnik");
    assert.ok(pot && pot.includes("lina-racunalnik-0214"), `Pričakovana privzeta pot, dobljeno: ${pot}`);
  });
});
