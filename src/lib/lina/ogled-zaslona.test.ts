/**
 * Lastnik 20. 12. 2026: »ko kliknem gumb pokaži linin zaslon me vrze na nalog namesto na linin navidezni zaslon«.
 * Ogled: posnetek Lininega zaslona (Xvfb ali Xephyr) samo lastniku, brez ustavljanja zaslona ali naloge.
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupOwner } from "./auth.server.ts";
import { ARGUMENTI_ZAJEMA, posnetekZaslonaLastnik } from "./navidezni-zaslon.server.ts";

const OKOLJE = { DISPLAY: ":93", XAUTHORITY: "/tmp/x/auth" };

describe("ogled Lininega zaslona (posnetek za lastnika)", () => {
  it("samo lastnik", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "ogled-"));
    await setupOwner("geslo-test-1234", root);
    await assert.rejects(posnetekZaslonaLastnik(null, root, { okolje: () => OKOLJE, zajemi: async () => Buffer.from("x") }));
  });
  it("izklopljen zaslon: brez slike in brez zajema", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "ogled-"));
    const token = await setupOwner("geslo-test-1234", root);
    let klicev = 0;
    const izid = await posnetekZaslonaLastnik(token, root, { okolje: () => null, zajemi: async () => { klicev++; return Buffer.from("x"); } });
    assert.deepEqual(izid, { slika: null, koda: "izklopljen" });
    assert.equal(klicev, 0);
  });
  it("vklopljen zaslon: zajem z DISPLAY in XAUTHORITY Lininega zaslona, slika jpeg", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "ogled-"));
    const token = await setupOwner("geslo-test-1234", root);
    let okolje: Record<string, string> = {};
    const izid = await posnetekZaslonaLastnik(token, root, { okolje: () => OKOLJE, zajemi: async (e) => { okolje = e; return Buffer.from("jpg"); } });
    assert.equal(izid.slika, `data:image/jpeg;base64,${Buffer.from("jpg").toString("base64")}`);
    assert.equal(okolje.DISPLAY, ":93");
    assert.equal(okolje.XAUTHORITY, "/tmp/x/auth");
  });
  it("napaka zajema: brez slike, koda napaka (ne vrze)", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "ogled-"));
    const token = await setupOwner("geslo-test-1234", root);
    const izid = await posnetekZaslonaLastnik(token, root, { okolje: () => OKOLJE, zajemi: async () => { throw new Error("ENOENT"); } });
    assert.deepEqual(izid, { slika: null, koda: "napaka" });
  });
  it("manjka program import: koda ni-import", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "ogled-"));
    const token = await setupOwner("geslo-test-1234", root);
    const izid = await posnetekZaslonaLastnik(token, root, { okolje: () => OKOLJE, zajemi: async () => { throw Object.assign(new Error("spawn"), { code: "ENOENT" }); } });
    assert.deepEqual(izid, { slika: null, koda: "ni-import" });
  });
  it("zajem celega korenskega okna kot jpeg na stdout (brez lupine)", () => {
    assert.deepEqual([...ARGUMENTI_ZAJEMA], ["-window", "root", "-quality", "70", "jpeg:-"]);
  });
});
