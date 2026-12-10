/** Lastnik 9. 12. 2026: »Datoteka nastavitev ne sme biti pokvarjena, popravi jo« - asistent-telefon.json se popravi sam. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { KOPIJA_NASTAVITEV, NASTAVITVE_ASISTENTA, dovoliOcenoIzida, globalLinkVklopljen, ponastaviAsistenta, shraniAsistenta } from "./asistent-telefon.server.ts";

test("pokvarjena datoteka se popravi iz kopije zadnjega dobrega zapisa (tudi izklopljen Global Link ostane izklopljen)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-nast-"));
  await writeFile(path.join(dir, KOPIJA_NASTAVITEV), JSON.stringify({ vklop: true, ocenaIzida: true, globalLink: false }));
  await writeFile(path.join(dir, NASTAVITVE_ASISTENTA), "{pokvarj");
  assert.equal(await globalLinkVklopljen(dir), false);
  // N5b: popravilo iz kopije je fail-closed - ocenaIzida iz kopije se ne obnovi, lastnik jo vklopi znova
  assert.equal(await dovoliOcenoIzida(dir), false);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, NASTAVITVE_ASISTENTA), "utf8")), { vklop: true, ocenaIzida: false, globalLink: false, samodejniAgenti: false });
  await stat(path.join(dir, `${NASTAVITVE_ASISTENTA}.pokvarjen`));
});

test("brez kopije: pokvarjena gre na stran, zapisejo se varne nastavitve - datoteka ni vec pokvarjena", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-nast-"));
  await writeFile(path.join(dir, NASTAVITVE_ASISTENTA), "[]");
  assert.equal(await dovoliOcenoIzida(dir), false);
  const zdaj = JSON.parse(await readFile(path.join(dir, NASTAVITVE_ASISTENTA), "utf8"));
  assert.equal(typeof zdaj, "object");
  assert.equal(Array.isArray(zdaj), false);
  assert.equal(zdaj.ocenaIzida, false);
});

test("popravilo iz zastarele kopije ne vklopi vec Global Linka: obcutljive zastavice so fail-closed (N5b)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-nast-"));
  await writeFile(path.join(dir, NASTAVITVE_ASISTENTA), JSON.stringify({ vklop: true, ocenaIzida: false, globalLink: false, samodejniAgenti: false }));
  await writeFile(path.join(dir, KOPIJA_NASTAVITEV), JSON.stringify({ vklop: true, ocenaIzida: true, globalLink: true, samodejniAgenti: true }));
  await writeFile(path.join(dir, NASTAVITVE_ASISTENTA), "{pokvarj");
  assert.equal(await globalLinkVklopljen(dir), false, "kopija z globalLink:true ne sme vec vklopiti Global Linka");
  assert.equal(await dovoliOcenoIzida(dir), false, "kopija z ocenaIzida:true ne sme vec vklopiti ocene izida");
  const zdaj = JSON.parse(await readFile(path.join(dir, NASTAVITVE_ASISTENTA), "utf8"));
  assert.equal(zdaj.globalLink, false);
  assert.equal(zdaj.ocenaIzida, false);
  assert.equal(zdaj.samodejniAgenti, false);
});

test("zapis nastavitev pusti kopijo enako glavni (N5a)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-nast-"));
  try {
    const token = await setupOwner("geslo-nast-1234", dir);
    const s = await shraniAsistenta(token, { vklop: false, naslov: "127.0.0.1", vrata: 8446, ocenaIzida: false, globalLink: false, samodejniAgenti: false }, dir);
    assert.equal(s.vklop, false);
    const glavna = JSON.parse(await readFile(path.join(dir, NASTAVITVE_ASISTENTA), "utf8"));
    const kopija = JSON.parse(await readFile(path.join(dir, KOPIJA_NASTAVITEV), "utf8"));
    assert.deepEqual(kopija, glavna);
  } finally {
    await ponastaviAsistenta();
    await rm(dir, { recursive: true, force: true });
  }
});
