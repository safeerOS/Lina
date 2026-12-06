/**
 * Preverba vmesnika po zamisli lint-artifact iz nexu-io/open-design (Apache-2.0, craft/anti-ai-slop.md, prebrano 6. 12. 2026;
 * pravila tam prirejena po referodesign/refero_skill, MIT). Lastna koda. Privzeta vijolično-modra paleta (Tailwind indigo/violet),
 * zunanje nadomestne slike in nadomestno besedilo v vmesniku pomenijo, da barvni žetoni Line niso bili uporabljeni.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PREPOVEDANO: Array<[string, RegExp]> = [
  ["privzeta vijolično-modra (uporabi var(--color-brass) ali drug žeton)", /#(?:6366f1|4f46e5|4338ca|3730a3|8b5cf6|7c3aed|a855f7|818cf8|a5b4fc|c7d2fe|eef2ff|312e81)|rgba?\(\s*99,\s*102,\s*241/i],
  ["zunanja nadomestna slika", /unsplash\.com|placehold\.co|placekitten\.com|picsum\.photos/i],
  ["nadomestno besedilo", /lorem ipsum/i],
];

function datoteke(mapa: string): string[] {
  return readdirSync(mapa, { withFileTypes: true }).flatMap((d) => {
    const pot = path.join(mapa, d.name);
    if (d.isDirectory()) return datoteke(pot);
    return /\.(css|tsx)$/.test(d.name) && !/\.(test|spec)\./.test(d.name) ? [pot] : [];
  });
}

test("vmesnik ne uporablja privzete palete, zunanjih nadomestnih slik in nadomestnega besedila", () => {
  const vse = ["components", "routes", "styles"].flatMap((m) => { try { return datoteke(path.join(SRC, m)); } catch { return []; } });
  assert.ok(vse.some((p) => p.endsWith("lina2.css")), "kontrola: slog Line je med pregledanimi datotekami");
  const najdbe = vse.flatMap((pot) => readFileSync(pot, "utf8").split("\n").flatMap((vrstica, i) =>
    PREPOVEDANO.filter(([, r]) => r.test(vrstica)).map(([kaj]) => `${path.relative(SRC, pot)}:${i + 1} ${kaj}`)));
  assert.deepEqual(najdbe, []);
});
