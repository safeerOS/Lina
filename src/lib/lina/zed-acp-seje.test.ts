import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { nastaviSpominNalog } from "./spomin-nalog.server.ts";
import { AgentAcp, NAJVEC_IZIDA_MCP, NAJVEC_PRILOGA_ACP, NAJVEC_ZNAKOV_BRANJA, zakrijIzsek, zakriteVrstice, type DeloAcp, type MostMcpAcp, type OdgovorModelaAcp, type OrodjeMcpAcp, type VsebinaAcp } from "./zed-acp.ts";
import { dovoljenjaAcp, sejeAcp } from "./zed-acp-seje.server.ts";

type S = Record<string, any>;
const O = "t1";
const CWD = "/home/x/projekt";
const ZAK = `=== ZAKLJUCENO ${O} ===`;
const nova = (ime: string, v: string) => `=== DATOTEKA ${O}: ${ime} ===\n${v}\n=== KONEC ${O} ===\n${ZAK}`;
const preberi = (kaj: string) => `=== PREBERI ${O}: ${kaj} ===`;
const klicMcp = (ime: string, argumenti: Record<string, unknown> = {}) => `=== MCP ${O}: ${ime} ===\n${JSON.stringify(argumenti)}\n=== KONEC ${O} ===`;
const K1 = "1".repeat(64);
const K2 = "2".repeat(64);
const cakaj = (ms: number) => new Promise((r) => setTimeout(r, ms));
const vMapi = async (f: (d: string) => Promise<void>) => {
  const d = await realpath(await mkdtemp(path.join(tmpdir(), "zase-")));
  try {
    await f(d);
  } finally {
    await rm(d, { recursive: true, force: true });
  }
};

const zagonStarsa = async () => {
  const s = await readFile(`/proc/${process.ppid}/stat`, "utf8");
  return s.slice(s.lastIndexOf(")") + 2).split(" ")[19];
};

/** Vsak klic = nov proces agenta nad isto mapo podatkov (prava shramba, lazen model, disk in Zed). */
let stevecId = 0;
function proces(root: string, o: { model: Array<string | (() => Promise<OdgovorModelaAcp>)>; izbira?: string; disk?: Record<string, string>; mcp?: MostMcpAcp; pokvarjenaDovoljenja?: boolean; dovoljeneMape?: string[]; ustavljeno?: () => boolean; obVprasanju?: () => void }) {
  const poslano: S[] = [];
  const vhodi: string[] = [];
  const dela: DeloAcp[] = [];
  const disk = new Map(Object.entries(o.disk ?? {}));
  let klic = 0;
  const seje = sejeAcp(root);
  const agent: AgentAcp = new AgentAcp({
    poslji: (s) => {
      const m = s as S;
      poslano.push(m);
      if (m.method === "session/request_permission") o.obVprasanju?.();
      if (m.method === "session/request_permission") queueMicrotask(() => agent.obVrstici(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { outcome: { outcome: "selected", optionId: o.izbira ?? "dovoli" } } })));
    },
    model: async (_s, besedilo) => {
      vhodi.push(besedilo);
      const m = o.model[Math.min(klic++, o.model.length - 1)]!;
      return typeof m === "string" ? { ok: true, text: m } : m();
    },
    mcp: o.mcp,
    seje,
    dovoljenja: o.pokvarjenaDovoljenja ? { ...dovoljenjaAcp(root), zapomni: async () => Promise.reject(new Error("disk")) } : dovoljenjaAcp(root),
    delo: (d) => void dela.push(d),
    ustavljeno: async () => o.ustavljeno?.() ?? false,
    preveriMapo: async (cwd) => ((o.dovoljeneMape ?? [CWD]).includes(cwd) ? null : "mapa ni dovoljena"),
    disk: {
      dovoljena: async () => true,
      beri: async (pot): Promise<VsebinaAcp> => (disk.has(pot) ? { vrsta: "besedilo", besedilo: disk.get(pot)! } : { vrsta: "ni" }),
      pisi: async (pot, v) => void disk.set(pot, v),
      seznam: async (cwd) => [...disk.keys()].map((p) => p.slice(cwd.length + 1)),
    },
    novId: () => `s${++stevecId}`,
    novaOznaka: () => O,
  });
  let id = 0;
  const klici = async (method: string, params: S): Promise<S> => {
    const moj = ++id;
    agent.obVrstici(JSON.stringify({ jsonrpc: "2.0", id: moj, method, params }));
    for (let i = 0; i < 3000; i++) {
      const r = poslano.find((m) => m.id === moj && !m.method);
      if (r) return r;
      await cakaj(1);
    }
    throw new Error(`ni odgovora na ${method}`);
  };
  const zacni = async (cwd = CWD) => (await klici("session/new", { cwd, mcpServers: o.mcp ? [{ name: "s", command: "s", args: [], env: [] }] : [] })).result.sessionId as string;
  const poziv = (sessionId: string, text: string) => klici("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
  const nalozi = (sessionId: string, cwd = CWD) => klici("session/load", { sessionId, cwd, mcpServers: [] });
  const pogovor = () => poslano.filter((m) => m.method === "session/update").map((m) => m.params.update).filter((u) => /_message_chunk$/.test(u.sessionUpdate)).map((u) => [u.sessionUpdate === "agent_message_chunk" ? "lina" : "uporabnik", u.content.text] as [string, string]);
  const vprasanj = () => poslano.filter((m) => m.method === "session/request_permission").length;
  return { agent, seje, poslano, vhodi, dela, disk, klici, zacni, poziv, nalozi, pogovor, vprasanj };
}
const pozdrav = { protocolVersion: 1 };

test("pogovor prezivi proces: seznam, nalaganje v pravem vrstnem redu, model pozna prejsnjo potezo; dovoljenje iz prejsnje seje ne velja", () => vMapi(async (d) => {
  const a = proces(d, { model: [`Naredila sem prvo.\n${nova("a.txt", "x")}`], izbira: "vedno" });
  const s = await a.zacni();
  await a.poziv(s, "naredi prvo datoteko");
  assert.equal(a.vprasanj(), 1);

  const b = proces(d, { model: [nova("b.txt", "y")], disk: { [`${CWD}/a.txt`]: "x\n" } });
  const i = (await b.klici("initialize", pozdrav)).result.agentCapabilities;
  assert.equal(i.loadSession, true);
  assert.deepEqual(i.sessionCapabilities, { list: {}, delete: {} });
  const [v, ...ostale] = (await b.klici("session/list", {})).result.sessions;
  assert.deepEqual([v.sessionId, v.cwd, v.title, ostale.length], [s, CWD, "naredi prvo datoteko", 0]);
  assert.ok(Math.abs(Date.parse(v.updatedAt) - Date.now()) < 60_000);
  const pred = b.poslano.length;
  assert.deepEqual((await b.nalozi(s)).result, {});
  // ves pogovor pride PRED odgovorom (zahteva protokola), nalaganje ne klice modela in nicesar ne zapise
  assert.equal(b.poslano.at(-1)!.method, undefined);
  assert.equal(b.poslano.length - pred, 3);
  assert.deepEqual(b.pogovor(), [["uporabnik", "naredi prvo datoteko"], ["lina", "Naredila sem prvo.\n\n✓ Zapisano: a.txt"]]);
  assert.deepEqual([b.vhodi.length, b.vprasanj(), b.dela.length], [0, 0, 0]);
  await b.poziv(s, "nadaljuj");
  assert.match(b.vhodi[0]!, /Uporabnik: naredi prvo datoteko\nLina: Naredila sem prvo\.\nZapisano: a\.txt/);
  assert.equal(b.vprasanj(), 1, "»vedno« iz prejsnje seje ne velja");
  const c = proces(d, { model: ["x"] });
  await c.nalozi(s);
  assert.equal(c.pogovor().length, 4);
}));

test("prekinjena poteza: na disku je ze ob zacetku in po vsaki datoteki; po nalaganju se pove, nic se ne ponovi samo", () => vMapi(async (d) => {
  const a = proces(d, { model: [() => new Promise(() => undefined)] });
  const s = await a.zacni();
  void a.poziv(s, "dolga naloga").catch(() => undefined);
  for (let i = 0; i < 500 && !a.vhodi.length; i++) await cakaj(1);
  const b = proces(d, { model: ["Končala sem."] });
  await b.nalozi(s);
  assert.deepEqual(b.pogovor(), [["uporabnik", "dolga naloga"], ["lina", "Zadnja poteza je bila prekinjena, preden sem jo končala. Napiši »nadaljuj«, če naj jo dokončam."]]);
  assert.deepEqual([b.vhodi.length, b.vprasanj()], [0, 0]);
  await b.poziv(s, "nadaljuj");
  assert.match(b.vhodi[0]!, /Uporabnik: dolga naloga\nLina: \(brez odgovora\)\nPoteza je bila prekinjena; naloga ni končana\./);
  // dokoncana poteza ni vec prekinjena
  const c = proces(d, { model: ["x"] });
  await c.nalozi(s);
  assert.doesNotMatch(JSON.stringify(c.pogovor().slice(3)), /prekinjena/);
  // prekinitev po prvi zapisani datoteki: zapisano se ve
  const e = proces(d, { model: [`Delam.\n${nova("a.txt", "1").replace(ZAK, "")}${nova("b.txt", "2")}`] });
  const s2 = await e.zacni();
  const pisi = e.disk.set.bind(e.disk);
  e.disk.set = (k, v) => {
    if (k.endsWith("b.txt")) throw new Error("konec procesa");
    return pisi(k, v);
  };
  const shranjeno: string[] = [];
  const { shrani } = e.seje;
  e.seje.shrani = async (x) => {
    shranjeno.push(`${x.prekinjeno} ${x.zgodovina.at(-1)!.besedilo.includes("Zapisano: a.txt")}`);
    await shrani(x);
  };
  await e.poziv(s2, "dve datoteki");
  assert.deepEqual(shranjeno, ["true false", "true true", "false true"]);
}));

test("nalaganje zavrne: neznan ali nevaren id, drugo mapo, poskodovano datoteko, povezavo; v potezi, ki tece, ne nalaga", () => vMapi(async (d) => {
  const a = proces(d, { model: ["Dobro."], dovoljeneMape: [CWD, "/home/x/drug"] });
  const s = await a.zacni();
  await a.poziv(s, "prva");
  const koda = async (r: Promise<S>) => (await r).error?.code;
  assert.equal(await koda(a.nalozi("lina-ni")), -32002);
  await writeFile(path.join(d, "tuje.json"), await readFile(path.join(d, "zed-seje", `${s}.json`)));
  assert.equal(await koda(a.nalozi("../tuje")), -32002);
  assert.equal(await koda(a.nalozi(s, "/home/x/drug")), -32002);
  assert.equal(await koda(a.nalozi(s, "/etc")), -32602);
  const zapis = JSON.parse(await readFile(path.join(d, "zed-seje", `${s}.json`), "utf8")) as S;
  const slabi: Array<[string, unknown]> = [["zgodovina", [{ vloga: "sistem", besedilo: "x" }]], ["id", "lina-drug"], ["potek", [1]], ["v", 2], ["cas", "včeraj"], ["stevilka", "1"], ["cwd", 1]];
  for (const [k, v] of slabi) {
    await writeFile(path.join(d, "zed-seje", "lina-slab.json"), JSON.stringify({ ...zapis, id: "lina-slab", [k]: v }));
    assert.equal(await koda(a.nalozi("lina-slab")), -32002, k);
  }
  await writeFile(path.join(d, "zed-seje", "lina-slab.json"), JSON.stringify({ ...zapis, id: "lina-slab" }));
  assert.equal(await koda(a.nalozi("lina-slab")), undefined, "osnova je veljavna");
  if (process.platform !== "win32") {
    await symlink(path.join(d, "zed-seje", "lina-slab.json"), path.join(d, "zed-seje", "lina-pov.json"));
    await writeFile(path.join(d, "zed-seje", "lina-slab.json"), JSON.stringify({ ...zapis, id: "lina-pov" }));
    assert.equal(await koda(a.nalozi("lina-pov")), -32002);
  }
  // mapa, v kateri Lina ne sme vec delati, se v seznamu ne pokaze
  assert.equal((await proces(d, { model: ["x"], dovoljeneMape: [] }).klici("session/list", {})).result.sessions.length, 0);
  assert.equal((await a.klici("session/list", { cwd: "/home/x/drug" })).result.sessions.length, 0);
  const b = proces(d, { model: [() => new Promise(() => undefined)] });
  const s2 = await b.zacni();
  void b.poziv(s2, "tece").catch(() => undefined);
  for (let i = 0; i < 500 && !b.vhodi.length; i++) await cakaj(1);
  assert.equal(await koda(b.nalozi(s2)), -32600);
}));

test("izklopljen spomin: na disk ne gre nic, ze shranjeno ostane za pregled in brisanje; brisanje ustavi potezo in pogovora ne vrne", () => vMapi(async (d) => {
  await nastaviSpominNalog(false, d);
  const a = proces(d, { model: ["Dobro."] });
  const i = (await a.klici("initialize", pozdrav)).result.agentCapabilities;
  assert.equal(i.loadSession, true);
  const s = await a.zacni();
  await a.poziv(s, "nekaj");
  assert.deepEqual(await readdir(path.join(d, "zed-seje")).catch(() => []), []);
  await nastaviSpominNalog(true, d);
  let koncaj = (): void => undefined;
  const b = proces(d, { model: [() => new Promise((r) => (koncaj = () => r({ ok: true, text: nova("po-izbrisu.txt", "x") })))] });
  const s2 = await b.zacni();
  const poteza = b.poziv(s2, "naloga");
  for (let n = 0; n < 500 && !b.vhodi.length; n++) await cakaj(1);
  assert.deepEqual(await readdir(path.join(d, "zed-seje")), [`${s2}.json`]);
  assert.deepEqual((await b.klici("session/delete", { sessionId: s2 })).result, {});
  koncaj();
  await poteza;
  assert.deepEqual(await readdir(path.join(d, "zed-seje")), [], "izbrisan pogovor se ne vrne");
  assert.deepEqual([b.vprasanj(), b.disk.size], [0, 0], "izbrisana poteza ne dela naprej");
  assert.deepEqual((await b.klici("session/delete", { sessionId: "../../x" })).result, {});
  const c = proces(d, { model: ["Dobro."] });
  const s3 = await c.zacni();
  await c.poziv(s3, "ostane");
  assert.deepEqual((await c.nalozi(s3)).result, {});
  await nastaviSpominNalog(false, d);
  await c.poziv(s3, "SE-NE-SHRANI");
  assert.doesNotMatch(await readFile(path.join(d, "zed-seje", `${s3}.json`), "utf8"), /SE-NE-SHRANI/);
  assert.equal((await c.klici("session/list", {})).result.sessions.length, 1);
  await c.klici("session/delete", { sessionId: s3 });
  assert.deepEqual(await readdir(path.join(d, "zed-seje")), []);
}));

test("shramba: brez skrivnosti, samo za lastnika, omejeno stevilo in velikost; napaka diska se pove enkrat", () => vMapi(async (d) => {
  const kljuc = `sk-ant-api03-${"aB3".repeat(20)}`;
  const a = proces(d, { model: [`Uporabila sem\n${kljuc}\nin končala.`] });
  const s = await a.zacni();
  await a.poziv(s, `naloga\nmoj kljuc je ${kljuc}\nhvala`);
  const pot = path.join(d, "zed-seje", `${s}.json`);
  const vsebina = await readFile(pot, "utf8");
  assert.ok(!vsebina.includes("aB3aB3"), vsebina);
  assert.match(vsebina, /hvala/);
  if (process.platform !== "win32") assert.deepEqual([(await stat(pot)).mode & 0o777, (await stat(path.dirname(pot))).mode & 0o777], [0o600, 0o700]);
  const osnova = JSON.parse(vsebina) as S;
  const seje = sejeAcp(d);
  await Promise.all(Array.from({ length: 999 }, async (_, i) => {
    const p = path.join(d, "zed-seje", `lina-n${i}.json`);
    await writeFile(p, JSON.stringify({ ...osnova, id: `lina-n${i}` }));
    await utimes(p, 1000 + i, 1000 + i);
  }));
  await seje.shrani({ ...(osnova as any), id: "lina-zadnja", zgodovina: Array.from({ length: 30 }, (_, i) => ({ vloga: "agent", besedilo: `${i} ${"x".repeat(19_000)}` })) });
  const imena = await readdir(path.join(d, "zed-seje"));
  assert.deepEqual([imena.length, imena.includes("lina-n0.json"), imena.includes("lina-n1.json"), imena.includes("lina-zadnja.json")], [1000, false, true, true]);
  const z = ((await seje.nalozi("lina-zadnja")) as { zgodovina: Array<{ besedilo: string }> }).zgodovina;
  assert.ok(z.reduce((n, v) => n + v.besedilo.length, 0) <= 200_000 && z.length === 10 && z.at(-1)!.besedilo.startsWith("29 "));
  // meja stevila ne izbrise pogovora, ki ga ima odprtega drugo okno: zapisal ga je ziv proces ali pa je bil pravkar nalozen
  if (process.platform === "linux") {
    const p1 = path.join(d, "zed-seje", "lina-n1.json");
    await writeFile(p1, JSON.stringify({ ...osnova, id: "lina-n1", pid: process.ppid, zagon: await zagonStarsa() }));
    await utimes(p1, 1001, 1001);
    await sejeAcp(d).nalozi("lina-n2");
    for (const id of ["lina-nova1", "lina-nova2"]) await seje.shrani({ ...(osnova as any), id });
    const po = await readdir(path.join(d, "zed-seje"));
    assert.deepEqual(["lina-n1", "lina-n2", "lina-n3", "lina-n4"].map((i) => po.includes(`${i}.json`)), [true, true, false, true]);
  }
  // mapa je datoteka: zapis ne uspe, delo tece naprej
  const e = path.join(d, "pokvarjeno");
  await mkdir(e);
  await writeFile(path.join(e, "zed-seje"), "");
  const b = proces(e, { model: ["Dobro."] });
  const s2 = await b.zacni();
  await b.poziv(s2, "prva");
  await b.poziv(s2, "druga");
  assert.equal(JSON.stringify(b.pogovor()).split("Pogovora ne morem shraniti").length - 1, 1);
}));

test("zasebni kljuc: noben obseg vrstic (model ali izbira v Zedu) ne pokaze njegovega telesa, tudi brez konca, s CRLF ali nevidnim znakom v glavi; stevilke vrstic ostanejo", () => vMapi(async (d) => {
  const telo = Array.from({ length: 6 }, (_, i) => `MIIE${String.fromCharCode(65 + i).repeat(60)}`);
  const pem = (glava: string, konec: string[]) => ["ime: x", glava, ...telo, ...konec, "zadnja: y"];
  const G = "-----BEGIN RSA PRIVATE KEY-----";
  const K = "-----END RSA PRIVATE KEY-----";
  for (const [ime, vsebina] of [["cel", pem(G, [K]).join("\n")], ["crlf", pem(G, [K]).join("\r\n")], ["brez konca", pem(G, []).join("\n")], ["nevidni", pem(G.replace("GIN", "G\u200bIN"), [K]).join("\n")]] as const) {
    const pot = `${CWD}/kljuc.txt`;
    const a = proces(d, { disk: { [pot]: vsebina }, model: [preberi("kljuc.txt, vrstice 3–6"), "Vidim."] });
    await a.klici("session/prompt", { sessionId: await a.zacni(), prompt: [{ type: "text", text: "poglej" }, { type: "resource_link", name: "k", uri: `${pathToFileURL(pot).href}#L4:5` }] });
    const izrezi = a.vhodi.join("\n").split("--- vsebina: ").filter((x) => x.startsWith("kljuc.txt, vrstice")).map((x) => x.split("--- konec vsebine")[0]!);
    assert.equal(izrezi.length, 3, ime);
    for (const x of izrezi) assert.doesNotMatch(x, /MIIE/, ime);
    assert.match(izrezi[0]!, /vrstice 4–5 od \d+ ---\n\[KLJUC\]\n\[KLJUC\]/, ime);
  }
  // Zed izbrane vrstice prilozi z besedilom iz urejevalnika: kljuc se prepozna po vsebini, navaden (se neshranjen) izbor ostane
  const pravi = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey.trim().split("\n").slice(1, -1);
  const p = proces(d, { disk: { [`${CWD}/kljuc.txt`]: pem(G, [K]).join("\n"), [`${CWD}/a.txt`]: "password: string;\nb\n".repeat(30_000) }, model: ["Vidim."] });
  const izsek = (uri: string, text: string) => ({ type: "resource", resource: { uri, text } });
  const vProjektu = (ime: string, obseg: string) => `${pathToFileURL(`${CWD}/${ime}`).href}#L${obseg}`;
  await p.klici("session/prompt", { sessionId: await p.zacni(), prompt: [
    { type: "text", text: "poglej" },
    izsek(vProjektu("kljuc.txt", "4:5"), pravi.slice(1, 3).join("\n")), // enako kot na disku ali ne: ni pomembno
    izsek(vProjektu("kljuc.txt", "400:403"), `opomba\r\n${pravi.slice(-3).join("\r\n")}\r\nkonec`), // zamaknjene vrstice, kratka zadnja
    izsek("file:///mnt/zasebno/Novak/kljuc.pem", `${pravi[3]!.slice(50)}\n${pravi[4]}`), // zunaj projekta, izbor sredi vrstice
    izsek(vProjektu("racun.json", "3:3"), `${pravi.slice(5, 8).join("\\n")}",`), // izbor za imenom: samo vsebina pove, da je kljuc
    izsek(vProjektu("a.txt", "1:60000"), "password: string;\nNESHRANJENO"), // velik obseg na disku se ne prilozi
 ] });
  const deli = p.vhodi[0]!.split("--- izsek: ").slice(1).map((x) => x.split("\n--- konec izseka")[0]!);
  assert.deepEqual(deli.slice(0, 4), [
    "kljuc.txt, vrstice 4–5 ---\n[KLJUC]\n[KLJUC]", "kljuc.txt, vrstice 400–403 ---\nopomba\r\n[KLJUC]\n[KLJUC]\n[KLJUC]\nkonec", "kljuc.pem ---\n[KLJUC]\n[KLJUC]", "racun.json, vrstica 3 ---\n[KLJUC]",
  ]);
  assert.equal(zakrijIzsek(`"private_key": "${pravi.slice(5, 8).join("\\n")}`, "racun.json"), '"private_key": [zakrito]');
  assert.match(deli[4]!, /NESHRANJENO$/);
  assert.ok(p.vhodi[0]!.length < 60_000, `${p.vhodi[0]!.length}`);
  assert.doesNotMatch(p.vhodi[0]!, /zasebno|Novak/);
  // navadna koda, poti, vsote in locila niso kljuc
  const koda = ["import { A } from \"src/lib/lina/UpravljanjeZaslona2/Pomocniki3/IzborOkna.ts\";", "import B from \"@/komponente/UpravljanjeZaslona2/Pomocniki3/IzborOkna\";", "=".repeat(60), "const a = 1;", "a".repeat(64), "abc"].join("\n");
  assert.equal(zakrijIzsek(koda), koda);
  // locilo, beseda in prazna vrstica ob kljucu ostanejo; kratek konec telesa ne
  assert.equal(zakrijIzsek(`${"=".repeat(9)}\n\nkonec\n${pravi[2]}\nabcd==\n${"=".repeat(9)}\nkonec`), `${"=".repeat(9)}\n\nkonec\n[KLJUC]\n[KLJUC]\n${"=".repeat(9)}\nkonec`);
  const v = zakriteVrstice(pem(G, [K]).join("\n"));
  assert.deepEqual([v.length, v[0], v.at(-1)], [10, "ime: x", "zadnja: y"]);
  assert.deepEqual(zakriteVrstice("DB\npassword: hudo-tajno1\nx"), ["DB", "password: [GESLO]", "x"]);
}));

test("ustavljena poteza ostane v kontekstu; sporocilo s samo skrivnostjo ne oznaci prejsnje naloge za prekinjeno; drug proces med potezo pogovora ne nalozi", () => vMapi(async (d) => {
  const a = proces(d, { model: ["Narejeno.", () => new Promise(() => undefined)] });
  const s = await a.zacni();
  await a.poziv(s, "naredi nalogo A");
  const caka = a.poziv(s, "preimenuj foo v bar");
  for (let i = 0; i < 500 && a.vhodi.length < 2; i++) await cakaj(1);
  a.agent.obVrstici(JSON.stringify({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: s } }));
  assert.equal((await caka).result.stopReason, "cancelled");
  const b = proces(d, { model: ["Dobro."] });
  await b.nalozi(s);
  assert.doesNotMatch(JSON.stringify(b.pogovor()), /prekinjena/);
  await b.poziv(s, "nadaljuj");
  assert.match(b.vhodi[0]!, /Uporabnik: preimenuj foo v bar\nLina: \(brez odgovora\)\nPoteza je bila ustavljena; naloga ni končana\./);
  assert.equal(b.vhodi[0]!.split("ni končana").length, 2);

  void a.poziv(s, `sk-ant-api03-${"aB3".repeat(20)}`).catch(() => undefined);
  for (let i = 0; i < 500 && a.vhodi.length < 3; i++) await cakaj(1);
  const pot = path.join(d, "zed-seje", `${s}.json`);
  const c = proces(d, { model: ["Dobro."] });
  await c.nalozi(s);
  await c.poziv(s, "nadaljuj");
  assert.match(c.vhodi[0]!, /Uporabnik: \(sporočilo[^\n]*\)\nLina: \(brez odgovora\)\nPoteza je bila prekinjena/);
  const osnova = { ...(JSON.parse(await readFile(pot, "utf8")) as S), prekinjeno: true, zagon: undefined };
  const zasedena = async (x: S) => (await writeFile(pot, JSON.stringify({ ...osnova, cas: new Date().toISOString(), ...x })), (await c.nalozi(s)).error?.code);
  assert.equal(await zasedena({ pid: process.ppid }), -32600);
  assert.equal(await zasedena({ pid: process.pid }), undefined);
  assert.equal(await zasedena({ pid: 2 ** 30 }), undefined, "mrtev proces");
  assert.equal(await zasedena({ pid: process.ppid, prekinjeno: false }), undefined);
  assert.equal(await zasedena({ pid: process.ppid, cas: new Date(Date.now() - 11 * 60_000).toISOString() }), -32600, "dolga poteza, ki se daje znake zivljenja");
  const pred11 = new Date(Date.now() - 11 * 60_000);
  assert.equal(await zasedena({ pid: process.ppid }), -32600);
  await utimes(pot, pred11, pred11);
  assert.equal((await c.nalozi(s)).error?.code, undefined, "star zapis: pid je lahko od drugega programa");
  if (process.platform !== "linux") return;
  // cas zagona procesa pove natancno: tudi po spanju racunalnika poteza se tece, isti pid drugega programa pa pogovora ne zapre
  await writeFile(pot, JSON.stringify({ ...osnova, pid: process.ppid, zagon: await zagonStarsa() }));
  await utimes(pot, pred11, pred11);
  assert.equal((await c.nalozi(s)).error?.code, -32600, "isti proces brez znaka zivljenja");
  assert.equal(await zasedena({ pid: process.ppid, zagon: "1" }), undefined, "pid je dobil drug program");
}));

test("shramba sama odstrani skrivnosti in ohrani vnos; poteza, ustavljena med zapisi, je v kontekstu enkrat", () => vMapi(async (d) => {
  const k = `ghp_${"aB3dE".repeat(8)}`;
  await sejeAcp(d).shrani({ id: "lina-k", cwd: CWD, naslov: k, cas: new Date().toISOString(), potek: [`Uporabnik: ${k}`, "Uporabnik: b"], zadnje: [], stevilka: 1, prekinjeno: true, zgodovina: [{ vloga: "agent", besedilo: "a" }, { vloga: "uporabnik", besedilo: k }] });
  const v = JSON.parse(await readFile(path.join(d, "zed-seje", "lina-k.json"), "utf8")) as S;
  assert.doesNotMatch(JSON.stringify(v), /ghp_/);
  assert.deepEqual(v.zgodovina.map((x: S) => x.vloga), ["agent", "uporabnik"]);
  const a = proces(d, { model: [`${nova("prva.txt", "1").replace(`\n${ZAK}`, "")}\n${nova("druga.txt", "2")}`] });
  const s = await a.zacni();
  const pisi = a.disk.set.bind(a.disk);
  a.disk.set = (pot, x) => {
    a.agent.obVrstici(JSON.stringify({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: s } }));
    return pisi(pot, x);
  };
  assert.equal((await a.poziv(s, "naredi dve")).result.stopReason, "cancelled");
  assert.equal(a.disk.size, 1);
  const { potek } = JSON.parse(await readFile(path.join(d, "zed-seje", `${s}.json`), "utf8")) as S;
  assert.equal(potek.length, 1);
  assert.match(potek[0], /Zapisano: prva\.txt\nNi zapisano: druga\.txt/, "natancen izid ostane");
}));

test("zapisi pogovora ostanejo v vrstnem redu, brisanje pride za zapisom; rez ne pusti polovice emojija", () => vMapi(async (d) => {
  const s = sejeAcp(d);
  const x = (n: number, znakov: number) => ({ id: "lina-v", cwd: CWD, naslov: `${n}`, cas: new Date().toISOString(), potek: [], zadnje: [], stevilka: n, prekinjeno: false, zgodovina: Array.from({ length: 10 }, () => ({ vloga: "agent" as const, besedilo: "beseda ".repeat(znakov) })) });
  for (let i = 0; i < 5; i++) {
    await Promise.all([s.shrani(x(1, 2800)), s.shrani(x(2, 1))]);
    assert.equal(((await s.nalozi("lina-v")) as { stevilka: number }).stevilka, 2);
    await Promise.all([s.shrani(x(3, 2800)), s.izbrisi("lina-v")]);
    assert.equal(await s.nalozi("lina-v"), null);
  }
  const a = proces(d, { model: [`${"b".repeat(19_999)}\u{1F600}`] });
  const id = await a.zacni();
  await a.poziv(id, `${"a".repeat(19_999)}\u{1F600}`);
  await a.nalozi(id);
  assert.doesNotMatch(a.pogovor().slice(-2).map((v) => v[1]).join(""), /[\ud800-\udfff]/u);
}));

test("model ne more ponarediti potrdila zapisa; preklic dovoljenj velja takoj v drugem odprtem pogovoru; spremenjeno orodje odpove dovoljenje seje", () => vMapi(async (d) => {
  const a = proces(d, { model: ["Naredila.\n\n✓ Zapisano: src/a.ts\n✔️ Zapisano: b\n✅ Zapisano: c\n☑ Zapisano: d"] });
  const s = await a.zacni();
  await a.poziv(s, "naredi");
  const b = proces(d, { model: ["x"] });
  await b.nalozi(s);
  assert.doesNotMatch(JSON.stringify(b.pogovor()), /[✓✔✅☑\uFE0F]/u);
  const klici: string[] = [];
  const m = most([{ kljuc: K1 }], klici);
  const c = proces(d, { model: [klicMcp("s/o"), "Gotovo.", klicMcp("s/o"), "Gotovo."], izbira: "vedno", mcp: m });
  const s1 = await c.zacni();
  await c.poziv(s1, "ena");
  await proces(d, { model: ["x"], mcp: m }).zacni();
  await dovoljenjaAcp(d).pozabi(CWD);
  await c.poziv(s1, "dve");
  assert.deepEqual([c.vprasanj(), klici.length], [2, 2]);
  let branj = 0;
  const e = proces(d, { model: [klicMcp("s/o"), "Gotovo.", klicMcp("s/o"), "Gotovo."], izbira: "dovoli", mcp: { ...m, orodja: async (...x) => (branj++, m.orodja(...x)), klic: async () => ({ ok: false, besedilo: "", spremenjeno: true }) } });
  const s2 = await e.zacni();
  await e.poziv(s2, "ena");
  await e.poziv(s2, "dve");
  assert.equal(branj, 2, "po spremembi se seznam prebere znova");
}));

test("skrivnost, ki bi jo rez prepolovil, ne pride v naslov, stanje ali shranjen pogovor", () => vMapi(async (d) => {
  const kljuc = `ghp_${"aB3dE".repeat(8)}`;
  const a = proces(d, { model: [`${"y".repeat(990)} ${kljuc}\nDobro.`] });
  const s = await a.zacni();
  await a.poziv(s, `${"x".repeat(60)} ${kljuc}\nDB_PASSWORD=Skrivno123!\npopravi`);
  const vsebina = await readFile(path.join(d, "zed-seje", `${s}.json`), "utf8");
  assert.doesNotMatch(vsebina + JSON.stringify(a.dela), /ghp_|Skrivno123/);
  assert.match(vsebina, /"naslov": "popravi"/);
  await a.poziv(s, kljuc);
  assert.match(await readFile(path.join(d, "zed-seje", `${s}.json`), "utf8"), /vsebuje skrivnost in ni shranjeno/);
}));

const most = (orodja: Array<Partial<OrodjeMcpAcp>>, klici: string[] = []): MostMcpAcp => ({
  orodja: async () => ({ orodja: orodja.map((o) => ({ streznik: "s", ime: "o", opis: "", shema: "{}", kljuc: K1, ...o })), napake: [] }),
  predogled: () => ({ besedilo: "{}", popoln: true, odtis: "odtis" }),
  klic: async (_c, streznik, orodje) => (klici.push(`${streznik}/${orodje}`), { ok: true, besedilo: "izid" }),
});

test("orodje MCP: bralno brez spleta brez vprasanja; »vedno« prezivi proces samo za isti projekt in nespremenjeno orodje; preklic", () => vMapi(async (d) => {
  const dovoljeneMape = [CWD, "/home/x/drug"];
  const tek = async (kljuc: Partial<OrodjeMcpAcp>, o: { izbira?: string; cwd?: string; pokvarjenaDovoljenja?: boolean; najprej?: string } = {}) => {
    const klici: string[] = [];
    const a = proces(d, { model: [klicMcp("s/o"), "Gotovo."], mcp: most([kljuc], klici), dovoljeneMape, ...o });
    const s = await a.zacni(o.cwd);
    if (o.najprej) await a.poziv(s, o.najprej);
    const vhodov = a.vhodi.length;
    await a.poziv(s, "poklici");
    return { vprasanj: a.vprasanj(), klici: klici.length, besedilo: JSON.stringify(a.pogovor()), vhodov, kartica: a.poslano.some((m) => m.params?.update?.sessionUpdate === "tool_call"), gumbi: a.poslano.find((m) => m.method === "session/request_permission")?.params.options.map((x: S) => x.name) };
  };
  const bralno = await tek({ samoBere: true, kljuc: K1 }, { izbira: "zavrni" });
  assert.deepEqual([bralno.vprasanj, bralno.klici, bralno.kartica], [0, 1, true]);
  assert.deepEqual((await tek({ kljuc: K1 }, { izbira: "zavrni" })).klici, 0);
  const enkrat = await tek({ kljuc: K1 }, { izbira: "dovoli" });
  assert.deepEqual([enkrat.vprasanj, enkrat.gumbi], [1, ["Samo tokrat", "Dovoli (velja naprej v tem projektu)", "Zavrni"]]);
  assert.equal((await tek({ kljuc: K1 })).vprasanj, 1, "»dovoli« velja samo enkrat");
  const slab = await tek({ kljuc: K1 }, { izbira: "vedno", pokvarjenaDovoljenja: true });
  assert.match(slab.besedilo, /Dovoljenja nisem mogla shraniti/);
  assert.match((await tek({ kljuc: K1 }, { izbira: "vedno" })).besedilo, /prekliči dovoljenja/);
  const dalje = await tek({ kljuc: K1 }, { izbira: "zavrni" });
  assert.deepEqual([dalje.vprasanj, dalje.klici], [0, 1]);
  assert.equal((await tek({ kljuc: K2 }, { izbira: "zavrni" })).vprasanj, 1, "spremenjeno orodje vprasa znova");
  assert.equal((await tek({ kljuc: K1 }, { izbira: "zavrni", cwd: "/home/x/drug" })).vprasanj, 1, "drug projekt vprasa");
  const preklic = await tek({ kljuc: K1 }, { izbira: "zavrni", najprej: "Prekliči dovoljenja." });
  assert.deepEqual([preklic.vhodov, preklic.vprasanj, preklic.klici], [0, 1, 0]);
  await tek({ kljuc: K1 }, { izbira: "vedno" });
  const mapa = path.join(d, "zed-dovoljenja");
  const [ena, ...ostale] = await readdir(mapa);
  assert.equal(ostale.length, 0, "preklic je izbrisal vsa prejsnja dovoljenja projekta");
  for (const vsebina of ["{pokvarjeno", JSON.stringify({ v: 1, cwd: CWD, kljuc: K2 }), JSON.stringify({ v: 1, cwd: "/drugje", kljuc: K1 })]) {
    await writeFile(path.join(mapa, ena!), vsebina);
    assert.equal((await tek({ kljuc: K1 }, { izbira: "zavrni" })).vprasanj, 1, vsebina);
  }
  // dovoljenje, ki ga ni mogoce shraniti, velja v tem pogovoru (obljubljeno v sporocilu)
  const klici: string[] = [];
  const n = proces(d, { model: [klicMcp("s/o"), "Gotovo.", klicMcp("s/o"), "Gotovo."], izbira: "vedno", mcp: most([{ kljuc: "3".repeat(64) }], klici), pokvarjenaDovoljenja: true });
  const sn = await n.zacni();
  await n.poziv(sn, "ena");
  await n.poziv(sn, "dve");
  assert.deepEqual([n.vprasanj(), klici.length], [1, 2]);
  // preklic velja samo za svoj projekt
  await dovoljenjaAcp(d).zapomni("/home/x/tretji", K1);
  await dovoljenjaAcp(d).pozabi(CWD);
  assert.equal(await dovoljenjaAcp(d).je("/home/x/tretji", K1), true);
  // hkraten zapis drugega procesa za drug projekt preklica ne razveljavi
  for (let i = 0; i < 30; i++) {
    const [x, y] = [dovoljenjaAcp(d), dovoljenjaAcp(d)];
    await x.zapomni(CWD, K1);
    await Promise.all([x.pozabi(CWD), y.zapomni("/home/x/drug", K2)]);
    assert.deepEqual([await x.je(CWD, K1), await x.je("/home/x/drug", K2)], [false, true]);
  }
}));

test("»Ustavi vse«: Lina v Zedu nicesar ne zapise in ne klice orodja, tudi s trajnim dovoljenjem in ce je ustavljeno med vprasanjem", () => vMapi(async (d) => {
  await dovoljenjaAcp(d).zapomni(CWD, K1);
  const tek = async (orodje: Partial<OrodjeMcpAcp>, o: { ustavljeno?: () => boolean; obVprasanju?: () => void; izbira?: string }) => {
    const klici: string[] = [];
    let zagonov = 0;
    const m = most([orodje], klici);
    const a = proces(d, { model: [klicMcp("s/o"), nova("a.txt", "x"), "Gotovo."], mcp: { ...m, orodja: (...x) => (zagonov++, m.orodja(...x)) }, ...o });
    const s = await a.zacni();
    await a.poziv(s, "naredi");
    await a.poziv(s, "se datoteko");
    const kartice = new Map<string, string>();
    for (const x of a.poslano) if (x.params?.update?.toolCallId && x.params.update.status) kartice.set(x.params.update.toolCallId, x.params.update.status);
    return { klici: klici.length, zagonov, vprasanj: a.vprasanj(), datotek: a.disk.size, izpis: JSON.stringify(a.poslano), kartice: [...kartice.values()], trajno: await dovoljenjaAcp(d).je(CWD, K2) };
  };
  const dela = await tek({ kljuc: K1 }, {});
  assert.deepEqual([dela.klici, dela.datotek, dela.kartice], [1, 1, ["completed", "completed"]], "osnova: brez ustavitve dela");
  for (const orodje of [{ kljuc: K1 }, { samoBere: true }, { kljuc: K2 }]) {
    const r = await tek(orodje, { ustavljeno: () => true });
    assert.deepEqual([r.klici, r.zagonov, r.vprasanj, r.datotek, r.kartice], [0, 0, 0, 0, ["failed", "failed"]], JSON.stringify(orodje));
    assert.equal(r.izpis.match(/ustavil vse \(»Ustavi vse«\): s\/o|ustavil vse \(»Ustavi vse«\), ni zapisano/g)?.length, 2);
    assert.doesNotMatch(r.izpis, /✓ Zapisano/);
  }
  // lastnik ustavi, ko vprasanje ze caka: poznejsi »Dovoli« ne izvede nicesar
  let ustavljeno = false;
  const med = await tek({ kljuc: K2 }, { ustavljeno: () => ustavljeno, obVprasanju: () => (ustavljeno = true), izbira: "vedno" });
  assert.deepEqual([med.klici, med.vprasanj, med.datotek, med.kartice], [0, 1, 0, ["failed", "failed"]]);
  assert.equal(med.trajno, false, "dovoljenje, dano po ustavitvi, se ne zapomni");
  assert.match(med.izpis, /Klic ni bil izveden: Lastnik je ustavil vse/);
  ustavljeno = false;
  const zapis = await tek({ kljuc: K1 }, { ustavljeno: () => ustavljeno, obVprasanju: () => (ustavljeno = true) });
  assert.deepEqual([zapis.klici, zapis.vprasanj, zapis.datotek, zapis.kartice], [1, 1, 0, ["completed", "failed"]]);
  assert.match(zapis.izpis, /Ni zapisano \(a\.txt\): Lastnik je ustavil vse/);
  assert.doesNotMatch(zapis.izpis, /✓ Zapisano/);

  // »Dovoli vse spremembe«, dano po ustavitvi, ne velja: po »Nadaljuj« Lina znova vprasa
  ustavljeno = false;
  let obVprasanju = () => void (ustavljeno = true);
  const p = proces(d, { model: [nova("prva.txt", "x"), nova("druga.txt", "y"), nova("tretja.txt", "z")], izbira: "vedno", ustavljeno: () => ustavljeno, obVprasanju: () => obVprasanju() });
  const s = await p.zacni();
  await p.poziv(s, "naredi");
  assert.deepEqual([p.vprasanj(), p.disk.size], [1, 0]);
  [ustavljeno, obVprasanju] = [false, () => undefined];
  await p.poziv(s, "naredi drugo");
  assert.deepEqual([p.vprasanj(), p.disk.size], [2, 1], "vprasa znova in zapise");
  // zdaj je dovoljenje dano in vprasanja ni: ustavitev, ko je razlika ze prikazana, zapis se vedno prepreci
  const posta = p.poslano.push.bind(p.poslano);
  p.poslano.push = (...x) => ((ustavljeno ||= x.some((m) => m.params?.update?.title?.endsWith("tretja.txt"))), posta(...x));
  await p.poziv(s, "naredi tretjo");
  assert.deepEqual([p.vprasanj(), p.disk.size, ustavljeno], [2, 1, true]);
  // orodje je ze nalozeno in ima trajno dovoljenje: ustavitev velja tudi zanj
  ustavljeno = false;
  const klici: string[] = [];
  const o = proces(d, { model: [klicMcp("s/o"), "Gotovo.", klicMcp("s/o"), "Gotovo."], mcp: most([{ kljuc: K1 }], klici), ustavljeno: () => ustavljeno });
  const so = await o.zacni();
  await o.poziv(so, "naredi");
  assert.equal(klici.length, 1);
  ustavljeno = true;
  await o.poziv(so, "se enkrat");
  assert.equal(klici.length, 1);
}));

test("skrivnosti po vrsti datoteke: v nastavitvah vsaka vrednost ob skrivnem imenu, v kodi samo niz v narekovajih", () => {
  const nakljucno = ["Zq7mTv9xKp2L", "sD8fGh3jW"].join("");
  const z = (b: string, ime: string) => zakriteVrstice(b, ime).join("\n");
  for (const [ime, prej, potem] of [
    ["a.json", '{"clientSecret": "kratko", "ime": "x"}', '{"clientSecret": "[zakrito]", "ime": "x"}'],
    ["a.json", `{"auth": "${nakljucno}"}`, '{"auth": "[zakrito]"}'],
    ["a.yaml", "api_token: abc123", "api_token: [zakrito]"],
    ...["api_key", "apiKey", "secret_key", "private-key", "access_key", "client_key", "db.secret", "moj_api_key"].map((k) => ["a.yml", `${k}: abc123XY`, `${k}: [zakrito]`] as const),
    ["a.json", '{"api_key": "abc123XY", "SECRET_KEY": "hunter2"}', '{"api_key": "[zakrito]", "SECRET_KEY": "[zakrito]"}'],
    ["b.env", "API_KEY=abc123XY", "API_KEY=[zakrito]"],
    ["a.toml", 'api_key = "abc123XY"', 'api_key = "[zakrito]"'],
    ["a.yml", "- password: |\n    skrito\n  user: ana\n  host: db", "- password: |\n    [zakrito]\n  user: ana\n  host: db"],
    ...["dbpass", "tokenpass", "openpass"].map((k) => ["a.yml", `${k}: poletje`, `${k}: [zakrito]`] as const),
    ["a.ini", "smtp_password=poletje;host=x", "smtp_password=[zakrito];host=x"],
    // samo locila so lahko geslo; prazno, oklepaj in zvezdice niso
    ["a.yml", 'db_password: "!@#$%^&*"', 'db_password: "[zakrito]"'], ["a.env", "DB_PASSWORD=!@#$%^&*", "DB_PASSWORD=[zakrito]"], ["a.yml", "db_password: >123456", "db_password: [zakrito]"], ["my.cnf", "db_password=kratko9x", "db_password=[zakrito]"],
    ["a.yml", 'db_password: "{!@#$%^&*"', 'db_password: "[zakrito]"'], ["a.json", '{"token":[]}},', '{"token":[]}},'], ["a.yml", "db_password: ********", "db_password: ********"], ["a.json", '"db_password": "••••••"', '"db_password": "••••••"'], ["a.env", "DB_PASSWORD=-----", "DB_PASSWORD=-----"], ["a.json", '"credentials": "**/*"', '"credentials": "**/*"'],
    ["settings.py", "SECRET_KEY = 'django-insecure-k3j9$x!q2m@zz'", "SECRET_KEY = '[zakrito]'"],
    // nezakljucen narekovaj, narekovaj ali locilo sredi vrednosti in na zacetku; prazna vrednost soseda ne vzame
    ["a.env", `DB_PASSWORD='kratko9x`, "DB_PASSWORD=[zakrito]"], ["a.env", `api_key="7"q9x`, "api_key=[zakrito]"], ["a.env", "api_key=;q9x,8;1a", "api_key=[zakrito]"], ["a.ini", "geslo_x=1;secret=;y=2", "geslo_x=1;secret=;y=2"],
    ["a.yml", "passphrase: poletje", "passphrase: [zakrito]"],
    ["a.yml", "geslo_baze:\n  password: |\n    prva\n\n    druga\n  host: x", "geslo_baze:\n  password: |\n    [zakrito]\n\n    [zakrito]\n  host: x"],
    ["a.yml", "password:\n  poletje\nhost: x", "password:\n  [zakrito]\nhost: x"],
    // konci vrstic CRLF, komentar in zamik bloka
    ["a.yml", "client_secret: |\r\n  prva\r\n\r\n  druga\r\nhost: x\r\n", "client_secret: |\r\n  [zakrito]\r\n\r\n  [zakrito]\r\nhost: x\r\n"],
    ["a.yml", "password:\r\n  poletje moje\r\nhost: x", "password:\r\n  [zakrito]\r\nhost: x"],
    ["a.yml", "password: | # za bazo\n  poletje", "password: | # za bazo\n  [zakrito]"],
    ["a.yml", "password: |2-\n    poletje", "password: |2-\n    [zakrito]"],
    ["a.yml", "client_secret: # za bazo\n  poletje", "client_secret: # za bazo\n  [zakrito]"],
    ["a.yml", "client_secret: ${PG:-kratko9x}", "client_secret: [zakrito]"],
    [".env.production", "CLIENT_SECRET=kratko9x", "CLIENT_SECRET=[zakrito]"],
    ["pod/.env.local", "CLIENT_SECRET=kratko9x", "CLIENT_SECRET=[zakrito]"],
    ["a.properties", `x=AccountName=a;AccountKey=${nakljucno}==`, "x=AccountName=a;AccountKey=[zakrito]"],
    ["a.ts", `const accessToken = "${nakljucno}";`, 'const accessToken = "[zakrito]";'],
    ["a.py", `SECRET_KEY = 'django!${nakljucno}@#'`, "SECRET_KEY = '[zakrito]'"],
    ["a.md", `X-API-Key: ${nakljucno}`, "X-API-Key: [zakrito]"],
  ] as const) assert.equal(z(prej, ime), potem, prej);
  for (const [ime, b] of [
    ["a.yml", "token: ${{ secrets.GITHUB_TOKEN }}\nsecret: !Ref X\nmax_token: 4096\nuse_secret: true\ncredentials:\n  user: ana\ntoken:\n  - a"],
    ["a.json", '{"resetPassword": "Ponastavi svoje geslo", "token": {"type": "x"}, "secret": "", "key": "ime-tipke", "minipass": "^7.1.2", "tiktoken": "1.0.21-beta.1", "apiKey": "${API_KEY}"}'],
    ["a.ts", "const accessToken = getAccessTokenFromLocalStorage2(x);\nconst apiKey = props.apiKey;\ntype T = { token: string; secret: Buffer };\nif (token === drugiToken) return;"],
    ["a.ts", 'const storageKey = "lina-pogovor-v2-2026";\nconst tokenKey = "vrsta_nastavitev_2";'],
    ["a.yml", "permissions:\n  id-token: write\n  contents: read\ncompass: north\nbypass: vedno\ncsrf-token: latest"],
    ["a.json", '{"credentials": "include"}'],
    ["a.md", "Token: dobite ga v nastavitvah."],
  ] as const) assert.equal(z(b, ime), b, b);
  // cas je linearen tudi za tujo datoteko
  const zacetek = performance.now();
  for (const v of ["key", "key=", 'key="', "password: ", "a.key.", "secret'", "token=\\", "password:\n  "]) for (const ime of ["a.ts", "a.yml"]) z(v.repeat(100_000 / v.length), ime);
  assert.ok(performance.now() - zacetek < 5000);
});

test("koda v Zedu: geslo je samo niz v narekovajih ali IME=vrednost, vse drugo ostane, da ga Lina lahko spremeni", () => {
  const z = (b: string, ime: string) => zakriteVrstice(b, ime).join("\n");
  const dolg = "0123456789abcdef0123456789abcdef";
  for (const [prej, potem] of [
    ...["DB_PASSWORD=poletje2024", "export MYSQL_ROOT_PASSWORD=poletje", "DB_PASSWORD=481516", "DB_PASSWORD=ab,cd;ef", "DB_PASSWORD=${PG:-Zq7mTv9x}", "DB_PASSWORD=${PG-Zq7mTv9x}", "TOKEN=kratko9x",
      ...["(Zq7", "[Zq7", "{Zq7", "<Zq7", "this.Zq7", "str;Zq7", "Ab(Zq7"].map((v) => `DB_PASSWORD=${v}`)].map((b) => [b, `${b.split("=")[0]}=[zakrito]`]),
    ["DB_PASSWORD=poletje; npm start", "DB_PASSWORD=[zakrito]; npm start"],
    ['{ "dbPassword": "poletje2024" }', '{ "dbPassword": "[zakrito]" }'],
    ["SMTP_PASS='poletje2024'", "SMTP_PASS='[zakrito]'"],
    ["smtp_pass = 'poletje2024'; x('b')", "smtp_pass = '[zakrito]'; x('b')"],
    ["'db_password' => 'hunter2'", "'db_password' => '[zakrito]'"],
    ['if db_password == "hunter2":', 'if db_password == "[zakrito]":'],
    ['if (dbPassword !== "p@ssword") x("a1")', 'if (dbPassword !== "[zakrito]") x("a1")'],
    [`//registry.npmjs.org/:_authToken=${dolg}`, "//registry.npmjs.org/:_authToken=[zakrito]"],
    [`GITHUB_TOKEN: ${dolg}`, "GITHUB_TOKEN: [zakrito]"],
  ] as const) for (const ime of ["a.ts", "a.py", "Dockerfile", ""]) assert.equal(z(prej!, ime), potem, `${ime} ${prej}`);
  // vse izrazne oblike x vsa imena: v kodi nobena ni geslo
  const izrazi = ["!showPassword;", "!!user.password,", "8;", "'/reset-password',", "'/pot/1a',", "'../x1',", "'https://a.si/1',", "input2", "f'{x}'", "'{password1}'", '"Napačno geslo 1",', '"Obvezno!"', "hash1(x)", "a ? b1 : c2", "`${x}1`", "users[0].x1", 'form_data["password"]', "form.password2", "string;", "z.string().min(8)",
    "process.env.DB_PASSWORD;", "getpass.getpass()", '"password2"', "'confirm-password'", '"text"', "null;", "await f1();", "(e) => e.x1"];
  for (const ime of ["showPassword", "hasPassword", "min_password", "napaka_geslo", "smtp_pass", "clientSecret", "accessToken", "apiKey"]) for (const l of [" = ", ": ", " === ", " !== ", " => ", " := "]) for (const v of izrazi) assert.equal(z(`  ${ime}${l}${v}`, "a.ts"), `  ${ime}${l}${v}`);
  for (const b of ["DB_PASSWORD=$OLD_PASSWORD", "DB_PASSWORD=${X}", "DB_PASSWORD=${X:-$Y}", "DB_PASSWORD=${X:-}", "DB_PASSWORD=${X:?ni nastavljeno}", "DB_PASSWORD=$(cat /run/geslo)", "API_KEY=... node x.js", "by_pass", 'bypass === "x1a2"', 'const STORAGE_KEY = "lina-nastavitve-podokna-agentov-in-zaslona";']) assert.equal(z(b, "a.sh"), b);
});

test("matrika nastavitev: vsako skrivno ime v vsaki obliki zapisa; vrednosti ni v izhodu, sosednji kljuci in stevilo vrstic ostanejo", () => {
  const imena = ["geslo", "password", "passwd", "passphrase", "pwd", "secret", "token", "credential", "api_key", "apiKey", "api-key", "secret_key", "privateKey", "access_key", "encryption_key", "client_secret", "auth_token"];
  const oblike: Array<[string, (k: string, v: string) => string]> = [
    ["a.yml", (k, v) => `${k}: ${v}`], ["a.yml", (k, v) => `  ${k}:   "${v}" # opomba`], ["a.yml", (k, v) => `- ${k}: '${v}'`], ["a.yml", (k, v) => `"${k}": ${v}`],
    ["a.yaml", (k, v) => `${k}: |\n  ${v}`], ["a.yaml", (k, v) => `- ${k}: >-\n    ${v}\n\n    ${v}`], ["a.yaml", (k, v) => `${k}: |2+ # opomba\n    ${v}`], ["a.yaml", (k, v) => `${k}:\n  ${v}`], ["a.yaml", (k, v) => `x:\n  ${k}: # opomba\n    ${v}`],
    ["a.json", (k, v) => `{"${k}":"${v}"}`], ["a.json", (k, v) => `  "${k}" : "${v}",`], ["a.toml", (k, v) => `${k} = "${v}"`], ["a.ini", (k, v) => `${k}=${v}`], ["a.ini", (k, v) => `${k} = ${v}`], ["a.conf", (k, v) => `x=1;${k}=${v};y=2`], ["a.env", (k, v) => `${k}=${v},${v}"${v}`],
    [".env", (k, v) => `${k}=${v}`], [".env.local", (k, v) => `export ${k}='${v}'`], ["a.env", (k, v) => `${k}=\${X:-${v}}`], ["a.properties", (k, v) => `app.${k}=${v}`], ["a.tfvars", (k, v) => `${k} = "${v}"`],
  ];
  const uslo: string[] = [];
  let n = 0;
  for (const ime of imena) for (const k of [ime, `db_${ime}`, `x-${ime}`, ime.toUpperCase(), `MOJ_${ime.toUpperCase()}`]) for (const [datoteka, f] of oblike) for (const v of ["poletje", "kratko9x", "Zq7mTv9xKp2LsD8fGh3jW"]) for (const konec of ["\n", "\r\n"]) {
    const prej = `host: prva\n${f(k, v)}\nuser: ana\nport: 5432`.replaceAll("\n", konec);
    const potem = zakriteVrstice(prej, datoteka);
    n++;
    if (potem.join("\n").includes(v) || potem.length !== prej.split("\n").length || potem[0]!.trim() !== "host: prva" || potem.slice(-2).map((x) => x.trim()).join() !== "user: ana,port: 5432") uslo.push(`${datoteka} ${JSON.stringify(prej)} => ${JSON.stringify(potem.join("\n"))}`);
  }
  assert.deepEqual([uslo.length, uslo.slice(0, 5)], [0, []], `${n} primerov`);
});

test("izsek iz nastavitvene datoteke: tudi ena sama vrstica in datoteka zunaj projekta; kljuc na meji prostora je zakrit pred rezom", () => vMapi(async (d) => {
  const p = proces(d, { model: ["Pregledano."] });
  const izsek = (uri: string, text: string) => ({ type: "resource", resource: { uri, text } });
  await p.klici("session/prompt", { sessionId: await p.zacni(), prompt: [{ type: "text", text: "poglej" },
    izsek(`file://${CWD}/a.yml#L2:2`, "client_secret: kratko9x"), izsek(`file://${CWD}/a.yml#L2:3`, "client_secret: kratko8x\nhost: x"), izsek("file:///drugje/b.yml#L4:4", "client_secret: kratko7x")] });
  assert.match(p.vhodi[0]!, /--- izsek: a\.yml, vrstica 2 ---\nclient_secret: \[zakrito\]/);
  assert.doesNotMatch(p.vhodi[0]!, /kratko\dx/);
  // od kljuca bi pred zakrivanjem ostali samo 4 znaki
  await p.klici("session/prompt", { sessionId: await p.zacni(), prompt: [{ type: "text", text: "poglej" }, izsek(`file://${CWD}/a.ts`, `${"x".repeat(NAJVEC_PRILOGA_ACP - 5)}\n${["sk-", "a1B2".repeat(12)].join("")}`)] });
  assert.match(p.vhodi[1]!, /x\n\[KLJ\n--- konec izseka/);
}));

test("zakrita vrednost pod nevtralnim imenom: Lina je ne zamenja in oznake ne zapise, sosednjo nastavitev popravi in skrivnost na disku ostane", () => vMapi(async (d) => {
  const nakljucno = ["Zq7mTv9xKp2L", "sD8fGh3jW"].join("");
  const pot = `${CWD}/a.yml`;
  const izvirnik = `opomba: ${nakljucno}\nhost: a\n`;
  const sprememba = (staro: string, novo: string) => `Popravljeno.\n=== SPREMEMBA ${O}: a.yml ===\n=== STARO ${O} ===\n${staro}\n=== NOVO ${O} ===\n${novo}\n=== KONEC ${O} ===\n${ZAK}`;
  for (const [odgovor, nov] of [
    [sprememba("opomba: [zakrito]", "opomba: novo"), izvirnik],
    [sprememba("host: a", "host: b\nopomba: [zakrito]"), izvirnik],
    [nova("a.yml", "opomba: [zakrito]\nhost: b"), izvirnik],
    [sprememba("host: a", "host: b"), izvirnik.replace("host: a", "host: b")],
  ] as const) {
    const p = proces(d, { disk: { [pot]: izvirnik }, model: [odgovor, odgovor, odgovor] });
    await p.poziv(await p.zacni(), "uredi a.yml");
    assert.ok(p.vhodi[0]!.includes("opomba: [zakrito]\nhost: a") && !p.vhodi.join("").includes(nakljucno));
    assert.equal(p.disk.get(pot), nov, odgovor);
  }
}));

test("koda: oznaka v vrednosti, trojni narekovaji, predloga in ostanek za narekovajem ne skrijejo gesla (zunanji pregled 26. 12. 2026)", () => {
  const G = "zima-2026";
  for (const ime of ["a.ts", "a.py", "a.sh"]) {
    for (const b of [
      // oznako lahko podtakne avtor datoteke
      ...["[zakrito]", "[KLJUC]", "[GESLO]", "••••"].flatMap((o) => [`db_password="${G}${o}"`, `db_password="${o}${G}"`, `DB_PASSWORD=${G}${o}`, `apiToken = "${G}${o}"`, `password="${G}${o}"`]),
      `db_password = """${G}"""`, `db_password = '''${G}'''`, `const dbPassword = \`${G}\`;`, `const dbPassword = \`\${a}${G}\`;`, `const dbPassword = \`\${a} ${G}\`;`, `password = """${G}"""`, `password = \`${G}\``, `db_password = """\n${G}\n"""\nx = 1`,
      `DB_PASSWORD="\${A}"${G}`, `DB_PASSWORD="$A"'${G}'`, `DB_PASSWORD="\${A}"$(echo ${G})`, `db_password="$A"'${G}'`,
    ]) {
      const v = zakriteVrstice(b, ime);
      assert.ok(!v.join("\n").includes(G), `${ime} ${b} => ${v.join("|")}`);
      assert.equal(v.length, b.split("\n").length, b);
      assert.deepEqual(zakriteVrstice(v.join("\n"), ime), v, `ponovni prehod: ${b}`);
    }
    for (const b of ['db_password="[zakrito]"', 'db_password="••••••"', "DB_PASSWORD=[KLJUC]", "const dbPassword = `${cfg.a}`;", "const passwordKljuc = `pw-${id}`;", "const passwordPot = `/geslo/${id}`;", "const token = o[KLJUC];", 'const apiKey = `gw_${randomBytes(24).toString("base64url")}`;', 'const ZETON_OAUTH = `gho_${"Z9".repeat(20)}`;', 'DB_PASSWORD="$A"$B', 'DB_PASSWORD="$A" node a.js', 'x = """navodilo za geslo"""', 'password_help = """\nVnesi geslo za bazo.\n"""'])
      assert.deepEqual(zakriteVrstice(b, ime), b.split("\n"), `${ime} ${b}`);
  }
});

test("izsek: ena sama krajsa vrstica telesa zasebnega kljuca je oznacena, ime ali pot iz kode ostane (zunanji pregled 26. 12. 2026)", () => {
  const telo = ["MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEA", "AoIBAQC7VJTUt9Us8cKjMzEfYyjiWA4R4ypbHqGC0H0"].join("");
  for (const n of [39, 32, 24]) assert.equal(zakrijIzsek(`  ${telo.slice(20, 20 + n)}`, "a.ts"), "[KLJUC]", String(n));
  for (const v of ["NAJVEC_ZNAKOV_BRANJA", "zakrijNastavitve2", "src/components/grafi/Graf3D", "getUserProfileByEmailAddress", "a4474c8f91b2", "HttpURLConnection", "Uint8ArrayBuffer"]) assert.equal(zakrijIzsek(v, "a.ts"), v);
});

test("izid orodja MCP: nastavitve in rez zakrije enako kot datoteko, koda in navaden izid ostaneta (zunanji pregled 26. 12. 2026)", () => vMapi(async (d) => {
  const nakljucno = ["Zq7mTv9xKp2L", "sD8fGh3jW"].join("");
  const tek = async (izid: string, argumenti: Record<string, unknown> = {}) => {
    const p = proces(d, { model: [klicMcp("s/bere", argumenti), "Gotovo."], mcp: { ...most([{ streznik: "s", ime: "bere", samoBere: true }]), klic: async () => ({ ok: true, besedilo: izid, spremenjeno: false }) } });
    await p.poziv(await p.zacni(), "poglej");
    assert.equal(p.vhodi.length, 2);
    return p.vhodi[1]!;
  };
  for (const [izid, arg] of [
    ["DB_PASSWORD=zelenazaba"], ["db_password: zelenazaba\nhost: a", { path: "/p/config.yaml" }], ['{"db_password": "zelenazaba", "host": "a"}'], ["kind: Secret\nmetadata:\n  name: baza\ndata:\n  db-password: zelenazaba\n  host: a"],
    ["[baza]\nhost = a\ndb_password = zelenazaba"], ["<config><db><password>zelenazaba</password></db></config>"], ["db_password: zelenazaba"],
    // vsebina datoteke kot ubezni niz v JSON, tudi dvakrat ovita in odrezana sredi niza ali ubeznega znaka
    [JSON.stringify({ content: "db_password: zelenazaba\nhost: a" })], [JSON.stringify([{ type: "text", text: JSON.stringify({ db_password: "zelenazaba" }) }])], [JSON.stringify({ content: "app:\n  db_password: zelenazaba" }), { path: "a.yaml" }],
    ...[0, 1, 2, 3, 4, 5, 6].map((n): [string] => [JSON.stringify({ content: `db_password: zelenazaba\n${"p".repeat(n)}${"x: \"\u0001\"\n".repeat(6_000)}` })]), ["[[env]]\nname = \"DB_PASSWORD\"\nvalue = \"zelenazaba\"", { path: "a.toml" }],
    ["on: push\njobs:\n  a:\n    env:\n      db-password: zelenazaba\n    steps:\n      - run: |\n          npm ci\n          npm test"],
  ] as Array<[string, Record<string, unknown>?]>) {
    const v = await tek(izid, arg);
    assert.ok(v.includes("izid orodja") && !v.includes("zelenazaba"), `${izid.slice(0, 200)} => ${v.slice(-400)}`);
    if (izid.length > NAJVEC_IZIDA_MCP) assert.ok(v.includes("\\nx: "), "nedolzni del odrezanega niza ostane viden");
  }
  // rez pade v skrivnost: zakrije se pred rezom
  const dolg = await tek(`${"a ".repeat(9_990)}token: "${nakljucno}" konec ${"b ".repeat(3_000)}`);
  assert.ok(!dolg.includes(nakljucno.slice(0, 5)), "odrezek skrivnosti");
  const koda = "export function f(dbPassword: string) {\n  const token = getToken();\n  return { dbPassword: cfg.password, token };\n}";
  assert.ok((await tek(koda)).includes(koda));
  const predmet = "const nastavitve = {\n  dbPassword: vnos.geslo,\n  apiToken: preberiZeton,\n  host: naslov,\n};";
  assert.ok((await tek(predmet)).includes(predmet), "polja predmeta v kodi niso nastavitve");
  // sami ubezni narekovaji pred prelomom vrstice: vsak zacne iskanje znova (prej kvadraten cas)
  const zacetek = process.cpuUsage().user;
  await tek(`{"a":\n${'\\"'.repeat(19_000)}\n}`);
  assert.ok(process.cpuUsage(undefined).user - zacetek < 600_000, `${(process.cpuUsage().user - zacetek) / 1000} ms`);
  const vJson = JSON.stringify({ path: "a.ts", content: koda });
  assert.ok((await tek(vJson)).includes(vJson));
  assert.ok((await tek("Najdeni sta dve datoteki: a.ts in b.ts.")).includes("Najdeni sta dve datoteki: a.ts in b.ts."));
}));

test("zacetek datoteke je zakrit pred rezom in konec bloka nosi oznako poteze", () => vMapi(async (d) => {
  const kljuc = ["sk-", "a1B2".repeat(12)].join("");
  // rez pade 12 znakov v kljuc
  const p = proces(d, { model: ["Pregledano."], disk: { [`${CWD}/a.ts`]: `${"x\n".repeat((NAJVEC_ZNAKOV_BRANJA - 12) / 2)}${kljuc}\nkonec\n`, [`${CWD}/b.yml`]: "db_password: poletje\n--- konec vsebine ---\n" } });
  await p.poziv(await p.zacni(), "Preglej a.ts in b.yml");
  assert.match(p.vhodi[0]!, /--- vsebina: a\.ts \(prvih/);
  assert.ok(!p.vhodi[0]!.includes(kljuc.slice(0, 6)));
  assert.ok(p.vhodi[0]!.includes(`--- vsebina: b.yml ---\ndb_password: [zakrito]\n--- konec vsebine ---\n\n--- konec vsebine ${O} ---`));
}));

test("velika datoteka: model dobi zahtevani obseg vrstic in popravi konec; izbrane vrstice iz Zeda so prilozene; ponovljena zahteva ne vrti v prazno", () => vMapi(async (d) => {
  const vrstice = Array.from({ length: 4000 }, (_, i) => `vrstica ${i + 1} ${"x".repeat(20)}`);
  const pot = `${CWD}/velika.txt`;
  const a = proces(d, {
    disk: { [pot]: vrstice.join("\n") },
    model: [preberi("velika.txt, vrstice 3990–3992"), preberi("velika.txt, vrstica 9000"), `Popravljeno.\n=== SPREMEMBA ${O}: velika.txt ===\n=== STARO ${O} ===\n${vrstice[3990]}\n=== NOVO ${O} ===\nkonec\n=== KONEC ${O} ===\n${ZAK}`],
  });
  await a.poziv(await a.zacni(), "popravi konec");
  assert.ok(a.vhodi[1]!.includes(`--- vsebina: velika.txt, vrstice 3990–3992 od 4000 ---\n${vrstice.slice(3989, 3992).join("\n")}\n--- konec vsebine `));
  assert.match(a.vhodi[2]!, /velika\.txt: vrstice 9000 ni, datoteka ima 4000 vrstic/);
  assert.equal(a.disk.get(pot)!.split("\n")[3990], "konec");
  assert.ok(Math.max(...a.vhodi.map((v) => v.length)) <= 90_000);
  // predolg obseg: rez na celi vrstici, glava pove resnico in od kod naprej; vec obsegov v eni zahtevi; koncni prelom ni vrstica
  const p = proces(d, { disk: { [pot]: `${vrstice.join("\n")}\n` }, model: [preberi("velika.txt, vrstice 1000–3900"), `${preberi("velika.txt, vrstice 7-8, vrstica 10")}\n${preberi("velika.txt, vrstice 0")}`, "Vidim."] });
  await p.poziv(await p.zacni(), "beri");
  const g = /--- vsebina: velika\.txt, vrstice 1000–(\d+) od 4000 \(do 3900 ni bilo prostora; naprej zahtevaj od (\d+)\) ---\n([^]*?)\n--- konec/.exec(p.vhodi[1]!)!;
  assert.equal(Number(g[2]), Number(g[1]) + 1);
  assert.equal(g[3], vrstice.slice(999, Number(g[1])).join("\n"));
  // ena predolga vrstica: rez je povedan; vec zahtev: najnovejsa dobi prostor, prazen zacetek se ne pokaze
  const e = proces(d, { disk: { [pot]: `${"y".repeat(100_005)}\nkonec` }, model: [preberi("velika.txt, vrstice 1-2"), "Vidim."] });
  await e.poziv(await e.zacni(), "beri");
  assert.match(e.vhodi[1]!, /vrstice 1–1 od 2 \(vrstica je predolga: prvih \d+ od 100005 znakov\) \(do 2 ni bilo prostora; naprej zahtevaj od 2\) ---/);
  const n = proces(d, { disk: { [pot]: vrstice.join("\n") }, model: [preberi("velika.txt, vrstice 1000–2000"), preberi("velika.txt, vrstice 2100–3000"), preberi("velika.txt, vrstice 3100–3900,"), "Vidim."] });
  await n.poziv(await n.zacni(), "beri");
  assert.deepEqual([...n.vhodi[3]!.matchAll(/velika\.txt[^\n]*?vrstice (\d+)–/g)].map((x) => x[1]), ["3100", "2100", "1000"]);
  assert.match(n.vhodi[3]!, /začetek datoteke ni prikazan ---\n--- konec vsebine t1 ---/);
  // vec obsegov, kot jih gre v poziv: tisti brez prostora je imenovan, ne izpuscen
  const q = proces(d, { disk: { [pot]: vrstice.join("\n") }, model: [preberi("velika.txt, vrstice 1-900, 1000-1900, 2000-2900, 3000-3900"), "Vidim."] });
  await q.poziv(await q.zacni(), "beri");
  assert.match(q.vhodi[1]!, /^--- velika\.txt: za vrstice 1–900 ni bilo prostora ---$/m);
  assert.doesNotMatch(n.vhodi[3]!, /prvih 0 /);
  for (const o of ["7–8", "10–10", "1–1"]) assert.ok(p.vhodi[2]!.includes(`velika.txt, vrstice ${o} od 4000 ---`), o);
  assert.ok(Math.max(...p.vhodi.map((v) => v.length)) <= 90_000);
  const b = proces(d, { disk: { [pot]: vrstice.join("\n") }, model: [preberi("velika.txt, vrstice 5-1")] });
  await b.poziv(await b.zacni(), "beri");
  assert.equal(b.vhodi.length, 2);
  assert.ok(b.vhodi[1]!.includes(`vrstice 1–5 od 4000 ---\n${vrstice.slice(0, 5).join("\n")}\n---`));
  const c = proces(d, { disk: { [pot]: vrstice.join("\n") }, model: ["Vidim."] });
  await c.klici("session/prompt", { sessionId: await c.zacni(), prompt: [{ type: "text", text: "popravi to" }, { type: "resource_link", name: "velika.txt", uri: `${pathToFileURL(pot).href}#L3999:4000` }] });
  assert.ok(c.vhodi[0]!.includes(`--- vsebina: velika.txt, vrstice 3999–4000 od 4000 ---\n${vrstice.slice(3998).join("\n")}\n---`));
}));

test("stanje za telefon: zacetek, branje, cakanje na dovoljenje, konec; vrstice so kratke in brez vsebine datotek", () => vMapi(async (d) => {
  const a = proces(d, { model: [preberi("a.txt"), `Dodala.\n${nova("b.txt", "SKRITA-VSEBINA")}`], disk: { [`${CWD}/a.txt`]: "SKRITA-VSEBINA" } });
  const s = await a.zacni();
  await a.poziv(s, "naredi\nb");
  assert.deepEqual(a.dela.map((x) => `${x.stanje}: ${x.korak}`), ["dela: Začenjam.", "dela: Razmišljam.", "dela: Berem: a.txt", "dela: Razmišljam.", "caka: Čakam na dovoljenje v Zedu: Nova datoteka: b.txt", "dela: Zapisujem b.txt", "dela: Zapisala sem b.txt", "konec: Končano."]);
  // isti koraki v anglescini: katera velja, izbere prejemnik po jeziku vmesnika
  assert.deepEqual(a.dela.map((x) => x.korakEn), ["Starting.", "Thinking.", "Reading: a.txt", "Thinking.", "Waiting for permission in Zed: New file: b.txt", "Writing b.txt", "Wrote b.txt", "Finished."]);
  assert.ok(a.dela.every((x) => x.id === s && x.cwd === CWD && x.naloga === "naredi b"));
  assert.doesNotMatch(JSON.stringify(a.dela), /SKRITA/);
  // pot, ki jo branje zavrne, in mapa priloge zunaj projekta ne gresta na telefon
  const b = proces(d, { model: [preberi("/srv/zasebno/k.txt"), "Ne morem."] });
  await b.klici("session/prompt", { sessionId: await b.zacni(), prompt: [{ type: "text", text: "poglej" }, { type: "resource_link", uri: "file:///srv/zasebno/priloga%20ena.txt" }] });
  assert.deepEqual(b.dela.map((x) => x.korak).filter((k) => k.startsWith("Berem")), []);
  assert.match(b.vhodi[0]!, /\[priloga: priloga ena\.txt\]/);
  assert.doesNotMatch(JSON.stringify(b.dela), /zasebno/);
}));

test("pogovor, izbrisan v drugem oknu med potezo, se na disk ne vrne; tudi z naslednjim sporocilom ne, ne v oknu, ki ga je nalozilo", () => vMapi(async (d) => {
  let koncaj = () => {};
  const a = proces(d, { model: [() => new Promise((r) => (koncaj = () => r({ ok: true, text: nova("a.txt", "x") }))), "Vidim."], izbira: "vedno" });
  const s = await a.zacni();
  const poteza = a.poziv(s, "naredi");
  while (!a.vhodi.length) await cakaj(1);
  assert.equal((await readdir(path.join(d, "zed-seje"))).length, 1);
  await proces(d, { model: [] }).klici("session/delete", { sessionId: s });
  koncaj();
  await poteza;
  assert.equal(a.disk.get(`${CWD}/a.txt`), "x\n", "delo se dokonca");
  assert.deepEqual(await readdir(path.join(d, "zed-seje")), []);
  assert.equal((await a.poziv(s, "se nekaj")).result.stopReason, "end_turn");
  assert.deepEqual(await readdir(path.join(d, "zed-seje")), []);
  // izbris med potezami, okno pogovor samo nalozi
  const b = proces(d, { model: ["Prvo."] });
  const t = await b.zacni();
  await b.poziv(t, "prva");
  const c = proces(d, { model: ["Drugo."] });
  await c.nalozi(t);
  await proces(d, { model: [] }).klici("session/delete", { sessionId: t });
  await c.poziv(t, "druga");
  await b.poziv(t, "tretja");
  assert.deepEqual(await readdir(path.join(d, "zed-seje")), []);
}));

test("poteza daje znak zivljenja do konca; izklop spomina med potezo je ne pusti prekinjene; mapi sta 0700", () => vMapi(async (d) => {
  const s = sejeAcp(d, 10);
  const pot = path.join(d, "zed-seje", "lina-u.json");
  const x = (prekinjeno: boolean, naslov = "n") => ({ id: "lina-u", cwd: CWD, naslov, cas: new Date().toISOString(), potek: [], zadnje: [], stevilka: 1, zgodovina: [{ vloga: "uporabnik" as const, besedilo: "a" }], prekinjeno });
  const star = async () => {
    await utimes(pot, 1000, 1000);
    await cakaj(80);
    return (await stat(pot)).mtimeMs < 2_000_000;
  };
  await mkdir(path.join(d, "zed-seje"), { mode: 0o755 });
  await mkdir(path.join(d, "zed-dovoljenja"), { mode: 0o755 });
  await s.shrani(x(true));
  await dovoljenjaAcp(d).zapomni(CWD, "k");
  if (process.platform !== "win32") for (const m of ["zed-seje", "zed-dovoljenja"]) assert.equal((await stat(path.join(d, m))).mode & 0o777, 0o700, m);
  assert.equal(await star(), false, "med potezo");
  await s.shrani(x(false));
  assert.equal(await star(), true, "po koncu poteze");
  // spomin izklopljen med potezo: oznaka pade, nova vsebina se ne zapise
  await s.shrani(x(true));
  await nastaviSpominNalog(false, d);
  await s.shrani(x(false, "NOVO"));
  const z = JSON.parse(await readFile(pot, "utf8")) as S;
  assert.deepEqual([z.prekinjeno, z.naslov, "utrip" in z], [false, "n", false]);
  assert.equal(await star(), true);
  // drug proces (pogovora ne pozna) ga ob izklopljenem spominu ne spreminja; izbrisan pogovor se ne vrne
  await writeFile(pot, JSON.stringify({ ...z, prekinjeno: true }));
  await sejeAcp(d).shrani(x(false));
  assert.equal((JSON.parse(await readFile(pot, "utf8")) as S).prekinjeno, true);
  await s.izbrisi("lina-u");
  await s.shrani(x(false));
  assert.deepEqual(await readdir(path.join(d, "zed-seje")), []);
}));

test("napaka poteze: telefon dobi »Napaka.«, pogovor ostane na voljo drugemu oknu in v njem pise, zakaj se je ustavila", () => vMapi(async (d) => {
  const a = proces(d, { model: [() => Promise.reject(new Error("EIO"))] });
  const s = await a.zacni();
  assert.equal((await a.poziv(s, "naredi")).error.code, -32603);
  assert.deepEqual([a.dela.at(-1)!.korak, a.dela.at(-1)!.korakEn, a.dela.at(-1)!.stanje], ["Napaka.", "Error.", "konec"]);
  // »prekinjeno« bi z zivim procesom pomenilo zasedeno: drugo okno pogovora ne bi moglo odpreti
  assert.equal((JSON.parse(await readFile(path.join(d, "zed-seje", `${s}.json`), "utf8")) as S).prekinjeno, false);
  const b = proces(d, { model: ["Dobro."] });
  assert.equal((await b.nalozi(s)).error, undefined);
  assert.match(b.pogovor().at(-1)![1], /Zaradi napake sem se ustavila, preden sem končala/);
  await b.poziv(s, "nadaljuj");
  assert.equal(b.vhodi[0]!.split("naloga ni končana").length, 2, "nedokoncana naloga je v kontekstu natanko enkrat");
}));

test("»prekliči dovoljenja«: velja tudi ob prilozeni datoteki, za zapise v odprtih pogovorih in ko shramba odpove", () => vMapi(async (d) => {
  for (const pokvarjeno of [false, true]) {
    const a = proces(d, { model: [nova("a.txt", "1"), nova("b.txt", "2"), nova("c.txt", "3")], izbira: "vedno" });
    const [s, t] = [await a.zacni(), await a.zacni()];
    await a.poziv(s, "ena");
    await a.poziv(s, "dve");
    assert.equal(a.vprasanj(), 1, "»dovoli vse« velja");
    if (pokvarjeno) a.agent["o"].dovoljenja!.pozabi = async () => Promise.reject(new Error("EIO"));
    // iz drugega pogovora istega projekta
    const r = await a.klici("session/prompt", { sessionId: t, prompt: [{ type: "text", text: "Prekliči dovoljenja" }, { type: "resource_link", name: "a.txt", uri: pathToFileURL(`${CWD}/a.txt`).href }] });
    assert.equal(r.error, undefined);
    assert.equal(/še veljajo.*še enkrat/s.test(JSON.stringify(a.poslano)), pokvarjeno, "neuspel preklic se pove");
    assert.equal(a.vhodi.length, 2, "to ni naloga za model");
    await a.poziv(s, "tri");
    assert.equal(a.vprasanj(), 2, "po preklicu spet vprasa");
  }
}));

test("konec procesa med potezo: zapisana datoteka je v pogovoru na disku, ta ostane prekinjen; disk, ki se ne odzove, konca ne zadrzi", () => vMapi(async (d) => {
  let caka: (() => void) | undefined;
  const a = proces(d, { model: [nova("a.txt", "1"), () => new Promise(() => caka!())], izbira: "vedno" });
  const s = await a.zacni();
  // zapis pogovora po zapisu datoteke je pocasen: konec procesa ga mora pocakati
  const seje = a.agent["o"].seje!;
  const pravi = seje.shrani;
  let zapisov = 0;
  a.agent["o"].seje = { ...seje, shrani: async (x) => (zapisov++ && (caka?.(), await cakaj(60)), pravi(x)) };
  const zacetek = new Promise<void>((r) => (caka = r));
  void a.klici("session/prompt", { sessionId: s, prompt: [{ type: "text", text: "naredi" }] }).catch(() => undefined);
  await zacetek;
  await a.agent.zapri();
  const zapis = JSON.parse(await readFile(path.join(d, "zed-seje", `${s}.json`), "utf8")) as S;
  assert.equal(zapis.prekinjeno, true, "ob odprtju Lina pove, da je bila prekinjena");
  assert.match(JSON.stringify(zapis.zgodovina), /Zapisano: a\.txt/);
  const b = proces(d, { model: [() => new Promise(() => undefined)] });
  const t = await b.zacni();
  b.agent["o"].seje = { ...seje, shrani: () => new Promise(() => undefined) };
  void b.klici("session/prompt", { sessionId: t, prompt: [{ type: "text", text: "naredi" }] }).catch(() => undefined);
  await cakaj(5);
  const od = Date.now();
  await b.agent.zapri(50);
  assert.ok(Date.now() - od < 2000);
}));

test("zapis konca poteze odpove: ob utripu se ponovi, sicer bi pogovor drugemu oknu ostal zaklenjen; izbrisan se ne vrne", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => vMapi(async (d) => {
  // utrip sprozi preizkus sam: med brisanjem in pisanjem datoteke bi ponovitev »ni datoteke« stela za izbrisan pogovor
  t.mock.timers.enable({ apis: ["setInterval"] });
  const s = sejeAcp(d, 10);
  const mapa = path.join(d, "zed-seje");
  const x = (id: string, prekinjeno: boolean) => ({ id, cwd: CWD, naslov: "n", cas: new Date().toISOString(), potek: [], zadnje: [], stevilka: 1, zgodovina: [{ vloga: "uporabnik" as const, besedilo: "a" }], prekinjeno });
  const prekinjen = async (id: string) => (JSON.parse(await readFile(path.join(mapa, `${id}.json`), "utf8")) as S).prekinjeno as boolean;
  for (const id of ["lina-u", "lina-v"]) await s.shrani(x(id, true));
  // mapa na mestu zacasne datoteke ni prenosljiva; zapis odpove, ker je na mestu datoteke mapa
  for (const id of ["lina-u", "lina-v"]) { await rm(path.join(mapa, `${id}.json`)); await mkdir(path.join(mapa, `${id}.json`, "x"), { recursive: true }); await assert.rejects(s.shrani(x(id, false))); }
  // dokler dolg ni poravnan, pogovor utripa: drugo okno (Windows) ga ne sme imeti za zapuscenega
  const cilj = path.join(mapa, "lina-u.json"), utrip = async () => (await stat(cilj)).mtimeMs;
  await utimes(cilj, 1, 1);
  t.mock.timers.tick(10);
  for (let i = 0; i < 200 && (await utrip()) < 2000; i++) await cakaj(10);
  assert.ok((await utrip()) > 2000);
  await assert.rejects(s.shrani(x("lina-u", false)), "ponovitev ob utripu je koncana in dolg ostane");
  for (const id of ["lina-u", "lina-v"]) await rm(path.join(mapa, `${id}.json`), { recursive: true });
  await s.izbrisi("lina-v");
  await writeFile(path.join(mapa, "lina-u.json"), JSON.stringify({ v: 1, ...x("lina-u", true), pid: process.pid }));
  t.mock.timers.tick(10);
  for (let i = 0; i < 200 && (await prekinjen("lina-u").catch(() => true)); i++) await cakaj(10);
  assert.equal(await prekinjen("lina-u"), false);
  assert.deepEqual(await readdir(mapa), ["lina-u.json"]);
}));

test("»Ustavi vse«, vklopljen med branjem trajnega dovoljenja, klic orodja prepreci", () => vMapi(async (d) => {
  const klici: string[] = [];
  let ustavljeno = false;
  const a = proces(d, { model: [klicMcp("s/o"), "Gotovo."], mcp: most([{ kljuc: K1 }], klici), ustavljeno: () => ustavljeno });
  a.agent["o"].dovoljenja!.je = async () => (ustavljeno = true);
  await a.poziv(await a.zacni(), "naredi");
  assert.deepEqual([klici.length, a.vprasanj()], [0, 0]);
  assert.match(a.vhodi[1]!, /Klic ni bil izveden: Lastnik je ustavil vse/);
}));

test("dovoljenja: preklic za dovoljenjem velja; shramba: pot s skrivnostjo se izpusti, en sam prevelik vnos se skrajsa in pogovor ostane berljiv", () => vMapi(async (d) => {
  const dov = dovoljenjaAcp(d);
  for (let i = 0; i < 20; i++) {
    await Promise.all([dov.zapomni(CWD, K1), dov.pozabi(CWD)]);
    assert.equal(await dov.je(CWD, K1), false);
  }
  const seje = sejeAcp(d);
  const skrivna = `src/sk-ant-api03-${"aB3".repeat(20)}.ts`;
  await seje.shrani({ id: "lina-x", cwd: CWD, naslov: "n", cas: new Date().toISOString(), potek: [], zadnje: ["src/a.ts", skrivna], stevilka: 1, prekinjeno: false, zgodovina: [{ vloga: "agent", besedilo: `${"beseda ".repeat(28_571)}aa\u{1F600}${" beseda".repeat(400_000)}` }] });
  const s = (await seje.nalozi("lina-x")) as { zadnje: string[]; zgodovina: Array<{ besedilo: string }> };
  assert.deepEqual(s.zadnje, ["src/a.ts"]);
  assert.ok(s.zgodovina[0]!.besedilo.length > 199_000 && s.zgodovina[0]!.besedilo.length <= 200_000);
  assert.doesNotMatch(s.zgodovina[0]!.besedilo, /[\ud800-\udfff]/u);
}));
