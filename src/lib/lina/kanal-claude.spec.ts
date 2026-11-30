import { describe, expect, it } from "vitest";
import { nizSinhron, zgostitevSinhron } from "./kanal-claude.ts";

// NALOGA-110: ta datoteka je bila kopija sinhron-telefon.spec.ts (iste preizkuse sta vitest delavca tekla hkrati, tudi tezek »64 KiB«);
// preizkusi sinhronizacije so zdaj samo v sinhron-telefon.spec.ts, tu ostane, kar je od kanal-claude.ts.
describe("kanal Claude: podpis sinhronizacije", () => {
  it("podpisni niz je vezan na zgostitev", () => {
    expect(nizSinhron("n-ab", 5, "e", zgostitevSinhron("{}"))).toBe(`safeer-lina-sinhron-v1\nn-ab\n5\ne\n${zgostitevSinhron("{}")}`);
    expect(zgostitevSinhron("{}")).toBe("44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a");
  });
});
