/**
 * F6: klop upravljanja racunalnika - deli z laznimi dejstvi in orodji (pravega zaslona ne odpre nobeden). Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import type { IzidOrodja } from "./orkestrator.ts";
import { NALOGE_KLOPI, NASLOV_OKNA_KLOPI, dejstvaIzProc, percentil, ppidIzStat, razlogZavrnitveKlopi, zazeniKlop, zazeniKlopZanke, type DejstvaZaslona } from "./klop-racunalnika.server.ts";
import { prepovedanoOkno } from "./upravljanje-zaslona.server.ts";
import { ZankaZaslona, type OdvisnostiZanke } from "./zanka-zaslona.server.ts";

const TU = path.dirname(fileURLToPath(import.meta.url));
const dobra = (o: Partial<DejstvaZaslona> & { env?: Record<string, string | undefined> } = {}): DejstvaZaslona => ({
  predniki: [500, 400, 300],
  xvfbStarsi: (z) => (z === ":168" ? [400] : []),
  ...o,
  env: { LINA_ZASLON_IZOLIRANO: "1", LINA_ZASLON_ZASLON: "168", DISPLAY: ":168", XDG_RUNTIME_DIR: "/home/x/.preizkus-zaslona/t.1/run", ...o.env },
});

describe("klop: zavrnitev pravega zaslona", () => {
  it("vsi pogoji izpolnjeni = sme teci", () => assert.equal(razlogZavrnitveKlopi(dobra()), null));
  it("vsak pogoj posebej zavrne", () => {
    const primeri: Array<[string, DejstvaZaslona]> = [
      ["izoliran", dobra({ env: { LINA_ZASLON_IZOLIRANO: undefined } })],
      ["10 ali vec", dobra({ env: { LINA_ZASLON_ZASLON: "0", DISPLAY: ":0" } })],
      ["10 ali vec", dobra({ env: { LINA_ZASLON_ZASLON: "1x" } })],
      ["10 ali vec", dobra({ env: { LINA_ZASLON_ZASLON: "07", DISPLAY: ":07" }, xvfbStarsi: () => [400] })],
      ["DISPLAY", dobra({ env: { DISPLAY: ":0" } })],
      ["DISPLAY", dobra({ env: { DISPLAY: ":168.0" } })],
      ["WAYLAND", dobra({ env: { WAYLAND_DISPLAY: "wayland-0" } })],
      ["XDG_RUNTIME_DIR", dobra({ env: { XDG_RUNTIME_DIR: "/run/user/1000" } })],
      ["XDG_RUNTIME_DIR", dobra({ env: { XDG_RUNTIME_DIR: undefined } })],
      ["ni zagnal", dobra({ xvfbStarsi: () => [] })],
      ["ni zagnal", dobra({ xvfbStarsi: () => [999] })],
      ["ni zagnal", dobra({ xvfbStarsi: () => [400, 999] })],
    ];
    for (const [del, d] of primeri) assert.match(razlogZavrnitveKlopi(d) ?? "SME", new RegExp(del), JSON.stringify(d.env));
  });

  it("PPID iz /proc/<pid>/stat tudi z oklepaji in presledki v imenu", () => {
    assert.equal(ppidIzStat("123 (Xvfb) S 77 123 123 0"), 77);
    assert.equal(ppidIzStat("123 (a) b) (c) R 88 1 1"), 88);
    assert.equal(ppidIzStat(""), null);
  });

  it("dejstva iz laznega /proc: Xvfb :N in njegov stars", async (t) => {
    const p = await mkdtemp(path.join(tmpdir(), "lina-proc-"));
    t.after(() => rm(p, { recursive: true, force: true }));
    const proc = async (pid: number, cmd: string[], ppid: number) => {
      await mkdir(path.join(p, String(pid)));
      await writeFile(path.join(p, String(pid), "cmdline"), `${cmd.join("\0")}\0`);
      await writeFile(path.join(p, String(pid), "stat"), `${pid} (${path.basename(cmd[0]!)}) S ${ppid} 1 1`);
    };
    await proc(70, ["/usr/bin/Xvfb", ":168", "-screen", "0"], 60);
    await proc(71, ["/usr/bin/Xvfb", ":169"], 61);
    await proc(72, ["/usr/bin/Xvfbx", ":168"], 62);
    await mkdir(path.join(p, "self"));
    const d = dejstvaIzProc({}, p);
    assert.deepEqual(d.xvfbStarsi(":168"), [60]);
    assert.deepEqual(d.xvfbStarsi(":170"), []);
    assert.equal(d.predniki[0], process.pid);
  });

  it("skripta na zaslonu pod 10 zavrne tek, preden kar koli zazene (:7 ne obstaja: okvara varovala ne sme zadeti pravega zaslona)", { skip: process.platform === "win32" }, () => {
    const skripta = path.join(TU, "..", "..", "..", "scripts", "lina-bench.mts");
    const r = spawnSync(process.execPath, ["--experimental-strip-types", skripta, "/nikamor/klop.json"], {
      env: { PATH: process.env.PATH, LINA_ZASLON_IZOLIRANO: "1", LINA_ZASLON_ZASLON: "7", DISPLAY: ":7", XDG_RUNTIME_DIR: "/run/user/1000" },
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(r.status, 3, r.stderr);
    assert.match(r.stderr, /ZAVRNJENO/);
  });
});

/** Lazna orodja z izidi v obliki pravih orodij upravljanja. */
function laznaOrodja(napacno?: string) {
  const klici: Array<{ ime: string; argumenti: Record<string, unknown>; potrjeno: boolean }> = [];
  const izvedi = async (ime: string, argumenti: Record<string, unknown>, potrjeno: boolean): Promise<IzidOrodja> => {
    klici.push({ ime, argumenti, potrjeno });
    if (ime === napacno) return { ok: false, napaka: "Elementa »skrivno« ni." };
    if (ime === "okno_v_ospredju_racunalnika") return { ok: true, rezultat: `Okno v ospredju: id 4194307, aplikacija »python3«, naslov »${NASLOV_OKNA_KLOPI}«.` };
    if (ime === "dovoli_okno_racunalnika") return { ok: true, rezultat: `Dovoljeno okno: »${NASLOV_OKNA_KLOPI}« (python3).` };
    if (ime === "drevo_okna_racunalnika") return { ok: true, rezultat: "[frame] ..." };
    if (ime === "najdi_v_oknu_racunalnika") return { ok: true, rezultat: `Najden: [push button] "${String(argumenti.ime ?? "polje")}" id=${klici.length} (1,2,3,4)` };
    if (ime === "dejanje_v_oknu_racunalnika") return { ok: true, rezultat: argumenti.dejanje === "klik" ? "Klik na [push button]" : "Vnos v [text]" };
    throw new Error("neznano orodje");
  };
  return { klici, izvedi };
}

describe("klop: tek in porocilo", () => {
  it("naslova okna klopi orodja upravljanja ne zavrnejo kot okno Line ali zasebno okno", () => {
    assert.equal(prepovedanoOkno("okno-atspi.py", NASLOV_OKNA_KLOPI), false);
    assert.equal(prepovedanoOkno("okno-atspi.py", "KLOP-LINA"), true);
  });

  it("stalni nabor: vse naloge uspejo, dejanja dobijo id iz prejsnjega koraka, potrditev samo pri dejanjih", async () => {
    const o = laznaOrodja();
    let t = 0;
    const p = await zazeniKlop(NALOGE_KLOPI, o.izvedi, () => (t += 7), () => 0);
    assert.deepEqual(p.naloge.map((n) => [n.ime, n.uspeh]), [["dovoli-okno", true], ["drevo-okna", true], ["klik-gumbov", true], ["vnos-v-polje", true]]);
    assert.equal(p.povzetek.dejanj, 11);
    assert.equal(p.povzetek.uspesnihDejanj, 11);
    assert.equal(p.povzetek.p50Ms, 7);
    assert.equal(o.klici[1]!.argumenti.okno, "4194307");
    const klik = o.klici.find((k) => k.ime === "dejanje_v_oknu_racunalnika")!;
    assert.equal(klik.argumenti.id, String(o.klici.indexOf(klik)));
    assert.deepEqual(o.klici.filter((k) => k.potrjeno).map((k) => k.ime), ["dovoli_okno_racunalnika", ...Array(4).fill("dejanje_v_oknu_racunalnika")]);
    assert.deepEqual(p.povzetek.poOrodju.dejanje_v_oknu_racunalnika, { n: 4, ok: 4, p50Ms: 7, p95Ms: 7 });
  });

  it("neuspel korak ustavi nalogo, ne teka; izjema orodja je neuspeh; porocilo brez vsebine izidov", async () => {
    const o = laznaOrodja("drevo_okna_racunalnika");
    const p = await zazeniKlop(NALOGE_KLOPI, o.izvedi);
    assert.deepEqual(p.naloge.map((n) => n.uspeh), [true, false, true, true]);
    const z = laznaOrodja();
    const p2 = await zazeniKlop([{ ime: "x", koraki: [{ orodje: "ni_ga", argumenti: () => ({}) }, { orodje: "drevo_okna_racunalnika", argumenti: () => ({}) }] }], z.izvedi);
    assert.deepEqual(p2.naloge[0]!.koraki.map((k) => [k.orodje, k.ok]), [["ni_ga", false]]);
    assert.ok(!JSON.stringify(p).includes("skrivno"));
    assert.ok(!JSON.stringify(p).includes(NASLOV_OKNA_KLOPI));
  });

  it("nepricakovan izid (ok, a brez ujemanja) je neuspeh", async () => {
    const p = await zazeniKlop(NALOGE_KLOPI.slice(0, 1), async () => ({ ok: true, rezultat: "nekaj drugega" }));
    assert.equal(p.naloge[0]!.uspeh, false);
  });

  it("percentil (najblizji rang)", () => {
    assert.equal(percentil([], 50), 0);
    assert.equal(percentil([5, 1, 3], 50), 3);
    assert.equal(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
    assert.equal(percentil([1, 2, 3, 4], 50), 2);
  });
});

describe("klop: naloga »zanka« (0.2.64)", () => {
  it("prava zanka z laznim modelom: vsak korak ima cas, faze in stevilo programov; lastnik potrdi sam; konec sele po vseh korakih", async () => {
    let t = 0;
    let programov = 0;
    const kliki: string[] = [];
    const odv: OdvisnostiZanke = {
      beriDrevo: async () => ((t += 100), (programov += 5), { okno: "K", kljuc: "1", elementi: [...Array.from({ length: 9 }, (_, i) => ({ id: `g${i}`, vloga: "push button", ime: `Gumb ${i + 1}`, obseg: [i, 0, 5, 5] as [number, number, number, number], polje: false })), { id: "s", vloga: "label", ime: `Klikov: ${kliki.length}`, obseg: null, polje: false }] }),
      model: async () => null,
      izvedi: async (k) => ((t += 40), programov++, kliki.push(k.vrsta === "klik" ? k.element.ime : k.vrsta), { ok: true, opis: "" }),
      nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {} }),
    };
    const p = await zazeniKlopZanke({ odv, ustvari: (o) => new ZankaZaslona(o), korakov: 3, procesi: () => programov, ura: () => t });
    assert.deepEqual(kliki, ["Gumb 1", "Gumb 2", "Gumb 3"]);
    assert.deepEqual([p.faza, p.izvedenih, p.koraki.length], ["koncano", 3, 3]);
    // korak = ponovno branje po potrditvi + dejanje + branje za naslednji korak
    assert.deepEqual(p.koraki[0], { ms: 240, procesov: 11, faze: { ...p.koraki[0]!.faze, branje: { n: 2, ms: 200 }, izvedba: { n: 1, ms: 40 } } });
    assert.deepEqual([p.povzetek.p50Ms, p.povzetek.procesovNaKorak, p.povzetek.faze.branje], [240, 11, { klicevNaKorak: 2, p50MsNaKorak: 200 }]);
  });
  it("neuspelo dejanje se ne steje kot izvedeno", async () => {
    const odv: OdvisnostiZanke = {
      beriDrevo: async () => ({ okno: "K", kljuc: "1", elementi: [{ id: "a", vloga: "push button", ime: "Gumb 1", obseg: null, polje: false }] }),
      model: async () => null, izvedi: async () => ({ ok: false, opis: "x" }),
      nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: {} }),
    };
    assert.equal((await zazeniKlopZanke({ odv, ustvari: (o) => new ZankaZaslona(o), korakov: 1 })).izvedenih, 0);
  });
});
