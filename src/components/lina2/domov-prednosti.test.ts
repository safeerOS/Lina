/** Posvet Grok in agy 19. 12. 2026 (lastnik »Da«): Domov najprej pokaze, kaj caka lastnika, in tri prednosti Line. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Domov: »Kaj caka tebe« pred sceno; vrstica Tajnica, Svetovalci, Linin zaslon vodi na prave strani", async () => {
  const s = await readFile(new URL("./domov.tsx", import.meta.url), "utf8");
  const panel = s.slice(s.indexOf("export function DomovPanel("), s.indexOf("export function ImenikPanel("));
  assert.ok(panel.indexOf("<KajPotrebujeTebeKartica") < panel.indexOf('className="lina-scena"'), "kaj caka tebe na vrhu");
  assert.ok(panel.indexOf("<PrednostiDomov") > 0 && panel.indexOf("<PrednostiDomov") < panel.indexOf('className="lina-scena"'));
  const p = s.slice(s.indexOf("function PrednostiDomov("), s.indexOf("export function DomovPanel("));
  for (const [kljuc, stran] of [["prednostTajnica", "klic"], ["prednostSvetovalci", "nastavitve"], ["prednostZaslon", "racunalnik"]]) {
    assert.match(p, new RegExp(`onOdpri\\("${stran}"\\)[\\s\\S]{0,400}t2\\("${kljuc}"\\)`), kljuc);
  }
});
