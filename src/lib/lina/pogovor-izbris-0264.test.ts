/**
 * Izbris arhiviranega pogovora in »Uredi in poslji znova« veljata tudi za trajni spomin: izbrisano ali umaknjeno ne pride nazaj ne s
 * priklicem, ne s povzetkom, ne iz odrezanih sporocil, ne s sinhronizacijo. Drugi pogovori z enakim stavkom ostanejo. Podatki so izmisljeni.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import fsp, { mkdtemp } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it } from "node:test";
import { MEJA_SPOROCIL, asistentPogovor, asistentZgodovina, dodajSporociloLine, dodajVPogovorZaPreizkus, posodobiPovzetek, preberiPovzetek, type SporociloAsistenta } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { besedila } from "./besedila.ts";
import { en2, sl2 } from "../../components/lina2/besedila.ts";
import { pripraviPonovitev } from "./pogovor-ponovi.server.ts";
import { isciPogovore, izbrisiArhiviranPogovor, nadaljujArhiviranPogovor, novPogovor, seznamPogovorov } from "./pogovori-arhiv.server.ts";
import { izmenjajSinhron, preveriZahtevo, type PogovorSinhron } from "./sinhron-telefon.server.ts";
import { nastaviSpominBaze, zapisiObrat, zapriVseSpominBaze } from "./spomin-baza.server.ts";
import { ARHIV_POGOVORA, SEJA_ASISTENTA, izbrisiSpominPogovorov, prikliciSpomin } from "./spomin-pogovor.server.ts";

const KOREN = mkdtempSync(path.join(tmpdir(), "lina-izbris-"));
after(() => zapriVseSpominBaze());
process.on("exit", () => rmSync(KOREN, { recursive: true, force: true }));

const GESLO = "geslo-izbris-1234";
const priprava = async () => { const dir = await mkdtemp(path.join(KOREN, "d-")); return { dir, token: await setupOwner(GESLO, dir) }; };
const ob = (s: number) => new Date(Date.parse("2026-12-20T10:00:00.000Z") + s * 1000).toISOString();
const par = (vprasanje: string, odgovor: string, s: number): SporociloAsistenta[] => [{ vloga: "lastnik", besedilo: vprasanje, cas: ob(s) }, { vloga: "lina", besedilo: odgovor, cas: ob(s + 4) }];
/** Izmenjava po poti, po kateri jo zapise asistentPogovor (pogovor in spomin). */
const reci = (dir: string, vprasanje: string, odgovor: string, s: number) => dodajVPogovorZaPreizkus(dir, par(vprasanje, odgovor, s), false, [vprasanje, odgovor]);
/** Obrat, kot ga je zapisala Lina do 0.2.64: oba z istim casom zapisa, nekaj sekund po sporocilu. */
const starZapis = async (dir: string, vprasanje: string, odgovor: string, s: number) => {
  for (const [vloga, besedilo] of [["uporabnik", vprasanje], ["lina", odgovor]] as const) await zapisiObrat({ seja: SEJA_ASISTENTA, vloga, besedilo, cas: ob(s) }, { dir });
};
const pisi = (dir: string, ime: string, v: unknown) => writeFileSync(path.join(dir, ime), JSON.stringify(v));
const beri = (dir: string, ime: string) => readFileSync(path.join(dir, ime), "utf8");
const arhiv = (dir: string, id: string, sporocila: SporociloAsistenta[]) => pisi(dir, `pogovor-arhiv-${id}.json`, { id, naslov: id, zacetek: sporocila[0]!.cas, konec: sporocila.at(-1)!.cas, sporocila });
const ID = (n: number) => String(n).padStart(16, "a");
function baza<T>(dir: string, f: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path.join(dir, "spomin.sqlite"));
  try { return f(db); } finally { db.close(); }
}
const vSpominu = (dir: string) => baza(dir, (db) => (db.prepare("SELECT besedilo FROM obrati ORDER BY cas, id").all() as { besedilo: string }[]).map((r) => r.besedilo));
/** Zadetki v samem indeksu FTS5 (rowid ne potrebuje vrstice v obrati); indeks se mora ujemati z vsebino. */
const vIndeksu = (dir: string, beseda: string) => baza(dir, (db) => {
  db.exec("INSERT INTO obrati_fts(obrati_fts, rank) VALUES('integrity-check', 1)");
  return db.prepare("SELECT rowid FROM obrati_fts WHERE obrati_fts MATCH ?").all(beseda).length;
});
/** V kateri datoteki mape podatkov je besedilo (surovi bajti, tudi prosti prostor baze). */
const kje = (dir: string, besedilo: string) => readdirSync(dir).filter((i) => readFileSync(path.join(dir, i)).includes(besedilo));

describe("izbris arhiviranega pogovora", () => {
  it("noben priklic, indeks, arhiv ali stanje sinhronizacije ne vrne vec izmenjave; enak stavek drugega pogovora ostane", async () => {
    const { dir, token } = await priprava();
    await reci(dir, "Kdaj pride mizar Zvonimir?", "Mizar pride v Kvakograd v torek.", 0);
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null }, dir); // telefon je pogovor ze dobil
    const { id } = await novPogovor(token, dir);
    await reci(dir, "Kdaj pride mizar Zvonimir?", "Mizar pride v petek.", 3600);
    assert.match(await prikliciSpomin(dir, "mizar Zvonimir"), /Kvakograd/, "izhodisce: spomin izmenjavo pozna");
    assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: true });
    const spomin = await prikliciSpomin(dir, "mizar Zvonimir");
    assert.doesNotMatch(spomin, /Kvakograd/);
    assert.match(spomin, /v petek/, "drug pogovor ostane");
    assert.deepEqual(vSpominu(dir), ["Kdaj pride mizar Zvonimir?", "Mizar pride v petek."]);
    assert.equal(vIndeksu(dir, "kvakograd"), 0);
    assert.equal(baza(dir, (db) => (db.prepare("SELECT stevilo_obratov AS n FROM seje").get() as { n: number }).n), 2);
    assert.deepEqual(kje(dir, "Kvakograd"), [], "besedila ni v nobeni datoteki, tudi v prostem prostoru baze ne");
    assert.deepEqual(kje(dir, "vakograd"), [], "tudi v indeksu ne");
    assert.deepEqual(await seznamPogovorov(token, dir), []);
  });

  it("ze izbrisan pogovor (drugo okno) je izbrisan; medtem nadaljevan ni in ostane cel", async () => {
    const { dir, token } = await priprava();
    await reci(dir, "Skrivnostni Kvakograd", "Zapisano.", 0);
    const { id } = await novPogovor(token, dir);
    await nadaljujArhiviranPogovor(token, id, dir);
    assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: false, razlog: "nadaljevan" });
    assert.equal((await asistentZgodovina(token, dir)).length, 2);
    assert.equal(vSpominu(dir).length, 2);
    await novPogovor(token, dir); // isti id je spet arhiv
    for (let i = 0; i < 2; i++) assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: true }, `klik ${i + 1}`);
    await reci(dir, "Nov pogovor", "Prav.", 100);
    assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: true });
    assert.deepEqual(vSpominu(dir), ["Nov pogovor", "Prav."]);
    assert.deepEqual(await izbrisiArhiviranPogovor(token, "../asistent", dir), { izbrisan: false });
  });

  it("nov zapis v spomin nosi cas sporocila, ne cas zapisa", async () => {
    const { dir } = await priprava();
    await reci(dir, "Prvo vprasanje", "Prvi odgovor", 0);
    assert.deepEqual(baza(dir, (db) => (db.prepare("SELECT cas FROM obrati ORDER BY id").all() as { cas: number }[]).map((r) => new Date(r.cas).toISOString())), [ob(0), ob(4)]);
  });

  it("prava pot (asistentPogovor): izbris najde tudi obrat, ki ima v spominu namesto besedila samo nadomestni zapis", async () => {
    const { dir, token } = await priprava();
    pisi(dir, "izbira-mozganov.json", { samodejno: true, zasebnoLokalno: true, prvi: {} });
    assert.equal((await asistentPogovor("Kaj imam jutri?", token, dir)).ok, true);
    assert.equal((await asistentPogovor("Katera različica si?", token, dir)).ok, true);
    assert.equal(vSpominu(dir).length, 4);
    assert.ok(vSpominu(dir).some((b) => b.includes("vsebina ni v spominu")), JSON.stringify(vSpominu(dir)));
    const { id } = await novPogovor(token, dir);
    await izbrisiArhiviranPogovor(token, id, dir);
    assert.deepEqual(vSpominu(dir), []);
  });

  it("stari zapisi: vloga, bliznji cas in enako besedilo po ciscenju; enak stavek ob drugem casu, tuj pogovor in druga seja ostanejo", async () => {
    const { dir, token } = await priprava();
    const dolgo = `  Dolgo narocilo ${"x".repeat(2500)}`;
    const dolgOdgovor = `Dolg odgovor ${"y".repeat(2500)}`; // starejsa sinhronizacija je v pogovoru pustila samo prvih 2000 znakov
    arhiv(dir, ID(1), [...par("Potrdi termin.", "Termin A je potrjen.", 0), ...par(dolgo, "Dolgo A je sprejeto.", 60), { vloga: "lina", besedilo: dolgOdgovor.slice(0, 2000), cas: ob(90) }, ...par("Novice dneva?", "Novice: naslov tujega vira", 120)]);
    // drug pogovor zacne 5 s po prvem z enakim stavkom in enakim odgovorom; svoj zapis ima 8 s po zacetku
    arhiv(dir, ID(2), [...par("Potrdi termin.", "Termin A je potrjen.", 200)]);
    await starZapis(dir, "Potrdi termin.", "Termin A je potrjen.", 6);
    await starZapis(dir, dolgo.trim().slice(0, 2000), "Dolgo A je sprejeto.", 66);
    await zapisiObrat({ seja: SEJA_ASISTENTA, vloga: "lina", besedilo: dolgOdgovor, cas: ob(91) }, { dir });
    await starZapis(dir, "Novice dneva?", "Prebrala sem novice dneva.", 126); // v spominu je namesto odgovora samo zapis: isti klic, isti cas
    await starZapis(dir, "Potrdi termin.", "Termin A je potrjen.", 206);
    await starZapis(dir, "Potrdi termin.", "Termin A je potrjen.", 86_400);
    await zapisiObrat({ seja: "klic-1", vloga: "uporabnik", besedilo: "Potrdi termin.", cas: ob(6) }, { dir });
    assert.deepEqual(await izbrisiArhiviranPogovor(token, ID(1), dir), { izbrisan: true });
    const ostalo = baza(dir, (db) => (db.prepare("SELECT seja, vloga, besedilo, cas FROM obrati ORDER BY id").all() as { seja: string; vloga: string; besedilo: string; cas: number }[]).map((r) => `${r.seja}|${r.vloga}|${r.besedilo}|${(r.cas - Date.parse(ob(0))) / 1000}`));
    assert.deepEqual(ostalo, [
      "asistent|uporabnik|Potrdi termin.|206", "asistent|lina|Termin A je potrjen.|206",
      "asistent|uporabnik|Potrdi termin.|86400", "asistent|lina|Termin A je potrjen.|86400",
      "klic-1|uporabnik|Potrdi termin.|6",
    ]);
  });

  it("dvom: zapis, ki je blizje enakemu stavku drugega pogovora, ostane; zapis z drugim besedilom ob bliznjem casu tudi", async () => {
    const { dir, token } = await priprava();
    arhiv(dir, ID(1), [{ vloga: "lastnik", besedilo: "Da.", cas: ob(0) }]); // zapisa v spominu nima (spomin je bil izklopljen)
    arhiv(dir, ID(2), [{ vloga: "lastnik", besedilo: "Da.", cas: ob(10) }]);
    await starZapis(dir, "Da.", "Shranjeno.", 13);
    await starZapis(dir, "Nekaj drugega", "V redu.", 2);
    await izbrisiArhiviranPogovor(token, ID(1), dir);
    assert.deepEqual(vSpominu(dir), ["Nekaj drugega", "V redu.", "Da.", "Shranjeno."]);
    // enak cas in vloga v dveh pogovorih: brez razlike v besedilu ne vemo, cigav je zapis
    arhiv(dir, ID(3), [{ vloga: "lastnik", besedilo: "Isti stavek", cas: ob(500) }]);
    arhiv(dir, ID(4), [{ vloga: "lastnik", besedilo: "Isti stavek", cas: ob(500) }]);
    await zapisiObrat({ seja: SEJA_ASISTENTA, vloga: "uporabnik", besedilo: "Isti stavek", cas: ob(500) }, { dir });
    await izbrisiArhiviranPogovor(token, ID(3), dir);
    assert.ok(vSpominu(dir).includes("Isti stavek"));
    // star zapis najdemo le do 5 minut po sporocilu
    arhiv(dir, ID(5), [{ vloga: "lastnik", besedilo: "Pocasen odgovor", cas: ob(1000) }, { vloga: "lastnik", besedilo: "Prepozen zapis", cas: ob(2000) }]);
    await starZapis(dir, "Pocasen odgovor", "Prvi.", 1240);
    await starZapis(dir, "Prepozen zapis", "Drugi.", 2360);
    await izbrisiArhiviranPogovor(token, ID(5), dir);
    assert.deepEqual(vSpominu(dir).slice(-3), ["Isti stavek", "Prepozen zapis", "Drugi."]);
  });

  it("spomin ne uspe (zaklenjen: poskusi znova; neberljiv: razlog »spomin«): arhiv ostane, lastnik dobi napako", async () => {
    const { dir, token } = await priprava();
    await reci(dir, "Skrivnostni Kvakograd", "Zapisano.", 0);
    const { id } = await novPogovor(token, dir);
    const zapora = new DatabaseSync(path.join(dir, "spomin.sqlite"));
    try {
      zapora.exec("BEGIN IMMEDIATE");
      await assert.rejects(() => izbrisiArhiviranPogovor(token, id, dir));
      zapora.exec("ROLLBACK");
    } finally { zapora.close(); }
    assert.equal((await seznamPogovorov(token, dir)).length, 1);
    zapriVseSpominBaze();
    const zdrava = readFileSync(path.join(dir, "spomin.sqlite"));
    writeFileSync(path.join(dir, "spomin.sqlite"), "to ni baza, ampak nekaj drugega");
    assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: false, razlog: "spomin" });
    assert.equal((await seznamPogovorov(token, dir)).length, 1);
    // ko je baza spet dosegljiva, ponovni poskus uspe v celoti
    writeFileSync(path.join(dir, "spomin.sqlite"), zdrava);
    assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: true });
    assert.deepEqual(vSpominu(dir), []);
    // sicer pomaga izbris vsega spomina, kot pove vmesnik: z njim gredo vsi prejsnji pogovori, trenutni ostane
    const b = await priprava();
    await reci(b.dir, "Skrivnostni Kvakograd", "Zapisano.", 0);
    const stari = (await novPogovor(b.token, b.dir)).id;
    await reci(b.dir, "Trenutni pogovor", "Prav.", 100);
    zapriVseSpominBaze();
    writeFileSync(path.join(b.dir, "spomin.sqlite"), "to ni baza, ampak nekaj drugega");
    assert.deepEqual(await izbrisiArhiviranPogovor(b.token, stari, b.dir), { izbrisan: false, razlog: "spomin" });
    await izbrisiSpominPogovorov(b.token, b.dir);
    assert.deepEqual([await seznamPogovorov(b.token, b.dir), kje(b.dir, "Kvakograd"), (await asistentZgodovina(b.token, b.dir)).length], [[], [], 2]);
  });

  it("neberljivo stanje sinhronizacije izbrisa ne ustavi (takrat stoji tudi sinhronizacija); neuspel zapis stanja ga, ponovni poskus izbrise vse", async () => {
    for (const neberljivo of [true, false]) {
      const { dir, token } = await priprava();
      await reci(dir, "Skrivnostni Kvakograd", "Zapisano.", 0);
      await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null }, dir);
      const { id } = await novPogovor(token, dir);
      const odrezana: PogovorSinhron = { vloga: "lina", besedilo: "Odrezan Kvakograd", cas: ob(9_999) }; // meja je ne pokrije
      writeFileSync(path.join(dir, ARHIV_POGOVORA), `${JSON.stringify({ ...odrezana, pogovor: id })}\n`);
      if (neberljivo) writeFileSync(path.join(dir, "sinhron-telefon.json"), "{pokvarjeno");
      else {
        const { rename } = fsp;
        fsp.rename = async (a, b) => { if (String(b).endsWith("sinhron-telefon.json")) throw new Error("poln disk"); return rename(a, b); };
        syncBuiltinESMExports();
        try { await assert.rejects(() => izbrisiArhiviranPogovor(token, id, dir), /poln disk/); } finally { fsp.rename = rename; syncBuiltinESMExports(); }
        assert.equal((await seznamPogovorov(token, dir)).length, 1);
      }
      assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: true });
      assert.deepEqual([await seznamPogovorov(token, dir), vSpominu(dir), existsSync(path.join(dir, ARHIV_POGOVORA))], [[], [], false]);
      if (neberljivo) continue;
      await izmenjajSinhron({ rev: 0, klici: [], pogovor: [odrezana], navodila: null }, dir);
      assert.deepEqual(await asistentZgodovina(token, dir), [], "odrezanega telefon ne vrne tudi po ponovnem poskusu");
    }
  });

  it("deluje ob izklopljenem spominu (po ponovnem vklopu izmenjave ni) in brez baze (baza ne nastane)", async () => {
    const { dir, token } = await priprava();
    await reci(dir, "Skrivnostni Kvakograd", "Zapisano.", 0);
    const { id } = await novPogovor(token, dir);
    await nastaviSpominBaze(false, dir);
    assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: true });
    await nastaviSpominBaze(true, dir);
    assert.equal(await prikliciSpomin(dir, "Kvakograd"), "");
    const b = await priprava();
    arhiv(b.dir, ID(1), par("Brez baze", "Prav.", 0));
    assert.deepEqual(await izbrisiArhiviranPogovor(b.token, ID(1), b.dir), { izbrisan: true });
    assert.equal(existsSync(path.join(b.dir, "spomin.sqlite")), false);
    assert.deepEqual(await seznamPogovorov(b.token, b.dir), []);
  });

  it("odrezana sporocila pogovora (nad mejo) gredo z njim, tudi ce je bil vmes nadaljevan; odrezana drugega pogovora ostanejo", async () => {
    const { dir, token } = await priprava();
    const napolni = async (ime: string, od: number) => {
      await reci(dir, `${ime} prvo vprasanje`, `${ime} prvi odgovor`, od);
      for (let i = 0; i < MEJA_SPOROCIL; i++) await dodajSporociloLine(dir, `${ime} polnilo ${i}`);
    };
    await napolni("KvakA", 0);
    const a = (await novPogovor(token, dir)).id;
    await napolni("KvakB", 5000);
    const b = (await novPogovor(token, dir)).id;
    await nadaljujArhiviranPogovor(token, a, dir); // A se nadaljuje po B: odrezana A so pred in za B
    for (let i = 0; i < MEJA_SPOROCIL; i++) await dodajSporociloLine(dir, `KvakA nadaljevanje ${i}`);
    const a2 = (await novPogovor(token, dir)).id;
    assert.equal((await isciPogovore(token, "KvakA prvo vprasanje", dir)).length, 1, "izhodisce: odrezano je v iskanju");
    await izbrisiArhiviranPogovor(token, b, dir);
    assert.deepEqual(kje(dir, "KvakB"), []);
    assert.equal((await isciPogovore(token, "KvakA prvo vprasanje", dir)).length, 1, "odrezana sporocila drugega pogovora ostanejo");
    assert.deepEqual(vSpominu(dir), ["KvakA prvo vprasanje", "KvakA prvi odgovor"]);
    await izbrisiArhiviranPogovor(token, a2, dir);
    assert.deepEqual(kje(dir, "KvakA"), []);
    assert.deepEqual(vSpominu(dir), []);
  });

  it("neoznacene odrezane in umaknjene vrstice (Lina do 0.2.64): samo tiste tik pred obrezanim pogovorom; kratek pogovor tujih ne vzame", async () => {
    const { dir, token } = await priprava();
    const poln = (ime: string, od: number) => Array.from({ length: MEJA_SPOROCIL }, (_, i): SporociloAsistenta => ({ vloga: "lina", besedilo: `${ime} ${i}`, cas: ob(od + i) }));
    arhiv(dir, ID(1), poln("prvi", 100));
    arhiv(dir, ID(2), poln("drugi", 1100));
    arhiv(dir, ID(3), par("tretji", "tretji odgovor", 2100));
    const vrstica = (besedilo: string, s: number) => JSON.stringify({ vloga: "lina", besedilo, cas: ob(s) });
    const oznacena = JSON.stringify({ vloga: "lina", besedilo: "umaknjeno iz nadaljevanja drugega", cas: ob(2101), pogovor: ID(2) }); // oznaka velja pred sosedstvom
    writeFileSync(path.join(dir, ARHIV_POGOVORA), [vrstica("odrezano prvega", 50), vrstica("odrezano drugega", 1050), "{pokvarjena vrstica", vrstica("odrezano neznanega", 2050)].join("\n") + "\n");
    writeFileSync(path.join(dir, "pogovor-zavrzeno.jsonl"), [vrstica("umaknjeno prvega", 150), vrstica("umaknjeno drugega", 1150), vrstica("umaknjeno tretjega", 2099), oznacena].join("\n") + "\n");
    await starZapis(dir, "vprasanje drugega", "odrezano drugega", 1052);
    await izbrisiArhiviranPogovor(token, ID(3), dir);
    assert.match(beri(dir, ARHIV_POGOVORA), /odrezano neznanega/);
    assert.deepEqual(beri(dir, "pogovor-zavrzeno.jsonl").trim().split("\n"), [vrstica("umaknjeno prvega", 150), vrstica("umaknjeno drugega", 1150), oznacena]);
    await izbrisiArhiviranPogovor(token, ID(2), dir);
    assert.deepEqual(beri(dir, ARHIV_POGOVORA).trim().split("\n"), [vrstica("odrezano prvega", 50), "{pokvarjena vrstica", vrstica("odrezano neznanega", 2050)]);
    assert.equal(beri(dir, "pogovor-zavrzeno.jsonl"), `${vrstica("umaknjeno prvega", 150)}\n`);
    assert.deepEqual(vSpominu(dir), []);
  });

  it("neoznacena umaknjena izmenjava brez ponovitve gre s pogovorom, ki je tik pred njo: iz spomina in dnevnika umika", async () => {
    for (const poNjem of [[], par("Drug pogovor", "Ostane.", 1000)]) {
      const { dir, token } = await priprava();
      arhiv(dir, ID(1), par("Prvi pogovor", "Prvi odgovor", 0));
      if (poNjem.length) arhiv(dir, ID(2), poNjem);
      const umaknjena = par("Kje je Kvakograd?", "Kvakograd je na severu.", 100);
      writeFileSync(path.join(dir, "pogovor-zavrzeno.jsonl"), umaknjena.map((s) => `${JSON.stringify(s)}\n`).join(""));
      await starZapis(dir, "Prvi pogovor", "Prvi odgovor", 6);
      await starZapis(dir, "Kje je Kvakograd?", "Kvakograd je na severu.", 106); // Lina do 0.2.64 umaknjenega ni vzela iz spomina
      if (poNjem.length) await starZapis(dir, "Drug pogovor", "Ostane.", 1006);
      await izbrisiArhiviranPogovor(token, ID(1), dir);
      assert.equal(await prikliciSpomin(dir, "Kvakograd"), "");
      assert.deepEqual(kje(dir, "Kvakograd"), []);
      assert.deepEqual(vSpominu(dir), poNjem.map((s) => s.besedilo));
    }
  });

  // najdba pregleda: meja, ki ni sla nikoli nazaj, je ob uri v prihodnosti ustavila sprejem do tistega casa
  it("ura, ki prehiteva: naslednji »Nov pogovor« spet sprejme sporocila s telefona, izbrisano sporocilo iz prihodnosti se ne vrne", async () => {
    const { dir, token } = await priprava();
    const cez = (ms: number) => new Date(Date.now() + ms).toISOString();
    const zTelefona = (...pogovor: PogovorSinhron[]) => izmenjajSinhron(preveriZahtevo({ rev: 0, klici: [], pogovor, navodila: null }), dir);
    const prehiteva: PogovorSinhron = { vloga: "lastnik", besedilo: "Kvakograd iz prihodnosti", cas: cez(20 * 3_600_000) };
    await zTelefona(prehiteva);
    const { id } = await novPogovor(token, dir);
    await dodajSporociloLine(dir, "sporocilo na racunalniku");
    await izbrisiArhiviranPogovor(token, id, dir);
    await novPogovor(token, dir);
    await zTelefona(prehiteva, { vloga: "lastnik", besedilo: "novo s telefona", cas: cez(1000) });
    assert.deepEqual((await asistentZgodovina(token, dir)).map((s) => s.besedilo), ["novo s telefona"]);
    assert.deepEqual(vSpominu(dir), ["novo s telefona"]);
    assert.deepEqual(kje(dir, "Kvakograd"), []);
  });

  it("izbrisanega, ki ga meja ne pokrije (sla je nazaj), telefon ne vrne; isto sporocilo v trenutnem pogovoru ostane", async () => {
    const { dir, token } = await priprava();
    const [prvo, drugo]: PogovorSinhron[] = par("Kvakograd s telefona", "Oboje imata oba pogovora", 100);
    const zTelefona = (...pogovor: PogovorSinhron[]) => izmenjajSinhron({ rev: 0, klici: [], pogovor, navodila: null }, dir);
    await zTelefona(prvo!, drugo!);
    const { id } = await novPogovor(token, dir);
    pisi(dir, "pogovor-meja.json", { cas: ob(0) }); // kot Lina do 0.2.64 ali »Nov pogovor«, ko je ura telefona prehitevala
    pisi(dir, "asistent.json", [drugo]);
    await izbrisiArhiviranPogovor(token, id, dir);
    await zTelefona(prvo!, drugo!);
    assert.deepEqual((await asistentZgodovina(token, dir)).map((s) => s.besedilo), ["Oboje imata oba pogovora"]);
    assert.deepEqual(vSpominu(dir), ["Oboje imata oba pogovora"]);
    assert.deepEqual(kje(dir, "Kvakograd"), []);
  });

  it("po izbrisu telefon pogovora ne vrne, tudi po nadaljevanju starejsega pogovora", async () => {
    const { dir, token } = await priprava();
    const prvi = par("prvi pogovor", "prvi odgovor", 0);
    const drugi = par("Kvakograd s telefona", "Zapisala sem.", 100);
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: prvi, navodila: null }, dir);
    const a = (await novPogovor(token, dir)).id;
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: drugi, navodila: null }, dir);
    await nadaljujArhiviranPogovor(token, a, dir); // drugi gre v arhiv
    const b = (await seznamPogovorov(token, dir))[0]!.id;
    await novPogovor(token, dir); // prvi, starejsi od drugega, gre nazaj v arhiv
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [...prvi, ...drugi], navodila: null }, dir);
    assert.deepEqual(await asistentZgodovina(token, dir), [], "ze pred izbrisom ne pride v trenutni pogovor, kjer bi po izbrisu ostal");
    await izbrisiArhiviranPogovor(token, b, dir);
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [...prvi, ...drugi], navodila: null }, dir);
    assert.deepEqual(await asistentZgodovina(token, dir), []);
    assert.equal(await prikliciSpomin(dir, "Kvakograd"), "");
    assert.deepEqual(kje(dir, "Kvakograd"), []);
  });

  it("»Nov pogovor« med povzemanjem: povzetek starega pogovora ne pride v novega in ne prezivi izbrisa", async () => {
    const { dir, token } = await priprava();
    const zgodovina = Array.from({ length: 15 }, (_, i) => par(`vprasanje ${i} ${"x".repeat(200)}`, `odgovor ${i}`, i * 10)).flat();
    pisi(dir, "asistent.json", zgodovina);
    await posodobiPovzetek(dir, zgodovina, { key: "k" }, async () => { await novPogovor(token, dir); return { ok: true, text: "Povzetek o Kvakogradu." }; });
    assert.equal(await preberiPovzetek(dir, true), "");
  });

  it("vmesnik: napaka izbrisa ni »Ni zadetkov«, potrditev pove resnico v obeh jezikih", () => {
    const vir = readFileSync(path.join(import.meta.dirname, "../../components/lina2/prejsnji-pogovori.tsx"), "utf8");
    assert.match(vir, /if \(!r\?\.izbrisan\) \{ setNiIzbrisan\(r\?\.razlog === "spomin" \? "pogovorNiIzbrisanSpomin" : r\?\.razlog === "nadaljevan" \? "pogovorNiIzbrisanNadaljevan" : "pogovorNiIzbrisan"\); return; \}/);
    assert.match(vir, /niIzbrisan \? <p role="alert">\{t\(niIzbrisan\)\}/);
    const v = besedila as unknown as Record<"sl" | "en", Record<string, string>>;
    assert.match(v.sl.pogovorIzbrisiPotrdi!, /na tem računalniku.*spomin.*telefonu.*varnostne kopije/s);
    assert.match(v.en.pogovorIzbrisiPotrdi!, /on this computer.*memory.*phone.*backup/s);
    assert.match(v.sl.pogovorNiIzbrisan!, /ni izbrisan/);
    assert.match(v.en.pogovorNiIzbrisan!, /not deleted/);
    // »Poskusi znova« samo, kadar ponovni poskus lahko pomaga; izbris vsega spomina vzame vse prejsnje pogovore
    assert.match(v.sl.pogovorNiIzbrisanSpomin!, /ni izbrisan.*vsi prejšnji pogovori/s);
    assert.match(v.en.pogovorNiIzbrisanSpomin!, /not deleted.*all previous conversations/s);
    for (const j of ["sl", "en"] as const) {
      for (const k of ["pogovorNiIzbrisanSpomin", "pogovorNiIzbrisanNadaljevan"]) assert.doesNotMatch(v[j][k]!, /Poskusi znova|Try again/);
      // gumb se imenuje natanko tako kot v Nastavitvah
      assert.ok(v[j].pogovorNiIzbrisanSpomin!.includes((j === "sl" ? sl2 : en2).spominIzbrisi));
    }
  });
});

describe("»Uredi in poslji znova«: umaknjena izmenjava", () => {
  const zacetek = async () => {
    const p = await priprava();
    await reci(p.dir, "Kdaj pride mizar?", "Mizar pride v torek.", 0);
    await reci(p.dir, "Kje bo sestanek?", "Sestanek bo v Kvakogradu.", 100);
    return p;
  };

  it("ni vec v spominu, prejsnja izmenjava ostane, umaknjeno je v pogovor-zavrzeno.jsonl; ponovno poslano je v spominu enkrat", async () => {
    const { dir, token } = await zacetek();
    const r = await pripraviPonovitev(token, dir);
    assert.equal(r.ok && r.besedilo, "Kje bo sestanek?");
    assert.deepEqual(vSpominu(dir), ["Kdaj pride mizar?", "Mizar pride v torek."]);
    assert.equal(vIndeksu(dir, "kvakogradu"), 0);
    assert.deepEqual(kje(dir, "Kvakogradu"), ["pogovor-zavrzeno.jsonl"]);
    await reci(dir, "Kje bo sestanek?", "V pisarni.", 200);
    assert.deepEqual(vSpominu(dir), ["Kdaj pride mizar?", "Mizar pride v torek.", "Kje bo sestanek?", "V pisarni."]);
    // z izbrisom pogovora gre tudi umaknjeno iz njega
    const { id } = await novPogovor(token, dir);
    await izbrisiArhiviranPogovor(token, id, dir);
    assert.deepEqual(kje(dir, "Kvakogradu"), []);
  });

  it("star zapis: isti stavek prejsnje izmenjave ostane", async () => {
    const { dir, token } = await priprava();
    pisi(dir, "asistent.json", [...par("Nadaljuj.", "Prvi del.", 0), ...par("Nadaljuj.", "Drugi del.", 20)]);
    await starZapis(dir, "Nadaljuj.", "Prvi del.", 7);
    await starZapis(dir, "Nadaljuj.", "Drugi del.", 27);
    assert.equal((await pripraviPonovitev(token, dir)).ok, true);
    assert.deepEqual(vSpominu(dir), ["Nadaljuj.", "Prvi del."]);
  });

  it("povzetek, ki jo zajema, se zavrze; starejsi ostane; povzetek v nastajanju se ne zapise", async () => {
    for (const [zajema, ostane] of [[ob(104), ""], [ob(100), ""], ["pokvarjeno", ""], [ob(4), "Povzetek."]] as const) {
      const { dir, token } = await zacetek();
      pisi(dir, "asistent-povzetek.json", { do: zajema, doStevilo: 1, besedilo: "Povzetek." });
      await pripraviPonovitev(token, dir);
      assert.equal(await preberiPovzetek(dir, true), ostane, String(zajema));
    }
    const { dir, token } = await priprava();
    const zgodovina = Array.from({ length: 15 }, (_, i) => par(`vprasanje ${i} ${"x".repeat(200)}`, `odgovor ${i}`, i * 10)).flat();
    pisi(dir, "asistent.json", zgodovina);
    await posodobiPovzetek(dir, zgodovina, { key: "k" }, async () => { assert.equal((await pripraviPonovitev(token, dir)).ok, true); return { ok: true, text: "Povzetek z umaknjenim." }; });
    assert.equal(await preberiPovzetek(dir, true), "");
  });

  it("sinhronizacija s telefonom je ne vrne ne v pogovor ne v spomin", async () => {
    const { dir, token } = await zacetek();
    const naTelefonu = (await izmenjajSinhron({ rev: 0, klici: [], pogovor: [], navodila: null }, dir)).pogovor;
    assert.equal(naTelefonu.length, 4);
    await pripraviPonovitev(token, dir);
    for (const pogovor of [[], naTelefonu, naTelefonu]) await izmenjajSinhron({ rev: 0, klici: [], pogovor, navodila: null }, dir);
    assert.deepEqual((await asistentZgodovina(token, dir)).map((x) => x.besedilo), ["Kdaj pride mizar?", "Mizar pride v torek."]);
    assert.deepEqual(vSpominu(dir), ["Kdaj pride mizar?", "Mizar pride v torek."]);
    assert.deepEqual(kje(dir, "Kvakogradu"), ["pogovor-zavrzeno.jsonl"]);
    // nova izmenjava s telefona pride kot prej
    await izmenjajSinhron({ rev: 0, klici: [], pogovor: [{ vloga: "lastnik", besedilo: "novo s telefona", cas: ob(300) }], navodila: null }, dir);
    assert.equal((await asistentZgodovina(token, dir)).at(-1)!.besedilo, "novo s telefona");
  });

  it("neberljiv spomin umika ne ustavi (iz njega ni priklica); zaklenjen ga zavrne in nic se ne spremeni", async () => {
    const { dir, token } = await zacetek();
    const zapora = new DatabaseSync(path.join(dir, "spomin.sqlite"));
    const pred = beri(dir, "asistent.json");
    try {
      zapora.exec("BEGIN IMMEDIATE");
      const r = await pripraviPonovitev(token, dir);
      assert.deepEqual([r.ok, !r.ok && r.razlog, r.zgodovina.length], [false, "spomin", 4]);
      zapora.exec("ROLLBACK");
    } finally { zapora.close(); }
    assert.equal(beri(dir, "asistent.json"), pred);
    assert.equal(existsSync(path.join(dir, "pogovor-zavrzeno.jsonl")), false);
    zapriVseSpominBaze();
    const zdrava = readFileSync(path.join(dir, "spomin.sqlite"));
    writeFileSync(path.join(dir, "spomin.sqlite"), "to ni baza, ampak nekaj drugega");
    assert.equal((await pripraviPonovitev(token, dir)).ok, true);
    assert.equal((await asistentZgodovina(token, dir)).length, 2);
    // lastnik bazo obnovi iz svoje kopije: umaknjeno gre iz nje najpozneje z izbrisom pogovora
    zapriVseSpominBaze();
    writeFileSync(path.join(dir, "spomin.sqlite"), zdrava);
    await izbrisiArhiviranPogovor(token, (await novPogovor(token, dir)).id, dir);
    assert.deepEqual(vSpominu(dir), []);
    const vir = readFileSync(path.join(import.meta.dirname, "../../components/lina2/pogovor.tsx"), "utf8");
    assert.match(vir, /r\.razlog === "spomin" \? "pogovorPonoviSpomin"/);
    assert.match(vir, /pripraviPonovitevFn\([^;]*;\s*if \(!r\) \{ setNapaka\(/, "napaka streznika ni tiha");
  });
});

describe("»Izbriši vse pogovore iz spomina« po spremembi", () => {
  it("pocisti tudi oznacene odrezane in umaknjene vrstice", async () => {
    const { dir, token } = await priprava();
    await reci(dir, "Skrivnostni Kvakograd", "Prav.", 0);
    await pripraviPonovitev(token, dir);
    await izbrisiSpominPogovorov(token, dir);
    assert.deepEqual(kje(dir, "Kvakograd"), []);
  });
});
