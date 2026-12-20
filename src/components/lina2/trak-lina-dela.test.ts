/** Posvet ChatGPT, Grok in agy 19. 12. 2026 (lastnik): trak »Lina dela« v glavi na vseh straneh, samo med delom, brez odstotkov. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("trak Lina dela je takoj pod glavo okvirja (na vseh straneh) in kaze cilj, zadnje dejanje, Pokazi zaslon in Ustavi", async () => {
  const okvir = await readFile(new URL("./okvir.tsx", import.meta.url), "utf8");
  // Lastnik 20. 12. 2026 (»Naj bo dok zgoraj na sredi«): trak pod glavo je zamenjal Linin dok V glavi; dok ovije isti NadzorZanke
  // (dok.tsx). Izris doka preverja dok-stanje.test.ts.
  const glava = okvir.slice(okvir.indexOf('<header className="lina2-vrh"'), okvir.indexOf('<main id="glavna-vsebina"'));
  // lastnik 20. 12. 2026: »Pokaži Linin zaslon« odpre ogled zaslona, ne strani Naloge (ogled-zaslona-ui.spec.ts)
  assert.match(glava, /<Dok\s[\s\S]*onZaslon=\{pokaziLininZaslon\}/);
  const dok = await readFile(new URL("./dok.tsx", import.meta.url), "utf8");
  assert.match(dok, /<NadzorZanke napoved=\{l\.napoved\} zVnosom=\{false\}/);
  assert.doesNotMatch(okvir.slice(okvir.indexOf("<DomovPanel"), okvir.indexOf("<AsistentPanel")), /dodatekStanja=\{<NadzorZanke/, "na Domovu ni podvojenega nadzora");
  const n = await readFile(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  assert.match(n, /st\.cilj/);
  assert.match(n, /st\.zadnje/);
  assert.match(n, /const zivoObmocje = napoved \? <p className="sr-only" role="status"/, "dok: stalno zivo obmocje");
  assert.match(n, /if \(tece\) setKoncanPrikaz\(true\);/, "konec se pokaze samo za delo, ki ga je dok videl (ne star izid ob nalaganju)");
  assert.match(n, /onClick=\{\(\) => setKoncanPrikaz\(false\)\}>\{t2\("zankaSkrij"\)\}/);
  // Pregled delte 20. 12. 2026: veja traku v NadzorZanke je bila po zamenjavi z dokom nedosegljiva (trditve so uspevale na mrtvi kodi).
  // Odstranjena je; »Pokazi Linin zaslon«, vracanje fokusa in konec z »Zapri Linin zaslon« so zdaj v doku.
  assert.doesNotMatch(n, /fokusVTraku|lina2-trak-dela|onPokazi|\btrak\b\s*[?&=]/, "mrtve veje traku ni vec");
  assert.match(dok, /onClick=\{onZaslon\}>\{t2\("dokZaslon"\)\}/);
  // onemogocen gumb (blur brez relatedTarget) ne izbrise zastavice; fokus se premakne samo, ce je izgubljen
  assert.match(dok, /if \(e\.relatedTarget && !e\.currentTarget\.contains\(e\.relatedTarget as Node\)\) vDoku\.current = false;/);
  assert.match(dok, /document\.activeElement === document\.body/);
  assert.match(dok, /getElementById\("glavna-vsebina"\)\?\.focus\(\)/, "fokus ne pade na body, ko gumbi izginejo");
  assert.match(dok, /s\.nacin === "konec" \? d\?\.gumbi\.zapriZaslon : null/, "po koncu ostane Zapri Linin zaslon, dokler ga uporabnik ne skrije");
  // pregled Grok 9 / agy 7.2: zacetek dela (in potrditev) se pokaze v 2 s, tudi brez traku (Pogovor)
  assert.match(n, /const OSVEZI_MIRUJE_MS = 2000;/);
  assert.match(n, /if \(tece\) return;\s*return intervalVidno\(osvezi, OSVEZI_MIRUJE_MS\);/);
  assert.match(n, /<>\{zivoObmocje\}\s*\n\s*\{dok\(/, "isti polozaj zivega obmocja pred dokom");
  assert.doesNotMatch(n, /%/, "brez odstotkov napredka");
  // pregled delte 3 (20. 12. 2026): poslusalec Esc je en sam (esc-ustavi.ts); dialog velja za vse, kar Esc ustavi
  assert.match(n, /return obEscUstavi\("zanka", /);
  assert.match(await readFile(new URL("./esc-ustavi.ts", import.meta.url), "utf8"), /closest\?\.\("dialog, \[role='dialog'\], \[aria-modal='true'\]"\)/, "Esc v odprtem oknu zapre okno, ne ustavi zanke");
});
