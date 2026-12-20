/**
 * Stevec kod nalog na disku (lastnik 20. 12. 2026): koda se po ponovnem zagonu ali sesutju Line ne ponovi; pokvarjena ali nezapisljiva
 * datoteka ne vrne stevca na zacetek.
 */
import assert from "node:assert/strict";
import fs, { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, mock } from "node:test";
import { DATOTEKA_KOD, EPOHA_KOD_MS, stevecKod } from "./stevec-kod.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-kode-"));
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));
const mapa = () => mkdtempSync(path.join(KOREN, "m-"));
const naDisku = (root: string) => (JSON.parse(readFileSync(path.join(root, DATOTEKA_KOD), "utf8")) as { zadnja: number }).zadnja;
/** Ura preizkusa: sekunde od epohe kod. */
const ura = (s: number) => () => EPOHA_KOD_MS + s * 1000;

describe("stevec kod nalog", () => {
  it("nova mapa: 1, 2, 3; stevilka je na disku, PREDEN je izdana", () => {
    const root = mapa();
    const naslednja = stevecKod(root);
    assert.throws(() => readFileSync(path.join(root, DATOTEKA_KOD)), /ENOENT/, "brez naloge ni datoteke");
    for (const n of [1, 2, 3]) {
      assert.equal(naslednja(), n);
      assert.equal(naDisku(root), n);
    }
    assert.equal(readFileSync(path.join(root, DATOTEKA_KOD), "utf8").length < 40, true);
  });

  it("ponovni zagon in sesutje (brez urejenega konca): nov stevec nadaljuje za zadnjo izdano", () => {
    const root = mapa();
    const a = stevecKod(root);
    const izdane = [a(), a(), a()];
    const b = stevecKod(root); // nov zagon; `a` ni dobil priloznosti kaj shraniti ob koncu
    izdane.push(b(), b());
    const c = stevecKod(root);
    izdane.push(c());
    assert.deepEqual(izdane, [1, 2, 3, 4, 5, 6]);
    assert.equal(new Set(izdane).size, izdane.length);
  });

  it("mapa podatkov se ne obstaja: stevec jo ustvari (0700) in steje od 1", () => {
    const root = path.join(mapa(), "nova", "mapa");
    assert.equal(stevecKod(root)(), 1);
    assert.equal(naDisku(root), 1);
  });

  for (const [ime, vsebina] of [["pokvarjen JSON", "{pokvar"], ["prazna", ""], ["napacna oblika", '{"zadnja":"7"}'], ["negativna", '{"zadnja":-3}'], ["necela", '{"zadnja":1.5}'], ["prevelika", '{"zadnja":99999999999}'], ["seznam", "[5]"]] as const) {
    it(`pokvarjena datoteka (${ime}): stevec ne zacne znova pri 1, ampak pri stevilki iz ure, in jo zapise`, () => {
      const root = mapa();
      writeFileSync(path.join(root, DATOTEKA_KOD), vsebina);
      const naslednja = stevecKod(root, { zdaj: ura(30_000_000) });
      assert.equal(naslednja(), 30_000_000);
      assert.equal(naslednja(), 30_000_001, "naprej po vrsti, tudi ce ura stoji");
      assert.equal(naDisku(root), 30_000_001);
      assert.equal(stevecKod(root, { zdaj: ura(1) })(), 30_000_002, "po popravilu velja datoteka, ne ura");
    });
  }

  const BREZ_PISANJA = { skip: process.platform === "win32" || process.getuid?.() === 0 };
  /** Mapa med klicem ni zapisljiva (poln disk, samo za branje). */
  const zaprta = <T>(root: string, f: () => T): T => {
    chmodSync(root, 0o500);
    try {
      return f();
    } finally {
      chmodSync(root, 0o700);
    }
  };

  it("nezapisljiva mapa: kode ni (napaka), tudi iz ure ne; ko je mapa spet zapisljiva, stevec nadaljuje za zadnjo zapisano", BREZ_PISANJA, () => {
    const root = mapa();
    const a = stevecKod(root);
    assert.deepEqual([a(), a()], [1, 2]);
    let s = 30_000_000;
    const b = stevecKod(root, { zdaj: () => EPOHA_KOD_MS + s * 1000 });
    zaprta(root, () => {
      assert.throws(() => b(), /Kode naloge ni mogoče izdati/);
      s += 2;
      assert.throws(() => b(), /Kode naloge ni mogoče izdati/, "tudi v poznejsi sekundi ne");
      assert.throws(() => stevecKod(root, { zdaj: ura(1) })(), /Kode naloge ni mogoče izdati/, "ura pred vsem izdanim: ne 1");
      assert.equal(naDisku(root), 2, "datoteka je ostala stara");
    });
    assert.equal(b(), 3, "isti stevec po popravilu mape");
    assert.equal(stevecKod(root)(), 4);
  });

  it("nezapisana koda ne obstaja: po pokvarjeni datoteki in zagonu z nezapisljivo mapo poznejsi zagoni ne ponovijo nobene izdane kode", BREZ_PISANJA, () => {
    const root = mapa();
    writeFileSync(path.join(root, DATOTEKA_KOD), "{pokvar");
    const S = 1_000_000;
    const izdane = [stevecKod(root, { zdaj: ura(S) })()];
    assert.deepEqual(izdane, [S]);
    // nov zagon 10 s pozneje, mapa nezapisljiva: prej je sla ven S + 10 brez zapisa in jo je naslednji zagon dohitel
    zaprta(root, () => {
      try { izdane.push(stevecKod(root, { zdaj: ura(S + 10) })()); } catch { /* kode ni */ }
    });
    const c = stevecKod(root, { zdaj: ura(S + 11) });
    for (let i = 0; i < 12; i++) izdane.push(c());
    assert.equal(new Set(izdane).size, izdane.length, `ponovljena koda: ${izdane.join(", ")}`);
  });

  it("dva zagona z nezapisljivo mapo v isti sekundi ne izdata iste kode", BREZ_PISANJA, () => {
    const root = mapa();
    const izdane: number[] = [];
    zaprta(root, () => {
      for (let zagon = 0; zagon < 2; zagon++) {
        try { izdane.push(stevecKod(root, { zdaj: ura(5000) })()); } catch { /* kode ni */ }
      }
    });
    assert.equal(new Set(izdane).size, izdane.length, `ponovljena koda: ${izdane.join(", ")}`);
  });

  it("neberljiva datoteka (ni ENOENT): kot pokvarjena", BREZ_PISANJA, () => {
    const root = mapa();
    writeFileSync(path.join(root, DATOTEKA_KOD), '{"zadnja":5}');
    chmodSync(path.join(root, DATOTEKA_KOD), 0o000);
    assert.equal(stevecKod(root, { zdaj: ura(30_000_000) })(), 30_000_000);
  });

  // Pregled 20. 12. 2026 (najdba 8): pokvarjena datoteka IN ura pred epoho je prej dala 1 (ponovljena N-0001).
  it("pokvarjena datoteka in ura pred 1. 1. 2026 (ali neveljavna): kode ni, nic se ne zapise; s pravilno uro stevec dela", () => {
    for (const zdaj of [() => EPOHA_KOD_MS - 5000, () => EPOHA_KOD_MS, () => EPOHA_KOD_MS + 999, () => 0, () => NaN]) {
      const root = mapa();
      writeFileSync(path.join(root, DATOTEKA_KOD), "x");
      const naslednja = stevecKod(root, { zdaj });
      assert.throws(() => naslednja(), /Kode naloge ni mogoče izdati: datoteka števca kod je pokvarjena, ura računalnika pa je pred 1\. 1\. 2026/, String(zdaj()));
      assert.throws(() => naslednja(), /Kode naloge ni mogoče izdati/, "tudi drugic ne");
      assert.deepEqual([readFileSync(path.join(root, DATOTEKA_KOD), "utf8"), readdirSync(root)], ["x", [DATOTEKA_KOD]], "datoteka je ostala, zacasne ni");
      assert.equal(stevecKod(root, { zdaj: ura(30_000_000) })(), 30_000_000, "s pravilno uro");
    }
    // nova mapa (datoteke ni) ure ne potrebuje
    assert.equal(stevecKod(mapa(), { zdaj: () => 0 })(), 1);
  });

  // Pregled 20. 12. 2026 (najdba 2): zacasna datoteka z nakljucnim imenom in O_EXCL, fsync mape po rename.
  it("zacasna datoteka: predvidljivo ime s simbolno povezavo ne prepise tuje datoteke; koncna datoteka je 0600, zacasne ne ostane", { skip: process.platform === "win32" }, () => {
    const root = mapa();
    const zrtev = path.join(mapa(), "tuja-datoteka");
    writeFileSync(zrtev, "TUJE");
    // prej: `${pot}.${pid}.tmp`, odprto z "w" (sledi povezavi in prepise cilj)
    symlinkSync(zrtev, path.join(root, `${DATOTEKA_KOD}.${process.pid}.tmp`));
    assert.equal(stevecKod(root)(), 1);
    assert.equal(readFileSync(zrtev, "utf8"), "TUJE", "tuja datoteka je nedotaknjena");
    assert.equal(naDisku(root), 1);
    assert.equal(statSync(path.join(root, DATOTEKA_KOD)).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(root).sort(), [DATOTEKA_KOD, `${DATOTEKA_KOD}.${process.pid}.tmp`].sort(), "ostane samo podtaknjena povezava");
  });

  it("rename ne uspe (na mestu datoteke je mapa): kode ni in zacasna datoteka je pobrisana", () => {
    const root = mapa();
    mkdirSync(path.join(root, DATOTEKA_KOD));
    writeFileSync(path.join(root, DATOTEKA_KOD, "x"), "");
    assert.throws(() => stevecKod(root, { zdaj: ura(30_000_000) })(), /Kode naloge ni mogoče izdati/);
    assert.deepEqual(readdirSync(root), [DATOTEKA_KOD]);
  });

  /** Sledi klicem fs modula stevca (vgrajeni modul: zamenjava velja tudi za poimenovane uvoze po syncBuiltinESMExports). */
  function sFs<T>(root: string, fsyncMape: (() => void) | null, f: (dogodki: string[]) => T): T {
    const dogodki: string[] = [];
    const odprte = new Map<number, string>();
    const kaj = (p: unknown) => (String(p) === root ? "MAPA" : String(p).endsWith(".tmp") ? "TMP" : path.basename(String(p)));
    const { openSync, fsyncSync, renameSync } = fs;
    mock.method(fs, "openSync", (p: fs.PathLike, zastavice: fs.OpenMode, nacin?: fs.Mode) => {
      const fd = openSync(p, zastavice, nacin);
      odprte.set(fd, kaj(p));
      dogodki.push(`open ${kaj(p)} ${zastavice}${nacin === undefined ? "" : ` ${nacin.toString(8)}`}`);
      return fd;
    });
    mock.method(fs, "fsyncSync", (fd: number) => {
      dogodki.push(`fsync ${odprte.get(fd)}`);
      if (odprte.get(fd) === "MAPA" && fsyncMape) return fsyncMape();
      return fsyncSync(fd);
    });
    mock.method(fs, "renameSync", (a: fs.PathLike, b: fs.PathLike) => {
      dogodki.push(`rename ${kaj(a)} ${kaj(b)}`);
      return renameSync(a, b);
    });
    syncBuiltinESMExports();
    try {
      return f(dogodki);
    } finally {
      mock.restoreAll();
      syncBuiltinESMExports();
    }
  }
  const napaka = (code: string) => () => { throw Object.assign(new Error(code), { code }); };

  it("zapis: zacasna datoteka wx 0600 z nakljucnim imenom, fsync, rename, nato fsync MAPE; vse pred izdajo kode", () => {
    const root = mapa();
    const naslednja = stevecKod(root);
    sFs(root, null, (dogodki) => {
      assert.equal(naslednja(), 1);
      assert.deepEqual(dogodki, ["open TMP wx 600", "fsync TMP", `rename TMP ${DATOTEKA_KOD}`, "open MAPA r", "fsync MAPA"]);
    });
    // ime zacasne datoteke ni predvidljivo (ne pid): dve zaporedni imeni sta razlicni
    const imena: string[] = [];
    const { openSync } = fs;
    mock.method(fs, "openSync", (p: fs.PathLike, z: fs.OpenMode, n?: fs.Mode) => { if (String(p).endsWith(".tmp")) imena.push(path.basename(String(p))); return openSync(p, z, n); });
    syncBuiltinESMExports();
    try { naslednja(); naslednja(); } finally { mock.restoreAll(); syncBuiltinESMExports(); }
    assert.equal(new Set(imena).size, 2);
    for (const i of imena) assert.match(i, /^zanka-kode\.json\.[0-9a-f]{16}\.tmp$/);
  });

  it("fsync mape: nepodprt (EINVAL, EPERM) ni napaka; prava napaka (EIO) = kode ni, naslednji klic stevilke ne preskoci v ponovitev", () => {
    for (const koda of ["EINVAL", "EPERM"]) {
      const root = mapa();
      assert.equal(sFs(root, napaka(koda), () => stevecKod(root)()), 1, koda);
      assert.equal(naDisku(root), 1);
    }
    const root = mapa();
    const naslednja = stevecKod(root);
    assert.equal(naslednja(), 1);
    sFs(root, napaka("EIO"), () => assert.throws(() => naslednja(), /Kode naloge ni mogoče izdati/));
    assert.equal(naslednja(), 2, "neizdana stevilka se izda ob naslednjem uspelem zapisu");
    assert.equal(stevecKod(root)(), 3);
    assert.deepEqual(readdirSync(root), [DATOTEKA_KOD]);
  });

  it("stevilka iz ure ima najvec 10 stevk", () => {
    const root2 = mapa();
    writeFileSync(path.join(root2, DATOTEKA_KOD), "x");
    assert.ok(String(stevecKod(root2, { zdaj: () => Date.UTC(2300, 0, 1) })()).length <= 10);
    assert.ok(String(stevecKod(mapa(), {})()).length <= 10);
  });

  it("ime datoteke ni med varovanimi shrambami in v njej ni nicesar razen stevilke", () => {
    assert.equal(DATOTEKA_KOD, "zanka-kode.json");
    const root = mapa();
    stevecKod(root)();
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, DATOTEKA_KOD), "utf8")), { zadnja: 1 });
  });
});
