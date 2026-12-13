import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { razvrstiNamereZRazlogom, razvrstiNamero } from "./projekt.ts";

const r = (b: string) => razvrstiNamereZRazlogom(b, { cakaPotrditev: false });

describe("razvrstitev namere z razlogom (clen 2: ena odlocitev v kodi)", () => {
  it("vsako sporocilo dobi namero IN pravilo, ki je odlocilo", () => {
    assert.deepEqual(r(""), { namera: "pogovor", pravilo: "prazno" });
    assert.deepEqual(r("zazeni nalogo: popravi test v mapi x"), { namera: "delo", pravilo: "ukaz-zagona" });
    assert.equal(razvrstiNamereZRazlogom("da").pravilo, "potrditev");
    assert.equal(razvrstiNamereZRazlogom("da").namera, "potrditev");
    assert.deepEqual(r("Kaj pomeni read-only v Slacku?"), { namera: "pogovor", pravilo: "informativno" });
    assert.deepEqual(r("Preglej kodo na https://github.com/safeerOS/Lina"), { namera: "pogovor", pravilo: "github" });
    assert.deepEqual(r("Naredi mi Python skripto za izračun DDV s pytest testi"), { namera: "delo", pravilo: "glagol-predmet" });
    assert.deepEqual(r("Napiši mi program za izračun DDV"), { namera: "delo", pravilo: "pisanje" });
    assert.deepEqual(r("Lep pozdrav, kako si kaj"), { namera: "pogovor", pravilo: "privzeto" });
  });
  it("razvrstiNamero vrne isto namero kot razvrstitev z razlogom (brez drugega izvora resnice)", () => {
    for (const b of ["da", "Popravi napako v Kotlin projektu", "Kaj pomeni read-only?", "zdravo", "nova naloga: zgradi apk"]) {
      assert.equal(razvrstiNamero(b), razvrstiNamereZRazlogom(b).namera);
    }
  });
});

import { izidZaprtegaKoraka } from "./projekt.ts";
describe("clen 3: izid zaprtega koraka", () => {
  it("korak z merili nosi dokaz, brez meril je izrecno oznacen kot trditev modela", () => {
    assert.match(izidZaprtegaKoraka(2), /^dokazan: 2\/2/);
    assert.match(izidZaprtegaKoraka(0), /brez strojnega merila/);
    assert.doesNotMatch(izidZaprtegaKoraka(0), /^dokazan/);
  });
});
