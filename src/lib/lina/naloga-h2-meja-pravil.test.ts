// Harness² (google-research/harness2, Apache-2.0, tree.py always_on_max; samo zamisel): trajno vstavljeno besedilo ima mejo.
// Potrjena pravila iz popravkov gredo v VSAKO sporocilo asistentke; nad mejo gredo najnovejsa, izpadla lastnik vidi na kartici.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { izberiTrajnaPravila, NAJVEC_ZNAKOV_TRAJNIH_PRAVIL } from "./trajna-pravila-meja.ts";
import { odsekPravilIzPopravkov, POPRAVKI_DATOTEKA, preberiStanjePopravkov } from "./ucenje-popravkov.server.ts";
import { oblikujTrajnaPravila, POPRAVKI_NAJVEC_PRAVIL, POPRAVKI_NAJVEC_ZNAKOV_PRAVILA, type ShranjenoPravilo } from "./ucenje-popravkov.ts";

const pravilo = (i: number, dolzina = 290): ShranjenoPravilo => ({ id: `p${i}`, besedilo: `Pravilo ${String(i).padStart(2, "0")} ${"x".repeat(dolzina)}`.slice(0, dolzina), ustvarjeno: "2026-12-18T00:00:00Z" });

test("meja je manjsa od najvecjega mogocega (50 x 300 znakov)", () => {
  assert.ok(NAJVEC_ZNAKOV_TRAJNIH_PRAVIL < POPRAVKI_NAJVEC_PRAVIL * POPRAVKI_NAJVEC_ZNAKOV_PRAVILA);
});

test("pod mejo: vsa pravila v navodilu, nic izpadlo", () => {
  const p = [pravilo(1), pravilo(2)];
  const r = izberiTrajnaPravila(p);
  assert.deepEqual(r.izpadla, []);
  assert.deepEqual(r.vNavodilu.map((x) => x.id), ["p1", "p2"]);
});

test("nad mejo: najnovejsa ostanejo v izvirnem vrstnem redu, izpadla so nasteta, nobeno ne izgine tiho", () => {
  const p = Array.from({ length: POPRAVKI_NAJVEC_PRAVIL }, (_, i) => pravilo(i));
  const r = izberiTrajnaPravila(p);
  assert.ok(r.izpadla.length > 0);
  assert.equal(r.vNavodilu.length + r.izpadla.length, p.length);
  assert.ok(r.vNavodilu.reduce((n, x) => n + x.besedilo.length, 0) <= NAJVEC_ZNAKOV_TRAJNIH_PRAVIL);
  assert.equal(r.vNavodilu.at(-1)!.id, `p${POPRAVKI_NAJVEC_PRAVIL - 1}`, "najnovejse pravilo je v navodilu");
  assert.ok(r.izpadla.includes("p0"), "najstarejse je izpadlo");
  const ids = r.vNavodilu.map((x) => x.id);
  assert.deepEqual(ids, [...ids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))));
});

test("oblikujTrajnaPravila spostuje mejo", () => {
  const blok = oblikujTrajnaPravila(Array.from({ length: POPRAVKI_NAJVEC_PRAVIL }, (_, i) => pravilo(i)));
  assert.ok(blok.length <= NAJVEC_ZNAKOV_TRAJNIH_PRAVIL + 400, `odsek je dolg ${blok.length}`);
  assert.ok(blok.includes(`Pravilo ${POPRAVKI_NAJVEC_PRAVIL - 1}`));
  assert.ok(!blok.includes("Pravilo 00 "));
});

test("dolgo pravilo, ki ne gre vec, ne izrine krajsega starejsega, ki se gre (preskok, ne konec)", () => {
  const p = [pravilo(99, 20), ...Array.from({ length: 13 }, (_, i) => pravilo(i)), pravilo(98, 280)];
  const r = izberiTrajnaPravila(p);
  assert.ok(r.izpadla.length > 0);
  assert.ok(r.vNavodilu.some((x) => x.id === "p99"));
});

test("streznik vrne izpadla po istem merilu kot navodilo (meja, skrivnost); kartica jih ne racuna sama", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-h2-pravila-"));
  try {
    const skrivnost = { id: "skr", besedilo: "Moje geslo je mojamacka123", ustvarjeno: "2026-12-18T00:00:00Z" };
    const pravila = [...Array.from({ length: POPRAVKI_NAJVEC_PRAVIL - 1 }, (_, i) => pravilo(i)), skrivnost];
    await writeFile(path.join(dir, POPRAVKI_DATOTEKA), JSON.stringify({ vklopljen: true, kandidati: [], pravila }));
    const s = await preberiStanjePopravkov(dir);
    const odsek = await odsekPravilIzPopravkov(dir);
    assert.ok(s.izpadla!.includes("skr"), "skrivnost ni v navodilu in je oznacena");
    assert.ok(s.izpadla!.includes("p0"));
    for (const id of s.izpadla!) if (id !== "skr") assert.ok(!odsek.includes(`Pravilo ${id.slice(1).padStart(2, "0")} `), id);
    for (const p of pravila) if (!s.izpadla!.includes(p.id)) assert.ok(odsek.includes(`Pravilo ${p.id.slice(1).padStart(2, "0")} `), p.id);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
