// NALOGA-57, tocka 4: lokalni model (logisticna regresija) se uporabi samo, ko na zadrzanih podatkih premaga pravila.
import test from "node:test";
import assert from "node:assert/strict";
import { naucIinPrimerjaj, napovej, preurediMozgane, MIN_UCNIH, MIN_ZADRZANIH, type LokalniModel } from "./izkusnje-model.ts";
import type { ZapisIzkusnje } from "./izkusnje-zapis.server.ts";

const FLASH = "gemini|gemini-2.5-flash"; // moc 2
const OPUS = "anthropic|claude-opus-4"; // moc 4
const SONNET = "anthropic|claude-sonnet-4"; // moc 3
const zapis = (cas: number, tip: string, mozgani: string, ok: boolean): ZapisIzkusnje => ({
  cas, naloga: "", tip, stopnja: "zahtevno", mozgani, veriga: [], izid: ok ? "uspeh" : "neuspeh", razlog: ok ? "dosezeno" : "napaka",
  koraki: 1, ms: 1, zetoni: 1, cena: 1, jezik: "sl", znanje: 0, okuzeno: 0, kandidat: "", krak: "",
});
function prng(seme: number) {
  let s = seme >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
/** Podatki, kjer pravila (mocnejsi = uspeh) pri tipu »prevod« zgresijo: tam uspe sibkejsi model. */
function podatki(n: number, pravilaPrav: boolean, seme = 7): ZapisIzkusnje[] {
  const r = prng(seme);
  return Array.from({ length: n }, (_, i) => {
    const tip = i % 2 ? "prevod" : "programiranje";
    const mozgani = r() < 0.5 ? FLASH : OPUS;
    const mocan = mozgani === OPUS;
    const p = pravilaPrav || tip === "programiranje" ? (mocan ? 0.95 : 0.05) : mocan ? 0.1 : 0.9;
    return zapis(i, tip, mozgani, r() < p);
  });
}

test("model premaga pravila na zadrzanih podatkih -> sprejet (stevila zapisana)", () => {
  const m = naucIinPrimerjaj(podatki(1000, false), 9)!;
  assert.ok(m, "model");
  assert.equal(m.ucnih, 800);
  assert.equal(m.zadrzanih, 200);
  assert.ok(m.natancnostModela >= Math.max(m.natancnostPravil, m.natancnostVecine) + 0.05, `model ${m.natancnostModela} pravila ${m.natancnostPravil} vecina ${m.natancnostVecine}`);
  assert.ok(m.mcnemarZ >= 1.96, `McNemar ${m.mcnemarZ}`);
  assert.equal(m.sprejet, true);
  assert.ok(napovej(m.utezi, { tip: "prevod", stopnja: "zahtevno", mozgani: FLASH }) > napovej(m.utezi, { tip: "prevod", stopnja: "zahtevno", mozgani: OPUS }));
});

test("ko so pravila ze prava, model ni sprejet (ne premaga za PREDNOST)", () => {
  const m = naucIinPrimerjaj(podatki(1000, true), 9)!;
  assert.equal(m.sprejet, false, `model ${m.natancnostModela} pravila ${m.natancnostPravil}`);
});

test("izid brez signala (nakljucen): model ni sprejet, tudi ce pravila vedno zgresijo (slepi pregled 57 #4)", () => {
  const r = prng(3);
  // vsi mozgani sibki (flash): pravila pri zahtevno vedno napovejo neuspeh; uspeh nakljucen 80 % - model = vecinski razred (0,815),
  // pravila 0,185: brez primerjave z vecinskim razredom bi bil sprejet (izmerjeno, n57-orodja/razhrosci-vecina.mts)
  const z = Array.from({ length: 1000 }, (_, i) => zapis(i, r() < 0.5 ? "a" : "b", FLASH, r() < 0.8));
  const m = naucIinPrimerjaj(z, 1)!;
  assert.equal(m.sprejet, false, `model ${m.natancnostModela} pravila ${m.natancnostPravil} vecina ${m.natancnostVecine}`);
});

test("premalo podatkov: brez modela; okuzene in neznani mozgani ne stejejo", () => {
  assert.equal(naucIinPrimerjaj(podatki(MIN_UCNIH + MIN_ZADRZANIH - 1, false), 1), null);
  const z = podatki(200, false).map((x, i) => (i % 2 ? { ...x, okuzeno: 1 as const } : { ...x, mozgani: "neznano" }));
  assert.equal(naucIinPrimerjaj(z, 1), null);
});

const red = [{ provider: "anthropic", model: "claude-opus-4" }, { provider: "anthropic", model: "claude-sonnet-4" }, { provider: "gemini", model: "gemini-2.5-flash" }];
const sprejet = (m: LokalniModel | null): LokalniModel => ({ ...m!, sprejet: true });

test("preurediMozgane: nauceno samo preuredi, nikoli pod najmanjso mocjo in nikoli mimo lastnikove izbire", () => {
  const prvi = (r: typeof red) => `${r[0]!.provider}|${r[0]!.model}`;
  assert.equal(prvi(preurediMozgane(red, { stopnja: "zahtevno", tip: "x", lastnikIzbral: false, prednost: SONNET })), SONNET);
  assert.equal(prvi(preurediMozgane(red, { stopnja: "zahtevno", tip: "x", lastnikIzbral: true, prednost: SONNET })), OPUS, "lastnik izbral");
  assert.equal(prvi(preurediMozgane(red, { stopnja: "zahtevno", tip: "x", lastnikIzbral: false, prednost: FLASH })), OPUS, "flash pod najmanjso mocjo zahtevno");
  assert.equal(prvi(preurediMozgane(red, { stopnja: "srednje", tip: "x", lastnikIzbral: false, prednost: FLASH })), FLASH, "srednje: flash dovoljen");
  assert.equal(prvi(preurediMozgane(red, { stopnja: "zahtevno", tip: "x", lastnikIzbral: false, prednost: "gemini|tuj" })), OPUS, "kandidata ni v redu");
  assert.equal(preurediMozgane(red, { stopnja: "zahtevno", tip: "x", lastnikIzbral: false, prednost: SONNET }).length, 3, "noben kandidat ni dodan ali odstranjen");
  // model: pri »prevod« napove flash, a zahtevno ga ne dovoli; pri srednje ga sme postaviti na prvo mesto
  const m = naucIinPrimerjaj(podatki(1000, false), 9)!;
  assert.equal(prvi(preurediMozgane(red, { stopnja: "zahtevno", tip: "prevod", lastnikIzbral: false, model: sprejet(m) })) !== FLASH, true);
  assert.equal(prvi(preurediMozgane(red, { stopnja: "srednje", tip: "prevod", lastnikIzbral: false, model: sprejet(m) })), FLASH);
  assert.equal(prvi(preurediMozgane(red, { stopnja: "srednje", tip: "prevod", lastnikIzbral: false, model: { ...m, sprejet: false } })), OPUS, "nesprejet model ne vpliva");
});
