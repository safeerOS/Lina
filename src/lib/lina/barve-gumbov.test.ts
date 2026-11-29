import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Lastnik 22. 11. 2026 (fotografija Mozgani): gumb »Zamenjaj racun« se v temni temi ni videl - belo besedilo na --color-ink,
// ki je v temi Lina 2.0 svetel. Pravilo: belo besedilo (text-white) samo na temnih *-fill barvah (ink-fill, signal-fill).
const koren = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../components");

function datoteke(mapa: string): string[] {
  return readdirSync(mapa).flatMap((ime) => {
    const pot = path.join(mapa, ime);
    if (statSync(pot).isDirectory()) return datoteke(pot);
    return /\.tsx$/.test(ime) && !/\.test\./.test(ime) ? [pot] : [];
  });
}

export function krsiteljiBarv(viri: Record<string, string>): string[] {
  return Object.entries(viri)
    .filter(([, s]) => /\btext-white\b/.test(s) && /bg-\[var\(--color-(ink|signal)\)\]/.test(s))
    .map(([ime]) => ime);
}

test("belo besedilo nikoli na svetlem --color-ink ali --color-signal (temna tema)", () => {
  const viri = Object.fromEntries(datoteke(koren).map((p) => [path.relative(koren, p), readFileSync(p, "utf8")]));
  assert.ok(Object.keys(viri).length > 10);
  assert.deepEqual(krsiteljiBarv(viri), []);
});

test("preverba ujame staro napako GooglePrijava", () => {
  const staro = 'const gumb = "rounded-full text-white"; <button className={`${gumb} bg-[var(--color-ink)]`} />';
  assert.deepEqual(krsiteljiBarv({ "google-prijava.tsx": staro }), ["google-prijava.tsx"]);
  assert.deepEqual(krsiteljiBarv({ "x.tsx": 'className="bg-[var(--color-ink-fill)] text-white"' }), []);
});

// Naloga 63 (29. 11. 2026, meritev na zaslonu): Pogovor je bil narejen samo za temno temo (text-white, text-slate-100/200
// na --color-surface), v svetli temi so bili naslov, prazno stanje, odgovori Line in vpisano besedilo nevidni. Na Klicih je
// bilo belo besedilo na bg-emerald-600 in --aurora-1 (kontrast 3,65 in 3,87 pri 12 px). Pravilo: svetlo besedilo samo v istem
// razredu s temno podlago; na srednjih barvah (zelena, turkizna, rumena, oranzna, --aurora) nikoli belo besedilo.
const SVETLO = /(?<![:\w-])text-(white|slate-[1-4]00)\b/;
// Temna podlaga v ISTEM razredu (sidrano: hover:/focus: ne steje): *-fill, preliv, barvne druzine od 700 navzgor
// (rdece/modre/vijolicne ze od 600: bela >= 4,6:1), crna.
// bg-white/NN: prosojna plast znacke znotraj polnjenega gumba (Klici, »Nepreverjeni« na amber-700).
const TEMNA_PODLAGA = /(?<![:\w-])bg-(white\/\d+|\[var\(--color-(ink|signal)-fill\)\]|gradient-[\w-]+|(emerald|teal|green|cyan|sky|lime|amber|yellow|orange|rose|red|blue|indigo|violet|purple|fuchsia|pink|slate|gray|zinc|neutral|stone)-(700|800|900|950)|(rose|red|blue|indigo|violet|purple|fuchsia|pink)-600|black)(?![\w-])/;
const SREDNJA = /(?<![:\w-])(bg|from|to)-((emerald|teal|green|cyan|sky|lime|amber|yellow|orange)-(50|[1-6]00)|\[var\(--aurora-[12]\)\])(\/\d+)?(?![\w-])/;
// google-prijava.tsx: razred gumba je v spremenljivki, podlaga (--color-ink-fill) je dodana ob vsaki rabi
const DOVOLJENO_BREZ_PODLAGE = new Set(["google-prijava.tsx"]);

// Nizi "…"/'…' (tudi znotraj predlog) posebej; predloga `…` brez delov ${…}, da veji pogoja ne stejeta kot en razred.
function literali(viri: Record<string, string>): Array<{ kje: string; razred: string }> {
  return Object.entries(viri).flatMap(([ime, s]) => {
    const kje = (i: number) => `${ime}:${s.slice(0, i).split("\n").length}`;
    return [
      ...[...s.matchAll(/"[^"\n]*"|'[^'\n]*'/g)].map((m) => ({ kje: kje(m.index), razred: m[0] })),
      ...[...s.matchAll(/`[^`]*`/g)].map((m) => ({ kje: kje(m.index), razred: m[0].replace(/\$\{[^}]*\}/g, " ") })),
    ];
  });
}

export function svetloBrezPodlage(viri: Record<string, string>): string[] {
  return literali(viri)
    .filter(({ kje, razred }) => SVETLO.test(razred) && !TEMNA_PODLAGA.test(razred) && !SREDNJA.test(razred) && !DOVOLJENO_BREZ_PODLAGE.has(kje.split(":")[0]))
    .map(({ kje }) => kje);
}

export function beloNaSrednjiBarvi(viri: Record<string, string>): string[] {
  return literali(viri).filter(({ razred }) => /(?<![:\w-])text-white\b/.test(razred) && SREDNJA.test(razred)).map(({ kje }) => kje);
}

// Temno besedilo (odtenek 700+) na PROSOJNI podlagi (bg-*-NNN/NN) je v temni temi skoraj nevidno (Klici: »Oznaci vse kot
// preverjeno« 2,51:1, znacka »3« 1,87:1); na prosojni podlagi besedilo iz spremenljivke teme.
const TEMNO = /(?<![:\w-])text-(emerald|amber|green|teal|sky|blue|rose|red|indigo|violet|purple|slate|gray|zinc)-(700|800|900)(?![\w-])/;
const PROSOJNA = /(?<![:\w-])bg-[a-z]+-\d+\/\d+/;
export function temnoNaProsojni(viri: Record<string, string>): string[] {
  return literali(viri).filter(({ razred }) => TEMNO.test(razred) && PROSOJNA.test(razred)).map(({ kje }) => kje);
}

test("temno besedilo nikoli na prosojni barvni podlagi (temna tema)", () => {
  const viri = Object.fromEntries(datoteke(koren).map((p) => [path.relative(koren, p), readFileSync(p, "utf8")]));
  assert.deepEqual(temnoNaProsojni(viri), []);
  assert.deepEqual(temnoNaProsojni({ "k.tsx": '"border-emerald-500/30 bg-emerald-500/10 text-emerald-800"\n"bg-amber-500/20 text-amber-800"' }), ["k.tsx:1", "k.tsx:2"]);
  assert.deepEqual(temnoNaProsojni({ "k.tsx": '"bg-emerald-50 text-emerald-800" "bg-amber-500/20 text-[var(--color-ink)]" "hover:bg-emerald-500/20 text-emerald-800"' }), []);
});

test("svetlo besedilo (text-white, text-slate-100..400) samo s temno podlago v istem razredu - svetla tema", () => {
  const viri = Object.fromEntries(datoteke(koren).map((p) => [path.relative(koren, p), readFileSync(p, "utf8")]));
  assert.deepEqual(svetloBrezPodlage(viri), []);
});

test("belo besedilo nikoli na srednjih barvah (emerald/teal/amber ... do 600, --aurora)", () => {
  const viri = Object.fromEntries(datoteke(koren).map((p) => [path.relative(koren, p), readFileSync(p, "utf8")]));
  assert.deepEqual(beloNaSrednjiBarvi(viri), []);
});

test("preverbi ujameta stari napaki Pogovora in Klicev; temne podlage spusti", () => {
  assert.deepEqual(svetloBrezPodlage({ "pogovor.tsx": '<h2 className="text-2xl font-semibold text-white">' }), ["pogovor.tsx:1"]);
  assert.deepEqual(svetloBrezPodlage({ "x.tsx": 'className="bg-[var(--color-surface)]/95 text-slate-100"' }), ["x.tsx:1"]);
  assert.deepEqual(beloNaSrednjiBarvi({ "k.tsx": '"bg-emerald-600 text-white shadow-xs"\n"bg-[var(--aurora-1)] text-white"' }), ["k.tsx:1", "k.tsx:2"]);
  assert.deepEqual(beloNaSrednjiBarvi({ "k.tsx": '"bg-emerald-700 text-white hover:bg-emerald-800" "bg-[var(--color-ink-fill)] text-white"' }), []);
  assert.deepEqual(svetloBrezPodlage({ "k.tsx": '"bg-[var(--color-ink-fill)] text-white" "hover:text-white"' }), []);
  // slepi pregled 63: hover: ni podlaga, svetel odtenek ni temna podlaga, prosojnost ne skrije srednje barve, tudi '...'
  assert.deepEqual(svetloBrezPodlage({ "u.tsx": '"text-xs text-slate-200 hover:bg-white/10"' }), ["u.tsx:1"]);
  assert.deepEqual(svetloBrezPodlage({ "u.tsx": '"bg-rose-100 text-white"' }), ["u.tsx:1"]);
  assert.deepEqual(beloNaSrednjiBarvi({ "u.tsx": '"bg-emerald-600/90 text-white"' }), ["u.tsx:1"]);
  assert.deepEqual(beloNaSrednjiBarvi({ "u.tsx": "'bg-emerald-600 text-white'" }), ["u.tsx:1"]);
  // veji pogoja v predlogi nista en razred (Klici: znacka na izbranem/neizbranem gumbu)
  assert.deepEqual(beloNaSrednjiBarvi({ "u.tsx": '`px-1 ${a ? "bg-white/20 text-white" : "bg-amber-500/20 text-amber-800"}`' }), []);
});
