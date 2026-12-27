/**
 * F (27. 12. 2026): odobritev kanala Claude se pokaze v shrambi vprasanj; lastnik na racunalniku odloci; telefon po shrambi ne dovoli;
 * podpisana odlocitev telefona zapre vprasanje brez drugega klica kanala; telefon v svojem seznamu te zahteve ne vidi dvakrat.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { premostiOdobritevKanala, zapriPremosceneNaloge, zapriPremoscenoOdobritev } from "./kanal-vprasanja.server.ts";
import { PRAVILA_VRST } from "./vprasanja-agentov.ts";
import * as S from "./vprasanja-agentov.server.ts";

const O = { chatId: "naloga-n1-0001", zahtevaId: "abcde", orodje: "Bash", opis: "Pokaze stanje", predogled: "{\"command\":\"git status\"}", zgostitev: "a".repeat(64) };

async function zRoot(delo: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), "lina-kv-"));
  try { await delo(root); } finally { await rm(root, { recursive: true, force: true }); }
}
const cakaj = async (pogoj: () => boolean) => {
  for (let i = 0; i < 200 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(pogoj(), "pogoj ni izpolnjen");
};

test("F: zahteva kanala je v shrambi; lastnik dovoli; telefon je v svojem seznamu ne vidi", async () => {
  await zRoot(async (root) => {
    const odlocitve: boolean[] = [];
    premostiOdobritevKanala(root, O, async (d) => { odlocitve.push(d); });
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka");
    assert.ok(v, "vprasanje ni nastalo");
    assert.equal(v!.vrsta, "kanal");
    assert.match(v!.predogled, /git status/);
    assert.equal(S.telefonVprasanja(root).vprasanja.length, 0, "telefon ze vidi zahtevo po poti kanala");
    await assert.rejects(S.odgovoriNaVprasanje(root, v!.id, "dovoli", v!.zgostitev, "naprava:tel-1"), { razlog: "telefon-ne-dovoli" });
    await S.odgovoriNaVprasanje(root, v!.id, "dovoli", v!.zgostitev, "lastnik");
    await cakaj(() => odlocitve.length === 1);
    assert.deepEqual(odlocitve, [true]);
  });
});

test("F: dovoljenje s telefona most ne izvede, tudi ce bi ga shramba sprejela", async () => {
  const pravilo = PRAVILA_VRST.kanal as { telefonDovoli: boolean };
  const prej = pravilo.telefonDovoli;
  pravilo.telefonDovoli = true;
  try {
    await zRoot(async (root) => {
      const odlocitve: boolean[] = [];
      premostiOdobritevKanala(root, { ...O, zahtevaId: "fghij" }, async (d) => { odlocitve.push(d); });
      const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.stanje === "caka")!;
      await S.odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "naprava:tel-1");
      await new Promise((r) => setTimeout(r, 40));
      assert.deepEqual(odlocitve, []);
    });
  } finally {
    pravilo.telefonDovoli = prej;
  }
});

test("F: podpis telefona zapre vprasanje in kanala ne poklice drugic", async () => {
  await zRoot(async (root) => {
    const odlocitve: boolean[] = [];
    premostiOdobritevKanala(root, { ...O, zahtevaId: "bcdef" }, async (d) => { odlocitve.push(d); });
    zapriPremoscenoOdobritev("bcdef", true, "naprava:tel-1");
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(odlocitve, []);
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.vrsta === "kanal");
    assert.equal(v?.stanje, "dovoljeno");
    assert.equal(v?.kdo, "naprava:tel-1");
  });
});

test("F: konec naloge zapre premosceno vprasanje in kanala ne poklice", async () => {
  await zRoot(async (root) => {
    const odlocitve: boolean[] = [];
    premostiOdobritevKanala(root, { ...O, zahtevaId: "cdefg" }, async (d) => { odlocitve.push(d); });
    zapriPremosceneNaloge(O.chatId, "naloga");
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(odlocitve, []);
    const v = S.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.vrsta === "kanal");
    assert.equal(v?.stanje, "zavrnjeno");
    assert.equal(v?.kdo, "naloga");
  });
});
