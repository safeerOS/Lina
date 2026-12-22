/**
 * Iskanje FTS5 z dodatnim pogojem (seja, projekt, tema): SQLite brez statistik zacne pri indeksu pogoja in za VSAKO vrstico znova pozene celo
 * iskanje (22. 12. 2026 izmerjeno: 1000 obratov 1171 ms, z vsiljenim vrstnim redom 4 ms, isti zadetki). Preizkus bere nacrt prave poizvedbe.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, it } from "node:test";
import { isciZnanje, naucilSeJe } from "./samoucenje-baza.server.ts";
import { isci, zapisiObrat, zapriVseSpominBaze } from "./spomin-baza.server.ts";
import { isciOpazanja, zapisiOpazanjeNaloge } from "./spomin-nalog.server.ts";
import type { OpazanjeVnos } from "./spomin-nalog.ts";

const mape: string[] = [];
const pravi = DatabaseSync.prototype.prepare;
afterEach(async () => {
  DatabaseSync.prototype.prepare = pravi;
  zapriVseSpominBaze();
  await Promise.all(mape.splice(0).map((m) => rm(m, { recursive: true, force: true })));
});
const mapa = async () => {
  const m = await mkdtemp(path.join(tmpdir(), "lina-nacrt-"));
  mape.push(m);
  return m;
};

/** Prva stopnja nacrta vsake poizvedbe z MATCH, ki jo izvede `klic`. */
async function prveStopnje(klic: () => Promise<unknown[]>): Promise<{ stopnje: string[]; zadetkov: number }> {
  const stopnje: string[] = [];
  DatabaseSync.prototype.prepare = function (this: DatabaseSync, sql: string) {
    if (/ MATCH \?/.test(sql)) {
      const p = pravi.call(this, `EXPLAIN QUERY PLAN ${sql}`);
      const n = (sql.match(/\?/g) ?? []).length;
      stopnje.push((p.all(...Array.from({ length: n }, (_, i) => (i === n - 1 ? 5 : '"x"'))) as { detail: string }[])[0]!.detail);
    }
    return pravi.call(this, sql);
  } as typeof pravi;
  const zadetkov = (await klic()).length;
  return { stopnje, zadetkov };
}

const NAJPREJ_ISKANJE = /^SCAN (?:f|\w+_fts) VIRTUAL TABLE/;

it("spomin pogovorov: iskanje v seji zacne pri FTS, ne pri vseh obratih seje", async () => {
  const dir = await mapa();
  await zapisiObrat({ seja: "asistent", vloga: "uporabnik", besedilo: "Kuhinja za Ano stane 4200 EUR.", cas: new Date() }, { dir });
  const r = await prveStopnje(() => isci("kuhinja Ana", 5, { dir, seja: "asistent", katerakoli: true }));
  assert.equal(r.zadetkov, 1);
  assert.equal(r.stopnje.length, 1);
  assert.match(r.stopnje[0]!, NAJPREJ_ISKANJE);
});

it("spomin nalog: iskanje v projektu zacne pri FTS", async () => {
  const dir = await mapa();
  const vnos = { nalogaId: "n1", projekt: dir, naslov: "Izracun kuhinje", kajNarejeno: "Sesteto 4200 EUR", odlocitve: "", datoteke: [], odprto: "", cas: Date.now() } satisfies OpazanjeVnos;
  const z = await zapisiOpazanjeNaloge(dir, vnos, { vklopljen: true });
  assert.equal(z.zapisano, true, JSON.stringify(z));
  const r = await prveStopnje(() => isciOpazanja(dir, dir, "izracun kuhinje", { vklopljen: true }));
  assert.equal(r.zadetkov, 1);
  assert.match(r.stopnje[0]!, NAJPREJ_ISKANJE);
});

it("naucena tema: iskanje v temi zacne pri FTS", async () => {
  const dir = await mapa();
  await naucilSeJe("kuhanje", [{ naslov: "Riz", besedilo: "Riz kuhamo v dvakratni kolicini vode petnajst minut.", url: "https://primer.si/riz" }], { dir, vklopljen: true });
  const r = await prveStopnje(() => isciZnanje("kako skuham riz", { dir, vklopljen: true, tema: "kuhanje" }));
  assert.equal(r.zadetkov, 1);
  assert.match(r.stopnje[0]!, NAJPREJ_ISKANJE);
});
