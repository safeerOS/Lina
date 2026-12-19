/** Grok in agy 19. 12. 2026: klic ne vodi naprej; besedilo »Dodaj v imenik« je obstajalo, gumba ni bilo. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("kartica klica ima »Dodaj v imenik« samo za neznano stevilko; obstojec stik se ne prepise", async () => {
  const s = await readFile(new URL("./prevzeti-klici.tsx", import.meta.url), "utf8");
  assert.match(s, /t2\("kliciDodajVImenik"\)/, "gumb uporablja obstojece besedilo");
  assert.match(s, /imenikShraniFn\(\{ data: \{ ime: ime \|\| tel, telefon: tel, .*samoNov: true/, "strezik obstojecega stika ne prepise");
  assert.match(s, /disabled=\{vImenik\[sid\] === "teku"\}/, "brez dvojnega posiljanja");
  assert.match(s, /role="status"/, "potrditev ali napaka je vidna in prebrana");
});
