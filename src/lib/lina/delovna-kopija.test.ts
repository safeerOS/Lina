import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { casovniZig, jeGitRepozitorij, ustvariDelovnoKopijo, odstraniDelovnoKopijo } from "./delovna-kopija.server.ts";

test("casovniZig: vrne obliko YYYYMMDD-HHMMSS brez posebnih znakov", () => {
  const zig = casovniZig(new Date("2026-11-28T12:00:00Z"));
  assert.ok(/^\d{8}-\d{6}$/.test(zig));
});

test("jeGitRepozitorij: prepozna git repozitorij", async () => {
  // Preizkus ne sme biti odvisen od tega, ali je mapa preizkusov git (testni PC dobi kopijo iz git archive brez .git).
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lina-test-git-"));
  try {
    const repo = path.join(tmpDir, "repo");
    const navadna = path.join(tmpDir, "navadna");
    await mkdir(repo, { recursive: true });
    await mkdir(navadna, { recursive: true });
    execFileSync("git", ["init", "-q", repo], { stdio: "ignore" });

    assert.equal(await jeGitRepozitorij(repo), true);
    assert.equal(await jeGitRepozitorij(navadna), false);
    assert.equal(await jeGitRepozitorij(path.join(tmpDir, "ne-obstaja")), false);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("ustvariDelovnoKopijo: simulacija preko laznega izvajalca", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lina-test-delo-"));
  try {
    const fakeRepo = path.join(tmpDir, "moj-projekt");
    await mkdir(fakeRepo, { recursive: true });
    await writeFile(path.join(fakeRepo, "package.json"), JSON.stringify({ name: "moj-projekt" }));
    await writeFile(path.join(fakeRepo, "index.ts"), "console.log('test');");

    const ukazi: string[][] = [];
    const lazniIzvajalec = async (program: string, vsi: string[]) => {
      // naloga 61: pred podukazom so zastavice -c (GIT_VARNO)
      const args = [...vsi];
      while (args[0] === "-c") args.splice(0, 2);
      ukazi.push([program, ...args]);
      if (args[0] === "rev-parse") return { stdout: "true\n", stderr: "" };
      if (args[0] === "worktree" && args[1] === "add") {
        const cilj = args[4]!;
        await mkdir(cilj, { recursive: true });
        await writeFile(path.join(cilj, "index.ts"), "console.log('test worktree');");
        return { stdout: "Preparing worktree\n", stderr: "" };
      }
      return { stdout: "", stderr: "" };
    };

    const rez = await ustvariDelovnoKopijo({
      izvornaPot: fakeRepo,
      imeKopije: "moj-projekt-delo-1",
      ciljnaMapa: path.join(tmpDir, "moj-projekt-delo-1"),
      izvedi: lazniIzvajalec,
      // naloga 38: izvor mora biti v dovoljeni mapi lastnika (brez tega bi preizkus bral pravi seznam map lastnika)
      meje: { dovoljene: [tmpDir], prepovedane: [] },
    });

    assert.equal(rez.ok, true);
    if (rez.ok) {
      assert.equal(rez.nacin, "git-worktree");
      assert.equal(rez.delovnaPot, path.join(tmpDir, "moj-projekt-delo-1"));
      assert.ok(rez.veja?.includes("lina-delo-"));
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("ustvariDelovnoKopijo: varna navadna kopija za ne-git mapo", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lina-test-kopija-"));
  try {
    const vir = path.join(tmpDir, "izvor");
    const cilj = path.join(tmpDir, "cilj");
    await mkdir(vir, { recursive: true });
    await mkdir(path.join(vir, "node_modules"), { recursive: true });
    await writeFile(path.join(vir, "main.py"), "print('hello')");
    await writeFile(path.join(vir, "node_modules", "ignore.js"), "// ignore");

    const rez = await ustvariDelovnoKopijo({
      izvornaPot: vir,
      ciljnaMapa: cilj,
      nacin: "kopija",
      meje: { dovoljene: [tmpDir], prepovedane: [] },
    });

    assert.equal(rez.ok, true);
    if (rez.ok) {
      assert.equal(rez.nacin, "kopija");
      assert.equal(rez.delovnaPot, cilj);
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("obdelajNeposrednoDelovnoKopijo: prepozna neposredno zahtevo v klepetu", async () => {
  const { obdelajNeposrednoDelovnoKopijo } = await import("./asistent-pogovor.server.ts");
  
  // Brez kljucnih besed vrne null
  const nullIzid = await obdelajNeposrednoDelovnoKopijo("kaj je danes za kosilo?");
  assert.equal(nullIzid, null);

  // Zahteva za delovno kopijo brez dolocenega projekta vprasa uporabnika (kadar ni znanih projektov v mapi)
  const vprasanje = await obdelajNeposrednoDelovnoKopijo("ustvari delovno kopijo", "/tmp/fake-empty-home");
  assert.ok(vprasanje !== null);
  assert.ok(vprasanje.includes("Za kateri program ali aplikacijo"));
});
