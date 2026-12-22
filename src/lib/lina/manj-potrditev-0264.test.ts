/** Lina 0.2.64: »naredi programček« ob lastnikovih mapah dobi svežo mapo pod ~/Lina-naloge (brez listine); preizkusi Node brez package.json se najdejo. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { mejeOrodijOrkestratorja, ukazClaudeNalog } from "./claude-naloge.server.ts";
import { pripraviHitriZagon } from "./hiter-zagon-orkestratorja.server.ts";
import { zaznajPregledProjekta } from "./pregled-projekta.server.ts";

async function vMapi(fn: (o: { dir: string; dom: string; naloge: string; zeton: string }) => Promise<void>, mape: string[] = ["Dokumenti"]) {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-mp-")));
  const [dir, dom] = [path.join(koren, "d"), path.join(koren, "h")];
  const prej = { HOME: process.env.HOME, LINA_DATA: process.env.LINA_DATA };
  try {
    for (const m of [dir, dom, ...mape.map((x) => path.join(dom, x))]) await mkdir(m, { recursive: true });
    process.env.HOME = dom;
    process.env.LINA_DATA = dir;
    const zeton = await setupOwner("geslo-preizkusa-1234", dir);
    if (mape.length) {
      await ukazClaudeNalog(zeton, { ukaz: "mape", mape: mape.map((x) => path.join(dom, x)) }, dir);
      await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [] }, dir);
      assert.equal((await mejeOrodijOrkestratorja(dir, { dom })).dovoljene.length, mape.length, "dovoljene mape niso veljavne");
    }
    await fn({ dir, dom, naloge: path.join(dom, "Lina-naloge"), zeton });
  } finally {
    for (const [k, v] of Object.entries(prej)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

describe("nov program dobi svežo mapo pod ~/Lina-naloge", () => {
  for (const cilj of [
    "naredi programcek gorivo.js. pozenem ga node gorivo.js 42 600 (litri pa kilometri) in mi izpise porabo na 100 km. zraven daj se preizkus",
    "Naredi mi programček za porabo goriva",
    "ustvari aplikacijo za seznam opravil",
    "Lina, prosim napiši skripto, ki prešteje besede",
    "naredi preprosto spletno stran za mizarstvo",
    "izdelaj igrico kača",
    "make me a small app that tracks water",
    "write a script that renames photos",
    "naredi python skripto za prenos vremena",
    "lahko narediš programček za pretvorbo valut",
    "naredi html stran z uro",
  ])
    it(cilj.slice(0, 60), () => vMapi(async ({ dir, dom, naloge }) => {
      const z = await pripraviHitriZagon(dir, cilj, dom);
      assert.equal(z.samodejnoUstvarjena, true, z.delovnaMapa ?? "brez mape");
      assert.equal(path.dirname(z.delovnaMapa!), naloge);
      assert.deepEqual(await readdir(z.delovnaMapa!), []);
    }));

  for (const cilj of [
    "naredi programček v mapi Dokumenti",
    "naredi program v Dokumente",
    "popravi program gorivo.js",
    "preglej aplikacijo in povej, kaj manjka",
    "napiši eno stran o zgodovini Ljubljane",
    "zapiši program sestanka v dokument",
    "naredi seznam programov, ki jih imam",
    "pripravi program dela za naslednji teden",
    "naredi skripto na namizje",
    "write a script for my repo in the project folder",
    "naredi program poti za izlet v Bled",
    "pripravi program vadbe za 4 tedne",
    "popravi mi program za ure",
    "pripravi program sestanka za ponedeljek",
    "naredi programček v ~/Koda",
  ])
    it(`ostane po starem: ${cilj}`, () => vMapi(async ({ dir, dom, naloge }) => {
      const z = await pripraviHitriZagon(dir, cilj, dom);
      assert.equal(existsSync(naloge), false, z.delovnaMapa ?? "");
    }));

  it("prepovedana mapa ali povezava Lina-naloge: ostane lastnikova mapa", async () => {
    for (const kako of ["prepovedana", "prepovedana, je še ni", "povezava"])
      await vMapi(async ({ dir, dom, naloge, zeton }) => {
        if (kako === "povezava") await symlink(path.join(dom, "Dokumenti"), naloge);
        else { if (kako === "prepovedana") await mkdir(naloge); await ukazClaudeNalog(zeton, { ukaz: "prepovedane", mape: [naloge] }, dir); }
        const z = await pripraviHitriZagon(dir, "naredi programček za porabo goriva", dom);
        assert.equal(z.delovnaMapa?.startsWith(naloge + path.sep), false, `${kako}: ${z.delovnaMapa}`);
        assert.ok(z.delovnaMapa?.startsWith(path.join(dom, "Dokumenti")), `${kako}: ${z.delovnaMapa}`);
        assert.equal((await readdir(dom)).includes("Lina-naloge"), kako !== "prepovedana, je še ni", kako);
      });
  });

  it("lastnikova mapa, imenovana brez besede mapa in v drugem sklonu, ostane kraj dela", () => vMapi(async ({ dir, dom, naloge }) => {
    for (const cilj of ["naredi skripto za Račune", "ustvari aplikacijo v Racunih"]) {
      const z = await pripraviHitriZagon(dir, cilj, dom);
      assert.ok(z.delovnaMapa?.startsWith(path.join(dom, "Racuni")), `${cilj}: ${z.delovnaMapa}`);
      assert.equal(existsSync(naloge), false, cilj);
    }
  }, ["Racuni"]));

  it("izrecna pot ostane lastnikova", () => vMapi(async ({ dir, dom, naloge }) => {
    const z = await pripraviHitriZagon(dir, `naredi programček v ${path.join(dom, "Dokumenti")}`, dom);
    assert.equal(z.samodejnoUstvarjena, false);
    assert.equal(existsSync(naloge), false);
  }));
});

describe("pregled projekta: preizkusi Node brez package.json", () => {
  const ukazi = async (datoteke: Record<string, string>) => {
    const m = await mkdtemp(path.join(tmpdir(), "lina-mp-pregled-"));
    try {
      for (const [ime, v] of Object.entries(datoteke)) { await mkdir(path.dirname(path.join(m, ime)), { recursive: true }); await writeFile(path.join(m, ime), v); }
      return (await zaznajPregledProjekta(m)).ukaziZaPreverbo;
    } finally {
      await rm(m, { recursive: true, force: true });
    }
  };
  it("gorivo.test.js ali test/a.mjs: node --test", async () => {
    assert.deepEqual(await ukazi({ "gorivo.test.js": "", "gorivo.js": "" }), ["node --test"]);
    assert.deepEqual(await ukazi({ "test/a.mjs": "" }), ["node --test"]);
  });
  it("mapa test za povezavo se ne bere; vitest ostane vitest", async () => {
    const [m, d] = [await mkdtemp(path.join(tmpdir(), "lina-mp-a-")), await mkdtemp(path.join(tmpdir(), "lina-mp-b-"))];
    try {
      await writeFile(path.join(d, "a.js"), "");
      await symlink(d, path.join(m, "test"));
      assert.deepEqual((await zaznajPregledProjekta(m)).ukaziZaPreverbo, []);
    } finally {
      for (const x of [m, d]) await rm(x, { recursive: true, force: true });
    }
    assert.deepEqual(await ukazi({ "package.json": '{"devDependencies":{"vitest":"1"}}', "a.test.js": "" }), []);
  });
  it("package.json s skripto test ima prednost, mapa brez preizkusov ne dobi ukaza", async () => {
    assert.deepEqual(await ukazi({ "package.json": '{"scripts":{"test":"node --test"}}', "a.test.js": "" }), ["npm test"]);
    assert.deepEqual(await ukazi({ "package.json": "{}", "a.test.js": "" }), ["node --test"]);
    assert.deepEqual(await ukazi({ "a.js": "", "latest.js": "" }), []);
  });
});
