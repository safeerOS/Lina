/** Posvet ChatGPT, Grok in agy 19. 12. 2026 (lastnik): trak »Lina dela« v glavi na vseh straneh, samo med delom, brez odstotkov. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("trak Lina dela je takoj pod glavo okvirja (na vseh straneh) in kaze cilj, zadnje dejanje, Pokazi zaslon in Ustavi", async () => {
  const okvir = await readFile(new URL("./okvir.tsx", import.meta.url), "utf8");
  const glava = okvir.slice(okvir.indexOf("</header>"), okvir.indexOf('<main id="glavna-vsebina"'));
  assert.match(glava, /<NadzorZanke trak onPokazi=\{\(\) => pojdi\("racunalnik"\)\}/);
  assert.doesNotMatch(okvir.slice(okvir.indexOf("<DomovPanel"), okvir.indexOf("<AsistentPanel")), /dodatekStanja=\{<NadzorZanke/, "na Domovu ni podvojenega nadzora");
  const n = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /st\.cilj/);
  assert.match(n, /st\.zadnje/);
  assert.match(n, /t2\("zankaPokaziZaslon"\)/);
  assert.match(n, /const zivoObmocje = trak \? <p className="sr-only" role="status"/, "trak: stalno zivo obmocje");
  assert.match(n, /if \(trak && !tece\) return <>\{zivoObmocje\}\{null\}<\/>;/, "isti polozaj zivega obmocja, vidno samo med delom");
  assert.match(n, /return \(\s*<>\{zivoObmocje\}/);
  assert.match(n, /getElementById\("glavna-vsebina"\)\?\.focus\(\)/, "fokus ne pade na body, ko trak izgine");
  assert.doesNotMatch(n, /%/, "brez odstotkov napredka");
  assert.match(n, /closest\?\.\('\[role="dialog"\], dialog'\)\) return;/, "Esc v odprtem oknu zapre okno, ne ustavi zanke");
});
