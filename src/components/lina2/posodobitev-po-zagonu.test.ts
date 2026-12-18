/**
 * Lastnik 18. 12. 2026 (0.2.44 -> 0.2.48): oblacek je kar naprej kazal »Posodobitev zagnana«, ceprav je bila nova Lina
 * ze namescena. Oblacek mora po zagonu preveriti namesceno razlicico (dpkg-query na strezniku) in izid skripte.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { en2, sl2 } from "./besedila.ts";
import { stanjePoZagonu } from "./posodobitev-po-zagonu.ts";

const ZACETEK = Date.parse("2026-12-18T06:48:10Z");
const ok = (namescena: string, zadnjiIzid: null | { cas: string; razlicica: string; ok: boolean; koda: "namesceno" | "preklicano" | "napaka" }) =>
  ({ naVoljo: true as const, namescena, razpolozljiva: "0.2.48", vir: "github" as const, novejsa: false, tece: false, napakaVira: false, zadnjiIzid });

test("namescena ciljna razlicica: oblacek ne ostane pri »zagnana«", () => {
  assert.equal(stanjePoZagonu(ok("0.2.48", null), "0.2.48", ZACETEK), "namescena");
});

test("namescena se stara razlicica in brez novega izida: ostane »zacela«", () => {
  assert.equal(stanjePoZagonu(ok("0.2.44", null), "0.2.48", ZACETEK), "zacela");
  // star neuspeh (pred klikom) ne steje
  assert.equal(stanjePoZagonu(ok("0.2.44", { cas: "2026-12-17T10:00:00Z", razlicica: "0.2.47", ok: false, koda: "napaka" }), "0.2.48", ZACETEK), "zacela");
});

test("neuspeh po kliku (preklicano geslo ali napaka): oblacek pokaze napako", () => {
  assert.equal(stanjePoZagonu(ok("0.2.44", { cas: "2026-12-18T06:48:40Z", razlicica: "0.2.48", ok: false, koda: "preklicano" }), "0.2.48", ZACETEK), "napaka");
});

test("uspesen izid po kliku ni napaka (dpkg-query se lahko za hip zamakne)", () => {
  assert.equal(stanjePoZagonu(ok("0.2.44", { cas: "2026-12-18T06:48:45Z", razlicica: "0.2.48", ok: true, koda: "namesceno" }), "0.2.48", ZACETEK), "zacela");
});

test("posodobitev ni na voljo (npr. ni Linuxa): ostane »zacela«, nic se ne ugiba", () => {
  assert.equal(stanjePoZagonu({ naVoljo: false, razlog: "platforma", zadnjiIzid: null }, "0.2.48", ZACETEK), "zacela");
});

test("besedila za namesceno razlicico obstajajo v obeh jezikih in imajo {r}", () => {
  for (const b of [sl2, en2]) {
    assert.ok(b.posGovorNamescena.includes("{r}"));
    assert.ok(b.posZnackaNamescena.length > 3);
  }
});

test("domov.tsx: v stanju »zacela« oblacek preverja stanje in pozna »namescena«", () => {
  const tsx = readFileSync(path.resolve("src/components/lina2/domov.tsx"), "utf8");
  assert.ok(tsx.includes("stanjePoZagonu("));
  assert.ok(tsx.includes('t2("posGovorNamescena")'));
  // cilj je razlicica ob kliku, ne ziva novaRazlicica (ta se med cakanjem lahko spremeni ali izgine)
  assert.ok(tsx.includes("stanjePoZagonu(s, ciljZagona, zacetekZagona)"));
  // ziva regija ni znotraj gumba (pregled 0.2.49): loceno sr-only obvestilo s stanjem
  assert.ok(tsx.includes('<p className="sr-only" role="status" aria-live="polite">{stanjeZagona ? besediloOblacka : ""}</p>'));
  assert.ok(!tsx.includes('<h2 aria-live'));
});
