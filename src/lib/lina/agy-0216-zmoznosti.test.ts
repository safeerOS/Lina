import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { NAVODILO_ASISTENTA } from "./asistent-pogovor.server.ts";
import { AGENTI, argvAgenta, OPIS_AGENTOV } from "./claude-naloge.ts";
import { FUNKCIJE_LINE, navodiloOSebi } from "./o-sebi.server.ts";
import { besediloOdgovora } from "./providers.ts";
import {
  izvediProgramerskoNalogo,
  pripraviMapo,
  zahtevanoSteviloPreizkusov,
  zaznajProgramerskoNalogo,
} from "./programerska-naloga.server.ts";

describe("agy-0216: samostojno programiranje, mapa in upravljanje vseh agentov", () => {
  it("o-sebi in sistemsko navodilo vkljucujeta samostojno programiranje brez Claude Code", () => {
    const oSebi = navodiloOSebi("0.2.15");
    assert.match(oSebi, /samostojno programiranje/i);
    assert.match(oSebi, /brez potrebe po Claude Code/i);
    assert.ok(FUNKCIJE_LINE.some((f) => f.modul === "programerska-naloga.server.ts"));
    assert.ok(FUNKCIJE_LINE.some((f) => f.modul === "delovna-kopija.server.ts"));
    assert.match(NAVODILO_ASISTENTA, /BREZ potrebe po Claude Code/i);
  });

  it("zahtevanoSteviloPreizkusov prepozna zahteve iz besedila (vkljucno z vec stevili in zgornjo mejo)", () => {
    assert.equal(zahtevanoSteviloPreizkusov("napiši TS modul in vsaj 15 primerov z node:test"), 15);
    assert.equal(zahtevanoSteviloPreizkusov("napiši 12 preizkusov"), 12);
    assert.equal(zahtevanoSteviloPreizkusov("write at least 20 tests"), 20);
    assert.equal(zahtevanoSteviloPreizkusov("vsaj 5 testov za prazne vhode in vsaj 15 testov skupno"), 15);
    assert.equal(zahtevanoSteviloPreizkusov("vsaj 600 testov"), 500);
    assert.equal(zahtevanoSteviloPreizkusov("napiši modul in preizkuse"), 1);
  });

  it("A1: stevilka razlicice pred besedo »tests« ni zahtevano stevilo preizkusov; pravo stevilo ostane", () => {
    for (const naloga of ["Uporabi Node 22 tests runner.", "Napiši modul; Python 3 testi naj tečejo.", "Java 21 tests z JUnit.", "node v22 tests", "razvrsti 1000 primerov",
      "Node.js 22 tests", "JUnit 5 teste poženi", "Vitest 3 tests", "Jest 29 tests", "Kotlin 2 testi"]) {
      assert.equal(zahtevanoSteviloPreizkusov(naloga), 1, naloga);
    }
    assert.equal(zahtevanoSteviloPreizkusov("Za Node 22 napiši 15 testov."), 15);
    assert.equal(zahtevanoSteviloPreizkusov("write 8 tests for Python 3"), 8);
  });

  it("izvediProgramerskoNalogo ne trdi uspeha, ce uspe manj preizkusov od zahtevanega stevila", async () => {
    const koren = mkdtempSync(path.join(tmpdir(), "lina-agy-0216-"));
    try {
      let obrat = 0;
      const izid = await izvediProgramerskoNalogo(
        "Napiši TypeScript modul in vsaj 5 preizkusov z node:test.",
        koren,
        {
          najvecObratov: 2,
          model: async (_s, vhod) => {
            obrat++;
            if (obrat === 2) assert.match(vhod, /najmanj 5 preizkusov/i);
            return {
              ok: true,
              text: "=== DATOTEKA: m.ts ===\nexport const x = 1;\n=== KONEC ===\n=== DATOTEKA: m.test.ts ===\nimport { test } from 'node:test';\ntest('1', () => {});\n=== KONEC ===",
            };
          },
          zazeni: async () => {
            const n = obrat === 1 ? 2 : 5;
            const okVrstice = Array.from({ length: n }, (_, i) => `ok ${i + 1} - t${i + 1}\n  ---\n  type: 'test'\n  ...`).join("\n");
            return { koda: 0, izpis: `TAP version 13\n${okVrstice}\n# tests ${n}\n# pass ${n}\n# fail 0\n` };
          },
        },
      );
      assert.equal(obrat, 2);
      assert.equal(izid.uspelo, true);
      assert.equal(izid.uspelih, 5);
    } finally {
      rmSync(koren, { recursive: true, force: true });
    }
  });

  it("zaznajProgramerskoNalogo zazna zgradi/programiraj in pripraviMapo ustvari ~/Lina-naloge/<ime>", async () => {
    const dom = mkdtempSync(path.join(tmpdir(), "lina-dom-0216-"));
    try {
      const z = zaznajProgramerskoNalogo("Zgradi TypeScript modul v ~/Lina-naloge/moj-test z node:test preizkusi");
      assert.ok(z);
      assert.equal(z.mapa, "~/Lina-naloge/moj-test");
      const p = await pripraviMapo(z, { dom, meje: { prepovedane: [], podatki: path.join(dom, ".config", "Lina") } });
      assert.equal(p.ok, true);
    } finally {
      rmSync(dom, { recursive: true, force: true });
    }
  });

  it("AGENTI vsebuje vse uporabnikove agente (vkljucno s codex, gemini, aider)", () => {
    for (const id of ["claude", "agy", "opencode", "codex", "gemini", "aider", "kimi", "pi", "grok", "grok-ozadje"] as const) {
      assert.ok((AGENTI as readonly string[]).includes(id), `manjka agent ${id}`);
      assert.ok(OPIS_AGENTOV[id].ime.length > 0);
    }
    assert.deepEqual(argvAgenta("codex", "naloga"), ["naloga"]);
    assert.deepEqual(argvAgenta("gemini", "naloga"), ["-i", "naloga"]);
    assert.equal(argvAgenta("aider", "naloga"), null);
  });

  it("besediloOdgovora zazna odrezan odgovor pri Claude, Gemini in OpenAI/OpenRouter", () => {
    const cl = besediloOdgovora("claude", JSON.stringify({ type: "message", stop_reason: "max_tokens", content: [{ type: "text", text: "Polovica stav" }] }));
    assert.equal(cl.ok, true);
    if (cl.ok) assert.equal(cl.odrezano, true);

    const gm = besediloOdgovora("gemini", JSON.stringify({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "Polovica" }] } }] }));
    assert.equal(gm.ok, true);
    if (gm.ok) assert.equal(gm.odrezano, true);

    const oa = besediloOdgovora("openrouter", JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "Polovica" } }] }));
    assert.equal(oa.ok, true);
    if (oa.ok) assert.equal(oa.odrezano, true);

    const ok = besediloOdgovora("claude", JSON.stringify({ type: "message", stop_reason: "end_turn", content: [{ type: "text", text: "Cel stavek." }] }));
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.odrezano, false);
  });
});
