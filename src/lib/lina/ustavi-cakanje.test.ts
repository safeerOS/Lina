import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Ustavljeno, zUstavitvijo } from "./ustavi-cakanje.ts";

describe("F2: Ustavi cakanje", () => {
  it("vrne rezultat, ce ni ustavljeno", async () => {
    const c = new AbortController();
    assert.equal(await zUstavitvijo(Promise.resolve(7), c.signal), 7);
  });

  it("ob Ustavi zavrne takoj, ne da bi cakal na pocasno delo; delo ostane obdelovalno", async () => {
    const c = new AbortController();
    let koncaj!: (v: string) => void;
    const delo = new Promise<string>((r) => { koncaj = r; });
    const t0 = Date.now();
    const p = zUstavitvijo(delo, c.signal);
    setTimeout(() => c.abort(), 20);
    await assert.rejects(p, (e) => e instanceof Ustavljeno);
    assert.ok(Date.now() - t0 < 500);
    koncaj("pozni odgovor");
    assert.equal(await delo, "pozni odgovor");
  });

  it("ze ustavljen signal zavrne takoj; napaka dela se ne izgubi", async () => {
    const c = new AbortController();
    c.abort();
    await assert.rejects(zUstavitvijo(Promise.reject(new Error("x")), c.signal), (e) => e instanceof Ustavljeno);
    const c2 = new AbortController();
    await assert.rejects(zUstavitvijo(Promise.reject(new Error("omrezje")), c2.signal), /omrezje/);
  });
});
