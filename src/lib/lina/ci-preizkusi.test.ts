/**
 * 0.2.64 (pregled 161): preizkusi, ki jih CI nikoli ni pognal, so bili videti zeleni. Branje datotek s pravimi programi se brez njih samo
 * preskoci, preizkusov streznika telefonije in Androidovih v Pythonu pa ni poganjal noben tok. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const beri = (pot: string) => readFileSync(new URL(`../../../${pot}`, import.meta.url), "utf8");
/** Koraki posla brez komentarjev: samo to, kar se izvede. */
const koraki = (tok: string, posel: string) => {
  const izvedljivo = beri(`.github/workflows/${tok}`).split("\n").filter((v) => !v.trim().startsWith("#")).join("\n");
  return (new RegExp(`^  ${posel}:\\n([^]*?)(?=^  \\S|(?![^]))`, "m").exec(izvedljivo)?.[1] ?? "").split(/^ {6}- /m).slice(1);
};

test("preizkusi branja datotek tecejo v CI s pravimi programi, namescenimi pred njimi", () => {
  const k = koraki("racunalnik.yml", "preizkusi");
  const paketi = k.findIndex((x) => /apt-get install/.test(x) && ["libreoffice-impress", "libreoffice-calc", "libreoffice-writer", "poppler-utils", "imagemagick"].every((p) => x.includes(p)));
  assert.ok(paketi >= 0, "programi niso namesceni");
  assert.ok(paketi < k.findIndex((x) => /npm test > preizkusi\.log/.test(x)), "programi so namesceni pred preizkusi");
});

test("preizkusi streznika telefonije in Androida v Pythonu ustavijo gradnjo", () => {
  assert.ok(koraki("racunalnik.yml", "preizkusi").some((x) => /working-directory: openline\/server\n/.test(x) && /npm ci/.test(x) && /^ +npm test$/m.test(x)), "openline/server");
  assert.ok(koraki("gradnja.yml", "teste-in-apk").some((x) => /python3 -m pytest .*tests/.test(x)), "openline/android/tests");
});

test("README pove, kaj sprozi gradnjo racunalniske Line", () => {
  assert.match(beri(".github/workflows/racunalnik.yml"), /^on:\n {2}push:\n(?: +#.*\n)* {4}branches: \["lina-racunalnik-\*"\]\n {2}workflow_dispatch:$/m);
  assert.match(beri("README.md"), /racunalnik\.yml`: .*\(potisk veje `lina-racunalnik-\*` ali ročni zagon/);
});
