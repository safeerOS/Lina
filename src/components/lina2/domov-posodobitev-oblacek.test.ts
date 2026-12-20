import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { t2, sl2, en2 } from "./besedila.ts";

test("besedila za oblaček posodobitve: slovenski in angleški prevodi", () => {
  assert.ok(sl2.posGovorNaslov.includes("{r}"));
  assert.ok(sl2.posGovorPoziv.length > 5);
  assert.ok(sl2.posGovorZacenjam.length > 5);
  assert.ok(sl2.posGovorZacela.length > 5);
  assert.ok(sl2.posGovorNapaka.length > 5);

  assert.ok(en2.posGovorNaslov.includes("{r}"));
  assert.ok(en2.posGovorPoziv.length > 5);
  assert.ok(en2.posGovorZacenjam.length > 5);
  assert.ok(en2.posGovorZacela.length > 5);
  assert.ok(en2.posGovorNapaka.length > 5);

  const formatirano = t2("posGovorNaslov").replace("{r}", () => "0.2.14.5");
  assert.equal(formatirano, "Na voljo imam novo posodobitev 0.2.14.5!");
});

test("lina2.css: stil za oblaček posodobitve nad usta Line", () => {
  const css = readFileSync(path.resolve("src/components/lina2/lina2.css"), "utf8");
  // lastnik 20. 12. 2026: oblacka ob liku ni vec; obvestilo je majhna kartica nad Zadnjimi klici
  assert.ok(css.includes(".lina-posodobitev-mala"));
  assert.ok(css.includes(".lina-posodobitev-znacka"));
  assert.ok(!css.includes(".lina-hero-oblacek"));
  // Z7 (posvet zasnove 19. 12. 2026): brez lastnega temnega selektorja; obe temi iz spremenljivk styles.css
  assert.ok(!css.includes('data-theme="dark"'));
  assert.ok(css.includes(".lina-posodobi-gumb"));
});

test("domov.tsx: oblaček podpira klik za zagon posodobitve", () => {
  const tsx = readFileSync(path.resolve("src/components/lina2/domov.tsx"), "utf8");
  assert.ok(tsx.includes("novaRazlicica"));
  // lastnik 20. 12. 2026: obvestilo ostane, manjse, NAD kartico Zadnji klici
  assert.ok(tsx.includes("lina-posodobitev-mala"));
  assert.ok(tsx.indexOf("lina-posodobitev-mala") < tsx.indexOf("lina-karta lina-zadnji-klici"));
  assert.ok(tsx.includes("zazeniPosodobitev"));
  // Z8: posodobitev sprozi pravi gumb; <details> z opombami ni znotraj role="button"
  assert.match(tsx, /<button type="button" className="lina-posodobi-gumb[^"]*" onClick=\{zazeniPosodobitev\}/);
  assert.ok(!tsx.includes('role="button"'));
  assert.ok(tsx.includes("posodobiLinoFn"));
  assert.ok(tsx.includes("t2(\"posGovorNaslov\")"));
  // oblacka ni vec (lastnik 20. 12. 2026): gumb v mali kartici nosi kratko besedo »Posodobi«, ne poziva h kliku na oblacek
  assert.ok(tsx.includes("t2(\"posPasGumb\")"));
  assert.ok(!tsx.includes("t2(\"posGovorPoziv\")"));
});
