import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 0.2.51: nadzor zanke (Ustavi, Dovoli enkrat, Nadaljuj) mora biti v vrstici stanja Domova in Pogovora/Nalog, sicer ga lastnik ne vidi.
const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");

// 19. 12. 2026: na Domovu in drugih straneh ga nadomesti trak »Lina dela« pod glavo (trak-lina-dela.test.ts).
test("okvir poda NadzorZanke v trak pod glavo in v dodatekStanja Pogovora", () => {
  assert.match(okvir, /import \{ NadzorZanke \} from "\.\/nadzor-zanke\.tsx"/);
  assert.match(okvir, /aktivnaStran !== "pogovor" && aktivnaStran !== "racunalnik" \? <NadzorZanke trak/);
  assert.match(okvir, /<AsistentPanel[\s\S]*?dodatekStanja=\{platnoZDelom \? null : <NadzorZanke zVnosom=\{aktivnaStran === "racunalnik"\} \/>\}/);
});
