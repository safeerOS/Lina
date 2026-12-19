/**
 * Z7 (posvet zasnove 19. 12. 2026): barve Line 2 samo iz spremenljivk v src/styles.css. V src/components/lina2 (tsx in css) ni trdo
 * zapisanih barv (#hex, rgb(), hsl(), Tailwind barvni razredi), vsaka uporabljena spremenljivka var(--x) je definirana, lina2.css pa
 * nima lastnega temnega selektorja (temo doloca samo styles.css, tudi privzeto temno brez data-theme).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const MAPA = dirname(fileURLToPath(import.meta.url));
const SLOG = join(MAPA, "..", "..", "styles.css");
const datoteke = readdirSync(MAPA).filter((d) => d.endsWith(".tsx") || d.endsWith(".css"));
const vsebina = (d: string) => readFileSync(join(MAPA, d), "utf8");

const BARVE_TW = "amber|emerald|indigo|slate|red|violet|green|blue|yellow|orange|purple|pink|rose|sky|cyan|teal|lime|gray|zinc|neutral|stone|fuchsia|white|black";
const PREPOVEDANO: Array<[string, RegExp]> = [
  ["hex", /#[0-9a-fA-F]{3,8}(?![\w-])/],
  ["rgb/hsl", /\b(?:rgba?|hsla?)\(/],
  ["tailwind", new RegExp(`(?<![\\w-])(?:bg|text|border|from|to|via|ring|fill|stroke|shadow|outline|divide|accent|decoration|placeholder|caret)-(?:${BARVE_TW})(?:-\\d{2,3})?(?![\\w-])`)],
  // imenovana bela/crna kot barva (izjema: maske, kjer crna pomeni »vidno«, ne barvo)
  ["ime barve", /(?<![\w-])(?:white|black)(?![\w-])/],
];

/** Vrstice s prepovedano barvo: "datoteka:vrstica vrsta". Komentarji in maske se ne stejejo. */
export function trdeBarve(viri: Record<string, string>): string[] {
  const najdbe: string[] = [];
  for (const [ime, besedilo] of Object.entries(viri)) {
    besedilo.split("\n").forEach((vrstica, i) => {
      const koda = vrstica.replace(/\/\*.*?\*\//g, "").replace(/^\s*(?:\/\/|\*|\/\*).*$/, "").replace(/\{\/\*.*?\*\/\}/g, "");
      for (const [vrsta, re] of PREPOVEDANO) {
        if (vrsta === "ime barve" && /mask/.test(koda)) continue;
        if (re.test(koda)) najdbe.push(`${ime}:${i + 1} ${vrsta}`);
      }
    });
  }
  return najdbe;
}

test("samopreizkus: zazna hex, rgb, Tailwind barve in belo; ne zazna spremenljivk in mask", () => {
  assert.deepEqual(trdeBarve({ "a.tsx": 'className="bg-emerald-500"\nfill="#ffc531"\nrgba(1, 2, 3, .5)\ntext-white\nbg-[var(--color-ink)]\nmask: radial-gradient(#0000, black)' }).length, 5);
  assert.deepEqual(trdeBarve({ "a.css": "color: var(--color-moss);\nhref=\"#glavna-vsebina\"" }), []);
});

test("Z7: v src/components/lina2 ni trdo zapisanih barv (samo spremenljivke iz styles.css)", () => {
  const viri = Object.fromEntries(datoteke.map((d) => [d, vsebina(d)]));
  assert.deepEqual(trdeBarve(viri), []);
});

test("Z7: vsaka uporabljena spremenljivka var(--x) v lina2 je definirana (styles.css ali lina2.css)", () => {
  const definirane = new Set<string>();
  for (const vir of [readFileSync(SLOG, "utf8"), vsebina("lina2.css")]) for (const m of vir.matchAll(/(--[\w-]+)\s*:/g)) definirane.add(m[1]);
  // spremenljivke, ki jih nastavi koda (style.setProperty / style={{ "--x": ... }})
  for (const d of datoteke) for (const m of vsebina(d).matchAll(/["'](--[\w-]+)["']/g)) definirane.add(m[1]);
  const manjkajo = new Set<string>();
  for (const d of datoteke) for (const m of vsebina(d).matchAll(/var\((--[\w-]+)/g)) if (!definirane.has(m[1])) manjkajo.add(`${d} ${m[1]}`);
  assert.deepEqual([...manjkajo], []);
});

test("Z7: lina2.css ne preglasi barv teme in nima lastnega temnega selektorja", () => {
  const css = vsebina("lina2.css");
  assert.doesNotMatch(css, /data-theme="dark"/, "temo doloca styles.css (tudi privzeto temno brez data-theme)");
  assert.doesNotMatch(css, /--color-[\w-]+\s*:/, "lina2.css ne sme na novo nastaviti --color-*");
  assert.doesNotMatch(css, /--(?:aurora-\d|hero-ink|color-on-ink)\s*:/, "lastne barvne spremenljivke so odstranjene");
});

// Pregled zasnove (SREDNJE-3): brez outline-none brez nadomestka; viden fokus da globalni obroc iz styles.css
test("Z8: lina2 in lina-geslo-nastavi nimata razreda outline-none (razen focus-visible pod obrocem okvirja)", () => {
  const najdbe: string[] = [];
    const datoteke = [...readdirSync(MAPA).filter((f) => f.endsWith(".tsx")).map((f) => join(MAPA, f)), join(MAPA, "..", "lina-geslo-nastavi.tsx")];
  for (const p of datoteke) {
    readFileSync(p, "utf8").split("\n").forEach((v, i) => {
      if (!/^\s*(\/\/|\*|\/\*)/.test(v) && /(?<![\w-])(?:focus:)?outline-none\b/.test(v.replace(/focus-visible:outline-none/g, ""))) najdbe.push(`${p.slice(MAPA.length + 1)}:${i + 1}`);
    });
  }
  assert.deepEqual(najdbe, []);
});
