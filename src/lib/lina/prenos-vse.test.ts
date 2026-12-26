/**
 * Pregled racunalnika A1 (9. 12. 2026): selitev mape podatkov mora prenesti VSE stanje (naloge, telefone, asistenta, pravila,
 * podmape), ne samo devet imenovanih datotek; sicer je po preklopu videti, kot da je vse izginilo. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, symlinkSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { zakleni } from "../../../scripts/zagon-lina.mjs";
import { moveDataDir } from "./storage.server.ts";
import { dodajVirNaloge, viriNaloge } from "./viri-naloge.server.ts";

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

describe("selitev mape: zaklep registra virov ostane v stari mapi", () => {
  it("selitev med vpisom vira: v novi mapi je register prost, zapisi so preneseni", async () => {
    const koren = mkdtempSync(path.join(KOREN, "p-zaklep-"));
    const [from, target, configDir] = ["stara", "nova", "nastavitve"].map((m) => path.join(koren, m));
    for (const d of [from, configDir]) mkdirSync(d);
    const n = "o-0123456789abcdef";
    assert.equal(await dodajVirNaloge(from, n, "https://a.example/", "a"), "V1");
    // zaklep drzi ta (zivi) proces: njegova kopija bi register v novi mapi zaprla do ponovnega zagona
    const zaklep = zakleni(path.join(from, "viri-nalog.zaklep"));
    const izid = await moveDataDir(target, { from, configDir, platform: "linux" });
    zaklep.sprosti();
    assert.equal(izid.ok, true, izid.razlog);
    assert.equal(await dodajVirNaloge(target, n, "https://b.example/", "b"), "V2");
    assert.deepEqual((await viriNaloge(target, n)).map((v) => v.naslov), ["https://a.example/", "https://b.example/"]);
  });
});

describe("selitev mape: zapisi med kopiranjem se ne izgubijo (N1)", () => {
  it("datoteka, nastala med kopiranjem, pride v novo mapo", async () => {
    const koren = mkdtempSync(path.join(KOREN, "p-tekma-"));
    const from = path.join(koren, "stara");
    const target = path.join(koren, "nova");
    const configDir = path.join(koren, "nastavitve");
    mkdirSync(from, { recursive: true });
    mkdirSync(configDir, { recursive: true });
    // Velika datoteka razsiri okno kopiranja; nova datoteka nastane med njim.
    writeFileSync(path.join(from, "aaa-velika.bin"), Buffer.alloc(16 * 1024 * 1024));
    writeFileSync(path.join(from, "asistent.json"), "[]", { mode: 0o600 });
    const selitev = moveDataDir(target, { from, configDir, platform: "linux" });
    await new Promise((r) => setTimeout(r, 2));
    writeFileSync(path.join(from, "zzz-nova.json"), '{"novo":true}', { mode: 0o600 });
    const izid = await selitev;
    assert.equal(izid.ok, true, izid.razlog);
    assert.equal(readFileSync(path.join(target, "zzz-nova.json"), "utf8"), '{"novo":true}');
    assert.equal(readFileSync(path.join(target, "asistent.json"), "utf8"), "[]");
  });

  it("prejsnja mapa Line: njeni stari kljuci se umaknejo in ne veljajo vec", async () => {
    const koren = mkdtempSync(path.join(KOREN, "p-neprazna-"));
    const from = path.join(koren, "stara");
    const target = path.join(koren, "nova");
    const configDir = path.join(koren, "nastavitve");
    for (const d of [from, configDir, target]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(from, "asistent.json"), "[]", { mode: 0o600 });
    writeFileSync(path.join(target, "kljuci.json"), '{"star":true}', { mode: 0o600 });
    const izid = await moveDataDir(target, { from, configDir, platform: "linux" });
    assert.equal(izid.ok, true, izid.razlog);
    assert.equal(existsSync(path.join(target, "kljuci.json")), false);
    const stara = readdirSync(target).find((x) => x.startsWith("prejsnje-"))!;
    assert.equal(readFileSync(path.join(target, stara, "kljuci.json"), "utf8"), '{"star":true}');
  });
});
