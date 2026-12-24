// Naloga 56 (del A, tocka 2): iskanje po vseh dokumentih uporabnika (mapa po izbiri + znanje podjetja), ponovno indeksiranje ob spremembi.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { izvleciBesedilo, MEJE_LASTNIKA } from "./dokument-izvlecek.server.ts";
import { povezave } from "./vidnost-primeri.ts";
import { ustvariZip } from "./zunanja-koda.ts";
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
  // lastnik 21. 12. 2026: stevilke iz njegovih tabel ne smejo tiho izginiti
  assert.match(c[0]!.besedilo, /servisna ura \| 48\nprevoz \| 0,60/);
});

test("kazalo iz starejse razlicice (tabele brez stevilk) se samo prebere znova; izbrisana tabela izpade", async () => {
  await writeFile(path.join(mapa, "cenik.csv"), "storitev;cena\nservisna ura;48\n");
  await writeFile(path.join(mapa, "star.csv"), "storitev;cena\nnajem viličarja;90\n");
  const tok = await setupOwner("geslo-test-1234", dir);
  await nastaviDokumente(tok, { mapa }, dir);
  await zadetkiDokumentov(dir, "servisna ura", { znanje: "" });
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(dir, "dokumenti.sqlite"));
  db.exec("CREATE TEMP TABLE o AS SELECT pot, ime, st, replace(replace(besedilo, ' | 48', ''), ' | 90', '') AS besedilo FROM odseki; DELETE FROM odseki; INSERT INTO odseki (pot, ime, st, besedilo) SELECT * FROM o; PRAGMA user_version = 0;");
  db.close();
  await unlink(path.join(mapa, "star.csv"));
  assert.match((await zadetkiDokumentov(dir, "servisna ura", { znanje: "" }))[0]!.besedilo, /servisna ura \| 48/);
  assert.deepEqual(await zadetkiDokumentov(dir, "najem viličarja", { znanje: "" }), []);
});

test("dokument s pokvarjeno glavo ostane najden, tudi po ponovnem branju starega kazala", async () => {
  const P = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const docx = ustvariZip([
    { pot: "_rels/.rels", vsebina: povezave([["rId1", "officeDocument", "word/document.xml"]]) },
    { pot: "word/document.xml", vsebina: `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${P}"><w:body><w:p><w:r><w:t>Pogodba o vzdrževanju dvigal</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rNi"/></w:sectPr></w:body></w:document>` },
  ]);
  await assert.rejects(izvleciBesedilo("a.docx", docx, MEJE_LASTNIKA), { razlog: "poskodovan" });
  await writeFile(path.join(mapa, "pogodba.docx"), docx);
  const tok = await setupOwner("geslo-test-1234", dir);
  await nastaviDokumente(tok, { mapa }, dir);
  const najdeno = async () => (await zadetkiDokumentov(dir, "pogodba o vzdrževanju dvigal", { znanje: "" })).map((z) => z.ime);
  assert.deepEqual(await najdeno(), ["pogodba.docx"]);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(dir, "dokumenti.sqlite"));
  db.exec("PRAGMA user_version = 0");
  db.close();
  assert.deepEqual(await najdeno(), ["pogodba.docx"]);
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

test("svetovalec: kratka sporocila (»ok«, »ne«) in 30 obicajnih sporocil asistentki ne dobijo nobenega odseka", async () => {
  const znanje =
    "Mizarstvo izdeluje kuhinje po meri iz hrasta in oreha. Delovni čas je od ponedeljka do petka od 7. do 15. ure.\n\n" +
    "Za projekt nove spletne strani skrbi zunanji izvajalec. Naloge za sodelavce pripravi vodja proizvodnje vsak ponedeljek.\n\n" +
    "Nedelja je prost dan. Ključ skladišča je pri vratarju. Dostava po Sloveniji je mogoča s kombijem.";
  for (const s of ["ok", "ne", "da", "hvala"]) assert.deepEqual(await zadetkiDokumentov(dir, s, { znanje }), [], s);
  const obicajna = [
    "Ali mi lahko pripraviš nalogo za Claude Code pri projektu Safeer?",
    "Kako si danes?",
    "Opomni me jutri ob 9.00, da pokličem banko.",
    "Kaj je novega v svetu?",
    "Napiši mi kratko pesem o jeseni.",
    "Prevedi v angleščino: hvala za pomoč.",
    "Koliko je 17 krat 23?",
    "Kakšno bo vreme jutri v Ljubljani?",
    "Povzemi mi zadnji pogovor.",
    "Zaženi n8n tok wf-10.",
    "Pokaži mi koledar za ta teden.",
    "Kdo je bil France Prešeren?",
    "Ali lahko popraviš to poved: jaz grem v trgovina?",
    "Kaj misliš o mojem predlogu?",
    "Kje so moje beležke?",
    "Pripravi seznam stvari za piknik.",
    "Ali je Lina posodobljena?",
    "Katera različica Line teče?",
    "Razloži mi, kaj je umetna inteligenca.",
    "Zakaj je nebo modro?",
    "Napiši e-pošto prijatelju, da zamujam.",
    "Kako se reče miza po nemško?",
    "Lahko noč, Lina.",
    "Kakšen je tvoj najljubši film?",
    "Kaj je glavno mesto Avstralije?",
    "Ali mi lahko pomagaš pri matematiki?",
    "Kateri agent je zdaj prost?",
    "Pošlji mi novice o tehnologiji.",
    "Kako napišem dober življenjepis?",
    "Danes sem utrujen.",
  ];
  const zZadetki: string[] = [];
  for (const s of obicajna) if ((await zadetkiDokumentov(dir, s, { znanje })).length) zZadetki.push(s);
  assert.deepEqual(zZadetki, []);
  // vprasanje, ki res sprasuje o znanju, ga se vedno dobi
  assert.equal((await zadetkiDokumentov(dir, "Kakšen je delovni čas mizarstva?", { znanje })).length >= 1, true);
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
