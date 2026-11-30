// NALOGA-103 (R4-9, zasebnost): okno ne nalaga pisav z Googla. Pisave Fraunces in Outfit (OFL) so v public/pisave,
// @font-face v src/styles.css z ISTIMI tezami, kot jih je zahtevala stara povezava na Google (videz enak; meritev 1440x900
// pred/po: 0 razlicnih pik). Zgrajeni izhod (.output/) se pregleda, ce obstaja (po `vite build`); sicer je ta del preskocen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const KOREN = path.resolve(import.meta.dirname, "../../..");
const GOOGLE = /fonts\.(googleapis|gstatic)\.com/;

// Dogovorjene konstante (ne izracun iz kode): teze stare zahteve na Google in sha256 datotek iz @fontsource-variable 5.3.0.
const TEZE: Record<string, number[]> = { Fraunces: [560, 680], Outfit: [380, 500, 640] };
const ODTISI: Record<string, string> = {
  "fraunces-latin-opsz-normal.woff2": "7234ed860a9cc83045413c4faee63c960a8f2d1917adcf728119307d56e0d783",
  "fraunces-latin-ext-opsz-normal.woff2": "a2930b27d13a228bd9ab6a49269b5f800237892ad560cb9dd7fab01b1620f88e",
  "outfit-latin-wght-normal.woff2": "6c18d579fd87c3776be068b762cbc83fde3acb543d49eabd3ade842eb987e887",
  "outfit-latin-ext-wght-normal.woff2": "0f53d1c03b3918d744a843b5039001ee31695ca1e255e3914188df81beb461e9",
};

function datoteke(mapa: string, izpusti: (p: string) => boolean): string[] {
  const izid: string[] = [];
  for (const ime of readdirSync(mapa)) {
    const p = path.join(mapa, ime);
    if (izpusti(p)) continue;
    if (statSync(p).isDirectory()) izid.push(...datoteke(p, izpusti));
    else izid.push(p);
  }
  return izid;
}

function zadetkiGoogle(mape: string[], izpusti: (p: string) => boolean): string[] {
  const izid: string[] = [];
  for (const m of mape) {
    for (const f of datoteke(path.join(KOREN, m), izpusti)) {
      if (GOOGLE.test(readFileSync(f).toString("latin1"))) izid.push(path.relative(KOREN, f));
    }
  }
  return izid;
}

test("103-1 izvorna koda okna (src, public, lupina, server, scripts) ne omenja fonts.googleapis.com/fonts.gstatic.com", () => {
  const izpusti = (p: string) => /[\\/]node_modules$/.test(p) || /\.(test|spec)\.ts$/.test(p);
  const pregledane = datoteke(path.join(KOREN, "src"), izpusti).length;
  assert.ok(pregledane > 100, `pregledanih datotek src: ${pregledane}`);
  assert.deepEqual(zadetkiGoogle(["src", "public", "lupina", "server", "scripts"], izpusti), []);
});

test("103-2 zgrajeni izhod (.output) ne omenja Googlovih pisav", (t) => {
  const izhod = path.join(KOREN, ".output");
  if (!existsSync(izhod)) {
    t.skip("ni .output (najprej vite build)");
    return;
  }
  assert.deepEqual(zadetkiGoogle([".output"], () => false), []);
  const vse = datoteke(izhod, () => false);
  assert.ok(vse.some((f) => f.endsWith(".woff2") && f.includes(`${path.sep}pisave${path.sep}`)), "pisave niso v zgrajenem izhodu");
  assert.ok(vse.some((f) => f.endsWith(".css") && readFileSync(f, "utf8").includes("/pisave/outfit-latin-wght-normal.woff2")), "CSS izhoda ne kaze na pisave v paketu");
});

test("103-3 @font-face: iste druzine in teze kot prej na Googlu, vsaka pot kaze na pripeto datoteko v public/pisave", () => {
  const css = readFileSync(path.join(KOREN, "src/styles.css"), "utf8");
  const pravila = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  const najdeno: Record<string, Set<number>> = {};
  for (const p of pravila) {
    const druzina = /font-family:\s*"([^"]+)"/.exec(p)?.[1] ?? "";
    const teza = Number(/font-weight:\s*(\d+)\s*;/.exec(p)?.[1]);
    const url = /url\("\/pisave\/([^"]+)"\)/.exec(p)?.[1] ?? "";
    assert.ok(druzina in TEZE, `neznana druzina: ${druzina}`);
    assert.ok(url in ODTISI && url.startsWith(druzina.toLowerCase()), `pot ${url} za ${druzina}`);
    (najdeno[druzina] ??= new Set()).add(teza);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(najdeno).map(([k, v]) => [k, [...v].sort((a, b) => a - b)])), TEZE);
  // vsaka teza ima obe podmnozici (latin za anglescino, latin-ext za c/s/z)
  assert.equal(pravila.length, 2 * Object.values(TEZE).flat().length);
  assert.match(css, /--font-sans: "Outfit"/);
  assert.match(css, /--font-display: "Fraunces"/);
});

test("103-4 datoteke pisav so nespremenjene (sha256) in licenca OFL je ob njih in v NOTICE", () => {
  for (const [ime, odtis] of Object.entries(ODTISI)) {
    const vsebina = readFileSync(path.join(KOREN, "public/pisave", ime));
    assert.equal(createHash("sha256").update(vsebina).digest("hex"), odtis, ime);
  }
  for (const ime of ["OFL-Fraunces.txt", "OFL-Outfit.txt"]) {
    assert.match(readFileSync(path.join(KOREN, "public/pisave", ime), "utf8"), /SIL Open Font License, Version 1\.1/);
  }
  const notice = readFileSync(path.join(KOREN, "NOTICE"), "utf8");
  for (const del of ["public/pisave/", "Fraunces", "Outfit", "SIL Open Font License 1.1"]) assert.ok(notice.includes(del), del);
});
