import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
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
