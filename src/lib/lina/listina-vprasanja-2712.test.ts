/**
 * Listina v shrambi vprasanj (27. 12. 2026): ponudba se pokaze; telefon ne dovoli; lastnik na racunalniku dovoli in zazene;
 * pogovor »da« zapre kartico; zavrnitev s telefona projekt ne zazene.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { CAKAJOCA_LISTINA, obdelajListinoVPogovoru, zapomniListino } from "./listina-pogovor.server.ts";
import { odpriProjekt, preberiProjekt } from "./projekt.server.ts";
import { PRAVILA_VRST } from "./vprasanja-agentov.ts";
import * as S from "./vprasanja-agentov.server.ts";

async function zMapama(delo: (podatki: string, mapa: string) => Promise<void>): Promise<void> {
  const podatki = await mkdtemp(path.join(tmpdir(), "lina-lv-pod-"));
  const mapa = await mkdtemp(path.join(tmpdir(), "lina-lv-delo-"));
  try {
    await delo(podatki, mapa);
  } finally {
    await rm(podatki, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    await rm(mapa, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

const cakaj = async (pogoj: () => boolean) => {
  for (let i = 0; i < 250 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(pogoj(), "pogoj ni izpolnjen");
};

test("listina: ponudba je v shrambi; telefon vidi in ne sme dovoliti", async () => {
  await zMapama(async (podatki, mapa) => {
    const p = await odpriProjekt(podatki, "Naredi index.html", { delovnaMapa: mapa });
    await zapomniListino(podatki, { projekt: p.id, zgostitev: p.listina!.zgostitev, linaCas: "2026-12-27T10:00:00.000Z" });
    const v = S.stanjeVprasanjZaRoot(podatki).vprasanja.find((x) => x.stanje === "caka");
    assert.ok(v, "vprasanje ni nastalo");
    assert.equal(v!.vrsta, "listina");
    assert.equal(v!.telefonDovoli, false);
    assert.match(v!.predogled, /index\.html|Naredi/);
    assert.equal(S.telefonVprasanja(podatki).vprasanja.some((x) => x.id === v!.id), true);
    await assert.rejects(S.odgovoriNaVprasanje(podatki, v!.id, "dovoli", v!.zgostitev, "naprava:tel-1"), { razlog: "telefon-ne-dovoli" });
    assert.equal((await preberiProjekt(podatki, p.id))?.faza, "cakam-listino");
  });
});

test("listina: lastnik na racunalniku dovoli; projekt stece enkrat", async () => {
  await zMapama(async (podatki, mapa) => {
    const p = await odpriProjekt(podatki, "Naredi a.txt", { delovnaMapa: mapa });
    await zapomniListino(podatki, { projekt: p.id, zgostitev: p.listina!.zgostitev, linaCas: "2026-12-27T10:00:00.000Z" });
    const v = S.stanjeVprasanjZaRoot(podatki).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(podatki, v.id, "dovoli", v.zgostitev, "lastnik");
    await cakaj(() => existsSync(path.join(podatki, CAKAJOCA_LISTINA)) === false);
    let po = await preberiProjekt(podatki, p.id);
    for (let i = 0; i < 250 && !po?.listina?.potrjeno; i++) {
      await new Promise((r) => setTimeout(r, 10));
      po = await preberiProjekt(podatki, p.id);
    }
    assert.ok(po?.listina?.potrjeno, "listina ni potrjena");
    assert.equal(S.stanjeVprasanjZaRoot(podatki).vprasanja.find((x) => x.id === v.id)?.stanje, "dovoljeno");
  });
});

test("listina: »da« v pogovoru zapre kartico", async () => {
  await zMapama(async (podatki, mapa) => {
    const p = await odpriProjekt(podatki, "Naredi b.txt", { delovnaMapa: mapa });
    const cas = "2026-12-27T10:00:00.000Z";
    await zapomniListino(podatki, { projekt: p.id, zgostitev: p.listina!.zgostitev, linaCas: cas });
    const ukazi: Array<Record<string, unknown>> = [];
    const r = await obdelajListinoVPogovoru(podatki, "da", cas, async (u) => ukazi.push(u), { zdaj: Date.parse(cas) + 1000 });
    assert.match(r ?? "", /potrdila/);
    assert.equal(ukazi.length, 1);
    await cakaj(() => S.stanjeVprasanjZaRoot(podatki).vprasanja.find((x) => x.vrsta === "listina")?.stanje === "dovoljeno");
    assert.equal((await preberiProjekt(podatki, p.id))?.faza, "cakam-listino", "lazni izvajalec projekta ne zazene");
  });
});

test("listina: dovoljenje s telefona most ne izvede, tudi ce bi ga shramba sprejela", async () => {
  const pravilo = PRAVILA_VRST.listina as { telefonDovoli: boolean };
  const prej = pravilo.telefonDovoli;
  pravilo.telefonDovoli = true;
  try {
    await zMapama(async (podatki, mapa) => {
      const p = await odpriProjekt(podatki, "Naredi d.txt", { delovnaMapa: mapa });
      await zapomniListino(podatki, { projekt: p.id, zgostitev: p.listina!.zgostitev, linaCas: "2026-12-27T10:00:00.000Z" });
      const v = S.stanjeVprasanjZaRoot(podatki).vprasanja.find((x) => x.stanje === "caka")!;
      await S.odgovoriNaVprasanje(podatki, v.id, "dovoli", v.zgostitev, "naprava:tel-1");
      await new Promise((r) => setTimeout(r, 80));
      assert.equal((await preberiProjekt(podatki, p.id))?.faza, "cakam-listino");
      assert.notEqual((await preberiProjekt(podatki, p.id))?.listina?.potrjeno, true);
    });
  } finally {
    pravilo.telefonDovoli = prej;
  }
});

test("listina: zavrnitev s telefona projekt ne zazene", async () => {
  await zMapama(async (podatki, mapa) => {
    const p = await odpriProjekt(podatki, "Naredi c.txt", { delovnaMapa: mapa });
    await zapomniListino(podatki, { projekt: p.id, zgostitev: p.listina!.zgostitev, linaCas: "2026-12-27T10:00:00.000Z" });
    const v = S.telefonVprasanja(podatki).vprasanja.find((x) => x.stanje === "caka")!;
    await S.odgovoriNaVprasanje(podatki, v.id, "zavrni", v.zgostitev, "naprava:tel-1");
    await cakaj(() => existsSync(path.join(podatki, CAKAJOCA_LISTINA)) === false);
    let po = await preberiProjekt(podatki, p.id);
    for (let i = 0; i < 250 && po?.faza !== "ni-narejeno"; i++) {
      await new Promise((r) => setTimeout(r, 10));
      po = await preberiProjekt(podatki, p.id);
    }
    assert.equal(po?.faza, "ni-narejeno");
    assert.equal(po?.razlog, "listina");
    assert.equal(S.stanjeVprasanjZaRoot(podatki).vprasanja.find((x) => x.id === v.id)?.stanje, "zavrnjeno");
  });
});
