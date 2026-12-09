/**
 * Lastnik 9. 12. 2026: preverjeni klici (localStorage) so se izgubili ob vsaki posodobitvi, ker je lupina ob zagonu vzela nova
 * nakljucna vrata (nov izvor okna). Lupina si zapomni zadnja vrata. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const zahtevaj = createRequire(import.meta.url);
const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const { shranjenaVrata } = zahtevaj(path.join(KOREN, "lupina/pomocniki.js")) as { shranjenaVrata: (b: unknown) => number };

test("shranjena vrata: samo veljavna stevilka 1024-65535, sicer 0 (nakljucna)", () => {
  assert.equal(shranjenaVrata("46323"), 46323);
  assert.equal(shranjenaVrata(" 8447\n"), 8447);
  for (const slabo of [null, "", "80", "70000", "abc", "4632x", "1e4"]) assert.equal(shranjenaVrata(slabo), 0, String(slabo));
});

test("lupina vrata prebere iz mape podatkov in jih ponovno uporabi, preden zazene streznik", () => {
  const main = readFileSync(path.join(KOREN, "lupina/main.js"), "utf8");
  const zagon = main.slice(main.indexOf("async function zazeniStreznik"), main.indexOf("strez = spawn("));
  assert.match(zagon, /shranjenaVrata\(beriPodatek\("vrata-lupine\.json"\)\)/);
  assert.match(zagon, /prostaVrata\(zadnja\)/);
  assert.match(zagon, /writeFileSync\(path\.join\(podatki, "vrata-lupine\.json"\)/);
  assert.doesNotMatch(zagon, /prostaVrata\(\)/, "brez nakljucnih vrat ob vsakem zagonu");
});
