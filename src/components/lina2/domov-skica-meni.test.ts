/**
 * Skica lastnika 20. 12. 2026: stranski meni dobi stevilo dogodkov danes ob Koledarju, skupino »Hitri dostop« in razlicico v dnu.
 * Vse iz pravih virov in s pravimi cilji. Vecina trditev je branje izvorne kode okvirja (okvir.tsx je komponenta s strezniskimi
 * funkcijami in je node:test ne more izrisati); cilji in besedila so preverjeni z uvozom.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { en2, sl2 } from "./besedila.ts";
import { jeStran } from "./okvir-meni.ts";

const okvir = readFileSync(new URL("./okvir.tsx", import.meta.url), "utf8");

test("Hitri dostop: vsak vnos ima pravi cilj (Naloge, ukazno polje); brez izmisljenih strani", () => {
  for (const nacin of ["osebna", "podjetje", undefined]) assert.equal(jeStran("racunalnik", nacin), true, String(nacin));
  // NOVA-1: klik v Nalogah z odprto sejo mora odpreti prazen obrazec, zato lupina ponastavi izbrano sejo
  assert.match(okvir, /data-hitri="naloga"[^>]*onClick=\{\(\) => \{ setNovaNaloga\(Date\.now\(\)\); pojdi\("racunalnik", true\); \}\}/);
  assert.match(okvir, /<AsistentPanel[\s\S]{0,900}novaNaloga=\{novaNaloga\}/);
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  assert.match(pogovor, /if \(novaNaloga\) setIzbranaSeja\(null\);\s*\}, \[novaNaloga\]\)/);
  // po »Začni« se odpre seja nove naloge
  assert.match(pogovor, /<OrkestratorKartica brezSeznama brezZunanjeKode onSeja=\{setIzbranaSeja\}/);
  assert.match(okvir, /data-hitri="iskanje"[^>]*onClick=\{vUkaznoPolje\}/);
  // »Iskanje« in bliznjici `/`, Ctrl+K gredo skozi ISTO funkcijo (fokus v ukazno polje; kjer ga ni, najprej Domov)
  assert.match(okvir, /function vUkaznoPolje\(\) \{[\s\S]{0,400}\[data-ukazno-polje\][\s\S]{0,300}pojdiRef\.current\("domov", true\)/);
  assert.equal(okvir.split("data-hitri=").length - 1, 2, "Nastavitve so obstojeci vnos menija, ne tretji gumb");
});

test("stevilo ob Koledarju je iz istega branja kot kartica (useDanes), brez podatkov ga ni; ime vnosa ga pove bralniku", () => {
  assert.equal(okvir.split("useDanes()").length - 1, 1, "eno branje koledarja za meni in kartico");
  assert.match(okvir, /const dogodkovDanes = danes\.pregled \? danes\.vrstice\.length : 0;/);
  assert.match(okvir, /n\.id === "koledar" && dogodkovDanes > 0 \? <span className="lina2-znacka-st lina2-znacka-tiha" aria-hidden="true">\{dogodkovDanes\}<\/span> : null/);
  assert.match(okvir, /`\$\{n\.oznaka\}: \$\{dogodkovDanes\} \$\{t2\("navDanes"\)\}`/);
  assert.match(okvir, /<DomovPanel[\s\S]{0,900}danes=\{danes\}/);
});

test("razlicica v dnu menija je namescena razlicica (isti vir kot Nastavitve), sicer je ni", () => {
  assert.match(okvir, /stanjePosodobitveFn\(\)\.then\(\(st\) => \{ if \(ziv && st\.naVoljo\) setRazlicica\(st\.namescena\); \}\)/);
  assert.match(okvir, /\{razlicica && !zmanjsan \? <p className="lina2-razlicica">/);
  assert.doesNotMatch(okvir, /lina2-razlicica">\s*(Lina )?\d/, "brez vpisane stevilke");
});

test("skica: brez zgornje menijske vrstice, »Vse sisteme OK«, »100 % lokalno« in izmisljenega imena", () => {
  const vse = [okvir, readFileSync(new URL("./domov.tsx", import.meta.url), "utf8"), JSON.stringify(sl2), JSON.stringify(en2)].join("\n");
  assert.doesNotMatch(vse, /Vse sisteme|All systems|100 ?% lokalno|100% local/i);
  assert.doesNotMatch(okvir, /role="menubar"/);
  for (const k of ["navHitriDostop", "navIskanje", "navDanes", "navRazlicica", "domNovaNaloga"] as const) {
    assert.ok(sl2[k] && en2[k], k);
  }
  assert.ok(sl2.navRazlicica.includes("{r}") && en2.navRazlicica.includes("{r}"));
});
