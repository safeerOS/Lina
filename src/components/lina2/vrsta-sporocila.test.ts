/**
 * Pregled 20. 12. 2026 (2): sporocilo, poslano med Lininim odgovorom, je izginilo (poslji se je vrnil ob caka, ukazna vrstica je bila
 * ze prazna). Zdaj caka v vrsti najvec ENO sporocilo; poslje se, ko Lina konca, drugo ga zamenja. Nikoli dva klica modela hkrati.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NAJVEC_POSKUSOV_OSNUTKA, kamSSporocilom, korakVrste, obnoviVrsto, ponoviIskanjeOsnutka, shraniVrsto } from "./vrsta-sporocila.ts";

test("prazno se ne prevzame; prosto = poslji; zasedeno = v vrsto", () => {
  assert.equal(kamSSporocilom("  ", false), "nic");
  assert.equal(kamSSporocilom("", true), "nic");
  assert.equal(kamSSporocilom("pokliči Petra", false), "poslji");
  assert.equal(kamSSporocilom("pokliči Petra", true), "vrsta");
});

test("»ustavi« ni nikoli v vrsti (izvede se takoj, tudi med odgovorom)", () => {
  assert.equal(kamSSporocilom("ustavi", true), "poslji");
  assert.equal(kamSSporocilom("Lina, stop", true), "poslji");
});

const prosto = { caka: false, vOzadju: false, tujeDelo: false, cakaNate: false, neuspelo: false };

test("iz vrste gre sele, ko ni vec cakanja in prekinjen klic ni vec v teku", () => {
  const v = { besedilo: "drugo", glasovno: false };
  assert.deepEqual(korakVrste(v, { ...prosto, caka: true }), { kaj: "cakaj" });
  assert.deepEqual(korakVrste(v, { ...prosto, vOzadju: true }), { kaj: "cakaj" }, "po Ustavi klic na strezniku se tece");
  assert.deepEqual(korakVrste(v, { ...prosto, tujeDelo: true }), { kaj: "zadrzi", razlog: "prenos" }, "odgovor prejsnje plosce se tece: ko konca, zgodovina te plosce se ni sveza");
  assert.deepEqual(korakVrste(v, prosto), { kaj: "poslji", sporocilo: v });
  assert.deepEqual(korakVrste(null, prosto), { kaj: "cakaj" });
});

// Pregled delte 20. 12. 2026 (visoko): cakajoci »da« je potrdil vprasanje, ki ga lastnik se ni videl; po neuspehu je vrsta pobrisala napako.
test("vrsta se NE poslje sama, ko se odgovor konca z vprasanjem za potrditev ali ko prejsnje posiljanje ni uspelo", () => {
  const v = { besedilo: "da", glasovno: false };
  assert.deepEqual(korakVrste(v, { ...prosto, cakaNate: true }), { kaj: "zadrzi", razlog: "potrditev" });
  assert.deepEqual(korakVrste(v, { ...prosto, neuspelo: true }), { kaj: "zadrzi", razlog: "neuspelo" });
  assert.deepEqual(korakVrste(v, { ...prosto, neuspelo: true, cakaNate: true }), { kaj: "zadrzi", razlog: "neuspelo" });
  assert.deepEqual(korakVrste(v, { ...prosto, caka: true, cakaNate: true }), { kaj: "cakaj" }, "med odgovorom se se ne odloca");
});

test("zadrzano sporocilo se nikoli vec ne poslje samo (samo z gumbom), tudi ko razlog mine", () => {
  const z = { besedilo: "da", glasovno: false, zadrzano: "potrditev" as const };
  assert.deepEqual(korakVrste(z, prosto), { kaj: "cakaj" });
});

test("vrsta prezivi menjavo plosce (Domov -> Pogovor), a jo nova plosca dobi ZADRZANO: stari klic lahko se tece", () => {
  shraniVrsto({ besedilo: "poklici Petra", glasovno: true });
  assert.deepEqual(obnoviVrsto(), { besedilo: "poklici Petra", glasovno: true, zadrzano: "prenos" });
  assert.deepEqual(korakVrste(obnoviVrsto(), prosto), { kaj: "cakaj" });
  shraniVrsto({ besedilo: "da", glasovno: false, zadrzano: "potrditev" });
  assert.equal(obnoviVrsto()?.zadrzano, "potrditev", "razlog ostane");
  shraniVrsto(null);
  assert.equal(obnoviVrsto(), null);
});

test("pogovor.tsx: ukaz je prevzet samo, ko je poslan ali v vrsti; vrsta se vidi", () => {
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /if \(sprejmi\(ukaz\.besedilo\)\) onPrevzeto\?\.\(\);/);
  assert.doesNotMatch(vir, /void poslji\(ukaz\.besedilo\);\s*onPrevzeto/);
  assert.match(vir, /await poslji\(izid\.besedilo, true\)|sprejmi\(izid\.besedilo, true\)/);
  assert.doesNotMatch(vir, /await poslji\(izid\.besedilo, true\)/, "tudi prepis govora gre skozi vrsto");
  assert.ok((vir.match(/t2\("vrstaPoOdgovoru"\)/g) ?? []).length >= 1);
  // zaklep pred awaitom: dva zaporedna klica v istem krogu ne sprozita dveh klicev modela
  assert.match(vir, /cakaRef\.current = true;\s*\n\s*stevecPosiljanj\.current \+= 1;\s*\n\s*setCaka\(true\);/);
  // poslji iz starega izrisa (prepis govora) ne sme soditi po zastarelem stanju `caka`: sporocilo bi tiho izginilo
  assert.match(vir, /zPriponkami\.length === 0\) \|\| cakaRef\.current\) return;/);
  assert.doesNotMatch(vir, /zPriponkami\.length === 0\) \|\| caka\b/);
});

// Pregled 20. 12. 2026 (najdbe 4, 5, 7): trditve berejo izvor, ker se .tsx v node:test ne izvede.
test("branje zgodovine ne povozi svezega sporocila: odgovor branja, zacetega pred posiljanjem, se zavrze", async () => {
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /cakaRef\.current = true;\s*\n\s*stevecPosiljanj\.current \+= 1;/);
  assert.match(vir, /const posiljanj = stevecPosiljanj\.current;\s*\n\s*void zgodovinaZaOsvezitevFn\(\{ data: \{ podpis \} \}\)\.then\(\(o\) => \{\s*\n\s*if \(posiljanj !== stevecPosiljanj\.current \|\| cakaRef\.current\) return;/);
});

test("»Nadaljuj v pogovoru« med odgovorom: nova plosca prevzame osnutek s streznika in po koncu takoj prebere zgodovino", async () => {
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /if \(o\.besedilo\) \{ setOsnutek\(o\.besedilo\); setTujeDelo\(true\); return; \}\s*\n\s*if \(ponoviIskanjeOsnutka\(/);
  assert.match(vir, /setTujeDelo\(false\);\s*\n\s*setOsnutek\(""\);[\s\S]{0,120}void asistentZgodovinaFn\(\)/);
  assert.equal(vir.split("{(caka || tujeDelo) && osnutek ? (").length - 1, 2, "osnutek je viden v obeh pogledih");
});

test("opomniki: pasica pride v stanje pred zapisom »obvesceno«; zamujeni (> 6 h) se ne oznacijo; ure miru po ljubljanski uri", async () => {
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  const del = vir.slice(vir.indexOf("export function OpomnikiVOzadju()"));
  const pasica = del.indexOf("setOpozorila((prej) => [...prej, z]);");
  const zapis = del.indexOf("koledarSpremeniFn({ data: { id: z.id, obvesceno: true } })");
  assert.ok(pasica > 0 && zapis > pasica, "najprej pasica, nato zapis");
  assert.match(del, /zdaj - cas <= ZAMUJEN_OPOMNIK_MS && !prikazani\.has\(z\.id\)/, "zamujeni in ze prikazani ne pridejo v zanko, zato se ne oznacijo");
  assert.match(del, /uraLokalno: vLjubljani\(new Date\(\)\)\.getHours\(\)/);
  assert.doesNotMatch(del, /uraLokalno: new Date\(\)\.getHours\(\)/);
});

test("opomniki: okvir jih izrise natanko enkrat, zunaj posamezne strani (sicer se na racunalniku ne prozijo)", () => {
  const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");
  assert.equal(okvir.split("<OpomnikiVOzadju />").length - 1, 1);
  assert.ok(okvir.indexOf("<OpomnikiVOzadju />") > okvir.lastIndexOf("</main>"), "zunaj vsebine strani");
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  const del = vir.slice(vir.indexOf("export function OpomnikiVOzadju()"));
  assert.match(del, /navigator\.locks\.request\("lina-opomniki", \{ ifAvailable: true \}, \(z\) => \(z \? preveri\(\) : undefined\)\)/, "vec oken: en opomnik enkrat");
  assert.doesNotMatch(del, /opozorila\.length === 0\) return null/, "obmocje za bralnik zaslona je stalno");
});

test("stran Pogovor: med odgovorom gre natipkano sporocilo v isto vrsto (prej je ostalo v polju); priponke pocakajo", () => {
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /function oddajVnos\(\) \{\s*\n\s*if \(\(cakaRef\.current \|\| vOzadjuRef\.current \|\| tujeDeloRef\.current\) && priponke\.length === 0\) \{\s*\n\s*if \(sprejmi\(besedilo\)\) setBesedilo\(""\);/);
  assert.equal(vir.split("oddajVnos();").length - 1, 2, "obrazec in Enter");
  assert.match(vir, /disabled=\{\(caka && priponke\.length > 0\) \|\| \(!besedilo\.trim\(\) && priponke\.length === 0\)\}/, "gumb Poslji med odgovorom ni onemogocen");
});

test("pogovor.tsx: vrsta odloca prek korakVrste; poslji iz vrste ne brise osnutka; zadrzano ima gumba Poslji zdaj in Zavrzi", () => {
  const vir = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(vir, /korakVrste\(vVrsti, \{ caka, vOzadju, tujeDelo, cakaNate: Boolean\(cakaNate\), neuspelo: zadnjeNeuspelo\.current \}\)/);
  assert.match(vir, /if \(korak\.kaj === "zadrzi"\) return nastaviVrsto\(\{ \.\.\.vVrsti!, zadrzano: korak\.razlog \}\);/);
  assert.match(vir, /useState<VVrsti \| null>\(obnoviVrsto\)/, "vrsta se obnovi iz skupne shrambe");
  assert.doesNotMatch(vir, /setVVrsti\(/, "vsaka sprememba gre skozi nastaviVrsto (shramba)");
  assert.match(vir, /if \(vsebina === undefined\) setBesedilo\(""\);/, "sporocilo iz vrste, glasu ali ukazne vrstice ne brise osnutka");
  assert.doesNotMatch(vir, /cas: casPoslano \}\]\);\s*\n\s*setBesedilo\(""\);/);
  assert.equal(vir.split("zadnjeNeuspelo.current = true;").length - 1, 2, "neuspeh: !izid.ok in izjema");
  assert.match(vir, /setCaka\(true\);\s*\n\s*zadnjeNeuspelo\.current = false;/);
  assert.equal(vir.split("{vrsticaVrste}").length - 1, 2, "vrstica vrste z gumboma v obeh pogledih");
  assert.match(vir, /t2\("vrstaPosljiZdaj"\)[\s\S]{0,300}t2\("vrstaZavrzi"\)/);
  // tuje delo (odgovor prejsnje plosce) steje kot zasedeno
  assert.match(vir, /kamSSporocilom\(vsebina, cakaRef\.current \|\| vOzadjuRef\.current \|\| tujeDeloRef\.current\)/);
});

test("iskanje osnutka tujega odgovora se ponavlja, dokler je zadnje sporocilo lastnikovo (Lina se ni izpisala znaka), z mejo", () => {
  assert.equal(ponoviIskanjeOsnutka({ poskusov: 0, zgodovinaNalozena: false, zadnjaVloga: undefined }), true, "zgodovina se ni prebrana");
  assert.equal(ponoviIskanjeOsnutka({ poskusov: 5, zgodovinaNalozena: true, zadnjaVloga: "lastnik" }), true);
  assert.equal(ponoviIskanjeOsnutka({ poskusov: 5, zgodovinaNalozena: true, zadnjaVloga: "lina" }), false);
  assert.equal(ponoviIskanjeOsnutka({ poskusov: 5, zgodovinaNalozena: true, zadnjaVloga: undefined }), false, "prazen pogovor");
  assert.equal(ponoviIskanjeOsnutka({ poskusov: NAJVEC_POSKUSOV_OSNUTKA, zgodovinaNalozena: true, zadnjaVloga: "lastnik" }), false);
});
