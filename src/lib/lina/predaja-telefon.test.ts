/**
 * Predaja nalog telefon-računalnik (lastnik 6. 12. 2026: en vir resnice, jasno lastništvo): naloga s telefona nosi v podpisanem zapisu
 * napravo in id zahteve, zato se telefon po ponovnem zagonu Line znova priklopi na isto nalogo (prej je bila povezava samo v pomnilniku).
 */
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Dogodek } from "./asistent.server.ts";
import { IzvajalecOrkestrator } from "./izvajalec-orkestrator.server.ts";
import { orkestrator } from "./orkestrator.server.ts";

const ZAHTEVA = "abcdefghijklmnopqrstuv12";
const NAPRAVA = "naprava-1";

async function zMapo(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-predaja-"));
  const prej = process.env.LINA_DATA;
  process.env.LINA_DATA = dir;
  try { await fn(dir); } finally {
    if (prej === undefined) delete process.env.LINA_DATA; else process.env.LINA_DATA = prej;
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}
const pocakaj = async (pogoj: () => boolean) => { for (let i = 0; i < 200 && !pogoj(); i += 1) await new Promise((r) => setTimeout(r, 20)); };

test("izvor naloge se zapiše in prebere; neveljaven izvor se ne shrani", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    assert.deepEqual((await o.preberi(s.id))!.izvor, { naprava: NAPRAVA, zahteva: ZAHTEVA });
    assert.notEqual((await o.preberi(s.id))!.nepreverjeno, true);
    for (const izvor of [{ naprava: NAPRAVA, zahteva: "kratek" }, { naprava: "", zahteva: ZAHTEVA }, { naprava: "a b", zahteva: ZAHTEVA }, { zahteva: ZAHTEVA }]) {
      assert.equal((await o.nova({ cilj: "Naredi b.txt", izvor: izvor as never })).izvor, undefined, JSON.stringify(izvor));
    }
  });
});

test("ponovni priklop: samo ista naprava z istim id zahteve; telefon dobi obvestilo in izid", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    await o.ustavi(s.id);
    // nov izvajalec = stanje po ponovnem zagonu Line (povezava v pomnilniku je izgubljena)
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    const dogodki: Dogodek[] = [];
    assert.equal(await izv.obnovi(ZAHTEVA, "naprava-2", (d) => void dogodki.push(d)), false, "druga naprava");
    assert.equal(await izv.obnovi("zzzzzzzzzzzzzzzzzzzzzz99", NAPRAVA, (d) => void dogodki.push(d)), false, "drug id");
    assert.equal(dogodki.length, 0);
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void dogodki.push(d)), true);
    await pocakaj(() => dogodki.some((d) => d.vrsta === "izid"));
    assert.deepEqual(dogodki[0], { vrsta: "stanje", besedilo: "Lina se je znova zagnala; spremljanje naloge se nadaljuje.", tek: s.id });
    assert.deepEqual(dogodki.filter((d) => d.vrsta === "izid").map((d) => d.vrsta === "izid" && d.ok), [false]);
    assert.equal(dogodki.filter((d) => d.vrsta === "stanje").length, 1, "stari dogodki naloge se ne ponovijo");
  });
});

test("ponovni priklop: spremenjen (nepodpisan) zapis naloge se ne priklopi", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    const pot = path.join(dir, "orkestrator", `${s.id}.json`);
    const zapis = await readFile(pot, "utf8");
    assert.ok(zapis.includes(NAPRAVA));
    await writeFile(pot, zapis.replace(NAPRAVA, "naprava-9"));
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    assert.equal(await izv.obnovi(ZAHTEVA, "naprava-9", () => undefined), false);
    // podtaknjen zapis BREZ podpisa je viden samo za branje (nepreverjeno): tudi ta se ne priklopi
    const { podpis: _p, ...brezPodpisa } = JSON.parse(zapis) as Record<string, unknown>;
    assert.ok(_p, "zapis ima podpis");
    await writeFile(pot, JSON.stringify(brezPodpisa));
    const viden = (await orkestrator(dir).seznam()).find((x) => x.id === s.id);
    assert.equal(viden?.nepreverjeno, true, "kontrola: nepodpisan zapis je v seznamu kot nepreverjen");
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, () => undefined), false);
  });
});

test("ista naprava odda isti id zahteve znova (ponovitev po ponovnem zagonu): ena naloga, telefon dobi njen izid", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    await o.ustavi(s.id);
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    const dogodki: Dogodek[] = [];
    await izv.zacni({ id: ZAHTEVA, besedilo: "Naredi a.txt", posiljatelj: NAPRAVA, izvor: "asistent" }, (d) => void dogodki.push(d));
    await pocakaj(() => dogodki.some((d) => d.vrsta === "izid"));
    assert.equal(dogodki.filter((d) => d.vrsta === "izid").length, 1);
    assert.deepEqual((await o.seznam()).map((x) => x.id), [s.id], "druga naloga ni nastala");
  });
});

test("živa naloga, ki jo je strežnik pozabil: dogodki gredo novemu poslušalcu, en časovnik; tuja naprava je ne preveže", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    const prvi: Dogodek[] = [];
    const drugi: Dogodek[] = [];
    const [a, b] = await Promise.all([izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void prvi.push(d)), izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void prvi.push(d))]);
    assert.deepEqual([a, b], [true, true]);
    assert.equal(prvi.filter((d) => d.vrsta === "stanje").length, 1, "sočasna klica: en priklop");
    assert.equal(await izv.obnovi(ZAHTEVA, "naprava-2", (d) => void drugi.push(d)), false);
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void drugi.push(d)), true);
    await o.ustavi(s.id);
    await pocakaj(() => drugi.some((d) => d.vrsta === "izid"));
    assert.equal(drugi.filter((d) => d.vrsta === "izid").length, 1, "en časovnik = en izid");
    assert.equal(prvi.filter((d) => d.vrsta === "izid").length, 0, "stari poslušalec izida ne dobi");
  });
});

test("med spremljanjem zamenjan (nepodpisan) zapis ne da telefonu ponarejenega izida", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    const dogodki: Dogodek[] = [];
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void dogodki.push(d)), true);
    const pot = path.join(dir, "orkestrator", `${s.id}.json`);
    const { podpis: _p, ...zapis } = JSON.parse(await readFile(pot, "utf8")) as Record<string, unknown>;
    await writeFile(pot, JSON.stringify({ ...zapis, faza: "koncano", razlog: "merilo", odgovor: "PONAREJENO" }));
    const viden = await o.preberi(s.id);
    assert.deepEqual([viden?.nepreverjeno, viden?.faza], [true, "koncano"], "kontrola: ponarejen zapis se prebere kot končan in nepreverjen");
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(dogodki.filter((d) => d.vrsta === "izid").length, 0, "ne takoj: kratek izpad branja ni konec");
    await pocakaj(() => dogodki.some((d) => d.vrsta === "izid"));
    assert.deepEqual(dogodki.filter((d) => d.vrsta === "izid"), [{ vrsta: "izid", ok: false, besedilo: "Zapis naloge na računalniku ni več veljaven; stanje preveri na računalniku." }]);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(dogodki.filter((d) => d.vrsta === "izid").length, 1, "časovnik je ustavljen");
    // spremljanje je odnehalo: ista naprava se lahko znova priklopi šele na veljaven zapis (tega ni)
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, () => undefined), false);
  });
});

test("prevezava žive naloge, ki čaka lastnika: novi poslušalec dobi vprašanje znova", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    const caka = await o.prevzemi(s.id);
    assert.equal(caka.faza, "caka-lastnika");
    assert.ok(caka.cakanje?.vprasanje, "kontrola: naloga ima vprašanje za lastnika");
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    const prvi: Dogodek[] = [];
    const drugi: Dogodek[] = [];
    const jeVprasanje = (d: Dogodek) => d.vrsta === "stanje" && d.tip === "vprasanje";
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void prvi.push(d)), true);
    await pocakaj(() => prvi.some(jeVprasanje));
    assert.equal(prvi.filter(jeVprasanje).length, 1);
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void drugi.push(d)), true);
    await pocakaj(() => drugi.some(jeVprasanje));
    assert.equal(drugi.filter(jeVprasanje).length, 1);
    await izv.ustavi(ZAHTEVA);
  });
});

test("oddaja z id žive naloge druge naprave ne prepiše njenega spremljanja; napaka branja zapisov ni »ni naloge«", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Naredi a.txt", izvor: { naprava: NAPRAVA, zahteva: ZAHTEVA } });
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, () => undefined), true);
    await assert.rejects(izv.zacni({ id: ZAHTEVA, besedilo: "Naredi b.txt", posiljatelj: "naprava-2", izvor: "asistent" }, () => undefined), /ze tece/);
    assert.deepEqual((await o.seznam()).map((x) => x.id), [s.id]);
    await izv.ustavi(ZAHTEVA);
    const pokvarjen = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    const izvirni = o.seznam;
    o.seznam = async () => { throw new Error("EIO"); };
    try {
      await assert.rejects(pokvarjen.obnovi(ZAHTEVA, NAPRAVA, () => undefined), /EIO/);
      await assert.rejects(pokvarjen.zacni({ id: ZAHTEVA, besedilo: "Naredi a.txt", posiljatelj: NAPRAVA, izvor: "asistent" }, () => undefined), /EIO/);
    } finally { o.seznam = izvirni; }
    assert.deepEqual((await o.seznam()).map((x) => x.id), [s.id], "ob napaki branja druga naloga ne nastane");
  });
});

test("napaka zanke po prevezavi poslušalca pride trenutnemu poslušalcu", async () => {
  await zMapo(async (dir) => {
    const o = orkestrator(dir) as unknown as { teci: () => Promise<void> };
    o.teci = async () => { await new Promise((r) => setTimeout(r, 150)); throw new Error("zanka"); };
    const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 20 });
    const stari: Dogodek[] = [];
    const novi: Dogodek[] = [];
    await izv.zacni({ id: ZAHTEVA, posiljatelj: NAPRAVA, besedilo: "naloga" } as never, (d) => void stari.push(d));
    assert.equal(await izv.obnovi(ZAHTEVA, NAPRAVA, (d) => void novi.push(d)), true);
    await pocakaj(() => novi.some((d) => d.vrsta === "izid") || stari.some((d) => d.vrsta === "izid"));
    assert.equal(stari.some((d) => d.vrsta === "izid"), false);
    assert.deepEqual(novi.filter((d) => d.vrsta === "izid").map((d) => d.vrsta === "izid" && d.besedilo), ["Napaka orkestratorja: zanka"]);
  });
});
