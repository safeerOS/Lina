/**
 * Windows job »preizkusi« je padal: node --test je potekel po 30 minutah brez sledu,
 * kateri test obvisi, vitest pa je neodvisno vrnil 1 (0.2.38, tek 48458453561).
 * Popravek: (a) izpis teče skozi tee, da je zadnji opravljeni test viden v dnevniku;
 * (b) node --test dobi privzeti rok 120 s na preizkus, da viseč preizkus pade in se
 * imenuje, namesto da obesi cel nabor. Izrecni rok posameznega preizkusa ({ timeout })
 * ima prednost pred privzetim — to vedenje ta preizkus tudi dokaže.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const KOREN = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("windows-preizkusi: rok in viden izpis", () => {
  it("test.mjs: node --test ima privzeti rok 120 s na preizkus", () => {
    const vir = readFileSync(path.join(KOREN, "scripts", "test.mjs"), "utf8");
    assert.match(vir, /--test-timeout=120000/, "test.mjs nima --test-timeout=120000");
    assert.match(vir, /versions\.node\.split\("\."\)\[0\]\) >= 24 \? \["--test-timeout=120000"\]/, "rok samo na Node 24+ (Node 22 ga uporabi za celo datoteko)");
  });

  it("windows.yml: korak Preizkusi pelje izpis skozi tee in ohrani izhodno kodo", () => {
    const vir = readFileSync(path.join(KOREN, ".github", "workflows", "windows.yml"), "utf8");
    assert.match(vir, /npm test 2>&1 \| tee preizkusi\.log/, "korak ne uporablja tee preizkusi.log");
    assert.match(vir, /KODA=\$\{PIPESTATUS\[0\]\}/, "izhodna koda ni iz PIPESTATUS[0]");
    assert.doesNotMatch(vir, /npm test > preizkusi\.log 2>&1/, "stara preusmeritev brez tee je še vedno tu");
  });

  /** Pravi scripts/test.mjs nad laznim src; vrne kodo izhoda, zacasno mapo, ki jo je videl preizkus, in ostanke za tekom. */
  function tek(telo: string) {
    const koren = mkdtempSync(path.join(tmpdir(), "tm-"));
    const zac = path.join(koren, "z");
    for (const m of ["scripts", "src", "z"]) mkdirSync(path.join(koren, m));
    copyFileSync(path.join(KOREN, "scripts", "test.mjs"), path.join(koren, "scripts", "test.mjs"));
    writeFileSync(
      path.join(koren, "src", "a.test.ts"),
      `import test from "node:test";\nimport fs from "node:fs";\nimport os from "node:os";\nimport path from "node:path";\n` +
        `test("a", () => {\n  const m = fs.mkdtempSync(path.join(os.tmpdir(), "ostanek-"));\n  fs.writeFileSync(path.join(m, "x"), "x");\n` +
        `  fs.writeFileSync(${JSON.stringify(path.join(koren, "videna"))}, os.tmpdir());\n${telo}\n});\n`,
    );
    const r = spawnSync(process.execPath, [path.join(koren, "scripts", "test.mjs")], { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined, TMPDIR: zac, TMP: zac, TEMP: zac } });
    return { koren, zac, koda: r.status, izpis: r.stdout + r.stderr, videna: readFileSync(path.join(koren, "videna"), "utf8"), ostanki: readdirSync(zac) };
  }

  it("test.mjs: preizkusi dobijo eno zacasno mapo s kratkim imenom, ki je po teku izbrisana; koda izhoda ostane", () => {
    for (const [telo, koda] of [["", 0], ['  throw new Error("padec");', 1]] as const) {
      const t = tek(telo);
      try {
        assert.equal(t.koda, koda, t.izpis);
        assert.equal(path.dirname(t.videna), t.zac);
        assert.match(path.basename(t.videna), /^lt-.{6}$/);
        assert.deepEqual(t.ostanki, []);
      } finally {
        rmSync(t.koren, { recursive: true, force: true });
      }
    }
  });

  it("test.mjs: kljuci iz okolja racunalnika ne pridejo do preizkusov (sicer klicejo pravega ponudnika)", () => {
    const prej = { ...process.env };
    const kljuci = ["OPENROUTER_API_KEY", "GEMINI_API_KEY", "TWILIO_AUTH_TOKEN", "API_KEY", "OPENAI_KEY", "AWS_SECRET_ACCESS_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "DATABASE_URL", "HTTPS_PROXY", "NODE_AUTH_TOKEN",
      "SSH_AUTH_SOCK", "NEZNANO_IME", "OS_PASSWORD", "DB_USER", "LINA_KERNEL_TOKEN", "LINA_KONCAJ_ZETON", "LINA_MCP_KLJUC", "LINA_LH_SKRIVNOST", "LINA_PODPIS_GESLO", "LINA_DATA", "lina_openai_key"];
    Object.assign(process.env, Object.fromEntries(kljuci.map((k) => [k, "x"])));
    // kar nastavi CI (racunalnik.yml, windows.yml) in kar preizkusi res berejo od zunaj
    const potrebne = { LINA_OSTANE: "da", LINA_KONTROLA_TISKA_PYTHON: "da", LINA_ZASLON_ZIVO: "da", N62_VEKTOR: "da", CI: "true", NITRO_PRESET: "node-server", NODE_OPTIONS: "--max-old-space-size=3072", JAVA_HOME: "da", DISPLAY: ":9", XDG_RUNTIME_DIR: "da", ProgramFiles: "da", SystemRoot: process.env.SystemRoot ?? "da" };
    Object.assign(process.env, potrebne);
    let t: ReturnType<typeof tek> | undefined;
    try {
      t = tek(`  const o = process.env;\n  const manjka = Object.entries(${JSON.stringify(potrebne)}).filter(([k, v]) => o[k] !== v).map(([k]) => k).concat(o.PATH ? [] : ["PATH"]);\n` +
        `  const odvec = ${JSON.stringify(kljuci)}.filter((k) => k in o);\n  if (manjka.length || odvec.length) throw new Error("manjka: " + manjka + "; odvec: " + odvec);`);
      assert.equal(t.koda, 0, t.izpis);
    } finally {
      process.env = prej;
      if (t) rmSync(t.koren, { recursive: true, force: true });
    }
  });

  const brezPravic = process.platform === "win32" || process.getuid?.() === 0;
  it("test.mjs: neuspelo brisanje zacasne mape ne spremeni kode izhoda", { skip: brezPravic ? "dovoljenja POSIX (ne Windows, ne root)" : false }, () => {
    const t = tek("  fs.chmodSync(m, 0o500);");
    try {
      assert.equal(t.koda, 0, t.izpis);
      assert.match(t.izpis, /zacasna mapa ni izbrisana/);
    } finally {
      for (const o of readdirSync(t.videna)) chmodSync(path.join(t.videna, o), 0o700);
      rmSync(t.koren, { recursive: true, force: true });
    }
  });

  // Node 22 uporabi --test-timeout za celo datoteko, zato test.mjs tam roka ne doda (glej zgoraj); vedenje velja od Node 24
  const NODE24 = Number(process.versions.node.split(".")[0]) >= 24;
  it("izrecni rok preizkusa ima prednost pred privzetim --test-timeout", { skip: NODE24 ? false : "Node < 24: rok velja za celo datoteko; test.mjs ga tam ne doda" }, () => {
    const mapa = mkdtempSync(path.join(tmpdir(), "lina-rok-"));
    const datoteka = path.join(mapa, "a.test.ts");
    writeFileSync(
      datoteka,
      `import test from "node:test";\n` +
        `test("z izrecnim rokom 5 s, spi 2 s", { timeout: 5000 }, async () => {\n` +
        `  await new Promise((r) => setTimeout(r, 2000));\n` +
        `});\n` +
        `test("brez izrecnega roka, spi 2 s", async () => {\n` +
        `  await new Promise((r) => setTimeout(r, 2000));\n` +
        `});\n`,
    );
    // Privzeti rok 1 s: prvi preizkus gre skozi (izrecnih 5 s), drugi pade — to dokazuje,
    // da --test-timeout=120000 ne zlomi preizkusov z izrecnim rokom 240 s / 300 s.
    // Node ne dovoli node --test znotraj datoteke preizkusov (rekurzivni tek): podrejeni
    // proces dobi okolje brez NODE_TEST_CONTEXT, sicer se sploh ne zažene.
    const okolje = { ...process.env, NODE_TEST_CONTEXT: undefined };
    const samoPrvi = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--test", "--test-timeout=1000", "--test-name-pattern=izrecnim", datoteka],
      { encoding: "utf8", env: okolje },
    );
    assert.equal(samoPrvi.status, 0, `preizkus z izrecnim rokom je padel: ${samoPrvi.stdout}${samoPrvi.stderr}`);
    const oba = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--test", "--test-timeout=1000", datoteka],
      { encoding: "utf8", env: okolje },
    );
    assert.notEqual(oba.status, 0, "preizkus brez izrecnega roka bi moral pasti po privzetem roku");
  });
});
