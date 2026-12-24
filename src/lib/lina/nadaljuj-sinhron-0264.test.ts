/** »Nadaljuj« starejsega pogovora: sinhronizacija s telefonom njegovih sporocil ne odnese iz pogovora na racunalniku. Podatki so izmisljeni. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, it } from "node:test";
import { MEJA_SPOROCIL, asistentZgodovina, dodajVPogovorZaPreizkus, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { nadaljujArhiviranPogovor, novPogovor, seznamPogovorov } from "./pogovori-arhiv.server.ts";
import { ZMOZNOST_PODATEK, izmenjajSinhron } from "./sinhron-telefon.server.ts";
import { zapriVseSpominBaze } from "./spomin-baza.server.ts";
import { ARHIV_POGOVORA } from "./spomin-pogovor.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-nadaljuj-"));
after(() => zapriVseSpominBaze());
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const priprava = async () => { const dir = await mkdtemp(path.join(KOREN, "d-")); return { dir, token: await setupOwner("geslo-nadaljuj-1234", dir) }; };
const ob = (s: number) => new Date(Date.parse("2026-12-20T10:00:00.000Z") + s * 1000).toISOString();
const par = (v: string, o: string, s: number): SporociloAsistenta[] => [{ vloga: "lastnik", besedilo: v, cas: ob(s) }, { vloga: "lina", besedilo: o, cas: ob(s + 4) }];
const besedila = async (token: string, dir: string) => (await asistentZgodovina(token, dir)).map((x) => x.besedilo);
const telefon = (dir: string, pogovor: SporociloAsistenta[] = []) => izmenjajSinhron({ rev: 0, klici: [], pogovor, navodila: null }, dir);

it("nadaljevan starejsi pogovor ostane cel, vmesni se s telefona ne vrne, novo s telefona pride", async () => {
  const { dir, token } = await priprava();
  const [prvi, drugi] = [par("Prvi pogovor", "Prvi odgovor", 0), par("Drugi pogovor", "Drugi odgovor", 1000)];
  await dodajVPogovorZaPreizkus(dir, prvi, false, null);
  await telefon(dir);
  const a = (await novPogovor(token, dir)).id;
  await dodajVPogovorZaPreizkus(dir, drugi, false, null);
  await telefon(dir);
  assert.equal((await nadaljujArhiviranPogovor(token, a, dir)).ok, true);
  const naTelefonu = [...prvi, ...drugi].map(({ vloga, besedilo, cas }) => ({ vloga, besedilo, cas }));
  await telefon(dir, naTelefonu);
  assert.deepEqual(await besedila(token, dir), ["Prvi pogovor", "Prvi odgovor"]);
  assert.equal((await asistentZgodovina(token, dir))[1]!.zasebno, false, "zapis ostane natanko, kot je bil");
  assert.equal(existsSync(path.join(dir, ARHIV_POGOVORA)), false, "nic ni slo med odrezana sporocila");
  await dodajVPogovorZaPreizkus(dir, par("Nadaljevanje", "Seveda", 2000), false, null);
  await telefon(dir, [...naTelefonu, ...par("Novo s telefona", "Prav", 3000).map(({ vloga, besedilo, cas }) => ({ vloga, besedilo, cas }))]);
  assert.deepEqual(await besedila(token, dir), ["Prvi pogovor", "Prvi odgovor", "Nadaljevanje", "Seveda", "Novo s telefona", "Prav"]);
  await novPogovor(token, dir);
  assert.deepEqual((await seznamPogovorov(token, dir)).map((p) => p.naslov).sort(), ["Drugi pogovor", "Prvi pogovor"]);
});

it("meja dolzine velja za cel nadaljevan pogovor: odrezejo se najstarejsa sporocila in gredo v trajni arhiv", async () => {
  const { dir, token } = await priprava();
  const star = Array.from({ length: MEJA_SPOROCIL }, (_, i): SporociloAsistenta => ({ vloga: "lina", besedilo: `staro ${i}`, cas: ob(i) }));
  writeFileSync(path.join(dir, "asistent.json"), JSON.stringify(star));
  const a = (await novPogovor(token, dir)).id;
  await dodajVPogovorZaPreizkus(dir, par("Vmesni", "Prav", 5000), false, null);
  await nadaljujArhiviranPogovor(token, a, dir);
  await telefon(dir, par("Novo s telefona", "Prav", 6000).map(({ vloga, besedilo, cas }) => ({ vloga, besedilo, cas })));
  const b = await besedila(token, dir);
  assert.deepEqual([b.length, b[0], b.at(-2)], [MEJA_SPOROCIL, "staro 2", "Novo s telefona"]);
  assert.equal(existsSync(path.join(dir, ARHIV_POGOVORA)), true);
});

it("zasebno v nadaljevanem delu velja za nove odgovore s telefona; navaden pogovor ostane navaden (pogovor in spomin)", async () => {
  for (const [zasebno, podatek] of [[true, false], [false, false], [false, true]]) {
    const { dir, token } = await priprava();
    await dodajVPogovorZaPreizkus(dir, par("Prvo vprasanje", "Prvi odgovor", 0), zasebno, null);
    const a = (await novPogovor(token, dir)).id;
    await dodajVPogovorZaPreizkus(dir, par("Vmesni", "Prav", 1000), false, null);
    await nadaljujArhiviranPogovor(token, a, dir);
    const zahteva = { rev: 0, klici: [], navodila: null, zmoznosti: [ZMOZNOST_PODATEK] };
    await izmenjajSinhron({ ...zahteva, pogovor: [] }, dir);
    const cas = (s: number) => new Date(Date.now() + s * 1000).toISOString();
    await izmenjajSinhron({ ...zahteva, pogovor: [{ vloga: "lastnik", besedilo: "Povzemi", cas: cas(5) }, { vloga: "lina", besedilo: "Povzetek", cas: cas(9), ...(podatek ? { podatek: true as const } : {}) }] }, dir);
    const zadnje = (await asistentZgodovina(token, dir)).at(-1)!;
    assert.deepEqual([zadnje.besedilo, zadnje.zasebno], ["Povzetek", zasebno || podatek ? undefined : false]);
    zapriVseSpominBaze();
    const db = new DatabaseSync(path.join(dir, "spomin.sqlite"));
    try {
      assert.deepEqual((db.prepare("SELECT besedilo, navadno FROM obrati ORDER BY id").all() as { besedilo: string; navadno: number }[]).map((r) => `${r.besedilo}|${r.navadno}`), zasebno || podatek ? ["Povzemi|0", "Povzetek|0"] : ["Povzemi|1", "Povzetek|1"]);
    } finally { db.close(); }
  }
});
