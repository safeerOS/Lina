/** F3: nov pogovor, seznam, iskanje, izbris; komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { asistentZgodovina, dodajSporociloLine } from "./asistent-pogovor.server.ts";
import { setupOwner } from "./auth.server.ts";
import { izbrisiSpominPogovorov } from "./spomin-pogovor.server.ts";
import { isciPogovore, izbrisiArhiviranPogovor, naslovPogovora, novPogovor, preberiArhiviranPogovor, seznamPogovorov } from "./pogovori-arhiv.server.ts";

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
