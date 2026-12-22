/**
 * F6: sled dejanj (vrstica na izvedeno orodje, brez argumentov), zamenjava pri meji, hramba 7 dni, izklop, utrip dolgega teka.
 * Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ustvariOrkestrator, type KlicModela } from "./orkestrator.server.ts";
import type { RezultatOrodij } from "./providers.ts";
import {
  DAN_SLEDI_MS,
  DATOTEKA_SLEDI,
  HRAMBA_SLEDI_MS,
  MAPA_SLEDI,
  MIRUJE_MS,
  NAJVEC_CAKAJOCIH,
  NAJVEC_STARIH,
  UTRIP_MS,
  kodaIzida,
  ustvariSled,
  vrsticaSledi,
} from "./sled-dejanj.server.ts";

const mapa = async (t: TestContext) => {
  const d = await mkdtemp(path.join(tmpdir(), "lina-sled-"));
  t.after(() => rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return d;
};
const vrstice = async (d: string, ime = DATOTEKA_SLEDI) =>
  (await readFile(path.join(d, MAPA_SLEDI, ime), "utf8").catch(() => "")).split("\n").filter(Boolean).map((v) => JSON.parse(v) as Record<string, unknown>);
const odv = (zdaj = () => 1_800_000_000_000) => ({ zdaj, nacin: async () => "dry-run" as const, vklopljeno: async () => true });
const naloga = { id: "o-00000000000000aa", koraki: 3 };
const SKRIVNO = "GESLO-123 skrivno besedilo";

describe("sled dejanj: vrstica", () => {
  it("samo beli seznam: brez besedila, namena, imena elementa ali tocke; element samo kot stevilka", () => {
    const v = vrsticaSledi({
      ts: 0, naloga: naloga.id, korak: 2, orodje: "dejanje_v_oknu_racunalnika", razred: "pisanje", ms: 12.4, nacin: "vodenje", potrjeno: true,
      izid: { ok: false, napaka: `Elementa »${SKRIVNO}« ni.` },
      argumenti: { id: "17", vloga: "text", ime: SKRIVNO, dejanje: "vnesi", besedilo: SKRIVNO, namen: SKRIVNO },
    });
    const b = JSON.stringify(v);
    assert.ok(!b.includes("GESLO"), b);
    assert.ok(!b.includes("text"), b);
    assert.deepEqual(v.okno, { vrsta: "vnesi", element: "17" });
    assert.equal(v.izid, "napaka");
    assert.equal(v.ms, 12);
    assert.deepEqual(Object.keys(v).sort(), ["izid", "korak", "ms", "nacin", "naloga", "okno", "orodje", "potrjeno", "razred", "ts", "v"]);
    // element, ki ni stevilka, se ne zapise (lahko je besedilo)
    const z = vrsticaSledi({ ts: 0, naloga: naloga.id, korak: 0, orodje: "dejanje_v_oknu_racunalnika", razred: "pisanje", ms: 1, nacin: "vodenje", potrjeno: true, izid: { ok: true, rezultat: "x" }, argumenti: { id: "GESLO", dejanje: "klik" } });
    assert.deepEqual(z.okno, { vrsta: "klik" });
    const k = vrsticaSledi({ ts: 0, naloga: naloga.id, korak: 0, orodje: "klik_v_oknu_racunalnika", razred: "pisanje", ms: 1, nacin: "vodenje", potrjeno: true, izid: { ok: true, rezultat: "x" }, argumenti: { x: 4321, y: 8765, namen: SKRIVNO } });
    assert.deepEqual(k.okno, { vrsta: "klik-tocka" });
    assert.ok(!JSON.stringify(k).includes("4321"));
    // drugo orodje: nic iz argumentov; neveljavno ime orodja ali naloge ne gre v sled
    const p = vrsticaSledi({ ts: 0, naloga: "../x\n", korak: -1, orodje: "pisi\nGESLO", razred: "pisanje", ms: -5, nacin: "ozadje", potrjeno: false, izid: { ok: true, rezultat: SKRIVNO }, argumenti: { pot: SKRIVNO } });
    assert.equal(p.okno, undefined);
    assert.equal(p.orodje, "neznano");
    assert.equal(p.naloga, "neznana");
    assert.equal(p.korak, 0);
    assert.equal(p.ms, 0);
    assert.ok(!JSON.stringify(p).includes("GESLO"));
  });

  it("koda izida je zaprt nabor (besedilo napake ne gre v sled)", () => {
    assert.equal(kodaIzida({ ok: true, rezultat: "a" }), "ok");
    assert.equal(kodaIzida({ ok: false, napaka: "Orodje ni koncalo v roku." }), "rok");
    assert.equal(kodaIzida({ ok: false, napaka: "Orodje ni koncalo v roku. Ali se je dejanje izvedlo, NI ZNANO: najprej preveri." }), "rok", "orkestrator pri dejanjih doda pojasnilo");
    assert.equal(kodaIzida({ ok: false, napaka: "Orodje je bilo prekinjeno (izid neznan)." }), "prekinjeno");
    assert.equal(kodaIzida({ ok: false, napaka: SKRIVNO }), "napaka");
    assert.equal(kodaIzida({ vmesno: "a" }), "vmesno");
    assert.equal(kodaIzida({ caka: "lastnik", vprasanje: "a" }), "caka");
  });
});

describe("sled dejanj: zapis", () => {
  it("vrstica gre v <podatki>/sled-dejanj/sled.jsonl z dovoljenji 0600 in nacinom upravljanja", async (t) => {
    const d = await mapa(t);
    const s = ustvariSled(d, odv());
    s.zapisi(naloga, { ime: "dejanje_v_oknu_racunalnika", argumenti: { id: "4", dejanje: "klik", besedilo: SKRIVNO } }, "pisanje", true, 40, { ok: true, rezultat: SKRIVNO });
    await s.pocakaj();
    s.ustavi();
    const [v] = await vrstice(d);
    assert.equal(v!.nacin, "dry-run");
    assert.equal(v!.naloga, naloga.id);
    assert.equal(v!.korak, 3);
    assert.equal(v!.izid, "ok");
    if (process.platform !== "win32") assert.equal((await lstat(path.join(d, MAPA_SLEDI, DATOTEKA_SLEDI))).mode & 0o777, 0o600);
    assert.ok(!(await readFile(path.join(d, MAPA_SLEDI, DATOTEKA_SLEDI), "utf8")).includes("GESLO"));
  });

  it("privzeto vklopljeno; izklop s sledDejanj: false v nastavitvah orkestratorja", async (t) => {
    const d = await mapa(t);
    const z = (s: ReturnType<typeof ustvariSled>) => s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 1, { ok: true, rezultat: "x" });
    const a = ustvariSled(d, { zdaj: () => 1_800_000_000_000, nacin: async () => "vodenje" });
    z(a);
    await a.pocakaj();
    assert.equal((await vrstice(d)).length, 1);
    await writeFile(path.join(d, "orkestrator-nastavitve.json"), JSON.stringify({ sledDejanj: false }));
    z(a);
    await a.pocakaj();
    a.ustavi();
    assert.equal((await vrstice(d)).length, 1);
  });

  it("pri meji zamenja datoteko; stare od 7 dni in nad NAJVEC_STARIH zbrise, tujih datotek ne", async (t) => {
    const d = await mapa(t);
    const m = path.join(d, MAPA_SLEDI);
    await mkdir(m, { recursive: true });
    const zdaj = 1_800_000_000_000;
    const ts = (ms: number) => `sled-${String(ms).padStart(13, "0")}.jsonl`;
    const stara = ts(zdaj - HRAMBA_SLEDI_MS - 1);
    const nove = Array.from({ length: NAJVEC_STARIH + 2 }, (_, i) => ts(zdaj - 1000 * (i + 1)));
    const tuje = ["o-0000000000000001.json", "o-0000000000000001.dnevnik.jsonl", "sled-abc.jsonl", `sled-${zdaj - HRAMBA_SLEDI_MS - 5}.jsonl.bak`];
    for (const i of [stara, ...nove, ...tuje]) await writeFile(path.join(m, i), "{}\n");
    await mkdir(path.join(m, ts(zdaj - HRAMBA_SLEDI_MS - 9))); // mapa z imenom stare datoteke ostane (samo navadne datoteke)
    const s = ustvariSled(d, { ...odv(() => zdaj), mejaB: 400 });
    for (let i = 0; i < 6; i++) s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 1, { ok: true, rezultat: "x" });
    await s.pocakaj();
    s.ustavi();
    const imena = await readdir(m);
    assert.ok(!imena.includes(stara), "stara datoteka (nad 7 dni) zbrisana");
    for (const i of tuje) assert.ok(imena.includes(i), `tuja datoteka ${i} ostane`);
    assert.ok(imena.includes(ts(zdaj - HRAMBA_SLEDI_MS - 9)));
    assert.ok(imena.includes(ts(zdaj)), "polna datoteka je zamenjana");
    const starih = imena.filter((x) => /^sled-\d{13}\.jsonl$/.test(x) && x !== ts(zdaj - HRAMBA_SLEDI_MS - 9)).length;
    assert.ok(starih <= NAJVEC_STARIH, `${starih} starih`);
    assert.ok((await lstat(path.join(m, DATOTEKA_SLEDI))).size <= 400);
  });

  it("izbrisana mapa podatkov ostane izbrisana (pozen zapis je ne ustvari znova)", async (t) => {
    const d = await mapa(t);
    const s = ustvariSled(d, { ...odv(), nacin: async () => (await rm(d, { recursive: true }), "vodenje" as const) });
    s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 1, { ok: true, rezultat: "x" });
    await s.pocakaj();
    s.ustavi();
    await assert.rejects(lstat(d), { code: "ENOENT" });
  });

  it("sled.jsonl kot simbolna povezava: zunanja datoteka ostane nedotaknjena", { skip: process.platform === "win32" }, async (t) => {
    const d = await mapa(t);
    await mkdir(path.join(d, MAPA_SLEDI), { recursive: true });
    const zunaj = path.join(d, "zunaj.txt");
    await writeFile(zunaj, "lastnikovo");
    await symlink(zunaj, path.join(d, MAPA_SLEDI, DATOTEKA_SLEDI));
    const s = ustvariSled(d, odv());
    s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 1, { ok: true, rezultat: "x" });
    await s.pocakaj();
    s.ustavi();
    assert.equal(await readFile(zunaj, "utf8"), "lastnikovo");
    assert.equal((await vrstice(d)).length, 1);
  });

  it("vrsta zapisov je omejena (pocasen disk ne napihne pomnilnika); izpusceni se stejejo", async (t) => {
    const d = await mapa(t);
    let spusti: () => void = () => undefined;
    const zapora = new Promise<void>((r) => (spusti = r));
    const s = ustvariSled(d, { ...odv(), nacin: async () => (await zapora, "vodenje" as const) });
    for (let i = 0; i < NAJVEC_CAKAJOCIH + 50; i++) s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 1, { ok: true, rezultat: "x" });
    assert.equal(s.stanje().cakajocih, NAJVEC_CAKAJOCIH);
    assert.equal(s.stanje().izpusceno, 50);
    spusti();
    await s.pocakaj();
    s.ustavi();
    assert.equal(s.stanje().cakajocih, 0);
  });
});

describe("sled dejanj: dolg tek (6 h, lazni casovniki)", () => {
  it("utrip vsakih 10 min s pomnilnikom in velikostjo; sled ostane pod mejo; po mirovanju se utrip ustavi", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    const d = await mapa(t);
    let zdaj = 1_800_000_000_000;
    const meja = 2000;
    const s = ustvariSled(d, { ...odv(() => zdaj), mejaB: meja, pomnilnik: () => ({ rss: 111, heapUsed: 22 }) });
    const korakov = (6 * 3_600_000) / UTRIP_MS;
    for (let i = 0; i < korakov; i++) {
      for (let j = 0; j < 5; j++) s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 3, { ok: true, rezultat: "x" });
      zdaj += UTRIP_MS;
      t.mock.timers.tick(UTRIP_MS);
      await s.pocakaj();
      assert.equal(s.stanje().cakajocih, 0);
    }
    const m = path.join(d, MAPA_SLEDI);
    const vse = (await Promise.all((await readdir(m)).map((x) => readFile(path.join(m, x), "utf8")))).join("");
    const utripi = vse.split("\n").filter((v) => v.includes('"utrip"'));
    assert.ok(utripi.length >= NAJVEC_STARIH, `utripov ${utripi.length}`);
    const u = JSON.parse(utripi.at(-1)!) as Record<string, unknown>;
    assert.equal(u.rss, 111);
    assert.equal(u.heap, 22);
    assert.equal(typeof u.bajtov, "number");
    assert.ok((await readdir(m)).length > 1, "zamenjava se je zgodila");
    let bajtov = 0;
    for (const x of await readdir(m)) bajtov += (await lstat(path.join(m, x))).size;
    assert.ok(bajtov <= (NAJVEC_STARIH + 1) * meja, `sled ${bajtov} B`);
    assert.ok(s.stanje().utripTece);
    // mirovanje: brez dejanja vec kot MIRUJE_MS se utrip ustavi (ne pise v prazno)
    zdaj += MIRUJE_MS + UTRIP_MS;
    t.mock.timers.tick(UTRIP_MS);
    await s.pocakaj();
    assert.equal(s.stanje().utripTece, false);
    // naslednje dejanje ga znova zazene
    s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 3, { ok: true, rezultat: "x" });
    assert.ok(s.stanje().utripTece);
    s.ustavi();
    await s.pocakaj();
  });
});

describe("sled dejanj: utrip in hramba pri redki rabi", () => {
  it("6 h = natanko 36 utripov; z izklopom noben", async (t) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    for (const vklop of [true, false]) {
      const d = await mapa(t);
      let zdaj = 1_800_000_000_000;
      const s = ustvariSled(d, { ...odv(() => zdaj), vklopljeno: async () => vklop });
      for (let i = 0; i < 36; i++) {
        s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 3, { ok: true, rezultat: "x" });
        zdaj += UTRIP_MS;
        t.mock.timers.tick(UTRIP_MS);
        await s.pocakaj();
      }
      s.ustavi();
      assert.equal((await vrstice(d)).filter((v) => v.vrsta === "utrip").length, vklop ? 36 : 0);
    }
  });

  it("redka raba: datoteka pokriva najvec en dan in nobena vrstica ne prezivi 7 dni, tudi po ponovnem zagonu", async (t) => {
    const d = await mapa(t);
    let zdaj = 1_800_000_000_000;
    for (let dan = 0; dan < 20; dan++) {
      const s = ustvariSled(d, odv(() => zdaj)); // nov primerek = ponovni zagon
      s.zapisi(naloga, { ime: "beri", argumenti: {} }, "branje", false, 1, { ok: true, rezultat: "x" });
      await s.pocakaj();
      s.ustavi();
      const m = path.join(d, MAPA_SLEDI);
      const casi: number[] = [];
      for (const ime of await readdir(m)) for (const v of await vrstice(d, ime)) casi.push(Date.parse(String(v.ts)));
      assert.ok(Math.min(...casi) > zdaj - HRAMBA_SLEDI_MS, `dan ${dan}`);
      assert.equal(casi.length, Math.min(dan + 1, 7), `dan ${dan}: novejse od 7 dni ostanejo`);
      zdaj += DAN_SLEDI_MS;
    }
  });
});

describe("sled dejanj: kavelj v orkestratorju", () => {
  it("izvedeno orodje da eno vrstico (ime, razred, trajanje, izid) brez argumentov in izida", async (t) => {
    const d = await mapa(t);
    let i = 0;
    const koraki: RezultatOrodij[] = [
      { ok: true, besedilo: "", klici: [{ id: "k1", ime: "beri", argumenti: { pot: SKRIVNO } }], usage: { vhod: 10, izhod: 2, predpomnjeni: 0 }, razlogKonca: "orodje" },
      { ok: true, besedilo: "Koncano.", klici: [], usage: { vhod: 10, izhod: 2, predpomnjeni: 0 }, razlogKonca: "konec" },
    ];
    const klicModela: KlicModela = async () => koraki[Math.min(i++, koraki.length - 1)]!;
    const beri: OrodjeOrkestratorja = { razred: "branje", definicija: { ime: "beri", opis: "beri", parametri: { type: "object", properties: { pot: { type: "string" } } } }, izvedi: async () => ({ ok: true, rezultat: SKRIVNO }) };
    const o = ustvariOrkestrator(d, { oceni: null, ucenje: null, imaGeslo: async () => true, klicModela, orodja: [beri] });
    const s = await o.teci((await o.nova({ cilj: "Preberi." })).id);
    assert.equal(s.faza, "koncano", s.razlog ?? "");
    let v: Record<string, unknown>[] = [];
    for (let n = 0; n < 200 && !v.length; n++) {
      await new Promise((r) => setTimeout(r, 10));
      v = await vrstice(d);
    }
    assert.equal(v.length, 1);
    assert.equal(v[0]!.orodje, "beri");
    assert.equal(v[0]!.razred, "branje");
    assert.equal(v[0]!.izid, "ok");
    assert.equal(v[0]!.naloga, s.id);
    assert.equal(typeof v[0]!.ms, "number");
    assert.ok(!JSON.stringify(v).includes("GESLO"));
  });
});
