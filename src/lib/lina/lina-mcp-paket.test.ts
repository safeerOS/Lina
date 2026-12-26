/**
 * Lina MCP v namestitvi: svezenj lina-mcp.mjs (scripts/gradi-lina-mcp.mjs) tece iz mape zunaj repozitorija, brez node_modules.
 * LINA_PREIZKUS_LUPINA=/opt/Lina/lina-lupina pozene isti preizkus na Nodu iz lupine (samo branje namestitve).
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { builtinModules } from "node:module";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import ts from "typescript";
import { setupOwner } from "./auth.server.ts";
import { nastaviLinaMcpLastnik, stanjeLinaMcpLastnik, ustaviLinaMcp } from "./lina-mcp-izvedba.server.ts";
import { ORODJA_MCP } from "./lina-mcp.ts";
import { potVticniceMcp, preberiZetonMcp, zapisiZetonMcp } from "./lina-mcp.server.ts";
// @ts-expect-error - .mjs brez tipov
import { zgradiLinaAcp, zgradiLinaMcp } from "../../../scripts/gradi-lina-mcp.mjs";

const KOREN = path.resolve(import.meta.dirname, "..", "..", "..");
const beri = (p: string) => readFile(path.join(KOREN, p), "utf8");
const LUPINA = process.env.LINA_PREIZKUS_LUPINA;
let namestitev = "";
let svezenj = "";
const mape: string[] = [];
const zacasna = async () => { const m = await mkdtemp(path.join(tmpdir(), "lina-mcp-p-")); mape.push(m); return m; };
before(async () => {
  namestitev = await zacasna();
  svezenj = (await zgradiLinaMcp(namestitev)) as string;
});
after(async () => { ustaviLinaMcp(); for (const m of mape) await rm(m, { recursive: true, force: true }); });

/** Pozene svezenj kot odjemalec MCP, poslje zahteve eno za drugo in vrne odgovore; stdin se zapre ob koncu. */
async function odjemalec(podatki: string, zahteve: Array<[string, unknown?]>): Promise<any[]> {
  const otrok = spawn(LUPINA ?? process.execPath, [svezenj], { cwd: namestitev, env: { LINA_DATA: podatki, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "pipe"] });
  const rok = setTimeout(() => otrok.kill("SIGKILL"), 20_000);
  let napake = "";
  otrok.stderr.setEncoding("utf8").on("data", (k: string) => { napake += k; });
  const odgovori: any[] = [];
  let buf = "";
  let cakam: (() => void) | null = null;
  otrok.stdout.setEncoding("utf8").on("data", (k: string) => {
    buf += k;
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) { odgovori.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); cakam?.(); }
  });
  const konec = new Promise<void>((ok) => otrok.once("close", () => { cakam?.(); ok(); }));
  try {
    for (const [i, [method, params]] of zahteve.entries()) {
      const odg = new Promise<void>((ok) => { cakam = ok; });
      otrok.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: i + 1, method, params })}\n`);
      await odg;
      assert.equal(odgovori.length, i + 1, `${method}: ${napake}`);
    }
    return odgovori;
  } finally {
    otrok.kill("SIGKILL");
    await konec;
    clearTimeout(rok);
  }
}
const STANJE: [string, unknown] = ["tools/call", { name: "stanje_naloge", arguments: {} }];

it("svezenj uvaza samo vgrajene module Node in nima poti racunalnika, ki ga je zgradil", async () => {
  const koda = await readFile(svezenj, "utf8");
  const sf = ts.createSourceFile("s.mjs", koda, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const uvozi = new Set<string>();
  const obisci = (n: ts.Node): void => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) uvozi.add((n.moduleSpecifier as ts.StringLiteral).text);
    if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && /require$/.test(n.expression.text))) && n.arguments[0]) {
      const a = n.arguments[0];
      uvozi.add(ts.isStringLiteralLike(a) ? a.text : `(izraz) ${koda.slice(a.pos, a.end)}`);
    }
    ts.forEachChild(n, obisci);
  };
  obisci(sf);
  assert.ok(uvozi.size > 3);
  assert.deepEqual([...uvozi].filter((u) => !builtinModules.includes(u.replace(/^node:/, ""))), []);
  assert.ok(!koda.includes(KOREN));
});

it("pakiranje: gradnja, extraResources in preverbi v CI", async () => {
  assert.match((JSON.parse(await beri("package.json")) as { scripts: { postbuild: string } }).scripts.postbuild, /^node scripts\/gradi-lina-mcp\.mjs && /);
  const viri = (JSON.parse(await beri("lupina/package.json")) as { build: { extraResources: Array<{ from: string; to: string }> } }).build.extraResources;
  assert.ok(viri.some((v) => v.from === "../dist/lina-mcp.mjs" && v.to === "lina/lina-mcp.mjs"));
  const deb = await beri(".github/workflows/racunalnik.yml");
  assert.match(deb, /^ +grep -q 'resources\/lina\/lina-mcp\.mjs\$' vsebina-deb\.txt$/m);
  assert.match(deb, /"method":"tools\/list"\}' \\\n +\| ELECTRON_RUN_AS_NODE=1 .* "\$L" "\$X\/opt\/Lina\/resources\/lina\/lina-mcp\.mjs" \| grep -q '"posnetek_zaslona"'/);
  assert.match(await beri(".github/workflows/windows.yml"), /^ +test -f "\$R\/lina-mcp\.mjs"$/m);
});

// vticnica Line je samo na Linuxu (na Windows je stikalo onemogoceno z razlogom)
describe("svezenj proti Lini", { skip: process.platform === "win32" }, () => {
  async function lina() {
    const root = await zacasna();
    const token = await setupOwner("geslo-test-1234", root);
    return { root, token };
  }

  it("vklopljen MCP: odsifrira zeton, se prijavi, vrne orodja in izvede bralno orodje; izklopljen: napaka", async () => {
    const { root, token } = await lina();
    const izklopljen = await odjemalec(root, [STANJE]);
    assert.match(izklopljen[0].result.content[0].text, /ni vklopljen/);
    assert.equal((await nastaviLinaMcpLastnik(true, token, root, { dnevnik: () => undefined })).vklopljen, true);
    const [i, t, k] = await odjemalec(root, [["initialize", {}], ["tools/list"], STANJE]);
    assert.equal(i.result.serverInfo.name, "lina");
    assert.deepEqual(t.result.tools.map((o: { name: string }) => o.name), ORODJA_MCP.map((o) => o.name));
    assert.equal(k.result.structuredContent.koda, "ok");
    assert.match(k.result.content[0].text, /ustavi_vse: ne/);
  });

  it("napacen zeton: Lina ga zavrne in klic se ne izvede", async () => {
    const { root, token } = await lina();
    ustaviLinaMcp();
    assert.equal((await nastaviLinaMcpLastnik(true, token, root, { dnevnik: () => undefined })).vklopljen, true);
    const tuja = await zacasna();
    await zapisiZetonMcp(tuja, true); // veljaven zapis, a drug zeton in drug glavni kljuc
    assert.notEqual(await preberiZetonMcp(tuja), await preberiZetonMcp(root));
    await mkdir(path.dirname(potVticniceMcp(tuja)), { recursive: true });
    await symlink(potVticniceMcp(root), potVticniceMcp(tuja));
    const [k] = await odjemalec(tuja, [STANJE]);
    assert.equal(k.result.structuredContent.koda, "napaka");
    assert.match(k.result.content[0].text, /zavrnila/);
  });

  it("v namestitvi (streznik iz .output) vnos kaze na svezenj ob njem; brez datoteke na izvorno skripto", async () => {
    const { root, token } = await lina();
    ustaviLinaMcp();
    await nastaviLinaMcpLastnik(true, token, root, { dnevnik: () => undefined });
    const paket = await zacasna();
    const argumenti = async () => JSON.parse((await stanjeLinaMcpLastnik(token, root)).nastavitve!.claude).mcpServers.lina.args as string[];
    const prej = process.argv[1]!;
    process.argv[1] = path.join(paket, ".output", "server", "index.mjs");
    try {
      assert.equal((await argumenti()).at(-1), path.join(KOREN, "scripts", "lina-mcp.mts"));
      await writeFile(path.join(paket, "lina-mcp.mjs"), "");
      assert.deepEqual(await argumenti(), [path.join(paket, "lina-mcp.mjs")]);
    } finally {
      process.argv[1] = prej;
    }
  });
});

/** Poslje zahteve, po toliko vrsticah odgovora zapre vhod in vrne izpisane vrstice. Program, ki molci ali se ob koncu vhoda ne ustavi, po roku dobi SIGKILL in klic pade. */
async function tekAcp(program: string, dom: string, zahteve: unknown[], rokMs = 60_000): Promise<Array<{ id: number; result?: { protocolVersion?: number; sessionId?: string } }>> {
  const otrok = spawn(process.execPath, [program], { cwd: path.dirname(program), env: { PATH: process.env.PATH, HOME: dom, LINA_DATA: path.join(dom, ".lina") }, stdio: ["pipe", "pipe", "pipe"] });
  const rok = setTimeout(() => otrok.kill("SIGKILL"), rokMs);
  let izhod = "";
  const vrstice = () => izhod.split("\n").filter(Boolean);
  otrok.stdout.setEncoding("utf8").on("data", (k: string) => {
    izhod += k;
    if (vrstice().length >= zahteve.length) otrok.stdin.end();
  });
  const konec = new Promise<NodeJS.Signals | null>((r) => otrok.once("close", (_koda, signal) => r(signal)));
  otrok.stdin.write(zahteve.map((z) => `${JSON.stringify(z)}\n`).join(""));
  const signal = await konec;
  clearTimeout(rok);
  assert.equal(signal, null, `program se v ${rokMs} ms ni ustavil sam; vrstic: ${vrstice().length}`);
  return vrstice().map((v) => JSON.parse(v));
}

it("preizkus ACP ne obvisi: program, ki molci ali prezre konec vhoda, je po roku ustavljen in klic pade", async () => {
  const mapa = await zacasna();
  for (const odgovor of ["", `console.log("{}");`]) {
    const nem = path.join(mapa, "nem.mjs");
    await writeFile(nem, `${odgovor} setInterval(() => {}, 1000);`);
    await assert.rejects(tekAcp(nem, mapa, [{}], 1500), /ni ustavil sam/);
  }
});

it("Lina ACP (agent za Zed): svezenj tece zunaj repozitorija, brez node_modules; pakiranje ga vkljuci", async () => {
  const svezenj = (await zgradiLinaAcp(await zacasna())) as string;
  const dom = await realpath(await zacasna());
  await mkdir(path.join(dom, "Projekti", "a"), { recursive: true });
  await mkdir(path.join(dom, ".lina"), { recursive: true });
  const vrstice = await tekAcp(svezenj, dom, [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: 1 } },
    { jsonrpc: "2.0", id: 1, method: "session/new", params: { cwd: path.join(dom, "Projekti", "a"), mcpServers: [] } },
  ]);
  assert.equal(vrstice.find((v) => v.id === 0)?.result?.protocolVersion, 1);
  assert.match(vrstice.find((v) => v.id === 1)?.result?.sessionId ?? "", /^lina-/);
  const viri = (JSON.parse(await beri("lupina/package.json")) as { build: { extraResources: Array<{ from: string; to: string }> } }).build.extraResources;
  assert.ok(viri.some((v) => v.from === "../dist/lina-acp.mjs" && v.to === "lina/lina-acp.mjs"));
});
