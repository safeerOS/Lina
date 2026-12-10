/** Mapo je mogoce preseliti nazaj; tuje neprazne mape Lina ne uporabi. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { moveDataDir } from "./storage.server.ts";

it("A -> B -> A uspe, stare datoteke gredo v prejsnje-*; tuja mapa se zavrne", async () => {
  const k = mkdtempSync(path.join(tmpdir(), "lina-selitev-"));
  try {
    const [a, b, tuja] = ["a", "b", "tuja"].map((x) => path.join(k, x));
    mkdirSync(a); mkdirSync(tuja);
    writeFileSync(path.join(a, "pravila.json"), "{}");
    writeFileSync(path.join(a, "kljuci.json"), '{"star":1}');
    writeFileSync(path.join(a, "nastavitve.json"), "{}");
    writeFileSync(path.join(tuja, "moje.txt"), "x");
    assert.equal((await moveDataDir(tuja, { from: a, configDir: a })).ok, false);
    assert.equal(readFileSync(path.join(tuja, "moje.txt"), "utf8"), "x");
    assert.equal((await moveDataDir(b, { from: a, configDir: a })).ok, true);
    rmSync(path.join(b, "kljuci.json"));
    writeFileSync(path.join(b, ".DS_Store"), "");
    const nazaj = await moveDataDir(a, { from: b, configDir: a });
    assert.equal(nazaj.ok, true, nazaj.razlog);
    assert.equal(readdirSync(a).includes("kljuci.json"), false, "izbrisani kljuci se ne smejo vrniti");
    const stara = readdirSync(a).find((x) => x.startsWith("prejsnje-"))!;
    assert.equal(readFileSync(path.join(a, stara, "kljuci.json"), "utf8"), '{"star":1}');
  } finally { rmSync(k, { recursive: true, force: true }); }
});
