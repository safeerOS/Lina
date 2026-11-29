/**
 * Meja zaupanja avtonomije Line (lastnik 15. 11. 2026): pravila, prejemnike in predloge lahko spremeni samo seja lastnika. Zato
 * nobena pot od klicatelja, SMS, e-poste, spleta ali asistentke ne sme uvoziti modulov avtonomije; izjema je nujni.server.ts, ki sme
 * uvoziti SAMO bralno stikalo jeUstavljeno (»ustavi vse« ustavi tudi nujno obvestilo in prevezavo). Preizkus bere izvorno kodo.
 * Dodatno: vsak javni ukaz zacne z requireOwner, besedila vmesnika imajo sl in en z enakimi kljuci, v vmesniku ni »TODO«.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { IZIDI, NACINI, PREPOVEDANA_OPRAVILA, RAZLOGI, VRSTE_OPRAVIL, DOVOLJENI_IZVORI } from "./avtonomija.ts";
import { enA, slA, tA } from "./besedila-avtonomija.ts";

const KOREN_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function izvornaKoda(mapa: string, izhod: string[] = []): string[] {
  for (const ime of readdirSync(mapa)) {
    const pot = path.join(mapa, ime);
    if (statSync(pot).isDirectory()) izvornaKoda(pot, izhod);
    else if (/\.(ts|tsx)$/.test(ime) && !/\.test\.(ts|tsx)$/.test(ime) && ime !== "routeTree.gen.ts") izhod.push(pot);
  }
  return izhod;
}

const UVOZ = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']*avtonomija[^"']*)["']/g;

function uvozeniModuliAvtonomije(vir: string): string[] {
  return [...vir.matchAll(UVOZ)].map((m) => path.basename(m[1])).sort();
}

describe("uvozi modulov avtonomije", { concurrency: 1 }, () => {
  it("samo znani moduli uvazajo avtonomijo; klic, splet, asistentka in zivi tok je ne", () => {
    const datoteke = izvornaKoda(KOREN_SRC);
    assert.ok(datoteke.length > 50, "preizkus mora res prebrati izvorno kodo");
    const najdeno: Record<string, string[]> = {};
    for (const d of datoteke) {
      const rel = path.relative(KOREN_SRC, d).split(path.sep).join("/");
      // 22. 11. 2026: prevodi besedila-avtonomija.<jezik>.ts so del besedil (uvozijo samo tip), kot v avtonomija.test.ts.
      if (/(^|\/)avtonomija[^/]*\.(ts|tsx)$/.test(rel) || /(^|\/)besedila-avtonomija(\.[a-z]{2})?\.ts$/.test(rel)) continue;
      const u = uvozeniModuliAvtonomije(readFileSync(d, "utf8"));
      if (u.length) najdeno[rel] = u;
    }
    assert.deepEqual(najdeno, {
      "components/lina-desk.tsx": ["avtonomija.tsx"],
      "lib/lina/functions.ts": ["avtonomija.server.ts"],
      "lib/lina/nujni.server.ts": ["avtonomija-stanje.server.ts"],
      // NALOGA-76 »Ustavi vse«: vrata dejanj berejo samo stikalo, ustavi-vse ga z naprave ozjega kroga samo vklopi (nadaljuj ne)
      "lib/lina/ustavi-vse.server.ts": ["avtonomija-stanje.server.ts"],
      "lib/lina/vrata-dejanj.server.ts": ["avtonomija-stanje.server.ts"],
      "lib/lina/zagon.server.ts": ["avtonomija-izvedba.server.ts"],
    });
  });

  // Bralno stikalo za nujni klic je jeUstavljenoNujno (avtonomija-stanje.server.ts: pokvarjeno = ustavljeno, fail-closed); enako v avtonomija.test.ts.
  it("nujni.server.ts uvozi samo jeUstavljenoNujno; zagon samo zazeniAvtonomijo", () => {
    const nujni = readFileSync(path.join(KOREN_SRC, "lib/lina/nujni.server.ts"), "utf8");
    const uvozi = [...nujni.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'][^"']*avtonomija[^"']*["']/g)].map((m) => m[1].trim());
    assert.deepEqual(uvozi, ["jeUstavljenoNujno"]);
    const zagon = readFileSync(path.join(KOREN_SRC, "lib/lina/zagon.server.ts"), "utf8");
    const z = [...zagon.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'][^"']*avtonomija[^"']*["']/g)].map((m) => m[1].trim());
    assert.deepEqual(z, ["zazeniAvtonomijo"]);
  });

  it("NALOGA-76: vrata uvozijo samo preberiStanje; ustavi-vse samo stanje (branje, vklop ustavitve, dnevnik) (brez pravil, prejemnikov, predlog)", () => {
    const uvozi = (d: string) => [...readFileSync(path.join(KOREN_SRC, d), "utf8").matchAll(/import\s*\{([^}]*)\}\s*from\s*["'][^"']*avtonomija[^"']*["']/g)].map((m) => m[1].trim());
    assert.deepEqual(uvozi("lib/lina/vrata-dejanj.server.ts"), ["preberiStanje"]);
    assert.deepEqual(uvozi("lib/lina/ustavi-vse.server.ts"), ["DATOTEKA_STANJA, ponastaviStanje, preberiStanje, spremeniStanje, zapisiDnevnik"]);
    const vir = readFileSync(path.join(KOREN_SRC, "lib/lina/ustavi-vse.server.ts"), "utf8");
    assert.doesNotMatch(vir, /ustavljeno = false/, "z naprave samo ustavitev, nikoli nadaljevanje");
  });

  it("odjemalski del (vmesnik) ne uvozi strezniskih modulov avtonomije", () => {
    const tsx = readFileSync(path.join(KOREN_SRC, "components/avtonomija.tsx"), "utf8");
    // `import type` se pri prevajanju izbrise; vrednostni uvoz streznikskega modula bi potegnil streznisko kodo v odjemalca.
    const vrednostni = [...tsx.matchAll(/^import\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gms)].map((m) => m[1]).filter((i) => /\.server\.ts$|^node:/.test(i));
    assert.deepEqual(vrednostni, []);
  });

  it("avtonomija.server.ts izvozi natanko tri funkcije in vsaka zacne z requireOwner", () => {
    const vir = readFileSync(path.join(KOREN_SRC, "lib/lina/avtonomija.server.ts"), "utf8");
    const izvozi = [...vir.matchAll(/^export\s+(?:async\s+)?(?:function|const|class|let|var)\s+(\w+)/gm)].map((m) => m[1]).sort();
    assert.deepEqual(izvozi, ["dnevnikAvtonomije", "stanjeAvtonomije", "ukazAvtonomije"]);
    for (const ime of izvozi) {
      const zacetek = vir.indexOf(`export async function ${ime}(`);
      assert.ok(zacetek >= 0, ime);
      const konec = vir.indexOf("\nexport ", zacetek + 10);
      const telo = vir.slice(vir.indexOf("{\n", zacetek) + 2, konec < 0 ? undefined : konec);
      const ro = telo.indexOf("await requireOwner(token, root);");
      assert.ok(ro >= 0, `${ime}: manjka requireOwner`);
      assert.match(telo.slice(0, ro), /^\s*const root = resolveDataDir\(dir\);\s*$/, `${ime}: pred requireOwner ni nicesar drugega`);
    }
  });

  it("funkcije streznika v functions.ts kazejo samo na tri izvozene funkcije", () => {
    const vir = readFileSync(path.join(KOREN_SRC, "lib/lina/functions.ts"), "utf8");
    const imena = [...vir.matchAll(/import\(["'][^"']*avtonomija\.server\.ts["']\)/g)].length + [...vir.matchAll(/\{([^}]*)\}\s*from\s*["'][^"']*avtonomija\.server\.ts["']/g)].length;
    assert.ok(imena >= 1);
    for (const f of ["stanjeAvtonomijeFn", "dnevnikAvtonomijeFn", "ukazAvtonomijeFn"]) assert.ok(vir.includes(f), f);
  });
});

describe("kode in besedila", { concurrency: 1 }, () => {
  it("prepovedana opravila niso med dovoljenimi; dovoljeni izvori nikoli ne vsebujejo vhoda z druge strani", () => {
    for (const p of PREPOVEDANA_OPRAVILA) assert.ok(!(VRSTE_OPRAVIL as readonly string[]).includes(p), p);
    for (const v of VRSTE_OPRAVIL) {
      for (const izvor of DOVOLJENI_IZVORI[v]) assert.ok(["urnik", "dogodek", "uporabnik"].includes(izvor), `${v}: ${izvor}`);
    }
    assert.deepEqual([...NACINI], ["izklopljeno", "potrditev", "samodejno"]);
  });

  it("sl in en imata enaka kljuca; vsak opravilo, nacin, izid, razlog in napaka ima besedilo v obeh jezikih", () => {
    assert.deepEqual(Object.keys(slA).sort(), Object.keys(enA).sort());
    const potrebni: string[] = [];
    for (const v of VRSTE_OPRAVIL) potrebni.push(`opravilo_${v}`, `opis_${v}`);
    for (const n of NACINI) potrebni.push(`nacin_${n}`);
    for (const i of IZIDI) potrebni.push(`izid_${i}`);
    for (const r of RAZLOGI) potrebni.push(`razlog_${r}`);
    for (const k of ["ukaz", "vrsta", "nacin", "iztek", "meja", "okno", "ura", "prejemnik", "prejemnik-ime", "prejemnik-obstaja", "prejemnik-polno", "predloga-prazna", "predloga-dolga", "predloga-znaki", "predloga-povezava", "denar", "predloga-polna", "povezava-neveljavna", "povezava-polna", "povezava-obstaja", "ni-najdeno", "stanje", "ponastavi-ni"]) potrebni.push(`napaka_${k}`);
    for (const k of potrebni) {
      for (const j of ["sl", "en"] as const) {
        const b = tA(k, j);
        assert.ok(typeof b === "string" && b.trim().length > 0 && b !== k, `${j}: ${k}`);
      }
    }
    for (const [k, v] of [...Object.entries(slA), ...Object.entries(enA)]) assert.ok(!/TODO|FIXME|lorem/i.test(v), k);
  });

  it("v vmesniku ni »TODO« ali zacasnih besedil", () => {
    const tsx = readFileSync(path.join(KOREN_SRC, "components/avtonomija.tsx"), "utf8");
    assert.ok(!/TODO|FIXME|lorem ipsum|placeholder text/i.test(tsx));
  });
});
