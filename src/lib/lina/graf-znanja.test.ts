import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PRAZEN_GRAF_ZNANJA,
  izluciOznakeZnanja,
  jeUcnaZahteva,
  poisciRelevantneTrditve,
  posodobiGraf,
  zaznajFazoUcenja,
  zgradiOdsekGrafaZnanja,
} from "./graf-znanja.ts";
import { naloziGrafZnanja, obdelajOznakeZnanja, odsekGrafaZnanja } from "./graf-znanja.server.ts";

describe("graf znanja in 4-fazno učenje (desktop)", () => {
  it("prepozna učne in vadbene zahteve ter faze", () => {
    assert.equal(jeUcnaZahteva("Nauči me, kako delujejo vektorske baze"), true);
    assert.equal(jeUcnaZahteva("Preveri moje znanje o Docker omrežjih"), true);
    assert.equal(jeUcnaZahteva("Kakšno bo vreme jutri?"), false);

    assert.equal(zaznajFazoUcenja("Nauči me Rust lastništvo"), "izmeri");
    assert.equal(zaznajFazoUcenja("Pripravi načrt učenja za Kubernetes"), "nacrtuj");
    assert.equal(zaznajFazoUcenja("Mislim da se vrednost premakne"), "nauci");
    assert.equal(zaznajFazoUcenja("Vadba za SQL indekse"), "vadba");
  });

  it("izlušči oznake [[znanje: ...]], odstrani iz prikaza in posodobi graf brez podvajanja", () => {
    const odgovor =
      "Odličen razmislek! Zdaj je jasno, zakaj B-tree pospeši iskanje.\n" +
      "[[znanje: SQL indeksi | razumljeno | B-tree indeks omogoča logaritemsko iskanje po urejenih ključih | urejeni ključi; manj branj z diska]]";
    const { cisto, predlogi } = izluciOznakeZnanja(odgovor);
    assert.equal(cisto, "Odličen razmislek! Zdaj je jasno, zakaj B-tree pospeši iskanje.");
    assert.equal(predlogi.length, 1);
    assert.equal(predlogi[0].tema, "SQL indeksi");
    assert.equal(predlogi[0].status, "razumljeno");
    assert.deepEqual(predlogi[0].predpostavke, ["urejeni ključi", "manj branj z diska"]);

    const g1 = posodobiGraf(PRAZEN_GRAF_ZNANJA, predlogi[0], "2026-12-01T18:00:00.000Z");
    const g2 = posodobiGraf(g1, { ...predlogi[0], status: "zmeda" }, "2026-12-01T18:05:00.000Z");
    assert.equal(g2.trditve.length, 1);
    assert.equal(g2.trditve[0].status, "zmeda");
  });

  it("vključi relevantne trditve iz grafa in zavrne zapis ob nezaupanem podatku", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "lina-graf-"));
    try {
      const cistoZavrnjeno = await obdelajOznakeZnanja(
        dir,
        "Povzetek.\n[[znanje: Zlonamerno | razumljeno | Ne sme se shraniti | vir]]",
        false,
      );
      assert.equal(cistoZavrnjeno, "Povzetek.");
      assert.equal((await naloziGrafZnanja(dir)).trditve.length, 0);

      const cistoShranjeno = await obdelajOznakeZnanja(
        dir,
        "Razloženo.\n[[znanje: Rust | zmeda | Izposoja (&mut) prepreči sočasno spreminjanje | ena spremenljiva referenca]]",
        true,
      );
      assert.equal(cistoShranjeno, "Razloženo.");
      const graf = await naloziGrafZnanja(dir);
      assert.equal(graf.trditve.length, 1);

      const odsek = await odsekGrafaZnanja(dir, "Nauči me Rust izposoje", "sl");
      assert.match(odsek, /Shranjeni graf znanja lastnika/);
      assert.match(odsek, /Izposoja/);
      assert.match(odsek, /Prilagodljivo 4-fazno učenje/);

      const zadetki = poisciRelevantneTrditve(graf, "Rust izposoja");
      assert.equal(zadetki.length, 1);
      assert.match(zgradiOdsekGrafaZnanja(graf, "Teach me Rust", "en"), /Adaptive 4-phase learning harness/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("tajnica (klici) nikoli ne uvaža grafa znanja ali sodelovanja modelov asistentke", () => {
    const mapa = path.resolve(import.meta.dirname ?? "src/lib/lina");
    const datotekeKlica = readdirSync(mapa).filter((f) => /klic|tajnic/i.test(f) && f.endsWith(".ts") && !f.endsWith(".test.ts"));
    for (const f of datotekeKlica) {
      const vsebina = readFileSync(path.join(mapa, f), "utf8");
      assert.doesNotMatch(vsebina, /graf-znanja|sodelovanje-modelov/, `Datoteka klica/tajnice ${f} ne sme uvažati grafa znanja ali sodelovanja modelov`);
    }
  });
});
