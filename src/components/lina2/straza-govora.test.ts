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
  // Z8 (posvet zasnove 19. 12. 2026): poslusalec Esc se veze enkrat, dejanje bere ref (ustavi cakanje, sicer utisa govor)
  // pregled delte 3 (20. 12. 2026): en poslusalec in vrstni red v esc-ustavi.ts; plosca se prijavi enkrat in ustavi odgovor ali govor
  // krog 5: korake izvede cista funkcija izvediEsc (esc-ustavi.test.ts); plosca poda dejanji »ustavi« (odgovor) in »utisaj« (govor)
  assert.match(src, /naEscRef\.current = \(\) => izvediEsc\([\s\S]{0,1200}?ustaviOdgovor: ustavi,\s*utisaj,\s*\},\s*\);/, "Esc ustavi cakanje, sicer utisa govor");
  assert.match(readFileSync(new URL("./zanka-poslusanja.ts", import.meta.url), "utf8"), /odgovor: d\.ustaviOdgovor, govor: d\.utisaj \}/);
  assert.match(src, /useEffect\(\(\) => obEscUstavi\("pogovor", \(\) => naEscRef\.current\(\)\), \[\]\);/, "brez ponovne vezave ob vsakem izrisu");
  // Grok 15. 12.: play() in odmontiranje, zastarel setGovori, IME, dialogi
  assert.match(izg, /await el\.play\(\)[^\n]*\n[^\n]*straza\.velja\(rod\)/, "po play() se preveri, ali je bil vmes utisan");
  assert.match(izg, /el\.onended = \(\) => \{ if \(straza\.velja\(rod\)\)/);
  assert.match(izg, /u\.onend = \(\) => \{ if \(straza\.velja\(rod\)\)/);
  const esc = readFileSync(new URL("./esc-ustavi.ts", import.meta.url), "utf8");
  assert.match(esc, /isComposing \|\| e\.keyCode === 229/, "Esc med sestavljanjem znakov (IME) ne ustavi");
  assert.match(esc, /closest\?\.\("dialog, \[role='dialog'\], \[aria-modal='true'\]"\)/, "Esc v dialogu zapre dialog, ne ustavi Line");
  const ciscenje = src.slice(src.indexOf("clearInterval(osvezi);"), src.indexOf("clearInterval(osvezi);") + 300);
  assert.match(ciscenje, /straza\.prekini\(\)/, "odmontiranje razveljavi govor v pripravi");
});
