/**
 * Naloga 62: racunalnik bere isti vektor izbire mozganov kot telefon (IzbiraMozganovVektorjiTest,
 * openline/android/skupni-vektorji/izbira-mozganov-v1.json). sha256 zaklene bajte, da se strani ne razideta tiho.
 * Ocena in razvrstitev sta ista klica kot v dnevniki/n52/vektor-racunalnik.mts. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { oceniModel, razvrstiZahtevnost, type Stopnja } from "./izbira-mozganov.ts";
import type { BrainProvider } from "./types.ts";

const SHA256 = "7f072cadc04f0e7e57767523255980c794d4620e34cc7623386c6abcea33abab";
/** N62_VEKTOR samo za dokaz razhoda (kopija v /tmp). Obicajen tek ga ne nastavi; drugacne bajte sha256 zavrne. */
const VEKTORJI = process.env.N62_VEKTOR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "openline", "android", "skupni-vektorji", "izbira-mozganov-v1.json");

type VrsticaOcene = { ponudnik: BrainProvider; model: string; moc: number; cena: number };
type VrsticaRazvrstitve = { besedilo: string; orodja: boolean; stopnja: Stopnja };
type Vektor = { ocena: VrsticaOcene[]; razvrstitev: VrsticaRazvrstitve[] };

const surovo = readFileSync(VEKTORJI);
const vektor = JSON.parse(surovo.toString("utf8")) as Vektor;

describe("naloga 52: skupni vektor izbire mozganov", () => {
  it("sha256 datoteke je zaklenjen", () => {
    assert.equal(createHash("sha256").update(surovo).digest("hex"), SHA256);
  });

  it("dvajset ocen: oceniModel vrne moc in ceno iz vektorja", () => {
    assert.equal(vektor.ocena.length, 20);
    for (const o of vektor.ocena) {
      assert.deepEqual(oceniModel(o.ponudnik, o.model), { moc: o.moc, cena: o.cena }, `${o.ponudnik} ${o.model}`);
    }
  });

  it("osem razvrstitev: razvrstiZahtevnost vrne isto stopnjo", () => {
    assert.equal(vektor.razvrstitev.length, 8);
    for (const o of vektor.razvrstitev) {
      const izid = razvrstiZahtevnost({ besedilo: o.besedilo, vrsta: o.orodja ? "orodja" : "pogovor" });
      assert.equal(izid.stopnja, o.stopnja, o.besedilo);
    }
  });
});
