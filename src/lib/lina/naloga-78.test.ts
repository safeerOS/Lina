/**
 * NALOGA-78: popravki najdb pregleda 2911c (g-pregled-2911c/NAJDBE.md 1-3).
 * 1 in 2 sta vmesnik brez DOM (projekt nima jsdom): preizkus bere izvorno kodo komponente, kot ostali preizkusi vmesnika (naloga 67).
 * 3 je cist modul: izid odlozenega klica se pripise samo klicu z istim id, nikoli po imenu orodja.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { dejanjaNaloge } from "./dnevnik-dejanj.ts";
import type { SporociloOrodja } from "./providers.ts";

const TU = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(TU, "..", "..");
const koda = (p: string) => readFileSync(path.join(SRC, p), "utf8");

describe("naloga 78 / najdba 1: odhod z zaslona pred 700 ms ne shrani visje stopnje opazovanja", () => {
  it("stopnjo poslje na streznik samo spremeni() (en klic), ciscenje ob odmontiranju samo ustavi casovnik", () => {
    const m = koda("components/lina2/mediji.tsx");
    assert.equal(m.match(/nastaviZaslonStikaloFn\(/g)?.length, 1, "edini klic zapisa stopnje je v spremeni() s stevcem zahteva");
    const ciscenje = m.match(/useEffect\(\s*\(\) => \(\) => \{([\s\S]*?)\},\s*\[\],\s*\);/);
    assert.ok(ciscenje, "ciscenje ob odmontiranju obstaja");
    assert.match(ciscenje[1]!, /window\.clearTimeout\(zamik\.current\)/);
    assert.doesNotMatch(ciscenje[1]!, /nastaviZaslon|spremeni\(/, "ob odhodu se cakajoca visja stopnja zavrze");
  });
});

describe("naloga 78 / najdba 1b (slepi pregled): znizanje glede na potrjeno stopnjo gre takoj, zamik samo za dvig", () => {
  it("brezZamika: sproti -> obcasno takoj, naloga -> obcasno z zamikom, nikoli/naloga vedno takoj", async () => {
    const { brezZamika } = (await import("./stopnja-opazovanja.ts" as string)) as { brezZamika: (nov: string, potrjena: string) => boolean };
    assert.equal(brezZamika("obcasno", "sproti"), true, "znizanje z »Sproti« na »Obcasno« ne caka (odhod ga ne sme zavreci)");
    assert.equal(brezZamika("obcasno", "naloga"), false, "dvig caka 700 ms");
    assert.equal(brezZamika("sproti", "obcasno"), false);
    assert.equal(brezZamika("sproti", "sproti"), true, "brez spremembe ni dviga");
    for (const p of ["nikoli", "naloga", "obcasno", "sproti"]) {
      assert.equal(brezZamika("nikoli", p), true);
      assert.equal(brezZamika("naloga", p), true);
    }
  });
  it("komponenta odloca z brezZamika glede na stopnjo, potrjeno s streznika", () => {
    const m = koda("components/lina2/mediji.tsx");
    assert.match(m, /if \(brezZamika\(nov, potrjena\.current\)\) \{[^}]*potrjena\.current = nov;\s*return void spremeni\(nov\);/);
    // potrjena = branje ob zagonu, takojsnji umik, najnovejsi odgovor zapisa, branje po napaki; zastarel odgovor je ne premakne
    // + poslan dvig (pregled 3bcd871, najdba A): umik takoj za poslanim dvigom gre takoj, ne caka in se ob odhodu ne zavrze
    assert.equal(m.match(/potrjena\.current = /g)?.length, 5);
    assert.match(m, /zamik\.current = null;\s*(?:\/\/[^\n]*\s*)?potrjena\.current = nov;\s*void spremeni\(nov\);/);
    assert.match(m, /if \(moja !== zahteva\.current\) return;\s*potrjena\.current = r\.stopnja;/);
  });
});

describe("naloga 78 / najdba 2: napaka branja predlogov ne skrije in ne onemogoci izklopa", () => {
  const z = koda("components/lina2/zapomni-nastavitve.tsx");
  it("ob napaki branja stikalo ni prikazano kot izklopljeno", () => {
    const lov = z.match(/stanjePredlogovFn\([\s\S]*?\.catch\(\(\) => \{([\s\S]*?)\}\);/);
    assert.ok(lov, "catch branja stanja obstaja");
    assert.doesNotMatch(lov[1]!, /setPredlogi\(false\)/);
    assert.doesNotMatch(z, /checked=\{predlogi\}/, "neznano stanje se ne izrise kot odkljukano polje");
  });
  it("ob napaki je na voljo gumb za izklop (nastaviPredloge(false)); vklop ostane nedosegljiv", () => {
    assert.match(z, /predlogiNapaka \? \([\s\S]*?onClick=\{\(\) => void spremeniPredloge\(false\)\}[\s\S]*?t2\("zapPredIzklopi"\)/);
    // uspel zapis izklopa pove pravo stanje: napaka branja ni vec aktualna
    assert.match(z, /const r = await nastaviPredloge\(nov\);\s*setPredlogi\(r\.vklop\);\s*if \(predlogiNapaka\) setFokusPolja\(true\);\s*setPredlogiNapaka\(false\);/);
  });
  it("po uspelem izklopu iz napake fokus ne pade na body: polje ga dobi (gumb se odmontira)", () => {
    assert.match(z, /if \(predlogiNapaka\) setFokusPolja\(true\);/);
    assert.match(z, /<input type="checkbox" checked=\{predlogi === true\} autoFocus=\{fokusPolja\}/);
  });
  it("besedilo (sl in en) pove, da stetje lahko tece, in ima gumb za izklop", () => {
    const b = koda("components/lina2/besedila.ts");
    assert.match(b, /zapPredNapaka: "[^"]*štetje[^"]*"/);
    assert.match(b, /zapPredNapaka: "[^"]*counting[^"]*"/);
    assert.match(b, /zapPredIzklopi: "Izklopi osebne predloge"/);
    assert.match(b, /zapPredIzklopi: "Turn off personal suggestions"/);
  });
});

describe("naloga 78 / najdba 3: izid odlozenega klica gre samo klicu z istim id", () => {
  const razred = () => "pisanje" as const;
  const zakrij = (s: string) => s;
  const klic = (id: string, pot: string) => ({ id, ime: "zapisi_datoteko", argumenti: { pot } });
  const odlozena: SporociloOrodja[] = [
    { vloga: "asistent", klici: [klic("a", "/p1"), klic("b", "/p2")] },
    { vloga: "orodje", id: "a", ime: "zapisi_datoteko", rezultat: "caka", odlozeno: true },
    { vloga: "orodje", id: "b", ime: "zapisi_datoteko", rezultat: "caka", odlozeno: true },
  ];

  it("lastnik potrdi drugi (/p2), zavrne prvega (/p1): dnevnik pokaze prav to", () => {
    const sporocila: SporociloOrodja[] = [
      ...odlozena,
      { vloga: "uporabnik", besedilo: "izid b", izid: { ime: "zapisi_datoteko", id: "b" } },
      { vloga: "uporabnik", besedilo: "izid a", izid: { ime: "zapisi_datoteko", id: "a", napaka: true } },
    ];
    const d = dejanjaNaloge({ sporocila, odprti: [] }, razred, zakrij);
    assert.deepEqual(d.map((x) => [x.cilj, x.stanje]), [["/p1", "ni-uspelo"], ["/p2", "izvedeno"]]);
  });

  it("izid brez id klica (star zapis) se ne pripise nobenemu klicu po imenu: neznano", () => {
    const sporocila: SporociloOrodja[] = [...odlozena, { vloga: "uporabnik", besedilo: "izid", izid: { ime: "zapisi_datoteko" } }];
    const d = dejanjaNaloge({ sporocila, odprti: [] }, razred, zakrij);
    assert.deepEqual(d.map((x) => x.stanje), ["neznano", "neznano"]);
  });

  it("izid z id drugega klica istega imena ne velja za ta klic", () => {
    const sporocila: SporociloOrodja[] = [...odlozena, { vloga: "uporabnik", besedilo: "izid", izid: { ime: "zapisi_datoteko", id: "b" } }];
    const d = dejanjaNaloge({ sporocila, odprti: [] }, razred, zakrij);
    assert.deepEqual(d.map((x) => x.stanje), ["neznano", "izvedeno"]);
  });

  it("orkestrator v izid odlozenega klica zapise id klica", () => {
    assert.match(koda("lib/lina/orkestrator.server.ts"), /izid: \{ ime: k\.ime, id: k\.id,/);
  });
});
