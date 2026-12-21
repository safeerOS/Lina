/** G7 (0.2.64): globalna bliznjica preklopi mikrofon pogovora. Cista odlocitev in zica v lupini; Electron se ne zazene. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const P = createRequire(import.meta.url)("../../../lupina/pomocniki.js") as { pritisnjenoNaNovo?: (zdaj: number, zadnji: number) => boolean };

test("drzana tipka (samodejno ponavljanje) je en pritisk, nov pritisk pa preklopi", () => {
  assert.ok(P.pritisnjenoNaNovo);
  let zadnji = Number.NEGATIVE_INFINITY;
  let preklopov = 0;
  // pritisk, 660 ms zamika, nato ponavljanje na 40 ms; cez 2 s nov pritisk
  for (const zdaj of [0, 660, 700, 740, 780, 2_780]) {
    if (P.pritisnjenoNaNovo(zdaj, zadnji)) preklopov += 1;
    zadnji = zdaj;
  }
  assert.equal(preklopov, 2);
});

test("lupina: bliznjica pokaze okno (snemanje je vidno) in poklice isto dejanje kot klik mikrofona; zasedena tipka gre v dnevnik", () => {
  const m = readFileSync(new URL("../../../lupina/main.js", import.meta.url), "utf8");
  const f = m.slice(m.indexOf("function preklopiMikrofonPogovora"));
  assert.match(f, /^function preklopiMikrofonPogovora\(\) \{[\s\S]*?pritisnjenoNaNovo\([\s\S]*?pokazi\(\);[\s\S]*?window\.__linaMikrofon \? \(window\.__linaMikrofon\(\), true\) : false/);
  assert.match(m, /if \(!globalShortcut\.register\("Control\+Alt\+P", preklopiMikrofonPogovora\)\) dnevnikNapak\?\.lupina\(/);
});
