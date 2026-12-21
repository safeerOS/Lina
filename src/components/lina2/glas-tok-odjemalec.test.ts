import assert from "node:assert/strict";
import { test } from "node:test";
import { ustvariTok, type IzidUkaza, type Vrata } from "./glas-tok-odjemalec.ts";

const pocakaj = () => new Promise((r) => setTimeout(r, 0));
type Odgovor = Awaited<ReturnType<Vrata["poslji"]>>;

function lazno(odgovori: Odgovor[], zacetek: Awaited<ReturnType<Vrata["zacni"]>> = { ok: true, id: "s1" }, izveden: IzidUkaza | null = null) {
  const poslano: Array<{ id: string; st: number; vzorcev: number }> = [];
  const dogodki: string[] = [];
  const cakajoci: Array<() => void> = [];
  const v: Vrata = {
    zacni: async () => zacetek,
    poslji: (id, st, pcm) => {
      poslano.push({ id, st, vzorcev: pcm.length / 2 });
      const o = odgovori[Math.min(poslano.length - 1, odgovori.length - 1)]!;
      return new Promise((r) => cakajoci.push(() => r(o)));
    },
    koncaj: async (id) => (dogodki.push(`koncaj:${id}`), { izveden }),
    obIzvedenem: (i) => void dogodki.push(`izvedeno:${i.sporocilo}`),
    obKoncu: () => void dogodki.push("konec"),
    base64: (b) => "x".repeat(b.length),
  };
  const odgovori1 = async () => { await pocakaj(); cakajoci.shift()?.(); await pocakaj(); };
  return { v, poslano, dogodki, odgovori1 };
}

const ms = (n: number) => new Float32Array((16_000 * n) / 1000).fill(0.1);

test("kosi po 250 ms, en zahtevek naenkrat (med cakanjem se zdruzijo), zaporedne stevilke", async () => {
  const l = lazno([{ ok: true, stanje: "poslusam" }]);
  const t = ustvariTok(l.v);
  await pocakaj();
  t.dodaj(ms(100), 16_000);
  assert.equal(l.poslano.length, 0);
  t.dodaj(ms(200), 16_000);
  assert.deepEqual(l.poslano, [{ id: "s1", st: 0, vzorcev: 4800 }]);
  t.dodaj(ms(250), 16_000);
  t.dodaj(ms(250), 16_000);
  assert.equal(l.poslano.length, 1);
  await l.odgovori1();
  assert.deepEqual(l.poslano[1], { id: "s1", st: 1, vzorcev: 8000 });
  // 48 kHz se zmanjsa na 16 kHz
  await l.odgovori1();
  t.dodaj(new Float32Array(48_000 / 4).fill(0.1), 48_000);
  assert.deepEqual(l.poslano[2], { id: "s1", st: 2, vzorcev: 4000 });
});

test("izvedeno: snemanje in posiljanje teceta naprej, ustavi vrne izid in govor za ukazom; konec: ustavi vrne null", async () => {
  const l = lazno([{ ok: true, stanje: "izvedeno", uspeh: true, sporocilo: "Pomaknila sem dol.", od: 4_800 }, { ok: true, stanje: "poslusam" }]);
  const t = ustvariTok(l.v);
  await pocakaj();
  t.dodaj(ms(300), 16_000);
  await l.odgovori1();
  t.dodaj(new Float32Array(16_000), 16_000);
  assert.equal(l.poslano.length, 2);
  assert.deepEqual(l.dogodki, ["izvedeno:Pomaknila sem dol."]);
  t.dodaj(new Float32Array(4_800).map((_, i) => 0.3 * Math.sin(i / 8)), 16_000);
  const izid = await t.ustavi();
  // vse od vzorca 4800 naprej, tudi se neposlano: 16000 + 4800
  assert.deepEqual([izid?.uspeh, izid?.sporocilo, izid?.ostanek?.length], [true, "Pomaknila sem dol.", 20_800]);
  assert.deepEqual(l.dogodki.at(-1), "koncaj:s1");

  const k = lazno([{ ok: true, stanje: "konec" }]);
  const t2 = ustvariTok(k.v);
  await pocakaj();
  t2.dodaj(ms(300), 16_000);
  await k.odgovori1();
  assert.deepEqual(k.dogodki, ["konec"]);
  assert.equal(await t2.ustavi(), null);
});

test("G1 in G2: vec ukazov - ostanek od zadnjega (tudi ce je zadnji znan sele ob koncu); delni prepis gre v obDelnem", async () => {
  const govor = (n: number) => new Float32Array(n).map((_, i) => 0.3 * Math.sin(i / 8));
  const prvi = { ok: true as const, stanje: "izvedeno" as const, uspeh: true, sporocilo: "prvi", od: 4_000 };
  const l = lazno([{ ok: true, stanje: "poslusam", delni: "pomakni" }, prvi], undefined, { uspeh: true, sporocilo: "drugi", od: 8_000 });
  const delni: string[] = [];
  l.v.obDelnem = (b) => void delni.push(b);
  const t = ustvariTok(l.v);
  await pocakaj();
  t.dodaj(govor(4_800), 16_000);
  await l.odgovori1();
  t.dodaj(new Float32Array(4_800), 16_000);
  await l.odgovori1();
  assert.deepEqual(delni, ["pomakni"]);
  t.dodaj(govor(4_800), 16_000);
  const izid = await t.ustavi();
  assert.deepEqual([izid?.sporocilo, izid?.ostanek?.length], ["drugi", 14_400 - 8_000]);
});

test("tok izklopljen ali ustavljen med cakanjem: nic se ne poslje in ni dogodka", async () => {
  const l = lazno([{ ok: true, stanje: "poslusam" }], { ok: false });
  const t = ustvariTok(l.v);
  await pocakaj();
  t.dodaj(ms(500), 16_000);
  assert.equal(l.poslano.length, 0);
  const m = lazno([{ ok: true, stanje: "izvedeno", uspeh: true, sporocilo: "x", od: 0 }]);
  const u = ustvariTok(m.v);
  await pocakaj();
  u.dodaj(ms(300), 16_000);
  await u.ustavi();
  await m.odgovori1();
  assert.deepEqual(m.dogodki, ["koncaj:s1"]);
  // ukaz se je sprozil na strezniku, odgovor kosa se potuje: izid pride prek koncaj
  const n = lazno([{ ok: true, stanje: "poslusam" }], undefined, { uspeh: true, sporocilo: "x", od: 4_800 });
  const w = ustvariTok(n.v);
  await pocakaj();
  w.dodaj(ms(300), 16_000);
  assert.deepEqual(await w.ustavi(), { uspeh: true, sporocilo: "x", od: 4_800, ostanek: null });
});
