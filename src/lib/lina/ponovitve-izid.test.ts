/**
 * Ponovitve z izidom (ideja: PraisonAI escalation/loop_guard.py, MIT, prebrano 16. 12. 2026): isti klic z ENAKIMI argumenti, ki vrne
 * NOV izid (stanje_razvoja po commitu, poln_preizkus po teku), je napredek, ne zanka. Pred popravkom je 4. klic ustavil nalogo.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;

async function tek(izid: (n: number) => string, klicev: number, razred: "branje" | "pisanje" = "branje", ok = true) {
  const root = await mkdtemp(path.join(tmpdir(), "lina-pi-"));
  let n = 0;
  const stanje: OrodjeOrkestratorja = {
    razred,
    potrditev: false,
    // zaupen izid: brez tega varovalo nezaupanega izida (naloga 41) ustavi ne-bralno orodje ze po prvem klicu in zanke ne preizkusi
    zaupenIzid: async () => true,
    definicija: { ime: "stanje_razvoja", opis: "x", parametri: { type: "object", properties: { mapa: { type: "string" } } } },
    izvedi: async () => (ok ? { ok: true, rezultat: izid(n++) } : { ok: false, napaka: izid(n++) }),
  };
  let i = 0;
  const model: KlicModela = async () => {
    i++;
    if (i > klicev) return { ok: true, besedilo: "Stanje prebrano.", klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" };
    return { ok: true, besedilo: "", klici: [{ id: `k${i}`, ime: "stanje_razvoja", argumenti: { mapa: "/kopija" } }], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "orodje" };
  };
  const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [stanje] });
  return { s: await o.teci((await o.nova({ cilj: "Spremljaj stanje razvoja." })).id), n: () => n };
}

test("isti klic z novim izidom vsakic ni ponovitev (5 klicev, naloga ne konca s ponovitvijo)", async () => {
  const { s, n } = await tek((k) => `vrh c${k}: naslednji korak ${k}`, 5);
  assert.notEqual(s.razlog, "ponovitev");
  assert.equal(n(), 5);
});

test("isti klic z enakim izidom se se vedno ustavi kot ponovitev", async () => {
  const { s, n } = await tek(() => "vrh c1: nic novega", 6);
  assert.equal(s.razlog, "ponovitev");
  assert.ok(n() <= 4, `izvedenih ${n()}`);
});

test("izmenjujoc izid A-B-A-B ni napredek: ustavi kot ponovitev", async () => {
  const { s } = await tek((k) => (k % 2 ? "A" : "B"), 10);
  assert.equal(s.razlog, "ponovitev");
});

test("ne-bralno orodje z novim izidom (id, cas) se se vedno ustavi: ponastavitev velja samo za branje (ECC 16. 12. 2026)", async () => {
  const { s, n } = await tek((k) => `poslano, id ${k}`, 10, "pisanje");
  assert.equal(s.razlog, "ponovitev");
  assert.ok(n() < 10, `izvedenih ${n()}`);
});

test("bralno orodje z menjajoco se NAPAKO ne ponastavi stevca", async () => {
  const { s, n } = await tek((k) => `casovna omejitev po ${k} s`, 10, "branje", false);
  assert.equal(s.razlog, "ponovitev");
  assert.ok(n() <= 4, `izvedenih ${n()}`);
});
