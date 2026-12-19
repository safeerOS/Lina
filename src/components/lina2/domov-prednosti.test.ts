/** Posvet Grok in agy 19. 12. 2026 (lastnik »Da«): Domov najprej pokaze, kaj caka lastnika, in tri prednosti Line. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Domov: »Kaj caka tebe« pred sceno; vrstica Tajnica, Svetovalci, Linin zaslon vodi na prave strani", async () => {
  const s = await readFile(new URL("./domov.tsx", import.meta.url), "utf8");
  const panel = s.slice(s.indexOf("export function DomovPanel("), s.indexOf("export function ImenikPanel("));
  assert.ok(panel.indexOf("<KajPotrebujeTebeKartica") < panel.indexOf('className="lina-scena"'), "kaj caka tebe na vrhu");
  // pregled agy 4 / Grok 10 (19. 12.): prednosti v srednjem stolpcu prizora; prizor ima stalno visino, Zadnji klici ostanejo v meri
  const sredina = panel.indexOf('className="lina-scena-sredina"');
  assert.ok(panel.indexOf("<PrednostiDomov") > sredina && panel.indexOf("<PrednostiDomov") < panel.indexOf('className="lina-scena-desno"'));
  const css = await readFile(new URL("./lina2.css", import.meta.url), "utf8");
  assert.match(css, /\.lina-scena:not\(:first-child\) \{ margin-top: 0; \}/, "lik ne prekrije kartice nad prizorom");
  assert.match(css, /\.lina-scena:not\(:first-child\) \.lina-scena-lik \{ top: 0; \}/);
  assert.match(css, /\.lina-prednost \{[^}]*cursor: pointer;/);
  assert.match(s, /const vodi = brain\.vodi \|\| \(brain\.nastavljen \? brain\.provider : ""\);/, "prazno ime ni prazen napis");
  assert.match(s, /\{vodi \|\| t2\("prednostIzberiSvetovalce"\)\}/);
  const p = s.slice(s.indexOf("function PrednostiDomov("), s.indexOf("export function DomovPanel("));
  for (const [kljuc, stran] of [["prednostTajnica", "klic"], ["prednostSvetovalci", "nastavitve"], ["prednostZaslon", "racunalnik"]]) {
    assert.match(p, new RegExp(`onOdpri\\("${stran}"\\)[\\s\\S]{0,400}t2\\("${kljuc}"\\)`), kljuc);
  }
});
