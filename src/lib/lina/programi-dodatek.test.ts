/** Dodatek Programi (CLI-Anything): stikalo v Nastavitvah mora res doseči model (revizija dodatkov 17. 12. 2026: bilo je mrtvo). */
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { nameceniProgrami, programiZaModel } from "./programi-dodatek.server.ts";

test("nameceniProgrami: samo izvršljivi cli-anything-<ime> z veljavnim imenom, brez podvojenih, urejeno", async () => {
  const a = await mkdtemp(path.join(tmpdir(), "lina-prog-a-"));
  const b = await mkdtemp(path.join(tmpdir(), "lina-prog-b-"));
  try {
    for (const [d, ime, x] of [[a, "cli-anything-gimp", true], [a, "cli-anything-linuxmint", true], [b, "cli-anything-gimp", true], [b, "cli-anything-neizvrsljiv", false], [b, "cli-anything-Zlo;rm", true], [b, "drug-program", true]] as const) {
      await writeFile(path.join(d, ime), "#!/bin/sh\n");
      await chmod(path.join(d, ime), x ? 0o755 : 0o644);
    }
    assert.deepEqual(await nameceniProgrami([a, b, "relativna", "/ne/obstaja"]), ["gimp", "linuxmint"]);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test("programiZaModel: prazen seznam, ko je stikalo izklopljeno; seznam, ko je vklopljeno", async () => {
  const najdi = async () => ["gimp"];
  assert.deepEqual(await programiZaModel(async () => ({ dodatki: { programi: false } }), najdi), []);
  assert.deepEqual(await programiZaModel(async () => ({})), []);
  assert.deepEqual(await programiZaModel(async () => ({ dodatki: { programi: true } }), najdi), ["gimp"]);
  // napaka pri branju pravil = izklopljeno (nič ne gre modelu)
  assert.deepEqual(await programiZaModel(async () => { throw new Error("x"); }, najdi), []);
});
