/**
 * Licenca repozitorija (lastnik 22. 11. in 26. 11. 2026): LICENSE je uradno besedilo AGPL-3.0 (gnu.org, sha256 preverjen
 * z drugim virom), komercialna licenca samo za Link in strezniško tajnico, stara nekomercialna licenca nikjer vec.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const KOREN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const beri = (f: string) => readFileSync(path.join(KOREN, f), "utf8");

it("LICENSE je nespremenjeno uradno besedilo GNU AGPL-3.0", () => {
  const sha = createHash("sha256").update(readFileSync(path.join(KOREN, "LICENSE"))).digest("hex");
  assert.equal(sha, "0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0");
});

it("komercialna licenca samo za Link in strezniško tajnico; README in NOTICE brez stare licence", () => {
  const kom = beri("COMMERCIAL-LICENSE.md");
  assert.match(kom, /Safeer Link/);
  assert.match(kom, /samo tajnico/);
  for (const f of ["README.md", "NOTICE", "COMMERCIAL-LICENSE.md"]) {
    assert.doesNotMatch(beri(f), /PolyForm|Noncommercial/i, f);
    assert.match(beri(f), /AGPL-3\.0/, f);
  }
});
