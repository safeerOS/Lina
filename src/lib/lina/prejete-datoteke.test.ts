import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { NAJVEC_BAJTOV_DATOTEKE, NAJVEC_PREJETIH_DATOTEK, shraniPrejetoDatoteko, varnoIme } from "./prejete-datoteke.server.ts";

const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100, 1)]);

describe("prejete datoteke s telefona (E0f b)", () => {
  it("shrani PDF z varnim imenom v mapo, datoteka 0600", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const r = await shraniPrejetoDatoteko(root, "Talking with psychopaths - Čšž (WeLib.org).pdf", pdf);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.ok(r.pot.startsWith(path.join(root, "prejete-datoteke") + path.sep));
    assert.match(r.ime, /^[a-z0-9]+-[0-9a-f]{6}-[A-Za-z0-9._-]+\.pdf$/);
    assert.equal((await stat(r.pot)).mode & 0o777, 0o600);
  });

  it("ime iz zahteve nikoli ne pobegne iz mape", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const r = await shraniPrejetoDatoteko(root, "../../etc/passwd.pdf", pdf);
    assert.ok(r.ok);
    if (r.ok) assert.ok(r.pot.startsWith(path.join(root, "prejete-datoteke") + path.sep));
    assert.equal(varnoIme("a/b\\c.PDF")?.ime, "c.pdf");
  });

  it("zavrne neznano pripono, lazni PDF, binarni txt, prazno in preveliko", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.exe", pdf), { ok: false, razlog: "pripona" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.pdf", Buffer.from("MZ lazni")), { ok: false, razlog: "vsebina" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.txt", Buffer.from([65, 0, 66])), { ok: false, razlog: "vsebina" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.txt", Buffer.alloc(0)), { ok: false, razlog: "prazna" });
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.pdf", Buffer.alloc(NAJVEC_BAJTOV_DATOTEKE + 1, 1)), { ok: false, razlog: "prevelika" });
    assert.deepEqual(await readdir(root), []);
  });

  it("mapa je omejena: 51. datoteka je sprejeta, najstarejsa se odstrani (0.2.44 Z4)", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const imena: string[] = [];
    for (let i = 0; i < NAJVEC_PREJETIH_DATOTEK; i++) {
      const r = await shraniPrejetoDatoteko(root, `k${i}.txt`, Buffer.from("a"));
      assert.ok(r.ok);
      if (r.ok) imena.push(r.ime);
      await new Promise((x) => setTimeout(x, 2)); // razlicen casovni predpis v imenu
    }
    const r = await shraniPrejetoDatoteko(root, "x.txt", Buffer.from("a"));
    assert.ok(r.ok, JSON.stringify(r));
    const ostale = await readdir(path.join(root, "prejete-datoteke"));
    assert.equal(ostale.length, NAJVEC_PREJETIH_DATOTEK);
    assert.ok(!ostale.includes(imena[0]!), "najstarejsa datoteka je ostala");
    assert.ok(ostale.includes(imena[1]!) && ostale.includes(r.ok ? r.ime : ""));
  });

  it("tuja datoteka v mapi se ne brise; ce ni kaj odstraniti, je polno", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-pd-"));
    const mapa = path.join(root, "prejete-datoteke");
    await mkdir(mapa, { recursive: true });
    for (let i = 0; i < NAJVEC_PREJETIH_DATOTEK; i++) await writeFile(path.join(mapa, `tuja${i}.txt`), "a");
    assert.deepEqual(await shraniPrejetoDatoteko(root, "x.txt", Buffer.from("a")), { ok: false, razlog: "polno" });
    assert.equal((await readdir(mapa)).length, NAJVEC_PREJETIH_DATOTEK);
  });
});
