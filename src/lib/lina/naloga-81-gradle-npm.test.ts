/**
 * Naloga 81 (iz POROCILA-49, najdba #6): `npm test` ali `npm run x`, katerega skripta v package.json klice ./gradlew, je obsel pravilo
 * »Gradle se lokalno ne poganja« (odlocitev lastnika 19. 11. 2026). Pravi orodjaLine v zacasni mapi; nadomestek preizkusa bi tekel.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { podpisSeznama } from "./claude-naloge.server.ts";
import { orodjaLine, type OdvisnostiOrodij } from "./orkestrator-orodja.server.ts";
import type { IzidOrodja, KontekstOrodja, OrodjeOrkestratorja } from "./orkestrator.ts";

const kontekst = (): KontekstOrodja => ({ nalogaId: "o-00000000000000c1", signal: new AbortController().signal, potrjeno: true });
const besedilo = (i: IzidOrodja) => ("ok" in i ? (i.ok ? i.rezultat : i.napaka) : JSON.stringify(i));

async function okolje(skripte: Record<string, string>, odv: OdvisnostiOrodij = {}) {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n81g-")));
  const root = path.join(baza, "podatki");
  const delo = path.join(baza, "delo");
  const proj = path.join(delo, "projekt");
  await mkdir(proj, { recursive: true });
  await mkdir(root, { recursive: true });
  await writeFile(path.join(proj, "package.json"), JSON.stringify({ name: "p", scripts: skripte }));
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
  const orodja = new Map(orodjaLine(root, odv).map((o) => [o.definicija.ime, o]));
  const o = (ime: string): OrodjeOrkestratorja => orodja.get(ime) ?? assert.fail(ime);
  return { proj, o };
}

describe("naloga 81: Gradle prek skripte npm se lokalno ne pozene", () => {
  const primeri: { opis: string; skripte: Record<string, string>; ukaz?: string }[] = [
    { opis: "npm test -> ./gradlew test", skripte: { test: "./gradlew test" }, ukaz: "npm test" },
    { opis: "npm run android -> cd android && ./gradlew assembleDebug", skripte: { android: "cd android && ./gradlew assembleDebug" }, ukaz: "npm run android" },
    { opis: "npm test -> pretest z Gradlom", skripte: { pretest: "gradle check", test: "node --test" }, ukaz: "npm test" },
    { opis: "npm test -> npm run x -> gradlew (gnezdeno)", skripte: { test: "npm run x", x: "./gradlew check" }, ukaz: "npm test" },
    { opis: "yarn android -> gradlew", skripte: { android: "./gradlew test" }, ukaz: "yarn android" },
    { opis: "brez ukaza: privzeti npm test -> gradlew", skripte: { test: "./gradlew test" } },
  ];
  for (const p of primeri) {
    it(`zavrne: ${p.opis}`, async () => {
      const teklo: string[] = [];
      const e = await okolje(p.skripte, { preizkus: async (_m, u) => (teklo.push(u), { koda: 0, izpis: "# pass 1\n# fail 0" }) });
      const r = await e.o("zazeni_preizkuse").izvedi({ mapa: e.proj, ...(p.ukaz ? { ukaz: p.ukaz } : {}) }, kontekst());
      assert.ok("ok" in r && !r.ok, besedilo(r));
      assert.match(besedilo(r), /Gradle se lokalno ne poganja/);
      assert.deepEqual(teklo, [], "nic ni teklo");
    });
  }

  it("kontrola: npm test brez Gradla tece (nadomestek preizkusa dobi ukaz)", async () => {
    const teklo: string[] = [];
    const e = await okolje({ test: "node --test", lint: "echo gradlew-ni-ukaz" }, { preizkus: async (_m, u) => (teklo.push(u), { koda: 0, izpis: "# pass 1\n# fail 0" }) });
    const r = await e.o("zazeni_preizkuse").izvedi({ mapa: e.proj, ukaz: "npm test" }, kontekst());
    assert.ok("ok" in r && r.ok, besedilo(r));
    assert.deepEqual(teklo, ["npm test"]);
  });
});
