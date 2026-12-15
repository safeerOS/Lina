import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { strazaGovora } from "./straza-govora.ts";

test("Ustavi in ostani ustavljen (0.2.46): utisanje med pripravo govora razveljavi poznejse predvajanje", () => {
  const s = strazaGovora();
  const rod = s.zacni();
  assert.equal(s.velja(rod), true);
  s.prekini(); // Utisaj, snemanje ali Esc med cakanjem na sintezo
  assert.equal(s.velja(rod), false, "govor, pripravljen po utisanju, se ne sme predvajati");
  const nov = s.zacni();
  assert.equal(s.velja(nov), true);
  assert.equal(s.velja(rod), false);
});

test("pogovor.tsx: izgovori po sintezi preveri strazo, Ustavi utisa, Esc ustavi cakanje in govor", () => {
  const src = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  const izg = src.slice(src.indexOf("async function izgovori"), src.indexOf("function dodajPriponke"));
  assert.match(izg, /straza\.zacni\(\)/);
  assert.match(izg, /await govorFn[\s\S]*?straza\.velja\(/, "po await sinteze mora biti preverba straze");
  const uts = src.slice(src.indexOf("function utisaj"), src.indexOf("async function izgovori"));
  assert.match(uts, /straza\.prekini\(\)/);
  assert.match(src, /const ustavi = \(\) => \{[^\n]*utisaj\(\)/, "Ustavi utisa tudi govor");
  assert.match(src, /"Escape"[\s\S]{0,300}defaultPrevented[\s\S]{0,300}utisaj\(\)/, "Esc ustavi govor (ce ga ni obdelal dialog)");
});
