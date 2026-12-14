/**
 * Lina 0.2.44 S3: vmesnik ne obljublja, česar ni: predaja nalog drugemu računalniku (izberiRacunalnikZaNalogo se ne kliče) in
 * usklajevanje ključev (prava izmenjava ni narejena, uskladiKljuceZDrugimiRacunalniki vedno javi neuspeh) sta v vmesniku skrita z
 * oznako »še ni«, dokler ju strežnik ne podpira.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { t } from "./besedila.ts";
import { uskladiKljuceZDrugimiRacunalniki } from "./racunalniki-mreza.server.ts";

const tsx = readFileSync(new URL("../../components/lina2/moji-racunalniki.tsx", import.meta.url), "utf8");

test("S3: stikalo »Dovoli predajo« in gumb »Uskladi ključe« sta za zastavicami, ki sta false", () => {
  assert.match(tsx, /const PREDAJA_NALOG_NAREJENA = false/);
  assert.match(tsx, /const IZMENJAVA_KLJUCEV_NAREJENA = false/);
  assert.match(tsx, /\{IZMENJAVA_KLJUCEV_NAREJENA \? \(/);
  assert.match(tsx, /\{PREDAJA_NALOG_NAREJENA \? \(/);
});

test("S3: izbira racunalnika za nalogo se res ne uporablja pri zagonu naloge (zastavica velja le, dokler je to res)", () => {
  const izvori = readFileSync(new URL("./orkestrator.server.ts", import.meta.url), "utf8") + readFileSync(new URL("./asistent-streznik.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(izvori, /izberiRacunalnikZaNalogo\(/, "predaja je povezana: odstrani zastavico PREDAJA_NALOG_NAREJENA");
});

test("S3: brez prave izmenjave uskladitev ne trdi uspeha (zato gumb ne sme biti viden)", async () => {
  const r = await uskladiKljuceZDrugimiRacunalniki("/nic-takega-prazno");
  assert.deepEqual(r.uspesni, []);
});

test("S3: besedilo oznake »še ni« v slovenščini in angleščini", () => {
  assert.match(t("mrPredajaSeNi"), /še ni/i);
  assert.match(t("mrKljuciSeNi"), /še ni/i);
});

test("S3: nedosegljiv racunalnik pove, da stanje deluje samo v domacem omrezju", () => {
  assert.match(t("mrNedosegljivNamig"), /samo v domačem omrežju/);
});
