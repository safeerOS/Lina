import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { obdelajOrkestrator } from "./asistent-pogovor.server.ts";

describe("A2: zavrzena naloga pusti sled (nikoli tiho)", () => {
  it("nezaupan podatek v oknu: marker se odstrani, odgovor pove, da naloga NI zagnana", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-a2-"));
    const r = await obdelajOrkestrator(root, "Poglejmo. [[orkestrator: popravi napako v aplikaciji]]", false, { lastnik: "popravi napako", jezik: "sl" });
    assert.ok(!r.includes("[["), r);
    assert.match(r, /nisem zagnala|ni zagnana/i);
    assert.ok(r.includes("popravi napako v aplikaciji"), "sled vsebuje cilj, da ga lastnik lahko zazene sam");
  });

  it("angleski odgovor dobi angleski opomnik", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-a2-"));
    const r = await obdelajOrkestrator(root, "Ok. [[orkestrator: fix the crash]]", false, { lastnik: "fix the crash", jezik: "en" });
    assert.match(r, /not started/i);
  });

  it("brez markerja ostane odgovor nespremenjen", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-a2-"));
    assert.equal(await obdelajOrkestrator(root, "Samo odgovor.", false, { lastnik: "x" }), "Samo odgovor.");
  });

  it("A6: ob vec markerjih se izrecno navede, kar ni zagnano", async () => {
    const { obdelajOrkestrator } = await import("./asistent-pogovor.server.ts");
    const r = await obdelajOrkestrator("/tmp/nic", "Ok. [[orkestrator: naredi a v mapi x]] [[orkestrator: naredi b v mapi y]] [[orkestrator: naredi c]]", false, { lastnik: "naredi vse", jezik: "sl" });
    // 0.2.64 (C3-b): zagon je zavrnjen, zato tudi prva naloga ni zagnana
    assert.doesNotMatch(r, /Zagnala sem/);
    assert.match(r, /Nezagnano:\n- naredi a v mapi x/);
    assert.match(r, /naredi b v mapi y/);
    assert.match(r, /naredi c/);
  });
});
