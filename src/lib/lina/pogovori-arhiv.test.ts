/** F3: nov pogovor, seznam, iskanje, izbris; komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentZgodovina, dodajSporociloLine, vVrstiPogovora } from "./asistent-pogovor.server.ts";
import { izmenjajSinhron } from "./sinhron-telefon.server.ts";
import { setupOwner } from "./auth.server.ts";
import { ARHIV_POGOVORA, izbrisiSpominPogovorov } from "./spomin-pogovor.server.ts";
import { nadaljujArhiviranPogovor, isciPogovore, izbrisiArhiviranPogovor, naslovPogovora, novPogovor, preberiArhiviranPogovor, seznamPogovorov } from "./pogovori-arhiv.server.ts";

const s = (vloga: "lastnik" | "lina", besedilo: string) => ({ vloga, besedilo, cas: "2026-12-13T10:00:00.000Z" });

describe("F3: vec pogovorov", () => {
  it("naslov je prvo vprasanje, skrajsano; brez njega datum", () => {
    assert.equal(naslovPogovora([s("lina", "x"), s("lastnik", "  Kako je   vreme? ")]), "Kako je vreme?");
    assert.ok(naslovPogovora([s("lastnik", "a".repeat(200))]).length <= 60);
    assert.match(naslovPogovora([s("lina", "x")]), /2026-12-13/);
  });

  it("nov pogovor arhivira trenutnega, zacne praznega; seznam, branje, iskanje, izbris", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-pogovori-"));
    try {
      const token = await setupOwner("geslo-pogovori-1234", dir);
      assert.deepEqual(await novPogovor(token, dir), { id: null }, "prazen pogovor se ne arhivira");
      await dodajSporociloLine(dir, "Dogovor o rdecem zmaju");
      const { id } = await novPogovor(token, dir);
      assert.ok(id);
      assert.equal((await asistentZgodovina(token, dir)).length, 0, "nov pogovor je prazen");
      const seznam = await seznamPogovorov(token, dir);
      assert.equal(seznam.length, 1);
      assert.equal(seznam[0]!.stevilo, 1);
      assert.equal((await preberiArhiviranPogovor(token, id, dir))!.sporocila[0]!.besedilo, "Dogovor o rdecem zmaju");
      assert.equal((await isciPogovore(token, "RDECEM", dir)).length, 1, "iskanje brez razlike velikosti crk");
      assert.equal((await isciPogovore(token, "ni-tega", dir)).length, 0);
      assert.equal((await isciPogovore(token, "r", dir)).length, 0, "prekratko iskanje");
      assert.equal(await preberiArhiviranPogovor(token, "../../auth", dir), null, "id ni pot");
      assert.deepEqual(await izbrisiArhiviranPogovor(token, "../x", dir), { izbrisan: false });
      assert.deepEqual(await izbrisiArhiviranPogovor(token, id, dir), { izbrisan: true });
      assert.equal((await seznamPogovorov(token, dir)).length, 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("brez lastnikovega zetona ne gre; izbris spomina pocisti tudi arhive", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-pogovori-"));
    try {
      const token = await setupOwner("geslo-pogovori-1234", dir);
      await dodajSporociloLine(dir, "zasebno");
      const { id } = await novPogovor(token, dir);
      await assert.rejects(() => seznamPogovorov("napacen", dir));
      await assert.rejects(() => novPogovor(null, dir));
      writeFileSync(path.join(dir, "pogovor-arhiv-nepravi.json"), "{}");
      await izbrisiSpominPogovorov(token, dir);
      assert.equal(existsSync(path.join(dir, `pogovor-arhiv-${id}.json`)), false);
      assert.equal(existsSync(path.join(dir, "pogovor-arhiv-nepravi.json")), true, "tuje datoteke se ne brisejo");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("F3: nadaljevanje starega pogovora in iskanje po odrezanih sporocilih", () => {
  it("nadaljuj: trenutni gre v arhiv, stari je spet trenutni z vsemi sporocili; nic se ne izgubi", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-pogovori-"));
    try {
      const token = await setupOwner("geslo-pogovori-1234", dir);
      await dodajSporociloLine(dir, "stari pogovor ena");
      const { id: stari } = await novPogovor(token, dir);
      await dodajSporociloLine(dir, "trenutni pogovor");
      const r = await nadaljujArhiviranPogovor(token, stari, dir);
      assert.equal(r.ok, true);
      assert.deepEqual((await asistentZgodovina(token, dir)).map((x) => x.besedilo), ["stari pogovor ena"]);
      const seznam = await seznamPogovorov(token, dir);
      assert.equal(seznam.length, 1, "trenutni pogovor je zdaj v arhivu, stari ni vec v njem");
      assert.equal((await preberiArhiviranPogovor(token, seznam[0]!.id, dir))!.sporocila[0]!.besedilo, "trenutni pogovor");
      assert.deepEqual(await nadaljujArhiviranPogovor(token, "../x", dir), { ok: false, zgodovina: [] });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("iskanje najde tudi sporocila, odrezana ob rezu (asistent-arhiv.jsonl)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-pogovori-"));
    try {
      const token = await setupOwner("geslo-pogovori-1234", dir);
      writeFileSync(path.join(dir, ARHIV_POGOVORA), JSON.stringify({ vloga: "lina", besedilo: "Dogovor o modrem slonu", cas: "2026-01-01T10:00:00.000Z" }) + "\n");
      const z = await isciPogovore(token, "MODREM", dir);
      assert.equal(z.length, 1);
      assert.equal(z[0]!.id, "izrezano");
      assert.match(z[0]!.izsek, /modrem slonu/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("F3: nov pogovor in sinhronizacija s telefonom", () => {
  it("stara sporocila s telefona ne pridejo nazaj v pogovor; nova (po meji) pridejo", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-pogovori-"));
    try {
      const token = await setupOwner("geslo-pogovori-1234", dir);
      const stara = { vloga: "lastnik" as const, besedilo: "staro s telefona", cas: "2026-12-13T09:00:00.000Z" };
      await izmenjajSinhron({ rev: 0, klici: [], pogovor: [stara], navodila: null }, dir);
      assert.deepEqual((await asistentZgodovina(token, dir)).map((x) => x.besedilo), ["staro s telefona"]);
      await novPogovor(token, dir);
      const o1 = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [stara], navodila: null }, dir);
      assert.deepEqual((await asistentZgodovina(token, dir)).map((x) => x.besedilo), [], "staro ne pride nazaj");
      assert.equal(o1.pogovor.length, 0, "telefon ne dobi starih");
      const novo = { vloga: "lastnik" as const, besedilo: "novo s telefona", cas: "2099-01-01T00:00:00.000Z" };
      const o2 = await izmenjajSinhron({ rev: 0, klici: [], pogovor: [novo], navodila: null }, dir);
      assert.deepEqual(o2.pogovor.map((x) => x.besedilo), ["novo s telefona"]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("Pregled 0250 N11: nadaljevanje arhiva v eni vrsti", () => {
  it("sporocilo, ki pride med arhiviranjem in vrnitvijo, se ne izgubi", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lina-n11-"));
    try {
      const token = await setupOwner("geslo-pogovori-1234", dir);
      await dodajSporociloLine(dir, "stari pogovor");
      const { id } = await novPogovor(token, dir);
      await dodajSporociloLine(dir, "trenutni pogovor");
      let spusti = () => {};
      const vrata = new Promise<void>((r) => { spusti = r; });
      void vVrstiPogovora(dir, () => vrata); // vrsta zasedena, dokler se ne spusti
      const nadaljuj = nadaljujArhiviranPogovor(token, id, dir);
      await new Promise((r) => setTimeout(r, 150)); // nadaljuj je ze v vrsti
      const vmes = dodajSporociloLine(dir, "sporocilo vmes");
      spusti();
      await Promise.all([nadaljuj, vmes]);
      const v = (await asistentZgodovina(token, dir)).map((x) => x.besedilo);
      const vArhivu = (await isciPogovore(token, "sporocilo vmes", dir)).length > 0;
      assert.ok(v.includes("sporocilo vmes") || vArhivu, `izgubljeno: ${JSON.stringify(v)}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
