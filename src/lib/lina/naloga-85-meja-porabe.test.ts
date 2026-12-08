/**
 * NALOGA-85: meja porabe modelov (uporabnik ne sme dobiti nepricakovanega racuna).
 * 1. presezenaMeja (proracun naloge orkestratorja): meje dobesedno, vrstni red razlogov, proracunKroga.
 * 2. Dnevna meja placljivih ponudnikov: 80 % opozorilo, 100 % vprasanje (gumb), klic tajnice nikoli ustavljen,
 *    lokalni in brezplacni modeli se ne stejejo, nov dan, nastavitev skozi streznisko funkcijo (lastnik).
 * Komentarji brez sumnikov.
 */
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { presezenaMeja, proracunKroga, type Proracun } from "./orkestrator.ts";
import {
  danPorabe,
  mejaDanes,
  normirajDnevnik,
  normirajMejoPorabe,
  povzetekPorabe,
  prazenDnevnik,
  pristejPorabo,
  razberiVnosMeje,
  PRIVZETA_MEJA_PORABE,
  stejeVMejo,
  stopnjaMeje,
} from "./meja-porabe.ts";
import {
  nadaljujPorabaDanes,
  opozoriloDnevneMeje,
  pocistiStanjaPorabe,
  pristejDnevniPorabi,
  shraniMejoPorabe,
  stanjeMejePorabe,
  zavrnitevDnevneMeje,
  SPOROCILO_DNEVNA_MEJA,
  SPOROCILO_DNEVNA_MEJA_EN,
} from "./meja-porabe.server.ts";
import { ALIAS_LOKALNIH } from "./izbira-mozganov.ts";
import { setupOwner } from "./auth.server.ts";
import { callProvider, callProviderZOrodji, nastaviMapoPorabeZaPreizkus } from "./providers.ts";
import { USTAVLJENO_DNEVNA_MEJA, ustvariOrkestrator } from "./orkestrator.server.ts";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";

const P: Proracun = { najvecKorakov: 40, najvecZetonov: 400_000, rokMs: 2_700_000, najvecPonovitev: 3 };
const por = (vhod: number, izhod: number) => ({ vhod, izhod, klici: 1, ocenjeno: false });

describe("NALOGA-85: presezenaMeja (proracun naloge)", () => {
  it("koraki: 39 ne, 40 da (meja je vkljucena)", () => {
    assert.equal(presezenaMeja(P, por(0, 0), 0, 39), null);
    assert.equal(presezenaMeja(P, por(0, 0), 0, 40), "koraki");
  });
  it("zetoni: vhod + izhod 399 999 ne, 400 000 da; steje vsota, ne vsak posebej", () => {
    assert.equal(presezenaMeja(P, por(300_000, 99_999), 0, 0), null);
    assert.equal(presezenaMeja(P, por(300_000, 100_000), 0, 0), "zetoni");
    assert.equal(presezenaMeja(P, por(0, 400_000), 0, 0), "zetoni");
    assert.equal(presezenaMeja(P, por(400_000, 0), 0, 0), "zetoni");
  });
  it("cas: 2 699 999 ms ne, 2 700 000 ms da", () => {
    assert.equal(presezenaMeja(P, por(0, 0), 2_699_999, 0), null);
    assert.equal(presezenaMeja(P, por(0, 0), 2_700_000, 0), "cas");
  });
  it("vrstni red: koraki pred zetoni pred casom", () => {
    assert.equal(presezenaMeja(P, por(400_000, 0), 2_700_000, 40), "koraki");
    assert.equal(presezenaMeja(P, por(400_000, 0), 2_700_000, 0), "zetoni");
  });
  it("proracunKroga: krog 0 = meja, krog 2 = trikratna, vec ne (NAJVEC_KROGOV 2)", () => {
    assert.deepEqual(proracunKroga(P, 0), P);
    const k2 = proracunKroga(P, 2);
    assert.equal(k2.najvecKorakov, 120);
    assert.equal(k2.najvecZetonov, 1_200_000);
    assert.equal(k2.rokMs, 8_100_000);
    assert.equal(k2.najvecPonovitev, 3, "meja ponovitev se s krogom ne povecuje");
    assert.deepEqual(proracunKroga(P, 9), k2);
    assert.deepEqual(proracunKroga(P, -1), P);
    // v drugem krogu 400 000 zetonov se ni meja
    assert.equal(presezenaMeja(proracunKroga(P, 1), por(400_000, 0), 0, 0), null);
    assert.equal(presezenaMeja(proracunKroga(P, 1), por(800_000, 0), 0, 0), "zetoni");
  });
});

describe("NALOGA-85: dnevna meja - cista logika", () => {
  it("privzeto izklopljena, 1 000 000 zetonov na dan; nastavitev omejena in brez tujih polj", () => {
    assert.deepEqual(PRIVZETA_MEJA_PORABE, { vklop: false, dnevnaMejaZetonov: 1_000_000 }); // lastnik 7. 12. 2026: privzeto izklopljena
    assert.deepEqual(normirajMejoPorabe(null), { vklop: false, dnevnaMejaZetonov: 1_000_000 });
    assert.deepEqual(normirajMejoPorabe({ vklop: false, dnevnaMejaZetonov: 250_000.7, x: 1 }), { vklop: false, dnevnaMejaZetonov: 250_000 });
    assert.equal(normirajMejoPorabe({ dnevnaMejaZetonov: 5 }).dnevnaMejaZetonov, 10_000, "spodnja meja");
    assert.equal(normirajMejoPorabe({ dnevnaMejaZetonov: 1e12 }).dnevnaMejaZetonov, 100_000_000, "zgornja meja");
    assert.equal(normirajMejoPorabe({ dnevnaMejaZetonov: Number.NaN }).dnevnaMejaZetonov, 1_000_000);
    assert.equal(normirajMejoPorabe({ vklop: "ne" }, { vklop: true, dnevnaMejaZetonov: 1_000_000 }).vklop, true, "vklop samo z bool");
  });
  it("vnos meje: locila tisocic sl/en, brez decimalk in eksponenta, v mejah", () => {
    assert.equal(razberiVnosMeje("250000"), 250_000);
    assert.equal(razberiVnosMeje("1.000.000"), 1_000_000);
    assert.equal(razberiVnosMeje("1,000,000"), 1_000_000);
    assert.equal(razberiVnosMeje(" 250 000 "), 250_000);
    for (const x of ["250000,00", "15000,5", "1e5", "9999", "100000001", "", "abc", "-50000", "1.00.000"]) assert.equal(razberiVnosMeje(x), null, x);
    assert.equal(razberiVnosMeje("100.000.000"), 100_000_000);
    assert.equal(razberiVnosMeje("10.000"), 10_000);
  });
  it("steje samo placljive: lokalni mozgani in :free ne, oblak, Grok, Vertex, lasten strezik in OmniRoute da", () => {
    assert.equal(stejeVMejo("custom", ALIAS_LOKALNIH), false);
    assert.equal(stejeVMejo("openrouter", "meta-llama/llama-3.3-70b-instruct:free"), false);
    assert.equal(stejeVMejo("openrouter", "openrouter/free"), false);
    for (const [p, m] of [["grok", "grok-4"], ["vertex", "gemini-3.1-pro"], ["claude", "claude-sonnet-5-5"], ["gemini", "gemini-3.8-flash"], ["custom", "qwen"], ["omniroute", "auto"]] as const) {
      assert.equal(stejeVMejo(p, m), true, `${p} ${m}`);
    }
  });
  it("dan po ljubljanskem casu (23:30 UTC 29. 11. je ze 30. 11.)", () => {
    assert.equal(danPorabe(new Date("2026-11-29T22:59:59Z")), "2026-11-29");
    assert.equal(danPorabe(new Date("2026-11-29T23:30:00Z")), "2026-11-30");
    assert.equal(danPorabe(new Date("2026-07-01T21:59:00Z")), "2026-07-01", "poletni cas");
    assert.equal(danPorabe(new Date("2026-07-01T22:00:00Z")), "2026-07-02");
  });
  it("stopnje: 799 999 pod, 800 000 opozorilo, 999 999 opozorilo, 1 000 000 dosezena; izklop nikoli ne ustavi", () => {
    const n = { vklop: true, dnevnaMejaZetonov: 1_000_000 };
    const d = prazenDnevnik();
    pristejPorabo(d, "2026-11-29", "grok", 799_999);
    assert.equal(stopnjaMeje(n, d, "2026-11-29"), "pod");
    pristejPorabo(d, "2026-11-29", "grok", 1);
    assert.equal(stopnjaMeje(n, d, "2026-11-29"), "opozorilo");
    pristejPorabo(d, "2026-11-29", "claude", 199_999);
    assert.equal(stopnjaMeje(n, d, "2026-11-29"), "opozorilo");
    pristejPorabo(d, "2026-11-29", "claude", 1);
    assert.equal(stopnjaMeje(n, d, "2026-11-29"), "dosezena");
    assert.equal(stopnjaMeje({ ...n, vklop: false }, d, "2026-11-29"), "izklopljeno");
    assert.equal(stopnjaMeje(n, d, "2026-11-30"), "pod", "nov dan zacne pri 0");
  });
  it("odobritev »nadaljuj danes« doda eno mejo samo za ta dan", () => {
    const n = { vklop: true, dnevnaMejaZetonov: 100_000 };
    const d = prazenDnevnik();
    pristejPorabo(d, "2026-11-29", "grok", 100_000);
    d.odobreno = { dan: "2026-11-29", krat: 1 };
    assert.equal(mejaDanes(n, d, "2026-11-29"), 200_000);
    assert.equal(stopnjaMeje(n, d, "2026-11-29"), "pod");
    assert.equal(mejaDanes(n, d, "2026-11-30"), 100_000, "odobritev ne velja jutri");
  });
  it("povzetek: danes in ta mesec, po ponudniku; drug mesec se ne steje", () => {
    const d = prazenDnevnik();
    pristejPorabo(d, "2026-10-31", "grok", 5);
    pristejPorabo(d, "2026-11-01", "grok", 10);
    pristejPorabo(d, "2026-11-29", "grok", 20);
    pristejPorabo(d, "2026-11-29", "vertex", 30);
    const p = povzetekPorabe({ vklop: true, dnevnaMejaZetonov: 1_000_000 }, d, new Date("2026-11-29T10:00:00Z"));
    assert.equal(p.danes.zetoni, 50);
    assert.equal(p.danes.klici, 2);
    assert.deepEqual(p.danes.poPonudniku, { grok: 20, vertex: 30 });
    assert.equal(p.mesec.zetoni, 60);
    assert.equal(p.mesec.klici, 3);
    assert.equal(p.meja, 1_000_000);
    assert.equal(p.stopnja, "pod");
  });
  it("dnevnik z diska: pokvarjene vrednosti in tuji kljuci zavrzeni, hrani najvec 62 dni", () => {
    const d = normirajDnevnik({ dnevi: { "2026-11-29": { zetoni: -5, klici: "x", poPonudniku: { grok: 3, zlo: 9 } }, "ni-dan": { zetoni: 1 } }, odobreno: { dan: "2026-11-29", krat: 1e9 } });
    assert.deepEqual(Object.keys(d.dnevi), ["2026-11-29"]);
    assert.deepEqual(d.dnevi["2026-11-29"], { zetoni: 0, klici: 0, poPonudniku: { grok: 3 } });
    assert.ok((d.odobreno?.krat ?? 0) <= 100);
    const e = prazenDnevnik();
    for (let i = 0; i < 70; i++) pristejPorabo(e, `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, "grok", 1);
    assert.equal(Object.keys(e.dnevi).length, 62);
    assert.equal(Object.keys(e.dnevi).sort()[0], "2026-01-09", "najstarejsi dnevi odidejo");
  });
  it("slepi pregled #4 in drugi krog #2, #3: danasnji dan se nikoli ne izbrise (prihodnji dnevi, ura v preteklosti); neveljaven dan zavrzen", () => {
    const dnevi: Record<string, unknown> = { "2026-02-30": { zetoni: 9 }, "9999-99-99": { zetoni: 9 }, "2026-11-29": { zetoni: 90_000, klici: 3 } };
    for (let i = 0; i < 62; i++) dnevi[`2027-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`] = { zetoni: 0 };
    const d = normirajDnevnik({ dnevi });
    assert.equal("2026-02-30" in d.dnevi || "9999-99-99" in d.dnevi, false);
    assert.equal(d.dnevi["2026-11-29"]?.zetoni, 90_000, "ob nalaganju danasnji ostane, tudi ob 62 prihodnjih");
    pristejPorabo(d, "2026-11-29", "grok", 10_000);
    assert.equal(d.dnevi["2026-11-29"]?.zetoni, 100_000, "ob pristevanju danasnji ostane");
    assert.ok(Object.keys(d.dnevi).length <= 62);
    assert.equal(stopnjaMeje({ vklop: true, dnevnaMejaZetonov: 100_000 }, d, "2026-11-29"), "dosezena");
    // ura v preteklosti (zagon brez NTP): pravi dnevi ostanejo
    const e = prazenDnevnik();
    pristejPorabo(e, "2026-11-29", "grok", 950_000);
    pristejPorabo(e, "2020-01-01", "grok", 1);
    assert.equal(e.dnevi["2026-11-29"]?.zetoni, 950_000, "ura v preteklosti ne izbrise pravega dne");
  });
});

describe("NALOGA-85: dnevna meja - streznik", () => {
  const zdaj = new Date("2026-11-29T10:00:00Z");
  async function pripravi(meja = 100_000) {
    pocistiStanjaPorabe();
    const dir = await mkdtemp(path.join(tmpdir(), "lina-85-"));
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniMejoPorabe({ vklop: true, dnevnaMejaZetonov: meja }, token, dir); // lastnik mejo vklopi sam (privzeto izklopljena)
    return { dir, token };
  }

  it("placljiv klic se steje in shrani na disk (prezivi ponovni zagon); lokalni in brezplacni ne", async () => {
    const { dir, token } = await pripravi();
    await pristejDnevniPorabi("grok", "grok-4", 1_000, { zdaj, dir });
    await pristejDnevniPorabi("custom", ALIAS_LOKALNIH, 50_000, { zdaj, dir });
    await pristejDnevniPorabi("openrouter", "x/y:free", 50_000, { zdaj, dir });
    const s = await stanjeMejePorabe(token, dir, zdaj);
    assert.equal(s.danes.zetoni, 1_000);
    assert.deepEqual(s.danes.poPonudniku, { grok: 1_000 });
    pocistiStanjaPorabe(); // »ponovni zagon«: stanje iz datoteke
    assert.equal((await stanjeMejePorabe(token, dir, zdaj)).danes.zetoni, 1_000);
    const disk = await readFile(path.join(dir, "poraba-dnevna.json"), "utf8");
    assert.equal(/grok-4|sporocil|kljuc/i.test(disk), false, "na disku samo stevila in ponudnik, ne model ali vsebina");
  });

  it("100 %: pogovor in naloge zavrnjeni z vprasanjem; klic tajnice (vsebinaKlica) nikoli, tudi pri 150 %", async () => {
    const { dir } = await pripravi();
    await pristejDnevniPorabi("grok", "grok-4", 99_999, { zdaj, dir });
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), null, "99 999 od 100 000 se gre");
    await pristejDnevniPorabi("grok", "grok-4", 1, { zdaj, dir });
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), SPOROCILO_DNEVNA_MEJA);
    await pristejDnevniPorabi("grok", "grok-4", 50_000, { zdaj, dir });
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", true, { zdaj, dir }), null, "klic tajnice se dokonca");
    assert.equal(await zavrnitevDnevneMeje("custom", ALIAS_LOKALNIH, false, { zdaj, dir }), null, "lokalni mozgani niso omejeni");
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj: new Date("2026-11-30T10:00:00Z"), dir }), null, "nov dan");
  });

  it("»Da, nadaljuj danes« (samo lastnik) doda eno mejo; ob ponovni meji Lina spet vprasa", async () => {
    const { dir, token } = await pripravi();
    await pristejDnevniPorabi("grok", "grok-4", 100_000, { zdaj, dir });
    await assert.rejects(nadaljujPorabaDanes(null, dir, zdaj));
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), SPOROCILO_DNEVNA_MEJA);
    const s = await nadaljujPorabaDanes(token, dir, zdaj);
    assert.equal(s.meja, 200_000);
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), null);
    await pristejDnevniPorabi("grok", "grok-4", 100_000, { zdaj, dir });
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), SPOROCILO_DNEVNA_MEJA);
  });

  it("80 %: opozorilo enkrat na mejo (ne ob vsakem sporocilu), v jeziku uporabnika", async () => {
    const { dir } = await pripravi();
    await pristejDnevniPorabi("grok", "grok-4", 79_999, { zdaj, dir });
    assert.equal(await opozoriloDnevneMeje("sl", { zdaj, dir }), null);
    await pristejDnevniPorabi("grok", "grok-4", 1, { zdaj, dir });
    const o = await opozoriloDnevneMeje("sl", { zdaj, dir });
    assert.match(o ?? "", /80 %/);
    assert.match(o ?? "", /80\.000 od 100\.000/);
    assert.equal(await opozoriloDnevneMeje("sl", { zdaj, dir }), null, "drugic isti dan ne");
    pocistiStanjaPorabe();
    assert.equal(await opozoriloDnevneMeje("sl", { zdaj, dir }), null, "tudi po ponovnem zagonu ne");
    const en = await (async () => {
      const x = await pripravi();
      await pristejDnevniPorabi("grok", "grok-4", 90_000, { zdaj, dir: x.dir });
      return opozoriloDnevneMeje("en", { zdaj, dir: x.dir });
    })();
    assert.match(en ?? "", /daily limit/i);
  });

  it("izklopljeno stikalo: nic ne ustavi in ne opozori, steje pa se naprej (pregled ostane resnicen)", async () => {
    const { dir, token } = await pripravi();
    await shraniMejoPorabe({ vklop: false }, token, dir);
    await pristejDnevniPorabi("grok", "grok-4", 500_000, { zdaj, dir });
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), null);
    assert.equal(await opozoriloDnevneMeje("sl", { zdaj, dir }), null);
    const s = await stanjeMejePorabe(token, dir, zdaj);
    assert.equal(s.danes.zetoni, 500_000);
    assert.equal(s.vklop, false);
    assert.equal(s.dnevnaMejaZetonov, 100_000, "delni popravek ne izbrise druge nastavitve");
  });

  it("slepi pregled #3: pokvarjena datoteka se premakne (.pokvarjen); neberljiva ne prepise stevca, meja velja v pomnilniku, nastavitev javi napako", async (t) => {
    const { dir, token } = await pripravi();
    await pristejDnevniPorabi("grok", "grok-4", 100_000, { zdaj, dir });
    pocistiStanjaPorabe();
    await writeFile(path.join(dir, "poraba-dnevna.json"), "{pokvarjeno", "utf8");
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), null);
    assert.equal((await stat(path.join(dir, "poraba-dnevna.json.pokvarjen"))).isFile(), true, "dokaz ostane");
    // neberljiva (EACCES): meja velja naprej s stevcem v pomnilniku, na disk se nic ne zapise (drugi krog #1)
    await pristejDnevniPorabi("grok", "grok-4", 100_000, { zdaj, dir });
    pocistiStanjaPorabe();
    const pot = path.join(dir, "poraba-dnevna.json");
    const prej = await readFile(pot, "utf8");
    if (process.platform === "win32" || process.getuid?.() === 0) return t.skip("chmod na Windows nic ne naredi, root bere vse: pogoj ne nastane");
    await chmod(pot, 0o000);
    try {
      await assert.rejects(readFile(pot, "utf8"), "kontrola: datoteka je res neberljiva");
      await assert.rejects(pristejDnevniPorabi("grok", "grok-4", 99_999, { zdaj, dir }), "zapis zavrnjen");
      assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), null, "99 999 v pomnilniku je se pod mejo");
      await pristejDnevniPorabi("grok", "grok-4", 1, { zdaj, dir }).catch(() => undefined);
      assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), SPOROCILO_DNEVNA_MEJA, "meja velja tudi brez diska");
      assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", true, { zdaj, dir }), null, "tajnica gre");
      assert.equal((await stanjeMejePorabe(token, dir, zdaj)).samoPomnilnik, true, "lastnik vidi, da stevec ni shranjen");
      // meja se v stanju samoPomnilnik lahko posodobi v pomnilniku brez prepisa neberljive datoteke na disku
      const posodobljena = await shraniMejoPorabe({ dnevnaMejaZetonov: 50_000 }, token, dir);
      assert.equal(posodobljena.dnevnaMejaZetonov, 50_000);
    } finally {
      await chmod(pot, 0o600);
    }
    assert.equal(await readFile(pot, "utf8"), prej, "stevec na disku ni prepisan");
  });

  it("slepi pregled #9: neuspel zapis nastavitve lastnik izve (ne lazen uspeh); stevec v pomnilniku steje naprej", async (t) => {
    const { dir, token } = await pripravi();
    await stanjeMejePorabe(token, dir, zdaj); // stanje nalozeno, nato mapa brez pisanja
    if (process.platform === "win32" || process.getuid?.() === 0) return t.skip("pogoj (mapa brez pisanja) ne nastane");
    await chmod(dir, 0o500);
    try {
      await assert.rejects(writeFile(path.join(dir, "kontrola.txt"), "x"), "kontrola: v mapo res ni mogoce pisati");
      await assert.rejects(shraniMejoPorabe({ dnevnaMejaZetonov: 50_000 }, token, dir));
      await assert.rejects(nadaljujPorabaDanes(token, dir, zdaj));
      await assert.rejects(pristejDnevniPorabi("grok", "grok-4", 100_000, { zdaj, dir }), "zapis stevca zavrnjen");
      assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), SPOROCILO_DNEVNA_MEJA, "stevec v pomnilniku velja");
      const s = await stanjeMejePorabe(token, dir, zdaj);
      assert.equal(s.dnevnaMejaZetonov, 100_000, "neuspel zapis ne spremeni nastavitve v pomnilniku");
      assert.equal(s.meja, 100_000, "neuspel zapis ne odobri nadaljevanja");
    } finally {
      await chmod(dir, 0o700);
    }
    await shraniMejoPorabe({ dnevnaMejaZetonov: 50_000 }, token, dir);
    assert.equal((await stanjeMejePorabe(token, dir, zdaj)).dnevnaMejaZetonov, 50_000, "po popravku pravic zapis uspe (vrsta zapisov ni obtičala)");
  });

  it("lastnik 7. 12. 2026: brez shranjene nastavitve (privzeto izklopljena) poraba nad 1 000 000 ne zavrne pogovora ne naloge in opozorila pri 80 % ni", async () => {
    pocistiStanjaPorabe();
    const dir = await mkdtemp(path.join(tmpdir(), "lina-85-"));
    const token = await setupOwner("geslo-test-1234", dir); // brez shraniMejoPorabe: velja privzeto
    await pristejDnevniPorabi("grok", "grok-4", 900_000, { zdaj, dir });
    assert.equal(await opozoriloDnevneMeje("sl", { zdaj, dir }), null, "90 % privzete meje: brez opozorila");
    await pristejDnevniPorabi("grok", "grok-4", 600_000, { zdaj, dir });
    assert.equal(await zavrnitevDnevneMeje("grok", "grok-4", false, { zdaj, dir }), null, "pogovor in naloga pri 1 500 000 nista zavrnjena");
    assert.equal(await opozoriloDnevneMeje("sl", { zdaj, dir }), null);
    const s = await stanjeMejePorabe(token, dir, zdaj);
    assert.equal(s.vklop, false);
    assert.equal(s.stopnja, "izklopljeno");
    assert.equal(s.danes.zetoni, 1_500_000, "steje se naprej");
    await assert.rejects(stat(path.join(dir, "meja-porabe.json")), "nastavitev se ne zapise sama");
  });

  it("nastavitve in pregled samo za lastnika", async () => {
    const { dir } = await pripravi();
    await assert.rejects(shraniMejoPorabe({ vklop: false }, null, dir));
    await assert.rejects(stanjeMejePorabe("napacen", dir, zdaj));
  });
});

describe("NALOGA-85: meja skozi prave poti (callProvider, orodja, pogovor, orkestrator)", () => {
  const praviFetch = globalThis.fetch;
  let staroOkolje: string | undefined;
  beforeEach(() => {
    staroOkolje = process.env.LINA_DATA;
    pocistiStanjaPorabe();
  });
  afterEach(() => {
    globalThis.fetch = praviFetch;
    nastaviMapoPorabeZaPreizkus(null);
    pocistiStanjaPorabe();
    if (staroOkolje === undefined) delete process.env.LINA_DATA;
    else process.env.LINA_DATA = staroOkolje;
  });
  async function pripravi(meja = 10_000) {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-85p-"));
    process.env.LINA_DATA = dir;
    nastaviMapoPorabeZaPreizkus(dir);
    const token = await setupOwner("geslo-test-1234", dir);
    await shraniMejoPorabe({ vklop: true, dnevnaMejaZetonov: meja }, token, dir); // lastnik mejo vklopi sam (privzeto izklopljena)
    return { dir, token };
  }
  const zdajSt = async (token: string, dir: string) => (await stanjeMejePorabe(token, dir)).danes.zetoni;
  async function pocakajZetone(token: string, dir: string, n: number) {
    const konec = Date.now() + ROK_CAKANJA_PREIZKUSA_MS;
    while (Date.now() < konec) {
      if ((await zdajSt(token, dir)) >= n) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail(`zetoni niso dosegli ${n} (${await zdajSt(token, dir)})`);
  }
  function gemini(stevec: { n: number }, usage: boolean) {
    globalThis.fetch = (async () => {
      stevec.n += 1;
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "Odgovor." }] } }], ...(usage ? { usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 400 } } : {}) }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
  }

  it("callProvider: uspel klic steje (brez usage ocena iz znakov); pri 100 % pogovor ne gre v omrezje, klic tajnice gre", async () => {
    const { dir, token } = await pripravi();
    const st = { n: 0 };
    gemini(st, true);
    await pristejDnevniPorabi("gemini", "gemini-3.8-flash", 8_000, { dir });
    const r1 = await callProvider({ provider: "gemini", model: "gemini-3.8-flash", key: "AIza-1", text: "Pozdrav.", vsebinaKlica: false });
    assert.equal(r1.ok, true);
    await pocakajZetone(token, dir, 9_000);
    gemini(st, false);
    const r2 = await callProvider({ provider: "gemini", model: "gemini-3.8-flash", key: "AIza-1", text: "x".repeat(4000), vsebinaKlica: false });
    assert.equal(r2.ok, true);
    await pocakajZetone(token, dir, 10_000); // 9 000 + ocena >= 1000 (4000 znakov vhoda / 4)
    const prej = st.n;
    const r3 = await callProvider({ provider: "gemini", model: "gemini-3.8-flash", key: "AIza-1", text: "Pozdrav.", vsebinaKlica: false });
    assert.deepEqual(r3, { ok: false, sporocilo: SPOROCILO_DNEVNA_MEJA, vzrok: "meja-porabe" });
    assert.equal(st.n, prej, "zavrnjen klic ne gre v omrezje");
    gemini(st, true);
    const tajnica = await callProvider({ provider: "gemini", model: "gemini-3.8-flash", key: "AIza-1", text: "Klicatelj: Dober dan." });
    assert.equal(tajnica.ok, true, "klic tajnice (privzeto vsebinaKlica) se pri meji ne ustavi");
    assert.equal(st.n, prej + 1);
  });

  // tretja številka: predpomnjeni del (slepi pregled 8. 12. 2026: z njim se poraba 1/1 ne sme zdeti verjetna)
  for (const [vhod, izhod, predpomnjeni] of [[0, 0, 0], [1, 1, 0], [1e308, 1e308, 0], [1, 1, 100_000_000]] as const) {
    it(`točka 11: dnevni števec ne zaupa neverjetni javljeni porabi ${vhod}/${izhod} (predpomnjeno ${predpomnjeni}): šteje lastna ocena iz znakov`, async () => {
      const { dir, token } = await pripravi(1_000_000);
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Odgovor." }] } }], usageMetadata: { promptTokenCount: vhod, candidatesTokenCount: izhod, cachedContentTokenCount: predpomnjeni } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as typeof fetch;
      const r = await callProvider({ provider: "gemini", model: "gemini-3.8-flash", key: "AIza-1", text: "x".repeat(4000), vsebinaKlica: false });
      assert.equal(r.ok, true);
      await pocakajZetone(token, dir, 1_000); // ocena: 4000 znakov vhoda / 4
      assert.ok((await zdajSt(token, dir)) < 5_000, `števec ${await zdajSt(token, dir)}`);
    });
  }

  it("callProviderZOrodji pri 100 % vrne vzrok meja-porabe brez omrezja; orkestrator ustavi z razlogom dnevna-meja (ne napaka)", async () => {
    const { dir } = await pripravi();
    const st = { n: 0 };
    gemini(st, true);
    await pristejDnevniPorabi("gemini", "gemini-3.8-flash", 10_000, { dir });
    const r = await callProviderZOrodji({ provider: "gemini", model: "gemini-3.8-flash", key: "AIza-1" }, [{ vloga: "uporabnik", besedilo: "Naloga." }], []);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.vzrok, "meja-porabe");
    assert.equal(st.n, 0);
    const o = ustvariOrkestrator(dir, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela: async () => r, orodja: [] });
    const s = await o.teci((await o.nova({ cilj: "Preberi a." })).id);
    assert.equal(s.faza, "ustavljeno");
    assert.equal(s.razlog, "dnevna-meja");
    assert.ok(s.dogodki.some((d) => d.besedilo === USTAVLJENO_DNEVNA_MEJA), "lastnik vidi, da je naloga ustavljena in jo po odobritvi zazene znova");
  });

  it("pogovor z asistentko: pri 100 % vrne mejaPorabe in besedilo brez prepisa, ponudnik ni poklican; pri 80 % opozorilo v odgovoru", async () => {
    // točka 11: meja in zneski so 10x večji kot prej (pragova 80 % in 100 % enaka), da verjetna poraba enega pogovora
    // (navodilo asistentke ima več tisoč znakov; prej javljenih 10/5 je pod šestnajstino znakov) ne preskoči praga
    const { dir, token } = await pripravi(100_000);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-85", model: "auto", uporabiZaPogovor: true }, token, dir);
    const klici: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      klici.push(String(url));
      return new Response(JSON.stringify({ choices: [{ message: { content: "Tukaj sem." }, finish_reason: "stop" }], usage: { prompt_tokens: 1200, completion_tokens: 5 } }), { status: 200 });
    }) as typeof fetch;
    // 80 %: navodilo asistentke (z naborom zmoznosti) da lastno oceno okoli 5.100 zetonov; ostane v pasu 80-89 %
    await pristejDnevniPorabi("custom", "auto", 80_000, { dir });
    const a = await asistentPogovor("Razlozi mi, kako deluje sesalnik.", token, dir);
    assert.equal(a.ok, true);
    assert.match(a.zgodovina.at(-1)!.besedilo, /Opozorilo: porabljenih je 8\d %/, `števec ${await zdajSt(token, dir)}`);
    await pristejDnevniPorabi("custom", "auto", 20_000, { dir });
    const n = klici.length;
    const b = await asistentPogovor("Razlozi mi, kako deluje stroj za rezanje.", token, dir);
    assert.equal(b.ok, false);
    assert.equal(b.sporocilo, SPOROCILO_DNEVNA_MEJA);
    assert.equal((b as { mejaPorabe?: true }).mejaPorabe, true);
    assert.equal(klici.length, n, "ponudnik ni poklican");
    assert.notEqual(SPOROCILO_DNEVNA_MEJA_EN, SPOROCILO_DNEVNA_MEJA);
  });
});
