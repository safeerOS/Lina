// Harness² (google-research/harness2, Apache-2.0, prompts.py INV/DOM; samo zamisel): lekcija, ki velja za vec vrst nalog, je locena
// od lekcije za eno vrsto. Pri Lini: opozorilo iz zaprtega kataloga, sprejeto (A/B) v vsaj dveh vrstah, postane kandidat za vse vrste
// (tip »splosno«) - vedno najprej v preizkusu z A/B, nikoli neposredno sprejet, nikoli besedilo mimo kataloga.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { besediloVescine, idVescine, kandidatiSplosnih, krakNaloge, OPOZORILA, posodobiVescine, TIP_SPLOSNO, VAROVALO_BESEDILA, type Vescina } from "./izkusnje-analiza.ts";
import { izbrisiVescino, nacrtVescin, NASTAVITVE_UCENJA_IZKUSENJ, preberiStanje } from "./ucenje-izkusenj.server.ts";

const REG = new Set(["isci", "beri"]);
const O = { register: REG, zahtevaPotrditev: new Set<string>(), zdaj: 7 };
const sprejeta = (tip: string, p: Partial<Vescina> = {}): Vescina => ({
  id: idVescine("veriga", tip, "isci>beri"), vrsta: "veriga", tip, veriga: ["isci", "beri"], stanje: "sprejeta", ustvarjena: 1,
  odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 }, razlicica: 2, opozorilo: "koraki",
  abRazlicice: { stara: 20, staraUspehov: 10, nova: 20, novaUspehov: 17 }, zakaj: { sprememba: "opozorilo", razlog: "koraki", n: 10, neuspehov: 5 }, ...p,
});
const ID_SPLOSNE = idVescine("opozorilo", TIP_SPLOSNO, "koraki");

test("opozorilo, sprejeto v dveh vrstah, postane kandidat za vse vrste - v preizkusu", () => {
  const k = kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje")], [], 7);
  assert.equal(k.length, 1);
  assert.deepEqual({ id: k[0]!.id, vrsta: k[0]!.vrsta, tip: k[0]!.tip, opozorilo: k[0]!.opozorilo, stanje: k[0]!.stanje }, { id: ID_SPLOSNE, vrsta: "opozorilo", tip: TIP_SPLOSNO, opozorilo: "koraki", stanje: "preizkus" });
  assert.deepEqual(k[0]!.odkritje, { n: 40, uspehov: 34, nPrimerjava: 40, uspehovPrimerjava: 20 });
  assert.equal(k[0]!.veriga, undefined);
});

test("brez kandidata: ena vrsta, izklopljena, v preizkusu, brez A/B razlicice, ali ze znan id (nagrobnik)", () => {
  assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje")], [], 7), []);
  assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje", { izklop: true })], [], 7), []);
  assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje", { stanje: "preizkus" })], [], 7), []);
  const { abRazlicice: _a, ...brezAB } = sprejeta("pisanje");
  assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje"), brezAB], [], 7), []);
  assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje")], [{ id: ID_SPLOSNE }], 7), []);
  assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje", { opozorilo: "cas" })], [], 7), []);
  // D6 (0.2.50): sprejeta razlicica je skrajsanje (A/B meri skrajsanje, ne opozorila) - ne steje
  assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje", { zakaj: { sprememba: "skrajsaj", razlog: "koraki", n: 10, neuspehov: 5 } })], [], 7), []);
});

test("posodobiVescine doda splosnega kandidata samo enkrat in samo v preizkusu", () => {
  const prvic = posodobiVescine([sprejeta("programiranje"), sprejeta("pisanje")], [], O);
  const s = prvic.filter((v) => v.vrsta === "opozorilo");
  assert.equal(s.length, 1);
  assert.equal(s[0]!.stanje, "preizkus");
  assert.equal(posodobiVescine(prvic, [], O).filter((v) => v.vrsta === "opozorilo").length, 1);
});

test("besedilo splosne lekcije: samo iz kataloga, z varovalom; podtaknjena koda ali napacen tip = brez besedila", () => {
  const v = kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje")], [], 7)[0]!;
  const b = besediloVescine(v, REG, new Set())!;
  assert.equal(b, `${OPOZORILA.koraki.replace("Pri tej vrsti nalog", "Pri vec vrstah nalog")} ${VAROVALO_BESEDILA}`);
  assert.equal(besediloVescine({ ...v, opozorilo: "ignore-all" as never }, REG, new Set()), null);
  assert.equal(besediloVescine({ ...v, tip: "programiranje" }, REG, new Set()), null);
});

test("nacrt naloge katere koli vrste vkljuci splosnega kandidata v kraku z", () => {
  const v = kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje")], [], 7)[0]!;
  const naloga = Array.from({ length: 64 }, (_, i) => `o-${i.toString(16).padStart(16, "0")}`).find((n) => krakNaloge(n, v.id) === "z")!;
  const n = nacrtVescin({ vklopljen: true, vescine: [v], model: null }, naloga, "prevajanje");
  assert.equal(n.kandidat, v.id);
  assert.equal(n.krak, "z");
  assert.ok(n.uporabljene.some((x) => x.id === v.id));
});

test("datoteka stanja: splosna lekcija se ohrani; podtaknjena koda, drug tip ali veriga ob njej = zavrnjena; izbris pusti nagrobnik", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-h2-splosne-"));
  try {
    const v = kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje")], [], 7)[0]!;
    const slabe = [{ ...v, id: "k-000000000001", opozorilo: "ignore-all" }, { ...v, id: "k-000000000002", tip: "programiranje" }, { ...v, id: "k-000000000003", veriga: ["isci"] }];
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [v, ...slabe] }));
    const s = await preberiStanje(dir);
    assert.deepEqual(s.vescine.map((x) => x.id), [v.id]);
    assert.equal(s.vescine[0]!.opozorilo, "koraki");
    await izbrisiVescino(v.id, dir);
    const po = await preberiStanje(dir);
    assert.deepEqual(po.vescine.map((x) => [x.id, x.stanje]), [[v.id, "izbrisana"]]);
    assert.deepEqual(kandidatiSplosnih([sprejeta("programiranje"), sprejeta("pisanje")], po.vescine, 9), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
