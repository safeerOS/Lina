/** Grok in agy 19. 12. 2026: klic ne vodi naprej; besedilo »Dodaj v imenik« je obstajalo, gumba ni bilo. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("kartica klica ima »Dodaj v imenik« samo za neznano stevilko; obstojec stik se ne prepise", async () => {
  const s = await readFile(new URL("./prevzeti-klici.tsx", import.meta.url), "utf8");
  assert.match(s, /"kliciDodajVImenik"/, "gumb uporablja obstojece besedilo");
  assert.match(s, /imenikShraniFn\(\{ data: \{ ime: \(ime \|\| tel\)\.slice\(0, 80\), telefon: tel, .*samoNov: true/, "strezik obstojecega stika ne prepise; ime v meji");
  assert.match(s, /disabled=\{v\?\.stanje === "teku"\}/, "brez dvojnega posiljanja");
});

test("Dodaj v imenik: napaka ohrani gumb in je opozorilo; ze znana ali kratka stevilka gumba nima; besedila v obeh jezikih (pregled agy 9-10 / Grok 6, 19. 12.)", async () => {
  const s = await readFile(new URL("./prevzeti-klici.tsx", import.meta.url), "utf8");
  assert.match(s, /role="alert" className="text-xs font-medium text-\[var\(--color-signal\)\]">\{sporociloStreznika\(v\.sporocilo\)\}/, "napaka v barvi napake, preveden niz streznika");
  assert.match(s, /const znana = \(tel: string\) => \{\s*const n = normalizirajTelefon\(tel\);\s*return n\.replace\(\/\\D\/g, ""\)\.length < 6 \|\| znaneStevilke\.has\(n\);/, "anonimni klic ali stevilka iz imenika: brez gumba");
  assert.match(s, /void imenikSeznamFn\(\)/, "stevilke iz zivega imenika");
  assert.match(s, /aria-disabled=\{v\?\.stanje === "dodano"\}/, "po dodajanju gumb ostane (fokus ne pade na body)");
  assert.match(s, /t2\("kliciImenikOpomba"\)/, "opomba iz besedil");
  const b = await readFile(new URL("./besedila.ts", import.meta.url), "utf8");
  assert.equal(b.match(/kliciImenikOpomba: /g)?.length, 2);
});
