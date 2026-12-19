/** Lastnik 19. 12. 2026: »uporabniski vmesnik si lahko sposodimo od OpenAgentd in dodamo nase moznosti«.
 * Zamisel OpenAgentd (Apache-2.0, design/layout.md): pogovor + desno platno z zavihki, Mod+D ga skrije/pokaze. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const beri = (f: string) => readFile(new URL(`./${f}`, import.meta.url), "utf8");

test("platno: zavihka Lina dela in Poraba, tablist s puscicami, tabpanel, skrij z Ctrl+D", async () => {
  const p = await beri("platno.tsx");
  assert.match(p, /role="tablist"[^>]*onKeyDown=\{tipka\}/);
  assert.match(p, /role="tab"[\s\S]*aria-selected=\{aktiven\}[\s\S]*tabIndex=\{aktiven \? 0 : -1\}/);
  assert.match(p, /e\.key === "ArrowRight"[\s\S]*e\.key === "ArrowLeft"[\s\S]*e\.key === "Home"[\s\S]*e\.key === "End"/);
  assert.match(p, /role="tabpanel"/);
  assert.match(p, /zavihek === "dela" \? <NadzorZanke zVnosom \/> : <PorabaPanel \/>/);
  assert.match(p, /aria-keyshortcuts="Control\+D Meta\+D"/);
});

test("pregled 867517b9 #7: tabpanel brez tabIndex (ima svoje kontrole), tablist vodoraven", async () => {
  const p = await beri("platno.tsx");
  assert.match(p, /role="tabpanel"/);
  assert.doesNotMatch(p, /role="tabpanel"[^>]*tabIndex/);
  assert.match(p, /role="tablist"[^>]*aria-orientation="horizontal"/);
});

test("pregled 867517b9 #6: Ctrl/Cmd+D ne deluje ob odprtem pogovornem oknu; ob zaprtju fokus na Pokazi platno", async () => {
  const { odprtoPogovornoOkno } = await import("./platno-logika.ts");
  const dok = (zadetek: unknown) => ({ querySelector: (q: string) => (assert.equal(q, '[role="dialog"], dialog[open]'), zadetek) });
  assert.equal(odprtoPogovornoOkno(dok(null) as never), false);
  assert.equal(odprtoPogovornoOkno(dok({}) as never), true);
  const o = await beri("okvir.tsx");
  assert.match(o, /if \(!jeBliznjicaPlatna\(e, mac\)\) return;\s*if \(odprtoPogovornoOkno\(document\)\) return;/);
  assert.match(o, /setPlatno\(!platno, platno \? "gumb" : null\);/);
  assert.match(o, /\}, \[aktivnaStran, platno\]\);/);
});

test("okvir: platno ob Pogovoru, zapomni si stanje, Ctrl/Cmd+D, brez podvojene zanke v pogovoru", async () => {
  const o = await beri("okvir.tsx");
  // CodeRabbit 0.2.55: getter localStorage lahko vrže (zasebni nacin, politika) - shranjevanje ne sme sprožiti napake ob preklopu
  assert.match(o, /try \{ shraniPlatno\(window\.localStorage, odprto\); \} catch \{/);
  assert.match(o, /if \(!jeBliznjicaPlatna\(e, mac\)\) return;/);
  assert.match(o, /onZapri=\{\(\) => setPlatno\(false, "gumb"\)\}/);
  assert.match(o, /useEffect\(\(\) => \{ setFokusPlatna\(null\); \}, \[aktivnaStran\]\);/);
  assert.match(o, /if \(fokusPlatna === "gumb"\) pokaziRef\.current\?\.focus\(\)/);
  assert.match(o, /dodatekStanja=\{platnoZDelom \? null : <NadzorZanke/);
  assert.match(o, /<Platno zavihek=\{zavihekPlatna\}[^\n]*fokus=\{fokusPlatna === "platno"\} \/>/);
  assert.match(o, /aria-expanded=\{false\}[\s\S]{0,160}>\{t2\("platnoPokazi"\)\}/);
  const c = await beri("lina2.css");
  assert.match(c, /\.lina2-pogovor-platno\[data-platno="1"\] \{[^}]*grid-template-columns/);
  assert.match(c, /@media \(width<1100px\) \{\n  \.lina2-pogovor-platno/, "ista meja kot SIRINA_PLATNA");
  const b = await beri("besedila.ts");
  for (const k of ["platnoOznaka", "platnoLinaDela", "platnoPoraba", "platnoSkrij", "platnoPokazi"]) assert.equal(b.match(new RegExp(`\\b${k}: `, "g"))?.length, 2, k);
});

test("vedenje: zacetno stanje, shranjevanje brez izjem, bliznjica po sistemu", async () => {
  const { zacetnoPlatno, shraniPlatno, jeBliznjicaPlatna, SIRINA_PLATNA } = await import("./platno-logika.ts");
  const shramba = (v: string | null) => ({ getItem: () => v });
  assert.equal(zacetnoPlatno(shramba(null), SIRINA_PLATNA), true);
  assert.equal(zacetnoPlatno(shramba(null), SIRINA_PLATNA - 1), false);
  assert.equal(zacetnoPlatno(shramba("0"), 3000), false);
  assert.equal(zacetnoPlatno(shramba("1"), 300), true);
  assert.equal(zacetnoPlatno({ getItem: () => { throw new Error("zasebno"); } }, 3000), true);
  assert.doesNotThrow(() => shraniPlatno({ setItem: () => { throw new Error("kvota"); } }, true));
  const z: Array<[string, string]> = [];
  shraniPlatno({ setItem: (k, v) => void z.push([k, v]) }, false);
  assert.deepEqual(z, [["lina2-platno", "0"]]);
  const e = { key: "d", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, isComposing: false };
  assert.equal(jeBliznjicaPlatna({ ...e, ctrlKey: true }, false), true);
  assert.equal(jeBliznjicaPlatna({ ...e, key: "D", ctrlKey: true }, false), true);
  assert.equal(jeBliznjicaPlatna({ ...e, ctrlKey: true }, true), false, "Ctrl+D na Macu brise znak");
  assert.equal(jeBliznjicaPlatna({ ...e, metaKey: true }, true), true);
  assert.equal(jeBliznjicaPlatna({ ...e, ctrlKey: true, repeat: true }, false), false);
  assert.equal(jeBliznjicaPlatna({ ...e, ctrlKey: true, isComposing: true }, false), false);
  assert.equal(jeBliznjicaPlatna({ ...e, ctrlKey: true, shiftKey: true }, false), false);
});
