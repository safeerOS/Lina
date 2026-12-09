/**
 * Pregled racunalnika A1 (9. 12. 2026): selitev mape podatkov mora prenesti VSE stanje (naloge, telefone, asistenta, pravila,
 * podmape), ne samo devet imenovanih datotek; sicer je po preklopu videti, kot da je vse izginilo. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { moveDataDir } from "./storage.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-prenos-vse-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

describe("selitev mape podatkov prenese vse stanje", () => {
  it("poljubne datoteke in podmape pridejo v novo mapo z isto vsebino; zacasne datoteke in povezave ne", async () => {
    const koren = mkdtempSync(path.join(KOREN, "p-"));
    const from = path.join(koren, "stara");
    const target = path.join(koren, "nova");
    const configDir = path.join(koren, "nastavitve");
    for (const d of [from, configDir, path.join(from, "asistent-naloge-telefona"), path.join(from, "orkestrator", "naloge")]) mkdirSync(d, { recursive: true });
    const vsebine: Record<string, string> = {
      "line.json": '{"odprto":true}\n',
      "asistent.json": '{"spomin":1}\n',
      "pravila.json": '{"p":[]}\n',
      "asistent-naloge-telefona/a.jsonl": '{"x":1}\n',
      "orkestrator/naloge/o-1.json": '{"id":"o-1"}\n',
    };
    for (const [ime, v] of Object.entries(vsebine)) writeFileSync(path.join(from, ime), v, { mode: 0o600 });
    writeFileSync(path.join(from, "stanje.json.tmp"), "napol zapisano");
    symlinkSync("/etc/hostname", path.join(from, "povezava"));
    const izid = await moveDataDir(target, { from, configDir, platform: "linux" });
    assert.equal(izid.ok, true, izid.razlog);
    for (const [ime, v] of Object.entries(vsebine)) assert.equal(readFileSync(path.join(target, ime), "utf8"), v, ime);
    assert.equal(statSync(path.join(target, "asistent.json")).mode & 0o777, 0o600);
    assert.equal(existsSync(path.join(target, "stanje.json.tmp")), false, "zacasna datoteka ostane");
    assert.equal(existsSync(path.join(target, "povezava")), false, "povezava se ne kopira");
    assert.equal(existsSync(path.join(from, "asistent.json")), true, "stara mapa ostane cela");
  });
});
