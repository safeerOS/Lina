/**
 * Dodatek lina-ucenje-lh (AGPL-3.0, prirejeno po LearnHarness) je od 21. 12. 2026 samostojen program (lastnik: »LearnHarness je lahko
 * samostojni programski dodatek ki tece v ozadju kadar ga lina poklice«). Ta preizkus varuje mejo: v Lini ni kode dodatka, nic je ne
 * uvozi in nic je ne spravi v paket Line. Logika ucenja ima preizkuse v dodatku, proces pa v ucenje-lh-dodatek.test.ts.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const KOREN = path.resolve(import.meta.dirname, "../../..");
const beri = (pot: string) => readFileSync(path.join(KOREN, pot), "utf8");

/** Izvorne datoteke in nastavitve, ki gredo v gradnjo ali paket Line (brez preizkusov). */
function izvori(): string[] {
  const out: string[] = [];
  const preglej = (d: string) => {
    for (const e of readdirSync(path.join(KOREN, d), { withFileTypes: true })) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== "node_modules") preglej(p);
      } else if (/\.([cm]?[jt]sx?|json)$/.test(e.name) && !/\.(test|spec)\.[cm]?tsx?$/.test(e.name)) out.push(p);
    }
  };
  for (const d of ["src", "server", "scripts", "lupina"]) preglej(d);
  return [...out, "vite.config.ts", "package.json"];
}

/** Uvoz, zahteva ali vkljucitev mape ucenje-lh oziroma dodatka lina-ucenje-lh. */
const UVOZ = /\b(import|require|from|glob|export)\b[^\n]*["'`][^"'`\n]*ucenje-lh(\/|["'`])/;
/** Oznake in vrstice, ki so samo v besedilih, prirejenih po LearnHarness (pozivi dodatka). */
const BESEDILA_AGPL = /SESTAVA UČNE ENOTE|OCENA ODGOVORA|na robu učenčevega razumevanja|Naučeni postopki lastnika \(shranjeni lokalno/;

describe("ucenje-lh: koda AGPL iz LearnHarness ni v Lini", () => {
  it("mape modula, nadomestka in zastavice gradnje ni", () => {
    for (const p of ["src/lib/lina/ucenje-lh", "src/lib/lina/ucenje-lh-prazno.server.ts", "scripts/ucenje-lh-zastavica.mjs"]) assert.equal(existsSync(path.join(KOREN, p)), false, p);
  });

  it("nobena datoteka Line ne uvozi kode dodatka in ne vsebuje njegovih besedil", () => {
    // vzorec najde oblike uvoza, ki bi kodo vrnile
    for (const v of ['import("./ucenje-lh/vstop.server.ts")', 'import { x } from "/usr/lib/lina-ucenje-lh/ucenje.mjs"', 'require("lina-ucenje-lh")']) assert.match(v, UVOZ);
    assert.doesNotMatch('import("./ucenje-lh-vrata.server.ts")', UVOZ);
    const datoteke = izvori();
    assert.ok(datoteke.length > 300, String(datoteke.length));
    for (const f of datoteke) {
      const koda = beri(f);
      assert.doesNotMatch(koda, UVOZ, f);
      assert.doesNotMatch(koda, BESEDILA_AGPL, f);
      // pot do dodatka z okoljsko spremenljivko je samo v pomocniku preizkusov, ki ga izdaja ne uvozi
      if (f !== "src/lib/lina/preizkus-dodatek-lh.ts") assert.doesNotMatch(koda, /preizkus-dodatek-lh|LINA_PREIZKUS_DODATEK_LH/, f);
    }
  });

  it("paketa in gradnja Line dodatka ne vkljucita (brez odvisnosti, extraResources in zastavice)", () => {
    for (const f of ["package.json", "lupina/package.json", "vite.config.ts"]) assert.doesNotMatch(beri(f), /ucenje-lh|UCENJA_LH|learnharness/i, f);
  });

  it("NOTICE in COMMERCIAL-LICENSE povesta, da je dodatek locen program", () => {
    for (const f of ["NOTICE", "COMMERCIAL-LICENSE.md"]) {
      assert.match(beri(f), /lina-ucenje-lh/, f);
      assert.doesNotMatch(beri(f), /src\/lib\/lina\/ucenje-lh\//, f);
    }
  });

  it("kartica v nastavitvah brez dodatka pove, da je locen in ni namescen (v obeh jezikih)", async () => {
    assert.match(beri("src/components/lina2/ucenje-lh-kartica.tsx"), /if \(!s\.naVoljo\) return <UcenjeBrezDodatka s=\{s\}/); // izris: ucenje-lh-kartica-ui.spec.ts
    // pokvarjen dodatek in nevarna mapa: kartica ne izgine in pove pravi vzrok
    assert.match(beri("src/components/lina2/ucenje-lh-kartica.tsx"), /\.catch\(\(\) => \{\s*if \(zivo\) setOkvara\(true\);/);
    assert.match(beri("src/components/lina2/ucenje-lh-kartica.tsx"), /if \(s === null\) return okvara \? <p [^>]*role="status"[^>]*>\{t2\("lhOkvara"\)\}<\/p> : null;/);
    assert.match(beri("src/components/lina2/ucenje-lh-kartica.tsx"), /s\.vzrok === "nevarna-mapa" \? "lhNevarno" : s\.vzrok === "ni-podprto" \? "lhNiPodprto" : "lhNiDodatka"/);
    // izbris vsega: delni izbris ni uspeh, gumb je tudi ob samih ostankih, potrditev pove za kopije in nepovratnost
    const kartica = beri("src/components/lina2/ucenje-lh-kartica.tsx");
    assert.match(kartica, /izbrisVsega && n\.ostankov !== 0 \? t2\("lhIzbrisNepopoln"\) : ok/);
    assert.match(kartica, /t2\(izbrisVsega \? "lhIzbrisNepopoln" : "lhNapaka"\)/);
    assert.match(kartica, /izbrisiVseLHFn\(\), t2\("lhIzbrisano"\), true\)/);
    assert.match(kartica, /s\.izkusenj > 0 \|\| s\.ostankov \?/);
    const { t2 } = await import("../../components/lina2/besedila.ts");
    assert.match(t2("lhPotrdi" as never, "sl"), /kopijami.*ni mogoče razveljaviti/);
    assert.match(t2("lhPotrdi" as never, "en"), /copies.*cannot be undone/);
    assert.match(t2("lhIzbrisNepopoln" as never, "sl"), /ni popoln ali ga ni mogoče potrditi.*\.ucenje-lh\.json\.….*skrit/);
    assert.match(t2("lhIzbrisNepopoln" as never, "en"), /incomplete or could not be confirmed.*\.ucenje-lh\.json\.….*hidden/);
    // Windows in neberljiva datoteka
    assert.match(kartica, /s\.neberljivo \? <p [^>]*>\{t2\("lhNeberljivo"\)\}<\/p> : null/);
    assert.match(t2("lhNiPodprto" as never, "sl"), /Windows še ni podprt/);
    assert.match(t2("lhNiPodprto" as never, "en"), /not supported on Windows yet/);
    assert.match(t2("lhNeberljivo" as never, "sl"), /ni bilo mogoče prebrati, zato je učenje izklopljeno/);
    assert.match(t2("lhNeberljivo" as never, "en"), /could not be read, so learning is off/);
    assert.match(t2("lhOkvara" as never, "sl"), /ni odzval/);
    assert.match(t2("lhOkvara" as never, "en"), /did not respond/);
    assert.match(t2("lhNevarno" as never, "sl"), /nameščen.*spremeni/);
    assert.match(t2("lhNevarno" as never, "en"), /installed.*modified/);
    assert.match(t2("lhNiDodatka" as never, "sl"), /ločen dodatek.*ni nameščen/);
    assert.match(t2("lhNiDodatka" as never, "en"), /separate add-on.*not installed/);
    // pregled 0.2.64 (nadgradnja 2): ime paketa, kaj je shranjeno in kje, ter izbris te datoteke brez dodatka
    for (const j of ["sl", "en"] as const) {
      assert.match(t2("lhNiDodatka" as never, j), /lina-ucenje-lh.*Linux/, j);
      assert.match(t2("lhShranjeno" as never, j), /\{n\}.*\{pot\}/, j);
      assert.match(t2("lhPotrdiBrez" as never, j), /ucenje-lh\.json.*(ni mogoče razveljaviti|cannot be undone)/, j);
    }
  });
});
