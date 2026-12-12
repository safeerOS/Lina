/** Pregled 11. 12. 2026: interval ne tece v skritem oknu (U-20). Komentarji brez sumnikov. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { intervalVidno } from "./vidno-interval.ts";

function lazniDoc() {
  const poslusalci = new Set<() => void>();
  return {
    hidden: false,
    poslusalci,
    addEventListener: (_t: string, f: () => void) => void poslusalci.add(f),
    removeEventListener: (_t: string, f: () => void) => void poslusalci.delete(f),
  };
}

describe("pregled 11. 12.: intervalVidno (U-20)", () => {
  it("ne klice, dokler je okno skrito, ob vrnitvi takoj osvezi, ob koncu odstrani poslusalca", async () => {
    const doc = lazniDoc();
    let n = 0;
    const ustavi = intervalVidno(() => void n++, 10, doc as never);
    doc.hidden = true;
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(n, 0);
    doc.hidden = false;
    doc.poslusalci.forEach((f) => f());
    assert.equal(n, 1);
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(n >= 2);
    ustavi();
    assert.equal(doc.poslusalci.size, 0);
  });
});
