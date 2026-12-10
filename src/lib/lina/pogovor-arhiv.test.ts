/**
 * Pregled racunalnika (faza 3, 9. 12. 2026): rez pogovora na MEJA_SPOROCIL ne sme trajno izbrisati dogovorov. Odrezana sporocila gredo
 * pred rezom v arhiv (asistent-arhiv.jsonl, 0600, samo dopisovanje); izbris spomina pocisti tudi arhiv. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { MEJA_SPOROCIL, dodajSporociloLine, asistentZgodovina } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ARHIV_POGOVORA, arhivirajIzpadla, izbrisiSpominPogovorov } from "./spomin-pogovor.server.ts";

const vrstice = (pot: string) => readFileSync(pot, "utf8").trim().split("\n").filter(Boolean).map((v) => JSON.parse(v) as { besedilo: string });

describe("pogovor: rez ne izgubi sporocil", () => {
  it("sporocila nad mejo so v arhivu po vrstnem redu, arhiv je 0600; izbris spomina ga pocisti", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-arhiv-"));
    try {
      const token = await setupOwner("geslo-arhiv-1234", dir);
      for (let i = 0; i < MEJA_SPOROCIL + 3; i++) await dodajSporociloLine(dir, `dogovor ${i}`);
      const zgodovina = await asistentZgodovina(token, dir);
      assert.equal(zgodovina.length, MEJA_SPOROCIL);
      assert.equal(zgodovina[0]!.besedilo, "dogovor 3");
      const pot = path.join(dir, ARHIV_POGOVORA);
      assert.deepEqual(vrstice(pot).map((x) => x.besedilo), ["dogovor 0", "dogovor 1", "dogovor 2"]);
      assert.equal(statSync(pot).mode & 0o777, 0o600);
      await izbrisiSpominPogovorov(token, dir);
      assert.equal(existsSync(pot), false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("sporocila z ISTIM casom (ista milisekunda) se ne izgubijo: arhivira se tocno toliko starih, kolikor jih odpade", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-arhiv-"));
    try {
      const cas = "2026-12-09T10:00:00.000Z";
      const prej = ["a", "b", "c", "d", "e"].map((besedilo) => ({ vloga: "lina", cas, besedilo }));
      await arhivirajIzpadla(dir, prej, prej.slice(-2));
      assert.deepEqual(vrstice(path.join(dir, ARHIV_POGOVORA)).map((x) => x.besedilo), ["a", "b", "c"]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("sporocili z isto vlogo in casom, a razlicnim besedilom, nista isti: drugo ne prekrije prvega (N8)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-arhiv-"));
    try {
      const cas = "2026-12-09T10:00:00.000Z";
      const a = { vloga: "lina", cas, besedilo: "dogovor A" };
      const b = { vloga: "lina", cas, besedilo: "dogovor B" };
      await arhivirajIzpadla(dir, [a], [b]);
      assert.deepEqual(vrstice(path.join(dir, ARHIV_POGOVORA)).map((x) => x.besedilo), ["dogovor A"]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("ce arhiv ne uspe, se pogovor ne obreze in obrat ne propade", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-arhiv-"));
    try {
      const token = await setupOwner("geslo-arhiv-1234", dir);
      mkdirSync(path.join(dir, ARHIV_POGOVORA)); // dopisovanje v mapo ne uspe
      for (let i = 0; i < MEJA_SPOROCIL + 2; i++) await dodajSporociloLine(dir, `dogovor ${i}`);
      const zgodovina = await asistentZgodovina(token, dir);
      assert.equal(zgodovina.length, MEJA_SPOROCIL + 2);
      assert.equal(zgodovina[0]!.besedilo, "dogovor 0");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("pogovor: pokvarjen asistent.json gre v karanteno", () => {
  it("dodajSporociloLine ne pobrise zgodovine, pokvarjena vsebina ostane v .pokvarjen (N3)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-arhiv-"));
    try {
      const token = await setupOwner("geslo-arhiv-1234", dir);
      writeFileSync(path.join(dir, "asistent.json"), "{pokvarjeno", "utf8");
      await dodajSporociloLine(dir, "novo sporocilo");
      const pokvarjen = path.join(dir, "asistent.json.pokvarjen");
      assert.equal(existsSync(pokvarjen), true, "pokvarjena datoteka ni sla v karanteno");
      assert.equal(readFileSync(pokvarjen, "utf8"), "{pokvarjeno");
      assert.deepEqual((await asistentZgodovina(token, dir)).map((s) => s.besedilo), ["novo sporocilo"]);
      await dodajSporociloLine(dir, "se eno");
      assert.deepEqual((await asistentZgodovina(token, dir)).map((s) => s.besedilo), ["novo sporocilo", "se eno"]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
