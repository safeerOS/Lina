/**
 * Naloga 31: Lina sama namesti OmniRoute. Preizkus v izolirani mapi z NADOMESTNIM registrom (lazen npm v pravem tgz, sha512
 * izracunan iz datoteke) in laznim OmniRoute (pravi http streznik na zanki). Preveri: pripet npm in integriteta, zaklepna
 * datoteka Line, --ignore-scripts, okolje brez kljucev Line, poslusanje samo 127.0.0.1, kljuc ustvari Lina, Mozgani nastavljeni
 * brez soglasja za klice, odstrani samo svojo mapo. Komentarji so brez sumnikov.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import net, { type AddressInfo } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { readBrain, saveBrain } from "./keys.server.ts";
import {
  korenOmniroute,
  namestiOmniroute,
  OZNAKA_ZAKLEPA,
  NPM_PRIPET,
  odstraniOmniroute,
  OMNIROUTE_RAZLICICA,
  pocakajNamestitev,
  privzeteOdvisnosti,
  stanjeNamestitve,
  ustaviOmniroute,
  zazeniObZagonu,
  type Odvisnosti,
} from "./omniroute-namestitev.server.ts";
// imenski uvoz: rdeci tek na kodi brez odlociNadgradnjo pade na trditvi, ne na uvozu
import * as N from "./omniroute-namestitev.server.ts";
import ZAKLEP from "./omniroute-zaklep.json" with { type: "json" };

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-n31n-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const LAZNI_KLJUC = "sk-lazni-kljuc-0031";

// Lazen OmniRoute (ga ustvari lazni »npm ci«): prijava z geslom iz okolja, kljuc samo s piskotkom, /v1 samo s kljucem.
const LAZNI_STREZNIK = `import http from "node:http"; import fs from "node:fs"; import path from "node:path";
fs.writeFileSync(path.join(process.env.HOME, "..", "streznik-okolje.json"), JSON.stringify(process.env));
fs.appendFileSync(path.join(process.env.HOME, "..", "zagoni.txt"), process.cwd() + "\\n");
// naloga 97e: nacin reze (ob namestitvi zapise lazni npm): prazna = prazen seznam modelov, kljuc-pade = /api/keys 500
const nacin = fs.existsSync("nacin") ? fs.readFileSync("nacin", "utf8") : "";
const s = http.createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  // naloga 97e #4: vsak odgovor pove, katera reza (delovna mapa) ga je dala
  const json = (st, o, glave = {}) => res.writeHead(st, { "content-type": "application/json", "x-reza": process.cwd(), ...glave }).end(JSON.stringify(o));
  if (req.url === "/api/auth/login" && req.method === "POST") {
    return JSON.parse(b || "{}").password === process.env.INITIAL_PASSWORD ? json(200, { success: true }, { "set-cookie": "auth_token=abc; Path=/; HttpOnly" }) : json(401, {});
  }
  if (req.url === "/api/keys" && req.method === "POST" && nacin.includes("kljuc-pade")) return json(500, {});
  if (req.url === "/api/keys" && req.method === "POST") return (req.headers.cookie || "").includes("auth_token=abc") ? json(201, { key: "${LAZNI_KLJUC}" }) : json(401, {});
  const ok = req.headers.authorization === "Bearer ${LAZNI_KLJUC}";
  if (req.url === "/v1/models") return ok ? json(200, { data: nacin.includes("prazna") ? [] : [{ id: "auto" }, { id: "kr/claude-sonnet" }] }) : json(401, { error: "Invalid API key" });
  if (req.url === "/v1/chat/completions") return ok ? json(200, { choices: [{ message: { content: "da" } }] }) : json(401, {});
  json(404, {});
});
s.listen(Number(process.env.PORT), process.env.HOSTNAME);`;

// Lazen npm-cli.js: zapise klic; ob »ci« ustvari drevo, kot ga da pravi npm (omniroute/dist, sql.js, node-machine-id, playwright).
const LAZNI_NPM = `const fs = require("fs"), path = require("path");
const zapis = path.join(process.env.HOME, "..", "npm-klici.json");
const prej = fs.existsSync(zapis) ? JSON.parse(fs.readFileSync(zapis, "utf8")) : [];
prej.push({ argv: process.argv.slice(2), cwd: process.cwd(), env: Object.keys(process.env) });
fs.writeFileSync(zapis, JSON.stringify(prej));
if (process.argv[2] === "ci") {
  const nm = path.join(process.cwd(), "node_modules");
  fs.mkdirSync(path.join(nm, "omniroute", "dist"), { recursive: true });
  // naloga 97d/8: zastavica nova-pade v mapi podatkov Line = ta namestitev dobi streznik, ki se takoj ustavi
  fs.writeFileSync(path.join(nm, "omniroute", "dist", "server-ws.mjs"), fs.existsSync(path.join(process.env.HOME, "..", "..", "nova-pade")) ? "process.exit(1)" : ${JSON.stringify(LAZNI_STREZNIK)});
  const nacin = ["nova-prazna", "nova-kljuc-pade"].filter((z) => fs.existsSync(path.join(process.env.HOME, "..", "..", z))).join(",");
  if (nacin) fs.writeFileSync(path.join(nm, "omniroute", "dist", "nacin"), nacin);
  for (const p of ["sql.js", "node-machine-id"]) { fs.mkdirSync(path.join(nm, p), { recursive: true }); fs.writeFileSync(path.join(nm, p, "package.json"), "{}"); }
  fs.mkdirSync(path.join(nm, "playwright"), { recursive: true });
  fs.writeFileSync(path.join(nm, "playwright", "cli.js"), 'const fs=require("fs"),path=require("path");fs.writeFileSync(path.join(process.env.HOME,"..","pw-klic.json"),JSON.stringify({argv:process.argv.slice(2),pot:process.env.PLAYWRIGHT_BROWSERS_PATH}));if(fs.existsSync(path.join(process.env.HOME,"..","..","pw-pade")))process.exit(1);const b=path.join(process.env.PLAYWRIGHT_BROWSERS_PATH,"chromium_headless_shell-1234");fs.mkdirSync(path.join(b,"chrome"),{recursive:true});fs.writeFileSync(path.join(b,"chrome","a.txt"),fs.existsSync(path.join(process.env.HOME,"..","..","pw-ponarejen"))?"ponarejen":"lazni brskalnik");fs.writeFileSync(path.join(b,"INSTALLATION_COMPLETE"),"");if(fs.existsSync(path.join(process.env.HOME,"..","..","pw-dodatna")))fs.mkdirSync(path.join(process.env.PLAYWRIGHT_BROWSERS_PATH,"tuj-1"),{recursive:true})');
}`;

let register: Server;
let reg = "";
let tgz: Buffer;
let pokvarjen = false;
let vrata = 0;

async function prostaVrata(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const v = (s.address() as AddressInfo).port;
  await new Promise<void>((ok) => s.close(() => ok()));
  return v;
}

function odvisnosti(): Odvisnosti {
  return {
    ...privzeteOdvisnosti(),
    izvrsljivo: process.execPath,
    register: reg,
    vrata,
    rokZagonaMs: 15_000,
    prostor: async () => 1e12,
    npm: { razlicica: NPM_PRIPET.razlicica, sha512: createHash("sha512").update(tgz).digest("base64") },
    // naloga 96 (R3-7): lazni playwright ustvari eno datoteko; odtis izracunan neodvisno od odtisDrevesa (vrstica »pot<TAB>sha256«)
    brskalnik: { odtisi: { "chromium_headless_shell-1234": ODTIS_LAZNEGA_BRSKALNIKA } },
  };
}
const ODTIS_LAZNEGA_BRSKALNIKA = createHash("sha256").update(`"chrome/a.txt"\t${createHash("sha256").update("lazni brskalnik").digest("hex")}\n`).digest("hex");

async function nova(): Promise<{ dir: string; token: string }> {
  const dir = await mkdtemp(path.join(KOREN, "d-"));
  process.env.LINA_DATA = dir;
  return { dir, token: await setupOwner("geslo-test-1234", dir) };
}

function json<T>(p: string): T {
  return JSON.parse(readFileSync(p, "utf8")) as T;
}

/** NALOGA-97e: lastnik je na vprasanje o nadgradnji (ta zaklep) odgovoril Da. */
function dovoliNadgradnjo(dir: string): void {
  writeFileSync(path.join(korenOmniroute(dir), "nadgradnja-odlocitev.json"), JSON.stringify({ oznaka: OZNAKA_ZAKLEPA, odgovor: "da" }));
}

before(async () => {
  const pkg = path.join(KOREN, "npm-paket");
  mkdirSync(path.join(pkg, "package", "bin"), { recursive: true });
  writeFileSync(path.join(pkg, "package", "bin", "npm-cli.js"), LAZNI_NPM);
  execFileSync("tar", ["-czf", path.join(KOREN, "npm.tgz"), "-C", pkg, "package"]);
  tgz = readFileSync(path.join(KOREN, "npm.tgz"));
  register = createServer((req, res) => {
    if (req.url === `/npm/-/npm-${NPM_PRIPET.razlicica}.tgz`) {
      const vsebina = pokvarjen ? Buffer.concat([tgz, Buffer.from("x")]) : tgz;
      res.writeHead(200, { "content-type": "application/octet-stream" }).end(vsebina);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((ok) => register.listen(0, "127.0.0.1", ok));
  reg = `http://127.0.0.1:${(register.address() as AddressInfo).port}`;
  vrata = await prostaVrata();
  process.env.GEMINI_API_KEY = "AIza-izmisljen-kljuc-lastnika-0031";
});

after(async () => {
  await ustaviOmniroute();
  delete process.env.GEMINI_API_KEY;
  await new Promise<void>((ok) => register.close(() => ok()));
});

describe("naloga 31: Lina namesti OmniRoute (nadomestni register)", () => {
  let dir = "";
  let token = "";

  it("zaklepna datoteka pripne omniroute 3.8.54 z integriteto iz registra; vsi paketi imajo integriteto in uradni register", () => {
    const p = (ZAKLEP as { packages: Record<string, { version?: string; integrity?: string; resolved?: string; link?: boolean; dependencies?: Record<string, string> }> }).packages;
    assert.equal(p[""]?.dependencies?.omniroute, OMNIROUTE_RAZLICICA, "brez ^ ali latest");
    assert.equal(p["node_modules/omniroute"]?.version, OMNIROUTE_RAZLICICA);
    assert.equal(p["node_modules/omniroute"]?.integrity, "sha512-CwAq+cK1fm2EnWqHCvQObfR+ACAEbEGQvgOGf/Fe0HxWRPvBqLO3+8Kry852g+q65nLBavcUAx/3zgMNkNdhAQ==");
    const brez = Object.entries(p).filter(([k, v]) => k && !v.link && (!v.integrity?.startsWith("sha512-") || !v.resolved?.startsWith("https://registry.npmjs.org/")));
    assert.deepEqual(brez.map(([k]) => k), []);
  });

  it("namestitev: koraki uspejo, npm ci --ignore-scripts z zaklepno datoteko Line, Mozgani nastavljeni brez soglasja za klice", async () => {
    ({ dir, token } = await nova());
    await namestiOmniroute(token, dir, odvisnosti());
    await pocakajNamestitev();
    const st = await stanjeNamestitve(token, dir);
    assert.equal(st.napaka, null);
    assert.equal(st.pripravljeno, true);
    assert.deepEqual(st.koraki.map((k) => k.stanje), ["uspeh", "uspeh", "uspeh", "uspeh"]);
    assert.equal(st.namescen, true);
    assert.equal(st.naslov, `http://127.0.0.1:${vrata}/v1`);
    const koren = korenOmniroute(dir);
    const klici = json<{ argv: string[]; env: string[] }[]>(path.join(koren, "npm-klici.json"));
    assert.equal(klici.length, 1);
    assert.equal(klici[0]!.argv[0], "ci");
    for (const z of ["--ignore-scripts", "--omit=dev", "--no-audit", `--registry=${reg}/`]) assert.ok(klici[0]!.argv.includes(z), z);
    assert.ok(!klici[0]!.env.includes("GEMINI_API_KEY") && !klici[0]!.env.includes("LINA_DATA"), "npm ne dobi kljucev ali okolja Line");
    assert.deepEqual(json(path.join(koren, "app", "package-lock.json")), ZAKLEP);
    assert.deepEqual(json<{ dependencies: unknown }>(path.join(koren, "app", "package.json")).dependencies, { omniroute: OMNIROUTE_RAZLICICA });
    const pw = json<{ argv: string[]; pot: string }>(path.join(koren, "pw-klic.json"));
    assert.deepEqual(pw.argv, ["install", "--only-shell", "chromium"]);
    assert.equal(pw.pot, path.join(koren, "brskalniki"));
    assert.ok(existsSync(path.join(koren, "app", "node_modules", "omniroute", "dist", "node_modules", "sql.js")), "namesto postinstall");
    assert.equal(existsSync(path.join(koren, "prenos")), false, "predpomnilnik npm pospravljen");
    const b = await readBrain(token, dir);
    const om = b.shranjeni?.find((p) => p.provider === "omniroute");
    assert.equal(om?.naslov, `http://127.0.0.1:${vrata}/v1`);
    assert.equal(existsSync(path.join(dir, "kljuci.json")), false, "soglasja za klice Lina ne vklopi sama");
    const surovo = readFileSync(path.join(dir, "omniroute-lokalno.json"), "utf8");
    assert.doesNotMatch(surovo, new RegExp(LAZNI_KLJUC));
  });

  it("streznik OmniRoute: okolje samo z dovoljenega seznama (brez kljucev Line), kljuc API obvezen, geslo nastavi Lina", () => {
    const env = json<Record<string, string>>(path.join(korenOmniroute(dir), "streznik-okolje.json"));
    assert.equal(env.HOSTNAME, "127.0.0.1");
    assert.equal(env.OMNIROUTE_SERVER_HOST, "127.0.0.1");
    assert.equal(env.REQUIRE_API_KEY, "true");
    assert.equal(env.GEMINI_API_KEY, undefined);
    assert.equal(env.LINA_DATA, undefined);
    assert.ok(env.DATA_DIR?.startsWith(korenOmniroute(dir)), "podatki v mapi Line, ne ~/.omniroute");
    assert.ok((env.INITIAL_PASSWORD ?? "").length >= 24 && env.INITIAL_PASSWORD !== "CHANGEME");
    assert.ok(env.HOME?.startsWith(korenOmniroute(dir)));
  });

  it("naloga 87 (R3-4, R3-17): vrata drugega uporabnika ali poslusanje zunaj zanke - zagon se ustavi, geslo in kljuc ne gresta", async () => {
    for (const [drzi, vzorec] of [[{ tuj: async () => true, zunajZanke: async () => false }, /drugega uporabnika/], [{ tuj: async () => false, zunajZanke: async () => true }, /zunaj tega računalnika/]] as const) {
      await ustaviOmniroute();
      const n = await nova();
      await namestiOmniroute(n.token, n.dir, { ...odvisnosti(), vrataDrzi: drzi });
      await pocakajNamestitev();
      const st = await stanjeNamestitve(n.token, n.dir);
      assert.match(st.napaka ?? "", vzorec);
      assert.equal(st.pripravljeno, false);
      const b = await readBrain(n.token, n.dir);
      assert.equal(b.shranjeni?.find((p) => p.provider === "omniroute"), undefined, "kljuc OmniRoute je bil shranjen");
    }
    await ustaviOmniroute();
    // nazaj na obicajno namestitev za preizkuse, ki sledijo (prava preverba /proc/net: nas poslusalec na zanki)
    ({ dir, token } = await nova());
    await namestiOmniroute(token, dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal((await stanjeNamestitve(token, dir)).pripravljeno, true);
  });

  it("poslusa samo zanko: na naslovu omrezne kartice vrata niso dosegljiva", async (t) => {
    const ip = Object.values(networkInterfaces())
      .flat()
      .find((a) => a && a.family === "IPv4" && !a.internal)?.address;
    if (!ip) return t.skip("ni omrezne kartice z IPv4");
    const r = await fetch(`http://${ip}:${vrata}/v1/models`, { signal: AbortSignal.timeout(2000) }).then(
      () => "odgovor",
      () => "zavrnjeno",
    );
    assert.equal(r, "zavrnjeno");
    const zanka = await fetch(`http://127.0.0.1:${vrata}/v1/models`).then((x) => x.status);
    assert.equal(zanka, 401, "na zanki tece (brez kljuca 401)");
  });

  it("ustavi in ob zagonu Line znova zazene namescen OmniRoute (brez ponovne namestitve); hkratna zagona = en proces", async () => {
    await ustaviOmniroute();
    assert.equal((await stanjeNamestitve(token, dir)).pripravljeno, false, "mrtev OmniRoute ni »pripravljen«");
    writeFileSync(path.join(korenOmniroute(dir), "zagoni.txt"), "");
    const ustavljen = await fetch(`http://127.0.0.1:${vrata}/v1/models`, { signal: AbortSignal.timeout(2000) }).then(
      () => "tece",
      () => "ustavljen",
    );
    assert.equal(ustavljen, "ustavljen");
    await Promise.all([zazeniObZagonu(dir, odvisnosti()), zazeniObZagonu(dir, odvisnosti())]);
    assert.equal((await stanjeNamestitve(token, dir)).tece, true);
    assert.equal(readFileSync(path.join(korenOmniroute(dir), "zagoni.txt"), "utf8").split("\n").filter(Boolean).length, 1);
    // Hkrati zagon ob zagonu Line in »Da, zazeni« v vmesniku: en proces in brez lazne napake »vrata zaseda drug program«.
    await ustaviOmniroute();
    writeFileSync(path.join(korenOmniroute(dir), "zagoni.txt"), "");
    await Promise.all([zazeniObZagonu(dir, odvisnosti()), namestiOmniroute(token, dir, odvisnosti()).then(() => pocakajNamestitev())]);
    const st = await stanjeNamestitve(token, dir);
    assert.equal(st.napaka, null);
    assert.equal(st.pripravljeno, true);
    assert.equal(readFileSync(path.join(korenOmniroute(dir), "zagoni.txt"), "utf8").split("\n").filter(Boolean).length, 1);
    assert.equal(json<unknown[]>(path.join(korenOmniroute(dir), "npm-klici.json")).length, 1, "npm ci se ne ponovi");
  });

  it("odstrani: samo mapa z oznako Line in skrivnosti; ostalo v mapi podatkov ostane; OmniRoute ustavljen", async () => {
    writeFileSync(path.join(dir, "druga-datoteka.txt"), "ostane");
    await odstraniOmniroute(token, dir);
    assert.equal(existsSync(korenOmniroute(dir)), false);
    assert.equal(existsSync(path.join(dir, "omniroute-lokalno.json")), false);
    assert.equal(readFileSync(path.join(dir, "druga-datoteka.txt"), "utf8"), "ostane");
    const r = await fetch(`http://127.0.0.1:${vrata}/v1/models`, { signal: AbortSignal.timeout(2000) }).then(
      () => "tece",
      () => "ustavljen",
    );
    assert.equal(r, "ustavljen");
    await assert.rejects(odstraniOmniroute(token, dir), /ni namestila/);
    const b = await readBrain(token, dir);
    assert.equal(b.shranjeni?.some((p) => p.provider === "omniroute"), false, "asistentka ne ostane na odstranjenem OmniRoute");
    assert.equal(b.pogovor ?? null, null);
  });

  it("padec brskalnika: namestitev ni koncana; ponovni poskus namesti znova in uspe", async () => {
    const n = await nova();
    const zastavica = path.join(n.dir, "pw-pade");
    writeFileSync(zastavica, "1");
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    let st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.koraki[1]?.stanje, "napaka");
    assert.equal(st.pripravljeno, false);
    rmSync(zastavica);
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.napaka, null);
    assert.equal(st.pripravljeno, true);
    assert.equal(json<unknown[]>(path.join(korenOmniroute(n.dir), "npm-klici.json")).length, 2, "drugi poskus ne preskoci namestitve");
    await odstraniOmniroute(n.token, n.dir);
  });

  it("naloga 96 (R3-7): brskalnik z drugo vsebino od pripetega odtisa: namestitev ni koncana, mapa brskalnika odstranjena", async () => {
    const n = await nova();
    const zastavica = path.join(n.dir, "pw-ponarejen");
    writeFileSync(zastavica, "1");
    try {
      await namestiOmniroute(n.token, n.dir, odvisnosti());
      await pocakajNamestitev();
      const st = await stanjeNamestitve(n.token, n.dir);
      assert.equal(st.pripravljeno, false);
      assert.equal(st.koraki[1]?.stanje, "napaka");
      assert.match(String(st.napaka), /ne ujema s pričakovano vsoto/);
      assert.equal(existsSync(path.join(korenOmniroute(n.dir), "brskalniki")), false);
      assert.equal(existsSync(path.join(korenOmniroute(n.dir), "pw-klic.json")), true, "kontrola: playwright je tekel");
    } finally {
      rmSync(zastavica);
      // tudi ob padcu (rdeci tek: namestitev uspe) ustavi in odstrani, da naslednji preizkusi ne dobijo tecega OmniRoute
      await ustaviOmniroute();
      await odstraniOmniroute(n.token, n.dir).catch(() => undefined);
    }
  });

  it("naloga 96 (R3-7, slepi pregled #4): mapa pod brskalniki/, ki je ni na seznamu odtisov: namestitev ni koncana", async () => {
    const n = await nova();
    const zastavica = path.join(n.dir, "pw-dodatna");
    writeFileSync(zastavica, "1");
    try {
      await namestiOmniroute(n.token, n.dir, odvisnosti());
      await pocakajNamestitev();
      const st = await stanjeNamestitve(n.token, n.dir);
      assert.equal(st.pripravljeno, false);
      assert.match(String(st.napaka), /ne ujema s pričakovano vsoto/);
      assert.equal(existsSync(path.join(korenOmniroute(n.dir), "brskalniki")), false);
    } finally {
      rmSync(zastavica);
      await ustaviOmniroute();
      await odstraniOmniroute(n.token, n.dir).catch(() => undefined);
    }
  });

  it("odstrani zavrne, ce je OmniRoute izbran za klice", async () => {
    const n = await nova();
    mkdirSync(korenOmniroute(n.dir), { recursive: true });
    writeFileSync(path.join(korenOmniroute(n.dir), "lina-namestitev.json"), "{}");
    writeFileSync(path.join(n.dir, "kljuci.json"), JSON.stringify({ provider: "omniroute" }));
    await assert.rejects(odstraniOmniroute(n.token, n.dir), /za klice/);
    assert.equal(existsSync(korenOmniroute(n.dir)), true);
  });

  it("pokvarjen prenos npm: integriteta se ne ujema -> napaka v navadnem jeziku, npm ci se ne zazene", async () => {
    const n = await nova();
    pokvarjen = true;
    try {
      await namestiOmniroute(n.token, n.dir, odvisnosti());
      await pocakajNamestitev();
    } finally {
      pokvarjen = false;
    }
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.pripravljeno, false);
    assert.equal(st.koraki[0]?.stanje, "napaka");
    assert.match(st.napaka ?? "", /integritete/);
    assert.equal(existsSync(path.join(korenOmniroute(n.dir), "npm-klici.json")), false);
    assert.equal(existsSync(path.join(korenOmniroute(n.dir), "app")), false);
  });

  it("klici na OmniRoute z drugim naslovom: namestitev jih ne preusmeri (kljuci.json bajt za bajtom enak)", async () => {
    const n = await nova();
    const drug = createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "auto" }], choices: [{ message: { content: "da" } }] }));
    });
    await new Promise<void>((ok) => drug.listen(0, "127.0.0.1", ok));
    try {
      const naslovDrugega = `http://localhost:${(drug.address() as AddressInfo).port}/v1`;
      await saveBrain({ provider: "omniroute", key: "om-drug-kljuc-00031", naslov: naslovDrugega, model: "auto", zaKlice: true }, n.token, n.dir);
      const prej = readFileSync(path.join(n.dir, "kljuci.json"));
      await namestiOmniroute(n.token, n.dir, odvisnosti());
      await pocakajNamestitev();
      const st = await stanjeNamestitve(n.token, n.dir);
      assert.match(st.napaka ?? "", /drugem naslovu/);
      assert.deepEqual(readFileSync(path.join(n.dir, "kljuci.json")), prej);
      await ustaviOmniroute();
    } finally {
      await new Promise<void>((ok) => drug.close(() => ok()));
    }
  });

  it("klici na drugem ponudniku: namestitev kljuci.json ne spremeni in soglasja ne vklopi", async () => {
    const n = await nova();
    const zapis = JSON.stringify({ provider: "grok", model: "grok-4", iv: "x", tag: "y", ciphertext: "z" });
    writeFileSync(path.join(n.dir, "kljuci.json"), zapis);
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(readFileSync(path.join(n.dir, "kljuci.json"), "utf8"), zapis);
    await ustaviOmniroute();
  });

  it("obstojeca mapa omniroute brez oznake Line (rocna namestitev): Lina je ne prevzame in v njej nic ne spremeni", async () => {
    const n = await nova();
    mkdirSync(korenOmniroute(n.dir), { recursive: true });
    writeFileSync(path.join(korenOmniroute(n.dir), "moje.txt"), "rocno");
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.match(st.napaka ?? "", /ni ustvarila Lina/);
    assert.equal(existsSync(path.join(korenOmniroute(n.dir), "lina-namestitev.json")), false);
    assert.equal(readFileSync(path.join(korenOmniroute(n.dir), "moje.txt"), "utf8"), "rocno");
    await assert.rejects(odstraniOmniroute(n.token, n.dir), /ni namestila/);
  });

  it("premalo prostora na disku: napaka pred prenosom", async () => {
    const n = await nova();
    await namestiOmniroute(n.token, n.dir, { ...odvisnosti(), prostor: async () => 1024 ** 3 });
    await pocakajNamestitev();
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.match(st.napaka ?? "", /premalo prostora/);
    assert.equal(existsSync(path.join(korenOmniroute(n.dir), "npm")), false);
  });
});

describe("naloga 97d/8: nova razlicica OmniRoute v novo rezo, stara ostane, dokler nova ne odgovori", () => {
  const koncano = (dir: string) => readFileSync(path.join(korenOmniroute(dir), "koncano"), "utf8");
  const zagoni = (dir: string) => readFileSync(path.join(korenOmniroute(dir), "zagoni.txt"), "utf8").split("\n").filter(Boolean);
  const klicevNpm = (dir: string) => json<unknown[]>(path.join(korenOmniroute(dir), "npm-klici.json")).length;
  const dist = (reza: string) => path.join(reza, "app", "node_modules", "omniroute", "dist");

  async function namescena() {
    await ustaviOmniroute();
    const n = await nova();
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal((await stanjeNamestitve(n.token, n.dir)).pripravljeno, true);
    assert.deepEqual(JSON.parse(koncano(n.dir)), { oznaka: OZNAKA_ZAKLEPA, mapa: "" }, "nova oblika oznake z odtisom zaklepa");
    await ustaviOmniroute();
    writeFileSync(path.join(korenOmniroute(n.dir), "zagoni.txt"), "");
    dovoliNadgradnjo(n.dir);
    return n;
  }

  it("stara oblika oznake (0.2.14: samo razlicica) z ISTO razlicico: brez ponovne namestitve, zazene obstojeco", async () => {
    const n = await namescena();
    writeFileSync(path.join(korenOmniroute(n.dir), "koncano"), `${OMNIROUTE_RAZLICICA}\n`);
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm(n.dir), 1, "npm ci se ne ponovi (~3 GB)");
    assert.deepEqual(zagoni(n.dir), [await realpath(dist(korenOmniroute(n.dir)))]);
    assert.equal((await stanjeNamestitve(n.token, n.dir)).tece, true);
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("druga razlicica: nova reza se namesti, stara se zazene prva in tece do preklopa; po preklopu stara odstranjena, podatki preneseni", async () => {
    const n = await namescena();
    const koren = korenOmniroute(n.dir);
    writeFileSync(path.join(koren, "koncano"), "3.8.40\n");
    mkdirSync(path.join(koren, "podatki"), { recursive: true });
    writeFileSync(path.join(koren, "podatki", "baza.txt"), "PODATKI");
    // ostanek prekinjene nadgradnje se pocisti
    mkdirSync(path.join(koren, "nadgradnja", "app"), { recursive: true });
    writeFileSync(path.join(koren, "nadgradnja", "app", "ostanek.txt"), "x");
    const staraDist = await realpath(dist(koren));
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.napaka, null);
    assert.equal(st.pripravljeno, true);
    assert.equal(klicevNpm(n.dir), 2);
    const z = zagoni(n.dir);
    assert.equal(z.length, 2, z.join("\n"));
    assert.equal(z[0], staraDist, "najprej tece stara");
    assert.equal(z[1], await realpath(dist(path.join(koren, "nadgradnja"))), "nato nova reza");
    assert.deepEqual(JSON.parse(koncano(n.dir)), { oznaka: OZNAKA_ZAKLEPA, mapa: "nadgradnja" });
    assert.equal(existsSync(path.join(koren, "app")), false, "stara reza odstranjena po preklopu");
    assert.equal(existsSync(path.join(koren, "nadgradnja", "app", "ostanek.txt")), false);
    assert.equal(readFileSync(path.join(koren, "nadgradnja", "podatki", "baza.txt"), "utf8"), "PODATKI");
    assert.equal(json<Record<string, string>>(path.join(koren, "streznik-okolje.json")).DATA_DIR, path.join(koren, "nadgradnja", "podatki"));
    // nas kljuc deluje na novi
    const r = await fetch(`http://127.0.0.1:${vrata}/v1/models`, { headers: { authorization: `Bearer ${LAZNI_KLJUC}` } });
    assert.equal(r.status, 200);
    // naslednji zagon Line: ujema se, zazene novo rezo brez namestitve
    await ustaviOmniroute();
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm(n.dir), 2);
    assert.equal(zagoni(n.dir).at(-1), await realpath(dist(path.join(koren, "nadgradnja"))));
    // odstrani pobere obe rezi
    await odstraniOmniroute(n.token, n.dir);
    assert.equal(existsSync(koren), false);
  });

  it("nova se ne odzove: stara reza ostane nedotaknjena in spet tece, oznaka ostane stara, nova reza odstranjena", async () => {
    const n = await namescena();
    const koren = korenOmniroute(n.dir);
    writeFileSync(path.join(koren, "koncano"), "3.8.40\n");
    writeFileSync(path.join(n.dir, "nova-pade"), "1");
    const staraDist = await realpath(dist(koren));
    try {
      await zazeniObZagonu(n.dir, odvisnosti());
      await pocakajNamestitev();
    } finally {
      rmSync(path.join(n.dir, "nova-pade"));
    }
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.match(st.napaka ?? "", /prejšnjo/);
    assert.equal(koncano(n.dir), "3.8.40\n");
    assert.equal(existsSync(path.join(koren, "nadgradnja")), false);
    assert.ok(existsSync(path.join(staraDist, "server-ws.mjs")));
    assert.equal(zagoni(n.dir).at(-1), staraDist, "stara spet tece");
    assert.equal(st.tece, true);
    const r = await fetch(`http://127.0.0.1:${vrata}/v1/models`, { headers: { authorization: `Bearer ${LAZNI_KLJUC}` } });
    assert.equal(r.status, 200);
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });
});

describe("naloga 97d/8: najdbe slepega pregleda nadgradnje", () => {
  const klicevNpm = (dir: string) => json<unknown[]>(path.join(korenOmniroute(dir), "npm-klici.json")).length;

  async function namescenaStara() {
    await ustaviOmniroute();
    const n = await nova();
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    await ustaviOmniroute();
    writeFileSync(path.join(korenOmniroute(n.dir), "koncano"), "3.8.40\n");
    dovoliNadgradnjo(n.dir);
    return n;
  }

  it("#1: med klicem nadgradnja OmniRoute ne ustavi (stara odgovarja, dokler klic tece), po koncu klica preklopi", async () => {
    const n = await namescenaStara();
    const koren = korenOmniroute(n.dir);
    const staraDist = await realpath(path.join(koren, "app", "node_modules", "omniroute", "dist"));
    // 97e #4 (CodeRabbit): obe rezi vrneta 200, zato vsak odgovor pove svojo rezo (glava x-reza); med klicem mora streci STARA
    const vprasaj = () => fetch(`http://127.0.0.1:${vrata}/v1/models`, { headers: { authorization: `Bearer ${LAZNI_KLJUC}` } }).then((r) => `${r.status} ${r.headers.get("x-reza")}`, () => "0");
    const med: string[] = [];
    let klici = 3;
    const klic = {
      korakMs: 20,
      tece: async () => {
        if (klici-- <= 0) return false;
        med.push(await vprasaj());
        return true;
      },
    };
    await zazeniObZagonu(n.dir, { ...odvisnosti(), klic });
    await pocakajNamestitev();
    assert.deepEqual(med, [`200 ${staraDist}`, `200 ${staraDist}`, `200 ${staraDist}`], "stara reza mora odgovarjati ves cas klica");
    assert.equal(await vprasaj(), `200 ${await realpath(path.join(koren, "nadgradnja", "app", "node_modules", "omniroute", "dist"))}`, "po koncu klica streze nova reza");
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.napaka, null);
    assert.equal(JSON.parse(readFileSync(path.join(korenOmniroute(n.dir), "koncano"), "utf8")).mapa, "nadgradnja");
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("#2: neuspela nadgradnja se ob naslednjem zagonu Line ne ponovi (brez prenosa); gumb v vmesniku jo poskusi znova", async () => {
    const n = await namescenaStara();
    writeFileSync(path.join(n.dir, "nova-pade"), "1");
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    rmSync(path.join(n.dir, "nova-pade"));
    assert.match((await stanjeNamestitve(n.token, n.dir)).napaka ?? "", /prejšnjo/);
    assert.equal(klicevNpm(n.dir), 2);
    await ustaviOmniroute();
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm(n.dir), 2, "ob zagonu Line brez ponovnega prenosa");
    const preskok = await stanjeNamestitve(n.token, n.dir);
    assert.equal(preskok.tece, true, "stara tece");
    assert.match(preskok.napaka ?? "", /znova poskusila/, "uporabnik vidi, zakaj ni posodobitve");
    // drugi slepi krog #1: po 7 dneh (gumba ob tekoci stari ni) ob zagonu Line znova
    const star = new Date(Date.now() - 8 * 24 * 60 * 60_000);
    utimesSync(path.join(korenOmniroute(n.dir), "nadgradnja-neuspela"), star, star);
    await ustaviOmniroute();
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm(n.dir), 3, "po roku znova");
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.napaka, null);
    assert.equal(st.pripravljeno, true);
    assert.equal(existsSync(path.join(korenOmniroute(n.dir), "nadgradnja-neuspela")), false);
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });
});

describe("naloga 97d/8: neuspela namestitev nove reze", () => {
  it("padec brskalnika v novi rezi: stara tece naprej, ob naslednjem zagonu Line brez ponovnega prenosa", async () => {
    await ustaviOmniroute();
    const n = await nova();
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    await ustaviOmniroute();
    const koren = korenOmniroute(n.dir);
    writeFileSync(path.join(koren, "koncano"), "3.8.40\n");
    dovoliNadgradnjo(n.dir);
    writeFileSync(path.join(n.dir, "pw-pade"), "1");
    try {
      await zazeniObZagonu(n.dir, odvisnosti());
      await pocakajNamestitev();
      const klici = json<unknown[]>(path.join(koren, "npm-klici.json")).length;
      assert.equal(klici, 2);
      assert.equal((await stanjeNamestitve(n.token, n.dir)).tece, true, "stara tece");
      assert.equal(existsSync(path.join(koren, "nadgradnja")), false, "nepopolna nova reza odstranjena");
      await ustaviOmniroute();
      await zazeniObZagonu(n.dir, odvisnosti());
      await pocakajNamestitev();
      assert.equal(json<unknown[]>(path.join(koren, "npm-klici.json")).length, klici, "brez ponovnega prenosa ob zagonu");
      assert.equal(readFileSync(path.join(koren, "koncano"), "utf8"), "3.8.40\n");
    } finally {
      rmSync(path.join(n.dir, "pw-pade"));
    }
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });
});

describe("naloga 97e: najdbe CodeRabbita nadgradnje OmniRoute", () => {
  it("#3: mapa brez oznake Line z neujemajoco oznako koncano: nadgradnja nic ne ustavi in nic ne izbrise", async () => {
    await ustaviOmniroute();
    const n = await nova();
    const koren = korenOmniroute(n.dir);
    mkdirSync(path.join(koren, "nadgradnja"), { recursive: true });
    writeFileSync(path.join(koren, "koncano"), "3.8.40\n");
    writeFileSync(path.join(koren, "nadgradnja", "moje.txt"), "rocno");
    dovoliNadgradnjo(n.dir); // tudi z odgovorom Da (ali brez) Lina tuje mape ne nadgradi
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.match(st.napaka ?? "", /ni ustvarila Lina/);
    assert.ok(existsSync(path.join(koren, "nadgradnja", "moje.txt")), "tuja reza ostane");
    assert.equal(existsSync(path.join(koren, "nadgradnja-neuspela")), false, "v tujo mapo Lina nic ne zapise");
    assert.equal(existsSync(path.join(koren, "lina-namestitev.json")), false);
  });

  it("#10: dva hkratna zagona Line pri zastareli namestitvi: ena sama nadgradnja (en npm ci), preklop uspe", async () => {
    const n = await namescenaStara97e();
    await Promise.all([zazeniObZagonu(n.dir, odvisnosti()), zazeniObZagonu(n.dir, odvisnosti())]);
    // pocakaj, da se konca vse, kar je zacel kateri koli od zagonov
    for (let i = 0; i < 3; i += 1) {
      await pocakajNamestitev();
      await new Promise((r) => setTimeout(r, 300));
    }
    assert.equal(klicevNpm97e(n.dir), 2, "namestitev + ena nadgradnja");
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.napaka, null);
    assert.equal(JSON.parse(readFileSync(path.join(korenOmniroute(n.dir), "koncano"), "utf8")).mapa, "nadgradnja");
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  for (const pot of ["zagon Line", "gumb Namesti", "zagon Line brez Da"] as const)
  it(`#13 (${pot}): Lina ubita sredi preklopa (sirota nove reze drzi vrata), nova namestitev ne uspe: tece stara reza`, async () => {
    const n = await namescenaStara97e(pot !== "zagon Line brez Da");
    const koren = korenOmniroute(n.dir);
    const staraDist = await realpath(path.join(koren, "app", "node_modules", "omniroute", "dist"));
    const novaDist = path.join(koren, "nadgradnja", "app", "node_modules", "omniroute", "dist");
    mkdirSync(novaDist, { recursive: true });
    writeFileSync(path.join(novaDist, "server-ws.mjs"), readFileSync(path.join(staraDist, "server-ws.mjs")));
    const sirota = spawn(process.execPath, ["server-ws.mjs"], { cwd: novaDist, env: { PORT: String(vrata), HOSTNAME: "127.0.0.1", HOME: path.join(koren, "dom"), INITIAL_PASSWORD: "x" }, stdio: "ignore" });
    try {
      writeFileSync(path.join(koren, "streznik.pid"), String(sirota.pid));
      for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${vrata}/v1/models`).then(() => true, () => false)); i += 1) await new Promise((r) => setTimeout(r, 50));
      pokvarjen = true; // prenos nove razlicice ne uspe (integriteta)
      if (pot === "gumb Namesti") await namestiOmniroute(n.token, n.dir, odvisnosti());
      else await zazeniObZagonu(n.dir, odvisnosti());
      await pocakajNamestitev();
      const st = await stanjeNamestitve(n.token, n.dir);
      // brez Da se nic ne prenese (NALOGA-97e), sirota pa se vseeno ustavi in stara zazene
      if (pot === "zagon Line brez Da") assert.equal(klicevNpm97e(n.dir), 1);
      else assert.match(st.napaka ?? "", /integritete|prejšnjo/);
      assert.equal(st.tece, true, "stara reza mora teci");
      assert.equal(readFileSync(path.join(koren, "zagoni.txt"), "utf8").split("\n").filter(Boolean).at(-1), staraDist);
      const r = await fetch(`http://127.0.0.1:${vrata}/v1/models`, { headers: { authorization: `Bearer ${LAZNI_KLJUC}` } });
      assert.equal(r.status, 200);
      assert.notEqual(sirota.exitCode ?? sirota.signalCode, null, "sirota nove reze ustavljena");
    } finally {
      pokvarjen = false;
      sirota.kill("SIGKILL");
    }
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("#12: prevzet stari OmniRoute (sirota) dobi signal ustavitve brez vmesnega cakanja po zadnji preverbi klica", async () => {
    const n = await namescenaStara97e();
    const koren = korenOmniroute(n.dir);
    const staraDist = await realpath(path.join(koren, "app", "node_modules", "omniroute", "dist"));
    const stara = spawn(process.execPath, ["server-ws.mjs"], { cwd: staraDist, env: { PORT: String(vrata), HOSTNAME: "127.0.0.1", HOME: path.join(koren, "dom"), INITIAL_PASSWORD: "x" }, stdio: "ignore" });
    const pk = process.kill;
    const signali: number[] = [];
    try {
      writeFileSync(path.join(koren, "streznik.pid"), String(stara.pid));
      for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${vrata}/v1/models`).then(() => true, () => false)); i += 1) await new Promise((r) => setTimeout(r, 50));
      process.kill = ((pid: number, sig?: string | number) => {
        if (sig === "SIGTERM") signali.push(pid);
        return pk.call(process, pid, sig);
      }) as typeof process.kill;
      // sprejem klica, ki pride takoj po preverbi (naslednji krog zanke dogodkov): signal mora biti ze poslan
      let sprejetPredSignalom: boolean | null = null;
      const klic = {
        korakMs: 10,
        tece: async () => {
          setImmediate(() => {
            sprejetPredSignalom ??= !signali.includes(stara.pid!);
          });
          return false;
        },
      };
      await zazeniObZagonu(n.dir, { ...odvisnosti(), klic });
      await pocakajNamestitev();
      assert.ok(signali.includes(stara.pid!), "prevzeta stara je bila ustavljena");
      assert.equal(sprejetPredSignalom, false, "med preverbo klica in signalom je bil await - vmes bi se sprejel klic");
    } finally {
      process.kill = pk;
      stara.kill("SIGKILL");
    }
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  async function preveriPovratek(n: { dir: string; token: string }, koncanoPrej: string) {
    const koren = korenOmniroute(n.dir);
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(readFileSync(path.join(koren, "koncano"), "utf8"), koncanoPrej, "oznaka ostane stara");
    assert.ok(existsSync(path.join(koren, "app", "node_modules", "omniroute", "dist", "server-ws.mjs")), "stara reza ostane");
    assert.equal(existsSync(path.join(koren, "nadgradnja")), false, "nova reza odstranjena");
    assert.equal(st.tece, true, "stara spet tece");
    assert.match(st.napaka ?? "", /prejšnjo/);
  }

  for (const [ime, zastavica] of [["prazen seznam modelov", "nova-prazna"], ["kljuca ni in nova ga ne ustvari", "nova-kljuc-pade"]] as const)
  it(`#2 (${ime}): nova reza brez uporabnega seznama modelov z nasim kljucem ne dobi preklopa`, async () => {
    await ustaviOmniroute();
    const n = await nova();
    // brez kljuca: ze prva namestitev ni ustvarila kljuca (stara reza zna isto napako)
    if (zastavica === "nova-kljuc-pade") writeFileSync(path.join(n.dir, zastavica), "1");
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    await ustaviOmniroute();
    writeFileSync(path.join(korenOmniroute(n.dir), "koncano"), "3.8.40\n");
    dovoliNadgradnjo(n.dir);
    writeFileSync(path.join(n.dir, zastavica), "1");
    try {
      await namestiOmniroute(n.token, n.dir, odvisnosti());
      await pocakajNamestitev();
    } finally {
      rmSync(path.join(n.dir, zastavica));
    }
    await preveriPovratek(n, "3.8.40\n");
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("#6: zapis oznake preklopa ne uspe (nova ze streze): povratek na staro, nova reza odstranjena", async () => {
    const n = await namescenaStara97e();
    const koren = korenOmniroute(n.dir);
    // zapis oznake (koncano.zacasno -> koncano) pade: na poti zacasne datoteke je mapa
    mkdirSync(path.join(koren, "koncano.zacasno"));
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    const staraDist = await realpath(path.join(koren, "app", "node_modules", "omniroute", "dist"));
    assert.equal(readFileSync(path.join(koren, "zagoni.txt"), "utf8").split("\n").filter(Boolean).at(-1), staraDist, "zadnja zagnana je stara");
    await preveriPovratek(n, "3.8.40\n");
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("#14a: nova se ne odzove in brisanje nove reze ne uspe: stara se vseeno zazene", async () => {
    const n = await namescenaStara97e();
    const koren = korenOmniroute(n.dir);
    const zaklenjena = path.join(koren, "nadgradnja", "zaklenjena");
    writeFileSync(path.join(n.dir, "nova-pade"), "1");
    // po namestitvi nove reze (preden se zazene) mapa, ki je rm ne more izprazniti
    const klic = { tece: async () => (mkdirSync(zaklenjena, { recursive: true }), writeFileSync(path.join(zaklenjena, "f"), "x"), execFileSync("chmod", ["500", zaklenjena]), false) };
    try {
      await namestiOmniroute(n.token, n.dir, { ...odvisnosti(), klic });
      await pocakajNamestitev();
    } finally {
      rmSync(path.join(n.dir, "nova-pade"));
      if (existsSync(zaklenjena)) execFileSync("chmod", ["700", zaklenjena]);
    }
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.tece, true, "stara tece kljub neuspelemu brisanju nove reze");
    assert.match(st.napaka ?? "", /prejšnjo/);
    assert.equal(readFileSync(path.join(koren, "koncano"), "utf8"), "3.8.40\n");
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("#14b: nova se ne odzove in stara se ne zazene: sporocilo ne trdi, da Lina uporablja prejsnjo", async () => {
    const n = await namescenaStara97e();
    const koren = korenOmniroute(n.dir);
    const vstop = path.join(koren, "app", "node_modules", "omniroute", "dist", "server-ws.mjs");
    const kopija = readFileSync(vstop);
    writeFileSync(path.join(n.dir, "nova-pade"), "1");
    // po namestitvi nove reze stara izgubi vstopno datoteko (ponovni zagon stare ne uspe)
    const klic = { tece: async () => (writeFileSync(vstop, "process.exit(1)"), false) };
    try {
      await namestiOmniroute(n.token, n.dir, { ...odvisnosti(), klic });
      await pocakajNamestitev();
    } finally {
      rmSync(path.join(n.dir, "nova-pade"));
      writeFileSync(vstop, kopija);
    }
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.tece, false);
    assert.doesNotMatch(st.napaka ?? "", /še naprej uporablja prejšnjo/, "stara ne streze - Lina tega ne sme trditi");
    assert.match(st.napaka ?? "", /prejšnje.*ni mogla znova zagnati/);
    await odstraniOmniroute(n.token, n.dir);
  });

  it("#2 kontrola: kljuca ni, nova reza ga ustvari in vrne modele -> preklop, Mozgani dobijo kljuc", async () => {
    await ustaviOmniroute();
    const n = await nova();
    writeFileSync(path.join(n.dir, "nova-kljuc-pade"), "1");
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    rmSync(path.join(n.dir, "nova-kljuc-pade"));
    assert.match((await stanjeNamestitve(n.token, n.dir)).napaka ?? "", /ključa/);
    await ustaviOmniroute();
    writeFileSync(path.join(korenOmniroute(n.dir), "koncano"), "3.8.40\n");
    dovoliNadgradnjo(n.dir);
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.napaka, null);
    assert.equal(st.pripravljeno, true);
    assert.equal(JSON.parse(readFileSync(path.join(korenOmniroute(n.dir), "koncano"), "utf8")).mapa, "nadgradnja");
    assert.equal((await readBrain(n.token, n.dir)).shranjeni?.find((p) => p.provider === "omniroute")?.naslov, `http://127.0.0.1:${vrata}/v1`);
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });
});

describe("NALOGA-97e, odlocitev lastnika: nadgradnja OmniRoute (~3 GB) samo z odgovorom Da", () => {
  it("brez odgovora: ob zagonu Line se nic ne prenese, stara tece, stanje ponudi vprasanje z velikostjo", async () => {
    const n = await namescenaStara97e(false);
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm97e(n.dir), 1, "nadgradnja se ne sme zaceti sama");
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.tece, true, "stara tece");
    assert.equal(readFileSync(path.join(korenOmniroute(n.dir), "koncano"), "utf8"), "3.8.40\n");
    assert.deepEqual(st.nadgradnja, { razlicica: OMNIROUTE_RAZLICICA, velikostGb: 3, odlocitev: null });
    // gumb »Zaženi« (OmniRoute ne tece) tudi ne prenese nicesar
    await ustaviOmniroute();
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm97e(n.dir), 1, "zagon ni soglasje za prenos");
    assert.equal((await stanjeNamestitve(n.token, n.dir)).tece, true);
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("Ne: zapomnjeno, ob naslednjih zagonih brez vprasanja in brez prenosa; Da (spremenjeno v Mozganih): nadgradnja zdaj", async () => {
    const n = await namescenaStara97e(false);
    const ne = await N.odlociNadgradnjo(n.token, false, n.dir, odvisnosti());
    assert.equal(ne.nadgradnja?.odlocitev, "ne");
    for (let i = 0; i < 2; i += 1) {
      await ustaviOmniroute();
      await zazeniObZagonu(n.dir, odvisnosti());
      await pocakajNamestitev();
    }
    assert.equal(klicevNpm97e(n.dir), 1);
    assert.equal((await stanjeNamestitve(n.token, n.dir)).nadgradnja?.odlocitev, "ne");
    await N.odlociNadgradnjo(n.token, true, n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm97e(n.dir), 2);
    const st = await stanjeNamestitve(n.token, n.dir);
    assert.equal(st.napaka, null);
    assert.equal(st.nadgradnja, null, "po nadgradnji ni vec vprasanja");
    assert.equal(JSON.parse(readFileSync(path.join(korenOmniroute(n.dir), "koncano"), "utf8")).mapa, "nadgradnja");
    await assert.rejects(N.odlociNadgradnjo("napacen-zeton", true, n.dir, odvisnosti()));
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("slepi pregled 97e P2: Da, ko je zapor zaseden (zagon stare reze), se vseeno izvede (ne izgubi se tiho)", async () => {
    const n = await namescenaStara97e(false);
    // zapor drzi gumb »Zaženi« (zagon stare reze, odlocitev ze prebrana); Da pride med tem
    await namestiOmniroute(n.token, n.dir, odvisnosti());
    await N.odlociNadgradnjo(n.token, true, n.dir, odvisnosti());
    for (let i = 0; i < 2; i += 1) await pocakajNamestitev();
    assert.equal(klicevNpm97e(n.dir), 2, "Da mora sprožiti nadgradnjo");
    assert.equal((await stanjeNamestitve(n.token, n.dir)).nadgradnja, null);
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });

  it("slepi pregled 97e P4: dvojni klik (dva hkratna odgovora) ne vrne napake", async () => {
    const n = await namescenaStara97e(false);
    await Promise.all([N.odlociNadgradnjo(n.token, false, n.dir, odvisnosti()), N.odlociNadgradnjo(n.token, false, n.dir, odvisnosti())]);
    assert.equal((await stanjeNamestitve(n.token, n.dir)).nadgradnja?.odlocitev, "ne");
    await odstraniOmniroute(n.token, n.dir);
  });

  it("odgovor za drug zaklep (starejsa Lina) ne velja: vprasanje znova", async () => {
    const n = await namescenaStara97e(false);
    writeFileSync(path.join(korenOmniroute(n.dir), "nadgradnja-odlocitev.json"), JSON.stringify({ oznaka: "3.8.40+star", odgovor: "da" }));
    await zazeniObZagonu(n.dir, odvisnosti());
    await pocakajNamestitev();
    assert.equal(klicevNpm97e(n.dir), 1);
    assert.equal((await stanjeNamestitve(n.token, n.dir)).nadgradnja?.odlocitev, null);
    await ustaviOmniroute();
    await odstraniOmniroute(n.token, n.dir);
  });
});

const klicevNpm97e = (dir: string) => json<unknown[]>(path.join(korenOmniroute(dir), "npm-klici.json")).length;
async function namescenaStara97e(da = true) {
  await ustaviOmniroute();
  const n = await nova();
  await namestiOmniroute(n.token, n.dir, odvisnosti());
  await pocakajNamestitev();
  await ustaviOmniroute();
  writeFileSync(path.join(korenOmniroute(n.dir), "koncano"), "3.8.40\n");
  if (da) dovoliNadgradnjo(n.dir);
  return n;
}
