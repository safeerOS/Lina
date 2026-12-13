/** F5: osvezevanje samo ob spremembi (tudi urejanje/brisanje, ne le novo sporocilo). */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { writeJson } from "./store.server.ts";
import { zgodovinaZaOsvezitev } from "./asistent-pogovor.server.ts";

const s = (vloga: "lastnik" | "lina", besedilo: string, cas: string) => ({ vloga, besedilo, cas });

describe("F5: osvezevanje pogovora", () => {
  it("enak podpis = brez zgodovine; sprememba (novo, urejeno, izbrisano) = cela zgodovina", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lina-osvezi-"));
    try {
      const token = await setupOwner("geslo-osvezi-1234", dir);
      const zg = [s("lastnik", "a", "2026-12-13T09:00:00.000Z"), s("lina", "b", "2026-12-13T09:00:05.000Z")];
      await writeJson(dir, "asistent.json", zg);
      const prvi = await zgodovinaZaOsvezitev(token, dir);
      assert.equal(prvi.enako, false);
      assert.equal(!prvi.enako && prvi.zgodovina.length, 2);
      const drugi = await zgodovinaZaOsvezitev(token, dir, prvi.podpis);
      assert.deepEqual(drugi, { enako: true, podpis: prvi.podpis });
      await writeJson(dir, "asistent.json", [zg[0], s("lina", "b POPRAVLJENO", zg[1]!.cas)]);
      const urejeno = await zgodovinaZaOsvezitev(token, dir, prvi.podpis);
      assert.equal(urejeno.enako, false, "urejanje brez novejsega casa je vidno");
      await writeJson(dir, "asistent.json", [zg[0]]);
      const izbrisano = await zgodovinaZaOsvezitev(token, dir, urejeno.podpis);
      assert.equal(!izbrisano.enako && izbrisano.zgodovina.length, 1);
    } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
  });
});
