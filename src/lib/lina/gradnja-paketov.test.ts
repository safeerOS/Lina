import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  povisajVerzijo,
  sha256Datoteke,
  md5Datoteke,
  poisciNajnovejsiDeb,
  zgradiDebPaket,
  zgradiApk,
  namestiApk,
} from "./gradnja-paketov.server.ts";

test("povisajVerzijo: pravilno dvigne zadnjo komponento razlicice", () => {
  assert.equal(povisajVerzijo("0.2.14"), "0.2.15");
  assert.equal(povisajVerzijo("0.2.14.1"), "0.2.14.2");
  assert.equal(povisajVerzijo("1"), "2");
  assert.equal(povisajVerzijo("0.2.14-beta"), "0.2.14-beta.1");
});

test("sha256Datoteke in md5Datoteke: izracunata veljavni zgostitvi", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lina-test-hash-"));
  try {
    const dat = path.join(tmp, "primer.txt");
    await writeFile(dat, "Lina varna gradnja paketov", "utf8");
    const sha = await sha256Datoteke(dat);
    const md5 = await md5Datoteke(dat);
    assert.equal(sha.length, 64);
    assert.equal(md5.length, 32);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("poisciNajnovejsiDeb: izbere najvisjo razlicico paketa", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lina-test-debi-"));
  try {
    await writeFile(path.join(tmp, "lina-lupina_0.2.13_amd64.deb"), "deb13");
    await writeFile(path.join(tmp, "lina-lupina_0.2.14_amd64.deb"), "deb14");
    await writeFile(path.join(tmp, "lina-lupina_0.2.14.1_amd64.deb"), "deb141");
    await writeFile(path.join(tmp, "tuj-paket_1.0_amd64.deb"), "tuj");

    const najden = await poisciNajnovejsiDeb(tmp);
    assert.ok(najden);
    assert.equal(path.basename(najden), "lina-lupina_0.2.14.1_amd64.deb");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("zgradiDebPaket: simulacija gradnje z laznim izvajalcem", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lina-test-deb-sim-"));
  try {
    const koren = path.join(tmp, "projekt");
    const outputDir = path.join(koren, ".output");
    const izhodna = path.join(tmp, "outputs");
    await mkdir(outputDir, { recursive: true });
    await mkdir(izhodna, { recursive: true });

    await writeFile(path.join(outputDir, "server.mjs"), "console.log('streznik')", "utf8");
    const osnovniDeb = path.join(izhodna, "lina-lupina_0.2.14_amd64.deb");
    await writeFile(osnovniDeb, "osnovni deb");

    const ukazi: Array<{ program: string; args: string[] }> = [];

    const izid = await zgradiDebPaket({
      korenProjekta: koren,
      novaRazlicica: "0.2.14.2",
      izhodnaMapa: izhodna,
      osnovniDeb,
      zazeniBuild: false,
      izvedi: async (program, args) => {
        ukazi.push({ program, args });
        if (program === "dpkg-deb" && args[0] === "-R") {
          const tarDir = args[2]!;
          await mkdir(path.join(tarDir, "DEBIAN"), { recursive: true });
          await mkdir(path.join(tarDir, "opt/Lina/resources/lina"), { recursive: true });
          await writeFile(path.join(tarDir, "DEBIAN/control"), "Package: lina-lupina\nVersion: 0.2.14\nInstalled-Size: 100\n", "utf8");
          return { stdout: "", stderr: "" };
        }
        if (program === "du") {
          return { stdout: "105000\topt", stderr: "" };
        }
        if (program === "dpkg-deb" && args[0] === "--root-owner-group") {
          const outDeb = args[3]!;
          await writeFile(outDeb, "nov zgrajen deb", "utf8");
          return { stdout: "", stderr: "" };
        }
        return { stdout: "", stderr: "" };
      },
    });

    assert.equal(izid.ok, true);
    assert.equal(izid.razlicica, "0.2.14.2");
    assert.ok(izid.pot?.endsWith("lina-lupina_0.2.14.2_amd64.deb"));
    assert.ok(izid.sha256);
    assert.ok(ukazi.some((u) => u.program === "dpkg-deb" && u.args[0] === "--root-owner-group"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("zgradiApk: simulacija gradnje z laznim izvajalcem in ustavljanjem gradlew --stop", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lina-test-apk-sim-"));
  try {
    const koren = path.join(tmp, "android");
    await mkdir(koren, { recursive: true });
    await writeFile(path.join(koren, "gradlew"), "#!/bin/bash\n", { mode: 0o755 });

    const apkDir = path.join(koren, "app/build/outputs/apk/debug");
    await mkdir(apkDir, { recursive: true });
    await writeFile(path.join(apkDir, "app-debug.apk"), "nov debug apk");

    const ukazi: Array<{ program: string; args: string[] }> = [];

    const izid = await zgradiApk({
      korenProjekta: koren,
      razlicica: "debug",
      podpisi: false,
      izvedi: async (program, args) => {
        ukazi.push({ program, args });
        return { stdout: "", stderr: "" };
      },
    });

    assert.equal(izid.ok, true);
    assert.ok(izid.pot?.endsWith("app-debug.apk"));
    assert.ok(izid.sha256);
    assert.equal(izid.paket, "si.safeer.lina");
    // Preveri, da je bil poklican --stop za pospravljanje ozadja
    assert.ok(ukazi.some((u) => u.args.includes("--stop")));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("namestiApk: uspesno namesti APK prek ADB", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lina-test-adb-sim-"));
  try {
    const apk = path.join(tmp, "app.apk");
    await writeFile(apk, "apk datoteka");

    const ukazi: Array<{ program: string; args: string[] }> = [];

    const izid = await namestiApk({
      apkPot: apk,
      naprava: "192.168.0.216:33665",
      izvedi: async (program, args) => {
        ukazi.push({ program, args });
        if (args.includes("install")) {
          return { stdout: "Performing Streamed Install\nSuccess\n", stderr: "" };
        }
        if (args.includes("dumpsys")) {
          return { stdout: "    versionName=0.2.14\n    versionCode=214\n", stderr: "" };
        }
        return { stdout: "", stderr: "" };
      },
    });

    assert.equal(izid.ok, true);
    assert.equal(izid.naprava, "192.168.0.216:33665");
    assert.equal(izid.razlicica, "0.2.14");
    assert.ok(ukazi.some((u) => u.program === "adb" && u.args.includes("install")));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
