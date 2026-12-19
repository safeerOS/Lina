/** Lastnik 19. 12. 2026 (OpenAgentd /btw): med delom vprasas ob strani; vnos ne spremeni smeri, odgovor je prebran. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("nadzor zanke: med delom gumb Vprasaj ob strani poslje ukaz ob_strani, odgovor je v zivem obmocju; oba jezika", async () => {
  const n = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /\{tece \? \(\s*<button type="button" className=\{GUMB\} disabled=\{sprasujem \|\| !cilj\.trim\(\)\} onClick=\{\(\) => void vprasajObStrani\(\)\}>\{t2\("zankaObStrani"\)\}<\/button>/);
  assert.match(n, /zankaZaslonaUkazFn\(\{ data: \{ ukaz: "ob_strani", besedilo: b \} \}\)/);
  assert.match(n, /<p role="status" aria-live="polite" className="text-xs">\{odgovor\}<\/p>/);
  const b = await readFile(new URL("./besedila.ts", import.meta.url), "utf8");
  assert.equal(b.match(/zankaObStrani: /g)?.length, 2);
});
