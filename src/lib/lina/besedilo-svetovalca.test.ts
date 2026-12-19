import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { besediloPrekSvetovalca } from "./besedilo-svetovalca.server.ts";

const vodja = (klici: string[], ok = true) => async () => ({ pogovor: async (s: string, b: string) => { klici.push(`${s}|${b}`); return ok ? { ok: true as const, besedilo: "odg", kdo: "claude" as const } : { ok: false as const }; } });

describe("besedilo prek svetovalca", () => {
  it("brez svetovalca null (klicatelj obdrži »ni možganov«)", async () => {
    assert.equal(await besediloPrekSvetovalca("/x", "s", "b", { podatkiTretjih: false }, { vodja: async () => null }), null);
  });
  it("podatki tretjih ob zasebnem pravilu ne gredo svetovalcu", async () => {
    const klici: string[] = [];
    const r = await besediloPrekSvetovalca("/x", "s", "drevo", { podatkiTretjih: true }, { vodja: vodja(klici), zasebnoDovoli: async () => false });
    assert.equal(r?.ok, false);
    assert.deepEqual(klici, []);
  });
  it("dovoljeno: odgovor svetovalca; neodziv = ok:false z razlogom", async () => {
    const klici: string[] = [];
    assert.deepEqual(await besediloPrekSvetovalca("/x", "s", "b", { podatkiTretjih: true }, { vodja: vodja(klici), zasebnoDovoli: async () => true }), { ok: true, besedilo: "odg", kdo: "claude" });
    assert.deepEqual(klici, ["s|b"]);
    const r = await besediloPrekSvetovalca("/x", "s", "b", { podatkiTretjih: false }, { vodja: vodja([], false) });
    assert.equal(r?.ok, false);
  });
});
