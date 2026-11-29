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
  ["orkestrator.server.ts", /const vrata = orodje\.razred === "branje" \? null : await vrataDejanja\(root, "orkestrator", \.\.\.razdeliArgumente\(k\.ime, k\.argumenti\), moznostiVrat\(orodje, k\.argumenti\)\)/],
  ["orkestrator.server.ts", /const vrataOdlog = orodje\.razred === "branje" \? null : await vrataDejanja\(/],
  ["asistent-streznik.server.ts", /const ustavljeno = await ustavljenoVse\(this\.m\.root\);\n\s*const dokaz = await this\.preveri\([^\n]*\n\s*if \(ustavljeno\) throw new Napaka\(423/],
  ["claude-naloge.server.ts", /vrataDejanja\(root, OPIS_AGENTOV\[agent\]\.ozadje === true \? "grok-ozadje" : "agent-claude"/],
  ["claude-naloge.server.ts", /presodiDejanje\([^)]*\)\.odlocitev === "dovoli" && !pregledOdhodnega/],
  ["lina-kernel.server.ts", /vrataDejanja\(resolveDataDir\(dir\), "kernel", \.\.\.opisZaveze\(v\), \{/],
  ["lina-kernel.server.ts", /presodiDejanje\(\.\.\.opisZaveze\(v\), \{ bere: r\.razred === "branje" \}\)\.odlocitev !== "dovoli"\) return true/],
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
  ["claude-naloge.server.ts", /vrata\.odlocitev === "vprasaj" && z\.izvor === "lina" && !z\.potrjeno/],
  ["claude-naloge.server.ts", /if \(await ustavljenoVse\(root\)\) \{\n\s*z\.stanje = "dodeljeno";/],
  ["lina-kernel.server.ts", /u\(\)\.uporabi\(k\.nalogaId, async \(\) => \(\(await ustavljenoVse\(resolveDataDir\(dir\)\)\)/],
  ["claude-naloge-vodja.server.ts", /spremenjene\.izpis\.length < NAJVEC_IZPISA/],
];

describe("vrata: simbolna povezava do datoteke varoval (slepi pregled 76, najdba 3)", () => {
  it("zapis v povezavo x -> avtonomija.json je zavrnjen (presoja vidi razreseno pot); obicajna povezava ne", async () => {
    const { mkdir, symlink, writeFile } = await import("node:fs/promises");
    const dir = await mkdtemp(path.join(tmpdir(), "lina-n76-pov-"));
    await mkdir(path.join(dir, "podatki"));
    await writeFile(path.join(dir, "podatki", "avtonomija.json"), "{}");
    await writeFile(path.join(dir, "podatki", "porocilo.md"), "x");
    await symlink(path.join(dir, "podatki", "avtonomija.json"), path.join(dir, "x"));
    await symlink(path.join(dir, "podatki", "porocilo.md"), path.join(dir, "y"));
    const zx = await vrataDejanja(dir, "orkestrator", "zapisi_datoteko x", "{}", { pisePoti: [path.join(dir, "x")] });
    assert.equal(zx.odlocitev, "zavrni");
    assert.deepEqual(zx.razlogi, ["zapis-v-varovala"]);
    assert.equal((await vrataDejanja(dir, "orkestrator", "zapisi_datoteko y", "x", { pisePoti: [path.join(dir, "y")] })).odlocitev, "dovoli", "kontrola");
    // nova datoteka v mapi, ki je povezava: razresi se mapa
    await symlink(path.join(dir, "podatki"), path.join(dir, "m"));
    assert.equal((await vrataDejanja(dir, "orkestrator", "zapisi_datoteko", "{}", { pisePoti: [path.join(dir, "m", "avtonomija.json")] })).odlocitev, "zavrni");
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
