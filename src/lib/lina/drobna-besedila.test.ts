/** C7 (pregled 12. 12. 2026): besedilo v Lini 2 ni manjse od 13 px (.8125rem). */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";

const MAPA = new URL("../../components/lina2/", import.meta.url).pathname;

it("C7: lina2.css nima pisave pod .8125rem", () => {
  const css = readFileSync(path.join(MAPA, "lina2.css"), "utf8");
  const slabe = [...css.matchAll(/font-size:\s*(0?\.\d+)rem/g)].filter((m) => Number(m[1]) < 0.8125).map((m) => m[0]);
  assert.deepEqual(slabe, []);
});

it("C7: komponente lina2 nimajo text-[9..12px]", () => {
  const slabe: string[] = [];
  for (const ime of readdirSync(MAPA).filter((f) => f.endsWith(".tsx"))) {
    for (const m of readFileSync(path.join(MAPA, ime), "utf8").matchAll(/text-\[(\d+)px\]/g)) if (Number(m[1]) < 13) slabe.push(`${ime}: ${m[0]}`);
  }
  assert.deepEqual(slabe, []);
});
