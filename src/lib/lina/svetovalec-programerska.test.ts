import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

test("programerska naloga brez ključev ponudnikov: vodi jo svetovalec, ne »nima možganov«", { skip: process.platform !== "linux" }, async (t) => {
  const koren = await realpath(await mkdtemp(path.join(tmpdir(), "lina-prog-")));
  const [dir, bin, dom] = await Promise.all(["d", "b", "h"].map((x) => mkdtemp(path.join(koren, x))));
  const staro = [process.env.PATH, process.env.HOME, process.env.LINA_DATA];
  t.after(async () => {
    [process.env.PATH, process.env.HOME, process.env.LINA_DATA] = staro;
    await rm(koren, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  process.env.PATH = bin; process.env.HOME = dom; process.env.LINA_DATA = dir;
  await writeFile(path.join(bin!, "claude"), "#!/bin/sh\necho 'Naredila bom.'\n", { mode: 0o755 });
  await writeFile(path.join(dir!, "svetovalec-narocnina"), "");
  await writeFile(path.join(dir!, "svetovalec.json"), JSON.stringify({ agenti: ["claude"] }));
  const { setupOwner } = await import("./auth.server.ts");
  const { asistentPogovor } = await import("./asistent-pogovor.server.ts");
  const { stanjeOrkestratorja, ukazOrkestratorja } = await import("./orkestrator.server.ts");
  const zeton = await setupOwner("geslo-e2e-12345", dir);
  const r = await asistentPogovor("Naredi majhen program v JavaScriptu, ki sešteje števila iz datoteke stevila.txt, dodaj preizkus zanj, preizkus poženi in mi povej rezultat.", zeton, dir!);
  assert.doesNotMatch(r.zgodovina?.at(-1)?.besedilo ?? "", /nima možganov/);
  const naloge = (await stanjeOrkestratorja(zeton, dir)).naloge;
  assert.ok(naloge.length === 1, r.zgodovina?.at(-1)?.besedilo);
  await ukazOrkestratorja(zeton, { vrsta: "ustavi", id: naloge[0]!.id }, dir, true).catch(() => undefined);
});
