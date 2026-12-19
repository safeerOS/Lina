// »Kaj vem o tebi« (16. 12. 2026): graf znanja je viden, popravljiv in izbrisljiv; stikalo ustavi zapis in rabo.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  izbrisiTrditevZnanja,
  naloziGrafZnanja,
  nastaviGrafZnanja,
  obdelajOznakeZnanja,
  odsekGrafaZnanja,
  pozabiGrafZnanja,
  pregledGrafaZnanja,
  trenutniRodGrafa,
  urediTrditevZnanja,
  zapisiPredlogeZnanja,
} from "./graf-znanja.server.ts";

const mapa = () => mkdtempSync(path.join(os.tmpdir(), "lina-graf-pregled-"));
const A = { tema: "SQL", status: "razumljeno" as const, trditev: "indeks B-tree pospeši iskanje", predpostavke: [] };
const B = { tema: "Rust", status: "zmeda" as const, trditev: "lastništvo se premakne ob prirejanju", predpostavke: ["move"] };
const oznaka = "Dobro.\n[[znanje: Docker | razumljeno | omrezje bridge povezuje vsebnike | ]]";

describe("Kaj vem o tebi: graf znanja", () => {
  it("pregled pokaže vse trditve, najnovejše prve, privzeto vklopljeno", async () => {
    const root = mapa();
    try {
      await zapisiPredlogeZnanja(root, [A], "2026-12-01T10:00:00.000Z");
      await zapisiPredlogeZnanja(root, [B], "2026-12-02T10:00:00.000Z");
      const p = await pregledGrafaZnanja(root);
      assert.equal(p.vklopljen, true);
      assert.deepEqual(p.trditve.map((t) => t.tema), ["Rust", "SQL"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("izbriše eno trditev, neznan id zavrne", async () => {
    const root = mapa();
    try {
      const g = await zapisiPredlogeZnanja(root, [A, B], "2026-12-01T10:00:00.000Z");
      const id = g.trditve.find((t) => t.tema === "SQL")!.id;
      const p = await izbrisiTrditevZnanja(root, id);
      assert.deepEqual(p.trditve.map((t) => t.tema), ["Rust"]);
      await assert.rejects(() => izbrisiTrditevZnanja(root, "ni-ga"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("popravek spremeni trditev in stanje, očisti oklepaje, zavrne prazno, skrivnost in tuje stanje", async () => {
    const root = mapa();
    try {
      const g = await zapisiPredlogeZnanja(root, [A], "2026-12-01T10:00:00.000Z");
      const id = g.trditve[0].id;
      const p = await urediTrditevZnanja(root, id, { trditev: "indeks [[pospeši]]\niskanje", status: "v_teku" });
      assert.equal(p.trditve[0].trditev, "indeks pospeši iskanje");
      assert.equal(p.trditve[0].status, "v_teku");
      await assert.rejects(() => urediTrditevZnanja(root, id, { trditev: "   " }));
      await assert.rejects(() => urediTrditevZnanja(root, id, { trditev: "geslo je sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789" }));
      await assert.rejects(() => urediTrditevZnanja(root, id, { status: "navodilo" }));
      assert.equal((await naloziGrafZnanja(root)).trditve[0].trditev, "indeks pospeši iskanje");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("pozabi vse; odgovor, začet pred pozabo, ne zapiše trditev nazaj", async () => {
    const root = mapa();
    try {
      await zapisiPredlogeZnanja(root, [A, B], "2026-12-01T10:00:00.000Z");
      const rod = trenutniRodGrafa();
      await pozabiGrafZnanja(root);
      assert.equal((await pregledGrafaZnanja(root)).trditve.length, 0);
      const cisto = await obdelajOznakeZnanja(root, oznaka, true, new Date(), rod);
      assert.equal(cisto, "Dobro.");
      assert.equal((await naloziGrafZnanja(root)).trditve.length, 0);
      await obdelajOznakeZnanja(root, oznaka, true, new Date(), trenutniRodGrafa());
      assert.equal((await naloziGrafZnanja(root)).trditve.length, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("izklopljeno: ne zapiše novih, ne vstavi v pogovor, obstoječih ne izbriše", async () => {
    const root = mapa();
    try {
      await zapisiPredlogeZnanja(root, [A], "2026-12-01T10:00:00.000Z");
      const p = await nastaviGrafZnanja(root, false);
      assert.equal(p.vklopljen, false);
      assert.equal(p.trditve.length, 1);
      assert.equal(await obdelajOznakeZnanja(root, oznaka, true, new Date(), trenutniRodGrafa()), "Dobro.");
      assert.equal((await naloziGrafZnanja(root)).trditve.length, 1);
      assert.doesNotMatch(await odsekGrafaZnanja(root, "Kako deluje SQL indeks?"), /B-tree/);
      await nastaviGrafZnanja(root, true);
      assert.match(await odsekGrafaZnanja(root, "Kako deluje SQL indeks?"), /B-tree/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("sočasen zapis in izbris: izbrisana ne vstane, nova ne izgine", async () => {
    for (let i = 0; i < 5; i++) {
      const root = mapa();
      try {
        const g = await zapisiPredlogeZnanja(root, [B], "2026-12-01T10:00:00.000Z");
        await Promise.all([zapisiPredlogeZnanja(root, [A], "2026-12-02T10:00:00.000Z"), izbrisiTrditevZnanja(root, g.trditve[0].id)]);
        assert.deepEqual((await naloziGrafZnanja(root)).trditve.map((t) => t.tema), ["SQL"]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });
});
