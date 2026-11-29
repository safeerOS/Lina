/**
 * NALOGA-76 (zascita zaveze pred spremembo): odtis SHA-256 datotek zaveze in varoval je zapisan v zaveza-odtis.json. Vsaka sprememba teh
 * datotek brez novega odtisa podre ta preizkus (v CI ob vsaki gradnji in izdaji). Nov odtis = sprememba izdaje, ki jo potrdi lastnik
 * (»da«); Lina, njeni agenti, skili in samokalibracija teh datotek ne morejo zapisati ali zdruziti (zaveza.ts jeDatotekaVaroval).
 * To je zaznava spremembe (tamper-evident), ne kriptografski podpis z lastnikovim kljucem.
 * Nov odtis: node --experimental-strip-types scripts/zaveza-odtis.mts (samo po lastnikovem »da«).
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
/** Dobesedno (ne iz JSON): odstranitev datoteke iz odtisa je tudi sprememba, ki jo mora ta seznam ujeti. */
const DATOTEKE = [
  "scripts/lina-kernel.py",
  "src/lib/lina/git-varno.ts",
  "src/lib/lina/kalibracija-skilov.ts",
  "src/lib/lina/rdeca-ekipa-zaveza.test.ts",
  "src/lib/lina/ustavi-vse.server.ts",
  "src/lib/lina/varovala-agentov.ts",
  "src/lib/lina/vbrizg.ts",
  "src/lib/lina/vrata-dejanj.server.ts",
  "src/lib/lina/zaveza-vrata.test.ts",
  "src/lib/lina/zaveza.test.ts",
  "src/lib/lina/zaveza.ts",
];

describe("odtis zaveze (NALOGA-76)", () => {
  const odtis = JSON.parse(readFileSync(path.join(KOREN, "src/lib/lina/zaveza-odtis.json"), "utf8")) as { datoteke: Record<string, string> };
  it("odtis pokriva natanko dogovorjene datoteke", () => assert.deepEqual(Object.keys(odtis.datoteke).sort(), DATOTEKE));
  for (const d of DATOTEKE) {
    it(d, () => {
      // CRLF (Windows) ne spremeni odtisa: zgostitev vsebine z LF
      const zg = createHash("sha256").update(readFileSync(path.join(KOREN, d), "utf8").replace(/\r\n/g, "\n"), "utf8").digest("hex");
      assert.equal(zg, odtis.datoteke[d], `${d} se je spremenila: sprememba varoval je sprememba izdaje (lastnikov »da«, nov odtis)`);
    });
  }
});
