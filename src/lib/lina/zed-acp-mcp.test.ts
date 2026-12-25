import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { mostMcpAcp, spominAcp } from "./zed-acp-mcp.server.ts";
import { nastaviSpominNalog } from "./spomin-nalog.server.ts";

/** Pravi streznik MCP po stdio: zapise vsak zagon in vsak klic, izpise svoje okolje, na »umri« se konca. */
const STREZNIK = `
const fs = require("node:fs"); const dnevnik = process.argv[2]; fs.appendFileSync(dnevnik, "zagon " + process.cwd() + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (v) => {
  const s = JSON.parse(v); if (s.id === undefined) return;
  const r = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: s.id, result }) + "\\n");
  if (s.method === "initialize") return r({ protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "p", version: "1" } });
  if (s.method === "tools/list") return r({ tools: ["okolje", "umri", "napaka"].map((name) => ({ name, description: "opis " + name, inputSchema: { type: "object" } })) });
  fs.appendFileSync(dnevnik, "klic " + s.params.name + " " + JSON.stringify(s.params.arguments) + "\\n");
  if (s.params.name === "umri") process.exit(3);
  if (s.params.name === "napaka") return r({ isError: true, content: [{ type: "text", text: "slabo" }, { type: "image", data: "x" }] });
  r({ content: [{ type: "text", text: JSON.stringify(process.env) }] });
});`;
const vMapi = async (f: (d: string) => Promise<void>) => {
  const d = await realpath(await mkdtemp(path.join(tmpdir(), "zam-")));
  try {
    await f(d);
  } finally {
    await rm(d, { recursive: true, force: true });
  }
};

test("pravi streznik MCP: orodja, klic samo z odtisom prikazanega, omejeno okolje, delitev med pogovori, ponovni zagon po koncu", () => vMapi(async (d) => {
  const skripta = path.join(d, "s.cjs");
  const dnevnik = path.join(d, "dnevnik");
  await writeFile(skripta, STREZNIK);
  process.env.ZAM_SKRIVNOST = "ne-sme-ven";
  const m = mostMcpAcp();
  const s = { name: "Moj strežnik", command: process.execPath, args: [skripta, dnevnik], env: [{ name: "DODANO", value: "da" }] };
  try {
    const slab = { name: "ni", command: path.join(d, "ni-programa"), args: [], env: [] };
    const r = await m.orodja(d, [s, slab, { ...s }]);
    assert.deepEqual(r.orodja.slice(0, 3).map((o) => [o.streznik, o.ime, o.opis]), [["Moj-streznik", "okolje", "opis okolje"], ["Moj-streznik", "umri", "opis umri"], ["Moj-streznik", "napaka", "opis napaka"]]);
    assert.equal(r.orodja[3]!.streznik, "Moj-streznik-2");
    assert.equal(r.napake.length, 1);
    assert.match(r.napake[0]!, /^ni: /);
    const a = { q: "š" };
    const p = m.predogled("Moj-streznik", "okolje", a);
    assert.equal(p.popoln, true);
    assert.equal((await m.klic(d, "Moj-streznik", "okolje", { q: "drugo" }, p.odtis!)).ok, false);
    assert.doesNotMatch(await readFile(dnevnik, "utf8"), /klic/);
    const izid = await m.klic(d, "Moj-streznik", "okolje", a, p.odtis!);
    const okolje = JSON.parse(izid.besedilo) as Record<string, string>;
    assert.deepEqual([izid.ok, okolje.DODANO, okolje.ZAM_SKRIVNOST], [true, "da", undefined]);
    // drug pogovor v isti mapi uporabi isti proces
    const zagonov = async () => (await readFile(dnevnik, "utf8")).split("\n").filter((v) => v === `zagon ${d}`).length;
    const prej = await zagonov();
    await m.orodja(d, [s]);
    assert.equal(await zagonov(), prej);
    // spremenjena nastavitev istega imena v novem pogovoru ne preusmeri klicev starega pogovora
    const spremenjen = await m.orodja(d, [{ ...s, env: [{ name: "DODANO", value: "drugo" }] }]);
    assert.notEqual(spremenjen.orodja[0]!.streznik, "Moj-streznik");
    assert.equal((JSON.parse((await m.klic(d, "Moj-streznik", "okolje", a, p.odtis!)).besedilo) as Record<string, string>).DODANO, "da");
    const n = await m.klic(d, "Moj-streznik", "napaka", {}, m.predogled("Moj-streznik", "napaka", {}).odtis!);
    assert.equal(n.ok, false);
    assert.match(n.besedilo, /^slabo\n\[image: /);
    assert.equal((await m.klic(d, "Moj-streznik", "umri", {}, m.predogled("Moj-streznik", "umri", {}).odtis!)).ok, false);
    assert.equal((await m.klic(d, "Moj-streznik", "okolje", a, p.odtis!)).ok, true);
    // en zagon za spremenjeno nastavitev in en po koncu procesa
    assert.equal(await zagonov(), prej + 2);
  } finally {
    delete process.env.ZAM_SKRIVNOST;
    await m.zapri();
  }
}));

/** Streznik z zamudo: »pocasi« zapise ucinek po 500 ms, »slabo« vrne napako JSON-RPC, »obtici« ne odgovori; preklic zapise. */
const POCASEN = `
const fs = require("node:fs"); const dnevnik = process.argv[2]; const pisi = (v) => fs.appendFileSync(dnevnik, v + "\\n"); pisi("zagon " + process.pid);
if (process.argv[3] === "trdovraten") { process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); }
require("node:readline").createInterface({ input: process.stdin }).on("line", (v) => {
  const s = JSON.parse(v); if (s.method === "notifications/cancelled") return pisi("preklic"); if (s.id === undefined) return;
  if (process.argv[3] === "nem") return;
  const o = (x) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: s.id, ...x }) + "\\n");
  if (s.method === "initialize") return o({ result: { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "p", version: "1" } } });
  if (s.method === "tools/list") return o({ result: { tools: ["pocasi", "slabo", "obtici"].map((name) => ({ name, inputSchema: { type: "object" } })) } });
  if (s.params.name === "slabo") return o({ error: { code: -32602, message: "napacni argumenti" } });
  if (s.params.name === "obtici") return pisi("obtici");
  setTimeout(() => { pisi("ucinek"); o({ result: { content: [{ type: "text", text: "narejeno" }] } }); }, 500);
});`;
const pocakaj = async (f: () => Promise<boolean>, ms = 5000) => {
  for (const do_ = Date.now() + ms; Date.now() < do_; ) {
    if (await f()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
};
const zivPid = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

test("napaka enega klica ne podre hkratnega klica na istem strezniku; potek roka zavrze povezavo sele po koncu drugih", () => vMapi(async (d) => {
  const [skripta, dnevnik] = [path.join(d, "s.cjs"), path.join(d, "dnevnik")];
  await writeFile(skripta, POCASEN);
  const m = mostMcpAcp(700);
  const zagonov = async () => (await readFile(dnevnik, "utf8")).split("\n").filter((v) => v.startsWith("zagon")).length;
  const klic = (o: string, signal?: AbortSignal) => m.klic(d, "p", o, {}, m.predogled("p", o, {}).odtis!, signal);
  try {
    await m.orodja(d, [{ name: "p", command: process.execPath, args: [skripta, dnevnik], env: [] }]);
    const pocasi = klic("pocasi");
    const slabo = await klic("slabo");
    assert.deepEqual([slabo.ok, /napacni argumenti/.test(slabo.besedilo)], [false, true]);
    assert.equal((await m.klic(d, "p", "pocasi", {}, "napacen odtis")).ok, false);
    assert.deepEqual(await pocasi, { ok: true, besedilo: "narejeno" });
    assert.equal(await zagonov(), 1);
    // rok: »obtici« potece, ko drug klic se tece; ta se konca, naslednji klic dobi nov proces
    const obtici = klic("obtici");
    await new Promise((r) => setTimeout(r, 400));
    const drugi = klic("pocasi");
    assert.match((await obtici).besedilo, /omejitev/);
    assert.deepEqual(await drugi, { ok: true, besedilo: "narejeno" });
    assert.equal((await klic("pocasi")).ok, true);
    assert.equal(await zagonov(), 2);
    // stari proces je zaprt
    const pid = Number(/zagon (\d+)/.exec(await readFile(dnevnik, "utf8"))![1]);
    assert.ok(await pocakaj(async () => !zivPid(pid)));
    // preklic: streznik dobi obvestilo, ze preklicana poteza klica sploh ne poslje
    const k = new AbortController();
    const preklican = klic("obtici", k.signal);
    assert.ok(await pocakaj(async () => (await readFile(dnevnik, "utf8")).split("obtici").length === 3));
    k.abort();
    assert.equal((await preklican).ok, false);
    assert.ok(await pocakaj(async () => /preklic/.test(await readFile(dnevnik, "utf8"))));
    assert.equal((await klic("obtici", k.signal)).ok, false);
    assert.equal((await klic("pocasi")).ok, true);
    assert.deepEqual([(await readFile(dnevnik, "utf8")).split("obtici").length, await zagonov()], [3, 2]);
  } finally {
    await m.zapri();
  }
}));

test("zapri med povezovanjem nemega streznika konca takoj, po njem se nov ne zazene", () => vMapi(async (d) => {
  const [skripta, dnevnik] = [path.join(d, "s.cjs"), path.join(d, "dnevnik")];
  await writeFile(skripta, POCASEN);
  const m = mostMcpAcp();
  const s = { name: "p", command: process.execPath, args: [skripta, dnevnik, "nem"], env: [] };
  const orodja = m.orodja(d, [s]);
  assert.ok(await pocakaj(async () => /zagon/.test(await readFile(dnevnik, "utf8").catch(() => ""))));
  const t = Date.now();
  await m.zapri();
  assert.ok(Date.now() - t < 4000);
  assert.equal((await orodja).napake.length, 1);
  assert.equal(zivPid(Number(/zagon (\d+)/.exec(await readFile(dnevnik, "utf8"))![1])), false);
  assert.equal((await m.orodja(d, [s])).napake.length, 1);
  assert.equal((await readFile(dnevnik, "utf8")).split("zagon").length, 2);
}));

test("ukaz, ki ga ni, poteze ne zadrzi", () => vMapi(async (d) => {
  const m = mostMcpAcp();
  const t = Date.now();
  assert.equal((await m.orodja(d, [{ name: "ni", command: path.join(d, "ni"), args: [], env: [] }])).napake.length, 1);
  assert.ok(Date.now() - t < 2000);
  await m.zapri();
}));

test("signal agentu zapre tudi streznik, ki SIGTERM in konec vhoda prezre", { skip: process.platform === "win32" }, () => vMapi(async (d) => {
  const [skripta, dnevnik] = [path.join(d, "s.cjs"), path.join(d, "dnevnik")];
  await writeFile(skripta, POCASEN);
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    await rm(dnevnik, { force: true });
    const a = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", fileURLToPath(new URL("../../../scripts/lina-acp.mts", import.meta.url))], { env: { PATH: process.env.PATH, HOME: d, TMPDIR: d, LINA_DATA: path.join(d, "podatki") }, stdio: ["pipe", "pipe", "ignore"] });
    try {
      const konec = new Promise((r) => a.once("exit", r));
      const projekt = path.join(d, "projekt");
      await mkdir(projekt, { recursive: true });
      const poslji = (id: number, method: string, params: unknown) => a.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      let ven = "";
      a.stdout.on("data", (x) => (ven += String(x)));
      poslji(1, "initialize", { protocolVersion: 1, clientCapabilities: {} });
      poslji(2, "session/new", { cwd: projekt, mcpServers: [{ name: "p", command: process.execPath, args: [skripta, dnevnik, "trdovraten"], env: [] }] });
      assert.ok(await pocakaj(async () => /sessionId/.test(ven), 15_000), ven);
      poslji(3, "session/prompt", { sessionId: /"sessionId":"([^"]+)"/.exec(ven)![1], prompt: [{ type: "text", text: "a" }] });
      assert.ok(await pocakaj(async () => /zagon/.test(await readFile(dnevnik, "utf8").catch(() => "")), 15_000));
      const pid = Number(/zagon (\d+)/.exec(await readFile(dnevnik, "utf8"))![1]);
      a.kill(signal);
      await konec;
      const umrl = await pocakaj(async () => !zivPid(pid), 1000);
      if (!umrl) process.kill(pid, "SIGKILL");
      assert.ok(umrl, signal);
    } finally {
      a.kill("SIGKILL");
    }
  }
}));

test("spomin projekta prezivi pogovor, ostane pri svoji mapi, skrivnosti ne shrani in uposteva stikalo", () => vMapi(async (d) => {
  const s = spominAcp(d);
  const [a, b] = [path.join(d, "a"), path.join(d, "b")];
  await s.zapisi(a, { id: "z1", naloga: "Dodaj funkcijo vsota", razlaga: `Dodala sem vsota.\nAPI_KEY=sk-ant-api03-${"Ab1".repeat(20)}`, zapisane: ["cene.py"], nezapisane: ["x.py"] });
  const r = (await spominAcp(d).preberi(a, "nekaj povsem drugega")).join("\n");
  assert.match(r, /Dodaj funkcijo vsota/);
  assert.match(r, /Dodala sem vsota/);
  assert.match(r, /Datoteke: cene\.py/);
  assert.match(r, /Odprto: Ni zapisano: x\.py/);
  assert.doesNotMatch(r, /sk-ant/);
  assert.deepEqual(await s.preberi(b, "vsota"), []);
  await nastaviSpominNalog(false, d);
  assert.deepEqual(await s.preberi(a, "vsota"), []);
  await s.zapisi(a, { id: "z2", naloga: "SKRITO", razlaga: "SKRITO", zapisane: [], nezapisane: [] });
  await nastaviSpominNalog(true, d);
  assert.doesNotMatch((await s.preberi(a, "SKRITO")).join("\n"), /SKRITO/);
}));
