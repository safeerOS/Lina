/**
 * Lina v napacni seji (testni PC, 19. 12. 2026): strežnik Line je tekel v seji ssh (session-5447.scope, Remote=yes) ali zunaj
 * seje (app-lina-*.scope po »gio launch« iz Safeer OS), zato pkexec ni nasel okna za geslo in posodobitev ni uspela. Lupina ob
 * zagonu preveri svojo sejo; ce ni namizna, prosi pomocnika seje (tece v namizni seji od prijave) za ponovni zagon in se zapre.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

type Opis = { tip: string; oddaljena: boolean } | null;
const P = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as {
  sejaJeNamizna: (cgroup: string, opis: (id: string) => Opis) => "namizna" | "napacna" | "neznano";
  opisSeje: (id: string, zazeni: (u: string, a: string[]) => string) => Opis;
  ukazZaSejo: (argv: string[], env: NodeJS.ProcessEnv, seja: () => string) => "zazeni" | "ozadje" | null;
  posljiPomocnikuSeje: (cev: string, ukaz: string) => boolean;
};

const C3 = "0::/user.slice/user-1000.slice/session-c3.scope\n";
const SSH = "0::/user.slice/user-1000.slice/session-5447.scope\n";
const APP = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-lina-1265032.scope\n";
const opis = (id: string): Opis => (id === "c3" ? { tip: "x11", oddaljena: false } : id === "5447" ? { tip: "tty", oddaljena: true } : null);

describe("lupina: Lina vedno v namizni seji", () => {
  it("namizna seja x11/wayland je prava; ssh, tty in obseg zunaj seje niso; neznano (loginctl molci) ni napacna", () => {
    assert.equal(P.sejaJeNamizna(C3, opis), "namizna");
    assert.equal(P.sejaJeNamizna(SSH, opis), "napacna");
    assert.equal(P.sejaJeNamizna(APP, opis), "napacna");
    assert.equal(P.sejaJeNamizna("0::/user.slice/user-1000.slice/session-9.scope\n", () => ({ tip: "wayland", oddaljena: false })), "namizna");
    assert.equal(P.sejaJeNamizna("0::/user.slice/user-1000.slice/session-9.scope\n", () => null), "neznano");
  });

  it("opisSeje bere pravi izpis loginctl (Remote pred Type, ne po vrstnem redu argumentov)", () => {
    assert.deepEqual(P.opisSeje("c1", () => "Remote=no\nType=x11\n"), { tip: "x11", oddaljena: false });
    assert.deepEqual(P.opisSeje("5447", () => "Remote=yes\nType=tty\n"), { tip: "tty", oddaljena: true });
    assert.equal(P.opisSeje("x", () => { throw new Error("ni loginctl"); }), null);
  });

  it("preusmeri samo navaden zagon in --ozadje; --koncaj, --odpri, klic, ze iz pomocnika, prava ali neznana seja ostanejo", () => {
    const L = "/opt/Lina/lina-lupina";
    assert.equal(P.ukazZaSejo([L], {}, () => "napacna"), "zazeni");
    assert.equal(P.ukazZaSejo([L, "--ozadje"], {}, () => "napacna"), "ozadje");
    for (const a of ["--koncaj", "--odpri=klici", "klic"]) assert.equal(P.ukazZaSejo([L, a], {}, () => "napacna"), null, a);
    assert.equal(P.ukazZaSejo([L], { LINA_IZ_SEJE: "1" }, () => "napacna"), null);
    assert.equal(P.ukazZaSejo([L], {}, () => "namizna"), null);
    assert.equal(P.ukazZaSejo([L], {}, () => "neznano"), null);
  });

  it("posiljanje: samo v cev, ki jo pomocnik bere; navadna datoteka ali cev brez bralca = ne (Lina tece naprej)", async () => {
    const mapa = await mkdtemp(path.join(tmpdir(), "lina-seja-"));
    try {
      const datoteka = path.join(mapa, "navadna");
      writeFileSync(datoteka, "");
      assert.equal(P.posljiPomocnikuSeje(datoteka, "zazeni"), false);
      assert.equal(readFileSync(datoteka, "utf8"), "");
      const cev = path.join(mapa, "seja");
      assert.equal(spawnSync("mkfifo", ["-m", "600", cev]).status, 0);
      assert.equal(P.posljiPomocnikuSeje(cev, "zazeni"), false);
      assert.equal(P.posljiPomocnikuSeje(path.join(mapa, "ni"), "zazeni"), false);
    } finally {
      await rm(mapa, { recursive: true, force: true });
    }
  });

  it("pomocnik seje zazene lupino z LINA_IZ_SEJE=1 in ne izvede tujega ukaza iz cevi", async () => {
    const mapa = await mkdtemp(path.join(tmpdir(), "lina-seja-"));
    const izpis = path.join(mapa, "izpis");
    const lupina = path.join(mapa, "lupina.sh");
    writeFileSync(lupina, `#!/bin/bash\necho "$LINA_IZ_SEJE $*" >> ${JSON.stringify(izpis)}\n`);
    chmodSync(lupina, 0o700);
    const bin = path.join(mapa, "bin");
    writeFileSync(path.join(mapa, "cgroup"), C3);
    spawnSync("mkdir", [bin]);
    writeFileSync(path.join(bin, "loginctl"), "#!/bin/bash\nprintf 'Remote=no\\nType=x11\\n'\n");
    chmodSync(path.join(bin, "loginctl"), 0o700);
    const pomocnik = spawn("bash", [path.resolve("scripts/lina-seja.sh"), lupina], { env: { PATH: `${bin}:/usr/bin:/bin`, XDG_RUNTIME_DIR: mapa, LINA_SEJA_CGROUP: path.join(mapa, "cgroup") }, stdio: "ignore" });
    try {
      const cev = path.join(mapa, "lina", "seja");
      for (let i = 0; i < 50 && !existsSync(cev); i++) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(P.posljiPomocnikuSeje(cev, "rm -rf ~"), true);
      assert.equal(P.posljiPomocnikuSeje(cev, "ozadje"), true);
      for (let i = 0; i < 50 && !existsSync(izpis); i++) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(readFileSync(izpis, "utf8"), "1 --ozadje\n");
    } finally {
      pomocnik.kill();
      await rm(mapa, { recursive: true, force: true });
    }
  });

  it("pomocnik zunaj namizne seje (ssh ali app-*.scope) cevi ne odpre in konca", async () => {
    for (const [cg, opisLoginctl] of [[SSH, "Remote=yes\\nType=tty"], [APP, "Remote=no\\nType=x11"]]) {
      const mapa = await mkdtemp(path.join(tmpdir(), "lina-seja-"));
      try {
        const bin = path.join(mapa, "bin");
        spawnSync("mkdir", [bin]);
        writeFileSync(path.join(bin, "loginctl"), `#!/bin/bash\nprintf '${opisLoginctl}\\n'\n`);
        chmodSync(path.join(bin, "loginctl"), 0o700);
        writeFileSync(path.join(mapa, "cgroup"), cg);
        const r = spawnSync("bash", [path.resolve("scripts/lina-seja.sh"), "/bin/true"], { env: { PATH: `${bin}:/usr/bin:/bin`, XDG_RUNTIME_DIR: mapa, LINA_SEJA_CGROUP: path.join(mapa, "cgroup") }, timeout: 5000 });
        assert.equal(r.status, 0);
        assert.equal(existsSync(path.join(mapa, "lina", "seja")), false);
      } finally {
        await rm(mapa, { recursive: true, force: true });
      }
    }
  });

  it("lupina preveri sejo pred zaklepom enega primerka; paket nosi pomocnika", () => {
    const main = readFileSync(path.resolve("lupina/main.js"), "utf8");
    const preveri = main.indexOf("ukazZaSejo(");
    assert.ok(preveri > 0 && preveri < main.indexOf("requestSingleInstanceLock"), String(preveri));
    assert.match(readFileSync(path.resolve("lupina/package.json"), "utf8"), /"from": "\.\.\/scripts\/lina-seja\.sh"/);
  });
});
