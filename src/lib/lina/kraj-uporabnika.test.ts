import assert from "node:assert/strict";
import { access, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { cistKraj, DATOTEKA_KRAJA, krajIzCasovnegaPasu, krajUporabnika, preberiKrajUporabnika, shraniKrajUporabnika } from "./kraj-uporabnika.server.ts";

test("casovni pas: mesto iz imena pasu, UTC in Etc brez kraja", () => {
  assert.equal(krajIzCasovnegaPasu("Europe/Ljubljana"), "Ljubljana");
  assert.equal(krajIzCasovnegaPasu("America/Argentina/Buenos_Aires"), "Buenos Aires");
  for (const p of ["UTC", "Etc/GMT+1", "", "Europe/../x", "Europe/Ljubljana\nx"]) assert.equal(krajIzCasovnegaPasu(p), null, p);
});

test("cist kraj: dolzina, presledki, kontrolni znaki", () => {
  assert.equal(cistKraj("  Novo   mesto "), "Novo mesto");
  for (const v of ["a", "   ", "x".repeat(121), "Kranj\u0000", "Kr\u202Eanj", "<b>", 5, null]) assert.equal(cistKraj(v), null, String(v));
});

test("vpisani kraj ima prednost pred casovnim pasom; pokvarjena datoteka ne zrusi", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kraj-"));
  assert.deepEqual(await krajUporabnika(dir, "Europe/Vienna"), { kraj: "Vienna", vir: "sistem" });
  assert.equal(await krajUporabnika(dir, "UTC"), null);
  await writeFile(path.join(dir, DATOTEKA_KRAJA), JSON.stringify({ kraj: " Celje " }));
  assert.deepEqual(await krajUporabnika(dir, "Europe/Vienna"), { kraj: "Celje", vir: "nastavitev" });
  await writeFile(path.join(dir, DATOTEKA_KRAJA), "{pokvarjeno");
  assert.deepEqual(await krajUporabnika(dir, "Europe/Vienna"), { kraj: "Vienna", vir: "sistem" });
});

test("branje in zapis kraja samo za lastnika: brez zetona zavrnjeno, datoteka ne nastane", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kraj-"));
  await assert.rejects(preberiKrajUporabnika(null, dir));
  await assert.rejects(shraniKrajUporabnika("Celje", null, dir));
  await assert.rejects(access(path.join(dir, DATOTEKA_KRAJA)));
});
