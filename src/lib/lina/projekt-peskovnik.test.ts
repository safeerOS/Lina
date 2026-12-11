// Merilo »preizkus« izvaja kodo iz delovne mape (lahko jo je napisal model): samo v peskovniku, sicer ni dokaza (11. 12. 2026).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { izpeljiIzCilja, odpriProjekt, preveriMerilo } from "./projekt.server.ts";
import type { Merilo } from "./projekt.ts";

const tap: Merilo = { id: "m1", besedilo: "t", vrsta: "preizkus", preverjanje: { vrsta: "preizkus", ukaz: ["node", "--test"], parser: "tap" }, stanje: "odprto", dokazId: null, zadnjiPoskus: null };

async function zNalogo<T>(f: (p: Awaited<ReturnType<typeof odpriProjekt>>, podatki: string, oznaka: string) => Promise<T>): Promise<T> {
  const podatki = await mkdtemp(path.join(tmpdir(), "lina-pp-pod-"));
  const delo = await mkdtemp(path.join(tmpdir(), "lina-pp-delo-"));
  // zunaj delovne mape, v domu: peskovnik tja ne sme pisati
  const oznaka = path.join(homedir(), `lina-pp-oznaka-${path.basename(delo)}`);
  process.env.LINA_PP_SKRIVNOST = "ne-sme-do-preizkusa";
  try {
    await writeFile(path.join(delo, "a.test.js"), `const { test } = require("node:test");\nconst assert = require("node:assert");\n` +
      `test("okolje je cisto", () => { try { require("node:fs").writeFileSync(${JSON.stringify(oznaka)}, "x"); } catch {} assert.equal(process.env.LINA_PP_SKRIVNOST, undefined); });\n`);
    return await f(await odpriProjekt(podatki, "Popravi napako", { delovnaMapa: delo, potrdiTakoj: true }), podatki, oznaka);
  } finally {
    delete process.env.LINA_PP_SKRIVNOST;
    await rm(podatki, { recursive: true, force: true });
    await rm(delo, { recursive: true, force: true });
    await rm(oznaka, { force: true });
  }
}

describe("Projekt: preizkusi meril samo v peskovniku", { skip: process.platform !== "linux" && "bwrap je samo na Linuxu" }, () => {
  it("preizkus ne vidi okolja streznika in ne pise v dom", async () => {
    await zNalogo(async (p, podatki, oznaka) => {
      const d = await preveriMerilo(p, tap, "k1", podatki);
      assert.equal(d.uspeh, true, d.izpis);
      assert.equal(existsSync(oznaka), false, "preizkus je pisal v dom");
    });
  });
  it("brez peskovnika se preizkus ne pozene in ni dokaza", async () => {
    await zNalogo(async (p, podatki, oznaka) => {
      const d = await preveriMerilo(p, tap, "k1", podatki, { platforma: "win32" });
      assert.equal(d.uspeh, false);
      assert.match(d.izpis, /peskovnik/i);
      assert.equal(existsSync(oznaka), false);
    });
  });
});

describe("Projekt: ime datoteke ni zahteva po preizkusih", () => {
  const vrste = (cilj: string) => izpeljiIzCilja(cilj).map((m) => m.vrsta);
  it("»preizkus.txt« in »test.md« ne dodata merila preizkus", () => {
    assert.deepEqual(vrste("ustvari datoteko preizkus.txt s tremi vrsticami"), ["datoteka"]);
    assert.deepEqual(vrste("write notes into test.md"), ["datoteka"]);
  });
  it("izrecna zahteva po preizkusih ostane", () => {
    assert.ok(vrste("popravi app.ts, da preizkusi uspejo").includes("preizkus"));
  });
});
