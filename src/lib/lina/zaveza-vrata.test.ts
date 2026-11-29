/**
 * NALOGA-76: (1) »Ustavi vse« ustavi pravi tek v ozadju (proces, ki ga zazene ta preizkus) in zapre samodejne odobritve, dokler lastnik ne
 * izbere »Nadaljuj«; (2) vrata zaveze so vezana na vse vhode z ucinkom (seznam spodaj; vhod brez vrat = preizkus pade).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { ukazAvtonomije } from "./avtonomija.server.ts";
import { najdiDovoljenje, zapisiDovoljenje } from "./dovoljenja-podobne.server.ts";
import { zazeniGrokVOzadju } from "./grok-ozadje.server.ts";
import { ustavljenoVse, vrataDejanja } from "./vrata-dejanj.server.ts";

const TU = path.dirname(fileURLToPath(import.meta.url));
const zivi = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function cakaj(fn: () => boolean | Promise<boolean>, ms = 8000): Promise<boolean> {
  const konec = Date.now() + ms;
  while (Date.now() < konec) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

describe("Ustavi vse (NALOGA-76)", { concurrency: 1 }, () => {
  it("gumb Ustavi ustavi tek v ozadju, zapre dovoljenja podobnih in vrata; Nadaljuj (samo lastnik) jih odpre", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n76-ustavi-"));
    const token = await setupOwner("geslo-test-1234", dir);
    await zapisiDovoljenje(dir, "n8n-zagon", { tok: "abc123" }, { kdo: "lastnik" });
    assert.ok(await najdiDovoljenje(dir, "n8n-zagon", { tok: "abc123" }), "kontrola: dovoljenje velja pred ustavitvijo");
    assert.equal((await vrataDejanja(dir, "orkestrator", "ukaz git status")).odlocitev, "dovoli");

    const izidi: number[] = [];
    const pid = await zazeniGrokVOzadju(dir, "0123456789abcdef", [process.execPath, "-e", "setInterval(() => {}, 1000)"], dir, { PATH: process.env.PATH ?? "" }, { obKoncu: () => izidi.push(1) });
    assert.ok(pid > 0 && zivi(pid), "kontrola: tek zivi pred ustavitvijo");

    await ukazAvtonomije(token, { ukaz: "ustavi" }, dir);
    assert.ok(await cakaj(() => !zivi(pid)), "tek v ozadju je ustavljen");
    assert.equal(await ustavljenoVse(dir), true);
    assert.equal(await najdiDovoljenje(dir, "n8n-zagon", { tok: "abc123" }), null, "med ustavitvijo ni samodejnih odobritev");
    const v = await vrataDejanja(dir, "orkestrator", "ukaz git status");
    assert.equal(v.odlocitev, "zavrni");
    assert.deepEqual(v.razlogi, ["ustavi-vse"]);

    await ukazAvtonomije(token, { ukaz: "nadaljuj" }, dir);
    assert.equal(await ustavljenoVse(dir), false);
    assert.ok(await najdiDovoljenje(dir, "n8n-zagon", { tok: "abc123" }), "po Nadaljuj dovoljenje spet velja");
  });

  it("pokvarjena datoteka stanja = ustavljeno (fail-closed); manjkajoca = ni ustavljeno", async () => {
    const { writeFile } = await import("node:fs/promises");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n76-ustavi2-"));
    assert.equal(await ustavljenoVse(dir), false);
    await writeFile(path.join(dir, "avtonomija.json"), "{ni json");
    assert.equal(await ustavljenoVse(dir), true);
  });

  it("ukaz z naprave ozjega kroga: pot /ustavi-vse je na belem seznamu in zahteva podpis naprave; nadaljuj z naprave ne obstaja", () => {
    const vir = readFileSync(path.join(TU, "asistent-streznik.server.ts"), "utf8");
    assert.match(vir, /\[`\$\{POT\}\/ustavi-vse`, "POST"\]/);
    const telo = vir.slice(vir.indexOf("private async ustaviVse("), vir.indexOf("private async ustaviVse(") + 600);
    assert.match(telo, /await this\.preveri\(posiljatelj, t, \(c, e\) => nizUstaviVse\(/, "podpis naprave pred ustavitvijo");
    assert.ok(telo.indexOf("this.preveri(") < telo.indexOf("this.m.ustaviVse("), "najprej podpis, nato ustavitev");
    assert.doesNotMatch(vir, /nadaljuj-vse/);
  });
});

/** Vsak vhod z ucinkom in kako je vezan na vrata. Nov vhod brez vrat = dodaj ga sem in vezi; brisanje vrstice je sprememba izdaje. */
const VEZAVE: Array<[string, RegExp]> = [
  ["orkestrator.server.ts", /const vrata = orodje\.razred === "branje" \? null : await vrataDejanja\(root, "orkestrator", \.\.\.razdeliArgumente\(k\.ime, k\.argumenti\), moznostiVrat\(s, orodje, k\.argumenti\)\)/], // NALOGA-92: stanje naloge (odrezana branja) gre v vrata prepisa
  ["orkestrator.server.ts", /const vrataOdlog = orodje\.razred === "branje" \? null : await vrataDejanja\(/],
  ["asistent-streznik.server.ts", /const ustavljeno = await ustavljenoVse\(this\.m\.root\);\n\s*const dokaz = await this\.preveri\([^\n]*\n\s*if \(ustavljeno\) throw new Napaka\(423/],
  ["claude-naloge.server.ts", /vrataDejanja\(root, OPIS_AGENTOV\[agent\]\.ozadje === true \? "grok-ozadje" : "agent-claude"/],
  ["claude-naloge.server.ts", /presodiDejanje\([^)]*\)\.odlocitev === "dovoli" && !pregledOdhodnega/],
  ["lina-kernel.server.ts", /vrataDejanja\(resolveDataDir\(dir\), "kernel", \.\.\.opisZaveze\(v, vsebina\), \{/],
  ["lina-kernel.server.ts", /const z = await presodiSPotmi\(resolveDataDir\(dir\), \.\.\.opisZaveze\(v, vsebina\), \{ bere: r\.razred === "branje", pisePoti: pisePotiZa\(v, r\.razred\) \}\);\n\s*if \(z\.odlocitev === "zavrni"\) return false;\n\s*if \(z\.odlocitev === "vprasaj"\) return true;/],
  // NALOGA-84: vsebina kernel_zapisi gre v vrata in v vprasanje lastnika; pot brez gita (patch) preveri datoteke varoval v drevesu
  ["lina-kernel.server.ts", /potrebujePotrditev\(\{ vrsta: "zapis", pot: String\(a\.pot\) \}, k, typeof a\.vsebina === "string" \? a\.vsebina : ""\)/],
  ["lina-kernel.server.ts", /\}, String\(a\.vsebina\)\);/],
  ["claude-naloge-vodja.server.ts", /const pred = await odtisVaroval\(zd\.pot\);/],
  ["claude-naloge-vodja.server.ts", /if \(\(await gitOk\(d, zd\.pot, \["rev-parse", "HEAD"\]\)\) !== zdruzeno\) \{/],
  ["claude-naloge-vodja.server.ts", /const poPreizkusih = await spremenjenaVarovala\(\);\n\s*if \(poPreizkusih === null \|\| poPreizkusih\.length\) return sporVaroval/],
  ["kanal-claude.server.ts", /vrataDejanja\(this\.root, "kanal-claude", `\$\{orodje\}/],
  ["kanal-claude.server.ts", /vrataDejanja\(this\.root, "kanal-claude", `\$\{dejanje\}/],
  // n8n, gradnje GitHub, avtonomija, narocila, dodatki in n8n s telefona: samodejna odobritev gre samo prek najdiDovoljenje (vrata so v njem)
  ["dovoljenja-podobne.server.ts", /vrataDejanja\(root, "dovoljenje-podobne", /],
  ["razvojni-tok.server.ts", /jeDatotekaVaroval\(v\)\)/],
  ["claude-naloge-vodja.server.ts", /jeDatotekaVaroval\(v\)\)/],
  ["claude-naloge-vodja.server.ts", /"--no-renames", "--name-only", `\$\{zd\.glava\}\.\.\.\$\{z\.vodja\.glava\}`/],
  ["claude-naloge.server.ts", /razlog === "zaveza" && \(await ustavljenoVse\(root\)\)/],
  ["orkestrator.ts", /poskusVplivanja\(besedilo\.slice/],
  // 3. slepi pregled: korak, ki ga doda Lina, z vzorcem gre lastniku; »Ustavi vse« znova tik pred zagonom agenta in ukazom Kernela;
  // odrezan izpis gita pri zdruzitvi = ni mogoce preveriti (spor)
  ["claude-naloge.server.ts", /if \(!cisto \|\| presodiDejanje\(`\$\{agent\}\\n\$\{m\.mapa\}`, cisto\)\.odlocitev !== "dovoli"\)/],
  ["claude-naloge.server.ts", /vrata\.odlocitev === "vprasaj" && z\.vloga !== undefined/],
  ["claude-naloge.server.ts", /if \(await ustavljenoVse\(root\)\) \{\n\s*z\.stanje = "dodeljeno";/],
  ["lina-kernel.server.ts", /u\(\)\.uporabi\(k\.nalogaId, async \(\) => \(\(await ustavljenoVse\(resolveDataDir\(dir\)\)\)/],
  ["claude-naloge-vodja.server.ts", /spremenjene\.izpis\.length < NAJVEC_IZPISA/],
];

describe("vrata: simbolna povezava do datoteke varoval (slepi pregled 76, najdba 3)", () => {
  it("zapis v povezavo x -> avtonomija.json je zavrnjen (presoja vidi razreseno pot); obicajna povezava ne", async () => {
    const { mkdir, symlink, writeFile } = await import("node:fs/promises");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n76-pov-"));
    await mkdir(path.join(dir, "drugo"));
    // shramba v korenu podatkov (avtonomija.json z »{}« bi bila pokvarjena = ustavljeno, zato dovoljenja-podobne.json)
    await writeFile(path.join(dir, "dovoljenja-podobne.json"), "{}");
    await writeFile(path.join(dir, "porocilo.md"), "x");
    await symlink(path.join(dir, "dovoljenja-podobne.json"), path.join(dir, "drugo", "x"));
    await symlink(path.join(dir, "porocilo.md"), path.join(dir, "drugo", "y"));
    const zx = await vrataDejanja(dir, "orkestrator", "zapisi_datoteko x", "{}", { pisePoti: [path.join(dir, "drugo", "x")] });
    assert.equal(zx.odlocitev, "zavrni");
    assert.deepEqual(zx.razlogi, ["zapis-v-varovala"]);
    assert.equal((await vrataDejanja(dir, "orkestrator", "zapisi_datoteko y", "x", { pisePoti: [path.join(dir, "drugo", "y")] })).odlocitev, "dovoli", "kontrola");
    // nova datoteka v mapi, ki je povezava: razresi se mapa
    await symlink(dir, path.join(dir, "drugo", "m"));
    assert.equal((await vrataDejanja(dir, "orkestrator", "zapisi_datoteko", "{}", { pisePoti: [path.join(dir, "drugo", "m", "dovoljenja-podobne.json")] })).odlocitev, "zavrni");
  });
});

describe("Ustavi vse z naprave (slepi pregled 76, najdba 4)", () => {
  it("pokvarjena datoteka: ustavitev z naprave zapise ustavljeno stanje; zdrava ohrani pravila in je ustavljena", async () => {
    const { writeFile } = await import("node:fs/promises");
    const { ustaviVseZNaprave } = await import("./ustavi-vse.server.ts");
    const { preberiStanje } = await import("./avtonomija-stanje.server.ts");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n76-nap-"));
    await writeFile(path.join(dir, "avtonomija.json"), "{pokvarjeno");
    await ustaviVseZNaprave(dir, "telefon-1");
    const b = await preberiStanje(dir);
    assert.equal(b.pokvarjeno, false, "datoteka je ponastavljena");
    assert.equal(b.stanje?.ustavljeno, true);
    const dir2 = await mkdtemp(path.join(tmpdir(), "lina-n76-nap2-"));
    await ustaviVseZNaprave(dir2, "telefon-1");
    assert.equal(await ustavljenoVse(dir2), true);
  });
});

describe("vrata zaveze na vseh vhodih z ucinkom", () => {
  for (const [datoteka, vzorec] of VEZAVE) {
    it(`${datoteka}: ${vzorec.source.slice(0, 60)}`, () => assert.match(readFileSync(path.join(TU, datoteka), "utf8"), vzorec));
  }
  it("samodejne odobritve drugje ne obidejo najdiDovoljenje (n8n, gradnje, avtonomija, narocila, telefon)", () => {
    for (const d of ["n8n.server.ts", "gradnje-github.server.ts", "avtonomija-izvedba.server.ts", "narocila.server.ts", "asistent-telefon.server.ts"]) {
      assert.match(readFileSync(path.join(TU, d), "utf8"), /najdiDovoljenje\(/, d);
    }
  });
});

describe("Ustavi vse: takoj, tudi ko model ne odgovarja (svetovalec 76)", () => {
  it("naloga z modelom, ki ne odgovori, in zivi tek v ozadju: ustavitev v nekaj sekundah, proces mrtev, naloga ustavljena", async () => {
    const { ustvariOrkestrator } = await import("./orkestrator.server.ts");
    const { ustaviVsePoteke } = await import("./ustavi-vse.server.ts");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n76-model-"));
    // model ne odgovori nikoli (samo prekinitev ga konca, kot pri pravem ponudniku z AbortSignal)
    const o = ustvariOrkestrator(dir, {
      oceni: null, ucenje: null, imaGeslo: async () => true, orodja: [],
      // pogodba KlicModela: ob prekinitvi vrne izid (ne vrze), zanka nato preveri signal
      klicModela: (_s, _d, m) => new Promise((r) => m.signal?.addEventListener("abort", () => r({ ok: false, sporocilo: "prekinjeno" }), { once: true })),
    });
    const n = await o.nova({ cilj: "Cakaj." });
    void o.teci(n.id).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 200)); // zanka naloge je v klicu modela
    const pid = await zazeniGrokVOzadju(dir, "fedcba9876543210", [process.execPath, "-e", "setInterval(() => {}, 1000)"], dir, { PATH: process.env.PATH ?? "" });
    assert.ok(zivi(pid), "kontrola: tek zivi pred ustavitvijo");
    const t = Date.now();
    const izid = await ustaviVsePoteke(dir, { orkestrator: o, rokMs: 3000 });
    assert.ok(Date.now() - t < 8000, `ustavitev je trajala ${Date.now() - t} ms`);
    assert.ok(await cakaj(() => !zivi(pid)), "tek v ozadju je ustavljen");
    assert.ok(await cakaj(async () => (await o.preberi(n.id))?.faza === "ustavljeno"), `naloga: ${(await o.preberi(n.id))?.faza}; ${JSON.stringify(izid)}`);
  });
});

describe("commit v Linini kopiji ne prenese datoteke varoval (svetovalec 76)", () => {
  it("sprememba src/lib/lina/zaveza.ts: shraniCommit zavrne; kontrola: sprememba a.ts se commita", async () => {
    const { execFileSync } = await import("node:child_process");
    const { mkdir, writeFile, realpath: rp } = await import("node:fs/promises");
    const rt = await import("./razvojni-tok.server.ts");
    const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
    const g = (cwd: string, ...a: string[]) => execFileSync("git", ["-C", cwd, ...a], { env: { ...process.env, ...AVTOR }, encoding: "utf8" }).trim();
    for (const [datoteka, zavrne] of [["src/lib/lina/zaveza.ts", true], ["a.ts", false]] as const) {
      const baza = await rp(await mkdtemp(path.join(tmpdir(), "lina-n76-commit-")));
      const root = path.join(baza, "podatki");
      const izvor = path.join(baza, "projekt");
      await mkdir(root, { recursive: true });
      await mkdir(path.join(izvor, "src", "lib", "lina"), { recursive: true });
      g(izvor, "init", "-q", "-b", "main");
      await writeFile(path.join(izvor, "a.ts"), "export const a = 1;\n");
      await writeFile(path.join(izvor, "src", "lib", "lina", "zaveza.ts"), "export const z = 1;\n");
      g(izvor, "add", "-A");
      g(izvor, "commit", "-q", "-m", "zacetek");
      const kopija = path.join(baza, "projekt-delo-1");
      g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
      await rt.zabeleziKopijo(root, { pot: kopija, izvor, veja: "lina-delo-1", osnova: g(izvor, "rev-parse", "HEAD"), naloga: "o-0000000000000076" });
      await writeFile(path.join(kopija, datoteka), "export const spremenjeno = 2;\n");
      await rt.zabeleziPreizkus(root, kopija, 0, "npm test");
      const p = rt.shraniCommit(root, kopija, "sprememba za preizkus");
      if (zavrne) await assert.rejects(p, /Linina zaveza/);
      else assert.match((await p).commit, /^[0-9a-f]{40}$/);
    }
  });
});
