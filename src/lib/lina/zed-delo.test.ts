/**
 * Lastnik 26. 12. 2026: »Iz telefona lina aplikacija morem videti kaj lina v zed pocne«. Zapisovalec (proces agenta) in most (streznik) sta
 * prava, prav tako shramba tekov in odgovor za telefon; ura, zivost procesa in razmiki so vbrizgani, da preizkus ne caka 60 s.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { chmod, lutimes, mkdir, mkdtemp, readdir, readFile, rename, stat, symlink, utimes, writeFile } from "node:fs/promises";
import nodeModule from "node:module";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as cakaj } from "node:timers/promises";
import { imaPosixDovoljenja } from "./platforma.server.ts";
import { tekoceDelo } from "./posodobitev.server.ts";
import { koncajTekVLini, odpriTekVLini, telefonVprasanja } from "./vprasanja-agentov.server.ts";
import { dolgoCakaVZedu, poveziZedSTelefonom, zapisovalecDela, type DeloZed, type ZapisDela } from "./zed-delo.server.ts";
import { vrsticaTekaZeda } from "./zed-vrstica.ts";

const ID = "lina-m1x2-abc123";
const KLJUC = `sk-ant-api03-${"aB3dE5fG7h".repeat(9)}`;
const novRoot = () => mkdtemp(path.join(tmpdir(), "zed-delo-"));
const mapa = (root: string) => path.join(root, "zed-delo");
const pot = (root: string, id = ID) => path.join(mapa(root), `${id}.json`);
const beri = async (root: string, id = ID) => JSON.parse(await readFile(pot(root, id), "utf8")) as DeloZed;
const cwd = path.join(homedir(), "projekti", "moja-trgovina");
const delo = (o: Partial<DeloZed> = {}): DeloZed => ({
  v: 1, id: ID, cwd, naloga: "Popravi košarico", korak: "Berem src/a.ts", stanje: "dela", zacetek: Date.now(), utrip: Date.now(), pid: process.pid, ...o,
});
async function zapisi(root: string, d: unknown, id = ID): Promise<void> {
  await mkdir(mapa(root), { recursive: true });
  // kot writeJson: most nikoli ne vidi pol datoteke
  await writeFile(`${pot(root, id)}.nov`, typeof d === "string" ? d : JSON.stringify(d));
  await rename(`${pot(root, id)}.nov`, pot(root, id));
}
async function dokler(pogoj: () => boolean | Promise<boolean>, kaj: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (await pogoj()) return;
    await cakaj(10);
  }
  assert.fail(`ni se zgodilo: ${kaj}`);
}
/** Tek na danem mestu: prvi pogovor preizkusa dobi mesto 1. */
const tek = (root: string, mesto = 1) => telefonVprasanja(root).teki.find((t) => t.naloga === `zed-lina-${mesto}`);
const tece = (root: string, mesto = 1) => tek(root, mesto)?.stanje === "tece";
/** Korak je v obeh jezikih isti, kjer jezik ni predmet preizkusa. */
const zapisovalec = (root: string, o: Parameters<typeof zapisovalecDela>[1] = {}) => {
  const z = zapisovalecDela(root, o);
  return { ...z, zapisi: (d: Omit<ZapisDela, "korakEn">) => z.zapisi({ korakEn: d.korak, ...d }) };
};
const HITRO = { aktivnoMs: 10, mirnoMs: 10 };

/* ------------------------------------------------------------------ zapisovalec */

test("zapis ima dogovorjeno obliko; skrivnost in domaca pot sta zakriti ze na disku, koda ne gre vanj", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 5 });
  z.zapisi({ id: ID, cwd, naloga: `Uporabi ${KLJUC}\nv ${homedir()}/projekti/x ${"dolgo ".repeat(100)}`, korak: `Pišem src/a.ts\nconst skrivna = "koda";`, stanje: "dela" });
  await dokler(() => stat(pot(root)).then(() => true, () => false), "zapis");
  const surovo = await readFile(pot(root), "utf8");
  const d = JSON.parse(surovo) as DeloZed;
  assert.deepEqual(Object.keys(d).sort(), ["cwd", "id", "korak", "naloga", "pid", "stanje", "utrip", "v", "zacetek"]);
  assert.equal(d.cwd, cwd);
  assert.equal(d.korak, "Pišem src/a.ts");
  assert.equal(d.pid, process.pid);
  assert.ok(Math.abs(Date.now() - d.utrip) < 5000 && Math.abs(Date.now() - d.zacetek) < 5000);
  assert.ok(!surovo.includes(KLJUC.slice(0, 24)), "kljuc na disku");
  assert.ok(!d.naloga.includes(homedir()) && d.naloga.includes("~/projekti/x"), d.naloga);
  assert.equal(Array.from(d.naloga).length, 200);
  if (imaPosixDovoljenja()) {
    assert.equal((await stat(mapa(root))).mode & 0o777, 0o700);
    assert.equal((await stat(pot(root))).mode & 0o777, 0o600);
  }
  await z.zapri();
});

test("absolutna pot takoj za dvopicjem se skrajsa, spletni naslov in relativna pot ostaneta", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 5 });
  z.zapisi({ id: ID, cwd, naloga: "glej:/srv/tajno/a.txt //srv/tajno/dva.txt file:////srv/tajno/tri.txt https://primer.si/pot/b.html src/lib/c.ts C:/delo/tajno/d.ts", korak: "x", stanje: "dela" });
  await z.zapri();
  assert.equal((JSON.parse(await readFile(pot(root), "utf8")) as DeloZed).naloga, "glej:…/a.txt …/dva.txt …/tri.txt https://primer.si/pot/b.html src/lib/c.ts …/d.ts");
});

test("kljuc, ki ga prereze meja 200 znakov, je zakrit pred rezom", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 5 });
  z.zapisi({ id: ID, cwd, naloga: `${"a ".repeat(90)}${KLJUC}`, korak: "x", stanje: "dela" });
  await z.zapri();
  assert.ok(!(await readFile(pot(root), "utf8")).includes("sk-ant"));
});

test("absolutna pot (tudi file:// in Windows) ostane brez map; relativna pot in naslov ostaneta", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 0 });
  z.zapisi({ id: ID, cwd, naloga: "Preglej [file:///mnt/zasebno/stranke/Novak.txt], C:\\Uporabniki\\ana\\x.txt in src/lib/a.ts, glej https://primer.si/a/b ali /etc", korak: "Berem: /srv/tajno/k.txt, src/b.ts", stanje: "dela" });
  await z.zapri();
  const d = JSON.parse(await readFile(path.join(root, "zed-delo", `${ID}.json`), "utf8"));
  assert.deepEqual([d.naloga, d.korak], ["Preglej […/Novak.txt], …\\x.txt in src/lib/a.ts, glej https://primer.si/a/b ali /etc", "Berem: …/k.txt, src/b.ts"]);
});

test("mape absolutne poti gredo proc ne glede na globino in tudi, ce jih zapisovalec ni zakril", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 0 });
  const globoka = `${"/a".repeat(40)}/tajno/ime/datoteka.txt`;
  z.zapisi({ id: ID, cwd, naloga: globoka, korak: `Berem ${globoka}`, stanje: "dela" });
  await z.zapri();
  assert.deepEqual([(await beri(root)).naloga, (await beri(root)).korak], ["…/datoteka.txt", "Berem …/datoteka.txt"]);
  // rocno zapisana datoteka: most je zadnji pred telefonom
  await zapisi(root, delo({ cwd: "/srv/tajno/trgovina", naloga: "Preglej /srv/tajno/stranke.txt", korak: "Berem file:///mnt/zasebno/Novak.txt" }));
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await dokler(() => tece(root), "tek");
  assert.deepEqual(tek(root)?.vrstice, ["Projekt: trgovina", "Naloga: Preglej …/stranke.txt", "Dela: Berem …/Novak.txt"]);
  odklopi();
});

test("obstojeca mapa z ohlapnimi pravicami se zapre", { skip: !imaPosixDovoljenja() }, async () => {
  const root = await novRoot();
  await mkdir(mapa(root));
  await chmod(mapa(root), 0o755);
  const z = zapisovalec(root, { razmikMs: 5 });
  z.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "dela" });
  await z.zapri();
  assert.equal((await stat(mapa(root))).mode & 0o777, 0o700);
});

test("hitri zapisi se zdruzijo, zadnji vedno pride; zacetek poteze ostane, nova poteza ima novega", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 300 });
  const zapisani = new Set<string>();
  z.zapisi({ id: ID, cwd, naloga: "n", korak: "korak 0", stanje: "dela" });
  await dokler(() => beri(root).then(() => true, () => false), "prvi zapis takoj");
  const prvi = await beri(root);
  const t0 = performance.now();
  for (let i = 1; i <= 40; i++) z.zapisi({ id: ID, cwd, naloga: "n", korak: `korak ${i}`, stanje: "dela" });
  await dokler(async () => {
    const k = (await beri(root)).korak;
    zapisani.add(k);
    return k === "korak 40";
  }, "zadnji zapis");
  assert.ok(performance.now() - t0 > 150, "drugi zapis pocaka na razmik");
  assert.deepEqual([...zapisani], ["korak 0", "korak 40"]);
  assert.equal((await beri(root)).zacetek, prvi.zacetek);
  z.zapisi({ id: ID, cwd, naloga: "n", korak: "Končano", stanje: "konec" });
  await dokler(async () => (await beri(root)).stanje === "konec", "konec");
  z.zapisi({ id: ID, cwd, naloga: "n2", korak: "k", stanje: "dela" });
  await dokler(async () => (await beri(root)).stanje === "dela", "nova poteza");
  assert.ok((await beri(root)).zacetek > prvi.zacetek);
  await z.zapri();
});

test("med potezo se utrip obnavlja, po koncu ne", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 5, utripMs: 20 });
  z.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "caka" });
  await dokler(() => beri(root).then(() => true, () => false), "zapis");
  const prvi = (await beri(root)).utrip;
  await dokler(async () => (await beri(root)).utrip > prvi + 40, "utrip");
  z.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "konec" });
  await dokler(async () => (await beri(root)).stanje === "konec", "konec");
  const zadnji = (await beri(root)).utrip;
  await cakaj(100);
  assert.equal((await beri(root)).utrip, zadnji);
  await z.zapri();
});

test("zapri zapise konec vsem zivim pogovorom in pocaka na zapis; potem ne pise vec", async () => {
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 60_000 });
  z.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "dela" });
  z.zapisi({ id: "lina-drugi", cwd, naloga: "n", korak: "k", stanje: "caka" });
  await z.zapri();
  assert.equal((await beri(root)).stanje, "konec");
  assert.equal((await beri(root, "lina-drugi")).stanje, "konec");

  const hiter = zapisovalec(root, { razmikMs: 1 });
  hiter.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "dela" });
  await dokler(async () => (await beri(root)).stanje === "dela", "zapis");
  await hiter.zapri();
  hiter.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "dela" });
  await cakaj(40);
  await hiter.zapri();
  assert.equal((await beri(root)).stanje, "konec");
});

test("neuspel zapis konca ni izgubljen: ponovi ga utrip ali zapri; nova poteza vmes ostane", { skip: !imaPosixDovoljenja() || process.getuid?.() === 0 }, async (t) => {
  const napake = t.mock.method(console, "error", () => undefined);
  for (const nacin of ["utrip", "zapri", "nova poteza"]) {
    const root = await novRoot();
    const z = zapisovalec(root, { razmikMs: 1, utripMs: nacin === "utrip" ? 20 : 60_000 });
    const n = napake.mock.callCount();
    z.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "dela" });
    await dokler(() => beri(root).then(() => true, () => false), "zapis");
    // pravice mape zed-delo zapisovalec popravi sam, zato je nedostopna mapa nad njo
    await chmod(root, 0o000);
    z.zapisi({ id: ID, cwd, naloga: "n", korak: "Končano", stanje: "konec" });
    await dokler(() => napake.mock.callCount() > n, "neuspel zapis");
    await chmod(root, 0o700);
    if (nacin === "nova poteza") {
      z.zapisi({ id: ID, cwd, naloga: "n2", korak: "k", stanje: "dela" });
      await dokler(async () => (await beri(root)).naloga === "n2", nacin);
      assert.equal((await beri(root)).stanje, "dela");
    }
    if (nacin === "utrip") await dokler(async () => (await beri(root)).stanje === "konec", nacin);
    await z.zapri();
    assert.equal((await beri(root)).stanje, "konec", nacin);
  }
});

test("sprememba sredi zapisa ni izgubljena: konec pogovora in nova poteza med zapisom konca", async () => {
  const root = await novRoot();
  let spusti = () => undefined as void;
  let klicev = 0;
  // jezik se bere tik pred zapisom: prvi trije zapisi tu obstanejo
  const jezik = () => (klicev++ > 2 ? Promise.resolve("sl" as const) : new Promise<"sl">((r) => void (spusti = () => r("sl"))));
  const z = zapisovalec(root, { razmikMs: 0, jezik });
  const p = (naloga: string, stanje: DeloZed["stanje"]) => z.zapisi({ id: ID, cwd, naloga, korak: "k", stanje });
  p("prva", "konec");
  await dokler(() => klicev === 1, "zapis konca v teku");
  p("druga", "dela");
  spusti();
  await dokler(() => klicev === 2, "zapis nove poteze v teku");
  assert.deepEqual([(await beri(root)).naloga, (await beri(root)).stanje], ["prva", "konec"]);
  p("druga", "caka");
  spusti();
  await dokler(() => klicev === 3, "zapis cakanja v teku");
  // Zed zapre agenta, ko je zapis »caka« ze pripravljen
  const konec = z.zapri();
  spusti();
  await konec;
  assert.deepEqual([(await beri(root)).naloga, (await beri(root)).stanje], ["druga", "konec"]);
});

test("zapisovalec ne vrze: tuj id, napacen vnos, mapa kot povezava ali datoteka", async (t) => {
  const napake = t.mock.method(console, "error", () => undefined);
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 5 });
  for (const id of ["../x", "lina-../x", "lina-A", `lina-${"a".repeat(61)}`, "zaslon-N-0012"]) z.zapisi({ id, cwd, naloga: "n", korak: "k", stanje: "dela" });
  z.zapisi({ id: ID, cwd, naloga: undefined as unknown as string, korak: "k", stanje: "dela" });
  await z.zapri();
  assert.deepEqual(await readdir(root), []);
  assert.equal(napake.mock.callCount(), 0);

  const drugam = await novRoot();
  await symlink(drugam, mapa(root));
  const p = zapisovalec(root, { razmikMs: 5 });
  p.zapisi({ id: ID, cwd, naloga: "n", korak: "k", stanje: "dela" });
  await p.zapri();
  assert.deepEqual(await readdir(drugam), []);
  assert.equal(napake.mock.callCount(), 1);
});

/* ------------------------------------------------------------------ most do telefona */

test("telefon vidi projekt, nalogo in korake; pot projekta, domaca pot in skrivnost ne gredo na telefon", async () => {
  const root = await novRoot();
  // rocno zapisana datoteka: zakrivanje v mostu velja tudi, ce ga zapisovalec ni opravil
  await zapisi(root, delo({ naloga: `Uporabi ${KLJUC}\nin ${homedir()}/skrivno`, korak: `Berem\n${homedir()}/a.ts` }));
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await dokler(() => tece(root), "tek");
  assert.deepEqual(tek(root)?.vrstice.map((v) => v.split(" ")[0]), ["Projekt:", "Naloga:", "Dela:"]);
  assert.equal(tek(root)?.vrstice[0], "Projekt: moja-trgovina");
  assert.equal(tek(root)?.vrstice[2], "Dela: Berem ~/a.ts");
  await zapisi(root, delo({ naloga: "Popravi", korak: "Čakam na tvoje dovoljenje v Zedu", stanje: "caka" }));
  await dokler(() => tek(root)?.vrstice.at(-1) === "Čaka: Čakam na tvoje dovoljenje v Zedu", "caka");
  const odgovor = JSON.stringify(telefonVprasanja(root));
  for (const x of [cwd, homedir(), KLJUC.slice(0, 24)]) assert.ok(!odgovor.includes(x), x);
  assert.equal(tek(root)?.mapa, "");
  assert.deepEqual(telefonVprasanja(root).vprasanja, []);
  odklopi();
  assert.equal(tece(root), false);
});

test("utrip sam ne doda vrstice; projekt in naloga se ponovita, preden izpadeta iz zadnjih 30 vrstic", async () => {
  const root = await novRoot();
  await zapisi(root, delo());
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await dokler(() => tece(root), "tek");
  for (let i = 0; i < 5; i++) {
    await zapisi(root, delo({ utrip: Date.now() + i }));
    await cakaj(15);
  }
  assert.equal(tek(root)?.vrstice.length, 3);
  for (let i = 0; i < 45; i++) {
    await zapisi(root, delo({ korak: `Korak ${i}` }));
    await dokler(() => tek(root)?.vrstice.at(-1) === `Dela: Korak ${i}`, `korak ${i}`);
    assert.ok(tek(root)?.vrstice.includes("Naloga: Popravi košarico") && tek(root)?.vrstice.includes("Projekt: moja-trgovina"), `korak ${i}`);
  }
  odklopi();
});

test("konec poteze konca tek, nova poteza istega pogovora ga nadaljuje z novo nalogo", async () => {
  const root = await novRoot();
  await zapisi(root, delo({ stanje: "konec" }));
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await cakaj(60);
  assert.equal(tek(root), undefined, "koncan pogovor ne odpre teka");
  await zapisi(root, delo());
  await dokler(() => tece(root), "tek");
  await zapisi(root, delo({ stanje: "konec" }));
  await dokler(() => tek(root)?.stanje === "koncano", "konec");
  await zapisi(root, delo({ naloga: "Dodaj preizkus" }));
  await dokler(() => tece(root), "nova poteza");
  assert.deepEqual(tek(root)?.vrstice.slice(-3), ["Projekt: moja-trgovina", "Naloga: Dodaj preizkus", "Dela: Berem src/a.ts"]);
  odklopi();
});

test("ubit Zed: tek se konca po 60 s brez utripa in takoj, ko procesa ni vec", async () => {
  const root = await novRoot();
  let zdaj = Date.now();
  let ziv = true;
  await zapisi(root, delo({ utrip: zdaj, stanje: "caka" }));
  const odklopi = await poveziZedSTelefonom(root, { ...HITRO, zdaj: () => zdaj, ziv: () => ziv });
  await dokler(() => tece(root), "tek");
  zdaj += 59_000;
  await cakaj(60);
  assert.equal(tece(root), true, "59 s je se v redu (utrip je na 15 s)");
  zdaj += 2_000;
  await dokler(() => tek(root)?.stanje === "napaka", "konec po 61 s");
  await zapisi(root, delo({ utrip: zdaj }));
  await dokler(() => tece(root), "utrip se je vrnil (racunalnik je spal)");
  ziv = false;
  await dokler(() => tek(root)?.stanje === "napaka", "mrtev proces");
  odklopi();
});

test("ubit Zed, pravi proces: SIGKILL agenta konca tek", { skip: !imaPosixDovoljenja() }, async () => {
  const root = await novRoot();
  const agent = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  await once(agent, "spawn");
  try {
    await zapisi(root, delo({ pid: agent.pid as number }));
    const odklopi = await poveziZedSTelefonom(root, HITRO);
    await dokler(() => tece(root), "tek");
    agent.kill("SIGKILL");
    await once(agent, "exit");
    await dokler(() => tek(root)?.stanje === "napaka", "konec po SIGKILL");
    odklopi();
  } finally {
    agent.kill("SIGKILL");
  }
});

test("neveljavna datoteka ne odpre teka: tipi, tuj id, pid skupine, utrip iz prihodnosti, velikost, povezava, mapa", async () => {
  const root = await novRoot();
  const slabe: unknown[] = [
    "ni json", "null", "[]", delo({ id: "lina-drug" }), { ...delo(), v: 2 }, { ...delo(), stanje: "tece" }, { ...delo(), naloga: 5 }, { ...delo(), korak: null },
    delo({ cwd: "relativna/pot" }), delo({ pid: 0 }), delo({ pid: -1 }), delo({ pid: 1.5 }), { ...delo(), pid: String(process.pid) },
    delo({ utrip: Date.now() + 3_600_000 }), { ...delo(), zacetek: "danes" }, delo({ naloga: "x".repeat(401) }), delo({ korak: "x".repeat(321) }), { ...delo(), dodatek: "x".repeat(40_000) },
  ];
  for (const [i, d] of slabe.entries()) await zapisi(root, typeof d === "string" ? d : { ...(d as object), ...((d as DeloZed).id === ID ? { id: `lina-s${i}` } : {}) }, `lina-s${i}`);
  await zapisi(root, delo({ id: "lina-VELIKE" }), "lina-VELIKE");
  const zunaj = await novRoot();
  await writeFile(path.join(zunaj, "tuja.json"), JSON.stringify(delo({ id: "lina-povezava" })));
  await symlink(path.join(zunaj, "tuja.json"), pot(root, "lina-povezava"));
  await mkdir(pot(root, "lina-mapa"));
  await zapisi(root, delo({ id: "lina-dobra", naloga: "dobra" }), "lina-dobra");
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await dokler(() => tece(root), "veljavna");
  assert.deepEqual(telefonVprasanja(root).teki.map((t) => t.naloga), ["zed-lina-1"]);
  assert.equal(tek(root)?.vrstice.includes("Naloga: dobra"), true);
  odklopi();
});

test("mapa, ki je ni vec mogoce brati, tek konca", { skip: !imaPosixDovoljenja() || process.getuid?.() === 0 }, async () => {
  const root = await novRoot();
  await zapisi(root, delo());
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await dokler(() => tece(root), "tek");
  await chmod(mapa(root), 0o000);
  await dokler(() => tek(root)?.stanje === "napaka", "konec");
  await chmod(mapa(root), 0o700);
  await dokler(() => tece(root), "spet berljiva");
  odklopi();
});

test("mapa zed-delo kot povezava se ne bere", async () => {
  const root = await novRoot();
  const zunaj = await novRoot();
  await zapisi(zunaj, delo());
  await symlink(mapa(zunaj), mapa(root));
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await cakaj(80);
  assert.deepEqual(telefonVprasanja(root).teki, []);
  odklopi();
});

test("hkrati je odprtih najvec 5 pogovorov, najnovejsi", async () => {
  const root = await novRoot();
  for (let i = 0; i < 8; i++) await zapisi(root, delo({ id: `lina-p${i}`, naloga: `p${i}`, zacetek: 1000 + i }), `lina-p${i}`);
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await dokler(() => telefonVprasanja(root).teki.length > 0, "teki");
  await cakaj(40);
  assert.deepEqual(telefonVprasanja(root).teki.map((t) => t.vrstice[1]).sort(), [3, 4, 5, 6, 7].map((i) => `Naloga: p${i}`));
  odklopi();
});

test("sesti pogovor zivega ne izrine: ta obdrzi mesto in stanje, novi pride na telefon, ko se eno sprosti", async () => {
  const root = await novRoot();
  const id = (i: number) => `lina-p${i}`;
  const p = (i: number, o: Partial<DeloZed> = {}) => zapisi(root, delo({ id: id(i), naloga: `p${i}`, zacetek: 1000 + i, ...o }), id(i));
  for (let i = 0; i < 5; i++) await p(i);
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  const teki = (stanje: string) => telefonVprasanja(root).teki.filter((t) => t.stanje === stanje).map((t) => t.vrstice.filter((v) => v.startsWith("Naloga: ")).at(-1)).sort();
  const vsi = (...i: number[]) => i.map((x) => `Naloga: p${x}`);
  await dokler(() => teki("tece").length === 5, "pet tekov");
  await p(5);
  await p(6);
  await cakaj(60);
  assert.deepEqual([teki("tece"), teki("napaka")], [vsi(0, 1, 2, 3, 4), []]);
  await p(2, { stanje: "konec" });
  // prosto mesto dobi najnovejsi od cakajocih
  await dokler(() => teki("tece").includes("Naloga: p6"), "p6");
  assert.deepEqual([teki("tece"), teki("napaka")], [vsi(0, 1, 3, 4, 6), []]);
  odklopi();
});

test("koncani pogovori ne izrinejo dnevnikov drugih agentov; mesto drugega pogovora ne pokaze korakov prejsnjega", async () => {
  const root = await novRoot();
  for (let i = 0; i < 12; i++) {
    odpriTekVLini(root, `c-tuj${i}`, "", false);
    koncajTekVLini(root, `c-tuj${i}`, true);
  }
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  const zaporedno = async (id: string, naloga: string) => {
    await zapisi(root, delo({ id, naloga, korak: `korak ${id}` }), id);
    const moj = () => telefonVprasanja(root).teki.find((t) => t.stanje === "tece");
    await dokler(() => moj()?.vrstice.at(-1) === `Dela: korak ${id}`, id);
    const t = moj()!;
    await zapisi(root, delo({ id, naloga, stanje: "konec" }), id);
    await dokler(() => !moj(), `konec ${id}`);
    return { mesto: t.naloga, vrstice: [...t.vrstice] };
  };
  const mesta: string[] = [];
  for (let i = 0; i < 12; i++) mesta.push((await zaporedno(`lina-z${i}`, "nadaljuj")).mesto);
  assert.deepEqual(mesta, Array.from({ length: 12 }, (_, i) => `zed-lina-${(i % 5) + 1}`));
  const teki = telefonVprasanja(root).teki.map((t) => t.naloga);
  assert.deepEqual(teki.filter((t) => t.startsWith("c-tuj")).length, 12, "dnevniki drugih ostanejo");
  assert.equal(teki.length, 17);
  // pogovor se vrne na svoje mesto; nov vzame najdlje nerabljeno
  assert.equal((await zaporedno("lina-z8", "nadaljuj")).mesto, mesta[8]);
  const nov = await zaporedno("lina-nov", "nadaljuj");
  assert.equal(nov.mesto, mesta[7]);
  // telefon vzame korake za zadnjo DRUGACNO vrstico »Naloga:« (ZedLine.kt): ob istem besedilu vmes stoji prazna
  assert.deepEqual(nov.vrstice.slice(-4), ["Naloga:", "Projekt: moja-trgovina", "Naloga: nadaljuj", "Dela: korak lina-nov"]);
  assert.equal((await zaporedno("lina-se-nov", "drugo")).vrstice.at(-4), "Dela: korak lina-z9", "ob drugem besedilu prazne vrstice ni");
  // naloga se med odprtim tekom zamenja: velja zadnje besedilo
  await zapisi(root, delo({ id: "lina-menja", naloga: "prvo", korak: "zacetek" }), "lina-menja");
  await dokler(() => telefonVprasanja(root).teki.some((t) => t.vrstice.at(-1) === "Dela: zacetek"), "zacetek");
  const menja = await zaporedno("lina-menja", "nadaljuj");
  for (let i = 0; i < 4; i++) await zaporedno(`lina-f${i}`, `polnilo ${i}`);
  const za = await zaporedno("lina-za", "nadaljuj");
  assert.deepEqual([za.mesto, za.vrstice.at(-4)], [menja.mesto, "Naloga:"]);
  odklopi();
});

test("dovoljenje, ki v Zedu caka dlje od 15 minut, ne zadrzi posodobitve Line; delo in sveze dovoljenje jo", async () => {
  const root = await novRoot();
  const minut = (n: number) => Date.now() - n * 60_000;
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  const po = async (d: Partial<DeloZed>) => {
    await zapisi(root, delo(d));
    await dokler(() => tek(root)?.vrstice.at(-1)?.endsWith(d.korak!) === true, d.korak!);
    return [...(await tekoceDelo(root)).keys()];
  };
  assert.deepEqual(await po({ korak: "a", stanje: "caka", cakaOd: minut(14) }), ["zed-lina-1"]);
  assert.deepEqual(await po({ korak: "b", stanje: "caka", cakaOd: minut(16) }), []);
  assert.equal(tece(root), true, "telefon se vedno vidi, da Lina caka");
  assert.deepEqual(await po({ korak: "c", stanje: "caka" }), ["zed-lina-1"], "stari agent casa ne zapise: kot prej");
  assert.deepEqual(await po({ korak: "d", stanje: "dela", cakaOd: minut(16) }), ["zed-lina-1"]);
  assert.deepEqual(await po({ korak: "e", stanje: "caka", cakaOd: minut(16) }), []);
  assert.deepEqual([dolgoCakaVZedu(root, "zed-lina-2"), dolgoCakaVZedu("/drugje", "zed-lina-1")], [false, false]);
  odklopi();
  assert.equal(dolgoCakaVZedu(root, "zed-lina-1"), false);
});

test("zapisovalec: cas cakanja samo ob dovoljenju in za vsako posebej; korak v jeziku vmesnika, tudi po zamenjavi med delom", async () => {
  const root = await novRoot();
  let jezik: "sl" | "en" = "en";
  const z = zapisovalecDela(root, { razmikMs: 1, utripMs: 20, jezik: async () => jezik });
  const po = async (stanje: DeloZed["stanje"], korak: string, korakEn: string, zapisan: string) => {
    z.zapisi({ id: ID, cwd, naloga: "n", korak, korakEn, stanje });
    await dokler(() => beri(root).then((d) => d.korak === zapisan && d.stanje === stanje, () => false), zapisan);
    return beri(root);
  };
  const a = await po("caka", "Čakam 1", "Waiting 1", "Waiting 1");
  assert.ok(Math.abs(Date.now() - a.cakaOd!) < 5000);
  assert.equal("korakEn" in a, false, "oblika datoteke ostane");
  await cakaj(30);
  assert.equal((await beri(root)).cakaOd, a.cakaOd, "utrip casa cakanja ne podaljsa");
  assert.ok((await po("caka", "Čakam 2", "Waiting 2", "Waiting 2")).cakaOd! > a.cakaOd!);
  assert.equal("cakaOd" in (await po("dela", "Razmišljam", "Thinking", "Thinking")), false);
  jezik = "sl";
  await dokler(async () => (await beri(root)).korak === "Razmišljam", "naslednji utrip je v novem jeziku");
  await z.zapri();
  // privzeto: izbira iz Nastavitev
  await writeFile(path.join(root, "jezik-vmesnika.json"), JSON.stringify({ izbira: "en" }));
  const p = zapisovalecDela(root, { razmikMs: 1 });
  p.zapisi({ id: ID, cwd, naloga: "n", korak: "Končano", korakEn: "Done", stanje: "konec" });
  await p.zapri();
  assert.equal((await beri(root)).korak, "Done");
});

test("okno Line: predpone vrstic Zeda v jeziku vmesnika, tuji teki ostanejo dobesedni", () => {
  const t = (k: string) => `<${k}>`;
  assert.deepEqual(["Projekt: a", "Naloga:", "Naloga: Dela: b", "Dela: c", "Čaka: č", "drugo: x", "Dela brez dvopicja"].map((v) => vrsticaTekaZeda("zed-lina-3", v, t)), ["<vaZedProjekt>: a", "<vaZedNaloga>:", "<vaZedNaloga>: Dela: b", "<vaZedDela>: c", "<vaZedCaka>: č", "drugo: x", "Dela brez dvopicja"]);
  assert.equal(vrsticaTekaZeda("o-0123456789abcdef", "Naloga: a", t), "Naloga: a");
});

test("po enem dnevu se pobrisejo samo svoje datoteke", async () => {
  const root = await novRoot();
  const vceraj = new Date(Date.now() - 25 * 60 * 60_000);
  const imena = ["lina-stara.json", ".lina-stara.json.123.0a1b2c3d.tmp", "zapiski.json", "lina-stara.json.bak", ".lina-stara.json.tmp", "lina-VELIKE.json"];
  await zapisi(root, delo({ id: "lina-nova", stanje: "konec" }), "lina-nova");
  for (const i of imena) {
    await writeFile(path.join(mapa(root), i), "{}");
    await utimes(path.join(mapa(root), i), vceraj, vceraj);
  }
  await symlink(path.join(mapa(root), "zapiski.json"), pot(root, "lina-povezava"));
  await lutimes(pot(root, "lina-povezava"), vceraj, vceraj);
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  await dokler(async () => (await readdir(mapa(root))).length <= 6, "brisanje");
  await cakaj(40);
  assert.deepEqual((await readdir(mapa(root))).sort(), [".lina-stara.json.tmp", "lina-VELIKE.json", "lina-nova.json", "lina-povezava.json", "lina-stara.json.bak", "zapiski.json"].sort());
  odklopi();
});

test("ponovljen priklop ne naredi nicesar, po odklopu je mogoc nov; brez mape je mirno", async () => {
  const root = await novRoot();
  const [a, b] = await Promise.all([poveziZedSTelefonom(root, HITRO), poveziZedSTelefonom(root, HITRO)]);
  assert.equal(a, b);
  assert.deepEqual(telefonVprasanja(root).teki, []);
  await zapisi(root, delo());
  await dokler(() => tece(root), "mapa nastane pozneje");
  assert.equal(await poveziZedSTelefonom(root), a);
  assert.equal(tece(root), true, "telefon ne dobi laznega konca");
  a();
  await cakaj(40);
  assert.equal(tece(root), false, "odklopljen most teka ne odpre znova");
  (await poveziZedSTelefonom(root, HITRO))(); // odklop sredi prvega branja
  await cakaj(60);
  assert.equal(tece(root), false, "branje, ki je bilo na poti, teka ne odpre");
  const c = await poveziZedSTelefonom(root, HITRO);
  assert.notEqual(c, a);
  await dokler(() => tece(root), "nov priklop");
  c();
});

test("od zapisovalca do telefona: poteza, dovoljenje, konec", async () => {
  const root = await novRoot();
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  const z = zapisovalec(root, { razmikMs: 5 });
  z.zapisi({ id: ID, cwd, naloga: "Popravi", korak: "Berem src/a.ts", stanje: "dela" });
  await dokler(() => tek(root)?.vrstice.at(-1) === "Dela: Berem src/a.ts", "dela");
  z.zapisi({ id: ID, cwd, naloga: "Popravi", korak: "Čakam na tvoje dovoljenje v Zedu", stanje: "caka" });
  await dokler(() => tek(root)?.vrstice.at(-1)?.startsWith("Čaka: ") === true, "caka");
  await z.zapri();
  await dokler(() => tek(root)?.stanje === "koncano", "zaprt Zed konca tek kot koncan");
  odklopi();
});

test("telefon razbere pravo vrstico mostu: predpone in ime teka iz ZedLine.kt", async () => {
  // Kotlin v node ne tece: iz njega pridejo dejanske konstante, z njimi se razbere, kar je most res poslal
  const kotlin = await readFile(new URL("../../../openline/android/podpis/src/main/kotlin/si/safeer/lina/podpis/ZedLine.kt", import.meta.url), "utf8");
  const niz = (ime: string) => new RegExp(`const val ${ime} = "([^"]+)"`).exec(kotlin)![1]!;
  const jeZed = new RegExp(/val TEK = Regex\("([^"]+)"\)/.exec(kotlin)![1]!);
  const root = await novRoot();
  const z = zapisovalec(root, { razmikMs: 1 });
  const odklopi = await poveziZedSTelefonom(root, HITRO);
  const zadnja = (predpona: string) => tek(root)?.vrstice.filter((v) => v.startsWith(predpona)).at(-1)?.slice(predpona.length).trim();
  z.zapisi({ id: ID, cwd, naloga: "Popravi košarico", korak: "Berem src/a.ts", stanje: "dela" });
  await dokler(() => zadnja(niz("DELA")) === "Berem src/a.ts", "korak");
  z.zapisi({ id: ID, cwd, naloga: "Popravi košarico", korak: "Čakam na dovoljenje", stanje: "caka" });
  await dokler(() => zadnja(niz("CAKA")) === "Čakam na dovoljenje", "cakanje");
  assert.deepEqual([zadnja(niz("PROJEKT")), zadnja(niz("NALOGA"))], ["moja-trgovina", "Popravi košarico"]);
  assert.match(tek(root)!.naloga, jeZed);
  await z.zapri();
  odklopi();
});

test("zagon Line: most do telefona je priklopljen pred telefonom, njegova napaka je v dnevniku in zagona ne ustavi", async (t) => {
  type Kavlji = { registerHooks(k: { resolve(s: string, c: { parentURL?: string }, naprej: (s: string, c: object) => { url: string }): { url: string; shortCircuit?: boolean } }): { deregister(): void } };
  const klici: string[] = [];
  const g = globalThis as { linaPreizkusZagona?: (ime: string, a: unknown[]) => unknown };
  g.linaPreizkusZagona = (ime, a) => {
    klici.push(ime);
    if (ime === "resolveDataDir") return `podatki ${a[0]}`;
    if (ime !== "poveziZedSTelefonom") return Promise.resolve();
    klici.push(String(a[0]));
    return Promise.reject(new Error("mapa ni berljiva"));
  };
  // prava zagonska pot; vsi njeni moduli so nadomestki, ki klic samo zapisejo (nic ne zazenejo in nic ne vklopijo)
  const kavlji = (nodeModule as unknown as Kavlji).registerHooks({
    resolve(s, c, naprej) {
      const r = naprej(s, c);
      if (!c.parentURL?.endsWith("zagon.server.ts?preizkus") || !s.startsWith(".")) return r;
      const imena = new Set([...readFileSync(new URL(r.url), "utf8").matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]!));
      const koda = [...imena].map((i) => `export const ${i} = (...a) => globalThis.linaPreizkusZagona(${JSON.stringify(i)}, a);`).join("\n");
      return { url: `data:text/javascript,${encodeURIComponent(koda)}`, shortCircuit: true };
    },
  });
  const dnevnik = t.mock.method(console, "error", () => undefined);
  try {
    const zagon = (await import(new URL("./zagon.server.ts?preizkus", import.meta.url).href)) as typeof import("./zagon.server.ts");
    const odgovor = await zagon.handleZagonRequest(new Request("http://127.0.0.1/api/zagon", { method: "POST", headers: { [zagon.GLAVA_ZAGONA]: zagon.novZetonZagona() } }), "x");
    assert.equal(odgovor.status, 200);
    // teh zagon ne caka: kavlji ostanejo, dokler niso vsi klicani, sicer bi se zagnali pravi moduli
    for (const ime of ["zazeniPovezavoOS", "zazeniLinaMcp", "zazeniObZagonu", "javiPrekinjenoOZedu"]) await dokler(() => klici.includes(ime), ime);
  } finally {
    kavlji.deregister();
    delete g.linaPreizkusZagona;
  }
  const mesto = klici.indexOf("poveziZedSTelefonom");
  assert.equal(klici[mesto + 1], "podatki x");
  assert.ok(mesto > 0 && mesto < klici.indexOf("uskladiAsistenta"), klici.join(" "));
  assert.deepEqual(dnevnik.mock.calls.map((k) => String(k.arguments[0])), ["lina: prikaz dela v Zedu na telefonu ni priklopljen: mapa ni berljiva"]);
});
