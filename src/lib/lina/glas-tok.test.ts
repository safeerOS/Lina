import assert from "node:assert/strict";
import { test } from "node:test";
import { Koncevalnik, HITROST, na16k, TISINA_MS, vInt16, wav16k } from "./glas-tok.ts";

/** Sinteticni PCM 16 kHz: ton (govor), sum ali tisina; ms -> Int16. */
function pcm(ms: number, vrsta: "ton" | "sum" | "tiho", amp = 0.3): Int16Array {
  const n = (HITROST * ms) / 1000;
  const f = new Float32Array(n);
  let x = 12345;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    f[i] = vrsta === "ton" ? amp * Math.sin((2 * Math.PI * 300 * i) / HITROST) : vrsta === "sum" ? amp * ((x / 0x7fffffff) * 2 - 1) : 0;
  }
  return vInt16(f);
}

test("VAD: govor po tisini, konec po TISINA_MS tisine, ne prej", () => {
  const v = new Koncevalnik();
  assert.equal(v.dodaj(pcm(500, "sum", 0.001)).govor, false);
  const g = v.dodaj(pcm(800, "ton"));
  assert.equal(g.govor, true);
  assert.ok(g.govorMs >= 700, String(g.govorMs));
  assert.equal(v.dodaj(pcm(TISINA_MS - 100, "sum", 0.001)).konec, false);
  assert.equal(v.dodaj(pcm(200, "sum", 0.001)).konec, true);
});

test("VAD: stalni hrup in kratek udarec (30 ms) nista govor", () => {
  const v = new Koncevalnik();
  assert.equal(v.dodaj(pcm(3000, "sum", 0.05)).govor, false);
  const u = new Koncevalnik();
  u.dodaj(pcm(300, "tiho"));
  u.dodaj(pcm(300, "sum", 0.001));
  assert.equal(u.dodaj(pcm(30, "ton", 0.8)).govor, false);
  assert.equal(u.dodaj(pcm(300, "sum", 0.001)).govor, false);
});

test("VAD: stalni hrup po digitalni tisini (zacetek toka) ne ostane govor: pride konec", () => {
  const v = new Koncevalnik();
  v.dodaj(pcm(100, "tiho"));
  assert.equal(v.dodaj(pcm(6000, "sum", 0.05)).konec, true);
});

test("VAD: brez govora ni konca (posnetek caka); kosi poljubne dolzine dajo enak izid", () => {
  const v = new Koncevalnik();
  assert.equal(v.dodaj(pcm(5000, "sum", 0.001)).konec, false);
  const cel = new Koncevalnik();
  const vse = new Int16Array([...pcm(300, "sum", 0.001), ...pcm(600, "ton"), ...pcm(1800, "sum", 0.001)]);
  const a = cel.dodaj(vse);
  const po = new Koncevalnik();
  let b = po.stanje();
  for (let i = 0; i < vse.length; i += 777) b = po.dodaj(vse.subarray(i, i + 777));
  assert.deepEqual(b, a);
  assert.equal(a.konec, true);
});

test("WAV ostanka je enak strezniskemu wavIzPcm", async () => {
  const { wavIzPcm } = await import("./glas-pogovor.server.ts");
  const v = Int16Array.from([0, 1, -1, 32767, -32768]);
  assert.deepEqual(Buffer.from(wav16k(v)), wavIzPcm(Buffer.from(v.buffer), HITROST));
});

test("brskalnik: Float32 -> Int16 omeji obseg, 48 kHz -> 16 kHz", () => {
  assert.deepEqual([...vInt16(new Float32Array([0, 1, -1, 2, -2]))], [0, 32767, -32768, 32767, -32768]);
  assert.equal(na16k(new Float32Array(4800), 48_000).length, 1600);
});
