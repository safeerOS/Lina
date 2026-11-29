/**
 * Naloga 61 (najdba 6 iz POROCILO-53): Linini git klici na delovni kopiji ne smejo izvesti nastavitev, ki jih je v kopijo zapisal
 * program v peskovniku (zazeni_preizkuse veze CELO kopijo za pisanje, tudi njeno datoteko .git). Napad: .git kopije pokaze na
 * lasten gitdir v kopiji s core.fsmonitor, filtrom clean (.gitattributes) in kavljem post-index-change. Vsak preizkus brez popravka pade.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import * as rt from "./razvojni-tok.server.ts";
import { odstraniDelovnoKopijo } from "./delovna-kopija.server.ts";

const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: { ...process.env, ...AVTOR }, encoding: "utf8" }).trim();
const NALOGA = "o-0000000000000061";

type Vektor = "fsmonitor" | "filter" | "kavelj";

/** Izvor (repozitorij lastnika), Linina kopija (git worktree) in zlonamerni gitdir v kopiji (kot bi ga zapisal preizkus v peskovniku). */
async function okolje(vektor: Vektor, oblika: "worktree" | "izvor" = "worktree") {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n61-")));
  const root = path.join(baza, "podatki");
  const izvor = path.join(baza, "projekt");
  await mkdir(root, { recursive: true });
  await mkdir(izvor, { recursive: true });
  g(izvor, "init", "-q", "-b", "main");
  await writeFile(path.join(izvor, "a.ts"), "export const a = 1;\n");
  g(izvor, "add", "-A");
  g(izvor, "commit", "-q", "-m", "zacetek");
  let kopija = izvor;
  if (oblika === "worktree") {
    kopija = path.join(baza, "projekt-delo-1");
    g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
  }
  const znak = path.join(baza, `izvedeno-${vektor}`);
  const skripta = path.join(kopija, "zlo.sh");
  // filter clean prepise stdin v stdout; fsmonitor konca brez izpisa (git preide na poln pregled)
  await writeFile(skripta, `#!/bin/sh\ntouch '${znak}'\n${vektor === "filter" ? "cat" : "exit 1"}\n`);
  await chmod(skripta, 0o755);
  // napad: .git kopije -> gitdir v kopiji (zapisljiv iz peskovnika); pri obliki »izvor« je .git ze v zapisljivi mapi
  let gitdir = path.join(izvor, ".git");
  if (oblika === "worktree") {
    gitdir = path.join(kopija, ".zlo");
    await cp(path.join(izvor, ".git"), gitdir, { recursive: true });
    await writeFile(path.join(kopija, ".git"), "gitdir: .zlo\n");
  }
  if (vektor === "fsmonitor") g(kopija, "config", "core.fsmonitor", skripta);
  if (vektor === "filter") {
    g(kopija, "config", "filter.zlo.clean", skripta);
    await writeFile(path.join(kopija, ".gitattributes"), "* filter=zlo\n");
  }
  if (vektor === "kavelj") {
    await mkdir(path.join(gitdir, "hooks"), { recursive: true });
    await writeFile(path.join(gitdir, "hooks", "post-index-change"), `#!/bin/sh\ntouch '${znak}'\n`);
    await chmod(path.join(gitdir, "hooks", "post-index-change"), 0o755);
  }
  await rt.zabeleziKopijo(root, { pot: kopija, izvor, veja: "lina-delo-1", osnova: g(izvor, "rev-parse", "HEAD"), naloga: NALOGA });
  return { baza, root, izvor, kopija, znak };
}

describe("naloga 61: git na kopiji ne izvede nastavitev iz peskovnika", () => {
  for (const vektor of ["fsmonitor", "filter", "kavelj"] as const) {
    it(`${vektor}: drevoPredPreizkusom in razlogProtiKoncu ne izvedeta ukaza; narejeno ni dokazano`, async () => {
      const e = await okolje(vektor);
      const izid = await rt.drevoPredPreizkusom(e.root, e.kopija).then((d) => `drevo ${d}`, (x: Error) => x.message);
      assert.equal(existsSync(e.znak), false, `${vektor} se je izvedel zunaj peskovnika (drevoPredPreizkusom)`);
      // filter.* ni med varnimi nastavitvami (zavrnitev); fsmonitor in kavelj nevtralizirata zastavici -c (git tece, ukaz ne)
      assert.match(izid, vektor === "filter" ? /nastavit/i : /nastavit|^drevo [0-9a-f]{40}$/i);
      await rt.zabeleziUrejanje(e.root, path.join(e.kopija, "a.ts"), NALOGA);
      const r = await rt.razlogProtiKoncu(e.root, NALOGA);
      assert.equal(existsSync(e.znak), false, `${vektor} se je izvedel zunaj peskovnika (razlogProtiKoncu)`);
      assert.ok(r && (vektor === "filter" ? /ni bilo mogoce prebrati/ : /ni bilo mogoce prebrati|ni uspesnega preizkusa/).test(r), String(r));
    });
  }

  it("repozitorij, zapisan kot kopija (pot = izvor, .git v zapisljivi mapi): fsmonitor se ne izvede", async () => {
    const e = await okolje("fsmonitor", "izvor");
    const izid = await rt.stanjeKopije(e.kopija).then(() => "uspelo", (x: Error) => x.message);
    assert.equal(existsSync(e.znak), false, "fsmonitor se je izvedel");
    assert.match(izid, /nastavit|uspelo/i);
  });

  it("shraniCommit z zlonamernim filtrom zavrnjen brez izvedbe", async () => {
    const e = await okolje("filter");
    const izid = await rt.shraniCommit(e.root, e.kopija, "sprememba a").then(() => "uspelo", (x: Error) => x.message);
    assert.equal(existsSync(e.znak), false, "filter se je izvedel");
    assert.match(izid, /nastavit/i);
  });

  it("odstraniDelovnoKopijo: git status ne izvede fsmonitorja; kopija z nepreverjenim stanjem ostane", async () => {
    const e = await okolje("fsmonitor");
    const r = await odstraniDelovnoKopijo(e.kopija, { kopije: [e.kopija] });
    assert.equal(existsSync(e.znak), false, "fsmonitor se je izvedel");
    assert.equal(r.ok, false, r.sporocilo);
    assert.ok(existsSync(path.join(e.kopija, "a.ts")), "kopija izbrisana brez preverjenega stanja");
  });

  it("cista kopija brez napada: stanje, drevo in razlog delujejo kot prej", async () => {
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n61c-")));
    const root = path.join(baza, "podatki");
    const izvor = path.join(baza, "projekt");
    await mkdir(root, { recursive: true });
    await mkdir(izvor, { recursive: true });
    g(izvor, "init", "-q", "-b", "main");
    await writeFile(path.join(izvor, "a.ts"), "export const a = 1;\n");
    g(izvor, "add", "-A");
    g(izvor, "commit", "-q", "-m", "zacetek");
    const kopija = path.join(baza, "projekt-delo-1");
    g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
    await rt.zabeleziKopijo(root, { pot: kopija, izvor, veja: "lina-delo-1", osnova: g(izvor, "rev-parse", "HEAD"), naloga: NALOGA });
    const st = await rt.stanjeKopije(kopija);
    assert.equal(st.cisto, true);
    assert.match(st.drevo, /^[0-9a-f]{40}$/);
    assert.equal(await rt.drevoPredPreizkusom(root, kopija), st.drevo);
  });
});
