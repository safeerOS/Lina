// Varovalo pred razhajanjem protokola Lina (TS) <-> telefon (Kotlin): vrste dogodkov in tipi stanja morajo biti na obeh straneh iste.
// Ideja iz JARVIS (https://github.com/ankitjha67/JARVIS, protocol.py kot zrcalo protocol.ts; repozitorij nima licence, zato samo ideja,
// koda je naša). Skupni vektorji primerjajo podatke; ta preizkus pade že, ko nekdo doda vrsto samo na eni strani.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { VRSTE_ODGOVORA } from "./kanal-claude.ts";

const tu = path.dirname(fileURLToPath(import.meta.url));
const ts = readFileSync(path.join(tu, "asistent.server.ts"), "utf8");
const kt = readFileSync(path.join(tu, "../../../openline/android/podpis/src/main/kotlin/si/safeer/lina/podpis/AsistentProtokol.kt"), "utf8");

const razvrsti = (x: Iterable<string>) => [...new Set(x)].sort();

test("vsako vrsto dogodka, ki jo Lina pošlje telefonu, telefon razbere (in nobene druge)", () => {
  const unija = /export type Dogodek =([\s\S]*?)\n\n/.exec(ts)?.[1] ?? "";
  const lina = razvrsti([...unija.matchAll(/\{ vrsta: "([a-z-]+)"/g)].map((m) => m[1]!));
  const veja = /when \(niz\(o, "vrsta", 32\)\) \{([\s\S]*?)else -> null/.exec(kt)?.[1] ?? "";
  const telefon = razvrsti([...veja.matchAll(/^\s*"([a-z-]+)" ->/gm)].map((m) => m[1]!));
  assert.ok(lina.length >= 3, "unija Dogodek ni bila najdena");
  assert.deepEqual(telefon, lina);
});

test("vsak tip stanja (odgovor Claude Code) telefon pozna", () => {
  // »koncano« ne potuje kot tip stanja: konec je dogodek vrste izid
  const lina = razvrsti(VRSTE_ODGOVORA.filter((v) => v !== "koncano"));
  const telefon = razvrsti([...kt.matchAll(/tip == "([a-z-]+)"/g)].map((m) => m[1]!));
  assert.ok(lina.length >= 1, "VrstaOdgovora ni bila najdena");
  assert.deepEqual(telefon, lina);
});
