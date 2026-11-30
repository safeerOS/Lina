/**
 * NALOGA-107: utrjeni git Line in konci vrstic. Git for Windows ima sistemski core.autocrlf=true; Linin git (GIT_CONFIG_NOSYSTEM,
 * GLOBAL = prazna naprava) ga ni videl, zato drevo stanjeKopije na lastnikovem CRLF checkoutu ni bilo enako HEAD^{tree} (dokaz na
 * pravem Windows: dnevniki/n107/git-crlf-107.izid.txt). Lastnikova nastavitev je simulirana z GIT_CONFIG_SYSTEM/GIT_CONFIG_GLOBAL samo
 * za branje Line (ovoj zaganjalnika), zato preizkus tece enako na Linuxu in na Windows (pravi sistemski autocrlf ne sodeluje).
 * Varovanje: iz lastnikove nastavitve prideta samo core.autocrlf in core.eol (zaprt nabor vrednosti); core.fsmonitor, core.hooksPath,
 * filter.*, include.* ostanejo nedosegljivi - pozitivna kontrola pokaze, da bi navaden git z isto nastavitvijo napad izvedel.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import * as rt from "./razvojni-tok.server.ts";
import { konciVrsticLastnika } from "./git-varno.ts";
import { praznaNaprava } from "./platforma.server.ts";

const AVTOR = ["-c", "user.name=P", "-c", "user.email=p@example.invalid", "-c", "commit.gpgsign=false"];
// priprava repozitorija kot Linin git (brez sistemske in globalne nastavitve): checkout z LF na obeh sistemih
const g = (cwd: string, ...a: string[]) =>
  execFileSync("git", [...AVTOR, ...a], { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: praznaNaprava() } }).trim();

/** Okolje lastnikovega navadnega gita z dano sistemsko in globalno nastavitvijo. */
function okoljeLastnika(sistemska: string, globalna: string): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_SYSTEM: sistemska, GIT_CONFIG_GLOBAL: globalna };
  delete e.GIT_CONFIG_NOSYSTEM;
  return e;
}

type Klic = { args: string[]; env: NodeJS.ProcessEnv };
/** Zaganjalnik Line, ki branju lastnikove nastavitve poda simulirano sistemsko/globalno datoteko in zapise vse klice gita. */
function zaganjalnik(sistemska: string, globalna: string) {
  const klici: Klic[] = [];
  const z: rt.Zazeni = (program, args, m) => {
    const branje = args[0] === "config" && (args.includes("--system") || args.includes("--global"));
    const env = branje ? { ...m.env, GIT_CONFIG_SYSTEM: sistemska, GIT_CONFIG_GLOBAL: globalna } : m.env ?? {};
    if (program === "git") klici.push({ args: [...args], env });
    return rt.privzetoZazeni(program, args, { ...m, env });
  };
  return { z, klici };
}

/** Lastnikov checkout: blobi z LF, delovna kopija s CRLF (kot jo napise Git for Windows z autocrlf=true). */
async function pripravi(predpona: string, nastavitevLastnika: string, sistemska = "") {
  const baza = await realpath(mkdtempSync(path.join(tmpdir(), predpona)));
  const izvor = path.join(baza, "projekt");
  mkdirSync(izvor);
  g(izvor, "init", "-q", "-b", "main");
  writeFileSync(path.join(izvor, ".gitignore"), "node_modules/\n");
  writeFileSync(path.join(izvor, "a.ts"), "export const a = 1;\nexport const b = 2;\n");
  g(izvor, "add", "-A");
  g(izvor, "commit", "-q", "-m", "zacetek");
  const kopija = path.join(baza, "projekt-delo-1");
  g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
  const glob = path.join(baza, "lastnik.gitconfig");
  const sis = path.join(baza, "sistem.gitconfig");
  writeFileSync(glob, nastavitevLastnika);
  writeFileSync(sis, sistemska);
  return { baza, izvor, kopija, glob, sis };
}

const crlf = (kopija: string) => {
  writeFileSync(path.join(kopija, "a.ts"), "export const a = 1;\r\nexport const b = 2;\r\n");
  writeFileSync(path.join(kopija, ".gitignore"), "node_modules/\r\n");
};

/** Drevo, kot ga izracuna lastnikov navaden git (zacasni indeks, ista nastavitev). */
function drevoLastnika(kopija: string, env: NodeJS.ProcessEnv): string {
  const indeks = path.join(mkdtempSync(path.join(tmpdir(), "lina-n107-idx-")), "index");
  const e = { ...env, GIT_INDEX_FILE: indeks };
  execFileSync("git", ["-C", kopija, "read-tree", "HEAD"], { env: e });
  execFileSync("git", ["-C", kopija, "add", "-A", "--", "."], { env: e, stdio: ["ignore", "ignore", "ignore"] });
  return execFileSync("git", ["-C", kopija, "write-tree"], { env: e, encoding: "utf8" }).trim();
}

describe("NALOGA-107: konci vrstic iz lastnikove nastavitve", () => {
  it("lastnikov CRLF checkout in autocrlf=true: drevo stanjeKopije == HEAD^{tree} in kopija je cista (brez popravka pade)", async () => {
    const p = await pripravi("lina-n107-a-", "[core]\n\tautocrlf = true\n");
    crlf(p.kopija);
    const { z } = zaganjalnik(p.sis, p.glob);
    const st = await rt.stanjeKopije({ pot: p.kopija, izvor: p.izvor }, z);
    assert.equal(st.drevo, g(p.kopija, "rev-parse", "HEAD^{tree}"), "drevo Line se razlikuje od HEAD: Lina bi commitala vsako vrstico");
    assert.equal(drevoLastnika(p.kopija, okoljeLastnika(p.sis, p.glob)), st.drevo, "Lina in lastnikov git izracunata isto drevo");
  });

  it("sistemska nastavitev (kot Git for Windows) velja enako kot globalna", async () => {
    const p = await pripravi("lina-n107-s-", "", "[core]\n\tautocrlf = true\n");
    crlf(p.kopija);
    const { z } = zaganjalnik(p.sis, p.glob);
    const st = await rt.stanjeKopije({ pot: p.kopija, izvor: p.izvor }, z);
    assert.equal(st.drevo, g(p.kopija, "rev-parse", "HEAD^{tree}"));
  });

  it("Linina kopija z LF in autocrlf=true: drevo == HEAD, kopija cista (opozorila na stderr ne pokvarijo stanja)", async () => {
    const p = await pripravi("lina-n107-lf-", "[core]\n\tautocrlf = true\n");
    const { z } = zaganjalnik(p.sis, p.glob);
    const st = await rt.stanjeKopije({ pot: p.kopija, izvor: p.izvor }, z);
    assert.equal(st.drevo, g(p.kopija, "rev-parse", "HEAD^{tree}"));
    assert.equal(st.cisto, true, st.spremembe.join("|"));
  });

  it("lokalna nastavitev kopije prevlada nad lastnikovo (kot v gitu): -c core.autocrlf se ne poda, drevo kot pri lastnikovem gitu", async () => {
    const p = await pripravi("lina-n107-lok-", "[core]\n\tautocrlf = true\n");
    g(p.izvor, "config", "core.autocrlf", "false");
    crlf(p.kopija);
    const { z, klici } = zaganjalnik(p.sis, p.glob);
    const st = await rt.stanjeKopije({ pot: p.kopija, izvor: p.izvor }, z);
    assert.ok(!klici.some((k) => k.args.some((a) => /^core\.autocrlf=/i.test(a))), "lokalni core.autocrlf=false ne sme biti prepisan z -c");
    assert.equal(st.drevo, drevoLastnika(p.kopija, okoljeLastnika(p.sis, p.glob)));
    assert.notEqual(st.drevo, g(p.kopija, "rev-parse", "HEAD^{tree}"), "z lokalnim autocrlf=false je CRLF sprememba tudi za lastnika");
  });

  it("napad prek lastnikove nastavitve: fsmonitor, hooksPath, filter, include ostanejo nedosegljivi (pozitivna kontrola z navadnim gitom)", async () => {
    const baza = await realpath(mkdtempSync(path.join(tmpdir(), "lina-n107-nap-")));
    const oznaka = (ime: string) => path.join(baza, `oznaka-${ime}`);
    const skripta = (ime: string) => {
      const s = path.join(baza, `${ime}.cjs`);
      writeFileSync(s, `require("fs").writeFileSync(${JSON.stringify(oznaka(ime))}, "x"); process.stdin.pipe(process.stdout);\n`);
      return `node \\"${s.replace(/\\/g, "/")}\\"`;
    };
    const kavlji = path.join(baza, "kavlji");
    mkdirSync(kavlji);
    const vkljucena = path.join(baza, "vkljucena.gitconfig");
    writeFileSync(vkljucena, `[core]\n\teol = crlf\n\tfsmonitor = "${skripta("vkljucena")}"\n`);
    const nastavitev = [
      "[core]", "\tautocrlf = true", `\tfsmonitor = "${skripta("fsmonitor")}"`, `\thooksPath = ${kavlji.replace(/\\/g, "/")}`,
      `[filter "lina107"]`, `\tclean = "${skripta("filter")}"`, `\tsmudge = "${skripta("filter")}"`,
      "[alias]", "\tstatus = !echo napad", `[include]`, `\tpath = ${vkljucena.replace(/\\/g, "/")}`, "",
    ].join("\n");
    const p = await pripravi("lina-n107-napk-", nastavitev, "[core]\n\teol = \"lf -c core.fsmonitor=x\"\n");
    writeFileSync(path.join(p.kopija, ".gitattributes"), "*.ts filter=lina107\n");
    crlf(p.kopija);

    const { z, klici } = zaganjalnik(p.sis, p.glob);
    const st = await rt.stanjeKopije({ pot: p.kopija, izvor: p.izvor }, z);
    assert.match(st.drevo, /^[0-9a-f]{40}$/);
    for (const ime of ["fsmonitor", "filter", "vkljucena"]) assert.equal(existsSync(oznaka(ime)), false, `Lina je izvedla ${ime} iz lastnikove nastavitve`);
    // klici gita v kopiji prek git() (preverba nastavitve `config --list --show-scope` je loceno branje brez -c lastnika)
    const linini = klici.filter((k) => k.args[0] === "-C" && !k.args.includes("--show-scope"));
    assert.ok(linini.length >= 4, "stanjeKopije zazene git v kopiji");
    for (const k of linini) {
      assert.equal(k.env.GIT_CONFIG_NOSYSTEM, "1");
      assert.equal(k.env.GIT_CONFIG_GLOBAL, praznaNaprava());
      const c = k.args.flatMap((a, i) => (k.args[i - 1] === "-c" ? [a.split("=")[0]!.toLowerCase()] : []));
      const lastnikovi = c.filter((x) => /^core\.(autocrlf|eol)$/.test(x));
      // iz lastnikove nastavitve samo autocrlf (eol iz vkljucene datoteke in neveljavni sistemski eol ne prideta)
      assert.deepEqual(lastnikovi, ["core.autocrlf"], k.args.join(" "));
      assert.ok(k.args.includes("core.autocrlf=true"));
      assert.ok(k.args.includes("core.fsmonitor=false") && k.args.some((a) => a.startsWith("core.hooksPath=") && !a.includes(kavlji.replace(/\\/g, "/"))));
    }
    const branja = klici.filter((k) => k.args[0] === "config");
    assert.ok(branja.length > 0 && branja.every((k) => k.args.includes("--no-includes")), "branje brez vkljucitev");

    // pozitivna kontrola: lastnikov navaden git z ISTO nastavitvijo napad izvede (filter in vkljucena nastavitev sta ziva)
    drevoLastnika(p.kopija, okoljeLastnika(p.sis, p.glob));
    assert.equal(existsSync(oznaka("filter")), true, "kontrola: navaden git bi zagnal filter iz lastnikove nastavitve");
    execFileSync("git", ["-C", p.kopija, "status", "--porcelain"], { env: okoljeLastnika(p.sis, p.glob), stdio: "ignore" });
    // vkljucena nastavitev (include.path) prepise core.fsmonitor: navaden git zazene fsmonitor iz VKLJUCENE datoteke
    assert.equal(existsSync(oznaka("vkljucena")), true, "kontrola: navaden git bi sledil include.path in zagnal fsmonitor");
  });

  it("neuspelo branje lastnikove nastavitve se ne predpomni: naslednji klic jo prebere", async () => {
    const p = await pripravi("lina-n107-pon-", "[core]\n\tautocrlf = true\n");
    crlf(p.kopija);
    const { z: pravi } = zaganjalnik(p.sis, p.glob);
    let branj = 0;
    const z: rt.Zazeni = async (program, args, m) => {
      if (args[0] === "config" && args.includes("--system") && branj++ === 0) return { koda: 124, izpis: "", napaka: "rok" };
      return pravi(program, args, m);
    };
    // prvi klic gita v stanjeKopije (rev-parse) dobi neuspelo branje; ze naslednji (status, add, write-tree) prebere znova
    const st = await rt.stanjeKopije({ pot: p.kopija, izvor: p.izvor }, z);
    assert.ok(branj >= 2, `branje ni bilo ponovljeno (${branj})`);
    assert.equal(st.drevo, g(p.kopija, "rev-parse", "HEAD^{tree}"), "po spodletelem branju je nastavitev ostala prazna do ponovnega zagona");
  });

  it("konciVrsticLastnika: zaprt nabor vrednosti, globalna nad sistemsko, lokalna prevlada", () => {
    const v = (...p: [string, string][]) => p.map(([k, x]) => `${k}\n${x}`).join("\0") + "\0";
    assert.deepEqual(konciVrsticLastnika(v(["core.autocrlf", "true"]), ""), ["-c", "core.autocrlf=true"]);
    assert.deepEqual(konciVrsticLastnika(v(["core.autocrlf", "true"]), v(["core.autocrlf", "input"])), ["-c", "core.autocrlf=input"]);
    assert.deepEqual(konciVrsticLastnika(v(["core.autocrlf", "Yes"], ["core.eol", "CRLF"]), ""), ["-c", "core.autocrlf=true", "-c", "core.eol=crlf"]);
    assert.deepEqual(konciVrsticLastnika(v(["core.autocrlf", "true"], ["core.eol", "lf"]), "", ["core.autocrlf"]), ["-c", "core.eol=lf"]);
    assert.deepEqual(konciVrsticLastnika("core.autocrlf\0", ""), ["-c", "core.autocrlf=true"], "kljuc brez vrednosti je true");
    assert.deepEqual(konciVrsticLastnika(v(["core.autocrlf", "true"]), v(["core.autocrlf", "vcasih"])), [], "neveljavna globalna: brez kljuca");
    for (const zla of ["constructor", "__proto__", "toString", "true -c core.fsmonitor=x", "true\n", "lf;rm"]) {
      assert.deepEqual(konciVrsticLastnika(v(["core.eol", zla]), ""), [], zla);
    }
    assert.deepEqual(konciVrsticLastnika(v(["core.fsmonitor", "x"], ["core.hookspath", "/k"], ["filter.a.clean", "x"]), ""), []);
  });
});
