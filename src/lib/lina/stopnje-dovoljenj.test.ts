import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { stopnjeDovoljenj } from "./stopnje-dovoljenj.ts";

describe("kartica nalog: tri stopnje dovoljenj", () => {
  it("brez Turba omejeno izvajanje caka potrditev; s Turbom je samodejno; tretja stopnja vedno potrditev", () => {
    assert.deepEqual(stopnjeDovoljenj({ turbo: false }).map((s) => s.stanje), ["samodejno", "potrditev", "potrditev"]);
    assert.deepEqual(stopnjeDovoljenj({ turbo: true }).map((s) => s.stanje), ["samodejno", "turbo", "potrditev"]);
  });

  it("tretja stopnja nasteje samo dejanja, ki jih Turbo res ne preskoci (TURBO_ZAVORA)", () => {
    const o = readFileSync(path.resolve("src/lib/lina/orkestrator.server.ts"), "utf8");
    for (const orodje of ["potisni_vejo", "poslji_slack", "odstrani_delovno_kopijo"]) assert.ok(o.includes(`"${orodje}"`), orodje);
    const b = readFileSync(path.resolve("src/components/lina2/besedila.ts"), "utf8");
    assert.doesNotMatch(b, /dovPotrditev: "[^"]*(?:plačila|payments)/);
  });

  it("kartica prikaze stopnje in besedila obstajajo v obeh jezikih", () => {
    const kartica = readFileSync(path.resolve("src/components/lina2/orkestrator-kartica.tsx"), "utf8");
    assert.match(kartica, /stopnjeDovoljenj\(\{ turbo: st\.turbo \}\)/);
    const b = readFileSync(path.resolve("src/components/lina2/besedila.ts"), "utf8");
    for (const k of ["dovNaslov", "dovSamodejno", "dovOmejeno", "dovPotrditev", "dovStanjeSamodejno", "dovStanjeTurbo", "dovStanjePotrditev"]) {
      assert.equal((b.match(new RegExp(`\\b${k}:`, "g")) ?? []).length, 2, k);
    }
  });
});
