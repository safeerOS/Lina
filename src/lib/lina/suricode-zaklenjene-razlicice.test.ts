/**
 * Suricode 7. 12. 2026 (L1-L10): najmanjse popravljene razlicice odvisnosti v stirih zaklenjenih datotekah.
 * Meje so iz obsegov uradnih obvestil (npm audit), ne iz Suricode. Preverja VSAKO kopijo paketa v datoteki.
 * Brez node_modules in brez omrezja: bere samo package-lock.json.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const KOREN = path.join(import.meta.dirname, "..", "..", "..");

const MEJE: Record<string, Record<string, string>> = {
  "package-lock.json": { "cross-spawn": "7.1.1" },
  "openline/server/package-lock.json": {
    "body-parser": "2.4.0",
    "node-forge": "1.4.4",
    "proxy-addr": "2.0.8",
    qs: "6.16.1",
    "source-map-js": "1.2.2",
    vite: "7.3.7",
    ws: "8.23.0",
    zod: "4.6.6",
  },
  "openline/docs-site/package-lock.json": {
    astro: "7.4.7",
    "fast-uri": "3.1.9",
    "form-data": "4.0.6",
    // meja po glavni razlicici: "a|b" (najnizja najprej)
    "postcss-selector-parser": "6.1.5|7.1.6",
    undici: "8.12.2",
    zod: "4.6.6",
  },
  // tar: 7.5.24 odpravi samo GHSA-ph3c-p786-j4rp; ostalo zahteva tar 8 (odlocitev lastnika).
  "lupina/package-lock.json": { "cross-spawn": "7.1.1", tar: "7.5.24" },
};

function manjsa(a: string, meje: string): boolean {
  const deli = (v: string) => v.split("-")[0].split(".").map(Number);
  const x = deli(a);
  // meja iste glavne razlicice; ce je ni, najnizja (prva)
  const vse = meje.split("|").map(deli);
  const y = vse.find((m) => m[0] === x[0]) ?? vse[0];
  // nenumericna razlicica ne sme tiho veljati za dovolj visoko (NaN < n je vedno false)
  assert.ok([...x, ...y].length === 6 && [...x, ...y].every(Number.isInteger), `nerazumljiva razlicica: ${a} proti ${meje}`);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

test("manjsa: meja po glavni razlicici in zavrnitev nenumericne", () => {
  assert.equal(manjsa("6.1.4", "6.1.5|7.1.6"), true);
  assert.equal(manjsa("6.1.5", "6.1.5|7.1.6"), false);
  assert.equal(manjsa("7.1.5", "6.1.5|7.1.6"), true);
  assert.equal(manjsa("7.1.6", "6.1.5|7.1.6"), false);
  assert.equal(manjsa("5.9.9", "6.1.5|7.1.6"), true);
  assert.equal(manjsa("8.0.0", "6.1.5|7.1.6"), false);
  assert.throws(() => manjsa("latest", "1.0.0"));
  assert.throws(() => manjsa("1.x.0", "1.0.0"));
});

for (const [datoteka, meje] of Object.entries(MEJE)) {
  test(`${datoteka}: nobena kopija ni pod popravljeno razlicico`, () => {
    const paketi = JSON.parse(readFileSync(path.join(KOREN, datoteka), "utf8")).packages as Record<string, { version?: string }>;
    const prenizke: string[] = [];
    const najdeni = new Set<string>();
    for (const [pot, zapis] of Object.entries(paketi)) {
      const ime = pot.split("node_modules/").pop()!;
      const meja = meje[ime];
      if (!pot || !meja || !zapis.version) continue;
      najdeni.add(ime);
      if (manjsa(zapis.version, meja)) prenizke.push(`${pot}@${zapis.version} < ${meja}`);
    }
    assert.deepEqual(prenizke, []);
    // paket, ki ga v datoteki ni vec, ne sme tiho veljati za popravljenega
    assert.deepEqual(Object.keys(meje).filter((ime) => !najdeni.has(ime)), []);
  });
}
