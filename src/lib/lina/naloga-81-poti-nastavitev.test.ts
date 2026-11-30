/**
 * Naloga 81 (iz POROCIL-71 in 80): sporocila streznika so lastnika posiljala v »Nastavitve → Računalnik in ključi«, take oznake v
 * Nastavitvah pa ni (kljuci ponudnikov so v podoknu »Možgani«). Vsaka pot »Nastavitve → X« v kodi src/lib/lina mora zaceti z oznako
 * obstojecega podokna Nastavitev (sl, podokna-definicije.ts).
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { en, sl } from "./besedila.ts";
import { NASTAVITVE } from "./podokna-definicije.ts";

const MAPA = path.dirname(fileURLToPath(import.meta.url));

describe("naloga 81: poti »Nastavitve → …« v sporocilih kazejo na obstojece podokno", () => {
  it("vsaka pot se zacne z oznako podokna Nastavitev", () => {
    const oznake = NASTAVITVE.podokna.map((p) => (sl as Record<string, string>)[p.oznaka]).filter((x): x is string => typeof x === "string");
    assert.ok(oznake.includes("Možgani"), JSON.stringify(oznake));
    const napacne: string[] = [];
    for (const ime of readdirSync(MAPA)) {
      if (!/\.tsx?$/.test(ime) || /\.(test|spec)\.tsx?$/.test(ime)) continue;
      const besedilo = readFileSync(path.join(MAPA, ime), "utf8");
      for (const m of besedilo.matchAll(/Nastavitve → ([^."»«`]+)/g)) {
        if (!oznake.some((o) => m[1]!.startsWith(o))) napacne.push(`${ime}: ${m[0].slice(0, 60)}`);
      }
    }
    assert.deepEqual(napacne, []);
  });

  it("enako v angleskih besedilih: »Settings → X« zacne z oznako podokna (en; slepi pregled 81 #11)", () => {
    const oznake = NASTAVITVE.podokna.map((p) => (en as Record<string, string>)[p.oznaka]).filter((x): x is string => typeof x === "string");
    assert.ok(oznake.includes("AI"), JSON.stringify(oznake));
    const napacne: string[] = [];
    for (const ime of readdirSync(MAPA)) {
      if (!/\.tsx?$/.test(ime) || /\.(test|spec)\.tsx?$/.test(ime)) continue;
      const besedilo = readFileSync(path.join(MAPA, ime), "utf8");
      for (const m of besedilo.matchAll(/Settings → ([^."»«`]+)/g)) {
        // »V računu OpenRouter … Settings → Privacy« je pot v racunu ponudnika, ne v Lini
        if (/OpenRouter/.test(besedilo.slice(Math.max(0, m.index! - 60), m.index))) continue;
        if (!oznake.some((o) => m[1]!.startsWith(o))) napacne.push(`${ime}: ${m[0].slice(0, 60)}`);
      }
    }
    assert.deepEqual(napacne, []);
  });
});
