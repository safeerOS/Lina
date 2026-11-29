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
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

/** Meja iz naloge 69 zapisana dobesedno (ne uvozena), da preizkus ujame tudi spremembo meje. */
const NAJVEC_ISTIH_NAPAK = 3;

const brez = { oceni: null, ucenje: null, imaGeslo: async () => true } as const;

test("zastoj: ista napaka orodja s spremenjenimi argumenti ustavi nalogo z razlogom", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69z-"));
  let izvedeno = 0;
  const preizkus: OrodjeOrkestratorja = {
    // ni bralno orodje (steje se); brez potrditve, da preizkus ne caka lastnika (varovalo naloge 41 po nezaupanem izidu)
    razred: "pisanje",
    potrditev: false,
    samoBere: true,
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

test("zastoj: enaka staticna napaka z vmesnim uspehom istega orodja ne ustavi (stevec se pobrise)", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69z-"));
  let n = 0;
  // dobesedno besedilo pravega orodja (orkestrator-orodja.server.ts dovoljenaPot): »Pot ne obstaja.« brez poti
  const beri: OrodjeOrkestratorja = {
    razred: "branje",
    definicija: { ime: "beri", opis: "x", parametri: { type: "object", properties: { pot: { type: "string" } } } },
    izvedi: async (a) => (n++, String(a.pot).endsWith("/ok") ? { ok: true, rezultat: "vsebina" } : { ok: false, napaka: "Pot ne obstaja." }),
  };
  const poti = ["/x/1", "/x/2", "/x/ok", "/x/3", "/x/4", "/x/ok", "/x/5"];
  let i = 0;
  const model: KlicModela = async () => {
    const p = poti[i++];
    if (!p) return { ok: true, besedilo: "Prebrano.", klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" };
    return { ok: true, besedilo: "", klici: [{ id: `k${i}`, ime: "beri", argumenti: { pot: p } }], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "orodje" };
  };
  const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [beri] });
  const s = await o.teci((await o.nova({ cilj: "Preberi datoteke." })).id);
  assert.equal(n, poti.length);
  assert.notEqual(s.razlog, "ponovitev");
});

test("zastoj (slepi pregled #4): napake bralnega orodja (raziskovanje poti) ne ustavijo naloge", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69z-"));
  let n = 0;
  const beri: OrodjeOrkestratorja = {
    razred: "branje",
    definicija: { ime: "beri", opis: "x", parametri: { type: "object", properties: { pot: { type: "string" } } } },
    izvedi: async () => (n++, { ok: false, napaka: "Pot ne obstaja." }),
  };
  let i = 0;
  const model: KlicModela = async () => {
    i++;
    if (i > 5) return { ok: true, besedilo: "Datotek ni.", klici: [], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "konec" };
    return { ok: true, besedilo: "", klici: [{ id: `k${i}`, ime: "beri", argumenti: { pot: `/x/${i}` } }], usage: { vhod: 10, izhod: 5, predpomnjeni: 0 }, razlogKonca: "orodje" };
  };
  const o = ustvariOrkestrator(root, { ...brez, klicModela: model, orodja: [beri] });
  const s = await o.teci((await o.nova({ cilj: "Poisci datoteko." })).id);
  assert.equal(n, 5);
  assert.notEqual(s.razlog, "ponovitev");
});

test("zastoj tudi pri orodju s potrditvijo (pravi zazeni_preizkuse): lastnik potrdi vsak korak, po 3 enakih napakah ustavljeno", { timeout: 30_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n69zp-"));
  let izvedeno = 0;
  // kot pravo orodje: razred pisanje, potrditev true (korak gre v odlozene in se izvede po lastnikovem »dovoli«)
  const preizkus: OrodjeOrkestratorja = {
    razred: "pisanje",
    potrditev: true,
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
  void o.teci(n.id);
  const konec = Date.now() + 25_000;
  for (;;) {
    const s = await o.preberi(n.id);
    if (s && (s.faza === "ustavljeno" || s.faza === "koncano")) break;
    if (Date.now() > konec || klicev > 30) break;
    const v = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === n.id && x.stanje === "caka");
    if (v) await odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik");
    await new Promise((r) => setTimeout(r, 20));
  }
  const s = (await o.preberi(n.id))!;
  assert.equal(s.faza, "ustavljeno", `faza ${s.faza}, izvedeno ${izvedeno}, klicev ${klicev}`);
  assert.equal(s.razlog, "ponovitev");
  assert.equal(izvedeno, NAJVEC_ISTIH_NAPAK);
  assert.ok(s.dogodki.some((d) => /zastoj.*zazeni_preizkuse/s.test(d.besedilo)));
});
