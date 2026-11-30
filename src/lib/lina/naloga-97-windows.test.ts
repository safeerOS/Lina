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

const g = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=P", "-c", "user.email=p@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }).trim();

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
