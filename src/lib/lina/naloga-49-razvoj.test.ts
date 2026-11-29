/**
 * Naloga 49 (29. 11. 2026): razvojni tok - Gradle se lokalno ne poganja (tocka 6). Pravi orodjaLine v zacasni mapi z dovoljeno mapo
 * lastnika; peskovnik in model nista potrebna (zavrnitev pride pred zagonom). Brez popravka (d62a523) ./gradlew test velja kot varen ukaz.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { orodjaLine, type OdvisnostiOrodij } from "./orkestrator-orodja.server.ts";
import type { IzidOrodja, KontekstOrodja, OrodjeOrkestratorja } from "./orkestrator.ts";
import { jePreizkusniUkaz } from "./razvojni-tok.ts";

const kontekst = (potrjeno = true): KontekstOrodja => ({ nalogaId: "o-00000000000000b9", signal: new AbortController().signal, potrjeno });
const besedilo = (i: IzidOrodja) => ("ok" in i ? (i.ok ? i.rezultat : i.napaka) : JSON.stringify(i));

async function okolje(odv: OdvisnostiOrodij = {}) {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n49r-")));
  const root = path.join(baza, "podatki");
  const delo = path.join(baza, "delo");
  const proj = path.join(delo, "android");
  await mkdir(proj, { recursive: true });
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
  const orodja = new Map(orodjaLine(root, odv).map((o) => [o.definicija.ime, o]));
  const o = (ime: string): OrodjeOrkestratorja => orodja.get(ime) ?? assert.fail(ime);
  return { baza, root, delo, proj, o };
}

describe("naloga 49 tocka 6: Gradle se lokalno ne poganja", () => {
  for (const ukaz of ["./gradlew test", "./gradlew --offline :app:testDebugUnitTest", "gradle check", "./gradlew compileDebugKotlin"]) {
    it(`zazeni_preizkuse zavrne »${ukaz}« (tudi z nadomestkom preizkusa, ki bi sicer tekel)`, async () => {
      const teklo: string[] = [];
      const e = await okolje({ preizkus: async (_m, u) => (teklo.push(u), { koda: 0, izpis: "# pass 1\n# fail 0" }) });
      const r = await e.o("zazeni_preizkuse").izvedi({ mapa: e.proj, ukaz }, kontekst());
      assert.ok("ok" in r && !r.ok, besedilo(r));
      assert.match(besedilo(r), /Gradle se lokalno ne poganja/);
      assert.deepEqual(teklo, [], "nic ni teklo");
    });
  }

  it("projekt samo z Gradlom: privzeti ukaz ni Gradle (zavrnitev z napotkom na CI, brez zagona)", async () => {
    const e = await okolje();
    await writeFile(path.join(e.proj, "settings.gradle.kts"), "rootProject.name = \"x\"\n");
    await writeFile(path.join(e.proj, "build.gradle.kts"), "plugins { id(\"com.android.application\") }\nandroid { }\n");
    await writeFile(path.join(e.proj, "gradlew"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const r = await e.o("zazeni_preizkuse").izvedi({ mapa: e.proj }, kontekst());
    assert.ok("ok" in r && !r.ok, besedilo(r));
    assert.match(besedilo(r), /Gradle se lokalno ne poganja/);
  });

  it("izid Gradla ne steje kot dokaz preizkusa za drevo; opis orodja ne ponuja Gradla", async () => {
    for (const u of ["./gradlew test", "./gradlew check", "./gradlew testDebugUnitTest", "gradle test", "gradle check"]) assert.equal(jePreizkusniUkaz(u), false, u);
    assert.equal(jePreizkusniUkaz("npm test"), true);
    const e = await okolje();
    assert.doesNotMatch(e.o("zazeni_preizkuse").definicija.opis, /\.\/gradlew test/);
  });
});
