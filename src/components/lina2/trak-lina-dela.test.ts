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
  // pregled agy 7 / Grok 3 (19. 12.): po koncu ostane vrstica z izidom in Zapri Linin zaslon, dokler je uporabnik ne skrije
  assert.match(n, /if \(trak && !tece && !\(konec && koncanPrikaz\)\) return <>\{zivoObmocje\}\{null\}<\/>;/, "isti polozaj zivega obmocja; konec ostane do Skrij");
  assert.match(n, /if \(tece\) setKoncanPrikaz\(true\);/, "konec se pokaze samo za delo, ki ga je trak videl (ne star izid ob nalaganju)");
  assert.match(n, /onClick=\{\(\) => setKoncanPrikaz\(false\)\}>\{t2\("zankaSkrij"\)\}/);
  // pregled agy 8 / Grok 4: onemogocen gumb (blur brez relatedTarget) ne izbrise zastavice; fokus se premakne samo, ce je izgubljen
  assert.match(n, /onBlur=\{\(e\) => \{\s*if \(e\.relatedTarget && !e\.currentTarget\.contains\(e\.relatedTarget as Node\)\) fokusVTraku\.current = false;/);
  assert.match(n, /document\.activeElement === document\.body/);
  // pregled Grok 9 / agy 7.2: zacetek dela (in potrditev) se pokaze v 2 s, tudi brez traku (Pogovor)
  assert.match(n, /const OSVEZI_MIRUJE_MS = 2000;/);
  assert.match(n, /if \(tece\) return;\s*return intervalVidno\(osvezi, OSVEZI_MIRUJE_MS\);/);
  assert.match(n, /return \(\s*<>\{zivoObmocje\}/);
  assert.match(n, /getElementById\("glavna-vsebina"\)\?\.focus\(\)/, "fokus ne pade na body, ko trak izgine");
  assert.doesNotMatch(n, /%/, "brez odstotkov napredka");
  assert.match(n, /closest\?\.\('\[role="dialog"\], dialog'\)\) return;/, "Esc v odprtem oknu zapre okno, ne ustavi zanke");
});
