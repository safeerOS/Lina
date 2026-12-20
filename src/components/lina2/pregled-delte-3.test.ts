/**
 * Pregled delte 3 (20. 12. 2026), nizke najdbe: mikrofon doka med prepisovanjem, napoved poslusanja na Domovu, napaka branja koledarja,
 * dvojna napoved ob platnu »Lina dela«, zamenjano vprasanje v kartici »Čaka tebe«, vikanje, neuporabljeni kljuci; in trditve za
 * mutacije, ki so v pregledu prezivele (M3, M9, M10, M11, M13, M14, M16-M19, M24). .tsx se v node:test ne izvede, zato vezavo
 * preverjajo trditve nad izvorom, odlocitve pa ciste funkcije.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { en2, sl2 } from "./besedila.ts";
import { dokNaStrani, mikrofonDoka, napovedDoka } from "./dok-stanje.ts";
import { cipiDomova, stanjeKoledarja } from "./domov-povzetek.ts";
import { jeOdprta, jeZamenjana, poIzginuliPotrditvi } from "./pozornost.ts";
import { besedila } from "../../lib/lina/besedila.ts";

const vir = (ime: string) => readFileSync(new URL(`./${ime}`, import.meta.url), "utf8");

test("mikrofon doka: med prepisovanjem je onemogocen in imenovan po stanju (prej dejaven »Vklopi mikrofon«, klik brez ucinka) [M11]", () => {
  assert.deepEqual(mikrofonDoka("mirno"), { ime: "dokMikVklopi", onemogocen: false });
  assert.deepEqual(mikrofonDoka("poslusam"), { ime: "dokMikIzklopi", onemogocen: false });
  assert.deepEqual(mikrofonDoka("prepisujem"), { ime: "dokPrepisujem", onemogocen: true });
  const dok = vir("dok.tsx");
  // aria-disabled, ne disabled: en postanek Tab izbira `button:not(:disabled)`, onemogocen gumb bi fokus spustil na body
  assert.match(dok, /const mik = mikrofonDoka\(glas\);/);
  assert.match(dok, /aria-disabled=\{mik\.onemogocen \|\| undefined\} aria-label=\{t2\(mik\.ime\)\} title=\{t2\(mik\.ime\)\} onClick=\{mik\.onemogocen \? undefined : onMikrofon\}/);
  assert.doesNotMatch(dok.slice(dok.indexOf("mikrofon: () => ("), dok.indexOf("vnos: () =>")), /\sdisabled[=\s>]/);
  assert.match(vir("lina2.css"), /\.lina-dok-mik\[aria-disabled="true"\]/);
});

test("zivo obmocje doka: potrditev in (na Domovu) poslusanje ter prepisovanje; na Pogovoru molci [M13, M16]", () => {
  const mir = { napoved: true, nacin: "pika" as const, vrstica: "", glas: "mirno" as const };
  assert.equal(napovedDoka(mir), null);
  assert.deepEqual(napovedDoka({ ...mir, nacin: "potrditev", vrstica: "Kliknem Shrani?" }), { kljuc: "dokCaka", dodatek: "Kliknem Shrani?" });
  assert.deepEqual(napovedDoka({ ...mir, nacin: "potrditev", vrstica: "Kliknem Shrani?", glas: "poslusam" }), { kljuc: "dokCaka", dodatek: "Kliknem Shrani?" }, "potrditev ima prednost");
  // Domov nima drugega zivega obmocja za mikrofon (znacka stanja je zunaj aria-live); zanka poslusanja mikrofon odpre sama
  assert.deepEqual(napovedDoka({ ...mir, nacin: "vrstica", glas: "poslusam" }), { kljuc: "dokPoslusam", dodatek: "" });
  assert.deepEqual(napovedDoka({ ...mir, nacin: "vrstica", glas: "prepisujem" }), { kljuc: "dokPrepisujem", dodatek: "" });
  for (const glas of ["mirno", "poslusam", "prepisujem"] as const) {
    assert.equal(napovedDoka({ napoved: false, nacin: "potrditev", vrstica: "x", glas }), null, "Pogovor napoveduje sam");
  }
  const dok = vir("dok.tsx");
  assert.match(dok, /const napovedano = napovedDoka\(\{ napoved, nacin: s\.nacin, vrstica: s\.vrstica, glas \}\);/);
  assert.match(dok, /<p className="sr-only" role="status" aria-live="polite">\{napovedano \? `\$\{t2\(napovedano\.kljuc\)\}\$\{napovedano\.dodatek \? `: \$\{napovedano\.dodatek\}` : ""\}` : ""\}<\/p>/);
  assert.match(vir("okvir.tsx"), /napoved=\{naStrani\.napoved\}/, "okvir poda odlocitev strani, ne stalnega true");
});

test("platno z zavihkom »Lina dela« ima svoje zivo obmocje: dok na Pogovoru nikoli ne napoveduje (prej dvojna napoved)", () => {
  assert.equal(dokNaStrani("pogovor").napoved, false);
  assert.equal(dokNaStrani.length, 1, "odprto platno odlocitve ne spremeni");
  for (const s of ["domov", "racunalnik", "koledar"]) assert.equal(dokNaStrani(s).napoved, true, s);
  assert.match(vir("okvir.tsx"), /const naStrani = dokNaStrani\(aktivnaStran\);/);
  // utemeljitev: nadzor v platnu je navaden NadzorZanke z vidnim role=status
  assert.match(vir("platno.tsx"), /<NadzorZanke zVnosom \/>/);
  assert.match(vir("nadzor-zanke.tsx"), /<p role="status" aria-live="polite" className="text-\[0\.8125rem\]">\s*\{vrstica\}/);
});

test("kartica »Čaka tebe«: zamenjano vprasanje zapre pregled Z obvestilom (prej je »Potrdi« izginil brez pojasnila) [M24]", () => {
  const odprta = { id: "potrditev", besedilo: "Kliknem Shrani?" };
  assert.equal(jeZamenjana(odprta, "potrditev", "Kliknem Shrani?"), false);
  assert.equal(jeZamenjana(odprta, "potrditev", "Kliknem Izbrisi?"), true, "lastnik je pregledal drugo vprasanje");
  assert.equal(jeZamenjana(odprta, "vir-posta", "Kliknem Izbrisi?"), false, "druga postavka");
  assert.equal(jeZamenjana(null, "potrditev", "x"), false);
  assert.equal(jeOdprta(odprta, "potrditev", "Kliknem Izbrisi?"), false, "pregled je zaprt, »Potrdi« ni izrisan");
  // po »Potrdi« / »Zavrni« (potrditve ni vec) se pregled pozabi: naslednje, nepovezano vprasanje NI »zamenjano« (obvestilo bi lagalo)
  assert.equal(poIzginuliPotrditvi(odprta), null);
  assert.equal(jeZamenjana(poIzginuliPotrditvi(odprta), "potrditev", "Posnamem 10 s okna?"), false);
  assert.deepEqual(poIzginuliPotrditvi({ id: "vir-posta", besedilo: "" }), { id: "vir-posta", besedilo: "" }, "pregled druge postavke ostane");
  assert.equal(poIzginuliPotrditvi(null), null);
  const p = vir("pozornost.tsx");
  assert.match(p, /const brezPotrditve = potrditev === null;\s*useEffect\(\(\) => \{\s*if \(brezPotrditve\) setPodrobno\(poIzginuliPotrditvi\);\s*\}, \[brezPotrditve\]\);/);
  assert.match(p, /zamenjano=\{jeZamenjana\(podrobno, p\.id, kljuc\(p\)\)\}/);
  assert.match(p, /\{zamenjano \? <p role="status" className="lina-pozornost-opomba">\{t2\("pozPotrditevSpremenjena"\)\}<\/p> : null\}/);
  // »Potrdi« potrdi PREGLEDANO besedilo (shranjeno ob kliku »Preglej«), ne tekocega vprasanja
  assert.match(p, /pregledano=\{podrobno\?\.besedilo \?\? ""\}/);
  assert.match(p, /onClick=\{\(\) => onPotrdi\(true, pregledano\)\}/);
  assert.doesNotMatch(p, /onPotrdi\(true, (?:namera|potrditev)/);
});

test("kartica »Čaka tebe«: stevec skupine kaze na svoj seznam, gumbi so vezani na besedilo postavke [M18, M19]", () => {
  const p = vir("pozornost.tsx");
  assert.match(p, /aria-expanded=\{odprta\(s\)\} aria-controls=\{`\$\{id\}-\$\{s\}`\}/);
  assert.match(p, /<ul key=\{s\} id=\{`\$\{id\}-\$\{s\}`\} hidden=\{!odprta\(s\)\}/, "cilj aria-controls obstaja");
  assert.match(p, /const opisId = `\$\{id\}-b`;/);
  assert.match(p, /<span id=\{opisId\} className="lina-pozornost-besedilo"/);
  const vrstica = p.slice(p.indexOf("function Vrstica("));
  const gumbi = vrstica.match(/<button type="button"[^>]*>/g) ?? [];
  assert.ok(gumbi.length >= 8, String(gumbi.length));
  for (const g of gumbi) assert.match(g, /aria-describedby=\{opisId\}/, g);
});

test("kartica »Lina dela« in dok: fokus po izginulem gumbu, Esc v razsiritvi doka ne ustavi dela [M14, M17]", () => {
  assert.match(vir("lina-dela.tsx"), /if \(notri\.current && \(!document\.activeElement \|\| document\.activeElement === document\.body\)\) koren\.current\?\.focus\(\);/);
  assert.match(vir("dok.tsx"), /if \(e\.key === "Escape" && razsirjeno\) \{\s*e\.preventDefault\(\);/, "esc-ustavi.ts oznacenega dogodka ne obdela");
});

test("zanka poslusanja po takojsnjem ukazu res poslusa naprej; obvestilo (namig) je na Domovu izpisano [M3, M10]", () => {
  const p = vir("pogovor.tsx");
  assert.match(p, /if \(po === "naprej" && !ustavljeno\) \{\s*prazniKrogi\.current = 0;\s*poslusajNaprej\(\);\s*\}/);
  const domov = p.slice(p.indexOf("if (kompakt) {"), p.indexOf('<section className="lina-pogovor-okvir'));
  assert.match(domov, /\{namig \? <p className="lina-odgovor-stanje">\{namig\}<\/p> : null\}/);
  assert.ok(domov.indexOf('aria-live="polite"') < domov.indexOf("{namig ?"), "namig je v zivem obmocju odgovora");
});

test("animacija drobtine tece samo brez zahteve po zmanjsanem gibanju [M9]", () => {
  const css = vir("lina2.css");
  const pravila = [...css.matchAll(/\.lina-drobtina-pika \{[^}]*animation:[^}]*\}/g)];
  assert.equal(pravila.length, 1);
  const pred = css.slice(0, pravila[0]!.index);
  assert.match(pred.slice(pred.lastIndexOf("@media")), /^@media \(prefers-reduced-motion: no-preference\) \{\s*$/, "pravilo je neposredno v pogoju gibanja");
});

test("napaka branja koledarja pred prvim uspehom je sporocilo s ponovitvijo, ne neskoncni »…«", () => {
  assert.equal(stanjeKoledarja({ prebrano: false, napaka: false }), "bere");
  assert.equal(stanjeKoledarja({ prebrano: false, napaka: true }), "napaka");
  assert.equal(stanjeKoledarja({ prebrano: true, napaka: true }), "znano", "prej nalozeni zapisi ostanejo (napaka ni prazen dan)");
  assert.equal(stanjeKoledarja({ prebrano: true, napaka: false }), "znano");
  const cipi = cipiDomova({ klicev: 1, dogodkov: null, tekocih: 0, vnosov: 0, koledarNapaka: true });
  assert.equal(cipi.find((c) => c.id === "dogodki")?.napaka, true);
  assert.equal(cipi.filter((c) => c.napaka).length, 1, "samo cip koledarja");
  assert.equal(cipiDomova({ klicev: 1, dogodkov: null, tekocih: 0, vnosov: 0 }).find((c) => c.id === "dogodki")?.napaka, undefined);
  const p = vir("pogovor.tsx");
  assert.match(p, /koledarSeznamFn\(\)\.then\(\(z\) => \{ setZapisi\(z\); setNapakaBranja\(false\); \}, \(\) => setNapakaBranja\(true\)\);/);
  assert.doesNotMatch(p.slice(p.indexOf("export function useDanes"), p.indexOf("export function DanesPregled")), /setZapisi\(\[\]\)/, "napaka branja nikoli ne postane prazen dan");
  assert.match(p, /<p role="alert" className="lina-karta-prazno">\{t2\("domKoledarNapaka"\)\}<\/p>\s*<button type="button" className="lina-gumb-majhen lina-karta-korak" onClick=\{danes\?\.osvezi\}>\{t2\("poskusiZnova"\)\}<\/button>/);
  const d = vir("domov.tsx");
  assert.match(d, /koledarNapaka: danes\?\.koledar === "napaka"/);
  assert.match(d, /c\.napaka \? <><span aria-hidden="true">!<\/span><span className="sr-only">\{t2\("domKoledarNapaka"\)\}<\/span><\/>/);
  assert.ok(sl2.domKoledarNapaka.length > 5 && en2.domKoledarNapaka.length > 5);
});

test("odrezana vrstica stanja na Domovu ima celo besedilo v namigu (title)", () => {
  assert.match(vir("domov.tsx"), /<p title=\{vrsticaPovzetka\}>\{vrsticaPovzetka\}<\/p>/);
});

test("vikanje: novi in spremenjeni kljuci Domova in doka so v isti obliki (prej »vaše dovoljenje« ob »tvojo potrditev«)", () => {
  const kljuci = ["dokCaka", "domPrazno", "dokPoslusam", "mikZankaKonec", "mikZankaUstavljena", "mikZankaCakaPotrditev", "pozPotrditev", "domStanjeMirno", "vrstaZadrzanaPotrditev", "pozPotrditevSpremenjena", "domDelaPripravljena", "domStanjeCaka", "sdCaka", "pozPrazno", "domCipVnos"] as const;
  for (const k of kljuci) {
    // ime kartice »Čaka tebe« (naslov iz skice lastnika) je v narekovajih in ni nagovor
    assert.doesNotMatch(sl2[k].replace(/»[^«]*«/g, ""), /\btvoj|\b[Tt]i\b|\bnate\b|\btebe\b|\bPreberi\b|\bPoglej\b|\bpošlji\b|\bzavrzi\b|naložiš|\bKlikni\b/u, `${k}: ${sl2[k]}`);
    assert.ok(en2[k].length > 3, k);
  }
  assert.match(sl2.pozPotrditev, /vašo potrditev/);
  assert.match(sl2.domStanjeMirno, /\bvam\b/);
  assert.match(sl2.domStanjeCaka, /^Čaka na vas: \{n\}\. Poglejte kartico »Čaka tebe«\.$/);
  // pregled delte 0259 (najdba 14): znacka, cip in prazna plosca so bili v tikanju ob vikanju iste strani
  assert.equal(sl2.sdCaka, "Čaka vas");
  assert.equal(sl2.domCipVnos, "Čaka vas");
  assert.equal(sl2.pozPrazno, "Nič ne čaka na vas.");
  // ime kartice v stavku je natanko naslov kartice (naslov iz skice lastnika ostane)
  assert.ok(sl2.domStanjeCaka.includes(`»${sl2.domCakaTebe}«`));
});

test("neuporabljeni novi kljuci so odstranjeni iz obeh jezikov", () => {
  for (const k of ["pozNaslov", "pozSvetovalec", "pozBrezSvetovalca", "pozStanjeLine"]) {
    assert.equal(k in sl2, false, `sl ${k}`);
    assert.equal(k in en2, false, `en ${k}`);
  }
  assert.deepEqual(Object.keys(sl2).filter((k) => !(k in en2)), []);
  assert.deepEqual(Object.keys(en2).filter((k) => !(k in sl2)), []);
});

// pregled delte 0259 (najdba 13): 12 kljucev je po prenovi Domova ostalo brez rabe (git grep -w po vsem repozitoriju: samo datoteki besedil)
test("kljuci stare vrstice prednosti, oblacka in pozdrava Domova so odstranjeni iz obeh jezikov (lina2 in skupna besedila)", () => {
  for (const k of ["prednostiSkupina", "prednostTajnica", "prednostNovih", "prednostSvetovalci", "prednostIzberiSvetovalce", "prednostZaslon", "prednostPokaziZaslon", "posGovorPoziv"]) {
    assert.equal(k in sl2, false, `sl ${k}`);
    assert.equal(k in en2, false, `en ${k}`);
  }
  for (const k of ["d2HeroVprasanje", "d2Pozdravljeni", "d2Vec", "pogovorUstavljeno"]) {
    assert.equal(k in besedila.sl, false, `sl ${k}`);
    assert.equal(k in besedila.en, false, `en ${k}`);
  }
  assert.deepEqual(Object.keys(besedila.sl).filter((k) => !(k in besedila.en)), []);
  assert.deepEqual(Object.keys(besedila.en).filter((k) => !(k in besedila.sl)), []);
});
