// N7 (pregled 22. 12. 2026): Lina v mapi, v katero hkrati pise program iz peskovnika, nikoli ne sledi povezavi - tudi ce jo podtakne med delom.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, closeSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { izprazni, odpriMapo, odpriVMapi, odstrani, premakni, tu } from "./mapa-po-rocaju.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "s64-roc-"));
after(() => rmSync(KOREN, { recursive: true, force: true }));
function okolje() {
  const k = mkdtempSync(path.join(KOREN, "t-"));
  const lastnik = path.join(k, "lastnik"), m = path.join(k, "zaslon");
  mkdirSync(path.join(lastnik, "Dokumenti"), { recursive: true });
  writeFileSync(path.join(lastnik, "Dokumenti", "diploma.odt"), "LASTNIK");
  mkdirSync(m);
  const cel = () => assert.equal(readFileSync(path.join(lastnik, "Dokumenti", "diploma.odt"), "utf8"), "LASTNIK");
  return { k, lastnik, m, cel };
}

describe("mapa po rocaju", { skip: process.platform !== "linux" && "openat prek /proc je samo na Linuxu" }, () => {
  it("mapa, zamenjana s povezavo: dela se v pravi mapi, lastnikova ostane cela", async () => {
    const o = okolje();
    mkdirSync(path.join(o.m, "d", "Dokumenti"), { recursive: true });
    writeFileSync(path.join(o.m, "d", "Dokumenti", "x"), "");
    const h = odpriMapo(path.join(o.m, "d"));
    renameSync(path.join(o.m, "d"), path.join(o.m, "d2"));
    symlinkSync(o.lastnik, path.join(o.m, "d"));
    assert.equal(await izprazni(h), true);
    closeSync(h);
    assert.deepEqual(readdirSync(path.join(o.m, "d2")), []);
    const v = odpriMapo(o.m);
    assert.equal(await odstrani(v, "d"), true, "povezava sama");
    closeSync(v);
    o.cel();
  });
  it("program ves cas zamenjuje mape s povezavami, medtem ko Lina brise: lastnikove datoteke ostanejo", async () => {
    const o = okolje();
    // napadalec (kot program v peskovniku sam v lastnikove mape ne pride: dela samo po rocajih svojih map) mape zamenjuje s povezavami
    const NAPAD = `
import os, sys
m, cilj = sys.argv[1:]
for i in range(300):
    os.makedirs(f"{m}/z/{i}/Dokumenti"); open(f"{m}/z/{i}/Dokumenti/x", "w").close()
    for j in range(20): open(f"{m}/z/{i}/p{j}", "w").close()
z = os.open(f"{m}/z", os.O_RDONLY); d = [os.open(str(i), os.O_RDONLY, dir_fd=z) for i in range(300)]
print("pripravljen", flush=True)
n = 0
while True:
    for i in range(300):
        for f, a, b in ((d[i], "Dokumenti", cilj + "/Dokumenti"), (z, str(i), cilj)):
            n += 1
            try: os.rename(a, f"w{n}", src_dir_fd=f, dst_dir_fd=f)
            except OSError: pass
            try: os.symlink(b, a, dir_fd=f)
            except OSError: pass
`;
    const p = spawn("/usr/bin/python3", ["-I", "-c", NAPAD, o.m, o.lastnik], { stdio: ["ignore", "pipe", "ignore"] });
    try {
      await new Promise((r) => p.stdout!.once("data", r));
      const v = odpriMapo(o.m);
      await odstrani(v, "z", 1500);
      closeSync(v);
    } finally {
      p.kill("SIGKILL");
    }
    o.cel();
    assert.deepEqual(readdirSync(o.lastnik), ["Dokumenti"]);
  });
  it("zelo globoka mapa, mapa brez pravic, ime, ki ni UTF-8, in prazna vticnica: izbrisano do konca", async () => {
    const o = okolje();
    const r = spawnSync("/usr/bin/python3", ["-I", "-c", `
import os, socket, sys
os.chdir(sys.argv[1]); os.mkdir("z"); os.chdir("z")
os.makedirs("zaprta/b/c"); open("zaprta/b/c/x", "w").close(); os.chmod("zaprta/b", 0o500); os.chmod("zaprta", 0)
open(b"\\xff\\xfe", "w").close(); os.mkdir(b"m\\xff"); open(b"m\\xff/\\xfd", "w").close()
s = socket.socket(socket.AF_UNIX); s.bind("v"); os.mkfifo("f")
for i in range(3000): os.mkdir("g"); os.chdir("g")
open("dno", "w").close()
`, o.m], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const v = odpriMapo(o.m);
    const odprtih = readdirSync("/proc/self/fd").length;
    assert.equal(await odstrani(v, "z"), true);
    assert.ok(readdirSync("/proc/self/fd").length <= odprtih, "rocaji so zaprti");
    assert.deepEqual(readdirSync(o.m), []);
    assert.equal(await odstrani(v, "ni"), true, "cesar ni, ni treba brisati");
    mkdirSync(path.join(o.m, "a", "zaprta"), { recursive: true });
    chmodSync(path.join(o.m, "a", "zaprta"), 0);
    const a = odpriMapo(path.join(o.m, "a"));
    assert.deepEqual([premakni(a, "zaprta", v, "nova"), premakni(a, "ni", v, "x"), readdirSync(o.m).sort()], [true, false, ["a", "nova"]]);
    closeSync(a);
    closeSync(v);
  });
  it("pot v mapi: povezava na katerem koli delu, »..« in locilo v imenu niso mogoci", async () => {
    const o = okolje();
    mkdirSync(path.join(o.m, "a", "b"), { recursive: true });
    writeFileSync(path.join(o.m, "a", "b", "c"), "nase");
    symlinkSync(path.join(o.lastnik, "Dokumenti"), path.join(o.m, "a", "link"));
    symlinkSync(path.join(o.lastnik, "Dokumenti", "diploma.odt"), path.join(o.m, "a", "datoteka"));
    const h = odpriMapo(o.m);
    const c = await odpriVMapi(h, "a/b/c", constants.O_RDONLY);
    assert.equal(await c.readFile("utf8"), "nase");
    await c.close();
    for (const rel of ["a/link/diploma.odt", "a/datoteka", "a/../../lastnik/Dokumenti/diploma.odt", "..", "a/", "/etc/passwd"]) await assert.rejects(odpriVMapi(h, rel, constants.O_RDONLY).then((x) => x.close()), Error, rel);
    for (const ime of ["a/b", "..", ".", "x\0"]) assert.throws(() => tu(h, ime), Error, ime);
    closeSync(h);
    assert.throws(() => odpriMapo(path.join(o.m, "a", "link")), Error, "tudi vrhnja mapa ne sme biti povezava");
    chmodSync(path.join(o.m, "a"), 0o700);
    assert.ok(existsSync(o.lastnik));
  });
});
