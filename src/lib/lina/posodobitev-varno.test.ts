/**
 * U1 (lastnik 21. 12. 2026): posodobitev ne prekine tekoce naloge ali klica in Lina nikoli ne caka zaprta na geslo. Skripta vprasa
 * streznik (stdout/stdin) pred oknom za geslo in znova po njem; Lina se zapre sele po drugem »da«. Skripta tu tece SAMO kot kopija z laznimi ukazi v zacasni mapi: prave Line, pkexec in
 * dpkg se preizkus ne dotakne (to preveri, preden jo zazene). Prava namestitev s pkexec tu NI preverjena.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, describe, it } from "node:test";
import { aktivniKlici, oznaciGlasovniPogovor } from "./aktivni-klic.ts";
import { asistentPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { spremljajGradnje } from "./gradnje-github.server.ts";
import * as P from "./posodobitev.server.ts";
import { koncajStreznik } from "../izhod-lupine.ts";
import { samoLinux } from "./preizkus-platforma.ts";
import { preberiSpominVmesnika, shraniSpominVmesnika } from "./spomin-vmesnika.server.ts";
import { prazenSpomin, razberiSpomin } from "./spomin-vmesnika.ts";
import { casZagonaProcesa } from "./tunel.server.ts";
import { koncajTekVLini, odpriTekVLini } from "./vprasanja-agentov.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-posodobitev-varno-"));
after(() => rmSync(KOREN, { recursive: true, force: true }));
const mapa = () => mkdtempSync(path.join(KOREN, "p-"));
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const pocakaj = async (pogoj: () => boolean | Promise<boolean>, kaj: string) => {
  for (let i = 0; i < 1000; i++) {
    if (await pogoj()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`ni docakal: ${kaj}`);
};

describe("U1 stanje: kaj tece", { skip: samoLinux("stanje procesa bere /proc") }, () => {
  it("nic ne tece = null; klic; klic brez osvezitve (izgubljen konec) ne steje", async () => {
    const root = mapa();
    assert.equal(await P.kajTece(root), null);
    aktivniKlici.set(root, { sid: "CA1", zadnji: Date.now() });
    assert.equal(await P.kajTece(root), "klic");
    aktivniKlici.set(root, { sid: "CA1", zadnji: Date.now() - 10 * 60_000 });
    assert.equal(await P.kajTece(root), null);
    aktivniKlici.delete(root);
  });

  it("agent v Lini = naloga; naloga orkestratorja, ki samo caka lastnika (zanka ne tece), ne zadrzi posodobitve", async () => {
    const root = mapa();
    odpriTekVLini(root, "c-agent", root, false);
    assert.equal(await P.kajTece(root), "naloga");
    koncajTekVLini(root, "c-agent", true);
    assert.equal(await P.kajTece(root), null);
    odpriTekVLini(root, `o-${"a".repeat(16)}`, "", false);
    assert.equal(await P.kajTece(root), null);
  });

  it("agent v terminalu: ziv proces = naloga, mrtev ne", async () => {
    const root = mapa();
    const zapis = (pidZagon: string) => writeFileSync(path.join(root, "claude-naloge.json"), JSON.stringify({ naloge: [{ stanje: "tece", pid: process.pid, pidZagon, potrjeno: new Date().toISOString() }] }));
    zapis(casZagonaProcesa(process.pid)!);
    assert.equal(await P.kajTece(root), "naloga");
    zapis("1");
    assert.equal(await P.kajTece(root), null);
  });

  it("neberljivo stanje nalog = neznano (nikoli prosto) in datoteka ostane, kot je", async () => {
    const root = mapa();
    const dat = path.join(root, "claude-naloge.json");
    for (const vsebina of ["{pokvarjeno", '{"naloge":"x"}']) {
      writeFileSync(dat, vsebina);
      assert.equal(await P.kajTece(root), "neznano", vsebina);
      assert.equal(readFileSync(dat, "utf8"), vsebina);
    }
  });

  it("naloga orkestratorja, ki je na disku »tece« in sveza, zanke v pomnilniku pa ni (dvojen modul) = neznano; stara ne zadrzi", async () => {
    const root = mapa();
    mkdirSync(path.join(root, "orkestrator"));
    const dat = path.join(root, "orkestrator", `o-${"b".repeat(16)}.json`);
    writeFileSync(dat, JSON.stringify({ faza: "caka-potrditev" }));
    assert.equal(await P.kajTece(root), null);
    writeFileSync(dat, JSON.stringify({ faza: "tece" }));
    assert.equal(await P.kajTece(root), "neznano");
    writeFileSync(dat, "{pokvarjeno");
    assert.equal(await P.kajTece(root), "neznano");
    utimesSync(dat, new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));
    assert.equal(await P.kajTece(root), null);
  });

  it("modul, nalozen dvakrat, deli stanje: odgovor, zacet v drugi kopiji, steje", async () => {
    const root = mapa();
    await setupOwner("geslo-test-1234", root);
    const kopija = (await import(`./asistent-pogovor.server.ts?kopija=${Date.now()}`)) as typeof import("./asistent-pogovor.server.ts");
    assert.notEqual(kopija.asistentPogovor, asistentPogovor, "res druga kopija modula");
    const odgovor = kopija.asistentPogovor("napacen-zeton", "zivjo", root).catch(() => undefined);
    assert.equal(await P.kajTece(root), "pogovor");
    await odgovor;
    for (const [dat, kljuc] of [["programerska-naloga.server", "lina.programerska.tekoce"], ["aktivni-klic", "lina.gradnje.prenosi"]]) {
      assert.ok(readFileSync(path.resolve(`src/lib/lina/${dat}.ts`), "utf8").includes(`Symbol.for("${kljuc}")`), dat);
    }
  });

  it("vticniki streznika (locen sveznj) ne uvozijo kode Line: druge kopije stanja v zgrajenem strezniku ni", () => {
    for (const f of readdirSync(path.resolve("server/plugins"))) {
      assert.doesNotMatch(readFileSync(path.resolve("server/plugins", f), "utf8"), /(from|import\()\s*["'][^"']*lib\/lina\//, f);
    }
  });

  it("glasovni pogovor v oknu Line = pogovor; po izteku znaka ne", async (t) => {
    const root = mapa();
    oznaciGlasovniPogovor(root);
    assert.equal(await P.kajTece(root), "pogovor");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 5 * 60_000 });
    assert.equal(await P.kajTece(root), null);
  });

  it("glasovni pogovor: vmesnik utripa, dokler mikrofon ali govor dela", () => {
    const tsx = readFileSync(path.resolve("src/components/lina2/pogovor.tsx"), "utf8");
    assert.match(tsx, /const glasDela = stanje !== "mirno" \|\| govori;/);
    assert.match(tsx, /setInterval\(javi, 15_000\)/);
  });

  it("prenos gradnje = naloga, po koncu ne", async () => {
    const root = mapa();
    const gradnja = { id: "a".repeat(16), tok: "racunalnik.yml", veja: "main", commit: "a".repeat(40), stanje: "prenasa", tekId: 1, poskusiPrenosa: 0 };
    writeFileSync(path.join(root, "gradnje-github.json"), JSON.stringify({ gradnje: [gradnja] }));
    let spusti = () => {};
    const vrata = new Promise<void>((r) => (spusti = r));
    let zacet = false;
    const tek = spremljajGradnje(root, { dom: root, najdi: () => "/ni/gh", izvedi: async () => { zacet = true; await vrata; throw new Error("konec"); }, obvesti: async () => undefined });
    await pocakaj(() => zacet, "zacetek prenosa");
    assert.equal(await P.kajTece(root), "naloga");
    spusti();
    await tek;
    assert.equal(await P.kajTece(root), null);
  });

  it("delo vodje (pregled, zdruzitev, osvezitev) = naloga; koncano ali pri lastniku ne", async () => {
    const root = mapa();
    const zapis = (naloge: unknown[], zdruzitve = {}) => writeFileSync(path.join(root, "claude-naloge.json"), JSON.stringify({ naloge, zdruzitve }));
    const n = (stanje: string, vodja: object, id = "n1") => ({ id, stanje, kopija: "/x", vodja });
    const korak = (stanje: string) => ({ id: "k1", stanje });
    const primeri: Array<[string, unknown[], object, P.RazlogCakanja | null]> = [
      ["agent koncal, diff za pregled", [n("koncano", { faza: "dela" })], {}, "naloga"],
      ["agent se ni zagnan", [n("dodeljeno", { faza: "dela" })], {}, null],
      ["pregled koncan", [n("koncano", { faza: "pregled", korak: "k1" }), korak("koncano")], {}, "naloga"],
      ["pregled se caka", [n("koncano", { faza: "pregled", korak: "k1" }), korak("dodeljeno")], {}, null],
      ["korak nepopoln: izberiDeloVodje ga ne prevzame", [n("koncano", { faza: "pregled", korak: "k1" }), korak("nepopolno")], {}, null],
      ["zdruzitev", [n("koncano", { faza: "zdruzi" })], {}, "naloga"],
      ["zdruzitev caka drugo nalogo", [n("koncano", { faza: "zdruzi", odcep: "n0" }), n("dodeljeno", { faza: "dela" }, "n0")], {}, null],
      ["pri lastniku", [n("koncano", { faza: "lastnik" })], {}, null],
      ["zdruzeno", [n("koncano", { faza: "zdruzeno" })], {}, null],
      ["osvezitev", [], { p: { osvezi: true } }, "naloga"],
    ];
    for (const [ime, naloge, zdruzitve, kaj] of primeri) {
      zapis(naloge, zdruzitve);
      assert.equal(await P.kajTece(root), kaj, ime);
    }
  });

  it("odgovor v pogovoru, ki se pripravlja = pogovor", async () => {
    const root = mapa();
    await setupOwner("geslo-test-1234", root);
    const odgovor = asistentPogovor("napacen-zeton", "zivjo", root).catch(() => undefined);
    assert.equal(await P.kajTece(root), "pogovor");
    await odgovor;
    await pocakaj(async () => (await P.kajTece(root)) === null, "konec odgovora");
  });
});

/** Zagon posodobitve z laznim otrokom: vrne, kar je streznik napisal skripti. */
const delo = (razlog: P.RazlogCakanja | null): P.TekoceDelo => new Map(razlog ? [[razlog, razlog]] : []);
async function zacni(stanje: { kaj: P.RazlogCakanja | null }, dodatno: P.Odvisnosti = {}) {
  const dir = mapa();
  const token = await setupOwner("geslo-test-1234", dir);
  const vir = mapa();
  writeFileSync(path.join(vir, "lina-lupina_0.3.0_amd64.deb"), "paket");
  writeFileSync(path.join(dir, "posodobitev.json"), JSON.stringify({ mapa: vir }));
  const otrok = Object.assign(new EventEmitter(), { unref() {}, stdin: new PassThrough(), stdout: new PassThrough() });
  let napisano = "";
  let zaprta = 0;
  otrok.stdin.on("data", (k) => (napisano += String(k)));
  const odv: P.Odvisnosti = {
    platforma: "linux", arh: "x64", skripta: "/ni/posodobi.sh", obstaja: () => true, env: {},
    izvedi: async (program) => (program.endsWith("dpkg-query") ? "0.2.0" : "Package: lina-lupina\nVersion: 0.3.0\n"),
    fetchFn: async () => { throw new Error("omrezje v preizkusu ni dovoljeno"); },
    zazeni: () => otrok,
    tekoceDelo: async () => delo(stanje.kaj),
    korakMs: 10,
    zapri: () => void zaprta++,
    ...dodatno,
  };
  assert.deepEqual(await P.zacniPosodobitev(token, dir, odv), { ok: true, razlicica: "0.3.0" });
  const caka = async () => {
    const s = await P.stanjePosodobitve(token, dir, odv);
    return s.naVoljo ? s.caka : undefined;
  };
  return { dir, token, odv, otrok, napisano: () => napisano, zaprta: () => zaprta, dovoljenj: () => (napisano.match(/^da$/gm) ?? []).length, caka, konec: () => otrok.emit("exit") };
}

describe("U1 streznik: »da« dobi skripta sele v varnem trenutku", { skip: samoLinux("posodobitev je samo za Linux amd64") }, () => {
  for (const razlog of ["naloga", "klic"] as const) {
    it(`tekoc(a) ${razlog}: caka, lastnik vidi razlog; po koncu »da«`, async () => {
      const stanje = { kaj: razlog as P.RazlogCakanja | null };
      const z = await zacni(stanje);
      z.otrok.stdout.write("pripravljen\n");
      await pocakaj(async () => (await z.caka()) === razlog, "razlog cakanja");
      await new Promise((r) => setTimeout(r, 60));
      assert.doesNotMatch(z.napisano(), /^da$/m);
      assert.equal(z.napisano().trim().split("\n").length, 1, "obvestilo o istem razlogu samo enkrat");
      // ponoven klik med cakanjem ni napaka in ne zazene druge namestitve
      assert.deepEqual(await P.zacniPosodobitev(z.token, z.dir, z.odv), { ok: true, razlicica: "0.3.0" });
      stanje.kaj = null;
      await pocakaj(() => /^da$/m.test(z.napisano()), "da");
      assert.equal(await z.caka(), undefined);
      z.konec();
      assert.equal(P.posodobitevTece(), false);
    });
  }

  it("neznano stanje: posodobitev se ne izvede sama; rocni zagon lastnika jo sprozi, tuj zeton ne", async () => {
    const z = await zacni({ kaj: "neznano" });
    assert.equal(await P.posodobiKljubCakanju(z.token, z.dir), false, "dokler skripta ne caka, ni cesa sproziti");
    z.otrok.stdout.write("pripravljen\n");
    await pocakaj(async () => (await z.caka()) === "neznano", "razlog cakanja");
    await new Promise((r) => setTimeout(r, 60));
    assert.doesNotMatch(z.napisano(), /^da$/m);
    await assert.rejects(P.posodobiKljubCakanju("napacen", z.dir));
    assert.doesNotMatch(z.napisano(), /^da$/m);
    assert.equal(await P.posodobiKljubCakanju(z.token, z.dir), true);
    await pocakaj(() => /^da$/m.test(z.napisano()), "da");
    assert.equal(await P.posodobiKljubCakanju(z.token, z.dir), false, "samo enkrat");
    // lastnikova odlocitev velja tudi po geslu, a samo za razlog, ki ga je videl
    z.otrok.stdout.write("overjeno\n");
    await pocakaj(() => z.zaprta() === 1, "zaprtje");
    z.konec();
  });

  for (const [ime, pokvari] of [
    ["skripta ne bere vec (EPIPE)", (o: { stdin: PassThrough }) => (o.stdin.write = ((_: unknown, cb?: (e: Error) => void) => (cb?.(new Error("EPIPE")), false)) as never)],
    ["skripta se je ze koncala", (o: object) => Object.assign(o, { exitCode: 1 })],
  ] as const) {
    it(`drugi »da« ne pride do skripte: ${ime} - Lina ostane odprta, znak za pogovor se umakne`, async () => {
      let klicev = 0;
      const z = await zacni({ kaj: null }, { tekoceDelo: async () => (klicev++, delo(null)) });
      z.otrok.stdout.write("pripravljen\n");
      await pocakaj(() => z.dovoljenj() === 1, "prvi da");
      pokvari(z.otrok);
      z.otrok.stdout.write("overjeno\n");
      await pocakaj(() => klicev === 3, "zadnja preverba");
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(z.zaprta(), 0);
      assert.equal(existsSync(path.join(z.dir, "posodobitev-odpri.json")), false);
      z.konec();
    });
  }

  it("tik pred drugim »da« je namescena ze novejsa (ali je ni mogoce prebrati): Lina se ne zapre, tudi na lastnikov ukaz", async () => {
    for (const [namescena, rocno] of [["0.4.0", false], ["0.3.0", false], ["", false], ["0.4.0", true]] as const) {
      let zdaj = "0.2.0";
      const stanje = { kaj: null as P.RazlogCakanja | null };
      const z = await zacni(stanje, { izvedi: async (program) => (program.endsWith("dpkg-query") ? zdaj : "Package: lina-lupina\nVersion: 0.3.0\n") });
      z.otrok.stdout.write("pripravljen\n");
      await pocakaj(() => z.dovoljenj() === 1, "prvi da");
      if (rocno) stanje.kaj = "naloga";
      zdaj = namescena;
      z.otrok.stdout.write("overjeno\n");
      if (rocno) {
        await pocakaj(async () => (await P.posodobiKljubCakanju(z.token, z.dir)) === true, "rocni zagon");
      }
      await pocakaj(() => z.otrok.stdin.writableEnded, "konec vhoda skripte");
      assert.deepEqual([z.dovoljenj(), z.zaprta()], [1, 0], namescena);
      z.konec();
    }
  });

  it("rocni zagon med nalogo: klic, ki se zacne po njem, vseeno zadrzi zaprtje", async () => {
    const stanje = { kaj: "naloga" as P.RazlogCakanja | null };
    const z = await zacni(stanje);
    z.otrok.stdout.write("pripravljen\n");
    await pocakaj(async () => (await z.caka()) === "naloga", "razlog cakanja");
    assert.equal(await P.posodobiKljubCakanju(z.token, z.dir), true);
    stanje.kaj = "klic";
    z.otrok.stdout.write("overjeno\n");
    await pocakaj(async () => (await z.caka()) === "klic", "klic zadrzi");
    assert.equal(z.zaprta(), 0);
    z.konec();
  });

  it("po geslu: nova naloga ali klic odlozi zaprtje; zapre se v istem koraku kot zadnja preverba", async () => {
    const stanje = { kaj: null as P.RazlogCakanja | null };
    const z = await zacni(stanje);
    z.otrok.stdout.write("pripravljen\n");
    await pocakaj(() => z.dovoljenj() === 1, "prvi da");
    assert.equal(z.zaprta(), 0, "pred geslom se Lina ne zapre");
    assert.equal(existsSync(path.join(z.dir, "posodobitev-odpri.json")), false);
    stanje.kaj = "klic";
    z.otrok.stdout.write("overjeno\n");
    await pocakaj(async () => (await z.caka()) === "klic", "razlog po geslu");
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual([z.dovoljenj(), z.zaprta()], [1, 0]);
    stanje.kaj = null;
    await pocakaj(() => z.zaprta() === 1, "zaprtje");
    assert.equal(z.dovoljenj(), 2);
    z.konec();
  });

  it("delo, ki se zacne med zapisom pred zaprtjem, zaprtje odlozi in znak za odpiranje pogovora se umakne", async () => {
    let klicev = 0;
    const z = await zacni({ kaj: null }, { tekoceDelo: async () => delo(++klicev === 3 ? "naloga" : null), korakMs: 60 });
    const znak = path.join(z.dir, "posodobitev-odpri.json");
    z.otrok.stdout.write("pripravljen\n");
    await pocakaj(() => z.dovoljenj() === 1, "prvi da");
    z.otrok.stdout.write("overjeno\n");
    await pocakaj(() => klicev === 3, "preverba po zapisu");
    await pocakaj(() => !existsSync(znak), "umik znaka");
    assert.equal(z.zaprta(), 0);
    await pocakaj(() => z.zaprta() === 1, "zaprtje");
    assert.equal(existsSync(znak), true);
    z.konec();
    await pocakaj(() => !existsSync(znak), "skripta se je koncala, Lina pa tece: znaka ni");
  });

  it("prosto: »da« takoj, brez obvestil; po koncu skripte se cakanje pocisti", async () => {
    const z = await zacni({ kaj: null });
    z.otrok.stdout.write("pripravljen\n");
    await pocakaj(() => z.napisano() !== "", "da");
    assert.equal(z.napisano(), "da\n");
    z.konec();
    const y = await zacni({ kaj: "klic" });
    y.otrok.stdout.write("pripravljen\n");
    await pocakaj(async () => (await y.caka()) === "klic", "razlog cakanja");
    y.konec();
    assert.equal(await y.caka(), undefined);
    assert.equal(P.posodobitevTece(), false);
  });

  it("po posodobitvi se enkrat odpre pogovor (odprta seja nalog ostane); brez prijave se znak ne porabi; ob navadnem zagonu nic", async () => {
    for (const [prej, potem] of [["domov", "pogovor"], ["racunalnik", "racunalnik"]] as const) {
      const z = await zacni({ kaj: null });
      await shraniSpominVmesnika({ stran: prej, filtri: { "pogovor.seja": "o-1" } }, z.token, z.dir);
      z.otrok.stdout.write("pripravljen\noverjeno\n");
      await pocakaj(() => z.zaprta() === 1, "zaprtje");
      // nova Lina, prijava je potekla: branje zavrnjeno, po prijavi se odpre pogovor
      await assert.rejects(preberiSpominVmesnika("potekel", z.dir));
      const s = razberiSpomin(JSON.parse(JSON.stringify(await preberiSpominVmesnika(z.token, z.dir))));
      assert.deepEqual([s.poPosodobitvi, s.stran, s.filtri["pogovor.seja"]], [true, potem, "o-1"]);
      const drugic = await preberiSpominVmesnika(z.token, z.dir);
      assert.deepEqual([drugic.poPosodobitvi, drugic.stran], [undefined, prej], "samo enkrat, zapomnjeni zaslon je nespremenjen");
      z.konec();
    }
  });

  it("po posodobitvi se pogovor odpre tudi z izklopljenim »Zapomni si«, nic drugega pa se ne razkrije ali zapise", async () => {
    const z = await zacni({ kaj: null });
    await shraniSpominVmesnika({ zapomni: false }, z.token, z.dir);
    z.otrok.stdout.write("pripravljen\noverjeno\n");
    await pocakaj(() => z.zaprta() === 1, "zaprtje");
    const s = razberiSpomin(await preberiSpominVmesnika(z.token, z.dir));
    assert.deepEqual(s, { ...prazenSpomin(false), stran: "pogovor", poPosodobitvi: true });
    assert.deepEqual(await preberiSpominVmesnika(z.token, z.dir), prazenSpomin(false));
    z.konec();
  });

  it("vmesnik: izbrana seja se zapise, obnovi pa samo po posodobitvi", () => {
    const tsx = readFileSync(path.resolve("src/components/lina2/pogovor.tsx"), "utf8");
    assert.match(tsx, /zapomniSi\(\{ filtri: \{ \[SPOMIN_SEJE\]: izbranaSeja \?\? "" \} \}\)/);
    assert.match(tsx, /if \(!novaNaloga && sp\.poPosodobitvi\) setIzbranaSeja\(\(prej\) => prej \?\? \(sp\.filtri\[SPOMIN_SEJE\]/);
  });

  it("zaprtje: streznik se konca sam samo pod lupino (kanal IPC), po poti SIGTERM s pospravljanjem", () => {
    const poslano: string[] = [];
    const emit = (d: string) => (poslano.push(d), true);
    assert.equal(koncajStreznik({ emit, channel: {} } as never), true);
    assert.equal(koncajStreznik({ emit } as never), false);
    assert.deepEqual(poslano, ["SIGTERM"]);
  });
});

/** Kopija skripte z laznimi ukazi; nobena prava pot (Lina, pkexec, dpkg) ne sme ostati. */
function pripraviSkripto(nacin = "", paket = "lina-lupina") {
  const d = mapa();
  const bin = path.join(d, "bin");
  const podatki = path.join(d, "podatki");
  mkdirSync(bin);
  mkdirSync(podatki);
  const sled = path.join(d, "sled.txt");
  const lazni = (ime: string, telo: string) => writeFileSync(path.join(bin, ime), `#!/bin/bash\n${telo}\n`, { mode: 0o755 });
  writeFileSync(path.join(d, "namescena"), "0.2.0");
  lazni("dpkg-deb", '[ "$3" = Package ] && echo PAKET || echo 0.3.0'.replace("PAKET", paket));
  lazni("dpkg-query", `cat "${d}/namescena"`);
  // kot pravi dpkg: --refuse-downgrade starejsi paket PRESKOCI in vrne 0
  lazni("dpkg", `novejsa() { [ "$1" != "$2" ] && [ "$(printf '%s\\n' "$1" "$2" | sort -V | tail -1)" = "$1" ]; }
if [ "$1" = --compare-versions ]; then novejsa "$2" "$4"; exit; fi
if [ "$1" = --refuse-downgrade ]; then shift; if novejsa "$(cat "${d}/namescena")" 0.3.0; then echo "dpkg preskoci" >> "${sled}"; exit 0; fi; fi
[ "$1" = -i ] || exit 2; echo "dpkg $(cat "$2")" >> "${sled}"; printf 0.3.0 > "${d}/namescena"`);
  // nacin: koda = preklic ali zavrnitev, visi = lastnika ni, umre = korenski del se konca po geslu; sicer (geslo pravilno) zazene ukaz
  lazni("pkexec", `echo pkexec >> "${sled}"; case "${nacin}" in 126|127) exit ${nacin};; visi) echo $$ > "${d}/pkexec.pid"; exec sleep 60;; umre) echo overjeno; exit 1;; zamenjan) printf "drug paket" > "${d}/safeer-os_0.3.0_amd64.deb";; esac; exec "$@"`);
  lazni("lina-lupina", `echo "lupina $*" >> "${sled}"`);
  lazni("notify-send", `echo "obvestilo \${@: -1}" >> "${sled}"`);
  lazni("pgrep", "exit 1");
  const koda = readFileSync(path.resolve("scripts/lina-posodobi.sh"), "utf8")
    .replaceAll("/opt/Lina/lina-lupina", `${bin}/lina-lupina`)
    .replace(/\/usr\/bin\/(pkexec|dpkg-deb|dpkg-query|dpkg)\b/g, `${bin}/$1`)
    .replace(/^PATH=.*$/m, `PATH=${bin}:/usr/bin:/bin`)
    .replace(/^ROK_GESLA=\d+/m, "ROK_GESLA=1")
    .replaceAll("/var/tmp/", `${d}/`);
  assert.doesNotMatch(koda.replace(/^\s*#.*$/gm, ""), /\/opt\/Lina|\/usr\/bin\/(pkexec|dpkg)/, "prava pot v preizkusu");
  // brez laznega pgrep bi skripta nasla pravo Lino in ji poslala TERM
  assert.deepEqual(koda.match(/^\s*PATH=.*$/gm), [`PATH=${bin}:/usr/bin:/bin`]);
  const skripta = path.join(d, "posodobi.sh");
  writeFileSync(skripta, koda);
  return { d, podatki, skripta, sled: () => (existsSync(sled) ? readFileSync(sled, "utf8") : "") };
}

function laznaSkripta(nacin = "") {
  const { d, podatki, skripta, sled } = pripraviSkripto(nacin);
  const deb = path.join(d, "lina-lupina_0.3.0_amd64.deb");
  writeFileSync(deb, "paket");
  const otrok: ChildProcess = spawn("/bin/bash", [skripta, deb, podatki, sha("paket")], { env: { HOME: d }, stdio: ["pipe", "pipe", "pipe"] });
  otrok.stdin!.on("error", () => undefined);
  let izpis = "";
  otrok.stdout!.on("data", (k) => (izpis += String(k)));
  otrok.stderr!.resume();
  const konec = new Promise<number | null>((r) => otrok.on("close", r));
  const vprasala = (kaj = "pripravljen") => pocakaj(() => izpis.includes(kaj) || otrok.exitCode !== null, `vprasanje skripte: ${kaj}`);
  /** Prvi »da« in (lazno) geslo. */
  const overi = async () => {
    await vprasala();
    otrok.stdin!.write("da\n");
    await vprasala("overjeno");
  };
  const ostanki = () => readdirSync(d).filter((f) => f.startsWith("lina-posodobitev."));
  return { d, otrok, konec, deb, sled, vprasala, overi, ostanki, izid: () => JSON.parse(readFileSync(path.join(podatki, "posodobitev-izid.json"), "utf8")) };
}

describe("U1 skripta: geslo, dokler Lina tece; zapre se sele po geslu in drugem »da«", { skip: samoLinux("skripta je za Linux; /bin/bash") }, () => {
  const zaprta = /^lupina|^dpkg/m;

  it("vrstni red: »da«, geslo, ponovna preverba, zaprtje, namestitev, nova Lina", async () => {
    const s = laznaSkripta();
    await s.vprasala();
    s.otrok.stdin!.write("Posodobitev caka: naloga tece.\n");
    await pocakaj(() => s.sled().includes("obvestilo Posodobitev caka: naloga tece."), "obvestilo");
    assert.doesNotMatch(s.sled(), /^pkexec/m, "pred »da« ni niti okna za geslo");
    await s.overi();
    assert.match(s.sled(), /^pkexec$/m);
    s.otrok.stdin!.write("Posodobitev caka: klic tece.\n");
    await pocakaj(() => s.sled().includes("obvestilo Posodobitev caka: klic tece."), "obvestilo po geslu");
    assert.doesNotMatch(s.sled(), zaprta, "Lina se tece");
    s.otrok.stdin!.write("da\n");
    assert.equal(await s.konec, 0);
    await pocakaj(() => /^lupina $/m.test(s.sled()), "nova Lina");
    assert.deepEqual(s.sled().split("\n").filter((v) => /^(lupina|pkexec|dpkg)/.test(v)), ["pkexec", "lupina --koncaj", "dpkg paket", "lupina "]);
    assert.equal(s.izid().koda, "namesceno");
    assert.deepEqual(s.ostanki(), [], "kopija roota je pospravljena");
  });

  for (const koda of ["126", "127"]) {
    it(`preklic ali napacno geslo (${koda}): Lina ostane odprta, izid preklicano`, async () => {
      const s = laznaSkripta(koda);
      await s.vprasala();
      s.otrok.stdin!.write("da\n");
      assert.equal(await s.konec, 1);
      assert.doesNotMatch(s.sled(), zaprta);
      assert.deepEqual([s.izid().ok, s.izid().koda], [false, "preklicano"]);
    });
  }

  it("lastnika ni (geslo ni vpisano do roka): Lina ostane odprta, izid odlozeno, okno se zapre", async () => {
    const s = laznaSkripta("visi");
    await s.vprasala();
    s.otrok.stdin!.write("da\n");
    assert.equal(await s.konec, 1);
    assert.doesNotMatch(s.sled(), zaprta);
    assert.deepEqual([s.izid().ok, s.izid().koda], [false, "odlozeno"]);
    const pid = Number(readFileSync(path.join(s.d, "pkexec.pid"), "utf8"));
    await pocakaj(() => casZagonaProcesa(pid) === null, "konec pkexec");
  });

  it("streznik po geslu ne odgovori (konec Line): odlozeno, root ne namesti nicesar", async () => {
    const s = laznaSkripta();
    await s.overi();
    s.otrok.stdin!.end();
    assert.equal(await s.konec, 1);
    await pocakaj(() => s.ostanki().length === 0, "korenski del je koncal");
    assert.doesNotMatch(s.sled(), zaprta);
    assert.equal(s.izid().koda, "odlozeno");
  });

  it("lastnik med cakanjem sam namesti novejso: pred geslom in po njem se Lina ne zapre, izid ni_novejsa", async () => {
    const s = laznaSkripta();
    await s.vprasala();
    writeFileSync(path.join(s.d, "namescena"), "0.4.0");
    s.otrok.stdin!.write("da\n");
    assert.equal(await s.konec, 1);
    assert.doesNotMatch(s.sled(), /^(lupina|dpkg|pkexec)/m, "niti okna za geslo");
    assert.equal(s.izid().koda, "ni_novejsa");
    const y = laznaSkripta();
    await y.overi();
    writeFileSync(path.join(y.d, "namescena"), "0.4.0");
    y.otrok.stdin!.end(); // streznik je pred drugim »da« videl novejso razlicico
    assert.equal(await y.konec, 1);
    assert.doesNotMatch(y.sled(), zaprta);
    assert.equal(y.izid().koda, "ni_novejsa");
  });

  it("novejsa, namescena v zadnjem trenutku (po drugem »da«): root je ne zamenja s starejso, izid ni uspeh, Lina se znova odpre", async () => {
    const s = laznaSkripta();
    await s.overi();
    writeFileSync(path.join(s.d, "namescena"), "0.4.0");
    s.otrok.stdin!.write("da\n");
    assert.equal(await s.konec, 1);
    await pocakaj(() => /^lupina $/m.test(s.sled()), "Lina znova odprta");
    assert.equal(readFileSync(path.join(s.d, "namescena"), "utf8"), "0.4.0", "brez vrnitve na starejso");
    assert.match(s.sled(), /^dpkg preskoci$/m);
    assert.deepEqual([s.izid().ok, s.izid().koda], [false, "ni_novejsa"]);
    assert.doesNotMatch(s.sled(), /namescena in zagnana/);
  });

  it("pred oknom za geslo Lina pove, kaj bo okno pokazalo (/bin/bash) in kaj lastnik potrdi", async () => {
    const s = laznaSkripta("126");
    await s.vprasala();
    s.otrok.stdin!.write("da\n");
    await s.konec;
    assert.match(s.sled(), /^obvestilo [^\n]*\/bin\/bash[^\n]*Lina 0\.3\.0[^\n]*\npkexec$/m);
  });

  it("opisnika korenskega dela zapre oblika, ki deluje tudi v bash 5.1 (brez {POLJE[i]}<&-)", () => {
    assert.doesNotMatch(readFileSync(path.resolve("scripts/lina-posodobi.sh"), "utf8"), /(?<!\$)\{\w+\[\d\]\}[<>]/);
  });

  it("korenski del umre po geslu: Lina se vseeno znova odpre, izid napaka", async () => {
    const s = laznaSkripta("umre");
    await s.overi();
    s.otrok.stdin!.write("da\n");
    assert.equal(await s.konec, 1);
    await pocakaj(() => /^lupina $/m.test(s.sled()), "Lina znova odprta");
    assert.doesNotMatch(s.sled(), /^dpkg/m);
    assert.equal(s.izid().koda, "napaka");
  });

  it("streznik in skripta skupaj (pravi zagon procesa, lazni ukazi): med nalogo nic, po koncu naloge namestitev", async () => {
    const p = pripraviSkripto();
    const stanje = { kaj: "naloga" as P.RazlogCakanja | null };
    const z = await zacni(stanje, { skripta: p.skripta, zazeni: undefined });
    await pocakaj(() => p.sled().includes("naloga tece"), "obvestilo o cakanju");
    assert.doesNotMatch(p.sled(), /^lupina|^pkexec/m);
    assert.equal(await z.caka(), "naloga");
    stanje.kaj = null;
    await pocakaj(() => /^lupina $/m.test(p.sled()) && !P.posodobitevTece(), "namestitev in nova Lina");
    assert.equal(z.zaprta(), 1);
    assert.match(p.sled(), /^pkexec\n[^]*^lupina --koncaj\n[^]*^dpkg paket$/m);
  });

  it("streznik ne odgovori (konec Line, stanja ni mogoce prebrati): odlozeno, nic ni zaprto ali namesceno", async () => {
    const s = laznaSkripta();
    await s.vprasala();
    s.otrok.stdin!.end();
    assert.equal(await s.konec, 1);
    assert.doesNotMatch(s.sled(), /^lupina|^pkexec/m);
    assert.match(s.sled(), /odlozena/);
    assert.deepEqual([s.izid().ok, s.izid().koda], [false, "odlozeno"]);
  });

  it("paket, zamenjan pred geslom, root zavrne, Lina ostane odprta; zamenjan po geslu se ne uporabi (namesti se preverjena kopija)", async () => {
    const s = laznaSkripta();
    await s.vprasala();
    writeFileSync(s.deb, "drug paket");
    s.otrok.stdin!.write("da\n");
    assert.equal(await s.konec, 1);
    assert.doesNotMatch(s.sled(), zaprta);
    assert.equal(s.izid().koda, "vsota");
    const y = laznaSkripta();
    await y.overi();
    writeFileSync(y.deb, "drug paket");
    y.otrok.stdin!.write("da\n");
    assert.equal(await y.konec, 0);
    assert.match(y.sled(), /^dpkg paket$/m);
  });

  // pregled 26. 12. 2026: Safeer OS je pkexec namestil naravnost iz uporabnikove mape; paket, zamenjan ob odprtem oknu za geslo, je tekel kot root
  for (const [nacin, koda, sled] of [["", "namesceno", /^dpkg paket$/m], ["zamenjan", "vsota", null], ["126", "preklicano", null]] as const) {
    it(`Safeer OS (${nacin || "nespremenjen paket"}): root namesti samo svojo preverjeno kopijo -> ${koda}`, async () => {
      const { d, podatki, skripta, sled: beri } = pripraviSkripto(nacin, "safeer-os");
      const deb = path.join(d, "safeer-os_0.3.0_amd64.deb");
      writeFileSync(deb, "paket");
      const otrok = spawn("/bin/bash", [skripta, deb, podatki, sha("paket"), "safeer-os"], { env: { HOME: d }, stdio: "ignore" });
      const konec = await new Promise<number | null>((r) => otrok.on("close", r));
      if (sled) assert.match(beri(), sled);
      else assert.doesNotMatch(beri(), /^dpkg/m, "nic ni namesceno");
      assert.doesNotMatch(beri(), /^lupina/m, "Lina ostane odprta");
      assert.equal(konec, sled ? 0 : 1);
      assert.equal(JSON.parse(readFileSync(path.join(podatki, "posodobitev-izid-safeer-os.json"), "utf8")).koda, koda);
      assert.deepEqual(readdirSync(d).filter((f) => f.startsWith("lina-posodobitev.")), [], "kopija roota je pospravljena");
    });
  }
});
