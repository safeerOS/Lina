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

describe("naloga 49 tocka 4: zaupna gradnja skozi ista vrata", () => {
  const SHA = "a".repeat(40);
  function lazniGh(klici: string[], stanje: { teki: string }) {
    return async (_p: string, args: readonly string[]) => {
      const a = args.join(" ");
      klici.push(a);
      if (a.startsWith("api --paginate repos/safeerOS/Lina/branches")) return "main\nfunkcija\n";
      if (a.startsWith("api repos/safeerOS/Lina/branches/")) return `${SHA}\n`;
      if (a === "api repos/safeerOS/Lina --jq .default_branch") return "main\n";
      if (a.startsWith("run list")) return stanje.teki;
      if (a.startsWith("run view")) return JSON.stringify({ status: "completed", conclusion: "success", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), jobs: [] });
      return "";
    };
  }

  it("zaupni tok je na zaprtem seznamu: samo privzeta veja, pregled kode pred zagonom, izhodi se ne prenesejo in ne namestijo", async () => {
    const e = await okolje();
    const { setupOwner } = await import("./auth.server.ts");
    const token = await setupOwner("geslo-test-1234", e.root);
    const gg = await import("./gradnje-github.server.ts");
    const { TOKOVI } = await import("./gradnje-github.ts");
    assert.equal(TOKOVI["zaupna-gradnja.yml"].vrsta, "zaupno");
    const klici: string[] = [];
    const st = { teki: "[]" };
    let pregled: string | null = "Commit ni pregledan.";
    const o = { spremljaj: false, najdi: (p: string) => (p === "gh" ? "/opt/gh/bin/gh" : null), izvedi: lazniGh(klici, st), pregled: async () => pregled };
    assert.equal(await gg.predlagajGradnjo(e.root, "zaupna-gradnja.yml", "funkcija", o, "lastnik", true), null, "zaupni tok samo s privzete veje");
    const z = (await gg.predlagajGradnjo(e.root, "zaupna-gradnja.yml", "main", o, "lastnik", true))!;
    assert.ok(z, "predlog za privzeto vejo");
    await assert.rejects(gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev }, e.root, o), { razlog: "pregled" });
    assert.ok(!klici.some((a) => a.startsWith("workflow run")), "brez pregleda ni zagona");
    pregled = null;
    await gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev }, e.root, o);
    assert.ok(klici.some((a) => a.startsWith("workflow run zaupna-gradnja.yml -R safeerOS/Lina --ref main")));
    st.teki = JSON.stringify([{ databaseId: 900, headSha: SHA, createdAt: new Date(Date.now() + 1000).toISOString() }]);
    await gg.spremljajGradnje(e.root, o);
    await gg.spremljajGradnje(e.root, o);
    const g = (await gg.stanjeGradenj(token, e.root, o)).gradnje.find((x) => x.id === z.id)!;
    assert.equal(g.stanje, "koncano");
    assert.equal(g.lahkoNamesti, false, "zaupnih izhodov Lina ne namesti");
    assert.ok(!klici.some((a) => a.startsWith("run download")), "sifrirani izhodi se ne prenesejo");
  });

  it("sproziGradnjoNaGithubu: tok zunaj zaprtega seznama zavrnjen; zaupni tok brez pregleda zavrnjen", async () => {
    const e = await okolje();
    const rt = await import("./razvojni-tok.server.ts");
    await assert.rejects(rt.sproziGradnjoNaGithubu(e.root, { tok: "tuj-tok.yml" as never, veja: "main", commit: SHA }), /zaprtem seznamu/);
    await assert.rejects(rt.sproziGradnjoNaGithubu(e.root, { tok: "zaupna-gradnja.yml", veja: "main", commit: SHA }), /pregled/i);
  });

  it("potisk zaupne kode: brez pregleda kode in polnega teka zavrnjen ze ob predlogu; vrata se preverijo znova ob izvedbi", async () => {
    const { execFileSync } = await import("node:child_process");
    const z = await import("./zaupno.server.ts");
    const e = await okolje();
    const repo = path.join(e.delo, "repo");
    const gol = path.join(e.baza, "gol.git");
    const g = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=Safeer", "-c", "user.email=info@safeer.si", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }).trim();
    await mkdir(repo, { recursive: true });
    g(e.baza, "init", "-q", "--bare", gol);
    g(repo, "init", "-q", "-b", "main");
    await writeFile(path.join(repo, "a.txt"), "a\n");
    g(repo, "add", "a.txt");
    g(repo, "commit", "-q", "-m", "a");
    g(repo, "remote", "add", "origin", gol);
    const odv = { dom: path.join(e.baza, "dom"), zacasnaKoren: e.baza, uporabnik: "anaprimer" };
    await assert.rejects(z.predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, odv), /ista vrata/, "privzeta vrata: ni pregleda, ni teka");
    let vrata: string | null = null;
    const pr = await z.predlagajDejanje(e.root, { vrsta: "potisk", repo, veja: "zaupno" }, { ...odv, vrata: async () => vrata });
    vrata = "Pregled kode za commit ni opravljen.";
    await assert.rejects(z.potisniZaupno(e.root, { id: pr.id, zgostitev: pr.zgostitev }, { ...odv, vrata: async () => vrata }), /ista vrata/);
    assert.equal(g(gol, "branch", "--list"), "", "nic ni potisnjeno");
  });
});

describe("naloga 49 tocka 4: zgostitev potrditve zaupnega dejanja nikoli v izid orodja modela", () => {
  it("predlagajDejanje, potisniZaupno in nastaviSkrivnostCI klice samo zaupno.server.ts (ne orodje, ne pogovor, ne vmesnik modela)", async () => {
    const { readdir, readFile } = await import("node:fs/promises");
    const koren = path.resolve(import.meta.dirname, "../..");
    const klicatelji: string[] = [];
    const preglej = async (d: string): Promise<void> => {
      for (const x of await readdir(d, { withFileTypes: true })) {
        const p = path.join(d, x.name);
        if (x.isDirectory()) await preglej(p);
        else if (/\.(ts|tsx|mts|mjs)$/.test(x.name) && !/\.(test|spec)\./.test(x.name) && /\b(predlagajDejanje|potisniZaupno|nastaviSkrivnostCI)\b/.test(await readFile(p, "utf8"))) klicatelji.push(path.relative(koren, p));
      }
    };
    await preglej(koren);
    assert.deepEqual(klicatelji, [path.join("lib", "lina", "zaupno.server.ts")]);
    const e = await okolje();
    const imena = orodjaLine(e.root).map((o) => o.definicija.ime);
    assert.ok(!imena.some((x) => /potisni_zaupno|nastavi_skrivnost|predlagaj_dejanje/.test(x)), imena.join(", "));
  });
});

describe("naloga 49 tocka 5: gradnja lastnika iz zavihka brez pregleda", () => {
  const SHA = "b".repeat(40);
  async function pripravi() {
    const e = await okolje();
    const { setupOwner } = await import("./auth.server.ts");
    const token = await setupOwner("geslo-test-1234", e.root);
    const gg = await import("./gradnje-github.server.ts");
    const klici: string[] = [];
    const o = {
      spremljaj: false,
      najdi: (p: string) => (p === "gh" ? "/opt/gh/bin/gh" : null),
      izvedi: async (_p: string, args: readonly string[]) => {
        const a = args.join(" ");
        klici.push(a);
        if (a.startsWith("api --paginate repos/safeerOS/Lina/branches")) return "main\nfunkcija\n";
        if (a.startsWith("api repos/safeerOS/Lina/branches/")) return `${SHA}\n`;
        if (a === "api repos/safeerOS/Lina --jq .default_branch") return "main\n";
        if (a.startsWith("run list")) return "[]";
        return "";
      },
      pregled: async () => "Za commit ni pregleda kode.",
    };
    return { ...e, token, gg, klici, o };
  }
  const zagnano = (klici: string[]) => klici.some((a) => a.startsWith("workflow run"));

  it("lastnikov predlog: brez izrecnega ukaza zavrnjen (»pregled«); »Zgradi brez pregleda« zazene in zapise oznako", async () => {
    const { root, token, gg, klici, o } = await pripravi();
    const z = (await gg.predlagajGradnjo(root, "gradnja.yml", "funkcija", o, "lastnik", true))!;
    await assert.rejects(gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev }, root, o), { razlog: "pregled" });
    await assert.rejects(gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev, brezPregleda: "true" }, root, o), { razlog: "pregled" }, "samo strogo true");
    await assert.rejects(gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev, brezPregleda: true, podobne: true }, root, o), { razlog: "pregled" }, "nikoli z dovoljenjem za podobne");
    assert.equal(zagnano(klici), false);
    await gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev, brezPregleda: true }, root, o);
    assert.equal(zagnano(klici), true);
    const g = (await gg.stanjeGradenj(token, root, o)).gradnje.find((x) => x.id === z.id)!;
    assert.equal(g.brezPregleda, true, "gradnja brez pregleda je oznacena v zapisu");
    await assert.rejects(gg.ukazGradenj("napacen", { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev, brezPregleda: true }, root, o), "samo lastnik");
  });

  it("slepi pregled #2: zaupna gradnja nikoli brez pregleda, tudi na lastnikov izrecni ukaz", async () => {
    const { root, token, gg, klici, o } = await pripravi();
    const z = (await gg.predlagajGradnjo(root, "zaupna-gradnja.yml", "main", o, "lastnik", true))!;
    assert.ok(z);
    await assert.rejects(gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev, brezPregleda: true }, root, o), { razlog: "pregled" });
    assert.equal(zagnano(klici), false);
  });

  it("Linin in telefonski predlog: »brez pregleda« ne velja (Lina sama brez pregleda nikoli ne gradi)", async () => {
    const { root, token, gg, klici, o } = await pripravi();
    const lina = (await gg.predlagajGradnjo(root, "gradnja.yml", "funkcija", o, "lina", true))!;
    await assert.rejects(gg.ukazGradenj(token, { ukaz: "potrdi", id: lina.id, zgostitev: lina.zgostitev, brezPregleda: true }, root, o), { razlog: "pregled" });
    const tel = (await gg.predlagajGradnjo(root, "racunalnik.yml", "funkcija", o, "telefon", true))!;
    await assert.rejects(gg.ukazGradenj(token, { ukaz: "potrdi", id: tel.id, zgostitev: tel.zgostitev, brezPregleda: true }, root, o), { razlog: "pregled" });
    await assert.rejects(gg.telefonPotrdi(root, tel.id, tel.zgostitev, o), { razlog: "pregled" });
    assert.equal(zagnano(klici), false);
  });
});

describe("naloga 49 tocka 4: zaupna gradnja vedno z lastnikovim »da« za zagon; telefon je ne vidi", () => {
  const SHA = "c".repeat(40);
  it("»velja za podobne« ne velja za zaupno gradnjo; telefon ne dobi zaupnega toka in ga ne predlaga", async () => {
    const e = await okolje();
    const { setupOwner } = await import("./auth.server.ts");
    const token = await setupOwner("geslo-test-1234", e.root);
    const gg = await import("./gradnje-github.server.ts");
    const klici: string[] = [];
    const o = {
      spremljaj: false,
      najdi: (p: string) => (p === "gh" ? "/opt/gh/bin/gh" : null),
      izvedi: async (_p: string, args: readonly string[]) => {
        const a = args.join(" ");
        klici.push(a);
        if (a.startsWith("api --paginate repos/safeerOS/Lina/branches")) return "main\n";
        if (a.startsWith("api repos/safeerOS/Lina/branches/")) return `${SHA}\n`;
        if (a === "api repos/safeerOS/Lina --jq .default_branch") return "main\n";
        if (a.startsWith("run list")) return st.teki;
        if (a.startsWith("run view")) return JSON.stringify({ status: "completed", conclusion: "success", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), jobs: [] });
        return "";
      },
      pregled: async () => null,
    };
    const st = { teki: "[]" };
    const z = (await gg.predlagajGradnjo(e.root, "zaupna-gradnja.yml", "main", o, "lastnik", true))!;
    await gg.ukazGradenj(token, { ukaz: "potrdi", id: z.id, zgostitev: z.zgostitev, podobne: true }, e.root, o);
    const zagonov = () => klici.filter((a) => a.startsWith("workflow run zaupna-gradnja.yml")).length;
    assert.equal(zagonov(), 1);
    // prvi tek konca (tok je spet prost), sicer bi drugi predlog cakal ze zaradi zasedenega toka
    st.teki = JSON.stringify([{ databaseId: 901, headSha: SHA, createdAt: new Date(Date.now() + 1000).toISOString() }]);
    await gg.spremljajGradnje(e.root, o);
    await gg.spremljajGradnje(e.root, o);
    assert.equal((await gg.stanjeGradenj(token, e.root, o)).gradnje.find((x) => x.id === z.id)?.stanje, "koncano");
    // drugi predlog (npr. Linina oznaka v pogovoru) po »podobne« NE steka sam
    const z2 = (await gg.predlagajGradnjo(e.root, "zaupna-gradnja.yml", "main", o, "lina", false))!;
    assert.equal(z2.stanje, "caka", "zaupna gradnja vedno caka lastnika");
    assert.equal(zagonov(), 1);
    const tel = await gg.telefonStanje(e.root, o);
    assert.ok(!tel.tokovi.some((x) => x.tok === "zaupna-gradnja.yml"), "telefon ne dobi zaupnega toka");
    assert.ok(!tel.gradnje.some((x) => x.tok === "zaupna-gradnja.yml"), "telefon ne dobi zaupnih gradenj");
    await assert.rejects(gg.telefonPredlog(e.root, "zaupna-gradnja.yml", "main", o), "telefon zaupne gradnje ne predlaga");
  });
});
