import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { kopijaPredPrepisom } from "./kopije-prepisov.server.ts";
import { OZNAKA_NEPREVERJENO } from "./orkestrator.ts";
import { dnevnikDela, zabeleziDelo } from "./dnevnik-dela.server.ts";

test("dnevnik dela: spremembe iz klicev, skrivnost zakrita, besedilo po nezaupanem se ne prepiše, samo lastnik", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-dnevnik-"));
  try {
    const zeton = await setupOwner("geslo-dnevnik-123", dir);
    const s = {
      id: "o-1", cilj: "PROJEKT p-ab12: Zapiši ključ sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n\n[Pripravljena delovna mapa: /x]", faza: "koncano", razlog: "dosezeno",
      odgovor: "Zapisano.", odprti: [], odlozeni: [],
      sporocila: [
        { vloga: "asistent", klici: [{ id: "k1", ime: "zapisi_datoteko", argumenti: { pot: "/x/a.txt" } }] },
        { vloga: "orodje", id: "k1", ime: "zapisi_datoteko", rezultat: "ok" },
      ],
    } as never;
    await zabeleziDelo(dir, s, () => "pisanje" as never);
    await zabeleziDelo(dir, { ...(s as object), id: "o-2", faza: "napaka", okuzeno: true } as never, () => "pisanje" as never);
    await zabeleziDelo(dir, s, () => "pisanje" as never);
    const d = await dnevnikDela(zeton, dir);
    assert.deepEqual(d.teden, { vse: 2, uspele: 1 });
    assert.equal(d.zapisi.length, 2);
    const [prvi, drugi] = d.zapisi; // o-1 se je končala znova, zato je najnovejša
    assert.equal(drugi!.porocilo, null);
    assert.equal(prvi!.porocilo, "Zapisano.");
    assert.match(prvi!.spremembe.join(), /zapisi_datoteko .*a\.txt/);
    assert.doesNotMatch(prvi!.cilj, /AAAAAAAAAA|PROJEKT|delovna mapa/);
    await assert.rejects(dnevnikDela(null, dir));

    // delavec je končal, narejeno pa ni (odgovor »NI NAREJENO«): dnevnik ne sme šteti uspeha
    await zabeleziDelo(dir, { ...(s as object), id: "o-4", razlog: "neuspeh", odgovor: "NI NAREJENO: brez preizkusov." } as never, () => "pisanje" as never);
    assert.deepEqual((await dnevnikDela(zeton, dir)).teden, { vse: 3, uspele: 1 });

    await zabeleziDelo(dir, { ...(s as object), id: "o-3", odgovor: `A. ${OZNAKA_NEPREVERJENO} B. ${OZNAKA_NEPREVERJENO}` } as never, () => "pisanje" as never);
    const datoteka = path.join(dir, "vir.txt");
    await writeFile(datoteka, "staro", "utf8");
    const k = await kopijaPredPrepisom(dir, datoteka, "preizkus");
    assert.ok(k.ok && k.id);
    const prej = await dnevnikDela(zeton, dir);
    assert.equal(prej.zapisi[0]!.nepreverjene, 2);
    assert.deepEqual(prej.kopije, { vse: 1, pokvarjene: [] });
    assert.equal(typeof prej.racunalnik.obremenitev, "number");
    await writeFile(path.join(dir, "kopije-prepisov", `${k.id}.kopija`), "pokvarjeno", "utf8");
    assert.equal((await dnevnikDela(zeton, dir)).kopije.pokvarjene.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
