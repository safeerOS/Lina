import assert from "node:assert/strict";
import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  posnemiDatoteke,
  PrekinjevalecZanke,
  preveriDejanskeSpremembe,
  primerjajPosnetka,
  zaznajVrtenjeVKrogu,
} from "./cilj-naloge.server.ts";

describe("cilj-naloge.server: dokaz sprememb in prekinjevalec zanke", () => {
  it("zazna no-op (brez dejanskih sprememb) in potrdi ustvarjene, spremenjene ter izbrisane datoteke", async () => {
    const mapa = await mkdtemp(path.join(os.tmpdir(), "lina-cilj-"));
    try {
      const f1 = path.join(mapa, "a.txt");
      const f2 = path.join(mapa, "b.txt");
      const f3 = path.join(mapa, "c.txt");
      await writeFile(f1, "prva vsebina", "utf8");
      await writeFile(f2, "za izbris", "utf8");

      const pred = await posnemiDatoteke([f1, f2, f3], mapa);

      // No-op: prepis z enako vsebino ne sme veljati kot sprememba
      await writeFile(f1, "prva vsebina", "utf8");
      const brez = await preveriDejanskeSpremembe(pred, [f1, f2, f3], mapa);
      assert.equal(brez.spremenjeno, false);
      assert.equal(brez.ustvarjene.length, 0);
      assert.equal(brez.spremenjene.length, 0);
      assert.equal(brez.izbrisane.length, 0);
      assert.match(brez.povzetek, /no-op/i);

      // Dejanske spremembe: f1 spremenjena, f2 izbrisana, f3 ustvarjena
      await writeFile(f1, "spremenjena vsebina", "utf8");
      await unlink(f2);
      await writeFile(f3, "nova datoteka", "utf8");

      const po = await posnemiDatoteke([f1, f2, f3], mapa);
      const razlika = primerjajPosnetka(pred, po);
      assert.equal(razlika.spremenjeno, true);
      assert.deepEqual(razlika.ustvarjene, [f3]);
      assert.deepEqual(razlika.spremenjene, [f1]);
      assert.deepEqual(razlika.izbrisane, [f2]);
    } finally {
      await rm(mapa, { recursive: true, force: true });
    }
  });

  it("zazna ponavljajoco se napako in prekine vrtenje v krogu", () => {
    const prek = new PrekinjevalecZanke({ najvecEnakihNapak: 3, najvecBrezNapredka: 5 });
    assert.equal(prek.zabelezi({ orodje: "bash", uspeh: false, napaka: "ENOENT: manjka datoteka" }).prekinjeno, false);
    assert.equal(prek.zabelezi({ orodje: "bash", uspeh: false, napaka: "ENOENT:  manjka   datoteka" }).prekinjeno, false);
    const st = prek.zabelezi({ orodje: "bash", uspeh: false, napaka: "enoent: manjka datoteka" });
    assert.equal(st.prekinjeno, true);
    assert.equal(st.razlog, "ponavljajoca-napaka");
    assert.equal(st.stevecEnakihNapak, 3);
  });

  it("zazna zaporedne korake brez napredka in ponastavi stevec ob pravem napredku", () => {
    const ok = zaznajVrtenjeVKrogu(
      [
        { orodje: "edit", uspeh: true, spremenjeno: false, izid: "brez sprememb" },
        { orodje: "edit", uspeh: true, spremenjeno: false, izid: "brez sprememb" },
        { orodje: "edit", uspeh: true, spremenjeno: true, izid: "popravljeno" },
        { orodje: "edit", uspeh: true, spremenjeno: false, izid: "ok" },
      ],
      { najvecBrezNapredka: 3 },
    );
    assert.equal(ok.prekinjeno, false);

    const stop = zaznajVrtenjeVKrogu(
      [
        { orodje: "edit", uspeh: true, spremenjeno: false, izid: "isto" },
        { orodje: "edit", uspeh: true, spremenjeno: false, izid: "isto" },
        { orodje: "edit", uspeh: true, spremenjeno: false, izid: "isto" },
      ],
      { najvecBrezNapredka: 3 },
    );
    assert.equal(stop.prekinjeno, true);
    assert.equal(stop.razlog, "brez-napredka");
  });

  it("zazna prevec zaporednih razlicnih napak", () => {
    const st = zaznajVrtenjeVKrogu(
      [
        { orodje: "t", uspeh: false, napaka: "e1", spremenjeno: true },
        { orodje: "t", uspeh: false, napaka: "e2", spremenjeno: true },
        { orodje: "t", uspeh: false, napaka: "e3", spremenjeno: true },
      ],
      { najvecZaporednihNapak: 3, najvecEnakihNapak: 5, najvecBrezNapredka: 5 },
    );
    assert.equal(st.prekinjeno, true);
    assert.equal(st.razlog, "zaporedne-napake");
  });
});
