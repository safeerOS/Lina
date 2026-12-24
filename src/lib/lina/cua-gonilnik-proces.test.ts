/** Vezava gonilnika oken na proces, ki ga je zagnala Lina. Gonilnik je lazna skripta node; pravi gonilnik in pravi zaslon tu nista preizkusena. */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { odpriGonilnik as odpriPravi, type Gonilnik } from "./cua-gonilnik-proces.server.ts";

const mapa = fs.mkdtempSync(path.join(os.tmpdir(), "lazni-gonilnik-"));
const cilji: ChildProcess[] = [];
let stevec = 0; // vsak lazni gonilnik ima svojo datoteko in svoj zapis
// vsak odprt gonilnik se ob koncu zapre, tudi ce preizkus pade prej: sicer padli preizkus obvisi do roka
const odprti: Gonilnik[] = [];
const odpriGonilnik: typeof odpriPravi = async (o) => {
	const g = await odpriPravi(o);
	odprti.push(g);
	return g;
};
after(async () => {
	await Promise.all(odprti.map((g) => g.zapri()));
	for (const c of cilji) c.kill("SIGKILL");
	fs.rmSync(mapa, { recursive: true, force: true });
});

/** Nacin "glasen" pise na stderr blokirajoce (writeSync), kot program v Rustu: node sam bi izpis zadrzal v pomnilniku in ne bi obstal. */
/** Lazni gonilnik: zapise svoje argumente, okolje in prejete zahteve v <ime>.json, nato se vede po nacinu. */
function lazni(nacin: string): { program: string; zapis: () => { argv: string[]; env: Record<string, string>; pid: number; vnuk?: number; zahteve: { method: string; params?: { name?: string; arguments?: unknown } }[] } } {
	const program = path.join(mapa, `gonilnik-${nacin}-${stevec++}.cjs`) // .cjs: zacasna mapa je lahko pod package.json z "type": "module";
	const dnevnik = `${program}.json`;
	fs.writeFileSync(
		program,
		`#!/usr/bin/env node
const fs = require("node:fs");
const nacin = ${JSON.stringify(nacin)}, stanje = { argv: process.argv.slice(2), env: process.env, pid: process.pid, zahteve: [] };
if (nacin === "zaklene-dom") { fs.mkdirSync(process.env.HOME + "/a"); fs.writeFileSync(process.env.HOME + "/a/f", ""); fs.chmodSync(process.env.HOME + "/a", 0o500); }
if (nacin === "vnuk") stanje.vnuk = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: ["ignore", "inherit", "inherit"] }).pid;
if (nacin === "poplava") { process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); }
const shrani = () => fs.writeFileSync(${JSON.stringify(dnevnik)}, JSON.stringify(stanje));
shrani();
if (nacin === "trmast") { process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); } // prezre SIGTERM in zaprt stdin
const poslji = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
let buf = "";
process.stdin.on("data", (k) => {
	buf += k;
	for (let i; (i = buf.indexOf("\\n")) >= 0; ) {
		const z = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
		stanje.zahteve.push(z); shrani();
		if (z.id === undefined) continue;
		if (z.method === "initialize") poslji(z.id, { serverInfo: { name: "lazni" } });
		else if (z.method === "tools/list") poslji(z.id, { tools: nacin === "vec-orodij" ? [{ name: "computer" }, { name: "run_script" }] : nacin === "brez-orodij" ? [] : [{ name: "computer" }] });
		else if (nacin === "molk" || nacin === "trmast") {}
		else if (nacin === "null-vrstica") { process.stdout.write("null\\n"); poslji(z.id, { content: [{ type: "text", text: "po null" }] }); }
		else if (nacin === "cudna-napaka") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: z.id, error: { message: { toString: 1, valueOf: 1 } } }) + "\\n");
		else if (nacin === "poplava") process.stdout.write("A".repeat(5 * 1024 * 1024));
		else if (nacin === "umre") process.exit(3);
		else if (nacin === "glasen") { fs.writeSync(2, Buffer.alloc(300 * 1024)); poslji(z.id, { content: [{ type: "text", text: "po hrupu" }] }); }
		else if (nacin === "slika") poslji(z.id, { content: [{ type: "image", data: "A".repeat(1024 * 1024) }] });
		else poslji(z.id, { content: [{ type: "text", text: JSON.stringify(z.params.arguments) }] });
	}
});
`,
		{ mode: 0o700 },
	);
	return { program, zapis: () => JSON.parse(fs.readFileSync(dnevnik, "utf8")) };
}

function cilj(): ChildProcess {
	const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
	cilji.push(c);
	return c;
}
const zivi = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
const pocakaj = async (pogoj: () => boolean, ms = 3000) => {
	for (const do_ = Date.now() + ms; Date.now() < do_; ) {
		if (pogoj()) return true;
		await new Promise((r) => setTimeout(r, 20));
	}
	return pogoj();
};

test("gonilnik dobi tocno »mcp --pid N«, svez dom in okolje brez tujih spremenljivk; klic computer pride skozi", async () => {
	const l = lazni("ok"), c = cilj();
	process.env.LINA_SKRIVNOST_TEST = "ne-sme-do-gonilnika";
	const g = await odpriGonilnik({ program: l.program, cilj: c });
	try {
		const z = l.zapis();
		assert.deepEqual(z.argv, ["mcp", "--pid", String(c.pid)]);
		assert.equal(z.env.LINA_SKRIVNOST_TEST, undefined);
		assert.equal(z.env.DO_NOT_TRACK, "1");
		assert.equal(z.env.CUA_DRIVER_DISABLE_RUN_SCRIPT, "1");
		assert.notEqual(z.env.HOME, process.env.HOME);
		assert.equal(z.env.HOME, z.env.CUA_DRIVER_RS_HOME);
		assert.equal(fs.statSync(z.env.HOME!).mode & 0o777, 0o700);
		const izid = (await g.klic({ view: "tree" })) as { content: { text: string }[] };
		assert.equal(izid.content[0]!.text, '{"view":"tree"}');
		await g.zapri();
		assert.equal(zivi(z.pid), false);
		assert.equal(fs.existsSync(z.env.HOME!), false);
		assert.equal(zivi(c.pid!), true); // zaprtje gonilnika ne ubije uporabnikovega programa
	} finally {
		delete process.env.LINA_SKRIVNOST_TEST;
		await g.zapri();
	}
});

test("cilj mora biti ziv proces, ki ga je zagnala Lina, in ne Lina sama", async () => {
	const l = lazni("ok");
	const mrtev = cilj();
	mrtev.kill("SIGKILL");
	await pocakaj(() => mrtev.exitCode !== null || mrtev.signalCode !== null);
	await assert.rejects(odpriGonilnik({ program: l.program, cilj: mrtev }), /ne tece/);
	for (const pid of [process.pid, process.ppid, 1, undefined]) {
		await assert.rejects(odpriGonilnik({ program: l.program, cilj: { pid, exitCode: null, signalCode: null, once() {}, off() {} } as unknown as ChildProcess }), /ni dovoljen|ne tece/, String(pid));
	}
	const tuj = cilj();
	await assert.rejects(
		odpriGonilnik({ program: l.program, cilj: { pid: tuj.pid, exitCode: null, signalCode: null, once() {}, off() {} } as unknown as ChildProcess }),
		/proces, ki ga je zagnala Lina/,
	);
	await assert.rejects(odpriGonilnik({ program: "gonilnik", cilj: cilj() }), /absolutn/);
	assert.equal(fs.existsSync(`${l.program}.json`), false); // do zagona gonilnika ni prislo
});

test("gonilnik, ki ponuja kaj drugega kot samo computer, se zapre in zavrne", async () => {
	for (const nacin of ["vec-orodij", "brez-orodij"]) {
		const l = lazni(nacin);
		await assert.rejects(odpriGonilnik({ program: l.program, cilj: cilj() }), /samo orodja computer/, nacin);
		assert.equal(await pocakaj(() => !zivi(l.zapis().pid)), true, nacin);
		assert.equal(fs.existsSync(l.zapis().env.HOME!), false, nacin);
	}
});

test("neveljavni argumenti do gonilnika ne pridejo", async () => {
	const l = lazni("ok");
	const g = await odpriGonilnik({ program: l.program, cilj: cilj() });
	try {
		await assert.rejects(g.klic("niz" as unknown as Record<string, unknown>), /Neveljavna zahteva/);
		await assert.rejects(g.klic({ query: "x".repeat(70_000) }), /prevelik/);
		assert.deepEqual(l.zapis().zahteve.filter((z) => z.method === "tools/call"), []);
	} finally {
		await g.zapri();
	}
});

test("hrup na stderr in velik posnetek zaslona ne ustavita klica", { timeout: 30_000 }, async () => {
	for (const [nacin, preveri] of [["glasen", (i: { content: { text?: string; data?: string }[] }) => i.content[0]!.text === "po hrupu"], ["slika", (i: { content: { data?: string }[] }) => i.content[0]!.data!.length === 1024 * 1024]] as const) {
		const g = await odpriGonilnik({ program: lazni(nacin).program, cilj: cilj(), rokMs: 4000 });
		try {
			assert.equal(preveri((await g.klic({ view: "image" })) as never), true, nacin);
		} finally {
			await g.zapri();
		}
	}
});

test("rok klica potece; gonilnik, ki se konca sredi klica, ne sesuje Line; trmast gonilnik je po zaprtju mrtev", { timeout: 30_000 }, async () => {
	const molk = lazni("molk");
	const g1 = await odpriGonilnik({ program: molk.program, cilj: cilj(), rokMs: 1500 });
	await assert.rejects(g1.klic({ view: "tree" }), /Casovna omejitev/);
	await g1.zapri();

	const umre = lazni("umre");
	const g2 = await odpriGonilnik({ program: umre.program, cilj: cilj(), rokMs: 2000 });
	await assert.rejects(g2.klic({ view: "tree" }), /koncal/);
	await assert.rejects(g2.klic({ view: "tree" }), /zaprt|koncal|ni povezan/); // klic po izhodu je zavrnjen, ne neujeta napaka
	await g2.zapri();
	assert.equal(fs.existsSync(umre.zapis().env.HOME!), false);

	const trmast = lazni("trmast");
	const g3 = await odpriGonilnik({ program: trmast.program, cilj: cilj(), rokMs: 1500 });
	const pid = trmast.zapis().pid;
	await g3.zapri();
	assert.equal(zivi(pid), false);
	await g3.zapri(); // drugo zaprtje je brez ucinka
});

test("ko se uporabnikov program konca, se gonilnik zapre sam", async () => {
	const l = lazni("ok"), c = cilj();
	const g = await odpriGonilnik({ program: l.program, cilj: c });
	const z = l.zapis();
	c.kill("SIGKILL");
	assert.equal(await pocakaj(() => !zivi(z.pid)), true);
	assert.equal(await pocakaj(() => !fs.existsSync(z.env.HOME!)), true);
	await assert.rejects(g.klic({ view: "tree" }), /zaprt/);
});

// Najdbe neodvisnega pregleda 24. 12. 2026 (gonilnik je tuj program: njegov izhod je nezaupan)
test("vrstica null in napaka z neveljavnim sporocilom ne sesujeta Line", async () => {
	const g1 = await odpriGonilnik({ program: lazni("null-vrstica").program, cilj: cilj() });
	assert.equal(((await g1.klic({ view: "tree" })) as { content: { text: string }[] }).content[0]!.text, "po null");
	const g2 = await odpriGonilnik({ program: lazni("cudna-napaka").program, cilj: cilj() });
	await assert.rejects(g2.klic({ view: "tree" }), /Napaka MCP streznika/);
});

test("dom, ki ga gonilnik zaklene, ne povzroci neujete napake ob koncu programa", async () => {
	const l = lazni("zaklene-dom"), c = cilj();
	const neujete: unknown[] = [];
	const ujemi = (e: unknown) => neujete.push(e);
	process.on("unhandledRejection", ujemi);
	try {
		const g = await odpriGonilnik({ program: l.program, cilj: c });
		const z = l.zapis();
		c.kill("SIGKILL");
		assert.equal(await pocakaj(() => !zivi(z.pid)), true);
		await g.zapri(); // se ne zavrne, ceprav doma ni mogoce izbrisati
		await new Promise((r) => setTimeout(r, 100));
		assert.deepEqual(neujete, []);
		fs.chmodSync(path.join(z.env.HOME!, "a"), 0o700);
		fs.rmSync(z.env.HOME!, { recursive: true, force: true });
	} finally {
		process.off("unhandledRejection", ujemi);
	}
});

test("program, ki se konca med pripravo, ne dobi gonilnika; neveljavna pot ne pusti doma", async () => {
	const l = lazni("ok"), pravi = cilj();
	const domovi = () => fs.readdirSync(os.tmpdir()).filter((x) => x.startsWith("lina-gonilnik-")).length;
	const prej = domovi();
	const odpiranje = odpriGonilnik({ program: l.program, cilj: pravi });
	pravi.kill("SIGKILL");
	try {
		const g = await odpiranje;
		await assert.rejects(g.klic({ view: "tree" }), /zaprt|ne tece/);
		await g.zapri();
	} catch (e) {
		assert.match(String(e), /ne tece|zaprt/);
	}
	await assert.rejects(odpriGonilnik({ program: "/tmp/a/../gonilnik", cilj: cilj() }));
	await assert.rejects(odpriGonilnik({ program: "/tmp/gonilnik\0x", cilj: cilj() }));
	assert.equal(domovi(), prej);
});

test("po zaprtju ni vec ne gonilnika ne njegovih potomcev, tudi po preplavitvi in ob dvojnem zaprtju", { timeout: 30_000 }, async () => {
	const p = lazni("poplava");
	const g = await odpriGonilnik({ program: p.program, cilj: cilj(), rokMs: 3000 });
	const pid = p.zapis().pid;
	await assert.rejects(g.klic({ view: "image" }), /presega|zaprt/);
	await g.zapri(); // odjemalec se je ob preplavitvi ze zacel zapirati; to zaprtje mora pocakati na konec procesa
	assert.equal(zivi(pid), false);

	const v = lazni("vnuk");
	const g2 = await odpriGonilnik({ program: v.program, cilj: cilj() });
	const vnuk = v.zapis().vnuk!;
	assert.equal(zivi(vnuk), true);
	await g2.zapri();
	assert.equal(await pocakaj(() => !zivi(vnuk), 1000), true);
});

test("veckratno odpiranje in neuspel zagon ne kopicita poslusalcev", async () => {
	const c = cilj(), prej = process.listenerCount("exit");
	for (let i = 0; i < 3; i++) await (await odpriGonilnik({ program: lazni("ok").program, cilj: c })).zapri();
	assert.equal(c.listenerCount("exit"), 0);
	for (let i = 0; i < 2; i++) await assert.rejects(odpriGonilnik({ program: path.join(mapa, "ni-ga"), cilj: c }));
	assert.equal(c.listenerCount("exit"), 0);
	assert.equal(process.listenerCount("exit"), prej);
});

test("velikost zahteve se meri z najdaljsim moznim id", async () => {
	const l = lazni("ok");
	const g = await odpriGonilnik({ program: l.program, cilj: cilj() });
	const ovoj = (q: string) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "computer", arguments: { query: q } } }).length;
	const naMeji = "x".repeat(65_535 - ovoj("")); // z id 1 natanko na meji, z vecmestnim id cez mejo gonilnika
	assert.equal(ovoj(naMeji), 65_535);
	await assert.rejects(g.klic({ query: naMeji }), /prevelik/);
	await g.klic({ query: naMeji.slice(20) });
});

test("ko Lina konca s process.exit, trmast gonilnik ne ostane", { timeout: 30_000 }, async () => {
	const l = lazni("trmast");
	const koda = `import { spawn } from "node:child_process";
const { odpriGonilnik } = await import(${JSON.stringify(new URL("./cua-gonilnik-proces.server.ts", import.meta.url).href)});
const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { stdio: "ignore" });
await odpriGonilnik({ program: ${JSON.stringify(l.program)}, cilj: c });
console.log(c.pid);
process.exit(0);`;
	const { spawnSync } = await import("node:child_process");
	const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", koda], { encoding: "utf8", timeout: 20_000 });
	const pidCilja = Number(r.stdout.trim());
	try {
		assert.equal(r.status, 0, r.stderr);
		assert.equal(await pocakaj(() => !zivi(l.zapis().pid), 2000), true);
	} finally {
		if (pidCilja > 1) try { process.kill(pidCilja, "SIGKILL"); } catch {}
		try { process.kill(l.zapis().pid, "SIGKILL"); } catch {}
		fs.rmSync(l.zapis().env.HOME!, { recursive: true, force: true });
	}
});
