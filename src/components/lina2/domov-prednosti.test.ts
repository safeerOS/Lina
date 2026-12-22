/**
 * Posvet Grok in agy 19. 12. 2026 je na Domov dal »Kaj caka tebe« nad prizor in vrstico Tajnica / Svetovalci / Linin zaslon.
 * Lastnik 20. 12. 2026 je to razveljavil: Domov je nadzorna plosca brez lika, pozdrava in teh ploscic; kar caka lastnika, je v plosci
 * »Potrebuje tvojo pozornost« pod oknom pogovora, stanje tajnice in svetovalca je tam z jasno oznako, Linin zaslon ostane dosegljiv.
 * Skica lastnika 20. 12. 2026 (pozneje): plosca je kartica »Čaka tebe« v pregledu LEVO od klepeta; stanje tajnice je cip ob pozdravu,
 * Linin zaslon je gumb v kartici »Lina dela«. Stanje svetovalca ostane v glavi okvirja (»Možgani ...«), na Domovu ga ni vec.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { jeStran, najdiStran } from "./okvir-meni.ts";

test("Domov: brez lika in vrstice prednosti; kartica »Čaka tebe« je prva kartica pregleda, v istem primerku pogovora", async () => {
  const s = await readFile(new URL("./domov.tsx", import.meta.url), "utf8");
  const panel = s.slice(s.indexOf("export function DomovPanel("), s.indexOf("export function ImenikPanel("));
  for (const ni of ["lina-scena-lik", "lina-domov.webp", "lina-hero-oblacek", "<PrednostiDomov", "d2HeroVprasanje", "lina-scena-sredina"]) assert.ok(!s.includes(ni), ni);
  assert.equal(panel.split("<AsistentPanel ").length - 1, 1, "en sam primerek pogovora na Domovu");
  assert.match(panel, /pozornost=\{\(s\) => \([\s\S]*<PozornostPlosca /, "plosca dobi potrditev iz istega primerka pogovora");
  const kartice = panel.slice(panel.indexOf('className="lina-domov-kartice"'));
  const red = ["<PozornostPlosca ", 'className="lina-karta lina-dela-karta"', "<DanesKartica ", 'className="lina-karta lina-zadnji-klici"'].map((x) => kartice.indexOf(x));
  assert.ok(red.every((i, n) => i >= 0 && (n === 0 || i > red[n - 1]!)), `vrstni red kartic: ${red}`);
  // pregled je v DOM pred oknom pogovora (vrstni red tipkovnice = vidni vrstni red: levo pregled, desno klepet)
  const pogovor = await readFile(new URL("./pogovor.tsx", import.meta.url), "utf8");
  const kompakt = pogovor.slice(pogovor.indexOf('<div className="lina-domov-levo">'));
  assert.ok(kompakt.indexOf("{pozornost?.(") >= 0 && kompakt.indexOf("{pozornost?.(") < kompakt.indexOf('className="lina-odgovor"'));
  assert.match(panel, /<PredlogDomov /, "Predlog ostane dosegljiv (v plosci pozornosti)");
  const css = await readFile(new URL("./lina2.css", import.meta.url), "utf8");
  assert.ok(!css.includes("lina-scena-lik") && !css.includes("--lik-h"));
});

test("stanje linije je v glavi okvirja (0.2.64 UI-1: na mestu cipa tajnice je preklop razporeda); Linin zaslon ostane stalno dosegljiv", async () => {
  const p = await readFile(new URL("./pozornost.tsx", import.meta.url), "utf8");
  const d = await readFile(new URL("./domov.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(d, /data-cip="tajnica"/);
  assert.match(await readFile(new URL("./okvir.tsx", import.meta.url), "utf8"), /<StanjeGlave oznaka=\{oznaka\}[^>]*onOdpriLinijo=/);
  // pregled 20. 12. 2026: gumb je STALNO viden (ne samo ob tekoci zanki), ker Linin zaslon nima vnosa v meniju. Zdaj je v kartici »Lina dela«.
  const dela = await readFile(new URL("./lina-dela.tsx", import.meta.url), "utf8");
  assert.match(dela, /zaslon: <button type="button" className="lina-dok-gumb" data-linin-zaslon="" onClick=\{onZaslon\}>\{t2\("zankaPokaziZaslon"\)\}<\/button>,/);
  const { stanjeKartice } = await import("./lina-dela.ts");
  for (const faza of [null, "prosto", "dela", "caka_potrditev", "caka_na_polovici", "caka_tebe", "koncano"]) {
    assert.ok(stanjeKartice(faza ? ({ faza, korak: 1, najvec: 30 } as never) : null, true).gumbi.includes("zaslon"), String(faza));
  }
  // podrobnosti: aria-controls kaze samo na element, ki obstaja (odprto)
  assert.match(p, /aria-controls=\{odprto \? id : undefined\}/);
  // Linin zaslon nima svojega vnosa v meniju: je pogled Naloge na strani Pogovor (#racunalnik) in ukaz »odpri računalnik«
  assert.equal(jeStran("racunalnik", "osebna"), true);
  assert.equal(najdiStran("odpri računalnik", "osebna", "sl"), "racunalnik");
});
