/** G5: nacrt (koraki) je del tega, kar lastnik potrdi: brisanje, preurejanje, »da« velja za ta nacrt. Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { nastaviKorake, odpriProjekt, potrdiListino, preberiProjekt } from "./projekt.server.ts";
import { zgostitevListine } from "./projekt.ts";

const CILJ = "Naredi stran:\n1. Napisi datoteko podatki.json z demo podatki\n2. Napisi datoteko index.html, ki bere podatki.json\n3. Preveri, da stran prikaze podatke";
const zMapo = async (fn: (dir: string) => Promise<void>) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-koraki-"));
  try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
};

describe("G5: lastnik uredi nacrt pred potrditvijo", () => {
  it("brisanje in preureditev: odvisnosti po novem vrstnem redu, zgostitev se spremeni, stara potrditev ne velja", async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, CILJ, { delovnaMapa: dir });
      assert.deepEqual(p.koraki.map((k) => k.id), ["k1", "k2", "k3"]);
      const staraZgostitev = p.listina!.zgostitev;
      const u = await nastaviKorake(dir, p.id, ["k3", "k1"]);
      assert.deepEqual(u.koraki.map((k) => k.id), ["k3", "k1"]);
      assert.deepEqual(u.koraki.map((k) => k.odvisnosti), [[], ["k3"]]);
      assert.deepEqual(u.koraki.map((k) => k.stanje), ["pripravljen", "cakam"]);
      assert.deepEqual(u.koraki[1]!.merila, u.merila.map((m) => m.id), "zadnji korak nosi vsa merila");
      assert.notEqual(u.listina!.zgostitev, staraZgostitev);
      assert.equal(u.listina!.zgostitev, zgostitevListine(u.id, u.listina!, u.merila, u.koraki));
      await assert.rejects(() => potrdiListino(dir, p.id, staraZgostitev), /zgostitev/i);
      const potrjen = await potrdiListino(dir, p.id, u.listina!.zgostitev);
      assert.equal(potrjen.faza, "izvajam");
      assert.equal(potrjen.koraki[0]!.stanje, "tece");
      assert.ok(await preberiProjekt(dir, p.id), "zapis ostane veljaven (podpis)");
    });
  });

  it("neveljavni seznami se zavrnejo; po potrditvi korakov ni vec mogoce spreminjati", async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, CILJ, { delovnaMapa: dir });
      for (const slab of [[], ["k1", "k1"], ["k9"], "k1", ["k1", 2], ["k1", "k2", "k3", "k4"]]) {
        await assert.rejects(() => nastaviKorake(dir, p.id, slab), /./, JSON.stringify(slab));
      }
      assert.deepEqual((await preberiProjekt(dir, p.id))!.koraki.map((k) => k.id), ["k1", "k2", "k3"], "zavrnjeno ne spremeni nacrta");
      await potrdiListino(dir, p.id, p.listina!.zgostitev);
      await assert.rejects(() => nastaviKorake(dir, p.id, ["k1"]), /pred potrditvijo/);
    });
  });

  it("urejeno besedilo in nov korak: navodilo iz lastnikovega besedila, zgostitev se spremeni, najvec 6 korakov", async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, CILJ, { delovnaMapa: dir });
      const u = await nastaviKorake(dir, p.id, ["k1", { id: "k2", besedilo: "  Napisi index.html in ga   poveži s podatki " }, "k3", { besedilo: "Dodaj tiskanje strani" }]);
      assert.deepEqual(u.koraki.map((k) => k.id), ["k1", "k2", "k3", "k4"]);
      assert.equal(u.koraki[1]!.navodilo, "Napisi index.html in ga poveži s podatki");
      assert.equal(u.koraki[3]!.navodilo, "Dodaj tiskanje strani");
      assert.deepEqual(u.koraki[3]!.odvisnosti, ["k3"]);
      assert.notEqual(u.listina!.zgostitev, p.listina!.zgostitev);
      for (const slab of [[{ besedilo: "ab" }], [{ id: "k9", besedilo: "neznan korak" }], Array.from({ length: 7 }, (_, i) => ({ besedilo: `korak stevilka ${i}` }))]) {
        await assert.rejects(() => nastaviKorake(dir, p.id, slab), /./);
      }
    });
  });

  it("projekt z enim korakom ima isto zgostitev kot pred G5 (zapisi se ne pokvarijo)", async () => {
    await zMapo(async (dir) => {
      const p = await odpriProjekt(dir, "Naredi index.html stran brez objave", { delovnaMapa: dir });
      assert.equal(p.koraki.length, 1);
      assert.equal(p.listina!.zgostitev, zgostitevListine(p.id, p.listina!, p.merila), "brez korakov v zgostitvi");
    });
  });
});
