// Clen 5 (lastnikova veriga zanesljivosti): preizkusi, ki varujejo clene 1-4 in pretakanje, ne smejo izginiti ali biti preskoceni.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mapa = dirname(fileURLToPath(import.meta.url));
const ZAHTEVANI = [
  "ponudba-naloge.test.ts", // clen 1: gumb in napredek
  "obljuba-zagona-naloge.test.ts", // clen 1: nobena naloga tiho zavrzena
  "namera-razlog.test.ts", // clen 2 in 3
  "namera-narocila.test.ts", // clen 2
  "namera-izvedbe.test.ts", // clen 2
  "projekt.test.ts", // clen 3
  "enojna-potrditev-zasebni.test.ts", // clen 4: potrditev
  "pogovor-pretok.test.ts", // pretakanje
];

describe("regresija verige zanesljivosti", () => {
  for (const ime of ZAHTEVANI) {
    it(`${ime}: obstaja, ima preizkuse in nobenega ni preskocenega`, () => {
      const pot = join(mapa, ime);
      assert.ok(existsSync(pot), `manjka ${ime}`);
      const vsebina = readFileSync(pot, "utf8");
      assert.match(vsebina, /\b(?:it|test)\(/, `${ime} nima nobenega preizkusa`);
      assert.doesNotMatch(vsebina, /\b(?:it|describe|test)\.(?:skip|todo|only)\b|\bxit\(|\bxdescribe\(/, `${ime} ima preskocen ali omejen preizkus`);
    });
  }
});
