// Pretok: rastoci osnutek drsi pogovor samo pri dnu (staticna preverba izvora; zaslon ni preizkusen).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const izvor = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "pogovor.tsx"), "utf8");

describe("drsenje osnutka med pretokom", () => {
  it("efekt na osnutek drsi samo ob priDnu, sicer pokaze gumb na dno", () => {
    const m = /useEffect\(\(\) => \{\s*if \(!osnutek\) return;\s*if \(priDnu\.current\) naDno\(\);\s*else setPokaziNaDno\(true\);\s*\}, \[osnutek, naDno\]\);/.exec(izvor);
    assert.ok(m, "efekt za osnutek manjka ali ne spostuje priDnu");
  });
});
