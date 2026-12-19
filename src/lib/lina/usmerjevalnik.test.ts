/**
 * Usmerjevalnik modelov (spec Hybrid AI, razdelek 6; lastnik 19. 12. 2026 »Vse uporabi«): telefonski odziv ne caka za dolgo nalogo
 * lokalnega modela, brez omrezja gre lokalni model prvi, zasebno nikoli ne doda oblaka.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { nastaviDajalcaVirov, nastaviMapoZaPreizkus, nastaviMejoZaPreizkus, pridobiMesto, vKlicu } from "./omejitev-lokalnih.server.ts";
import { jeBrezOmrezja, usmeri } from "./usmerjevalnik.ts";

describe("usmerjevalnik: prednost telefonskega klica v vrsti lokalnega modela", () => {
  before(async () => {
    nastaviMapoZaPreizkus(await mkdtemp(path.join(tmpdir(), "lina-usmerjevalnik-")));
    nastaviMejoZaPreizkus(() => 1);
    nastaviDajalcaVirov(null);
  });
  after(() => { nastaviMejoZaPreizkus(null); nastaviMapoZaPreizkus(null); });

  // vsak cakajoci ob prejemu mesta zapise ime in takoj sprosti: vrstni red je odvisen samo od vrste (brez zastoja ob napaki)
  const cakaj = (N: string, ime: string, red: string[], klic = false) =>
    (klic ? vKlicu(() => pridobiMesto(N)) : pridobiMesto(N)).then((m) => { red.push(ime); m.sprosti({ izid: "ok" }); });

  it("klic prehiti cakajoco nalogo (ne prekine tekoce), naloge za njim ostanejo v svojem vrstnem redu", async () => {
    const N = "http://127.0.0.1:59871/v1/chat/completions";
    const tekoca = await pridobiMesto(N);
    const red: string[] = [];
    const vsi = [cakaj(N, "naloga1", red), cakaj(N, "naloga2", red), cakaj(N, "klic", red, true)];
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(red, [], "tekoca naloga se ni prekinjena");
    tekoca.sprosti({ izid: "ok" });
    await Promise.all(vsi);
    assert.deepEqual(red, ["klic", "naloga1", "naloga2"]);
  });

  it("brez oznake klica ostane vrsta FIFO (obnasanje drugih klicev se ne spremeni)", async () => {
    const N = "http://127.0.0.1:59872/v1/chat/completions";
    const tekoca = await pridobiMesto(N);
    const red: string[] = [];
    const vsi = [cakaj(N, "a", red), cakaj(N, "b", red)];
    tekoca.sprosti({ izid: "ok" });
    await Promise.all(vsi);
    assert.deepEqual(red, ["a", "b"]);
  });
});

describe("usmerjevalnik: brez omrezja lokalni model prvi", () => {
  const lok = (k: { provider: string }) => k.provider === "custom";
  const red = [{ provider: "anthropic", id: 1 }, { provider: "custom", id: 2 }, { provider: "openai", id: 3 }, { provider: "custom", id: 4 }];

  it("brez omrezja: lokalni najprej (stabilno), z omrezjem nespremenjeno", () => {
    assert.deepEqual(usmeri(red, true, lok).map((k) => k.id), [2, 4, 1, 3]);
    assert.deepEqual(usmeri(red, false, lok).map((k) => k.id), [1, 2, 3, 4]);
  });

  it("usmeri samo premesa: nikoli ne doda kandidata (zasebni nacrt samo z lokalnimi ostane samo lokalni)", () => {
    const zasebni = red.filter(lok);
    for (const brez of [true, false]) assert.ok(usmeri(zasebni, brez, lok).every(lok));
    assert.equal(usmeri(red, true, lok).length, red.length);
  });

  it("jeBrezOmrezja: samo zanka ali link-local = brez omrezja; javni/LAN naslov = omrezje", () => {
    const lo = { address: "127.0.0.1", family: "IPv4", internal: true };
    assert.equal(jeBrezOmrezja({ lo: [lo] as never }), true);
    assert.equal(jeBrezOmrezja({ lo: [lo], wl: [{ address: "fe80::1", family: "IPv6", internal: false }] } as never), true);
    assert.equal(jeBrezOmrezja({ lo: [lo], wl: [{ address: "192.168.0.10", family: "IPv4", internal: false }] } as never), false);
  });

  it("nacrtMozganov uporabi usmeri (vezava)", async () => {
    const { readFile } = await import("node:fs/promises");
    const s = await readFile(path.resolve("src/lib/lina/izbira-mozganov.server.ts"), "utf8");
    // prednastavitve: vrstni red iz vrstniRedPrednastavitve, usmeri ga se vedno ovije
    assert.match(s, /const izbrani = vrstniRedPrednastavitve\(n\.prednastavitev \?\? "uravnotezeno", r\.stopnja, vsi, n\.prvi\[r\.stopnja\]\)/);
    assert.match(s, /red: usmeri\(red, jeBrezOmrezja\(\), jeLokalniMozgan\)/);
    const l = await readFile(path.resolve("src/lib/lina/llm.server.ts"), "utf8");
    assert.match(l, /vKlicu\(\(\) => klicKlica\(/);
  });
});
