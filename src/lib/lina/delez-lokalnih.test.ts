import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { delezLokalnih, vrstaMozganov } from "./delez-lokalnih.ts";

describe("S7: lokalno/svetovalec in delez", () => {
  it("custom je lokalno, vsi ostali ponudniki svetovalec", () => {
    assert.equal(vrstaMozganov("custom"), "lokalno");
    for (const p of ["gemini", "claude", "openrouter", "omniroute", undefined]) assert.equal(vrstaMozganov(p), "svetovalec");
  });
  it("delez steje samo odgovore Line z oznako mozganov", () => {
    const d = delezLokalnih([
      { vloga: "lastnik" },
      { vloga: "lina", mozgani: { ponudnik: "custom" } },
      { vloga: "lina", mozgani: { ponudnik: "gemini" } },
      { vloga: "lina" },
      { vloga: "lina", mozgani: { ponudnik: "custom" } },
      { vloga: "lina", mozgani: { ponudnik: "custom" } },
    ]);
    assert.deepEqual(d, { lokalno: 3, skupaj: 4, delez: 0.75 });
    assert.equal(delezLokalnih([]).delez, null);
  });
});
