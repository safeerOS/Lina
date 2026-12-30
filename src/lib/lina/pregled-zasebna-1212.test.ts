/** Neodvisni pregled zasebne veje 12. 12. 2026: 2.3 - skrivnost v vprasanju ne gre k svetovalcu niti prek klic(). Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { jeNaslovVodila, klic, type Zagon } from "./svetovalec.server.ts";

describe("pregled zasebne veje 2.3", () => {
  it("klic() zakrije zeton v vprasanju (tajnica in vodja gresta mimo vprasajSvetovalca)", async () => {
    const bin = mkdtempSync(path.join(os.tmpdir(), "bin-"));
    writeFileSync(path.join(bin, "claude"), "", { mode: 0o755 });
    const stara = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${stara}`;
    const videno: string[] = [];
    let okolje: NodeJS.ProcessEnv = {};
    const zagon: Zagon = async (ukaz, args, _c, e, m) => { okolje = e; videno.push(`${ukaz} ${args.join(" ")} ${m?.vhod ?? ""}`); return "ok"; };
    const zaslon = { DISPLAY: process.env.DISPLAY, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, XAUTHORITY: process.env.XAUTHORITY };
    process.env.DISPLAY = ":0"; process.env.WAYLAND_DISPLAY = "wayland-0"; process.env.XAUTHORITY = "/tmp/x";
    try {
    await klic("claude", "Uporabi kljuc ghp_abcdefghijklmnopqrstuvwxyz0123456789 za klic", zagon);
    } finally {
      process.env.PATH = stara;
      for (const [k, v] of Object.entries(zaslon)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    for (const k of ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY"]) assert.equal(okolje[k], undefined, `claude brez ${k}`);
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
    // nadomestek brain (brez naslova) ne gre v izluscenje: pravi model ali vodja svetovalec (19. 12. 2026)
    assert.match(b("./asistent-pogovor.server.ts"), /\(izbran \|\| vodja\) && jeKoledarskaNamera/);
    assert.match(b("./asistent-pogovor.server.ts"), /callProvider\(\{ \.\.\.izbran, text: zaUkaz, system: navodiloIzluscenja/);
    assert.match(b("./live/telefon-lokalni.ts"), /prekinitev med pripravo pozdrava/);
    // stikali proti branju datotek iz besedila morata ostati (pregled: noben test ju ni preverjal)
    assert.match(b("./svetovalec.server.ts"), /CLAUDE_CODE_DISABLE_FILE_MENTIONS = "1"/);
    assert.match(b("./svetovalec.server.ts"), /CLAUDE_CODE_DISABLE_ATTACHMENTS = "1"/);
  });
});

describe("neodvisni pregled peskovnika 12. 12.: beli seznam zapisljivih poti, filtriran D-Bus, brez zaslona", () => {
  const imaOrodja = process.platform === "linux" && existsSync("/usr/bin/bwrap");
  const imaDbus = imaOrodja && existsSync("/usr/bin/xdg-dbus-proxy") && jeNaslovVodila(process.env.DBUS_SESSION_BUS_ADDRESS);

  async function zazeni(kdo: "agy" | "grok", priprava: (dom: string) => void) {
    const dom = mkdtempSync(path.join(os.tmpdir(), "dom-"));
    const bin = mkdtempSync(path.join(os.tmpdir(), "bing-"));
    writeFileSync(path.join(bin, kdo), "", { mode: 0o755 });
    priprava(dom);
    const stari = { PATH: process.env.PATH, HOME: process.env.HOME, DISPLAY: process.env.DISPLAY, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, XAUTHORITY: process.env.XAUTHORITY };
    process.env.PATH = `${bin}${path.delimiter}${stari.PATH}`;
    process.env.HOME = dom;
    process.env.DISPLAY = ":0"; process.env.WAYLAND_DISPLAY = "wayland-0"; process.env.XAUTHORITY = "/tmp/x";
    let args: string[] = [];
    let env: NodeJS.ProcessEnv = {};
    try {
      await klic(kdo, "Kako?", async (_u, a, _c, e) => { args = a; env = e; return '{"event":"result","result":{"status":"SUCCESS","response":"ok"}}'; });
    } finally {
      process.env.PATH = stari.PATH; process.env.HOME = stari.HOME;
      for (const k of ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY"] as const) { if (stari[k] === undefined) delete process.env[k]; else process.env[k] = stari[k]; }
      rmSync(bin, { recursive: true, force: true });
    }
    const rw = (p: string) => args.some((a, j) => a === p && (args[j - 1] === "--bind" || args[j - 1] === "--bind-try"));
    const tmp = (p: string) => args.includes("--tmpfs") && args.some((a, j) => a === p && args[j - 1] === "--tmpfs");
    const ro = (p: string) => args.some((a, j) => a === p && args[j - 1] === "--ro-bind-try");
    return { dom, args, env, rw, ro, tmp, pocisti: () => rmSync(dom, { recursive: true, force: true }) };
  }

  it("grok: samo znano stanje je zapisljivo, neznani in konfiguracijski vnosi ne", { skip: !imaOrodja }, async () => {
    const r = await zazeni("grok", (dom) => {
      const g = path.join(dom, ".grok");
      for (const m of ["sessions", "worktrees", "hooks", "novi-kavelj"]) mkdirSync(path.join(g, m), { recursive: true });
      for (const d of ["auth.json", "config.toml", "mcp.json"]) writeFileSync(path.join(g, d), "");
    });
    const g = (...x: string[]) => path.join(r.dom, ".grok", ...x);
    assert.ok(r.ro(g()), "koren samo za branje");
    assert.ok(r.ro(g()) && !r.rw(g("auth.json")), "auth.json samo za branje");
    assert.ok(r.tmp(g("sessions")) && r.tmp(g("worktrees")), "sessions in worktrees sta zacasni mapi, ne gostiteljevi");
    for (const ne of [g(), g("sessions"), g("worktrees"), g("auth.json"), g("hooks"), g("novi-kavelj"), g("config.toml"), g("mcp.json")]) assert.ok(!r.rw(ne), `ne zapisljivo: ${ne}`);
    assert.ok(r.args.includes("--unshare-ipc") && r.args.includes("--unshare-uts"));
    for (const k of ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS"]) assert.equal(r.env[k], undefined, k);
    r.pocisti();
  });

  it("agy: prek posrednika, brez zaslona, simbolna povezava mcp_config.json ni zapisljiva", { skip: !imaDbus }, async () => {
    const pred = new Set(readdirSync(os.tmpdir()).filter((x) => x.startsWith("lina-dbus-")));
    const r = await zazeni("agy", (dom) => {
      const c = path.join(dom, ".gemini", "antigravity-cli");
      const a = path.join(dom, ".gemini", "antigravity");
      for (const m of [path.join(c, "conversations"), path.join(c, "skills"), path.join(c, "novo-orodje"), path.join(a, "brain")]) mkdirSync(m, { recursive: true });
      for (const d of [path.join(c, "installation_id"), path.join(c, "settings.json"), path.join(c, "nova.json")]) writeFileSync(d, "");
      symlinkSync(path.join(dom, ".gemini", "config", "mcp_config.json"), path.join(a, "mcp_config.json"));
    });
    const c = (...x: string[]) => path.join(r.dom, ".gemini", "antigravity-cli", ...x);
    const a = (...x: string[]) => path.join(r.dom, ".gemini", "antigravity", ...x);
    for (const ok of [c("conversations"), a("brain")]) assert.ok(r.tmp(ok), `zacasna mapa: ${ok}`);
    assert.ok(r.ro(c()) && r.ro(a()), "korena samo za branje");
    for (const ne of [c(), a(), c("conversations"), a("brain"), c("installation_id"), c("skills"), c("novo-orodje"), c("settings.json"), c("nova.json"), a("mcp_config.json")]) assert.ok(!r.rw(ne), `ne zapisljivo: ${ne}`);
    const bus = `/run/user/${process.getuid?.()}/bus`;
    const i = r.args.lastIndexOf(bus);
    assert.ok(i >= 2 && r.args[i - 2] === "--bind" && r.args[i - 1] !== bus, "vodilo prek posrednika");
    assert.ok(!r.args.some((x, j) => x === bus && r.args[j - 1] === bus), "brez surovega vodila");
    assert.equal(r.env.DBUS_SESSION_BUS_ADDRESS, `unix:path=${bus}`);
    for (const k of ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY"]) assert.equal(r.env[k], undefined, k);
    const po = readdirSync(os.tmpdir()).filter((x) => x.startsWith("lina-dbus-") && !pred.has(x));
    assert.deepEqual(po, [], "posrednik in mapa sta pospravljena");
    r.pocisti();
  });

  it("abstraktni ali manjkajoc naslov vodila: agy se ne zazene (zaprto)", () => {
    assert.equal(jeNaslovVodila("unix:abstract=/tmp/dbus-x"), false);
    assert.equal(jeNaslovVodila("unix:path=/run/user/1000/bus,guid=zz;x"), false);
    assert.equal(jeNaslovVodila("unix:path=/run/user/1000/bus x"), false);
    assert.equal(jeNaslovVodila("unix:path=/run/user/1000/bus,guid=ab12"), true);
    assert.equal(jeNaslovVodila(undefined), false);
    assert.equal(jeNaslovVodila("unix:path=/run/user/1000/bus"), true);
  });
});
