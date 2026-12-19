/**
 * Grok pregled 0250, kos D (nizke najdbe in izboljsave vmesnika): preverba izvorne kode, kot drugi preizkusi komponent v tej mapi
 * (komponente React tu ne tecejo v brskalniku). Vsaka trditev brez popravka pade.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const beri = (p: string) => readFileSync(path.resolve(p), "utf8");

test("#4 upravljanje-stikalo: glavno stikalo je med shranjevanjem onemogoceno", () => {
  const s = beri("src/components/lina2/upravljanje-stikalo.tsx");
  const spremeni = s.slice(s.indexOf("async function spremeni("), s.indexOf("async function spremeniNacin("));
  assert.match(spremeni, /setShranjujem\(true\)/);
  assert.match(spremeni, /finally \{\s*setShranjujem\(false\)/);
  assert.match(s, /disabled=\{!naVoljo \|\| shranjujem\}/);
});

test("#13 github-dostop: odgovor po odpetju ne nastavi novega casovnika; neznana vrsta ne vrze", () => {
  const s = beri("src/components/github-dostop.tsx");
  assert.match(s, /zivo\.current = false;/);
  const cakaj = s.slice(s.indexOf("function cakaj("), s.indexOf("const povezan ="));
  assert.equal((cakaj.match(/if \(!zivo\.current\) return;/g) ?? []).length, 2);
  assert.doesNotMatch(s, /VRSTE\.find\([^)]*\)!/);
});

test("#20 racunalnik AgentPomocStikala: napaka vrne prejsnje stanje in pokaze sporocilo", () => {
  const s = beri("src/components/lina2/racunalnik.tsx");
  const blok = s.slice(s.indexOf("function AgentPomocStikala("), s.indexOf("function N8nKartica("));
  assert.match(blok, /nastaviSpominNalogFn[^\n]*\.catch\(\(\) => \{ setSpomin\(!v\); setNapaka\(true\); \}\)/);
  assert.match(blok, /nastaviPregledProjektaFn[^\n]*\.catch\(\(\) => \{ setPregled\(!v\); setNapaka\(true\); \}\)/);
  assert.match(blok, /t2\("agPomocNapaka"\)/);
});

test("#21 namig grafa: logicni indeks 0 (prva sveca) ni manjkajoc", () => {
  const s = beri("src/components/grafi/opencharts/lib/chart-plugins/tooltip/tooltip.ts");
  assert.doesNotMatch(s, /if \(!logical \|\|/);
  assert.match(s, /logical == null/);
});

test("#24 prvo geslo (Gate) in neobvezno geslo (lina-desk) zahtevata ponovitev", () => {
  const gate = beri("src/routes/index.tsx");
  assert.match(gate, /needsSetup && password !== ponovi/);
  assert.match(gate, /id="geslo-ponovi"/);
  const desk = beri("src/components/lina-desk.tsx");
  assert.match(desk, /novoGeslo !== novoGesloPonovi/);
  assert.match(desk, /id="novo-geslo-ponovi"/);
});

test("I1: poizvedovanje na skritem zavihku miruje (intervalVidno namesto setInterval)", () => {
  for (const f of ["src/components/lina2/domov.tsx", "src/components/lina2/kaj-potrebuje-tebe.tsx", "src/components/lokalni-mozgani.tsx", "src/components/pot-naslova.tsx", "src/components/lina-splet.tsx"]) {
    const s = beri(f);
    assert.match(s, /intervalVidno\(/, f);
    assert.doesNotMatch(s, /setInterval\(/, f);
  }
  const r = beri("src/components/lina2/racunalnik.tsx");
  assert.equal((r.match(/intervalVidno\(/g) ?? []).length, 4);
  assert.doesNotMatch(r, /setInterval\(/);
  assert.match(beri("src/components/lina-desk.tsx"), /intervalVidno\(osvezi, 5000\)/);
});

test("I3 testni-pc: napaka nalaganja pokaze sporocilo in »Poskusi znova«", () => {
  const s = beri("src/components/lina2/testni-pc.tsx");
  assert.match(s, /\.catch\(\(\) => zivo && setNiNalozeno\(true\)\)/);
  assert.match(s, /t2\("tpcNiNalozeno"\)/);
  assert.match(s, /setPoskus\(\(n\) => n \+ 1\)/);
});

test("I4 svetovalec-izbira: napaka shranjevanja ni pozrta", () => {
  const s = beri("src/components/lina2/svetovalec-izbira.tsx");
  assert.match(s, /setNapaka\(true\)/);
  assert.match(s, /t2\("svetovalecNapaka"\)/);
});

test("I7 grafi: platno ima stevilcno alternativo za bralnik zaslona", () => {
  const s = beri("src/components/grafi/grafi.tsx");
  assert.match(s, /t2\("grafPovzetek"\)/);
  assert.match(s, /aria-label=\{povzetek \?/);
});

test("G1: namig pove, da Zamenjaj/Pozabi racun odjavi Lino na vseh napravah (vsi jeziki)", () => {
  const s = beri("src/lib/lina/besedila.ts");
  const namigi = [...s.matchAll(/gpPozabiNamig: "([^"]*)"/g)].map((m) => m[1]);
  assert.equal(namigi.length, 2);
  assert.match(namigi[0], /na vseh napravah/);
  assert.match(namigi[1], /on all devices/);
});
