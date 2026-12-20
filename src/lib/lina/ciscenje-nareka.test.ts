import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ocistiNarek } from "./ciscenje-nareka.ts";

test("0.2.46 (Wispr Light): masila gredo ven, pomen ostane", () => {
  assert.equal(ocistiNarek("Eee, pošlji mi ehm račun za december.").besedilo, "Pošlji mi račun za december.");
  assert.equal(ocistiNarek("odpri mmm brskalnik hmm in poišči vreme").besedilo, "odpri brskalnik in poišči vreme");
  assert.equal(ocistiNarek("to je je v v redu").besedilo, "to je v redu", "jecljanje kratkih besed");
  assert.equal(ocistiNarek("ne ne grem").besedilo, "ne ne grem", "poudarek ne/da ostane (Grok 2. krog)");
  assert.equal(ocistiNarek("da da prav").besedilo, "da da prav");
  assert.equal(ocistiNarek("zelo zelo dobro").besedilo, "zelo zelo dobro", "poudarek daljse besede ostane");
  assert.equal(ocistiNarek("da, da, prav").besedilo, "da, da, prav", "z locilom ni jecljanje");
  assert.equal(ocistiNarek("Ne, shrani osnutek.").besedilo, "Ne, shrani osnutek.", "samopopravkov ne ugibamo (pomen)");
  assert.equal(ocistiNarek("Nemo je riba in Eva ima ehm emu").besedilo, "Nemo je riba in Eva ima emu", "besede, ki vsebujejo e/m, ostanejo");
});

test("stevilke, enote in kratice ostanejo (advisor)", () => {
  assert.equal(ocistiNarek("pokliči 041 55 55 12").besedilo, "pokliči 041 55 55 12");
  assert.equal(ocistiNarek("papir 210 mm krat 297 mm").besedilo, "papir 210 mm krat 297 mm");
  assert.equal(ocistiNarek("baterije AAA").besedilo, "baterije AAA");
  assert.equal(ocistiNarek("mmm, baterije AAA").besedilo, "Baterije AAA");
  assert.equal(ocistiNarek("eee iPhone je tu").besedilo, "iPhone je tu", "mesane zacetnice ostanejo (Grok 7)");
});

test("surovi prepis ostane za razveljavitev, samo ce se je kaj spremenilo", () => {
  assert.deepEqual(ocistiNarek("eee živjo"), { besedilo: "Živjo", surovo: "eee živjo" });
  assert.deepEqual(ocistiNarek("živjo"), { besedilo: "živjo" });
  assert.deepEqual(ocistiNarek(" živjo "), { besedilo: "živjo" }, "presledki niso sprememba (ECC 9)");
  assert.deepEqual(ocistiNarek("eee"), { besedilo: "", surovo: "eee" });
});

test("prepis (lokalni Whisper, Gemini, OpenAI in namig RSDO brez oblaka) gre skozi ciscenje in vrne surovo", () => {
  const src = readFileSync(new URL("./glas-pogovor.server.ts", import.meta.url), "utf8");
  // vsako mesto po tem, KAJ cisti (ne samo stevilo): 4. mesto (namig RSDO, ko prijava Google potece) je dodal 4fa2d79c namenoma
  const mesta = [...src.matchAll(/ocistiNarek\((\w+) \? popraviPrepoznavoIzrazov\(\1, ([\w.]+)\) : \2\)/g)].map((m) => m[2]);
  assert.deepEqual(mesta, ["lokalno.besedilo", "surovo", "surovo", "namig"]);
  assert.equal((src.match(/ocistiNarek\(/g) ?? []).length, mesta.length, "ni klica mimo popravka izrazov");
  assert.match(src, /pot: "rsdo-brez-oblaka", \.\.\.\(cist\.surovo \? \{ surovo: cist\.surovo \} : \{\}\)/);
});
