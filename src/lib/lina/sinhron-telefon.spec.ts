import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DATOTEKA_MAP, MEJA_ODGOVORA, MEJA_ODGOVORA_B, NapakaSinhron, izmenjajSinhron, preveriKlic, preveriZahtevo, type KlicSinhron, type ZahtevaSinhron } from "./sinhron-telefon.server.ts";
import { loadPravila } from "./pravila.server.ts";

const klic = (id: string, extra: Partial<KlicSinhron> = {}): KlicSinhron => ({
  id, casZacetka: 1000, stevilka: "+38640111222", trajanjeS: 42, nujno: false, povzetek: "Miha Horvat se oglasi.",
  nacin: "osebna", klicatelj: "Miha Horvat", podjetje: "", sporocilo: "Naj ga pokličete nazaj.", sporociloDobesedno: "pokličite me nazaj", brezSporocilaRazlog: "", ...extra,
});

// NALOGA-110: vitest po roku preizkusa telesa ne ustavi - zanka bi pisala naprej v mapo NASLEDNJEGA preizkusa (globalni dir) in rm bi
// padel z ENOTEMPTY. Vsaka asinhrona operacija preizkusa gre zato skozi sledi: po koncu preizkusa se ne zacne vec, afterEach pocaka vse
// zacete, sele nato rm.
let dir = "";
let konec = false;
const tece = new Set<Promise<unknown>>();
const sledi = <T>(zacni: () => Promise<T>): Promise<T> => {
  if (konec) throw new Error("preizkus je koncan (rok), nova operacija se ne zacne vec");
  const p = zacni();
  tece.add(p);
  p.then(() => tece.delete(p), () => tece.delete(p));
  return p;
};
const izmenjaj = (z: ZahtevaSinhron) => sledi(() => izmenjajSinhron(z, dir));
beforeEach(async () => { konec = false; dir = await mkdtemp(path.join(tmpdir(), "sinhron-")); });
// Mape zapiskov klicev (do 10 na krog, vsaka z dvema fsync) so stranski ucinek, ki ga preverjata naloga-17-klici-telefon.test.ts in
// naloga-17r2-sinhron.test.ts; preizkusa meje odgovora jih vnaprej oznacita kot obdelane ("" = mape ni), sicer pod obremenitvijo
// diska fsync, ne meja, odloci o roku 5 s (NALOGA-110).
const brezMap = (klici: KlicSinhron[]) => sledi(() => writeFile(path.join(dir, DATOTEKA_MAP), JSON.stringify(Object.fromEntries(klici.map((k) => [k.id, ""])))));
afterEach(async () => {
  konec = true;
  while (tece.size > 0) await Promise.allSettled([...tece]);
  await rm(dir, { recursive: true, force: true });
});

describe("sinhronizacija telefona", () => {
  it("brez dvojnikov in z revizijami", async () => {
    const a = await izmenjaj({ rev: 0, klici: [klic("klic-1"), klic("klic-1")], pogovor: [], navodila: null });
    expect(a.klici).toHaveLength(1);
    const b = await izmenjaj({ rev: a.rev, klici: [klic("klic-1")], pogovor: [], navodila: null });
    expect(b.klici).toHaveLength(0);
    expect(b.rev).toBe(a.rev);
    const c = await izmenjaj({ rev: 0, klici: [], pogovor: [], navodila: null });
    expect(c.klici.map((k) => k.id)).toEqual(["klic-1"]);
  });
  it("pogovor in navodila gredo na racunalnik", async () => {
    const o = await izmenjaj({ rev: 0, klici: [], pogovor: [{ vloga: "lastnik", besedilo: "Zdravo", cas: "2026-11-20T10:00:00.000Z" }], navodila: { besedilo: "Bodi kratka.", cas: 10 } });
    expect(o.pogovor).toHaveLength(1);
    expect((await sledi(() => loadPravila(dir))).navodila).toBe("Bodi kratka.");
    const drug = await izmenjaj({ rev: 0, klici: [], pogovor: [], navodila: null });
    expect(drug.navodila?.besedilo).toBe("Bodi kratka.");
  });
  it("novejsa navodila z istim besedilom premaknejo verzijo, starejsa se zavrnejo", async () => {
    await izmenjaj({ rev: 0, klici: [], pogovor: [], navodila: { besedilo: "A", cas: 10 } });
    const b = await izmenjaj({ rev: 0, klici: [], pogovor: [], navodila: { besedilo: "A", cas: 30 } });
    expect(b.navodila?.cas).toBe(30);
    await izmenjaj({ rev: 0, klici: [], pogovor: [], navodila: { besedilo: "B", cas: 20 } });
    expect((await sledi(() => loadPravila(dir))).navodila).toBe("A");
  });
  it("manjkajoc asistent.json se ob ponovnem poskusu popravi brez nove revizije", async () => {
    const a = await izmenjaj({ rev: 0, klici: [], pogovor: [{ vloga: "lastnik", besedilo: "Zdravo", cas: "2026-11-20T10:00:00.000Z" }], navodila: null });
    await sledi(() => rm(path.join(dir, "asistent.json"), { force: true }));
    const b = await izmenjaj({ rev: a.rev, klici: [], pogovor: [], navodila: null });
    expect(b.rev).toBe(a.rev);
    expect(JSON.parse(await sledi(() => readFile(path.join(dir, "asistent.json"), "utf8")))).toHaveLength(1);
  });
  it("omeji odgovor in pove, da je se vnosov", async () => {
    const klici = Array.from({ length: MEJA_ODGOVORA + 5 }, (_, i) => klic(`klic-${i}`));
    await brezMap(klici);
    const prvi = await izmenjaj({ rev: 0, klici: klici.slice(0, 250), pogovor: [], navodila: null });
    await izmenjaj({ rev: prvi.rev, klici: klici.slice(250), pogovor: [], navodila: null });
    let rev = 0; let skupaj = 0; let prvic = true;
    for (let krog = 0; krog < 50; krog++) {
      const o = await izmenjaj({ rev, klici: [], pogovor: [], navodila: null });
      expect(o.klici.length).toBeLessThanOrEqual(MEJA_ODGOVORA);
      if (prvic) { expect(o.ostane).toBe(true); prvic = false; }
      skupaj += o.klici.length; rev = o.rev;
      if (!o.ostane) break;
    }
    expect(skupaj).toBe(MEJA_ODGOVORA + 5);
  });
  it("odgovor nikoli ne preseze 64 KiB telefona", async () => {
    // NALOGA-110: 12 debelih klicev (~9,6 KB UTF-8, 2-bajtni znaki) = ~115 KB, dovolj za vec krogov; prej 120 klicev (1,15 MB, 120 map
    // zapiskov s fsync) je porabilo ~4 s od 5 s roka in pod obremenitvijo padlo.
    const debel = (i: number) => klic(`klic-${i}`, { sporociloDobesedno: "č".repeat(2900), povzetek: "š".repeat(1900) });
    const vsi = Array.from({ length: 12 }, (_, i) => debel(i));
    expect(Buffer.byteLength(JSON.stringify(vsi), "utf8")).toBeGreaterThan(64 * 1024);
    await brezMap(vsi);
    const vpis = await izmenjaj({ rev: 0, klici: vsi, pogovor: [], navodila: null });
    expect(Buffer.byteLength(JSON.stringify(vpis), "utf8")).toBeLessThan(64 * 1024);
    let rev = 0; let skupaj = 0; let krogov = 0;
    for (;;) {
      const o = await izmenjaj({ rev, klici: [], pogovor: [], navodila: null });
      expect(Buffer.byteLength(JSON.stringify(o), "utf8")).toBeLessThan(64 * 1024);
      skupaj += o.klici.length; rev = o.rev; krogov++;
      if (!o.ostane) break;
      expect(krogov).toBeLessThan(100);
    }
    expect(skupaj).toBe(12);
    expect(krogov).toBeGreaterThan(1);
    expect(MEJA_ODGOVORA_B).toBeLessThan(64 * 1024);
  });
  // NALOGA-110b (slepi pregled): brezMap je odvzel posredno pokritost meje map zapiskov na krog - tu neposredno, z 12 klici.
  it("en krog naredi najvec 10 map zapiskov, ostale naslednji", async () => {
    const mape = async () => Object.keys(JSON.parse(await sledi(() => readFile(path.join(dir, DATOTEKA_MAP), "utf8")))).length;
    const a = await izmenjaj({ rev: 0, klici: Array.from({ length: 12 }, (_, i) => klic(`klic-${i}`)), pogovor: [], navodila: null });
    expect(await mape()).toBe(10);
    await izmenjaj({ rev: a.rev, klici: [], pogovor: [], navodila: null });
    expect(await mape()).toBe(12);
  });
  it("zavrne neveljavne vnose", () => {
    expect(() => preveriKlic({ ...klic("a b") })).toThrow(NapakaSinhron);
    expect(() => preveriKlic({ ...klic("ok"), stevilka: "" })).toThrow(NapakaSinhron);
    expect(() => preveriZahtevo({ rev: -1 })).toThrow(NapakaSinhron);
    expect(() => preveriZahtevo({ klici: new Array(301).fill(klic("x")) })).toThrow(NapakaSinhron);
    expect(() => preveriKlic({ ...klic("ok"), povzetek: "\ud800" })).toThrow(NapakaSinhron);
    // en zastrupljen vnos ne zavrne cele zahteve
    const z = preveriZahtevo({ rev: 0, klici: [klic("dober-1"), { ...klic("slab"), povzetek: "x".repeat(5000) }, klic("dober-2")], pogovor: [{ vloga: "tuja", besedilo: "a", cas: "x" }] });
    expect(z.klici.map((k) => k.id)).toEqual(["dober-1", "dober-2"]);
    expect(z.pogovor).toHaveLength(0);
  });
  it("ponastavljeno stanje: nova epoha vrne vse, odgovor nosi epoho", async () => {
    const a = await izmenjaj({ rev: 0, klici: [klic("klic-1")], pogovor: [], navodila: null });
    expect(a.epoha).toMatch(/^[0-9a-f]{16}$/);
    const ista = await izmenjaj({ rev: a.rev, epoha: a.epoha, klici: [], pogovor: [], navodila: null });
    expect(ista.klici).toHaveLength(0);
    const druga = await izmenjaj({ rev: 999, epoha: "0123456789abcdef", klici: [], pogovor: [], navodila: null });
    expect(druga.klici.map((k) => k.id)).toEqual(["klic-1"]);
  });
  it("hkratna klica ne izgubita revizij", async () => {
    const [a, b] = await Promise.all([
      izmenjaj({ rev: 0, klici: [klic("klic-a")], pogovor: [], navodila: null }),
      izmenjaj({ rev: 0, klici: [klic("klic-b")], pogovor: [], navodila: null }),
    ]);
    const vsi = await izmenjaj({ rev: 0, klici: [], pogovor: [], navodila: null });
    expect(vsi.klici.map((k) => k.id).sort()).toEqual(["klic-a", "klic-b"]);
    expect(new Set([a.rev, b.rev]).size).toBe(2);
  });
});
