/** G4 in G5 (0.2.64): hrup na liniji, prekinitev z govorom, govor med razmisljanjem. Sinteticen zvok 16 kHz, brez naprave. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { prikljucekLokalni } from "./telefon-lokalni.ts";
import { ocistiZaPrepis } from "./telefon-zagon.server.ts";
import { nalozRnnoise } from "../zvok-rnnoise.server.ts";
import { nastaviCiscenjeKlicev } from "../zvok-ciscenje.server.ts";
import { setupOwner } from "../auth.server.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const spi = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Ponovljiv sum z dano jakostjo in (neobvezno) govorom 200 Hz, po okvirjih 20 ms. */
let seme = 1;
function zvok(ms: number, sum: number, govor = 0): Buffer {
  const b = Buffer.alloc(ms * 32);
  for (let i = 0; i < b.length / 2; i++) {
    seme = (seme * 16807) % 2147483647;
    b.writeInt16LE(Math.round(((seme / 2147483647) * 2 - 1) * sum * 1.7 + Math.sin((2 * Math.PI * 200 * i) / 16000) * govor * 1.41), i * 2);
  }
  return b;
}
const POZDRAV = "Pozdravljeni, tu digitalna pomočnica z umetno inteligenco.";

function klic(m: { odgovorMs?: number; pozdravMs?: number; obratMs?: number; koncano?: boolean } = {}) {
  const d = { izreki: [] as number[], povedano: [] as string[], clear: 0, zaprto: 0 };
  const p = prikljucekLokalni({
    prepisi: async (pcm) => (d.izreki.push(pcm.length / 32), "kdaj ste odprti"),
    govori: async (b) => (d.povedano.push(b), Buffer.alloc((b === POZDRAV ? (m.pozdravMs ?? 20) : (m.odgovorMs ?? 20)) * 32)),
    pozdrav: async () => POZDRAV,
    zacetek: async () => undefined,
    obrat: async () => { await spi(m.obratMs ?? 0); return { odgovor: "Od osmih.", koncano: m.koncano === true }; },
    konec: async () => undefined,
    sprejem: async () => null,
    sprosti: () => undefined,
  });
  p.zacni({ callId: "1", remoteNumber: "+38640000181" } as never, { posljiZvok: () => undefined, posljiClear: () => void d.clear++, zapri: () => void d.zaprto++ } as never);
  const daj = (b: Buffer) => { for (let i = 0; i < b.length; i += 640) p.zvok(b.subarray(i, i + 640)); };
  return { d, p, daj };
}

test("G4: stalni hrup nad starim pragom ni govor; govor v hrupu se konca po premoru, ne sele po 15 s", async () => {
  const { d, p, daj } = klic({ pozdravMs: 300 });
  await spi(50);
  daj(zvok(4_000, 900)); // hrup med pozdravom: zaznava se nauci linije
  await spi(400);
  daj(zvok(3_000, 900));
  await spi(20);
  assert.equal(d.izreki.length, 0, "sam hrup ni izrek");
  daj(zvok(800, 900, 6_000));
  daj(zvok(1_000, 900));
  await spi(50);
  assert.equal(d.izreki.length, 1, "izrek se konca po 900 ms premora");
  assert.ok(d.izreki[0]! < 2_500, String(d.izreki[0]));
  p.ustavi("stop" as never);
});

test("G4: klic po dolgi tisini in po vec kot minuti zvoka se poslusa", async () => {
  const { d, p, daj } = klic();
  await spi(60);
  for (let i = 0; i < 3; i++) {
    daj(zvok(40_000, 20));
    daj(zvok(700, 20, 6_000));
    daj(zvok(1_000, 20));
    await spi(60);
  }
  assert.equal(d.izreki.length, 3);
  p.ustavi("stop" as never);
});

test("G5: klicatelj prekine Linin odgovor; ujeti govor je zacetek novega izreka", async () => {
  const { d, p, daj } = klic({ odgovorMs: 3_000 });
  await spi(60);
  daj(zvok(700, 20, 6_000));
  daj(zvok(1_000, 20));
  await spi(60);
  assert.deepEqual(d.povedano, [POZDRAV, "Od osmih."]);
  daj(zvok(100, 20, 6_000)); // kratek zvok ne prekine
  daj(zvok(400, 20));
  assert.equal(d.clear, 0);
  daj(zvok(300, 20, 6_000));
  assert.equal(d.clear, 0, "sele po priblizno 350 ms");
  daj(zvok(200, 20, 6_000));
  assert.equal(d.clear, 1);
  daj(zvok(500, 20, 6_000));
  daj(zvok(1_000, 20));
  await spi(60);
  assert.equal(d.izreki.length, 2);
  assert.ok(d.izreki[1]! >= 1_900, `ves govor od prve besede: ${d.izreki[1]}`);
  assert.equal(d.clear, 1);
  p.ustavi("stop" as never);
});

test("G5: pozdrav z razkritjem in poslovilni odgovor se ne prekineta", async () => {
  const a = klic({ pozdravMs: 1_000 });
  await spi(60);
  a.daj(zvok(900, 20, 6_000));
  await spi(30);
  assert.equal(a.d.clear, 0);
  assert.equal(a.d.izreki.length, 0);
  a.p.ustavi("stop" as never);
  const b = klic({ odgovorMs: 400, koncano: true });
  await spi(60);
  b.daj(zvok(700, 20, 6_000));
  b.daj(zvok(1_000, 20));
  await spi(60);
  b.daj(zvok(900, 20, 6_000));
  assert.equal(b.d.clear, 0);
  await spi(500);
  assert.equal(b.d.zaprto, 1);
});

test("G5: kar klicatelj pove med razmisljanjem, se obdela po odgovoru", async () => {
  const { d, p, daj } = klic({ obratMs: 200, odgovorMs: 100 });
  await spi(60);
  daj(zvok(700, 20, 6_000));
  daj(zvok(1_000, 20));
  await spi(40);
  daj(zvok(600, 20, 6_000));
  daj(zvok(1_000, 20));
  assert.equal(d.izreki.length, 1);
  await spi(600);
  assert.equal(d.izreki.length, 2);
  assert.equal(d.povedano.filter((x) => x === "Od osmih.").length, 2);
  assert.equal(d.clear, 0);
  p.ustavi("stop" as never);
});

test("G4: posnetek izreka gre pred prepisom skozi RNNoise samo ob vklopljenem stikalu; napaka vrne surov zvok", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-g4-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const token = await setupOwner("geslo-test-1234", dir);
  const pcm = zvok(1_000, 900);
  assert.ok(await nalozRnnoise(), "modul je v odvisnostih");
  const cist = await ocistiZaPrepis(dir, pcm);
  assert.equal(cist.length, pcm.length);
  const moc = (b: Buffer) => { let s = 0; for (let i = b.length / 2; i < b.length; i += 2) s += b.readInt16LE(i) ** 2; return s; };
  assert.ok(moc(cist) < moc(pcm) * 0.6, "sum je manjsi");
  await nastaviCiscenjeKlicev(false, token, dir);
  assert.equal(await ocistiZaPrepis(dir, pcm), pcm);
  await nastaviCiscenjeKlicev(true, token, dir);
  assert.equal(await ocistiZaPrepis(dir, pcm, { createDenoiseState: () => { throw new Error("x"); } } as never), pcm);
});
