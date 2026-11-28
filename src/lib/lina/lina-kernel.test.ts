import assert from "node:assert";
import { describe, it, before, after } from "node:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  dobiKernelZeton,
  zagnanKernel,
  preveriKernelStanje,
  izvediKernelUkaz,
  kernelZapisiDatoteko,
  kernelPreberiDatoteko,
  ustaviKernel,
} from "./lina-kernel.server.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe("Lina-Kernel modul in lokalni API", () => {
  const testDir = mkdtempSync(path.join(tmpdir(), "lina-kernel-test-"));
  const testVrata = 17447;
  const korenProjekta = path.resolve(__dirname, "../../..");

  before(async () => {
    // naloga 38: lazni adb (kernel ob /api/stanje poklice adb devices) - preizkus se nikoli ne dotakne prave naprave
    const bin = path.join(testDir, "bin");
    mkdirSync(bin);
    writeFileSync(path.join(bin, "adb"), "#!/bin/sh\necho 'List of devices attached'\n");
    chmodSync(path.join(bin, "adb"), 0o755);
    const ok = await zagnanKernel(korenProjekta, testDir, testVrata, { path: `${bin}:/usr/bin:/bin` });
    assert.ok(ok, "Lina-Kernel strežnik se mora uspešno zagnati na testnih vratih");
  });

  after(() => {
    ustaviKernel();
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch {
      // ignoriraj
    }
  });

  it("dobiKernelZeton: prebere ali ustvari veljaven varen žeton dolžine vsaj 16", () => {
    const zeton = dobiKernelZeton(testDir);
    assert.ok(typeof zeton === "string");
    assert.ok(zeton.length >= 16);
    // Drugi klic mora vrniti isti žeton
    assert.equal(dobiKernelZeton(testDir), zeton);
  });

  it("preveriKernelStanje: vrne stanje strežnika z veljavnim žetonom", async () => {
    const stanje = await preveriKernelStanje(testVrata, testDir);
    assert.ok(stanje !== null);
    assert.equal(stanje.uspeh, true);
    assert.equal(stanje.modul, "lina-kernel");
    assert.ok(stanje.pid > 0);
    assert.ok(typeof stanje.adb.namescen === "boolean");
  });

  // naloga 38: ukazi lupine in pisanje so privzeto izklopljeni (zagon brez --dovoli-izvajanje); prejsnji preizkus je strezniku poslal
  // »rm -rf / --no-preserve-root« in se zanasal na seznam podnizov - odstranjen, ker bi ob regresiji izbrisal disk
  it("izvediKernelUkaz: lupina je privzeto zavrnjena", async () => {
    const izid = await izvediKernelUkaz("echo 'Pozdravljena Lina'", testDir, 10, {}, testVrata, testDir);
    assert.equal(izid.uspeh, false);
    assert.equal(izid.koda, 403);
    assert.ok(!izid.stdout.includes("Pozdravljena Lina"));
  });

  it("datoteke: pisanje in branje sta privzeto zavrnjena", async () => {
    const testDatoteka = path.join(testDir, "podmapa", "test.txt");
    const zapis = await kernelZapisiDatoteko(testDatoteka, "x", true, testVrata, testDir);
    assert.equal(zapis.uspeh, false);
    assert.equal(existsSync(testDatoteka), false);

    const obstojeca = path.join(testDir, "obstojeca.txt");
    const vsebina = "Vsebina za test Lina Kernel " + Date.now();
    writeFileSync(obstojeca, vsebina);
    const branje = await kernelPreberiDatoteko(obstojeca, 100000, testVrata, testDir);
    assert.equal(branje.uspeh, false);
    assert.equal(branje.vsebina, undefined);
  });
});
