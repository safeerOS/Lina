/** Revizija dodatkov 17. 12. 2026: orkestrator (naloge s telefona, dolge naloge) ni imel nobene poti do n8n. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { orodjaLine } from "./orkestrator-orodja.server.ts";

test("orodje n8n: seznam brez vprašanja, zagon toka čaka lastnika; izklopljen dodatek = jasna napaka", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lina-n8n-ork-"));
  try {
    const klici: string[] = [];
    let vklopljen = true;
    const n8n = { vklopljen: async () => vklopljen, seznam: async () => (klici.push("seznam"), "1. Racuni (id 7)"), zazeni: async (tok: string) => (klici.push(`zazeni:${tok}`), "Tok je končal.") };
    const o = orodjaLine(root, { n8n }).find((x) => x.definicija.ime === "n8n");
    assert.ok(o, "orodje n8n je v orkestratorju");
    const k = { nalogaId: "o-00000000000000a1", signal: new AbortController().signal };
    assert.equal(await o.potrditevZa!({ dejanje: "seznam" }, { nalogaId: k.nalogaId, imaPodatke: false }), false);
    assert.equal(await o.potrditevZa!({ dejanje: "zazeni", tok: "7" }, { nalogaId: k.nalogaId, imaPodatke: false }), true);
    assert.deepEqual(await o.izvedi({ dejanje: "seznam" }, k), { ok: true, rezultat: "1. Racuni (id 7)" });
    assert.deepEqual(await o.izvedi({ dejanje: "zazeni", tok: "7" }, { ...k, potrjeno: true }), { ok: true, rezultat: "Tok je končal." });
    // brez lastnikove potrditve zagon ne steče (tudi če bi orkestrator vrata zgrešil)
    assert.equal("ok" in (await o.izvedi({ dejanje: "zazeni", tok: "7" }, k)) && (await o.izvedi({ dejanje: "zazeni", tok: "7" }, k) as { ok: boolean }).ok, false);
    assert.deepEqual(klici, ["seznam", "zazeni:7"]);
    vklopljen = false;
    const izkl = await o.izvedi({ dejanje: "seznam" }, k);
    assert.ok("ok" in izkl && !izkl.ok && /Nastavitve → Dodatki/.test(izkl.napaka));
    assert.deepEqual(klici, ["seznam", "zazeni:7"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
