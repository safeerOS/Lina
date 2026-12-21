import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ID_ODOBRITVE } from "./kanal-claude.ts";
import { odpriTekVLini, zastaviVprasanjeVLini, koncajTekVLini } from "./vprasanja-agentov.server.ts";
import { IzvajalecOrkestrator } from "./izvajalec-orkestrator.server.ts";
import { IzvajalecLina } from "./izvajalec-zdruzeni.server.ts";
import { orkestrator } from "./orkestrator.server.ts";
import type { Izvajalec, Naloga, Dogodek } from "./asistent.server.ts";

test("IzvajalecOrkestrator je privzeto razpolozljiv", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-ork-"));
  try {
    const izv = new IzvajalecOrkestrator({ root: dir });
    const ok = await izv.razpolozljiv();
    assert.equal(ok, true, "Orkestrator mora biti privzeto razpoložljiv.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("IzvajalecLina je razpolozljiv tudi ko Claude Code ni dosegljiv", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-zdruzeni-"));
  try {
    const ork = new IzvajalecOrkestrator({ root: dir });
    const lazniClaude: Izvajalec = {
      ime: "claude-code",
      razpolozljiv: async () => false,
      zacni: async () => {},
      odobri: async () => {},
      ustavi: async () => {},
      nadaljuj: async () => {},
    };

    const zdruzeni = new IzvajalecLina({
      orkestrator: ork,
      claude: lazniClaude as any,
    });

    const ok = await zdruzeni.razpolozljiv();
    assert.equal(ok, true, "Lina mora biti razpoložljiva tudi brez Claude Code.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("IzvajalecLina usmeri nalogo v orkestrator, ko naloga ne zahteva claude", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-route-"));
  try {
    let orkKlican = false;
    let claudeKlican = false;

    const lazniOrk: Izvajalec = {
      ime: "lina-orkestrator",
      razpolozljiv: async () => true,
      zacni: async (_naloga, naDogodek) => {
        orkKlican = true;
        naDogodek({ vrsta: "izid", ok: true, besedilo: "Uspeh orkestratorja" });
      },
      odobri: async () => {},
      ustavi: async () => {},
      nadaljuj: async () => {},
    };

    const lazniClaude: Izvajalec = {
      ime: "claude-code",
      razpolozljiv: async () => false,
      zacni: async () => {
        claudeKlican = true;
      },
      odobri: async () => {},
      ustavi: async () => {},
      nadaljuj: async () => {},
    };

    const zdruzeni = new IzvajalecLina({
      orkestrator: lazniOrk as any,
      claude: lazniClaude as any,
    });

    const dogodki: Dogodek[] = [];
    const naloga: Naloga = {
      id: "test1",
      besedilo: "Zgradi in preizkusi Android aplikacijo",
      posiljatelj: "n-123",
      izvor: "asistent",
    };

    await zdruzeni.zacni(naloga, (d) => dogodki.push(d));

    assert.equal(orkKlican, true, "Naloga bi morala iti v Linin orkestrator");
    assert.equal(claudeKlican, false, "Claude ne bi smel biti klican");
    assert.equal(dogodki.length, 1);
    assert.equal(dogodki[0]?.vrsta, "izid");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("IzvajalecLina usmeri nalogo v Claude Code, ce besedilo izrecno omenja claude in je ta na voljo", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-route-claude-"));
  try {
    let orkKlican = false;
    let claudeKlican = false;

    const lazniOrk: Izvajalec = {
      ime: "lina-orkestrator",
      razpolozljiv: async () => true,
      zacni: async () => { orkKlican = true; },
      odobri: async () => {},
      ustavi: async () => {},
      nadaljuj: async () => {},
    };

    const lazniClaude: Izvajalec = {
      ime: "claude-code",
      razpolozljiv: async () => true,
      zacni: async (_naloga, naDogodek) => {
        claudeKlican = true;
        naDogodek({ vrsta: "izid", ok: true, besedilo: "Claude izid" });
      },
      odobri: async () => {},
      ustavi: async () => {},
      nadaljuj: async () => {},
    };

    const zdruzeni = new IzvajalecLina({
      orkestrator: lazniOrk as any,
      claude: lazniClaude as any,
    });

    const dogodki: Dogodek[] = [];
    const naloga: Naloga = {
      id: "test2",
      besedilo: "Naj claude code pregleda to kodo",
      posiljatelj: "n-123",
      izvor: "asistent",
    };

    await zdruzeni.zacni(naloga, (d) => dogodki.push(d));

    assert.equal(claudeKlican, true, "Naloga bi morala iti v Claude Code");
    assert.equal(orkKlican, false, "Orkestrator ne bi smel biti klican");
    assert.equal(dogodki[0]?.vrsta, "izid");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("IzvajalecOrkestrator.nadaljuj ne zahteva spletne seje lastnika (LinaAuthError)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-nadaljuj-"));
  const prejData = process.env.LINA_DATA;
  process.env.LINA_DATA = dir;
  try {
    const { setupOwner } = await import("./auth.server.ts");
    await setupOwner("geslo-test-1234", dir);
    const o = orkestrator(dir);
    const s = await o.nova({ cilj: "Pripravi build.yml", tip: "programiranje", enojnaPotrditev: true });
    const izv = new IzvajalecOrkestrator({ root: dir });
    const naloga: Naloga = { id: "t-nad", besedilo: "Pripravi build.yml", posiljatelj: "n-1", izvor: "asistent" };
    (izv as any).aktivne.set(naloga.id, {
      naloga,
      orkestratorId: s.id,
      zadnjeStanjeId: 0,
      zadnjaFaza: "caka-lastnika",
      zadnjeVprasanjeId: undefined,
      zadnjeVprasanjeBesedilo: undefined,
      zadnjiPomocnikId: undefined,
      zadnjiOdprtiKlici: 0,
      ustavljeno: false,
      naDogodek: () => {},
    });
    // Naloga v o.nova je v fazi »caka«, zato odgovorLastnika vrze OrkestratorNapaka("faza"), NIKOLI pa LinaAuthError!
    await assert.rejects(
      () => izv.nadaljuj(naloga.id, "Da, nadaljuj.", naloga.posiljatelj),
      (err: unknown) => err instanceof Error && err.name !== "LinaAuthError",
    );
  } finally {
    if (prejData === undefined) delete process.env.LINA_DATA;
    else process.env.LINA_DATA = prejData;
    await rm(dir, { recursive: true, force: true });
  }
});

// Telefon (tudi ze izdan) sprejme samo 5-crkovni id odobritve (ID_ODOBRITVE); vprasanje orkestratorja ima 16 sestnajstiskih
// znakov, zato je telefon zavrnil cel odgovor z dogodki in odobritve ni nikoli dobil (preizkus na napravi 10. 12. 2026).
test("odobritev orkestratorja ima id, ki ga telefon sprejme, in odgovor najde isto vprasanje", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-odobritev-"));
  const o = orkestrator(dir) as any;
  const preberi = o.preberi;
  o.preberi = async () => ({
    faza: "caka-potrditev", dogodki: [], odprti: [{ id: "k1", ime: "kernel_ukaz", argumenti: {} }],
    cakanje: { klicId: "k1", vprasanjeId: "dd3f1626a002b3a7" },
  });
  const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 10 });
  const dogodki: Dogodek[] = [];
  const zapis = (izv as any).spremljaj("t-odo", "o-1", "n-1", (d: Dogodek) => dogodki.push(d));
  try {
    for (let i = 0; i < 100 && !dogodki.some((d) => d.vrsta === "odobritev"); i += 1) await new Promise((r) => setTimeout(r, 10));
    const d = dogodki.find((x) => x.vrsta === "odobritev") as Extract<Dogodek, { vrsta: "odobritev" }>;
    assert.ok(d, "odobritev ni bila poslana");
    assert.match(d.zahtevaId, ID_ODOBRITVE);
    // vprasanja v shrambi ni: pravilno preslikan id pride do »ne caka vec«, neznan id obstane ze pri »ne pripada«
    await assert.rejects(() => izv.odobri("t-odo", d.zahtevaId, false, "n-1"), /ne caka vec/);
    await assert.rejects(() => izv.odobri("t-odo", "zzzzz", false, "n-1"), /ne pripada/);
  } finally {
    clearInterval(zapis.casovnik);
    o.preberi = preberi;
    await rm(dir, { recursive: true, force: true });
  }
});

// Telefon zavrne CEL odgovor, ce je predogled daljsi od 4000 znakov; shranjeno vprasanje ima lahko 200000 znakov.
test("dolg predogled gre na telefon skrajsan in s telefona se ga ne da dovoliti", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-predogled-"));
  const o = orkestrator(dir) as any;
  const preberi = o.preberi;
  odpriTekVLini(dir, "o-1", dir, false);
  const v = zastaviVprasanjeVLini(dir, "o-1", "kernel_zapisi", { pot: "a.txt", vsebina: "x".repeat(3999) + "😀".repeat(600) });
  o.preberi = async () => ({
    faza: "caka-potrditev", dogodki: [], odprti: [{ id: "k1", ime: "kernel_zapisi", argumenti: {} }],
    cakanje: { klicId: "k1", vprasanjeId: v.id },
  });
  const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 10 });
  const dogodki: Dogodek[] = [];
  const zapis = (izv as any).spremljaj("t-dolg", "o-1", "n-1", (d: Dogodek) => dogodki.push(d));
  try {
    for (let i = 0; i < 100 && !dogodki.some((d) => d.vrsta === "odobritev"); i += 1) await new Promise((r) => setTimeout(r, 10));
    const d = dogodki.find((x) => x.vrsta === "odobritev") as Extract<Dogodek, { vrsta: "odobritev" }>;
    assert.ok(d.predogled.length <= 4000, `predogled ${d.predogled.length}`);
    assert.doesNotMatch(d.predogled, /[\uD800-\uDBFF]$/, "rez ne sme razpoloviti znaka");
    // opozorilo je v predogledu, ne v nepreverjenem opisu; telefon ob tej zadnji vrstici skrije »Dovoli«
    assert.ok(d.predogled.endsWith("\n… [skrajšano]"), d.predogled.slice(-40));
    await assert.rejects(() => izv.odobri("t-dolg", d.zahtevaId, true, "n-1", undefined, d.zgostitev), /Prikaz se ne ujema/);
  } finally {
    clearInterval(zapis.casovnik);
    o.preberi = preberi;
    koncajTekVLini(dir, "o-1", true);
    await rm(dir, { recursive: true, force: true });
  }
});

test("zavrnitev s telefona konča nalogo: telefon dobi en konec in nič novih prošenj", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-zavrni-"));
  const o = orkestrator(dir) as any;
  const { preberi, ustavi } = o;
  const ustavljene: string[] = [];
  odpriTekVLini(dir, "o-1", dir, false);
  const v = zastaviVprasanjeVLini(dir, "o-1", "kernel_zapisi", { pot: "a.txt", vsebina: "test" });
  o.preberi = async () => ({
    faza: "caka-potrditev", dogodki: [], odprti: [{ id: "k1", ime: "kernel_zapisi", argumenti: {} }],
    cakanje: { klicId: "k1", vprasanjeId: v.id },
  });
  o.ustavi = async (id: string) => { ustavljene.push(id); };
  const izv = new IzvajalecOrkestrator({ root: dir, odmikPoizvedovanjaMs: 10 });
  const dogodki: Dogodek[] = [];
  const zapis = (izv as any).spremljaj("t-zav", "o-1", "n-1", (d: Dogodek) => dogodki.push(d));
  try {
    for (let i = 0; i < 100 && !dogodki.some((d) => d.vrsta === "odobritev"); i += 1) await new Promise((r) => setTimeout(r, 10));
    const d = dogodki.find((x) => x.vrsta === "odobritev") as Extract<Dogodek, { vrsta: "odobritev" }>;
    await izv.odobri("t-zav", d.zahtevaId, false, "n-1");
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(ustavljene, ["o-1"]);
    assert.deepEqual(dogodki.map((x) => x.vrsta), ["odobritev", "izid"]);
  } finally {
    clearInterval(zapis.casovnik);
    o.preberi = preberi;
    o.ustavi = ustavi;
    koncajTekVLini(dir, "o-1", true);
    await rm(dir, { recursive: true, force: true });
  }
});

test("naloga s telefona: vklopljeni Programi (CLI-Anything) so v cilju orkestratorja, izklopljeni ne (revizija dodatkov 17. 12.)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-programi-"));
  const o = orkestrator(dir) as any;
  const nova = o.nova;
  const cilji: string[] = [];
  o.nova = async (v: { cilj: string }) => { cilji.push(v.cilj); throw new Error("ustavljeno v preizkusu"); };
  const naloga = (id: string): Naloga => ({ id, besedilo: "Pretvori slike v mapi", posiljatelj: "n-1", izvor: "asistent" });
  // hitri zagon bere ~/Lina-naloge: v preizkusu začasna domača mapa, ne prava
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    await assert.rejects(new IzvajalecOrkestrator({ root: dir, programi: async () => ["gimp", "linuxmint"] }).zacni(naloga("p1"), () => undefined));
    await assert.rejects(new IzvajalecOrkestrator({ root: dir, programi: async () => [] }).zacni(naloga("p2"), () => undefined));
    assert.equal(cilji.length, 2, JSON.stringify(cilji));
    assert.match(cilji[0]!, /gimp, linuxmint/);
    assert.match(cilji[0]!, /kernel_ukaz/);
    assert.doesNotMatch(cilji[1]!, /cli-anything/);
  } finally {
    if (home === undefined) delete process.env.HOME; else process.env.HOME = home;
    o.nova = nova;
    await rm(dir, { recursive: true, force: true });
  }
});

test("tip naloge s telefona: pregled diska ni programiranje, popravek kode je (0.2.64, C7)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-tip-"));
  const o = orkestrator(dir) as any;
  const nova = o.nova;
  const tipi: unknown[] = [];
  o.nova = async (v: { tip: unknown }) => { tipi.push(v.tip); throw new Error("ustavljeno v preizkusu"); };
  const home = process.env.HOME;
  process.env.HOME = dir;
  try {
    const izv = new IzvajalecOrkestrator({ root: dir, programi: async () => [] });
    for (const [i, besedilo] of ["Preveri, kaj zaseda prostor na disku, in povej največje mape.", "Popravi funkcijo sestej v skripti, ki vrača napačen rezultat."].entries()) {
      await assert.rejects(izv.zacni({ id: `t${i}`, besedilo, posiljatelj: "n-1", izvor: "asistent" }, () => undefined), /ustavljeno v preizkusu/);
    }
    assert.deepEqual(tipi, ["splosno", "programiranje"]);
  } finally {
    if (home === undefined) delete process.env.HOME; else process.env.HOME = home;
    o.nova = nova;
    await rm(dir, { recursive: true, force: true });
  }
});

test("vir s telefona do orkestratorja: lastnikovo navodilo samo glas in tipkano, tudi prek IzvajalecLina (pregled 20. 12. 2026)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-test-vir-"));
  try {
    const o = orkestrator(dir);
    const klici: unknown[][] = [];
    (o as { odgovorLastnika: (...a: unknown[]) => Promise<unknown> }).odgovorLastnika = async (...a: unknown[]) => { klici.push(a); return null; };
    const izv = new IzvajalecOrkestrator({ root: dir });
    const zdruzeni = new IzvajalecLina({ orkestrator: izv, claude: {} as any });
    const naloga: Naloga = { id: "t-vir", besedilo: "Uredi.", posiljatelj: "n-1", izvor: "asistent" };
    (izv as any).aktivne.set(naloga.id, { naloga, posiljatelj: naloga.posiljatelj, orkestratorId: "ork-1", naDogodek: () => {} });
    const viri = ["glas", "tipkano", "samodejno", "nejasno", undefined] as const;
    for (const pot of [izv, zdruzeni]) {
      for (const vir of viri) await pot.nadaljuj!(naloga.id, "Da.", naloga.posiljatelj, undefined, vir);
    }
    const pricakovano = viri.map((v) => v === "glas" || v === "tipkano");
    assert.deepEqual(klici.map((k) => k[3]), [...pricakovano, ...pricakovano]);
    assert.ok(klici.every((k) => k[0] === "ork-1" && k[2] === true), "vedno z naprave");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
