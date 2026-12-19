import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 0.2.51: nadzor zanke (Ustavi, Dovoli enkrat, Nadaljuj) mora biti v vrstici stanja Domova in Pogovora/Nalog, sicer ga lastnik ne vidi.
const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");

test("okvir poda NadzorZanke v dodatekStanja Domova in Pogovora", () => {
  assert.match(okvir, /import \{ NadzorZanke \} from "\.\/nadzor-zanke\.tsx"/);
  assert.match(okvir, /<DomovPanel[\s\S]*?dodatekStanja=\{<NadzorZanke zVnosom=\{false\} \/>\}/);
  assert.match(okvir, /<AsistentPanel[\s\S]*?dodatekStanja=\{<NadzorZanke zVnosom=\{aktivnaStran === "racunalnik"\} \/>\}/);
});
