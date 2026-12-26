import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { RezalnikVrstic } from "./lina-mcp.ts";
import { AgentAcp, SpremenjenaAcp } from "./zed-acp.ts";
import { simulacijaPlatforme } from "./platforma.server.ts";
import { diskAcp, idPredolge, modelAcp, odlomekZaZed, potNastavitevZeda, razlogMapeAcp, vnosZedAgenta, vpisiAgentaVZed, vstaviAgentaVJsonc } from "./zed-acp.server.ts";

const koren = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
async function dom() {
  const d = await realpath(await mkdtemp(path.join(tmpdir(), "lina-acp-")));
  const root = path.join(d, ".lina-podatki");
  await mkdir(root, { recursive: true });
  await mkdir(path.join(d, "Projekti", "stevec", "src"), { recursive: true });
  return { d, root, projekt: path.join(d, "Projekti", "stevec") };
}

test("mapa seje: dovoljena samo prava mapa pod domom, ne skrita, ne podatki Line, brez povezav", async () => {
  const { d, root, projekt } = await dom();
  assert.equal(await razlogMapeAcp(root, projekt, d), null);
  await mkdir(path.join(d, ".ssh"));
  await symlink(projekt, path.join(d, "povezava"));
  await writeFile(path.join(d, "datoteka"), "x");
  const vrinjena = path.join(d, "Projekti", "a\nDatoteke projekta:");
  await mkdir(vrinjena);
  assert.match((await razlogMapeAcp(root, vrinjena, d)) ?? "DOVOLJENA", /nadzorne/);
  for (const [mapa, vzorec] of [[d, /domači/], [path.dirname(d), /domači/], ["/etc", /domači/], [path.join(d, ".ssh"), /skrite/], [root, /skrite|podatkov/], [path.join(d, "povezava"), /povezavo/], [path.join(d, "ni"), /mape ni/], [path.join(d, "datoteka"), /ni mapa/], ["Projekti", /absolutna/], [`${projekt}/../stevec`, /absolutna/]] as const) {
    assert.match((await razlogMapeAcp(root, mapa, d)) ?? "DOVOLJENA", vzorec, mapa);
  }
});

test("disk: povezave in poti zunaj projekta niso dovoljene; pisanje ustvari podmape; seznam brez skritih in node_modules", async () => {
  const { d, projekt } = await dom();
  const disk = diskAcp();
  await writeFile(path.join(d, "skrivnost.txt"), "tajno");
  await symlink(path.join(d, "skrivnost.txt"), path.join(projekt, "povezava.txt"));
  await symlink(d, path.join(projekt, "ven"));
  await writeFile(path.join(projekt, "src", "a.ts"), "a\n");
  await mkdir(path.join(projekt, "node_modules", "x"), { recursive: true });
  await writeFile(path.join(projekt, "node_modules", "x", "i.js"), "x");
  await writeFile(path.join(projekt, ".env"), "KLJUC=1");
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "src", "a.ts")), true);
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "nova", "globoko", "b.ts")), true);
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "povezava.txt")), false);
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "ven", "skrivnost.txt")), false);
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "ven", "nova.txt")), false);
  assert.equal(await disk.dovoljena(projekt, path.join(d, "skrivnost.txt")), false);
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "src")), false);
  assert.equal(await disk.dovoljena(projekt, projekt), false);
  assert.deepEqual(await disk.beri(path.join(projekt, "povezava.txt")), { vrsta: "neberljiva" });
  assert.deepEqual(await disk.beri(path.join(projekt, "src", "a.ts")), { vrsta: "besedilo", besedilo: "a\n" });
  assert.deepEqual(await disk.beri(path.join(projekt, "ni.ts")), { vrsta: "ni" });
  await disk.pisi(path.join(projekt, "nova", "globoko", "b.ts"), "b\n", null);
  // krog 3: nova = izkljucno ustvarjanje (datoteka, ki nastane po preverbi, se ne prepise); obstojeca = brez ustvarjanja
  await assert.rejects(disk.pisi(path.join(projekt, "src", "a.ts"), "prepis", null));
  assert.equal(await readFile(path.join(projekt, "src", "a.ts"), "utf8"), "a\n");
  await assert.rejects(disk.pisi(path.join(projekt, "src", "ni-je.ts"), "x", ""));
  await disk.pisi(path.join(projekt, "src", "a.ts"), "a\n", "a\n");
  assert.equal(await readFile(path.join(projekt, "nova", "globoko", "b.ts"), "utf8"), "b\n");
  await assert.rejects(disk.pisi(path.join(projekt, "povezava.txt"), "prepis", "tajno"));
  await assert.rejects(disk.pisi(path.join(projekt, "ven", "x.txt"), "zunaj", null));
  assert.equal(await readFile(path.join(d, "skrivnost.txt"), "utf8"), "tajno");
  assert.deepEqual(await disk.seznam(projekt), ["povezava.txt", "nova/globoko/b.ts", "src/a.ts"].filter((p) => p !== "povezava.txt").sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b)));
});

test("nastavitve Zeda: nova datoteka nastane; obstojeci se doda samo agent_servers.lina, vse drugo ostane bajt za bajtom", async () => {
  const { d, root } = await dom();
  const vnos = vnosZedAgenta(root, "/opt/Lina/resources/lina/lina-acp.mjs", {});
  assert.deepEqual(vnos, { type: "custom", command: process.execPath, args: ["/opt/Lina/resources/lina/lina-acp.mjs"], env: { LINA_DATA: root } });
  assert.deepEqual(vnosZedAgenta(root, "/x/scripts/lina-acp.mts", { ELECTRON_RUN_AS_NODE: "1" }).args, ["--experimental-strip-types", "--no-warnings", "/x/scripts/lina-acp.mts"]);
  assert.equal(vnosZedAgenta(root, "/x/a.mjs", { ELECTRON_RUN_AS_NODE: "1" }).env.ELECTRON_RUN_AS_NODE, "1");
  const f = path.join(d, ".config", "zed", "settings.json");
  assert.equal(await vpisiAgentaVZed(vnos, f), "vpisano");
  assert.equal(await readFile(f, "utf8"), odlomekZaZed(vnos));
  assert.equal((await stat(f)).mode & 0o777, 0o600);
  assert.equal(await vpisiAgentaVZed(vnos, f), "ze");
  assert.deepEqual(await readdir(path.dirname(f)), ["settings.json"]);
  // obstojeca uporabnikova datoteka: vnos se doda, kopija prvotnega stanja ostane, pravice ostanejo, zacasnih datotek ni
  const prvotna = '// moje nastavitve\n{\n  "theme": "One Dark", // tema\n  "n": 12345678901234567890,\n}\n';
  await writeFile(f, prvotna);
  await chmod(f, 0o644);
  assert.equal(await vpisiAgentaVZed(vnos, f), "vpisano");
  const nova = await readFile(f, "utf8");
  assert.equal(nova, prvotna.replace('"n": 12345678901234567890,', `"n": 12345678901234567890,\n  "agent_servers": ${JSON.stringify({ lina: vnos }, null, 2).replace(/\n/g, "\n  ")}`));
  assert.equal((await stat(f)).mode & 0o777, 0o644);
  assert.equal(await readFile(`${f}.lina-kopija`, "utf8"), prvotna);
  assert.deepEqual((await readdir(path.dirname(f))).sort(), ["settings.json", "settings.json.lina-kopija"]);
  assert.equal(await vpisiAgentaVZed(vnos, f), "ze");
  // posodobitev Lininega vnosa (druga pot po nadgradnji): kopija ostane PRVOTNA
  const nov = vnosZedAgenta(root, "/usr/lib/lina/resources/lina/lina-acp.mjs", {});
  assert.equal(await vpisiAgentaVZed(nov, f), "vpisano");
  assert.equal(await readFile(f, "utf8"), nova.replace("/opt/Lina/resources/lina/lina-acp.mjs", "/usr/lib/lina/resources/lina/lina-acp.mjs"));
  assert.equal(await readFile(`${f}.lina-kopija`, "utf8"), prvotna);
  // datoteke, ki jih Lina ne spremeni: ni predmet, agent_servers ni predmet, uporabnikov lasten vnos »lina«, prazna, okvarjena, BOM, ni UTF-8
  const moj = JSON.stringify({ agent_servers: { lina: { type: "custom", command: "/moj/agent", args: [] } } });
  for (const besedilo of ["[1]", '{"agent_servers": 5}', moj, "", '{"a": 1', '{"a": 1} {"b": 2}', "\ufeff{}", '{"a": "\xff"}'.replace("\xff", "\u0000X"), '{"agent_servers":{},"agent_servers":{}}']) {
    await writeFile(f, besedilo);
    assert.equal(await vpisiAgentaVZed(vnos, f), "rocno", besedilo);
    assert.equal(await readFile(f, "utf8"), besedilo);
  }
  await writeFile(f, Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xe9, 0x22, 0x7d]));
  assert.equal(await vpisiAgentaVZed(vnos, f), "rocno");
  assert.equal((await readFile(f)).length, 9);
  // nastavitve kot simbolna povezava (dotfiles), viseca povezava, trda povezava: povezava in cilj ostaneta
  const cilj = path.join(d, "dotfiles-settings.json");
  await writeFile(cilj, JSON.stringify({ theme: "Moja" }));
  await mkdir(path.join(d, "povezane"));
  await symlink(cilj, path.join(d, "povezane", "settings.json"));
  await symlink(path.join(d, "ni-cilja.json"), path.join(d, "povezane", "viseca.json"));
  for (const ime of ["settings.json", "viseca.json"]) assert.equal(await vpisiAgentaVZed(vnos, path.join(d, "povezane", ime)), "rocno", ime);
  await link(cilj, path.join(d, "povezane", "trda.json"));
  assert.equal(await vpisiAgentaVZed(vnos, path.join(d, "povezane", "trda.json")), "rocno");
  assert.ok((await lstat(path.join(d, "povezane", "settings.json"))).isSymbolicLink());
  assert.equal(await readFile(cilj, "utf8"), JSON.stringify({ theme: "Moja" }));
  assert.deepEqual((await readdir(d)).filter((n) => n === "ni-cilja.json"), []);
  assert.deepEqual((await readdir(path.join(d, "povezane"))).sort(), ["settings.json", "trda.json", "viseca.json"]);
  // dva hkratna vpisa nove datoteke: eden ustvari, drugi vidi enak vnos
  const g = path.join(d, "nova", "settings.json");
  assert.deepEqual((await Promise.all([vpisiAgentaVZed(vnos, g), vpisiAgentaVZed(vnos, g)])).sort(), ["vpisano", "ze"]);
});

test("nastavitve Zeda na Windows: ob zasedeni datoteki Lina ne ponavlja in ne prepise hkratne spremembe uporabnika", async () => {
  const f = path.join(await realpath(await mkdtemp(path.join(tmpdir(), "zed-n-"))), "settings.json");
  await writeFile(f, '{ "theme": "Ena" }');
  const pravi = fsp.rename;
  let klicev = 0;
  fsp.rename = async (a, b) => {
    if (++klicev > 1) return pravi(a, b);
    await writeFile(f, '{ "theme": "Uporabnikova" }');
    throw Object.assign(new Error("zasedeno"), { code: "EPERM" });
  };
  simulacijaPlatforme.platforma = "win32";
  syncBuiltinESMExports();
  try {
    assert.equal(await vpisiAgentaVZed(vnosZedAgenta("/p", "/opt/lina-acp.mjs", {}), f), "rocno");
  } finally {
    fsp.rename = pravi;
    simulacijaPlatforme.platforma = null;
    syncBuiltinESMExports();
  }
  assert.equal(klicev, 1);
  assert.equal(await readFile(f, "utf8"), '{ "theme": "Uporabnikova" }');
});

test("vstaviAgentaVJsonc: novo besedilo je staro z enim vstavkom; razcleni se v staro vrednost z vnosom lina; sicer null", () => {
  const vnos = vnosZedAgenta("/d", "/opt/Lina/resources/lina/lina-acp.mjs", {});
  const jsonc = (t: string) => JSON.parse(t.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : " ")).replace(/,(\s*[}\]])/g, "$1"));
  const primeri = [
    "{}", "{ }", "{\n}\n", '{"a":1}', '{"a":1,}', '{\n  "a": 1 // konec\n}', '{\n  "a": 1, /* x */\n}', '{"a":{"b":[1,2,{"agent_servers":3}]}}',
    '{"agent_servers":{}}', '{"agent_servers":{ /* prazno */ }}', '{"agent_servers":{"drug":{"command":"x"}}}', '{"agent_servers":{"drug":{"command":"x"},},"z":1}',
    '{"s":"// ni komentar","t":"/* tudi ne */","u":"}\\"{","agent_servers":{"a":"lina"}}', '{"lina":1,"x":{"agent_servers":{"lina":2}}}',
    '{\r\n  "theme": "x"\r\n}\r\n', '{"a":1}// komentar brez konca vrstice', '{"__proto__":{"a":1},"constructor":2}',
    `{"agent_servers":{"lina":${JSON.stringify({ ...vnos, args: ["/staro/lina-acp.mjs"] })},"b":1}}`, `{"agent_servers":{"lina":{"type":"custom","command":"node","args":["--experimental-strip-types","--no-warnings","/a/lina-acp.mts"],"env":{}} // moj\n}}`,
  ];
  for (const stara of primeri) {
    const nova = vstaviAgentaVJsonc(stara, vnos);
    assert.equal(typeof nova, "string", stara);
    assert.notEqual(nova, "ze", stara);
    const [prej, potem] = [jsonc(stara), jsonc(nova as string)];
    assert.deepEqual(potem.agent_servers.lina, vnos, stara);
    assert.deepEqual(JSON.parse(JSON.stringify({ ...potem, agent_servers: { ...potem.agent_servers, lina: undefined } })), JSON.parse(JSON.stringify({ ...prej, agent_servers: { ...prej.agent_servers, lina: undefined } })), stara);
    // en sam vstavek ali ena zamenjava: skupna predpona in pripona pokrijeta celo staro besedilo (razen zamenjane vrednosti)
    let a = 0;
    while (a < stara.length && stara[a] === (nova as string)[a]) a++;
    let b = 0;
    while (b < stara.length - a && stara.at(-1 - b) === (nova as string).at(-1 - b)) b++;
    if (!stara.includes('"lina":{')) assert.equal(a + b, stara.length, stara);
    assert.equal(vstaviAgentaVJsonc(nova as string, vnos), "ze", stara);
  }
  for (const stara of ["", "[]", "1", '"x"', "null", "{", '{"a":1', '{"a":1}}', '{"a":1}{', '{"a":1 "b":2}', '{"a":[1 2]}', '{"a":"x\ny"}', "{/* odprt", '{"a":1} x', "{'a':1}", '{a:1}', '{"agent_servers":[]}', '{"agent_servers":null}', '{"agent_servers":{},"agent_servers":{}}', '{"agent_servers":{"lina":1,"lina":2}}', `{"agent_servers":{"lina":${JSON.stringify({ ...vnos, args: ["/a/lina-acp.mjs"] })},"lina":${JSON.stringify({ ...vnos, args: ["/b/lina-acp.mjs"] })}}}`, "{}/* odprt", '{"agent_servers":{"lina":{"command":"/moj"}}}', '{"agent_servers":{"lina":"x"}}', "\ufeff{}", '{"a":,}', "{,}", '{"a":1,,}'])
    assert.equal(vstaviAgentaVJsonc(stara, vnos), null, stara);
});

test("mapa podatkov Line prek simbolne povezave in mape kljucev lastnika niso mapa seje", async () => {
  const { d, projekt } = await dom();
  const prava = path.join(d, "Podatki", "lina");
  await mkdir(path.join(prava, "pod"), { recursive: true });
  await symlink(prava, path.join(d, "lina-povezava"));
  const root = path.join(d, "lina-povezava");
  for (const mapa of [prava, path.join(prava, "pod"), path.join(d, "Podatki")]) assert.match((await razlogMapeAcp(root, mapa, d)) ?? "DOVOLJENA", /podatkov/, mapa);
  assert.equal(await razlogMapeAcp(root, projekt, d), null);
});

test("disk: viseca povezava, neberljive datoteke (prevelika, binarna, Latin-1, brez pravice) niso »ni«", async () => {
  const { d, projekt } = await dom();
  const disk = diskAcp();
  await symlink(path.join(d, "ne-obstaja"), path.join(projekt, "visi"));
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "visi", "x.txt")), false);
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "visi", "pod", "x.txt")), false);
  await writeFile(path.join(projekt, "src", "a.ts"), "a\n");
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "src", "a.ts", "b")), false, "datoteka ni mapa");
  // mapa, v katero ne vidimo (brez pravice): ne vemo, kaj je v njej, zato pot ni »nova datoteka«
  await mkdir(path.join(projekt, "zaprta"));
  await chmod(path.join(projekt, "zaprta"), 0o000);
  if (process.getuid?.() !== 0) assert.equal(await disk.dovoljena(projekt, path.join(projekt, "zaprta", "x.txt")), false);
  await chmod(path.join(projekt, "zaprta"), 0o700);
  await writeFile(path.join(projekt, "velika.txt"), "x".repeat(2 * 1024 * 1024 + 1));
  await writeFile(path.join(projekt, "binarna.dat"), Buffer.from([1, 0, 2]));
  await writeFile(path.join(projekt, "latin1.txt"), Buffer.from([0x70, 0x6f, 0x9a, 0x74, 0x61]));
  await writeFile(path.join(projekt, "zaprta.txt"), "x");
  await chmod(path.join(projekt, "zaprta.txt"), 0o200);
  for (const ime of ["velika.txt", "binarna.dat", "latin1.txt", ...(process.getuid?.() === 0 ? [] : ["zaprta.txt"])]) assert.deepEqual(await disk.beri(path.join(projekt, ime)), { vrsta: "neberljiva" }, ime);
  await writeFile(path.join(projekt, "bom.txt"), "\uFEFFvsebina\n");
  assert.deepEqual(await disk.beri(path.join(projekt, "bom.txt")), { vrsta: "besedilo", besedilo: "\uFEFFvsebina\n" });
});

test("poskodovano stanje kljucev (ne vemo, kje so kljuci): nobena mapa ne dobi seje", async () => {
  const { d, root, projekt } = await dom();
  assert.equal(await razlogMapeAcp(root, projekt, d), null);
  await mkdir(path.join(root, "zaupno"), { recursive: true });
  await writeFile(path.join(root, "zaupno", "stanje.json"), JSON.stringify({ v: 1, lastnik: { odtis: "slab", mapa: path.join(d, "Kljuci") } }));
  await mkdir(path.join(d, "Kljuci"));
  for (const mapa of [projekt, path.join(d, "Kljuci")]) assert.match((await razlogMapeAcp(root, mapa, d)) ?? "DOVOLJENA", /prepovedana/, mapa);
});

test("pravi proces agenta: kodo pise oznaceni svetovalec (zakrito besedilo, brez posveta); zasebno pravilo in pravo stikalo »Ustavi vse« drzita", { skip: process.platform === "win32" }, async (t) => {
  const { d, root, projekt } = await dom();
  const bin = path.join(d, "bin");
  await mkdir(bin);
  // nadomestek programa svetovalca: zapise, kar dobi, in vrne novo datoteko z oznako iz poziva
  await writeFile(path.join(bin, "claude"), `#!/bin/sh
V=$(/bin/cat)
printf 'KLIC\\n%s %s\\n' "$V" "$*" >> "${path.join(d, "klici")}"
O=$(printf '%s' "$V $*" | /usr/bin/sed -n 's/.*=== DATOTEKA \\([a-z0-9]*\\):.*/\\1/p' | /usr/bin/head -n 1)
printf '=== DATOTEKA %s: nova.ts ===\\n<<<VSEBINA\\n=== KONEC %s ===\\n=== ZAKLJUCENO %s ===\\n' "$O" "$O" "$O"
`, { mode: 0o755 });
  // drugi oznaceni (grok tece samo v peskovniku bwrap): posvet bi ga vprasal in kodo prepisal
  await writeFile(path.join(bin, "grok"), "#!/bin/sh\n", { mode: 0o755 });
  await writeFile(path.join(bin, "bwrap"), `#!/bin/sh\nprintf 'POSVET\\n' >> "${path.join(d, "klici")}"\necho Prepisano.\n`, { mode: 0o755 });
  await writeFile(path.join(root, "svetovalec-narocnina"), "");
  await writeFile(path.join(root, "svetovalec.json"), JSON.stringify({ agenti: ["claude", "grok"] }));
  const otrok = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", path.join(koren, "scripts", "lina-acp.mts")], { env: { PATH: bin, HOME: d, TMPDIR: d, LINA_DATA: root }, stdio: ["pipe", "pipe", "ignore"] });
  t.after(() => otrok.kill("SIGKILL"));
  let izhod = "";
  otrok.stdout.setEncoding("utf8").on("data", (k: string) => (izhod += k));
  let id = 0;
  let vprasanj = 0;
  let predOdgovorom = async () => {};
  const klici = async (method: string, params: unknown) => {
    const moj = ++id;
    let odgovorjenih = 0;
    const prej = izhod.length;
    otrok.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: moj, method, params })}\n`);
    for (const rok = Date.now() + 60_000; Date.now() < rok; await new Promise((r) => setTimeout(r, 20))) {
      const v = izhod.slice(prej, izhod.lastIndexOf("\n") + 1).split("\n").filter(Boolean).map((x) => JSON.parse(x) as Record<string, any>);
      for (const x of v.filter((y) => y.method === "session/request_permission").slice(odgovorjenih)) {
        odgovorjenih++;
        vprasanj++;
        await predOdgovorom();
        otrok.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: x.id, result: { outcome: { outcome: "selected", optionId: "dovoli" } } })}\n`);
      }
      const odgovor = v.find((x) => x.id === moj && !x.method);
      if (odgovor) return { odgovor, besedilo: JSON.stringify(v.filter((x) => x.method === "session/update")) };
    }
    throw new Error(`ni odgovora na ${method}`);
  };
  await klici("initialize", { protocolVersion: 1 });
  const sessionId = (await klici("session/new", { cwd: projekt, mcpServers: [] })).odgovor.result.sessionId as string;
  const vprasaj = (text: string) => klici("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
  const dnevnik = () => readFile(path.join(d, "klici"), "utf8").catch(() => "");
  const steviloKlicev = async () => (await dnevnik()).split("\n").filter((v) => v === "KLIC").length;
  const nova = path.join(projekt, "nova.ts");
  const stikalo = path.join(root, "avtonomija.json");
  // zasebno pravilo: koda projekta ne gre k svetovalcu
  await writeFile(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, zasebnoLokalno: true }));
  assert.match((await vprasaj("naredi nova.ts")).besedilo, /kode projekta ne pošiljam v oblak/);
  assert.equal(await steviloKlicev(), 0);
  await rm(path.join(root, "izbira-mozganov.json"));
  // stikalo, kot ga zapise »Ustavi vse«, in neberljivo stikalo: brez vprasanja in brez zapisa
  for (const vsebina of [JSON.stringify({ ustavljeno: true }), "{pokvarjeno"]) {
    await writeFile(stikalo, vsebina);
    assert.match((await vprasaj("naredi nova.ts")).besedilo, /Lastnik je ustavil vse/, vsebina);
    assert.deepEqual([vprasanj, await lstat(nova).catch(() => null)], [0, null]);
  }
  await rm(stikalo);
  // lastnik ustavi, ko dovoljenje ze caka: »dovoli« po tem ne zapise
  predOdgovorom = () => writeFile(stikalo, JSON.stringify({ ustavljeno: true }));
  assert.match((await vprasaj("naredi nova.ts")).besedilo, /Lastnik je ustavil vse/);
  assert.deepEqual([vprasanj, await lstat(nova).catch(() => null)], [1, null]);
  await rm(stikalo);
  predOdgovorom = async () => {};
  await vprasaj("naredi nova.ts, geslo je poletje2024!");
  assert.equal(await readFile(nova, "utf8"), "<<<VSEBINA\n");
  // oznacena sta dva, posveta (ki bi kodo prepisal) pa ni bilo
  const vodi = (await readFile(path.join(root, "svetovanja.jsonl"), "utf8")).split("\n").filter(Boolean).map((v) => JSON.parse(v) as Record<string, unknown>);
  assert.deepEqual([vodi.length, vodi.filter((v) => v.posvet).length], [4, 0]);
  assert.ok(!(await dnevnik()).includes("POSVET"));
  assert.ok((await dnevnik()).includes("[GESLO]") && !(await dnevnik()).includes("poletje2024"));
});

test("proces lina-acp.mts: na stdout samo JSON-RPC; pozdrav, seja v dovoljeni mapi, zavrnitev skrite mape; stanje dela za telefon", async () => {
  const { d, root, projekt } = await dom();
  const otrok = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", path.join(koren, "scripts", "lina-acp.mts")], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: d, USERPROFILE: d, TMPDIR: d, TEMP: d, TMP: d, LINA_DATA: root }, stdio: ["pipe", "pipe", "pipe"] });
  let izhod = "";
  otrok.stdout.setEncoding("utf8").on("data", (k: string) => (izhod += k));
  const poslji = (s: unknown) => otrok.stdin.write(`${JSON.stringify(s)}\n`);
  poslji({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } } } });
  poslji({ jsonrpc: "2.0", id: 1, method: "session/new", params: { cwd: projekt, mcpServers: [] } });
  poslji({ jsonrpc: "2.0", id: 2, method: "session/new", params: { cwd: root, mcpServers: [] } });
  const zacetek = Date.now();
  while (izhod.split("\n").filter(Boolean).length < 3 && Date.now() - zacetek < 30_000) await new Promise((r) => setTimeout(r, 50));
  // poteza brez modela: stanje za telefon mora imeti konec, tudi ce se proces konca takoj po odgovoru
  const id = izhod.split("\n").filter(Boolean).map((v) => JSON.parse(v) as Record<string, any>).find((v) => v.id === 1)!.result.sessionId as string;
  const prej = izhod.length;
  poslji({ jsonrpc: "2.0", id: 3, method: "session/prompt", params: { sessionId: id, prompt: [{ type: "text", text: "prekliči dovoljenja" }] } });
  while (!izhod.slice(prej).includes('"id":3') && Date.now() - zacetek < 30_000) await new Promise((r) => setTimeout(r, 5));
  // predolga vrstica: odgovor nosi id zahteve, sicer bi Zed cakal v tisini
  poslji({ jsonrpc: "2.0", id: 9, method: "session/prompt", params: { sessionId: id, prompt: [{ type: "text", text: "a".repeat(4 * 1024 * 1024) }] } });
  while (!izhod.slice(prej).includes('"id":9') && Date.now() - zacetek < 30_000) await new Promise((r) => setTimeout(r, 5));
  otrok.stdin.end();
  const koda = await new Promise((r) => otrok.once("exit", r));
  const vrstice = izhod.split("\n").filter(Boolean).map((v) => JSON.parse(v) as Record<string, any>).filter((v) => v.method !== "session/update");
  assert.equal(koda, 0);
  assert.equal(vrstice.length, 5);
  assert.equal(vrstice.find((v) => v.id === 9)!.error.code, -32600);
  assert.equal(vrstice.find((v) => v.id === 3)!.result.stopReason, "end_turn");
  const delo = JSON.parse(await readFile(path.join(root, "zed-delo", `${id}.json`), "utf8"));
  assert.deepEqual([delo.stanje, delo.naloga, delo.cwd], ["konec", "prekliči dovoljenja", projekt]);
  assert.equal(vrstice.find((v) => v.id === 0)!.result.protocolVersion, 1);
  assert.match(vrstice.find((v) => v.id === 1)!.result.sessionId, /^lina-/);
  assert.equal(vrstice.find((v) => v.id === 2)!.error.code, -32602);
});

test("pregled po lecah: disk - trda povezava, mape prek povezave, cev, zamenjana mapa seje, atomaren zapis", async () => {
  const { d, projekt } = await dom();
  const disk = diskAcp();
  await writeFile(path.join(d, "skrivnost.txt"), "tajno");
  // trda povezava na datoteko zunaj projekta: ne bere in ne pise
  await link(path.join(d, "skrivnost.txt"), path.join(projekt, "trda.txt"));
  assert.deepEqual(await disk.beri(path.join(projekt, "trda.txt")), { vrsta: "neberljiva" });
  await assert.rejects(disk.pisi(path.join(projekt, "trda.txt"), "prepis", "tajno"));
  assert.equal(await readFile(path.join(d, "skrivnost.txt"), "utf8"), "tajno");
  // mkdir -p ne sme ustvariti map skozi povezavo
  await symlink(d, path.join(projekt, "ven"));
  await assert.rejects(disk.pisi(path.join(projekt, "ven", "a", "b", "x.txt"), "z", null));
  assert.equal(await lstat(path.join(d, "a")).catch(() => null), null);
  // cev na poti obstojece ali nove datoteke ne obesi zapisa
  execFileSync("mkfifo", [path.join(projekt, "cev.txt")]);
  for (const staro of ["", null]) await assert.rejects(Promise.race([disk.pisi(path.join(projekt, "cev.txt"), "a", staro), new Promise((_r, zavrni) => setTimeout(() => zavrni(new Error("OBVISEL")), 2000).unref())]), (e: Error) => e.message !== "OBVISEL");
  // atomaren zapis obstojece datoteke: pravice ostanejo, zacasna datoteka ne ostane
  const a = path.join(projekt, "src", "a.ts");
  await writeFile(a, "staro\n", { mode: 0o600 });
  await disk.pisi(a, "novo\n", "staro\n");
  assert.equal(await readFile(a, "utf8"), "novo\n");
  assert.equal((await stat(a)).mode & 0o777, 0o600);
  assert.deepEqual((await readdir(path.join(projekt, "src"))).filter((i) => i.includes(".tmp")), []);
  // mapa seje, po session/new zamenjana s povezavo: nic vec ni dovoljeno
  assert.equal(await disk.dovoljena(projekt, a), true);
  await mkdir(path.join(d, "zunaj"));
  await writeFile(path.join(d, "zunaj", "a.ts"), "zunaj\n");
  await rename(projekt, `${projekt}-prej`);
  await symlink(path.join(d, "zunaj"), projekt);
  assert.equal(await disk.dovoljena(projekt, path.join(projekt, "a.ts")), false);
  // krog 4: ista vrata za vse operacije - seznam ne izda imen, branje in pisanje skozi zamenjano mapo ne gresta
  assert.deepEqual(await disk.seznam(projekt), []);
  assert.deepEqual(await disk.beri(path.join(projekt, "a.ts")), { vrsta: "neberljiva" });
  await assert.rejects(disk.pisi(path.join(projekt, "a.ts"), "prepis", "zunaj\n"));
  await assert.rejects(disk.pisi(path.join(projekt, "nova.ts"), "x", null));
  assert.deepEqual(await readdir(path.join(d, "zunaj")), ["a.ts"]);
  assert.equal(await readFile(path.join(d, "zunaj", "a.ts"), "utf8"), "zunaj\n");
});

test("krog 4: pravice obstojece datoteke ostanejo tudi nad umask (0775); mapa seje v node_modules ni dovoljena", async () => {
  const { d, root, projekt } = await dom();
  const a = path.join(projekt, "skripta.sh");
  await writeFile(a, "#!/bin/sh\n");
  await chmod(a, 0o775);
  const prej = process.umask(0o022);
  try {
    await diskAcp().pisi(a, "#!/bin/sh\necho\n", "#!/bin/sh\n");
  } finally {
    process.umask(prej);
  }
  assert.equal((await stat(a)).mode & 0o777, 0o775);
  await mkdir(path.join(projekt, "node_modules", "pkg"), { recursive: true });
  assert.match((await razlogMapeAcp(root, path.join(projekt, "node_modules", "pkg"), d)) ?? "DOVOLJENA", /node_modules/);
});

test("pregled po lecah: lastnikova prepovedana mapa (veljavno stanje) ni mapa seje, tudi njena podmapa in nadmapa ne", async () => {
  const { d, root } = await dom();
  for (const m of ["Projekti/tajno/pod", "Drugo/stevec"]) await mkdir(path.join(d, m), { recursive: true });
  assert.equal(await razlogMapeAcp(root, path.join(d, "Projekti", "tajno"), d), null);
  await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape: [], naloge: [], agenti: {}, prepovedane: [path.join(d, "Projekti", "tajno")] }));
  for (const m of ["Projekti/tajno", "Projekti/tajno/pod", "Projekti"]) assert.match((await razlogMapeAcp(root, path.join(d, m), d)) ?? "DOVOLJENA", /prepovedan/, m);
  assert.equal(await razlogMapeAcp(root, path.join(d, "Drugo", "stevec"), d), null);
});

test("pregled po lecah: nastavitve Zeda - cev ali ogromna datoteka ne ustavi vpisa; zacasna datoteka ne ostane", async () => {
  const { d, root } = await dom();
  const vnos = vnosZedAgenta(root, "/opt/Lina/resources/lina/lina-acp.mjs", {});
  const mapa = path.join(d, "zed");
  await mkdir(mapa);
  execFileSync("mkfifo", [path.join(mapa, "cev.json")]);
  await writeFile(path.join(mapa, "velika.json"), `{"a":"${"x".repeat(1024 * 1024)}"}`);
  for (const ime of ["cev.json", "velika.json"]) assert.equal(await Promise.race([vpisiAgentaVZed(vnos, path.join(mapa, ime)), new Promise((r) => setTimeout(() => r("OBVISEL"), 2000).unref())]), "rocno", ime);
  assert.equal(await vpisiAgentaVZed(vnos, path.join(mapa, "nova.json")), "vpisano");
  assert.deepEqual((await readdir(mapa)).sort(), ["cev.json", "nova.json", "velika.json"]);
  assert.equal((await stat(path.join(mapa, "nova.json"))).mode & 0o777, 0o600);
});

test("krog 5: agent s PRAVIM diskom ustvari novo datoteko v novi mapi in spremeni obstojeco", async () => {
  const { projekt } = await dom();
  await writeFile(path.join(projekt, "a.ts"), "x=1\ny=1\n");
  const O = "t1";
  const odgovori = [`=== PREBERI ${O}: a.ts ===`, `=== DATOTEKA ${O}: src/novo/globoko/x.ts ===\nexport const x = 1;\n=== KONEC ${O} ===\n=== SPREMEMBA ${O}: a.ts ===\n=== STARO ${O} ===\ny=1\n=== NOVO ${O} ===\ny=2\n=== KONEC ${O} ===\n=== ZAKLJUCENO ${O} ===`];
  const poslano: Array<Record<string, any>> = [];
  let klic = 0;
  const agent: AgentAcp = new AgentAcp({
    poslji: (s) => {
      const m = s as Record<string, any>;
      poslano.push(m);
      if (m.method === "session/request_permission") queueMicrotask(() => agent.obVrstici(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { outcome: { outcome: "selected", optionId: "dovoli" } } })));
    },
    model: async () => ({ ok: true, text: odgovori[Math.min(klic++, 1)]! }),
    ustavljeno: async () => false,
    preveriMapo: async () => null,
    disk: diskAcp(),
    novId: () => "s",
    novaOznaka: () => O,
  });
  const klici = async (id: number, method: string, params: unknown) => {
    agent.obVrstici(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    for (let i = 0; i < 3000; i++) {
      const r = poslano.find((m) => m.id === id && !m.method);
      if (r) return r;
      await new Promise((r2) => setTimeout(r2, 1));
    }
    throw new Error(`ni odgovora na ${method}`);
  };
  await klici(1, "initialize", { protocolVersion: 1 });
  const s = (await klici(2, "session/new", { cwd: projekt, mcpServers: [] })).result.sessionId;
  assert.deepEqual((await klici(3, "session/prompt", { sessionId: s, prompt: [{ type: "text", text: "naredi" }] })).result, { stopReason: "end_turn" });
  assert.equal(await readFile(path.join(projekt, "src", "novo", "globoko", "x.ts"), "utf8"), "export const x = 1;\n");
  assert.equal(await readFile(path.join(projekt, "a.ts"), "utf8"), "x=1\ny=2\n");
  // nova datoteka v mapi, do katere vodi povezava, ostane neberljiva (ne »ni«)
  await symlink(path.dirname(projekt), path.join(projekt, "ven"));
  assert.deepEqual(await diskAcp().beri(path.join(projekt, "ven", "novo", "x.ts")), { vrsta: "neberljiva" });
  assert.deepEqual(await diskAcp().beri(path.join(projekt, "ni", "mape", "x.ts")), { vrsta: "ni" });
});

test("mozgani agenta: dovolj je en delujoc svetovalec - prevzame, ko modela ni ali ne odgovori; kljuca ponudnika ne zahteva", async () => {
  const s = new AbortController().signal;
  const klici: string[] = [];
  const ponudnik = (izid: Awaited<ReturnType<NonNullable<Parameters<typeof modelAcp>[1]>["ponudnik"] & {}>>) => async () => (klici.push("ponudnik"), izid);
  const svetovalec = (izid: { ok: true; besedilo: string } | { ok: false; razlog: string } | null) => async () => (klici.push("svetovalec"), izid);
  const dober = { ok: true as const, besedilo: "ODGOVOR SVETOVALCA" };
  const tek = async (o: Parameters<typeof modelAcp>[1]) => (klici.length = 0, [await modelAcp("/ni", o)("sistem", "besedilo", s), [...klici]] as const);
  // modela ni -> svetovalec
  assert.deepEqual(await tek({ ponudnik: ponudnik(null), svetovalec: svetovalec(dober), svetovalciPrvi: async () => false }), [{ ok: true, text: "ODGOVOR SVETOVALCA" }, ["ponudnik", "svetovalec"]]);
  // model ne odgovori (ni dobroimetja, neveljaven kljuc) -> svetovalec, brez sporocila o kljucu
  assert.deepEqual(await tek({ ponudnik: ponudnik({ ok: false, sporocilo: "Gemini: ključ ni veljaven" }), svetovalec: svetovalec(dober), svetovalciPrvi: async () => false }), [{ ok: true, text: "ODGOVOR SVETOVALCA" }, ["ponudnik", "svetovalec"]]);
  // model odgovori -> svetovalca ne klice
  assert.deepEqual(await tek({ ponudnik: ponudnik({ ok: true, text: "MODEL" }), svetovalec: svetovalec(dober), svetovalciPrvi: async () => false }), [{ ok: true, text: "MODEL" }, ["ponudnik"]]);
  // lastnik je izbral svetovalce za mozgane -> svetovalec prvi, modela ne klice
  assert.deepEqual(await tek({ ponudnik: ponudnik({ ok: true, text: "MODEL" }), svetovalec: svetovalec(dober), svetovalciPrvi: async () => true }), [{ ok: true, text: "ODGOVOR SVETOVALCA" }, ["svetovalec"]]);
  // svetovalci prvi, a ne odgovorijo -> model; svetovalec se ne klice drugic
  assert.deepEqual(await tek({ ponudnik: ponudnik({ ok: true, text: "MODEL" }), svetovalec: svetovalec({ ok: false, razlog: "Svetovalec ni odgovoril" }), svetovalciPrvi: async () => true }), [{ ok: true, text: "MODEL" }, ["svetovalec", "ponudnik"]]);
  // svetovalci prvi in nobeden ne odgovori: svetovalec se ne klice drugic
  assert.deepEqual(await tek({ ponudnik: ponudnik({ ok: false, sporocilo: "x" }), svetovalec: svetovalec({ ok: false, razlog: "Svetovalec ni odgovoril" }), svetovalciPrvi: async () => true }), [{ ok: false, sporocilo: "Svetovalec ni odgovoril" }, ["svetovalec", "ponudnik"]]);
  // nobeden: razlog svetovalca (zasebno pravilo), ne zahteva po kljucu
  assert.deepEqual(await tek({ ponudnik: ponudnik({ ok: false, sporocilo: "Gemini: ključ ni veljaven" }), svetovalec: svetovalec({ ok: false, razlog: "Zasebno pravilo: kode projekta ne pošiljam v oblak." }), svetovalciPrvi: async () => false }), [{ ok: false, sporocilo: "Zasebno pravilo: kode projekta ne pošiljam v oblak." }, ["ponudnik", "svetovalec"]]);
  // ni svetovalca: sporocilo ponudnika ostane; ni nicesar: jasno sporocilo
  assert.deepEqual((await tek({ ponudnik: ponudnik({ ok: false, sporocilo: "OpenRouter: ni dobroimetja" }), svetovalec: svetovalec(null), svetovalciPrvi: async () => false }))[0], { ok: false, sporocilo: "OpenRouter: ni dobroimetja" });
  assert.match(((await tek({ ponudnik: ponudnik(null), svetovalec: svetovalec(null), svetovalciPrvi: async () => false }))[0] as { sporocilo: string }).sporocilo, /ni izbranega modela in ni označenega svetovalca/);
  // izbrani model vrze in svetovalca ni: sporocilo ne trdi, da model ni izbran
  assert.deepEqual((await tek({ ponudnik: async () => { throw new Error("x"); }, svetovalec: svetovalec(null), svetovalciPrvi: async () => false }))[0], { ok: false, sporocilo: "izbrani model ni odgovoril" });
  // svetovalec gre mimo callProvider: geslo zakrije ze modelAcp, na obeh mestih klica
  for (const prvi of [true, false]) {
    const prejel: string[] = [];
    await modelAcp("/ni", { ponudnik: ponudnik(null), svetovalec: async (_s, b) => (prejel.push(b), dober), svetovalciPrvi: async () => prvi })("sistem", "geslo je poletje2024!", s);
    assert.deepEqual(prejel, ["geslo je [GESLO]"]);
  }
  // izjema v kateremkoli delu ne sesuje poteze
  assert.equal((await modelAcp("/ni", { ponudnik: async () => { throw new Error("x"); }, svetovalec: async () => { throw new Error("y"); }, svetovalciPrvi: async () => { throw new Error("z"); } })("s", "b", s)).ok, false);
});

test("krog 6: nastavitve Zeda - povezana mapa, dopolnjen Linin vnos, komentar v vnosu, zasedena kopija, osamljena vejica, globina", async () => {
  const vnos = vnosZedAgenta("/podatki", "/r/lina-acp.mjs", {});
  const z = (lina: unknown) => JSON.stringify({ agent_servers: { lina, drugi: { command: "x" } } });
  // Lina zamenja samo vnos v obliki, ki jo zapise sama
  assert.equal(typeof vstaviAgentaVJsonc(z({ type: "custom", command: "/staro/node", args: ["/staro/lina-acp.mjs"], env: { LINA_DATA: "/staro" } }), vnos), "string");
  assert.equal(typeof vstaviAgentaVJsonc(z({ type: "custom", command: "C:\\Lina\\Lina.exe", args: ["C:\\Lina\\lina-acp.mjs"], env: { LINA_DATA: "C:\\p" } }), vnos), "string", "pot na Windows");
  for (const tuj of [
    { type: "custom", command: "n", args: ["/r/lina-acp.mjs"], env: { LINA_DATA: "/p", HTTPS_PROXY: "http://p" } },
    { type: "custom", command: "n", args: ["/r/lina-acp.mjs"], env: { LINA_DATA: "/p" }, default_mode: "x" },
    { type: "custom", command: "n", args: [{ toString: 1 }] },
    { type: "custom", command: "n", args: [["lina-acp.mjs"]] },
    { type: "custom", command: "n", args: ["/a/lina-acp.mjs/"] },
    { type: "custom", command: "n", args: ["moja-lina-acp.mjs"] },
    { type: "custom", command: "n", args: ["C:\\r\\moja-lina-acp.mjs"] },
    { type: "custom", command: "n", args: ["/r/lina-acp.mjs"], env: { LINA_DATA: 1 } },
    // krog 7: dopolnjen ukaz ali druga vrsta je uporabnikov popravek
    { type: "custom", command: "n", args: ["/r/lina-acp.mjs", "--inspect"] },
    { type: "custom", command: "n", args: ["--inspect", "/r/lina-acp.mjs"] },
    { type: "custom", command: "/usr/bin/nice", args: ["-n", "10", "/n", "/r/lina-acp.mjs"] },
    { type: "registry", command: "n", args: ["/r/lina-acp.mjs"] },
    { type: "custom", command: 1, args: ["/r/lina-acp.mjs"] },
  ]) assert.equal(vstaviAgentaVJsonc(z(tuj), vnos), null, JSON.stringify(tuj));
  assert.equal(vstaviAgentaVJsonc('{"agent_servers":{"lina":{"type":"custom","command":"n",/* moj */"args":["/r/lina-acp.mjs"]}}}', vnos), null);
  assert.equal(vstaviAgentaVJsonc('{"agent_servers":{"lina":{"type":"custom","command":"n","args":["/r/lina-acp.mjs"] // moj\n}}}', vnos), null);
  for (const slab of ['{"a":[,]}', '{"a":{,}}', '{"a":[1,,]}']) assert.equal(vstaviAgentaVJsonc(slab, vnos), null, slab);
  assert.equal(typeof vstaviAgentaVJsonc('{"a":[1,],}', vnos), "string");
  assert.equal(vstaviAgentaVJsonc(`{"a":${"[".repeat(20000)}${"]".repeat(20000)}}`, vnos), null);
  // mapa nastavitev prek simbolne povezave (dotfiles): nic se ne zapise
  const { d } = await dom();
  await mkdir(path.join(d, "dot", "zed"), { recursive: true });
  await mkdir(path.join(d, ".config"), { recursive: true });
  await writeFile(path.join(d, "dot", "zed", "settings.json"), '{"theme":"x"}');
  await symlink(path.join(d, "dot", "zed"), path.join(d, ".config", "zed"));
  assert.equal(await vpisiAgentaVZed(vnos, potNastavitevZeda(d)), "rocno");
  assert.equal(await readFile(path.join(d, "dot", "zed", "settings.json"), "utf8"), '{"theme":"x"}');
  assert.deepEqual(await readdir(path.join(d, "dot", "zed")), ["settings.json"]);
  // .config je povezava
  const { d: d2 } = await dom();
  await mkdir(path.join(d2, "dot"), { recursive: true });
  await symlink(path.join(d2, "dot"), path.join(d2, ".config"));
  assert.equal(await vpisiAgentaVZed(vnos, potNastavitevZeda(d2)), "rocno");
  assert.deepEqual(await readdir(path.join(d2, "dot")), []);
  // mapa zed je navadna datoteka: »rocno«, ne izjema
  const { d: d3 } = await dom();
  await mkdir(path.join(d3, ".config"), { recursive: true });
  await writeFile(path.join(d3, ".config", "zed"), "x");
  assert.equal(await vpisiAgentaVZed(vnos, potNastavitevZeda(d3)), "rocno");
  // mesto kopije zaseda mapa ali povezava: brez kopije Lina ne spremeni nicesar
  for (const kaj of ["mapa", "povezava"]) {
    const { d: d4 } = await dom();
    const f = potNastavitevZeda(d4);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, '{"theme":"x"}');
    if (kaj === "mapa") await mkdir(`${f}.lina-kopija`);
    else await symlink(path.join(d4, "ni"), `${f}.lina-kopija`);
    assert.equal(await vpisiAgentaVZed(vnos, f), "rocno", kaj);
    assert.equal(await readFile(f, "utf8"), '{"theme":"x"}');
  }
  // dopolnjen Linin vnos v datoteki ostane bajt za bajtom
  const { d: d5 } = await dom();
  const f5 = potNastavitevZeda(d5);
  assert.equal(await vpisiAgentaVZed(vnos, f5), "vpisano");
  const dopolnjeno = (await readFile(f5, "utf8")).replace('"LINA_DATA"', '"HTTPS_PROXY": "http://p", "LINA_DATA"');
  await writeFile(f5, dopolnjeno);
  assert.equal(await vpisiAgentaVZed(vnosZedAgenta("/drugi", "/r/lina-acp.mjs", {}), f5), "rocno");
  assert.equal(await readFile(f5, "utf8"), dopolnjeno);
});

test("koda projekta gre k svetovalcu brez posveta in samo, ce zasebno pravilo to dovoli", async () => {
  const { besediloPrekSvetovalca } = await import("./besedilo-svetovalca.server.ts");
  const klici: unknown[] = [];
  const vodja = async () => ({ pogovor: async (_s: string, _b: string, _x?: AbortSignal, o?: { brezPosveta?: boolean }) => (klici.push(o), { ok: true as const, besedilo: "K", kdo: "claude" as const }) });
  assert.equal((await besediloPrekSvetovalca("/ni", "s", "b", { podatkiTretjih: true, brezPosveta: true }, { vodja, zasebnoDovoli: async () => true }))!.ok, true);
  assert.deepEqual(klici, [{ brezPosveta: true }]);
  assert.equal((await besediloPrekSvetovalca("/ni", "s", "b", { podatkiTretjih: true, brezPosveta: true }, { vodja, zasebnoDovoli: async () => false }))!.ok, false);
  assert.equal(klici.length, 1);
  // vezava agenta (privzeti svetovalec v modelAcp): preizkus »pravi proces agenta«
});

test("krog 7: ob zasebnem pravilu koda projekta ne gre k ponudniku v oblaku; brez pravila gre", async () => {
  const { setupOwner } = await import("./auth.server.ts");
  const { saveBrain } = await import("./keys.server.ts");
  const { root } = await dom();
  const zeton = await setupOwner("geslo-test-1234", root);
  await saveBrain({ provider: "gemini", model: "gemini-3-flash-preview", key: "preizkusni-kljuc-1234567890" }, zeton, root);
  const pravi = globalThis.fetch;
  let klicev = 0;
  globalThis.fetch = (async () => (klicev++, new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ODGOVOR" }] }, finishReason: "STOP" }] }), { status: 200, headers: { "content-type": "application/json" } }))) as typeof fetch;
  try {
    const tek = () => modelAcp(root, { svetovalec: async () => null, svetovalciPrvi: async () => false })("s", "const koda = 1;", new AbortController().signal);
    for (const pravilo of [{ zasebnoLokalno: true }, { vprasajZasebno: true }]) {
      await writeFile(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {}, ...pravilo }));
      const r = await tek();
      assert.ok(!r.ok && /kode projekta ne pošiljam v oblak/.test(r.sporocilo), JSON.stringify(r));
      assert.equal(klicev, 0);
    }
    await writeFile(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, prvi: {} }));
    const r = await tek();
    assert.ok(r.ok && r.text === "ODGOVOR" && klicev > 0, JSON.stringify(r));
  } finally {
    globalThis.fetch = pravi;
  }
});

test("disk: nova datoteka se pojavi cela, ob napaki ne ostane nic; dolgo ime; datoteka brez trdih povezav; zascitena pred pisanjem ostane", async () => {
  const { projekt } = await dom();
  const disk = diskAcp();
  const ostanki = async () => (await readdir(projekt)).filter((i) => i !== "src");
  // napaka med zapisom (vsebina, ki je ni mogoce zapisati): ne delna ne zacasna datoteka ne ostaneta
  await writeFile(path.join(projekt, "src", "stara.ts"), "staro\n");
  await assert.rejects(disk.pisi(path.join(projekt, "delna.ts"), undefined as unknown as string, null));
  await assert.rejects(disk.pisi(path.join(projekt, "src", "stara.ts"), undefined as unknown as string, "staro\n"));
  assert.deepEqual([await ostanki(), await readdir(path.join(projekt, "src")), await readFile(path.join(projekt, "src", "stara.ts"), "utf8")], [[], ["stara.ts"], "staro\n"]);
  // ime blizu meje 255 bajtov: zacasno ime ni daljse
  const dolgo = path.join(projekt, `${"d".repeat(250)}.ts`);
  await disk.pisi(dolgo, "a\n", null);
  await disk.pisi(dolgo, "b\n", "a\n");
  assert.equal(await readFile(dolgo, "utf8"), "b\n");
  // vsebina se pojavi v enem koraku: pod koncnim imenom ni nikoli prazne ali delne datoteke, trda povezava ne ostane
  const pravi = { link: fsp.link, open: fsp.open };
  const nova = path.join(projekt, "nova.ts");
  let obPovezavi = "";
  fsp.link = async (a, b) => ((obPovezavi = await readFile(a, "utf8")), assert.equal(await lstat(nova).catch(() => null), null), pravi.link(a, b));
  syncBuiltinESMExports();
  try {
    await disk.pisi(nova, "cela\n", null);
    assert.deepEqual([obPovezavi, await readFile(nova, "utf8"), (await stat(nova)).nlink, (await stat(nova)).mode & 0o777], ["cela\n", "cela\n", 1, 0o644 & ~process.umask()]);
    // datotecni sistem brez trdih povezav: neposreden zapis; obstojece datoteke ne prepise
    fsp.link = async () => Promise.reject(Object.assign(new Error("ni podprto"), { code: "EPERM" }));
    syncBuiltinESMExports();
    await disk.pisi(path.join(projekt, "fat.ts"), "fat\n", null);
    assert.equal(await readFile(path.join(projekt, "fat.ts"), "utf8"), "fat\n");
    await assert.rejects(disk.pisi(nova, "prepis\n", null));
  } finally {
    fsp.link = pravi.link;
    syncBuiltinESMExports();
  }
  await assert.rejects(disk.pisi(nova, "prepis\n", null));
  assert.equal(await readFile(nova, "utf8"), "cela\n");
  assert.deepEqual((await ostanki()).filter((i) => i.endsWith(".tmp")), []);
  // 0444: preimenovanje bi jo zamenjalo (skrbnik sme pisati povsod, zato tam ni kaj preveriti)
  await chmod(nova, 0o444);
  if (process.getuid?.() !== 0) await assert.rejects(disk.pisi(nova, "prepis\n", "cela\n"));
  if (process.getuid?.() !== 0) assert.equal(await readFile(nova, "utf8"), "cela\n");
});

test("konec procesa med link in rm: Linino zacasno ime se odstrani in datoteka je spet uporabna; vsaka druga trda povezava ostane zavrnjena", { skip: process.platform === "win32" }, async () => {
  const { d, projekt } = await dom();
  const disk = diskAcp();
  const ostanek = path.join(projekt, ".lina-0123456789ab.tmp");
  // pravi konec procesa: SIGKILL v rm, tik po link
  const ubij = async (koda: string) => {
    const p = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e",
      `import fsp from "node:fs/promises"; import { syncBuiltinESMExports } from "node:module";
      fsp.rm = async () => process.kill(process.pid, "SIGKILL"); syncBuiltinESMExports();
      const a = await import(${JSON.stringify(new URL("./zed-acp.server.ts", import.meta.url).href)}); ${koda}`], { encoding: "utf8", timeout: 60_000 });
    assert.equal(p.signal, "SIGKILL", p.stderr);
  };
  const a = path.join(projekt, "a.ts");
  await ubij(`await a.diskAcp().pisi(${JSON.stringify(a)}, "cela\\n", null);`);
  assert.equal((await stat(a)).nlink, 2, "predpogoj: ostanek je");
  assert.deepEqual(await disk.beri(a), { vrsta: "besedilo", besedilo: "cela\n" });
  assert.deepEqual((await readdir(projekt)).filter((i) => i.endsWith(".tmp")), []);
  await link(a, ostanek);
  await disk.pisi(a, "nova\n", "cela\n");
  assert.deepEqual([await readFile(a, "utf8"), await lstat(ostanek).catch(() => null)], ["nova\n", null]);
  const f = path.join(d, "nastavitve", "settings.json");
  const vnos = vnosZedAgenta("/podatki", "/r/lina-acp.mjs", {});
  await ubij(`await a.vpisiAgentaVZed(${JSON.stringify(vnos)}, ${JSON.stringify(f)});`);
  assert.equal((await stat(f)).nlink, 2, "predpogoj: ostanek je");
  assert.equal(await vpisiAgentaVZed(vnos, f), "ze");
  assert.deepEqual(await readdir(path.dirname(f)), ["settings.json"]);
  // druge povezave: ime ni Linino, isto ime z drugim inodom, tretja povezava zunaj mape
  const zavrnjena = async (kaj: string) => {
    assert.deepEqual(await disk.beri(a), { vrsta: "neberljiva" }, kaj);
    await assert.rejects(disk.pisi(a, "prepis\n", "nova\n"), kaj);
    assert.equal(await readFile(a, "utf8"), "nova\n", kaj);
  };
  for (const ime of ["b.ts", ".lina-0123.tmp", ".lina-0123456789ab.tmp.txt", "src/.lina-0123456789ab.tmp"]) {
    await link(a, path.join(projekt, ime));
    await zavrnjena(ime);
    assert.equal((await stat(path.join(projekt, ime))).nlink, 2, ime);
    await rm(path.join(projekt, ime));
  }
  // mapa brez pravice branja ali pisanja: zavrnitev, ne izjema
  for (const pravice of [0o300, 0o500]) {
    await link(a, ostanek);
    await chmod(projekt, pravice);
    const r = await disk.beri(a).finally(() => chmod(projekt, 0o700));
    if (process.getuid?.() !== 0) assert.deepEqual(r, { vrsta: "neberljiva" }, pravice.toString(8));
    await rm(ostanek, { force: true });
  }
  await writeFile(ostanek, "druga\n");
  await link(a, path.join(d, "zunaj.ts"));
  await zavrnjena("drug inode");
  assert.equal(await readFile(ostanek, "utf8"), "druga\n");
  await rm(ostanek);
  await link(a, ostanek);
  await zavrnjena("tri povezave");
  assert.equal(await readFile(path.join(d, "zunaj.ts"), "utf8"), "nova\n");
});

test("nastavitve Zeda: XDG_CONFIG_HOME, konci vrstic datoteke, podvojen kljuc v vnosu, sprememba tik pred zamenjavo", async () => {
  const vnos = vnosZedAgenta("/podatki", "/r/lina-acp.mjs", {});
  const { d } = await dom();
  const prej = [process.env.HOME, process.env.XDG_CONFIG_HOME];
  process.env.HOME = d;
  try {
    const privzeta = path.join(d, ".config", "zed", "settings.json");
    for (const [xdg, pot] of [[path.join(d, "nastavitve"), path.join(d, "nastavitve", "zed", "settings.json")], ["relativna", privzeta], ["", privzeta]] as const) {
      process.env.XDG_CONFIG_HOME = xdg;
      assert.equal(potNastavitevZeda(), pot);
      assert.equal(potNastavitevZeda(path.join(d, "drug")), path.join(d, "drug", ".config", "zed", "settings.json"));
      for (const p of ["win32", "darwin"] as const) {
        simulacijaPlatforme.platforma = p;
        assert.equal(potNastavitevZeda(), privzeta);
        simulacijaPlatforme.platforma = null;
      }
    }
    process.env.XDG_CONFIG_HOME = path.join(d, "nastavitve");
    assert.equal(await vpisiAgentaVZed(vnos), "vpisano");
    assert.deepEqual([await readdir(path.join(d, "nastavitve", "zed")), await lstat(path.join(d, ".config")).catch(() => null)], [["settings.json"], null]);
  } finally {
    simulacijaPlatforme.platforma = null;
    for (const [i, ime] of ["HOME", "XDG_CONFIG_HOME"].entries()) if (prej[i] === undefined) delete process.env[ime];
      else process.env[ime] = prej[i];
  }
  // CRLF: vstavljene in zamenjane vrstice imajo konce kot datoteka
  for (const stara of ['{\r\n  "theme": "x"\r\n}\r\n', '{\r\n  "agent_servers": {}\r\n}\r\n', `{\r\n  "agent_servers": {"lina": ${JSON.stringify({ ...vnos, command: "/stari/node" })}}\r\n}\r\n`]) {
    const nova = vstaviAgentaVJsonc(stara, vnos)!;
    assert.ok(nova.includes("\r\n") && !/[^\r]\n/.test(nova), JSON.stringify(nova));
    assert.equal(vstaviAgentaVJsonc(nova, vnos), "ze");
  }
  // podvojen kljuc v vnosu: razclenjen je Linin, uporabnikova vrstica bi pa izginila
  const v = (vnosBesedilo: string) => vstaviAgentaVJsonc(`{"agent_servers":{"lina":${vnosBesedilo}}}`, vnos);
  const nas = JSON.stringify({ ...vnos, command: "/stari/node" });
  assert.equal(typeof v(nas), "string");
  assert.equal(typeof v(JSON.stringify({ type: "custom", command: "/stari/node", args: ["/r/lina-acp.mjs"] })), "string");
  assert.equal(v(nas.replace('"command"', '"command":"/moj/node","command"')), null);
  assert.equal(v(nas.replace('"LINA_DATA"', '"LINA_DATA":"/moji","LINA_DATA"')), null);
  // uporabnik shrani nastavitve, ko ima Lina novo besedilo ze pripravljeno: ostane njegovo
  const f = path.join(d, "sprememba", "settings.json");
  await mkdir(path.dirname(f));
  await writeFile(f, '{"theme":"x"}');
  const pravi = fsp.open;
  let priprav = 0;
  fsp.open = async (pot, ...ostalo) => {
    if (String(pot).endsWith(".tmp") && path.dirname(String(pot)) === path.dirname(f)) (priprav++, await writeFile(f, '{"theme":"uporabnikova"}'));
    return pravi(pot, ...ostalo);
  };
  syncBuiltinESMExports();
  try {
    assert.equal(await vpisiAgentaVZed(vnos, f), "rocno");
  } finally {
    fsp.open = pravi;
    syncBuiltinESMExports();
  }
  assert.deepEqual([priprav, await readFile(f, "utf8"), (await readdir(path.dirname(f))).filter((i) => i.endsWith(".tmp"))], [1, '{"theme":"uporabnikova"}', []]);
});

test("dva procesa hkrati ustvarita nastavitve Zeda: drugi med ustvarjanjem prvega ne vidi trde povezave uporabnika", async () => {
  const vnos = vnosZedAgenta("/podatki", "/r/lina-acp.mjs", {});
  const { d } = await dom();
  const f = path.join(d, "nove", "settings.json");
  const pravi = fsp.rm;
  // prvi zacasno datoteko odstrani sele cez hip: dotlej ima nova datoteka dve imeni
  const imeni = async () => (await stat(f).catch(() => null))?.nlink === 2;
  let prvic = true;
  fsp.rm = async (pot, o) => {
    if (prvic && (await imeni())) {
      prvic = false;
      await new Promise((r) => setTimeout(r, 60));
    }
    return pravi(pot, o);
  };
  syncBuiltinESMExports();
  try {
    assert.deepEqual((await Promise.all([vpisiAgentaVZed(vnos, f), vpisiAgentaVZed(vnos, f)])).sort(), ["vpisano", "ze"]);
  } finally {
    fsp.rm = pravi;
    syncBuiltinESMExports();
  }
  assert.deepEqual(await readdir(path.dirname(f)), ["settings.json"]);
});

test("mozgani agenta: po preklicu se ne klice naslednji (ne ponudnik ne svetovalec)", async () => {
  const klici: string[] = [];
  for (const prvi of [true, false]) {
    const p = new AbortController();
    const r = await modelAcp("/ni", {
      ponudnik: async () => (klici.push("ponudnik"), p.abort(), { ok: false, sporocilo: "x" }),
      svetovalec: async () => (klici.push("svetovalec"), p.abort(), null),
      svetovalciPrvi: async () => prvi,
    })("s", "b", p.signal);
    assert.equal(r.ok, false);
  }
  assert.deepEqual(klici, ["svetovalec", "ponudnik"]);
});

test("disk: obstojeca datoteka se zamenja samo, ce ima se potrjeno vsebino; sprememba med pisanjem zacasne datoteke ostane", async () => {
  const { projekt } = await dom();
  const disk = diskAcp();
  const a = path.join(projekt, "a.ts");
  await writeFile(a, "tuje\n");
  await assert.rejects(disk.pisi(a, "moje\n", "staro\n"), SpremenjenaAcp);
  assert.equal(await readFile(a, "utf8"), "tuje\n");
  // drug program shrani, ko Lina ze pise zacasno datoteko
  const pravi = fsp.open;
  fsp.open = (async (p: string, ...o: [number, number]) => {
    if (String(p).endsWith(".tmp")) await writeFile(a, "uporabnikovo\n");
    return pravi(p, ...o);
  }) as typeof fsp.open;
  syncBuiltinESMExports();
  try {
    await assert.rejects(disk.pisi(a, "moje\n", "tuje\n"), SpremenjenaAcp);
  } finally {
    fsp.open = pravi;
    syncBuiltinESMExports();
  }
  assert.equal(await readFile(a, "utf8"), "uporabnikovo\n");
  assert.deepEqual((await readdir(projekt)).sort(), ["a.ts", "src"]);
});

test("predolga vrstica: id zahteve je znan tudi, ko pride po kosih; odgovor odjemalca in id v vsebini nista zahteva", () => {
  const zavrzi = (vrstica: string, kos: number) => {
    const r = new RezalnikVrstic(1000);
    const izid: unknown[] = [];
    for (let i = 0; i < vrstica.length; i += kos) r.dodaj(vrstica.slice(i, i + kos), (v) => izid.push(v), (z) => izid.push(idPredolge(z)));
    r.dodaj("\nnaslednja\n", (v) => izid.push(v), (z) => izid.push(idPredolge(z)));
    return izid;
  };
  const dolgo = "x".repeat(5000);
  for (const kos of [300, 700, 10_000]) {
    assert.deepEqual(zavrzi(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "session/prompt", params: { t: dolgo } }), kos), [7, "naslednja"]);
    assert.deepEqual(zavrzi(JSON.stringify({ jsonrpc: "2.0", method: "session/prompt", id: "a-1", params: { t: dolgo } }), kos), ["a-1", "naslednja"]);
    assert.deepEqual(zavrzi(JSON.stringify({ jsonrpc: "2.0", id: 7, result: { t: dolgo } }), kos), [null, "naslednja"]);
    assert.deepEqual(zavrzi(JSON.stringify({ jsonrpc: "2.0", id: "lina-1", result: { method: "x", t: dolgo } }), kos), [null, "naslednja"]);
    assert.deepEqual(zavrzi(JSON.stringify({ id: 7, jsonrpc: "2.0", method: "session/prompt", params: { t: dolgo } }), kos), [7, "naslednja"]);
    assert.deepEqual(zavrzi(JSON.stringify({ jsonrpc: "2.0", method: "session/cancel", params: { id: 5, t: dolgo } }), kos), [null, "naslednja"]);
  }
});
