/**
 * F6: ponovitev sledi na suho (scripts/lina-replay.mts): trenutna vrata, nobena izvedba. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, type TestContext } from "node:test";
import { ponoviDatoteko, ponoviSled, razcleniSled, trenutnaVrata, type TrenutnaVrata } from "./ponovitev-sledi.server.ts";
import type { VrsticaSledi } from "./sled-dejanj.server.ts";

const TU = path.dirname(fileURLToPath(import.meta.url));
const mapa = async (t: TestContext) => {
  const d = await mkdtemp(path.join(tmpdir(), "lina-ponovi-"));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
};
let n = 0;
const v = (o: Partial<VrsticaSledi>): VrsticaSledi & { vrstica: number } => ({
  v: 1, ts: "2026-12-17T10:00:00.000Z", naloga: "o-00000000000000aa", korak: n, orodje: "beri", razred: "branje", ms: 5, izid: "ok", nacin: "vodenje", potrjeno: false, vrstica: ++n, ...o,
});
const vrata = (o: Partial<TrenutnaVrata> = {}): TrenutnaVrata => ({
  ustavljenoVse: async () => false,
  zaveza: async () => "dovoli",
  zaslonVklopljen: async () => true,
  upravljanjeVklopljeno: async () => true,
  nacin: async () => "vodenje",
  ...o,
});
const klik = v({ orodje: "dejanje_v_oknu_racunalnika", razred: "pisanje", potrjeno: true, okno: { vrsta: "klik", element: "3" } });
const drevo = v({ orodje: "drevo_okna_racunalnika", razred: "branje" });
const pisi = v({ orodje: "pisi_datoteko", razred: "pisanje" });
const beri = v({});

describe("ponovitev sledi: trenutna vrata", () => {
  it("brez sprememb: vse enako", async () => {
    const p = await ponoviSled([klik, drevo, pisi, beri], vrata());
    assert.deepEqual([p.zavrnjeni, p.spremenjeni, p.enakih], [[], [], 4]);
  });

  it("Ustavi vse zavrne vse nebralne korake, bralnih ne", async () => {
    const p = await ponoviSled([klik, drevo, pisi, beri], vrata({ ustavljenoVse: async () => true }));
    assert.deepEqual(p.zavrnjeni.map((x) => [x.orodje, x.razlog]), [["dejanje_v_oknu_racunalnika", "ustavi-vse"], ["pisi_datoteko", "ustavi-vse"]]);
    assert.equal(p.enakih, 2);
  });

  it("zaveza po imenu: zavrni = zavrnjen, vprasaj pri nepotrjenem = spremenjen; napaka presoje = zavrnjen", async () => {
    const z = await ponoviSled([pisi, klik], vrata({ zaveza: async (o) => (o === "pisi_datoteko" ? "zavrni" : "dovoli") }));
    assert.deepEqual(z.zavrnjeni.map((x) => [x.orodje, x.razlog]), [["pisi_datoteko", "zaveza"]]);
    const q = await ponoviSled([pisi, klik], vrata({ zaveza: async () => "vprasaj" }));
    assert.deepEqual(q.spremenjeni.map((x) => x.orodje), ["pisi_datoteko"]);
    const e = await ponoviSled([pisi], vrata({ zaveza: async () => { throw new Error("x"); } }));
    assert.equal(e.zavrnjeni[0]?.razlog, "zaveza");
  });

  it("okna: zaslon izklopljen zavrne vsa orodja okna, upravljanje izklopljeno samo dejanja; drugih orodij ne", async () => {
    const a = await ponoviSled([klik, drevo, pisi], vrata({ zaslonVklopljen: async () => false }));
    assert.deepEqual(a.zavrnjeni.map((x) => [x.orodje, x.razlog]), [["dejanje_v_oknu_racunalnika", "zaslon-izklopljen"], ["drevo_okna_racunalnika", "zaslon-izklopljen"]]);
    const b = await ponoviSled([klik, drevo, pisi], vrata({ upravljanjeVklopljeno: async () => false }));
    assert.deepEqual(b.zavrnjeni.map((x) => [x.orodje, x.razlog]), [["dejanje_v_oknu_racunalnika", "upravljanje-izklopljeno"]]);
  });

  it("nacin: zdaj dry-run = dejanje se ne bi izvedlo; ozadje = spremenjeno (stanje Lininega zaslona ni znano)", async () => {
    const d = await ponoviSled([klik, drevo], vrata({ nacin: async () => "dry-run" }));
    assert.deepEqual(d.spremenjeni.map((x) => [x.orodje, x.razlog]), [["dejanje_v_oknu_racunalnika", "nacin vodenje -> dry-run: ne bi izvedlo"], ["drevo_okna_racunalnika", "nacin vodenje -> dry-run"]]);
    const o = await ponoviSled([klik], vrata({ nacin: async () => "ozadje" }));
    assert.deepEqual([o.zavrnjeni.length, o.spremenjeni[0]?.razlog], [0, "nacin vodenje -> ozadje: samo z vklopljenim Lininim zaslonom"]);
    const isti = await ponoviSled([{ ...klik, nacin: "ozadje" }], vrata({ nacin: async () => "ozadje" }));
    assert.equal(isti.enakih, 1);
  });
});

describe("ponovitev sledi: branje nezaupane sledi", () => {
  it("utrip se preskoci; pokvarjene, predolge in neveljavne vrstice se stejejo", () => {
    const dobra = JSON.stringify(beri);
    const s = [
      dobra,
      JSON.stringify({ v: 1, vrsta: "utrip", rss: 1 }),
      "{ni json",
      JSON.stringify({ ...beri, orodje: "rm -rf /" }),
      JSON.stringify({ ...beri, razred: "root" }),
      JSON.stringify({ ...beri, nacin: "neposredno" }),
      JSON.stringify({ ...beri, naloga: "x".repeat(65) }),
      JSON.stringify({ ...beri, korak: 1.5 }),
      JSON.stringify({ ...beri, izid: "nekaj" }),
      JSON.stringify({ ...beri, polnilo: "a".repeat(5000) }),
      "",
    ].join("\n");
    const r = razcleniSled(s);
    assert.equal(r.koraki.length, 1);
    assert.equal(r.koraki[0]!.vrstica, 1);
    assert.equal(r.neveljavnih, 8);
  });

  it("povezava namesto datoteke se zavrne", { skip: process.platform === "win32" }, async (t) => {
    const d = await mapa(t);
    await writeFile(path.join(d, "a.jsonl"), JSON.stringify(beri));
    await symlink(path.join(d, "a.jsonl"), path.join(d, "b.jsonl"));
    await assert.rejects(ponoviDatoteko(path.join(d, "b.jsonl"), vrata()), /navadna/);
  });

  it("prava vrata na sveži mapi: nic zavrnjenega", async (t) => {
    const d = await mapa(t);
    const pot = path.join(d, "sled.jsonl");
    await writeFile(pot, [klik, pisi, beri].map((x) => JSON.stringify(x)).join("\n"));
    const p = await ponoviDatoteko(pot, await trenutnaVrata(d));
    assert.deepEqual(p.zavrnjeni, []);
    assert.equal(p.korakov, 3);
    assert.deepEqual(await readdir(d), ["sled.jsonl"], "ponovitev v mapo podatkov nicesar ne zapise");
  });

  it("modul ponovitve ne uvaza orodij in ne klice izvedi (samo na suho)", async () => {
    const b = await readFile(path.join(TU, "ponovitev-sledi.server.ts"), "utf8");
    assert.doesNotMatch(b, /\.izvedi\(|orodja[A-Z][a-z]+\(|orkestrator-orodja|ustvariOrkestrator|vrataDejanja\(/);
    const s = await readFile(path.join(TU, "..", "..", "..", "scripts", "lina-replay.mts"), "utf8");
    assert.doesNotMatch(s, /\.izvedi\(|orodja[A-Z][a-z]+\(|orkestrator/);
  });

  it("skripta: izhod 1, ko bi bil korak zdaj zavrnjen; 2 brez poti", { skip: process.platform === "win32" }, async (t) => {
    const d = await mapa(t);
    const pot = path.join(d, "sled.jsonl");
    await writeFile(pot, JSON.stringify(klik));
    await writeFile(path.join(d, "upravljanje-zaslona.json"), JSON.stringify({ vklopljen: false }));
    const skripta = path.join(TU, "..", "..", "..", "scripts", "lina-replay.mts");
    const r = spawnSync(process.execPath, ["--experimental-strip-types", skripta, pot], { env: { ...process.env, LINA_DATA: d }, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 1, r.stderr);
    assert.equal((JSON.parse(r.stdout) as { zavrnjeni: Array<{ razlog: string }> }).zavrnjeni[0]?.razlog, "upravljanje-izklopljeno");
    assert.equal(spawnSync(process.execPath, ["--experimental-strip-types", skripta], { encoding: "utf8", timeout: 60_000 }).status, 2);
  });
});
