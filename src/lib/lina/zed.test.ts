import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { promisify } from "node:util";
import { najdiZed, odpriVZedu, zahtevaProgramiranje } from "./zed.server.ts";

const okolje = { DISPLAY: ":0" };
const klici: Array<[string, string[]]> = [];
const zazeni = async (p: string, a: string[]) => (klici.push([p, a]), true);

test("Zed se odpre v novem oknu, z mapo kot enim argumentom", async () => {
  klici.length = 0;
  assert.equal(await odpriVZedu("/home/x/Lina-naloge/moj projekt", { najdi: () => "/usr/bin/zed", zazeni, okolje, platforma: "linux" }), true);
  assert.deepEqual(klici, [["/usr/bin/zed", ["-n", "/home/x/Lina-naloge/moj projekt"]]]);
});

test("ze odprta mapa ne dobi drugega okna: brez -n Zed pokaze njeno; ce ni znano, Lina Zeda ne odpre in to zapise", async (t) => {
  const dnevnik = t.mock.method(console, "error", () => undefined);
  klici.length = 0;
  const o = { najdi: () => "/usr/bin/zed", zazeni, okolje, platforma: "linux" as const };
  const vprasane: string[] = [];
  for (const izid of [true, false, null]) assert.equal(await odpriVZedu("/home/x/p", { ...o, zeOdprta: async (m) => (vprasane.push(m), izid) }), izid === null ? null : true);
  assert.equal(await odpriVZedu("/home/x/p", { ...o, zeOdprta: async () => { throw new Error("x"); } }), null);
  assert.deepEqual(klici.map((k) => k[1]), [["/home/x/p"], ["-n", "/home/x/p"]]);
  assert.deepEqual(vprasane, ["/home/x/p", "/home/x/p", "/home/x/p"]);
  assert.equal(dnevnik.mock.callCount(), 2);
});

test("vse, kar bere Zedove datoteke, dobi domaco mapo iz danega okolja", async () => {
  const domovi: string[] = [];
  const o = {
    najdi: () => "/usr/bin/zed", zazeni, platforma: "linux" as const, root: "/home/x/.lina", svezaMapa: true,
    pripraviAgenta: async (_r: string, d: string) => void domovi.push(`agent ${d}`),
    pripraviZaupanje: async (_r: string, _m: string, d: string) => (domovi.push(`zaupanje ${d}`), null),
    zeOdprta: async (_m: string, d: string) => (domovi.push(`odprta ${d}`), false),
    pripraviOkno: async (_r: string, _m: string, d: string) => (domovi.push(`okno ${d}`), null),
  };
  for (const [okolje, dom] of [[{ DISPLAY: ":0", HOME: "/drug/dom" }, "/drug/dom"], [{ DISPLAY: ":0" }, homedir()]] as const) {
    assert.equal(await odpriVZedu("/home/x/p", { ...o, okolje }), true);
    assert.deepEqual(domovi.splice(0), ["agent", "zaupanje", "odprta", "okno"].map((x) => `${x} ${dom}`));
  }
});

test("pravi zagon z domom iz okolja: bere bazo tega doma in Zedu poda XDG_CONFIG_HOME", { skip: process.platform !== "linux" }, async () => {
  const osnova = await realpath(await mkdtemp(path.join(tmpdir(), "lina-zed-dom-")));
  try {
    const mapa = path.join(osnova, "projekt");
    const [tuj, dani] = [path.join(osnova, "tuj"), path.join(osnova, "dani")];
    for (const m of [mapa, path.join(osnova, "bin"), ...[tuj, dani].map((d) => path.join(d, ".local/share/zed/db/0-stable"))]) await mkdir(m, { recursive: true });
    for (const [dom, odprta] of [[tuj, "/ni/druga"], [dani, mapa]] as const) {
      const db = new DatabaseSync(path.join(dom, ".local/share/zed/db/0-stable/db.sqlite"));
      db.exec("CREATE TABLE kv_store(key TEXT, value TEXT); INSERT INTO kv_store VALUES ('session_id', 's'); CREATE TABLE workspaces(paths TEXT, session_id TEXT)");
      db.prepare("INSERT INTO workspaces VALUES (?, 's')").run(odprta);
      db.close();
    }
    const zapis = path.join(osnova, "klic");
    // namesto Zeda lupinska skripta, zaslona ni: pravega okna ni mogoce odpreti
    await writeFile(path.join(osnova, "bin", "zeditor"), `#!/bin/sh\nprintf '%s|' "$HOME" "$XDG_CONFIG_HOME" "$@" > '${zapis}.nov' && mv '${zapis}.nov' '${zapis}'\n`, { mode: 0o755 });
    const koda = `const { odpriVZedu } = await import(${JSON.stringify(new URL("./zed.server.ts", import.meta.url).href)});
      const okolje = { PATH: ${JSON.stringify(path.join(osnova, "bin"))}, DISPLAY: ":997", HOME: ${JSON.stringify(dani)}, XDG_CONFIG_HOME: ${JSON.stringify(path.join(osnova, "nast"))} };
      process.stdout.write(String(await odpriVZedu(${JSON.stringify(mapa)}, { okolje, platforma: "linux" })));`;
    // brez oznak preizkusa, sicer odpriVZedu brez vbrizganega zagona ne naredi nicesar
    const { stdout } = await promisify(execFile)(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", koda], { env: { PATH: "/usr/bin:/bin", HOME: tuj } });
    assert.equal(stdout, "true");
    let klic = "";
    for (let i = 0; i < 200 && !klic; i++) {
      klic = await readFile(zapis, "utf8").catch(() => "");
      if (!klic) await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(klic, `${dani}|${path.join(osnova, "nast")}|${mapa}|`);
  } finally {
    await rm(osnova, { recursive: true, force: true });
  }
});

test("iskanje Zeda na pravem disku: mapa ali neizvedljiva datoteka z imenom zeditor ni program", { skip: process.platform === "win32" }, async () => {
  const osnova = await mkdtemp(path.join(tmpdir(), "lina-zeditor-"));
  try {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((m) => path.join(osnova, m)) as [string, string, string, string];
    await mkdir(path.join(a, "zeditor"), { recursive: true });
    for (const m of [b, c, d]) await mkdir(m);
    await writeFile(path.join(b, "zeditor"), "");
    await writeFile(path.join(c, "program"), "#!/bin/sh\n");
    await chmod(path.join(c, "program"), 0o755);
    // paketi postavijo povezavo
    await symlink(path.join(c, "program"), path.join(c, "zeditor"));
    await symlink("/ni/cilja", path.join(d, "zeditor"));
    assert.equal(najdiZed({ PATH: [a, b, d, c].join(":"), HOME: osnova }), path.join(c, "zeditor"));
  } finally {
    await rm(osnova, { recursive: true, force: true });
  }
});

// poti so posixove; na Windows Lina Zeda se ne isce (zed.server.ts, shortcut)
test("iskanje Zeda: samo urejevalnik (zeditor ali zed iz Zedove namestitve), nikoli drug program z imenom zed", { skip: process.platform === "win32" }, () => {
  const disk = (izvedljive: string[], povezave: Record<string, string> = {}) => ({ izvedljiva: (p: string) => izvedljive.includes(p), prava: (p: string) => povezave[p] ?? p });
  const okolje = { PATH: "/usr/sbin:/usr/sbin/.:/sbin:/usr/bin:/opt/x/bin:relativna", HOME: "/home/x" };
  // ZFS Event Daemon in druga orodja z imenom zed: brez Zedove namestitve ob sebi se ne zazenejo, kjerkoli so
  assert.equal(najdiZed(okolje, disk(["/usr/sbin/zed", "/sbin/zed", "/usr/bin/zed", "/opt/x/bin/zed", "/home/x/.local/bin/zed"])), null);
  // zdruzen /usr: ZFS zed v /usr/bin in urejevalnik iz paketa (zeditor + libexec) -> vedno zeditor, nikoli /usr/bin/zed
  assert.equal(najdiZed(okolje, disk(["/usr/bin/zed", "/usr/libexec/zed-editor", "/usr/bin/zeditor"])), "/usr/bin/zeditor");
  // povezava na program zunaj mape bin ali z drugim imenom ni Zedova namestitev
  assert.equal(najdiZed(okolje, disk(["/opt/x/bin/zed", "/opt/y/libexec/zed-editor"], { "/opt/x/bin/zed": "/opt/y/bin/orodje" })), null);
  // uradni arhiv: ~/.local/bin/zed -> ~/.local/zed.app/bin/zed, ob njem libexec/zed-editor
  const arhiv = disk(["/usr/sbin/zed", "/home/x/.local/bin/zed", "/home/x/.local/zed.app/libexec/zed-editor"], { "/home/x/.local/bin/zed": "/home/x/.local/zed.app/bin/zed" });
  assert.equal(najdiZed(okolje, arhiv), "/home/x/.local/bin/zed");
  // paket distribucije: zeditor ima prednost pred vsakim zed
  assert.equal(najdiZed(okolje, disk(["/usr/bin/zed", "/usr/bin/zeditor", "/home/x/.local/bin/zed", "/home/x/.local/zed.app/libexec/zed-editor"], { "/home/x/.local/bin/zed": "/home/x/.local/zed.app/bin/zed" })), "/usr/bin/zeditor");
  assert.equal(najdiZed(okolje, disk(["relativna/zeditor"])), null);
  assert.equal(najdiZed({ PATH: "", HOME: "/home/x" }, disk([])), null);
});

test("brez Zeda, brez zaslona, z relativno potjo ali ob napaki se ne zgodi nic", async () => {
  klici.length = 0;
  const najdi = () => "/usr/bin/zed";
  assert.equal(await odpriVZedu("/home/x/p", { najdi: () => null, zazeni, okolje, platforma: "linux" }), false);
  assert.equal(await odpriVZedu("/home/x/p", { najdi, zazeni, okolje: {}, platforma: "linux" }), false);
  assert.equal(await odpriVZedu("p", { najdi, zazeni, okolje, platforma: "linux" }), false);
  assert.equal(await odpriVZedu("--diff", { najdi, zazeni, okolje, platforma: "linux" }), false);
  assert.deepEqual(klici, []);
  assert.equal(await odpriVZedu("/home/x/p", { najdi, zazeni: async () => { throw new Error("x"); }, okolje, platforma: "linux" }), false);
  assert.equal(await odpriVZedu("/home/x/p", { najdi, zazeni, okolje: { WAYLAND_DISPLAY: "wayland-0" }, platforma: "linux" }), true);
});

test("v preizkusu brez podanega zagona pravega okna ne odpre", async () => {
  assert.ok(process.env.NODE_TEST_CONTEXT);
  assert.equal(await odpriVZedu("/home/x/p", { najdi: () => process.execPath, okolje: { ...process.env, DISPLAY: ":0" }, platforma: "linux" }), false);
});

test("zaznava programiranja in dela na projektu", () => {
  for (const b of ["nadaljuj projekt v ~/Projekti/stevec", "popravi kodo v mapi ~/app", "sprogramiraj kalkulator", "refactor the parser", "napiši skripto za varnostno kopijo", "popravi hrošča v main.py", "popravi index.html.", "popravi napako v kodi", "popravi teste", "fix the failing tests", "popravi Dockerfile", "popravi config.yaml", "debug the login form", "fix the bug in server.ts", "napiši funkcijo za seštevanje", "poženi teste v repu"]) assert.equal(zahtevaProgramiranje(b), true, b);
  for (const b of ["kopiraj slike v ~/Slike", "kakšno bo vreme jutri", "povzemi dokument v mapi Računi", "kaj je na TV programu", "program dela za jutri", "projekt hiše v ~/Dokumenti/hisa", "uredi slike v ~/Projekti/slike", "shrani app.png v mapo app", "poštna koda Ljubljane", "dress code za zabavo", "pošlji projekt.pdf Ani", "uredi račune v mapi Projekti", "preberi scenarij script.docx", "kopiraj main.css.bak v mapo", "projekt selitve", "natisni QR kodo", "funkcija jeter"]) assert.equal(zahtevaProgramiranje(b), false, b);
});

test("pred odpiranjem se v Zed vpise agent Lina; napaka vpisa odpiranja ne ustavi", async () => {
  klici.length = 0;
  const vpisi: string[] = [];
  const o = { najdi: () => "/usr/bin/zeditor", zazeni, okolje, platforma: "linux" as const, root: "/home/x/.lina" };
  assert.equal(await odpriVZedu("/home/x/p", { ...o, pripraviAgenta: async (r) => void vpisi.push(r) }), true);
  assert.deepEqual(vpisi, ["/home/x/.lina"]);
  assert.equal(await odpriVZedu("/home/x/p", { ...o, pripraviAgenta: async () => { throw new Error("datoteka s komentarji"); } }), true);
  // brez mape podatkov ali brez Zeda se nic ne vpise
  assert.equal(await odpriVZedu("/home/x/p", { ...o, root: undefined, pripraviAgenta: async (r) => void vpisi.push(r) }), true);
  assert.equal(await odpriVZedu("/home/x/p", { ...o, najdi: () => null, pripraviAgenta: async (r) => void vpisi.push(r) }), false);
  assert.deepEqual(vpisi, ["/home/x/.lina"]);
  assert.equal(klici.length, 3);
});

test("pregled po lecah: preizkus s svojim okoljem (brez oznake preizkusa) in brez vbrizganega zagona ne pripravi agenta in ne zazene Zeda", async () => {
  let priprav = 0;
  const izid = await odpriVZedu("/home/x/projekt", { okolje: { DISPLAY: ":0" }, platforma: "linux", najdi: () => "/ni/tega/programa/zed", root: "/ni/podatkov", pripraviAgenta: async () => void priprav++ });
  assert.deepEqual([izid, priprav], [false, 0]);
});
