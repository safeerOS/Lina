/**
 * Naloga 88: napake kode, ki jih je pokazal nabor na PRAVEM Windows (testni PC, 29. 11. 2026). Vsak preizkus s simulirano platformo na
 * kodi pred popravkom pade (funkcija dobi platformo kot parameter); preizkus »na pravem Windows« tece samo tam (drugod preskocen z
 * razlogom v imenu).
 */
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import net from "node:net";
import { IzvajalecClaudeCode } from "./asistent.server.ts";
import { najdiNaPoti } from "./claude-naloge.server.ts";
import { jeWindows } from "./platforma.server.ts";

describe("naloga 88: iskanje programa na poti (najdiNaPoti) na Windows", () => {
  it("simulirani Windows: najde git.exe (ne golega imena), PATH loci podpicje; Linux nespremenjen", () => {
    const a = mkdtempSync(path.join(tmpdir(), "lina-n88-pot-a-"));
    const b = mkdtempSync(path.join(tmpdir(), "lina-n88-pot-b-"));
    for (const [mapa, ime] of [[a, "git"], [b, "git.exe"], [a, "orodje"]] as const) {
      writeFileSync(path.join(mapa, ime), "");
      chmodSync(path.join(mapa, ime), 0o755);
    }
    const najdi = najdiNaPoti as (ime: string, okolje?: NodeJS.ProcessEnv, platforma?: NodeJS.Platform) => string | null;
    // npm na Windows poleg git.exe pusti tudi lupinsko skripto brez koncnice - te Windows ne zazene
    assert.equal(najdi("git", { PATH: `${a};${b}` }, "win32"), path.join(b, "git.exe"));
    assert.equal(najdi("orodje", { PATH: a }, "win32"), null);
    // okolje na Windows ima pogosto samo kljuc »Path«
    assert.equal(najdi("git", { Path: b }, "win32"), path.join(b, "git.exe"));
    // preverba za Linux deli PATH z dvopicjem - mape z »C:« (pravi Windows) bi jo razbile
    if (!jeWindows()) assert.equal(najdi("orodje", { PATH: `${b}:${a}`, HOME: b }, "linux"), path.join(a, "orodje"));
  });

  it("na pravem Windows najde git (Git for Windows: git.exe) (samo na pravem Windows)", { skip: !jeWindows() && "samo na pravem Windows" }, (t) => {
    const pot = najdiNaPoti("git");
    if (pot === null && !process.env.PATH?.toLowerCase().includes("git")) return t.skip("git ni namescen na tem Windows");
    assert.match(pot ?? "", /git\.exe$/i);
  });
});

describe("naloga 88: strežnik za telefon na Windows brez pripravljenega kanala Claude Code", () => {
  // Pravi Windows (naloga-21, -24b, -26r, -15): potVticnice brez imena cevi je ob ZAGONU strežnika vrgla izjemo -> strežnik se ni zagnal.
  it("pot kanala se izracuna sele ob povezavi; brez zetona se ne izracuna (in nic ne vrze)", async () => {
    let klicev = 0;
    let zeton: string | null = null;
    const videno: unknown[] = [];
    const izv = new IzvajalecClaudeCode({
      pot: async () => { klicev++; return "pot-iz-nastavitve"; },
      zeton: async () => zeton,
      ozjiKrog: () => new Set(),
      povezi: (p) => { videno.push(p); const s = new net.Socket(); setImmediate(() => s.destroy(new Error("ni kanala"))); return s; },
    });
    try {
      assert.equal(await izv.razpolozljiv(), false);
      assert.equal(klicev, 0, "brez zetona se pot ne izracuna");
      zeton = "z".repeat(43);
      assert.equal(await izv.razpolozljiv(), false);
      assert.deepEqual(videno, ["pot-iz-nastavitve"]);
    } finally {
      izv.zapri();
    }
  });
});

describe("naloga 88: dovoljene mape agentov na Windows ne smejo biti sistemske", () => {
  it("simulirani Windows: C:\\Windows, Program Files, ProgramData in koren diska zavrnjeni; projekt na D: dovoljen; Linux nespremenjen", async () => {
    const m = (await import("./claude-naloge.server.ts")) as Record<string, unknown>;
    assert.equal(typeof m.razlogMape, "function", "razlogMape manjka");
    const r = m.razlogMape as (p: string, dom: string, podatki: string, platforma?: NodeJS.Platform) => string | null;
    const dom = "C:\\Users\\Ana";
    const podatki = "C:\\Users\\Ana\\AppData\\Local\\Lina";
    for (const p of ["C:\\Windows", "C:\\Windows\\System32", "C:\\Program Files\\Git", "C:\\Program Files (x86)\\X", "C:\\ProgramData\\Y", "D:\\"]) {
      assert.equal(r(p, dom, podatki, "win32"), "mapa", `${p} sprejeta kot dovoljena mapa`);
    }
    assert.equal(r("D:\\projekti\\lina", dom, podatki, "win32"), null);
    assert.equal(r("/home/ana/projekt", "/home/ana", "/home/ana/.local/share/lina", "linux"), null);
    assert.equal(r("/usr/bin", "/home/ana", "/home/ana/.local/share/lina", "linux"), "mapa");
  });
});
