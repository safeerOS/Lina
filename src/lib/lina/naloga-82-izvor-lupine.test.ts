// Naloga 82 (slepi pregled izdaje 0.2.15, lupina): preverba izvora v lupini (navigacija in dovoljenja mikrofona) primerja izvor URL, ne
// predpone niza - http://127.0.0.1:<vrata>@tuj.example/ se zacne z naslovom streznika, a je drug gostitelj (127.0.0.1:<vrata> je userinfo).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";

const zahtevaj = createRequire(import.meta.url);
const { istiIzvor } = zahtevaj("../../../lupina/pomocniki.js") as { istiIzvor: (url: unknown, naslov: string) => boolean };
const NASLOV = "http://127.0.0.1:41234";

test("istiIzvor: samo isti izvor kot streznik Line", () => {
  assert.equal(istiIzvor(`${NASLOV}/`, NASLOV), true);
  assert.equal(istiIzvor(`${NASLOV}/#klic`, NASLOV), true);
  assert.equal(istiIzvor(`${NASLOV}@tuj.example/`, NASLOV), false, "userinfo");
  assert.equal(istiIzvor(`${NASLOV}5/`, NASLOV), false, "daljsa vrata");
  assert.equal(istiIzvor(`${NASLOV}.tuj.example/`, NASLOV), false);
  assert.equal(istiIzvor("http://localhost:41234/", NASLOV), false);
  assert.equal(istiIzvor("ni url", NASLOV), false);
  assert.equal(istiIzvor(undefined, NASLOV), false);
  assert.equal(istiIzvor(`${NASLOV}/`, ""), false, "pred zagonom streznika");
});

test("lupina ne preverja izvora s startsWith(naslov)", () => {
  const main = readFileSync(path.join(import.meta.dirname, "../../../lupina/main.js"), "utf8");
  assert.equal(/startsWith\(naslov\)/.test(main), false);
  assert.ok((main.match(/istiIzvor\(/g) ?? []).length >= 2);
});
