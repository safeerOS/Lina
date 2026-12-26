import assert from "node:assert/strict";
import test from "node:test";
import { najdiZed, odpriVZedu, zahtevaProgramiranje } from "./zed.server.ts";

const okolje = { DISPLAY: ":0" };
const klici: Array<[string, string[]]> = [];
const zazeni = async (p: string, a: string[]) => (klici.push([p, a]), true);

test("Zed se odpre v novem oknu, z mapo kot enim argumentom", async () => {
  klici.length = 0;
  assert.equal(await odpriVZedu("/home/x/Lina-naloge/moj projekt", { najdi: () => "/usr/bin/zed", zazeni, okolje, platforma: "linux" }), true);
  assert.deepEqual(klici, [["/usr/bin/zed", ["-n", "/home/x/Lina-naloge/moj projekt"]]]);
});

test("ze odprta mapa ne dobi drugega okna: brez -n Zed pokaze njeno; ce ni znano, gre v novo", async () => {
  klici.length = 0;
  const o = { najdi: () => "/usr/bin/zed", zazeni, okolje, platforma: "linux" as const };
  const vprasane: string[] = [];
  for (const izid of [true, false, null]) assert.equal(await odpriVZedu("/home/x/p", { ...o, zeOdprta: async (m) => (vprasane.push(m), izid) }), true);
  assert.equal(await odpriVZedu("/home/x/p", { ...o, zeOdprta: async () => { throw new Error("x"); } }), true);
  assert.deepEqual(klici.map((k) => k[1]), [["/home/x/p"], ["-n", "/home/x/p"], ["-n", "/home/x/p"], ["-n", "/home/x/p"]]);
  assert.deepEqual(vprasane, ["/home/x/p", "/home/x/p", "/home/x/p"]);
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
