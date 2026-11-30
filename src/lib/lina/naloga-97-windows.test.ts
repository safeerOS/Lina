/**
 * NALOGA-97 (preostali padci na pravem Windows): stanje kopije razvojnega toka, ko je node_modules prava prezrta mapa (na Windows je
 * povezava odvisnosti spoj NTFS, ki ga git vidi kot mapo). Prej je »git add -A -- . :(exclude)node_modules« vrnil kodo 1 (»paths are
 * ignored«) in stanje kopije je padlo. Pravi git na zacasnem repozitoriju; tece na Linuxu in na Windows.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import * as rt from "./razvojni-tok.server.ts";
import { jePrehodnaNapakaZamenjave, jeZasedenoUstvarjanje, praznaNaprava } from "./platforma.server.ts";
import { readJsonFile, writeJson, zamenjajDatoteko } from "./store.server.ts";
import { readFile } from "node:fs/promises";
import { razvrstiDejanje } from "./vprasanja-agentov.ts";
import { programIzUkaza } from "./kanal-claude.ts";

// okolje kot Linin git (brez sistemske in globalne nastavitve): Git for Windows ima v sistemski core.autocrlf=true, kar bi checkout
// preizkusa naredilo drugacen od branja Line (vse datoteke » M«) - to ni pogoj, ki ga ta preizkus meri
const g = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=P", "-c", "user.email=p@example.invalid", "-c", "commit.gpgsign=false", ...a], {
    cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: praznaNaprava() },
  }).trim();

describe("NALOGA-97: node_modules kot prezrta mapa v kopiji", () => {
  it("stanjeKopije: prezrta mapa node_modules ne ustavi izracuna drevesa; sprememba je vidna, node_modules ne", async () => {
    const baza = await realpath(mkdtempSync(path.join(tmpdir(), "lina-n97-nm-")));
    const izvor = path.join(baza, "projekt");
    mkdirSync(izvor);
    g(izvor, "init", "-q", "-b", "main");
    writeFileSync(path.join(izvor, ".gitignore"), "node_modules/\n");
    writeFileSync(path.join(izvor, "a.ts"), "export const a = 1;\n");
    g(izvor, "add", "-A");
    g(izvor, "commit", "-q", "-m", "zacetek");
    const kopija = path.join(baza, "projekt-delo-1");
    g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
    mkdirSync(path.join(kopija, "node_modules", "knjiznica"), { recursive: true });
    writeFileSync(path.join(kopija, "node_modules", "knjiznica", "index.js"), "// knjiznica\n");
    const cisto = await rt.stanjeKopije({ pot: kopija, izvor });
    assert.equal(cisto.cisto, true, JSON.stringify(cisto.spremembe));
    writeFileSync(path.join(kopija, "a.ts"), "export const a = 2;\n");
    const st = await rt.stanjeKopije({ pot: kopija, izvor });
    assert.equal(st.cisto, false);
    assert.notEqual(st.drevo, cisto.drevo, "sprememba a.ts je v drevesu");
    assert.deepEqual(st.spremembe.map((v) => v.slice(3)), ["a.ts"]);
  });
});

const napaka = (code: string) => Object.assign(new Error(code), { code });

describe("NALOGA-97: zamenjava datoteke in kljucavnica na Windows", () => {
  it("prehodne kode zamenjave in »zasedeno« samo na Windows (simulirana platforma); Linux nespremenjen", () => {
    for (const k of ["EPERM", "EACCES", "EBUSY"]) {
      assert.equal(jePrehodnaNapakaZamenjave(k, "win32"), true, k);
      assert.equal(jePrehodnaNapakaZamenjave(k, "linux"), false, k);
    }
    assert.equal(jePrehodnaNapakaZamenjave("ENOENT", "win32"), false);
    assert.equal(jeZasedenoUstvarjanje("EEXIST", "linux"), true);
    assert.equal(jeZasedenoUstvarjanje("EPERM", "win32"), true);
    assert.equal(jeZasedenoUstvarjanje("EPERM", "linux"), false);
  });

  it("zamenjajDatoteko: na Windows ponovi po EPERM do uspeha; na Linuxu en poskus; trajna napaka po roku ostane napaka", async () => {
    let klici = 0;
    const dvakratEperm = async () => { if (++klici <= 2) throw napaka("EPERM"); };
    await zamenjajDatoteko("a", "b", { preimenuj: dvakratEperm, platforma: "win32" });
    assert.equal(klici, 3);
    klici = 0;
    await assert.rejects(zamenjajDatoteko("a", "b", { preimenuj: dvakratEperm, platforma: "linux" }), /EPERM/);
    assert.equal(klici, 1, "Linux: brez ponavljanja");
    klici = 0;
    const vedno = async () => { klici++; throw napaka("EPERM"); };
    await assert.rejects(zamenjajDatoteko("a", "b", { preimenuj: vedno, platforma: "win32", rokMs: 50 }), /EPERM/);
    assert.ok(klici > 1);
    klici = 0;
    await assert.rejects(zamenjajDatoteko("a", "b", { preimenuj: async () => { klici++; throw napaka("ENOENT"); }, platforma: "win32" }), /ENOENT/);
    assert.equal(klici, 1, "neprehodna koda se ne ponavlja");
  });

  it("writeJson med socasnim branjem iste datoteke: noben zapis ne pade, zadnji je prebran (na pravem Windows je prej padlo ~70 %)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-n97-zapis-"));
    await writeJson(dir, "s.json", { i: 0 });
    let teci = true;
    const bralec = (async () => { while (teci) await readFile(path.join(dir, "s.json")).catch(() => undefined); })();
    const napake: string[] = [];
    for (let i = 1; i <= 300; i++) await writeJson(dir, "s.json", { i }).catch((e: NodeJS.ErrnoException) => napake.push(e.code ?? "?"));
    teci = false;
    await bralec;
    assert.deepEqual(napake, []);
    assert.deepEqual(await readJsonFile(dir, "s.json"), { i: 300 });
  });
});

describe("NALOGA-97: oznaka »nastavitve« za poti Windows", () => {
  it("pisanje v .git, .claude, CLAUDE.md, package.json s potjo Windows (»\\«, velike crke, pika na koncu) je »nastavitve«; navadna datoteka ni", () => {
    const nast = (orodje: string, vnos: Record<string, unknown>) => razvrstiDejanje(orodje, vnos, "C:\\p").razlogi.includes("nastavitve");
    for (const p of ["C:\\p\\.git\\hooks\\pre-commit", "C:\\p\\.claude\\settings.json", "C:\\p\\.GIT\\config", "C:\\p\\.git.\\hooks\\x", "C:\\p\\.vscode\\tasks.json"]) {
      assert.equal(nast("Write", { file_path: p }), true, p);
    }
    for (const p of ["C:\\p\\CLAUDE.md", "C:\\p\\claude.md", "C:\\p\\AGENTS.md ", "C:\\p\\package.json", "C:\\p\\.mcp.json"]) {
      assert.equal(nast("zapisi_datoteko", { pot: p, vsebina: "x" }), true, p);
    }
    // slepi pregled: tok NTFS in kratko ime 8.3
    for (const p of ["C:\\p\\.git::$INDEX_ALLOCATION\\hooks\\x", "C:\\p\\GIT~1\\hooks\\x", "C:\\p\\CLAUDE~1.MD", "C:\\p\\CLAUDE.md::$DATA"]) {
      assert.equal(nast("Write", { file_path: p }), true, p);
    }
    assert.equal(nast("Write", { file_path: "C:\\p\\opis.md" }), false);
    assert.equal(nast("zapisi_datoteko", { pot: "C:\\p\\gitignore-opis.md", vsebina: "x" }), false);
    // Linux pricakovanja ostanejo (vprasanja-agentov.test.ts)
    assert.equal(nast("Write", { file_path: "/dom/projekt/.git/hooks/pre-commit" }), true);
  });
});

describe("NALOGA-97: obseg ukaza za dovoljenje podobnih - poti Windows", () => {
  it("argument z diskom (C:x, --izhod=D:., -oC:x) ali »\\« nima obsega; navaden argument ga ima (Linux nespremenjen)", () => {
    for (const u of ["cli-anything-x izvozi C:zapis.txt", "cli-anything-x izvozi --izhod=D:.", "cli-anything-x izvozi -oC:x", "cli-anything-x izvozi ..\\..\\x", "cli-anything-x izvozi C:\\Users\\x"]) {
      assert.equal(programIzUkaza("Bash", u), null, u);
    }
    assert.deepEqual(programIzUkaza("Bash", "cli-anything-x izvozi"), { program: "x", podukaz: "izvozi" });
    assert.equal(programIzUkaza("Bash", "cli-anything-x izvozi /etc/passwd"), null);
  });
});
