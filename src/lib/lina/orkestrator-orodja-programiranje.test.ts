import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdtemp, mkdir, rm, writeFile, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { DOVOLJENI_MOZGANI_PROGRAMIRANJA, nastaviMozganeProgramiranja, nastaviOrkestrator } from "./orkestrator.server.ts";
import { podpisSeznama } from "./claude-naloge.server.ts";

describe("orkestrator-orodja: isci_v_kodi, zazeni_preizkuse in mozgani programiranja", () => {
  it("isci_v_kodi: najde besedilo, ignorira skrivnosti in .git ter vrne vrstice", async () => {
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-prog-tools-")));
    try {
      const root = path.join(baza, "podatki");
      const projektMapa = path.join(baza, "projekt");
      await mkdir(path.join(projektMapa, "src"), { recursive: true });
      await mkdir(path.join(projektMapa, ".git"), { recursive: true });
      await mkdir(root, { recursive: true });

      await writeFile(path.join(projektMapa, "src", "index.ts"), "const sporocilo = \"Pozdravljena Lina!\";\nconsole.log(sporocilo);\n");
      await writeFile(path.join(projektMapa, "src", "skrivnost.ts"), "const apiKey = \"sk-12345678901234567890\";\n");
      await writeFile(path.join(projektMapa, ".env"), "SECRET_TOKEN=sk-abcdef12345678901234567890\n");
      await writeFile(path.join(projektMapa, ".git", "HEAD"), "ref: refs/heads/main\n");

      // Nastavimo veljavno podpisane dovoljene mape
      const podpisi = {
        podpisMap: await podpisSeznama(root, "mape", [projektMapa]),
        podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []),
      };
      await writeFile(
        path.join(root, "claude-naloge.json"),
        JSON.stringify({ v: 1, mape: [projektMapa], naloge: [], prepovedane: [], ...podpisi }),
      );

      const orodja = orodjaLine(root);
      const isci = orodja.find((o) => o.definicija.ime === "isci_v_kodi");
      assert.ok(isci);

      // Iskanje besedila "Lina"
      const r1 = await isci.izvedi({ mapa: projektMapa, poizvedba: "Lina" }, { nalogaId: "o-test", signal: new AbortController().signal });
      assert.ok("ok" in r1 && r1.ok);
      assert.ok("rezultat" in r1 && String(r1.rezultat).includes(`${path.join("src", "index.ts")}:1:`)); // naloga 97: na Windows »src\index.ts«
      assert.ok("rezultat" in r1 && String(r1.rezultat).includes("Pozdravljena Lina!"));

      // Iskanje skrivnosti: .env mora biti preskocen, vrednost v kodi zakrita
      const r2 = await isci.izvedi({ mapa: projektMapa, poizvedba: "apiKey" }, { nalogaId: "o-test", signal: new AbortController().signal });
      assert.ok("ok" in r2 && r2.ok);
      assert.ok("rezultat" in r2 && !String(r2.rezultat).includes(".env"));
      assert.ok("rezultat" in r2 && !String(r2.rezultat).includes(".git"));
    } finally {
      await rm(baza, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it("zazeni_preizkuse: ima potrditev: true in izvede preizkus v peskovniku", async () => {
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-test-run-")));
    try {
      const root = path.join(baza, "podatki");
      const projektMapa = path.join(baza, "projekt");
      await mkdir(root, { recursive: true });
      await mkdir(projektMapa, { recursive: true });

      const podpisi = {
        podpisMap: await podpisSeznama(root, "mape", [projektMapa]),
        podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []),
      };
      await writeFile(
        path.join(root, "claude-naloge.json"),
        JSON.stringify({ v: 1, mape: [projektMapa], naloge: [], prepovedane: [], ...podpisi }),
      );

      let klicanUkaz = "";
      const orodja = orodjaLine(root, {
        preizkus: async (mapa, ukaz) => {
          klicanUkaz = ukaz;
          return { koda: 0, izpis: "PASS 5 testov opravljenih v 120ms" };
        },
      });

      const zagon = orodja.find((o) => o.definicija.ime === "zazeni_preizkuse");
      assert.ok(zagon);
      assert.equal(zagon.razred, "pisanje");
      assert.equal(zagon.potrditev, true); // Lastnik mora zagon vedno potrditi!

      const izid = await zagon.izvedi({ mapa: projektMapa }, { nalogaId: "o-test", signal: new AbortController().signal });
      assert.ok("ok" in izid && izid.ok);
      assert.equal(klicanUkaz, "test");
      assert.ok("rezultat" in izid && String(izid.rezultat).includes("PASS 5 testov"));
    } finally {
      await rm(baza, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it("mozgani za programiranje: podprti so tocno Gemini/Vertex, OpenRouter, OmniRoute, NVIDIA, OpenAI, Grok in lasten streznik (Claude ne; S7 c, 14. 12. 2026)", async () => {
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("gemini"));
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("vertex"));
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("openrouter"));
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("omniroute"));
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("nvidia"));
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("openai"));
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("grok"));
    assert.ok(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("custom"));
    assert.equal(DOVOLJENI_MOZGANI_PROGRAMIRANJA.size, 8);
    assert.equal(DOVOLJENI_MOZGANI_PROGRAMIRANJA.has("claude"), false);

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lina-brain-test-"));
    try {
      await nastaviMozganeProgramiranja("openrouter", tmpDir);
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
