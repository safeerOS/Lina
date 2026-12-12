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
});
