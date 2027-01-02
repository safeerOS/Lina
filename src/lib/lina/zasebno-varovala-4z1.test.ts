/**
 * 4/Z1: varovalo zasebnosti mora nastavitve brati SKALDO (eno branje), ne dvakrat — drugo branje, ki ob napaki tiho
 * vrne privzeto (fail-open brez pravila), je odpravljeno z razčlenjevalcem iz istega branja.
 * Opomba: same dirke (drugo branje ob napaki) ni mogoče deterministično ponoviti brez mockanja readJsonFile, zato je
 * ta test regresijski (varovalo bere pravilno + fail-closed) + strukturna garanca (eno branje) je v kodi.
 */
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { nacinZasebnega, zasebnoBlokiraOblak, zasebnoPraviloVklopljeno, zasebnoVOblakDovoljeno } from "./zasebno-varovala.server.ts";

async function mapaZ(nastavitve: unknown): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-zasebno-4z1-"));
  await writeFile(path.join(dir, "izbira-mozganov.json"), typeof nastavitve === "string" ? nastavitve : JSON.stringify(nastavitve));
  return dir;
}

describe("4/Z1: varovalo bere nastavitve dosledno (eno branje, fail-closed)", () => {
  it("zasebnoLokalno:true => nacin nikoli, pravilo vklopljeno, oblak blokiran", async () => {
    const dir = await mapaZ({ samodejno: true, zasebnoLokalno: true, prvi: {} });
    assert.equal(await nacinZasebnega(dir), "nikoli");
    assert.equal(await zasebnoPraviloVklopljeno(dir), true);
    assert.equal(await zasebnoVOblakDovoljeno(dir, "pogovor"), false);
    assert.equal(await zasebnoBlokiraOblak(dir, "gemini", "pogovor"), true);
    assert.equal(await zasebnoBlokiraOblak(dir, "custom", "pogovor"), false, "custom (lasten strežnik) je izvzet");
  });

  it("pokvarjena datoteka => fail-closed (pravilo velja, ni tihe izklopljenosti)", async () => {
    const dir = await mapaZ("{ to ni veljaven json");
    assert.equal(await nacinZasebnega(dir), "nikoli");
    assert.equal(await zasebnoPraviloVklopljeno(dir), true);
  });

  it("neveljavna vrstica stikala (zasebnoLokalno: 'yes') => fail-closed, ne tiho izklopljeno", async () => {
    const dir = await mapaZ({ samodejno: true, zasebnoLokalno: "yes", prvi: {} });
    assert.equal(await nacinZasebnega(dir), "nikoli");
    assert.equal(await zasebnoPraviloVklopljeno(dir), true);
  });

  it("brez datoteke => privzeto (samodejno), pravilo ni vklopljeno", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-zasebno-4z1-prazno-"));
    assert.equal(await nacinZasebnega(dir), "samodejno");
    assert.equal(await zasebnoPraviloVklopljeno(dir), false);
  });
});