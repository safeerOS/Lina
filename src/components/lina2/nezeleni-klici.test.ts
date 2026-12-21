/** T2/T3 (0.2.64): gumb »Blokiraj« na kartici klica, razveljavitev, stikalo tujine. Izris na strezniku in vezava iz izvorne kode. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const beri = (p: string) => readFile(new URL(p, import.meta.url), "utf8");

test("kartica klica: Blokiraj/Odblokiraj po stevilki klica (from), ne po povedani; ne za skrito ali stevilko v sili", async () => {
  const s = await beri("./prevzeti-klici.tsx");
  assert.match(s, /const zaBlokado = jeBlokirljiva\(call\.from \?\? ""\)/);
  assert.match(s, /onClick=\{\(\) => preklopiBlokado\(call\.from, !blokiran\)\}/);
  assert.match(s, /t2\(blokiran \? "kliciOdblokiraj" : "kliciBlokiraj"\)/, "ista tipka blokado tudi razveljavi, fokus ostane");
  assert.match(s, /disabled=\{blokadaTece\}/);
  assert.match(s, /<NezeleniKlici /);
  assert.match(s, /void readPravilaFn\(\)/, "stanje z diska ob odprtju, ne iz zastarelega nalaganja strani");
  assert.match(s, /call\.zavrnjen \? \(/, "znacka zavrnjenega klica");
  assert.match(s, /call\.prekinjen \? "kliciZavrnjenPrekinjen"/, "klic, ki ga je telefon ze dvignil, ni »zavrnjen«");
});

test("stikalo tujine: shrani samo svoji polji, napaka je vidna, oznake in besedila v obeh jezikih", async () => {
  const s = await beri("./nezeleni-klici.tsx");
  assert.match(s, /savePravilaFn\(\{ data: popravek \}\)/);
  assert.match(s, /type="checkbox"/);
  assert.match(s, /role="alert"/);
  assert.match(s, /htmlFor=\{idIzjem\}/);
  assert.doesNotMatch(s, /#[0-9a-f]{3,6}\b/i, "barve samo iz spremenljivk");
  const b = await beri("./besedila.ts");
  for (const k of new Set([...`${s}${await beri("./prevzeti-klici.tsx")}`.matchAll(/"(nezeleni\w+|klici(?:Blokiraj|Odblokiraj|Zavrnjen\w+|Blokada\w+))"/g)].map((m) => m[1]!))) assert.equal(b.match(new RegExp(`^  ${k}: `, "gm"))?.length, 2, k);
  assert.match(b, /ponaredijo slovensko številko/);
});

test("streznik: blokirajStevilkoFn z zetonom seje", async () => {
  assert.match(await beri("../../lib/lina/functions.ts"), /return blokirajStevilko\(data\?\.stevilka, data\?\.blokiraj, await sessionToken\(\)\)/);
});
