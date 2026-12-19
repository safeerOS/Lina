// Harness² (google-research/harness2, Apache-2.0, --dry-run; samo zamisel): predogled analize nic ne zapise in pokaze tocno to,
// kar bi analiza nato zapisala.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { idVescine } from "./izkusnje-analiza.ts";
import { dodajIzkusnjo, dodajUporabe, type ZapisIzkusnje } from "./izkusnje-zapis.server.ts";
import { analiziraj, NASTAVITVE_UCENJA_IZKUSENJ, nastaviUcenjeIzkusenj, predogledAnalize } from "./ucenje-izkusenj.server.ts";

const O = { register: new Set(["isci", "beri", "pisi"]), zahtevaPotrditev: new Set<string>() };
const zapis = (cas: number, veriga: string[], uspeh: boolean): ZapisIzkusnje => ({
  cas, naloga: `o-${cas.toString(16).padStart(16, "0")}`, tip: "programiranje", stopnja: "zahtevno", mozgani: "neznano", veriga, izid: uspeh ? "uspeh" : "neuspeh",
  razlog: uspeh ? "dosezeno" : "koraki", koraki: 3, ms: 1, zetoni: 1, cena: 1, jezik: "sl", znanje: 0, okuzeno: 0, kandidat: "", krak: "",
});

test("predogled ne zapise nicesar in pokaze tocno to, kar analiza nato zapise", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-h2-predogled-"));
  try {
    await nastaviUcenjeIzkusenj(true, dir);
    for (let i = 0; i < 20; i++) await dodajIzkusnjo(zapis(i, ["isci", "beri"], i < 19), { dir });
    for (let i = 20; i < 40; i++) await dodajIzkusnjo(zapis(i, ["pisi"], i < 24), { dir });
    const datoteka = path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ);
    const prej = await readFile(datoteka);
    const p = await predogledAnalize(dir, O, 1000);
    assert.deepEqual(await readFile(datoteka), prej, "predogled je spremenil datoteko stanja");
    assert.ok(p.spremembe.length >= 1);
    const nova = p.spremembe.find((s) => s.prej === null)!;
    assert.equal(nova.potem, "preizkus");
    assert.equal(nova.razlicicaPrej, 0);
    const s = await analiziraj(dir, O, 1000);
    assert.deepEqual(s, p.stanje);
    assert.deepEqual((await predogledAnalize(dir, O, 1000)).spremembe, [], "po analizi predogled ne pokaze vec iste spremembe");
    // A/B kandidata na novih nalogah: predogled pokaze prehod preizkus -> sprejeta pri isti razlicici
    for (let i = 40; i < 80; i++) await dodajIzkusnjo({ ...zapis(i, ["isci", "beri"], i < 60 ? i < 58 : i < 66), kandidat: nova.id, krak: i < 60 ? "z" : "brez" }, { dir });
    const ab = (await predogledAnalize(dir, O, 2000)).spremembe.find((x) => x.id === nova.id);
    assert.deepEqual(ab && { prej: ab.prej, potem: ab.potem, r: ab.razlicicaPotem }, { prej: "preizkus", potem: "sprejeta", r: 1 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("predogled ob izklopljenem ucenju: brez sprememb", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-h2-predogled-"));
  try {
    await nastaviUcenjeIzkusenj(false, dir);
    for (let i = 0; i < 40; i++) await dodajIzkusnjo(zapis(i, i < 20 ? ["isci"] : ["pisi"], i < 20), { dir });
    assert.deepEqual((await predogledAnalize(dir, O, 1000)).spremembe, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("predogled z lokalnim modelom in kalibracijo: nic zapisano, analiza zapise tocno predogled", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-h2-predogled-"));
  try {
    const id = idVescine("veriga", "programiranje", "isci>beri");
    const datoteka = path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ);
    await writeFile(datoteka, JSON.stringify({ vklopljen: true, vescine: [{ id, vrsta: "veriga", tip: "programiranje", veriga: ["isci", "beri"], stanje: "sprejeta", ustvarjena: 1, odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 } }] }));
    // dovolj zapisov z znanimi mozgani za lokalni model (MIN_UCNIH + MIN_ZADRZANIH = 450)
    for (let i = 0; i < 460; i++) await dodajIzkusnjo({ ...zapis(i, ["pisi"], i % 3 !== 0), mozgani: i % 2 ? "gemini|gemini-2.5-pro" : "gemini|gemini-2.5-flash" }, { dir });
    // uporabe sprejete vescine s pogostim neuspehom »koraki«: kalibracija predlaga razlicico z opozorilom
    const uporabe = Array.from({ length: 20 }, (_, i) => ({ cas: 1_700_000_000_000 + i, vir: "orkestrator" as const, skil: id, razlicica: 1, naloga: "", izid: (i < 10 ? "neuspeh" : "uspeh") as ZapisIzkusnje["izid"], popravek: 0 as const, razveljavitev: 0 as const, krak: "" as const, razlog: i < 10 ? "koraki" : "dosezeno" }));
    assert.equal(await dodajUporabe(uporabe, { dir }), true);
    const prej = await readFile(datoteka);
    const zdaj = 1_800_000_000_000;
    const p = await predogledAnalize(dir, O, zdaj);
    assert.deepEqual(await readFile(datoteka), prej, "predogled je spremenil datoteko stanja");
    assert.ok(p.stanje.model, "predogled je izracunal lokalni model");
    assert.ok(p.spremembe.some((x) => x.id === id && x.poskus), "predogled pokaze predlog kalibracije");
    assert.deepEqual(await analiziraj(dir, O, zdaj), p.stanje);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
