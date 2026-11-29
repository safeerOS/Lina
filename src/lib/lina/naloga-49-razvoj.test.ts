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

describe("naloga 49 tocka 3: nastavitev testnega PC v vmesniku", () => {
  // naslov je sestavljen iz delov (v repozitoriju ni dobesednega naslova domacega omrezja)
  const NASLOV = ["testni", "pc", "primer", "local"].join(".");
  const OBR = { naslov: NASLOV, uporabnik: "preizkus", kljuc: "", nodeBin: "/opt/node/bin", npm: "/opt/npm/bin/npm-cli.js", nodeModules: "/opt/lina/node_modules", meja: "3G" };

  async function lastnik() {
    const e = await okolje();
    const { setupOwner } = await import("./auth.server.ts");
    const token = await setupOwner("geslo-test-1234", e.root);
    return { ...e, token, rt: await import("./razvojni-tok.server.ts") };
  }
  async function vseDatoteke(d: string): Promise<string[]> {
    const { readdir } = await import("node:fs/promises");
    const out: string[] = [];
    for (const x of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, x.name);
      if (x.isDirectory()) out.push(...(await vseDatoteke(p)));
      else if (x.isFile()) out.push(p);
    }
    return out;
  }

  it("shrani iz obrazca (samo lastnik): cilj = uporabnik@naslov, podpisano; neveljavna polja zavrnjena", async () => {
    const e = await lastnik();
    await assert.rejects(e.rt.shraniTestniPcLastnika("napacen", OBR, e.root));
    const s = await e.rt.shraniTestniPcLastnika(e.token, OBR, e.root);
    assert.equal(s.nastavljen, true);
    assert.deepEqual(s.obrazec, OBR);
    assert.equal((await e.rt.preberiTestniPc(e.root))?.cilj, `preizkus@${NASLOV}`);
    for (const slab of [{ uporabnik: "-oProxyCommand=x" }, { naslov: `${NASLOV} -v` }, { nodeModules: "relativna/pot" }, { meja: "1T" }, { kljuc: "/a/../b" }]) {
      await assert.rejects(e.rt.shraniTestniPcLastnika(e.token, { ...OBR, ...slab }, e.root), JSON.stringify(slab));
    }
    assert.deepEqual((await e.rt.stanjeTestnegaPcLastnika(e.token, e.root)).obrazec, OBR, "zavrnjen vnos ne prepise veljavne nastavitve");
  });

  for (const [ime, kode, stopnja, vzorec] of [
    ["meja deluje", [0], "ok", /Meja pomnilnika .* deluje/],
    ["ssh ne deluje", [255], "ssh", /Povezava ssh ni uspela/],
    ["brez uporabniske seje systemd", [1, 0], "systemd", /loginctl enable-linger/],
  ] as const) {
    it(`»Preveri povezavo«: ${ime} - stalno sporocilo brez naslova; isti ssh kot poln tek`, async () => {
      const e = await lastnik();
      await e.rt.shraniTestniPcLastnika(e.token, OBR, e.root);
      const klici: string[][] = [];
      let i = 0;
      const zazeni = async (program: string, args: readonly string[]) => {
        klici.push([program, ...args]);
        const koda = kode[Math.min(i++, kode.length - 1)]!;
        // lazni ssh izpise naslov (kot pravi ssh v napakah) - ne sme priti v izid
        return { koda, izpis: `izpis ${NASLOV}`, napaka: `ssh: connect to host ${NASLOV} port 22: refused` };
      };
      const r = await e.rt.preveriTestniPcLastnika(e.token, e.root, { zazeni });
      assert.equal(r.stopnja, stopnja);
      assert.equal(r.ok, stopnja === "ok");
      assert.match(r.sporocilo, vzorec);
      assert.ok(!JSON.stringify(r).includes(NASLOV), "naslov ni v izidu");
      assert.deepEqual(klici[0]!.slice(0, 5), ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]);
      assert.match(klici[0]!.at(-1)!, /^systemd-run --user --scope -q -p MemoryMax=\S+ -p MemorySwapMax=0 true$/);
      for (const p of await vseDatoteke(e.root)) {
        if (p.endsWith(path.join("razvoj", "testni-pc.json"))) continue;
        const { readFile } = await import("node:fs/promises");
        assert.ok(!(await readFile(p, "latin1")).includes(NASLOV), `naslov ni zapisan v ${p}`);
      }
      await assert.rejects(e.rt.preveriTestniPcLastnika("napacen", e.root, { zazeni }), "samo lastnik");
    });
  }

  it("orodja modela ne morejo nastaviti testnega PC (v registru ni orodja za nastavitev)", async () => {
    const e = await okolje();
    const imena = orodjaLine(e.root).map((o) => o.definicija.ime);
    assert.ok(!imena.some((x) => /testn|testni_pc|nastavi_testni/i.test(x)), imena.join(", "));
  });
});
