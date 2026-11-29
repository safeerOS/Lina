/**
 * NALOGA-48 (znanje iz clankov): izboljsave z meritvijo (sklop-0213/POROCILO-48.md, razdelek 4). Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { isci, nastaviSpominBaze, ubeziPoizvedboFts, zapisiObrat, zapriVseSpominBaze } from "./spomin-baza.server.ts";

const temps: string[] = [];
afterEach(async () => {
  zapriVseSpominBaze();
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("naloga 48: iskanje po spominu ujame drugo obliko besede (krajsanje poizvedbe)", () => {
  it("»zobozdravniku« najde zapis z »zobozdravnik«, »knjigovodjo« zapis s »knjigovodkinjo«", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n48-"));
    temps.push(dir);
    await nastaviSpominBaze(true, dir);
    const zapisi = [
      "Zobozdravnik je preventivni pregled prestavil na 14. december ob 10.30.",
      "Sestanek s knjigovodkinjo o letnem obracunu bo v cetrtek popoldne.",
      "Racun za elektriko za oktober znasa 84,20 evra.",
    ];
    for (const [i, besedilo] of zapisi.entries()) await zapisiObrat({ seja: "s1", vloga: "lastnik", besedilo, cas: 1_700_000_000_000 + i }, { dir });
    const z1 = await isci("Kdaj grem k zobozdravniku?", 3, { dir, katerakoli: true });
    assert.ok(z1.some((o) => o.besedilo.startsWith("Zobozdravnik")), JSON.stringify(z1));
    const z2 = await isci("Kdaj se dobim s knjigovodjo?", 3, { dir, katerakoli: true });
    assert.ok(z2.some((o) => o.besedilo.startsWith("Sestanek s knjigovodkinjo")), JSON.stringify(z2));
  });

  it("krajsa samo v nacinu »katerakoli«; strogi nacin (vse besede) ostane dobeseden", () => {
    assert.equal(ubeziPoizvedboFts("zobozdravniku", true), '"zoboz"*');
    assert.equal(ubeziPoizvedboFts("zobozdravniku"), '"zobozdravniku"*');
    // dve obliki iste besede po krajsanju ne podvojita izraza
    assert.equal(ubeziPoizvedboFts("zobozdravnik zobozdravniku pes", true), '"zoboz"* OR "pes"*');
    // stevilke (telefon, znesek, ID) ostanejo cele, sicer bi »12345678« zadel vsako stevilko z istim zacetkom (slepi pregled N48)
    assert.equal(ubeziPoizvedboFts("klic 040123456", true), '"klic"* OR "040123456"*');
    // sumniki stejejo kot en znak
    assert.equal(ubeziPoizvedboFts("čežanovčanih", true), '"čežan"*');
  });
});
