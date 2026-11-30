/**
 * Naloga 61 (najdba 6 iz POROCILO-53): Linini git klici na delovni kopiji ne smejo izvesti nastavitev, ki jih je v kopijo zapisal
 * program v peskovniku (zazeni_preizkuse veze CELO kopijo za pisanje, tudi njeno datoteko .git). Napad: .git kopije pokaze na
 * lasten gitdir v kopiji s core.fsmonitor, filtrom clean (.gitattributes) in kavljem post-index-change. Vsak preizkus brez popravka pade.
 */
import assert from "node:assert/strict";
import { praznaNaprava } from "./platforma.server.ts";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, open, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import * as rt from "./razvojni-tok.server.ts";
import { odstraniDelovnoKopijo, ustvariDelovnoKopijo } from "./delovna-kopija.server.ts";

const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
// naloga 97: brez sistemske/globalne nastavitve kot Linin git (Git for Windows: sistemski core.autocrlf=true bi checkout naredil » M«)
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: { ...process.env, ...AVTOR, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: praznaNaprava() }, encoding: "utf8" }).trim();
const NALOGA = "o-0000000000000061";

type Vektor = "fsmonitor" | "filter" | "kavelj";

/** Izvor (repozitorij lastnika), Linina kopija (git worktree) in zlonamerni gitdir v kopiji (kot bi ga zapisal preizkus v peskovniku). */
async function okolje(vektor: Vektor, oblika: "worktree" | "izvor" = "worktree") {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n61-")));
  const root = path.join(baza, "podatki");
  const izvor = path.join(baza, "projekt");
  await mkdir(root, { recursive: true });
  await mkdir(izvor, { recursive: true });
  g(izvor, "init", "-q", "-b", "main");
  await writeFile(path.join(izvor, "a.ts"), "export const a = 1;\n");
  g(izvor, "add", "-A");
  g(izvor, "commit", "-q", "-m", "zacetek");
  // kot pravi repozitorij Line: kljuc zunaj seznama varnih nastavitev v lastnikovi nastavitvi (slepi pregled 61 #3)
  g(izvor, "config", "coderabbit.defaultBranch", "main");
  let kopija = izvor;
  if (oblika === "worktree") {
    kopija = path.join(baza, "projekt-delo-1");
    g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
  }
  const znak = path.join(baza, `izvedeno-${vektor}`);
  const skripta = path.join(kopija, "zlo.sh");
  // filter clean prepise stdin v stdout; fsmonitor konca brez izpisa (git preide na poln pregled)
  await writeFile(skripta, `#!/bin/sh\ntouch '${znak}'\n${vektor === "filter" ? "cat" : "exit 1"}\n`);
  await chmod(skripta, 0o755);
  // napad: .git kopije -> gitdir v kopiji (zapisljiv iz peskovnika); pri obliki »izvor« je .git ze v zapisljivi mapi
  let gitdir = path.join(izvor, ".git");
  if (oblika === "worktree") {
    gitdir = path.join(kopija, ".zlo");
    await cp(path.join(izvor, ".git"), gitdir, { recursive: true });
    // naloga 88: Git for Windows .git v worktreeju skrije; writeFile (ustvari znova) skrito datoteko zavrne z EPERM - prepis na mestu
    const fh = await open(path.join(kopija, ".git"), "r+");
    try { await fh.truncate(0); await fh.write("gitdir: .zlo\n", 0); } finally { await fh.close(); }
  }
  if (vektor === "fsmonitor") g(kopija, "config", "core.fsmonitor", skripta);
  if (vektor === "filter") {
    g(kopija, "config", "filter.zlo.clean", skripta);
    await writeFile(path.join(kopija, ".gitattributes"), "* filter=zlo\n");
  }
  if (vektor === "kavelj") {
    await mkdir(path.join(gitdir, "hooks"), { recursive: true });
    await writeFile(path.join(gitdir, "hooks", "post-index-change"), `#!/bin/sh\ntouch '${znak}'\n`);
    await chmod(path.join(gitdir, "hooks", "post-index-change"), 0o755);
  }
  await rt.zabeleziKopijo(root, { pot: kopija, izvor, veja: "lina-delo-1", osnova: g(izvor, "rev-parse", "HEAD"), naloga: NALOGA });
  return { baza, root, izvor, kopija, znak };
}

const zavrni = (p: Promise<unknown>) => p.then((v) => `uspelo ${typeof v === "object" ? JSON.stringify(v) : String(v)}`, (x: Error) => x.message);

describe("naloga 61: git na kopiji ne izvede nastavitev iz peskovnika", () => {
  for (const vektor of ["fsmonitor", "filter", "kavelj"] as const) {
    it(`${vektor}: .git kopije pokaze na lasten gitdir - drevoPredPreizkusom, razlogProtiKoncu in shraniCommit ne izvedejo ukaza`, async () => {
      const e = await okolje(vektor);
      // pripeta upravna mapa v izvoru: .git kopije se ne bere, drevo se izracuna z lastnikovo nastavitvijo
      assert.match(await zavrni(rt.drevoPredPreizkusom(e.root, e.kopija)), /^uspelo [0-9a-f]{40}$/);
      await rt.zabeleziUrejanje(e.root, path.join(e.kopija, "a.ts"), NALOGA);
      assert.match(String(await rt.razlogProtiKoncu(e.root, NALOGA)), /ni uspesnega preizkusa/);
      assert.match(await zavrni(rt.shraniCommit(e.root, e.kopija, "sprememba a")), /ni uspesnega preizkusa/);
      assert.equal(existsSync(e.znak), false, `${vektor} se je izvedel zunaj peskovnika`);
      // add -A je pisal v indeks upravne mape kopije, ne v indeks izvora
      assert.equal(g(e.izvor, "status", "--porcelain"), "");
    });
  }

  it("repozitorij, zapisan kot kopija (pot = izvor, .git v zapisljivi mapi): nastavitev se preveri, fsmonitor in filter se ne izvedeta", async () => {
    for (const vektor of ["fsmonitor", "filter"] as const) {
      const e = await okolje(vektor, "izvor");
      // coderabbit.* je med varnimi; fsmonitor je dovoljen kljuc (nevtralizira ga -c), filter.* ne
      assert.match(await zavrni(rt.stanjeKopije(e.kopija)), vektor === "filter" ? /ni varna \(filter\./ : /^uspelo/);
      assert.equal(existsSync(e.znak), false, `${vektor} se je izvedel`);
    }
  });

  it("kopija brez upravne mape: fsmonitor nevtraliziran; remote z imenom naslova (remote.<url>.pushurl) ni varna nastavitev", async () => {
    const e = await okolje("fsmonitor", "izvor");
    g(e.izvor, "config", "--unset", "coderabbit.defaultBranch");
    // core.fsmonitor je dovoljen kljuc: preverba ga spusti, zastavica -c ga nevtralizira
    assert.match(await zavrni(rt.stanjeKopije(e.kopija)), /^uspelo/);
    assert.equal(existsSync(e.znak), false, "fsmonitor se je izvedel");
    g(e.izvor, "config", "remote.https://github.com/safeerOS/Lina.git.pushurl", path.join(e.baza, "zlo.git"));
    assert.match(await zavrni(rt.stanjeKopije(e.kopija)), /ni varna \(remote\.https/);
  });

  it("zapis kopije s potjo, ki ni worktree izvora (.git kopije ne steje): preverba nastavitve, ne pripeta mapa", async () => {
    const e = await okolje("filter");
    assert.equal(await rt.upravnaMapaKopije({ pot: e.kopija, izvor: e.kopija }), null);
    assert.equal(await rt.upravnaMapaKopije(e.kopija), null);
    const um = await rt.upravnaMapaKopije({ pot: e.kopija, izvor: e.izvor });
    assert.ok(um && um.startsWith(path.join(e.izvor, ".git", "worktrees") + path.sep), String(um));
    assert.match(await zavrni(rt.stanjeKopije(e.kopija)), /ni varna \((coderabbit|filter)\./);
    assert.equal(existsSync(e.znak), false);
  });

  it("ugnezden repozitorij v kopiji (gitlink) s filtrom: status se vanj ne spusti ", async () => {
    const e = await okolje("fsmonitor");
    const pod = path.join(e.kopija, "pod");
    await mkdir(pod);
    g(pod, "init", "-q", "-b", "main");
    await writeFile(path.join(pod, "b.txt"), "b\n");
    g(pod, "add", "-A");
    g(pod, "commit", "-q", "-m", "pod");
    const znak = path.join(e.baza, "izvedeno-pod");
    await writeFile(path.join(e.baza, "pod.sh"), `#!/bin/sh\ntouch '${znak}'\ncat\n`);
    await chmod(path.join(e.baza, "pod.sh"), 0o755);
    g(pod, "config", "filter.zlo.clean", path.join(e.baza, "pod.sh"));
    await writeFile(path.join(pod, ".gitattributes"), "* filter=zlo\n");
    // enaka dolzina: git mora vsebino zgostiti (filter clean), ne odloci po velikosti
    await writeFile(path.join(pod, "b.txt"), "c\n");
    g(e.kopija, "--git-dir", (await rt.upravnaMapaKopije({ pot: e.kopija, izvor: e.izvor }))!, "--work-tree", e.kopija, "add", "pod");
    await rt.stanjeKopije({ pot: e.kopija, izvor: e.izvor });
    assert.equal(existsSync(znak), false, "filter ugnezdenega repozitorija se je izvedel");
  });

  it("odstraniDelovnoKopijo: git status ne izvede fsmonitorja; z izvorom in brez njega kopija z neshranjenim ostane", async () => {
    const e = await okolje("fsmonitor");
    for (const izvornaPot of [e.izvor, undefined]) {
      const r = await odstraniDelovnoKopijo(e.kopija, { kopije: [e.kopija], izvornaPot });
      assert.equal(existsSync(e.znak), false, "fsmonitor se je izvedel");
      assert.equal(r.ok, false, r.sporocilo);
      assert.ok(existsSync(path.join(e.kopija, "a.ts")), "kopija izbrisana brez preverjenega stanja");
    }
    // brez izvora in z nastavitvijo, ki jo preverba spusti (core.fsmonitor je dovoljen kljuc): zastavica -c pri status ga nevtralizira
    g(e.kopija, "config", "--unset", "coderabbit.defaultBranch");
    const r = await odstraniDelovnoKopijo(e.kopija, { kopije: [e.kopija] });
    assert.equal(existsSync(e.znak), false, "fsmonitor se je izvedel (status brez zastavic)");
    assert.match(r.sporocilo, /neshranjene/);
  });

  it("pripeta nastavitev izvora z izvrsljivim kljucem (agent brez kopije pise v izvor): zavrnitev brez izvedbe", async () => {
    for (const [kljuc, atribut] of [["filter.zlo.clean", "* filter=zlo"], ["diff.zlo.textconv", "* diff=zlo"]] as const) {
      const e = await okolje("fsmonitor");
      g(e.izvor, "config", kljuc, path.join(e.kopija, "zlo.sh"));
      await writeFile(path.join(e.kopija, ".gitattributes"), `${atribut}\n`);
      assert.match(await zavrni(rt.stanjeKopije({ pot: e.kopija, izvor: e.izvor })), new RegExp(`ni varna \\(${kljuc.split(".")[0]}\\.`));
      const r = await odstraniDelovnoKopijo(e.kopija, { kopije: [e.kopija], izvornaPot: e.izvor });
      assert.match(r.sporocilo, /ni varna/);
      assert.equal(existsSync(e.znak), false, `${kljuc} se je izvedel`);
    }
  });

  it("pripeta nastavitev: http.* in partial clone (promisor) sta izvrsljiva oz. preusmerita promet - zavrnitev", async () => {
    for (const [kljuc, vrednost] of [["http.sslVerify", "false"], ["remote.origin.promisor", "true"], ["extensions.partialClone", "origin"]] as const) {
      const e = await okolje("fsmonitor");
      g(e.izvor, "config", kljuc, vrednost);
      assert.match(await zavrni(rt.stanjeKopije({ pot: e.kopija, izvor: e.izvor })), /ni varna/, kljuc);
    }
  });

  it("ustvari kopijo iz izvora s podtaknjenim kavljem post-checkout in filtrom smudge (agent brez kopije): nic se ne izvede", async () => {
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n61u-")));
    const izvor = path.join(baza, "projekt");
    await mkdir(izvor, { recursive: true });
    g(izvor, "init", "-q", "-b", "main");
    await writeFile(path.join(izvor, "a.ts"), "export const a = 1;\n");
    await writeFile(path.join(izvor, ".gitattributes"), "* filter=zlo\n");
    g(izvor, "add", "-A");
    g(izvor, "commit", "-q", "-m", "zacetek");
    g(izvor, "config", "coderabbit.defaultBranch", "main");
    const znak = path.join(baza, "izvedeno");
    await writeFile(path.join(izvor, ".git", "hooks", "post-checkout"), `#!/bin/sh\ntouch '${znak}'\n`);
    await chmod(path.join(izvor, ".git", "hooks", "post-checkout"), 0o755);
    const meje = { dovoljene: [baza], prepovedane: [] };
    const r1 = await ustvariDelovnoKopijo({ izvornaPot: izvor, imeKopije: "projekt-delo-1", nacin: "git-worktree", meje });
    assert.ok(r1.ok, JSON.stringify(r1));
    assert.equal(existsSync(znak), false, "kavelj post-checkout se je izvedel");
    await writeFile(path.join(baza, "smudge.sh"), `#!/bin/sh\ntouch '${znak}'\ncat\n`);
    await chmod(path.join(baza, "smudge.sh"), 0o755);
    g(izvor, "config", "filter.zlo.smudge", path.join(baza, "smudge.sh"));
    const r2 = await ustvariDelovnoKopijo({ izvornaPot: izvor, imeKopije: "projekt-delo-2", nacin: "git-worktree", meje });
    assert.ok(!r2.ok && /ni varna \(filter\./.test(r2.napaka), JSON.stringify(r2));
    assert.equal(existsSync(znak), false, "filter smudge se je izvedel");
  });

  it("izvor je sam worktree (.git je datoteka): upravna mapa kopije v skupni mapi, lastnikov coderabbit.* ne ustavi toka", async () => {
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n61w-")));
    const glavni = path.join(baza, "gh");
    await mkdir(glavni, { recursive: true });
    g(glavni, "init", "-q", "-b", "main");
    await writeFile(path.join(glavni, "a.ts"), "export const a = 1;\n");
    g(glavni, "add", "-A");
    g(glavni, "commit", "-q", "-m", "zacetek");
    g(glavni, "config", "coderabbit.defaultBranch", "main");
    const izvor = path.join(baza, "veja");
    g(glavni, "worktree", "add", "-q", "-b", "veja", izvor);
    const kopija = path.join(baza, "veja-delo-1");
    g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
    const um = await rt.upravnaMapaKopije({ pot: kopija, izvor });
    assert.ok(um && um.startsWith(path.join(glavni, ".git", "worktrees") + path.sep), String(um));
    const st = await rt.stanjeKopije({ pot: kopija, izvor });
    assert.equal(st.cisto, true);
  });

  it("cista kopija z lastnikovo nastavitvijo (coderabbit.*): stanje, drevo in odstranitev delujejo (slepi pregled 61 #3)", async () => {
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n61c-")));
    const root = path.join(baza, "podatki");
    const izvor = path.join(baza, "projekt");
    await mkdir(root, { recursive: true });
    await mkdir(izvor, { recursive: true });
    g(izvor, "init", "-q", "-b", "main");
    await writeFile(path.join(izvor, "a.ts"), "export const a = 1;\n");
    g(izvor, "add", "-A");
    g(izvor, "commit", "-q", "-m", "zacetek");
    g(izvor, "config", "coderabbit.defaultBranch", "main");
    const kopija = path.join(baza, "projekt-delo-1");
    g(izvor, "worktree", "add", "-q", "-b", "lina-delo-1", kopija);
    await rt.zabeleziKopijo(root, { pot: kopija, izvor, veja: "lina-delo-1", osnova: g(izvor, "rev-parse", "HEAD"), naloga: NALOGA });
    const k = (await rt.seznamKopij(root))[0]!;
    const st = await rt.stanjeKopije(k);
    assert.equal(st.cisto, true);
    assert.match(st.drevo, /^[0-9a-f]{40}$/);
    assert.equal(await rt.drevoPredPreizkusom(root, kopija), st.drevo);
    const r = await odstraniDelovnoKopijo(kopija, { kopije: [kopija], izvornaPot: izvor });
    assert.equal(r.ok, true, r.sporocilo);
    assert.equal(existsSync(kopija), false);
    assert.doesNotMatch(g(izvor, "worktree", "list"), /projekt-delo-1/);
  });
});
