/**
 * Lina -> proces dodatka -> povratni klic (laznega) modela -> odgovor, in vse, kar gre lahko narobe. Program je lazen dodatek (lastna
 * koda, samo protokol iz README dodatka), zato ti preizkusi tecejo tudi tam, kjer pravega dodatka ni.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { asistentPogovor, BESEDILO_USTAVLJENO, ustaviPogovor } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { shraniLastniStreznik } from "./keys.server.ts";
import { izberiSvetovalce } from "./svetovalec.server.ts";
import { dodatekLH, vzrokBrezDodatkaLH, type MoznostiDodatka } from "./ucenje-lh-dodatek.server.ts";
import {
  izbrisiEnotoLH,
  izbrisiVseLH,
  nastaviNalagalnikZaPreizkus,
  nastaviUcenjeLH,
  stanjeUcenjaLH,
  ucenjeLHOdsek,
  ucenjeLHSporocilo,
  ucenjeLHZaNalogo,
  ucenjeLHZaOrkestrator,
  ucenjeLHZapisiIzkusnjo,
} from "./ucenje-lh-vrata.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-lh-dodatek-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const mapa = () => mkdtempSync(path.join(KOREN, "d-"));
/** Mapa podatkov z vklopljenim ucenjem in eno enoto (sicer Lina dodatka za navadno sporocilo ne pozene). */
const STANJE = (o: object = {}) => JSON.stringify({ vklopljen: true, enote: [{}], seja: null, izkusnje: [], ...o });
const mapaZEnoto = (o: object = {}) => {
  const d = mapa();
  writeFileSync(path.join(d, "ucenje-lh.json"), STANJE(o));
  return d;
};
process.env.LINA_DATA = mapa(); // meje porabe in dnevnik filtra (callProvider) nikoli v prave podatke
const praviFetch = globalThis.fetch;
const praviWarn = console.warn;
afterEach(() => {
  nastaviNalagalnikZaPreizkus(null);
  globalThis.fetch = praviFetch;
  console.warn = praviWarn;
});

/** Lazen dodatek: `telo` dobi zahtevo `z`, `poslji(sporocilo)` in `beri()` (naslednje sporocilo Line). */
function program(telo: string): string {
  const d = mapa();
  chmodSync(d, 0o755);
  writeFileSync(path.join(d, "dodatek.mjs"), `
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import fs from "node:fs";
const it = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const beri = async () => JSON.parse((await it.next()).value);
const poslji = (o) => process.stdout.write(JSON.stringify({ v: 1, ...o }) + "\\n");
const z = await beri();
const p = z.podatki;
${telo}
process.stdin.destroy();
`);
  chmodSync(path.join(d, "dodatek.mjs"), 0o644);
  return d;
}

const uporabi = (d: string, m: Partial<MoznostiDodatka> = {}) => {
  const o: MoznostiDodatka = { mapa: d, lastnik: process.getuid!(), odMape: d, ...m };
  nastaviNalagalnikZaPreizkus(async () => ({ ucenjeLH: dodatekLH(o), vzrok: vzrokBrezDodatkaLH(o) }));
};

const BRAIN = { provider: "openai", model: "m", key: "sk-izmisljen-kljuc-za-preizkus-1234567890" } as const;
let klici: Array<{ system: string; user: string }> = [];
function lazniModel(odgovor: string | (() => Promise<Response>)): void {
  klici = [];
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    const t = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    klici.push({ system: JSON.stringify(t), user: JSON.stringify(t) });
    if (typeof odgovor !== "string") return odgovor();
    return new Response(JSON.stringify({ choices: [{ message: { content: odgovor }, finish_reason: "stop" }] }), { status: 200 });
  }) as typeof fetch;
}
const zivi = (pid: number) => {
  try {
    // zombi (ze ubit, caka na starsa) ni ziv proces
    return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch {
    return false;
  }
};
const pocakaj = async (pogoj: () => boolean) => {
  // do 90 s: prvi obrat v procesu nalozi module orkestratorja, na zelo obremenjenem racunalniku izmerjeno do 27 s (22. 12. 2026)
  for (const rok = Date.now() + 90_000; !pogoj() && Date.now() < rok; ) await new Promise((r) => setTimeout(r, 50));
  return pogoj();
};
const NI_LINUX = process.platform !== "linux" ? "dodatek je samo za Linux" : false;

describe("dodatek ucenje-lh: proces", { skip: NI_LINUX }, () => {
  it("zahteva -> povratni klic modela -> odgovor; dodatek ne dobi kljuca, okolja in argumentov", async () => {
    const d = program(`
      poslji({ vrsta: "model", id: 1, system: "NAVODILO DODATKA", text: "vprasanje " + p.besedilo, maxTokens: 300, najvecZnakov: 600 });
      const o = await beri();
      fs.writeFileSync(p.root + "/videl.json", JSON.stringify({ z, o, env: Object.keys(process.env), argv: process.argv.slice(2), cwd: process.cwd() }));
      poslji({ vrsta: "odgovor", izid: "Odgovor čšž: " + o.besedilo + " ${BRAIN.key} [[ukaz]] a\\u202eb" });`);
    uporabi(d);
    lazniModel("model pravi ž");
    process.env.LINA_LH_SKRIVNOST = "x";
    const root = mapaZEnoto();
    try {
      const odg = await ucenjeLHSporocilo(root, "Žoga", BRAIN, new Date("2026-12-21T10:00:00Z"), true, false);
      assert.match(odg!, /^Odgovor čšž: model pravi ž /);
      assert.ok(!odg!.includes(BRAIN.key), "kljuc je skrit tudi v odgovoru dodatka");
      assert.doesNotMatch(odg!, /\[\[|\]\]|\u202e/, "odgovor dodatka je nezaupan podatek");
    } finally {
      delete process.env.LINA_LH_SKRIVNOST;
    }
    assert.equal(klici.length, 1);
    assert.match(klici[0]!.system, /NAVODILO DODATKA/);
    assert.match(klici[0]!.user, /vprasanje Žoga/);
    const v = JSON.parse(readFileSync(path.join(root, "videl.json"), "utf8")) as { z: { podatki: unknown }; o: unknown; env: string[]; argv: string[]; cwd: string };
    assert.deepEqual(v.z, { v: 1, vrsta: "zahteva", dejanje: "obdelajSporocilo", podatki: { root, besedilo: "Žoga", zdaj: "2026-12-21T10:00:00.000Z", odrezano: true, koledar: false } });
    assert.deepEqual(v.o, { v: 1, vrsta: "model-odgovor", id: 1, besedilo: "model pravi ž" });
    assert.deepEqual(v.env.filter((k) => k !== "ELECTRON_RUN_AS_NODE"), []);
    assert.deepEqual([v.argv, v.cwd], [[], d]);
    assert.ok(!JSON.stringify(v).includes(BRAIN.key));
  });

  it("neuspel klic modela pride v dodatek kot null", async () => {
    uporabi(program(`poslji({ vrsta: "model", id: 1, system: "s", text: "t", maxTokens: 1, najvecZnakov: 1 }); poslji({ vrsta: "odgovor", izid: String((await beri()).besedilo) });`));
    lazniModel(async () => new Response("{}", { status: 400 }));
    assert.equal(await ucenjeLHSporocilo(mapaZEnoto(), "x", BRAIN), "null");
  });

  it("potek roka: proces in njegovi otroci so ustavljeni, Lina nadaljuje brez dodatka", async () => {
    const d = program(`
      const o = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "inherit" });
      fs.writeFileSync(p.root + "/pid.json", JSON.stringify([process.pid, o.pid]));
      setInterval(() => {}, 1000); await new Promise(() => {});`);
    uporabi(d, { rokMs: 5000 }); // zagon procesa Node na obremenjenem racunalniku traja tudi vec kot 1,5 s
    const root = mapaZEnoto();
    const t = Date.now();
    assert.equal(await ucenjeLHOdsek(root, "x"), "");
    assert.ok(Date.now() - t < 20_000);
    const pidi = JSON.parse(readFileSync(path.join(root, "pid.json"), "utf8")) as number[];
    assert.equal(pidi.length, 2);
    assert.ok(await pocakaj(() => !pidi.some(zivi)), `zivi: ${pidi.filter(zivi)}`);
  });

  it("odgovor dodatka z zivim otrokom: otrok ne ostane", async () => {
    uporabi(program(`
      const o = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "inherit" });
      fs.writeFileSync(p.root + "/pid.json", JSON.stringify([o.pid]));
      poslji({ vrsta: "odgovor", izid: "v redu" });`));
    const root = mapaZEnoto();
    assert.equal(await ucenjeLHOdsek(root, "x"), "v redu");
    const [pid] = JSON.parse(readFileSync(path.join(root, "pid.json"), "utf8")) as [number];
    assert.ok(await pocakaj(() => !zivi(pid)));
  });

  it("sesutje, krsitve protokola, oblike in mej: obicajen pogovor, streznik zivi", async () => {
    const opozorila: string[] = [];
    console.warn = (...a: unknown[]) => void opozorila.push(a.join(" "));
    lazniModel("x");
    const M = (o: object) => `poslji(${JSON.stringify({ vrsta: "model", id: 1, system: "s", text: "t", maxTokens: 10, najvecZnakov: 10, ...o })});`;
    const primeri: Array<[string, string, RegExp]> = [
      ["sesutje", `process.kill(process.pid, "SIGKILL"); await new Promise(() => {});`, /konec/],
      ["skladnja", `}{`, /konec/],
      ["konec brez odgovora", ``, /konec/],
      ["ni JSON", `process.stdout.write("zdravo\\n"); await beri();`, /oblika/],
      ["druga razlicica", `process.stdout.write('{"v":2,"vrsta":"odgovor","izid":"x"}\\n'); await beri();`, /razlicica/],
      ["neznana vrsta", `poslji({ vrsta: "ukaz" }); await beri();`, /oblika/],
      ["napaka dodatka", `poslji({ vrsta: "napaka", koda: "notranja" });`, /napaka-notranja/],
      ["napacna oblika izida", `poslji({ vrsta: "odgovor", izid: { a: 1 } });`, /izid/],
      ["predolg odgovor", `poslji({ vrsta: "odgovor", izid: "x".repeat(20000) });`, /izid/],
      ["predolga vrstica", `process.stdout.write("x".repeat(3e6)); await beri();`, /prevec-izhoda/],
      ["prevec vrstic", `for (let i = 0; i < 10; i++) { ${M({})} await beri(); }`, /model/],
      ["predolgo navodilo modelu", M({ system: "s".repeat(9000) }) + " await beri();", /model/],
      ["prevec zetonov", M({ maxTokens: 1e6 }) + " await beri();", /model/],
    ];
    for (const [ime, telo, razlog] of primeri) {
      opozorila.length = 0;
      uporabi(program(telo), { rokMs: 20_000 });
      assert.equal(await ucenjeLHSporocilo(mapaZEnoto(), "x", BRAIN), null, ime);
      assert.match(opozorila.join("\n"), razlog, ime);
    }
    assert.ok(klici.length <= 3, `najvec 3 klici modela na zahtevo, bilo ${klici.length}`);
    // zahteva brez modela ga ne sme dobiti
    uporabi(program(M({}) + " await beri();"));
    klici = [];
    assert.equal(await ucenjeLHOdsek(mapaZEnoto(), "x"), "");
    assert.equal(klici.length, 0);
  });

  it("stanje: preverjena oblika; napacna je napaka, ne podatek", async () => {
    const root = mapa();
    const token = await setupOwner("geslo-test-1234", root);
    const enota = { id: "e1", naslov: "A", korakov: 2, znanih: 1, ustvarjeno: "2026", koraki: ["x", "y"] };
    const odgovori = (izid: unknown) => uporabi(program(`poslji({ vrsta: "odgovor", izid: ${JSON.stringify(izid)} });`));
    odgovori({ vklopljen: true, enote: [{ ...enota, dodatno: 1 }], izkusenj: 2, odvec: 1, ostankov: 3 });
    assert.deepEqual(await stanjeUcenjaLH(token, root), { naVoljo: true, vklopljen: true, enote: [enota], izkusenj: 2, ostankov: 3 });
    // starejsi dodatek brez polj ostankov in neberljivo: ni napaka in ni premora
    odgovori({ vklopljen: true, enote: [], izkusenj: 0 });
    assert.deepEqual(await stanjeUcenjaLH(token, root), { naVoljo: true, vklopljen: true, enote: [], izkusenj: 0 });
    odgovori({ vklopljen: false, enote: [], izkusenj: 0, ostankov: 1, neberljivo: true });
    assert.equal((await stanjeUcenjaLH(token, root)).neberljivo, true);
    for (const slabo of [null, { vklopljen: true, enote: [], izkusenj: 0, neberljivo: 1 }, { vklopljen: true, enote: [], izkusenj: 0, ostankov: -1 }, { vklopljen: 1, enote: [], izkusenj: 0, ostankov: 0 }, { vklopljen: true, enote: [{ ...enota, id: "../x" }], izkusenj: 0, ostankov: 0 },
      { vklopljen: true, enote: Array(51).fill(enota), izkusenj: 0, ostankov: 0 }, { vklopljen: true, enote: [{ ...enota, koraki: [1, 2] }], izkusenj: 0, ostankov: 0 }]) {
      odgovori(slabo);
      await assert.rejects(stanjeUcenjaLH(token, root), JSON.stringify(slabo));
    }
  });

  it("zahteve, ki pisejo v isto mapo, tecejo ena za drugo (nobena izkusnja se ne izgubi)", async () => {
    uporabi(program(`
      const f = p.root + "/s.json";
      const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : [];
      await new Promise((r) => setTimeout(r, 100));
      fs.writeFileSync(f, JSON.stringify([...s, p.naslov]));
      poslji({ vrsta: "odgovor", izid: true });`));
    const root = mapa();
    const izidi = await Promise.all([1, 2, 3, 4].map((i) => ucenjeLHZapisiIzkusnjo(root, { tip: "t", naslov: String(i), besedilo: "b" })));
    assert.deepEqual(izidi, [true, true, true, true]);
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, "s.json"), "utf8")), ["1", "2", "3", "4"]);
  });

  it("orkestrator: dodatek, ki se ne odzove na predstavitev, velja kot odsoten (samoucenje)", async () => {
    uporabi(program(`poslji({ vrsta: "odgovor", izid: z.dejanje === "predstavi" ? { dodatek: "lina-ucenje-lh", razlicica: "1.0.0" } : [] });`));
    assert.equal(await ucenjeLHZaOrkestrator(), true);
    assert.deepEqual(await ucenjeLHZaNalogo(mapa(), "t", "c"), []);
    uporabi(program(`process.exit(1);`));
    assert.equal(await ucenjeLHZaOrkestrator(), false);
  });
});

describe("dodatek ucenje-lh: samo zaupana mapa", { skip: NI_LINUX }, () => {
  const TELO = `poslji({ vrsta: "odgovor", izid: "pognan" });`;
  const jaz = process.platform === "linux" ? process.getuid!() : 0;
  const pognan = async () => (await ucenjeLHOdsek(mapaZEnoto(), "x")) === "pognan";

  it("dodatka ni: naVoljo false, pogovor in orkestrator delujeta kot brez modula", async () => {
    uporabi(path.join(KOREN, "ni-ga"));
    const root = mapa();
    const token = await setupOwner("geslo-test-1234", root);
    assert.deepEqual(await stanjeUcenjaLH(token, root), { naVoljo: false, vklopljen: false, enote: [], izkusenj: 0 });
    assert.equal(await ucenjeLHSporocilo(root, "x", BRAIN), null);
    assert.equal(await ucenjeLHZaNalogo(root, "t", "c"), null);
    assert.equal(await ucenjeLHZaOrkestrator(), false);
  });

  it("dodatka ni, ucni podatki pa so (nadgradnja 0.2.63): stanje pove stevilo in datoteko; lastnik izbrise samo to datoteko, tudi v Windows", async () => {
    for (const platforma of ["linux", "win32"] as const) {
      uporabi(path.join(KOREN, "ni-ga"), { platforma });
      const root = mapa();
      const token = await setupOwner("geslo-test-1234", root);
      const pot = path.join(root, "ucenje-lh.json");
      writeFileSync(pot, STANJE({ enote: [{ naslov: "SKRITA-VSEBINA" }, {}], izkusnje: [{}] }));
      writeFileSync(`${pot}.kopija-1-a`, "{");
      writeFileSync(path.join(root, "pravila.json"), "{}");
      const s = await stanjeUcenjaLH(token, root);
      assert.deepEqual([s.naVoljo, s.enote, s.shranjeno], [false, [], { enot: 2, pot }]);
      assert.doesNotMatch(JSON.stringify(s), /SKRITA-VSEBINA/);
      await assert.rejects(izbrisiVseLH(null, root));
      await assert.rejects(izbrisiEnotoLH("e", token, root), /ni na voljo/, "posamezna enota: napaka, ne prazno stanje");
      assert.equal(existsSync(pot), true, "brez lastnika in brez dodatka se nic ne izbrise");
      const po = await izbrisiVseLH(token, root);
      assert.deepEqual([po.shranjeno, po.ostankov], [undefined, 1], "kopija ostane in je presteta: kartica ne pokaze popolnega izbrisa");
      assert.deepEqual([existsSync(pot), existsSync(`${pot}.kopija-1-a`), existsSync(path.join(root, "pravila.json"))], [false, true, true]);
      const osvezeno = await stanjeUcenjaLH(token, root);
      assert.deepEqual([osvezeno.shranjeno, osvezeno.ostankov, osvezeno.mapa], [undefined, 1, root], "kopija je vidna tudi po osvezitvi, brez glavne datoteke");
      rmSync(`${pot}.kopija-1-a`);
      assert.equal((await izbrisiVseLH(token, root)).ostankov, 0);
    }
    // povezava ni ucna datoteka: ne steje in se ne izbrise (niti njen cilj)
    const root = mapa();
    const token = await setupOwner("geslo-test-1234", root);
    const cilj = path.join(mapa(), "drugje.json");
    writeFileSync(cilj, STANJE());
    symlinkSync(cilj, path.join(root, "ucenje-lh.json"));
    assert.equal((await stanjeUcenjaLH(token, root)).shranjeno, undefined);
    await izbrisiVseLH(token, root);
    assert.deepEqual([existsSync(cilj), existsSync(path.join(root, "ucenje-lh.json"))], [true, true]);
  });

  it("tuj lastnik, pisanje skupine ali drugih, simbolna povezava, podmapa: se ne pozene", async () => {
    console.warn = () => undefined;
    uporabi(program(TELO));
    assert.equal(await pognan(), true, "izhodisce");
    if (jaz !== 0) {
      uporabi(program(TELO), { lastnik: 0 });
      assert.equal(await pognan(), false, "lastnik ni root");
    }
    for (const [pot, nacin] of [["", 0o775], ["", 0o757], ["dodatek.mjs", 0o664], ["dodatek.mjs", 0o646]] as const) {
      const d = program(TELO);
      chmodSync(path.join(d, pot), nacin);
      uporabi(d);
      assert.equal(await pognan(), false, `${pot} ${nacin.toString(8)}`);
    }
    const d1 = program(TELO);
    writeFileSync(path.join(d1, "drugo.mjs"), "");
    chmodSync(path.join(d1, "drugo.mjs"), 0o666);
    uporabi(d1);
    assert.equal(await pognan(), false, "tudi uvozena datoteka mora biti varna");
    const d2 = program(TELO);
    symlinkSync("/etc/hostname", path.join(d2, "p.mjs"));
    uporabi(d2);
    assert.equal(await pognan(), false, "povezava v mapi");
    const povezana = path.join(mapa(), "l");
    symlinkSync(program(TELO), povezana);
    uporabi(povezana, { odMape: povezana });
    assert.equal(await pognan(), false, "mapa je povezava");
    const nad = mapa();
    chmodSync(nad, 0o777);
    const v = path.join(nad, "lh");
    mkdirSync(v, { mode: 0o755 });
    writeFileSync(path.join(v, "dodatek.mjs"), readFileSync(path.join(program(TELO), "dodatek.mjs")));
    chmodSync(path.join(v, "dodatek.mjs"), 0o644);
    uporabi(v, { odMape: nad });
    assert.equal(await pognan(), false, "nadrejena mapa, v katero lahko pisejo drugi");
  });

  it("Windows: dodatka ni na voljo; privzeta pot je sistemska in je okolje ne spremeni", async () => {
    uporabi(program(TELO), { platforma: "win32" });
    assert.equal(await pognan(), false);
    const koda = readFileSync(path.join(import.meta.dirname, "ucenje-lh-dodatek.server.ts"), "utf8");
    assert.match(koda, /MAPA_DODATKA = "\/usr\/lib\/lina-ucenje-lh"/);
    assert.doesNotMatch(koda, /process\.env/);
    assert.equal(existsSync("/usr/lib/lina-ucenje-lh"), dodatekLH() !== null);
  });
});

describe("dodatek ucenje-lh: pogovor ga pozene samo, kadar ima kaj storiti (M1)", { skip: NI_LINUX }, () => {
  /** Lazen dodatek belezi vsak zagon in vrne neobdelano sporocilo z odsekom. */
  const BELEZI = `fs.appendFileSync(p.root + "/zagoni", z.dejanje + "\\n");`;
  const TIHI = `${BELEZI} poslji({ vrsta: "odgovor", izid: z.dejanje === "pogovor" ? { odgovor: null, odsek: " ODSEK-ENOTE " } : z.dejanje === "odsekPogovora" ? " ODSEK-ENOTE " : z.dejanje === "obdelajSporocilo" ? null : { vklopljen: true, enote: [], izkusenj: 0, ostankov: 0 } });`;
  const zagoni = (root: string) => (existsSync(path.join(root, "zagoni")) ? readFileSync(path.join(root, "zagoni"), "utf8").trim().split("\n") : []);
  const staro = process.env.LINA_DATA;
  afterEach(() => {
    process.env.LINA_DATA = staro;
  });
  async function lastnik(stanje?: string) {
    const root = mapa();
    process.env.LINA_DATA = root;
    const token = await setupOwner("geslo-test-1234", root);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: true }, token, root);
    if (stanje !== undefined) writeFileSync(path.join(root, "ucenje-lh.json"), stanje);
    lazniModel("V redu.");
    const reci = async (b: string) => {
      klici = [];
      const r = await asistentPogovor(b, token, root);
      assert.equal(r.ok, true, r.sporocilo);
      return r.zgodovina.at(-1)!.besedilo;
    };
    return { root, token, reci };
  }
  const NAVADNO = "Kakšno je glavno mesto Francije?";
  const KORAKI = "Nauči se postopka X:\n1. Prvi korak.\n2. Drugi korak.";

  it("izklopljeno, brez enot, pokvarjena ali tuja datoteka: navadno sporocilo ne zazene nicesar", async () => {
    for (const [ime, stanje] of [["ni datoteke", undefined], ["izklopljeno", STANJE({ vklopljen: false })], ["brez enot", STANJE({ enote: [] })], ["pokvarjena", "{"]] as const) {
      uporabi(program(TIHI));
      const { root, reci } = await lastnik(stanje);
      assert.equal(await reci(NAVADNO), "V redu.");
      await reci("Dve vrstici,\nnič korakov.");
      assert.deepEqual(zagoni(root), [], ime);
    }
    uporabi(program(TIHI));
    const { root, reci } = await lastnik(STANJE({ vklopljen: false }));
    await reci(KORAKI);
    assert.deepEqual(zagoni(root), [], "izklopljeno: tudi navodilo s koraki ne");
    // pot brez obdelave sporocila (vodi samo svetovalec, ponovitev s sibkejsim) vprasa samo za odsek
    assert.equal(await ucenjeLHOdsek(root, "x"), "");
    assert.deepEqual(zagoni(root), [], "izklopljeno: tudi odsek ne");
    writeFileSync(path.join(root, "ucenje-lh.json"), "[1,2]");
    await reci(KORAKI);
    assert.deepEqual(zagoni(root), [], "ni objekt: izklopljeno kot v dodatku");
  });

  it("z enoto: natanko en zagon na sporocilo, odsek pride v navodilo; navodilo s koraki pride tudi brez datoteke", async () => {
    uporabi(program(TIHI));
    const a = await lastnik(STANJE());
    await a.reci(NAVADNO);
    assert.deepEqual(zagoni(a.root), ["pogovor"]);
    assert.ok(klici.some((k) => k.system.includes("ODSEK-ENOTE")), "odsek iz istega klica je v navodilu modela");
    const b = await lastnik();
    await b.reci(KORAKI);
    assert.deepEqual(zagoni(b.root), ["pogovor"]);
  });

  it("brez modela vodi svetovalec: sporocilo pride do dodatka z enim zagonom, model zanj je svetovalec; brez odgovora svetovalca enako kot brez modela", async () => {
    const bin = mapa();
    const pot = process.env.PATH;
    globalThis.fetch = (async () => assert.fail("brez modela ni omrezja")) as unknown as typeof fetch;
    const d = program(`${BELEZI}
      if (/^\\s*1\\./m.test(p.besedilo) || /preveri me|ponoviva/i.test(p.besedilo)) {
        poslji({ vrsta: "model", id: 1, system: "NAVODILO DODATKA", text: p.besedilo, maxTokens: 300, najvecZnakov: 9 });
        poslji({ vrsta: "odgovor", izid: { odgovor: "Dodatek: " + (await beri()).besedilo, odsek: "" } });
      } else poslji({ vrsta: "odgovor", izid: { odgovor: null, odsek: " ODSEK-ENOTE " } });`);
    process.env.PATH = bin;
    try {
      for (const [skripta, prejme] of [["cat > '" + bin + "/vhod'; echo 'svetovalec pravi'", "svetovale"], ["exit 1", "null"]] as const) {
        writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nPATH=/usr/bin:/bin\n${skripta}\n`, { mode: 0o755 });
        const root = mapa();
        process.env.LINA_DATA = root;
        const token = await setupOwner("geslo-test-1234", root);
        writeFileSync(path.join(root, "svetovalec-narocnina"), "");
        await izberiSvetovalce(["claude"], root);
        writeFileSync(path.join(root, "ucenje-lh.json"), STANJE());
        uporabi(d);
        for (const b of [KORAKI, "Preveri me iz postopka X.", "Ponoviva postopek X."]) {
          const r = await asistentPogovor(b, token, root);
          assert.equal(r.zgodovina.at(-1)?.besedilo, `Dodatek: ${prejme}`, `${b} ${r.sporocilo}`);
        }
        assert.deepEqual(zagoni(root), ["pogovor", "pogovor", "pogovor"]);
        if (prejme === "null") continue;
        assert.match(readFileSync(path.join(bin, "vhod"), "utf8"), /NAVODILO DODATKA[\s\S]*Ponoviva postopek X/);
        const r = await asistentPogovor(NAVADNO, token, root);
        assert.equal(r.zgodovina.at(-1)?.besedilo, "svetovalec pravi");
        assert.equal(zagoni(root).length, 4, "navadno sporocilo: en zagon, odsek iz njega");
        assert.match(readFileSync(path.join(bin, "vhod"), "utf8"), /ODSEK-ENOTE/);
      }
    } finally {
      process.env.PATH = pot;
    }
  });

  it("stanje sledi datoteki: po spremembi naslednje sporocilo ze velja (brez cakanja na predpomnilnik)", async () => {
    uporabi(program(TIHI));
    const { root, reci } = await lastnik(STANJE({ vklopljen: false }));
    await reci(NAVADNO);
    assert.equal(zagoni(root).length, 0);
    writeFileSync(path.join(root, "ucenje-lh.json"), STANJE());
    await reci(NAVADNO);
    assert.equal(zagoni(root).length, 1);
    writeFileSync(path.join(root, "ucenje-lh.json"), STANJE({ enote: [] }));
    await reci(NAVADNO);
    assert.equal(zagoni(root).length, 1);
  });

  it("po okvari ali roku pogovor in orkestrator dodatka nekaj casa ne kliceta; Nastavitve ga smejo, uspeh premor konca", async () => {
    console.warn = () => undefined;
    for (const [telo, rokMs] of [[`process.exit(1);`, 10_000], [`setInterval(() => {}, 1000); await new Promise(() => {});`, 3000]] as const) {
      const d = program(`${BELEZI} if (z.dejanje !== "stanje") { ${telo} } poslji({ vrsta: "odgovor", izid: { vklopljen: true, enote: [], izkusenj: 0, ostankov: 0 } });`);
      uporabi(d, { rokMs });
      const { root, token, reci } = await lastnik(STANJE());
      await reci(NAVADNO);
      await reci(NAVADNO);
      await ucenjeLHZaNalogo(root, "t", "c");
      assert.equal(await ucenjeLHZaOrkestrator(), false);
      assert.deepEqual(zagoni(root), ["pogovor"], "samo prvi, neuspeli zagon");
      assert.equal((await stanjeUcenjaLH(token, root)).naVoljo, true);
      await reci(NAVADNO);
      assert.deepEqual(zagoni(root), ["pogovor", "stanje", "pogovor"], "uspeh v Nastavitvah konca premor");
    }
    uporabi(program(`${BELEZI} process.exit(1);`), { premorMs: 0 });
    const { root, reci } = await lastnik(STANJE());
    await reci(NAVADNO);
    await reci(NAVADNO);
    assert.equal(zagoni(root).length, 2, "po poteku premora spet poskusi");
  });
});

describe("dodatek ucenje-lh: ni na voljo (M2, L2)", { skip: NI_LINUX }, () => {
  const OPOZORILO = /Učne enote postopkov zdaj niso na voljo/;
  const vNavodilu = () => klici.some((k) => OPOZORILO.test(k.system));
  const staro = process.env.LINA_DATA;
  afterEach(() => {
    process.env.LINA_DATA = staro;
  });
  async function pogovor(b: string, stanje?: string) {
    const root = mapa();
    process.env.LINA_DATA = root;
    const token = await setupOwner("geslo-test-1234", root);
    await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: true }, token, root);
    if (stanje) writeFileSync(path.join(root, "ucenje-lh.json"), stanje);
    lazniModel("V redu.");
    assert.equal((await asistentPogovor(b, token, root)).ok, true);
    return vNavodilu();
  }
  const UCI = ["Nauči se postopka zlaganje majic:\n1. Poravnaj.\n2. Prepogni.", "Preveri me iz zlaganja majic.", "Quiz me on folding."];

  it("dodatka ni, Windows, nevarna mapa, okvara ali izklop: model dobi prepoved lazne trditve, navadno sporocilo ne", async () => {
    console.warn = () => undefined;
    const dober = `poslji({ vrsta: "odgovor", izid: { odgovor: null, odsek: "" } });`;
    const nevarna = program(dober);
    chmodSync(nevarna, 0o777);
    const primeri: Array<[string, () => void, string?]> = [
      ["ni ga", () => uporabi(path.join(KOREN, "ni-ga"))],
      ["Windows", () => uporabi(program(dober), { platforma: "win32" })],
      ["nevarna mapa", () => uporabi(nevarna)],
      ["okvara", () => uporabi(program(`process.exit(1);`)), STANJE()],
      ["izklopljeno", () => uporabi(program(dober)), STANJE({ vklopljen: false })],
    ];
    for (const [ime, pripravi, stanje] of primeri) {
      for (const b of UCI) {
        pripravi();
        assert.equal(await pogovor(b, stanje), true, `${ime}: ${b}`);
      }
      pripravi();
      assert.equal(await pogovor("Kako učinkovito se navadim na jutra? Preveri vreme in ponovi, prosim.", stanje), false, ime);
    }
    uporabi(program(dober));
    assert.equal(await pogovor(UCI[0]!, STANJE()), false, "delujoc dodatek: brez opozorila");
  });

  it("nevarna mapa in Windows: stanje pove vzrok; brez dodatka ga ni", async () => {
    console.warn = () => undefined;
    const root = mapa();
    const token = await setupOwner("geslo-test-1234", root);
    const d = program(``);
    chmodSync(d, 0o777);
    uporabi(d);
    const pricakovano = { naVoljo: false, vklopljen: false, enote: [], izkusenj: 0, vzrok: "nevarna-mapa" };
    assert.deepEqual(await stanjeUcenjaLH(token, root), pricakovano);
    assert.deepEqual(await nastaviUcenjeLH(true, token, root), pricakovano);
    uporabi(d, { platforma: "win32" });
    assert.equal((await stanjeUcenjaLH(token, root)).vzrok, "ni-podprto");
    uporabi(path.join(KOREN, "ni-ga"));
    assert.equal((await stanjeUcenjaLH(token, root)).vzrok, undefined);
  });
});

describe("dodatek ucenje-lh: Ustavi, ura med premorom, enote brez dodatka", { skip: NI_LINUX }, () => {
  const staro = process.env.LINA_DATA;
  const pot = process.env.PATH;
  afterEach(() => {
    process.env.LINA_DATA = staro;
    process.env.PATH = pot;
  });
  const DATOTEKA = "ucenje-lh.json";
  const BELEZI = `fs.appendFileSync(p.root + "/zagoni", process.pid + "\\n");`;
  const OBMOLKNI = `setInterval(() => {}, 1000); await new Promise(() => {});`;
  const zagoni = (root: string) => (existsSync(path.join(root, "zagoni")) ? readFileSync(path.join(root, "zagoni"), "utf8").trim().split("\n").map(Number) : []);
  /** Kar je lazni svetovalec dobil na vhod; preverba namestitve je brez vsebine. */
  const vhod = (root: string) => (existsSync(path.join(root, "svetovalec-vhod")) ? readFileSync(path.join(root, "svetovalec-vhod"), "utf8") : "");
  const seja = (minut = 0) => ({ enotaId: "e", faza: "pouk", lo: 0, hi: 2, korak: 0, vrsta: [], zadnjic: new Date(Date.now() - minut * 60_000).toISOString() });
  async function lastnik(stanje?: string, svetovalec?: string) {
    const root = mapa();
    process.env.LINA_DATA = root;
    const token = await setupOwner("geslo-test-1234", root);
    if (svetovalec === undefined) await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: true }, token, root);
    else {
      const bin = mapa();
      writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nPATH=/usr/bin:/bin\ncat >> '${root}/svetovalec-vhod'\n${svetovalec}\n`, { mode: 0o755 });
      process.env.PATH = bin;
      writeFileSync(path.join(root, "svetovalec-narocnina"), "");
      await izberiSvetovalce(["claude"], root);
    }
    if (stanje !== undefined) writeFileSync(path.join(root, DATOTEKA), stanje);
    lazniModel("V redu.");
    const reci = async (b: string) => (klici = [], (await asistentPogovor(b, token, root)).zgodovina.at(-1)!.besedilo);
    return { root, token, reci };
  }
  const MODEL = `poslji({ vrsta: "model", id: 1, system: "NAVODILO DODATKA", text: "POSTOPEK-VSEBINA", maxTokens: 10, najvecZnakov: 100 }); await beri();`;
  const ZAPISI = `fs.writeFileSync(p.root + "/n", '{"vklopljen":true,"enote":[{},{}]}'); fs.renameSync(p.root + "/n", p.root + "/${DATOTEKA}");`;

  it("Ustavi med klicem modela (model in svetovalec) ali pred zapisom: proces ustavljen, nic zapisano, brez .tmp, brez premora", async () => {
    const opozorila: string[] = [];
    console.warn = (...a: unknown[]) => void opozorila.push(a.join(" "));
    const TMP = `fs.writeFileSync(p.root + "/.${DATOTEKA}." + process.pid + ".0a1b2c3d.tmp", "{");`;
    for (const [ime, svetovalec, telo] of [["model", undefined, `${MODEL} ${ZAPISI}`], ["svetovalec", "exec sleep 20", `${MODEL} ${ZAPISI}`], ["pred zapisom", undefined, `${TMP} fs.writeFileSync(p.root + "/caka", ""); ${OBMOLKNI}`]] as const) {
      opozorila.length = 0;
      uporabi(program(`if (fs.existsSync(p.root + "/drugic")) { ${BELEZI} poslji({ vrsta: "odgovor", izid: { odgovor: "Znova tu.", odsek: "" } }); } else { ${BELEZI} ${telo} poslji({ vrsta: "odgovor", izid: { odgovor: "Shranila sem.", odsek: "" } }); }`));
      const { root, token, reci } = await lastnik(STANJE(), svetovalec);
      writeFileSync(path.join(root, `.${DATOTEKA}.1.0a1b2c3d.tmp`), "tuja");
      let klicModela = false;
      if (svetovalec === undefined) {
        globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
          klicModela = true;
          return new Promise<Response>((_r, zavrni) => init?.signal?.addEventListener("abort", () => zavrni(new DOMException("aborted", "AbortError"))));
        }) as typeof fetch;
      }
      const prej = readFileSync(path.join(root, DATOTEKA), "utf8");
      const delo = reci("ja, tako");
      assert.ok(await pocakaj(() => klicModela || vhod(root) !== "" || existsSync(path.join(root, "caka"))), ime);
      const t = Date.now();
      assert.equal(await ustaviPogovor(token, root), true);
      assert.equal(await delo, BESEDILO_USTAVLJENO.sl, ime);
      assert.ok(Date.now() - t < 3000, `${ime}: takoj`);
      const [pid] = zagoni(root) as [number];
      assert.equal(zivi(pid), false, `${ime}: proces dodatka je ustavljen`);
      assert.equal(readFileSync(path.join(root, DATOTEKA), "utf8"), prej, `${ime}: nic zapisano`);
      assert.equal(existsSync(path.join(root, `.${DATOTEKA}.${pid}.0a1b2c3d.tmp`)), false, `${ime}: zacasna datoteka`);
      assert.equal(existsSync(path.join(root, `.${DATOTEKA}.1.0a1b2c3d.tmp`)), true, "datoteka drugega procesa ostane");
      assert.deepEqual(opozorila.filter((o) => /ucenje-lh/.test(o)), [], ime);
      writeFileSync(path.join(root, "drugic"), "");
      assert.equal(await reci("ja, tako"), "Znova tu.", `${ime}: brez premora`);
    }
  });

  it("Ustavi po opravljenem zapisu: Lina pove, da so podatki ze shranjeni", async () => {
    uporabi(program(`${ZAPISI} fs.writeFileSync(p.root + "/caka", ""); ${OBMOLKNI}`));
    const { root, token, reci } = await lastnik(STANJE());
    const delo = reci("ja");
    assert.ok(await pocakaj(() => existsSync(path.join(root, "caka"))));
    await ustaviPogovor(token, root);
    const o = await delo;
    assert.ok(o.startsWith(BESEDILO_USTAVLJENO.sl), o);
    assert.match(o, /že shranjeni/);
  });

  it("svetovalci kot možgani: Ustavi velja enako in svetovalec se po njem ne klice", async () => {
    uporabi(program(`${BELEZI} ${OBMOLKNI}`));
    const { root, token, reci } = await lastnik(STANJE(), "echo odgovor");
    const sv = await import("./svetovalec-mozgani.server.ts");
    await sv.svetovalecMozganiLastnik(token, { vklop: true }, root);
    const delo = reci("ja");
    assert.ok(await pocakaj(() => zagoni(root).length === 1));
    await ustaviPogovor(token, root);
    assert.equal(await delo, BESEDILO_USTAVLJENO.sl);
    assert.equal(zivi(zagoni(root)[0]!), false);
    assert.equal(vhod(root), "", "samo preverba namestitve, brez vsebine pogovora");
  });

  it("premor med odprto uro: lastnik izve enkrat, nato obicajen pogovor z opozorilom modelu; brez odprte ure ni obvestila", async () => {
    console.warn = () => undefined;
    const URA = /Učna ura je začasno ustavljena/;
    uporabi(program(`${BELEZI} process.exit(1);`));
    const a = await lastnik(STANJE({ seja: seja() }));
    assert.match(await a.reci("ja"), URA);
    assert.equal(klici.length, 0, "odgovor na vajo ne gre modelu kot navadno sporocilo");
    assert.equal(await a.reci("ja"), "V redu.");
    assert.ok(klici.some((k) => /Učne enote postopkov zdaj niso na voljo/.test(k.system)));
    assert.equal(zagoni(a.root).length, 1);
    assert.equal(await (await lastnik(STANJE({ vklopljen: false, seja: seja() }))).reci("ja"), "V redu.", "izklopljeno ucenje v istem premoru");
    for (const s of [{}, { seja: seja(121) }]) {
      uporabi(program(`process.exit(1);`));
      assert.equal(await (await lastnik(STANJE(s))).reci("ja"), "V redu.");
    }
    uporabi(program(`process.exit(1);`));
    assert.doesNotMatch(await (await lastnik(STANJE({ seja: seja() }))).reci("Opomni me jutri ob 9.00, da pokličem."), URA, "ukaz za koledar gre koledarju");
  });

  it("shranjene enote brez dodatka: ob vprasanju o postopku enkrat na pogovor, vsebina enot ne gre nikamor", async () => {
    const ENOTE = /shranjene učne enote.*brez dodatka/i;
    const V = "Kako poteka kontrola tiska?";
    uporabi(path.join(KOREN, "ni-ga"));
    const a = await lastnik(STANJE({ enote: [{ naslov: "SKRITA-VSEBINA" }] }));
    assert.equal(await a.reci("Živjo!"), "V redu.", "navadno sporocilo brez obvestila");
    const o = await a.reci(V);
    assert.ok(o.startsWith("V redu."), o);
    assert.match(o, ENOTE);
    assert.ok(!JSON.stringify(klici).includes("SKRITA-VSEBINA"));
    assert.equal(await a.reci(V), "V redu.", "samo enkrat");
    const { novPogovor } = await import("./pogovori-arhiv.server.ts");
    await novPogovor(a.token, a.root);
    assert.match(await a.reci(V), ENOTE, "nov pogovor");
    for (const s of [undefined, STANJE({ enote: [] }), STANJE({ vklopljen: false })]) assert.equal(await (await lastnik(s)).reci(V), "V redu.");
    assert.match(await (await lastnik(STANJE({ seja: seja() }))).reci("ja"), ENOTE, "odprta ura brez dodatka ne visi brez obvestila");
    // svetovalci kot možgani
    const sv = await import("./svetovalec-mozgani.server.ts");
    const b = await lastnik(STANJE(), "echo Odgovor.");
    await sv.svetovalecMozganiLastnik(b.token, { vklop: true }, b.root);
    assert.match(await b.reci(V), ENOTE);
  });

  it("»zasebno samo lokalno«: ucna snov ne gre izbranemu oblacnemu modelu; lokalni model jo dobi, sicer brez modela in enkrat povedano", async () => {
    const ZASEBNO = /zasebno samo lokalno.*brez modela/i;
    const { shraniKljucAsistentke, izberiModelPogovora } = await import("./keys.server.ts");
    // dodatek: model dobi postopek, odgovor pove, kaj je model vrnil; odsek nese vsebino enote
    uporabi(program(`if (/^ja/.test(p.besedilo)) { poslji({ vrsta: "model", id: 1, system: "NAVODILO DODATKA", text: "POSTOPEK-VSEBINA", maxTokens: 10, najvecZnakov: 100 }); poslji({ vrsta: "odgovor", izid: { odgovor: "Dodatek: " + (await beri()).besedilo, odsek: "" } }); } else poslji({ vrsta: "odgovor", izid: { odgovor: null, odsek: "ENOTA-ODSEK" } });`));
    async function priprava(zasebno: boolean, lokalni: boolean) {
      const root = mapa();
      process.env.LINA_DATA = root;
      const token = await setupOwner("geslo-test-1234", root);
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
      await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
      if (lokalni) await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: false }, token, root);
      if (zasebno) writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
      writeFileSync(path.join(root, "ucenje-lh.json"), STANJE());
      const oblak: string[] = [];
      const lokalno: string[] = [];
      globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
        (String(u).includes("127.0.0.1") ? lokalno : oblak).push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ choices: [{ message: { content: "V redu." }, finish_reason: "stop" }] }), { status: 200 });
      }) as typeof fetch;
      const reci = async (b: string) => (await asistentPogovor(b, token, root)).zgodovina.at(-1)!.besedilo;
      return { oblak, lokalno, reci };
    }
    const izhodisce = await priprava(false, false);
    assert.equal(await izhodisce.reci("ja"), "Dodatek: V redu.", "brez pravila gre izbranemu modelu");
    assert.match(izhodisce.oblak.join(), /POSTOPEK-VSEBINA/);

    const brez = await priprava(true, false);
    const o = await brez.reci("ja");
    assert.ok(o.startsWith("Dodatek: null"), o);
    assert.match(o, ZASEBNO);
    assert.equal(await brez.reci("ja, tako"), "Dodatek: null", "ura tece naprej; opomba enkrat na pogovor");
    const zapisUre = JSON.parse(readFileSync(path.join(process.env.LINA_DATA!, "asistent.json"), "utf8")) as Array<{ vloga: string; besedilo: string; izVirov?: boolean }>;
    assert.equal(zapisUre.find((x) => x.vloga === "lastnik" && x.besedilo === "ja, tako")?.izVirov, true, "lastnikov odgovor v uri je oznacen (sinhronizacija s telefonom)");
    await brez.reci("Kakšno je glavno mesto Francije?");
    assert.ok(!/POSTOPEK-VSEBINA|Dodatek:/.test(brez.oblak.join()), "ne zdaj ne v naslednjem obratu");
    const odsek = await priprava(true, false);
    await odsek.reci("Kako poteka kontrola tiska?");
    assert.ok(!odsek.oblak.join().includes("ENOTA-ODSEK"), "odsek enot ne gre v oblak");

    const lok = await priprava(true, true);
    assert.equal(await lok.reci("ja"), "Dodatek: V redu.");
    assert.match(lok.lokalno.join(), /POSTOPEK-VSEBINA/);
    assert.ok(!lok.oblak.join().includes("POSTOPEK-VSEBINA"));
  });

  it("»zasebno samo lokalno«: ucna ura in priponka ne gresta v trajni spomin, zato ju poznejsa sorodna poizvedba ne prinese v oblak", async () => {
    const { shraniKljucAsistentke, izberiModelPogovora } = await import("./keys.server.ts");
    const { novPogovor } = await import("./pogovori-arhiv.server.ts");
    uporabi(program(`poslji({ vrsta: "odgovor", izid: { odgovor: /Nauči/.test(p.besedilo) ? "Shranila sem zlaganje majic: POSTOPEK-VSEBINA." : null, odsek: "" } });`));
    async function poizvedba(zasebno: boolean, ucna: boolean, nadaljevanje = false, priponka = "TAJNA-VRSTICA o zlaganju majic.", vprasanje = "Kako poteka zlaganje majic?") {
      const root = mapa();
      process.env.LINA_DATA = root;
      const token = await setupOwner("geslo-test-1234", root);
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
      await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
      // lokalni model prebere priponko v zasebnem nacinu
      await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: false }, token, root);
      if (zasebno) writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
      writeFileSync(path.join(root, "ucenje-lh.json"), STANJE());
      const oblak: string[] = [];
      globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
        const telo = String(init?.body ?? "");
        if (!String(u).includes("127.0.0.1")) oblak.push(telo);
        const odg = telo.includes("PLASTIZOL-UCI") ? "Plastizol je barva. [[uci: ZeroMQ]]" : telo.includes("TAJNA-VRSTICA") ? "V datoteki je zlaganje majic: TAJNA-PRIPONKA." : telo.includes("TAJNA-PRIPONKA") ? "Še o zlaganju majic: TAJNA-NADALJEVANJE." : "V redu.";
        return new Response(JSON.stringify({ choices: [{ message: { content: odg }, finish_reason: "stop" }] }), { status: 200 });
      }) as typeof fetch;
      if (ucna) await asistentPogovor("Nauči se postopka zlaganje majic:\n1. POSTOPEK-VSEBINA prvi.\n2. Drugi.", token, root);
      else await asistentPogovor("Kaj piše o zlaganju majic?", token, root, [{ ime: "zapisek.txt", vrsta: "text/plain", podatki: Buffer.from(priponka).toString("base64") }]);
      // nadaljevanje istega pogovora: priponka je v oknu, odgovori lokalni model (glavna pot)
      if (nadaljevanje) await asistentPogovor("Povej še kaj o tem.", token, root);
      await novPogovor(token, root);
      oblak.length = 0;
      await asistentPogovor(vprasanje, token, root);
      assert.ok(oblak.length > 0, "poizvedba je sla v oblak");
      return oblak.join();
    }
    for (const [ucna, nadaljevanje, skrivnost] of [[true, false, "POSTOPEK-VSEBINA"], [false, false, "TAJNA-PRIPONKA"], [false, true, "TAJNA-NADALJEVANJE"]] as const) {
      const brez = await poizvedba(false, ucna, nadaljevanje);
      assert.match(brez, new RegExp(skrivnost), `${skrivnost}: brez pravila jo priklic prinese (preizkus meri pravo pot)`);
      assert.doesNotMatch(await poizvedba(true, ucna, nadaljevanje), new RegExp(`${skrivnost}|TAJNA-VRSTICA`), `${skrivnost}: s pravilom ne`);
    }
    // izrazi iz zasebne priponke (stroke) in [[uci:]] iz odgovora nanjo
    const IZRAZ = "Plastizol: barva za sitotisk na tekstil\nHTV - folija za vroci tisk\nPLASTIZOL-UCI";
    const pojem = /folija za vroci tisk/;
    assert.match(await poizvedba(false, false, false, IZRAZ, "Kaj je HTV pri tisku?"), pojem, "brez pravila izraz pride v poziv (preizkus meri pravo pot)");
    assert.doesNotMatch(await poizvedba(true, false, false, IZRAZ, "Kaj je HTV pri tisku?"), pojem, "s pravilom ne");
  });

  it("»zasebno samo lokalno«: odgovor na zasebno priponko ne sprozi ucenja teme [[uci:]], oznaka ne ostane v odgovoru", async () => {
    const { shraniKljucAsistentke, izberiModelPogovora } = await import("./keys.server.ts");
    const naprej: string[] = [];
    async function odgovor(zasebno: boolean) {
      const root = mapa();
      process.env.LINA_DATA = root;
      const token = await setupOwner("geslo-test-1234", root);
      await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
      await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
      await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: false }, token, root);
      if (zasebno) writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
      globalThis.fetch = (async (u: unknown) => {
        if (!/127\.0\.0\.1|openrouter/.test(String(u))) naprej.push(String(u));
        return new Response(JSON.stringify({ choices: [{ message: { content: "O tem piše. [[uci: ZeroMQ]]" }, finish_reason: "stop" }] }), { status: 200 });
      }) as typeof fetch;
      const r = await asistentPogovor("Kaj piše?", token, root, [{ ime: "zapisek.txt", vrsta: "text/plain", podatki: Buffer.from("Zasebna vrstica.").toString("base64") }]);
      return r.zgodovina.at(-1)!.besedilo;
    }
    assert.match(await odgovor(false), /Učim se teme/, "brez pravila se uci (preizkus meri pravo pot)");
    const z = await odgovor(true);
    assert.doesNotMatch(z, /Učim se teme|\[\[uci/);
    assert.ok(z.startsWith("O tem piše."), z);
  });

  it("»zasebno samo lokalno«: orkestrator ne dobi ucnih enot (njegov model je lahko v oblaku)", async () => {
    uporabi(program(`${BELEZI} poslji({ vrsta: "odgovor", izid: [{ naslov: "N", besedilo: "POSTOPEK-VSEBINA" }] });`));
    const root = mapaZEnoto();
    assert.deepEqual(await ucenjeLHZaNalogo(root, "t", "c"), [{ naslov: "N", besedilo: "POSTOPEK-VSEBINA" }]);
    writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    assert.deepEqual(await ucenjeLHZaNalogo(root, "t", "c"), []);
    assert.equal(zagoni(root).length, 1, "dodatek se v zasebnem nacinu za nalogo ne pozene");
  });

  it("zasebni nacin in »Samo moje naprave«: ucna snov ne gre svetovalcu", async () => {
    const telo = `${BELEZI} poslji({ vrsta: "model", id: 1, system: "NAVODILO DODATKA", text: "POSTOPEK-VSEBINA", maxTokens: 10, najvecZnakov: 100 }); poslji({ vrsta: "odgovor", izid: { odgovor: "Dodatek: " + (await beri()).besedilo, odsek: "" } });`;
    uporabi(program(telo));
    const izhodisce = await lastnik(STANJE(), "echo pravi");
    assert.equal(await izhodisce.reci("ja"), "Dodatek: pravi");
    assert.match(vhod(izhodisce.root), /POSTOPEK-VSEBINA/);
    const zasebno = await lastnik(STANJE(), "echo pravi");
    writeFileSync(path.join(zasebno.root, "izbira-mozganov.json"), JSON.stringify({ samodejno: true, zasebnoLokalno: true, prvi: {} }));
    assert.ok((await zasebno.reci("ja")).startsWith("Dodatek: null"), "dodatek nadaljuje brez modela");
    assert.equal(vhod(zasebno.root), "");
    const naprave = await lastnik(STANJE(), "echo pravi");
    writeFileSync(path.join(naprave.root, "samo-moje-naprave.json"), JSON.stringify({ vklop: true }));
    await naprave.reci("ja").catch(() => "");
    assert.equal(vhod(naprave.root), "");
  });

  /** Faza 7: lastnik z oblacnim modelom in lokalnim modelom; `oblak` zbere telesa oblacnih klicev (pravo telo poziva). */
  const NACINI = { samodejno: null, nikoli: { samodejno: true, zasebnoLokalno: true, prvi: {} }, vprasaj: { samodejno: true, vprasajZasebno: true, prvi: {} } } as const;
  /** pravilo: true = »nikoli« (zasebno samo lokalno); »vprasaj« z lastnikovo privolitvijo za pogovor (12 h). */
  async function oblacni(pravilo: boolean | keyof typeof NACINI, odgovor: (telo: string) => string = () => "V redu.", lokalni = true) {
    const { shraniKljucAsistentke, izberiModelPogovora } = await import("./keys.server.ts");
    const root = mapa();
    process.env.LINA_DATA = root;
    const token = await setupOwner("geslo-test-1234", root);
    await shraniKljucAsistentke({ key: "sk-or-v1-izmisljen-test-kljuc-0003", model: "anthropic/claude-sonnet-4.5", provider: "openrouter", soglasje: true }, token, root);
    await izberiModelPogovora({ provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }, token, root);
    if (lokalni) await shraniLastniStreznik({ naslov: "http://127.0.0.1:3192/v1", key: "izmisljen-kljuc-za-preizkus-5678", model: "auto", uporabiZaPogovor: false }, token, root);
    const nacin = NACINI[pravilo === true ? "nikoli" : pravilo === false ? "samodejno" : pravilo];
    if (nacin) writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify(nacin));
    if (pravilo === "vprasaj") (await import("./zasebno-varovala.server.ts")).zabeleziPrivolitev(root, "pogovor");
    const oblak: string[] = [];
    globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
      const telo = String(init?.body ?? "");
      if (!String(u).includes("127.0.0.1")) oblak.push(telo);
      return new Response(JSON.stringify({ choices: [{ message: { content: odgovor(telo) }, finish_reason: "stop" }] }), { status: 200 });
    }) as typeof fetch;
    return { root, token, oblak };
  }
  const PRIPONKA = [{ ime: "zapisek.txt", vrsta: "text/plain", podatki: Buffer.from("Zasebna vrstica.").toString("base64") }];

  it("»nikoli« in »vprasaj« (tudi s privolitvijo): zasebni obrat ne gre v spomin in stroke (glavna pot in priponka); »samodejno« kot prej", async () => {
    const { novPogovor } = await import("./pogovori-arhiv.server.ts");
    const LASTNIK = "Povej o zlaganju majic: LASTNIK-SKRIVNOST. HTV pomeni folija za vroci tisk.";
    async function tek(pravilo: keyof typeof NACINI, glavna: boolean) {
      const { root, token, oblak } = await oblacni(pravilo, (t) => (t.includes("Zasebna vrstica") ? "O zlaganju majic: TAJNA-PRIPONKA-ODG." : "V redu."));
      if (glavna) {
        await asistentPogovor("Kaj piše?", token, root, PRIPONKA);
        await asistentPogovor(LASTNIK, token, root);
      } else await asistentPogovor(LASTNIK, token, root, PRIPONKA);
      await novPogovor(token, root);
      oblak.length = 0;
      await asistentPogovor("Kako poteka zlaganje majic in kaj je HTV?", token, root);
      assert.ok(oblak.length > 0, "poizvedba je sla v oblak");
      return oblak.join();
    }
    for (const glavna of [true, false]) {
      const brez = await tek("samodejno", glavna);
      assert.match(brez, /LASTNIK-SKRIVNOST/, `glavna=${glavna}: brez pravila priklic prinese lastnikov del (preizkus meri pravo pot)`);
      assert.match(brez, /folija za vroci tisk/, `glavna=${glavna}: brez pravila izraz pride v odsek strok`);
      if (!glavna) assert.match(brez, /TAJNA-PRIPONKA-ODG/, "samodejno: odgovor na priponko v spominu kot prej");
      for (const n of ["nikoli", "vprasaj"] as const) assert.doesNotMatch(await tek(n, glavna), /LASTNIK-SKRIVNOST|folija za vroci tisk|TAJNA-PRIPONKA-ODG/, `glavna=${glavna}, ${n}: ne`);
    }
  });

  it("»zasebno samo lokalno«: [[uci:]] v odgovoru lokalnega modela na glavni poti ne sprozi ucenja teme", async () => {
    async function odgovor(pravilo: boolean) {
      const { root, token, oblak } = await oblacni(pravilo, (t) => (t.includes("NADALJUJ-UCI") ? "Še o tem. [[uci: ZeroMQ]]" : "V redu."));
      await asistentPogovor("Kaj piše?", token, root, PRIPONKA);
      const z = (await asistentPogovor("Povej še kaj. NADALJUJ-UCI", token, root)).zgodovina.at(-1)!.besedilo;
      return { z, oblak: oblak.join() };
    }
    assert.match((await odgovor(false)).z, /Učim se teme/, "brez pravila se uci (preizkus meri pravo pot)");
    const { z, oblak } = await odgovor(true);
    assert.doesNotMatch(z, /Učim se teme|\[\[uci/);
    assert.ok(z.startsWith("Še o tem."), z);
    assert.doesNotMatch(oblak, /ZeroMQ|NADALJUJ-UCI/, "nic od tega ne gre v oblak");
  });

  it("oznaka izVirov v spominu: brez pravila odgovor v spomin kot prej, s pravilom ali neberljivim pravilom brez vsebine", async () => {
    const { novPogovor } = await import("./pogovori-arhiv.server.ts");
    const { dodajSporociloLine } = await import("./asistent-pogovor.server.ts");
    const { predlagajClaudeNalogo } = await import("./claude-naloge.server.ts");
    const dom0 = process.env.HOME;
    async function tek(pravilo: "brez" | "da" | "pokvarjeno" | "vprasaj") {
      const { root, token, oblak } = await oblacni(false);
      // kratka osnova in presledek: pot z 32 znaki in stevko (dolg TMPDIR) bi jeSkrivnost (spomin.ts) zavrnil kot zeton in v spomin ne bi slo nic
      const dom = mkdtempSync(path.join(existsSync("/tmp") ? "/tmp" : tmpdir(), "z "));
      const projekt = path.join(dom, "projekt");
      mkdirSync(projekt);
      process.env.HOME = dom;
      try {
        await predlagajClaudeNalogo(root, projekt, "Preglej zlaganje majic NALOGA-KOLOBAR v README.", { dom, najdi: (p) => (p === "claude" ? "/usr/bin/claude" : null), preveriZagon: async () => ({ koda: 0, izpis: "2.1.331 (Claude Code)", potekel: false }) });
        await dodajSporociloLine(root, "Naloga v ozadju je končana.");
        if (pravilo !== "brez") writeFileSync(path.join(root, "izbira-mozganov.json"), pravilo === "da" ? JSON.stringify(NACINI.nikoli) : pravilo === "vprasaj" ? JSON.stringify(NACINI.vprasaj) : "{");
        // »da« po vmesnem sporocilu: Lina vprasanje naloge ponovi z oznako izVirov (zakljuci)
        assert.match((await asistentPogovor("da", token, root)).zgodovina.at(-1)!.besedilo, /NALOGA-KOLOBAR/);
        rmSync(path.join(root, "izbira-mozganov.json"), { force: true });
        await novPogovor(token, root);
        oblak.length = 0;
        await asistentPogovor("Kako poteka zlaganje majic?", token, root);
      } finally {
        process.env.HOME = dom0;
        rmSync(dom, { recursive: true, force: true });
      }
      assert.ok(oblak.length > 0, "poizvedba je sla v oblak");
      return oblak.join();
    }
    const dbg = await tek("brez");
    assert.match(dbg, /NALOGA-KOLOBAR/, "brez pravila velja vedenje iz HEAD: odgovor je v spominu");
    assert.doesNotMatch(await tek("da"), /NALOGA-KOLOBAR/, "s pravilom ne");
    assert.doesNotMatch(await tek("pokvarjeno"), /NALOGA-KOLOBAR/, "neberljivo pravilo = vklopljeno");
    assert.doesNotMatch(await tek("vprasaj"), /NALOGA-KOLOBAR/, "»vprasaj«: poznejsi priklic ne vprasa znova");
  });

  it("star telefon (brez podatek-v1) ob »nikoli« ali »vprasaj«: njegovo Linino sporocilo je podatek; naslednji obrat ga ne nese v oblak, pojasnilo enkrat", async () => {
    const { izmenjajSinhron, NADOMESTEK_PODATKA, POJASNILO_STAREGA_TELEFONA } = await import("./sinhron-telefon.server.ts");
    const { asistentZgodovina } = await import("./asistent-pogovor.server.ts");
    async function tek(pravilo: keyof typeof NACINI) {
      const { root, token, oblak } = await oblacni(pravilo, () => "V redu.", false);
      if (pravilo === "vprasaj") (await import("./zasebno-varovala.server.ts")).prekliciPrivolitve(root);
      const cas = new Date(Date.now() - 60_000).toISOString();
      const t = [{ vloga: "lastnik" as const, besedilo: "Kaj piše v priponki?", cas }, { vloga: "lina" as const, besedilo: "V priponki na telefonu: STARI-TELEFON-PODATEK.", cas: new Date(Date.parse(cas) + 1000).toISOString() }];
      const a = await izmenjajSinhron({ rev: 0, klici: [], pogovor: t, navodila: null }, root);
      // drugo Linino sporocilo istega pogovora: pojasnilo se ne ponovi
      await izmenjajSinhron({ rev: a.rev, klici: [], pogovor: [t[1]!, { vloga: "lina", besedilo: "Še ena vrstica s telefona.", cas: new Date(Date.parse(cas) + 2000).toISOString() }], navodila: null }, root);
      const z = await asistentZgodovina(token, root);
      await asistentPogovor("Povej še kaj.", token, root);
      // telefon svojega sporocila ne dobi nazaj kot nadomestek (sicer dvojnik na telefonu)
      assert.ok(!a.pogovor.some((x) => x.besedilo === NADOMESTEK_PODATKA), JSON.stringify(a.pogovor));
      return { oblak: oblak.join(), z, pojasnil: z.filter((x) => x.besedilo === POJASNILO_STAREGA_TELEFONA).length };
    }
    const s = await tek("samodejno");
    assert.match(s.oblak, /STARI-TELEFON-PODATEK/, "samodejno: kot prej (preizkus meri pravo pot)");
    assert.equal(s.pojasnil, 0);
    for (const n of ["nikoli", "vprasaj"] as const) {
      const r = await tek(n);
      assert.doesNotMatch(r.oblak, /STARI-TELEFON-PODATEK/, n);
      assert.equal(r.z.find((x) => x.besedilo.includes("STARI-TELEFON-PODATEK"))?.izVirov, true, `${n}: oznaka v asistent.json`);
      assert.equal(r.pojasnil, 1, `${n}: pojasnilo enkrat na pogovor`);
    }
  });

  it("povzetek v oblaku: pri »vprasaj« brez lastnikovega sporocila zasebnega obrata; »samodejno« kot prej, »nikoli« brez povzetka", async () => {
    const { posodobiPovzetek } = await import("./asistent-pogovor.server.ts");
    const cas = (i: number) => new Date(Date.UTC(2026, 11, 20, 8, 0, i)).toISOString();
    const zgodovina = [
      { vloga: "lastnik" as const, besedilo: "Kaj piše o zlaganju? LASTNIK-PRIPONKA", cas: cas(0) },
      { vloga: "lina" as const, besedilo: "V datoteki je seznam.", cas: cas(1), izPriponke: true as const },
      { vloga: "lastnik" as const, besedilo: "Navadno vprasanje NAVADNO-STARO.", cas: cas(2), zasebno: false },
      { vloga: "lina" as const, besedilo: "V redu.", cas: cas(3), zasebno: false },
      { vloga: "lastnik" as const, besedilo: "Vprasanje BREZ-ODLOCITVE (0.2.63).", cas: cas(3) },
      { vloga: "lina" as const, besedilo: "Odgovor BREZ-ODLOCITVE.", cas: cas(3) },
      // sinhronizacija s telefonom vrine sporocilo med lastnikovo priponko in odgovor nanjo
      { vloga: "lastnik" as const, besedilo: "Povzemi. LASTNIK-VRINJENO\n📎 racun.pdf", cas: cas(4) },
      { vloga: "lastnik" as const, besedilo: "S telefona.", cas: cas(5) },
      { vloga: "lina" as const, besedilo: "V datoteki je račun.", cas: cas(6), izPriponke: true as const },
      ...Array.from({ length: 80 }, (_, i) => ({ vloga: (i % 2 ? "lina" : "lastnik") as "lina" | "lastnik", besedilo: `Polnilo ${i} ${"x".repeat(1900)}`, cas: cas(10 + i) })),
    ];
    async function povzetek(nacin: keyof typeof NACINI) {
      const root = mapa();
      if (NACINI[nacin]) writeFileSync(path.join(root, "izbira-mozganov.json"), JSON.stringify(NACINI[nacin]));
      const telesa: string[] = [];
      await posodobiPovzetek(root, zgodovina, { provider: "openrouter", model: "anthropic/claude-sonnet-4.5", key: "sk-or-v1-izmisljen-test-kljuc-0003" }, async (c) => (telesa.push(c.text), { ok: true, text: "Povzetek." }));
      return telesa.join();
    }
    const s = await povzetek("samodejno");
    assert.match(s, /NAVADNO-STARO/, "obrat je izpadel iz okna (preizkus meri pravo pot)");
    assert.match(s, /LASTNIK-PRIPONKA/, "samodejno kot prej");
    assert.match(s, /LASTNIK-VRINJENO/, "samodejno kot prej");
    assert.match(s, /Odgovor BREZ-ODLOCITVE/, "samodejno kot prej");
    const v = await povzetek("vprasaj");
    assert.match(v, /NAVADNO-STARO/, "vprasaj: navadni obrati ostanejo");
    assert.doesNotMatch(v, /LASTNIK-PRIPONKA|LASTNIK-VRINJENO|BREZ-ODLOCITVE/);
    assert.equal(await povzetek("nikoli"), "", "nikoli: oblacnega povzetka ni");
  });
});
