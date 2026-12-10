// Naloga 38: varovala za orodja, uvozena iz dela Antigravity (slepi pregled A/B/C). Vsak preizkus je VARNO pognati tudi na drevesu
// brez popravkov (557f6d0): nic ne zazene prave naprave, ne brise zunaj zacasne mape in ne kopira mape same vase.
import assert from "node:assert/strict";
import { samoLinux } from "./preizkus-platforma.ts";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { dopolniPath, mejeOrodijOrkestratorja, podpisSeznama } from "./claude-naloge.server.ts";
import { preveriMapo } from "./claude-naloge.ts";
import { odstraniDelovnoKopijo, ustvariDelovnoKopijo } from "./delovna-kopija.server.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const kontekst = { nalogaId: "o-n38", signal: new AbortController().signal };

async function okolje(dovoljene: (baza: string) => string[], prepovedane: (baza: string) => string[] = () => []) {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38-")));
  const root = path.join(baza, "podatki");
  await mkdir(root, { recursive: true });
  const mape = dovoljene(baza);
  const prep = prepovedane(baza);
  for (const m of [...mape, ...prep]) await mkdir(m, { recursive: true });
  await writeFile(
    path.join(root, "claude-naloge.json"),
    JSON.stringify({ v: 1, mape, naloge: [], prepovedane: prep, podpisMap: await podpisSeznama(root, "mape", mape), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", prep) }),
  );
  const orodje = (ime: string) => {
    const o = orodjaLine(root).find((x) => x.definicija.ime === ime);
    assert.ok(o, ime);
    return o;
  };
  return { baza, root, orodje, pocisti: () => rm(baza, { recursive: true, force: true }) };
}

test("A1: zazeni_preizkuse brez peskovnika NE izvede skripte projekta", { skip: samoLinux("produkcija na Windows zazeni_preizkuse zavrne (peskovnik bubblewrap je samo Linux) - preverjeno v naloga-81-gradle-npm") }, async () => {
  const e = await okolje((b) => [path.join(b, "projekt")]);
  try {
    const projekt = path.join(e.baza, "projekt");
    const znak = path.join(projekt, "ZAGNANO");
    await writeFile(path.join(projekt, "package.json"), JSON.stringify({ name: "x", scripts: { test: `node -e "require('fs').writeFileSync('ZAGNANO','1')"` } }));
    const r = await e.orodje("zazeni_preizkuse").izvedi({ mapa: projekt, ukaz: "npm test" }, kontekst);
    assert.equal(existsSync(znak), false, "skripta test se je izvedla zunaj peskovnika");
    assert.ok("napaka" in r && /Peskovnik/.test(r.napaka), JSON.stringify(r).slice(0, 300));
  } finally {
    await e.pocisti();
  }
});

test("A3/B3: odstraniDelovnoKopijo ne izbrise mape, ki ni kopija Line v scratch", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38-odstrani-")));
  try {
    const dom = path.join(baza, "dom");
    const tuja = path.join(baza, "dom", "Dokumenti");
    await mkdir(tuja, { recursive: true });
    await writeFile(path.join(tuja, "pomembno.txt"), "x");
    const kopijaBrezOznake = path.join(dom, ".gemini", "antigravity", "scratch", "lina-racunalnik-0214");
    await mkdir(kopijaBrezOznake, { recursive: true });
    const r1 = await odstraniDelovnoKopijo(tuja, { dom } as never);
    const r2 = await odstraniDelovnoKopijo(kopijaBrezOznake, { dom } as never);
    assert.equal(existsSync(path.join(tuja, "pomembno.txt")), true, "izbrisana tuja mapa");
    assert.equal(existsSync(kopijaBrezOznake), true, "izbrisan lastnikov projekt v scratch");
    assert.equal(r1.ok, false);
    assert.equal(r2.ok, false);
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});

test("C4/B4: ustvariDelovnoKopijo ne kopira prepovedane ali skrite mape", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38-kopija-")));
  try {
    const dovoljena = path.join(baza, "delo");
    const prepovedana = path.join(dovoljena, "brskalnik");
    const skrita = path.join(dovoljena, ".zasebno", "projekt");
    for (const m of [prepovedana, skrita]) {
      await mkdir(m, { recursive: true });
      await writeFile(path.join(m, "koda.ts"), "x");
    }
    const meje = { dovoljene: [dovoljena], prepovedane: [prepovedana] };
    const c1 = path.join(baza, "cilj1");
    const c2 = path.join(baza, "cilj2");
    const r1 = await ustvariDelovnoKopijo({ izvornaPot: prepovedana, ciljnaMapa: c1, nacin: "kopija", dom: baza, meje } as never);
    const r2 = await ustvariDelovnoKopijo({ izvornaPot: skrita, ciljnaMapa: c2, nacin: "kopija", dom: baza, meje } as never);
    assert.equal(existsSync(c1), false, "prepovedana mapa skopirana");
    assert.equal(existsSync(c2), false, "skrita mapa skopirana");
    assert.equal(r1.ok, false);
    assert.equal(r2.ok, false);
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});

test("B1/A4: odpri_zunanjo_kodo ne odpre zipa zunaj dovoljenih map", async () => {
  const e = await okolje((b) => [path.join(b, "projekt")]);
  try {
    const zunaj = path.join(e.baza, "zasebno");
    await mkdir(zunaj, { recursive: true });
    const zip = path.join(zunaj, "kopija.zip");
    await writeFile(zip, ustvariZip([{ pot: "skrivno.txt", vsebina: "zasebno" }]));
    const r = await e.orodje("odpri_zunanjo_kodo").izvedi({ vir: "zip", pot: zip }, kontekst);
    assert.ok("napaka" in r, `zip zunaj dovoljenih map je bil odprt: ${JSON.stringify(r).slice(0, 200)}`);
  } finally {
    await e.pocisti();
  }
});

test("B2: shrani_nov_zip ne pise zunaj dovoljenih map", async () => {
  const e = await okolje((b) => [path.join(b, "projekt")]);
  try {
    const zip = path.join(e.baza, "projekt", "vir.zip");
    await writeFile(zip, ustvariZip([{ pot: "a.txt", vsebina: "a" }]));
    const odprto = await e.orodje("odpri_zunanjo_kodo").izvedi({ vir: "zip", pot: zip }, kontekst);
    assert.ok("ok" in odprto && odprto.ok, JSON.stringify(odprto).slice(0, 200));
    const sejaId = String((odprto as { sejaId?: string }).sejaId);
    const pr = await e.orodje("preglej_razlike").izvedi({ sejaId }, kontekst);
    const sha = String((pr as { sha256?: string }).sha256);
    const cilj = path.join(e.baza, "autostart", "lina.zip");
    await mkdir(path.dirname(cilj), { recursive: true });
    const r = await e.orodje("shrani_nov_zip").izvedi({ sejaId, potrjenaZgostitev: sha, ciljnaPot: cilj }, kontekst);
    assert.equal(existsSync(cilj), false, "zip zapisan zunaj dovoljenih map");
    assert.ok("napaka" in r);
  } finally {
    await e.pocisti();
  }
});

test("B14/A9: preberi_datoteko v seji zunanje kode zavrne skrivnosti in tuje mape", async () => {
  const e = await okolje((b) => [path.join(b, "projekt")]);
  try {
    const seja = path.join(e.root, "zunanja-koda", "zk-0123456789abcdef", "delo");
    const tuja = path.join(e.root, "zunanja-koda", "ni-seja", "delo");
    for (const m of [seja, tuja]) await mkdir(m, { recursive: true });
    await writeFile(path.join(seja, ".env"), "KLJUC=sk-1234");
    await writeFile(path.join(tuja, "a.txt"), "x");
    const beri = e.orodje("preberi_datoteko");
    const r1 = await beri.izvedi({ pot: path.join(seja, ".env") }, kontekst);
    const r2 = await beri.izvedi({ pot: path.join(tuja, "a.txt") }, kontekst);
    assert.ok("napaka" in r1, "prebrana .env iz zunanje kode");
    assert.ok("napaka" in r2, "prebrana datoteka iz mape, ki ni seja");
  } finally {
    await e.pocisti();
  }
});

test("A5/B6: orodja, ki vrnejo lokalno vsebino ali poti, so zasebna (splet za njimi caka lastnika)", () => {
  const orodja = orodjaLine(path.join(os.tmpdir(), "lina-n38-ni"));
  for (const ime of ["isci_v_kodi", "poisci_projektne_poti", "odpri_zunanjo_kodo", "preglej_razlike"]) {
    const o = orodja.find((x) => x.definicija.ime === ime);
    assert.equal(o?.zasebniIzid, true, ime);
  }
  const namesti = orodja.find((x) => x.definicija.ime === "namesti_apk_na_telefon");
  assert.deepEqual((namesti?.definicija.parametri as { required?: string[] }).required, ["apkPot", "naprava"]);
});

test("C5: preveriMapo - skrit del pod dovoljeno mapo in domaca mapa sama nista dovoljena", () => {
  const dom = "/home/uporabnik";
  const meje = { dom, dovoljene: ["/home/uporabnik/.x"], podatki: "/home/uporabnik/.local/share/lina" };
  assert.deepEqual(preveriMapo("/home/uporabnik/.x/projekt", meje), { razlog: "mapa-skrita" });
  assert.ok("razlog" in preveriMapo(dom, meje), "domaca mapa sama je bila sprejeta");
  assert.deepEqual(preveriMapo("/home/uporabnik/.gemini/antigravity/scratch/lina", meje), { mapa: path.resolve("/home/uporabnik/.gemini/antigravity/scratch/lina") }); // naloga 97: razresena pot
  assert.deepEqual(preveriMapo("/home/uporabnik/.gemini/antigravity/scratch/.ssh", meje), { razlog: "mapa-skrita" });
});

test("C5d: dovoljena mapa s scratch kot podnizom pod skrito mapo ni dovoljena", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38-meje-")));
  try {
    const dom = path.join(baza, "dom");
    const root = path.join(baza, "podatki");
    const zvita = path.join(dom, ".ssh", ".gemini", "antigravity", "scratch");
    const prava = path.join(dom, ".gemini", "antigravity", "scratch", "projekt");
    for (const m of [root, zvita, prava]) await mkdir(m, { recursive: true });
    const mape = [zvita, prava];
    await writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({ v: 1, mape, naloge: [], prepovedane: [], podpisMap: await podpisSeznama(root, "mape", mape), podpisPrepovedanih: await podpisSeznama(root, "prepovedane", []) }));
    const m = await mejeOrodijOrkestratorja(root, { dom } as never);
    assert.deepEqual(m.dovoljene, [prava]);
  } finally {
    await rm(baza, { recursive: true, force: true });
  }
});

test("A10/C9: dopolniPath - sistemske mape pred uporabniskimi", { skip: samoLinux("dopolniPath na Windows PATH pusti nespremenjen (glej preizkus naloga 82 spodaj)") }, () => {
  const p = dopolniPath("/home/u/.local/bin:/usr/bin:/bin", "/home/u").split(path.delimiter);
  assert.ok(p.indexOf("/usr/bin") < p.indexOf("/home/u/.local/bin"), p.join(":"));
  assert.ok(p.indexOf("/bin") < p.indexOf("/home/u/bin"), p.join(":"));
});

test("naloga 82: dopolniPath na Windows PATH pusti nespremenjen (\\usr\\bin na korenu diska lahko ustvari vsak uporabnik)", async () => {
  const win = "C:\\Windows\\system32;C:\\Program Files\\Git\\cmd";
  assert.equal(dopolniPath(win, "C:\\Users\\u", true), win);
  assert.equal(dopolniPath(undefined, "C:\\Users\\u", true), "");
  // kopija v vticniku (ne sme uvoziti kode Line) mora ostati enaka tej funkciji
  const telo = (s: string) => s.slice(s.indexOf("function dopolniPath"), s.indexOf("\n}\n", s.indexOf("function dopolniPath"))).split("\n").slice(1).join("\n");
  const koren = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const vticnik = await readFile(path.join(koren, "server/plugins/lina-zagon.ts"), "utf8");
  const lina = await readFile(path.join(koren, "src/lib/lina/claude-naloge.server.ts"), "utf8");
  assert.ok(telo(lina).includes("if (windows)"), "varovalo Windows v claude-naloge.server.ts");
  assert.equal(telo(vticnik), telo(lina), "telo dopolniPath v vticniku in v claude-naloge.server.ts");
  assert.match(vticnik, /function dopolniPath\(pathNiz\?: string, dom: string = homedir\(\), windows: boolean = process\.platform === "win32"\)/);
});

async function prostaVrata(): Promise<number> {
  return new Promise((r) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const v = (s.address() as net.AddressInfo).port;
      s.close(() => r(v));
    });
  });
}

test("A12/A13: Lina-Kernel - lupina in ADB, ki spremeni napravo, sta zavrnjena; zeton se ne izpise", async () => {
  const baza = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38-kernel-")));
  const zeton = "z".repeat(40);
  const vrata = await prostaVrata();
  // lazni adb: tudi ob napaki v kodi se ne dotakne prave naprave, samo zapise znak
  const bin = path.join(baza, "bin");
  await mkdir(bin);
  await writeFile(path.join(bin, "adb"), `#!/bin/sh\necho "$@" >> "${baza}/adb-klici"\n`);
  await chmod(path.join(bin, "adb"), 0o755);
  const skripta = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../scripts/lina-kernel.py");
  const proc = spawn("python3", ["-I", skripta, "--host", "127.0.0.1", "--port", String(vrata)], {
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: baza, LINA_KERNEL_TOKEN: zeton },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let izpis = "";
  proc.stdout.on("data", (d) => (izpis += String(d)));
  proc.stderr.on("data", (d) => (izpis += String(d)));
  try {
    let pripravljen = false;
    for (let i = 0; i < 50 && !pripravljen; i++) {
      await new Promise((r) => setTimeout(r, 100));
      pripravljen = await fetch(`http://127.0.0.1:${vrata}/api/stanje`, { headers: { Authorization: `Bearer ${zeton}` } }).then((o) => o.ok, () => false);
    }
    assert.ok(pripravljen, `kernel se ni zagnal: ${izpis}`);
    const poslji = (pot: string, telo: unknown) =>
      fetch(`http://127.0.0.1:${vrata}${pot}`, { method: "POST", headers: { Authorization: `Bearer ${zeton}`, "Content-Type": "application/json" }, body: JSON.stringify(telo) });
    const znak = path.join(baza, "lupina-znak");
    const t = await poslji("/api/terminal", { ukaz: ["touch", znak] });
    const z = await poslji("/api/datoteke/zapisi", { pot: path.join(baza, "zapis.txt"), vsebina: "x" });
    const a = await poslji("/api/adb", { ukaz: ["reboot", "bootloader"] });
    const a2 = await poslji("/api/adb", { ukaz: ["shell", "dumpsys", "battery", "set", "level", "5"] });
    await writeFile(path.join(baza, "zasebno.txt"), "skrivnost");
    const br = await poslji("/api/datoteke/preberi", { pot: path.join(baza, "zasebno.txt") });
    assert.equal(a2.status, 403, "dumpsys battery set");
    assert.equal(br.status, 403, "branje datoteke brez vklopa");
    assert.equal(existsSync(znak), false, "ukaz lupine se je izvedel");
    assert.equal(existsSync(path.join(baza, "zapis.txt")), false, "zapis datoteke je uspel");
    const adbKlici = existsSync(path.join(baza, "adb-klici")) ? (await import("node:fs")).readFileSync(path.join(baza, "adb-klici"), "utf8") : "";
    assert.equal(/reboot|bootloader|battery/.test(adbKlici), false, `adb, ki spremeni napravo, je bil poklican: ${adbKlici}`);
    assert.equal(t.status, 403);
    assert.equal(z.status, 403);
    assert.equal(a.status, 403);
    assert.equal(izpis.includes(zeton), false, "zeton v izpisu (dnevnik systemd)");
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 200));
    await rm(baza, { recursive: true, force: true });
  }
});

test("C12/tocka 5: v navodilo asistentke gredo samo pregledani skili", async () => {
  const { SKILI_ASISTENTKE_MD } = await import("./skili-asistentka.generated.ts");
  const imena = SKILI_ASISTENTKE_MD.map((s) => s.ime);
  assert.equal(imena.includes("agent-reach"), false, "agent-reach v navodilu");
  assert.equal(imena.includes("awesome-freellm-apis"), false, "awesome-freellm-apis v navodilu");
  const potGeneratorja = "../../../scripts/skili-asistentka-v-modul.mjs";
  const { PREGLEDANI_SKILI } = (await import(potGeneratorja)) as { PREGLEDANI_SKILI?: string[] };
  assert.ok(Array.isArray(PREGLEDANI_SKILI), "seznam pregledanih skilov manjka");
  for (const i of imena) assert.ok(PREGLEDANI_SKILI.includes(i), i);
});

test("C7: naslov racunalnika brez poti/uporabnika; odgovor 404 ni uskladitev kljucev", async () => {
  const { dodajAliPosodobiRacunalnik, uskladiKljuceZDrugimiRacunalniki, preberiSeznanjeneRacunalnike } = await import("./racunalniki-mreza.server.ts");
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38-mreza-")));
  const izvirniFetch = globalThis.fetch;
  try {
    await assert.rejects(dodajAliPosodobiRacunalnik({ id: "n-1", ime: "x", odtis: "a".repeat(64), naslov: "127.0.0.1:9/zasebno?" } as never, dir));
    await dodajAliPosodobiRacunalnik({ id: "n-2", ime: "pc", odtis: "b".repeat(64), naslov: "192.0.2.10" } as never, dir);
    globalThis.fetch = (async () => new Response("ni", { status: 404 })) as typeof fetch;
    const izid = await uskladiKljuceZDrugimiRacunalniki(dir);
    assert.deepEqual(izid.uspesni, [], "404 steto kot uskladitev");
    const [r] = await preberiSeznanjeneRacunalnike(dir);
    assert.equal(r?.zadnjaSinhronizacija, undefined, "lazna zadnja sinhronizacija");
  } finally {
    globalThis.fetch = izvirniFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test("P1/B7: preglej_razlike in shrani_nov_zip zavrneta id seje z ../", async () => {
  const e = await okolje((b) => [path.join(b, "projekt")]);
  try {
    const tuja = path.join(e.baza, "tuje");
    await mkdir(path.join(tuja, "izvirnik"), { recursive: true });
    await mkdir(path.join(tuja, "delo"), { recursive: true });
    await writeFile(path.join(tuja, "delo", "skrivno.txt"), "ZASEBNA-VSEBINA");
    const sejaId = path.relative(path.join(e.root, "zunanja-koda"), tuja);
    const r = await e.orodje("preglej_razlike").izvedi({ sejaId }, kontekst);
    assert.equal(JSON.stringify(r).includes("ZASEBNA-VSEBINA"), false, "prebrana mapa zunaj seje");
    assert.ok("napaka" in r);
  } finally {
    await e.pocisti();
  }
});

test("A11/C6: naprava ne odobri tujega vprasanja in ne odobri brez zgostitve prikaza", async () => {
  const { IzvajalecOrkestrator, oznakaOdobritve } = await import("./izvajalec-orkestrator.server.ts");
  const v = await import("./vprasanja-agentov.server.ts");
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "lina-n38-odobri-")));
  try {
    v.odpriTekVLini(root, "druga-naloga", root, false);
    const { id } = v.zastaviVprasanjeVLini(root, "druga-naloga", "zapisi_datoteko", { pot: "/tmp/x", vsebina: "y" });
    const izv = new IzvajalecOrkestrator({ root });
    // naloga n1 telefona je poslala svoje vprasanje »lastno«; id je vprasanje DRUGE naloge, zgostitve ni
    const aktivne = (izv as unknown as { aktivne: Map<string, unknown> }).aktivne;
    aktivne.set("n1", { orkestratorId: "o1", posiljatelj: "tel", naDogodek: () => undefined, ustavljeno: false, poslano: new Map([["lastno", { zgostitev: "z", orodje: "x", predogled: "x" }]]) });
    await assert.rejects(izv.odobri("n1", oznakaOdobritve(id), true, "tel"), /ne pripada/);
    assert.equal(v.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.id === id)?.stanje, "caka", "tuje vprasanje odobreno");
    // lastno vprasanje: brez ali z napacno zgostitvijo prikaza zavrnjeno, z ujemajoco odobreno (pozitivna pot)
    const shr = v.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.id === id)!;
    aktivne.set("n2", { orkestratorId: "o2", posiljatelj: "tel", naDogodek: () => undefined, ustavljeno: false, poslano: new Map([[id, { zgostitev: "prikaz-z", orodje: shr.orodje, predogled: shr.predogled }]]) });
    await assert.rejects(izv.odobri("n2", oznakaOdobritve(id), true, "tel"), /Zgostitev/);
    await assert.rejects(izv.odobri("n2", oznakaOdobritve(id), true, "tel", undefined, "druga"), /Zgostitev/);
    await assert.rejects(izv.odobri("n2", oznakaOdobritve(id), true, "drug-telefon", undefined, "prikaz-z"), /ne pripada/);
    await izv.odobri("n2", oznakaOdobritve(id), true, "tel", undefined, "prikaz-z");
    assert.equal(v.stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.id === id)?.stanje, "dovoljeno");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("naloga 87 (R2-17b): isci_v_kodi po preklicu (rok orodja) ne isce naprej in ne vrne zadetkov", async () => {
  const e = await okolje((b) => [path.join(b, "projekt")]);
  try {
    const projekt = path.join(e.baza, "projekt");
    for (let i = 0; i < 20; i++) await writeFile(path.join(projekt, `f${i}.txt`), "iskani niz\n");
    const ac = new AbortController();
    ac.abort();
    const r = await e.orodje("isci_v_kodi").izvedi({ mapa: projekt, poizvedba: "iskani" }, { nalogaId: "o-n87", signal: ac.signal });
    assert.ok("napaka" in r && /prekinjeno/.test(r.napaka), JSON.stringify(r).slice(0, 200));
    const z = await e.orodje("isci_v_kodi").izvedi({ mapa: projekt, poizvedba: "iskani" }, kontekst);
    assert.ok("rezultat" in z && /Najdeni zadetki \(20\)/.test(String(z.rezultat)), JSON.stringify(z).slice(0, 200));
  } finally {
    await e.pocisti();
  }
});
