// Naloga 56 (del A, tocka 2): iskanje po vseh dokumentih uporabnika (mapa po izbiri + znanje podjetja), ponovno indeksiranje ob spremembi.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { VIR_ZNANJA, iskanjeDokumentovAktivno, nastaviDokumente, nastavitveDokumentov, stanjeDokumentov, veljavnaMapa, zadetkiDokumentov } from "./dokumenti-podjetja.server.ts";

let dir = "";
let mapa = "";
let zunaj = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "lina-n56-dok-"));
  mapa = path.join(dir, "dokumenti-podjetja");
  zunaj = path.join(dir, "zunaj");
  await mkdir(path.join(mapa, "pogodbe"), { recursive: true });
  await mkdir(zunaj, { recursive: true });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("privzeto vklopljeno; brez mape najde znanje podjetja z imenom vira", async () => {
  assert.equal((await nastavitveDokumentov(dir)).vklopljen, true);
  const z = await zadetkiDokumentov(dir, "Kdaj imate odprto skladišče?", { znanje: "Skladišče je odprto od ponedeljka do petka.\n\nDostava po dogovoru." });
  assert.equal(z.length >= 1, true);
  assert.equal(z[0]!.ime, VIR_ZNANJA);
  assert.match(z[0]!.besedilo, /Skladišče je odprto/);
});

test("mapa: najde dokument v podmapi z relativnim imenom in odsekom; CSV vrstice so iskane", async () => {
  await writeFile(path.join(mapa, "pogodbe", "vzdrzevanje.txt"), "Odzivni čas ob okvari je štiri ure.\n\nGarancija za popravila velja šest mesecev.");
  await writeFile(path.join(mapa, "cenik.csv"), "storitev;cena\nservisna ura;48\nprevoz;0,60\n");
  const tok = await setupOwner("geslo-test-1234", dir);
  await nastaviDokumente(tok, { mapa }, dir);
  const g = await zadetkiDokumentov(dir, "Kako dolga je garancija za popravila?", { znanje: "" });
  assert.equal(g[0]!.ime, path.join("pogodbe", "vzdrzevanje.txt"));
  assert.match(g[0]!.besedilo, /šest mesecev/);
  const c = await zadetkiDokumentov(dir, "servisna ura", { znanje: "" });
  assert.equal(c[0]!.ime, "cenik.csv");
});

test("ponovno indeksiranje ob spremembi: novo besedilo je najdeno, staro ne; izbrisan dokument izpade", async () => {
  const f = path.join(mapa, "navodila.md");
  await writeFile(f, "Ključ skladišča je pri vratarju.");
  const tok = await setupOwner("geslo-test-1234", dir);
  await nastaviDokumente(tok, { mapa }, dir);
  assert.equal((await zadetkiDokumentov(dir, "vratarju", { znanje: "" })).length, 1);
  await writeFile(f, "Ključ skladišča je v tajništvu.");
  await utimes(f, new Date(), new Date(Date.now() + 5000));
  assert.equal((await zadetkiDokumentov(dir, "vratarju", { znanje: "" })).length, 0);
  assert.equal((await zadetkiDokumentov(dir, "tajništvu", { znanje: "" })).length, 1);
  await unlink(f);
  assert.equal((await zadetkiDokumentov(dir, "tajništvu", { znanje: "" })).length, 0);
});

test("simbolne povezave (datoteka in mapa zunaj izbrane mape) se ne indeksirajo", async () => {
  await writeFile(path.join(zunaj, "skrivno.txt"), "Geslo trezorja je modri slon.");
  await symlink(path.join(zunaj, "skrivno.txt"), path.join(mapa, "povezava.txt"));
  await symlink(zunaj, path.join(mapa, "povezana-mapa"));
  const tok = await setupOwner("geslo-test-1234", dir);
  await nastaviDokumente(tok, { mapa }, dir);
  assert.deepEqual(await zadetkiDokumentov(dir, "trezorja slon", { znanje: "" }), []);
});

test("obicajno sporocilo z eno skupno besedo ne dobi odseka (prag dveh izrazov); vprasanje z dvema izrazoma ga dobi", async () => {
  const znanje = "Danes je skladišče zaprto zaradi inventure.";
  assert.deepEqual(await zadetkiDokumentov(dir, "Kako si danes?", { znanje }), []);
  assert.equal((await zadetkiDokumentov(dir, "Ali je skladišče danes zaprto?", { znanje })).length, 1);
  assert.equal(await iskanjeDokumentovAktivno(dir, znanje), true);
  assert.equal(await iskanjeDokumentovAktivno(dir, ""), false);
});

test("slepi pregled (16): ob izklopu in odstranitvi mape kazalo ne hrani vsebine dokumentov", async () => {
  await writeFile(path.join(mapa, "zapis.txt"), "Interna šifra skladišča je modra lisica.");
  const tok = await setupOwner("geslo-test-1234", dir);
  await nastaviDokumente(tok, { mapa }, dir);
  assert.equal((await zadetkiDokumentov(dir, "šifra skladišča", { znanje: "" })).length, 1);
  const { DatabaseSync } = await import("node:sqlite");
  const vrstic = () => {
    const db = new DatabaseSync(path.join(dir, "dokumenti.sqlite"));
    try {
      return (db.prepare("SELECT COUNT(*) AS n FROM odseki").get() as { n: number }).n;
    } finally {
      db.close();
    }
  };
  assert.equal(vrstic() > 0, true);
  await nastaviDokumente(tok, { mapa: "" }, dir);
  assert.equal(vrstic(), 0);
  await nastaviDokumente(tok, { mapa }, dir);
  await zadetkiDokumentov(dir, "šifra skladišča", { znanje: "" });
  await nastaviDokumente(tok, { vklop: false }, dir);
  assert.equal(vrstic(), 0);
  // krog 2: tudi v datoteki baze (in WAL) ni vec besedila
  const { readFileSync, existsSync } = await import("node:fs");
  for (const f of ["dokumenti.sqlite", "dokumenti.sqlite-wal"]) {
    const p = path.join(dir, f);
    if (existsSync(p)) assert.equal(readFileSync(p).includes(Buffer.from("modra lisica")), false, f);
  }
});

test("izklop ustavi iskanje (tudi znanja podjetja)", async () => {
  const tok = await setupOwner("geslo-test-1234", dir);
  await nastaviDokumente(tok, { vklop: false }, dir);
  assert.deepEqual(await zadetkiDokumentov(dir, "skladišče", { znanje: "Skladišče je odprto." }), []);
  assert.equal((await stanjeDokumentov(tok, dir)).vklopljen, false);
});

test("nastavitve samo lastnik; mapa mora biti prava mapa (ne povezava, ne datoteka, ne koren)", async () => {
  await assert.rejects(nastaviDokumente(null, { vklop: false }, dir));
  await assert.rejects(nastaviDokumente("napacen", { mapa }, dir));
  await symlink(zunaj, path.join(dir, "povezava-mape"));
  await writeFile(path.join(dir, "datoteka.txt"), "x");
  await assert.rejects(veljavnaMapa(path.join(dir, "povezava-mape")));
  await assert.rejects(veljavnaMapa(path.join(dir, "datoteka.txt")));
  await assert.rejects(veljavnaMapa("/"));
  await assert.rejects(veljavnaMapa("relativna/pot"));
  assert.equal((await nastavitveDokumentov(dir)).mapa, "");
});
