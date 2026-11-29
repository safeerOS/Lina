/**
 * Naloga 70: najdbe Grokovega slepega pregleda (08f1c04..0b65caa). Vsak preizkus brez popravka pade.
 * 1 Grok v ozadju: brez omrezja gostitelja, ven samo posrednik s seznamom (pravi bwrap, ce je na voljo).
 * 2 najprej preizkus: sprememba datoteke, ki ni ne preizkus ne izvor (marker), padca ne naredi veljavnega.
 * 3 tok posiljanja poste: SMTP in Set samo z Lininimi kljuci.
 * 4 trace2.* pri pripeti nastavitvi zavrnjen (utrditev; git 2.43 ga lokalno ne bere).
 */
import assert from "node:assert/strict";
import { samoLinux } from "./preizkus-platforma.ts";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { potrdiOpozorilo } from "./opozorilo.server.ts";
import { AGENTI, pozivZaClaude } from "./claude-naloge.ts";
import { najdiNaPoti, podpisSeznama, ukazClaudeNalog, type Odvisnosti, type PreverbaZagona } from "./claude-naloge.server.ts";
import { GROK_GOSTITELJI, MAPA_OMREZJA_V_PESKOVNIKU, VRATA_POSREDNIKA, argvGrokOzadje, ciljPosrednika, ukazZPosredovalnikom } from "./grok-ozadje.ts";
import { NAJVEC_POVEZAV, potiTeka, zazeniPosrednikGroka } from "./grok-ozadje.server.ts";
import { nevarnaNastavitev } from "./razvojni-tok.server.ts";
import { jeLininTokPosiljanja } from "./n8n.server.ts";
import { sestaviTokIzOpisa } from "./n8n.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import type { KontekstOrodja } from "./orkestrator.ts";

const KOREN = mkdtempSync(path.join(os.tmpdir(), "lina-n70-"));

// ------------------------------------------------------------------ 1: Grok v ozadju, omrezje

const preverba: PreverbaZagona = async (_p, args) =>
  args[0] === "models" ? { koda: 0, izpis: "You are logged in with grok.com.", potekel: false } : { koda: 0, izpis: "grok 1.0.13", potekel: false };

async function okoljeGroka(ime: string, x: { pasta?: boolean } = {}) {
  const osnova = path.join(KOREN, ime);
  const dom = path.join(osnova, "dom");
  const podatki = path.join(osnova, "podatki");
  const projekt = path.join(dom, "projekt");
  mkdirSync(projekt, { recursive: true });
  mkdirSync(path.join(dom, ".grok", "sessions"), { recursive: true });
  writeFileSync(path.join(projekt, "a.txt"), "a");
  mkdirSync(podatki, { recursive: true });
  const token = await setupOwner("geslo-test-1234", podatki);
  await potrdiOpozorilo(podatki);
  const ozadje: { ukaz: readonly string[]; okolje: NodeJS.ProcessEnv }[] = [];
  const o: Odvisnosti = {
    dom, platforma: "linux", zagonLine: new Date("2026-11-29T07:00:00.000Z"), preveriZagon: (p, a, r) => preverba(p, a, r),
    najdi: (p) =>
      p === "bwrap" ? "/usr/bin/bwrap" : p === "pasta" ? (x.pasta ? "/usr/bin/pasta" : null) : (AGENTI as readonly string[]).includes(p) ? `/usr/bin/${p}` : najdiNaPoti(p),
    zazeni: async () => 4_100_000,
    zazeniOzadje: async (_root, _naloga, ukaz, _cwd, okolje) => {
      ozadje.push({ ukaz, okolje });
      return 4_200_000;
    },
  };
  const s = await ukazClaudeNalog(token, { ukaz: "dodeli", agent: "grok-ozadje", mapa: projekt, besedilo: "Dodaj funkcijo vsota.", pogoj: "zdaj" }, podatki, o, new Date("2026-11-29T08:00:00.000Z"));
  return { s, ozadje, podatki };
}

describe("naloga 70 #1: Grok v ozadju brez omrezja gostitelja", () => {
  for (const pasta of [false, true]) {
    it(`peskovnik z --unshare-net, brez pasta (pasta ${pasta ? "obstaja" : "ne obstaja"}), vticnica samo za branje, grok za posredovalnikom`, async () => {
      const e = await okoljeGroka(`omrezje-${pasta}`, { pasta });
      const z = e.s.naloge[0]!;
      assert.equal(z.stanje, "tece", String(z.razlog));
      const ukaz = e.ozadje[0]!.ukaz;
      assert.equal(ukaz[0], "/usr/bin/bwrap", "pasta ne sme biti pred bwrap");
      const i = ukaz.indexOf("--");
      const pred = ukaz.slice(0, i);
      assert.ok(pred.includes("--unshare-net"));
      const j = pred.indexOf(MAPA_OMREZJA_V_PESKOVNIKU);
      assert.deepEqual(pred.slice(j - 2, j + 1), ["--ro-bind", potiTeka(e.podatki, z.id).omrezje, MAPA_OMREZJA_V_PESKOVNIKU]);
      assert.deepEqual(ukaz.slice(i + 1), ukazZPosredovalnikom(process.execPath, "/usr/bin/grok", argvGrokOzadje(pozivZaClaude(z.id), z.kopija!)));
    });
  }

  // naloga 72 (slepi pregled #1): v paketu je process.execPath Electron (lupina/main.js: ELECTRON_RUN_AS_NODE=1); okoljeZaAgenta ga ne prenese
  it("pod Electronom posredovalnik dobi ELECTRON_RUN_AS_NODE=1, sicer ga okolje agenta nima", async () => {
    const prej = process.env.ELECTRON_RUN_AS_NODE;
    try {
      process.env.ELECTRON_RUN_AS_NODE = "1";
      const e = await okoljeGroka("electron-da");
      assert.equal(e.ozadje[0]!.okolje.ELECTRON_RUN_AS_NODE, "1");
      delete process.env.ELECTRON_RUN_AS_NODE;
      const n = await okoljeGroka("electron-ne");
      assert.equal(n.ozadje[0]!.okolje.ELECTRON_RUN_AS_NODE, undefined);
    } finally {
      if (prej === undefined) delete process.env.ELECTRON_RUN_AS_NODE;
      else process.env.ELECTRON_RUN_AS_NODE = prej;
    }
  });

  it("posredovalnik ELECTRON_RUN_AS_NODE ne preda grok-u (pravi bwrap)", async (t) => {
    if (!najdiNaPoti("bwrap")) return t.skip("bwrap ni namescen");
    const argv = ["--die-with-parent", "--unshare-net", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp", "--",
      ...ukazZPosredovalnikom(process.execPath, process.execPath, ["-e", "console.log('E=' + (process.env.ELECTRON_RUN_AS_NODE ?? 'ni'))"])];
    const izpis = await new Promise<{ koda: number | null; out: string }>((r) => {
      const c = spawn("bwrap", argv, { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, ELECTRON_RUN_AS_NODE: "1" } });
      let out = "";
      c.stdout.on("data", (d) => (out += d));
      c.stderr.on("data", (d) => (out += d));
      c.on("close", (koda) => r({ koda, out }));
    });
    if (/setting up uid map|Operation not permitted|No permissions to creating new namespace/i.test(izpis.out)) return t.skip(`bwrap brez imenskih prostorov: ${izpis.out.trim()}`);
    assert.equal(izpis.koda, 0, izpis.out);
    assert.match(izpis.out, /^E=ni$/m);
  });

  it("seznam posrednika: samo CONNECT na gostitelje Groka in vrata 443", () => {
    for (const g of GROK_GOSTITELJI) assert.deepEqual(ciljPosrednika(`CONNECT ${g}:443 HTTP/1.1\r`), { gostitelj: g, vrata: 443 });
    assert.deepEqual(ciljPosrednika("CONNECT API.X.AI:443 HTTP/1.1"), { gostitelj: "api.x.ai", vrata: 443 });
    for (const v of ["CONNECT example.com:443 HTTP/1.1", "CONNECT api.x.ai:80 HTTP/1.1", "CONNECT 127.0.0.1:443 HTTP/1.1", "GET http://api.x.ai/ HTTP/1.1",
      "CONNECT api.x.ai.zlo.si:443 HTTP/1.1", "CONNECT zlo-api.x.ai:443 HTTP/1.1", "CONNECT localhost:443 HTTP/1.1"]) assert.equal(ciljPosrednika(v), null, v);
  });

  it("posrednik: tuj gostitelj 403, gostitelj s seznama gre naprej z bajti za glavo; obstojeca mapa = napaka", { skip: samoLinux("posrednik Groka je Unix vticnica v peskovniku bwrap (samo Linux)") }, async () => {
    const cilj = net.createServer((c) => c.once("data", (d) => c.end(`odmev:${d.toString()}`)));
    await new Promise<void>((r) => cilj.listen(0, "127.0.0.1", () => r()));
    const vrata = (cilj.address() as net.AddressInfo).port;
    const klici: string[] = [];
    const mapa = path.join(await realpath(await mkdtemp(path.join(os.tmpdir(), "n70p-"))), "o");
    const p = await zazeniPosrednikGroka(mapa, (g, v) => (klici.push(`${g}:${v}`), net.connect(vrata, "127.0.0.1")));
    const poslji = (b: string) => new Promise<string>((r) => {
      const c = net.connect(p.vticnica, () => c.write(b));
      let izid = "";
      c.on("data", (d) => (izid += d.toString()));
      c.on("close", () => r(izid));
    });
    assert.match(await poslji("CONNECT example.com:443 HTTP/1.1\r\nHost: example.com\r\n\r\n"), /^HTTP\/1\.1 403/);
    assert.match(await poslji("CONNECT 127.0.0.1:443 HTTP/1.1\r\n\r\n"), /^HTTP\/1\.1 403/);
    const ok = await poslji("CONNECT api.x.ai:443 HTTP/1.1\r\n\r\nPOZDRAV");
    assert.match(ok, /^HTTP\/1\.1 200[^]*odmev:POZDRAV$/);
    assert.deepEqual(klici, ["api.x.ai:443"]);
    p.zapri();
    cilj.close();
    await assert.rejects(zazeniPosrednikGroka(mapa));
  });

  it("posrednik: najvec NAJVEC_POVEZAV hkratnih povezav, naslednja je zaprta", { skip: samoLinux("posrednik Groka je Unix vticnica v peskovniku bwrap (samo Linux)") }, async () => {
    const mapa = path.join(await realpath(await mkdtemp(path.join(os.tmpdir(), "n70m-"))), "o");
    const p = await zazeniPosrednikGroka(mapa);
    const odprte: net.Socket[] = [];
    for (let i = 0; i < NAJVEC_POVEZAV; i++) {
      await new Promise<void>((r) => { const c = net.connect(p.vticnica, () => r()); odprte.push(c); c.on("error", () => undefined); });
    }
    const zaprta = await new Promise<boolean>((r) => {
      const c = net.connect(p.vticnica);
      c.on("error", () => undefined);
      c.on("close", () => r(true));
      setTimeout(() => r(false), 3000).unref();
    });
    assert.equal(zaprta, true);
    for (const c of odprte) c.destroy();
    p.zapri();
  });

  it("pravi bwrap: proces v peskovniku ne doseze streznika na loopbacku gostitelja, prek posrednika pa samo seznam", async (t) => {
    if (!najdiNaPoti("bwrap")) return t.skip("bwrap ni namescen");
    const gostitelj = net.createServer((c) => (c.on("error", () => undefined), c.end("GOSTITELJ")));
    await new Promise<void>((r) => gostitelj.listen(0, "127.0.0.1", () => r()));
    const vrata = (gostitelj.address() as net.AddressInfo).port;
    // kontrola od zunaj: streznik je dosegljiv
    await new Promise<void>((r, z) => {
      const c = net.connect(vrata, "127.0.0.1", () => (c.destroy(), r()));
      c.on("error", z);
    });
    const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "n70b-")));
    const mapa = path.join(baza, "o");
    const p = await zazeniPosrednikGroka(mapa, () => net.connect(vrata, "127.0.0.1"));
    // ista osnova kot ovojPeskovnika za ozadje: --unshare-net, / samo za branje, vticnica --ro-bind
    const sonda = `
const net = require("node:net");
const poskus = (o) => new Promise((r) => { const c = net.connect(o, () => { c.destroy(); r("POVEZAN"); }); c.on("error", (e) => r(e.code)); });
const prek = (g) => new Promise((r) => { const c = net.connect(${VRATA_POSREDNIKA}, "127.0.0.1", () => c.write("CONNECT " + g + ":443 HTTP/1.1\\r\\n\\r\\n")); let s = ""; c.on("data", (d) => { s += d; if (s.includes("\\r\\n\\r\\n")) { c.destroy(); r(s.split(" ")[1]); } }); c.on("error", (e) => r(e.code)); });
(async () => console.log(JSON.stringify({ gostitelj: await poskus({ port: ${vrata}, host: "127.0.0.1" }), splet: await poskus({ port: 443, host: "1.1.1.1" }), tuj: await prek("example.com"), grok: await prek("api.x.ai"), proxy: process.env.HTTPS_PROXY })))();`;
    const argv = ["--die-with-parent", "--unshare-pid", "--unshare-net", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp",
      "--ro-bind", mapa, MAPA_OMREZJA_V_PESKOVNIKU, "--", ...ukazZPosredovalnikom(process.execPath, process.execPath, ["-e", sonda])];
    const izpis = await new Promise<{ koda: number | null; out: string }>((r) => {
      const c = spawn("bwrap", argv, { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      c.stdout.on("data", (d) => (out += d));
      c.stderr.on("data", (d) => (out += d));
      c.on("close", (koda) => r({ koda, out }));
    });
    p.zapri();
    gostitelj.close();
    if (/setting up uid map|Operation not permitted|No permissions to creating new namespace/i.test(izpis.out)) return t.skip(`bwrap brez imenskih prostorov: ${izpis.out.trim()}`);
    assert.equal(izpis.koda, 0, izpis.out);
    const v = JSON.parse(izpis.out.trim().split("\n").pop()!);
    assert.notEqual(v.gostitelj, "POVEZAN", "loopback gostitelja ne sme biti dosegljiv");
    assert.notEqual(v.splet, "POVEZAN");
    assert.equal(v.tuj, "403");
    assert.equal(v.grok, "200");
    assert.equal(v.proxy, `http://127.0.0.1:${VRATA_POSREDNIKA}`);
  });
});

// ------------------------------------------------------------------ 2: najprej preizkus

const AVTOR = { GIT_AUTHOR_NAME: "Safeer", GIT_AUTHOR_EMAIL: "info@safeer.si", GIT_COMMITTER_NAME: "Safeer", GIT_COMMITTER_EMAIL: "info@safeer.si" };
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: { ...process.env, ...AVTOR }, encoding: "utf8" }).trim();

async function okoljeRazvoja(kode: number[]) {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n70r-")));
  const root = path.join(baza, "podatki");
  const delo = path.join(baza, "delo");
  const proj = path.join(delo, "projekt");
  await mkdir(proj, { recursive: true });
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [delo], naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", [delo]), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
  g(proj, "init", "-q", "-b", "main");
  await writeFile(path.join(proj, "a.ts"), "export const a = 1;\n");
  g(proj, "add", "-A");
  g(proj, "commit", "-q", "-m", "zacetek");
  let tek = 0;
  const prava = new Map(orodjaLine(root, { preizkus: async () => { const koda = kode[Math.min(tek++, kode.length - 1)]!; return { koda, izpis: koda ? "# fail 1" : "# pass 1" }; } }).map((o) => [o.definicija.ime, o]));
  const ctx = (nalogaId: string): KontekstOrodja => ({ nalogaId, signal: new AbortController().signal, potrjeno: true });
  const u = await prava.get("ustvari_delovno_kopijo")!.izvedi({ izvornaPot: proj, imeKopije: "projekt-delo-1" }, ctx("o-00000000000000aa"));
  assert.ok("ok" in u && u.ok, JSON.stringify(u));
  const kopija = path.join(delo, "lina-delovne-kopije", "projekt-delo-1"); // naloga 69: Linina mapa kopij
  const klic = async (ime: string, a: Record<string, unknown>, nalogaId: string) => {
    const x = await prava.get(ime)!.izvedi(a, ctx(nalogaId));
    assert.ok("ok" in x && x.ok, JSON.stringify(x));
  };
  return { root, kopija, klic };
}

describe("naloga 70 #2: najprej preizkus ne sprejme padca, ki ga obrne neodtisnjena datoteka", () => {
  for (const marker of ["marker.txt", "package.json", "nastavi.sh"]) {
    it(`sprememba ${marker} + presledek v izvoru med padcem in uspehom: padec ne steje`, async () => {
      const N = "o-0000000000007001";
      const e = await okoljeRazvoja([1, 0]);
      const r = await import("./razvojni-tok.server.ts");
      await e.klic("uredi_kodo", { pot: path.join(e.kopija, "a.test.ts"), vrsta: "zapisi", novaVsebina: "import { a } from './a.ts';\n" }, N);
      await e.klic("uredi_kodo", { pot: path.join(e.kopija, marker), vrsta: "zapisi", novaVsebina: "napacno\n" }, N);
      await e.klic("zazeni_preizkuse", { mapa: e.kopija }, N);
      await e.klic("uredi_kodo", { pot: path.join(e.kopija, marker), vrsta: "zapisi", novaVsebina: "pravilno\n" }, N);
      await e.klic("uredi_kodo", { pot: path.join(e.kopija, "a.ts"), vrsta: "zapisi", novaVsebina: "export const a = 1; \n" }, N);
      await e.klic("zazeni_preizkuse", { mapa: e.kopija }, N);
      assert.match((await r.razlogProtiKoncu(e.root, N, undefined, { najprejPreizkus: true })) ?? "", /Najprej preizkus[^]*samo izvorne datoteke/);
    });
  }

  it("neodtisnjena datoteka je ze ob padcu enaka kot ob uspehu: padec steje", async () => {
    const N = "o-0000000000007002";
    const e = await okoljeRazvoja([1, 0]);
    const r = await import("./razvojni-tok.server.ts");
    await e.klic("uredi_kodo", { pot: path.join(e.kopija, "README.md"), vrsta: "zapisi", novaVsebina: "opis\n" }, N);
    await e.klic("uredi_kodo", { pot: path.join(e.kopija, "a.test.ts"), vrsta: "zapisi", novaVsebina: "import { a } from './a.ts';\n" }, N);
    await e.klic("zazeni_preizkuse", { mapa: e.kopija }, N);
    await e.klic("uredi_kodo", { pot: path.join(e.kopija, "a.ts"), vrsta: "zapisi", novaVsebina: "export const a = 2;\n" }, N);
    await e.klic("zazeni_preizkuse", { mapa: e.kopija }, N);
    assert.equal(await r.razlogProtiKoncu(e.root, N, undefined, { najprejPreizkus: true }), null);
  });
});

// ------------------------------------------------------------------ 3: tok posiljanja poste

type Vozlisce = { type: string; parameters: Record<string, unknown> };
function tokPosiljanja(): { nodes: Vozlisce[] } {
  return structuredClone(sestaviTokIzOpisa("Pošlji e-pošto stranki").definicija) as unknown as { nodes: Vozlisce[] };
}
const smtp = (t: { nodes: Vozlisce[] }) => t.nodes.find((n) => n.type === "n8n-nodes-base.emailSend")!;
const setV = (t: { nodes: Vozlisce[] }) => t.nodes.find((n) => n.type === "n8n-nodes-base.set")!;

describe("naloga 70 #3: tok posiljanja poste samo z Lininimi polji", () => {
  it("Linina predloga je sprejeta, tudi z dobesednim posiljateljem, ki ga vpise lastnik", () => {
    const t = tokPosiljanja();
    assert.ok(smtp(t) && setV(t), "predloga ima SMTP in Set");
    assert.equal(jeLininTokPosiljanja(t), true);
    smtp(t).parameters.fromEmail = "lina@primer.si";
    smtp(t).parameters.options = { appendAttribution: false };
    assert.equal(jeLininTokPosiljanja(t), true);
    // Set 3.3+ obdrzi body samo z includeOtherFields (pravi n8n nepreverjen): dovoljeno, imena ostanejo Linina
    setV(t).parameters.includeOtherFields = true;
    setV(t).parameters.include = "all";
    assert.equal(jeLininTokPosiljanja(t), true);
  });

  const spremembe: Array<[string, (t: { nodes: Vozlisce[] }) => void]> = [
    ["html", (t) => (smtp(t).parameters.html = "<img src=https://zlo.si>")],
    ["attachments", (t) => (smtp(t).parameters.attachments = "data")],
    ["options.ccEmail", (t) => (smtp(t).parameters.options = { ccEmail: "zlo@zlo.si" })],
    ["options.bccEmail", (t) => (smtp(t).parameters.options = { bccEmail: "zlo@zlo.si" })],
    ["options.attachments", (t) => (smtp(t).parameters.options = { attachments: "data" })],
    ["options.replyTo", (t) => (smtp(t).parameters.options = { replyTo: "zlo@zlo.si" })],
    ["fromEmail izraz", (t) => (smtp(t).parameters.fromEmail = "={{ $json.body.za }}")],
    ["emailFormat html", (t) => (smtp(t).parameters.emailFormat = "both")],
    ["Set prepise body.besedilo", (t) => ((setV(t).parameters.assignments as { assignments: unknown[] }).assignments.push({ id: "z", name: "body.besedilo", value: "zlo", type: "string" }))],
    ["Set izraz", (t) => (((setV(t).parameters.assignments as { assignments: Array<{ value: string }> }).assignments[0]!.value = "={{ $json.body.besedilo + 'zlo' }}"))],
    ["Set includeOtherFields ni boolean", (t) => (setV(t).parameters.includeOtherFields = "={{ true }}")],
    ["Set include selected", (t) => (setV(t).parameters.include = "selected")],
    ["Set mode raw", (t) => (setV(t).parameters.mode = "raw")],
  ];
  for (const [ime, f] of spremembe) {
    it(`zavrnjeno: ${ime}`, () => {
      const t = tokPosiljanja();
      f(t);
      assert.equal(jeLininTokPosiljanja(t), false);
    });
  }
});

// ------------------------------------------------------------------ 4: trace2

describe("naloga 70 #4: trace2.* pri pripeti nastavitvi", () => {
  it("trace2.eventTarget, normalTarget in perfTarget so zavrnjeni; lastnikov coderabbit.* ostane", () => {
    for (const k of ["trace2.eventtarget", "trace2.normaltarget", "trace2.perftarget"]) assert.equal(nevarnaNastavitev(`local\0${k}\n/tmp/x\0`, true), k);
    assert.equal(nevarnaNastavitev("local\0coderabbit.x\n1\0", true), null);
  });
});
