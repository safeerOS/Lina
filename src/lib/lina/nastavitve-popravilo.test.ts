/** Lastnik 9. 12. 2026: »Datoteka nastavitev ne sme biti pokvarjena, popravi jo« - asistent-telefon.json se popravi sam. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { KOPIJA_NASTAVITEV, NASTAVITVE_ASISTENTA, dovoliOcenoIzida, globalLinkVklopljen } from "./asistent-telefon.server.ts";

test("pokvarjena datoteka se popravi iz kopije zadnjega dobrega zapisa (tudi izklopljen Global Link ostane izklopljen)", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-nast-"));
  await writeFile(path.join(dir, KOPIJA_NASTAVITEV), JSON.stringify({ vklop: true, ocenaIzida: true, globalLink: false }));
  await writeFile(path.join(dir, NASTAVITVE_ASISTENTA), "{pokvarj");
  assert.equal(await globalLinkVklopljen(dir), false);
  assert.equal(await dovoliOcenoIzida(dir), true);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, NASTAVITVE_ASISTENTA), "utf8")), { vklop: true, ocenaIzida: true, globalLink: false });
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
