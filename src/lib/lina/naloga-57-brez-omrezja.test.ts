// NALOGA-57, tocka 5: nic od ucenja iz izkusenj ne gre v oblak. (1) Graf uvozov modulov ucenja (staticni IN dinamicni import())
// ne vsebuje omreznih modulov ali klicev; (2) zapis, analiza, model in pregled tecejo z onemogocenim fetch.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { normirajTip as normirajOrkestrator } from "./orkestrator-ucenje.ts";
import { dodajIzkusnjo } from "./izkusnje-zapis.server.ts";
import { analiziraj, normirajTip, pregledUcenja } from "./ucenje-izkusenj.server.ts";

const MAPA = path.dirname(fileURLToPath(import.meta.url));
const VSTOPI = ["izkusnje-zapis.server.ts", "izkusnje-analiza.ts", "izkusnje-model.ts", "ucenje-izkusenj.server.ts"];
const OMREZJE = /node:(http|https|http2|net|tls|dgram|dns)\b|from ["'](ws|undici|node-fetch|axios)["']|\bfetch\s*\(|\bWebSocket\b|XMLHttpRequest|\bEventSource\b/;

test("graf uvozov ucenja nima omrezja (staticni in dinamicni uvozi, brez 'import type')", async () => {
  const videno = new Set<string>();
  const vrsta = [...VSTOPI];
  while (vrsta.length) {
    const ime = vrsta.pop()!;
    if (videno.has(ime)) continue;
    videno.add(ime);
    const koda = await readFile(path.join(MAPA, ime), "utf8");
    const brezKomentarjev = koda.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    assert.doesNotMatch(brezKomentarjev, OMREZJE, `omrezje v ${ime}`);
    const uvozi = [...brezKomentarjev.matchAll(/(?:^|\n)\s*import\s+(?!type\b)[^;]*?from\s+["'](\.\/[^"']+)["']|import\(\s*["'](\.\/[^"']+)["']\s*\)/g)].map((m) => (m[1] ?? m[2])!.slice(2));
    vrsta.push(...uvozi);
  }
  assert.ok(videno.has("store.server.ts") && videno.has("izbira-mozganov.ts"), `graf: ${[...videno].join(", ")}`);
  assert.equal(videno.has("orkestrator-ucenje.ts"), false, "samo uvoz tipa");
});

test("zapis, analiza in pregled tecejo z onemogocenim fetch", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "lina-n57-mreza-"));
  const prej = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error("omrezje v ucenju");
  }) as typeof fetch;
  try {
    for (let i = 0; i < 120; i++) {
      await dodajIzkusnjo({ cas: i, naloga: "", tip: "t", stopnja: "zahtevno", mozgani: i % 2 ? "gemini|gemini-2.5-flash" : "anthropic|claude-opus-4", veriga: i % 3 ? ["beri"] : ["pisi"], izid: i % 3 ? "uspeh" : "neuspeh", razlog: "x", koraki: 1, ms: 1, zetoni: 1, cena: 1, jezik: "sl", znanje: 0, okuzeno: 0, kandidat: "", krak: "" }, { dir });
    }
    const s = await analiziraj(dir, { register: new Set(["beri", "pisi"]), zahtevaPotrditev: new Set() }, 1);
    assert.ok(s.vescine.length >= 1, "vzorec beri > pisi najden");
    assert.ok(s.model, "model naucen");
    const p = await pregledUcenja(dir);
    assert.equal(p.statistike.skupaj, 120);
  } finally {
    globalThis.fetch = prej;
    await rm(dir, { recursive: true, force: true });
  }
});

test("normirajTip je enak kot v orkestratorju", () => {
  for (const t of ["Kontrola tiska", "ČŠŽ-test", "", 5, "  --a--b  ", "x".repeat(60)]) assert.equal(normirajTip(t), normirajOrkestrator(t));
});
