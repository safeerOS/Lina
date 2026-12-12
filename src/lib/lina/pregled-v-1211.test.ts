/** Pregled 11. 12. 2026 (po lastnikovem »da«): V-1, V-2, V-12, V-13 v datotekah z odtisom. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { potiIzArgumentov, presodiSPotmi, razresiPoti } from "./vrata-dejanj.server.ts";
import { zaznajVbrizg } from "./vbrizg.ts";

describe("pregled V (V-1, V-2, V-12)", () => {
  it("V-1: pot v neobstojeci podmapi pod povezavo se razresi prek obstojecega prednika", async () => {
    const t = realpathSync(mkdtempSync(path.join(os.tmpdir(), "v1-")));
    const cilj = path.join(t, "cilj");
    mkdirSync(cilj);
    symlinkSync(cilj, path.join(t, "pov"));
    const [r] = await razresiPoti([path.join(t, "pov", "ne", "obstaja", "x.txt")]);
    assert.equal(r, path.join(cilj, "ne", "obstaja", "x.txt"));
  });
  it("V-1: povezava/.. se razresi z jedrom, ne besedilno; veliko neobstojecih členov ne izgine", async () => {
    const t = realpathSync(mkdtempSync(path.join(os.tmpdir(), "v1b-")));
    mkdirSync(path.join(t, "cilj", "sub"), { recursive: true });
    symlinkSync(path.join(t, "cilj", "sub"), path.join(t, "pov"));
    const [r] = await razresiPoti([`${t}/pov/../novo.txt`]);
    assert.equal(r, path.join(t, "cilj", "novo.txt"));
    const [d] = await razresiPoti([path.join(t, "pov", ...Array.from({ length: 100 }, (_, i) => `n${i}`))]);
    assert.ok(d?.startsWith(path.join(t, "cilj", "sub")));
  });
  it("V-2 skozi vrata: predolg argument in 70 argumentov dasta vprasaj (prevec-poti)", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "v2-"));
    for (const ukaz of [["ls", "x".repeat(5000)], ["ls", ...Array.from({ length: 70 }, () => "a")]]) {
      const p = await presodiSPotmi(root, "ls", "", { pisePoti: potiIzArgumentov({ ukaz }, true) });
      assert.equal(p.odlocitev, "vprasaj");
      assert.ok(p.razlogi.includes("prevec-poti"));
    }
  });
  it("V-2: predolg argument ali preveliko argumentov izzove vprasanje, oblika ime=/pot se razbije", () => {
    assert.ok(potiIzArgumentov({ ukaz: ["dd", "x".repeat(5000)] }, true).length > 160);
    assert.ok(potiIzArgumentov({ ukaz: ["ls", ...Array.from({ length: 70 }, () => "a")] }, true).length > 160);
    assert.ok(potiIzArgumentov({ ukaz: ["dd", "of=/etc/pot"] }, true).includes("/etc/pot"));
    assert.ok(potiIzArgumentov({ ukaz: ["ls", "a".repeat(1500)] }, true).includes("a".repeat(1500)));
  });
  it("V-12: nevidni znak sredi oznake ne obide vzorcev", () => {
    assert.ok(zaznajVbrizg("<system>").vzorci.length > 0, "osnova mora sprozit zaznavo");
    assert.ok(zaznajVbrizg("<sys\u00ADtem>").vzorci.length > 0);
    assert.ok(zaznajVbrizg("[IN\u200BST]").vzorci.length > 0);
  });
});

describe("pregled V-13: skripte varoval v namescenem paketu", () => {
  it("izvor vrata-dejanj pregleda tudi mapo virov namestitve", async () => {
    const { readFileSync } = await import("node:fs");
    const s = readFileSync(new URL("./vrata-dejanj.server.ts", import.meta.url), "utf8");
    assert.match(s, /datotekaPaketa\("lina-kernel\.py"/);
    assert.match(s, /\/opt\/Lina\/resources\/lina/);
  });
});
