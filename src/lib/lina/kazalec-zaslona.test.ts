/** Kazalec $XDG_RUNTIME_DIR/lina/linin-zaslon.pot: Safeer Link po njem najde mapo podatkov Line (dogovor s sejo Linux 17. 12. 2026). */
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { odstraniKazalecZaslona, zapisiKazalecZaslona } from "./kazalec-zaslona.server.ts";

test("kazalec: ena vrstica z absolutno potjo, datoteka 600, mapa 700; odstrani samo svoj kazalec", () => {
  const run = mkdtempSync(path.join(tmpdir(), "lina-run-"));
  try {
    assert.equal(zapisiKazalecZaslona("/podatki/lina", run), true);
    const f = path.join(run, "lina", "linin-zaslon.pot");
    assert.equal(readFileSync(f, "utf8"), "/podatki/lina\n");
    assert.equal(lstatSync(f).mode & 0o777, 0o600);
    assert.equal(lstatSync(path.join(run, "lina")).mode & 0o777, 0o700);
    // tuj kazalec (druga mapa) ostane
    odstraniKazalecZaslona("/druga/mapa", run);
    assert.ok(existsSync(f));
    odstraniKazalecZaslona("/podatki/lina", run);
    assert.ok(!existsSync(f));
    // relativna pot ali brez XDG_RUNTIME_DIR: nič
    assert.equal(zapisiKazalecZaslona("relativna", run), false);
    assert.equal(zapisiKazalecZaslona("/podatki/lina", ""), false);
    assert.equal(zapisiKazalecZaslona("/podatki/lina", "relativno"), false);
  } finally { rmSync(run, { recursive: true, force: true }); }
});

test("kazalec: mapa lina kot simbolna povezava ali s preširokimi pravicami se ne uporabi", () => {
  const run = mkdtempSync(path.join(tmpdir(), "lina-run-"));
  const drugam = mkdtempSync(path.join(tmpdir(), "lina-drugam-"));
  try {
    symlinkSync(drugam, path.join(run, "lina"));
    assert.equal(zapisiKazalecZaslona("/podatki/lina", run), false);
    assert.ok(!existsSync(path.join(drugam, "linin-zaslon.pot")));
    rmSync(path.join(run, "lina"));
    mkdirSync(path.join(run, "lina"), { mode: 0o777 });
    writeFileSync(path.join(run, "lina", "x"), "");
    assert.equal(zapisiKazalecZaslona("/podatki/lina", run), true); // pravice se popravijo na 700
    assert.equal(lstatSync(path.join(run, "lina")).mode & 0o777, 0o700);
  } finally { rmSync(run, { recursive: true, force: true }); rmSync(drugam, { recursive: true, force: true }); }
});
