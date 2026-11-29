/**
 * Naloga 37 A: cista logika povezave GitHub (razclemba, veja s posevnico, izbira datotek, meje). Isti primeri so v
 * openline/.../skupni-vektorji/github-koda.json za telefon (GithubKoda.kt). Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { izberiDatoteke, NAJVEC_DATOTEK, najdiPovezaveGithub, razberiPovezavoGithub, rawPot, vejaInPot } from "./github-koda.ts";

const VEKTORJI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "openline", "android", "skupni-vektorji", "github-koda.json");

describe("naloga 37 A: razclemba povezave", () => {
  it("repozitorij, tree, blob, .git, locila na koncu", () => {
    assert.deepEqual(razberiPovezavoGithub("https://github.com/safeerOS/Lina"), { lastnik: "safeerOS", repo: "Lina", vrsta: "repo", deli: [] });
    assert.deepEqual(razberiPovezavoGithub("https://github.com/o/r.git"), { lastnik: "o", repo: "r", vrsta: "repo", deli: [] });
    assert.deepEqual(razberiPovezavoGithub("https://github.com/o/r/tree/lina-android-0214-delo"), { lastnik: "o", repo: "r", vrsta: "tree", deli: ["lina-android-0214-delo"] });
    assert.deepEqual(razberiPovezavoGithub("https://github.com/o/r/blob/main/src/a%20b.ts"), { lastnik: "o", repo: "r", vrsta: "blob", deli: ["main", "src", "a b.ts"] });
    assert.deepEqual(najdiPovezaveGithub("Poglej https://github.com/o/r/tree/main/src.").map((p) => p.deli), [["main", "src"]]);
  });

  it("zavrne druge streznike, uporabnika, vrata, rezervirane poti, issues in ..", () => {
    for (const u of ["https://gitlab.com/o/r", "https://github.com/o", "https://x@github.com/o/r", "https://github.com:8443/o/r", "https://github.com/login/oauth", "https://github.com/o/r/issues/5", "https://github.com/o/r/tree/main/%2e%2e/x", "https://github.com.zlo.si/o/r", "ftp://github.com/o/r"]) {
      assert.equal(razberiPovezavoGithub(u), null, u);
    }
  });

  it("veja s posevnico: najdaljsa predpona, sicer prvi del", () => {
    assert.deepEqual(vejaInPot(["funkcija", "nova", "src", "a.ts"], ["main", "funkcija/nova"]), { veja: "funkcija/nova", pot: "src/a.ts" });
    assert.deepEqual(vejaInPot(["v1.2", "src"], ["main"]), { veja: "v1.2", pot: "src" });
  });

  it("izbira: README in nastavitve prvi, brez skrivnosti, binarnih, zaklenjenih, odvisnosti; meja stevila", () => {
    const drevo = [
      { path: "src/z.ts", type: "blob", size: 100, sha: "1" },
      { path: "README.md", type: "blob", size: 100, sha: "2" },
      { path: "package.json", type: "blob", size: 100, sha: "3" },
      { path: "package-lock.json", type: "blob", size: 100, sha: "4" },
      { path: "keystore.jks", type: "blob", size: 100, sha: "5" },
      { path: "app/local.properties", type: "blob", size: 10, sha: "6" },
      { path: "dist/x.js", type: "blob", size: 10, sha: "7" },
      { path: "logo.png", type: "blob", size: 10, sha: "8" },
      { path: "velika.ts", type: "blob", size: 900_000, sha: "9" },
      ...Array.from({ length: 80 }, (_, i) => ({ path: `src/m${i}.ts`, type: "blob", size: 50, sha: `m${i}` })),
    ];
    const { izbrane, vseh } = izberiDatoteke(drevo, "");
    assert.equal(vseh, drevo.length);
    assert.equal(izbrane[0]!.pot, "README.md");
    assert.equal(izbrane[1]!.pot, "package.json");
    assert.equal(izbrane.length, NAJVEC_DATOTEK);
    for (const p of ["package-lock.json", "keystore.jks", "app/local.properties", "dist/x.js", "logo.png", "velika.ts"]) assert.ok(!izbrane.some((d) => d.pot === p), p);
    // blob: natanko ena datoteka
    assert.deepEqual(izberiDatoteke(drevo, "src/z.ts").izbrane.map((d) => d.pot), ["src/z.ts"]);
  });

  it("raw pot kodira vsak del posebej", () => {
    assert.equal(rawPot("o", "r", "s", "a b/c#d.ts"), "https://raw.githubusercontent.com/o/r/s/a%20b/c%23d.ts");
  });

  it("skupni vektorji (isti kot na telefonu)", () => {
    const v = JSON.parse(readFileSync(VEKTORJI, "utf8")) as { povezave: Array<{ url: string; izid: unknown }>; veje: Array<{ deli: string[]; veje: string[]; izid: unknown }> };
    for (const p of v.povezave) assert.deepEqual(razberiPovezavoGithub(p.url), p.izid, p.url);
    for (const p of v.veje) assert.deepEqual(vejaInPot(p.deli, p.veje), p.izid);
  });
});
