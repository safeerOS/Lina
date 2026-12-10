/** Narocila tajnici (mail, sestanek, datum) niso programersko delo. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { razvrstiNamero } from "./projekt.ts";

const namera = (b: string) => razvrstiNamero(b, { cakaPotrditev: false });

it("narocilo tajnici ostane pogovor", () => {
  for (const b of ["Napiši mail Ani glede testa", "Napiši Marku, da pride test jutri", "Spremeni sestanek o projektu na torek",
    "Uredi mi datum preizkusa vozniškega izpita", "Dodaj opomnik za test krvi v petek", "Ali lahko napišeš Ani mail glede testa?",
    "Napiši mail Ani glede kode za vrata", "Napiši mail na info@primer.rs"]) {
    assert.equal(namera(b), "pogovor", b);
  }
});

it("programersko narocilo ostane delo", () => {
  for (const b of ["Napiši program za urejanje fotografij", "Napiši mi skripto v pythonu", "Dodaj test v main.py",
    "Uredi datoteko config.json", "Spremeni kodo v repozitoriju"]) {
    assert.equal(namera(b), "delo", b);
  }
});
