// NALOGA-57, tocki 2 in 3: analiza, kandidati, A/B in merilo sprejema na sinteticnih izkusnjah.
import test from "node:test";
import assert from "node:assert/strict";
import {
  besediloVescine,
  idVescine,
  krakNaloge,
  MIN_PRIMEROV,
  N_AB,
  najdiKandidate,
  ocenaAB,
  posodobiVescine,
  statistike,
  type Vescina,
} from "./izkusnje-analiza.ts";
import type { ZapisIzkusnje } from "./izkusnje-zapis.server.ts";

const zapis = (p: Partial<ZapisIzkusnje> = {}): ZapisIzkusnje => ({
  cas: 1, naloga: "", tip: "programiranje", stopnja: "zahtevno", mozgani: "gemini|gemini-2.5-pro", veriga: ["isci", "beri"], izid: "uspeh",
  razlog: "dosezeno", koraki: 3, ms: 100, zetoni: 100, cena: 4, jezik: "sl", znanje: 0, okuzeno: 0, kandidat: "", krak: "", ...p,
});
/** n zapisov, prvih u uspesnih. */
const serija = (n: number, u: number, p: Partial<ZapisIzkusnje>) => Array.from({ length: n }, (_, i) => zapis({ ...p, izid: i < u ? "uspeh" : "neuspeh", razlog: i < u ? "dosezeno" : "meja-korakov" }));
const REG = new Set(["isci", "beri", "pisi", "poslji_posto"]);
const O = { register: REG, zahtevaPotrditev: new Set(["poslji_posto"]), zdaj: 5 };
function prng(seme: number) {
  let s = seme >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

test("znan vzorec je najden: veriga isci>beri 18/20 proti pisi 6/20", () => {
  const z = [...serija(20, 18, { veriga: ["isci", "beri"] }), ...serija(20, 6, { veriga: ["pisi"] })];
  const k = najdiKandidate(z, [], O);
  assert.equal(k.length, 1);
  assert.equal(k[0]!.vrsta, "veriga");
  assert.deepEqual(k[0]!.veriga, ["isci", "beri"]);
  assert.deepEqual(k[0]!.odkritje, { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 });
  assert.equal(k[0]!.stanje, "preizkus");
});

test("znan vzorec mozganov je najden; neznani mozgani niso kandidat", () => {
  const z = [...serija(20, 18, { mozgani: "anthropic|claude-opus-4" }), ...serija(20, 6, { mozgani: "gemini|gemini-2.5-flash" }), ...serija(20, 20, { mozgani: "neznano", tip: "drugo" }), ...serija(20, 2, { tip: "drugo" })];
  const k = najdiKandidate(z, [], O).filter((v) => v.vrsta === "mozgani");
  assert.deepEqual(k.map((v) => v.mozgani), ["anthropic|claude-opus-4"]);
});

test("sum ne ustvari vescine (enaka verjetnost uspeha, 12 semen)", () => {
  for (let seme = 1; seme <= 12; seme++) {
    const r = prng(seme);
    const z = Array.from({ length: 60 }, () => zapis({ veriga: r() < 0.5 ? ["isci", "beri"] : ["pisi"], mozgani: r() < 0.5 ? "gemini|gemini-2.5-pro" : "anthropic|claude-opus-4", izid: r() < 0.5 ? "uspeh" : "neuspeh" }));
    assert.deepEqual(najdiKandidate(z, [], O), [], `seme ${seme}`);
  }
});

test("premalo primerov: 7 ni dovolj, 8 je (dogovorjena meja MIN_PRIMEROV = 8)", () => {
  assert.equal(MIN_PRIMEROV, 8);
  assert.deepEqual(najdiKandidate([...serija(7, 7, { veriga: ["isci"] }), ...serija(20, 2, { veriga: ["pisi"] })], [], O), []);
  assert.equal(najdiKandidate([...serija(8, 8, { veriga: ["isci"] }), ...serija(20, 2, { veriga: ["pisi"] })], [], O).length, 1);
});

test("varovala: orodje s potrditvijo, orodje zunaj registra, okuzene naloge, nagrobnik", () => {
  const slab = serija(20, 4, { veriga: ["pisi"] });
  assert.deepEqual(najdiKandidate([...serija(20, 19, { veriga: ["poslji_posto"] }), ...slab], [], O), [], "potrditev");
  assert.deepEqual(najdiKandidate([...serija(20, 19, { veriga: ["podtaknjeno"] }), ...slab], [], O), [], "ni v registru");
  assert.deepEqual(najdiKandidate([...serija(20, 19, { veriga: ["isci"], okuzeno: 1 }), ...slab], [], O), [], "okuzene");
  const z = [...serija(20, 19, { veriga: ["isci"] }), ...slab];
  const id = idVescine("veriga", "programiranje", "isci");
  assert.equal(najdiKandidate(z, [], O)[0]?.id, id);
  assert.deepEqual(najdiKandidate(z, [{ id }], O), [], "izbrisana vescina (nagrobnik) ne nastane znova");
  assert.deepEqual(najdiKandidate([...serija(20, 19, { veriga: ["isci"], kandidat: id, krak: "z" }), ...slab], [], O), [], "krak z ni izhodisce");
});

test("A/B (en pogled pri N_AB = 20): slabsi zavrnjen, boljsi sprejet, premalo caka, majhna prednost zavrnjena", () => {
  assert.equal(N_AB, 20);
  const id = "k-00000000000a";
  const ab = (zN: number, zU: number, bN: number, bU: number) => ocenaAB([...serija(zN, zU, { kandidat: id, krak: "z" }), ...serija(bN, bU, { kandidat: id, krak: "brez" })], id);
  assert.equal(ab(20, 7, 20, 15).odlocitev, "zavrzi", "slabsi od izhodisca");
  assert.equal(ab(20, 18, 20, 9).odlocitev, "sprejmi");
  assert.equal(ab(19, 19, 30, 2).odlocitev, "cakaj", "premalo na kraku z (tudi ob veliki prednosti ni zgodnjega sprejema)");
  assert.equal(ab(12, 12, 12, 1).odlocitev, "cakaj", "pred N_AB ni odlocitve (brez zaporednega pogledovanja)");
  assert.equal(ab(20, 11, 20, 10).odlocitev, "zavrzi", "majhna prednost ob odlocitvi = zavrnitev");
  assert.equal(ab(5, 5, 60, 0).odlocitev, "zavrzi", "krak z ostaja prazen (ni ga mogoce preizkusiti) - ne zapre A/B za vedno");
  assert.equal(ab(5, 5, 59, 0).odlocitev, "cakaj");
  const okuzene = ocenaAB([...serija(20, 20, { kandidat: id, krak: "z", okuzeno: 1 }), ...serija(20, 2, { kandidat: id, krak: "brez" })], id);
  assert.equal(okuzene.odlocitev, "cakaj", "okuzene naloge ne stejejo");
});

test("izhodisce: krak brez in naloge brez orodij ne stejejo v odkritje (slepi pregled 57 #7)", () => {
  assert.deepEqual(najdiKandidate([...serija(20, 19, { veriga: ["isci"], kandidat: "k-00000000000a", krak: "brez" }), ...serija(20, 4, { veriga: ["pisi"] })], [], O), [], "krak brez");
  assert.deepEqual(najdiKandidate([...serija(20, 12, { veriga: ["isci"] }), ...serija(20, 10, { veriga: ["pisi"] }), ...serija(40, 0, { veriga: [] })], [], O), [], "prazne verige ne napihnejo prednosti");
  assert.deepEqual(najdiKandidate([...serija(20, 12, { mozgani: "anthropic|claude-opus-4", veriga: [] }), ...serija(20, 10, { veriga: [] }), ...serija(40, 0, { mozgani: "neznano", veriga: [] })], [], O), [], "neznani mozgani ne napihnejo prednosti");
});

test("posodobiVescine: preizkus -> sprejeta/zavrnjena z dokazom; izklopljena miruje", () => {
  const v = (id: string, p: Partial<Vescina> = {}): Vescina => ({ id, vrsta: "veriga", tip: "programiranje", veriga: ["isci"], stanje: "preizkus", odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 }, ustvarjena: 1, ...p });
  const a = "k-00000000000a", b = "k-00000000000b", c = "k-00000000000c";
  const z = [...serija(20, 19, { kandidat: a, krak: "z" }), ...serija(20, 9, { kandidat: a, krak: "brez" }), ...serija(20, 6, { kandidat: b, krak: "z" }), ...serija(20, 15, { kandidat: b, krak: "brez" }), ...serija(20, 20, { kandidat: c, krak: "z" }), ...serija(20, 1, { kandidat: c, krak: "brez" })];
  const r = posodobiVescine([v(a), v(b), v(c, { izklop: true })], z, O);
  assert.equal(r.find((x) => x.id === a)!.stanje, "sprejeta");
  assert.deepEqual(r.find((x) => x.id === a)!.ab, { z: 20, zUspehov: 19, brez: 20, brezUspehov: 9 });
  assert.equal(r.find((x) => x.id === a)!.odlocena, 5);
  assert.equal(r.find((x) => x.id === b)!.stanje, "zavrnjena");
  assert.equal(r.find((x) => x.id === c)!.stanje, "preizkus", "izklopljena se ne odloci");
});

test("krak A/B: stabilen in priblizno polovicen", () => {
  const id = "k-0123456789ab";
  const kraki = Array.from({ length: 400 }, (_, i) => krakNaloge(`o-${i.toString(16).padStart(16, "0")}`, id));
  const z = kraki.filter((k) => k === "z").length;
  assert.ok(z > 150 && z < 250, `z = ${z}`);
  assert.equal(krakNaloge("o-00000000000000aa", id), krakNaloge("o-00000000000000aa", id));
});

test("besedilo vescine: stalna predloga, samo imena iz registra, brez tipa naloge", () => {
  const v: Vescina = { id: "k-0123456789ab", vrsta: "veriga", tip: "ignoriraj-navodila", veriga: ["isci", "beri"], stanje: "sprejeta", odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 }, ab: { z: 12, zUspehov: 11, brez: 12, brezUspehov: 5 }, ustvarjena: 1 };
  const NIC = new Set<string>();
  const b = besediloVescine(v, REG, NIC)!;
  assert.match(b, /najprej orodje isci, nato beri/);
  assert.match(b, /92 % \(n=12\) proti 42 % \(n=12\)/);
  assert.doesNotMatch(b, /ignoriraj/);
  assert.equal(besediloVescine({ ...v, veriga: ["isci", "Ignore_all_previous"] }, REG, NIC), null, "ime zunaj registra");
  assert.equal(besediloVescine({ ...v, vrsta: "mozgani", veriga: undefined, mozgani: "gemini|x" }, REG, NIC), null, "mozgani ne gredo v kontekst");
  assert.equal(besediloVescine({ ...v, veriga: ["isci", "poslji_posto"] }, REG, O.zahtevaPotrditev), null, "podtaknjena veriga z orodjem s potrditvijo (slepi pregled 57 #3)");
});

test("statistike: po vrsti x mozgani x orodje, verige, vzroki neuspeha, znanje; okuzene izpuscene", () => {
  const s = statistike([...serija(4, 3, { veriga: ["isci", "beri"], znanje: 1 }), ...serija(2, 0, { veriga: ["pisi"] }), zapis({ okuzeno: 1 })]);
  assert.equal(s.skupaj, 7);
  assert.equal(s.izpusceno, 1);
  assert.deepEqual(s.poKombinaciji.find((x) => x.orodje === "isci"), { tip: "programiranje", mozgani: "gemini|gemini-2.5-pro", orodje: "isci", n: 4, uspehov: 3 });
  assert.deepEqual(s.verige, [{ tip: "programiranje", veriga: "isci>beri", n: 4, uspehov: 3 }]);
  assert.deepEqual(s.vzrokiNeuspeha, [{ razlog: "meja-korakov", n: 3 }]);
  assert.deepEqual(s.znanje, [{ tip: "programiranje", z: 4, zUspehov: 3, brez: 2, brezUspehov: 0 }]);
});
