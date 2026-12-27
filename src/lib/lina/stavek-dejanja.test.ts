/**
 * Lastnik 27. 12. 2026 21:47: HUD koda kjer je boljša. Berljiv ukaz iz JSON vnosa (request-text) samo kot prikaz;
 * predogled ostane cel, ker lastnik odobri tisto, kar je videl, in zgostitev veze cel predogled.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { stavekDejanja, ukazIzPredogleda } from "./stavek-dejanja.ts";

test("ukazIzPredogleda: ključi command/cmd/script; seznam ukaz; neveljaven JSON ali prazen niz = null", () => {
  assert.equal(ukazIzPredogleda('{"command":"ls -la"}'), "ls -la");
  assert.equal(ukazIzPredogleda('{"CommandLine":"git status"}'), "git status");
  assert.equal(ukazIzPredogleda('{"commandLine":"pwd"}'), "pwd");
  assert.equal(ukazIzPredogleda('{"cmd":"whoami"}'), "whoami");
  assert.equal(ukazIzPredogleda('{"script":"echo 1"}'), "echo 1");
  assert.equal(ukazIzPredogleda('{"ukaz":["ls","/tmp"]}'), "ls /tmp");
  assert.equal(ukazIzPredogleda('{"ukaz":["  "]}'), null);
  assert.equal(ukazIzPredogleda("ls"), null);
  assert.equal(ukazIzPredogleda("[]"), null);
  assert.equal(ukazIzPredogleda('{"command":"   "}'), null);
  assert.equal(ukazIzPredogleda('{"pot":"/tmp"}'), null);
});

test("ukazIzPredogleda: stavekDejanja ima prednost pri Linih orodjih; ukaz ostane dodatek, predogled se ne zamenja", () => {
  const predogled = '{"ukaz":["ls","/tmp"]}';
  assert.ok(stavekDejanja("kernel_ukaz", predogled, "sl"));
  assert.equal(ukazIzPredogleda(predogled), "ls /tmp");
  const bash = '{"command":"ls"}';
  assert.equal(stavekDejanja("Bash", bash, "sl"), null, "Claude/Codex JSON nima Lina stavka; kartica pokaže ukaz");
  assert.equal(ukazIzPredogleda(bash), "ls");
  const dolg = `{"command":"${"x".repeat(220)}"}`;
  assert.equal(ukazIzPredogleda(dolg)?.endsWith("…"), true);
  assert.equal(ukazIzPredogleda(dolg)?.length, 201);
});

test("kartica računalnika pokaže berljiv ukaz IN cel predogled; klik in Dovoli ostaneta", () => {
  const kartica = readFileSync(new URL("../../components/lina2/racunalnik.tsx", import.meta.url), "utf8");
  assert.match(kartica, /ukazIzPredogleda\(v\.predogled\)/);
  assert.match(kartica, /\{v\.predogled\}/);
  assert.match(kartica, /odgovori\(v, "dovoli"\)/);
  assert.doesNotMatch(kartica, /Always allow|Approve automatically|vedno dovoli/i);
});
