/**
 * Preizkusi za tocko 2 (claude-mem -> spomin nalog agentov v FTS5 shrambo po projektu + postopno razkrivanje).
 * Vsi podatki so sinteticni. Brez omrezja, brez auth/adc.
 */
import assert from "node:assert/strict";
import { assertNacin } from "./preizkus-nacin.ts";
import { spawn } from "node:child_process";
import { chmod, copyFile, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, it } from "node:test";
import { vsebinaNaloge } from "./claude-naloge.ts";
import {
  MEJA_ZNAKOV_KAZALA,
  filtrirajSkrivnosti,
  izlusciOpazanje,
  oblikujKazalo,
  oblikujPodrobnostiOpazanja,
} from "./spomin-nalog.ts";
import {
  SPOMIN_NALOG_DATOTEKA,
  SpominNalogNeveljaven,
  SpominNalogPokvarjen,
  isciOpazanja,
  izbrisiOpazanje,
  izvoziOpazanja,
  jeSpominNalogVklopljen,
  kazaloZaProjekt,
  nastaviSpominNalog,
  podrobnostiOpazanja,
  zapisiOpazanjeNaloge,
} from "./spomin-nalog.server.ts";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const temps: string[] = [];

afterEach(async () => {
  await Promise.all(temps.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function novaMapa(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-spomin-nalog-"));
  temps.push(dir);
  return dir;
}

describe("spomin-nalog: cista logika in izlocanje skrivnosti", () => {
  it("izlusciOpazanje: razbere narejeno, odlocitve, datoteke in odprto ter izloci skrivnosti", () => {
    const porocilo = [
      "## Kaj je narejeno",
      "- Dodan FTS5 indeks v src/lib/lina/spomin-nalog.server.ts",
      "- Skrivna vrstica: api_key = sk-tajniKljuc1234567890abcdef",
      "## Odločitve",
      "- Izbral sem SQLite WAL namesto JSON zaradi hitrosti iskanja.",
      "## Odprto",
      "- Windows zaklep se ni preverjen.",
    ].join("\n");
    const op = izlusciOpazanje("0123456789abcdef", "/home/a/projekt", "Dodaj spomin nalog", porocilo, 1_700_000_000_000);
    assert.ok(op);
    assert.equal(op.naslov, "Dodaj spomin nalog");
    assert.match(op.kajNarejeno, /FTS5/);
    assert.ok(!op.kajNarejeno.includes("sk-tajniKljuc"), "skrivnost mora biti izlocena");
    assert.match(op.odlocitve, /SQLite WAL/);
    assert.ok(op.datoteke.includes("src/lib/lina/spomin-nalog.server.ts"));
    assert.match(op.odprto, /Windows/);
    assert.equal(filtrirajSkrivnosti("normalno\ngeslo je mojamacka123\nok"), "normalno\nok");
  });

  it("oblikujKazalo: postopno razkrivanje (samo naslovi, brez podrobnosti) in stroga meja znakov", () => {
    const vrstice = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      nalogaId: `00000000000000${String(i).padStart(2, "0")}`,
      naslov: `Naloga stevilka ${i + 1} za izboljsavo iskanja in predpomnjenja`,
      cas: 1_700_000_000_000 + i * 1000,
      steviloDatotek: 2,
    }));
    const kazalo = oblikujKazalo(vrstice, 500);
    assert.ok(kazalo.length <= 500, `dolzina kazala ${kazalo.length} > 500`);
    assert.match(kazalo, /\[#1 \|/);
    assert.match(kazalo, /starejsih opazanj/);
    assert.ok(MEJA_ZNAKOV_KAZALA >= 800);
  });
});

describe("spomin-nalog: FTS5 shramba po projektu in postopno razkrivanje", () => {
  it("zapise opazanje, isce prek FTS5 (tudi brez stresic), loci po projektu in priklicuje podrobnosti po ID", async () => {
    const dir = await novaMapa();
    assert.equal(await jeSpominNalogVklopljen(dir), true, "privzeto vklopljeno");

    const r1 = await zapisiOpazanjeNaloge(dir, {
      nalogaId: "aaaa1111bbbb2222",
      projekt: "/home/a/projekt-1",
      naloga: "Dodaj čiščenje zvoka",
      porocilo: "Narejeno: dodan filter šuma v src/lib/lina/zvok.ts.\nOdločitve: izbran spektralni prag.\nOdprto: preizkus na telefonu.",
      cas: 1_700_000_000_000,
    });
    assert.deepEqual(r1, { zapisano: true, id: 1, novo: true });

    // Enaka nalogaId se ne podvoji.
    const r1Dup = await zapisiOpazanjeNaloge(dir, {
      nalogaId: "aaaa1111bbbb2222",
      projekt: "/home/a/projekt-1",
      naloga: "Dodaj čiščenje zvoka",
      porocilo: "Ponovni zapis.",
    });
    assert.deepEqual(r1Dup, { zapisano: true, id: 1, novo: false });

    // Drug projekt ne mesamo v kazalo prvega.
    await zapisiOpazanjeNaloge(dir, {
      nalogaId: "cccc3333dddd4444",
      projekt: "/home/a/projekt-2",
      naloga: "Popravi Android APK",
      porocilo: "Narejeno: posodobljena gradnja v app/build.gradle.kts.",
      cas: 1_700_000_005_000,
    });

    // FTS5 iskanje brez stresic najde zapis s stresicami (»ciscenje« -> »čiščenje«).
    const najdeno = await isciOpazanja(dir, "/home/a/projekt-1", "ciscenje suma");
    assert.equal(najdeno.length, 1);
    assert.equal(najdeno[0]!.nalogaId, "aaaa1111bbbb2222");

    // 1. stopnja: kazalo vsebuje SAMO naslov in ID (brez polnih podrobnosti »spektralni prag«).
    const kazalo = await kazaloZaProjekt(dir, "/home/a/projekt-1", { poizvedba: "ciscenje" });
    assert.match(kazalo, /Dodaj čiščenje zvoka/);
    assert.match(kazalo, /#1/);
    assert.ok(!kazalo.includes("spektralni prag"), "kazalo ne sme izpisovati podrobnosti");
    assert.ok(!kazalo.includes("Android APK"), "kazalo ne sme mesati drugega projekta");

    // 2. stopnja: podrobnosti na zahtevo po ID vrnejo vse podatke.
    const pod = await podrobnostiOpazanja(dir, 1);
    assert.ok(pod);
    assert.match(oblikujPodrobnostiOpazanja(pod), /spektralni prag/);
    assert.match(oblikujPodrobnostiOpazanja(pod), /preizkus na telefonu/);
    assert.ok(pod.datoteke.includes("src/lib/lina/zvok.ts"));

    // Povezava z vsebinaNaloge: kazalo gre v NALOGA.md.
    const md = vsebinaNaloge({ id: "eeee5555ffff6666", izvor: "lastnik", besedilo: "Nova naloga" }, new Date(0), { spominKazalo: kazalo });
    assert.match(md, /## Spomin prejsnjih nalog v projektu \(kazalo\)/);
    assert.match(md, /Dodaj čiščenje zvoka/);

    // Datoteka baze ima pravice 0600.
    const st = await stat(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    assertNacin(st.mode, 0o600);
  });

  it("izklop stikala ustavi zapis, kazalo in priklic; pokvarjena baza in simbolna povezava se zavrneta", async () => {
    const dir = await novaMapa();
    await nastaviSpominNalog(false, dir);
    assert.equal(await jeSpominNalogVklopljen(dir), false);
    assert.deepEqual(
      await zapisiOpazanjeNaloge(dir, { nalogaId: "1111222233334444", projekt: "/home/a/p", naloga: "Test", porocilo: "OK" }),
      { zapisano: false, razlog: "izklopljeno" },
    );
    assert.equal(await kazaloZaProjekt(dir, "/home/a/p"), "");
    assert.equal(await podrobnostiOpazanja(dir, 1), null);

    // Pokvarjena datoteka SQLite vrze SpominNalogPokvarjen.
    const dirPokv = await novaMapa();
    await writeFile(path.join(dirPokv, SPOMIN_NALOG_DATOTEKA), "ni-sqlite-datoteka-12345");
    await assert.rejects(() => isciOpazanja(dirPokv, "/home/a/p"), SpominNalogPokvarjen);

    // Simbolna povezava vrze SpominNalogNeveljaven.
    const dirSym = await novaMapa();
    await symlink("/etc/hosts", path.join(dirSym, SPOMIN_NALOG_DATOTEKA));
    await assert.rejects(() => isciOpazanja(dirSym, "/home/a/p"), SpominNalogNeveljaven);
  });

  it("locitev: tajnica (klici) ne uvaza spomin-nalog; claude-naloge.server.ts ga uporablja", async () => {
    const srv = await readFile(path.join(SRC, "lib/lina/claude-naloge.server.ts"), "utf8");
    assert.match(srv, /spomin-nalog\.server\.ts/);
    assert.match(srv, /zapisiOpazanjeNaloge/);
    assert.match(srv, /kazaloZaProjekt/);

    for (const rel of ["lib/lina/service.server.ts", "lib/lina/brain.ts", "lib/lina/govor.ts", "lib/lina/guards.ts", "lib/lina/tajnica.ts"]) {
      const v = await readFile(path.join(SRC, rel), "utf8");
      assert.doesNotMatch(v, /spomin-nalog/, `${rel} ne sme uvazati spomin-nalog`);
    }
  });
});

/** Shema Line pred nadomescanjem (a4474c8f), dobesedno: selitev mora delovati na bazi, ki jo uporabnik ze ima. */
const STARA_SHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS opazanja (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    naloga_id TEXT NOT NULL UNIQUE,
    projekt TEXT NOT NULL,
    naslov TEXT NOT NULL,
    kaj_narejeno TEXT NOT NULL,
    odlocitve TEXT NOT NULL DEFAULT '',
    datoteke TEXT NOT NULL DEFAULT '[]',
    odprto TEXT NOT NULL DEFAULT '',
    cas INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_opazanja_projekt_cas ON opazanja (projekt, cas DESC, id DESC);
  CREATE VIRTUAL TABLE IF NOT EXISTS opazanja_fts USING fts5(
    naslov, kaj_narejeno, odlocitve, datoteke, odprto,
    content='opazanja', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
  );
  CREATE TRIGGER IF NOT EXISTS opazanja_ai AFTER INSERT ON opazanja BEGIN
    INSERT INTO opazanja_fts(rowid, naslov, kaj_narejeno, odlocitve, datoteke, odprto)
    VALUES (new.id, new.naslov, new.kaj_narejeno, new.odlocitve, new.datoteke, new.odprto);
  END;
  CREATE TRIGGER IF NOT EXISTS opazanja_ad AFTER DELETE ON opazanja BEGIN
    INSERT INTO opazanja_fts(opazanja_fts, rowid, naslov, kaj_narejeno, odlocitve, datoteke, odprto)
    VALUES ('delete', old.id, old.naslov, old.kaj_narejeno, old.odlocitve, old.datoteke, old.odprto);
  END;
  CREATE TRIGGER IF NOT EXISTS opazanja_au AFTER UPDATE ON opazanja BEGIN
    INSERT INTO opazanja_fts(opazanja_fts, rowid, naslov, kaj_narejeno, odlocitve, datoteke, odprto)
    VALUES ('delete', old.id, old.naslov, old.kaj_narejeno, old.odlocitve, old.datoteke, old.odprto);
    INSERT INTO opazanja_fts(rowid, naslov, kaj_narejeno, odlocitve, datoteke, odprto)
    VALUES (new.id, new.naslov, new.kaj_narejeno, new.odlocitve, new.datoteke, new.odprto);
  END;`;
const STARI_VNOS = "INSERT INTO opazanja (naloga_id, projekt, naslov, kaj_narejeno, odlocitve, datoteke, odprto, cas) VALUES (?, ?, ?, ?, ?, ?, ?, ?)";
const STARO_ISKANJE = "SELECT id, naloga_id, projekt, naslov, kaj_narejeno, odlocitve, datoteke, odprto, cas FROM opazanja WHERE projekt = ? ORDER BY cas DESC, id DESC LIMIT ?";
const P = path.resolve("/home/a/p"); // stari stavki SQL ga vpisejo naravnost, shramba pa razresi pot (Windows: C:\\home ...)

const zapisi = (dir: string, nalogaId: string, besedilo: string, cas: number, moznosti: { nadomesca?: string[]; mejaB?: number } = {}, projekt = P) =>
  zapisiOpazanjeNaloge(dir, { nalogaId, projekt, naslov: `Naslov ${nalogaId}`, kajNarejeno: besedilo, odlocitve: "", datoteke: [], odprto: "", cas }, moznosti);
const najdeni = async (dir: string, poizvedba = "", projekt = P) => (await isciOpazanja(dir, projekt, poizvedba)).map((z) => z.nalogaId);

async function staraBaza(): Promise<string> {
  const dir = await novaMapa();
  const db = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
  db.exec(STARA_SHEMA);
  db.prepare(STARI_VNOS).run("staro", P, "Stari naslov", "zaganjalnik kartice", "", "[]", "", 1000);
  db.close();
  return dir;
}

function stolpciVeljavnosti(dir: string): string[] {
  const db = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA), { readOnly: true });
  try {
    return db.prepare("SELECT name FROM pragma_table_info('opazanja') WHERE cid > 8 ORDER BY cid").all().map((v) => String(v.name));
  } finally {
    db.close();
  }
}

/** Shramba v drugem procesu; pred = poseg pred odpiranjem baze, izraz = delo z modulom m, izid gre na izhod kot JSON. */
function podproces(dir: string, pred: string, izraz: string, rok = 0) {
  const koda = `
    import { writeSync } from "node:fs";
    import { open } from "node:fs/promises";
    import sqlite from "node:sqlite";
    const { MAPA } = process.env;
    ${pred}
    const m = await import(${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "spomin-nalog.server.ts")).href)});
    console.info = () => {};
    console.log(JSON.stringify(${izraz}));`;
  const p = spawn(process.execPath, ["--input-type=module", "-e", koda], { env: { ...process.env, MAPA: dir }, stdio: ["ignore", "pipe", "pipe"], timeout: rok, killSignal: "SIGKILL" });
  let izhod = "";
  let napaka = "";
  p.stderr.on("data", (d) => (napaka += d));
  p.stdout.on("data", (d) => (izhod += d));
  const konec = new Promise<{ koda: number | null; izhod: string; napaka: string }>((r) => p.on("close", (k) => r({ koda: k, izhod, napaka })));
  const dokler = (pogoj: (izhod: string) => boolean) => new Promise<void>((r) => {
    p.stdout.on("data", () => pogoj(izhod) && r());
    p.on("close", () => r());
  });
  return { konec, dokler };
}

describe("spomin-nalog: novo dejstvo staro nadomesti", () => {
  it("nadomesceni ostane v bazi s koncem veljavnosti in povezavo; iskanje, zadnji zapisi in kazalo ga ne vidijo", async () => {
    const dir = await novaMapa();
    const a = await zapisi(dir, "a", "mreza Compose", 1000);
    await zapisi(dir, "b", "nepovezano", 2000);
    const c = await zapisi(dir, "c", "mreza Leanback", 3000, { nadomesca: ["a"] });
    assert.ok(a.zapisano && c.zapisano);
    assert.deepEqual(await najdeni(dir, "mreza"), ["c"], "FTS");
    assert.deepEqual(await najdeni(dir), ["c", "b"], "zadnji zapisi projekta");
    assert.deepEqual(await najdeni(dir, "Compose"), ["c", "b"], "beseda samo v nadomescenem: kot brez zadetka");
    const kazalo = await kazaloZaProjekt(dir, P);
    assert.match(kazalo, /Naslov c/);
    assert.doesNotMatch(kazalo, /Naslov a/);
    // nic se ne izbrise: po ID in v izvozu je se vedno tu, z izvorom (nalogaId)
    const star = await podrobnostiOpazanja(dir, "a");
    assert.deepEqual([star?.id, star?.nalogaId, star?.kajNarejeno, star?.veljaDo, star?.nadomescenZ], [a.id, "a", "mreza Compose", 3000, c.id]);
    const nov = await podrobnostiOpazanja(dir, c.id);
    assert.deepEqual([nov?.nalogaId, nov?.veljaDo, nov?.nadomescenZ], ["c", null, null]);
    assert.deepEqual((await izvoziOpazanja(dir, P)).map((z) => [z.nalogaId, z.nadomescenZ]), [["c", null], ["b", null], ["a", c.id]]);
  });

  it("brez izrecnega id-ja se zapisa z enakim naslovom ne zdruzita (oba sta lahko resnicna)", async () => {
    const dir = await novaMapa();
    for (const [i, nalogaId] of ["n1", "n2"].entries()) {
      await zapisiOpazanjeNaloge(dir, { nalogaId, projekt: P, naloga: "nadaljuj", porocilo: `Narejeno: korak ${i}`, cas: 1000 + i });
    }
    assert.deepEqual(await najdeni(dir), ["n2", "n1"]);
  });

  it("nadomesti samo obstojece, veljavne zapise istega projekta in nikoli samega sebe", async () => {
    const dir = await novaMapa();
    await zapisi(dir, "tuj", "mreza", 1000, {}, "/home/a/drug");
    await zapisi(dir, "a", "mreza", 1000);
    const b = await zapisi(dir, "b", "mreza", 2000, { nadomesca: ["tuj", "ni-ga", "a", "b"] });
    assert.ok(b.zapisano);
    assert.deepEqual(await najdeni(dir, "", "/home/a/drug"), ["tuj"], "drug projekt");
    assert.deepEqual(await najdeni(dir), ["b"], "neobstojec id ne ustavi zapisa, nov zapis velja");
    await zapisi(dir, "c", "mreza", 3000, { nadomesca: ["a", "b"] });
    assert.deepEqual(await najdeni(dir), ["c"]);
    const a = await podrobnostiOpazanja(dir, "a");
    assert.deepEqual([a?.veljaDo, a?.nadomescenZ], [2000, b.id], "ze nadomesceni ohrani prvi konec in povezavo");
    // napaka med nadomescanjem razveljavi tudi nov zapis: nikoli dva veljavna ali nobeden
    await assert.rejects(zapisi(dir, "d", "mreza", 4000, { nadomesca: ["c", {} as never] }));
    assert.deepEqual(await najdeni(dir), ["c"]);
  });

  it("izbris novega izbrise tudi vse starejse razlicice istega dejstva; nepovezani zapisi ostanejo", async () => {
    const dir = await novaMapa();
    await zapisi(dir, "drugo", "nepovezano", 500);
    await zapisi(dir, "a", "geslo omare", 1000);
    await zapisi(dir, "b", "geslo omare", 2000, { nadomesca: ["a"] });
    const c = await zapisi(dir, "c", "geslo omare", 3000, { nadomesca: ["b"] });
    assert.ok(c.zapisano);
    assert.equal(await izbrisiOpazanje(dir, c.id), true);
    assert.deepEqual((await izvoziOpazanja(dir, P)).map((z) => z.nalogaId), ["drugo"]);
    assert.equal(await izbrisiOpazanje(dir, c.id), false);
  });

  it("izbris z zastarelim id-jem: nadomestek je izbrisala ze starejsa Lina, spet veljavni zapis ostane", async () => {
    const dir = await novaMapa();
    await zapisi(dir, "a", "mreza", 1000);
    const b = await zapisi(dir, "b", "mreza", 2000, { nadomesca: ["a"] });
    assert.ok(b.zapisano);
    const stara = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    stara.prepare("DELETE FROM opazanja WHERE id = ?").run(b.id);
    stara.close();
    assert.equal(await izbrisiOpazanje(dir, b.id), false);
    assert.deepEqual(await najdeni(dir), ["a"]);
  });

  it("rocno narejen cikel (a nadomesca b, b nadomesca a): branje in izbris koncata, izbrisan je ves cikel", async () => {
    const dir = await novaMapa();
    await zapisi(dir, "drugo", "nepovezano", 500);
    const a = await zapisi(dir, "a", "mreza", 1000);
    const b = await zapisi(dir, "b", "mreza", 2000, { nadomesca: ["a"] });
    assert.ok(a.zapisano && b.zapisano);
    const db = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    db.prepare("UPDATE opazanja SET velja_do = 3000, nadomescen_z = ? WHERE id = ?").run(a.id, b.id);
    db.close();
    assert.deepEqual(await najdeni(dir), ["drugo"]);
    assert.deepEqual((await izvoziOpazanja(dir, P)).map((z) => z.nalogaId), ["b", "a", "drugo"]);
    // podproces z rokom: neskoncne poizvedbe SQLite v istem procesu ni mogoce prekiniti
    const r = await podproces(dir, "", `await m.izbrisiOpazanje(MAPA, ${a.id})`, 20_000).konec;
    assert.deepEqual([r.koda, r.izhod], [0, "true\n"], r.napaka);
    assert.deepEqual((await izvoziOpazanja(dir, P)).map((z) => z.nalogaId), ["drugo"]);
  });

  it("stari je skrit samo, dokler nadomestek obstaja: po izbrisu v starejsi Lini spet velja", async () => {
    const dir = await novaMapa();
    await zapisi(dir, "a", "mreza", 1000);
    await zapisi(dir, "b", "mreza", 2000, { nadomesca: ["a"] });
    const stara = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    stara.prepare("DELETE FROM opazanja WHERE naloga_id = ?").run("b");
    stara.close();
    assert.deepEqual(await najdeni(dir, "mreza"), ["a"], "FTS");
    assert.deepEqual(await najdeni(dir), ["a"], "zadnji zapisi");
    const c = await zapisi(dir, "c", "mreza", 3000, { nadomesca: ["a"] });
    assert.ok(c.zapisano);
    assert.deepEqual(await najdeni(dir), ["c"], "spet veljavnega je mogoce spet nadomestiti");
    assert.equal((await podrobnostiOpazanja(dir, "a"))?.nadomescenZ, c.id);
  });

  it("meja velikosti: zapis, ki po izbrisu nadomestka spet velja, ne gre pred starejsim veljavnim", async () => {
    const dir = await novaMapa();
    const veliko = "beseda ".repeat(40_000);
    await zapisi(dir, "najstarejsi", veliko, 1000);
    await zapisi(dir, "spet-velja", veliko, 2000);
    await zapisi(dir, "nadomestek", "kratko", 3000, { nadomesca: ["spet-velja"] });
    const pot = path.join(dir, SPOMIN_NALOG_DATOTEKA);
    const stara = new DatabaseSync(pot);
    stara.prepare("DELETE FROM opazanja WHERE naloga_id = ?").run("nadomestek");
    stara.close();
    await zapisi(dir, "nov", "kratko", 4000, { mejaB: (await stat(pot)).size - 50_000 });
    assert.deepEqual((await izvoziOpazanja(dir, P)).map((z) => z.nalogaId), ["nov", "spet-velja"]);
  });

  it("meja velikosti: najprej se izbrise nadomesceni, ceprav je novejsi od veljavnega", async () => {
    const dir = await novaMapa();
    const veliko = "beseda ".repeat(40_000);
    await zapisi(dir, "veljaven-najstarejsi", veliko, 1000);
    await zapisi(dir, "nadomescen", veliko, 2000);
    const { size } = await stat(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    await zapisi(dir, "nov", "kratko", 3000, { nadomesca: ["nadomescen"], mejaB: size - 50_000 });
    assert.deepEqual((await izvoziOpazanja(dir, P)).map((z) => z.nalogaId), ["nov", "veljaven-najstarejsi"]);
  });
});

describe("spomin-nalog: selitev obstojece baze", () => {
  it("stara baza: zapisi ostanejo in veljajo, nadomestitev deluje, ponovno odpiranje je varno", async () => {
    const dir = await staraBaza();
    assert.deepEqual(await najdeni(dir, "zaganjalnik"), ["staro"]);
    const pisec = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    pisec.exec("BEGIN IMMEDIATE");
    try {
      assert.deepEqual(await najdeni(dir, "zaganjalnik"), ["staro"], "drugo odpiranje: brez selitve, zato tudi med tujim pisanjem");
    } finally {
      pisec.close();
    }
    await zapisi(dir, "novo", "zaganjalnik vrstica", 2000, { nadomesca: ["staro"] });
    assert.deepEqual(await najdeni(dir, "zaganjalnik"), ["novo"]);
  });

  it("starejsa Lina preseljeno bazo odpre, bere, pise in popravlja; nova njen zapis vidi kot veljaven", async () => {
    const dir = await staraBaza();
    await zapisi(dir, "novo", "zaganjalnik vrstica", 2000, { nadomesca: ["staro"] });
    const db = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    try {
      db.exec(STARA_SHEMA);
      db.prepare(STARI_VNOS).run("od-stare", P, "Od stare", "zaganjalnik iz starejse Line", "", "[]", "", 3000);
      db.prepare("UPDATE opazanja SET odprto = ? WHERE naloga_id = ?").run("popravek", "staro");
      assert.equal(db.prepare(STARO_ISKANJE).all(P, 10).length, 3);
    } finally {
      db.close();
    }
    assert.deepEqual(await najdeni(dir), ["od-stare", "novo"]);
    assert.equal((await podrobnostiOpazanja(dir, "staro"))?.odprto, "popravek");
  });

  it("zaklenjena nepreseljena baza: branje ne caka in ne pade; preseli jo naslednje odpiranje", async () => {
    const dir = await staraBaza();
    const drug = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
    drug.exec("BEGIN IMMEDIATE");
    try {
      const zacetek = Date.now();
      assert.deepEqual(await najdeni(dir, "zaganjalnik"), ["staro"], "FTS");
      assert.deepEqual(await najdeni(dir), ["staro"], "zadnji zapisi");
      assert.equal((await podrobnostiOpazanja(dir, "staro"))?.veljaDo, null);
      assert.ok(Date.now() - zacetek < 4000, "cakanje na zaklep (busy_timeout 5 s)");
      assert.deepEqual(stolpciVeljavnosti(dir), []);
    } finally {
      drug.close();
    }
    assert.deepEqual(await najdeni(dir), ["staro"]);
    assert.deepEqual(stolpciVeljavnosti(dir), ["velja_do", "nadomescen_z"]);
  });

  it("nepreseljena baza samo za branje se bere", { skip: (process.platform === "win32" || process.getuid?.() === 0) && "pravica 0400 tu ne prepreci pisanja" }, async () => {
    const dir = await staraBaza();
    await chmod(path.join(dir, SPOMIN_NALOG_DATOTEKA), 0o400);
    // datoteka drugega lastnika: chmod v preveriDatoteko ne uspe, SQLite jo odpre samo za branje
    const r = await podproces(dir, `
      const h = await open(MAPA);
      Object.getPrototypeOf(h).chmod = async () => { throw new Error("EPERM"); };
      await h.close();`, `(await m.isciOpazanja(MAPA, ${JSON.stringify(P)}, "zaganjalnik")).map((z) => z.nalogaId)`).konec;
    assert.deepEqual([r.koda, r.izhod.trim()], [0, '["staro"]'], r.napaka);
    assert.deepEqual(stolpciVeljavnosti(dir), [], "baza je bila res samo za branje");
  });

  it("mapa samo za branje brez datotek WAL se bere (stara in nova shema), pisanje pove napako", { skip: (process.platform === "win32" || process.getuid?.() === 0) && "pravica 0500 tu ne prepreci pisanja" }, async () => {
    const stara = await staraBaza();
    const nova = await novaMapa();
    await zapisi(nova, "a", "mreza", 1000);
    await zapisi(nova, "b", "mreza", 2000, { nadomesca: ["a"] });
    for (const [dir, vidni] of [[stara, ["staro"]], [nova, ["b"]]] as const) {
      const pred = await readdir(dir);
      assert.deepEqual(pred, [SPOMIN_NALOG_DATOTEKA], "varovalka: -wal in -shm ni");
      await chmod(dir, 0o500);
      try {
        assert.deepEqual(await najdeni(dir), vidni);
        await assert.rejects(zapisi(dir, "c", "mreza", 3000), /readonly/);
        assert.deepEqual(await readdir(dir), pred);
      } finally {
        await chmod(dir, 0o700);
      }
      assert.ok((await zapisi(dir, "c", "mreza", 3000)).zapisano, "ko je pisanje spet dovoljeno, dela naprej");
      // odprta drugje: zadnji zapis je se v -wal, zato se ne sme brati samo glavna datoteka
      const drugje = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
      try {
        drugje.prepare(STARI_VNOS).run("v-wal", P, "n", "mreza", "", "[]", "", 4000);
        await chmod(dir, 0o500);
        assert.equal((await najdeni(dir))[0], "v-wal");
      } finally {
        await chmod(dir, 0o700);
        drugje.close();
      }
    }
  });

  it("mapa samo za branje: prazen -wal brez -shm je kot odsoten, neprazen brez -shm je napaka (zadnjih zapisov ne izpusti tiho)", { skip: (process.platform === "win32" || process.getuid?.() === 0) && "pravica 0500 tu ne prepreci pisanja" }, async () => {
    const [vir, prazen, neprazen] = [await novaMapa(), await novaMapa(), await novaMapa()];
    await zapisi(vir, "a", "mreza", 1000);
    const pot = (dir: string, pripona = "") => path.join(dir, `${SPOMIN_NALOG_DATOTEKA}${pripona}`);
    await copyFile(pot(vir), pot(prazen));
    await writeFile(pot(prazen, "-wal"), "");
    const odprta = new DatabaseSync(pot(vir));
    try {
      odprta.prepare(STARI_VNOS).run("v-wal", P, "n", "mreza", "", "[]", "", 2000);
      await copyFile(pot(vir), pot(neprazen));
      await copyFile(pot(vir, "-wal"), pot(neprazen, "-wal"));
    } finally {
      odprta.close();
    }
    assert.ok((await stat(pot(neprazen, "-wal"))).size > 0, "varovalka");
    try {
      for (const dir of [prazen, neprazen]) await chmod(dir, 0o500);
      assert.deepEqual(await najdeni(prazen), ["a"]);
      await assert.rejects(najdeni(neprazen));
    } finally {
      for (const dir of [prazen, neprazen]) await chmod(dir, 0o700);
    }
    assert.deepEqual(await najdeni(neprazen), ["v-wal", "a"], "ko je pisanje spet dovoljeno, je zadnji zapis tu");
    // prazen -wal ob -shm: bazo ima odprto pisec, ki zapise takoj po nasem odprtju; branje kot nespremenljive bi zapis izpustilo
    const pisec = new DatabaseSync(pot(vir));
    const { exec } = DatabaseSync.prototype;
    try {
      pisec.prepare("SELECT count(*) FROM opazanja").get();
      assert.deepEqual([(await stat(pot(vir, "-wal"))).size, (await stat(pot(vir, "-shm"))).size > 0], [0, true], "varovalka");
      await chmod(vir, 0o500);
      DatabaseSync.prototype.exec = function (sql) {
        DatabaseSync.prototype.exec = exec;
        pisec.prepare(STARI_VNOS).run("takoj", P, "n", "mreza", "", "[]", "", 3000);
        return exec.call(this, sql);
      };
      assert.deepEqual(await najdeni(vir), ["takoj", "v-wal", "a"]);
    } finally {
      DatabaseSync.prototype.exec = exec;
      await chmod(vir, 0o700);
      pisec.close();
    }
  });

  const ZAPIS = `(await m.zapisiOpazanjeNaloge(MAPA, { nalogaId: "novo", projekt: ${JSON.stringify(P)}, naslov: "n", kajNarejeno: "k", odlocitve: "", datoteke: [], odprto: "", cas: 2000 }, { nadomesca: ["staro"] })).zapisano`;
  const SELITEV = "ALTER TABLE opazanja ADD COLUMN velja_do INTEGER; ALTER TABLE opazanja ADD COLUMN nadomescen_z INTEGER; COMMIT";
  for (const [ime, konecPrvega, delo, ostane] of [
    ["zapis, stolpca je med cakanjem dodal prvi", SELITEV, ZAPIS, ["novo"]],
    ["zapis, stolpca doda sam", "COMMIT", ZAPIS, ["novo"]],
    ["izbris, stolpca doda sam", "COMMIT", "await m.izbrisiOpazanje(MAPA, 1)", []],
  ] as const) {
    it(`dva procesa hkrati: drugi pocaka na zaklep in delo opravi (${ime})`, async () => {
      const dir = await staraBaza();
      const db = new DatabaseSync(path.join(dir, SPOMIN_NALOG_DATOTEKA));
      db.exec("BEGIN IMMEDIATE");
      // podproces javi vsak zaklep, ki ga je SQLite res zavrnil: prvi je poskus selitve ob odpiranju, drugi pisanje, ki nato caka
      const drugi = podproces(dir, `
        const exec = sqlite.DatabaseSync.prototype.exec;
        sqlite.DatabaseSync.prototype.exec = function (sql) {
          if (sql === "BEGIN IMMEDIATE") {
            const { timeout } = this.prepare("PRAGMA busy_timeout").get();
            exec.call(this, "PRAGMA busy_timeout = 0");
            try { exec.call(this, sql); return; } catch { writeSync(1, "zaklenjeno\\n"); } finally { exec.call(this, "PRAGMA busy_timeout = " + timeout); }
          }
          return exec.call(this, sql);
        };`, delo);
      await drugi.dokler((izhod) => izhod.split("zaklenjeno").length > 2);
      db.exec(konecPrvega);
      db.close();
      const r = await drugi.konec;
      assert.deepEqual([r.koda, r.izhod], [0, "zaklenjeno\nzaklenjeno\ntrue\n"], r.napaka);
      assert.deepEqual(await najdeni(dir), ostane);
    });
  }

  it("proces, ubit med obema stolpcema: selitev je vsa ali nic, naslednje odpiranje jo dokonca", async () => {
    const dir = await staraBaza();
    const r = await podproces(dir, `
      const exec = sqlite.DatabaseSync.prototype.exec;
      sqlite.DatabaseSync.prototype.exec = function (sql) {
        if (sql.includes("ADD COLUMN nadomescen_z")) { writeSync(1, "ubit"); process.kill(process.pid, "SIGKILL"); }
        return exec.call(this, sql);
      };`, `(await m.isciOpazanja(MAPA, ${JSON.stringify(P)})).length`).konec;
    assert.equal(r.izhod, "ubit", r.napaka);
    assert.notEqual(r.koda, 0);
    assert.deepEqual(stolpciVeljavnosti(dir), [], "polovicne selitve ni");
    await zapisi(dir, "novo", "zaganjalnik vrstica", 2000, { nadomesca: ["staro"] });
    assert.deepEqual(await najdeni(dir), ["novo"]);
    assert.deepEqual(stolpciVeljavnosti(dir), ["velja_do", "nadomescen_z"]);
  });
});
