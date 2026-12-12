/** Neodvisni pregled zasebne veje 12. 12. 2026: 2.3 - skrivnost v vprasanju ne gre k svetovalcu niti prek klic(). Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { klic, type Zagon } from "./svetovalec.server.ts";

describe("pregled zasebne veje 2.3", () => {
  it("klic() zakrije zeton v vprasanju (tajnica in vodja gresta mimo vprasajSvetovalca)", async () => {
    const bin = mkdtempSync(path.join(os.tmpdir(), "bin-"));
    writeFileSync(path.join(bin, "claude"), "", { mode: 0o755 });
    const stara = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${stara}`;
    const videno: string[] = [];
    const zagon: Zagon = async (ukaz, args, _c, _e, m) => { videno.push(`${ukaz} ${args.join(" ")} ${m?.vhod ?? ""}`); return "ok"; };
    try {
    await klic("claude", "Uporabi kljuc ghp_abcdefghijklmnopqrstuvwxyz0123456789 za klic", zagon);
    } finally { process.env.PATH = stara; }
    assert.ok(videno.length > 0);
    assert.ok(videno.every((v) => !v.includes("ghp_abcdefghijklmnopqrstuvwxyz0123456789")), videno.join("|"));
  });
});

describe("pregled zasebne veje 2.7, 2.8 (izvor)", () => {
  it("2.7: obvestilo orodja zakrije vprasanje; 2.8: napaka lokalnega modela ostane lokalno", async () => {
    const { readFileSync } = await import("node:fs");
    const o = readFileSync(new URL("./svetovalec-orodje.server.ts", import.meta.url), "utf8");
    assert.match(o, /obvesti\?\.\(`Vprašam svetovalca: \$\{zakrijZaPosiljanje\(vprasanje\)/);
    const v = readFileSync(new URL("./svetovalec-vodja.server.ts", import.meta.url), "utf8");
    assert.match(v, /lokalniNamesceni\(root\)\.catch\(\(\) => true\)/);
  });
});

describe("pregled zasebne veje 2.4-2.10 (izvor)", () => {
  it("popravki so v kodi", async () => {
    const { readFileSync } = await import("node:fs");
    const b = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
    assert.match(b("./glas-lokalni.server.ts"), /OKOLJE_GLASU/);
    assert.match(b("./glas-lokalni.server.ts"), /d\.kill\("SIGKILL"\)/);
    assert.match(b("./svetovalec.server.ts"), /setEncoding\("utf8"\)/);
    assert.match(b("./svetovalec.server.ts"), /"--chdir", cwd, "--", prava/);
    assert.match(b("./asistent-pogovor.server.ts"), /izbran && jeKoledarskaNamera/);
    assert.match(b("./live/telefon-lokalni.ts"), /prekinitev med pripravo pozdrava/);
    // stikali proti branju datotek iz besedila morata ostati (pregled: noben test ju ni preverjal)
    assert.match(b("./svetovalec.server.ts"), /CLAUDE_CODE_DISABLE_FILE_MENTIONS = "1"/);
    assert.match(b("./svetovalec.server.ts"), /CLAUDE_CODE_DISABLE_ATTACHMENTS = "1"/);
  });
});

describe("pregled zasebne veje 2.2: grok v peskovniku ima kavlje in vticnike samo za branje", () => {
  it("bwrap argumenti", { skip: process.platform !== "linux" }, async () => {
    const { existsSync } = await import("node:fs");
    if (!existsSync("/usr/bin/bwrap")) return; // brez sistemskega bwrap grok ni na voljo
    const bin = mkdtempSync(path.join(os.tmpdir(), "bing-"));
    writeFileSync(path.join(bin, "grok"), "", { mode: 0o755 });
    const stara = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${stara}`;
    let args: string[] = [];
    try {
      await klic("grok", "Kako?", async (_u, a) => { args = a; return "ok"; });
    } finally { process.env.PATH = stara; }
    const dom = os.homedir();
    for (const z of ["hooks", "installed-plugins", "config.toml"]) {
      const i = args.findIndex((a, j) => a === path.join(dom, ".grok", z) && args[j - 1] === "--ro-bind-try");
      assert.ok(i > args.indexOf(path.join(dom, ".grok")), z);
    }
  });
});

describe("pregled zasebne veje 2.1: agy dobi filtriran D-Bus in konfiguracijo samo za branje", () => {
  it("bwrap argumenti", { skip: process.platform !== "linux" }, async () => {
    const { existsSync } = await import("node:fs");
    if (!existsSync("/usr/bin/bwrap") || !existsSync("/usr/bin/xdg-dbus-proxy") || !process.env.DBUS_SESSION_BUS_ADDRESS) return;
    const bin = mkdtempSync(path.join(os.tmpdir(), "bing-"));
    writeFileSync(path.join(bin, "agy"), "", { mode: 0o755 });
    const stara = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${stara}`;
    let args: string[] = [];
    try {
      await klic("agy", "Kako?", async (_u, a) => { args = a; return '{"event":"result","result":{"status":"SUCCESS","response":"ok"}}'; });
    } finally { process.env.PATH = stara; }
    const dom = os.homedir();
    const bus = `/run/user/${process.getuid?.()}/bus`;
    const i = args.lastIndexOf(bus);
    // vir vezave je vticnica posrednika, ne surovo vodilo seje; surova vezava vodila ne obstaja
    assert.ok(i >= 2 && args[i - 2] === "--bind" && args[i - 1] !== bus, "vodilo prek posrednika");
    assert.ok(!args.some((a, j) => a === bus && args[j - 1] === bus), "brez surovega vodila");
    for (const z of ["settings.json", "skills", "bin"]) {
      assert.ok(args.some((a, j) => a === path.join(dom, ".gemini", "antigravity-cli", z) && args[j - 1] === "--ro-bind-try"), z);
    }
  });
});
