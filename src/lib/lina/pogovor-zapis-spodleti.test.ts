/** F9: ce zapis pogovora na disk spodleti, odgovor modela vseeno pride do lastnika (z opombo). */
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";


describe("F9: odgovor ob neuspelem zapisu", () => {
  it("zgodovina z odgovorom se vrne z opombo, ne napaka", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lina-zapis-"));
    try {
      await setupOwner("geslo-zapis-1234", dir);
      const { dodajVPogovorZaPreizkus } = await import("./asistent-pogovor.server.ts");
      await chmod(dir, 0o500); // mapa samo za branje: zapis asistent.json spodleti
      const z = await dodajVPogovorZaPreizkus(dir, [{ vloga: "lastnik", besedilo: "vprasanje", cas: "2026-12-13T09:00:00.000Z" }, { vloga: "lina", besedilo: "odgovor", cas: "2026-12-13T09:00:05.000Z" }], false, null);
      assert.match(z.at(-1)!.besedilo, /^odgovor\n\n\(Odgovora ni bilo mogoče shraniti/);
      assert.equal(z.length, 2);
    } finally { await chmod(dir, 0o700).catch(() => undefined); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
  });
});
