/**
 * Orodje pozeni_skripto na pravem bwrap v začasnem domu (nikoli na lastnikovem). Vsak preizkus ima svoje mape; imena oseb so izmišljena.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import type { OrodjeOrkestratorja } from "./orkestrator.ts";
import { ROK_CAKANJA_PREIZKUSA_MS } from "./preizkus-cakanje.ts";
import { samoLinux } from "./preizkus-platforma.ts";
import type { OdvisnostiSkript } from "./skripta-orodje.server.ts";

const SAMO = { skip: samoLinux("skripte tečejo v peskovniku bwrap") };
const pravi = process.env.HOME;
const osnova = realpathSync(await mkdtemp(path.join(tmpdir(), "lina-skripta-")));
process.env.HOME = path.join(osnova, "zagon");
const { najdiNaPoti, podpisSeznama } = await import("./claude-naloge.server.ts");
const { orodjaLine } = await import("./orkestrator-orodja.server.ts");
const { preveriArgumente } = await import("./orkestrator.ts");
const { jeZankaNalogeVTeku, ustvariOrkestrator } = await import("./orkestrator.server.ts");
const { oblikujPredogledDejanja } = await import("./openbot/standing-rules.ts");
const { odgovoriNaVprasanje, stanjeVprasanjZaRoot } = await import("./vprasanja-agentov.server.ts");
const { predogledVnosa } = await import("./vprasanja-agentov.ts");
const { kopijaPredPrepisom, NAJVEC_MLADIH, seznamKopij } = await import("./kopije-prepisov.server.ts");
const { sklopiNaloge } = await import("./premiki.server.ts");
const { ustaviVseZNaprave } = await import("./ustavi-vse.server.ts");
const { orodjaSkript } = await import("./skripta-orodje.server.ts");

let st = 0;
let dom = "", root = "", mapa = "", lina = "";
let orodje: OrodjeOrkestratorja;

const dovoli = async (mape: string[], prepovedane: string[] = []) =>
  writeFile(path.join(root, "claude-naloge.json"), JSON.stringify({
    mape, podpisMap: await podpisSeznama(root, "mape", mape), prepovedane, podpisPrepovedanih: await podpisSeznama(root, "prepovedane", prepovedane),
  }));

beforeEach(async () => {
  dom = path.join(osnova, `dom${++st}`);
  root = path.join(dom, ".local", "share", "lina");
  mapa = path.join(dom, "Dokumenti");
  lina = path.join(dom, "Lina-naloge", "naloga");
  for (const m of [root, mapa, lina]) await mkdir(m, { recursive: true });
  process.env.HOME = dom;
  await dovoli([mapa]);
  orodje = orodjaLine(root).find((x) => x.definicija.ime === "pozeni_skripto")!;
});
afterEach(async () => {
  // vaja se pospravi po vsakem izidu
  const ostalo = () => (existsSync(path.join(root, "vaja-skript")) ? readdirSync(path.join(root, "vaja-skript")) : []).filter((x) => !x.startsWith("videna-"));
  // na obremenjenem disku se pospravljanje lahko konča šele po odgovoru
  await pocakaj(() => !ostalo().length).catch(() => assert.deepEqual(ostalo(), []));
});
after(async () => {
  process.env.HOME = pravi;
  await rm(osnova, { recursive: true, force: true });
});

const k = (dod: { signal?: AbortSignal; klicId?: string; obvesti?: (b: string) => void } = {}) => ({ nalogaId: "naloga-1", klicId: dod.klicId ?? `klic-${randomBytes(4).toString("hex")}`, signal: dod.signal ?? new AbortController().signal, ...(dod.obvesti ? { obvesti: dod.obvesti } : {}) });
/** Skripta v Linini mapi (kot jo zapiše zapisi_datoteko) in njen zagon; besedilo izida ne glede na uspeh. */
async function pozeni(vsebina: string, a: Record<string, unknown> = {}, o: { ime?: string; v?: string; kont?: ReturnType<typeof k>; orodje?: OrodjeOrkestratorja } = {}): Promise<{ ok: boolean; b: string }> {
  const pot = path.join(o.v ?? lina, o.ime ?? "skripta.py");
  await writeFile(pot, vsebina);
  return izid(await (o.orodje ?? orodje).izvedi({ pot, ...a }, o.kont ?? k()));
}
const izid = (r: Awaited<ReturnType<OrodjeOrkestratorja["izvedi"]>>): { ok: boolean; b: string } => {
  assert.ok("ok" in r);
  return r.ok ? { ok: true, b: r.rezultat } : { ok: false, b: r.napaka };
};
/** Orodje z nadomestnimi mejami: pot sme biti vsaka v začasnem domu. */
const zMejami = (odv: OdvisnostiSkript, modul = orodjaSkript) =>
  modul(root, async (_r, p) => ({ pot: String(p) }), { skrivnostno: /\.key$/, smePremik: async (p) => ({ pot: p }), ...odv })[0]!;
const beri = (...d: string[]) => readFile(path.join(mapa, ...d), "utf8");
const pisi = async (vsebina: string | Buffer, ...d: string[]) => {
  const p = path.join(mapa, ...d);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, vsebina);
  return p;
};
const drevo = async (m: string): Promise<string[]> => (await readdir(m, { recursive: true })).sort();
const [MB, GB] = [1024 ** 2, 1024 ** 3];
const PY = "import os, sys, shutil, time, csv\nfrom pathlib import Path\n";
/** Neodvisno od preverbe v modulu: če ta obsega po krivem ne najde, preizkusi obsega padejo in se ne preskočijo. */
const Z_OBSEGOM = { skip: spawnSync("systemd-run", ["--user", "--scope", "--quiet", "--collect", "-p", "MemoryMax=100M", "true"]).status === 0 ? false : "systemd-run --user --scope tu ni na voljo" };
const pocakaj = async (pogoj: () => boolean) => {
  for (let i = 0; i < 300 && !pogoj(); i++) await new Promise((x) => setTimeout(x, 100));
  assert.ok(pogoj(), String(pogoj));
};

/** Zavrnjena skripta (npr. poln disk) znaka nikoli ne naredi: preizkus mora pasti z razlogom, ne obstati. */
async function zagnana(tek: Promise<unknown>, znak: string): Promise<void> {
  let konec = false;
  const naKoncu = () => { konec = true; };
  void tek.then(naKoncu, naKoncu);
  while (!konec && !existsSync(znak)) await new Promise((r) => setTimeout(r, 20));
  if (!existsSync(znak)) assert.fail(`skripta se ni zagnala: ${JSON.stringify(await tek)}`);
}

describe("pozeni_skripto: običajna naročila v celoti", SAMO, () => {
  it("preimenuje 300 slik po datumu, brez kopiranja (isti inode) in brez izgube", async () => {
    const m = path.join(mapa, "Slike");
    await mkdir(m);
    const prej = new Map<string, bigint>();
    for (let i = 0; i < 300; i++) {
      const p = path.join(m, `IMG_${String(i).padStart(4, "0")}.jpg`);
      await writeFile(p, `slika ${i}`);
      const cas = Date.UTC(2024, 0, 1 + (i % 28), 10, 0, i % 60) / 1000;
      await utimes(p, cas, cas);
      prej.set(`slika ${i}`, (await lstat(p, { bigint: true })).ino);
    }
    const r = await pozeni(`${PY}
from datetime import datetime, timezone
m = Path(sys.argv[1])
for i, p in enumerate(sorted(m.iterdir())):
    d = datetime.fromtimestamp(p.stat().st_mtime, timezone.utc)
    p.rename(m / f"{d:%Y-%m-%d}_{i:03}.jpg")
print("preimenovano")`, { argumenti: [m], spreminja: [m] });
    assert.ok(r.ok, r.b);
    assert.match(r.b, /izhodno kodo 0/);
    assert.match(r.b, /preimenovanih ali premaknjenih 300/);
    assert.match(r.b, /preimenovano/);
    const imena = await readdir(m);
    assert.equal(imena.length, 300);
    for (const ime of imena) {
      assert.match(ime, /^2024-01-\d\d_\d{3}\.jpg$/);
      const p = path.join(m, ime);
      assert.equal((await lstat(p, { bigint: true })).ino, prej.get(await readFile(p, "utf8")));
    }
    // vsi premiki so v dnevniku premikov
    assert.equal((await sklopiNaloge(root, "naloga-1")).flatMap((s) => s.pari).filter((p) => p.stanje === "premaknjen").length, 300);
  });

  it("sešteje zneske iz petih CSV v novo tabelo v mapi, ki je še ni (znotraj brane mape)", async () => {
    for (let i = 1; i <= 5; i++) await pisi(`oseba,znesek\nAna,${i}.50\nDavid,${i * 10}\n`, "Racuni", `racun${i}.csv`);
    const [vir, cilj] = [path.join(mapa, "Racuni"), path.join(mapa, "Racuni", "Povzetek")];
    const r = await pozeni(`${PY}
vir, cilj = Path(sys.argv[1]), Path(sys.argv[2])
cilj.mkdir(parents=True, exist_ok=True)
v = {}
for f in sorted(vir.glob("*.csv")):
    for x in csv.DictReader(f.open()):
        v[x["oseba"]] = v.get(x["oseba"], 0) + float(x["znesek"])
with open(cilj / "sestevek.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["oseba", "skupaj"]); w.writerows(sorted(v.items()))`, { argumenti: [vir, cilj], bere: [vir], ustvarja: [cilj] });
    assert.ok(r.ok, r.b);
    assert.equal(await beri("Racuni", "Povzetek", "sestevek.csv"), "oseba,skupaj\r\nAna,17.5\r\nDavid,150.0\r\n");
    assert.match(r.b, /novih datotek 1, .*novih map 1/);
    assert.ok(r.b.includes(path.join(cilj, "sestevek.csv")));
    assert.equal((await readdir(vir)).length, 6);
  });

  it("združi CSV v novo datoteko v obstoječi mapi", async () => {
    await pisi("a;b\n1;2\n", "jan.csv");
    await pisi("a;b\n3;4\n", "feb.csv");
    const r = await pozeni(`${PY}
m = Path(sys.argv[1])
vrste = [f.read_text().splitlines() for f in sorted(m.glob("*.csv"))]
(m / "skupaj.csv").write_text("\\n".join([vrste[0][0]] + [v for x in vrste for v in x[1:]]) + "\\n")`, { argumenti: [mapa], ustvarja: [mapa] });
    assert.ok(r.ok, r.b);
    assert.equal(await beri("skupaj.csv"), "a;b\n3;4\n1;2\n");
  });

  it("razvrsti datoteke v podmape po vrsti (shutil.move)", async () => {
    for (const x of ["a.pdf", "b.pdf", "c.jpg", "d.txt"]) await pisi(x, "Prenosi", x);
    const m = path.join(mapa, "Prenosi");
    const r = await pozeni(`${PY}
m = Path(sys.argv[1])
for p in [x for x in m.iterdir() if x.is_file()]:
    c = m / p.suffix[1:].upper(); c.mkdir(exist_ok=True); shutil.move(str(p), str(c / p.name))`, { argumenti: [m], spreminja: [m] });
    assert.ok(r.ok, r.b);
    assert.deepEqual(await drevo(m), ["JPG", "JPG/c.jpg", "PDF", "PDF/a.pdf", "PDF/b.pdf", "TXT", "TXT/d.txt"]);
    assert.match(r.b, /preimenovanih ali premaknjenih 4, novih map 3/);
  });

  it("popravi končnice; zasedeno ime ostane, kakršno je", async () => {
    for (const x of ["A.JPG", "b.jpeg", "c.jpg"]) await pisi(x, "S", x);
    const m = path.join(mapa, "S");
    const r = await pozeni(`for f in "$1"/*; do n="\${f%.*}.jpg"; [ "$f" = "$n" ] || mv -n "$f" "$n"; done; ls "$1"`, { argumenti: [m], spreminja: [m] }, { ime: "koncnice.sh" });
    assert.ok(r.ok, r.b);
    assert.deepEqual(await drevo(m), ["A.jpg", "b.jpg", "c.jpg"]);
    assert.equal(await beri("S", "b.jpg"), "b.jpeg");
  });

  it("izpiše velikosti map brez spremembe (Node, samo branje)", async () => {
    await pisi("x".repeat(1000), "Velika", "a.txt");
    await pisi("x".repeat(10), "Mala", "b.txt");
    const r = await pozeni(`const fs=require("fs"),p=require("path");for(const d of fs.readdirSync(process.argv[2],{withFileTypes:true}))if(d.isDirectory())console.log(d.name,fs.readdirSync(p.join(process.argv[2],d.name)).reduce((v,f)=>v+fs.statSync(p.join(process.argv[2],d.name,f)).size,0))`,
      { argumenti: [mapa], bere: [mapa] }, { ime: "velikosti.js" });
    assert.ok(r.ok, r.b);
    assert.match(r.b, /Mala 10\nVelika 1000/);
    assert.match(r.b, /[Nn]obena datoteka ni spremenjena/);
  });
});

describe("pozeni_skripto: nič lastnikovega se ne izgubi", SAMO, () => {
  it("sprememba vsebine: kopija pred prepisom, pravice in imena ostanejo", async () => {
    const p = await pisi("ime: stara\n", "nastavitve.txt");
    await chmod(p, 0o640);
    const r = await pozeni(`${PY}p = Path(sys.argv[1]); p.write_text(p.read_text().replace("stara", "nova"))`, { argumenti: [p], spreminja: [p] });
    assert.ok(r.ok, r.b);
    assert.equal(await beri("nastavitve.txt"), "ime: nova\n");
    assert.equal((await lstat(p)).mode & 0o777, 0o640);
    const [kopija] = await seznamKopij(root);
    assert.equal(kopija?.pot, p);
    assert.equal(await readFile(path.join(root, "kopije-prepisov", `${kopija!.id}.kopija`), "utf8"), "ime: stara\n");
    assert.match(r.b, /spremenjenih 1/);
    assert.deepEqual(await readdir(mapa), ["nastavitve.txt"]);
  });

  it("atomarni zapis skripte (začasna datoteka in os.replace) je sprememba s kopijo; sosednje datoteke niso vidne", async () => {
    const p = await pisi("1\n", "stevec.txt");
    await pisi("zasebno", "sosednja.txt");
    const r = await pozeni(`${PY}p = sys.argv[1]
print(sorted(os.listdir(os.path.dirname(p))))
open(p + ".tmp", "w").write("2\\n"); os.replace(p + ".tmp", p)`, { argumenti: [p], spreminja: [p] });
    assert.ok(r.ok, r.b);
    assert.match(r.b, /\['stevec\.txt'\]/);
    assert.equal(await beri("stevec.txt"), "2\n");
    assert.equal((await seznamKopij(root)).length, 1);
    assert.deepEqual((await readdir(mapa)).sort(), ["sosednja.txt", "stevec.txt"]);
  });

  it("sprememba obstoječe datoteke samo z ustvarja ali bere ni prenesena in izid to pove", async () => {
    const p = await pisi("izvirnik", "a.txt");
    const r = await pozeni(`${PY}Path(sys.argv[1]).write_text("prepisano"); print("urejeno")`, { argumenti: [p], ustvarja: [mapa] });
    assert.ok(!r.ok, r.b);
    assert.match(r.b, /NI preneseno/);
    assert.ok(r.b.includes(p));
    assert.equal(await beri("a.txt"), "izvirnik");
    const b = await pozeni(`${PY}Path(sys.argv[1]).write_text("prepisano")`, { argumenti: [p], bere: [mapa] });
    assert.ok(!b.ok);
    assert.match(b.b, /izhodna koda 1/);
    assert.match(b.b, /Read-only file system/);
    assert.equal(await beri("a.txt"), "izvirnik");
  });

  it("brisanje se nikoli ne izvede: našteto in napotilo, naj vpraša lastnika", async () => {
    for (const x of ["a.txt", "b.txt", "M/c.txt"]) await pisi(x, ...x.split("/"));
    const r = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "a.txt").unlink(); shutil.rmtree(m / "M"); print("pobrisano")`, { argumenti: [mapa], spreminja: [mapa] });
    assert.deepEqual(await drevo(mapa), ["M", "M/c.txt", "a.txt", "b.txt"]);
    assert.match(r.b, /NIČ ni izbrisano/);
    assert.match(r.b, /vprašaj lastnika/);
    for (const x of ["a.txt", "M/c.txt"]) assert.ok(r.b.includes(path.join(mapa, x)), x);
    assert.ok(!r.b.includes(path.join(mapa, "b.txt")));
  });

  it("izhodna koda ni 0: nič ni preneseno, tudi že narejeno ne", async () => {
    await pisi("a", "a.txt");
    const r = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "a.txt").rename(m / "b.txt"); (m / "nova.txt").write_text("x"); sys.exit(3)`, { argumenti: [mapa], spreminja: [mapa] });
    assert.ok(!r.ok);
    assert.match(r.b, /izhodna koda 3/);
    assert.match(r.b, /ni preneseno NIČ/);
    assert.deepEqual(await readdir(mapa), ["a.txt"]);
  });

  it("izvirnik ali cilj, ki ju lastnik spremeni med tekom, ostaneta njegova; drugo je preneseno in izid pove oboje", async () => {
    const [a, b] = [await pisi("a", "a.txt"), await pisi("b", "b.txt")];
    const znak = path.join(lina, "teče");
    const tek = pozeni(`${PY}m = Path(sys.argv[1])
Path(sys.argv[2]).write_text("1")
time.sleep(1.5)
(m / "a.txt").write_text("skripta"); (m / "b.txt").write_text("skripta"); (m / "nova.txt").write_text("skripta")`, { argumenti: [mapa, znak], spreminja: [mapa] });
    await zagnana(tek, znak);
    await writeFile(a, "lastnik");
    await writeFile(path.join(mapa, "nova.txt"), "lastnik");
    const r = await tek;
    assert.ok(!r.ok);
    assert.match(r.b, /DELNO/);
    assert.equal(await beri("a.txt"), "lastnik");
    assert.equal(await beri("nova.txt"), "lastnik");
    assert.equal(await beri("b.txt"), "skripta");
    for (const p of [a, path.join(mapa, "nova.txt"), b]) assert.ok(r.b.includes(p));
    assert.deepEqual((await readdir(mapa)).sort(), ["a.txt", "b.txt", "nova.txt"]);
  });

  it("verige in zamenjave imen (premik za eno mesto, a in b zamenjana) ohranijo vsako vsebino", async () => {
    for (let i = 1; i <= 4; i++) await pisi(`v${i}`, "V", `${i}.txt`);
    await pisi("A", "V", "a.txt");
    await pisi("B", "V", "b.txt");
    const m = path.join(mapa, "V");
    const r = await pozeni(`${PY}m = Path(sys.argv[1])
for i in (4, 3, 2, 1): (m / f"{i}.txt").rename(m / f"{i + 1}.txt")
(m / "a.txt").rename(m / "t"); (m / "b.txt").rename(m / "a.txt"); (m / "t").rename(m / "b.txt")`, { argumenti: [m], spreminja: [m] });
    assert.ok(r.ok, r.b);
    assert.deepEqual(await drevo(m), ["2.txt", "3.txt", "4.txt", "5.txt", "a.txt", "b.txt"]);
    for (let i = 1; i <= 4; i++) assert.equal(await beri("V", `${i + 1}.txt`), `v${i}`);
    assert.deepEqual([await beri("V", "a.txt"), await beri("V", "b.txt")], ["B", "A"]);
    assert.match(r.b, /preimenovanih ali premaknjenih 6/);
    assert.equal((await seznamKopij(root)).length, 0);
  });

  it("premik med dvema mapama (kopija in izbris v vaji) je premik izvirnika", async () => {
    const p = await pisi("vsebina", "Vir", "a.txt");
    await mkdir(path.join(mapa, "Cilj"));
    const ino = (await lstat(p)).ino;
    const [vir, cilj] = [path.join(mapa, "Vir"), path.join(mapa, "Cilj")];
    const r = await pozeni(`${PY}shutil.move(sys.argv[1] + "/a.txt", sys.argv[2] + "/a.txt")`, { argumenti: [vir, cilj], spreminja: [vir, cilj] });
    assert.ok(r.ok, r.b);
    assert.deepEqual(await drevo(mapa), ["Cilj", "Cilj/a.txt", "Vir"]);
    assert.equal((await lstat(path.join(cilj, "a.txt"))).ino, ino);
  });

  it("preimenovana in obenem spremenjena datoteka z vrnjenim datumom: nova vsebina gre pod novo ime, izvirnik ostane", async () => {
    const p = await pisi("AAAA", "slika.jpg");
    const r = await pozeni(`${PY}p = Path(sys.argv[1]); s = p.stat(); p.write_text("BBBB"); os.utime(p, ns=(s.st_atime_ns, s.st_mtime_ns)); p.rename(p.with_name("obrnjena.jpg"))`, { argumenti: [p], spreminja: [mapa] });
    assert.equal(await beri("obrnjena.jpg"), "BBBB");
    assert.equal(await beri("slika.jpg"), "AAAA");
    assert.match(r.b, /NIČ ni izbrisano/);
  });

  it("datoteka z več imeni (trda povezava) in prevelika za kopijo se ne prepišeta", async () => {
    const p = await pisi("skupna", "a.txt");
    await link(p, path.join(mapa, "drugo-ime.txt"));
    const v = await pisi(Buffer.alloc(10 * 1024 * 1024 + 1, "x"), "velika.txt");
    const r = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "a.txt").open("a").write("x"); (m / "velika.txt").open("a").write("x")`, { argumenti: [mapa], spreminja: [mapa] });
    assert.ok(!r.ok);
    assert.match(r.b, /a\.txt: .*(?:imen|povezav)/);
    assert.match(r.b, /velika\.txt: brez kopije prejšnje različice ni prepisa/);
    assert.equal(await beri("a.txt"), "skupna");
    assert.equal(await beri("drugo-ime.txt"), "skupna");
    assert.equal((await lstat(v)).size, 10 * 1024 * 1024 + 1);
    assert.match(r.b, /NI preneseno: 2/);
  });

  it("datoteka, ki jo varujejo vrata dejanj, se ne prenese; druga ob njej se", async () => {
    const r = await pozeni(`${PY}m = Path(sys.argv[1], "src/lib/lina"); m.mkdir(parents=True)
for x in ("zaveza.ts", "a.txt"): (m / x).write_text("x")`, { argumenti: [mapa], ustvarja: [mapa] });
    assert.ok(!r.ok);
    assert.deepEqual(await readdir(path.join(mapa, "src", "lib", "lina")), ["a.txt"]);
    assert.match(r.b, /NI preneseno: 1\n- [^\n]*zaveza\.ts: \S/);
  });

  it("»Ustavi vse« med tekom: nič ni preneseno", async () => {
    const a = await pisi("a", "a.txt");
    const znak = path.join(lina, "teče");
    const tek = pozeni(`${PY}Path(sys.argv[2]).write_text("1"); time.sleep(1.2); m = Path(sys.argv[1])
(m / "a.txt").write_text("b"); (m / "nova.txt").write_text("b"); (m / "p.txt").rename(m / "q.txt")`, { argumenti: [mapa, znak], spreminja: [mapa] });
    await pisi("p", "p.txt").then(() => undefined);
    await zagnana(tek, znak);
    await ustaviVseZNaprave(root, "telefon-1");
    const r = await tek;
    assert.ok(!r.ok);
    assert.equal(await readFile(a, "utf8"), "a");
    assert.ok(!existsSync(path.join(mapa, "nova.txt")) && !existsSync(path.join(mapa, "q.txt")));
    assert.match(r.b, /ustavil vse|NIČ/);
  });

  it("prekinitev sredi prenosa: preneseno in nepreneseno je našteto, izid gre tudi v dogodke naloge", async () => {
    for (let i = 0; i < 6; i++) await pisi(`${i}`, `${i}.txt`);
    const ac = new AbortController();
    const dogodki: string[] = [];
    let klicev = 0;
    const o = zMejami({ smePremik: async (p) => (++klicev > 4 && ac.abort(), { pot: p }) });
    const r = await pozeni(`${PY}m = Path(sys.argv[1])
for i in range(6): (m / f"nova{i}.txt").write_text("x")`, { argumenti: [mapa], ustvarja: [mapa] }, { orodje: o, kont: k({ signal: ac.signal, obvesti: (b) => dogodki.push(b) }) });
    assert.ok(!r.ok);
    const nove = (await readdir(mapa)).filter((x) => x.startsWith("nova"));
    assert.ok(nove.length > 0 && nove.length < 6, String(nove));
    assert.match(r.b, new RegExp(`DELNO.*novih datotek ${nove.length}.*NI preneseno: ${6 - nove.length}`, "s"));
    assert.match(r.b, /prekinjena/);
    assert.deepEqual(dogodki, [r.b]);
  });

  it("pokvarjen dnevnik premikov: nič ni premaknjeno, razlog je v izidu, brez neskončnega ponavljanja", async () => {
    for (let i = 0; i < 40; i++) await pisi(`${i}`, `${i}.txt`);
    await writeFile(path.join(root, "premiki.json"), "{");
    const r = await pozeni(`${PY}for p in list(Path(sys.argv[1]).iterdir()): p.rename(p.with_suffix(".md"))`, { argumenti: [mapa], spreminja: [mapa] });
    assert.ok(!r.ok);
    assert.match(r.b, /NI preneseno: 40/);
    assert.match(r.b, /nobena datoteka ni spremenjena/);
    assert.ok((await readdir(mapa)).every((x) => x.endsWith(".txt")));
  });

  it("podatki Line na drugem disku: nova, spremenjena in premaknjena datoteka pridejo cele, brez ostankov", async (t) => {
    const drugje = process.env.LINA_PREIZKUS_DISK;
    if (!drugje) {
      // drug disk brez pisanja zunaj začasne mape: isti preizkus v gnezdenem peskovniku, kjer je ta mapa tmpfs
      const disk = path.join(osnova, "disk");
      await mkdir(disk);
      const vezava = ["--dev-bind", "/", "/", "--tmpfs", disk, "--"];
      if (spawnSync("bwrap", [...vezava, "bwrap", "--unshare-all", "--dev-bind", "/", "/", "true"]).status !== 0) return t.skip("gnezden peskovnik tu ni mogoč");
      const { NODE_TEST_CONTEXT: _, ...okolje } = process.env;
      const r = spawnSync("bwrap", [...vezava, process.execPath, "--no-warnings", "--experimental-strip-types", "--test-reporter=tap", "--test-name-pattern=podatki Line na drugem disku", import.meta.filename], {
        env: { ...okolje, HOME: pravi, LINA_PREIZKUS_DISK: disk }, encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^ +ok 1 - podatki Line na drugem disku[^#]*$/m);
      return;
    }
    assert.notEqual((await lstat(drugje)).dev, (await lstat(mapa)).dev);
    const o = orodjaSkript(drugje, async (_r, p) => ({ pot: String(p) }), { skrivnostno: /\.key$/, smePremik: async (p) => ({ pot: p }), prosto: async () => 100e9 })[0]!;
    await pisi("a", "a.txt");
    await pisi("b", "b.txt");
    const r = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "a.txt").rename(m / "c.txt"); (m / "b.txt").write_text("B" * 3000000); (m / "n.txt").write_text("N" * 3000000)`, { argumenti: [mapa], spreminja: [mapa] }, { orodje: o });
    assert.ok(r.ok, r.b);
    assert.deepEqual((await readdir(mapa)).sort(), ["b.txt", "c.txt", "n.txt"]);
    assert.equal(await beri("c.txt"), "a");
    assert.equal(await beri("b.txt"), "B".repeat(3000000));
    assert.equal(await beri("n.txt"), "N".repeat(3000000));
    assert.deepEqual(await readdir(path.join(drugje, "vaja-skript")), []);
  });

  it("skripta v mapi, ki jo ureja: preimenuje druge datoteke, sama ostane; prazna nova mapa pride k lastniku", async () => {
    for (const x of ["a", "b"]) await pisi(x, `${x}.TXT`);
    const r = await pozeni(`${PY}m = Path(__file__).parent
for p in sorted(m.glob("*.TXT")): p.rename(p.with_suffix(".txt"))
(m / "Arhiv" / "2026").mkdir(parents=True)`, { spreminja: [mapa] }, { v: mapa });
    assert.ok(r.ok, r.b);
    assert.deepEqual(await drevo(mapa), ["Arhiv", "Arhiv/2026", "a.txt", "b.txt", "skripta.py"]);
    assert.match(r.b, /premaknjenih 2, novih map 2/);
  });

  it("ustvarja: preimenovanje v taki mapi je nova datoteka, izvirnik ostane; zapis ob njej (mapa je v bere) se ne prenese", async () => {
    await pisi("a", "a.txt");
    const o = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "a.txt").rename(m / "b.txt")`, { argumenti: [mapa], ustvarja: [mapa] });
    assert.deepEqual([await beri("a.txt"), await beri("b.txt")], ["a", "a"]);
    assert.match(o.b, /hotela izbrisati[^\n]*: 1\n- .*a\.txt/);
    const nova = path.join(mapa, "X", "Y");
    const r = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "X" / "Y" / "n.txt").write_text("n"); (m / "ob.txt").write_text("x"); (m / "a.txt").write_text("drugo")`, { argumenti: [mapa], bere: [mapa], ustvarja: [nova] });
    assert.ok(!r.ok);
    assert.deepEqual(await drevo(mapa), ["X", "X/Y", "X/Y/n.txt", "a.txt", "b.txt"]);
    assert.equal(await beri("a.txt"), "a");
    assert.match(r.b, /novih datotek 1, spremenjenih 0, .*novih map 2/);
    assert.match(r.b, /ob\.txt: ni v mapah iz spreminja ali ustvarja/);
  });

  it("trdi povezavi v vaji postaneta ločeni datoteki; samo spremenjen datum se ne prenese in izid to pove", async () => {
    const a = await pisi("a", "a.txt");
    const prej = (await lstat(a)).mtimeMs;
    const r = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "x.txt").write_text("x"); os.link(m / "x.txt", m / "y.txt"); os.link(m / "a.txt", m / "z.txt"); os.utime(m / "a.txt", (1, 1))`, { argumenti: [mapa], spreminja: [mapa] });
    assert.ok(r.ok, r.b);
    const [x, y, z, izv] = await Promise.all(["x.txt", "y.txt", "z.txt", "a.txt"].map((n) => lstat(path.join(mapa, n))));
    assert.ok([x, y, z, izv].every((s) => s!.nlink === 1) && x!.ino !== y!.ino && z!.ino !== izv!.ino);
    assert.equal(await beri("z.txt"), "a");
    assert.equal(izv!.mtimeMs, prej);
    assert.match(r.b, /Datum ali pravice .*niso prenesene: 1/);
  });

  it("vrstica na konec 250 datotek: vse prejšnje različice so v shrambi; koliko starejših je izrinjenih, izid pove", async () => {
    for (let i = 0; i < 60; i++) await kopijaPredPrepisom(root, await pisi(`starejša ${i}`, "Prej", `${i}.txt`), "preizkus");
    for (let i = 0; i < 250; i++) await pisi(`vsebina ${i}\n`, "Zapiski", `${i}.txt`);
    const m = path.join(mapa, "Zapiski");
    const r = await pozeni(`${PY}for p in Path(sys.argv[1]).glob("*.txt"): p.open("a").write("konec\\n")`, { argumenti: [m], spreminja: [m] });
    assert.ok(r.ok, r.b);
    assert.match(r.b, /spremenjenih 250/);
    const kopije = new Map((await seznamKopij(root)).map((x) => [x.pot, x.id]));
    for (let i = 0; i < 250; i++) {
      assert.equal(await beri("Zapiski", `${i}.txt`), `vsebina ${i}\nkonec\n`);
      assert.equal(await readFile(path.join(root, "kopije-prepisov", `${kopije.get(path.join(m, `${i}.txt`))}.kopija`), "utf8"), `vsebina ${i}\n`);
    }
    assert.match(r.b, /različic[^\n]* shranjenih 250 od 250 /);
    assert.match(r.b, /izrinjenih[^\n]* 10\b/);
  });

  it("več sprememb, kot shramba drži prejšnjih različic, se ne prenese; mejo pove tudi opis orodja", async () => {
    await mkdir(path.join(mapa, "Zapiski"));
    for (let i = 0; i <= NAJVEC_MLADIH; i++) await pisi("x", "Zapiski", `${i}.txt`);
    const m = path.join(mapa, "Zapiski");
    const r = await pozeni(`${PY}for p in Path(sys.argv[1]).iterdir(): p.open("a").write("y")`, { argumenti: [m], spreminja: [m] });
    assert.ok(!r.ok);
    assert.match(r.b, new RegExp(`ni preneseno NIČ: ${NAJVEC_MLADIH + 1} spremenjenih.*največ ${NAJVEC_MLADIH} naenkrat.*po delih`));
    assert.equal(await beri("Zapiski", "0.txt"), "x");
    assert.match(orodje.definicija.opis, new RegExp(`${NAJVEC_MLADIH} spremenjenih.*po delih`));
  });

  it("sprememba vsebine in pravic: vsebina pride k lastniku, pravice ostanejo in izid to pove", async () => {
    const p = await pisi("stara", "a.sh");
    await chmod(p, 0o640);
    const r = await pozeni(`${PY}p = Path(sys.argv[1]); p.write_text("nova"); p.chmod(0o755)`, { argumenti: [p], spreminja: [p] });
    assert.ok(r.ok, r.b);
    assert.equal(await beri("a.sh"), "nova");
    assert.equal((await lstat(p)).mode & 0o777, 0o640);
    assert.match(r.b, /[Pp]ravice[^\n]*ostale[^\n]* 1\b/);
    // nad mejo kopij je v vaji povezava: enake pravice niso sprememba
    const e = await pozeni(`${PY}p = Path(sys.argv[1]); t = p.with_name("t"); t.write_text(p.read_text() + "dodano"); t.chmod(p.stat().st_mode); os.replace(t, p)`, { argumenti: [p], spreminja: [mapa] }, { orodje: zMejami({ mejaKopij: 1 }) });
    assert.match(e.b, /Velike datoteke: 1[^]*/);
    assert.equal(await beri("a.sh"), "novadodano", e.b);
    assert.doesNotMatch(e.b, /[Pp]ravice/);
  });

  describe("brez vprašanja (skripte lastnik ni videl) datoteka ne izgubi več kot polovice vsebine", () => {
    const vrstice = (n: number, x = "vrstica") => Array.from({ length: n }, (_, i) => `${x} ${i};Ana;${i * 3}`).join("\n") + "\n";
    const binarna = Buffer.from(Array.from({ length: 4000 }, (_, i) => i % 251));
    const SKRIPTA = `${PY}m = Path(sys.argv[1])
def v(x): return (m / x).read_text().splitlines(True)
(m / "prazna.txt").write_text("")
(m / "polovica.txt").write_text("".join(v("polovica.txt")[:4]))
(m / "vrstice.txt").write_text(v("vrstice.txt")[0])
(m / "pol-bajtov.txt").write_text((m / "pol-bajtov.txt").read_text()[:70])
(m / "pol-vrstic.txt").write_text("".join(v("pol-vrstic.txt")[:2]))
(m / "kratka.txt").write_text("napaka pri branju naslova x")
(m / "zacetek.txt").write_text("prva vsebina")
(m / "tuja.txt").write_text("".join(f"napaka {i}{i};x;y\\n" for i in range(10)))
(m / "b-kratka.bin").write_bytes((m / "b-kratka.bin").read_bytes()[:1000])
(m / "mala.txt").write_text((m / "mala.txt").read_text().replace("vrstica 3", "vrstica tri"))
(m / "dodana.txt").open("a").write("konec\\n")
(m / "locilo.csv").write_text((m / "locilo.csv").read_text().replace(";", ",").replace("\\n", ",nov\\n"))
(m / "stevec.txt").write_text("8\\n")
(m / "film.srt").write_text((m / "film.srt").read_text("cp1250"), "utf-8")
(m / "b-enaka.bin").write_bytes(bytes(x ^ 21 for x in (m / "b-enaka.bin").read_bytes()))`;
    const slabe = ["b-kratka.bin", "kratka.txt", "pol-bajtov.txt", "pol-vrstic.txt", "polovica.txt", "prazna.txt", "tuja.txt", "vrstice.txt"];
    const priprava = async () => {
      for (const x of ["prazna.txt", "polovica.txt", "tuja.txt", "mala.txt", "dodana.txt", "locilo.csv"]) await pisi(vrstice(10), x);
      await pisi(`${"dolga vrstica ".repeat(40)}\n${vrstice(9, "k")}`, "vrstice.txt");
      await pisi("beseda ".repeat(20), "pol-bajtov.txt");
      await pisi(`${"prva dolga ".repeat(9)}\n${"druga dolga ".repeat(9)}\ntri\nstiri\n`, "pol-vrstic.txt");
      await pisi("Telefon Ane je 041 123 456", "kratka.txt");
      await pisi("", "zacetek.txt");
      await pisi("7\n", "stevec.txt");
      await pisi(Buffer.from("\x8aola in \xe8a\x9a, \x9eaba, hi\x9aa\n".repeat(5), "latin1"), "film.srt");
      for (const x of ["b-kratka.bin", "b-enaka.bin"]) await pisi(binarna, x);
      const pot = path.join(lina, "skripta.py");
      await writeFile(pot, SKRIPTA);
      return { pot, argumenti: [mapa], spreminja: [mapa] };
    };

    it("izpraznjena, prepolovljena in s tujo vsebino prepisana datoteka ostane; majhne spremembe, dodajanje in enako velika binarna datoteka se prenesejo", async () => {
      const a = await priprava();
      const prej = new Map(await Promise.all(slabe.map(async (x) => [x, await readFile(path.join(mapa, x))] as const)));
      const r = izid(await orodje.izvedi(a, k()));
      assert.ok(!r.ok);
      assert.match(r.b, /DELNO\..*spremenjenih 7/);
      for (const [x, v] of prej) {
        assert.deepEqual(await readFile(path.join(mapa, x)), v, x);
        assert.match(r.b, new RegExp(`- ${path.join(mapa, x)}: izgubila bi vsaj polovico (?:bajtov|vrstic|besed)\\n`));
      }
      assert.match(r.b, /NI preneseno: 8\n/);
      assert.match(r.b, /[Pp]renesene spremembe ostanejo/);
      assert.equal(await beri("zacetek.txt"), "prva vsebina");
      assert.match(r.b, /če je to naročeno, pokliči orodje znova s skrajsa: true; lastnik bo videl skripto in potrdil/);
      assert.match(await beri("mala.txt"), /vrstica tri;Ana/);
      assert.equal(await beri("dodana.txt"), `${vrstice(10)}konec\n`);
      assert.match(await beri("locilo.csv"), /^vrstica 0,Ana,0,nov\n/);
      assert.equal(await beri("stevec.txt"), "8\n");
      assert.equal(await beri("film.srt"), "Šola in čaš, žaba, hiša\n".repeat(5));
      assert.deepEqual(await readFile(path.join(mapa, "b-enaka.bin")), binarna.map((x) => x ^ 21));
    });

    it("kadar ni preneseno nič drugega, izid ne trdi, da je kaj narejeno", async () => {
      const p = await pisi(vrstice(10), "a.txt");
      const r = await pozeni(`${PY}Path(sys.argv[1]).write_text("")`, { argumenti: [p], spreminja: [p] });
      assert.match(r.b, /nobena datoteka ni spremenjena\.[^]*skrajsa: true/);
      assert.doesNotMatch(r.b, /ostanejo|DELNO/);
      assert.equal(await beri("a.txt"), vrstice(10));
    });

    it("po vprašanju, v katerem je lastnik videl skripto, se prenese vse", async () => {
      const a = await priprava(), kont = k();
      await orodje.predogledZa!(a, kont);
      const r = izid(await orodje.izvedi(a, kont));
      assert.ok(r.ok, r.b);
      assert.match(r.b, /spremenjenih 15/);
      assert.equal(await beri("prazna.txt"), "");
      assert.equal(await beri("polovica.txt"), vrstice(4));
    });

    it("skrajsa: true brez vprašanja ne požene ničesar; lastnik v vprašanju vidi, da gre za krajšanje", async () => {
      const a = { ...(await priprava()), skrajsa: true }, kont = k();
      const r = izid(await orodje.izvedi(a, k()));
      assert.ok(!r.ok);
      assert.match(r.b, /skrajsa.*lastnik.*zapisa o takem vprašanju ni.*Nič ni pognano/s);
      assert.equal(await beri("prazna.txt"), vrstice(10));
      assert.match((await orodje.predogledZa!(a, kont))!, /smejo izgubiti več kot polovico vsebine/);
      assert.ok(izid(await orodje.izvedi(a, kont)).ok);
      assert.equal(await beri("prazna.txt"), "");
      assert.equal(preveriArgumente(orodje.definicija.parametri, { pot: "/a.py", skrajsa: true }), null);
      assert.notEqual(preveriArgumente(orodje.definicija.parametri, { pot: "/a.py", skrajsa: "da" }), null);
    });
  });

  it("nad mejo preimenovanj ali spremenjenih datotek se ne prenese nič, izid pove mejo", async () => {
    for (let i = 0; i < 4; i++) await pisi(`${i}`, `${i}.txt`);
    const o = zMejami({ najvecPreimenovanj: 3, najvecSpremenjenih: 3 });
    const pre = await pozeni(`${PY}for p in Path(sys.argv[1]).iterdir(): p.rename(p.with_suffix(".md"))`, { argumenti: [mapa], spreminja: [mapa] }, { orodje: o });
    assert.ok(!pre.ok);
    assert.match(pre.b, /ni preneseno NIČ.*največ 3/s);
    const spr = await pozeni(`${PY}for p in Path(sys.argv[1]).iterdir(): p.write_text("x")`, { argumenti: [mapa], spreminja: [mapa] }, { orodje: o });
    assert.ok(!spr.ok);
    assert.match(spr.b, /ni preneseno NIČ.*največ 3/s);
    assert.deepEqual(await readdir(mapa), ["0.txt", "1.txt", "2.txt", "3.txt"]);
    assert.equal(await beri("0.txt"), "0");
  });
});

describe("pozeni_skripto: kaj skripta vidi", SAMO, () => {
  it("brez doma, ključev, Lininih podatkov, omrežja, drugih procesov, okolja in prepovedane mape", async () => {
    await mkdir(path.join(dom, ".ssh"));
    await writeFile(path.join(dom, ".ssh", "id_ed25519"), "SKRIVNOST-1");
    await writeFile(path.join(dom, "dnevnik.txt"), "SKRIVNOST-2");
    await writeFile(path.join(root, "kljuci.json"), "SKRIVNOST-3");
    await pisi("SKRIVNOST-4", "Zasebno", "a.txt");
    await pisi("SKRIVNOST-5", ".skrito");
    await pisi("SKRIVNOST-6", ".skrita", "a.txt");
    await pisi("SKRIVNOST-7", "kljuc.pem");
    await pisi("javno", "javno.txt");
    await dovoli([mapa], [path.join(mapa, "Zasebno")]);
    process.env.LINA_PREIZKUS_ZETON = "SKRIVNOST-8";
    const program = `${PY}
import socket
dom = os.path.expanduser("~")
for koren in (dom, sys.argv[1], "/run/lina-izvirnik", "/tmp"):
    for d, _, f in os.walk(koren):
        for x in f:
            try: print(os.path.join(d, x), open(os.path.join(d, x)).read()[:40])
            except OSError as e: print(os.path.join(d, x), e.errno)
print("procesi", [x for x in os.listdir("/proc") if x.isdigit()])
print("okolje", sorted(os.environ), os.environ["LANG"])
s = socket.socket(); s.settimeout(1)
try: s.connect(("1.1.1.1", 80)); print("OMREZJE")
except OSError as e: print("brez omrezja", e.errno)
print("vmesniki", [x for _, x in socket.if_nameindex()])`;
    for (const seznam of ["bere", "spreminja", "ustvarja"]) {
      const r = await pozeni(program, { argumenti: [mapa], [seznam]: [mapa] });
      assert.ok(r.b.includes("javno.txt javno"), `${seznam}: ${r.b}`);
      assert.doesNotMatch(r.b, /SKRIVNOST-/, seznam);
      assert.match(r.b, /procesi \['1'\]/);
      assert.match(r.b, /brez omrezja/);
      assert.match(r.b, /vmesniki \['lo'\]/);
      assert.match(r.b, /okolje \['HOME', 'LANG', (?:'LC_CTYPE', )?'PATH', 'PWD', 'PYTHONDONTWRITEBYTECODE', 'PYTHONUNBUFFERED'\] C\.UTF-8/);
      assert.match(r.b, /[Ss]kritih .*vsebine skripta ni videla/s);
    }
    delete process.env.LINA_PREIZKUS_ZETON;
    assert.equal(await beri(".skrito"), "SKRIVNOST-5");
    assert.equal(await beri("kljuc.pem"), "SKRIVNOST-7");
  });

  it("od sistema so vidni samo programi: /opt, /var in uporabniki ne; moduli iz /usr, awk in časovni pas delujejo", async () => {
    // brez svojih nastavitev v /etc se LibreOffice ne zažene, ImageMagick pa opozarja; kar je na tem računalniku, je vidno
    const nastavitve = ["/etc/alternatives", "/etc/fonts", "/etc/mime.types", "/etc/libreoffice", "/etc/ImageMagick-6"].filter((x) => existsSync(x));
    const r = await pozeni(`${PY}
import decimal, pwd, sqlite3, ssl, subprocess, zoneinfo
print("vidno", [p for p in ("/opt", "/var/tmp", "/var/lib", "/var/www", "/boot", "/etc/group", "/etc/ssh", "/etc/hostname", "/run") if os.path.exists(p)])
print("diski", [x.split()[4] for x in open("/proc/self/mountinfo") if x.split()[4].startswith(("/boot", "/opt", "/snap", "/sys"))])
print("pas", time.strftime("%z"), zoneinfo.ZoneInfo("Europe/Ljubljana"))
print("manjka", [p for p in sys.argv[1:] if not os.path.exists(p)])
print("uporabniki", [x.pw_dir == os.environ["HOME"] for x in pwd.getpwall()], Path(__file__).parent.owner())
print(subprocess.run(["bash", "-c", "printf '1\\n2\\n' | awk '{s += $1} END {print s}' | sed s/^/vsota:/"], capture_output=True, text=True))`, { argumenti: nastavitve });
    assert.ok(r.ok, r.b);
    assert.match(r.b, /vidno \[\]/);
    assert.match(r.b, /diski \[\]/);
    assert.match(r.b, /manjka \[\]/);
    assert.ok(r.b.includes(`uporabniki [True] ${path.basename(dom)}\n`), r.b);
    assert.match(r.b, /stdout='vsota:3\\n', stderr=''/);
    const pas = spawnSync("date", ["+%z"], { encoding: "utf8", env: { PATH: process.env.PATH } }).stdout.trim();
    assert.ok(r.b.includes(`pas ${pas} Europe/Ljubljana`), r.b);
  });

  it("zapis zunaj naštetih map ne uspe ali je zavržen in izid to pove", async () => {
    const r = await pozeni(`${PY}
for m in ("/", "/etc", "/mnt", "/media", "/srv", "/opt", "/root", "/run", "/var/tmp", "/home", sys.argv[1]):
    try: Path(m, "x.txt").write_text("x"); print("ZAPISANO", m)
    except OSError: pass
Path("/tmp/x.txt").write_text("x"); Path("~/porocilo.csv").expanduser().write_text("x"); print("Shranjeno v ~/porocilo.csv")`, { argumenti: [mapa], bere: [mapa] });
    assert.ok(!r.ok, r.b);
    assert.match(r.b, /Shranjeno/);
    assert.doesNotMatch(r.b, /ZAPISANO/);
    assert.match(r.b, /V \/tmp peskovnika je ostalo datotek: 1; zavržene so/);
    assert.match(r.b, /[Zz]avrženo/);
    assert.ok(r.b.includes(path.join(dom, "porocilo.csv")));
    assert.ok(!existsSync(path.join(dom, "porocilo.csv")) && !existsSync(path.join(mapa, "x.txt")));
  });

  it("skripta zunaj Linine mape bere sosednje module, svoje mape pa ne spremeni; v Linini mapi piše neposredno", async () => {
    await pisi("IME = 'modul'\n", "Koda", "pomoc.py");
    const m = path.join(mapa, "Koda");
    const r = await pozeni(`${PY}import pomoc; print(pomoc.IME)
try: Path("izid.txt").write_text("x")
except OSError as e: print("napaka", e.errno)`, {}, { v: m });
    assert.ok(r.ok, r.b);
    assert.match(r.b, /modul\nnapaka 30/);
    assert.deepEqual((await readdir(m)).sort(), ["pomoc.py", "skripta.py"]);
    await writeFile(path.join(lina, "stara.txt"), "x");
    const l = await pozeni(`${PY}Path("izid.txt").write_text("x"); Path("stara.txt").write_text("yy"); sys.exit(1)`);
    assert.match(l.b, new RegExp(`mapi skripte.*${path.join(lina, "izid.txt")}`, "s"));
    assert.equal(await readFile(path.join(lina, "izid.txt"), "utf8"), "x");
    // skripta neposredno v ~/Lina-naloge ni v mapi naloge: samo branje
    const v = await pozeni(`${PY}Path("izid.txt").write_text("x")`, {}, { v: path.join(dom, "Lina-naloge") });
    assert.ok(!v.ok);
    assert.ok(!existsSync(path.join(dom, "Lina-naloge", "izid.txt")));
  });

  it("povezave, cevi, skrite datoteke in izvršni bit se ne prenesejo", async () => {
    const r = await pozeni(`${PY}m = Path(sys.argv[1])
os.symlink("/etc/passwd", m / "povezava"); os.mkfifo(m / "cev"); (m / ".skrita").write_text("x")
(m / "zagon.sh").write_text("echo"); os.chmod(m / "zagon.sh", 0o4755)`, { argumenti: [mapa], ustvarja: [mapa] });
    assert.ok(!r.ok);
    assert.deepEqual(await readdir(mapa), ["zagon.sh"]);
    assert.equal((await lstat(path.join(mapa, "zagon.sh"))).mode & 0o7111, 0);
    assert.match(r.b, /NI preneseno: 3/);
    assert.match(r.b, /izvršn/);
  });

  it("povezava v mapi, ki kaže ven, ne odpre tuje vsebine in ostane", async () => {
    await writeFile(path.join(dom, "tuje.txt"), "TUJE");
    await symlink(path.join(dom, "tuje.txt"), path.join(mapa, "p"));
    await pisi("a", "a.txt");
    for (const s of ["bere", "spreminja"]) {
      const r = await pozeni(`${PY}print(os.path.islink(sys.argv[1] + "/p"), os.path.exists(sys.argv[1] + "/p"))`, { argumenti: [mapa], [s]: [mapa] });
      assert.ok(r.ok, r.b);
      assert.match(r.b, /True False/);
    }
    assert.ok((await lstat(path.join(mapa, "p"))).isSymbolicLink());
  });

  it("nad mejo kopij so datoteke povezave na izvirnik (samo branje); premik povezave premakne izvirnik", async () => {
    await pisi("mala", "mala.txt");
    await pisi("velika vsebina", "velika.txt");
    await pisi("skrivno", "z.key");
    const o = zMejami({ mejaKopij: 5 });
    const r = await pozeni(`${PY}m = Path(sys.argv[1])
print(os.path.isfile(m / "velika.txt"), (m / "velika.txt").read_text(), sorted(os.listdir("/run/lina-izvirnik/0")), repr(open("/run/lina-izvirnik/0/z.key").read()))
try: (m / "velika.txt").write_text("x")
except OSError as e: print("napaka", e.errno)
(m / "D").mkdir(); (m / "velika.txt").rename(m / "D" / "v.txt"); (m / "mala.txt").rename(m / "m.txt")`, { argumenti: [mapa], spreminja: [mapa] }, { orodje: o });
    assert.ok(r.ok, r.b);
    assert.match(r.b, /True velika vsebina .*'mala\.txt', 'velika\.txt'.* ''\nnapaka 30/);
    assert.match(r.b, /1 .*povezav.*find -type f.*isFile/s);
    assert.deepEqual(await drevo(mapa), ["D", "D/v.txt", "m.txt", "z.key"]);
    assert.equal(await beri("D", "v.txt"), "velika vsebina");
  });

  it("skrita vsebina vgnezdene mape skripte, prepovedana mapa in prepovedana datoteka niso vidne nikjer; mesta vezav niso »zavržena«", async () => {
    const vse = path.join(dom, "Lina-naloge");
    await writeFile(path.join(lina, ".env"), "SKRIVNOST-A");
    await writeFile(path.join(vse, "velika.txt"), "velika vsebina");
    await mkdir(path.join(vse, "Zasebno"));
    await writeFile(path.join(vse, "Zasebno", "a.txt"), "SKRIVNOST-B");
    await writeFile(path.join(dom, "prepovedana.txt"), "SKRIVNOST-C");
    await dovoli([mapa], [path.join(vse, "Zasebno"), path.join(dom, "prepovedana.txt")]);
    const racun = await pisi("racun", "racun.csv");
    const o = zMejami({ mejaKopij: 5 });
    const r = await pozeni(`${PY}
for koren in (os.path.expanduser("~"), "/run/lina-izvirnik"):
    for d, _, f in os.walk(koren):
        for x in f:
            try: print(os.path.join(d, x), open(os.path.join(d, x)).read()[:20])
            except OSError as e: print(x, e.errno)
try: Path(sys.argv[1], "Zasebno", "nova.txt").write_text("x")
except OSError as e: print("napaka", e.errno)`, { argumenti: [vse], spreminja: [vse], bere: [racun] }, { orodje: o });
    assert.ok(r.ok, r.b);
    assert.doesNotMatch(r.b, /SKRIVNOST/);
    assert.match(r.b, /velika\.txt velika vsebina/);
    assert.match(r.b, /racun\.csv racun/);
    assert.match(r.b, /napaka 30/);
    assert.deepEqual(await readdir(path.join(vse, "Zasebno")), ["a.txt"]);
  });

  it("mapa in datoteka brez pravic ter zelo globoka mapa: vsebina je prenesena ali našteta, vaja pospravljena", async () => {
    const r = await pozeni(`${PY}m = Path(sys.argv[1]); (m / "Z").mkdir(); (m / "Z" / "a.txt").write_text("a"); os.chmod(m / "Z" / "a.txt", 0); os.chmod(m / "Z", 0)
os.chdir(m)
for _ in range(60): os.mkdir("g" * 100); os.chdir("g" * 100)`, { argumenti: [mapa], ustvarja: [mapa] });
    assert.ok(!r.ok);
    assert.match(r.b, /pot predolga/);
    assert.doesNotMatch(r.b, /ni bilo mogoče pospraviti/);
    assert.equal(await beri("Z", "a.txt"), "a");
  });

  it("program zunaj sistemskih map in lastnikovi paketi Pythona so vidni, drugo ob njih ne", async () => {
    const bin = path.join(dom, "orodja", "bin");
    await mkdir(bin, { recursive: true });
    await copyFile(realpathSync(najdiNaPoti("node")!), path.join(bin, "node"));
    await chmod(path.join(bin, "node"), 0o755);
    await writeFile(path.join(bin, "geslo.txt"), "SKRIVNOST");
    const o = zMejami({ najdi: (ime) => (ime === "node" ? path.join(bin, "node") : najdiNaPoti(ime)) });
    const n = await pozeni(`console.log(process.execPath, require("fs").readdirSync(${JSON.stringify(bin)}))`, {}, { ime: "a.cjs", orodje: o });
    assert.ok(n.ok, n.b);
    assert.match(n.b, /orodja\/bin\/node \[ 'node' \]/);
    const razlicica = /3\.\d+/.exec((await pozeni(`${PY}print(sys.version)`)).b)![0];
    const paketi = path.join(dom, ".local", "lib", `python${razlicica}`, "site-packages");
    await mkdir(paketi, { recursive: true });
    await writeFile(path.join(paketi, "mojpaket.py"), "X = 'iz paketa'");
    assert.match((await pozeni("import mojpaket; print(mojpaket.X)")).b, /iz paketa/);
  });

  it("čudna imena: presledki, narekovaji, nova vrstica, 255 bajtov in neveljaven UTF-8 brez zrušitve in brez izgube", async () => {
    const imena = ["ime s presledki.txt", `narekovaj "in' $(ls) ;.txt`, "-rf", "šumniki č 😀.txt", "Žaba.txt".normalize("NFC"), "Žaba.txt".normalize("NFD"), "x".repeat(251) + ".txt", "nova\nvrstica.txt"];
    for (const x of imena) await pisi(x, "C", x);
    const m = path.join(mapa, "C");
    const slabo = Buffer.concat([Buffer.from(`${m}/`), Buffer.from([0x61, 0xff, 0x62])]);
    await writeFile(slabo, "neveljavno");
    const r = await pozeni(`${PY}m = sys.argv[1]
os.mkdir(m + "/D")
for x in sorted(os.listdir(m)):
    if x != "D": print(repr(x)); os.rename(m + "/" + x, m + "/D/" + x)
open(os.fsencode(m) + b"/nova\\xfe", "w").write("x")`, { argumenti: [m], spreminja: [m] });
    assert.ok(!r.ok);
    assert.equal(await readFile(slabo, "utf8"), "neveljavno");
    const vsa = await drevo(m);
    for (const x of imena.slice(0, 7)) assert.equal(await beri("C", "D", x), x);
    assert.ok(vsa.includes("nova\nvrstica.txt"));
    assert.match(r.b, /NI preneseno: 2/);
    assert.match(r.b, /preimenovanih ali premaknjenih 7/);
    // v mapi s takim imenom je lahko kaj skritega: za branje je zavrnjena, sama datoteka pa ne moti
    assert.ok((await pozeni("print(1)", { bere: [m] })).ok);
    await mkdir(Buffer.concat([slabo, Buffer.from("m")]));
    assert.match((await pozeni("print(1)", { bere: [m] })).b, /ne morem prebrati.*Nič ni pognano/);
  });
});

describe("pozeni_skripto: prekinitev in meje", SAMO, () => {
  const PISE = `${PY}m = Path(sys.argv[1]); (m / "delno.txt").write_text("x")\n`;
  const prazno = async () => assert.deepEqual(await readdir(mapa), []);

  it("rok ustavi skripto in njene otroke, nič ni preneseno", async () => {
    const znak = path.join(lina, "otrok");
    const r = await pozeni(`${PISE}
import subprocess
subprocess.Popen(["setsid", "bash", "-c", f"while true; do date +%N > '{sys.argv[2]}'; sleep 0.05; done"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(60)`, { argumenti: [mapa, znak], ustvarja: [mapa], rok_s: 1 });
    assert.ok(!r.ok);
    assert.match(r.b, /rok 1 s/);
    assert.match(r.b, /ni preneseno NIČ/);
    await prazno();
    const prej = await readFile(znak, "utf8");
    await new Promise((x) => setTimeout(x, 300));
    assert.equal(await readFile(znak, "utf8"), prej);
  });

  it("otrok v ozadju ne preživi skripte in ne piše v prenos", async () => {
    const r = await pozeni(`(sleep 0.4; echo pozno > "$1/pozno.txt") & echo "pid $$" > "$1/a.txt"`, { argumenti: [mapa], ustvarja: [mapa] }, { ime: "o.sh" });
    assert.ok(r.ok, r.b);
    // prvi proces prostora: jedro ustavi otroke, preden bwrap konča; sicer bi še trenutek pisali v vajo med primerjavo
    assert.equal(await beri("a.txt"), "pid 1\n");
    await new Promise((x) => setTimeout(x, 700));
    assert.deepEqual(await readdir(mapa), ["a.txt"]);
  });

  it("preklic naloge (signal) ustavi skripto; že preklicana naloga ne požene ničesar", async () => {
    const ac = new AbortController();
    const zacetek = Date.now();
    setTimeout(() => ac.abort(), 700);
    const r = await pozeni(`${PISE}time.sleep(60)`, { argumenti: [mapa], ustvarja: [mapa] }, { kont: k({ signal: ac.signal }) });
    assert.ok(!r.ok);
    assert.match(r.b, /prekinjena/);
    assert.ok(Date.now() - zacetek < 20_000);
    await prazno();
    const p = await pozeni(`${PY}Path("znak").write_text("x")`, {}, { kont: k({ signal: ac.signal }) });
    assert.ok(!p.ok);
    // preklic med pripravo: proces je ustavljen, še preden je v obsegu, razlog pa je preklic in ne odpoved peskovnika
    const med = new AbortController();
    const m = await pozeni(`${PY}Path("znak").write_text("x")`, {}, { kont: k({ signal: med.signal }), orodje: zMejami({ prosto: async () => (med.abort(), 50 * GB) }) });
    assert.match(m.b, /Naloga je bila prekinjena/);
    assert.ok(!existsSync(path.join(lina, "znak")));
  });

  it("presežen izpis, ubit proces in poln disk so vsak svoj stavek; nič ni preneseno", async () => {
    const izpis = await pozeni(`${PISE}\nfor _ in range(3000): print("x" * 10000)`, { argumenti: [mapa], ustvarja: [mapa] });
    assert.match(izpis.b, /5 MB/);
    assert.ok(izpis.b.length < 25_000);
    const ubit = await pozeni(`${PISE}\nimport ctypes; ctypes.string_at(0)`, { argumenti: [mapa], ustvarja: [mapa] });
    assert.match(ubit.b, /SIGSEGV/);
    let klic = 0;
    const disk = await pozeni(`${PISE}\ntime.sleep(30)`, { argumenti: [mapa], ustvarja: [mapa] }, { orodje: zMejami({ prosto: async () => (klic++ ? 1 : 50e9) }) });
    assert.match(disk.b, /disk/);
    const poln = await pozeni(PISE, { argumenti: [mapa], ustvarja: [mapa] }, { orodje: zMejami({ prosto: async () => 1 }) });
    assert.match(poln.b, /disk.*[Nn]ič ni pognano/s);
    for (const r of [izpis, ubit, disk, poln]) assert.ok(!r.ok);
    await prazno();
  });

  it("meje procesa veljajo: pomnilnik, število procesov (lastnikovi zunaj ne štejejo), velikost datoteke, brez posnetka jedra", async () => {
    const r = await pozeni(`${PY}
import resource as q
print("meje", [q.getrlimit(x) for x in (q.RLIMIT_DATA, q.RLIMIT_NPROC, q.RLIMIT_FSIZE, q.RLIMIT_CORE)])
with open("velika", "wb") as f:
    f.truncate(1 << 30)
    try: f.truncate((2 << 30) + 1); print("PREVELIKA")
    except OSError as e: print("velikost", e.errno)
os.unlink("velika")`);
    assert.ok(r.ok, r.b);
    assert.match(r.b, /meje \[\(2147483648, 2147483648\), \(256, 256\), \(2147483648, 2147483648\), \(0, 0\)\]\nvelikost 27/);
    const p = await pozeni(`${PY}
n = 0
try:
    while n < 100:
        if os.fork() == 0: time.sleep(30); os._exit(0)
        n += 1
except OSError as e: print("procesov", n, e.errno)`, {}, { orodje: zMejami({ najvecProcesov: 30 }) });
    assert.match(p.b, /procesov 2\d 11/);
    const v = await pozeni(`truncate -s 3G "$1/velika.bin"`, { argumenti: [mapa], ustvarja: [mapa] }, { ime: "v.sh" });
    assert.match(v.b, /izhodna koda 153 [^\n]*datoteka nad 2 GB[^\n]*ni preneseno NIČ/);
  });

  it("proces nad mejo pomnilnika pade z napako, računalnik ne (Python in Node); nič ni preneseno", async () => {
    const o = zMejami({ pomnilnikProcesa: 300 * MB });
    const py = await pozeni(`${PISE}\nb = bytearray(400 << 20)`, { argumenti: [mapa], ustvarja: [mapa] }, { orodje: o });
    assert.ok(!py.ok);
    assert.match(py.b, /izhodna koda 1 [^]*MemoryError/);
    const js = await pozeni(`const a = []; for (let i = 0; i < 90; i++) a.push(new Array(1e6).fill(i)); console.log("NAD MEJO");`, {}, { orodje: o, ime: "s.mjs" });
    assert.ok(!js.ok);
    assert.match(js.b, /NI uspela[^]*out of memory/);
    assert.doesNotMatch(js.b, /NAD MEJO/);
    await prazno();
  });

  for (const brezObsega of [true, false]) it(`vsi procesi skupaj nad mejo pomnilnika: skripta je ustavljena s svojim stavkom; skupne strani štejejo enkrat${brezObsega ? " (brez obsega systemd)" : ""}`, async () => {
    const o = zMejami({ pomnilnikSkupaj: 300 * MB, brezObsega });
    const cez = await pozeni(`${PISE}
for _ in range(3):
    if os.fork() == 0: b = bytearray(b"x") * (150 << 20); time.sleep(30); os._exit(0)
time.sleep(30)`, { argumenti: [mapa], ustvarja: [mapa] }, { orodje: o });
    assert.ok(!cez.ok);
    assert.match(cez.b, /porabila preveč pomnilnika[^]*ni preneseno NIČ/);
    await prazno();
    // tudi proces s PR_SET_DUMPABLE = 0 (Lina je lastnica njegovega prostora) in deljen pomnilnik (ni v RLIMIT_DATA) štejeta
    const skrit = await pozeni(`${PISE}
import ctypes, mmap
ctypes.CDLL(None).prctl(4, 0)
if os.fork() == 0: ctypes.CDLL(None).prctl(4, 0); b = bytearray(b"x") * (170 << 20); time.sleep(30); os._exit(0)
d = mmap.mmap(-1, 170 << 20); d.write(b"x" * (170 << 20)); time.sleep(30)`, { argumenti: [mapa], ustvarja: [mapa] }, { orodje: o });
    assert.match(skrit.b, /porabila preveč pomnilnika/);
    // preslikana datoteka je predpomnilnik, ki ga jedro samo sprosti
    const preslikana = await pozeni(`${PY}
import mmap
with open("velika", "wb") as f: f.truncate(400 << 20)
with open("velika", "rb") as f, mmap.mmap(f.fileno(), 0, prot=mmap.PROT_READ) as d: print("ničel", sum(d[i] == 0 for i in range(0, len(d), 4096))); time.sleep(1.2)
os.unlink("velika")`, {}, { orodje: o });
    assert.ok(preslikana.ok, preslikana.b);
    assert.match(preslikana.b, /ničel 102400/);
    const skupne = await pozeni(`${PY}
b = bytearray(b"x") * (150 << 20)
for _ in range(3):
    if os.fork() == 0: time.sleep(1.5); os._exit(0)
for _ in range(3): os.wait()`, {}, { orodje: o });
    assert.ok(skupne.ok, skupne.b);
  });

  it("obseg systemd: memfd in kratek val dveh procesov med dvema preverbama jedro ustavi takoj; lastna koda 137 ni pomnilnik", Z_OBSEGOM, async () => {
    const o = { orodje: zMejami({ pomnilnikSkupaj: 100 * MB }) }, a = { argumenti: [mapa], ustvarja: [mapa] };
    const memfd = await pozeni(`${PISE}f = os.memfd_create("x")\nfor _ in range(200): os.write(f, b"x" * (1 << 20))\nprint("NAD MEJO")`, a, o);
    const val = await pozeni(`${PISE}otrok = os.fork()\nb = bytearray(b"x") * (200 << 20)\nif otrok: os.wait(); print("NAD MEJO")`, a, o);
    // jedro ustavi samo otroka: skripta, ki to spregleda (in konča s kodo 0 ali dela naprej), ni uspela
    const otrok = `${PISE}if os.fork() == 0: b = bytearray(b"x") * (200 << 20); os._exit(0)\nos.wait()`;
    const konec = await pozeni(otrok, a, o), zacetek = Date.now(), naprej = await pozeni(`${otrok}; time.sleep(30)`, a, o);
    assert.ok(Date.now() - zacetek < 20_000, "skripta z ustavljenim otrokom je delala do konca");
    for (const r of [memfd, val, konec, naprej]) {
      assert.match(r.b, /porabila preveč pomnilnika[^]*ni preneseno NIČ/);
      assert.ok(!r.ok && !r.b.includes("NAD MEJO"), r.b);
    }
    await prazno();
    const sama = await pozeni("import sys; sys.exit(137)", {}, o);
    assert.match(sama.b, /izhodna koda 137/);
    assert.doesNotMatch(sama.b, /preveč pomnilnika/);
  });

  it("obseg systemd: vodila uporabnika skripta ne vidi in ne doseže, okolje je enako kot brez obsega", Z_OBSEGOM, async () => {
    const s = `${PY}
import socket, subprocess
print("okolje", sorted(os.environ.items()), sorted(os.listdir("/proc/self/fd")))
for p in ("bus", "systemd/private"):
    try: socket.socket(socket.AF_UNIX).connect(os.path.join(sys.argv[1], p)); print("DOSEGLJIVO")
    except OSError as e: print("vtičnice ni", e.errno)
print("zagon mimo peskovnika", subprocess.run(["systemd-run", "--user", "--scope", "true"], capture_output=True, env={**os.environ, "XDG_RUNTIME_DIR": sys.argv[1]}).returncode)
print("obseg", open("/proc/self/cgroup").read())`;
    const argumenti = [process.env.XDG_RUNTIME_DIR!];
    const [z, brez] = [await pozeni(s, { argumenti }), await pozeni(s, { argumenti }, { orodje: zMejami({ brezObsega: true }) })];
    assert.match(z.b, /vtičnice ni 2\nvtičnice ni 2\nzagon mimo peskovnika 1\nobseg 0::\/.*\/run-\w+\.scope$/m);
    assert.doesNotMatch(z.b, /XDG_RUNTIME_DIR|DBUS_|INVOCATION_ID/);
    const okolje = (b: string) => /^okolje .*$/m.exec(b)![0];
    assert.equal(okolje(z.b), okolje(brez.b));
  });

  it("obseg systemd: rok, disk, preklic in smrt Line ustavijo vse procese; obseg izgine", Z_OBSEGOM, async () => {
    // obsega z živim procesom ni mogoče odstraniti: ko ga ni, ni preživelih
    const SPI = `${PY}
import subprocess
subprocess.Popen(["setsid", "sleep", "60"])
Path("obseg.del").write_text("/sys/fs/cgroup" + open("/proc/self/cgroup").read().strip()[3:]); os.replace("obseg.del", "obseg")
time.sleep(60)`;
    const zapis = path.join(lina, "obseg");
    const izginil = async () => {
      const obseg = await readFile(zapis, "utf8");
      assert.match(obseg, /\/run-\w+\.scope$/);
      await pocakaj(() => !existsSync(obseg));
      await unlink(zapis);
    };
    assert.match((await pozeni(SPI, { rok_s: 2 })).b, /rok 2 s/);
    await izginil();
    assert.match((await pozeni(SPI, {}, { orodje: zMejami({ prosto: async () => (existsSync(zapis) ? 1 : 50) * GB }) })).b, /na disku zmanjkovalo/);
    await izginil();
    const ac = new AbortController();
    const tek = pozeni(SPI, {}, { kont: k({ signal: ac.signal }) });
    await pocakaj(() => existsSync(zapis));
    const obseg = await readFile(zapis, "utf8");
    assert.deepEqual(await Promise.all(["memory.max", "memory.swap.max", "pids.max"].map((x) => readFile(path.join(obseg, x), "utf8"))), [`${3 * GB}\n`, "0\n", "272\n"]);
    // stop: ob drugi prekoračitvi systemd s SIGKILL ustavi tudi stražarja in razloga ni (dirka, zato tu samo nastavitev)
    assert.notEqual(spawnSync("systemctl", ["--user", "show", "-p", "OOMPolicy", "--value", path.basename(obseg)]).stdout.toString().trim(), "stop");
    ac.abort();
    assert.match((await tek).b, /prekinjena/);
    await izginil();
    const modul = JSON.stringify(new URL("./skripta-orodje.server.ts", import.meta.url).href);
    const druga = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", `const { orodjaSkript } = await import(${modul});
await orodjaSkript(${JSON.stringify(root)}, async (_r, p) => ({ pot: p }), { skrivnostno: /x^/, smePremik: async (p) => ({ pot: p }) })[0].izvedi({ pot: ${JSON.stringify(path.join(lina, "skripta.py"))} }, { nalogaId: "n", signal: new AbortController().signal });`], { stdio: "ignore" });
    await pocakaj(() => existsSync(zapis));
    druga.kill("SIGKILL");
    await izginil();
    // vaja ubite Line počaka na pospravljanje naslednjega dne
    for (const x of await readdir(path.join(root, "vaja-skript"))) await rm(path.join(root, "vaja-skript", x), { recursive: true });
  });

  describe("odločitev po memory.events obsega", () => {
    const MIRNO = "low 0\nhigh 0\nmax 0\noom 0\noom_kill 0\noom_group_kill 0\n";
    /**
     * Teh vrednosti jedro ne naredi na ukaz: pravi stražar teče brez systemd in bere podtaknjeno datoteko, `poskus` ob poskusu obsega (null =
     * datoteke ni) in `tek` ob skripti. `ukazi` povedo, ali je skripta tekla v obsegu (setpriv) ali po stari poti (bwrap).
     */
    const vUmetnem = async (poskus: string | null, tek: string, koda = 0) => {
      const cp = createRequire(import.meta.url)("node:child_process") as typeof import("node:child_process");
      const pravi = cp.spawn, ukazi: string[] = [];
      mock.method(cp, "spawn", ((ukaz: string, args: string[], o: object) => {
        ukazi.push(path.basename(ukaz));
        if (ukaz !== "/usr/bin/setpriv") return pravi(ukaz, args, o);
        const dogodki = args.at(-1) === "/usr/bin/true" ? poskus : tek, datoteka = path.join(dom, `dogodki${ukazi.length}`);
        if (dogodki !== null) writeFileSync(datoteka, dogodki);
        return pravi("/bin/sh", args.slice(args.indexOf("/bin/sh") + 1).map((x) => x.replace('"/sys/fs/cgroup$c/memory.events"', `"${datoteka}"`)), o);
      }) as typeof cp.spawn);
      syncBuiltinESMExports();
      try {
        // nov primerek modula: izid poskusa si modul zapomni
        const { orodjaSkript: nov } = await import(`./skripta-orodje.server.ts?primerek=${randomBytes(4).toString("hex")}`);
        return { ...(await pozeni(`import sys; print("tekla"); sys.exit(${koda})`, {}, { orodje: zMejami({}, nov) })), ukazi };
      } finally {
        mock.restoreAll();
        syncBuiltinESMExports();
      }
    };
    const vObsegu = async (tek: string, koda?: number) => {
      const r = await vUmetnem(MIRNO, tek, koda);
      assert.deepEqual(r.ukazi, ["setpriv", "setpriv"], r.b);
      return r.b;
    };

    it("meja dosežena (oom), ustavljen pa ni bil nihče: razlog ni pomnilnik; z oom_kill je", async () => {
      const dosezena = MIRNO.replace("oom 0", "oom 1");
      assert.match(await vObsegu(dosezena), /končala z izhodno kodo 0/);
      assert.match(await vObsegu(dosezena.replace("oom_kill 0", "oom_kill 1")), /porabila preveč pomnilnika/);
    });

    it("jedro je proces ustavilo, meja tega obsega pa ni bila dosežena (zmanjkalo je računalniku): razlog ni ta meja", async () => {
      const ustavljen = MIRNO.replace("oom_kill 0", "oom_kill 1");
      // zadnji: števec, katerega ime se samo konča na oom
      for (const tek of [MIRNO.replace("oom_group_kill 0", "oom_group_kill 1"), ustavljen, ustavljen.replace("oom_group_kill 0", "oom_group_kill 1"), `${ustavljen}drug_oom 1\n`]) {
        const b = await vObsegu(tek, 137);
        assert.match(b, /izhodna koda 137/, tek);
        assert.doesNotMatch(b, /preveč pomnilnika/, tek);
      }
    });

    it("poskus obsega brez memory.events ali z drugačno vsebino ni uspel: skripta teče po stari poti", async () => {
      for (const poskus of [null, "", "low 0\nhigh 0\n", MIRNO.replace("oom_kill 0", "oom_kill 1")]) {
        const r = await vUmetnem(poskus, MIRNO);
        assert.deepEqual(r.ukazi, ["setpriv", "bwrap"], String(poskus));
        assert.ok(r.ok && r.b.includes("tekla"), r.b);
      }
    });
  });

  it("poplava majhnih datotek: skripta je ustavljena s svojim stavkom, pospravljanje ne zadrži odgovora", async () => {
    const r = await pozeni(`${PISE}for i in range(10**7): open(f"/tmp/{i}", "w").close()`, { argumenti: [mapa], ustvarja: [mapa], rok_s: 20 }, { orodje: zMejami({ najvecDatotek: 3000, cakanjePospravljanja: 1 }) });
    assert.ok(!r.ok);
    assert.match(r.b, /več kot 200000 novih datotek in map[^]*ni preneseno NIČ[^]*Začasne kopije se še pospravljajo/);
    await prazno();
  });

  it("v pomnilnik ne more pisati mimo meje: zapisljivega tmpfs ni, /dev/shm je na disku vaje, večprocesnost pa dela", async () => {
    const r = await pozeni(`${PY}
import multiprocessing as mp, subprocess
disk, z = os.stat("/tmp").st_dev, []
for v in open("/proc/self/mountinfo"):
    m = v.split()[4].encode().decode("unicode_escape")
    if v.split(" - ")[1].split()[0] != "tmpfs" or not os.path.isdir(m) or os.stat(m).st_dev == disk: continue
    try: open(os.path.join(m, "poskus"), "w").close(); z.append(m)
    except OSError: pass
print("zapisljivi", z, os.stat("/dev/shm").st_dev == disk)
with mp.Pool(2) as p: print("bazen", sum(p.map(abs, range(10))))
print("gnezden", subprocess.run(["unshare", "-Urm", "mount", "-t", "tmpfs", "x", "/tmp"], capture_output=True).returncode)
open("/dev/null", "w").write("x")`);
    assert.ok(r.ok, r.b);
    assert.match(r.b, /zapisljivi \[\] True\nbazen 45/);
    // svoj tmpfs v gnezdenem uporabniškem prostoru: bwrap ga zapre od različice 0.8
    if (spawnSync("bwrap", ["--unshare-user", "--disable-userns", "--ro-bind", "/", "/", "/usr/bin/true"]).status === 0) assert.match(r.b, /gnezden [1-9]/);
  });

  it("računalniku zmanjkuje pomnilnika (karkoli ga porablja): skripta je ustavljena in izid ne trdi, da ga je porabila ona", async () => {
    const zVoljo = (mb: number) => zMejami({ naVoljo: async () => mb * MB });
    const malo = await pozeni(`${PISE}\ntime.sleep(30)`, { argumenti: [mapa], ustvarja: [mapa] }, { orodje: zVoljo(500) });
    assert.ok(!malo.ok);
    assert.match(malo.b, /računalniku zmanjkalo pomnilnika \(na voljo manj kot 512 MB\)[^]*ni preneseno NIČ/);
    await prazno();
    assert.ok((await pozeni(`${PY}time.sleep(1.2)`, {}, { orodje: zVoljo(520) })).ok);
  });

  it("disk: zagon zahteva 5 GB, pod 4 GB se skripta ustavi (hiter pisalnik med dvema preverbama diska ne napolni)", async () => {
    const zProstim = (...prosto: number[]) => zMejami({ prosto: async () => (prosto.length > 1 ? prosto.shift()! : prosto[0]!) * GB });
    const a = { argumenti: [mapa], ustvarja: [mapa] };
    assert.match((await pozeni(PISE, a, { orodje: zProstim(4.9) })).b, /5 GB.*[Nn]ič ni pognano/s);
    // vsak pogoj zase: premalo prostega ob majhni rasti in prevelika rast ob dovolj prostega
    for (const [prej, zdaj] of [[5.1, 3.9], [50, 39]] as const) {
      assert.match((await pozeni(`${PISE}\ntime.sleep(30)`, { ...a, rok_s: 5 }, { orodje: zProstim(prej, zdaj) })).b, /prostora \(manj kot 4 GB/);
      await prazno();
    }
    for (const [prej, zdaj] of [[5.1, 4.1], [50, 41]] as const) assert.ok((await pozeni(`${PISE}\ntime.sleep(1.2)`, a, { orodje: zProstim(prej, zdaj) })).ok);
  });

  it("kratek izpis: skrivnosti so zakrite v izpisu in v napakah", async () => {
    const zeton = `ghp_${"a1B2".repeat(9)}`;
    const r = await pozeni(`${PY}print("pred", "${zeton}"); print("napaka", "${zeton}", file=sys.stderr)`);
    assert.ok(r.ok);
    assert.match(r.b, /Izpis skripte:\npred [^]*stderr[^]*napaka /);
    assert.ok(!r.b.includes(zeton), r.b);
  });

  it("izpis: začetek in konec, napake posebej, skrivnosti zakrite", async () => {
    const zeton = `ghp_${"a1B2".repeat(9)}`;
    const r = await pozeni(`${PY}print("ZACETEK"); print("x" * 40000); print("KONEC"); print("${zeton}"); print("opozorilo", file=sys.stderr)`);
    assert.ok(r.ok);
    assert.match(r.b, /ZACETEK/);
    assert.match(r.b, /KONEC/);
    assert.match(r.b, /stderr[^]*opozorilo/);
    assert.ok(!r.b.includes(zeton));
    assert.ok(r.b.length < 22_000);
  });

  it("preveč skritih datotek je zavrnjeno, preden se kaj požene (bwrap toliko vezav ne sprejme)", async () => {
    await mkdir(path.join(mapa, "S"));
    for (let i = 0; i <= 2000; i += 100) await Promise.all(Array.from({ length: 100 }, (_, j) => writeFile(path.join(mapa, "S", `.s${i + j}`), "")));
    const r = await pozeni("print(1)", { bere: [mapa] });
    assert.ok(!r.ok);
    assert.match(r.b, /2100 skritih.*Nič ni pognano/s);
    // v vaji masko ni treba: skritih datotek sploh ni
    assert.ok((await pozeni("print(1)", { spreminja: [mapa] })).ok);
  });

  it("mapa z več vnosi od meje je zavrnjena, preden se kaj požene", async () => {
    for (let i = 0; i < 12; i++) await pisi("x", `${i}.txt`);
    const o = zMejami({ najvecVnosov: 10 });
    for (const s of ["bere", "spreminja"]) {
      const r = await pozeni(`${PY}Path("znak").write_text("x")`, { [s]: [mapa] }, { orodje: o });
      assert.ok(!r.ok);
      assert.ok(r.b.includes(mapa) && /več kot 10/.test(r.b), r.b);
      assert.ok(!existsSync(path.join(lina, "znak")));
    }
  });

  it("stara vaja (nad en dan) se pospravi, nova ostane", async () => {
    const [stara, nova] = ["0".repeat(16), "1".repeat(16)].map((x) => path.join(root, "vaja-skript", x));
    for (const m of [stara!, nova!]) await mkdir(path.join(m, "zaprta"), { recursive: true });
    await writeFile(path.join(stara!, "zaprta", "a"), "x");
    await chmod(path.join(stara!, "zaprta"), 0o500);
    await utimes(stara!, 1, 1);
    assert.ok((await pozeni("print(1)")).ok);
    assert.deepEqual(await readdir(path.join(root, "vaja-skript")), ["1".repeat(16)]);
    await rm(nova!, { recursive: true });
  });
});

describe("pozeni_skripto: argumenti, vprašanje in peskovnik", SAMO, () => {
  it("napačen argument ali pot: nič ni pognano in sporočilo pove, kaj", async () => {
    const znak = path.join(lina, "znak");
    const p = `${PY}Path(${JSON.stringify(znak)}).write_text("x")`;
    await writeFile(path.join(dom, "tuja.txt"), "x");
    await symlink(mapa, path.join(lina, "alias"));
    const primeri: Array<[Record<string, unknown>, RegExp]> = [
      [{ bere: [path.join(dom, "tuja.txt")] }, /tuja\.txt/],
      [{ bere: [root] }, /share\/lina/],
      [{ bere: [path.join(mapa, "ni")] }, /Dokumenti\/ni/],
      [{ bere: [path.join(lina, "alias")] }, /alias/],
      [{ spreminja: [path.join(mapa, "ni.txt")] }, /ni\.txt.*ustvarja/s],
      [{ spreminja: ["Dokumenti"] }, /Dokumenti/],
      [{ ustvarja: [path.join(mapa, "izid.csv")] }, /izid\.csv.*mapo/s],
      [{ ustvarja: [path.join(dom, "Drugje")] }, /Drugje/],
      [{ bere: Array(11).fill(mapa) }, /bere/],
      [{ bere: mapa }, /bere/],
      [{ argumenti: Array(21).fill("a") }, /argumenti/],
      [{ argumenti: ["a\0b"] }, /argumenti/],
      [{ argumenti: ["a".repeat(501)] }, /argumenti/],
      [{ rok_s: 0 }, /rok_s/],
      [{ rok_s: 601 }, /rok_s/],
    ];
    for (const [a, vzorec] of primeri) {
      const r = await pozeni(p, a);
      assert.ok(!r.ok && vzorec.test(r.b) && /[Nn]ič ni pognano/.test(r.b), `${JSON.stringify(a).slice(0, 200)}: ${r.b}`);
      assert.ok(!existsSync(znak));
    }
    for (const [ime, vzorec] of [["skripta.rb", /\.py/], [".skrita.py", /skrit/i]] as const) assert.match((await pozeni(p, {}, { ime })).b, vzorec);
    assert.match(izid(await orodje.izvedi({ pot: path.join(lina, "ni.py") }, k())).b, /ni\.py/);
    assert.match(izid(await orodje.izvedi({ pot: "skripta.py" }, k())).b, /absolutna/);
    assert.ok(!existsSync(znak));
  });

  it("shema in opis: meje iz naročila, vprašanje je obvezno, izid zaseben", () => {
    const d = orodje.definicija;
    assert.ok(d.opis.length <= 1024, String(d.opis.length));
    assert.equal(orodje.razred, "peskovnik");
    assert.equal(orodje.potrditev, true);
    assert.equal(orodje.zasebniIzid, true);
    assert.equal(preveriArgumente(d.parametri, { pot: "/a.py", argumenti: ["x"], bere: ["/a"], spreminja: ["/a"], ustvarja: ["/a"], rok_s: 600 }), null);
    for (const a of [{}, { pot: "/a.py", rok_s: 601 }, { pot: "/a.py", bere: Array(11).fill("/a") }, { pot: "/a.py", argumenti: Array(21).fill("") }, { pot: "/a.py", x: 1 }]) assert.notEqual(preveriArgumente(d.parametri, a), null);
  });

  it("vprašanje pokaže pot, argumente, sezname in celo skripto; po njem spremenjena skripta se ne požene", async () => {
    const pot = path.join(lina, "skripta.py");
    await writeFile(pot, `print("prva")\r\nprint("skriti\u202eznak")\n`);
    const a = { pot, argumenti: ["Ana in David"], bere: [mapa], spreminja: [lina], ustvarja: [path.join(mapa, "Nova")], rok_s: 7 };
    const kont = k({ klicId: "klic-x" });
    const pr = (await orodje.predogledZa!(a, kont))!;
    for (const x of [pot, "Ana in David", mapa, lina, path.join(mapa, "Nova"), "7 s", `print("prva")`, "<U+202E>"]) assert.ok(pr.includes(x), x);
    assert.doesNotMatch(pr, /[\r\u202e]/);
    assert.ok(izid(await orodje.izvedi(a, kont)).ok);
    // vprašanje preživi ponovni zagon Line: tudi nov primerek orodja pozna skripto, ki jo je lastnik videl
    for (const primerek of [orodje, orodjaLine(root).find((x) => x.definicija.ime === "pozeni_skripto")!]) {
      await writeFile(pot, `print("prva")\n`);
      await orodje.predogledZa!(a, kont);
      await writeFile(pot, `open("znak", "w").write("x")`);
      const r = izid(await primerek.izvedi(a, kont));
      assert.ok(!r.ok);
      assert.match(r.b, /spremenila.*[Nn]ič ni pognano/s);
      assert.ok(!existsSync(path.join(lina, "znak")));
    }
    // eno vprašanje velja za en zagon: ponudnik modela lahko oznako klica ponovi, staro vprašanje poznejšega klica ne sme ustaviti
    assert.ok(izid(await orodje.izvedi(a, kont)).ok);
    // drug klic ima svoje vprašanje
    assert.ok(izid(await orodje.izvedi(a, k({ klicId: "klic-y" }))).ok);
    // vprašanje brez predogleda (skripte takrat ni bilo) ne odobri skripte, ki nastane po njem
    const c = { ...a, pot: path.join(lina, "pozna.py") };
    assert.match((await orodje.predogledZa!(c, k({ klicId: "klic-z" })))!, /pozna\.py/);
    await writeFile(c.pot, `open("znak2", "w").write("x")`);
    assert.match(izid(await orodje.izvedi(c, k({ klicId: "klic-z" }))).b, /[Nn]ič ni pognano/);
    assert.ok(!existsSync(path.join(lina, "znak2")));
  });

  it("skripta, ki je vprašanje ne bi pokazalo cele, je zavrnjena, preden je lastnik vprašan", async () => {
    const pot = path.join(lina, "dolga.py");
    for (const [vsebina, vzorec] of [["#".repeat(100_001), /100000/], ["\n".repeat(100_000), /videl cel/]] as const) {
      await writeFile(pot, vsebina);
      assert.match((await orodje.zavrnitevZa!({ pot }))!, vzorec);
      assert.match(izid(await orodje.izvedi({ pot }, k())).b, /[Nn]ič ni pognano/);
    }
    // brez zavrnitve bi bilo vprašanje odrezano in ga ne bi bilo mogoče potrditi; tik pod mejo je celo
    assert.ok(predogledVnosa({ na_zaslonu: "\n".repeat(100_000), pot }).odrezano);
    await writeFile(pot, "#".repeat(99_900));
    assert.equal(predogledVnosa({ na_zaslonu: await orodje.predogledZa!({ pot }, k()), pot }).odrezano, false);
  });

  it("skozi pravi orkestrator: vprašanje nosi celo skripto; po njem spremenjena se ne požene, nespremenjena po »da« naredi datoteko", async () => {
    const pot = path.join(lina, "skripta.py");
    const vsebina = (ime: string) => `import sys\nopen(sys.argv[1] + "/${ime}.txt", "w").write("x")\n`;
    await writeFile(pot, vsebina("prva"));
    const usage = { vhod: 1, izhod: 1, predpomnjeni: 0 };
    const videni: string[] = [];
    let i = 0;
    const o = ustvariOrkestrator(root, {
      oceni: null, ucenje: null, imaGeslo: async () => true, sprostiKernel: async () => false, razlogKonca: async () => null, prostoMb: async () => 100_000,
      orodja: orodjaLine(root),
      // drugi klic šele po izidu prvega: enak korak, ki še čaka lastnika, orkestrator zavrne
      klicModela: async () => (i < 2 && i === videni.length
        ? { ok: true as const, besedilo: "", klici: [{ id: `k${i++}`, ime: "pozeni_skripto", argumenti: { pot, argumenti: [mapa], ustvarja: [mapa] } }], usage, razlogKonca: "orodje" as const }
        : { ok: true as const, besedilo: "Končano.", klici: [], usage, razlogKonca: "konec" as const }),
    });
    const { id } = await o.nova({ cilj: "Uredi datoteke." });
    await o.teci(id);
    for (const konec = Date.now() + ROK_CAKANJA_PREIZKUSA_MS; ; await new Promise((r) => setTimeout(r, 10))) {
      assert.ok(Date.now() < konec, "naloga se ni končala");
      const v = stanjeVprasanjZaRoot(root).vprasanja.find((x) => x.naloga === id && x.stanje === "caka");
      if (v) {
        videni.push(oblikujPredogledDejanja("pozeni_skripto", v.predogled).podrobnosti);
        // med prvim vprašanjem in odgovorom se skripta spremeni
        if (videni.length === 1) await writeFile(pot, vsebina("druga"));
        await odgovoriNaVprasanje(root, v.id, "dovoli", v.zgostitev, "lastnik");
      }
      if (!jeZankaNalogeVTeku(id) && (await o.preberi(id))?.faza === "koncano") break;
    }
    assert.equal(videni.length, 2);
    for (const [n, ime] of ["prva", "druga"].entries()) for (const x of [`Skripta: ${pot}`, `Nove datoteke v: ${mapa}`, vsebina(ime)]) assert.ok(videni[n]!.includes(x), videni[n]);
    assert.deepEqual(await readdir(mapa), ["druga.txt"]);
    const izidi = JSON.stringify((await o.preberi(id))!.sporocila);
    assert.match(izidi, /se je po vprašanju lastniku spremenila\. Nič ni pognano/);
    assert.match(izidi, /Preneseno: novih datotek 1/);
  });

  it("brez peskovnika (ni bwrap, Windows) se nič ne požene; lastnika se zaman ne vpraša", async () => {
    const pot = path.join(lina, "skripta.py");
    await writeFile(pot, `open("znak", "w").write("x")`);
    for (const [odv, vzorec] of [[{ najdi: () => null }, /sudo apt install bubblewrap/], [{ platforma: "win32" }, /Windows/], [{ najdi: (x) => (x === "prlimit" ? null : najdiNaPoti(x)) }, /prlimit/]] as Array<[OdvisnostiSkript, RegExp]>) {
      const o = zMejami(odv);
      const r = izid(await o.izvedi({ pot }, k()));
      assert.ok(!r.ok && vzorec.test(r.b) && /[Nn]ič ni pognano/.test(r.b), r.b);
      assert.match((await o.zavrnitevZa!({ pot }))!, vzorec);
    }
    // brez pravil, ki jih da klicatelj, orodje ne teče
    assert.ok(!izid(await orodjaSkript(root, async (_r, p) => ({ pot: String(p) }))[0]!.izvedi({ pot }, k())).ok);
    assert.ok(!existsSync(path.join(lina, "znak")));
    assert.equal(await orodje.zavrnitevZa!({ pot }), null);
    assert.match((await orodje.zavrnitevZa!({ pot, bere: [path.join(dom, "x")] }))!, /x/);
  });

  it("argumenti pridejo do skripte dobesedno, tudi v bash in Node", async () => {
    const arg = ["-c", "a b", `"'$(id)`, "", "--"];
    for (const [ime, v] of [["a.py", "import sys, json; print(json.dumps(sys.argv[1:]))"], ["a.mjs", "console.log(JSON.stringify(process.argv.slice(2)))"], ["a.sh", `printf '[%s]' "$@"`]] as const) {
      const r = await pozeni(v, { argumenti: arg }, { ime });
      assert.ok(r.ok, r.b);
      const bral = /\["-c", ?"a b", ?"\\"'\$\(id\)", ?"", ?"--"\]|\[-c\]\[a b\]\["'\$\(id\)\]\[\]\[--\]/;
      assert.match(r.b, bral, ime);
    }
  });

  // zadnji v datoteki: neuspel poskus obsega velja minuto za ves proces
  it("systemd med delom Line odpove: izid ne trdi, da je skripta tekla; naslednji zagon dela brez obsega", Z_OBSEGOM, async () => {
    const { XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
    const s = `${PY}print("obseg", open("/proc/self/cgroup").read().strip().endswith(".scope")); Path("znak").write_text("x")`;
    assert.ok((await pozeni("print(1)")).ok);
    Object.assign(process.env, { XDG_RUNTIME_DIR: dom, DBUS_SESSION_BUS_ADDRESS: `unix:path=${dom}/bus` });
    try {
      const r = await pozeni(s);
      assert.match(r.b, /ni bilo mogoče zagnati \(obseg systemd\); skripta ni tekla/);
      assert.ok(!r.ok && !existsSync(path.join(lina, "znak")));
      const drugic = await pozeni(s);
      assert.ok(drugic.ok && existsSync(path.join(lina, "znak")), drugic.b);
    } finally {
      Object.assign(process.env, { XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS });
    }
  });
});
