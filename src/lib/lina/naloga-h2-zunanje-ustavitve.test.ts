// Harness² (google-research/harness2, Apache-2.0, judge.py: »a failure is None, never a zero«; samo zamisel): naloga, ki jo je ustavil
// zunanji razlog (nadgradnja, lastnikovo stikalo, dnevna meja porabe), ni neuspeh vescine in ne steje v A/B, izhodisce ali lokalni model.
import test from "node:test";
import assert from "node:assert/strict";
import { najdiKandidate, ocenaAB, stejeVAB, ZUNANJE_USTAVITVE } from "./izkusnje-analiza.ts";
import { MIN_UCNIH, MIN_ZADRZANIH, naucIinPrimerjaj } from "./izkusnje-model.ts";
import type { ZapisIzkusnje } from "./izkusnje-zapis.server.ts";

const zapis = (p: Partial<ZapisIzkusnje> = {}): ZapisIzkusnje => ({
  cas: 1, naloga: "", tip: "programiranje", stopnja: "zahtevno", mozgani: "gemini|gemini-2.5-pro", veriga: ["isci", "beri"], izid: "uspeh",
  razlog: "dosezeno", koraki: 3, ms: 100, zetoni: 100, cena: 4, jezik: "sl", znanje: 0, okuzeno: 0, kandidat: "", krak: "", ...p,
});
const serija = (n: number, u: number, p: Partial<ZapisIzkusnje>) => Array.from({ length: n }, (_, i) => zapis({ ...p, izid: i < u ? "uspeh" : "neuspeh", razlog: i < u ? "dosezeno" : "meja-korakov" }));
const zunanji = (n: number, razlog: string, p: Partial<ZapisIzkusnje>) => Array.from({ length: n }, () => zapis({ ...p, izid: "nepopolno", razlog }));
const O = { register: new Set(["isci", "beri", "pisi"]), zahtevaPotrditev: new Set<string>(), zdaj: 5 };

test("zunanje ustavitve so zaprt seznam; meja korakov in varnostni filter stejeta", () => {
  for (const r of ["nadgradnja", "izklopljeno", "dnevna-meja"]) assert.ok(ZUNANJE_USTAVITVE.has(r), r);
  for (const r of ["meja-korakov", "koraki", "cas", "zetoni", "varnost", "rok-pomocnika", "dosezeno"]) assert.ok(stejeVAB(zapis({ razlog: r })), r);
  assert.equal(stejeVAB(zapis({ razlog: "nadgradnja", izid: "nepopolno" })), false);
  assert.equal(stejeVAB(zapis({ okuzeno: 1 })), false);
});

test("A/B: nadgradnje med nalogami kraka z ne razredcijo boljse vescine", () => {
  const k = { kandidat: "k-1" };
  const z = [...serija(20, 14, { ...k, krak: "z" }), ...serija(20, 8, { ...k, krak: "brez" }), ...zunanji(10, "nadgradnja", { ...k, krak: "z" })];
  const r = ocenaAB(z, "k-1");
  assert.equal(r.z, 20);
  assert.equal(r.odlocitev, "sprejmi");
});

test("A/B: izklop med nalogami kraka brez ne napihne vescine", () => {
  const k = { kandidat: "k-1" };
  const z = [...serija(20, 10, { ...k, krak: "z" }), ...serija(20, 10, { ...k, krak: "brez" }), ...zunanji(15, "izklopljeno", { ...k, krak: "brez" })];
  const r = ocenaAB(z, "k-1");
  assert.equal(r.brez, 20);
  assert.equal(r.odlocitev, "zavrzi");
});

test("izhodisce: vzorec se najde tudi, ce je vmes vec nalog ustavila nadgradnja", () => {
  const z = [...serija(20, 18, { veriga: ["isci", "beri"] }), ...serija(20, 6, { veriga: ["pisi"] }), ...zunanji(30, "nadgradnja", { veriga: ["isci", "beri"] })];
  const k = najdiKandidate(z, [], O);
  assert.equal(k.length, 1);
  assert.deepEqual(k[0]!.odkritje, { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 });
});

test("lokalni model: zunanje ustavitve niso ucni podatki", () => {
  const ciste = Array.from({ length: MIN_UCNIH + MIN_ZADRZANIH - 1 }, (_, i) => zapis({ cas: i, izid: i % 3 ? "uspeh" : "neuspeh" }));
  assert.equal(naucIinPrimerjaj(ciste, 9), null);
  assert.equal(naucIinPrimerjaj([...ciste, ...zunanji(50, "dnevna-meja", { cas: 99_999 })], 9), null);
});
