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

it("neuspela selitev na privzeto mapo ne prepise kazalca na mapo", async () => {
  const k = mkdtempSync(path.join(tmpdir(), "lina-selitev-"));
  try {
    const [a, d] = ["a", "d"].map((x) => path.join(k, x));
    mkdirSync(path.join(a, "x.json"), { recursive: true }); // mapa na mestu datoteke: kopiranje pade na sredini
    mkdirSync(d);
    writeFileSync(path.join(a, "nastavitve.json"), JSON.stringify({ mapa: d }));
    writeFileSync(path.join(d, "nastavitve.json"), JSON.stringify({ mapa: a }));
    writeFileSync(path.join(d, "x.json"), "{}");
    assert.equal((await moveDataDir(a, { from: d, configDir: a })).ok, false);
    assert.equal(JSON.parse(readFileSync(path.join(a, "nastavitve.json"), "utf8")).mapa, d);
  } finally { rmSync(k, { recursive: true, force: true }); }
});

it("mapa Line samo z line.json in auth.json se sprejme", async () => {
  const k = mkdtempSync(path.join(tmpdir(), "lina-selitev-"));
  try {
    const [a, b] = ["a", "b"].map((x) => path.join(k, x));
    mkdirSync(a); mkdirSync(b);
    writeFileSync(path.join(a, "line.json"), "{}");
    writeFileSync(path.join(b, "auth.json"), "{}");
    const izid = await moveDataDir(a, { from: b, configDir: path.join(k, "n") });
    assert.equal(izid.ok, true, izid.razlog);
  } finally { rmSync(k, { recursive: true, force: true }); }
});
