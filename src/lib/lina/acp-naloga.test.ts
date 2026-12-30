/** Naloga za opencode in grok prek ACP: brez terminala, v peskovniku s praznim domom, preklic in konec naloge. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { SLED_NAPAKE, teceAcp, zazeniAcp } from "./acp-odjemalec.server.ts";
import { setupOwner } from "./auth.server.ts";
import { korakRazporejevalnika, najdiNaPoti, stanjeClaudeNalog, ukazClaudeNalog, type Odvisnosti } from "./claude-naloge.server.ts";
import { ciljJavni } from "./grok-ozadje.ts";
import { domaciNaslov, poveziJavno } from "./grok-ozadje.server.ts";
import { potrdiOpozorilo } from "./opozorilo.server.ts";

const linux = process.platform === "linux" ? false : "peskovnik bwrap je samo na Linuxu";
const KOREN = mkdtempSync(path.join(tmpdir(), "an-"));
const posredniki: (() => void)[] = [];
after(() => {
  for (const z of posredniki) z();
  rmSync(KOREN, { recursive: true, force: true });
});
type Zagon = { model?: string | null; ukaz: readonly string[]; okolje: NodeJS.ProcessEnv; poziv: string; obKoncu?: (uspeh?: boolean) => void | Promise<void>; zapri?: () => void };

async function okolje(ime: string, x: { bwrap?: boolean; prijava?: boolean } = {}) {
  // kratke mape: pot vticnice posrednika sme imeti 107 bajtov
  const [dom, podatki] = [path.join(KOREN, ime, "d"), path.join(KOREN, ime, "p")];
  const projekt = path.join(dom, "projekt");
  for (const m of [projekt, podatki, path.join(dom, ".grok"), path.join(dom, ".local/share/opencode"), path.join(dom, ".config/opencode"), path.join(dom, "bin")]) mkdirSync(m, { recursive: true });
  if (x.prijava !== false) for (const p of [".grok/auth.json", ".local/share/opencode/auth.json"]) writeFileSync(path.join(dom, p), "{}");
  writeFileSync(path.join(dom, ".grok/config.toml"), "[permission]\nallow = [\"Bash(*)\"]\n");
  for (const p of ["opencode", "grok", "claude"]) writeFileSync(path.join(dom, "bin", p), "#!/bin/sh\n", { mode: 0o755 });
  const token = await setupOwner("geslo-test-1234", podatki);
  await potrdiOpozorilo(podatki);
  const [acp, terminal]: [Zagon[], string[]] = [[], []];
  const o: Odvisnosti = {
    dom, platforma: "linux", preveriZagon: async (_p, a) => ({ koda: 0, izpis: a[0] === "models" ? "You are logged in with grok.com." : "grok 1.0.13", potekel: false }),
    // claude (pregledovalec) in systemd-run sta pogoj samodejne kopije: brez nadomestka bi bil izid odvisen od racunalnika (CI nima claude)
    najdi: (p) => (p === "bwrap" ? (x.bwrap === false ? null : "/usr/bin/bwrap") : p === "opencode" || p === "grok" || p === "claude" ? path.join(dom, "bin", p) : p === "xterm" || p === "systemd-run" ? `/usr/bin/${p}` : najdiNaPoti(p)),
    zazeni: async (p) => (terminal.push(p), 4_100_000),
    zazeniAcp: async (_r, _n, ukaz, _cwd, env, poziv, m) => {
      if (m.zapri) posredniki.push(m.zapri);
      acp.push({ model: m.model, ukaz, okolje: env, poziv, obKoncu: (uspeh = false) => m.obKoncu?.({ uspeh, razlog: "x" }), zapri: m.zapri });
      return 4_200_000;
    },
  };
  const dodeli = (agent: string) => ukazClaudeNalog(token, { ukaz: "dodeli", agent, mapa: projekt, besedilo: "Popravi.", pogoj: "zdaj" }, podatki, o);
  return { dom, podatki, projekt, token, o, acp, terminal, dodeli };
}
/** Zaporedje [zastavica, a, b] v argumentih peskovnika; vrne mesto. */
const mesto = (u: readonly string[], ...d: string[]) => u.findIndex((_, i) => d.every((x, j) => u[i + j] === x));

describe("naloga prek ACP", { skip: linux }, () => {
  it("opencode: brez terminala, prazen dom, samo prijava za branje, zapisljiv samo projekt, Linina dovoljenja", async () => {
    const e = await okolje("oc");
    await e.dodeli("opencode");
    assert.deepEqual([e.acp.length, e.terminal.length], [1, 0]);
    const { ukaz: u, okolje: env } = e.acp[0]!;
    const prijava = path.join(e.dom, ".local/share/opencode/auth.json");
    const dom = mesto(u, "--tmpfs", e.dom);
    assert.ok(dom > 0 && mesto(u, "--ro-bind", prijava, prijava) > dom);
    assert.ok(mesto(u, "--bind", e.projekt, e.projekt) > dom);
    assert.deepEqual(u.flatMap((x, i) => (x === "--bind" ? [u[i + 1]] : [])), [e.projekt], "nic drugega ni zapisljivo");
    assert.ok(!u.includes(path.join(e.dom, ".config/opencode")), "lastnikove nastavitve agenta ne pridejo v peskovnik");
    assert.equal((JSON.parse(env.OPENCODE_PERMISSION!) as Record<string, string>)["*"], "ask");
    assert.equal(u.at(-1), "acp");
  });

  it("Linini podatki in prepovedane mape so prekriti, prepovedane ZA projektom; shramba git izvirnika je samo za branje", async () => {
    const e = await okolje("meje");
    const skrito = path.join(KOREN, "meje", "skrivno"); // zunaj doma: praznega doma zanjo ni
    mkdirSync(skrito);
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: e.projekt });
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "zacetek");
    await ukazClaudeNalog(e.token, { ukaz: "prepovedane", mape: [skrito] }, e.podatki, e.o);
    await e.dodeli("opencode");
    const { ukaz: u } = e.acp[0]!;
    const zapisljivo = u.flatMap((x, i) => (x === "--bind" ? [[i, u[i + 1]!] as const] : []));
    assert.equal(zapisljivo.length, 1);
    assert.ok(mesto(u, "--tmpfs", e.podatki) > 0 && mesto(u, "--tmpfs", e.podatki) < zapisljivo[0]![0]);
    assert.ok(mesto(u, "--tmpfs", skrito) > zapisljivo[0]![0]);
    const shramba = path.join(e.projekt, ".git");
    assert.notEqual(zapisljivo[0]![1], e.projekt, "naloga tece v kopiji");
    assert.match(e.acp[0]!.poziv, /git commit/, "pravilo kopije");
    assert.ok(mesto(u, "--ro-bind", shramba, shramba) > 0);
  });

  it("opencode dobi model iz lastnikovih nastavitev, grok ne; brez izbire null", async () => {
    const e = await okolje("mod");
    await e.dodeli("opencode");
    assert.equal(e.acp[0]!.model, null);
    const f = await okolje("mod2");
    writeFileSync(path.join(f.dom, ".config/opencode/opencode.json"), '{"model":"a/stari"}');
    writeFileSync(path.join(f.dom, ".config/opencode/opencode.jsonc"), '{ // moj\n "model": "nvidia/qwen/q", }');
    await f.dodeli("opencode");
    assert.equal(f.acp[0]!.model, "nvidia/qwen/q");
    const h = await okolje("mod4");
    writeFileSync(path.join(h.dom, ".config/opencode/opencode.json"), '{"model":"a/stari"}');
    writeFileSync(path.join(h.dom, ".config/opencode/opencode.jsonc"), '{"model":"{env:M}"}');
    await h.dodeli("opencode");
    assert.equal(h.acp[0]!.model, "", "starejsa izbira ne velja");
    const g = await okolje("mod3");
    await g.dodeli("grok");
    assert.equal(g.acp[0]!.model, undefined);
  });

  it("grok: brez omrezja gostitelja, Linine nastavitve namesto lastnikovih", async () => {
    const e = await okolje("grok");
    await e.dodeli("grok");
    assert.deepEqual([e.acp.length, e.terminal.length], [1, 0]);
    const { ukaz: u, zapri } = e.acp[0]!;
    try {
      assert.ok(u.includes("--unshare-net"));
      const cilj = path.join(e.dom, ".grok/config.toml");
      const i = u.indexOf(cilj);
      assert.equal(u[i - 2], "--ro-bind");
      assert.notEqual(u[i - 1], cilj);
      assert.match(readFileSync(u[i - 1]!, "utf8"), /ask = \[/);
      assert.ok(!u.includes("--always-approve"));
    } finally {
      zapri?.();
    }
  });

  it("oba agenta: brez omrezja gostitelja, okolje brez kljucev Line, drugi domovi in priklopi skriti; izvrsljivo v .git izvirnika samo za branje", async () => {
    process.env.LINA_SKRIVNO_PREIZKUS = "x";
    for (const agent of ["opencode", "grok"]) {
      const e = await okolje(`s-${agent[0]}`);
      const git = path.join(e.projekt, ".git");
      if (agent === "grok") writeFileSync(git, "gitdir: /drugje");
      else mkdirSync(git);
      mkdirSync(path.join(e.projekt, "lib/pod"), { recursive: true });
      writeFileSync(path.join(e.projekt, ".gitmodules"), '[submodule "x"]\n\tpath = lib/pod\n[submodule "y"]\n\tpath = ../ven\n');
      await e.dodeli(agent);
      const { ukaz: u, okolje: env, zapri, poziv } = e.acp[0]!;
      try {
        assert.ok(u.includes("--unshare-net"), agent);
        assert.ok(mesto(u, "--ro-bind", u[u.indexOf("/tmp/lina-omrezje") - 1]!, "/tmp/lina-omrezje") > 0);
        for (const p of ["/home", "/mnt", "/media", "/root", "/var/log"]) if (existsSync(p)) assert.ok(mesto(u, "--tmpfs", p) > 0, p);
        const projekt = mesto(u, "--bind", e.projekt, e.projekt);
        for (const p of [git, path.join(e.projekt, "lib")]) assert.ok(projekt > 0 && mesto(u, "--ro-bind", p, p) > projekt, p);
        assert.ok(!u.includes(path.dirname(e.projekt) + "/ven"));
        assert.equal(env.LINA_SKRIVNO_PREIZKUS, undefined);
        assert.ok(env.PATH);
        assert.doesNotMatch(poziv, /git commit/, "pravilo kopije velja samo v kopiji");
      } finally {
        zapri?.();
      }
    }
    delete process.env.LINA_SKRIVNO_PREIZKUS;
  });

  it("ustavljen agent s porocilom ne gre v pregled: naloga je napaka; uspesen konec s porocilom ostane", async () => {
    for (const uspeh of [false, true]) {
      const e = await okolje(uspeh ? "i1" : "i0");
      await e.dodeli("opencode");
      const id = (await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!.id;
      writeFileSync(path.join(e.projekt, ".lina-naloge", id, "POROCILO.md"), "Koncano.\n");
      await e.acp[0]!.obKoncu!(uspeh);
      const n = (await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!;
      assert.deepEqual([n.stanje, n.razlog], uspeh ? ["nepopolno", null] : ["napaka", "agent-ustavljen"]);
    }
  });

  it("vticnica gostitelja v projektu je prekrita", async () => {
    const e = await okolje("vt");
    const pot = path.join(e.projekt, "v.sock");
    const s = createServer().listen(pot);
    await once(s, "listening");
    try {
      await e.dodeli("opencode");
      const { ukaz: u } = e.acp[0]!;
      assert.ok(mesto(u, "--ro-bind", "/dev/null", pot) > mesto(u, "--bind", e.projekt, e.projekt));
    } finally {
      s.close();
    }
  });

  it("preklic tekoce naloge ustavi agentov proces", async () => {
    const e = await okolje("zivi");
    let pid = 0;
    e.o.zazeniAcp = async (r, n, _u, cwd, env, poziv, m) => (pid = await zazeniAcp(r, n, ["/bin/sleep", "60"], cwd, env, poziv, m));
    await e.dodeli("opencode");
    const n = (await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!;
    assert.deepEqual([n.stanje, n.ustavljiva, teceAcp(e.podatki, n.id)], ["tece", true, true]);
    await ukazClaudeNalog(e.token, { ukaz: "preklici", id: n.id }, e.podatki, e.o);
    for (let i = 0; i < 100 && teceAcp(e.podatki, n.id); i++) await new Promise((r) => setTimeout(r, 20));
    assert.throws(() => process.kill(pid, 0));
    assert.equal((await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!.stanje, "preklicano");
  });

  it(".git kot povezava: agent v izvirniku ne stece", async () => {
    const e = await okolje("pov");
    mkdirSync(path.join(e.dom, "g"));
    symlinkSync("../g", path.join(e.projekt, ".git"));
    await e.dodeli("opencode").catch(() => undefined);
    assert.equal(e.acp.length, 0);
  });

  it("po ponovnem zagonu Line delno porocilo prekinjenega agenta ne velja za koncano delo", async () => {
    const e = await okolje("pz");
    await e.dodeli("opencode");
    const id = (await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!.id;
    writeFileSync(path.join(e.projekt, ".lina-naloge", id, "POROCILO.md"), "Zacetek.\n");
    assert.equal((await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!.stanje, "tece");
    await korakRazporejevalnika(e.podatki, e.o);
    const n = (await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!;
    assert.deepEqual([n.stanje, n.razlog], ["napaka", "agent-ustavljen"]);
  });

  it("domace omrezje: javni naslov racunalnika in IPv6 iz istega /64 nista javna", () => {
    const v = { eth0: [{ family: "IPv6", address: "2a00:1:2:3::5" }, { family: "IPv4", address: "93.184.216.34" }] } as never;
    for (const x of ["2a00:1:2:3::99", "93.184.216.34", "::ffff:93.184.216.34"]) assert.equal(domaciNaslov(x, v), true, x);
    for (const x of ["2a00:1:2:4::5", "1.1.1.1"]) assert.equal(domaciNaslov(x, v), false, x);
  });

  it("sled klicev agenta ne gre v dnevnik naloge, sporocila ostanejo", () => {
    for (const v of ["    at handleResponse (/$bunfs/root/chunk.js:4:7695)", "    at /a/b.js:1:2", "  code: -32601,", "  data: undefined,"]) assert.match(v, SLED_NAPAKE);
    for (const v of ["Error: kvota je porabljena", "  at 10:30:00 start", "at a.js:1:2", "  data: { x: 1 }"]) assert.doesNotMatch(v, SLED_NAPAKE);
  });

  it("po ponovnem zagonu Line lastnik osirotelo nalogo preklice", async () => {
    const e = await okolje("osirotela");
    await e.dodeli("grok");
    e.acp[0]!.zapri?.();
    const n = (await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!;
    assert.deepEqual([n.stanje, n.ustavljiva], ["tece", true]);
    await ukazClaudeNalog(e.token, { ukaz: "preklici", id: n.id }, e.podatki, e.o);
    assert.equal((await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!.stanje, "preklicano");
  });

  it("posrednik za OpenCode: javna imena da; IP, druga vrata, prijavni strezniki in imena z zasebnim naslovom ne", async () => {
    const c = (x: string) => ciljJavni(`CONNECT ${x} HTTP/1.1`)?.gostitelj ?? null;
    assert.equal(c("API.openai.com:443"), "api.openai.com");
    for (const x of ["127.0.0.1:443", "localhost:443", "api.openai.com:80", "[::1]:443", "auth.openai.com:443", "oauth2.googleapis.com:443", "0x7f.1:443", "nas:443"]) assert.equal(c(x), null, x);
    for (const n of [["192.168.1.1"], ["1.1.1.1", "127.0.0.1"], [], ["2a00:1:2:3::99"]]) {
      const v = poveziJavno(async () => n.map((address) => ({ address, family: 4 })), (ip) => ip.startsWith("2a00:"))("domaci.example.com", 443);
      const napaka = await new Promise<Error>((r) => v.once("error", r));
      assert.match(napaka.message, /ni javen/);
    }
  });

  it("brez bwrap ostane grok v terminalu; brez prijave agent ne tece", async () => {
    const e = await okolje("brez", { bwrap: false });
    await e.dodeli("grok");
    assert.deepEqual([e.acp.length, e.terminal.length], [0, 1]);
    const p = await okolje("odjavljen", { prijava: false });
    await p.dodeli("opencode").catch(() => undefined);
    assert.equal(p.acp.length, 0);
    const n = (await stanjeClaudeNalog(p.token, p.podatki, p.o)).naloge[0];
    assert.notEqual(n?.stanje, "tece");
  });

  it("konec agenta brez porocila je napaka naloge, ne vecno »tece«", async () => {
    const e = await okolje("konec");
    await e.dodeli("opencode");
    e.acp[0]!.obKoncu!();
    for (let i = 0; i < 100; i++) {
      if ((await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]?.stanje === "napaka") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const n = (await stanjeClaudeNalog(e.token, e.podatki, e.o)).naloge[0]!;
    assert.deepEqual([n.stanje, n.razlog], ["napaka", "ozadje-konec"]);
    assert.ok(existsSync(e.projekt));
  });
});
