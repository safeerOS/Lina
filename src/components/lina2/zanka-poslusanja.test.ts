/** Pregled delte 20. 12. 2026: zanka prostorocnega poslusanja - rocna ustavitev, skrit stolpec pogovora, zastarelo stanje. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dodajVPolje, kamSPrepisom, klikMikrofonaDoka, poGlasovnemOdgovoru, poPraznemKrogu, poTakojsnjemUkazu, smeNaMirno, smeSnemati, zZaznavoGovora } from "./zanka-poslusanja.ts";
import { sl2, en2 } from "./besedila.ts";

test("rocna ustavitev praznega samodejnega posnetka KONCA zanko (prej: mikrofon se je takoj odprl znova, trikrat)", () => {
  assert.deepEqual(poPraznemKrogu(true, { naprej: true, prazniZapored: 1 }), { naprej: false, prazniZapored: 0, napovej: true });
  assert.deepEqual(poPraznemKrogu(false, { naprej: true, prazniZapored: 1 }), { naprej: true, prazniZapored: 1, napovej: false });
  assert.deepEqual(poPraznemKrogu(false, { naprej: false, prazniZapored: 3 }), { naprej: false, prazniZapored: 3, napovej: true }, "konec zanke se napove");
});

test("skrit stolpec pogovora (Naloge): mikrofon se ne odpre, prepis se ne poslje, ampak pocaka v polju", () => {
  assert.equal(smeSnemati("naloge"), false);
  assert.equal(smeSnemati("pogovor"), true);
  assert.equal(kamSPrepisom("naloge"), "polje");
  assert.equal(kamSPrepisom("pogovor"), "poslji");
});

test("klik mikrofona v doku: med prepisovanjem nic (prej: nov posnetek ob prepisu prejsnjega)", () => {
  assert.equal(klikMikrofonaDoka({ snema: true, stanje: "poslusam" }), "ustavi");
  assert.equal(klikMikrofonaDoka({ snema: false, stanje: "mirno" }), "zacni");
  assert.equal(klikMikrofonaDoka({ snema: false, stanje: "prepisujem" }), "nic");
});

test("stari onstop po await ne postavi »mirno«, ce ze tece nov posnetek", () => {
  assert.equal(smeNaMirno(true), false);
  assert.equal(smeNaMirno(false), true);
});

test("zanka vedno z zaznavo govora (glasba nad stalnim pragom je sicer ne konca), rocni posnetek po stikalu", () => {
  assert.equal(zZaznavoGovora(false, true), true);
  assert.equal(zZaznavoGovora(false, false), false);
  assert.equal(zZaznavoGovora(true, false), true);
});

// Vezava v pogovor.tsx: .tsx se v node:test ne izvede, zato trditve berejo izvor.
test("pogovor.tsx: vezava zanke poslusanja", () => {
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /if \(zaklepMikrofona\.current\.zaseden \|\| !smeSnemati\(nacinRef\.current\)\) return;/, "v nacinu Naloge se mikrofon ne odpre");
  assert.match(vir, /odprto: ziv\.current && smeSnemati\(nacinRef\.current\)/);
  assert.match(vir, /zavrziPosnetek\.current = true;\s*\n\s*naprejPoOdgovoru\.current = false;/, "preklop na Naloge konca tudi cakanje zanke na odgovor");
  assert.match(vir, /klikMikrofonaDoka\(\{ snema: snemanje\.current !== null, stanje \}\)/);
  assert.equal(vir.split("rocnoUstavljeno.current = true;").length - 1, 2, "dok in gumb plosce");
  assert.match(vir, /const rocno = rocnoUstavljeno\.current;/, "prebrano pred prvim await (nov posnetek zastavico pocisti)");
  assert.match(vir, /poPraznemKrogu\(rocno, krogZanke\(false, prazniKrogi\.current\)\)/);
  assert.doesNotMatch(vir.slice(vir.indexOf("rec.onstop = async"), vir.indexOf("snemanje.current = { ustavi };")).replace(/zavrziPosnetek\.current = false;\s*\n\s*setStanje\("mirno"\);/, ""), /^\s*setStanje\("mirno"\);/m, "po await samo prek naMirno()");
  assert.match(vir, /const naMirno = \(\) => \{ if \(smeNaMirno\(snemanje\.current !== null\)\) setStanje\("mirno"\); \};/);
  assert.match(vir, /poGlasovnemOdgovoru\(\{ glasovno, glasOn: glasOnRef\.current, nacin: nacinRef\.current, odLine: odgovor\?\.vloga === "lina" \}\)/, "izklop glasnih odgovorov velja tudi sredi zanke");
  assert.match(vir, /zZaznavoGovora\(zmanjsanje, vZanki\) \? new ZaznavaGovora/);
  assert.match(vir, /const kam = kamSPrepisom\(nacinRef\.current, \{ brezKlika, cakaPotrditev: cakaNateRef\.current \}\);\s*\n\s*if \(kam === "poslji"\) sprejmi\(izid\.besedilo, true\);/);
  // Esc zavrze samodejni posnetek (prej ga ni bilo mogoce zavreci brez posiljanja)
  assert.match(vir, /if \(!samodejniPosnetek\.current \|\| !zaklepMikrofona\.current\.zaseden\) return false;\s*\n\s*zavrziPosnetek\.current = true;/);
  // pregled delte 3: po zavrzenem posnetku Esc NE konca (prej `return`): ustavi se tudi odgovor ali govor (esc-ustavi.test.ts)
  assert.match(vir, /zavrziPosnetek: zavrziSamodejniPosnetek,/);
  assert.doesNotMatch(vir, /if \(zavrziSamodejniPosnetek\(\)\) return;/);
  // konec zanke se napove bralniku zaslona in ni manjsi od 13 px
  assert.match(vir, /\{namig \? <p role="status" className="mb-1\.5 text-\[0\.8125rem\]/);
});

test("pregled delte 2 (varnost): samodejni posnetek zanke se med cakajoco potrditvijo NE poslje (»ja« druge osebe ali televizije ne potrdi dejanja)", () => {
  assert.equal(kamSPrepisom("pogovor", { brezKlika: true, cakaPotrditev: true }), "polje_potrditev");
  assert.equal(kamSPrepisom("pogovor", { brezKlika: true, cakaPotrditev: false }), "poslji", "brez vprasanja zanka posilja kot doslej");
  assert.equal(kamSPrepisom("pogovor", { brezKlika: false, cakaPotrditev: true }), "poslji", "posnetek po kliku lastnika ostane kot doslej");
  assert.equal(kamSPrepisom("naloge", { brezKlika: true, cakaPotrditev: true }), "polje", "skrit pogovor: v polje, brez obvestila o potrditvi");
  // brez klika sta zanka IN prekinitev Lininega govora z glasom (Lina bere vprasanje, televizija rece »ja«)
  assert.match(readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8"), /const brezKlika = vZanki \|\| samodejno === "prekinitev";/);
  assert.match(readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8"), /zapri\(\); utisaj\(\); void zacniSnemanje\("prekinitev"\); return;/);
  assert.equal((readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8").match(/zacniSnemanje\(\)/g) ?? []).length, 2, "brez oznake samo klika lastnika (dok, gumb plosce)");
  // osnutek v polju ostane, prepis se doda (obvestilo pravi, da je prepis v polju)
  assert.equal(dodajVPolje("", "da"), "da");
  assert.equal(dodajVPolje("Poklici Petra ", "da"), "Poklici Petra da");
  assert.equal(kamSPrepisom("pogovor"), "poslji");
  // obvestilo v obeh jezikih pove, da prepis ni poslan in da Lina ne poslusa vec
  assert.match(sl2.mikZankaCakaPotrditev, /nisem poslala.*Ne poslušam več/);
  assert.match(en2.mikZankaCakaPotrditev, /did not send.*stopped listening/);
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /cakaNateRef\.current = Boolean\(cakaNate\);/, "zaprtje rec.onstop bere trenutno vrednost prek ref");
  assert.match(vir, /const obvestilo = obvestiloPrepisa\(kam, izid\.oblak\);[^\n]*\n\s*if \(obvestilo\) setNamig\(vstavi\(t2\(obvestilo\), \{ razlog: sporociloStreznika\(izid\.oblak\) \}\)\);/);
  // Domov: vnosno polje je ukazna vrstica okvirja, zato gre prepis tja (sicer bi obvestilo kazalo na prazno polje)
  assert.match(vir, /const vPolje = \(b: string\) => \(onPrepis \? onPrepis\(b\) : setBesedilo\(\(prej\) => dodajVPolje\(prej, b\)\)\);/);
  assert.match(readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8"), /onPrepis=\{\(b\) => setIskanje\(\(prej\) => dodajVPolje\(prej, b\)\)\}/);
  assert.match(readFileSync(new URL("./domov.tsx", import.meta.url), "utf8"), /onPrepis=\{onPrepis\}/);
});

test("pregled delte 2: po takojsnjem ukazu brez ostanka zanka poslusa naprej; rocna ustavitev ali neuspel ukaz jo koncata Z obvestilom", () => {
  assert.equal(poTakojsnjemUkazu({ vZanki: true, rocno: false, uspeh: true }), "naprej", "prej: zanka je tiho ugasnila");
  assert.equal(poTakojsnjemUkazu({ vZanki: true, rocno: true, uspeh: true }), "napovej", "lastnik je posnetek ustavil sam");
  assert.equal(poTakojsnjemUkazu({ vZanki: true, rocno: false, uspeh: false }), "napovej", "nov posnetek bi izbrisal napako ukaza");
  assert.equal(poTakojsnjemUkazu({ vZanki: false, rocno: false, uspeh: true }), "nic", "rocni posnetek: kot doslej");
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /const po = poTakojsnjemUkazu\(\{ vZanki, rocno, uspeh: ukaz\.uspeh \}\);/);
});

test("pregled delte 2: glasovni odgovor, ki prispe po preklopu na Naloge, se ne prebere na glas in ne odpre mikrofona", () => {
  const o = { glasovno: true, glasOn: true, nacin: "pogovor" as const, odLine: true };
  assert.equal(poGlasovnemOdgovoru(o), "izgovori");
  assert.equal(poGlasovnemOdgovoru({ ...o, nacin: "naloge" }), "nic", "pogovor je skrit");
  assert.equal(poGlasovnemOdgovoru({ ...o, glasOn: false }), "naprej", "brez glasnega odgovora zanka poslusa naprej");
  assert.equal(poGlasovnemOdgovoru({ ...o, odLine: false }), "naprej");
  assert.equal(poGlasovnemOdgovoru({ ...o, glasOn: false, nacin: "naloge" }), "nic");
  assert.equal(poGlasovnemOdgovoru({ ...o, glasovno: false }), "nic", "natipkano sporocilo");
});
