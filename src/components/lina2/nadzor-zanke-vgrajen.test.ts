import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 0.2.51: nadzor zanke (Ustavi, Dovoli enkrat, Nadaljuj) mora biti v vrstici stanja Domova in Pogovora/Nalog, sicer ga lastnik ne vidi.
const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");

// 19. 12. 2026: na Domovu in drugih straneh ga nadomesti trak »Lina dela« pod glavo (trak-lina-dela.test.ts).
test("okvir poda NadzorZanke v trak pod glavo in v dodatekStanja Pogovora", () => {
  assert.match(okvir, /import \{ NadzorZanke \} from "\.\/nadzor-zanke\.tsx"/);
  // Lastnik 20. 12. 2026: trak je zamenjal Linin dok v glavi (dok.tsx ovije NadzorZanke); na Pogovoru dok ne podvaja nadzora.
  // Pregled delte 20. 12. 2026: na Nalogah (»racunalnik«) je nadzor V DOKU, ker je stolpec pogovora z drugim nadzorom tam skrit
  // (dok-stanje.test.ts: dokNaStrani); prej Ustavi / Dovoli / Zavrni z misko tam niso bili dosegljivi.
  assert.match(okvir, /<Dok\s[\s\S]*?nadzorDrugje=\{naStrani\.nadzorDrugje\}/);
  assert.doesNotMatch(okvir, /nadzorDrugje=\{aktivnaStran === "pogovor" \|\| aktivnaStran === "racunalnik"\}/);
  assert.doesNotMatch(okvir, /<NadzorZanke trak/);
  assert.match(okvir, /<AsistentPanel[\s\S]*?dodatekStanja=\{platnoZDelom \? null : <NadzorZanke zVnosom=\{aktivnaStran === "racunalnik"\} \/>\}/);
});
