/** D5 (pregled 12. 12. 2026): zgodovina se krajsa tudi pri argumentih starih klicev in starih odlozenih izidih, ne le pri izidih orodij. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { skrciZgodovino } from "./orkestrator.ts";

const velik = "x".repeat(50_000);

describe("D5: skrciZgodovino", () => {
  it("skrajsa argumente starih klicev in stare odlozene izide, cilj in zadnja sporocila ostanejo", () => {
    const sp = [
      { vloga: "uporabnik", besedilo: "CILJ-NALOGE" },
      { vloga: "asistent", besedilo: "", klici: [{ id: "k1-1", ime: "zapisi_datoteko", argumenti: { pot: "a.txt", vsebina: velik } }] },
      { vloga: "uporabnik", besedilo: velik },
      ...Array.from({ length: 8 }, (_, i) => ({ vloga: "uporabnik", besedilo: `novo-${i}` })),
    ] as never[];
    const r = skrciZgodovino(sp, 5_000) as Array<{ vloga: string; besedilo?: string; klici?: Array<{ argumenti: Record<string, string> }> }>;
    assert.equal(r[0]!.besedilo, "CILJ-NALOGE");
    assert.ok((r[1]!.klici![0]!.argumenti.vsebina ?? "").length < 1000, "argument starega klica ni skrajsan");
    assert.equal(r[1]!.klici![0]!.argumenti.pot, "a.txt");
    assert.ok((r[2]!.besedilo ?? "").length < 1000, "stari odlozeni izid ni skrajsan");
    assert.equal(r.at(-1)!.besedilo, "novo-7");
  });

  it("pod mejo se nic ne spremeni", () => {
    const sp = [{ vloga: "uporabnik", besedilo: "kratko" }, { vloga: "asistent", besedilo: "ok", klici: [] }] as never[];
    assert.deepEqual(skrciZgodovino(sp), sp);
  });
});
