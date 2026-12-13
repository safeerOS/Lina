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

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
describe("S7: delez je povezan s stanjem izbire in prikazom", () => {
  const mapa = dirname(fileURLToPath(import.meta.url));
  it("stanjeIzbire vrne delezLokalnih, nastavitev ga prikaze", () => {
    assert.match(readFileSync(join(mapa, "izbira-mozganov.server.ts"), "utf8"), /delezLokalnih: delezLokalnih\(/);
    assert.match(readFileSync(join(mapa, "../../components/lina2/izbira-mozganov.tsx"), "utf8"), /data-delez-lokalnih/);
  });
});
