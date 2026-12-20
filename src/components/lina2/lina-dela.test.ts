/**
 * Kartica »Lina dela« na Domovu (skica lastnika 20. 12. 2026): stanje zanke na Lininem zaslonu -> nacin kartice in seznam gumbov.
 * Gumbi so tisti, ki jih zgradi NadzorZanke (isti zeton); »Premor« ne obstaja, ker streznik ukaza za premor nima.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { podDokom } from "./dok-stanje.ts";
import { stanjeKartice } from "./lina-dela.ts";

const st = (faza: string, d: Record<string, unknown> = {}) => ({ faza, korak: 3, najvec: 30, opis: "Premikam racune", cilj: "Uredi mapo", izid: "", ...d });

test("stanje se ni znano ali zanka miruje: brez ukazov, samo Linin zaslon", () => {
  assert.deepEqual(stanjeKartice(null, false), { nacin: "neznano", stanje: "pripravljena", gumbi: ["zaslon"], korak: null });
  const m = stanjeKartice(st("miruje"), false);
  assert.equal(m.nacin, "miruje");
  assert.deepEqual(m.gumbi, ["zaslon"]);
  assert.equal(m.korak, null);
});

test("dela: pravi korak od najvec (brez odstotka), Linin zaslon, Ustavi in Potek; premora ni", () => {
  const d = stanjeKartice(st("dela"), false);
  assert.equal(d.nacin, "dela");
  assert.equal(d.stanje, "izvaja");
  assert.deepEqual(d.korak, { k: 3, n: 30 });
  assert.deepEqual(d.gumbi, ["zaslon", "ustavi", "potek"]);
  assert.ok(!(d.gumbi as string[]).includes("premor"));
});

test("korak je samo iz veljavnih stevil streznika", () => {
  assert.equal(stanjeKartice(st("dela", { korak: 0 }), false).korak, null, "pred prvim korakom ni vrstice napredka");
  assert.equal(stanjeKartice(st("dela", { najvec: 0 }), false).korak, null);
  assert.equal(stanjeKartice(st("dela", { korak: "3" }), false).korak, null);
  assert.deepEqual(stanjeKartice(st("dela", { korak: 31 }), false).korak, { k: 30, n: 30 }, "korak nikoli cez mejo");
});

test("cakanje: odgovor je PRED ostalimi gumbi; potrditev ima Dovoli enkrat in Zavrni", () => {
  assert.deepEqual(stanjeKartice(st("caka_potrditev"), false).gumbi, ["dovoli", "zavrni", "zaslon", "ustavi", "potek"]);
  assert.equal(stanjeKartice(st("caka_potrditev"), false).nacin, "potrditev");
  assert.equal(stanjeKartice(st("caka_potrditev"), false).stanje, "caka");
  assert.deepEqual(stanjeKartice(st("polovica"), false).gumbi, ["nadaljuj", "zaslon", "ustavi", "potek"]);
  assert.deepEqual(stanjeKartice(st("caka_tebe"), false).gumbi, ["naredil_sem", "zaslon", "ustavi", "potek"]);
});

test("konec: samo za delo, ki ga je nadzor videl; sicer kartica miruje (brez starega izida ob nalaganju)", () => {
  const k = stanjeKartice(st("koncano", { izid: "Racuni so v mapi." }), true);
  assert.equal(k.nacin, "konec");
  assert.deepEqual(k.gumbi, ["zaslon", "zapri_zaslon", "skrij"]);
  assert.equal(stanjeKartice(st("ustavljeno"), true).stanje, "ustavljeno");
  assert.equal(stanjeKartice(st("napaka"), true).stanje, "napaka");
  assert.equal(stanjeKartice(st("koncano"), false).nacin, "miruje");
});

// Samo trditve o izvorni kodi (izris potrebuje brskalnik in portal): en vir stanja, viden alert, fokus nikoli na ukazu.
test("lina-dela.tsx in dok.tsx: kartica je izris ISTE instance nadzora (portal), en sam alert, fokus po izginotju gumba na kartico", () => {
  const k = readFileSync(new URL("./lina-dela.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(k, /<NadzorZanke|zankaZaslonaUkazFn|zankaZaslonaStanjeFn/, "kartica nima svojega nadzora, poizvedbe ali ukazov");
  assert.match(k, /role="alert"/);
  assert.match(k, /koren\.current\?\.focus\(\)/);
  assert.doesNotMatch(k, /%/, "brez odstotkov napredka");
  const dok = readFileSync(new URL("./dok.tsx", import.meta.url), "utf8");
  assert.match(dok, /createPortal\(<LinaDela d=\{d\}/);
  // napaka ukaza je na Domovu v kartici, ne se enkrat pod dokom (odlocitev: dok-stanje.ts podDokom)
  const zaprt = { razsirjeno: false, napaka: true, nadzorDrugje: true, nacin: "vrstica" } as const;
  assert.deepEqual([podDokom({ ...zaprt, kartica: true }), podDokom({ ...zaprt, kartica: false })], [null, "napaka"]);
});
