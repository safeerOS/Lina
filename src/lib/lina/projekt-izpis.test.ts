import { test } from "node:test";
// Dolg izpis preverjanja in vzrok padca (vzorec iz HolmesGPT, Apache-2.0: omejitev enega izpisa orodja,
// namig [OOM]/čas namesto gole kode, zavrnitev ponavljanja istega klica). Samo ideje, koda je naša.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { NAJVEC_IZPISA_DOKAZA, jedroPadca, skrajsajIzpis, vzrokPadcaUkaza, type Merilo } from "./projekt.ts";
import { ustvariOrkestrator } from "./orkestrator.server.ts";
import { obKoncuDelavca, odpriProjekt, preveriMerilo, pripniNalogo, seznamProjektov } from "./projekt.server.ts";

const tap: Merilo = {
  id: "m1",
  besedilo: "Preizkusi uspejo",
  vrsta: "preizkus",
  preverjanje: { vrsta: "preizkus", ukaz: ["node", "--test"], parser: "tap" },
  stanje: "odprto",
  dokazId: null,
  zadnjiPoskus: null,
};

async function zMapama<T>(f: (podatki: string, delo: string) => Promise<T>): Promise<T> {
  const podatki = await mkdtemp(path.join(tmpdir(), "lina-pi-pod-"));
  const delo = await mkdtemp(path.join(tmpdir(), "lina-pi-delo-"));
  try {
    return await f(podatki, delo);
  } finally {
    await rm(podatki, { recursive: true, force: true });
    await rm(delo, { recursive: true, force: true });
  }
}

const preizkusi = (n: number, padec = false) =>
  `const { test } = require("node:test");\nconst assert = require("node:assert");\n` +
  Array.from({ length: n }, (_, i) => `test("preizkus stevilka ${i} z dolgim imenom ${"x".repeat(60)}", () => {});`).join("\n") +
  (padec ? `\ntest("ZADNJI-PADE", () => { assert.equal(1, 2); });` : "") + "\n";

describe("Projekt: dolg izpis preverjanja", () => {
  it("uspešen nabor z izpisom, daljšim od meje dokaza, je dokazan (seštevek je na koncu izpisa)", async () => {
    await zMapama(async (podatki, delo) => {
      await writeFile(path.join(delo, "veliko.test.js"), preizkusi(120), "utf8");
      const p = await odpriProjekt(podatki, "Popravi napako v programu", { delovnaMapa: delo, potrdiTakoj: true });
      const d = await preveriMerilo(p, tap, "k1");
      assert.equal(d.uspeh, true, d.izpis.slice(0, 300));
      assert.match(d.izpis, /^TAP: 120\/120 uspešnih/, "šteje se cel izpis, ne samo začetek");
      assert.ok(d.izpis.length <= NAJVEC_IZPISA_DOKAZA);
    });
  });

  it("pri padcu na koncu dolgega izpisa dokaz hrani rep s padlim preizkusom in pove, koliko je izpuščeno", async () => {
    await zMapama(async (podatki, delo) => {
      await writeFile(path.join(delo, "veliko.test.js"), preizkusi(120, true), "utf8");
      const p = await odpriProjekt(podatki, "Popravi napako v programu", { delovnaMapa: delo, potrdiTakoj: true });
      const d = await preveriMerilo(p, tap, "k1");
      assert.equal(d.uspeh, false);
      assert.match(d.izpis, /ZADNJI-PADE/);
      assert.match(d.izpis, /izpuščeno \d+ znakov/);
      assert.ok(d.izpis.length <= NAJVEC_IZPISA_DOKAZA);
    });
  });

  it("delavec in kartica dobita ime padlega preizkusa, čeprav je na koncu dolgega izpisa", async () => {
    await zMapama(async (podatki, delo) => {
      await writeFile(path.join(delo, "veliko.test.js"), preizkusi(120, true), "utf8");
      const p = await odpriProjekt(podatki, "Popravi napako v programu", { delovnaMapa: delo, potrdiTakoj: true });
      const o = ustvariOrkestrator(podatki, { oceni: null, ucenje: null, klicModela: async () => ({ ok: true, besedilo: "ok", klici: [], usage: null, razlogKonca: "konec" }) });
      const { naloga } = await pripniNalogo(podatki, p.id, (cilj, projektId) => o.nova({ cilj, projekt: projektId }));
      const s = await obKoncuDelavca(podatki, naloga, "Končano");
      assert.equal(s.odlocitev, "nadaljuj");
      assert.match(s.odlocitev === "nadaljuj" ? s.sporocilo : "", /Padli preizkusi: ZADNJI-PADE/);
      const javni = (await seznamProjektov(podatki, [])).find((x) => x.id === p.id)!;
      assert.match(javni.zadnjiPadec ?? "", /ZADNJI-PADE/);
    });
  });

  it("skrajšanje ohrani glavo in rep, kratek izpis pusti nedotaknjen", () => {
    assert.equal(skrajsajIzpis("kratko", 100), "kratko");
    assert.equal(skrajsajIzpis("a".repeat(500), 20).length, 20, "tudi pri zelo majhni meji ne preseže meje");
    const s = skrajsajIzpis("GLAVA" + "a".repeat(5000) + "REP", 1000);
    assert.ok(s.length <= 1000);
    assert.ok(s.startsWith("GLAVA") && s.endsWith("REP"));
    assert.match(s, /izpuščeno \d+ znakov/);
  });
});

describe("Projekt: vzrok padca ukaza", () => {
  it("prekinitev po roku, uboj zaradi pomnilnika, prevelik izpis in manjkajoč program imajo vsak svoj namig", () => {
    assert.match(vzrokPadcaUkaza({ killed: true, signal: "SIGTERM", code: null }, 90).namig ?? "", /^\[ČAS\].*90 s/);
    assert.match(vzrokPadcaUkaza({ signal: "SIGKILL", code: null }, 90).namig ?? "", /^\[POMNILNIK\]/);
    assert.match(vzrokPadcaUkaza({ code: 137 }, 90).namig ?? "", /^\[POMNILNIK\]/);
    assert.match(vzrokPadcaUkaza({ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }, 90).namig ?? "", /^\[IZPIS\]/);
    assert.match(vzrokPadcaUkaza({ code: "ENOENT" }, 90).namig ?? "", /^\[NI PROGRAMA\]/);
  });

  it("preverjanje, ki izpiše preveč, v dokazu pove vzrok (ne samo »koda 1«)", async () => {
    await zMapama(async (podatki, delo) => {
      await writeFile(path.join(delo, "glasen.test.js"), `require("node:test").test("glasen", () => { console.log("x".repeat(700000)); });\n`, "utf8");
      const p = await odpriProjekt(podatki, "Popravi napako v programu", { delovnaMapa: delo, potrdiTakoj: true });
      const d = await preveriMerilo(p, tap, "k1");
      assert.equal(d.uspeh, false);
      assert.match(d.izpis, /^\[IZPIS\]/);
    });
  });

  it("navaden padec preizkusov nima namiga in ohrani izhodno kodo", () => {
    assert.deepEqual(vzrokPadcaUkaza({ code: 1 }, 90), { koda: 1, namig: null });
    assert.deepEqual(vzrokPadcaUkaza({ code: 3 }, 90), { koda: 3, namig: null });
    assert.equal(vzrokPadcaUkaza({ code: "ENOENT" }, 90).koda, 1);
  });
});

describe("Projekt: isti padec ne glede na trajanje", () => {
  it("izpisa, ki se razlikujeta samo v trajanju, imata isto jedro; drug padel preizkus ga spremeni", () => {
    const a = "not ok 1 - sestej\n  duration_ms: 1.234\n# duration_ms 55.1\n✖ sestej (3.5ms)";
    const b = "not ok 1 - sestej\n  duration_ms: 9.87\n# duration_ms 71.9\n✖ sestej (12.25ms)";
    assert.equal(jedroPadca(a), jedroPadca(b));
    assert.notEqual(jedroPadca(a), jedroPadca(a.replaceAll("sestej", "odstej")));
    assert.equal(jedroPadca("x\n… [izpuščeno 120 znakov] …\ny"), jedroPadca("x\n… [izpuščeno 97 znakov] …\ny"));
  });
});

test("sporočilo v pogovoru: naloga, ki čaka potrditev, ni »zaključena«", async () => {
  const { sporociloIzida } = await import("./projekt.server.ts");
  for (const faza of ["caka-potrditev", "caka-lastnika"]) {
    assert.doesNotMatch(sporociloIzida({ faza, dogodki: [] }, false), /zaključena|caka-/);
    assert.match(sporociloIzida({ faza, dogodki: [] }, false), /Naloge/);
  }
  assert.match(sporociloIzida({ faza: "koncano", dogodki: [] }, false), /zaključena/);
});
