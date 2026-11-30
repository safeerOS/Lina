// NALOGA-65 skozi PRAVO zanko orkestratorja (privzeto ucenje, zVescinami): uporaba vescine s poskusom razlicice dobi krak; lastnikova
// zavrnitev potrditve = popravek; lastnikov preklic = razveljavitev; »ne« na vprasanje (vprasaj_lastnika) NI popravek.
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { idVescine } from "./izkusnje-analiza.ts";
import { preberiUporabe } from "./izkusnje-zapis.server.ts";
import { krakRazlicice } from "./kalibracija-skilov.ts";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { jeZavrnitevLastnika, ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { KlicOrodja, RezultatOrodij } from "./providers.ts";
import { NASTAVITVE_UCENJA_IZKUSENJ } from "./ucenje-izkusenj.server.ts";
import { odgovoriNaVprasanje, stanjeVprasanjZaRoot } from "./vprasanja-agentov.server.ts";

const mapa = () => mkdtemp(path.join(tmpdir(), "lina-n65-ork-"));
const klic = (ime: string, argumenti: Record<string, unknown> = {}): KlicOrodja => ({ id: `k${Math.random()}`, ime, argumenti });
const odg = (klici: KlicOrodja[], besedilo = ""): RezultatOrodij => ({ ok: true, besedilo, klici, usage: { vhod: 100, izhod: 20, predpomnjeni: 0 }, razlogKonca: klici.length ? "orodje" : "konec" });
const orodje = (ime: string, razred: OrodjeOrkestratorja["razred"]): OrodjeOrkestratorja => ({ razred, definicija: { ime, opis: ime, parametri: { type: "object", properties: { pot: { type: "string" }, komu: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: "ok" }) });
const beri = orodje("beri", "branje");
const poslji = orodje("poslji", "zunanje");
const ID = idVescine("veriga", "raziskava", "beri");

async function cakaj(fn: () => Promise<boolean> | boolean, ms = ROK_CAKANJA_PREIZKUSA_MS): Promise<void> {
  const konec = Date.now() + ms;
  while (Date.now() < konec) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("pogoj ni izpolnjen");
}
async function odloci(root: string, naloga: string, odlocitev: "dovoli" | "zavrni"): Promise<void> {
  await cakaj(() => stanjeVprasanjZaRoot(root).vprasanja.some((v) => v.naloga === naloga && v.stanje === "caka"));
  const v = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === naloga && x.stanje === "caka")!;
  await odgovoriNaVprasanje(root, v.id, odlocitev, v.zgostitev, "lastnik");
}
async function pripravi(): Promise<string> {
  const root = await mapa();
  await writeFile(path.join(root, NASTAVITVE_UCENJA_IZKUSENJ), JSON.stringify({
    vklopljen: true,
    vescine: [{
      id: ID, vrsta: "veriga", tip: "raziskava", veriga: ["beri"], stanje: "sprejeta", odkritje: { n: 20, uspehov: 18, nPrimerjava: 20, uspehovPrimerjava: 6 }, ustvarjena: 1,
      poskus: { razlicica: 2, veriga: ["beri"], opozorilo: "koraki", zakaj: { sprememba: "opozorilo", razlog: "koraki", n: 20, neuspehov: 10 }, cas: Date.now() - 1000 },
    }],
  }));
  return root;
}
const zanka = (root: string, koraki: RezultatOrodij[]) => {
  let i = 0;
  const f: KlicModela = async () => koraki[Math.min(i++, koraki.length - 1)]!;
  return ustvariOrkestrator(root, { oceni: null, imaGeslo: async () => true, klicModela: f, orodja: [beri, poslji] });
};
const uporabaNaloge = async (root: string, id: string) => {
  await cakaj(async () => (await preberiUporabe({ dir: root, vir: "orkestrator" })).uporabe.some((u) => u.naloga === id));
  return (await preberiUporabe({ dir: root, vir: "orkestrator" })).uporabe.find((u) => u.naloga === id)!;
};

it("zavrnitev steje samo, ce je zavrnil lastnik (seja ali naprava), ne rok, prekinitev, konec ali program", () => {
  const z = (kdo: string | null, dovoli = false) => jeZavrnitevLastnika({ dovoli, kdo });
  assert.deepEqual(
    [z("lastnik"), z("naprava:ab12"), z("lastnik", true), z("rok"), z("prekinjeno"), z("konec"), z("preklic"), z("dnevnik"), z("lina"), z(null), z("")],
    [true, true, false, false, false, false, false, false, false, false, false],
  );
});

describe("NALOGA-65: zapis uporabe vescine skozi pravo zanko orkestratorja", () => {
  it("zavrnjena potrditev = popravek 1; krak in razlicica poskusa", async () => {
    const root = await pripravi();
    try {
      const o = zanka(root, [odg([klic("beri", { pot: "a" })]), odg([klic("poslji", { komu: "A" })]), odg([], "Koncano: A ni poslano.")]);
      const n = await o.nova({ cilj: "Poisci in poslji.", tip: "raziskava" });
      assert.equal((await o.teci(n.id)).faza, "caka-potrditev");
      await odloci(root, n.id, "zavrni");
      await cakaj(async () => (await o.preberi(n.id))?.faza === "koncano");
      const u = await uporabaNaloge(root, n.id);
      const k = krakRazlicice(n.id, ID, 2);
      assert.deepEqual([u.skil, u.popravek, u.razveljavitev, u.krak, u.razlicica], [ID, 1, 0, k, k === "nova" ? 2 : 1]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("lastnikov preklic = razveljavitev 1 (razlog preklic)", async () => {
    const root = await pripravi();
    try {
      const o = zanka(root, [odg([klic("beri", { pot: "a" })]), odg([klic("poslji", { komu: "A" })]), odg([], "Koncano.")]);
      const n = await o.nova({ cilj: "Poisci in poslji.", tip: "raziskava" });
      assert.equal((await o.teci(n.id)).faza, "caka-potrditev");
      await o.ustavi(n.id);
      const u = await uporabaNaloge(root, n.id);
      assert.deepEqual([u.razveljavitev, u.razlog, u.popravek], [1, "preklic", 0]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("»ne« na vprasanje lastniku (vprasaj_lastnika) ni popravek", async () => {
    const root = await pripravi();
    try {
      const o = zanka(root, [odg([klic("beri", { pot: "a" })]), odg([klic("vprasaj_lastnika", { vprasanje: "Nadaljujem?" })]), odg([], "Koncano.")]);
      const n = await o.nova({ cilj: "Poisci.", tip: "raziskava" });
      assert.equal((await o.teci(n.id)).faza, "caka-lastnika");
      await odloci(root, n.id, "zavrni");
      await cakaj(async () => (await o.preberi(n.id))?.faza === "koncano");
      const u = await uporabaNaloge(root, n.id);
      assert.equal(u.popravek, 0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
