import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  dodajAliPosodobiRacunalnik,
  odstraniRacunalnik,
  preberiSeznanjeneRacunalnike,
  izberiRacunalnikZaNalogo,
  uskladiKljuceZDrugimiRacunalniki,
  type SeznanjenRacunalnik,
  posodobiRacunalnike,
} from "./racunalniki-mreza.server.ts";

test("Naloga 34: shranjevanje, dodajanje in odstranjevanje seznanjenih racunalnikov", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lina-rac-test-"));
  try {
    const r1: Omit<SeznanjenRacunalnik, "zadnjaSinhronizacija" | "zadnjaObremenitev"> = {
      id: "n-1111222233334444",
      ime: "Testni PC 1",
      odtis: "abcdef1234567890abcdef1234567890",
      naslov: "192.168.1.50",
      vrata: 8446,
      dovoliPredajo: true,
    };

    const poDodajanju = await dodajAliPosodobiRacunalnik(r1, dir);
    assert.equal(poDodajanju.length, 1);
    assert.equal(poDodajanju[0].ime, "Testni PC 1");

    const prebrano = await preberiSeznanjeneRacunalnike(dir);
    assert.equal(prebrano.length, 1);
    assert.equal(prebrano[0].id, "n-1111222233334444");

    const poOdstranitvi = await odstraniRacunalnik("n-1111222233334444", dir);
    assert.equal(poOdstranitvi.length, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Naloga 34: razdelitev dela po obremenitvi - miren lokalni racunalnik ne preda naloge", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lina-rac-test-"));
  try {
    const izbira = await izberiRacunalnikZaNalogo(dir, {
      lokalnaObremenitev: () => ({ ime: "Glavni PC", jedra: 4, obremenitev5: 1.0, prostMb: 8000 }),
    });

    assert.equal(izbira.cilj, "lokalno");
    assert.match(izbira.razlog, /primerno razbremenjen/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Naloga 34: razdelitev dela po obremenitvi - preobremenjen lokalni racunalnik preda nalogo najmanj obremenjenemu", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lina-rac-test-"));
  try {
    await dodajAliPosodobiRacunalnik({
      id: "n-pc-tezak",
      ime: "Tezki PC",
      odtis: "odtis-tezki",
      naslov: "192.168.1.51",
      dovoliPredajo: true,
    }, dir);

    await dodajAliPosodobiRacunalnik({
      id: "n-pc-lahek",
      ime: "Lahki PC",
      odtis: "odtis-lahki",
      naslov: "192.168.1.52",
      dovoliPredajo: true,
    }, dir);

    // NALOGA-102: izbira bere shranjeno zadnjo meritev (brez omrezja) in samo seznanjene racunalnike (s kljucem)
    const zdaj = Date.parse("2026-11-30T10:00:00Z");
    const preverjenoOb = new Date(zdaj - 30_000).toISOString();
    await posodobiRacunalnike((sez) => sez.map((r) => ({
      ...r,
      kljuc: "kljuc-" + r.id,
      zadnjaObremenitev: r.id === "n-pc-tezak"
        ? { dosegljiv: true, jedra: 4, obremenitev5: 4.0, prostMb: 4000, preverjenoOb }
        : { dosegljiv: true, jedra: 4, obremenitev5: 0.8, prostMb: 6000, preverjenoOb },
    })), dir);
    const izbira = await izberiRacunalnikZaNalogo(dir, {
      lokalnaObremenitev: () => ({ ime: "Glavni PC", jedra: 4, obremenitev5: 6.0, prostMb: 4000 }), // obremenitev 1.5/jedro > 1.25
      zdaj,
    });

    assert.equal(izbira.cilj, "oddaljeno");
    assert.equal(izbira.racunalnik?.id, "n-pc-lahek");
    assert.equal(izbira.racunalnik?.ime, "Lahki PC");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Naloga 34: razdelitev dela preskoci oddaljen racunalnik s premalo RAM-a (< 1500 MB)", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lina-rac-test-"));
  try {
    await dodajAliPosodobiRacunalnik({
      id: "n-pc-brez-rama",
      ime: "Brez RAM PC",
      odtis: "odtis-ram",
      naslov: "192.168.1.53",
      dovoliPredajo: true,
    }, dir);

    await posodobiRacunalnike((sez) => sez.map((r) => ({
      ...r,
      kljuc: "kljuc-" + r.id,
      zadnjaObremenitev: { dosegljiv: true, jedra: 4, obremenitev5: 0.1, prostMb: 800, preverjenoOb: new Date().toISOString() }, // < 1500 MB
    })), dir);
    const izbira = await izberiRacunalnikZaNalogo(dir, {
      lokalnaObremenitev: () => ({ ime: "Glavni PC", jedra: 4, obremenitev5: 6.0, prostMb: 4000 }),
    });

    assert.equal(izbira.cilj, "lokalno");
    assert.match(izbira.razlog, /nedosegljivi, brez sveze meritve ali bolj obremenjeni/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Naloga 35: uskladitev kljucev z drugimi racunalniki", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "lina-rac-test-"));
  try {
    await dodajAliPosodobiRacunalnik({
      id: "n-pc-2",
      ime: "Drugi PC",
      odtis: "odtis-pc-2",
      naslov: "192.168.1.60",
    }, dir);

    let klican = false;
    const izid = await uskladiKljuceZDrugimiRacunalniki(dir, {
      izmenjava: async (r) => {
        if (r.id === "n-pc-2") {
          klican = true;
          return true;
        }
        return false;
      },
    });

    assert.equal(klican, true);
    assert.deepEqual(izid.uspesni, ["Drugi PC"]);
    assert.equal(izid.neuspesni.length, 0);

    const poSinhronu = await preberiSeznanjeneRacunalnike(dir);
    assert.ok(poSinhronu[0].zadnjaSinhronizacija);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
