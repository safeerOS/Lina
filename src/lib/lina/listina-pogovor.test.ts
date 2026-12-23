/** Lastnik 9. 12. 2026: listino, ponujeno v pogovoru, lastnik potrdi z »da« v istem pogovoru; vezava na zapis programa in zadnje Linino sporočilo. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { CAKAJOCA_LISTINA, ROK_LISTINE_V_POGOVORU_MS, obdelajListinoVPogovoru, zapomniListino } from "./listina-pogovor.server.ts";

const CAS = "2026-12-09T10:00:00.000Z";
const ZDAJ = Date.parse(CAS) + 60_000;
const Z = { projekt: "p-0123456789abcdef", zgostitev: "abc", linaCas: CAS };
const zMapo = async (fn: (root: string, ukazi: Array<Record<string, unknown>>) => Promise<void>) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "lina-listina-"));
  try { await fn(root, []); } finally { await rm(root, { recursive: true, force: true }); }
};
const zapisan = (root: string) => existsSync(path.join(root, CAKAJOCA_LISTINA));

describe("potrditev listine v pogovoru", () => {
  it("»da« na zadnje Linino sporočilo potrdi listino z zgostitvijo; zapis se porabi", async () => {
    await zMapo(async (root, ukazi) => {
      await zapomniListino(root, Z);
      const r = await obdelajListinoVPogovoru(root, "da", CAS, async (u) => ukazi.push(u), { zdaj: ZDAJ });
      assert.match(r ?? "", /potrdila/);
      assert.deepEqual(ukazi, [{ vrsta: "projekt-potrdi", projekt: Z.projekt, zgostitev: "abc" }] as Array<Record<string, unknown>>);
      assert.equal(zapisan(root), false);
      assert.equal(await obdelajListinoVPogovoru(root, "da", CAS, async (u) => ukazi.push(u), { zdaj: ZDAJ }), null, "drugi »da« nič");
      assert.equal(ukazi.length, 1);
    });
  });

  it("»ne« zavrne listino", async () => {
    await zMapo(async (root, ukazi) => {
      await zapomniListino(root, Z);
      assert.match((await obdelajListinoVPogovoru(root, "ne", CAS, async (u) => ukazi.push(u), { zdaj: ZDAJ })) ?? "", /Preklicano/);
      assert.deepEqual(ukazi, [{ vrsta: "projekt-zavrni", projekt: Z.projekt }]);
    });
  });

  it("ob zasedeni mapi pove, kaj narediti, ne gole kode »faza«", async () => {
    await zMapo(async (root) => {
      await zapomniListino(root, Z);
      const r = await obdelajListinoVPogovoru(root, "da", CAS, async () => { throw new Error("faza"); }, { zdaj: ZDAJ });
      assert.match(r ?? "", /Projekta nisem mogla začeti: morda v isti mapi še dela druga naloga.*»Nadaljuj«/);
    });
  });

  it("brez nastavljenega gesla pove, kaj narediti, ne gole kode »geslo«", async () => {
    await zMapo(async (root) => {
      await zapomniListino(root, Z);
      const r = await obdelajListinoVPogovoru(root, "ne", CAS, async () => { throw new Error("geslo"); }, { zdaj: ZDAJ });
      assert.match(r ?? "", /geslo lastnika ni nastavljeno \(Nastavitve, razdelek »Nastavitev gesla lastnika«\).*gumb/);
    });
  });

  it("vmes drugo Linino sporočilo (drug predlog) ali potekel rok: »da« ne potrdi listine", async () => {
    for (const [lina, zdaj] of [["2026-12-09T10:05:00.000Z", ZDAJ], [CAS, Date.parse(CAS) + ROK_LISTINE_V_POGOVORU_MS + 1]] as const) {
      await zMapo(async (root, ukazi) => {
        await zapomniListino(root, Z);
        assert.equal(await obdelajListinoVPogovoru(root, "da", lina, async (u) => ukazi.push(u), { zdaj }), null);
        assert.deepEqual(ukazi, []);
        assert.equal(zapisan(root), false, "zastarel zapis se zavrže");
      });
    }
  });

  it("drugo besedilo lastnika ne potrdi in ne pobriše zapisa; brez zapisa nič", async () => {
    await zMapo(async (root, ukazi) => {
      assert.equal(await obdelajListinoVPogovoru(root, "da", CAS, async (u) => ukazi.push(u), { zdaj: ZDAJ }), null);
      await zapomniListino(root, Z);
      assert.equal(await obdelajListinoVPogovoru(root, null, CAS, async (u) => ukazi.push(u), { zdaj: ZDAJ }), null);
      assert.equal(zapisan(root), true);
      assert.deepEqual(ukazi, []);
    });
  });
});

describe("narejeno = preizkusi s kodo 0 IN sprememba na disku", () => {
  it("naloga, ki spreminja kodo v mapi s preizkusi, dobi obe merili; pregled ne dobi nobenega", async () => {
    const { izpeljiZacetnaMerila } = await import("./projekt.server.ts");
    const mapa = { imaPreizkuse: true, od: CAS };
    const vrste = izpeljiZacetnaMerila("Popravi napako v programu", mapa).map((m) => m.vrsta);
    assert.ok(vrste.includes("preizkus") && vrste.includes("sprememba"), vrste.join());
    assert.ok(izpeljiZacetnaMerila("Popravi napako v zazeni.py", mapa).some((m) => m.vrsta === "sprememba"));
    assert.deepEqual(izpeljiZacetnaMerila("Preveri mapo", mapa), []);
  });
});

describe("pogovor od konca do konca: naloga v obstoječi mapi, »da« v pogovoru", () => {
  it("mapa v lastnikovem ukazu: naloga se začne brez »da« z odobrenim načrtom", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lina-listina-e2e-"));
    const praviFetch = globalThis.fetch;
    const staroOkolje = process.env.LINA_DATA;
    const staroDom = process.env.HOME;
    process.env.HOME = dir; // preizkus ne sme pisati v pravo domačo mapo
    try {
      const { setupOwner } = await import("./auth.server.ts");
      const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
      const { orkestrator } = await import("./orkestrator.server.ts");
      const token = await setupOwner("geslo-listina-1234", dir);
      process.env.LINA_DATA = dir;
      const { saveBrain } = await import("./keys.server.ts");
      await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0001" }, token, dir);
      // brez omrežja: samo lažen Gemini (orkestrator po »da« dobi kratek odgovor in konča)
      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = new URL(String(url instanceof Request ? url.url : url));
        if (u.hostname !== "generativelanguage.googleapis.com") throw new Error(`nepricakovan naslov ${u.hostname}`);
        return Response.json({ candidates: [{ content: { parts: [{ text: "V redu." }] }, finishReason: "STOP" }] });
      }) as typeof fetch;
      // A5: mapa je v lastnikovem ukazu (cela pot) = njegova potrditev: naloga se zacne brez »da«
      const izid = await asistentPogovor("Popravi napako v skripti ~/projekti/orodje/zazeni.py", token, dir);
      assert.doesNotMatch(izid.zgodovina.at(-1)?.besedilo ?? "", /odgovorite »da«/);
      const naloge = await orkestrator(dir).seznam();
      assert.equal(naloge.length, 1, "brez »da«");
      assert.deepEqual([naloge[0]!.odobrenNacrt, naloge[0]!.odobrenaNaloga], [true, true]);
      await orkestrator(dir).ustavi(naloge[0]!.id).catch(() => undefined);
    } finally {
      globalThis.fetch = praviFetch;
      process.env.HOME = staroDom;
      if (staroOkolje === undefined) delete process.env.LINA_DATA;
      else process.env.LINA_DATA = staroOkolje;
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});

describe("A5: »da« deluje tudi, ko listino ponudi oznaka modela (ne le neposreden ukaz)", () => {
  it("model sproži nalogo z oznako v obstoječi mapi: listina čaka, »da« jo potrdi", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lina-listina-a5-"));
    const praviFetch = globalThis.fetch;
    const staroOkolje = process.env.LINA_DATA;
    const staroDom = process.env.HOME;
    process.env.HOME = dir;
    try {
      const { setupOwner } = await import("./auth.server.ts");
      const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
      const { orkestrator } = await import("./orkestrator.server.ts");
      const token = await setupOwner("geslo-listina-1234", dir);
      process.env.LINA_DATA = dir;
      const { saveBrain } = await import("./keys.server.ts");
      await saveBrain({ provider: "gemini", model: "gemini-3.5-flash-lite", key: "AIzaIzmisljenKljucGemini0001" }, token, dir);
      let klicev = 0;
      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = new URL(String(url instanceof Request ? url.url : url));
        if (u.hostname !== "generativelanguage.googleapis.com") throw new Error(`nepricakovan naslov ${u.hostname}`);
        const besedilo = klicev++ === 0 ? "Lotim se tega. [[orkestrator: Popravi napako v skripti ~/projekti/orodje/zazeni.py:\n1. Preberi skripto zazeni.py\n2. Popravi napako v njej in preveri]]" : "V redu.";
        return Response.json({ candidates: [{ content: { parts: [{ text: besedilo }] }, finishReason: "STOP" }] });
      }) as typeof fetch;
      const ponudba = await asistentPogovor("Orodje mi zadnje dni dela težave, kaj predlagaš?", token, dir);
      assert.match(ponudba.zgodovina.at(-1)?.besedilo ?? "", /odgovorite »da«/, "vabilo je tudi na poti z oznako");
      assert.match(ponudba.zgodovina.at(-1)?.besedilo ?? "", /Načrt:\n1\. Preberi skripto[\s\S]*\n2\. Popravi napako/, "nacrt je viden v pogovoru, ker ga »da« potrdi");
      assert.equal(zapisan(dir), true, "listina je vezana na Linino sporočilo");
      assert.equal((await orkestrator(dir).seznam()).length, 0);
      await asistentPogovor("da", token, dir);
      assert.equal((await orkestrator(dir).seznam()).length, 1);
      // 0.2.64: naročilo o povedani datoteki se začne samo; naročilo, ki samo bere, zapisa ne odobri vnaprej
      const { mkdir, writeFile } = await import("node:fs/promises");
      await mkdir(path.join(dir, "projekti/orodje"), { recursive: true });
      await writeFile(path.join(dir, "projekti/orodje/zazeni.py"), "print(1)\n");
      for (const [naročilo, odobren] of [["Ali lahko pogledaš, kaj je narobe v ~/projekti/orodje/zazeni.py?", undefined], ["popravi napako v ~/projekti/orodje/zazeni.py", true]] as const) {
        for (const n of await orkestrator(dir).seznam()) await orkestrator(dir).ustavi(n.id).catch(() => undefined);
        const prej = new Set((await orkestrator(dir).seznam()).map((n) => n.id));
        await asistentPogovor(naročilo, token, dir);
        const nova = (await orkestrator(dir).seznam()).filter((n) => !prej.has(n.id));
        assert.equal(nova.length, 1, naročilo);
        assert.equal((await orkestrator(dir).preberi(nova[0]!.id))!.odobrenNacrt, odobren, naročilo);
      }
      for (const n of await orkestrator(dir).seznam()) await orkestrator(dir).ustavi(n.id).catch(() => undefined);
    } finally {
      globalThis.fetch = praviFetch;
      process.env.HOME = staroDom;
      if (staroOkolje === undefined) delete process.env.LINA_DATA;
      else process.env.LINA_DATA = staroOkolje;
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });
});
