/**
 * Naloga 69 (N54-1, meja porabe): ista napaka istega orodja z RAZLICNIMI argumenti (model menja ukaz) ustavi nalogo kot zastoj po
 * NAJVEC_ISTIH_NAPAK klicih, preden porabi proracun zetonov. Pred popravkom je meja ponovitev stela samo enake argumente.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";

/** Meja iz naloge 69 zapisana dobesedno (ne uvozena), da preizkus ujame tudi spremembo meje. */
const NAJVEC_ISTIH_NAPAK = 3;

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;

test("zastoj: ista napaka orodja s spremenjenimi argumenti ustavi nalogo z razlogom", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69z-"));
  let izvedeno = 0;
  const preizkus: OrodjeOrkestratorja = {
    razred: "branje",
    definicija: { ime: "zazeni_preizkuse", opis: "x", parametri: { type: "object", properties: { ukaz: { type: "string" } } } },
    izvedi: async () => (izvedeno++, { ok: false, napaka: "Peskovnik (bwrap) za to mapo ni na voljo: preizkusi se ne pozenejo." }),
  };
  let klicev = 0;
  const model: KlicModela = async () => {
    klicev++;
    return { ok: true, besedilo: "", klici: [{ id: `k${klicev}`, ime: "zazeni_preizkuse", argumenti: { ukaz: `npm test -- ${klicev}` } }], usage: { vhod: 10_000, izhod: 50, predpomnjeni: 0 }, razlogKonca: "orodje" };
  };
  const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [preizkus] });
  const n = await o.nova({ cilj: "Popravi kodo in zazeni preizkuse." });
  const s = await o.teci(n.id);
  assert.equal(s.faza, "ustavljeno");
  assert.equal(s.razlog, "ponovitev");
  assert.equal(izvedeno, NAJVEC_ISTIH_NAPAK);
  assert.equal(klicev, NAJVEC_ISTIH_NAPAK);
  assert.match(s.dogodki.at(-1)!.besedilo, /zastoj.*zazeni_preizkuse.*Peskovnik/s);
});

test("zastoj: razlicne napake ne ustavijo (samo ista napaka je zastoj)", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69z-"));
  let n = 0;
  const beri: OrodjeOrkestratorja = {
    razred: "branje",
    definicija: { ime: "beri", opis: "x", parametri: { type: "object", properties: { pot: { type: "string" } } } },
    izvedi: async (a) => (n++, { ok: false, napaka: `Pot ne obstaja: ${String(a.pot)}` }),
  };
  let i = 0;
  const model: KlicModela = async () => {
    i++;
    if (i > 4) return { ok: true, besedilo: "Datotek ni.", klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" };
    return { ok: true, besedilo: "", klici: [{ id: `k${i}`, ime: "beri", argumenti: { pot: `/x/${i}` } }], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "orodje" };
  };
  const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [beri] });
  const s = await o.teci((await o.nova({ cilj: "Preberi datoteke." })).id);
  assert.equal(n, 4);
  assert.notEqual(s.razlog, "ponovitev");
});
