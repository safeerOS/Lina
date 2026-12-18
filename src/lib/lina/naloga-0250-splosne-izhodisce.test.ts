// Grok pregled pred 0.2.50: splosna lekcija ne sme zasesti edinega A/B mesta vrste in ne sme odstraniti izhodisca (krak "").
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { idVescine, OPOZORILA, TIP_SPLOSNO, type Vescina } from "./izkusnje-analiza.ts";
import { preberiIzkusnje } from "./izkusnje-zapis.server.ts";
import type { UcenjeVmesnik } from "./orkestrator-ucenje.ts";
import { nacrtVescin, NASTAVITVE_UCENJA_IZKUSENJ, zVescinami } from "./ucenje-izkusenj.server.ts";

const O = { register: new Set(["isci_splet", "beri_stran"]), zahtevaPotrditev: new Set<string>() };
const splosna = (stanje: Vescina["stanje"]): Vescina => ({
  id: idVescine("opozorilo", TIP_SPLOSNO, "koraki"), vrsta: "opozorilo", tip: TIP_SPLOSNO, opozorilo: "koraki", stanje, ustvarjena: 1,
  odkritje: { n: 40, uspehov: 30, nPrimerjava: 40, uspehovPrimerjava: 20 },
});
const veriga = (kaj: string, stanje: Vescina["stanje"], p: Partial<Vescina> = {}): Vescina => ({
  id: idVescine("veriga", "raziskava", kaj), vrsta: "veriga", tip: "raziskava", veriga: ["isci_splet", "beri_stran"], stanje, ustvarjena: 1,
  odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 }, ...p,
});
const naloge = Array.from({ length: 64 }, (_, i) => `o-${(i + 1).toString(16).padStart(16, "0")}`);

test("kandidat vrste ima A/B mesto pred splosno lekcijo, ne glede na vrstni red id", () => {
  const g = splosna("preizkus");
  // kandidat vrste z vecjim id (pred popravkom je zmagal manjsi id - splosna lekcija)
  const kaj = Array.from({ length: 200 }, (_, i) => `isci>beri>${i}`).find((k) => idVescine("veriga", "raziskava", k) > g.id)!;
  const k = veriga(kaj, "preizkus");
  for (const n of naloge.slice(0, 8)) {
    const nacrt = nacrtVescin({ vklopljen: true, vescine: [g, k], model: null }, n, "raziskava", O);
    assert.equal(nacrt.kandidat, k.id, "kandidat vrste");
    assert.ok(!nacrt.uporabljene.some((v) => v.id === g.id), "splosna lekcija v preizkusu ne tece ob kandidatu vrste");
  }
  // brez kandidata vrste splosna lekcija dobi mesto
  assert.equal(nacrtVescin({ vklopljen: true, vescine: [g], model: null }, naloge[0]!, "raziskava", O).kandidat, g.id);
});

test("sprejeta splosna lekcija tece, a naloga ostane izhodisce (brez kraka s)", () => {
  const n = nacrtVescin({ vklopljen: true, vescine: [splosna("sprejeta")], model: null }, naloge[0]!, "raziskava", O);
  assert.ok(n.uporabljene.some((v) => v.vrsta === "opozorilo"));
  assert.deepEqual([n.kandidat, n.krak], ["", ""]);
});

test("splosna lekcija se ne podvoji ob sprejeti verigi vrste z isto kodo", () => {
  const n = nacrtVescin({ vklopljen: true, vescine: [splosna("sprejeta"), veriga("isci>beri", "sprejeta", { opozorilo: "koraki" })], model: null }, naloge[0]!, "raziskava", O);
  assert.ok(!n.uporabljene.some((v) => v.vrsta === "opozorilo"));
  assert.equal(n.uporabljene.length, 1);
});

test("zapis izkusnje: naloga s sprejeto splosno lekcijo je izhodisce (krak \"\"), besedilo lekcije je v nasvetu", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-0250-"));
  try {
    await writeFile(path.join(dir, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({ vklopljen: true, vescine: [splosna("sprejeta")] }));
    const golo: UcenjeVmesnik = { predKorakom: async () => [], poKoraku: async () => null, poNalogi: async () => undefined };
    const n = naloge[0]!;
    const pod = { naloga: n, tip: "raziskava", cilj: "poisci", stopnja: "zahtevno" as const, mozgani: "neznano", veriga: ["isci_splet"], zetoni: 1, cena: 1, ms: 1, okuzeno: false, znanje: false, zavrnjenih: 0 };
    const u = zVescinami(golo, { dir, orodja: O, podatki: () => pod });
    const enote = await u.predKorakom({ tip: "raziskava", cilj: "poisci", korak: 0, naloga: n });
    assert.ok(enote.some((e) => e.besedilo.includes(OPOZORILA.koraki.slice(20))), "besedilo splosne lekcije");
    await u.poNalogi({ tip: "raziskava", izid: "uspeh", delovalo: [], ni: [], razlog: "dosezeno", koraki: 1, naloga: n, cas: "x" });
    const { zapisi } = await preberiIzkusnje({ dir });
    assert.equal(zapisi.length, 1);
    assert.deepEqual([zapisi[0]!.kandidat, zapisi[0]!.krak], ["", ""]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
